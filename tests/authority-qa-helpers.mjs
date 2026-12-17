import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
export const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
export const release=read('cf-worker/src/index.js').match(/const PROTOCOL_VERSION = "([^"]+)"/)[1];
// Cache keys belong to the changed asset, not to every Worker release. An
// unchanged asset may keep its previous key only while its actual bytes match.
const cacheScope=JSON.parse(read('tests/cache-scope-qa31.json'));
export function cacheMatches(src,file){
 const prior=cacheScope[file];
 if(prior){const actual=createHash('sha256').update(fs.readFileSync(new URL('../'+prior.path,import.meta.url),'latin1').replace(/\r\n/g,'\n'),'latin1').digest('hex');return actual===prior.sha256&&src.includes(file+'?v='+prior.version);}
 return src.includes(file+'?v='+release);
}
export function starpaintInputContract(){
 const src=read('games/starpaint/index.html');const fn=src.match(/^function sendPlayerState\([^\n]+/m)?.[0];assert.ok(fn,'client input function missing');
 const messages=[],ctx=vm.createContext({bridge:{ready:true,sid:'a',isHost:false},game:{sessionBootstrapPending:false,over:false,round:1,players:{a:{x:1,y:2}}},input:{right:true,left:false,jumpSeq:1,pickSeq:2,useSeq:3,swapSeq:4,shotAngleDeg:35,shotPower:.5},lastPlayerSent:0,serverAuthority:true,parent:{postMessage:m=>messages.push(m)}});vm.runInContext(fn,ctx);
 ctx.sendPlayerState(100,true);assert.equal(messages.length,1);assert.equal(messages[0].type,'pb_input');assert.equal(messages[0].input.useSeq,3);assert.equal(messages[0].input.right,true);assert.equal('x' in messages[0].input,false);ctx.sendPlayerState(101);assert.equal(messages.length,1);ctx.input.right=false;ctx.sendPlayerState(102,true);assert.equal(messages.length,2);assert.equal(messages[1].input.right,false);
 const room=read('js/pages/room.js');assert.ok(room.includes('if(["pb_player","pb_state","pb_over"].includes(d.type))return;'));assert.match(room,/if \(d.type === "pb_input"\)\{[\s\S]{0,140}room.send\("pb_input"/);
}
export function nativeAdapterContract(){
 const source=read('js/core/net.js'),start=source.indexOf('  function translateIn('),end=source.indexOf('  class CFClient',start),ctx=vm.createContext({});vm.runInContext(source.slice(start,end),ctx);
 for(const t of ['tg_item','tg_puzzle','sc_players','sc_ball','sc_goal','sc_math_ack','sc_round_state','sc_round_progress','sc_score_sync','pb_state','pb_quiz','mx_msg','br_msg']){const d={seq:1};const m=ctx.translateIn('room',{t,d});assert.equal(m.type,t);assert.deepEqual(m.payload,d);}
}
