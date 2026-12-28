#!/usr/bin/env python3
"""Local Veyra telemetry: the only writer is this process's private SQLite file."""
import gzip, zlib, sys, heapq
from importlib.util import spec_from_file_location, module_from_spec
import pwd, socket, struct, collections, datetime as dt, hashlib, json, math, os, pathlib, re, socketserver, sqlite3, stat, threading, time, uuid
from pathlib import Path

_health_spec=spec_from_file_location('usage_health',Path(__file__).resolve().with_name('usage_health.py'))
_health=module_from_spec(_health_spec)
_health_spec.loader.exec_module(_health)

PROVIDER = os.getenv('VEYRA_PROVIDER') or 'ovone'

ROOT=Path(os.getenv('VEYRA_INPUT','/run/veyra-input'))
DB='/var/lib/veyra-data/metrics.db'
SOCK='/run/veyra-data/data.sock'
DAY=86400000
MODELS={'gpt-6.1-sol','gpt-6.2-sol','gpt-6.3-astra'}
ARCH=re.compile(r'\d{4}-\d{2}-\d{2}/\d{6}-[a-fA-F0-9]{16}',re.ASCII)
MAX_BODY=16*1024*1024
MAX_LINE=512*1024

def now():return int(time.time()*1000)
def number(v):return v if type(v) is int and 0<=v<2**53 else None
def uid(v):
    try:return str(uuid.UUID(v)) if isinstance(v,str) else None
    except ValueError:return None

def rid(v):return hashlib.sha256(v.encode()).hexdigest() if isinstance(v,str) and re.fullmatch(r'[\w.-]{1,180}',v,re.ASCII) else None

def dump(v):return json.dumps(v,ensure_ascii=False,separators=(',',':'),allow_nan=False)
class Bad(Exception):
    def __init__(self,code,msg):self.code=code;self.msg=msg

# Only render selected user/assistant text. No tools, system prompts, attachments,
# thinking, headers, cookies, parameters, error payloads or arbitrary JSON blobs.
RULES=[
 r'(?im)^.*(?:authorization|set-cookie|cookie\s*[:=]|password|passwd|api[ _-]?key|access[ _-]?key|secret|token\s*[:=]|密钥|密码|口令|验证码|private key|bearer\s).*$' ,
 r'(?i)(?:https?|wss?|ftp|data|file)://?[^\s]+|data:[^\s]+|(?:sk|key|ghp|gho|xoxb)[-_][\w.-]+',
 r'(?i)[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}',r'(?<!\w)(?:\d{1,3}\.){3}\d{1,3}(?!\w)',
 r'(?i)(?:[a-f0-9]{0,4}:){2,}[a-f0-9:]+',r'(?:\+?\d[ ()-]?){7,}',r'[A-Za-z0-9_+=/.-]{22,}',
 r'(?:/home/|/root/|/Users/|[a-zA-Z]:\\)[^\s]+',r'\{\{[^{}]*\}\}',r'[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]']
# Bound regex input to avoid pathological scans.
def mask(s):
    if not isinstance(s,str):return ''
    if '-----BEGIN' in s:return '[已隐藏]'
    s='\n'.join(line if len(line)<=2048 else '[长行已隐藏]' for line in s.splitlines())
    for rule in RULES:s=re.sub(rule,'[已隐藏]',s)
    return s

