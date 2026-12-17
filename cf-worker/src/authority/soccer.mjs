// Shared soccer physics extracted from the existing client; no DOM, timers or client state reports.
const CW=900, CH=560;
const FX=40, FY=54, FW=820, FH=452;
const GOAL_W=14, GOAL_H=130;
// 배경 에셋은 원근 때문에 논리 사각형의 세로 중앙과 화면 중앙점이 다르다.
const KICKOFF_Y = FY + FH*0.407;
const GOAL_Y1 = FY + FH*0.13, GOAL_Y2 = FY + FH*0.48;
const GOAL_PLANE_LEFT_X = FX - GOAL_W*0.58;
const GOAL_PLANE_RIGHT_X = FX + FW + GOAL_W*0.58;
const PR=17, BR=11;
// 골문 유효 평면을 통과하면 짧은 골 연출 뒤 즉시 득점을 확정한다.
const GOAL_SCORE_LEFT_X = GOAL_PLANE_LEFT_X;
const GOAL_SCORE_RIGHT_X = GOAL_PLANE_RIGHT_X;
const KICK_RANGE = PR+BR+16;   // 강슛이 닿는 사거리(접촉보다 살짝 넉넉하게)
const TACKLE_RANGE = PR+5;       // 실제 접촉에 가까운 태클 판정
const DRIBBLE_DISTANCE = PR+BR-1; // 몸에 붙이지 않고 발끝에서 한 박자씩 굴리는 기본 거리
const MAX_BALL_SPEED = 6.35;      // 이동 중 킥이 선수보다 확실히 앞서도록 허용하되 마찰/중력으로 비거리를 제어
const BALL_GRAVITY = 0.061;       // 로프트가 떠 있기만 하지 않고 자연스럽게 내려오게 조정
const BALL_BOUNCE = 0.18;         // 잔디 바운드는 낮고 빠르게 안정됨
const BALL_AIR_DRAG = 0.9965;     // 공중 슛도 지나치게 멀리 뻗지 않게 감쇠
const BALL_GOAL_MAX_Z = 23;      // 배경 골대 크로스바 높이에 맞춘 물리 높이
const GOAL_POST_HALF_Y = 7.5;    // 좌우 골포스트 충돌 두께(공 반지름 포함 전)
const GOAL_CROSSBAR_HALF_Z = 3.4;// 크로스바 충돌 두께
const HEADER_MIN_Z = 10;         // 머리 높이까지 오지 않은 공은 헤딩 불가
const HEADER_MAX_Z = 34;         // 점프 헤딩 가능한 실제 머리 범위
const FIXED_STEP_MS = 1000/60;   // 물리/소유권 판정은 화면 주사율과 무관하게 60Hz 고정
const MAX_FIXED_STEPS = 5;        // 긴 프레임 뒤 과도한 따라잡기 방지
const BALL_PREDICTION_MIN_WAIT_MS = 1600; // 정상 왕복 지연 중에는 예측을 강제로 되감지 않는다
const BALL_PREDICTION_HARD_MAX_MS = 2600; // 응답 유실 시에도 예측이 무한 유지되지는 않게 한다
const BALL_PREDICTION_REJECT_SNAPSHOTS = 12; // 킥 이후 권위 스냅샷이 충분히 왔는데도 확정이 없을 때만 거부로 판단



const KICK_CHARGE_MS = 600;
const HEADER_COOLDOWN_MS=800;
const HEADER_DUR_MS=520;
const HEADER_CONTACT_DELAY_MS=210;
const HEADER_RANGE=PR+BR+5; // 몸 전체가 아니라 실제 머리 근처의 짧은 접촉 범위
const TACKLE_COOLDOWN_MS = 3000;
const TACKLE_DUR_MS = 230;
const STUN_MS = 550;


