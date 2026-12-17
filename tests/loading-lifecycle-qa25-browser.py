"""Real Chromium DOM checks for actual functions from lobby.js / room.js.
No live Cloudflare connection; test HTML is a small DOM fixture, not the whole app.
"""
import json, os
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
lobby=(root/'js/pages/lobby.js').read_text();room=(root/'js/pages/room.js').read_text()
def cut(s,a,b):
 start=s.index(a);return s[start:s.index(b,start+len(a))]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<table><tbody id="rooms"></tbody></table><div id="users"></div><div id="chat"></div><div id="wrapper"><iframe id="duelFrame" allow="autoplay; fullscreen" title="game"></iframe></div>')
 # Use the real normalizer, renderer and chat code with just their DOM dependencies.
 init='''const safeText=(x,n=200)=>String(x??'').replace(/[\\r\\n\\t]/g,' ').slice(0,n);const modeLabel=x=>x;const nowHHMM=()=>"12:00";window.gameById=()=>({badgeClass:'coop'});const els={roomsBody:document.querySelector('#rooms'),usersWrap:document.querySelector('#users'),chatLog:document.querySelector('#chat')};let lastUsers=[],roomsById=new Map();const setStatus=()=>{};const isFullscreenActive=()=>false;'''
 init+=next(x for x in lobby.splitlines() if 'const htmlText=' in x)+'\n'
 init+=cut(lobby,'  function normalizeRoom','  // ---- Fullscreen-friendly room entry')
 init+=cut(lobby,'  function appendChat','function statusDot')
 init+=cut(lobby,'  let roomsSignature','  let roomsRefreshPending')
 init+='''window.qaLobby={renderRooms,renderUsers,appendChat};'''
 page.evaluate(init)
 result=page.evaluate('''()=>{const r={roomId:'r1',title:'<img src=x onerror=alert(1)>',mode:'soccer',status:'waiting',clients:1,maxClients:2};const u={nick:'A',roomId:'r1'};qaLobby.renderUsers([u]);qaLobby.renderRooms([r]);const row=document.querySelector('.roomRow'),user=document.querySelector('.userItem');for(let i=0;i<100;i++){qaLobby.renderRooms([{...r}]);qaLobby.renderUsers([{...u}]);}const sameRow=row===document.querySelector('.roomRow'),sameUser=user===document.querySelector('.userItem'),safe=!row.querySelector('img')&&row.querySelector('.title1').textContent===r.title;qaLobby.renderRooms([{...r,clients:2,title:'Changed'}]);const updated=document.querySelector('.roomRow button').disabled&&document.querySelector('.userItem').textContent.includes('Changed');for(let i=0;i<230;i++)qaLobby.appendChat({nick:'A',text:'<img src=x onerror=alert(1)>'+i});const cap=document.querySelector('#chat').childElementCount,chatSafe=!document.querySelector('#chat img');qaLobby.renderRooms([]);const empty=!document.querySelector('.roomRow');return {sameRow,sameUser,safe,updated,cap,chatSafe,empty};}''')
 assert all(result[k] for k in ['sameRow','sameUser','safe','updated','chatSafe','empty']),result
 assert result['cap']==200,result
 print(json.dumps({'lobby':result},ensure_ascii=False),flush=True)
 frame_init='''const duel={active:{},iframeEl:document.querySelector('#duelFrame'),ui:{frame:document.querySelector('#duelFrame')}},coop={active:false},cpuFrame={};let reveals=0;const setDuelFrameLoading=()=>reveals++;const scheduleRoomGameTask=(f,d)=>setTimeout(f,d);'''
 frame_init+=cut(room,'  function revealDuelFrameSoon','  let starpaintAssetsWarmed')
 frame_init+='''window.qaFrame={duel,renewGameFrame,revealDuelFrameSoon,getReveals:()=>reveals};'''
 page.evaluate(frame_init)
 result=page.evaluate('''async()=>{const old=qaFrame.duel.iframeEl,oldWin=old.contentWindow;qaFrame.revealDuelFrameSoon(10);const newFrame=qaFrame.renewGameFrame();const freshWin=newFrame.contentWindow;await new Promise(r=>setTimeout(r,30));const staleReveal=qaFrame.getReveals();qaFrame.revealDuelFrameSoon(10);await new Promise(r=>setTimeout(r,30));return {freshWindow:oldWin!==freshWin,oldRemoved:!old.isConnected,idKept:newFrame.id==='duelFrame',allowKept:newFrame.allow.includes('fullscreen'),refs:qaFrame.duel.ui.frame===newFrame,staleReveal,currentReveal:qaFrame.getReveals()};}''')
 assert all(result[k] for k in ['freshWindow','oldRemoved','idKept','allowKept','refs']),result
 assert result['staleReveal']==0 and result['currentReveal']==1,result
 assert not errors,errors
 print(json.dumps({'frame':result,'pageerrors':errors},ensure_ascii=False),flush=True)
 b.close()