def render(archive):
    truncated=any(archive.get('call',{}).get(k) for k in ['requestTruncated','responseTruncated'])
    def extract(obj,response):
        nonlocal truncated
        body=obj.get('body','')
        if response and isinstance(body,str) and 'data:' in body:
            parts=[]
            for line in body.splitlines():
                if not line.startswith('data:'):continue
                try:e=json.loads(line[5:])
                except ValueError:continue
                if not isinstance(e,dict):continue
                if e.get('type')=='response.output_text.delta':v=e.get('delta')
                elif isinstance(e.get('choices'),list) and e['choices']:v=(e['choices'][0].get('delta') or {}).get('content')
                else:continue
                if isinstance(v,str):parts.append(v)
            return ''.join(parts)
        if isinstance(body,str):
            try:body=json.loads(body)
            except ValueError:return ''
        if not isinstance(body,dict):return ''
        if response and body.get('choices'):items=[v.get('message',{}) for v in body['choices']]
        elif response:items=body.get('output',[])
        else:items=body.get('messages',body.get('input',[]))
        if isinstance(items,str):return items
        result=[]
        for v in items:
            if not isinstance(v,dict) or v.get('type','message')!='message' or v.get('role') not in ('user','assistant'):continue
            text=v.get('content','')
            if isinstance(text,list):text=''.join(part['text'] for part in text if isinstance(part,dict) and part.get('type') in ('input_text','output_text','text') and isinstance(part.get('text'),str))
            if isinstance(text,str) and text:result.append(v['role']+': '+text)
        return '\n'.join(result)
    data={}
    for k in ['request','response']:
        s=extract(archive.get(k,{}),k=='response')
        if len(s)>65536:
            truncated=True;s=s[-65536:].partition('\n')[2]
        data[k]=mask(s) or '[无可显示的脱敏文本]'
    return dict(data,truncated=truncated)

