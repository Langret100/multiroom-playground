import assert from 'node:assert/strict';
import {RoomDO} from '../cf-worker/src/index.js';
const r=new RoomDO({},{});r.meta={mode:'drawanswer',phase:'playing',ownerUserId:'h'};
const peers={};const out=[];r._broadcast=(t,d)=>out.push(['all',t,d]);r._send=(ws,t,d)=>out.push([ws.id,t,d]);r._endAndBackToLobby=()=>{};
for(const [id,seat] of [['h',0],['g',1]]){r.users.set(id,{nick:id,seat,isHost:seat===0});const ws={id,addEventListener(t,f){if(t==='message')peers[id]=(t,d)=>f({data:JSON.stringify({t,d})});}};r.sockets.set(ws,id);r.userSockets.set(id,ws);r._wireSocket(ws);}
r.da={active:true,round:2,drawerUid:'h',ops:[],endAt:Date.now()+60000,scores:{h:{score:3,nick:'h'},g:{score:1,nick:'g'}}};
await peers.h('da_draw',{round:1,segs:[[0,0,1,1]]});assert.equal(r.da.ops.length,0);
await peers.h('da_draw',{round:2,segs:[[0,0,2,-1],['a',0,1,1]],c:'#123456',w:4});assert.deepEqual(r.da.ops[0].segs,[[0,0,1,0]]);assert.deepEqual(out.filter(x=>x[1]==='da_draw').map(x=>x[0]),['g']);
await peers.g('da_clear',{round:2});assert.equal(r.da.ops.length,1);await peers.h('da_clear',{round:2});assert.equal(r.da.ops.length,0);assert.deepEqual(out.filter(x=>x[1]==='da_clear').map(x=>x[0]),['g']);
r.meta.mode='togester';r.tg.level=1;await peers.g('tg_level',{level:2});assert.equal(r.tg.level,1);r.tg.floors.keep={id:'keep'};await peers.h('tg_level',{level:2});assert.ok(r.tg.floors.keep);await peers.g('tg_reset',{});assert.ok(r.tg.floors.keep);await peers.h('tg_puzzle',{level:1,boxes:[]});assert.ok(!r.tg.puzzle);await peers.h('tg_puzzle',{level:2,boxes:[]});assert.ok(!r.tg.puzzle);
r.meta.phase='lobby';await peers.h('tg_state',{state:{x:99}});assert.equal(r.tg.players.h,undefined);
r.meta.phase='playing';r.meta.mode='stackga';r.tour={current:{a:'h',b:'__cpu__'}};let loser;r._onDuelOver=x=>loser=x;await peers.h('duel_over',{loserSid:'__cpu__'});assert.equal(loser,'__cpu__');await peers.g('duel_over',{loserSid:'__cpu__'});assert.equal(loser,'g');
console.log('PASS draw round/echo, togester forged level and stale state, inactive traffic, CPU result authority');
