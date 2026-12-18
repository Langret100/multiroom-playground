// MATHFRONT renderer: WebGL1, procedural textures, baked sun shadow map, GPU-skinned soldiers,
// first-person viewmodel and particle effects. Designed for a stable 60 fps at native FHD on
// low-end laptops: the static world is a handful of batched draws and the shadow map is
// rendered once at load.
(function (root) {
'use strict';
const C = root.MathfrontCore;

// ------------------------------------------------------------------ math
const M = {
  ident: () => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  mul(o, a, b) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7], a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    for (let i = 0; i < 4; i++) { const b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
      o[i * 4] = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3; o[i * 4 + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3; o[i * 4 + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3; o[i * 4 + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3; }
    return o;
  },
  persp(o, fovy, aspect, near, far) { const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far); o.fill(0); o[0] = f / aspect; o[5] = f; o[10] = (far + near) * nf; o[11] = -1; o[14] = 2 * far * near * nf; return o; },
  ortho(o, l, r, b, t, n, f) { o.fill(0); o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n); o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); o[15] = 1; return o; },
  basisView(o, r, u, f, e) { // rows r,u,-f ; translation -eye
    o[0] = r[0]; o[4] = r[1]; o[8] = r[2]; o[1] = u[0]; o[5] = u[1]; o[9] = u[2]; o[2] = -f[0]; o[6] = -f[1]; o[10] = -f[2];
    o[3] = o[7] = o[11] = 0; o[12] = -(r[0] * e[0] + r[1] * e[1] + r[2] * e[2]); o[13] = -(u[0] * e[0] + u[1] * e[1] + u[2] * e[2]); o[14] = f[0] * e[0] + f[1] * e[1] + f[2] * e[2]; o[15] = 1; return o;
  },
  trs(o, t, q, s) {
    const x = q[0], y = q[1], z = q[2], w = q[3], xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
    o[0] = (1 - 2 * (yy + zz)) * s[0]; o[1] = 2 * (xy + wz) * s[0]; o[2] = 2 * (xz - wy) * s[0]; o[3] = 0;
    o[4] = 2 * (xy - wz) * s[1]; o[5] = (1 - 2 * (xx + zz)) * s[1]; o[6] = 2 * (yz + wx) * s[1]; o[7] = 0;
    o[8] = 2 * (xz + wy) * s[2]; o[9] = 2 * (yz - wx) * s[2]; o[10] = (1 - 2 * (xx + yy)) * s[2]; o[11] = 0;
    o[12] = t[0]; o[13] = t[1]; o[14] = t[2]; o[15] = 1; return o;
  },
  // Rotation about axis (unit) through point p, written into o.
  aroundPoint(o, axis, ang, p) {
    const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c, [x, y, z] = axis;
    o[0] = t * x * x + c; o[1] = t * x * y + s * z; o[2] = t * x * z - s * y; o[3] = 0;
    o[4] = t * x * y - s * z; o[5] = t * y * y + c; o[6] = t * y * z + s * x; o[7] = 0;
    o[8] = t * x * z + s * y; o[9] = t * y * z - s * x; o[10] = t * z * z + c; o[11] = 0;
    o[12] = p[0] - (o[0] * p[0] + o[4] * p[1] + o[8] * p[2]); o[13] = p[1] - (o[1] * p[0] + o[5] * p[1] + o[9] * p[2]); o[14] = p[2] - (o[2] * p[0] + o[6] * p[1] + o[10] * p[2]); o[15] = 1; return o;
  },
  model(o, x, y, z, yaw, sx = 1, sy = sx, sz = sx) { const c = Math.cos(yaw), s = Math.sin(yaw); o.fill(0); o[0] = c * sx; o[2] = -s * sx; o[5] = sy; o[8] = s * sz; o[10] = c * sz; o[12] = x; o[13] = y; o[14] = z; o[15] = 1; return o; }
};

// ------------------------------------------------------------------ procedural textures
function makeRng(seed) { let s = seed >>> 0 || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
function textureCanvas(kind) {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const x = cv.getContext('2d'), rnd = makeRng(kind * 7919 + 13);
  const fill = (c) => { x.fillStyle = c; x.fillRect(0, 0, S, S); };
  const speckle = (n, col, a, size = 2) => { for (let i = 0; i < n; i++) { x.globalAlpha = a * (0.4 + rnd() * .6); x.fillStyle = col; const s = size * (0.5 + rnd()); x.fillRect(rnd() * S, rnd() * S, s, s); } x.globalAlpha = 1; };
  const blotch = (n, cols, a, r0, r1) => { for (let i = 0; i < n; i++) { const r = r0 + rnd() * (r1 - r0), px = rnd() * S, py = rnd() * S; for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { const g = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, r); const c = cols[Math.floor(rnd() * cols.length)]; g.addColorStop(0, c.replace('A', a)); g.addColorStop(1, c.replace('A', 0)); x.fillStyle = g; x.fillRect(px + dx - r, py + dy - r, r * 2, r * 2); } } };
  const MAT = C.MAT;
  switch (kind) {
    case MAT.SAND: fill('#cbb38a'); blotch(26, ['rgba(176,146,104,A)', 'rgba(222,200,160,A)', 'rgba(190,160,118,A)'], .55, 18, 60); speckle(2600, '#8d7553', .35, 1.6); speckle(900, '#efe0c0', .4, 1.4); break;
    case MAT.STONE: { fill('#c9ad80'); blotch(18, ['rgba(180,150,105,A)', 'rgba(215,190,145,A)'], .5, 20, 60); const rows = 4; for (let r = 0; r < rows; r++) { const h = S / rows, off = r % 2 ? S / 4 : 0; x.fillStyle = 'rgba(95,75,50,.55)'; x.fillRect(0, r * h, S, 3); for (let c = 0; c < 3; c++) { const bx = (off + c * S / 2) % S; x.fillRect(bx, r * h, 3, h); } for (let c = 0; c < 2; c++) { const shade = .08 + rnd() * .12; x.fillStyle = `rgba(${rnd() < .5 ? '255,240,210' : '120,95,60'},${shade})`; x.fillRect((off + c * S / 2) % S + 3, r * h + 3, S / 2 - 3, h - 3); } } speckle(1800, '#7a6142', .3, 1.5); break; }
    case MAT.PLASTER: fill('#e2d2b4'); blotch(22, ['rgba(200,180,145,A)', 'rgba(240,228,205,A)', 'rgba(185,160,125,A)'], .45, 16, 70); speckle(2200, '#a48d68', .25, 1.4); x.strokeStyle = 'rgba(120,98,70,.35)'; x.lineWidth = 1; for (let i = 0; i < 5; i++) { x.beginPath(); let px = rnd() * S, py = rnd() * S; x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += (rnd() - .5) * 26; py += rnd() * 18; x.lineTo(px, py); } x.stroke(); } break;
    case MAT.WOOD: { fill('#8a6440'); const planks = 4; for (let p = 0; p < planks; p++) { const y0 = p * S / planks; x.fillStyle = `rgba(${rnd() < .5 ? '60,40,22' : '170,130,85'},${.12 + rnd() * .15})`; x.fillRect(0, y0, S, S / planks); x.strokeStyle = 'rgba(60,40,22,.35)'; for (let g = 0; g < 9; g++) { x.beginPath(); const gy = y0 + rnd() * S / planks; x.moveTo(0, gy); for (let k = 1; k <= 8; k++) x.lineTo(k * S / 8, gy + (rnd() - .5) * 4); x.stroke(); } x.fillStyle = 'rgba(40,26,14,.8)'; x.fillRect(0, y0, S, 3); } x.strokeStyle = 'rgba(40,26,14,.85)'; x.lineWidth = 10; x.strokeRect(5, 5, S - 10, S - 10); x.lineWidth = 9; x.beginPath(); x.moveTo(8, 8); x.lineTo(S - 8, S - 8); x.stroke(); speckle(800, '#3b2614', .3, 1.5); break; }
    case MAT.CONCRETE: fill('#b9b2a6'); blotch(20, ['rgba(150,145,135,A)', 'rgba(210,205,195,A)'], .5, 18, 60); speckle(3000, '#6f6a62', .3, 1.3); x.fillStyle = 'rgba(80,76,70,.45)'; x.fillRect(0, 0, S, 2); x.fillRect(0, 0, 2, S); break;
    case MAT.METAL: fill('#8a8c88'); for (let i = 0; i < S; i += 16) { const g = x.createLinearGradient(i, 0, i + 16, 0); g.addColorStop(0, 'rgba(255,255,255,.18)'); g.addColorStop(.5, 'rgba(0,0,0,.2)'); g.addColorStop(1, 'rgba(255,255,255,.18)'); x.fillStyle = g; x.fillRect(i, 0, 16, S); } blotch(14, ['rgba(150,80,40,A)', 'rgba(110,60,30,A)'], .5, 10, 40); speckle(1200, '#3c3c3a', .3, 1.5); break;
    case MAT.BLUE: case MAT.RED: { fill(kind === MAT.BLUE ? '#2d5c8f' : '#9a3330'); x.fillStyle = 'rgba(255,255,255,.85)'; x.beginPath(); x.arc(S / 2, S / 2, S * .26, 0, Math.PI * 2); x.fill(); x.fillStyle = kind === MAT.BLUE ? '#2d5c8f' : '#9a3330'; x.beginPath(); x.arc(S / 2, S / 2, S * .18, 0, Math.PI * 2); x.fill(); x.fillStyle = 'rgba(255,255,255,.85)'; x.fillRect(0, 14, S, 10); x.fillRect(0, S - 24, S, 10); speckle(1500, '#000', .12, 1.5); break; }
    case MAT.CLOTH: fill('#ece6da'); for (let i = 0; i < S; i += 3) { x.fillStyle = 'rgba(0,0,0,.05)'; x.fillRect(i, 0, 1, S); x.fillRect(0, i, S, 1); } blotch(10, ['rgba(150,130,100,A)'], .2, 20, 60); x.fillStyle = 'rgba(255,255,255,.25)'; for (let i = 0; i < S; i += 64) x.fillRect(i, 0, 26, S); break;
    case MAT.ROAD: { fill('#b49a74'); const n = 8; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const off = r % 2 ? S / n / 2 : 0, bx = (c * S / n + off) % S, by = r * S / n, v = rnd(); x.fillStyle = `rgb(${165 + v * 40 | 0},${142 + v * 36 | 0},${105 + v * 30 | 0})`; x.fillRect(bx + 2, by + 2, S / n - 4, S / n - 4); if (bx + S / n > S) x.fillRect(bx - S + 2, by + 2, S / n - 4, S / n - 4); } speckle(1500, '#5f4d36', .3, 1.4); blotch(12, ['rgba(140,115,80,A)'], .4, 20, 50); break; }
    case MAT.BRICK: { fill('#a4654a'); const rows = 8; for (let r = 0; r < rows; r++) for (let c = 0; c < 4; c++) { const off = r % 2 ? S / 8 : 0, v = rnd(); x.fillStyle = `rgb(${150 + v * 40 | 0},${90 + v * 25 | 0},${64 + v * 20 | 0})`; x.fillRect((c * S / 4 + off) % S + 2, r * S / rows + 2, S / 4 - 4, S / rows - 4); } speckle(1200, '#3e2418', .3, 1.4); break; }
    case MAT.DARK: { const g = x.createLinearGradient(0, 0, 0, S); g.addColorStop(0, '#32414a'); g.addColorStop(1, '#151b20'); x.fillStyle = g; x.fillRect(0, 0, S, S); x.fillStyle = 'rgba(180,210,230,.18)'; x.beginPath(); x.moveTo(0, S * .2); x.lineTo(S * .5, 0); x.lineTo(S * .7, 0); x.lineTo(0, S * .45); x.fill(); x.fillStyle = '#6b5a45'; x.fillRect(S / 2 - 5, 0, 10, S); x.fillRect(0, S / 2 - 5, S, 10); break; }
    case MAT.LEAF: fill('#4f7a36'); x.strokeStyle = 'rgba(30,60,20,.8)'; x.lineWidth = 3; for (let i = 0; i < S; i += 12) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 6, S); x.stroke(); } speckle(800, '#9cc070', .3, 2); break;
    case MAT.GOLD: fill('#c7a24a'); speckle(1500, '#6e5520', .3, 1.5); break;
    default: fill('#c0b098'); speckle(1500, '#6f6252', .3, 1.5);
  }
  return cv;
}

