import json,threading,http.server as h,tempfile,time,subprocess,pathlib as P,os,sys
root=P.Path(__file__).parent/'public'
class Handler(h.BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def do_GET(self):
  now=int(time.time()*1000)
  if self.path.startswith('/api/state'):
   a=dict(id='demo',instance='demo',model='gpt-6.3-astra',stage='reasoning',start=now-70000,transport='ws',mode='delta');data=dict(ops={'stage':'idle'},routes={'version':'1','modes':{'gpt-6.3-astra':'ws'}},active=[a],bridges=[{'ok':True,'port':19082}],stats=dict(total=178,success=172,p50=5210,p90=18500,full=38,delta=121,bytesIn=9876543,bytesOut=765432,series=[dict(time=now-300000*(12-i),total=i+4,p50=3302+i*232,failed=i%3) for i in range(12)]),rows=[{**a,'stage':'completed','status':200,'end':now,'ttftMs':5210}],tests=[],audit=[]);b=json.dumps(data).encode();typ='application/json'
  elif self.path in ['/','/style.css','/app.js']:
   b=(root/('index.html' if self.path=='/' else self.path[1:])).read_bytes();typ={'/':'text/html','/style.css':'text/css','/app.js':'text/javascript'}[self.path]
  else:self.send_error(404);return
  self.send_response(200);self.send_header('Content-Type',typ+';charset=utf-8');self.end_headers();self.wfile.write(b)
s=h.ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=s.serve_forever,daemon=True).start()
for w,hg in [(1440,960),(390,844)]:
 with tempfile.TemporaryDirectory() as d:
  f=P.Path(d)/'sample.png';r=subprocess.run(['/opt/magpie-browser-chrome/chrome','--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--user-data-dir='+d,f'--window-size={w},{hg}','--virtual-time-budget=800','--screenshot='+str(f),'http://127.0.0.1:'+str(s.server_port)+'/'],capture_output=True,timeout=18);print(w,r.returncode,f.exists());assert f.exists();(root.parent/('layout-'+str(w)+'.png')).write_bytes(f.read_bytes())
