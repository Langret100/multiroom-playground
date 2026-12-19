// MATHFRONT client: input, CS-style movement and gunplay, HUD, audio and the room bridge.
// Solo practice runs the authoritative engine in this page; online rooms run it in the worker.
// Both paths exchange the same messages, so the rules are identical.
(function () {
'use strict';
const C = window.MathfrontCore, W = C.WEAPONS, Lib = window.MathfrontEngineLib;
const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const embedded = window.parent !== window;
const networkExpected = query.get('embed') === '1' && query.get('practice') !== '1';
const autoPractice = query.get('practice') === '1';
const perfOn = query.get('perf') === '1';
const canvas = $('c'), tagsEl = $('tags');
const overlay = $('overlay'), goBtn = $('go'), errorEl = $('error');
const TAU = Math.PI * 2, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const now = () => performance.now();
let disposed = false;

function fail(msg) {
  errorEl.textContent = msg; goBtn.disabled = true; goBtn.textContent = '실행할 수 없음'; overlay.classList.remove('hidden'); $('loading').classList.add('hidden'); $('oSet').classList.add('hidden');
  if (networkExpected && embedded) parent.postMessage({type: 'mf_boot_error', gameId: 'mathfront', message: String(msg)}, '*');
}
let R;
try { R = window.MathfrontRender.createRenderer(canvas); } catch (e) { fail('이 브라우저에서 WebGL을 사용할 수 없어 실행할 수 없습니다.'); return; }
const G = C.createGeometry();
R.buildWorld(G);

// ------------------------------------------------------------------ settings
const settings = {sens: 1.2, vol: .8, xcol: '#ffffff', v: 2};
try { const saved = JSON.parse(localStorage.getItem('mathfront.settings') || '{}'); if (saved.v !== 2) delete saved.xcol; Object.assign(settings, saved, {v: 2}); } catch (e) { /* storage blocked */ }
function saveSettings() { try { localStorage.setItem('mathfront.settings', JSON.stringify(settings)); } catch (e) { /* ignore */ } }
function applySettings() {
  $('sens').value = settings.sens; $('sensV').textContent = Number(settings.sens).toFixed(2);
  $('vol').value = settings.vol; $('volV').textContent = Math.round(settings.vol * 100) + '%';
  $('xcol').value = settings.xcol; document.documentElement.style.setProperty('--xc', settings.xcol);
  if (audio.master) audio.master.gain.value = settings.vol;
}
$('sens').oninput = e => { settings.sens = +e.target.value; applySettings(); saveSettings(); };
$('vol').oninput = e => { settings.vol = +e.target.value; applySettings(); saveSettings(); };
$('xcol').onchange = e => { settings.xcol = e.target.value; applySettings(); saveSettings(); };

// ------------------------------------------------------------------ audio
const audio = {ctx: null, master: null, buf: {}};
const SOUND_FILES = {rifle: 'rifle.wav', reload: 'reload.wav', hit: 'hit-confirm.wav', hurt: 'hurt.wav', boom: 'explosion.ogg', boomFar: 'explosion-low.ogg', bounce: 'bounce.ogg', pin: 'pin.ogg'};
function initAudio() {
  if (audio.ctx) { if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {}); return; }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext; audio.ctx = new Ctx();
    audio.master = audio.ctx.createGain(); audio.master.gain.value = settings.vol; audio.master.connect(audio.ctx.destination);
    makeSteps();
    for (const [k, f] of Object.entries(SOUND_FILES)) fetch('assets/audio/' + f).then(r => r.ok ? r.arrayBuffer() : Promise.reject(f)).then(b => audio.ctx.decodeAudioData(b)).then(b => { audio.buf[k] = b; }).catch(() => {});
  } catch (e) { audio.ctx = null; }
}
// Movement sounds are made here: a low thump plus filtered noise. Each comes in four takes so steps never repeat exactly.
function makeSteps() {
  const sr = audio.ctx.sampleRate, hit = (t, at, rate) => t < at ? 0 : Math.exp((at - t) * rate);
  const take = (len, dull, f) => Array.from({length: 4}, () => {
    const b = audio.ctx.createBuffer(1, Math.floor(sr * len), sr), d = b.getChannelData(0), v = .9 + Math.random() * .2; let low = 0, top = 0;
    for (let i = 0; i < d.length; i++) { const t = i / sr; low += (Math.random() * 2 - 1 - low) * dull; d[i] = f(t, low / Math.sqrt(dull), v); top = Math.max(top, Math.abs(d[i])); }
    for (let i = 0; i < d.length; i++) d[i] *= .8 / top * Math.min(1, (d.length - i) / (sr * .01)); return b;
  });
  const thump = (t, hz, rate) => Math.sin(6.283 * (hz * t + hz * .02 * (1 - Math.exp(-t * 40)))) * Math.exp(-t * rate);
  audio.buf.step = take(.17, .16, (t, n, v) => thump(t, 78 * v, 34) + n * (hit(t, 0, 60) * .55 + hit(t, .05 * v, 48) * .34)); // heel, then toe
  audio.buf.wall = take(.2, .34, (t, n, v) => thump(t, 120 * v, 42) * .8 + n * (hit(t, 0, 70) * .7 + hit(t, .035, 22) * .28)); // sole slapping and scraping brick
  audio.buf.grab = take(.22, .42, (t, n, v) => thump(t, 170 * v, 60) * .55 + n * (hit(t, 0, 95) * .9 + hit(t, .06 * v, 20) * .2)); // palm on the wall, sleeve after it
  audio.buf.slide = take(.75, .2, (t, n) => n * Math.min(1, t * 30) * Math.exp(-t * 3.4) * (.75 + .25 * Math.sin(t * 160)));
}
// The reload recording in three pieces: magazine out, magazine in, bolt. [start, length, volume]
const RELOAD_CUT = {out: [.12, .26, 1.5], in: [1.01, .17, .75], bolt: [1.18, .36, .6]};
// What is heard when, as a share of the reload time; matches the hand motion in render.js.
const reloadCues = w => w.key === 'shotgun' || w.key === 'sniper' ? Array.from({length: w.key === 'shotgun' ? 4 : 3}, (_, i, n = w.key === 'shotgun' ? 4 : 3) => [.14 + .66 * (i + .5) / n, 'in']).concat([[.88, 'bolt']]) : w.rocket ? [[.67, 'in'], [.86, 'bolt']] : [[.17, 'out'], [.67, 'in'], [.86, 'bolt']];
function reloadSound(t) {
  if (!me.reloadUntil || !me.alive) return; const p = reloadPart(t);
  for (const cues = reloadCues(W[me.weaponId]); me.cue < cues.length && p >= cues[me.cue][0]; me.cue++) { const k = cues[me.cue][1]; play('reload', {vol: RELOAD_CUT[k][2], cut: RELOAD_CUT[k], rate: [1, 1.12, .9, .85, .75][me.weaponId] || 1}); if (k === 'in') me.kick = Math.max(me.kick, .25); }
}
function play(name, o = {}) {
  const A = audio; if (!A.ctx || A.ctx.state !== 'running') return;
  let buf = A.buf[name]; if (Array.isArray(buf)) buf = buf[Math.random() * buf.length | 0]; if (!buf) return;
  let vol = o.vol ?? 1, pan = 0;
  if (o.x != null) {
    const dx = o.x - me.x, dz = o.z - me.z, d = Math.hypot(dx, dz);
    const range = o.range || 60; if (d > range) return;
    vol *= Math.pow(1 - d / range, 1.6);
    const rel = wrap(Math.atan2(-dx, -dz) - me.yaw); pan = -Math.sin(rel) * .75 * Math.min(1, d / 3);
  }
  if (vol < .01) return;
  const src = A.ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = (o.rate || 1) * (1 + (Math.random() - .5) * (o.jitter ?? .06));
  const g = A.ctx.createGain(); g.gain.value = vol;
  src.connect(g);
  if (pan && A.ctx.createStereoPanner) { const p = A.ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(A.master); } else g.connect(A.master);
  if (o.cut) src.start(0, o.cut[0], o.cut[1]); else src.start();
}
const SHOT_RATE = [1, 1.28, .72, .62, .5];

// ------------------------------------------------------------------ state
const st = {mode: '', mySid: 'me', team: 'blue', matchId: '', startId: '', engine: null, clock: 0, endsAt: 0, over: false, live: false, paused: true,
  flags: {A: 'neutral', B: 'neutral', C: 'neutral'}, scores: {blue: 0, red: 0}, crates: [], heals: [], stateSeq: 0, shotSeq: 0, lastStateAt: 0, lastStateSnap: '', kd: new Map(), spotted: new Map()};
const actors = new Map();
const me = {x: 0, y: 1.68, z: 49, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, eyeHeight: 1.68, crouch: false, onGround: true, alive: false, hp: 100, lifeSeq: -1, weaponId: 0, ammo: 30,
  reloadUntil: 0, reloadStart: 0, cue: 0, nextFire: 0, spray: 0, lastShot: -1e9, lastShotAt: -1e9, shake: 0, punchP: 0, punchY: 0, kick: 0, ads: false, adsT: 0, zoom: 0, fov: 1.26, equipT: 1, nadeType: 0, nadeReady: 0, throwT: 0, protectUntil: 0,
  deathAt: 0, respawnAt: 0, killer: '', spawnSel: 'base', respawnReq: 0, landT: 0, bob: 0, stepDist: 0, swayX: 0, swayY: 0, flash: 0, muzzle: 0, hurtT: 0, deathCam: 0, quizCooldown: 0, lastZone: null,
  sprint: false, sprintT: 0, sprintLock: 0, slideT: 0, slideReady: 0, crouchWas: false, par: null, parT: 0, wall: null, wallOff: null, wallReady: 0, roll: 0, rollT: 0, jumpWas: false, streak: 0, streakAt: 0};
const keys = Object.create(null);
let quiz = null, captureWait = null;
const NADES = ['세열', '연막', '섬광'];
const SPEED_MUL = [1, 1.04, .96, .84, .8];

function makeActor(sid, nick, team) {
  return {sid, nick, team, alive: true, hp: 100, x: 0, y: 1.68, z: 0, yaw: 0, pitch: 0, crouch: false, eyeHeight: 1.68, vx: 0, vz: 0, weaponId: 0, buf: [], ch: null,
    lastFire: -1e9, hitT: 0, lifeSeq: 0, protect: 0, stepAcc: 0, muzzle: 0, flash: 0, ai: false, recvAt: 0};
}

// ------------------------------------------------------------------ messaging
function send(m) {
  if (st.mode === 'solo') st.engine.input(st.mySid, m, st.clock);
  else if (st.mode === 'online') parent.postMessage({type: 'mf_msg', gameId: 'mathfront', msg: {...m, matchId: st.matchId}}, '*');
}
function stateMsg() {
  return {kind: 'state', seq: ++st.stateSeq, lifeSeq: me.lifeSeq, x: me.x, y: me.y, z: me.z, vx: me.vx, vy: me.vy, vz: me.vz, eyeHeight: me.eyeHeight, yaw: me.yaw, pitch: me.pitch, crouch: me.crouch, weapon: me.weaponId, act: actCode()};
}
// What the body is doing, for other players: 1 slide, 2 climb, 3/4 wall run (right/left), 5 landing roll, 6 scaling a high wall.
function actCode() { return me.par ? (me.par.tall && me.par.t < me.par.up ? 6 : 2) : me.wall ? (me.wall.side > 0 ? 3 : 4) : me.slideT > 0 && me.onGround ? 1 : me.rollT > 0 ? 5 : 0; }
function sendState(t, force) {
  if (!me.alive || !st.live) return;
  const sig = me.x.toFixed(2) + me.y.toFixed(2) + me.z.toFixed(2) + me.yaw.toFixed(2) + me.pitch.toFixed(2) + me.crouch + actCode();
  const interval = sig !== st.lastStateSnap ? 33 : 250;
  if (!force && t - st.lastStateAt < interval) return;
  st.lastStateAt = t; st.lastStateSnap = sig; send(stateMsg());
}

