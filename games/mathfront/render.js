// MATHFRONT renderer: WebGL1, procedural textures, baked sun shadow map, GPU-skinned mannequins,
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
    case MAT.ASPHALT: fill('#5d6166'); blotch(24, ['rgba(70,74,80,A)', 'rgba(112,116,122,A)', 'rgba(84,88,94,A)'], .5, 18, 60); speckle(3600, '#34373b', .45, 1.5); speckle(1600, '#a3a7ac', .35, 1.3); x.strokeStyle = 'rgba(40,42,46,.4)'; x.lineWidth = 1.2; for (let i = 0; i < 3; i++) { x.beginPath(); let px = rnd() * S, py = rnd() * S; x.moveTo(px, py); for (let k = 0; k < 7; k++) { px += (rnd() - .5) * 40; py += (rnd() - .3) * 26; x.lineTo(px, py); } x.stroke(); } break;
    case MAT.STONE: { fill('#9b9fa5'); blotch(16, ['rgba(128,132,138,A)', 'rgba(178,182,187,A)'], .4, 20, 60); x.fillStyle = 'rgba(70,74,80,.45)'; for (let r = 0; r < 4; r++) { x.fillRect(0, r * 64, S, 2); for (let c = 0; c < 2; c++) x.fillRect((c * 128 + (r % 2) * 64) % S, r * 64, 2, 64); } speckle(1600, '#6c7077', .25, 1.4); break; }
    case MAT.PLASTER: fill('#c9cbcb'); blotch(18, ['rgba(180,183,187,A)', 'rgba(220,221,220,A)'], .4, 16, 70); speckle(1500, '#9a9da1', .2, 1.3); x.fillStyle = 'rgba(120,124,130,.35)'; x.fillRect(0, 0, S, 2); x.fillRect(0, S / 2, S, 2); break;
    case MAT.ROOF: fill('#33373d'); speckle(1400, '#555b63', .3, 1.6); break;
    case MAT.PAINT: fill('#f4f4f2'); speckle(500, '#c9ccd0', .25, 1.3); break;
    // Facades: 4 windows x 2 floors per tile, 6.4 m square. Drawn with y pointing up the wall.
    case MAT.OFFICE: { fill('#8d98a4'); for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) { const px = c * 64, py = r * 128, v = rnd(), g = x.createLinearGradient(0, py, 0, py + 112); g.addColorStop(0, v < .2 ? '#6f97ad' : '#2f4a60'); g.addColorStop(1, v < .5 ? '#9cc4da' : '#6f9ab5'); x.fillStyle = g; x.fillRect(px + 3, py + 12, 58, 104); x.fillStyle = 'rgba(255,255,255,.16)'; x.beginPath(); x.moveTo(px + 8, py + 14); x.lineTo(px + 30, py + 14); x.lineTo(px + 56, py + 114); x.lineTo(px + 34, py + 114); x.fill(); x.fillStyle = 'rgba(30,40,50,.5)'; x.fillRect(px + 3, py + 62, 58, 2); } x.fillStyle = 'rgba(225,232,238,.5)'; x.fillRect(0, 2, S, 3); x.fillRect(0, 130, S, 3); break; }
    case MAT.FLATS: { fill('#d9d3c8'); blotch(12, ['rgba(190,184,172,A)', 'rgba(236,232,224,A)'], .35, 20, 70); for (let r = 0; r < 2; r++) { const py = r * 128; x.fillStyle = 'rgba(120,116,108,.5)'; x.fillRect(0, py, S, 4); for (let c = 0; c < 4; c++) { const px = c * 64 + 13, lit = rnd() < .22; x.fillStyle = '#f5f3ee'; x.fillRect(px - 3, py + 36, 44, 64); const g = x.createLinearGradient(0, py + 40, 0, py + 96); g.addColorStop(0, lit ? '#d8b878' : '#33475a'); g.addColorStop(1, lit ? '#f1dca6' : '#7d9db4'); x.fillStyle = g; x.fillRect(px, py + 40, 38, 56); x.fillStyle = '#f5f3ee'; x.fillRect(px + 17, py + 40, 4, 56); if (c % 2 === r) { x.fillStyle = '#585e66'; x.fillRect(px - 8, py + 22, 54, 5); for (let k = 0; k < 10; k++) x.fillRect(px - 7 + k * 5.7, py + 22, 2, 24); x.fillRect(px - 8, py + 45, 54, 3); } else { x.fillStyle = 'rgba(110,106,98,.7)'; x.fillRect(px - 5, py + 31, 48, 4); } } } speckle(900, '#8e887c', .2, 1.3); break; }
    case MAT.SHOP: { fill('#3a3f47'); const cols = ['#d8493c', '#2f86c9', '#e0a92e', '#3c9c6a']; for (let c = 0; c < 2; c++) { const px = c * 128; x.fillStyle = '#23272d'; x.fillRect(px, 0, 128, 16); const g = x.createLinearGradient(0, 16, 0, 150); g.addColorStop(0, '#5b7688'); g.addColorStop(1, '#a9cbdc'); x.fillStyle = g; x.fillRect(px + 8, 18, 76, 132); x.fillRect(px + 90, 8, 32, 142); x.fillStyle = 'rgba(255,255,255,.2)'; x.beginPath(); x.moveTo(px + 16, 18); x.lineTo(px + 40, 18); x.lineTo(px + 74, 150); x.lineTo(px + 50, 150); x.fill(); x.fillStyle = 'rgba(40,46,54,.55)'; for (let k = 0; k < 5; k++) x.fillRect(px + 14 + k * 14, 18, 9, 18 + rnd() * 34); x.fillStyle = '#22262b'; x.fillRect(px + 104, 8, 3, 142); x.fillStyle = cols[c * 2 % 4]; x.fillRect(px + 2, 156, 124, 40); x.fillStyle = 'rgba(255,255,255,.92)'; for (let k = 0; k < 5; k++) x.fillRect(px + 24 + k * 17, 168, 11, 5 + (k * 7 % 3) * 5); } break; }
    case MAT.WOOD: { fill('#9a7850'); const planks = 4; for (let p = 0; p < planks; p++) { const y0 = p * S / planks; x.fillStyle = `rgba(${rnd() < .5 ? '60,40,22' : '170,130,85'},${.12 + rnd() * .15})`; x.fillRect(0, y0, S, S / planks); x.strokeStyle = 'rgba(60,40,22,.35)'; for (let g = 0; g < 9; g++) { x.beginPath(); const gy = y0 + rnd() * S / planks; x.moveTo(0, gy); for (let k = 1; k <= 8; k++) x.lineTo(k * S / 8, gy + (rnd() - .5) * 4); x.stroke(); } x.fillStyle = 'rgba(40,26,14,.8)'; x.fillRect(0, y0, S, 3); } x.strokeStyle = 'rgba(40,26,14,.85)'; x.lineWidth = 10; x.strokeRect(5, 5, S - 10, S - 10); x.lineWidth = 9; x.beginPath(); x.moveTo(8, 8); x.lineTo(S - 8, S - 8); x.stroke(); speckle(800, '#3b2614', .3, 1.5); break; }
    case MAT.CONCRETE: fill('#92969b'); blotch(20, ['rgba(122,126,132,A)', 'rgba(166,170,175,A)'], .45, 18, 60); speckle(2400, '#6b6f74', .28, 1.3); x.fillStyle = 'rgba(80,76,70,.45)'; x.fillRect(0, 0, S, 2); x.fillRect(0, 0, 2, S); break;
    case MAT.METAL: fill('#c4c8cb'); for (let i = 0; i < S; i += 16) { const g = x.createLinearGradient(i, 0, i + 16, 0); g.addColorStop(0, 'rgba(255,255,255,.18)'); g.addColorStop(.5, 'rgba(0,0,0,.2)'); g.addColorStop(1, 'rgba(255,255,255,.18)'); x.fillStyle = g; x.fillRect(i, 0, 16, S); } blotch(5, ['rgba(140,92,60,A)'], .3, 10, 30); speckle(700, '#4c4f52', .25, 1.4); break;
    case MAT.BLUE: case MAT.RED: { fill(kind === MAT.BLUE ? '#2d5c8f' : '#9a3330'); x.fillStyle = 'rgba(255,255,255,.85)'; x.beginPath(); x.arc(S / 2, S / 2, S * .26, 0, Math.PI * 2); x.fill(); x.fillStyle = kind === MAT.BLUE ? '#2d5c8f' : '#9a3330'; x.beginPath(); x.arc(S / 2, S / 2, S * .18, 0, Math.PI * 2); x.fill(); x.fillStyle = 'rgba(255,255,255,.85)'; x.fillRect(0, 14, S, 10); x.fillRect(0, S - 24, S, 10); speckle(1500, '#000', .12, 1.5); break; }
    case MAT.CLOTH: fill('#ece6da'); for (let i = 0; i < S; i += 3) { x.fillStyle = 'rgba(0,0,0,.05)'; x.fillRect(i, 0, 1, S); x.fillRect(0, i, S, 1); } blotch(10, ['rgba(150,130,100,A)'], .2, 20, 60); x.fillStyle = 'rgba(255,255,255,.25)'; for (let i = 0; i < S; i += 64) x.fillRect(i, 0, 26, S); break;
    case MAT.WALK: { fill('#7f8388'); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { const v = rnd() * 26 | 0; x.fillStyle = `rgb(${134 + v},${138 + v},${143 + v})`; x.fillRect(c * 64 + 2, r * 64 + 2, 60, 60); } speckle(1800, '#6d7176', .3, 1.4); break; }
    case MAT.BRICK: { fill('#b9aaa0'); const rows = 8; for (let r = 0; r < rows; r++) for (let c = 0; c < 4; c++) { const off = r % 2 ? S / 8 : 0, v = rnd(); x.fillStyle = `rgb(${142 + v * 36 | 0},${82 + v * 24 | 0},${70 + v * 20 | 0})`; const bx = (c * S / 4 + off) % S; x.fillRect(bx + 2, r * S / rows + 2, S / 4 - 4, S / rows - 4); if (bx + S / 4 > S) x.fillRect(bx - S + 2, r * S / rows + 2, S / 4 - 4, S / rows - 4); } speckle(1200, '#3e2418', .3, 1.4); break; }
    case MAT.DARK: { const g = x.createLinearGradient(0, 0, 0, S); g.addColorStop(0, '#32414a'); g.addColorStop(1, '#151b20'); x.fillStyle = g; x.fillRect(0, 0, S, S); x.fillStyle = 'rgba(180,210,230,.18)'; x.beginPath(); x.moveTo(0, S * .2); x.lineTo(S * .5, 0); x.lineTo(S * .7, 0); x.lineTo(0, S * .45); x.fill(); x.fillStyle = '#cfd4d8'; x.fillRect(S / 2 - 5, 0, 10, S); x.fillRect(0, S / 2 - 5, S, 10); break; }
    case MAT.LEAF: fill('#4f7a36'); x.strokeStyle = 'rgba(30,60,20,.8)'; x.lineWidth = 3; for (let i = 0; i < S; i += 12) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 6, S); x.stroke(); } speckle(800, '#9cc070', .3, 2); break;
    case MAT.GOLD: fill('#c7a24a'); speckle(1500, '#6e5520', .3, 1.5); break;
    default: fill('#c0b098'); speckle(1500, '#6f6252', .3, 1.5);
  }
  return cv;
}

