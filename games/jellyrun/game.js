// JELLY RUN client: three.js rendering, local physics for the own jelly (and practice bots),
// HUD, synth sound and the room bridge. Rules and courses live in course.js (shared with the worker).
(() => {
'use strict';
const J = window.JellyCore, $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const embedded = window.parent !== window;
const networkExpected = query.get('embed') === '1' && query.get('practice') !== '1';
const autoPractice = query.get('practice') === '1';
const level = ['low', 'mid', 'high'].includes(query.get('cpu')) ? query.get('cpu') : 'mid';
const COLORS = [0xff5f8f, 0x4fc3ff, 0xffc93c, 0x5fdc8f, 0xa77bff, 0xff8a4f, 0x45e0d6, 0xff7ad9];
const BOT_NAMES = ['말랑봇', '탱글봇', '쫀득봇', '보들봇', '몰캉봇', '푸딩봇', '젤봇'];
const nowMs = () => performance.now();

function fail(msg) { $('loading').style.display = 'grid'; $('loading').textContent = msg; if (networkExpected && embedded) parent.postMessage({type: 'jr_boot_error', gameId: 'jellyrun', message: String(msg)}, '*'); }
if (!J || !window.THREE) { fail('게임 데이터를 불러오지 못했습니다. 새로고침해 주세요.'); return; }

// ------------------------------------------------------------------ renderer
const renderer = new THREE.WebGLRenderer({antialias: true, powerPreference: 'high-performance'});
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa8e0ff);
scene.fog = new THREE.Fog(0xc4ecff, 70, 230);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 400);
scene.add(new THREE.HemisphereLight(0xffffff, 0xc59bd8, 1.05));
const sun = new THREE.DirectionalLight(0xffffff, 1.35); sun.position.set(18, 40, -12); scene.add(sun);
function resize() {
  const w = innerWidth, h = innerHeight;
  // FHD target: render up to 1920 px wide, never above the device pixel ratio.
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, Math.max(1, 1920 / Math.max(w, 1))));
  renderer.setSize(w, h, false); camera.aspect = w / Math.max(h, 1); camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// sky decor: floating candy shapes far away (static, built once)
(() => {
  const g = new THREE.Group(), r = J.rng(99), mats = COLORS.map(c => new THREE.MeshLambertMaterial({color: c}));
  const torus = new THREE.TorusGeometry(3, 1.2, 8, 18), ball = new THREE.SphereGeometry(2.4, 12, 10);
  for (let i = 0; i < 26; i++) {
    const m = new THREE.Mesh(i % 2 ? torus : ball, mats[i % mats.length]), a = r() * Math.PI * 2, d = 90 + r() * 60;
    m.position.set(Math.cos(a) * d, -14 + r() * 50, 70 + Math.sin(a) * d); m.rotation.set(r() * 3, r() * 3, 0); g.add(m);
  }
  scene.add(g);
})();

