// Builds assets/soldier.bin from Quaternius "Character Soldier" (CC0, poly.pizza/m/PpLF4rt4ah).
// Usage: node games/mathfront/tools/build-assets.mjs <soldier.glb>
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const src = process.argv[2];
if (!src) throw new Error('usage: build-assets.mjs <soldier.glb>');
const outFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'soldier.bin');

// ---------- glTF reading ----------
const glb = fs.readFileSync(src);
const jsonLen = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLen).toString());
const bin = glb.subarray(20 + jsonLen + 8);
const COMP = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16};
function acc(i) {
  const a = gltf.accessors[i], bv = gltf.bufferViews[a.bufferView], n = COMP[a.type];
  const size = {5126: 4, 5125: 4, 5123: 2, 5122: 2, 5121: 1, 5120: 1}[a.componentType];
  const stride = bv.byteStride || n * size, base = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const out = new Float64Array(a.count * n);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) {
    const o = base + k * stride + c * size;
    let v;
    switch (a.componentType) {
      case 5126: v = bin.readFloatLE(o); break;
      case 5125: v = bin.readUInt32LE(o); break;
      case 5123: v = bin.readUInt16LE(o); if (a.normalized) v /= 65535; break;
      case 5122: v = bin.readInt16LE(o); if (a.normalized) v = Math.max(-1, v / 32767); break;
      case 5121: v = bin.readUInt8(o); if (a.normalized) v /= 255; break;
      case 5120: v = bin.readInt8(o); if (a.normalized) v = Math.max(-1, v / 127); break;
    }
    out[k * n + c] = v;
  }
  return out;
}

// ---------- math ----------
const I4 = () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
function mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k*4+r] * b[c*4+k]; o[c*4+r] = s; } return o; }
function trs(t = [0,0,0], q = [0,0,0,1], s = [1,1,1]) {
  const [x,y,z,w] = q, xx=x*x, yy=y*y, zz=z*z, xy=x*y, xz=x*z, yz=y*z, wx=w*x, wy=w*y, wz=w*z;
  return [(1-2*(yy+zz))*s[0], 2*(xy+wz)*s[0], 2*(xz-wy)*s[0], 0,
          2*(xy-wz)*s[1], (1-2*(xx+zz))*s[1], 2*(yz+wx)*s[1], 0,
          2*(xz+wy)*s[2], 2*(yz-wx)*s[2], (1-2*(xx+yy))*s[2], 0,
          t[0], t[1], t[2], 1];
}
const nodeLocal = n => n.matrix ? n.matrix.slice() : trs(n.translation, n.rotation, n.scale);
function invert(m) {
  const inv = new Array(16), [a00,a01,a02,a03,a10,a11,a12,a13,a20,a21,a22,a23,a30,a31,a32,a33] = m;
  const b00=a00*a11-a01*a10,b01=a00*a12-a02*a10,b02=a00*a13-a03*a10,b03=a01*a12-a02*a11,b04=a01*a13-a03*a11,b05=a02*a13-a03*a12,b06=a20*a31-a21*a30,b07=a20*a32-a22*a30,b08=a20*a33-a23*a30,b09=a21*a32-a22*a31,b10=a21*a33-a23*a31,b11=a22*a33-a23*a32;
  const det = 1/(b00*b11-b01*b10+b02*b09+b03*b08-b04*b07+b05*b06);
  inv[0]=(a11*b11-a12*b10+a13*b09)*det;inv[1]=(a02*b10-a01*b11-a03*b09)*det;inv[2]=(a31*b05-a32*b04+a33*b03)*det;inv[3]=(a22*b04-a21*b05-a23*b03)*det;
  inv[4]=(a12*b08-a10*b11-a13*b07)*det;inv[5]=(a00*b11-a02*b08+a03*b07)*det;inv[6]=(a32*b02-a30*b05-a33*b01)*det;inv[7]=(a20*b05-a22*b02+a23*b01)*det;
  inv[8]=(a10*b10-a11*b08+a13*b06)*det;inv[9]=(a01*b08-a00*b10-a03*b06)*det;inv[10]=(a30*b04-a31*b02+a33*b00)*det;inv[11]=(a21*b02-a20*b04-a23*b00)*det;
  inv[12]=(a11*b07-a10*b09-a12*b06)*det;inv[13]=(a00*b09-a01*b07+a02*b06)*det;inv[14]=(a31*b01-a30*b03-a32*b00)*det;inv[15]=(a20*b03-a21*b01+a22*b00)*det;
  return inv;
}
const xform = (m, x, y, z) => [m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]];
const xdir = (m, x, y, z) => { const v = [m[0]*x+m[4]*y+m[8]*z, m[1]*x+m[5]*y+m[9]*z, m[2]*x+m[6]*y+m[10]*z], l = Math.hypot(...v) || 1; return v.map(c => c / l); };
const toSrgb = c => c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;

