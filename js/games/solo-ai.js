/* Local practice helpers. No fetch, socket or remote AI service. */
(()=>{'use strict';
 const query=new URLSearchParams(location.search),active=query.get('practice')==='1',difficulty=['low','mid','high'].includes(query.get('cpu'))?query.get('cpu'):'low';
 const presets={low:{reaction:950,mistake:.36,speed:.72,aimError:.55,chatDelay:6500},mid:{reaction:600,mistake:.22,speed:.86,aimError:.32,chatDelay:5000},high:{reaction:350,mistake:.10,speed:.96,aimError:.16,chatDelay:3600}};
 function brain(seed=Date.now()){
  let value=seed>>>0,next=0,hold=false;
  const random=()=>{value=(Math.imul(value,1664525)+1013904223)>>>0;return value/4294967296;};
  return {random,ready(now=Date.now()){if(now<next)return false;next=now+presets[difficulty].reaction*(.8+random()*.4);hold=random()<presets[difficulty].mistake;return true;},get mistake(){return hold;}};
 }
 const api={active,difficulty,config:presets[difficulty],presets,brain,
  roster(list,self){if(!active)return list;const me=list.find(p=>String(p.sessionId||p.sid)===String(self));return [{...(me||{}),sessionId:self,sid:self,seat:0,isHost:true,nick:me?.nick||'Player',team:me?.team||query.get('team')||'blue'},{sessionId:'solo-ai-1',sid:'solo-ai-1',seat:1,isHost:false,nick:'연습 AI',ai:true,team:(me?.team||query.get('team'))==='red'?'blue':'red'}];},
  isBot:sid=>String(sid).startsWith('solo-ai-'),
  allowPacket:type=>!active||type==='bridge_ready'||type==='gesture'||/quit|over|exit|end/.test(type)
 };
 window.SoloAI=api;
 // Practice badge (bottom-right): styled per game so it reads as part of that game's HUD.
 const skins={
  backrooms3d:['#1f1c10e6','#efe2a8','#c9b46a99','#e9d77a','#221d08','2px','"Courier New",monospace'],
  jellyrun:['#ffffffee','#7a2f6b','#ff8fb8','#ff5f8f','#fff','999px','800 11px system-ui'],
  mathfront:['#0b0f14d9','#e8eef5','#ffffff33','#f5b52e','#16110a','3px','700 11px system-ui'],
  bloomshot:['#2b1838e0','#ffe8fb','#ff9ad566','#ff8ac9','#3a0b27','14px',''],
  starpaint:['#151a3ae0','#eef0ff','#8ea2ff77','#ffd34d','#2a2100','14px',''],
  malrang:['#fff4fae8','#6b3456','#f2a7cf','#ff86bd','#fff','16px',''],
  stackga:['#101828e6','#d6f0ff','#3fb6ff88','#3fb6ff','#04121f','4px',''],
  suika:['#fff7e6ee','#6a3d12','#f0b56a','#ff9b3d','#fff','16px',''],
  drawanswer:['#fffdf5f0','#3b3326','#d8c9a0','#ffcf4a','#3b2a00','10px',''],
  togester:['#13263ae6','#e8f6ff','#7fd3ff77','#7fe0a8','#062012','12px',''],
  suhaktokki:['#fff3f5ee','#6a3040','#f4b3c3','#ff7f9f','#fff','16px',''],
  mathexplorer:['#203317e6','#f2ffe6','#a8e07a88','#ffd45a','#2b2200','12px',''],
  snaketail:['#0f2a1ce6','#e6ffef','#62e29a77','#62e29a','#062012','12px',''],
  soccer:['#0e3b1fe6','#ffffff','#ffffff66','#ffffff','#0e3b1f','12px',''],
  geumchikeo:['#2a1730e6','#ffeefe','#d68cff77','#d68cff','#1d0627','12px',''],
  waterblast:['#0c2f4ae6','#e8fbff','#6fe0ff88','#6fe0ff','#05283a','14px',''],
  dungeonwarden:['#1e1611e6','#f3e3c3','#b58a4d88','#d9a441','#24170a','4px','']
 };
 const game=(location.pathname.match(/\/games\/([^/]+)\//)||[])[1]||'';
 if(active)document.addEventListener('DOMContentLoaded',()=>{const [bg,fg,line,btn,btnFg,rad,font]=skins[game]||['#102a43e6','#e6f8ff','#70c9dc88','#c8efff','#123','10px',''];
  const bar=document.createElement('div');bar.id='soloPracticeBadge';bar.dataset.game=game;
  bar.style.cssText=`position:fixed;right:8px;bottom:6px;z-index:20000;background:${bg};color:${fg};border:1px solid ${line};border-radius:${rad};padding:5px 6px 5px 10px;font:${font||'600 11px system-ui'};display:flex;gap:8px;align-items:center;box-shadow:0 2px 10px #0004;backdrop-filter:blur(4px);letter-spacing:.02em`;
  const label=document.createElement('span');label.textContent=location.pathname.includes('/drawanswer/')?'그림연습모드':'로컬 싱글 · '+({low:'하',mid:'중',high:'상'}[difficulty]);
  const quit=document.createElement('button');quit.textContent='룸으로';quit.style.cssText=`border:0;border-radius:${Math.max(2,parseInt(rad)-3)}px;padding:4px 9px;color:${btnFg};background:${btn};font:inherit;font-weight:800;cursor:pointer`;
  quit.onclick=()=>parent.postMessage({type:'solo_quit'},'*');bar.append(label,quit);document.body.append(bar);});
})();

