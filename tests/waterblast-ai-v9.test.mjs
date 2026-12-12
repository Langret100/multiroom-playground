import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const s=fs.readFileSync(new URL('../games/waterblast/game.js',import.meta.url),'utf8');
const seg=(a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i);return s.slice(i,j);};
const code=`const W=17,H=14,TICK=1000/60,ROUND_MS=90000,FUSE=2600,STUCK_MS=4300,DIZZY_MS=1200;
const bridge={sid:'h',players:[{sessionId:'h',seat:0,team:'blue'},{sessionId:'solo-ai-1',seat:1,team:'red'}],battleMode:'solo'};let world,simNow=0;const input={};const extraItems=Object.fromEntries(['speed','range','bomb','bonus','potion','shield','maxpower'].map(k=>[k,1]));function gameNow(){return simNow;}const window={SoloAI};
${seg('function hash(', 'let hostOffset=')}
${seg('function direction(', 'function rebuildMotion(')}
${seg('function canUsePotion(', 'function pressPotion(')}
${seg('function hitEffect(',"addEventListener('blur'")}
function consumeMoves(){throw Error('not used')}
function run(seed,difficulty,attacking){SoloAI.difficulty=difficulty;simNow=10000;slimeBotBrains.clear();world=makeWorld(seed);world.startAt=10000;world.endAt=100000;let p=world.players['solo-ai-1'],h=world.players.h;let traps=0,own=0,previous=false,placed=0,prior=0,items=0,seq=0;for(let i=0;i<5401&&!world.ended;i++){let now=10000+i*1000/60;if(attacking&&i%240===0){seq++;}const dir=attacking?['r','d','l','u'][Math.floor(i/80)%4]:'';simulate(1/60,{h:{bombSeq:seq,[dir]:true}},now);if(p.bubbled&&!previous){traps++;if(p.lastHitBy===p.sid)own++;}previous=p.bubbled;placed+=Math.max(0,(p._bombSeq||0)-prior);prior=p._bombSeq||0;items=p.pickupSerial||0;}return {seed,difficulty,attacking,traps,own,placed,items,alive:p.alive,win:world.winnerSid===p.sid,loser:world.winnerSid};}
function mechanics(){SoloAI.active=false;world=makeWorld(17);world.startAt=10000;world.endAt=100000;simNow=10000;world.crates={};world.bombs=[];let p=world.players.h,q=world.players['solo-ai-1'];p.x=1.5;p.y=1.5;q.x=15.5;q.y=12.5;hitEffect({owner:p.sid,tiles:[[1,1]],color:'blue'},10000);for(let i=1;i<=120;i++)simulate(1/60,{h:{mashSeq:i*10,bombSeq:i,pushSeq:i,l:i%2===0,r:i%2===1}},10000+i*1000/60);assert(p.bubbled&&p.alive&&p.x===1.5&&p.y===1.5);simulate(1/60,{},14301);assert(!p.bubbled&&p.dizzyUntil>14301);simulate(1/60,{h:{potionSeq:1}},14302);assert(p.dizzyUntil>14302);p.potions=1;simulate(1/60,{h:{potionSeq:2}},14303);assert(p.alive&&!p.dizzyUntil&&p.potions===0);hitEffect({owner:p.sid,tiles:[[1,1]],color:'blue'},15300);simulate(1/60,{},19601);simulate(1/60,{},20802);assert(!p.alive);world=makeWorld(23);world.startAt=10000;world.endAt=100000;world.teamBattle=true;p=world.players.h;q=world.players['solo-ai-1'];q.team=p.team;p.x=q.x=1.5;p.y=q.y=1.5;hitEffect({owner:p.sid,tiles:[[1,1]],color:'blue'},10000);assert(p.bubbled&&!q.bubbled);simulate(1/60,{},10001);assert(!p.bubbled&&p.alive);SoloAI.active=true;return 'mash ignored / no potion KO / potion use / ally rescue';}
`;
const solo={active:true,difficulty:'mid',isBot:s=>s.startsWith('solo-ai-')};
const c=vm.createContext({SoloAI:solo,assert});vm.runInContext(code,c);
test('Waterblast: movement/legacy mash input cannot release slime; only potion or allied rescue',()=>{assert.match(vm.runInContext('mechanics()',c),/mash ignored/);});
test('Waterblast: hazard prediction respects walls, crates, chain fuses and own/team blasts',()=>{
 vm.runInContext(`world=makeWorld(1);world.crates={'3,1':1};world.fx=[];const p=world.players['solo-ai-1'];world.bombs=[{x:1,y:1,range:4,at:12000,owner:p.sid},{x:1,y:3,range:2,at:13000,owner:'h'}];const h=botHazards(world,p,10000);assert.equal(h.get('3,1')[0][0],12000);assert.equal(h.has('4,1'),false);assert.ok(h.get('3,3').some(([at])=>at===12000));world.teamBattle=true;world.players.h.team=p.team;const team=botHazards(world,p,10000);assert.ok(team.has('1,1'));assert.equal(team.has('3,3'),false);`,c);
});
test('Waterblast: CPU survives its own slimes while opening paths and pursuing opponents on every difficulty',()=>{
 for(const difficulty of ['low','mid','high'])for(const seed of [1,2,8,10]){const r=vm.runInContext(`run(${seed},'${difficulty}',false)`,c);assert.equal(r.own,0,JSON.stringify(r));assert.ok(r.placed>0);assert.ok(r.alive);}
});
test('Waterblast: CPU can play against moving, planting opponent without self-inflicted trap',()=>{
 for(const seed of [1,2,8,10]){const r=vm.runInContext(`run(${seed},'high',true)`,c);assert.equal(r.own,0,JSON.stringify(r));assert.ok(r.alive);}
});
