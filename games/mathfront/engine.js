// MATHFRONT authoritative match engine. Runs inside the Cloudflare worker for online rooms and
// inside the page for solo practice, so both modes follow exactly the same rules.
(function (root) {
'use strict';
const C = root.MathfrontCore || (typeof require === 'function' ? require('./core.js') : null);
const {WEAPONS, BOT_WEAPON} = C;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), finite = v => typeof v === 'number' && Number.isFinite(v), dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), q = v => Math.round(v * 100) / 100;
const MATCH_MS = 180000, RESPAWN_MS = 30000, BOT_RESPAWN_MS = 6000;

class MathfrontEngine {
  constructor(roster, stamp, seed = 1) {
    this.g = C.createGeometry(); this.stamp = stamp; this.start = stamp; this.actors = new Map();
    this.flags = {A: 'neutral', B: 'neutral', C: 'neutral'}; this.scores = {blue: 0, red: 0};
    this.events = []; this.shots = []; this.grenades = []; this.smoke = []; this.noise = []; this.quizSerial = 0;
    this.seed = seed >>> 0 || 1; this.dirty = true; this.rates = new Map(); this.lastPublish = 0; this.lastBots = 0;
    for (const p of this.g.crateProps) Object.assign(p, {version: 1, ready: this.rand() > .35, weapon: 1 + Math.floor(this.rand() * 4), timer: 0});
    for (const p of this.g.crateProps) if (!p.ready) p.timer = 5 + this.rand() * 15;
    for (const p of this.g.crateProps) { const mate = this.g.crateProps.find(a => a.x === -p.x && a.z === -p.z); if (mate && p.z < 0) Object.assign(mate, {ready: p.ready, weapon: p.weapon, timer: p.timer}); }
    const counts = {blue: 0, red: 0};
    for (const r of roster) { const team = r.team === 'red' ? 'red' : 'blue'; const a = {...r, sid: String(r.sid), team, skinIndex: counts[team]++, lifeSeq: -1, ai: !!r.ai}; this.actors.set(a.sid, a); this.spawn(a, 'base', stamp); }
  }
  rand() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }
  weapon(a) { return WEAPONS[a.weaponId] || WEAPONS[0]; }
  spawn(a, flag, t) {
    const point = this.g.chooseSpawnPoint(a.team, flag, a.skinIndex, this.flags);
    Object.assign(a, point, {vx: 0, vy: 0, vz: 0, yaw: a.team === 'blue' ? 0 : Math.PI, pitch: 0, eyeHeight: 1.68, crouch: false, act: 0, alive: true, hp: 100, weaponId: 0, ammo: WEAPONS[0].mag, reloadAt: 0,
      spawnUntil: t + 3000, lifeSeq: a.lifeSeq + 1, deathAt: 0, lastStateAt: 0, lastStateSeq: -1, lastShotSeq: -1, lastFire: -Infinity, fireCredit: 2, fireCreditAt: t, lastGrenade: -Infinity, quiz: null, impact: null, brain: null, hurtBy: '', blinded: 0});
    this.dirty = true; return point;
  }
  protected(a, t) { return t < a.spawnUntil; }
  block(a, b) { return this.g.shotWallHit(a, b.x, b.y, b.z).type === 'wall'; }
  smokeBlocks(a, b) { for (const p of this.smoke) { const dx = b.x - a.x, dz = b.z - a.z, f = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); if (Math.hypot(a.x + f * dx - p.x, a.z + f * dz - p.z) < 4.7 && a.y + (b.y - a.y) * f < p.y + 5) return true; } return false; }
  lineBlocked(a, b) { return this.block(a, b) || this.smokeBlocks(a, b); }
  touching(a, flag) { const f = this.g.FLAG_POS[flag]; return !!f && a.alive && Math.abs(a.x - f.x) <= 3 && Math.abs(a.z - f.z) <= 3 && a.y - a.eyeHeight >= -.2 && a.y - a.eyeHeight < .85; }
  emit(m, target) { this.events.push({m, target}); }
  damage(target, source, amount, t, impact) {
    if (!target.alive || this.protected(target, t) || !finite(amount) || amount <= 0) return;
    target.hp = Math.max(0, target.hp - amount); target.impact = impact; target.hurtBy = source ? source.sid : ''; target.hurtAt = t; this.dirty = true;
    this.emit({kind: 'hurt', target: target.sid, by: source ? source.sid : '', amount: Math.round(amount), hp: Math.round(target.hp), dx: impact ? q(impact.x) : 0, dz: impact ? q(impact.z) : 0, head: !!impact?.head, hx: impact?.hx, hy: impact?.hy, hz: impact?.hz});
    if (target.hp === 0) {
      target.alive = false; target.deathAt = t; target.quiz = null; target.lastRespawnResult = null;
      if (source && source.team !== target.team) this.scores[source.team]++;
      this.emit({kind: 'kill', target: target.sid, killer: source ? source.sid : '', killerNick: source?.nick || 'GRENADE', killerTeam: source?.team || target.team, victimNick: target.nick, victimTeam: target.team, weapon: impact?.weapon ?? null, head: !!impact?.head});
    }
  }
  capture(a, flag) { if (!this.touching(a, flag)) return false; if (this.flags[flag] !== a.team) { this.flags[flag] = a.team; this.scores[a.team] += 5; this.dirty = true; this.emit({kind: 'captured', flag, team: a.team, by: a.sid}); } return true; }
  quiz(a, purpose, flag, t) {
    if (a.quiz && t - a.quiz.at < 15000 && a.quiz.purpose === purpose && a.quiz.flag === flag) { this.emit({kind: 'quiz', quiz: a.quiz.public}, a.sid); return; }
    if (purpose === 'respawn' ? a.alive : (!this.touching(a, flag) || this.flags[flag] === a.team)) return;
    const x = 2 + Math.floor(this.rand() * 8), y = 2 + Math.floor(this.rand() * 8), answer = x * y, choices = new Set([answer]);
    while (choices.size < 4) choices.add(Math.max(1, answer + Math.floor(this.rand() * 11) - 5));
    const arr = [...choices]; for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    const token = 'mfq:' + (++this.quizSerial);
    a.quiz = {token, answer, purpose, flag, lifeSeq: a.lifeSeq, at: t}; a.quiz.public = {token, purpose, flag, a: x, b: y, choices: arr};
    this.emit({kind: 'quiz', quiz: a.quiz.public}, a.sid);
  }
  respawn(a, flag, requestId, t) {
    if (a.alive) return;
    const point = this.spawn(a, flag, t);
    const m = {kind: 'respawn_result', target: a.sid, accepted: true, flag: this.flags[flag] === a.team ? flag : 'base', point, lifeSeq: a.lifeSeq, spawnRemaining: 3000, requestId};
    a.lastRespawnResult = m; this.emit(m, a.sid);
  }
  state(a, m, t) {
    if (!a.alive || m.lifeSeq != null && m.lifeSeq !== a.lifeSeq || ![m.x, m.y, m.z].every(finite)) return false;
    const seq = m.seq; if (Number.isSafeInteger(seq) && seq <= a.lastStateSeq) return false;
    const elapsed = a.lastStateAt ? Math.min(1, (t - a.lastStateAt) / 1000) : .4;
    const next = {x: clamp(m.x, -C.MAP_X, C.MAP_X), z: clamp(m.z, -C.MAP_Z, C.MAP_Z), y: clamp(m.y, .3, 45), eyeHeight: clamp(Number(m.eyeHeight) || 1.68, 1.05, 1.7), crouch: !!m.crouch, act: clamp(m.act | 0, 0, 5)};
    if (dist(a, next) > 8.5 * elapsed + 2 || Math.abs(next.y - a.y) > 45 * elapsed + 3 || this.g.collides(next.x, next.z, next)) {
      this.emit({kind: 'position_sync', point: {x: a.x, y: a.y, z: a.z}, lifeSeq: a.lifeSeq, stateSeq: Number.isSafeInteger(seq) ? seq : null}, a.sid); return false;
    }
    Object.assign(a, next, {yaw: clamp(Number(m.yaw) || 0, -1e6, 1e6), pitch: clamp(Number(m.pitch) || 0, -1.45, 1.45), vx: clamp(Number(m.vx) || 0, -9, 9), vy: clamp(Number(m.vy) || 0, -50, 50), vz: clamp(Number(m.vz) || 0, -9, 9), lastStateAt: t, lastStateSeq: Number.isSafeInteger(seq) ? seq : a.lastStateSeq + 1});
    return true;
  }
  statePacket(a) { return {kind: 'state', from: a.sid, x: a.x, y: a.y, z: a.z, yaw: a.yaw, pitch: a.pitch, vx: a.vx, vy: a.vy, vz: a.vz, eyeHeight: a.eyeHeight, crouch: a.crouch, act: a.act || 0, weaponId: a.weaponId}; }
  input(sid, m, t) {
    const a = this.actors.get(sid); if (!a || a.ai || !m || typeof m.kind !== 'string') return false;
    const rate = this.rates.get(sid) || {at: t, motion: 0, action: 0}; if (t - rate.at >= 1000) { rate.at = t; rate.motion = rate.action = 0; }
    const lane = m.kind === 'state' ? 'motion' : 'action'; this.rates.set(sid, rate); if (++rate[lane] > (lane === 'motion' ? 65 : 35)) return false;
    if (m.kind !== 'state' && m.state && a.alive && this.state(a, m.state, t)) this.emit(this.statePacket(a));
    if (m.kind === 'state') { if (!this.state(a, m, t)) return false; this.emit(this.statePacket(a)); return true; }
    if (m.kind === 'quiz_request') { this.quiz(a, m.purpose === 'respawn' ? 'respawn' : 'capture', String(m.flag || ''), t); return true; }
    if (m.kind === 'quiz_answer') {
      const quiz = a.quiz; if (!quiz || m.token !== quiz.token || quiz.lifeSeq !== a.lifeSeq || t - quiz.at > 60000) return false;
      a.quiz = null; const ok = Number(m.answer) === quiz.answer;
      if (quiz.purpose === 'respawn') { this.emit({kind: 'quiz_result', purpose: 'respawn', accepted: ok}, sid); if (ok && !a.alive) this.respawn(a, String(m.flag || 'base'), m.token, t); }
      else { const accepted = ok && this.capture(a, quiz.flag); this.emit({kind: 'capture_result', target: sid, flag: quiz.flag, accepted}, sid); }
      return true;
    }
    if (m.kind === 'respawn') {
      if (a.alive) { if (a.lastRespawnResult?.requestId === m.requestId) this.emit({...a.lastRespawnResult, spawnRemaining: Math.max(0, a.spawnUntil - t)}, sid); return false; }
      if (t - a.deathAt < RESPAWN_MS) return false;
      this.respawn(a, String(m.flag || 'base'), String(m.requestId || ''), t); return true;
    }
    if (!a.alive) return false;
    if (m.kind === 'reload') { const w = this.weapon(a); if (a.ammo < w.mag && !a.reloadAt) a.reloadAt = t + w.reload * 1000; return true; }
    if (m.kind === 'fire') {
      if (!Number.isSafeInteger(m.shotSeq) || m.shotSeq <= a.lastShotSeq) return false;
      a.lastShotSeq = m.shotSeq; const w = this.weapon(a);
      // The client starts its reload one latency earlier than the server sees it.
      if (a.reloadAt && t >= a.reloadAt - 300) { a.ammo = w.mag; a.reloadAt = 0; }
      a.fireCredit = Math.min(3, (a.fireCredit || 0) + Math.max(0, t - a.fireCreditAt) / w.delay); a.fireCreditAt = t;
      if (a.fireCredit < .98 || a.ammo <= 0 || a.reloadAt || !Array.isArray(m.pellets) || m.pellets.length !== (w.pellets || 1) || ![m.x, m.y, m.z].every(finite) || Math.hypot(m.x - a.x, m.y - a.y, m.z - a.z) > 2.6 || this.block(a, m)) return false;
      if (!m.pellets.every(v => v && [v.vx, v.vy, v.vz].every(finite) && Math.abs(Math.hypot(v.vx, v.vy, v.vz) - w.speed) < 1.5)) return false;
      a.lastFire = t; a.fireCredit = Math.max(0, a.fireCredit - 1); a.ammo--; if (!a.ammo) a.reloadAt = t + w.reload * 1000;
      for (const v of m.pellets) this.shots.push({x: m.x, y: m.y, z: m.z, vx: v.vx, vy: v.vy, vz: v.vz, owner: sid, team: a.team, life: w.range / w.speed, travel: 0, w, weapon: a.weaponId});
      this.noise.push({x: a.x, z: a.z, team: a.team, t});
      this.emit({kind: 'fire', from: sid, x: m.x, y: m.y, z: m.z, ...m.pellets[0], weaponId: a.weaponId, life: Math.min(2, w.range / w.speed)});
      return true;
    }
    if (m.kind === 'grenade') {
      if (t - a.lastGrenade < 7000 || !Number.isInteger(m.type) || m.type < 0 || m.type > 2 || ![m.yaw, m.pitch].every(finite)) return false;
      this.throwGrenade(a, m.type, m.yaw, m.pitch, t); return true;
    }
    if (m.kind === 'supply') {
      const p = this.g.crateProps[m.index], ok = !!(p?.ready && p.weapon === m.weapon && p.version === m.version && dist(a, p) < 4 && !this.lineBlocked(a, {...p, y: 1.28}));
      if (ok) { a.weaponId = p.weapon; a.ammo = WEAPONS[a.weaponId].mag; a.reloadAt = 0; a.lastFire = -Infinity; a.fireCredit = 2; a.fireCreditAt = t; p.ready = false; p.timer = 24; p.version++; this.dirty = true; }
      this.emit({kind: 'supply_result', target: sid, accepted: ok, weapon: a.weaponId, index: m.index, crate: p}, sid); return ok;
    }
    return false;
  }
  throwGrenade(a, type, yaw, pitch, t) {
    a.lastGrenade = t; pitch = clamp(pitch, -1.45, 1.45); const cp = Math.cos(pitch);
    const g = {owner: a.sid, team: a.team, type, x: a.x, y: a.y - .08, z: a.z, vx: -Math.sin(yaw) * cp * 15 + (a.vx || 0) * .35, vy: Math.sin(pitch) * 15 + 5, vz: -Math.cos(yaw) * cp * 15 + (a.vz || 0) * .35, fuse: 2.25, id: 'g' + t.toString(36) + this.grenades.length};
    this.grenades.push(g); this.emit({kind: 'grenade', from: a.sid, id: g.id, type, x: g.x, y: g.y, z: g.z, vx: g.vx, vy: g.vy, vz: g.vz});
  }
  blast(p, t, rocket = false) {
    const a = this.actors.get(p.owner);
    if (p.type === 1) { this.smoke.push({...p, life: 12}); this.emit({kind: 'fx', utility: 1, x: p.x, y: p.y, z: p.z, owner: p.owner}); return; }
    if (p.type === 2) { for (const b of this.actors.values()) if (b.alive && dist(b, p) < 14 && !this.lineBlocked({...b}, p)) { if (b.ai) b.blinded = 3; } this.emit({kind: 'fx', utility: 2, x: p.x, y: p.y, z: p.z, owner: p.owner}); return; }
    this.emit({kind: 'fx', x: p.x, y: p.y, z: p.z, owner: p.owner, rocket});
    for (const b of this.actors.values()) {
      if (!b.alive || (b.team === p.team && b.sid !== p.owner)) continue;
      const d = Math.hypot(b.x - p.x, b.y - .55 - p.y, b.z - p.z), base = rocket ? (d >= 7 ? 0 : d <= 1.5 ? 110 : 110 * (7 - d) / 5.5) : (d >= 12 ? 0 : d <= 3 ? 120 : Math.round(120 * ((12 - d) / 9) ** 1.15));
      if (!base) continue;
      let visible = 0; for (const h of [-1.2, -.55, .12]) if (!this.block({...p, y: p.y + .16}, {x: b.x, y: b.y + h, z: b.z})) visible++;
      this.damage(b, a, Math.round(base * visible / 3 * (b.sid === p.owner ? .65 : 1)), t, {x: b.x - p.x, z: b.z - p.z, power: Math.max(3, 9 - d), blast: true, weapon: rocket ? 4 : 'grenade'});
    }
    this.dirty = true;
  }
  stepShots(dt, t) {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const p = this.shots[i], x = p.x + p.vx * dt, y = p.y + p.vy * dt, z = p.z + p.vz * dt;
      let hit = this.g.shotWallHit(p, x, y, z), best = hit.t;
      for (const b of this.actors.values()) {
        if (!b.alive || b.team === p.team || b.sid === p.owner) continue;
        const base = b.y - b.eyeHeight;
        const head = C.segmentAabb(p.x, p.y, p.z, x, y, z, b.x - .2, base + (b.crouch ? .92 : 1.45), b.z - .2, b.x + .2, base + (b.crouch ? 1.33 : 1.88), b.z + .2);
        if (head != null && head < best) { best = head; hit = {type: 'actor', b, head: true, t: head}; }
        const bodyT = C.segmentAabb(p.x, p.y, p.z, x, y, z, b.x - .3, base + .05, b.z - .26, b.x + .3, base + (b.crouch ? .95 : 1.46), b.z + .26);
        if (bodyT != null && bodyT < best) { best = bodyT; hit = {type: 'actor', b, head: false, t: bodyT}; }
      }
      if (hit.type === 'none' && y < this.g.terrainHeight(x, z, y + .001)) hit = {type: 'ground', t: 1};
      if (hit.type !== 'none') {
        const f = hit.t ?? 1, at = {...p, x: p.x + (x - p.x) * f, y: p.y + (y - p.y) * f, z: p.z + (z - p.z) * f};
        if (p.w.rocket) this.blast(at, t, true);
        else if (hit.b) {
          const travel = p.travel + Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z), fall = p.w.falloffStart && travel > p.w.falloffStart ? Math.max(0, 1 - (travel - p.w.falloffStart) / (p.w.range - p.w.falloffStart)) : 1;
          this.damage(hit.b, this.actors.get(p.owner), p.w.damage * fall * (hit.head ? p.w.head : 1), t, {x: p.vx, z: p.vz, power: p.weapon === 3 ? 5 : 3.6, weapon: p.weapon, head: hit.head, hx: q(at.x), hy: q(at.y), hz: q(at.z)});
        }
        this.shots.splice(i, 1); continue;
      }
      p.travel += Math.hypot(x - p.x, y - p.y, z - p.z); Object.assign(p, {x, y, z, life: p.life - dt});
      if (p.life <= 0 || Math.abs(x) > 60 || Math.abs(z) > 60 || y > 50 || y < -.5) { if (p.w.rocket && Math.abs(x) <= 60 && Math.abs(z) <= 60) this.blast(p, t, true); this.shots.splice(i, 1); }
    }
  }
  stepGrenades(dt, t) {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const p = this.grenades[i]; p.fuse -= dt;
      const n = Math.max(1, Math.ceil(Math.hypot(p.vx, p.vy, p.vz) * dt / .12)), s = dt / n;
      for (let j = 0; j < n; j++) {
        p.vy -= 14 * s;
        for (const axis of ['x', 'y', 'z']) {
          const v = 'v' + axis, old = p[axis]; p[axis] += p[v] * s;
          const hit = this.g.collides(p.x, p.z, {y: p.y + .13 + 1.68 - .05, eyeHeight: 1.68, crouch: false}) && this.g.colliders.some(b => !b.boundary && Math.abs(p.x - b.x) < b.sx / 2 + .13 && Math.abs(p.y - b.y) < b.sy / 2 + .13 && Math.abs(p.z - b.z) < b.sz / 2 + .13);
          const floor = this.g.supportFloor(p.x, p.z, p.y + .15, .1);
          if (axis === 'y' && p.y < floor + .13) { p.y = floor + .13; p.vy = Math.abs(p.vy) * .42; p.vx *= .74; p.vz *= .74; }
          else if (hit || Math.abs(p.x) > 43.4 || Math.abs(p.z) > 57.4) { p[axis] = old; p[v] *= -.46; }
        }
      }
      if (p.fuse <= 0) { this.blast(p, t); this.grenades.splice(i, 1); }
    }
  }
  stepBots(dt, t) {
    const ctx = this._botCtx || (this._botCtx = {
      rand: () => this.rand(), actors: this.actors, flags: null, noise: this.noise, healthPacks: this.g.healthPacks, now: 0,
      lineBlocked: (a, b) => this.lineBlocked(a, b), weaponOf: () => WEAPONS[0],
      fire: (id, b, dir, from) => { const sp = BOT_WEAPON.speed; this.shots.push({x: from.x, y: from.y, z: from.z, vx: dir.x * sp, vy: dir.y * sp, vz: dir.z * sp, owner: id, team: b.team, life: BOT_WEAPON.range / sp, travel: 0, w: BOT_WEAPON, weapon: 0, bot: true}); this.noise.push({x: b.x, z: b.z, team: b.team, t: this._botCtx.now}); this.emit({kind: 'fire', from: id, x: from.x, y: from.y, z: from.z, vx: dir.x * sp, vy: dir.y * sp, vz: dir.z * sp, weaponId: 0, life: BOT_WEAPON.range / sp}); },
      throwGrenade: (id, b, type, yaw, pitch) => { if (this._botCtx.now - b.lastGrenade > 9000) this.throwGrenade(b, type, yaw, pitch, this._botCtx.now); }
    });
    ctx.now = t; ctx.flags = this.flags;
    for (const [id, b] of this.actors) {
      if (!b.ai) continue;
      if (!b.alive) { if (t - b.deathAt >= BOT_RESPAWN_MS) { const owned = Object.keys(this.flags).filter(f => this.flags[f] === b.team); this.spawn(b, owned[Math.floor(this.rand() * owned.length)] || 'base', t); } continue; }
      let ai = b.brain;
      if (!ai) { ai = b.brain = C.createBrain(b.skinIndex, () => this.rand()); ai.skill *= this.botSkill || 1; }
      C.stepBot(this.g, id, b, ai, ctx, dt);
      const flag = Object.keys(this.g.FLAG_POS).find(f => this.touching(b, f)) || null;
      if (flag && flag !== b.lastContact) this.capture(b, flag);
      b.lastContact = flag;
    }
  }
  step(t) {
    const dt = clamp((t - this.stamp) / 1000, 0, .15); if (dt <= 0) return; this.stamp = t;
    if (this.noise.length) this.noise = this.noise.filter(n => t - n.t < 2000);
    this.stepBots(dt, t); this.stepShots(dt, t); this.stepGrenades(dt, t);
    this.smoke = this.smoke.filter(p => (p.life -= dt) > 0);
    for (const a of this.actors.values()) {
      if (a.reloadAt && t >= a.reloadAt) { a.ammo = this.weapon(a).mag; a.reloadAt = 0; }
      if (a.alive && a.hp < 100 && Object.keys(this.flags).some(f => this.flags[f] === a.team && dist(a, this.g.FLAG_POS[f]) < 2.8 && Math.abs(a.y - a.eyeHeight) < 1)) a.hp = Math.min(100, a.hp + 5 * dt);
    }
    for (const p of this.g.healthPacks) { p.timer = Math.max(0, p.timer - dt); if (p.timer) continue; for (const a of this.actors.values()) if (a.alive && a.hp < 100 && dist(a, p) < 1.35) { a.hp = Math.min(100, a.hp + p.amount); p.timer = 16; this.dirty = true; this.emit({kind: 'heal', target: a.sid}); break; } }
    for (const p of this.g.crateProps) if (!p.ready && (p.timer -= dt) <= 0) { p.timer = 0; p.ready = true; p.weapon = 1 + Math.floor(this.rand() * 4); p.version++; this.dirty = true; }
    if (t - this.lastBots >= 100) { this.lastBots = t; const list = []; for (const [id, a] of this.actors) if (a.ai && a.alive) list.push([id, q(a.x), q(a.y), q(a.z), q(a.yaw), q(a.pitch || 0), a.crouch ? 1 : 0, q(a.tvx || 0), q(a.tvz || 0), a.act || 0]); if (list.length) this.emit({kind: 'bots', p: list}); }
  }
  resetTransport(sid) { const a = this.actors.get(sid); if (!a) return; this.rates.delete(sid); a.lastStateAt = 0; a.lastStateSeq = -1; a.lastShotSeq = -1; a.vx = a.vy = a.vz = 0; }
  offline(sid, on) { const a = this.actors.get(sid); if (a && a.ai !== on) { a.ai = on; this.resetTransport(sid); a.brain = null; this.dirty = true; } }
  snapshot(t, kind = 'world') {
    const actors = {};
    for (const [id, a] of this.actors) actors[id] = {lifeSeq: a.lifeSeq, spawnRemaining: Math.max(0, a.spawnUntil - t), x: q(a.x), y: q(a.y), z: q(a.z), vx: q(a.vx || 0), vz: q(a.vz || 0), eyeHeight: q(a.eyeHeight), yaw: q(a.yaw), pitch: q(a.pitch || 0), hp: q(a.hp), alive: a.alive, team: a.team, nick: a.nick, skinIndex: a.skinIndex, crouch: a.crouch, weaponId: a.weaponId, ammo: a.ammo, reloading: !!a.reloadAt, ai: a.ai, impact: a.alive ? null : a.impact, deathRemaining: a.alive ? 0 : Math.max(0, (a.ai ? BOT_RESPAWN_MS : RESPAWN_MS) - (t - a.deathAt))};
    return {kind, actors, flags: {...this.flags}, scores: {...this.scores}, crates: this.g.crateProps.map(p => ({x: p.x, z: p.z, ready: p.ready, weapon: p.weapon, version: p.version, timer: q(p.timer)})), heals: this.g.healthPacks.map(p => q(p.timer)), smoke: this.smoke.map(s => ({x: q(s.x), y: q(s.y), z: q(s.z), life: q(s.life)})), destroyed: [], remainingMs: Math.max(0, this.start + MATCH_MS - t)};
  }
}
const api = {MathfrontEngine, MATCH_MS, RESPAWN_MS};
root.MathfrontEngineLib = api;
if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