function handle(m) {
  if (!m || typeof m.kind !== 'string') return;
  if (st.mode === 'online' && st.matchId && m.matchId && m.matchId !== st.matchId) return;
  const t = now();
  switch (m.kind) {
    case 'world': return onWorld(m, t);
    case 'state': { if (m.from === st.mySid) return; const a = actors.get(m.from); if (!a) return; pushSample(a, t, m); a.recvAt = t; return; }
    case 'bots': { if (st.mode === 'solo') return; for (const p of m.p || []) { const a = actors.get(p[0]); if (!a) continue; pushSample(a, t, {x: p[1], y: p[2], z: p[3], yaw: p[4], pitch: p[5], crouch: !!p[6], vx: p[7], vz: p[8], act: p[9]}); a.recvAt = t; } return; }
    case 'fire': {
      if (m.from === st.mySid) return; const a = actors.get(m.from); if (!a) return;
      a.lastFire = t; a.muzzle = .06; a.weaponId = m.weaponId ?? a.weaponId;
      const sp = Math.hypot(m.vx, m.vy, m.vz) || 1, dx = m.vx / sp, dy = m.vy / sp, dz = m.vz / sp;
      const ox = m.x - dz * .2 + dx * .6, oy = m.y - .3 + dy * .6, oz = m.z + dx * .2 + dz * .6;
      if (m.weaponId === 4) rockets.push({x: ox, y: oy, z: oz, vx: m.vx, vy: m.vy, vz: m.vz, life: m.life || 2.2, owner: m.from});
      else addTracer(ox, oy, oz, dx, dy, dz, sp);
      play('rifle', {x: m.x, z: m.z, rate: SHOT_RATE[m.weaponId] || 1, vol: .55, range: 90});
      if (a.team !== me.team) st.spotted.set(a.sid, t + 1800);
      return;
    }
    case 'hurt': return onHurt(m, t);
    case 'kill': return onKill(m, t);
    case 'quiz': { if (m.quiz) showQuiz(m.quiz); return; }
    case 'quiz_result': { if (!m.accepted) { toast('오답 · 부활 대기는 계속됩니다'); hideQuiz(); } return; }
    case 'capture_result': { captureWait = null; if (m.accepted) popup('+5', m.flag + ' 거점 점령'); else toast('점령 실패 · 거점 안에서 정답을 골라야 합니다', '#ff8a7a'); return; }
    case 'captured': { st.flags[m.flag] = m.team; toast(m.flag + ' 거점 ' + (m.team === me.team ? '아군' : '적군') + ' 점령', m.team === me.team ? '#8fd0ff' : '#ff8a7a'); play('pin', {rate: m.team === me.team ? 1.4 : .8, vol: .7}); updateTop(); return; }
    case 'respawn_result': { if (m.target === st.mySid && m.accepted && m.lifeSeq > me.lifeSeq) respawnLocal(m.point, m.lifeSeq, m.spawnRemaining); return; }
    case 'position_sync': { if (m.lifeSeq === me.lifeSeq && m.point && (m.stateSeq == null || m.stateSeq === st.stateSeq)) { me.x = m.point.x; me.y = m.point.y; me.z = m.point.z; me.vx = me.vy = me.vz = 0; me.par = me.wall = null; } return; }
    case 'ammo_sync': { if (m.weaponId === me.weaponId && m.shotSeq === st.shotSeq) { me.ammo = m.ammo; if (!me.ammo && !me.reloadUntil) startReload(true); } return; }
    case 'supply_result': {
      if (m.crate && st.crates[m.index]) Object.assign(st.crates[m.index], m.crate);
      if (m.target === st.mySid) { if (m.accepted && me.alive) { equip(m.weapon); toast(W[m.weapon].name + ' 획득'); } else toast('다른 플레이어가 먼저 가져갔습니다'); }
      return;
    }
    case 'heal': { if (m.target === st.mySid) { play('pin', {rate: 1.8, vol: .5}); popup('+35', '체력 회복'); } return; }
    case 'grenade': { nades.push({x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz, type: m.type, owner: m.from, t: 0, id: m.id}); if (m.from !== st.mySid) play('pin', {x: m.x, z: m.z, vol: .6, range: 30}); return; }
    case 'fx': return onFx(m);
    case 'peer_left': { const a = actors.get(m.sid); if (a) toast(a.nick + ' 연결 끊김 · AI가 대신합니다'); return; }
    case 'peer_return': { const a = actors.get(m.sid); if (a) toast(a.nick + ' 복귀'); return; }
  }
}
function pushSample(a, t, m) {
  a.buf.push({t, x: m.x, y: m.y, z: m.z, yaw: m.yaw ?? a.yaw, pitch: m.pitch ?? 0, crouch: !!m.crouch, vx: m.vx || 0, vz: m.vz || 0, act: m.act | 0, eyeHeight: m.eyeHeight || (m.crouch ? 1.1 : 1.68)});
  if (a.buf.length > 12) a.buf.shift();
}
function onWorld(m, t) {
  if (Number.isFinite(m.remainingMs) && st.mode === 'online') st.endsAt = t + m.remainingMs;
  if (m.flags) st.flags = m.flags; if (m.scores) st.scores = m.scores;
  if (Array.isArray(m.crates)) st.crates = m.crates.map((c, i) => Object.assign(st.crates[i] || {}, c));
  if (Array.isArray(m.heals)) st.heals = m.heals;
  for (const [id, s] of Object.entries(m.actors || {})) {
    if (id === st.mySid) {
      if (s.lifeSeq < me.lifeSeq) continue;
      if (s.alive && (!me.alive || s.lifeSeq > me.lifeSeq)) respawnLocal({x: s.x, y: s.y, z: s.z}, s.lifeSeq, s.spawnRemaining, s.yaw);
      if (m.sync) { for (const k in keys) keys[k] = false; triggerHeld = adsHeld = false; touch.mx = touch.my = 0; touch.fire = false; captureWait = null; hideQuiz(); me.vx = me.vy = me.vz = 0; st.lastStateAt = 0; st.lastStateSnap = ''; }
      if (m.sync && s.alive) { me.x = s.x; me.y = s.y; me.z = s.z; me.vx = me.vy = me.vz = 0; if (s.weaponId !== me.weaponId) equip(s.weaponId); if (Number.isFinite(s.ammo)) me.ammo = s.ammo; hideQuiz(); }
      if (s.alive && s.weaponId !== me.weaponId) equip(s.weaponId);
      if (s.alive && !me.reloadUntil && t - me.lastShot > 600 && Number.isFinite(s.ammo) && s.ammo !== me.ammo && !s.reloading) me.ammo = s.ammo;
      if (me.alive) { if (s.hp < me.hp - .5) me.hurtT = Math.max(me.hurtT, .3); me.hp = s.hp; }
      me.protectUntil = t + (s.spawnRemaining || 0);
      if (!s.alive && me.alive) die('', t);
      if (!s.alive) me.respawnAt = t + (s.deathRemaining || 0);
      continue;
    }
    let a = actors.get(id);
    if (!a) { a = makeActor(id, s.nick, s.team); actors.set(id, a); }
    a.nick = s.nick || a.nick; a.team = s.team; a.hp = s.hp; a.weaponId = s.weaponId; a.ai = !!s.ai; a.protect = s.spawnRemaining > 0 ? t + s.spawnRemaining : 0;
    if (s.lifeSeq > a.lifeSeq) { a.lifeSeq = s.lifeSeq; a.buf.length = 0; a.x = s.x; a.y = s.y; a.z = s.z; a.yaw = s.yaw; }
    if (a.alive && !s.alive) a.alive = false; else if (!a.alive && s.alive) { a.alive = true; a.buf.length = 0; a.x = s.x; a.y = s.y; a.z = s.z; }
    if (st.mode === 'online' && s.alive && t - a.recvAt > 500) { pushSample(a, t, s); }
  }
  updateTop();
}
function onHurt(m, t) {
  const target = m.target === st.mySid ? null : actors.get(m.target);
  if (m.hx != null) { const n = target ? 7 : 0; for (let i = 0; i < n; i++) particles.push({x: m.hx, y: m.hy, z: m.hz, vx: (Math.random() - .5) * 2 + (m.dx || 0) * .004, vy: Math.random() * 1.6, vz: (Math.random() - .5) * 2 + (m.dz || 0) * .004, t: 0, life: .35 + Math.random() * .2, size: .06 + Math.random() * .05, c: [.45, .04, .03, .85], g: 6}); }
  if (target) { target.hitT = .12; }
  if (m.by === st.mySid && m.target !== st.mySid) { hitMarker(m.head, m.hp <= 0); play('hit', {vol: m.head ? .9 : .6, rate: m.head ? 1.25 : 1}); }
  if (m.target === st.mySid) {
    me.hp = m.hp; me.hurtT = .45; play('hurt', {vol: .7});
    const dirYaw = Math.atan2(m.dx || 0, m.dz || 0); // direction the shot travelled
    damageIndicator(dirYaw);
    me.punchP += .02; me.kick += .02;
  }
}
function onKill(m, t) {
  const kd = id => { if (!st.kd.has(id)) st.kd.set(id, {k: 0, d: 0}); return st.kd.get(id); };
  if (m.killer && m.killerTeam !== m.victimTeam) kd(m.killer).k++;
  kd(m.target).d++;
  addFeed(m);
  const a = actors.get(m.target); if (a) { a.alive = false; a.hp = 0; }
  if (m.target === st.mySid) {
    me.streak = 0; die(m.killerNick || '', t);
    const killer = actors.get(m.killer), wname = m.weapon === 'grenade' ? '수류탄' : m.weapon != null && W[m.weapon] ? W[m.weapon].name : '';
    $('deathInfo').textContent = killer && m.killer !== st.mySid ? [wname, m.head ? '헤드샷' : '', killer.alive ? '상대 체력 ' + Math.max(0, Math.ceil(killer.hp)) + ' 남음' : ''].filter(Boolean).join(' · ') : (m.killer === st.mySid ? '자폭' : '');
  }
  if (m.killer === st.mySid && m.target !== st.mySid) {
    me.streak = t - me.streakAt < 4500 ? me.streak + 1 : 1; me.streakAt = t;
    const multi = ['', '', '더블 킬', '트리플 킬', '쿼드라 킬', '에이스'][Math.min(5, me.streak)];
    popup('+1', (m.head ? '헤드샷 · ' : '') + (actors.get(m.target)?.nick || '적') + ' 처치', m.head ? 'head' : '');
    if (multi) toast(multi, '#ffd25a');
    play('hit', {vol: 1, rate: m.head ? .62 : .75, jitter: 0}); me.fov *= .985;
  }
}
function onFx(m) {
  for (let i = nades.length - 1; i >= 0; i--) if (nades[i].owner === m.owner && Math.hypot(nades[i].x - m.x, nades[i].z - m.z) < 4) { nades.splice(i, 1); break; }
  if (m.rocket) for (let i = rockets.length - 1; i >= 0; i--) if (rockets[i].owner === m.owner) { rockets.splice(i, 1); break; }
  if (m.utility === 1) { smokes.push({x: m.x, y: Math.max(.2, m.y), z: m.z, t: 0, life: 12}); play('bounce', {x: m.x, z: m.z, rate: .6, vol: .8}); return; }
  if (m.utility === 2) {
    play('boom', {x: m.x, z: m.z, rate: 2.2, vol: .5, range: 40});
    for (let i = 0; i < 2; i++) particles.push({x: m.x, y: m.y + .3, z: m.z, vx: 0, vy: 0, vz: 0, t: 0, life: .25, size: 2.6 - i, c: [1, 1, .95, 0], g: 0});
    if (me.alive) {
      const dx = m.x - me.x, dy = m.y - me.y, dz = m.z - me.z, d = Math.hypot(dx, dy, dz);
      if (d < 16 && G.shotWallHit({x: me.x, y: me.y, z: me.z}, m.x, m.y + .2, m.z).type !== 'wall') {
        const f = R.cam.fwd, facing = (f[0] * dx + f[1] * dy + f[2] * dz) / (d || 1);
        me.flash = Math.max(me.flash, (facing > .2 ? 3.2 : 1.1) * (1 - d / 18));
      }
    }
    return;
  }
  const d = Math.hypot(m.x - me.x, m.z - me.z);
  play(d > 35 ? 'boomFar' : 'boom', {x: m.x, z: m.z, vol: 1, range: 120});
  for (let i = 0; i < 3; i++) particles.push({x: m.x, y: m.y + .5, z: m.z, vx: 0, vy: 0, vz: 0, t: 0, life: .35 + i * .1, size: 2.2 + i * 1.2, c: [1, .62 - i * .12, .25, 0], g: 0});
  for (let i = 0; i < 10; i++) { const a = Math.random() * TAU; particles.push({x: m.x, y: m.y + .4, z: m.z, vx: Math.cos(a) * 1.5, vy: .8 + Math.random() * 1.5, vz: Math.sin(a) * 1.5, t: 0, life: 1.6 + Math.random(), size: .9 + Math.random() * .7, c: [.18, .16, .14, .55], g: -.3, grow: 1.2}); }
  for (let i = 0; i < 14; i++) { const a = Math.random() * TAU, s = 5 + Math.random() * 7; particles.push({x: m.x, y: m.y + .3, z: m.z, vx: Math.cos(a) * s, vy: 3 + Math.random() * 5, vz: Math.sin(a) * s, t: 0, life: .5 + Math.random() * .4, size: .05, c: [1, .7, .3, 0], g: 14}); }
  if (d < 14) me.shake = Math.max(me.shake || 0, (1 - d / 14) * .6);
}

