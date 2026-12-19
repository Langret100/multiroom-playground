// Builds assets/runner.bin: two mannequins, the clips the game plays and the five guns.
// Sources (all CC0): Universal Animation Library 1 & 2 [Standard] by Quaternius and five guns from
// poly.pizza/m/<id> (ids in GUNS). Needs `npm i meshoptimizer` in any folder.
// Usage: node build-assets.mjs <UAL1.glb> <UAL2.glb> <Mannequin_F.glb> <guns folder> <meshoptimizer folder>
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {readGlb, M4} from './glb.mjs';

const [ual1, ual2, female, gunDir, mopt] = process.argv.slice(2);
if (!mopt) throw new Error('usage: build-assets.mjs <UAL1.glb> <UAL2.glb> <Mannequin_F.glb> <guns folder> <meshoptimizer folder>');
const {MeshoptSimplifier} = await import(pathToFileURL(path.join(mopt, 'index.js')).href); await MeshoptSimplifier.ready;
const outFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'runner.bin');
const A = readGlb(ual1), B = readGlb(ual2), F = readGlb(female);

// ---------- skeleton: 22 joints, fingers and toe tips are baked into their parents
const BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'];
const nameOf = (g, n) => g.json.nodes[n].name;
const jointName = n => /leaf/.test(n) ? n.replace('_leaf', '') : n;
const FINGER = /^(index|middle|ring|pinky|thumb)_.*_([lr])$/;
function boneFor(name) { const m = FINGER.exec(name); if (m) return 'hand_' + m[2]; if (name === 'root') return 'pelvis'; return jointName(name); }
const grip = A.pose('Pistol_Aim_Neutral', 0);