// ------------------------------------------------------------------ course meshes
const courseGroup = new THREE.Group(); scene.add(courseGroup);
let dyn = {sliders: [], spinners: [], balls: [], crown: null};
const shade = (c, k) => new THREE.Color(c).multiplyScalar(k);
function disposeGroup(g) { g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); }); g.clear(); }
function checkerTex(a, b, n) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { x.fillStyle = (i + j) % 2 ? a : b; x.fillRect(i * 64 / n, j * 64 / n, 64 / n, 64 / n); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.NearestFilter; return t; }
function buildCourseMeshes(C) {
  disposeGroup(courseGroup); dyn = {sliders: [], spinners: [], balls: [], crown: null};
  for (const b of C.boxes) {
    const top = new THREE.MeshLambertMaterial({color: b.col}), side = new THREE.MeshLambertMaterial({color: shade(b.col, 0.78)});
    const m = new THREE.Mesh(new THREE.BoxGeometry(b.hx * 2, b.hy * 2, b.hz * 2), [side, side, top, side, side, side]);
    m.position.set(b.x, b.y, b.z); courseGroup.add(m);
    if (b.move) dyn.sliders.push({b, m});
  }
  for (const c of C.cyls) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(c.r, c.r * (c.floor ? 0.92 : 1), c.y1 - c.y0, c.floor ? 48 : 14), [new THREE.MeshLambertMaterial({color: shade(c.col, 0.8)}), new THREE.MeshLambertMaterial({color: c.col}), new THREE.MeshLambertMaterial({color: shade(c.col, 0.7)})]);
    m.position.set(c.x, (c.y0 + c.y1) / 2, c.z); courseGroup.add(m);
    if (c.floor) { const ring = new THREE.Mesh(new THREE.TorusGeometry(c.r - 0.25, 0.18, 6, 64), new THREE.MeshLambertMaterial({color: 0xffffff})); ring.rotation.x = Math.PI / 2; ring.position.set(c.x, c.y1 + 0.02, c.z); courseGroup.add(ring); }
  }
  for (const s of C.spinners) {
    const g = new THREE.Group(), h = s.y1 - s.y0;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(s.len * 2, h, 0.42), new THREE.MeshLambertMaterial({color: s.col}));
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(s.len * 2 + 0.02, h * 0.3, 0.44), new THREE.MeshLambertMaterial({color: 0xffffff}));
    g.add(bar, stripe); g.position.set(s.x, (s.y0 + s.y1) / 2, s.z);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, s.y1 + 0.2, 16), new THREE.MeshLambertMaterial({color: 0xffffff})); hub.position.set(s.x, (s.y1 + 0.2) / 2 - 0.1 + (s.y0 > 3 ? s.y0 - 0.12 : 0) * 0.5, s.z);
    if (s.y0 > 3) { hub.scale.y = 0.5; hub.position.y = s.y0 + (s.y1 - s.y0) / 2; }
    courseGroup.add(g, hub); dyn.spinners.push({s, g});
  }
  const ballGeo = new THREE.SphereGeometry(1, 18, 12);
  for (const b of C.balls) { const m = new THREE.Mesh(ballGeo, new THREE.MeshLambertMaterial({color: b.col})); m.scale.setScalar(b.r); const band = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.12, 6, 20), new THREE.MeshLambertMaterial({color: 0xffffff})); band.rotation.y = Math.PI / 2; m.add(band); courseGroup.add(m); dyn.balls.push({b, m}); }
  for (const d of C.decor) {
    if (d.kind === 'goo') { const m = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshLambertMaterial({color: 0xff86d0, emissive: 0x6b1f55})); m.rotation.x = -Math.PI / 2; m.position.set(0, d.y, 70); courseGroup.add(m); }
    if (d.kind === 'arch') {
      const tex = checkerTex('#222', '#fff', 8); tex.repeat.set(6, 1);
      const mat = new THREE.MeshLambertMaterial({color: 0xff5f8f});
      for (const x of [-9.4, 9.4]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 7, 12), mat); p.position.set(x, d.y + 3.5, d.z); courseGroup.add(p); }
      const top = new THREE.Mesh(new THREE.BoxGeometry(19.8, 1.4, 0.6), new THREE.MeshLambertMaterial({map: tex})); top.position.set(0, d.y + 6.8, d.z); courseGroup.add(top);
      const line = new THREE.Mesh(new THREE.PlaneGeometry(18, 1.2), new THREE.MeshLambertMaterial({map: checkerTex('#222', '#fff', 8)})); line.material.map.repeat.set(9, 0.6); line.rotation.x = -Math.PI / 2; line.position.set(0, d.y + 0.02, d.z); courseGroup.add(line);
    }
  }
  for (const cp of C.checkpoints.slice(1)) { const m = new THREE.Mesh(new THREE.PlaneGeometry(17, 0.5), new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.55})); m.rotation.x = -Math.PI / 2; m.position.set(0, cp.y + 0.03, cp.z); courseGroup.add(m); }
  if (C.crown) {
    const g = new THREE.Group(), gold = new THREE.MeshLambertMaterial({color: 0xffd23f, emissive: 0x6b4a00});
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 0.55, 10, 1, true), gold); g.add(base);
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2, c = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 6), gold); c.position.set(Math.cos(a) * 0.72, 0.5, Math.sin(a) * 0.72); g.add(c); const gem = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshLambertMaterial({color: COLORS[i]})); gem.position.set(Math.cos(a) * 0.82, 0, Math.sin(a) * 0.82); g.add(gem); }
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.6, 0.8, 20), new THREE.MeshLambertMaterial({color: 0xffffff})); ped.position.set(C.crown.x, C.crown.y + 0.4, C.crown.z); courseGroup.add(ped);
    g.position.set(C.crown.x, C.crown.y + 2.1, C.crown.z); courseGroup.add(g); dyn.crown = g;
  }
}
function updateCourse(t) {
  for (const {b, m} of dyn.sliders) { const o = J.moveOff(b, t); m.position.set(b.x + o.x, b.y, b.z + o.z); }
  for (const {s, g} of dyn.spinners) g.rotation.y = -J.spinAngle(s, t);
  for (const {b, m} of dyn.balls) { const q = st.C && J.ballPos(st.C, b, t); if (!q) { m.visible = false; continue; } m.visible = true; m.position.set(q.x, q.y, q.z); m.rotation.x = -q.roll; }
  if (dyn.crown) { dyn.crown.rotation.y = t * 1.4; dyn.crown.position.y = st.C.crown.y + 2.1 + Math.sin(t * 2.5) * 0.18; }
}
function groundBelow(x, z, y) {
  let best = -50; const C = st.C; if (!C) return best; const t = roundT();
  for (const b of C.boxes) { const o = J.moveOff(b, t), top = b.y + b.hy; if (top <= y + 0.15 && top > best && Math.abs(x - b.x - o.x) <= b.hx && Math.abs(z - b.z - o.z) <= b.hz) best = top; }
  for (const c of C.cyls) if (c.y1 <= y + 0.15 && c.y1 > best && Math.hypot(x - c.x, z - c.z) <= c.r) best = c.y1;
  return best;
}