// ------------------------------------------------------------------ life cycle
function respawnLocal(p, lifeSeq, spawnRemaining = 3000, yaw) {
  Object.assign(me, {x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, alive: true, hp: 100, lifeSeq, eyeHeight: 1.68, crouch: false, onGround: true, punchP: 0, punchY: 0, deathCam: 0, flash: 0, ads: false, respawnReq: 0, sprint: false, sprintT: 0, slideT: 0, par: null, parT: 0, wall: null, wallOff: null, roll: 0, rollT: 0});
  me.yaw = yaw ?? p.yaw ?? (me.team === 'blue' ? 0 : Math.PI); me.pitch = 0;
  me.protectUntil = now() + spawnRemaining;
  equip(0); hideQuiz(); $('death').classList.add('hidden');
  st.lastStateAt = 0; sendState(now(), true);
}
function die(killer, t) {
  if (!me.alive) return;
  me.alive = false; me.hp = 0; me.deathAt = t; me.respawnAt = t + Lib.RESPAWN_MS; me.killer = killer; me.ads = false; me.reloadUntil = 0;
  hideQuiz(); captureWait = null;
  $('deathBy').textContent = killer ? killer + ' 에게 당했습니다' : '';
  buildSpawnRow(); $('death').classList.remove('hidden');
}
function equip(id) { me.weaponId = id | 0; me.ammo = W[me.weaponId].mag; me.reloadUntil = 0; me.equipT = 0; me.spray = 0; me.nextFire = now() + 350; me.ads = adsToggle = false; me.zoom = 0; }
function startReload(silent) {
  const w = W[me.weaponId]; if (me.reloadUntil || me.ammo >= w.mag || !me.alive) return;
  me.reloadStart = now(); me.reloadUntil = me.reloadStart + w.reload * 1000; me.ads = false; me.zoom = 0; me.cue = 0;
  if (!silent) send({kind: 'reload'});
}

// ------------------------------------------------------------------ shooting
const tracers = [], particles = [], nades = [], rockets = [], smokes = [];
function addTracer(x, y, z, dx, dy, dz, speed, maxDist = 220) {
  const hit = traceWorld(x, y, z, dx, dy, dz, maxDist);
  tracers.push({x, y, z, dx, dy, dz, dist: hit.d, t: 0, speed: Math.min(speed, 320)});
  if (hit.wall) impactFx(hit.x, hit.y, hit.z);
}
function traceWorld(x, y, z, dx, dy, dz, range) {
  const ex = x + dx * range, ey = y + dy * range, ez = z + dz * range;
  const hit = G.shotWallHit({x, y, z}, ex, ey, ez); let tt = hit.type === 'wall' ? hit.t : 1, wall = hit.type === 'wall';
  if (dy < 0) { const tg = -y / (dy * range); if (tg < tt) { tt = tg; wall = true; } }
  return {d: tt * range, x: x + dx * range * tt, y: y + dy * range * tt, z: z + dz * range * tt, wall: wall && tt < 1};
}
function actorHitT(x, y, z, dx, dy, dz, range) {
  let best = Infinity;
  for (const a of actors.values()) {
    if (!a.alive || a.team === me.team) continue;
    const base = a.y - a.eyeHeight, t = C.segmentAabb(x, y, z, x + dx * range, y + dy * range, z + dz * range, a.x - .32, base, a.z - .32, a.x + .32, base + (a.crouch ? 1.33 : 1.88), a.z + .32);
    if (t != null && t * range < best) best = t * range;
  }
  return best;
}
function impactFx(x, y, z) {
  if (particles.length > 380) return;
  particles.push({x, y, z, vx: 0, vy: .4, vz: 0, t: 0, life: .55, size: .18, c: [.55, .5, .42, .5], g: 0, grow: .8});
  for (let i = 0; i < 3; i++) particles.push({x, y, z, vx: (Math.random() - .5) * 4, vy: Math.random() * 3, vz: (Math.random() - .5) * 4, t: 0, life: .18, size: .025, c: [1, .8, .45, 0], g: 9});
}
function spread(w, t) {
  const sp = Math.hypot(me.vx, me.vz) / 5;
  let s = w.ads + w.move * clamp((sp - .34) / .66, 0, 1) + (me.onGround ? 0 : me.wall ? w.air * .22 : w.air) + Math.min(1, me.spray / 7) * w.hip * .6;
  if (w.scope && !me.ads) s += w.hip;
  if (me.crouch && me.onGround) s *= .72;
  return s;
}
function fire(t) {
  const w = W[me.weaponId];
  if (!me.alive || t < me.nextFire || me.equipT < .9) return;
  if (me.reloadUntil || me.par) return; // hands are busy on the ledge
  me.rollT = 0;
  if (me.ammo <= 0) { me.nextFire = t + 250; play('pin', {rate: 2.5, vol: .35}); startReload(); return; }
  me.ammo--; me.nextFire = t + w.delay; me.lastShot = t;
  if (t - me.lastShotAt > w.delay * 2.2) me.spray = Math.max(0, me.spray - (t - me.lastShotAt) / (w.delay * 1.6));
  me.lastShotAt = t;
  const idx = Math.min(w.pattern.length - 1, Math.floor(me.spray)), pat = w.pattern[idx];
  const inacc = spread(w, t);
  // Bullets follow the aim punch fully; the camera only shows half of it (CS-style recoil).
  const baseYaw = me.yaw - me.punchY, basePitch = me.pitch + me.punchP;
  const pellets = [], n = w.pellets || 1;
  const cp = Math.cos(basePitch), fwd = [-Math.sin(baseYaw) * cp, Math.sin(basePitch), -Math.cos(baseYaw) * cp];
  const right = [Math.cos(baseYaw), 0, -Math.sin(baseYaw)], up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, r = (n > 1 ? Math.sqrt(Math.random()) * (w.hip * .85) : 0) + Math.random() * inacc;
    const ox = Math.cos(a) * r, oy = Math.sin(a) * r;
    let dx = fwd[0] + right[0] * ox + up[0] * oy, dy = fwd[1] + right[1] * ox + up[1] * oy, dz = fwd[2] + right[2] * ox + up[2] * oy;
    const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    pellets.push({vx: dx * w.speed, vy: dy * w.speed, vz: dz * w.speed});
    // Local visuals: tracer from the gun, impact where the world would stop the bullet.
    const ah = actorHitT(me.x, me.y, me.z, dx, dy, dz, w.range), hit = traceWorld(me.x, me.y, me.z, dx, dy, dz, w.range), end = Math.min(ah, hit.d);
    const o = R.muzzle && end > 1.5 ? R.muzzle : [up[0] * -.1, up[1] * -.1, up[2] * -.1], mx = me.x + o[0], my = me.y + o[1], mz = me.z + o[2];
    const ex = me.x + dx * end - mx, ey = me.y + dy * end - my, ez = me.z + dz * end - mz, td = Math.hypot(ex, ey, ez) || 1;
    if (w.rocket) rockets.push({x: mx, y: my, z: mz, vx: ex / td * w.speed, vy: ey / td * w.speed, vz: ez / td * w.speed, life: w.range / w.speed, owner: st.mySid});
    else {
      if (i < 3) tracers.push({x: mx, y: my, z: mz, dx: ex / td, dy: ey / td, dz: ez / td, dist: td, t: 0, speed: 320, mine: true});
      if (hit.wall && hit.d <= ah) impactFx(hit.x, hit.y, hit.z);
    }
  }
  st.shotSeq++;
  send({kind: 'fire', shotSeq: st.shotSeq, state: stateMsg(), pellets, x: me.x, y: me.y, z: me.z});
  // Recoil
  me.punchP += pat[1] * w.punch; me.punchY += pat[0] * w.punch * .9;
  me.spray += 1; me.kick = Math.min(1, me.kick + (n > 1 || w.scope || w.rocket ? .9 : .35)); me.muzzle = .05;
  play('rifle', {rate: SHOT_RATE[me.weaponId], vol: .9, jitter: .04});
  if (w.scope) { me.ads = false; me.rescopeAt = t + w.delay * .8; }
  if (!me.ammo) setTimeout(() => { if (!me.ammo) startReload(true); }, 120);
}

