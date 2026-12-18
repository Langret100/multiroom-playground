import {buildBackroomsLayout,backroomsClearLine,MONSTER_ROOM_Y} from './backrooms-layout.mjs';
import { Room } from "@colyseus/core";
import { GameState, PlayerState } from "../state/GameState.js";

const CPU_SID = "__cpu__";

function minHumansForMode(mode){
  return (["suhaktokki","mathexplorer"].includes(String(mode || ""))) ? 1 : 2;
}

function buildHumanRoster(room){
  return Array.from(room.state.players.keys())
    .filter((sid) => sid !== CPU_SID)
    .map((sid) => {
      const pp = room.state.players.get(sid);
      return {
        sid: String(sid),
        nick: pp?.nick || "Player",
        seat: Number(room.state.order.get(sid) ?? -1),
        isHost: !!pp?.isHost,
      };
    })
    .sort((a, b) => (a.seat ?? 99) - (b.seat ?? 99) || String(a.sid).localeCompare(String(b.sid)));
}

function buildBackroomsStartPayload(room){
  const roster = buildHumanRoster(room);
  const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
  const startedAt = Date.now();
  const sorted = roster.slice().sort((a, b) => (a.seat ?? 99) - (b.seat ?? 99) || String(a.sid).localeCompare(String(b.sid)));
  const monsterSid = (sorted.length >= 2) ? String(sorted[seed % sorted.length].sid) : null;
  const monsterSeat = monsterSid ? Number(sorted.find((r) => String(r.sid) === monsterSid)?.seat ?? -1) : -1;
  const roles = {};
  const rabbitSpawnSlots = [
    { x: -5.4, z: 7.6 },
    { x: -3.6, z: 6.95 },
    { x: -1.8, z: 6.35 },
    { x: 0.0, z: 6.15 },
    { x: 1.8, z: 6.35 },
    { x: 3.6, z: 6.95 },
    { x: 5.4, z: 7.6 },
  ];
  const rabbits = sorted.filter((entry) => String(entry?.sid || "") !== monsterSid);
  rabbits.forEach((entry, idx) => {
    const slot = rabbitSpawnSlots[Math.max(0, Math.min(rabbitSpawnSlots.length - 1, idx))] || rabbitSpawnSlots[0];
    roles[String(entry.sid)] = {
      role: "rabbit",
      spawn: { x: Number(slot.x) || 0, y: 0.05, z: Number(slot.z) || 0, yaw: Math.PI },
    };
  });
  if (monsterSid) {
    roles[String(monsterSid)] = {
      role: "monster",
      // Spawn in the dedicated north monster room, not near the central cage.
      spawn: { x: 0, y: 0.05, z: (MONSTER_ROOM_Y + 4.5 - 57.5) * 3.2 - 1.6, yaw: 0 },
    };
  }
  return {
    mode: "backrooms3d",
    layoutVersion:3,
    seed,
    startedAt,
    startId: `br-${startedAt}-${seed}`,
    playerCount: sorted.length,
    roster: sorted,
    monsterSid,
    monsterSeat,
    roles,
    spawnLockMs: 10000,
    ignoreCaughtMs: 10000,
  };
}

function clamp(n, a, b){ return Math.max(a, Math.min(b, n)); }

