#!/usr/bin/python3 -I
"""Fixed Veyra operations. No paths, commands, unit names or endpoints in RPC."""
import copy
import fcntl
import grp
import hashlib
import http.client
import json
import os
from pathlib import Path

PROVIDER = os.getenv('VEYRA_PROVIDER') or 'ovone'
import pwd
import secrets
import socket
import socketserver
import stat
import struct
import subprocess
import threading
import time

MODELS = ('gpt-6.1-sol', 'gpt-6.2-sol', 'gpt-6.3-astra')
API = {'auto': None, 'chat': 'chat', 'ws': 'responses', 'sse': 'responses'}
PORT = (19082, 19083)
URL = tuple(f'http://127.0.0.1:{p}/v1' for p in PORT)
UNIT = ('veyra-bridge.service', 'veyra-bridge-stage.service')
CFG = Path('/var/lib/magpie')
STATE = Path('/var/lib/veyra-ops')
RUN = Path('/run/veyra-ops')
SOCK = RUN / 'ops.sock'
USER = 'veyra-panel'


class Failure(Exception):
    def __init__(self, message, status=503):
        super().__init__(message)
        self.status = status


def require(condition, message='配置异常，操作已停止', status=503):
    if not condition:
        raise Failure(message, status)


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), '重复字段', 400)
    return obj


def decode(data):
    obj = json.loads(data, object_pairs_hook=unique)
    require(isinstance(obj, dict), '需要 JSON 对象', 400)
    return obj


def encode(obj):
    return (json.dumps(obj, ensure_ascii=False, allow_nan=False, indent=2) + '\n').encode()


def directory(path):
    require(path.is_absolute() and path.resolve() == path)
    return os.open(path, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)


def snapshot(parent, name):
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
    except FileNotFoundError:
        return None
    with os.fdopen(fd, 'rb') as src:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size <= 8388608)
        raw = src.read(8388609)
        require(len(raw) == info.st_size)
        return (raw, info.st_ino, info.st_ctime_ns, info.st_uid, info.st_gid,
                stat.S_IMODE(info.st_mode) & 0o777)


def read(path):
    parent = directory(path.parent)
    try:
        return snapshot(parent, path.name)
    finally:
        os.close(parent)


def atomic(path, expected, data):
    """Replace one regular file, preserving owner/group/mode and checking the old inode."""
    parent = directory(path.parent)
    tmp = '.veyra-' + secrets.token_hex(16)
    created = False
    try:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                     0o600, dir_fd=parent)
        created = True
        with os.fdopen(fd, 'wb') as dst:
            dst.write(data)
            dst.flush()
            if expected:
                os.fchown(fd, expected[3], expected[4])
            os.fchmod(fd, 0o644 if path.name == 'modes.json' else expected[5] if expected else 0o600)
            os.fsync(fd)
        require(snapshot(parent, path.name) == expected, '文件已更改，请刷新', 409)
        os.replace(tmp, path.name, src_dir_fd=parent, dst_dir_fd=parent)
        created = False
        os.fsync(parent)
    finally:
        if created:
            os.unlink(tmp, dir_fd=parent)
        os.close(parent)


def modes_valid(obj):
    return isinstance(obj, dict) and set(obj) == set(MODELS) and all(
        isinstance(m, str) and m in API for m in obj.values())


def overrides(settings):
    apis = settings.get('modelAPIs', {})
    require(isinstance(apis, dict))
    values = {m: apis.get(PROVIDER+'/' + m) for m in MODELS}
    require(all(a in API.values() for a in values.values()), '发现不支持的模型接口')
    return values