// ------------------------------------------------------------------ movement
function accelerate(dx, dz, wish, acc, dt) {
  const cur = me.vx * dx + me.vz * dz, add = wish - cur; if (add <= 0) return;
  const a = Math.min(add, acc * dt * Math.max(wish, 1.2)); me.vx += dx * a; me.vz += dz * a;
}
function tryMove(nx, nz) {
  if (!G.collides(nx, nz, me)) { me.x = nx; me.z = nz; return true; }
  if (me.onGround) { const up = {y: me.y + .52, eyeHeight: me.eyeHeight, crouch: me.crouch}; if (!G.collides(nx, nz, up) && G.ceilingAbove(nx, nz, me.y - me.eyeHeight + (me.crouch ? 1.33 : 1.92)) > me.y - me.eyeHeight + .52 + (me.crouch ? 1.33 : 1.92)) { me.x = nx; me.z = nz; me.y += .52; return true; } }
  return false;
}
// Climb or vault: straight up beside the ledge, then forward onto it. Every point on the path is free
// of geometry, so the server accepts it like any other movement.
function startClimb(l, dx, dz, speed) {
  const low = l.rise <= 1.35;
  me.par = {x0: me.x, z0: me.z, f0: me.y - me.eyeHeight, l, dx, dz, t: 0, dur: low ? .2 + l.rise * .1 : .3 + l.rise * .11, up: low ? .52 : .66, out: low ? Math.max(5, Math.min(6.4, speed)) : 3.4};
  me.onGround = false; me.vy = 0; me.wall = null; me.slideT = 0; me.ads = false; me.parTall = false; play('grab', {vol: .5});
}
// High walls are scaled hand over hand. It takes about two seconds without a gun in hand, in plain sight and
// audible: letting go of forward drops down, jump kicks off backwards.
function startScale(l, h, t) {
  startClimb(l, -h.nx, -h.nz, 0);
  Object.assign(me.par, {tall: true, up: .86, dur: .3 + l.rise * .44, out: 2, nx: h.nx, nz: h.nz, gap: h.gap - .42, pulls: Math.round(l.rise / .7), pull: 0}); me.parTall = true; me.vx = me.vz = 0;
}
function stepClimb(dt, t) {
  const p = me.par; p.t = Math.min(1, p.t + dt / p.dur);
  const a = Math.min(1, p.t / p.up), b = Math.max(0, (p.t - p.up) / (1 - p.up)), f = b * (2 - b) * .4 + b * .6;
  let rise = 1 - (1 - a) * (1 - a), near = 0;
  if (p.tall) {
    const jump = !!(keys.Space || touch.jump), kick = jump && !me.jumpWas; me.jumpWas = jump; touch.jump = false;
    if (a < 1 && (kick || !(keys.KeyW || keys.ArrowUp || touch.my > .2))) {
      me.par = null; me.jumpLock = t + 450; if (kick) { me.vx = p.nx * 4.4; me.vz = p.nz * 4.4; me.vy = 4; play('wall', {vol: .6, rate: .85}); } return;
    }
    const w = a * p.pulls * Math.PI * 2; rise = a - Math.sin(w) / (p.pulls * Math.PI * 2) * .7; near = Math.min(1, a * 8) * p.gap * (1 - f);
    if (a < 1 && Math.floor(a * p.pulls) >= p.pull) { p.pull++; play('grab', {vol: .55}); }
  }
  const feet = p.f0 + (p.l.top + .02 - p.f0) * rise;
  me.x = p.x0 + (p.l.x - p.x0) * f + p.dx * near; me.z = p.z0 + (p.l.z - p.z0) * f + p.dz * near; me.y = feet + me.eyeHeight; me.vx = me.vy = me.vz = 0;
  if (p.t >= 1) { me.par = null; me.vx = p.dx * p.out; me.vz = p.dz * p.out; me.onGround = true; me.landT = .35; me.jumpLock = now() + 120; play('step', {vol: .35}); }
}
function stepWall(dt, t, fwdHeld, jump) {
  const m = me.wall; m.t += dt; const feet = me.y - me.eyeHeight, hold = G.wallBeside(me.x, me.z, feet, m.dx, m.dz, 1.2);
  if (!hold || hold.nx !== m.nx || hold.nz !== m.nz || !fwdHeld || m.t > 1.15 || G.supportFloor(me.x, me.z, feet + .05) > feet - .12 && me.vy < 0) { endWall(t); return; }
  if (jump) { // kick off: away from the wall and onward
    me.vx = m.dx * 5 + m.nx * 4.4; me.vz = m.dz * 5 + m.nz * 4.4; me.vy = 5.8; endWall(t); me.jumpLock = t + 150; play('wall', {vol: .6, rate: .85}); return;
  }
  const v = Math.max(5.2, m.v - m.t * .9), pull = Math.min(3, Math.max(0, hold.gap - .4) * 12);
  me.vx = m.dx * v - m.nx * pull; me.vz = m.dz * v - m.nz * pull; me.vy -= 5.2 * dt;
  m.step += v * dt; if (m.step > 1.7) { m.step = 0; play('wall', {vol: .45}); }
}
function endWall(t) { me.wallOff = {nx: me.wall.nx, nz: me.wall.nz}; me.wallReady = t + 220; me.wall = null; }
function movement(dt, t) {
  const w = W[me.weaponId];
  me.parT = clamp(me.parT + (me.par ? dt * 9 : -dt * 5), 0, 1); me.rollT = Math.max(0, me.rollT - dt);
  me.roll += ((me.wall ? me.wall.side * .2 : me.par ? -.05 : me.slideT > 0 ? .05 : 0) - me.roll) * Math.min(1, dt * 10);
  if (me.par) { stepClimb(dt, t); return; }
  let fwd = 0, side = 0;
  if (keys.KeyW || keys.ArrowUp) fwd += 1; if (keys.KeyS || keys.ArrowDown) fwd -= 1; if (keys.KeyD || keys.ArrowRight) side += 1; if (keys.KeyA || keys.ArrowLeft) side -= 1;
  fwd += touch.my; side += touch.mx;
  let mag = Math.hypot(fwd, side); if (mag > 1) { fwd /= mag; side /= mag; mag = 1; }
  const sy = Math.sin(me.yaw), cy = Math.cos(me.yaw);
  let wx = -sy * fwd + cy * side, wz = -cy * fwd - sy * side; const wl = Math.hypot(wx, wz); if (wl > 0) { wx /= wl; wz /= wl; }
  // Crouch (hold). In the air the feet tuck up, which is what makes crouch-jumps reach crates.
  const wantCrouch = !!(keys.ControlLeft || keys.ControlRight || keys.KeyC || touch.crouch);
  // Sprint (hold Shift, forward only, not while aiming/firing/reloading).
  const shift = !!(keys.ShiftLeft || keys.ShiftRight);
  me.sprint = shift && fwd > .3 && me.onGround !== false && !me.ads && !wantCrouch && !me.reloadUntil && t > (me.sprintLock || 0) && me.slideT <= 0;
  // Slide: crouch while sprinting at speed gives a short low-friction burst.
  const crouchEdge = wantCrouch && !me.crouchWas; me.crouchWas = wantCrouch;
  const curSp = Math.hypot(me.vx, me.vz);
  if (crouchEdge && me.onGround && curSp > 5.2 && shift && t > (me.slideReady || 0)) {
    const k = 7.4 / curSp; me.vx *= k; me.vz *= k; me.slideT = .75; me.slideReady = t + 1100; play('slide', {vol: .4});
  }
  if (me.slideT > 0) { me.slideT -= dt; if (!wantCrouch || curSp < 2.6) me.slideT = 0; }
  // Jump held or tapped towards a ledge climbs it; a jump in the open stays a jump.
  const jumpDown = !!(keys.Space || touch.jump), jumpEdge = jumpDown && !me.jumpWas; me.jumpWas = jumpDown;
  if (wl > 0 && fwd > .3 && t > (me.jumpLock || 0)) {
    const feet0 = me.y - me.eyeHeight; let l = null;
    if (me.onGround && jumpDown) l = G.ledge(me.x, me.z, feet0, wx, wz, .55, 2.3);
    else if (!me.onGround && me.vy < 3.2) l = G.ledge(me.x, me.z, feet0, wx, wz, .12, 1.6);
    if (l) { touch.jump = false; startClimb(l, wx, wz, curSp); return; }
    // Too high for that, but facing it with jump held: scale the wall.
    const h = jumpDown && !me.wall && me.vy < 3.2 && G.wallBeside(me.x, me.z, feet0, wx, wz, .75, true);
    if (h && (l = G.ledge(me.x, me.z, feet0, -h.nx, -h.nz, 1.6, 4.9)) && l.top < 6.7) { touch.jump = false; startScale(l, h, t); return; }
    // Wall run: airborne, moving fast along a wall beside us. Heading or steering towards it catches from further away.
    if (!me.onGround && !me.wall && t > me.wallReady && curSp > 3.4 && me.vy < 5) {
      const dx = me.vx / curSp, dz = me.vz / curSp, h = G.wallBeside(me.x, me.z, feet0, dx, dz, 1.15);
      if (h && (h.gap < .8 || Math.min(dx * h.nx + dz * h.nz, wx * h.nx + wz * h.nz) < -.08) && !(me.wallOff && me.wallOff.nx === h.nx && me.wallOff.nz === h.nz) && feet0 - G.supportFloor(me.x, me.z, feet0 + .05) > .25) {
        const tx = -h.nz, tz = h.nx, s = Math.sign(dx * tx + dz * tz); if (Math.abs(dx * tx + dz * tz) > .7) { me.wall = {nx: h.nx, nz: h.nz, side: h.side, dx: tx * s, dz: tz * s, t: 0, v: Math.max(6, Math.min(6.8, curSp + .6)), step: 1.4}; me.vy = Math.max(2.1, Math.min(3, me.vy)); }
      }
    }
  }
  let target = wantCrouch && !me.wall ? 1.10 : 1.68;
  const feet = me.y - me.eyeHeight;
  if (target > me.eyeHeight && G.ceilingAbove(me.x, me.z, feet + 1.3) < feet + 1.93) target = me.eyeHeight;
  if (target !== me.eyeHeight) {
    const ne = me.eyeHeight + clamp(target - me.eyeHeight, -dt * 5, dt * 5), d = ne - me.eyeHeight;
    if (me.onGround) { me.eyeHeight = ne; me.y += d; }
    else { const probe = {y: me.y, eyeHeight: ne, crouch: ne < 1.5}; if (!G.collides(me.x, me.z, probe)) me.eyeHeight = ne; }
    me.crouch = me.eyeHeight < 1.5;
  }
  const maxSpd = (me.crouch ? 2.1 : me.sprint ? 6.3 : 4.6) * SPEED_MUL[me.weaponId] * (me.ads ? (w.scope ? .55 : .75) : 1);
  const wish = wl > 0 ? maxSpd * (touch.active ? Math.min(1, mag * 1.15) : 1) : 0;
  if (me.wall) stepWall(dt, t, fwd > .2, jumpEdge);
  else if (me.onGround && me.slideT > 0) {
    // Sliding: keep momentum, slight steering, low friction.
    const sp = Math.hypot(me.vx, me.vz), k = Math.max(0, sp - 3.2 * dt) / (sp || 1); me.vx *= k; me.vz *= k;
    accelerate(wx, wz, Math.min(wish, 1.2), 4, dt);
    if ((keys.Space || touch.jump) && t > (me.jumpLock || 0)) { me.vy = 5.6; me.onGround = false; me.jumpLock = t + 120; touch.jump = false; me.slideT = 0; }
  } else if (me.onGround) {
    const sp = Math.hypot(me.vx, me.vz);
    if (sp > 0) { const drop = Math.max(sp, 1.6) * 6.2 * dt, k = Math.max(0, sp - drop) / sp; me.vx *= k; me.vz *= k; }
    accelerate(wx, wz, wish, me.sprint ? 7.5 : 6.5, dt);
    if ((keys.Space || touch.jump) && t > (me.jumpLock || 0)) { me.vy = 5.6; me.onGround = false; me.jumpLock = t + 120; touch.jump = false; play('step', {vol: .35}); }
  } else accelerate(wx, wz, Math.min(wish, .85), 40, dt);
  // Horizontal move with sliding and step-up.
  const steps = Math.max(1, Math.ceil(Math.hypot(me.vx, me.vz) * dt / .2));
  for (let i = 0; i < steps; i++) {
    const mx = me.vx * dt / steps, mz = me.vz * dt / steps;
    if (!tryMove(me.x + mx, me.z + mz)) { if (tryMove(me.x + mx, me.z)) me.vz *= .2; else if (tryMove(me.x, me.z + mz)) me.vx *= .2; else { me.vx *= .2; me.vz *= .2; } }
  }
  // Vertical
  const height = me.crouch ? 1.33 : 1.92, before = me.y - me.eyeHeight;
  if (!me.onGround && !me.wall) me.vy -= 16 * dt;
  let f = before + me.vy * dt;
  if (me.vy > 0) { const ceil = G.ceilingAbove(me.x, me.z, before + height - .05); if (f + height > ceil) { f = ceil - height; me.vy = 0; } }
  const floor = G.supportFloor(me.x, me.z, Math.max(before, f) + .05, .38); // same radius as the body: never sinks into an edge
  if (f <= floor) { if (!me.onGround) { me.wall = null; me.wallOff = null; if (me.vy < -9 && Math.hypot(me.vx, me.vz) > 3.5) me.rollT = .55; } if (!me.onGround && me.vy < -4) { me.landT = Math.min(1, -me.vy / 10); play('step', {vol: .5}); } f = floor; me.vy = 0; me.onGround = true; }
  else if (me.onGround && me.vy <= 0 && f - floor < .56) { f = floor; }
  else me.onGround = false;
  me.y = f + me.eyeHeight;
  // Footsteps (silent while crouched).
  const sp = Math.hypot(me.vx, me.vz);
  if (!jumpDown) touch.jump = false;
  if (me.onGround && sp > 3.2) { me.stepDist += sp * dt; if (me.stepDist > (me.sprint ? 2.5 : 2.1)) { me.stepDist = 0; play('step', {vol: me.sprint ? .34 : .24}); } }
}

// ------------------------------------------------------------------ input
const touch = {active: false, mx: 0, my: 0, fire: false, crouch: false, jump: false, stickId: null, lookId: null, fireId: null, lx: 0, ly: 0, sx: 0, sy: 0};
let locked = false, freeLook = false, canLock = false, edgeX = 0, triggerHeld = false, adsHeld = false, clickAt = 0;
function lookBy(dx, dy) {
  const zoom = me.fov / 1.26, k = .0022 * settings.sens * zoom;
  me.yaw = wrap(me.yaw - dx * k); me.pitch = clamp(me.pitch - dy * k, -1.45, 1.45);
  me.swayX = clamp(me.swayX + dx * .00025, -.03, .03); me.swayY = clamp(me.swayY + dy * .00025, -.03, .03);
}
document.addEventListener('mousemove', e => {
  if (!st.live || st.paused || !(locked || freeLook)) return;
  lookBy(e.movementX || 0, e.movementY || 0); edgeX = locked ? 0 : e.clientX <= 2 ? -1 : e.clientX >= innerWidth - 3 ? 1 : 0;
});
canvas.addEventListener('mousedown', e => {
  if (!st.live || st.paused) return;
  initAudio(); if (!locked) lockPointer();
  if (e.button === 0) { triggerHeld = true; clickAt = now(); } if (e.button === 2) { adsHeld = true; stepZoom(); }
});
document.addEventListener('mouseup', e => { if (e.button === 0) triggerHeld = false; if (e.button === 2) adsHeld = false; });
document.addEventListener('contextmenu', e => e.preventDefault());
// Ask for mouse capture. When the browser refuses, the plain cursor steers instead (pushing it to the
// screen edge keeps turning), and the next click asks again.
function lockPointer() {
  if (touch.active) return;
  const plain = () => { try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(useCursor); } catch (e) { useCursor(); } };
  try { const p = canvas.requestPointerLock({unadjustedMovement: true}); if (p && p.catch) p.catch(plain); } catch (e) { plain(); }
}
function useCursor() {
  if (locked || freeLook || touch.active) return;
  if (canLock) { setClickHint(true); return; }
  freeLook = true; document.body.classList.add('free'); setClickHint(false); toast('마우스를 화면 끝으로 밀면 계속 돌아갑니다');
}
document.addEventListener('pointerlockerror', () => setTimeout(useCursor, 400));
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas; document.body.classList.toggle('locked', locked);
  if (locked) { canLock = true; freeLook = false; edgeX = 0; document.body.classList.remove('free'); setClickHint(false); }
  if (!locked && st.live && !st.over && !touch.active) { triggerHeld = adsHeld = false; showPause(); }
});
document.addEventListener('keydown', e => {
  if (e.code === 'Tab') { e.preventDefault(); document.body.classList.add('board'); renderBoard(); return; }
  if (!st.live) return;
  if (e.code === 'Escape' && !locked && overlay.classList.contains('hidden')) { triggerHeld = adsHeld = false; showPause(); return; }
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ControlLeft', 'KeyC', 'KeyR', 'KeyE', 'KeyG', 'KeyT', 'KeyF', 'KeyQ'].includes(e.code) || /^Digit[1-4]$/.test(e.code)) e.preventDefault();
  if (keys[e.code]) return; keys[e.code] = true;
  const digit = /^(Digit|Numpad)([1-4])$/.exec(e.code);
  if (digit) { const n = +digit[2]; if (quiz) answerQuiz(n - 1); else if (!me.alive) selectSpawn(['base', 'A', 'B', 'C'][n - 1]); return; }
  if (!me.alive) { if (e.code === 'KeyF') requestRespawnQuiz(); return; }
  if (e.code === 'KeyR') startReload();
  else if (e.code === 'KeyE') useSupply();
  else if (e.code === 'KeyG') throwNade();
  else if (e.code === 'KeyT') { me.nadeType = (me.nadeType + 1) % 3; updateAmmo(); }
  else if (e.code === 'KeyQ') aimKey();
});
let adsToggle = false;
const SCOPE_FOV = [0, 30, 10]; // vertical degrees of the two scope levels
function stepZoom() { if (W[me.weaponId].scope && me.alive && !me.reloadUntil && me.equipT > .9) { me.zoom = (me.zoom + 1) % 3; play('pin', {rate: 3, vol: .25}); } }
function aimKey() { if (W[me.weaponId].scope) stepZoom(); else adsToggle = !adsToggle; }
document.addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'Tab') document.body.classList.remove('board'); });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; triggerHeld = adsHeld = false; });

