import { RoomDO } from '../cf-worker/src/index.js';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ok=(v,m)=>{if(!v)throw new Error(m)};
class FakeSocket{constructor(){this.handlers={message:[]};this.sent=[];this.readyState=1;}addEventListener(t,fn){(this.handlers[t]??=[]).push(fn)}send(raw){this.sent.push(JSON.parse(raw))}close(){}serializeAttachment(){}deserializeAttachment(){return null}async emit(t,d={}){for(const fn of this.handlers.message||[])await fn({data:JSON.stringify({t,d})})}messages(t){return this.sent.filter(x=>x.t===t)}}
function make(mode){const r=new RoomDO({},{});r.meta={roomId:'x',title:'x',mode,maxPlayers:8,phase:'playing',status:'playing',ownerUserId:'A'};r._scheduleLobbyUpdate=()=>{};r._presenceSet=async()=>{};r._presenceClear=async()=>{};r.users.set('A',{nick:'Host',ready:false,seat:0,isHost:true,team:'red'});r.users.set('B',{nick:'Guest',ready:true,seat:1,isHost:false,team:'blue'});const a=new FakeSocket(),b=new FakeSocket();r.sockets.set(a,'A');r.sockets.set(b,'B');r.userSockets.set('A',a);r.userSockets.set('B',b);r._wireSocket(a);r._wireSocket(b);return{r,a,b}}
// Real server input and authoritative movement snapshots, followed by same-room reset.
{
 const {r,a,b}=make('soccer');
 r._initSoccer();const id=r.sc.round.id;r._finishSoccerRound(id);r._startSoccerCountdown(id);r._startSoccerPlay(id);
 const before=r.sc.players.B.x;await b.emit('tg_state',{state:{__soccerPos:{x:99999,y:99999}}});ok(r.sc.players.B.x===before,'legacy position injection accepted');
 await b.emit('sc_pos',{stateSeq:1,goalSerial:0,dx:1,dy:0});for(let i=0;i<20&&!a.messages("sc_players").some(m=>m.d.players.B?.inputAck===1&&m.d.players.B.x>before);i++)await sleep(25);
 const snap=a.messages('sc_players').at(-1)?.d?.players||{};ok(snap.B?.x>before&&snap.B.x<before+100,'server input did not reach other player');
 r._endAndBackToLobby(1);await sleep(8);
 ok(r.meta.phase==='lobby' && [...r.users.values()].every(u=>u.ready===false),'authoritative same-room reset failed');r._resetTransientRoomState();
}
console.log('ROOT_WORKER_FLOW_REGRESSION_OK');