class Routes:
    def __init__(self, cfg=CFG, state=STATE):
        self.settings = cfg / 'settings.json'
        self.modes = state / 'modes.json'
        self.history = state / 'routes.json'
        self.journal = state / 'pending.json'

    def inspect(self):
        settings, modes, history = (read(p) for p in (self.settings, self.modes, self.history))
        require(settings is not None)
        doc = decode(settings[0])
        api = overrides(doc)
        actual = decode(modes[0]) if modes else dict.fromkeys(MODELS, 'ws')
        require(modes_valid(actual))
        effective = {m: ('auto' if a is None else 'chat' if a == 'chat' else
                         'sse' if actual[m] == 'sse' else 'ws') for m, a in api.items()}
        version = hashlib.sha256()
        for entry in (settings, modes, history):
            version.update(hashlib.sha256(entry[0] if entry else b'').digest())
        hist = decode(history[0]) if history else {}
        previous = hist.get('previous') if hist.get('after') == effective else None
        return {'version': version.hexdigest(), 'modes': effective,
                'previous': modes_valid(previous)}, (settings, modes, history), doc, previous

    def recover(self):
        pending = read(self.journal)
        if not pending:
            return
        tx = decode(pending[0])
        if not tx:
            return
        # Undo only a transaction whose durable commit record was never written.
        hist = read(self.history)
        if not hist or decode(hist[0]).get('tx') != tx['tx']:
            for path in (self.settings, self.modes):
                entry = read(path)
                if not entry:
                    require(path == self.modes and tx['original'] is None)
                    continue
                obj = decode(entry[0])
                if path == self.settings:
                    before = {k: API[m] for k, m in tx['previous'].items()}
                    now = overrides(obj)
                    after = {k: API[m] for k, m in tx['after'].items()}
                    if now == before:
                        continue
                    require(now == after, '路由发生外部变更，等待人工复核')
                    self.apply(obj, tx['previous'])
                else:
                    old = tx['original'] or dict.fromkeys(MODELS, 'ws')
                    if obj == old:
                        continue
                    require(obj == tx['after'], '模式发生外部变更，等待人工复核')
                    obj = old
                atomic(path, entry, encode(obj))
        atomic(self.journal, pending, encode({}))

    @staticmethod
    def apply(doc, modes):
        require(modes_valid(modes))
        apis = doc.setdefault('modelAPIs', {})
        for model, mode in modes.items():
            if mode == 'auto':
                apis.pop(PROVIDER+'/' + model, None)
            else:
                apis[PROVIDER+'/' + model] = API[mode]
        if not apis:
            del doc['modelAPIs']

    def change(self, request):
        self.recover()
        routes, (settings, modes, hist), doc, previous = self.inspect()
        require(request.get('version') == routes['version'], '版本冲突，请刷新', 409)
        before = routes['modes']
        if request['op'] == 'rollback':
            require(routes['previous'], '没有可回滚的版本', 409)
            after = previous
        else:
            model, mode = request['model'], request['mode']
            require(model in MODELS and mode in API, '未知模型或模式', 400)
            after = {**before, model: mode}
        if before == after and modes and decode(modes[0]) == before:
            return
        old_doc = copy.deepcopy(doc)
        self.apply(doc, after)
        tx = {'tx': secrets.token_hex(16), 'previous': before, 'after': after,
              'original': decode(modes[0]) if modes else None}
        atomic(self.journal, read(self.journal), encode(tx))
        try:
            if not modes or decode(modes[0]) != after:
                atomic(self.modes, modes, encode(after))
            if old_doc != doc:
                atomic(self.settings, settings, encode(doc))
            else:
                require(read(self.settings) == settings, '文件已更改，请刷新', 409)
            require(self.inspect()[0]['modes'] == after, '路由写入冲突', 409)
            atomic(self.history, hist, encode(tx))
        finally:
            self.recover()


