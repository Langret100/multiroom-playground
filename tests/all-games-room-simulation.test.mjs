import test from 'node:test';
import assert from 'node:assert/strict';
import {RoomDO} from '../cf-worker/src/index.js';
const modes=['bloomshot','waterblast','malrang','snaketail','soccer','starpaint','togester','dungeonwarden','drawanswer','geumchikeo','stackga','suika','backrooms3d','suhaktokki','mathexplorer','mathfront'];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function fixture(mode){
 const r=new RoomDO({},{});const ids=mode==='suhaktokki'?['a','b','c','d']:['a','b'];
 r.meta={roomId:'qa-'+mode,mode,phase:'lobby',ownerUserId:'a',maxPlayers:8,status:'waiting',title:'QA',battleMode:'solo',dungeonMode:'arena'};
 r._scheduleLobbyUpdate=()=>{};r._presenceClear=async()=>{};r._presenceSet=async()=>{};r._deleteFromLobby=async()=>{};
 const peers={};for(const [i,id] of ids.entries()){
  const listeners={},ws={readyState:1,send(s){this.sent.push(JSON.parse(s))},sent:[],addEventListener(t,f){listeners[t]=f},serializeAttachment(){},deserializeAttachment(){return null},close(){return listeners.close?.()},emit(t,d={}){return listeners.message({data:JSON.stringify({t,d})})}};
  peers[id]=ws;r.users.set(id,{nick:id,seat:i,isHost:i===0,ready:true,team:i%2?'red':'blue'});r.sockets.set(ws,id);r.userSockets.set(id,ws);r._wireSocket(ws);
 }
 return {r,peers,ids,cleanup(){r._resetTransientRoomState()}};
}
const last=(ws,t)=>ws.sent.filter(p=>p.t===t).at(-1)?.d;
for(const mode of modes)test(`${mode}: actual RoomDO start, mode-specific message exchange, reset and second start`,async()=>{
 const f=fixture(mode),{r,peers:{a,b},ids}=f;try{
 await b.emit('start');assert.equal(r.meta.phase,'lobby','non-owner start');await a.emit('start');assert.equal(r.meta.phase,'playing');assert.ok(last(b,'started'));const p=last(a,'started')?.startPayload;
 switch(mode){
 case 'bloomshot':await a.emit('bs_sync');await b.emit('bs_sync');assert.ok(last(b,'bs_state'));break;
 case 'waterblast':await a.emit('wb_sync');await b.emit('wb_sync');assert.ok(r.authority.isReady());assert.ok(last(b,'wb_snapshot'));break;
 case 'starpaint':await a.emit('pb_sync',{loaded:true});await b.emit('pb_sync',{loaded:true});assert.ok(r.authority.isReady());assert.ok(last(b,'pb_state')||last(b,'pb_world')||b.sent.some(x=>x.t.startsWith('pb_')));break;
 case 'malrang':for(const id of ids)await f.peers[id].emit('ml_loaded',{matchId:r.ml.matchId,wireVersion:2});assert.ok(r.ml.engine);await delay(130);assert.ok(last(b,'ml_world'));break;
 case 'snaketail':await b.emit('st_sync');assert.ok(b.sent.some(x=>x.t.startsWith('st_')));break;
 case 'soccer':await b.emit('sc_sync');assert.ok(r.sc.round);assert.ok(b.sent.some(x=>x.t.startsWith('sc_')));break;
 case 'togester':await b.emit('tg_sync');assert.ok(last(b,'tg_puzzle'));assert.ok(last(b,'tg_item'));break;
 case 'dungeonwarden':await b.emit('dw_sync');assert.ok(last(b,'dw_packet')?.packet);await b.emit('dw_input',{input:{mx:1,my:0}});break;
 case 'drawanswer':await b.emit('da_enter');await b.emit('da_sync');assert.ok(r.da.active);assert.ok(b.sent.some(x=>x.t.startsWith('da_')));break;
 case 'geumchikeo':await a.emit('sk_msg',{msg:{t:'kw_done',words:['학교']}});await b.emit('sk_msg',{msg:{t:'kw_done',words:['사과']}});assert.equal(r.gk.phase,'playing');assert.ok(last(b,'sk_msg'));break;
 case 'stackga':case 'suika':assert.ok(r.tour?.current);assert.ok(last(b,'match'));await a.emit('duel_state',{state:{score:1}});assert.equal(last(b,'duel_state').sid,'a');await a.emit('duel_over');assert.equal(last(b,'result').winnerSid,'b');break;
 case 'backrooms3d':assert.equal(p.playerCount,2);await b.emit('br_msg',{msg:{kind:'state',x:0,z:5,y:.05,seq:1}});assert.equal(r.br.latestStates.b.from,'b');assert.equal(last(a,'br_msg').msg.from,'b');break;
 case 'suhaktokki':assert.equal(p.roster.length,4);assert.equal(p.practice,false);assert.equal(p.serverAuthority,true);await b.emit('sk_msg',{msg:{t:'join',from:'b',cid:'b',joinToken:'tb',sessionId:'b'}});assert.equal(b.sent.findLast(x=>x.d?.msg?.t==='joinAck').d.msg.from,'server');assert.equal(last(a,'sk_msg').msg.from,'server');break;
 case 'mathexplorer':assert.equal(p.playerCount,2);assert.equal(p.serverAuthority,true);await a.emit('mx_msg',{msg:{kind:'char_selected',character:'warrior',matchId:p.matchId}});await b.emit('mx_msg',{msg:{kind:'char_selected',character:'mage',matchId:p.matchId}});assert.equal(r.mx.engine.phase,'playing');await b.emit('mx_msg',{msg:{kind:'input',seq:1,x:1800,y:1500,active:true,matchId:p.matchId}});assert.equal(r.mx.engine.inputs.get('b').x,1800);assert.equal(last(a,'mx_msg').msg.from,'server');break;
 case 'mathfront':assert.equal(p.roster.length,2);await b.emit('mf_sync');assert.ok(last(b,'mf_start'));const actor=r.mf.engine.actors.get('b');await b.emit('mf_msg',{msg:{kind:'state',matchId:p.matchId,x:actor.x,y:actor.y,z:actor.z,lifeSeq:actor.lifeSeq,seq:1}});assert.equal(a.sent.findLast(x=>x.d?.msg?.kind==='state').d.msg.from,'b');assert.equal(p.host,'server');break;
 }
 // Exercise the common server reset path (not a natural victory simulation).
 if(r._backToLobbyTimer){clearTimeout(r._backToLobbyTimer);r._backToLobbyTimer=null;}r._endAndBackToLobby(0);await delay(20);assert.equal(r.meta.phase,'lobby');assert.ok(last(b,'backToRoom'));assert.ok([...r.users.values()].every(u=>!u.ready));for(const u of r.users.values())u.ready=true;await a.emit('start');assert.equal(r.meta.phase,'playing');
 }finally{f.cleanup()}
});

