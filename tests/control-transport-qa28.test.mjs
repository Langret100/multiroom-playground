import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {LobbyDO, RoomDO} from '../cf-worker/src/index.js';

const metadata={roomId:'r28',title:'QA28',mode:'stackga',maxPlayers:4,phase:'lobby',status:'waiting',ownerUserId:'a'};
function fixture(){
  let alarm=null;const data=new Map(),sockets=[],tasks=[],calls={put:0,delete:0,alarm:0};
  const state={acceptWebSocket(){},getWebSockets:()=>sockets.filter(w=>w.readyState===1),waitUntil:p=>tasks.push(p),storage:{async get(k){return structuredClone(data.get(k));},async put(k,v){calls.put++;data.set(k,structuredClone(v));},async delete(k){calls.delete++;data.delete(k);},async getAlarm(){return alarm;},async setAlarm(a){calls.alarm++;alarm=a;},async deleteAlarm(){alarm=null;}}};
  return {state,data,sockets,calls,get alarm(){return alarm;},async flush(){while(tasks.length)await Promise.all(tasks.splice(0));}};
}
const post=(p,d)=>new Request('https://lobby/internal/'+p,{method:'POST',body:JSON.stringify(d)});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function peer(f,uid='a',readyState=1){const w={readyState,sent:[],att:{uid,nick:uid,seat:uid==='a'?0:1,isHost:uid==='a',team:'blue'},send(s){this.sent.push(JSON.parse(s));},close(){this.readyState=3;},serializeAttachment(v){this.att=structuredClone(v);},deserializeAttachment(){return structuredClone(this.att);}};f.sockets.push(w);return w;}
function env(fetch){return {LOBBY:{idFromName:n=>n,get:()=>({fetch})}};}
const src=fs.readFileSync(new URL('../js/core/net.js',import.meta.url),'utf8');
function netContext(extra={}){const c=vm.createContext({window:{APP_CONFIG:{SERVER_ENDPOINT:'wss://primary.test',SERVER_HTTP:'https://api.test'},location:{hostname:'play.test',protocol:'https:',host:'play.test'}},localStorage:{getItem:()=>null,setItem(){}},sessionStorage:{getItem:()=> 'a'},Date,Map,Set,Promise,JSON,Array,AbortController,setTimeout,clearTimeout,queueMicrotask,console,...extra});vm.runInContext(src.replace('window.Net = {','window.QA={CFClient,RoomConnection,translateOut,translateIn};window.Net = {'),c);return c;}

test('retirement is durable BEFORE the cross-object delete, and a fresh instance cannot reopen it',async()=>{
 const f=fixture();let release,entered;const seen=new Promise(r=>entered=r);let calls=0;
 const e=env(async()=>{calls++;entered();return new Promise(r=>release=r);});
 const room=new RoomDO(f.state,e);room.meta={...room.meta,...metadata};const deleting=room._retireRoom();
 try{await seen;assert.equal(f.data.get('waiting-room-meta-v1')?.retiredRoomId,metadata.roomId);assert.ok(f.alarm>Date.now());const cold=new RoomDO(f.state,e);await cold._ensureRoomLoaded();assert.equal(cold._retired,true);assert.equal(calls,1);}
 finally{release?.(new Response('{"ok":true}'));await deleting;await f.flush();}
 assert.equal(f.alarm,null);assert.equal(f.data.has('waiting-room-meta-v1'),false);
});

test('closing final open transport retires room even when a second already-closed socket still exists',async()=>{
 const f=fixture(),a=peer(f,'a'),b=peer(f,'b');f.data.set('waiting-room-meta-v1',{meta:metadata});let deletes=0;const r=new RoomDO(f.state,env(async()=>{deletes++;return new Response('{"ok":true}');}));
 await r._ensureRoomLoaded();try{a.close();b.close();await r.webSocketClose(a,1000,'leave');await f.flush();assert.equal(r._retired,true);assert.equal(r.users.size,0);assert.equal(deletes,1);}
 finally{r._resetTransientRoomState();await f.flush();}
});

