// MATHFRONT shared core: map geometry, weapons, collision, navigation and bot AI.
// Loaded as a classic script in the browser and imported by the Cloudflare worker
// (cf-worker/src/authority/mathfront-map.mjs), so the server simulates the exact same map.
(function (root) {
'use strict';

const MAT = {SAND: 0, STONE: 1, PLASTER: 2, WOOD: 3, CONCRETE: 4, METAL: 5, ROOF: 6, BLUE: 7, RED: 8, CLOTH: 9, ROAD: 10, BRICK: 11, DARK: 12, LEAF: 13, GOLD: 14};

// Weapon tuning. speed/range drive server-side projectile validation; keep in one place.
const WEAPONS = [
  {key: 'rifle', name: 'AK-47', mag: 30, delay: 100, damage: 27, head: 3.6, speed: 240, range: 220, reload: 2.4, hip: .030, ads: .0020, move: .060, air: .16, zoom: 56, punch: .026,
    pattern: [[0, 1], [0, 1.2], [.1, 1.4], [-.1, 1.5], [.2, 1.5], [.4, 1.3], [.3, 1.1], [-.6, .6], [-.9, .3], [-1, .2], [-.8, .1], [-.3, .2], [.7, .1], [1, 0], [1.1, -.1], [.8, 0], [.3, .2], [-.4, .1], [-.9, 0], [-1, 0], [-.6, .1], [.2, .1], [.8, 0], [1, 0], [.5, .1], [-.2, .1], [-.7, 0], [-.9, 0], [-.4, .1], [.3, 0]]},
  {key: 'smg', name: 'MP9', mag: 30, delay: 70, damage: 20, head: 2.6, speed: 240, range: 160, reload: 2.1, hip: .028, ads: .0050, move: .028, air: .11, zoom: 62, punch: .014,
    pattern: [[0, .7], [.1, .8], [-.1, .9], [.2, .8], [-.3, .7], [.4, .5], [-.5, .4], [.6, .3], [-.6, .3], [.5, .2], [-.3, .2], [.2, .2]]},
  {key: 'shotgun', name: 'NOVA', mag: 8, delay: 880, damage: 21, head: 1.5, pellets: 8, speed: 240, range: 26, falloffStart: 7, reload: 2.7, hip: .095, ads: .070, move: .020, air: .05, zoom: 64, punch: .06, pattern: [[0, 1]]},
  {key: 'sniper', name: 'AWP', mag: 5, delay: 1450, damage: 115, head: 2, speed: 420, range: 260, reload: 3.0, hip: .10, ads: .0004, move: .12, air: .25, zoom: 20, punch: .08, scope: true, pattern: [[0, 1]]},
  {key: 'rocket', name: 'RPG', mag: 2, delay: 1300, damage: 110, head: 1, speed: 36, range: 79.2, reload: 2.8, rocket: true, hip: .012, ads: .004, move: .02, air: .04, zoom: 58, punch: .09, pattern: [[0, 1]]}
];
const BOT_WEAPON = {damage: 24, speed: 240, range: 90, head: 2.6};
const SPAWN_Z = 49, MAP_X = 43.1, MAP_Z = 57.1;
const FLAG_POS = {A: {x: -19, z: 29}, B: {x: 0, z: 0}, C: {x: 19, z: -29}};

function segmentAabb(ax, ay, az, bx, by, bz, minx, miny, minz, maxx, maxy, maxz) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  if (Math.abs(dx) < 1e-9) { if (ax < minx || ax > maxx) return null; } else { let u0 = (minx - ax) / dx, u1 = (maxx - ax) / dx; if (u0 > u1) { const q = u0; u0 = u1; u1 = q; } if (u0 > t0) t0 = u0; if (u1 < t1) t1 = u1; if (t0 > t1) return null; }
  if (Math.abs(dy) < 1e-9) { if (ay < miny || ay > maxy) return null; } else { let u0 = (miny - ay) / dy, u1 = (maxy - ay) / dy; if (u0 > u1) { const q = u0; u0 = u1; u1 = q; } if (u0 > t0) t0 = u0; if (u1 < t1) t1 = u1; if (t0 > t1) return null; }
  if (Math.abs(dz) < 1e-9) { if (az < minz || az > maxz) return null; } else { let u0 = (minz - az) / dz, u1 = (maxz - az) / dz; if (u0 > u1) { const q = u0; u0 = u1; u1 = q; } if (u0 > t0) t0 = u0; if (u1 < t1) t1 = u1; if (t0 > t1) return null; }
  return t0;
}

// ------------------------------------------------------------------ map
// "SANDTOWN": original desert town. One half (red side, z<=0) is authored and rotated
// 180 degrees for the blue side, so both teams get identical routes.
function buildLayout() {
  const solids = [], decor = [], terrain = [];
  const box = (x, y, z, sx, sy, sz, mat, extra) => { const b = Object.assign({x, y, z, sx, sy, sz, mat, solid: true}, extra); solids.push(b); return b; };
  const deco = (x, y, z, sx, sy, sz, mat, extra) => { const d = Object.assign({type: 'box', x, y, z, sx, sy, sz, mat}, extra); decor.push(d); return d; };
  const wallX = (x, z0, z1, h, mat = MAT.STONE, t = 1.2) => box(x, h / 2, (z0 + z1) / 2, t, h, Math.abs(z1 - z0), mat);
  const wallZ = (z, x0, x1, h, mat = MAT.STONE, t = 1.2) => box((x0 + x1) / 2, h / 2, z, Math.abs(x1 - x0), h, t, mat);
  const cap = (b) => deco(b.x, b.y + b.sy / 2 + .09, b.z, b.sx + .16, .18, b.sz + .16, MAT.CONCRETE);
  const capped = (b) => { cap(b); return b; };
  // Gate with lintel: solid beam above head height, door leaves pushed open against the wall.
  function gateZ(z, x0, x1, h = 4.4, doors = false) {
    box((x0 + x1) / 2, h + .45, z, x1 - x0 + 1.2, .9, 1.3, MAT.STONE);
    deco((x0 + x1) / 2, h + 1.0, z, x1 - x0 + 1.4, .2, 1.5, MAT.CONCRETE);
    if (doors) for (const s of [-1, 1]) deco(s < 0 ? x0 + .1 : x1 - .1, 1.6, z + .9, .12, 3.2, 1.6, MAT.WOOD, {tint: [.82, .7, .58]});
  }
  function gateX(x, z0, z1, h = 4.4) {
    box(x, h + .45, (z0 + z1) / 2, 1.3, .9, z1 - z0 + 1.2, MAT.STONE);
    deco(x, h + 1.0, (z0 + z1) / 2, 1.5, .2, z1 - z0 + 1.4, MAT.CONCRETE);
  }
  // Solid house with facade dressing: windows, sills, roof parapet, optional awning.
  function house(x, z, w, d, h, opts = {}) {
    const mat = opts.mat ?? MAT.PLASTER, tint = opts.tint;
    box(x, h / 2, z, w, h, d, mat, tint ? {tint} : undefined);
    deco(x, h + .25, z, w + .3, .5, d + .3, MAT.CONCRETE);
    deco(x, .35, z, w + .08, .7, d + .08, MAT.STONE, {tint: [.85, .8, .72]});
    const faces = opts.faces || ['n', 's', 'e', 'w'];
    for (const f of faces) {
      const alongX = f === 'n' || f === 's', len = alongX ? w : d, sign = f === 's' || f === 'e' ? 1 : -1;
      const count = Math.max(1, Math.floor((len - 1.5) / 3.2));
      for (let fl = 0; fl < Math.floor((h - 1) / 3); fl++) for (let i = 0; i < count; i++) {
        const off = -len / 2 + (len / count) * (i + .5), y = 2.1 + fl * 3;
        const px = alongX ? x + off : x + sign * (w / 2 + .03), pz = alongX ? z + sign * (d / 2 + .03) : z + off;
        deco(px, y, pz, alongX ? 1.1 : .08, 1.4, alongX ? .08 : 1.1, MAT.DARK);
        deco(px + (alongX ? 0 : sign * .06), y - .78, pz + (alongX ? sign * .06 : 0), alongX ? 1.4 : .16, .14, alongX ? .16 : 1.4, MAT.CONCRETE);
        if ((i + fl) % 3 === 1) deco(px + (alongX ? 0 : sign * .05), y, pz + (alongX ? sign * .05 : 0), alongX ? 1.25 : .05, 1.5, alongX ? .05 : 1.25, MAT.WOOD, {tint: [.55, .72, .78]});
      }
    }
    if (opts.awning) { const a = opts.awning; deco(a.x, a.y || 2.9, a.z, a.sx, .08, a.sz, MAT.CLOTH, {tint: a.tint || [.85, .45, .3], rx: a.rx || 0, rz: a.rz || 0}); }
  }
  function crate(x, z, s = 1.2, stack = 1, extra) { for (let i = 0; i < stack; i++) box(x, s / 2 + i * s, z, s, s, s, MAT.WOOD, Object.assign({crate: true, ry: 0}, extra)); }
  function barrel(x, z) { box(x, .55, z, .9, 1.1, .9, MAT.METAL, {shape: 'cyl', tint: [.55, .32, .22]}); }
  function palm(x, z, h = 6) {
    decor.push({type: 'cyl', x, y: h / 2, z, sx: .42, sy: h, sz: .42, mat: MAT.WOOD, tint: [.7, .55, .4]});
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; decor.push({type: 'box', x: x + Math.cos(a) * 1.2, y: h - .2, z: z + Math.sin(a) * 1.2, sx: 2.6, sy: .08, sz: .7, mat: MAT.LEAF, ry: -a, rz: -.35}); }
  }
  function combatHouse(x, z, side) {
    const w = 13, d = 17, roof = 5.1;
    for (const s of [-1, 1]) { for (const dx of [-4.1, 4.1]) box(x + dx, 2.4, z + s * d / 2, 4.8, 4.8, .4, MAT.PLASTER, {tint: [.95, .9, .82]}); box(x, 3.6, z + s * d / 2, 3.5, 2.4, .4, MAT.PLASTER, {tint: [.95, .9, .82]}); }
    for (const s of [-1, 1]) { box(x + s * w / 2, .6, z, .4, 1.2, d, MAT.BRICK); box(x + s * w / 2, 3.6, z, .4, 2.4, d, MAT.PLASTER, {tint: [.95, .9, .82]}); for (const dz of [-7, -2, 3, 7]) box(x + s * w / 2, 1.8, z + dz, .4, 1.2, 1.2, MAT.PLASTER, {tint: [.95, .9, .82]}); }
    const stairXInside = x + side * 3.8, holeZ = z - side * .4;
    const roofPanel = (xx, zz, ww, dd) => { box(xx, roof - .15, zz, ww, .3, dd, MAT.CONCRETE); terrain.push({x: xx, z: zz, sx: ww, sz: dd, h: roof, roof: true}); };
    roofPanel(x, z + side * 5.625, w + .3, 6.05); roofPanel(x, z - side * 6.025, w + .3, 5.25); roofPanel(x - side * 2.2, holeZ, 8.6, 6); roofPanel(x + side * 6, holeZ, 1.1, 6);
    for (let i = 0; i < 20; i++) terrain.push({x: stairXInside, z: z + side * 6.1 - side * i * .44, sx: 2.5, sz: .46, h: (i + 1) * roof / 20, stair: true, mat: MAT.WOOD});
    terrain.push({x: stairXInside, z: z - side * 2.9, sx: 2.5, sz: 1.2, h: roof, roof: true});
    for (const s of [-1, 1]) { if (s === side) { box(x + s * 6.5, 5.55, z - 4.3, .3, .9, 8.4, MAT.STONE); box(x + s * 6.5, 5.55, z + 6, .3, .9, 5, MAT.STONE); } else box(x + s * 6.5, 5.55, z, .3, .9, d, MAT.STONE); for (const dx of [-4.4, 4.4]) box(x + dx, 5.55, z + s * 8.5, 4.5, .9, .3, MAT.STONE); }
    const stairX = x + side * 8.5, entryZ = z + side * 13;
    for (let i = 0; i < 20; i++) terrain.push({x: stairX, z: entryZ - side * i * .6, sx: 3.2, sz: .64, h: (i + 1) * roof / 20, stair: true, mat: MAT.STONE});
    terrain.push({x: x + side * 6.9, z: z + side * 1.6, sx: 3, sz: 3, h: roof, roof: true});
    deco(stairX + side * 1.75, 2.8, z + side * 7, .12, 5.6, .12, MAT.METAL);
    box(x - 2, .425, z - 2, 3, .85, 1, MAT.WOOD, {crate: true}); box(x + 2, .425, z + 3, 3, .85, 1, MAT.WOOD, {crate: true});
    deco(x, roof - .32, z, 2, .06, 1, MAT.CONCRETE, {tint: [1.2, 1.2, 1.05], emissive: true});
  }

  // --- boundary (both long walls authored for the red half; rotation completes them)
  for (const sx of [-1, 1]) { capped(box(sx * 44.6, 3.5, -29.3, 1.2, 7, 58.6, MAT.STONE)); }
  capped(box(0, 3.5, -58.6, 90.4, 7, 1.2, MAT.STONE));
  // --- red spawn
  capped(wallZ(-42, -43.9, -37, 4.4)); capped(wallZ(-42, -31, -3, 4.4)); capped(wallZ(-42, 3, 13, 4.4)); capped(wallZ(-42, 19, 43.9, 4.4));
  gateZ(-42, -37, -31, 4.4, true); gateZ(-42, -3, 3, 4.4); gateZ(-42, 13, 19, 4.4, true);
  capped(box(0, 1.6, -46.6, 10, 3.2, 1, MAT.STONE));
  deco(0, .02, -50, 22, .04, 7, MAT.ROAD, {tint: [.9, .86, .8]});
  for (const x of [-20, 20]) { box(x, 1.25, -54, 1, 2.5, 1, MAT.STONE); }
  for (const x of [-14, -8, 8, 14]) deco(x, 3.2, -41.35, 2.2, 2.6, .06, MAT.RED, {team: 'red'});
  crate(-30, -52, 1.3, 2); crate(-28.6, -52.2, 1.3, 1); crate(30, -53, 1.3, 2); crate(31.5, -51.6, 1.1, 1);
  barrel(-38, -55); barrel(-36.8, -55.6); barrel(38.5, -47);
  house(-36, -57 + 4, 14, 6, 7, {faces: ['s', 'e']}); house(37, -54, 12, 6, 8, {faces: ['s', 'w']});

  // --- west long lane (x -43.5..-29.5)
  capped(wallX(-30.1, -41.4, -31, 4.6, MAT.STONE)); capped(wallX(-30.1, -25, -12, 4.6, MAT.STONE));
  capped(wallZ(-28, -43.9, -39, 4.6)); capped(wallZ(-28, -33, -30.7, 4.6)); gateZ(-28, -39, -33, 4.6, true);
  crate(-41.6, -38.5, 1.4, 2); crate(-40.2, -38.4, 1.2, 1); crate(-32, -21, 1.3, 1); crate(-42, -16, 1.2, 1); crate(-42, -14.8, 1.2, 1);
  barrel(-36.5, -23); barrel(-42.3, -31.5);
  deco(-36.8, .02, -25, 12.6, .04, 32, MAT.ROAD);
  // --- roof house between long and mid (accessible roof via outside stairs)
  combatHouse(-17, -26, -1);
  // --- yard south of the roof house
  crate(-26, -15, 1.3, 1); crate(-22, -10.6, 1.2, 2); barrel(-14.5, -12.5);
  // --- mid street and mid doors
  capped(wallZ(-15, -10.5, -2, 4.2)); capped(wallZ(-15, 2, 8.5, 4.2)); gateZ(-15, -2, 2, 4.0, true);
  deco(-1, .02, -28, 9, .04, 26, MAT.ROAD);
  crate(5.6, -33, 1.3, 1); crate(-8.4, -38.5, 1.2, 1);
  // --- C site court (flag 19,-29)
  capped(wallX(8.5, -41.4, -26, 4.4)); capped(wallX(8.5, -22, -18.6, 4.4)); gateX(8.5, -26, -22, 4.0);
  capped(wallZ(-18, 8.5, 15, 4.4)); capped(wallZ(-18, 21, 30.4, 4.4)); gateZ(-18, 15, 21, 4.0);
  house(37.2, -29.7, 12.6, 22.6, 9, {faces: ['w'], tint: [1, .93, .82]});
  crate(12, -37.5, 1.5, 2); crate(13.6, -37.6, 1.2, 1); crate(27, -36, 1.6, 1); crate(27.2, -36, 1.1, 2, {stackTop: true});
  box(26.5, .55, -22.4, 4, 1.1, 1, MAT.STONE); box(11.8, .55, -21.8, 1.6, 1.1, 2.4, MAT.STONE);
  barrel(29.5, -39.8); barrel(10, -30);
  deco(19, .015, -29, 9, .03, 9, MAT.CONCRETE, {tint: [.9, .88, .82]});
  palm(11, -40.2, 6.5);
  // --- market street south of C (x 8..30, z -18..-8)
  house(37.2, -13, 12.6, 9.6, 8, {faces: ['w', 's'], awning: {x: 30.3, z: -13, sx: 1.6, sz: 8, tint: [.25, .45, .7], rz: .25}});
  for (const [x, z, t] of [[13, -12.8, [.85, .3, .25]], [20, -12.4, [.9, .75, .3]]]) { box(x, .5, z, 3, 1, 1.4, MAT.WOOD, {crate: true}); deco(x, 2.5, z, 3.6, .06, 2.6, MAT.CLOTH, {tint: t, rx: .15}); for (const s of [-1, 1]) deco(x + s * 1.7, 1.25, z - 1.1, .1, 2.5, .1, MAT.WOOD); }
  barrel(26, -9.6); palm(9.8, -10, 6);
  // --- center band and B plaza (flag 0,0)
  for (const x of [-12, -6, 6, 12]) box(x, 2.25, -8.6, 1, 4.5, 1, MAT.STONE);
  box(0, 4.8, -8.6, 25.6, .6, 1.3, MAT.STONE); deco(0, 5.2, -8.6, 26, .2, 1.6, MAT.CONCRETE);
  house(-24, 0, 10, 8, 7, {faces: ['n', 'e', 'w'], tint: [1, .9, .78]});
  box(-8.5, .55, -4.6, 3, 1.1, 1, MAT.STONE); box(9, .55, -3.4, 1, 1.1, 3, MAT.STONE);
  crate(-36, -4, 1.3, 1); crate(-34.7, -3.8, 1.1, 1); barrel(-41.5, -6); crate(36, -3.5, 1.3, 2); barrel(17, -5.5);
  deco(0, .015, 0, 8, .03, 8, MAT.CONCRETE, {tint: [.86, .84, .8]});
  palm(-15.5, -4.5, 7);
  // --- outside skyline (render only, beyond the boundary walls)
  for (let i = 0; i < 9; i++) { const z = -54 + i * 6.5, h = 9 + (i * 37 % 5) * 1.6; deco(-52, h / 2, z, 12, h, 5.8, MAT.PLASTER, {tint: [1, .9 - (i % 3) * .04, .78], far: true}); deco(52, h / 2 + 1, z, 12, h + 2, 5.8, MAT.PLASTER, {tint: [.96, .88, .8], far: true}); }
  for (let i = 0; i < 8; i++) { const x = -40 + i * 11.5, h = 10 + (i * 53 % 4) * 2; deco(x, h / 2, -66, 10.5, h, 12, MAT.PLASTER, {tint: [.98, .9 - (i % 2) * .05, .8], far: true}); }

  // ---- rotate the authored half
  const rot = o => Object.assign({}, o, {x: -o.x, z: -o.z, ry: (o.ry || 0) + Math.PI, team: o.team === 'red' ? 'blue' : o.team === 'blue' ? 'red' : o.team, mat: o.mat === MAT.RED ? MAT.BLUE : o.mat});
  const mirror = list => { const out = []; for (const o of list) { out.push(o); if (Math.abs(o.x) > 1e-6 || Math.abs(o.z) > 1e-6) out.push(rot(o)); } return out; };
  return {solids: mirror(solids), decor: mirror(decor), terrain: mirror(terrain)};
}

