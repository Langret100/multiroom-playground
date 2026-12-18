// JELLY RUN shared core: course layouts, obstacle motion, body physics, bot input and the
// round manager. Loaded as a classic script in the browser and imported by the Cloudflare
// worker (cf-worker/src/authority/jellyrun.mjs), so both sides use identical rules.
(function (root) {
'use strict';

const R = 0.48, H = 1.25, G = 32, JUMP = 11.6, RUN = 8.4;
const COUNTDOWN = 3500, BETWEEN = 4500, POS_MS = 66;
const ROUNDS = {
  race: {name: '젤리 레이스', goal: '결승선을 통과하세요', ms: 150000},
  survive: {name: '회전 발판', goal: '떨어지지 말고 버티세요', ms: 70000},
  final: {name: '왕관 언덕', goal: '꼭대기 왕관을 먼저 잡으세요', ms: 150000},
};
const ORDER = ['race', 'survive', 'final'];
const GATE = {z: 85, lanes: [-6.6, -2.2, 2.2, 6.6], doorHalf: 1.5, depth: 4, period: 7};
// Deterministic question for the gate at round time t: same on every client and the server.
function gateQuiz(C, t) {
  const cycle = Math.floor(Math.max(0, t) / GATE.period), r = rng((C.gate.seed ^ Math.imul(cycle + 1, 0x9E3779B1)) >>> 0);
  const a = 2 + Math.floor(r() * 8), b = 2 + Math.floor(r() * 8), ans = a * b, set = new Set([ans]);
  const cand = [a * (b + 1), a * (b - 1), (a + 1) * b, (a - 1) * b, ans + 1, ans - 1, ans + 2, ans - 2, ans + 10, ans - 10].filter(v => v > 0 && v !== ans);
  while (set.size < 4 && cand.length) set.add(cand.splice(Math.floor(r() * cand.length), 1)[0]);
  const answers = [...set].sort(() => r() - 0.5), correct = answers.indexOf(ans);
  return {cycle, a, b, answers, correct, left: GATE.period - (Math.max(0, t) % GATE.period)};
}
function boxSolid(C, b, t) { return b.trap == null || !C.gate || gateQuiz(C, t).correct === b.trap; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ------------------------------------------------------------------ courses
const PAL = {pink: 0xff8fb8, mint: 0x7fe3c4, sky: 0x8fd3ff, lemon: 0xffe27a, lilac: 0xc6a8ff, peach: 0xffb38a, white: 0xfff6ee, berry: 0xff5f8f, grape: 0x8f6bff};
function box(x0, x1, y0, y1, z0, z1, col, extra) { return Object.assign({x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2, col}, extra || {}); }
function stairTop(z, z0, step, rise, n) { if (z < z0) return 0; return rise * Math.min(n, Math.floor((z - z0) / step) + 1); }

function buildCourse(type, seed) {
  const rnd = rng(seed ^ 0x51ed27);
  const C = {type, boxes: [], cyls: [], spinners: [], balls: [], checkpoints: [], fallY: -12, finishZ: null, crown: null, killOnFall: false, decor: []};
  if (type === 'race') {
    C.boxes.push(box(-10, 10, -2, 0, -9, 6, PAL.white));
    // A: sweeper bars (jump them)
    C.boxes.push(box(-9, 9, -2, 0, 6, 40, PAL.sky));
    C.boxes.push(box(-9.6, -9, 0, 0.6, 6, 40, PAL.berry), box(9, 9.6, 0, 0.6, 6, 40, PAL.berry));
    [[14, 1.5], [24, -1.8], [34, 2.05]].forEach(([z, w], i) => C.spinners.push({x: 0, z, y0: 0.12, y1: 0.82, len: 8.4, w, acc: 0, kb: 0.8, ph: rnd() * 6.28, col: i % 2 ? PAL.lemon : PAL.peach}));
    // B: sliding platforms over the goo
    [44.5, 51.5, 58.5, 65.5].forEach((z, i) => C.boxes.push(box(-2.6, 2.6, -0.8, 0, z - 2.4, z + 2.4, [PAL.lilac, PAL.mint, PAL.lemon, PAL.pink][i], {move: {ax: 1, az: 0, amp: 3.6, w: 0.85 + i * 0.1, ph: i * 1.9 + rnd()}})));
    C.boxes.push(box(-10, 10, -2, 0, 70, 84, PAL.white));
    // Math gate: four doorways, each labelled with a times-table equation. Only the door with the
    // correct answer has a floor behind it; the question (and the safe door) changes every few seconds.
    const G = GATE, wallZ = G.z, half = G.doorHalf;
    const edges = [-9].concat(...G.lanes.map(c => [c - half, c + half]), [9]);
    for (let i = 0; i < edges.length; i += 2) if (edges[i + 1] - edges[i] > 0.05) C.boxes.push(box(edges[i], edges[i + 1], 0, 3.2, wallZ - 0.5, wallZ + 0.5, PAL.lilac, {wall: true}));
    C.boxes.push(box(-9, 9, 3.2, 4.6, wallZ - 0.5, wallZ + 0.5, PAL.lilac, {lintel: true}));
    G.lanes.forEach((c, i) => C.boxes.push(box(c - half, c + half, -0.4, 0, wallZ - 0.5, wallZ + G.depth, PAL.lemon, {trap: i})));
    C.gate = {z: wallZ, seed: seed >>> 0};
    // C: punching walls and pegs
    C.boxes.push(box(-9, 9, -2, 0, wallZ + G.depth, 117, PAL.mint));
    const push = [95, 101, 107, 113];
    push.forEach((z, i) => C.boxes.push(box(-2.2, 2.2, 0, 2.6, z - 0.6, z + 0.6, i % 2 ? PAL.grape : PAL.berry, {move: {ax: 1, az: 0, amp: 6.6, w: 1.35 + i * 0.1, ph: i * 2.3 + rnd()}})));
    for (let i = 0, guard = 0; i < 8 && guard < 200; guard++) {
      const x = -7.5 + rnd() * 15, z = 92 + rnd() * 23;
      if (push.some(q => Math.abs(q - z) < 2)) continue;
      C.cyls.push({x, z, r: 0.55, y0: 0, y1: 1.7, col: PAL.lemon}); i++;
    }
    // D: stairs and the last sweeper
    for (let k = 0; k < 8; k++) C.boxes.push(box(-9, 9, -2, 0.48 * (k + 1), 117 + k * 2.5, 117 + (k + 1) * 2.5, k % 2 ? PAL.pink : PAL.peach));
    C.boxes.push(box(-9, 9, -2, 3.84, 137, 162, PAL.white));
    C.spinners.push({x: 0, z: 145, y0: 3.96, y1: 4.66, len: 8.4, w: -2.0, acc: 0, kb: 0.8, ph: rnd() * 6.28, col: PAL.berry});
    C.finishZ = 152;
    C.checkpoints = [{z: -4, y: 0}, {z: 37, y: 0}, {z: 76, y: 0}, {z: 115, y: 0}, {z: 139, y: 3.84}];
    C.decor.push({kind: 'arch', z: 152, y: 3.84}, {kind: 'goo', y: -9});
  } else if (type === 'survive') {
    C.cyls.push({x: 0, z: 0, r: 15, y0: -2, y1: 0, col: PAL.sky, floor: true});
    C.spinners.push({x: 0, z: 0, y0: 0.12, y1: 0.82, len: 15, w: 0.8, acc: 0.018, kb: 0.62, ph: rnd() * 6.28, col: PAL.peach});
    C.spinners.push({x: 0, z: 0, y0: 1.75, y1: 2.4, len: 15, w: -0.55, acc: -0.01, kb: 0.62, ph: rnd() * 6.28, col: PAL.grape});
    C.killOnFall = true; C.fallY = -6;
    C.checkpoints = [{z: 0, y: 0}];
    C.decor.push({kind: 'goo', y: -7});
  } else {
    C.boxes.push(box(-9, 9, -2, 0, -8, 10, PAL.white));
    for (let k = 0; k < 25; k++) C.boxes.push(box(-9, 9, -2, 0.48 * (k + 1), 10 + k * 2, 10 + (k + 1) * 2, k % 2 ? PAL.mint : PAL.sky));
    C.boxes.push(box(-9, 9, -2, 12, 60, 72, PAL.white));
    C.boxes.push(box(-9.6, -9, 0, 0.7, -8, 60, PAL.berry), box(9, 9.6, 0, 0.7, -8, 60, PAL.berry));
    [[63.5, 1.2], [66.5, -1.5]].forEach(([z, w], i) => C.boxes.push(box(-2, 2, 12, 14.2, z - 0.5, z + 0.5, PAL.grape, {move: {ax: 1, az: 0, amp: 5.5, w: Math.abs(w), ph: i * 2.6 + rnd()}})));
    const lanes = [-6.6, -2.2, 2.2, 6.6];
    lanes.forEach((x, i) => { for (let j = 0; j < 3; j++) C.balls.push({x, r: 1.1, z0: 59, z1: 9, speed: 8.5 + i * 0.4, period: 12, off: i * 2.3 + j * 4 + rnd() * 1.2, col: [PAL.berry, PAL.lemon, PAL.mint, PAL.lilac][i]}); });
    C.stairs = {z0: 10, step: 2, rise: 0.48, n: 25};
    C.crown = {x: 0, y: 12, z: 69.5};
    C.checkpoints = [{z: 2, y: 0}, {z: 34, y: stairTop(34, 10, 2, 0.48, 25)}, {z: 61.5, y: 12}];
    C.decor.push({kind: 'goo', y: -9});
  }
  return C;
}
function moveOff(b, t) { const m = b.move; if (!m) return {x: 0, z: 0, vx: 0, vz: 0}; const s = Math.sin(m.w * t + m.ph), c = Math.cos(m.w * t + m.ph); return {x: m.ax * m.amp * s, z: m.az * m.amp * s, vx: m.ax * m.amp * m.w * c, vz: m.az * m.amp * m.w * c}; }
function spinAngle(s, t) { const tt = Math.max(0, t); return s.ph + s.w * tt + 0.5 * s.acc * tt * tt; }
function ballPos(C, b, t) {
  const tt = Math.max(0, t) + b.off, k = tt % b.period, z = b.z0 - k * b.speed;
  if (z < b.z1) return null;
  const st = C.stairs; return {x: b.x, z, y: (st ? stairTop(z, st.z0, st.step, st.rise, st.n) : 0) + b.r, roll: k * b.speed / b.r};
}
function spawnPoint(C, i, n, rnd) {
  if (C.type === 'survive') { const a = (i / Math.max(1, n)) * Math.PI * 2; return {x: Math.cos(a) * 8, y: 0.05, z: Math.sin(a) * 8, yaw: Math.atan2(-Math.cos(a), -Math.sin(a))}; }
  const row = Math.floor(i / 4), col = i % 4, z = C.type === 'race' ? -6 + row * 2.6 : -5 + row * 2.6;
  return {x: -5.4 + col * 3.6 + (rnd ? (rnd() - 0.5) * 0.4 : 0), y: 0.05, z, yaw: 0};
}
function checkpointFor(C, best) { let cp = C.checkpoints[0]; for (const c of C.checkpoints) if (best >= c.z + 1) cp = c; return cp; }

// ------------------------------------------------------------------ physics
function makeBody(x, y, z, yaw) { return {x, y, z, vx: 0, vy: 0, vz: 0, yaw: yaw || 0, ground: false, gref: null, dive: 0, stun: 0, ev: '', best: z}; }
function stepBody(p, inp, C, t, dt, speedK) {
  const steps = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / steps; let out = '';
  // edge inputs (jump / dive) only on the first sub-step; held inputs stay
  for (let i = 0; i < steps; i++) { const r = subStep(p, inp, C, t - dt + h * (i + 1), h, speedK || 1); if (r) out = r; if (i === 0) inp = {mx: inp.mx, mz: inp.mz, slow: inp.slow, grab: inp.grab, jumpHeld: inp.jumpHeld}; }
  if (C.type !== 'survive') p.best = Math.max(p.best, p.z);
  return out;
}
// Ledge hang: holding grab while falling next to a platform edge catches it (jump to climb up).
function findLedge(p, C, t) {
  for (const b of C.boxes) {
    const top = b.y + b.hy, up = top - p.y; if (up < 0.85 || up > 1.6 || b.hy < 0.25) continue;
    const o = moveOff(b, t), bx = b.x + o.x, bz = b.z + o.z, cx = clamp(p.x, bx - b.hx, bx + b.hx), cz = clamp(p.z, bz - b.hz, bz + b.hz), d = Math.hypot(p.x - cx, p.z - cz);
    if (d > 0.05 && d < R + 0.35) return {b, cx, cz};
  }
  return null;
}
function subStep(p, inp, C, t, dt, speedK) {
  if (p.hang) {
    const b = p.hang, o = moveOff(b, t); p.hangT -= dt;
    if (b.move) { p.x += o.vx * dt; p.z += o.vz * dt; }
    p.vx = p.vz = p.vy = 0; p.y = b.y + b.hy - 1.15; p.ground = false;
    if (inp.jump) { const ox = b.x + o.x - p.x, oz = b.z + o.z - p.z, ol = Math.hypot(ox, oz) || 1; p.hang = null; p.vy = JUMP * 0.86; p.vx = ox / ol * 3.2; p.vz = oz / ol * 3.2; p.ev = 'jump'; p.coy = 0; p.jbuf = 0; }
    else if (!inp.grab || p.hangT <= 0) { p.hang = null; p.hangCd = 0.4; }
    else { for (const s of C.spinners) if (hitSpinner(p, s, t)) { p.hang = null; break; } if (p.hang) return ''; }
  }
  const ctrl = p.stun > 0 ? 0.22 : p.dive > 0 ? 0.08 : 1;
  let mx = inp.mx || 0, mz = inp.mz || 0; const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  // grabbing / being grabbed: slower run (inp.slow) and resistance to knockback (p.brace)
  const run = RUN * speedK * (inp.slow == null ? 1 : inp.slow);
  let dvx = mx * run - p.vx, dvz = mz * run - p.vz;
  // momentum: build up speed, brake firmly, skid-turn faster, keep air momentum without input
  let acc;
  if (p.ground) acc = ml < 0.1 ? 40 : (p.vx * mx + p.vz * mz < 0 ? 78 : 34);
  else acc = ml < 0.1 ? 2 : 13;
  const dl = Math.hypot(dvx, dvz), mxd = acc * ctrl * dt; if (dl > mxd) { dvx *= mxd / dl; dvz *= mxd / dl; }
  p.vx += dvx; p.vz += dvz;
  if (ml > 0.1 && p.dive <= 0 && p.stun <= 0) { const want = Math.atan2(mx, mz); let d = want - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); p.yaw += d * Math.min(1, dt * 14); }
  // jump buffer + coyote time make jumps forgiving
  if (inp.jump) p.jbuf = 0.13;
  if (p.ground) p.coy = 0.11;
  if (p.jbuf > 0 && (p.ground || p.coy > 0) && p.stun <= 0 && p.dive <= 0) { p.vy = JUMP * (inp.slow != null && inp.slow < 0.6 ? 0.7 : 1); p.ground = false; p.gref = null; p.ev = 'jump'; p.jbuf = 0; p.coy = 0; }
  p.jbuf = (p.jbuf || 0) - dt; p.coy = (p.coy || 0) - dt; p.hangCd = Math.max(0, (p.hangCd || 0) - dt);
  if (inp.dive && p.dive <= 0 && p.stun <= 0) { const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw); p.vx = fx * 12.5; p.vz = fz * 12.5; p.vy = Math.max(p.vy, p.ground ? 5.2 : 3.2); p.dive = 0.8; p.ground = false; p.gref = null; p.ev = 'dive'; }
  p.dive = Math.max(0, p.dive - dt); p.stun = Math.max(0, p.stun - dt);
  if (p.ground && p.gref && p.gref.move) { const m = moveOff(p.gref, t); p.x += m.vx * dt; p.z += m.vz * dt; }
  if (p.ground && p.dive > 0) { p.vx *= 1 - Math.min(1, dt * 2.5); p.vz *= 1 - Math.min(1, dt * 2.5); }
  // short hop when the jump key is released early, slightly heavier fall
  const gk = p.vy > 0 ? (inp.jumpHeld === false && p.dive <= 0 ? 2.1 : 1) : 1.15;
  p.vy = Math.max(-30, p.vy - G * gk * dt);  const prevY = p.y, wasGround = p.ground;
  p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  p.ground = false; p.gref = null;
  for (const b of C.boxes) if (boxSolid(C, b, t)) resolveBox(p, b, t, prevY, wasGround);
  for (const c of C.cyls) resolveCyl(p, c, prevY, wasGround);
  for (const s of C.spinners) hitSpinner(p, s, t);
  for (const b of C.balls) { const q = ballPos(C, b, t); if (!q) continue; const dx = p.x - q.x, dy = p.y + 0.6 - q.y, dz = p.z - q.z, d = Math.hypot(dx, dy, dz); if (d < R + b.r + 0.08) { const fl = Math.hypot(dx, dz) || 1, br = p.brace || 1; p.vx = dx / fl * 6 * br; p.vz = (-10 + (dz / fl) * 2) * br; p.vy = 7.5 * br; p.stun = 0.85; p.dive = 0; p.ground = false; p.ev = 'bonk'; } }
  if (inp.grab && !p.ground && p.vy < 0 && !p.hang && !p.hangCd && p.stun <= 0 && p.dive <= 0) { const l = findLedge(p, C, t); if (l) { p.hang = l.b; p.hangT = 2.6; p.yaw = Math.atan2(l.cx - p.x, l.cz - p.z); p.ev = 'hang'; } }
  if (p.y < C.fallY) return 'fall';
  return '';
}
function resolveBox(p, b, t, prevY, wasGround) {
  const o = moveOff(b, t), bx = b.x + o.x, bz = b.z + o.z, top = b.y + b.hy, bot = b.y - b.hy;
  if (p.y > top + 0.02 || p.y + H < bot) return;
  const cx = clamp(p.x, bx - b.hx, bx + b.hx), cz = clamp(p.z, bz - b.hz, bz + b.hz);
  const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
  if (d2 >= R * R) return;
  const stepUp = wasGround ? 0.62 : 0.3;
  if (p.vy <= 0.01 && (prevY >= top - 0.02 || p.y >= top - stepUp)) { p.y = top; p.vy = 0; p.ground = true; p.gref = b; return; }
  if (p.vy > 0 && prevY + H <= bot + 0.05) { p.y = bot - H; p.vy = 0; return; }
  let nx, nz;
  if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (R - d) / d; p.x += dx * k; p.z += dz * k; nx = dx / d; nz = dz / d; }
  else { const e = [bx + b.hx - p.x, p.x - (bx - b.hx), bz + b.hz - p.z, p.z - (bz - b.hz)]; let m = 0; for (let i = 1; i < 4; i++) if (e[i] < e[m]) m = i; nx = m === 0 ? 1 : m === 1 ? -1 : 0; nz = m === 2 ? 1 : m === 3 ? -1 : 0; p.x += nx * (e[m] + R); p.z += nz * (e[m] + R); }
  const vn = p.vx * nx + p.vz * nz; if (vn < 0) { p.vx -= vn * nx; p.vz -= vn * nz; }
  if (b.move) { const pn = o.vx * nx + o.vz * nz; if (pn > 0.5) { const br = p.brace || 1; p.vx += nx * pn * 1.7 * br; p.vz += nz * pn * 1.7 * br; p.vy = Math.max(p.vy, 4.5); p.stun = Math.max(p.stun, 0.4); p.ev = 'bonk'; } }
}
function resolveCyl(p, c, prevY, wasGround) {
  if (p.y > c.y1 + 0.02 || p.y + H < c.y0) return;
  const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), gap = d - c.r;
  if (gap >= R) return;
  const stepUp = wasGround ? 0.62 : 0.3;
  if (p.vy <= 0.01 && (prevY >= c.y1 - 0.02 || p.y >= c.y1 - stepUp) && (c.floor ? d < c.r + R * 0.4 : true)) { p.y = c.y1; p.vy = 0; p.ground = true; p.gref = c; return; }
  if (c.floor) return;
  const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0; p.x = c.x + nx * (c.r + R); p.z = c.z + nz * (c.r + R);
  const vn = p.vx * nx + p.vz * nz; if (vn < 0) { p.vx -= vn * nx; p.vz -= vn * nz; }
}
function hitSpinner(p, s, t) {
  if (p.y > s.y1 || p.y + H < s.y0) return false;
  const a = spinAngle(s, t), om = s.w + s.acc * Math.max(0, t), ux = Math.cos(a), uz = Math.sin(a);
  const rx = p.x - s.x, rz = p.z - s.z, proj = clamp(rx * ux + rz * uz, -s.len, s.len), qx = rx - proj * ux, qz = rz - proj * uz, d = Math.hypot(qx, qz);
  if (d > R + 0.22) return false;
  const tvx = -uz * om * proj, tvz = ux * om * proj;
  let nx = d > 1e-4 ? qx / d : -uz, nz = d > 1e-4 ? qz / d : ux;
  if (Math.abs(proj) > 0.6 && tvx * nx + tvz * nz < 0) { nx = -nx; nz = -nz; }
  p.x = s.x + proj * ux + nx * (R + 0.24); p.z = s.z + proj * uz + nz * (R + 0.24);
  const kb = (s.kb || 1) * (p.brace || 1), sp = Math.max(8.5, Math.hypot(tvx, tvz) * 1.25) * kb;
  p.vx = nx * sp; p.vz = nz * sp; p.vy = Math.max(p.vy, 6.5 * kb); p.stun = 0.7; p.dive = 0; p.ground = false; p.ev = 'bonk';
  return true;
}
function supportAt(C, x, z, y, t) {
  for (const b of C.boxes) { if (!boxSolid(C, b, t)) continue; const o = moveOff(b, t), top = b.y + b.hy; if (Math.abs(top - y) < 0.7 && Math.abs(x - b.x - o.x) < b.hx + 0.1 && Math.abs(z - b.z - o.z) < b.hz + 0.1) return b; }
  for (const c of C.cyls) if (Math.abs(c.y1 - y) < 0.7 && Math.hypot(x - c.x, z - c.z) < c.r) return c;
  return null;
}

