// Headless geometry from games/mathfront/index.html (SWITCHYARD). No DOM or WebGL.
export function createGeometry(){
const boxes=[],terrain=[],decor=[],destroyedMap=new Set();let destructibleSeq=0;function nextDid(prefix){destructibleSeq++;return prefix+destructibleSeq.toString(36)}function addBox(x,y,z,sx,sy,sz,color,solid=true,destructible=false){const b={x,y,z,sx,sy,sz,color,solid,did:destructible?nextDid('b'):''};boxes.push(b);if(solid)colliders.push(b);return b}function addTerrain(x,z,sx,sz,h,color,destructible=true){const t={x,z,sx,sz,h,color,did:destructible?nextDid('t'):''};terrain.push(t);return t}function isDestroyed(o){return !!(o&&o.did&&destroyedMap.has(o.did))}const colliders=[];
const spatialCaches=new WeakMap();
function spatialCandidates(values,x0,z0,x1=x0,z1=z0,pad=0){
 let grid=spatialCaches.get(values);const cell=8;
 if(!grid||grid.count!==values.length){grid={count:values.length,cells:new Map(),minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity};
  for(const v of values){const a=Math.floor((v.x-v.sx/2)/cell),b=Math.floor((v.x+v.sx/2)/cell),c=Math.floor((v.z-v.sz/2)/cell),d=Math.floor((v.z+v.sz/2)/cell);grid.minX=Math.min(grid.minX,a);grid.maxX=Math.max(grid.maxX,b);grid.minZ=Math.min(grid.minZ,c);grid.maxZ=Math.max(grid.maxZ,d);for(let x=a;x<=b;x++)for(let z=c;z<=d;z++){const key=x+':'+z,list=grid.cells.get(key)||[];list.push(v);grid.cells.set(key,list);}}
  spatialCaches.set(values,grid);
 }
 const a=Math.max(grid.minX,Math.floor((Math.min(x0,x1)-pad)/cell)),b=Math.min(grid.maxX,Math.floor((Math.max(x0,x1)+pad)/cell)),c=Math.max(grid.minZ,Math.floor((Math.min(z0,z1)-pad)/cell)),d=Math.min(grid.maxZ,Math.floor((Math.max(z0,z1)+pad)/cell));
 if(a===b&&c===d)return grid.cells.get(a+':'+c)||[];
 const found=new Set();for(let x=a;x<=b;x++)for(let z=c;z<=d;z++)for(const v of grid.cells.get(x+':'+z)||[])found.add(v);return found;
}
// Collision only: no mesh or draw calls. Extend far above jump-pad trajectories.
for(const x of [-44,44])colliders.push({x,y:0,z:0,sx:1,sy:2000,sz:118,boundary:true});for(const z of [-58,58])colliders.push({x:0,y:0,z,sx:90,sy:2000,sz:1,boundary:true});
const C={grass:[.23,.27,.29],grass2:[.31,.35,.36],dirt:[.19,.22,.24],stone:[.38,.43,.45],stone2:[.51,.55,.55],wood:[.42,.27,.14],leaf:[.18,.47,.18],leaf2:[.24,.58,.20],blue:[.12,.55,.84],red:[.82,.15,.23],sand:[.65,.58,.38],dark:[.18,.22,.25]};
// 바닥: 얇은 잔디층 + 흙층. 모두 단순 Box라 저사양에서도 가볍다.
addBox(0,-.56,0,120,1.04,120,C.grass,false);
// 외곽은 블록 절벽처럼 보이게 2단 벽으로 구성
for(let x=-58;x<=58;x+=4){addBox(x,1.0,-60,4,2,2,C.stone);addBox(x,1.0,60,4,2,2,C.stone)}
for(let z=-56;z<=56;z+=4){addBox(-60,1.0,z,2,2,4,C.stone);addBox(60,1.0,z,2,2,4,C.stone)}
// 계단형 블록 언덕. collision은 terrainHeight로 처리해 메시 충돌을 피한다.
function hill(cx,cz,levels){const cells=new Map();for(let ix=-levels;ix<=levels;ix++)for(let iz=-levels;iz<=levels;iz++){const dist=Math.max(Math.abs(ix),Math.abs(iz));if(dist>levels)continue;const h=Math.max(.62,(levels-dist+1)*.62);cells.set(ix+','+iz,h)}for(const [k,h] of cells){const [ix,iz]=k.split(',').map(Number);addTerrain(cx+ix*2,cz+iz*2,1.92,1.92,h,h>1.3?C.grass2:C.grass,true)}}
hill(-39,-27,4);hill(39,27,4);hill(-29,23,3);hill(28,-22,3);hill(-10,42,2);hill(12,-42,2);
// 중앙 거점 주변 낮은 테라스와 계단
for(const [x,z,h] of [[-11,0,.62],[11,0,.62],[-11,6,1.24],[11,-6,1.24],[-6,15,.62],[6,-15,.62]])addTerrain(x,z,3.92,3.92,h,C.grass2,true);
// 팀 시작 기지: 색 띠가 들어간 블록 건물과 출구 두 개
function baseFort(z,team){const col=team==='blue'?C.blue:C.red,sgn=z>0?1:-1;addBox(-9,1.5,z,8,3,2,C.stone2);addBox(9,1.5,z,8,3,2,C.stone2);addBox(-14,1.25,z-sgn*5,2,2.5,10,C.stone);addBox(14,1.25,z-sgn*5,2,2.5,10,C.stone);for(const x of [-12,-8,-4,0,4,8,12])addBox(x,2.85,z,2,.35,2,col,false);addBox(0,.55,z-sgn*7,10,1.1,2,C.stone2)}
baseFort(52,'blue');baseFort(-52,'red');
// 넓은 3레인 전장. 거점 자체는 비워 두고, 레인 사이에 건물벽/폐허/통로를 둔다.
function wall(x,z,sx,sz,h=3.6){addBox(x,h/2,z,sx,h,sz,C.stone,true,false)}
function ruin(x,z,flip=1){
 wall(x,z,10,1.4,3.8); wall(x-4.3*flip,z+4.2,1.4,8.4,3.8);
 addBox(x+3.2*flip,1.1,z+3.2,3.6,2.2,1.2,C.stone2,true,true);
}
// 좌/중/우 레인의 시야를 끊되 모두 우회 가능한 구조
ruin(-27,30,1);ruin(28,30,-1);ruin(-29,-30,-1);ruin(27,-30,1);
wall(-18,15,1.4,10,3.2);wall(18,15,1.4,10,3.2);wall(-18,-15,1.4,10,3.2);wall(18,-15,1.4,10,3.2);
wall(-34,2,12,1.4,3.0);wall(34,-2,12,1.4,3.0);
// 작은 폐허방. 출입구를 넓게 남겨 AI와 플레이어가 통과 가능
wall(-43,8,1.4,12,3.6);wall(-38,13,10,1.4,3.6);wall(43,-8,1.4,12,3.6);wall(38,-13,10,1.4,3.6);
// 점령지 주변 8m는 구조물 없이 유지

function breakableCuboid(x,y,z,sx,sy,sz,color){const cell=2.0,nx=Math.max(1,Math.ceil(sx/cell)),ny=Math.max(1,Math.ceil(sy/cell)),nz=Math.max(1,Math.ceil(sz/cell)),cx=sx/nx,cy=sy/ny,cz=sz/nz;for(let ix=0;ix<nx;ix++)for(let iy=0;iy<ny;iy++)for(let iz=0;iz<nz;iz++)addBox(x-sx/2+cx*(ix+.5),y-sy/2+cy*(iy+.5),z-sz/2+cz*(iz+.5),cx,cy,cz,color,true,true)}
// 나무/수풀/바위도 모두 몇 개의 직육면체만 사용.
function clearOfObjectives(x,z,r=8){return Math.hypot(x,z-36)>=r&&Math.hypot(x,z)>=r&&Math.hypot(x,z+36)>=r}
decor.length=0;
for(const side of [-1,1])for(const z of [-40,-20,0,20,40]){addBox(side*56,5,z,1,10,1,C.dark);addBox(side*52,9.5,z,9,.3,.4,C.dark,false);addBox(side*48,9.35,z,1.8,.12,.7,[.75,.86,.91],false);}
for(const z of [-52,52]){addBox(0,5.3,z,30,.5,2,C.dark,false);for(const x of [-14,14])addBox(x,4,z,1,8,2,C.dark);}
for(const b of [...boxes])if(b.sy>2&&b.sx>6&&b.sz<3){addBox(b.x,b.y+b.sy*.36,b.z+.73,b.sx*.85,.18,.06,[.94,.59,.18],false);}
for(const x of [-22,22]){addBox(x,.025,0,.15,.05,96,[.7,.57,.27],false);}
for(const side of [-1,1])for(let i=0;i<7;i++){const z=-50+i*16,height=10+(i%3)*5;addBox(side*72,height/2,z,14,height,12,C.dark,false);for(let y=3;y<height;y+=3)addBox(side*64.9,y,z,.12,.7,9,[.43,.64,.72],false);}
for(const b of [...boxes])if(b.sy>2&&b.sx>6&&b.sz<3){for(let x=b.x-b.sx/2+.5;x<b.x+b.sx/2;x+=2)addBox(x,b.y,b.z+b.sz/2+.06,.07,b.sy*.9,.10,C.dark,false);}
const TREE_P=[[-51,-18],[-47,20],[-42,39],[48,-16],[46,24],[40,-41],[-17,49],[18,48],[-46,5],[47,7],[-30,-47],[31,45],[-12,-30],[14,29]];

const BUSH_P=[[-30,-42],[-25,-41],[-20,-43],[22,-42],[28,-44],[34,-41],[-48,20],[-44,24],[45,20],[49,24],[-20,46],[22,46],[-30,8],[31,-7],[-8,20],[9,-20],[-50,-4],[50,4]];

const ROCK_P=[[-49,-48],[-44,2],[48,-27],[47,44],[-8,-48],[9,48],[-38,-7],[39,7],[-26,38],[28,-37],[-12,8],[13,-9]];
function terrainHeight(x,z,maxHeight=Infinity){let h=0;for(const t of spatialCandidates(terrain,x,z))if(!isDestroyed(t)&&Math.abs(x-t.x)<=t.sx/2&&Math.abs(z-t.z)<=t.sz/2)if(t.h<=maxHeight)h=Math.max(h,t.h);return h}function terrainHitAt(x,y,z){let best=null;for(const t of terrain)if(!isDestroyed(t)&&t.did&&Math.abs(x-t.x)<=t.sx/2&&Math.abs(z-t.z)<=t.sz/2&&y<=t.h+.12&&(!best||t.h>best.h))best=t;return best}function applyMapDestroy(x,y,z,r=1.35,fx=true){let n=0;const rr=Math.max(.7,Math.min(2.0,Number(r)||1.35));for(const b of boxes){if(!b.did||isDestroyed(b))continue;const dx=Math.max(0,Math.abs(x-b.x)-b.sx*.5),dy=Math.max(0,Math.abs(y-b.y)-b.sy*.5),dz=Math.max(0,Math.abs(z-b.z)-b.sz*.5);if(Math.hypot(dx,dy,dz)<=rr){destroyedMap.add(b.did);n++}}for(const t of terrain){if(!t.did||isDestroyed(t))continue;const dx=Math.max(0,Math.abs(x-t.x)-t.sx*.5),dz=Math.max(0,Math.abs(z-t.z)-t.sz*.5),dy=Math.max(0,y-t.h);if(Math.hypot(dx,dy,dz)<=rr*.92){destroyedMap.add(t.did);n++}}if(fx&&n>0)spawnImpact(x,y,z,[.62,.50,.34]);return n}function resetDestroyedMap(){destroyedMap.clear()}

// SWITCHYARD: two spawn yards, mid plaza, long streets and covered flank rooms.
boxes.length=0;terrain.length=0;decor.length=0;colliders.length=0;const crateProps=[],lowCover=[];
const plaster=[.67,.61,.50],brick=[.49,.38,.30],metal=[.18,.28,.32],trim=[.31,.35,.34],glass=[.22,.45,.52];
addBox(0,-.15,0,92,.3,120,[.33,.34,.32],false);
for(const x of [-44,44])addBox(x,5,0,1,10,116,brick);for(const z of [-58,58])addBox(0,5,z,88,10,1,brick);
function building(x,z,w,d,height){addBox(x,height/2,z,w,height,d,plaster);addBox(x,height+.12,z,w+.3,.25,d+.3,trim,false);for(let y=2.7;y<height-1;y+=2.6)for(let xx=x-w/2+1.3;xx<x+w/2;xx+=2.8){for(const side of [-1,1]){addBox(xx,y,z+side*(d/2+.015),1.4,1.5,.08,trim,false);addBox(xx,y+.03,z+side*(d/2+.07),1.1,1.22,.04,glass,false);}}}

// Offset objectives: west freight court, east market, north depot.
building(-33,-35,16,28,10);building(34,35,16,28,10);

function combatHouse(x,z,side){const w=13,d=17,roof=5.1;
 // Front/back doors and open side windows: all are actual collision gaps.
 for(const s of [-1,1]){for(const dx of [-4.1,4.1])addBox(x+dx,2.4,z+s*d/2,4.8,4.8,.4,plaster);addBox(x,3.6,z+s*d/2,3.5,2.4,.4,plaster);}
 for(const s of [-1,1]){addBox(x+s*w/2,.6,z,.4,1.2,d,brick);addBox(x+s*w/2,3.6,z,.4,2.4,d,plaster);for(const dz of [-7,-2,3,7])addBox(x+s*w/2,1.8,z+dz,.4,1.2,1.2,plaster);}
 const stairXInside=x+side*3.8,holeZ=z-side*.4;function roofPanel(xx,zz,ww,dd){addBox(xx,4.95,zz,ww,.3,dd,metal);terrain.push({x:xx,z:zz,sx:ww,sz:dd,h:roof,color:metal,roof:true});}roofPanel(x,z+side*5.625,w+.3,6.05);roofPanel(x,z-side*6.025,w+.3,5.25);roofPanel(x-side*2.2,holeZ,8.6,6);roofPanel(x+side*6,holeZ,1.1,6);
for(let i=0;i<20;i++){const height=(i+1)*roof/20,zz=z+side*6.1-side*i*.44;terrain.push({x:stairXInside,z:zz,sx:2.5,sz:.46,h:height,color:[.42,.45,.43],stair:true});}
terrain.push({x:stairXInside,z:z-side*2.9,sx:2.5,sz:1.2,h:roof,color:metal,roof:true});
 for(const s of [-1,1]){if(s===side){addBox(x+s*6.5,5.55,z-4.3,.3,.9,8.4,trim);addBox(x+s*6.5,5.55,z+6,.3,.9,5,trim);}else addBox(x+s*6.5,5.55,z,.3,.9,d,trim);for(const dx of [-4.4,4.4])addBox(x+dx,5.55,z+s*8.5,4.5,.9,.3,trim);}
 // Twenty accessible stair treads, each rise <= 0.26m.
 const stairX=x+side*8.5,entryZ=z+side*13;
 for(let i=0;i<20;i++){const height=(i+1)*roof/20,zz=entryZ-side*i*.6;terrain.push({x:stairX,z:zz,sx:3.2,sz:.64,h:height,color:[.39,.43,.43],stair:true});}
 // Landing turns onto roof through an opening in the parapet.
 terrain.push({x:x+side*6.9,z:z+side*1.6,sx:3,sz:3,h:roof,color:metal,roof:true});
 addBox(stairX+side*1.8,2.8,z+side*7,.15,5.6,.15,metal,false);
 cover(x-2,z-2,3,1,.85);cover(x+2,z+3,3,1,.85);
 addBox(x,4.65,z,2,.08,1,[.8,.8,.63],false);
}
combatHouse(-12,-17,-1);combatHouse(12,21,1);

building(-35,8,10,18,11);building(35,-8,10,18,11);
// Open central objective court.
// Three doors around each court, with screen walls preventing spawn sightlines.
for(const [x,z] of [[-19,29],[19,-29]]){
 addBox(x,2.3,z+8,18,4.6,1,brick);addBox(x-9,2.3,z,1,4.6,15,brick);
 addBox(x+9,2.3,z+5,1,4.6,6,brick);addBox(x+9,2.3,z-5,1,4.6,6,brick);
 addBox(x-5,2.3,z-8,8,4.6,1,brick);addBox(x+6,2.3,z-8,6,4.6,1,brick);
 addBox(x,4.75,z+5,18,.3,6,metal);
}
function cover(x,z,w=3.6,d=1.4,height=1.45){const b=addBox(x,height/2,z,w,height,d,[.36,.39,.36]);lowCover.push(b);addBox(x,height+.04,z,w+.08,.08,d+.08,trim,false);}
for(const [x,z,w,d] of [[-20,30,3,2],[-16,25,2,2],[18,-30,3,2],[22,-24,2,2],[17,3,3,2],[25,-3,3,2],[-6,39,5,1],[6,-39,5,1],[-23,0,4,1],[9,-10,4,1],[-9,10,4,1]])cover(x,z,w,d);
// Staggered gates force turns but retain wide cross connections.
addBox(-7,2,42,10,4,1.4,metal);addBox(7,2,-42,10,4,1.4,metal);
addBox(0,2,32,6,4,1.4,brick);addBox(0,2,-32,6,4,1.4,brick);
for(const [x,z] of [[-24,-8],[27,14],[-6,-34],[7,35]]){const b=addBox(x,.8,z,2.7,1.6,2.7,metal);b.hidden=true;crateProps.push({x,z});}
// Short crawl shortcut: stand height collides, crouch fits beneath lintel.
addBox(-20,2.65,3,8,2.3,3,metal);addBox(-24.5,1.9,3,1,3.8,3,brick);addBox(-15.5,1.9,3,1,3.8,3,brick);
for(const z of [-49,49]){addBox(0,.02,z,18,.025,.12,[.7,.69,.54],false);for(const x of [-10,10])addBox(x,1.2,z,1,2.4,1,z>0?C.blue:C.red);}

// Spawn-front cover. Both ends stay open for exits; collision and static render share it.
addBox(0,1.8,-45,16,3.6,1.1,metal);
// One authored half, rotated 180 degrees: identical geometry and rooftop access.
const northBoxes=boxes.filter(b=>b.z<-.001),centerBoxes=boxes.filter(b=>Math.abs(b.z)<.001&&b.x<=0);boxes.length=0;colliders.length=0;for(const b of [...centerBoxes,...centerBoxes.filter(b=>b.x<0).map(b=>({...b,x:-b.x,ry:(b.ry||0)+Math.PI})),...northBoxes,...northBoxes.map(b=>({...b,x:-b.x,z:-b.z,ry:(b.ry||0)+Math.PI}))]){boxes.push(b);if(b.solid)colliders.push(b);}
// Collision-only boundaries also stop elevated shots beyond the playable map.
for(const x of [-44,44])colliders.push({x,y:0,z:0,sx:1,sy:2000,sz:118,boundary:true});for(const z of [-58,58])colliders.push({x:0,y:0,z,sx:90,sy:2000,sz:1,boundary:true});
const northTerrain=terrain.filter(t=>t.z<0);terrain.length=0;terrain.push(...northTerrain,...northTerrain.map(t=>({...t,x:-t.x,z:-t.z})));
crateProps.length=0;for(const [x,z] of [[-24,-8],[-6,-34],[24,8],[6,34]])crateProps.push({x,z});for(const [sx,sz] of [[-30,-28],[-30,12]]){let found=null;for(let d=0;d<=8&&!found;d+=2)for(const [dx,dz] of [[d,0],[-d,0],[0,d],[0,-d]]){const x=sx+dx,z=sz+dz;const clear=(xx,zz)=>terrainHeight(xx,zz,.4)<.12&&!colliders.some(b=>Math.abs(xx-b.x)<b.sx/2+1.7&&Math.abs(zz-b.z)<b.sz/2+1.7&&b.y+b.sy/2>.2&&b.y-b.sy/2<2.8);if(clear(x,z)&&clear(-x,-z)&&!crateProps.some(p=>Math.hypot(p.x-x,p.z-z)<7)){found={x,z};break;}}if(found)crateProps.push(found,{x:-found.x,z:-found.z});}lowCover.length=0;for(const b of boxes)if(b.sy<1.6&&b.sy>.7)lowCover.push(b);
const healthPacks=[{x:-23,z:-13,amount:35},{x:23,z:13,amount:35},{x:-9,z:-35,amount:35},{x:9,z:35,amount:35}];for(const pack of healthPacks)pack.timer=0;

for(const t of terrain)if(t.roof&&!boxes.some(b=>Math.abs(b.x-t.x)<.01&&Math.abs(b.z-t.z)<.01&&Math.abs(b.sx-t.sx)<.01&&Math.abs(b.sz-t.sz)<.01&&b.sy<.5)){addBox(t.x,t.h-.1,t.z,t.sx,.2,t.sz,t.color);}
for(const t of terrain)if(t.stair){const stepBox=addBox(t.x,t.h/2,t.z,t.sx,t.h,t.sz,t.color);stepBox.stepCollider=true;t.batched=true;}

const objectiveCourts=[{x:-19,z:29},{x:0,z:0},{x:19,z:-29}];
function overlapsCourt(o,padding=0){return objectiveCourts.some(f=>Math.abs(o.x-f.x)<(o.sx||0)/2+3.2+padding&&Math.abs(o.z-f.z)<(o.sz||0)/2+3.2+padding);}
for(let i=boxes.length-1;i>=0;i--)if(boxes[i].hidden||overlapsCourt(boxes[i])&&boxes[i].y+boxes[i].sy/2>.2&&boxes[i].sy<2){const b=boxes.splice(i,1)[0],j=colliders.indexOf(b);if(j>=0)colliders.splice(j,1);}
for(let i=lowCover.length-1;i>=0;i--)if(!boxes.includes(lowCover[i]))lowCover.splice(i,1);
for(let i=decor.length-1;i>=0;i--)if(overlapsCourt({...decor[i],sx:3,sz:3}))decor.splice(i,1);
healthPacks.push({x:-8,z:46,amount:35,timer:0},{x:8,z:-46,amount:35,timer:0});
// Relocate pickup sites which intersect structures; preserve mirrored pairs.
function pickupClear(x,z,r){return terrainHeight(x,z,.4)<.1&&!objectiveCourts.some(f=>Math.abs(x-f.x)<3.2+r&&Math.abs(z-f.z)<3.2+r)&&!colliders.some(b=>b.y+b.sy/2>.15&&b.y-b.sy/2<2&&Math.abs(x-b.x)<b.sx/2+r&&Math.abs(z-b.z)<b.sz/2+r);}
for(const list of [crateProps,healthPacks])for(const p of list.filter(p=>p.z<0)){const mate=list.find(q=>q.x===-p.x&&q.z===-p.z);if(!mate)continue;const ox=p.x,oz=p.z;let found=false;for(let r=0;r<=12&&!found;r++)for(const [dx,dz] of [[r,0],[-r,0],[0,r],[0,-r],[r,r],[-r,-r]]){const x=ox+dx,z=oz+dz;if(pickupClear(x,z,1)&&pickupClear(-x,-z,1)&&!list.some(q=>q!==p&&q!==mate&&Math.hypot(q.x-x,q.z-z)<3)){p.x=x;p.z=z;mate.x=-x;mate.z=-z;found=true;break;}}
}

function clearFloorLineSegments(z,width,depth){let spans=[[-width/2,width/2]];for(const b of colliders){if(b.hidden||b.y+b.sy/2<.02||b.y-b.sy/2>.2||Math.abs(z-b.z)>b.sz/2+depth/2+.12)continue;const left=b.x-b.sx/2-.16,right=b.x+b.sx/2+.16,next=[];for(const [a,c] of spans){if(right<=a||left>=c){next.push([a,c]);continue;}if(left>a)next.push([a,left]);if(right<c)next.push([right,c]);}spans=next;}return spans.filter(([a,b])=>b-a>.05);}
for(const [z,color] of [[30,C.blue],[-30,C.red]])for(const [a,b] of clearFloorLineSegments(z,22,.22))addBox((a+b)/2,.012,z,b-a,.024,.22,color,false);

function segmentAabb(ax,ay,az,bx,by,bz,minx,miny,minz,maxx,maxy,maxz){
 let t0=0,t1=1,dx=bx-ax,dy=by-ay,dz=bz-az;
 for(const [a,d,lo,hi] of [[ax,dx,minx,maxx],[ay,dy,miny,maxy],[az,dz,minz,maxz]]){
  if(Math.abs(d)<1e-8){if(a<lo||a>hi)return null;continue}
  let u0=(lo-a)/d,u1=(hi-a)/d;if(u0>u1){const q=u0;u0=u1;u1=q}t0=Math.max(t0,u0);t1=Math.min(t1,u1);if(t0>t1)return null;
 }return t0;
}


const navGrid=new Map(),navSize=2;const navKey=(x,z)=>x+','+z;
for(let x=-21;x<=21;x++)for(let z=-28;z<=28;z++){const wx=x*2,wz=z*2;if(!colliders.some(o=>o.y-o.sy/2<1.92&&Math.abs(wx-o.x)<o.sx/2+.65&&Math.abs(wz-o.z)<o.sz/2+.65))navGrid.set(navKey(x,z),{x:wx,z:wz});}
function nearestNav(x,z){let best=null,d=Infinity,tie=-Infinity;for(const [k,n] of navGrid){const q=(n.x-x)**2+(n.z-z)**2;const score=n.x*Math.sign(x)+n.z*Math.sign(z);if(q<d-1e-8||Math.abs(q-d)<1e-8&&score>tie){d=q;best=k;tie=score;}}return best;}
function navRoute(x,z,gx,gz,lane=0){const start=nearestNav(x,z),goal=nearestNav(gx,gz);if(!start||!goal)return [];const open=[start],parent=new Map([[start,null]]),cost=new Map([[start,0]]),closed=new Set(),target=navGrid.get(goal);let visits=0;while(open.length&&visits++<2500){let best=0,score=Infinity;for(let i=0;i<open.length;i++){const n=navGrid.get(open[i]),f=cost.get(open[i])+Math.hypot(n.x-target.x,n.z-target.z);if(f<score){score=f;best=i;}}const k=open.splice(best,1)[0];if(k===goal)break;if(closed.has(k))continue;closed.add(k);const [cx,cz]=k.split(',').map(Number);for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]){const key=navKey(cx+dx,cz+dz);if(!navGrid.has(key)||closed.has(key))continue;if(dx&&dz&&(!navGrid.has(navKey(cx+dx,cz))||!navGrid.has(navKey(cx,cz+dz))))continue;const n=navGrid.get(key),value=cost.get(k)+Math.hypot(dx,dz)*2+Math.abs(n.x-lane)*.12;if(value<(cost.get(key)??Infinity)){cost.set(key,value);parent.set(key,k);if(!open.includes(key))open.push(key);}}}if(!parent.has(goal))return [];const route=[];for(let k=goal;k&&k!==start;k=parent.get(k))route.push(navGrid.get(k));return route.reverse();}

