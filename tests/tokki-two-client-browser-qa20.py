"""Two real Chromium game frames driven through real RoomDO via a controlled
JSON-lines transport. Tests game bridge, input, server update and reconnect;
not a Cloudflare network or rendering benchmark. External assets blocked."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import html,json,re,subprocess,time,os
root=Path(__file__).resolve().parents[1];p=root/'games/suhaktokki/embed.html';query='?embed=1&embedGame=suhaktokki&gameId=suhaktokki'
def adapt(s):
 s=s.replace('location.search',repr(query)).replace('window.'+repr(query),repr(query));return re.sub(r',\s*(?:window\.)?location\.origin\s*\)',",'*')",s)
def inline(m):
 src=re.search(r'\bsrc\s*=\s*([\"\'])(.*?)\1',m.group(1),re.I)
 if not src:return m.group(0)
 f=(p.parent/src.group(2).split('?')[0]).resolve()
 return '<script>'+adapt(f.read_text()).replace('</script','<\\/script')+'</script>' if f.is_relative_to(root) and f.is_file() else ''
game=adapt(re.sub(r'<script\b([^>]*)>\s*</script\s*>',inline,p.read_text(),flags=re.I))
proc=subprocess.Popen(['node','tests/tokki-two-client-browser-qa20.mjs'],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,bufsize=1)
def read():
 line=proc.stdout.readline();assert line,'RoomDO driver terminated';return json.loads(line)
def call(data):
 proc.stdin.write(json.dumps(data)+'\n');proc.stdin.flush();return read()
try:
 initial=read()['initial'];roster=initial['roster'];stamp=initial['startedAt']
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage']);page=b.new_page(viewport={'width':1920,'height':1080});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.route('**/*',lambda r:r.abort())
  page.set_content('<script>window.inbox={a:[],b:[]};addEventListener("message",e=>{for(const id of ["a","b"])if(e.source===document.getElementById(id)?.contentWindow)inbox[id].push(e.data)})</script>'+''.join('<iframe id="'+id+'" style="width:48%;height:90vh" srcdoc="'+html.escape(game,quote=True)+'"></iframe>' for id in 'ab'),wait_until='domcontentloaded',timeout=12000)
  page.wait_for_timeout(350)
  for i,id in enumerate('ab'):
   init=dict(type='bridge_init',gameId='suhaktokki',sessionId=id,nick=id,seat=i,selfSeat=i,isHost=False,hostSessionId='a',serverAuthority=True,expectedHumans=4,humanCount=4,players=[{**r,'sessionId':r['sid']} for r in roster],roomCode='qa20',level=1,solo=False,practice=False)
   payload={**initial,'mode':'suhaktokki','serverAuthority':True,'playerCount':4,'mySid':id,'mySeat':i,'host':'server','myHost':False,'serverNow':stamp,'matchId':'qa20'}
   page.evaluate('([id,i,p])=>{const w=document.getElementById(id).contentWindow;w.postMessage(i,"*");w.postMessage({type:"game_start",payload:p},"*")}',[id,init,payload])
  def pump(extra=None,wait=55):
   page.wait_for_timeout(wait);messages=page.evaluate('()=>({a:inbox.a.splice(0),b:inbox.b.splice(0)})');q=call({'messages':messages,**(extra or {})});page.evaluate('(p)=>{for(const id of ["a","b"])for(const m of p[id])document.getElementById(id).contentWindow.postMessage(m,"*")}',q['packets']);return q,messages
  for _ in range(22):q,m=pump()
  assert q['phase']=='playing';assert q['state']['a']['connected'] and q['state']['b']['connected'];assert q['state']['a']['pid']!=q['state']['b']['pid'];frames={id:page.locator('#'+id).element_handle().content_frame() for id in 'ab'}
  old=q['state']['b'].copy();frames['a'].evaluate("()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");frames['b'].evaluate("()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))")
  seen=set()
  for _ in range(10):
   q,m=pump(wait=80)
   for id in 'ab':
    if any(x.get('msg',{}).get('t')=='moveIntent' and x['msg'].get('mvx') for x in m[id]):seen.add(id)
  assert seen=={'a','b'},seen;assert q['state']['a']['input']==1 and q['state']['b']['input']==-1,q['state']
  # Drop only B while both game frames remain mounted; A must continue receiving state.
  q,_=pump({'drop':'b'});assert q['state']['b']['connected']==False and q['state']['b']['input']==0;assert q['state']['a']['connected'];assert q['state']['b']['pid']==old['pid']
  frames['b'].evaluate("()=>window.dispatchEvent(new Event('blur'))")
  for _ in range(6):q,_=pump(wait=90)
  q,_=pump({'rejoin':'b'});assert q['state']['b']['connected'];assert q['state']['b']['role']==old['role'] and q['state']['b']['seat']==old['seat'] and q['state']['b']['pid']==old['pid'];assert q['state']['b']['input']==0
  frames['a'].evaluate("()=>window.dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowRight',bubbles:true}))");frames['b'].evaluate("()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))")
  for _ in range(8):q,m=pump(wait=80)
  assert q['state']['a']['input']==0 and q['state']['b']['input']==1,q['state']
  frames['b'].evaluate("()=>window.dispatchEvent(new Event('blur'))")
  for _ in range(4):q,m=pump(wait=80)
  assert q['state']['b']['input']==0;assert not errors,errors;print(json.dumps({'two_real_browser_frames':True,'real_RoomDO':True,'both_inputs':True,'midmatch_rejoin':True,'same_seat_role_actor':True,'post_reconnect_input_and_release':True,'script_errors':errors,'transport':'controlled JSON-lines; no real cloud'},ensure_ascii=False));b.close()
finally:
 try:proc.stdin.write('{"quit":true}\n');proc.stdin.flush();proc.wait(timeout=4)
 except Exception:proc.kill()