// Touch controls
function setupTouch() {
  if (touch.active) return; touch.active = true; document.body.classList.add('touch');
  const stick = $('stick'), knob = stick.firstElementChild;
  const startStick = e => { touch.stickId = e.pointerId; const r = stick.getBoundingClientRect(); touch.sx = r.left + r.width / 2; touch.sy = r.top + r.height / 2; moveStick(e); };
  const moveStick = e => { const dx = e.clientX - touch.sx, dy = e.clientY - touch.sy, l = Math.hypot(dx, dy), m = Math.min(1, l / 60), a = Math.atan2(dy, dx); touch.mx = Math.cos(a) * m; touch.my = -Math.sin(a) * m; knob.style.transform = `translate(${Math.cos(a) * m * 50}px,${Math.sin(a) * m * 50}px)`; };
  const endStick = () => { touch.stickId = null; touch.mx = touch.my = 0; knob.style.transform = ''; };
  stick.addEventListener('pointerdown', e => { e.preventDefault(); startStick(e); });
  const look = $('look');
  look.addEventListener('pointerdown', e => { touch.lookId = e.pointerId; touch.lx = e.clientX; touch.ly = e.clientY; });
  const btn = (id, down, up) => { const el = $(id); el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); el.classList.add('on'); el._pid = e.pointerId; el._x = e.clientX; el._y = e.clientY; down && down(e); }); const end = e => { if (el._pid !== e.pointerId) return; el._pid = null; el.classList.remove('on'); up && up(e); }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); return el; };
  const fireEl = btn('tFire', () => { touch.fire = true; clickAt = now(); }, () => { touch.fire = false; });
  btn('tAds', aimKey);
  btn('tJump', () => { touch.jump = true; });
  btn('tCrouch', () => { touch.crouch = !touch.crouch; $('tCrouch').classList.toggle('on', touch.crouch); }, () => $('tCrouch').classList.toggle('on', touch.crouch));
  btn('tReload', () => startReload()); btn('tNade', () => throwNade()); btn('tUse', () => useSupply());
  document.addEventListener('pointermove', e => {
    if (e.pointerId === touch.stickId) moveStick(e);
    else if (e.pointerId === touch.lookId) { lookBy((e.clientX - touch.lx) * 1.6, (e.clientY - touch.ly) * 1.6); touch.lx = e.clientX; touch.ly = e.clientY; }
    else if (e.pointerId === fireEl._pid) { lookBy((e.clientX - fireEl._x) * 1.6, (e.clientY - fireEl._y) * 1.6); fireEl._x = e.clientX; fireEl._y = e.clientY; }
  });
  const up = e => { if (e.pointerId === touch.stickId) endStick(); if (e.pointerId === touch.lookId) touch.lookId = null; };
  document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
}
document.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') setupTouch(); }, {capture: true});
if (matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches) setupTouch();

// ------------------------------------------------------------------ actions
function nearestCrate() {
  let best = -1, bd = 2.2;
  st.crates.forEach((c, i) => { if (!c.ready) return; const d = Math.hypot(c.x - me.x, c.z - me.z); if (d < bd) { bd = d; best = i; } });
  return best;
}
function useSupply() { if (!me.alive) return; const i = nearestCrate(); if (i < 0) return; const c = st.crates[i]; if (c.weapon === me.weaponId && me.ammo === W[me.weaponId].mag) return; send({kind: 'supply', state: stateMsg(), index: i, weapon: c.weapon, version: c.version}); }
function throwNade() {
  const t = now(); if (!me.alive || t < me.nadeReady) return;
  me.nadeReady = t + 7000; send({kind: 'grenade', state: stateMsg(), type: me.nadeType, yaw: me.yaw, pitch: me.pitch}); play('pin', {vol: .8}); me.throwT = 1; updateAmmo();
}
function flagZone() {
  const feet = me.y - me.eyeHeight;
  for (const f of ['A', 'B', 'C']) { const p = C.FLAG_POS[f]; if (Math.abs(me.x - p.x) <= 3 && Math.abs(me.z - p.z) <= 3 && feet >= -.2 && feet < .85) return f; }
  return null;
}

// ------------------------------------------------------------------ quiz & respawn
function showQuiz(q) {
  if (q.purpose === 'respawn' ? me.alive : !me.alive) return;
  quiz = q; $('quizK').textContent = q.purpose === 'respawn' ? '즉시 부활 문제' : q.flag + ' 거점 점령 문제';
  $('quizQ').textContent = q.a + ' × ' + q.b + ' = ?';
  $('quizM').textContent = touch.active ? '정답을 누르세요' : '숫자키 1~4 또는 클릭으로 답하세요 · 전투는 계속됩니다';
  const box = $('quizC'); box.textContent = '';
  q.choices.forEach((v, i) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = `<small>${i + 1}</small>${v}`; b.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); answerQuiz(i); }); box.appendChild(b); });
  $('quiz').classList.remove('hidden'); if (q.purpose === 'respawn') $('death').classList.add('hidden');
}
function hideQuiz() { quiz = null; $('quiz').classList.add('hidden'); if (!me.alive && st.live) $('death').classList.remove('hidden'); }
function answerQuiz(i) {
  if (!quiz) return; const q = quiz, v = q.choices[i]; if (v == null) return;
  send({kind: 'quiz_answer', state: q.purpose === 'respawn' ? undefined : stateMsg(), token: q.token, answer: v, flag: q.purpose === 'respawn' ? me.spawnSel : q.flag});
  if (q.purpose !== 'respawn') captureWait = {flag: q.flag, at: now()};
  quiz = null; $('quiz').classList.add('hidden');
  if (q.purpose === 'respawn') $('quizM').textContent = '';
}
function buildSpawnRow() {
  const row = $('spawnRow'); row.textContent = '';
  const opts = [['base', '1 기지']].concat(['A', 'B', 'C'].map((f, i) => [f, (i + 2) + ' ' + f + ' 거점']));
  for (const [id, label] of opts) {
    const owned = id === 'base' || st.flags[id] === me.team;
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.disabled = !owned; b.style.opacity = owned ? 1 : .35;
    if (me.spawnSel === id) b.classList.add('sel');
    b.onclick = () => selectSpawn(id); row.appendChild(b);
  }
  if (me.spawnSel !== 'base' && st.flags[me.spawnSel] !== me.team) { me.spawnSel = 'base'; }
}
function selectSpawn(id) { if (!id) return; if (id !== 'base' && st.flags[id] !== me.team) return; me.spawnSel = id; buildSpawnRow(); }
function requestRespawnQuiz() { if (me.alive || quiz) return; send({kind: 'quiz_request', purpose: 'respawn', flag: me.spawnSel}); }
$('deathQuiz').onclick = requestRespawnQuiz;