function botTryMove(b,ai,dx,dz,spd,dt){if(b.crouch)spd*=.6;
 const L=Math.hypot(dx,dz)||1,fx=dx/L,fz=dz/L;
 let mx=fx*spd,mz=fz*spd;
 const tryStep=(vx,vz)=>{const nx=b.x+vx*dt,nz=b.z+vz*dt;if(!collides(nx,nz,b)){b.x=nx;b.z=nz;b.tvx=vx;b.tvz=vz;return true}return false};
 if(tryStep(mx,mz)){ai.stuck=0;return}
 ai.stuck=(ai.stuck||0)+dt; const side=ai.avoidSide||ai.strafe||1;
 // 장애물을 만나면 좌우 우회 방향을 실제 충돌 검사로 선택한다.
 const lx=-fz*spd*.95, lz=fx*spd*.95, rx=fz*spd*.95, rz=-fx*spd*.95;
 const first=side>0?[lx,lz]:[rx,rz],second=side>0?[rx,rz]:[lx,lz];
 if(tryStep(first[0]+mx*.22,first[1]+mz*.22))return;
 if(tryStep(second[0]+mx*.22,second[1]+mz*.22)){ai.avoidSide=-side;return}
 ai.avoidSide=-side;b.tvx=b.tvz=0;
}
function shotWallHit(q,x,y,z){let best={type:'none',t:1.01};for(const o of spatialCandidates(colliders,q.x,q.z,x,z,.045)){if(isDestroyed(o))continue;const pad=.045,t=segmentAabb(q.x,q.y,q.z,x,y,z,o.x-o.sx/2-pad,o.y-o.sy/2-pad,o.z-o.sz/2-pad,o.x+o.sx/2+pad,o.y+o.sy/2+pad,o.z+o.sz/2+pad);if(t!=null&&t<best.t)best={type:'wall',obj:o,t};}return best;}