// ------------------------------------------------------------------ shaders
const SHADOW_FN = `
uniform sampler2D uShadow; uniform mat4 uShadowM;
float shadowAt(vec3 wp, vec3 n){
  vec4 s = uShadowM * vec4(wp + n * 0.16, 1.0);
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) return 1.0;
  float d = s.z - 0.0012, sum = 0.0;
  const float o = 0.00042;
  sum += step(d, dot(texture2D(uShadow, s.xy + vec2(-o, -o)).rg, vec2(1.0, 1.0/255.0)));
  sum += step(d, dot(texture2D(uShadow, s.xy + vec2( o, -o)).rg, vec2(1.0, 1.0/255.0)));
  sum += step(d, dot(texture2D(uShadow, s.xy + vec2(-o,  o)).rg, vec2(1.0, 1.0/255.0)));
  sum += step(d, dot(texture2D(uShadow, s.xy + vec2( o,  o)).rg, vec2(1.0, 1.0/255.0)));
  return sum * 0.25;
}`;
const LIGHT_FN = `
uniform vec3 uSun, uSunCol, uSkyCol, uGroundCol, uFogCol, uCam; uniform float uFog;
vec3 lit(vec3 base, vec3 n, vec3 wp, float sh){
  float ndl = max(dot(n, uSun), 0.0);
  vec3 amb = mix(uGroundCol, uSkyCol, n.y * 0.5 + 0.5);
  return base * (amb + uSunCol * ndl * sh);
}
vec3 fog(vec3 c, vec3 wp){ float d = length(wp - uCam); float f = 1.0 - exp(-d * uFog); return mix(c, uFogCol, clamp(f, 0.0, 0.85)); }`;

const SRC = {
  worldV: `precision highp float;
attribute vec3 aPos; attribute vec3 aNrm; attribute vec4 aCol; attribute vec2 aUv;
uniform mat4 uVP; varying vec3 vW, vN; varying vec4 vC; varying vec2 vUv;
void main(){ vW = aPos; vN = aNrm; vC = aCol; vUv = aUv; gl_Position = uVP * vec4(aPos, 1.0); }`,
  worldF: `precision highp float;
uniform sampler2D uTex; varying vec3 vW, vN; varying vec4 vC; varying vec2 vUv;` + SHADOW_FN + LIGHT_FN + `
void main(){ vec3 n = normalize(vN); vec3 base = texture2D(uTex, vUv).rgb * vC.rgb;
  vec3 c = vC.a < 0.5 ? base * 1.4 : lit(base, n, vW, dot(n, uSun) > 0.0 ? shadowAt(vW, n) : 1.0);
  gl_FragColor = vec4(fog(c, vW), 1.0); }`,
  depthV: `precision highp float; attribute vec3 aPos; uniform mat4 uVP; void main(){ gl_Position = uVP * vec4(aPos, 1.0); }`,
  depthF: `precision highp float; void main(){ vec2 e = fract(vec2(1.0, 255.0) * gl_FragCoord.z); e.x -= e.y / 255.0; gl_FragColor = vec4(e, 0.0, 1.0); }`,
  skinV: `precision highp float;
attribute vec3 aPos; attribute vec3 aNrm; attribute vec4 aCol; attribute vec4 aJnt; attribute vec4 aWgt;
uniform mat4 uVP, uModel; uniform vec4 uBones[129]; uniform vec3 uTeamA, uTeamB;
varying vec3 vW, vN; varying vec3 vC;
void main(){
  vec4 r0 = vec4(0.0), r1 = vec4(0.0), r2 = vec4(0.0);
  for (int k = 0; k < 4; k++) { float w = aWgt[k]; if (w > 0.0) { int j = int(aJnt[k]) * 3; r0 += uBones[j] * w; r1 += uBones[j + 1] * w; r2 += uBones[j + 2] * w; } }
  vec4 p = vec4(aPos, 1.0);
  vec3 sp = vec3(dot(r0, p), dot(r1, p), dot(r2, p)), sn = vec3(dot(r0.xyz, aNrm), dot(r1.xyz, aNrm), dot(r2.xyz, aNrm));
  vec4 w = uModel * vec4(sp, 1.0); vW = w.xyz; vN = normalize(mat3(uModel) * sn);
  float tag = aCol.a * 255.0; vC = tag < 1.5 ? uTeamA : tag < 2.5 ? uTeamB : aCol.rgb;
  gl_Position = uVP * w; }`,
  propV: `precision highp float;
attribute vec3 aPos; attribute vec3 aNrm; attribute vec4 aCol;
uniform mat4 uVP, uModel; uniform float uWave, uTime; varying vec3 vW, vN; varying vec3 vC;
void main(){ vec3 p = aPos; p.z += uWave * sin(p.x * 3.0 - uTime * 5.0) * p.x;
  vec4 w = uModel * vec4(p, 1.0); vW = w.xyz; vN = normalize(mat3(uModel) * aNrm); vC = aCol.rgb; gl_Position = uVP * w; }`,
  litF: `precision highp float;
uniform vec3 uTint; uniform float uEmit, uUseShadow; varying vec3 vW, vN; varying vec3 vC;` + SHADOW_FN + LIGHT_FN + `
void main(){ vec3 n = normalize(gl_FrontFacing ? vN : -vN); vec3 base = vC * uTint;
  float sh = uUseShadow > 0.5 && dot(n, uSun) > 0.0 ? shadowAt(vW, n) : 1.0;
  vec3 c = mix(lit(base, n, vW, sh), base, uEmit);
  gl_FragColor = vec4(fog(c, vW), 1.0); }`,
  skyV: `precision highp float; attribute vec2 aPos; varying vec2 vP; void main(){ vP = aPos; gl_Position = vec4(aPos, 1.0, 1.0); }`,
  skyF: `precision highp float; uniform mat4 uInvVP; uniform vec3 uSun, uFogCol; varying vec2 vP;
void main(){ vec4 a = uInvVP * vec4(vP, -1.0, 1.0), b = uInvVP * vec4(vP, 1.0, 1.0); vec3 d = normalize(b.xyz / b.w - a.xyz / a.w);
  float h = d.y; vec3 top = vec3(0.32, 0.55, 0.85), mid = vec3(0.68, 0.80, 0.92);
  vec3 c = mix(mid, top, smoothstep(0.0, 0.55, h)); c = mix(uFogCol, c, smoothstep(-0.02, 0.16, h));
  float s = max(dot(d, uSun), 0.0); c += vec3(1.0, 0.85, 0.6) * (pow(s, 600.0) * 2.5 + pow(s, 12.0) * 0.25);
  gl_FragColor = vec4(c, 1.0); }`,
  fxV: `precision highp float; attribute vec3 aPos; attribute vec2 aUv; attribute vec4 aCol; uniform mat4 uVP; varying vec2 vUv; varying vec4 vC;
void main(){ vUv = aUv; vC = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`,
  fxF: `precision mediump float; varying vec2 vUv; varying vec4 vC;
void main(){ float m;
  if (vUv.x > 1.5) { float w = 1.0 - abs(vUv.x - 2.5) * 2.0; m = w * w * vUv.y; }
  else if (vUv.x < -0.5) m = 1.0;
  else { vec2 q = vUv * 2.0 - 1.0; m = clamp(1.0 - dot(q, q), 0.0, 1.0); m *= m; }
  // Premultiplied: rgb is emitted light, a is coverage (a = 0 gives pure additive glow).
  gl_FragColor = vec4(vC.rgb * m, vC.a * m); }`
};

