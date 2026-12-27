import os,secrets,json,tempfile,subprocess,http.server,threading,urllib.request,time,pathlib
assert os.listdir('/sys/class/net')==['lo']
marker='veyra-'+str(int(time.time()*1000))+'-'+secrets.token_hex(16)+'-'+secrets.token_hex(32)+'-sse'
seen=[]
class Sink(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_POST(self):
  b=json.loads(self.rfile.read(int(self.headers['Content-Length'])));seen.append((b.get('model'),b.get('prompt_cache_key')==marker));self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers();self.wfile.write(b'event: response.completed\ndata: {"type":"response.completed","response":{"id":"resp_local","output":[],"status":"completed"}}\n\n')
s=http.server.ThreadingHTTPServer(('127.0.0.1',19082),Sink);threading.Thread(target=s.serve_forever,daemon=True).start()
with tempfile.TemporaryDirectory(dir='/dev/shm') as d:
 env={'HOME':d,'XDG_CONFIG_HOME':d+'/config','XDG_CACHE_HOME':d+'/cache','PATH':'/usr/bin:/bin','TMPDIR':d}
 def cli(*args):return subprocess.run(['/opt/magpie/bin/magpie',*args],cwd=d,env=env,capture_output=True,text=True,check=True).stdout.strip()
 cli('provider','add','veyra','responses=http://127.0.0.1:19082/v1','key=test-only','models=gpt-6.1-sol');key=cli('gateway-key','add','veyra-panel-probe');gw=subprocess.Popen(['/opt/magpie/bin/magpie','web','--addr','127.0.0.1:19511','--no-open','--gateway','--lan'],cwd=d,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  for _ in range(50):
   try:urllib.request.urlopen('http://127.0.0.1:3425/v1/models',timeout=1);break
   except urllib.error.HTTPError:break
   except OSError:time.sleep(.1)
  q=urllib.request.Request('http://127.0.0.1:3425/v1/responses',json.dumps(dict(model='veyra/gpt-6.1-sol',input=[dict(role='user',content='test')],stream=True,store=False,prompt_cache_key=marker)).encode(),{'Content-Type':'application/json','Authorization':'Bearer '+key});urllib.request.urlopen(q,timeout=5).read();print(seen);assert seen==[('gpt-6.1-sol',True)]
 finally:gw.terminate();gw.wait(timeout=10)
