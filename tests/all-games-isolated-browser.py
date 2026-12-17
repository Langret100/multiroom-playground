from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse
import html,re,json,time,base64,os,subprocess
root=Path(__file__).resolve().parents[1]
paths={m:root/f'games/{m}'/('embed.html' if m in ['backrooms3d','suhaktokki'] else 'index.html') for m in ['bloomshot','waterblast','malrang','snaketail','soccer','starpaint','togester','dungeonwarden','drawanswer','geumchikeo','stackga','suika','backrooms3d','suhaktokki','mathexplorer','mathfront']}
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'])
 for m,p in paths.items():
  if os.environ.get("GAMES") and m not in os.environ["GAMES"].split(","):continue
  errors=[];missing=set();page=b.new_page(viewport={'width':1280,'height':720});page.on('pageerror',lambda e:errors.append(str(e)));page.route('**/*',lambda r:r.abort())
  result={'game':m};query='?embed=1&embedGame='+m+'&gameId='+m
  try:
   def adapt(s):
    s=s.replace('location.search',repr(query)).replace('window.'+repr(query),repr(query))
    return re.sub(r',\s*(?:window\.)?location\.origin\s*\)',",'*')",s)
   modules={}
   def module(f):
    key='qa:'+f.relative_to(root).as_posix()
    if key in modules:return key
    modules[key]=''
    src=adapt(f.read_text(errors='replace'))
    def imp(mt):
     rel=mt.group(2);dest=(f.parent/rel.split('?')[0]).resolve()
     if not dest.is_relative_to(root) or not dest.is_file():missing.add(rel);return mt.group(0)
     return mt.group(1)+module(dest)+mt.group(3)
    src=re.sub(r'(\b(?:from\s*|import\s*)["\'])(\.[^"\']+)(["\'])',imp,src)
    modules[key]='data:text/javascript;base64,'+base64.b64encode(src.encode()).decode()
    return key
   def inline(match):
    attrs=match.group(1);src=re.search(r'\bsrc\s*=\s*([\"\'])(.*?)\1',attrs,re.I)
    if not src:return match.group(0)
    url=src.group(2);f=(p.parent/url.split('?')[0]).resolve()
    if not f.is_relative_to(root) or not f.is_file():missing.add(url);return ''
    if 'type="module"' in attrs:return '<script type="module">import '+json.dumps(module(f))+';</script>'
    return '<script>'+adapt(f.read_text(errors='replace')).replace('</script','<\\/script')+'</script>'
   game=re.sub(r'<script\b([^>]*)>\s*</script\s*>',inline,p.read_text(errors='replace'),flags=re.I);game=adapt(game)
   if modules:game=game.replace('<head>','<head><script type="importmap">'+json.dumps({"imports":modules})+'</script>',1)
   page.set_content('<script>window.events=[];addEventListener("message",e=>events.push(e.data))</script><iframe id="g" style="width:100%;height:95vh" srcdoc="'+html.escape(game,quote=True)+'"></iframe>',wait_until='domcontentloaded',timeout=12000)
   page.wait_for_timeout(350)
   roster=[{'sessionId':s,'sid':s,'nick':s,'seat':i,'team':'blue' if i%2==0 else 'red','isHost':i==0} for i,s in enumerate('abcd' if m=='suhaktokki' else 'ab')];stamp=int(time.time()*1000)
   init=dict(type='bridge_init',gameId=m,sessionId='a',nick='A',seat=0,selfSeat=0,isHost=True,hostSessionId='a',serverAuthority=m in ['bloomshot','waterblast','starpaint','soccer','togester','suhaktokki','mathfront'],expectedHumans=len(roster),humanCount=len(roster),players=roster,roomCode='qa',level=1,solo=False,practice=False)
   payload=dict(mode=m,roster=roster,playerCount=len(roster),mySid='a',mySeat=0,host='server' if m in ['suhaktokki','mathfront','mathexplorer'] else 'a',myHost=m not in ['suhaktokki','mathfront','mathexplorer'],serverAuthority=m in ['suhaktokki','mathfront','mathexplorer'],seed=42,startedAt=stamp,serverNow=stamp,remainingMs=180000,endsAt=stamp+180000,matchId='qa',teacherSid='b',practice=False,difficulty=1,startId='qa',monsterSid='b',myRole='rabbit',roles={'a':{'role':'rabbit','spawn':{'x':0,'y':.05,'z':6.15,'yaw':3.14}},'b':{'role':'monster','spawn':{'x':0,'y':.05,'z':-161.6,'yaw':0}}})
   page.evaluate('([i,p])=>{const w=document.querySelector("iframe").contentWindow;w.postMessage(i,"*");w.postMessage({type:"game_start",payload:p},"*")}',[init,payload]);page.wait_for_timeout(450)
   if m=='mathexplorer':
    code="import {MathExplorerAuthority} from './cf-worker/src/authority/mathexplorer.mjs';const p=JSON.parse(process.argv[1]);const e=new MathExplorerAuthority(p);const pack=m=>({type:'mx_msg',msg:{...m,from:'server',matchId:p.matchId}});const first=pack(e.phaseState());e.select('a','warrior');e.select('b','mage');console.log(JSON.stringify([first,pack(e.phaseState()),pack(e.snapshot())]));"
    packets=json.loads(subprocess.check_output(['node','--input-type=module','-e',code,json.dumps(payload)],cwd=root,text=True))
    page.evaluate('(packets)=>{const w=document.querySelector("iframe").contentWindow;w.postMessage(packets[0],"*")}',packets);page.wait_for_timeout(250)
    page.evaluate('(packets)=>{const w=document.querySelector("iframe").contentWindow;for(const p of packets.slice(1))w.postMessage(p,"*")}',packets);page.wait_for_timeout(400)
    frame=page.frames[1];result['serverPlayer']=frame.evaluate('()=>!!window.G?.player');result['hitElement']=frame.evaluate('()=>document.elementFromPoint(100,100)?.id');frame.evaluate("()=>{const c=document.querySelector('canvas');c.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:100,clientY:100}));}");page.wait_for_timeout(200);frame.evaluate("()=>document.querySelector('canvas').dispatchEvent(new MouseEvent('mouseup',{bubbles:true,clientX:100,clientY:100}))")
    result['serverInput']=page.evaluate("events.some(x=>x?.msg?.kind==='input')")
    frame.evaluate("()=>document.querySelector('canvas').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:100,clientY:100}))");page.wait_for_timeout(130)
    frame.evaluate("()=>window.dispatchEvent(new Event('blur'))");page.wait_for_timeout(130)
    result['serverInputRelease']=page.evaluate("events.findLast(x=>x?.msg?.kind==='input')?.msg?.active===false")
   if m=='snaketail':
    code="import {SnakeTailEngine} from './cf-worker/src/authority/snaketail.mjs';const t=Date.now(),e=new SnakeTailEngine(['a','b'].map((sessionId,seat)=>({sessionId,seat,nick:sessionId})),t,()=>.42);e.load('a',t);e.load('b',t);console.log(JSON.stringify([{type:'st_timer',startTs:t-10,serverNow:t,durationMs:180000},{type:'st_private',...e.private('a')},{type:'st_foods',foods:e.foods},{type:'st_players',players:e.snapshot(),serverNow:t}]));"
    packets=json.loads(subprocess.check_output(['node','--input-type=module','-e',code],cwd=root,text=True))
    page.evaluate('(packets)=>{const w=document.querySelector("iframe").contentWindow;for(const p of packets)w.postMessage(p,"*")}',packets);page.wait_for_timeout(250)
    frame=page.frames[1];frame.evaluate("()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");page.wait_for_timeout(150)
    result['snakeInput']=page.evaluate("events.some(x=>x?.type==='st_input'&&x.right===true)")
    frame.evaluate("()=>window.dispatchEvent(new Event('blur'))");page.wait_for_timeout(130)
    result['snakeRelease']=page.evaluate("events.findLast(x=>x?.type==='st_input')?.right===false")
   if m=='suhaktokki':
    # Use the real server engine to generate join acknowledgement and state,
    # with the actual iframe-generated identity (not a synthetic host packet).
    page.wait_for_function("events.some(x=>x?.msg?.t==='join')",timeout=6000)
    j=page.evaluate("events.findLast(x=>x?.msg?.t==='join').msg")
    code="import {createTokki} from './cf-worker/src/authority/suhaktokki.mjs';const j=JSON.parse(process.argv[1]);const e=createTokki(['a','b','c','d'].map(sid=>({sid,nick:sid})),false,Date.now(),'b');e.events.length=0;e.command('a',{t:'join',cid:j.cid,joinToken:j.joinToken},Date.now());console.log(JSON.stringify(e.events.filter(m=>m.to==null||m.to===1).map(m=>({type:'sk_msg',msg:{...m,from:'server'}}))));"
    packets=json.loads(subprocess.check_output(['node','--input-type=module','-e',code,json.dumps(j)],cwd=root,text=True))
    page.evaluate('(packets)=>{const w=document.querySelector("iframe").contentWindow;for(const p of packets)w.postMessage(p,"*")}',packets)
    page.wait_for_timeout(350)
    page.evaluate('()=>document.querySelector("iframe").contentWindow.focus()')
    page.keyboard.down('ArrowRight');page.wait_for_timeout(250);page.keyboard.up('ArrowRight')
    page.wait_for_timeout(250)
    result['serverJoin']=page.evaluate("events.some(x=>x?.msg?.t==='moveIntent'&&x.msg.playerId===1)")
    result['hostOutput']=page.evaluate("events.filter(x=>['state','p','roster','host'].includes(x?.msg?.t)).length")
    frame=page.frames[1]
    frame.evaluate("()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))")
    page.wait_for_timeout(160)
    result['tokkiInput']=page.evaluate("events.findLast(x=>x?.msg?.t==='moveIntent')?.msg?.mvx===1")
    frame.evaluate("()=>window.dispatchEvent(new Event('blur'))")
    page.wait_for_timeout(100)
    result['tokkiRelease']=page.evaluate("events.findLast(x=>x?.msg?.t==='moveIntent')?.msg?.mvx===0")
   frame=page.frames[1]
   if m!='suhaktokki':frame.locator('body').press('ArrowRight',timeout=1000);frame.locator('body').press('Space',timeout=1000)
   page.wait_for_timeout(250)
   result.update(events=page.evaluate('events.map(x=>x?.type).filter(Boolean).reduce((a,v)=>(a[v]=(a[v]||0)+1,a),{})'),bootErrors=page.evaluate('events.filter(x=>x?.type?.includes("error"))'),title=frame.title(),canvas=frame.locator('canvas').count(),errors=errors,missing=sorted(missing))
  except Exception as e:result.update(harnessError=str(e)[:300],errors=errors,missing=sorted(missing))
  print(json.dumps(result,ensure_ascii=False),flush=True);page.close()
 b.close()
