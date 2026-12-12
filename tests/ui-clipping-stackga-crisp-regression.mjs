import fs from 'node:fs';
const css=fs.readFileSync(new URL('../css/styles.css',import.meta.url),'utf8');
const gcss=fs.readFileSync(new URL('../games/stackga/css/game.css',import.meta.url),'utf8');
const game=fs.readFileSync(new URL('../games/stackga/js/game.js',import.meta.url),'utf8');
const idx=fs.readFileSync(new URL('../games/stackga/index.html',import.meta.url),'utf8');
const room=fs.readFileSync(new URL('../room.html',import.meta.url),'utf8');
function ok(x,m){if(!x) throw new Error(m)}
ok(css.includes('grid-template-areas:"flow control" "tip control"'),'briefing layout not fixed');
ok(css.includes('overflow-x:hidden !important') && css.includes('scrollbar-width:none !important'),'create game grid scrollbar fix missing');
ok(css.includes('.canvasWrap::-webkit-scrollbar{display:none}'),'room description scroll chrome not hidden');
ok(game.includes('Soft night-sky board'),'night sky render missing');
ok(game.includes('cell*.008'),'jelly cell gap not tightened enough');
ok(game.includes('cell*(.038+.022*'),'jelly shadow not sharpened');
ok(game.includes('Tiny fixed stars'),'night stars missing');
ok(gcss.includes('wide-night duel refinement'),'stackga shell restyle missing');
ok(idx.includes('game.css?v=20261011-no-replay') && idx.includes('main.js?v=20261212-audit-v8'),'stackga cache bust missing');
ok(room.includes('styles.css?v=20261014-movement-audit-v17'),'room css cache bust missing');
console.log('UI_CLIPPING_STACKGA_CRISP_REGRESSION_OK');
