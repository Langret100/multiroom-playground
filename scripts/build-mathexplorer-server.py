from pathlib import Path
root=Path(__file__).resolve().parents[1]
s=(root/'games/mathexplorer/index.html').read_text()
base=s[s.index('const CHAR_DESIGNS = ['):s.index('// ===== 하드모드 토글 함수 =====')]
base=base[:base.index('    loop(timestamp = 0) {')]+'    loop() {}\n};\n'
classes=s[s.index('class Pet {'):s.index('// ===== Multiplayer/embed polish patch')]
classes=classes.replace('this.lastChestSpawnTime','G.lastChestSpawnTime')
pre='''// Generated from the original game implementation; regenerate via scripts/build-mathexplorer-server.py.
export function createNativeExplorer(seed, difficulty, count, clock, timers) {
 let rng=seed>>>0;const Math=Object.create(globalThis.Math);Math.random=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/4294967296;};
 const Date={now:clock};const setTimeout=(fn,ms)=>timers.push({fn,at:clock()+ms});
 const SoundManager=new Proxy({}, {get:()=>()=>{}});
 const window={location:{search:'?embed=1'},__mxRemoteStates:{},__mxCoopBalance:{playerCount:count,enemyMul:1+(count-1)*.45,hpMul:1+(count-1)*.35}};
 const document={getElementById:()=>null};let hardMode=difficulty>=2,gameSpeedMultiplier=1,cachedCameraX=0,cachedCameraY=0,cachedCanvasWidth=1000,cachedCanvasHeight=700;
'''
post='''\n return {G,Player,Enemy,Boss,Pet,PetProjectile,Projectile,CHAR_DESIGNS,random:Math.random};\n}\n'''
(root/'cf-worker/src/authority/mathexplorer-native.mjs').write_text(pre+base+classes+post)