function compile(gl, vs, fs) {
  const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader'); return s; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
  const prog = {p, a: {}, u: {}};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i < n; i++) { const a = gl.getActiveAttrib(p, i); prog.a[a.name] = gl.getAttribLocation(p, a.name); }
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const u = gl.getActiveUniform(p, i); const name = u.name.replace(/\[0\]$/, ''); prog.u[name] = gl.getUniformLocation(p, name); }
  return prog;
}

// ------------------------------------------------------------------ geometry builders
function MeshBuilder() { this.pos = []; this.nrm = []; this.col = []; this.uv = []; this.idx = []; }
MeshBuilder.prototype.quad = function (p0, p1, p2, p3, n, c, uvs) {
  const b = this.pos.length / 3;
  for (const p of [p0, p1, p2, p3]) this.pos.push(p[0], p[1], p[2]);
  for (let i = 0; i < 4; i++) { this.nrm.push(n[0], n[1], n[2]); this.col.push(c[i][0], c[i][1], c[i][2], c[i][3]); this.uv.push(uvs[i * 2], uvs[i * 2 + 1]); }
  this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
};
// Oriented box. world-projected UVs unless unitUv.
function addBox(mb, o, opt = {}) {
  const hx = o.sx / 2, hy = o.sy / 2, hz = o.sz / 2, ry = o.ry || 0, rx = o.rx || 0, rz = o.rz || 0;
  const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sxr = Math.sin(rx), cz = Math.cos(rz), szr = Math.sin(rz);
  const rot = (x, y, z) => { // Rz then Rx then Ry
    let x1 = x * cz - y * szr, y1 = x * szr + y * cz, z1 = z;
    let y2 = y1 * cx - z1 * sxr, z2 = y1 * sxr + z1 * cx;
    return [x1 * cy + z2 * sy, y2, -x1 * sy + z2 * cy];
  };
  const tint = o.tint || [1, 1, 1], emissive = !!o.emissive, scale = opt.uvScale || .5;
  const faces = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]]];
  const ext = [hx, hy, hz];
  const bottomOnGround = o.y - hy <= .02;
  for (const [n, u, v] of faces) {
    if (n[1] === -1 && bottomOnGround) continue;
    const ne = Math.abs(n[0]) * ext[0] + Math.abs(n[1]) * ext[1] + Math.abs(n[2]) * ext[2];
    const ue = Math.abs(u[0]) * ext[0] + Math.abs(u[1]) * ext[1] + Math.abs(u[2]) * ext[2];
    const ve = Math.abs(v[0]) * ext[0] + Math.abs(v[1]) * ext[1] + Math.abs(v[2]) * ext[2];
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const pts = [], cols = [], uvs = [];
    for (const [a, b] of corners) {
      const lx = n[0] * ne + u[0] * ue * a + v[0] * ve * b, ly = n[1] * ne + u[1] * ue * a + v[1] * ve * b, lz = n[2] * ne + u[2] * ue * a + v[2] * ve * b;
      const r = rot(lx, ly, lz), wx = o.x + r[0], wy = o.y + r[1], wz = o.z + r[2];
      pts.push([wx, wy, wz]);
      // Baked ambient occlusion: darker near the ground and under overhangs.
      const ao = n[1] > .5 ? 1 : n[1] < -.5 ? .55 : Math.min(1, .62 + wy * .12);
      const t = n[1] > .5 ? 1.04 : 1;
      cols.push([Math.min(255, tint[0] * ao * t * 255), Math.min(255, tint[1] * ao * t * 255), Math.min(255, tint[2] * ao * t * 255), emissive ? 0 : 255]);
      if (opt.unitUv) uvs.push((a + 1) / 2, (b + 1) / 2);
      else if (ry || rx || rz) uvs.push((u[0] * lx + u[1] * ly + u[2] * lz + (Math.abs(n[1]) > .5 ? o.x : o.x + o.z)) * scale, (v[0] * lx + v[1] * ly + v[2] * lz + (Math.abs(n[1]) > .5 ? o.z : o.y)) * scale);
      else if (Math.abs(n[0]) > .5) uvs.push(wz * scale * -n[0], wy * scale);
      else if (Math.abs(n[2]) > .5) uvs.push(wx * scale * n[2], wy * scale);
      else uvs.push(wx * scale, wz * scale);
    }
    const r = rot(n[0], n[1], n[2]);
    mb.quad(pts[0], pts[1], pts[2], pts[3], r, cols, uvs);
  }
}
function addCylinder(mb, o, seg = 12) {
  const tint = o.tint || [1, 1, 1], r = o.sx / 2, y0 = o.y - o.sy / 2, y1 = o.y + o.sy / 2;
  for (let i = 0; i < seg; i++) {
    const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, am = (a0 + a1) / 2;
    const p = (a, y) => [o.x + Math.cos(a) * r, y, o.z + Math.sin(a) * r];
    const c0 = [tint[0] * 160, tint[1] * 160, tint[2] * 160, 255], c1 = [tint[0] * 255, tint[1] * 255, tint[2] * 255, 255];
    mb.quad(p(a1, y0), p(a0, y0), p(a0, y1), p(a1, y1), [Math.cos(am), 0, Math.sin(am)], [c0, c0, c1, c1], [i / seg * 4, y0 * .5, (i + 1) / seg * 4, y0 * .5, (i + 1) / seg * 4, y1 * .5, i / seg * 4, y1 * .5].map((v, k) => k % 2 ? v : v));
    const b = mb.pos.length / 3; mb.pos.push(o.x, y1, o.z, ...p(a0, y1), ...p(a1, y1)); for (let k = 0; k < 3; k++) { mb.nrm.push(0, 1, 0); mb.col.push(...c1); mb.uv.push(.5, .5); } mb.idx.push(b, b + 2, b + 1);
  }
}