// ------------------------------------------------------------------ jelly characters
const shadowGeo = new THREE.CircleGeometry(0.5, 16), shadowMat = new THREE.MeshBasicMaterial({color: 0x3a1a40, transparent: true, opacity: 0.28, depthWrite: false});
const bodyGeo = new THREE.CapsuleGeometry(0.46, 0.33, 6, 14), eyeGeo = new THREE.SphereGeometry(0.13, 10, 8), pupilGeo = new THREE.SphereGeometry(0.065, 8, 6), footGeo = new THREE.SphereGeometry(0.17, 8, 6), antGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.32, 6), bobGeo = new THREE.SphereGeometry(0.11, 8, 6);
const whiteMat = new THREE.MeshLambertMaterial({color: 0xffffff}), darkMat = new THREE.MeshLambertMaterial({color: 0x2a1530});
function nameSprite(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.font = '900 30px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 7; x.strokeStyle = '#3a1a40'; x.strokeText(text, 128, 32); x.fillStyle = '#' + color.toString(16).padStart(6, '0'); x.fillText(text, 128, 32);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({map: new THREE.CanvasTexture(c), depthTest: false, transparent: true})); s.scale.set(2.4, 0.6, 1); s.renderOrder = 5; return s;
}
function makeJelly(color, nick, showName) {
  const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
  const mat = new THREE.MeshLambertMaterial({color}), light = new THREE.MeshLambertMaterial({color: shade(color, 1.25)});
  const body = new THREE.Mesh(bodyGeo, mat); body.position.y = 0.63; inner.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 8), light); belly.scale.set(1, 1.1, 0.5); belly.position.set(0, 0.5, 0.27); inner.add(belly);
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(eyeGeo, whiteMat); e.position.set(sx * 0.17, 0.88, 0.37); e.scale.z = 0.7; inner.add(e); const p = new THREE.Mesh(pupilGeo, darkMat); p.position.set(sx * 0.17, 0.88, 0.47); inner.add(p); }
  const ant = new THREE.Mesh(antGeo, mat); ant.position.set(0, 1.37, -0.05); ant.rotation.x = -0.25; inner.add(ant);
  const bob = new THREE.Mesh(bobGeo, light); bob.position.set(0, 1.53, -0.1); inner.add(bob);
  const feet = [-1, 1].map(sx => { const f = new THREE.Mesh(footGeo, mat); f.scale.set(1, 0.6, 1.3); f.position.set(sx * 0.2, 0.07, 0.04); inner.add(f); return f; });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat); shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
  let label = null; if (showName) { label = nameSprite(nick, color); label.position.y = 2.05; g.add(label); }
  scene.add(g);
  return {g, inner, feet, bob, shadow, label, phase: 0, squash: 0, lastAir: false};
}
function removeJelly(v) { if (!v) return; scene.remove(v.g); scene.remove(v.shadow); v.g.traverse(o => { if (o.material && o.material !== whiteMat && o.material !== darkMat) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } if (o.geometry && ![bodyGeo, eyeGeo, pupilGeo, footGeo, antGeo, bobGeo].includes(o.geometry)) o.geometry.dispose(); }); }
function poseJelly(v, x, y, z, yaw, anim, speed, dt, visible) {
  v.g.visible = v.shadow.visible = visible; if (!visible) return;
  v.g.position.set(x, y, z); v.g.rotation.y = yaw;
  const air = anim === 'j' || anim === 'd' || anim === 's';
  if (v.lastAir && !air) v.squash = 1; v.lastAir = air;
  v.squash = Math.max(0, v.squash - dt * 5);
  v.phase += dt * (anim === 'r' ? 13 * Math.min(1.3, 0.4 + speed / 8) : 3);
  const run = anim === 'r', sq = v.squash * 0.22, bounce = run ? Math.abs(Math.sin(v.phase)) * 0.08 : Math.sin(v.phase) * 0.015;
  v.inner.position.y = bounce; v.inner.scale.set(1 + sq, 1 - sq + (anim === 'j' ? 0.08 : 0), 1 + sq);
  const lean = anim === 'd' ? 1.25 : run ? 0.12 : 0; v.inner.rotation.x += (lean - v.inner.rotation.x) * Math.min(1, dt * 12);
  v.inner.rotation.z = anim === 's' ? Math.sin(v.phase * 3) * 0.5 : v.inner.rotation.z * 0.8;
  v.feet[0].position.z = 0.04 + (run ? Math.sin(v.phase) * 0.18 : 0); v.feet[1].position.z = 0.04 - (run ? Math.sin(v.phase) * 0.18 : 0);
  v.bob.position.x = Math.sin(v.phase * 0.5) * 0.05;
  const gy = groundBelow(x, z, y + 0.1), h = y - gy; v.shadow.visible = gy > -40 && h < 12;
  v.shadow.position.set(x, gy + 0.03, z); v.shadow.scale.setScalar(Math.max(0.35, 1 - h * 0.08));
}

