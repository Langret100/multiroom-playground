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
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 420);
function tex(draw, size) { const c = document.createElement('canvas'); c.width = c.height = size || 128; draw(c.getContext('2d'), c.width); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
// sky: vertical gradient background
scene.background = (() => { const c = document.createElement('canvas'); c.width = 2; c.height = 256; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#4fb0ff'); g.addColorStop(0.55, '#a8dcff'); g.addColorStop(1, '#ffd2ea'); x.fillStyle = g; x.fillRect(0, 0, 2, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
scene.fog = new THREE.Fog(0xd6ecff, 90, 300);
scene.add(new THREE.HemisphereLight(0xffffff, 0xe0a8d6, 0.95));
const sun = new THREE.DirectionalLight(0xfff2dc, 1.7); sun.position.set(18, 40, -12); scene.add(sun);
function resize() {
  const w = innerWidth, h = innerHeight;
  // FHD target: render up to 1920 px wide, never above the device pixel ratio.
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, Math.max(1, 1920 / Math.max(w, 1))));
  renderer.setSize(w, h, false); camera.aspect = w / Math.max(h, 1); camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ------------------------------------------------------------------ toon look: shared materials and pattern textures
const toonGrad = (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 1; const x = c.getContext('2d'); ['#8a8a8a', '#c2c2c2', '#ececec', '#ffffff'].forEach((col, i) => { x.fillStyle = col; x.fillRect(i, 0, 1, 1); }); const t = new THREE.CanvasTexture(c); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; return t; })();
const dotsTex = tex((x, s) => { x.fillStyle = '#fff'; x.fillRect(0, 0, s, s); x.strokeStyle = 'rgba(80,40,80,0.08)'; x.lineWidth = 4; x.strokeRect(2, 2, s - 4, s - 4); x.fillStyle = 'rgba(255,255,255,0.9)'; x.fillStyle = 'rgba(90,40,90,0.07)'; for (const [cx, cy] of [[s * 0.25, s * 0.25], [s * 0.75, s * 0.75]]) { x.beginPath(); x.arc(cx, cy, s * 0.11, 0, 7); x.fill(); } });
const stripeTex = tex((x, s) => { x.fillStyle = '#fff'; x.fillRect(0, 0, s, s); x.fillStyle = 'rgba(70,20,70,0.16)'; for (let i = -s; i < s * 2; i += s / 2) { x.beginPath(); x.moveTo(i, s); x.lineTo(i + s / 4, s); x.lineTo(i + s / 4 + s, 0); x.lineTo(i + s, 0); x.fill(); } });
const swirlTex = tex((x, s) => { x.fillStyle = '#fff'; x.fillRect(0, 0, s, s); x.strokeStyle = 'rgba(70,20,70,0.22)'; x.lineWidth = 10; x.beginPath(); for (let a = 0; a < 19; a += 0.08) { const r = a * 3.3; x.lineTo(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r); } x.stroke(); });
const checkTex = tex((x, s) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#2a1530' : '#ffffff'; x.fillRect(i * s / 8, j * s / 8, s / 8, s / 8); } });
const matCache = new Map();
function toon(color, map, extra) {
  const hex = color instanceof THREE.Color ? color.getHex() : color, key = hex + '|' + (map ? map.uuid : '') + '|' + (extra ? JSON.stringify(extra) : '');
  let m = matCache.get(key); if (!m) { m = new THREE.MeshToonMaterial(Object.assign({color: hex, gradientMap: toonGrad, map: map || null}, extra || {})); m.userData.cached = true; matCache.set(key, m); } return m;
}
function scaleUV(geo, from, to, su, sv) { const uv = geo.attributes.uv; for (let i = from; i < to; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); uv.needsUpdate = true; return geo; }
function tiledBox(w, h, d, tile) { const g = new THREE.BoxGeometry(w, h, d), s = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; for (let f = 0; f < 6; f++) scaleUV(g, f * 4, f * 4 + 4, s[f][0] / tile, s[f][1] / tile); return g; }
const shade = (c, k) => new THREE.Color(c).multiplyScalar(k);
const tint = (c, k) => new THREE.Color(c).lerp(new THREE.Color(0xffffff), k);

// clouds and floating candy far away (static, built once)
(() => {
  const r = J.rng(77), geo = new THREE.SphereGeometry(1, 14, 10), list = [];
  for (let i = 0; i < 24; i++) { const a = r() * Math.PI * 2, d = 120 + r() * 90, cx = Math.cos(a) * d, cz = 110 + Math.sin(a) * d, cy = 8 + r() * 50, s = 4 + r() * 5; for (let k = 0; k < 5; k++) list.push([cx + (k - 2) * s * 0.75 + r() * 2, cy + r() * s * 0.35 - Math.abs(k - 2) * s * 0.2, cz + r() * 3, s * (0.55 + (2 - Math.abs(k - 2)) * 0.2)]); }
  const im = new THREE.InstancedMesh(geo, new THREE.MeshToonMaterial({color: 0xffffff, gradientMap: toonGrad, fog: false}), list.length), m4 = new THREE.Matrix4();
  list.forEach(([x, y, z, s], i) => im.setMatrixAt(i, m4.makeScale(s, s * 0.7, s).setPosition(x, y, z))); scene.add(im);
  const torus = new THREE.TorusGeometry(3, 1.3, 10, 22), ball = new THREE.SphereGeometry(2.4, 14, 10);
  for (let i = 0; i < 18; i++) { const m = new THREE.Mesh(i % 2 ? torus : ball, toon(COLORS[i % COLORS.length], i % 2 ? stripeTex : swirlTex)), a = r() * Math.PI * 2, d = 85 + r() * 50; m.position.set(Math.cos(a) * d, -12 + r() * 40, 110 + Math.sin(a) * d); m.rotation.set(r() * 3, r() * 3, 0); scene.add(m); }
})();

// ------------------------------------------------------------------ course meshes
const courseGroup = new THREE.Group(); scene.add(courseGroup);
let dyn = {sliders: [], spinners: [], balls: [], crown: null, goo: null, balloons: null, traps: [], gate: null, blinks: [], convs: [], pends: [], fans: []};
function disposeGroup(g) { g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.userData.cached) return; if (m.map && ![dotsTex, stripeTex, swirlTex, checkTex, chevronTex].includes(m.map)) m.map.dispose(); m.dispose(); }); }); g.clear(); }
function textBanner(text, bg, fg) { const t = tex((x, s) => { x.fillStyle = bg; x.fillRect(0, 0, s, s); x.font = `900 ${s * 0.16}px system-ui,sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = s * 0.03; x.strokeStyle = '#2a1530'; x.strokeText(text, s / 2, s / 2); x.fillStyle = fg; x.fillText(text, s / 2, s / 2); }, 512); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; }
function arch(x0, x1, y, z, text, col) {
  const p = toon(col, stripeTex);
  for (const x of [x0, x1]) { const g = scaleUV(new THREE.CylinderGeometry(0.7, 0.8, 8, 16), 0, 9999, 3, 3); const m = new THREE.Mesh(g, p); m.position.set(x, y + 4, z); courseGroup.add(m); const top = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), toon(0xffd23f)); top.position.set(x, y + 8.4, z); courseGroup.add(top); }
  const w = x1 - x0, ban = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, 0.7), [toon(col), toon(col), toon(col), toon(col), new THREE.MeshToonMaterial({map: textBanner(text, '#ffffff', '#ff5f8f'), gradientMap: toonGrad}), new THREE.MeshToonMaterial({map: textBanner(text, '#ffffff', '#ff5f8f'), gradientMap: toonGrad})]);
  ban.position.set((x0 + x1) / 2, y + 7.2, z); courseGroup.add(ban);
  const trim = new THREE.Mesh(scaleUV(new THREE.BoxGeometry(w, 0.4, 0.8), 0, 9999, w / 2, 1), toon(0xffffff, checkTex)); trim.position.set((x0 + x1) / 2, y + 5.95, z); courseGroup.add(trim);
}
function bunting(x0, x1, y, z) {
  const n = 16, geo = new THREE.ConeGeometry(0.32, 0.7, 3), im = new THREE.InstancedMesh(geo, toon(0xffffff), n), m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0));
  for (let i = 0; i < n; i++) { const k = (i + 0.5) / n, x = x0 + (x1 - x0) * k, sag = Math.sin(k * Math.PI) * 1.2; m4.compose(new THREE.Vector3(x, y - sag - 0.4, z), q, new THREE.Vector3(1, 1, 0.25)); im.setMatrixAt(i, m4); im.setColorAt(i, new THREE.Color(COLORS[i % COLORS.length])); }
  courseGroup.add(im);
  const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(x0, y, z), new THREE.Vector3((x0 + x1) / 2, y - 2.4, z), new THREE.Vector3(x1, y, z)), 20, 0.05, 4), toon(0xffffff)); courseGroup.add(rope);
  for (const x of [x0, x1]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, y, 8), toon(0xffffff)); pole.position.set(x, y / 2, z); courseGroup.add(pole); }
}
// side props: lollipops, balloon bunches, striped inflatable pillars, donuts (all instanced)
function sideProps(spots, r) {
  const sticks = [], discs = [], balloons = [], pillars = [], donuts = [];
  spots.forEach(([x, y, z, face], i) => {
    const kind = i % 4, col = COLORS[Math.floor(r() * COLORS.length)];
    if (kind === 0) { const h = 5 + r() * 3; sticks.push([x, y, z, h]); discs.push([x, y + h, z, 1.6 + r() * 0.6, face, col]); }
    else if (kind === 1) { for (let k = 0; k < 5; k++) balloons.push([x + (r() - 0.5) * 2, y + 4 + r() * 2.5, z + (r() - 0.5) * 2, COLORS[Math.floor(r() * COLORS.length)], r() * 6]); sticks.push([x, y, z, 4]); }
    else if (kind === 2) pillars.push([x, y, z, 3 + r() * 5, col]);
    else donuts.push([x, y + 2.4, z, face, col]);
  });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const make = (geo, mat, list, fn) => { if (!list.length) return null; const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((it, i) => { const col = fn(it); m4.compose(v, q, s); im.setMatrixAt(i, m4); if (col != null) im.setColorAt(i, new THREE.Color(col)); }); courseGroup.add(im); return im; };
  make(new THREE.CylinderGeometry(0.16, 0.16, 1, 8), toon(0xffffff), sticks, ([x, y, z, h]) => { v.set(x, y + h / 2, z); q.identity(); s.set(1, h, 1); return null; });
  make(new THREE.CylinderGeometry(1, 1, 0.32, 28), toon(0xffffff, swirlTex), discs, ([x, y, z, rad, face, col]) => { v.set(x, y, z); q.setFromEuler(e.set(0, face, Math.PI / 2)); s.set(rad, 1, rad); return col; });
  make(scaleUV(new THREE.CylinderGeometry(1, 1.1, 1, 18), 0, 9999, 3, 1), toon(0xffffff, stripeTex), pillars, ([x, y, z, h, col]) => { v.set(x, y + h / 2, z); q.identity(); s.set(1, h, 1); return col; });
  make(new THREE.SphereGeometry(1.15, 14, 10), toon(0xffffff), pillars, ([x, y, z, h]) => { v.set(x, y + h + 0.8, z); q.identity(); s.set(1, 1, 1); return 0xffd23f; });
  make(new THREE.TorusGeometry(1.5, 0.75, 12, 22), toon(0xffffff, dotsTex), donuts, ([x, y, z, face, col]) => { v.set(x, y, z); q.setFromEuler(e.set(0, face + Math.PI / 2, 0)); s.set(1, 1, 1); return col; });
  const bm = make(new THREE.SphereGeometry(1, 14, 10), toon(0xffffff, null, {}), balloons, ([x, y, z, col]) => { v.set(x, y, z); q.identity(); s.set(0.7, 0.85, 0.7); return col; });
  if (bm) dyn.balloons = {m: bm, list: balloons};
}
function raceTopAt(C, z) { let best = 0; for (const b of C.boxes) if (!b.move && !b.lintel && Math.abs(z - b.z) <= b.hz + 2) best = Math.max(best, b.y + b.hy); return Math.min(best, 8); }
function buildCourseMeshes(C) {
  disposeGroup(courseGroup); dyn = {sliders: [], spinners: [], balls: [], crown: null, goo: null, balloons: null, traps: [], gate: null, blinks: [], convs: [], pends: [], fans: []};
  const trims = [], r = J.rng((st.round ? st.round.seed : 1) ^ 0x77);
  for (const b of C.boxes) {
    if (b.trap != null) { buildTrap(b); continue; }
    if (b.blink) { const mat = new THREE.MeshToonMaterial({color: b.col, gradientMap: toonGrad, map: dotsTex}), m = new THREE.Mesh(tiledBox(b.hx * 2, b.hy * 2, b.hz * 2, 2), mat); m.position.set(b.x, b.y, b.z); courseGroup.add(m); dyn.blinks.push({b, m, mat, base: new THREE.Color(b.col)}); continue; }
    let top = toon(b.col, b.move ? stripeTex : dotsTex), side = toon(shade(b.col, 0.82), stripeTex);
    if (b.conv) { const ct = stripeTex.clone(); ct.needsUpdate = true; top = new THREE.MeshToonMaterial({color: b.col, gradientMap: toonGrad, map: ct}); dyn.convs.push({tex: ct, v: b.conv}); }
    if (b.bounce) top = toon(b.col, chevronTex);
    const m = new THREE.Mesh(tiledBox(b.hx * 2, b.hy * 2, b.hz * 2, 3), [side, side, top, side, side, side]);
    m.position.set(b.x, b.y, b.z); courseGroup.add(m);
    if (b.bounce) for (let k = -2; k <= 2; k++) { const sp = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.12, 6, 16), toon(0xffffff)); sp.rotation.x = Math.PI / 2; sp.position.set(b.x + k * 3.6, b.y + b.hy + 0.05, b.z); courseGroup.add(sp); }
    const edge = [[0, b.hz, b.hx * 2 + 0.25, 0.25], [0, -b.hz, b.hx * 2 + 0.25, 0.25], [b.hx, 0, 0.25, b.hz * 2], [-b.hx, 0, 0.25, b.hz * 2]];
    if (b.move) { for (const [ex, ez, w, d] of edge) { const t = new THREE.Mesh(new THREE.BoxGeometry(w, 0.18, d), toon(0xffffff)); t.position.set(ex, b.hy - 0.05, ez); m.add(t); } dyn.sliders.push({b, m}); }
    else if (b.hy >= 0.25 && b.hx >= 1 && b.hz >= 1) for (const [ex, ez, w, d] of edge) trims.push([b.x + ex, b.y + b.hy - 0.05, b.z + ez, w, d]);
  }
  if (trims.length) { const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.18, 1), toon(0xffffff), trims.length), m4 = new THREE.Matrix4(); trims.forEach(([x, y, z, w, d], i) => im.setMatrixAt(i, m4.makeScale(w, 1, d).setPosition(x, y, z))); courseGroup.add(im); }
  for (const c of C.cyls) {
    const h = c.y1 - c.y0, g = new THREE.CylinderGeometry(c.r, c.r * (c.floor ? 0.92 : 1), h, c.floor ? 64 : 16);
    const sideCount = g.attributes.uv.count; scaleUV(g, 0, sideCount, (Math.PI * 2 * c.r) / 3, h / 3);
    const m = new THREE.Mesh(g, [toon(shade(c.col, 0.82), stripeTex), toon(c.col, c.floor ? dotsTex : stripeTex), toon(shade(c.col, 0.7))]);
    m.position.set(c.x, (c.y0 + c.y1) / 2, c.z); courseGroup.add(m);
    if (c.floor) { const ring = new THREE.Mesh(new THREE.TorusGeometry(c.r - 0.1, 0.22, 8, 80), toon(0xffffff)); ring.rotation.x = Math.PI / 2; ring.position.set(c.x, c.y1, c.z); courseGroup.add(ring); }
    else { const cap = new THREE.Mesh(new THREE.SphereGeometry(c.r, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(0xffffff)); cap.position.set(c.x, c.y1, c.z); courseGroup.add(cap); }
  }
  for (const s of C.spinners) {
    const g = new THREE.Group(), h = s.y1 - s.y0;
    const bar = new THREE.Mesh(scaleUV(new THREE.BoxGeometry(s.len * 2, h, 0.46), 0, 9999, s.len / 1.5, 1), toon(s.col, stripeTex)); g.add(bar);
    for (const sx of [-1, 1]) { const end = new THREE.Mesh(new THREE.SphereGeometry(h * 0.62, 12, 8), toon(0xffffff)); end.position.x = sx * s.len; g.add(end); }
    g.position.set(s.x, (s.y0 + s.y1) / 2, s.z);
    const base = s.y0 > 3 || s.len > 10 ? Math.max(0, s.y0 - 0.12) : 0, hubH = s.y1 + 0.3 - base;
    const hub = new THREE.Mesh(scaleUV(new THREE.CylinderGeometry(0.6, 0.85, hubH, 18), 0, 9999, 2, 1), toon(0xffffff, stripeTex)); hub.position.set(s.x, base + hubH / 2, s.z);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), toon(s.col)); dome.position.set(s.x, base + hubH, s.z);
    courseGroup.add(g, hub, dome); dyn.spinners.push({s, g});
  }
  if (C.gate) buildGateSigns(C);
  // hammers on a gantry
  for (const d of C.pends || []) {
    const piv = new THREE.Group(); piv.position.set(d.x, d.py, d.z);
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, d.L, 6), toon(0xffffff)); rope.position.y = -d.L / 2; piv.add(rope);
    const head = new THREE.Mesh(new THREE.SphereGeometry(d.r, 20, 14), toon(d.col, swirlTex)); head.position.y = -d.L; head.scale.set(1, 1, 1.25); piv.add(head);
    for (const sx of [-1, 1]) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(d.r * 0.75, d.r * 0.75, 0.3, 16), toon(0xffffff)); cap.rotation.z = Math.PI / 2; cap.position.set(sx * d.r * 0.95, -d.L, 0); piv.add(cap); }
    courseGroup.add(piv); dyn.pends.push({d, piv});
    const span = d.L * Math.sin(d.amp) + 2.6, bar = new THREE.Mesh(scaleUV(new THREE.BoxGeometry(span * 2, 0.5, 0.5), 0, 9999, span, 1), toon(0xffffff, stripeTex)); bar.position.set(d.x, d.py + 0.25, d.z); courseGroup.add(bar);
    for (const sx of [-1, 1]) { const h = d.py + 9, post = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, h, 10), toon(d.col, stripeTex)); post.position.set(d.x + sx * span, d.py - h / 2 + 0.3, d.z); courseGroup.add(post); }
  }
  // fans that blow across the wind bridge
  for (const w of C.winds || []) {
    const fx = w.push > 0 ? -10.2 : 10.2, g = new THREE.Group(); g.position.set(fx, w.y0 + 3, (w.z0 + w.z1) / 2); g.rotation.y = w.push > 0 ? Math.PI / 2 : -Math.PI / 2;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.32, 8, 28), toon(0xffffff, stripeTex)); g.add(ring);
    const blades = new THREE.Group(); for (let k = 0; k < 4; k++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.9, 0.1), toon(COLORS[k])); bl.position.y = 1; const arm = new THREE.Group(); arm.rotation.z = k * Math.PI / 2; arm.add(bl); blades.add(arm); } g.add(blades);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 14, 8), toon(0xffffff)); post.position.set(fx, w.y0 + 3 - 7, (w.z0 + w.z1) / 2); courseGroup.add(post, g);
    const streaks = []; for (let k = 0; k < 8; k++) { const s = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.06, 0.06), new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.7})); s.position.set(0, w.y0 + 1.5 + (k % 4) * 0.8, w.z0 + 1 + k * 1.1); courseGroup.add(s); streaks.push(s); }
    dyn.fans.push({w, blades, streaks, spin: 0});
  }
  const ballGeo = new THREE.SphereGeometry(1, 22, 16);
  for (const b of C.balls) { const m = new THREE.Mesh(ballGeo, toon(b.col, swirlTex)); m.scale.setScalar(b.r); courseGroup.add(m); dyn.balls.push({b, m}); }
  for (const d of C.decor) {
    if (d.kind === 'goo') { const g = new THREE.PlaneGeometry(520, 520, 52, 52), m = new THREE.Mesh(g, toon(0xff7ad0, null, {emissive: 0x5a1048})); m.rotation.x = -Math.PI / 2; m.position.set(0, d.y, 110); courseGroup.add(m); dyn.goo = {m, base: Float32Array.from(g.attributes.position.array), frame: 0}; }
    if (d.kind === 'arch') arch(-9.6, 9.6, d.y, d.z, 'FINISH', 0xff5f8f);
  }
  if (C.type === 'race') { arch(-10.4, 10.4, 0, -8.6, 'START', 0x4fc3ff); }
  for (const cp of C.checkpoints.slice(1)) { if (C.type === 'race' || C.type === 'final') bunting(-9.6, 9.6, cp.y + 6.5, cp.z); }
  // side props
  const spots = [];
  if (C.type === 'survive') for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; spots.push([Math.cos(a) * 19, -2, Math.sin(a) * 19, -a]); }
  else { const z1 = C.type === 'race' ? C.finishZ + 12 : 72; for (let z = 6; z < z1; z += 8 + r() * 3) { const top = C.type === 'final' ? J.stairTop(z, 10, 2, 0.48, 25) : raceTopAt(C, z); spots.push([-15 - r() * 2, top - 3, z, Math.PI / 2], [15 + r() * 2, top - 3, z + 4, -Math.PI / 2]); } }
  // side props stand on little floating islands
  const isl = new THREE.InstancedMesh(new THREE.CylinderGeometry(2.2, 1.2, 1.4, 14), toon(0x7fe3c4, dotsTex), spots.length), m4 = new THREE.Matrix4();
  spots.forEach(([x, y, z], i) => isl.setMatrixAt(i, m4.makeTranslation(x, y - 0.7, z))); courseGroup.add(isl);
  sideProps(spots, r);
  if (C.crown) {
    const g = new THREE.Group(), gold = toon(0xffd23f, null, {emissive: 0x7a5200});
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 0.55, 10, 1, true), gold); base.material = gold; g.add(base);
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2, c = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 6), gold); c.position.set(Math.cos(a) * 0.72, 0.5, Math.sin(a) * 0.72); g.add(c); const gem = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), toon(COLORS[i])); gem.position.set(Math.cos(a) * 0.82, 0, Math.sin(a) * 0.82); g.add(gem); }
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.07, 6, 40), new THREE.MeshBasicMaterial({color: 0xfff3a0, transparent: true, opacity: 0.8})); halo.rotation.x = Math.PI / 2; halo.position.y = -0.4; g.add(halo);
    const ped = new THREE.Mesh(scaleUV(new THREE.CylinderGeometry(1.3, 1.6, 0.8, 24), 0, 9999, 3, 1), toon(0xffffff, stripeTex)); ped.position.set(C.crown.x, C.crown.y + 0.4, C.crown.z); courseGroup.add(ped);
    g.position.set(C.crown.x, C.crown.y + 2.1, C.crown.z); courseGroup.add(g); dyn.crown = g;
    arch(-9.6, 9.6, 12, 64.5, '왕관!', 0xffc93c);
  }
}
// ---- math gate: hinged trapdoors behind each doorway and equation signs on the lintel
function buildTrap(b) {
  const halves = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(b.x + side * b.hx, b.y + b.hy, b.z);
    const m = new THREE.Mesh(tiledBox(b.hx, b.hy * 2, b.hz * 2, 2), [toon(shade(b.col, 0.82), stripeTex), toon(shade(b.col, 0.82), stripeTex), toon(b.col, dotsTex), toon(shade(b.col, 0.7)), toon(shade(b.col, 0.82), stripeTex), toon(shade(b.col, 0.82), stripeTex)]);
    m.position.set(-side * b.hx / 2, -b.hy, 0); pivot.add(m); courseGroup.add(pivot); halves.push({pivot, side});
  }
  dyn.traps.push({b, halves, open: 0});
}
function signTexture() { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return {c, t}; }
function drawSign(s, text, hot) { const x = s.c.getContext('2d'); x.fillStyle = hot ? '#fff3a8' : '#ffffff'; x.fillRect(0, 0, 256, 128); x.strokeStyle = '#7a2f6b'; x.lineWidth = 10; x.strokeRect(5, 5, 246, 118); x.fillStyle = '#7a2f6b'; x.font = '900 50px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 128, 66); s.t.needsUpdate = true; }
function buildGateSigns(C) {
  const z = C.gate.z - 0.52, signs = [];
  J.GATE.lanes.forEach(c => { const s = signTexture(), m = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.25), new THREE.MeshBasicMaterial({map: s.t})); m.position.set(c, 3.9, z); m.rotation.y = Math.PI; courseGroup.add(m); signs.push(s); });
  const head = signTexture(), hm = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 1.5), new THREE.MeshBasicMaterial({map: head.t, transparent: true})); hm.position.set(0, 5.6, z); hm.rotation.y = Math.PI; courseGroup.add(hm);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(17.6, 0.22, 0.1), new THREE.MeshBasicMaterial({color: 0xff5f8f})); bar.position.set(0, 3.12, z - 0.02); courseGroup.add(bar);
  dyn.gate = {signs, head, bar, cycle: -1};
}
function gateBodies() { const out = []; if (st.me && st.myAlive) out.push(st.me); for (const b of st.bots) if (b.body) out.push(b.body); for (const rm of st.remotes.values()) if (rm.cur) out.push(rm.cur); return out; }
function updateGate(t, dt) {
  const g = dyn.gate; if (!g || !st.C) return; const q = J.gateQuiz(st.C, t);
  if (q.cycle !== g.cycle) {
    g.cycle = q.cycle; q.answers.forEach((v, i) => drawSign(g.signs[i], q.a + '×' + q.b + '=' + v, false));
    const x = g.head.c.getContext('2d'); x.clearRect(0, 0, 256, 128); x.font = '900 40px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 8; x.strokeStyle = '#7a2f6b'; x.strokeText('맞는 문으로!', 128, 64); x.fillStyle = '#fff'; x.fillText('맞는 문으로!', 128, 64); g.head.t.needsUpdate = true;
    if (t > 0 && st.me && Math.abs(st.me.z - st.C.gate.z) < 25) SFX.beep(false);
  }
  g.bar.scale.x = Math.max(0.02, q.left / J.GATE.period); g.bar.material.color.setHex(q.left < 2 ? 0xff3b5c : 0xff8fb8);
  const bodies = gateBodies();
  for (const tr of dyn.traps) {
    const b = tr.b, wrong = q.correct !== b.trap;
    const on = wrong && bodies.some(o => Math.abs(o.x - b.x) < b.hx && Math.abs(o.z - b.z) < b.hz && o.y < 0.6 && o.y > -4);
    if (on) tr.holdT = 1.2; tr.holdT = Math.max(0, (tr.holdT || 0) - dt);
    const want = tr.holdT > 0 ? 1 : 0; tr.open += (want - tr.open) * Math.min(1, dt * (want ? 16 : 4));
    for (const h of tr.halves) h.pivot.rotation.z = -h.side * tr.open * 1.45;
  }
}
let gooClock = 0; const _white = new THREE.Color(0xffffff);
const chevronTex = tex((x, s) => { x.fillStyle = '#fff'; x.fillRect(0, 0, s, s); x.fillStyle = 'rgba(122,47,107,0.35)'; for (const oy of [0, s / 2]) { x.beginPath(); x.moveTo(s * 0.15, oy + s * 0.42); x.lineTo(s * 0.5, oy + s * 0.12); x.lineTo(s * 0.85, oy + s * 0.42); x.lineTo(s * 0.85, oy + s * 0.27); x.lineTo(s * 0.5, oy - s * 0.03); x.lineTo(s * 0.15, oy + s * 0.27); x.fill(); } });
function updateCourse(t, dt) {
  for (const {b, m} of dyn.sliders) { const o = J.moveOff(b, t); m.position.set(b.x + o.x, b.y, b.z + o.z); }
  for (const {s, g} of dyn.spinners) g.rotation.y = -J.spinAngle(s, t);
  for (const {b, m} of dyn.balls) { const q = st.C && J.ballPos(st.C, b, t); if (!q) { m.visible = false; continue; } m.visible = true; m.position.set(q.x, q.y, q.z); m.rotation.x = -q.roll; }
  if (dyn.crown) { dyn.crown.rotation.y = t * 1.4; dyn.crown.position.y = st.C.crown.y + 2.1 + Math.sin(t * 2.5) * 0.18; }
  updateGate(t, dt || 0);
  for (const k of dyn.blinks) {
    const B = k.b.blink, ph = J.blinkPhase(k.b, t), on = ph < B.on, warn = on && ph > B.on - 1.3;
    k.m.visible = on || ph > B.period - 0.25; // pop back in with a quick grow
    const grow = on ? 1 : Math.max(0.05, 1 - (B.period - ph) / 0.25);
    k.m.scale.set(grow, 1, grow);
    k.m.position.set(k.b.x + (warn ? Math.sin(t * 60) * 0.07 : 0), k.b.y + (warn ? Math.sin(t * 47) * 0.04 : 0), k.b.z);
    k.mat.color.copy(k.base); if (warn && Math.sin(t * 22) > 0) k.mat.color.lerp(_white, 0.65);
  }
  for (const c of dyn.convs) c.tex.offset.y += c.v / 3 * (dt || 0);
  for (const {d, piv} of dyn.pends) piv.rotation.z = J.pendPos(d, t).a;
  for (const f of dyn.fans) {
    const on = J.windOn(f.w, t); f.spin += (dt || 0) * (on ? 18 : 2); f.blades.rotation.z = f.spin;
    f.streaks.forEach((s, i) => { s.visible = on; if (on) { const u = ((t * 1.4 + i * 0.37) % 1); s.position.x = (f.w.push > 0 ? -9 + u * 18 : 9 - u * 18); s.material.opacity = Math.sin(u * Math.PI) * 0.8; } });
  }
  gooClock += dt || 0;
  const goo = dyn.goo; if (goo && (goo.frame++ & 1) === 0) { const pa = goo.m.geometry.attributes.position, a = pa.array, base = goo.base; for (let i = 0; i < a.length; i += 3) a[i + 2] = Math.sin(base[i] * 0.07 + gooClock * 1.3) * 0.45 + Math.cos(base[i + 1] * 0.05 + gooClock) * 0.4; pa.needsUpdate = true; goo.m.geometry.computeVertexNormals(); }
  const bl = dyn.balloons; if (bl) { const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(0.7, 0.85, 0.7); bl.list.forEach(([x, y, z, , ph], i) => { v.set(x, y + Math.sin(gooClock * 1.4 + ph) * 0.25, z); m4.compose(v, q, s); bl.m.setMatrixAt(i, m4); }); bl.m.instanceMatrix.needsUpdate = true; }
}

// ------------------------------------------------------------------ particles: dust puffs and confetti
const puffTex = (() => { const t = tex((x, s) => { const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, s, s); }, 64); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })();
const puffs = []; for (let i = 0; i < 28; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({map: puffTex, transparent: true, depthWrite: false, opacity: 0})); s.visible = false; scene.add(s); puffs.push({s, life: 0, vx: 0, vy: 0, vz: 0}); }
function puff(x, y, z, n) { for (let k = 0; k < n; k++) { const p = puffs.find(q => q.life <= 0); if (!p) return; const a = Math.random() * Math.PI * 2; p.life = 0.5; p.vx = Math.cos(a) * 1.8; p.vz = Math.sin(a) * 1.8; p.vy = 0.6 + Math.random() * 0.6; p.s.position.set(x + Math.cos(a) * 0.3, y + 0.15, z + Math.sin(a) * 0.3); p.s.visible = true; } }
const confN = 180, conf = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.16, 0.26), new THREE.MeshBasicMaterial({color: 0xffffff, side: THREE.DoubleSide}), confN), confP = [];
for (let i = 0; i < confN; i++) { conf.setColorAt(i, new THREE.Color(COLORS[i % COLORS.length])); confP.push({life: 0, x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, r: 0}); conf.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, -999, 0)); }
conf.frustumCulled = false; scene.add(conf);
function confetti(x, y, z) { for (const c of confP) { const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 6; Object.assign(c, {life: 2.6 + Math.random(), x, y: y + 1, z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 6 + Math.random() * 7, r: Math.random() * 6}); } }
function updateParticles(dt) {
  for (const p of puffs) { if (p.life <= 0) continue; p.life -= dt; p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; p.s.position.z += p.vz * dt; const k = Math.max(0, p.life / 0.5); p.s.material.opacity = k * 0.7; p.s.scale.setScalar(0.4 + (1 - k) * 0.9); if (p.life <= 0) p.s.visible = false; }
  let any = false; const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  confP.forEach((c, i) => { if (c.life <= 0) return; any = true; c.life -= dt; c.vy -= 9 * dt; c.vx *= 0.985; c.vz *= 0.985; c.vy = Math.max(c.vy, -2.5); c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.r += dt * 8; v.set(c.x, c.life > 0 ? c.y : -999, c.z); q.setFromEuler(e.set(c.r, c.r * 0.7, 0)); m4.compose(v, q, one); conf.setMatrixAt(i, m4); });
  if (any) conf.instanceMatrix.needsUpdate = true;
}
function groundBelow(x, z, y) {
  let best = -50; const C = st.C; if (!C) return best; const t = roundT();
  for (const b of C.boxes) { if (!J.boxSolid(C, b, t)) continue; const o = J.moveOff(b, t), top = b.y + b.hy; if (top <= y + 0.15 && top > best && Math.abs(x - b.x - o.x) <= b.hx && Math.abs(z - b.z - o.z) <= b.hz) best = top; }
  for (const c of C.cyls) if (c.y1 <= y + 0.15 && c.y1 > best && Math.hypot(x - c.x, z - c.z) <= c.r) best = c.y1;
  return best;
}

// ------------------------------------------------------------------ jelly characters
const shadowGeo = new THREE.CircleGeometry(0.5, 16), shadowMat = new THREE.MeshBasicMaterial({color: 0x3a1a40, transparent: true, opacity: 0.28, depthWrite: false});
// Flat painted face (no protruding eyeballs): oval eyes with a highlight and blush, sitting on the body surface.
const bodyGeo = new THREE.CapsuleGeometry(0.46, 0.33, 6, 16), eyeGeo = new THREE.CircleGeometry(0.075, 16), glintGeo = new THREE.CircleGeometry(0.026, 10), cheekGeo = new THREE.CircleGeometry(0.07, 14), footGeo = new THREE.SphereGeometry(0.17, 10, 8), armGeo = new THREE.CylinderGeometry(0.065, 0.075, 1, 8).translate(0, 0.5, 0), handGeo = new THREE.SphereGeometry(0.13, 12, 10), antGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.32, 6), bobGeo = new THREE.SphereGeometry(0.11, 10, 8);
const whiteMat = new THREE.MeshBasicMaterial({color: 0xffffff}), darkMat = new THREE.MeshBasicMaterial({color: 0x2a1530}), cheekMat = new THREE.MeshBasicMaterial({color: 0xff7aa8, transparent: true, opacity: 0.55, depthWrite: false});
function nameSprite(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.font = '900 30px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 7; x.strokeStyle = '#3a1a40'; x.strokeText(text, 128, 32); x.fillStyle = '#' + color.toString(16).padStart(6, '0'); x.fillText(text, 128, 32);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({map: new THREE.CanvasTexture(c), depthTest: false, transparent: true})); s.scale.set(2.4, 0.6, 1); s.renderOrder = 5; return s;
}
function onSurface(mesh, x, y, r, off) { const z = Math.sqrt(Math.max(0, r * r - x * x)) + off; mesh.position.set(x, y, z); mesh.rotation.y = Math.asin(Math.max(-1, Math.min(1, x / r))); return mesh; }
function makeJelly(color, nick, showName) {
  const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
  const mat = new THREE.MeshToonMaterial({color, gradientMap: toonGrad}), light = new THREE.MeshToonMaterial({color: tint(color, 0.35), gradientMap: toonGrad});
  const body = new THREE.Mesh(bodyGeo, mat); body.position.y = 0.63; inner.add(body);
  const face = new THREE.Group(); inner.add(face);
  for (const sx of [-1, 1]) {
    const e = onSurface(new THREE.Mesh(eyeGeo, darkMat), sx * 0.15, 0.82, 0.46, 0.004); e.scale.set(0.8, 1.15, 1); face.add(e);
    const gl = onSurface(new THREE.Mesh(glintGeo, whiteMat), sx * 0.15 + 0.022, 0.85, 0.46, 0.008); face.add(gl);
    const ck = onSurface(new THREE.Mesh(cheekGeo, cheekMat), sx * 0.27, 0.69, 0.46, 0.004); ck.scale.set(1, 0.6, 1); face.add(ck);
  }
  const ant = new THREE.Mesh(antGeo, mat); ant.position.set(0, 1.37, -0.05); ant.rotation.x = -0.25; inner.add(ant);
  const bob = new THREE.Mesh(bobGeo, light); bob.position.set(0, 1.53, -0.1); inner.add(bob);
  const feet = [-1, 1].map(sx => { const f = new THREE.Mesh(footGeo, mat); f.scale.set(1, 0.6, 1.3); f.position.set(sx * 0.2, 0.07, 0.04); inner.add(f); return f; });
  // stubby arms: a pivot at the shoulder, a soft round hand at the end
  // stretchy arms: shoulder pivot, a soft tube and a round hand at the end. The tube stretches so a
  // grabbing jelly visibly reaches out and holds the other jelly's body with both hands.
  const arms = [-1, 1].map(sx => {
    const pivot = new THREE.Group(); pivot.position.set(sx * 0.4, 0.72, 0);
    const rest = new THREE.Vector3(sx * 0.6, -0.8, 0.08).normalize();
    const tube = new THREE.Mesh(armGeo, mat); tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), rest); pivot.add(tube);
    const hand = new THREE.Mesh(handGeo, light); hand.scale.set(0.9, 1, 1.1); pivot.add(hand); inner.add(pivot);
    return {pivot, tube, hand, rest, len: 0.22, sx};
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat); shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
  let label = null; if (showName) { label = nameSprite(nick, color); label.position.y = 2.05; g.add(label); }
  scene.add(g);
  // squish springs: vertical stretch (s) and inertia lean (lx, lz)
  return {g, inner, feet, arms, bob, shadow, label, phase: 0, lastAir: false, s: 1, sv: 0, lx: 0, lxv: 0, lz: 0, lzv: 0, pvx: 0, pvz: 0, px: null, pz: 0, py: 0, pvy: 0};
}
function removeJelly(v) { if (!v) return; scene.remove(v.g); scene.remove(v.shadow); v.g.traverse(o => { if (o.material && ![whiteMat, darkMat, cheekMat].includes(o.material)) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } if (o.geometry && ![bodyGeo, eyeGeo, glintGeo, cheekGeo, footGeo, handGeo, armGeo, antGeo, bobGeo].includes(o.geometry)) o.geometry.dispose(); }); }
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
// grabbing: false | true (reaching, nothing in range) | Vector3 world position of the held jelly. held: someone holds this jelly.
function poseJelly(v, x, y, z, yaw, anim, speed, dt, visible, grabbing, held) {
  v.g.visible = v.shadow.visible = visible; if (!visible) { v.px = null; return; }
  v.g.position.set(x, y, z); v.g.rotation.y = yaw;
  // velocity from rendered motion drives the jelly springs (works for local, bots and remote players)
  const idt = 1 / Math.max(dt, 1e-3);
  if (v.px == null) { v.px = x; v.pz = z; v.py = y; }
  const vx = (x - v.px) * idt, vz = (z - v.pz) * idt, vy = (y - v.py) * idt; v.px = x; v.pz = z; v.py = y;
  const ax = (vx - v.pvx) * idt, az = (vz - v.pvz) * idt, ay = (vy - v.pvy) * idt; v.pvx = vx; v.pvz = vz; v.pvy = vy;
  const air = anim === 'j' || anim === 'd' || anim === 's' || anim === 'h';
  if (v.lastAir && !air) v.sv -= 5.5; // landing splat
  if (!v.lastAir && air && anim === 'j') v.sv += 4; // jump stretch
  v.lastAir = air;
  // local-space acceleration -> lean opposite to it (inertia jiggle)
  const c = Math.cos(yaw), s = Math.sin(yaw), fwdA = Math.max(-60, Math.min(60, ax * s + az * c)), sideA = Math.max(-60, Math.min(60, ax * c - az * s));
  const k = 210, damp = 9, step = Math.min(dt, 1 / 30);
  v.sv += ((1 - v.s) * k - v.sv * damp + (anim === 'r' ? Math.sin(v.phase * 2) * 6 : 0) - Math.max(-40, Math.min(40, ay)) * 0.02) * step; v.s += v.sv * step; v.s = Math.max(0.62, Math.min(1.4, v.s));
  v.lxv += ((-fwdA * 0.006 - v.lx) * 120 - v.lxv * 8) * step; v.lx += v.lxv * step;
  v.lzv += ((sideA * 0.006 - v.lz) * 120 - v.lzv * 8) * step; v.lz += v.lzv * step;
  v.phase += dt * (anim === 'r' ? 13 * Math.min(1.3, 0.4 + speed / 8) : 3);
  const run = anim === 'r', wide = 1 / Math.sqrt(v.s), ph = v.phase, stride = Math.min(1, speed / 8);
  // run cycle: two bounces per stride, side-to-side sway, forward lean with speed, feet lift on the forward swing
  v.inner.position.y = run ? Math.abs(Math.sin(ph)) * 0.09 * stride : 0;
  v.inner.scale.set(wide, v.s, wide);
  const lean = anim === 'd' ? 1.25 : run ? 0.08 + 0.14 * stride : 0;
  v.inner.rotation.x = lean + Math.max(-0.45, Math.min(0.45, v.lx));
  v.inner.rotation.z = (anim === 's' ? Math.sin(ph * 3) * 0.5 : 0) + (run ? Math.sin(ph) * 0.09 * stride : 0) + (held ? Math.sin(ph * 4) * 0.12 : 0) + Math.max(-0.4, Math.min(0.4, v.lz));
  v.inner.rotation.y = run ? Math.sin(ph) * 0.07 * stride : 0;
  v.feet.forEach((f, i) => {
    const s = i ? -1 : 1, sw = Math.sin(ph) * s, lift = Math.max(0, Math.cos(ph) * s);
    f.position.z = 0.04 + (run ? sw * 0.24 * stride : 0); f.position.y = 0.07 + (run ? lift * 0.14 * stride : 0);
    f.rotation.x = run ? -sw * 0.5 : 0;
    if (air && anim !== 'h') { f.position.y = 0.04 + i * 0.05; f.position.z = 0.04 + (i ? -0.08 : 0.1); }
  });
  v.bob.position.x = Math.sin(ph * 0.5) * 0.05 - v.lz * 0.3; v.bob.position.z = -0.1 + v.lx * 0.3 - (run ? 0.06 * stride : 0);
  // arms
  const ak = Math.min(1, dt * 14);
  let tgtLocal = null;
  if (grabbing && grabbing.isVector3) { v.g.updateMatrixWorld(true); tgtLocal = v.inner.worldToLocal(_w.copy(grabbing).setY(grabbing.y + 0.62)); }
  v.arms.forEach((a, i) => {
    const side = a.sx; let len = run ? 0.34 : 0.24;
    if (tgtLocal) {
      // reach both hands to the sides of the held jelly's body
      _v.copy(tgtLocal).add(_w.set(side * 0.3, 0, 0)).sub(a.pivot.position); len = Math.max(0.22, Math.min(1.35, _v.length() - 0.12));
      _q.setFromUnitVectors(a.rest, _v.normalize());
    } else {
      let rx = run ? Math.sin(ph + (i ? Math.PI : 0)) * 0.95 * stride : Math.sin(ph * 0.7 + i) * 0.08, rz = side * 0.2;
      if (air) { rx = -0.3; rz = side * 2.1; }
      if (anim === 'd') { rx = -2.7; rz = side * 0.35; }
      if (anim === 'h') { rx = -3.0; rz = side * 0.25; len = 0.4; }
      else if (grabbing) { rx = -1.5; rz = -side * 0.35; len = 0.5; }
      if (held && !grabbing && anim !== 'h') { rx = -1.2 + Math.sin(ph * 5 + i * 2) * 0.9; rz = side * (1 + Math.cos(ph * 5 + i) * 0.5); }
      _q.setFromEuler(_e.set(rx, 0, rz));
    }
    a.pivot.quaternion.slerp(_q, ak);
    a.len += (len - a.len) * ak;
    a.hand.position.copy(a.rest).multiplyScalar(a.len); a.tube.scale.set(1, a.len, 1);
  });  const gy = groundBelow(x, z, y + 0.1), h = y - gy; v.shadow.visible = gy > -40 && h < 12;
  v.shadow.position.set(x, gy + 0.03, z); v.shadow.scale.setScalar(Math.max(0.35, 1 - h * 0.08));
}
// ------------------------------------------------------------------ sound (synth only)
let ac = null, master = null;
function audio() { if (ac) return ac; try { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination); } catch (_) { ac = null; } return ac; }
function tone(f, f2, dur, type, vol, delay, dest) { const c = audio(); if (!c) return; const t = c.currentTime + (delay || 0), o = c.createOscillator(), g = c.createGain(); o.type = type || 'sine'; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(dest || master); o.start(t); o.stop(t + dur + 0.03); }
// wobbly pitch (vibrato) = the jelly "boing"
function wob(f, f2, dur, vol, rate, depth, type, delay) {
  const c = audio(); if (!c) return; const t = c.currentTime + (delay || 0), o = c.createOscillator(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  l.frequency.value = rate; lg.gain.setValueAtTime(f * depth, t); lg.gain.exponentialRampToValueAtTime(Math.max(1, f * depth * 0.2), t + dur); l.connect(lg); lg.connect(o.frequency);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); l.start(t); o.stop(t + dur + 0.03); l.stop(t + dur + 0.03);
}
let noiseBuf = null;
function noise(dur, f, f2, q, vol, delay, dest, hp) {
  const c = audio(); if (!c) return; if (!noiseBuf) { noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const t = c.currentTime + (delay || 0), s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noiseBuf; fl.type = hp ? 'highpass' : 'bandpass'; fl.Q.value = q || 2; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl); fl.connect(g); g.connect(dest || master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
}
const SFX = {
  jump() { wob(250, 640, 0.2, 0.16, 24, 0.07); noise(0.07, 1800, 700, 3, 0.05); },
  land() { noise(0.13, 900, 220, 2.5, 0.16); wob(150, 80, 0.15, 0.14, 30, 0.12); },
  dive() { wob(560, 190, 0.26, 0.12, 16, 0.08, 'triangle'); noise(0.16, 2600, 600, 2, 0.07); },
  grab() { noise(0.15, 500, 1700, 4, 0.16); wob(230, 300, 0.12, 0.09, 26, 0.1); },
  bonk() { wob(430, 120, 0.38, 0.14, 13, 0.14); wob(860, 240, 0.22, 0.05, 13, 0.1, 'triangle'); noise(0.1, 1200, 300, 2, 0.1); },
  boing() { wob(170, 880, 0.5, 0.17, 9, 0.14); noise(0.12, 600, 2000, 3, 0.06); },
  respawn() { wob(300, 900, 0.32, 0.12, 12, 0.05, 'triangle'); noise(0.2, 400, 1800, 3, 0.06, 0.05); },
  tick() { tone(1320, 0, 0.05, 'triangle', 0.08); },
  beep(hi) { wob(hi ? 988 : 523, hi ? 1046 : 523, hi ? 0.45 : 0.2, 0.13, 8, 0.02, 'triangle'); },
  qualify() { [523, 659, 784, 1047].forEach((f, i) => { tone(f, 0, 0.3, 'sine', 0.16, i * 0.08); tone(f * 4, 0, 0.08, 'sine', 0.04, i * 0.08); }); },
  elim() { wob(440, 110, 0.9, 0.12, 6, 0.1, 'triangle'); },
  win() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => { tone(f, 0, 0.36, 'sine', 0.16, i * 0.11); tone(f * 4, 0, 0.1, 'sine', 0.04, i * 0.11); }); },
};
// Background music: synthesised (no audio files). Each round has its own song: a bouncy major tune for the
// race, a tense minor loop for the spinning floor and a faster key-up version for the final. Drums, plucky
// bass, soft chord pad, marimba lead and a bell counter-line, with a small generated reverb.
const CH = {C: [0, 4, 7], Dm: [2, 5, 9], Em: [4, 7, 11], F: [5, 9, 0], G: [7, 11, 2], Am: [9, 0, 4], E: [4, 8, 11]};
const SONG_MAJOR = {
  bars: ['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G', 'F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C'],
  mel: [
    72, 0, 76, 79, 81, 79, 76, 0, 76, 0, 72, 74, 76, 0, 0, 72, 77, 0, 81, 77, 76, 74, 72, 0, 74, 0, 71, 74, 79, 0, 0, 0,
    72, 0, 76, 79, 81, 79, 76, 0, 76, 0, 72, 74, 76, 0, 0, 72, 77, 0, 81, 77, 76, 74, 72, 0, 74, 76, 74, 71, 72, 0, 0, 0,
    81, 0, 79, 77, 79, 0, 77, 76, 74, 0, 76, 77, 79, 0, 74, 0, 76, 0, 79, 83, 81, 79, 76, 0, 72, 0, 76, 81, 79, 0, 0, 0,
    77, 79, 81, 0, 81, 0, 79, 77, 79, 0, 77, 76, 74, 0, 71, 0, 72, 0, 76, 79, 84, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};
const SONG_MINOR = {
  bars: ['Am', 'Am', 'F', 'G', 'Am', 'Am', 'F', 'E'],
  mel: [69, 0, 72, 0, 76, 0, 74, 72, 74, 0, 72, 69, 0, 0, 67, 69, 72, 0, 0, 74, 76, 0, 74, 72, 71, 0, 74, 0, 79, 0, 77, 74,
    76, 0, 0, 76, 74, 72, 74, 0, 72, 0, 69, 72, 76, 0, 81, 0, 79, 0, 77, 76, 77, 0, 76, 74, 71, 0, 68, 71, 76, 0, 0, 0],
};
const TRACKS = {race: {song: SONG_MAJOR, bpm: 124, tr: 0, hat16: false}, survive: {song: SONG_MINOR, bpm: 132, tr: 0, hat16: true}, final: {song: SONG_MAJOR, bpm: 140, tr: 2, hat16: true}};
const MUSIC = {on: (() => { try { return localStorage.getItem('jr_music') !== '0'; } catch (_) { return true; } })(), bus: null, rev: null, timer: 0, next: 0, step: 0, track: TRACKS.race, want: TRACKS.race};
const mf = m => 440 * Math.pow(2, (m - 69) / 12);
function musicBus() {
  if (MUSIC.bus) return; const c = ac;
  MUSIC.bus = c.createGain(); MUSIC.bus.gain.value = 0.12;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000; MUSIC.bus.connect(lp); lp.connect(master);
  // small room reverb from a decaying noise impulse
  const len = Math.floor(c.sampleRate * 1.4), ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
  const conv = c.createConvolver(); conv.buffer = ir; MUSIC.rev = c.createGain(); MUSIC.rev.gain.value = 0.28; MUSIC.rev.connect(conv); conv.connect(MUSIC.bus);
}
function mOsc(type, f, t, dur, vol, att, wet, filt) {
  const c = ac, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + (att || 0.008)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let out = o; if (filt) { const f2 = c.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.setValueAtTime(filt, t); f2.frequency.exponentialRampToValueAtTime(Math.max(200, filt * 0.35), t + dur); o.connect(f2); out = f2; }
  out.connect(g); g.connect(MUSIC.bus); if (wet) { const s = c.createGain(); s.gain.value = wet; g.connect(s); s.connect(MUSIC.rev); }
  o.start(t); o.stop(t + dur + 0.05); return o;
}
const DR = {
  kick(t) { const o = mOsc('sine', 150, t, 0.2, 0.9); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); },
  snare(t, v) { noise(0.15, 1900, 1200, 0.9, 0.32 * (v || 1), t - ac.currentTime, MUSIC.bus); mOsc('triangle', 230, t, 0.08, 0.18); },
  hat(t, v) { noise(0.035, 8000, 0, 1, v, t - ac.currentTime, MUSIC.bus, true); },
};
function musicStep(s, t) {
  const tk = MUSIC.track, song = tk.song, nBars = song.bars.length, bar = (s >> 4) % nBars, i = s & 15, tr = tk.tr, beat = 60 / tk.bpm;
  const chord = CH[song.bars[bar]], rootPc = chord[0], bass = 36 + rootPc - (rootPc >= 7 ? 12 : 0) + tr, lastBar = bar === nBars - 1;
  // drums
  if (i === 0 || i === 8 || (tk.hat16 && (i === 4 || i === 12)) || i === 10 && !lastBar) DR.kick(t);
  if (i === 4 || i === 12) DR.snare(t);
  if (lastBar && i >= 12) DR.snare(t, 0.5 + (i - 12) * 0.15);
  if (i % 2 === 0 && i % 4 !== 0) DR.hat(t, 0.1); else if (tk.hat16 || i % 4 === 0) DR.hat(t, 0.045);
  // plucky bass: root on the beat, octave and fifth bounce on the off-beats
  const bp = [0, 0, 12, 0, 7, 0, 12, 0, 0, 0, 12, 0, 7, 0, 10, 12][i];
  if (i % 2 === 0) { mOsc('square', mf(bass + (bp === 10 ? 7 : bp)), t, beat * 0.45, 0.16, 0.005, 0, 900); mOsc('triangle', mf(bass), t, beat * 0.45, 0.22); }
  // pad: soft chord at the start of each bar
  if (i === 0) for (const pc of chord) for (const det of [-5, 5]) { const o = mOsc('triangle', mf(60 + pc + tr), t, beat * 4, 0.032, 0.12, 0.6, 2200); o.detune.value = det; }
  // marimba lead (eighth-note grid)
  if (i % 2 === 0) { const m = song.mel[(bar * 8 + i / 2) % song.mel.length]; if (m) { mOsc('sine', mf(m + tr), t, 0.34, 0.3, 0.004, 0.35); mOsc('sine', mf(m + tr + 24), t, 0.07, 0.07, 0.002, 0.2); } }
  // bell counter-line in the second half of the song
  if (bar >= nBars / 2 && (i === 6 || i === 14)) mOsc('sine', mf(84 + chord[(i >> 3) + 1] + tr), t, 0.6, 0.05, 0.004, 0.8);
}
function musicTick() {
  if (!ac) return;
  while (MUSIC.next < ac.currentTime + 0.3) {
    if (MUSIC.step % 16 === 0 && MUSIC.want !== MUSIC.track) { MUSIC.track = MUSIC.want; MUSIC.step = 0; }
    musicStep(MUSIC.step, MUSIC.next); MUSIC.next += 60 / MUSIC.track.bpm / 4; MUSIC.step = (MUSIC.step + 1) % (MUSIC.track.song.bars.length * 16);
  }
}
function musicStart(type) {
  if (type) MUSIC.want = TRACKS[type] || TRACKS.race;
  const c = audio(); if (!c || !MUSIC.on || MUSIC.timer || c.state !== 'running') return;
  musicBus(); MUSIC.track = MUSIC.want; MUSIC.step = 0; MUSIC.next = c.currentTime + 0.1; MUSIC.timer = setInterval(musicTick, 60);
}
function musicStop() { clearInterval(MUSIC.timer); MUSIC.timer = 0; }function setMusic(on) { MUSIC.on = on; try { localStorage.setItem('jr_music', on ? '1' : '0'); } catch (_) {} $('bMusic').classList.toggle('off', !on); if (on && st.round && !st.winner) musicStart(); else musicStop(); }addEventListener('pointerdown', () => { const c = audio(); if (c && c.state === 'suspended') c.resume().then(() => { if (st.round && !st.winner) musicStart(); }); }, {passive: true});
addEventListener('keydown', () => { const c = audio(); if (c && c.state === 'suspended') c.resume().then(() => { if (st.round && !st.winner) musicStart(); }); }, {passive: true});
bMusic.addEventListener('click', e => { e.stopPropagation(); setMusic(!MUSIC.on); });
bMusic.classList.toggle('off', !MUSIC.on);

// ------------------------------------------------------------------ state
const st = {
  mode: '', mySid: 'me', matchId: '', clockOff: 0, players: new Map(), round: null, C: null, roundIdx: -1, t0: 0,
  me: null, myAlive: true, myGrab: '', grabHeld: false, grabT: 0, grabCd: 0, done: false, sentFinish: false, spectate: '', lastSend: 0, winner: null, engine: null, bots: [], remotes: new Map(), views: new Map(),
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
  if (e.code === 'KeyF') grabKey = true;
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'KeyF') grabKey = false; });
let grabKey = false, grabMouse = false, grabTouch = false;
renderer.domElement.addEventListener('mousedown', e => { if (e.button === 2) grabMouse = true; });
addEventListener('mouseup', e => { if (e.button === 2) grabMouse = false; });
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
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
let jumpTouch = false;
$('bJump').addEventListener('pointerdown', e => { jumpQ = true; jumpTouch = true; e.preventDefault(); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('bJump').addEventListener(ev, () => { jumpTouch = false; });
$('bGrab').addEventListener('pointerdown', e => { grabTouch = true; e.preventDefault(); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('bGrab').addEventListener(ev, () => { grabTouch = false; });
$('bDive').addEventListener('pointerdown', e => { diveQ = true; e.preventDefault(); });
function readInput() {
  let f = 0, r = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) r += 1; if (keys.has('KeyA') || keys.has('ArrowLeft')) r -= 1;
  if (stickId != null) { f = -stick.y; r = stick.x; }
  const fx = Math.sin(camYaw), fz = Math.cos(camYaw), rx = -Math.cos(camYaw), rz = Math.sin(camYaw);
  const inp = {mx: fx * f + rx * r, mz: fz * f + rz * r, jump: jumpQ, dive: diveQ, jumpHeld: keys.has('Space') || jumpTouch, grab: grabKey || grabMouse || grabTouch}; jumpQ = diveQ = false; return inp;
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
  $('roundChip').textContent = `라운드 ${r.idx + 1}/${r.total} · ${r.name}${st.C && st.C.mapName && st.rouletteDone ? ' · ' + st.C.mapName : ''}`; $('goal').textContent = r.goal;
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
  renderRoster(); updateHud(); musicStart(r.type);
  st.rouletteDone = !(r.type === 'race' && (r.startAt - serverNow()) > J.COUNTDOWN + 600); st.flying = false; st.camSnap = true;
  if (st.rouletteDone) banner(`${esc(st.C.mapName || r.name)}<small>${esc(r.goal)}</small>`, 2400);
  if (!st.myAlive) $('spec').style.display = 'block';
}
let lastCount = 99;
function handle(m) {
  if (!m || typeof m !== 'object') return;
  switch (m.kind) {
    case 'snap': setPlayers(m.players || []); if (m.round) setupRound(m.round); if (m.result) showWin(m.result.winnerSid, m.result.winnerNick); break;
    case 'round': setupRound(m.round); break;
    case 'pos': for (const [sid, x, y, z, yaw, a, g] of m.l || []) { if (sid === st.mySid) continue; let rm = st.remotes.get(sid); if (!rm) st.remotes.set(sid, rm = {samples: []}); rm.g = g || ''; rm.samples.push({at: nowMs(), x, y, z, yaw, a}); if (rm.samples.length > 6) rm.samples.shift(); } break;
    case 'qualified': if (st.round && !st.round.qualified.includes(m.sid)) st.round.qualified.push(m.sid); if (m.sid === st.mySid) { SFX.qualify(); if (st.me) confetti(st.me.x, st.me.y, st.me.z); banner(`통과!<small>${m.place}등으로 결승선 도착</small>`, 2600); st.done = true; } renderRoster(); break;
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
  musicStop(); if (me) SFX.win(); else SFX.qualify();
  const wb = sid && bodyOf(sid); if (wb) confetti(wb.x, wb.y, wb.z); else if (st.C && st.C.crown) confetti(st.C.crown.x, st.C.crown.y + 2, st.C.crown.z);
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
    botGrab(b, t, dt); applyGrab(b.sid, b.body, inp);
    bumpBodies(b.body, b.sid);
    const res = J.stepBody(b.body, inp, st.C, t, dt, {low: 0.8, mid: 0.9, high: 0.97}[level]);
    if (res === 'fall') {
      if (st.C.killOnFall) { st.engine.input(b.sid, {kind: 'state', x: b.body.x, y: -20, z: b.body.z, yaw: 0}, nowMs()); st.engine.input(b.sid, {kind: 'fell'}, nowMs()); continue; }
      const cp = J.checkpointFor(st.C, b.body.best); const best = b.body.best; b.body = J.makeBody((botRnd() - 0.5) * 8, cp.y + 0.1, cp.z, 0); b.body.best = best;
    }
    b.body.ev = '';
    st.engine.input(b.sid, {kind: 'state', x: b.body.x, y: b.body.y, z: b.body.z, yaw: b.body.yaw, g: b.grab || ''}, nowMs());
    if (r.type === 'race' && b.body.z >= st.C.finishZ) st.engine.input(b.sid, {kind: 'finish'}, nowMs());
    if (r.type === 'final' && b.body.y > 11 && Math.hypot(b.body.x - st.C.crown.x, b.body.z - st.C.crown.z) < 1.7) st.engine.input(b.sid, {kind: 'crown'}, nowMs());
  }
}
function bumpBodies(body, sid) {
  const others = st.mode === 'practice' ? [st.me && st.myAlive && sid !== st.mySid ? st.me : null].concat(st.bots.filter(b => b.sid !== sid && b.body && st.players.get(b.sid)?.alive).map(b => b.body)) : [...st.remotes.entries()].filter(([s]) => st.players.get(s)?.alive).map(([, r]) => r.cur);
  for (const o of others) { if (!o || o === body) continue; const dx = body.x - o.x, dz = body.z - o.z, d = Math.hypot(dx, dz); if (d > 0.001 && d < 0.92 && Math.abs(body.y - o.y) < 1.1) { const k = (0.92 - d) / d * 0.5; body.x += dx * k; body.z += dz * k; } }
}

// ------------------------------------------------------------------ grabbing
// Hold F / right mouse / 잡기 to grab the jelly in front of you. Both jellies slow down and brace
// (much less knockback), the held one is pulled toward the grabber. A grab lasts at most 3 s.
const GRAB_RANGE = 1.45, GRAB_KEEP = 2.0, GRAB_MAX = 3, GRAB_CD = 1.2;
function bodyOf(sid) { if (sid === st.mySid) return st.myAlive ? st.me : null; const b = st.bots.find(q => q.sid === sid); if (b) return b.body; const rm = st.remotes.get(sid); return rm && rm.cur || null; }
function grabOf(sid) { if (sid === st.mySid) return st.myGrab || ''; const b = st.bots.find(q => q.sid === sid); if (b) return b.grab || ''; return st.remotes.get(sid)?.g || ''; }
function activeSids() { const r = st.round; return r ? r.participants.filter(s => st.players.get(s)?.alive) : []; }
function pickTarget(sid, body) {
  let best = '', bd = GRAB_RANGE; const fx = Math.sin(body.yaw), fz = Math.cos(body.yaw);
  for (const s of activeSids()) { if (s === sid) continue; const o = bodyOf(s); if (!o) continue; const dx = o.x - body.x, dz = o.z - body.z, d = Math.hypot(dx, dz); if (d < bd && Math.abs(o.y - body.y) < 1.2 && (dx * fx + dz * fz) / Math.max(d, 0.01) > 0.2) { bd = d; best = s; } }
  return best;
}
function applyGrab(sid, body, inp) {
  let slow = 1, brace = 1;
  const g = grabOf(sid), tb = g && bodyOf(g);
  if (tb && Math.hypot(tb.x - body.x, tb.z - body.z) < GRAB_KEEP) { slow = 0.55; brace = 0.5; if (!body.ground && body.vy < 0 && tb.y > body.y - 0.6) { body.vy = Math.max(body.vy, -1.2); const dx = tb.x - body.x, dz = tb.z - body.z, d = Math.hypot(dx, dz); if (d > 0.9) { body.x += dx / d * 0.04; body.z += dz / d * 0.04; } } }
  for (const s of activeSids()) {
    if (s === sid || grabOf(s) !== sid) continue; const o = bodyOf(s); if (!o) continue;
    const dx = o.x - body.x, dz = o.z - body.z, d = Math.hypot(dx, dz); if (d > GRAB_KEEP) continue;
    slow = Math.min(slow, o.ground ? 0.32 : 0.2); brace = 0.5; if (d > 1.0) { inp.mx = (inp.mx || 0) + dx / d * 0.45; inp.mz = (inp.mz || 0) + dz / d * 0.45; }
  }
  inp.slow = slow; body.brace = brace;
}
function updateMyGrab(dt, can) {
  const want = can && (grabKey || grabMouse || grabTouch) && st.grabCd <= 0;
  if (!want) { if (st.grabHeld) st.grabCd = GRAB_CD; st.grabHeld = false; st.myGrab = ''; st.grabT = 0; st.grabCd = Math.max(0, st.grabCd - dt); return; }
  st.grabHeld = true; st.grabT += dt;
  if (st.grabT > GRAB_MAX) { st.grabHeld = false; st.myGrab = ''; st.grabCd = GRAB_CD; st.grabT = 0; grabKey = grabMouse = grabTouch = false; return; }
  const cur = st.myGrab && bodyOf(st.myGrab);
  if (!cur || Math.hypot(cur.x - st.me.x, cur.z - st.me.z) > GRAB_KEEP) { const n = pickTarget(st.mySid, st.me); if (n && n !== st.myGrab) SFX.grab(); st.myGrab = n; }
}
function botGrab(b, t, dt) {
  b.grabT = (b.grabT || 0) - dt;
  if (b.grab) { const o = bodyOf(b.grab); if (b.grabT <= 0 || !o || Math.hypot(o.x - b.body.x, o.z - b.body.z) > GRAB_KEEP) { b.grab = ''; b.grabT = 3 + botRnd() * 3; } return; }
  if (b.grabT > 0 || t < 2) return;
  const chance = {low: 0.006, mid: 0.012, high: 0.02}[level], n = pickTarget(b.sid, b.body);
  if (n && botRnd() < chance * 60 * dt) { b.grab = n; b.grabT = 0.8 + botRnd() * 1.4; if (n === st.mySid) SFX.grab(); }
}

// ------------------------------------------------------------------ main loop
let last = nowMs(), lastCd = 99, wasGround = true, viewMe = null;
function myView() { if (!viewMe) { const p = st.players.get(st.mySid); viewMe = makeJelly(COLORS[p ? p.color : 0], '', false); } return viewMe; }
function anim(b) { return b.hang ? 'h' : b.stun > 0 ? 's' : b.dive > 0 ? 'd' : !b.ground ? 'j' : Math.hypot(b.vx, b.vz) > 0.8 ? 'r' : 'i'; }
// Map roulette before the race. The course stays hidden behind the roulette screen until the pick, then a
// quick fly-over introduces the chosen course, then the 3-2-1 countdown. The pick comes from the round seed
// (same on every client and the server).
const FLY = 2.5;
let rouletteIdx = -1;
function leadTimes() { const cd = J.COUNTDOWN / 1000, start = -cd - J.ROULETTE_MS / 1000; return {start, pick: start + 3.0, end: start + 3.5, flyEnd: -cd}; }
function updateRoulette(t) {
  const el = $('roulette'), r = st.round;
  if (!r || r.type !== 'race' || st.rouletteDone) { el.classList.remove('show'); return; }
  const L = leadTimes(), u = Math.max(0, Math.min(1, (t - L.start) / (L.pick - L.start)));
  if (!el.dataset.built) { el.dataset.built = '1'; el.querySelector('.rl').innerHTML = J.MAPS.map(m => `<div style="--c:${m.col}"><b>${m.icon}</b>${esc(m.name)}<i>${esc(m.traps)}</i></div>`).join(''); }
  el.classList.add('show');
  const steps = 3 * 5 + st.C.map, idx = Math.floor(steps * (1 - Math.pow(1 - u, 3))) % 3;
  if (idx !== rouletteIdx) { rouletteIdx = idx; if (u < 1) SFX.tick(); }
  [...el.querySelectorAll('.rl div')].forEach((d, i) => { d.classList.toggle('on', i === idx); d.classList.toggle('pick', u >= 1 && i === idx); });
  if (u >= 1 && !el.dataset.picked) { el.dataset.picked = '1'; SFX.qualify(); }
  if (t >= L.end) { st.rouletteDone = true; st.flying = t < L.flyEnd; el.classList.remove('show'); delete el.dataset.picked; rouletteIdx = -1; updateHud(); banner(`${esc(st.C.mapName)}<small>${esc(st.C.mapName ? J.MAPS[st.C.map].traps : r.goal)}</small>`, 2300); }
}
// fly-over camera: sweep from the start line to the finish, then cut back behind your jelly
function flyCamera(t) {
  const L = leadTimes(), u = Math.max(0, Math.min(1, (t - L.end) / (L.flyEnd - L.end))), e = u * u * (3 - 2 * u), C = st.C;
  const z = -10 + (C.finishZ + 6) * e, top = raceTopAt(C, z);
  camera.position.set(Math.sin(e * Math.PI) * 9, top + 15 - 4 * e, z); camera.lookAt(0, raceTopAt(C, z + 22) + 1, z + 22);
  if (u >= 1) { st.flying = false; st.camSnap = true; }
}function frame() {
  requestAnimationFrame(frame);
  const n = nowMs(), dt = Math.min(0.05, (n - last) / 1000); last = n;
  if (st.mode === 'practice') pumpEngine();
  const r = st.round, t = roundT();
  if (r && st.C) {
    updateCourse(t, dt);
    updateRoulette(t);
    // countdown
    if (!r.ended && t < 0) { const c = Math.ceil(-t); if (c !== lastCd && c <= 3) { lastCd = c; SFX.beep(false); banner(String(c), 900); } }
    else if (lastCd !== 0 && t >= 0 && t < 1 && !r.ended) { lastCd = 0; SFX.beep(true); banner('GO!', 900); }
    if (t < 0 && lastCd === 0) lastCd = 99;
    // own body
    const me = st.me, playing = st.myAlive && !st.done && !r.ended && st.mode;
    if (me && st.myAlive) {
      const inp = playing && t >= 0 ? readInput() : (readInput(), {mx: 0, mz: 0});
      if (st.done) { inp.mx = inp.mz = 0; }
      updateMyGrab(dt, playing && t >= 0); applyGrab(st.mySid, me, inp);
      bumpBodies(me, st.mySid);
      me.ev = '';
      const res = J.stepBody(me, inp, st.C, t, dt, 1);
      if (me.ev === 'hang') SFX.grab(); else if (me.ev === 'jump') { SFX.jump(); puff(me.x, me.y, me.z, 4); } else if (me.ev === 'dive') { SFX.dive(); puff(me.x, me.y, me.z, 3); } else if (me.ev === 'bonk') SFX.bonk(); else if (me.ev === 'boing') { SFX.boing(); puff(me.x, me.y, me.z, 6); }
      if (me.ground && !wasGround && me.vy === 0) { SFX.land(); puff(me.x, me.y, me.z, 5); } wasGround = me.ground;
      if (res === 'fall') {
        if (st.C.killOnFall) { if (playing) { send({kind: 'state', x: me.x, y: -20, z: me.z, yaw: me.yaw}); send({kind: 'fell'}); } st.myAlive = false; banner('탈락…<small>다른 젤리를 응원하세요</small>', 2600); SFX.elim(); }
        else { const cp = J.checkpointFor(st.C, me.best), best = me.best; Object.assign(me, J.makeBody((Math.random() - 0.5) * 6, cp.y + 0.1, cp.z, 0), {best}); camYaw = 0; SFX.respawn(); }
      }
      if (playing && n - st.lastSend > 80) { st.lastSend = n; send({kind: 'state', x: +me.x.toFixed(2), y: +me.y.toFixed(2), z: +me.z.toFixed(2), yaw: +me.yaw.toFixed(2), a: anim(me), g: st.myGrab || ''}); }
      if (playing && t >= 0 && r.type === 'race' && !st.sentFinish && me.z >= st.C.finishZ) { st.sentFinish = true; send({kind: 'state', x: me.x, y: me.y, z: me.z, yaw: me.yaw, a: 'r'}); send({kind: 'finish'}); }
      if (playing && t >= 0 && r.type === 'final' && !st.sentFinish && me.y > 11 && Math.hypot(me.x - st.C.crown.x, me.z - st.C.crown.z) < 1.7) { st.sentFinish = true; send({kind: 'state', x: me.x, y: me.y, z: me.z, yaw: me.yaw, a: 'j'}); send({kind: 'crown'}); }
    }
    if (st.mode === 'practice') stepBots(t, dt);
    // draw own jelly
    const v = myView(); poseJelly(v, me ? me.x : 0, me ? me.y : 0, me ? me.z : 0, me ? me.yaw : 0, me ? anim(me) : 'i', me ? Math.hypot(me.vx, me.vz) : 0, dt, !!me && st.myAlive && r.participants.includes(st.mySid), grabVis(st.mySid, !!st.grabHeld), isHeld(st.mySid));
    drawOthers(dt);
    if (st.flying && r.type === 'race') flyCamera(t); else updateCamera(dt);
    $('spec').style.display = spectating() && !st.winner ? 'block' : 'none';
    if (spectating()) { const p = st.players.get(st.spectate); $('spec').textContent = p ? `관전 중 · ${p.nick}  (클릭/터치로 전환)` : '관전 중'; }
  }
  updateParticles(dt);
  updateHud();
  renderer.render(scene, camera);
}
// what a jelly's arms should do: hold a live target's body with both hands, or reach out empty-handed
const _gv = new THREE.Vector3();
function grabVis(sid, reaching) { const g = grabOf(sid), b = g && bodyOf(g); if (b) return _gv.set(b.x, b.y, b.z).clone(); return reaching; }
function isHeld(sid) { for (const s of activeSids()) if (s !== sid && grabOf(s) === sid) return true; return false; }
function othersList() {
  const out = [];
  if (st.mode === 'practice') { for (const b of st.bots) if (b.body) out.push([b.sid, b.body.x, b.body.y, b.body.z, b.body.yaw, anim(b.body), Math.hypot(b.body.vx, b.body.vz), !!b.grab]); }
  else {
    const renderAt = nowMs() - 110;
    for (const [sid, rm] of st.remotes) {
      const s = rm.samples; if (!s.length) continue; let a = s[0], b = s[s.length - 1];
      for (let i = 0; i < s.length - 1; i++) if (s[i].at <= renderAt && s[i + 1].at >= renderAt) { a = s[i]; b = s[i + 1]; break; }
      const k = b.at > a.at ? Math.max(0, Math.min(1, (renderAt - a.at) / (b.at - a.at))) : 1, lerp = (u, w) => u + (w - u) * k;
      let dy = b.yaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const x = lerp(a.x, b.x), z = lerp(a.z, b.z), sp = rm.cur ? Math.hypot(x - rm.cur.x, z - rm.cur.z) / Math.max(0.001, 1 / 60) : 0;
      rm.cur = {x, y: lerp(a.y, b.y), z}; out.push([sid, x, rm.cur.y, z, a.yaw + dy * k, b.a || 'i', Math.min(10, sp), !!rm.g]);
    }
  }
  return out;
}
function drawOthers(dt) {
  const r = st.round, seen = new Set();
  for (const [sid, x, y, z, yaw, a, sp, gr] of othersList()) {
    const p = st.players.get(sid); if (!p) continue; seen.add(sid);
    let v = st.views.get(sid); if (!v) { v = makeJelly(COLORS[p.color], p.nick, true); st.views.set(sid, v); }
    poseJelly(v, x, y, z, yaw, a, sp, dt, p.alive && !p.left && r.participants.includes(sid) && y > -30, grabVis(sid, gr), isHeld(sid));
  }
  for (const [sid, v] of st.views) if (!seen.has(sid)) { v.g.visible = v.shadow.visible = false; }
}
const camPos = new THREE.Vector3(0, 6, -10), camLook = new THREE.Vector3(); let camFocusY = 0, camLookY = 1.3;
function updateCamera(dt) {
  let tx = 0, ty = 0, tz = 0, grounded = true;
  if (spectating()) {
    if (!st.spectate || !st.players.get(st.spectate)?.alive) cycleSpectate();
    const o = othersList().find(e => e[0] === st.spectate);
    if (o) { tx = o[1]; ty = o[2]; tz = o[3]; grounded = !['j', 'd', 's'].includes(o[5]); } else if (st.me) { tx = st.me.x; ty = Math.max(0, st.me.y); tz = st.me.z; }
  } else if (st.me) { tx = st.me.x; ty = st.me.y; tz = st.me.z; grounded = st.me.ground || !!st.me.hang; }
  if (st.round && st.round.type === 'survive' && spectating() && !st.spectate) { tx = 0; ty = 0; tz = 0; }
  // Vertical framing follows the floor you stand on, not every hop: during a jump the camera holds its
  // height and only moves when you rise well above it (bounce pads) or drop below it (falling).
  if (Math.abs(ty - camFocusY) > 9 || st.camSnap) camFocusY = ty;
  else if (grounded) camFocusY += (ty - camFocusY) * (1 - Math.exp(-dt * 4));
  else if (ty < camFocusY - 0.6) camFocusY += (ty + 0.6 - camFocusY) * (1 - Math.exp(-dt * 5));
  else if (ty > camFocusY + 2.8) camFocusY += (ty - 2.8 - camFocusY) * (1 - Math.exp(-dt * 5));
  const fy = camFocusY, dist = 8.4, wantX = tx - Math.sin(camYaw) * dist * Math.cos(camPitch), wantZ = tz - Math.cos(camYaw) * dist * Math.cos(camPitch), wantY = fy + 1.7 + Math.sin(camPitch) * dist;
  const kx = 1 - Math.exp(-dt * 9), ky = 1 - Math.exp(-dt * 6);
  if (st.camSnap) { st.camSnap = false; camPos.set(wantX, wantY, wantZ); camLookY = fy + 1.3; }
  camPos.x += (wantX - camPos.x) * kx; camPos.y += (Math.max(wantY, fy + 0.6) - camPos.y) * ky; camPos.z += (wantZ - camPos.z) * kx;
  camLookY += (fy + 1.3 + Math.max(0, ty - fy) * 0.25 - camLookY) * ky;
  camLook.set(tx, camLookY, tz); camera.position.copy(camPos); camera.lookAt(camLook);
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
