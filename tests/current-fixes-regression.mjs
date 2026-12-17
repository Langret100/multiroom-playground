import fs from 'node:fs';
import { RoomDO } from '../cf-worker/src/index.js';
function ok(v,m){if(!v)throw new Error(m)}
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');

const sp=read('games/starpaint/index.html');
// Current predictor uses the request ACK and stable item ID, not the old localPickupPrediction object.
ok(sp.includes("me.predictedPickupId=String(frontItem.id||'')") && sp.includes('frontItem.taken=true'), 'starpaint local pickup prediction missing');
ok(sp.includes('if(pendingPickupId&&String(it.id)===pendingPickupId)obj.taken=true'), 'starpaint stale snapshot pickup preservation missing');
ok(sp.includes("spawnFx('shot',p.x+p.face*44") && sp.includes('previewGuestItemUse(me,held,now,effectiveShot)'), 'starpaint immediate guest item-use effect preview missing');
ok(sp.includes('function beginHitPrediction(') && sp.includes('function acceptHitPredictionState('), 'starpaint guest hit visual prediction missing');
ok(sp.includes('updatePredictedProjectiles(dt)') && sp.includes('updateHitPredictions(dt)'), 'starpaint prediction updater not connected');
ok(sp.includes('beginHitPrediction(hitPreview.player,{owner:me.sid,useSeq:input.useSeq}'), 'starpaint empty-hand instant knock preview missing');
ok(sp.includes('if(Math.hypot(dx,dy)<1){p.localHitPrediction=null;}'), 'starpaint host correction does not finish predicted knock reconciliation');

const stack=read('games/stackga/js/main.js');
const cpu=read('games/stackga/js/cpu.js');
ok(stack.includes('new CpuController(cpuGame, ((Math.random()*2**32)>>>0), window.SoloAI?.difficulty||"low")'), 'solo stackga CPU not lowered');
ok(cpu.includes('(this.diff === "low") ? 650 : 360'), 'easy CPU action pacing not reduced');

const gk=read('games/geumchikeo/index.html');
ok(gk.includes('SPAM_PENALTY=10'), 'spam penalty is not 10');
ok(gk.includes('normalized===lastOwnChatText'), 'consecutive duplicate block missing');
ok(gk.includes('도배 경고! -${SPAM_PENALTY} 체력'), 'spam warning text missing');

const soc=read('games/soccer/game.js');
ok(soc.includes('now-g.enteredAt>=180'), 'goal net dwell cap missing');
ok(soc.includes('score[team]=Math.max(0,Number(score[team]||0))+1'), 'host immediate goal score missing');
ok(soc.includes('x:FX+FW/2,y:KICKOFF_Y'), 'immediate midfield reset missing');

// Worker lifecycle: preserve result presentation, then reset once and unlock replay.
const env={LOBBY:{idFromName:()=>'',get:()=>({fetch:async()=>({})})}};
const room=new RoomDO({},env);
room._scheduleLobbyUpdate=()=>{};
const sent=[];
room._broadcast=(t,d)=>sent.push({t,d});
room._stopCpu=()=>{}; room._removeCpuUser=()=>{};
room.meta.phase='playing';room.meta.status='playing';room.meta.mode='starpaint';
room.users.set('h',{nick:'H',ready:true,seat:0,isHost:true});
room.users.set('g',{nick:'G',ready:true,seat:1,isHost:false});
// A live room has authenticated transport mocks, not only a stale roster.
for(const id of ['h','g']){const ws={readyState:1,send(){},serializeAttachment(){},deserializeAttachment(){return null;},close(){this.readyState=3;}};room.sockets.set(ws,id);room.userSockets.set(id,ws);}
room._endAndBackToLobby(10);
const pendingReset=room._backToLobbyTimer;room._endAndBackToLobby(10);
ok(room._backToLobbyTimer===pendingReset,"duplicate result scheduled another reset");
await new Promise(r=>setTimeout(r,30));
ok(room.meta.phase==='lobby'&&room.meta.status==='waiting','room phase did not reset after result delay');
ok([...room.users.values()].every(u=>u.ready===false),'ready flags did not reset after result delay');
ok(sent.some(x=>x.t==='room_state'&&x.d?.meta?.phase==='lobby'),'lobby room_state missing after result delay');
if(room._backToLobbyTimer){clearTimeout(room._backToLobbyTimer);room._backToLobbyTimer=null;}
console.log('current-fixes-regression PASS');