// ------------------------------------------------------------------ sound (synth only)
let ac = null, master = null;
function audio() { if (ac) return ac; try { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination); } catch (_) { ac = null; } return ac; }
function tone(f, f2, dur, type, vol, delay) { const c = audio(); if (!c) return; const t = c.currentTime + (delay || 0), o = c.createOscillator(), g = c.createGain(); o.type = type || 'sine'; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.03); }
const SFX = {
  jump() { tone(320, 720, 0.16, 'sine', 0.18); },
  land() { tone(140, 70, 0.1, 'sine', 0.16); },
  dive() { tone(600, 180, 0.22, 'triangle', 0.14); },
  bonk() { tone(520, 160, 0.28, 'square', 0.1); tone(900, 300, 0.2, 'sine', 0.12, 0.03); },
  respawn() { tone(400, 900, 0.25, 'triangle', 0.14); },
  beep(hi) { tone(hi ? 988 : 523, 0, hi ? 0.45 : 0.18, 'square', 0.12); },
  qualify() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0, 0.22, 'triangle', 0.16, i * 0.08)); },
  elim() { tone(440, 110, 0.8, 'sawtooth', 0.12); },
  win() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0, 0.3, 'triangle', 0.16, i * 0.11)); },
};
addEventListener('pointerdown', () => { const c = audio(); if (c && c.state === 'suspended') c.resume(); }, {passive: true});
addEventListener('keydown', () => { const c = audio(); if (c && c.state === 'suspended') c.resume(); }, {passive: true});

// ------------------------------------------------------------------ state
const st = {
  mode: '', mySid: 'me', matchId: '', clockOff: 0, players: new Map(), round: null, C: null, roundIdx: -1, t0: 0,
  me: null, myAlive: true, done: false, sentFinish: false, spectate: '', lastSend: 0, winner: null, engine: null, bots: [], remotes: new Map(), views: new Map(),
};
const serverNow = () => nowMs() + st.clockOff;
const roundT = () => st.round ? (serverNow() - st.round.startAt) / 1000 : 0;
function send(m) {
  if (st.mode === 'practice') { if (st.engine) st.engine.input(st.mySid, m, nowMs()); }
  else if (st.mode === 'online') parent.postMessage({type: 'jr_msg', gameId: 'jellyrun', msg: {...m, matchId: st.matchId}}, '*');
}

// ------------------------------------------------------------------ input
const keys = new Set(); let jumpQ = false, diveQ = false, camYaw = 0, camPitch = 0.32, locked = false;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window; if (isTouch) document.body.classList.add('isTouch');
addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  if (e.repeat) return; keys.add(e.code);
  if (e.code === 'Space') jumpQ = true;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') diveQ = true;
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
renderer.domElement.addEventListener('click', () => { if (!isTouch && !locked && renderer.domElement.requestPointerLock) try { renderer.domElement.requestPointerLock(); } catch (_) {} if (spectating()) cycleSpectate(); });
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === renderer.domElement; });
let dragId = null, dragX = 0, dragY = 0;
addEventListener('mousemove', e => { if (locked) { camYaw -= e.movementX * 0.0026; camPitch = Math.max(-0.1, Math.min(0.95, camPitch + e.movementY * 0.002)); } });
renderer.domElement.addEventListener('pointerdown', e => { if (locked) return; if (e.pointerType === 'touch' && e.clientX < innerWidth * 0.42) return; dragId = e.pointerId; dragX = e.clientX; dragY = e.clientY; });
addEventListener('pointermove', e => { if (e.pointerId !== dragId) return; camYaw -= (e.clientX - dragX) * 0.006; camPitch = Math.max(-0.1, Math.min(0.95, camPitch + (e.clientY - dragY) * 0.004)); dragX = e.clientX; dragY = e.clientY; });
addEventListener('pointerup', e => { if (e.pointerId === dragId) dragId = null; });
// touch stick
const stickEl = $('stick'), knob = $('knob'); let stickId = null, sx = 0, sy = 0, stick = {x: 0, y: 0};
stickEl.addEventListener('pointerdown', e => { stickId = e.pointerId; const r = stickEl.getBoundingClientRect(); sx = r.left + r.width / 2; sy = r.top + r.height / 2; moveStick(e); e.preventDefault(); });
addEventListener('pointermove', e => { if (e.pointerId === stickId) moveStick(e); });
addEventListener('pointerup', e => { if (e.pointerId === stickId) { stickId = null; stick = {x: 0, y: 0}; knob.style.transform = ''; } });
function moveStick(e) { let dx = e.clientX - sx, dy = e.clientY - sy; const d = Math.hypot(dx, dy), m = 52; if (d > m) { dx *= m / d; dy *= m / d; } stick = {x: dx / m, y: dy / m}; knob.style.transform = `translate(${dx}px,${dy}px)`; }
$('bJump').addEventListener('pointerdown', e => { jumpQ = true; e.preventDefault(); });
$('bDive').addEventListener('pointerdown', e => { diveQ = true; e.preventDefault(); });
function readInput() {
  let f = 0, r = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) r += 1; if (keys.has('KeyA') || keys.has('ArrowLeft')) r -= 1;
  if (stickId != null) { f = -stick.y; r = stick.x; }
  const fx = Math.sin(camYaw), fz = Math.cos(camYaw), rx = -Math.cos(camYaw), rz = Math.sin(camYaw);
  const inp = {mx: fx * f + rx * r, mz: fz * f + rz * r, jump: jumpQ, dive: diveQ}; jumpQ = diveQ = false; return inp;
}

