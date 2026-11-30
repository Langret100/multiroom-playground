// Host simulates the original jelly physics. Worker owns roster, color assignment, start and final result.
export function createMalrang(roster,host,stamp=Date.now(),random=Math.random){
 const colors=[0,1,2,3,4];for(let i=4;i>0;i--){const j=Math.floor(random()*(i+1));[colors[i],colors[j]]=[colors[j],colors[i]];}
 return {matchId:`ml:${stamp}:${Math.floor(random()*0xffffffff)}`,host,roster:roster.map((p,i)=>({...p,color:colors[i]})),ready:new Set(),compactReady:new Set(),wireVersion:1,go:false,ended:false,lastWorld:0,rates:new Map(),latest:null,serial:0};
}
export function malrangPublic(m){return {matchId:m.matchId,host:m.host,roster:m.roster,go:m.go,mode:m.mode||'normal'};}
export function cleanMalrangInput(d){if(!['down','move','up','cancel'].includes(d.kind)||!Number.isFinite(d.x)||!Number.isFinite(d.y))return null;return {kind:d.kind,x:Math.max(0,Math.min(960,d.x)),y:Math.max(0,Math.min(540,d.y)),...(d.kind==='down'&&Number.isInteger(d.memberId)&&d.memberId>=1&&d.memberId<=30?{memberId:d.memberId}:{})};}
// Each group has [color, member IDs, x,y,... visual values]. Exactly six unique IDs per color.
export function validateMalrangWorld(m,d){
 if(!Array.isArray(d.groups)||d.groups.length>30||!Number.isSafeInteger(d.serial)||d.serial<=m.serial)return null;
 const totals=[0,0,0,0,0],ids=new Set(),six=[],colors=new Map();
 for(const g of d.groups){if(!Array.isArray(g)||(g.length!==43&&g.length!==23)||!Number.isInteger(g[0])||g[0]<0||g[0]>4||!Array.isArray(g[1])||g[1].length<1||g[1].length>6||g.slice(2).some(x=>typeof x!=='number'||!Number.isFinite(x)||Math.abs(x)>1e6))return null;
  for(const id of g[1]){if(!Number.isInteger(id)||id<1||id>30||ids.has(id))return null;ids.add(id);colors.set(id,g[0]);}totals[g[0]]+=g[1].length;if(g[1].length===6)six.push(g[0]);}
 const missing=d.pending||[];if(!Array.isArray(missing)||missing.length>30||missing.length&&m.mode!=='hard')return null;
 for(const pair of missing){if(!Array.isArray(pair)||pair.length!==2)return null;const [color,id]=pair;if(!Number.isInteger(color)||color<0||color>4||!Number.isInteger(id)||id<1||id>30||ids.has(id))return null;ids.add(id);colors.set(id,color);totals[color]++;}
 if(totals.some(n=>n!==6)||six.length>1)return null;
 if(m.colors&&[...colors].some(([id,c])=>m.colors.get(id)!==c))return null;
 const winner=six.length?m.roster.find(p=>p.color===six[0]):null;if(six.length&&!winner)return null;
 if(!m.colors)m.colors=colors;
 return {groups:d.groups,serial:d.serial,gearAngle:Number.isFinite(d.gearAngle)?d.gearAngle:0,winner:winner?.sid||null};
}