function makeKickSpec(charge, dir, playerVX=0, playerVY=0){
  const c=clamp(Number(charge)||0,0,1);
  const fx=Math.cos(dir), fy=Math.sin(dir);
  const forwardRun=Math.max(0,Number(playerVX||0)*fx+Number(playerVY||0)*fy);

  // 정지 킥의 힘과 달리기 관성을 분리한다. 달리는 중에는 공의 첫 속도가
  // 반드시 선수의 전진 속도보다 빨라야 하므로, 단순 가산 뒤 낮은 상한으로
  // 잘라 버리지 않고 "선수 속도 + 분리 여유"를 최저값으로 보장한다.
  const power=1.62+1.28*Math.pow(c,1.72);
  const runningKick=forwardRun>.45;
  const runCarry=runningKick?Math.min(1.70,forwardRun*.40):0;
  // 이동 중 킥은 충전량이 작아도 드리블 속도와 분명히 분리돼야 한다.
  // 선수의 전진속도보다 최소 1.65px/step 빠르게 하고, 낮은 로프트를 항상 준다.
  const separationSpeed=runningKick ? Math.max(forwardRun+1.65+.25*c,5.65+.28*c) : 0;
  const launchSpeed=Math.min(MAX_BALL_SPEED,Math.max(power+runCarry,separationSpeed));
  const loft=runningKick
    ? lerp(1.18,2.05,c)
    : (c<.48?0:lerp(.90,2.18,(c-.48)/.52));
  return {
    charge:c,dir,power,runCarry,forwardRun,runningKick,launchSpeed,
    startLead:DRIBBLE_DISTANCE+Math.min(14.0,forwardRun*2.55),
    loft,vx:fx*launchSpeed,vy:fy*launchSpeed,vz:loft
  };
}
function stepFreeBallState(state, steps=1){
  const count=Math.max(0,Number(steps)||0);
  state.x+=Number(state.vx||0)*count;
  state.y+=Number(state.vy||0)*count;
  state.z=Math.max(0,Number(state.z||0)+Number(state.vz||0)*count);
  state.vz=Number(state.vz||0)-BALL_GRAVITY*count;
  if(state.z<=0&&state.vz<0){
    const impact=Math.abs(state.vz);
    state.z=0;
    state.vz=impact>1.25?impact*BALL_BOUNCE:0;
  }
  const preDragSpeed=Math.hypot(Number(state.vx||0),Number(state.vy||0));
  // 잔디 위 공은 일정 비율로 영원히 미끄러지지 않는다. 느린 패스는 빨리 멈추고,
  // 강하게 찬 공은 초반 속도를 유지하다 속도가 낮아지면 자연스럽게 감속한다.
  let groundDrag=.975;
  if(preDragSpeed>4.20) groundDrag=.920;
  else if(preDragSpeed>3.60) groundDrag=.950;
  else if(preDragSpeed>2.85) groundDrag=.975;
  else if(preDragSpeed>2.05) groundDrag=.985;
  else if(preDragSpeed>1.25) groundDrag=.980;
  else if(preDragSpeed>.70) groundDrag=.966;
  else groundDrag=.948;
  const drag=Math.pow(state.z>0?BALL_AIR_DRAG:groundDrag,count);
  state.vx*=drag; state.vy*=drag;
  if(state.z<=0&&Math.hypot(state.vx,state.vy)<.055){state.vx=0;state.vy=0;}
  const speed=Math.hypot(state.vx,state.vy);
  if(speed>MAX_BALL_SPEED){ state.vx*=MAX_BALL_SPEED/speed; state.vy*=MAX_BALL_SPEED/speed; }
  // 라인 밖 처리는 호스트 규칙 루프에서 킥인/코너/골킥으로 판정한다.
  // 여기서 벽처럼 반사시키면 아웃 상황이 사라지고 골대 뒤로 공이 끼게 된다.
  state.x=clamp(state.x,FX-GOAL_W-BR-92,FX+FW+GOAL_W+BR+92);
  state.y=clamp(state.y,FY-BR-76,FY+FH+BR+76);
  return state;
}
function dribbleTargetForPlayer(p, vx, vy, now=Date.now()){
  const speed=Math.hypot(vx||0,vy||0);
  const dir=Number.isFinite(p.dir)?p.dir:0;
  const fx=Math.cos(dir), fy=Math.sin(dir);
  // 드리블 위치를 Date.now() 기반 발 터치 파형으로 만들면 호스트와 게스트의
  // 시계/수신 시점 차이만큼 서로 다른 공 좌표를 계산한다. 공 판정과 화면 위치는
  // 하나의 결정론적 목표를 사용하고, 달리는 느낌은 속도에 따른 앞 간격으로만 낸다.
  const lead=DRIBBLE_DISTANCE+Math.min(7.0,speed*1.05);
  return {x:p.x+fx*lead,y:p.y+fy*lead,speed};
}
function clamp(v,lo,hi){ return v<lo?lo:(v>hi?hi:v); }
function lerp(a,b,t){ return a+(b-a)*t; }
function soccerTeam(value,seat=-1){return value==='A'||value==='red'?'A':value==='B'||value==='blue'?'B':Number(seat)%2===0?'A':'B';}
function defaultDir(team){ return team==='A' ? 0 : Math.PI; }
export function createSoccerEngine(players,stamp,events={}){
let clock=stamp, ball, goalSerial=0, ballSeq=0, restartLockUntil=0, pendingGoalVisual=null,pendingFieldOut=null,fieldRestartTeam=null,fieldRestartTeamUntil=0,fieldRestartText='',fieldRestartUntil=0,fieldRestartSerial=0,lastBallSpeedSeen=0,goalPending=false;
const Date={now:()=>clock},mySid='server',isHost=true,gameActive=true,gameOver=false,tackleActiveUntil=0,stunUntilMap=Object.create(null);
const no=()=>{},sfxAirWhoosh=no,playKickImpactOnce=no,sfxHeader=no,sfxTackle=no,spawnRing=no,sendBallSnapshot=no;
function isStunned(sid,now=clock){return (stunUntilMap[sid]||0)>now;}
function applyStun(sid,dur){stunUntilMap[sid]=clock+dur;events.stun?.(sid,dur);}
function isRoundLocked(){return clock<restartLockUntil;}
function spawn(p){const side=Object.values(players).filter(q=>q.team===p.team).sort((a,b)=>a.seat-b.seat),idx=Math.max(0,side.indexOf(p));return {x:p.team==='A'?FX+FW*.28:FX+FW*.72,y:clamp(KICKOFF_Y+([0,-78,78,-142,142][idx]??0),FY+PR+4,FY+FH-PR-4)};}
function reset(owner='',neutral=false){for(const [sid,p] of Object.entries(players)){Object.assign(p,spawn(p),{vx:0,vy:0,dir:defaultDir(p.team),kickAt:0,headerAt:0,tackleAt:0,tackle:false,claimAt:0,_kickReceivedAt:0,_headerPoseUntil:0,_tacklePoseUntil:0,_headerContactAt:0,_input:null,_kickAck:0,_kickAccepted:false});delete stunUntilMap[sid];}ball={x:FX+FW/2,y:KICKOFF_Y,z:0,vx:0,vy:0,vz:0,owner:null,ownerUntil:0,lastKicker:null,noPickupUntil:0};pendingGoalVisual=null;pendingFieldOut=null;fieldRestartTeam=null;fieldRestartTeamUntil=0;fieldRestartText='';fieldRestartUntil=0;restartLockUntil=neutral?clock+520:clock;if(players[owner]){const p=players[owner];p.x=ball.x+(p.team==='A'?-DRIBBLE_DISTANCE:DRIBBLE_DISTANCE);p.y=ball.y;ball.owner=owner;ball.ownerUntil=clock+1200;}}
function scoreGoal(team){goalSerial++;reset('',true);events.goal?.(team,goalSerial);}
function announceFieldRestart(text, ms=850){
  fieldRestartText=String(text||'');
  fieldRestartUntil=Date.now()+ms;
  fieldRestartSerial++;
}
function returnBallFromOut(side){
  const now=Date.now();
  const midX=FX+FW/2, midY=FY+FH/2;
  let tx=midX,ty=midY;
  if(side==='top'){
    ball.y=FY-BR-2; tx=clamp(ball.x,FX+80,FX+FW-80); ty=FY+FH*.34;
  }else if(side==='bottom'){
    ball.y=FY+FH+BR+2; tx=clamp(ball.x,FX+80,FX+FW-80); ty=FY+FH*.66;
  }else if(side==='left'){
    ball.x=FX-GOAL_W-BR-2; tx=FX+FW*.27; ty=clamp(ball.y,FY+60,FY+FH-60);
  }else{
    ball.x=FX+FW+GOAL_W+BR+2; tx=FX+FW*.73; ty=clamp(ball.y,FY+60,FY+FH-60);
  }
  const dx=tx-ball.x,dy=ty-ball.y,len=Math.max(.001,Math.hypot(dx,dy));
  // 중간 세기의 낮은 킥처럼 안쪽으로 되돌린다. 즉시 재배치하지 않고
  // 선 밖 좌표에서 출발하므로 공이 경기장 안으로 날아드는 과정이 보인다.
  const power=4.35;
  ball.owner=null;ball.ownerUntil=0;ball.ownerSince=0;
  ball.vx=dx/len*power;ball.vy=dy/len*power;
  ball.z=Math.max(1.5,ball.z||0);ball.vz=Math.max(.55,Math.min(1.15,Math.abs(ball.vz||0)+.55));
  ball.noPickupUntil=now+330;ball.noStealUntil=now+430;
  ball.impactAt=`return:${now}`;ball.impactPower=.58;ball.impactDir=Math.atan2(ball.vy,ball.vx);
  announceFieldRestart('공이 경기장 안으로 돌아옵니다',620);
  spawnRing(ball.x,ball.y,'rgba(255,255,255,.72)');
  sendBallSnapshot();
}
function handleFieldOut(prevX,prevY){
  const now=Date.now();
  if(isRoundLocked()||now<Number(ball._outReturnLockUntil||0))return false;

  // 포스트 사이·크로스바 아래의 유효 골문은 네트 안쪽 목표선까지 계속 진행한다.
  const insideGoalTunnel = ball.y>GOAL_Y1+GOAL_POST_HALF_Y+BR*.55 &&
    ball.y<GOAL_Y2-GOAL_POST_HALF_Y-BR*.55 &&
    (ball.z||0)+BR*.32<BALL_GOAL_MAX_Z-GOAL_CROSSBAR_HALF_Z;
  if(ball.x<FX-GOAL_W-BR && insideGoalTunnel && ball.x>GOAL_SCORE_LEFT_X-BR*1.5)return false;
  if(ball.x>FX+FW+GOAL_W+BR && insideGoalTunnel && ball.x<GOAL_SCORE_RIGHT_X+BR*1.5)return false;

  let side='';
  if(ball.y<FY-BR)side='top';
  else if(ball.y>FY+FH+BR)side='bottom';
  else if(ball.x<FX-GOAL_W-BR)side='left';
  else if(ball.x>FX+FW+GOAL_W+BR)side='right';
  if(!side)return false;

  ball._outReturnLockUntil=now+700;
  returnBallFromOut(side);
  return true;
}
function collideGoalFrame(prevX,prevY,prevZ){
  const leftPlane=GOAL_PLANE_LEFT_X,rightPlane=GOAL_PLANE_RIGHT_X;
  const crossedLeft=prevX>=leftPlane-BR&&ball.x<leftPlane+BR;
  const crossedRight=prevX<=rightPlane+BR&&ball.x>rightPlane-BR;
  const nearPlane=crossedLeft||crossedRight;
  if(!nearPlane)return false;
  const postHit=Math.abs(ball.y-GOAL_Y1)<=GOAL_POST_HALF_Y+BR*.42||Math.abs(ball.y-GOAL_Y2)<=GOAL_POST_HALF_Y+BR*.42;
  const insideMouth=ball.y>GOAL_Y1+GOAL_POST_HALF_Y&&ball.y<GOAL_Y2-GOAL_POST_HALF_Y;
  const crossbarHit=insideMouth&&Math.abs((ball.z||0)-BALL_GOAL_MAX_Z)<=GOAL_CROSSBAR_HALF_Z+2.2;
  if(!postHit&&!crossbarHit)return false;
  if(crossedLeft){ball.x=leftPlane+BR+1;ball.vx=Math.abs(ball.vx)*.58;}
  else {ball.x=rightPlane-BR-1;ball.vx=-Math.abs(ball.vx)*.58;}
  if(crossbarHit){ball.vz=-Math.max(.8,Math.abs(ball.vz||0)*.55);ball.z=Math.min(ball.z,BALL_GOAL_MAX_Z-GOAL_CROSSBAR_HALF_Z-1);}
  else {ball.vy+=(ball.y<(GOAL_Y1+GOAL_Y2)/2?-1:1)*.65;}
  ball.owner=null;ball.ownerUntil=0;ball.noPickupUntil=Date.now()+180;
  ball.impactAt=`frame:${Date.now()}`;ball.impactPower=.5;ball.impactDir=Math.atan2(ball.vy,ball.vx);
  sfxTackle();sendBallSnapshot();
  return true;
}
function beginGoalVisual(team){
  if(pendingGoalVisual||goalPending)return;
  const now=Date.now();
  const goalDir=team==='A'?1:-1;
  const targetX=team==='A'?GOAL_SCORE_RIGHT_X:GOAL_SCORE_LEFT_X;
  ball.owner=null;ball.ownerUntil=0;ball.noPickupUntil=now+1400;
  // 골문 입구를 통과한 순간부터 연출을 시작한다. 공은 여기서 멈추지 않고
  // 네트 안쪽 목표선까지 실제 물리 좌표로 이동한 뒤에만 득점 처리된다.
  pendingGoalVisual={team,targetX,goalDir,enteredAt:now,insideAt:0};
  sendBallSnapshot();
}
function playerSidOf(p){
  for (const [sid, v] of Object.entries(players)) if (v === p) return sid;
  return null;
}
function updateBallHost(advancePhysics=true){
  if (!isHost || !gameActive || gameOver) return;
  const now = Date.now();
  // 아웃 연출 중에는 선수 입력/재획득은 잠그되 공 물리만 계속 진행해
  // 선 밖으로 날아가는 장면을 끝까지 보여준다.
  if (isRoundLocked(now) && !pendingFieldOut) return;
  if(pendingFieldOut){
    const prevBallX=ball.x,prevBallY=ball.y;
    if(advancePhysics)stepFreeBallState(ball,1);
    handleFieldOut(prevBallX,prevBallY);
    return;
  }
  if(pendingGoalVisual){
    // 골문을 통과한 뒤에는 득점 확정을 깊은 네트 좌표까지 기다리지 않는다.
    // 이전 패치에서 GOAL_SCORE_*를 골대 뒤쪽으로 밀어 둔 탓에 공이 골대에
    // 박힌 것처럼 오래 남거나 저속 공에서 득점이 늦어질 수 있었다.
    const g=pendingGoalVisual;
    const goalDir=Number(g.goalDir||0)||1;
    const towardSpeed=Math.max(1.35,Math.abs(ball.vx||0));
    ball.vx=goalDir*towardSpeed;
    if(!advancePhysics)return;
    stepFreeBallState(ball,1);
    ball.vx*=.965;ball.vy*=.94;ball.vz*=.91;
    ball.y=clamp(ball.y,GOAL_Y1+GOAL_POST_HALF_Y+BR*.5,GOAL_Y2-GOAL_POST_HALF_Y-BR*.5);
    if(now-g.enteredAt>=180){
      const team=g.team;pendingGoalVisual=null;scoreGoal(team);
    }
    return;
  }

  // 공 소유권은 선수 반복 순서에 따라 여러 번 덮어쓰지 않는다.
  // 한 프레임의 모든 접촉/claim 후보를 먼저 모은 뒤 가장 적합한 한 명만 선정한다.
  const AUTH_PICKUP_Z=5;
  const stateBySid={};
  const pickupCandidates=[];
  const groundBall=(ball.z||0)<AUTH_PICKUP_Z;

  for(const [sid,p] of Object.entries(players)){
    const fresh=sid===mySid||now-Number(p.netT||0)<350;
    const effectiveVX=sid===mySid?(p.vx||0):fresh?(p.netVX||0):0;
    const effectiveVY=sid===mySid?(p.vy||0):fresh?(p.netVY||0):0;
    const speed=Math.hypot(effectiveVX,effectiveVY);
    const controlX=clamp(p.x,FX+PR,FX+FW-PR);
    const controlY=clamp(p.y,FY+PR,FY+FH-PR);
    const dx=ball.x-controlX,dy=ball.y-controlY;
    const d=Math.hypot(dx,dy)||0.0001;
    const minD=PR+BR;
    const restartTeamLocked=fieldRestartTeam&&now<fieldRestartTeamUntil&&p.team!==fieldRestartTeam;
    const pickupLocked=restartTeamLocked||(ball.lastKicker===sid&&now<Number(ball.noPickupUntil||0));
    const carrying=groundBall&&ball.owner===sid&&now<(ball.ownerUntil||0)&&d<minD+28;
    const ownerIsOpponent=!!(ball.owner&&ball.owner!==sid&&players[ball.owner]&&players[ball.owner].team!==p.team);
    const stealReady=ownerIsOpponent&&now>=Number(ball.noStealUntil||0)&&groundBall&&d<minD+2;

    const reportedPlayerX=Number(p.netX),reportedPlayerY=Number(p.netY);
    const reportedBallX=Number(p.dribbleBallX),reportedBallY=Number(p.dribbleBallY);
    const dribbleFresh=now-Number(p._dribbleReceivedAt||0)<=220;
    const reportedContact=!!(sid!==mySid&&p.dribble&&dribbleFresh&&
      Number.isFinite(reportedPlayerX)&&Number.isFinite(reportedPlayerY)&&
      Number.isFinite(reportedBallX)&&Number.isFinite(reportedBallY)&&
      Math.hypot(reportedBallX-reportedPlayerX,reportedBallY-reportedPlayerY)<minD+18&&
      Math.hypot(ball.x-reportedBallX,ball.y-reportedBallY)<72&&d<minD+8);

    const claimPending=!!(p.claimAt&&p.claimAt!==p._lastClaimAt);
    let claimValid=false,claimExpired=false;
    if(claimPending){
      const claimAge=now-Number(p._claimReceivedAt||now);
      const claimBX=Number(p.claimBallX),claimBY=Number(p.claimBallY);
      const claimPlayerDist=Math.hypot(claimBX-controlX,claimBY-controlY);
      claimExpired=claimAge<0||claimAge>700;
      // 재시도는 공중볼이 착지하는 짧은 시간만 허용한다. 현재 권위 공과 선수가
      // 실제 접촉 중이어야 하므로 과거 claim 좌표가 나중에 공을 훔칠 수 없다.
      claimValid=!claimExpired&&!pickupLocked&&groundBall&&
        Number.isFinite(claimPlayerDist)&&claimPlayerDist<minD+22&&d<minD+22;
      p._claimAttempts=Number(p._claimAttempts||0)+1;
    }

    stateBySid[sid]={sid,p,effectiveVX,effectiveVY,speed,controlX,controlY,dx,dy,d,minD,
      pickupLocked,carrying,ownerIsOpponent,stealReady,reportedContact,claimPending,claimValid,claimExpired};

    if(!pickupLocked&&groundBall){
      // 우선순위가 같으면 실제 권위 공에 더 가까운 선수를 선택한다.
      if(stealReady)pickupCandidates.push({sid,priority:4,d});
      else if(claimValid)pickupCandidates.push({sid,priority:3,d});
      else if(carrying)pickupCandidates.push({sid,priority:2,d});
      else if(d<minD+4||reportedContact)pickupCandidates.push({sid,priority:1,d});
    }
  }

  pickupCandidates.sort((a,b)=>b.priority-a.priority||a.d-b.d||String(a.sid).localeCompare(String(b.sid)));
  const pickupWinner=pickupCandidates.length?stateBySid[pickupCandidates[0].sid]:null;
  // 유효 claim은 같은 경합 프레임에서 승패와 무관하게 모두 소비한다.
  // 아직 공중인 경우처럼 일시적으로 무효인 claim만 700ms 안에서 재시도한다.
  for(const st of Object.values(stateBySid)){
    if(st.claimPending&&(st.claimValid||st.claimExpired))st.p._lastClaimAt=st.p.claimAt;
  }
  if(pickupWinner){
    const {sid,p,effectiveVX,effectiveVY,speed,controlX,controlY,dx,dy,d,claimValid}=pickupWinner;
    const moving=speed>.08;
    const target=dribbleTargetForPlayer(p,effectiveVX,effectiveVY,now);
    const wasOwner=ball.owner===sid&&now<(ball.ownerUntil||0);
    // 새 소유권이 확정되는 순간에는 이전 자유공/킥 위치에서 발앞까지 보간하지 않는다.
    // 그 보간이 재드리블 시작 시 공이 옆이나 뒤에 남아 있다가 뒤늦게 붙는 공통 원인이었다.
    // 최초 획득은 결정론적인 발앞 목표로 즉시 스냅하고, 이미 소유 중일 때만 부드럽게 추종한다.
    if(!wasOwner){
      const previousOwner=ball.owner;
      const isSteal=!!(previousOwner&&previousOwner!==sid&&players[previousOwner]&&players[previousOwner].team!==p.team);
      // 탈취는 공을 새 선수 발앞으로 한 프레임에 순간이동시키지 않는다.
      // 실제 접촉점에서 140ms 정도 발앞으로 끌려오게 해 소유권 전환이 자연스럽게 보인다.
      const blend=isSteal?.34:1;
      ball.x=lerp(ball.x,target.x,blend);
      ball.y=lerp(ball.y,target.y,blend);
      ball.vx=lerp(ball.vx,effectiveVX*.78,isSteal?.44:1);
      ball.vy=lerp(ball.vy,effectiveVY*.78,isSteal?.44:1);
      ball.ownerTransitionUntil=isSteal?now+140:0;
    }else{
      const transitioning=now<Number(ball.ownerTransitionUntil||0);
      const blend=transitioning?.46:(moving?.82:.90);
      ball.x=lerp(ball.x,target.x,blend);
      ball.y=lerp(ball.y,target.y,blend);
      ball.vx=lerp(ball.vx,effectiveVX*.78,transitioning?.48:(moving?.38:.30));
      ball.vy=lerp(ball.vy,effectiveVY*.78,transitioning?.48:(moving?.38:.30));
    }
    ball.z=0;ball.vz=0;
    const changedOwner=ball.owner!==sid;
    ball.owner=sid;
    ball.ownerUntil=now+260;
    if(changedOwner){ ball.ownerSince=now; ball.noStealUntil=now+240; }
    if(claimValid){
      sendBallSnapshot();
    }
  }else if(ball.owner&&now>(ball.ownerUntil||0)){
    ball.owner=null;
  }

  for (const [sid,p] of Object.entries(players)){
    const st=stateBySid[sid];
    const effectiveVX=st.effectiveVX,effectiveVY=st.effectiveVY;
    const remoteSpeed=st.speed;
    const controlX=st.controlX,controlY=st.controlY;
    const dx=st.dx,dy=st.dy,d=st.d,minD=st.minD;

    // 충전 슛: kickAt이 마지막으로 처리한 값과 다르면 "새 킥"으로 인식(간헐적
    // 위치 패킷에 덮여 한 프레임짜리 이벤트가 사라지지 않도록 sticky 필드로 옴).
    if (p.kickAt && p.kickAt !== p._lastKickAt){
      const kickPX=Number.isFinite(p.kickX)?p.kickX:p.x;
      const kickPY=Number.isFinite(p.kickY)?p.kickY:p.y;
      const reportedBallX=Number(p.kickBallX), reportedBallY=Number(p.kickBallY);
      const requestBallDist=Math.hypot(reportedBallX-kickPX,reportedBallY-kickPY);
      const receiveAge=now-Number(p._kickReceivedAt||now);
      // 서로 다른 기기의 Date.now()를 비교하지 않는다. 호스트가 이 edge를
      // 처음 받은 시각을 기준으로 짧은 재시도 창을 두어, 첫 프레임에 공 위치가
      // 어긋나도 sticky 패킷이 도착하는 동안 정상 처리할 수 있게 한다.
      const timelyKick=receiveAge>=0&&receiveAge<=250;
      const reportedContact=Number.isFinite(requestBallDist)&&requestBallDist<KICK_RANGE+32;
      const ownedByShooter=ball.owner===sid&&now<(ball.ownerUntil||0);
      const reportedNearAuthority=Number.isFinite(reportedBallX)&&Number.isFinite(reportedBallY)&&
        Math.hypot(ball.x-reportedBallX,ball.y-reportedBallY)<112;
      const kickInRange=timelyKick&&(ownedByShooter||d<KICK_RANGE+22);
      if(p.kickAt>=(p._kickAck||0)){p._kickAck=p.kickAt;p._kickAccepted=kickInRange;}
      if (kickInRange){
        // 성공한 경우에만 edge를 소비한다. 실패한 첫 프레임에서 미리 소비하면
        // 뒤이어 온 동일 킥 패킷이 모두 무시되어 간헐적으로 공이 안 차진다.
        p._lastKickAt = p.kickAt;
        p._pendingKickAt = 0;
        const dir = Number.isFinite(p.kickDir) ? p.kickDir : (Number.isFinite(p.dir) ? p.dir : Math.atan2(dy,dx));
        const charge=clamp(p.kickCharge||0,0,1);
        const kickVX=Number.isFinite(p.kickVX)?p.kickVX:effectiveVX;
        const kickVY=Number.isFinite(p.kickVY)?p.kickVY:effectiveVY;
        const spec=makeKickSpec(charge,dir,kickVX,kickVY);
        // 소유 중 킥은 게스트와 호스트가 같은 선수 발앞 시작점을 사용한다.
        // 자유공은 권위 공 좌표를 그대로 사용하며, 보고 좌표로 임의 보정하지 않는다.
        if(ownedByShooter){
          ball.x=clamp(kickPX+Math.cos(dir)*spec.startLead,FX-GOAL_W-BR,FX+FW+GOAL_W+BR);
          ball.y=clamp(kickPY+Math.sin(dir)*spec.startLead,FY+BR,FY+FH-BR);
        }
        ball.vx=spec.vx;
        ball.vy=spec.vy;
        ball.vz=spec.vz;
        ball.z=Math.max(0,ball.z||0);
        if(spec.loft>0)sfxAirWhoosh(charge);
        // 속도 변화로 이펙트를 추측하면 보간/프레임 속도에 따라 양쪽에서
        // 사라질 수 있다. 호스트가 확정한 킥 id를 공 스냅샷에 실어 전원이
        // 정확히 한 번씩 같은 이펙트를 재생하게 한다.
        ball.impactAt=String(p.kickAt||now);
        ball.impactPower=charge;
        ball.impactDir=dir;
        ball.owner=null;
        ball.ownerUntil=0;
        ball.lastKicker=sid;
        ball.noPickupUntil=now+(spec.runningKick?560:420);
        p._kickPoseUntil=now+180;
        playKickImpactOnce(ball.impactAt,ball.x,ball.y,charge,dir);
        // 같은 프레임의 속도 변화 감지기가 이 효과를 한 번 더 재생하지 않게 기준 갱신.
        lastBallSpeedSeen=Math.hypot(ball.vx,ball.vy);
        // 다음 30ms 주기를 기다리지 않고 같은 호출 스택에서 권위 킥을 전송한다.
        sendBallSnapshot();
      }else{
        // 오래된 실패 edge만 만료 처리한다. 재시도 창 안에서는 소비하지 않는다.
        p._lastKickAt=p.kickAt;
        p._pendingKickAt=0;
      }
    }

    // 헤딩도 킥과 같은 edge id 방식으로 호스트가 한 번만 판정한다. 단순한
    // header=true 상태를 여러 프레임 처리하면 공에 힘이 누적되므로 반드시
    // headerAt과 _lastHeaderAt을 비교한다. 게스트는 버튼 순간의 공 좌표도
    // 함께 보내 왕복 지연 중 공이 조금 이동해도 유효한 접촉을 잃지 않는다.
    if(p.headerAt&&p.headerAt!==p._lastHeaderAt&&now>=(p._headerContactAt||0)){
      p._lastHeaderAt=p.headerAt;
      const headerPX=Number.isFinite(p.headerX)?p.headerX:controlX;
      const headerPY=Number.isFinite(p.headerY)?p.headerY:controlY;
      const requestDist=Math.hypot(Number(p.headerBallX)-headerPX,Number(p.headerBallY)-headerPY);
      const reportedDrift=Math.hypot(ball.x-Number(p.headerBallX),ball.y-Number(p.headerBallY));
      const airborne=(ball.z||0)>=HEADER_MIN_Z&&(ball.z||0)<=HEADER_MAX_Z;
      const headDir=Number.isFinite(p.headerDir)?p.headerDir:(Number.isFinite(p.dir)?p.dir:0);
      const frontDot=((ball.x-headerPX)*Math.cos(headDir)+(ball.y-headerPY)*Math.sin(headDir));
      const nearHead=d<HEADER_RANGE&&frontDot>-9&&frontDot<HEADER_RANGE+7;
      const reportedNearHead=Number.isFinite(requestDist)&&requestDist<HEADER_RANGE+2&&reportedDrift<30;
      const headerInRange=airborne&&(nearHead||reportedNearHead);
      if(headerInRange){
        const dir=Number.isFinite(p.headerDir)?p.headerDir:(Number.isFinite(p.dir)?p.dir:0);
        const power=1.95;
        ball.vx=Math.cos(dir)*power+(ball.vx||0)*.24;
        ball.vy=Math.sin(dir)*power+(ball.vy||0)*.24;
        // 헤딩은 수평 방향을 바꾸면서 공을 다시 살짝 띄운다.
        ball.vz=Math.max(2.8,Math.abs(ball.vz||0)*.42+1.8);
        ball.owner=null;ball.ownerUntil=0;ball.lastKicker=null;ball.noPickupUntil=0;
        ball.impactAt=`h:${p.headerAt}`;
        ball.impactPower=.62;
        ball.impactDir=dir;
        playKickImpactOnce(ball.impactAt,ball.x,ball.y,.62,dir);
        sfxHeader();
        lastBallSpeedSeen=Math.hypot(ball.vx,ball.vy);
      }
    }

    // 돌진 태클: 상대 팀 선수와 부딪히면 스턴시키고 공을 살짝 튕겨낸다.
    // 서버는 sc_stun을 seat 0(호스트)만 보낼 수 있게 막아뒀으므로, 태클
    // "판정" 자체는 반드시 호스트 쪽에서 해야 한다 — 그래서 각 클라이언트는
    // 의사만(sc_pos.tackle) 보내고, 실제 스턴 발생은 여기 호스트 루프에서만.
    if (p.tackle && now < (sid===mySid?tackleActiveUntil:Number(p._tacklePoseUntil||0))){
      for (const q of Object.values(players)){
        if (q === p || q.team === p.team) continue;
        if (isStunned(playerSidOf(q), now)) continue;
        const qd = Math.hypot(q.x-p.x, q.y-p.y);
        // Movement separates bodies at PR*1.72, so contact must be reachable
        // without requiring the players to overlap through that collision boundary.
        if (qd < Math.max(TACKLE_RANGE,PR*1.72+4)){
          const qsid = playerSidOf(q);
          const key = qsid;
          if ((p._tackleHitAt && p._tackleHitAt[key] && now - p._tackleHitAt[key] < 700)) continue;
          p._tackleHitAt = p._tackleHitAt || {};
          p._tackleHitAt[key] = now;
          applyStun(qsid, STUN_MS, /*local broadcast now, plus tell server*/true);
          // 태클한 방향으로 공도 살짝 튕겨나가도록(뺏는 느낌)
          const bd = Math.hypot(ball.x-q.x, ball.y-q.y);
          if (bd < KICK_RANGE&&(ball.z||0)<5){
            ball.vx = Math.cos(p.dir)*0.90;
            ball.vy = Math.sin(p.dir)*0.90;
            ball.owner=null;
            ball.ownerUntil=0;
          }
        }
      }
    }
  }

  if(ball.owner&&now>(ball.ownerUntil||0))ball.owner=null;

  // 메시지 수신 콜백에서는 액션/소유권만 처리한다. 실제 공 물리는
  // 고정 60Hz 게임 루프에서 프레임당 정확히 한 번만 진행한다.
  if(!advancePhysics) return;

  const prevBallX=ball.x, prevBallY=ball.y, prevBallZ=ball.z||0;
  stepFreeBallState(ball,1);

  // 골문 입구를 통과하면 네트 안쪽 이동 연출을 시작한다. 득점 자체는
  // beginGoalVisual 이후 공이 안쪽 목표선에 도달한 뒤에만 확정된다.
  function crossedGoalMouth(lineX,movingLeft){
    const crossed=movingLeft
      ? (prevBallX>=lineX&&ball.x<lineX)
      : (prevBallX<=lineX&&ball.x>lineX);
    if(!crossed)return false;
    const denom=ball.x-prevBallX;
    const t=Math.abs(denom)<1e-6?1:clamp((lineX-prevBallX)/denom,0,1);
    const crossY=lerp(prevBallY,ball.y,t);
    const crossZ=lerp(prevBallZ,ball.z||0,t);
    return crossY>GOAL_Y1+GOAL_POST_HALF_Y+BR*.55&&
      crossY<GOAL_Y2-GOAL_POST_HALF_Y-BR*.55&&
      crossZ+BR*.32<BALL_GOAL_MAX_Z-GOAL_CROSSBAR_HALF_Z;
  }
  // 포스트와 크로스바에 닿으면 골이 아니라 실제처럼 튕겨 나온다.
  if(collideGoalFrame(prevBallX,prevBallY,prevBallZ))return;
  if(crossedGoalMouth(GOAL_PLANE_LEFT_X,true)){ beginGoalVisual('B'); return; }
  if(crossedGoalMouth(GOAL_PLANE_RIGHT_X,false)){ beginGoalVisual('A'); return; }

  // 골문이 아닌 경기장 선 밖으로 나가면 선 밖 위치에서 중간 세기의 낮은 킥처럼
  // 경기장 안으로 자동 복귀한다. 순간이동식 킥인/골킥은 사용하지 않는다.
  if(handleFieldOut(prevBallX,prevBallY))return;
}
function input(sid,d,now){const p=players[sid];if(!p||!d||typeof d!=='object'||now<restartLockUntil||Number(d.goalSerial)!==goalSerial)return false;clock=Math.max(clock,now);const seq=Number(d.stateSeq);if(Number.isSafeInteger(seq)&&seq>0&&seq>(p._inputSeq||0)&&Number.isFinite(d.dx)&&Number.isFinite(d.dy)){p._inputSeq=seq;p._input={dx:clamp(d.dx,-1,1),dy:clamp(d.dy,-1,1),sprint:d.sprint===true,charging:d.charging===true,at:clock};}for(const [kind,cooldown] of [['kick',220],['header',HEADER_COOLDOWN_MS],['tackle',TACKLE_COOLDOWN_MS]]){const id=Number(d[kind+'At']);if(!Number.isSafeInteger(id)||id<=0||id<=(p['_edge_'+kind]||0))continue;p['_edge_'+kind]=id;if(isStunned(sid)||clock<(p['_cool_'+kind]||0)){if(kind==='kick'){p._kickAck=id;p._kickAccepted=false;}continue;}p['_cool_'+kind]=clock+cooldown;p[kind+'At']=id;p[kind+'X']=p.x;p[kind+'Y']=p.y;p[kind+'Dir']=p.dir;p[kind+'BallX']=ball.x;p[kind+'BallY']=ball.y;if(kind==='kick'){p.kickCharge=clamp(Number(d.kickCharge)||0,0,1);p.kickVX=p.vx;p.kickVY=p.vy;p._kickReceivedAt=clock;}if(kind==='header'){p._headerPoseUntil=clock+HEADER_DUR_MS;p._headerContactAt=clock+HEADER_CONTACT_DELAY_MS;}if(kind==='tackle')p._tacklePoseUntil=clock+TACKLE_DUR_MS;}return true;}
function step(t){clock=Math.max(clock,t);t=clock;for(const [sid,p] of Object.entries(players)){const inp=p._input&&t-p._input.at<300?p._input:{dx:0,dy:0};let dx=inp.dx,dy=inp.dy,len=Math.hypot(dx,dy);const tackling=t<(p._tacklePoseUntil||0),heading=t<(p._headerPoseUntil||0);if(isRoundLocked()||isStunned(sid)){p.vx=p.vy=0;p.tackle=false;}else{if(len){dx/=len;dy/=len;p.dir=Math.atan2(dy,dx);}const speed=1.25*(tackling?4:heading?2.25:inp.charging?1.85:inp.sprint?3.35:2.70),tx=dx*speed,ty=dy*speed,cs=Math.hypot(p.vx||0,p.vy||0),ts=Math.hypot(tx,ty),alignment=cs>.05&&ts>.05?(p.vx*tx+p.vy*ty)/(cs*ts):-1,a=tackling?.58:!len?.30:alignment<-.25?.20:alignment<.45?.25:.31;p.vx=lerp(p.vx||0,tx,a);p.vy=lerp(p.vy||0,ty,a);if(!len&&Math.hypot(p.vx,p.vy)<.08)p.vx=p.vy=0;if(tackling&&!len){p.vx=Math.cos(p.dir)*speed;p.vy=Math.sin(p.dir)*speed;}p.x=clamp(p.x+p.vx,FX+PR,FX+FW-PR);p.y=clamp(p.y+p.vy,FY+PR,FY+FH-PR);for(const q of Object.values(players)){if(q===p)continue;const ox=p.x-q.x,oy=p.y-q.y,od=Math.hypot(ox,oy)||.001,min=PR*1.72;if(od<min){const nx=ox/od,ny=oy/od,push=(min-od)*.55;p.x=clamp(p.x+nx*push,FX+PR,FX+FW-PR);p.y=clamp(p.y+ny*push,FY+PR,FY+FH-PR);const into=p.vx*nx+p.vy*ny;if(into<0){p.vx-=nx*into*.72;p.vy-=ny*into*.72;}}}p.tackle=tackling;}p.netX=p.x;p.netY=p.y;p.netVX=p.vx;p.netVY=p.vy;p.netT=t;}updateBallHost();}
function snapshot(){const ps={};for(const [sid,p] of Object.entries(players))ps[sid]={x:p.x,y:p.y,vx:p.vx,vy:p.vy,dir:p.dir,seat:p.seat,team:p.team,nick:p.nick,stateSeq:ballSeq+1,goalSerial,kickAt:p.kickAt,headerAt:p.headerAt,tackleAt:p.tackleAt,tackle:p.tackle,kickCharge:p.kickCharge,dribble:ball.owner===sid,inputAck:p._inputSeq||0};const kickAcks=Object.fromEntries(Object.entries(players).filter(([,p])=>p._kickAck).map(([sid,p])=>[sid,[p._kickAck,p._kickAccepted===true]]));return {players:ps,ball:{...ball,kickAcks,goalSerial,ballSeq:++ballSeq,sentAt:clock,restartText:fieldRestartText,restartUntil:fieldRestartUntil,restartSerial:fieldRestartSerial}};}
reset();return {reset,input,step,snapshot,get goalSerial(){return goalSerial;},get ball(){return ball;}};
}