// ------------------------------------------------------------------ HUD
let bannerTimer = 0;
function banner(html, ms) { const b = $('banner'); b.innerHTML = html; b.classList.add('show'); clearTimeout(bannerTimer); if (ms) bannerTimer = setTimeout(() => b.classList.remove('show'), ms); }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function renderRoster() {
  const r = st.round, el = $('roster'); if (!r) { el.innerHTML = ''; return; }
  el.innerHTML = [...st.players.values()].filter(p => !p.left || r.participants.includes(p.sid)).map(p => `<div class="${!p.alive ? 'out' : r.qualified.includes(p.sid) ? 'ok' : ''}"><i style="background:#${COLORS[p.color].toString(16).padStart(6, '0')}"></i>${esc(p.nick)}${p.sid === st.mySid ? ' (나)' : ''}</div>`).join('');
}
function updateHud() {
  const r = st.round; if (!r) return;
  $('roundChip').textContent = `라운드 ${r.idx + 1}/${r.total} · ${r.name}`; $('goal').textContent = r.goal;
  const left = Math.max(0, (r.endsAt - serverNow()) / 1000), c = $('clock');
  c.textContent = r.ended ? '종료' : `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`; c.classList.toggle('warn', !r.ended && left <= 15);
  const alive = r.participants.filter(s => st.players.get(s)?.alive).length;
  $('count').textContent = r.type === 'race' ? `통과 ${r.qualified.length} / ${r.target}` : r.type === 'survive' ? `생존 ${alive}명` : `남은 ${alive}명`;
}

// ------------------------------------------------------------------ rounds and messages
function setPlayers(list) {
  for (const p of list) { const prev = st.players.get(p.sid); st.players.set(p.sid, {...prev, ...p}); }
  renderRoster();
}
function setupRound(r) {
  if (!r) return;
  st.clockOff = r.serverNow - nowMs();
  const same = st.round && st.round.idx === r.idx && st.round.seed === r.seed; st.round = r;
  if (same) { renderRoster(); return; }
  st.C = J.buildCourse(r.type, r.seed); buildCourseMeshes(st.C);
  st.sentFinish = false; st.done = false; st.spectate = '';
  const me = st.players.get(st.mySid), idx = r.participants.indexOf(st.mySid);
  st.myAlive = !!me && me.alive && idx >= 0;
  const sp = J.spawnPoint(st.C, Math.max(0, idx), r.participants.length);
  st.me = J.makeBody(sp.x, sp.y, sp.z, sp.yaw); camYaw = sp.yaw;
  for (const b of st.bots) { const i = r.participants.indexOf(b.sid); if (i >= 0) { const q = J.spawnPoint(st.C, i, r.participants.length, J.rng(i + 3)); b.body = J.makeBody(q.x, q.y, q.z, q.yaw); b.ai = {level, seed: i}; } }
  for (const rm of st.remotes.values()) rm.samples = [];
  scene.fog.far = r.type === 'survive' ? 140 : 230;
  renderRoster(); updateHud();
  banner(`${esc(r.name)}<small>${esc(r.goal)}</small>`, 2400);
  if (!st.myAlive) $('spec').style.display = 'block';
}
let lastCount = 99;
function handle(m) {
  if (!m || typeof m !== 'object') return;
  switch (m.kind) {
    case 'snap': setPlayers(m.players || []); if (m.round) setupRound(m.round); if (m.result) showWin(m.result.winnerSid, m.result.winnerNick); break;
    case 'round': setupRound(m.round); break;
    case 'pos': for (const [sid, x, y, z, yaw, a] of m.l || []) { if (sid === st.mySid) continue; let rm = st.remotes.get(sid); if (!rm) st.remotes.set(sid, rm = {samples: []}); rm.samples.push({at: nowMs(), x, y, z, yaw, a}); if (rm.samples.length > 6) rm.samples.shift(); } break;
    case 'qualified': if (st.round && !st.round.qualified.includes(m.sid)) st.round.qualified.push(m.sid); if (m.sid === st.mySid) { SFX.qualify(); banner(`통과!<small>${m.place}등으로 결승선 도착</small>`, 2600); st.done = true; } renderRoster(); break;
    case 'elim': { const p = st.players.get(m.sid); if (p) p.alive = false; if (st.round && !st.round.eliminated.includes(m.sid)) st.round.eliminated.push(m.sid); if (m.sid === st.mySid) { st.myAlive = false; SFX.elim(); banner('탈락…<small>다른 젤리를 응원하세요</small>', 2600); } renderRoster(); break; }
    case 'left': { const p = st.players.get(m.sid); if (p) { p.alive = false; p.left = true; } const v = st.views.get(m.sid); removeJelly(v); st.views.delete(m.sid); renderRoster(); break; }
    case 'round_end': {
      if (st.round) { st.round.ended = true; st.round.qualified = m.qualified.slice(); }
      for (const sid of m.eliminated || []) { const p = st.players.get(sid); if (p) p.alive = false; }
      for (const sid of m.qualified || []) { const p = st.players.get(sid); if (p) p.alive = true; }
      const mine = m.qualified.includes(st.mySid);
      if (st.round && st.round.participants.includes(st.mySid)) { if (!mine && st.myAlive) { SFX.elim(); } st.myAlive = mine; }
      if (m.type !== 'final' && m.qualified.length > 1) banner(mine ? '라운드 통과!<small>다음 라운드 준비</small>' : '라운드 종료<small>다음 라운드를 관전합니다</small>', 3800);
      renderRoster(); break;
    }
    case 'win': showWin(m.sid, m.nick); break;
  }
}
function showWin(sid, nick) {
  if (st.winner) return; st.winner = {sid, nick};
  const me = sid && sid === st.mySid;
  if (me) SFX.win(); else SFX.qualify();
  banner(me ? '👑 우승!<small>최후의 젤리가 되었습니다</small>' : sid ? `👑 ${esc(nick)} 우승!` : '경기 종료', 0);
  if (st.mode === 'practice' && embedded) setTimeout(() => parent.postMessage({type: 'jr_practice_over', gameId: 'jellyrun'}, '*'), 4200);
  if (st.mode === 'practice' && !embedded) setTimeout(() => { $('cardText').textContent = me ? '우승했어요! 다시 해볼까요?' : '다시 도전해 보세요!'; $('go').textContent = '다시 하기'; $('overlay').classList.add('show'); }, 3000);
}
function spectating() { return !st.myAlive || st.done; }
function cycleSpectate() {
  const r = st.round; if (!r) return; const list = r.participants.filter(s => s !== st.mySid && st.players.get(s)?.alive && !r.qualified.includes(s));
  const pool = list.length ? list : r.participants.filter(s => s !== st.mySid && st.players.get(s)?.alive);
  if (!pool.length) { st.spectate = ''; return; } const i = pool.indexOf(st.spectate); st.spectate = pool[(i + 1) % pool.length];
}

