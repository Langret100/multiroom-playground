import {predictMovement} from './movement-prediction.mjs?v=20261014-movement-audit-v17';
import {applyStateDelta} from './shared/state-codec.mjs?v=20261011-teams-mobile';
import {lineOfSight} from './shared/world.mjs?v=20261011-teams-mobile';
import {WEAPONS} from './shared/catalog.mjs';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const cloneEntity=e=>e?{...e,equipment:e.equipment?{...e.equipment}:e.equipment,base:e.base?{...e.base}:e.base}:null;

export class RoomTransport {
 constructor(id,gameId){
  this.id=id;this.gameId=gameId;this.latest=null;this.network=true;this.normalized=new WeakMap();
  this.clock=0;this.sent=-1;this.pending={};this.raw=null;this.frames=[];this.edge={attack:false,special:false};this.prevInput={};
  this.interpDelay=.10;this.arrivalGap=.05;this.jitter=.006;this.lastReceiveAt=0;this.offsetSamples=[];
  this.serverMe=null;this.visualMe=null;this.visualAt=0;this.serverOffset=null;this.serverMeTime=null;this.inputHistory=[];this.motionSignature=null;
 }
 post(type,data={}){parent.postMessage({type,gameId:this.gameId,...data},location.origin);}
 normalize(v){
  if(typeof v==='string')return v===this.id?'local':v;
  if(!v||typeof v!=='object')return v;
  // Delta decoding is immutable. Preserve unchanged collection identities so static
  // map buffers, equipment and other render caches survive movement-only packets.
  if(this.normalized.has(v))return this.normalized.get(v);
  const out=Array.isArray(v)?v.map(x=>this.normalize(x)):Object.fromEntries(Object.entries(v).map(([k,x])=>[k,this.normalize(x)]));
  this.normalized.set(v,out);return out;
 }
 receive(packet){
  if(!packet||typeof packet!=="object")return;
  const before=this.raw;
  if(packet.type==='snapshot'){
   if(!packet.state||typeof packet.state!=="object")return;
   if(before&&Number.isFinite(before.tick)&&Number.isFinite(packet.state.tick)&&packet.state.tick<before.tick)return;
   this.raw=packet.state;
  }else if(packet.type==='delta')this.raw=applyStateDelta(before,packet);else return;
  if(!this.raw||this.raw===before)return;
  const next=this.normalize(this.raw);this.latest=next;
  const now=performance.now()/1000;
  if(Number.isFinite(next.time)){
   // A lifetime minimum permanently runs ahead after a server stall. Keep recent
   // low-delay samples and let the clock slow gently when simulation falls behind.
   this.offsetSamples.push({at:now,offset:now-next.time});
   this.offsetSamples=this.offsetSamples.filter(sample=>now-sample.at<=.6);
   const offset=Math.min(...this.offsetSamples.map(sample=>sample.offset)),gap=this.lastReceiveAt?Math.max(0,now-this.lastReceiveAt):0;
   this.offsetTarget=offset;
   if(this.serverOffset===null||gap>.8){this.serverOffset=offset;this.clockAt=now;this.remoteRenderTime=null;}
   this.serverMeTime=next.time;
  }
  if(this.lastReceiveAt){
   const gap=clamp(now-this.lastReceiveAt,.02,.4),delta=Math.abs(gap-this.arrivalGap);
   this.arrivalGap=this.arrivalGap*.88+gap*.12;this.jitter=this.jitter*.9+delta*.1;
   this.interpDelay=clamp(this.arrivalGap+this.jitter*2.5+.018,.07,.14);
  }
  this.lastReceiveAt=now;const lastFrame=this.frames.at(-1);
  if(lastFrame&&Number.isFinite(next.time)&&next.time===lastFrame.state.time)this.frames[this.frames.length-1]={at:now,state:next};
  else this.frames.push({at:now,state:next});
  if(this.frames.length>16)this.frames.shift();
  this.reconcileLocal(next.me||next.entities?.find(e=>e.id==='local'));
 }
 localSpeed(e){
  if(Number.isFinite(e.stats?.speed))return e.stats.speed;
  let agility=e.base?.agility??100;
  for(const item of Object.values(e.equipment||{}))if(item?.stats?.agility)agility+=item.stats.agility;
  let speed=6*agility/100*(e.slow>0?.5:1);
  const main=e.equipment?.main,off=e.equipment?.off;
  if(main&&WEAPONS[main.type]?.hands===1&&!off)speed*=1.07;
  return speed;
 }
 orientLocal(e){
  const i=this.pending||{},dx=Number(i.mx)||0,dy=Number(i.my)||0,len=Math.hypot(dx,dy);
  const ranged=e.equipment?.main?.type==='bow'||(WEAPONS[e.equipment?.main?.type]?.range||0)>=5;
  const aimX=Number(i.aimX),aimY=Number(i.aimY),hasAim=Number.isFinite(aimX)&&Number.isFinite(aimY)&&Math.hypot(aimX-e.x,aimY-e.y)>.1;
  if((ranged||i.block||i.attack||i.special)&&hasAim)e.facing=Math.atan2(aimY-e.y,aimX-e.x);
  else if(len>.001)e.facing=Math.atan2(dy,dx);
 }
 advanceLocal(e,dt,input=this.pending){
  if(!e||!this.latest?.map||dt<=0)return;
  if(this.latest.phase&&this.latest.phase!=='playing')return;
  const map=this.predictionMap||{...this.latest.map,bodies:(this.latest.entities||[]).filter(actor=>actor.id!=='local')};
  predictMovement(map,e,input||{},dt,this.latest.time||0,this.localSpeed(e));
 }
 reconcileLocal(server){
  if(!server)return;this.serverMe=cloneEntity(server);
  if(!this.visualMe||this.visualMe.room!==server.room||this.visualMe.dead!==server.dead){this.visualMe=cloneEntity(server);this.visualAt=performance.now()/1000;}
 }
 sendInput(input){
  input=input||{};
  // Pointer/touch taps can be shorter than the 50-67 ms network cadence. Preserve the
  // rising edge until a packet is actually sent so an 8-player render hitch cannot eat
  // an attack or special input. Continuous state (movement/block/sprint/aim) still uses
  // the newest sample only.
  if(input.attack&&!this.prevInput.attack)this.edge.attack=true;
  if(input.special&&!this.prevInput.special)this.edge.special=true;
  this.prevInput={attack:!!input.attack,special:!!input.special};
  const motionSignature=[input.mx||0,input.my||0,!!input.sprint,!!input.block].join('|');
  if(motionSignature!==this.motionSignature){this.motionSignature=motionSignature;this.inputHistory.push({at:performance.now()/1000,input:{...input}});if(this.inputHistory.length>64)this.inputHistory.shift();}
  this.pending=input;
 }
 // A hidden tab can stop requestAnimationFrame before its next network tick.
 // Flush neutral input now and cancel unsent attack pulses instead of replaying them.
 releaseInput(){
  const active=i=>!!(i?.mx||i?.my||i?.attack||i?.special||i?.block||i?.sprint);
  const needsSend=active(this.pending)||active(this.sentInput)||this.edge.attack||this.edge.special||this.sentPulse;
  this.sendInput({});this.edge.attack=this.edge.special=false;this.sentPulse=false;
  if(needsSend){this.sentInput={};this.sentSignature='{}';this.sent=this.clock;this.post('dw_input',{input:{}});}
 }
 sendCommand(command){const c={...command};if(c.target==='local')c.target=this.id;if(c.targetId==='local')c.targetId=this.id;this.post('dw_command',{command:c});}
 update(dt){
  this.clock+=dt;
  const signature=JSON.stringify(this.pending);
  const active=!!(this.pending.mx||this.pending.my||this.pending.attack||this.pending.special||this.pending.block||this.pending.sprint);
  const previous=this.sentInput||{},critical=['mx','my','attack','special','block','sprint'].some(k=>(this.pending[k]||0)!==(previous[k]||0))||this.edge.attack||this.edge.special||this.sentPulse;
  const changed=signature!==this.sentSignature;
  if(this.clock-this.sent>=(critical?.025:active||changed?.05:.5)-1e-6){
   this.sentSignature=signature;this.sentInput={...this.pending};
   this.sent=this.clock;
   const input={...this.pending,attack:!!this.pending.attack||this.edge.attack,special:!!this.pending.special||this.edge.special};
   this.sentPulse=input.attack!==!!this.pending.attack||input.special!==!!this.pending.special;
   this.post('dw_input',{input});
   this.edge.attack=this.edge.special=false;
  }
 }
 snapshot(){return this.latest;}
 advanceClock(now){
  const dt=Math.max(0,now-(this.clockAt??now));this.clockAt=now;
  if(this.serverOffset!==null&&Number.isFinite(this.offsetTarget))this.serverOffset+=clamp(this.offsetTarget-this.serverOffset,-dt*.25,dt*.25);
 }
 interpolateRemote(now){
  if(!this.latest||this.frames.length<2)return this.latest;
  const serverTimeline=this.serverOffset!==null&&this.frames.every(f=>Number.isFinite(f.state.time)),frameTime=f=>serverTimeline?f.state.time:f.at;
  let target=(serverTimeline?now-this.serverOffset:now)-this.interpDelay;
  if(serverTimeline){target=Math.max(this.remoteRenderTime??-Infinity,target);this.remoteRenderTime=target;}
  let a=this.frames[0],b=null;
  for(const frame of this.frames){if(frameTime(frame)<=target)a=frame;else{b=frame;break;}}
  if(!b){
   const last=this.frames.at(-1),prev=this.frames.at(-2);if(!prev)return last.state;
   const ahead=clamp(target-frameTime(last),0,.15),span=Math.max(.001,frameTime(last)-frameTime(prev)),factor=ahead/span;
   const extrapolate=(old,values,actors=false)=>{const ids=new Map((old||[]).map(e=>[e.id,e]));return (values||[]).map(e=>{if(e.id==='local')return e;const q=ids.get(e.id);if(!q||q.room!==e.room||q.dead!==e.dead)return e;const dx=e.x-q.x,dy=e.y-q.y;if(Math.hypot(dx,dy)>2.5)return e;const distance=Math.hypot(dx,dy),maxSpeed=actors&&Number.isFinite(e.stats?.speed)?e.stats.speed*1.6:Number.isFinite(e.speed)?e.speed:Infinity,scale=distance>0?Math.min(1,maxSpeed*span/distance):1;
     return {...e,x:e.x+dx*factor*scale,y:e.y+dy*factor*scale};});};
   const ageTimers=e=>({...e,...Object.fromEntries(['attackPose','hitPose','life'].filter(k=>Number.isFinite(e[k])).map(k=>[k,Math.max(0,e[k]-ahead)]))});
   return {...last.state,time:last.state.time+ahead,entities:extrapolate(prev.state.entities,last.state.entities,true).map(e=>e.id==='local'?e:ageTimers(e)),projectiles:extrapolate(prev.state.projectiles,last.state.projectiles),effects:(last.state.effects||[]).map(ageTimers)};
  }
  const span=Math.max(.001,frameTime(b)-frameTime(a)),t=clamp((target-frameTime(a))/span,0,1),mix=(x,y)=>x+(y-x)*t;
  const interp=(old,values)=>{const ids=new Map((old||[]).map(e=>[e.id,e]));return (values||[]).map(e=>{if(e.id==='local')return e;const q=ids.get(e.id);if(!q||q.room!==e.room||q.dead!==e.dead||Math.hypot(e.x-q.x,e.y-q.y)>2.5)return e;const out={...e,x:mix(q.x,e.x),y:mix(q.y,e.y)};for(const k of ['attackPose','hitPose','life'])if(Number.isFinite(q[k])&&Number.isFinite(e[k])&&e[k]<=q[k])out[k]=mix(q[k],e[k]);if(Number.isFinite(q.facing)&&Number.isFinite(e.facing))out.facing=q.facing+Math.atan2(Math.sin(e.facing-q.facing),Math.cos(e.facing-q.facing))*t;return out;});};
  const renderTime=mix(a.state.time,b.state.time);
  // Effect lifetimes are clocks, not positions. Even newly created effects need to
  // advance on the render timeline instead of waiting for another matching packet.
  const effects=(b.state.effects||[]).map(f=>({...f,life:f.life+b.state.time-renderTime})).filter(f=>f.life>0&&f.life<=f.maxLife+1e-6);
  return {...b.state,time:renderTime,entities:interp(a.state.entities,b.state.entities),projectiles:interp(a.state.projectiles,b.state.projectiles),zones:a.state.zones||b.state.zones,effects};
 }
 renderSnapshot(now=performance.now()/1000){
  this.advanceClock(now);
  const state=this.interpolateRemote(now);if(!state||!this.serverMe)return state;
  // Predict on one server simulation timeline. Packet arrival jitter must not reset
  // the prediction age to zero and pull a continuously moving player backwards.
  // A bounded horizon still stops prediction during a real network outage.
  const target=cloneEntity(this.serverMe),predictionStart=this.serverOffset===null||this.serverMeTime===null?this.lastReceiveAt:this.serverMeTime+this.serverOffset,age=clamp(now-predictionStart,0,.25),predictionEnd=predictionStart+age;
  // Replay the input that was active in each unconfirmed interval. A newly released
  // or reversed key must not erase movement predicted before that input change.
  this.predictionMap={...this.latest.map,bodies:(this.latest.entities||[]).filter(e=>e.id!=='local')};
  let cursor=predictionStart,activeInput={};
  for(const sample of this.inputHistory){if(sample.at<=cursor){activeInput=sample.input;continue;}if(sample.at>predictionEnd)break;this.advanceLocal(target,sample.at-cursor,activeInput);cursor=sample.at;activeInput=sample.input;}
  this.advanceLocal(target,predictionEnd-cursor,this.inputHistory.length?activeInput:this.pending);delete target.predictionTime;delete target.predictionSpeed;this.orientLocal(target);
  const prev=this.visualMe;
  if(!prev||prev.room!==target.room||prev.dead!==target.dead||Math.hypot(target.x-prev.x,target.y-prev.y)>1.6)this.visualMe=cloneEntity(target);
  else{
   const dt=clamp(now-(this.visualAt||now),0,.05),dashVisual=!!this.pending?.sprint||!!target.dashing,blend=1-Math.exp(-dt*(dashVisual?56:38)),x=prev.x+(target.x-prev.x)*blend,y=prev.y+(target.y-prev.y)*blend;
   this.visualMe=cloneEntity(target);this.visualMe.x=x;this.visualMe.y=y;
  }
  this.visualAt=now;const me=this.visualMe,pmx=Number(this.pending?.mx)||0,pmy=Number(this.pending?.my)||0,plen=Math.hypot(pmx,pmy);
  const localEntity={...this.serverMe,x:me.x,y:me.y,facing:me.facing,attackPose:Math.max(0,(this.serverMe.attackPose||0)-age),hitPose:Math.max(0,(this.serverMe.hitPose||0)-age),poseTime:(this.latest?.time||0)+age,visualMoving:plen>.001&&!me.dead&&!(me.stun>0)&&!(me.root>0)&&!me.cast,visualMoveFacing:plen>.001?Math.atan2(pmy,pmx):me.facing};
  const entities=(state.entities||[]).map(e=>e.id==='local'?localEntity:e);
  // Remote actors are intentionally shown on the interpolation timeline, but the local
  // player's attack state must not live on that delayed timeline. Otherwise the character
  // is rendered at the current position while slash/cast/projectile visuals are 70-140 ms
  // behind and appear to originate from empty space.
  const latest=this.latest||state,localNow=list=>(list||[]).filter(v=>v?.owner==='local'),remoteDelayed=list=>(list||[]).filter(v=>v?.owner!=='local');
  const predictProjectile=p=>{const next={...p,x:p.x+Math.cos(p.angle||0)*(p.speed||0)*age,y:p.y+Math.sin(p.angle||0)*(p.speed||0)*age};return latest.map&&lineOfSight(latest.map,p,next)?next:p;};
  const projectiles=[...remoteDelayed(state.projectiles),...localNow(latest.projectiles).map(predictProjectile)];
  const zones=[...remoteDelayed(state.zones),...localNow(latest.zones)];
  const effects=[...remoteDelayed(state.effects),...localNow(latest.effects).map(f=>({...f,life:Math.max(0,f.life-age)}))].filter(f=>f.life>0);
  return {...state,networkInterpolated:true,entities,me:localEntity,projectiles,zones,effects};
 }
 close(){this.sendInput({});this.post('dw_input',{input:{}});}
}
