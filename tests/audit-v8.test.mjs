import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {LobbyDO,RoomDO} from '../cf-worker/src/index.js';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sp=read('games/starpaint/index.html'), tg=read('games/togester/index.html');
function extract(src,start,end){const i=src.indexOf(start),j=src.indexOf(end,i+start.length);assert.ok(i>=0&&j>i);return src.slice(i,j);}
const seq32Newer=(next,prev)=>{const d=((next>>>0)-(prev>>>0))>>>0;return d!==0&&d<0x80000000};
test('Starpaint: delayed movement cannot alter latched aim or restore previous-life coordinates; same action is consumed once',()=>{
 const p={sid:'g',input:{},lastUseSeq:0,lastSwapSeq:0,lastRemoteMoveSeq:0,correctionSeq:3,correctionUntil:0,x:100,y:200,deadUntil:0};let uses=0;
 const c=vm.createContext({game:{round:2,players:{g:p}},bridge:{sid:'h',isHost:true},ensurePlayers(){},seq32Newer,respawn(){throw Error('unexpected respawn')},recordRemoteSnapshot(){},remoteHistory:{},advanceAcceptedHit(){},performance:{now:()=>0},switchItemSlot(){return false},markUrgentStateSync(){},useItemAtInputOrigin(q){uses++;assert.equal(q.input.shotAngleDeg,35);assert.equal(q.input.shotPower,.9)}});
 vm.runInContext(extract(sp,'function applyPlayerSnapshots','function playerRenderX')+'\n'+extract(sp,'function processPlayerActions','const paintBotBrains'),c);
 c.applyPlayerSnapshots({g:{round:2,seq:12,useSeq:2,shotAngleDeg:35,shotPower:.9,correctionAck:3,x:130,y:200,sentAt:100}});
 c.applyPlayerSnapshots({g:{round:2,seq:11,useSeq:2,shotAngleDeg:-90,shotPower:0,correctionAck:2,x:-999,y:-999,sentAt:10}});
 c.processPlayerActions(p);c.processPlayerActions(p);assert.equal(uses,1);assert.equal(p.lastRemoteSentAt,100);
 c.applyPlayerSnapshots({g:{round:2,seq:13,useSeq:2,correctionAck:2,x:-999,y:-999}});assert.equal(p.x,130);
 c.applyPlayerSnapshots({g:{round:2,seq:14,useSeq:2,correctionAck:3,x:140,y:200}});assert.equal(p.x,140);
 c.applyPlayerSnapshots({g:{round:1,seq:99,useSeq:3,correctionAck:3,x:-999,y:-999}});c.processPlayerActions(p);assert.equal(uses,1);assert.equal(p.x,140);
});
test('Togester: unacknowledged item use cannot consume another charge or overwrite drop/pick request',()=>{
 let events=0,pushes=0;const c=vm.createContext({EMBED:true,isGuestMode:false,isHost:false,serverAuthority:false,applyingItemUse:false,itemCompatRequest:{evt:'old'},heldItem:{id:'ice',type:'ice',charges:3},localPlayer:{x:100,y:100,facing:1,isDead:false},performance:{now:()=>1000},lastItemUseAt:0,closestRemote:()=>({sid:'other',x:200,y:100}),ITEM_REACH:{ice:470},ITEM_DEFS:{ice:{color:'blue'}},PUSH_IMPULSE_X:10,PUSH_IMPULSE_Y:-8,PUSH_ANIM_MS:180,bridgeSendPush(){pushes++},itemEvent(){events++},updateItemButton(){},itemSound(){},addItemEffect(){},bridgeSendState(){},nearestPickup(){throw Error('pending action must block pickup')},doPushAction(){}});
 vm.runInContext(extract(tg,'function useHeldItem','function applyItemEvent')+extract(tg,'function handlePrimaryAction','const ITEM_REACH'),c);
 c.useHeldItem();c.dropHeldItem();c.handlePrimaryAction();assert.equal(c.heldItem.charges,3);assert.equal(events,0);assert.equal(pushes,0);
 c.itemCompatRequest=null;c.useHeldItem();assert.equal(c.heldItem.charges,2);assert.equal(events,1);assert.equal(pushes,1);
});
test('Togester: rejected guest pickup restores available item and does not clear another guest request',()=>{
 const item={id:'i',type:'ice',x:50,y:100,landed:true};const c=vm.createContext({currentLevel:2,itemCompatAppliedVersion:0,itemCompatAcks:new Map(),itemCompatLastHostWorld:null,worldItems:[],pendingItemPickupIds:new Set(['i']),consumedItemIds:new Set(),seenItemEvents:new Set(),ITEM_DEFS:{ice:{charges:3}},mySessionId:'g',itemCompatRequest:{evt:'e'},updateItemButton(){}});
 vm.runInContext(extract(tg,'function itemCompatApplyHostState','function itemEvent'),c);
 c.itemCompatApplyHostState({itemCompat:{authority:true,level:2,version:1,world:[item],events:[{evt:'other',from:'other',action:'pick',id:'i',accepted:false}]}});assert.equal(c.pendingItemPickupIds.has('i'),true);assert.equal(c.worldItems.length,0);
 c.itemCompatApplyHostState({itemCompat:{authority:true,level:2,version:2,world:[item],events:[{evt:'e',from:'g',action:'pick',id:'i',accepted:false}]}});assert.equal(c.itemCompatRequest,null);assert.equal(c.pendingItemPickupIds.size,0);assert.equal(c.worldItems.length,1);
});
test('room directory: keep live idle websocket, refuse retire on concurrent join, retire only confirmed empty room',async()=>{
 const state={storage:{get:async()=>({}),put:async()=>{},delete:async()=>{}},getWebSockets:()=>[]};
 const room=new RoomDO(state,{});room.meta.roomId='live';const ws={readyState:1,deserializeAttachment:()=>({uid:'guest'})};room.sockets.set(ws,'guest');
 const health=()=>room.fetch(new Request('https://room/internal/health?roomId=live')).then(r=>r.json());const retire=()=>room.fetch(new Request('https://room/internal/retireEmpty?roomId=live')).then(r=>r.json());
 assert.equal((await health()).players,1);assert.equal((await retire()).retired,false);room.sockets.clear();assert.equal((await health()).empty,true);room.sockets.set(ws,'guest');assert.equal((await retire()).retired,false);room.sockets.clear();assert.equal((await retire()).retired,true);
 const records={live:{roomId:'live',everJoined:true,players:1},race:{roomId:'race',everJoined:true,players:1},empty:{roomId:'empty',everJoined:true,players:1}};
 const env={ROOM:{idFromName:id=>id,get:id=>({fetch:async url=>new Response(JSON.stringify(url.includes('/health')?{empty:id!=='live',players:id==='live'?1:0}:{retired:id==='empty'}))})}};
 const lobby=new LobbyDO(state,env);lobby.rooms=records;lobby._scheduleRoomSweep();await lobby._ghostSweepPromise;assert.deepEqual(Object.keys(lobby.rooms).sort(),['live','race']);
});
test('Togester: blast distance and intervening solid wall checked by real gameplay functions',()=>{
 let walls=[];const c=vm.createContext({solidPlatforms:()=>walls});
 vm.runInContext(extract(tg,'const ITEM_BLAST=','function _itemTone'),c);
 assert.equal(c.blastHits({x:50,y:-20},0,0,80),true);assert.equal(c.blastHits({x:61,y:-20},0,0,80),false);
 walls=[{x:30,y:-40,width:10,height:80}];assert.equal(c.blastHits({x:50,y:-20},0,0,80),false);
});
test('Togester: delayed ACK survives event ring eviction and host promotion advances authority version',()=>{
 const c=vm.createContext({currentLevel:2,itemCompatAppliedVersion:0,itemCompatHostVersion:0,itemCompatHostEvents:[],itemCompatHostEvent:null,itemCompatAcks:new Map(),itemCompatLastHostWorld:null,worldItems:[],pendingItemPickupIds:new Set(['i']),consumedItemIds:new Set(),seenItemEvents:new Set(),ITEM_DEFS:{ice:{charges:3}},mySessionId:'g',itemCompatRequest:{evt:'e',action:'pick',id:'i',level:2},updateItemButton(){},itemCompatProcessRequest(){throw Error('ACKed request must not replay')}});
 vm.runInContext(extract(tg,'function itemCompatApplyHostState','function itemEvent'),c);
 c.itemCompatApplyHostState({itemCompat:{authority:true,level:2,version:31,world:[],events:[],acks:[{evt:'e',from:'g',action:'pick',id:'i',itemType:'ice',charges:3,accepted:true}]}});
 assert.equal(c.itemCompatRequest,null);assert.equal(c.heldItem.id,'i');c.itemCompatTakeAuthority();assert.equal(c.itemCompatHostVersion,32);assert.equal(c.itemCompatSeenRequests.has('e'),true);
});