function buildBody(g, targetTris) {
  const nodes = g.skin.joints.map(n => g.json.nodes[n]), names = nodes.map(n => n.name);
  const inv = names.map((_, i) => Array.from(g.ibm.subarray(i * 16, i * 16 + 16))), bind = Object.fromEntries(names.map((n, i) => [n, M4.invert(inv[i])]));
  // Fingers keep the gun-holding curl: bind -> finger pose relative to the hand -> back to the hand bind.
  const bake = names.map((n, i) => { const m = FINGER.exec(n); if (!m) return null; const h = 'hand_' + m[2]; const rel = M4.mul(M4.invert(grip[h]), grip[n]); return M4.mul(M4.mul(bind[h], rel), inv[i]); });
  const mesh = g.json.meshes[g.json.nodes.find(n => n.skin != null).mesh], total = mesh.primitives.reduce((s, p) => s + g.json.accessors[p.indices].count / 3, 0);
  const out = {p: [], n: [], c: [], j: [], w: [], idx: []};
  mesh.primitives.forEach((prim) => {
    const joint = /Joint/.test(g.json.materials[prim.material].name);
    const P = g.acc(prim.attributes.POSITION), J = g.acc(prim.attributes.JOINTS_0), W = g.acc(prim.attributes.WEIGHTS_0), ix = g.acc(prim.indices);
    // weld by position so the simplifier sees a connected surface
    const key = new Map(), map = new Uint32Array(P.length / 3), pos = [], jn = [], wt = [];
    for (let v = 0; v < P.length / 3; v++) {
      const k = [P[v*3], P[v*3+1], P[v*3+2]].map(x => Math.round(x * 2e4)).join();
      if (key.has(k)) { map[v] = key.get(k); continue; }
      const src = [P[v*3], P[v*3+1], P[v*3+2]], q = [0, 0, 0], acc = new Map();
      for (let c = 0; c < 4; c++) { const w = W[v*4+c]; if (!w) continue; const j = J[v*4+c], s = bake[j] ? M4.point(bake[j], src) : src; for (let a = 0; a < 3; a++) q[a] += s[a] * w; const b = BONES.indexOf(boneFor(names[j])); if (b < 0) throw new Error(names[j]); acc.set(b, (acc.get(b) || 0) + w); }
      const sum = [...acc.values()].reduce((a, b) => a + b, 0), list = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4); while (list.length < 4) list.push([0, 0]);
      key.set(k, pos.length / 3); map[v] = pos.length / 3; pos.push(...q.map(x => x / sum)); jn.push(...list.map(l => l[0])); const ls = list.reduce((s, l) => s + l[1], 0); wt.push(...list.map(l => l[1] / ls));
    }
    const tri = []; for (let i = 0; i < ix.length; i += 3) { const a = map[ix[i]], b = map[ix[i+1]], c = map[ix[i+2]]; if (a !== b && b !== c && a !== c) tri.push(a, b, c); }
    const target = Math.round(targetTris * (ix.length / 3) / total) * 3, [sim, err] = MeshoptSimplifier.simplify(Uint32Array.from(tri), Float32Array.from(pos), 3, target, .02, ['LockBorder']);
    console.log(prim.material, joint ? 'joints' : 'main', ix.length / 3, '->', sim.length / 3, 'err', err.toFixed(4));
    const nrm = new Float64Array(pos.length), P3 = i => [pos[i*3], pos[i*3+1], pos[i*3+2]];
    for (let i = 0; i < sim.length; i += 3) { const [a, b, c] = [P3(sim[i]), P3(sim[i+1]), P3(sim[i+2])], u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]), n = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]]; for (let k = 0; k < 3; k++) for (let a2 = 0; a2 < 3; a2++) nrm[sim[i+k]*3+a2] += n[a2]; }
    const used = new Map();
    for (const i of sim) { let o = used.get(i); if (o == null) { o = out.p.length / 3; used.set(i, o); out.p.push(...P3(i)); const n = [nrm[i*3], nrm[i*3+1], nrm[i*3+2]], l = Math.hypot(...n) || 1; out.n.push(...n.map(x => x / l)); out.c.push(255, 255, 255, joint ? 2 : 1); out.j.push(...jn.slice(i*4, i*4+4)); out.w.push(...wt.slice(i*4, i*4+4)); } out.idx.push(o); }
  });
  const rest = g.pose(null), rootWorld = rest.root, local = BONES.map(b => { const i = names.indexOf(b), n = nodes[i]; return {name: b, parent: BONES.indexOf(nameOf(g, g.parent.get(g.skin.joints[i]))), t: n.translation || [0,0,0], r: n.rotation || [0,0,0,1]}; });
  return {mesh: out, joints: local, invBind: BONES.flatMap(b => inv[names.indexOf(b)]), armature: rootWorld};
}
const bodies = [buildBody(A, 6200), buildBody(F, 6200)];

