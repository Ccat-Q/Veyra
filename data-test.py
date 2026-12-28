#!/usr/bin/env python3
"""Isolated stdlib tests. Never opens the production database or journal."""
import gzip, datetime as dt, json, os, socket, tempfile, threading, unittest, uuid
from pathlib import Path
import data

MODEL='gpt-6.1-sol'
class Cases(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup);self.path=Path(tmp.name)
        self.s=data.Store(self.path,self.path/'db');self.addCleanup(self.s.db.close)
        self.log=self.path/'usage.jsonl';self.log.touch();self.t=data.now()-4000
    def line(self,n=1,**kw):
        row={'t':dt.datetime.fromtimestamp((self.t+n)/1000,dt.timezone.utc).isoformat(),'route_id':n,'ms':2000,'model':MODEL,'provider':data.PROVIDER,'status':200,'ep':'/v1/responses','ttft_ms':n,'callerKeyName':'client','archive':f'2026-12-26/012345-{n:016x}','response_id':f'resp_{n}'}
        return json.dumps({**row,**kw})+'\n'
    def bridge(self,n=1,**kw):
        return dict({'id':str(uuid.uuid4()),'instance':str(uuid.uuid4()),'status':200,'stage':'completed','model':MODEL,'responseId':f'resp_{n}','test':False,'start':self.t,'end':self.t+1500,'transport':'ws','mode':'delta','bytesIn':1200000,'bytesOut':800,'remap':True},**kw)
    def sync(self,*a):self.s.rpc({'op':'sync','rows':list(a)})
    def state(self):return self.s.rpc({'op':'state','minutes':15})
    def fixture(self,header,sz=100):
        arc=json.loads(self.line())['archive'];path=self.path/'request-archive'/(arc+'.json');path.parent.mkdir(parents=True)
        request=dict(input=[{'role':'system','content':'secret-system'},{'role':'user','content':'hello\nCookie: auth=LEAK\ntext\nhttps://localhost/?k=LEAK\n密码: LEAK\n123456789012\na@b.com\n10.1.1.1\nBearer LEAK\n'},{'type':'reasoning','content':'invisible'},{'role':'assistant','content':'W'*sz}]);events=[{'type':'response.reasoning.delta','delta':'LEAK'},{'type':'response.output_text.delta','delta':'Hello world\nApi_'},{'type':'response.output_text.delta','delta':'Key: LEAK'}];doc=dict(id=arc,call=dict(route=1,masked={'n':1}),request=dict(headers={'Authorization':'LEAK'},body=json.dumps(request)),response=dict(body='\n'.join('data: '+json.dumps(z) for z in events)),upstream=[dict(response={'X-Veyra-Bridge-Id':[header]})]);path.write_text(json.dumps(doc,indent=2));return path
    def test_ingest(self):
        self.log.write_text(self.line()+self.line()+self.line(2,handed_on=True)+self.line(3,kind='web_search')+'{bad}\n'+self.line(4)[:-1]);self.s.ingest();self.assertEqual(self.state()['stats']['total'],1)
        with self.log.open('a') as f:f.write('\n')
        self.s.ingest();self.assertEqual(self.state()['stats']['total'],2)
        self.log.write_text(self.line(5));self.s.ingest();self.assertEqual(self.state()['stats']['total'],3)
        self.log.rename(self.path/'prev');self.log.write_text(self.line(5)+self.line(6));self.s.ingest();self.assertEqual(self.state()['stats']['total'],4)
    def test_exact(self):
        b=self.bridge();self.sync(b,b);self.log.write_text(self.line());self.s.ingest();r=self.state();self.assertEqual(r['stats']['total'],1);self.assertEqual(r['rows'][0]['id'],b['id']);self.assertEqual(r['rows'][0]['caller'],'client');self.assertEqual(r['stats']['bytesOut'],800);self.assertNotIn('resp_1',str(r))
        self.sync(self.bridge());self.assertFalse(any(v.get('caller') and v.get('mode') for v in self.state()['rows']))
    def test_header(self):
        b=self.bridge(responseId='');self.log.write_text(self.line());self.s.ingest();self.sync(b);self.assertEqual(self.state()['stats']['total'],2);self.fixture(b['id'],80000);self.s.ingest();self.assertEqual(self.state()['stats']['total'],1)
    def test_body(self):
        b=self.bridge();arc=self.fixture(b['id']);self.log.write_text(self.line());self.s.ingest();self.sync(b);body=self.s.rpc(dict(op='body',id=b['id']));self.assertIn('hello',body['request']);self.assertIn('Hello world',body['response'])
        for bad in ['secret-system','LEAK','123456789','a@b.com','10.1.1.1','invisible']:self.assertNotIn(bad,str(body))
        self.assertNotIn('LEAK',str(self.state()));self.assertNotIn('Hello world',str(list(self.s.db.iterdump())))
        arc.rename(self.path/'real');arc.symlink_to(self.path/'real')
        with self.assertRaises(data.Bad):self.s.rpc(dict(op='body',id=b['id']))
    def test_restrict(self):
        self.log.write_text(self.line(1,archive='../../unsafe')+self.line(2,callerKeyName='veyra-panel-probe')+self.line(3,t='2001-01-01T12:01:01Z')+self.line(4,provider='other')+self.line(5,status=502)+self.line(6,model='unknown'));self.s.ingest();self.sync(self.bridge(7,test=True));q=self.state();self.assertEqual(q['stats']['total'],2);self.assertEqual(q['stats']['success'],1);self.assertEqual(q['stats']['p50'],1);self.assertFalse(next(v for v in q['rows'] if v.get('ttftMs')==1)['archive'])
        with self.assertRaises(data.Bad):self.s.rpc(dict(op='body',id='../bad'))
        with self.assertRaises(data.Bad):self.s.rpc(dict(op='state',minutes=43201))
        self.s.db.execute('UPDATE usage SET t=0');self.s.db.execute('UPDATE bridge SET t=0');self.s.clean=0;self.s.ingest();self.assertEqual(len(self.state()['rows']),0)
    def test_full_reason(self):
        self.sync(self.bridge(mode='full',fullReason='tool_history_changed'),self.bridge(2,mode='full',fullReason='private'),self.bridge(3,fullReason='output_changed'))
        self.log.write_text(self.line());self.s.ingest();rows=self.state()['rows']
        self.assertEqual([r['fullReason'] for r in rows if 'fullReason' in r],['tool_history_changed'])
        self.assertEqual(next(r for r in rows if r.get('caller'))['fullReason'],'tool_history_changed')
    def test_window_usage(self):
        self.sync(self.bridge(mode='full',fullReason='chain_closed'),self.bridge(2,mode='full',fullReason='tool_history_changed',diffIndex=3,diffKind='tool_result',toolBytesDelta=-111))
        self.log.write_text(''.join(self.line(i,**{'in':3,'cache_read':7}) for i in range(1,503))+
            self.line(503,status=500,**{'in':900,'cache_read':0})+self.line(504,callerKeyName='veyra-panel-probe',**{'in':900,'cache_read':0}))
        self.s.ingest();view=self.state();self.assertEqual(len(view['rows']),500)
        self.assertEqual(view['stats']['cacheUsage'],dict(requests=502,input=1506,cache=3514,hitRate=.7,zeroHits=0))
        self.assertIn('chain_closed',[g['fullReason'] for g in view['stats']['cacheGroups']])
        row=next(v for v,_ in self.s.merged(0) if v.get('diffIndex')==3)
        self.assertEqual((row['toolBytesDelta'],row['diffKind']),(-111,'tool_result'))
    def test_detached_mount_and_reopen(self):
        from unittest.mock import patch
        self.log.write_text(self.line(1))
        with self.log.open('rb') as old:
            self.log.unlink();self.log.write_text(self.line(2))
            with patch.object(data,'open',return_value=os.fdopen(os.dup(old.fileno()),'rb'),create=True):
                self.s.ingest()
            self.assertTrue(self.s.stale)
        self.s.ingest();self.assertFalse(self.s.stale)
        self.assertEqual(len(self.state()['rows']),2)
        reopened=data.Store(self.path,self.path/'db');self.addCleanup(reopened.db.close)
        reopened.ingest();self.assertEqual(reopened.db.execute('SELECT count(*) FROM usage').fetchone()[0],2)
    def test_rotate_backfill(self):
        folder=self.path/'usage-archive';folder.mkdir()
        self.log.write_text(self.line(1));self.s.ingest()
        with self.log.open('rb') as old:
            self.log.unlink();self.log.write_text(self.line(3))
            self.assertEqual(os.fstat(old.fileno()).st_nlink,0)
        segment=folder/'usage-000001.jsonl.gz'
        gz=gzip.compress((self.line(1)+self.line(2)).encode())
        segment.write_bytes(gz[:-4]);self.s.next_scan=0;self.s.ingest()
        self.assertTrue(self.s.segment_error);self.assertEqual(len(self.state()['rows']),2)
        segment.write_bytes(gz);self.s.next_scan=0;self.s.ingest()
        self.assertFalse(self.s.segment_error);self.assertEqual(len(self.state()['rows']),3)
        self.s.next_scan=0;self.s.ingest();self.assertEqual(len(self.state()['rows']),3)
        self.assertEqual(self.s.db.execute('select count(*) from segments').fetchone()[0],1)
    def test_unreadable_archive_does_not_block_active_usage(self):
        from unittest.mock import patch
        folder=self.path/'usage-archive';folder.mkdir()
        self.log.write_text(self.line(1))
        with patch.object(data.os,'listdir',side_effect=PermissionError):self.s.ingest()
        self.assertTrue(self.state()['stats']['ingestion']['archiveError'])
        self.assertEqual(len(self.state()['rows']),1)
        self.s.next_scan=0;self.s.ingest()
        self.assertFalse(self.state()['stats']['ingestion']['archiveError'])
    def test_hardlinked_segment_not_imported(self):
        folder=self.path/'usage-archive';folder.mkdir();target=self.path/'other'
        target.write_bytes(gzip.compress(self.line(2).encode()))
        os.link(target,folder/'usage-000001.jsonl.gz')
        self.log.write_text(self.line(1));self.s.ingest()
        self.assertTrue(self.s.segment_error);self.assertEqual(len(self.state()['rows']),1)
    def test_health_window_does_not_truncate_overall_stats(self):
        from unittest.mock import patch
        rows=[dict(start=1000+i,id=str(i),status=200,stage='completed',mode='delta',transport='ws',
                   ttftMs=i,bytesIn=2,bytesOut=1,input=40000,cache=0 if i>=503 else 10000) for i in range(505)]
        rows.append(dict(rows[-1],test=True,start=2000,id='probe'))
        with patch.object(self.s,'merged',return_value=((r,None) for r in rows)),patch.object(data._health,'MAX_ROWS',2):
            result=self.state()
        stats=result['stats'];health=stats['usageHealth']
        self.assertEqual((stats['total'],stats['delta'],stats['bytesIn'],stats['p50'],stats['p90']),(505,505,1010,252,454))
        self.assertEqual((health['truncated'],health['lowCache']['requests']),(True,2))
        self.assertEqual((len(result['rows']),result['rows'][0]['id']),(500,'probe'))
    def test_rotation_link_rejected(self):
        folder=self.path/'usage-archive';folder.mkdir();target=self.path/'elsewhere'
        target.write_bytes(gzip.compress(self.line(2).encode()))
        (folder/'usage-000002.jsonl.gz').symlink_to(target)
        self.log.write_text(self.line());self.s.ingest()
        self.assertTrue(self.s.segment_error);self.assertEqual(len(self.state()['rows']),1)
    def test_permissions(self):
        x=self.bridge(transport='sse',mode='full');self.sync(x);self.assertEqual(self.state()['stats']['full'],0)
        arc=self.fixture(x['id']);a=json.loads(arc.read_text());del a['call']['masked'];arc.write_text(json.dumps(a));self.log.write_text(self.line());self.s.ingest()
        with self.assertRaises(data.Bad) as err:self.s.rpc({'op':'body','id':x['id']})
        self.assertEqual(err.exception.code,403)
        with data.Server(str(self.path/'rpc'),data.Handler,os.geteuid()+1) as srv:
            a,b=socket.socketpair()
            with a,b:self.assertFalse(srv.verify_request(a,None))
    def test_socket(self):
        sock=str(self.path/'rpc');s=data.Server(sock,data.Handler,os.geteuid());s.store=self.s;th=threading.Thread(target=s.handle_request);th.start()
        with socket.socket(socket.AF_UNIX) as c:
            c.connect(sock);c.sendall(b'{"op":"state","minutes":60}\n');self.assertTrue(json.loads(c.recv(4096))['ok'])
        th.join(3);s.server_close()
if __name__=='__main__':unittest.main()