function shuffle(arr){
  for (let i = arr.length - 1; i > 0; i--){
    const j = (Math.random() * (i + 1)) | 0;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function clearClockTimer(t){
  try{ if (t && typeof t.clear === 'function') t.clear(); }catch(_){ }
}


export class GameRoom extends Room {
  onCreate(options){
    this.setState(new GameState());
    // room-level liveness tracking (handles ghost sessions if browser doesn't close WS)
    this._lastClientPing = new Map();
    this.clock.setInterval(()=>{
      try{
        const now = Date.now();
        const stale = [];
        for (const [sid, ps] of this.state.players.entries()){
          if (sid === CPU_SID) continue;
          const t = this._lastClientPing.get(sid) || 0;
          // If we never got a ping, be lenient (allow join/boot).
          // IMPORTANT: Browsers can throttle timers while a tab is backgrounded,
          // so we allow a much longer grace period during gameplay (missions/meetings).
          const timeoutMs = (this.state.phase === 'playing') ? 180000 : 30000;
          if (t && (now - t > timeoutMs)) stale.push(sid);
        }
        if (stale.length){
          for (const sid of stale){
            this.state.players.delete(sid);
            this.state.order.delete(sid);
            this.inputs.delete(sid);
            this._lastClientPing.delete(sid);
          }
          this.recomputeReady();
          if (this.state.playerCount <= 0){
            this.resetToLobby('empty');
          } else {
            // if host missing, promote smallest seat
            let hostSid = null;
            for (const [sid, ps] of this.state.players.entries()){
              if (ps?.isHost){ hostSid = sid; break; }
            }
            if (!hostSid){
              let best = 999; let pick = null;
              for (const sid of this.state.players.keys()){
                if (sid === CPU_SID) continue;
                const seat = this.state.order.get(sid);
                if (seat !== undefined && seat < best){ best = seat; pick = sid; }
              }
              if (pick){
                for (const ps of this.state.players.values()) ps.isHost = false;
                const hp = this.state.players.get(pick);
                if (hp) hp.isHost = true;
                try{ this.setMetadata({ ...this.metadata, hostNick: hp?.nick || '-' }); }catch(_){ }
              }
            }
          }
        }
      }catch(_){ }
    }, 5000);

    // maxClients computed after mode/modeType

    this.state.title = String(options?.title || "새 방").slice(0, 30);
    this.state.mode  = String(options?.mode || "stackga").slice(0, 20);
    // "duel" games are 1v1 games. If 3~4 players are in the room, we run a small tournament.
    // "coop" games are real-time cooperative games.
    const inferred = ["stackga","suika"].includes(this.state.mode) ? "duel" : "coop";
    this.state.modeType = String(options?.modeType || inferred).slice(0, 10);

// maxClients: honor UI request; duel rooms allow up to 4, coop up to 8.
const requestedMax = parseInt(options?.maxClients || "4", 10) || 4;
const cap = (this.state.modeType === "duel") ? 4 : 8;
this.maxClients = clamp(requestedMax, 2, cap);
this.state.maxClients = this.maxClients;


    // Metadata used by getAvailableRooms()
    this.setMetadata({
      title: this.state.title,
      mode: this.state.mode,
      modeType: this.state.modeType,
      status: "waiting",
      hostNick: String(options?.hostNick || "-").slice(0,20),
      maxClients: this.maxClients,
    });

    // lockstep frame broadcasting
    this.tick = 0;
    this.tickRate = 25; // 서버 틱: 25Hz (수학토끼 이동 주기와 비슷하게 맞춤)
    this.inputs = new Map(); // sessionId -> latest mask
    this.started = false;
    this.matchStartedAt = 0;
    this._mainLoopTimer = null;

    // stackga tournament state
    this.tour = null; // { type, stage, players, bye, w1, w2, active:{a,b}, seeds:{a,b} }

    // Backrooms3d transient sync cache for authoritative relay / late join resync
    this.br = { startPayload: null, latestStates: {}, dirtyStates: {}, latestWorld: null, latestChat: [] };
    this._brFlushTimer = this.clock.setInterval(() => {
      try{
        if (this.state.mode !== "backrooms3d" || this.state.phase !== "playing" || !this.br) return;
        const dirty = Object.values(this.br.dirtyStates || {});
        if (!dirty.length) return;
        this.br.dirtyStates = {};
        this.broadcast("br_batch", { states: dirty });
      }catch(_){ }
    }, 25);

    // ---- Togester (co-op iframe) transient sync state (NO persistence) ----
    this.tg = {
      players: new Map(),   // sessionId -> last state snapshot
      buttons: {},
      boxes: {},
      puzzle: null,          // idx -> pressed
      floors: new Map(),    // id -> {id, owner, x, y, width, height, color, t}
      floorUsed: new Map(), // sessionId -> used count (per-life quota)
      itemOwners: new Map(),
      level: 1,
      lastBroadcastAt: 0,
      over: false,
    };

// ---- SnakeTail (shape snake) transient sync state (no persistence) ----
this.st = {
  players: {},   // sessionId -> last snapshot
  foods: [],     // authoritative food list
  scores: {},    // sessionId -> { mass, alive, nick }
  startedAt: 0,
  durationMs: 180000,
  timer: null,
  interval: null,
};

// ---- Soccer transient state ----
this.sc = {
  players: {},   // sessionId -> { x, y, dir, vx, vy, nick, seat, team, kickAt, kickCharge, tackle }
  ball: null,    // { x, y, vx, vy } — last known ball from host
  score: { A: 0, B: 0 },
  startedAt: 0,
  durationMs: 120000, // 2 minutes
  timer: null,
  over: false,
  lastPosBroadcastAt: 0, // sc_players 집계 브로드캐스트 쓰로틀 (~20Hz)
};

    this.onMessage("ready", (client, { ready }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.phase !== "lobby") return;
      p.ready = !!ready;
      this.recomputeReady();
    });

    this.onMessage('stack_mode',(client,msg={})=>{
      if(this.state.players.get(client.sessionId)?.isHost&&this.state.phase==='lobby'&&this.state.mode==='stackga'){
        this.stackMode=msg.stackMode==='normal'?'normal':'items';this.state.stackMode=this.stackMode;this.broadcast('stack_mode',{stackMode:this.stackMode});
      }
    });
    this.onMessage("start", (client, msg = {}) => {
      const p = this.state.players.get(client.sessionId);
      if (!p?.isHost) return;
      if (this.state.phase !== "lobby") return;

      this.stackMode=msg.stackMode==='normal'?'normal':'items';
      // Host is considered "ready" implicitly.
      // Duel games allow 1 human + CPU (1:1) when alone.
      const humanSids = Array.from(this.state.players.keys()).filter(sid => sid !== CPU_SID);
      const humanCount = humanSids.length;

      if (this.state.modeType === "duel"){
        if (humanCount < 1) return;
        // Solo start -> inject CPU seat as a pseudo player.
        if (humanCount === 1 && !this.state.players.has(CPU_SID)){
          const cpu = new PlayerState();
          cpu.nick = "CPU";
          cpu.ready = true;
          cpu.isHost = false;
          this.state.players.set(CPU_SID, cpu);

          // Reserve a seat for UI/layout. CPU does NOT consume a real client slot.
          const used = new Set(Array.from(this.state.order.values()));
          let seat = 0;
          while (used.has(seat) && seat < this.maxClients) seat++;
          this.state.order.set(CPU_SID, seat);

          // Pre-fill input so lockstep frame payload remains stable.
          this.inputs.set(CPU_SID, 0);
        }

        // recomputeReady() also updates playerCount (humans) and allReady.
        this.recomputeReady();
        if (!this.state.allReady) return;
      } else {
        // Coop default requires at least 2 humans.
        // SuhakTokki supports solo start (practice mode inside the game).
        const minHumans = minHumansForMode(this.state.mode);
        if (humanCount < minHumans) return;
        this.recomputeReady();
        if (!this.state.allReady) return;
      }

      // SuhakTokki: build an authoritative start payload once.
      // The embedded game must start only from this payload (no in-game lobby/start flow).
      let suhakStartPayload = null;
      let mathStartPayload = null;
      let backroomsStartPayload = null;
      if (this.state.mode === "mathexplorer") {
        const raw = Number(msg?.coopDifficulty ?? msg?.mathDifficulty ?? 1);
        const difficulty = (raw >= 2) ? 2 : 1;
        const humans = Array.from(this.state.players.keys()).filter(sid => sid !== CPU_SID);
        const roster = humans.map((sid) => {
          const pp = this.state.players.get(sid);
          return {
            sid: String(sid),
            nick: pp?.nick || "Player",
            seat: Number(this.state.order.get(sid) ?? -1),
            isHost: !!pp?.isHost,
          };
        }).sort((a,b)=> (a.seat??99) - (b.seat??99));
        mathStartPayload = {
          mode: "mathexplorer",
          difficulty,
          seed: (Date.now() ^ Math.floor(Math.random()*1e9)) >>> 0,
          startedAt: Date.now(),
          playerCount: roster.length,
          roster,
        };
      }
      if (this.state.mode === "backrooms3d") {
        try{
          backroomsStartPayload = buildBackroomsStartPayload(this);
          this.br.startPayload = backroomsStartPayload;
          this.br.latestStates = {};
          this.br.dirtyStates = {};
          this.br.latestWorld = null;
          this.br.latestChat = [];
        }catch(_){ }
      }
      if (this.state.mode === "suhaktokki"){
        try{
          const humans = Array.from(this.state.players.keys()).filter(sid => sid !== CPU_SID);
          const expectedHumans = humans.length;
          const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
          const practice = expectedHumans < 4;
          let teacherSid = null;
          if (!practice && humans.length){
            teacherSid = String(humans[seed % humans.length]);
          }
          const roster = humans.map((sid) => {
            const pp = this.state.players.get(sid);
            return {
              sid: String(sid),
              nick: pp?.nick || "Player",
              seat: Number(this.state.order.get(sid) ?? -1),
              isHost: !!pp?.isHost,
            };
          });
          suhakStartPayload = {
            mode: "suhaktokki",
            seed,
            practice,
            expectedHumans,
            teacherSid,
            roster,
            startedAt: Date.now(),
          };
          this._suhakStartPayload = suhakStartPayload;
        }catch(_){ /* best-effort */ }
      }

      this.state.phase = "playing";
      this.matchStartedAt = Date.now();
      this.setMetadata({ ...this.metadata, status: "playing" });
      this.broadcast("started", {
        mode: this.state.mode,
        stackMode:this.stackMode||"items",
        tickRate: this.tickRate,
        playerCount: Number(this.state.playerCount || 0),
        maxClients: Number(this.maxClients || this.state.maxClients || 0),
        startedAt: this.matchStartedAt || Date.now(),
        ...(suhakStartPayload ? { startPayload: suhakStartPayload } : {}),
        ...(mathStartPayload ? { startPayload: mathStartPayload } : {}),
        ...(backroomsStartPayload ? { startPayload: backroomsStartPayload } : {}),
      });

      // Reset transient co-op state (no persistence)
      if (this.state.mode === "togester"){
        try{ this.tg.players.clear(); }catch(_){ }
        try{ this.tg.floors.clear(); }catch(_){ }
        this.tg.buttons = {};
        this.tg.level = 1;
        this.tg.lastBroadcastAt = 0;
        this.tg.over = false;
        this.broadcast("tg_level", { level: this.tg.level });
        this.broadcast("tg_buttons", { buttons: this.tg.buttons });
        this.broadcast("tg_floors", { floors: [] });
      }

      // SnakeTail init (3-minute round) for coop-competitive mode
      if (this.state.mode === "snaketail"){
        this.initSnakeTail();
      }

      // Soccer 2-minute match init
      if (this.state.mode === "soccer"){
        this.initSoccer();
      }

      if (this.state.modeType === "duel"){
        this.initDuelTournament();
        // Duel games run client-side; server only relays state/events.
        return;
      }

      this.startGameLoop();});


    this.onMessage("chat", (client, { text }) => {
      // Room-local chat. No persistence. Cleared when users leave / room disposes.
      const p = this.state.players.get(client.sessionId);
      const nick = p?.nick || "Player";
      const msg = {
        nick,
        text: String(text || "").replace(/[\r\n\t]/g, " ").slice(0,200),
        time: new Date().toTimeString().slice(0,5),
      };
      this.broadcast("chat", msg);
    });

    
    // Client liveness: room.js sends client_ping every few seconds.
    // This prevents "ghost" sessions keeping the room stuck in playing after users navigate away.
    this.onMessage("client_ping", (client, payload) => {
      try{ this._lastClientPing.set(client.sessionId, Date.now()); }catch(_){ }
    });
    this.onMessage("client_leave", (client, payload) => {
      try{ this._lastClientPing.set(client.sessionId, 0); }catch(_){ }
    });

    // ---- Backrooms3d relay (embedded iframe) ----
    this.onMessage("br_msg", (client, payload) => {
      if (this.state.mode !== "backrooms3d") return;
      const inner = payload?.msg || payload;
      if (!inner || typeof inner !== "object") return;
      const kind = String(inner.kind || inner.t || "").slice(0,32);
      const nowMs = Date.now();
      this.br.rate = this.br.rate || {};
      const rk = `${client.sessionId}:${kind}`;
      const lastAt = Number(this.br.rate[rk] || 0);
      const minGap = (kind === "state") ? 20 : (kind === "world" ? 900 : (kind === "world_req" ? 1200 : 0));
      if (minGap && (nowMs - lastAt) < minGap) return;
      if (minGap) this.br.rate[rk] = nowMs;
      const pp = this.state.players.get(client.sessionId);
      const authoritativeRole = String(this.br?.startPayload?.roles?.[String(client.sessionId)]?.role ||
        (String(this.br?.startPayload?.monsterSid || "") === String(client.sessionId) ? "monster" : "rabbit"));
      const cleanInner = kind === "state" ? Object.assign({}, inner, {
        x: clamp(Number(inner.x)||0, -220, 220), y: clamp(Number(inner.y)||0, -4, 20), z: clamp(Number(inner.z)||0, -220, 220),
        yaw: clamp(Number(inner.yaw)||0, -Math.PI*4, Math.PI*4), vx: clamp(Number(inner.vx)||0, -30, 30), vz: clamp(Number(inner.vz)||0, -30, 30),
        seq: Math.max(0, Math.floor(Number(inner.seq)||0)), hasKey: !!inner.hasKey, ghost: !!inner.ghost, trapped: !!inner.trapped,
        caught: clamp(Math.floor(Number(inner.caught)||0), 0, 2), role: authoritativeRole,
      }) : inner;
      const msg = Object.assign({}, cleanInner, {
        from: client.sessionId,
        sid: client.sessionId,
        seat: Number(this.state.order.get(client.sessionId) ?? -1),
        nick: pp?.nick || "Player",
      });
      if (kind === "chat") {
        msg.text = String(msg.text || "").replace(/[\r\n\t]/g, " ").slice(0,180);
      }
      if(kind==='game_end'){
        if(!pp?.isHost || this.br.ending)return;
        this.br.ending=true;
        this.clock.setTimeout(()=>{if(this.state.mode!=='backrooms3d')return;this.resetToLobby('match_end');this.recomputeReady();this.syncMetadata();this.broadcast('backToRoom',{mode:'backrooms3d',reason:'match_end'});},3000);
      }
      const packet = { msg };
      if (kind === "state") {
        try{
          packet.msg._serverAt = nowMs;
          this.br.latestStates[client.sessionId] = packet.msg;
          this.br.dirtyStates[client.sessionId] = packet.msg;
          checkBackroomsCatches();
        }catch(_){ }
        return;
      }
      else if (kind === "world") { try{ this.br.latestWorld = packet.msg; }catch(_){ } }
      else if (kind === "chat") { try{ this.br.latestChat.push(packet.msg); if (this.br.latestChat.length > 30) this.br.latestChat.shift(); }catch(_){ } }
      this.broadcast("br_msg", packet, { except: client });
    });


    const checkBackroomsCatches = ()=>{
      try{
        if(this.state.mode!=="backrooms3d" || !this.br?.startPayload) return;
        const start=this.br.startPayload;
        const startedAt=Number(start.startedAt||0);
        if(startedAt && Date.now() < startedAt + 10000) return;
        const states=this.br.latestStates||{};
        const roles=start.roles||{};
        this.br.catchCooldown=this.br.catchCooldown||{};
        this.br.caughtCounts=this.br.caughtCounts||{};
        const roleOf=(sid)=>String(roles[String(sid)]?.role ||
          (String(start.monsterSid||'')===String(sid)?'monster':'rabbit'));
        const hunters=Object.entries(states).filter(([sid,st])=>roleOf(sid)==='monster'&&!st?.ghost);
        const rabbits=Object.entries(states).filter(([sid,st])=>roleOf(sid)==='rabbit'&&!st?.ghost&&!st?.trapped);
        const stamp=Date.now(), catchRadius=2.75;
        for(const [,hunter] of hunters){
          if(stamp-Number(hunter?._serverAt||stamp)>1500) continue;
          for(const [target,rabbit] of rabbits){
            const exitZone=this.br.latestWorld?.exitZone;
            if(this.br.latestWorld?.escaped?.includes(target))continue;
            if(exitZone?.open&&Math.hypot(Number(rabbit.x)-exitZone.x,Number(rabbit.z)-exitZone.z)<3.5)continue;
            if(stamp-Number(rabbit?._serverAt||stamp)>1500) continue;
            if(stamp-Number(this.br.catchCooldown[target]||0)<3000) continue;
            const dx=Number(rabbit?.x||0)-Number(hunter?.x||0);
            const dz=Number(rabbit?.z||0)-Number(hunter?.z||0);
            if(dx*dx+dz*dz>catchRadius*catchRadius) continue;
            if(start.layoutVersion===3){if(this.br.layoutSeed!==start.seed||!this.br.layoutGrid){this.br.layoutSeed=start.seed;this.br.layoutGrid=buildBackroomsLayout(start.seed).grid;}if(!backroomsClearLine(this.br.layoutGrid,hunter,rabbit))continue;}
            const count=Math.min(2,Math.max(Number(this.br.caughtCounts[target]||0),Number(rabbit?.caught||0))+1);
            this.br.catchCooldown[target]=stamp;
            this.br.caughtCounts[target]=count;
            this.br.latestStates[target]=Object.assign({},rabbit,{caught:count,trapped:count<2,ghost:count>=2,hasKey:false,_serverAt:stamp});
            this.broadcast("br_msg",{msg:{kind:"caught",target:String(target),caught:count,from:"server",nick:"SYSTEM"}});
            return;
          }
        }
      }catch(_){ }
    };

// ---- SuhakTokki relay (embedded iframe) ----
    // The game runs inside an iframe and communicates with the room via "sk_msg" packets.
    // We simply broadcast these packets to all clients in the room so every iframe sees them.
    // (This enables emergency meeting, voting, and meeting chat.)
    this.onMessage("sk_msg", (client, payload) => {
      if (this.state.mode !== "suhaktokki") return;
      // IMPORTANT:
      // SuhakTokki's embedded networking uses sk_msg for peer discovery/join/state.
      // If we only relay during "playing", guests who load the iframe while the room
      // is still in "lobby" can miss their initial join packet and end up seeing only
      // the host forever. So we relay in both lobby and playing.
      const inner = payload?.msg || payload;
      if (!inner || typeof inner !== "object") return;
      const t = String(inner.t || "").slice(0, 32);
      if (!t) return;

      // Minimal sanitization for chat payloads
      if (t === "meetingChat") {
        inner.text = String(inner.text || "").replace(/[\r\n\t]/g, " ").slice(0, 120);
      }

      this.broadcast("sk_msg", { msg: Object.assign({}, inner, { from: client.sessionId, sid: client.sessionId, sessionId: client.sessionId, nick: (this.state.players.get(client.sessionId)?.nick || "Player") }) });
});

    // SuhakTokki match end -> reset room back to lobby (like Together)
    // Called by the parent room page when the embedded iframe reports match_end/host_exit.

    // MathExplorer embedded coop relay (generic packet for stage2 sync UI/choices)
    this.onMessage("mx_msg", (client, payload) => {
      try{
        if (!payload || typeof payload !== "object") return;
        const inner = payload.msg && typeof payload.msg === "object" ? payload.msg : {};
        const kind = String(inner.kind || inner.t || "");
        if (kind === "chat" || kind === "mx_chat") {
          inner.text = String(inner.text || "").replace(/[\r\n\t]/g, " ").slice(0, 180);
        }
        const pp = this.state.players.get(client.sessionId);
        this.broadcast("mx_msg", {
          msg: Object.assign({}, inner, { from: client.sessionId, nick: pp?.nick || "Player" })
        });
      }catch(_){ }
    });

    this.onMessage("sk_over", (client, payload) => {
      if (this.state.mode !== "suhaktokki") return;
      if (this.state.phase !== "playing") return;

      // Prefer host authority, but if host is missing, allow any client to recover the room.
      let hostSid = null;
      for (const [sid, ps] of this.state.players.entries()){
        if (ps?.isHost){ hostSid = sid; break; }
      }
      const isHost = (!hostSid) || (client.sessionId === hostSid);
      if (!isHost) return;

      const reason = String(payload?.reason || "match_end").slice(0, 32);
      const keepHost = hostSid || client.sessionId;
      this.resetToLobby(reason);

      // Restore host ownership so the room remains controllable after returning.
      try{
        for (const ps of this.state.players.values()) ps.isHost = false;
        const hp = this.state.players.get(keepHost);
        if (hp) hp.isHost = true;
        const hostNick = hp?.nick || "-";
        this.setMetadata({ ...this.metadata, hostNick });
      }catch(_){ }

      this.recomputeReady();
      this.syncMetadata();
      this.broadcast("backToRoom", { mode: "suhaktokki", reason });
    });

    // ---- Togester relay (Firebase 제거: Colyseus 메시지로 동기화) ----
    this.onMessage("tg_state", (client, { state }) => {
      if (this.state.mode !== "togester") return;
      if (this.state.phase !== "playing") return;
      if (this.tg.over) return;
      const p = this.state.players.get(client.sessionId);
      if (!p) return;

      const prev = this.tg.players.get(client.sessionId);

      const s = state || {};
      // sanitize & clamp a bit
      const snap = {
        x: clamp(Number(s.x)||0, -2000, 20000),
        y: clamp(Number(s.y)||0, -2000, 20000),
        vx: clamp(Number(s.vx)||0, -100, 100),
        vy: clamp(Number(s.vy)||0, -100, 100),
        onGround: !!s.onGround,
        onButton: !!s.onButton,
        isDead: !!s.isDead,
        level: clamp(parseInt(s.level ?? 1, 10) || 1, 1, 999),
        goalReached: !!s.goalReached,
        color: String(s.color || "").slice(0, 16),
        name: String(p.nick || s.name || "Player").slice(0, 16),
        heldItem: (s.heldItem && ["gun","lightsaber","jetpack","missile","grenade","pan"].includes(String(s.heldItem.type)))
          ? { type: String(s.heldItem.type), charges: clamp(parseInt(s.heldItem.charges,10)||0, 0, 99) }
          : null,
      };
      this.tg.players.set(client.sessionId, snap);

      // Per-life floor quota reset: when a player dies OR respawns, they get 2 floors again.
      try{
        const prevDead = !!prev?.isDead;
        const nextDead = !!snap.isDead;
        if ((nextDead && !prevDead) || (!nextDead && prevDead)){
          this.tg.floorUsed.set(client.sessionId, 0);
          client.send("tg_floor_quota", { used: 0, limit: 2 });
        }
      }catch(_){ }

      // If this player just died, remove their temporary floors ("바닥" 버튼)
      if (snap.isDead && !prev?.isDead){
        try{
          const removed = [];
          for (const [fid, fl] of this.tg.floors.entries()){
            if (fl && fl.owner === client.sessionId){
              this.tg.floors.delete(fid);
              removed.push(fid);
            }
          }
          if (removed.length){
            this.broadcast("tg_floor_remove", { owner: client.sessionId, ids: removed });
          }
        }catch(_){ }
      }

      // throttle broadcast to ~20Hz total per room
      const now = Date.now();
      if (now - this.tg.lastBroadcastAt < 50) return;
      this.tg.lastBroadcastAt = now;

      const out = {};
      for (const [sid, st] of this.tg.players.entries()) out[sid] = st;
      this.broadcast("tg_players", { players: out });
    });

    this.onMessage("tg_button", (client, { idx, pressed }) => {
      if (this.state.mode !== "togester") return;
      if (this.state.phase !== "playing") return;
      if (this.tg.over) return;
      // accept from anyone (game rules handle it), but sanitize
      const i = clamp(parseInt(idx ?? 0, 10) || 0, 0, 99);
      const v = !!pressed;
      this.tg.buttons[i] = v;
      this.broadcast("tg_button", { idx: i, pressed: v });
    });

    // Player push impulse (side collision / action button): forwarded to target client
    this.onMessage("tg_push", (client, { to, dx, dy, from }) => {
      if (this.state.mode !== "togester") return;
      if (this.state.phase !== "playing") return;
      if (this.tg.over) return;
      const targetSid = String(to || "");
      if (!targetSid) return;
      // Only allow pushing real players in the room
      const tp = this.state.players.get(targetSid);
      if (!tp) return;
      const ix = clamp(Number(dx) || 0, -16, 16);
      const iy = clamp(Number(dy) || 0, -16, 16);
      if (!ix && !iy) return;
      this.broadcast("tg_push", {
        to: targetSid,
        dx: ix,
        dy: iy,
        from: String(from || client.sessionId || "").slice(0, 64),
      });
    });

    this.onMessage("tg_item", (client, payload) => {
      if (this.state.mode !== "togester" || this.state.phase !== "playing" || this.tg.over) return;
      const action = String(payload?.action || "");
      if (!["spawn","pick","drop","use"].includes(action)) return;
      if (!this.tg.itemOwners) this.tg.itemOwners = new Map();
      const id = String(payload?.id || payload?.item?.id || "").slice(0,80);
      if (action === "spawn" && !this.state.players.get(client.sessionId)?.isHost) return;
      if (action === "pick") {
        if (!id || this.tg.itemOwners.has(id)) return;
        this.tg.itemOwners.set(id, client.sessionId);
      }
      if ((action === "use" || action === "drop") && (!id || this.tg.itemOwners.get(id) !== client.sessionId)) return;
      if (action === "drop") this.tg.itemOwners.delete(id);
      this.broadcast("tg_item", { ...payload, id, from:client.sessionId });
    });

    this.onMessage("tg_box_impulse", (client, payload) => {
      if (this.state.mode !== "togester") return;
      if (this.state.phase !== "playing") return;
      if (this.tg.over) return;
      const sid = client.sessionId;
      const p = this.state.players.get(sid);
      if (!p) return;
      const level = clamp(parseInt(payload?.level ?? this.tg.level, 10) || this.tg.level || 1, 1, 999);
      const id = String(payload?.id || "").slice(0,64);
      const vx = clamp(Number(payload?.vx) || 0, -8, 8);
      if (!id || !vx) return;
      this.broadcast("tg_box_impulse", { level, id, vx, fromLeft: !!payload?.fromLeft, from: sid });
    });

    this.onMessage("tg_boxes", (client, payload) => {
      if (this.state.mode !== "togester") return;
      if (this.state.phase !== "playing") return;
      if (this.tg.over) return;
      const p = this.state.players.get(client.sessionId);
      if (!p?.isHost) return;
      const level = clamp(parseInt(payload?.level ?? this.tg.level, 10) || this.tg.level || 1, 1, 999);
      const arr = Array.isArray(payload?.boxes) ? payload.boxes : [];
      this.tg.boxes = {};
      for (const b of arr){
        const id = String(b?.id || "").slice(0,64); if (!id) continue;
        this.tg.boxes[id] = {
          id,
          x: Math.round(Number(b?.x) || 0),
          y: Math.round(Number(b?.y) || 0),
          vx: clamp(Number(b?.vx) || 0, -20, 20),
          vy: clamp(Number(b?.vy) || 0, -40, 40),
          width: clamp(Number(b?.width) || 0, 0, 9999),
          height: clamp(Number(b?.height) || 0, 0, 9999),
        };
      }
      this.broadcast("tg_boxes", { level, boxes: Object.values(this.tg.boxes) });
    });

    this.onMessage("tg_puzzle", (client, payload) => {
      if (this.state.mode !== "togester") return;
      if (this.state.phase !== "playing") return;
      if (this.tg.over) return;
      const p = this.state.players.get(client.sessionId);
      if (!p?.isHost) return;
      const level = clamp(parseInt(payload?.level ?? this.tg.level, 10) || this.tg.level || 1, 1, 999);
      const buttons = (payload && typeof payload.buttons === 'object' && payload.buttons) ? payload.buttons : {};
      const normButtons = {};
      for (const [k,v] of Object.entries(buttons)) normButtons[String(k).slice(0,8)] = !!v;
      const normBoxes = Array.isArray(payload?.boxes) ? payload.boxes.map(b=>({
        id: String(b?.id || '').slice(0,64),
        x: Math.round(Number(b?.x)||0), y: Math.round(Number(b?.y)||0),
        vx: clamp(Number(b?.vx)||0,-20,20), vy: clamp(Number(b?.vy)||0,-40,40),
        width: clamp(Number(b?.width)||0,0,9999), height: clamp(Number(b?.height)||0,0,9999),
      })).filter(b=>b.id) : [];
      const normDoors = Array.isArray(payload?.doors) ? payload.doors.map(d=>({ open: !!d?.open })) : [];
      const normLifts = Array.isArray(payload?.lifts) ? payload.lifts.map(l=>({ y: Math.round(Number(l?.y)||0) })) : [];
      const normBridges = Array.isArray(payload?.bridges) ? payload.bridges.map(b=>({ active: !!b?.active })) : [];
      this.tg.buttons = normButtons;
      this.tg.boxes = Object.fromEntries(normBoxes.map(b=>[b.id,b]));
      this.tg.puzzle = { level, boxes: normBoxes, buttons: normButtons, doors: normDoors, lifts: normLifts, bridges: normBridges };
      this.broadcast("tg_puzzle", this.tg.puzzle);
    });

    // Togester: snapshot resync (prevents missing early broadcasts during iframe boot)
    this.onMessage("tg_sync", (client) => {
      if (this.state.mode !== "togester") return;
      if (this.state.phase !== "playing") return;
      if (this.tg.over) return;
      try{
        client.send("tg_level", { level: this.tg.level });
        client.send("tg_buttons", { buttons: this.tg.buttons });
        client.send("tg_floors", { floors: Array.from(this.tg.floors.values()) });
        if (this.tg.boxes && Object.keys(this.tg.boxes).length) client.send("tg_boxes", { level: this.tg.level, boxes: Object.values(this.tg.boxes) });
        if (this.tg.puzzle) client.send("tg_puzzle", this.tg.puzzle);
        const used = Number(this.tg.floorUsed?.get(client.sessionId) || 0);
        client.send("tg_floor_quota", { used, limit: 2 });
      }catch(_){ }
    });



    // Temporary floor spawn ("바닥" 버튼)
    this.onMessage("tg_floor", (client, payload) => {
      if (this.state.mode !== "togester") return;
      if (this.state.phase !== "playing") return;
      if (this.tg.over) return;
      const p = this.state.players.get(client.sessionId);
      if (!p) return;

      // Per-life floor quota ("목숨당 2개")
      const LIMIT = 2;
      const used = Number(this.tg.floorUsed?.get(client.sessionId) || 0);
      if (used >= LIMIT){
        try{ client.send("tg_floor_quota", { used, limit: LIMIT }); }catch(_){ }
        return;
      }

      const now = Date.now();
      const rawId = String(payload?.id || "");
      const gen = () => `${client.sessionId}:${now.toString(36)}${Math.random().toString(36).slice(2,6)}`;
      const id = (rawId ? rawId : gen()).slice(0, 64);

      const floor = {
        id,
        owner: client.sessionId,
        x: clamp(Number(payload?.x) || 0, -2000, 20000),
        y: clamp(Number(payload?.y) || 0, -2000, 20000),
        width: clamp(Number(payload?.width) || 80, 20, 240),
        height: clamp(Number(payload?.height) || 20, 10, 120),
        color: String(payload?.color || "#636e72").slice(0, 16),
        t: now,
      };

      this.tg.floors.set(id, floor);
      try{ this.tg.floorUsed.set(client.sessionId, used + 1); }catch(_){ }
      try{ client.send("tg_floor_quota", { used: used + 1, limit: LIMIT }); }catch(_){ }
      this.broadcast("tg_floor", floor);
    });
    this.onMessage("tg_level", (client, { level }) => {
      if (this.state.mode !== "togester") return;
      if (this.state.phase !== "playing") return;
      if (this.tg.over) return;
      const p = this.state.players.get(client.sessionId);
      if (!p) return;

      // Allow ANY player to advance levels, but only step-by-1 to prevent skipping.
      const lv = clamp(parseInt(level ?? (this.tg.level + 1), 10) || (this.tg.level + 1), 1, 999);
      if (lv === this.tg.level) return; // duplicate
      if (lv !== this.tg.level + 1) return; // do not allow skipping or rewinding

      this.tg.level = lv;
      try{ this.tg.floors.clear(); }catch(_){ }
      try{ this.tg.boxes = {}; this.tg.puzzle = { level: lv, boxes: [], buttons: this.tg.buttons || {}, doors: [], lifts: [], bridges: [] }; }catch(_){ }
      try{ this.tg.itemOwners.clear(); }catch(_){ }
      this.broadcast("tg_level", { level: lv });
      this.broadcast("tg_floors", { floors: [] });
      this.broadcast("tg_boxes", { level: lv, boxes: [] });
      this.broadcast("tg_puzzle", this.tg.puzzle);
    });

    this.onMessage("tg_reset", (client, { t }) => {
      if (this.state.mode !== "togester") return;
      if (this.state.phase !== "playing") return;
      if (this.tg.over) return;
      const p = this.state.players.get(client.sessionId);
      if (!p?.isHost) return; // host-only
      // clear buttons, keep player snapshots
      this.tg.buttons = {};
      try{ this.tg.floors.clear(); }catch(_){ }
      try{ this.tg.boxes = {}; this.tg.puzzle = { level: this.tg.level, boxes: [], buttons: this.tg.buttons, doors: [], lifts: [], bridges: [] }; }catch(_){ }
      try{ this.tg.itemOwners.clear(); }catch(_){ }
      this.broadcast("tg_reset", { t: Number(t)||Date.now() });
      this.broadcast("tg_buttons", { buttons: this.tg.buttons });
      this.broadcast("tg_floors", { floors: [] });
      this.broadcast("tg_boxes", { level: this.tg.level, boxes: [] });
      this.broadcast("tg_puzzle", this.tg.puzzle);
    });

    // Togester game over (success/fail) -> result -> backToRoom
    // ---- 금칙어 게임 종료 → 방 로비로 리셋 ----
    this.onMessage("gk_over", (client, payload) => {
      if (this.state.mode !== "geumchikeo") return;
      if (this.state.phase !== "playing" && this.state.phase !== "over") return;
      // 호스트만 리셋 (없으면 요청한 클라이언트가 처리)
      let hostSid = null;
      for (const [sid, ps] of this.state.players.entries()){
        if (ps?.isHost){ hostSid = sid; break; }
      }
      const isHost = (!hostSid) || (client.sessionId === hostSid);
      if (!isHost) return;
      const keepHost = hostSid || client.sessionId;
      this.resetToLobby("match_end");
      try{
        for (const ps of this.state.players.values()) ps.isHost = false;
        const hp = this.state.players.get(keepHost);
        if (hp) hp.isHost = true;
        const hostNick = hp?.nick || "-";
        this.setMetadata({ ...this.metadata, hostNick });
      }catch(_){ }
      this.recomputeReady();
      this.syncMetadata();
      this.broadcast("backToRoom", { mode: "geumchikeo", reason: "match_end" });
    });


    // ---- DrawAnswer (그림맞추기) ----
    // 서버가 라운드 진행, 정답 채점, 승리 판정을 담당
    if (!this.da) this.da = { round:0, drawerIdx:0, drawerOrder:[], word:'', endAt:0, scores:{}, ops:[], timer:null, over:false };

    this.onMessage("da_enter", (client) => {
      if (this.state.mode !== "drawanswer") return;
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      if (!this.da.scores[client.sessionId]) this.da.scores[client.sessionId] = { nick: p.nick, correct: 0 };
      // 신규 참가자에게 현재 상태 전송
      if (this.da.round > 0) {
        const drawerSid = this.da.drawerOrder[this.da.drawerIdx % this.da.drawerOrder.length];
        client.send("da_state", {
          round: this.da.round, maxRounds: 99,
          drawerSid, drawerNick: this.da.scores[drawerSid]?.nick || "?",
          youAreDrawer: client.sessionId === drawerSid,
          endAt: this.da.endAt,
          scores: this.da.scores,
        });
        if (this.da.ops.length) client.send("da_replay", { ops: this.da.ops });
      }
    });

    this.onMessage("da_exit", (client) => { /* 방엔 남음 */ });

    this.onMessage("da_sync", (client) => {
      if (this.state.mode !== "drawanswer") return;
      // 아직 게임 안 시작이면 호스트 클라이언트에서 시작 트리거
      if (this.da.round === 0) this._daStartIfReady();
    });

    this.onMessage("da_draw", (client, payload) => {
      if (this.state.mode !== "drawanswer") return;
      const drawerSid = this.da.drawerOrder[this.da.drawerIdx % this.da.drawerOrder.length];
      if (client.sessionId !== drawerSid) return;
      this.da.ops.push({ t: "draw", segs: payload.segs, c: payload.c, w: payload.w });
      this.broadcast("da_draw", payload, { except: client });
    });

    this.onMessage("da_clear", (client) => {
      if (this.state.mode !== "drawanswer") return;
      const drawerSid = this.da.drawerOrder[this.da.drawerIdx % this.da.drawerOrder.length];
      if (client.sessionId !== drawerSid) return;
      this.da.ops.push({ t: "clear" });
      this.broadcast("da_clear", {});
    });

    this.onMessage("da_chat", (client, { text }) => {
      if (this.state.mode !== "drawanswer") return;
      if (this.da.over) return;
      const p = this.state.players.get(client.sessionId);
      const nick = p?.nick || "Player";
      const drawerSid = this.da.drawerOrder[this.da.drawerIdx % (this.da.drawerOrder.length||1)];
      const isDrawer = client.sessionId === drawerSid;
      const t = String(text || "").trim().slice(0, 100);
      if (!t) return;
      // scores에 없으면 즉시 등록 (da_enter 보다 먼저 채팅 오는 경우 대비)
      if (!this.da.scores[client.sessionId]) {
        this.da.scores[client.sessionId] = { nick, correct: 0 };
      }
      const sc = this.da.scores[client.sessionId];
      const correctCount = sc.correct || 0;
      const nickWithScore = correctCount > 0 ? `${nick} (정답 ${correctCount}회)` : nick;
      // 출제자는 정답 못 맞춤
      if (!isDrawer && this.da.word && t === this.da.word) {
        // 정답!
        this.da.scores[client.sessionId] = { ...(this.da.scores[client.sessionId]||{nick,correct:0}), correct: correctCount+1 };
        const newCorrect = correctCount + 1;
        const updatedNick = newCorrect > 0 ? `${nick} (정답 ${newCorrect}회)` : nick;
        this.broadcast("da_chat", { nick: updatedNick, text: t, correct: true, scores: this.da.scores });
        // 3정답 이상이면 승리
        if (newCorrect >= 3) {
          this._daOver(client.sessionId, nick);
          return;
        }
        // 정답자 나오면 다음 라운드
        setTimeout(() => { try { this._daNextRound(); } catch(_){} }, 2000);
        return;
      }
      this.broadcast("da_chat", { nick: nickWithScore, text: t, correct: false });
    });

    this.onMessage("tg_over", (client, payload) => {
      if (this.state.mode !== "togester") return;
      if (this.state.phase !== "playing") return;
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      if (this.tg.over) return;
      this.tg.over = true;

      const success = !!payload?.success;
      const reason = String(payload?.reason || (success ? "clear" : "fail")).slice(0, 64);
      this.finishTogester(success, reason, client.sessionId);
    });

// ---- SnakeTail relay (co-op competitive) ----
this.onMessage("st_state", (client, { state }) => {
  if (this.state.mode !== "snaketail") return;
  if (this.state.phase !== "playing") return;
  const p = this.state.players.get(client.sessionId);
  if (!p) return;

  const s = state || {};
  const sid = client.sessionId;

  const body = Array.isArray(s.body) ? s.body.slice(0, 40).map(pt => ({
    x: clamp(Number(pt?.x) || 0, -4000, 8000),
    y: clamp(Number(pt?.y) || 0, -4000, 8000),
  })) : [];

  const prev_snap = this.st.players[sid] || {};
  const snap = {
    x: clamp(Number(s.x) || 0, -4000, 8000),
    y: clamp(Number(s.y) || 0, -4000, 8000),
    dir: clamp(Number(s.dir) || 0, -1000, 1000),
    mass: clamp(Number(s.mass || 0) || 0, 0, 99999),
    alive: (s.alive !== false),
    // 정적 값: 전송됐을 때만 갱신, 없으면 이전 값 유지
    stageIdx: (s.stageIdx !== undefined) ? clamp(parseInt(s.stageIdx, 10) || 0, 0, 99) : (prev_snap.stageIdx || 0),
    nick: String(p.nick || s.nick || prev_snap.nick || "Player").slice(0, 16),
    colorHue: (s.colorHue !== undefined) ? clamp(parseInt(s.colorHue, 10) || 0, 0, 359) : (prev_snap.colorHue ?? (p.seat * 57 + 22) % 360),
    body,
  };

  this.st.players[sid] = snap;

  const hadScore = !!this.st.scores[sid];
  const prev = this.st.scores[sid] || { mass: 0, alive: true, nick: snap.nick };
  // If server already marked dead (e.g., via kill event), keep it dead.
  const alive = (prev.alive === false) ? false : snap.alive;
  this.st.scores[sid] = { mass: snap.mass, alive, nick: snap.nick };

  // Convert wall/self deaths into food using the existing state stream. Host kill
  // events mark prev.alive=false first, preventing duplicate corpse pellets.
  if (hadScore && prev.alive !== false && snap.alive === false){
    const sourceBody = body.length ? body : (Array.isArray(prev_snap.body) ? prev_snap.body : []);
    const out = [];
    for(let i=0; i<sourceBody.length && out.length<80; i++){
      const pt=sourceBody[i]; if(!pt) continue;
      const value=clamp(Math.round(snap.mass/Math.max(1,sourceBody.length))||1,1,4);
      const item={id:`death-${sid}-${Date.now()}-${i}`,x:clamp(Number(pt.x)||0,0,7200),y:clamp(Number(pt.y)||0,0,4400),kind:value>=4?3:(value>=2?2:1),value};
      this.st.foods.push(item);out.push(item);
    }
    if(out.length)this.broadcast("st_spawn",{foods:out});
    this.broadcast("st_event",{event:{kind:"death",victimSid:sid,killerSid:"",t:Date.now(),pellets:out.map(x=>x.id)}});
    this.maybeAutoEndSnakeTail();
  }
});

this.onMessage("st_eat", (client, { id }) => {
  if (this.state.mode !== "snaketail") return;
  if (this.state.phase !== "playing") return;
  const sid = client.sessionId;
  const foodId = String(id || "");
  if (!foodId) return;

  const idx = (this.st.foods || []).findIndex(f => String(f?.id) === foodId);
  if (idx < 0) return;

  const [food] = this.st.foods.splice(idx, 1);
  const value = clamp(Number(food?.value || 2) || 2, 1, 12);
  const combo = this.applySnakeTailComboEat ? this.applySnakeTailComboEat(sid, food) : { bonus: 0, comboText: "" };
  const bonus = clamp(Number(combo?.bonus || 0) || 0, 0, 24);

  this.broadcast("st_eaten", { id: foodId, eaterSid: sid, value, bonus, token: String(food?.token || ""), comboText: String(combo?.comboText || "") });

  const cur = this.st.scores[sid] || { mass: 0, alive: true, nick: this.state.players.get(sid)?.nick || "Player" };
  cur.mass = (Number(cur.mass) || 0) + value + bonus;
  // keep alive flag if already dead
  cur.alive = cur.alive !== false;
  this.st.scores[sid] = cur;

  // keep food count roughly constant
  const nf = this.randFood();
  this.st.foods.push(nf);
  this.broadcast("st_spawn", { foods: [nf] });
});

this.onMessage("st_spawn", (client, { foods }) => {
  if (this.state.mode !== "snaketail") return;
  if (this.state.phase !== "playing") return;
  const p = this.state.players.get(client.sessionId);
  if (!p?.isHost) return;

  const arr = Array.isArray(foods) ? foods : [];
  if (!arr.length) return;

  const out = [];
  for (const f of arr){
    if (!f || typeof f !== "object") continue;
    const id = String(f.id || `${Date.now()}-${Math.floor(Math.random()*1e9)}`);
    const x = clamp(Number(f.x) || 0, 0, 2400);
    const y = clamp(Number(f.y) || 0, 0, 1400);
    const value = clamp(Number(f.value || 2) || 2, 1, 12);
    const token = String(f.token || "").slice(0, 4);
    const tokenType = String(f.tokenType || "plain").slice(0, 12);
    const item = { id, x, y, value, token, tokenType };
    this.st.foods.push(item);
    out.push(item);
    if (out.length >= 80) break;
  }
  if (out.length) this.broadcast("st_spawn", { foods: out });
});

this.onMessage("st_event", (client, { event }) => {
  if (this.state.mode !== "snaketail") return;
  if (this.state.phase !== "playing") return;
  const p = this.state.players.get(client.sessionId);
  if (!p?.isHost) return;

  const ev = event || {};
  this.broadcast("st_event", { event: ev });

  // If host reports a kill, reflect it in server score so last-alive detection works.
  if (ev && ev.kind === "kill"){
    const victimSid = String(ev.victimSid || "");
    if (victimSid){
      const cur = this.st.scores[victimSid] || { mass: 0, alive: true, nick: this.state.players.get(victimSid)?.nick || "Player" };
      cur.alive = false;
      this.st.scores[victimSid] = cur;
      if (this.st.players[victimSid]) this.st.players[victimSid].alive = false;
      this.maybeAutoEndSnakeTail();
    }
  }
});

this.onMessage("st_over", (client, { reason, winnerSid }) => {
  if (this.state.mode !== "snaketail") return;
  if (this.state.phase !== "playing") return;
  const p = this.state.players.get(client.sessionId);
  if (!p?.isHost) return;
  this.finishSnakeTail(String(reason || "client_over").slice(0, 64), String(winnerSid || ""));
});

// ── Soccer message handlers ──────────────────────────────────────────────

// Player position relay
this.onMessage("sc_pos", (client, payload) => {
  if (this.state.mode !== "soccer") return;
  if (this.state.phase !== "playing") return;
  if (!this.sc) return;
  const sid = client.sessionId;
  // 투게스터(tg_state)와 동일하게: "미리 등록되어 있어야만" 받아주지 않고,
  // 정식으로 착석된(seat 배정된) 클라이언트라면 이 자리에서 즉석으로
  // 등록하고 받아준다. initSoccer() 시점의 등록 타이밍을 조금이라도
  // 놓치면 그 이후 위치가 영구히 무시되던 문제의 근본 원인이었다.
  let p = this.sc.players?.[sid];
  if (!p) {
    const seat = Number(this.state.order?.get(sid) ?? -1);
    if (seat < 0) return; // 정말로 착석되지 않은 관전자만 무시
    const ps = this.state.players.get(sid);
    p = this.sc.players[sid] = {
      x: 0, y: 0, dir: 0, vx: 0, vy: 0,
      nick: String(ps?.nick || "Player"),
      seat,
      team: seat % 2 === 0 ? "A" : "B",
      kickAt: 0, kickCharge: 0, tackle: false,
    };
  }
  p.x   = Number(payload.x   ?? p.x);
  p.y   = Number(payload.y   ?? p.y);
  p.dir = Number(payload.dir ?? p.dir);
  p.vx  = Number(payload.vx  ?? 0);
  p.vy  = Number(payload.vy  ?? 0);
  p.tackle = !!payload.tackle;
  // 킥은 "한 프레임만 true"인 엣지 이벤트라 일반 위치 갱신에 덮여 사라질 수 있다.
  // 그래서 boolean이 아니라 "발생 시각(ms)"을 점성(sticky) 필드로 저장한다 —
  // 다음 평범한 위치 패킷이 와도 kickAt이 없으면 덮어쓰지 않으므로, 집계
  // 브로드캐스트가 몇 번을 거치든 그 킥 이벤트가 살아남는다. 받는 쪽은
  // "이 sid에서 마지막으로 처리한 kickAt과 다르면 새 킥"으로 판정한다.
  if (payload.kickAt) {
    p.kickAt     = Number(payload.kickAt) || p.kickAt;
    p.kickCharge = Number(payload.kickCharge ?? p.kickCharge ?? 0);
  }

  // 투게스터의 tg_state→tg_players와 동일한 패턴: 받은 위치는 서버가 들고
  // 있는 "전체 인원" 집계(this.sc.players)에 반영만 하고, 실제 클라이언트로는
  // 그 전체 집계를 주기적으로(~20Hz) 통째로 내려보낸다. 받는 쪽 클라이언트가
  // 그 sid를 "이미 알고 있어야" 한다는 전제가 전혀 없어서, roster 타이밍
  // 문제와 무관하게 항상 자기복구된다.
  const now = Date.now();
  if (now - (this.sc.lastPosBroadcastAt || 0) < 33) return; // ~30Hz (was ~20Hz; tighter for smoother sync)
  this.sc.lastPosBroadcastAt = now;
  this.broadcast("sc_players", { players: this.sc.players });
});

// Ball position relay. 투게스터의 tg_push처럼 "보낸 사람이 정말 호스트인지"만
// 최소한으로 확인하고 그 외엔 별도 등록/사전조건 없이 그대로 릴레이한다.
this.onMessage("sc_ball", (client, payload) => {
  if (this.state.mode !== "soccer") return;
  if (this.state.phase !== "playing") return;
  if (!this.sc) return;
  // Only accept from the host (seat 0) — but fall back to the ps.isHost flag
  // too, in case seat/order ever drifts from the actual host assignment.
  const seat = Number(this.state.order?.get(client.sessionId) ?? -1);
  const ps = this.state.players.get(client.sessionId);
  if (seat !== 0 && !ps?.isHost) return;
  this.sc.ball = { x: Number(payload.x ?? 0), y: Number(payload.y ?? 0), vx: Number(payload.vx ?? 0), vy: Number(payload.vy ?? 0), owner: payload.owner ?? null };
  this.broadcast("sc_ball", this.sc.ball, { except: client });
});

// Goal scored (host only — host is authoritative for ball physics)
this.onMessage("sc_goal", (client, payload) => {
  if (this.state.mode !== "soccer") return;
  if (this.state.phase !== "playing") return;
  if (this.sc?.over) return;
  const seat = Number(this.state.order?.get(client.sessionId) ?? -1);
  const ps = this.state.players.get(client.sessionId);
  if (seat !== 0 && !ps?.isHost) return;
  const team   = String(payload.team || "");
  if (team !== "A" && team !== "B") return;
  const scoreA = Number(payload.scoreA ?? 0);
  const scoreB = Number(payload.scoreB ?? 0);
  if (this.sc) { this.sc.score.A = scoreA; this.sc.score.B = scoreB; }
  // Broadcast to everyone (including host so all clients update score)
  this.broadcast("sc_goal", { team, scoreA, scoreB });
});

// Tackle-steal stun — host is authoritative for ball physics/tackle detection.
// Must reach the VICTIM's own client (not just everyone else's local view of
// them) so their own updateMe() actually blocks input during the stun window.
this.onMessage("sc_stun", (client, payload) => {
  if (this.state.mode !== "soccer") return;
  if (this.state.phase !== "playing") return;
  const seat = Number(this.state.order?.get(client.sessionId) ?? -1);
  const ps = this.state.players.get(client.sessionId);
  // NOTE: seat===0만 허용하면, 원래 방장(0번 자리)이 중간 퇴장한 뒤 새로 선출된
  // 방장(0번이 아닌 자리)이 보내는 태클/스턴 판정이 전부 조용히 씹혀서 "공/스턴이
  // 안 먹힌다"는 증상으로 이어졌다. sc_ball/sc_goal/sc_over와 동일하게 isHost도
  // 함께 허용해 방장 승계 후에도 판정 권한이 정상적으로 이어지게 한다.
  if (seat !== 0 && !ps?.isHost) return;
  const sid = String(payload.sid || "");
  const dur = Number(payload.dur || 0);
  if (!sid || dur <= 0) return;
  this.broadcast("sc_stun", { sid, dur });
});

// Game over (host sends when timer runs out)
this.onMessage("sc_over", (client, payload) => {
  if (this.state.mode !== "soccer") return;
  if (this.state.phase !== "playing") return;
  const seat = Number(this.state.order?.get(client.sessionId) ?? -1);
  const ps = this.state.players.get(client.sessionId);
  if (seat !== 0 && !ps?.isHost) return;
  const winner = String(payload.winner || "draw");
  this.finishSoccer(winner);
});

// State sync request (late-join or reconnect)
// phase 조건 제거 — 게임 중·직후 모두 응답, startedAt > 0 이면 항상 전송
this.onMessage("sc_sync", (client) => {
  try{
    if (!this.sc) return;
    if (this.sc.startedAt <= 0) return; // 아직 initSoccer 전
    this.ensureSoccerPlayerRegistered(client.sessionId);
    client.send("sc_timer", { startTs: this.sc.startedAt, durationMs: this.sc.durationMs });
    if (this.sc.ball) client.send("sc_ball", this.sc.ball);
    client.send("sc_goal_sync", { scoreA: this.sc.score.A, scoreB: this.sc.score.B });
    client.send("sc_roster", { players: buildHumanRoster(this) });
  }catch(_){}
});

// ── End Soccer message handlers ──────────────────────────────────────────

    
    // Duel relay: no persistence. Only active match players can send.
    this.onMessage("duel_state", (client, payload) => {
      if (this.state.modeType !== "duel") return;
      if (this.state.phase !== "playing") return;

      const state = payload?.state;
      const requestedSid = payload?.sid;

      // Allow the active human to proxy CPU snapshots for spectators.
      let sid = client.sessionId;
      if (requestedSid === CPU_SID) sid = CPU_SID;

      if (this.tour?.active){
        const { a, b } = this.tour.active;
        // only active match human clients can send
        if (client.sessionId !== a && client.sessionId !== b) return;
        // proxy allowed only if CPU is one of active players
        if (sid === CPU_SID && a !== CPU_SID && b !== CPU_SID) return;
      }

      // broadcast to everyone in the room (including spectators)
      this.broadcast("duel_state", { sid, state });
    });

    this.onMessage("duel_event", (client, payload) => {
      const fastEvent=payload?.event;
      if(this.state.mode==='waterblast'&&this.state.phase==='playing'&&(fastEvent?.__waterblastFast===1||fastEvent?.__waterblastWorldFast===1)){
        if(fastEvent.__waterblastWorldFast===1&&!this.state.players.get(client.sessionId)?.isHost)return;
        this.broadcast('duel_event',{sid:client.sessionId,event:fastEvent});return;
      }
      if (this.state.modeType !== "duel") return;
      if (this.state.phase !== "playing") return;

      const event = payload?.event;
      const requestedSid = payload?.sid;

      let sid = client.sessionId;
      if (requestedSid === CPU_SID) sid = CPU_SID;

      if (this.tour?.active){
        const { a, b } = this.tour.active;
        if (client.sessionId !== a && client.sessionId !== b) return;
        if (sid === CPU_SID && a !== CPU_SID && b !== CPU_SID) return;
      }

      this.broadcast("duel_event", { sid, event });
    });

    this.onMessage("input", (client, { mask }) => {
      // no per-input logging / storage
      if (this.state.phase !== "playing") return;
      const m = clamp(parseInt(mask ?? 0, 10) || 0, 0, 63);
      this.inputs.set(client.sessionId, m);
    });

    // Stackga: client notifies when they died (only active match players)
    this.onMessage("duel_over", (client, payload) => {
      if (this.state.modeType !== "duel") return;
      if (this.state.phase !== "playing") return;
      if (!this.tour?.active) return;
      const { a, b } = this.tour.active;

      // Only active match human clients can submit the result.
      if (client.sessionId !== a && client.sessionId !== b) return;

      // Allow host to proxy CPU defeat.
      const requestedLoser = payload?.loserSid;
      let loserSid = client.sessionId;
      if (requestedLoser === CPU_SID && (a === CPU_SID || b === CPU_SID)){
        loserSid = CPU_SID;
      } else if (requestedLoser === client.sessionId){
        loserSid = client.sessionId;
      }

      const winnerSid = (loserSid === a) ? b : a;

      const loser = this.state.players.get(loserSid);
      const winner = this.state.players.get(winnerSid);

      // record winners for bracket
      if (this.tour.type === 2){
        this.tour.w1 = winnerSid;
      } else if (this.tour.type === 3){
        this.tour.w1 = winnerSid;
      } else {
        if (this.tour.stage === 0) this.tour.w1 = winnerSid;
        else if (this.tour.stage === 1) this.tour.w2 = winnerSid;
        else if (this.tour.stage === 2) this.tour.w1 = winnerSid; // final winner
      }

      this.broadcast("result", {
        done: false,
        winnerSid,
        loserSid,
        winnerNick: winner?.nick || "?",
        loserNick: loser?.nick || "?"
      });

      // advance after short delay
      setTimeout(()=>{
        if (!this.tour) return;
        this.tour.stage += 1;
        // if tournament complete
        if (this.tour.type === 2){
          this.finishDuelTournament(this.tour.w1);
        } else if (this.tour.type === 3){
          if (this.tour.stage >= 2){
            this.finishDuelTournament(this.tour.w1);
          } else {
            this.startNextDuelMatch();
          }
        } else {
          if (this.tour.stage >= 3){
            this.finishDuelTournament(this.tour.w1);
          } else {
            this.startNextDuelMatch();
          }
        }
      }, 2500);
    });

  }

  onJoin(client, options){
    try{ this._lastClientPing.set(client.sessionId, Date.now()); }catch(_){ }

    const nick = String(options?.nick || "Player").slice(0, 20);
    const p = new PlayerState();
    p.nick = nick;
    this.state.players.set(client.sessionId, p);

    // host: first joiner
    if (this.state.playerCount === 0){
      p.isHost = true;
      this.setMetadata({ ...this.metadata, hostNick: nick });
    }

    // playerCount/allReady are derived in recomputeReady()
    // seat order
    if (!this.state.order.has(client.sessionId)){
      const used = new Set(Array.from(this.state.order.values()));
      let seat=0;
      while (used.has(seat) && seat < this.maxClients) seat++;
      this.state.order.set(client.sessionId, seat);
    }

    this.recomputeReady();
    this.syncMetadata();

    // Late-join: if the room is already playing a co-op game, explicitly send the
    // 'started' message to this client so they don't get stuck in the lobby UI.
    try{
      if (this.state.modeType === "coop" && this.state.phase === "playing"){
        client.send("started", {
          mode: this.state.mode,
          tickRate: this.tickRate,
          playerCount: Number(this.state.playerCount || 0),
          maxClients: Number(this.maxClients || this.state.maxClients || 0),
          startedAt: this.matchStartedAt || Date.now(),
          ...(this.state.mode === "suhaktokki" && this._suhakStartPayload ? { startPayload: this._suhakStartPayload } : {}),
          ...( (this.state.mode === "mathexplorer" || this.state.mode === "math-explorer") && this._mathStartPayload ? { startPayload: this._mathStartPayload } : {}),
          ...( this.state.mode === "backrooms3d" && this.br && this.br.startPayload ? { startPayload: this.br.startPayload } : {}),
        });
        // Soccer: late-joiner (and everyone else) get a fresh full roster —
        // mirrors Togester's tg_players broadcast pattern instead of relying
        // on a single bridge_init snapshot.
        if (this.state.mode === "soccer" && this.sc){
          this.ensureSoccerPlayerRegistered(client.sessionId);
          this.broadcast("sc_roster", { players: buildHumanRoster(this) });
        }
      }
    }catch(_){ }

    // Late-join sync for SnakeTail (spectators can still see foods/timer)
    try{
      if (this.state.mode === "snaketail" && this.state.phase === "playing" && this.st){
        client.send("st_timer", { startTs: this.st.startedAt || Date.now(), durationMs: this.st.durationMs || 180000 });
        client.send("st_foods", { foods: this.st.foods || [] });
        client.send("st_players", { players: this.st.players || {} });
        client.send("st_scores", { scores: this.st.scores || {} });
      }
    }catch(_){ }

    // Togester: late join sync (level/buttons/floors)
    try{
      if (this.state.mode === "togester" && this.state.phase === "playing" && !this.tg.over){
        client.send("tg_level", { level: this.tg.level });
        client.send("tg_buttons", { buttons: this.tg.buttons });
        client.send("tg_floors", { floors: Array.from(this.tg.floors.values()) });
        // per-life floor quota info
        const used = Number(this.tg.floorUsed?.get(client.sessionId) || 0);
        client.send("tg_floor_quota", { used, limit: 2 });
      }
    }catch(_){ }

    // Backrooms3d: late join resync
    try{
      if (this.state.mode === "backrooms3d" && this.state.phase === "playing" && this.br){
        if (this.br.latestWorld) client.send("br_msg", { msg: this.br.latestWorld });
        for (const sid of Object.keys(this.br.latestStates || {})){
          client.send("br_msg", { msg: this.br.latestStates[sid] });
        }
        for (const c of (this.br.latestChat || [])) client.send("br_msg", { msg: c });
      }
    }catch(_){ }

  }

  onDispose(){
    // 방이 완전히 제거될 때 모든 타이머/데이터 정리
    try{ if (this.da?.timer) clearTimeout(this.da.timer); }catch(_){ }
    try{ clearClockTimer(this._mainLoopTimer); }catch(_){ }
    try{ clearClockTimer(this.st?.timer); }catch(_){ }
    try{ clearClockTimer(this.st?.interval); }catch(_){ }
    // 모든 게임 상태 null 처리 → GC 해제
    this.da = null;
    this.br = null;
    try{ this.tg?.players?.clear(); this.tg?.floors?.clear(); this.tg?.floorUsed?.clear(); }catch(_){ }
    this.tg = null;
    try{ this.st?.players && (this.st.players = {}); this.st?.foods && (this.st.foods = []); }catch(_){ }
    this.st = null;
    try{ clearClockTimer(this.sc?.timer); }catch(_){ }
    try{ if (this.sc) { this.sc.players = {}; this.sc.ball = null; } }catch(_){ }
    this.sc = null;
    this.tour = null;
    try{ this.inputs?.clear(); }catch(_){ }
    try{ this._lastClientPing?.clear(); }catch(_){ }
  }

  onLeave(client){
    try{ this._lastClientPing.delete(client.sessionId); }catch(_){ }

    const leaving = this.state.players.get(client.sessionId);
    const nick = leaving?.nick || "Player";
    this.state.players.delete(client.sessionId);
    this.state.order.delete(client.sessionId);
    this.inputs.delete(client.sessionId);
    // Togester transient state cleanup (no persistence)
    try{
      if (this.tg?.players) this.tg.players.delete(client.sessionId);
      try{ if (this.tg?.floorUsed) this.tg.floorUsed.delete(client.sessionId); }catch(_){ }
      try{
        if (this.tg?.floors){
          const removed = [];
          for (const [fid, fl] of this.tg.floors.entries()){
            if (fl && fl.owner === client.sessionId){
              this.tg.floors.delete(fid);
              removed.push(fid);
            }
          }
          if (removed.length){
            this.broadcast("tg_floor_remove", { owner: client.sessionId, ids: removed });
          }
        }
      }catch(_){ }
      if (this.state.mode === "togester" && this.state.phase === "playing"){
        const out = {};
        for (const [sid, st] of this.tg.players.entries()) out[sid] = st;
        this.broadcast("tg_players", { players: out });
      }
    }catch(_){ }
// SnakeTail transient state cleanup (no persistence)
try{
  if (this.st && this.state.mode === "snaketail"){
    delete this.st.players[client.sessionId];
    delete this.st.scores[client.sessionId];
    // Keep snapshots consistent for spectators
    if (this.state.phase === "playing"){
      this.broadcast("st_players", { players: this.st.players });
      this.broadcast("st_scores", { scores: this.st.scores });
      this.maybeAutoEndSnakeTail();
    }
  }
}catch(_){ }

    // Togester: if someone leaves mid-run, end the round for remaining players
    // so the room reliably transitions back.
    try{
      if (this.state.mode === "togester" && this.state.phase === "playing" && this.tg && !this.tg.over){
        const humansLeft = Array.from(this.state.players.keys()).filter(sid => sid !== CPU_SID);
        if (humansLeft.length === 1){
          this.tg.over = true;
          const winnerSid = humansLeft[0];
          this.finishTogester(true, "player_left", winnerSid);
        }
      }
    }catch(_){ }

    // Recompute derived lobby state
    this.recomputeReady();

    // If no human players remain, reset the room back to lobby so it never gets stuck in "playing".
    // (This fixes the issue where everyone leaves but the room still shows "게임중".)
    if (this.state.playerCount <= 0){
      this.resetToLobby("empty");
      return;
    }

    // If host left, promote the smallest seat (humans only) to host
    {
      const players = Array.from(this.state.players.entries());
      let hostSid = null;
      let best = 999;
      for (const [sid] of players){
        if (sid === CPU_SID) continue;
        const seat = this.state.order.get(sid);
        if (seat !== undefined && seat < best){
          best = seat;
          hostSid = sid;
        }
      }
      for (const [sid, ps] of players){
        ps.isHost = (sid === hostSid);
      }
      const hostNick = hostSid ? (this.state.players.get(hostSid)?.nick || "-") : "-";
      this.setMetadata({ ...this.metadata, hostNick });
    }

    this.syncMetadata();


  }

  recomputeReady(){
    // NOTE: host is implicitly ready.
    // CPU is a pseudo-player used only for solo-duel and does not count as a human.
    let humans = 0;
    let nonHostHumansReady = true;

    for (const [sid, p] of this.state.players.entries()){
      if (sid === CPU_SID) continue;
      humans++;
      if (!p.isHost && !p.ready) nonHostHumansReady = false;
    }

    this.state.playerCount = humans;
    if (this.state.modeType === "duel"){
      this.state.allReady = (humans >= 1) && nonHostHumansReady;
    } else {
      const minHumans = (["suhaktokki","mathexplorer"].includes(this.state.mode)) ? 1 : 2;
      this.state.allReady = (humans >= minHumans) && nonHostHumansReady;
    }
  }

  syncMetadata(){
    const status = (this.state.phase === "playing") ? "playing" : "waiting";
    this.setMetadata({
      ...this.metadata,
      title: this.state.title,
      mode: this.state.mode,
      modeType: this.state.modeType,
      status,
      maxClients: this.maxClients,
    });
  }

  resetToLobby(reason = "empty"){
    // Stop main loop + any game-specific timers
    clearClockTimer(this._mainLoopTimer);
    this._mainLoopTimer = null;
    this.started = false;
    this.matchStartedAt = 0;


    // Clear duel tournament state
    this.tour = null;

    // Clear coop transient states
    try{
      if (this.tg){
        this.tg.players = new Map();
        this.tg.buttons = {};
        this.tg.boxes = {};
        this.tg.puzzle = null;
        this.tg.floors = new Map();
        this.tg.floorUsed = new Map();
        this.tg.level = 1;
        this.tg.lastBroadcastAt = 0;
        this.tg.over = false;
      }
    }catch(_){ }
    try{
      if (this.st){
        clearClockTimer(this.st.timer);
        clearClockTimer(this.st.interval);
        this.st.timer = null;
        this.st.interval = null;
        this.st.players = {};
        this.st.foods = [];
        this.st.scores = {};
        this.st.startedAt = 0;
        this.st.durationMs = 180000;
      }
    }catch(_){ }

    // Remove pseudo CPU seat if present
    try{
      if (this.state.players.has(CPU_SID)) this.state.players.delete(CPU_SID);
      if (this.state.order.has(CPU_SID)) this.state.order.delete(CPU_SID);
      this.inputs.delete(CPU_SID);
    }catch(_){ }

    // Reset room phase/state so late joiners don't get stuck in "playing".
    this.tick = 0;
    this.state.phase = "lobby";
    this.state.allReady = false;
    this.state.playerCount = 0;
    for (const p of this.state.players.values()){
      p.ready = false;
      p.isHost = false;
    }

    // Clear drawanswer state
    try{
      if (this.da) {
        if (this.da.timer) { try{ clearTimeout(this.da.timer); }catch(_){} }
        this.da = { round:0, drawerIdx:0, drawerOrder:[], word:'', endAt:0, scores:{}, ops:[], timer:null, over:false };
      }
    }catch(_){ }

    // Clear backrooms3d state (positions, world snapshot, chat log)
    try{
      if (this.br) {
        this.br.latestStates = {};
        this.br.dirtyStates = {};
        this.br.latestWorld = null;
        this.br.latestChat = [];
        this.br.startPayload = null;
        this.br.ending = false;
      }
    }catch(_){ }

    // Update metadata
    try{
      this.setMetadata({ ...this.metadata, status: "waiting", hostNick: "-", resetReason: String(reason||"empty").slice(0,24) });
    }catch(_){ }
    this.syncMetadata();
  }

  startGameLoop(){
    if (this.started) return;
    this.started = true;
    clearClockTimer(this._mainLoopTimer);
    this._mainLoopTimer = null;
    // Pre-fill inputs with 0 for connected players
    for (const sid of this.state.players.keys()){
      if (!this.inputs.has(sid)) this.inputs.set(sid, 0);
    }

    this._mainLoopTimer = this.clock.setInterval(() => {
      this.tick++;
      const frameInputs = {};
      if (this.state.modeType === "duel" && this.tour?.active){
        // only active match players produce inputs; spectators just receive them
        const { a, b } = this.tour.active;
        frameInputs[a] = this.inputs.get(a) ?? 0;
        frameInputs[b] = this.inputs.get(b) ?? 0;
      } else {
        for (const sid of this.state.players.keys()){
          frameInputs[sid] = this.inputs.get(sid) ?? 0;
        }
      }
      this.broadcast("frame", { tick: this.tick, inputs: frameInputs });
    }, Math.floor(1000 / this.tickRate));
  }

  initDuelTournament(){
    const sids = Array.from(this.state.players.keys());
    shuffle(sids);
    const n = sids.length;
    const type = (n >= 4) ? 4 : (n === 3 ? 3 : 2);

    this.tour = { type, stage: 0, players: sids, bye: null, w1: null, w2: null, active: null, seeds: null };

    if (type === 3){
      this.tour.bye = sids[2];
    }
    // immediately start first match
    this.startNextDuelMatch();
  }

  startNextDuelMatch(){
    if (!this.tour) return;
    const t = this.tour;
    const sids = t.players;

    let a=null,b=null, roundLabel="";
    if (t.type === 2){
      a = sids[0]; b = sids[1];
      roundLabel = "결승";
    } else if (t.type === 3){
      if (t.stage === 0){
        a = sids[0]; b = sids[1];
        roundLabel = "준결";
      } else if (t.stage === 1){
        a = t.w1; b = t.bye;
        roundLabel = "결승";
      } else {
        this.finishDuelTournament(t.w1);
        return;
      }
    } else { // 4
      if (t.stage === 0){
        a = sids[0]; b = sids[1];
        roundLabel = "준결 1";
      } else if (t.stage === 1){
        a = sids[2]; b = sids[3];
        roundLabel = "준결 2";
      } else if (t.stage === 2){
        a = t.w1; b = t.w2;
        roundLabel = "결승";
      } else {
        this.finishDuelTournament(t.w1);
        return;
      }
    }

    if (!a || !b) return;

    t.active = { a, b, label: roundLabel };
    t.seeds = { seedA: (Math.random()*2**32)>>>0, seedB: (Math.random()*2**32)>>>0 };
    // reset last input snapshot for active players
    this.inputs.set(a, 0);
    this.inputs.set(b, 0);

    const pa = this.state.players.get(a);
    const pb = this.state.players.get(b);

    this.broadcast("match", {
      gameId: this.state.mode,
      aSid: a,
      bSid: b,
      aNick: pa?.nick || "A",
      bNick: pb?.nick || "B",
      seedA: t.seeds.seedA,
      seedB: t.seeds.seedB,
      roundLabel: roundLabel
    });

    // Let spectators know too
    this.broadcast("system", { nick: "SYSTEM", text: `🎮 매치 시작: ${(pa?.nick||"A")} vs ${(pb?.nick||"B")} (${roundLabel})`, at: new Date().toISOString() });

  }

  _daStartIfReady(){
    const da = this.da;
    if (!da || da.round > 0 || da.over) return;
    const sids = Array.from(this.state.players.keys());
    if (sids.length < 2) return;
    da.scores = {};
    for (const sid of sids) {
      const p = this.state.players.get(sid);
      da.scores[sid] = { nick: p?.nick || "Player", correct: 0 };
    }
    da.drawerOrder = sids.slice();
    da.drawerIdx = 0;
    da.ops = [];
    da.over = false;
    this._daNextRound();
  }

  _daNextRound(){
    const da = this.da;
    if (!da || da.over) return;
    da.ops = [];
    this.broadcast("da_clear", {});
    const WORDS = ["사과","바나나","고양이","강아지","자동차","비행기","피자","햄버거","사자","코끼리","기린","펭귄","로봇","우주선","무지개","눈사람","수박","딸기","포도","당근","토끼","거북이","악어","상어","독수리","호랑이","곰","여우","늑대","돌고래","문어","게","새우","잠수함","기차","배","헬리콥터","성","탑","다리","섬","화산","폭포","소","말","닭","오리","돼지","양","원숭이"];
    da.word = WORDS[Math.floor(Math.random() * WORDS.length)];
    da.round++;
    da.endAt = Date.now() + 90000;
    const drawerSid = da.drawerOrder[da.drawerIdx % da.drawerOrder.length];
    da.drawerIdx++;
    // 각 클라이언트에 상태 전송 (드로어는 제시어 포함)
    for (const [sid, p] of this.state.players.entries()) {
      const isDrawer = sid === drawerSid;
      try{
        p; // just to use p
        this.clients.find(c=>c.sessionId===sid)?.send("da_state", {
          round: da.round, maxRounds: 99,
          drawerSid, drawerNick: da.scores[drawerSid]?.nick || "?",
          youAreDrawer: isDrawer,
          endAt: da.endAt,
          scores: da.scores,
          announce: `라운드 ${da.round} 시작! 출제자: ${da.scores[drawerSid]?.nick || "?"}`,
        });
        if (isDrawer) {
          this.clients.find(c=>c.sessionId===sid)?.send("da_word", { word: da.word });
        }
      }catch(_){}
    }
    // 90초 후 타임아웃 → 다음 라운드
    if (da.timer) clearTimeout(da.timer);
    da.timer = setTimeout(() => {
      try {
        if (!da.over) {
          this.broadcast("da_chat", { nick: "시스템", text: `시간 초과! 정답은 [${da.word}] 이었습니다.`, system: true });
          this._daNextRound();
        }
      } catch(_) {}
    }, 91000);
  }

  _daOver(winnerSid, winnerNick){
    const da = this.da;
    if (!da || da.over) return;
    da.over = true;
    if (da.timer) clearTimeout(da.timer);
    this.broadcast("da_over", { winnerSid, winnerNick, scores: da.scores });
    // 3초 후 방으로 복귀
    setTimeout(() => {
      try {
        this.state.phase = "lobby";
        this.setMetadata({ ...this.metadata, status: "waiting" });
        this.broadcast("backToRoom", { mode: "drawanswer", reason: "match_end" });
        this.recomputeReady();
        this.syncMetadata();
        // da 초기화
        this.da = { round:0, drawerIdx:0, drawerOrder:[], word:'', endAt:0, scores:{}, ops:[], timer:null, over:false };
      } catch(_) {}
    }, 4000);
  }

    finishDuelTournament(winnerSid){
    const p = this.state.players.get(winnerSid);
    this.broadcast("result", { done: true, winnerSid, winnerNick: p?.nick || "?" });

    // return to room lobby after a short delay
    setTimeout(()=>{
      this.state.phase = "lobby";
      this.started = false;

      // Solo-duel cleanup: remove CPU pseudo player on return to lobby.
      if (this.state.players.has(CPU_SID)){
        try{ this.state.players.delete(CPU_SID); }catch(_){ }
        try{ this.state.order.delete(CPU_SID); }catch(_){ }
        try{ this.inputs.delete(CPU_SID); }catch(_){ }
      }

      for (const ps of this.state.players.values()) ps.ready = false;
      this.recomputeReady();
      this.setMetadata({ ...this.metadata, status: "waiting" });
      this.broadcast("backToRoom", {});
    }, 2500);
  }

  finishTogester(success, reason, bySid){
    const by = this.state.players.get(bySid);
    this.broadcast("result", {
      mode: "togester",
      done: true,
      success: !!success,
      reason: String(reason || (success ? "clear" : "fail")).slice(0, 64),
      bySid,
      byNick: by?.nick || "?",
    });

    setTimeout(()=>{
      this.state.phase = "lobby";
      this.started = false;
      for (const ps of this.state.players.values()) ps.ready = false;
      this.recomputeReady();
      this.setMetadata({ ...this.metadata, status: "waiting" });

      // reset transient togester state (전체 정리)
      try{ this.tg.players.clear(); }catch(_){ }
      try{ this.tg.floors.clear(); }catch(_){ }
      try{ this.tg.floorUsed.clear(); }catch(_){ }
      this.tg.buttons = {};
      this.tg.boxes = {};
      this.tg.puzzle = null;
      this.tg.level = 1;
      this.tg.lastBroadcastAt = 0;
      this.tg.over = false;

      this.broadcast("backToRoom", { mode: "togester" });
    }, 2500);
  }

  // --- SnakeTail helpers ---
  snakeFoodId(prefix="f"){
    return `${prefix}-${Date.now()}-${Math.floor(Math.random()*1e9)}`;
  }

  randSnakeTokenFood(x=null, y=null){
    const rx = (x == null) ? (96 + Math.random() * (2400 - 192)) : x;
    const ry = (y == null) ? (96 + Math.random() * (1400 - 192)) : y;
    const pick = Math.random();
    let token = String(1 + Math.floor(Math.random()*9));
    let tokenType = "num";
    let value = 2;
    if (pick > 0.78 && pick <= 0.92){ token = "+"; tokenType = "op"; value = 1; }
    else if (pick > 0.92 && pick <= 0.98){ token = "-"; tokenType = "op"; value = 1; }
    else if (pick > 0.98){ token = "×"; tokenType = "op"; value = 1; }
    return { id:this.snakeFoodId(tokenType), x:rx, y:ry, value, token, tokenType };
  }

  makeSnakeComboCluster(){
    const ops = ["+", "-", "×"];
    const op = ops[Math.floor(Math.random()*ops.length)];
    let a = 1 + Math.floor(Math.random()*9);
    let b = 1 + Math.floor(Math.random()*9);
    let result = a + b;
    if (op === "-"){
      if (a < b) [a,b] = [b,a];
      result = a - b;
    } else if (op === "×"){
      a = 1 + Math.floor(Math.random()*5);
      b = 1 + Math.floor(Math.random()*5);
      result = a * b;
    }
    const cx = 180 + Math.random() * (2400 - 360);
    const cy = 180 + Math.random() * (1400 - 360);
    const offsets = [[-34,-16],[-10,18],[18,-18],[42,16]];
    const parts = [
      { token:String(a), tokenType:"num", value:2 },
      { token:String(op), tokenType:"op", value:1 },
      { token:String(b), tokenType:"num", value:2 },
      { token:String(result), tokenType:"result", value:4 },
    ];
    return parts.map((part, idx)=>({
      id:this.snakeFoodId(`combo${idx}`),
      x: clamp(cx + offsets[idx][0] + (Math.random()*10-5), 96, 2400-96),
      y: clamp(cy + offsets[idx][1] + (Math.random()*10-5), 96, 1400-96),
      value: part.value,
      token: part.token,
      tokenType: part.tokenType,
    }));
  }

  randFood(){
    if (Math.random() < 0.28) return this.makeSnakeComboCluster()[0];
    return this.randSnakeTokenFood();
  }

  applySnakeTailComboEat(sid, food){
    this.st.comboTrack = this.st.comboTrack || {};
    const slot = this.st.comboTrack[sid] || { a:null, op:null, b:null, expect:null };
    const token = String(food?.token || "");
    const tokenType = String(food?.tokenType || "plain");
    const n = parseInt(token, 10);
    const isNum = Number.isFinite(n);
    let bonus = 0;
    let comboText = "";

    if (tokenType === "num" || (tokenType === "plain" && isNum)){
      if (slot.a == null){ slot.a = n; slot.op = null; slot.b = null; slot.expect = null; }
      else if (slot.a != null && slot.op && slot.b == null){
        slot.b = n;
        if (slot.op === "+") slot.expect = slot.a + slot.b;
        else if (slot.op === "-") slot.expect = slot.a - slot.b;
        else if (slot.op === "×" || slot.op === "x" || slot.op === "*") slot.expect = slot.a * slot.b;
      } else { slot.a = n; slot.op = null; slot.b = null; slot.expect = null; }
    } else if (tokenType === "op"){
      if (slot.a != null && slot.b == null && ["+","-","×","x","*"].includes(token)) slot.op = token;
      else { slot.a = null; slot.op = null; slot.b = null; slot.expect = null; }
    } else if (tokenType === "result"){
      if (slot.a != null && slot.op && slot.b != null && slot.expect != null && String(slot.expect) === token){
        bonus = clamp(Number(food?.value || 2) || 2, 1, 12);
        comboText = "X2배!";
      }
      slot.a = null; slot.op = null; slot.b = null; slot.expect = null;
    } else {
      slot.a = null; slot.op = null; slot.b = null; slot.expect = null;
    }
    this.st.comboTrack[sid] = slot;
    return { bonus, comboText };
  }

  initSnakeTail(){
    if (!this.st) return;
    // Clear previous round timers
    try{ this.st.timer && this.st.timer.clear && this.st.timer.clear(); }catch(_){ }
    try{ this.st.interval && this.st.interval.clear && this.st.interval.clear(); }catch(_){ }

    this.st.players = {};
    this.st.scores = {};
    this.st.foods = [];
    this.st.comboTrack = {};
    this.st.startedAt = Date.now();
    this.st.durationMs = 180000;

    // Seed foods
    const comboClusters = 16;
    for (let i=0; i<comboClusters; i++) this.st.foods.push(...this.makeSnakeComboCluster());
    const seedCount = 72;
    for (let i=0; i<seedCount; i++) this.st.foods.push(this.randSnakeTokenFood());

    // Seed scores from current room players
    try{
      for (const [sid, ps] of this.state.players.entries()){
        if (sid === CPU_SID) continue;
        this.st.scores[sid] = { mass: 8, alive: true, nick: ps?.nick || "Player" };
      }
    }catch(_){ }

    // Broadcast initial state
    this.broadcast("st_timer", { startTs: this.st.startedAt, durationMs: this.st.durationMs });
    this.broadcast("st_foods", { foods: this.st.foods });
    this.broadcast("st_scores", { scores: this.st.scores });
    this.broadcast("st_players", { players: this.st.players });

    // Periodic sync + gentle food respawn
    this.st.interval = this.clock.setInterval(()=>{
      if (this.state.mode !== "snaketail" || this.state.phase !== "playing") return;
      // keep foods topped up
      const maxFoods = 150;
      if (this.st.foods.length < maxFoods){
        const k = Math.min(4, maxFoods - this.st.foods.length);
        const out = [];
        if (Math.random() < 0.35 && (maxFoods - this.st.foods.length) >= 4){
          const cluster = this.makeSnakeComboCluster();
          this.st.foods.push(...cluster);
          out.push(...cluster);
        }
        for (let i=0; i<k && this.st.foods.length < maxFoods; i++){
          const f = this.randSnakeTokenFood();
          this.st.foods.push(f);
          out.push(f);
        }
        if (out.length) this.broadcast("st_spawn", { foods: out });
      }
      // broadcast snapshots for spectators/late joins
      this.broadcast("st_players", { players: this.st.players });
      this.broadcast("st_scores", { scores: this.st.scores });
      this.maybeAutoEndSnakeTail();
    }, 400);

    this.st.timer = this.clock.setTimeout(()=>{
      // Time over -> winner by mass (alive preferred)
      let bestSid = "";
      let bestMass = -1;
      const entries = Object.entries(this.st.scores || {});
      const alive = entries.filter(([,s])=> s && s.alive !== false);
      const arr = alive.length ? alive : entries;
      for (const [sid, s] of arr){
        const m = Number(s?.mass||0)||0;
        if (m > bestMass){ bestMass = m; bestSid = sid; }
      }
      this.finishSnakeTail("time", bestSid);
    }, this.st.durationMs);
  }

  maybeAutoEndSnakeTail(){
    if (!this.st || this.state.mode !== "snaketail" || this.state.phase !== "playing") return;
    const entries = Object.entries(this.st.scores || {});
    const alive = entries.filter(([,s])=> s && s.alive !== false);
    if (alive.length === 1){
      const winnerSid = alive[0][0];
      this.finishSnakeTail("last_alive", winnerSid);
    }
  }

  finishSnakeTail(reason, winnerSid){
    if (!this.st || this.state.mode !== "snaketail") return;
    if (this.state.phase !== "playing") return;

    // prevent duplicate finishes
    this.state.phase = "finishing";

    const winner = this.state.players.get(winnerSid);
    const winnerNick = winner?.nick || this.st.scores?.[winnerSid]?.nick || "우승자";

    this.broadcast("result", {
      mode: "snaketail",
      done: true,
      reason: String(reason || "end").slice(0, 64),
      winnerSid: String(winnerSid || ""),
      winnerNick: String(winnerNick || "우승자").slice(0, 24),
    });

    // return to room lobby after a short delay
    setTimeout(()=>{
      // stop timers
      try{ clearClockTimer(this.st.timer); }catch(_){ }
      try{ clearClockTimer(this.st.interval); }catch(_){ }

      this.state.phase = "lobby";
      this.started = false;
      for (const ps of this.state.players.values()) ps.ready = false;
      this.recomputeReady();
      this.setMetadata({ ...this.metadata, status: "waiting" });

      // reset transient snaketail state
      try{ this.st.players = {}; }catch(_){ }
      try{ this.st.foods = []; }catch(_){ }
      try{ this.st.scores = {}; }catch(_){ }

      this.broadcast("backToRoom", { mode: "snaketail" });
    }, 2500);
  }

  // ── Soccer ──────────────────────────────────────────────────────────────

  // sc_pos 핸들러는 this.sc.players에 항목이 없는 sid를 무시한다(관전자 등
  // 비시트 클라이언트 보호용). 그래서 매치 시작 이후 합류한 사람은 이 항목이
  // 없으면 자기 위치를 보내도 서버에 영원히 저장이 안 된다 — onJoin과
  // sc_sync 양쪽에서 호출해 누락을 막는다.
  ensureSoccerPlayerRegistered(sessionId){
    if (!this.sc || this.sc.players[sessionId]) return;
    const seat = Number(this.state.order?.get(sessionId) ?? -1);
    if (seat < 0) return;
    const ps = this.state.players.get(sessionId);
    this.sc.players[sessionId] = {
      x: 0, y: 0, dir: 0, vx: 0, vy: 0,
      nick: String(ps?.nick || "Player"),
      seat,
      team: seat % 2 === 0 ? "A" : "B",
      kickAt: 0, kickCharge: 0, tackle: false,
    };
  }

  initSoccer() {
    if (!this.sc) return;

    // Reset state
    this.sc.players = {};
    this.sc.ball    = null;
    this.sc.score   = { A: 0, B: 0 };
    this.sc.over    = false;
    this.sc.startedAt  = Date.now();
    this.sc.durationMs = 120_000; // 2 minutes
    this.sc.lastPosBroadcastAt = 0;

    // Build player entries from room roster (even seat = team A, odd = team B)
    try {
      for (const [sid, ps] of this.state.players.entries()) {
        const seat = Number(this.state.order?.get(sid) ?? -1);
        if (seat < 0) continue; // not seated
        this.sc.players[sid] = {
          x: 0, y: 0, dir: 0, vx: 0, vy: 0,
          nick: String(ps?.nick || "Player"),
          seat,
          team: seat % 2 === 0 ? "A" : "B",
          kickAt: 0, kickCharge: 0, tackle: false,
        };
      }
    } catch (_) {}

    // Send timer to all clients so they start their countdowns
    this.broadcast("sc_timer", {
      startTs:    this.sc.startedAt,
      durationMs: this.sc.durationMs,
    });
    // 투게스터의 tg_players와 동일한 패턴: 서버가 들고 있는 전체 인원 목록을
    // 별도 메시지로 브로드캐스트한다. bridge_init 한 번에만 의존하지 않고,
    // 이후 onJoin(늦은 합류)·sc_sync 요청 시에도 같은 메시지로 다시 보내면
    // 게임 쪽이 항상 "현재 서버가 아는 전체 인원"으로 players{}를 보정할 수 있다.
    this.broadcast("sc_roster", { players: buildHumanRoster(this) });

    // Server-side safety timeout: force finish slightly after game should end
    this.sc.timer = this.clock.setTimeout(() => {
      if (this.state.mode !== "soccer" || this.state.phase !== "playing") return;
      if (this.sc?.over) return;
      const w = (this.sc.score.A > this.sc.score.B) ? "A"
              : (this.sc.score.B > this.sc.score.A) ? "B" : "draw";
      this.finishSoccer(w);
    }, this.sc.durationMs + 5000); // 5 s buffer for network lag
  }

  finishSoccer(winner) {
    if (!this.sc || this.sc.over) return;
    if (this.state.mode !== "soccer") return;
    this.sc.over = true;

    try { clearClockTimer(this.sc.timer); } catch (_) {}

    const sA = this.sc.score.A;
    const sB = this.sc.score.B;
    const winnerNick = winner === "A" ? "A팀" : winner === "B" ? "B팀" : "무승부";

    // Find a representative winner SID for the standard result overlay
    let winnerSid = "";
    try {
      for (const [sid, p] of Object.entries(this.sc.players)) {
        if (!winnerSid) winnerSid = sid;
        if (winner !== "draw" && p.team === winner) { winnerSid = sid; break; }
      }
    } catch (_) {}

    // Notify all clients with soccer-specific end data
    this.broadcast("sc_end", { scoreA: sA, scoreB: sB, winner, winnerNick });

    // Standard result message (for room overlay / stats)
    this.broadcast("result", {
      mode:       "soccer",
      done:       true,
      winnerSid,
      winnerNick,
      reason:     "time",
    });

    // Return to lobby after a short delay
    this.clock.setTimeout(() => {
      this.state.phase = "lobby";
      this.started = false;
      for (const ps of this.state.players.values()) ps.ready = false;
      this.recomputeReady();
      try { this.setMetadata({ ...this.metadata, status: "waiting" }); } catch (_) {}

      // Reset transient soccer state
      try { this.sc.players = {}; this.sc.ball = null; this.sc.score = { A: 0, B: 0 }; this.sc.over = false; } catch (_) {}

      this.broadcast("backToRoom", { mode: "soccer" });
    }, 3500);
  }

}
