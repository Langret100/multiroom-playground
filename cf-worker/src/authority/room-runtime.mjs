import '../../../games/bloomshot/map-solids.js';
import '../../../games/bloomshot/engine.js';
import {createWaterblast} from './waterblast.mjs';
import {createStarpaint} from './starpaint.mjs';
const E=globalThis.BloomEngine;
export const SERVER_MODES=new Set(['bloomshot','waterblast','starpaint']);
export const AUTH_VERSION=2;
export function nativeMeta(meta){
 if(meta.mode==='math-explorer')return {...meta,mode:'mathexplorer'};
 if(meta.nativeMode===true)return meta;
 if(meta.mode==='suhaktokki'&&String(meta.title).startsWith('[BS]'))return {...meta,mode:'bloomshot',title:meta.title.slice(4)};
 if(meta.mode==='togester'&&String(meta.title).startsWith('[WB]'))return {...meta,mode:'waterblast',title:meta.title.slice(4)};
 return meta;
}
export class AuthoritativeRoom {
 constructor(mode,roster,battleMode,stamp=Date.now(),seed=(Math.random()*4294967296)>>>0){
  this.mode=mode;this.roster=roster.map(p=>({...p}));this.lastPublish=0;this.rates=new Map();this.offline=new Map();this.expired=new Set();this.createdAt=stamp;this.cpuTurn=-1;this.dirty=true;this.loaded=new Set();this.syncRates=new Map();this.active=mode==='bloomshot';
  if(mode==='bloomshot')this.world=E.create(roster,seed,stamp,{mode:battleMode,roomTeams:true});
  else if(mode==='starpaint'){this.engine=createStarpaint(roster,battleMode,stamp);this.world=this.engine.game;}
  else {this.engine=createWaterblast(roster,battleMode,stamp,seed);this.world=this.engine.world;}
 }
 isReady(){return this.active;}
 ready(sid,stamp){if(!this.member(sid)||this.active)return;this.loaded.add(sid);if(this.loaded.size===this.roster.length){this.active=true;if(this.mode==='starpaint')this.engine.start(stamp);else{this.world.startAt=stamp+1800;this.world.endAt=this.world.startAt+90000;}this.dirty=true;}}
 allowSync(sid,stamp){const prior=this.syncRates.get(sid);if(prior!==undefined&&stamp-prior<500)return false;this.syncRates.set(sid,stamp);return true;}
 member(sid){return this.roster.find(p=>p.sessionId===sid&&!this.expired.has(sid));}
 disconnect(sid,stamp){if(this.member(sid))this.offline.set(sid,stamp+8000);this.engine?.disconnect?.(sid);}
 reconnect(sid){this.offline.delete(sid);this.rates.delete(sid);this.engine?.reconnect?.(sid);}
 input(sid,raw,stamp,owner){
  if(!this.active||!this.member(sid)||this.offline.has(sid)||this.result()||!raw||typeof raw!=='object')return false;
  const rate=this.rates.get(sid)||{at:stamp,count:0,quiz:0};if(stamp-rate.at>=1000){rate.at=stamp;rate.count=rate.quiz=0;}const quiz=this.mode==='starpaint'&&['quiz','answer'].includes(raw.kind);this.rates.set(sid,rate);if(quiz?++rate.quiz>12:++rate.count>80)return false;
  if(this.mode==='starpaint')return this.engine.command(sid,raw,stamp);
  if(this.mode==='waterblast')return this.engine.input(sid,raw,stamp);
  if(raw.match!==this.world.id||!Number.isSafeInteger(raw.seq)||!Number.isInteger(raw.turnSerial))return false;
  // Copy only known primitive command fields. Never accept a client state or outcome.
  const cmd={};for(const k of ['kind','seq','match','turnSerial','value','angle','power','weapon','item','slot','face','direction'])if(['string','number','boolean'].includes(typeof raw[k]))cmd[k]=raw[k];
  if(typeof cmd.kind!=='string'||cmd.kind.length>24|| (cmd.kind==='item'&&!Object.hasOwn(E.ITEMS,cmd.item)))return false;
  const p=this.world.players.find(p=>p.sid===sid),before=p?.lastSeq;
  E.tick(this.world,stamp);const accepted=E.command(this.world,sid,cmd,stamp,owner);if(accepted||before!==p?.lastSeq)this.dirty=true;return accepted;
 }
 step(stamp,owner){
  for(const [sid,deadline] of this.offline)if(stamp>=deadline){this.offline.delete(sid);this.expired.add(sid);this.dirty=true;
   if(this.engine){this.engine.leave(sid);if(!this.active)this.aborted='참가자가 퇴장했습니다.';}
   else if(this.world.phase==='setup'){this.aborted='참가자가 퇴장했습니다.';}
   else E.roster(this.world,this.roster.filter(p=>!this.expired.has(p.sessionId)),stamp);
  }
  if(this.result())return;
  if(!this.active){if(stamp-this.createdAt>25000)this.aborted='참가자 연결 시간이 초과되었습니다.';return;}
  if(this.engine){this.engine.step(stamp);return;}
  if(this.world.phase==='setup'){if(stamp-this.createdAt>300000)this.aborted='캐릭터 선택 시간이 초과되었습니다.';return;}
  E.tick(this.world,stamp);const p=this.world.players[this.world.turn];
  if(this.world.phase==='aim'&&p?.cpu&&!p.falling&&this.world.deadline-stamp<8500&&this.cpuTurn!==this.world.turnSerial){
   this.cpuTurn=this.world.turnSerial;const aim=E.cpuAim(this.world,false);
   if(p.hp<p.maxHp*.35&&p.items.heal)E.command(this.world,p.sid,{seq:p.lastSeq+1,match:this.world.id,kind:'item',item:'heal'},stamp,owner);
   else if(this.world.round>=4&&this.world.turnSerial%4===0&&p.items.double)E.command(this.world,p.sid,{seq:p.lastSeq+1,match:this.world.id,kind:'item',item:'double'},stamp,owner);
   E.command(this.world,p.sid,{seq:p.lastSeq+1,match:this.world.id,kind:'fire',weapon:this.world.round%3===0?'special':'normal',...aim},stamp,owner);this.dirty=true;
  }
 }
 due(stamp){if(this.mode==='starpaint')return this.result()||stamp-this.lastPublish>=95;return this.result()||((this.dirty||this.world.eventSeq!==this.lastEvent||this.world.phase!==this.lastPhase)&&stamp-this.lastPublish>=80)||stamp-this.lastPublish>=(this.mode==='waterblast'?60:this.world.phase==='setup'?2000:1200);}
 packet(stamp,targeted=false){if(!targeted){this.dirty=false;this.lastPublish=stamp;this.lastEvent=this.world.eventSeq;this.lastPhase=this.world.phase;}if(this.mode==='starpaint')return {type:'pb_state',data:{state:this.engine.snapshot(stamp)}};if(this.engine)return {type:'wb_snapshot',data:{sid:'server',world:this.engine.snapshot(stamp)}};this.world.seq++;this.world.hostTime=stamp;return {type:'bs_state',data:{state:this.world,hostTime:stamp}};}
 result(){if(this.mode==='starpaint'&&!this.aborted)return this.engine.result();if(this.aborted)return {mode:this.mode,done:true,reason:this.aborted,winnerSeat:-1};if(this.mode==='bloomshot'&&this.world.phase==='over')return {mode:this.mode,done:true,winnerSeat:this.world.players.find(p=>p.sid===this.world.winner)?.seat??-1,winnerTeam:this.world.winnerTeam};if(this.mode==='waterblast'&&this.world.ended)return {mode:this.mode,done:true,winnerSeat:this.world.winnerSeat,winnerTeam:this.world.winnerTeam};return null;}
}
