import test from 'node:test';
import assert from 'node:assert/strict';
import {RoomDO} from '../cf-worker/src/index.js';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const modes=['bloomshot','waterblast','malrang','snaketail','soccer','starpaint','togester','dungeonwarden','drawanswer','geumchikeo','stackga','suika','backrooms3d','suhaktokki','mathexplorer','mathfront'];
const last=(p,t)=>p.in.filter(m=>m.t===t).at(-1)?.d;
function fixture(mode,count=2){
 const r=new RoomDO({},{}), peers={}, ids=Array.from({length:count},(_,i)=>String.fromCharCode(97+i));
 r.meta={roomId:'virtual-'+mode,mode,phase:'lobby',ownerUserId:'a',maxPlayers:8,status:'waiting',title:'QA',battleMode:'solo',dungeonMode:'arena'};
 r._scheduleLobbyUpdate=()=>{};r._presenceClear=async()=>{};r._presenceSet=async()=>{};r._deleteFromLobby=async()=>{};
 for(const [i,id] of ids.entries()){
  const handlers={},p={id,readyState:1,in:[],send(raw){this.in.push(JSON.parse(raw));},addEventListener(t,f){handlers[t]=f;},serializeAttachment(){},deserializeAttachment(){return null;},close(){if(this.readyState===3)return;this.readyState=3;handlers.close?.();},emit(t,d={}){return handlers.message({data:JSON.stringify({t,d})});}};
  peers[id]=p;r.users.set(id,{nick:id,seat:i,isHost:i===0,ready:true,team:i%2?'red':'blue'});r.sockets.set(p,id);r.userSockets.set(id,p);r._wireSocket(p);
 }
 return {r,ids,peers,cleanup(){r._resetTransientRoomState();}};
}
// Model ordered WebSocket delivery: varying one-way latency, including a 250ms
// head-of-line stall. Later messages cannot overtake earlier messages per peer.
// No random loss/reordering is injected into an established WebSocket stream.
async function network(f,build,n=8){
 const start=performance.now();let arrivals=[];
 for(const [i,id] of f.ids.entries()){
  let previous=0;
  for(let j=0;j<n;j++){
   const packet=build(id,j,i);if(!packet)continue;
   const scheduled=j*50,delay=[20,65,35,250,15,25,80,20][(j+i)%8];
   const arrival=Math.max(previous,scheduled+delay);previous=arrival;
   arrivals.push(new Promise((resolve,reject)=>setTimeout(()=>Promise.resolve(f.peers[id].emit(...packet)).then(resolve,reject),arrival)));
  }
 }
 await Promise.all(arrivals); await sleep(160);return Math.round(performance.now()-start);
}
for(const mode of modes)test(`${mode}: concurrent client commands with ordered jitter and server snapshots`,async()=>{
 const count=['suhaktokki','snaketail','dungeonwarden'].includes(mode)?4:2;
 const f=fixture(mode,count),{r,ids,peers}=f,{a,b}=peers;
 try{
  await a.emit('start');assert.equal(r.meta.phase,'playing');assert.ok(last(b,'started'));
  const p=last(a,'started')?.startPayload, stamp=Date.now();
  let make,check,wait=0;
  switch(mode){
   case 'bloomshot':{
    const w=r.authority.world;await a.emit('bs_sync');await b.emit('bs_sync');
    make=(id,j,i)=>j<3?['bs_input',{input:{kind:'character',seq:j+1,match:w.id,turnSerial:w.turnSerial,value:(j+i)%4}}]:null;
    check=()=>{assert.ok(last(a,'bs_state'));assert.ok(last(b,'bs_state'));assert.ok(w.players.every(x=>Number.isFinite(x.hp)));};break;}
   case 'waterblast':{
    for(const id of ids)await peers[id].emit('wb_sync');const w=r.authority.world;wait=1850;
    make=(id,j,i)=>['wb_input',{input:{roundId:w.roundId,epoch:'qa-'+id,seq:j+1,moves:Array.from({length:j*3+3},(_,k)=>[k+1,i?'l':'r']),[i?'l':'r']:true,bombSeq:j>=2?1:0}}];
    check=()=>{assert.ok(last(b,'wb_snapshot'));assert.equal(w.bombs.length,2);for(const id of ids)assert.ok(w.players[id]._moveAck>0);};break;}
   case 'malrang':{
    const m=r.ml;for(const id of ids)await peers[id].emit('ml_loaded',{matchId:m.matchId,wireVersion:2});
    const groups=m.engine.packet().groups;
    make=(id,j)=>{const g=groups.find(g=>g[0]===m.roster.find(p=>p.sid===id).color);return ['ml_input',{matchId:m.matchId,kind:j===0?'down':j===7?'up':'move',memberId:g[1][0],x:g[2]+j*8,y:g[3]}];};
    check=()=>{const w=last(b,'ml_world');assert.ok(w);assert.equal(new Set(w.groups.flatMap(g=>g[1]).concat(w.pending.map(q=>q[1]))).size,30);};break;}
   case 'snaketail':{
    for(const id of ids)await peers[id].emit('st_sync');const e=r.st.engine;wait=1250;
    make=(id,j,i)=>['st_input',{matchId:e.id,seq:j+1,left:i%2===0&&j<6,right:i%2===1&&j<6,boost:j<6,active:false,angle:0}];
    check=()=>{assert.ok(last(b,'st_players'));for(const id of ids){const x=e.players.get(id);assert.equal(x.seq,8);assert.equal(x.input.boost,false);assert.ok(Number.isFinite(x.x));}};break;}
   case 'soccer':{
    const rid=r.sc.round.id;r._finishSoccerRound(rid);r._startSoccerCountdown(rid);r._startSoccerPlay(rid);const e=r.sc.engine;
    make=(id,j,i)=>['sc_pos',{stateSeq:j+1,goalSerial:e.goalSerial,dx:j<6?(i?-1:1):0,dy:0,sprint:false}];
    check=()=>{assert.ok(last(b,'sc_ball'));assert.ok(last(a,'sc_players'));assert.ok(Number.isFinite(e.ball.x));};break;}
   case 'starpaint':{
    for(const id of ids)await peers[id].emit('pb_sync',{loaded:true});wait=2550;
    make=(id,j,i)=>['pb_input',{input:{kind:'input',round:1,right:i===0&&j<6,left:i===1&&j<6,jumpSeq:j>=2?1:0,useSeq:0,pickSeq:0,swapSeq:0}}];
    check=()=>{assert.ok(last(b,'pb_state'));assert.ok(r.authority.world.players.b);assert.ok(Number.isFinite(r.authority.world.players.b.x));};break;}
   case 'togester':{
    for(const id of ids)await peers[id].emit('tg_sync');
    make=(id,j,i)=>['tg_state',{force:j===7,state:{x:100+i*100+j*3,y:2300,level:1,vx:j===7?0:3}}];
    check=()=>{assert.ok(last(b,'tg_players'));assert.equal(r.tg.players.b.x,221);assert.equal(r.tg.players.a.vx,0);};break;}
   case 'dungeonwarden':{
    for(const id of ids)await peers[id].emit('dw_sync');
    make=(id,j,i)=>['dw_input',{input:{mx:j<6?(i%2?1:-1):0,my:0,aimX:100,aimY:100,attack:j<6}}];
    check=()=>{assert.ok(last(b,'dw_packet')?.packet);assert.ok(r.dw.game.entities.every(e=>Number.isFinite(e.x)&&Number.isFinite(e.y)));};break;}
   case 'drawanswer':{
    const drawer=r.da.drawerUid;for(const id of ids)await peers[id].emit('da_enter');
    make=(id,j)=>id===drawer?['da_draw',{round:r.da.round,segs:[[j/10,0,(j+1)/10,1]],c:'#000000',w:4}]:null;
    check=()=>{assert.equal(r.da.ops.reduce((n,op)=>n+op.segs.length,0),8,'all valid drawing batches must survive ordered jitter');const other=ids.find(id=>id!==drawer);assert.equal(peers[other].in.filter(m=>m.t==='da_draw').length,8);assert.equal(peers[drawer].in.filter(m=>m.t==='da_draw').length,0);};break;}
   case 'geumchikeo':{
    await a.emit('sk_msg',{msg:{t:'kw_done',words:['학교']}});await b.emit('sk_msg',{msg:{t:'kw_done',words:['사과']}});
    make=(id,j)=>j===0?['sk_msg',{msg:{t:'chat',text:id==='a'?'사과':'학교'}}]:null;
    check=()=>{assert.equal(r.gk.events.filter(e=>e.kind==='penalty'&&e.why==='kw').length,2);assert.equal(r.gk.players.get('a').hits,1);assert.equal(r.gk.players.get('b').hits,1);assert.ok(last(b,'sk_msg'));};break;}
   case 'stackga':case 'suika':{
    make=(id,j)=>['duel_state',{state:{score:j+1,...(j===7?{over:true}:{})}}];
    check=()=>{assert.ok(b.in.some(m=>m.t==='duel_state'&&m.d.sid==='a'));assert.ok(a.in.some(m=>m.t==='duel_state'&&m.d.sid==='b'));};break;}
   case 'backrooms3d':{
    make=(id,j,i)=>['br_msg',{msg:{kind:'state',x:i*3+j*.05,z:5,y:.05,seq:j+1}}];
    check=()=>{assert.ok(r.br.latestStates.b);assert.ok(a.in.some(m=>m.d?.msg?.from==='b'));assert.ok(b.in.some(m=>m.d?.msg?.from==='a'));};break;}
   case 'suhaktokki':{
    for(const id of ids)await peers[id].emit('sk_msg',{msg:{t:'join',cid:id,sessionId:id,joinToken:id}});
    make=(id,j,i)=>['sk_msg',{msg:{t:'moveIntent',from:id,sessionId:id,mvx:j<6?(i%2?-1:1):0,mvy:0,seq:j+1}}];
    check=()=>{const e=r.sk.engine;for(const id of ids){const input=e.G.host.inputs.get(e.ids.get(id));assert.equal(input.mvx,0);}assert.ok(b.in.some(m=>m.d?.msg?.from==='server'));};break;}
   case 'mathexplorer':{
    await a.emit('mx_msg',{msg:{kind:'char_selected',character:'warrior',matchId:p.matchId}});await b.emit('mx_msg',{msg:{kind:'char_selected',character:'mage',matchId:p.matchId}});
    make=(id,j,i)=>['mx_msg',{msg:{kind:'input',seq:j+1,x:i?1200:1800,y:1500,active:j<6,matchId:p.matchId}}];
    check=()=>{for(const id of ids){assert.equal(r.mx.engine.inputs.get(id).seq,8);assert.equal(r.mx.engine.inputs.get(id).active,false);}assert.ok(b.in.some(m=>m.d?.msg?.kind==='world'));};break;}
   case 'mathfront':{
    await a.emit('mf_sync');await b.emit('mf_sync');
    make=(id,j)=>{const x=r.mf.engine.actors.get(id);return ['mf_msg',{msg:{kind:'state',matchId:p.matchId,x:x.x,y:x.y,z:x.z,yaw:j*.1,lifeSeq:x.lifeSeq,seq:j+1}}];};
    check=()=>{assert.ok(a.in.some(m=>m.d?.msg?.kind==='state'&&m.d.msg.from==='b'));assert.ok(b.in.some(m=>m.d?.msg?.kind==='world'));};break;}
  }
  if(wait)await sleep(wait);const elapsed=await network(f,make);check();
  // test end/reset and ensure delayed previous-match packets cannot revive it
  if(r._backToLobbyTimer){clearTimeout(r._backToLobbyTimer);r._backToLobbyTimer=null;}
  const late=make('b',0,1)||['client_ping',{}];r._endAndBackToLobby(0);await sleep(30);assert.equal(r.meta.phase,'lobby');
  await b.emit(...late);assert.equal(r.meta.phase,'lobby');
  console.log(`VIRTUAL ${mode} players=${count} elapsed_ms=${elapsed} outbound_packets=${ids.reduce((n,id)=>n+peers[id].in.length,0)}`);
 }finally{f.cleanup();}
});

