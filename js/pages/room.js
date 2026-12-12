// Limit browser history/side-button navigation only while Mathfront is active.
let mathfrontHistoryGuard=false;
function mathfrontCombatActive(){return !!(window.__roomCoop?.active&&window.__roomCoop?.meta?.id==='mathfront'&&document.body.classList.contains('in-game')&&!window.__fsNavigating);}
function installMathfrontNavigationGuard(){if(mathfrontHistoryGuard)return;mathfrontHistoryGuard=true;history.pushState({...history.state,mfCombatGuard:true},'',location.href);}
window.addEventListener('popstate',()=>{if(mathfrontCombatActive()){history.pushState({...history.state,mfCombatGuard:true},'',location.href);}else mathfrontHistoryGuard=false;});
window.navigation?.addEventListener('navigate',e=>{if(mathfrontCombatActive()&&e.navigationType==='traverse'&&e.cancelable)e.preventDefault();});
for(const type of ['pointerdown','mousedown','mouseup','auxclick'])window.addEventListener(type,e=>{if(mathfrontCombatActive()&&[2,3,4].includes(e.button))e.preventDefault();},{capture:true,passive:false});
window.addEventListener('keydown',e=>{if(mathfrontCombatActive()&&((e.altKey&&['ArrowLeft','ArrowRight'].includes(e.code))||['BrowserBack','BrowserForward'].includes(e.key))){e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
function mathfrontLocalReturnBlocked(reason){const game=window.__roomCoop;return !!(game?.active&&!game.practice&&game.meta?.id==='mathfront'&&window.__roomRef?.state?.phase==='playing'&&!window.__fsNavigating&&reason!=='mathfront-server-return');}
function lobbyTeamMode(state){return ['mathfront','soccer'].includes(state.mode)||['bloomshot','waterblast','starpaint'].includes(state.mode)&&state.battleMode==='team'||state.mode==='dungeonwarden'&&state.dungeonMode==='arena-team';}
// Mathfront owns its touch controls inside its iframe.
{const style=document.createElement('style');style.textContent='body.in-game:has(#duelFrame[src*="/mathfront/"]) .controls{display:none!important}';document.head.appendChild(style);}

  // Fullscreen game mode (hide chat/side panels while playing)
  function enterGameFullscreen(){
    // entering gameplay should always use the real room phase
    forceLobbyUI = false;
    try{ document.body.classList.add("in-game"); }catch(_){}
    // Stop room BGM while the embedded game is running (games may have their own audio)
    try{ window.__bgmBattleHandle?.stop?.(); }catch(_){}
    try{ const el = document.getElementById('bgmBattle'); if (el) el.pause(); }catch(_){}
    try{
      // ensure duel UI/frame is visible
      duel.ui?.duelUI?.classList.remove("hidden");
      duel.ui?.frameWrap?.classList.remove("hidden");
      duel.ui?.spectate?.classList.add("hidden");
    }catch(_){}
    try{ window.scrollTo(0,0); }catch(_){ }
    try{ setTogesterDock(isTogesterActive()); }catch(_){ }
  }

  function exitGameFullscreen(reason=''){if(mathfrontLocalReturnBlocked(reason)){window.__mathfrontBlockedReturn={reason:reason||'unscoped-local-return',matchId:window.__roomCoop?.startPayload?.matchId||'',at:performance.now()};return;}
    const localPractice=window.__roomCoop;
    if(localPractice?.practice){
      clearTimeout(localPractice.soloReturnTimer);localPractice.soloReturnTimer=null;
      localPractice.active=false;localPractice.practice=false;localPractice.meta=null;
      localPractice.iframeLoaded=false;localPractice.iframeReady=false;
    }
    try{ document.body.classList.remove("in-game"); }catch(_){ }

    // Proactively stop audio that may continue playing after returning to the room.
    // (Some embedded games create looping Audio elements that survive UI hide.)
    try{
      const stopMsg = { type: "stop_audio", reason: "exit" };
      try{ if (typeof postToMain === "function") postToMain(stopMsg); }catch(_){ }
      try{ if (typeof postToMathExplorer === "function") postToMathExplorer(stopMsg); }catch(_){ }
    }catch(_){ }

    
    // Stop any <audio> elements on the room page itself.
    try{
      const auds = Array.from(document.querySelectorAll('audio')||[]);
      for (const a of auds){ try{ a.pause(); a.currentTime = 0; }catch(_){ } }
    }catch(_){ }
// Coop (수학토끼): when leaving the embedded game view back to the room,
    // notify the iframe so the host can remove this player from the match state.
    try{
      if (typeof postToMain === "function" && coop && coop.active && coop.meta && coop.meta.id === "suhaktokki"){
        postToMain({ type: "bridge_leave", reason: "exit" });
      }
    }catch(_){ }
    // Stop game-specific BGM when leaving the embedded gameplay
    try{ window.__stopGameBgm?.(); }catch(_){ }
    // Resume room BGM only if the user previously enabled it
    try{
      const el = document.getElementById('bgmBattle');
      if (el && localStorage.getItem('audio_enabled') === '1'){
        el.muted = false;
        el.play().catch(()=>{});
      }
    }catch(_){ }
    try{
      // Hide the game frame when not actively playing (no spectator layout needed now)
      duel.ui?.frameWrap?.classList.add("hidden");
      const fr = duel.ui?.frame;
      if (fr) fr.src = "about:blank";
    }catch(_){ }

    // Last-resort: blank any remaining iframes to guarantee embedded audio stops.
    try{
      const ifs = Array.from(document.querySelectorAll('iframe')||[]);
      for (const f of ifs){
        if (!f) continue;
        try{ f.contentWindow?.postMessage?.({ type:"stop_audio", reason:"exit" }, '*'); }catch(_){ }
        try{ f.src = 'about:blank'; }catch(_){ }
      }
    }catch(_){ }
    try{
      const dock = document.getElementById("tgDock");
      if (dock) dock.classList.add("hidden");
    }catch(_){ }
    // Reset dock layout vars (avoids residual blank space after leaving a docked game)
    try{ setTogesterDock(false); }catch(_){ }
    // A room reuses its iframe element; invalidate the old launch before another
    // game can reuse its WindowProxy, timers or bridge acknowledgement state.
    try{ window.__cleanupRoomGame?.(); }catch(_){ }
    try{ window.__refreshRoomControls?.(); }catch(_){ }
  }

  // Local UI override: when a player leaves SnakeTail mid-match ("나가기"),
  // the server match can continue for others, but this client should return
  // to the room lobby UI (ready list/button visible).
  let forceLobbyUI = false;
  // DrawAnswer: if you are left alone mid-game, auto-return to lobby UI.
  let _daAutoLeftSolo = false;

  function isTogesterActive(){
    try{
      // Prefer the latest room mode cached from the room page runtime.
      const modeId = (window.__roomModeId || "").toString();
      if (modeId) return (modeId === "togester" || modeId === "snaketail");

      // Fallbacks (best-effort)
      const coop = window.__roomCoop;
      const room = window.__roomRef;
      const id = (coop && coop.meta && coop.meta.id)
        ? coop.meta.id
        : ((room && room.state && room.state.mode) || "");
      return (id === "togester" || id === "snaketail" || id === "mathexplorer");
    }catch(_){
      return false;
    }
  }

  
function isActualMobileGameClient(){
  try{
    if (navigator.userAgentData && navigator.userAgentData.mobile === true) return true;
    const ua=String(navigator.userAgent||'');
    if (/CrOS|Windows NT|Macintosh/i.test(ua) && !/iPhone|iPad|iPod/i.test(ua)) return false;
    return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints>1 && Math.min(screen.width||9999,screen.height||9999)<900);
  }catch(_){ return false; }
}
function installMobileGameTouchGuard(frame){
  if(!isActualMobileGameClient()||!frame)return;
  try{
    const doc=frame.contentDocument||frame.contentWindow?.document;
    if(!doc||!doc.head||doc.getElementById('mobile-no-copy-callout'))return;
    const style=doc.createElement('style');
    style.id='mobile-no-copy-callout';
    style.textContent=`html,body{overscroll-behavior:none} body,body *{-webkit-touch-callout:none!important;-webkit-user-select:none!important;user-select:none!important} input,textarea,[contenteditable="true"],[contenteditable="plaintext-only"]{-webkit-touch-callout:default!important;-webkit-user-select:text!important;user-select:text!important} img,canvas{-webkit-user-drag:none!important;user-drag:none!important}`;
    doc.head.appendChild(style);
    const allowTextTarget=(t)=>{ try{return !!t?.closest?.('input,textarea,[contenteditable="true"],[contenteditable="plaintext-only"]');}catch(_){return false;} };
    doc.addEventListener('contextmenu',e=>{if(!allowTextTarget(e.target))e.preventDefault();},{capture:true});
    doc.addEventListener('selectstart',e=>{if(!allowTextTarget(e.target))e.preventDefault();},{capture:true});
  }catch(_){ }
}

function setTogesterDock(on){
    try{
      const dock = document.getElementById("tgDock");
      if (!dock) return;
      const root = document.documentElement;
      const show = !!on && document.body.classList.contains("in-game");

      dock.classList.toggle("hidden", !show);
      document.body.classList.toggle("tg-mode", !!show);

      if (!show){
        try{ root.style.setProperty("--tgDockH", "0px"); }catch(_){ }
        return;
      }

      // Measure dock height after layout so the iframe area can stop above it.
      requestAnimationFrame(()=>{
        try{
          const h = dock.getBoundingClientRect().height || dock.offsetHeight || 0;
          root.style.setProperty("--tgDockH", h + "px");
        }catch(_){ }
      });
    }catch(_){ }
  }

  function shakeOnce(){
    try{
      document.body.classList.add('shake');
      setTimeout(()=>{ try{ document.body.classList.remove('shake'); }catch(_){ } }, 380);
    }catch(_){ }
  }

// ---- BGM (best-effort autoplay; mobile may require a tap) ----
function setupBgm(audioElId, btnId){
  const audio = document.getElementById(audioElId);
  const btn = document.getElementById(btnId);
  if(!audio || !btn) return;

  // start hidden; show only if user needs to tap
  btn.style.display = "none";

  const tryPlayMuted = async () => {
    try{
      audio.loop = true;
      audio.muted = true;     // autoplay usually allowed only when muted
      audio.volume = 0.7;
      await audio.play();
      // Unmute on first user interaction
      const unlock = async () => {
        try{
          audio.muted = false;
          await audio.play();
        }catch(e){}
        window.removeEventListener("pointerdown", unlock, true);
        window.removeEventListener("touchstart", unlock, true);
        window.removeEventListener("keydown", unlock, true);
      };
      window.addEventListener("pointerdown", unlock, true);
      window.addEventListener("touchstart", unlock, true);
      window.addEventListener("keydown", unlock, true);
    }catch(e){
      // If autoplay totally blocked, show button to start
      btn.style.display = "";
    }
  };

  btn.addEventListener("click", async ()=>{
    try{
      audio.muted = false;
      await audio.play();
      btn.style.display = "none";
    }catch(e){
      // keep button visible
      btn.style.display = "";
    }
  });

  tryPlayMuted();
}

(function(){
  const { makeClient, safeText, nowHHMM, setStatus } = window.Net;

  const q = new URLSearchParams(location.search);
  const roomId = q.get("roomId") || sessionStorage.getItem("pendingRoomId");
  const isEmbedded = (q.get('embedded') === '1') && (window.parent && window.parent !== window);

  const els = {
    title: document.querySelector("#roomTitle"),
    mode: document.querySelector("#roomMode"),
    players: document.querySelector("#playersList"),
    readyBtn: document.querySelector("#readyBtn"),
    startBtn: document.querySelector("#startBtn"),
    leaveBtn: document.querySelector("#leaveBtn"),
    fullBtn: document.querySelector("#toggleFullscreen"),
    muteBtn: document.querySelector("#toggleMute"),
    status: document.querySelector("#roomStatus"),
    canvas: document.querySelector("#gameCanvas"),
    roomChatLog: document.querySelector("#roomChatLog"),
    roomChatInput: document.querySelector("#roomChatInput"),
    roomChatSend: document.querySelector("#roomChatSend"),
    tgDock: document.querySelector("#tgDock"),
    tgDockLog: document.querySelector("#tgDockLog"),
    tgDockInput: document.querySelector("#tgDockInput"),
    tgDockSend: document.querySelector("#tgDockSend"),
  };

  // ---- Mute button (shared preference with lobby) ----
  const AUDIO_KEY = 'audio_enabled';

  function _renderRoomMuteBtn(){
    const btn = els.muteBtn;
    if (!btn || !window.AudioManager) return;
    const enabled = window.AudioManager.isEnabled(AUDIO_KEY);
    btn.textContent = enabled ? '🔊' : '🔇';
    const t = enabled ? '음소거' : '음소거 해제';
    btn.title = t;
    btn.setAttribute('aria-label', t);
  }

  function _syncRoomAudio(){
    // Room BGM
    try{ window.__bgmBattleHandle && window.__bgmBattleHandle.sync && window.__bgmBattleHandle.sync(); }catch(_){ }
    // Game BGM (if initialized)
    try{ _gameBgm && _gameBgm.handle && _gameBgm.handle.sync && _gameBgm.handle.sync(); }catch(_){ }
    // Safety: if handle isn't ready yet, still apply mute to elements.
    try{
      const enabled = window.AudioManager ? window.AudioManager.isEnabled(AUDIO_KEY) : true;
      const b = document.getElementById('bgmBattle');
      if (b){
        if (!enabled){ b.muted = true; b.pause(); }
      }
      const g = document.getElementById('bgmGame');
      if (g){
        if (!enabled){ g.muted = true; g.pause(); }
      }

      // Best-effort: propagate preference into embedded game iframes
      // (some games implement their own audio and listen for audio_pref).
      try{ if (window.__roomBroadcastAudioPref) window.__roomBroadcastAudioPref(enabled); }catch(_){ }
    }catch(_){ }
  }

  // Keep UI in sync when lobby toggles preference (storage fires across frames).
  try{
    window.addEventListener('storage', (ev)=>{
      if (ev && ev.key === AUDIO_KEY){
        _renderRoomMuteBtn();
        _syncRoomAudio();
      }
    });
  }catch(_){ }

  // Also accept a direct message (useful if some browsers don't fire storage across iframes).
  window.addEventListener('message', (e)=>{
    const d = e?.data || {};
    if (!d || typeof d !== 'object') return;
    if (d.type === 'audio_pref' && typeof d.enabled === 'boolean'){
      try{ window.AudioManager && window.AudioManager.setEnabled(AUDIO_KEY, d.enabled); }catch(_){ }
      _renderRoomMuteBtn();
      _syncRoomAudio();
    }
  });

  async function toggleBrowserFullscreenLocal(){
    try{
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
      else await document.exitFullscreen?.();
    }catch(_){ }
  }

  // CPU difficulty (solo duel: 1 human + CPU)
  // Stored locally so the choice persists.
  const localSoloModes=new Set(["malrang","dungeonwarden","mathfront","backrooms3d","soccer","geumchikeo","drawanswer","waterblast","starpaint","stackga","bloomshot","suhaktokki"]);
  let dungeonMode='arena',dungeonModeWrap=null,dungeonModeSelect=null,bloomModeWrap=null,bloomModeSelect=null,mlModeWrap=null,mlModeSelect=null;
  let stackMode='items',stackModeWrap=null,stackModeSelect=null;
  let cpuDifficulty = (localStorage.getItem("cpu_difficulty") || "low").toLowerCase();
  let mathDifficulty = Number(localStorage.getItem("math_explorer_difficulty") || "1") === 2 ? 2 : 1;
  let mathDiffWrap = null;
  let mathDiffSelect = null;
  let cpuDiffWrap = null;
  let cpuDiffSelect = null;

  function mountCpuDifficultyUi(){
    try{
      const controls = document.querySelector('.playersPanel .controls');
      if (!controls) return;
      // Avoid duplicates
      if (document.getElementById('cpuDiffWrap')){
        cpuDiffWrap = document.getElementById('cpuDiffWrap');
        cpuDiffSelect = document.getElementById('cpuDiffSel');
        mathDiffWrap = document.getElementById('mathDiffWrap');
        mathDiffSelect = document.getElementById('mathDiffSel');
        return;
      }

      const wrap = document.createElement('div');
      wrap.id = 'cpuDiffWrap';
      wrap.style.display = 'none';
      wrap.style.alignItems = 'center';
      wrap.style.gap = '8px';
      wrap.style.marginBottom = '8px';
      wrap.innerHTML = `
        <span class="muted" style="font-size:13px;">CPU 난이도</span>
        <select id="cpuDiffSel" class="input" style="max-width:120px; padding:8px 10px;">
          <option value="low">하</option>
          <option value="mid">중</option>
          <option value="high">상</option>
        </select>
      `;
      // Place above the buttons
      controls.parentElement?.insertBefore(wrap, controls);

      stackModeWrap=document.createElement('div');
      stackModeWrap.style.cssText='display:none;align-items:center;gap:10px;margin:8px 0;padding:10px 14px;border:1px solid #52c8e366;border-radius:12px;background:#18334e';
      stackModeWrap.innerHTML='<span>블록쌓기 경기 방식</span><select class="input" aria-label="블록쌓기 경기 방식"><option value="normal">일반전</option><option value="items" selected>아이템전</option></select><small>아이템전: 5줄마다 특수 블록</small>';
      controls.parentElement?.insertBefore(stackModeWrap,controls);
      stackModeSelect=stackModeWrap.querySelector('select');
      stackModeSelect.addEventListener('change',()=>{stackMode=stackModeSelect.value;room?.send('stack_mode',{stackMode});});
      dungeonModeWrap=document.createElement('div');
      dungeonModeWrap.style.cssText=stackModeWrap.style.cssText;
      dungeonModeWrap.innerHTML='<span>던전 아레나 · 경기 방식</span><select class="input" aria-label="던전 아레나 경기 방식"><option value="arena">아레나 개인전</option><option value="arena-team">아레나 팀전</option><option value="dungeon">던전 모드</option></select><small>던전 모드: 방장 = 던전마스터 · 나머지 = 모험가</small>';
      controls.parentElement?.insertBefore(dungeonModeWrap,controls);dungeonModeSelect=dungeonModeWrap.querySelector('select');
      dungeonModeSelect.addEventListener('change',()=>room?.send('dw_mode',{mode:dungeonModeSelect.value}));
      bloomModeWrap=document.createElement('div');bloomModeWrap.style.cssText=stackModeWrap.style.cssText;bloomModeWrap.innerHTML='<span>경기 방식</span><select class="input" aria-label="블룸샷 경기 방식"><option value="solo">개인전</option><option value="team">팀전</option></select>';controls.parentElement?.insertBefore(bloomModeWrap,controls);bloomModeSelect=bloomModeWrap.querySelector('select');bloomModeSelect.onchange=()=>room?.send('battle_mode',{mode:bloomModeSelect.value});
      mlModeWrap=document.createElement('div');mlModeWrap.style.cssText='display:none;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:8px 0;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--text)';mlModeWrap.innerHTML='<span>말랑 라이프 · 난이도</span><select class="input" aria-label="말랑 라이프 난이도"><option value="normal">일반 모드</option><option value="hard">하드 모드 · 3분</option></select>';controls.parentElement?.insertBefore(mlModeWrap,controls);mlModeSelect=mlModeWrap.querySelector('select');mlModeSelect.onchange=()=>room?.send('ml_mode',{mode:mlModeSelect.value});
      cpuDiffWrap = wrap;
      cpuDiffSelect = wrap.querySelector('#cpuDiffSel');
      if (cpuDiffSelect){
        cpuDiffSelect.value = cpuDifficulty;
        cpuDiffSelect.addEventListener('change', ()=>{
          cpuDifficulty = (cpuDiffSelect.value || 'low').toLowerCase();
          try{ localStorage.setItem('cpu_difficulty', cpuDifficulty); }catch(_){ }
        });
      }

      // Math Explorer difficulty selector (host lobby only)
      const mwrap = document.createElement('div');
      mwrap.id = 'mathDiffWrap';
      mwrap.style.display = 'none';
      mwrap.style.alignItems = 'center';
      mwrap.style.gap = '8px';
      mwrap.style.marginBottom = '8px';
      mwrap.innerHTML = `
        <span class="muted" style="font-size:13px;">수학 탐험대 난이도</span>
        <select id="mathDiffSel" class="input" style="max-width:140px; padding:8px 10px;">
          <option value="1">기본</option>
          <option value="2">하드</option>
        </select>`;
      controls.parentElement?.insertBefore(mwrap, controls);
      mathDiffWrap = mwrap;
      mathDiffSelect = mwrap.querySelector('#mathDiffSel');
      if (mathDiffSelect){
        mathDiffSelect.value = String(mathDifficulty);
        mathDiffSelect.addEventListener('change', ()=>{
          mathDifficulty = (Number(mathDiffSelect.value) === 2) ? 2 : 1;
          try{ localStorage.setItem('math_explorer_difficulty', String(mathDifficulty)); }catch(_){ }
        });
      }
    }catch(_){ }
  }

  const previewEls = {
    wrap: document.getElementById("gamePreview"),
    thumb: document.querySelector("#gamePreview .gpThumb"),
    // NOTE: room.html에서 제목/기본설명 대신 게임별 2줄 설명만 표시
    desc: document.getElementById("previewDesc"),
    modeBadge: document.getElementById("briefingModeBadge"),
    flow: document.getElementById("briefingFlow"),
    controls: document.getElementById("briefingControls"),
    controlVisual: document.getElementById("briefingControlVisual"),
    gameHero: document.getElementById("briefingGameHero"),
    tip: document.getElementById("briefingTip"),
  };

  const BRIEFING_FLOW = {
    malrang: "색 배정 → 내 색 드래그 → 내 색 6개 모두 합체 → 승리",
    bloomshot: "정령·맵 선택 → 이동·조준 → 발사 → 최후의 생존자",
    starpaint: "색칠 점령 → 아이템 견제 → 3R 보스전 → 최종 집계",
    stackga: "블록 배치 → 줄 삭제 → 상대 압박",
    suika: "도형 낙하 → 같은 도형 합치기 → 최고 단계",
    drawanswer: "출제자 그림 → 채팅 추리 → 연속 정답",
    togester: "아이템 탐색 → 기믹 협동 → 깃발 도착",
    suhaktokki: "미션 수행 → 술래 추리 → 제한시간 생존",
    mathexplorer: "문제 해결 → 전투 보상 → 협동 성장",
    backrooms3d: "열쇠 탐색 → 잠금 해제 → 출구 탈출",
    snaketail: "금색 화살표 따라 수식 완성 → 성장 2배 → 작은 뱀 추격",
    soccer: "문제 대결 → 공방전 → 더 많은 득점",
    geumchikeo: "내 비밀 함정 단어 설정 → 대화로 유도 → 상대 감점·내 회복",
  };

  const BRIEFING_TIP = {
    malrang: "낱개만 흡수할 수 있어요. 2개 이상 합쳐진 내 말랑이를 빠르게 5번 클릭·터치하거나 벽에 부딪혀 나눠 보세요.",
    bloomshot: "바람을 보고 파워를 조절하세요. 회복은 턴을 소모하지 않으며, 파괴된 지형 아래로 떨어지면 추가 피해를 받습니다.",
    starpaint: "밟은 블록은 내 색으로 덮어쓸 수 있고, 파괴된 블록은 점수에 포함되지 않습니다.",
    stackga: "연속 삭제를 노리되 빈틈이 너무 높아지지 않게 관리하세요.",
    suika: "큰 도형을 한쪽에 모으면 다음 합체 공간을 만들기 쉽습니다.",
    drawanswer: "글자 대신 특징과 모양을 크게 그리면 팀원이 빨리 알아봅니다.",
    togester: "아이템은 장난에도 쓰이지만 버튼·상자 기믹을 풀 때 더 강력합니다.",
    suhaktokki: "혼자 다니지 말고 미션 상황과 의심 대상을 계속 공유하세요.",
    mathexplorer: "보상과 레벨업 효과를 역할에 맞춰 나누면 후반이 편해집니다.",
    backrooms3d: "열쇠 위치와 괴물의 방향을 채팅으로 짧게 공유하세요.",
    snaketail: "큰 상대의 진행 방향을 피하고 작은 먹이부터 안전하게 모으세요.",
    soccer: "공을 오래 끌기보다 패스와 태클 타이밍을 맞추는 게 유리합니다.",
    geumchikeo: "직접적인 질문보다 자연스러운 대화로 상대의 금칙어를 유도하세요.",
  };

  // ---- Game BGM (per-game music during play) ----
  const GAME_BGM_MAP = {
    malrang: "games/malrang/bgm.ogg",
    suika: "assets/audio/suikamusic.mp3",
    stackga: "assets/audio/stackmusic.mp3",
    // NOTE: soccmusic.mp3 파일은 games/soccer/ 안에 이미 있었지만 이 맵에
    // 등록이 안 되어 있어서 축구 경기 중 배경음악이 전혀 나오지 않던 버그.
    soccer: "games/soccer/soccmusic.mp3",
  };
  const _gameBgm = { el: null, handle: null, lastMode: null, primed: false };

  function _ensureGameBgm(){
    if (_gameBgm.el) return;
    _gameBgm.el = document.getElementById("bgmGame");
    if (_gameBgm.el && window.AudioManager){
      // Slightly lower than room BGM; music should sit behind gameplay.
      _gameBgm.handle = window.AudioManager.attachAudioManager(_gameBgm.el, { label: "게임 음악", storageKey: "audio_enabled", volume: 0.275 });
    }
  }

  function playGameBgm(modeId){
    _ensureGameBgm();
    const el = _gameBgm.el;
    if (!el) return;
    // Respect global mute preference (lobby mute button)
    try{ if (window.AudioManager && !window.AudioManager.isEnabled('audio_enabled')){ stopGameBgm(); return; } }catch(_){ }
    const src = GAME_BGM_MAP[modeId];
    if (!src){
      stopGameBgm();
      return;
    }
    let changed = false;
    if (_gameBgm.lastMode !== modeId || el.getAttribute("src") !== src){
      try{ el.src = src; changed = true; }catch(_){ }
      _gameBgm.lastMode = modeId;
    }
    // IMPORTANT:
    // This function can be called repeatedly (e.g., every gesture ping from an iframe).
    // Never restart the track unless the mode actually changed.
    if (changed){
      try{ el.currentTime = 0; }catch(_){ }
    }

    // Prime muted playback once (autoplay is usually allowed only when muted).
    // After that, keep the current mute state so we don't accidentally re-mute on later calls.
    if (!_gameBgm.primed){
      try{ el.muted = true; }catch(_){ }
      try{ el.play().catch(()=>{}); }catch(_){ }
      _gameBgm.primed = true;
      return;
    }

    // Don't call AudioManager.enable() here (it would flip the user's
    // saved preference and can accidentally re-enable lobby music).
    // Instead, unmute only if the preference is currently enabled.
    try{
      if (window.AudioManager && window.AudioManager.isEnabled('audio_enabled')){
        el.muted = false;
      }
    }catch(_){ }

    // If it's already playing, don't interrupt.
    try{ if (el.paused) el.play().catch(()=>{}); }catch(_){ }
  }

  function stopGameBgm(){
    const el = _gameBgm.el;
    if (!el) return;
    try{ el.pause(); }catch(_){ }
    try{ el.currentTime = 0; }catch(_){ }
    try{ el.muted = true; }catch(_){ }
    _gameBgm.primed = false;
  }

  // Expose for fullscreen helpers outside this closure
  try{ window.__playGameBgm = playGameBgm; }catch(_){ }
  try{ window.__stopGameBgm = stopGameBgm; }catch(_){ }

  function defaultModeId(){
    return (window.GAME_REGISTRY && window.GAME_REGISTRY[0] && window.GAME_REGISTRY[0].id)
      ? window.GAME_REGISTRY[0].id
      : "stackga";
  }

function renderControlGuide(meta){
  try{
    if (previewEls.gameHero){
      const img = meta?.cardImage ? `./${meta.cardImage}` : '';
      previewEls.gameHero.innerHTML = img
        ? `<img src="${img}" alt=""><div><b>${safeText(meta?.name || '게임',30)}</b><span>${safeText(meta?.category || '',40)}</span></div>`
        : '';
    }
    if (!previewEls.controlVisual) return;
    const section = (title, icon, rows, mobile=false)=>{
      const list = Array.isArray(rows) ? rows : [];
      return `<section class="controlDeviceCard${mobile?' mobile':''}"><div class="controlDeviceHead"><span aria-hidden="true">${icon}</span>${title}</div><div class="controlRows">${list.map(row=>`<div class="controlRow"><span class="controlKey">${safeText(row?.[0]||'',18)}</span><span class="controlAction">${safeText(row?.[1]||'',42)}</span></div>`).join('')}</div></section>`;
    };
    previewEls.controlVisual.innerHTML = section('PC 조작', '▣', meta?.pcControls || []) + section('모바일 조작', '▤', meta?.mobileControls || [], true);
  }catch(_){ }
}

let previewSignature='';
function updatePreview(modeId){
  const signature=JSON.stringify([modeId,room?.state?.randomGame,room?.state?.battleMode,room?.state?.dungeonMode]);
  if(signature===previewSignature)return;previewSignature=signature;
  const selected = window.gameById ? window.gameById(modeId) : null;
  const meta=room?.state?.randomGame?{...selected,name:'?',category:'?',cardImage:'assets/images/game_cards/random.webp?v=20261005',descLines:['?']}:selected;
  const label = meta?.name || modeLabel(modeId) || "-";
  const gameId = meta?.id || modeId || "";
  renderControlGuide(meta);

  // 요청사항: 방 화면에 게임별 핵심 규칙 설명을 표시
  try{
    if (previewEls.desc){
      const lines = Array.isArray(meta?.descLines) ? meta.descLines : [];
      const cleaned = lines
        .map(s => (s ?? "").toString().trim())
        .filter(Boolean)
        .slice(0, 3);

      // 2줄이 없으면 최소 1줄은 보여주기
      const fallback = cleaned.length ? cleaned : ["게임 시작 시 전체 화면으로 전환됩니다."];
      previewEls.desc.innerHTML = fallback
        .map(line => `<div>${safeText(line, 80)}</div>`)
        .join("");
    }
  }catch(_){}

  // 기존 레지스트리 정보만 이용하는 클라이언트 전용 브리핑 영역.
  try{
    if (previewEls.modeBadge){
      const kind = meta?.type === "duel" || gameId==='malrang' ? "대결" : "협동";
      const maxPlayers = Math.max(1, Number(meta?.maxClients || 4));
      previewEls.modeBadge.textContent = `${kind} · 최대 ${maxPlayers}인`;
    }
    if (previewEls.flow){
      previewEls.flow.textContent = BRIEFING_FLOW[gameId] || "준비 → 게임 시작 → 목표 달성";
    }
    if (previewEls.controls){
      previewEls.controls.textContent = "기기별 버튼과 조작을 아래에서 확인하세요.";
    }
    if (previewEls.tip){
      previewEls.tip.textContent = (BRIEFING_TIP[gameId] || '준비가 끝나면 목표를 먼저 확인하세요.') + (lobbyTeamMode(room?.state||{}) ? ' 자기 닉네임 칸을 누르면 BLUE / RED 팀이 바뀝니다.' : '');
    }
  }catch(_){}

  try{
    if (previewEls.thumb){
      previewEls.thumb.dataset.game = meta?.id || modeId || "";
      // Mobile: make "그림맞추기" fit by splitting into two lines.
      // Wider mobile threshold so long Korean game titles don't auto-wrap awkwardly
      const isMobileNarrow = window.matchMedia && window.matchMedia("(max-width: 820px)").matches;
      const hasPreviewArt = !!meta?.cardImage;
      previewEls.thumb.classList.toggle("has-art", hasPreviewArt);
      previewEls.thumb.style.backgroundImage = hasPreviewArt ? `url("./${meta.cardImage}")` : "";
      previewEls.thumb.style.backgroundSize = hasPreviewArt ? "cover" : "";
      previewEls.thumb.style.backgroundPosition = hasPreviewArt ? "center" : "";
      previewEls.thumb.classList.remove("label-drawanswer-mobile");
      previewEls.thumb.dataset.label = hasPreviewArt ? "" : (label || "").slice(0, 6);
    }
  }catch(_){}

  // 요청사항: 방 화면 상단의 모바일 조작 안내를 게임별로 표시
  // (투게스터는 하단에 PC/모바일 조작을 함께 표시)
  try{
    const sub = document.getElementById("gamePanelSub");
    if (sub){
      const isTogester = (meta && meta.id) ? (meta.id === 'togester') : (modeId === 'togester');
      const hint = (meta && meta.mobileHint) ? String(meta.mobileHint).trim() : "";
      sub.textContent = (!isTogester && hint) ? safeText(hint, 80) : "";
    }
  }catch(_){ }

  // Preview 하단 조작 안내(투게스터 등)
  try{
    const el = document.getElementById('gameControlsHint');
    if (el){
      const isTogester = (meta && meta.id) ? (meta.id === 'togester') : (modeId === 'togester');
      if (isTogester){
        const m = (meta && meta.mobileHint) ? String(meta.mobileHint).trim() : '';
        const pc = (meta && meta.pcHint) ? String(meta.pcHint).trim() : '';
        const line = [m, pc].filter(Boolean).join(' · ');
        el.textContent = line ? safeText(line, 100) : '';
        el.style.display = line ? 'block' : 'none';
      } else {
        el.textContent = '';
        el.style.display = 'none';
      }
    }
  }catch(_){ }
  if(room?.state?.randomGame){for(const key of ['desc','modeBadge','flow','tip'])if(previewEls[key])previewEls[key].textContent='?';if(previewEls.thumb){previewEls.thumb.dataset.game='random';previewEls.thumb.dataset.label='?';}}
}


  const resultEls = {
    overlay: document.getElementById("resultOverlay"),
    title: document.getElementById("resultTitle"),
    desc: document.getElementById("resultDesc"),
  };

  // Embedded iframe game state
  let duel = {
    active: null, // {gameId,aSid,bSid,aNick,bNick,roundLabel}
    meta: null,
    reportedOver: false,
    iframeReady: false,
    mxFrameWin: null,
    iframeLoaded: false,
    iframeEl: null,
    ui: {}
  };
  const CPU_SID = "__cpu__";
  let cpuFrame = {
    iframeEl: null,
    iframeReady: false,
    mxFrameWin: null,
    iframeLoaded: false,
  };
  let coop = {
    active: false,
    meta: null,
    iframeReady: false,
    mxFrameWin: null,
    soccerFrameWin: null,
    soccerLastUrgentActionId: "",
    iframeLoaded: false,
    startPayload: null,
    sentGameStart: false,
    practice: false,
    level: 1,
  };

  // Expose minimal state for helpers defined outside this IIFE (best-effort).
  try{ window.__roomCoop = coop; }catch(_){ }
  const roomGameTasks=new Set();
  function scheduleRoomGameTask(callback,delay){
    const timer=setTimeout(()=>{roomGameTasks.delete(timer);callback();},delay);
    roomGameTasks.add(timer);return timer;
  }
  window.__cleanupRoomGame=()=>{
    for(const timer of roomGameTasks)clearTimeout(timer);roomGameTasks.clear();
    clearTimeout(coop.soloReturnTimer);clearTimeout(coop._bridgeInitTimer);
    clearTimeout(window.__starpaintLocalBackTimer);window.__starpaintLocalBackTimer=null;
    coop.soloReturnTimer=coop._bridgeInitTimer=null;
    coop.active=false;coop.practice=false;coop.meta=null;coop.startPayload=null;coop._mfGameStartAck=false;
    coop.sentGameStart=false;coop.iframeLoaded=false;coop.iframeReady=false;
    coop._mxGameStartAck=false;coop._brGameStartAck=false;
    for(const key of ['mxFrameWin','soccerFrameWin','wbFrameWin','bsFrameWin','skFrameWin'])coop[key]=null;
    resetStarpaintBridgeState();
    soccerLegacyRelayState.round=soccerLegacyRelayState.pos=soccerLegacyRelayState.ball=null;
    soccerLegacyActionSticky.fields=null;soccerLegacyActionSticky.until=0;clearTimeout(soccerRelayTimer);soccerRelayTimer=0;soccerRelayLastAt=0;
    duel.active=null;duel.meta=null;duel.iframeLoaded=false;duel.iframeReady=false;
    if(duel.iframeEl)duel.iframeEl.onload=null;
    if(cpuFrame.iframeEl){cpuFrame.iframeEl.onload=null;cpuFrame.iframeEl.remove();cpuFrame.iframeEl=null;}
    cpuFrame.iframeLoaded=false;cpuFrame.iframeReady=false;
    for(const key of Object.keys(inputState))inputState[key]=false;
    lastSentMask=0;lastDuelStateSent=lastTgStateSent=lastBrStateSent=0;clearTimeout(tgRelayTimer);tgRelayTimer=0;tgRelayPending=null;
  };
  let sim = null;
  let tickRate = 20;

  // Duel/Coop iframe UI refs
  duel.ui.duelUI = document.getElementById("duelUI");
  duel.ui.duelLine = document.getElementById("duelLine");
  duel.ui.duelSub = document.getElementById("duelSub");
  duel.ui.duelBracket = document.getElementById("duelBracket");
  duel.ui.frameWrap = document.getElementById("duelFrameWrap");
  duel.ui.frame = document.getElementById("duelFrame");
  duel.ui.spectate = document.getElementById("duelSpectate");
  duel.ui.spectateScore = document.getElementById("duelSpectateScore");
  duel.ui.specGrid = document.getElementById("spectateGrid");
  duel.ui.specCanvasA = document.getElementById("specCanvasA");
  duel.ui.specCanvasB = document.getElementById("specCanvasB");
  duel.ui.specNameA = document.getElementById("specNameA");
  duel.ui.specNameB = document.getElementById("specNameB");
  duel.ui.specSplitBtn = document.getElementById("spectateSplitBtn");
  duel.ui.specSingleBtn = document.getElementById("spectateSingleBtn");
  duel.ui.specSwapBtn = document.getElementById("spectateSwapBtn");
  duel.iframeEl = duel.ui.frame;

  // Broadcast audio preference to embedded game iframes (coop/duel + hidden CPU).
  // Games may listen for {type:'audio_pref', enabled:boolean}.
  try{
    window.__roomBroadcastAudioPref = function(enabled){
      const msg = { type:'audio_pref', enabled: !!enabled };
      try{ if (duel && duel.iframeEl && duel.iframeEl.contentWindow) duel.iframeEl.contentWindow.postMessage(msg, '*'); }catch(_){ }
      try{ if (cpuFrame && cpuFrame.iframeEl && cpuFrame.iframeEl.contentWindow) cpuFrame.iframeEl.contentWindow.postMessage(msg, '*'); }catch(_){ }
    };
  }catch(_){ }

  // Spectator live view (no iframe): render latest duel_state snapshots
  const spec = {
    mode: "split", // split | single
    focus: "A",    // A | B (single mode)
    last: new Map(),
  };

  // Simple tournament UI (client-side from match/result messages)
  const bracket = {
    matches: [],
    activeIdx: -1,
    eliminated: new Set(),
    champion: null,
  };

  function setText(el, t){ if(el) el.textContent = String(t ?? ""); }

  function setDuelFrameLoading(active, gameId=''){
    try{
      const wrap = duel?.ui?.frameWrap;
      if(!wrap) return;
      wrap.classList.toggle('iframe-loading', !!active);
      if(gameId) wrap.dataset.game = String(gameId);
      if(!active) wrap.classList.add('iframe-ready');
      else wrap.classList.remove('iframe-ready');
      try{ duel?.iframeEl?.setAttribute?.('aria-busy', active ? 'true' : 'false'); }catch(__){ }
    }catch(_){ }
  }

  function revealDuelFrameSoon(delay=80){
    setTimeout(()=>{ setDuelFrameLoading(false); }, delay);
  }

  let starpaintAssetsWarmed = false;
  let starpaintWarmPromise = null;
  let starpaintWarmScheduled=false;
  function scheduleStarpaintWarm(){if(starpaintWarmScheduled||starpaintAssetsWarmed)return;starpaintWarmScheduled=true;const run=()=>{starpaintWarmScheduled=false;if(room?.state?.mode==='starpaint')warmStarpaintAssets();};if(window.requestIdleCallback)requestIdleCallback(run,{timeout:2000});else setTimeout(run,300);}
  function warmStarpaintAssets(){
    if (starpaintAssetsWarmed) return starpaintWarmPromise || Promise.resolve();
    starpaintAssetsWarmed = true;
    starpaintWarmPromise = (async()=>{
      try{
        const manifestUrl = "games/starpaint/assets/manifest.json?v=sp-inv2";
        const atlasUrl = "games/starpaint/assets/atlas.webp?v=sp-inv2";
        // Warm encoded bytes only. Decoding the 4K atlas in both the parent page and
        // the iframe duplicates a large CPU/memory job and can make startup slower.
        const warm = async(url)=>{
          try{
            const res = await fetch(url, { cache:"force-cache", priority:"low" });
            if (res && res.ok) await res.blob();
          }catch(_){ }
        };
        await Promise.all([warm(manifestUrl), warm(atlasUrl)]);
      }catch(_){ starpaintAssetsWarmed = false; }
    })();
    return starpaintWarmPromise;
  }

  function resetStarpaintBridgeState(){
    starpaintNativePbStateSeen = false;
    starpaintCompatStateNeeded = false;
    starpaintCompatProbeStartedAt = 0;
    starpaintCompatStateCache = null;
    starpaintCompatSyncUntil = 0;
    lastStarpaintMoveSent = 0;
    clearTimeout(starpaintMoveTimer);
    starpaintMoveTimer = null;
    starpaintPendingMove = null;
    starpaintFastActionKey = "0:0:0:0:0";
  }

  function updateBracketUI(){
    if(!duel.ui.duelBracket) return;
    const host = duel.ui.duelBracket;
    host.innerHTML = "";
    const matches = bracket.matches || [];
    const champName = bracket.champion || null;

    if(!matches.length && !champName) return;

    // Collect roster nicks (for 3p bye display)
    let roster = [];
    try{
      if (room && room.state && room.state.players){
        room.state.players.forEach((p, sid)=> { if(p && p.nick) roster.push({sid, nick: p.nick}); });
      }
    }catch(e){}

    // Partition matches (labels may vary)
    const isSemi = (lbl)=> /준결|semi/i.test(lbl||"");
    const isFinal = (lbl)=> /결승|final/i.test(lbl||"");

    const semis = matches.filter(m => isSemi(m.label || m.labelKor || m.labelEn || m.label));
    const finals = matches.filter(m => isFinal(m.label || m.labelKor || m.labelEn || m.label));
    // Fallback by order
    const semis2 = semis.length ? semis : matches.slice(0, Math.min(2, matches.length-1));
    const finalM = finals[0] || (matches.length>=2 ? matches[matches.length-1] : null);

    const grid = document.createElement("div");
    grid.className = "bracketGrid";
    const colSemi = document.createElement("div");
    colSemi.className = "bracketCol semi";
    const colFinal = document.createElement("div");
    colFinal.className = "bracketCol final";

    function cardForMatch(m, kind){
      const div = document.createElement("div");
      div.className = "bracketCard";
      if(kind) div.classList.add(kind);
      if(m && m.done) div.classList.add("done");
      // active highlight
      const idx = matches.indexOf(m);
      if(idx === bracket.activeIdx) div.classList.add("active");

      const aLose = m && m.loserSid && m.aSid === m.loserSid;
      const bLose = m && m.loserSid && m.bSid === m.loserSid;
      const aName = m ? (aLose ? "✖ " : "") + (m.aNick || "—") : "—";
      const bName = m ? (bLose ? "✖ " : "") + (m.bNick || "—") : "—";
      const tag = (m && (m.label || "")) || (kind==="final" ? "결승" : "준결");

      div.innerHTML = `
        <div class="tag">${safeText(tag, 10)}</div>
        <div class="names">
          <div class="name ${aLose ? "lose":""}">${safeText(aName, 28)}</div>
          <div class="vs">vs</div>
          <div class="name ${bLose ? "lose":""}">${safeText(bName, 28)}</div>
        </div>
      `;
      return div;
    }

    // Semi cards (max 2)
    for (let i=0;i<Math.min(2, semis2.length);i++){
      colSemi.appendChild(cardForMatch(semis2[i], "semi"));
    }

    // If only one semi but we have 3+ roster, show a bye card to keep bracket balanced
    if (colSemi.children.length === 1 && roster.length >= 3){
      // find bye candidate: someone not in semi match
      const semi = semis2[0];
      const used = new Set([semi?.aSid, semi?.bSid].filter(Boolean));
      const bye = roster.find(r => !used.has(r.sid));
      const byeCard = document.createElement("div");
      byeCard.className = "bracketCard semi bye";
      byeCard.innerHTML = `
        <div class="tag">부전승</div>
        <div class="names">
          <div class="name">${safeText(bye ? bye.nick : "—", 28)}</div>
          <div class="vs">대기</div>
          <div class="name muted">결승 직행</div>
        </div>
      `;
      colSemi.appendChild(byeCard);
    }

    // Final card
    if(finalM){
      colFinal.appendChild(cardForMatch(finalM, "final"));
    }else{
      const placeholder = document.createElement("div");
      placeholder.className = "bracketCard final";
      placeholder.innerHTML = `
        <div class="tag">결승</div>
        <div class="names">
          <div class="name">—</div>
          <div class="vs">vs</div>
          <div class="name">—</div>
        </div>
      `;
      colFinal.appendChild(placeholder);
    }

    // Champion badge
    if(champName){
      const champ = document.createElement("div");
      champ.className = "bracketChampion";
      champ.innerHTML = `🏆 ${safeText(champName, 32)}`;
      colFinal.appendChild(champ);
    }

    grid.appendChild(colSemi);
    grid.appendChild(colFinal);
    host.appendChild(grid);
  }

  function resetBracket(){
    bracket.matches = [];
    bracket.activeIdx = -1;
    bracket.eliminated = new Set();
    bracket.champion = null;
    updateBracketUI();
  }

  // ---- Spectator (real view) renderer ----
  function ensureSpecCanvasSize(cv){
    if(!cv) return;
    const rect = cv.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(180, rect.width);
    const h = Math.max(240, rect.height);
    cv.width = Math.floor(w * dpr);
    cv.height = Math.floor(h * dpr);
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr,0,0,dpr,0,0);
  }

  function drawBoardSnapshot(ctx, state){
    const cv = ctx.canvas;
    const w = cv.width / (window.devicePixelRatio||1);
    const h = cv.height / (window.devicePixelRatio||1);
    ctx.clearRect(0,0,w,h);

    const board = state?.board;
    if(!Array.isArray(board) || !Array.isArray(board[0])){
      ctx.fillStyle = "rgba(255,255,255,0.08)";
      ctx.fillRect(0,0,w,h);
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.font = "12px system-ui";
      ctx.fillText("대기 중…", 10, 20);
      return;
    }
    const rows = board.length;
    const cols = board[0].length;
    const cell = Math.floor(Math.min(w/cols, h/rows));
    const ox = Math.floor((w - cell*cols)/2);
    const oy = Math.floor((h - cell*rows)/2);
    ctx.fillStyle = "rgba(0,0,0,0.20)";
    ctx.fillRect(0,0,w,h);

    const palette = ["rgba(0,0,0,0)", "#7dd3fc", "#fca5a5", "#fcd34d", "#86efac", "#c4b5fd", "#fdba74", "#fda4af", "#94a3b8"]; // 0..8
    for(let y=0;y<rows;y++){
      for(let x=0;x<cols;x++){
        const v = board[y][x] | 0;
        if(!v) continue;
        ctx.fillStyle = palette[Math.max(0,Math.min(8,v))];
        ctx.fillRect(ox + x*cell + 1, oy + y*cell + 1, cell-2, cell-2);
      }
    }
    // outline
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 1;
    ctx.strokeRect(ox+0.5, oy+0.5, cell*cols-1, cell*rows-1);
    // score
    const score = state?.score ?? state?.points ?? 0;
    ctx.fillStyle = "rgba(255,255,255,0.80)";
    ctx.font = "12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";
    ctx.fillText(`S:${score}`, 10, 18);
  }

  function drawSuikaSnapshot(ctx, state){
    const cv = ctx.canvas;
    const w = cv.width / (window.devicePixelRatio||1);
    const h = cv.height / (window.devicePixelRatio||1);
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle = "rgba(0,0,0,0.20)";
    ctx.fillRect(0,0,w,h);

    const objs = state?.objects;
    if(!Array.isArray(objs)){
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.font = "12px system-ui";
      ctx.fillText("대기 중…", 10, 20);
      return;
    }
    // simple cup
    const inset = 10;
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 2;
    ctx.strokeRect(inset, inset, w-2*inset, h-2*inset);

    for(const o of objs){
      const x = inset + (Number(o.x)||0) * (w-2*inset);
      const y = inset + (Number(o.y)||0) * (h-2*inset);
      const idx = Number(o.i)||0;
      const r = 6 + Math.max(0, idx) * 3;
      ctx.beginPath();
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.arc(x, y, r, 0, Math.PI*2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.stroke();
    }
    const score = state?.score ?? 0;
    ctx.fillStyle = "rgba(255,255,255,0.80)";
    ctx.font = "12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";
    ctx.fillText(`S:${score}`, 10, 18);
  }

  function updateSpectateLayout(){
    if(!duel.ui.specGrid) return;
    duel.ui.specGrid.classList.toggle("single", spec.mode === "single");
    if (duel.ui.specSwapBtn) duel.ui.specSwapBtn.style.display = (spec.mode === "single") ? "" : "none";

    const panes = duel.ui.specGrid.querySelectorAll(".spectatePane");
    panes.forEach(p=>p.style.display = "");
    if (spec.mode === "single"){
      // show only focus pane
      panes.forEach(p=>{
        const side = p.getAttribute("data-side");
        if (side !== spec.focus) p.style.display = "none";
      });
    }
  }

  function renderSpectate(){
    if(!duel.active) return;
    if(!duel.ui.specCanvasA || !duel.ui.specCanvasB) return;
    ensureSpecCanvasSize(duel.ui.specCanvasA);
    ensureSpecCanvasSize(duel.ui.specCanvasB);
    const ctxA = duel.ui.specCanvasA.getContext("2d");
    const ctxB = duel.ui.specCanvasB.getContext("2d");

    const sA = spec.last.get(duel.active.aSid);
    const sB = spec.last.get(duel.active.bSid);

    // Decide renderer by gameId/state shape
    const gameId = duel.meta?.id || duel.active.gameId;
    const isBoardGame = (gameId === "stackga") || (sA?.board || sB?.board);
    if (isBoardGame){
      drawBoardSnapshot(ctxA, sA);
      drawBoardSnapshot(ctxB, sB);
    } else {
      drawSuikaSnapshot(ctxA, sA);
      drawSuikaSnapshot(ctxB, sB);
    }
  }

  function returnStarpaintToRoomLobbyLocal(reason=''){if(mathfrontLocalReturnBlocked(reason))return;
    if(coop?.meta?.id==='mathfront'){coop.startPayload=null;coop.sentGameStart=false;}
    try{ clearTimeout(window.__starpaintLocalBackTimer); }catch(_){ }
    window.__starpaintLocalBackTimer = null;
    try{ exitGameFullscreen(reason); }catch(_){ }
    try{ stopGameBgm(); }catch(_){ }
    try{ hideResultOverlay(); }catch(_){ }
    try{ showDuelUI(false); }catch(_){ }
    try{ duel.active=null; duel.meta=null; }catch(_){ }
    try{ coop.active=false; coop.practice=false; coop.meta=null; coop.mxFrameWin=null; coop.soccerFrameWin=null; coop.iframeLoaded=false; coop.iframeReady=false; coop.level=1; }catch(_){ }
    try{ isReady=false; }catch(_){ }
    try{ postToAllIframes({ type:'duel_back' }); }catch(_){ }
    try{ if(duel.iframeEl) duel.iframeEl.src='about:blank'; }catch(_){ }
  }
  function scheduleStarpaintLocalReturn(delay=1950){
    try{ clearTimeout(window.__starpaintLocalBackTimer); }catch(_){ }
    window.__starpaintLocalBackTimer=setTimeout(()=>{ try{ returnStarpaintToRoomLobbyLocal(); }catch(_){ } },Math.max(0,Number(delay)||0));
  }

  // iframe -> parent bridge
  let lastDuelStateSent = 0;
  let lastTgStateSent = 0,tgRelayTimer=0,tgRelayPending=null;
  let lastBrStateSent = 0;
  let lastStarpaintMoveSent = 0;
  let starpaintMoveTimer = null;
  let starpaintPendingMove = null;
  let starpaintFastActionKey = "0:0:0:0:0";
  let starpaintNativePbStateSeen = false;
  let starpaintCompatStateNeeded = false;
  let starpaintCompatProbeStartedAt = 0;
  let starpaintCompatStateCache = null;
  let starpaintCompatSyncUntil = 0;
  function focusGameIframeSoon(){
    const fr = duel?.iframeEl;
    if(!fr) return;
    const poke = ()=>{
      if(duel.iframeEl!==fr||(!duel.active&&!coop.active)||!fr.isConnected)return;
      try{ fr.focus({ preventScroll:true }); }catch(_){ try{ fr.focus(); }catch(__){} }
      try{ fr.contentWindow?.postMessage({ type:"focus_game" }, "*"); }catch(_){ }
    };
    poke();
    scheduleRoomGameTask(poke,70);
    scheduleRoomGameTask(poke,220);
  }

  const SOCCER_BRIDGE_TYPES = new Set(["bridge_ready","gesture","sc_pos","sc_ball","sc_goal","sc_stun","sc_sync","sc_compat"]);
  const soccerLegacyRelayState = { round:null, pos:null, ball:null };
  const soccerLegacyActionSticky = { until:0, fields:null };
  function soccerStickyActionFields(d){
    if(soccerLegacyActionSticky.goalSerial!==d.goalSerial){soccerLegacyActionSticky.fields=null;soccerLegacyActionSticky.until=0;soccerLegacyActionSticky.goalSerial=d.goalSerial;}
    const event=!!(d?.kickAt||d?.headerAt||d?.tackleAt||d?.claimAt);
    const now=Date.now();
    if(event){
      soccerLegacyActionSticky.until=now+760;
      soccerLegacyActionSticky.fields={
        claimAt:d.claimAt,claimBallX:d.claimBallX,claimBallY:d.claimBallY,
        kickAt:d.kickAt,kickCharge:d.kickCharge,kickX:d.kickX,kickY:d.kickY,kickDir:d.kickDir,
        kickVX:d.kickVX,kickVY:d.kickVY,kickBallX:d.kickBallX,kickBallY:d.kickBallY,
        headerAt:d.headerAt,headerX:d.headerX,headerY:d.headerY,headerDir:d.headerDir,
        headerBallX:d.headerBallX,headerBallY:d.headerBallY,
        tackle:d.tackle,tackleAt:d.tackleAt
      };
    }
    if(now<soccerLegacyActionSticky.until&&soccerLegacyActionSticky.fields)return soccerLegacyActionSticky.fields;
    if(soccerLegacyActionSticky.fields){soccerLegacyActionSticky.fields=null;soccerLegacyActionSticky.until=0;}
    return null;
  }
  let soccerRelayTimer=0,soccerRelayLastAt=0;
  function sendSoccerLegacyRelay(){
    if(!coop.active||String(coop?.meta?.id||'')!=='soccer'||soccerRelayTimer)return;
    const targetRoom=room, targetFrame=duel?.iframeEl;
    soccerRelayTimer=setTimeout(()=>{
      soccerRelayTimer=0;
      if(!coop.active||String(coop?.meta?.id||'')!=='soccer'||room!==targetRoom||duel?.iframeEl!==targetFrame)return;
      soccerRelayLastAt=Date.now();
      try{ room.send("tg_state", { state:{ __soccerCompat:soccerLegacyRelayState.round, __soccerPos:soccerLegacyRelayState.pos, __soccerBall:soccerLegacyRelayState.ball } }); }catch(_){ }
    },Math.max(0,50-(Date.now()-soccerRelayLastAt)));
  }
  function forwardStackgaKeyToGame(code,down,repeat=false){
    if(!duel.active||String(duel.meta?.id||duel.active?.gameId||'')!=='stackga'||!duel.iframeEl?.contentWindow)return false;
    if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Space','KeyP'].includes(code))return false;
    duel.iframeEl.contentWindow.postMessage({type:'stackga_key',gameId:'stackga',code,down:!!down,repeat:!!repeat},location.origin);return true;
  }
  window.addEventListener("message", (e)=>{
    const d = e.data || {};
    if (!d || typeof d !== "object") return;
    if(d.type==='embedded_room_key'){
      if(e.source!==window.parent||e.origin!==location.origin)return;
      forwardStackgaKeyToGame(String(d.code||''),d.down,d.repeat);return;
    }
    if(!coop.active&&!duel.active)return;
    const activeGameId=String(coop.active?coop.meta?.id:duel.meta?.id||duel.active?.gameId||'');
    if(d.gameId&&activeGameId&&d.gameId!==activeGameId)return;
    if(String(d.type||'').startsWith('mf_')&&activeGameId!=='mathfront')return;if(activeGameId==='mathfront'&&!['mf_ready','mf_ack','mf_msg','mf_practice_over','mf_quit','mf_boot_error','bridge_ready'].includes(String(d.type||'')))return;
    if(String(d.type||'').startsWith('dw_')&&activeGameId!=='dungeonwarden')return;
    if(String(d.type||'').startsWith('duel_')&&!duel.active)return;
    const srcWin = e.source;
    const duelWin = (()=>{ try{ return duel?.iframeEl?.contentWindow || null; }catch(_){ return null; } })();
    const fromMain = !!(duelWin && srcWin === duelWin);
    if(String(d.type||'').startsWith('ml_')){
      if(activeGameId!=='malrang')return;
      if(!fromMain||e.origin!==location.origin||d.gameId!=='malrang')return;
      if(d.type==='ml_quit'){if(coop.practice)exitGameFullscreen();else room.send('ml_forfeit',{});return;}
      if(coop.practice)return;
      if(d.type==='ml_ready'){if(!coop._mlSyncRequested){coop._mlSyncRequested=true;room.send('ml_sync',{});}return;}
      if(['ml_loaded','ml_input','ml_world'].includes(d.type))room.send(d.type,d.payload||{});
      return;
    }
    // Dungeon iframe packets are restricted to the active same-origin game frame.
    const dungeonModes=['dungeonwarden'];
    const activeDungeon=coop.active&&!coop.practice&&dungeonModes.includes(String(coop?.meta?.id||''));
    const fromDungeon=activeDungeon&&d.gameId===coop.meta.id&&e.origin===location.origin&&(srcWin===duelWin||(!srcWin&&activeDungeon));
    if(fromDungeon&&d.type==='bridge_ready'){duel.iframeReady=true;coop.iframeReady=true;sendCoopBridgeInit();return;}
    if(fromDungeon&&['dw_sync','dw_input','dw_command','dw_quit'].includes(d.type)){
      if(d.type==='dw_quit'){leaveToLobby();return;}
      try{room.send(d.type,{input:d.input,command:d.command});}catch(_){}return;
    }

    const fromCpu  = !!(cpuFrame.iframeEl && srcWin === cpuFrame.iframeEl.contentWindow);
    const isMxPacket = (d.type === "bridge_ready" || d.type === "mx_game_start_ack" || d.type === "mx_msg" || d.type === "mx_quit");
    const isBrPacket = (d.type === "bridge_ready" || d.type === "br_game_start_ack" || d.type === "br_msg" || d.type === "br_batch") && (!d.gameId || d.gameId === 'backrooms3d');
    const isTgPacket = (d.type === "bridge_ready" || String(d.type || "").startsWith("tg_")) && d.gameId === "togester";
    const isSoccerPacket = SOCCER_BRIDGE_TYPES.has(String(d.type||""));
    const isPbPacket = (d.type === "bridge_ready" || String(d.type || "").startsWith("pb_")) && (!d.gameId || d.gameId === "starpaint");
    const isWbPacket = (d.type === "bridge_ready" || String(d.type || "").startsWith("wb_")) && d.gameId === "waterblast";
    const isBsPacket = (d.type === "bridge_ready" || String(d.type || "").startsWith("bs_")) && d.gameId === "bloomshot";
    const isSkPacket = (d.type === "bridge_ready" || d.type === "sk_msg") && d.gameId === "suhaktokki";
    const mxGameTagOk = (!d.gameId || d.gameId === "mathexplorer" || d.gameId === "math-explorer");
    const mxModeLikely = !!((coop && coop.active && isMathExplorerCoopMode()) || (duel?.iframeEl && /embedGame=(mathexplorer|math-explorer)/.test(String(duel.iframeEl.src || ""))));
    const fromStoredMxWin = !!(coop && coop.mxFrameWin && srcWin === coop.mxFrameWin);
    // MathExplorer only fallback: allow mx_* packets when the current visible duel iframe is the sender,
    // or when tagged mx_* packets arrive during the MathExplorer coop embed lifecycle before cache is set.
    const fromMxCoopFallback = !!(isMxPacket && mxGameTagOk && !fromCpu && (fromMain || (mxModeLikely && srcWin)));
    const fromMainForMx = fromMain || fromStoredMxWin || fromMxCoopFallback;
    const brModeLikely = !!((coop && coop.active && String(coop?.meta?.id||'')==='backrooms3d') || (duel?.iframeEl && /embedGame=backrooms3d/.test(String(duel.iframeEl.src || ''))));
    const tgModeLikely = !!((coop && coop.active && String(coop?.meta?.id||'')==='togester') || (duel?.iframeEl && /embedGame=togester/.test(String(duel.iframeEl.src || ''))));
    const soccerModeLikely = !!((coop && coop.active && String(coop?.meta?.id||'')==='soccer') || (duel?.iframeEl && /embedGame=soccer/.test(String(duel.iframeEl.src || ''))));
    const pbModeLikely = !!((coop && coop.active && String(coop?.meta?.id||'')==='starpaint') || (duel?.iframeEl && /embedGame=starpaint/.test(String(duel.iframeEl.src || ''))));
    const wbModeLikely = !!((coop && coop.active && String(coop?.meta?.id||'')==='waterblast') || (duel?.iframeEl && /embedGame=waterblast/.test(String(duel.iframeEl.src || ''))));
    const bsModeLikely = !!((coop && coop.active && String(coop?.meta?.id||'')==='bloomshot') || (duel?.iframeEl && /embedGame=bloomshot/.test(String(duel.iframeEl.src || ''))));
    const skModeLikely = !!((coop && coop.active && String(coop?.meta?.id||'')==='suhaktokki') || (duel?.iframeEl && /embedGame=suhaktokki/.test(String(duel.iframeEl.src || ''))));
    const coopOriginOk = !e.origin || e.origin === location.origin;
    // 일부 모바일 WebView는 iframe postMessage의 e.source를 null로 전달한다.
    // 현재 게임 모드 + 동일 출처 + 명시적 gameId가 모두 일치할 때만 보조 경로를 연다.
    const fromBrCoopFallback = !!(isBrPacket && d.gameId === 'backrooms3d' && brModeLikely && coopOriginOk && !fromCpu);
    const fromTgCoopFallback = !!(isTgPacket && tgModeLikely && coopOriginOk && !fromCpu);
    const fromMainForBr = fromMain || fromBrCoopFallback;
    const fromMainForTg = fromMain || fromTgCoopFallback;
    const soccerOriginOk = !e.origin || e.origin === location.origin;
    const fromStoredSoccerWin = !!(coop && coop.soccerFrameWin && srcWin === coop.soccerFrameWin);
    // 일부 모바일 WebView는 iframe postMessage의 e.source를 null로 넘긴다.
    // 현재 게임/동일 출처/gameId 태그가 모두 맞는 축구 패킷만 보조 경로로 받는다.
    const fromSoccerCoopFallback = !!(isSoccerPacket && d.gameId === 'soccer' && soccerModeLikely && soccerOriginOk && !fromCpu);
    const fromMainForSoccer = fromMain || fromStoredSoccerWin || fromSoccerCoopFallback;
    const fromPbCoopFallback = !!(isPbPacket && pbModeLikely && coopOriginOk && !fromCpu);
    const fromMainForPb = fromMain || fromPbCoopFallback;
    // Waterblast/Slime Arena can post bridge_ready before duel.iframeEl's
    // contentWindow reference has settled. Treat a same-origin, explicitly tagged
    // waterblast packet as the active game frame while waterblast mode is active.
    // This avoids dropping bridge_ready and leaving the child stuck on 'connecting'.
    const fromStoredWbWin = !!(coop && coop.wbFrameWin && srcWin === coop.wbFrameWin);
    const fromWbCoopFallback = !!(isWbPacket && wbModeLikely && coopOriginOk && !fromCpu);
    const fromMainForWb = fromMain || fromStoredWbWin || fromWbCoopFallback;
    const fromStoredBsWin = !!(coop && coop.bsFrameWin && srcWin === coop.bsFrameWin);
    const fromBsCoopFallback = !!(isBsPacket && bsModeLikely && coopOriginOk && !fromCpu);
    const fromMainForBs = fromMain || fromStoredBsWin || fromBsCoopFallback;
    const fromStoredSkWin = !!(coop && coop.skFrameWin && srcWin === coop.skFrameWin);
    const fromSkCoopFallback = !!(isSkPacket && skModeLikely && coopOriginOk && !fromCpu);
    const fromMainForSk = fromMain || fromStoredSkWin || fromSkCoopFallback;
    if (fromWbCoopFallback && srcWin){
      try{ coop.wbFrameWin = srcWin; }catch(_){ }
    }
    if (fromBsCoopFallback && srcWin){
      try{ coop.bsFrameWin = srcWin; }catch(_){ }
    }
    if (fromSkCoopFallback && srcWin){
      try{ coop.skFrameWin = srcWin; }catch(_){ }
    }
    if (mxModeLikely && isMxPacket && mxGameTagOk && srcWin){
      try{ coop.mxFrameWin = srcWin; }catch(_){ }
    }
    if (fromSoccerCoopFallback && srcWin){
      try{ coop.soccerFrameWin = srcWin; }catch(_){ }
    }

    // Gestures inside an iframe do not propagate to the parent window.
    // Use this ping to unlock autoplay-restricted audio so game BGM can start
    // as soon as the player interacts with the game.
    if (d.type === "gesture"){
      try{ _ensureGameBgm(); }catch(_){ }
      try{
        const inGame = document.body.classList.contains("in-game") || !(duel.ui?.frameWrap?.classList?.contains("hidden"));
        if (inGame){
          const modeId = (room && room.state && (room.state.mode || room.state.gameId)) || duel.active?.gameId || duel.meta?.id;
          playGameBgm(modeId);
        }
      }catch(_){ }
      // IMPORTANT: do NOT call AudioManager.enable() here.
      // It would overwrite the user's saved mute preference and can
      // re-enable lobby music in the background. Only attempt playback
      // if the preference is already enabled.
      try{
        if (window.AudioManager && window.AudioManager.isEnabled('audio_enabled')){
          if(_gameBgm.el){ _gameBgm.el.muted = false; _gameBgm.el.play().catch(()=>{}); }
        }
      }catch(_){ }
      return;
    }

    // Fullscreen toggle requests bubbling up from nested game iframes (stackga/suika/etc.)
    if (d.type === 'fs_toggle'){
      try{
        if (isEmbedded) window.parent.postMessage({ type:'fs_toggle' }, '*');
        else toggleBrowserFullscreenLocal();
      }catch(_){ }
      return;
    }
    if (d.type === 'fs_request'){
      try{
        if (isEmbedded) window.parent.postMessage({ type:'fs_request' }, '*');
        else document.documentElement.requestFullscreen?.();
      }catch(_){ }
      return;
    }
    if (d.type === 'fs_exit'){
      try{
        if (isEmbedded) window.parent.postMessage({ type:'fs_exit' }, '*');
        else document.exitFullscreen?.();
      }catch(_){ }
      return;
    }

    if (d.type === "bridge_ready"){
      if(fromMain) focusGameIframeSoon();
      // backrooms3d 포함 모든 coop: fromMain이면 ready 처리 (투게스터와 동일)
      if (fromMain || fromMxCoopFallback || fromSoccerCoopFallback || fromBrCoopFallback || fromTgCoopFallback || fromPbCoopFallback || fromWbCoopFallback || fromBsCoopFallback || fromSkCoopFallback){
        duel.iframeReady = true;
        coop.iframeReady = true;
      }
      if (fromCpu){
        cpuFrame.iframeReady = true;
      }

      // if match already known, init now
      if (fromMain && duel.active && duel.meta && duel.iframeLoaded){
        sendBridgeInit();
      }
      if (fromCpu && cpuFrame.iframeEl && duel.active && duel.meta && cpuFrame.iframeLoaded){
        sendCpuBridgeInit();
      }
      const isGkFrame = !!(coop.active && coop.meta && coop.meta.id === "geumchikeo" && fromMain);
      // StarPaint posts bridge_ready from its running script before heavy assets are loaded.
      // For StarPaint that signal is sufficient to initialize the bridge immediately;
      // waiting for iframe.onload needlessly serializes networking behind document resources.
      const coopInitReady = !!(coop.iframeLoaded || fromMainForPb || fromMainForWb || fromMainForBs || fromMainForSk);
      if ((fromMainForMx || fromMainForSoccer || fromMainForBr || fromMainForTg || fromMainForPb || fromMainForWb || fromMainForBs || fromMainForSk || isGkFrame) && coop.active && coop.meta && duel.iframeEl && coopInitReady){
        try{ coop.sentGameStart = false; }catch(_){ }
        if (fromMainForMx) { try{ coop._mxGameStartAck = false; }catch(_){ } }
        if (fromMain) { try{ coop._brGameStartAck = false; }catch(_){ } }
        sendCoopBridgeInit();
        if (fromMainForBr){
          try{ scheduleRoomGameTask(()=>{ try{ if(!coop._brGameStartAck){ coop.sentGameStart = false; maybeSendCoopGameStart(); } }catch(_){ } }, 120); }catch(_){ }
        } else {
          try{ scheduleRoomGameTask(()=>{ try{ coop.sentGameStart = false; maybeSendCoopGameStart(); }catch(_){ } }, 80); }catch(_){ }
          try{ scheduleRoomGameTask(()=>{ try{ coop.sentGameStart = false; maybeSendCoopGameStart(); }catch(_){ } }, 260); }catch(_){ }
          try{ scheduleRoomGameTask(()=>{ try{ coop.sentGameStart = false; maybeSendCoopGameStart(); }catch(_){ } }, 900); }catch(_){ }
        }
      }
      return;
    }
    if (d.type === "mx_game_start_ack"){
      if (!fromMainForMx) return;
      try{ coop._mxGameStartAck = true; coop.sentGameStart = true; }catch(_){ }
      return;
    }
    if (d.type === "br_game_start_ack"){
      if (!fromMainForBr) return;
      try{ coop._brGameStartAck = true; coop.sentGameStart = true; }catch(_){ }
      return;
    }
    if (!room) return;
    if(d.gameId==='mathfront'&&activeGameId==='mathfront'&&(fromMain||(!srcWin&&e.origin===location.origin))){if(d.type==='mf_ready'){coop.iframeReady=true;coop.iframeLoaded=true;if(!coop.practice&&!coop._mfGameStartAck){coop.sentGameStart=false;room.send('mf_sync',{});maybeSendCoopGameStart();}return;}if(d.type==='mf_boot_error'){coop._mfBootError=String(d.message||'초기화 실패');setStatus('매스프론트 초기화 오류: '+coop._mfBootError,'error');return;}if(d.type==='mf_ack'){coop._mfGameStartAck=true;installMathfrontNavigationGuard();return;}if(d.type==='mf_msg'){room.send('mf_msg',{msg:d.msg});return;}if(d.type==='mf_practice_over'&&coop.practice){if(!coop.soloReturnTimer)coop.soloReturnTimer=setTimeout(()=>{coop.soloReturnTimer=null;if(coop.practice)exitGameFullscreen();},1500);return;}if(d.type==='mf_quit'){leaveToLobby();return;}}

    // Local practice owns its simulation. Do not relay practice game packets to the room server.
    if(coop.practice&&fromMain&&localSoloModes.has(coop.meta?.id)){
      if(d.type==='solo_quit'||/(_quit|_exit)$/.test(d.type||'')){
        try{exitGameFullscreen();}catch(_){};return;
      }
      if(/(_over|_end)$/.test(d.type||'')){
        if(!coop.soloReturnTimer)coop.soloReturnTimer=setTimeout(()=>{coop.soloReturnTimer=null;if(coop.practice)exitGameFullscreen();},3000);
      }
      return;
    }

    // In-game "나가기" from embedded duel iframe (forfeit & return to room UI)
    if (d.type === "duel_quit"){
      if (!fromMain) return;
      try{ room.send("duel_over", {}); }catch(_){ }
      try{ exitGameFullscreen(); }catch(_){ }
      return;
    }
    
    // In-game "나가기" from embedded togester iframe (end coop & return to room UI)
    if (d.type === "tg_quit"){
      if (!fromMainForTg) return;
      // 방 안 연습 모드에서는 서버에 결과를 보내지 않고 바로 방으로 복귀
      if (coop.practice){
        try{
          coop.practice = false;
          coop.active = false;
          coop.meta = null;
          coop.mxFrameWin = null;
          coop.soccerFrameWin = null;
          
          
          
          
          coop.iframeLoaded = false;
          coop.iframeReady = false;
        }catch(_){ }
        try{ exitGameFullscreen(); }catch(_){ }
        return;
      }
      try{ room.send("tg_over", { success: false, reason: "quit" }); }catch(_){ }
      try{ exitGameFullscreen(); }catch(_){ }
      return;
    }

    // In-game "나가기" from embedded SnakeTail iframe (return to room UI only)
    if (d.type === "st_quit"){
      if (!fromMain||coop?.meta?.id!=="snaketail") return;
      try{room.send("st_leave",{});}catch(_){}
      // Snaketail is a shared session; leaving should not end the whole match.
      // But this client should return to the lobby UI (ready list/button visible)
      // even while the server match continues for others.
      forceLobbyUI = true;
      try{ exitGameFullscreen(); }catch(_){ }
      try{ renderPlayers(); }catch(_){ }
      return;
    }

    // 금칙어 게임: 나가기 (게임 화면 닫고 방으로)
    if (d.type === "gk_quit") {
      const isGkSender = !!(coop.active && coop.meta && coop.meta.id === "geumchikeo");
      if (!fromMain || !isGkSender) return;
      try{ room.send("gk_over", { reason: "quit" }); }catch(_){ }
      forceLobbyUI = true;
      showDuelUI(false);
      try{ exitGameFullscreen(); }catch(_){ }
      try{ renderPlayers(); }catch(_){ }
      return;
    }

    // 금칙어 게임: 게임 종료 결과
    if (d.type === "gk_over") {
      const isGkSender = !!(coop.active && coop.meta && coop.meta.id === "geumchikeo");
      if (!fromMain && !isGkSender) return;
      try{ room.send("gk_over", { reason: d.reason || "match_end" }); }catch(_){ }
      // Keep the result screen visible until the Worker sends backToRoom.
      // Exiting immediately here blanked the iframe before players could see results.
      return;
    }

    // In-game "나가기" from embedded SuhakTokki iframe (return to room UI only)
    if (d.type === "sk_quit"){
      if (!fromMain) return;
      // SuhakTokki uses sk_quit for both manual leave and match-end return.
      // If the match ended, ask the server to reset the room back to lobby
      // so the "게임중" label disappears and the start button re-appears.
      try{
        const r = (d && typeof d.reason === 'string') ? d.reason : '';
        if (r === 'match_end' || r === 'host_exit') {
          try{ room.send('sk_over', { reason: r }); }catch(_){ }
          // Once the room is reset, we don't need to force the lobby UI.
          forceLobbyUI = false;
        } else {
          forceLobbyUI = true;
        }
      }catch(_){ forceLobbyUI = true; }
      try{ exitGameFullscreen(); }catch(_){ }
      try{ renderPlayers(); }catch(_){ }
      return;
    }

    // In-game "나가기" from embedded DrawAnswer iframe (return to room UI only)
    if (d.type === "da_quit"){
      if (!fromMain) return;
      // 방에는 남아있더라도 "게임"에서 나간 것으로 처리 (혼자 남았을 때 즉시 종료 기준)
      try{ room.send("da_exit", {}); }catch(_){ }
      forceLobbyUI = true;
      try{ exitGameFullscreen(); }catch(_){ }
      try{ renderPlayers(); }catch(_){ }
      return;
    }

    // SuhakTokki iframe -> server relay (generic packet)
    if (d.type === "sk_msg"){
      if (!fromMainForSk) return;
      try{ room.send("sk_msg", { msg: d.msg || {} }); }catch(_){ }
      return;
    }

    // In-game "나가기" from embedded MathExplorer iframe (return to room UI only)
    if (d.type === "mx_quit"){
      // Some environments may not classify the iframe as "mainForMx" due to reloads/timing.
      // Accept quit from the main game iframe as well.
      if (!fromMainForMx && !fromMain) return;
      try{ room.send("mx_over", { reason: String(d.reason || "quit") }); }catch(_){ }
      forceLobbyUI = true;
      try{ exitGameFullscreen(); }catch(_){ }
      try{ renderPlayers(); }catch(_){ }
      return;
    }

    // MathExplorer iframe -> server relay (generic packet, stage2 coop hooks)
    if (d.type === "mx_msg"){
      if (!fromMainForMx) return;
      try{ room.send("mx_msg", { msg: d.msg || {} }); }catch(_){ }
      return;
    }

    if (d.type === "br_exit_to_lobby"){
      if (!fromMainForBr) return;
      try{ exitGameFullscreen(); }catch(_){ }
      try{ stopGameBgm(); }catch(_){ }
      hideResultOverlay();
      showDuelUI(false);
      forceLobbyUI = true;
      coop.active = false;
      coop.practice = false;
      coop.mxFrameWin = null;
      coop.soccerFrameWin = null;
      
      
      
      
      coop.iframeLoaded = false;
      coop.iframeReady = false;
      try{ renderPlayers(); }catch(_){ }
      return;
    }

    // Backrooms3d iframe -> server relay
    if (d.type === "br_msg"){
      if (!fromMainForBr) return;
      try{
        const msg = d.msg || {};
        const kind = String(msg.kind || msg.t || '');
        if (kind === 'state'){
          const now = performance.now();
          if ((now - lastBrStateSent) < 16) return;
          lastBrStateSent = now;
        }
        room.send("br_msg", { msg });
      }catch(_){ }
      return;
    }

    // DrawAnswer iframe -> server relay
    if (d.type === "da_enter"){
      if (!fromMain) return;
      try{ room.send("da_enter", {}); }catch(_){ }
      return;
    }
    if (d.type === "da_exit"){
      if (!fromMain) return;
      try{ room.send("da_exit", {}); }catch(_){ }
      return;
    }
    if (d.type === "da_sync"){
      if (!fromMain) return;
      try{ room.send("da_sync", {}); }catch(_){ }
      return;
    }
    if (d.type === "da_draw"){
      if (!fromMain) return;
      try{ room.send("da_draw", { segs: d.segs || [], c: d.c, w: d.w,round:d.round }); }catch(_){ }
      return;
    }
    if (d.type === "da_clear"){
      if (!fromMain) return;
      try{ room.send("da_clear", {round:d.round}); }catch(_){ }
      return;
    }
    if (d.type === "da_chat"){
      if (!fromMain) return;
      const text = (d && typeof d.text === "string") ? d.text : (d && typeof d.msg === "string" ? d.msg : "");
      try{ room.send("da_chat", { text }); }catch(_){ }
      return;
    }

    // DrawAnswer: game enter/exit (staying in room)
    if (d.type === "da_enter"){
      if (!fromMain) return;
      try{ room.send("da_enter", {}); }catch(_){ }
      return;
    }
    if (d.type === "da_exit"){
      if (!fromMain) return;
      try{ room.send("da_exit", {}); }catch(_){ }
      return;
    }

// Togester (coop) iframe -> server relay
    if (d.type === "tg_state"){
      if (!fromMainForTg) return;
      tgRelayPending=d.state;
      if(!tgRelayTimer){const targetRoom=room,targetFrame=duel.iframeEl;tgRelayTimer=setTimeout(()=>{tgRelayTimer=0;const state=tgRelayPending;tgRelayPending=null;if(state&&room===targetRoom&&duel.iframeEl===targetFrame&&coop.active&&coop.meta?.id==="togester"&&!coop.practice){lastTgStateSent=Date.now();room.send("tg_state",{state});}},Math.max(0,50-(Date.now()-lastTgStateSent)));}
      return;
    }
    if (d.type === "tg_button"){
      if (!fromMainForTg) return;
      room.send("tg_button", { idx: d.idx, pressed: d.pressed });
      return;
    }
    if (d.type === "tg_buttons"){
      if (!fromMainForTg) return;
      try{ room.send("tg_buttons", { buttons: d.buttons || {} }); }catch(_){ }
      return;
    }
    if (d.type === "tg_puzzle"){
      if (!fromMainForTg) return;
      try{ room.send("tg_puzzle", d); }catch(_){ }
      return;
    }
    if (d.type === "tg_boxes"){
      if (!fromMainForTg) return;
      try{ room.send("tg_boxes", d); }catch(_){ }
      return;
    }
    if (d.type === "tg_box_impulse"){
      if (!fromMainForTg) return;
      try{ room.send("tg_box_impulse", d); }catch(_){ }
      return;
    }
    if (d.type === "tg_sync"){
      if (!fromMainForTg) return;
      try{ room.send("tg_sync", {}); }catch(_){ }
      return;
    }

    if (d.type === "tg_level"){
      if (!fromMainForTg) return;
      room.send("tg_level", { level: d.level });
      return;
    }
    if (d.type === "tg_reset"){
      if (!fromMainForTg) return;
      room.send("tg_reset", { t: d.t });
      return;
    }
    if (d.type === "tg_push"){
      if (!fromMainForTg) return;
      // relay a push impulse to the target player (server will broadcast)
      try{
        room.send("tg_push", { to: d.to, dx: d.dx, dy: d.dy, from: mySessionId });
      }catch(_){ }
      return;
    }

    if (d.type === "tg_floor"){
      if (!fromMainForTg) return;
      try{
        room.send("tg_floor", {
          id: d.id,
          owner: d.owner || mySessionId,
          x: d.x,
          y: d.y,
          width: d.width,
          height: d.height,
          color: d.color
        });
      }catch(_){ }
      return;
    }


    if (d.type === "tg_floor_remove"){
      if (!fromMainForTg) return;
      try{
        room.send("tg_floor_remove", { owner: d.owner || mySessionId, ids: Array.isArray(d.ids) ? d.ids : null });
      }catch(_){ }
      return;
    }
    if (d.type === "tg_sync"){
      if (!fromMainForTg) return;
      try{ room.send("tg_sync", {}); }catch(_){ }
      return;
    }
    if (d.type === "tg_over"){
      if (!fromMainForTg) return;
      room.send("tg_over", {
        success: !!d.success,
        reason: d.reason
      });
      return;
    }

    // Bloomshot: dedicated, mode-isolated relay, authenticated by the Worker.
    if (String(d.type || '').startsWith('bs_')) {
      // BloomShot must use the same validated sender fallback as bridge_ready.
      // Some browsers/WebViews report a transient/null postMessage e.source for the
      // active iframe. Accept only the already mode/origin/gameId-gated fallback.
      if (!fromMainForBs || d.gameId !== 'bloomshot' || coop?.meta?.id !== 'bloomshot') return;
      if (d.type === 'bs_quit') { try { room.send('bs_quit', {}); } catch (_) {} leaveToLobby(); return; }
      if (!['bs_input','bs_state','bs_sync','bs_over'].includes(d.type)) return;
      if ((d.type === 'bs_state' || d.type === 'bs_over') && !getMyIsHost()) return;
      if (d.type === 'bs_over') {
        // Current deployed room Worker has no native bloomshot end handler.
        // Reuse its generic tg_over end/reset path so phase returns to lobby and
        // every player's READY state is authoritatively cleared.
        try { room.send('tg_over', { success:true, reason:'bloomshot' }); } catch (_) {}
        return;
      }
      try { room.send(d.type, { input:d.input, state:d.state, winnerSeat:d.winnerSeat }); } catch (_) {}
      return;
    }
    // StarPaint (coop competitive) iframe -> server relay
    // Slime Arena uses only existing generic Worker messages. Never replace
    // StarPaint or Soccer's transport while registering the new game.
    if (d.type === "wb_sync"){
      if (!fromMainForWb || !wbModeLikely) return;
      try{ room.send("tg_sync", {}); }catch(_){ }
      return;
    }
    if(d.type==='wb_snapshot'){if(!fromMainForWb||!wbModeLikely||!getMyIsHost())return;try{room.send('duel_event',{event:{__waterblastWorldFast:1,world:d.world}});}catch(_){}return;}
    if (d.type === "wb_state"){
      if (!fromMainForWb || !wbModeLikely) return;
      try{ room.send("tg_state", {state:d.state || {}}); }catch(_){ }
      return;
    }
    if (d.type === "wb_action"){
      if (!fromMainForWb || !wbModeLikely) return;
      try{ room.send("duel_event", {event:{__waterblastFast:1,input:d.input || {}}}); }catch(_){ }
      return;
    }
    if (d.type === "wb_over"){
      if (!fromMainForWb || !wbModeLikely || !getMyIsHost()) return;
      try{ room.send("tg_over", {success:true,reason:"waterblast"}); }catch(_){ }
      return;
    }
    if (d.type === "pb_player"){
      if (!fromMainForPb || !pbModeLikely) return;
      // Movement uses the exact same proven relay shape as Togester:
      // client snapshot -> tg_state -> server aggregate -> tg_players (~20Hz).
      // The unchanged Worker rejects tg_state packets less than 40ms apart.
      // Coalesce into the earliest available slot instead of dropping a forced action
      // or sending it into the Worker's rate limiter. Keep the action pose in the snapshot.
      // Sparse actions use the existing immediate event relay. tg_state remains
      // the retry path; the game deduplicates both by the same action sequence.
      const fastKey = [d.player?.useSeq,d.player?.pickSeq,d.player?.swapSeq,d.player?.respawnSeq,d.player?.correctionAck].map(v=>Number(v)>>>0).join(":");
      if (fastKey !== starpaintFastActionKey){
        starpaintFastActionKey = fastKey;
        try{ room.send("duel_event", { event:{__starpaintFast:1,kind:"action",player:d.player || {}} }); }catch(_){ }
      }
      starpaintPendingMove = d.player || {};
      if (!starpaintMoveTimer){
        const flush = ()=>{
          starpaintMoveTimer = null;
          const player = starpaintPendingMove;
          starpaintPendingMove = null;
          if (!player || String(coop?.meta?.id||room?.state?.mode||'')!=='starpaint') return;
          lastStarpaintMoveSent = Date.now();
          try{
            const relayState = { __starpaintMove:player };
            if (!room.nativeStateRelay && Date.now() < starpaintCompatSyncUntil) relayState.__starpaintSyncReq = Date.now();
            if (!room.nativeStateRelay && getMyIsHost() && starpaintCompatStateNeeded && starpaintCompatStateCache) relayState.__starpaintState = starpaintCompatStateCache;
            room.send("tg_state", { state:relayState });
          }catch(_){ }
        };
        const wait = Math.max(0, 42 - (Date.now() - lastStarpaintMoveSent));
        if (wait) starpaintMoveTimer = setTimeout(flush, wait);
        else flush();
      }
      return;
    }
    if (d.type === "pb_input"){
      if (!fromMainForPb || !pbModeLikely) return;
      try{ room.send("pb_input", { input:d.input || {} }); }catch(_){ }
      return;
    }
    if (d.type === "pb_state"){
      if (!fromMainForPb || !pbModeLikely) return;
      const now = Date.now();
      if (!starpaintCompatProbeStartedAt) starpaintCompatProbeStartedAt = now;
      starpaintCompatStateCache = d.state || {};
      if (d.urgent && getMyIsHost() && !room.nativeStateRelay){
        try{ room.send("duel_event", { event:{__starpaintFast:1,kind:"state",state:starpaintCompatStateCache} }); }catch(_){ }
      }
      try{ room.send("pb_state", { state:starpaintCompatStateCache }); }catch(_){ }
      // If the deployed Worker predates pb_state, enable the compatibility data,
      // but piggyback it on the host's normal movement record. Sending a separate
      // tg_state here races with movement because the server stores only the latest
      // state per user before its ~50ms aggregate broadcast.
      if (!room.nativeStateRelay && (starpaintCompatStateNeeded || (!starpaintNativePbStateSeen && now-starpaintCompatProbeStartedAt >= 650))){
        starpaintCompatStateNeeded = true;
      }
      return;
    }
    if (d.type === "pb_sync"){
      if (!fromMainForPb || !pbModeLikely) return;
      try{ room.send("pb_sync", {}); }catch(_){ }
      // Keep the request piggybacked on several normal movement snapshots so it
      // cannot be overwritten inside the existing tg_state aggregate relay.
      if(!room.nativeStateRelay)starpaintCompatSyncUntil = Date.now() + 1800;
      return;
    }
    if (d.type === 'pb_finish_visible'){
      if (!fromMainForPb || !pbModeLikely) return;
      scheduleStarpaintLocalReturn(1950);
      return;
    }
    if (d.type === "pb_over"){
      if (!fromMainForPb || !pbModeLikely) return;
      scheduleStarpaintLocalReturn(1950);
      try{ room.send("pb_over", { winnerSeat:Number(d.winnerSeat)||0,winnerTeam:d.winnerTeam,teamBattle:!!d.teamBattle, scores:Array.isArray(d.scores)?d.scores:[] }); }catch(_){ }
      return;
    }
    if (d.type === "pb_quit"){
      if (!fromMainForPb || !pbModeLikely) return;
      // Keep room UI and server phase in sync: only backToRoom closes the game.
      try{ room.send("pb_quit", {}); }catch(_){ }
      return;
    }

    // SnakeTail (coop competitive) iframe -> server relay
    if(d.type==="st_sync" && fromMain && coop?.meta?.id==="snaketail"){try{room.send("st_sync",{});}catch(_){}return;}
    if (d.type === "st_state"){
      if (!fromMain) return;
      const now = Date.now();
      if (!window.__lastStStateSent) window.__lastStStateSent = 0;
      if (now - window.__lastStStateSent >= 100 || d.state?.alive===false){
        window.__lastStStateSent = now;
        try{ room.send("st_state", { state: d.state }); }catch(_){ }
      }
      return;
    }
    if (d.type === "st_eat"){
      if (!fromMain) return;
      try{ room.send("st_eat", { id: d.id }); }catch(_){ }
      return;
    }
    if (d.type === "st_spawn"){
      if (!fromMain) return;
      try{ room.send("st_spawn", { source:d.source||"", foods: d.foods || [] }); }catch(_){ }
      return;
    }
    if (d.type === "st_event"){
      if (!fromMain) return;
      try{ room.send("st_event", { event: d.event || {}, foods:d.foods||[] }); }catch(_){ }
      return;
    }
    if (d.type === "st_over"){
      if (!fromMain) return;
      try{ room.send("st_over", { reason: d.reason, winnerSid: d.winnerSid }); }catch(_){ }
      return;
    }
    // ── Soccer: iframe → server relays (single authoritative path) ──
    // Soccer compatibility relay: reuse the long-standing tg_state -> tg_players
    // transport so math-round synchronization does not require a Worker upgrade.
    if (d.type === "sc_compat") {
      if (!fromMainForSoccer) return;
      soccerLegacyRelayState.round = d.packet || {};
      sendSoccerLegacyRelay();
      return;
    }

    if (d.type === "sc_pos"){
      if (!fromMainForSoccer) return;
      const isEvent=!!(d.kickAt||d.headerAt||d.tackleAt||d.claimAt);
      const n=Date.now();
      if(!isEvent){
        if(!window.__scDirectPosTs)window.__scDirectPosTs=0;
        if(n-window.__scDirectPosTs<30)return;
        window.__scDirectPosTs=n;
      }
      // Old Workers can drop soccer-specific sc_pos for players that missed their
      // registration window. Carry movement through the long-standing tg_state relay
      // instead, merged with the math-round packet so neither overwrites the other.
      const stickyAction=soccerStickyActionFields(d);
      soccerLegacyRelayState.pos = {
        stateSeq:Number(d.stateSeq||0), goalSerial:d.goalSerial, x:Number(d.x||0), y:Number(d.y||0), dir:Number(d.dir||0),
        vx:Number(d.vx||0), vy:Number(d.vy||0),
        dribble:d.dribble==null?undefined:!!d.dribble, dribbleBallX:d.dribbleBallX, dribbleBallY:d.dribbleBallY,
        ...(stickyAction||{}),
        // event가 없고 sticky도 만료된 뒤에는 0을 명시해 오래된 액션이 남지 않게 한다.
        claimAt:stickyAction?.claimAt||0,kickAt:stickyAction?.kickAt||0,headerAt:stickyAction?.headerAt||0,tackleAt:stickyAction?.tackleAt||0,
        tackle:stickyAction?!!stickyAction.tackle:!!d.tackle
      };
      sendSoccerLegacyRelay();
      return;
    }
    if (d.type === "sc_ball"){
      if (!fromMainForSoccer) return;
      // Keep the authoritative ball in the same combined legacy state as round + player.
      // This avoids a second soccer-specific transport whose delivery can differ per client.
      soccerLegacyRelayState.ball = {
        x:Number(d.x||0), y:Number(d.y||0), z:Number(d.z||0),
        vx:Number(d.vx||0), vy:Number(d.vy||0), vz:Number(d.vz||0), owner:d.owner||null,
        sentAt:Number(d.sentAt||Date.now()), ballSeq:Number(d.ballSeq||0),goalSerial:d.goalSerial,lastKicker:d.lastKicker||null,noPickupUntil:Number(d.noPickupUntil||0),
        impactAt:String(d.impactAt||""), impactPower:Number(d.impactPower||0), impactDir:Number(d.impactDir||0),
        stunEvents:Array.isArray(d.stunEvents)?d.stunEvents:[],
        restartText:String(d.restartText||""), restartUntil:Number(d.restartUntil||0), restartSerial:Number(d.restartSerial||0)
      };
      sendSoccerLegacyRelay();
      return;
    }
    if (d.type === "sc_goal"){
      if (!fromMainForSoccer) return;
      try{ room.send("sc_goal", { team:String(d.team||""), restartId:String(d.restartId||Date.now()) }); }catch(_){ }
      return;
    }
    if (d.type === "sc_stun"){
      if (!fromMainForSoccer) return;
      try{ room.send("sc_stun", { sid:String(d.sid||""), dur:Number(d.dur||0) }); }catch(_){ }
      return;
    }
    if (d.type === "sc_sync"){
      if (!fromMainForSoccer) return;
      try{ room.send("sc_sync", {}); }catch(_){ }
      return;
    }
    // ────────────────────────────────────────────────────────────────
    if (d.type === "duel_state"){
      if (!fromMain && !fromCpu) return;
      const senderSid = fromCpu ? CPU_SID : mySessionId;

      // Local relay between the two iframes for solo CPU matches.
      if (fromMain && cpuFrame.iframeEl){
        postToCpu({ type:"duel_state", sid: senderSid, state: d.state });
      } else if (fromCpu){
        postToMain({ type:"duel_state", sid: senderSid, state: d.state });
      }

      const now = Date.now();
      if (!fromCpu && (now - lastDuelStateSent >= 80 || d.state?.dead || d.state?.over)){
        lastDuelStateSent = now;
        const payload = { state: d.state };
        if (senderSid === CPU_SID) payload.sid = CPU_SID;
        room.send("duel_state", payload);
      }

      try{ spec.last.set(senderSid, d.state); }catch(_){ }

      // auto gameover detect (stackga: dead, suika: over)
      if (!duel.reportedOver && (d.state?.dead || d.state?.over)){
        duel.reportedOver = true;
        room.send("duel_over", { loserSid: senderSid });
      }
      return;
    }
    if (d.type === "duel_event"){
      if (!fromMain && !fromCpu) return;
      const senderSid = fromCpu ? CPU_SID : mySessionId;

      // Local relay for solo CPU matches.
      if (fromMain && cpuFrame.iframeEl){
        postToCpu({ type:"duel_event", sid: senderSid, event: d.event });
      } else if (fromCpu){
        postToMain({ type:"duel_event", sid: senderSid, event: d.event });
      }

      const payload = { event: d.event };
      if (senderSid === CPU_SID) payload.sid = CPU_SID;
      room.send("duel_event", payload);
      return;
    }
  });



  let client = null;
  let room = null;
  // Room-level heartbeat (prevents ghost sessions when page navigation doesn't close WS)
  let __roomPingTimer = null;
  function startRoomPing(){
    try{
      if (!room) return;
      if (__roomPingTimer) clearInterval(__roomPingTimer);
      __roomPingTimer = setInterval(()=>{
        try{ room && room.send && room.send('client_ping', { at: Date.now() }); }catch(_){ }
      }, 5000);
    }catch(_){ }
  }
  function stopRoomPing(){
    try{ if (__roomPingTimer){ clearInterval(__roomPingTimer); __roomPingTimer = null; } }catch(_){ }
  }

  let prevPhase = null;

  let myNick = sessionStorage.getItem("nick") || "Player";
  let mySessionId = null;
  let lastResultKey = "";

  let isReady = false;
  let isHost = false;

  // Input state -> 6bit mask
  const inputState = { left:false, right:false, up:false, down:false, a:false, b:false };
  let lastSentMask = 0;


  function maskFromInput(s){
    return (s.left?1:0) | (s.right?2:0) | (s.up?4:0) | (s.down?8:0) | (s.a?16:0) | (s.b?32:0);
  }
  function setInput(key, down){
    switch(key){
      case "ArrowLeft": case "a": case "A": inputState.left = down; break;
      case "ArrowRight": case "d": case "D": inputState.right = down; break;
      case "ArrowUp": case "w": case "W": inputState.up = down; break;
      case "ArrowDown": case "s": case "S": inputState.down = down; break;
      case " ": case "Enter": inputState.a = down; break;
      case "Shift": inputState.b = down; break;
      // touch control keys:
      case "L": inputState.left = down; break;
      case "R": inputState.right = down; break;
      case "U": inputState.up = down; break;
      case "D": inputState.down = down; break;
      case "A": inputState.a = down; break;
      case "B": inputState.b = down; break;
    }
  }

  function maybeSendInputDelta(force=false){
    if (!room || !sim || coop.active || duel.active || room.state.phase!=="playing") return;
    const m = maskFromInput(inputState);
    if (!force && m === lastSentMask) return;
    lastSentMask = m;
    if (room.state.phase !== "playing") return;
    room.send("input", { mask: m });
  }

  function shouldIgnoreKeyEvent(e){
    try{
      const t = e?.target;
      if (!t) return false;
      const tag = (t.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      if (t.isContentEditable) return true;
    }catch(_){ }
    return false;
  }

  function setupKeyboardAwareForTgDock(){
    const input = els?.tgDockInput;
    if (!input) return;

    const root = document.documentElement;
    const vv = window.visualViewport;
    let active = false;

    const update = () => {
      try{
        const h = vv ? vv.height : window.innerHeight;
        root.style.setProperty("--vvh", (h * 0.01) + "px");
        let kb = 0;
        if (vv){
          kb = Math.max(0, window.innerHeight - vv.height - (vv.offsetTop || 0));
        }
        root.style.setProperty("--kb", kb + "px");
        // Keep current dock height in a CSS var (0 when hidden)
        try{
          const dock = document.getElementById("tgDock");
          let dh = 0;
          if (dock && !dock.classList.contains("hidden")){
            dh = dock.getBoundingClientRect().height || dock.offsetHeight || 0;
          }
          root.style.setProperty("--tgDockH", dh + "px");
        }catch(_){ }
      }catch(_){ }
    };

    const activate = () => {
      active = true;
      try{ document.body.classList.add("kb-open"); }catch(_){ }
      update();
    };
    const deactivate = () => {
      active = false;
      try{ document.body.classList.remove("kb-open"); }catch(_){ }
      try{ root.style.setProperty("--kb", "0px"); }catch(_){ }
      update();
    };

    input.addEventListener("focus", ()=>{
      if (!isTogesterActive()) return;
      activate();
      setTimeout(()=>{ try{ input.scrollIntoView({ block:"center", inline:"nearest" }); }catch(_){ } }, 50);
    });
    input.addEventListener("blur", ()=>{ deactivate(); });

    // If the user taps back on the game, close the keyboard (mobile UX).
    // - We try multiple strategies: parent doc taps, iframe element taps, and a postMessage ping from the togester iframe.
    if (!window.__tgDockBlurWired){
      window.__tgDockBlurWired = true;

      const blurInput = () => {
        try{
          if (document.activeElement === input) input.blur();
        }catch(_){ }
      };

      const onOuterTap = (e) => {
        try{
          if (!document.body.classList.contains("tg-mode")) return;
          const dock = document.getElementById("tgDock");
          if (dock && e && e.target && dock.contains(e.target)) return;
          blurInput();
        }catch(_){ }
      };

      document.addEventListener("pointerdown", onOuterTap, true);
      document.addEventListener("touchstart", onOuterTap, true);

      // Some mobile browsers don't deliver parent events for taps inside the iframe.
      // Togester iframe sends a ping so we can blur the input reliably.
      window.addEventListener("message", (ev)=>{
        try{
          const t = ev && ev.data && ev.data.type;
          if (t === "tg_iframe_tap" || t === "dock_iframe_tap") blurInput();
          else if (t === "tg_chat_focus") focusTogesterDockChat();
        }catch(_){ }
      });

      const iframeEl = document.getElementById("duelFrame");
      if (iframeEl){
        iframeEl.addEventListener("pointerdown", ()=>{ if (document.body.classList.contains("tg-mode")) blurInput(); }, { passive:true });
        iframeEl.addEventListener("touchstart", ()=>{ if (document.body.classList.contains("tg-mode")) blurInput(); }, { passive:true });
      }
    }


    if (vv){
      vv.addEventListener("resize", ()=>{ if (active) update(); });
      vv.addEventListener("scroll", ()=>{ if (active) update(); });
    }
    window.addEventListener("resize", ()=>{ if (active) update(); });
  }

  function wireInputs(){
    const forwardTogesterPhysicalKey=(e,down)=>{
      try{
        if(!coop?.active||String(coop?.meta?.id||'')!=='togester')return;
        const code=String(e.code||'');
        if(!['ArrowLeft','ArrowRight','KeyZ','KeyX','KeyV','KeyC'].includes(code))return;
        postToMain({type:'tg_key',gameId:'togester',code,down:!!down,repeat:!!e.repeat});
      }catch(_){ }
    };
    const forwardBackroomsPhysicalKey=(e,down)=>{
      try{
        if(!coop?.active||String(coop?.meta?.id||'')!=='backrooms3d')return;
        const code=String(e.code||'');
        if(!['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','KeyE','KeyF'].includes(code))return;
        const fr=duel?.iframeEl;
        if(!fr?.contentWindow)return;
        fr.contentWindow.postMessage({type:'br_physical_key',gameId:'backrooms3d',code,down:!!down,repeat:!!e.repeat},'*');
        if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyE','KeyF'].includes(code))e.preventDefault?.();
      }catch(_){ }
    };
    window.addEventListener("keydown", (e)=>{
      // Backrooms3D must receive physical movement keys even when the room page, not the iframe, owns focus.
      // Do this before the generic input-ignore guard; the forwarder itself only accepts Backrooms3D control keys.
      forwardBackroomsPhysicalKey(e,true);
      if (shouldIgnoreKeyEvent(e)) return;
      if(forwardStackgaKeyToGame(e.code,true,e.repeat)){e.preventDefault();return;}
      setInput(e.key, true); maybeSendInputDelta(); forwardTogesterPhysicalKey(e,true);
    }, { passive:false, capture:true });
    window.addEventListener("keyup", (e)=>{
      forwardBackroomsPhysicalKey(e,false);
      if(forwardStackgaKeyToGame(e.code,false,e.repeat)){if(!shouldIgnoreKeyEvent(e))e.preventDefault();return;}
      if (shouldIgnoreKeyEvent(e)) return;
      setInput(e.key, false); maybeSendInputDelta(); forwardTogesterPhysicalKey(e,false);
    }, { passive:false, capture:true });

    // Mobile overlay buttons
    const btns = document.querySelectorAll("[data-key]");
    for (const b of btns){
      const k = b.getAttribute("data-key");
      const down = ()=>{ setInput(k, true); maybeSendInputDelta(); };
      const up = ()=>{ setInput(k, false); maybeSendInputDelta(); };
      b.addEventListener("touchstart", (e)=>{ e.preventDefault(); down(); }, { passive:false });
      b.addEventListener("touchend", (e)=>{ e.preventDefault(); up(); }, { passive:false });
      b.addEventListener("touchcancel", (e)=>{ e.preventDefault(); up(); }, { passive:false });
      b.addEventListener("mousedown", (e)=>{ e.preventDefault(); down(); });
      b.addEventListener("mouseup", (e)=>{ e.preventDefault(); up(); });
      b.addEventListener("mouseleave", (e)=>{ e.preventDefault(); up(); });
    }
  }

  function appendRoomChat(m){
    const time = m.time || nowHHMM();

    const rawNick = (m.nick ?? "").toString().trim();
    const rawText = (m.text ?? "").toString().trim();
    const isSystem = (!rawNick || rawNick === "SYSTEM" || rawNick === "?" || m.system === true || m.type === "system");

    let isSysLine = false;
    let html = "";

    if (isSystem){
      let msg = rawText || "";
      const join = msg.match(/^(.+?)\s*(접속|입장)$/);
      const leave = msg.match(/^(.+?)\s*(퇴장|나감)$/);
      if (join || leave) return;
      isSysLine = true;
      html = `<span class="t">[${time}]</span> <span class="sysMsg">${safeText(msg, 200)}</span>`;
    } else {
      const nick = safeText(rawNick, 24);
      const text = safeText(rawText, 200);
      html = `<span class="t">[${time}]</span> <b class="n">${nick}</b>: <span class="m">${text}</span>`;
    }

    function appendTo(logEl){
      if (!logEl) return;
      const line = document.createElement("div");
      line.className = "chatLine";
      if (isSysLine) line.classList.add("sys");
      line.innerHTML = html;
      logEl.appendChild(line);
      logEl.scrollTop = logEl.scrollHeight;
    }

    appendTo(els.roomChatLog);
    appendTo(els.tgDockLog);
  }

  function sendChatFrom(inputEl){
    if (!room || !inputEl) return;
    const text = safeText(inputEl.value, 200);
    if (!text.trim()) return;
    room.send("chat", { text });
    inputEl.value = "";
  }

  function sendRoomChat(){ sendChatFrom(els.roomChatInput); }
  function sendDockChat(){ sendChatFrom(els.tgDockInput); }

  function focusTogesterDockChat(){
    try{
      if (!isTogesterActive() || !document.body.classList.contains("tg-mode")) return false;
      const input = els.tgDockInput;
      if (!input) return false;
      input.focus({ preventScroll:true });
      try{ input.setSelectionRange(input.value.length, input.value.length); }catch(_){ }
      return true;
    }catch(_){ return false; }
  }

  function returnFocusToTogesterGame(){
    try{
      const input = els.tgDockInput;
      if (input && document.activeElement === input) input.blur();
      const fr = duel?.iframeEl || document.getElementById("duelFrame");
      fr?.focus?.({ preventScroll:true });
      try{ fr?.contentWindow?.focus?.(); }catch(_){ }
    }catch(_){ }
  }

  function modeLabel(modeId){
    if(room?.state?.randomGame)return '?';
    const g = window.gameById ? window.gameById(modeId) : null;
    const name = g ? g.name : (modeId || "-");
    try{
      // Wider mobile threshold so long Korean game titles don't auto-wrap awkwardly
      const isMobileNarrow = window.matchMedia && window.matchMedia("(max-width: 820px)").matches;
      const id = g?.id || modeId;
      if (isMobileNarrow && id === "drawanswer") return "그림\n맞추기";
    }catch(_){ }
    return name;
  }

  function renderPlayers(){
    window.__refreshRoomControls=renderPlayers;
    if (!room) return;
    const state = room.state;

    // Reset cached flags (prevents stale host/ready state when schema updates lag)
    isHost = false;
    isReady = false;

    // If the match is truly back in the lobby, clear any local override.
    if (state.phase === "lobby") forceLobbyUI = false;

    // UI phase (SnakeTail can be left mid-match without ending the whole room).
    const phase = forceLobbyUI ? "lobby" : state.phase;

    // Layout hint for CSS (mobile: hide player list during play).
    try{
      document.body.classList.toggle("is-playing", phase !== "lobby");
      document.body.classList.toggle("is-lobby", phase === "lobby");
    }catch(_){ }
    els.players.innerHTML = "";

    // MapSchema iteration
    const entries = [];
    state.players.forEach((p, sid)=> entries.push([sid, p]));
    // sort by seat (order map)
    const seatOf = {};
    state.order.forEach((seat, sid)=> seatOf[sid] = seat);
    entries.sort((a,b)=> (seatOf[a[0]]??99) - (seatOf[b[0]]??99));

    // StarPaint keeps gameplay authority in the current host, but its iframe also
    // needs the live room roster so departed players cannot remain as stale actors.
    try{
      if (coop?.active && (coop?.meta?.id === "starpaint" || coop?.meta?.id === "waterblast" || coop?.meta?.id === "bloomshot" || coop?.meta?.id === "soccer") && !coop.practice && phase !== "lobby" && duel?.iframeEl){
        postToMain({
          type: "bridge_roster",
          gameId: String(coop.meta.id),
          players: entries.map(([sid,p])=>({
            sessionId: String(sid),
            nick: p?.nick ? String(p.nick) : String(sid).slice(0,4),
            seat: Number.isFinite(Number(seatOf[sid])) ? Number(seatOf[sid]) : (coop.meta.id === "soccer" ? -1 : 0),
            isHost: !!p?.isHost,team:p?.team
          }))
        });
      }
    }catch(_){ }


    for (const [sid, p] of entries){
      const row = document.createElement("div");
      row.className = "pRow";
      const seat = (seatOf[sid] ?? 0) + 1;
      const host = p.isHost ? "👑" : "";
      const ready = (phase !== "lobby") ? "PLAY" : (p.isHost ? "방장" : (p.ready ? "READY" : "WAIT"));
      const readyCls = (phase !== "lobby") ? "ok" : (p.isHost ? "ok" : (p.ready ? "ok" : "muted"));
      row.innerHTML = `
        <span class="pSeat">P${seat}</span>
        <span class="pNick">${safeText(p.nick, 20)} ${host}</span>
        <span class="pReady ${readyCls}">${ready}</span>
      `;
      if(lobbyTeamMode(state)){
        const nick=row.querySelector('.pNick'),team=p.team==='red'?'red':'blue';row.dataset.team=team;row.style.setProperty('background',team==='red'?'rgba(235,74,100,.24)':'rgba(56,139,235,.24)','important');nick.style.color=team==='red'?'#ff8196':'#63ccff';nick.textContent=p.nick+' '+host;
        if(sid===mySessionId&&phase==='lobby'){
          const button=document.createElement('button');button.type='button';button.className='pNick teamNick';button.textContent=nick.textContent;button.style.color=nick.style.color;button.setAttribute('aria-label','내 팀 선택');nick.replaceWith(button);
          row.classList.add('teamSelectable');row.setAttribute('role','button');row.tabIndex=0;const toggle=()=>room.send('select_team',{team:team==='blue'?'red':'blue'});row.onclick=toggle;row.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle();}};
        }
      }
      els.players.appendChild(row);

      if (sid === mySessionId){
        isHost = !!p.isHost;
        // keep local toggle in sync (server resets ready on backToRoom)
        isReady = !!p.ready;
      }
    }

    // buttons
    const lockedMidMatch = !!(forceLobbyUI && state.phase !== "lobby");
    if (lockedMidMatch){
      // Player left SnakeTail while the match continues.
      // Show the lobby UI, but keep controls disabled to avoid confusing actions.
      els.readyBtn.classList.remove("hidden");
      els.readyBtn.disabled = true;
      els.readyBtn.textContent = "게임중";
      els.startBtn.classList.add("hidden");
    } else {
      els.readyBtn.disabled = false;
      els.readyBtn.textContent = isReady ? "준비 해제" : "준비";
      // Host only needs Start
      els.readyBtn.classList.toggle("hidden", isHost);

      // 요청: 방장 외에는 시작 버튼이 보이지 않게
      // (비방장에게는 애초에 시작 UI를 노출하지 않습니다.)
      els.startBtn.classList.toggle("hidden", !isHost);
    }

    // Start 조건:
// - 규칙은 "모두 레디" 유지
// - 방장은 레디 버튼이 없으므로 자동 레디로 간주
// - CPU(__cpu__)는 레디 체크/인원 체크에서 제외
// - 듀얼 게임은 1인 시작 허용(서버가 CPU를 붙여 1:1 구성)
const CPU_SID = "__cpu__";
const modeId = state.mode || "";
if(state.stackMode)stackMode=state.stackMode;
if(state.dungeonMode)dungeonMode=state.dungeonMode;
const gmeta = (window.gameById ? window.gameById(modeId) : null);
	// Update capacity badge (matches server room maxClients when available)
	try{
		const badge = document.getElementById("maxBadge");
		if (badge){
			const cap = Number(state.maxClients || (gmeta && gmeta.maxClients) || 4);
			badge.innerHTML = `<span class="dot ok"></span>최대 ${cap}인`;
		}
	}catch(_){ }

const isCoop = (gmeta && gmeta.type === "coop") || modeId === "togester";
const isDuel = (gmeta && gmeta.type === "duel") || (!isCoop);

let humanCount = 0;
let nonHostHumanCount = 0;
let nonHostHumanReady = true;

try{
  state.players.forEach((p, sid)=>{
    if (String(sid) === CPU_SID) return;
    humanCount++;
    if (p?.isHost) return; // host is treated as ready
    nonHostHumanCount++;
    if (!p.ready) nonHostHumanReady = false;
  });
}catch(_){ }

let canStart = false;
let reason = "";
let startText = "게임 시작";
let startAction = "start";

const isTogester = (modeId === "togester");
const isSnakeTail = (modeId === "snaketail");
const isSuhakTokki = (modeId === "suhaktokki");

if(isDuel&&humanCount===1&&localSoloModes.has(modeId)&&isHost&&state.phase==='lobby'){
 canStart=true;startText='싱글 AI 대전 시작';startAction='practice';
}
if (!isHost) reason = "방장만 시작할 수 있습니다.";
else if (state.phase !== "lobby") reason = "이미 진행 중입니다.";
else if (isCoop){
  if (['dungeonwarden','bloomshot'].includes(modeId) && humanCount === 1){
    canStart = true;
    startText = ['dungeonwarden'].includes(modeId)?'AI와 게임 시작':'CPU 연습 시작';
    startAction = 'start';
   } else if (localSoloModes.has(modeId) && humanCount===1){
    canStart=true;startText='싱글 연습 시작';startAction='practice';
  } else if (isTogester && humanCount === 1){
    // 투게스터: 혼자일 때는 방 안 연습 모드(서버 시작 없이 iframe만 실행)
    canStart = true;
    startText = "연습 시작";
    startAction = "practice";
  } else if (isSuhakTokki && humanCount === 1){
    // 수학토끼: 혼자 시작해도 서버 매치를 시작(방 phase=playing)해서 이후 합류/동기화가 가능하도록 함
    // 게임 내부에서 자동으로 연습 모드(선생토끼 없음)로 판정합니다.
    canStart = true;
    startText = "연습 시작";
    startAction = "start";
  } else if (isSnakeTail && humanCount === 1){
    // SnakeTail은 혼자서도 정상 라운드를 시작할 수 있어요(먹이/타이머는 서버가 관리).
    canStart = true;
    startText = "혼자 시작";
    startAction = "start";
  } else if (["mathexplorer","math-explorer"].includes(modeId) && humanCount === 1){
    // 수학 탐험대: 1~4인 협동 플레이(최대 4인). 혼자도 시작 가능.
    canStart = true;
    startText = "혼자 시작";
    startAction = "start";
  } else if (["soccer","mathfront"].includes(modeId)) {
    // 축구: 짝수 인원(2·4·6·8명)만 시작 가능
    if (humanCount < 2) reason = "2명 이상 필요합니다.";
    else if (humanCount % 2 !== 0) reason = `짝수 인원이 필요합니다 (현재 ${humanCount}명)`;
    else if (!nonHostHumanReady) reason = "모두 준비해야 시작됩니다.";
    else canStart = true;
  } else {
    if (humanCount < 2) reason = "2명 이상 필요합니다.";
    else if (!nonHostHumanReady) reason = "모두 준비해야 시작됩니다.";
    else canStart = true;
  }
} else if (isDuel){
  if (humanCount === 1){
    // 1인 듀얼: 서버가 CPU를 붙여 시작
    canStart = true;
  } else {
    if (humanCount < 2) reason = "2명 이상 필요합니다.";
    else if (!nonHostHumanReady) reason = "모두 준비해야 시작됩니다.";
    else canStart = true;
  }
} else {
  if (humanCount < 2) reason = "2명 이상 필요합니다.";
  else if (!nonHostHumanReady) reason = "모두 준비해야 시작됩니다.";
  else canStart = true;
}

if(isHost&&state.phase==='lobby'&&humanCount===1&&localSoloModes.has(modeId)){canStart=true;startText=modeId==='drawanswer'?'그림연습모드 시작':'싱글 AI 연습 시작';startAction='practice';}
if(lobbyTeamMode(state)){
 const humans=entries.filter(([sid])=>String(sid)!==CPU_SID),blue=humans.filter(([,p])=>p.team==='blue').length,red=humans.filter(([,p])=>p.team==='red').length;
 if(humans.length<2||blue===0||blue!==red||blue+red!==humans.length){canStart=false;reason='팀 인원이 같아야 시작됩니다 · BLUE '+blue+' / RED '+red;}
 }
 if(isHost&&state.phase==='lobby'&&humanCount===1&&localSoloModes.has(modeId)){canStart=true;startText='싱글 AI 연습 시작';startAction='practice';reason='';}

 if(modeId==='malrang'&&isHost&&state.phase==='lobby'&&humanCount===1){canStart=true;startText='혼자 시작 · 보스 도전';startAction='practice';reason='';}
 els.startBtn.disabled = !canStart;
els.startBtn.dataset.action = startAction;
els.startBtn.textContent = startText;
els.startBtn.title = canStart ? startText : reason;

  if(mlModeWrap){mlModeWrap.style.display=modeId==='malrang'&&state.phase==='lobby'?'flex':'none';mlModeSelect.disabled=!isHost||state.phase!=='lobby';mlModeSelect.value=state.malrangMode||'normal';}
  if(bloomModeWrap){bloomModeWrap.style.display=['bloomshot','waterblast','starpaint'].includes(modeId)&&state.phase==='lobby'?'flex':'none';bloomModeSelect.disabled=!isHost||state.phase!=='lobby';bloomModeSelect.value=state.battleMode||'solo';}
  if(dungeonModeWrap){dungeonModeWrap.style.display=modeId==='dungeonwarden'&&state.phase==='lobby'?'flex':'none';dungeonModeSelect.disabled=!isHost||state.phase!=='lobby';dungeonModeSelect.value=dungeonMode;}
  if(stackModeWrap){stackModeWrap.style.display=modeId==='stackga'&&(phase==='lobby'||!document.body.classList.contains('in-game'))?'flex':'none';stackModeSelect.disabled=!isHost||state.phase!=='lobby';stackModeSelect.value=stackMode;}
  // Show CPU difficulty only when host starts a solo duel in lobby.
  try{
    if (cpuDiffWrap){
      const showCpuDiff = !!(isHost && state.phase === "lobby" && (isDuel || localSoloModes.has(modeId)) && modeId !== "drawanswer" && modeId !== "malrang" && humanCount === 1);
      cpuDiffWrap.style.display = showCpuDiff ? "flex" : "none";
      if (cpuDiffSelect) cpuDiffSelect.value = cpuDifficulty;
    }
  }catch(_){ }

  try{
    if (mathDiffWrap){
      const showMathDiff = !!(isHost && state.phase === "lobby" && modeId === "mathexplorer");
      mathDiffWrap.style.display = showMathDiff ? "flex" : "none";
      if (mathDiffSelect) mathDiffSelect.value = String(mathDifficulty);
    }
  }catch(_){ }

  }

  function showResultOverlay(r){
    if(!resultEls.overlay) return;

    // de-dupe (server may emit same result more than once)
    const _k = `${r?.mode||""}|${r?.winnerSid||""}|${r?.loserSid||""}|${r?.done?1:0}|${r?.success?1:0}|${r?.reason||""}`;
    if (_k && _k === lastResultKey) return;
    lastResultKey = _k;

    // Co-op (Togester)
    if (r && r.mode === "togester"){
      const ok = !!r.success;
      // theme + sfx
      try{ resultEls.overlay.classList.remove("win","lose"); resultEls.overlay.classList.add(ok ? "win" : "lose"); }catch(_){ }
      try{ (ok ? window.SFX?.win : window.SFX?.lose)?.(); }catch(_){ }
      const title = ok ? "성공!" : "실패";
      let desc = ok ? "🎉 협동 클리어!" : "💥 게임 오버";
      if (r.reason && typeof r.reason === "string"){
        const rs = r.reason.toLowerCase();
        if (rs.includes("clear") || rs.includes("game")) desc = "🎉 협동 클리어!";
        if (rs.includes("dead") || rs.includes("fail")) desc = "💥 게임 오버";
      }
      setText(resultEls.title, title);
      setText(resultEls.desc, desc);
      resultEls.overlay.classList.remove("hidden");
      resultEls.overlay.setAttribute("aria-hidden", "false");
      // return from fullscreen back to room UI a moment after result
      try{ setTimeout(()=>exitGameFullscreen(), 1400); }catch(_){ }
      return;
    }

    // Update bracket state from result
    try{
      const idx = (bracket.activeIdx >= 0) ? bracket.activeIdx : (bracket.matches.length - 1);
      const m = bracket.matches[idx];
      if (m && r?.winnerSid){
        m.winnerSid = r.winnerSid;
        m.done = true;
        const loser = (m.aSid === r.winnerSid) ? m.bSid : m.aSid;
        m.loserSid = loser;
        bracket.eliminated.add(loser);
      }
      if (r?.done && r?.winnerNick){
        bracket.champion = r.winnerNick;
      }
      updateBracketUI();
    }catch(_){ }

    // Text
    const isParticipant = duel.active && (mySessionId === duel.active.aSid || mySessionId === duel.active.bSid);
    const win = !!r?.winnerSid && r.winnerSid === mySessionId;
    try{ resultEls.overlay.classList.remove("win","lose"); if (isParticipant) resultEls.overlay.classList.add(win ? "win" : "lose"); }catch(_){ }
    try{ if (isParticipant) (win ? window.SFX?.win : window.SFX?.lose)?.(); }catch(_){ }
    const title = isParticipant ? (win ? "승리!" : "패배") : "경기 종료";
    const desc = r?.done
      ? `🏆 ${safeText(r?.winnerNick || "우승자", 24)} 우승!`
      : `승자: ${safeText(r?.winnerNick || "-", 24)}`;
    setText(resultEls.title, title);
    setText(resultEls.desc, desc);

    resultEls.overlay.classList.remove("hidden");
    resultEls.overlay.setAttribute("aria-hidden", "false");
  }

  function hideResultOverlay(){
    if(!resultEls.overlay) return;
    resultEls.overlay.classList.add("hidden");
    resultEls.overlay.setAttribute("aria-hidden", "true");
  }

  function resizeCanvas(){
    const canvas = els.canvas;
    const parent = canvas.parentElement;
    const rect = parent.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    // keep aspect similar
    const w = Math.max(280, rect.width - 16);
    const h = Math.max(320, Math.min(540, rect.height - 90));
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr,0,0,dpr,0,0);
  }

  
function showDuelUI(show){
  if(!duel.ui.duelUI) return;
  duel.ui.duelUI.classList.toggle("hidden", !show);
  // Hide stackga sim UI when duel is active
  const sgUI = document.getElementById("stackgaUI");
  if (sgUI) sgUI.classList.toggle("hidden", show);
}

function postTo(targetIframe, msg){
  try{
    if (targetIframe && targetIframe.contentWindow){
      targetIframe.contentWindow.postMessage(msg, "*");
    }
  }catch{}
}
function postToMain(msg){ postTo(duel.iframeEl, msg); }
function syncSoccerAuthoritativeState(){
  if(coop.practice)return;
  try{
    if (!room || !coop.active || String(coop.meta?.id||"") !== "soccer" || !coop.iframeReady) return;
    room.send("sc_sync", {});
  }catch(_){ }
}
function isMathExplorerCoopMode(){
  try{
    const id = String(coop?.meta?.id || room?.state?.mode || "");
    return id === "mathexplorer" || id === "math-explorer";
  }catch(_){ return false; }
}
function postToMathExplorer(msg){
  try{
    if (!isMathExplorerCoopMode()) return;
    const sent = new Set();
    const sendWin = (w)=>{
      try{
        if (!w || typeof w.postMessage !== "function") return;
        if (sent.has(w)) return;
        sent.add(w);
        w.postMessage(msg, "*");
      }catch(_){ }
    };
    // MathExplorer only: some builds recreate/nest the iframe window and the cached source can go stale.
    // Fan-out to both known targets (deduped) to avoid one-way relay (chat/selection packets missing).
    sendWin(coop && coop.mxFrameWin);
    sendWin(duel?.iframeEl?.contentWindow);
  }catch(_){ }
}
function postToCpu(msg){ postTo(cpuFrame.iframeEl, msg); }
function postToAllIframes(msg){
  postToMain(msg);
  postToCpu(msg);
}

function sendBridgeInitTo(targetIframe, init){
  postTo(targetIframe, {
    type: "bridge_init",
    ...init
  });
}

function sendBridgeInit(){
  if (!duel.active || !duel.meta) return;
  const me = mySessionId;
  const isA = (me === duel.active.aSid);
  const isB = (me === duel.active.bSid);
  const role = (isA || isB) ? "player" : "spectator";

  const oppSid = isA ? duel.active.bSid : duel.active.aSid;
  const oppNick = isA ? duel.active.bNick : duel.active.aNick;

  if (!duel.matchId) duel.matchId = `${duel.active.gameId}-${duel.active.roundLabel || ""}-${Date.now()}`;
  sendBridgeInitTo(duel.iframeEl, {
    gameId: duel.meta.id,
    mySid: me,
    myNick: myNick || "Player",
    oppSid,
    oppNick,
    role,
    matchId: duel.matchId, seed:duel.active.seed, stackMode
  });
}

function sendCpuBridgeInit(){
  if (!cpuFrame.iframeEl || !duel.active || !duel.meta) return;
  if (!duel.matchId) duel.matchId = `${duel.active.gameId}-${duel.active.roundLabel || ""}-${Date.now()}`;
  sendBridgeInitTo(cpuFrame.iframeEl, {
    gameId: duel.meta.id,
    mySid: CPU_SID,
    myNick: "CPU",
    oppSid: mySessionId,
    oppNick: myNick || "Player",
    role: "cpu",
    matchId: duel.matchId, seed:duel.active.seed,
    cpuDifficulty, stackMode
  });
}

function sendCoopBridgeInit(){
  if (!coop.active || !coop.meta) return;
  if (coop.meta.id === "soccer" && !coop.iframeReady) return;

  const playersObj = room?.state?.players;
  const getPlayer = (sid)=>{
    try{
      if (!playersObj) return null;
      if (typeof playersObj.get === "function") return playersObj.get(sid) || null;
      if (typeof playersObj.has === "function") return playersObj.has(sid) ? (playersObj.get ? playersObj.get(sid) : null) : null;
      return playersObj[sid] || null;
    }catch(_){ return null; }
  };
  const forEachPlayer = (fn)=>{
    try{
      if (!playersObj) return;
      if (typeof playersObj.forEach === "function"){
        // MapSchema/Map
        playersObj.forEach((v,k)=>fn(v,k));
        return;
      }
      // Plain object
      Object.keys(playersObj).forEach((k)=>fn(playersObj[k], k));
    }catch(_){ }
  };

  const CPU_SID = "__cpu__";
  const humanCount = (()=>{
    try{
      // Prefer `order` (seat map) because it is stable even when the `players`
      // schema isn't exposed yet (important for SuhakTokki late joins).
      const ord = room?.state?.order;
      if (ord){
        let cnt = 0;
        if (typeof ord.forEach === 'function'){
          ord.forEach((_, sid)=>{ if (String(sid) !== CPU_SID) cnt++; });
        } else {
          Object.keys(ord).forEach((sid)=>{ if (String(sid) !== CPU_SID) cnt++; });
        }
        return cnt;
      }
      // Fallback: count from players map/object
      let cnt = 0;
      forEachPlayer((_, sid)=>{
        if (String(sid) === CPU_SID) return;
        cnt++;
      });
      return cnt;
    }catch(_){ return 0; }
  })();
  const expectedHumans = (()=>{
    try{
      // SuhakTokki: 시작 대기 인원을 "현재 들어온 사람 수"로 두어,
      // max playerCount(예: 8) 때문에 무한 대기/로딩이 되는 문제를 방지한다.
      const explicit = Number(coop.expectedHumans || 0);
      if (explicit > 0) return explicit;
      return humanCount;
    }catch(_){ return humanCount; }
  })();
  const solo = (expectedHumans <= 1);

  // Wait until the room state has enough information to derive my seat + the single host.
  // Some environments can load the iframe faster than the first room_state snapshot.
  // For SuhakTokki we primarily rely on `order` (seat map), because some schemas may
  // not expose `players` immediately. However, we should still wait until either
  // `order` contains me OR `players` contains me, otherwise every client can briefly
  // think they are the host (=> split-host, missing characters, inputs ignored).
  try{
    const hasMePlayer = !!getPlayer(mySessionId);
    const hasMeOrder = (()=>{
      try{
        const ord = room?.state?.order;
        if (!ord) return false;
        if (typeof ord.has === 'function') return !!ord.has(mySessionId);
        return typeof ord === 'object' && Object.prototype.hasOwnProperty.call(ord, mySessionId);
      }catch(_){ return false; }
    })();
    const hasMe = hasMePlayer || hasMeOrder;

    const isSuhak = (coop && coop.meta && coop.meta.id === "suhaktokki");
    const isSoccer = (coop && coop.meta && coop.meta.id === "soccer");
    const isStarpaint = (coop && coop.meta && coop.meta.id === "starpaint");
    // 금칙어 게임: 자체 WS 연결 유지 → room.state.order 없이도 바로 전송
    const isGeumchikeo = (coop && coop.meta && coop.meta.id === "geumchikeo");

    // SuhakTokki: the embedded game uses `init.isHost` for authority.
    // Some deployments do not expose a reliable `isHost` flag in the room state,
    // so we MUST NOT block bridge_init waiting for it. We only wait until we can
    // identify "me" in either `players` or the seat-map `order`. A single host is
    // elected deterministically (lowest seat / smallest sid) below.
    // Soccer는 서버 sc_roster/sc_sync가 권위 로스터를 바로 보완하므로
    // room.state 스냅샷이 늦더라도 bridge_init을 막지 않는다. 이 대기가 걸리면
    // 경기장만 보이고 입력·수학 퀴즈가 모두 비활성인 상태가 된다.
    if ((!hasMe && (!isSuhak || (!hasMeOrder && !hasMePlayer)) && !isGeumchikeo && !isSoccer && !isStarpaint)){
      coop._bridgeInitRetry = (coop._bridgeInitRetry || 0) + 1;

      // Small backoff to avoid spamming the event loop while waiting for the snapshot.
      const n = coop._bridgeInitRetry;
      const delay = (n < 40) ? 80 : (n < 120) ? 140 : 240;

      // Keep only one retry timer at a time, but always ensure the latest call
      // can schedule the next retry.
      try{ if (coop._bridgeInitTimer) clearTimeout(coop._bridgeInitTimer); }catch(_){ }
      coop._bridgeInitTimer = setTimeout(()=>{
        try{ coop._bridgeInitTimer = null; }catch(_){ }
        try{
          if (!coop.active || !coop.meta) return;
          if (!duel.iframeEl) return;
        }catch(_){ return; }
        sendCoopBridgeInit();
      }, delay);

      // After enough retries, stop blocking and send a best-effort init.
      // This prevents infinite loading if the state schema is different than expected.
      if (coop._bridgeInitRetry > 220) {
        try{ coop._bridgeInitRetry = 0; }catch(_){ }
        try{ if (coop._bridgeInitTimer){ clearTimeout(coop._bridgeInitTimer); coop._bridgeInitTimer = null; } }catch(_){ }
      } else {
        return;
      }
    }
    coop._bridgeInitRetry = 0;
    try{ if (coop._bridgeInitTimer){ clearTimeout(coop._bridgeInitTimer); coop._bridgeInitTimer = null; } }catch(_){ }
  }catch(_){ }

  const seat = (()=>{
  try{
    const ord = room?.state?.order;
    if (!ord) return -1;
    if (typeof ord.has === "function" && ord.has(mySessionId)){
      const s = (typeof ord.get === "function") ? ord.get(mySessionId) : undefined;
      return Number.isFinite(Number(s)) ? Number(s) : -1;
    }
    if (typeof ord === "object" && Object.prototype.hasOwnProperty.call(ord, mySessionId)){
      return Number.isFinite(Number(ord[mySessionId])) ? Number(ord[mySessionId]) : -1;
    }
    return -1;
  }catch(_){ return -1; }
})();

  // NOTE: SuhakTokki embed authority relies on a single, stable host.
  // Some room-state variants do not expose `players[sid].isHost` reliably/early.
  // In that case, we derive host deterministically from the authoritative seat map
  // (`order`), where seat 0 is always the room host in our server logic.
  const isHostFromState = (()=>{
    try{
      const pl = getPlayer(mySessionId);
      const v = (pl && typeof pl.isHost === 'boolean') ? pl.isHost : null;
      return v;
    }catch(_){ return null; }
  })();

  const bridgeIdentity = buildCoopBridgeIdentity();
  const effectiveIsHost = isHostFromState!==null ? isHostFromState : !!bridgeIdentity.isHost;
  const brBridgeStartPayload = (() => {
    try{
      if (!(coop?.meta?.id === 'backrooms3d' && coop?.startPayload)) return null;
      const gsPayload = Object.assign({ mode: 'backrooms3d' }, coop.startPayload || {}, {
        mySid: mySessionId,
        mySeat: bridgeIdentity.selfSeat,
        myHost: effectiveIsHost
      });
      const roles = (gsPayload.roles && typeof gsPayload.roles === 'object') ? gsPayload.roles : {};
      const mine = roles[String(mySessionId)] || null;
      if (mine){
        gsPayload.myRole = String(mine.role || 'rabbit');
        gsPayload.mySpawn = mine.spawn || null;
      } else if (gsPayload.monsterSid) {
        // [FIX] roles 없어도 monsterSid로 역할 결정
        gsPayload.myRole = (String(gsPayload.monsterSid) === String(mySessionId)) ? 'monster' : 'rabbit';
      }
      // [FIX] mySid 명시 (embed.html에서 bridge.sid와 비교하는 데 사용)
      gsPayload.mySid = String(mySessionId);
      return gsPayload;
    }catch(_){ return null; }
  })();
  // 금칙어게임 등 players 배열이 필요한 게임을 위해 플레이어 목록 포함
  const bridgePlayers = (()=>{
    const arr = [];
    try{
      forEachPlayer((p, sid)=>{
        if (String(sid) === CPU_SID) return;
        const ord = room?.state?.order;
        let seat = 99;
        try{
          if (ord && typeof ord.get === 'function') seat = Number(ord.get(sid) ?? 99);
          else if (ord && ord[sid] != null) seat = Number(ord[sid]);
        }catch(_){}
        arr.push({
          sessionId: String(sid),
          nick: (p && p.nick) ? String(p.nick) : String(sid).slice(0,4),
          seat,
          isHost: !!(p && p.isHost),team:p?.team
        });
      });
    }catch(_){}
    // Soccer/StarPaint bridge_init은 room.state.players가 늦어도 반드시 내 항목을 포함한다.
    // StarPaint는 이후 bridge_roster가 실시간 참가자 명단을 보완한다.
    try{
      if ((coop?.meta?.id === 'soccer' || coop?.meta?.id === 'starpaint' || coop?.meta?.id === 'waterblast' || coop?.meta?.id === 'bloomshot') && !arr.some(x=>String(x.sessionId)===String(mySessionId))){
        arr.push({
          sessionId:String(mySessionId),
          nick:myNick || 'Player',
          seat:Number(getMySeat()),
          isHost:!!getMyIsHost()
        });
      }
    }catch(_){ }
    return arr.sort((a,b)=>(Number.isFinite(a.seat)?a.seat:99)-(Number.isFinite(b.seat)?b.seat:99));
  })();

  const coopInitPacket = {
    battleMode:room?.state?.battleMode||'solo',
    type: "bridge_init",
    gameId: coop.meta.id,
    sessionId: mySessionId,
    nick: myNick || "Player",
    selfSeat: bridgeIdentity.selfSeat,
    seat,
    isHost: effectiveIsHost,
    ...(["starpaint","waterblast","bloomshot"].includes(coop.meta.id) ? {hostSessionId:String(bridgePlayers.find(p=>p.isHost)?.sessionId || (effectiveIsHost ? mySessionId : coop._lastHostSid) || "")} : {}),
    solo,
    expectedHumans,
    humanCount,
    roomCode: roomId,
    players: coop.practice ? bridgePlayers.filter(p=>String(p.sessionId)===String(mySessionId)) : bridgePlayers,
    stackMode,
    cpuDifficulty,
    ...(brBridgeStartPayload ? { startPayload: brBridgeStartPayload } : (coop?.meta?.id === 'backrooms3d' && coop?.startPayload ? { startPayload: coop.startPayload } : {})),
    level: coop.level || 1,
    // Soccer round timing is carried by the host-authoritative compatibility state.
    startedAt: 0,
    practice: (() => {
      // Explicit local practice mode (togester only)
      if (coop.practice) return true;
      // SuhakTokki: practice for 1~3 players, real game (teacher/crew) for 4+.
      // This also avoids a timing/race where bridge_init can be sent before all players
      // are present in state, incorrectly forcing practice in 4+ rooms.
      if (coop.meta && coop.meta.id === "suhaktokki") return (expectedHumans < 4);
      return false;
    })()
  };
  (isMathExplorerCoopMode() ? postToMathExplorer : postToMain)(coopInitPacket);
  if (coop?.meta?.id === "soccer") syncSoccerAuthoritativeState();

  // If the room has already provided an authoritative start payload,
  // deliver it to the iframe right after bridge_init.
  try{ maybeSendCoopGameStart(); }catch(_){ }
  
  // SnakeTail: ensure we don't miss initial food/timer messages due to iframe load timing
  try{
    if (coop.meta && coop.meta.id === "snaketail"){
      room?.send?.("st_sync", {});
    }
  }catch(_){ }
// Give keyboard focus to the game iframe. Backrooms3D also clears any parent text-input focus,
// because Chromium can keep the room chat input active even after the iframe is shown.
  try{
    if (coop?.meta?.id === 'backrooms3d'){
      const ae=document.activeElement;
      if(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(String(ae.tagName||''))) ae.blur?.();
      duel.iframeEl?.setAttribute?.('tabindex','0');
      duel.iframeEl?.focus?.({preventScroll:true});
    }
    duel.iframeEl?.contentWindow?.focus?.();
  }catch(_){ }
}

function getMySeat(){
  try{
    const ord = room?.state?.order;
    if (ord){
      if (typeof ord.has === 'function' && ord.has(mySessionId)) return Number(ord.get(mySessionId));
      if (typeof ord === 'object' && Object.prototype.hasOwnProperty.call(ord, mySessionId)) return Number(ord[mySessionId]);
    }
  }catch(_){ }
  return -1;
}

function getMyIsHost(){
  try{
    const pl = room?.state?.players?.get ? room.state.players.get(mySessionId) : room?.state?.players?.[mySessionId];
    if (typeof pl?.isHost === 'boolean') return !!pl.isHost;
  }catch(_){ }
  const seat = getMySeat();
  return Number.isFinite(seat) && seat === 0;
}

function buildCoopBridgeIdentity(){
  return {
    selfSeat: getMySeat(),
    isHost: getMyIsHost(),
  };
}

function buildMathExplorerFallbackStartPayload(base){
  try{
    if (!room || !room.state) return null;
    const mode = String((base && base.mode) || room.state.mode || 'mathexplorer');
    if (!["mathexplorer","math-explorer"].includes(mode)) return null;
    const roster = [];
    try{
      const ord = room.state.order;
      const pls = room.state.players;
      const pushSid = (sid, seat)=>{
        try{
          const ps = (typeof pls?.get === 'function') ? pls.get(sid) : (pls ? pls[String(sid)] : null);
          roster.push({ sid:String(sid), nick:String(ps?.nick || 'Player'), seat:Number.isFinite(Number(seat))?Number(seat):-1, isHost:!!ps?.isHost });
        }catch(_){ roster.push({ sid:String(sid), nick:'Player', seat:Number.isFinite(Number(seat))?Number(seat):-1, isHost:false }); }
      };
      if (ord && typeof ord.forEach === 'function'){ ord.forEach((seat,sid)=>pushSid(sid,seat)); }
      else if (ord && typeof ord === 'object'){ Object.keys(ord).forEach((sid)=>pushSid(sid, ord[sid])); }
      else if (pls && typeof pls.forEach === 'function'){ pls.forEach((ps,sid)=>pushSid(sid, ps?.seat)); }
      else if (pls && typeof pls === 'object'){ Object.keys(pls).forEach((sid)=>pushSid(sid, pls[sid]?.seat)); }
    }catch(_){ }
    roster.sort((a,b)=> (a.seat??99)-(b.seat??99) || String(a.sid).localeCompare(String(b.sid)));
    // Prefer the current room roster. The authoritative payload may have been
    // created before a co-op late join and therefore contain an older count.
    const playerCount = Math.max(1, Number(roster.length || room.state.playerCount || (base && base.playerCount) || 1));
    return {
      mode,
      seed: Number((base && (base.seed ?? base.startedAt)) || Date.now()) >>> 0,
      playerCount,
      expectedHumans: playerCount,
      roster,
      difficulty: Number((base && base.difficulty) || 1) || 1,
      startedAt: Number((base && base.startedAt) || Date.now()) || Date.now()
    };
  }catch(_){ return null; }
}

function maybeSendCoopGameStart(){
  try{
    if (!coop || !coop.active) return;
    if (!coop.meta || !["suhaktokki","mathexplorer","math-explorer","backrooms3d","mathfront"].includes(coop.meta.id)) return;
    if (!coop.startPayload || coop.sentGameStart) return;
    if (!coop.iframeReady && !coop.iframeLoaded) return;
    if (!duel?.iframeEl?.contentWindow) return;
    const mySid = String(mySessionId || '');
    const mySeat = getMySeat();
    const myHost = getMyIsHost();
    const normalizedStart = isMathExplorerCoopMode()
      ? (buildMathExplorerFallbackStartPayload(coop.startPayload) || coop.startPayload)
      : coop.startPayload;
    const gsPayload = Object.assign({ mode: (coop?.meta?.id || room?.state?.mode || normalizedStart?.mode || 'mathexplorer') }, (normalizedStart || {}), {
      mySid,
      mySeat,
      myHost
    });
    if(String(gsPayload.mode||'')==='mathfront'){const baseMs=Number(gsPayload.remainingMs??((gsPayload.endsAt||gsPayload.startedAt+180000)-(gsPayload.serverNow||gsPayload.startedAt)));gsPayload.remainingMs=Math.max(0,baseMs-Math.max(0,performance.now()-(coop._mfStartReceivedAt||performance.now())));}
    if (String(gsPayload.mode || '') === 'backrooms3d'){
      try{
        const roles = gsPayload.roles && typeof gsPayload.roles === 'object' ? gsPayload.roles : {};
        const mine = roles[mySid] || null;
        if (mine){
          gsPayload.myRole = String(mine.role || 'rabbit');
          gsPayload.mySpawn = mine.spawn || null;
        }
      }catch(_){ }
    }
    if (["mathexplorer","math-explorer"].includes(String(coop?.meta?.id || gsPayload?.mode || ""))) postToMathExplorer({ type: "game_start", payload: gsPayload });
    else postToMain({ type: "game_start", payload: gsPayload });
    coop.sentGameStart = true;
  }catch(_){ }
}

function handleDuelMatch(m){
  // New match begins -> hide previous result overlay (no persistence)
  try{ hideResultOverlay(); }catch(_){ }
  duel.active = m;
  if(m.stackMode==='normal'||m.stackMode==='items')stackMode=m.stackMode;
  duel.meta = window.gameById ? window.gameById(m.gameId) : { id: m.gameId, type:"duel", embedPath:"" };
  duel.reportedOver = false;
  duel.matchId = m.matchId||null;
  cpuFrame.iframeReady = false;
  cpuFrame.iframeLoaded = false;

  // Update spectator labels and clear cached snapshots
  try{ setText(duel.ui.specNameA, m.aNick || "A"); }catch(_){ }
  try{ setText(duel.ui.specNameB, m.bNick || "B"); }catch(_){ }
  try{ spec.last.clear(); }catch(_){ }

  // Bracket update (client-side)
  bracket.activeIdx = bracket.matches.length;
  bracket.matches.push({
    label: m.roundLabel || "",
    aSid: m.aSid,
    bSid: m.bSid,
    aNick: m.aNick,
    bNick: m.bNick,
    winnerSid: null,
    loserSid: null,
    done: false,
  });
  updateBracketUI();

  showDuelUI(true);

  // headline
  const line = `${m.roundLabel || ""} ${m.aNick || "A"} vs ${m.bNick || "B"}`.trim();
  if (duel.ui.duelLine) duel.ui.duelLine.textContent = line || "경기 시작";
  if (duel.ui.duelSub) duel.ui.duelSub.textContent = (m.gameId ? `게임: ${duel.meta.name || m.gameId}` : "");

  const me = mySessionId;
  const isPlayer = (me === m.aSid || me === m.bSid);
  const cpuInMatch = (m.aSid === CPU_SID || m.bSid === CPU_SID);

  if (isPlayer){
    duel.ui.frameWrap?.classList.remove("hidden");
    duel.ui.spectate?.classList.add("hidden");
    if ((duel.meta?.id || m.gameId) === "stackga") setDuelFrameLoading(true, "stackga");
    // Load iframe fresh
    const duelEmbedSep = String(duel.meta.embedPath||'').includes('?') ? '&' : '?';
    const src = `${duel.meta.embedPath}${duelEmbedSep}embed=1&stackMode=${stackMode}&seed=${Number(m.seed)>>>0}&embedGame=${encodeURIComponent(duel.meta.id)}&_m=${Date.now()}`;
    duel.iframeLoaded = false;
    duel.iframeReady = false;
    if (duel.iframeEl){
      duel.iframeEl.onload = ()=>{
        duel.iframeLoaded = true;
        installMobileGameTouchGuard(duel.iframeEl);
        // wait for bridge_ready or init anyway
        sendBridgeInit();
        focusGameIframeSoon();
        if ((duel.meta?.id || m.gameId) === "stackga") revealDuelFrameSoon(180);
      };
      duel.iframeEl.src = src;
    }

    // Solo CPU match: run a hidden CPU iframe that auto-plays and relays state/events.
    if (cpuInMatch && me !== CPU_SID){
      if (!cpuFrame.iframeEl){
        const fr = document.createElement("iframe");
        fr.setAttribute("title", "CPU");
        if ((duel.meta?.id || m.gameId) === "stackga"){
          fr.setAttribute("tabindex", "-1");
          fr.setAttribute("aria-hidden", "true");
        }
        fr.style.position = "absolute";
        fr.style.width = "1px";
        fr.style.height = "1px";
        fr.style.opacity = "0";
        fr.style.pointerEvents = "none";
        fr.style.border = "0";
        // keep in DOM to load scripts normally
        (duel.ui.frameWrap || document.body).appendChild(fr);
        cpuFrame.iframeEl = fr;
      }
      cpuFrame.iframeLoaded = false;
      cpuFrame.iframeReady = false;
      cpuFrame.iframeEl.onload = ()=>{
        cpuFrame.iframeLoaded = true;
        sendCpuBridgeInit();
      };
      cpuFrame.iframeEl.src = ((duel.meta?.id || m.gameId) === "stackga") ? `${src}&cpu=1` : src;
    } else {
      // Not a solo CPU match -> tear down hidden CPU iframe
      if (cpuFrame.iframeEl){
        try{ cpuFrame.iframeEl.remove(); }catch(_){ }
        cpuFrame.iframeEl = null;
        cpuFrame.iframeLoaded = false;
        cpuFrame.iframeReady = false;
      }
    }
  } else {
    if ((duel.meta?.id || m.gameId) === "stackga") setDuelFrameLoading(false, "stackga");
    duel.ui.frameWrap?.classList.add("hidden");
    duel.ui.spectate?.classList.remove("hidden");
    // spectator: ensure CPU iframe is not running
    if (cpuFrame.iframeEl){
      try{ cpuFrame.iframeEl.remove(); }catch(_){ }
      cpuFrame.iframeEl = null;
      cpuFrame.iframeLoaded = false;
      cpuFrame.iframeReady = false;
    }
    if (duel.ui.spectateScore) duel.ui.spectateScore.textContent = "";
    updateSpectateLayout();
    renderSpectate();
  }
}

function startCoopEmbed(meta){
  if (meta && meta.id === "starpaint") warmStarpaintAssets();
  if (coop.active && coop.meta && meta && coop.meta.id === meta.id && duel.iframeEl && duel.iframeEl.src && duel.iframeEl.src.includes(`embedGame=${encodeURIComponent(meta.id)}`)) {
    try{ sendCoopBridgeInit(); }catch(_){ }
    try{ coop.sentGameStart = false; coop._brGameStartAck = false; maybeSendCoopGameStart(); }catch(_){ }
    return;
  }
  coop.active = true;
  coop.meta = meta;
  coop._mlSyncRequested=false;
  resetStarpaintBridgeState();
  soccerLegacyRelayState.round=null;soccerLegacyRelayState.pos=null;soccerLegacyRelayState.ball=null;
  soccerLegacyActionSticky.fields=null;soccerLegacyActionSticky.until=0;clearTimeout(soccerRelayTimer);soccerRelayTimer=0;soccerRelayLastAt=0;
  coop.iframeLoaded = false;
  coop.iframeReady = false;
  coop._mxGameStartAck = false;
  coop._brGameStartAck = false;
  coop._mfGameStartAck = false;
  coop.mxFrameWin = null;
  coop.soccerFrameWin = null;
  
  
  
  

  showDuelUI(true);
  try{ enterGameFullscreen(); }catch(_){ }
  // coop에서는 관전/대진 UI를 숨기고 iframe만 사용
  duel.ui.spectate?.classList.add("hidden");
  duel.ui.frameWrap?.classList.remove("hidden");
  if (duel.ui.duelLine) duel.ui.duelLine.textContent = meta?.name || "협동";
  if (duel.ui.duelSub) duel.ui.duelSub.textContent = "";

  try{
    if (meta && meta.id === "backrooms3d"){
    }
  }catch(_){ }
  const extra = (()=>{
    if (!(meta && meta.id === "backrooms3d")) return "";
    const sid = encodeURIComponent(String(mySessionId || ""));
    const nick = encodeURIComponent(String(myNick || "Player"));
    const host = encodeURIComponent(String(getMyIsHost() ? 1 : 0));
    const seat = encodeURIComponent(String(getMySeat()));
    const mapSeed = encodeURIComponent(String(Number(coop?.startPayload?.seed || 0) >>> 0));
    const startId = encodeURIComponent(String(coop?.startPayload?.startId || coop?.startPayload?.startedAt || ""));
    return `&roomId=${encodeURIComponent(roomId || "")}&sid=${sid}&nick=${nick}&host=${host}&seat=${seat}&mapSeed=${mapSeed}&startId=${startId}`;
  })();
  // StarPaint is a fairly large self-contained document. A per-launch timestamp forced
  // the 100KB+ HTML to bypass the browser cache every round. Use a stable asset version
  // for StarPaint; other embeds retain their existing cache-busting behavior.
  const embedNonce = (meta && meta.id === "starpaint") ? "&v=sp-netfx-v8" : `&_m=${Date.now()}`;
  const coopEmbedSep = String(meta.embedPath||'').includes('?') ? '&' : '?';
  const src = `${meta.embedPath}${coopEmbedSep}embed=1&embedGame=${encodeURIComponent(meta.id)}${extra}${embedNonce}`;
  if (duel.iframeEl){
    duel.iframeEl.onload = ()=>{
      coop.iframeLoaded = true;
      installMobileGameTouchGuard(duel.iframeEl);
      if(meta?.id==='malrang'){if(!coop._mlSyncRequested){coop._mlSyncRequested=true;room.send('ml_sync',{});}return;}
      sendCoopBridgeInit();
      if(meta?.id === 'backrooms3d'){
        setTimeout(()=>{
          try{
            const ae=document.activeElement;
            if(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(String(ae.tagName||''))) ae.blur?.();
            duel.iframeEl?.setAttribute?.('tabindex','0');
            duel.iframeEl?.focus?.({preventScroll:true});
            duel.iframeEl?.contentWindow?.focus?.();
          }catch(_){ }
        }, 80);
      }
    };
    duel.iframeEl.src = src;
  }
}


function startCoopPractice(meta){
  // Practice mode inside a coop room (no server "start"; stays in lobby)
  coop.active = true;
  coop.meta = meta;
  coop.practice = true;
  duel.active=null;duel.meta=null;duel.iframeLoaded=false;duel.iframeReady=false;
  coop.startPayload=null;coop.sentGameStart=false;coop.soloReturnTimer=null;
  coop.level = 1;
  coop.iframeLoaded = false;
  coop.iframeReady = false;
  coop._mxGameStartAck = false;
  coop.mxFrameWin = null;
  coop.soccerFrameWin = null;
  
  
  
  
  showDuelUI(true);
  try{ enterGameFullscreen(); }catch(_){ }
  duel.ui.spectate?.classList.add("hidden");
  duel.ui.frameWrap?.classList.remove("hidden");
  if (duel.ui.duelLine) duel.ui.duelLine.textContent = (meta?.name || "협동") + " · 연습";
  if (duel.ui.duelSub) duel.ui.duelSub.textContent = "";

  const practiceEmbedSep = String(meta.embedPath||'').includes('?') ? '&' : '?';
  const practiceTeam=room?.state?.players?.get(mySessionId)?.team||'blue';
  const src = `${meta.embedPath}${practiceEmbedSep}embed=1&practice=1${meta.id==='malrang'?'&malrangMode='+encodeURIComponent(room?.state?.malrangMode||'normal'):''}&team=${encodeURIComponent(practiceTeam)}&battleMode=${encodeURIComponent(room?.state?.battleMode||'solo')}&dungeonMode=${encodeURIComponent(room?.state?.dungeonMode||'arena')}&cpu=${encodeURIComponent(cpuDifficulty)}&stackMode=${stackMode}&embedGame=${encodeURIComponent(meta.id)}&_m=${Date.now()}`;
  if (duel.iframeEl){
    duel.iframeEl.onload = ()=>{
      coop.iframeLoaded = true;
      installMobileGameTouchGuard(duel.iframeEl);
      sendCoopBridgeInit();
    };
    duel.iframeEl.src = src;
  }
}


function startSim(){
    const modeId = room.state.mode || defaultModeId();
    const meta = window.gameById ? window.gameById(modeId) : null;
    if (meta && meta.type === "duel"){
      showDuelUI(true);
      // wait for server match message
      return;
    }
    if (meta && (meta.type === "coop" || localSoloModes.has(meta.id)) && meta.embedPath){
      startCoopEmbed(meta);
      return;
    }
    showDuelUI(false);
    const ctor = (window.GameSims || {})[modeId];
    if (!ctor){
      setStatus("게임 시뮬레이터를 찾을 수 없습니다(스크립트 누락).", "error");
      return;
    }
    const orderObj = {};
    room.state.order.forEach((seat, sid)=> orderObj[sid] = seat);
    const nicksObj = {};
    try{ room.state.players.forEach((p, sid)=> { nicksObj[sid] = p.nick || sid.slice(0,4); }); }catch{}
    sim = new ctor({ me: mySessionId, order: orderObj, nicks: nicksObj });

    // Mode-specific UI
    const sgUI = document.getElementById("stackgaUI");
    const mainCanvas = els.canvas;
    if (modeId === "stackga"){
      if (sgUI) sgUI.classList.remove("hidden");
      if (mainCanvas) mainCanvas.style.display = "none";
    } else {
      if (sgUI) sgUI.classList.add("hidden");
      if (mainCanvas) mainCanvas.style.display = "";
    }

    // Bind Stackga sub-canvases if supported
    if (typeof sim.bindUI === "function" && modeId === "stackga"){
      sim.bindUI({
        cvMe: document.getElementById("cvMe"),
        cvOpp: document.getElementById("cvOpp"),
        cvNext: document.getElementById("cvNext"),
        meTag: document.getElementById("meTag"),
        oppTag: document.getElementById("oppTag"),
      });
      // when local dies, notify server (tournament logic decides winner)
      sim.onLocalDead = ()=> {
        try{ room.send("sg_over", {}); }catch{}
      };
    }

  }

  function draw(){
    if (!sim) return;
    const ctx = els.canvas.getContext("2d");
    // sim handles drawing
    sim.render(ctx, els.canvas);
    requestAnimationFrame(draw);
  }

  async function connect(){
    // Require login OR guest nickname first.
    try {
      if (window.Auth && typeof window.Auth.requireLogin === "function") {
        await window.Auth.requireLogin();
      }
    } catch (e) {
      console.warn("auth failed, fallback guest", e);
    }

    myNick = sessionStorage.getItem("nick") || myNick;

    // CPU difficulty selector (visible only for solo duel in lobby)
    try{ mountCpuDifficultyUi(); }catch(_){ }

    if (!roomId){
      setStatus("방 ID가 없습니다. 로비로 돌아갑니다.", "error");
      setTimeout(()=>{ try{ window.__fsNavigating = true; }catch(_){ } location.href="./index.html"; }, 500);
      return;
    }

    try{
      client = makeClient();
      room = await client.joinById(roomId, { nick: myNick,onProgress:stage=>setStatus(stage==="socket"?"게임 서버에 연결 중입니다…":"방 정보를 확인 중입니다…","info") });

      mySessionId = room.sessionId;

      // start room heartbeat immediately
      try{ startRoomPing(); room.send('client_ping', { at: Date.now() }); }catch(_){ }


      // cache for fullscreen helpers (togester dock, etc.)
      try{ window.__roomRef = room; }catch(_){ }
      try{ window.__roomModeId = room?.state?.mode || ""; }catch(_){ }

      // UI header
      els.title.textContent = safeText(room.state.title || "방", 30);
      els.mode.textContent = modeLabel(room.state.mode);
      els.status.textContent = (room.state.phase === "playing") ? "게임중" : "대기중";

      // preview title (pre-game)
      try{ updatePreview(room.state.mode); }catch(_){ }
      // StarPaint assets are large enough to benefit from warming while players are still in the room lobby.
      try{ if (String(room.state.mode || "") === "starpaint") scheduleStarpaintWarm(); }catch(_){ }


      // state listeners
      room.state.onChange = () => {
        els.title.textContent = safeText(room.state.title || "방", 30);
        els.mode.textContent = modeLabel(room.state.mode);
        els.status.textContent = (room.state.phase === "playing") ? "게임중" : "대기중";

        try{ window.__roomModeId = room?.state?.mode || ""; }catch(_){ }

        try{ updatePreview(room.state.mode); }catch(_){ }
        try{ if (String(room.state.mode || "") === "starpaint") scheduleStarpaintWarm(); }catch(_){ }
        // phase transitions (waiting <-> playing)
        try{
          const ph = room.state.phase;
          if (ph !== prevPhase){
            if (ph === "playing") enterGameFullscreen();
            else if (prevPhase === "playing") exitGameFullscreen();
            prevPhase = ph;
          }
        }catch(_){ }

		// Late-join fix: if a client joins after the match already started,
		// they might miss the server's "started" message and get stuck in lobby UI.
		// When phase is already "playing", enter the game locally once.
		try{
			const ph2 = room.state.phase;
			if (ph2 === "playing"){
				if (!forceLobbyUI && !window.__enteredPlaying){
					window.__enteredPlaying = true;
					startSim();
				}
			} else {
				window.__enteredPlaying = false;
			}
		}catch(_){ }

		// DrawAnswer: if everyone else left, automatically return to lobby UI.
		// (We keep the room connection; only exit the embedded gameplay screen.)
		try{
			if (room.state.mode === "drawanswer" && room.state.phase === "playing"){
				const cnt = (room.state.players && typeof room.state.players.size === "number") ? room.state.players.size : 0;
				if (cnt <= 1){
					if (!_daAutoLeftSolo && document.body.classList.contains("in-game")){
						_daAutoLeftSolo = true;
						forceLobbyUI = true;
						try{ exitGameFullscreen(); }catch(_){ }
						try{ appendRoomChat({ system:true, text: "다른 플레이어가 없어 게임을 종료했어요." }); }catch(_){ }
					}
				} else {
					_daAutoLeftSolo = false;
				}
			} else {
				_daAutoLeftSolo = false;
			}
		}catch(_){ }

		renderPlayers();

// Coop embed: propagate host changes to the iframe so mid-game host migration works.
try{
  if (coop.active && duel.iframeEl && room?.state?.players){
    const playersObj = room.state.players;
    const getP = (sid)=>{
      try{
        if (!playersObj) return null;
        if (typeof playersObj.get === "function") return playersObj.get(sid) || null;
        return playersObj[String(sid)] || null;
      }catch(_){ return null; }
    };
    const forEachP = (fn)=>{
      try{
        if (!playersObj) return;
        if (typeof playersObj.forEach === "function"){ playersObj.forEach((v,k)=>fn(v,k)); return; }
        Object.keys(playersObj).forEach((k)=>fn(playersObj[k], k));
      }catch(_){ }
    };

    const meP = getP(mySessionId);
    let meIsHost = !!meP?.isHost;

    // Find the room's current host sid (or a deterministic fallback).
    let hostSid = null;
    forEachP((pp, sid)=>{ if (pp?.isHost) hostSid = sid; });

    if (!hostSid && typeof meP?.isHost!=="boolean"){
      // Fallback: lowest seat in order
      try{
        const ord = room?.state?.order;
        let best = null, bestSeat = 1e9;
        if (ord){
          if (typeof ord.forEach === "function"){
            ord.forEach((seat, sid)=>{
              const n = Number(seat);
              if (!Number.isFinite(n)) return;
              if (n < bestSeat){ bestSeat = n; best = sid; }
            });
          } else {
            Object.keys(ord).forEach((sid)=>{
              const n = Number(ord[sid]);
              if (!Number.isFinite(n)) return;
              if (n < bestSeat){ bestSeat = n; best = sid; }
            });
          }
        }
        if (best) hostSid = best;
      }catch(_){ }
    }
    if (!hostSid){
      // Fallback: smallest sid
      let min = null;
      forEachP((_, sid)=>{ const s = String(sid); if (min === null || s < min) min = s; });
      hostSid = min || mySessionId;
    }

    if (!meIsHost && String(hostSid) === String(mySessionId)) meIsHost = true;

    if (coop._lastHostSid !== hostSid || coop._lastMeIsHost !== meIsHost){
      coop._lastHostSid = hostSid;
      coop._lastMeIsHost = meIsHost;
      const hostMsg = { type: "bridge_host", isHost: meIsHost, hostSessionId: hostSid };
      if (isMathExplorerCoopMode()) postToMathExplorer(hostMsg);
      else postToMain(hostMsg);
    }
  }
}catch(_){ }

      };
      room.state.players.onAdd = renderPlayers;
      room.state.players.onRemove = renderPlayers;
      room.state.order.onAdd = renderPlayers;
      room.state.order.onRemove = renderPlayers;
      // If we joined a room that is already playing, immediately enter the game once.
      try{
        if (room.state && room.state.phase === "playing" && !forceLobbyUI && !window.__enteredPlaying){
          window.__enteredPlaying = true;
          startSim();
        }
      }catch(_){ }


      room.onMessage('dw_mode',m=>{dungeonMode=['arena','arena-team','dungeon'].includes(m?.mode)?m.mode:'arena';if(dungeonModeSelect)dungeonModeSelect.value=dungeonMode;});
      room.onMessage('stack_mode',(m)=>{stackMode=m?.stackMode==='normal'?'normal':'items';if(stackModeSelect)stackModeSelect.value=stackMode;});
      for(const type of ['ml_start','ml_go','ml_input','ml_world','ml_end'])room.onMessage(type,m=>{
        if(coop.active&&!coop.practice&&coop.meta?.id==='malrang')postToMain({type,payload:type==='ml_start'?{...m,self:mySessionId}:m});
      });
      room.onMessage("started", (m)=> {
        if(m?.stackMode==='normal'||m?.stackMode==='items')stackMode=m.stackMode;
        try{ enterGameFullscreen(); }catch(_){ }
        try{ window.SFX?.start?.(); }catch(_){ }
        try{ shakeOnce(); }catch(_){ }
        // Start per-game BGM for supported games (best-effort; may require user gesture on mobile)
        try{ playGameBgm(room.state.mode || (m && m.gameId)); }catch(_){ }
        tickRate = m.tickRate || 20;
        try{ coop.expectedHumans = Number(m?.startPayload?.playerCount || m?.playerCount || coop.expectedHumans || 0) || coop.expectedHumans; }catch(_){ }
        setStatus("", "info");
        // reset per-game transient UI/state
        try{ spec.last.clear(); }catch(_){ }
        try{ if (duel.ui.spectateScore) duel.ui.spectateScore.textContent = ""; }catch(_){ }
        try{ resetBracket(); }catch(_){ }
        coop.level = 1;
        coop.practice = false;
        // Backrooms3d는 iframe이 생성되는 바로 그 순간 서버 seed로 맵을 만든다.
        // startSim() 뒤에 저장하면 roomId 임시 seed로 먼저 생성되어 클라이언트별 맵/역할이 어긋날 수 있다.
        try{
          const earlyMode = String((m && m.mode) || room?.state?.mode || "");
          if (["backrooms3d","mathfront"].includes(earlyMode) && m?.startPayload){
            coop.startPayload = m.startPayload;if(earlyMode==='mathfront')coop._mfStartReceivedAt=Number(m._mfReceivedAt)||performance.now();
            coop.sentGameStart = false;
            coop._brGameStartAck = false;
          }
        }catch(_){ }
        // Soccer: cache authoritative startedAt from server broadcast
        try{ if ((m?.mode||room?.state?.mode)==='soccer') coop.soccerStartedAt = Number(m?.startedAt||0)||Date.now(); }catch(_){}
        startSim();

        // SuhakTokki: capture authoritative start payload from server and forward to iframe.
        try{
          // NOTE: room.state.mode can lag behind the "started" packet in some transports.
          // Accept authoritative startPayload whenever the packet carries one, using m.mode as primary.
          const startedMode = String((m && m.mode) || room?.state?.mode || "");
          if (["suhaktokki","mathexplorer","math-explorer","backrooms3d","mathfront"].includes(startedMode)){
            let sp = (m && m.startPayload) ? m.startPayload : null;
            if (!sp && (startedMode === 'mathexplorer' || startedMode === 'math-explorer')){
              try{ sp = buildMathExplorerFallbackStartPayload(m || {}); }catch(_){ sp = null; }
            }
            if (sp){
              coop.startPayload = sp;
              coop.sentGameStart = false;
              coop._mxGameStartAck = false;
              coop._brGameStartAck = false;
              coop._mfGameStartAck = false;
              try{ coop.meta = coop.meta || {}; if (!coop.meta.id && startedMode) coop.meta.id = startedMode; }catch(_){ }
              maybeSendCoopGameStart();
              try{ scheduleRoomGameTask(()=>{ try{ if (coop.active && !(coop._mxGameStartAck || coop._brGameStartAck || coop._mfGameStartAck)){ coop.sentGameStart = false; maybeSendCoopGameStart(); } }catch(_){ } }, 180); }catch(_){ }
              try{ scheduleRoomGameTask(()=>{ try{ if (coop.active && !(coop._mxGameStartAck || coop._brGameStartAck || coop._mfGameStartAck)){ coop.sentGameStart = false; maybeSendCoopGameStart(); } }catch(_){ } }, 520); }catch(_){ }
              try{ scheduleRoomGameTask(()=>{ try{ if (coop.active && !(coop._mxGameStartAck || coop._brGameStartAck || coop._mfGameStartAck)){ coop.sentGameStart = false; maybeSendCoopGameStart(); } }catch(_){ } }, 1200); }catch(_){ }
            }
          }
        }catch(_){ }
      });

      room.onMessage("duel_state", (msg)=>{
        // Relay to embedded iframes (player + optional CPU)
        postToAllIframes({ type:"duel_state", sid: msg.sid, state: msg.state });

        // Spectator real-view: cache latest snapshots and render canvases
        if (duel.active){
          try{ spec.last.set(msg.sid, msg.state || {}); }catch(_){ }
          if (duel.ui.spectate && !duel.ui.spectate.classList.contains("hidden")){
            renderSpectate();
          }
        }

        // Spectator scoreboard (best-effort): show each side's score if available
        if (duel.active && duel.ui.spectate && !duel.ui.spectate.classList.contains("hidden")){
          const a = duel.active.aSid, b = duel.active.bSid;
          const aNick = duel.active.aNick || "A";
          const bNick = duel.active.bNick || "B";
          const score = (msg.state && (msg.state.score ?? msg.state.points ?? msg.state.pt));
          if (score !== undefined && duel.ui.spectateScore){
            // store in dataset
            if (!duel.ui.spectateScore._scores) duel.ui.spectateScore._scores = {};
            duel.ui.spectateScore._scores[msg.sid] = score;
            const sa = duel.ui.spectateScore._scores[a];
            const sb = duel.ui.spectateScore._scores[b];
            const lines = [];
            if (sa !== undefined) lines.push(`${aNick}: ${sa}`);
            if (sb !== undefined) lines.push(`${bNick}: ${sb}`);
            duel.ui.spectateScore.textContent = lines.join(" · ");
          }
        }
      });

      room.onMessage("duel_event", (msg)=>{
        if(msg?.event?.__waterblastWorldFast===1){if(String(coop?.meta?.id||room?.state?.mode||'')==='waterblast')postToMain({type:'wb_snapshot',gameId:'waterblast',sid:msg.sid,world:msg.event.world});return;}
        if (msg?.event?.__waterblastFast === 1){
          if (String(coop?.meta?.id || room?.state?.mode || "") === "waterblast") postToMain({type:"wb_action",gameId:"waterblast",sid:msg.sid,input:msg.event.input});
          return;
        }
        if (msg?.event?.__starpaintFast === 1){
          if (String(coop?.meta?.id || room?.state?.mode || "") === "starpaint") postToMain({ type:"pb_fast",sid:msg.sid,event:msg.event });
          return;
        }
        // Relay to embedded iframes (player + optional CPU)
        postToAllIframes({ type:"duel_event", sid: msg.sid, event: msg.event });
      });

      // SuhakTokki relay: server -> iframe (generic packet)
      room.onMessage("sk_msg", (msg)=>{
        const inner = (msg && msg.msg) ? msg.msg : msg;
        // IMPORTANT: preserve sender identity so the embedded game can route inputs/state.
        // The game expects `from` (or `cid`) to be stable per remote peer.
        const payload = Object.assign({}, inner || {});
        if (payload.from == null && msg && msg.sid != null) payload.from = msg.sid;
        if (payload.cid == null && payload.from != null) payload.cid = payload.from;
        postToMain({ type:"sk_msg", msg: payload });
      });

      // Backrooms3d relay: server -> iframe
      room.onMessage('mf_start',m=>{
        if(!coop.active||coop.practice||coop.meta?.id!=='mathfront'||!m?.startPayload)return;
        if(coop._mfGameStartAck&&coop.startPayload?.startedAt===m.startPayload.startedAt)return;
        coop.startPayload=m.startPayload;coop._mfStartReceivedAt=Number(m._mfReceivedAt)||performance.now();coop.sentGameStart=false;maybeSendCoopGameStart();
      });
      room.onMessage('mf_msg',m=>{if(coop.active&&coop.meta?.id==='mathfront')postToMain({type:'mf_msg',gameId:'mathfront',msg:m.msg||m});});
      room.onMessage("br_msg", (msg)=>{
        const inner = (msg && msg.msg) ? msg.msg : msg;
        const payload = Object.assign({}, inner || {});
        if (payload.from == null && msg && msg.sid != null) payload.from = msg.sid;
        postToMain({ type:"br_msg", msg: payload });
      });
      room.onMessage("br_batch", (msg)=>{
        const states = Array.isArray(msg?.states) ? msg.states.map((st)=>{
          const payload = Object.assign({}, st || {});
          if (payload.from == null && st && st.sid != null) payload.from = st.sid;
          return payload;
        }) : [];
        postToMain({ type:"br_batch", states });
      });

      // MathExplorer relay: server -> iframe (generic packet, stage2 coop hooks)
      room.onMessage("mx_msg", (msg)=>{
        const inner = (msg && msg.msg) ? msg.msg : msg;
        // IMPORTANT: preserve sender identity so the embedded bridge can build remoteStates.
        // The bridge expects msg.from to exist.
        const payload = Object.assign({}, inner || {});
        if (payload.from == null && msg && msg.sid != null) payload.from = msg.sid;

        // Team game-over: if any player dies, everyone should return to the room.
        // The embedded bridge broadcasts this as an mx_event with evt=game_over_all.
        try{
          const k = String(payload.kind || payload.t || '');
          const evt = String(payload.evt || payload.event || '');
          if ((k === 'mx_event' || k === 'event') && evt === 'game_over_all'){
            // Let the iframe show its own game-over screen and then quit itself.
            // Exiting the room page here was racing the in-game UI, so users only saw an abrupt return.
            forceLobbyUI = true;
            try{ postToMathExplorer({ type:"mx_show_gameover", reason:"game_over_all" }); }catch(_){ }
            // Do not early-return: still relay into iframe so it can stop timers and freeze gameplay.
          }
        }catch(_){ }
        postToMathExplorer({ type:"mx_msg", msg: payload });
        try{
          // If bridge is receiving mx_msg but still waiting for game_start, re-push start payload.
          if (coop && coop.active){
            if (!coop.startPayload && ["mathexplorer","math-explorer"].includes(String(coop?.meta?.id || room?.state?.mode || ""))){
              try{ coop.startPayload = buildMathExplorerFallbackStartPayload({ mode: (coop?.meta?.id || room?.state?.mode || 'mathexplorer') }); }catch(_){ }
            }
            if (coop.startPayload && !coop._mxGameStartAck){
              coop.sentGameStart = false;
              maybeSendCoopGameStart();
            }
          }
        }catch(_){ }
      });

      // DrawAnswer (그림맞추기) relay: server -> iframe
      room.onMessage("da_state", (msg)=>{
        postToMain(Object.assign({ type:"da_state" }, msg || {}));
      });
      room.onMessage("da_word", (msg)=>{
        postToMain({ type:"da_word", word: msg.word });
      });
      room.onMessage("da_draw", (msg)=>{
        postToMain({ type:"da_draw", segs: msg.segs || [], c: msg.c, w: msg.w,round:msg.round });
      });
      room.onMessage("da_clear", (msg)=>{
        postToMain({ type:"da_clear",round:msg?.round });
      });
      room.onMessage("da_replay", (msg)=>{
        postToMain({ type:"da_replay", ops: msg.ops || [] });
      });
      room.onMessage("da_chat", (msg)=>{
        postToMain(Object.assign({ type:"da_chat" }, msg || {}));
      });
      room.onMessage("da_over", (msg)=>{
        postToMain(Object.assign({ type:"da_over" }, msg || {}));
      });

      // Togester (coop) relay: server -> iframe
      room.onMessage("tg_players", (msg)=>{
        const playerMap = msg.players || {};
        const relayModeId = String(coop?.meta?.id || room?.state?.mode || "");
        // StarPaint consumes only its namespaced movement slice below. Avoid also
        // posting the full Togester aggregate into the StarPaint iframe every tick.
        if (relayModeId === "waterblast") postToMain({type:"wb_players",gameId:"waterblast",players:playerMap});
        else if (relayModeId !== "starpaint") postToMain({ type:"tg_players", players: playerMap });
        // StarPaint only reuses the existing aggregate movement relay. The data is
        // namespaced inside the packet and consumed only while this room is in StarPaint.
        try{
          const modeId = String(coop?.meta?.id || room?.state?.mode || "");
          if (modeId === "starpaint"){
            const moves = {};
            Object.entries(playerMap).forEach(([sid, packet])=>{
              if (packet && packet.__starpaintMove) moves[String(sid)] = packet.__starpaintMove;
              if (packet && packet.__starpaintSyncReq && String(sid) !== String(mySessionId)) starpaintCompatStateNeeded = true;
              if (packet && packet.__starpaintState){
                starpaintCompatStateNeeded = true;
                postToMain({ type:"pb_state", sid:String(sid), state:packet.__starpaintState });
              }
            });
            if (Object.keys(moves).length) postToMain({ type:"pb_players", players:moves });
          }
        }catch(_){ }
        // In soccer, tg_players is also the backwards-compatible generic relay
        // for host-authoritative math round packets. Old Workers already support it.
        try{
          const modeId = String(coop?.meta?.id || room?.state?.mode || "");
          if (modeId === "soccer") postToMain({ type:"sc_compat_players", players: playerMap });
        }catch(_){ }
      });
      room.onMessage('dw_packet',msg=>{if(['dungeonwarden'].includes(coop?.meta?.id))postToMain({type:'dw_packet',gameId:coop.meta.id,packet:msg.packet});});
      room.onMessage("tg_button", (msg)=>{
        postToMain({ type:"tg_button", idx: msg.idx, pressed: msg.pressed });
      });
      room.onMessage("tg_buttons", (msg)=>{
        postToMain({ type:"tg_buttons", buttons: msg.buttons || {} });
      });
      room.onMessage("tg_level", (msg)=>{
        coop.level = (msg && typeof msg.level === "number") ? msg.level : (parseInt(msg?.level,10) || coop.level || 1);
        postToMain({ type:"tg_level", level: msg.level });
      });
      room.onMessage("tg_reset", (msg)=>{
        postToMain({ type:"tg_reset", t: msg.t });
      });
      room.onMessage("tg_push", (msg)=>{
        postToMain({ type:"tg_push", to: msg.to, dx: msg.dx, dy: msg.dy, from: msg.from });
      });
      room.onMessage("tg_boxes", (msg)=>{
        postToMain(Object.assign({ type:"tg_boxes" }, msg || {}));
      });
      room.onMessage("tg_box_impulse", (msg)=>{
        postToMain(Object.assign({ type:"tg_box_impulse" }, msg || {}));
      });
      room.onMessage("tg_puzzle", (msg)=>{
        postToMain(Object.assign({ type:"tg_puzzle" }, msg || {}));
      });

      room.onMessage("tg_floors", (msg)=>{
        postToMain({ type:"tg_floors", floors: msg.floors || [] });
      });
      room.onMessage("tg_floor", (msg)=>{
        postToMain(Object.assign({ type:"tg_floor" }, msg || {}));
      });
      room.onMessage("tg_floor_remove", (msg)=>{
        postToMain({ type:"tg_floor_remove", ids: msg.ids || null, owner: msg.owner || null });
      });
      room.onMessage("tg_floor_quota", (msg)=>{
        postToMain({ type:"tg_floor_quota", used: msg.used, limit: msg.limit });
      });

      for (const kind of ['bs_input','bs_state','bs_over','bs_sync']) {
        room.onMessage(kind, (msg)=>{
          if (String(coop?.meta?.id || room?.state?.mode || '') !== 'bloomshot') return;
          postToMain({ ...msg, type:kind, gameId:'bloomshot' });
        });
      }
      // StarPaint relay: server -> iframe. Keep pb_* packets isolated to StarPaint
      // so a late packet can never leak into another game's iframe after a mode switch.
      room.onMessage("pb_input", (msg)=>{
        const modeId = String(coop?.meta?.id || room?.state?.mode || "");
        if (modeId !== "starpaint") return;
        postToMain({ type:"pb_input", from:msg.from, input:msg.input || {} });
      });
      room.onMessage("pb_state", (msg)=>{
        const modeId = String(coop?.meta?.id || room?.state?.mode || "");
        if (modeId !== "starpaint") return;
        starpaintNativePbStateSeen = true;
        starpaintCompatStateNeeded = false;
        postToMain({ type:"pb_state", state:msg.state || {} });
      });
      room.onMessage("pb_over", (msg)=>{
        const modeId = String(coop?.meta?.id || room?.state?.mode || "");
        if (modeId !== "starpaint") return;
        postToMain({ type:"pb_over", state:msg.state || null, winnerSeat:msg.winnerSeat, scores:msg.scores || [] });
        // StarPaint owns its winner scene. Keep it visible for about 2 seconds,
        // then return only the local game UI to the room. The deployed Worker
        // will still authoritatively reset phase/ready with its later backToRoom.
        scheduleStarpaintLocalReturn(1950);
      });

      // SnakeTail relay: server -> iframe
      room.onMessage("st_timer", (msg)=>{
        postToMain({ type:"st_timer", startTs: msg.startTs, durationMs: msg.durationMs, serverNow:msg.serverNow });
      });
      room.onMessage("st_foods", (msg)=>{
        postToMain({ type:"st_foods", foods: msg.foods || [] });
      });
      room.onMessage("st_spawn", (msg)=>{
        postToMain({ type:"st_spawn", foods: msg.foods || [] });
      });
      room.onMessage("st_eaten", (msg)=>{
        postToMain({ type:"st_eaten", id: msg.id, eaterSid: msg.eaterSid, value: msg.value, bonus: msg.bonus, token: msg.token, comboText: msg.comboText });
      });
      room.onMessage("st_players", (msg)=>{
        postToMain({ type:"st_players", players: msg.players || {} });
      });
      room.onMessage("st_scores", (msg)=>{
        postToMain({ type:"st_scores", scores: msg.scores || {} });
      });
      room.onMessage("st_event", (msg)=>{
        postToMain({ type:"st_event", event: msg.event || {} });
      });

      // 투게스터의 tg_players 릴레이와 완전히 동일한 패턴: 서버가 집계한
      // "전체 인원 위치 스냅샷"을 그대로 iframe에 전달한다. 개별 sc_pos를
      // 1:1 중계하던 예전 방식은 받는 쪽에 그 sid가 이미 있어야 한다는
      // 전제가 있어 roster 타이밍 문제에 취약했다 — 이제는 그 전제가 없다.
      room.onMessage("sc_players", (msg)=>{
        postToMain({ type:"sc_players", players: msg.players || {} });
      });
      room.onMessage("sc_ball", (msg)=>{
        postToMain({
          type:"sc_ball", x:msg.x, y:msg.y, z:msg.z||0, vx:msg.vx, vy:msg.vy, vz:msg.vz||0, owner:msg.owner,
          sentAt:Number(msg.sentAt||msg.at||0), ballSeq:Number(msg.ballSeq||0),
          impactAt:msg.impactAt||"", impactPower:msg.impactPower||0, impactDir:msg.impactDir||0,
          restartText:msg.restartText||"", restartUntil:Number(msg.restartUntil||0), restartSerial:Number(msg.restartSerial||0)
        });
      });
      room.onMessage("sc_goal", (msg)=>{
        postToMain({ type:"sc_goal", team: msg.team, scoreA: msg.scoreA, scoreB: msg.scoreB, restartId:String(msg.restartId||''), quizDelayMs:Number(msg.quizDelayMs||0) });
      });
      room.onMessage("sc_stun", (msg)=>{
        postToMain({ type:"sc_stun", sid: msg.sid, dur: msg.dur });
      });
      room.onMessage("sc_end", (msg)=>{
        postToMain({ type:"sc_end", scoreA: msg.scoreA, scoreB: msg.scoreB, winner: msg.winner, winnerNick: msg.winnerNick });
      });
      // 투게스터의 tg_players 릴레이와 동일한 패턴 — 서버가 보낸 전체 인원
      // 목록을 그대로 iframe에 전달. 게임 쪽이 이걸로 players{}를 보정한다.
      room.onMessage("sc_roster", (msg)=>{
        postToMain({ type:"sc_roster", players: msg.players || [] });
      });
      // ────────────────────────────────────────────────────────────────

      room.onMessage("frame", (frame)=> {
        // lockstep: server gives inputs for each tick
        if (!sim) return;
        sim.step(frame.inputs || {});
      });

      room.onMessage("match", (m)=> {
        const meta = window.gameById ? window.gameById(m.gameId || room.state.mode) : null;
        if (meta && meta.type === "duel"){
          handleDuelMatch(m);
        } else if (sim && typeof sim.onMatch==="function"){
          sim.onMatch(m);
        }
      });
      room.onMessage("result", (r)=> {
        if(coop?.active&&coop.meta?.id==='mathfront'&&(r?.mode!=='mathfront'||(coop.startPayload?.matchId&&r?.matchId!==coop.startPayload.matchId)))return;
        try{ stopGameBgm(); }catch(_){ }
        // StarPaint/Bloomshot/Slime Arena own their result presentation.
        const activeEmbeddedId=String(coop?.meta?.id||room?.state?.mode||'');
        const starpaintResultActive=[r?.mode,activeEmbeddedId].some(id=>id==='malrang'||id==='starpaint'||id==='waterblast'||id==='bloomshot'||id==='mathfront');
        if (!starpaintResultActive) showResultOverlay(r);
        // Let embedded games show their own win/lose overlay too.
        postToAllIframes({ type: "duel_result", payload: r });
        // Bloomshot and Slime Arena: winner/loser screen stays visible briefly,
        // then all clients return to this same room. The authoritative Worker
        // follows with backToRoom and resets every READY flag to false.
        if (activeEmbeddedId === 'bloomshot' || activeEmbeddedId === 'waterblast') {
          scheduleStarpaintLocalReturn(1000);
        }
      });
      function returnToRoomLobbyLocal(reason){ returnStarpaintToRoomLobbyLocal(reason); }
      room.onMessage("backToRoom", (m)=> {
        if(coop?.active&&coop.meta?.id==='mathfront'&&coop.startPayload?.matchId&&(m?.mode!=='mathfront'||m?.matchId!==coop.startPayload.matchId))return;
        // Existing servers may still send this later (e.g. 6.5s). The cleanup is
        // idempotent, so a late legacy backToRoom is harmless after the local 2s return.
        returnToRoomLobbyLocal(m?.mode==='mathfront'?'mathfront-server-return':'');
      });

      room.onMessage("chat", (msg)=>{
        appendRoomChat(msg);
        try{
          if (coop && coop.active && String(coop?.meta?.id || '') === 'backrooms3d'){
            postToMain({ type:'br_msg', msg:{ kind:'chat', from:`room:${String(msg?.nick||'Player')}`, nick:String(msg?.nick||'Player'), text:String(msg?.text||'') } });
          }
        }catch(_){ }
      });
      room.onMessage("system", appendRoomChat);

      // chat ui
      els.roomChatSend.addEventListener("click", sendRoomChat);
      els.roomChatInput.addEventListener("keydown", (e)=>{ if (e.key==="Enter"){ e.preventDefault(); sendRoomChat(); } });

      // togester in-game dock chat ui (shown only in fullscreen)
      if (els.tgDockSend) els.tgDockSend.addEventListener("click", ()=>{ sendDockChat(); returnFocusToTogesterGame(); });
      if (els.tgDockInput){
        // Prevent gameplay key handling while typing.
        els.tgDockInput.addEventListener("keydown", (e)=>{
          try{ e.stopPropagation(); }catch(_){ }
          if (e.key === "Enter"){
            e.preventDefault();
            sendDockChat();
            returnFocusToTogesterGame();
          }
        });
        els.tgDockInput.addEventListener("keyup", (e)=>{ try{ e.stopPropagation(); }catch(_){ } });
        try{ setupKeyboardAwareForTgDock(); }catch(_){ }
      }

      // Ready / Start
      els.readyBtn.addEventListener("click", ()=>{
        if (isHost) return; // host does not need ready
        isReady = !isReady;
        try{ (isReady ? window.SFX?.readyOn : window.SFX?.readyOff)?.(); }catch(_){ }
        room.send("ready", { ready: isReady });
        renderPlayers();
      });
      els.startBtn.addEventListener("click", ()=>{
        if (els.startBtn.disabled) return;
        // light click sfx (start sfx + shake happens on server "started" for everyone)
        try{ window.SFX?.click?.(); }catch(_){ }

        const action = els.startBtn.dataset.action || "start";
        if (action === "practice"){
          const modeId = room?.state?.mode || "";
          const meta = window.gameById ? window.gameById(modeId) : null;
          if (meta && (meta.type === "coop" || localSoloModes.has(meta.id)) && meta.embedPath){
            try{ enterGameFullscreen(); }catch(_){ }
            try{ playGameBgm(meta.id); }catch(_){ }
            startCoopPractice(meta);
          }
          return;
        }

        room.send("start", { stackMode, cpuDifficulty, coopDifficulty: (["mathexplorer","math-explorer"].includes(room?.state?.mode) ? mathDifficulty : undefined) });
      });

      // Leave
      els.leaveBtn.addEventListener("click", leaveToLobby);

      // Browser fullscreen toggle (works in both standalone room and embedded-room mode)
      if (els.fullBtn && !els.fullBtn._wired){
        els.fullBtn._wired = true;
        const syncFsBtn = () => {
          const on = isEmbedded ? (localStorage.getItem('fullscreen_intent') === '1') : !!document.fullscreenElement;
          els.fullBtn.textContent = on ? "🗗" : "⛶";
          els.fullBtn.title = on ? "전체화면 해제" : "전체화면";
          els.fullBtn.setAttribute("aria-label", els.fullBtn.title);
        };

        els.fullBtn.addEventListener('click', async ()=>{
          try{
            if (isEmbedded) window.parent.postMessage({ type:'fs_toggle' }, '*');
            else await toggleBrowserFullscreenLocal();
          }catch(_){ }
          // (standalone) fullscreenchange event will also sync
          syncFsBtn();
        });

        document.addEventListener('fullscreenchange', syncFsBtn);
        window.addEventListener('storage', (e)=>{ if (e && e.key === 'fullscreen_intent') syncFsBtn(); });
        syncFsBtn();
      }

      // Mute toggle (shared with lobby). When embedded, also notify parent so
      // the lobby's button UI updates immediately.
      if (els.muteBtn && !els.muteBtn._wired && window.AudioManager){
        els.muteBtn._wired = true;

        els.muteBtn.addEventListener('click', async ()=>{
          try{ window.SFX && window.SFX.click && window.SFX.click(); }catch(_){ }
          const enabled = window.AudioManager.isEnabled(AUDIO_KEY);
          const next = !enabled;
          try{ window.AudioManager.setEnabled(AUDIO_KEY, next); }catch(_){ }
          _syncRoomAudio();
          _renderRoomMuteBtn();
          if (isEmbedded){
            try{ window.parent.postMessage({ type:'audio_pref', enabled: next }, '*'); }catch(_){ }
          }
        });

        // Initial state
        _syncRoomAudio();
        _renderRoomMuteBtn();
      }

      // Ensure WS closes even on tab close / navigation (auto-delete empty rooms)
      window.addEventListener("pagehide", ()=>{ try{ stopRoomPing(); room?.send?.('client_leave', { at: Date.now() }); }catch(_){} try{ room?.leave(); }catch(_){} });
      window.addEventListener("beforeunload", ()=>{ try{ stopRoomPing(); room?.send?.('client_leave', { at: Date.now() }); }catch(_){} try{ room?.leave(); }catch(_){} });

      // start loop
      // Legacy canvas simulation only; embedded games own their input protocol.
      const legacyInputTimer=setInterval(()=>maybeSendInputDelta(true),500);
      window.addEventListener("pagehide",()=>clearInterval(legacyInputTimer),{once:true});
      resizeCanvas();
      window.addEventListener("resize", resizeCanvas);
      wireInputs();
      // Spectate UI buttons
      duel.ui.specSplitBtn?.addEventListener("click", ()=>{ spec.mode = "split"; updateSpectateLayout(); renderSpectate(); });
      duel.ui.specSingleBtn?.addEventListener("click", ()=>{ spec.mode = "single"; spec.focus = "A"; updateSpectateLayout(); renderSpectate(); });
      duel.ui.specSwapBtn?.addEventListener("click", ()=>{ spec.focus = (spec.focus === "A") ? "B" : "A"; updateSpectateLayout(); renderSpectate(); });
      updateSpectateLayout();
      renderPlayers();

      // Start render loop
      requestAnimationFrame(draw);

      setStatus("", "info");
    }catch(err){
      setStatus(safeText(err?.message||"서버에 연결할 수 없습니다.",160)+" 로비로 돌아갑니다.", "error");
      setTimeout(()=>{ try{ window.__fsNavigating = true; }catch(_){ } location.href="./index.html"; }, 800);
    }
  }

  function leaveToLobby(){
    try{ stopGameBgm(); }catch(_){}
    // Tell the room server explicitly before destroying this page/iframe. In an
    // embedded room, immediately swapping the iframe to about:blank can otherwise
    // abort the WebSocket close frame and leave a ghost 1/N room in the lobby.
    try{ room?.send?.('client_leave', { at: Date.now(), reason:'leave_to_lobby' }); }catch(_){}
    // clear room chat UI (no persistence)
    if (els.roomChatLog) els.roomChatLog.innerHTML = "";
    try{ window.__fsNavigating = true; }catch(_){ }

    const finishLeave = ()=>{
      try{ room?.leave(); }catch(_){}
      if (isEmbedded){
        try{ window.parent.postMessage({ type:'embedded_room_leave' }, '*'); }catch(_){ }
        return;
      }
      location.href = "./index.html";
    };

    // A very short grace is enough to put client_leave on the socket while keeping
    // the UI responsive. The server then performs the authoritative cleanup.
    setTimeout(finishLeave, 90);
  }

  connect();
})();


// ---- BGM ----
(function(){
  const el = document.getElementById('bgmBattle');
  if (!el || !window.AudioManager) return;
  // keep handle so we can stop/resume on fullscreen game transitions
  // Slightly lower room BGM (was a bit loud)
  // Reduce room BGM volume by ~30%
  window.__bgmBattleHandle = window.AudioManager.attachAudioManager(el, { label: '방 음악 켜기', storageKey: 'audio_enabled', volume: 0.147 });
})();