test('directory phase update retries on transient failure and sends the latest phase, not a stale pending payload',async()=>{
 const f=fixture(),calls=[];const r=new RoomDO(f.state,env(async(url,init)=>{calls.push(JSON.parse(init.body));if(calls.length===1)throw Error('temporary');return new Response('{"ok":true}');}));r.meta={...r.meta,...metadata,phase:'playing',status:'playing'};r.users.set('a',{nick:'a'});r._scheduleLobbyUpdate(0);await sleep(30);r.meta.phase='lobby';r.meta.status='waiting';await sleep(400);await f.flush();try{assert.ok(calls.length>=2);assert.equal(calls.at(-1).status,'waiting');assert.equal(JSON.parse(r._lastLobbyUpdateBody).status,'waiting');}finally{r._resetTransientRoomState();await f.flush();}
});

test('successful HTTP response carrying room-removed is not treated as a successful directory update',async()=>{
 const f=fixture();const r=new RoomDO(f.state,env(async(url,init)=>new Response('{"ok":false,"reason":"room-removed"}')));r.meta={...r.meta,...metadata};r.users.set('a',{nick:'a'});r._scheduleLobbyUpdate(0);await sleep(100);await f.flush();try{assert.notEqual(r._lastLobbyUpdateBody,JSON.stringify(r._directorySnapshot()));}finally{r._resetTransientRoomState();await f.flush();}
});

test('closed socket cannot poison the per-recipient control snapshot cache',async()=>{
 const f=fixture(),a=peer(f);f.data.set('waiting-room-meta-v1',{meta:metadata});const r=new RoomDO(f.state,{});await r._ensureRoomLoaded();try{a.readyState=3;r._broadcast('room_state',r._snapshot());assert.equal(a.sent.length,0);a.readyState=1;r._broadcast('room_state',r._snapshot());assert.equal(a.sent.length,1);}finally{r._resetTransientRoomState();await f.flush();}
});

test('a failed persistence operation cannot be acknowledged by an identical retry without saving',async()=>{
 const f=fixture(),l=new LobbyDO(f.state,{});await l._ensureLobbyLoaded();const id=(await (await l.fetch(post('createRoom',{mode:'stackga',creatorUserId:'a'}))).json()).roomId;const orig=f.state.storage.put;let fail=true;f.state.storage.put=async(k,v)=>{if(k==='active-room-directory'&&fail){fail=false;throw Error('write failed');}return orig(k,v);};const d={roomId:id,players:2,status:'playing'};await assert.rejects(l.fetch(post('roomUpdate',d)));assert.equal(f.data.get('active-room-directory')[id].status,'waiting');const retry=await l.fetch(post('roomUpdate',d));assert.ok(retry.ok);assert.equal(f.data.get('active-room-directory')[id].status,'playing');
});

test('same creation request is idempotent, different request can create a different room',async()=>{
 const f=fixture(),l=new LobbyDO(f.state,{}),opts={mode:'stackga',creatorUserId:'a',createRequestId:'request1'};const a=await(await l.fetch(post('createRoom',opts))).json(),b=await(await l.fetch(post('createRoom',opts))).json(),c=await(await l.fetch(post('createRoom',{...opts,createRequestId:'request2'}))).json();assert.equal(a.roomId,b.roomId);assert.notEqual(a.roomId,c.roomId);assert.equal(Object.keys(l.rooms).length,2);
});

test('successful fallback WebSocket endpoint is preferred for the next connection',async()=>{
 const urls=[];class WS{constructor(url){this.url=url;urls.push(url);queueMicrotask(()=>url.includes('primary')?this.onerror?.():this.onopen?.());}close(){}}
 const c=netContext({WebSocket:WS});const x=new c.window.QA.CFClient();x._candidates.push('wss://fallback.test');await x._openWithProbe('/ws/lobby');await x._openWithProbe('/ws/room/r');assert.deepEqual(urls,['wss://primary.test/ws/lobby','wss://fallback.test/ws/lobby','wss://fallback.test/ws/room/r']);
});

