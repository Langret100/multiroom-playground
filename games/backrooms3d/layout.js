// Deterministic map shared by browser and authoritative catch checks. No runtime RNG or DOM.
// Top row of the hunter's locked spawn room (9x9 cells). Clients place the room mesh from it.
const MONSTER_ROOM_Y=20;
function buildBackroomsLayout(seed){
  const GW=115,GH=115;let rng=Number(seed)>>>0;
  const random=()=>((rng=(Math.imul(rng,1664525)+1013904223)>>>0)/4294967296);
  // Connected room graph: stable hub and hunter spawn, ten distinct wings, loops and
  // narrow links. Never lay random walls over completed rooms or corridor exits.
  const grid = Array.from({length:GH}, ()=>Array(GW).fill(1));
  function carveRect(x,y,w,h){
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)if(i>1&&j>1&&i<GW-2&&j<GH-2)grid[j][i]=0;
  }
  const hubSize=14,hubX0=Math.floor(GW/2-hubSize/2),hubY0=Math.floor(GH/2-hubSize/2);
  const rooms=[{cx:GW/2,cy:GH/2,rx:hubX0,ry:hubY0,rw:hubSize,rh:hubSize,theme:'hub'}];
  carveRect(hubX0,hubY0,hubSize,hubSize);
  // Compact town: the ten wings sit closer to the hub (factor .56) so corridors are short
  // enough to break line of sight and actually escape, instead of 100 m straight halls.
  const K=.56,C=GW/2,roomSlots=[[18,22],[43,25],[80,25],[100,22],[18,57],[99,57],[18,94],[43,90],[80,90],[100,94]].map(([x,y])=>[Math.round(C+(x-C)*K),Math.round(C+(y-C)*K)]);
  for(const [sx,sy] of roomSlots){
    const rw=9+Math.floor(random()*4),rh=9+Math.floor(random()*4);
    const rx=Math.round(sx-rw/2+random()*4-2),ry=Math.round(sy-rh/2+random()*4-2);
    carveRect(rx,ry,rw,rh);rooms.push({cx:rx+rw/2,cy:ry+rh/2,rx,ry,rw,rh,theme:'plain'});
  }
  function carveHall(x1,y1,x2,y2,horizontalFirst=true){
    let x=Math.floor(x1),y=Math.floor(y1);const tx=Math.floor(x2),ty=Math.floor(y2);
    const stamp=()=>carveRect(x-1,y-1,3,3);
    const walkX=()=>{while(x!==tx){stamp();x+=Math.sign(tx-x);}stamp();};
    const walkY=()=>{while(y!==ty){stamp();y+=Math.sign(ty-y);}stamp();};
    if(horizontalFirst){walkX();walkY();}else{walkY();walkX();}
  }
  // Minimum spanning tree plus perimeter loops: all chambers reachable, alternate escape routes.
  const connected=new Set([0]);
  while(connected.size<rooms.length){
    let best=null,dist=Infinity;
    for(const a of connected)for(let b=1;b<rooms.length;b++)if(!connected.has(b)){
      const d=Math.abs(rooms[a].cx-rooms[b].cx)+Math.abs(rooms[a].cy-rooms[b].cy);
      if(d<dist){dist=d;best=[a,b];}
    }
    const [a,b]=best;carveHall(rooms[a].cx,rooms[a].cy,rooms[b].cx,rooms[b].cy,random()<.5);connected.add(b);
  }
  for(const [a,b] of [[1,2],[2,3],[3,4],[4,6],[6,10],[10,9],[9,8],[8,7],[7,5],[5,1],[0,8],[0,9]]){
    carveHall(rooms[a].cx,rooms[a].cy,rooms[b].cx,rooms[b].cy,random()<.5);
  }
  const mCells=9,mRx=Math.floor(GW/2-mCells/2),mRy=MONSTER_ROOM_Y,mDoorX=Math.floor(GW/2),mDoorY=mRy+mCells-1;
  carveRect(mRx,mRy,mCells,mCells);carveHall(mDoorX,mDoorY,mDoorX,GH/2);
  const themePool = ["pool","play","ball","storage","plain","plain","plain","plain","plain","plain"];
  for(let i=1;i<rooms.length;i++){
    rooms[i].theme = themePool[(i-1) % themePool.length];
  }
  return {grid,rooms,monster:{x:mRx,y:mRy,n:mCells}};
}
function backroomsClearLine(grid,a,b){
  const cell=3.2,gw=115,gh=115,dx=b.x-a.x,dz=b.z-a.z,steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.2));
  for(let i=0;i<=steps;i++){
    const x=a.x+dx*i/steps,z=a.z+dz*i/steps,gx=Math.round(x/cell+gw/2),gy=Math.round(z/cell+gh/2);
    if(grid[gy]?.[gx]!==0)return false;
  }
  return true;
}
globalThis.BackroomsLayout={buildBackroomsLayout,backroomsClearLine,MONSTER_ROOM_Y};
