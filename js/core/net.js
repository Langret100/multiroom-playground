(function(){
  // Older Workers classify unknown mode IDs as tournaments. Carry Slime Arena
  // over the existing co-op mode; decode its reserved title tag at every entry.
  const WATERBLAST_TAG = "[WB]";
  function roomTitleLimit(mode){ return mode === "bloomshot" ? 26 : mode === "waterblast" ? 30 - WATERBLAST_TAG.length : 30; }
  function wireRoomOptions(opts){ return opts || {}; }
  function clientRoomMeta(meta){
    if(meta?.mode==='math-explorer')return {...meta,mode:'mathexplorer'};
    if(meta?.nativeMode===true)return meta;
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
      this.lastSentAt=Date.now();
      this.roomAutoPing=false;
      this.state = buildRoomState();
      this._handlers = new Map(); // type -> [fn]
      this._latestLobby = new Map();this._pendingLobbySystem=[];this._latestMathfront=new Map();this._pendingCoopStart=null;
      this._helloOk = new Promise((res,reject)=>{ this._helloResolve = res;this._helloReject=reject; });
      this._helloOk.catch(()=>{});
      this._stateReady = new Promise((res,reject)=>{ this._stateResolve = res;this._stateReject=reject; });
      this._stateReady.catch(()=>{});
      this._bindSocket(ws);
    }
    _bindSocket(ws){
      this._clearMotionQueue();this._motionKey="";
      if(this.kind==='lobby'){this._clearLobbySnapshotRepair();this._lobbyReceived=new Set();}
      ws.onmessage = ev=>{if(this.ws===ws&&!this._leaving)this._onWsMessage(ev);};
      ws.onclose = ev=>{
        if(this.ws!==ws||this._leaving)return;
        this._clearMotionQueue();this._motionKey="";if(this.kind==='lobby')this._clearLobbySnapshotRepair();
        ws._recoveryCloseReason=ev?.reason;
        const error=new Error("서버 연결이 종료되었습니다.");
        this._helloReject?.(error);this._stateReject?.(error);
        if(!this._roomHello||this._recovering||ev?.reason==='recovery-failed')return;
        if(ev?.code===1008||ev?.reason==='replaced'||ev?.reason==='room-empty'||ev?.reason==='recovery-failed'){
          this._emit('connectionStatus',{state:'failed',reason:ev?.reason||'closed'});return;
        }
        // Only resume modes with an actual server-side reconnect grace; no blind
        // rejoin of a duel or an ended match (which could consume a new seat).
        const canResume=this.kind==='lobby'||this.state.phase==='lobby'||['soccer','backrooms3d','mathexplorer','math-explorer','suhaktokki','bloomshot','waterblast','starpaint','mathfront','dungeonwarden'].includes(this.state.mode);
        if(canResume)this._recoverRoom();else this._emit('connectionStatus',{state:'failed',reason:'match-not-resumable'});
      };
    }
    enableRoomRecovery(hello){this._roomHello=hello;}
    _gameMessageMatches(mode,type){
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
    _matchKey(p){const sp=p?.startPayload;return sp?String(p.mode||sp.mode||'')+':'+String(sp.matchId||sp.startId||sp.startedAt||sp.seed||''):'';}
    async _recoverRoom(){
      if(this._recovering||this._leaving)return;
      this._recovering=true;const until=Date.now()+6500,uid=this.sessionId,url=this.ws.url;
      const initialPhase=this.state.phase;let restored=false;let failureReason='recovery-timeout';
      this._emit('connectionStatus',{state:'reconnecting'});
      let attempt=0;
      try{
        while(!this._leaving&&Date.now()<until){
          let ws;
          try{
            ws=new WebSocket(url);this._recoverySocket=ws;
            await waitOpen(ws,Math.min(1800,Math.max(1,until-Date.now())));
            if(this._leaving)break;
            this.ws=ws;this._resumeHelloPending=true;this._resumePhaseBefore=initialPhase;
            this._resumeReturned=false;
            this._helloOk=new Promise((res,rej)=>{this._helloResolve=res;this._helloReject=rej;});
            this._stateReady=new Promise((res,rej)=>{this._stateResolve=res;this._stateReject=rej;});
            // Attach rejection handlers before any socket callback can run.
            this._helloOk.catch(()=>{});this._stateReady.catch(()=>{});
            this._bindSocket(ws);ws.send(JSON.stringify({t:this.kind==='lobby'?'hello':'hello_room',d:this._roomHello}));
            await waitReady(this.kind==='lobby'?this._helloOk:Promise.all([this._helloOk,this._stateReady]),Math.min(1800,Math.max(1,until-Date.now())), '재입장 확인 시간 초과');
            if(this._leaving)break;
            if(ws.readyState!==1||this.sessionId!==uid)throw new Error('세션 복원 실패');
            this._resumeHelloPending=false;this.lastSentAt=Date.now();this._recoverySocket=null;
            restored=true;this._recovering=false;
            // A disconnected browser can miss backToRoom entirely. The authenticated
            // room snapshot is the source of truth; clean up the old iframe once.
            if(this.kind==='room'&&initialPhase==='playing'&&this.state.phase==='lobby'&&!this._resumeReturned)this._emit('backToRoom',{resetReady:true,serverRestart:true,recovered:true});
            if(this.kind==='lobby')this._scheduleLobbySnapshotRepair(ws);
            this._emit('connectionStatus',{state:'connected',phase:this.state.phase});return;
          }catch(error){
            const reason=ws?._recoveryCloseReason;try{ws?.close();}catch(_){}
            if(reason==='upgrade-required'||reason==='replaced'||reason==='playing'||reason==='full'||reason==='room-meta-missing'||reason==='match-in-progress'||reason==='invalid-identity'){failureReason=reason;break;}
            if(!this._leaving&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,Math.min(250*2**attempt++,1000,Math.max(0,until-Date.now()))));
          }
        }
      }finally{
        this._recovering=false;this._resumeHelloPending=false;this._recoverySocket=null;
        if(!this._leaving&&!restored){try{this.ws?.close(1000,'recovery-failed');}catch(_){}this._emit('connectionStatus',{state:'failed',reason:failureReason});}
      }
    }
    onMessage(type, fn){
      const arr = this._handlers.get(type) || [];
      arr.push(fn);
      this._handlers.set(type, arr);
      if(this.kind==='lobby'&&this._latestLobby.has(type)){try{fn(this._latestLobby.get(type));}catch(_){}}
      if(this.kind==='lobby'&&type==='system'){for(const msg of this._pendingLobbySystem.splice(0)){try{fn(msg);}catch(_){}}}
      if(this.kind==='room'&&type==='started'&&this._pendingCoopStart){const pending=this._pendingCoopStart,match=this._activeMatchKey;this._pendingCoopStart=null;queueMicrotask(()=>{if(this.state.phase==='playing'&&this._activeMatchKey===match)try{fn(pending);}catch(_){}});}
      if(this.kind==='room'&&this._latestMathfront.has(type)){const pending=this._latestMathfront.get(type);queueMicrotask(()=>{if(this._latestMathfront.get(type)===pending)try{fn(pending);}catch(_){}});}
    }
    _emit(type, payload){
      if(this.kind==='room'&&type==='started'){
        const key=this._matchKey(payload);
        if(key&&key===this._activeMatchKey&&((this._recovering&&this._resumePhaseBefore==='playing')||payload?.startPayload?.matchId||payload?.startPayload?.startId||payload?.startPayload?.startedAt))return;
        if(key&&key!==this._activeMatchKey){this._clearMotionQueue();this._motionKey="";this._activeMatchKey=key;}
      }
      if(type==='backToRoom'){this._clearMotionQueue();this._motionKey='';this._activeMatchKey='';if(this._recovering)this._resumeReturned=true;}
      if(this.kind==='room'&&type==='started'&&['backrooms3d','mathexplorer','math-explorer','suhaktokki'].includes(payload?.mode)&&!this._handlers.get(type)?.length)this._pendingCoopStart=payload;
      if(type==='backToRoom')this._pendingCoopStart=null;
      if(this.kind==='room'&&['started','mf_start'].includes(type)&&(payload?.mode==='mathfront'||payload?.startPayload?.mode==='mathfront')){payload={...payload,_mfReceivedAt:globalThis.performance?.now?.()||0};this._latestMathfront.set(type,payload);}
      if(this.kind==='room'&&type==='backToRoom'&&(payload?.serverRestart||!this._mathfrontMatchId||payload?.matchId===this._mathfrontMatchId)){this._latestMathfront.clear();this._mathfrontMatchId='';}
      if(this.kind==='lobby'&&(type==='rooms'||type==='presence')){this._latestLobby.set(type,payload);this._lobbyReceived?.add(type);if(this._lobbyReceived?.size===2)this._clearLobbySnapshotRepair();}
      const arr = this._handlers.get(type);
      if(this.kind==='lobby'&&type==='system'&&!arr?.length){this._pendingLobbySystem.push(payload);if(this._pendingLobbySystem.length>20)this._pendingLobbySystem.shift();}
      if(arr){ for(const fn of arr){ try{ fn(payload); }catch(e){} } }
    }
    canSend(){return !this._leaving&&!this._recovering&&!this._resumeHelloPending&&this.ws?.readyState===1;}
    send(type, payload){
      if(!this.canSend())return false;
      if(this.kind==='room'&&this._boundRoomMode&&!this._gameMessageMatches(this._boundRoomMode,type))return false;
      if(this.kind==='room'&&['bloomshot','waterblast'].includes(this.state.mode)&&/^(bs_|wb_)/.test(type)){
        if(type==='bs_quit'){this.leave();return;}
        if(['bs_input','bs_sync','wb_input','wb_sync'].includes(type))return this._sendWire({t:type,d:payload||{}});return false;
      }
      // translate legacy colyseus message names to server protocol
      const msg = translateOut(this.kind, type, payload);
      if(!msg)return false;
      return this._sendWire(msg);
    }
    // Only replace repeat movement samples under actual WebSocket backpressure.
    // Never coalesce action packets, a start/stop edge, or a status transition.
    _motionSignature(msg){
      const m=msg?.d?.msg;
      if(this.kind!=="room"||this.state.phase!=="playing")return "";
      const d=msg?.d||{},mode=this.state.mode,sign=v=>Math.abs(Number(v)||0)>.02?Math.sign(v):0;
      // Preserve every direction/stop/action edge; only repeat samples are replaceable.
      if(msg.t==='sc_pos'&&mode==='soccer'&&Number.isSafeInteger(d.stateSeq))return `sc:${d.goalSerial}:${sign(d.dx)}:${sign(d.dy)}:${!!d.sprint}:${!!d.charging}:${d.kickAt||0}:${d.headerAt||0}:${d.tackleAt||0}`;
      if(msg.t==='st_input'&&mode==='snaketail'&&Number.isSafeInteger(d.seq)&&d.matchId)return `st:${d.matchId}:${!!d.left}:${!!d.right}:${!!d.boost}:${!!d.active}`;
      if(msg.t==='pb_input'&&mode==='starpaint'&&d.input?.kind==='input'){const i=d.input;return `pb:${i.round}:${!!i.left}:${!!i.right}:${i.jumpSeq||0}:${i.useSeq||0}:${i.pickSeq||0}:${i.swapSeq||0}`;}
      if(msg.t==='tg_state'&&mode==='togester'&&d.state&&!d.state.itemRequest&&!d.state.itemCompat){const q=d.state;return `tg:${q.level}:${!!q.isDead}:${!!q.goalReached}:${!!q.onGround}:${!!q.onButton}:${!!q.pushing}:${!!q.stunned}:${sign(q.vx)}:${sign(q.vy)}:${q.deathCount||0}:${q.heldItem?.type||''}:${q.heldItem?.charges||0}`;}
      if(!m)return "";
      if(msg.t==='mf_msg'&&mode==='mathfront'&&m.kind==='state'&&Number.isSafeInteger(m.seq)&&m.matchId)return `mf:${m.matchId}:${m.lifeSeq}:${!!m.crouch}:${sign(m.vx)}:${sign(m.vy)}:${sign(m.vz)}`;
      if(msg.t==='sk_msg'&&mode==='suhaktokki'&&m.t==='moveIntent'&&Number.isSafeInteger(m.seq))return `sk:${m.joinToken||''}:${sign(m.mvx)}:${sign(m.mvy)}`;
      if(msg.t==="mx_msg"&&["mathexplorer","math-explorer"].includes(this.state.mode)&&m.kind==="input"&&Number.isSafeInteger(m.seq)&&m.matchId)return `mx:${m.matchId}:${!!m.active}`;
      if(msg.t==="br_msg"&&this.state.mode==="backrooms3d"&&m.kind==="state"&&Number.isSafeInteger(m.seq))return `br:${m.role}:${!!m.hasKey}:${m.caught}:${!!m.ghost}:${!!m.trapped}:${!!m.running}:${Math.hypot(Number(m.vx)||0,Number(m.vz)||0)>.02}`;
      return "";
    }
    _clearMotionQueue(){if(this._motionTimer!=null)clearTimeout(this._motionTimer);this._motionTimer=null;this._pendingMotion=null;}
    _writeWire(msg){try{this.ws.send(JSON.stringify(msg));this.lastSentAt=Date.now();return true;}catch(_){return false;}}
    _flushMotion(){const p=this._pendingMotion;this._clearMotionQueue();if(!p)return true;if(!this.canSend()||p.ws!==this.ws||this.state.phase!=="playing"||p.match!==this._activeMatchKey||Date.now()-p.at>500)return true;return this._writeWire(p.msg);}
    _pollMotion(){if(this._motionTimer!=null)return;this._motionTimer=setTimeout(()=>{this._motionTimer=null;const p=this._pendingMotion;if(!p)return;if(!this.canSend()||p.ws!==this.ws||this.state.phase!=="playing"||p.match!==this._activeMatchKey||Date.now()-p.at>500){this._clearMotionQueue();return;}if((this.ws.bufferedAmount||0)>2048){this._pollMotion();return;}this._flushMotion();},25);}
    _sendWire(msg){
      if(!this.canSend())return false;
      const key=this._motionSignature(msg),same=key&&key===this._motionKey,urgent=!!(msg.d?.msg?.urgent||msg.d?.force);
      if(same&&!urgent&&((this.ws.bufferedAmount||0)>8192||this._pendingMotion)){
        this._pendingMotion={msg,ws:this.ws,match:this._activeMatchKey,at:Date.now()};this._pollMotion();return true;
      }
      // An action/transition must see the most recent position BEFORE it. An
      // obsolete motion in the same stream is superseded by the new edge.
      if(this._pendingMotion){if(key&&key.split(":")[0]===this._motionKey.split(":")[0]&&(!same||urgent)){this._clearMotionQueue();}else this._flushMotion();}
      const sent=this._writeWire(msg);
      if(sent&&key)this._motionKey=key;
      return sent;
    }
    keepalive(){
      if(this._recovering||this._leaving||this.ws.readyState!==1||Date.now()-this.lastSentAt<25000)return;
      if(this._pendingMotion)return;
      if(this.roomAutoPing){try{this.ws.send('room_ping');this.lastSentAt=Date.now();}catch(_){}}else this.send('client_ping',{});
    }
    _clearLobbySnapshotRepair(){if(this._lobbySnapshotTimer!=null)clearTimeout(this._lobbySnapshotTimer);this._lobbySnapshotTimer=null;}
    _scheduleLobbySnapshotRepair(ws){
      this._clearLobbySnapshotRepair();if(this.kind!=='lobby'||this._lobbyReceived?.size===2)return;
      this._lobbySnapshotTimer=setTimeout(()=>{this._lobbySnapshotTimer=null;if(this.ws!==ws||!this.canSend())return;for(const type of ['presence','rooms'])if(!this._lobbyReceived?.has(type))this.send(type==='rooms'?'list_rooms':type,{});},1500);
    }
    leave(){
      if(this.kind==='lobby')this._clearLobbySnapshotRepair();this._leaving=true;this._clearMotionQueue();this._motionKey="";
      if(this._recoverySocket&&this._recoverySocket!==this.ws)try{this._recoverySocket.close(1000,'leave');}catch(_){}
      try{ this.ws.close(1000, "leave"); }catch(_){}
    }
    _applyStateSnapshot(snap){
      // snap: {meta, players:[...]}
      if(!snap||typeof snap!=="object"||!snap.meta||typeof snap.meta!=="object"||Array.isArray(snap.meta)||!Array.isArray(snap.players)||snap.players.some(p=>!p||typeof p!=="object"||typeof p.sessionId!=="string"||!p.sessionId))return;
      const meta = clientRoomMeta(snap.meta);
      // A connection is bound to one room and game after its first valid snapshot.
      if(meta.roomId&&((this.id&&meta.roomId!==this.id)||(this._boundRoomId&&meta.roomId!==this._boundRoomId)))return;
      if(this._boundRoomMode&&meta.mode&&meta.mode!==this._boundRoomMode)return;
      if(meta.roomId)this._boundRoomId=meta.roomId;
      if(meta.mode)this._boundRoomMode=meta.mode;
      this._nativeRoomMode=meta.nativeMode===true;
      // Identical snapshots need not rebuild maps and all room controls. During
      // a new handshake always apply the snapshot so readiness can resolve.
      const snapshotKey=JSON.stringify([meta,snap.players]);
      if(!this._stateResolve&&!this._recovering&&snapshotKey===this._lastStateSnapshot)return;
      if(this.state.mode==='mathfront'&&this.state.phase==='playing'&&this._mathfrontMatchId&&meta.mode==='mathfront'&&meta.phase==='playing'&&meta.mfMatchId!==this._mathfrontMatchId)return;
      this.state.title = meta.title ?? this.state.title;
      this.state.mode  = meta.mode  ?? this.state.mode;
      this.state.malrangMode=meta.malrangMode||"normal";this.state.stackMode=meta.stackMode||"items";this.state.battleMode=meta.battleMode||"solo";
      if(meta.mode==='dungeonwarden')this.state.dungeonMode=meta.dungeonMode||"arena";
      if(meta.phase==='lobby'){this._clearMotionQueue();this._motionKey='';this._bloomSnapshot=null;this._activeMatchKey='';}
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
const COOP_MODES = new Set(["mathfront","jellyrun","malrang","bloomshot","togester","snaketail","suhaktokki","drawanswer","mathexplorer","math-explorer","backrooms3d","soccer","geumchikeo","starpaint","waterblast","dungeonwarden"]);
const isCoop = COOP_MODES.has(String(this.state.mode||""));
const isDuel = !isCoop;
const needsEven = ["soccer","mathfront"].includes(String(this.state.mode||""));

if (isDuel && humans.length === 1){
  // 1인 듀얼은 서버가 CPU를 붙여 시작하므로 ready 조건을 true로 봄(프론트 UX용)
  this.state.allReady = true;
} else {
  const soloCoopOk = isCoop && humans.length === 1 && new Set(["bloomshot","suhaktokki","snaketail","mathexplorer","math-explorer","dungeonwarden"]).has(String(this.state.mode||""));
  const baseReady = soloCoopOk || (humans.length >= 2 && nonHost.length >= 1 && nonHost.every(p=> !!p.ready));
  // 수학축구: 반드시 짝수 인원(2·4·6·8)이어야 시작 가능
  const evenOk = !needsEven || (humans.length % 2 === 0);
  this.state.allReady = baseReady && evenOk;
}
      if (this._stateResolve){ try{ this._stateResolve(true); }catch(_){} this._stateResolve = null; }
      this._lastStateSnapshot=snapshotKey;
      if(typeof this.state.onChange === "function") {
        try{ this.state.onChange(); }catch(e){}
      }
    }
    _onWsMessage(ev){
      let msg;
      try{ msg = JSON.parse(ev.data); }catch(_){ return; }
      if(!msg||typeof msg!=="object"||Array.isArray(msg)||typeof msg.t!=="string")return;
      // handle state snapshots internally
      if(msg.t === "room_state" && this.kind === "room"){
        this._applyStateSnapshot(msg.d || {});
        return;
      }

      if(this.kind==='room'&&this._boundRoomMode&&!this._gameMessageMatches(this._boundRoomMode,msg.t))return;
      if(this.kind==='room'&&['bloomshot','waterblast'].includes(this.state.mode)&&msg.t==='duel_event')return;
      const translated = translateIn(this.kind, msg);
      if(!translated) return;

      if(translated.__sessionId){
        this.sessionId = translated.__sessionId;
        this.protocolVersion = String(translated.__protocolVersion || "");
        this.nativeStateRelay=!!msg.d?.nativeStateRelay;this.roomAutoPing=!!msg.d?.roomAutoPing;
        this.authorityVersion=Number(msg.d?.authorityVersion)||0;this.pbAuthorityVersion=Number(msg.d?.pbAuthorityVersion)||0;this.scAuthorityVersion=Number(msg.d?.scAuthorityVersion)||0;this.tgAuthorityVersion=Number(msg.d?.tgAuthorityVersion)||0;this.skAuthorityVersion=Number(msg.d?.skAuthorityVersion)||0;this.mfAuthorityVersion=Number(msg.d?.mfAuthorityVersion)||0;this.brAuthorityVersion=Number(msg.d?.brAuthorityVersion)||0;this.mxAuthorityVersion=Number(msg.d?.mxAuthorityVersion)||0;
        if (this._helloResolve) { try{ this._helloResolve(this.sessionId); }catch(_){ } this._helloResolve = null; }
        return;
      }

      if(this.kind === "room" && !this._nativeRoomMode && this.state.mode === "waterblast" &&
          ["started","result"].includes(translated.type) && translated.payload?.mode === "togester"){
        translated.payload = {...translated.payload, mode:"waterblast"};
      }
      if(this.kind==='room'&&!this._nativeRoomMode&&this.state.mode==='bloomshot'&&['started','result'].includes(translated.type)&&translated.payload?.mode==='suhaktokki')translated.payload={...translated.payload,mode:'bloomshot'};
      if(this.kind==='room'&&this._boundRoomMode){
        const mode=this._boundRoomMode, p=translated.payload, type=translated.type;
        const eventMode=type==='match'?p?.gameId:['started','result','backToRoom'].includes(type)?p?.mode:null;
        if(eventMode&&eventMode!==mode&&!(type==='result'&&eventMode==='duel'&&(mode==='stackga'||mode==='suika'))&&!(['mathexplorer','math-explorer'].includes(mode)&&['mathexplorer','math-explorer'].includes(eventMode)))return;
        if(type==='match'&&mode!=='stackga'&&mode!=='suika')return;
        // Only Mathfront uses this nested field as a game identifier; Malrang uses it for difficulty.
        if(type==='started'&&p?.startPayload?.mode==='mathfront'&&mode!=='mathfront')return;
      }
      if(this.kind==='room'&&['started','mf_start'].includes(msg.t)&&msg.d?.startPayload?.mode==='mathfront')this._mathfrontMatchId=String(msg.d.startPayload.matchId||'');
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
      // Non-control room messages use the native wire name.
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
      if(msg.t === "rooms"){const list=Array.isArray(msg.d)?msg.d:msg.d?.list;if(!Array.isArray(list)||list.some(r=>!r||typeof r!=="object"||Array.isArray(r)))return null;return {type:"rooms",payload:Array.isArray(msg.d)?list.map(clientRoomMeta):{...msg.d,list:list.map(clientRoomMeta)}};}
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
      if(ROOM_WIRE_EVENTS.has(msg.t)) return { type: msg.t, payload: msg.d };
      return null;
    }
    return null;
  }

  const ROOM_WIRE_EVENTS = new Set([
        "dw_packet","dw_mode","stack_mode","ml_start","ml_go","ml_input","ml_world","ml_end",
        "duel_state","duel_event",
        // DrawAnswer
        "da_state","da_word","da_draw","da_clear","da_replay","da_chat","da_over",
        // Togester
        "tg_players","tg_level","tg_button","tg_buttons","tg_reset","tg_push","tg_item","tg_floors","tg_floor","tg_floor_remove","tg_boxes","tg_box_impulse","tg_puzzle","tg_floor_quota",
        // Bloomshot
        "bs_state","wb_snapshot",
        // StarPaint
        "pb_input","pb_state","pb_over","pb_quiz",
        // SnakeTail
        "st_timer","st_foods","st_spawn","st_eaten","st_players","st_scores","st_event","st_private",
        // SuhakTokki (coop)
        "sk_msg",
        // MathExplorer (coop)
        "mx_msg",
        "mf_msg","mf_start","jr_msg","jr_start",
        // Backrooms3d (coop)
        "br_msg","br_batch",
        // Soccer (coop) — server → client relays (positions/ball/score/timer/roster/end)
        "sc_timer","sc_players","sc_ball","sc_goal","sc_stun","sc_end","sc_goal_sync","sc_roster",
        "sc_round_state","sc_round_progress","sc_math_ack","sc_score_sync","sc_time_pong",
        "sc_math_start","sc_math_progress","sc_math_result",
        // misc
        "frame"
      ]);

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

      const configuredWs=String(cfgWs||'').replace(/\/+$/,'');
      // Preserve a verified fallback across lobby -> room page navigation, but
      // never let a pin from a different deployment override new configuration.
      const pinFor=(()=>{try{return localStorage.getItem('server_endpoint_pin_for')||'';}catch(_){return '';}})();
      if(savedWs&&pinFor&&pinFor===configuredWs)push(savedWs);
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
      this._configuredWs=configuredWs||candidates[0];this._configuredHttp=cfgHttp;

      // Initialize to config value (may be replaced by probing)
      const wsBase = candidates[0];
      const httpBase = (wsBase===this._configuredWs&&cfgHttp?cfgHttp:wsBase.replace(/^ws(s?):\/\//,"http$1://"));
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
          this.httpBase = String(this.wsBase===this._configuredWs&&this._configuredHttp?this._configuredHttp:this.wsBase.replace(/^ws(s?):\/\//,"http$1://")).replace(/\/+$/,'');
          this._candidates=[this.wsBase,...this._candidates.filter(x=>x!==this.wsBase)];
          try{localStorage.setItem("server_endpoint",this.wsBase);localStorage.setItem("server_endpoint_pin_for",this._configuredWs);}catch(_){ }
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
      conn.enableRoomRecovery({nick,user_id:conn.sessionId,returningLobby:true});
      try{sessionStorage.setItem("playground_lobby_announced",String(user_id||nick));}catch(_){}
      // hello already pushes both collections. Only recover a missing initial packet.
      conn._scheduleLobbySnapshotRepair(ws);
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
      const roomHello={ nick, user_id, authorityVersion:2,pbAuthorityVersion:1,scAuthorityVersion:2,tgAuthorityVersion:1,skAuthorityVersion:1,mfAuthorityVersion:1,brAuthorityVersion:1,mxAuthorityVersion:1 };
      ws.send(JSON.stringify({ t:"hello_room", d:roomHello }));

      try{await waitReady(conn._helloOk,12000,"서버의 입장 확인 응답이 없습니다.");}catch(error){try{ws.close();}catch(_){}throw error;}
      // Never expose the default local room state (stackga/4 players) as if it were
      // authoritative. The first room_state must arrive before room.js initializes UI.
      try{await waitReady(conn._stateReady,5000,"방 정보 응답이 없습니다.");}catch(error){try{ws.close();}catch(_){}throw error;}
      if (["bloomshot","waterblast","malrang","snaketail"].includes(conn.state.mode) && conn.authorityVersion!==2) { try{ws.close();}catch(_){} throw new Error("게임 서버 업데이트가 아직 적용되지 않았습니다. 잠시 후 새로고침해 주세요."); }
      if(conn.state.mode==='soccer'&&conn.scAuthorityVersion!==2){try{ws.close();}catch(_){}throw new Error('수학축구 서버 업데이트가 필요합니다.');}
      if((conn.state.mode==='suhaktokki'&&conn.skAuthorityVersion!==1)||(conn.state.mode==='mathfront'&&conn.mfAuthorityVersion!==1)){try{ws.close();}catch(_){}throw new Error('게임 서버 업데이트가 필요합니다.');}
      if((conn.state.mode==='backrooms3d'&&conn.brAuthorityVersion!==1)||(['mathexplorer','math-explorer'].includes(conn.state.mode)&&conn.mxAuthorityVersion!==1)){try{ws.close();}catch(_){}throw new Error('게임 서버 업데이트가 필요합니다.');}
      if(conn.state.mode==='togester'&&conn.tgAuthorityVersion!==1){try{ws.close();}catch(_){}throw new Error("투게스터 서버 업데이트가 필요합니다.");}
      if(conn.state.mode==='starpaint'&&conn.pbAuthorityVersion!==1){try{ws.close();}catch(_){}throw new Error("스타페인트 서버 업데이트가 필요합니다.");}
      conn.enableRoomRecovery({...roomHello,user_id:conn.sessionId});
      return conn;
    }
    async create(roomName, opts){
      if(roomName !== "game_room") throw new Error("Only game_room supported in CF mode");
      const payload=wireRoomOptions({...opts,creatorUserId:sessionStorage.getItem("user_id")||localStorage.getItem("user_id")||""}),key=JSON.stringify(payload),stamp=Date.now();
      if(!this._pendingCreate||this._pendingCreate.key!==key||stamp-this._pendingCreate.at>55000)this._pendingCreate={key,at:stamp,id:globalThis.crypto?.randomUUID?.()||`${stamp}-${Math.random().toString(36).slice(2)}`};
      const pending=this._pendingCreate;
      const data=await fetchRoomJSON(this.httpBase+"/api/rooms",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...payload,createRequestId:pending.id})});
      if(!data?.roomId)throw new Error("Create room failed");
      if(this._pendingCreate===pending)this._pendingCreate=null;
      return {id:data.roomId};
    }
    async getAvailableRooms(roomName){
      if(roomName !== "game_room") return [];
      const data=await fetchRoomJSON(this.httpBase+"/api/rooms",{method:"GET",cache:"no-store"});
      // match Colyseus getAvailableRooms shape
      return (data.list || []).map(clientRoomMeta).map(r => ({
        roomId: r.roomId,
        clients: r.players,
        maxClients: r.maxPlayers,
        metadata: { title: r.title, mode: r.mode, status: r.status, randomGame:!!r.randomGame }
      }));
    }
  }

  async function fetchRoomJSON(url,init,timeout=8000){
    const controller=new AbortController();let timer;
    try{return await Promise.race([(async()=>{const res=await fetch(url,{...init,signal:controller.signal});if(!res.ok)throw new Error('Room API failed');return res.json();})(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('Room API timeout'));},timeout);})]);}
    finally{clearTimeout(timer);}
  }
  function waitReady(promise,ms,message){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error(message)),ms);promise.then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});});}
  function waitOpen(ws,timeout=8000){
    return new Promise((resolve,reject)=>{
      const to = setTimeout(()=>reject(new Error("ws timeout")), timeout);
      ws.onopen = ()=>{ clearTimeout(to); resolve(); };
      ws.onerror = (e)=>{ clearTimeout(to); reject(new Error("서버 연결에 실패했습니다.")); };
      ws.onclose = ev=>{ws._recoveryCloseReason=ev?.reason;clearTimeout(to);reject(new Error("서버 연결이 종료되었습니다."));};
    });
  }

  function makeClient(){
    return new CFClient();
  }

  // Build marker for debugging deployments
  window.__BUILD_ID = "20261216-authority-budgetqa29";
  window.Net = { nowHHMM, makeClient, safeText, setStatus, roomTitleLimit };
})();