function createGeometry() {
  const layout = buildLayout();
  const destroyedMap = new Set();
  const colliders = [], boxes = [];
  for (const b of layout.solids) { b.did = ''; boxes.push(b); colliders.push(b); }
  const terrain = layout.terrain;
  for (const t of terrain) if (t.stair) { const s = {x: t.x, y: t.h / 2, z: t.z, sx: t.sx, sy: t.h, sz: t.sz, mat: t.mat ?? MAT.STONE, solid: true, did: '', stepCollider: true}; boxes.push(s); colliders.push(s); }
  // Invisible boundary planes stop anything leaving the playable area.
  for (const x of [-44, 44]) colliders.push({x, y: 0, z: 0, sx: 1, sy: 2000, sz: 118, boundary: true, did: ''});
  for (const z of [-58, 58]) colliders.push({x: 0, y: 0, z, sx: 90, sy: 2000, sz: 1, boundary: true, did: ''});

  // Uniform-grid broadphase (cell 4 m) shared by every collision query.
  const CELL = 4;
  function makeGrid(items) {
    const cells = new Map();
    for (const v of items) {
      if (v.boundary) continue;
      const a = Math.floor((v.x - v.sx / 2) / CELL), b = Math.floor((v.x + v.sx / 2) / CELL), c = Math.floor((v.z - v.sz / 2) / CELL), d = Math.floor((v.z + v.sz / 2) / CELL);
      for (let x = a; x <= b; x++) for (let z = c; z <= d; z++) { const k = x * 1000 + z; let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(v); }
    }
    return cells;
  }
  const colliderGrid = makeGrid(colliders), terrainGrid = makeGrid(terrain);
  const boundaries = colliders.filter(c => c.boundary);
  let stamp = 0;
  function query(grid, x0, z0, x1, z1, out, withBoundary) {
    stamp++; out.length = 0;
    const a = Math.floor(Math.min(x0, x1) / CELL), b = Math.floor(Math.max(x0, x1) / CELL), c = Math.floor(Math.min(z0, z1) / CELL), d = Math.floor(Math.max(z0, z1) / CELL);
    for (let x = a; x <= b; x++) for (let z = c; z <= d; z++) { const l = grid.get(x * 1000 + z); if (!l) continue; for (const v of l) if (v._q !== stamp) { v._q = stamp; out.push(v); } }
    if (withBoundary) for (const v of boundaries) out.push(v);
    return out;
  }
  const scratch = [], scratch2 = [];
  const isDestroyed = o => !!(o && o.did && destroyedMap.has(o.did));

  function terrainHeight(x, z, maxHeight = Infinity) {
    let h = 0;
    for (const t of query(terrainGrid, x, z, x, z, scratch2)) if (Math.abs(x - t.x) <= t.sx / 2 && Math.abs(z - t.z) <= t.sz / 2 && t.h <= maxHeight && t.h > h) h = t.h;
    return h;
  }
  const overlaps = (x, z, b, r = .38) => x + r > b.x - b.sx / 2 && x - r < b.x + b.sx / 2 && z + r > b.z - b.sz / 2 && z - r < b.z + b.sz / 2;
  function collides(x, z, entity) {
    const feet = entity.y - (entity.eyeHeight || 1.68), top = feet + (entity.crouch ? 1.33 : 1.92);
    for (const b of query(colliderGrid, x - .5, z - .5, x + .5, z + .5, scratch, true)) if (!isDestroyed(b) && overlaps(x, z, b, b.stepCollider ? .18 : .38) && top > b.y - b.sy / 2 + .03 && feet < b.y + b.sy / 2 - .03) return true;
    return false;
  }
  // Highest walkable surface under a circle (terrain tops and box tops below maxHeight).
  function supportFloor(x, z, maxHeight, r = .24) {
    let floor = Math.max(terrainHeight(x, z, maxHeight), terrainHeight(x + r, z, maxHeight), terrainHeight(x - r, z, maxHeight), terrainHeight(x, z + r, maxHeight), terrainHeight(x, z - r, maxHeight));
    for (const b of query(colliderGrid, x - r, z - r, x + r, z + r, scratch, false)) { const top = b.y + b.sy / 2; if (top <= maxHeight + .001 && top > floor && overlaps(x, z, b, r)) floor = top; }
    return floor;
  }
  function ceilingAbove(x, z, fromY, r = .38) {
    let c = Infinity;
    for (const b of query(colliderGrid, x - r, z - r, x + r, z + r, scratch, false)) { const bottom = b.y - b.sy / 2; if (bottom >= fromY - .001 && bottom < c && overlaps(x, z, b, r)) c = bottom; }
    return c;
  }
  function shotWallHit(q, x, y, z) {
    let best = {type: 'none', t: 1.01};
    for (const o of query(colliderGrid, q.x - .1, q.z - .1, x + .1, z + .1, scratch, true)) {
      if (isDestroyed(o)) continue;
      const pad = .045, t = segmentAabb(q.x, q.y, q.z, x, y, z, o.x - o.sx / 2 - pad, o.y - o.sy / 2 - pad, o.z - o.sz / 2 - pad, o.x + o.sx / 2 + pad, o.y + o.sy / 2 + pad, o.z + o.sz / 2 + pad);
      if (t != null && t < best.t) best = {type: 'wall', obj: o, t};
    }
    if (best.type === 'none') {
      // Stairs and roofs are terrain; a shot ending below their top hits them.
      const th = terrainHeight(x, z, y + .001);
      if (th > 0 && y < th) best = {type: 'wall', t: 1};
    }
    return best;
  }
  function applyMapDestroy() { return 0; }

  // ---- navigation grid (2 m)
  const NAV = 2, navGrid = new Map(), navKey = (x, z) => x * 1000 + z;
  for (let x = -21; x <= 21; x++) for (let z = -28; z <= 28; z++) {
    const wx = x * NAV, wz = z * NAV;
    let blocked = false;
    for (const o of query(colliderGrid, wx - .7, wz - .7, wx + .7, wz + .7, scratch, false)) if (o.y - o.sy / 2 < 1.92 && Math.abs(wx - o.x) < o.sx / 2 + .65 && Math.abs(wz - o.z) < o.sz / 2 + .65) { blocked = true; break; }
    if (!blocked) navGrid.set(navKey(x, z), {x: wx, z: wz, ix: x, iz: z});
  }
  function nearestNav(x, z) {
    const ix = Math.round(x / NAV), iz = Math.round(z / NAV);
    for (let r = 0; r < 6; r++) { let best = null, bd = Infinity; for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) { if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue; const n = navGrid.get(navKey(ix + dx, iz + dz)); if (!n) continue; const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n; } } if (best) return best; }
    return null;
  }
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  function navRoute(x, z, gx, gz, lane = 0, avoid = null) {
    const s = nearestNav(x, z), g = nearestNav(gx, gz);
    if (!s || !g) return [];
    const open = [s], cost = new Map([[navKey(s.ix, s.iz), 0]]), parent = new Map(), closed = new Set();
    let visits = 0;
    while (open.length && visits++ < 3000) {
      let bi = 0, bf = Infinity;
      for (let i = 0; i < open.length; i++) { const n = open[i], f = cost.get(navKey(n.ix, n.iz)) + Math.hypot(n.x - g.x, n.z - g.z); if (f < bf) { bf = f; bi = i; } }
      const n = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      const k = navKey(n.ix, n.iz);
      if (n === g) break;
      if (closed.has(k)) continue; closed.add(k);
      for (const [dx, dz] of DIRS) {
        const m = navGrid.get(navKey(n.ix + dx, n.iz + dz)); if (!m) continue;
        const mk = navKey(m.ix, m.iz); if (closed.has(mk)) continue;
        if (dx && dz && (!navGrid.has(navKey(n.ix + dx, n.iz)) || !navGrid.has(navKey(n.ix, n.iz + dz)))) continue;
        let c = cost.get(k) + Math.hypot(dx, dz) * NAV + Math.abs(m.x - lane) * .1;
        if (avoid) for (const a of avoid) { const d = Math.hypot(m.x - a.x, m.z - a.z); if (d < 9) c += (9 - d) * 1.4; }
        if (c < (cost.get(mk) ?? Infinity)) { cost.set(mk, c); parent.set(mk, n); open.push(m); }
      }
    }
    if (!parent.has(navKey(g.ix, g.iz))) return s === g ? [] : [];
    const route = [];
    for (let n = g; n && n !== s; n = parent.get(navKey(n.ix, n.iz))) route.push({x: n.x, z: n.z});
    route.reverse();
    // String-pull: drop waypoints that are directly reachable to keep bot movement natural.
    const pulled = [];
    let from = {x, z};
    for (let i = 0; i < route.length; i++) {
      let j = i;
      while (j + 1 < route.length && walkLine(from.x, from.z, route[j + 1].x, route[j + 1].z)) j++;
      pulled.push(route[j]); from = route[j]; i = j;
    }
    return pulled;
  }
  function walkLine(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), steps = Math.ceil(d / .8);
    for (let i = 1; i <= steps; i++) { const t = i / steps; if (!nearestWalkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
    return true;
  }
  function nearestWalkable(x, z) {
    for (const o of query(colliderGrid, x - .7, z - .7, x + .7, z + .7, scratch, false)) if (o.y - o.sy / 2 < 1.92 && Math.abs(x - o.x) < o.sx / 2 + .55 && Math.abs(z - o.z) < o.sz / 2 + .55) return false;
    return true;
  }
  function botTryMove(b, ai, vx, vz, spd, dt) {
    const tryStep = (mx, mz) => { const nx = b.x + mx * dt, nz = b.z + mz * dt; if (Math.abs(nx) > MAP_X || Math.abs(nz) > MAP_Z) return false; if (!collides(nx, nz, b)) { b.x = nx; b.z = nz; return true; } return false; };
    if (tryStep(vx, vz)) { ai.stuck = Math.max(0, (ai.stuck || 0) - dt); return true; }
    if (tryStep(vx, 0) || tryStep(0, vz)) return true;
    ai.stuck = (ai.stuck || 0) + dt;
    const L = Math.hypot(vx, vz) || 1, side = ai.avoidSide || 1;
    const lx = -vz / L * spd, lz = vx / L * spd;
    if (tryStep(lx * side + vx * .2, lz * side + vz * .2)) return true;
    if (tryStep(-lx * side + vx * .2, -lz * side + vz * .2)) { ai.avoidSide = -side; return true; }
    return false;
  }

  // ---- pickups: authored on the red half, rotated for blue
  const crateProps = [], healthPacks = [];
  for (const [x, z] of [[-36, -33.5], [-20, -12.5], [14.5, -9.6], [-5.6, -30]]) crateProps.push({x, z}, {x: -x, z: -z});
  for (const [x, z] of [[-40.6, -11], [4.5, -38.2], [27.6, -15.8]]) healthPacks.push({x, z, amount: 35, timer: 0}, {x: -x, z: -z, amount: 35, timer: 0});
  const lowCover = boxes.filter(b => b.sy > .7 && b.sy < 1.6 && !b.stepCollider);

  function chooseSpawnPoint(team, id, slot = 0, flags = {}) {
    const base = {x: [0, 6, 2, -6][slot % 4] * (team === 'blue' ? 1 : -1), z: team === 'blue' ? SPAWN_Z : -SPAWN_Z, y: 1.68};
    if (id === 'base' || !FLAG_POS[id] || flags[id] !== team) return base;
    const f = FLAG_POS[id];
    for (let i = 0; i < 12; i++) { const a = (slot + i) * 2.399963, r = i < 8 ? 1.8 : 2.6, x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r, y = terrainHeight(x, z, .4) + 1.68; if (!collides(x, z, {y, eyeHeight: 1.68, crouch: false})) return {x, y, z}; }
    return base;
  }

  return {boxes, decor: layout.decor, terrain, colliders, crateProps, healthPacks, lowCover, destroyedMap, FLAG_POS, navGrid,
    terrainHeight, supportFloor, ceilingAbove, segmentAabb, shotWallHit, navRoute, nearestNav, walkLine, botTryMove, collides, overlaps, chooseSpawnPoint, applyMapDestroy, isDestroyed};
}