// ------------------------------------------------------------------ practice (local engine + bots)
function startPractice() {
  st.mode = 'practice'; st.mySid = 'me'; st.winner = null; st.clockOff = 0; st.round = null; st.roundIdx = -1;
  for (const v of st.views.values()) removeJelly(v); st.views.clear(); st.remotes.clear();
  const roster = [{sid: 'me', nick: '나'}].concat(BOT_NAMES.map((n, i) => ({sid: 'bot' + i, nick: n, bot: true})));
  st.bots = roster.slice(1).map(p => ({sid: p.sid, body: null, ai: null}));
  st.players.clear(); st.engine = new J.JellyEngine(roster, (Math.random() * 0xffffffff) >>> 0, nowMs());
  pumpEngine();
}
function pumpEngine() { if (!st.engine) return; st.engine.step(nowMs()); const ev = st.engine.events.splice(0); for (const e of ev) { if (e.kind === 'round') setPlayers(st.engine.snapshot(nowMs()).players); if (e.kind !== 'pos') handle(e); } }
const botRnd = J.rng(1234);
function stepBots(t, dt) {
  const r = st.round; if (!r || !st.engine) return;
  for (const b of st.bots) {
    const p = st.players.get(b.sid); if (!b.body || !p || !p.alive || !r.participants.includes(b.sid) || r.ended) continue;
    if (r.qualified.includes(b.sid)) { b.body.vx = b.body.vz = 0; continue; }
    const inp = t < 0 ? {mx: 0, mz: 0} : J.botInput(b.ai, b.body, st.C, t, botRnd);
    bumpBodies(b.body, b.sid);
    const res = J.stepBody(b.body, inp, st.C, t, dt, {low: 0.8, mid: 0.9, high: 0.97}[level]);
    if (res === 'fall') {
      if (st.C.killOnFall) { st.engine.input(b.sid, {kind: 'state', x: b.body.x, y: -20, z: b.body.z, yaw: 0}, nowMs()); st.engine.input(b.sid, {kind: 'fell'}, nowMs()); continue; }
      const cp = J.checkpointFor(st.C, b.body.best); const best = b.body.best; b.body = J.makeBody((botRnd() - 0.5) * 8, cp.y + 0.1, cp.z, 0); b.body.best = best;
    }
    b.body.ev = '';
    st.engine.input(b.sid, {kind: 'state', x: b.body.x, y: b.body.y, z: b.body.z, yaw: b.body.yaw}, nowMs());
    if (r.type === 'race' && b.body.z >= st.C.finishZ) st.engine.input(b.sid, {kind: 'finish'}, nowMs());
    if (r.type === 'final' && b.body.y > 11 && Math.hypot(b.body.x - st.C.crown.x, b.body.z - st.C.crown.z) < 1.7) st.engine.input(b.sid, {kind: 'crown'}, nowMs());
  }
}
function bumpBodies(body, sid) {
  const others = st.mode === 'practice' ? [st.me && st.myAlive && sid !== st.mySid ? st.me : null].concat(st.bots.filter(b => b.sid !== sid && b.body && st.players.get(b.sid)?.alive).map(b => b.body)) : [...st.remotes.entries()].filter(([s]) => st.players.get(s)?.alive).map(([, r]) => r.cur);
  for (const o of others) { if (!o || o === body) continue; const dx = body.x - o.x, dz = body.z - o.z, d = Math.hypot(dx, dz); if (d > 0.001 && d < 0.92 && Math.abs(body.y - o.y) < 1.1) { const k = (0.92 - d) / d * 0.5; body.x += dx * k; body.z += dz * k; } }
}