// ---------- first-person arm: the right arm with every finger joint; the left one is its mirror image
const ARM = ['upperarm', 'lowerarm', 'hand', ...['index', 'middle', 'ring', 'pinky', 'thumb'].flatMap(f => [1, 2, 3].map(k => f + '_0' + k))].map(n => n + '_r');
function buildArm(g, targetTris) {
  const names = g.skin.joints.map(n => g.json.nodes[n].name), to = names.map(n => ARM.indexOf(n.replace('_04_leaf_r', '_03_r').replace('clavicle_r', 'upperarm_r'))), mesh = g.json.meshes[g.json.nodes.find(n => n.skin != null).mesh], out = {p: [], n: [], c: [], j: [], w: [], idx: []}, parts = [];
  for (const prim of mesh.primitives) {
    const P = g.acc(prim.attributes.POSITION), J = g.acc(prim.attributes.JOINTS_0), W = g.acc(prim.attributes.WEIGHTS_0), ix = g.acc(prim.indices), key = new Map(), map = new Int32Array(P.length / 3), pos = [], jn = [], wt = [];
    for (let v = 0; v < P.length / 3; v++) {
      let arm = 0; const acc = new Map(); for (let c = 0; c < 4; c++) { const w = W[v*4+c], b = to[J[v*4+c]]; if (!w || b < 0) continue; if (names[J[v*4+c]] !== 'clavicle_r') arm += w; acc.set(b, (acc.get(b) || 0) + w); }
      if (arm < .5) { map[v] = -1; continue; }
      const k = [0, 1, 2].map(a => Math.round(P[v*3+a] * 2e4)).join(); if (key.has(k)) { map[v] = key.get(k); continue; }
      const list = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4); while (list.length < 4) list.push([0, 0]); const sum = list.reduce((s, l) => s + l[1], 0);
      key.set(k, map[v] = pos.length / 3); pos.push(P[v*3], P[v*3+1], P[v*3+2]); jn.push(...list.map(l => l[0])); wt.push(...list.map(l => l[1] / sum));
    }
    const tri = []; for (let i = 0; i < ix.length; i += 3) { const t = [map[ix[i]], map[ix[i+1]], map[ix[i+2]]]; if (Math.min(...t) >= 0 && new Set(t).size === 3) tri.push(...t); }
    parts.push({joint: /Joint/.test(g.json.materials[prim.material].name), pos, jn, wt, tri});
  }
  const total = parts.reduce((s, p) => s + p.tri.length / 3, 0);
  for (const {joint, pos, jn, wt, tri} of parts) {
    const [sim, err] = MeshoptSimplifier.simplify(Uint32Array.from(tri), Float32Array.from(pos), 3, Math.min(tri.length, Math.round(targetTris * tri.length / 3 / total) * 3), .01, ['LockBorder']);
    console.log('arm', joint ? 'joints' : 'main', tri.length / 3, '->', sim.length / 3, 'err', err.toFixed(4));
    const nrm = new Float64Array(pos.length), P3 = i => pos.slice(i*3, i*3+3), used = new Map();
    for (let i = 0; i < sim.length; i += 3) { const [a, b, c] = [P3(sim[i]), P3(sim[i+1]), P3(sim[i+2])], u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]), n = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]]; for (let k = 0; k < 3; k++) for (let a2 = 0; a2 < 3; a2++) nrm[sim[i+k]*3+a2] += n[a2]; }
    for (const i of sim) { let o = used.get(i); if (o == null) { o = out.p.length / 3; used.set(i, o); out.p.push(...P3(i)); const n = [nrm[i*3], nrm[i*3+1], nrm[i*3+2]], l = Math.hypot(...n) || 1; out.n.push(...n.map(x => x / l)); out.c.push(255, 255, 255, joint ? 2 : 1); out.j.push(...jn.slice(i*4, i*4+4)); out.w.push(...wt.slice(i*4, i*4+4)); } out.idx.push(o); }
  }
  const parent = ARM.map((n, i) => i < 3 ? i - 1 : (i - 3) % 3 ? i - 1 : 2), inv = ARM.map(n => Array.from(g.ibm.subarray(names.indexOf(n) * 16, names.indexOf(n) * 16 + 16))), bind = inv.map(m => M4.invert(m));
  const fingers = W => ARM.slice(3).map((n, i) => quat(M4.mul(M4.invert(W[ARM[parent[i + 3]]]), W[n])).map(x => +x.toFixed(4)));
  return {mesh: out, parent, invBind: inv.flat(), t: ARM.map((n, i) => i ? M4.mul(M4.invert(bind[parent[i]]), bind[i]).slice(12, 15).map(x => +x.toFixed(5)) : [0, 0, 0]),
    poses: {flat: fingers(A.pose(null)), loose: fingers(B.pose('Slide_Loop', 1)), fist: fingers(A.pose('Idle_Loop', 0)), grip: fingers(grip)}};
}