// ------------------------------------------------------------------ HUD
const hud = {hpN: $('hpN'), hpI: $('hpI'), hp: $('hp'), ammoN: $('ammoN'), ammoM: $('ammoM'), wName: $('wName'), nade: $('nade'), reloadI: $('reloadI'), clock: $('clock'), sB: $('sBlue'), sR: $('sRed'), notice: $('notice'), prompt: $('prompt'), cross: $('cross'), hit: $('hit'), flash: $('flash'), hurt: $('hurt'), feed: $('feed'), dmg: $('dmg'), deathT: $('deathT'), perf: $('perf')};
const xl = hud.cross.querySelector('.l'), xr = hud.cross.querySelector('.r'), xt = hud.cross.querySelector('.t'), xb = hud.cross.querySelector('.b'), xd = hud.cross.querySelector('.d');
const els = {}, el = id => els[id] || (els[id] = $(id)), shown = new WeakMap();
// Write a style/class/text only when it differs from what is already on the page.
function put(node, key, value) { let m = shown.get(node); if (!m) shown.set(node, m = {}); if (m[key] === value) return; m[key] = value; if (key === 'text') node.textContent = value; else if (key[0] === '.') node.classList.toggle(key.slice(1), value); else node.style[key] = value; }
let lastHud = '';
function updateTop() {
  const sb = st.scores.blue, sr = st.scores.red;
  hud.sB.textContent = sb; hud.sR.textContent = sr;
  $('pBlue').style.width = Math.min(100, sb / 50 * 100) + '%'; $('pRed').style.width = Math.min(100, sr / 50 * 100) + '%';
  const zone = me.alive ? flagZone() : null;
  for (const f of ['A', 'B', 'C']) { const el = $('f' + f); el.className = (st.flags[f] === 'neutral' ? '' : st.flags[f]) + (zone === f ? ' here' : ''); }
  // Match point: announce once per team when it gets within one capture of the win.
  const mp = Math.max(sb, sr) >= 45; $('matchpt').classList.toggle('on', mp);
  for (const [team, s] of [['blue', sb], ['red', sr]]) if (s >= 45 && st.live && !st.matchPoint?.[team]) { (st.matchPoint ||= {})[team] = true; toast(team === me.team ? '매치 포인트 · 한 번만 더!' : '적 매치 포인트 · 막아야 합니다', team === me.team ? '#ffd25a' : '#ff8a7a'); }
}
// Small score popups under the crosshair (+1 처치, +5 점령 ...), newest on top, at most 4.
function popup(points, text, cls) {
  const box = $('pops'), d = document.createElement('div'); if (cls) d.className = cls;
  const b = document.createElement('b'); b.textContent = points; d.append(b, text);
  box.prepend(d); while (box.children.length > 4) box.lastChild.remove(); setTimeout(() => d.remove(), 1700);
}
function updateAmmo() {
  const w = W[me.weaponId];
  hud.ammoN.textContent = me.ammo; hud.ammoM.textContent = '/ ' + w.mag; hud.wName.textContent = w.name;
  const cd = Math.max(0, me.nadeReady - now());
  hud.nade.textContent = 'G ' + NADES[me.nadeType] + ' · ' + (cd > 0 ? Math.ceil(cd / 1000) + '초' : '준비') + ' (T 변경)';
}
function toast(text, color) { hud.notice.textContent = text; hud.notice.style.color = color || '#fff'; hud.notice.style.opacity = 1; clearTimeout(toast.t); toast.t = setTimeout(() => { hud.notice.style.opacity = 0; }, 1600); }
function hitMarker(head, kill) { hud.hit.className = head ? 'head' : ''; hud.hit.style.transition = 'none'; hud.hit.style.opacity = 1; hud.hit.style.transform = kill ? 'scale(1.35)' : ''; requestAnimationFrame(() => { hud.hit.style.transition = 'opacity .35s'; hud.hit.style.opacity = 0; }); }
function damageIndicator(shotYaw) {
  // The shot travelled along shotYaw (atan2(dx,dz)); the attacker is opposite.
  const el = document.createElement('i'); el.dataset.yaw = String(Math.atan2(-Math.sin(shotYaw), -Math.cos(shotYaw)));
  hud.dmg.appendChild(el); el.style.opacity = 1; setTimeout(() => { el.style.opacity = 0; }, 50); setTimeout(() => el.remove(), 1000);
}
function addFeed(m) {
  const d = document.createElement('div'); if (m.killer === st.mySid || m.target === st.mySid) d.className = 'mine';
  const esc = s => String(s || '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const wname = m.weapon === 'grenade' ? '수류탄' : m.weapon != null && W[m.weapon] ? W[m.weapon].name : '';
  d.innerHTML = `<span class="${m.killerTeam}">${esc(m.killerNick)}</span><em>${esc(wname)}${m.head ? ' ◎' : ''}</em><span class="${m.victimTeam}">${esc(m.victimNick)}</span>`;
  hud.feed.prepend(d); while (hud.feed.children.length > 6) hud.feed.lastChild.remove(); setTimeout(() => d.remove(), 6000);
}
function renderBoard() {
  const rows = [{sid: st.mySid, nick: st.myNick || '나', team: me.team, alive: me.alive}].concat([...actors.values()]);
  rows.sort((a, b) => (a.team === b.team ? 0 : a.team === 'blue' ? -1 : 1) || ((st.kd.get(b.sid)?.k || 0) - (st.kd.get(a.sid)?.k || 0)));
  $('boardB').innerHTML = rows.map(r => { const kd = st.kd.get(r.sid) || {k: 0, d: 0}; return `<tr class="${r.team}${r.sid === st.mySid ? ' me' : ''}${r.alive ? '' : ' dead'}"><td>${String(r.nick).replace(/[<>&]/g, '')}</td><td>${kd.k}</td><td>${kd.d}</td><td>${r.alive ? '' : '사망'}</td></tr>`; }).join('');
}
const GUN_Z = {rifle: -.31, smg: -.32, shotgun: -.26, sniper: -.24, rocket: -.3}; // how far out each first-person gun sits
const isScoped = () => !!(W[me.weaponId].scope && me.ads && me.adsT > .8);
const reloadPart = t => me.reloadUntil ? clamp((t - me.reloadStart) / (me.reloadUntil - me.reloadStart), 0, 1) : 0;
function hudFrame(t) {
  const w = W[me.weaponId];
  const sig = me.hp + '|' + me.ammo + '|' + me.weaponId + '|' + me.nadeType + '|' + Math.ceil(Math.max(0, me.nadeReady - t) / 1000);
  if (sig !== lastHud) { lastHud = sig; hud.hpN.textContent = Math.max(0, Math.ceil(me.hp)); hud.hpI.style.width = Math.max(0, me.hp) + '%'; hud.hp.classList.toggle('low', me.hp <= 30); updateAmmo(); }
  put(hud.reloadI, 'width', me.reloadUntil ? (reloadPart(t) * 100).toFixed(1) + '%' : '0');
  const remain = st.mode === 'solo' ? Math.max(0, st.engine.start + Lib.MATCH_MS - st.clock) : Math.max(0, st.endsAt - t), s = Math.ceil(remain / 1000), label = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  if (hud.clock.textContent !== label) {
    hud.clock.textContent = label; hud.clock.classList.toggle('warn', s <= 30);
    if ((s === 60 || s === 30) && st.timeCall !== s) { st.timeCall = s; toast(s + '초 남음 · ' + (st.scores.blue === st.scores.red ? '동점' : (st.scores.blue > st.scores.red) === (me.team === 'blue') ? '앞서는 중' : '뒤지는 중'), s === 30 ? '#ff8a7a' : '#fff'); }
  }
  put(el('ammo'), '.low', me.ammo <= Math.ceil(w.mag * .25)); put(el('shield'), '.on', me.alive && me.protectUntil > t);
  // Dynamic crosshair: gap follows the real bullet spread.
  const px = Math.tan(spread(w, t)) / Math.tan(me.fov / 2) * innerHeight / 2, gap = 4 + px * .9;
  put(document.body, '.scoped', isScoped());
  const noCross = !!w.scope; // an unscoped sniper rifle has no crosshair
  const g1 = gap.toFixed(1), g2 = (-gap - 9).toFixed(1);
  for (const [node, x, y] of [[xl, g2, 0], [xr, g1, 0], [xt, 0, g2], [xb, 0, g1]]) { put(node, 'transform', `translate(${x}px,${y}px)`); put(node, 'display', noCross ? 'none' : ''); }
  put(xd, 'display', w.pellets ? '' : 'none');
  // prompts
  let prompt = '';
  if (me.alive) {
    const ci = nearestCrate(); if (ci >= 0) prompt = (touch.active ? '획득' : 'E') + ' · ' + W[st.crates[ci].weapon].name + ' 보급';
    const z = flagZone(); if (z && st.flags[z] !== me.team && !quiz) prompt = z + ' 거점 · 문제를 기다리는 중';
    if (me.reloadUntil) prompt = '재장전 중';
    else if (me.ammo === 0) prompt = touch.active ? '장전 버튼으로 재장전' : 'R 재장전';
  }
  put(hud.prompt, 'text', prompt); put(hud.prompt, 'opacity', prompt ? 1 : 0);
  put(hud.flash, 'opacity', clamp(me.flash, 0, 1)); put(hud.hurt, 'opacity', clamp(me.hurtT * 2, 0, 1) * .9 + (me.hp < 30 && me.alive ? .35 : 0));
  for (const el of hud.dmg.children) { const rel = wrap(+el.dataset.yaw - me.yaw); el.style.transform = `rotate(${-rel}rad)`; }
  if (!me.alive) { const r = Math.max(0, Math.ceil((me.respawnAt - t) / 1000)); const txt = r > 0 ? r + '초 후 부활 · 1~4 위치 선택 · F 문제로 즉시 부활' : '부활 중…'; put(hud.deathT, 'text', txt); }
}
const radar = $('radar'), rctx = radar.getContext('2d');
const radarBase = (() => {
  const c = document.createElement('canvas'), S = 4; c.width = 96 * S; c.height = 124 * S; const x = c.getContext('2d');
  x.fillStyle = '#7b828b'; x.fillRect(0, 0, c.width, c.height);
  for (const b of G.boxes) { if (b.boundary || b.y - b.sy / 2 > 2.5) continue; x.fillStyle = b.sy + b.y - b.sy / 2 < 1.7 ? '#565d66' : '#2b3138'; x.fillRect((b.x - b.sx / 2 + 48) * S, (b.z - b.sz / 2 + 62) * S, b.sx * S, b.sz * S); }
  for (const t of G.terrain) if (t.roof) { x.fillStyle = 'rgba(52,58,66,.6)'; x.fillRect((t.x - t.sx / 2 + 48) * S, (t.z - t.sz / 2 + 62) * S, t.sx * S, t.sz * S); }
  return {c, S};
})();
function drawRadar(t) {
  const w = radar.width, h = radar.height, scale = w / 70, S = radarBase.S;
  rctx.save(); rctx.clearRect(0, 0, w, h);
  rctx.beginPath(); rctx.arc(w / 2, h / 2, w / 2 - 2, 0, TAU); rctx.clip();
  rctx.globalAlpha = .85; rctx.translate(w / 2, h / 2); rctx.rotate(me.yaw); rctx.scale(scale / S, scale / S); rctx.translate(-(me.x + 48) * S, -(me.z + 62) * S);
  rctx.drawImage(radarBase.c, 0, 0); rctx.globalAlpha = 1;
  const dot = (x, z, col, r) => { rctx.fillStyle = col; rctx.beginPath(); rctx.arc((x + 48) * S, (z + 62) * S, r * S / scale * 2, 0, TAU); rctx.fill(); };
  for (const f of ['A', 'B', 'C']) { const p = C.FLAG_POS[f], o = st.flags[f]; rctx.fillStyle = o === 'blue' ? '#3d83e0' : o === 'red' ? '#d9533f' : '#d8d4cc'; rctx.fillRect((p.x - 3 + 48) * S, (p.z - 3 + 62) * S, 6 * S, 6 * S); rctx.save(); rctx.translate((p.x + 48) * S, (p.z + 62) * S); rctx.rotate(-me.yaw); rctx.fillStyle = '#111'; rctx.font = `bold ${4 * S}px system-ui`; rctx.textAlign = 'center'; rctx.textBaseline = 'middle'; rctx.fillText(f, 0, 0); rctx.restore(); }
  for (const a of actors.values()) {
    if (!a.alive) continue;
    if (a.team === me.team) dot(a.x, a.z, a.team === 'blue' ? '#6fb6ff' : '#ff8a6e', 5);
    else if ((st.spotted.get(a.sid) || 0) > t) dot(a.x, a.z, '#ff3b30', 5);
  }
  rctx.restore();
  rctx.fillStyle = '#fff'; rctx.beginPath(); rctx.moveTo(w / 2, h / 2 - 12); rctx.lineTo(w / 2 + 8, h / 2 + 9); rctx.lineTo(w / 2, h / 2 + 4); rctx.lineTo(w / 2 - 8, h / 2 + 9); rctx.closePath(); rctx.fill();
  rctx.strokeStyle = 'rgba(255,255,255,.35)'; rctx.lineWidth = 2; rctx.beginPath(); rctx.arc(w / 2, h / 2, w / 2 - 2, 0, TAU); rctx.stroke();
}

// ------------------------------------------------------------------ overlays
function setLoading(text) { const el = $('loading'); el.textContent = text || ''; el.classList.toggle('hidden', !text); }
function showOverlay(title, text, button, enabled = true, settings = false) {
  setLoading(''); goBtn.dataset.act = ''; $('oSet').classList.toggle('hidden', !settings); $('oText').classList.toggle('hidden', !text);
  $('oTitle').textContent = title; $('oText').textContent = text; goBtn.textContent = button; goBtn.disabled = !enabled; goBtn.hidden = !button; $('oExit').hidden = !settings || !st.live;
  overlay.classList.remove('hidden'); document.body.classList.remove('board');
}
function showPause() { if (st.mode === 'solo') st.paused = true; showOverlay(st.mode === 'solo' ? '일시정지' : '설정', st.mode === 'solo' ? '' : '경기는 계속 진행 중입니다', '계속하기', true, true); }
// Room matches start the moment the host presses start: no extra menu. The browser only
// allows mouse capture after a click inside the game, so the first click captures the mouse.
function beginLive() {
  if (!assetsReady || st.live || st.over || disposed) return;
  initAudio();
  setLoading(''); overlay.classList.add('hidden'); st.paused = false; st.live = true; document.body.classList.add('playing'); $('hud').classList.remove('hidden');
  setClickHint(!touch.active && !locked && !freeLook);
}
function setClickHint(on) { $('clickHint').classList.toggle('hidden', !on); }
goBtn.onclick = () => {
  if (goBtn.dataset.act === 'close') { goBtn.dataset.act = ''; overlay.classList.add('hidden'); return; }
  initAudio();
  if (st.over) { if (!embedded) location.reload(); return; }
  if (!st.mode) { startSolo(); }
  overlay.classList.add('hidden'); st.paused = false; st.live = true; document.body.classList.add('playing'); $('hud').classList.remove('hidden');
  lockPointer();
};
$('bSettings').onclick = () => { if (locked) document.exitPointerLock(); if (st.live && !st.over) showPause(); else { showOverlay('설정', '', '닫기', true, true); goBtn.dataset.act = 'close'; } };
$('bFull').onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch (e) { toast('전체화면을 지원하지 않습니다'); } };
document.addEventListener('fullscreenchange', () => { $('bFull').textContent = document.fullscreenElement ? '⛶ 창 모드' : '⛶ 전체화면'; });
$('bExit').onclick = $('oExit').onclick = () => {
  if (document.pointerLockElement) document.exitPointerLock(); if (document.fullscreenElement) document.exitFullscreen?.();
  if (embedded) parent.postMessage({type: 'mf_quit', gameId: 'mathfront'}, '*');
  else location.reload();
};
function showResult(r) {
  if (st.over) return; st.over = true; st.live = false; triggerHeld = false;
  if (document.pointerLockElement) document.exitPointerLock();
  const scores = r.scores || st.scores, winner = r.winner || (scores.blue === scores.red ? 'draw' : scores.blue > scores.red ? 'blue' : 'red');
  const title = winner === 'draw' ? '무승부' : winner === me.team ? '승리' : '패배';
  const reason = r.reason === 'score' ? '50점 선취' : '3분 종료';
  showOverlay(title, `BLUE ${scores.blue} : ${scores.red} RED · ${reason}` + (embedded ? ' · 곧 룸으로 돌아갑니다' : ''), embedded ? '' : '다시 하기');
  if (st.mode === 'solo' && embedded) parent.postMessage({type: 'mf_practice_over', gameId: 'mathfront'}, '*');
}

// ------------------------------------------------------------------ match setup
const BOT_NAMES = ['알파', '브라보', '찰리', '델타', '에코', '폭스', '골프', '호텔'];
function resetMatch() {
  actors.clear(); tagsEl.replaceChildren(); st.kd.clear(); st.spotted.clear(); tracers.length = particles.length = nades.length = rockets.length = smokes.length = 0;
  Object.assign(st, {flags: {A: 'neutral', B: 'neutral', C: 'neutral'}, scores: {blue: 0, red: 0}, over: false, matchPoint: null, timeCall: 0, stateSeq: 0, shotSeq: 0, crates: [], heals: []});
  me.lifeSeq = -1; me.alive = false; quiz = null;
}
function startSolo() {
  resetMatch();
  const team = query.get('team') === 'red' ? 'red' : 'blue', other = team === 'blue' ? 'red' : 'blue';
  const roster = [{sid: 'me', nick: '나', team}];
  for (let i = 0; i < 3; i++) roster.push({sid: 'bot' + i, nick: 'BOT ' + BOT_NAMES[i], team, ai: true});
  for (let i = 0; i < 4; i++) roster.push({sid: 'bot' + (i + 3), nick: 'BOT ' + BOT_NAMES[i + 3], team: other, ai: true});
  st.mode = 'solo'; st.mySid = 'me'; st.myNick = '나'; me.team = team; st.clock = 0;
  st.engine = new Lib.MathfrontEngine(roster, 0, (Math.random() * 0xffffffff) >>> 0);
  st.engine.botSkill = {low: .72, mid: .9, high: 1.08}[query.get('cpu')] || .92;
  for (const r of roster) if (r.sid !== 'me') actors.set(r.sid, makeActor(r.sid, r.nick, r.team));
  soloFlush();
}
function soloFlush() {
  const e = st.engine;
  for (const {m, target} of e.events.splice(0)) { if (target && target !== st.mySid) continue; if ((m.kind === 'state' || m.kind === 'fire') && m.from === st.mySid) continue; handle({...m, from: m.from || 'server'}); }
  if (e.dirty || st.clock - e.lastPublish >= 200) { e.dirty = false; e.lastPublish = st.clock; handle({...e.snapshot(st.clock), from: 'server'}); }
}
function startOnline(q) {
  resetMatch();
  st.mode = 'online'; st.mySid = String(q.mySid); st.matchId = String(q.matchId || ''); st.endsAt = now() + Math.max(0, Number(q.remainingMs ?? 180000) || 0);
  const mine = q.roster.find(p => String(p.sid) === st.mySid); me.team = mine.team; st.myNick = mine.nick || '나';
  for (const p of q.roster) if (String(p.sid) !== st.mySid) actors.set(String(p.sid), makeActor(String(p.sid), p.nick, p.team));
  const spawn = G.chooseSpawnPoint(me.team, 'base', q.roster.indexOf(mine)); Object.assign(me, {x: spawn.x, y: spawn.y, z: spawn.z, yaw: spawn.yaw});
}