// ------------------------------------------------------------------ soldier asset
function parseSoldier(buf) {
  const dv = new DataView(buf), jsonLen = dv.getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jsonLen))), base = 8 + jsonLen;
  const f32 = (off, n) => new Float32Array(buf, base + off, n), u8 = (off, n) => new Uint8Array(buf, base + off, n), i8 = (off, n) => new Int8Array(buf, base + off, n), u16 = (off, n) => new Uint16Array(buf, base + off, n), i16 = (off, n) => new Int16Array(buf, base + off, n);
  const mesh = (m, skinned) => ({vertexCount: m.vertexCount, indexCount: m.indexCount, pos: f32(m.pos, m.vertexCount * 3), nrm: i8(m.nrm, m.vertexCount * 4), col: u8(m.col, m.vertexCount * 4), jnt: skinned ? u8(m.jnt, m.vertexCount * 4) : null, wgt: skinned ? u8(m.wgt, m.vertexCount * 4) : null, idx: u16(m.idx, m.indexCount)});
  const J = meta.joints.length;
  const clips = {};
  for (const [k, c] of Object.entries(meta.clips)) clips[k] = {frames: c.frames, duration: c.duration, transJoints: c.transJoints, rot: i16(c.rot, c.frames * J * 4), trans: f32(c.trans, c.frames * c.transJoints.length * 3)};
  const attachments = {};
  for (const [k, a] of Object.entries(meta.attachments)) attachments[k] = Object.assign(mesh(a, false), {joint: a.joint});
  return {meta, J, joints: meta.joints, invBind: f32(meta.invBind, J * 16), body: mesh(meta.body, true), attachments, clips, armature: Float32Array.from(meta.armature), unit: meta.unit, footY: meta.footY};
}