// ------------------------------------------------------------------ bots
// Shared tactical AI. ctx supplies: now (ms), rand(), actors (Map id->actor), flags, team helpers,
// fire(id, bot, dir{x,y,z}, from{x,y,z}), throwGrenade(id, bot, type, yaw, pitch) (optional),
// noise list [{x,z,team,t}] of recent gunshots, healthPacks.
const BOT_FOV = Math.cos(70 * Math.PI / 180);
function angleTo(b, x, z) { return Math.atan2(b.x - x, b.z - z); }
function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

function createBrain(index, rand) {
  return {think: 0, targetFlag: ['A', 'B', 'C'][index % 3], strafe: rand() < .5 ? -1 : 1, avoidSide: rand() < .5 ? -1 : 1, stuck: 0, lane: [-30, 0, 30][index % 3],
    route: null, routeFlag: '', nextRouteAt: 0, planT: 0, target: null, seenAt: 0, reactAt: 0, aimErr: .09, burst: 0, burstWait: 0, nextShot: 0,
    lastKnown: null, holdT: 0, retreat: false, nadeAt: 0, peekT: 0, skill: .78 + rand() * .2};
}

function stepBot(g, id, b, ai, ctx, dt) {
  const now = ctx.now, FP = g.FLAG_POS;
  const eye = {x: b.x, y: b.y - .1, z: b.z};
  ai.think -= dt; b.blinded = Math.max(0, (b.blinded || 0) - dt);
  const fwdX = -Math.sin(b.yaw), fwdZ = -Math.cos(b.yaw);
  // --- perception: vision cone, close-range awareness, hearing and damage reaction
  let enemy = null, ed = Infinity;
  if (!b.blinded) for (const [oid, o] of ctx.actors) {
    if (oid === id || !o.alive || o.team === b.team) continue;
    const dx = o.x - b.x, dz = o.z - b.z, d = Math.hypot(dx, dz);
    if (d > 60) continue;
    const facing = (dx * fwdX + dz * fwdZ) / (d || 1);
    if (d > 5 && facing < BOT_FOV && !(ai.target === oid && now - ai.seenAt < 1500)) continue;
    const head = {x: o.x, y: o.y - (o.crouch ? .15 : .1), z: o.z}, chest = {x: o.x, y: o.y - (o.crouch ? .55 : .75), z: o.z};
    if (ctx.lineBlocked(eye, head) && ctx.lineBlocked(eye, chest)) continue;
    const score = d - (ai.target === oid ? 6 : 0) - (o.hp < 40 ? 4 : 0);
    if (score < ed) { ed = score; enemy = o; enemy._id = oid; }
  }
  if (enemy) {
    ed = Math.hypot(enemy.x - b.x, enemy.z - b.z);
    if (ai.target !== enemy._id || now - ai.seenAt > 900) { ai.reactAt = now + (260 + ctx.rand() * 260) / ai.skill; ai.aimErr = .07 + ctx.rand() * .05; }
    ai.target = enemy._id; ai.seenAt = now; ai.lastKnown = {x: enemy.x, y: enemy.y, z: enemy.z, t: now};
  } else if (ai.lastKnown && now - ai.lastKnown.t > 7000) ai.lastKnown = null;
  if (!enemy && b.hurtBy && now - (b.hurtAt || 0) < 400) { const a = ctx.actors.get(b.hurtBy); if (a && a.alive) ai.lastKnown = {x: a.x, y: a.y, z: a.z, t: now}; }
  if (!enemy && !ai.lastKnown) for (const n of ctx.noise) if (n.team !== b.team && now - n.t < 1200 && Math.hypot(n.x - b.x, n.z - b.z) < 28) { ai.lastKnown = {x: n.x, y: b.y, z: n.z, t: now}; break; }

  // --- strategy: objective selection every few seconds
  ai.planT -= dt;
  if (ai.planT <= 0) {
    ai.planT = 3 + ctx.rand() * 2.5;
    let best = 'B', score = -Infinity;
    for (const flag of ['A', 'B', 'C']) {
      const f = FP[flag], owned = ctx.flags[flag] === b.team;
      let assigned = 0, pressure = 0;
      for (const [oid, o] of ctx.actors) { if (oid === id || !o.alive) continue; if (o.team === b.team && o.brain && o.brain.targetFlag === flag) assigned++; if (o.team !== b.team && Math.hypot(o.x - f.x, o.z - f.z) < 14) pressure++; }
      const value = (owned ? (pressure ? 30 : (b.skinIndex % 3 === 0 ? 8 : -14)) : 34) - assigned * 13 - Math.hypot(b.x - f.x, b.z - f.z) * .28 + ctx.rand() * 4;
      if (value > score) { score = value; best = flag; }
    }
    if (best !== ai.targetFlag) { ai.targetFlag = best; ai.route = null; }
  }
  // Low health: go heal (owned flag or health pack) when not under immediate fire.
  ai.retreat = b.hp < 38;
  let goal = FP[ai.targetFlag] || FP.B;
  if (ai.retreat) {
    let bestD = Infinity, heal = null;
    for (const p of ctx.healthPacks) if (!p.timer) { const d = Math.hypot(p.x - b.x, p.z - b.z); if (d < bestD && d < 26) { bestD = d; heal = p; } }
    for (const f of ['A', 'B', 'C']) if (ctx.flags[f] === b.team) { const d = Math.hypot(FP[f].x - b.x, FP[f].z - b.z); if (d < bestD) { bestD = d; heal = FP[f]; } }
    if (heal) goal = heal;
  }
  const goalKey = ai.retreat ? 'heal' + goal.x + ',' + goal.z : ai.targetFlag;
  if ((ai.routeFlag !== goalKey || !ai.route || (!ai.route.length && Math.hypot(b.x - goal.x, b.z - goal.z) > 2.5)) && now >= ai.nextRouteAt) {
    const avoid = [];
    for (const [oid, o] of ctx.actors) if (o.alive && o.team !== b.team && ai.retreat) avoid.push(o);
    ai.route = g.navRoute(b.x, b.z, goal.x, goal.z, ai.lane, avoid.length ? avoid : null);
    ai.routeFlag = goalKey; ai.nextRouteAt = now + 600;
  }
  while (ai.route && ai.route.length && Math.hypot(b.x - ai.route[0].x, b.z - ai.route[0].z) < 1.2) ai.route.shift();
  let gx = goal.x, gz = goal.z;
  if (ai.route && ai.route.length) { gx = ai.route[0].x; gz = ai.route[0].z; }
  else if (Math.hypot(b.x - goal.x, b.z - goal.z) < 3.5) {
    // On the objective: hold around it instead of standing on the exact centre.
    ai.holdT -= dt;
    if (ai.holdT <= 0 || !ai.holdSpot) { ai.holdT = 2.5 + ctx.rand() * 3; const a = ctx.rand() * Math.PI * 2; ai.holdSpot = {x: goal.x + Math.cos(a) * 2, z: goal.z + Math.sin(a) * 2}; }
    gx = ai.holdSpot.x; gz = ai.holdSpot.z;
  }

  // --- combat movement
  let speed = 4.6, wantCrouch = false, faceX = null, faceZ = null;
  if (enemy) {
    faceX = enemy.x; faceZ = enemy.z;
    const w = ctx.weaponOf ? ctx.weaponOf(b) : null, ideal = w && w.pellets ? 6 : w && w.scope ? 24 : 14;
    if (ai.retreat) { // break line of sight towards the route (already avoiding enemies)
      speed = 4.8;
    } else {
      const toE = Math.hypot(enemy.x - b.x, enemy.z - b.z) || 1, ex = (enemy.x - b.x) / toE, ez = (enemy.z - b.z) / toE;
      const sx = -ez * ai.strafe, sz = ex * ai.strafe;
      let along = toE > ideal + 5 ? .55 : toE < ideal - 4 ? -.5 : 0;
      // Strafe-stop-shoot rhythm like a human: move between bursts, stand still while firing.
      ai.peekT -= dt; if (ai.peekT <= 0) { ai.peekT = .45 + ctx.rand() * .6; ai.strafe *= ctx.rand() < .6 ? -1 : 1; }
      const firing = ai.burst > 0;
      gx = b.x + (ex * along + sx * (firing ? 0 : 1)) * 3; gz = b.z + (ez * along + sz * (firing ? 0 : 1)) * 3;
      speed = firing ? 0 : 3.6;
      // Crouch behind nearby low cover when the enemy is far.
      for (const o of g.lowCover) if (Math.hypot(o.x - b.x, o.z - b.z) < 2.6 && toE > 9) { wantCrouch = true; break; }
      if (wantCrouch) speed = firing ? 0 : 1.8;
    }
  } else if (ai.lastKnown) {
    faceX = ai.lastKnown.x; faceZ = ai.lastKnown.z;
    if (!ai.retreat && Math.hypot(ai.lastKnown.x - b.x, ai.lastKnown.z - b.z) < 22) {
      // Investigate the last known position with a pre-aimed approach.
      if (!ai.route || ai.routeFlag !== 'lk') { ai.route = g.navRoute(b.x, b.z, ai.lastKnown.x, ai.lastKnown.z, ai.lane); ai.routeFlag = 'lk'; }
      speed = 3.4;
    }
    if (ctx.throwGrenade && now > ai.nadeAt && ai.lastKnown && now - ai.lastKnown.t < 2500) {
      const d = Math.hypot(ai.lastKnown.x - b.x, ai.lastKnown.z - b.z);
      if (d > 8 && d < 20 && ctx.rand() < dt * .6) { ai.nadeAt = now + 14000 + ctx.rand() * 8000; const yaw = angleTo(b, ai.lastKnown.x, ai.lastKnown.z); ctx.throwGrenade(id, b, 0, yaw, Math.min(.6, .12 + d * .018)); }
    }
  }
  // Separation keeps teammates from stacking in doorways.
  let vx = 0, vz = 0;
  const dx = gx - b.x, dz = gz - b.z, L = Math.hypot(dx, dz);
  if (L > .15 && speed > 0) { vx = dx / L * speed; vz = dz / L * speed; }
  for (const [oid, o] of ctx.actors) { if (oid === id || !o.alive) continue; const sx = b.x - o.x, sz = b.z - o.z, d = Math.hypot(sx, sz); if (d < 1.6 && d > 1e-4) { vx += sx / d * (1.6 - d) * 3; vz += sz / d * (1.6 - d) * 3; } }
  b.crouch = wantCrouch; b.eyeHeight = b.crouch ? 1.10 : 1.68;
  const ox = b.x, oz = b.z;
  const sp = Math.hypot(vx, vz) * (b.crouch ? .55 : 1);
  if (sp > .05) g.botTryMove(b, ai, vx * (b.crouch ? .55 : 1), vz * (b.crouch ? .55 : 1), sp, dt);
  if ((ai.stuck || 0) > .8) { ai.stuck = 0; ai.route = null; ai.nextRouteAt = 0; ai.avoidSide *= -1; ai.lane = [-30, 0, 30][Math.floor(ctx.rand() * 3)]; }
  b.tvx = (b.x - ox) / Math.max(.001, dt); b.tvz = (b.z - oz) / Math.max(.001, dt);
  b.y = g.terrainHeight(b.x, b.z, (b.y || 1.68) - (b.eyeHeight || 1.68) + .4) + b.eyeHeight;

  // --- look: smooth turn with limited angular speed (no instant snaps)
  let desired = b.yaw, desiredPitch = 0;
  if (faceX != null) { desired = angleTo(b, faceX, faceZ); const tgtY = enemy ? enemy.y - .5 : b.y; desiredPitch = Math.atan2(tgtY - b.y, Math.hypot(faceX - b.x, faceZ - b.z) || 1); }
  else if (L > .3) desired = Math.atan2(-dx, -dz);
  const turn = wrap(desired - b.yaw), maxTurn = (enemy ? 7.5 : 4.5) * dt;
  b.yaw = wrap(b.yaw + Math.max(-maxTurn, Math.min(maxTurn, turn)));
  b.pitch = (b.pitch || 0) + (desiredPitch - (b.pitch || 0)) * Math.min(1, dt * 8);

  // --- shooting: reaction delay, aim error shrinking while tracking, burst control
  if (enemy && !b.blinded && now >= ai.reactAt && Math.abs(wrap(desired - b.yaw)) < .2) {
    ai.aimErr = Math.max(.012 / ai.skill, ai.aimErr - dt * .08);
    if (ai.burst <= 0 && now >= ai.burstWait) ai.burst = ed < 12 ? 5 + Math.floor(ctx.rand() * 4) : 3 + Math.floor(ctx.rand() * 2);
    if (ai.burst > 0 && now >= ai.nextShot) {
      const moving = Math.hypot(b.tvx, b.tvz) > .5, err = ai.aimErr * (moving ? 2.2 : 1) * (1 + Math.max(0, ed - 20) / 40);
      const headShot = ctx.rand() < .22 * ai.skill;
      const from = {x: b.x - Math.sin(b.yaw) * .45 + Math.cos(b.yaw) * .18, y: b.y - .32, z: b.z - Math.cos(b.yaw) * .45 - Math.sin(b.yaw) * .18};
      const ty = enemy.y - (headShot ? (enemy.crouch ? .12 : .08) : (enemy.crouch ? .5 : .7));
      let tx = enemy.x - from.x, tyy = ty - from.y, tz = enemy.z - from.z; const l = Math.hypot(tx, tyy, tz) || 1; tx /= l; tyy /= l; tz /= l;
      const a = ctx.rand() * Math.PI * 2, r = Math.sqrt(ctx.rand()) * err;
      const rx = Math.cos(b.yaw), rz = -Math.sin(b.yaw);
      tx += Math.cos(a) * r * rx; tz += Math.cos(a) * r * rz; tyy += Math.sin(a) * r;
      const l2 = Math.hypot(tx, tyy, tz) || 1;
      ctx.fire(id, b, {x: tx / l2, y: tyy / l2, z: tz / l2}, from);
      b.muzzle = .08; b.lastFireAt = now;
      ai.burst--; ai.nextShot = now + 110 + ctx.rand() * 30;
      if (ai.burst <= 0) ai.burstWait = now + (ed < 10 ? 160 : 320) + ctx.rand() * 260;
    }
  } else if (!enemy) { ai.burst = 0; }
  b.vx = b.tvx; b.vz = b.tvz;
  b.speed = Math.min(1, Math.hypot(b.tvx, b.tvz) / 5);
}

const api = {MAT, WEAPONS, BOT_WEAPON, FLAG_POS, SPAWN_Z, MAP_X, MAP_Z, segmentAabb, createGeometry, createBrain, stepBot};
root.MathfrontCore = api;
if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