// ------------------------------------------------------------------ room bridge
let readyTimer = 0;
function requestRoomStart() { if (disposed || st.mode === 'online' || !embedded) return; parent.postMessage({type: 'mf_ready', gameId: 'mathfront'}, '*'); if (networkExpected) readyTimer = setTimeout(requestRoomStart, 700); }
window.addEventListener('message', e => {
  if (e.source !== window.parent && !(e.source === null && e.origin === location.origin)) return;
  const d = e.data || {};
  if (d.type === 'duel_back') { dispose(); return; }
  if (d.type === 'duel_result' && d.payload?.mode === 'mathfront') { if (!st.matchId || d.payload.matchId === st.matchId || !d.payload.matchId) showResult(d.payload); return; }
  if (d.type === 'game_start' && d.payload?.mode === 'mathfront') {
    const q = d.payload;
    if (!q.serverAuthority) { fail('매스프론트 서버 업데이트가 필요합니다.'); return; }
    if (!Array.isArray(q.roster) || q.roster.length < 2 || q.roster.length > 8 || q.roster.length % 2) { fail('경기 명단을 받지 못했습니다. 룸에서 다시 시작해 주세요.'); return; }
    if (!q.roster.some(s => String(s.sid) === String(q.mySid)) || q.roster.some(s => !['blue', 'red'].includes(s.team))) { fail('내 참가 정보가 경기 명단과 맞지 않습니다. 룸을 새로고침해 주세요.'); return; }
    const startId = String(q.matchId || q.startedAt) + ':' + q.mySid;
    if (st.mode === 'online' && st.startId === startId) { if (Number.isFinite(Number(q.remainingMs))) st.endsAt = now() + Number(q.remainingMs); parent.postMessage({type: 'mf_ack', gameId: 'mathfront'}, '*'); return; }
    clearTimeout(readyTimer); st.startId = startId; startOnline(q);
    parent.postMessage({type: 'mf_ack', gameId: 'mathfront'}, '*');
    if (assetsReady) beginLive(); else setLoading('불러오는 중…');
    return;
  }
  if (d.type === 'mf_msg') { const m = d.msg || {}; if (st.mode === 'online') handle(m); }
});

// ------------------------------------------------------------------ assets
let assetsReady = false;
fetch('assets/runner.bin?v=20261219-city6').then(r => { if (!r.ok) throw new Error('runner'); return r.arrayBuffer(); }).then(buf => {
  R.loadCharacters(buf); assetsReady = true;
  if (st.mode === 'online') beginLive();
  else if (networkExpected) { /* waiting for the room */ }
  else if (autoPractice && embedded) { startSolo(); beginLive(); }
  else { showOverlay('MATHFRONT', '', '봇 연습 시작', true, true); }
}).catch(() => fail('캐릭터 데이터를 불러오지 못했습니다. 새로고침해 주세요.'));
applySettings();
if (networkExpected) setLoading('경기 연결 중…');
else if (autoPractice) { $('oTitle').textContent = 'MATHFRONT · 연습'; }
if (embedded) setTimeout(requestRoomStart, 0);

// ------------------------------------------------------------------ per-frame update
function updateMe(dt, t) {
  if (freeLook && edgeX) lookBy(edgeX * dt * 900, 0);
  const w = W[me.weaponId];
  if (me.alive) {
    movement(dt, t);
    // ADS
    me.ads = (w.scope ? me.zoom > 0 && t > (me.rescopeAt || 0) : adsHeld || adsToggle) && !me.reloadUntil && me.equipT > .9 && !me.par;
    me.adsT = clamp(me.adsT + (me.ads ? dt * (w.scope ? 16 : 7) : -dt * (w.scope ? 30 : 9)), 0, 1);
    reloadSound(t);
    if (me.reloadUntil && t >= me.reloadUntil) { me.reloadUntil = 0; me.ammo = w.mag; me.spray = 0; }
    const held = triggerHeld || touch.fire;
    if (!held) me.semiLock = false;
    if ((held || t - clickAt < 250) && st.live) {
      // Pulling the trigger drops sprint; the gun needs a moment to come up.
      me.sprintLock = t + 280;
      if (me.sprintT < .35 && (w.delay < 300 || !me.semiLock)) { const ready = me.nextFire; fire(t); if (me.nextFire !== ready) { clickAt = 0; me.semiLock = w.delay >= 300; } }
    }
    me.sprintT = clamp(me.sprintT + (me.sprint && Math.hypot(me.vx, me.vz) > 4.8 ? dt * 6 : -dt * 9), 0, 1);
    me.equipT = Math.min(1, me.equipT + dt * 2.4);
    // capture quiz trigger
    const z = flagZone();
    if (z && st.flags[z] !== me.team && !quiz && !captureWait && t > me.quizCooldown) { me.quizCooldown = t + 1500; send({kind: 'quiz_request', state: stateMsg(), purpose: 'capture', flag: z}); }
    if (quiz && quiz.purpose === 'capture' && z !== quiz.flag) { quiz = null; $('quiz').classList.add('hidden'); }
    if (captureWait && t - captureWait.at > 3000) captureWait = null;
    sendState(t);
  } else {
    me.deathCam = Math.min(1, me.deathCam + dt * 1.8);
    if (t >= me.respawnAt && t > me.respawnReq) { me.respawnReq = t + 1000; send({kind: 'respawn', flag: me.spawnSel, requestId: 'r' + me.lifeSeq + ':' + Math.floor(t)}); }
  }
  // recoil recovery
  const recovering = t - me.lastShot > W[me.weaponId].delay * 1.3;
  const k = Math.exp(-dt * (recovering ? 9 : 1.4));
  me.punchP *= k; me.punchY *= k;
  if (recovering && t - me.lastShot > 400) me.spray = Math.max(0, me.spray - dt * 12);
  me.kick *= Math.exp(-dt * 13); me.muzzle = Math.max(0, me.muzzle - dt); me.landT = Math.max(0, me.landT - dt * 3); me.throwT = Math.max(0, me.throwT - dt * 1.9);
  me.swayX *= Math.exp(-dt * 8); me.swayY *= Math.exp(-dt * 8); me.flash = Math.max(0, me.flash - dt * .9); me.hurtT = Math.max(0, me.hurtT - dt); me.shake = Math.max(0, (me.shake || 0) - dt * 1.5);
  const targetFov = (me.ads ? (w.scope ? SCOPE_FOV[me.zoom] : w.zoom) * Math.PI / 180 : (72 + me.sprintT * 6 + (me.slideT > 0 || me.wall ? 5 : 0)) * Math.PI / 180);
  me.fov += (targetFov - me.fov) * Math.min(1, dt * (w.scope ? 30 : 14));
  const sp = Math.hypot(me.vx, me.vz); me.bob += dt * sp * 1.9 * (me.onGround || me.wall ? 1 : 0);
}
function sampleActor(a, t) {
  if (st.mode === 'solo') {
    const e = st.engine.actors.get(a.sid); if (!e) return;
    a.x = e.x; a.y = e.y; a.z = e.z; a.yaw = e.yaw; a.pitch = e.pitch || 0; a.crouch = e.crouch; a.eyeHeight = e.eyeHeight; a.vx = e.ai ? e.tvx || 0 : e.vx || 0; a.vz = e.ai ? e.tvz || 0 : e.vz || 0; a.weaponId = e.weaponId; a.act = e.act | 0; a.vy = 0;
    return;
  }
  const b = a.buf; if (!b.length) return;
  const rt = t - 110;
  let i = b.length - 1; while (i > 0 && b[i - 1].t > rt) i--;
  const s1 = b[i], s0 = i > 0 ? b[i - 1] : s1;
  if (rt >= s1.t) { const ex = Math.min(.15, (rt - s1.t) / 1000); a.x = s1.x + s1.vx * ex; a.z = s1.z + s1.vz * ex; a.y = s1.y; a.yaw = s1.yaw; a.pitch = s1.pitch; a.crouch = s1.crouch; a.eyeHeight = s1.eyeHeight; a.vx = s1.vx; a.vz = s1.vz; a.act = s1.act; return; }
  const f = s1.t === s0.t ? 1 : clamp((rt - s0.t) / (s1.t - s0.t), 0, 1);
  a.x = s0.x + (s1.x - s0.x) * f; a.y = s0.y + (s1.y - s0.y) * f; a.z = s0.z + (s1.z - s0.z) * f;
  a.yaw = s0.yaw + wrap(s1.yaw - s0.yaw) * f; a.pitch = s0.pitch + (s1.pitch - s0.pitch) * f; a.crouch = f < .5 ? s0.crouch : s1.crouch; a.act = f < .5 ? s0.act : s1.act; a.eyeHeight = s0.eyeHeight + (s1.eyeHeight - s0.eyeHeight) * f;
  const dtS = (s1.t - s0.t) / 1000; if (dtS > .01) { a.vx = (s1.x - s0.x) / dtS; a.vz = (s1.z - s0.z) / dtS; }
}
function updateActors(dt, t) {
  for (const a of actors.values()) {
    if (a.alive) sampleActor(a, t);
    if (!a.ch) a.ch = R.createCharacter(actors.size > 1 ? [...actors.keys()].indexOf(a.sid) : 0);
    const speed = Math.hypot(a.vx, a.vz), feet = a.y - a.eyeHeight;
    a.floor = G.supportFloor(a.x, a.z, feet + .3); const air = a.alive && feet - a.floor > .35;
    a.vyS = (a.vyS || 0) + ((a.alive && a.feetWas != null ? (feet - a.feetWas) / Math.max(dt, .004) : 0) - (a.vyS || 0)) * Math.min(1, dt * 18); a.feetWas = feet;
    const act = a.act === 1 ? 'slide' : a.act === 2 ? 'climb' : a.act === 3 || a.act === 4 ? 'wall' : a.act === 5 ? 'roll' : a.act === 6 ? 'scale' : null;
    a.seen = R.sees(a.x, a.y - .7, a.z, 3); a.poseDt = (a.poseDt || 0) + dt; a.poseSkip = a.seen ? 0 : ((a.poseSkip || 0) + 1) % 4;
    if (!a.poseSkip) { R.animate(a.ch, a.poseDt, {act, wallSide: a.act === 4 ? -1 : 1, vy: a.vyS, sprint: speed > 5, weapon: W[a.weaponId]?.key || 'rifle', speed, moveAngle: wrap(Math.atan2(-a.vx, -a.vz) - a.yaw), crouch: a.crouch, air, dead: !a.alive, aiming: t - a.lastFire < 1500 || speed < .3, hit: a.hitT > 0, pitch: a.pitch}); a.poseDt = 0; }
    a.hitT = Math.max(0, a.hitT - dt); a.muzzle = Math.max(0, a.muzzle - dt);
    if (a.alive) a.deadFor = 0; else a.deadFor = (a.deadFor || 0) + dt;
    // Enemy footsteps: running enemies are audible, walking ones are not.
    if (a.alive && (!air || a.act === 3 || a.act === 4) && speed > 3.2) { a.stepAcc += speed * dt; if (a.stepAcc > 2.3) { a.stepAcc = 0; play(air ? 'wall' : 'step', {x: a.x, z: a.z, vol: a.team === me.team ? .25 : .6, range: 28}); } }
    if (a.alive && a.act === 6) { a.stepAcc += dt * 6; if (a.stepAcc > 2.3) { a.stepAcc = 0; play('grab', {x: a.x, z: a.z, vol: a.team === me.team ? .35 : .8, range: 34}); } }
    // Spotting for the radar: visible enemies in front of me.
    if (a.alive && a.team !== me.team && me.alive && ((st.spottedCheck = (st.spottedCheck || 0) + 1) % 4 === 0)) {
      const dx = a.x - me.x, dz = a.z - me.z, d = Math.hypot(dx, dz), f = R.cam.fwd;
      if (d < 70 && (dx * f[0] + dz * f[2]) / (d || 1) > .5 && G.shotWallHit({x: me.x, y: me.y, z: me.z}, a.x, a.y - .3, a.z).type !== 'wall') st.spotted.set(a.sid, t + 1000);
    }
  }
}
const nadeBounce = p => play('bounce', {x: p.x, z: p.z, vol: .5, range: 30});
function updateFx(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) { const tr = tracers[i]; tr.t += dt; if (tr.t * tr.speed > tr.dist + 4) tracers.splice(i, 1); }
  for (let i = particles.length - 1; i >= 0; i--) { const p = particles[i]; p.t += dt; if (p.t >= p.life) { particles.splice(i, 1); continue; } p.vy -= (p.g || 0) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < .02 && p.g > 0) { p.y = .02; p.vy *= -.3; p.vx *= .5; p.vz *= .5; } }
  for (let i = nades.length - 1; i >= 0; i--) { const p = nades[i]; p.t += dt; if (p.t > 2.6) { nades.splice(i, 1); continue; } G.stepGrenade(p, dt, nadeBounce); }
  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i]; r.life -= dt; const nx = r.x + r.vx * dt, ny = r.y + r.vy * dt, nz = r.z + r.vz * dt;
    if (r.life <= 0 || G.shotWallHit(r, nx, ny, nz).type === 'wall' || ny < .05) { rockets.splice(i, 1); continue; }
    r.x = nx; r.y = ny; r.z = nz;
    if (particles.length < 380) particles.push({x: r.x, y: r.y, z: r.z, vx: (Math.random() - .5) * .3, vy: .3, vz: (Math.random() - .5) * .3, t: 0, life: .9, size: .25, c: [.55, .53, .5, .4], g: 0, grow: 1});
  }
  for (let i = smokes.length - 1; i >= 0; i--) { const s = smokes[i]; s.t += dt; if (s.t > s.life) smokes.splice(i, 1); }
}
function drawFx(R) {
  const t = now();
  for (const tr of tracers) {
    const head = Math.min(tr.dist, tr.t * tr.speed), tail = Math.max(0, head - (tr.mine ? 7 : 5)); if (head <= tail) continue;
    R.beam([tr.x + tr.dx * tail, tr.y + tr.dy * tail, tr.z + tr.dz * tail], [tr.x + tr.dx * head, tr.y + tr.dy * head, tr.z + tr.dz * head], tr.mine ? .012 : .018, [1, .82, .45, 0]);
  }
  for (const p of particles) { const k = 1 - p.t / p.life, s = p.size * (1 + (p.grow || 0) * p.t); R.billboard(p.x, p.y, p.z, s, [p.c[0] * (p.c[3] || 1) * k, p.c[1] * (p.c[3] || 1) * k, p.c[2] * (p.c[3] || 1) * k, p.c[3] * k]); }
  for (const s of smokes) {
    const grow = Math.min(1, s.t / 1.2), fade = Math.min(1, (s.life - s.t) / 2.5);
    for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + s.t * .05, r = (i % 3) * 1.6 * grow; const al = .55 * fade; R.billboard(s.x + Math.cos(a) * r, s.y + .9 + (i % 4) * .7 * grow, s.z + Math.sin(a) * r, 2.6 * grow + .4, [.72 * al, .72 * al, .7 * al, al]); }
  }
  for (const r of rockets) R.billboard(r.x, r.y, r.z, .22, [1, .7, .3, 0]);
  // remote muzzle flashes + blob shadows
  for (const a of actors.values()) {
    if (a.deadFor > 5) continue;
    R.ground(a.x, a.floor + .03, a.z, .55, [0, 0, 0, .32]);
    if (a.muzzle > 0 && a.alive) { const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw); R.billboard(a.x + fx * .75 + fz * -.12, a.y - .32, a.z + fz * .75 - fx * -.12, .16, [1, .7, .3, 0]); }
  }
  // capture zones
  for (const f of ['A', 'B', 'C']) { const p = C.FLAG_POS[f], o = st.flags[f], c = o === 'blue' ? [.15, .4, .9] : o === 'red' ? [.9, .25, .15] : [.9, .85, .7]; const pulse = .12 + Math.sin(t / 300) * .03; R.ground(p.x, .03, p.z, 3.6, [c[0] * pulse, c[1] * pulse, c[2] * pulse, 0]); }
}
function sceneProps(t) {
  const props = [];
  for (const f of ['A', 'B', 'C']) {
    const p = C.FLAG_POS[f], o = st.flags[f], col = o === 'blue' ? [.25, .45, .85] : o === 'red' ? [.85, .25, .18] : [.9, .9, .88];
    props.push({kind: 'box', x: p.x + 2.6, y: 2.4, z: p.z - 2.6, sx: .09, sy: 4.8, sz: .09, color: [.75, .75, .72]});
    props.push({kind: 'cloth', x: p.x + 2.6, y: 3.7, z: p.z - 2.6, yaw: t / 4000, color: col});
  }
  st.crates.forEach(c => {
    props.push({kind: 'box', x: c.x, y: .35, z: c.z, sx: .95, sy: .7, sz: .7, color: c.ready ? [.42, .48, .3] : [.28, .3, .22]});
    props.push({kind: 'box', x: c.x, y: .72, z: c.z, sx: 1, sy: .05, sz: .75, color: [.3, .34, .22]});
    if (c.ready) props.push({kind: 'weapon', weapon: W[c.weapon].key, x: c.x, y: 1.15 + Math.sin(t / 400 + c.x) * .06, z: c.z, yaw: t / 900});
  });
  G.healthPacks.forEach((h, i) => {
    if (st.heals[i] > 0) return; const y = .3 + Math.sin(t / 350 + i) * .05;
    props.push({kind: 'box', x: h.x, y, z: h.z, sx: .55, sy: .32, sz: .4, color: [.95, .95, .92]});
    props.push({kind: 'box', x: h.x, y: y + .17, z: h.z, sx: .36, sy: .03, sz: .1, color: [.85, .1, .08], emit: .5});
    props.push({kind: 'box', x: h.x, y: y + .17, z: h.z, sx: .1, sy: .03, sz: .28, color: [.85, .1, .08], emit: .5});
  });
  for (const n of nades) props.push({kind: 'box', x: n.x, y: n.y, z: n.z, sx: .13, sy: .16, sz: .13, color: n.type === 1 ? [.6, .6, .6] : n.type === 2 ? [.85, .85, .7] : [.25, .32, .2]});
  for (const r of rockets) props.push({kind: 'box', x: r.x, y: r.y, z: r.z, sx: .12, sy: .12, sz: .12, color: [.3, .35, .25]});
  return props;
}
function drawTags() {
  for (const a of actors.values()) {
    if (a.team !== me.team) continue;
    if (!a.tag) { const el = document.createElement('div'), name = document.createElement('b'), hp = document.createElement('i'); el.className = a.team; name.textContent = a.nick; hp.append(document.createElement('u')); el.append(name, hp); tagsEl.append(el); a.tag = el; a.tagHp = hp.firstChild; }
    const p = st.live && a.alive ? R.project(a.x, a.y + .45, a.z) : null, on = !!p && Math.abs(p[0]) <= 1 && Math.abs(p[1]) <= 1;
    put(a.tag, 'display', on ? 'block' : 'none'); if (!on) continue;
    put(a.tag, 'transform', `translate(${((p[0] + 1) / 2 * innerWidth).toFixed(1)}px,${((1 - p[1]) / 2 * innerHeight).toFixed(1)}px)`);
    put(a.tag, 'opacity', Math.hypot(a.x - me.x, a.z - me.z) > 40 ? .55 : .9); put(a.tagHp, 'width', Math.max(0, a.hp) + '%');
  }
}