class Store:
    def __init__(self,root=ROOT,db=DB):
        self.root=Path(root);self.lock=threading.RLock();self.db=sqlite3.connect(db,check_same_thread=False)
        self.db.row_factory=sqlite3.Row
        self.db.executescript('''PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS segments(name TEXT PRIMARY KEY,signature TEXT);
        CREATE TABLE IF NOT EXISTS cursor(dev,ino,pos,anchor,skip);
        CREATE TABLE IF NOT EXISTS usage(id TEXT PRIMARY KEY,t INTEGER,model TEXT,archive TEXT,route INTEGER,rid TEXT,bid TEXT,retry INTEGER,payload TEXT);
        CREATE TABLE IF NOT EXISTS bridge(id TEXT PRIMARY KEY,t INTEGER,model TEXT,rid TEXT,payload TEXT);
        CREATE INDEX IF NOT EXISTS ut ON usage(t);
        CREATE INDEX IF NOT EXISTS bt ON bridge(t);
        CREATE INDEX IF NOT EXISTS ur ON usage(rid);
        CREATE INDEX IF NOT EXISTS br ON bridge(rid);
        CREATE INDEX IF NOT EXISTS ub ON usage(bid);
        CREATE INDEX IF NOT EXISTS retryix ON usage(retry) WHERE retry>0;
        ''');self.clean=0;self.stale=False;self.next_scan=0;self.segment_error=False
    def archive(self,path,route,body=False):
        if not path or not ARCH.fullmatch(path):return None
        day,name=path.split('/');fd=os.open(self.root/'request-archive',os.O_DIRECTORY|os.O_NOFOLLOW)
        try:
            sub=os.open(day,os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fd)
            try:f=os.open(name+'.json',os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=sub)
            finally:os.close(sub)
        finally:os.close(fd)
        with os.fdopen(f,'rb') as fh:
            st=os.fstat(f)
            if not stat.S_ISREG(st.st_mode) or st.st_nlink!=1:return None
            if body:
                if st.st_size>MAX_BODY:raise Bad(413,'正文超过上限')
                doc=json.loads(fh.read(MAX_BODY+1))
                if doc.get('id')!=path or doc.get('call',{}).get('route')!=route:return None
                masked=doc.get('call',{}).get('masked') or {}
                if not isinstance(masked,dict) or not number(masked.get('n')):raise Bad(403,'无网关脱敏确认，不提供正文')
                return render(doc)
            # Only inspect the archive identity and upstream response metadata.
            head=fh.read(4096);fh.seek(max(0,st.st_size-65536));tail=fh.read(65536)
            if st.st_size<=65536:doc=json.loads(tail)
            else:
                left=head.partition(b'\n  "request":')[0].rstrip().rstrip(b',')
                right=tail.rpartition(b'\n  "upstream":')[2]
                if not right:return None
                doc=json.loads(left+b',"upstream":'+right)
            if doc.get('id')!=path or doc.get('call',{}).get('route')!=route:return None
            upstream=doc.get('upstream') or []
            if not upstream:return None
            headers=upstream[-1].get('response') or {}
            ids=[v for k,v in headers.items() if k.lower()=='x-veyra-bridge-id']
            if len(ids)!=1:return None
            v=ids[0];return uid(v[0] if isinstance(v,list) and len(v)==1 else v)
    def insert(self,x,cut):
        if x.get('kind') or x.get('handed_on') or not x.get('ep'):return
        m=x.get('model');provider=x.get('provider')
        if provider==PROVIDER:pass
        elif not provider and isinstance(m,str) and m.startswith(PROVIDER+'/'):m=m[len(PROVIDER)+1:]
        else:return
        if m not in MODELS:return
        start=int(dt.datetime.fromisoformat(x['t']).timestamp()*1000)
        if not cut<=start<=cut+30*DAY+60000:return
        dur=number(x.get('ms')) or 0;ep=x['ep'];route=number(x.get('route_id'));arc=x.get('archive');arc=arc if isinstance(arc,str) and ARCH.fullmatch(arc) else None
        ident=str(uuid.uuid5(uuid.NAMESPACE_URL,dump([x['t'],route,m,arc])))
        caller=x.get('callerKeyName') or x.get('agent') or ''
        caller=caller if isinstance(caller,str) and re.fullmatch(r'[\w .-]{1,48}',caller) and mask(caller)==caller else ''
        status=number(x.get('status')) or 0
        data=dict(id=ident,model=m,start=start,end=start+dur,caller=caller,stage='completed' if status==200 and x.get('stop') not in ('failed','error') else 'failed',status=status,test=x.get('callerKeyName')=='veyra-panel-probe',archive=bool(arc),ep=ep if re.fullmatch(r'[/\w. →-]{1,90}',ep) else '',tries=number(x.get('tries')) or 1)
        for k,f in [('ttftMs','ttft_ms'),('maskMs','masking_ms'),('input','in'),('output','out'),('cache','cache_read'),('textMs','first_text_ms'),('reasoningMs','first_reasoning_ms')]:data[k]=number(x.get(f))
        if ep=='/v1/chat/completions':data['transport']='chat'
        self.db.execute('INSERT OR IGNORE INTO usage VALUES(?,?,?,?,?,?,?,?,?)',(ident,start,m,arc,route,rid(x.get('response_id')),None,1 if arc else 0,dump(data)))
    def insert_line(self,line,cut):
        if b'gpt-6.' not in line:return
        try:self.insert(json.loads(line),cut)
        except (ValueError,TypeError,KeyError,AttributeError,OverflowError,RecursionError):pass
    def recover(self,cut):
        if time.monotonic()<self.next_scan:return
        self.next_scan=time.monotonic()+30
        try:directory=os.open(self.root/'usage-archive',os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
        except FileNotFoundError:self.segment_error=False;return
        except OSError:self.segment_error=True;return
        try:
            self.segment_error=False
            try:names=os.listdir(directory)
            except OSError:self.segment_error=True;return
            for name in sorted(names,reverse=True):
                if not re.fullmatch(r'usage-[0-9]{1,16}\.jsonl\.gz',name):continue
                try:
                    with os.fdopen(os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=directory),'rb') as f:
                        st=os.fstat(f.fileno())
                        if not stat.S_ISREG(st.st_mode) or st.st_nlink!=1:
                            self.segment_error=True;continue
                        if st.st_mtime*1000<cut:continue
                        sig=str((st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns))
                        if self.db.execute('SELECT 1 FROM segments WHERE name=? AND signature=?',(name,sig)).fetchone():continue
                        self.db.execute('SAVEPOINT backfill')
                        try:
                            with gzip.GzipFile(fileobj=f) as stream:
                                skip=False
                                while True:
                                    line=stream.readline(MAX_LINE+1)
                                    if not line:break
                                    if stream.tell()>256*1024*1024:raise ValueError('segment limit')
                                    complete=line.endswith(b'\n')
                                    if complete and not skip and len(line)<=MAX_LINE:self.insert_line(line,cut)
                                    skip=not complete
                            self.db.execute('INSERT OR REPLACE INTO segments VALUES(?,?)',(name,sig))
                        except Exception:
                            self.db.execute('ROLLBACK TO backfill');raise
                        finally:self.db.execute('RELEASE backfill')
                        self.next_scan=0;break
                except (OSError,EOFError,zlib.error,ValueError):self.segment_error=True
        finally:os.close(directory)
    def ingest(self):
        with self.lock,self.db:
            cut=now()-30*DAY
            if self.clean<cut:
                for t in ['usage','bridge']:self.db.execute('DELETE FROM '+t+' WHERE t<?',(cut,))
                self.clean=cut+60000
            self.recover(cut)
            try:f=open(self.root/'usage.jsonl','rb')
            except FileNotFoundError:return
            with f:
                st=os.fstat(f.fileno());self.stale=st.st_nlink==0;cursor=self.db.execute('SELECT * FROM cursor').fetchone();pos=skip=0
                def anchor(n):
                    f.seek(max(0,n-128));return hashlib.sha256(f.read(min(128,n))).digest()
                if cursor and (cursor['dev'],cursor['ino'])==(st.st_dev,st.st_ino) and cursor['pos']<=st.st_size and anchor(cursor['pos'])==cursor['anchor']:pos=cursor['pos'];skip=cursor['skip']
                f.seek(pos)
                for _ in range(50000):
                    line=f.readline(MAX_LINE)
                    if not line:break
                    if not line.endswith(b'\n'):
                        if len(line)<MAX_LINE:break
                        skip=1;pos=f.tell();continue
                    pos=f.tell()
                    if skip:skip=0;continue
                    self.insert_line(line,cut)
                self.db.execute('DELETE FROM cursor');self.db.execute('INSERT INTO cursor VALUES(?,?,?,?,?)',(st.st_dev,st.st_ino,pos,anchor(pos),skip))
            for r in self.db.execute('SELECT id,archive,route,retry FROM usage WHERE retry>0 ORDER BY t DESC LIMIT 300').fetchall():
                n=0;bid=None
                try:bid=self.archive(r['archive'],r['route'])
                except (OSError,ValueError,TypeError,AttributeError,IndexError,RecursionError):n=r['retry']+1 if r['retry']<10 else 0
                self.db.execute('UPDATE usage SET bid=?,retry=? WHERE id=?',(bid,n,r['id']))
    def sync(self,rows):
        if not isinstance(rows,list) or len(rows)>500:raise Bad(400,'批次无效')
        with self.lock,self.db:
            for x in rows:
                if not isinstance(x,dict):raise Bad(400,'记录无效')
                bid=uid(x.get('id'));m=x.get('model');t=number(x.get('start'))
                if not bid or m not in MODELS or not t:raise Bad(400,'记录无效')
                if not now()-30*DAY<=t<=now()+60000:continue
                b=dict(id=bid,start=t,model=m,instance=uid(x.get('instance')),remap=x.get('remap') is True,test=x.get('test') is True,archive=False)
                if x.get('mode')=='delta' and uid(x.get('parentId')):b['parentId']=uid(x['parentId'])
                for k in ('end','status','bytesIn','bytesOut','firstEventMs','reasoningMs','textMs','toolMs'):b[k]=number(x.get(k))
                for k,values in [('mode',['full','delta']),('transport',['chat','ws','sse'])]:
                    if x.get(k) in values:b[k]=x[k]
                if x.get('mode')=='full' and x.get('fullReason') in (
                    'no_new_input','no_live_chain','invalid_item','output_changed','tool_history_changed',
                    'history_changed','tool_call_changed','ambiguous_calls','call_id_collision','tool_results_mismatch',
                    'ambiguous_chain','previous_response_missing','ws_fallback','chain_closed','chain_expired',
                    'chain_evicted','chain_busy','capacity','cooldown','ineligible','forced_http','chain_error','chain_unusable'):
                    b['fullReason']=x['fullReason']
                    if b['fullReason'] in ('history_changed','output_changed','tool_history_changed','tool_call_changed'):
                        if x.get('diffKind') in ('history','tool_result','output','reasoning','web_search_call','output_structure','function_call'):
                            b['diffKind']=x['diffKind']
                        for field,low in [('diffIndex',0),('toolBytesDelta',-33554432)]:
                            value=x.get(field)
                            if type(value) is int and low<=value<=33554432:b[field]=value
                for k in ['stage','reason']:
                    v=x.get(k);b[k]=v if isinstance(v,str) and re.fullmatch('[A-Za-z0-9_. -]{1,60}',v) else ''
                self.db.execute('INSERT OR IGNORE INTO bridge VALUES(?,?,?,?,?)',(bid,t,m,rid(x.get('responseId')),dump(b)))
        return {}
    def merged(self,cut):
        # Resolve strong IDs before fallback IDs; duplicate or conflicting identifiers stay separate.
        q='''SELECT u.*, b.payload AS matched,b.id AS bridgeId FROM usage u LEFT JOIN bridge b ON b.model=u.model AND
          ((u.bid IS NOT NULL AND b.id=u.bid AND (SELECT count(*) FROM usage WHERE bid=u.bid)=1 AND (u.rid IS NULL OR b.rid IS NULL OR u.rid=b.rid)) OR
          (u.bid IS NULL AND u.rid=b.rid AND (SELECT count(*) FROM bridge WHERE rid=u.rid)=1 AND (SELECT count(*) FROM usage WHERE rid=u.rid)=1 AND NOT EXISTS (SELECT 1 FROM usage WHERE bid=b.id))) WHERE u.t>=?'''
        seen=set()
        for r in self.db.execute(q,(now()-30*DAY,)):
            if r['bridgeId']:seen.add(r['bridgeId'])
            if r['t']<cut:continue
            v=json.loads(r['payload'])
            if r['matched']:
                b=json.loads(r['matched']);v['test']|=b['test'];v['id']=b['id']
                for k in ['instance','parentId','mode','transport','remap','bytesIn','bytesOut','firstEventMs','reasoningMs','textMs','toolMs','reason','fullReason','diffKind','diffIndex','toolBytesDelta']:
                    if b.get(k) is not None:v[k]=b[k]
                if b.get('stage') and v['stage']=='completed':v['stage']=b['stage']
            yield v,r
        for r in self.db.execute('SELECT * FROM bridge WHERE t>=?',(cut,)):
            if r['id'] not in seen:yield json.loads(r['payload']),None
    def rpc(self,x):
        if not isinstance(x,dict):raise Bad(400,'参数无效')
        op=x.get('op')
        if op=='sync':return self.sync(x.get('rows'))
        if op=='body':
            with self.lock:
                for v,r in self.merged(now()-30*DAY):
                    if r and v['id']==x.get('id') and r['archive']:
                        try:result=self.archive(r['archive'],r['route'],True)
                        except (OSError,ValueError,TypeError,AttributeError,IndexError,RecursionError):break
                        if result:return result
            raise Bad(404,'归档不可用')
        if op!='state':raise Bad(400,'未知操作')
        mins=x.get('minutes',30)
        if type(mins)!=int or not 15<=mins<=43200:raise Bad(400,'时间范围无效')
        cut=now()-mins*60000
        with self.lock:return self.window(cut,mins)

    def window(self,cut,mins):
        def keep(heap,limit,entry):
            if len(heap)<limit:heapq.heappush(heap,entry)
            elif entry[:2]>heap[0][:2]:heapq.heapreplace(heap,entry)
        def percentile(values,q):
            return values[math.ceil(len(values)*q)-1] if values else None
        recent=[];health=[];latencies=[]
        groups=collections.defaultdict(lambda:[0,0,[]]);span=max(1,math.ceil(mins/60))*60000
        costs=collections.defaultdict(lambda:[0,0,0,0])
        stats=dict(total=0,success=0,full=0,delta=0,bytesIn=0,bytesOut=0)
        keys=('id','instance','model','caller','stage','status','start','mode','input','cache','parentId','fullReason','toolBytesDelta')
        for index,(v,_) in enumerate(self.merged(cut)):
            entry=(v['start'],-index,v)
            keep(recent,500,entry)
            if v.get('test'):continue
            keep(health,_health.MAX_ROWS+1,(entry[0],entry[1],{k:v[k] for k in keys if k in v}))
            ok=200<=(v.get('status') or 0)<300 and v.get('stage') not in ('failed','cancelled','aborted')
            stats['total']+=1;stats['success']+=int(ok)
            if v.get('mode') in ('full','delta') and v.get('transport')=='ws':stats[v['mode']]+=1
            for field in ('bytesIn','bytesOut'):stats[field]+=v.get(field) or 0
            group=groups[v['start']//span*span];group[0]+=1;group[1]+=int(not ok)
            if ok and v.get('ttftMs') is not None:
                latencies.append(v['ttftMs']);group[2].append(v['ttftMs'])
            if not ok or v.get('stage')!='completed':continue
            i,h=v.get('input'),v.get('cache')
            if i is None or h is None or not i+h:continue
            key=tuple(v.get(k) or '' for k in ('caller','model','transport','mode','fullReason'))
            bucket=costs[key];bucket[0]+=1;bucket[1]+=i;bucket[2]+=h;bucket[3]+=int(not h)
        uncached=sum(b[1] for b in costs.values());cached=sum(b[2] for b in costs.values())
        stats['cacheUsage']=dict(input=uncached,cache=cached,hitRate=cached/(uncached+cached) if cached+uncached else None,
            requests=sum(b[0] for b in costs.values()),zeroHits=sum(b[3] for b in costs.values()))
        stats['cacheGroups']=[dict(caller=c,model=m,transport=t,mode=mode,fullReason=r,requests=n,
            input=i,cache=h,zeroHits=z,hitRate=h/(i+h))
            for (c,m,t,mode,r),(n,i,h,z) in sorted(costs.items(),key=lambda pair:-pair[1][1])[:100]]
        stats['cacheGroupCount']=len(costs)
        latencies.sort()
        stats.update(p50=percentile(latencies,.5),p90=percentile(latencies,.9),
            series=[dict(time=t,total=n,failed=f,p50=percentile(sorted(a),.5)) for t,(n,f,a) in sorted(groups.items())])
        stats['usageHealth']=_health.summarize(v for _,_,v in sorted(health,reverse=True))
        stats['ingestion']=dict(staleMount=self.stale,archiveError=self.segment_error)
        return dict(rows=[v for _,_,v in sorted(recent,reverse=True)],stats=stats)

class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        self.request.settimeout(4)
        try:
            buf=self.rfile.readline(MAX_LINE)
            if not buf.endswith(b'\n'):raise Bad(400,'请求过大')
            result={'ok':True,'data':self.server.store.rpc(json.loads(buf))};out=dump(result).encode()
        except Bad as e:out=dump(dict(ok=False,status=e.code,error=e.msg)).encode()
        except Exception:out=b'{"ok":false,"status":400,"error":"invalid request"}'
        try:self.wfile.write(out+b'\n')
        except OSError:pass

class Server(socketserver.ThreadingUnixStreamServer):
    daemon_threads=True
    def __init__(self,address,handler,peer_uid=None):
        self.peer_uid=pwd.getpwnam('veyra-panel').pw_uid if peer_uid is None else peer_uid
        super().__init__(address,handler)
    def verify_request(self,request,client_address):
        try:
            _,user,_=struct.unpack('3i',request.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,struct.calcsize('3i')))
            return user==self.peer_uid
        except OSError:return False

def main():
    if os.geteuid()==0:raise SystemExit('Run under restricted service UID')
    os.umask(0o077);db=Store();db.ingest()
    rebind=threading.Event()
    def follow(srv):
        while not rebind.wait(2):
            try:
                db.ingest()
                if db.stale and os.getenv('VEYRA_REBIND_ON_UNLINK')=='1':
                    print('usage mount unlinked; reopening service namespace',file=sys.stderr,flush=True)
                    rebind.set();srv.shutdown();return
            except Exception:print('ingestion failed',flush=True)
    if os.path.lexists(SOCK):
        st=os.lstat(SOCK)
        if st.st_uid!=os.geteuid() or not stat.S_ISSOCK(st.st_mode):raise RuntimeError('unsafe socket path')
        os.unlink(SOCK)
    with Server(SOCK,Handler) as srv:
        os.chmod(SOCK,0o660);srv.store=db
        threading.Thread(target=follow,args=(srv,),daemon=True).start()
        srv.serve_forever()
    if rebind.is_set():raise SystemExit(75)
if __name__=='__main__':main()