// ------------------------------------------------------------------ main loop
let last = nowMs(), lastCd = 99, wasGround = true, viewMe = null;
function myView() { if (!viewMe) { const p = st.players.get(st.mySid); viewMe = makeJelly(COLORS[p ? p.color : 0], '', false); } return viewMe; }
function anim(b) { return b.stun > 0 ? 's' : b.dive > 0 ? 'd' : !b.ground ? 'j' : Math.hypot(b.vx, b.vz) > 0.8 ? 'r' : 'i'; }
function frame() {
  requestAnimationFrame(frame);
  const n = nowMs(), dt = Math.min(0.05, (n - last) / 1000); last = n;
  if (st.mode === 'practice') pumpEngine();
  const r = st.round, t = roundT();
  if (r && st.C) {
    updateCourse(t);
    // countdown
    if (!r.ended && t < 0) { const c = Math.ceil(-t); if (c !== lastCd && c <= 3) { lastCd = c; SFX.beep(false); banner(String(c), 900); } }
    else if (lastCd !== 0 && t >= 0 && t < 1 && !r.ended) { lastCd = 0; SFX.beep(true); banner('GO!', 900); }
    if (t < 0 && lastCd === 0) lastCd = 99;
    // own body
    const me = st.me, playing = st.myAlive && !st.done && !r.ended && st.mode;
    if (me && st.myAlive) {
      const inp = playing && t >= 0 ? readInput() : (readInput(), {mx: 0, mz: 0});
      if (st.done) { inp.mx = inp.mz = 0; }
      bumpBodies(me, st.mySid);
      me.ev = '';
      const res = J.stepBody(me, inp, st.C, t, dt, 1);
      if (me.ev === 'jump') SFX.jump(); else if (me.ev === 'dive') SFX.dive(); else if (me.ev === 'bonk') SFX.bonk();
      if (me.ground && !wasGround && me.vy === 0) SFX.land(); wasGround = me.ground;
      if (res === 'fall') {
        if (st.C.killOnFall) { if (playing) { send({kind: 'state', x: me.x, y: -20, z: me.z, yaw: me.yaw}); send({kind: 'fell'}); } st.myAlive = false; banner('탈락…<small>다른 젤리를 응원하세요</small>', 2600); SFX.elim(); }
        else { const cp = J.checkpointFor(st.C, me.best), best = me.best; Object.assign(me, J.makeBody((Math.random() - 0.5) * 6, cp.y + 0.1, cp.z, 0), {best}); camYaw = 0; SFX.respawn(); }
      }
      if (playing && n - st.lastSend > 80) { st.lastSend = n; send({kind: 'state', x: +me.x.toFixed(2), y: +me.y.toFixed(2), z: +me.z.toFixed(2), yaw: +me.yaw.toFixed(2), a: anim(me)}); }
      if (playing && t >= 0 && r.type === 'race' && !st.sentFinish && me.z >= st.C.finishZ) { st.sentFinish = true; send({kind: 'state', x: me.x, y: me.y, z: me.z, yaw: me.yaw, a: 'r'}); send({kind: 'finish'}); }
      if (playing && t >= 0 && r.type === 'final' && !st.sentFinish && me.y > 11 && Math.hypot(me.x - st.C.crown.x, me.z - st.C.crown.z) < 1.7) { st.sentFinish = true; send({kind: 'state', x: me.x, y: me.y, z: me.z, yaw: me.yaw, a: 'j'}); send({kind: 'crown'}); }
    }
    if (st.mode === 'practice') stepBots(t, dt);
    // draw own jelly
    const v = myView(); poseJelly(v, me ? me.x : 0, me ? me.y : 0, me ? me.z : 0, me ? me.yaw : 0, me ? anim(me) : 'i', me ? Math.hypot(me.vx, me.vz) : 0, dt, !!me && st.myAlive && r.participants.includes(st.mySid));
    drawOthers(dt);
    updateCamera(dt);
    $('spec').style.display = spectating() && !st.winner ? 'block' : 'none';
    if (spectating()) { const p = st.players.get(st.spectate); $('spec').textContent = p ? `관전 중 · ${p.nick}  (클릭/터치로 전환)` : '관전 중'; }
  }
  updateHud();
  renderer.render(scene, camera);
}
function othersList() {
  const out = [];
  if (st.mode === 'practice') { for (const b of st.bots) if (b.body) out.push([b.sid, b.body.x, b.body.y, b.body.z, b.body.yaw, anim(b.body), Math.hypot(b.body.vx, b.body.vz)]); }
  else {
    const renderAt = nowMs() - 110;
    for (const [sid, rm] of st.remotes) {
      const s = rm.samples; if (!s.length) continue; let a = s[0], b = s[s.length - 1];
      for (let i = 0; i < s.length - 1; i++) if (s[i].at <= renderAt && s[i + 1].at >= renderAt) { a = s[i]; b = s[i + 1]; break; }
      const k = b.at > a.at ? Math.max(0, Math.min(1, (renderAt - a.at) / (b.at - a.at))) : 1, lerp = (u, w) => u + (w - u) * k;
      let dy = b.yaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const x = lerp(a.x, b.x), z = lerp(a.z, b.z), sp = rm.cur ? Math.hypot(x - rm.cur.x, z - rm.cur.z) / Math.max(0.001, 1 / 60) : 0;
      rm.cur = {x, y: lerp(a.y, b.y), z}; out.push([sid, x, rm.cur.y, z, a.yaw + dy * k, b.a || 'i', Math.min(10, sp)]);
    }
  }
  return out;
}
function drawOthers(dt) {
  const r = st.round, seen = new Set();
  for (const [sid, x, y, z, yaw, a, sp] of othersList()) {
    const p = st.players.get(sid); if (!p) continue; seen.add(sid);
    let v = st.views.get(sid); if (!v) { v = makeJelly(COLORS[p.color], p.nick, true); st.views.set(sid, v); }
    poseJelly(v, x, y, z, yaw, a, sp, dt, p.alive && !p.left && r.participants.includes(sid) && y > -30);
  }
  for (const [sid, v] of st.views) if (!seen.has(sid)) { v.g.visible = v.shadow.visible = false; }
}
const camPos = new THREE.Vector3(0, 6, -10), camLook = new THREE.Vector3();
function updateCamera(dt) {
  let tx = 0, ty = 0, tz = 0;
  if (spectating()) {
    if (!st.spectate || !st.players.get(st.spectate)?.alive) cycleSpectate();
    const o = othersList().find(e => e[0] === st.spectate);
    if (o) { tx = o[1]; ty = o[2]; tz = o[3]; } else if (st.me) { tx = st.me.x; ty = Math.max(0, st.me.y); tz = st.me.z; }
  } else if (st.me) { tx = st.me.x; ty = st.me.y; tz = st.me.z; }
  if (st.round && st.round.type === 'survive' && spectating() && !st.spectate) { tx = 0; ty = 0; tz = 0; }
  const dist = 8.2, wantX = tx - Math.sin(camYaw) * dist * Math.cos(camPitch), wantZ = tz - Math.cos(camYaw) * dist * Math.cos(camPitch), wantY = ty + 1.6 + Math.sin(camPitch) * dist;
  const k = 1 - Math.exp(-dt * 10);
  camPos.x += (wantX - camPos.x) * k; camPos.y += (Math.max(wantY, ty + 0.6) - camPos.y) * k; camPos.z += (wantZ - camPos.z) * k;
  camLook.set(tx, ty + 1.3, tz); camera.position.copy(camPos); camera.lookAt(camLook);
}