// ---------- hierarchy ----------
const parentOf = new Map();
gltf.nodes.forEach((n, i) => (n.children || []).forEach(c => parentOf.set(c, i)));
const worldOf = i => { let m = nodeLocal(gltf.nodes[i]); for (let p = parentOf.get(i); p != null; p = parentOf.get(p)) m = mul(nodeLocal(gltf.nodes[p]), m); return m; };

const skin = gltf.skins[0];
const jointNodes = skin.joints.slice();
// Order joints parents-first so runtime can compute world matrices in one pass.
const order = [];
const visit = j => { if (order.includes(j)) return; const p = parentOf.get(j); if (jointNodes.includes(p)) visit(p); order.push(j); };
jointNodes.forEach(visit);
const remap = new Map(order.map((node, i) => [node, i]));
const gltfJointToOurs = jointNodes.map(n => remap.get(n));
const ibm = acc(skin.inverseBindMatrices);
const joints = order.map(node => {
  const n = gltf.nodes[node], p = parentOf.get(node);
  const k = jointNodes.indexOf(node);
  return {name: n.name, parent: remap.has(p) ? remap.get(p) : -1, t: n.translation || [0,0,0], r: n.rotation || [0,0,0,1], s: n.scale || [1,1,1], invBind: Array.from(ibm.subarray(k * 16, k * 16 + 16))};
});
// Transform from the top joint's parent chain (CharacterArmature) into model space.
const topParent = parentOf.get(order[0]);
const armature = topParent != null ? worldOf(topParent) : I4();

// ---------- meshes ----------
const MAT = gltf.materials.map(m => m.name);
const teamFlag = name => name === 'Character_Main' ? 1 : name === 'Pants' ? 2 : 255;
const matColor = i => (gltf.materials[i].pbrMetallicRoughness?.baseColorFactor || [1,1,1,1]).slice(0, 3).map(toSrgb);

function gatherMesh(meshIndex, place) {
  // place(position, normal) -> {p, n, j:[4], w:[4]} in output space
  const out = {p: [], n: [], c: [], j: [], w: [], idx: []};
  for (const prim of gltf.meshes[meshIndex].primitives) {
    const P = acc(prim.attributes.POSITION), N = acc(prim.attributes.NORMAL), base = out.p.length / 3;
    const J = prim.attributes.JOINTS_0 != null ? acc(prim.attributes.JOINTS_0) : null, W = J ? acc(prim.attributes.WEIGHTS_0) : null;
    const col = matColor(prim.material), flag = teamFlag(MAT[prim.material]);
    const count = P.length / 3;
    for (let v = 0; v < count; v++) {
      const r = place([P[v*3], P[v*3+1], P[v*3+2]], [N[v*3], N[v*3+1], N[v*3+2]], J ? [J[v*4], J[v*4+1], J[v*4+2], J[v*4+3]].map(x => gltfJointToOurs[x]) : null, W ? [W[v*4], W[v*4+1], W[v*4+2], W[v*4+3]] : null);
      out.p.push(...r.p); out.n.push(...r.n); out.c.push(...col.map(x => Math.round(x * 255)), flag);
      out.j.push(...(r.j || [0,0,0,0])); out.w.push(...(r.w || [1,0,0,0]));
    }
    const ix = prim.indices != null ? acc(prim.indices) : Float64Array.from({length: count}, (_, i) => i);
    for (const i of ix) out.idx.push(base + i);
  }
  return out;
}

