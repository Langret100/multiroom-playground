"""Two independent Chromium pages, real room UI, net.js and RoomDO. Local intercepted transport; no production network."""
import asyncio,json,os,sys,mimetypes,time
from pathlib import Path
from urllib.parse import urlparse,unquote
from playwright.async_api import async_playwright
root=Path(__file__).resolve().parents[1]
modes='bloomshot waterblast malrang snaketail soccer starpaint togester dungeonwarden drawanswer geumchikeo stackga suika backrooms3d suhaktokki mathexplorer mathfront'.split()
async def run(browser,mode):
 result={'game':mode};errors=[];blocked=set();msg=[];opened=[];dropped=[];routes={};pages={};contexts=[];latest={};running=True
 proc=await asyncio.create_subprocess_exec('node','tests/full-room-multi-browser-qa21.mjs',mode,cwd=root,stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.PIPE,limit=16*1024*1024)
 async def exchange(q):
  proc.stdin.write((json.dumps(q)+'\n').encode());await proc.stdin.drain();line=await asyncio.wait_for(proc.stdout.readline(),8);assert line,'driver exited';return json.loads(line)
 async def pump():
  nonlocal latest
  while running:
   q={'open':opened[:],'drop':dropped[:],'messages':msg[:]};opened.clear();dropped.clear();msg.clear();latest=await exchange(q)
   for id,packets in latest['packets'].items():
    if id in routes:
     for p in packets:routes[id].send(p)
   await asyncio.sleep(.025)
 try:
  await proc.stdout.readline()
  for id in 'ab':
   ctx=await browser.new_context(viewport={'width':1280,'height':720});contexts.append(ctx)
   await ctx.add_init_script(f"sessionStorage.setItem('user_id','{id}');sessionStorage.setItem('nick','QA-{id}');sessionStorage.setItem('nickname','QA-{id}');window.__SERVER_ENDPOINT__='wss://qa.local';window.__SERVER_HTTP__='https://qa.local';")
   page=await ctx.new_page();pages[id]=page;page.on('pageerror',lambda e,id=id:errors.append(f'{id}: {e}'))
   async def static(route):
    u=urlparse(route.request.url)
    if u.hostname!='qa.local':blocked.add(u.hostname or u.scheme);await route.abort();return
    p=(root/unquote(u.path).lstrip('/')).resolve()
    if p.is_relative_to(root) and p.is_file():await route.fulfill(path=str(p),content_type=mimetypes.guess_type(p.name)[0] or 'application/octet-stream')
    else:await route.fulfill(status=404,body='not found')
   await page.route('**/*',static)
   async def sock(ws,id=id):
    routes[id]=ws;opened.append(id);ws.on_message(lambda raw:msg.append((id,raw)));ws.on_close(lambda *_:dropped.append(id))
   await page.route_web_socket('**/ws/room/**',sock)
  task=asyncio.create_task(pump())
  await asyncio.gather(*(p.goto('https://qa.local/room.html?roomId=qa21',wait_until='domcontentloaded',timeout=12000) for p in pages.values()))
  async def wait_for(fn,seconds=7):
   end=time.monotonic()+seconds
   while time.monotonic()<end:
    if task.done():await task
    if fn():return True
    await asyncio.sleep(.05)
   return False
  assert await wait_for(lambda:len(latest.get('users',[]))==2),('join',latest)
  result['joined']=True
  if mode=='suhaktokki':
   running=False;await task;latest=await exchange({'fill':True});running=True;task=asyncio.create_task(pump())
   for id,pk in latest['packets'].items():
    if id in routes:
     for p in pk:routes[id].send(p)
  await pages['b'].locator('#readyBtn').click(timeout=5000)
  assert await wait_for(lambda:any(u['id']=='b' and u['ready'] for u in latest.get('users',[]))),('ready',latest)
  await pages['a'].locator('#startBtn').click(timeout=6000)
  assert await wait_for(lambda:latest.get('phase')=='playing'),('start',latest)
  result['started']=True;await asyncio.sleep(2.5)
  frames={}
  for id,page in pages.items():
   fr=[f for f in page.frames if '/games/' in f.url]
   if fr:frames[id]=fr[-1]
  result['frames']={id:f.url.split('/games/')[-1].split('?')[0] for id,f in frames.items()};assert len(frames)==2,'missing game frame'
  for id,fr in frames.items():
   try:
    await fr.evaluate("()=>{window.focus();document.body?.focus();}")
    for key in ['ArrowRight','ArrowLeft','Space','d','a','w']:
     await fr.evaluate("k=>{for(const t of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(t,{key:k,code:k==='Space'?'Space':k.length===1?'Key'+k.toUpperCase():k,bubbles:true}))}",key)
    await fr.evaluate("k=>window.dispatchEvent(new KeyboardEvent('keydown',{key:k,code:k,bubbles:true}))",'ArrowRight' if id=='a' else 'ArrowLeft')
   except Exception as e:errors.append(f'{id} input: {e}')
  await asyncio.sleep(1.1)
  for id,fr in frames.items():
   try:await fr.evaluate("k=>window.dispatchEvent(new KeyboardEvent('keyup',{key:k,code:k,bubbles:true}))",'ArrowRight' if id=='a' else 'ArrowLeft')
   except Exception as e:errors.append(f'{id} release: {e}')
  await asyncio.sleep(.6)
  result.update(counts=latest.get('counts'),server_sends=latest.get('sends'),phase=latest.get('phase'))
  result['canvas']={id:await f.locator('canvas').count() for id,f in frames.items()};result['body']={id:(await f.locator('body').inner_text(timeout=1500))[:450] for id,f in frames.items()}
 except Exception as e:result['failure']=str(e)[:600];result['counts']=latest.get('counts');result['phase']=latest.get('phase')
 finally:
  running=False
  if 'task' in locals():
   try:await asyncio.wait_for(task,3)
   except Exception as e:result['transport_error']=str(e)[:300]
  try:await exchange({'quit':True})
  except:pass
  try:await asyncio.wait_for(proc.wait(),2)
  except:proc.kill();await proc.wait()
  for c in contexts:await c.close()
  result['errors']=errors;result['blocked_external']=sorted(blocked);print(json.dumps(result,ensure_ascii=False),flush=True)
async def main():
 async with async_playwright() as pw:
  browser=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'])
  for m in (sys.argv[1:] or modes):await run(browser,m)
  await browser.close()
asyncio.run(main())
