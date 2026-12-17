"""Two browser frames, actual game code and actual RoomDO. Controlled relay mimics room.js; does not run full room UI, external URLs or real Cloudflare."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import html,re,json,time,base64,os,subprocess,sys,mimetypes
root=Path(__file__).resolve().parents[1]
modes='bloomshot waterblast malrang snaketail soccer starpaint togester dungeonwarden drawanswer geumchikeo stackga suika backrooms3d suhaktokki mathexplorer mathfront'.split()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding'])
 for m in sys.argv[1:] or modes:
  p=root/f'games/{m}'/('embed.html' if m in ['backrooms3d','suhaktokki'] else 'index.html');errors=[];missing=set();page=b.new_page(viewport={'width':1600,'height':900});page.on('pageerror',lambda e:errors.append(str(e)));page.route('**/*',lambda r:r.abort());result={'game':m};proc=None
  try:
   def make(id):
    query=f'?embed=1&embedGame={m}&gameId={m}&sid={id}&nick={id}&seat={0 if id=="a" else 1}&roomId=qa21&host=a'
    def adapt(s):
     s=re.sub(r'(?<![\w.])(?:window\.)?location\.search(?![\w]|\s*=(?!=))',lambda _:repr(query),s);s=re.sub(r'(?<![\w.])(?:window\.)?location\.href(?![\w]|\s*=(?!=))',lambda _:repr('https://qa-assets.invalid/games/'+m+'/index.html'),s);return re.sub(r',\s*(?:window\.)?location\.origin\s*\)',",'*')",s)
    modules={}
    def module(f):
     key='qa:'+f.relative_to(root).as_posix()
     if key in modules:return key
     modules[key]='';src=adapt(f.read_text(errors='replace'))
     def imp(mt):
      rel=mt.group(2);dest=(f.parent/rel.split('?')[0]).resolve()
      if not dest.is_relative_to(root) or not dest.is_file():missing.add(rel);return mt.group(0)
      return mt.group(1)+module(dest)+mt.group(3)
     src=re.sub(r'(\b(?:from\s*|import\s*)["\'])(\.[^"\']+)(["\'])',imp,src);modules[key]='data:text/javascript;base64,'+base64.b64encode(src.encode()).decode();return key
    def inline(mt):
     attrs=mt.group(1);src=re.search(r'\bsrc\s*=\s*(["\'])(.*?)\1',attrs,re.I)
     if not src:return mt.group(0)
     url=src.group(2);f=(p.parent/url.split('?')[0]).resolve()
     if not f.is_relative_to(root) or not f.is_file():missing.add(url);return ''
     if 'type="module"' in attrs:return '<script type="module">import '+json.dumps(module(f))+';</script>'
     return '<script>'+adapt(f.read_text(errors='replace')).replace('</script','<\\/script')+'</script>'
    game=adapt(re.sub(r'<script\b([^>]*)>\s*</script\s*>',inline,p.read_text(errors='replace'),flags=re.I))
    # about:srcdoc uses an opaque origin in this environment; isolated storage only for testing.
    storage="<script>for(const k of ['localStorage','sessionStorage']){try{window[k].getItem('qa')}catch(e){const data=new Map();Object.defineProperty(window,k,{value:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k),clear:()=>data.clear()}})}}</script>"
    asset_boot=r"""<script>(()=>{const assets=parent.__qaAssets||{},get=p=>{let k=String(p).split('?')[0].replace(/^\.\//,'');if(k.includes('/assets/'))k=k.slice(k.indexOf('/assets/')+1);return assets[k]};const fetchOrig=window.fetch.bind(window);window.fetch=(p,o)=>{const uri=get(p);return fetchOrig(uri||p,o)};for(const cls of [HTMLImageElement,HTMLMediaElement]){const prop=Object.getOwnPropertyDescriptor(cls.prototype,'src');if(prop?.set)Object.defineProperty(cls.prototype,'src',{...prop,set(v){prop.set.call(this,get(v)||v)}})}})()</script>"""
    game=game.replace('<head>','<head>'+storage+asset_boot+('<script type="importmap">'+json.dumps({'imports':modules})+'</script>' if modules else ''),1)
    return game
   proc=subprocess.Popen(['node','tests/two-game-frames-qa22.mjs',m],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,bufsize=1)
   def read():
    line=proc.stdout.readline();assert line,'server exited';return json.loads(line)
   initial=read();roster=initial['roster'];st=initial['started'];sp=st.get('startPayload') or {};match=initial['match'];stamp=int(time.time()*1000)
   page.set_content('<script>window.inbox={a:[],b:[]};addEventListener("message",e=>{for(const id of ["a","b"])if(e.source===document.getElementById(id)?.contentWindow)inbox[id].push(e.data)})</script>')
   asset_map={}
   for f in (p.parent/'assets').rglob('*'):
    if f.is_file() and f.suffix.lower() in ['.json','.png','.webp','.jpg','.jpeg','.svg','.mp3','.wav','.ogg']:
     mime=mimetypes.guess_type(f.name)[0] or 'application/octet-stream';asset_map[f.relative_to(p.parent).as_posix()]='data:'+mime+';base64,'+base64.b64encode(f.read_bytes()).decode()
   page.evaluate('(a)=>window.__qaAssets=a',asset_map)
   for id in 'ab':page.evaluate('([id,doc])=>{const f=document.createElement("iframe");f.id=id;f.style="width:48%;height:95vh";f.srcdoc=doc;document.body.append(f)}',[id,make(id)])
   page.wait_for_timeout(1000)
   for i,id in enumerate('ab'):
    init=dict(type='bridge_init',gameId=m,sessionId=id,nick=id,seat=i,selfSeat=i,isHost=i==0,hostSessionId='a',serverAuthority=m in ['bloomshot','waterblast','starpaint','soccer','togester','suhaktokki','mathfront','mathexplorer'],expectedHumans=len(roster),humanCount=len(roster),players=roster,roomCode='qa21',level=1,solo=False,practice=False,battleMode='solo',stackMode='items',mySid=id,myNick=id,oppSid='b' if id=='a' else 'a',oppNick='b' if id=='a' else 'a',role='player',matchId='qa21',seed=match.get('seed',42))
    payload={**sp,'mode':m,'roster':sp.get('roster',roster),'playerCount':len(roster),'mySid':id,'mySeat':i,'myHost':i==0,'serverNow':stamp};
    if m=='backrooms3d':
     role=sp.get('roles',{}).get(id,{});payload.update(myRole=role.get('role','rabbit'),mySpawn=role.get('spawn'));init['startPayload']=payload
    page.evaluate('([id,i,p])=>{const w=document.getElementById(id).contentWindow;w.postMessage(i,"*");w.postMessage({type:"game_start",payload:p},"*")}',[id,init,payload])
   def deliver(p):page.evaluate('(p)=>{for(const id of ["a","b"])for(const m of p[id]||[])document.getElementById(id).contentWindow.postMessage(m,"*")}',p)
   deliver(initial['packets'])
   def pump(wait=55):
    page.wait_for_timeout(wait);messages=page.evaluate('()=>({a:inbox.a.splice(0),b:inbox.b.splice(0)})');proc.stdin.write(json.dumps({'messages':messages})+'\n');proc.stdin.flush();q=read();deliver(q['packets']);return q
   for _ in range(45):q=pump(80)
   frames={id:page.locator('#'+id).element_handle().content_frame() for id in 'ab'}
   result['before']=q['counts'];result['body_before']={id:f.locator('body').inner_text(timeout=1500)[:280] for id,f in frames.items()}
   if m in ['bloomshot','geumchikeo','mathexplorer','soccer','drawanswer','malrang']:
    for id,f in frames.items():
     try:
      if m=='bloomshot': f.evaluate("()=>{document.querySelectorAll('#characters button')[1]?.click();document.querySelector('#start')?.click()}")
      if m=='geumchikeo': f.evaluate("()=>{document.querySelector('#kw1').value='학교';document.querySelector('#kwSubmit').click()}")
      if m=='mathexplorer': f.evaluate("(id)=>window.G?.selectChar(id==='a'?'warrior':'mage')",id)
      if m=='soccer': f.evaluate("()=>document.querySelector('.mk-choice:not(:disabled)')?.click()")
      if m=='drawanswer': f.evaluate("()=>{const c=document.querySelector('canvas');if(!c)return;const r=c.getBoundingClientRect();for(const [type,x] of [['pointerdown',.35],['pointermove',.40],['pointermove',.45],['pointerup',.5]])c.dispatchEvent(new PointerEvent(type,{pointerId:1,button:0,buttons:type==='pointerup'?0:1,clientX:r.left+r.width*x,clientY:r.top+r.height*.4,bubbles:true}))}")
      if m=='malrang':
       w=next((x['payload'] for x in reversed(q['packets'].get(id,[])) if x['type']=='ml_world'),None)
       if w:
        color=next(x['color'] for x in sp['roster'] if x['sid']==id);g=next(x for x in w['groups'] if x[0]==color)
        f.evaluate("(g)=>{const c=document.querySelector('#world'),r=c.getBoundingClientRect();for(const [type,x] of [['pointerdown',0],['pointermove',10],['pointerup',20]])c.dispatchEvent(new PointerEvent(type,{pointerId:1,button:0,buttons:type==='pointerup'?0:1,clientX:r.left+(g[2]+x)*r.width/960,clientY:r.top+g[3]*r.height/540,bubbles:true}))}",g)
     except Exception as e: errors.append(str(e)[:250])
    for _ in range(8):q=pump()
    if m=='geumchikeo':
     for id,f in frames.items():f.evaluate("()=>{document.querySelector('#chatIn').value='안녕하세요';document.querySelector('#chatSend').click()}")
   if m=='soccer':
    # Do not count the opening quiz as a completed movement test.
    deadline=time.monotonic()+25
    while time.monotonic()<deadline and not all(f.evaluate("()=>typeof gameActive!=='undefined'&&gameActive") for f in frames.values()):
     q=pump(100)
    result['movement_stage_ready']=all(f.evaluate("()=>typeof gameActive!=='undefined'&&gameActive") for f in frames.values())
   for id,f in frames.items():
    # game-specific selection if visible, otherwise keyboard and pointer input
    try:
     f.evaluate("()=>{for(const k of ['ArrowRight','KeyD','Space']){window.dispatchEvent(new KeyboardEvent('keydown',{key:k==='KeyD'?'d':k==='Space'?' ':k,code:k,bubbles:true}));}const c=document.querySelector('canvas');if(c){const b=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:b.left+b.width*.45,clientY:b.top+b.height*.45}));c.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:b.left+b.width*.55,clientY:b.top+b.height*.45}));}}")
    except Exception as e:errors.append(str(e))
   for _ in range(25):q=pump(80)
   for id,f in frames.items():f.evaluate("()=>{for(const k of ['ArrowRight','KeyD','Space'])window.dispatchEvent(new KeyboardEvent('keyup',{key:k==='KeyD'?'d':k==='Space'?' ':k,code:k,bubbles:true}));document.querySelector('canvas')?.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));window.dispatchEvent(new Event('blur'))}")
   for _ in range(6):q=pump()
   result.update(actor_state=q.get('actors'),counts=q['counts'],server_sends=q['sends'],phase=q['phase'],body={id:f.locator('body').inner_text(timeout=1500)[:350] for id,f in frames.items()},canvas={id:f.locator('canvas').count() for id,f in frames.items()})
  except Exception as e:result['failure']=str(e)[:500]
  finally:
   if proc:
    try:proc.stdin.write('{"quit":true}\n');proc.stdin.flush();proc.wait(timeout=2)
    except:proc.kill()
   result.update(errors=errors,missing=sorted(missing));print(json.dumps(result,ensure_ascii=False),flush=True);page.close()
 b.close()