class System:
    @staticmethod
    def unit(index, action):
        require((index, action) in {(0, 'restart'), (0, 'start'), (1, 'start'), (1, 'stop')})
        subprocess.run(['/usr/bin/systemctl', '--no-ask-password', action, UNIT[index]],
                       check=True, timeout=150, stdin=subprocess.DEVNULL,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                       env={'PATH': '/usr/bin:/bin', 'LANG': 'C'})

    @staticmethod
    def control(index, draining=None):
        conn = http.client.HTTPConnection('localhost', timeout=3)
        try:
            conn.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            conn.sock.settimeout(3)
            conn.sock.connect(f'/run/veyra-bridge-{PORT[index]}/ctl.sock')
            if draining is None:
                conn.request('GET', '/state')
            else:
                conn.request('POST', '/drain', encode({'draining': draining}),
                             {'Content-Type': 'application/json'})
            response = conn.getresponse()
            require(response.status == 200)
            result = decode(response.read(2097152))
            require(isinstance(result.get('instance'), str))
            if draining is not None:
                require(result.get('draining') is draining)
            else:
                require(isinstance(result.get('active'), list))
            return result
        finally:
            conn.close()

    def healthy(self, index):
        conn = http.client.HTTPConnection('127.0.0.1', PORT[index], timeout=2)
        try:
            conn.request('GET', '/ready')
            response = conn.getresponse()
            require(response.status == 200 and response.read(16) == b'ok')
            result = self.control(index)
            if result['draining']:
                self.control(index, False)
            return result['instance']
        finally:
            conn.close()

    def wait(self, index, old=None):
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            try:
                if self.healthy(index) != old:
                    return
            except (OSError, Failure, ValueError, http.client.HTTPException):
                pass
            time.sleep(.25)
        raise Failure('实例未就绪')

    def drain(self, index):
        # Allow Magpie to re-read its route before closing admission.
        time.sleep(1)
        instance = self.control(index, True)['instance']
        deadline = time.monotonic() + 900
        while time.monotonic() < deadline:
            state = self.control(index)
            require(state['instance'] == instance and state.get('draining') is True)
            if not state['active']:
                return instance
            time.sleep(.5)
        raise Failure('排空超时')


class Operations:
    def __init__(self, cfg=CFG, state=STATE, system=None):
        self.routes = Routes(cfg, state)
        self.providers = cfg / 'providers.json'
        self.marker = state / 'restart.json'
        self.system = system or System()
        self.lock = threading.RLock()
        self.busy = False
        self.status = {'stage': 'idle', 'message': '就绪'}

    def mark(self, stage, message):
        with self.lock:
            self.status = {'stage': stage, 'message': message}

    def endpoint(self):
        entry = read(self.providers)
        require(entry is not None)
        doc = decode(entry[0])
        matches = [v for v in doc['providers'] if v.get('id') == PROVIDER]
        require(len(matches) == 1 and matches[0].get('responses') in URL,
                '当前路由不是受管桥，停止切换', 409)
        return URL.index(matches[0]['responses']), entry, doc, matches[0]

    def switch(self, target):
        self.system.healthy(target)
        current, entry, doc, provider = self.endpoint()
        if current != target:
            provider['responses'] = URL[target]
            atomic(self.providers, entry, encode(doc))
        require(self.endpoint()[0] == target)

    def finish(self):
        self.system.wait(0)
        self.switch(0)
        self.mark('draining', '主实例就绪，等待备用请求完成')
        self.system.drain(1)
        require(self.endpoint()[0] == 0)
        self.system.healthy(0)
        self.system.unit(1, 'stop')
        atomic(self.marker, read(self.marker), encode({}))

    def recover(self):
        self.mark('recovery', '正在恢复主实例')
        current = self.endpoint()[0]
        if current == 1:
            self.system.unit(1, 'start')
            self.system.wait(1)
        self.system.unit(0, 'start')
        self.system.wait(0)
        self.switch(0)
        # Safe even if the previous worker stopped the standby before exiting.
        self.system.unit(1, 'start')
        self.system.wait(1)
        self.finish()

    def pending(self):
        entry = read(self.marker)
        return bool(entry and decode(entry[0]).get('pending'))

    def worker(self, recovery):
        try:
            if recovery:
                self.recover()
            else:
                require(self.endpoint()[0] == 0)
                atomic(self.marker, read(self.marker), encode({'pending': True}))
                self.system.unit(1, 'start')
                self.system.wait(1)
                self.switch(1)
                self.mark('draining', '已切备用，等待主实例请求完成')
                old = self.system.drain(0)
                require(self.endpoint()[0] == 1)
                self.system.healthy(1)
                self.mark('restarting', '正在重启主实例')
                self.system.unit(0, 'restart')
                self.system.wait(0, old)
                self.mark('restoring', '正在切回主实例')
                self.finish()
            self.mark('done', '主实例已恢复，备用已停止')
        except Exception:
            try:
                if recovery:
                    raise Failure('恢复失败')
                self.recover()
                self.mark('error', '重启未完成，已恢复主实例')
            except Exception:
                self.mark('error', '异常中止，保留可用实例；请检查路由并重试恢复')
        finally:
            with self.lock:
                self.busy = False

    def launch(self, recovery):
        self.busy = True
        self.mark('recovery' if recovery else 'starting', '恢复上次操作' if recovery else '准备备用实例')
        threading.Thread(target=self.worker, args=(recovery,), daemon=True).start()

    def handle(self, request):
        with self.lock:
            op = request.get('op')
            fields = {'state': {'op'}, 'restart': {'op', 'version'},
                      'route': {'op', 'version', 'model', 'mode'}, 'rollback': {'op', 'version'}}
            require(isinstance(op, str) and op in fields and set(request) <= fields[op]
                    and all(isinstance(v, str) for v in request.values()), '无效操作', 400)
            if op in ('route', 'rollback'):
                require(set(request) == fields[op], '缺少操作字段', 400)
            if op != 'state':
                require(not self.busy, '已有操作正在执行', 409)
                if op == 'restart':
                    version = self.routes.inspect()[0]['version']
                    require(request.get('version', version) == version, '版本冲突，请刷新', 409)
                    recovery = self.pending()
                    require(recovery or self.endpoint()[0] == 0, '备用实例已在使用', 409)
                    self.launch(recovery)
                else:
                    require(not self.pending(), '请先恢复上次重启', 409)
                    self.routes.change(request)
            return {'routes': self.routes.inspect()[0], 'ops': self.status.copy()}


