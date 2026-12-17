import fs from 'node:fs';
const engine=fs.readFileSync(new URL('../cf-worker/src/authority/snaketail.mjs',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../games/snaketail/index.html',import.meta.url),'utf8');
function ok(v,m){if(!v)throw new Error(m)}
ok(!html.includes('const snakeSprite = new Image()') && !html.includes('Snake.png'),'legacy remote pixel head still present');
ok(html.includes('Local vector mascot head') && html.includes('front is +X'),'vector direction-aware head missing');
ok(html.includes('EatSound_CC0_by_EugeneLoza.ogg') && html.includes('DieSound_CC0_by_EugeneLoza.ogg'),'CC0 sound refs missing');
ok(html.includes('spawnParticles(') && html.includes("spawnParticles(me.x,me.y,350,26,'die')") && html.includes('updateDrawParticles'),'snake VFX missing');
ok(html.includes('connected core stroke guarantees continuity') && html.includes('createRadialGradient'),'connected body render missing');
ok(html.includes('resampleBodyPath(body,targetCount)'),'3D body resampling missing');
ok(engine.includes('end=Math.max(1,Math.ceil(b.body.length*.9))') && engine.includes('i+1<end') && engine.includes('p.x+dx*k,p.y+dy*k'),'short-snake segment collision or safe tail missing');
ok(!html.includes('for (let i=12; i<body.length; i+=2)'),'old collision skip still present');
ok(html.includes("bg.addColorStop(0,'#071126')") && html.includes("bg.addColorStop(1,'#10152d')"),'arena polish missing');
console.log('SNAKETAIL_GAMEPLAY_POLISH_REGRESSION_OK');