test('backrooms human capture is server-only, cached with stable identity and clock finishes without a host tick',async()=>{
 const f=fixture('backrooms3d'),{r,peers:{a,b}}=f;try{await a.emit('start');const br=r.br,stamp=Date.now();br.startPayload.startedAt=stamp-11000;br.startPayload.layoutVersion=0;const hunter=br.startPayload.monsterSid, rabbit=hunter==='a'?'b':'a';br.latestStates[hunter]={x:0,z:0,_serverAt:stamp};br.latestStates[rabbit]={x:1,z:0,_serverAt:stamp,hasKey:true};r._checkBackroomsCatches();assert.equal(br.caughtCounts[rabbit],1);const rec=br.captureRecords[rabbit];assert.ok(rec.id);assert.equal(br.latestStates[rabbit].hasKey,false);await a.emit('br_msg',{msg:{kind:'world',ts:stamp,captures:[{target:rabbit,count:2,id:'fake'}]}});assert.equal(br.captureRecords[rabbit].id,rec.id);assert.equal(br.latestWorld,null);await f.peers[rabbit].emit('br_msg',{msg:{kind:'world_req'}});const sync=f.peers[rabbit].sent.findLast(x=>x.d?.msg?.kind==='capture_sync').d.msg;assert.equal(sync.record.id,rec.id);assert.equal(sync.record.count,1);br.startPayload.startedAt=Date.now()-300000;r._scheduleBackroomsClock();await delay(20);assert.ok(br.ending);assert.equal(last(b,'br_msg').msg.kind,'game_end');}finally{f.cleanup()}
});
test('mathfront RoomDO rejects forged outcomes and syncs server health and scores',async()=>{
 const f=fixture('mathfront'),{r,peers:{a,b}}=f;try{await a.emit('start');const {engine,startPayload}=r.mf,matchId=startPayload.matchId;const aa=engine.actors.get('a'),bb=engine.actors.get('b');await b.emit('mf_msg',{msg:{kind:'hit',matchId,target:'a',damage:100}});await a.emit('mf_msg',{msg:{kind:'world',matchId,scores:{blue:50}}});assert.equal(aa.hp,100);assert.equal(engine.scores.blue,0);bb.spawnUntil=0;engine.damage(bb,aa,30,Date.now(),{});r._flushMathfront();assert.equal(last(a,'mf_msg').msg.actors.b.hp,70);await b.emit('mf_sync');const m=last(b,'mf_msg').msg;assert.equal(m.kind,'world');assert.equal(m.from,'server');assert.equal(m.actors.b.hp,70);assert.equal(m.sync,true);assert.equal(r.mf.startPayload.host,'server');}finally{f.cleanup()}
});
test('explorer guest exit does not end room or send further game states',async()=>{
 const f=fixture('mathexplorer'),{r,peers:{a,b}}=f;try{await a.emit('start');const e=r.mx.engine,matchId=r.mx.startPayload.matchId;await a.emit('mx_msg',{msg:{kind:'char_selected',character:'warrior',matchId}});await b.emit('mx_msg',{msg:{kind:'char_selected',character:'mage',matchId}});assert.ok(e.players.has('b'));await b.emit('mx_over');assert.equal(r.meta.phase,'playing');assert.ok(a.sent.some(x=>x.d?.msg?.kind==='peer_left'));assert.equal(e.players.has('b'),false);await b.emit('mx_msg',{msg:{kind:'input',seq:2,x:1500,y:1500,active:true,matchId}});assert.equal(e.inputs.has('b'),false);await a.emit('mx_msg',{msg:{kind:'world',matchId,score:99999}});assert.notEqual(e.g.score,99999);}finally{f.cleanup()}
});
test('tokki RoomDO rejects forged outcome and identity, accepts bound movement without host',async()=>{
 const f=fixture('suhaktokki'),{r,peers:{a,b}}=f;try{await a.emit('start');const e=r.sk.engine,pid=e.ids.get('b');await b.emit('sk_msg',{msg:{t:'state',from:'b',sessionId:'b',winner:'crew'}});assert.equal(e.G.state.winner,null);await b.emit('sk_msg',{msg:{t:'moveIntent',from:'a',sessionId:'a',mvx:1,mvy:0,seq:1}});assert.equal(e.G.host.inputs.has(pid),false);await b.emit('sk_msg',{msg:{t:'moveIntent',from:'b',sessionId:'b',mvx:1,mvy:0,seq:1}});assert.equal(e.G.host.inputs.get(pid).mvx,1);await a.emit('sk_over');assert.equal(r.meta.phase,'playing');}finally{f.cleanup()}
});