// ---------- animations: [source clip, output name, fps, start, end]
const CLIPS = [
  [A, 'Pistol_Idle_Loop', 'idle', 15], [A, 'Walk_Loop', 'walk', 20], [A, 'Jog_Fwd_Loop', 'run', 30], [A, 'Sprint_Loop', 'sprint', 30], [A, 'Crouch_Idle_Loop', 'crouch', 10], [A, 'Crouch_Fwd_Loop', 'sneak', 20],
  [A, 'Jump_Start', 'jump', 30, .25, .9], [A, 'Jump_Loop', 'fall', 10], [A, 'Jump_Land', 'land', 30, 0, .55], [A, 'Roll', 'roll', 30], [A, 'Hit_Chest', 'hit', 30], [A, 'Death01', 'death', 24],
  [B, 'ClimbUp_1m', 'climb', 30], [B, 'Slide_Loop', 'slide', 10], [B, 'NinjaJump_Idle_Loop', 'tuck', 10]
];
const quat = m => { const t = m[0] + m[5] + m[10]; let q; if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m[6]-m[9])/s, (m[8]-m[2])/s, (m[1]-m[4])/s, s/4]; } else if (m[0] > m[5] && m[0] > m[10]) { const s = Math.sqrt(1 + m[0] - m[5] - m[10]) * 2; q = [s/4, (m[4]+m[1])/s, (m[8]+m[2])/s, (m[6]-m[9])/s]; } else if (m[5] > m[10]) { const s = Math.sqrt(1 + m[5] - m[0] - m[10]) * 2; q = [(m[4]+m[1])/s, s/4, (m[9]+m[6])/s, (m[8]-m[2])/s]; } else { const s = Math.sqrt(1 + m[10] - m[0] - m[5]) * 2; q = [(m[8]+m[2])/s, (m[9]+m[6])/s, s/4, (m[1]-m[4])/s]; } const l = Math.hypot(...q); return q.map(x => x / l); };
const arm = buildArm(A, 3200);
const clips = {}, rootInv = M4.invert(bodies[0].armature);
for (const [g, src, name, fps, t0 = 0, t1] of CLIPS) {
  const end = Math.min(t1 ?? 1e9, g.pose(src, 0).duration), frames = Math.max(2, Math.round((end - t0) * fps) + 1), rot = new Int16Array(frames * BONES.length * 4), trans = new Float32Array(frames * 3);
  for (let f = 0; f < frames; f++) {
    const W = g.pose(src, Math.min(end, t0 + f / fps));
    BONES.forEach((b, i) => { const p = bodies[0].joints[i].parent, L = p < 0 ? M4.mul(rootInv, W[b]) : M4.mul(M4.invert(W[BONES[p]]), W[b]); quat(L).forEach((x, c) => { rot[(f * BONES.length + i) * 4 + c] = Math.round(x * 32767); }); if (!i) trans.set(L.slice(12, 15), f * 3); });
  }
  clips[name] = {frames, fps, duration: (frames - 1) / fps, rot, trans};
}

