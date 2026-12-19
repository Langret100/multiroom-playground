// MATHFRONT shared core: map geometry, weapons, collision, navigation and bot AI.
// Loaded as a classic script in the browser and imported by the Cloudflare worker
// (cf-worker/src/authority/mathfront-map.mjs), so the server simulates the exact same map.
(function (root) {
'use strict';

const MAT = {ASPHALT: 0, STONE: 1, PLASTER: 2, WOOD: 3, CONCRETE: 4, METAL: 5, ROOF: 6, BLUE: 7, RED: 8, CLOTH: 9, WALK: 10, BRICK: 11, DARK: 12, LEAF: 13, GOLD: 14, OFFICE: 15, FLATS: 16, SHOP: 17, PAINT: 18};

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
const SPAWN_Z = 52, MAP_X = 43.1, MAP_Z = 57.1;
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
// "SKYLINE": original city district. One half (red side, z<=0) is authored and rotated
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
    if (doors) for (const s of [-1, 1]) deco(s < 0 ? x0 + .1 : x1 - .1, 1.6, z + .9, .12, 3.2, 1.6, MAT.METAL, {tint: [.5, .56, .62]});
  }
  function gateX(x, z0, z1, h = 4.4) {
    box(x, h + .45, (z0 + z1) / 2, 1.3, .9, z1 - z0 + 1.2, MAT.STONE);
    deco(x, h + 1.0, (z0 + z1) / 2, 1.5, .2, z1 - z0 + 1.4, MAT.CONCRETE);
  }
  // City building: facade texture on the walls, roof slab, shop fronts on the chosen faces.
  function building(x, z, w, d, h, mat, opts = {}) {
    box(x, h / 2, z, w, h, d, mat, opts.tint ? {tint: opts.tint} : undefined);
    deco(x, h + .2, z, w + .3, .4, d + .3, MAT.CONCRETE);
    for (const f of opts.shops || []) {
      const alongX = f === 'n' || f === 's', sign = f === 's' || f === 'e' ? 1 : -1, px = alongX ? x : x + sign * (w / 2 + .04), pz = alongX ? z + sign * (d / 2 + .04) : z;
      deco(px, 1.6, pz, alongX ? w - .3 : .08, 3.2, alongX ? .08 : d - .3, MAT.SHOP);
      const awn = opts.awning || [.82, .28, .22], n = Math.max(1, Math.floor((alongX ? w : d) / 4));
      for (let i = 0; i < n; i += 2) { const off = ((i + .5) / n - .5) * (alongX ? w : d); deco(alongX ? x + off : px + sign * .55, 3.0, alongX ? pz + sign * .55 : z + off, alongX ? 3 : 1.1, .07, alongX ? 1.1 : 3, MAT.CLOTH, {tint: awn, rx: alongX ? sign * .3 : 0, rz: alongX ? 0 : -sign * .3}); }
    }
    if (opts.roofGear !== false) { deco(x - w * .22, h + .9, z, 1.8, 1.1, 1.5, MAT.METAL, {tint: [.9, .92, .95]}); deco(x + w * .2, h + .75, z + d * .15, 1.3, .8, 1.3, MAT.METAL, {tint: [.8, .82, .85]}); }
  }
  const wheels = (x, z, len, wid, along) => { for (const a of [-1, 1]) for (const b of [-1, 1]) { const u = a * len * .31, v = b * (wid / 2 - .06); deco(x + (along === 'x' ? u : v), .32, z + (along === 'x' ? v : u), along === 'x' ? .62 : .16, .62, along === 'x' ? .16 : .62, MAT.ROOF); } };
  // Body and cabin are separate solids, so a car is a two-step obstacle that can be vaulted.
  function car(x, z, along, tint) {
    const size = (l, w) => along === 'x' ? [l, w] : [w, l], [bx, bz] = size(4.3, 1.85), [cx, cz] = size(2.2, 1.6), shift = .25, ox = along === 'x' ? shift : 0, oz = along === 'x' ? 0 : shift;
    box(x, .475, z, bx, .95, bz, MAT.PAINT, {tint}); box(x + ox, 1.2, z + oz, cx, .5, cz, MAT.PAINT, {tint});
    deco(x + ox, 1.2, z + oz, cx + .03, .36, cz + .03, MAT.ROOF, {tint: [.55, .68, .8]}); deco(x + ox, 1.46, z + oz, cx - .12, .05, cz - .12, MAT.PAINT, {tint});
    wheels(x, z, 4.3, 1.85, along);
    for (const a of [-1, 1]) for (const b of [-1, 1]) { const u = a * 2.16, v = b * .65; deco(x + (along === 'x' ? u : v), .62, z + (along === 'x' ? v : u), along === 'x' ? .05 : .36, .16, along === 'x' ? .36 : .05, MAT.PAINT, {tint: a < 0 ? [1, .97, .8] : [.9, .12, .1], emissive: true}); }
  }
  function van(x, z, along, tint, h = 2.1, len = 5) {
    const [bx, bz] = along === 'x' ? [len, 2] : [2, len];
    box(x, h / 2, z, bx, h, bz, MAT.PAINT, {tint}); wheels(x, z, len, 2.06, along);
    const u = -len / 2; deco(x + (along === 'x' ? u : 0), h * .7, z + (along === 'x' ? 0 : u), along === 'x' ? .05 : 1.7, h * .3, along === 'x' ? 1.7 : .05, MAT.ROOF, {tint: [.55, .68, .8]});
    deco(x, h * .42, z, bx + .03, .12, bz + .03, MAT.PAINT, {tint: [.95, .95, .95]});
  }
  function bus(x, z, tint) {
    box(x, 1.55, z, 10, 3.1, 2.4, MAT.PAINT, {tint}); wheels(x, z, 10, 2.46, 'x');
    deco(x, 2.1, z, 9.4, .95, 2.45, MAT.ROOF, {tint: [.55, .68, .8]}); deco(x, 2.1, z, 10.05, .95, 2, MAT.ROOF, {tint: [.55, .68, .8]});
    for (let i = -3; i <= 3; i++) deco(x + i * 1.35, 2.1, z, .1, 1, 2.48, MAT.PAINT, {tint}); deco(x, .95, z, 10.04, .16, 2.44, MAT.PAINT, {tint: [.96, .96, .94]});
  }
  function container(x, z, along, tint) { const [bx, bz] = along === 'x' ? [6, 2.4] : [2.4, 6]; box(x, 1.3, z, bx, 2.6, bz, MAT.METAL, {tint}); for (const a of [-1, 1]) for (const b of [-1, 1]) deco(x + a * (bx / 2 - .06), 1.3, z + b * (bz / 2 - .06), .16, 2.64, .16, MAT.PAINT, {tint: tint.map(c => c * .7)}); }
  function dumpster(x, z, along = 'x') { const [bx, bz] = along === 'x' ? [2, 1.2] : [1.2, 2]; box(x, .625, z, bx, 1.25, bz, MAT.PAINT, {tint: [.18, .42, .3]}); deco(x, 1.27, z, bx + .06, .07, bz + .06, MAT.ROOF); }
  function lamp(x, z, dx = 0, dz = 0) { decor.push({type: 'cyl', x, y: 2.8, z, sx: .16, sy: 5.6, sz: .16, mat: MAT.PAINT, tint: [.28, .3, .33]}); deco(x + dx * .8, 5.6, z + dz * .8, Math.abs(dx) * 1.7 + .12, .1, Math.abs(dz) * 1.7 + .12, MAT.PAINT, {tint: [.28, .3, .33]}); deco(x + dx * 1.4, 5.52, z + dz * 1.4, .5, .07, .5, MAT.PAINT, {tint: [1, .96, .82], emissive: true}); }
  function tree(x, z, h = 5) {
    decor.push({type: 'cyl', x, y: h * .3, z, sx: .3, sy: h * .6, sz: .3, mat: MAT.WOOD, tint: [.6, .5, .42]}); deco(x, .03, z, 1.5, .06, 1.5, MAT.ROOF, {tint: [.5, .42, .34]});
    for (const [dx, dy, dz, r] of [[0, .72, 0, 2.1], [.55, .6, .4, 1.5], [-.6, .64, -.35, 1.6], [.1, .9, -.2, 1.4]]) deco(x + dx, h * dy, z + dz, r, r * .8, r, MAT.LEAF, {ry: dx * 3 + .4});
  }
  const line = (x, z, sx, sz, tint = [.93, .93, .9]) => deco(x, .022, z, sx, .02, sz, MAT.PAINT, {tint});
  const crosswalk = (x, z, w, along = 'x') => { for (let i = 0; i < Math.floor(w / .9); i++) { const o = -w / 2 + .45 + i * .9; along === 'x' ? line(x + o, z, .45, 2.4) : line(x, z + o, 2.4, .45); } };
  const lane = (x, z0, z1) => { for (let z = z0; z < z1; z += 3.2) line(x, z + .8, .14, 1.6, [.95, .8, .3]); };
  const walk = (x, z, sx, sz) => deco(x, .016, z, sx, .03, sz, MAT.WALK);
  const sign = (x, y, z, sx, sy, sz, tint) => deco(x, y, z, sx, sy, sz, MAT.PAINT, {tint, emissive: true});
  function crate(x, z, s = 1.2, stack = 1, extra) { for (let i = 0; i < stack; i++) box(x, s / 2 + i * s, z, s, s, s, MAT.WOOD, Object.assign({crate: true, ry: 0}, extra)); }
  function barrel(x, z) { box(x, .55, z, .9, 1.1, .9, MAT.METAL, {shape: 'cyl', tint: [.55, .32, .22]}); }
  function combatHouse(x, z, side) {
    const w = 13, d = 17, roof = 5.1;
    for (const s of [-1, 1]) { for (const dx of [-4.1, 4.1]) box(x + dx, 2.4, z + s * d / 2, 4.8, 4.8, .4, MAT.PLASTER); box(x, 3.6, z + s * d / 2, 3.5, 2.4, .4, MAT.PLASTER); }
    for (const s of [-1, 1]) { box(x + s * w / 2, .6, z, .4, 1.2, d, MAT.BRICK); box(x + s * w / 2, 3.6, z, .4, 2.4, d, MAT.PLASTER); for (const dz of [-7, -2, 3, 7]) box(x + s * w / 2, 1.8, z + dz, .4, 1.2, 1.2, MAT.PLASTER); }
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

  // --- boundary: building fronts line the long sides and the spawn ends
  const WEST = [[-57.4, -46, 9, MAT.BRICK], [-46, -34, 12, MAT.OFFICE], [-34, -23, 9.6, MAT.FLATS, [1, .9, .78]], [-23, -11.5, 12.8, MAT.BRICK], [-11.5, 0, 9.6, MAT.FLATS]];
  for (const sx of [-1, 1]) WEST.forEach(([z0, z1, h, mat, tint], i) => {
    const k = sx > 0 ? (i + 2) % WEST.length : i, m = WEST[k]; box(sx * 44.1, m[2] / 2, (z0 + z1) / 2, 1.2, m[2], z1 - z0, m[3], m[4] ? {tint: m[4]} : undefined);
    deco(sx * 44.1, m[2] + .2, (z0 + z1) / 2, 1.6, .4, z1 - z0 + .1, MAT.CONCRETE);
    if (i % 2) deco(sx * 43.47, 1.6, (z0 + z1) / 2, .06, 3.2, z1 - z0 - .6, MAT.SHOP); else if (m[3] === MAT.BRICK) for (let z = z0 + 2; z < z1 - 1; z += 3) for (const y of [2, 5, 8]) if (y < h) { deco(sx * 43.48, y, z, .06, 1.6, 1.3, MAT.DARK); deco(sx * 43.44, y - .88, z, .16, .12, 1.5, MAT.CONCRETE); }
  });
  for (const [x0, x1, h, mat, tint] of [[-44.7, -24, 9.6, MAT.FLATS], [-24, 0, 12.8, MAT.OFFICE], [0, 22, 9.6, MAT.BRICK], [22, 44.7, 12.8, MAT.FLATS, [.86, .92, 1]]]) { box((x0 + x1) / 2, h / 2, -58.1, x1 - x0, h, 1.2, mat, tint ? {tint} : undefined); deco((x0 + x1) / 2, h + .2, -58.1, x1 - x0 + .1, .4, 1.6, MAT.CONCRETE); }
  // --- red spawn: bus depot behind the concrete barrier wall
  capped(wallZ(-42, -43.5, -37, 4.4, MAT.CONCRETE)); capped(wallZ(-42, -31, -3, 4.4, MAT.CONCRETE)); capped(wallZ(-42, 3, 13, 4.4, MAT.CONCRETE)); capped(wallZ(-42, 19, 43.5, 4.4, MAT.CONCRETE));
  gateZ(-42, -37, -31, 4.4, true); gateZ(-42, -3, 3, 4.4); gateZ(-42, 13, 19, 4.4, true);
  bus(-23, -46.6, [.86, .24, .2]); van(-22, -55, 'x', [.9, .9, .92]); car(22, -54.6, 'x', [.2, .34, .62]);
  for (const x of [-14, -8, 8, 14]) deco(x, 3.2, -41.35, 2.2, 2.6, .06, MAT.RED, {team: 'red'});
  for (let x = -18; x <= 18; x += 3.6) line(x, -54.6, .12, 4.6);
  crate(-30, -52, 1.3, 2); crate(-28.6, -52.2, 1.3, 1); crate(30, -50, 1.3, 2); crate(31.5, -49.6, 1.1, 1); dumpster(-38.5, -46);
  building(-37, -53.5, 12, 7, 6.4, MAT.BRICK, {shops: ['e']}); building(37, -54, 12, 6, 9.6, MAT.FLATS, {shops: ['w']});
  lamp(-15, -56.8, 0, 1); lamp(12, -50.5, 0, -1);

  // --- west avenue (x -43.5..-30.7): cars to vault, long facades for wall runs
  capped(wallX(-30.1, -41.4, -31, 4.6, MAT.BRICK)); capped(wallX(-30.1, -25, -21, 4.6, MAT.BRICK)); box(-30.1, 1.05, -19, 1.2, 2.1, 4, MAT.CONCRETE, {tint: [.95, .8, .3]}); capped(wallX(-30.1, -17, -12, 4.6, MAT.BRICK));
  capped(wallZ(-28, -43.5, -39, 4.6, MAT.BRICK)); capped(wallZ(-28, -33, -30.7, 4.6, MAT.BRICK)); gateZ(-28, -39, -33, 4.6, true);
  car(-40.2, -37.5, 'z', [.82, .16, .14]); car(-33.2, -22, 'z', [.93, .74, .16]); van(-41.4, -18.5, 'z', [.3, .5, .72]); car(-35.6, -9.6, 'z', [.86, .88, .9]);
  box(-37, .5, -15.2, 3.2, 1, .7, MAT.CONCRETE); dumpster(-42.2, -31, 'z');
  walk(-42.6, -35, 1.8, 13); walk(-31.5, -20, 1.6, 16); walk(-42.6, -14, 1.8, 28); lane(-36.9, -41, -29); lane(-36.9, -26, -4); crosswalk(-36.9, -2.2, 12);
  lamp(-31.3, -14, -1, 0); lamp(-42.9, -24.5, 1, 0); lamp(-31.3, -34, -1, 0); tree(-42.4, -8, 5.2);
  // --- office with a usable roof, between the avenue and the main street
  combatHouse(-17, -26, -1);
  // --- roof route: dumpster -> shop roof -> footbridge over the plaza -> container
  box(-16.5, 1.55, -10.4, 6, 3.1, 4, MAT.BRICK); deco(-16.5, 1.6, -8.36, 5.7, 3.2, .06, MAT.SHOP); deco(-16.5, 3.04, -7.9, 5.4, .07, 1, MAT.CLOTH, {tint: [.2, .5, .62], rx: .3}); deco(-18.3, 3.45, -11.4, 1.4, .7, 1.2, MAT.METAL);
  dumpster(-20.7, -9.6, 'z'); box(-25, .5, -15.5, 2.6, 1, .7, MAT.CONCRETE); barrel(-12.3, -12.6); tree(-27.6, -11.5, 5);
  box(0, 4.5, -8.6, 25.6, .5, 2.4, MAT.CONCRETE); for (const s of [-1, 1]) { box(0, 5.05, -8.6 + s * 1.12, 25.6, .6, .14, MAT.METAL, {tint: [.75, .8, .86]}); sign(0, 4.5, -8.6 + s * 1.23, 25.4, .1, .04, [.35, .8, 1]); }
  for (const x of [-12, -6, 6, 12]) box(x, 2.12, -8.6, .9, 4.25, .9, MAT.CONCRETE);
  container(16.5, -10.5, 'x', [.85, .42, .2]); crate(20.3, -10.5, 1.2, 1);
  // --- main street and the underpass gate
  capped(wallZ(-15, -10.5, -2, 4.2, MAT.BRICK)); capped(wallZ(-15, 2, 8.5, 4.2, MAT.BRICK)); gateZ(-15, -2, 2, 4.0, true);
  car(4.6, -33.6, 'z', [.93, .74, .16]); car(-4.6, -22.5, 'z', [.24, .44, .76]); dumpster(-8.9, -38.4); box(1.2, .5, -27.4, 3, 1, .7, MAT.CONCRETE);
  walk(-8.7, -28, 2.6, 25); walk(7, -28, 1.8, 25); lane(0, -41, -17); crosswalk(0, -12.4, 9); lamp(7.3, -20, -1, 0); lamp(-8.3, -31, 1, 0);
  // --- C site: car park court (flag 19,-29) with a vault window from the main street
  capped(wallX(8.5, -41.4, -33, 4.4, MAT.BRICK)); capped(wallX(8.5, -29, -26, 4.4, MAT.BRICK)); box(8.5, .55, -31, 1.2, 1.1, 4, MAT.CONCRETE, {tint: [.95, .8, .3]}); box(8.5, 3.75, -31, 1.2, 1.3, 4, MAT.BRICK); cap({x: 8.5, y: 2.2, z: -31, sx: 1.2, sy: 4.4, sz: 4});
  capped(wallX(8.5, -22, -18.6, 4.4, MAT.BRICK)); gateX(8.5, -26, -22, 4.0);
  capped(wallZ(-18, 8.5, 15, 4.4, MAT.BRICK)); capped(wallZ(-18, 21, 23, 4.4, MAT.BRICK)); box(25, 1.05, -18, 4, 2.1, 1.2, MAT.CONCRETE, {tint: [.95, .8, .3]}); capped(wallZ(-18, 27, 30.9, 4.4, MAT.BRICK)); gateZ(-18, 15, 21, 4.0);
  building(37.2, -29.7, 12.6, 22.6, 12.8, MAT.OFFICE, {shops: ['w']});
  container(13.4, -38.6, 'x', [.2, .45, .6]); crate(17.4, -38.6, 1.3, 1); car(27.8, -35.6, 'z', [.24, .26, .3]); crate(24.4, -38.8, 1.3, 2);
  box(26.2, .55, -22.4, 4, 1.1, .8, MAT.CONCRETE); box(11.8, .55, -21.8, 1.4, 1.1, 2.4, MAT.CONCRETE); barrel(29.5, -39.8); barrel(10, -35.6);
  deco(19, .02, -29, 9, .04, 9, MAT.CONCRETE, {tint: [.92, .94, .98]}); for (let x = 12.5; x <= 27; x += 2.9) line(x, -38.6, .12, 4.4);
  lamp(29.8, -27, -1, 0); tree(10.4, -24, 4.6);
  // --- shopping street south of C (x 8..30, z -18..-8)
  building(37.2, -13, 12.6, 9.6, 9.6, MAT.FLATS, {shops: ['w', 's'], awning: [.25, .45, .7]});
  for (const [x, z, t] of [[11.8, -15.4, [.85, .3, .25]], [24.6, -12.4, [.9, .75, .3]]]) { box(x, .5, z, 3, 1, 1.4, MAT.WOOD, {crate: true}); deco(x, 2.5, z, 3.6, .06, 2.6, MAT.CLOTH, {tint: t, rx: .15}); for (const s of [-1, 1]) deco(x + s * 1.7, 1.25, z - 1.1, .1, 2.5, .1, MAT.METAL); }
  barrel(26.6, -9.6); walk(30.1, -13, 1.6, 9.6); lamp(29.6, -8.6, -1, 0);
  // --- central plaza (flag 0,0)
  building(-24, 0, 10, 8, 9.6, MAT.OFFICE, {shops: ['n', 'e', 'w'], awning: [.95, .75, .25]});
  box(-8.5, .55, -4.6, 3, 1.1, 1, MAT.CONCRETE); box(9, .55, -3.4, 1, 1.1, 3, MAT.CONCRETE); deco(-8.5, 1.25, -4.6, 2.7, .4, .7, MAT.LEAF); deco(9, 1.25, -3.4, .7, .4, 2.7, MAT.LEAF);
  van(36.2, -3.4, 'x', [.88, .5, .16]); barrel(17, -5.5); crate(-35.9, -5.2, 1.1, 1); walk(0, -5.2, 15, 1.4); walk(-16.8, -2.4, 3, 4.8);
  deco(0, .02, 0, 8, .04, 8, MAT.CONCRETE, {tint: [.92, .94, .98]}); tree(-15.6, -3.4, 5.4); tree(14.2, -2.6, 5); lamp(-12.6, -5.4, 1, 0);
  // --- skyline (render only, beyond the boundary)
  for (let i = 0; i < 6; i++) { const z = -54 + i * 10, h = 19.2 + (i * 37 % 5) * 6.4; deco(-58 - (i % 2) * 6, h / 2, z, 14, h, 9, i % 2 ? MAT.FLATS : MAT.OFFICE, {tint: [.86, .9, .96], far: true}); deco(58 + (i % 3) * 4, h / 2 + 3.2, z + 3, 14, h + 6.4, 9, i % 2 ? MAT.OFFICE : MAT.FLATS, {tint: [.84, .88, .95], far: true}); }
  for (let i = 0; i < 8; i++) { const x = -42 + i * 12, h = 19.2 + (i * 53 % 5) * 6.4; deco(x, h / 2, -72 - (i % 2) * 7, 10, h, 12, i % 2 ? MAT.OFFICE : MAT.FLATS, {tint: [.86, .9, .96], far: true}); }

  // ---- rotate the authored half
  const rot = o => Object.assign({}, o, {x: -o.x, z: -o.z, ry: (o.ry || 0) + Math.PI, team: o.team === 'red' ? 'blue' : o.team === 'blue' ? 'red' : o.team, mat: o.mat === MAT.RED ? MAT.BLUE : o.mat});
  const mirror = list => { const out = []; for (const o of list) { out.push(o); if (Math.abs(o.x) > 1e-6 || Math.abs(o.z) > 1e-6) out.push(rot(o)); } return out; };
  return {solids: mirror(solids), decor: mirror(decor), terrain: mirror(terrain)};
}

function createGeometry() {
  const layout = buildLayout();
  const colliders = [], boxes = [];
  for (const b of layout.solids) { boxes.push(b); colliders.push(b); }
  const terrain = layout.terrain;
  for (const t of terrain) if (t.stair) { const s = {x: t.x, y: t.h / 2, z: t.z, sx: t.sx, sy: t.h, sz: t.sz, mat: t.mat ?? MAT.STONE, solid: true, stepCollider: true}; boxes.push(s); colliders.push(s); }
  // Invisible boundary planes stop anything leaving the playable area.
  for (const x of [-44, 44]) colliders.push({x, y: 0, z: 0, sx: 1, sy: 2000, sz: 118, boundary: true});
  for (const z of [-58, 58]) colliders.push({x: 0, y: 0, z, sx: 90, sy: 2000, sz: 1, boundary: true});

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

  function terrainHeight(x, z, maxHeight = Infinity) {
    let h = 0;
    for (const t of query(terrainGrid, x, z, x, z, scratch2)) if (Math.abs(x - t.x) <= t.sx / 2 && Math.abs(z - t.z) <= t.sz / 2 && t.h <= maxHeight && t.h > h) h = t.h;
    return h;
  }
  const overlaps = (x, z, b, r = .38) => x + r > b.x - b.sx / 2 && x - r < b.x + b.sx / 2 && z + r > b.z - b.sz / 2 && z - r < b.z + b.sz / 2;
  function collides(x, z, entity) {
    const feet = entity.y - (entity.eyeHeight || 1.68), top = feet + (entity.crouch ? 1.33 : 1.92);
    for (const b of query(colliderGrid, x - .5, z - .5, x + .5, z + .5, scratch, true)) if (overlaps(x, z, b, b.stepCollider ? .18 : .38) && top > b.y - b.sy / 2 + .03 && feet < b.y + b.sy / 2 - .03) return true;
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
  // Ledge to climb or vault onto: something ahead in direction (dx,dz) whose top is between lo and hi
  // above the feet, with standing room on it and clear air on the way up.
  function ledge(x, z, feet, dx, dz, lo, hi) {
    for (const d of [.5, .72]) {
      const px = x + dx * d, pz = z + dz * d; if (!collides(px, pz, {y: feet + 1.68, eyeHeight: 1.68, crouch: true}) && d < .7) continue;
      const top = supportFloor(px + dx * .12, pz + dz * .12, feet + hi, .12), rise = top - feet; if (rise < lo) continue;
      const tx = x + dx * (d + .3), tz = z + dz * (d + .3), body = {y: top + 1.7, eyeHeight: 1.68, crouch: false};
      if (Math.abs(tx) > MAP_X || Math.abs(tz) > MAP_Z || collides(tx, tz, body) || collides(x + dx * (d + .3) / 2, z + dz * (d + .3) / 2, body) || ceilingAbove(x, z, feet + 1.3) < top + 1.95) continue;
      return {x: tx, z: tz, top, rise};
    }
    return null;
  }
  // Flat wall beside a runner moving along (dx,dz), or straight ahead: face normal, gap to the body centre and the side (1 = right).
  function wallBeside(x, z, feet, dx, dz, range = .66, ahead = false) {
    let best = null;
    for (const b of query(colliderGrid, x - 1.2, z - 1.2, x + 1.2, z + 1.2, scratch, false)) {
      if (b.stepCollider || b.shape === 'cyl' || b.y - b.sy / 2 > feet + .35 || b.y + b.sy / 2 < feet + 1.5) continue;
      const ox = x - b.x, oz = z - b.z, gx = Math.abs(ox) - b.sx / 2, gz = Math.abs(oz) - b.sz / 2;
      let nx = 0, nz = 0, gap; if (gx > 0 && gz < .02) { nx = Math.sign(ox); gap = gx; } else if (gz > 0 && gx < .02) { nz = Math.sign(oz); gap = gz; } else continue;
      if (gap > range || best && gap >= best.gap || (ahead ? dx * nx + dz * nz > -.8 : Math.abs(dx * nx + dz * nz) > .75)) continue;
      best = {nx, nz, gap, side: nx * dz - nz * dx > 0 ? 1 : -1};
    }
    return best;
  }
  function shotWallHit(q, x, y, z) {
    let best = {type: 'none', t: 1.01};
    for (const o of query(colliderGrid, q.x - .1, q.z - .1, x + .1, z + .1, scratch, true)) {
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

  // Grenade flight, shared by the server and the client preview so both bounce identically.
  function stepGrenade(p, dt, onBounce) {
    const n = Math.max(1, Math.ceil(Math.hypot(p.vx, p.vy, p.vz) * dt / .12)), s = dt / n;
    for (let j = 0; j < n; j++) {
      p.vy -= 14 * s;
      for (const axis of ['x', 'y', 'z']) {
        const v = 'v' + axis, old = p[axis]; p[axis] += p[v] * s;
        if (axis === 'y') { const floor = supportFloor(p.x, p.z, p.y + .15, .1); if (p.y < floor + .13) { if (onBounce && p.vy < -2) onBounce(p); p.y = floor + .13; p.vy = Math.abs(p.vy) * .42; p.vx *= .74; p.vz *= .74; continue; } }
        let hit = Math.abs(p.x) > 43.4 || Math.abs(p.z) > 57.4;
        if (!hit) for (const b of query(colliderGrid, p.x - .13, p.z - .13, p.x + .13, p.z + .13, scratch, false)) if (overlaps(p.x, p.z, b, .13) && Math.abs(p.y - b.y) < b.sy / 2 + .1) { hit = true; break; }
        if (hit) { p[axis] = old; p[v] *= -.46; }
      }
    }
  }

  // ---- navigation grid (2 m)
  function walkable(x, z, m) {
    for (const o of query(colliderGrid, x - .7, z - .7, x + .7, z + .7, scratch, false)) if (o.y - o.sy / 2 < 1.92 && Math.abs(x - o.x) < o.sx / 2 + m && Math.abs(z - o.z) < o.sz / 2 + m) return false;
    return true;
  }
  const NAV = 2, navGrid = new Map(), navKey = (x, z) => x * 1000 + z;
  for (let x = -21; x <= 21; x++) for (let z = -28; z <= 28; z++) {
    const wx = x * NAV, wz = z * NAV;
    if (walkable(wx, wz, .65)) navGrid.set(navKey(x, z), {x: wx, z: wz, ix: x, iz: z});
  }
  function nearestNav(x, z) {
    const ix = Math.round(x / NAV), iz = Math.round(z / NAV);
    for (let r = 0; r < 6; r++) { let best = null, bd = Infinity; for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) { if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue; const n = navGrid.get(navKey(ix + dx, iz + dz)); if (!n) continue; const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n; } } if (best) return best; }
    return null;
  }
  // Vault links: straight hops over obstacles up to 2.2 m, so bots take the same shortcuts as players.
  const vaults = new Map();
  for (const n of navGrid.values()) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const k of [2, 3]) {
    const m = navGrid.get(navKey(n.ix + dx * k, n.iz + dz * k)); if (!m) continue;
    let open = false; for (let i = 1; i < k; i++) if (navGrid.has(navKey(n.ix + dx * i, n.iz + dz * i))) open = true; if (open) continue;
    const len = k * NAV, cx = (n.x + m.x) / 2, cz = (n.z + m.z) / 2, hits = []; let ok = true, top = 0, a = len, b = 0;
    for (const o of query(colliderGrid, Math.min(n.x, m.x) - .5, Math.min(n.z, m.z) - .5, Math.max(n.x, m.x) + .5, Math.max(n.z, m.z) + .5, scratch, false)) {
      if (Math.abs(o.x - cx) >= o.sx / 2 + (dx ? len / 2 : .42) || Math.abs(o.z - cz) >= o.sz / 2 + (dz ? len / 2 : .42)) continue;
      hits.push(o); if (o.stepCollider) ok = false;
    }
    for (const o of hits) { if (o.y - o.sy / 2 > 1.5) continue; top = Math.max(top, o.y + o.sy / 2); const mid = (o.x - n.x) * dx + (o.z - n.z) * dz, half = (dx ? o.sx : o.sz) / 2 + .42; a = Math.min(a, mid - half); b = Math.max(b, mid + half); }
    if (!ok || top < .5 || top > 2.2 || a < .3 || b > len - .3 || hits.some(o => o.y - o.sy / 2 > 1.5 && o.y - o.sy / 2 < top + 1.95)) continue;
    const key = navKey(n.ix, n.iz); if (!vaults.has(key)) vaults.set(key, []); vaults.get(key).push({to: m, hop: {x0: n.x, z0: n.z, dx, dz, len, top, a, b}});
  }
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  function navRoute(x, z, gx, gz, lane = 0, avoid = null) {
    const s = nearestNav(x, z), g = nearestNav(gx, gz);
    if (!s || !g) return [];
    const heap = [], cost = new Map(), parent = new Map(), closed = new Set(), hopTo = new Map();
    const push = (n, f) => { let i = heap.length; heap.push(null); while (i) { const p = (i - 1) >> 1; if (heap[p].f <= f) break; heap[i] = heap[p]; i = p; } heap[i] = {n, f}; };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1].f < heap[c].f) c++; if (heap[c].f >= last.f) break; heap[i] = heap[c]; i = c; } heap[i] = last; } return top.n; };
    const relax = (n, m, c, hop) => { const mk = navKey(m.ix, m.iz); if (closed.has(mk) || c >= (cost.get(mk) ?? Infinity)) return; cost.set(mk, c); parent.set(mk, n); if (hop) hopTo.set(mk, hop); else hopTo.delete(mk); push(m, c + Math.hypot(m.x - g.x, m.z - g.z)); };
    cost.set(navKey(s.ix, s.iz), 0); push(s, 0);
    while (heap.length) {
      const n = pop(), k = navKey(n.ix, n.iz); if (n === g) break;
      if (closed.has(k)) continue; closed.add(k); const base = cost.get(k);
      for (const [dx, dz] of DIRS) {
        const m = navGrid.get(navKey(n.ix + dx, n.iz + dz)); if (!m) continue;
        if (dx && dz && (!navGrid.has(navKey(n.ix + dx, n.iz)) || !navGrid.has(navKey(n.ix, n.iz + dz)))) continue;
        let c = base + Math.hypot(dx, dz) * NAV + Math.abs(m.x - lane) * .1;
        if (avoid) for (const a of avoid) { const d = Math.hypot(m.x - a.x, m.z - a.z); if (d < 9) c += (9 - d) * 1.4; }
        relax(n, m, c);
      }
      for (const v of vaults.get(k) || []) relax(n, v.to, base + v.hop.len + .8 + v.hop.top * 1.2 + Math.abs(v.to.x - lane) * .1, v.hop);
    }
    if (!parent.has(navKey(g.ix, g.iz))) return [];
    const route = [];
    for (let n = g; n && n !== s; n = parent.get(navKey(n.ix, n.iz))) route.push({x: n.x, z: n.z, hop: hopTo.get(navKey(n.ix, n.iz))});
    route.reverse();
    // String-pull: drop waypoints that are directly reachable to keep bot movement natural.
    const pulled = [];
    let from = {x, z};
    for (let i = 0; i < route.length; i++) {
      if (route[i].hop) { pulled.push({x: route[i].hop.x0, z: route[i].hop.z0, hop: route[i].hop}); from = route[i]; continue; }
      let j = i;
      while (j + 1 < route.length && walkLine(from.x, from.z, route[j + 1].x, route[j + 1].z)) j++;
      pulled.push({x: route[j].x, z: route[j].z}); from = route[j]; i = j;
    }
    return pulled;
  }
  function walkLine(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), steps = Math.ceil(d / .8);
    for (let i = 1; i <= steps; i++) { const t = i / steps; if (!walkable(ax + (bx - ax) * t, az + (bz - az) * t, .55)) return false; }
    return true;
  }
  function botTryMove(b, ai, vx, vz, spd, dt) {
    const tryStep = (mx, mz) => { const nx = b.x + mx * dt, nz = b.z + mz * dt; if (Math.abs(nx) > MAP_X || Math.abs(nz) > MAP_Z) return false; if (!collides(nx, nz, b)) { b.x = nx; b.z = nz; return true; } return false; };
    if (tryStep(vx, vz)) { ai.stuck = Math.max(0, (ai.stuck || 0) - dt); return true; }
    // Sliding along a wall only counts as progress when it really moves.
    if (tryStep(vx, 0)) { if (Math.abs(vx) < spd * .3) ai.stuck = (ai.stuck || 0) + dt; return true; }
    if (tryStep(0, vz)) { if (Math.abs(vz) < spd * .3) ai.stuck = (ai.stuck || 0) + dt; return true; }
    ai.stuck = (ai.stuck || 0) + dt;
    const L = Math.hypot(vx, vz) || 1, side = ai.avoidSide || 1;
    const lx = -vz / L * spd, lz = vx / L * spd;
    if (tryStep(lx * side + vx * .2, lz * side + vz * .2)) return true;
    if (tryStep(-lx * side + vx * .2, -lz * side + vz * .2)) { ai.avoidSide = -side; return true; }
    return false;
  }

  // ---- pickups: authored on the red half, rotated for blue
  const crateProps = [], healthPacks = [];
  for (const [x, z] of [[-36, -33.5], [-22.6, -13.2], [10, -11.6], [-5.6, -30]]) crateProps.push({x, z}, {x: -x, z: -z});
  for (const [x, z] of [[-40.4, -11.6], [4.5, -38.2], [28.6, -15.4]]) healthPacks.push({x, z, amount: 35, timer: 0}, {x: -x, z: -z, amount: 35, timer: 0});
  const lowCover = boxes.filter(b => b.sy > .7 && b.sy < 1.6 && !b.stepCollider);

  // Of 16 directions, the one with the longest clear view, preferring the enemy half.
  function openYaw(x, y, z, side) {
    let best = 0, top = -1;
    for (let i = 0; i < 16; i++) { const yaw = i / 16 * Math.PI * 2, dx = -Math.sin(yaw), dz = -Math.cos(yaw), v = Math.min(25, shotWallHit({x, y, z}, x + dx * 40, y, z + dz * 40).t * 40) - dz * side * 8; if (v > top) { top = v; best = yaw; } }
    return best;
  }
  function chooseSpawnPoint(team, id, slot = 0, flags = {}) {
    const side = team === 'blue' ? 1 : -1, bx = [14, 16, 18, 20][slot % 4] * side, base = {x: bx, y: 1.68, z: SPAWN_Z * side, yaw: Math.atan2(bx + 4 * side, (SPAWN_Z - 42) * side)};
    if (id === 'base' || !FLAG_POS[id] || flags[id] !== team) return base;
    const f = FLAG_POS[id];
    for (let i = 0; i < 12; i++) { const a = (slot + i) * 2.399963, r = i < 8 ? 1.8 : 2.6, x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r, y = terrainHeight(x, z, .4) + 1.68; if (!collides(x, z, {y, eyeHeight: 1.68, crouch: false})) return {x, y, z, yaw: openYaw(x, y, z, side)}; }
    return base;
  }

  return {boxes, decor: layout.decor, terrain, colliders, crateProps, healthPacks, lowCover, FLAG_POS, navGrid,
    terrainHeight, supportFloor, ceilingAbove, ledge, wallBeside, vaults, segmentAabb, shotWallHit, navRoute, nearestNav, botTryMove, collides, stepGrenade, chooseSpawnPoint};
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
  let lost = !enemy && !ai.retreat ? ai.lastKnown : null;
  if (lost) { const d = Math.hypot(lost.x - b.x, lost.z - b.z); if (d < 3) lost = ai.lastKnown = null; else if (d < 10) goal = lost; else lost = null; }
  const goalKey = ai.retreat ? 'heal' + goal.x + ',' + goal.z : lost ? 'lk' : ai.targetFlag;
  if ((!enemy || ai.retreat) && (ai.routeFlag !== goalKey || !ai.route || (!ai.route.length && Math.hypot(b.x - goal.x, b.z - goal.z) > 2.5)) && now >= ai.nextRouteAt) {
    const avoid = [];
    for (const [oid, o] of ctx.actors) if (o.alive && o.team !== b.team && ai.retreat) avoid.push(o);
    ai.route = g.navRoute(b.x, b.z, goal.x, goal.z, ai.lane, avoid.length ? avoid : null);
    ai.routeFlag = goalKey; ai.nextRouteAt = now + 600;
  }
  while (ai.route && ai.route.length) {
    const r = ai.route[0], d = Math.hypot(b.x - r.x, b.z - r.z);
    if (r.hop) { if (d < .6 && !ai.move && !(ai.h > .05)) { ai.move = {kind: 'hop', hop: r.hop, s: 0, ox: b.x - r.x, oz: b.z - r.z}; ai.route.shift(); } break; }
    if (d < 1.2) ai.route.shift(); else break;
  }
  let gx = goal.x, gz = goal.z;
  if (ai.route && ai.route.length) { gx = ai.route[0].x; gz = ai.route[0].z; }
  else if (goal.amount == null && Math.hypot(b.x - goal.x, b.z - goal.z) < 3.5) { // health packs are walked onto
    // On the objective: hold around it instead of standing on the exact centre.
    ai.holdT -= dt;
    if (ai.holdT <= 0 || !ai.holdSpot) { ai.holdT = 2.5 + ctx.rand() * 3; const a = ctx.rand() * Math.PI * 2; ai.holdSpot = {x: goal.x + Math.cos(a) * 2, z: goal.z + Math.sin(a) * 2}; }
    gx = ai.holdSpot.x; gz = ai.holdSpot.z;
  }

  // Fighting moves a bot off its path, so plan again from where it ended up.
  if (enemy && !ai.retreat) ai.offPath = true; else if (!enemy && ai.offPath) { ai.offPath = false; ai.route = null; ai.nextRouteAt = 0; }
  // --- combat movement
  let speed = 4.6, wantCrouch = false, faceX = null, faceZ = null;
  if (!enemy && !ai.retreat) speed = 5.2;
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
    if (lost) speed = 3.4; // approach pre-aimed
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
  const ox = b.x, oz = b.z, wasSpeed = Math.hypot(b.tvx || 0, b.tvz || 0);
  b.act = 0; ai.moveCd = Math.max(0, (ai.moveCd || 0) - dt); ai.h = ai.h || 0;
  // Start a wall run on a long straight beside a wall, or slide into a fight.
  if (!ai.move && ai.moveCd <= 0 && wasSpeed > 4.2) {
    const ux = b.tvx / wasSpeed, uz = b.tvz / wasSpeed;
    if (enemy && ed > 7 && ed < 26) { ai.moveCd = 5; if (ctx.rand() < .45) ai.move = {kind: 'slide', t: 0, vx: ux * 7, vz: uz * 7}; }
    else if (!enemy && L > 6.5 && !(ai.route && ai.route[0] && ai.route[0].hop && L < 9)) {
      const w = g.wallBeside(b.x, b.z, .6, ux, uz, 1.15), tx = w ? -w.nz : 0, tz = w ? w.nx : 0, along = ux * tx + uz * tz;
      if (w && Math.abs(along) > .93) { ai.moveCd = 4 + ctx.rand() * 4; if (ctx.rand() < .7) ai.move = {kind: 'wall', t: 0, w, dx: tx * Math.sign(along), dz: tz * Math.sign(along)}; } else ai.moveCd = .25;
    }
  }
  const mv = ai.move;
  if (mv) wantCrouch = mv.kind === 'slide';
  b.crouch = wantCrouch; b.eyeHeight = b.crouch ? 1.10 : 1.68;
  if (mv && mv.kind === 'hop') {
    const p = mv.hop, high = p.top > 1.3, up = high ? .42 : .95, rising = mv.s >= p.a - up && mv.s < p.a;
    mv.s += (rising && high ? .9 : 5.4) * dt; const e = mv.s;
    b.x = p.x0 + p.dx * e + mv.ox * Math.max(0, 1 - e); b.z = p.z0 + p.dz * e + mv.oz * Math.max(0, 1 - e);
    const k = e < p.a - up ? 0 : e < p.a ? Math.sin((e - p.a + up) / up * Math.PI / 2) : e < p.b ? 1 : 0; ai.h = e >= p.b ? Math.max(0, p.top * (1 - ((e - p.b) / (high ? 1.5 : 1.1)) ** 2)) : p.top * k;
    if (e >= p.a - up && e < p.b) b.act = 2; if (e >= p.len) { ai.move = null; ai.moveCd = 1; }
  } else if (mv && mv.kind === 'wall') {
    mv.t += dt; const h = Math.sin(Math.min(1, mv.t / .95) * Math.PI) * .95, gap = (mv.w.gap -= Math.max(0, Math.min(2.5 * dt, mv.w.gap - .43))), hold = g.wallBeside(b.x, b.z, h, mv.dx, mv.dz, 1.2);
    const nx = b.x + mv.dx * 5.9 * dt + (hold ? mv.w.nx * (gap - hold.gap) : 0), nz = b.z + mv.dz * 5.9 * dt + (hold ? mv.w.nz * (gap - hold.gap) : 0);
    if (hold && mv.t < .95 && Math.abs(nx) < MAP_X && Math.abs(nz) < MAP_Z && !g.collides(nx, nz, {y: h + 1.68, eyeHeight: 1.68, crouch: false})) { b.x = nx; b.z = nz; ai.h = h; b.act = mv.w.side > 0 ? 3 : 4; }
    else { ai.move = null; ai.nextRouteAt = 0; ai.route = null; }
  } else if (mv) {
    mv.t += dt; const f = Math.exp(-dt * 1.1); mv.vx *= f; mv.vz *= f; b.act = 1;
    if (mv.t > .65 || !g.botTryMove(b, ai, mv.vx, mv.vz, 6, dt)) ai.move = null;
  } else {
    if (ai.h > 0) { ai.fall = (ai.fall || 0) + 16 * dt; ai.h = Math.max(0, ai.h - ai.fall * dt); } else ai.fall = 0;
    const sp = Math.hypot(vx, vz) * (b.crouch ? .55 : 1);
    if (g.collides(b.x, b.z, {y: b.eyeHeight, eyeHeight: b.eyeHeight, crouch: b.crouch}) && !(g.terrainHeight(b.x, b.z, 9) > 0)) {
      // Took over a player who was standing on something: step down to the nearest free spot.
      const n = g.nearestNav(b.x, b.z); if (n) { const d = Math.hypot(n.x - b.x, n.z - b.z) || 1, k = Math.min(1, 4 * dt / d); b.x += (n.x - b.x) * k; b.z += (n.z - b.z) * k; }
    } else if (sp > .05) g.botTryMove(b, ai, vx * (b.crouch ? .55 : 1), vz * (b.crouch ? .55 : 1), sp, dt);
  }
  if ((ai.stuck || 0) > .8) { ai.stuck = 0; ai.route = null; ai.nextRouteAt = 0; ai.avoidSide *= -1; ai.lane = [-30, 0, 30][Math.floor(ctx.rand() * 3)]; }
  b.tvx = (b.x - ox) / Math.max(.001, dt); b.tvz = (b.z - oz) / Math.max(.001, dt);
  b.y = (ai.h > 0 ? ai.h : g.terrainHeight(b.x, b.z, (b.y || 1.68) - (b.eyeHeight || 1.68) + .4)) + b.eyeHeight;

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
}

const api = {MAT, WEAPONS, BOT_WEAPON, FLAG_POS, SPAWN_Z, MAP_X, MAP_Z, segmentAabb, createGeometry, createBrain, stepBot};
root.MathfrontCore = api;
if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
