import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src=fs.readFileSync(new URL('../js/pages/room.js',import.meta.url),'utf8');
const start=src.indexOf('  window.addEventListener("message", (e)=>{',src.indexOf('const SOCCER_BRIDGE_TYPES'));
const end=src.indexOf('  let client = null;',start);
assert.ok(start>=0&&end>start);
function harness(id,practice=false){
 const main={},old={},sent=[],actions=[];let handler;
 const ctx={window:{addEventListener:(name,fn)=>{assert.equal(name,'message');handler=fn;}},location:{origin:'https://test.example'},coop:{active:true,meta:{id},practice},duel:{active:false,iframeEl:{contentWindow:main}},cpuFrame:{},room:{send:(type,payload)=>sent.push({type,payload})},SOCCER_BRIDGE_TYPES:new Set(['sc_pos','sc_math_submit','sc_sync','sc_compat','sc_ball','sc_goal','sc_stun']),localSoloModes:new Set(['mathfront','starpaint','soccer','backrooms3d','suhaktokki']),exitGameFullscreen:()=>actions.push('exit'),leaveToLobby:()=>actions.push('leave'),mySessionId:'p1'};
 vm.runInNewContext(src.slice(start,end),ctx);
 return {sent,actions,post:(type,data={},source=main,origin=ctx.location.origin)=>handler({data:{type,gameId:id,...data},source,origin}),old};
}
test('Mathfront local practice never sends input or leaves online room',()=>{const h=harness('mathfront',true);h.post('mf_msg',{msg:{kind:'fire'}});h.post('mf_quit');assert.equal(h.sent.length,0);assert.deepEqual(h.actions,['exit']);});
test('Mathfront online input and leave still route',()=>{const h=harness('mathfront');h.post('mf_msg',{msg:{kind:'fire'}});h.post('mf_quit');assert.equal(h.sent[0].type,'mf_msg');assert.deepEqual(h.actions,['leave']);});
test('Starpaint only sends input and sync, not former host snapshots/results',()=>{const h=harness('starpaint');for(const k of ['pb_player','pb_state','pb_over','pb_input','pb_sync'])h.post(k,{input:{jump:true},loaded:true});assert.deepEqual(h.sent.map(x=>x.type),['pb_input','pb_sync']);});
test('Soccer legacy host messages blocked, input and important action sequence preserved',()=>{const h=harness('soccer');for(const k of ['sc_compat','sc_goal','sc_ball','sc_stun'])h.post(k);h.post('sc_pos',{stateSeq:9,kickAt:8,dx:1});h.post('sc_math_submit',{answer:3});assert.deepEqual(h.sent.map(x=>x.type),['sc_pos','sc_math_submit']);assert.equal(h.sent[0].payload.kickAt,8);});
test('Togester old host puzzle routes blocked, player and shared box inputs retained',()=>{const h=harness('togester');for(const k of ['tg_button','tg_buttons','tg_puzzle','tg_boxes','tg_level','tg_reset'])h.post(k);h.post('tg_state',{state:{x:12},force:true});h.post('tg_box_impulse',{dx:2});assert.deepEqual(h.sent.map(x=>x.type),['tg_state','tg_box_impulse']);});
test('old frame and cross-origin messages ignored; tagged mobile input still works and practice stays local',()=>{const h=harness('starpaint');h.post('pb_input',{},h.old);h.post('pb_input',{},null,'https://wrong.example');h.post('pb_input',{},null);assert.equal(h.sent.length,1);const p=harness('starpaint',true);p.post('pb_input',{},null);p.post('pb_quit',{},null);assert.equal(p.sent.length,0);assert.deepEqual(p.actions,['exit']);});
