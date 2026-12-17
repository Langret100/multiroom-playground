// Server port of games/waterblast/game.js rules; keep the two rule sets in sync.
const W=17,H=14,TICK=1000/60,ROUND_MS=90000,FUSE=2600,STUCK_MS=4300,DIZZY_MS=1200;
const extraItems=Object.fromEntries(['speed','range','bomb','bonus','potion','shield','maxpower'].map(x=>[x,true]));
export function createWaterblast(rosterInput,mode,stamp=Date.now(),seed=1){
 const bridge={players:rosterInput,battleMode:mode,sid:'server'};let world,simNow=stamp,clock=stamp;
 const gameNow=()=>clock;
function hash(s){let h=2166136261>>>0;for(const ch of String(s)){h^=ch.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0}function rng(seed){return()=>((seed=Math.imul(seed^seed>>>15,1|seed),seed^=seed+Math.imul(seed^seed>>>7,61|seed),((seed^seed>>>14)>>>0)/4294967296))}
function key(x,y){return x+','+y}function clamp(v,a,b){return Math.max(a,Math.min(b,v))}function roster(){return (bridge.players||[]).slice().sort((a,b)=>Number(a.seat??99)-Number(b.seat??99)).slice(0,4)}const spawns=[[1,1],[15,12],[15,1],[1,12]];function freshSeed(){try{const a=new Uint32Array(1);crypto.getRandomValues(a);return(a[0]^Date.now())>>>0}catch(_){return hash(Date.now()+'|'+Math.random()+'|'+bridge.sid)}}
function makeWorld(seedOverride){
 const rs=roster(),seed=(Number(seedOverride)||freshSeed())>>>0,R=rng(seed),crates={},clear=new Set();
 for(const[sx,sy]of spawns)for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(Math.abs(dx)+Math.abs(dy)<=1)clear.add(key(sx+dx,sy+dy));
 const crateCellAllowed=(x,y)=>!isWall(x,y)&&!clear.has(key(x,y))&&!isWall(x,y+1);
 for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const mx=W-1-x,my=H-1-y;if(!crateCellAllowed(x,y)||!crateCellAllowed(mx,my))continue;if(y*W+x>my*W+mx)continue;if(R()<.76){crates[key(x,y)]=1;crates[key(mx,my)]=1}}
 const players=Object.create(null);rs.forEach((p,i)=>{const q=spawns[i];players[String(p.sessionId)]={sid:String(p.sessionId),nick:String(p.nick||'Player').slice(0,18),seat:Number(p.seat??i),team:p.team==='red'?'red':'blue',x:q[0]+.5,y:q[1]+.5,alive:true,bubbled:false,bubbleUntil:0,dizzyUntil:0,speed:3.05,range:2,maxBombs:1,bombs:0,kos:0,lastHitBy:'',face:'d',moving:false,pushUntil:0,potions:0,rescueUntil:0,stuckColor:'blue'}});
 const startAt=gameNow()+1800;
 return {v:4,teamBattle:bridge.battleMode==='team',winnerTeam:null,roundId:bridge.sid+':'+seed+':'+startAt,mapSeed:seed,stateSeq:0,serverNow:gameNow(),startAt,endAt:startAt+ROUND_MS,players,crates,items:{},bombs:[],fx:[],seq:1,ended:false,winnerSid:'',winnerSeat:0};
}
function isWall(tx,ty){return tx<0||ty<0||tx>=W||ty>=H||tx===0||ty===0||tx===W-1||ty===H-1||(tx%2===0&&ty%2===0)}function bombAt(tx,ty,w=world){return(w?.bombs||[]).find(b=>b.x===tx&&b.y===ty)}
function blocked(x,y,w=world,p=null){
 const r=.25;
 for(const[px,py]of[[x-r,y-r],[x+r,y-r],[x-r,y+r],[x+r,y+r]]){
  const tx=Math.floor(px),ty=Math.floor(py);if(isWall(tx,ty))return true;
  const slime=bombAt(tx,ty,w);
  // A newly placed slime must allow occupants to walk off it. A player standing
  // outside its collision box still cannot walk into it without pushing.
  const leaving=!!(p&&Math.abs(p.x-(tx+.5))<.5+r&&Math.abs(p.y-(ty+.5))<.5+r);
  if(w.crates[key(tx,ty)]||(slime&&!leaving))return true;
 }
 return false;
}
function tryPush(p,dx,dy){
 if(!p.alive||p.bubbled||p.dizzyUntil>simNow)return false;
 const b=bombAt(Math.floor(p.x),Math.floor(p.y))||bombAt(Math.floor(p.x+dx*.58),Math.floor(p.y+dy*.58));
 if(!b||b.owner!==p.sid)return false;
 const nx=b.x+dx,ny=b.y+dy;if(isWall(nx,ny)||world.crates[key(nx,ny)]||bombAt(nx,ny)||Object.values(world.players).some(q=>q.alive&&q.sid!==p.sid&&Math.abs(q.x-(nx+.5))<.75&&Math.abs(q.y-(ny+.5))<.75))return false;
 b.x=nx;b.y=ny;p.pushUntil=simNow+220;return true;
}
function pushBomb(p,face){const v=({l:[-1,0],r:[1,0],u:[0,-1],d:[0,1]})[face||p.face]||[0,1];return tryPush(p,...v);}

function slidePastCorner(p,axis,sign,step,w){
 const lateral=axis==='x'?'y':'x',origin=p[lateral],forward=p[axis];
 const lanes=[Math.floor(origin)+.5,Math.floor(origin)-.5,Math.floor(origin)+1.5].sort((a,b)=>Math.abs(a-origin)-Math.abs(b-origin));
 for(const lane of lanes){
  const distance=lane-origin;if(Math.abs(distance)>.55||Math.abs(distance)<.00001)continue;
  const clear=(f,l)=>axis==='x'?!blocked(f,l,w,p):!blocked(l,f,w,p);
  // Only help at a corner with an open passage ahead; never steer around a full wall.
  if(!clear(forward+sign*Math.max(step,.35),lane))continue;
  let pathClear=true;
  for(let t=1;t<=Math.ceil(Math.abs(distance)/.04);t++){const l=origin+distance*t/Math.ceil(Math.abs(distance)/.04);if(!clear(forward,l)){pathClear=false;break;}}
  if(!pathClear)continue;
  const next=origin+clamp(distance,-step,step);p[lateral]=next;
  if(clear(forward+sign*step,next))p[axis]=forward+sign*step;
  return;
 }
}
function movePlayer(p,inp,dt,w=world,now=simNow){
 if(!p.alive||p.bubbled||p.dizzyUntil>now){p.moving=false;return;}
 let dx=(inp.r?1:0)-(inp.l?1:0),dy=(inp.d?1:0)-(inp.u?1:0);
 if(dx&&dy){if(inp.moveAxis==='x')dy=0;else dx=0;}
 p.moving=!!(dx||dy);if(dx)p.face=dx<0?'l':'r';else if(dy)p.face=dy<0?'u':'d';
 const oldX=p.x,oldY=p.y,step=p.speed*dt;
 if(dx){const nx=p.x+dx*step;if(!blocked(nx,p.y,w,p))p.x=nx;else slidePastCorner(p,'x',dx,step,w);}
 if(dy){const ny=p.y+dy*step;if(!blocked(p.x,ny,w,p))p.y=ny;else slidePastCorner(p,'y',dy,step,w);}
 p.x=clamp(p.x,1.32,W-1.32);p.y=clamp(p.y,1.32,H-1.32);p.moving=Math.hypot(p.x-oldX,p.y-oldY)>.00001;
}
function placeBomb(p){
 if(!p.alive||p.bubbled||p.dizzyUntil>simNow||p.bombs>=p.maxBombs)return;
 const x=Math.floor(p.x),y=Math.floor(p.y);if(bombAt(x,y)||isWall(x,y)||world.crates[key(x,y)])return;
 world.bombs.push({id:'s'+(++world.seq),x,y,owner:p.sid,bornAt:simNow,at:simNow+FUSE,range:p.range});p.bombs++;p.placeUntil=simNow+180;
}
function powerFromCrate(x,y){const rr=(hash(key(x,y)+'|'+world.startAt)%1000)/1000;return rr<.54?(rr<.11?'speed':rr<.22?'range':rr<.35?'bomb':rr<.43?'potion':rr<.48?'bonus':rr<.51?'shield':'maxpower'):''}
function slimeColor(b,now){const q=clamp((now-Number(b.bornAt??now-FUSE))/FUSE,0,1);return q<.48?'blue':q<.80?'yellow':'pink'}
function explode(b,now){
 const owner=world.players[b.owner];if(owner)owner.bombs=Math.max(0,owner.bombs-1);
 const color=slimeColor(b,now),tiles=[[b.x,b.y]],parts=[{x:b.x,y:b.y,k:'center'}],drops=[];
 for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){
  const ray=[];for(let n=1;n<=b.range;n++){
   const x=b.x+dx*n,y=b.y+dy*n;if(isWall(x,y))break;ray.push([x,y]);tiles.push([x,y]);
   const k=key(x,y);if(world.crates[k]){delete world.crates[k];const item=powerFromCrate(x,y);if(item)drops.push([k,item]);break;}
  }
  ray.forEach((t,i)=>parts.push({x:t[0],y:t[1],k:i===ray.length-1?'cap':(dx?'h':'v'),dx,dy}));
 }
 const effect={id:'f'+(++world.seq),tiles,parts,color,owner:b.owner,until:now+560};world.fx.push(effect);
 for(const[tx,ty]of tiles)delete world.items[key(tx,ty)];
 // Drops are revealed after the blast clears old items, so the new reward survives.
 for(const[k,item]of drops)world.items[k]=item;
 hitEffect(effect,now);
 for(const other of world.bombs)if(other.at>now&&tiles.some(([x,y])=>x===other.x&&y===other.y))other.at=now;
}
function allies(a,b){return !!world?.teamBattle&&!!a&&!!b&&a.team===b.team;}
function beginKnockout(p,now,killerSid=''){if(!p.alive||p.dizzyUntil>now)return;p.bubbled=false;p.bubbleUntil=0;p.dizzyUntil=now+DIZZY_MS;p.moving=false;p.pushUntil=0;p.placeUntil=0;if(killerSid)p.lastHitBy=killerSid;}
function knockoutNow(p,now){if(!p.alive)return;p.bubbled=false;p.bubbleUntil=0;p.dizzyUntil=0;p.alive=false;p.moving=false;p.pushUntil=0;p.placeUntil=0;const killer=world.players[p.lastHitBy];if(killer&&killer.sid!==p.sid&&!allies(killer,p))killer.kos++;}
function itemPick(p){if(!p.alive||p.bubbled||p.dizzyUntil>simNow)return;const k=key(Math.floor(p.x),Math.floor(p.y)),it=world.items[k];if(!it)return;if(!Object.hasOwn(extraItems,it)){delete world.items[k];return;}if(it==='potion'&&p.potions>=1)return;const atCap=it==='speed'?p.speed>=5.2:it==='range'?p.range>=7:it==='bomb'?p.maxBombs>=6:false;p.pickupAtCap=atCap;delete world.items[k];if(it==='speed')p.speed=Math.min(5.2,p.speed+.35);if(it==='range')p.range=Math.min(7,p.range+1);if(it==='bomb'||it==='bonus')p.maxBombs=Math.min(6,p.maxBombs+1);if(it==='bonus'){p.speed=Math.min(5.2,p.speed+.35);p.range=Math.min(7,p.range+1);}if(it==='shield')p.shield=1;if(it==='maxpower')p.range=7;p.pickupKind=it;p.pickupSerial=(p.pickupSerial||0)+1;if(it==='potion')p.potions=1;}