// ------------------------------------------------------------------ main loop
// Native resolution up to FHD-class pixel counts: never below FHD on an FHD screen, never
// above it on 4K so low-end GPUs keep 60 fps.
function resize() {
  const dpr = window.devicePixelRatio || 1; let w = innerWidth * dpr, h = innerHeight * dpr;
  const cap = 1920 * 1200, k = Math.min(1, Math.sqrt(cap / (w * h)));
  R.resize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
}
let last = now(), frames = 0, fpsT = 0, fps = 0, slow = 0, radarT = 0, raf = 0;
function loop(t) {
  if (disposed) return;
  raf = requestAnimationFrame(loop);
  const real = Math.max(.001, (t - last) / 1000), dt = Math.min(.05, real); last = t;
  resize();
  if (st.mode === 'solo' && !st.paused && !st.over && assetsReady) {
    st.clock += dt * 1000; st.engine.step(st.clock); soloFlush();
    const e = st.engine;
    if (Math.max(e.scores.blue, e.scores.red) >= 50 || st.clock >= e.start + Lib.MATCH_MS) showResult({scores: {...e.scores}, reason: Math.max(e.scores.blue, e.scores.red) >= 50 ? 'score' : 'timeout'});
  }
  const live = st.live && !st.paused && !st.over;
  if (live || st.mode === 'online') {
    let rem = dt; while (rem > 1e-6) { const s = Math.min(rem, 1 / 60); updateMe(s, t); rem -= s; }
  }
  if (assetsReady) updateActors(dt, t);
  updateFx(dt);
  // camera
  const w = W[me.weaponId], shake = me.shake || 0;
  let camY = me.y - me.landT * .08 + (me.onGround ? Math.sin(me.bob * 2) * .012 : 0);
  let camPitch = me.pitch + me.punchP * .5 + me.kick * .006 - Math.sin(me.parT * Math.PI) * .05, roll = me.roll;
  if (!me.alive) { const k = me.deathCam; camY = me.y - (me.y - .35) * k; roll = .5 * k; camPitch = me.pitch * (1 - k) - .15 * k; }
  if (!st.live) {
    // Menu / waiting: slow fly-around above the town instead of staring at the spawn wall.
    const a = t * .00004;
    R.setCamera({x: Math.sin(a) * 30, y: 17, z: Math.cos(a) * 38, yaw: a, pitch: -.38, roll: 0, fov: 1.2});
  } else R.setCamera({x: me.x + (Math.random() - .5) * shake * .1, y: camY + (Math.random() - .5) * shake * .1, z: me.z, yaw: me.yaw - me.punchY * .5, pitch: camPitch, roll, fov: me.fov});
  const scoped = isScoped();
  const chars = [];
  for (const a of actors.values()) if (a.ch && a.deadFor < 5) chars.push({ch: a.ch, x: a.x, y: a.y - a.eyeHeight - (a.deadFor > 3.5 ? (a.deadFor - 3.5) * .6 : 0), z: a.z, yaw: a.yaw, team: a.team, visible: R.sees(a.x, a.y - .7, a.z, 2.5), weapon: W[a.weaponId]?.key || 'rifle', flash: a.hitT > 0});
  // Reloading turns the gun's underside towards the player so the left hand can be seen feeding it.
  const reloadP = reloadPart(t), dip = reloadP > 0 ? Math.min(1, reloadP * 7, (1 - reloadP) * 6) : 0, tilt = dip * dip * (3 - 2 * dip), put1 = me.parT * (me.parTall ? 3.2 : 1);
  const par = me.par, along = me.wall ? -Math.sin(me.yaw) * me.wall.dx - Math.cos(me.yaw) * me.wall.dz : 0, climbA = par ? Math.min(1, par.t / par.up) : 0;
  const ads = me.adsT * (w.scope ? 0 : 1), sp = Math.min(1, Math.hypot(me.vx, me.vz) / 5);
  // CS-style viewmodel: the gun always sits low in the right corner, stock off-screen, muzzle pointing at
  // the crosshair. Aiming zooms the view and only steadies the gun, so nothing ever covers the target.
  const free = 1 - ads * .85, e = ads * ads * (3 - 2 * ads);
  const aimUp = Math.atan((.25 - R.vmInfo(w.key).mouth) * Math.sin(.13) / .22);
  const vm = {visible: assetsReady && me.alive && !scoped, team: me.team, weapon: w.key, fov: .95,
    x: .22 - e * .02 + (Math.sin(me.bob) * .01 * sp - me.swayX) * free - me.sprintT * .04,
    y: -.25 - e * .012 - (Math.abs(Math.cos(me.bob)) * .01 * sp - me.swayY) * free + tilt * .035 - (1 - me.equipT) * .25 - me.landT * .025 - me.sprintT * .015 - put1 * .16,
    z: GUN_Z[w.key] + me.kick * .035 + (w.rocket ? tilt * .2 : 0), yaw: .13 + me.sprintT * .42, pitch: aimUp + me.kick * .05 * free + tilt * .3 - (1 - me.equipT) * .6 - me.sprintT * .06 - me.parT * .5, roll: -tilt * .5 + me.sprintT * .2 + me.parT * .3 - me.roll * .6, flash: me.muzzle > 0 ? 1 : 0,
    hands: {reload: reloadP, throwT: me.throwT, vault: par ? par.t : null, tall: !!(par && par.tall), up: par ? Math.max(0, (par.t - par.up) / (1 - par.up)) : 0, pull: par && par.tall ? climbA * par.pulls : 0, wall: me.wall && me.wall.side < 0 ? along : 0, bob: me.bob}};
  R.render({dt, characters: chars, props: sceneProps(t), fx: drawFx, viewmodel: vm});
  if (st.live) { hudFrame(t); if (t - radarT > 66) { radarT = t; drawRadar(t); } }
  drawTags();
  frames++; fpsT += real;
  if (fpsT >= .5) {
    fps = frames / fpsT; frames = 0; fpsT = 0;
    // Below 60 for two seconds in a match: switch to the cheaper shading for good. Resolution never changes.
    slow = live && fps < 56 ? slow + 1 : 0; if (slow >= 4) R.lite = true;
    if (perfOn) { hud.perf.style.display = 'block'; hud.perf.textContent = `FPS ${fps.toFixed(0)}\nRES ${canvas.width}x${canvas.height}\nDRAW ${R.stats.draws}${R.lite ? ' LITE' : ''}\nPOS ${me.x.toFixed(1)},${me.y.toFixed(2)},${me.z.toFixed(1)}`; } }
}
raf = requestAnimationFrame(loop);
document.addEventListener('visibilitychange', () => { if (document.hidden && st.mode === 'solo' && st.live && !st.over) showPause(); });
function dispose() {
  if (disposed) return; disposed = true; cancelAnimationFrame(raf); clearTimeout(readyTimer);
  if (document.pointerLockElement) document.exitPointerLock();
  audio.ctx?.close?.().catch?.(() => {}); R.dispose();
}
window.__mathfront = {st, me, actors, R, G};
})();