test('DrawAnswer burst credit is bounded; unauthorized/stale strokes do not leak; sync retains accepted strokes',async()=>{
 const f=fixture('drawanswer'),{r,peers}=f;try{await peers.a.emit('start');const drawer=r.da.drawerUid,other=f.ids.find(id=>id!==drawer),p=peers[drawer],q=peers[other],round=r.da.round;
 const packet={round,segs:[[0,0,1,1]],c:'#000000',w:4};
 await q.emit('da_draw',packet);await p.emit('da_draw',{...packet,round:round-1});assert.equal(r.da.ops.length,0);
 // Synchronous flood, bounded burst allowance (real Date.now, no sleeping).
 for(let i=0;i<200;i++)await p.emit('da_draw',{...packet,segs:[[i/200,0,(i+1)/200,1]]});
 const accepted=r.da.ops.reduce((n,op)=>n+op.segs.length,0);assert.ok(accepted>=12&&accepted<=16,`accepted ${accepted}`);
 assert.equal(q.in.filter(m=>m.t==='da_draw').length,accepted);assert.equal(p.in.filter(m=>m.t==='da_draw').length,0);
 await sleep(110);await p.emit('da_draw',packet);assert.equal(r.da.ops.reduce((n,op)=>n+op.segs.length,0),accepted+1);
 await q.emit('da_sync');const replay=last(q,'da_replay');assert.ok(replay);assert.equal(replay.ops.reduce((n,op)=>n+op.segs.length,0),accepted+1);
 }finally{f.cleanup();}
});