test('configured HTTP API is retained when the configured WebSocket connects',async()=>{
 class WS{constructor(url){this.url=url;queueMicrotask(()=>this.onopen?.());}close(){}}
 const c=netContext({WebSocket:WS});const x=new c.window.QA.CFClient();await x._openWithProbe('/ws/lobby');assert.equal(x.httpBase,'https://api.test');
});

test('room receive route table is allocated once, outbound pass-through allocates no sets',()=>{
 let allocations=0;class CountingSet extends Set{constructor(...args){super(...args);allocations++;}}const c=netContext({Set:CountingSet}),q=c.window.QA;const baseline=allocations;for(let i=0;i<10000;i++){assert.equal(q.translateIn('room',{t:'sc_players',d:{i}}).payload.i,i);assert.equal(q.translateOut('room','sc_pos',{i}).d.i,i);}assert.equal(allocations,baseline);
});

test('retirement intent survives while an earlier directory RPC is still queued',async()=>{
 const f=fixture();const r=new RoomDO(f.state,env(async()=>new Response('{"ok":true}')));r.meta={...r.meta,...metadata};let release;const held=r._queueDirectory(()=>new Promise(resolve=>release=resolve));await Promise.resolve();const retired=r._retireRoom();
 try{await Promise.resolve();await Promise.resolve();assert.equal(f.data.get('waiting-room-meta-v1')?.retiredRoomId,metadata.roomId);assert.ok(f.alarm>Date.now());}
 finally{release?.();await held;await retired;await f.flush();}assert.equal(f.alarm,null);
});
test('orphan sweep leaves durable retirement recovery until directory deletion is acknowledged',async()=>{
 const f=fixture(),r=new RoomDO(f.state,env(async()=>new Response('{"ok":true}')));r.meta.roomId=metadata.roomId;const result=await r.fetch(new Request('https://room/internal/retireEmpty?roomId='+metadata.roomId));assert.equal((await result.json()).retired,true);assert.equal(f.data.get('waiting-room-meta-v1')?.retiredRoomId,metadata.roomId);assert.ok(f.alarm>Date.now());const cold=new RoomDO(f.state,r.env);await cold._ensureRoomLoaded();assert.equal(cold._retired,true);await cold.alarm();assert.equal(f.data.has('waiting-room-meta-v1'),false);
});
test('client create retries retain one request key after lost response, new create uses new key',async()=>{
 const bodies=[];const c=netContext({fetch:async(url,init)=>{bodies.push(JSON.parse(init.body));if(bodies.length===1)throw Error('response lost');return {ok:true,json:async()=>({roomId:'r28'})};}});const x=new c.window.QA.CFClient();const opts={mode:'stackga',title:'A'};await assert.rejects(x.create('game_room',opts));assert.equal((await x.create('game_room',opts)).id,'r28');await x.create('game_room',opts);assert.ok(bodies[0].createRequestId);assert.equal(bodies[0].createRequestId,bodies[1].createRequestId);assert.notEqual(bodies[1].createRequestId,bodies[2].createRequestId);
});

test('verified endpoint pin is reused on the next page only for the same configured deployment',async()=>{
 const urls=[],storage=new Map();class WS{constructor(url){this.url=url;urls.push(url);queueMicrotask(()=>url.includes('primary')?this.onerror?.():this.onopen?.());}close(){}}
 const c=netContext({WebSocket:WS,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}});const first=new c.window.QA.CFClient();first._candidates.push('wss://fallback.test');await first._openWithProbe('/ws/lobby');const next=new c.window.QA.CFClient();await next._openWithProbe('/ws/room/r');assert.equal(urls.at(-1),'wss://fallback.test/ws/room/r');assert.equal(urls.length,3);c.window.APP_CONFIG.SERVER_ENDPOINT='wss://new.test';const different=new c.window.QA.CFClient();assert.equal(different._candidates[0],'wss://new.test');
});
