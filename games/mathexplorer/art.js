// MATH EXPLORER art: hand-made pixel art written as text grids (no image files).
// Each sprite is a list of rows; most are written as the left half and mirrored.
// Sprites are rasterised once per size into offscreen canvases with a 1-pixel dark outline.
(function () {
  'use strict';
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
  const rng = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const OUTLINE = '#221a2e';

  // ---------------------------------------------------------------- sprite builder
  const mirror = r => r + r.split('').reverse().join('');
  // def: {pal, half:[rows], tail:[[rows f0],[rows f1]] (half rows), legs:[[rows f0],[rows f1]] (full rows), over:[[x,y,c]...], overF:[[..f0],[..f1]]}
  function cells(def, frame) {
    const rows = [];
    const half = def.frames ? def.frames[frame] : def.half;
    for (const r of half) rows.push(mirror(r));
    if (def.tail) for (const r of def.tail[frame]) rows.push(mirror(r));
    if (def.legs) for (const r of def.legs[frame]) rows.push(r);
    const map = new Map();
    rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] !== '.') map.set(x + ',' + y, r[x]); });
    for (const [x, y, c] of (def.over || []).concat(def.overF ? def.overF[frame] : [])) map.set(x + ',' + y, c);
    return {map, w: rows[0].length, h: rows.length};
  }
  const cache = new Map();
  function sprite(key, def, frame, px) {
    const k = key + ':' + frame + ':' + px;
    let s = cache.get(k);
    if (s) return s;
    const {map, w, h} = cells(def, frame);
    let minX = 0, maxX = w - 1, minY = 0, maxY = h - 1;
    for (const key2 of map.keys()) { const [x, y] = key2.split(',').map(Number); minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const W = maxX - minX + 3, Hh = maxY - minY + 3, c = mk(W * px, Hh * px), g = c.getContext('2d');
    const at = (x, y) => map.get(x + ',' + y);
    // outline: empty cells touching a filled cell (4-neighbour)
    g.fillStyle = OUTLINE;
    for (let y = minY - 1; y <= maxY + 1; y++) for (let x = minX - 1; x <= maxX + 1; x++) {
      if (at(x, y)) continue;
      if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) g.fillRect((x - minX + 1) * px, (y - minY + 1) * px, px, px);
    }
    for (const [key2, ch] of map) {
      const [x, y] = key2.split(',').map(Number), col = def.pal[ch];
      if (!col) continue;
      g.fillStyle = col; g.fillRect((x - minX + 1) * px, (y - minY + 1) * px, px, px);
    }
    // anchor: horizontal centre of the base grid, bottom of the base grid
    s = {c, ax: (w / 2 - minX + 1) * px, ay: (h - minY + 1) * px};
    if (cache.size > 800) cache.clear();
    cache.set(k, s);
    return s;
  }
  const put = (ctx, s, x, y) => ctx.drawImage(s.c, Math.round(x - s.ax), Math.round(y - s.ay));

  // shared colours
  const SKIN = {s: '#ffd2b0', S: '#e9a988', e: '#2a1a2a', w: '#ffffff', p: '#ff9aaa', m: '#b0443c'};
  const LEGS = [
    ['....ll....ll....', '....ll....ll....', '...kkk....kkk...'],
    ['....ll....ll....', '...kkk....ll....', '..........kkk...']
  ];

  // ---------------------------------------------------------------- heroes
  const HEROES = {
    warrior: {
      pal: Object.assign({}, SKIN, {h: '#6e4024', H: '#a0623a', a: '#dfe5ee', M: '#8892a4', r: '#d8403a', R: '#9a2626', y: '#f2c84b', b: '#6b4423', l: '#4a3a33', k: '#3a2618', g: '#f2f5fa', G: '#9aa6b8', o: '#7a4a24'}),
      half: [
        '....hhhh',
        '...hHHHH',
        '..hHHhhh',
        '..hsssss',
        '..hsewss',
        '..hseess',
        '...psssm',
        '....SSss',
        '..aMrrrr',
        '.rMrrrrr',
        '.rrrrRrr',
        '.srrrRrr',
        '.sbbbbby',
        '..rrrrrr',
        '..RRRRRR'
      ],
      legs: LEGS,
      // ruler-marked sword in the right hand
      over: [[16, 1, 'g'], [16, 2, 'g'], [17, 2, 'G'], [16, 3, 'g'], [17, 3, 'G'], [16, 4, 'g'], [17, 4, 'G'], [16, 5, 'g'], [17, 5, 'G'], [16, 6, 'g'], [17, 6, 'G'], [16, 7, 'g'], [17, 7, 'G'], [16, 8, 'g'], [17, 8, 'G'], [16, 9, 'g'], [17, 9, 'G'],
        [15, 10, 'y'], [16, 10, 'y'], [17, 10, 'y'], [18, 10, 'y'], [16, 11, 'o'], [17, 11, 'o'], [16, 12, 'y']]
    },
    ranger: {
      pal: Object.assign({}, SKIN, {c: '#5a9a36', C: '#2f5a1e', t: '#6aa63f', T: '#3f6b28', v: '#9a6a3e', V: '#6a4226', y: '#f2c84b', b: '#5a3a1e', l: '#6a4f36', k: '#4a3020', o: '#a87240', n: '#f2f0e0', f: '#e04a3a'}),
      half: [
        '....CCCC',
        '...Ccccc',
        '..Cccccc',
        '..Ccssss',
        '..Csewss',
        '..Cseess',
        '..Cpsssm',
        '..CcSSss',
        '..cttvvv',
        '.ttTvvvv',
        '.tttvvVv',
        '.sttvvvv',
        '.sbbbbby',
        '..tttttt',
        '..TTTTTT'
      ],
      legs: LEGS,
      // bow on the right, quiver over the left shoulder
      over: [[16, 2, 'o'], [17, 3, 'o'], [18, 4, 'o'], [18, 5, 'o'], [18, 6, 'o'], [18, 7, 'o'], [18, 8, 'o'], [18, 9, 'o'], [17, 10, 'o'], [16, 11, 'o'],
        [16, 3, 'n'], [16, 4, 'n'], [16, 5, 'n'], [16, 6, 'n'], [16, 7, 'n'], [16, 8, 'n'], [16, 9, 'n'], [16, 10, 'n'],
        [0, 6, 'V'], [1, 6, 'V'], [0, 7, 'V'], [0, 5, 'f'], [1, 4, 'f'], [1, 5, 'n']]
    },
    mage: {
      pal: Object.assign({}, SKIN, {q: '#7a4fd0', Q: '#47298c', y: '#f2c84b', z: '#fff3a0', i: '#c9e6ff', u: '#7a4fd0', U: '#4a2c8f', k: '#2e2148', o: '#8a5a2e', c: '#5fe3ff', C: '#e0fbff'}),
      half: [
        '.......q',
        '......qq',
        '.....qqq',
        '....qqqq',
        '...qqqqq',
        '..yyyyyy',
        'QQQQQQQQ',
        '..isssss',
        '..isewss',
        '..iseess',
        '..ipsssm',
        '..iiSSss',
        '..uuuuuy',
        '.uuuuuuy',
        '.uuUuuuy',
        '.suUuuuy',
        '.suuuuuy',
        '..uuuuuy',
        '.uuuuuuy',
        '.UUUUUUU'
      ],
      legs: [['....kkk..kkk....'], ['...kkk....kkk...']],
      // star on the hat, crystal staff on the left
      over: [[8, 2, 'z'], [7, 3, 'z'], [8, 3, 'z'], [9, 3, 'z'], [8, 4, 'z'],
        [-1, 8, 'o'], [-1, 9, 'o'], [-1, 10, 'o'], [-1, 11, 'o'], [-1, 12, 'o'], [-1, 13, 'o'], [-1, 14, 'o'], [-1, 15, 'o'], [-1, 16, 'o'], [-1, 17, 'o'], [-1, 18, 'o'], [-1, 19, 'o'],
        [-1, 4, 'c'], [-2, 5, 'c'], [-1, 5, 'C'], [0, 5, 'c'], [-2, 6, 'c'], [-1, 6, 'c'], [0, 6, 'c'], [-1, 7, 'c']]
    },
    valkyrie: {
      pal: Object.assign({}, SKIN, {a: '#e8edf5', A: '#aeb8ca', x: '#ffffff', g: '#ff4f8f', j: '#f6cf55', J: '#d9a83a', v: '#f4f6fb', r: '#ff8fb5', R: '#e0608a', y: '#f2c84b', Y: '#c9962a', l: '#e8b0c8', k: '#b8c2d4', o: '#8a5a2e'}),
      half: [
        '....aaaa',
        'x..aaaaa',
        'xxaAaaag',
        '.xyyyyyy',
        '..jjjjjj',
        '.jjsewss',
        '.jjseess',
        '.jjpsssm',
        '.jJ.SSss',
        '.jJavvrr',
        '.jJvvvrg',
        '.Jsvvvvv',
        '.jsyyyyy',
        '..rrrrrr',
        '..RrRrRr'
      ],
      legs: LEGS,
      // golden hammer on the right
      over: [[15, 6, 'y'], [16, 6, 'y'], [17, 6, 'y'], [18, 6, 'y'], [19, 6, 'y'], [15, 7, 'Y'], [16, 7, 'y'], [17, 7, 'Y'], [18, 7, 'y'], [19, 7, 'Y'], [15, 8, 'y'], [16, 8, 'y'], [17, 8, 'y'], [18, 8, 'y'], [19, 8, 'y'],
        [17, 9, 'o'], [17, 10, 'o'], [17, 11, 'o'], [17, 12, 'o'], [17, 13, 'o'], [17, 14, 'o']]
    }
  };

  function installHeroArt() {
    const list = window.CHAR_DESIGNS;
    if (!Array.isArray(list)) return;
    for (const d of list) {
      const def = HEROES[d.type];
      if (!def || d.__artRev === 4) continue;
      const type = d.type;
      // draw(ctx, frame, scale): one art pixel = 2*scale screen pixels, feet at y = 14*scale
      d.draw = function (ctx, frame = 0, scale = 1) {
        const px = Math.max(1, Math.round(scale * 2));
        put(ctx, sprite('hero:' + type, def, frame ? 1 : 0, px), 0, 14 * scale);
      };
      d.__artRev = 4;
    }
  }
  installHeroArt();

  function drawHero(ctx, design, frame, scale) {
    // in the field the hero is drawn one step bigger (4px art pixels at scale 1.5) so it stands out
    const vs = design.__artRev ? scale * 4 / 3 : scale;
    ctx.save(); ctx.translate(0, Math.round(Math.sin(Date.now() / 160) * 1.2) - (vs - scale) * 14 + 6 * (vs - scale)); design.draw(ctx, frame, vs); ctx.restore();
  }

  // ---------------------------------------------------------------- monsters
  const MON = {
    0: { // slime
      pal: {g: '#7fd36a', G: '#3f9a3a', l: '#d2f7ae', e: '#1d2a1a', w: '#ffffff'},
      frames: [
        ['....GG', '...Ggg', '..Gllg', '.Gglgg', '.Ggewg', 'Gggegg', 'Gggggg', 'GGgggg', '.GGGGG'],
        ['......', '....GG', '..GGgg', '.Gllgg', 'Gglewg', 'Gggegg', 'Gggggg', 'GGgggg', 'GGGGGG']
      ]
    },
    1: { // imp
      pal: {r: '#e64a3e', R: '#9a2424', h: '#3a1010', y: '#ffe14a', e: '#2a0a0a', t: '#ffffff'},
      half: ['h.....', '.h.RRR', '.hRrrr', '.Rryer', '.Rrrrr', '.Rrrtt', '..RRrr', '.rRrrr', '.r.Rrr'],
      tail: [['...RR.'], ['....RR']]
    },
    2: { // ghost
      pal: {p: '#efe8ff', P: '#a994e8', e: '#4a3a7a'},
      half: ['...PPP', '..Pppp', '.Ppppp', '.Ppepp', '.Ppepp', 'Pppppp', 'Pppppp', 'Pppppp'],
      tail: [['PP.PP.'], ['.PP.PP']]
    },
    3: { // stone golem
      pal: {b: '#b4a084', B: '#7a6854', d: '#5a4a3a', e: '#ff5a3a', m: '#7aa858'},
      half: ['...BBBB', '...Bbbb', '...Bbeb', '...BBbb', 'BBbbbbm', 'Bbbbbbb', 'BbbBbdb', 'BbbBbbb', '.BBbbbb'],
      tail: [['..BBB..'], ['...BBB.']]
    },
    4: { // bat
      pal: {v: '#8a66d0', V: '#4a2f80', y: '#ffe14a'},
      frames: [
        ['V......', 'VV...v.', 'VVV..vv', 'VVVVvyv', '.VVVvvv', '....vvv', '......v'],
        ['.......', '.....v.', '.....vv', '...Vvyv', '.VVVvvv', 'VVVVvvv', 'VV....v']
      ]
    },
    5: { // rock giant
      pal: {g: '#8b93a6', G: '#5b6375', l: '#aab1c0', e: '#ff5a3a', d: '#3a3f4c', r: '#b0a898', R: '#6f6a62'},
      half: ['.....GGG', '....Gggg', '....Ggeg', '....Ggdd', '..GGGggg', '.GgGgggg', '.GgGglll', '.GgGglll', '.ggGgggg', '.gg.GGgg'],
      tail: [['....GG..', '...GGG..'], ['....GG..', '....GG..']],
      over: [[-1, 8, 'r'], [0, 8, 'r'], [-2, 9, 'r'], [-1, 9, 'r'], [0, 9, 'R'], [-1, 10, 'R'], [0, 10, 'R']]
    }
  };
  const MON_W = {};
  for (const k in MON) { const d = MON[k]; MON_W[k] = (d.frames ? d.frames[0][0] : d.half[0]).length * 2; }
  function drawMonster(ctx, type, size, frame) {
    const def = MON[type];
    if (!def) return false;
    let f = frame ? 1 : 0;
    if (type === 4) f = Math.floor(Date.now() / 110) % 2;
    if (type === 2) f = Math.floor(Date.now() / 260) % 2;
    const px = Math.max(1, Math.round(size * 2.1 / MON_W[type]));
    const s = sprite('mon:' + type, def, f, px);
    if (type === 2) { ctx.save(); ctx.globalAlpha *= .85; put(ctx, s, 0, size * .8); ctx.restore(); }
    else if (type === 5) put(ctx, s, 0, size * .8 + Math.round(Math.sin(Date.now() / 500) * px * .5));
    else put(ctx, s, 0, size * .8);
    return true;
  }
  if (typeof Enemy === 'function' && typeof Enemy.drawBody === 'function') {
    const base = Enemy.drawBody;
    Enemy.drawBody = function (ctx, type, size, frame) { if (!drawMonster(ctx, type, size, frame)) base.call(this, ctx, type, size, frame); };
  }

  // ---------------------------------------------------------------- scenery
  const TREES = [
    { // round tree
      pal: {D: '#2f6b34', L: '#4aa04a', l: '#86d46c', t: '#8a5a34', T: '#5a381e'},
      half: ['.....DDD', '...DDLLL', '..DLLlLL', '.DLLllLL', '.DLlLLLL', 'DLLLLLLL', 'DLLLLlLL', 'DDLLLLLL', '.DDLLLLL', '..DDDLLL', '....DDDD', '......tt', '......tt', '.....Ttt'],
      over: [[4, 2, 'l'], [3, 3, 'l'], [4, 3, 'l'], [5, 4, 'l']]
    },
    { // pine
      pal: {D: '#2a5f36', L: '#3f8a48', l: '#6cc06a', t: '#8a5a34', T: '#5a381e'},
      half: ['.......D', '......DL', '.....DLL', '....DLLl', '......DL', '.....DLL', '...DDLLL', '..DLLLLl', '.....DLL', '...DDLLL', '.DDLLLLL', 'DLLLLLLl', '......tt', '......tt'],
      over: [[6, 3, 'l'], [5, 7, 'l'], [4, 11, 'l'], [3, 11, 'l']]
    }
  ];
  const ROCK = {
    pal: {s: '#b9bdb4', S: '#868a85', d: '#5e625e', m: '#7aa858', h: '#e4e7df'},
    half: ['...SSS', '..Sshh', '.Sshss', '.Sssss', 'dSssss', 'dSSsss', 'ddSSSS', '.ddddd'],
    over: [[6, 0, 'm'], [7, 0, 'm'], [8, 1, 'm']]
  };
  function drawObstacle(ctx, obs) {
    const sz = Math.round(obs.size);
    if (obs.type === 'rock') {
      const px = Math.max(2, Math.round(sz * 2 / 12));
      ctx.fillStyle = 'rgba(30,60,30,.22)'; ctx.beginPath(); ctx.ellipse(obs.x + px, obs.y + sz * .45, sz * 1.05, sz * .35, 0, 0, 6.3); ctx.fill();
      put(ctx, sprite('rock', ROCK, 0, px), obs.x, obs.y + sz * .55);
    } else {
      const v = (Math.round(obs.x) + Math.round(obs.y)) & 1, px = Math.max(3, Math.round(sz * 1.7 / 16));
      ctx.fillStyle = 'rgba(30,60,30,.22)'; ctx.beginPath(); ctx.ellipse(obs.x + px, obs.y + sz * .92, sz * .8, sz * .26, 0, 0, 6.3); ctx.fill();
      put(ctx, sprite('tree' + v, TREES[v], 0, px), obs.x, obs.y + sz);
    }
  }

  // ---------------------------------------------------------------- ground: pixel grass tiles
  const PX = 3, TPIX = 16, TS = PX * TPIX, TILES = 20, TILE = TS * TILES; // 960px repeating sheet of 48px tiles
  const ground = (() => {
    const c = mk(TILE, TILE), g = c.getContext('2d'), r = rng(11);
    g.fillStyle = '#86c35c'; g.fillRect(0, 0, TILE, TILE);
    const dot = (x, y, col) => { g.fillStyle = col; g.fillRect(((x % (TILE / PX)) + TILE / PX) % (TILE / PX) * PX, ((y % (TILE / PX)) + TILE / PX) % (TILE / PX) * PX, PX, PX); };
    const N = TILE / PX;
    // speckles
    for (let i = 0; i < N * N * .07; i++) dot((r() * N) | 0, (r() * N) | 0, r() < .65 ? '#77b450' : '#97d06b');
    // slightly darker grass patches made of pixels (crisp, not blurred)
    for (let i = 0; i < 26; i++) { const cx = r() * N, cy = r() * N, rad = 4 + r() * 7; for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) if (x * x + y * y < rad * rad && r() < .55) dot((cx + x) | 0, (cy + y) | 0, '#7cb954'); }
    // grass tufts "v"
    for (let i = 0; i < 520; i++) { const x = (r() * N) | 0, y = (r() * N) | 0, col = r() < .7 ? '#5f9a40' : '#a8dc7a'; dot(x, y, col); dot(x + 2, y, col); dot(x + 1, y + 1, col); if (r() < .5) { dot(x - 1, y - 1, col); dot(x + 3, y - 1, col); } }
    // flowers
    const fl = ['#fff3a0', '#ffffff', '#ffb3c8', '#a8d8ff'];
    for (let i = 0; i < 90; i++) { const x = (r() * N) | 0, y = (r() * N) | 0, col = fl[(r() * 4) | 0]; dot(x, y - 1, col); dot(x - 1, y, col); dot(x + 1, y, col); dot(x, y + 1, col); dot(x, y, '#f0a830'); dot(x, y + 2, '#4f8a35'); }
    // pebbles
    for (let i = 0; i < 40; i++) { const x = (r() * N) | 0, y = (r() * N) | 0; dot(x, y, '#d4d6cc'); dot(x + 1, y, '#b5b8ad'); dot(x, y + 1, '#6f9a52'); dot(x + 1, y + 1, '#6f9a52'); }
    return c;
  })();
  let groundPattern = null;
  function drawGround(ctx, camX, camY, w, h) {
    if (!groundPattern) groundPattern = ctx.createPattern(ground, 'repeat');
    const ox = -Math.round(((camX % TILE) + TILE) % TILE), oy = -Math.round(((camY % TILE) + TILE) % TILE);
    ctx.save(); ctx.translate(ox, oy); ctx.fillStyle = groundPattern; ctx.fillRect(0, 0, w - ox + 1, h - oy + 1); ctx.restore();
  }

  // ---------------------------------------------------------------- light: warm sun from the top-left + soft edges
  let light = null, lightKey = '';
  function drawVignette(ctx, w, h) {
    const key = w + 'x' + h;
    if (key !== lightKey) {
      lightKey = key; light = mk(w / 4, h / 4); const g = light.getContext('2d'), W = w / 4, Hh = h / 4;
      const sun = g.createRadialGradient(W * .2, -Hh * .1, 0, W * .2, -Hh * .1, Math.hypot(W, Hh) * .8);
      sun.addColorStop(0, 'rgba(255,244,200,.16)'); sun.addColorStop(1, 'rgba(255,244,200,0)'); g.fillStyle = sun; g.fillRect(0, 0, W, Hh);
      const edge = g.createRadialGradient(W / 2, Hh / 2, Math.min(W, Hh) * .55, W / 2, Hh / 2, Math.hypot(W, Hh) * .62);
      edge.addColorStop(0, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(20,40,60,.18)'); g.fillStyle = edge; g.fillRect(0, 0, W, Hh);
    }
    ctx.drawImage(light, 0, 0, w, h);
  }

  window.MXArt = {installHeroArt, drawGround, drawObstacle, drawHero, drawVignette, drawMonster};
})();