// ---------- guns: gun frame in metres, origin at the trigger hand, x right, y up, muzzle at -z.
// [file, real length, trigger-hand origin in model units, fore-end distance, axes]
const ALONG_X = {right: 2, up: 1, fwd: 0, s: [1, 1, 1]}, RPG = {right: 1, up: 0, fwd: 2, s: [1, -1, -1]};
const GUNS = {rifle: ['K2lXTYFSLC', .88, [-.05, .02, 0], .29, ALONG_X], smg: ['7ehatxr7FY', .68, [-.22, .0, 0], .25, ALONG_X], shotgun: ['ZmPTnh7njL', .98, [-.2, -.05, 0], .37, ALONG_X], sniper: ['XCIC2Ae4Rb', 1.16, [.1, -.05, 0], .31, ALONG_X], rocket: ['eJNzLpBsEt', 1.15, [.12, 0, .1], .14, RPG]};
const srgb = c => Math.round(255 * Math.min(1, c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055));
// The launcher is coloured by a palette image: areas of it by u, v.
const palette = (u, v) => u < .2 ? [38, 39, 42] : u > .6 ? [123, 129, 129] : v > .6 ? [118, 124, 80] : [112, 82, 60];
const weapons = {};
for (const [key, [file, len, origin, gz, ax]] of Object.entries(GUNS)) {
  const g = readGlb(path.join(gunDir, file + '.glb')), r = {p: [], n: [], c: [], idx: []}; let lo = 9e9, hi = -9e9;
  const axes = v => [v[ax.right] * ax.s[0], v[ax.up] * ax.s[1], -v[ax.fwd] * ax.s[2]], o = axes(origin);
  g.json.nodes.forEach((n, i) => {
    if (n.mesh == null) return; const m = g.world(i), zero = M4.point(m, [0, 0, 0]);
    for (const prim of g.json.meshes[n.mesh].primitives) {
      const P = g.acc(prim.attributes.POSITION), N = g.acc(prim.attributes.NORMAL), U = prim.attributes.TEXCOORD_0 != null ? g.acc(prim.attributes.TEXCOORD_0) : null, mt = g.json.materials[prim.material].pbrMetallicRoughness, base = r.p.length / 3;
      const flat = mt.baseColorTexture ? null : mt.baseColorFactor.slice(0, 3).map(c => srgb(c * 1.9));
      for (let v = 0; v < P.length / 3; v++) {
        const q = axes(M4.point(m, [P[v*3], P[v*3+1], P[v*3+2]])), d = axes(M4.point(m, [N[v*3], N[v*3+1], N[v*3+2]]).map((x, k) => x - zero[k])), l = Math.hypot(...d) || 1;
        r.p.push(...q.map((x, k) => x - o[k])); r.n.push(...d.map(x => x / l)); r.c.push(...(flat || palette(U[v*2], U[v*2+1])), 255); lo = Math.min(lo, q[2]); hi = Math.max(hi, q[2]);
      }
      for (const k of g.acc(prim.indices)) r.idx.push(base + k);
    }
  });
  const scale = len / (hi - lo), P = r.p.map(x => x * scale), pick = c => P.filter((_, i) => i % 3 === c), front = -pick(2).reduce((a, b) => Math.min(a, b)), back = pick(2).reduce((a, b) => Math.max(a, b)), top = pick(1).reduce((a, b) => Math.max(a, b));
  // underside of the fore-end (measured on faces, big faces have no vertex there), where the left hand holds it
  let low = 9; for (let i = 0; i < r.idx.length; i += 3) for (let e = 0; e < 3; e++) { const a = r.idx[i + e] * 3, b = r.idx[i + (e + 1) % 3] * 3, za = P[a + 2], zb = P[b + 2]; if ((za + gz) * (zb + gz) <= 0 && za !== zb) { const t = (-gz - za) / (zb - za); low = Math.min(low, P[a + 1] + (P[b + 1] - P[a + 1]) * t); } }
  weapons[key] = {p: P, n: r.n, c: r.c, idx: r.idx, info: {front, back, top, grip: [0, Math.max(-.07, low), -gz]}};
  console.log(key, 'tris', r.idx.length / 3, 'front', front.toFixed(3), 'back', back.toFixed(3), 'top', top.toFixed(3), 'grip', weapons[key].info.grip.map(x => x.toFixed(3)).join());
}

