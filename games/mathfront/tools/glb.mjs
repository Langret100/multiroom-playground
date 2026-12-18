// Minimal binary-glTF reader and 4x4 matrix helpers for the asset builder.
import fs from 'node:fs';

export const M4 = {
  ident: () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
  mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k*4+r] * b[c*4+k]; o[c*4+r] = s; } return o; },
  trs(t, q, s) {
    const [x,y,z,w] = q || [0,0,0,1], S = s || [1,1,1], T = t || [0,0,0], xx=x*x, yy=y*y, zz=z*z, xy=x*y, xz=x*z, yz=y*z, wx=w*x, wy=w*y, wz=w*z;
    return [(1-2*(yy+zz))*S[0], 2*(xy+wz)*S[0], 2*(xz-wy)*S[0], 0, 2*(xy-wz)*S[1], (1-2*(xx+zz))*S[1], 2*(yz+wx)*S[1], 0, 2*(xz+wy)*S[2], 2*(yz-wx)*S[2], (1-2*(xx+yy))*S[2], 0, T[0], T[1], T[2], 1];
  },
  invert(m) {
    const inv = new Array(16), [a00,a01,a02,a03,a10,a11,a12,a13,a20,a21,a22,a23,a30,a31,a32,a33] = m;
    const b00=a00*a11-a01*a10,b01=a00*a12-a02*a10,b02=a00*a13-a03*a10,b03=a01*a12-a02*a11,b04=a01*a13-a03*a11,b05=a02*a13-a03*a12,b06=a20*a31-a21*a30,b07=a20*a32-a22*a30,b08=a20*a33-a23*a30,b09=a21*a32-a22*a31,b10=a21*a33-a23*a31,b11=a22*a33-a23*a32;
    const det = 1/(b00*b11-b01*b10+b02*b09+b03*b08-b04*b07+b05*b06);
    inv[0]=(a11*b11-a12*b10+a13*b09)*det;inv[1]=(a02*b10-a01*b11-a03*b09)*det;inv[2]=(a31*b05-a32*b04+a33*b03)*det;inv[3]=(a22*b04-a21*b05-a23*b03)*det;
    inv[4]=(a12*b08-a10*b11-a13*b07)*det;inv[5]=(a00*b11-a02*b08+a03*b07)*det;inv[6]=(a32*b02-a30*b05-a33*b01)*det;inv[7]=(a20*b05-a22*b02+a23*b01)*det;
    inv[8]=(a10*b10-a11*b08+a13*b06)*det;inv[9]=(a01*b08-a00*b10-a03*b06)*det;inv[10]=(a30*b04-a31*b02+a33*b00)*det;inv[11]=(a21*b02-a20*b04-a23*b00)*det;
    inv[12]=(a11*b07-a10*b09-a12*b06)*det;inv[13]=(a00*b09-a01*b07+a02*b06)*det;inv[14]=(a31*b01-a30*b03-a32*b00)*det;inv[15]=(a20*b03-a21*b01+a22*b00)*det;
    return inv;
  },
  point: (m, p) => [m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12], m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13], m[2]*p[0]+m[6]*p[1]+m[10]*p[2]+m[14]]
};

export function readGlb(file) {
  const glb = fs.readFileSync(file), jsonLen = glb.readUInt32LE(12), json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString()), bin = glb.subarray(20 + jsonLen + 8);
  const COMP = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16}, SIZE = {5126: 4, 5125: 4, 5123: 2, 5122: 2, 5121: 1, 5120: 1}, cache = new Map();
  function acc(i) {
    if (cache.has(i)) return cache.get(i);
    const a = json.accessors[i], bv = json.bufferViews[a.bufferView], n = COMP[a.type], size = SIZE[a.componentType], stride = bv.byteStride || n * size, base = (bv.byteOffset || 0) + (a.byteOffset || 0), out = new Float64Array(a.count * n);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) {
      const o = base + k * stride + c * size; let v;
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
    cache.set(i, out); return out;
  }
  const parent = new Map(); json.nodes.forEach((n, i) => (n.children || []).forEach(c => parent.set(c, i)));
  function sample(sampler, t, comps) {
    const times = acc(sampler.input), vals = acc(sampler.output);
    if (t <= times[0]) return Array.from(vals.subarray(0, comps));
    if (t >= times[times.length - 1]) return Array.from(vals.subarray((times.length - 1) * comps, times.length * comps));
    let k = 0; while (times[k + 1] < t) k++;
    const f = sampler.interpolation === 'STEP' ? 0 : (t - times[k]) / (times[k + 1] - times[k]), a = vals.subarray(k * comps, k * comps + comps), b = vals.subarray((k + 1) * comps, (k + 1) * comps + comps);
    if (comps !== 4) return [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * f);
    const s = a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3] < 0 ? -1 : 1, q = [0, 1, 2, 3].map(i => a[i] * (1 - f) + b[i] * f * s), l = Math.hypot(...q);
    return q.map(x => x / l);
  }
  const nodeLocal = n => n.matrix ? n.matrix.slice() : M4.trs(n.translation, n.rotation, n.scale);
  const world = i => { let m = nodeLocal(json.nodes[i]); for (let p = parent.get(i); p != null; p = parent.get(p)) m = M4.mul(nodeLocal(json.nodes[p]), m); return m; };
  // World matrices of every joint (by name) for an animation at time t, or the rest pose.
  function pose(name, t = 0) {
    const anim = name && json.animations.find(a => a.name === name || a.name.split('|').pop() === name), by = new Map(), W = new Map(), out = {};
    if (name && !anim) throw new Error('missing clip ' + name);
    for (const c of anim ? anim.channels : []) { if (!by.has(c.target.node)) by.set(c.target.node, {}); by.get(c.target.node)[c.target.path] = anim.samplers[c.sampler]; }
    const local = i => { const n = json.nodes[i], ch = by.get(i); if (!ch) return nodeLocal(n); return M4.trs(ch.translation ? sample(ch.translation, t, 3) : n.translation, ch.rotation ? sample(ch.rotation, t, 4) : n.rotation, ch.scale ? sample(ch.scale, t, 3) : n.scale); };
    const walk = i => { if (W.has(i)) return W.get(i); const p = parent.get(i), m = p == null ? local(i) : M4.mul(walk(p), local(i)); W.set(i, m); return m; };
    for (const j of json.skins[0].joints) out[json.nodes[j].name] = walk(j);
    out.duration = anim ? Math.max(...anim.samplers.map(s => json.accessors[s.input].max[0])) : 0;
    return out;
  }
  const skin = json.skins && json.skins[0];
  return {json, bin, acc, parent, sample, world, pose, skin, ibm: skin && acc(skin.inverseBindMatrices)};
}
