import {MathExplorerAuthority} from './authority/mathexplorer.mjs';
import {BackroomsObjectives} from './authority/backrooms-objectives.mjs';
import {createTokki} from './authority/suhaktokki.mjs';
import {MathfrontEngine} from './authority/mathfront.mjs';
import {JellyEngine} from './authority/jellyrun.mjs';
import {createSoccerEngine} from './authority/soccer.mjs';
import {SnakeTailEngine} from './authority/snaketail.mjs';
import {createTogesterPuzzle,TG_LEVEL_COUNT} from './authority/togester.mjs';
import {createMalrangEngine} from './authority/malrang-engine.mjs';
import {AuthoritativeRoom,SERVER_MODES,AUTH_VERSION,nativeMeta} from './authority/room-runtime.mjs';
import {buildBackroomsLayout,backroomsClearLine,MONSTER_ROOM_Y} from './backrooms-layout.mjs';
import {createMalrang,malrangPublic,cleanMalrangInput} from "./malrang.mjs";
import {ForbiddenRound} from './forbidden-round.mjs';
import {DungeonRoomRuntime} from './dungeon/room-runtime.mjs';
/**
 * Cloudflare Workers + Durable Objects backend (Colyseus replacement).
 *
 * Goals:
 * - Minimal server usage (throttled relays, debounced storage writes)
 * - No persistent game/chat records (state lives in memory / WS attachments only)
 * - Room list persists only while rooms exist; removed when empty.
 *
 * Endpoints:
 *   WS  /ws/lobby
 *   WS  /ws/room/:roomId
 *   GET /api/rooms
 *   POST /api/rooms
 */

const TOGESTER_INPUTS=new Set(['tg_sync','tg_over','tg_state','tg_box_impulse','tg_item','tg_push','tg_floor','tg_floor_remove']);
const PROTOCOL_VERSION = "20261216-authority-isolationqa31";
// Game namespaces remain independent when transports and UI are shared.
function gameMessageMatches(mode,type){
  switch(type.slice(0,type.indexOf('_')+1)){
    case 'bs_':return mode==='bloomshot';
    case 'wb_':return mode==='waterblast';
    case 'pb_':return mode==='starpaint';
    case 'ml_':return mode==='malrang';
    case 'st_':return mode==='snaketail';
    case 'sc_':return mode==='soccer';
    case 'tg_':return mode==='togester';
    case 'dw_':return mode==='dungeonwarden';
    case 'da_':return mode==='drawanswer';
    case 'gk_':return mode==='geumchikeo';
    case 'sk_':return mode==='suhaktokki'||(mode==='geumchikeo'&&type==='sk_msg');
    case 'br_':return mode==='backrooms3d';
    case 'mx_':return mode==='mathexplorer'||mode==='math-explorer';
    case 'mf_':return mode==='mathfront';
    case 'jr_':return mode==='jellyrun';
    case 'sg_':case 'stack_':return mode==='stackga';
    case 'duel_':return mode==='stackga'||mode==='suika';
    default:return true;
  }
}
const ROOM_MODES = new Set(['bloomshot','waterblast','malrang','snaketail','soccer','starpaint','togester','dungeonwarden','drawanswer','geumchikeo','stackga','suika','backrooms3d','suhaktokki','mathexplorer','math-explorer','mathfront','jellyrun']);

function corsHeaders(){
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "content-type"
  };
}

function json(data, init={}){
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "content-type":"application/json; charset=utf-8", ...corsHeaders(), ...(init.headers||{}) }
  });
}

function randRoomId(){
  return Math.random().toString(36).slice(2, 10);
}

function safeNick(x){
  return String(x ?? "Player").replace(/[\r\n\t]/g, " ").slice(0, 24) || "Player";
}

function safeId(x){
  const s = String(x ?? "").trim();
  if(!s) return "";
  // keep URL/WS safe
  return s.replace(/[^\w\-:.@]/g, "").slice(0, 64);
}

function now(){ return Date.now(); }
function clampNumber(value,min,max){ const n=Number(value)||0; return Math.max(min,Math.min(max,n)); }

function buildBackroomsStartPayload(rosterInput, seedInput, startedAtInput){
  const roster = (Array.isArray(rosterInput) ? rosterInput : []).slice()
    .sort((a,b)=> Number(a?.seat ?? 99)-Number(b?.seat ?? 99) || String(a?.sid||'').localeCompare(String(b?.sid||'')));
  const seed = Number(seedInput) >>> 0;
  const startedAt = Number(startedAtInput) || now();
  const monsterSid = roster.length >= 2 ? String(roster[seed % roster.length]?.sid || '') : null;
  const monsterSeat = monsterSid ? Number(roster.find(r=>String(r?.sid||'')===monsterSid)?.seat ?? -1) : -1;
  const roles = {};
  const rabbitSlots = [
    {x:-5.4,z:7.6},{x:-3.6,z:6.95},{x:-1.8,z:6.35},{x:0,z:6.15},
    {x:1.8,z:6.35},{x:3.6,z:6.95},{x:5.4,z:7.6}
  ];
  roster.filter(r=>String(r?.sid||'')!==String(monsterSid||'')).forEach((r,idx)=>{
    const slot=rabbitSlots[Math.min(idx,rabbitSlots.length-1)];
    roles[String(r.sid)]={role:'rabbit',seat:Number(r.seat??-1),spawn:{x:slot.x,y:0.05,z:slot.z,yaw:Math.PI}};
  });
  if(monsterSid){
    roles[monsterSid]={role:'monster',seat:monsterSeat,spawn:{x:0,y:0.05,z:(MONSTER_ROOM_Y+4.5-57.5)*3.2-1.6,yaw:0}};
  }
  return {
    mode:'backrooms3d',layoutVersion:3,seed,startedAt,releaseAt:startedAt+10000,
    startId:`br-${startedAt}-${seed}`,playerCount:roster.length,roster,
    monsterSid,monsterSeat,roles,spawnLockMs:10000,ignoreCaughtMs:10000
  };
}

function wsSetAttachment(ws, obj){
  try{ if (ws && typeof ws.serializeAttachment === "function") ws.serializeAttachment(obj); }catch(_){}
}
function wsGetAttachment(ws){
  try{ if (ws && typeof ws.deserializeAttachment === "function") return ws.deserializeAttachment() || null; }catch(_){}
  return null;
}

// Only control-plane snapshots are replaceable. Never deduplicate gameplay events.
function sendControlSnapshot(cache,ws,type,encoded,skipSame=false){
  if(!hasOpenTransport(ws))return false;
  let sent=cache.get(ws);
  if(skipSame&&sent?.get(type)===encoded)return true;
  try{ws.send(encoded);}catch(_){return false;}
  if(!sent){sent=new Map();cache.set(ws,sent);}
  sent.set(type,encoded);return true;
}
function hasOpenTransport(ws){return !!ws&&(ws.readyState===undefined||ws.readyState===1);}
async function boundedControlRequest(work,timeoutMs=3000){
  const controller=new AbortController();let timer;
  try{return await Promise.race([Promise.resolve().then(()=>work(controller.signal)),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('Control request timeout'));},timeoutMs);})]);}
  finally{clearTimeout(timer);}
}

