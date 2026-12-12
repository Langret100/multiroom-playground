(function(){
  // Older Workers classify unknown mode IDs as tournaments. Carry Slime Arena
  // over the existing co-op mode; decode its reserved title tag at every entry.
  const WATERBLAST_TAG = "[WB]";
  function roomTitleLimit(mode){ return mode === "bloomshot" ? 26 : mode === "waterblast" ? 30 - WATERBLAST_TAG.length : 30; }
  function wireRoomOptions(opts){
    if(opts?.mode === "bloomshot") return {...opts,mode:"suhaktokki",title:"[BS]"+safeText(opts.title||"블룸샷",26)};
    if(opts?.mode !== "waterblast") return opts || {};
    return {...opts, mode:"togester", title:WATERBLAST_TAG + safeText(opts.title || "슬라임 아레나", roomTitleLimit(opts.mode))};
  }
  function clientRoomMeta(meta){
    if(meta?.mode === "suhaktokki" && String(meta.title||"").startsWith("[BS]"))return {...meta,mode:"bloomshot",title:meta.title.slice(4)};
    if(meta?.mode === "togester" && String(meta.title || "").startsWith(WATERBLAST_TAG)){
      return {...meta, mode:"waterblast", title:meta.title.slice(WATERBLAST_TAG.length)};
    }
    return meta;
  }
  function nowHHMM(){
    const d = new Date();
    const hh = String(d.getHours()).padStart(2,'0');
    const mm = String(d.getMinutes()).padStart(2,'0');
    return `${hh}:${mm}`;
  }

  function safeText(x, max=200){
    return String(x ?? "").replace(/[\r\n\t]/g, " ").slice(0, max);
  }

  function setStatus(text, kind="info"){
    const el = document.querySelector("#statusBanner");
    if (!el) return;
    el.className = `status ${kind}`;
    el.textContent = text;
    el.style.display = text ? "block" : "none";
  }

  // ---- Lightweight Colyseus-compatible wrapper over Cloudflare Workers WS ----
  class LiveMap extends Map{
    constructor(){ super(); this.onAdd = null; this.onRemove = null; }
    set(key, value){
      const existed = this.has(key);
      super.set(key, value);
      if(!existed && typeof this.onAdd === "function") this.onAdd(value, key);
      return this;
    }
    delete(key){
      const existed = this.has(key);
      const val = this.get(key);
      const res = super.delete(key);
      if(existed && typeof this.onRemove === "function") this.onRemove(val, key);
      return res;
    }
    clear(){
      // trigger onRemove for all
      if(typeof this.onRemove === "function"){
        for(const [k,v] of this.entries()) this.onRemove(v,k);
      }
      super.clear();
    }
  }

  function buildRoomState(){
    const st = {
      title: "방",
      mode: "stackga",
      phase: "lobby",      // lobby | playing
      allReady: false,
      playerCount: 0,
      maxClients: 4,
      // Colyseus MapSchema-like:
      players: new LiveMap(),   // key: sessionId(userId) -> {nick,ready,isHost}
      order: new LiveMap(),     // key: sessionId -> seat number
      onChange: null
    };
    return st;
  }

  class RoomConnection{
    constructor(ws, kind, opts){
      this.ws = ws;
      this.kind = kind; // "lobby" or "room"
      this.sessionId = opts.sessionId || "";
      this.id = opts.roomId || ""; // for create() return compatibility
      this.protocolVersion = "";
      this.nativeStateRelay = false;
      this.state = buildRoomState();
      this._handlers = new Map(); // type -> [fn]
      this._latestLobby = new Map();this._pendingLobbySystem=[];this._latestMathfront=new Map();
      this._helloOk = new Promise((res,reject)=>{ this._helloResolve = res;this._helloReject=reject; });
      this._helloOk.catch(()=>{});
      this._stateReady = new Promise((res,reject)=>{ this._stateResolve = res;this._stateReject=reject; });
      this._stateReady.catch(()=>{});
      ws.onmessage = (ev)=> this._onWsMessage(ev);
      ws.onclose = ()=> {
        const error=new Error("입장 전에 서버 연결이 종료되었습니다.");
        this._helloReject?.(error);this._stateReject?.(error);
      };
    }
    onMessage(type, fn){
      const arr = this._handlers.get(type) || [];
      arr.push(fn);
      this._handlers.set(type, arr);
      if(this.kind==='lobby'&&this._latestLobby.has(type)){try{fn(this._latestLobby.get(type));}catch(_){}}
      if(this.kind==='lobby'&&type==='system'){for(const msg of this._pendingLobbySystem.splice(0)){try{fn(msg);}catch(_){}}}
      if(this.kind==='room'&&this._latestMathfront.has(type)){const pending=this._latestMathfront.get(type);queueMicrotask(()=>{if(this._latestMathfront.get(type)===pending)try{fn(pending);}catch(_){}});}
    }
    _emit(type, payload){
      if(this.kind==='room'&&['started','mf_start'].includes(type)&&(payload?.mode==='mathfront'||payload?.startPayload?.mode==='mathfront')){payload={...payload,_mfReceivedAt:globalThis.performance?.now?.()||0};this._latestMathfront.set(type,payload);}
      if(this.kind==='room'&&type==='backToRoom'&&(!this._mathfrontMatchId||payload?.matchId===this._mathfrontMatchId))this._latestMathfront.clear();
      if(this.kind==='lobby'&&(type==='rooms'||type==='presence'))this._latestLobby.set(type,payload);
      const arr = this._handlers.get(type);
      if(this.kind==='lobby'&&type==='system'&&!arr?.length){this._pendingLobbySystem.push(payload);if(this._pendingLobbySystem.length>20)this._pendingLobbySystem.shift();}
      if(arr){ for(const fn of arr){ try{ fn(payload); }catch(e){} } }
    }
    send(type, payload){
      if(this.kind==='room'&&this.state.mode==='bloomshot'&&type.startsWith('bs_')){
        if(type==='bs_quit'){this.leave();return;}
        // BloomShot host authority must match the room/server rule.  Some clients
        // receive the seat map before the players[].isHost flag; seat 0 is still
        // authoritative in that window.  Requiring only isHost silently dropped
        // the first host snapshot on mixed devices and left peers on 'connecting'.
        const me=this.state.players.get(this.sessionId);
        const mySeat=Number(this.state.order.get(this.sessionId));
        const host=typeof me?.isHost==="boolean"?me.isHost:(Number.isFinite(mySeat)&&mySeat===0);
        if((type==='bs_state'||type==='bs_over')&&!host)return;
        if(type==='bs_over'){this.ws.send(JSON.stringify({t:'sk_over',d:{}}));return;}
        if(type==='bs_sync'&&host){queueMicrotask(()=>this._emit('bs_state',{state:this._bloomSnapshot||null,hostTime:Date.now()}));return;}
        this.ws.send(JSON.stringify({t:'duel_event',d:{event:{ns:'bloomshot-v3',type,...payload}}}));return;
      }
      // translate legacy colyseus message names to server protocol
      const msg = translateOut(this.kind, type, payload);
      if(!msg) return;
      if(this.ws.readyState===1)this.ws.send(JSON.stringify(msg));
    }
    leave(){
      try{ this.ws.close(1000, "leave"); }catch(_){}
    }
    _applyStateSnapshot(snap){
      // snap: {meta, players:[...]}
      const meta = clientRoomMeta(snap.meta || {});
      if(this.state.mode==='mathfront'&&this.state.phase==='playing'&&this._mathfrontMatchId&&meta.mode==='mathfront'&&meta.mfMatchId!==this._mathfrontMatchId)return;
      this.state.title = meta.title ?? this.state.title;
      this.state.mode  = meta.mode  ?? this.state.mode;
      this.state.malrangMode=meta.malrangMode||"normal";this.state.stackMode=meta.stackMode||"items";this.state.battleMode=meta.battleMode||"solo";
      if(meta.mode==='dungeonwarden')this.state.dungeonMode=meta.dungeonMode||"arena";
      if(meta.phase==='lobby')this._bloomSnapshot=null;
      this.state.phase = meta.phase ?? this.state.phase;
      this.state.randomGame = !!meta.randomGame;
      this.state.maxClients = meta.maxClients ?? this.state.maxClients;

      const playersArr = Array.isArray(snap.players) ? snap.players : [];
      const desired = new Set(playersArr.map(p=> String(p.sessionId)));

      // remove missing
      for(const sid of Array.from(this.state.players.keys())){
        if(!desired.has(String(sid))){
          this.state.players.delete(sid);
          this.state.order.delete(sid);
        }
      }

      // add/update
      for(const p of playersArr){
        const sid = String(p.sessionId);
        const val = {
          nick: p.nick || "Player",
          ready: !!p.ready,
          isHost: typeof p.isHost==="boolean"?p.isHost:undefined,team:p.team==='red'?'red':'blue'
        };
        // update without triggering onAdd if exists: just set (our LiveMap triggers only on new keys)
        this.state.players.set(sid, val);
        this.state.order.set(sid, Number(p.seat ?? 99));
      }

      // derived
const CPU_SID = "__cpu__";
const humans = playersArr.filter(p => String(p.sessionId) !== CPU_SID);
this.state.playerCount = humans.length;

// Host does not need to be ready; only non-host human players must be ready.
const nonHost = humans.filter(p => !p.isHost);
const COOP_MODES = new Set(["malrang","bloomshot","togester","snaketail","suhaktokki","drawanswer","mathexplorer","math-explorer","backrooms3d","soccer","geumchikeo","starpaint","waterblast","dungeonwarden"]);
const isCoop = COOP_MODES.has(String(this.state.mode||""));
const isDuel = !isCoop;
const isSoccer = (String(this.state.mode||"") === "soccer");

if (isDuel && humans.length === 1){
  // 1인 듀얼은 서버가 CPU를 붙여 시작하므로 ready 조건을 true로 봄(프론트 UX용)
  this.state.allReady = true;
} else {
  const soloCoopOk = isCoop && humans.length === 1 && new Set(["malrang","bloomshot","suhaktokki","snaketail","mathexplorer","math-explorer","starpaint","dungeonwarden"]).has(String(this.state.mode||""));
  const baseReady = soloCoopOk || (humans.length >= 2 && nonHost.length >= 1 && nonHost.every(p=> !!p.ready));
  // 수학축구: 반드시 짝수 인원(2·4·6·8)이어야 시작 가능
  const evenOk = !isSoccer || (humans.length % 2 === 0);
  this.state.allReady = baseReady && evenOk;
}
      if (this._stateResolve){ try{ this._stateResolve(true); }catch(_){} this._stateResolve = null; }
      if(typeof this.state.onChange === "function") {
        try{ this.state.onChange(); }catch(e){}
      }
    }
    _onWsMessage(ev){
      let msg;
      try{ msg = JSON.parse(ev.data); }catch(_){ return; }
      // handle state snapshots internally
      if(msg.t === "room_state" && this.kind === "room"){
        this._applyStateSnapshot(msg.d || {});
        return;
      }

      if(this.kind==='room'&&this.state.mode==='bloomshot'&&msg.t==='duel_event'){
        const e=msg.d?.event,sid=String(msg.d?.sid||'');if(e?.ns!=='bloomshot-v3')return;
        // Do not throw away the first BloomShot sync solely because a room_state
        // phase/host flag arrived a few milliseconds later on another device.
        // Sender authority follows the same server rule: explicit host OR seat 0.
        if(e.type==='bs_state'){
          const sender=this.state.players.get(sid),senderSeat=Number(this.state.order.get(sid));
          const senderIsHost=typeof sender?.isHost==="boolean"?sender.isHost:(Number.isFinite(senderSeat)&&senderSeat===0);
          if(!senderIsHost)return;
          this._bloomSnapshot=e.state;this._emit('bs_state',{state:e.state,hostTime:e.state?.hostTime});
        }
        if(e.type==='bs_input')this._emit('bs_input',{from:sid,input:e.input});
        if(e.type==='bs_sync')this._emit('bs_sync',{from:sid});
        return;
      }
      if(this.kind==='room'&&['started','mf_start'].includes(msg.t)&&msg.d?.startPayload?.mode==='mathfront')this._mathfrontMatchId=String(msg.d.startPayload.matchId||'');
      const translated = translateIn(this.kind, msg);
      if(!translated) return;

      if(translated.__sessionId){
        this.sessionId = translated.__sessionId;
        this.protocolVersion = String(translated.__protocolVersion || "");
        this.nativeStateRelay=!!msg.d?.nativeStateRelay;
        if (this._helloResolve) { try{ this._helloResolve(this.sessionId); }catch(_){ } this._helloResolve = null; }
        return;
      }

      if(this.kind === "room" && this.state.mode === "waterblast" &&
          ["started","result"].includes(translated.type) && translated.payload?.mode === "togester"){
        translated.payload = {...translated.payload, mode:"waterblast"};
      }
      if(this.kind==='room'&&this.state.mode==='bloomshot'&&['started','result'].includes(translated.type))translated.payload={...translated.payload,mode:'bloomshot'};
      this._emit(translated.type, translated.payload);
    }
  }

  function translateOut(kind, legacyType, payload){
    if(kind === "lobby"){
      if(legacyType === "chat") return { t:"lobby_chat", d:{ text: safeText(payload?.text, 300) } };
      if(legacyType === "presence") return { t:"presence", d:{} };
      if(legacyType === "list_rooms") return {t:"list_rooms",d:{}};
      return null;
    }
    if(kind === "room"){
      if(legacyType === "chat") return { t:"room_chat", d:{ text: safeText(payload?.text, 300) } };
      if(legacyType === "ready") {
        const v = (typeof payload === "boolean") ? payload : !!(payload && (payload.ready ?? payload.v));
        return { t:"ready", d:{ v } };
      } // room.js sends boolean
      if(legacyType === "start") {
        // Keep the host's selected options. In particular, MathExplorer reads
        // coopDifficulty from this payload when constructing game_start.
        return {
          t:"start",
          d:{
            cpuDifficulty: safeText(payload?.cpuDifficulty, 12),
            stackMode: payload?.stackMode==='normal'?'normal':'items',
            coopDifficulty: Number(payload?.coopDifficulty ?? 1) || 1
          }
        };
      }
      // relay game messages as-is
      const passthrough = new Set([
        "duel_state","duel_event","duel_over",
        // DrawAnswer
        "da_state","da_word","da_draw","da_clear","da_replay","da_chat","da_over","da_sync",
        // Togester
        "tg_state","tg_players","tg_level","tg_button","tg_buttons","tg_reset","tg_push","tg_item","tg_floors","tg_floor","tg_floor_remove","tg_boxes","tg_box_impulse","tg_puzzle","tg_floor_quota","tg_over","tg_sync","tg_boxes","tg_box_impulse","tg_puzzle","tg_floor_quota",
        // SnakeTail
        "st_state","st_timer","st_foods","st_spawn","st_eat","st_eaten","st_players","st_scores","st_event","st_over",
        // Soccer
        "sc_pos","sc_ball","sc_goal","sc_stun","sc_over","sc_sync","sc_math_submit","sc_time_ping",
        // misc
        "frame","match"
      ]);
      if(passthrough.has(legacyType)) return { t: legacyType, d: payload ?? {} };
      return { t: legacyType, d: payload ?? {} };
    }
    return null;
  }

  function translateIn(kind, msg){
    if(kind === "lobby"){
      if(msg.t === "hello_ok") return { __sessionId: msg.d?.userId || "", __protocolVersion: msg.d?.protocolVersion || "" };
      if(msg.t === "lobby_chat") return { type:"chat", payload: msg.d };
      if(msg.t === "system") return { type:"system", payload: msg.d };
      if(msg.t === "presence") return { type:"presence", payload: msg.d };
      if(msg.t === "rooms") return { type:"rooms", payload: Array.isArray(msg.d) ? msg.d.map(clientRoomMeta) : {...msg.d, list:(msg.d?.list || []).map(clientRoomMeta)} };
      if(msg.t === "room_created") return { type:"room_created", payload: msg.d };
      return null;
    }
    if(kind === "room"){
      if(msg.t === "hello_ok") return { __sessionId: msg.d?.userId || "", __protocolVersion: msg.d?.protocolVersion || "" };
      // room_state handled internally
      if(msg.t === "room_chat") return { type:"chat", payload: msg.d };
      if(msg.t === "system") return { type:"system", payload: msg.d };
      if(msg.t === "started") return { type:"started", payload: msg.d };
      if(msg.t === "match") return { type:"match", payload: msg.d };
      if(msg.t === "result") return { type:"result", payload: msg.d };
      if(msg.t === "backToRoom") return { type:"backToRoom", payload: msg.d };
      // relay game events
      const passthrough = new Set([
        "dw_packet","dw_mode","ml_start","ml_go","ml_input","ml_world","ml_end",
        "duel_state","duel_event",
        // DrawAnswer
        "da_state","da_word","da_draw","da_clear","da_replay","da_chat","da_over",
        // Togester
        "tg_players","tg_level","tg_button","tg_buttons","tg_reset","tg_push","tg_item","tg_floors","tg_floor","tg_floor_remove","tg_boxes","tg_box_impulse","tg_puzzle","tg_floor_quota",
        // Bloomshot
        "bs_input","bs_state","bs_over",
        // StarPaint
        "pb_input","pb_state","pb_over",
        // SnakeTail
        "st_timer","st_foods","st_spawn","st_eaten","st_players","st_scores","st_event",
        // SuhakTokki (coop)
        "sk_msg",
        // MathExplorer (coop)
        "mx_msg",
        "mf_msg","mf_start",
        // Backrooms3d (coop)
        "br_msg","br_batch",
        // Soccer (coop) — server → client relays (positions/ball/score/timer/roster/end)
        "sc_timer","sc_players","sc_ball","sc_goal","sc_stun","sc_end","sc_goal_sync","sc_roster",
        "sc_round_state","sc_round_progress","sc_math_ack","sc_score_sync","sc_time_pong",
        "sc_math_start","sc_math_progress","sc_math_result",
        // misc
        "frame"
      ]);
      if(passthrough.has(msg.t)) return { type: msg.t, payload: msg.d };
      return null;
    }
    return null;
  }

  class CFClient{
    constructor(){
      const cfgWs = (window.APP_CONFIG && window.APP_CONFIG.SERVER_ENDPOINT) || "";
      const cfgHttp = (window.APP_CONFIG && window.APP_CONFIG.SERVER_HTTP) || "";

      // Persisted override (useful for QA / different deployments)
      const savedWs = (()=>{ try{ return localStorage.getItem("server_endpoint") || ""; }catch(_){ return ""; } })();

      const host = (window.location && window.location.hostname) || "";
      const isLocal = (host === "localhost" || host === "127.0.0.1");

      // Candidate endpoints to probe (first successful WS wins)
      const candidates = [];
      const push = (x)=>{ if(!x) return; const v = String(x).replace(/\/+$/,''); if(v && !candidates.includes(v)) candidates.push(v); };

      push(cfgWs);
      push(savedWs);
      if(isLocal){
        // Colyseus default
        push("ws://localhost:2567");
        push("ws://127.0.0.1:2567");
        // Worker dev (wrangler)
        push("ws://127.0.0.1:8787");
      } else if(!candidates.length){
        // Same-origin guess (for custom reverse proxy deployments)
        try{
          const proto = (window.location && window.location.protocol === "https:") ? "wss://" : "ws://";
          push(proto + window.location.host);
        }catch(_){ }
      }

      // Default fallback (kept for backward-compat)
      if(!candidates.length) push("ws://127.0.0.1:2567");

      this._candidates = candidates;

      // Initialize to config value (may be replaced by probing)
      const wsBase = candidates[0];
      const httpBase = (cfgHttp || wsBase.replace(/^ws(s?):\/\//,"http$1://"));
      this.wsBase = wsBase;
      this.httpBase = String(httpBase).replace(/\/+$/,'');
    }

    async _openWithProbe(path){
      let lastErr = null;
      for(const base of (this._candidates || [])){
        const url = base.replace(/\/+$/,'') + path;
        let ws;
        try{
          ws = new WebSocket(url);
          await waitOpen(ws);
          // Success: pin endpoint for subsequent connections + persist
          this.wsBase = base.replace(/\/+$/,'');
          this.httpBase = this.wsBase.replace(/^ws(s?):\/\//,"http$1://");
          try{ localStorage.setItem("server_endpoint", this.wsBase); }catch(_){ }
          return ws;
        }catch(e){
          lastErr = e;
          try{ ws?.close(); /* best effort close */
            // In some browsers ws may be OPEN even if waitOpen threw; closing is safe.
            // eslint-disable-next-line no-undef
          }catch(_){ }
        }
      }
      throw (lastErr || new Error("ws error"));
    }
    async joinOrCreate(roomName, opts){
      if(roomName !== "lobby_room") throw new Error("Only lobby_room supported in CF mode");
      const ws = await this._openWithProbe("/ws/lobby");
      const conn = new RoomConnection(ws, "lobby", {});
      const nick = opts?.nick || localStorage.getItem("nick") || "Player";
      // waitOpen done in probe
      const user_id = (sessionStorage.getItem("user_id") || localStorage.getItem("user_id") || "");
      let returningLobby=false;
      try{returningLobby=sessionStorage.getItem("playground_lobby_announced")===String(user_id||nick);}catch(_){}
      ws.send(JSON.stringify({ t:"hello", d:{ nick, user_id, returningLobby } }));
      try{await waitReady(conn._helloOk,12000,"서버의 입장 확인 응답이 없습니다.");}catch(error){try{ws.close();}catch(_){}throw error;}
      try{sessionStorage.setItem("playground_lobby_announced",String(user_id||nick));}catch(_){}
      // hello already pushes both collections. Only recover a missing initial packet.
      setTimeout(()=>{if(ws.readyState!==1)return;for(const [type,request] of [["presence","presence"],["rooms","list_rooms"]])if(!conn._latestLobby.has(type))conn.send(request,{});},1500);
      return conn;
    }
    async joinById(roomId, opts){
      opts?.onProgress?.("socket");
      const ws = await this._openWithProbe("/ws/room/" + encodeURIComponent(roomId));
      opts?.onProgress?.("room");
      const conn = new RoomConnection(ws, "room", { roomId });
      const nick = opts?.nick || localStorage.getItem("nick") || "Player";
      // waitOpen done in probe

      // IMPORTANT: Room requires hello_room first; then it replies with hello_ok.
      const user_id = (sessionStorage.getItem("user_id") || localStorage.getItem("user_id") || "");
      ws.send(JSON.stringify({ t:"hello_room", d:{ nick, user_id } }));

      try{await waitReady(conn._helloOk,12000,"서버의 입장 확인 응답이 없습니다.");}catch(error){try{ws.close();}catch(_){}throw error;}
      // Never expose the default local room state (stackga/4 players) as if it were
      // authoritative. The first room_state must arrive before room.js initializes UI.
      try{await waitReady(conn._stateReady,5000,"방 정보 응답이 없습니다.");}catch(error){try{ws.close();}catch(_){}throw error;}
      return conn;
    }
    async create(roomName, opts){
      if(roomName !== "game_room") throw new Error("Only game_room supported in CF mode");
      const res = await fetch(this.httpBase + "/api/rooms", {
        method:"POST",
        headers:{ "content-type":"application/json" },
        body: JSON.stringify(wireRoomOptions({...opts,creatorUserId:sessionStorage.getItem("user_id")||localStorage.getItem("user_id")||""}))
      });
      if(!res.ok) throw new Error("Create room failed");
      const data = await res.json();
      return { id: data.roomId };
    }
    async getAvailableRooms(roomName){
      if(roomName !== "game_room") return [];
      const res = await fetch(this.httpBase + "/api/rooms", { method:"GET", cache:"no-store" });
      if(!res.ok) throw new Error("rooms fetch failed");
      const data = await res.json();
      // match Colyseus getAvailableRooms shape
      return (data.list || []).map(clientRoomMeta).map(r => ({
        roomId: r.roomId,
        clients: r.players,
        maxClients: r.maxPlayers,
        metadata: { title: r.title, mode: r.mode, status: r.status, randomGame:!!r.randomGame }
      }));
    }
  }

  function waitReady(promise,ms,message){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error(message)),ms);promise.then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});});}
  function waitOpen(ws){
    return new Promise((resolve,reject)=>{
      const to = setTimeout(()=>reject(new Error("ws timeout")), 8000);
      ws.onopen = ()=>{ clearTimeout(to); resolve(); };
      ws.onerror = (e)=>{ clearTimeout(to); reject(new Error("서버 연결에 실패했습니다.")); };
      ws.onclose = ()=>{clearTimeout(to);reject(new Error("서버 연결이 종료되었습니다."));};
    });
  }

  function makeClient(){
    return new CFClient();
  }

  // Build marker for debugging deployments
  window.__BUILD_ID = "20261212-review2";
  window.Net = { nowHHMM, makeClient, safeText, setStatus, roomTitleLimit };
})();