function simulate(dt,inputs,now){
 simNow=now;if(!world||world.ended||now<world.startAt)return;

 for(const p of Object.values(world.players)){
  const inp=inputs[p.sid]||{};
  if(p.bubbled&&now>=p.bubbleUntil)beginKnockout(p,now);
  const potionSeq=Math.max(0,Number(inp.potionSeq)||0);
  if(potionSeq>Number(p._potionSeq||0)){p._potionSeq=potionSeq;usePotion(p,now);}
  if(p.dizzyUntil&&now>=p.dizzyUntil)knockoutNow(p,now);
  if(p.sid!==bridge.sid&&Array.isArray(inp.moves))consumeMoves(p,inp,dt,now);else movePlayer(p,inp,dt);
  const bombSeq=Math.max(0,Number(inp.bombSeq)||0);
  if(bombSeq>Number(p._bombSeq||0)){p._bombSeq=bombSeq;placeBomb(p);}
  const pushSeq=Math.max(0,Number(inp.pushSeq)||0);if(pushSeq>Number(p._pushSeq||0)){p._pushSeq=pushSeq;pushBomb(p,inp.pushFace);}
  itemPick(p);
 }
 // An exposed trapped opponent can be popped by contact; the existing potion
 // remains usable during the final dizzy window.
 for(const p of Object.values(world.players))if(p.alive&&p.bubbled){const q=Object.values(world.players).find(q=>q.sid!==p.sid&&q.alive&&!q.bubbled&&q.dizzyUntil<=now&&Math.hypot(q.x-p.x,q.y-p.y)<.62);if(q){if(allies(q,p)){p.bubbled=false;p.bubbleUntil=0;p.immuneUntil=now+650;p.rescueUntil=now+650;p.lastHitBy='';}else beginKnockout(p,now,q.sid);}}
 // Process a whole chain in this tick, including slimes made due by another blast.
 let b;while((b=world.bombs.find(b=>b.at<=now))){world.bombs.splice(world.bombs.indexOf(b),1);explode(b,now);}
 world.fx=world.fx.filter(f=>f.until>now);for(const effect of world.fx)hitEffect(effect,now);
 const active=Object.values(world.players).filter(p=>p.alive);
 if(now>=world.endAt||((world.teamBattle?new Set(active.map(p=>p.team)).size<=1:active.length<=1)&&Object.keys(world.players).length>=2&&now>world.startAt+2500))finish(now);
}
function finish(now){
 if(world.ended)return;world.ended=true;
 const ps=Object.values(world.players).sort((a,b)=>((b.alive?100:0)+b.kos*10)-((a.alive?100:0)+a.kos*10)||a.seat-b.seat);
 let winner=ps[0];const wbScore=p=>(p.alive?100:0)+p.kos*10;if(!world.teamBattle&&ps.length>1&&wbScore(ps[0])===wbScore(ps[1])){world.winnerTeam='draw';winner=null;}if(world.teamBattle){const values=['blue','red'].map(team=>({team,score:ps.filter(p=>p.team===team).reduce((n,p)=>n+(p.alive?100:0)+p.kos*10,0)}));world.winnerTeam=values[0].score===values[1].score?'draw':values[0].score>values[1].score?'blue':'red';winner=ps.find(p=>p.team===world.winnerTeam)||ps[0];}world.winnerSid=winner?.sid||'';world.winnerSeat=winner?(winner.seat||0):-1;world.endAt=now;world.seq++;
}