export default {
  async fetch(request, env){
    if (request.method === "OPTIONS"){
      return new Response(null, { status:204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/version" && request.method === "GET") {
      return json({ ok:true, protocolVersion:PROTOCOL_VERSION, dungeonRelease:'20261008-rpg-v1',mathfrontRelease:'20261216-mf-authority1',mathfrontStartSync:true,malrangRelease:'20261130-2' });
    }

    const upgrade = request.headers.get("Upgrade") || "";
    if (upgrade.toLowerCase() === "websocket"){
      if (path === "/ws/lobby"){
        const id = env.LOBBY.idFromName("lobby");
        return env.LOBBY.get(id).fetch(request);
      }
      const m = path.match(/^\/ws\/room\/([^/]+)$/);
      if (m){
        const roomId = decodeURIComponent(m[1]);
        const id = env.ROOM.idFromName(roomId);
        return env.ROOM.get(id).fetch(request);
      }
      return new Response("Not found", { status:404 });
    }

    if (path === "/api/rooms" && request.method === "GET"){
      const lobby = env.LOBBY.get(env.LOBBY.idFromName("lobby"));
      return lobby.fetch(new Request(url.origin + "/internal/listRooms", { method:"GET" }));
    }
    if (path === "/api/rooms" && request.method === "POST"){
      const lobby = env.LOBBY.get(env.LOBBY.idFromName("lobby"));
      const body = await request.text();
      return lobby.fetch(new Request(url.origin + "/internal/createRoom", {
        method:"POST",
        headers:{ "content-type":"application/json" },
        body
      }));
    }

    return new Response("OK", { status:200, headers: corsHeaders() });
  }
};

// -------------------- Lobby Durable Object --------------------

export class LobbyDO{
  constructor(state, env){
    this.state = state;
    this.env = env;

    this.sockets = new Map();      // ws -> uid
    this.userSockets = new Map();  // uid -> ws
    this.nicks = new Map();        // uid -> nick

    // Global presence across lobby + rooms.
    // uid -> { nick, roomId, lastSeen }
    // - roomId: "" means in lobby (or not in any room)
    // - Users inside a room are registered by RoomDO via /internal/presenceSet
    this.presence = new Map();

    this.rooms = null;            // room map persisted while rooms exist
    this._saveTimer = null;
    this._wired = new WeakSet();  // sockets already wired (rehydration)
    this._lastGhostSweepAt = 0;
    this._ghostSweepPromise = null;
    this._hibernatingSockets=typeof state.acceptWebSocket==="function";
    this._presenceLoaded=false;
    this._socketMapsLoaded=false;
    this._sweepLoaded=false;
    this._pendingExpiryAt=null;this._pendingExpiryLoaded=false;
    this._controlSnapshots=new WeakMap();this._helloTimers=new Map();this._closedLobbySockets=new WeakSet();
  }

  async _loadRooms(){
    if(this.rooms)return;
    if(!this._roomsLoading)this._roomsLoading=this.state.storage.get('active-room-directory').then(saved=>{this.rooms=saved&&typeof saved==='object'?saved:{};}).catch(err=>{this._roomsLoading=null;throw err;});
    await this._roomsLoading;
  }
  async _loadPresence(){
    if(this._presenceLoaded)return;
    if(!this._presenceLoading)this._presenceLoading=(async()=>{const saved=await this.state.storage.get('active-room-presence-v2');for(const p of Array.isArray(saved)?saved:[]){if(p?.uid&&p.roomId&&this.rooms?.[p.roomId])this.presence.set(p.uid,{nick:p.nick,roomId:p.roomId,lastSeen:p.lastSeen||now()});}this._presenceLoaded=true;})();
    try{await this._presenceLoading;}catch(err){this._presenceLoading=null;throw err;}
  }
  async _saveRoomPresence(){
    const rows=[...this.presence].filter(([,p])=>p.roomId).map(([uid,p])=>({uid,nick:p.nick,roomId:p.roomId,lastSeen:p.lastSeen}));
    const revision=this._presenceSaveRevision=(this._presenceSaveRevision||0)+1;
    try{
      if(rows.length)await this.state.storage.put('active-room-presence-v2',rows);else await this.state.storage.delete('active-room-presence-v2');
      if(revision===this._presenceSaveRevision)this._presenceSaveFailed=false;
    }catch(error){if(revision===this._presenceSaveRevision)this._presenceSaveFailed=true;throw error;}
  }
  async _ensureLobbyLoaded(){
    await this._loadRooms();await this._loadPresence();
    if(!this._socketMapsLoaded){this._rehydrateSockets();this._socketMapsLoaded=true;}
    // On storage failure, persist the current state before serving a duplicate
    // request that would otherwise be incorrectly acknowledged as unchanged.
    if(this._roomsSaveFailed){await this._scheduleSaveRooms();await this._schedulePendingExpiry();this._broadcast('rooms',{list:this._roomsList()});}
    if(this._presenceSaveFailed){await this._saveRoomPresence();this._broadcastPresence();}
    if(this._expiryScheduleFailed){await this._schedulePendingExpiry();this._broadcast('rooms',{list:this._roomsList()});}
  }
  async _scheduleSaveRooms(){
    const revision=this._roomSaveRevision=(this._roomSaveRevision||0)+1;
    try{
      if(Object.keys(this.rooms||{}).length)await this.state.storage.put('active-room-directory',this.rooms);
      else await this.state.storage.delete('active-room-directory');
      if(revision===this._roomSaveRevision)this._roomsSaveFailed=false;
    }catch(error){if(revision===this._roomSaveRevision)this._roomsSaveFailed=true;throw error;}
  }

  _broadcast(t, d){
    if(!this.userSockets.size)return;
    const msg = JSON.stringify({ t, d });
    for (const ws of this.userSockets.values()){
      if(t==='rooms'||t==='presence')sendControlSnapshot(this._controlSnapshots,ws,t,msg,true);
      else if(hasOpenTransport(ws))try{ws.send(msg);}catch(_){}
    }
  }

  _presencePayload(){
    const users = [];
    for (const [uid, p] of this.presence.entries()){
      if (!p || !p.nick) continue;
      users.push({ userId: uid, nick: p.nick, roomId: p.roomId || "" });
    }
    users.sort((a,b)=> (a.nick||"").localeCompare(b.nick||"", "ko"));
    return { online: users.length, users };
  }

  _broadcastPresence(){
    if(this.userSockets.size)this._broadcast("presence", this._presencePayload());
  }
  _send(ws, t, d){
    const msg=JSON.stringify({t,d});
    if(t==='rooms'||t==='presence')return sendControlSnapshot(this._controlSnapshots,ws,t,msg);
    if(!hasOpenTransport(ws))return false;
    try{ws.send(msg);return true;}catch(_){return false;}
  }
  _trackLobbyHello(ws,deadline=now()+12000){
    if(this._helloTimers.has(ws))return;
    const timer=setTimeout(()=>{this._helloTimers.delete(ws);if(this.sockets.has(ws)&&!this.sockets.get(ws)){this.sockets.delete(ws);try{ws.close(1008,'hello-timeout');}catch(_){}}},Math.max(1,deadline-now()));
    this._helloTimers.set(ws,timer);
  }
  _clearLobbyHello(ws){clearTimeout(this._helloTimers.get(ws));this._helloTimers.delete(ws);}

  async _schedulePendingExpiry(){
    const storage=this.state.storage;
    if(typeof storage.setAlarm!=='function')return;
    let deadline=Infinity;
    for(const r of Object.values(this.rooms||{}))if(!r.everJoined&&!Number(r.players))deadline=Math.min(deadline,Number(r.createdAt||r.updatedAt||now())+60000);
    const next=Number.isFinite(deadline)?Math.max(now()+1,deadline):null;
    if(!this._pendingExpiryLoaded){try{this._pendingExpiryAt=typeof storage.getAlarm==='function'?await storage.getAlarm():null;this._pendingExpiryLoaded=true;}catch(error){this._expiryScheduleFailed=true;throw error;}}
    if(next===this._pendingExpiryAt&&!this._expiryScheduleFailed)return;
    const repair=this._expiryScheduleFailed;this._expiryScheduleFailed=true;
    if(next===null){if(this._pendingExpiryAt!==null||repair)await storage.deleteAlarm();}
    else await storage.setAlarm(next);
    this._pendingExpiryAt=next;this._expiryScheduleFailed=false;
  }
  async alarm(){
    this._pendingExpiryAt=null;this._pendingExpiryLoaded=true;
    await this._ensureLobbyLoaded();
    await this._pruneExpiredPendingRooms(false);
  }
  async _pruneExpiredPendingRooms(sweep=true){
    // Room directory is event-driven. RoomDO sends roomUpdate on actual lifecycle
    // changes (join/leave/start/return), and sends deleted when the last user leaves.
    // Expire unclaimed creations even if nobody opens the lobby again.
    const stamp = now();
    let changed = false;
    for (const [roomId, room] of Object.entries(this.rooms || {})){
      const neverEntered = !room?.everJoined && Math.max(0, Number(room?.players)||0) === 0;
      const createdAt = Number(room?.createdAt || room?.updatedAt || stamp);
      if (neverEntered && stamp - createdAt >= 60000){
        delete this.rooms[roomId];
        changed = true;
      }
    }
    if(sweep&&Object.values(this.rooms||{}).some(r=>r.everJoined||Number(r.players)>0)){await this._loadSweepState();this._scheduleRoomSweep();}
    if (changed){
      await this._scheduleSaveRooms();
      this._broadcast('rooms', { list:this._roomsList() });
    }
    await this._schedulePendingExpiry();
  }

  async _loadSweepState(){
    if(this._sweepLoaded)return;
    if(!this._sweepLoading)this._sweepLoading=(async()=>{const saved=await this.state.storage.get('active-room-sweep-v1');this._lastGhostSweepAt=Number(saved?.at)||0;this._ghostSweepCursor=Number(saved?.cursor)||0;this._sweepLoaded=true;})();
    try{await this._sweepLoading;}catch(_){this._sweepLoading=null;}
  }
  _scheduleRoomSweep(){
    const stamp=now();if(this._ghostSweepPromise||this._lastGhostSweepAt&&stamp-this._lastGhostSweepAt<60000)return;
    const all=Object.entries(this.rooms||{}).filter(([,r])=>r.everJoined||Number(r.players)>0);
    if(!all.length)return;
    this._lastGhostSweepAt=stamp;
    // Bound work per sweep even when many rooms are listed. Rotate fairly.
    const cursor=(this._ghostSweepCursor||0)%Math.max(1,all.length),candidates=[];
    for(let i=0;i<Math.min(4,all.length);i++)candidates.push(all[(cursor+i)%all.length]);
    this._ghostSweepCursor=cursor+candidates.length;
    const task=(async()=>{
      // Preserve the global cooldown across hibernation; no periodic alarm.
      try{await this.state.storage.put('active-room-sweep-v1',{at:stamp,cursor:this._ghostSweepCursor});}catch(_){}
      let changed=false;
      for(let index=0;index<candidates.length;index+=4){
        await Promise.all(candidates.slice(index,index+4).map(async([id,record])=>{
          let timer;
          try{
            const stub=this.env.ROOM.get(this.env.ROOM.idFromName(id));
            if(this.rooms[id]!==record)return;
            const retired=await Promise.race([stub.fetch('https://room/internal/retireEmpty?roomId='+encodeURIComponent(id)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Room retirement timeout')),1500);})]);
            if(!retired.ok)return;const result=await retired.json();
            if(!result.retired||this.rooms[id]!==record)return;
            delete this.rooms[id];this._roomsSaveFailed=true;for(const [uid,p]of this.presence)if(p.roomId===id){if(this.userSockets.has(uid))this.presence.set(uid,{nick:this.nicks.get(uid)||p.nick,roomId:"",lastSeen:now()});else this.presence.delete(uid);this._presenceSaveFailed=true;}changed=true;
          }catch(_){ /* A failed health check is not evidence of an empty room. */ }
          finally{clearTimeout(timer);}
        }));
      }
      if(changed){await this._scheduleSaveRooms();if(this._presenceSaveFailed)await this._saveRoomPresence();this._broadcast('rooms',{list:this._roomsList()});this._broadcastPresence();}
    })();
    this._ghostSweepPromise=task;this.state.waitUntil?.(task);
    task.then(()=>{this._ghostSweepPromise=null;},()=>{this._ghostSweepPromise=null;});
  }

  _applyDirectoryUpdate(roomId,patch){
    const prev=this.rooms[roomId];if(!prev||!patch)return false;
    // Only legacy records may normalize their mode. Native room identity is immutable.
    const fields=prev.nativeMode===true&&prev.mode!=='math-explorer'?['players','status']:['title','mode','maxPlayers','players','status','nativeMode'];
    if(fields.every(k=>patch[k]==null||patch[k]===prev[k]))return false;
    const next={...prev};for(const k of fields)if(patch[k]!=null)next[k]=patch[k];
    next.createdAt=prev.createdAt??prev.updatedAt??now();next.updatedAt=now();
    next.everJoined=!!prev.everJoined||Number(next.players)>0;
    this.rooms[roomId]=next;return true;
  }

  _roomsList(){
    const list = Object.values(this.rooms || {}).sort((a,b)=> (b.updatedAt||0) - (a.updatedAt||0));
    return list.map(r=>({
      roomId: r.roomId,
      title: r.title,
      mode: r.mode,
      ...(r.nativeMode===true?{nativeMode:true}:{}),
      randomGame:!!r.randomGame,
      maxPlayers: r.maxPlayers,
      players: r.players || 0,
      status: r.status || "waiting",
      updatedAt: r.updatedAt || 0
    }));
  }

  _wireSocket(ws){
    if(this._hibernatingSockets||this._wired.has(ws))return;
    this._wired.add(ws);
    ws.addEventListener('message',ev=>this._onLobbyMessage(ws,ev.data));
    ws.addEventListener('close',()=>this._onLobbyClose(ws));
  }
  async webSocketMessage(ws,message){await this._ensureLobbyLoaded();return this._onLobbyMessage(ws,message);}
  async webSocketClose(ws,code,reason){await this._ensureLobbyLoaded();this._onLobbyClose(ws);try{ws.close(code===1006?1011:code,reason);}catch(_){} }
  async webSocketError(ws){await this._ensureLobbyLoaded();this._onLobbyClose(ws);try{ws.close(1011,'socket-error');}catch(_){} }
  async _onLobbyMessage(ws,message){
      if(typeof message!=="string"||message.length>16384)return;
      let msg;
      try{ msg = JSON.parse(message); }catch(_){ return; }
      if(!msg||typeof msg!=="object"||typeof msg.t!=="string")return;
      const t = msg.t;
      const d = msg.d || {};
      const uid = this.sockets.get(ws) || "";
      if(!this.sockets.has(ws)||(uid&&this.userSockets.get(uid)!==ws))return;

      if (t === "hello"){
        if(uid)return; // One identity per physical connection.
        // Client provides stable uid (from sheet login) + nick; if missing, generate a temporary one.
        const wantUid = safeId(d.user_id || d.uid) || crypto.randomUUID();
        const nick = safeNick(d.nick);

        // Enforce one connection per uid in lobby.
        const prev = this.userSockets.get(wantUid);
        const announce = !d.returningLobby && !prev && !this.presence.has(wantUid) && !uid;
        if (prev && prev !== ws){
          this.sockets.delete(prev);
          try{ prev.close(1000, "replaced"); }catch(_){}
        }

        this._clearLobbyHello(ws);
        this.sockets.set(ws, wantUid);
        this.userSockets.set(wantUid, ws);
        this.nicks.set(wantUid, nick);
        wsSetAttachment(ws, { uid: wantUid, nick });

        // Register as online in lobby (roomId=""). RoomDO can override roomId later.
        this.presence.set(wantUid, { nick, roomId:this.presence.get(wantUid)?.roomId || "", lastSeen: now() });

        // Maintenance errors must not strand an already registered socket without hello_ok.
        try{await this._pruneExpiredPendingRooms();}catch(error){console.warn('lobby maintenance',error);}
        if(this.userSockets.get(wantUid)!==ws||!hasOpenTransport(ws))return;
        this._send(ws, "hello_ok", { userId: wantUid, nick, protocolVersion:PROTOCOL_VERSION, nativeStateRelay:true });
        this._send(ws, "rooms", { list: this._roomsList() });
        if (announce) this._broadcast("system", { text: `${nick} 접속`, ts: now() });
        this._broadcastPresence();
        return;
      }

      // Require hello first
      if (!uid) return;

      if (t === "list_rooms"){
        await this._pruneExpiredPendingRooms();
        this._send(ws, "rooms", { list: this._roomsList() });
        return;
      }

      if (t === "presence"){
        this._send(ws, "presence", this._presencePayload());
        return;
      }

      if (t === "lobby_chat"){
        const nick = this.nicks.get(uid);
        if (!nick) return;
        this._broadcast("lobby_chat", { nick, text: String(d.text||"").slice(0,300), ts: now() });
        return;
      }

      if (t === "create_room"){
        const res = await this.fetch(new Request("https://lobby/internal/createRoom", {
          method:"POST",
          headers:{ "content-type":"application/json" },
          body: JSON.stringify({...d,creatorUserId:this.sockets.get(ws)||""})
        }));
        const out = await res.json();
        this._send(ws, "room_created", { roomId: out.roomId });
        return;
      }
  }
  _onLobbyClose(ws){
      if(this._closedLobbySockets.has(ws))return;this._closedLobbySockets.add(ws);
      this._clearLobbyHello(ws);
      const uid = this.sockets.get(ws)||safeId(wsGetAttachment(ws)?.uid);
      this.sockets.delete(ws);
      if (uid && (!this.userSockets.has(uid)||this.userSockets.get(uid)===ws)){
        this.userSockets.delete(uid);
        this.nicks.delete(uid);
        // Remove from presence only if not known to be inside a room.
        // (RoomDO will set roomId when the user joins a room.)
        const p = this.presence.get(uid);
        if (p && !p.roomId){
          this.presence.delete(uid);
        } else if (p){
          p.lastSeen = now();
          this.presence.set(uid, p);
        }
        this._broadcastPresence();

      }
  }

  _rehydrateSockets(){
    // After hibernation, we must re-wire event listeners and rebuild maps.
    try{
      const sockets = this.state.getWebSockets();
      for (const ws of sockets){
        if(ws.readyState!==1||this.sockets.has(ws))continue;
        const att = wsGetAttachment(ws) || {};
        const uid = safeId(att.uid);
        const nick = safeNick(att.nick || "");
        if (uid){
          this.sockets.set(ws, uid);
          this.userSockets.set(uid, ws);
          this.nicks.set(uid, nick);
          if(!this.presence.has(uid))this.presence.set(uid,{nick,roomId:"",lastSeen:now()});
        } else {
          this.sockets.set(ws, "");
          this._trackLobbyHello(ws,Number(att.helloDeadline)||now()+12000);
        }
        this._wireSocket(ws);
      }
    }catch(_){}
  }

  async fetch(request){
    await this._ensureLobbyLoaded();

    const url = new URL(request.url);
    const path = url.pathname;

    // internal HTTP
    if (path === "/internal/listRooms"){
      await this._pruneExpiredPendingRooms();
      return json({ list: this._roomsList() },{headers:{"cache-control":"no-store"}});
    }

    if (path === "/internal/createRoom" && request.method === "POST"){
      let opts = {};
      try{ opts = await request.json(); }catch(_){return json({ok:false,reason:'invalid-room-options'},{status:400});}
      if(!opts||typeof opts!=='object'||Array.isArray(opts))return json({ok:false,reason:'invalid-room-options'},{status:400});
      const rawMode=String(opts.mode||'stackga'),requestedMode=rawMode==='math-explorer'?'mathexplorer':rawMode;
      if(!ROOM_MODES.has(requestedMode))return json({ok:false,reason:'invalid-game-mode'},{status:400});
      const creatorUserId=safeId(opts.creatorUserId),createRequestId=safeId(opts.createRequestId);
      if(creatorUserId&&createRequestId){
        const prior=Object.values(this.rooms).find(r=>r.creatorUserId===creatorUserId&&r.createRequestId===createRequestId);
        if(prior){if(nativeMeta(prior).mode!==requestedMode)return json({ok:false,reason:'create-mode-conflict'},{status:409});await this._schedulePendingExpiry();return json({roomId:prior.roomId});}
      }
      let roomId=randRoomId();while(Object.hasOwn(this.rooms,roomId))roomId=randRoomId();
      const title = String(opts.title || "방").slice(0, 30);
      const mode = requestedMode;
      // Allow larger rooms for some coop modes (e.g., snaketail). UI still limits per-game.
      const minPlayers = (["mathexplorer","math-explorer"].includes(mode)) ? 1 : 2;
      let maxPlayers = Math.max(minPlayers, Math.min(8, Math.floor(Number(opts.maxClients || opts.maxPlayers || 4) || 4)));
      // 수학축구는 짝수 인원(2/4/6/8)만 가능 — 방 생성 시점부터 강제
      if(mode==="malrang")maxPlayers=Math.floor(Math.min(5,maxPlayers));
      if(["waterblast","togester","drawanswer","geumchikeo","mathexplorer","math-explorer"].includes(mode))maxPlayers=Math.min(4,maxPlayers);
      if (["soccer","mathfront"].includes(mode) && maxPlayers % 2 !== 0){
        maxPlayers = Math.max(2, maxPlayers - 1);
      }
      const createdAt = now();
      this.rooms[roomId] = {
        roomId, title, mode, nativeMode:true,
        randomGame:!!opts.randomGame,
        maxPlayers,
        players: 0,
        status: "waiting",
        createdAt,
        updatedAt: createdAt,
        creatorUserId,
        ...(creatorUserId&&createRequestId?{createRequestId}:{}),
        everJoined: false
      };
      await this._scheduleSaveRooms();
      await this._schedulePendingExpiry();
      this._broadcast("rooms", { list: this._roomsList() });
      return json({ roomId });
    }

    if (path === "/internal/roomMeta"){
      const roomId = url.searchParams.get("roomId") || "";
      const meta = this.rooms && Object.hasOwn(this.rooms,roomId) ? this.rooms[roomId] : null;
      return json({ meta });
    }

    if (path === "/internal/roomUpdate" && request.method === "POST"){
      let u = {};
      try{ u = await request.json(); }catch(_){}
      const roomId = String(u.roomId || "");
      if (!roomId) return json({ ok:false }, { status:400 });

      const pending=!!this.rooms[roomId]&&!this.rooms[roomId].everJoined;
      if (u.deleted){
        if(!this.rooms[roomId]&&![...this.presence.values()].some(p=>p.roomId===roomId))return json({ok:true,unchanged:true});
        delete this.rooms[roomId];this._roomsSaveFailed=true;
        let changed=false;for(const [uid,p] of this.presence){if(p.roomId!==roomId)continue;if(this.userSockets.has(uid))this.presence.set(uid,{nick:this.nicks.get(uid)||p.nick,roomId:"",lastSeen:now()});else this.presence.delete(uid);changed=true;}if(changed){await this._saveRoomPresence();this._broadcastPresence();}
      } else {
        if(!this.rooms[roomId])return json({ok:false,reason:'room-removed'});
        if(!this._applyDirectoryUpdate(roomId,u))return json({ok:true,unchanged:true});
      }
      await this._scheduleSaveRooms();
      if(pending)await this._schedulePendingExpiry();
      this._broadcast('rooms',{list:this._roomsList()});
      return json({ ok:true });
    }

    // ---- global presence updates (called by RoomDO) ----
    if (path === "/internal/presenceSet" && request.method === "POST"){
      let body = {};
      try{ body = await request.json(); }catch(_){ }
      const uid = safeId(body.uid);
      if (!uid) return json({ ok:false }, { status:400 });
      const nick = safeNick(body.nick || "Player");
      const roomId = safeId(body.roomId || "");
      if(roomId&&!this.rooms[roomId])return json({ok:false,reason:"room-removed"});
      const record=this.rooms[roomId],pending=!!record&&!record.everJoined;
      const directoryChanged=this._applyDirectoryUpdate(roomId,body.directory);
      if(pending&&this.rooms[roomId])this.rooms[roomId].everJoined=true;
      const prev=this.presence.get(uid),changed=prev?.roomId!==roomId||prev?.nick!==nick;
      if(changed){this.presence.set(uid,{nick,roomId,lastSeen:now()});this._presenceSaveFailed=true;}
      if(directoryChanged||pending){await this._scheduleSaveRooms();if(pending)await this._schedulePendingExpiry();this._broadcast('rooms',{list:this._roomsList()});}
      if(changed){await this._saveRoomPresence();this._broadcastPresence();}
      return json({ok:true,...(!changed&&!directoryChanged&&!pending?{unchanged:true}:{})});
    }

    if (path === "/internal/presenceClear" && request.method === "POST"){
      let body = {};
      try{ body = await request.json(); }catch(_){ }
      const uid = safeId(body.uid);
      if (!uid) return json({ ok:false }, { status:400 });
      const roomId = safeId(body.roomId || "");
      const cur=this.presence.get(uid),changed=!!cur&&(!roomId||cur.roomId===roomId);
      const directoryChanged=this._applyDirectoryUpdate(roomId,body.directory);
      if(changed){if(this.userSockets.has(uid))this.presence.set(uid,{nick:this.nicks.get(uid)||cur.nick,roomId:"",lastSeen:now()});else this.presence.delete(uid);if(cur.roomId)this._presenceSaveFailed=true;}
      if(directoryChanged){await this._scheduleSaveRooms();this._broadcast('rooms',{list:this._roomsList()});}
      if(changed){if(cur.roomId)await this._saveRoomPresence();this._broadcastPresence();}
      return json({ ok:true });
    }

    // websocket lobby
    const upgrade = request.headers.get("Upgrade") || "";
    if (upgrade.toLowerCase() === "websocket" && path === "/ws/lobby"){
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      if(this._hibernatingSockets)this.state.acceptWebSocket(server);else server.accept();

      // Not yet known uid until hello
      this.sockets.set(server, "");
      const helloDeadline=now()+12000;
      wsSetAttachment(server, { uid:"", nick:"",helloDeadline });
      this._wireSocket(server);this._trackLobbyHello(server,helloDeadline);

      return new Response(null, { status:101, webSocket: client });
    }

    return new Response("Not found", { status:404 });
  }
}

// -------------------- Room Durable Object --------------------

function isDuelMode(mode){
  // Co-op/real-time shared iframe modes (not tournament/duel)
  const m = String(mode || "");
  return !(SERVER_MODES.has(m) || m === "malrang" || m === "togester" || m === "snaketail" || m === "suhaktokki" || m === "drawanswer" || m === "mathexplorer" || m === "math-explorer" || m === "backrooms3d" || m === "mathfront" || m === "jellyrun" || m === "soccer" || m === "geumchikeo" || m === "dungeonwarden");
}

function roundLabelFor(nPlayers, roundIdx, matchIdx){
  if (nPlayers === 2) return "결승";
  if (nPlayers === 3){
    return (roundIdx === 0) ? "준결승" : "결승";
  }
  if (nPlayers === 4){
    if (roundIdx === 0) return matchIdx === 0 ? "준결승 1" : "준결승 2";
    return "결승";
  }
  return "";
}

function buildRounds(players){
  const p = players.slice();
  if (p.length === 2) return [ [ [p[0], p[1]] ] ];
  if (p.length === 3) return [ [ [p[0], p[1]] ], [ [null, p[2]] ] ];
  if (p.length >= 4) return [ [ [p[0], p[3]], [p[1], p[2]] ], [ [null, null] ] ];
  return [];
}

// -------------------- DrawAnswer (그림맞추기) helpers --------------------
// Korean-only word list (Hangul only) - 캐치마인드 스타일 초등학생용
const DA_WORDS = [
  // 과일/채소
  "사과","바나나","딸기","포도","수박","귤","복숭아","참외","파인애플","감자",
  "고구마","당근","오이","토마토","양파","마늘","버섯","브로콜리","상추","배추",
  "레몬","체리","망고","블루베리","콩","옥수수","호박","가지","무","배",
  // 음식/간식
  "김치","비빔밥","라면","떡볶이","순대","김밥","만두","삼겹살","불고기","치킨",
  "피자","햄버거","초밥","우동","카레","빵","케이크","아이스크림","초콜릿","쿠키",
  "탕수육","짜장면","짬뽕","삼계탕","갈비","족발","핫도그","도넛","솜사탕","붕어빵",
  "호떡","식빵","계란후라이","찐빵","군고구마","사탕","젤리","팝콘","빙수","떡",
  "새우깡","뻥튀기","삼각김밥","샌드위치","볶음밥","오믈렛","스파게티","팬케이크","라볶이","어묵",
  // 학용품/교실
  "연필","지우개","가방","책상","의자","칠판","필통","공책","풀","가위",
  "크레파스","색연필","자","교과서","도시락","체육복","실내화","책","알림장","선생님",
  // 교통/이동
  "버스","지하철","자동차","자전거","오토바이","비행기","기차","택시","킥보드","신호등",
  "횡단보도","헬리콥터","로켓","잠수함","열기구","트럭","소방차","경찰차","구급차",
  // 집/가전
  "냉장고","세탁기","텔레비전","리모컨","휴대폰","컴퓨터","시계","소파","침대","이불",
  "에어컨","선풍기","전기밥솥","전자레인지","청소기","다리미","믹서기","냄비","프라이팬","주전자",
  // 의류/잡화
  "모자","신발","양말","바지","셔츠","치마","코트","우산","안경","장갑",
  "넥타이","목걸이","반지","지갑","슬리퍼","부츠","운동화","스카프","귀걸이","벨트",
  // 동물
  "강아지","고양이","토끼","호랑이","사자","곰","여우","코끼리","기린","원숭이",
  "펭귄","돌고래","상어","고래","거북이","악어","독수리","공룡","앵무새","해파리",
  "햄스터","고슴도치","캥거루","코알라","판다","치타","늑대","하마","코뿔소","오리",
  "문어","오징어","게","새우","부엉이","까마귀","참새","홍학","타조","두더지",
  // 곤충/소동물
  "개미","나비","무당벌레","잠자리","메뚜기","귀뚜라미","지렁이","달팽이","개구리","두꺼비",
  "모기","파리","벌","매미","사마귀","딱정벌레","하루살이","거미","지네","전갈",
  // 스포츠/놀이
  "축구","농구","야구","테니스","수영","달리기","스키","스케이트","배드민턴","볼링",
  "탁구","골프","양궁","태권도","유도","체조","줄넘기","훌라후프","제기차기","딱지치기",
  "팽이","구슬치기","숨바꼭질","술래잡기","무궁화꽃","오목","장기","바둑","다트","윷놀이",
  // 음악/예술
  "피아노","기타","드럼","바이올린","트럼펫","플루트","하모니카","탬버린","색소폰","첼로",
  "그림","만화","마이크","스피커","카메라","피리","장구","꽹과리","거문고","가야금",
  // 날씨/자연
  "눈사람","눈송이","비","번개","구름","무지개","태양","달","별","바다",
  "산","강","숲","나무","꽃","장미","해바라기","튤립","선인장","대나무",
  "화산","폭풍","태풍","빙하","사막","정글","폭포","호수","섬","동굴",
  // 우주/판타지
  "로봇","우주선","행성","우주","외계인","마법사","용","왕관","성","검",
  "요정","귀신","해적","닌자","왕","공주","기사","마녀","드래곤","보물",
  // 생활/이벤트
  "풍선","선물","촛불","크리스마스","산타클로스","루돌프","트리","폭죽","사진","거울",
  "열쇠","지도","나침반","모래시계","동전","약","주사","체온계","돋보기","치약",
  // 직업
  "경찰","소방관","의사","간호사","요리사","가수","배우","화가","과학자","농부",
  "어부","군인","마술사","광대","탐정","우주비행사","운동선수","기자","판사","목수",
];

function daNormalizeAnswer(s){
  // keep Hangul only + remove spaces/punctuation
  return String(s||"").trim().replace(/\s+/g,"").replace(/[^가-힣]/g,"");
}

// A normal 120-second round can emit thousands of 50ms batches. Retain the
// entire ordinary drawing, merge adjacent equal styles, and cap hostile input
// by actual geometry as well as operation count (not number of network frames).
const DA_HISTORY_MAX_SEGMENTS=54000, DA_HISTORY_MAX_OPS=4000;
function daAppendStroke(da,segs,c,w){
  let count=da.segmentCount??da.ops.reduce((n,op)=>n+(op.segs?.length||0),0);
  const last=da.ops.at(-1);
  if(last?.t==='draw'&&last.c===c&&last.w===w&&last.segs.length+segs.length<=120)last.segs.push(...segs);
  else da.ops.push({t:'draw',segs,c,w});
  count+=segs.length;
  let drop=0;
  while(count>DA_HISTORY_MAX_SEGMENTS||da.ops.length-drop>DA_HISTORY_MAX_OPS){count-=da.ops[drop++].segs?.length||0;}
  if(drop)da.ops.splice(0,drop);
  da.segmentCount=count;
}
function daPickWord(){
  const idx = Math.floor(Math.random() * DA_WORDS.length);
  return DA_WORDS[idx] || "사과";
}

function roomTeamMode(meta){return ['mathfront','soccer'].includes(meta.mode)||['bloomshot','waterblast','starpaint'].includes(meta.mode)&&meta.battleMode==='team'||meta.mode==='dungeonwarden'&&meta.dungeonMode==='arena-team';}
function balancedRoomTeams(players){const humans=players.filter(p=>p.id!=='__cpu__'),blue=humans.filter(p=>p.team==='blue').length,red=humans.filter(p=>p.team==='red').length;return humans.length>=2&&humans.length<=8&&blue>0&&blue===red&&blue+red===humans.length;}
export class RoomDO{
  constructor(state, env){
    this.state = state;
    this.env = env;

    this.sockets = new Map();      // ws -> uid
    this.userSockets = new Map();  // uid -> ws
    this.users = new Map();        // uid -> {nick, ready, seat, isHost}

    this.meta = {
      roomId: "",
      title: "방",
      mode: "stackga",
      maxPlayers: 4,
      phase: "lobby",
      status: "waiting",
      ownerUserId: ""
    };

    this.tour = null;              // tournament state for duel mode
    this.tg = { players:{}, floors:{}, buttons:{}, boxes:{}, lastBroadcast:0, timer:null }; // coop state aggregation
    this.pb = { state:null }; // StarPaint host-authoritative world snapshot
    this.st = { players:{}, foods:[], lastBroadcast:0, timer:null, startedAt:0, durationMs:180000, scores:{} }; // snaketail state
    // Soccer (수학축구): authoritative player/ball/score aggregation, mirrors GameRoom.js (Colyseus) implementation.
    this.sc = { players:{}, ball:null, score:{A:0,B:0}, over:false, lastPosBroadcastAt:0, posBroadcastTimer:null, phase:"idle", round:null, playedMs:0, playStartedAt:0, matchDurationMs:120000, timer:null, transitionTimer:null, kickoffOwnerSid:"", roundSerial:0 };
    this._soccerDisconnectTimers = new Map(); // uid -> reconnect grace timer
    this._coopDisconnectTimers = new Map(); // uid -> pending cleanup

    // SuhakTokki: authoritative game_start payload (seed/roster/practice/teacher) is decided once per match.
    // Stored here so late-joiners can be synced.
    this.sk = { startPayload: null };
    this.mx = { startPayload: null, latestStates: {}, latestWorld: null, latestPhase: null, latestEvent: null, lastActiveAt: 0 };
    this.br = { startPayload: null, latestStates: {}, latestWorld: null, latestChat: [], ending:false, catchCooldown:{}, caughtCounts:{} };

    // DrawAnswer (Pictionary-like): minimal server = relays + round/timer/score authority
    this.da = {
      active:false,
      round:0,
      maxRounds:5,
      order:[],
      drawerIdx:0,
      drawerUid:"",
      word:"",
      endAt:0,
      timer:null,
      scores:{},      // uid -> { score, streak }
      ops:[],         // replay ops for current round (draw/clear)
    };

    this._wired = new WeakSet();
    this._lobbyUpdateTimer = null;
    this._backToLobbyTimer = null;
    this._relayLimiter = new Map(); // uid -> {duelTs, tgTs}

    // CPU player is virtual (no websocket). Only used to allow solo duel 1:1.
    this._cpu = { active:false };
    this._hibernatingSockets=typeof state.acceptWebSocket==='function'&&!!state.storage;
    this._roomSocketHandlers=new WeakMap();
    this._closedRoomSockets=new WeakSet();
    this._roomLoaded=false;
    this._roomMetaKey='waiting-room-meta-v1';
    this._retirementKey=this._roomMetaKey;
    this._helloTimers=new Map();this._controlSnapshots=new WeakMap();
    if(this._hibernatingSockets&&typeof state.setWebSocketAutoResponse==='function'&&typeof WebSocketRequestResponsePair!=='undefined'){
      state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('room_ping','room_pong'));
    }
  }

  async _ensureRoomLoaded(){
    if(this._roomLoaded)return;
    if(!this._roomLoading)this._roomLoading=(async()=>{
      let interrupted=false;
      if(this._hibernatingSockets){
        const saved=await this.state.storage.get(this._roomMetaKey);
        if(saved?.retiredRoomId){this._retired=true;this.meta.roomId=saved.retiredRoomId;this._roomLoaded=true;return;}
        if(saved?.meta?.roomId){
          this.meta={...this.meta,...saved.meta};if(this.meta.mode==='math-explorer')this.meta.mode='mathexplorer';
          this._persistedRoomMeta=JSON.stringify(saved);
          this._metaReadyRoomId=this.meta.roomId;
          this._pendingCreator=saved.creator||'';this._creatorDeadline=Number(saved.deadline)||0;
          interrupted=this.meta.phase==='playing';
          if(interrupted){this.meta.phase='lobby';this.meta.status='waiting';}
        }
      }
      this._rehydrateSocketsFromState();
      if(interrupted){
        // Code/runtime replacement may destroy an active simulation. Never resume a
        // partial match from lobby metadata or claim a restored game.
        for(const [id,u]of this.users){u.ready=false;const ws=this.userSockets.get(id);if(ws)wsSetAttachment(ws,{...(wsGetAttachment(ws)||{}),ready:false});}
        this._broadcast('system',{text:'게임 서버가 재시작되어 대기실로 돌아왔습니다. 다시 시작해 주세요.'});
        this._broadcast('backToRoom',{resetReady:true,serverRestart:true});this._broadcast('room_state',this._snapshot());
        this._scheduleLobbyUpdate(0);
      }
      if(this._retired){this._roomLoaded=true;return;}
      if(this._pendingCreator&&this._creatorDeadline>now()&&!this.meta.ownerUserId){
        this._creatorTimer=setTimeout(()=>{this._recalcHost();this._applyHostFlags();this._broadcast('room_state',this._snapshot());},this._creatorDeadline-now()+10);
      }
      this._roomLoaded=true;
    })();
    try{await this._roomLoading;}catch(err){this._roomLoading=null;throw err;}
  }
  _persistRoomMeta(){
    if(!this._hibernatingSockets||!this.meta.roomId||!this.userSockets.size)return;
    const saved={meta:{...this.meta},creator:this._pendingCreator||'',deadline:this._creatorDeadline||0};
    const key=JSON.stringify(saved);if(key===this._persistedRoomMeta)return;
    this._persistedRoomMeta=key;
    const task=this.state.storage.put(this._roomMetaKey,saved).catch(err=>{if(this._persistedRoomMeta===key)this._persistedRoomMeta=null;console.error('room metadata save',err);});
    this.state.waitUntil?.(task);
  }
  _clearRoomMeta(){
    if(!this._hibernatingSockets)return;
    this._persistedRoomMeta=null;
    const task=this.state.storage.delete(this._roomMetaKey).catch(err=>console.error('room metadata delete',err));this.state.waitUntil?.(task);
  }
  _trackRoomHello(ws,deadline=now()+12000){
    if(!this._hibernatingSockets||this._helloTimers.has(ws))return;
    const timer=setTimeout(()=>{
      this._helloTimers.delete(ws);
      if(this.sockets.has(ws)&&!this.sockets.get(ws)){
        this.sockets.delete(ws);this._closedRoomSockets.add(ws);
        try{ws.close(1008,'hello-timeout');}catch(_){}
      }
    },Math.max(1,deadline-now()));
    this._helloTimers.set(ws,timer);
  }
  _clearRoomHello(ws){clearTimeout(this._helloTimers.get(ws));this._helloTimers.delete(ws);}
  _retireRoom(notify=true){
    if(this._retired)return this._retirementPromise;
    this._retired=true;
    for(const socket of this.sockets.keys()){this._closedRoomSockets.add(socket);try{socket.close(1000,'room-empty');}catch(_){}}
    const durable=typeof this.state.storage?.setAlarm==='function'&&!!this.meta.roomId;
    this._resetTransientRoomState(durable);
    if(notify)return this._deleteFromLobby();
    // A lobby sweep removes the directory itself. Save intent as well so a lost
    // sweep reply or a replacement instance cannot reopen the retired room.
    if(durable){const task=this._recordRetirementIntent(this.meta.roomId);this.state.waitUntil?.(task);return task;}
  }
  async alarm(){
    // One-shot retirement recovery; never an idle-room poll. Successful normal
    // deletions cancel this alarm before it fires.
    const pending=await this.state.storage.get(this._retirementKey);
    if(!pending?.retiredRoomId)return;
    this._retired=true;this.meta.roomId=pending.retiredRoomId;
    if(this._retirementPromise){await this._retirementPromise;if(!await this.state.storage.get(this._retirementKey))return;}
    if(!await this._deleteDirectoryEntry(pending.retiredRoomId))throw new Error('Room retirement retry failed');
    await this.state.storage.delete(this._retirementKey);
  }
  _guardActiveMatch(){
    if(!this._hibernatingSockets||this._activeMatchGuard||this.meta.phase!=='playing')return;
    // Event-driven duels can have no simulation interval. Keep the live match
    // in memory; this watchdog also stops orphan games. Never runs in lobby.
    this._activeMatchGuard=setTimeout(()=>{
      this._activeMatchGuard=null;if(this.meta.phase!=='playing')return;
      if(![...this.userSockets.values()].some(hasOpenTransport)){this._retireRoom();return;}
      // Only repair objectively closed sockets, never a silent but open connection.
      for(const ws of [...this.userSockets.values()])if(!hasOpenTransport(ws))this.webSocketClose(ws,1011,'closed-transport').catch(error=>console.error('room transport cleanup',error));
      this._guardActiveMatch();
    },30000);
  }
  _stopActiveMatchGuard(){clearTimeout(this._activeMatchGuard);this._activeMatchGuard=null;}
  async webSocketMessage(ws,message){await this._ensureRoomLoaded();return this._roomSocketHandlers.get(ws)?.message({data:message});}
  async webSocketClose(ws,code,reason){
    await this._ensureRoomLoaded();
    this._clearRoomHello(ws);
    if(this._retired||this._closedRoomSockets.has(ws))return;
    this._closedRoomSockets.add(ws);
    // A closed socket may not be returned by getWebSockets() on wake.
    if(!this.sockets.has(ws)){
      const att=wsGetAttachment(ws)||{},uid=safeId(att.uid);
      if(uid&&!this.userSockets.has(uid)){
        this.sockets.set(ws,uid);this.userSockets.set(uid,ws);
        this.users.set(uid,{nick:safeNick(att.nick),seat:Number(att.seat)||0,ready:!!att.ready,team:att.team==='red'?'red':'blue',isHost:!!att.isHost});
        this._wireSocket(ws);
      }
    }
    if(code===1000&&(reason==='leave'||reason==='client_leave'))ws._explicitRoomLeave=true;
    await this._roomSocketHandlers.get(ws)?.close();
    try{ws.close(code===1006?1011:code,reason);}catch(_){}
  }
  async webSocketError(ws){return this.webSocketClose(ws,1011,'socket-error');}

  _cpuUid(){ return "__cpu__"; }
  _hasCpu(){ return this.users.has(this._cpuUid()); }

  _ensureCpuUser(){
    const cpu = this._cpuUid();
    if (this.users.has(cpu)) return;
    // Put CPU into an available seat (typically 2P)
    const seat = this._assignSeat();
    this.users.set(cpu, { nick:"CPU", ready:true, seat, isHost:false });
  }

  _removeCpuUser(){
    const cpu = this._cpuUid();
    if (!this.users.has(cpu)) return;
    this.users.delete(cpu);
    if (this.meta.ownerUserId === cpu) this.meta.ownerUserId = "";
    this._recalcHost();
    this._applyHostFlags();
  }

  _startCpu(){ this._cpu.active = true; }
  _stopCpu(){ this._cpu.active = false; }

  _snapshot(){
    const players = Array.from(this.users.entries()).map(([uid, u])=>({
      sessionId: uid,
      nick: u.nick,
      ready: !!u.ready,
      seat: u.seat ?? 99,
      isHost: !!u.isHost,
      team:u.team==='red'?'red':'blue'
    })).sort((a,b)=> (a.seat??99)-(b.seat??99));
    return {
      meta: {
        roomId: this.meta.roomId,
        title: this.meta.title,
        randomGame:!!this.meta.randomGame,
        mode: this.meta.mode,
        nativeMode:true,
        maxClients: this.meta.maxPlayers,
        stackMode:this.meta.stackMode||"items",
        dungeonMode:this.meta.dungeonMode||"arena",
        battleMode:this.meta.battleMode||"solo",
        ...(this.meta.mode==='malrang'?{malrangMode:this.meta.malrangMode||'normal'}:{}),
        ...(this.meta.mode==='mathfront'?{mfMatchId:this.mf?.startPayload?.matchId||this._mfLastMatchId||''}:{}),
        phase: this.meta.phase
      },
      players
    };
  }

  _broadcast(t, d){
    if(t==='room_state')this._persistRoomMeta();
    if(!this.userSockets.size)return;
    let msg;
    for (const ws of this.userSockets.values()){
      if(!hasOpenTransport(ws))continue;
      msg??=JSON.stringify({ t, d });
      if(t==='room_state')sendControlSnapshot(this._controlSnapshots,ws,t,msg,true);
      else try{ws.send(msg);}catch(_){}
    }
  }
  _send(ws, t, d, encoded){
    if(t==='room_state')return sendControlSnapshot(this._controlSnapshots,ws,t,encoded??JSON.stringify({t,d}));
    if(!hasOpenTransport(ws))return false;
    try{ ws.send(encoded??JSON.stringify({ t, d })); return true; }catch(_){return false;}
  }

  _recalcHost(){
    if (this.users.size === 0){
      this.meta.ownerUserId = "";
      return;
    }
    const current = this.meta.ownerUserId;
    if (current && current!==this._cpuUid() && this.users.has(current)) return;
    if(this._pendingCreator){
      if(this.users.has(this._pendingCreator)){this.meta.ownerUserId=this._pendingCreator;this._pendingCreator="";clearTimeout(this._creatorTimer);return;}
      if(now()<this._creatorDeadline){this.meta.ownerUserId="";return;}
      this._pendingCreator="";
    }
    let bestUid = null;
    let bestSeat = 999;
    for (const [uid, u] of this.users.entries()){
      if(uid===this._cpuUid())continue;
      const s = u.seat ?? 99;
      if (s < bestSeat){
        bestSeat = s;
        bestUid = uid;
      }
    }
    this.meta.ownerUserId = bestUid || "";
  }

  _applyHostFlags(){
    // Lobby seats can be rearranged safely; keep the legacy seat-zero convention
    // for games that still derive their initial simulation authority from it.
    const owner=this.users.get(this.meta.ownerUserId);
    if(this.meta.phase==='lobby'&&owner&&owner.seat!==0){
      const previous=[...this.users.values()].find(p=>p!==owner&&p.seat===0);
      if(previous)previous.seat=owner.seat;owner.seat=0;
    }
    for (const [uid, u] of this.users.entries()){
      u.isHost = (uid === this.meta.ownerUserId);
      const socket=this.userSockets.get(uid),att=socket&&wsGetAttachment(socket);
      if(att?.uid===uid&&(att.isHost!==u.isHost||att.seat!==u.seat))wsSetAttachment(socket,{...att,isHost:u.isHost,seat:u.seat});
    }
  }

  _allReady(){
    const cpu = this._cpuUid();
    const duel = isDuelMode(this.meta.mode);
    const soloCoopOk = (
      this.meta.mode === "suhaktokki" || this.meta.mode === "bloomshot" ||
      this.meta.mode === "snaketail" ||
      this.meta.mode === "mathexplorer" ||
      this.meta.mode === "math-explorer" ||
      this.meta.mode === "starpaint" || ["dungeonwarden"].includes(this.meta.mode)
    );
    let humanCount = 0;
    for (const [uid] of this.users.entries()){
      if (uid === cpu) continue;
      humanCount++;
    }

    // Solo duel: host can start immediately (server will attach CPU)
    if (duel && humanCount === 1) return true;
    // These co-op games explicitly support a one-player room.
    if (!duel && soloCoopOk && humanCount === 1) return true;
    if (humanCount < 2) return false;

    // Host does not need to ready; only non-host HUMAN players must be ready
    for (const [uid, u] of this.users.entries()){
      if (uid === cpu) continue;
      if (u.isHost) continue;
      if (!u.ready) return false;
    }
    return true;
  }

  _assignSeat(uid){
    const used = new Set();
    for (const u of this.users.values()){
      used.add(Number(u.seat ?? 99));
    }
    if(this._pendingCreator&&uid!==this._pendingCreator&&now()<this._creatorDeadline)used.add(0);
    for (let i=0; i< (this.meta.maxPlayers||4); i++){
      if (!used.has(i)) return i;
    }
    return this.users.size;
  }

  async _pullMetaFromLobby(roomId){
    if(this._metaReadyRoomId===roomId)return !this._unclaimedDeadline||now()<this._unclaimedDeadline;
    if(this._metaLoadRoomId===roomId&&this._metaLoadPromise)return this._metaLoadPromise;
    const generation=this._metaGeneration||0;this._metaLoadRoomId=roomId;
    const task=(async()=>{try{
      const lobby=this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby'));
      const data=await boundedControlRequest(async signal=>{const response=await lobby.fetch('https://lobby/internal/roomMeta?roomId='+encodeURIComponent(roomId),{signal});return response.json();});
      if(!data.meta||generation!==(this._metaGeneration||0)||(data.meta.roomId&&data.meta.roomId!==roomId))return false;
      const meta=nativeMeta(data.meta);this._unclaimedDeadline=!meta.everJoined&&Number(meta.createdAt)>0?Number(meta.createdAt)+60000:0;
      if(this._unclaimedDeadline&&now()>=this._unclaimedDeadline)return false;
      this.meta.randomGame=!!meta.randomGame;this.meta.title=meta.title??this.meta.title;this.meta.mode=meta.mode??this.meta.mode;this.meta.maxPlayers=meta.maxPlayers??this.meta.maxPlayers;
      if(meta.creatorUserId&&!this.meta.ownerUserId&&(!meta.everJoined||now()<Number(meta.createdAt||0)+20000)){
        this._pendingCreator=safeId(meta.creatorUserId);this._creatorDeadline=Number(meta.createdAt||now())+20000;
        clearTimeout(this._creatorTimer);this._creatorTimer=setTimeout(()=>{this._recalcHost();this._applyHostFlags();this._broadcast('room_state',this._snapshot());},Math.max(0,this._creatorDeadline-now())+10);
      }
      this._metaReadyRoomId=roomId;return true;
    }catch(_){return false;}})();
    this._metaLoadPromise=task;
    try{return await task;}finally{if(this._metaLoadPromise===task)this._metaLoadPromise=null;}
  }

  _directorySnapshot(){return {roomId:this.meta.roomId,title:this.meta.title,mode:this.meta.mode,nativeMode:true,maxPlayers:this.meta.maxPlayers,players:[...this.users.keys()].filter(uid=>uid!==this._cpuUid()).length,status:this.meta.status};}
  _queueDirectory(task){const pending=(this._directoryChain||Promise.resolve()).then(task,task);this._directoryChain=pending;this.state.waitUntil?.(pending);return pending;}
  async _callLobby(path,payload){
    return boundedControlRequest(async signal=>{
      const lobby=this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby'));
      const response=await lobby.fetch('https://lobby/internal/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal});
      if(!response?.ok)return {ok:false,retry:!response||response.status>=500||response.status===429};
      const result=await response.json();
      return result?.ok===false?{ok:false,retry:false,reason:result.reason}:{ok:true};
    }).catch(()=>({ok:false,retry:true}));
  }
  async _deliverDirectory(path,buildPayload,generation=this._metaGeneration||0,maxAttempts=3){
    for(let attempt=0;attempt<maxAttempts;attempt++){
      if(generation!==(this._metaGeneration||0)||this._retired)return false;
      const payload=buildPayload();if(!payload)return true;
      const result=await this._callLobby(path,payload);
      if(result.ok){
        if(generation===(this._metaGeneration||0)){this._lastLobbyUpdateBody=JSON.stringify(payload.directory||payload);if(path==='presenceSet')this._unclaimedDeadline=0;}
        return true;
      }
      if(result.reason==='room-removed')return 'room-removed';
      if(!result.retry)return false;
      if(attempt+1<maxAttempts&&generation===(this._metaGeneration||0))await new Promise(resolve=>setTimeout(resolve,100*(attempt+1)));
    }
    console.warn('room directory delivery failed',path,this.meta.roomId);return false;
  }
  _scheduleLobbyUpdate(delayMs=400){
    if(this._lobbyUpdateTimer||this._retired)return;
    const generation=this._metaGeneration||0;
    this._lobbyUpdateTimer=setTimeout(()=>{
      this._lobbyUpdateTimer=null;
      if(!this.meta.roomId||!this.users.size||generation!==(this._metaGeneration||0))return;
      this._queueDirectory(async()=>{
        const result=await this._deliverDirectory('roomUpdate',()=>{
          if(!this.users.size)return null;
          const payload=this._directorySnapshot();return JSON.stringify(payload)===this._lastLobbyUpdateBody?null:payload;
        },generation);
        if(result==='room-removed'&&generation===(this._metaGeneration||0))this._retireRoom();
      });
    },delayMs);
  }
  async _deleteDirectoryEntry(roomId){return (await this._callLobby('roomUpdate',{roomId,deleted:true})).ok;}
  _recordRetirementIntent(roomId){
    const storage=this.state.storage;
    // Issue both operations in the same turn, before awaiting any remote request.
    return Promise.all([storage.put(this._retirementKey,{retiredRoomId:roomId}),storage.setAlarm(now()+5000)]);
  }
  async _deleteFromLobby(){
    const roomId=this.meta.roomId;if(!roomId)return;
    const storage=this.state.storage,durable=typeof storage?.setAlarm==='function';
    // Persist even while an earlier membership RPC is still in flight. Keep
    // remote deletion ordered after that RPC, but not the local retirement intent.
    const intent=durable?this._recordRetirementIntent(roomId):Promise.resolve();
    this.state.waitUntil?.(intent);
    const task=async()=>{
      await intent;
      if(!await this._deleteDirectoryEntry(roomId))return;
      if(durable){await storage.delete(this._retirementKey);await storage.deleteAlarm();}
    };
    const pending=this._queueDirectory(task);this._retirementPromise=pending;
    try{await pending;}finally{if(this._retirementPromise===pending)this._retirementPromise=null;}
  }
  _pushMembership(path,payload){
    const generation=this._metaGeneration||0,op={path,payload,generation,repair:false};
    const pending=this._membershipPending||(this._membershipPending=new Map());pending.set(payload.uid,op);
    return this._queueDirectory(async()=>{
      const result=await this._deliverDirectory(path,()=>({...payload,directory:this._directorySnapshot()}),generation);
      if(pending.get(payload.uid)===op){
        if(result===false&&!this._retired&&generation===(this._metaGeneration||0)){op.repair=true;this._scheduleMembershipRepair();}
        else pending.delete(payload.uid);
      }
      return result;
    });
  }
  _scheduleMembershipRepair(){
    if(this._membershipRepairTimer!=null||this._retired)return;
    const generation=this._metaGeneration||0;
    this._membershipRepairTimer=setTimeout(()=>{
      this._membershipRepairTimer=null;
      if(this._retired||generation!==(this._metaGeneration||0))return;
      const pending=this._membershipPending;
      for(const [uid,op] of pending||[]){
        if(!op.repair)continue;op.repair=false;
        this._queueDirectory(async()=>{
          if(pending.get(uid)!==op||this._retired)return;
          const result=await this._deliverDirectory(op.path,()=>({...op.payload,directory:this._directorySnapshot()}),generation,1);
          if(pending.get(uid)===op)pending.delete(uid);
          if(result==='room-removed'&&generation===(this._metaGeneration||0))this._retireRoom();
        });
      }
    },500);
  }
  async _presenceSet(uid,nick,roomId){return this._pushMembership('presenceSet',{uid,nick,roomId});}
  async _presenceClear(uid,roomId){return this._pushMembership('presenceClear',{uid,roomId});}

  _resetLobbyTeams(teamMode){
    const ordered=[...this.users.entries()].sort((a,b)=>(Number(a[1].seat)||0)-(Number(b[1].seat)||0));
    ordered.forEach(([id,p],i)=>{p.team=teamMode?(i%2?'red':'blue'):null;p.ready=false;const sock=this.userSockets.get(id);if(sock)wsSetAttachment(sock,{...(wsGetAttachment(sock)||{}),uid:id,nick:p.nick,seat:p.seat,ready:false,team:p.team});});
  }
  _wireSocket(ws){
    if (this._wired.has(ws)) return;
    this._wired.add(ws);

    const message=async (ev)=>{
      if(ev.data==='room_ping'){if(!this._hibernatingSockets)this._send(ws,'room_pong',{});return;}
      if (typeof ev.data!=='string'||ev.data.length>((SERVER_MODES.has(this.meta.mode)||['malrang','snaketail','soccer','togester','suhaktokki','mathfront','jellyrun','backrooms3d','mathexplorer','math-explorer'].includes(this.meta.mode))?16384:65536)) return;
      let msg;
      try{ msg = JSON.parse(ev.data); }catch(_){ return; }
      if(!msg||typeof msg!=='object'||typeof msg.t!=='string')return;
      const t = msg.t;
      const d = msg.d || {};

      const uid = this.sockets.get(ws) || "";
      if (!this.sockets.has(ws) || (uid&&this.userSockets.get(uid)!==ws)) return;
      if (uid&&t==="hello_room") return;
      if (t === "client_ping") {
        // Connection keepalive only. Lobby metadata is updated by lifecycle events,
        // never by periodic re-registration.
        return;
      }

      // Explicit room leave. The client can disappear immediately after an embedded
      // room closes, so do not rely only on the browser WebSocket close frame.
      // Closing here deliberately funnels through the normal close handler below,
      // which removes the user and deletes an empty room from the lobby.
      if (t === "client_leave") {
        try{ ws._explicitRoomLeave=true; ws.close(1000, "client_leave"); }catch(_){ }
        return;
      }

      if (t === "hello_room"){
        const wantUid = safeId(d.user_id || d.uid) || crypto.randomUUID();
        const nick = safeNick(d.nick);
        if(['server','__cpu__','__proto__','constructor','prototype'].includes(wantUid)){try{ws.close(1008,'invalid-identity');}catch(_){}return;}

        // Fetch lobby meta once, on first hello.
        if (!this.meta.roomId) this.meta.roomId = this._roomIdFromPath(ws._pathHint) || this.meta.roomId;
        if (!this.meta.roomId) this.meta.roomId = wantUid.slice(0,8);
        const metaFound = await this._pullMetaFromLobby(this.meta.roomId);
        if(this._retired||!this.sockets.has(ws)||this.sockets.get(ws))return;
        if (!metaFound){
          this._send(ws, "system", { text:"방 정보를 확인할 수 없습니다. 로비에서 방을 다시 열어 주세요.", ts: now() });
          try{ ws.close(1011, "room-meta-missing"); }catch(_){ }
          return;
        }

        if((SERVER_MODES.has(this.meta.mode)||['malrang','snaketail','soccer','togester','suhaktokki','mathfront','backrooms3d','mathexplorer','math-explorer'].includes(this.meta.mode))&&(d.authorityVersion!==AUTH_VERSION||(this.meta.mode==='starpaint'&&d.pbAuthorityVersion!==1)||(this.meta.mode==='soccer'&&d.scAuthorityVersion!==2)||(this.meta.mode==='togester'&&d.tgAuthorityVersion!==1)||(this.meta.mode==='suhaktokki'&&d.skAuthorityVersion!==1)||(this.meta.mode==='mathfront'&&d.mfAuthorityVersion!==1)||(this.meta.mode==='backrooms3d'&&d.brAuthorityVersion!==1)||(['mathexplorer','math-explorer'].includes(this.meta.mode)&&d.mxAuthorityVersion!==1)||['server','__proto__','constructor','prototype'].includes(wantUid))){
          this._send(ws,'system',{text:'게임이 업데이트되었습니다. 새로고침 후 다시 접속해 주세요.'});try{ws.close(1008,'upgrade-required');}catch(_){}return;
        }
        // Running games normally allow late-join for cooperative modes, but Soccer is
        // team-balanced at kickoff and must keep that roster fixed for the whole match.
        // Existing uid reconnects are still allowed; only brand-new entrants are blocked.
        if (this.meta.phase === "playing" && !this.users.has(wantUid)) {
          const duel = isDuelMode(this.meta.mode);
          const matchLocked = (this.meta.mode==='suhaktokki'&&this.sk?.departed?.has(wantUid))|| (['backrooms3d','mathexplorer','math-explorer'].includes(this.meta.mode))||(this.meta.mode==='mathfront'&&!this.mf?.roster?.some(p=>p.sid===wantUid))||(this.meta.mode==='jellyrun'&&!this.jr?.engine?.players?.has(wantUid))||(this.meta.mode==="togester"&&!this.tg?.roster?.has(wantUid))||["soccer","malrang","snaketail","geumchikeo"].includes(this.meta.mode)||(SERVER_MODES.has(this.meta.mode)&&!this.authority?.member(wantUid));
          if (duel || matchLocked) {
            const text = this.meta.mode === "soccer"
              ? "수학축구 경기 중에는 새로 참가할 수 없습니다. 다음 경기에서 입장해 주세요."
              : "게임중인 방입니다. 게임이 끝난 뒤 입장해 주세요.";
            this._send(ws, "system", { text, ts: now() });
            try{ ws.close(1008, "playing"); }catch(_){ }
            return;
          }
        }

        if(this.dw&&this.meta.phase==='playing'&&!this.dw.game.roster.some(p=>p.id===wantUid)){
          this._send(ws,'system',{text:'던전 경기가 진행 중입니다. 경기 종료 후 참가해 주세요.'});try{ws.close(1008,'match-in-progress');}catch(_){}return;
        }
        // capacity check: reconnecting an existing uid does not consume a new seat.
        if (!this.users.has(wantUid) && this.users.size >= (this.meta.maxPlayers || 4)-(this._pendingCreator&&wantUid!==this._pendingCreator&&now()<this._creatorDeadline?1:0)){
          this._send(ws, "system", { text:"방이 꽉 찼습니다.", ts: now() });
          try{ ws.close(1008, "full"); }catch(_){}
          return;
        }

        // enforce one socket per uid
        const prev = this.userSockets.get(wantUid);
        if (prev && prev !== ws){
          this.sockets.delete(prev);this._closedRoomSockets.add(prev);
          try{ prev.close(1000, "replaced"); }catch(_){}
        }

        this._clearRoomHello(ws);
        this.sockets.set(ws, wantUid);
        this.userSockets.set(wantUid, ws);

        if (!this.users.has(wantUid)){
          const reserved=this.authority?.member(wantUid)||(this.meta.mode==='mathfront'&&this.meta.phase==='playing'?this.mf?.roster?.find(p=>p.sid===wantUid):null);const seat = reserved?.seat??this._assignSeat(wantUid);
          const teamCounts={blue:0,red:0};for(const [pid,pu]of this.users)if(pid!==this._cpuUid())teamCounts[pu.team==='red'?'red':'blue']++;const team=teamCounts.blue<=teamCounts.red?'blue':'red';this.users.set(wantUid, { nick, ready:false, seat, isHost:false,team:reserved?.team||team });
        } else {
          const u = this.users.get(wantUid);
          u.nick = nick;
        }

        try{
          const rt=this._soccerDisconnectTimers?.get(wantUid);
          if(rt){
            clearTimeout(rt);
            this._soccerDisconnectTimers.delete(wantUid);
            // A reconnect can be the event that settles the last outstanding grace
            // window. Re-evaluate the final soccer roster only after that window is
            // gone; otherwise a prior permanent dropout can leave an odd roster
            // running indefinitely.
            this._checkSoccerRosterViability();
          }
        }catch(_){ }

        const coopPending=this._coopDisconnectTimers.get(wantUid);if(coopPending){clearTimeout(coopPending);this._coopDisconnectTimers.delete(wantUid);}
        if(this.meta.mode==='backrooms3d'&&this.br?.latestStates?.[wantUid]){this.br.latestStates[wantUid].seq=0;this._relayLimiter.delete(wantUid);}
        const authorityReturning=!!this.authority?.offline.has(wantUid);
        this.authority?.reconnect(wantUid);
        if(this.meta.mode==='snaketail'&&this.st.engine){const p=this.st.engine.players.get(wantUid);if(p){p.seq=-1;p.lastInput=0;p.input={};p.rate=null;}}
        this._recalcHost();
        this._applyHostFlags();

        // If we are in lobby, ensure no stale CPU player remains from a prior solo game
        if (this.meta.phase === "lobby"){
          this._stopCpu();
          this._removeCpuUser();
        }

        wsSetAttachment(ws, { uid: wantUid, nick, ready: !!this.users.get(wantUid).ready, seat: this.users.get(wantUid).seat, team:this.users.get(wantUid).team, isHost:this.users.get(wantUid).isHost, lastSeen: now() });

        this.meta.status = (this.meta.phase === "playing") ? "playing" : "waiting";
        // Send the authoritative room state before hello_ok. The client resolves
        // joinById() on hello_ok, so this prevents it from briefly booting the default
        // stackga/4-player state while the real room_state is still in flight.
        this._broadcast("room_state", this._snapshot());
        this._send(ws, "hello_ok", { userId: wantUid, protocolVersion:PROTOCOL_VERSION, nativeStateRelay:true, authorityVersion:AUTH_VERSION,pbAuthorityVersion:1,scAuthorityVersion:2,tgAuthorityVersion:1,skAuthorityVersion:1,mfAuthorityVersion:1,brAuthorityVersion:1,mxAuthorityVersion:1,roomAutoPing:this._hibernatingSockets&&typeof this.state.setWebSocketAutoResponse==='function'&&typeof WebSocketRequestResponsePair!=='undefined' });

        if(this.meta.mode==='mathfront'&&this.meta.phase==='playing'&&this.mf?.engine){this.mf.engine.resetTransport(wantUid);this._syncMathfront(ws,wantUid,true);}
        if(this.meta.mode==='dungeonwarden'&&this.meta.phase==='playing'&&this.dw){this.dw.pause(wantUid);const packet=this.dw.packet(wantUid,true);if(!this._send(ws,'dw_packet',{packet}))this.dw.encoders.delete(wantUid);}
        if(this.meta.mode==='stackga')this._send(ws,'stack_mode',{stackMode:this.meta.stackMode||'items'});
        if(authorityReturning&&this.meta.phase==='playing'&&this.authority?.isReady()){const p=this.authority.packet(now(),true);this._send(ws,p.type,p.data);}

        // SuhakTokki: if a match is already running, sync authoritative start payload to the joining client.
        // Without this, the iframe stays forever on "로딩 중..." because it never receives game_start.
        if (this.meta.phase === "playing" && (this.meta.mode === "suhaktokki" || this.meta.mode === "mathexplorer" || this.meta.mode === "math-explorer" || this.meta.mode === "backrooms3d")){
          try{
            const sp = (this.meta.mode === "suhaktokki") ? (this.sk && this.sk.startPayload) : (this.meta.mode === "backrooms3d") ? (this.br && this.br.startPayload) : (this.mx && this.mx.startPayload);
            if (sp) this._send(ws, "started", { mode: this.meta.mode, startPayload: sp });
          }catch(_){ }
        }

        if(this.meta.phase==='playing'&&this.meta.mode==='suhaktokki'&&this.sk?.engine&&coopPending){
          this.sk.engine.resume(wantUid,now());this._flushTokki();
        }

        // MathExplorer: if a match is already running, sync cached start/state/world to the joining client.
        if (this.meta.phase === "playing" && (this.meta.mode === "mathexplorer" || this.meta.mode === "math-explorer")){
          try{
            if(this.mx?.engine){
              // Only a newly bound socket resets the old transport's input.
              this.mx.engine.inputs.delete(wantUid);
              this._syncExplorer(ws,wantUid);
            }else{
              if (this.mx?.latestPhase) this._send(ws, "mx_msg", { msg: Object.assign({}, this.mx.latestPhase, { from:"server" }) });
              if (this.mx?.latestWorld) this._send(ws, "mx_msg", { msg: Object.assign({}, this.mx.latestWorld, { from:"server" }) });
              if (this.mx?.latestEvent) this._send(ws, "mx_msg", { msg: Object.assign({}, this.mx.latestEvent, { from:"server" }) });
              for (const st of Object.values(this.mx?.latestStates||{})) this._send(ws,"mx_msg",{msg:{...st,from:String(st?.from||"")}});
            }
          }catch(_){ }
        }

        // Backrooms3d: if a match is already running, sync cached world/state/chat to the joining client.
        if (this.meta.phase === "playing" && this.meta.mode === "backrooms3d"){
          try{
            if (this.br && this.br.latestWorld) this._send(ws, "br_msg", { msg: Object.assign({}, this.br.latestWorld, { from:"server" }) });
            if(this.br?.objectives)this._send(ws,"br_msg",{msg:this.br.objectives.snapshot(now())});
            if(this.br?.captureRecords?.[wantUid])this._send(ws,"br_msg",{msg:{kind:"capture_sync",from:"server",record:this._backroomsCaptureRecord(wantUid)}});
            const states = (this.br && this.br.latestStates) ? Object.values(this.br.latestStates) : [];
            for (const st of states){ try{ this._send(ws, "br_msg", { msg: Object.assign({}, st, { from: String(st?.from || "") }) }); }catch(_){ } }
            const chats = (this.br && this.br.latestChat) ? this.br.latestChat : [];
            for (const c of chats){ try{ this._send(ws, "br_msg", { msg: Object.assign({}, c, { from: String(c?.from || "server") }) }); }catch(_){ } }
          }catch(_){ }
        }

        // SnakeTail: if a match is already running, sync timer/foods/snapshots to the joining client
        // (prevents missing initial food spawn due to iframe load timing).
        if (this.meta.phase === "playing" && this.meta.mode === "snaketail"){
          this._syncSnake(ws,wantUid);
        }

        // Soccer: one authoritative round-state snapshot is enough for late join/reconnect.
        if (this.meta.phase === "playing" && this.meta.mode === "soccer" && this.sc){
          try{ this._ensureSoccerPlayerRegistered(wantUid); }catch(_){ }
          try{
            // If kickoff ownership became empty while this player was inside reconnect
            // grace, restore a connected winner immediately instead of waiting for the
            // next 500ms transition retry. This keeps the result/countdown screen and
            // actual ball ownership visually continuous on reconnect.
            if((this.sc.phase==="result"||this.sc.phase==="countdown") &&
               (!this.sc.kickoffOwnerSid || !this.userSockets.get(this.sc.kickoffOwnerSid))){
              this._reassignSoccerKickoffOwner();
              this._broadcastSoccerState();
            }
          }catch(_){ }
          try{ this._sendSoccerState(ws); }catch(_){ }
        }

        // Togester: if a match is already running, sync current players + floors to the joining client
        if (this.meta.phase === "playing" && this.meta.mode === "togester"){
          this._sendTogester(ws,wantUid);
        }

        // DrawAnswer: if a match is already running, sync current round state + replay ops
        if (this.meta.phase === "playing" && this.meta.mode === "drawanswer"){
          try{ this._sendDaSync(ws, wantUid); }catch(_){ }
        }
        // Inform lobby presence list that this user is currently inside a room.
        // This allows the lobby's online list to include room occupants and show their room.
        const registered=await this._presenceSet(wantUid,nick,this.meta.roomId);
        if(registered==='room-removed'){this._retireRoom();return;}
        // Membership repair includes the current directory; a separate count-only RPC cannot restore presence.
        return;
      }

      if (!uid) return; // require hello_room first
      if(!gameMessageMatches(this.meta.mode,t))return;

      if (t === "room_chat"){
        const u = this.users.get(uid);
        if (!u) return;
        this._broadcast("room_chat", { nick: u.nick, text: String(d.text||"").slice(0,300), ts: now() });
        return;
      }

      if (t === "ready"){
        const u = this.users.get(uid);
        if (!u) return;
        if (this.meta.phase !== "lobby") return;
        const nextReady=!!(d.v ?? d.ready);if(u.ready===nextReady)return;
        u.ready=nextReady;
        wsSetAttachment(ws, { uid, nick: u.nick, ready: !!u.ready, seat: u.seat, team:u.team, isHost:u.isHost });
        this._broadcast("room_state", this._snapshot());
        return;
      }

      if(t==='select_team'){
        const u=this.users.get(uid);if(!u||this.meta.phase!=='lobby'||!roomTeamMode(this.meta)||!['blue','red'].includes(d?.team))return;
        if(u.team===d.team)return;
        u.team=d.team;for(const [id,p]of this.users){p.ready=false;const sock=this.userSockets.get(id);if(sock)wsSetAttachment(sock,{...(wsGetAttachment(sock)||{}),uid:id,nick:p.nick,seat:p.seat,ready:false,team:p.team});}
        this._broadcast('room_state',this._snapshot());return;
      }
      if(t==='ml_mode'){if(uid===this.meta.ownerUserId&&this.meta.phase==='lobby'&&this.meta.mode==='malrang'&&['normal','hard'].includes(d.mode)){if((this.meta.malrangMode||'normal')===d.mode)return;this.meta.malrangMode=d.mode;this._resetLobbyTeams(false);this._broadcast('room_state',this._snapshot());}return;}
      if(t==='battle_mode'){
        if(uid!==this.meta.ownerUserId||this.meta.phase!=='lobby'||!['bloomshot','waterblast','starpaint'].includes(this.meta.mode)||!['team','solo'].includes(d?.mode))return;
        if((this.meta.battleMode||'solo')===d.mode)return;this.meta.battleMode=d.mode;this._resetLobbyTeams(d.mode==='team');this._broadcast('room_state',this._snapshot());return;
      }
      if(t==='dw_mode'){
        if(uid===this.meta.ownerUserId&&this.meta.phase==='lobby'&&this.meta.mode==='dungeonwarden'){
          if(!['arena','arena-team','dungeon'].includes(d.mode))return;const nextMode=d.mode;if((this.meta.dungeonMode||'arena')===nextMode)return;this.meta.dungeonMode=nextMode;this._resetLobbyTeams(nextMode==='arena-team');this._broadcast('dw_mode',{mode:this.meta.dungeonMode});this._broadcast('room_state',this._snapshot());
        }return;
      }
      if(t==='stack_mode'){
        if(uid===this.meta.ownerUserId&&this.meta.phase==='lobby'&&this.meta.mode==='stackga'){
          if(!['normal','items'].includes(d?.stackMode)||(this.meta.stackMode||'items')===d.stackMode)return;this.meta.stackMode=d.stackMode;
          this._broadcast('stack_mode',{stackMode:this.meta.stackMode});this._broadcast('room_state',this._snapshot());
        }return;
      }
      if (t === "start"){
        if(this.meta.phase!=='lobby')return;
        if(uid===this.meta.ownerUserId&&this.meta.phase==='lobby'&&this.meta.mode==='stackga')this.meta.stackMode=d?.stackMode==='normal'?'normal':'items';
        const u = this.users.get(uid);
        if (!u) return;
        if (uid !== this.meta.ownerUserId){
          this._send(ws, "system", { text:"방장만 시작할 수 있습니다.", ts: now() });
          return;
        }

        // Validate start conditions
        const cpu = this._cpuUid();
        const duel = isDuelMode(this.meta.mode);
        let humanCount = 0;
        for (const [pid] of this.users.entries()){
          if (pid === cpu) continue;
          humanCount++;
        }

        if(roomTeamMode(this.meta)&&!balancedRoomTeams(Array.from(this.users.entries()).map(([id,u])=>({id,team:u.team})))){this._send(ws,'system',{text:'BLUE / RED 팀 인원이 같아야 시작할 수 있습니다. 자기 닉네임을 눌러 팀을 선택하세요.',ts:now()});return;}
        // NOTE: In solo duel (only 1 human in a duel mode), the host should be able to start
        // immediately without any ready-gating. CPU will be attached to make it 1:1.
        const soloDuel = (duel && humanCount === 1);

        if(this.meta.mode==='malrang'&&(humanCount<2||humanCount>5))return;
        if (!duel){
          // Co-op usually requires 2+ humans; allow solo for SuhakTokki and SnakeTail.
          const minHumans = (["suhaktokki","snaketail","mathexplorer","math-explorer","dungeonwarden","bloomshot"].includes(this.meta.mode)) ? 1 : 2;
          if (humanCount < minHumans){
            this._send(ws, "system", { text:`${minHumans}명 이상 있어야 시작할 수 있습니다.`, ts: now() });
            return;
          }
          // 수학축구: 반드시 짝수 인원이어야 함
          if (["soccer","mathfront"].includes(this.meta.mode) && humanCount % 2 !== 0){
            this._send(ws, "system", { text:`${this.meta.mode==='mathfront'?'매스프론트':'수학축구'}는 짝수 인원(2·4·6·8명)이어야 시작할 수 있습니다. (현재 ${humanCount}명)`, ts: now() });
            return;
          }
        } else {
          // Duel: allow solo start (CPU will be attached for 1:1)
          if (humanCount < 1){
            this._send(ws, "system", { text:"참가자가 없습니다.", ts: now() });
            return;
          }
          if (humanCount === 1){
            this._ensureCpuUser();
            this._startCpu();
          } else {
            // If a stray CPU exists, remove it for real PvP games
            this._stopCpu();
            this._removeCpuUser();
          }
        }

        if (!soloDuel && !this._allReady()){
          this._send(ws, "system", { text:"모두 레디해야 시작됩니다.", ts: now() });
          return;
        }

        // Soccer teams are derived from seat parity (0=A, 1=B, 2=A, 3=B...).
        // Lobby departures can leave holes such as seats 0 and 2; an even player
        // count alone would then produce A=2/B=0. Compact soccer seats immediately
        // before match start so both teams always have equal membership.
        if(this.meta.mode === "soccer"){
          const cpu=this._cpuUid();
          const humans=Array.from(this.users.entries())
            .filter(([pid])=>pid!==cpu)
            .sort((a,b)=>Number(a[1]?.seat??99)-Number(b[1]?.seat??99)||String(a[0]).localeCompare(String(b[0])));
          humans.forEach(([pid,pu],idx)=>{
            pu.seat=idx;
            const sock=this.userSockets.get(pid);
            if(sock) wsSetAttachment(sock,{uid:pid,nick:pu.nick,ready:!!pu.ready,seat:idx});
          });
          this._applyHostFlags();
          this._broadcast("room_state", this._snapshot());
        }
        // One reset path for a new match, return to lobby and final retirement.
        this._resetMatchState(true);

        // SuhakTokki/MathExplorer: decide authoritative start payload exactly once per match.
        // The iframe must start ONLY from this payload (game_start).
        let skStartPayload = null;
        let mxStartPayload = null;
        let brStartPayload = null;
        if (this.meta.mode === "mathexplorer" || this.meta.mode === "math-explorer"){
          try{
            this.mx.latestStates = {};
            this.mx.exited = new Set();
            this.mx.latestWorld = null;
            this.mx.latestPhase = null;
            this.mx.latestEvent = null;
            this.mx.lastActiveAt = 0;
            const cpuUid = this._cpuUid();
            const roster = Array.from(this.users.entries())
              .filter(([ruid])=> String(ruid) !== String(cpuUid))
              .map(([ruid, ru])=>({ sid:String(ruid), nick:safeNick(ru?.nick), seat:Number(ru?.seat ?? 99) }))
              .sort((a,b)=> (a.seat??99) - (b.seat??99));
            const seed = (Math.floor(Math.random()*0x100000000) >>> 0);
            mxStartPayload = {
              mode: 'mathexplorer',
              startedAt: now(),
              seed,
              playerCount: roster.length,
              roster,
              difficulty: Number(d?.coopDifficulty ?? 1) || 1,
              serverAuthority:true, matchId:'mx:'+now()+':'+seed,
            };
            this.mx.ended=false;this.mx.startPayload = mxStartPayload;this.mx.engine=new MathExplorerAuthority(mxStartPayload);
          }catch(error){console.error('Explorer initialization',error);this._resetMatchState(true);this._send(ws,'system',{text:'수학 탐험대 서버 엔진 시작 실패. 다시 시작해 주세요.'});return;}
        }
        if (this.meta.mode === "suhaktokki"){
          try{
            const cpuUid = this._cpuUid();
            const roster = Array.from(this.users.entries())
              .filter(([uid])=> String(uid) !== String(cpuUid))
              .map(([uid, u])=>({ sid: String(uid), nick: safeNick(u?.nick), seat: Number(u?.seat ?? 99) }))
              .sort((a,b)=> (a.seat??99) - (b.seat??99));

            const humans = roster.length;
            const practice = (humans < 4);

            // 32-bit seed
            const seed = (Math.floor(Math.random() * 0x100000000) >>> 0);
            let teacherSid = null;
            if (!practice && humans > 0){
              const idx = (seed >>> 0) % humans;
              teacherSid = roster[idx]?.sid ?? null;
            }

            skStartPayload = {
              startedAt: now(),
              seed,
              practice,
              teacherSid,
              serverAuthority:true,
              roster
            };
            this.sk={startPayload:skStartPayload,engine:createTokki(roster,practice,skStartPayload.startedAt,teacherSid),disconnectTimers:new Map(),departed:new Set()};
          }catch(_){
            // if anything goes wrong, keep null and rely on client-side lobby fallback (dev only)
            skStartPayload = null;
            this._send(ws,"system",{text:"수학토끼 서버 엔진 시작 실패"});return;
          }
        }
        if (this.meta.mode === "backrooms3d"){
          try{
            const cpuUid = this._cpuUid();
            const roster = Array.from(this.users.entries())
              .filter(([uid])=> String(uid) !== String(cpuUid))
              .map(([uid, u])=>({ sid: String(uid), nick: safeNick(u?.nick), seat: Number(u?.seat ?? 99), isHost: !!u?.isHost }))
              .sort((a,b)=> (a.seat??99) - (b.seat??99) || String(a.sid).localeCompare(String(b.sid)));
            const seed = (Math.floor(Math.random() * 0x100000000) >>> 0);
            const startedAt = now();
            const payload = buildBackroomsStartPayload(roster, seed, startedAt);
            payload.serverObjectives=true;
            this.br.startPayload = payload;
            this.br.objectives = new BackroomsObjectives(payload);
            this.br.objectiveTimer=null;
            this.br.latestStates = {};
            this.br.latestWorld = null;
            this.br.latestChat = [];
            this.br.ending = false;
            this.br.catchCooldown = {};
            clearTimeout(this.br.clockTimer);this.br.caughtCounts = {};this.br.catchDeadlines={};this.br.captureRecords={};this.br.layoutGrid=null;this.br.latestWorldAt=0;
          }catch(error){console.error('Backrooms initialization',error);this._resetMatchState(true);this._send(ws,'system',{text:'백룸 서버 엔진 시작 실패. 다시 시작해 주세요.'});return;}
        }

        if(this.meta.mode==='mathfront'){
          const roster=Array.from(this.users.entries()).filter(([id])=>id!==this._cpuUid()).map(([sid,u])=>({sid:String(sid),nick:safeNick(u.nick),seat:u.seat,team:u.team==='red'?'red':'blue'})).sort((a,b)=>a.seat-b.seat);
          if(roster.length>8||roster.length<2||roster.length%2)return;
          const stamp=now(),seed=Math.floor(Math.random()*0xffffffff);
          this.mf={roster,host:'server',engine:new MathfrontEngine(roster,stamp,seed),latest:null};
          this.mf.startPayload={mode:'mathfront',serverRelease:'20261216-mf-authority1',serverAuthority:true,roster,host:'server',seed,startedAt:stamp,serverNow:stamp,remainingMs:180000,endsAt:stamp+180000,matchId:'mf:'+stamp+':'+seed};
          this.mf.endTimer=setTimeout(()=>this._finishMathfront(),180000);
        }
        if(this.meta.mode==='jellyrun'){
          const roster=Array.from(this.users.entries()).filter(([id])=>id!==this._cpuUid()).map(([sid,u])=>({sid:String(sid),nick:safeNick(u.nick),seat:u.seat})).sort((a,b)=>a.seat-b.seat);
          if(roster.length>8||roster.length<2)return;
          const stamp=now(),seed=Math.floor(Math.random()*0xffffffff);
          this.jr={roster,engine:new JellyEngine(roster,seed,stamp),tickTimer:null,ended:false,startPayload:{mode:'jellyrun',serverAuthority:true,roster,seed,startedAt:stamp,serverNow:stamp,matchId:'jr:'+stamp+':'+seed}};
        }
        if(this.meta.mode==='malrang'){
          const roster=Array.from(this.users,([sid,u])=>({sid:String(sid),nick:safeNick(u.nick)}));
          this.ml=createMalrang(roster,"server");this.ml.mode=this.meta.malrangMode==='hard'?'hard':'normal';
          const match=this.ml;match.timer=setTimeout(()=>{if(this.ml===match&&!match.go&&!match.ended)this._finishMalrang(null,'참가자 연결 시간 초과');},25000);
        }
        this.meta.phase = "playing";
        this._guardActiveMatch();
        if(this.mx?.engine&&['mathexplorer','math-explorer'].includes(this.meta.mode))this._startExplorer();
        if(this.meta.mode==='mathfront')this._startMathfront();
        if(this.meta.mode==='jellyrun')this._startJelly();
        if(this.meta.mode==='suhaktokki')this._startTokki();
        if(this.meta.mode==='backrooms3d'){this._scheduleBackroomsClock();this._startBackroomsObjectives();}
        if(this.meta.mode==='togester')this._startTogester();
        if(['dungeonwarden'].includes(this.meta.mode))this._startDungeon();
        if(SERVER_MODES.has(this.meta.mode))this._startAuthority();
        this.meta.status = "playing";
        this._scheduleLobbyUpdate();
        if(this.meta.mode==='malrang'){this._broadcast('started',{mode:'malrang',startPayload:malrangPublic(this.ml),protocolVersion:PROTOCOL_VERSION});}
        else if(this.meta.mode==='mathfront'){this._broadcast('started',{mode:'mathfront',startPayload:this.mf.startPayload,protocolVersion:PROTOCOL_VERSION});}else if(this.meta.mode==='jellyrun'){this._broadcast('started',{mode:'jellyrun',startPayload:this.jr.startPayload,protocolVersion:PROTOCOL_VERSION});}else if (this.meta.mode === "suhaktokki"){
          this._broadcast("started", { mode: this.meta.mode, startPayload: skStartPayload, protocolVersion:PROTOCOL_VERSION, nativeStateRelay:true });
        } else if (this.meta.mode === "mathexplorer" || this.meta.mode === "math-explorer"){
          this._broadcast("started", { mode: this.meta.mode, startPayload: mxStartPayload, protocolVersion:PROTOCOL_VERSION, nativeStateRelay:true });
        } else if (this.meta.mode === "backrooms3d"){
          this._broadcast("started", { mode: this.meta.mode, startPayload: this.br && this.br.startPayload, protocolVersion:PROTOCOL_VERSION, nativeStateRelay:true });
        } else {
          this._broadcast("started", { mode: this.meta.mode, stackMode:this.meta.stackMode||"items",
        dungeonMode:this.meta.dungeonMode||"arena", protocolVersion:PROTOCOL_VERSION, nativeStateRelay:true });
        }

        // SnakeTail: start 3-minute round timer (server is source of truth)
        if (this.meta.mode === "snaketail"){
          this._startSnake();
        }

        if(this.meta.mode==="geumchikeo")this._startForbiddenRound();

        // Soccer: 2-minute match init (server builds roster + teams, owns timer/score)
        if (this.meta.mode === "soccer"){
          try{this._initSoccer();}catch(error){console.error('Soccer initialization',error);this._broadcast('system',{text:'수학축구 서버 초기화 실패. 다시 시작해 주세요.'});this._endAndBackToLobby(0);return;}
        }

        // DrawAnswer: start 5-question session (2 minutes each)
        if (this.meta.mode === "drawanswer"){
          try{this._daStartGame();}catch(error){console.error('DrawAnswer initialization',error);this._broadcast('system',{text:'그림맞추기 초기화 실패. 다시 시작해 주세요.'});this._endAndBackToLobby(0);return;}
        }

        // Duel tournament is server-authoritative.
        if (isDuelMode(this.meta.mode)){
          this._startTournament();
        }

        this._broadcast("room_state", this._snapshot());
        return;
      }

      if(SERVER_MODES.has(this.meta.mode)){
        if(this.meta.phase!=='playing'||!uid||this.userSockets.get(uid)!==ws||!this.authority)return;
        const r=this.authority,stamp=now();
        if(r.mode==='starpaint'){
          if(t==='pb_sync'&&r.member(uid)){if(d.loaded===true)r.ready(uid,stamp);if(r.isReady()&&r.allowSync(uid,stamp)){const p=r.packet(stamp,true);this._send(ws,p.type,p.data);}}
          else if(t==='pb_input'){const result=r.input(uid,d.input,stamp,this.meta.ownerUserId);if(result&&typeof result==='object')this._send(ws,'pb_quiz',result);}
          return;
        }
        if((r.mode==='bloomshot'&&t==='bs_sync')||(r.mode==='waterblast'&&t==='wb_sync')){
          if(!r.member(uid))return;
          if(r.mode==='waterblast')r.ready(uid,stamp);
          if(r.isReady()&&r.allowSync(uid,stamp)){const packet=r.packet(stamp,true);this._send(ws,packet.type,packet.data);}return;
        }
        if((r.mode==='bloomshot'&&t==='bs_input')||(r.mode==='waterblast'&&t==='wb_input')){
          r.input(uid,d.input,stamp,this.meta.ownerUserId);return;
        }
        // No legacy game-state relays or client result packets can change these matches.
        return;
      }

      if(['dw_sync','dw_input','dw_command'].includes(t)){
        if(!['dungeonwarden'].includes(this.meta.mode)||this.meta.phase!=='playing'||!this.users.has(uid)||this.userSockets.get(uid)!==ws||!this.dw)return;
        if(t==='dw_sync'){const stamp=now(),syncs=this.dw.syncBySocket||(this.dw.syncBySocket=new WeakMap()),previous=syncs.get(ws);if(previous!==undefined&&stamp-previous<250)return;syncs.set(ws,stamp);const player=this.dw.game.entities.find(e=>e.id===uid);if(player)player.bot=false;if(!this._send(ws,'dw_packet',{packet:this.dw.packet(uid,true)}))this.dw.encoders.delete(uid);}
        if(t==='dw_input'){const input=d.input||{};this.dw.input(uid,{mx:input.mx,my:input.my,aimX:input.aimX,aimY:input.aimY,attack:!!input.attack,special:!!input.special,sprint:!!input.sprint,block:!!input.block});}
        if(t==='dw_command'){const c=d.command||{},allowed=['interact','answer','drop','swap','clone','attack','spawn','follow','place','fillRoom','startRaid','possess','bossSkill','order'];if(!allowed.includes(c.action))return;const clean={};for(const k of ['action','target','targetId','slot','room','type','tier','x','y','aimX','aimY','skill','answer','entity','special','id'])if(c[k]===null||['string','number','boolean'].includes(typeof c[k]))clean[k]=typeof c[k]==='string'?c[k].slice(0,100):c[k];delete clean.id;this.dw.command(uid,clean);}return;
      }
      if(['ml_sync','ml_loaded','ml_input','ml_world','ml_forfeit'].includes(t)){
        const m=this.ml;if(this.meta.mode!=='malrang'||this.meta.phase!=='playing'||!m||m.ended||this.userSockets.get(uid)!==ws||!m.roster.some(p=>p.sid===String(uid)))return;
        if(t==='ml_forfeit'){this._malrangLeave(uid);return;}
        if(t==='ml_sync'){const stamp=now();if(ws._mlSyncAt!==undefined&&stamp-ws._mlSyncAt<250)return;ws._mlSyncAt=stamp;this._send(ws,'ml_start',malrangPublic(m));if(m.go){this._send(ws,'ml_go',{matchId:m.matchId,remainingMs:m.endsAt?Math.max(0,m.endsAt-now()):null,wireVersion:m.wireVersion||1});if(m.latest)this._send(ws,'ml_world',m.latest);}return;}
        if(d?.matchId!==m.matchId)return;
        if(t==='ml_loaded'){m.ready.add(String(uid));if(d.wireVersion===2)m.compactReady.add(String(uid));if(!m.go&&m.roster.every(p=>m.ready.has(p.sid)||m.left?.has(p.sid))){m.go=true;m.wireVersion=2;clearTimeout(m.timer);this._startMalrangEngine(m);if(m.mode==='hard'){m.endsAt=now()+180000;m.timer=setTimeout(()=>{if(this.ml===m)this._finishMalrang(null,'3분 안에 완성한 참가자가 없습니다.');},180000);}this._broadcast('ml_go',{matchId:m.matchId,remainingMs:m.endsAt?180000:null,wireVersion:m.wireVersion});}return;}
        if(!m.go)return;
        if(m.endsAt&&now()>=m.endsAt){this._finishMalrang(null,'3분 안에 완성한 참가자가 없습니다.');return;}
        if(t==='ml_input'){
          if(m.left?.has(String(uid)))return;
          const input=cleanMalrangInput(d);if(!input)return;
          const stamp=now();const rate=m.rates.get(uid)||{move:0,window:stamp,count:0};if(stamp-rate.window>=1000){rate.window=stamp;rate.count=0;}if(rate.count>=100&&['move','down'].includes(input.kind))return;if(input.kind==='move'){const b=rate.moveBucket||{tokens:8,at:stamp};b.tokens=Math.min(8,b.tokens+Math.max(0,stamp-b.at)/25);b.at=stamp;rate.moveBucket=b;m.rates.set(uid,rate);if(b.tokens<1)return;b.tokens-=1;}rate.count++;m.rates.set(uid,rate);
          m.engine?.input(String(uid),input);return;
        }
        // World and winner are generated exclusively by the Worker.
        return;
      }
      // ----- SuhakTokki relay (generic packet) -----
      if (t === "sk_msg"){
        if (this.meta.phase !== "playing") return;
        if (this.meta.mode !== "suhaktokki" && this.meta.mode !== "geumchikeo") return;
        const inner = (d && d.msg && typeof d.msg === "object") ? d.msg : {};
        if(this.meta.mode==="geumchikeo"){this._handleForbidden(uid,ws,inner);return;}
        if(!uid||!this.users.has(uid)||JSON.stringify(inner).length>180000)return;
        const sk=this.sk;if(!sk?.engine||sk.ended||sk.departed.has(String(uid)))return;
        if(inner.sessionId!=null&&String(inner.sessionId)!==String(uid))return;
        if(inner.t==='join'){clearTimeout(sk.disconnectTimers.get(String(uid)));sk.disconnectTimers.delete(String(uid));}
        const accepted=sk.engine.command(String(uid),{...inner,nick:safeNick(this.users.get(uid)?.nick)},now());
        if(accepted&&inner.t==='leave')sk.departed.add(String(uid));
        this._flushTokki();return;
      }
      // Only the server engine can end a SuhakTokki match.
      if(t==='sk_over')return;

      // Geumchikeo shares sk_msg for its realtime packets, but has its own end signal.
      if (t === "gk_over"){
        if (this.meta.mode !== "geumchikeo" || this.meta.phase !== "playing") return;
        if(d.reason==="quit"&&this.gk){this.gk.exit(uid,now());this._publishForbidden();}
        return;
      }

      // MathExplorer is host-authoritative; closing one embedded game while
      // leaving the room in `playing` would strand the remaining clients.
      if (t === "mx_over"){
        if ((this.meta.mode !== "mathexplorer" && this.meta.mode !== "math-explorer") || this.meta.phase !== "playing") return;
        if(!uid||!this.users.has(uid))return;
        // Only the current simulation host can terminate the shared game. A guest's
        // in-game exit must not tear down everybody else's match.
        if(this.mx?.engine){this.mx.engine.leave(String(uid));this.mx.exited.add(uid);delete this.mx.latestStates[uid];this._broadcast('mx_msg',{msg:{kind:'peer_left',from:'server',sid:String(uid)}});this._flushExplorer(true);return;}
        return;
      }

      // ----- MathExplorer relay (generic packet) -----
      if (t === "mx_msg") {
        if (this.meta.phase !== "playing") return;
        if (this.meta.mode !== "mathexplorer" && this.meta.mode !== "math-explorer") return;
        if(!uid||!this.users.has(uid)||this.mx?.exited?.has(uid))return;
        const inner = (d && d.msg && typeof d.msg === "object") ? d.msg : {};
        let kind = String(inner.kind||inner.t||"");
        if (kind === "mx_chat" || kind === "chat_msg") kind = "chat";

        if(this.mx?.engine){
          const e=this.mx.engine;if(JSON.stringify(inner).length>4000)return;
          if(kind==='chat'){const text=String(inner.text||'').slice(0,300);if(text)this._broadcast('mx_msg',{msg:{kind:'chat',from:String(uid),nick:safeNick(this.users.get(uid)?.nick),text,id:String(inner.id||'').slice(0,100)}});return;}
          if(inner.matchId!==this.mx.startPayload.matchId)return;
          if(kind==='server_sync'){const stamp=now();if(ws._mxSyncAt&&stamp-ws._mxSyncAt<300)return;ws._mxSyncAt=stamp;this._syncExplorer(ws,String(uid));return;}
          if(e.input(String(uid),{...inner,kind},now())){if(kind!=='input')this._flushExplorer(true);}else if(kind!=='input')this._syncExplorer(ws,String(uid));return;
        }
        return;
      }

      // ----- Backrooms3d relay (generic packet) -----
      if(t==='jr_sync'){this._syncJelly(ws,uid);return;}
      if(t==='jr_msg'){
        const jr=this.jr,m=d?.msg;if(this.meta.mode!=='jellyrun'||this.meta.phase!=='playing'||!jr?.engine||jr.ended||!this.users.has(uid)||!m||typeof m!=='object'||m.matchId!==jr.startPayload.matchId||!['state','finish','fell','crown'].includes(m.kind))return;
        jr.engine.input(String(uid),m,now());if(m.kind!=='state')this._flushJelly();return;
      }
      if(t==='mf_sync'){this._syncMathfront(ws,uid);return;}
      if(t==='mf_msg'){
        const mf=this.mf,m=d?.msg;if(this.meta.mode!=='mathfront'||this.meta.phase!=='playing'||!mf?.engine||mf.ended||!this.users.has(uid)||!m||typeof m!=='object'||JSON.stringify(m).length>16000||m.matchId!==mf.startPayload.matchId)return;
        // Only input is accepted. Client damage, status, world, and victory packets are never relayed.
        const accepted=mf.engine.input(String(uid),m,now());if(m.kind==='fire'&&!accepted){const a=mf.engine.actors.get(String(uid));if(a)this._send(ws,'mf_msg',{msg:{kind:'ammo_sync',from:'server',matchId:mf.startPayload.matchId,ammo:a.ammo,shotSeq:m.shotSeq,weaponId:a.weaponId}});}this._flushMathfront();return;
      }
      if (t === "br_msg") {
        if (this.meta.mode !== "backrooms3d" || this.meta.phase !== "playing") return;
        const inner = (d && d.msg && typeof d.msg === "object") ? d.msg : {};
        let kind = String(inner.kind || inner.t || "");
        if(!uid||!this.users.has(uid)||!this.br?.startPayload||this.br.ending||JSON.stringify(inner).length>180000)return;
        const obj=this.br.objectives;
        if(obj){
          if(kind==='world_req'){const stamp=now();if(ws._brSyncAt!==undefined&&stamp-ws._brSyncAt<250)return;ws._brSyncAt=stamp;if(this.br.captureRecords?.[uid])this._send(ws,'br_msg',{msg:{kind:'capture_sync',from:'server',record:this._backroomsCaptureRecord(uid)}});if(this.br.latestWorld)this._send(ws,'br_msg',{msg:{...this.br.latestWorld,from:'server'}});this._send(ws,'br_msg',{msg:obj.snapshot(now())});return;}
          if(['key_pickup','exit_unlock_request','cage_unlock_request','cage_toggle','cage_quiz','cage_answer','key_transfer_request','rabbit_escaped','shelf_topple'].includes(kind)){
            obj.action(String(uid),inner,this.br.latestStates,now());this._flushBackroomsObjectives();return;
          }
          if(['game_end','carrot_buff','caught','caught_reset','key_transfer','helper_state','world','props_state','world_patch'].includes(kind))return;
          if(kind==='world_patch'){if(!Array.isArray(inner.shelves))return;Object.keys(inner).forEach(k=>{if(!['kind','shelves','ts'].includes(k))delete inner[k];});}
          if(kind==='leave'){obj.leave(String(uid));delete this.br.latestStates[uid];this._broadcast('br_msg',{msg:{kind:'peer_left',from:'server',sid:String(uid)}});this._flushBackroomsObjectives();return;}
        }
        if(kind==='world_req'){if(this.br.captureRecords?.[uid])this._send(ws,'br_msg',{msg:{kind:'capture_sync',from:'server',record:this._backroomsCaptureRecord(uid)}});if(this.br.latestWorld){this._send(ws,'br_msg',{msg:{...this.br.latestWorld,from:'server'}});return;}}
        // 포획은 아래 최신 위치 기반 서버 판정만 허용한다.
        if (kind === "caught" || kind === "caught_reset" || kind === "key_transfer") return;
        if (kind === "key_transfer_request") {
          const target=String(inner.target||'');
          const states=this.br?.latestStates||{};
          const giver=states[String(uid)],receiver=states[target];
          const roles=this.br?.startPayload?.roles||{};
          const stamp=now();
          if(target===String(uid)||!this.users.has(target)||!giver||!receiver) return;
          if(roles[String(uid)]?.role!=='rabbit'||roles[target]?.role!=='rabbit') return;
          if(!giver.hasKey||receiver.hasKey||giver.ghost||giver.trapped||receiver.ghost||receiver.trapped) return;
          if(stamp-Number(giver._serverAt||0)>1500||stamp-Number(receiver._serverAt||0)>1500) return;
          if(Math.hypot(giver.x-receiver.x,giver.z-receiver.z)>3.2) return;
          if(stamp-Number(this.br.keyTransferAt||0)<1200) return;
          this.br.keyTransferAt=stamp;
          giver.hasKey=false;receiver.hasKey=true;
          this._broadcast('br_msg',{msg:{kind:'key_transfer',giver:String(uid),target,from:'server'}});
          return;
        }

        if(kind==='state'&&obj){const prior=this.br.latestStates[String(uid)];const seq=Number(inner.seq);if(prior&&Number.isSafeInteger(seq)&&seq>0&&seq<=Number(prior.seq||0))return;}
        if (kind === "state" || kind === "world") {
          const lim = this._relayLimiter.get(uid) || { duelTs:0, tgTs:0, stTs:0, skTs:0, mxTs:0, mxWorldTs:0, brTs:0, brWorldTs:0 };
          const n = now();
          if (kind === "state") {
            // Preserve short bursts after a WebSocket stall, at the same sustained rate.
            const bucket=lim.brStateBucket||{tokens:8,at:n};
            bucket.tokens=Math.min(8,bucket.tokens+Math.max(0,n-bucket.at)/40);
            bucket.at=n;lim.brStateBucket=bucket;
            this._relayLimiter.set(uid,lim);
            if(bucket.tokens<1)return;
            bucket.tokens-=1;
          } else {
            if (n - (lim.brWorldTs||0) < 90) return;
            lim.brWorldTs = n;
          }
          this._relayLimiter.set(uid, lim);
        }

        const sender = this.users.get(uid);
        const senderSeat = Number(sender?.seat ?? 99);
        const isAuthoritativeSender = uid===this.meta.ownerUserId && !!sender?.isHost;
        if ((kind === "world" || kind === "caught" || kind === "game_end") && !isAuthoritativeSender) {
          return;
        }

        const startRole = String(this.br?.startPayload?.roles?.[String(uid)]?.role ||
          (String(this.br?.startPayload?.monsterSid||'')===String(uid) ? 'monster' : 'rabbit'));
        const cleanInner = kind === 'state' ? Object.assign({}, inner, {
          x:clampNumber(inner.x,-220,220),y:clampNumber(inner.y,-4,20),z:clampNumber(inner.z,-220,220),
          yaw:clampNumber(inner.yaw,-Math.PI*4,Math.PI*4),vx:clampNumber(inner.vx,-30,30),vz:clampNumber(inner.vz,-30,30),
          seq:Math.max(0,Math.floor(Number(inner.seq)||0)),hasKey:!!inner.hasKey,ghost:!!inner.ghost,trapped:!!inner.trapped,
          caught:Math.max(0,Math.min(2,Math.floor(Number(inner.caught)||0))),role:startRole
        }) : inner;

        try{
          if (!this.br) this.br = { startPayload:null, latestStates:{}, latestWorld:null, latestChat:[], ending:false, catchCooldown:{}, caughtCounts:{} };
          if (kind === "game_end" && this.br.ending) return;
          if (kind === "leave") {
            if (this.br.latestStates) delete this.br.latestStates[String(uid)];
          } else if (kind === "state") {
            const count=this.br.caughtCounts?.[String(uid)];
            if(obj){if(obj.departed.has(String(uid)))return;const prev=this.br.latestStates[String(uid)];if(prev&&cleanInner.seq&&cleanInner.seq<=Number(prev.seq||0))return;cleanInner.hasKey=obj.held===String(uid);cleanInner.trapped=obj.trapped.has(String(uid));cleanInner.ghost=Number(count||0)>=2;cleanInner.caught=Number(count||0);}
            if(count!==undefined){
              if(cleanInner.caught!==count){
                cleanInner.trapped=obj?obj.trapped.has(String(uid)):!!this.br.latestStates[String(uid)]?.trapped;
                cleanInner.hasKey=!!this.br.latestStates[String(uid)]?.hasKey;
              }
              cleanInner.caught=count;cleanInner.ghost=count>=2;
            }
            this.br.latestStates[String(uid)] = Object.assign({}, cleanInner, { from:String(uid), _serverAt:now() });
            this._checkBackroomsCatches();
            const accepted=this.br.latestStates[String(uid)];
            for(const field of ['caught','trapped','ghost','hasKey'])cleanInner[field]=accepted[field];
          } else if (kind === "world") {
            const stamp=now();
            // Human capture ledger is not sourced from the compatibility host.
            const cleanCaptures=Array.isArray(inner.captures)?inner.captures.filter(rec=>String(rec?.target||'').startsWith('ai-rabbit-')):[];
            this.br.latestWorld = obj?{kind:"world",shelves:inner.shelves,pushables:inner.pushables,captures:[],from:String(uid),clientTs:inner.ts,ts:stamp}:Object.assign({}, inner, { captures:cleanCaptures, from:String(uid), clientTs:inner.ts, ts:stamp });
          } else if (kind === "chat") {
            this.br.latestChat.push(Object.assign({}, inner, { from:String(uid) }));
            if (this.br.latestChat.length > 30) this.br.latestChat = this.br.latestChat.slice(-30);
          } else if (kind === "game_end") {
            this.br.ending = true;
          }
        }catch(_){ }

        const out = Object.assign({}, kind==='world'?this.br.latestWorld:cleanInner, { from: String(uid), seat: Number(this.users.get(uid)?.seat ?? -1), nick: safeNick(this.users.get(uid)?.nick || "") });
        this._broadcast("br_msg", { msg: out });
        // If the authoritative room host closes Backrooms while staying in the
        // outer room, nobody else can publish world snapshots. End cleanly
        // instead of leaving the remaining players in a frozen match.
        if (kind === "leave" && isAuthoritativeSender && !obj) this._endAndBackToLobby(300);
        if (kind === "game_end"){clearTimeout(this.br.clockTimer);this.br.clockTimer=null;this._endAndBackToLobby(3000);}
        return;
      }

      // ----- DrawAnswer (Pictionary-like) -----
      if (t === "da_enter"){
        if (this.meta.mode !== "drawanswer" || this.meta.phase !== "playing") return;
        if (!this.da || !this.da.active) return;
        if (!this.da.inGame) this.da.inGame = {};
        this.da.inGame[uid] = true;
        // (선택) 사용자가 게임 화면을 다시 열었을 때, 진행중인 세션에 복귀할 수 있게 order/score에 추가
        try{
          if (Array.isArray(this.da.order) && !this.da.order.includes(uid)){
            this.da.order.push(uid);
          }
          if (!this.da.scores) this.da.scores = {};
          if (!this.da.scores[uid]){
            const nn = this.users.get(uid)?.nick || 'Player';
            this.da.scores[uid] = { score:0, streak:0, nick: nn };
          }
        }catch(_){ }
        return;
      }

      if (t === "da_exit"){
        if (this.meta.mode !== "drawanswer" || this.meta.phase !== "playing") return;
        if (!this.da || !this.da.active) return;
        if (!this.da.inGame) this.da.inGame = {};
        if (this.da.inGame[uid] === false) return;
        this.da.inGame[uid] = false;

        // 채팅에 "나감" 표기 (요청)
        try{
          const nn = this.users.get(uid)?.nick || 'Player';
          this._broadcast('da_chat', { system:true, text: `${nn} 나감`, ts: now() });
        }catch(_){ }

        // 방을 나가지 않았더라도 "게임"에서는 이탈로 처리
        try{ this._daOnLeave(uid); }catch(_){ }
        return;
      }

      if (t === "da_sync"){
        if (this.meta.mode !== "drawanswer"||!this.da?.active) return;
        if(this.da.endAt<=now())this._daOnTimeout(this.da._roundToken);
        if(!this.da.active)return;
        const stamp=now(),previous=this.da.syncBySocket?.get(ws);
        if(previous!==undefined&&stamp-previous<750)return;
        (this.da.syncBySocket??=new WeakMap()).set(ws,stamp);
        this._sendDaSync(ws, uid);
        return;
      }

      if (t === "da_draw"){
        if (this.meta.mode !== "drawanswer" || this.meta.phase !== "playing") return;
        if (!this.da?.active || uid !== this.da.drawerUid || (d.round!=null&&Number(d.round)!==this.da.round)) return;
        // A reliable WebSocket can deliver multiple legitimate 50ms drawing
        // batches together after a temporary stall. A strict arrival-spacing
        // gate drops real strokes. Preserve ordered bursts while retaining
        // the former sustained limit (~28.6 batches/s) and bounded work.
        const lim = this._relayLimiter.get(uid) || {};
        const n = now();
        const credit = Math.min(12, (lim.daCredit ?? 12) + Math.max(0, n - (lim.daTs ?? n)) / 35);
        lim.daTs = n;
        lim.daCredit = credit;
        this._relayLimiter.set(uid, lim);
        if (credit < 1) return;
        lim.daCredit -= 1;

        const segs = (Array.isArray(d.segs) ? d.segs : []).slice(0,120).filter(s=>Array.isArray(s)&&s.length===4&&s.every(Number.isFinite)).map(s=>s.map(v=>Math.max(0,Math.min(1,v))));
        if (!segs.length) return;
        const c = String(d.c || "#000000").slice(0, 20);
        const w = Math.max(1, Math.min(24, Number(d.w||5)));

        // Retain bounded geometry for reconnect; no second copy of the segment array.
        daAppendStroke(this.da,segs,c,w);
        const draw={segs,c,w,round:this.da.round};
        let wire;
        for(const [sid,sock] of this.userSockets)if(sid!==uid&&hasOpenTransport(sock)){
          wire??=JSON.stringify({t:"da_draw",d:draw});this._send(sock,"da_draw",draw,wire);
        }
        return;
      }

      if (t === "da_clear"){
        if (this.meta.mode !== "drawanswer" || this.meta.phase !== "playing") return;
        if (!this.da?.active || uid !== this.da.drawerUid || (d.round!=null&&Number(d.round)!==this.da.round)) return;
        this.da.ops=[];this.da.segmentCount=0;
        const clear={round:this.da.round};let wire;
        for(const [sid,sock] of this.userSockets)if(sid!==uid&&hasOpenTransport(sock)){
          wire??=JSON.stringify({t:"da_clear",d:clear});this._send(sock,"da_clear",clear,wire);
        }
        return;
      }

      if (t === "da_chat"){
        if (this.meta.mode !== "drawanswer" || this.meta.phase !== "playing") return;
        const u = this.users.get(uid);
        if (!u) return;
        const text = String(d.text||"").slice(0, 120);
        if (!text.trim()) return;
        // broadcast chat first (UI responsiveness)
        this._broadcast("da_chat", { nick: u.nick, text, ts: now() });
        try{ this._daHandleGuess(uid, u.nick, text); }catch(_){ }
        return;
      }

      // Native shared puzzle/item authority. Legacy host world packets are never applied.
      if(this.meta.mode==='togester'&&t.startsWith('tg_')){if(this.meta.phase==='playing'&&this.tg.engine)this._handleTogester(t,d,uid,ws);return;}
      // SnakeTail: clients submit input only, not positions, food, growth or deaths.
      if (['st_sync','st_input','st_leave','st_state','st_eat','st_spawn','st_event','st_over'].includes(t)){
        if(this.meta.mode!=="snaketail"||this.meta.phase!=="playing"||this.st.ended||!this.st.engine||!uid||this.userSockets.get(uid)!==ws)return;
        const e=this.st.engine,stamp=now();
        if(t==='st_sync'){
          const lim=this._relayLimiter.get(uid)||{};if(stamp-(lim.stSync||0)<500)return;lim.stSync=stamp;this._relayLimiter.set(uid,lim);
          e.load(uid,stamp);this._syncSnake(ws,uid);if(e.startedAt&&!this.st.startedAt){this.st.startedAt=e.startedAt;this._broadcast('st_timer',{startTs:e.startedAt,durationMs:e.duration,serverNow:stamp});}
        }else if(t==='st_input')e.input(uid,d,stamp);
        else if(t==='st_leave'){e.leave(uid,stamp);this._publishSnake(stamp);}
        return;
      }

      // ----- Soccer relay (soccer) -----
      if (t === "sc_math_submit"){
        if(this.meta.mode!=="soccer"||this.meta.phase!=="playing"||!this.sc||this.sc.over)return;
        const round=this.sc.round;
        const incomingRoundId=String(d.roundId||"");
        const sendMathAck=(accepted,reason,scoreOverride=null)=>{
          try{
            const activeRound=this.sc?.round;
            const activeId=String(activeRound?.id||"");
            const ownScore=Math.max(0,Number(scoreOverride ?? activeRound?.submissions?.[uid]?.score ?? 0));
            this._send(ws,"sc_math_ack",{
              roundId:incomingRoundId||activeId,
              activeRoundId:activeId,
              accepted:!!accepted,
              reason:String(reason||""),
              score:ownScore,
              expectedQuestionIndex:ownScore,
              phase:String(this.sc?.phase||"idle"),
              serverNow:now()
            });
          }catch(_){ }
        };
        if(!round||incomingRoundId!==String(round.id||"")){
          sendMathAck(false,"round_mismatch");
          return;
        }
        if(this.sc.phase!=="quiz"){
          sendMathAck(false,"round_closed");
          return;
        }
        // Judge quiz answers against the authoritative server deadline. A small receive
        // grace lets an answer clicked just before zero survive ordinary network delay,
        // while answeredAt prevents the settle window itself from becoming extra solving time.
        const recvAt=now();
        const rawAnsweredAt=Number(d.answeredAt);
        const answeredAt=(Number.isFinite(rawAnsweredAt)&&rawAnsweredAt>0)?rawAnsweredAt:recvAt;
        if(recvAt>Number(round.endsAt||0)+350){sendMathAck(false,"recv_late");return;}
        if(answeredAt>Number(round.endsAt||0)+35){sendMathAck(false,"answer_late");return;}
        // The preparation window is not solving time. Keep only a tiny clock-tolerance
        // instead of the old 1s early allowance, otherwise a modified client can pre-answer.
        if(answeredAt<Number(round.beginsAt||0)-35){sendMathAck(false,"answer_early");return;}
        try{this._ensureSoccerPlayerRegistered(uid);}catch(_){ }
        if(!this.sc.players?.[uid]){sendMathAck(false,"player_missing");return;}
        const previous=Math.max(0,Number(round.submissions[uid]?.score||0));
        const team=String(this.sc.players?.[uid]?.team||round.submissions[uid]?.team||"");
        if(team!=="A"&&team!=="B"){sendMathAck(false,"team_missing",previous);return;}
        // Final packets only mark that the local UI reached the deadline; scoring is
        // server-authoritative and never trusts a client-provided cumulative score.
        if(d.final===true){sendMathAck(true,"final",previous);return;}
        if(d.questionIndex===null||d.questionIndex===undefined||d.answer===null||d.answer===undefined){
          sendMathAck(false,"bad_payload",previous);return;
        }
        const questionIndex=Number(d.questionIndex);
        const selectedAnswer=Number(d.answer);
        if(!Number.isInteger(questionIndex)||questionIndex<0||!Number.isInteger(selectedAnswer)){
          sendMathAck(false,"bad_payload",previous);return;
        }
        // A player can only solve the next unanswered deterministic question. If an
        // optimistic client ever gets ahead, the ACK tells it exactly which question
        // to restore instead of rejecting every subsequent answer for the whole round.
        if(questionIndex!==previous){sendMathAck(false,"sequence",previous);return;}
        const expected=this._soccerMathAnswer(round.seed,uid,questionIndex);
        if(!Number.isFinite(expected)||selectedAnswer!==expected){sendMathAck(false,"wrong",previous);return;}
        // Team is snapshotted with the earned point, so later disconnect expiry cannot
        // erase learning progress already earned in this round.
        const nextScore=previous+1;
        round.submissions[uid]={ score:nextScore, team };
        sendMathAck(true,"correct",nextScore);
        this._broadcastSoccerRoundProgress();
        return;
      }
      if(this.meta.mode==='soccer'&&['sc_ball','sc_goal','sc_stun','sc_over'].includes(t))return;
      if (t === "sc_pos"){
        if(this.meta.mode!=='soccer'||!this.sc?.engine||this.meta.phase!=='playing'||this.sc.phase!=='playing'||!this.sc.players[uid]||this.userSockets.get(uid)!==ws)return;
        const stamp=now(),lim=this._relayLimiter.get(uid)||{};
        if(stamp-(lim.scWindow||0)>=1000){lim.scWindow=stamp;lim.scCount=0;}
        if((lim.scCount||0)>=65)return;lim.scCount=(lim.scCount||0)+1;this._relayLimiter.set(uid,lim);
        this.sc.engine.input(uid,d,stamp);return;
      }

      if (t === "sc_time_ping"){
        if (this.meta.mode !== "soccer" || !this.sc) return;
        this._send(ws,"sc_time_pong",{clientSentAt:Number(d.clientSentAt||0),serverNow:now()});
        return;
      }

      if (t === "sc_sync"){
        if (this.meta.mode !== "soccer" || !this.sc || this.userSockets.get(uid)!==ws) return;
        const stamp=now(),lim=this._relayLimiter.get(uid)||{};if(lim.scSyncAt&&stamp-lim.scSyncAt<300)return;lim.scSyncAt=stamp;this._relayLimiter.set(uid,lim);
        try{ this._ensureSoccerPlayerRegistered(uid); }catch(_){ }
        this._sendSoccerState(ws);
        return;
      }

      // ----- Duel relay (spectate snapshots) -----
      if (t === "duel_state"){
        if(this.meta.phase!=="playing"||!this.tour?.current||![this.tour.current.a,this.tour.current.b].includes(uid))return;
        const cur=this.tour.current;if(this.tour.winners[cur.roundIdx][cur.matchIdx])return;
        const state=d.state||{};
        const lim = this._relayLimiter.get(uid) || { duelTs:0, tgTs:0 };
        const n = now();
        if (n - lim.duelTs < 70 && !state.dead && !state.over) return; // ~14fps cap
        lim.duelTs = n;
        this._relayLimiter.set(uid, lim);

        this._broadcast("duel_state", { sid: uid, state });
        return;
      }
      if (t === "duel_event"){
        const cur=this.tour?.current;
        if(this.meta.phase!=='playing'||!isDuelMode(this.meta.mode)||!cur||![cur.a,cur.b].includes(uid)||this.tour.winners[cur.roundIdx][cur.matchIdx])return;
        this._broadcast("duel_event", { sid: uid, event: d.event });
        return;
      }

      // duel over signals
      if (t === "duel_over" || t === "sg_over"){
        const cur=this.tour?.current,cpu=this._cpuUid();
        // A local CPU iframe is simulated by its human opponent. Only that opponent may report its loss.
        const cpuLoss=d.loserSid===cpu&&cur&&((cur.a===uid&&cur.b===cpu)||(cur.b===uid&&cur.a===cpu));
        this._onDuelOver(cpuLoss?cpu:uid);
        return;
      }
    };

    const close=(ev)=>{
      if(ev?.code===1000&&(ev.reason==='leave'||ev.reason==='client_leave'))ws._explicitRoomLeave=true;
      this._clearRoomHello(ws);
      const uid = this.sockets.get(ws);
      this.sockets.delete(ws);
      if (!uid||this._retired) return;

      // If this is an old socket that was replaced by a newer connection for the
      // same uid, its delayed close event must not tear down the fresh session.
      if (this.userSockets.get(uid) && this.userSockets.get(uid) !== ws) return;
      this.userSockets.delete(uid);
      // Last real transport: no engine-specific leave, score/result broadcast, AI or grace.
      // The single directory delete clears all room presence in one transaction.
      if(![...this.userSockets.values()].some(hasOpenTransport)){this._retireRoom();return;}

      // Soccer tolerates short network drops. Preserve seat/team/character and the
      // server player record for 8 seconds so the same uid can reconnect cleanly.
      if (this.meta.mode === "soccer" && this.meta.phase === "playing" && this.sc && !this.sc.over && !ws._explicitRoomLeave && this.userSockets.size>0){
        try{
          const disconnected=this.sc.players?.[uid];if(disconnected)disconnected._input=null;
          // If the player who was selected to take kickoff drops during RESULT or
          // COUNTDOWN, hand kickoff to another currently-connected teammate now.
          // Waiting until PLAYING would otherwise leave the ball attached to an
          // offline avatar for the opening moment of the round.
          if (String(this.sc.kickoffOwnerSid||"") === String(uid) &&
              (this.sc.phase === "result" || this.sc.phase === "countdown")){
            this._reassignSoccerKickoffOwner(uid);
            this._broadcastSoccerState();
          }

          // If the authoritative host disconnected, promote the lowest-seat player
          // who is still actually connected. Keeping the old host flag during the
          // reconnect grace would freeze ball physics for the whole grace window.
          if (uid === this.meta.ownerUserId){
            let bestUid="", bestSeat=999;
            for(const [pid,pu] of this.users.entries()){
              if(pid===uid || !this.userSockets.get(pid)) continue;
              const seat=Number(pu?.seat??99);
              if(seat<bestSeat){bestSeat=seat;bestUid=pid;}
            }
            if(bestUid) this.meta.ownerUserId=bestUid;
            this._applyHostFlags();
            this._broadcast("room_state", this._snapshot());
            this._broadcast("sc_roster", { players:this._buildSoccerRoster() });
          }
          const prior=this._soccerDisconnectTimers?.get(uid);
          if(prior) clearTimeout(prior);
          const timer=setTimeout(()=>{
            try{
              this._soccerDisconnectTimers.delete(uid);
              if(this.userSockets.get(uid)) return;
              this.users.delete(uid);
              this._presenceClear(uid,this.meta.roomId);
              if(this.sc?.players?.[uid]) delete this.sc.players[uid];
              this._recalcHost(); this._applyHostFlags();
              this._broadcast("sc_players", { players:this.sc?.players||{} });
              this._broadcast("sc_roster", { players:this._buildSoccerRoster() });
              this._broadcast("room_state", this._snapshot());
              this._scheduleLobbyUpdate();
              // Do not decide match viability from this one expiry in isolation.
              // With two near-simultaneous disconnects, the first expiry can
              // temporarily produce 3 players while the second grace window is still
              // pending; after both settle there may be a valid 2-player match.
              this._checkSoccerRosterViability();
            }catch(_){ }
          },8000);
          this._soccerDisconnectTimers.set(uid,timer);
          this._broadcast("system", { text:`${this.users.get(uid)?.nick||"플레이어"} 연결 복구 대기 중…`, ts:now() });
        }catch(_){ }
        return;
      }

      const removeDisconnected = ()=>{
      if(this.userSockets.has(uid))return;
      this._coopDisconnectTimers.delete(uid);
      this.authority?.disconnect(uid,now());
      const u = this.users.get(uid);
      if(this.meta.mode==='malrang'&&this.meta.phase==='playing'&&this.ml&&!this.ml.ended)this._malrangLeave(uid);
      this.users.delete(uid);
      this._presenceClear(uid,this.meta.roomId);

      this._recalcHost();
      this._applyHostFlags();

      if(this.dw){if(this.dw.game.masterId===uid){this._broadcast('result',{mode:this.meta.mode,done:true,reason:'던전마스터가 퇴장했습니다.'});this._stopDungeon();this._endAndBackToLobby(2000);}else this.dw.leave(uid);}
      // ---- transient per-game state cleanup (no persistence) ----
      // Make sure a leaving player does not remain in any server-side snapshots
      // (prevents ghost state and avoids leaving per-user records in memory).
      try{ this._relayLimiter.delete(uid); }catch(_){ }
      try{
        if (this.tg && this.tg.players && this.tg.players[uid]){
          this.tg.engine?.disconnect(uid,this.tg.players[uid]);
          delete this.tg.players[uid];
          this._scheduleTgBroadcast();
        }
      }catch(_){ }

      // Remove any temporary Togester floors owned by the leaving player
      try{
        const removed = [];
        for (const [fid, pl] of Object.entries((this.tg && this.tg.floors) ? this.tg.floors : {})){
          if (pl && String(pl.owner||'') === String(uid)){
            removed.push(fid);
            delete this.tg.floors[fid];
          }
        }
        if (removed.length){
          this._broadcast("tg_floor_remove", { owner: uid });
        }
      }catch(_){ }
      try{
        if (this.st){
          if (this.meta.mode === "snaketail" && this.meta.phase === "playing" && this.st.engine){
            this.st.engine.leave(uid,now());this._publishSnake(now());
          }
        }
      }catch(_){ }

      if(this.meta.mode==="geumchikeo"&&this.gk){this.gk.exit(uid,now());this._publishForbidden();}
      // Soccer: drop the leaver's tracked position and let everyone know the roster shrank.
      try{
        if (this.sc && this.sc.players && this.sc.players[uid]) delete this.sc.players[uid];
        if (this.meta.mode === "soccer" && this.meta.phase === "playing"){
          this._broadcast("sc_players", { players: this.sc.players || {} });
          this._broadcast("sc_roster", { players: this._buildSoccerRoster() });

          // 수학축구는 반드시 짝수(양 팀 동수)로만 진행되어야 하는 게임이다.
          // 경기 도중 누군가 나가서 인원이 홀수가 되거나 한쪽 팀이 아예
          // 없어지면(2명 미만) 그 즉시 현재 스코어 기준으로 경기를 종료한다
          // — 팀 밸런스가 깨진 채로 경기가 계속 진행되는 상황을 막는다.
          const cpu = this._cpuUid();
          let scHumanCount = 0;
          for (const pid of this.users.keys()){ if (pid !== cpu) scHumanCount++; }
          if (!this.sc.over && (scHumanCount < 2 || scHumanCount % 2 !== 0)){
            const sA = this.sc.score?.A||0, sB = this.sc.score?.B||0;
            const w = (sA > sB) ? "A" : (sB > sA) ? "B" : "draw";
            this._finishSoccer(w);
          }
        }
      }catch(_){ }

      if(this.meta.mode==='suhaktokki'&&this.meta.phase==='playing'&&this.sk?.engine){const sk=this.sk,sid=String(uid);clearTimeout(sk.disconnectTimers.get(sid));sk.disconnectTimers.delete(sid);sk.engine.leave(sid);sk.departed.add(sid);this._flushTokki();}
      // Backrooms3d: remove the cached avatar immediately. Without this cleanup,
      // reconnecting/late-joining clients receive a ghost player forever.
      try{
        if (this.br && this.br.latestStates) delete this.br.latestStates[String(uid)];
        if(this.meta.mode==='jellyrun'&&this.meta.phase==='playing'&&this.jr?.engine&&!this.jr.ended){this.jr.engine.leave(String(uid),now());this._flushJelly();}
        if(this.meta.mode==='mathfront'&&this.meta.phase==='playing'&&this.mf){const slot=this.mf.roster.find(p=>p.sid===String(uid));const changed=slot&&!slot.ai;if(slot)slot.ai=true;this.mf.engine?.offline(String(uid),true);if(changed)this._broadcast('mf_msg',{msg:{kind:'peer_left',from:'server',matchId:this.mf.startPayload?.matchId||'',sid:String(uid),host:'server'}});}
        if (this.meta.mode === "backrooms3d" && this.meta.phase === "playing"){
          this.br.objectives?.leave(String(uid));this._flushBackroomsObjectives();
          this._broadcast("br_msg", { msg:{ kind:"peer_left", from:"server", sid:String(uid), nick:safeNick(u?.nick || "") } });
        }
      }catch(_){ }

      // MathExplorer: remove departed peers from late-join snapshots and notify
      // the running clients so shared selection phases do not wait on ghosts.
      try{
        if (this.mx && this.mx.latestStates) delete this.mx.latestStates[String(uid)];
        if(this.mx?.engine&&this.meta.phase==='playing'){this.mx.engine.leave(String(uid));this._flushExplorer(true);}
        if ((this.meta.mode === "mathexplorer" || this.meta.mode === "math-explorer") && this.meta.phase === "playing"){
          this._broadcast("mx_msg", { msg:{ kind:"peer_left", from:"server", sid:String(uid), nick:safeNick(u?.nick || "") } });
        }
      }catch(_){ }

      // DrawAnswer: remove leaver from order/score; if drawer left, advance round
      try{
        if (this.meta.mode === "drawanswer" && this.meta.phase === "playing"){
          // In-game chat: announce leaving (so players see it in the drawanswer chat UI)
          try{
            const nn = (u && u.nick) ? u.nick : '누군가';
            this._broadcast('da_chat', { system:true, text: `${nn} 나감`, ts: now() });
          }catch(_){ }
          this._daOnLeave(uid);
        }
      }catch(_){ }



      // Tournament: if current player leaves, forfeit.
      if (this.meta.phase === "playing" && this.tour && this.tour.current){
        const cur = this.tour.current;
        if (uid === cur.a || uid === cur.b){
          const winner = (uid === cur.a) ? cur.b : cur.a;
          if (winner && this.users.has(winner)){
            this._finishCurrentMatch(winner, uid);
          } else {
            // no one left -> back to lobby
            this._endAndBackToLobby(0);
          }
        }
      }

      if(!this.userSockets.size){this._retireRoom();return;}

      this.meta.status = (this.meta.phase === "playing") ? "playing" : "waiting";
      this._scheduleLobbyUpdate();
      this._broadcast("room_state", this._snapshot());
      };
      const coopGrace = this.meta.phase==='playing' && (this.meta.mode==='backrooms3d'&&this.br?.objectives||['mathexplorer','math-explorer'].includes(this.meta.mode)&&this.mx?.engine||this.meta.mode==='suhaktokki'&&this.sk?.engine&&!this.sk.ended&&!this.sk.departed.has(String(uid))||this.meta.mode==='mathfront'&&this.mf?.engine&&!this.mf.ended||this.meta.mode==='dungeonwarden'&&this.dw&&!this.dw.game.result);
      if(coopGrace && !ws._explicitRoomLeave && this.userSockets.size>0){
        clearTimeout(this._coopDisconnectTimers.get(uid));
        this.mx?.engine?.inputs.delete(uid);
        if(this.meta.mode==='suhaktokki')this.sk.engine.pause(String(uid));
        if(this.meta.mode==='dungeonwarden')this.dw.pause(uid);
        if(this.meta.mode==='mathfront'){const mf=this.mf,slot=mf.roster.find(p=>p.sid===String(uid));if(slot)slot.ai=true;mf.engine.offline(String(uid),true);this._broadcast('mf_msg',{msg:{kind:'peer_left',from:'server',matchId:mf.startPayload.matchId,sid:String(uid),host:'server'}});}
        const old=this.br?.latestStates?.[uid];if(old)old._serverAt=0;
        if(this.meta.ownerUserId===uid){const next=[...this.users.entries()].filter(([id])=>this.userSockets.has(id)).sort((a,b)=>a[1].seat-b[1].seat)[0];if(next)this.meta.ownerUserId=next[0];this._applyHostFlags();this._broadcast('room_state',this._snapshot());}
        const timer=setTimeout(removeDisconnected,8000);this._coopDisconnectTimers.set(uid,timer);return;
      }
      removeDisconnected();
    };
    this._roomSocketHandlers.set(ws,{message,close});
    if(!this._hibernatingSockets){ws.addEventListener('message',message);ws.addEventListener('close',close);}
  }


  _resetMatchState(clearPresence=false){
    this._freezeMatchTimers();
    for(const pending of [this._coopDisconnectTimers,this._soccerDisconnectTimers]){
      for(const [id,timer] of pending){clearTimeout(timer);if(!this.userSockets.has(id)){this.users.delete(id);if(clearPresence)this._presenceClear(id,this.meta.roomId);}}
      pending.clear();
    }
    this._stopTokki();
    this._stopTogester();this._stopSnake();this._stopAuthority();this._stopMalrangEngine();this._stopDungeon();this._stopForbiddenRound();this._stopSoccerEngine();
    this.ml=null;this.mf=null;if(this.jr)clearInterval(this.jr.tickTimer);this.jr=null;
    this.tour=null;
    this.tg={players:{},floors:{},buttons:{},boxes:{},level:1,floorUsed:{},itemOwners:{},puzzle:null,lastBroadcast:0,timer:null};
    this.pb={state:null};
    this.st={players:{},foods:[],lastBroadcast:0,timer:null,startedAt:0,durationMs:180000,scores:{}};
    this.sc={players:{},ball:null,score:{A:0,B:0},over:false,lastPosBroadcastAt:0,posBroadcastTimer:null,phase:'idle',round:null,playedMs:0,playStartedAt:0,matchDurationMs:120000,timer:null,transitionTimer:null,kickoffOwnerSid:'',roundSerial:0};
    this.sk={startPayload:null};
    this.mx={startPayload:null,latestStates:{},latestWorld:null,latestPhase:null,latestEvent:null,lastActiveAt:0};
    this.br={startPayload:null,latestStates:{},latestWorld:null,latestChat:[],ending:false,catchCooldown:{},caughtCounts:{}};
    this.da={active:false,round:0,maxRounds:5,order:[],drawerIdx:0,drawerUid:'',word:'',endAt:0,timer:null,scores:{},ops:[]};
    this._relayLimiter.clear();
  }
  _resetTransientRoomState(keepMeta=false){
    this._resetMatchState();if(!keepMeta)this._clearRoomMeta();this._lastLobbyUpdateBody=null;
    this._metaReadyRoomId=null;this._metaLoadPromise=null;this._unclaimedDeadline=0;this._metaGeneration=(this._metaGeneration||0)+1;
    clearTimeout(this._lobbyUpdateTimer);this._lobbyUpdateTimer=null;
    clearTimeout(this._membershipRepairTimer);this._membershipRepairTimer=null;this._membershipPending?.clear();
    clearTimeout(this._backToLobbyTimer);this._backToLobbyTimer=null;
    for(const timer of this._helloTimers.values())clearTimeout(timer);this._helloTimers.clear();
    this.sockets.clear();this.userSockets.clear();this.users.clear();this._wired=new WeakSet();
    this._cpu={active:false};this.meta.phase='lobby';this.meta.status='waiting';this.meta.ownerUserId='';
    this._pendingCreator='';clearTimeout(this._creatorTimer);this._creatorTimer=null;
  }

  _roomIdFromPath(pathHint){
    if (!pathHint) return "";
    const m = String(pathHint).match(/^\/ws\/room\/([^/]+)$/);
    return m ? decodeURIComponent(m[1]) : "";
  }

  _rehydrateSocketsFromState(){
    try{
      const sockets = this.state.getWebSockets();
      let allExplicit=true;
      for (const ws of sockets){
        if(ws.readyState!==undefined&&ws.readyState!==1)continue;
        const att = wsGetAttachment(ws) || {};
        const uid = safeId(att.uid);
        if(uid&&typeof att.isHost!=="boolean")allExplicit=false;
        if(uid&&this.userSockets.has(uid)&&this.userSockets.get(uid)!==ws)continue;
        const nick = safeNick(att.nick || "");
        const seat = Number.isFinite(Number(att.seat)) ? Number(att.seat) : 99;
        const ready = !!att.ready;
        if(!this.meta.roomId&&att.roomId)this.meta.roomId=safeId(att.roomId);

        // Store a path hint so hello_room can resolve roomId if needed.
        // (Cloudflare does not expose the original request after hibernation.)
        if (!ws._pathHint) ws._pathHint = this.meta.roomId ? ("/ws/room/" + encodeURIComponent(this.meta.roomId)) : "";

        this.sockets.set(ws, uid || "");
        if (uid){
          this.userSockets.set(uid, ws);
          if (!this.users.has(uid)){
            this.users.set(uid, { nick, ready, seat, isHost:!!att.isHost,team:att.team==='red'?'red':'blue' });
            if(att.isHost&&!this.meta.ownerUserId)this.meta.ownerUserId=uid;
          } else {
            const u = this.users.get(uid);
            u.nick = nick;
            u.ready = ready;
            u.seat = u.seat ?? seat;
          }
        }
        this._wireSocket(ws);
        if(!uid)this._trackRoomHello(ws,Number(att.helloDeadline)||now()+12000);
      }
      if(this.meta.ownerUserId||this._metaReadyRoomId||!allExplicit){this._recalcHost();this._applyHostFlags();}
    }catch(_){}
  }

  _stopTogester(){if(this.tg?.engineTimer)clearInterval(this.tg.engineTimer);if(this.tg){this.tg.engineTimer=null;this.tg.engine=null;}}
  _startTogester(){
    const tg=this.tg;tg.level=1;tg.ended=false;tg.roster=new Set([...this.users.keys()].filter(id=>id!==this._cpuUid()));tg.engine=createTogesterPuzzle(1,now());tg.loadingUntil=now()+25000;tg.active=false;tg.lastBroadcast=0;tg.pushRates=new Map();tg.rates=new Map();
    const timer=tg.engineTimer=setInterval(()=>{
      if(this.tg!==tg){clearInterval(timer);return;}if(this.meta.phase!=='playing'||!this.userSockets.size||tg.ended){this._stopTogester();return;}
      const stamp=now(),ids=[...tg.roster].filter(id=>this.users.has(id));if(!ids.length){this._finishTogester(false,'quit');return;}
      if(!tg.active){if(ids.every(id=>tg.players[id]?.level===tg.level)){tg.active=true;tg.engine.state.endsAt=stamp+120000;}else if(stamp>=tg.loadingUntil){this._finishTogester(false,'loading_timeout');return;}else return;}
      const e=tg.engine;e.step(tg.players,stamp,Object.values(tg.floors||{}));
      if(stamp>=e.state.endsAt){this._finishTogester(false,'timeout');return;}
      if(ids.every(id=>tg.players[id]?.isDead)){this._finishTogester(false,'all_dead');return;}
      if(ids.every(id=>tg.players[id]?.goalReached)){
        if(tg.level>=TG_LEVEL_COUNT){this._finishTogester(true,'game_clear');return;}
        tg.level++;tg.players=Object.create(null);tg.floors={};tg.floorUsed={};tg.engine=createTogesterPuzzle(tg.level,stamp);tg.active=false;tg.loadingUntil=stamp+25000;tg.puzzle=null;
        this._broadcast('tg_level',{level:tg.level});this._broadcast('tg_floors',{floors:[]});return;
      }
      const p=e.packet(stamp);if(p){tg.puzzle=p;this._broadcast('tg_puzzle',p);}
      const items=e.itemPacket(stamp);if(items)this._broadcast('tg_item',items);
    },25);
  }
  _finishTogester(success,reason){if(!this.tg||this.tg.ended)return;this.tg.ended=true;this._stopTogester();this._broadcast('result',{mode:'togester',done:true,success,reason});this._endAndBackToLobby(2500);}
  _sendTogester(ws,uid){const tg=this.tg;if(!tg.engine||tg.ended)return;const stamp=now();this._send(ws,'tg_level',{level:tg.level});this._send(ws,'tg_players',{players:tg.players});this._send(ws,'tg_floors',{floors:Object.values(tg.floors||{})});this._send(ws,'tg_floor_quota',{used:tg.floorUsed?.[uid]||0,limit:2});this._send(ws,'tg_puzzle',tg.engine.packet(stamp,true));this._send(ws,'tg_item',tg.engine.itemPacket(stamp,true));}
  _handleTogester(t,d,uid,ws){
    const tg=this.tg,e=tg.engine,stamp=now();if(tg.ended||!tg.roster.has(uid)||this.userSockets.get(uid)!==ws)return;
    if(!TOGESTER_INPUTS.has(t))return;
    const rate=tg.rates.get(uid)||{at:stamp,count:0,sync:-Infinity};if(stamp-rate.at>=1000){rate.at=stamp;rate.count=0;}if(++rate.count>90)return;tg.rates.set(uid,rate);
    if(t==='tg_sync'){if(stamp-rate.sync>=250){rate.sync=stamp;this._sendTogester(ws,uid);}return;}
    if(t==='tg_over'){if(d.reason==='quit')this._finishTogester(false,'quit');return;}
    if(t==='tg_state'){
      const raw=d.state;if(!raw||Number(raw.level)!==tg.level||!Number.isFinite(raw.x)||!Number.isFinite(raw.y))return;
      // Incoming positions are ordered; the 20Hz broadcast is already coalesced.
      const prev=tg.players[uid];
      const x=clampNumber(raw.x,-200,1500),y=clampNumber(raw.y,-300,3200),goal=e.state.game.goal;
      const dead=!!raw.isDead,goalReached=!!prev?.goalReached||(!dead&&x+20>goal.x&&x<goal.x+goal.width&&y+40>goal.y&&y<goal.y+goal.height);
      const inv=e.held.get(uid);const u=this.users.get(uid);
      tg.players[uid]={x,y,vx:clampNumber(raw.vx,-40,40),vy:clampNumber(raw.vy,-40,40),onGround:!!raw.onGround,onButton:!!raw.onButton,isDead:dead,name:safeNick(u?.nick),color:['#ff6b6b','#4ecdc4','#ffe66d','#a29bfe'][Number(u?.seat||0)%4],variant:Number(u?.seat||0)%4,level:tg.level,deathCount:Math.max(0,Math.min(10000,Math.floor(Number(raw.deathCount)||0))),goalReached,pushing:!!raw.pushing,stunned:!!raw.stunned,heldItem:inv?{type:inv.type,charges:inv.charges}:null,_at:stamp};
      if(prev&&prev.isDead!==dead){tg.floorUsed[uid]=0;this._send(ws,'tg_floor_quota',{used:0,limit:2});}
      this._scheduleTgBroadcast();return;
    }
    if(!tg.active||Number(d.level)!==tg.level){if(t==='tg_item'&&Number(d.level)===tg.level)this._send(ws,'tg_item',e.itemPacket(stamp,true,{evt:String(d.evt||''),action:d.action,from:uid,accepted:false}));if(t==='tg_floor'&&Number(d.level)===tg.level){this._send(ws,'tg_floor_remove',{ids:[String(d.id||'')]});this._send(ws,'tg_floor_quota',{used:tg.floorUsed[uid]||0,limit:2});}return;}
    const p=tg.players[uid];if(!p)return;
    if(t==='tg_box_impulse'){e.push(uid,d.id,Number(d.vx),p,stamp);return;}
    if(t==='tg_item'){
      const a=e.item(uid,d,p&&tg.players,stamp);if(!a)return;
      const inv=e.held.get(uid);p.heldItem=inv?{type:inv.type,charges:inv.charges}:null;
      for(const impulse of a.pushes){const sock=this.userSockets.get(impulse.to);if(sock)this._send(sock,'tg_push',impulse);}
      const pkt=e.itemPacket(stamp,true,a.event);if(a.duplicate)this._send(ws,'tg_item',pkt);else this._broadcast('tg_item',pkt);return;
    }
    if(t==='tg_push'){
      const to=String(d.to||''),r=tg.players[to];if(p.isDead||!r||r.isDead||uid===to||stamp-r._at>750||Math.abs(r.x-p.x)>100||Math.abs(r.y-p.y)>85)return;
      const key=uid+':'+to;tg.pushRates??=new Map();if(stamp-(tg.pushRates.get(key)||0)<110)return;tg.pushRates.set(key,stamp);const sock=this.userSockets.get(to);if(sock)this._send(sock,'tg_push',{to,from:uid,dx:clampNumber(d.dx,-16,16),dy:clampNumber(d.dy,-14,14)});return;
    }
    if(t==='tg_floor'){
      const id=String(d.id||'').slice(0,100);if(!id||Object.hasOwn(tg.floors,id)||['__proto__','constructor','prototype'].includes(id))return;const reject=()=>{this._send(ws,'tg_floor_remove',{ids:[id]});this._send(ws,'tg_floor_quota',{used:tg.floorUsed[uid]||0,limit:2});};if(p.isDead){reject();return;}
      const used=tg.floorUsed[uid]||0;if(used>=2){reject();return;}
      const x=Number(d.x),y=Number(d.y);if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x-p.x)>150||Math.abs(y-p.y)>100){reject();return;}
      const f={id,owner:uid,x,y,width:clampNumber(d.width,10,120),height:clampNumber(d.height,6,25),color:String(d.color||'#2f3640').slice(0,32),temp:true};tg.floors[id]=f;tg.floorUsed[uid]=used+1;this._send(ws,'tg_floor_quota',{used:used+1,limit:2});this._broadcast('tg_floor',f);return;
    }
    if(t==='tg_floor_remove'){
      const ids=Object.entries(tg.floors).filter(([id,f])=>f.owner===uid&&(!Array.isArray(d.ids)||d.ids.includes(id))).map(([id])=>id);for(const id of ids)delete tg.floors[id];if(ids.length)this._broadcast('tg_floor_remove',{ids});return;
    }
  }
  _scheduleTgBroadcast(){
    if (this.tg.timer||this._backToLobbyTimer) return;
    const tg=this.tg;
    const publish=()=>{tg.timer=null;if(this.tg!==tg||this.meta.mode!=="togester"||this.meta.phase!=="playing")return;tg.lastBroadcast=now();this._broadcast("tg_players",{players:tg.players});};
    const wait=Math.max(0,50-(now()-(tg.lastBroadcast||0)));
    if(wait===0)publish();else tg.timer=setTimeout(publish,wait);
  }

  _startExplorer(){const mx=this.mx;if(!mx?.engine)return;clearInterval(mx.timer);mx.lastPublish=0;mx.timer=setInterval(()=>{if(this.mx!==mx||this.meta.phase!=='playing'||mx.ended){clearInterval(mx.timer);return;}try{mx.engine.advance(now());this._flushExplorer(false);}catch(error){console.error('Explorer room tick',error);clearInterval(mx.timer);this._broadcast('system',{text:'게임 서버 오류로 종료되었습니다.'});this._endAndBackToLobby(0);}},1000/30);}
  _syncExplorer(ws,sid){const mx=this.mx,e=mx?.engine;if(!e)return;const send=m=>this._send(ws,'mx_msg',{msg:{...m,from:'server',matchId:mx.startPayload.matchId}});send(e.phaseState());if(mx.latestWorld)send({...mx.latestWorld,fx:[]});const c=e.choice(sid);if(c)send(c);}
  _flushExplorer(force=false){const mx=this.mx,e=mx?.engine;if(!e||mx.ended)return;const stamp=now(),dirty=e.dirty;const packet=m=>({msg:{...m,from:'server',matchId:mx.startPayload.matchId}});if(force||dirty){e.dirty=false;mx.latestPhase=packet(e.phaseState()).msg;this._broadcast('mx_msg',{msg:mx.latestPhase});for(const [sid] of e.roster){const c=e.choice(sid),ws=this.userSockets.get(sid);if(c&&ws)this._send(ws,'mx_msg',packet(c));}}if(force||dirty||e.phase==='playing'&&stamp-mx.lastPublish>=80){mx.lastPublish=stamp;mx.latestWorld=packet(e.snapshot()).msg;this._broadcast('mx_msg',{msg:mx.latestWorld});}if(e.ended){mx.ended=true;clearInterval(mx.timer);this._broadcast('mx_msg',packet({kind:'mx_event',evt:'game_over_all',stats:e.stats()}));this._endAndBackToLobby(2300);}}
  _startBackroomsObjectives(){const br=this.br;if(!br?.objectives)return;clearInterval(br.objectiveTimer);this._flushBackroomsObjectives();if(this.br!==br||br.ending||this._backToLobbyTimer)return;br.objectiveTimer=setInterval(()=>{if(this.br!==br||br.ending||this.meta.phase!=='playing'){clearInterval(br.objectiveTimer);return;}try{br.objectives.step(br.latestStates,now());this._checkBackroomsCatches();this._flushBackroomsObjectives();}catch(error){console.error('Backrooms room tick',error);br.ending=true;clearInterval(br.objectiveTimer);clearTimeout(br.clockTimer);this._broadcast('system',{text:'게임 서버 오류로 종료되었습니다. 다시 시작해 주세요.'});this._endAndBackToLobby(0);}},100);}
  _flushBackroomsObjectives(){const br=this.br,o=br?.objectives;if(!o||br.ending)return;for(const msg of o.events.splice(0)){if(msg.kind==='cage_question'){const ws=this.userSockets.get(msg.target);if(ws)this._send(ws,'br_msg',{msg:{...msg,from:'server'}});}else this._broadcast('br_msg',{msg:{...msg,from:'server'}});}if(o.dirty){o.dirty=false;this._broadcast('br_msg',{msg:o.snapshot(now())});}const result=o.result(br.latestStates);if(result){br.ending=true;clearInterval(br.objectiveTimer);clearTimeout(br.clockTimer);this._broadcast('br_msg',{msg:{kind:'game_end',from:'server',message:result}});this._endAndBackToLobby(3000);}}
  _backroomsCaptureRecord(uid){const rec=this.br.captureRecords?.[uid],st=this.br.latestStates?.[uid];return rec?{...rec,trapped:this.br.objectives?this.br.objectives.trapped.has(String(uid)):st?!!st.trapped:rec.count===1}:null;}
  _scheduleBackroomsClock(){
    const br=this.br;if(!br?.startPayload||br.ending||this.meta.phase!=='playing'||this.meta.mode!=='backrooms3d')return;
    clearTimeout(br.clockTimer);br.clockTimer=null;
    const stamp=now(),end=Number(br.startPayload.startedAt)+300000;
    const wake=Math.min(end,...Object.values(br.catchDeadlines||{}).filter(t=>Number.isFinite(t)));
    br.clockTimer=setTimeout(()=>{
      if(this.br!==br||this.meta.phase!=='playing'||br.ending)return;
      br.clockTimer=null;
      if(now()>=end){br.ending=true;const anyOut=(br.objectives?.escaped?.size||0)>0||(br.latestWorld?.escaped?.length||0)>0;this._broadcast('br_msg',{msg:{kind:'game_end',from:'server',message:anyOut?'토끼 승리! (탈출 성공)':'술래 승리!'}});this._endAndBackToLobby(3000);return;}
      this._checkBackroomsCatches();this._scheduleBackroomsClock();
    },Math.max(1,wake-stamp));
  }
  _checkBackroomsCatches(){
    try{
      if(this.meta.mode!=="backrooms3d"||this.meta.phase!=="playing"||!this.br?.startPayload)return;
      const start=this.br.startPayload;
      if(now()<Number(start.startedAt||0)+10000)return;
      const states=this.br.latestStates||{};
      const roles=start.roles||{};
      if(!this.br.catchCooldown)this.br.catchCooldown={};
      if(!this.br.caughtCounts)this.br.caughtCounts={};
      if(!this.br.catchDeadlines)this.br.catchDeadlines={};
      for(const [target,deadline] of Object.entries(this.br.catchDeadlines)){
        if(this.br.caughtCounts[target]!==1){delete this.br.catchDeadlines[target];continue;}
        if(now()>=deadline){
          this.br.caughtCounts[target]=0;delete this.br.catchDeadlines[target];
          if(states[target]) states[target].caught=0;
          this.br.captureRecords??={};this.br.captureRecords[target]={target,count:0,id:'server:'+target+':reset:'+now()};
          this._broadcast('br_msg',{msg:{kind:'caught_reset',target,from:'server'}});
        }
      }
      const roleOf=(sid)=>String(roles[String(sid)]?.role||
        (String(start.monsterSid||'')===String(sid)?'monster':'rabbit'));
      const hunters=Object.entries(states).filter(([sid,st])=>roleOf(sid)==='monster'&&!st?.ghost);
      const rabbits=Object.entries(states).filter(([sid,st])=>roleOf(sid)==='rabbit'&&!st?.ghost&&!st?.trapped);
      const stamp=now();
      const catchRadius=2.75;
      for(const [,hunter] of hunters){
        if(stamp-Number(hunter?._serverAt||stamp)>1500)continue;
        for(const [target,rabbit] of rabbits){
            const exitZone=this.br.objectives?{...this.br.objectives.exit,open:this.br.objectives.doorProg===3}:this.br.latestWorld?.exitZone;
            if(this.br.objectives?.escaped.has(target)||this.br.latestWorld?.escaped?.includes(target))continue;
            if(exitZone?.open&&Math.hypot(Number(rabbit.x)-exitZone.x,Number(rabbit.z)-exitZone.z)<3.5)continue;
          if(stamp-Number(rabbit?._serverAt||stamp)>1500)continue;
          if(stamp-Number(this.br.catchCooldown[target]||0)<3000)continue;
          const dx=Number(rabbit?.x||0)-Number(hunter?.x||0);
          const dz=Number(rabbit?.z||0)-Number(hunter?.z||0);
          if(dx*dx+dz*dz>catchRadius*catchRadius)continue;
          if(start.layoutVersion===3){if(this.br.layoutSeed!==start.seed||!this.br.layoutGrid){this.br.layoutSeed=start.seed;this.br.layoutGrid=buildBackroomsLayout(start.seed).grid;}if(!backroomsClearLine(this.br.layoutGrid,hunter,rabbit))continue;}
          const count=Math.min(2,Number(this.br.caughtCounts[target]||0)+1);
          this.br.catchCooldown[target]=stamp;
          this.br.caughtCounts[target]=count;
          if(count===1)this.br.catchDeadlines[target]=stamp+90000;else delete this.br.catchDeadlines[target];
          this._scheduleBackroomsClock();
          this.br.latestStates[target]=Object.assign({},rabbit,{caught:count,trapped:count<2,ghost:count>=2,hasKey:false});
          if(this.br.objectives){if(target.startsWith("ai-rabbit-")){this.br.latestStates[target].x=0;this.br.latestStates[target].z=0;}this.br.objectives.capture(target,this.br.latestStates[target]);}
          this.br.captureRecords??={};const record={target:String(target),count,id:"server:"+target+":"+stamp,at:stamp,resetAt:stamp+90000,x:rabbit.x,z:rabbit.z,trapped:count===1};this.br.captureRecords[target]=record;
          this._broadcast("br_msg",{msg:{kind:"caught",target:String(target),caught:count,record,from:"server",nick:"SYSTEM"}});
          if(this.br.objectives)this._flushBackroomsObjectives();
          return;
        }
      }
    }catch(_){ }
  }

  // -------- Soccer helpers --------
  _buildSoccerRoster(){
    const cpu = this._cpuUid();
    return Array.from(this.users.entries())
      .filter(([uid]) => uid !== cpu)
      .map(([uid, u]) => ({ sid: String(uid), nick: safeNick(u?.nick), seat: Number(u?.seat ?? 99), team:this.sc?.players?.[uid]?.team||(u?.team==='red'?'A':'B'), isHost: !!u?.isHost, characterVariant: Math.max(0,Math.min(5,Number(this.sc?.players?.[uid]?.characterVariant ?? 0)|0)) }))
      .sort((a,b)=> (a.seat??99) - (b.seat??99));
  }

  _checkSoccerRosterViability(){
    if(this.meta.mode!=="soccer"||this.meta.phase!=="playing"||!this.sc||this.sc.over)return;
    // A reserved user inside reconnect grace is not a final roster decision yet.
    // Wait until every outstanding grace either reconnects or expires, then judge
    // the stable roster exactly once.
    if(this._soccerDisconnectTimers && this._soccerDisconnectTimers.size>0)return;
    const cpu=this._cpuUid();
    let humans=0,teamA=0,teamB=0;
    for(const pid of this.users.keys())if(pid!==cpu)humans++;
    for(const [pid,p] of Object.entries(this.sc.players||{})){
      if(pid===cpu||!this.users.has(pid))continue;
      if(p?.team==="A")teamA++;else if(p?.team==="B")teamB++;
    }
    // Even headcount alone is not enough: after two same-team departures a 4P match
    // could otherwise continue as A=0/B=2. Continue only when both teams still have
    // the same non-zero number of players.
    if(humans<2||humans%2!==0||teamA<1||teamB<1||teamA!==teamB){
      const a=Number(this.sc.score?.A||0),b=Number(this.sc.score?.B||0);
      this._finishSoccer(a>b?"A":b>a?"B":"draw");
    }
  }

  _reassignSoccerKickoffOwner(excludeUid=""){
    if(!this.sc||!this.sc.round)return "";
    const winner=String(this.sc.round.winner||"");
    if(winner!=="A"&&winner!=="B"){this.sc.kickoffOwnerSid="";return "";}
    const candidates=Object.entries(this.sc.players||{})
      .filter(([sid,p])=>String(sid)!==String(excludeUid||"")&&p?.team===winner&&!!this.userSockets.get(sid))
      .sort((a,b)=>Number(a[1]?.seat??99)-Number(b[1]?.seat??99));
    this.sc.kickoffOwnerSid=candidates.length?String(candidates[0][0]):"";
    return this.sc.kickoffOwnerSid;
  }


  _ensureSoccerKickoffOwnerConnected(){
    if(!this.sc||!this.sc.round)return "";
    const current=String(this.sc.kickoffOwnerSid||"");
    if(current&&this.userSockets.get(current))return current;
    return this._reassignSoccerKickoffOwner(current);
  }

  _delaySoccerTransitionForKickoffOwner(roundId,phase){
    const r=this.sc?.round;
    if(!r||this.sc.over||String(r.id)!==String(roundId))return false;
    if(this._ensureSoccerKickoffOwnerConnected())return false;
    // A whole winning team can be inside the 8s reconnect grace. Do not let RESULT
    // or COUNTDOWN advance into a PLAYING state with nobody able to receive kickoff.
    if(this._soccerDisconnectTimers&&this._soccerDisconnectTimers.size>0){
      this._clearSoccerTransitionTimer();
      const waitMs=500;
      if(phase==="result"){
        this.sc.phase="result";
        r.resultUntil=now()+waitMs;
        r.kickoffAt=r.resultUntil+3000;
      }else{
        this.sc.phase="countdown";
        r.kickoffAt=now()+1000;
      }
      this._broadcastSoccerState();
      this.sc.transitionTimer=setTimeout(()=>{
        try{
          if(phase==="result")this._startSoccerCountdown(roundId);
          else this._startSoccerPlay(roundId);
        }catch(_){ }
      },waitMs);
      return true;
    }
    // With no reconnect grace left, the normal roster viability check decides whether
    // the match can continue. If it somehow remains viable, retry shortly rather than
    // opening play without a valid kickoff owner.
    this._checkSoccerRosterViability();
    if(this.sc?.over)return true;
    this._clearSoccerTransitionTimer();
    this.sc.transitionTimer=setTimeout(()=>{
      try{
        if(phase==="result")this._startSoccerCountdown(roundId);
        else this._startSoccerPlay(roundId);
      }catch(_){ }
    },250);
    return true;
  }

  _pickSoccerCharacterVariant(team){
    const used=new Set(Object.values(this.sc?.players||{}).filter(p=>p?.team===team).map(p=>Number(p.characterVariant)).filter(v=>Number.isFinite(v)));
    const choices=[0,1,2,3,4,5].filter(v=>!used.has(v));
    const pool=choices.length?choices:[0,1,2,3,4,5];
    return pool[Math.floor(Math.random()*pool.length)]||0;
  }

  _ensureSoccerPlayerRegistered(uid){
    if (!this.sc || this.sc.players[uid] || this.sc.engine) return;
    const u = this.users.get(uid);
    const seat = Number(u?.seat ?? -1);
    if (seat < 0) return;
    this.sc.players[uid] = {
      x: 0, y: 0, dir: 0, vx: 0, vy: 0,
      nick: safeNick(u?.nick),
      seat,
      team: u?.team==='red'?"A":"B",
      characterVariant: this._pickSoccerCharacterVariant((seat % 2 === 0) ? "A" : "B"),
      kickAt: 0, kickCharge: 0, tackle: false,
    };
  }

  _soccerRemainingMs(){
    if(!this.sc)return 0;
    let played=Number(this.sc.playedMs||0);
    if(this.sc.phase==="playing"&&this.sc.playStartedAt>0)played+=Math.max(0,now()-this.sc.playStartedAt);
    return Math.max(0,Number(this.sc.matchDurationMs||120000)-played);
  }

  _pauseSoccerClock(){
    if(!this.sc)return;
    if(this.sc.phase==="playing"&&this.sc.playStartedAt>0){
      this.sc.playedMs=Number(this.sc.playedMs||0)+Math.max(0,now()-this.sc.playStartedAt);
    }
    this.sc.playStartedAt=0;
    if(this.sc.timer){try{clearTimeout(this.sc.timer);}catch(_){ }this.sc.timer=null;}
  }

  _resumeSoccerClock(){
    if(!this.sc||this.sc.over)return;
    this.sc.phase="playing";
    this.sc.playStartedAt=now();
    this._scheduleSoccerEnd();
  }

  _scheduleSoccerEnd(){
    if(!this.sc||this.sc.over)return;
    if(this.sc.timer){try{clearTimeout(this.sc.timer);}catch(_){ }}
    const left=this._soccerRemainingMs();
    if(left<=0){
      const w=(this.sc.score.A>this.sc.score.B)?"A":(this.sc.score.B>this.sc.score.A)?"B":"draw";
      this._finishSoccer(w);return;
    }
    this.sc.timer=setTimeout(()=>{
      try{
        if(this.meta.mode!=="soccer"||this.meta.phase!=="playing"||this.sc.over||this.sc.phase!=="playing")return;
        this._pauseSoccerClock();
        const w=(this.sc.score.A>this.sc.score.B)?"A":(this.sc.score.B>this.sc.score.A)?"B":"draw";
        this._finishSoccer(w);
      }catch(_){ }
    },left+100);
  }

  _soccerHashText(t){
    let h=2166136261;
    for(const ch of String(t||"")){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}
    return h>>>0;
  }

  _soccerSeededRand(seed){
    let x=(seed|0)||123456789;
    return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return((x>>>0)%1000000)/1000000;};
  }

  _soccerMathAnswer(seed,uid,index){
    index=Math.max(0,Math.floor(Number(index)||0));
    const lane=((Number(seed||1)>>>3)+index)&3;
    const rnd=this._soccerSeededRand((Number(seed||1)^this._soccerHashText(uid)^Math.imul(index+1,2654435761))>>>0);
    const digit=(min,max)=>min+Math.floor(rnd()*(max-min+1));
    let a,b,answer;
    if(lane===0){
      const a1=digit(0,8),b1=digit(0,9-a1),at=digit(1,7),bt=digit(1,Math.max(1,8-at));
      a=at*10+a1;b=bt*10+b1;answer=a+b;
    }else if(lane===1){
      const bt=digit(1,7),at=digit(bt,9),b1=digit(0,9),a1=digit(b1,9);
      a=at*10+a1;b=bt*10+b1;if(b>a){const t=a;a=b;b=t;}answer=a-b;
    }else if(lane===2){
      let guard=0;
      do{const a1=digit(1,9),b1=digit(Math.max(1,10-a1),9),at=digit(1,7),bt=digit(1,8-at);a=at*10+a1;b=bt*10+b1;answer=a+b;}while(answer>100&&++guard<30);
    }else{
      const at=digit(2,9),bt=digit(1,at-1),a1=digit(0,8),b1=digit(a1+1,9);
      a=at*10+a1;b=bt*10+b1;answer=a-b;
    }
    return Number(answer);
  }

  _soccerRoundScores(){
    let scoreA=0,scoreB=0;
    const submissions=this.sc?.round?.submissions||{};
    for(const [sid,sub] of Object.entries(submissions)){
      const n=Math.max(0,Number(sub?.score||0));
      const team=String(sub?.team||this.sc?.players?.[sid]?.team||"");
      if(team==="A")scoreA+=n;else if(team==="B")scoreB+=n;
    }
    return {scoreA,scoreB};
  }

  _broadcastSoccerRoundProgress(){
    if(!this.sc?.round)return;
    const {scoreA,scoreB}=this._soccerRoundScores();
    this._broadcast("sc_round_progress",{roundId:this.sc.round.id,scoreA,scoreB});
  }

  _soccerStatePayload(){
    const sc=this.sc||{};
    const r=sc.round||{};
    const scores=this._soccerRoundScores();
    return {
      phase:String(sc.phase||"idle"),
      roundId:String(r.id||""), kind:String(r.kind||"initial"), seed:Number(r.seed||1),
      beginsAt:Number(r.beginsAt||0), endsAt:Number(r.endsAt||0),
      resultUntil:Number(r.resultUntil||0), kickoffAt:Number(r.kickoffAt||0),
      winner:String(r.winner||""), tied:!!r.tied,
      // During QUIZ expose the live server aggregate. finalScoreA/B are initialized
      // to 0, so nullish-coalescing them would incorrectly report 0 on reconnect.
      roundScoreA:Number(sc.phase==="quiz" ? scores.scoreA : (r.finalScoreA ?? scores.scoreA)),
      roundScoreB:Number(sc.phase==="quiz" ? scores.scoreB : (r.finalScoreB ?? scores.scoreB)),
      scoreA:Number(sc.score?.A||0), scoreB:Number(sc.score?.B||0),
      kickoffOwnerSid:String(sc.kickoffOwnerSid||""),
      remainingMs:this._soccerRemainingMs(),
      serverNow:now(), roundSerial:Number(sc.roundSerial||0),goalSerial:Number(sc.engine?.goalSerial||0)
    };
  }

  _broadcastSoccerState(){ this._broadcast("sc_round_state",this._soccerStatePayload()); }

  _sendSoccerState(ws){
    this._send(ws,"sc_roster",{players:this._buildSoccerRoster()});
    if(this.sc?.engine){const snap=this.sc.engine.snapshot();this._send(ws,"sc_players",{players:snap.players});this._send(ws,"sc_ball",snap.ball);}else if(this.sc?.ball)this._send(ws,"sc_ball",this.sc.ball);
    this._send(ws,"sc_score_sync",{scoreA:Number(this.sc?.score?.A||0),scoreB:Number(this.sc?.score?.B||0)});
    const state=this._soccerStatePayload();
    // A reconnecting/reloaded player must resume their own cumulative quiz score.
    // Otherwise the client restarts at 0 while the server keeps (for example) 5,
    // and the next five correct answers merely catch back up instead of adding points.
    try{
      const uid=this.sockets.get(ws);
      if(uid&&this.sc?.round){
        state.selfRoundScore=Math.max(0,Number(this.sc.round.submissions?.[uid]?.score||0));
      }
    }catch(_){ }
    this._send(ws,"sc_round_state",state);
  }

  _clearSoccerTransitionTimer(){
    if(this.sc?.transitionTimer){try{clearTimeout(this.sc.transitionTimer);}catch(_){ }this.sc.transitionTimer=null;}
  }

  _startSoccerRound(kind="initial"){
    if(!this.sc||this.sc.over)return;
    this._pauseSoccerClock();
    this._clearSoccerTransitionTimer();
    const isRestart=kind==="restart";
    const beginsAt=now()+800;
    const endsAt=beginsAt+(isRestart?5000:10000);
    const id=`${isRestart?"r":"i"}-${++this.sc.roundSerial}-${now()}`;
    this.sc.phase="quiz";
    this.sc.kickoffOwnerSid="";
    this.sc.round={id,kind:isRestart?"restart":"initial",seed:Math.floor(Math.random()*2147483647)||1,beginsAt,endsAt,submissions:{},winner:"",tied:false,finalScoreA:0,finalScoreB:0,resultUntil:0,kickoffAt:0};
    this.sc.ball=null;
    this._broadcastSoccerState();
    // Accept packets only through endsAt+350ms, then leave a small server-only settle
    // window so a packet at the edge cannot race the round-finalization callback.
    this.sc.transitionTimer=setTimeout(()=>{try{this._finishSoccerRound(id);}catch(_){ }},Math.max(0,endsAt-now())+450);
  }

  _finishSoccerRound(roundId){
    const r=this.sc?.round;
    if(!r||this.sc.over||this.sc.phase!=="quiz"||String(r.id)!==String(roundId))return;
    this._clearSoccerTransitionTimer();
    const {scoreA,scoreB}=this._soccerRoundScores();
    const tied=scoreA===scoreB;
    const winner=tied?(Math.random()<.5?"A":"B"):(scoreA>scoreB?"A":"B");
    const winnerPlayers=Object.entries(this.sc.players||{})
      .filter(([,p])=>p.team===winner)
      .sort((a,b)=>Number(a[1].seat)-Number(b[1].seat));
    // Prefer a player who is actually connected at result time. A player inside the
    // reconnect grace remains in sc.players, but assigning kickoff ownership to that
    // offline sid leaves the ball attached to nobody when PLAYING opens.
    const owner=winnerPlayers.find(([sid])=>!!this.userSockets.get(sid)) || winnerPlayers[0];
    r.winner=winner;r.tied=tied;r.finalScoreA=scoreA;r.finalScoreB=scoreB;
    r.resultUntil=now()+3000;r.kickoffAt=r.resultUntil+3000;
    this.sc.kickoffOwnerSid=owner?String(owner[0]):"";
    this.sc.phase="result";
    this._broadcastSoccerState();
    this.sc.transitionTimer=setTimeout(()=>{try{this._startSoccerCountdown(roundId);}catch(_){ }},Math.max(0,r.resultUntil-now()));
  }

  _startSoccerCountdown(roundId){
    const r=this.sc?.round;
    if(!r||this.sc.over||String(r.id)!==String(roundId))return;
    if(this._delaySoccerTransitionForKickoffOwner(roundId,"result"))return;
    this._clearSoccerTransitionTimer();
    this.sc.phase="countdown";
    this.sc.ball=null;
    this._broadcastSoccerState();
    this.sc.transitionTimer=setTimeout(()=>{try{this._startSoccerPlay(roundId);}catch(_){ }},Math.max(0,r.kickoffAt-now()));
  }

  _startSoccerPlay(roundId){
    const r=this.sc?.round;
    if(!r||this.sc.over||String(r.id)!==String(roundId))return;
    if(this._delaySoccerTransitionForKickoffOwner(roundId,"countdown"))return;
    this._clearSoccerTransitionTimer();
    this._resumeSoccerClock();
    this._startSoccerEngine();
    this._broadcastSoccerState();
  }

  _scheduleSoccerPlayersBroadcast(urgent=false){
    if(!this.sc||this.meta.mode!=="soccer"||this.meta.phase!=="playing")return;
    const sc=this.sc;
    const broadcast=()=>{
      if(this.sc!==sc||this._backToLobbyTimer||this.meta.mode!=="soccer"||this.meta.phase!=="playing")return;
      sc.lastPosBroadcastAt=now();
      this._broadcast("sc_players",{players:sc.players});
    };
    if(urgent){
      if(this.sc.posBroadcastTimer){try{clearTimeout(this.sc.posBroadcastTimer);}catch(_){ }this.sc.posBroadcastTimer=null;}
      broadcast();
      return;
    }
    const wait=Math.max(0,33-(now()-Number(this.sc.lastPosBroadcastAt||0)));
    if(wait===0){broadcast();return;}
    if(this.sc.posBroadcastTimer)return;
    this.sc.posBroadcastTimer=setTimeout(()=>{
      sc.posBroadcastTimer=null;
      broadcast();
    },wait);
  }

  _stopSoccerEngine(){if(this.sc?.engineTimer)clearInterval(this.sc.engineTimer);if(this.sc){this.sc.engineTimer=null;this.sc.engine=null;}}
  _startSoccerEngine(){
    this._stopSoccerEngine();const sc=this.sc,stamp=now();let last=stamp,sim=stamp,pub=0,acc=0,lastImpact="",lastGoal=-1;
    sc.engine=createSoccerEngine(sc.players,stamp,{goal:(team,goalSerial)=>{if(this.sc!==sc||sc.over)return;if(this._soccerRemainingMs()<=0)return;sc.score[team]++;this._broadcast('sc_goal',{team,scoreA:sc.score.A,scoreB:sc.score.B,goalSerial,restartId:'server:'+goalSerial});},stun:(sid,dur)=>this._broadcast('sc_stun',{sid,dur})});
    sc.engine.reset(sc.kickoffOwnerSid);
    sc.engineTimer=setInterval(()=>{if(this.sc!==sc||this.meta.mode!=='soccer'||this.meta.phase!=='playing'||sc.over||sc.phase!=='playing'){clearInterval(sc.engineTimer);sc.engineTimer=null;return;}try{const t=now();const elapsed=Math.max(0,t-last);acc+=Math.min(100,elapsed);if(elapsed>100)sim=t-acc;last=t;let steps=0;while(acc>=1000/60&&steps++<6){sim+=1000/60;sc.engine.step(sim);acc-=1000/60;}const impact=String(sc.engine.ball.impactAt||""),goal=sc.engine.goalSerial;if(t-pub>=65||impact!==lastImpact||goal!==lastGoal){pub=t;lastImpact=impact;lastGoal=goal;const snap=sc.engine.snapshot();sc.ball=snap.ball;this._broadcast('sc_players',{players:snap.players});this._broadcast('sc_ball',snap.ball);}}catch(error){console.error('soccer room tick',error);this._stopSoccerEngine();this._broadcast('system',{text:'게임 서버 오류로 종료되었습니다. 다시 시작해 주세요.'});this._endAndBackToLobby(0);}},1000/30);
  }
  _initSoccer(){
    this._stopSoccerEngine();
    try{ for(const t of this._soccerDisconnectTimers?.values?.()||[]) clearTimeout(t); }catch(_){ }
    this._soccerDisconnectTimers = new Map();
    if(this.sc.timer){try{clearTimeout(this.sc.timer);}catch(_){ }}
    if(this.sc.transitionTimer){try{clearTimeout(this.sc.transitionTimer);}catch(_){ }}
    this.sc.players={};this.sc.ball=null;this.sc.score={A:0,B:0};this.sc.over=false;
    this.sc.phase="idle";this.sc.round=null;this.sc.playedMs=0;this.sc.playStartedAt=0;
    if(this.sc.posBroadcastTimer){try{clearTimeout(this.sc.posBroadcastTimer);}catch(_){ }}
    this.sc.matchDurationMs=120000;this.sc.lastPosBroadcastAt=0;this.sc.posBroadcastTimer=null;this.sc.timer=null;this.sc.transitionTimer=null;
    this.sc.kickoffOwnerSid="";this.sc.roundSerial=0;this.sc.seenGoalIds=[];

    const cpu=this._cpuUid();
    const variants={A:[0,1,2,3,4,5],B:[0,1,2,3,4,5]};
    for(const team of ["A","B"]){
      const arr=variants[team];for(let i=arr.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]];}
    }
    const ti={A:0,B:0};
    for(const [uid,u] of this.users.entries()){
      if(uid===cpu)continue;const seat=Number(u?.seat??-1);if(seat<0)continue;
      const team=u?.team==='red'?"A":"B";
      this.sc.players[uid]={x:0,y:0,dir:0,vx:0,vy:0,nick:safeNick(u?.nick),seat,team,characterVariant:variants[team][ti[team]++%6],kickAt:0,kickCharge:0,tackle:false};
    }
    this._broadcast("sc_roster",{players:this._buildSoccerRoster()});
    this._startSoccerRound("initial");
  }

  _startTokki(){const sk=this.sk;if(!sk?.engine||sk.timer)return;sk.timer=setInterval(()=>{if(this.sk!==sk||this.meta.phase!=='playing'||sk.ended){clearInterval(sk.timer);sk.timer=null;return;}try{sk.engine.step(now());this._flushTokki();}catch(error){console.error('Tokki room tick',error);sk.ended=true;this._stopTokki();this._broadcast('system',{text:'게임 서버 오류로 종료되었습니다. 다시 시작해 주세요.'});this._endAndBackToLobby(0);}},33);this._flushTokki();}
  _stopTokki(){if(!this.sk)return;clearInterval(this.sk.timer);this.sk.timer=null;for(const t of this.sk.disconnectTimers?.values()||[])clearTimeout(t);this.sk.disconnectTimers?.clear();}
  _flushTokki(){const sk=this.sk;if(!sk?.engine||sk.ended)return;for(const msg of sk.engine.events.splice(0)){const packet={msg:{...msg,from:'server'}};if(msg.to!=null&&Number.isInteger(msg.to)){const sid=[...sk.engine.ids].find(([,id])=>id===msg.to)?.[0],ws=this.userSockets.get(sid);if(ws)this._send(ws,'sk_msg',packet);}else this._broadcast('sk_msg',packet);}const result=sk.engine.result();if(result||!Object.keys(sk.engine.G.state.players).length){sk.ended=true;this._stopTokki();this._endAndBackToLobby(result?4500:0);}}
  _syncMathfront(ws,uid,reconnect=false){
    const mf=this.mf;if(this.meta.mode!=='mathfront'||this.meta.phase!=='playing'||!mf?.engine||mf.ended||this.userSockets.get(uid)!==ws||!this.users.has(uid))return;
    const slot=mf.roster.find(p=>p.sid===String(uid));if(!slot)return;
    const stamp=now(),matchId=mf.startPayload.matchId;
    // A room-ready retry can be necessary while the iframe is loading, but repeated
    // full sync packets must not continuously teleport the player or serialize the map.
    const prior=ws._mfSync;if(!reconnect&&prior?.matchId===matchId&&stamp-prior.at<500)return;
    const firstReady=!reconnect&&(prior?.matchId!==matchId||!prior.readySynced);
    ws._mfSync={matchId,at:stamp,readySynced:reconnect?false:true};
    const returning=!!slot.ai;slot.ai=false;if(returning||mf.engine.actors.get(String(uid))?.ai)mf.engine.offline(String(uid),false);
    const startPayload={...mf.startPayload,serverNow:stamp,remainingMs:Math.max(0,mf.startPayload.endsAt-stamp),roster:mf.roster};
    this._send(ws,'mf_start',{startPayload});
    this._send(ws,'mf_msg',{msg:{...mf.engine.snapshot(stamp),sync:reconnect||firstReady,from:'server',matchId}});
    const quiz=mf.engine.actors.get(String(uid))?.quiz;
    if(quiz&&stamp-quiz.at<60000)this._send(ws,'mf_msg',{msg:{kind:'quiz',quiz:quiz.public,from:'server',matchId}});
    if(returning)this._broadcast('mf_msg',{msg:{kind:'peer_return',from:'server',matchId,sid:String(uid),host:'server'}});
  }
  _syncJelly(ws,uid){
    const jr=this.jr;if(this.meta.mode!=='jellyrun'||this.meta.phase!=='playing'||!jr?.engine||this.userSockets.get(uid)!==ws||!jr.engine.players.has(String(uid)))return;
    const stamp=now();if(ws._jrSyncAt&&stamp-ws._jrSyncAt<400)return;ws._jrSyncAt=stamp;
    this._send(ws,'jr_start',{startPayload:{...jr.startPayload,serverNow:stamp}});
    this._send(ws,'jr_msg',{msg:{...jr.engine.snapshot(stamp),from:'server',matchId:jr.startPayload.matchId}});
  }
  _startJelly(){
    const jr=this.jr;if(!jr?.engine||jr.tickTimer)return;
    jr.tickTimer=setInterval(()=>{if(this.jr!==jr||this.meta.phase!=='playing'||jr.ended){clearInterval(jr.tickTimer);jr.tickTimer=null;return;}try{jr.engine.step(now());this._flushJelly();}catch(error){console.error('Jelly room tick',error);jr.ended=true;clearInterval(jr.tickTimer);jr.tickTimer=null;this._broadcast('system',{text:'게임 서버 오류로 종료되었습니다. 다시 시작해 주세요.'});this._endAndBackToLobby(0);}},33);
    this._flushJelly();
  }
  _flushJelly(){
    const jr=this.jr;if(!jr?.engine||jr.ended)return;const stamp=now(),matchId=jr.startPayload.matchId;
    for(const m of jr.engine.events.splice(0)){const msg={...m,from:'server',matchId};if(m.kind==='round')msg.round={...m.round,serverNow:stamp};this._broadcast('jr_msg',{msg});}
    const res=jr.engine.result;if(res){jr.ended=true;clearInterval(jr.tickTimer);jr.tickTimer=null;this._broadcast('result',{mode:'jellyrun',matchId,done:true,winnerSid:res.winnerSid,winnerNick:res.winnerNick,returnDelayMs:5000});this._endAndBackToLobby(5000);}
    else if(![...jr.engine.players.values()].some(p=>!p.left)){jr.ended=true;clearInterval(jr.tickTimer);jr.tickTimer=null;this._endAndBackToLobby(0);}
  }
  _startMathfront(){
    const mf=this.mf;if(!mf?.engine||mf.tickTimer)return;
    mf.tickTimer=setInterval(()=>{if(this.mf!==mf||this.meta.phase!=='playing'||mf.ended){clearInterval(mf.tickTimer);mf.tickTimer=null;return;}try{mf.engine.step(now());this._flushMathfront();}catch(error){console.error('Mathfront room tick',error);mf.ended=true;clearInterval(mf.tickTimer);clearTimeout(mf.endTimer);mf.tickTimer=null;this._broadcast('system',{text:'게임 서버 오류로 종료되었습니다. 다시 시작해 주세요.'});this._endAndBackToLobby(0);}},33);
  }
  _flushMathfront(){
    const mf=this.mf;if(!mf?.engine||mf.ended)return;const engine=mf.engine,stamp=now();
    for(const {m,target} of engine.events.splice(0)){const msg={...m,from:m.from||'server',matchId:mf.startPayload.matchId};if(target){const ws=this.userSockets.get(target);if(ws)this._send(ws,'mf_msg',{msg});}else if(m.kind==='state'||m.kind==='fire'){const encoded=JSON.stringify({t:'mf_msg',d:{msg}});for(const [sid,ws] of this.userSockets)if(String(sid)!==m.from)this._send(ws,'mf_msg',{msg},encoded);}else this._broadcast('mf_msg',{msg});}
    if(engine.dirty||stamp-engine.lastPublish>=200){engine.dirty=false;engine.lastPublish=stamp;mf.latest=engine.snapshot(stamp);this._broadcast('mf_msg',{msg:{...mf.latest,from:'server',matchId:mf.startPayload.matchId}});}
    if(Math.max(engine.scores.blue,engine.scores.red)>=50||stamp>=mf.startPayload.endsAt)this._finishMathfront();
  }
  _finishMathfront(){
    if(this.meta.mode!=='mathfront'||!this.mf||this.mf.ended)return;
    this.mf.ended=true;clearTimeout(this.mf.endTimer);clearInterval(this.mf.tickTimer);this.mf.endTimer=null;this.mf.tickTimer=null;
    const scores={...this.mf.engine.scores},winner=scores.blue===scores.red?'draw':scores.blue>scores.red?'blue':'red';
    this._broadcast('result',{mode:'mathfront',matchId:this.mf.startPayload?.matchId||'',reason:Math.max(scores.blue,scores.red)>=50?'score':'timeout',done:true,scores,winner,returnDelayMs:1500});this._endAndBackToLobby(1500);
  }
  _finishSoccer(winner){
    if(!this.sc||this.sc.over||this.meta.mode!=="soccer")return;
    this.sc.over=true;this.sc.phase="over";this._stopSoccerEngine();
    if(this.sc.timer){try{clearTimeout(this.sc.timer);}catch(_){ }this.sc.timer=null;}
    this._clearSoccerTransitionTimer();
    const sA=Number(this.sc.score.A||0),sB=Number(this.sc.score.B||0);
    const winnerNick=winner==="A"?"A팀":winner==="B"?"B팀":"무승부";
    let winnerSid="";
    for(const [sid,p] of Object.entries(this.sc.players||{})){if(!winnerSid)winnerSid=sid;if(winner!=="draw"&&p.team===winner){winnerSid=sid;break;}}
    this._broadcast("sc_round_state",this._soccerStatePayload());
    this._broadcast("sc_end",{scoreA:sA,scoreB:sB,winner,winnerNick});
    this._broadcast("result",{mode:"soccer",done:true,winnerSid,winnerNick,scoreA:sA,scoreB:sB,winner});
    this._endAndBackToLobby(2600);
  }

  _stopForbiddenRound(){if(this.gkTimer)clearInterval(this.gkTimer);this.gkTimer=null;this.gk=null;}
  _startForbiddenRound(){
    this._stopForbiddenRound();this.gk=new ForbiddenRound([...this.users].filter(([id])=>id!==this._cpuUid()).map(([id,u])=>({id,nick:u.nick,seat:u.seat})),now());
    this.gkTimer=setInterval(()=>{if(this.meta.mode!=="geumchikeo"||this.meta.phase!=="playing"||!this.gk){this._stopForbiddenRound();return;}if(this.gk.tick(now()))this._publishForbidden();},500);
  }
  _publishForbidden(){if(!this.gk)return;this._broadcast("sk_msg",{msg:{t:"gk_state",from:"server",...this.gk.public(now())}});if(this.gk.phase==="over"&&!this.gk.endSent){this.gk.endSent=true;clearInterval(this.gkTimer);this.gkTimer=null;this._endAndBackToLobby(9000);}}
  _handleForbidden(uid,ws,m){
    if(!this.gk||!this.gk.players.has(uid))return;
    if(this.gk.tick(now()))this._publishForbidden();
    if(m.t==="gk_sync"||m.t==="kw_done"){
      if(m.t==="kw_done"&&this.gk.submit(uid,m.words,now()))this._publishForbidden();
      this._send(ws,"sk_msg",{msg:{t:"gk_state",from:"server",...this.gk.public(now()),ownWords:this.gk.players.get(uid).words}});return;
    }
    if(m.t==="chat"){if(this.gk.chat(uid,m.text,now()))this._publishForbidden();return;}
    if(m.t==="gk_exit"){if(this.gk.exit(uid,now()))this._publishForbidden();return;}
    if(this.gk.phase!=="playing"||this.gk.players.get(uid).elim)return;
    if(m.t==="pos"||m.t==="stomped"){
      const lim=this._relayLimiter.get(uid)||{},n=now(),key=m.t==="pos"?"gkPos":"gkStomp";if(n-(lim[key]||0)<(m.t==="pos"?100:500))return;lim[key]=n;this._relayLimiter.set(uid,lim);
      if(m.t==="pos"&&Number.isFinite(m.xRatio)&&Number.isFinite(m.relY))this._broadcast("sk_msg",{msg:{t:"pos",from:uid,xRatio:Math.min(1,Math.max(0,m.xRatio)),relY:Math.max(-1000,Math.min(0,m.relY))}});
      else if(m.t==="stomped"&&this.gk.players.has(String(m.uid)))this._broadcast("sk_msg",{msg:{t:"stomped",from:uid,uid:String(m.uid)}});
    }
  }
  // -------- SnakeTail helpers --------
  _startSnake(){
    this._stopSnake();const roster=[...this.users].filter(([sid])=>sid!==this._cpuUid()).map(([sessionId,u])=>({sessionId,nick:u.nick,seat:u.seat}));
    const e=new SnakeTailEngine(roster,now());this.st={engine:e,players:e.snapshot(),scores:e.scores(),foods:e.foods,startedAt:0,durationMs:e.duration,participantCount:roster.length,ended:false,lastBroadcast:0,privateSignatures:new Map(),lastScores:""};
    this.st.tick=setInterval(()=>{try{if(this.meta.mode!=='snaketail'||this.meta.phase!=='playing'||!this.sockets.size||this.st.ended){this._stopSnake();return;}const stamp=now();if(!e.startedAt&&stamp-e.created>20000){this._endSnakeTail('load_timeout');return;}e.update(stamp);if(stamp-this.st.lastBroadcast>=95)this._publishSnake(stamp);if(e.startedAt&&stamp>=e.startedAt+e.duration)this._endSnakeTail('timeout');}catch(err){console.error('snaketail engine',err);this._endSnakeTail('server_error');}},33);
  }
  _stopSnake(){if(this.st?.tick){clearInterval(this.st.tick);this.st.tick=null;}}
  _syncSnake(ws,uid){const e=this.st?.engine;if(!e)return;this._send(ws,'st_timer',{startTs:e.startedAt,durationMs:e.duration,serverNow:now()});this._send(ws,'st_foods',{foods:e.foods});this._send(ws,'st_players',{players:e.snapshot(),serverNow:now()});this._send(ws,'st_scores',{scores:e.scores()});this._send(ws,'st_private',e.private(uid)||{});}
  _publishSnake(stamp){
    const e=this.st.engine;if(!e||this.st.ended)return;
    this.st.lastBroadcast=stamp;if(e.startedAt&&!this.st.startedAt)this._broadcast('st_timer',{startTs:e.startedAt,durationMs:e.duration,serverNow:stamp});this.st.startedAt=e.startedAt;this.st.players=e.snapshot();this.st.scores=e.scores();
    for(const [t,d] of e.events.splice(0))this._broadcast(t,d);
    this._broadcast('st_players',{players:this.st.players,serverNow:stamp});
    const scoreKey=JSON.stringify(this.st.scores);if(scoreKey!==this.st.lastScores){this.st.lastScores=scoreKey;this._broadcast('st_scores',{scores:this.st.scores});}
    for(const [sid,ws] of this.userSockets){const d=e.private(sid);if(!d)continue;const sig=JSON.stringify([d.route,d.chain,d.completed,d.boostUntil]);if(this.st.privateSignatures.get(sid)===sig)continue;this.st.privateSignatures.set(sid,sig);this._send(ws,'st_private',d);}
    this._maybeEndSnakeTail();
  }

  _maybeEndSnakeTail(){
    if (this.meta.phase !== "playing") return;
    if (this.meta.mode !== "snaketail") return;
    const entries = Object.entries(this.st.scores || {});
    if (!entries.length) return;
    let alive = entries.filter(([,s])=> s && s.alive);
    // If only one alive and at least 2 participants, finish early.
    if(!alive.length){this._endSnakeTail("all_dead");return;}
    if ((this.st.participantCount||entries.length) >= 2 && alive.length === 1){
      const [winnerSid] = alive[0];
      this._endSnakeTail("last_alive", winnerSid);
    }
  }

  _endSnakeTail(reason="timeout", forceWinnerSid=""){
    if (this.meta.phase !== "playing") return;
    if (this.meta.mode !== "snaketail") return;

    if(this.st.ended)return;this.st.ended=true;this._stopSnake();
    // pick winner: forceWinnerSid > last alive > highest mass
    const scores = this.st.scores || {};
    let winnerSid = forceWinnerSid || "";
    if (!winnerSid&&reason!=="load_timeout"&&reason!=="server_error"){
      const alive = Object.entries(scores).filter(([,s])=> s && s.alive);
      if (alive.length === 1) winnerSid = alive[0][0];
    }
    if (!winnerSid&&reason!=="load_timeout"&&reason!=="server_error"){
      let best = null;
      for (const [sid, s] of (Object.entries(scores).some(([,v])=>v.alive)?Object.entries(scores).filter(([,v])=>v.alive):Object.entries(scores))){
        const mass = Number(s?.mass || 0) || 0;
        if (!best || mass > best.mass){ best = { sid, mass }; }
      }
      winnerSid = best?.sid || "";
    }

    const winnerNick = (winnerSid && this.users.get(winnerSid)?.nick) || (scores[winnerSid]?.nick) || "";

    // Broadcast a generic result payload so the room UI overlay can show.
    this._broadcast("result", {
      mode: "snaketail",
      done: true,
      winnerSid,
      winnerNick,
      reason,
      scores
    });

    // Return to room lobby shortly after.
    this._endAndBackToLobby(2600);
  }

  _startTournament(){
    const entries = Array.from(this.users.entries()).sort((a,b)=> (a[1].seat??99)-(b[1].seat??99));
    const players = entries.map(([uid])=>uid).slice(0, 4);
    if (players.length < 2) return;

    const rounds = buildRounds(players);
    const winners = rounds.map(r => r.map(()=>null));
    this.tour = {
      gameId: this.meta.mode,
      players,
      rounds,
      winners,
      nPlayers: players.length,
      current: null
    };
    this._startNextMatch();
  }

  _startNextMatch(){
    if (!this.tour) return;
    const { rounds, winners, nPlayers } = this.tour;

    for (let r=0; r<rounds.length; r++){
      for (let m=0; m<rounds[r].length; m++){
        if (winners[r][m]) continue;

        let a = rounds[r][m][0];
        let b = rounds[r][m][1];

        if (a === null || b === null){
          // fill from previous round winners
          const prev = winners[r-1] || [];
          if (a === null) a = prev[m*2] || prev[0] || null;
          if (b === null) b = prev[m*2+1] || prev[1] || null;
        }

        if (!a || !b) return; // cannot start yet

        const ua = this.users.get(a);
        const ub = this.users.get(b);

        const payload = {
          gameId: this.tour.gameId,
          matchId:'duel:'+now()+':'+Math.floor(Math.random()*0xffffffff),
          seed:Math.floor(Math.random()*0xffffffff)>>>0,
          stackMode:this.meta.stackMode||'items',
          roundLabel: roundLabelFor(nPlayers, r, m),
          aSid: a,
          bSid: b,
          aNick: ua?.nick || "A",
          bNick: ub?.nick || "B",
          spectators: this.tour.players.filter(x => x !== a && x !== b)
        };

        this.tour.current = { roundIdx:r, matchIdx:m, a, b };
        this._broadcast("match", payload);
        return;
      }
    }
  }

  _onDuelOver(loserUid){
    if (this.meta.phase !== "playing" || !this.tour || !this.tour.current) return;
    const cur = this.tour.current;
    if (loserUid !== cur.a && loserUid !== cur.b) return;
    const winner = (loserUid === cur.a) ? cur.b : cur.a;
    if (!winner) return;
    this._finishCurrentMatch(winner, loserUid);
  }

  _finishCurrentMatch(winnerUid, loserUid){
    if (!this.tour || !this.tour.current) return;
    const cur = this.tour.current;
    const { roundIdx, matchIdx } = cur;

    // ignore if already decided
    if (this.tour.winners[roundIdx][matchIdx]) return;

    this.tour.winners[roundIdx][matchIdx] = winnerUid;

    const winnerNick = this.users.get(winnerUid)?.nick || "승자";
    const loserNick = this.users.get(loserUid)?.nick || "패자";

    const done = (roundIdx === this.tour.rounds.length - 1);
    const finalDone = done; // last round has only 1 match in our templates
    this._broadcast("result", {
      mode: "duel",
      winnerSid: winnerUid,
      winnerNick,
      loserSid: loserUid,
      loserNick,
      done: finalDone
    });

    // Next step
    if (finalDone){
      this._endAndBackToLobby(2500);
    } else {
      clearTimeout(this._duelNextTimer);const tour=this.tour;this._duelNextTimer=setTimeout(()=>{this._duelNextTimer=null;if(this.tour===tour&&this.meta.phase==='playing')this._startNextMatch();},1200);
    }
  }

  // -------------------- DrawAnswer (그림맞추기) server logic --------------------

  _daHangulOnly(s){
    const t = String(s || '').trim();
    if (!t) return false;
    return /^[가-힣\s]+$/.test(t);
  }

  _daBuildOrder(){
    const cpu = this._cpuUid();
    return Array.from(this.users.entries())
      .filter(([uid]) => uid !== cpu)
      .sort((a,b) => (Number(a[1]?.seat ?? 99) - Number(b[1]?.seat ?? 99)))
      .map(([uid]) => uid);
  }

  _daClearTimer(){
    if (this.da && this.da.timer){
      try{ clearTimeout(this.da.timer); }catch(_){ }
      this.da.timer = null;
    }
  }

  _daReset(){
    try{ this._daClearTimer(); }catch(_){ }
    try{
      this.da.active = false;
      this.da.round = 0;
      this.da.maxRounds = 5;
      this.da.order = [];
      this.da.drawerIdx = 0;
      this.da.drawerUid = '';
      this.da.word = '';
      this.da.endAt = 0;
      this.da.ops = [];this.da.segmentCount=0;this.da.syncBySocket=new WeakMap();
      this.da.scores = {};
      this.da.used = [];
      this.da._roundToken = 0;
    }catch(_){ }
  }

  _daBroadcastState(announce){
    const drawerNick = this.users.get(this.da.drawerUid)?.nick || '';
    for (const [uid, ws] of this.userSockets){
      if (!hasOpenTransport(ws)) continue;
      const youAreDrawer = (uid === this.da.drawerUid);
      this._send(ws, 'da_state', {
        round: this.da.round,
        maxRounds: this.da.maxRounds,
        drawerUid: this.da.drawerUid,
        drawerNick,
        endAt: this.da.endAt,
        scores:this.da.scores,
        youAreDrawer,
        announce: announce || ''
      });
    }
  }

  _sendDaSync(ws, uid){
    if (!this.da || !this.da.active) return;
    const drawerNick = this.users.get(this.da.drawerUid)?.nick || '';
    const youAreDrawer = (uid === this.da.drawerUid);
    this._send(ws, 'da_state', {
      round: this.da.round,
      maxRounds: this.da.maxRounds,
      drawerUid: this.da.drawerUid,
      drawerNick,
      endAt: this.da.endAt,
      scores:this.da.scores,
      youAreDrawer
    });
    this._send(ws, 'da_replay', { ops: Array.isArray(this.da.ops) ? this.da.ops : [] });
    if (youAreDrawer){
      this._send(ws, 'da_word', { word: this.da.word || '' });
    }
  }

  _daPickUniqueWord(){
    // Avoid repeats within this session when possible.
    const used = Array.isArray(this.da.used) ? this.da.used : [];
    const maxTry = 40;
    for (let i=0; i<maxTry; i++){
      const w = daPickWord();
      if (!used.includes(w)) return w;
    }
    return daPickWord();
  }

  _daStartGame(){
    if (this.meta.mode !== 'drawanswer' || this.meta.phase !== 'playing') return;
    this._daReset();
    this.da.active = true;
    this.da.maxRounds = 5;
    this.da.order = this._daBuildOrder();
    // "게임 참여" 인원(방에 남아있어도 게임 화면에서 나가면 제외)
    this.da.inGame = {};
    for (const uid of this.da.order){ this.da.inGame[uid] = true; }
    this.da.drawerIdx = 0;
    this.da.scores = {};
    this.da.used = [];
    for (const uid of this.da.order){
      const nick = this.users.get(uid)?.nick || 'Player';
      this.da.scores[uid] = { score:0, streak:0, nick };
    }
    this._broadcast('da_chat', { system:true, nick:'', text:'게임 시작! 그림은 스트로크만 전송(서버 부담 최소)', ts: now() });
    this._daNextRound('start');
  }

  _daNextRound(reason){
    if (!this.da || !this.da.active) return;
    if (!Array.isArray(this.da.order) || this.da.order.length === 0){
      this._daEndGame('empty');
      return;
    }
    if (this.da.round >= (this.da.maxRounds || 5)){
      this._daEndGame('rounds');
      return;
    }

    // rotate drawer
    this.da.drawerIdx = (Number(this.da.drawerIdx)||0) % this.da.order.length;
    this.da.drawerUid = this.da.order[this.da.drawerIdx] || this.da.order[0];

    // new word & timer
    const word = this._daPickUniqueWord();
    this.da.word = word;
    if (Array.isArray(this.da.used)) this.da.used.push(word);
    this.da.ops = [];this.da.segmentCount=0;this.da.syncBySocket=new WeakMap();

    // Clear the shared canvas when a new round starts (so the next drawer begins fresh).
    try{ this._broadcast('da_clear', {}); }catch(_){ }

    this.da.round = (Number(this.da.round)||0) + 1;
    this.da.endAt = now() + 120000;

    // Reset streaks for non-drawer is NOT desired; streak depends on correct answers only.
    // (We reset non-winners streak on each round change after a correct/timeout in handlers.)

    // timer token
    const token = (Number(this.da._roundToken)||0) + 1;
    this.da._roundToken = token;
    this._daClearTimer();
    const da=this.da;
    this.da.timer = setTimeout(()=>{
      if(this.da!==da||!da.active||da._roundToken!==token)return;
      try{ this._daOnTimeout(token); }catch(_){ }
    }, 120000 + 120);

    const drawerNick = this.users.get(this.da.drawerUid)?.nick || '';
    const announce = reason === 'start'
      ? `라운드 ${this.da.round} 시작! (${drawerNick} 차례)`
      : `다음 라운드! (${drawerNick} 차례)`;

    this._daBroadcastState(announce);

    // send secret word only to drawer
    const drawerWs = this.userSockets.get(this.da.drawerUid);
    if (drawerWs){
      this._send(drawerWs, 'da_word', { word });
    }
  }

  _daOnTimeout(token){
    if (!this.da || !this.da.active) return;
    if (Number(this.da._roundToken) !== Number(token)) return;
    const ans = this.da.word || '';
    this._broadcast('da_chat', { system:true, text:`시간초과! 정답: ${ans}`, ts: now() });

    // Everyone who didn't answer correctly this round loses streak.
    for (const uid of Object.keys(this.da.scores || {})){
      const s = this.da.scores[uid];
      if (s) s.streak = 0;
    }

    // advance drawer
    this.da.drawerIdx = (this.da.drawerIdx + 1) % this.da.order.length;
    this._daNextRound('timeout');
  }

  _daHandleGuess(uid, nick, text){
    if (!this.da || !this.da.active) return;
    if (uid === this.da.drawerUid || this.da.inGame?.[uid]===false) return;
    if(this.da.endAt<=now()){this._daOnTimeout(this.da._roundToken);return;}

    const guessRaw = String(text || '').slice(0, 30);
    if (!this._daHangulOnly(guessRaw)) return;

    const guess = daNormalizeAnswer(guessRaw);
    const answer = daNormalizeAnswer(this.da.word || '');
    if (!guess || !answer) return;

    if (guess === answer){
      // score
      if (!this.da.scores[uid]) this.da.scores[uid] = { score:0, streak:0, nick: nick || 'Player' };
      const rec = this.da.scores[uid];
      rec.score = (Number(rec.score)||0) + 1;
      rec.streak = (Number(rec.streak)||0) + 1;
      rec.nick = nick || rec.nick || 'Player';

      // others streak reset (they failed this round)
      for (const [k, v] of Object.entries(this.da.scores || {})){
        if (!v) continue;
        if (k !== uid) v.streak = 0;
      }

      const ans = this.da.word || '';
      this._broadcast('da_chat', { system:true, correct:true, nick, text:`정답! (${ans})`, ts: now() });

      // win condition: 2-streak
      if (rec.streak >= 2){
        this._daEndGame('streak', uid);
        return;
      }

      // next drawer + round
      this.da.drawerIdx = (this.da.drawerIdx + 1) % this.da.order.length;
      this._daNextRound('correct');
    }
  }

  _daPickWinnerUid(){
    const entries = Object.entries(this.da.scores || {});
    if (!entries.length) return '';
    // sort by score desc, then seat asc
    entries.sort((a,b)=>{
      const sa = Number(a[1]?.score||0);
      const sb = Number(b[1]?.score||0);
      if (sb != sa) return sb - sa;
      const sea = Number(this.users.get(a[0])?.seat ?? 99);
      const seb = Number(this.users.get(b[0])?.seat ?? 99);
      return sea - seb;
    });
    return entries[0][0] || '';
  }

  _daEndGame(reason, winnerUid){
    if (!this.da || !this.da.active) return;
    this.da.active = false;
    this._daClearTimer();

    // 5문제가 끝나면 최다 정답자가 승리. 아무도 못 맞혔으면 승자 없음, 동점이면 공동 승리.
    let winUid = winnerUid || '';
    let winNick = '';
    if (winUid){
      winNick = this.users.get(winUid)?.nick || (this.da.scores?.[winUid]?.nick) || '승자';
    } else {
      const entries = Object.entries(this.da.scores || {});
      const best = entries.reduce((m,[,s])=>Math.max(m, Number(s?.score||0)), 0);
      if (best > 0){
        const top = entries.filter(([,s])=>Number(s?.score||0)===best);
        if (top.length === 1){ winUid = top[0][0]; winNick = this.users.get(winUid)?.nick || top[0][1]?.nick || '승자'; }
        else { reason = 'tie'; winNick = top.map(([id,s])=>this.users.get(id)?.nick || s?.nick || 'Player').join(', '); }
      } else if (reason === 'rounds') reason = 'none';
    }

    this._broadcast('da_over', { winnerUid: winUid, winnerNick: winNick, reason: String(reason||'') });
    this._broadcast('result', { mode:'drawanswer', done:true, winnerSid: winUid, winnerNick: winNick, winner: reason==='tie'?'draw':'', reason: String(reason||'') });

    // return to lobby after a moment
    this._endAndBackToLobby(2500);
  }

  _daOnLeave(uid){
    if (!this.da || !this.da.active) return;
    // remove from order
    const idx = (this.da.order || []).indexOf(uid);
    if (idx >= 0){
      this.da.order.splice(idx, 1);
      // adjust drawerIdx if needed
      if (idx < this.da.drawerIdx) this.da.drawerIdx = Math.max(0, this.da.drawerIdx - 1);
      if (this.da.drawerIdx >= this.da.order.length) this.da.drawerIdx = 0;
    }
    // remove score record
    try{ if (this.da.scores && this.da.scores[uid]) delete this.da.scores[uid]; }catch(_){ }

    const remainCount = (this.da.order || []).length;
    if (remainCount === 0){
      this._daEndGame('empty');
      return;
    }
    // If only one player remains, end immediately (auto-exit for the last player)
    if (remainCount === 1){
      const last = (this.da.order || [])[0];
      this._broadcast('da_chat', { system:true, text:'혼자 남아서 게임이 종료됩니다.', ts: now() });
      this._daEndGame('alone', last);
      return;
    }


    if (uid === this.da.drawerUid){
      this._broadcast('da_chat', { system:true, text:'그리는 사람이 나갔어요. 다음 라운드로 넘어갑니다.', ts: now() });
      // move to next drawer (current index already points to next after removal)
      this._daNextRound('leave');
    }
  }


  _stopDungeon(){if(this.dwTimer)clearInterval(this.dwTimer);this.dwTimer=null;this.dw=null;}
  _startDungeon(){
    this._stopDungeon();const cpu=this._cpuUid();const players=Array.from(this.users.entries()).filter(([id])=>id!==cpu).sort((a,b)=>Number(a[1].seat)-Number(b[1].seat)).map(([id,u])=>({id,name:u.nick,team:u.team}));
    this.dw=new DungeonRoomRuntime(players,{mode:this.meta.dungeonMode==='dungeon'?'dungeon':'arena',teamBattle:this.meta.dungeonMode==='arena-team',masterId:this.meta.dungeonMode==='dungeon'?this.meta.ownerUserId:null});let last=Date.now(),acc=0,sendAt=0;
    // Physics and packet cadence are independent. Clients predict their own movement
    // and interpolate remote actors between authoritative 30 Hz simulation ticks.
    // Five or more players receive 10 Hz state updates; smaller rooms receive 15 Hz.
    // Recipients share cleaned entity records and compound serialization per tick.
    const simStep=1/30;
    this.dwTimer=setInterval(()=>{try{
      if(this.meta.phase!=='playing'||!this.users.size){this._stopDungeon();return;}
      const time=Date.now();acc+=Math.min(.12,(time-last)/1000);last=time;
      let steps=0;while(acc>=simStep&&steps<4){this.dw.step(simStep);acc-=simStep;steps++;}
      if(steps===4&&acc>=simStep)acc=0; // never let a stalled room enter a catch-up spiral
      // Encode once per user, including when reconnecting sockets briefly overlap.
      const sendPeriod=1000/(this.users.size>=5?10:15);
      if(time-sendAt>=sendPeriod-1){sendAt=sendAt?sendAt+sendPeriod:time;if(time-sendAt>sendPeriod)sendAt=time;for(const [id,ws]of this.userSockets)if(this.users.has(id)&&hasOpenTransport(ws)){const packet=this.dw.packet(id);if(packet&&!this._send(ws,'dw_packet',{packet}))this.dw.encoders.delete(id);}}
      if(this.dw.game.result){const result=this.dw.game.result;this._broadcast('result',{mode:this.meta.mode,done:true,...result});this._stopDungeon();this._endAndBackToLobby(3000);}
    }catch(error){console.error('Dungeon room tick',error);this._stopDungeon();this._broadcast('system',{text:'던전 연결이 종료되었습니다. 방에서 다시 시작해 주세요.'});this._endAndBackToLobby(0);}},1000/30);
  }
  _stopAuthority(){clearInterval(this.authorityTimer);this.authorityTimer=null;this.authority=null;}
  _startAuthority(){
    this._stopAuthority();
    const roster=[...this.users].filter(([id])=>id!==this._cpuUid()).map(([id,u])=>({sessionId:id,nick:u.nick,seat:u.seat,team:u.team})).sort((a,b)=>a.seat-b.seat);
    const runtime=new AuthoritativeRoom(this.meta.mode,roster,this.meta.battleMode||'solo',now());this.authority=runtime;
    const timer=this.authorityTimer=setInterval(()=>{
      if(this.authority!==runtime){clearInterval(timer);return;}
      if(this.meta.phase!=='playing'||!this.userSockets.size){this._stopAuthority();return;}
      try{
        const stamp=now();runtime.step(stamp,this.meta.ownerUserId);
        if(runtime.isReady()&&runtime.due(stamp)){const p=runtime.packet(stamp);this._broadcast(p.type,p.data);}
        const result=runtime.result();if(result){clearInterval(this.authorityTimer);this.authorityTimer=null;this._broadcast('result',result);this._endAndBackToLobby(2500);}
      }catch(error){console.error('authoritative room',runtime.mode,error);this._stopAuthority();this._broadcast('system',{text:'게임 서버 오류로 종료되었습니다. 다시 시작해 주세요.'});this._endAndBackToLobby(0);}
    },['waterblast','starpaint'].includes(runtime.mode)?1000/30:50);
  }
  _stopMalrangEngine(){if(this.ml?.engineTimer){clearInterval(this.ml.engineTimer);this.ml.engineTimer=null;}if(this.ml)this.ml.engine=null;}
  _startMalrangEngine(m){
    this._stopMalrangEngine();m.engine=createMalrangEngine(m,now());
    const timer=m.engineTimer=setInterval(()=>{
      if(this.ml!==m){clearInterval(timer);return;}
      if(m.ended||this.meta.phase!=='playing'||!this.userSockets.size){this._stopMalrangEngine();return;}
      try{const stamp=now();m.engine.step(stamp);const winner=m.engine.winner();
        if(winner||stamp-m.lastWorld>=95){const packet=m.engine.packet();m.latest=packet;m.lastWorld=stamp;this._broadcast('ml_world',packet);}
        if(winner)this._finishMalrang(winner);
      }catch(error){console.error('malrang engine',error);this._finishMalrang(null,'게임 서버 오류로 종료되었습니다.');}
    },1000/30);
  }
  // 한 명이 나가도 2명 이상 남으면 계속, 1명만 남으면 그 사람이 승리.
  _malrangLeave(uid){
    const m=this.ml;if(!m||m.ended)return;const sid=String(uid);if(!m.roster.some(p=>p.sid===sid))return;
    (m.left||(m.left=new Set)).add(sid);
    const rest=m.roster.filter(p=>!m.left.has(p.sid));
    if(rest.length<=1){this._finishMalrang(rest[0]?.sid||null,'다른 참가자가 모두 퇴장했습니다.');return;}
    const nick=m.roster.find(p=>p.sid===sid)?.nick||this.users.get(sid)?.nick||'플레이어';
    this._broadcast('system',{text:`{nick} 님이 퇴장했습니다. 남은 {rest.length}명이 계속합니다.`,ts:now()});
    if(!m.go&&rest.every(p=>m.ready.has(p.sid))){m.go=true;m.wireVersion=2;clearTimeout(m.timer);this._startMalrangEngine(m);if(m.mode==='hard'){m.endsAt=now()+180000;m.timer=setTimeout(()=>{if(this.ml===m)this._finishMalrang(null,'3분 안에 완성한 참가자가 없습니다.');},180000);}this._broadcast('ml_go',{matchId:m.matchId,remainingMs:m.endsAt?180000:null,wireVersion:m.wireVersion});}
  }
  _finishMalrang(winnerSid,reason=''){
    const m=this.ml;if(!m||m.ended)return;m.ended=true;clearTimeout(m.timer);this._stopMalrangEngine();
    const winner=m.roster.find(p=>p.sid===winnerSid);const out={matchId:m.matchId,winnerSid:winner?.sid||null,winnerNick:winner?.nick||'',reason};
    this._broadcast('ml_end',out);this._broadcast('result',{...out,mode:'malrang',done:true});this._endAndBackToLobby(4500);
  }
  _freezeMatchTimers(){
    this._stopActiveMatchGuard();
    // Keep the last authoritative snapshot until the result screen ends. Do not
    // destroy engines here; reconnect/read-only sync may still need their state.
    const intervals=[[this,'authorityTimer'],[this,'dwTimer'],[this,'gkTimer'],[this.tg,'engineTimer'],[this.st,'tick'],[this.sc,'engineTimer'],[this.ml,'engineTimer'],[this.mf,'tickTimer'],[this.jr,'tickTimer'],[this.sk,'timer'],[this.mx,'timer'],[this.br,'objectiveTimer']];
    const timeouts=[[this,'_duelNextTimer'],[this.tg,'timer'],[this.st,'timer'],[this.st,'_timer'],[this.pb,'playerTimer'],[this.sc,'timer'],[this.sc,'transitionTimer'],[this.sc,'posBroadcastTimer'],[this.ml,'timer'],[this.mf,'endTimer'],[this.br,'clockTimer'],[this.da,'timer']];
    for(const [owner,key] of intervals)if(owner?.[key]!=null){clearInterval(owner[key]);owner[key]=null;}
    for(const [owner,key] of timeouts)if(owner?.[key]!=null){clearTimeout(owner[key]);owner[key]=null;}
  }
  _endAndBackToLobby(delayMs){
    // Several clients may report the same shared game end nearly simultaneously.
    // Schedule exactly one reset/backToRoom broadcast for the room.
    if (this._backToLobbyTimer) return;
    this._freezeMatchTimers();
    const d = Number(delayMs || 0),mathfrontId=this.meta.mode==='mathfront'?this.mf?.startPayload?.matchId||'':'';
    this._backToLobbyTimer = setTimeout(()=>{
      this._backToLobbyTimer = null;
      if(mathfrontId&&this.mf?.startPayload?.matchId!==mathfrontId)return;
      if(mathfrontId)this._mfLastMatchId=mathfrontId;
      this._resetMatchState(true);
      if(!this.userSockets.size){this._retireRoom();return;}
      this.meta.phase='lobby';this.meta.status='waiting';
      this._stopCpu();this._removeCpuUser();
      this._recalcHost();this._applyHostFlags();

      // reset ready
      for (const u of this.users.values()){
        u.ready = false;
      }

      // update attachments
      for (const [ws, uid] of this.sockets.entries()){
        if (!uid) continue;
        const u = this.users.get(uid);
        if (!u) continue;
        wsSetAttachment(ws, { uid, nick: u.nick, ready: !!u.ready, seat: u.seat, team:u.team, isHost:u.isHost });
      }

      this._scheduleLobbyUpdate();
      this._broadcast("backToRoom", { resetReady:true,...(mathfrontId?{mode:'mathfront',matchId:mathfrontId}:{}) });
      this._broadcast("room_state", this._snapshot());
    }, d);
  }

  async fetch(request){
    const url = new URL(request.url);
    const path = url.pathname;
    const upgrade = request.headers.get("Upgrade") || "";

    // path must be /ws/room/:roomId
    const m = path.match(/^\/ws\/room\/([^/]+)$/);
    const reqRoomId = m ? decodeURIComponent(m[1]) : "";

    if (reqRoomId && !this.meta.roomId){
      this.meta.roomId = reqRoomId;
    }

    await this._ensureRoomLoaded();
    if(reqRoomId&&this.meta.roomId&&reqRoomId!==this.meta.roomId)return new Response("Room identity mismatch",{status:409});

    if (path === '/internal/health'||path === '/internal/retireEmpty'){
      const roomId = safeId(url.searchParams.get('roomId') || this.meta.roomId || '');
      if(roomId&&this.meta.roomId&&roomId!==this.meta.roomId)return json({ok:false,reason:'room-identity-mismatch'},{status:409});
      if (roomId && !this.meta.roomId) this.meta.roomId = roomId;

      // IMPORTANT: health checks must never judge a live game socket by wall-clock
      // silence. Browser timers can be delayed/throttled (PC, WhaleBook, background
      // tabs, iframe transitions), so a valid connection may legitimately go longer
      // than the client heartbeat interval without sending a room-level message.
      //
      // A socket returned by Durable Object getWebSockets() is the source of truth for
      // room liveness here. We only prune users whose authenticated socket is actually
      // absent; we do NOT close sockets from this health endpoint.
      const liveUsers=new Set(),peers=new Set(this.sockets.keys());let pending=!!this._soccerDisconnectTimers?.size;
      try{for(const ws of this.state.getWebSockets())peers.add(ws);}catch(_){}
      for(const ws of peers){
        if(ws.readyState!==1)continue;
        const uid=safeId(wsGetAttachment(ws)?.uid||this.sockets.get(ws)||'');
        if(!uid){const deadline=Number(wsGetAttachment(ws)?.helloDeadline);if(deadline&&deadline<=now())continue;pending=true;continue;}if(uid!==this._cpuUid())liveUsers.add(uid);
      }
      // Health is observation only. Retirement is explicit and rechecks liveness.
      if(path==='/internal/retireEmpty'){
        if(pending||liveUsers.size)return json({ok:true,retired:false});
        await this._retireRoom(false);
        return json({ok:true,retired:true});
      }
      return json({ok:true,empty:!pending&&liveUsers.size===0,pending,players:liveUsers.size});
    }

    if (upgrade.toLowerCase() === "websocket" && m){
      // A retired room cannot accept a join while LobbyDO finishes removing it.
      if(this._retired)return new Response('Room removed',{status:404});
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      if(this._hibernatingSockets)this.state.acceptWebSocket(server);else server.accept();

      // store path hint for this socket for hello_room
      server._pathHint = path;

      this.sockets.set(server, "");
      const helloDeadline=now()+12000;
      wsSetAttachment(server, { uid:"", nick:"", ready:false, seat:99,roomId:reqRoomId,helloDeadline });
      this._wireSocket(server);this._trackRoomHello(server,helloDeadline);
      const metaLoad=this._pullMetaFromLobby(reqRoomId);this.state.waitUntil?.(metaLoad);

      return new Response(null, { status:101, webSocket: client });
    }

    return new Response("Not found", { status:404 });
  }
}