// ------------------------------------------------------------------ room bridge
let readyTimer = 0;
function requestRoomStart() { if (st.mode === 'online' || !embedded) return; parent.postMessage({type: 'jr_ready', gameId: 'jellyrun'}, '*'); readyTimer = setTimeout(requestRoomStart, 800); }
addEventListener('message', e => {
  if (e.source !== window.parent && !(e.source === null && e.origin === location.origin)) return;
  const d = e.data || {};
  if (d.type === 'game_start' && d.payload?.mode === 'jellyrun') {
    const q = d.payload;
    if (!Array.isArray(q.roster) || !q.roster.some(p => String(p.sid) === String(q.mySid))) { fail('경기 명단을 받지 못했습니다. 룸에서 다시 시작해 주세요.'); return; }
    if (st.mode === 'online' && st.matchId === q.matchId) { parent.postMessage({type: 'jr_ack', gameId: 'jellyrun'}, '*'); return; }
    clearTimeout(readyTimer); st.mode = 'online'; st.mySid = String(q.mySid); st.matchId = String(q.matchId || ''); st.winner = null;
    st.players.clear(); q.roster.forEach((p, i) => st.players.set(String(p.sid), {sid: String(p.sid), nick: p.nick, color: i % 8, alive: true}));
    parent.postMessage({type: 'jr_ack', gameId: 'jellyrun'}, '*');
    $('loading').style.display = 'none';
    return;
  }
  if (d.type === 'jr_msg' && st.mode === 'online') { const m = d.msg || {}; if (m.matchId && st.matchId && m.matchId !== st.matchId) return; handle(m); }
});

// ------------------------------------------------------------------ boot
$('go').onclick = () => { $('overlay').classList.remove('show'); st.round = null; st.views.forEach(removeJelly); st.views.clear(); removeJelly(viewMe); viewMe = null; startPractice(); };
setTimeout(() => { $('help').style.opacity = '0'; }, 12000);
requestAnimationFrame(frame);
if (networkExpected && embedded) { $('loading').textContent = '경기 연결 중…'; requestRoomStart(); }
else if (autoPractice) { $('loading').style.display = 'none'; startPractice(); }
else { $('loading').style.display = 'none'; $('overlay').classList.add('show'); }
})();