// Two-socket same-room replay: after an ended match, guest can ready and host can start again
// without leaving/recreating the room. This exercises the real RoomDO message path.
class MockSocket{
  constructor(name){this.name=name;this.listeners={};this.sent=[];this.closed=false;this._attachment=null;}
  addEventListener(t,fn){(this.listeners[t]||(this.listeners[t]=[])).push(fn)}
  send(raw){try{this.sent.push(JSON.parse(raw))}catch{this.sent.push(raw)}}
  close(){this.closed=true}
  serializeAttachment(v){this._attachment=v}
  deserializeAttachment(){return this._attachment}
  async emit(t,d={}){for(const fn of (this.listeners.message||[]))await fn({data:JSON.stringify({t,d})})}
}
const room2=new RoomDO({},env);
room2._scheduleLobbyUpdate=()=>{};room2._stopCpu=()=>{};room2._removeCpuUser=()=>{};
room2.meta.mode='starpaint';room2.meta.phase='playing';room2.meta.status='playing';room2.meta.ownerUserId='h';room2.meta.maxPlayers=8;
room2.users.set('h',{nick:'H',ready:true,seat:0,isHost:true});
room2.users.set('g',{nick:'G',ready:true,seat:1,isHost:false});
const hs=new MockSocket('h'), gs=new MockSocket('g');
room2.sockets.set(hs,'h');room2.sockets.set(gs,'g');room2.userSockets.set('h',hs);room2.userSockets.set('g',gs);
room2._wireSocket(hs);room2._wireSocket(gs);
room2._endAndBackToLobby(10);
await new Promise(r=>setTimeout(r,30));
ok(room2.meta.phase==='lobby','same-room replay: end did not unlock lobby');
await gs.emit('ready',{ready:true});
ok(room2.users.get('g')?.ready===true,'same-room replay: guest could not ready after return');
await hs.emit('start',{});
ok(room2.meta.phase==='playing','same-room replay: host could not start second match in same room');
ok(room2._backToLobbyTimer===null,'same-room replay: stale back-to-room timer survived second start');

// Worker-authoritative soccer scoring: server physics increments exactly once and broadcasts score.
const room3=new RoomDO({},env);
room3._scheduleLobbyUpdate=()=>{}; room3.meta.mode='soccer'; room3.meta.phase='playing'; room3.meta.status='playing'; room3.meta.ownerUserId='h';
room3.users.set('h',{nick:'H',ready:false,seat:0,isHost:true,team:'red'});
room3.users.set('g',{nick:'G',ready:false,seat:1,isHost:false,team:'blue'});
const sh=new MockSocket('soc-host'), sg=new MockSocket('soc-guest');
room3.sockets.set(sh,'h');room3.sockets.set(sg,'g');room3.userSockets.set('h',sh);room3.userSockets.set('g',sg);
room3._wireSocket(sh);room3._wireSocket(sg);
room3._initSoccer();const roundId=room3.sc.round.id;room3._finishSoccerRound(roundId);room3._startSoccerCountdown(roundId);room3._startSoccerPlay(roundId);
const e=room3.sc.engine;ok(e,'server engine missing');
await sh.emit('sc_goal',{team:'A',restartId:'goal-test-1'});
ok(room3.sc.score.A===0,'forged goal accepted');
Object.assign(room3.sc.players.h,{x:200,y:400});Object.assign(room3.sc.players.g,{x:700,y:400});Object.assign(e.ball,{x:866,y:180,z:0,vx:5,vy:0,vz:0,owner:null,ownerUntil:0});const ts=Date.now();for(let n=16;n<800;n+=16)e.step(ts+n);
ok(room3.sc.score.A===1&&room3.sc.score.B===0,'soccer Worker did not increment score from real goal');
const firstGoal=sg.sent.find(m=>m?.t==='sc_goal'&&m?.d?.restartId==='server:1');
ok(firstGoal?.d?.scoreA===1&&firstGoal?.d?.scoreB===0,'soccer score broadcast missing/wrong');
room3.sc.phase='playing';
await sh.emit('sc_goal',{team:'A',restartId:'goal-test-1'});
ok(room3.sc.score.A===1,'soccer duplicate goal edge counted twice');
room3._resetTransientRoomState();room2._resetTransientRoomState();room._resetTransientRoomState();
console.log('two-client-room-and-soccer PASS');