// ------------------------------------------------------------------ bots
const BOT_LEVEL = {low: {speed: 0.8, react: 0.45, slip: 0.28}, mid: {speed: 0.9, react: 0.25, slip: 0.14}, high: {speed: 0.97, react: 0.1, slip: 0.05}};
function botInput(bot, p, C, t, rnd) {
  const L = BOT_LEVEL[bot.level] || BOT_LEVEL.mid, inp = {mx: 0, mz: 0, jump: false, dive: false};
  if (t < 0) return inp;
  if (bot.thinkAt == null || t >= bot.thinkAt) { bot.thinkAt = t + 1.2 + rnd() * 1.5; if (rnd() < 0.35) bot.lane = (rnd() - 0.5) * 11; }
  if (bot.lane == null) bot.lane = (rnd() - 0.5) * 10;
  // stuck guard
  if (bot.prog == null || p.best > bot.prog + 1) { bot.prog = p.best; bot.progT = t; }
  const stuck = t - (bot.progT || 0) > 4;
  if (stuck) { bot.lane = (rnd() - 0.5) * 12; bot.progT = t; inp.jump = true; }
  const danger = (s, horizon) => { for (let k = 0; k <= 3; k++) { const tt = t + horizon * k / 3, a = spinAngle(s, tt), ux = Math.cos(a), uz = Math.sin(a), rx = p.x - s.x, rz = p.z - s.z, proj = clamp(rx * ux + rz * uz, -s.len, s.len); if (Math.hypot(rx - proj * ux, rz - proj * uz) < 1.35) return true; } return false; };
  if (C.type === 'survive') {
    const r = Math.hypot(p.x, p.z), ang = Math.atan2(p.z, p.x) + 0.5, want = 6 + Math.sin(t * 0.3 + bot.seed) * 2;
    inp.mx = Math.cos(ang) * (want - r) * 0.3 - Math.sin(ang) * 0.25; inp.mz = Math.sin(ang) * (want - r) * 0.3 + Math.cos(ang) * 0.25;
    const low = C.spinners[0], high = C.spinners[1];
    if (p.ground && danger(low, 0.25 + L.react * 0.4) && !danger(high, 0.55) && rnd() > L.slip) inp.jump = true;
    return inp;
  }
  let tx = bot.lane;
  if (C.type === 'final') {
    const lanes = [-6.6, -2.2, 2.2, 6.6]; let li = bot.li == null ? (bot.li = Math.floor(rnd() * 4)) : bot.li;
    const threat = l => C.balls.some(b => { const q = ballPos(C, b, t); return q && b.x === lanes[l] && q.z > p.z - 1 && q.z - p.z < 9; });
    if (threat(li) && rnd() > L.slip) { let best = li, bd = 9; for (let l = 0; l < 4; l++) if (!threat(l) && Math.abs(l - li) < bd) { bd = Math.abs(l - li); best = l; } bot.li = li = best; }
    tx = lanes[li] + 1.6;
    if (p.z > 61) tx = C.crown.x;
  }
  if (C.gate && p.z > C.gate.z - 14 && p.z < C.gate.z + GATE.depth) {
    // bots read the question too; lower levels sometimes pick a wrong door
    const q = gateQuiz(C, t + 0.5);
    if (bot.gateCycle !== q.cycle) { bot.gateCycle = q.cycle; bot.gateLane = rnd() < L.slip + 0.08 ? Math.floor(rnd() * 4) : q.correct; }
    tx = GATE.lanes[bot.gateLane];
    if (p.z < C.gate.z - 1 && Math.abs(p.x - tx) > 0.8) { inp.mx = clamp((tx - p.x) * 0.6, -1, 1); inp.mz = 0.25; return inp; }
  }
  inp.mx = clamp((tx - p.x) * 0.35, -0.8, 0.8); inp.mz = 1;
  for (const s of C.spinners) if (p.z < s.z + 0.8 && s.z - p.z < 3.2 && p.ground && danger(s, 0.18 + L.react * 0.35) && rnd() > L.slip) inp.jump = true;
  if (p.ground) {
    const ahead = supportAt(C, p.x, p.z + 1.3, p.y, t);
    if (!ahead) {
      let target = null;
      for (const b of C.boxes) if (b.move && b.z - b.hz > p.z && b.z - b.hz - p.z < 5 && Math.abs(b.y + b.hy - p.y) < 0.6) target = b;
      if (target) {
        const fut = moveOff(target, t + 0.55), fx = target.x + fut.x; inp.mx = clamp((fx - p.x) * 0.5, -1, 1); inp.mz = 0.05;
        if (Math.abs(fx - p.x) < 1.4 + L.react) { inp.mz = 1; inp.jump = true; }
      } else inp.jump = true;
    }
  }
  if (C.crown && Math.hypot(p.x - C.crown.x, p.z - C.crown.z) < 3 && p.ground) inp.mx = (C.crown.x - p.x) * 0.5, inp.mz = (C.crown.z - p.z) * 0.5;
  if (C.type === 'race' && p.ground && p.z > 120 && rnd() < 0.004) inp.dive = true;
  return inp;
}

