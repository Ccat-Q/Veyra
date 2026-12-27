"""Run with python3 -B ops-test.py. No production service or filesystem dependencies."""
import importlib.util
import json
import os
from pathlib import Path
import socket
import socketserver
import stat
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('local_ops', Path(__file__).with_name('ops.py'))
ops = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ops)


class Fake:
    def __init__(self):
        self.log = []
        self.fail_restart = self.main_down = False
        self.hold = threading.Event()
        self.hold.set()

    def unit(self, n, action):
        self.log.append((action, n))
        if action == 'restart' and self.fail_restart:
            raise RuntimeError('private error')

    def healthy(self, n):
        self.log.append(('check', n))
        if n == 0 and self.main_down:
            raise OSError('unavailable')

    def wait(self, n, old=None):
        self.healthy(n)

    def drain(self, n):
        self.log.append(('drain', n))
        if not self.hold.wait(3):
            raise RuntimeError('timeout')
        return 'old'


class TestOps(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.system = Fake()
        self.service = ops.Operations(self.root, self.root, self.system)
        self.routes = self.service.routes
        self.url = ops.URL[0]
        self.settings = {'modelAPIs': {ops.PROVIDER + '/' + m: 'responses' for m in ops.MODELS},
                         'redact': True, 'other': 'not-in-response'}
        self.settings['modelAPIs']['other/x'] = 'chat'
        self.routes.settings.write_bytes(ops.encode(self.settings))
        self.routes.settings.chmod(0o600)
        self.service.providers.write_bytes(ops.encode({'providers': [
            {'id': ops.PROVIDER, 'responses': self.url, 'key': 'not-in-response'},
            {'id': 'other', 'responses': self.url}]}))
        self.model = ops.MODELS[0]

    def rpc(self, op, **kwargs):
        result = ops.reply(self.service, ops.encode({'op': op, **kwargs}))
        self.assertNotIn('not-in-response', repr(result))
        return result

    def version(self):
        return self.rpc('state')['data']['routes']['version']

    def route(self, mode, version=None):
        return self.rpc('route', model=self.model, mode=mode, version=version or self.version())

    def wait(self):
        deadline = time.monotonic() + 3
        while self.service.busy and time.monotonic() < deadline:
            time.sleep(.01)
        self.assertFalse(self.service.busy)
        return self.rpc('state')['data']['ops']['stage']

    def test_modes_rollback_and_cas(self):
        initial = self.version()
        self.assertFalse(self.rpc('state')['data']['routes']['previous'])
        for mode in ['sse', 'chat', 'auto', 'ws']:
            with self.subTest(mode=mode):
                result = self.route(mode)
                self.assertTrue(result['ok'], result)
                self.assertEqual(result['data']['routes']['modes'][self.model], mode)
                self.assertEqual(stat.S_IMODE(self.routes.modes.stat().st_mode), 0o644)
                self.assertEqual(stat.S_IMODE(self.routes.settings.stat().st_mode), 0o600)
                settings = json.loads(self.routes.settings.read_bytes())
                self.assertEqual(settings['modelAPIs'].get(ops.PROVIDER + '/' + self.model), ops.API[mode])
                self.assertTrue(settings['redact'])
                self.assertEqual(settings['modelAPIs']['other/x'], 'chat')
        self.assertNotEqual(initial, self.version())
        self.assertEqual(self.route('auto', initial)['status'], 409)
        current = self.version()
        self.assertTrue(self.rpc('rollback', version=current)['ok'])
        self.assertEqual(self.rpc('state')['data']['routes']['modes'][self.model], 'auto')
        self.assertEqual(self.rpc('rollback', version=current)['status'], 409)

    def test_no_generic_operations(self):
        for request in [dict(op='exec'),dict(op='route', model='x', mode='chat', version=self.version()),
                        dict(op='restart', unit='other'),dict(op='rollback'),dict(op='state', path='/'),
                        dict(op='route', model=self.model, mode='typo', version=self.version()),dict(op=[])]:
            self.assertEqual(ops.reply(self.service, ops.encode(request))['status'], 400)
        self.assertEqual(ops.reply(self.service,b'{"op":"state","op":"restart"}')['status'], 400)
        self.assertEqual(self.system.log, [])

    def test_reject_symlink(self):
        self.routes.modes.symlink_to(self.routes.settings)
        self.assertEqual(self.rpc('state')['status'], 503)

    def test_outside_writer(self):
        version = self.version()
        before = ops.read(self.routes.settings)
        self.routes.settings.write_bytes(ops.encode({**self.settings,'extra':2}))
        self.assertEqual(self.route('chat',version)['status'],409)
        with self.assertRaises(ops.Failure):
            ops.atomic(self.routes.settings,before,b'{}')
        self.assertEqual(json.loads(self.routes.settings.read_bytes())['extra'],2)

    def test_two_callers(self):
        version = self.version()
        results = []
        threads = [threading.Thread(target=lambda m=m:results.append(self.route(m, version)))
                   for m in ('chat','auto')]
        for t in threads:t.start()
        for t in threads:t.join()
        self.assertEqual(sorted(r.get('status',200) for r in results),[200,409])

    def test_interrupted_transaction(self):
        self.route('sse')
        atomic = ops.atomic
        def inject(path, old, data):
            if path == self.routes.history:
                raise OSError('failed')
            return atomic(path,old,data)
        with patch.object(ops,'atomic',inject):
            self.assertEqual(self.route('chat')['status'],503)
        self.assertEqual(json.loads(self.routes.settings.read_bytes()),self.settings)
        self.assertEqual(self.rpc('state')['data']['routes']['modes'][self.model],'sse')
        self.assertEqual(ops.decode(self.routes.journal.read_bytes()),{})

    def test_async_restart(self):
        self.system.hold.clear()
        self.assertTrue(self.rpc('restart')['ok'])
        self.assertEqual(self.route('sse')['status'],409)
        self.assertEqual(self.rpc('restart')['status'],409)
        self.system.hold.set()
        self.assertEqual(self.wait(),'done')
        self.assertEqual(self.service.endpoint()[0],0)
        self.assertFalse(self.service.pending())
        actions=[x for x in self.system.log if x[0]!='check']
        self.assertEqual(actions,[('start',1),('drain',0),('restart',0),('drain',1),('stop',1)])
        self.assertEqual(ops.decode(self.service.providers.read_bytes())['providers'][1]['responses'],self.url)

    def test_failed_restart_and_recovery(self):
        self.system.fail_restart = True
        self.rpc('restart')
        self.assertEqual(self.wait(),'error')
        self.assertEqual(self.service.endpoint()[0],0)
        self.assertFalse(self.service.pending())
        self.system.main_down = True
        self.rpc('restart')
        self.assertEqual(self.wait(),'error')
        self.assertEqual(self.service.endpoint()[0],1)
        self.assertTrue(self.service.pending())
        self.assertEqual(self.route('sse')['status'],409)
        self.system.main_down = False
        self.rpc('restart')
        self.assertEqual(self.wait(),'done')
        self.assertEqual(self.service.endpoint()[0],0)
        self.assertFalse(self.service.pending())

    def test_socket(self):
        sock = str(self.root / 'test.sock')
        with socketserver.UnixStreamServer(sock,ops.Handler) as server:
            server.ops = self.service
            for uid,expected in [(os.getuid(),True),(os.getuid()+1,False)]:
                server.panel_uid=uid
                t=threading.Thread(target=server.handle_request);t.start()
                with socket.socket(socket.AF_UNIX) as client:
                    client.settimeout(2);client.connect(sock)
                    if expected:client.sendall(b'{"op":"state"}\n')
                    self.assertEqual(json.loads(client.recv(4096))['ok'],expected)
                t.join()


if __name__=='__main__':
    unittest.main()