// ---------- write
const chunks = []; let offset = 0;
const push = typed => { const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength), pad = (4 - (buf.length % 4)) % 4; chunks.push(buf, Buffer.alloc(pad)); const at = offset; offset += buf.length + pad; return at; };
function weldMesh(m, skinned) { // merge identical vertices
  const seen = new Map(), o = {p: [], n: [], c: [], j: [], w: [], idx: []};
  for (const i of m.idx) { const k = [...m.p.slice(i*3, i*3+3).map(x => Math.round(x * 5e3)), ...m.n.slice(i*3, i*3+3).map(x => Math.round(x * 60)), ...m.c.slice(i*4, i*4+4)].join(); let t = seen.get(k); if (t == null) { t = o.p.length / 3; seen.set(k, t); o.p.push(...m.p.slice(i*3, i*3+3)); o.n.push(...m.n.slice(i*3, i*3+3)); o.c.push(...m.c.slice(i*4, i*4+4)); if (skinned) { o.j.push(...m.j.slice(i*4, i*4+4)); o.w.push(...m.w.slice(i*4, i*4+4)); } } o.idx.push(t); }
  return o;
}
function pack(src, skinned, low = skinned) {
  const m = weldMesh(src, skinned), vc = m.p.length / 3, q = Math.max(...m.p.map(Math.abs)) / 32767, r = {vertexCount: vc, indexCount: m.idx.length, q};
  if (vc > 65535) throw new Error('too many vertices');
  const p4 = new Int16Array(vc * 4), n4 = new Int8Array(vc * 4); for (let i = 0; i < vc; i++) for (let c = 0; c < 3; c++) { p4[i*4+c] = Math.round(m.p[i*3+c] / q); n4[i*4+c] = Math.round(m.n[i*3+c] * 127); }
  r.pos = push(p4); r.nrm = push(n4); r.col = push(Uint8Array.from(m.c));
  if (skinned) { r.jnt = push(Uint8Array.from(m.j)); const w = new Uint8Array(vc * 4); for (let i = 0; i < vc; i++) { let s = 0; for (let c = 1; c < 4; c++) { w[i*4+c] = Math.round(m.w[i*4+c] * 255); s += w[i*4+c]; } w[i*4] = 255 - s; } r.wgt = push(w); }
  r.idx = push(Uint16Array.from(m.idx));
  if (low) { const low = MeshoptSimplifier.simplify(Uint32Array.from(m.idx), Float32Array.from(m.p), 3, 1700 * 3, .05, ['LockBorder'])[0]; r.low = push(Uint16Array.from(low)); r.lowCount = low.length; console.log('low detail', low.length / 3); }
  return r;
}
const meta = {version: 2, bones: BONES, parents: bodies[0].joints.map(j => j.parent), armature: bodies[0].armature,
  bodies: bodies.map(b => ({t: b.joints.map(j => j.t), r: b.joints.map(j => j.r), invBind: push(Float32Array.from(b.invBind)), mesh: pack(b.mesh, true)})),
  arm: {parent: arm.parent, t: arm.t, poses: arm.poses, invBind: push(Float32Array.from(arm.invBind)), mesh: pack(arm.mesh, true, false)},
  // hand orientation while a gun points straight ahead (+z) in model space
  handR: grip.hand_r.slice(0, 12), handL: grip.hand_l.slice(0, 12), palmR: M4.point(M4.invert(grip.hand_r), grip.index_01_r.slice(12, 15)), palmL: M4.point(M4.invert(grip.hand_l), grip.middle_01_l.slice(12, 15)),
  clips: Object.fromEntries(Object.entries(clips).map(([k, c]) => [k, {frames: c.frames, fps: c.fps, duration: c.duration, rot: push(c.rot), trans: push(c.trans)}])),
  weapons: Object.fromEntries(Object.entries(weapons).map(([k, w]) => [k, {...w.info, mesh: pack(w, false)}]))};
const json = Buffer.from(JSON.stringify(meta)), jpad = (4 - ((json.length + 8) % 4)) % 4, header = Buffer.alloc(8); header.write('MF02', 0); header.writeUInt32LE(json.length + jpad, 4);
fs.writeFileSync(outFile, Buffer.concat([header, json, Buffer.alloc(jpad, 32), ...chunks]));
console.log('wrote', fs.statSync(outFile).size, 'bytes; body verts', meta.bodies.map(b => b.mesh.vertexCount).join(), 'tris', meta.bodies.map(b => b.mesh.indexCount / 3).join(), 'clips', Object.entries(clips).map(([k, c]) => k + ':' + c.duration.toFixed(2)).join(' '));