def reply(ops, data):
    try:
        request = decode(data.decode('utf-8'))
        return {'ok': True, 'data': ops.handle(request)}
    except Failure as exc:
        return {'ok': False, 'status': exc.status, 'error': str(exc)}
    except (ValueError, RecursionError):
        return {'ok': False, 'status': 400, 'error': '无效 JSON'}
    except Exception:
        return {'ok': False, 'status': 503, 'error': '操作失败，请检查服务状态'}


class Handler(socketserver.StreamRequestHandler):
    timeout = 4

    def handle(self):
        identity = self.connection.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12)
        _, uid, _ = struct.unpack('3i', identity)
        if uid != self.server.panel_uid:
            result = {'ok': False, 'status': 403, 'error': '拒绝访问'}
        else:
            line = self.rfile.readline(4097)
            if len(line) > 4096 or not line.endswith(b'\n'):
                result = {'ok': False, 'status': 400, 'error': '无效请求帧'}
            else:
                result = reply(self.server.ops, line)
        self.wfile.write(json.dumps(result, ensure_ascii=False).encode() + b'\n')


def main():
    require(os.geteuid() == 0)
    os.umask(0o077)
    uid = pwd.getpwnam(USER).pw_uid
    gid = grp.getgrnam(USER).gr_gid
    for d in (RUN, STATE):
        info = d.lstat()
        require(d.resolve() == d and stat.S_ISDIR(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o022)
    lock = os.open(RUN / 'lock', os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    ops = Operations()
    ops.routes.recover()
    if ops.pending():
        ops.launch(True)
    if os.path.lexists(SOCK):
        require(stat.S_ISSOCK(SOCK.lstat().st_mode) and SOCK.lstat().st_uid == 0)
        SOCK.unlink()
    with socketserver.UnixStreamServer(str(SOCK), Handler) as server:
        server.panel_uid = uid
        server.ops = ops
        os.chown(SOCK, 0, gid)
        os.chmod(SOCK, 0o660)
        server.serve_forever()


if __name__ == '__main__':
    main()