function direction(i){let x=Number(!!i.r)-Number(!!i.l),y=Number(!!i.d)-Number(!!i.u);if(x&&y){if(i.moveAxis==='x')y=0;else x=0;}return x<0?'l':x>0?'r':y<0?'u':y>0?'d':'';}

function consumeMoves(p,inp,dt,now){
 p._moveCredit=Math.min(.15,(p._moveCredit||0)+dt);let count=0;
 for(const f of inp.moves){if(f[0]<=Number(p._moveAck||0))continue;if(f[0]!==Number(p._moveAck||0)+1||p._moveCredit+1e-8<TICK/1000||count>=9)break;
 movePlayer(p,{[f[1]]:true},TICK/1000,world,now);p._lastMoveAt=now;p._moveAck=f[0];p._moveCredit-=TICK/1000;count++;
 }if(!count&&(direction(inp)===''||now-(p._lastMoveAt||0)>180))p.moving=false;
}

function canUsePotion(p,now=gameNow()){
 return !!(world&&!world.ended&&p?.alive&&p.potions>0&&((p.bubbled&&now<p.bubbleUntil)||p.dizzyUntil>now));
}
function usePotion(p,now){
 if(!canUsePotion(p,now))return false;
 p.potions--;p.bubbled=false;p.bubbleUntil=0;p.dizzyUntil=0;p.lastHitBy='';
 p.immuneUntil=now+900;p.rescueUntil=now+650;landPlayer(p);return true;
}