// Pose = {r: Float32Array(J*4), t: Float32Array(J*3)}
function Pose(J, joints) { this.r = new Float32Array(J * 4); this.t = new Float32Array(J * 3); if (joints) this.bind(joints); }
Pose.prototype.bind = function (joints) { joints.forEach((j, i) => { this.r.set(j.r, i * 4); this.t.set(j.t, i * 3); }); };
Pose.prototype.copy = function (o) { this.r.set(o.r); this.t.set(o.t); };
function sampleClip(S, clip, time, out, loop = true) {
  const J = S.J, d = clip.duration;
  let tt = loop ? ((time % d) + d) % d : Math.max(0, Math.min(d, time));
  const f = tt * 30, f0 = Math.min(clip.frames - 1, Math.floor(f)), f1 = loop ? (f0 + 1) % clip.frames : Math.min(clip.frames - 1, f0 + 1), w = f - Math.floor(f);
  const r = clip.rot, o0 = f0 * J * 4, o1 = f1 * J * 4;
  for (let j = 0; j < J; j++) {
    const a = o0 + j * 4, b = o1 + j * 4;
    let bx = r[b], by = r[b + 1], bz = r[b + 2], bw = r[b + 3];
    if (r[a] * bx + r[a + 1] * by + r[a + 2] * bz + r[a + 3] * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
    const x = r[a] + (bx - r[a]) * w, y = r[a + 1] + (by - r[a + 1]) * w, z = r[a + 2] + (bz - r[a + 2]) * w, q = r[a + 3] + (bw - r[a + 3]) * w, l = 1 / (Math.hypot(x, y, z, q) || 1);
    out.r[j * 4] = x * l; out.r[j * 4 + 1] = y * l; out.r[j * 4 + 2] = z * l; out.r[j * 4 + 3] = q * l;
  }
  out.t.set(S.bindT);
  const tj = clip.transJoints, n = tj.length;
  for (let k = 0; k < n; k++) { const j = tj[k], a = (f0 * n + k) * 3, b = (f1 * n + k) * 3; for (let c = 0; c < 3; c++) out.t[j * 3 + c] = clip.trans[a + c] + (clip.trans[b + c] - clip.trans[a + c]) * w; }
}
function blendPose(dst, src, w, mask) {
  if (w <= 0) return; const J = dst.r.length / 4;
  for (let j = 0; j < J; j++) {
    const ww = mask ? w * mask[j] : w; if (ww <= 0) continue;
    const a = j * 4; let bx = src.r[a], by = src.r[a + 1], bz = src.r[a + 2], bw = src.r[a + 3];
    if (dst.r[a] * bx + dst.r[a + 1] * by + dst.r[a + 2] * bz + dst.r[a + 3] * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
    const x = dst.r[a] + (bx - dst.r[a]) * ww, y = dst.r[a + 1] + (by - dst.r[a + 1]) * ww, z = dst.r[a + 2] + (bz - dst.r[a + 2]) * ww, q = dst.r[a + 3] + (bw - dst.r[a + 3]) * ww, l = 1 / (Math.hypot(x, y, z, q) || 1);
    dst.r[a] = x * l; dst.r[a + 1] = y * l; dst.r[a + 2] = z * l; dst.r[a + 3] = q * l;
    for (let c = 0; c < 3; c++) dst.t[j * 3 + c] += (src.t[j * 3 + c] - dst.t[j * 3 + c]) * ww;
  }
}

// ------------------------------------------------------------------ renderer
function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', {antialias: false, alpha: false, depth: true, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance', desynchronized: true});
  if (!gl) throw new Error('WebGL을 사용할 수 없습니다.');
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
  const P = {
    world: compile(gl, SRC.worldV, SRC.worldF), depth: compile(gl, SRC.depthV, SRC.depthF), skin: compile(gl, SRC.skinV, SRC.litF),
    prop: compile(gl, SRC.propV, SRC.litF), sky: compile(gl, SRC.skyV, SRC.skyF), fx: compile(gl, SRC.fxV, SRC.fxF)
  };
  const sun = (() => { const v = [-.42, .78, .46], l = Math.hypot(...v); return v.map(c => c / l); })();
  const LIGHT = {uSun: sun, uSunCol: [1.05, .93, .76], uSkyCol: [.50, .56, .64], uGroundCol: [.42, .36, .28], uFogCol: [.84, .80, .72], uFog: .0085};
  const R = {gl, M, canvas, stats: {draws: 0, tris: 0}};
  const VP = M.ident(), V = M.ident(), Pm = M.ident(), invVP = M.ident(), tmp = M.ident(), tmp2 = M.ident(), shadowM = M.ident();
  const cam = {x: 0, y: 1.7, z: 0, right: [1, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1]};
  let time = 0;
  R.cam = cam; R.VP = VP;

  function setLight(p, withShadow) {
    for (const [k, v] of Object.entries(LIGHT)) if (p.u[k]) Array.isArray(v) ? gl.uniform3fv(p.u[k], v) : gl.uniform1f(p.u[k], v);
    if (p.u.uCam) gl.uniform3f(p.u.uCam, cam.x, cam.y, cam.z);
    if (withShadow && p.u.uShadow) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, shadowTex); gl.uniform1i(p.u.uShadow, 1); gl.uniformMatrix4fv(p.u.uShadowM, false, shadowM); gl.activeTexture(gl.TEXTURE0); }
  }
  function attrib(p, name, buf, size, type, norm, stride, off) { const loc = p.a[name]; if (loc == null || loc < 0) return; gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, stride, off); }
  let enabledAttribs = 0;
  function useProgram(p) { gl.useProgram(p.p); for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i); }

  // ---------------- textures
  const textures = [];
  for (let k = 0; k <= 14; k++) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, textureCanvas(k));
    gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    textures.push(t);
  }

  // ---------------- static world
  const batches = [];
  const SHADOW_SIZE = 2048;
  const shadowTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SHADOW_SIZE, SHADOW_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  function upload(mb) {
    const n = mb.pos.length / 3, stride = 28, data = new ArrayBuffer(n * stride), f = new Float32Array(data), b = new Int8Array(data), u = new Uint8Array(data);
    for (let i = 0; i < n; i++) {
      const o = i * stride; f[o / 4] = mb.pos[i * 3]; f[o / 4 + 1] = mb.pos[i * 3 + 1]; f[o / 4 + 2] = mb.pos[i * 3 + 2];
      b[o + 12] = Math.round(mb.nrm[i * 3] * 127); b[o + 13] = Math.round(mb.nrm[i * 3 + 1] * 127); b[o + 14] = Math.round(mb.nrm[i * 3 + 2] * 127);
      u[o + 16] = mb.col[i * 4]; u[o + 17] = mb.col[i * 4 + 1]; u[o + 18] = mb.col[i * 4 + 2]; u[o + 19] = mb.col[i * 4 + 3];
      f[o / 4 + 5] = mb.uv[i * 2]; f[o / 4 + 6] = mb.uv[i * 2 + 1];
    }
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mb.idx), gl.STATIC_DRAW);
    return {vb, ib, count: mb.idx.length};
  }
  function bindWorldAttribs(p, b) {
    attrib(p, 'aPos', b.vb, 3, gl.FLOAT, false, 28, 0); attrib(p, 'aNrm', b.vb, 3, gl.BYTE, true, 28, 12); attrib(p, 'aCol', b.vb, 4, gl.UNSIGNED_BYTE, true, 28, 16); attrib(p, 'aUv', b.vb, 2, gl.FLOAT, false, 28, 20);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ib);
  }
  R.buildWorld = function (geo) {
    const MAT = C.MAT, byMat = new Map(), get = m => { if (!byMat.has(m)) byMat.set(m, [new MeshBuilder()]); const list = byMat.get(m); let mb = list[list.length - 1]; if (mb.pos.length / 3 > 60000) list.push(mb = new MeshBuilder()); return mb; };
    // Ground: large tiled sand plane extending past the walls.
    const g = get(MAT.SAND), gc = [235, 235, 235, 255];
    for (let x = -80; x < 80; x += 20) for (let z = -90; z < 90; z += 20) g.quad([x, 0, z + 20], [x + 20, 0, z + 20], [x + 20, 0, z], [x, 0, z], [0, 1, 0], [gc, gc, gc, gc], [x * .25, (z + 20) * .25, (x + 20) * .25, (z + 20) * .25, (x + 20) * .25, z * .25, x * .25, z * .25]);
    for (const b of geo.boxes) { if (b.boundary) continue; if (b.shape === 'cyl') addCylinder(get(b.mat ?? MAT.STONE), b); else addBox(get(b.mat ?? MAT.STONE), b, {unitUv: !!b.crate, uvScale: b.mat === MAT.STONE ? .3 : .5}); }
    for (const d of geo.decor) {
      const o = Object.assign({}, d); if (o.sy < .06 && o.y < .05) o.y = Math.max(o.y, .012);
      if (o.type === 'cyl') addCylinder(get(o.mat), o, 8); else addBox(get(o.mat), o, {uvScale: o.mat === MAT.STONE ? .3 : o.mat === MAT.ROAD ? .35 : (o.mat === MAT.BLUE || o.mat === MAT.RED || o.mat === MAT.DARK) ? .0 : .5, unitUv: o.mat === MAT.BLUE || o.mat === MAT.RED || o.mat === MAT.DARK});
    }
    for (const [mat, list] of byMat) for (const mb of list) batches.push(Object.assign(upload(mb), {mat}));
    // Bake the sun shadow map once.
    const lp = [sun[0] * 120, sun[1] * 120, sun[2] * 120], f = sun.map(c => -c);
    let r = [f[1] * 0 - f[2] * 1, f[2] * 0 - f[0] * 0, f[0] * 1 - f[1] * 0]; const rl = Math.hypot(...r); r = r.map(c => c / rl);
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const LV = M.basisView(M.ident(), r, u, f, lp);
    let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (const X of [-60, 60]) for (const Y of [0, 14]) for (const Z of [-72, 72]) { const p = [LV[0] * X + LV[4] * Y + LV[8] * Z + LV[12], LV[1] * X + LV[5] * Y + LV[9] * Z + LV[13], LV[2] * X + LV[6] * Y + LV[10] * Z + LV[14]]; for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], p[i]); mx[i] = Math.max(mx[i], p[i]); } }
    const LP = M.ortho(M.ident(), mn[0], mx[0], mn[1], mx[1], -mx[2] - 1, -mn[2] + 1), LVP = M.mul(M.ident(), LP, LV);
    const bias = new Float32Array([.5, 0, 0, 0, 0, .5, 0, 0, 0, 0, .5, 0, .5, .5, .5, 1]); M.mul(shadowM, bias, LVP);
    const fb = gl.createFramebuffer(), rb = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shadowTex, 0);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, SHADOW_SIZE, SHADOW_SIZE); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE); gl.clearColor(1, 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    useProgram(P.depth); gl.uniformMatrix4fv(P.depth.u.uVP, false, LVP);
    for (const b of batches) { if (b.mat === MAT.SAND) continue; bindWorldAttribs(P.depth, b); gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(rb);
  };

  // ---------------- props (unit box, cloth, etc.)
  function propMesh(mb) { const m = upload(mb); return m; }
  const unitBox = (() => { const mb = new MeshBuilder(); addBox(mb, {x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1}, {unitUv: true}); for (let i = 0; i < mb.col.length; i += 4) mb.col[i] = mb.col[i + 1] = mb.col[i + 2] = 255; return propMesh(mb); })();
  const cloth = (() => { const mb = new MeshBuilder(), w = [255, 255, 255, 255]; for (let i = 0; i < 6; i++) { const x0 = i / 6 * 1.6, x1 = (i + 1) / 6 * 1.6; mb.quad([x0, 0, 0], [x1, 0, 0], [x1, 1, 0], [x0, 1, 0], [0, 0, 1], [w, w, w, w], [0, 0, 1, 0, 1, 1, 0, 1]); } return propMesh(mb); })();

  // ---------------- soldier
  const VM_RIFLE_LEN = .62;
  R.vmInfo = k => (S && S.vm && (S.vm.info[k] || S.vm.info.rifle)) || {top: .07, muzzle: .62};
  let S = null; const skinCpu = gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS) < 150;
  R.cpuSkinning = skinCpu;
  R.loadSoldier = function (buf) {
    S = parseSoldier(buf); const J = S.J;
    S.bindT = new Float32Array(J * 3); S.joints.forEach((j, i) => S.bindT.set(j.t, i * 3));
    S.subtree = j0 => { const m = new Uint8Array(J); m[j0] = 1; for (let j = 0; j < J; j++) if (S.joints[j].parent >= 0 && m[S.joints[j].parent]) m[j] = 1; return m; };
    S.idx = Object.fromEntries(S.joints.map((j, i) => [j.name, i]));
    S.upper = new Float32Array(J); const up = S.subtree(S.idx.Abdomen); for (let j = 0; j < J; j++) S.upper[j] = up[j];
    S.twistSet = S.subtree(S.idx.Abdomen); S.pitchSet = S.subtree(S.idx.Torso); S.neckSet = S.subtree(S.idx.Neck);
    const b = S.body, vb = gl.createBuffer(), stride = 12 + 4 + 4 + 4 + 4, data = new ArrayBuffer(b.vertexCount * stride), f = new Float32Array(data), u8 = new Uint8Array(data), i8 = new Int8Array(data);
    for (let i = 0; i < b.vertexCount; i++) { const o = i * stride; f[o / 4] = b.pos[i * 3]; f[o / 4 + 1] = b.pos[i * 3 + 1]; f[o / 4 + 2] = b.pos[i * 3 + 2]; for (let c = 0; c < 4; c++) { i8[o + 12 + c] = b.nrm[i * 4 + c]; u8[o + 16 + c] = b.col[i * 4 + c]; u8[o + 20 + c] = b.jnt[i * 4 + c]; u8[o + 24 + c] = b.wgt[i * 4 + c]; } }
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, b.idx, gl.STATIC_DRAW);
    S.gpu = {vb, ib, stride, count: b.indexCount};
    S.weapons = {};
    for (const [k, a] of Object.entries(S.attachments)) {
      const st = 20, d = new ArrayBuffer(a.vertexCount * st), ff = new Float32Array(d), ii = new Int8Array(d), uu = new Uint8Array(d);
      for (let i = 0; i < a.vertexCount; i++) { const o = i * st; ff[o / 4] = a.pos[i * 3]; ff[o / 4 + 1] = a.pos[i * 3 + 1]; ff[o / 4 + 2] = a.pos[i * 3 + 2]; for (let c = 0; c < 4; c++) { ii[o + 12 + c] = a.nrm[i * 4 + c]; uu[o + 16 + c] = a.col[i * 4 + c]; } }
      const wvb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, wvb); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
      const wib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, a.idx, gl.STATIC_DRAW);
      S.weapons[k] = {vb: wvb, ib: wib, count: a.indexCount, joint: a.joint, pos: a.pos};
    }
    if (skinCpu) { S.cpu = {pos: new Float32Array(b.vertexCount * 3), nrm: new Float32Array(b.vertexCount * 3), vb: gl.createBuffer()}; }
    // Viewmodel calibration from the aim pose.
    const pose = new Pose(J, S.joints); sampleClip(S, S.clips.aim, 0, pose, false);
    const W = fk(pose), wj = S.idx['Index1.R'], Wj = W.subarray(wj * 16, wj * 16 + 16), wpos = S.weapons.rifle.pos, pts = [];
    for (let i = 0; i < wpos.length; i += 3) { const x = wpos[i], y = wpos[i + 1], z = wpos[i + 2]; pts.push([Wj[0] * x + Wj[4] * y + Wj[8] * z + Wj[12], Wj[1] * x + Wj[5] * y + Wj[9] * z + Wj[13], Wj[2] * x + Wj[6] * y + Wj[10] * z + Wj[14]]); }
    const mean = [0, 0, 0]; for (const p of pts) for (let c = 0; c < 3; c++) mean[c] += p[c] / pts.length;
    const cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const p of pts) for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) cov[a][c] += (p[a] - mean[a]) * (p[c] - mean[c]);
    let D = [0, 0, 1]; for (let it = 0; it < 30; it++) { const n = [0, 1, 2].map(a => cov[a][0] * D[0] + cov[a][1] * D[1] + cov[a][2] * D[2]), l = Math.hypot(...n); D = n.map(v => v / l); }
    const hand = [Wj[12], Wj[13], Wj[14]];
    let far = 0, farSign = 1; for (const p of pts) { const s = (p[0] - hand[0]) * D[0] + (p[1] - hand[1]) * D[1] + (p[2] - hand[2]) * D[2]; if (Math.abs(s) > far) { far = Math.abs(s); farSign = Math.sign(s); } }
    D = D.map(v => v * farSign);
    let U = [0, 1, 0]; const du = D[1]; U = [U[0] - D[0] * du, U[1] - D[1] * du, U[2] - D[2] * du]; const ul = Math.hypot(...U); U = U.map(v => v / ul);
    const Rt = [D[1] * U[2] - D[2] * U[1], D[2] * U[0] - D[0] * U[2], D[0] * U[1] - D[1] * U[0]]; // right = D x U
    // basis: model -> gun frame (x=right, y=up, z=-D)
    const B = M.ident(); B[0] = Rt[0]; B[4] = Rt[1]; B[8] = Rt[2]; B[1] = U[0]; B[5] = U[1]; B[9] = U[2]; B[2] = -D[0]; B[6] = -D[1]; B[10] = -D[2];
    const tB = M.ident(); tB[12] = -hand[0]; tB[13] = -hand[1]; tB[14] = -hand[2];
    // First-person size is fixed in view space, whatever units the model was authored in:
    // the rifle reaches VM_RIFLE_LEN from the grip to the muzzle.
    const scale = VM_RIFLE_LEN / (far || 1);
    S.vm = {W, basis: M.mul(M.ident(), B, tB), bones: bonesFrom(W, new Float32Array(J * 12)), scale, muzzle: far * scale, gunFrame: {}, info: {}};
    // Gun-only frames centred on the grip for pickups lying on crates.
    for (const k of Object.keys(S.weapons)) S.vm.gunFrame[k] = M.mul(M.ident(), S.vm.basis, W.subarray(wj * 16, wj * 16 + 16));
    // Per-weapon extents in the gun frame (x right, y up, z forward = -z), scaled to view space.
    // `top` is the highest point of the sight line, used to put the sights on the screen centre when aiming.
    for (const [k, w] of Object.entries(S.weapons)) {
      const Wk = W.subarray(w.joint * 16, w.joint * 16 + 16), p = w.pos; let top = -1e9, front = 0;
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i], y = p[i + 1], z = p[i + 2];
        const q = [Wk[0] * x + Wk[4] * y + Wk[8] * z + Wk[12] - hand[0], Wk[1] * x + Wk[5] * y + Wk[9] * z + Wk[13] - hand[1], Wk[2] * x + Wk[6] * y + Wk[10] * z + Wk[14] - hand[2]];
        const gy = q[0] * U[0] + q[1] * U[1] + q[2] * U[2], gz = q[0] * D[0] + q[1] * D[1] + q[2] * D[2];
        if (gy > top) top = gy; if (gz > front) front = gz;
      }
      S.vm.info[k] = {top: Math.min(.12, Math.max(.015, top * scale)), muzzle: Math.max(.2, front * scale)};
    }
    R.muzzleDistance = S.vm.muzzle;
  };
  const fkTmp = M.ident();
  function fk(pose, out) {
    const J = S.J, W = out || new Float32Array(J * 16), one = [1, 1, 1], q = [0, 0, 0, 1], t = [0, 0, 0];
    for (let j = 0; j < J; j++) {
      q[0] = pose.r[j * 4]; q[1] = pose.r[j * 4 + 1]; q[2] = pose.r[j * 4 + 2]; q[3] = pose.r[j * 4 + 3]; t[0] = pose.t[j * 3]; t[1] = pose.t[j * 3 + 1]; t[2] = pose.t[j * 3 + 2];
      M.trs(fkTmp, t, q, S.joints[j].s || one);
      const p = S.joints[j].parent, dst = W.subarray(j * 16, j * 16 + 16);
      M.mul(dst, p < 0 ? S.armature : W.subarray(p * 16, p * 16 + 16), fkTmp);
    }
    return W;
  }
  function bonesFrom(W, out) {
    const J = S.J;
    for (let j = 0; j < J; j++) { M.mul(tmp, W.subarray(j * 16, j * 16 + 16), S.invBind.subarray(j * 16, j * 16 + 16)); const o = j * 12; for (let r = 0; r < 3; r++) { out[o + r * 4] = tmp[r]; out[o + r * 4 + 1] = tmp[4 + r]; out[o + r * 4 + 2] = tmp[8 + r]; out[o + r * 4 + 3] = tmp[12 + r]; } }
    return out;
  }
  function applyAround(W, set, axis, ang, pivotJoint) {
    if (Math.abs(ang) < 1e-4) return; const pj = pivotJoint * 16, pivot = [W[pj + 12], W[pj + 13], W[pj + 14]];
    M.aroundPoint(tmp2, axis, ang, pivot);
    for (let j = 0; j < S.J; j++) if (set[j]) { const m = W.subarray(j * 16, j * 16 + 16); M.mul(tmp, tmp2, m); m.set(tmp); }
  }

  // Character = animation state machine; game.js feeds it movement each frame.
  R.createCharacter = function () {
    const J = S.J;
    return {pose: new Pose(J, S.joints), work: new Pose(J, S.joints), last: new Pose(J, S.joints), W: new Float32Array(J * 16), bones: new Float32Array(J * 12),
      t: Math.random() * 3, runPhase: Math.random(), wRun: 0, wCrouch: 0, wAir: 0, wAim: 0, wHit: 0, deadT: -1, hipYaw: 0, back: 0, bodyYaw: 0, pitch: 0, weapon: 'rifle', alpha: 1};
  };
  R.animate = function (ch, dt, s) {
    // s: {speed, moveAngle (velocity angle relative to facing, rad), crouch, air, dead, aiming, hit, pitch}
    const k = Math.min(1, dt * 10);
    ch.t += dt;
    if (s.dead) {
      if (ch.deadT < 0) { ch.deadT = 0; ch.last.copy(ch.pose); }
      ch.deadT += dt;
      sampleClip(S, S.clips.death, ch.deadT, ch.pose, false);
      blendPose(ch.pose, ch.last, Math.max(0, 1 - ch.deadT / .15));
      ch.hipYaw *= .9; ch.pitch *= .9;
    } else {
      ch.deadT = -1;
      const moving = s.speed > .35;
      ch.wRun += ((moving && !s.air ? Math.min(1, s.speed / 2.2) : 0) - ch.wRun) * k;
      ch.wCrouch += ((s.crouch ? 1 : 0) - ch.wCrouch) * k;
      ch.wAir += ((s.air ? 1 : 0) - ch.wAir) * Math.min(1, dt * 8);
      ch.wAim += ((s.aiming ? 1 : 0) - ch.wAim) * Math.min(1, dt * 8);
      ch.wHit = Math.max(0, ch.wHit - dt * 3); if (s.hit) ch.wHit = 1;
      // Strafing: legs follow movement, upper body keeps aiming.
      let ang = moving ? s.moveAngle : 0, back = 0;
      if (Math.abs(ang) > 1.9) { back = 1; ang = ang > 0 ? ang - Math.PI : ang + Math.PI; }
      ang = Math.max(-1.1, Math.min(1.1, ang));
      ch.hipYaw += (ang - ch.hipYaw) * Math.min(1, dt * 8);
      ch.back = back;
      const rate = Math.max(.7, s.speed / (s.crouch ? 2.2 : 4.8));
      ch.runPhase += dt * rate * (back ? -1 : 1);
      sampleClip(S, ch.wAim > .5 ? S.clips.aim : S.clips.idle, ch.wAim > .5 ? 0 : ch.t, ch.pose);
      if (ch.wRun > .01) { sampleClip(S, S.clips.run, ch.runPhase * S.clips.run.duration, ch.work); blendPose(ch.pose, ch.work, ch.wRun); }
      if (ch.wCrouch > .01) { sampleClip(S, S.clips.crouch, .55 + (ch.wRun > .3 ? Math.sin(ch.runPhase * Math.PI * 2) * .1 : 0), ch.work, false); blendPose(ch.pose, ch.work, ch.wCrouch); }
      if (ch.wAir > .01) { sampleClip(S, S.clips.jump, .45, ch.work, false); blendPose(ch.pose, ch.work, ch.wAir); }
      if (ch.wAim > .01 && ch.wRun > .2) { sampleClip(S, S.clips.aim, 0, ch.work); blendPose(ch.pose, ch.work, ch.wAim * .6, S.upper); }
      if (ch.wHit > .01) { sampleClip(S, S.clips.hit, (1 - ch.wHit) * S.clips.hit.duration, ch.work, false); blendPose(ch.pose, ch.work, ch.wHit * .6, S.upper); }
      ch.pitch += ((s.pitch || 0) - ch.pitch) * Math.min(1, dt * 12);
    }
    fk(ch.pose, ch.W);
    applyAround(ch.W, S.twistSet, [0, 1, 0], -ch.hipYaw * .85, S.idx.Abdomen);
    const ta = -ch.hipYaw * .85, axis = [Math.cos(ta), 0, -Math.sin(ta)];
    applyAround(ch.W, S.pitchSet, axis, -ch.pitch * .55, S.idx.Torso);
    applyAround(ch.W, S.neckSet, axis, -ch.pitch * .35, S.idx.Neck);
    bonesFrom(ch.W, ch.bones);
  };

  // ---------------- frame
  R.resize = function (w, h) { if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } };
  R.setCamera = function (c) {
    cam.x = c.x; cam.y = c.y; cam.z = c.z;
    const cp = Math.cos(c.pitch), f = [-Math.sin(c.yaw) * cp, Math.sin(c.pitch), -Math.cos(c.yaw) * cp];
    let r = [-f[2], 0, f[0]]; const rl = Math.hypot(r[0], r[2]) || 1; r = [r[0] / rl, 0, r[2] / rl];
    if (c.roll) { const cr = Math.cos(c.roll), sr = Math.sin(c.roll); const u0 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]; r = [r[0] * cr + u0[0] * sr, r[1] * cr + u0[1] * sr, r[2] * cr + u0[2] * sr]; }
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    cam.right = r; cam.up = u; cam.fwd = f;
    M.basisView(V, r, u, f, [c.x, c.y, c.z]);
    M.persp(Pm, c.fov, canvas.width / canvas.height, .05, 260);
    M.mul(VP, Pm, V);
    // inverse VP for the sky: rotation-only view inverse * inverse projection (computed directly)
    const ip = M.ident(), t = Math.tan(c.fov / 2), a = canvas.width / canvas.height;
    ip.fill(0); ip[0] = t * a; ip[5] = t; ip[11] = (1 / 260 - 1 / .05) / 2; ip[14] = -1; ip[15] = (1 / 260 + 1 / .05) / 2;
    const iv = M.ident(); iv[0] = r[0]; iv[1] = r[1]; iv[2] = r[2]; iv[4] = u[0]; iv[5] = u[1]; iv[6] = u[2]; iv[8] = -f[0]; iv[9] = -f[1]; iv[10] = -f[2];
    M.mul(invVP, iv, ip);
    R.cam = cam; R.VP = VP;
  };
  R.project = function (x, y, z) { const w = VP[3] * x + VP[7] * y + VP[11] * z + VP[15]; if (w <= .01) return null; return [(VP[0] * x + VP[4] * y + VP[8] * z + VP[12]) / w, (VP[1] * x + VP[5] * y + VP[9] * z + VP[13]) / w]; };

  const model = M.ident(), mtmp = M.ident();
  function drawProp(mesh, m, tint, opt = {}) {
    gl.uniformMatrix4fv(P.prop.u.uModel, false, m); gl.uniform3fv(P.prop.u.uTint, tint); gl.uniform1f(P.prop.u.uEmit, opt.emit || 0); gl.uniform1f(P.prop.u.uWave, opt.wave || 0);
    attrib(P.prop, 'aPos', mesh.vb, 3, gl.FLOAT, false, 28, 0); attrib(P.prop, 'aNrm', mesh.vb, 3, gl.BYTE, true, 28, 12); attrib(P.prop, 'aCol', mesh.vb, 4, gl.UNSIGNED_BYTE, true, 28, 16);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ib); gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0); R.stats.draws++;
  }
  function drawWeaponMesh(prog, w, m) {
    gl.uniformMatrix4fv(prog.u.uModel, false, m);
    attrib(prog, 'aPos', w.vb, 3, gl.FLOAT, false, 20, 0); attrib(prog, 'aNrm', w.vb, 3, gl.BYTE, true, 20, 12); attrib(prog, 'aCol', w.vb, 4, gl.UNSIGNED_BYTE, true, 20, 16);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, w.ib); gl.drawElements(gl.TRIANGLES, w.count, gl.UNSIGNED_SHORT, 0); R.stats.draws++;
  }
  function charModel(o, x, y, z, yaw) { M.model(o, x, y, z, yaw + Math.PI, S.unit); o[13] -= S.footY * S.unit; return o; }

  const TEAM = {blue: [[.20, .30, .44], [.16, .20, .28]], red: [[.56, .46, .30], [.36, .28, .18]]};
  function bindSkin(prog) {
    attrib(prog, 'aPos', S.gpu.vb, 3, gl.FLOAT, false, S.gpu.stride, 0); attrib(prog, 'aNrm', S.gpu.vb, 3, gl.BYTE, true, S.gpu.stride, 12); attrib(prog, 'aCol', S.gpu.vb, 4, gl.UNSIGNED_BYTE, true, S.gpu.stride, 16);
    attrib(prog, 'aJnt', S.gpu.vb, 4, gl.UNSIGNED_BYTE, false, S.gpu.stride, 20); attrib(prog, 'aWgt', S.gpu.vb, 4, gl.UNSIGNED_BYTE, true, S.gpu.stride, 24);
  }

  // ---------------- particles / fx
  const FX_MAX = 6000, fxData = new Float32Array(FX_MAX * 9), fxBuf = gl.createBuffer(), fxIdx = gl.createBuffer();
  { const idx = new Uint16Array(FX_MAX / 4 * 6); for (let i = 0, v = 0; i < idx.length; i += 6, v += 4) idx.set([v, v + 1, v + 2, v, v + 2, v + 3], i); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, fxIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, fxBuf); gl.bufferData(gl.ARRAY_BUFFER, fxData.byteLength, gl.DYNAMIC_DRAW); }
  let fxN = 0;
  function fxVert(x, y, z, u, v, c) { if (fxN >= FX_MAX) return; const o = fxN++ * 9; fxData[o] = x; fxData[o + 1] = y; fxData[o + 2] = z; fxData[o + 3] = u; fxData[o + 4] = v; fxData[o + 5] = c[0]; fxData[o + 6] = c[1]; fxData[o + 7] = c[2]; fxData[o + 8] = c[3]; }
  R.billboard = function (x, y, z, size, c, kind = 0, stretch = 1) {
    const r = cam.right, u = cam.up, s = size, h = size * stretch, uo = kind === 2 ? -1 : 0;
    fxVert(x - r[0] * s - u[0] * h, y - r[1] * s - u[1] * h, z - r[2] * s - u[2] * h, uo, 0, c);
    fxVert(x + r[0] * s - u[0] * h, y + r[1] * s - u[1] * h, z + r[2] * s - u[2] * h, uo + 1, 0, c);
    fxVert(x + r[0] * s + u[0] * h, y + r[1] * s + u[1] * h, z + r[2] * s + u[2] * h, uo + 1, 1, c);
    fxVert(x - r[0] * s + u[0] * h, y - r[1] * s + u[1] * h, z - r[2] * s + u[2] * h, uo, 1, c);
  };
  R.beam = function (a, b, width, c) { // camera-facing segment
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], m = [(a[0] + b[0]) / 2 - cam.x, (a[1] + b[1]) / 2 - cam.y, (a[2] + b[2]) / 2 - cam.z];
    let s = [d[1] * m[2] - d[2] * m[1], d[2] * m[0] - d[0] * m[2], d[0] * m[1] - d[1] * m[0]]; const l = Math.hypot(...s) || 1; s = s.map(v => v / l * width);
    fxVert(a[0] - s[0], a[1] - s[1], a[2] - s[2], 2, 0, c); fxVert(a[0] + s[0], a[1] + s[1], a[2] + s[2], 3, 0, c); fxVert(b[0] + s[0], b[1] + s[1], b[2] + s[2], 3, 1, c); fxVert(b[0] - s[0], b[1] - s[1], b[2] - s[2], 2, 1, c);
  };
  R.ground = function (x, y, z, size, c) { fxVert(x - size, y, z - size, 0, 0, c); fxVert(x + size, y, z - size, 1, 0, c); fxVert(x + size, y, z + size, 1, 1, c); fxVert(x - size, y, z + size, 0, 1, c); };
  function flushFx(additiveFrom) {
    if (!fxN) return;
    useProgram(P.fx); gl.uniformMatrix4fv(P.fx.u.uVP, false, VP);
    gl.bindBuffer(gl.ARRAY_BUFFER, fxBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, fxData.subarray(0, fxN * 9));
    attrib(P.fx, 'aPos', fxBuf, 3, gl.FLOAT, false, 36, 0); attrib(P.fx, 'aUv', fxBuf, 2, gl.FLOAT, false, 36, 12); attrib(P.fx, 'aCol', fxBuf, 4, gl.FLOAT, false, 36, 20);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, fxIdx);
    gl.enable(gl.BLEND); gl.depthMask(false);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawElements(gl.TRIANGLES, fxN / 4 * 6, gl.UNSIGNED_SHORT, 0); R.stats.draws++;
    gl.depthMask(true); gl.disable(gl.BLEND); fxN = 0;
  }

  // ---------------- main draw
  const skyBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  // scene: {characters:[{ch,x,y,z,yaw,team,visible}], props:[{kind,...}], fx callback, viewmodel:{...}}
  R.render = function (scene) {
    time += scene.dt || 0; R.stats.draws = 0;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    // world
    useProgram(P.world); gl.uniformMatrix4fv(P.world.u.uVP, false, VP); setLight(P.world, true); gl.uniform1i(P.world.u.uTex, 0); gl.activeTexture(gl.TEXTURE0);
    for (const b of batches) { gl.bindTexture(gl.TEXTURE_2D, textures[b.mat] || textures[0]); bindWorldAttribs(P.world, b); gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0); R.stats.draws++; }
    gl.disable(gl.CULL_FACE);
    // characters
    if (S) {
      useProgram(P.skin); gl.uniformMatrix4fv(P.skin.u.uVP, false, VP); setLight(P.skin, true); gl.uniform1f(P.skin.u.uEmit, 0); gl.uniform1f(P.skin.u.uUseShadow, 1);
      bindSkin(P.skin); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, S.gpu.ib);
      for (const c of scene.characters) {
        if (!c.visible) continue;
        const team = TEAM[c.team] || TEAM.blue;
        gl.uniform3fv(P.skin.u.uTeamA, team[0]); gl.uniform3fv(P.skin.u.uTeamB, team[1]); gl.uniform3fv(P.skin.u.uTint, c.flash ? [1.8, 1.4, 1.4] : [1, 1, 1]);
        charModel(model, c.x, c.y, c.z, c.yaw + c.ch.hipYaw);
        gl.uniformMatrix4fv(P.skin.u.uModel, false, model); gl.uniform4fv(P.skin.u.uBones, c.ch.bones);
        gl.drawElements(gl.TRIANGLES, S.gpu.count, gl.UNSIGNED_SHORT, 0); R.stats.draws++;
      }
      useProgram(P.prop); gl.uniformMatrix4fv(P.prop.u.uVP, false, VP); setLight(P.prop, true); gl.uniform1f(P.prop.u.uTime, time); gl.uniform1f(P.prop.u.uUseShadow, 1);
      for (const c of scene.characters) {
        if (!c.visible || c.ch.deadT > 1.2) continue;
        const w = S.weapons[c.weapon] || S.weapons.rifle; charModel(model, c.x, c.y, c.z, c.yaw + c.ch.hipYaw);
        M.mul(mtmp, model, c.ch.W.subarray(w.joint * 16, w.joint * 16 + 16)); gl.uniform3fv(P.prop.u.uTint, [1, 1, 1]); gl.uniform1f(P.prop.u.uEmit, 0); gl.uniform1f(P.prop.u.uWave, 0);
        drawWeaponMesh(P.prop, w, mtmp);
      }
    } else { useProgram(P.prop); gl.uniformMatrix4fv(P.prop.u.uVP, false, VP); setLight(P.prop, true); gl.uniform1f(P.prop.u.uTime, time); gl.uniform1f(P.prop.u.uUseShadow, 1); }
    // props
    for (const p of scene.props) {
      if (p.kind === 'box') { M.model(model, p.x, p.y, p.z, p.yaw || 0, p.sx, p.sy, p.sz); drawProp(unitBox, model, p.color, {emit: p.emit}); }
      else if (p.kind === 'cloth') { M.model(model, p.x, p.y, p.z, p.yaw || 0, 1, 1, 1); drawProp(cloth, model, p.color, {wave: .09}); }
      else if (p.kind === 'weapon' && S) { const w = S.weapons[p.weapon]; if (!w) continue; M.model(model, p.x, p.y, p.z, p.yaw || 0, S.unit); M.mul(mtmp, model, S.vm.gunFrame[p.weapon] || S.vm.gunFrame.rifle); gl.uniform1f(P.prop.u.uEmit, 0); gl.uniform1f(P.prop.u.uWave, 0); gl.uniform3fv(P.prop.u.uTint, [1, 1, 1]); drawWeaponMesh(P.prop, w, mtmp); }
    }
    // sky (only where nothing was drawn)
    useProgram(P.sky); gl.uniformMatrix4fv(P.sky.u.uInvVP, false, invVP); gl.uniform3fv(P.sky.u.uSun, sun); gl.uniform3fv(P.sky.u.uFogCol, LIGHT.uFogCol);
    attrib(P.sky, 'aPos', skyBuf, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); R.stats.draws++;
    // effects
    if (scene.fx) scene.fx(R);
    flushFx();
    // viewmodel
    const vm = scene.viewmodel;
    if (S && vm && vm.visible) {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const vP = M.persp(M.ident(), vm.fov || 1.05, canvas.width / canvas.height, .02, 10);
      // camera world matrix (inverse view)
      const camW = M.ident(), r = cam.right, u = cam.up, f = cam.fwd;
      camW[0] = r[0]; camW[1] = r[1]; camW[2] = r[2]; camW[4] = u[0]; camW[5] = u[1]; camW[6] = u[2]; camW[8] = -f[0]; camW[9] = -f[1]; camW[10] = -f[2]; camW[12] = cam.x; camW[13] = cam.y; camW[14] = cam.z;
      const local = M.ident(); M.model(local, vm.x, vm.y, vm.z, vm.yaw || 0);
      if (vm.pitch) M.mul(local, local, M.aroundPoint(M.ident(), [1, 0, 0], vm.pitch, [0, 0, 0]));
      if (vm.roll) M.mul(local, local, M.aroundPoint(M.ident(), [0, 0, 1], vm.roll, [0, 0, 0]));
      const sc = M.ident(); sc[0] = sc[5] = sc[10] = S.vm.scale;
      const m1 = M.mul(M.ident(), camW, local), m2 = M.mul(M.ident(), m1, sc), vmModel = M.mul(M.ident(), m2, S.vm.basis);
      const vpm = M.mul(M.ident(), vP, V);
      // First person shows the weapon only (no arms).
      useProgram(P.prop); gl.uniformMatrix4fv(P.prop.u.uVP, false, vpm); setLight(P.prop, true); gl.uniform3fv(P.prop.u.uTint, [1, 1, 1]); gl.uniform1f(P.prop.u.uEmit, 0); gl.uniform1f(P.prop.u.uWave, 0); gl.uniform1f(P.prop.u.uUseShadow, 1);
      const w = S.weapons[vm.weapon] || S.weapons.rifle;
      M.mul(mtmp, vmModel, S.vm.W.subarray(w.joint * 16, w.joint * 16 + 16)); drawWeaponMesh(P.prop, w, mtmp);
      // muzzle flash in viewmodel space
      if (vm.flash > 0) {
        const vi = R.vmInfo(vm.weapon), mz = [0, vi.top * .45, -vi.muzzle - .03];
        const px = m1[0] * mz[0] + m1[4] * mz[1] + m1[8] * mz[2] + m1[12], py = m1[1] * mz[0] + m1[5] * mz[1] + m1[9] * mz[2] + m1[13], pz = m1[2] * mz[0] + m1[6] * mz[1] + m1[10] * mz[2] + m1[14];
        const saveVP = VP.slice(); VP.set(vpm);
        const s = vm.flash * (.75 + Math.random() * .45);
        R.billboard(px, py, pz, .11 * s, [1, .62, .25, 0]); R.billboard(px, py, pz, .05 * s, [1, .95, .8, .2]);
        flushFx(); VP.set(saveVP);
      }
    }
    return R.stats.draws;
  };
  R.dispose = function () { gl.getExtension('WEBGL_lose_context')?.loseContext(); };
  return R;
}

root.MathfrontRender = {createRenderer};
})(typeof globalThis !== 'undefined' ? globalThis : this);