function overlaps(x,z,b,r=.38){return x+r>b.x-b.sx/2&&x-r<b.x+b.sx/2&&z+r>b.z-b.sz/2&&z-r<b.z+b.sz/2}function collides(x,z,entity){const feet=entity.y-(entity.eyeHeight||1.68),top=feet+(entity.crouch?1.33:1.92);for(const b of colliders)if(!isDestroyed(b)&&overlaps(x,z,b,b.stepCollider?.18:.38)&&top>b.y-b.sy/2+.03&&feet<b.y+b.sy/2-.03)return true;return false}
function chooseSpawnPoint(team,id,slot=0,flags={}){const owned=Object.keys(FLAG_POS).filter(k=>flags[k]===team);if(!owned.includes(id))return{x:team==='blue'?0:0,z:team==='blue'?49:-49,y:1.68};const f=FLAG_POS[id];for(let i=0;i<12;i++){const a=(slot+i)*2.399963,r=i<8?1.8:2.5,x=f.x+Math.cos(a)*r,z=f.z+Math.sin(a)*r,y=terrainHeight(x,z,.4)+1.68;if(!collides(x,z,{y,eyeHeight:1.68,crouch:false}))return{x,y,z};}return{x:0,z:team==='blue'?49:-49,y:1.68};}

const FLAG_POS={A:{x:-19,z:29},B:{x:0,z:0},C:{x:19,z:-29}};
return {boxes,terrain,colliders,crateProps,healthPacks,lowCover,terrainHeight,segmentAabb,shotWallHit,navRoute,botTryMove,collides,chooseSpawnPoint,applyMapDestroy,destroyedMap,FLAG_POS};
}