// Skinned body: positions as-is (bind space). Rigid parts parented to joints become weight-1 skinned verts.
const body = {p: [], n: [], c: [], j: [], w: [], idx: []};
function append(dst, src) { const base = dst.p.length / 3; for (const k of ['p','n','c','j','w']) dst[k].push(...src[k]); for (const i of src.idx) dst.idx.push(base + i); }
const bodyNode = gltf.nodes.findIndex(n => n.skin != null);
append(body, gatherMesh(gltf.nodes[bodyNode].mesh, (p, n, j, w) => ({p, n, j, w})));
const attachments = {};
const WEAPON_NAMES = {AK: 'rifle', SMG: 'smg', Shotgun: 'shotgun', Sniper_2: 'sniper', RocketLauncher: 'rocket'};
gltf.nodes.forEach((n, i) => {
  if (n.mesh == null || n.skin != null) return;
  const parent = parentOf.get(i);
  if (!remap.has(parent)) return;
  const jointIndex = remap.get(parent), local = nodeLocal(n);
  if (['Head', 'ShoulderPad.L', 'ShoulderPad.R'].includes(n.name)) {
    // bind world of joint = armature * inverse(invBind)? Use inverse of inverse-bind for bind pose world.
    const bindWorld = invert(joints[jointIndex].invBind);
    const m = mul(bindWorld, local);
    append(body, gatherMesh(n.mesh, (p, nn) => ({p: xform(m, ...p), n: xdir(m, ...nn), j: [jointIndex, 0, 0, 0], w: [1, 0, 0, 0]})));
  } else if (WEAPON_NAMES[n.name]) {
    attachments[WEAPON_NAMES[n.name]] = {joint: jointIndex, mesh: gatherMesh(n.mesh, (p, nn) => ({p: xform(local, ...p), n: xdir(local, ...nn)}))};
  }
});

// ---------- animations ----------
const CLIPS = {Idle: 'idle', Idle_Shoot: 'aim', Run_Gun: 'run', Duck: 'crouch', Death: 'death', HitReact: 'hit', Jump_Idle: 'jump'};
const FPS = 30;
function sampleChannel(sampler, t, comps) {
  const times = acc(sampler.input), vals = acc(sampler.output);
  if (t <= times[0]) return Array.from(vals.subarray(0, comps));
  if (t >= times[times.length - 1]) return Array.from(vals.subarray((times.length - 1) * comps, times.length * comps));
  let k = 0; while (times[k + 1] < t) k++;
  const f = sampler.interpolation === 'STEP' ? 0 : (t - times[k]) / (times[k + 1] - times[k]);
  const a = vals.subarray(k * comps, k * comps + comps), b = vals.subarray((k + 1) * comps, (k + 1) * comps + comps);
  if (comps === 4) {
    let d = a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3], s = d < 0 ? -1 : 1; d *= s;
    let wa = 1 - f, wb = f * s;
    if (d < 0.9995) { const th = Math.acos(d), sn = Math.sin(th); wa = Math.sin((1 - f) * th) / sn; wb = Math.sin(f * th) / sn * s; }
    const q = [0,1,2,3].map(i => a[i] * wa + b[i] * wb), l = Math.hypot(...q);
    return q.map(x => x / l);
  }
  return [0,1,2].map(i => a[i] + (b[i] - a[i]) * f);
}
const clips = {};
for (const anim of gltf.animations) {
  const short = anim.name.split('|').pop();
  if (!CLIPS[short]) continue;
  let dur = 0; for (const s of anim.samplers) { const a = gltf.accessors[s.input]; dur = Math.max(dur, a.max[0]); }
  const frames = Math.max(2, Math.round(dur * FPS) + 1);
  const rot = new Int16Array(frames * joints.length * 4);
  const transJoints = [];
  const byNode = new Map();
  for (const ch of anim.channels) { if (!byNode.has(ch.target.node)) byNode.set(ch.target.node, {}); byNode.get(ch.target.node)[ch.target.path] = anim.samplers[ch.sampler]; }
  for (const [node, ch] of byNode) if (ch.translation && remap.has(node)) transJoints.push(remap.get(node));
  const trans = new Float32Array(frames * transJoints.length * 3);
  for (let f = 0; f < frames; f++) {
    const t = Math.min(dur, f / FPS);
    joints.forEach((jt, ji) => {
      const ch = byNode.get(order[ji]) || {};
      const q = ch.rotation ? sampleChannel(ch.rotation, t, 4) : jt.r;
      for (let c = 0; c < 4; c++) rot[(f * joints.length + ji) * 4 + c] = Math.round(q[c] * 32767);
    });
    transJoints.forEach((ji, k) => { const v = sampleChannel(byNode.get(order[ji]).translation, t, 3); trans.set(v, (f * transJoints.length + k) * 3); });
  }
  clips[CLIPS[short]] = {frames, duration: dur, transJoints, rot, trans};
}