function hitEffect(effect,now){
 for(const p of Object.values(world.players)){
  if(!p.alive||p.bubbled||p.dizzyUntil>now||p.immuneUntil>now||(effect.owner!==p.sid&&allies(world.players[effect.owner],p)))continue;
  if(effect.tiles.some(([x,y])=>Math.floor(p.x)===x&&Math.floor(p.y)===y)){
   if(p.shield){p.shield=0;p.immuneUntil=now+750;p.shieldBreakAt=now;continue;}
   p.bubbled=true;p.bubbleUntil=now+STUCK_MS;p.lastHitBy=effect.owner;p.stuckColor=effect.color;
  }
 }
}
function landPlayer(p){
 if(!world.crates[key(Math.floor(p.x),Math.floor(p.y))]&&!bombAt(Math.floor(p.x),Math.floor(p.y)))return;
 const choices=[];for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++)if(!isWall(x,y)&&!world.crates[key(x,y)]&&!bombAt(x,y))choices.push({x:x+.5,y:y+.5});
 choices.sort((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y));if(choices[0])Object.assign(p,choices[0]);
}

 world=makeWorld(seed||1);
 const guestInputs=new Map();
 function input(sid,raw,stamp){
  if(!world.players[sid]||world.ended||!raw||raw.roundId!==world.roundId||typeof raw.epoch!=='string'||raw.epoch.length>80||!Number.isSafeInteger(raw.seq)||raw.seq<0)return false;
  const p=world.players[sid],old=guestInputs.get(sid);
  if(old&&old.epoch===raw.epoch&&raw.seq<=old.seq)return false;
  // New browser epoch after a reload: do not replay prior action counters.
  if(p._inputEpoch!==raw.epoch){if(p._inputEpoch){p._bombSeq=0;p._potionSeq=0;p._pushSeq=0;}p._moveAck=0;p._moveCredit=0;p._inputEpoch=raw.epoch;}
  const counter=k=>Number.isSafeInteger(raw[k])&&raw[k]>=0?raw[k]:0;
  let moves=(Array.isArray(raw.moves)?raw.moves:[]).slice(0,120).filter(f=>Array.isArray(f)&&Number.isSafeInteger(f[0])&&f[0]>0&&['','l','r','u','d'].includes(f[1])).map(f=>[f[0],f[1]]).sort((a,b)=>a[0]-b[0]);
  // Normal input prediction keeps the original exact frame acknowledgements.
  // After >400ms of outstanding movement, do not spend the next seconds
  // replaying the old direction. Acknowledge the skipped prefix and retain
  // only the newest six frames; the existing time credit still caps speed.
  const ack=Number(p._moveAck)||0,newest=moves.at(-1)?.[0]||0;
  if(newest-ack>24){
    const floor=newest-6;p._moveAck=Math.max(ack,floor);p._moveCredit=0;
    moves=moves.filter(f=>f[0]>p._moveAck);
  }
  guestInputs.set(sid,{moves,moveAxis:raw.moveAxis==='x'?'x':'y',l:!!raw.l,r:!!raw.r,u:!!raw.u,d:!!raw.d,bombSeq:counter('bombSeq'),potionSeq:counter('potionSeq'),pushSeq:counter('pushSeq'),pushFace:['l','r','u','d'].includes(raw.pushFace)?raw.pushFace:p.face,seq:raw.seq,epoch:raw.epoch,stamp});return true;
 }
 let elapsed=0;
 function step(stamp){
  // Preserve original fixed 60 Hz physics; bounded catch-up per invocation.
  const delta=Math.max(0,Math.min(250,stamp-clock));clock=stamp;elapsed+=delta;
  const inputs=Object.fromEntries([...guestInputs].filter(([,i])=>stamp-i.stamp<=750));
  while(elapsed+1e-7>=TICK){elapsed-=TICK;simulate(TICK/1000,inputs,clock-Math.max(0,elapsed));}
 }
 return {world,input,step,leave(sid){guestInputs.delete(sid);const p=world.players[sid];if(p){p.alive=false;p.bubbled=false;p.moving=false;}},disconnect(sid){guestInputs.delete(sid);},snapshot(stamp){world.stateSeq++;world.serverNow=stamp;return world;}};
}