// ------------------------------------------------------------------ round manager
class JellyEngine {
  constructor(roster, seed, now) {
    this.seed = seed >>> 0; this.events = []; this.idx = -1; this.round = null; this.result = null; this.lastPos = 0;
    this.players = new Map(roster.map((p, i) => [String(p.sid), {sid: String(p.sid), nick: String(p.nick || '플레이어').slice(0, 16), color: i % 8, bot: !!p.bot, alive: true, left: false, s: null, best: -1e9, finishMs: 0}]));
    this._next(now);
  }
  _alive() { return [...this.players.values()].filter(p => p.alive && !p.left); }
  publicRound(now) { const r = this.round; return r && {idx: r.idx, type: r.type, name: ROUNDS[r.type].name, goal: ROUNDS[r.type].goal, seed: r.seed, startAt: r.startAt, endsAt: r.endsAt, serverNow: now, target: r.target, participants: r.participants, qualified: r.qualified.slice(), eliminated: r.elim.slice(), ended: r.ended, total: ORDER.length}; }
  snapshot(now) { return {kind: 'snap', players: [...this.players.values()].map(p => ({sid: p.sid, nick: p.nick, color: p.color, alive: p.alive && !p.left, left: p.left, bot: p.bot})), round: this.publicRound(now), result: this.result}; }
  _next(now) {
    const alive = this._alive();
    if (this.idx >= 0 && alive.length <= 1) { if (alive[0]) this._win(alive[0]); else this._finishBy(now); return; }
    this.idx++;
    if (this.idx >= ORDER.length) { this._finishBy(now); return; }
    const type = ORDER[this.idx], n = alive.length;
    for (const p of alive) { p.s = null; p.best = -1e9; p.finishMs = 0; }
    this.round = {idx: this.idx, type, seed: (this.seed + this.idx * 7919) >>> 0, startAt: now + COUNTDOWN, endsAt: now + COUNTDOWN + ROUNDS[type].ms, participants: alive.map(p => p.sid), qualified: [], elim: [], ended: false, nextAt: 0, target: type === 'race' ? (n <= 2 ? n : n - Math.max(1, Math.floor(n / 4))) : type === 'final' ? 1 : n};
    this.events.push({kind: 'round', round: this.publicRound(now)});
  }
  _inRound(p) { const r = this.round; return r && !r.ended && p.alive && !p.left && r.participants.includes(p.sid); }
  input(sid, m, now) {
    const p = this.players.get(String(sid)), r = this.round; if (!p || p.left || !m || typeof m !== 'object' || this.result) return false;
    if (m.kind === 'state') {
      const v = [m.x, m.y, m.z, m.yaw].map(Number); if (v.some(n => !Number.isFinite(n) || Math.abs(n) > 1000)) return false;
      p.s = {x: v[0], y: v[1], z: v[2], yaw: v[3], a: String(m.a || '').slice(0, 6), g: typeof m.g === 'string' && this.players.has(m.g) && m.g !== p.sid ? m.g : ''}; p.dirty = true;
      if (r && r.type !== 'survive' && now >= r.startAt) p.best = Math.max(p.best, v[2]);
      return true;
    }
    if (!this._inRound(p) || now < r.startAt || r.qualified.includes(p.sid)) return false;
    if (m.kind === 'finish' && r.type === 'race' && p.s && p.s.z >= 148 && now - r.startAt >= 10000) { r.qualified.push(p.sid); p.finishMs = now - r.startAt; this.events.push({kind: 'qualified', sid: p.sid, place: r.qualified.length}); return true; }
    if (m.kind === 'fell' && r.type === 'survive') { this._elim(p, 'fall'); return true; }
    if (m.kind === 'crown' && r.type === 'final' && p.s && p.s.y > 10 && Math.hypot(p.s.x, p.s.z - 69.5) < 3.2 && now - r.startAt >= 6000) { r.qualified.push(p.sid); this._endRound(now); return true; }
    return false;
  }
  _elim(p, reason) { const r = this.round; if (!r || r.elim.includes(p.sid)) return; p.alive = false; r.elim.push(p.sid); this.events.push({kind: 'elim', sid: p.sid, reason}); }
  leave(sid, now) { const p = this.players.get(String(sid)); if (!p || p.left) return; p.left = true; p.alive = false; this.events.push({kind: 'left', sid: p.sid}); if (this.round && !this.round.ended) this.step(now); }
  step(now) {
    if (this.result) return;
    const r = this.round; if (!r) return;
    if (r.ended) { if (now >= r.nextAt) this._next(now); return; }
    if (now - this.lastPos >= POS_MS) {
      const l = []; for (const p of this.players.values()) if (p.s && p.dirty && !p.left) { p.dirty = false; l.push([p.sid, +p.s.x.toFixed(2), +p.s.y.toFixed(2), +p.s.z.toFixed(2), +p.s.yaw.toFixed(2), p.s.a, p.s.g]); }
      if (l.length) { this.lastPos = now; this.events.push({kind: 'pos', l}); }
    }
    if (now < r.startAt) return;
    const runners = r.participants.map(s => this.players.get(s)).filter(p => p && p.alive && !p.left);
    if (r.type === 'survive') for (const p of runners) if (p.s && p.s.y < -6) this._elim(p, 'fall');
    const live = r.participants.map(s => this.players.get(s)).filter(p => p && p.alive && !p.left);
    if (r.type === 'race' && (r.qualified.length >= r.target || live.every(p => r.qualified.includes(p.sid)))) return this._endRound(now);
    if (r.type === 'survive' && r.participants.length > 1 && live.length <= 1) return this._endRound(now);
    if (!live.length || now >= r.endsAt) return this._endRound(now);
  }
  _endRound(now) {
    const r = this.round; if (r.ended) return; r.ended = true;
    const parts = r.participants.map(s => this.players.get(s)).filter(p => p && !p.left);
    let q;
    if (r.type === 'race') { q = r.qualified.slice(); if (!q.length) { const b = parts.filter(p => p.alive).sort((a, b) => b.best - a.best)[0]; if (b) q = [b.sid]; } }
    else if (r.type === 'survive') { q = parts.filter(p => p.alive).map(p => p.sid); if (!q.length && r.elim.length) { const last = r.elim.filter(s => !this.players.get(s).left).pop(); if (last) q = [last]; } }
    else { q = r.qualified.slice(); if (!q.length) { const b = parts.filter(p => p.alive).sort((a, b) => (b.s ? b.s.y * 10 + b.s.z : -1e9) - (a.s ? a.s.y * 10 + a.s.z : -1e9))[0]; if (b) q = [b.sid]; } }
    for (const p of parts) { const ok = q.includes(p.sid); if (!ok && p.alive) { p.alive = false; if (!r.elim.includes(p.sid)) r.elim.push(p.sid); } if (ok) p.alive = true; }
    r.qualified = q;
    this.events.push({kind: 'round_end', idx: r.idx, type: r.type, qualified: q, eliminated: r.elim.slice()});
    if (r.type === 'final' || q.length <= 1) { const w = this.players.get(q[0]); if (w) this._win(w); else this._finishBy(now); return; }
    r.nextAt = now + BETWEEN;
  }
  _finishBy(now) { const alive = this._alive(); if (alive.length) this._win(alive[0]); else { this.result = {winnerSid: null, winnerNick: ''}; this.events.push({kind: 'win', sid: null, nick: ''}); } }
  _win(p) { if (this.result) return; this.result = {winnerSid: p.sid, winnerNick: p.nick}; this.events.push({kind: 'win', sid: p.sid, nick: p.nick}); }
}

root.JellyCore = {GATE, gateQuiz, boxSolid, R, H, RUN, ROUNDS, ORDER, COUNTDOWN, BETWEEN, PAL, rng, buildCourse, moveOff, spinAngle, ballPos, spawnPoint, checkpointFor, makeBody, stepBody, supportAt, botInput, JellyEngine, stairTop};
})(typeof globalThis !== 'undefined' ? globalThis : this);