// ---------- normalise height to 1.80m, feet at y=0 ----------
// Measure the body exactly as the runtime skins it (idle frame 0, armature space).
const idle = clips.idle, Wp = [];
joints.forEach((j, i) => {
  const q = [0, 1, 2, 3].map(c => idle.rot[i * 4 + c] / 32767), ti = idle.transJoints.indexOf(i);
  const t = ti >= 0 ? Array.from(idle.trans.subarray(ti * 3, ti * 3 + 3)) : j.t;
  const local = trs(t, q, j.s); Wp[i] = j.parent < 0 ? mul(armature, local) : mul(Wp[j.parent], local);
});
const Sk = Wp.map((w, i) => mul(w, joints[i].invBind));
let minY = Infinity, maxY = -Infinity;
for (let v = 0; v < body.p.length / 3; v++) {
  let y = 0; for (let k = 0; k < 4; k++) { const w = body.w[v * 4 + k]; if (w) y += w * xform(Sk[body.j[v * 4 + k]], body.p[v * 3], body.p[v * 3 + 1], body.p[v * 3 + 2])[1]; }
  minY = Math.min(minY, y); maxY = Math.max(maxY, y);
}
const unit = 1.80 / (maxY - minY);

// ---------- write ----------
const chunks = [], meta = {version: 1, unit, footY: minY, armature, joints: joints.map(j => ({name: j.name, parent: j.parent, t: j.t, r: j.r, s: j.s})), body: null, attachments: {}, clips: {}};
let offset = 0;
function push(typed) { const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength); const pad = (4 - (buf.length % 4)) % 4; chunks.push(buf, Buffer.alloc(pad)); const at = offset; offset += buf.length + pad; return at; }
function packMesh(m, skinned) {
  const vc = m.p.length / 3, r = {vertexCount: vc, indexCount: m.idx.length};
  r.pos = push(Float32Array.from(m.p));
  r.nrm = push(Int8Array.from(m.n.flatMap((_, i) => i % 3 === 2 ? [Math.round(m.n[i] * 127), 0] : [Math.round(m.n[i] * 127)])));
  r.col = push(Uint8Array.from(m.c));
  if (skinned) {
    r.jnt = push(Uint8Array.from(m.j));
    r.wgt = push(Uint8Array.from(m.w.map((v, i) => i % 4 === 0 ? 0 : Math.round(v * 255))).map((v, i, arr) => i % 4 === 0 ? 255 - arr[i+1] - arr[i+2] - arr[i+3] : v));
  }
  r.idx = push(Uint16Array.from(m.idx));
  if (vc > 65535) throw new Error('too many vertices');
  return r;
}
meta.invBind = push(Float32Array.from(joints.flatMap(j => j.invBind)));
meta.body = packMesh(body, true);
for (const [k, a] of Object.entries(attachments)) meta.attachments[k] = {joint: a.joint, ...packMesh(a.mesh, false)};
for (const [k, c] of Object.entries(clips)) meta.clips[k] = {frames: c.frames, duration: c.duration, transJoints: c.transJoints, rot: push(c.rot), trans: push(c.trans)};
const json = Buffer.from(JSON.stringify(meta)); const jpad = (4 - ((json.length + 8) % 4)) % 4;
const header = Buffer.alloc(8); header.write('MF01', 0); header.writeUInt32LE(json.length + jpad, 4);
fs.writeFileSync(outFile, Buffer.concat([header, json, Buffer.alloc(jpad, 32), ...chunks]));
console.log('wrote', outFile, fs.statSync(outFile).size, 'bytes; joints', joints.length, 'body verts', body.p.length / 3, 'tris', body.idx.length / 3, 'clips', Object.keys(clips).join(','), 'weapons', Object.keys(attachments).join(','));
