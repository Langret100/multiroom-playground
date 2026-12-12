// Server-owned party round. Only the owning socket receives its secret words.
const DEFAULTS=[['학교','급식','친구'],['사과','우유','게임'],['바다','여름','수영'],['토끼','고양이','강아지']];
export const cleanWords=raw=>[...new Set((Array.isArray(raw)?raw:[]).map(w=>String(w).normalize('NFC').trim().toLowerCase()).filter(w=>/^[가-힣a-z0-9]{1,16}$/i.test(w)))].slice(0,5);
export function forbiddenMatch(text,word){
 const tokens=String(text).normalize('NFC').toLowerCase().match(/[가-힣a-z0-9]+/gi)||[];
 // Exact word or common Korean particle; not a substring of unrelated words.
 return tokens.some(t=>t===word||(/[가-힣]$/.test(word)&&t.startsWith(word)&&/^(은|는|이|가|을|를|에|에서|에게|한테|와|과|도|만|까지|부터|처럼|랑|이랑|으로|로|의|요|이다|입니다)$/.test(t.slice(word.length))));
}
export class ForbiddenRound {
 constructor(roster,at){this.players=new Map(roster.map((p,i)=>[String(p.id),{nick:String(p.nick||'플레이어'),seat:p.seat??i,score:100,hits:0,elim:false,ready:false,words:[],lastSpeak:0,lastChat:0,lastText:''}]));this.phase='keyword';this.deadline=at+20000;this.startedAt=0;this.serial=0;this.events=[];this.reason='';}
 event(e){this.events.push({id:++this.serial,...e});if(this.events.length>32)this.events.shift();}
 submit(id,words,at){const p=this.players.get(id);if(!p||p.ready||p.elim||this.phase!=='keyword')return false;const list=cleanWords(words);if(!list.length)return false;p.words=list;p.ready=true;if([...this.players.values()].every(p=>p.ready||p.elim))this.begin(at);return true;}
 begin(at){if(this.phase!=='keyword')return;for(const p of this.players.values()){if(!p.ready){p.words=DEFAULTS[p.seat%DEFAULTS.length]||DEFAULTS[0];p.ready=true;}p.lastSpeak=at;}this.phase='playing';this.startedAt=at;this.deadline=at+200000;this.checkEnd();}
 damage(id,n,why,word='',owners=[]){const p=this.players.get(id);if(!p||p.elim)return;const loss=Math.min(n,p.score);p.score-=loss;if(!p.score)p.elim=true;for(const owner of owners){const o=this.players.get(owner);if(o&&!o.elim){o.hits++;o.score=Math.min(100,o.score+10);}}this.event({kind:'penalty',uid:id,loss,why,word,owners});}
 chat(id,raw,at){const p=this.players.get(id);if(this.phase!=='playing'||!p||p.elim||at>=this.deadline)return false;const text=String(raw||'').normalize('NFC').trim().replace(/\s+/g,' ').slice(0,100);if(!text||at-p.lastChat<500)return false;p.lastChat=at;if(text.toLowerCase()===p.lastText){this.damage(id,10,'spam');this.checkEnd();return true;}p.lastText=text.toLowerCase();p.lastSpeak=at;this.event({kind:'chat',uid:id,text});const matches=[];for(const [owner,o] of this.players){if(owner===id||o.elim)continue;const word=o.words.find(w=>forbiddenMatch(text,w));if(word)matches.push({owner,word});}if(matches.length)this.damage(id,30,'kw',matches[0].word,matches.map(m=>m.owner));this.checkEnd();return true;}
 exit(id,at){const p=this.players.get(id);if(!p||p.elim||this.phase==='over')return false;p.score=0;p.elim=true;this.event({kind:'penalty',uid:id,loss:0,why:'exit',owners:[]});if(this.phase==='keyword'&&[...this.players.values()].every(p=>p.ready||p.elim))this.begin(at);this.checkEnd();return true;}
 checkEnd(){if([...this.players.values()].filter(p=>!p.elim).length<=1){this.phase='over';this.reason='elim';}}
 tick(at){if(this.phase==='over')return false;if(this.phase==='keyword'){if(at<this.deadline)return false;this.begin(at);return true;}if(at>=this.deadline){this.phase='over';this.reason='time';return true;}let changed=false;for(const [id,p] of this.players){if(!p.elim&&at-p.lastSpeak>=30000){p.lastSpeak=at;this.damage(id,30,'sil');changed=true;}}if(changed)this.checkEnd();return changed;}
 public(at){return {phase:this.phase,deadline:this.deadline,startedAt:this.startedAt,serverNow:at,reason:this.reason,serial:this.serial,players:Object.fromEntries([...this.players].map(([id,p])=>[id,{nick:p.nick,seat:p.seat,score:p.score,hits:p.hits,elim:p.elim,ready:p.ready,lastSpeak:p.lastSpeak}])),events:this.events.slice()};}
}