// ------------------------------------------------------------------ shaders
const SHADOW_FN = `
uniform sampler2D uShadow; uniform mat4 uShadowM; uniform float uSoft;
float tap(vec2 p, float d){ return step(d, dot(texture2D(uShadow, p).rg, vec2(1.0, 1.0/255.0))); }
float shadowAt(vec3 wp, vec3 n){
  vec4 s = uShadowM * vec4(wp + n * 0.16, 1.0);
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) return 1.0;
  float d = s.z - 0.0012; const float o = 0.00042;
  if (uSoft < 0.5) return tap(s.xy, d);
  float a = tap(s.xy + vec2(-o, -o), d), b = tap(s.xy + vec2(o, o), d);
  if (a == b) return a;
  return (a + b + tap(s.xy + vec2(o, -o), d) + tap(s.xy + vec2(-o, o), d)) * 0.25;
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
uniform mat4 uVP, uModel; uniform vec4 uBones[66]; uniform vec3 uTeamA, uTeamB; uniform float uQ;
varying vec3 vW, vN; varying vec3 vC;
void main(){
  vec4 r0 = vec4(0.0), r1 = vec4(0.0), r2 = vec4(0.0);
  for (int k = 0; k < 4; k++) { float w = aWgt[k]; if (w > 0.0) { int j = int(aJnt[k]) * 3; r0 += uBones[j] * w; r1 += uBones[j + 1] * w; r2 += uBones[j + 2] * w; } }
  vec4 p = vec4(aPos * uQ, 1.0);
  vec3 sp = vec3(dot(r0, p), dot(r1, p), dot(r2, p)), sn = vec3(dot(r0.xyz, aNrm), dot(r1.xyz, aNrm), dot(r2.xyz, aNrm));
  vec4 w = uModel * vec4(sp, 1.0); vW = w.xyz; vN = normalize(mat3(uModel) * sn);
  float tag = aCol.a * 255.0; vC = tag < 1.5 ? uTeamA : tag < 2.5 ? uTeamB : aCol.rgb;
  gl_Position = uVP * w; }`,
  propV: `precision highp float;
attribute vec3 aPos; attribute vec3 aNrm; attribute vec4 aCol;
uniform mat4 uVP, uModel; uniform float uWave, uTime, uQ; varying vec3 vW, vN; varying vec3 vC;
void main(){ vec3 p = aPos * uQ; p.z += uWave * sin(p.x * 3.0 - uTime * 5.0) * p.x;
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

// ------------------------------------------------------------------ character asset (see tools/build-assets.mjs)
const BONE = {};
['pelvis', 'spine1', 'spine2', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'clavR', 'armR', 'foreR', 'handR', 'thighL', 'calfL', 'footL', 'ballL', 'thighR', 'calfR', 'footR', 'ballR'].forEach((n, i) => { BONE[n] = i; });
function parseAsset(buf) {
  const jsonLen = new DataView(buf).getUint32(4, true), m = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jsonLen))), base = 8 + jsonLen;
  const mesh = (q, skinned) => ({count: q.indexCount, verts: q.vertexCount, q: q.q, pos: new Int16Array(buf, base + q.pos, q.vertexCount * 4), nrm: new Int8Array(buf, base + q.nrm, q.vertexCount * 4), col: new Uint8Array(buf, base + q.col, q.vertexCount * 4), jnt: skinned ? new Uint8Array(buf, base + q.jnt, q.vertexCount * 4) : null, wgt: skinned ? new Uint8Array(buf, base + q.wgt, q.vertexCount * 4) : null, idx: new Uint16Array(buf, base + q.idx, q.indexCount), low: q.low != null ? new Uint16Array(buf, base + q.low, q.lowCount) : null});
  const J = m.bones.length, clips = {}, weapons = {};
  for (const [k, c] of Object.entries(m.clips)) clips[k] = {frames: c.frames, fps: c.fps, duration: c.duration, rot: new Int16Array(buf, base + c.rot, c.frames * J * 4), trans: new Float32Array(buf, base + c.trans, c.frames * 3)};
  for (const [k, w] of Object.entries(m.weapons)) weapons[k] = {front: w.front, back: w.back, top: w.top, grip: w.grip, mesh: mesh(w.mesh, false)};
  return {J, parents: m.parents, armature: Float32Array.from(m.armature), clips, weapons, handR: m.handR, handL: m.handL, palmR: m.palmR, palmL: m.palmL,
    arm: {parent: m.arm.parent, t: m.arm.t, poses: m.arm.poses, invBind: new Float32Array(buf, base + m.arm.invBind, m.arm.t.length * 16), mesh: mesh(m.arm.mesh, true)},
    bodies: m.bodies.map(b => ({t: Float32Array.from(b.t.flat()), invBind: new Float32Array(buf, base + b.invBind, J * 16), mesh: mesh(b.mesh, true)}))};
}

// ------------------------------------------------------------------ quaternions and poses
// Pose = J local rotations plus the pelvis position. Bone lengths come from the body.
const Q = {
  mul(o, a, b) { const x = a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], y = a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], z = a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], w = a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]; o[0] = x; o[1] = y; o[2] = z; o[3] = w; return o; },
  axis(x, y, z, a) { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; },
  fromM(m) {
    const a = m[0], e = m[5], i = m[10], t = a + e + i; let q;
    if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m[6] - m[9]) / s, (m[8] - m[2]) / s, (m[1] - m[4]) / s, s / 4]; }
    else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; q = [s / 4, (m[4] + m[1]) / s, (m[8] + m[2]) / s, (m[6] - m[9]) / s]; }
    else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; q = [(m[4] + m[1]) / s, s / 4, (m[9] + m[6]) / s, (m[8] - m[2]) / s]; }
    else { const s = Math.sqrt(1 + i - a - e) * 2; q = [(m[8] + m[2]) / s, (m[9] + m[6]) / s, s / 4, (m[1] - m[4]) / s]; }
    const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  },
  lerp(a, b, t) { const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -t : t, u = 1 - t, x = a[0] * u + b[0] * s, y = a[1] * u + b[1] * s, z = a[2] * u + b[2] * s, w = a[3] * u + b[3] * s, l = Math.hypot(x, y, z, w) || 1; return [x / l, y / l, z / l, w / l]; },
  rot(q, v) { const tx = 2 * (q[1] * v[2] - q[2] * v[1]), ty = 2 * (q[2] * v[0] - q[0] * v[2]), tz = 2 * (q[0] * v[1] - q[1] * v[0]); return [v[0] + q[3] * tx + q[1] * tz - q[2] * ty, v[1] + q[3] * ty + q[2] * tx - q[0] * tz, v[2] + q[3] * tz + q[0] * ty - q[1] * tx]; },
  // shortest rotation taking direction a to direction b (both unit)
  arc(a, b) { const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; if (d < -.9999) return [0, 1, 0, 0]; const q = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], 1 + d], l = Math.hypot(q[0], q[1], q[2], q[3]); return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; }
};
const unit3 = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function Pose(J) { this.r = new Float32Array(J * 4); this.p = new Float32Array(3); for (let i = 0; i < J; i++) this.r[i * 4 + 3] = 1; }
Pose.prototype.copy = function (o) { this.r.set(o.r); this.p.set(o.p); };
function sampleClip(J, clip, time, out, loop = true) {
  const d = clip.duration, tt = loop ? ((time % d) + d) % d : Math.max(0, Math.min(d, time)), f = tt * clip.fps, f0 = Math.min(clip.frames - 1, Math.floor(f)), f1 = Math.min(clip.frames - 1, f0 + 1), w = f - f0, r = clip.rot, o0 = f0 * J * 4, o1 = f1 * J * 4, q = out.r;
  for (let a = 0; a < J * 4; a += 4) {
    const i = o0 + a, k = o1 + a, s = r[i] * r[k] + r[i + 1] * r[k + 1] + r[i + 2] * r[k + 2] + r[i + 3] * r[k + 3] < 0 ? -w : w, u = 1 - w;
    const x = r[i] * u + r[k] * s, y = r[i + 1] * u + r[k + 1] * s, z = r[i + 2] * u + r[k + 2] * s, c = r[i + 3] * u + r[k + 3] * s, l = 1 / (Math.sqrt(x * x + y * y + z * z + c * c) || 1);
    q[a] = x * l; q[a + 1] = y * l; q[a + 2] = z * l; q[a + 3] = c * l;
  }
  for (let c = 0; c < 3; c++) out.p[c] = clip.trans[f0 * 3 + c] + (clip.trans[f1 * 3 + c] - clip.trans[f0 * 3 + c]) * w;
}
function blendPose(dst, src, w, mask) {
  if (w <= 0) return; const a = dst.r, b = src.r;
  for (let j = 0, o = 0; o < a.length; j++, o += 4) {
    const ww = mask ? w * mask[j] : w; if (ww <= 0) continue;
    const s = a[o] * b[o] + a[o + 1] * b[o + 1] + a[o + 2] * b[o + 2] + a[o + 3] * b[o + 3] < 0 ? -ww : ww, u = 1 - ww;
    const x = a[o] * u + b[o] * s, y = a[o + 1] * u + b[o + 1] * s, z = a[o + 2] * u + b[o + 2] * s, c = a[o + 3] * u + b[o + 3] * s, l = 1 / (Math.sqrt(x * x + y * y + z * z + c * c) || 1);
    a[o] = x * l; a[o + 1] = y * l; a[o + 2] = z * l; a[o + 3] = c * l;
  }
  const wp = mask ? w * mask[0] : w; for (let c = 0; c < 3; c++) dst.p[c] += (src.p[c] - dst.p[c]) * wp;
}

// ------------------------------------------------------------------ renderer
function createRenderer(canvas) {
  const gl = canvas.getContext('webgl', {antialias: false, alpha: false, depth: true, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance'});
  if (!gl) throw new Error('WebGL을 사용할 수 없습니다.');
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
  const P = {
    world: compile(gl, SRC.worldV, SRC.worldF), depth: compile(gl, SRC.depthV, SRC.depthF), skin: compile(gl, SRC.skinV, SRC.litF),
    prop: compile(gl, SRC.propV, SRC.litF), sky: compile(gl, SRC.skyV, SRC.skyF), fx: compile(gl, SRC.fxV, SRC.fxF)
  };
  const sun = (() => { const v = [-.42, .78, .46], l = Math.hypot(...v); return v.map(c => c / l); })();
  const LIGHT = {uSun: sun, uSunCol: [1.02, .95, .84], uSkyCol: [.52, .58, .66], uGroundCol: [.40, .40, .41], uFogCol: [.74, .81, .88], uFog: .0065};
  const R = {gl, M, canvas, stats: {draws: 0}, lite: false}; // lite: cheaper shadow edges and earlier low-detail bodies, set by game.js on a slow machine
  const VP = M.ident(), V = M.ident(), Pm = M.ident(), invVP = M.ident(), tmp = M.ident(), tmp2 = M.ident(), shadowM = M.ident();
  const cam = {x: 0, y: 1.7, z: 0, right: [1, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1]};
  let time = 0;
  R.cam = cam; R.VP = VP;

  function setLight(p, withShadow) {
    for (const [k, v] of Object.entries(LIGHT)) if (p.u[k]) Array.isArray(v) ? gl.uniform3fv(p.u[k], v) : gl.uniform1f(p.u[k], v);
    if (p.u.uCam) gl.uniform3f(p.u.uCam, cam.x, cam.y, cam.z);
    if (withShadow && p.u.uShadow) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, shadowTex); gl.uniform1i(p.u.uShadow, 1); gl.uniform1f(p.u.uSoft, R.lite ? 0 : 1); gl.uniformMatrix4fv(p.u.uShadowM, false, shadowM); gl.activeTexture(gl.TEXTURE0); }
  }
  function attrib(p, name, buf, size, type, norm, stride, off) { const loc = p.a[name]; if (loc == null || loc < 0) return; gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, stride, off); }
  function useProgram(p) { boundProp = null; gl.useProgram(p.p); for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i); }

  // ---------------- textures
  const textures = [];
  for (let k = 0; k <= 18; k++) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, textureCanvas(k));
    gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    textures.push(t);
  }

  // ---------------- static world
  const batches = []; // one index range per material, all in one vertex buffer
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
  function drawWorld(p, list) {
    let buf = null;
    for (const b of list) {
      if (b.buf !== buf) { buf = b.buf; bindWorldAttribs(p, buf); }
      if (p === P.world) gl.bindTexture(gl.TEXTURE_2D, textures[b.mat] || textures[0]);
      gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, b.first); R.stats.draws++;
    }
  }
  R.buildWorld = function (geo) {
    const MAT = C.MAT, byMat = new Map(), UV = {[MAT.STONE]: .3, [MAT.OFFICE]: 1 / 6.4, [MAT.FLATS]: 1 / 6.4, [MAT.SHOP]: .25, [MAT.BRICK]: .4}, uvOf = m => UV[m] || .5, get = (mat, far) => { const m = mat + (far ? .5 : 0); if (!byMat.has(m)) byMat.set(m, [new MeshBuilder()]); const list = byMat.get(m); let mb = list[list.length - 1]; if (mb.pos.length / 3 > 60000) list.push(mb = new MeshBuilder()); return mb; };
    // Ground: tiled asphalt plane extending past the walls.
    const g = get(MAT.ASPHALT), gc = [235, 235, 235, 255];
    for (let x = -80; x < 80; x += 20) for (let z = -90; z < 90; z += 20) g.quad([x, 0, z + 20], [x + 20, 0, z + 20], [x + 20, 0, z], [x, 0, z], [0, 1, 0], [gc, gc, gc, gc], [x * .25, (z + 20) * .25, (x + 20) * .25, (z + 20) * .25, (x + 20) * .25, z * .25, x * .25, z * .25]);
    for (const b of geo.boxes) { if (b.boundary) continue; if (b.shape === 'cyl') addCylinder(get(b.mat ?? MAT.STONE), b); else addBox(get(b.mat ?? MAT.STONE), b, {unitUv: !!b.crate, uvScale: uvOf(b.mat)}); }
    for (const d of geo.decor) {
      const o = Object.assign({}, d); if (o.sy < .06 && o.y < .05) o.y = Math.max(o.y, .012);
      if (o.type === 'cyl') addCylinder(get(o.mat), o, 8); else addBox(get(o.mat, o.far), o, {uvScale: uvOf(o.mat), unitUv: o.mat === MAT.BLUE || o.mat === MAT.RED || o.mat === MAT.DARK});
    }
    let all = new MeshBuilder(), part = [];
    const flush = () => { const buf = upload(all); for (const b of part) { b.buf = buf; batches.push(b); } all = new MeshBuilder(); part = []; };
    for (const [mat, list] of byMat) for (const mb of list) {
      if (all.pos.length / 3 + mb.pos.length / 3 > 65000) flush();
      const base = all.pos.length / 3; part.push({mat: Math.floor(mat), far: mat % 1 > 0, first: all.idx.length * 2, count: mb.idx.length});
      for (const i of mb.idx) all.idx.push(i + base);
      for (const k of ['pos', 'nrm', 'col', 'uv']) for (const v of mb[k]) all[k].push(v);
    }
    flush();
    // Buildings first, then the skyline and the ground: what they hide is skipped before shading.
    const rank = b => b.mat === MAT.ASPHALT ? 2 : b.far ? 1 : 0; batches.sort((a, b) => rank(a) - rank(b));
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
    drawWorld(P.depth, batches.filter(b => b.mat !== MAT.ASPHALT && !b.far));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(rb);
  };

  // ---------------- props (unit box, cloth, etc.)
  const unitBox = (() => { const mb = new MeshBuilder(); addBox(mb, {x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1}, {unitUv: true}); for (let i = 0; i < mb.col.length; i += 4) mb.col[i] = mb.col[i + 1] = mb.col[i + 2] = 255; return upload(mb); })();
  const cloth = (() => { const mb = new MeshBuilder(), w = [255, 255, 255, 255]; for (let i = 0; i < 6; i++) { const x0 = i / 6 * 1.6, x1 = (i + 1) / 6 * 1.6; mb.quad([x0, 0, 0], [x1, 0, 0], [x1, 1, 0], [x0, 1, 0], [0, 0, 1], [w, w, w, w], [0, 0, 1, 0, 1, 1, 0, 1]); } return upload(mb); })();

  // ---------------- characters
  const VM_RIFLE_LEN = .62; // first-person size: grip to muzzle of the rifle in view space
  let S = null, vmScale = .89; const one3 = [1, 1, 1];
  R.vmInfo = k => { const w = S && (S.weapons[k] || S.weapons.rifle); return w ? w.vm : {mouth: .03, muzzle: .62}; };
  const interleave = (m, skinned) => {
    const stride = skinned ? 24 : 16, d = new ArrayBuffer(m.verts * stride), i16 = new Int16Array(d), u8 = new Uint8Array(d), i8 = new Int8Array(d);
    for (let i = 0; i < m.verts; i++) { const o = i * stride; for (let c = 0; c < 4; c++) { i16[o / 2 + c] = m.pos[i * 4 + c]; i8[o + 8 + c] = m.nrm[i * 4 + c]; u8[o + 12 + c] = m.col[i * 4 + c]; if (skinned) { u8[o + 16 + c] = m.jnt[i * 4 + c]; u8[o + 20 + c] = m.wgt[i * 4 + c]; } } }
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
    let low = null; if (m.low) { low = {ib: gl.createBuffer(), count: m.low.length}; gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, low.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.low, gl.STATIC_DRAW); }
    return {vb, ib, count: m.count, low, q: m.q, stride};
  };
  // The pieces a reload swaps (magazine, rocket) go to the end of the index list so they can be drawn on their own.
  // Picked by the bounds of each connected piece: y, then z with the muzzle at -z.
  const LOOSE = {rifle: (lo, hi) => hi[1] < .07 && hi[2] < -.12 && lo[2] > -.28, smg: (lo, hi) => hi[1] < .035 && hi[2] < -.15, rocket: (lo, hi) => lo[2] < -.32};
  const splitLoose = (m, pick) => {
    if (!pick) return 0; const up = new Map(), find = k => { while (up.get(k) !== k) k = up.get(k); return k; }, key = i => [0, 1, 2].map(c => Math.round(m.pos[i * 4 + c] * m.q * 2000)).join(), keys = Array.from({length: m.verts}, (_, i) => { const k = key(i); up.set(k, k); return k; });
    for (let i = 0; i < m.count; i += 3) { const r = find(keys[m.idx[i]]); up.set(find(keys[m.idx[i + 1]]), r); up.set(find(keys[m.idx[i + 2]]), r); }
    const box = new Map(), body = [], part = []; for (let i = 0; i < m.verts; i++) { const r = find(keys[i]); if (!box.has(r)) box.set(r, [[9, 9, 9], [-9, -9, -9]]); const [lo, hi] = box.get(r); for (let c = 0; c < 3; c++) { const v = m.pos[i * 4 + c] * m.q; lo[c] = Math.min(lo[c], v); hi[c] = Math.max(hi[c], v); } }
    for (let i = 0; i < m.count; i += 3) (pick(...box.get(find(keys[m.idx[i]]))) ? part : body).push(m.idx[i], m.idx[i + 1], m.idx[i + 2]);
    m.idx = Uint16Array.from(body.concat(part)); return part.length;
  };
  // Height of the barrel's mouth: the middle of the foremost slice of the gun mesh.
  const mouthY = m => {
    let z = 0, lo = 1e9, hi = -1e9; for (let i = 0; i < m.verts; i++) z = Math.min(z, m.pos[i * 4 + 2]);
    for (let i = 0; i < m.verts; i++) if (m.pos[i * 4 + 2] < z * .985) { const y = m.pos[i * 4 + 1]; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    return (lo + hi) / 2 * m.q;
  };
  R.loadCharacters = function (buf) {
    S = parseAsset(buf); const J = S.J;
    S.gpu = S.bodies.map(b => interleave(b.mesh, true)); S.arm.gpu = interleave(S.arm.mesh, true);
    vmScale = VM_RIFLE_LEN / S.weapons.rifle.front;
    for (const [k, w] of Object.entries(S.weapons)) { w.loose = splitLoose(w.mesh, LOOSE[k]); w.gpu = interleave(w.mesh, false); w.vm = {mouth: mouthY(w.mesh) * vmScale, muzzle: Math.max(.2, w.front * vmScale)}; }
    // Bones moved by each joint (itself and everything below it).
    S.sets = Array.from({length: J}, (_, root) => { const m = []; for (let j = root; j < J; j++) if (j === root || m.includes(S.parents[j])) m.push(j); return m; });
    S.masks = S.sets.map(set => { const m = new Float32Array(J); for (const j of set) m[j] = 1; return m; });
    // Hand orientation for a gun pointing at +z, and the gun placement inside the right hand.
    const M3 = a => { const m = M.ident(); m.set(a.slice(0, 3), 0); m.set(a.slice(4, 7), 4); m.set(a.slice(8, 11), 8); return m; };
    S.qHandR = Q.fromM(M3(S.handR)); S.qHandL = Q.mul([], Q.axis(0, 0, 1, -.95), Q.fromM(M3(S.handL)));
    const inv = [-S.qHandR[0], -S.qHandR[1], -S.qHandR[2], S.qHandR[3]];
    S.gunInHand = M.trs(M.ident(), S.palmR, Q.mul([], inv, [0, 1, 0, 0]), one3);
    // Speed at which each gait looks right at its recorded pace.
    S.gait = {walk: 1.45, run: 4.7, sprint: 6.9, sneak: 1.35};
  };
  const fkTmp = M.ident(), q4 = [0, 0, 0, 1], t3 = [0, 0, 0];
  function fk(pose, W, body) {
    for (let j = 0; j < S.J; j++) {
      const p = S.parents[j], a = j * 4, b = j * 3; q4[0] = pose.r[a]; q4[1] = pose.r[a + 1]; q4[2] = pose.r[a + 2]; q4[3] = pose.r[a + 3];
      if (p < 0) { t3[0] = pose.p[0]; t3[1] = pose.p[1]; t3[2] = pose.p[2]; } else { t3[0] = body.t[b]; t3[1] = body.t[b + 1]; t3[2] = body.t[b + 2]; }
      M.trs(fkTmp, t3, q4, one3); M.mul(W.subarray(j * 16, j * 16 + 16), p < 0 ? S.armature : W.subarray(p * 16, p * 16 + 16), fkTmp);
    }
    return W;
  }
  function bonesFrom(W, body, out) {
    for (let j = 0; j < S.J; j++) { M.mul(tmp, W.subarray(j * 16, j * 16 + 16), body.invBind.subarray(j * 16, j * 16 + 16)); const o = j * 12; for (let r = 0; r < 3; r++) { out[o + r * 4] = tmp[r]; out[o + r * 4 + 1] = tmp[4 + r]; out[o + r * 4 + 2] = tmp[8 + r]; out[o + r * 4 + 3] = tmp[12 + r]; } }
    return out;
  }
  const posOf = (W, j) => [W[j * 16 + 12], W[j * 16 + 13], W[j * 16 + 14]];
  // Rotate a group of bones in model space by q around pivot.
  function turn(W, set, q, pivot) {
    if (Math.abs(q[3]) > .999999) return; M.trs(tmp2, t3, q, one3); const p = Q.rot(q, pivot); tmp2[12] = pivot[0] - p[0]; tmp2[13] = pivot[1] - p[1]; tmp2[14] = pivot[2] - p[2];
    for (const j of set) { const m = W.subarray(j * 16, j * 16 + 16); M.mul(tmp, tmp2, m); m.set(tmp); }
  }
  // Two-bone arm: hand goes to target, elbow bends towards pole, hand takes rotation qh.
  function armTo(W, up, fore, hand, target, pole, qh) {
    const a = posOf(W, up), b = posOf(W, fore), c = posOf(W, hand), l1 = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
    let d = [target[0] - a[0], target[1] - a[1], target[2] - a[2]]; const full = Math.hypot(d[0], d[1], d[2]) || 1e-4, len = Math.max(Math.abs(l1 - l2) + .01, Math.min(l1 + l2 - .004, full)); d = [d[0] / full, d[1] / full, d[2] / full];
    const k = pole[0] * d[0] + pole[1] * d[1] + pole[2] * d[2], n = unit3([pole[0] - d[0] * k, pole[1] - d[1] * k, pole[2] - d[2] * k]);
    const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)), e = [a[0] + d[0] * x + n[0] * y, a[1] + d[1] * x + n[1] * y, a[2] + d[2] * x + n[2] * y];
    turn(W, S.sets[up], Q.arc(unit3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), unit3([e[0] - a[0], e[1] - a[1], e[2] - a[2]])), a);
    const b2 = posOf(W, fore), c2 = posOf(W, hand), end = [a[0] + d[0] * len, a[1] + d[1] * len, a[2] + d[2] * len];
    turn(W, S.sets[fore], Q.arc(unit3([c2[0] - b2[0], c2[1] - b2[1], c2[2] - b2[2]]), unit3([end[0] - b2[0], end[1] - b2[1], end[2] - b2[2]])), b2);
    const h = posOf(W, hand); M.trs(tmp2, h, qh, one3); W.set(tmp2, hand * 16);
  }

  // Character = layered animation. game.js feeds it movement each frame; every change of action
  // cross-fades from the pose that is on screen, so moves always flow into each other.
  R.createCharacter = function (body = 0) {
    const J = S.J;
    return {body: body % S.bodies.length, pose: new Pose(J), work: new Pose(J), from: new Pose(J), W: new Float32Array(J * 16), bones: new Float32Array(J * 12), gun: M.ident(),
      t: Math.random() * 3, phase: Math.random(), act: '', actT: 0, fade: 1, fadeLen: .2, speed: 0, wMove: 0, wAim: 0, wHold: 1, wSprint: 0, wHit: 0, landT: 9, landPow: 0, legYaw: 0, back: false, pitch: 0, lean: 0, deadT: -1};
  };
  const ease = (v, to, rate, dt) => v + (to - v) * (1 - Math.exp(-rate * dt));
  const FADE = {ground: .2, crouch: .2, air: .16, slide: .16, climb: .1, scale: .18, wall: .18, roll: .1, dead: .14};
  R.animate = function (ch, dt, s) {
    // s: {speed, moveAngle, act, actP, crouch, air, vy, dead, aiming, sprint, hit, pitch, weapon, wallSide}
    const C1 = S.clips, J = S.J, body = S.bodies[ch.body], P1 = ch.pose, P2 = ch.work;
    const act = s.dead ? 'dead' : s.act || (s.air ? 'air' : s.crouch ? 'crouch' : 'ground');
    if (act !== ch.act) {
      if (ch.act === 'air' && (act === 'ground' || act === 'crouch')) { ch.landT = 0; ch.landPow = Math.min(1, ch.fallV / 9); }
      ch.from.copy(P1); ch.fade = ch.act ? 0 : 1; ch.fadeLen = FADE[act] || .2; ch.act = act; ch.actT = 0;
    }
    ch.t += dt; ch.actT += dt; ch.fade = Math.min(1, ch.fade + dt / ch.fadeLen); if (s.air) ch.fallV = Math.max(0, -(s.vy || 0));
    ch.deadT = s.dead ? ch.actT : -1;
    ch.speed = ease(ch.speed, s.speed, 14, dt);
    const moving = s.speed > .35; ch.wMove = ease(ch.wMove, moving ? 1 : 0, 11, dt);
    // Legs follow the direction of travel (running backwards plays the gait in reverse); the torso keeps aiming.
    let ang = moving && act !== 'climb' && act !== 'scale' ? s.moveAngle : 0; if (Math.abs(ang) > 2.0) ch.back = true; else if (Math.abs(ang) < 1.7) ch.back = false;
    if (ch.back) ang = ang > 0 ? ang - Math.PI : ang + Math.PI; ang = Math.max(-1.35, Math.min(1.35, ang)); if (act === 'wall' || act === 'dead' || act === 'roll') ang = act === 'wall' ? Math.max(-.5, Math.min(.5, ang)) : 0;
    ch.legYaw = ease(ch.legYaw, ang, 10, dt);
    const dir = ch.back ? -1 : 1, v = ch.speed;
    if (act === 'ground' || act === 'wall') {
      sampleClip(J, C1.idle, ch.t, P1);
      // walk -> run -> sprint share one phase and are mixed by the real speed
      const g = S.gait, vv = act === 'wall' ? Math.max(v, 5.6) : v, a = vv < g.walk ? 0 : Math.min(1, (vv - g.walk) / Math.max(.1, 3.6 - g.walk)), b = Math.max(0, Math.min(1, (vv - 4.8) / 1.3)) * (ch.back ? 0 : 1);
      const natural = (g.walk * (1 - a) + g.run * a) * (1 - b) + g.sprint * b, dur = (C1.walk.duration * (1 - a) + C1.run.duration * a) * (1 - b) + C1.sprint.duration * b;
      ch.phase = (ch.phase + dir * dt / dur * Math.max(.55, vv / natural) + 1) % 1;
      const w = act === 'wall' ? 1 : ch.wMove;
      if (w > .01) {
        const run = ch.run || (ch.run = new Pose(J)); sampleClip(J, a < .5 ? C1.walk : C1.run, ch.phase * (a < .5 ? C1.walk : C1.run).duration, run);
        if (a > 0 && a < 1) { sampleClip(J, a < .5 ? C1.run : C1.walk, ch.phase * (a < .5 ? C1.run : C1.walk).duration, P2); blendPose(run, P2, a < .5 ? a : 1 - a); }
        if (b > 0) { sampleClip(J, C1.sprint, ch.phase * C1.sprint.duration, P2); blendPose(run, P2, b); }
        blendPose(P1, run, w * (.94 - .06 * a));
      }
    } else if (act === 'crouch') {
      sampleClip(J, C1.crouch, ch.t, P1); ch.phase = (ch.phase + dir * dt / C1.sneak.duration * Math.max(.5, v / S.gait.sneak) + 1) % 1;
      if (ch.wMove > .01) { sampleClip(J, C1.sneak, ch.phase * C1.sneak.duration, P2); blendPose(P1, P2, ch.wMove); }
    } else if (act === 'air') {
      // rising: leap with the leading leg, then tuck or stretch for the landing depending on the fall
      sampleClip(J, C1.jump, ch.actT * 1.15, P1, false);
      const fall = Math.max(0, Math.min(1, (ch.actT - .22) / .3)); sampleClip(J, C1.fall, ch.t, P2); blendPose(P1, P2, fall * .85);
      if (v > 4.4) { sampleClip(J, C1.tuck, ch.t, P2); blendPose(P1, P2, .55 * Math.sin(Math.min(1, ch.actT / .55) * Math.PI)); }
    } else if (act === 'slide') sampleClip(J, C1.slide, ch.t, P1);
    else if (act === 'climb') sampleClip(J, C1.climb, (s.actP != null ? s.actP : Math.min(1, ch.actT / .5)) * C1.climb.duration, P1, false);
    else if (act === 'scale') { ch.phase = (ch.phase + dt * .75) % 1; sampleClip(J, C1.run, ch.phase * C1.run.duration, P1); }
    else if (act === 'roll') sampleClip(J, C1.roll, .12 + (s.actP != null ? s.actP : Math.min(1, ch.actT / .7)) * (C1.roll.duration - .3), P1, false);
    else if (act === 'dead') sampleClip(J, C1.death, ch.actT, P1, false);
    ch.landT += dt;
    if (ch.landT < .5 && act === 'ground') { const w = Math.sin(Math.min(1, ch.landT / .12) * Math.PI / 2) * Math.max(0, 1 - Math.max(0, ch.landT - .12) / .38); sampleClip(J, C1.land, .06 + ch.landT, P2, false); blendPose(P1, P2, w * (.35 + ch.landPow * .55) * (1 - Math.min(1, v / 9))); }
    ch.wHit = Math.max(0, ch.wHit - dt * 3.4); if (s.hit) ch.wHit = 1;
    if (ch.wHit > .01 && act !== 'dead') { sampleClip(J, C1.hit, (1 - ch.wHit) * C1.hit.duration, P2, false); blendPose(P1, P2, ch.wHit * .55, S.masks[BONE.spine1]); }
    if (ch.fade < 1) { const e = ch.fade * ch.fade * (3 - 2 * ch.fade); blendPose(P1, ch.from, 1 - e); }
    const W = fk(P1, ch.W, body);

    // --- whole-body turn, wall-run / slide lean and torso aim
    ch.pitch = ease(ch.pitch, s.dead ? 0 : s.pitch || 0, 14, dt); ch.lean = ease(ch.lean, act === 'wall' ? s.wallSide * .42 : 0, 9, dt);
    const all = S.sets[0], hold = act === 'dead' || act === 'climb' || act === 'scale' || act === 'roll' ? 0 : 1; ch.wHold = ease(ch.wHold, hold, hold ? 9 : 16, dt);
    const aim = ch.wHold * (s.aiming ? 1 : 0); ch.wAim = ease(ch.wAim, aim, 12, dt); ch.wSprint = ease(ch.wSprint, s.sprint && !s.aiming && act === 'ground' ? 1 : 0, 9, dt);
    turn(W, all, Q.axis(0, 1, 0, ch.legYaw), [0, 0, 0]);
    if (Math.abs(ch.lean) > .002) turn(W, all, Q.axis(0, 0, 1, -ch.lean), [0, .1, 0]);
    const live = s.dead ? 0 : 1, twist = -ch.legYaw * live;
    turn(W, S.sets[BONE.spine1], Q.axis(0, 1, 0, twist * .5), posOf(W, BONE.spine1));
    if (Math.abs(ch.lean) > .002) turn(W, S.sets[BONE.spine1], Q.axis(0, 0, 1, ch.lean * .55), posOf(W, BONE.spine1));
    turn(W, S.sets[BONE.chest], Q.mul([], Q.axis(0, 1, 0, twist * .5), Q.axis(1, 0, 0, -ch.pitch * .35 * ch.wHold)), posOf(W, BONE.chest));
    // Keep the head level and looking down the sights whatever the spine does.
    if (live && ch.wHold > .02) {
      const hm = W.subarray(BONE.neck * 16, BONE.neck * 16 + 16), f = unit3([hm[8], hm[9], hm[10]]), pz = -(ch.pitch * .9), want = unit3([0, -Math.sin(pz), Math.cos(pz)]);
      const q = Q.lerp([0, 0, 0, 1], Q.arc(f, want), .75 * ch.wHold); turn(W, S.sets[BONE.neck], q, posOf(W, BONE.neck));
    }

    // --- gun and arms: the gun is placed from the chest, then both hands are solved onto it
    if (ch.wHold > .01) {
      const a = ch.wAim, r = ch.wSprint * (1 - a), w = S.weapons[s.weapon] || S.weapons.rifle, chest = posOf(W, BONE.chest), neck = posOf(W, BONE.neck), bob = Math.sin(ch.phase * Math.PI * 4) * .018 * Math.min(1, v / 5);
      const low = act === 'slide' ? .12 : 0, yaw = (1 - a) * (.38 + r * .62), pit = a * -ch.pitch + (1 - a) * (.5 - r * .62);
      const off = [-(.13 * a + .12 * (1 - a) - r * .06), 0, .2 * a + (.23 + r * .02) * (1 - a)], rise = a * (neck[1] - chest[1] + .035) + (1 - a) * (.0 + r * .05) + bob + low;
      const qp = Q.axis(1, 0, 0, a * -ch.pitch), o = Q.rot(qp, [off[0], rise - .06, off[2]]), gp = [chest[0] + o[0], chest[1] + o[1] + .06, chest[2] + o[2]];
      const qg = Q.mul([], Q.axis(0, 1, 0, yaw), Q.axis(1, 0, 0, pit)), k = ch.wHold;
      const qr = Q.mul([], qg, S.qHandR), ql = Q.mul([], qg, S.qHandL), pr = Q.rot(qr, S.palmR), pl = Q.rot(ql, S.palmL), gr = Q.rot(qg, [-w.grip[0], w.grip[1] - .02, -w.grip[2]]);
      const hr = posOf(W, BONE.handR), hl = posOf(W, BONE.handL), tr = [gp[0] - pr[0], gp[1] - pr[1], gp[2] - pr[2]], tl = [gp[0] + gr[0] - pl[0], gp[1] + gr[1] - pl[1], gp[2] + gr[2] - pl[2]];
      const mix = (p, q) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k], rotOf = j => Q.fromM(W.subarray(j * 16, j * 16 + 16)), qr0 = rotOf(BONE.handR), ql0 = rotOf(BONE.handL);
      armTo(W, BONE.armR, BONE.foreR, BONE.handR, mix(hr, tr), [-.75, -1, -.15], Q.lerp(qr0, qr, k));
      armTo(W, BONE.armL, BONE.foreL, BONE.handL, mix(hl, tl), [.55, -1, .05], Q.lerp(ql0, ql, k));
    }
    M.mul(ch.gun, W.subarray(BONE.handR * 16, BONE.handR * 16 + 16), S.gunInHand);
    ch.wScale = ease(ch.wScale || 0, act === 'scale' ? 1 : 0, 14, dt);
    if (ch.wScale > .01) {
      const chest = posOf(W, BONE.chest), k = ch.wScale;
      for (const [x, up, fore, hand, qh, at] of [[-1, BONE.armR, BONE.foreR, BONE.handR, S.qHandR, 0], [1, BONE.armL, BONE.foreL, BONE.handL, S.qHandL, .5]]) {
        const h0 = posOf(W, hand), c = Math.cos((ch.phase + at) * Math.PI * 2), to = [chest[0] + x * .2, chest[1] + .3 + c * .24, chest[2] + .34 - Math.max(0, Math.sin((ch.phase + at) * Math.PI * 2)) * .08];
        armTo(W, up, fore, hand, [0, 1, 2].map(n => h0[n] + (to[n] - h0[n]) * k), [x * .9, -.6, -.2], Q.lerp(Q.fromM(W.subarray(hand * 16, hand * 16 + 16)), Q.mul([], Q.axis(1, 0, 0, -1.2), qh), k));
      }
      if (act === 'scale') { // the gun hangs across the back
        const qr = Q.mul([], Q.mul([], Q.axis(0, 0, 1, .6), Q.axis(1, 0, 0, -1.45)), S.qHandR), p = Q.rot(qr, S.palmR);
        M.mul(ch.gun, M.trs(tmp2, [chest[0] - p[0], chest[1] - .12 - p[1], chest[2] - .2 - p[2]], qr, one3), S.gunInHand);
      }
    }
    bonesFrom(W, body, ch.bones);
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

  // Is a sphere inside the current view?
  R.sees = function (x, y, z, r) {
    const w = VP[3] * x + VP[7] * y + VP[11] * z + VP[15]; if (w < -r) return false;
    const cx = VP[0] * x + VP[4] * y + VP[8] * z + VP[12], cy = VP[1] * x + VP[5] * y + VP[9] * z + VP[13], kx = Pm[0] + 1, ky = Pm[5] + 1;
    return Math.abs(cx) < w + r * kx && Math.abs(cy) < w + r * ky;
  };
  let boundProp = null;
  const model = M.ident(), mtmp = M.ident();
  function drawProp(mesh, m, tint, opt = {}) {
    gl.uniformMatrix4fv(P.prop.u.uModel, false, m); gl.uniform3fv(P.prop.u.uTint, tint); gl.uniform1f(P.prop.u.uEmit, opt.emit || 0); gl.uniform1f(P.prop.u.uWave, opt.wave || 0); gl.uniform1f(P.prop.u.uQ, 1);
    if (boundProp !== mesh) { boundProp = mesh; attrib(P.prop, 'aPos', mesh.vb, 3, gl.FLOAT, false, 28, 0); attrib(P.prop, 'aNrm', mesh.vb, 3, gl.BYTE, true, 28, 12); attrib(P.prop, 'aCol', mesh.vb, 4, gl.UNSIGNED_BYTE, true, 28, 16); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ib); }
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0); R.stats.draws++;
  }
  const WHITE = [1, 1, 1], FLASH_LIT = [2.3, 1.45, .85], FLASH_ARM = [1.5, 1.2, 1];
  function useProps(vp) { useProgram(P.prop); gl.uniformMatrix4fv(P.prop.u.uVP, false, vp); setLight(P.prop, true); gl.uniform1f(P.prop.u.uTime, time); gl.uniform1f(P.prop.u.uUseShadow, 1); }
  function drawWeaponMesh(w, m, tint = WHITE, first = 0, count = w.gpu.count) {
    const prog = P.prop; gl.uniform3fv(prog.u.uTint, tint); gl.uniform1f(prog.u.uEmit, 0); gl.uniform1f(prog.u.uWave, 0);
    const g = w.gpu; boundProp = null; gl.uniformMatrix4fv(prog.u.uModel, false, m); gl.uniform1f(prog.u.uQ, g.q);
    attrib(prog, 'aPos', g.vb, 3, gl.SHORT, false, 16, 0); attrib(prog, 'aNrm', g.vb, 3, gl.BYTE, true, 16, 8); attrib(prog, 'aCol', g.vb, 4, gl.UNSIGNED_BYTE, true, 16, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ib); gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, first * 2); R.stats.draws++;
  }
  function charModel(o, x, y, z, yaw) { return M.model(o, x, y, z, yaw + Math.PI); }

  // Mannequin colours: shell in the team colour, joints in a light contrast.
  const TEAM = {blue: [[.13, .40, .92], [.86, .90, .98]], red: [[.93, .27, .16], [1.0, .82, .36]]};
  function bindSkin(prog, g) {
    attrib(prog, 'aPos', g.vb, 3, gl.SHORT, false, 24, 0); attrib(prog, 'aNrm', g.vb, 3, gl.BYTE, true, 24, 8); attrib(prog, 'aCol', g.vb, 4, gl.UNSIGNED_BYTE, true, 24, 12);
    attrib(prog, 'aJnt', g.vb, 4, gl.UNSIGNED_BYTE, false, 24, 16); attrib(prog, 'aWgt', g.vb, 4, gl.UNSIGNED_BYTE, true, 24, 20);
    gl.uniform1f(prog.u.uQ, g.q);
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
  function flushFx() {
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

  // ---------------- first-person arms
  // One right arm with jointed fingers; the left is the same arm mirrored, so everything below is worked out
  // for a right arm in view space (x right, y up, -z forward) and left-hand places are given with x flipped.
  // A hand is {p: middle of the palm, q: rotation, c: finger curl (index..little, thumb): 0 flat, 1 loose, 2 fist}.
  const PALM = [-.03, .085, 0], ARM_TMP = new Float32Array(18 * 16), ARM_BONES = new Float32Array(18 * 12), armM = M.ident();
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  function axesM(o, x, y, z, p) { o[0] = x[0]; o[1] = x[1]; o[2] = x[2]; o[3] = 0; o[4] = y[0]; o[5] = y[1]; o[6] = y[2]; o[7] = 0; o[8] = z[0]; o[9] = z[1]; o[10] = z[2]; o[11] = 0; o[12] = p[0]; o[13] = p[1]; o[14] = p[2]; o[15] = 1; return o; }
  // Rotation of a hand whose fingers point along f and whose palm faces n.
  const facing = (f, n) => { const y = unit3(f), k = n[0] * y[0] + n[1] * y[1] + n[2] * y[2], x = unit3([y[0] * k - n[0], y[1] * k - n[1], y[2] * k - n[2]]); return Q.fromM(axesM(M.ident(), x, y, cross(x, y), [0, 0, 0])); };
  const hand = (p, f, n, c) => ({p, q: facing(f, n), c: Array.isArray(c) ? c : [c, c, c, c, c]});
  const mixHand = (a, b, t) => t <= 0 ? a : t >= 1 ? b : {p: mix3(a.p, b.p, t), q: Q.lerp(a.q, b.q, t), c: a.c.map((v, i) => v + (b.c[i] - v) * t)};
  // Where the hands hold each gun (gun frame in metres), and where the magazine or shell goes in.
  const hold = (r, l, mag, feeds = 1) => ({r, l, mag, feeds});
  const HOLD = {
    rifle: hold(hand([.012, -.03, .012], [-.12, .22, -1], [-1, 0, .1], [1.25, 1.75, 1.75, 1.75, 1.2]), hand([.012, .052, -.345], [-.75, .12, -.62], [-.5, .9, 0], [1.35, 1.4, 1.45, 1.5, .8]), [0, -.06, -.21]),
    smg: hold(hand([.016, -.03, .012], [-.12, .22, -1], [-1, 0, .1], [1.25, 1.7, 1.7, 1.7, 1.2]), hand([.014, .048, -.3], [-.75, .12, -.62], [-.5, .9, 0], [1.2, 1.25, 1.3, 1.35, .7]), [0, -.09, -.18]),
    shotgun: hold(hand([.016, -.03, .04], [-.12, .1, -1], [-1, .1, .1], [1.25, 1.75, 1.75, 1.75, 1.2]), hand([.014, -.03, -.39], [-.75, .12, -.62], [-.5, .9, 0], [1.3, 1.35, 1.4, 1.45, .8]), [0, -.02, -.12], 4),
    sniper: hold(hand([.018, -.03, .04], [-.12, .1, -1], [-1, .1, .1], [1.25, 1.75, 1.75, 1.75, 1.2]), hand([.014, -.024, -.37], [-.75, .12, -.62], [-.5, .9, 0], [1.2, 1.25, 1.3, 1.35, .7]), [0, 0, -.13], 3),
    rocket: hold(hand([.014, -.02, .012], [-.12, .22, -1], [-1, 0, .1], [1.25, 1.75, 1.75, 1.75, 1.2]), hand([.014, -.02, -.125], [-.2, .15, -1], [-1, .1, 0], [1.7, 1.7, 1.7, 1.7, 1.3]), [0, .04, -.4])
  };
  R.HOLD = HOLD; // for layout checks
  const fpArm = {w: 0, act: null, both: 0};
  function drawArm(left, h, camW, team) {
    const A = S.arm, T = A.t, l1 = Math.hypot(T[1][0], T[1][1], T[1][2]), l2 = Math.hypot(T[2][0], T[2][1], T[2][2]), off = Q.rot(h.q, PALM), w = [h.p[0] - off[0], h.p[1] - off[1], h.p[2] - off[2]];
    // The shoulder follows when the hand is out of reach (it is never in view); the elbow hangs down and out.
    let s = [.2, -.3, .06], d = [w[0] - s[0], w[1] - s[1], w[2] - s[2]], len = Math.hypot(d[0], d[1], d[2]); d = [d[0] / len, d[1] / len, d[2] / len]; const far = Math.max(0, len - (l1 + l2) * .97); s = [s[0] + d[0] * far, s[1] + d[1] * far, s[2] + d[2] * far]; len -= far;
    const pole = [.35, -1, .1], k = pole[0] * d[0] + pole[1] * d[1] + pole[2] * d[2], n = unit3([pole[0] - d[0] * k, pole[1] - d[1] * k, pole[2] - d[2] * k]), x = (l1 * l1 - l2 * l2 + len * len) / (2 * len), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)), e = [0, 1, 2].map(i => s[i] + d[i] * x + n[i] * y);
    const W = ARM_TMP, at = j => W.subarray(j * 16, j * 16 + 16), hz = Q.rot(h.q, [0, 0, 1]), hy = Q.rot(h.q, [0, 1, 0]);
    const along = (j, a, b) => { const v = unit3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), q = Q.rot(Q.arc(hy, v), hz); axesM(at(j), cross(v, q), v, q, a); }; // no twist between hand and forearm
    along(0, s, e); along(1, e, w); M.trs(at(2), w, h.q, one3);
    const F = A.poses;
    for (let j = 3; j < 18; j++) { const i = j - 3, c = h.c[i / 3 | 0]; M.trs(fkTmp, T[j], c < 1 ? Q.lerp(F.flat[i], F.loose[i], Math.max(0, c)) : Q.lerp(F.loose[i], F.fist[i], Math.min(1, c - 1)), one3); M.mul(at(j), at(A.parent[j]), fkTmp); }
    for (let j = 0; j < 18; j++) { M.mul(tmp, at(j), A.invBind.subarray(j * 16, j * 16 + 16)); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) ARM_BONES[j * 12 + r * 4 + c] = tmp[c * 4 + r]; }
    armM.set(camW); if (left) { armM[0] = -armM[0]; armM[1] = -armM[1]; armM[2] = -armM[2]; gl.frontFace(gl.CW); }
    gl.uniformMatrix4fv(P.skin.u.uModel, false, armM); gl.uniform4fv(P.skin.u.uBones, ARM_BONES);
    gl.uniform3fv(P.skin.u.uTeamA, team[0]); gl.uniform3fv(P.skin.u.uTeamB, team[1]);
    gl.drawElements(gl.TRIANGLES, A.gpu.count, gl.UNSIGNED_SHORT, 0); R.stats.draws++; if (left) gl.frontFace(gl.CCW);
  }
  // What the hands do this frame: hold the gun, feed it, throw, push off a ledge, touch the wall, climb.
  function drawArms(vm, local, camW, vpm, dt) {
    const H = HOLD[vm.weapon] || HOLD.rifle, a = vm.hands || {}, qg = Q.fromM(local), qm = [qg[0], -qg[1], -qg[2], qg[3]], s = vmScale, team = TEAM[vm.team] || TEAM.blue;
    const onGun = (h, left, over) => { const p = (over || h.p).map(v => v * s), v = Q.rot(left ? qm : qg, p); return {p: [v[0] + (left ? -local[12] : local[12]), v[1] + local[13], v[2] + local[14]], q: Q.mul([], left ? qm : qg, h.q), c: h.c}; };
    let R1 = onGun(H.r, false), L1 = onGun(H.l, true), item = null, act = null, loose = null;
    R1.c = R1.c.slice(); R1.c[0] += vm.flash > 0 ? .3 : 0;
    const p = a.reload || 0;
    if (p > 0) {
      const feed = hand([.012, 0, 0], [-.35, .25, -1], [-1, .15, 0], [1.4, 1.4, 1.45, 1.5, 1]), G = onGun(feed, true, [.02, H.mag[1], H.mag[2]]), D = {...G, p: [.12, -.42, -.3]}, n = H.feeds, u = p < .14 ? 0 : p > .8 ? 1 : (p - .14) / .66, rocket = vm.weapon === 'rocket';
      let m; // 0 down by the pouch, 1 at the gun
      if (n > 1) { const v = u * n % 1; m = u >= 1 ? 1 : smooth(.15, .5, v) * (1 - smooth(.72, 1, v) * (u * n < n - 1 ? 1 : 0)); item = m < .97 && u < 1 ? 'shell' : null; }
      else { m = (rocket ? 0 : 1 - smooth(.08, .34, u)) + smooth(.52, .82, u); item = p < .82 && (rocket || u > .05) ? 'loose' : null; if (item) loose = [0, 1, 2].map(i => (D.p[i] - G.p[i]) * (1 - m) * (i ? 1 : -1)); }
      L1 = mixHand(mixHand(D, G, m), L1, p < .14 ? 1 - smooth(0, .14, p) : smooth(.82, .97, p));
    }
    if (a.throwT > 0) { const u = 1 - a.throwT, f = smooth(0, .28, u); act = hand(mix3([.3, -.2, -.28], u < .28 ? [.14, .0, -.5] : [.06, -.42, -.42], u < .28 ? f : 1), [-.1, .8 - f * .5, -.5 - f * .4], [-.35, -.35 * f, -1], u < .2 ? 1.6 : .4); if (u >= .28) { const v = smooth(.28, .95, u); act.p = mix3([.14, 0, -.5], [.05, -.42, -.4], v); act.c = [.4, .4, .4, .4, .5]; } if (u < .2) item = 'nade'; }
    else if (a.vault != null && !a.tall) { const v = a.vault; act = hand([.1, -.07 - v * .34, -.46 + v * .16], [-.25, .25, -1], [0, -1, -.15], [.7, .7, .7, .7, .5]); }
    else if (a.wall > .35) act = hand([.36, .02 + Math.sin(a.bob * 2) * .012, -.5 + Math.cos(a.bob) * .03], [.12, .8, -.6], [1, 0, -.1], [.45, .4, .45, .55, .5]);
    const k = 1 - Math.exp(-dt * (act ? 22 : 11)); fpArm.w += ((act ? 1 : 0) - fpArm.w) * k; if (act) fpArm.act = act;
    if (fpArm.w > .01 && fpArm.act) L1 = mixHand(L1, fpArm.act, a.throwT > .72 ? 1 : fpArm.w);
    fpArm.both += ((a.tall && a.vault != null ? 1 : 0) - fpArm.both) * (1 - Math.exp(-dt * 16));
    if (fpArm.both > .01) { // hand over hand, then both palms on the edge
      const up = a.vault != null ? a.up : 1, at = i => { const c = ((a.pull || 0) / 2 + i / 2) % 1, y = c < .36 ? -.3 + smooth(0, .36, c) * .42 : .12 - smooth(.36, 1, c) * .42, out = c < .36 ? Math.sin(c / .36 * Math.PI) * .07 : 0, g = hand([.15, y, -.47 + out], [-.08, 1, -.2], [0, .1, -1], [1.15, 1.1, 1.1, 1.15, .7]); return mixHand(g, hand([.17, -.1 - smooth(.5, 1, up) * .4, -.42], [-.2, .3, -1], [0, -1, -.2], .6), smooth(0, .3, up)); };
      L1 = mixHand(L1, at(0), fpArm.both); R1 = mixHand(R1, at(1), fpArm.both);
    }
    useProgram(P.skin); gl.uniformMatrix4fv(P.skin.u.uVP, false, vpm); setLight(P.skin, true); gl.uniform1f(P.skin.u.uEmit, 0); gl.uniform1f(P.skin.u.uUseShadow, 1); gl.uniform3fv(P.skin.u.uTint, vm.flash > 0 ? FLASH_ARM : WHITE);
    bindSkin(P.skin, S.arm.gpu); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, S.arm.gpu.ib);
    drawArm(false, R1, camW, team); drawArm(true, L1, camW, team);
    return item && {item, loose, p: [-L1.p[0], L1.p[1], L1.p[2]], q: [L1.q[0], -L1.q[1], -L1.q[2], L1.q[3]]};
  }
  // Shell or grenade in the left hand.
  const ITEM = {shell: [[.02, .02, .065], [.75, .16, .12]], nade: [[.055, .07, .055], [.22, .3, .2]]};
  function drawItem(it, qg, camW) {
    const d = ITEM[it.item], m = M.trs(M.ident(), [it.p[0] + .004, it.p[1] + .01, it.p[2] - .01], it.item === 'nade' ? it.q : qg, one3);
    for (let c = 0; c < 3; c++) for (let i = 0; i < 3; i++) m[c * 4 + i] *= d[0][c]; drawProp(unitBox, M.mul(M.ident(), camW, m), d[1]);
  }

  // ---------------- main draw
  const skyBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  // scene: {characters:[{ch,x,y,z,yaw,team,visible}], props:[{kind,...}], fx callback, viewmodel:{...}}
  R.render = function (scene) {
    time += scene.dt || 0; R.stats.draws = 0;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // world
    useProgram(P.world); gl.uniformMatrix4fv(P.world.u.uVP, false, VP); setLight(P.world, true); gl.uniform1i(P.world.u.uTex, 0); gl.activeTexture(gl.TEXTURE0);
    drawWorld(P.world, batches);
    gl.disable(gl.CULL_FACE);
    // characters
    if (S) {
      useProgram(P.skin); gl.uniformMatrix4fv(P.skin.u.uVP, false, VP); setLight(P.skin, true); gl.uniform1f(P.skin.u.uEmit, 0); gl.uniform1f(P.skin.u.uUseShadow, 1);
      let bound = null;
      for (const c of scene.characters) {
        if (!c.visible) continue;
        const g = S.gpu[c.ch.body]; if (g !== bound) { bindSkin(P.skin, g); bound = g; }
        const team = TEAM[c.team] || TEAM.blue;
        gl.uniform3fv(P.skin.u.uTeamA, team[0]); gl.uniform3fv(P.skin.u.uTeamB, team[1]); gl.uniform3fv(P.skin.u.uTint, c.flash ? [1.8, 1.4, 1.4] : [1, 1, 1]);
        charModel(model, c.x, c.y, c.z, c.yaw);
        gl.uniformMatrix4fv(P.skin.u.uModel, false, model); gl.uniform4fv(P.skin.u.uBones, c.ch.bones);
        const m = Math.hypot(c.x - cam.x, c.z - cam.z) / Pm[5] > (R.lite ? 6 : 13) ? g.low : g; // 13: about 18 m without a scope, 70 px tall at FHD
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0); R.stats.draws++;
      }
      useProps(VP);
      for (const c of scene.characters) {
        if (!c.visible || c.ch.deadT > 1.2) continue;
        const w = S.weapons[c.weapon] || S.weapons.rifle; charModel(model, c.x, c.y, c.z, c.yaw);
        M.mul(mtmp, model, c.ch.gun); drawWeaponMesh(w, mtmp);
      }
    } else useProps(VP);
    // props
    for (const p of scene.props) {
      if (!R.sees(p.x, p.y, p.z, p.sy > 2 ? p.sy : 1.8)) continue;
      if (p.kind === 'box') { M.model(model, p.x, p.y, p.z, p.yaw || 0, p.sx, p.sy, p.sz); drawProp(unitBox, model, p.color, {emit: p.emit}); }
      else if (p.kind === 'cloth') { M.model(model, p.x, p.y, p.z, p.yaw || 0, 1, 1, 1); drawProp(cloth, model, p.color, {wave: .09}); }
      else if (p.kind === 'weapon' && S) { const w = S.weapons[p.weapon]; if (!w) continue; M.model(model, p.x, p.y, p.z, p.yaw || 0); drawWeaponMesh(w, model); }
    }
    // sky (only where nothing was drawn)
    useProgram(P.sky); gl.uniformMatrix4fv(P.sky.u.uInvVP, false, invVP); gl.uniform3fv(P.sky.u.uSun, sun); gl.uniform3fv(P.sky.u.uFogCol, LIGHT.uFogCol);
    attrib(P.sky, 'aPos', skyBuf, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); R.stats.draws++;
    // effects
    if (scene.fx) scene.fx(R);
    flushFx();
    // viewmodel
    const vm = scene.viewmodel; R.muzzle = null;
    if (S && vm && vm.visible) {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const vP = M.persp(M.ident(), vm.fov || 1.05, canvas.width / canvas.height, .02, 10);
      // camera world matrix (inverse view)
      const camW = M.ident(), r = cam.right, u = cam.up, f = cam.fwd;
      camW[0] = r[0]; camW[1] = r[1]; camW[2] = r[2]; camW[4] = u[0]; camW[5] = u[1]; camW[6] = u[2]; camW[8] = -f[0]; camW[9] = -f[1]; camW[10] = -f[2]; camW[12] = cam.x; camW[13] = cam.y; camW[14] = cam.z;
      const local = M.ident(); M.model(local, vm.x, vm.y, vm.z, vm.yaw || 0);
      if (vm.pitch) M.mul(local, local, M.aroundPoint(M.ident(), [1, 0, 0], vm.pitch, [0, 0, 0]));
      if (vm.roll) M.mul(local, local, M.aroundPoint(M.ident(), [0, 0, 1], vm.roll, [0, 0, 0]));
      const sc = M.ident(); sc[0] = sc[5] = sc[10] = vmScale;
      const m1 = M.mul(M.ident(), camW, local), vmModel = M.mul(M.ident(), m1, sc);
      const vpm = M.mul(M.ident(), vP, V);
      const item = drawArms(vm, local, camW, vpm, scene.dt || .016);
      useProps(vpm); if (item && !item.loose) drawItem(item, Q.fromM(local), camW);
      const w = S.weapons[vm.weapon] || S.weapons.rifle;
      const out = item && item.loose, tint = vm.flash > 0 ? FLASH_LIT : WHITE; drawWeaponMesh(w, vmModel, tint, 0, w.gpu.count - (out ? w.loose : 0));
      if (out && w.loose) { const m = vmModel.slice(); for (let i = 0; i < 3; i++) m[12 + i] += camW[i] * out[0] + camW[4 + i] * out[1] + camW[8 + i] * out[2]; drawWeaponMesh(w, m, tint, w.gpu.count - w.loose, w.loose); }
      // The barrel's mouth, and the world point that shows at the same spot on screen: tracers start there.
      const vi = R.vmInfo(vm.weapon), mz = [0, vi.mouth, -vi.muzzle - .03];
      const px = m1[0] * mz[0] + m1[4] * mz[1] + m1[8] * mz[2] + m1[12], py = m1[1] * mz[0] + m1[5] * mz[1] + m1[9] * mz[2] + m1[13], pz = m1[2] * mz[0] + m1[6] * mz[1] + m1[10] * mz[2] + m1[14];
      const o = [px - cam.x, py - cam.y, pz - cam.z], k = vP[5] / Pm[5], cx = (o[0] * r[0] + o[1] * r[1] + o[2] * r[2]) * k, cy = (o[0] * u[0] + o[1] * u[1] + o[2] * u[2]) * k, cz = o[0] * f[0] + o[1] * f[1] + o[2] * f[2];
      R.muzzle = [0, 1, 2].map(n => r[n] * cx + u[n] * cy + f[n] * cz); // relative to the eye
      if (vm.flash > 0) {
        const saveVP = VP.slice(); VP.set(vpm);
        const s = vm.flash * (.75 + Math.random() * .45);
        R.billboard(px, py, pz, .17 * s, [.95, .42, .1, 0]); R.billboard(px, py, pz, .1 * s, [1, .7, .25, 0]); R.billboard(px, py, pz, .05 * s, [1, .95, .8, .2]);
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
