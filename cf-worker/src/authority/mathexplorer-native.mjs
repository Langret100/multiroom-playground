// Generated from the original game implementation; regenerate via scripts/build-mathexplorer-server.py.
export function createNativeExplorer(seed, difficulty, count, clock, timers) {
 let rng=seed>>>0;const Math=Object.create(globalThis.Math);Math.random=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/4294967296;};
 const Date={now:clock};const setTimeout=(fn,ms)=>timers.push({fn,at:clock()+ms});
 const SoundManager=new Proxy({}, {get:()=>()=>{}});
 const window={location:{search:'?embed=1'},__mxRemoteStates:{},__mxCoopBalance:{playerCount:count,enemyMul:1+(count-1)*.45,hpMul:1+(count-1)*.35}};
 const document={getElementById:()=>null};let hardMode=difficulty>=2,gameSpeedMultiplier=1,cachedCameraX=0,cachedCameraY=0,cachedCanvasWidth=1000,cachedCanvasHeight=700;
const CHAR_DESIGNS = [
    {
        name: "전사",
        type: "warrior",
        desc: "높은 체력의 근접 전투",  // 체력 1.5배, 근접 베기 공격
        draw: function(ctx, frame = 0, scale = 1) {
            const p = 2 * scale;
            ctx.fillStyle = '#fdbcb4';
            ctx.fillRect(-3*p, -10*p, 6*p, 5*p);
            ctx.fillStyle = '#fff';
            ctx.fillRect(-2*p, -8*p, 1*p, 2*p);
            ctx.fillRect(1*p, -8*p, 1*p, 2*p);
            ctx.fillStyle = '#000';
            ctx.fillRect(-2*p, -8*p, 1*p, 1*p);
            ctx.fillRect(1*p, -8*p, 1*p, 1*p);
            ctx.fillStyle = '#654321';
            ctx.fillRect(-3*p, -11*p, 6*p, 2*p);
            ctx.fillStyle = '#8b0000';
            ctx.fillRect(-4*p, -5*p, 8*p, 6*p);
            ctx.fillStyle = '#666';
            ctx.fillRect(-5*p, -5*p, 2*p, 3*p);
            ctx.fillRect(3*p, -5*p, 2*p, 3*p);
            ctx.fillStyle = '#fdbcb4';
            const armFrame = frame % 2 === 0 ? 0 : 1;
            ctx.fillRect(-5*p, -2*p + armFrame*p, 1*p, 4*p);
            ctx.fillRect(4*p, -2*p - armFrame*p, 1*p, 4*p);
            ctx.fillStyle = '#333';
            ctx.fillRect(-3*p, 1*p, 2*p, 6*p - frame*p);
            ctx.fillRect(1*p, 1*p, 2*p, 6*p + frame*p);
            ctx.fillStyle = '#c0c0c0';
            ctx.fillRect(5*p, -3*p, 1*p, 6*p);
            ctx.fillStyle = '#ffd700';
            ctx.fillRect(5*p, 3*p, 1*p, 1*p);
        }
    },
    {
        name: "궁수",
        type: "ranger",
        desc: "빠른 원거리 공격",  // 원거리 화살 공격, 관통력
        draw: function(ctx, frame = 0, scale = 1) {
            const p = 2 * scale;
            ctx.fillStyle = '#fdbcb4';
            ctx.fillRect(-3*p, -10*p, 6*p, 5*p);
            ctx.fillStyle = '#000';
            ctx.fillRect(-2*p, -8*p, 1*p, 1*p);
            ctx.fillRect(1*p, -8*p, 1*p, 1*p);
            ctx.fillStyle = '#2d5016';
            ctx.fillRect(-4*p, -11*p, 8*p, 2*p);
            ctx.fillRect(-3*p, -9*p, 6*p, 1*p);
            ctx.fillStyle = '#654321';
            ctx.fillRect(-3*p, -5*p, 6*p, 6*p);
            ctx.fillStyle = '#2d5016';
            ctx.fillRect(-4*p, -4*p, 1*p, 5*p);
            ctx.fillRect(3*p, -4*p, 1*p, 5*p);
            ctx.fillStyle = '#fdbcb4';
            ctx.fillRect(-4*p, -2*p, 1*p, 4*p);
            ctx.fillRect(3*p, -2*p, 1*p, 4*p);
            ctx.fillStyle = '#654321';
            ctx.fillRect(-3*p, 1*p, 2*p, 6*p - frame*p);
            ctx.fillRect(1*p, 1*p, 2*p, 6*p + frame*p);
            ctx.fillStyle = '#8b4513';
            ctx.fillRect(4*p, -6*p, 1*p, 8*p);
        }
    },
    {
        name: "마법사",
        type: "mage",
        desc: "강력한 마법 공격",  // 원거리 마법탄 공격, 빠른 공격속도
        draw: function(ctx, frame = 0, scale = 1) {
            const p = 2 * scale;
            ctx.fillStyle = '#fdbcb4';
            ctx.fillRect(-3*p, -9*p, 6*p, 5*p);
            ctx.fillStyle = '#00f';
            ctx.fillRect(-2*p, -7*p, 1*p, 1*p);
            ctx.fillRect(1*p, -7*p, 1*p, 1*p);
            ctx.fillStyle = '#4b0082';
            ctx.fillRect(-3*p, -10*p, 6*p, 1*p);
            ctx.fillRect(-2*p, -13*p, 4*p, 3*p);
            ctx.fillRect(-1*p, -15*p, 2*p, 2*p);
            ctx.fillStyle = '#ffd700';
            ctx.fillRect(0, -11*p, 1*p, 1*p);
            ctx.fillStyle = '#4b0082';
            ctx.fillRect(-4*p, -4*p, 8*p, 7*p);
            ctx.fillStyle = '#ffd700';
            ctx.fillRect(-4*p, 0, 8*p, 1*p);
            ctx.fillStyle = '#4b0082';
            ctx.fillRect(-5*p, -2*p, 2*p, 5*p);
            ctx.fillRect(3*p, -2*p, 2*p, 5*p);
            ctx.fillStyle = '#8b4513';
            ctx.fillRect(-6*p, -8*p, 1*p, 10*p);
            ctx.fillStyle = '#0ff';
            ctx.fillRect(-7*p, -9*p, 3*p, 2*p);
        }
    },
    {
        name: "발키리",
        type: "valkyrie",
        desc: "강력한 망치 근접 공격",  // 근접 망치 공격, 높은 데미지, 느린 공격속도
        draw: function(ctx, frame = 0, scale = 1) {
            const p = 2 * scale;
            
            // 긴 머리카락 (금발, 뒤에 배치)
            ctx.fillStyle = '#ffd700';
            ctx.fillRect(-3*p, -8*p, 1.5*p, 10*p);  // 왼쪽 머리카락
            ctx.fillRect(1.5*p, -8*p, 1.5*p, 10*p);   // 오른쪽 머리카락
            ctx.fillStyle = '#e6c200';
            ctx.fillRect(-2.5*p, -6*p, 0.8*p, 8*p);  // 머리카락 그림자
            ctx.fillRect(1.7*p, -6*p, 0.8*p, 8*p);
            
            // 얼굴 (작게)
            ctx.fillStyle = '#fdbcb4';
            ctx.fillRect(-2*p, -9*p, 4*p, 4*p);
            
            // 눈 (점으로 단순하게)
            ctx.fillStyle = '#000';
            ctx.fillRect(-1*p, -7.5*p, 0.6*p, 0.6*p);
            ctx.fillRect(0.4*p, -7.5*p, 0.6*p, 0.6*p);
            
            // 입술 (핑크색)
            ctx.fillStyle = '#ff9999';
            ctx.fillRect(-0.6*p, -5.8*p, 1.2*p, 0.4*p);
            
            // 볼 터치 (블러셔)
            ctx.fillStyle = 'rgba(255, 150, 150, 0.5)';
            ctx.fillRect(-1.8*p, -6.5*p, 0.8*p, 0.6*p);
            ctx.fillRect(1*p, -6.5*p, 0.8*p, 0.6*p);
            
            // 티아라 (은색 + 보석)
            ctx.fillStyle = '#e8e8e8';
            ctx.fillRect(-2.5*p, -10*p, 5*p, 1.2*p);
            ctx.fillStyle = '#c0c0c0';
            ctx.beginPath();
            ctx.moveTo(-1.5*p, -10*p);
            ctx.lineTo(-0.8*p, -11.5*p);
            ctx.lineTo(0, -10*p);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(0, -10*p);
            ctx.lineTo(0.8*p, -11.5*p);
            ctx.lineTo(1.5*p, -10*p);
            ctx.closePath();
            ctx.fill();
            // 보석
            ctx.fillStyle = '#ff69b4';
            ctx.shadowBlur = 8;
            ctx.shadowColor = '#ff69b4';
            ctx.fillRect(-0.4*p, -11*p, 0.8*p, 0.8*p);
            ctx.shadowBlur = 0;
            
            // 앞머리
            ctx.fillStyle = '#ffd700';
            ctx.fillRect(-2*p, -9*p, 4*p, 1.2*p);
            ctx.fillRect(-2.5*p, -8.5*p, 0.8*p, 0.8*p);
            ctx.fillRect(1.7*p, -8.5*p, 0.8*p, 0.8*p);
            
            // 갑옷 상의 (은색 + 핑크 장식)
            ctx.fillStyle = '#d4d4d4';
            ctx.fillRect(-2.5*p, -5*p, 5*p, 3*p);
            ctx.fillStyle = '#ff69b4';
            ctx.fillRect(-2.5*p, -5*p, 5*p, 0.4*p);
            
            // 허리 (얇게)
            ctx.fillStyle = '#d4d4d4';
            ctx.fillRect(-1.5*p, -2*p, 3*p, 2*p);
            ctx.fillStyle = '#ff69b4';
            ctx.fillRect(-1.5*p, -1*p, 3*p, 0.5*p);  // 벨트
            
            // 어깨 보호대 (둥근 형태)
            ctx.fillStyle = '#c0c0c0';
            ctx.beginPath();
            ctx.arc(-3*p, -4*p, 1.2*p, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(3*p, -4*p, 1.2*p, 0, Math.PI * 2);
            ctx.fill();
            
            // 팔 (가느다란)
            ctx.fillStyle = '#fdbcb4';
            ctx.fillRect(-4*p, -3*p, 1*p, 3*p);
            ctx.fillRect(3*p, -3*p, 1*p, 3*p);
            
            // 장갑
            ctx.fillStyle = '#c0c0c0';
            ctx.fillRect(-4*p, 0, 1*p, 1.5*p);
            ctx.fillRect(3*p, 0, 1*p, 1.5*p);
            
            // 짧은 치마 (미니스커트)
            ctx.fillStyle = '#ff69b4';
            ctx.beginPath();
            ctx.moveTo(-1.5*p, 0);
            ctx.lineTo(-3*p, 3*p);
            ctx.lineTo(3*p, 3*p);
            ctx.lineTo(1.5*p, 0);
            ctx.closePath();
            ctx.fill();
            // 치마 장식
            ctx.fillStyle = '#d4d4d4';
            ctx.fillRect(-2.5*p, 2.5*p, 5*p, 0.5*p);
            
            // 다리 (가느다란)
            ctx.fillStyle = '#fdbcb4';
            ctx.fillRect(-1.8*p, 3*p, 1.2*p, 3*p - frame*p*0.5);
            ctx.fillRect(0.6*p, 3*p, 1.2*p, 3*p + frame*p*0.5);
            
            // 부츠 (은색, 우아한)
            ctx.fillStyle = '#c0c0c0';
            ctx.fillRect(-2*p, 5.5*p - frame*p*0.5, 1.6*p, 2*p);
            ctx.fillRect(0.4*p, 5.5*p + frame*p*0.5, 1.6*p, 2*p);
            ctx.fillStyle = '#ff69b4';  // 부츠 리본
            ctx.fillRect(-1.6*p, 5.8*p - frame*p*0.5, 0.8*p, 0.4*p);
            ctx.fillRect(0.8*p, 5.8*p + frame*p*0.5, 0.8*p, 0.4*p);
            
            // 전쟁 망치 (더 화려하게)
            ctx.fillStyle = '#8b4513';
            ctx.fillRect(4*p, -6*p, 1*p, 9*p);
            // 망치 머리 (금색 + 은색)
            ctx.fillStyle = '#ffd700';
            ctx.fillRect(3*p, -8*p, 3*p, 2.5*p);
            ctx.fillStyle = '#c0c0c0';
            ctx.fillRect(3.3*p, -7.5*p, 2.4*p, 1.5*p);
            // 망치 장식
            ctx.fillStyle = '#ff69b4';
            ctx.fillRect(4.2*p, -7.8*p, 0.6*p, 0.6*p);
        }
    }
];

const MAP_WIDTH = 3000;
const MAP_HEIGHT = 3000;
const MAX_ENEMIES = 20;
// A chest pauses the whole cooperative round, so it must be a rare event rather
// than a 10%-per-kill interruption. At most one can exist and successful drops
// are separated by at least 45 seconds.
const CHEST_DROP_CHANCE = 0.025;
const CHEST_DROP_COOLDOWN_MS = 45000;

const G = {
    player: null,
    enemies: [],
    projectiles: [],
    particles: [],
    obstacles: [],
    items: [],
    effects: [],
    slashes: [],
    pets: [],  // 펫 배열 추가
    petProjectiles: [],  // 펫 투사체 배열 추가
    camera: {x: 0, y: 0},
    mouse: {x: 0, y: 0, pressed: false},
    touch: {x: 0, y: 0, active: false},
    running: false,
    paused: false,
    stage: 1,
    score: 0,
    lastSpawn: 0,
    startTime: 0,
    screenShake: 0,
    currentChest: null,
    currentProblem: null,
    boss: null,
    lastBossScore: 0,
    bossCount: 0,  // 보스 출현 횟수 카운터
    rangedEffectQueue: [],  // 원거리 효과 큐
    lastRangedEffectTime: 0,  // 마지막 원거리 효과 발동 시간
    
    // ===== 레벨업 시 선택 가능한 업그레이드 =====
    UPGRADES: [
        {name: "체력 증가", id: "hp_up", icon: "❤️", apply: p => { 
            p.maxHp += 50;         // 최대 체력 +50
            p.hp = Math.min(p.hp + 50, p.maxHp);  // 현재 체력도 +50
        }},
        {name: "공격력 증가", id: "damage_up", icon: "⚔️", apply: p => { 
            p.damage += 10;        // 공격력 +10
        }},
        {name: "공격속도 증가", id: "atk_speed_up", icon: "⏱️", apply: p => { 
            p.atkSpeed = Math.max(100, p.atkSpeed - 50);  // 공격 속도 +50ms (최소 100ms)
        }},
        {name: "이동속도 증가", id: "speed_up", icon: "👟", apply: p => { 
            p.speed += 0.5;        // 이동속도 +0.5
        }},
        {name: "관통", id: "pierce_up", icon: "🎯", apply: p => { 
            p.pierce++;            // 투사체 관통 +1
        }},
        {name: "체력 회복", id: "regen_up", icon: "💊", apply: p => { 
            if (!p.regen) p.regen = 0;
            p.regen += 0.5;        // 초당 체력 회복 +0.5
        }},
        {name: "보호막", id: "shield_up", icon: "🛡️", apply: p => { 
            p.shield = true;       // 보호막 활성화
            // [FIX] 누적: 기존 shieldHp가 있으면 +50, 없으면 100으로 초기화
            p.shieldHp = p.shieldHp > 0 ? p.shieldHp + 50 : 100;
        }}
    ],
    
    // ===== 아이템 정의 (보물상자에서 획득 가능) =====
    // 모든 아이템은 레벨업 가능하며, 적 타격시 발동됩니다.
    // 레벨당 1개씩 추가 발동! (레벨 1: 1개, 레벨 2: 2개, 레벨 3: 3개...)
    ITEMS: [
        {name: "독", icon: "☠️", id: "poison",
         apply: function(p) { 
             if (!p.itemLevels.poison) p.itemLevels.poison = 0;
             p.itemLevels.poison++;
             p.poison = true;
             p.poisonDmg = 3 + 2 * p.itemLevels.poison;  // 데미지: 3 + 레벨당 2 (0.5초마다)
         }},
        {name: "얼음", icon: "❄️", id: "freeze",
         apply: function(p) { 
             if (!p.itemLevels.freeze) p.itemLevels.freeze = 0;
             p.itemLevels.freeze++;
             p.freeze = true;  // 적 이동속도 감소 효과, 발동: 40%
         }},
        {name: "레이저", icon: "💥", id: "explode",
         apply: function(p) { 
             if (!p.itemLevels.explode) p.itemLevels.explode = 0;
             p.itemLevels.explode++;
             p.explode = true;  // 적 처치시 레이저 발사
         }},
        {name: "벼락", icon: "⚡", id: "lightning",
         apply: function(p) { 
             if (!p.itemLevels.lightning) p.itemLevels.lightning = 0;
             p.itemLevels.lightning++;
             // 적 타격시 30% 확률로 벼락 발동
             // 레벨당 1개씩 추가! (레벨 3 = 번개 3개 동시 발동)
             // 실제 발동 판정(적 타격 시 30%)과 동기화 데이터가 같은 값을 쓰도록 유지
             p.lightning = 0.30;
         }},
        {name: "회전 검", icon: "🌀", id: "spin",
         apply: function(p) { 
             if (!p.itemLevels.spin) p.itemLevels.spin = 0;
             p.itemLevels.spin++;
             p.spinBlade = true;  // 주변을 돌며 지속 데미지 (0.2초마다)
             p.spinDmgMultiplier = 0.15 + 0.1 * p.itemLevels.spin;  // 데미지 배율
         }},
        {name: "치명타", icon: "💢", id: "crit",
         apply: function(p) { 
             if (!p.itemLevels.crit) p.itemLevels.crit = 0;
             p.itemLevels.crit++;
             p.crit = 0.08 * p.itemLevels.crit;  // 레벨당 8% 치명타 확률 (2배 데미지)
         }},
        {name: "다중 발사", icon: "🎯", id: "multi",
         apply: function(p) { 
             if (!p.itemLevels.multi) p.itemLevels.multi = 0;
             p.itemLevels.multi++;
             p.multishot = p.itemLevels.multi;  // 추가 투사체 발사 (원거리 캐릭터)
         }},
        {name: "운석", icon: "☄️", id: "meteor",
         apply: function(p) { 
             if (!p.itemLevels.meteor) p.itemLevels.meteor = 0;
             p.itemLevels.meteor++;
             // 적 타격시 확률적으로 운석 낙하
             // 레벨 1: 5%, 레벨 2: 10%, 레벨 3: 15%...
             // 레벨당 1개씩 추가! (레벨 3 = 운석 3개 낙하)
             p.meteorChance = 0.05 * p.itemLevels.meteor;
             p.meteorDmg = 0.75 * p.itemLevels.meteor;
         }},
        {name: "천사", icon: "👼", id: "angel",
         apply: function(p) { 
             if (!p.itemLevels.angel) p.itemLevels.angel = 0;
             p.itemLevels.angel++;
             // 천사 펫이 없으면 생성, 있으면 레벨업
             let angelPet = G.pets.find(pet => pet.type === 'angel');
             if (!angelPet) {
                 G.pets.push(new Pet(p.x, p.y, 'angel', p.itemLevels.angel));
             } else {
                 angelPet.level = p.itemLevels.angel;
                 angelPet.updateStats();
             }
         }},
        {name: "악마", icon: "😈", id: "demon",
         apply: function(p) { 
             if (!p.itemLevels.demon) p.itemLevels.demon = 0;
             p.itemLevels.demon++;
             // 악마 펫이 없으면 생성, 있으면 레벨업
             let demonPet = G.pets.find(pet => pet.type === 'demon');
             if (!demonPet) {
                 G.pets.push(new Pet(p.x, p.y, 'demon', p.itemLevels.demon));
             } else {
                 demonPet.level = p.itemLevels.demon;
                 demonPet.updateStats();
             }
         }}
    ],
    
    init() {
        this.setupControls();
    },
    
    showCharSelect() {
        document.getElementById('mainScreen').classList.add('hidden');
        document.getElementById('charScreen').classList.remove('hidden');
        
        const grid = document.getElementById('charSelectGrid');
        grid.innerHTML = '';
        
        CHAR_DESIGNS.forEach(char => {
            const div = document.createElement('div');
            div.className = 'character';
            
            const charCanvas = document.createElement('canvas');
            charCanvas.width = 100;
            charCanvas.height = 100;
            const charCtx = charCanvas.getContext('2d');
            charCtx.imageSmoothingEnabled = false;
            charCtx.save();
            charCtx.translate(50, 50);
            char.draw(charCtx, 0, 2);
            charCtx.restore();
            
            const nameDiv = document.createElement('div');
            nameDiv.innerHTML = `<b>${char.name}</b>`;
            
            const descDiv = document.createElement('div');
            descDiv.style.fontSize = '12px';
            descDiv.style.color = '#aaa';
            descDiv.textContent = char.desc;
            
            div.appendChild(charCanvas);
            div.appendChild(nameDiv);
            div.appendChild(descDiv);
            div.onclick = () => this.selectChar(char.type);
            grid.appendChild(div);
        });
    },
    
    setupControls() {
        canvas.addEventListener('mousedown', e => {
            e.preventDefault();
            this.mouse.pressed = true;
            // viewScale 적용하여 실제 게임 좌표로 변환
            this.mouse.x = e.clientX * viewScale;
            this.mouse.y = e.clientY * viewScale;
        });
        
        canvas.addEventListener('mousemove', e => {
            if (this.mouse.pressed) {
                this.mouse.x = e.clientX * viewScale;
                this.mouse.y = e.clientY * viewScale;
            }
        });
        
        canvas.addEventListener('mouseup', () => {
            this.mouse.pressed = false;
        });
        
        canvas.addEventListener('touchstart', e => {
            e.preventDefault();
            const touch = e.touches[0];
            this.touch.active = true;
            // viewScale 적용하여 실제 게임 좌표로 변환
            this.touch.x = touch.clientX * viewScale;
            this.touch.y = touch.clientY * viewScale;
        }, { passive: false });
        
        canvas.addEventListener('touchmove', e => {
            e.preventDefault();
            if (e.touches.length > 0) {
                this.touch.x = e.touches[0].clientX * viewScale;
                this.touch.y = e.touches[0].clientY * viewScale;
            }
        }, { passive: false });
        
        canvas.addEventListener('touchend', e => {
            e.preventDefault();
            this.touch.active = false;
        }, { passive: false });
        
        document.getElementById('mathAnswer').addEventListener('keypress', e => {
            if (e.key === 'Enter') {
                this.checkMathAnswer();
            }
        });
    },
    
    // 캐릭터 선택 및 게임 시작
    // embed 모드에서는 브릿지가 이 메서드를 래핑하여 중복 방지 및 멀티 동기화
    selectChar(type) {
        document.getElementById('charScreen').classList.add('hidden');
        const design = CHAR_DESIGNS.find(d => d.type === type);
        this.player = new Player(MAP_WIDTH/2, MAP_HEIGHT/2, design);
        this.start();
    },
    
    start() {
        document.getElementById('ui').classList.remove('hidden');
        document.getElementById('minimap').classList.remove('hidden');
        document.getElementById('fullscreenBtn').classList.remove('hidden');
        document.getElementById('soundBtn').classList.remove('hidden');
        
        // 하드모드 인디케이터 표시
        if (hardMode) {
            document.getElementById('hardModeIndicator').classList.remove('hidden');
        } else {
            document.getElementById('hardModeIndicator').classList.add('hidden');
        }
        
        // 게임 초기화
        this.score = 0;
        this.stage = 1;
        this.lastBossScore = 0;
        this.bossCount = 0;  // 보스 카운터 초기화
        this.nextBossScore = 700;  // 첫 보스 출현 점수
        this.boss = null;
        this.pets = [];  // 펫 초기화
        this.petProjectiles = [];  // 펫 투사체 초기화
        this.rangedEffectQueue = [];  // 원거리 효과 큐 초기화
        this.enemyProjectiles = [];  // 적 투사체 초기화
        this.lastChestSpawnTime = 0; // 멀티 동기화용 보물상자 쿨타임
        
        // 델타 타임 초기화
        lastFrameTime = 0;
        
        // 배경음악 시작
        SoundManager.startMusic();
        
        this.generateMap();
        this.running = true;
        this.startTime = Date.now();
        this.loop();
    },
    
    generateMap() {
        this.obstacles = [];
        const playerStartX = MAP_WIDTH / 2;
        const playerStartY = MAP_HEIGHT / 2;
        const safeRadius = 150; // 플레이어 시작 위치 주변 안전 구역
        
        for (let i = 0; i < 40; i++) {
            let x, y, attempts = 0;
            
            // 플레이어 시작 위치와 겹치지 않는 위치 찾기
            do {
                x = Math.random() * MAP_WIDTH;
                y = Math.random() * MAP_HEIGHT;
                attempts++;
            } while (Math.hypot(x - playerStartX, y - playerStartY) < safeRadius && attempts < 20);
            
            // 안전한 위치를 찾았거나 시도 횟수 초과시 생성
            if (attempts < 20 || Math.hypot(x - playerStartX, y - playerStartY) >= safeRadius) {
                this.obstacles.push({
                    x: x,
                    y: y,
                    size: 30 + Math.random() * 50,
                    type: Math.random() < 0.5 ? 'rock' : 'tree'
                });
            }
        }
    },
    
    updateCamera() {
        let shakeX = 0, shakeY = 0;
        if (this.screenShake > 0) {
            shakeX = (Math.random() - 0.5) * this.screenShake;
            shakeY = (Math.random() - 0.5) * this.screenShake;
            this.screenShake *= 0.9;
            if (this.screenShake < 0.5) this.screenShake = 0;
        }
        
        this.camera.x = this.player.x - cachedCanvasWidth/2 + shakeX;
        this.camera.y = this.player.y - cachedCanvasHeight/2 + shakeY;
        this.camera.x = Math.max(0, Math.min(MAP_WIDTH - cachedCanvasWidth, this.camera.x));
        this.camera.y = Math.max(0, Math.min(MAP_HEIGHT - cachedCanvasHeight, this.camera.y));
        
        // 캐시 업데이트
        cachedCameraX = this.camera.x;
        cachedCameraY = this.camera.y;
    },
    
    isInView(x, y, margin = 0) {
        return x > cachedCameraX - margin && 
               x < cachedCameraX + cachedCanvasWidth + margin && 
               y > cachedCameraY - margin && 
               y < cachedCameraY + cachedCanvasHeight + margin;
    },
    
    spawnEnemies() {
        if (this.enemies.length >= MAX_ENEMIES || this.boss) return;
        
        // 거대 몬스터(타입 5) 수 확인
        const giantCount = this.enemies.filter(e => e.type === 5).length;
        const MAX_GIANTS = 6;
        
        const mxBal = (window.__mxCoopBalance || null);
        const spawnPerTick = Math.max(1, Math.min(4, Math.round(2 * (mxBal?.enemyMul || 1))));
        const count = Math.min(spawnPerTick, MAX_ENEMIES - this.enemies.length);
        
        for (let i = 0; i < count; i++) {
            let x, y;
            const edge = Math.floor(Math.random() * 4);
            
            switch(edge) {
                case 0: x = cachedCameraX - 100; y = cachedCameraY + Math.random() * cachedCanvasHeight; break;
                case 1: x = cachedCameraX + cachedCanvasWidth + 100; y = cachedCameraY + Math.random() * cachedCanvasHeight; break;
                case 2: x = cachedCameraX + Math.random() * cachedCanvasWidth; y = cachedCameraY - 100; break;
                case 3: x = cachedCameraX + Math.random() * cachedCanvasWidth; y = cachedCameraY + cachedCanvasHeight + 100; break;
            }
            
            x = Math.max(50, Math.min(MAP_WIDTH - 50, x));
            y = Math.max(50, Math.min(MAP_HEIGHT - 50, y));
            
            // 라운드 4+ 에서 거대 몬스터 스폰 (8% 확률, 최대 6마리)
            let forceType = null;
            if (this.stage >= 4 && giantCount < MAX_GIANTS && Math.random() < 0.08) {
                forceType = 5;
            }
            
            this.enemies.push(new Enemy(x, y, this.stage, forceType));
        }
    },
    
    spawnBoss() {
        // ===== 보스 소환 =====
        if (this.boss) return;
        
        // 보스 스폰 전 게임 잠깐 일시정지 (렉 방지 및 안전한 스폰)
        this.paused = true;
        
        // 진행 중인 투사체 제거
        this.projectiles = [];
        
        // 진행 중인 베기/망치 이펙트 제거
        this.slashes = [];
        
        // 기존 몬스터 모두 즉시 제거 (아이템/경험치 없이 그냥 사라짐)
        this.enemies = [];
        
        // 멀티 협동에서는 보스를 맵 중앙에 고정 소환 (브리지 요청사항)
        const coopCenterBoss = !!(window.__mxCoopBalance && (window.location.search||'').includes('embed=1'));
        const spawnDistance = 350;
        const spawnAngle = Math.random() * Math.PI * 2;
        let x, y;
        if (coopCenterBoss) {
            x = MAP_WIDTH / 2;
            y = MAP_HEIGHT / 2;
        } else {
            x = this.player.x + Math.cos(spawnAngle) * spawnDistance;
            y = this.player.y + Math.sin(spawnAngle) * spawnDistance;
            x = Math.max(100, Math.min(MAP_WIDTH - 100, x));
            y = Math.max(100, Math.min(MAP_HEIGHT - 100, y));
        }
        
        // 보스 레벨은 출현 횟수로 결정
        this.boss = new Boss(x, y, this.bossCount);
        this.enemies.push(this.boss);
        this.bossCount++;  // 보스 카운터 증가
        
        // 10라운드: 보스 2마리
        if (this.stage >= 10) {
            const spawnAngle2 = spawnAngle + Math.PI; // 반대편에서 등장
            let x2 = this.player.x + Math.cos(spawnAngle2) * spawnDistance;
            let y2 = this.player.y + Math.sin(spawnAngle2) * spawnDistance;
            x2 = Math.max(100, Math.min(MAP_WIDTH - 100, x2));
            y2 = Math.max(100, Math.min(MAP_HEIGHT - 100, y2));
            
            const secondBoss = new Boss(x2, y2, this.bossCount);
            this.enemies.push(secondBoss);
            this.textParticle(x2, y2 - 150, '⚠️ 보스 2마리! ⚠️', '#f00', 3);
        }
        
        // 7라운드부터: 거인 몬스터 함께 등장 (라운드마다 +2마리, 최대 10마리)
        if (this.stage >= 7) {
            const pc = Math.max(1, Math.min(4, Number(window.__mxCoopBalance?.playerCount || 1)));
            const giantCount = Math.min(10 + (pc-1)*2, Math.round((this.stage - 6) * 2 * (1 + (pc-1)*0.2)));  // 7라운드: 2, 8라운드: 4, 9라운드: 6...
            for (let i = 0; i < giantCount; i++) {
                const giantAngle = (Math.PI * 2 * i / giantCount) + Math.random() * 0.5;
                const giantDist = 250 + Math.random() * 150;
                let gx = this.player.x + Math.cos(giantAngle) * giantDist;
                let gy = this.player.y + Math.sin(giantAngle) * giantDist;
                gx = Math.max(50, Math.min(MAP_WIDTH - 50, gx));
                gy = Math.max(50, Math.min(MAP_HEIGHT - 50, gy));
                
                const giant = new Enemy(gx, gy, 5); // type 5 = 거인
                this.enemies.push(giant);
            }
            this.textParticle(this.player.x, this.player.y - 100, `거인 ${giantCount}마리!`, '#f80', 2);
        }
        
        this.textParticle(x, y - 150, '⚠️ 보스 등장! ⚠️', '#ff0', 3);
        SoundManager.bossAppear();
        
        // 보스 전투 음악 시작
        setTimeout(() => {
            SoundManager.startBossMusic();
        }, 900);
        
        // 1초 후 게임 재개 (보스 등장 연출 시간, 렉 방지)
        setTimeout(() => {
            this.paused = false;
        }, 1000);
    },
    
    checkBossSpawn() {
        // ===== 보스 스폰 조건 체크 =====
        // nextBossScore 기반으로 체크 (보스 처치 보상 점수와 분리)
        
        if (this.boss) return; // 이미 보스가 있으면 스폰 안 함
        
        // nextBossScore가 없으면 초기화
        if (this.nextBossScore === undefined) {
            this.nextBossScore = 700; // 첫 보스는 700점
        }
        
        if (this.score >= this.nextBossScore) {
            this.spawnBoss();
            
            // 다음 보스 출현 점수 설정 (라운드에 따라 간격 증가)
            // 1~2라운드: 3000점 간격
            // 3라운드: 4000점 간격
            // 4라운드: 6000점 간격
            // 5라운드: 8000점 간격
            // 6라운드+: 10000점 간격
            let bossInterval = 3000;
            if (this.stage >= 6) {
                bossInterval = 10000;
            } else if (this.stage >= 5) {
                bossInterval = 8000;
            } else if (this.stage >= 4) {
                bossInterval = 6000;
            } else if (this.stage >= 3) {
                bossInterval = 4000;
            }
            this.nextBossScore = this.score + bossInterval;
        }
    },
    
    showLevelUp() {
        // ===== 레벨업 화면 표시 =====
        // [중복방지는 브릿지가 담당 - 여기서 return하면 브릿지 래핑 코드 실행 안 됨]
        this.paused = true;
        SoundManager.levelUp();
        document.getElementById('levelUpScreen').classList.remove('hidden');
        
        const container = document.getElementById('upgrades');
        container.innerHTML = '';
        
        // 스킬 레벨 추적 초기화
        if (!this.player.skillLevels) this.player.skillLevels = {};
        
        // 업그레이드 목록을 무작위로 섞어서 3개 선택
        const shuffled = [...this.UPGRADES].sort(() => Math.random() - 0.5);
        shuffled.slice(0, 3).forEach(up => {
            const card = document.createElement('div');
            card.className = 'upgradeCard';
            card.dataset.upgradeId = up.id || up.name;
            const currentLevel = this.player.skillLevels[up.id || up.name] || 0;
            
            // 업그레이드 카드 HTML 생성 (레벨 표시 포함)
            card.innerHTML = `
                <div style="font-size:40px">${up.icon}</div>
                <div>${up.name} Lv.${currentLevel + 1}</div>
            `;
            
            // 클릭 시 업그레이드 적용
            card.onclick = () => {
                if (card.dataset.applied || (window.__mxCanPick && !window.__mxCanPick("level"))) return;
                card.dataset.applied = "1";
                const upKey = up.id || up.name;
                this.player.skillLevels[upKey] = currentLevel + 1;
                up.apply(this.player);
                document.getElementById('levelUpScreen').classList.add('hidden');
                this.paused = false;
                // bridge에 선택 완료 알림 (embed 모드에서 multiplayer 동기화용)
                try{ if(window.__mxOnLevelPick) window.__mxOnLevelPick(up.id || up.name); }catch(_){}
            };
            container.appendChild(card);
        });
    },
    
    generateMathProblem() {
        const level = Math.min(5, Math.floor(this.player.level / 2) + 1);
        let a, b, c, op, op2, question, answer;
        
        // 문제 유형 랜덤 선택
        const problemType = Math.random();
        
        switch(level) {
            case 1:
                if (problemType < 0.7) {
                    // 기본 2개 숫자 연산
                    a = Math.floor(Math.random() * 10) + 1;
                    b = Math.floor(Math.random() * 10) + 1;
                    op = Math.random() < 0.5 ? '+' : '-';
                    if (op === '-' && b > a) [a, b] = [b, a];
                    question = `${a} ${op} ${b}`;
                    answer = op === '+' ? a + b : a - b;
                } else {
                    // 3개 숫자 덧셈 (십의 자리 이내)
                    a = Math.floor(Math.random() * 10) + 1;
                    b = Math.floor(Math.random() * 10) + 1;
                    c = Math.floor(Math.random() * 10) + 1;
                    question = `${a} + ${b} + ${c}`;
                    answer = a + b + c;
                }
                break;
            case 2:
                if (problemType < 0.5) {
                    // 기본 2개 숫자 연산
                    a = Math.floor(Math.random() * 20) + 1;
                    b = Math.floor(Math.random() * 20) + 1;
                    op = ['+', '-', '*'][Math.floor(Math.random() * 3)];
                    if (op === '*') {
                        a = Math.floor(Math.random() * 12) + 1;
                        b = Math.floor(Math.random() * 12) + 1;
                    }
                    if (op === '-' && b > a) [a, b] = [b, a];
                    question = `${a} ${op} ${b}`;
                    answer = op === '+' ? a + b : op === '-' ? a - b : a * b;
                } else if (problemType < 0.8) {
                    // 3개 숫자 덧셈/뺄셈 혼합 (십의 자리 이내)
                    a = Math.floor(Math.random() * 15) + 5;
                    b = Math.floor(Math.random() * 10) + 1;
                    c = Math.floor(Math.random() * 10) + 1;
                    op = Math.random() < 0.5 ? '+' : '-';
                    op2 = Math.random() < 0.5 ? '+' : '-';
                    
                    // 음수 결과 방지
                    let temp = a;
                    if (op === '-') temp -= b; else temp += b;
                    if (op2 === '-' && c > temp) op2 = '+';
                    
                    question = `${a} ${op} ${b} ${op2} ${c}`;
                    temp = a;
                    if (op === '-') temp -= b; else temp += b;
                    if (op2 === '-') temp -= c; else temp += c;
                    answer = temp;
                } else {
                    // 3개 숫자 순수 덧셈
                    a = Math.floor(Math.random() * 15) + 1;
                    b = Math.floor(Math.random() * 15) + 1;
                    c = Math.floor(Math.random() * 15) + 1;
                    question = `${a} + ${b} + ${c}`;
                    answer = a + b + c;
                }
                break;
            default:
                if (problemType < 0.4) {
                    // 기본 2개 숫자 연산 (고급)
                    a = Math.floor(Math.random() * 30) + 1;
                    b = Math.floor(Math.random() * 30) + 1;
                    op = ['+', '-', '*', '/'][Math.floor(Math.random() * 4)];
                    if (op === '/') {
                        answer = Math.floor(Math.random() * 30) + 1;
                        a = b * answer;
                    }
                    if (op === '*') {
                        a = Math.floor(Math.random() * 30) + 1;
                        b = Math.floor(Math.random() * 30) + 1;
                    }
                    if (op === '-' && b > a) [a, b] = [b, a];
                    question = `${a} ${op} ${b}`;
                    if (op !== '/') answer = op === '+' ? a + b : op === '-' ? a - b : a * b;
                } else if (problemType < 0.7) {
                    // 3개 숫자 덧셈/뺄셈 (십의 자리)
                    a = Math.floor(Math.random() * 30) + 10;
                    b = Math.floor(Math.random() * 20) + 1;
                    c = Math.floor(Math.random() * 20) + 1;
                    op = Math.random() < 0.5 ? '+' : '-';
                    op2 = Math.random() < 0.5 ? '+' : '-';
                    
                    // 음수 결과 방지
                    let temp = a;
                    if (op === '-') temp -= b; else temp += b;
                    if (op2 === '-' && c > temp) op2 = '+';
                    
                    question = `${a} ${op} ${b} ${op2} ${c}`;
                    temp = a;
                    if (op === '-') temp -= b; else temp += b;
                    if (op2 === '-') temp -= c; else temp += c;
                    answer = temp;
                } else {
                    // 3개 숫자 순수 덧셈 (더 큰 수)
                    a = Math.floor(Math.random() * 30) + 10;
                    b = Math.floor(Math.random() * 30) + 10;
                    c = Math.floor(Math.random() * 20) + 1;
                    question = `${a} + ${b} + ${c}`;
                    answer = a + b + c;
                }
        }
        
        // 연산자 기호를 보기 좋게 변경
        question = question.replace(/\*/g, '×').replace(/\//g, '÷');
        
        return { question, answer };
    },
    
    showMathScreen(chestX, chestY) {
        // ===== 수학 문제 화면 표시 =====
        // 중복 호출 방지: 이미 열려있으면 무시
        if (this._mathScreenOpen) return;
        this._mathScreenOpen = true;
        this.paused = true;  // 게임 일시정지
        this.currentChest = { x: chestX, y: chestY };
        SoundManager.chest();
        document.getElementById('mathScreen').classList.remove('hidden');
        
        const problem = this.generateMathProblem();
        this.currentProblem = problem;
        document.getElementById('mathProblem').textContent = problem.question + ' = ?';
        document.getElementById('mathAnswer').value = '';
        setTimeout(() => {
            const el = document.getElementById('mathAnswer');
            if (el) el.focus();
        }, 100);
        // 제한시간 타이머 (20초) - setInterval 대신 setTimeout 체인으로 안전하게 처리
        this._mathTimerLeft = 20;
        const timerEl = document.getElementById('mathTimer');
        if (timerEl) timerEl.textContent = '⏱ 제한시간 20초';
        if (this._mathTimerInterval) { clearInterval(this._mathTimerInterval); this._mathTimerInterval = null; }
        this._mathTimerInterval = setInterval(() => {
            if (!this._mathScreenOpen) { clearInterval(this._mathTimerInterval); this._mathTimerInterval = null; return; }
            this._mathTimerLeft--;
            if (timerEl) timerEl.textContent = `⏱ 제한시간 ${this._mathTimerLeft}초`;
            if (this._mathTimerLeft <= 0) {
                clearInterval(this._mathTimerInterval);
                this._mathTimerInterval = null;
                this.closeMath(); // 시간 초과: 자동 취소
            }
        }, 1000);
    },
    
    // 수학 답 확인: 정답이면 showItemScreen, 오답이면 재도전
    // 취소(closeMath)는 문제 안 풀고 보상 없이 완료
    checkMathAnswer() {
        // ===== 수학 문제 정답 확인 =====
        const raw = document.getElementById('mathAnswer').value.trim();
        const userAnswer = /^-?\d+$/.test(raw) ? Number(raw) : NaN;
        if (!this._mathScreenOpen || !this.currentProblem) return;
        
        if (userAnswer === this.currentProblem.answer) {
            // 정답! 아이템 선택 화면으로 이동
            this._mathScreenOpen = false;
            if (this._mathTimerInterval) { clearInterval(this._mathTimerInterval); this._mathTimerInterval = null; }
            SoundManager.correct();
            document.getElementById('mathScreen').classList.add('hidden');
            this.showItemScreen();  // 여기서 paused = true가 다시 설정됨
            this.textParticle(this.currentChest?.x ?? this.player.x, this.currentChest?.y ?? this.player.y, '✓', '#0f0', 1);
        } else {
            // 오답! 다시 시도
            SoundManager.wrong();
            this.textParticle(this.player.x, this.player.y, '✗', '#f00', 1);
            document.getElementById('mathAnswer').value = '';
            document.getElementById('mathAnswer').style.borderColor = '#f00';
            setTimeout(() => {
                document.getElementById('mathAnswer').style.borderColor = '#0ff';
            }, 500);
        }
    },
    
    closeMath() {
        // ===== 수학 문제 화면 닫기 =====
        if (this._mathTimerInterval) { clearInterval(this._mathTimerInterval); this._mathTimerInterval = null; }
        this._mathScreenOpen = false; // 중복 방지 플래그 해제
        document.getElementById('mathScreen').classList.add('hidden');
        this.paused = false;  // 게임 재개
        this.currentChest = null;
    },
    
    // 보물상자 아이템 선택 화면 (수학 정답 후 호출)
    // 선택 결과는 player에 직접 적용되고 게임 종료까지 누적됨
    showItemScreen() {
        // ===== 아이템 선택 화면 표시 =====
        // [중복방지는 브릿지가 담당 - 여기서 return하면 브릿지 래핑 코드 실행 안 됨]
        this.paused = true;  // 게임 일시정지
        document.getElementById('itemScreen').classList.remove('hidden');
        
        const container = document.getElementById('items');
        container.innerHTML = '';  // 최초 1회만 실행됨
        
        const shuffled = [...this.ITEMS].sort(() => Math.random() - 0.5);
        shuffled.slice(0, 3).forEach(item => {
            const card = document.createElement('div');
            card.className = 'upgradeCard';
            card.dataset.itemId = item.id;
            const level = this.player.itemLevels[item.id] || 0;
            card.innerHTML = `
                <div style="font-size:40px">${item.icon}</div>
                <div>${item.name}</div>
                <div style="font-size:12px;color:#aaa">Lv.${level} → Lv.${level + 1}</div>
            `;
            card.onclick = () => {
                if (card.dataset.applied || (window.__mxCanPick && !window.__mxCanPick("item"))) return;
                card.dataset.applied = "1";
                item.apply(this.player);
                // 아이템 효과 이펙트 (currentChest 없을 때도 플레이어 위치에 표시)
                const fx_x = (this.currentChest && this.currentChest.x) || this.player.x;
                const fx_y = (this.currentChest && this.currentChest.y) || this.player.y;
                this.textParticle(fx_x, fx_y, '✨', '#ffd700', 1);
                // 아이템 획득 이펙트
                if (Array.isArray(this.effects)) {
                    this.effects.push({ type: 'itemGet', x: this.player.x, y: this.player.y, life: 30, maxLife: 30 });
                }
                G.textParticle(this.player.x, this.player.y - 60, '✨ 아이템 획득!', '#ffd700', 1.0);
                SoundManager.item && SoundManager.item();
                
                document.getElementById('itemScreen').classList.add('hidden');
                this.paused = false;  // 게임 재개
                this.currentChest = null;
                // bridge에 선택 완료 알림 (embed 모드에서 multiplayer 동기화용)
                try{ if(window.__mxOnItemPick) window.__mxOnItemPick(item.id); }catch(_){}
            };
            container.appendChild(card);
        });
    },
    
    // ===== 원거리 효과 큐 처리 (최대 5개 동시 발동) =====
    processRangedEffectQueue() {
        const now = Date.now();
        // 100ms 간격으로 효과 발동
        if (now - this.lastRangedEffectTime < 100) return;
        
        // 큐에서 최대 5개 꺼내서 발동
        const effectsToProcess = this.rangedEffectQueue.splice(0, 5);
        if (effectsToProcess.length > 0) {
            this.lastRangedEffectTime = now;
            effectsToProcess.forEach(effect => {
                effect.callback();
            });
        }
    },
    
    // ===== 원거리 효과 큐에 추가 =====
    queueRangedEffect(callback) {
        this.rangedEffectQueue.push({ callback });
    },
    
    // ===== 번개 아이템 효과 생성 =====
    // 적 타격시 확률적으로 발동, 레벨에 따라 데미지와 범위 증가
    createLightning(x, y, level = 1, owner = this.player) {
        // 게임이 일시정지 중이면 효과를 생성하지 않음
        if (this.paused) {
            return;
        }
        
        const range = 60 + level * 20;
        const damageMultiplier = 0.15 + level * 0.15;  // 데미지: 0.15 + 레벨당 0.15
        
        this.effects.push({
            type: 'lightning',
            x: x,
            y: y,
            life: 15,
            segments: this.generateLightningPath(x, y - 300 - level * 50, x, y)
        });
        
        // 번개가 치는 시점에 주변 적에게 데미지
        setTimeout(() => {
            // 일시정지 중이면 데미지를 주지 않음
            if (this.paused) return;
            
            this.enemies.forEach(e => {
                if (Math.hypot(e.x - x, e.y - y) < range) {
                    owner.dealDamage(e, owner.damage * damageMultiplier);
                }
            });
        }, 100);
    },
    
    generateLightningPath(x1, y1, x2, y2) {
        const segments = [];
        const steps = 20;
        let lastX = x1;
        let lastY = y1;
        
        for (let i = 1; i <= steps; i++) {
            const progress = i / steps;
            const nextX = x1 + (x2 - x1) * progress + (Math.random() - 0.5) * 40;
            const nextY = y1 + (y2 - y1) * progress;
            
            segments.push({x1: lastX, y1: lastY, x2: nextX, y2: nextY});
            lastX = nextX;
            lastY = nextY;
        }
        
        return segments;
    },
    
    // ===== 운석 아이템 효과 생성 =====
    // 적 타격시 확률적으로 발동, 레벨에 따라 크기와 데미지 증가
    createMeteor(x, y, level = 1, owner = this.player) {
        // 게임이 일시정지 중이면 효과를 생성하지 않음
        if (this.paused) {
            return;
        }
        
        // 대각선으로 떨어지도록 시작 위치 설정 (왼쪽 위에서)
        const startX = x - 300 - level * 30;
        const startY = y - 300 - level * 30;
        
        // 레벨에 따라 크기 조정
        const size = 15 + level * 8;
        
        this.effects.push({
            type: 'meteor',
            x: startX,
            y: startY,
            targetX: x,
            targetY: y,
            progress: 0,
            life: 50,
            size: size,
            level: level
        });
        
        // 운석이 떨어지는 시점에 폭발 효과 및 데미지
        setTimeout(() => {
            // 일시정지 중이면 데미지를 주지 않음
            if (this.paused) return;
            
            this.screenShake = 8 + level * 3;
            const explosionRadius = 60 + level * 20;
            const damageMultiplier = 0.3 + level * 0.2;  // 데미지: 0.3 + 레벨당 0.2
            
            // 운석 전용 폭발 효과
            this.effects.push({
                type: 'meteorExplosion',
                x: x,
                y: y,
                radius: 0,
                maxRadius: explosionRadius,
                life: 35,
                level: level
            });
            
            // 폭발 범위 내 적에게 데미지 및 화상 효과
            this.enemies.forEach(e => {
                if (Math.hypot(e.x - x, e.y - y) < explosionRadius) {
                    owner.dealDamage(e, owner.damage * damageMultiplier);
                    e.burning = true;
                    e.burningTime = 40 + level * 15;
                }
            });
        }, 800);
    },
    
    // ===== 얼음 스파이크 아이템 효과 생성 =====
    // 적 타격시 확률적으로 발동, 레벨에 따라 높이와 데미지 증가
    createIceSpike(x, y, level = 1, owner = this.player) {
        // 게임이 일시정지 중이면 효과를 생성하지 않음
        if (this.paused) {
            return;
        }
        
        const maxHeight = 60 + level * 20;
        const range = 40 + level * 15;
        const damageMultiplier = 0.15 + level * 0.1;  // 데미지: 0.15 + 레벨당 0.1
        
        this.effects.push({
            type: 'icespike',
            x: x,
            y: y,
            height: 0,
            maxHeight: maxHeight,
            life: 30
        });
        
        // 얼음 스파이크가 솟아오르는 시점에 주변 적에게 데미지 및 빙결 효과
        setTimeout(() => {
            // 일시정지 중이면 데미지를 주지 않음
            if (this.paused) return;
            
            this.enemies.forEach(e => {
                if (Math.hypot(e.x - x, e.y - y) < range) {
                    owner.dealDamage(e, owner.damage * damageMultiplier);
                    e.frozen = true;
                    e.frozenTime = Math.max(e.frozenTime || 0, 90 + level * 12);
                    e.freezeUntil = Math.max(e.freezeUntil || 0, Date.now() + 1500 + level * 200);
                }
            });
        }, 200);
    },
    
    textParticle(x, y, text, color, scale = 1) {
        this.particles.push({
            x: x,
            y: y,
            text: text,
            color: color,
            life: 40,
            scale: scale
        });
    },
    
    updateUI() {
        document.getElementById('level').textContent = this.player.level;
        document.getElementById('score').textContent = Math.floor(this.score);
        document.getElementById('stage').textContent = this.stage;
        document.getElementById('time').textContent = Math.floor((Date.now() - this.startTime) / 1000);
        document.getElementById('hp').style.width = (this.player.hp / this.player.maxHp * 100) + '%';
        
        // 경험치 바 너비를 100%로 제한 (오버플로우 방지)
        const expPercent = Math.min(100, (this.player.exp / this.player.expNext * 100));
        document.getElementById('exp').style.width = expPercent + '%';
        
        // ── 활성 스킬/아이템 아이콘 갱신 ──
        this._updateActiveIconsRow();
    },
    
    _updateActiveIconsRow() {
        const row = document.getElementById('activeIconsRow');
        if (!row) return;
        
        const p = this.player;
        if (!p) return;
        
        const icons = [];
        // 스킬 업그레이드 (체력/공격력은 숫자로 표시, 특수 스킬은 아이콘)
        const skillMap = {
            '체력 증가': { icon: '❤️', val: () => p.maxHp },
            '공격력 증가': { icon: '⚔️', val: () => p.damage },
            '공격속도 증가': { icon: '⏱️', val: () => null },
            '이동속도 증가': { icon: '👟', val: () => null },
            '관통': { icon: '🎯', val: () => p.pierce > 0 ? p.pierce : null },
            '체력 회복': { icon: '💊', val: () => p.regen > 0 ? `+${p.regen.toFixed(1)}` : null },
            '보호막': { icon: '🛡️', val: () => p.shield ? Math.max(0, Math.round(p.shieldHp)) : null },
        };
        if (p.skillLevels) {
            for (const [name, cfg] of Object.entries(skillMap)) {
                const lv = p.skillLevels[name] || 0;
                if (lv > 0) icons.push({ icon: cfg.icon, lv, special: cfg.val() });
            }
        }
        // 아이템
        const itemIconMap = {
            poison: '☠️', freeze: '❄️', explode: '💥', lightning: '⚡',
            spin: '🌀', crit: '🎯', multi: '🔫', meteor: '☄️', angel: '👼', demon: '😈'
        };
        if (p.itemLevels) {
            for (const [id, icon] of Object.entries(itemIconMap)) {
                const lv = p.itemLevels[id] || 0;
                if (lv > 0) icons.push({ icon, lv });
            }
        }
        
        // 변화 없으면 DOM 건드리지 않음
        const sig = icons.map(i => i.icon + i.lv).join(',');
        if (row._lastSig === sig) return;
        row._lastSig = sig;
        
        row.innerHTML = icons.map(i =>
            `<div class="activeIcon" title="${i.icon} Lv.${i.lv}">${i.icon}<span class="lvBadge">${i.lv}</span></div>`
        ).join('');
    },
    
    drawMinimap() {
        minimapCtx.fillStyle = '#000';
        minimapCtx.fillRect(0, 0, minimapCanvas.width, minimapCanvas.height);
        
        const scale = minimapCanvas.width / MAP_WIDTH;
        
        minimapCtx.fillStyle = '#0f0';
        minimapCtx.fillRect(this.player.x * scale - 2, this.player.y * scale - 2, 4, 4);
        
        minimapCtx.fillStyle = '#f00';
        this.enemies.forEach(e => {
            if (e.isBoss) {
                minimapCtx.fillRect(e.x * scale - 3, e.y * scale - 3, 6, 6);
            } else {
                minimapCtx.fillRect(e.x * scale - 1, e.y * scale - 1, 2, 2);
            }
        });
        
        minimapCtx.fillStyle = '#ff0';
        this.items.forEach(item => {
            minimapCtx.fillRect(item.x * scale - 1, item.y * scale - 1, 2, 2);
        });
    },
    
    // 게임 오버 처리: embed 모드에서는 브릿지가 룸 복귀까지 처리
    gameOver() {
        this.running = false;
        document.getElementById('gameOverScreen').classList.remove('hidden');
        try{
            const sp = new URLSearchParams(location.search);
            if (sp.get('embed') === '1'){
                // In room/embedded mode, return to the room instead of reloading the iframe.
                if(typeof window.__mxEndGame==='function'){window.__mxEndGame('game_over');return;}
                setTimeout(()=>{ try{ parent.postMessage({ type:'mx_quit', gameId:'mathexplorer', reason:'game_over' }, '*'); }catch(_){ } }, 2000);
            }
        }catch(_){ }
        document.getElementById('finalStats').innerHTML = `
            <div>최종 점수: ${Math.floor(this.score)}</div>
            <div>레벨: ${this.player.level}</div>
            <div>생존 시간: ${Math.floor((Date.now() - this.startTime) / 1000)}초</div>
        `;
    },
    
    loop() {}
};
class Pet {
    constructor(x, y, type, level) {
        this.x = x;
        this.y = y;
        this.type = type;  // 'angel' or 'demon'
        this.level = level;
        this.angle = Math.random() * Math.PI * 2;  // 악마 펫용 회전 각도
        this.lastAttack = 0;
        this.orbitRadius = 60;  // 악마 펫 궤도 반지름
        this.floatOffset = 0;
        this.updateStats();
    }
    
    updateStats() {
        if (this.type === 'angel') {
            this.damage = 8 + this.level * 4;  // 레벨당 공격력 +4
            this.pierce = Math.floor(this.level / 2);  // 레벨 2마다 관통 +1
            this.attackSpeed = 1200;  // 1.2초마다 공격
            this.range = 250;
        } else {  // demon
            this.damage = 12 + this.level * 5;  // 레벨당 공격력 +5
            this.attackSpeed = Math.max(400, 1000 - this.level * 100);  // 레벨당 공격 빈도 증가
            this.range = 50;  // 근접
        }
    }
    
    update() {
        const player = G.player;
        if (!player) return;
        
        this.floatOffset = Math.sin(Date.now() / 300) * 5;
        
        if (this.type === 'angel') {
            // 천사: 플레이어 뒤를 따라다님
            const targetX = player.x - 40;
            const targetY = player.y - 30 + this.floatOffset;
            this.x += (targetX - this.x) * 0.1;
            this.y += (targetY - this.y) * 0.1;
            
            // 원거리 공격
            const now = Date.now();
            if (now - this.lastAttack > this.attackSpeed) {
                const nearest = this.getNearestEnemy();
                if (nearest && Math.hypot(nearest.x - this.x, nearest.y - this.y) < this.range) {
                    this.shootAngel(nearest);
                    this.lastAttack = now;
                }
            }
        } else {  // demon
            // 악마: 플레이어 근처를 왔다갔다 하며 공격
            // 레벨에 따라 거리 조정 (화면 안에 유지)
            const baseDistance = 60;
            const levelBonus = Math.min(this.level * 15, 120);  // 최대 120 추가
            const maxDistance = Math.min(baseDistance + levelBonus, 200);  // 최대 200 (화면 안)
            
            // 왔다갔다 움직임 (사인/코사인 조합으로 8자 형태)
            const time = Date.now() / 500;
            const moveX = Math.sin(time) * maxDistance * 0.7;
            const moveY = Math.sin(time * 1.5) * maxDistance * 0.4;
            
            const targetX = player.x + moveX;
            const targetY = player.y + moveY + this.floatOffset;
            
            // 부드러운 이동
            this.x += (targetX - this.x) * 0.08;
            this.y += (targetY - this.y) * 0.08;
            
            // 근접 공격
            const now = Date.now();
            if (now - this.lastAttack > this.attackSpeed) {
                const nearest = this.getNearestEnemy();
                if (nearest && Math.hypot(nearest.x - this.x, nearest.y - this.y) < this.range + nearest.size) {
                    this.attackDemon(nearest);
                    this.lastAttack = now;
                }
            }
        }
    }
    
    getNearestEnemy() {
        let nearest = null;
        let minDist = Infinity;
        
        G.enemies.forEach(e => {
            const dist = Math.hypot(e.x - this.x, e.y - this.y);
            if (dist < minDist) {
                minDist = dist;
                nearest = e;
            }
        });
        
        return nearest;
    }
    
    shootAngel(target) {
        const angle = Math.atan2(target.y - this.y, target.x - this.x);
        G.petProjectiles.push(new PetProjectile(this.x, this.y, angle, this, 'angel'));
    }
    
    attackDemon(target) {
        // 근접 공격 - 데미지 주기
        target.hp -= this.damage;
        G.textParticle(target.x, target.y, `-${this.damage}`, '#f0f', 0.8);
        
        // 공격 이펙트
        G.slashes.push({
            x: this.x,
            y: this.y,
            angle: Math.atan2(target.y - this.y, target.x - this.x),
            life: 10,
            opacity: 1,
            color: '#f0f'
        });
    }
    
    draw() {
        ctx.save();
        ctx.translate(this.x, this.y);
        
        if (this.type === 'angel') {
            // 천사 그리기 - 작은 동그란 빛에 날개
            const glow = Math.sin(Date.now() / 200) * 0.2 + 0.8;
            
            // 후광 (작게)
            ctx.shadowBlur = 15;
            ctx.shadowColor = '#ff0';
            ctx.fillStyle = `rgba(255,255,200,${glow * 0.4})`;
            ctx.beginPath();
            ctx.arc(0, 0, 18, 0, Math.PI * 2);
            ctx.fill();
            
            // 날개 (작은 타원형)
            ctx.fillStyle = 'rgba(255,255,255,0.9)';
            ctx.shadowBlur = 8;
            ctx.shadowColor = '#fff';
            // 왼쪽 날개
            ctx.beginPath();
            ctx.ellipse(-12, 0, 8, 5, -0.4, 0, Math.PI * 2);
            ctx.fill();
            // 오른쪽 날개
            ctx.beginPath();
            ctx.ellipse(12, 0, 8, 5, 0.4, 0, Math.PI * 2);
            ctx.fill();
            
            // 중앙 빛나는 구체 (몸통)
            const bodyGradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 10);
            bodyGradient.addColorStop(0, 'rgba(255,255,255,1)');
            bodyGradient.addColorStop(0.5, 'rgba(255,255,200,0.9)');
            bodyGradient.addColorStop(1, 'rgba(255,220,100,0.6)');
            ctx.fillStyle = bodyGradient;
            ctx.beginPath();
            ctx.arc(0, 0, 10, 0, Math.PI * 2);
            ctx.fill();
            
            // 작은 링 (halo)
            ctx.strokeStyle = '#ffd700';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.ellipse(0, -14, 7, 2.5, 0, 0, Math.PI * 2);
            ctx.stroke();
            
            ctx.shadowBlur = 0;
            
            // 레벨 표시
            ctx.fillStyle = '#fff';
            ctx.font = '9px Arial';
            ctx.textAlign = 'center';
            ctx.fillText(`Lv.${this.level}`, 0, 22);
        } else {
            // 악마 그리기 (크기 축소)
            const pulse = Math.sin(Date.now() / 150) * 0.2 + 0.8;
            
            // 어두운 아우라 (작게)
            ctx.shadowBlur = 12;
            ctx.shadowColor = '#800';
            ctx.fillStyle = `rgba(100,0,0,${pulse * 0.3})`;
            ctx.beginPath();
            ctx.arc(0, 0, 20, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;
            
            // 몸 (작게)
            ctx.fillStyle = '#800';
            ctx.beginPath();
            ctx.arc(0, 3, 9, 0, Math.PI * 2);
            ctx.fill();
            
            // 머리 (작게)
            ctx.fillStyle = '#a00';
            ctx.beginPath();
            ctx.arc(0, -5, 8, 0, Math.PI * 2);
            ctx.fill();
            
            // 뿔 (작게)
            ctx.fillStyle = '#400';
            ctx.beginPath();
            ctx.moveTo(-6, -9);
            ctx.lineTo(-9, -18);
            ctx.lineTo(-3, -10);
            ctx.closePath();
            ctx.fill();
            
            ctx.beginPath();
            ctx.moveTo(6, -9);
            ctx.lineTo(9, -18);
            ctx.lineTo(3, -10);
            ctx.closePath();
            ctx.fill();
            
            // 눈
            ctx.fillStyle = '#ff0';
            ctx.beginPath();
            ctx.arc(-3, -5, 1.5, 0, Math.PI * 2);
            ctx.arc(3, -5, 1.5, 0, Math.PI * 2);
            ctx.fill();
            
            // 꼬리 (작게)
            ctx.strokeStyle = '#800';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, 11);
            ctx.quadraticCurveTo(10, 14, 7, 18);
            ctx.stroke();
            
            // 꼬리 끝 화살표 (작게)
            ctx.fillStyle = '#400';
            ctx.beginPath();
            ctx.moveTo(7, 18);
            ctx.lineTo(11, 16);
            ctx.lineTo(9, 21);
            ctx.closePath();
            ctx.fill();
            
            // 레벨 표시
            ctx.fillStyle = '#ff0';
            ctx.font = '9px Arial';
            ctx.textAlign = 'center';
            ctx.fillText(`Lv.${this.level}`, 0, 28);
        }
        
        ctx.restore();
    }
}

// ===== 펫 투사체 클래스 =====
class PetProjectile {
    constructor(x, y, angle, pet, type) {
        this.x = x;
        this.y = y;
        this.angle = angle;
        this.vx = Math.cos(angle) * 8;
        this.vy = Math.sin(angle) * 8;
        this.pet = pet;
        this.type = type;
        this.damage = pet.damage;
        this.pierce = pet.pierce;
        this.hit = new Set();
    }
    
    update() {
        this.x += this.vx * gameSpeedMultiplier;
        this.y += this.vy * gameSpeedMultiplier;
        
        if (Math.abs(this.x - G.player.x) > 400 || Math.abs(this.y - G.player.y) > 400) {
            return false;
        }
        
        // 장애물 충돌 검사
        for (let obs of G.obstacles) {
            const obstDist = Math.hypot(this.x - obs.x, this.y - obs.y);
            if (obstDist < obs.size) {
                return false;
            }
        }
        
        for (let e of G.enemies) {
            if (!this.hit.has(e) && Math.hypot(e.x - this.x, e.y - this.y) < e.size + 8) {
                e.hp -= this.damage;
                G.textParticle(e.x, e.y, `-${this.damage}`, '#ff0', 0.8);
                this.hit.add(e);
                if (this.pierce <= 0) return false;
                this.pierce--;
            }
        }
        
        return true;
    }
    
    draw() {
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.angle);
        
        // 천사 투사체 (빛나는 화살)
        ctx.fillStyle = '#ffd700';
        ctx.shadowBlur = 10;
        ctx.shadowColor = '#ff0';
        
        // 화살 모양
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(-5, -4);
        ctx.lineTo(-5, 4);
        ctx.closePath();
        ctx.fill();
        
        // 빛나는 꼬리
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(-5, 0);
        ctx.lineTo(-15, -2);
        ctx.lineTo(-15, 2);
        ctx.closePath();
        ctx.fill();
        
        ctx.shadowBlur = 0;
        ctx.restore();
    }
}

class Player {
    constructor(x, y, design) {
        this.x = x;
        this.y = y;
        this.design = design;
        this.hp = 100;
        this.maxHp = 100;
        this.level = 1;
        this.exp = 0;
        this.expNext = 100;
        this.damage = 20;
        this.speed = hardMode ? 3.3 : 3;  // 하드모드: 1.1배
        this.range = 120;
        this.atkSpeed = 500;
        this.pierce = 0;
        this.multishot = 0;
        this.lastAtk = 0;
        this.walkAnim = 0;
        
        this.shield = false;
        this.shieldHp = 0;
        this.regen = 0;
        this.crit = 0;
        
        this.spinBlade = false;
        this.spinAngle = 0;
        this.spinDmgMultiplier = 0;
        
        // ※ itemLevels, skillLevels는 게임 종료까지 누적됨 — 여기서 절대 초기화만 (중간 reset 금지)
        this.itemLevels = {};
        this.skillLevels = {};
        this.poison = false;
        this.freeze = false;
        this.explode = false;
        this.lightning = 0;
        this.meteorChance = 0;
        this.poisonDmg = 0;
        this.meteorDmg = 0;
        this.spinBladeLastHit = new WeakMap();  // 적별 회전 검 쿨다운
        this.lastMeteorTime = 0;  // 운석 쿨타임 추적
        this.lastLightningTime = 0;  // 번개 쿨타임 추적
        this.lastDamageTime = 0;  // 피격 무적 시간 추적
        
        // ===== 캐릭터별 스탯 조정 =====
        
        // 전사: 근접 공격이므로 체력 높음 (기본 100의 1.8배)
        if (design.type.includes('warrior')) {
            this.maxHp = 180;
            this.hp = 180;
        }
        
        // 발키리: 망치 근접 공격 (높은 데미지, 느린 속도, 체력 증가)
        if (design.type.includes('valkyrie')) {
            this.maxHp = 120;
            this.hp = 120;
            this.damage = 30;        // 높은 데미지
            this.atkSpeed = 800;     // 느린 공격 속도
            this.range = 100;        // 짧은 공격 범위
        }
        
        // 궁수: 원거리
        if (design.type.includes('ranger')) {
            this.range = 220;
            this.atkSpeed = 420;
        }
        
        // 법사: 초기 스탯 약간 조정 (공격력 감소)
        if (design.type.includes('mage')) {
            this.damage = 16;
            this.atkSpeed = 450;
            this.range = 220;
        }
    }
    
    update() {
        // ===== 이동 목표 설정 =====
        let targetX = this.x;
        let targetY = this.y;
        
        // 마우스 클릭 또는 터치 입력 처리
        if (G.mouse.pressed) {
            targetX = G.camera.x + G.mouse.x;
            targetY = G.camera.y + G.mouse.y;
        } else if (G.touch.active) {
            targetX = G.camera.x + G.touch.x;
            targetY = G.camera.y + G.touch.y;
        }
        
        const dx = targetX - this.x;
        const dy = targetY - this.y;
        const dist = Math.hypot(dx, dy);
        
        if (dist > 20) {
            const oldX = this.x;
            const oldY = this.y;
            
            // gameSpeedMultiplier 적용하여 프레임 속도와 무관하게 일정한 이동
            const moveSpeed = this.speed * gameSpeedMultiplier;
            this.x += (dx / dist) * moveSpeed;
            this.y += (dy / dist) * moveSpeed;
            this.walkAnim += 0.2 * gameSpeedMultiplier;
            
            // 장애물 충돌 검사
            let collided = false;
            for (let obs of G.obstacles) {
                const obstDist = Math.hypot(this.x - obs.x, this.y - obs.y);
                if (obstDist < obs.size + 25) {
                    collided = true;
                    break;
                }
            }
            
            // 충돌 시 이전 위치로 복귀
            if (collided) {
                this.x = oldX;
                this.y = oldY;
            }
        }
        
        this.x = Math.max(50, Math.min(MAP_WIDTH - 50, this.x));
        this.y = Math.max(50, Math.min(MAP_HEIGHT - 50, this.y));
        
        // ===== 회전 검 아이템 효과 =====
        if (this.spinBlade) {
            this.spinAngle += 0.15 * gameSpeedMultiplier;
            
            const now = Date.now();
            G.enemies.forEach(e => {
                for (let i = 0; i < 3; i++) {
                    const a = this.spinAngle + i * Math.PI * 2 / 3;
                    const bladeX = this.x + Math.cos(a) * 80;
                    const bladeY = this.y + Math.sin(a) * 80;
                    
                    if (Math.hypot(e.x - bladeX, e.y - bladeY) < e.size + 20) {
                        // 각 적마다 0.2초 쿨다운 적용
                        const lastHit = this.spinBladeLastHit.get(e) || 0;
                        if (now - lastHit > 200) {
                            // 플레이어 데미지 * 배율로 회전검 데미지 계산
                            const spinDamage = this.damage * (this.spinDmgMultiplier || 0.25);
                            this.dealDamage(e, spinDamage);
                            this.spinBladeLastHit.set(e, now);
                        }
                    }
                }
            });
        }
        
        const now = Date.now();
        if (now - this.lastAtk > this.atkSpeed) {
            const nearest = this.getNearestEnemy();
            if (nearest && Math.hypot(nearest.x - this.x, nearest.y - this.y) < this.range + nearest.size) {
                this.attack(nearest);
                this.lastAtk = now;
            }
        }
        
        if (this.regen > 0) {
            this.hp = Math.min(this.maxHp, this.hp + this.regen * 0.1);
        }
    }
    
    getNearestEnemy() {
        let nearest = null;
        let minDist = Infinity;
        
        G.enemies.forEach(e => {
            if(e.hp<=0)return;
            const dist = Math.hypot(e.x - this.x, e.y - this.y);
            if (dist < minDist) {
                minDist = dist;
                nearest = e;
            }
        });
        
        return nearest;
    }
    
    attack(target) {
        // ===== 전사: 근접 베기 공격 =====
        if (this.design.type.includes('warrior')) {
            SoundManager.attack('warrior');
            this.dealDamage(target, this.damage);
            
            // 전사 베기 이펙트: 타겟 위치에 X자 베기
            const angle = Math.atan2(target.y - this.y, target.x - this.x);
            G.slashes.push({ x: target.x, y: target.y, angle: angle, life: 15, opacity: 1, color: '#0ff' });
            G.slashes.push({ x: target.x, y: target.y, angle: angle + Math.PI/3, life: 13, opacity: 0.7, color: '#88eeff' });
        } 
        // ===== 발키리: 망치 근접 공격 =====
        else if (this.design.type.includes('valkyrie')) {
            SoundManager.attack('valkyrie');
            this.dealDamage(target, this.damage);
            
            // 발키리 망치: 타겟 위치에 충격파 + 금색 링
            const angle = Math.atan2(target.y - this.y, target.x - this.x);
            G.slashes.push({
                x: target.x, y: target.y,
                angle: angle, life: 20, opacity: 1,
                color: '#ffd700', isHammer: true
            });
            G.effects.push({
                type: 'hammerImpact',
                x: target.x, y: target.y,
                radius: 0, maxRadius: 50, life: 15
            });
            G.screenShake = 3;
        } 
        // ===== 궁수/법사: 원거리 투사체 공격 =====
        else {
            const angle = Math.atan2(target.y - this.y, target.x - this.x);
            const isRanger = this.design.type.includes('ranger');
            
            // 공격 사운드
            SoundManager.attack(isRanger ? 'archer' : 'mage');
            
            // 투사체 발사 (멀티샷 포함)
            // 멀티샷 없으면 1발, 멀티샷 n개면 n+1발 (부채꼴로 발사)
            const totalShots = 1 + this.multishot;
            const spreadAngle = 0.15; // 각 투사체 간 각도
            const startAngle = angle - (totalShots - 1) * spreadAngle / 2;
            
            for (let i = 0; i < totalShots; i++) {
                const shotAngle = startAngle + i * spreadAngle;
                G.projectiles.push(new Projectile(this.x, this.y, shotAngle, this, isRanger));
            }
        }
    }
    
    dealDamage(enemy, dmg) {
        if(!enemy || enemy.hp<=0)return;
        // 게임이 일시정지 중이면 데미지를 주지 않음 (보스 스폰 중 등)
        if (G.paused) {
            return;
        }
        
        // ===== 데미지 계산 =====
        let finalDmg = dmg;
        
        // 치명타 계산
        if (Math.random() < this.crit) {
            finalDmg *= 2;
            G.textParticle(enemy.x, enemy.y - 30, '치명타!', '#ff0', 1);
        }
        
        // 멀티 동기화용 마지막 타격자 기록 (호스트 XP 중복 계산 보정)
        try {
            enemy.__mxLastHitAt = Date.now();
        } catch (e) {}

        // 적에게 데미지 적용
        enemy.hp -= finalDmg;
        
        // 피격 사운드 (너무 자주 재생되지 않도록 30% 확률)
        if (Math.random() < 0.3) {
            SoundManager.hit();
        }
        
        // 간결한 데미지 표시 (정수로 반올림)
        const displayDmg = Math.round(finalDmg);
        G.textParticle(enemy.x, enemy.y, `-${displayDmg}`, '#f00', 0.8);
        
        // ===== 상태 이상 효과 적용 =====
        
        // 독 구름 효과 (확률: 50%)
        if (this.poison && Math.random() < 0.5) {
            // 독 구름 생성 (2초간 지속)
            G.effects.push({
                type: 'poisoncloud',
                x: enemy.x,
                y: enemy.y,
                radius: 50,
                life: 120, // 2초 (60fps 기준)
                damage: this.poisonDmg
            });
        }
        
        // 얼음 효과 (이동속도 감소, 확률: 40% - 증가)
        if (this.freeze && Math.random() < 0.4) {
            enemy.frozen = true;
            enemy.frozenTime = Math.max(enemy.frozenTime || 0, 90);
            enemy.freezeUntil = Math.max(enemy.freezeUntil || 0, Date.now() + 1500);
        }
        
        // ===== 아이템 효과 - 적 타격시 발동 (원거리 효과는 큐에 추가) =====
        
        // 번개 효과 (레벨당 정확히 1개씩 추가, 최대 3개)
        // 확률: 30% (더 자주 발동되도록 증가)
        // 쿨타임: 1초
        if (this.itemLevels.lightning && Math.random() < 0.3) {
            const now = Date.now();
            if (!this.lastLightningTime) this.lastLightningTime = 0;
            
            if (now - this.lastLightningTime > 1000) {  // 1초 쿨타임
                this.lastLightningTime = now;
                const level = this.itemLevels.lightning;
                const count = Math.min(level, 3);  // 최대 3줄기
                
                // 이미 벼락 맞은 적 추적
                const lightningTargets = new Set();
                lightningTargets.add(enemy);  // 현재 타격당한 적은 제외
                
                for (let i = 0; i < count; i++) {
                    // 다른 적 중에서 벼락 대상 선택
                    let targetEnemy = null;
                    for (let e of G.enemies) {
                        if (!lightningTargets.has(e) && Math.hypot(e.x - enemy.x, e.y - enemy.y) < 200) {
                            targetEnemy = e;
                            lightningTargets.add(e);
                            break;
                        }
                    }
                    
                    if (targetEnemy) {
                        const ex = targetEnemy.x;
                        const ey = targetEnemy.y;
                        const lv = level;
                        G.queueRangedEffect(() => {
                            G.createLightning(ex, ey, lv, this);
                        });
                    } else if (i === 0) {
                        // 첫 번째 벼락은 원래 적 위치 근처에
                        const offset = (Math.random() - 0.5) * 60;
                        const ex = enemy.x + offset;
                        const ey = enemy.y;
                        const lv = level;
                        G.queueRangedEffect(() => {
                            G.createLightning(ex, ey, lv, this);
                        });
                    }
                }
            }
        }
        
        // 운석 효과 (레벨과 관계없이 1개만, 1.5초 쿨타임)
        const now = Date.now();
        if (this.meteorChance && Math.random() < this.meteorChance && now - this.lastMeteorTime > 1500) {
            this.lastMeteorTime = now;
            const level = this.itemLevels.meteor || 1;
            const ex = enemy.x;
            const ey = enemy.y;
            G.queueRangedEffect(() => {
                G.createMeteor(ex, ey, level, this);
            });
        }
        
        // 얼음 스파이크 효과 (레벨당 정확히 1개씩 추가)
        if (this.freeze && this.itemLevels.freeze && Math.random() < 0.25) {
            const level = this.itemLevels.freeze;
            const count = level;
            
            for (let i = 0; i < count; i++) {
                const offset = (Math.random() - 0.5) * 100;
                const ex = enemy.x + offset;
                const ey = enemy.y;
                const lv = level;
                G.queueRangedEffect(() => {
                    G.createIceSpike(ex, ey, lv, this);
                });
            }
        }
        
        // ===== 적 처치 시 =====
        if (enemy.hp <= 0 && !enemy.__mxKillAwarded) {
            enemy.__mxKillAwarded = true;
            // 회전 검 쿨다운 맵에서 제거 (메모리 누수 방지)
            this.spinBladeLastHit.delete(enemy);
            
            // 처치 사운드 (보스는 특별 사운드)
            if (enemy.isBoss) {
                SoundManager.bossKill();
            } else {
                SoundManager.kill();
            }
            
            G.score += enemy.score;
            this.gainExp(enemy.exp);
            
            // 보물상자 최대 1개 + 최소 45초 쿨타임
            const currentChests = G.items.filter(item => item.type === 'chest').length;
            const nowChest = Date.now();
            const chestReady = !G.lastChestSpawnTime || (nowChest - G.lastChestSpawnTime >= CHEST_DROP_COOLDOWN_MS);
            
            // 보물상자 또는 경험치 아이템 드롭
            if (Math.random() < CHEST_DROP_CHANCE && currentChests < 1 && chestReady) {
                G.items.push({x: enemy.x, y: enemy.y, type: 'chest'});
                G.lastChestSpawnTime = nowChest;
            } else if (Math.random() < 0.3) {
                G.items.push({x: enemy.x, y: enemy.y, type: 'exp', value: enemy.exp});
            }
            
            // 레이저 아이템 효과 (플레이어에서 발사)
            if (this.explode) {
                // 빔 발사 각도 (적 방향)
                const beamAngle = Math.atan2(enemy.y - this.y, enemy.x - this.x);
                const beamOriginX=this.x, beamOriginY=this.y;
                const beamLength = 400;
                const beamEndX = this.x + Math.cos(beamAngle) * beamLength;
                const beamEndY = this.y + Math.sin(beamAngle) * beamLength;
                
                G.effects.push({
                    type: 'beam',
                    startX: this.x,
                    startY: this.y,
                    x: this.x,
                    y: this.y,
                    endX: beamEndX,
                    endY: beamEndY,
                    angle: beamAngle,
                    length: beamLength,
                    life: 20,
                    width: 0
                });
                
                // 빔 경로상의 모든 적에게 데미지
                setTimeout(() => {
                    // 일시정지 중이면 데미지를 주지 않음
                    if (G.paused) return;
                    
                    const playerX = beamOriginX;
                    const playerY = beamOriginY;
                    
                    G.enemies.forEach(e => {
                        // 점과 선분 사이의 거리 계산
                        const dx = beamEndX - playerX;
                        const dy = beamEndY - playerY;
                        const length = Math.sqrt(dx * dx + dy * dy);
                        const dotProduct = ((e.x - playerX) * dx + (e.y - playerY) * dy) / (length * length);
                        
                        if (dotProduct >= 0 && dotProduct <= 1) {
                            const closestX = playerX + dotProduct * dx;
                            const closestY = playerY + dotProduct * dy;
                            const distance = Math.hypot(e.x - closestX, e.y - closestY);
                            
                            if (distance < 15) { // 빔 폭 15 (절반으로 축소)
                                this.dealDamage(e, this.damage * 0.4);
                            }
                        }
                    });
                }, 50);
            }
        }
    }
    
    takeDamage(dmg) {
        // ===== 데미지 받기 =====
        
        // 유효하지 않은 데미지 무시
        if (!dmg || isNaN(dmg) || dmg <= 0) return;
        
        // 무적 시간 체크 (피격 후 0.2초간 무적 - 연속 히트 방지용)
        const now = Date.now();
        if (this.lastDamageTime && now - this.lastDamageTime < 200) {
            return; // 무적 시간 중에는 데미지 무시
        }
        this.lastDamageTime = now;
        
        // 보호막이 있으면 보호막이 먼저 데미지를 받음
        if (this.shield && this.shieldHp > 0) {
            this.shieldHp -= dmg;
            if (this.shieldHp < 0) {
                this.hp += this.shieldHp;
                this.shieldHp = 0;
            }
        } else {
            this.hp -= dmg;
        }
        
        // 피격 사운드
        SoundManager.playerHit();
        
        // 데미지 텍스트 표시
        G.textParticle(this.x, this.y, `-${Math.round(dmg)}`, '#f00', 1);
        
        // ===== 피격 효과 =====
        G.screenShake = 9;  // 화면 흔들림 효과
        
        // 죽음 체크
        if (this.hp <= 0) {
            G.gameOver();
        }
    }
    
    gainExp(amt) {
        // ===== 경험치 획득 및 레벨업 처리 =====
        
        // 게임이 일시정지 상태면 경험치 획득 안함 (레벨업 중복 방지)
        if (!Number.isFinite(amt) || amt < 0) return;
        this.exp += amt;
        if (G.paused) return;
        
        // Preserve overflow for the next choice; one level per phase.
        // 레벨업 중복 방지를 위한 안전장치
        let levelUpCount = 0;
        const maxLevelUps = 1; // 한 번에 1레벨씩만 (버그 방지)
        
        // 레벨업 조건 충족 시 레벨업
        while (this.exp >= this.expNext && levelUpCount < maxLevelUps && !G.paused) {
            this.exp -= this.expNext;
            this.level++;
            this.expNext = 100 * Math.pow(1.2, this.level - 1);
            levelUpCount++;
            
            // 첫 번째 레벨업에만 업그레이드 화면 표시
            if (levelUpCount === 1) {
                G.showLevelUp();
                // ── 레벨업 시각 효과 ──
                const flash = document.getElementById('levelUpFlash');
                if (flash) { flash.classList.remove('show'); void flash.offsetWidth; flash.classList.add('show'); }
                // 레벨업 파티클 (캔버스 기준 플레이어 위치)
                const psx = this.x - G.camera.x, psy = this.y - G.camera.y;
                for (let i = 0; i < 22; i++) {
                    const ang = (i / 22) * Math.PI * 2;
                    const spd = 3 + Math.random() * 4;
                    G.particles.push({ x: psx, y: psy, vx: Math.cos(ang)*spd, vy: Math.sin(ang)*spd - 2,
                        color: i%3===0?'#ffd700':i%3===1?'#fff':'#ffe066',
                        size: 4+Math.random()*4, life: 32, maxLife: 32 });
                }
                // 추가 레벨업 텍스트 파티클 (월드 좌표로)
                G.textParticle(this.x, this.y - 60, '🆙 LEVEL UP!', '#ffd700', 1.2);
            }
        }
        
        // Overflow is processed after the previous reward phase ends.
    }
    
    draw() {
        ctx.save();
        ctx.translate(this.x, this.y);
        
        if (this.shield && this.shieldHp > 0) {
            ctx.strokeStyle = `rgba(100,200,255,${0.3 + Math.sin(Date.now()/200)*0.1})`;
            ctx.lineWidth = 3;
            ctx.shadowBlur = 20;
            ctx.shadowColor = '#08f';
            ctx.beginPath();
            ctx.arc(0, 0, 45, 0, Math.PI * 2);
            ctx.stroke();
            ctx.shadowBlur = 0;
        }
        
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.beginPath();
        ctx.ellipse(0, 25, 20, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        
        const frame = Math.floor(this.walkAnim) % 2;
        this.design.draw(ctx, frame, 1.5);
        
        if (this.spinBlade) {
            for (let i = 0; i < 3; i++) {
                const a = this.spinAngle + i * Math.PI * 2 / 3;
                ctx.save();
                ctx.translate(Math.cos(a) * 80, Math.sin(a) * 80);
                ctx.rotate(a);
                ctx.fillStyle = '#0ff';
                ctx.shadowBlur = 15;
                ctx.shadowColor = '#0ff';
                ctx.fillRect(-15, -3, 30, 6);
                ctx.fillStyle = '#fff';
                ctx.fillRect(-12, -2, 24, 4);
                ctx.shadowBlur = 0;
                ctx.restore();
            }
        }
        
        ctx.restore();
    }
}

class Enemy {
    constructor(x, y, stage, forceType = null) {
        this.x = x;
        this.y = y;
        this.stage = stage;
        this.isBoss = false;
        
        // 보스 처치 횟수에 따른 강화 배율
        const bossBonus = G.bossCount || 0;
        const postBossMultiplier = 1 + bossBonus * 0.4;  // 보스 처치마다 40% 강화
        
        const sizeMultiplier = (1 + (stage - 1) * 0.15) * (1 + bossBonus * 0.15);  // 크기도 증가
        this.size = (20 + Math.random() * 10) * sizeMultiplier;
        
        // 몬스터 타입 결정 (6종류 - 초반부터 다양하게!)
        // type 0: 슬라임 (녹색, 느림, 체력 높음)
        // type 1: 악마 (빨강, 빠름, 공격력 높음)
        // type 2: 유령 (보라, 투명, 균형)
        // type 3: 골렘 (갈색, 매우 느림, 체력 매우 높음)
        // type 4: 박쥐 (파랑, 매우 빠름, 체력 낮음)
        // type 5: 거인 (회색, 매우 큼, 느림, 돌 던지기)
        
        if (forceType !== null) {
            this.type = forceType;
        } else if (stage <= 1) {
            // 라운드 1: 슬라임, 박쥐 (2종류)
            this.type = Math.random() < 0.6 ? 0 : 4;
        } else if (stage <= 2) {
            // 라운드 2: 4종류 (슬라임, 악마, 유령, 박쥐)
            this.type = [0, 1, 2, 4][Math.floor(Math.random() * 4)];
        } else {
            // 라운드 3+: 5종류 (골렘 추가)
            this.type = Math.floor(Math.random() * 5);
        }
        
        // 타입별 기본 스탯
        // type 0: 슬라임 (느림, 체력 높음)
        // type 1: 악마 (빠름, 공격력 높음)
        // type 2: 유령 (중간, 균형)
        // type 3: 골렘 (매우 느림, 체력 매우 높음)
        // type 4: 박쥐 (매우 빠름, 체력 낮음)
        // 공격력 계산용 스테이지 (일반 모드: 5라운드 이후 고정, 하드모드: 계속 증가)
        const dmgStage = hardMode ? stage : Math.min(stage, 5);
        const speedMultiplier = hardMode ? 1.1 : 1;  // 하드모드 이동속도 1.1배
        
        if (this.type === 0) {
            // 슬라임 - 느리지만 체력 높음
            const baseHp = stage <= 2 ? 35 + stage * 12 : stage <= 5 ? 80 + stage * 25 : stage <= 7 ? 150 + stage * 45 : stage <= 9 ? 220 + stage * 60 : 300 + stage * 80;
            this.hp = baseHp * postBossMultiplier;
            this.speed = (1.2 + Math.random() * 0.3) * (1 + stage * 0.05) * speedMultiplier;
            const baseDmg = dmgStage <= 2 ? 8 + dmgStage * 2 : dmgStage <= 5 ? 12 + dmgStage * 3 : dmgStage <= 7 ? 18 + dmgStage * 4 : dmgStage <= 9 ? 26 + dmgStage * 5 : 35 + dmgStage * 6;
            this.damage = baseDmg * postBossMultiplier * (hardMode ? 1.3 : 1);
            this.damage *= 1.2; // v27: 몬스터 공격력 1.2배 상향
        } else if (this.type === 1) {
            // 악마 - 빠르고 공격력 높음
            const baseHp = stage <= 2 ? 25 + stage * 8 : stage <= 5 ? 60 + stage * 18 : stage <= 7 ? 120 + stage * 35 : stage <= 9 ? 180 + stage * 50 : 250 + stage * 65;
            this.hp = baseHp * postBossMultiplier;
            this.speed = (2.2 + Math.random() * 0.5) * (1 + stage * 0.03) * speedMultiplier;
            const baseDmg = dmgStage <= 2 ? 12 + dmgStage * 3 : dmgStage <= 5 ? 18 + dmgStage * 4 : dmgStage <= 7 ? 28 + dmgStage * 5 : dmgStage <= 9 ? 40 + dmgStage * 6 : 55 + dmgStage * 8;
            this.damage = baseDmg * postBossMultiplier * (hardMode ? 1.3 : 1);
        } else if (this.type === 2) {
            // 유령 - 균형형
            const baseHp = stage <= 2 ? 30 + stage * 10 : stage <= 5 ? 70 + stage * 20 : stage <= 7 ? 130 + stage * 40 : stage <= 9 ? 200 + stage * 55 : 280 + stage * 70;
            this.hp = baseHp * postBossMultiplier;
            this.speed = (1.7 + Math.random() * 0.4) * (1 + stage * 0.04) * speedMultiplier;
            const baseDmg = dmgStage <= 2 ? 10 + dmgStage * 2.5 : dmgStage <= 5 ? 15 + dmgStage * 3.5 : dmgStage <= 7 ? 22 + dmgStage * 4.5 : dmgStage <= 9 ? 32 + dmgStage * 5.5 : 45 + dmgStage * 7;
            this.damage = baseDmg * postBossMultiplier * (hardMode ? 1.3 : 1);
        } else if (this.type === 3) {
            // 골렘 - 매우 느리지만 체력 매우 높음
            const baseHp = stage <= 2 ? 60 + stage * 20 : stage <= 5 ? 140 + stage * 40 : stage <= 7 ? 250 + stage * 65 : stage <= 9 ? 350 + stage * 85 : 450 + stage * 100;
            this.hp = baseHp * postBossMultiplier;
            this.speed = (0.7 + Math.random() * 0.2) * (1 + stage * 0.03) * speedMultiplier;
            const baseDmg = dmgStage <= 2 ? 15 + dmgStage * 3 : dmgStage <= 5 ? 22 + dmgStage * 4 : dmgStage <= 7 ? 32 + dmgStage * 5 : dmgStage <= 9 ? 45 + dmgStage * 6 : 60 + dmgStage * 8;
            this.damage = baseDmg * postBossMultiplier * (hardMode ? 1.3 : 1);
            this.size *= 1.3;  // 골렘은 크기도 큼
        } else if (this.type === 4) {
            // 박쥐 - 매우 빠르지만 체력 낮음
            const baseHp = stage <= 2 ? 15 + stage * 5 : stage <= 5 ? 35 + stage * 12 : stage <= 7 ? 70 + stage * 25 : stage <= 9 ? 110 + stage * 35 : 150 + stage * 45;
            this.hp = baseHp * postBossMultiplier;
            this.speed = (3.0 + Math.random() * 0.8) * (1 + stage * 0.04) * speedMultiplier;
            const baseDmg = dmgStage <= 2 ? 6 + dmgStage * 1.5 : dmgStage <= 5 ? 9 + dmgStage * 2 : dmgStage <= 7 ? 14 + dmgStage * 3 : dmgStage <= 9 ? 20 + dmgStage * 4 : 28 + dmgStage * 5;
            this.damage = baseDmg * postBossMultiplier * (hardMode ? 1.3 : 1);
            this.size *= 0.7;  // 박쥐는 크기 작음
        } else if (this.type === 5) {
            // 거인 - 매우 크고 느리지만 체력 엄청 높음, 돌 던지기
            const baseHp = stage <= 7 ? 300 + stage * 80 : stage <= 9 ? 450 + stage * 110 : 600 + stage * 140;
            this.hp = baseHp * postBossMultiplier;
            this.speed = (0.4 + Math.random() * 0.1) * (1 + stage * 0.02) * speedMultiplier;  // 매우 느림
            const baseDmg = dmgStage <= 7 ? 20 + dmgStage * 4 : dmgStage <= 9 ? 35 + dmgStage * 6 : 50 + dmgStage * 8;
            this.damage = baseDmg * postBossMultiplier * (hardMode ? 1.3 : 1);
            this.size = 55 + Math.random() * 15;  // 크기 고정 (매우 큼)
            this.score = 100 + stage * 20;  // 높은 점수
            this.exp = 80 + stage * 15;  // 높은 경험치
        } else {
            // 기본값 (슬라임)
            const baseHp = stage <= 2 ? 35 + stage * 12 : stage <= 5 ? 60 + stage * 18 : stage <= 7 ? 100 + stage * 30 : stage <= 9 ? 150 + stage * 45 : 200 + stage * 60;
            this.hp = baseHp * postBossMultiplier;
            this.speed = (1.2 + Math.random() * 0.3) * (1 + stage * 0.05) * speedMultiplier;
            const baseDmg = dmgStage <= 2 ? 8 + dmgStage * 2 : dmgStage <= 5 ? 12 + dmgStage * 3 : dmgStage <= 7 ? 18 + dmgStage * 4 : dmgStage <= 9 ? 26 + dmgStage * 5 : 35 + dmgStage * 6;
            this.damage = baseDmg * postBossMultiplier * (hardMode ? 1.3 : 1);
        }
        
        // 점수와 경험치 (보스 처치 후 증가)
        if (stage <= 2) {
            this.score = (10 + stage * 5) * (1 + bossBonus * 0.3);
            this.exp = (10 + stage * 5) * (1 + bossBonus * 0.3);
        } else if (stage <= 5) {
            this.score = (20 + stage * 8) * (1 + bossBonus * 0.3);
            this.exp = (15 + stage * 8) * (1 + bossBonus * 0.3);
        } else {
            this.score = (30 + stage * 10) * (1 + bossBonus * 0.3);
            this.exp = (20 + stage * 10) * (1 + bossBonus * 0.3);
        }
        
        this.maxHp = this.hp;
        this.lastDmg = 0;
        this.frozen = false;
        this.burning = false;
        this.burningTime = 0;
        
        // 원거리 공격 설정
        // type 1 악마: 30% 확률로 원거리
        // type 5 거인: 항상 돌 던지기 (느린 쿨다운)
        if (this.type === 5) {
            this.canRangedAttack = true;
            this.rangedCooldown = 3500;  // 3.5초 쿨타임 (느림)
            this.throwsRock = true;  // 돌 던지기 플래그
        } else if (this.type === 1 && Math.random() < 0.3) {
            this.canRangedAttack = true;
            this.rangedCooldown = 2000;
            this.throwsRock = false;
        } else {
            this.canRangedAttack = false;
            this.throwsRock = false;
        }
        this.lastRangedAttack = 0;
    }
    
    update() {
        // v32: 멀티 어그로(타겟) 안정화
        // - bridge에서 targetX/targetY를 주입해도, 환경에 따라 주입 타이밍/동기화가 어긋나면
        //   여전히 방장(로컬 플레이어)만 따라가는 증상이 남을 수 있다.
        // - 따라서 Enemy.update()에서 "현재 알고 있는 모든 플레이어 좌표" 중 가장 가까운 대상을
        //   매 프레임 직접 선택한다. (호스트/게스트 화면 결과 동일)
        const p = G.player;
        let tx = p ? p.x : this.x;
        let ty = p ? p.y : this.y;

        try {
            const rsMap = window.__mxRemoteStates || null;
            if (rsMap && typeof rsMap === 'object') {
                let bestD = Infinity;
                // 후보: 원격 플레이어
                for (const rs of Object.values(rsMap)) {
                    if (!rs) continue;
                    const hp = Number(rs.hp);
                    if (Number.isFinite(hp) && hp <= 0) continue; // 죽은 플레이어 제외
                    const x = Number(rs.x), y = Number(rs.y);
                    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
                    const dx0 = x - this.x, dy0 = y - this.y;
                    const d0 = dx0 * dx0 + dy0 * dy0;
                    if (d0 < bestD) { bestD = d0; tx = x; ty = y; }
                }
                // 후보: 로컬 플레이어도 같이 비교
                if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number(p.hp ?? 1) > 0) {
                    const dx1 = p.x - this.x, dy1 = p.y - this.y;
                    const d1 = dx1 * dx1 + dy1 * dy1;
                    if (d1 < bestD) { tx = p.x; ty = p.y; }
                }
            }
        } catch (_) { }

        // bridge에서 주입한 targetX/targetY가 있으면 그 값을 마지막으로 우선한다(도발 등 특수 룰).
        if (typeof this.targetX === 'number' && typeof this.targetY === 'number') {
            tx = this.targetX; ty = this.targetY;
        }

        const dx = tx - this.x;
        const dy = ty - this.y;
        const dist = Math.hypot(dx, dy);
        
        // ===== 이동 =====
        if (dist > this.size) {
            let moveSpeed = this.speed * gameSpeedMultiplier;  // 프레임 속도 보정
            if (this.frozen && this.freezeUntil && Date.now() >= this.freezeUntil) this.frozen = false;
            if (this.frozen) moveSpeed *= 0.3;  // 빙결 상태면 이동속도 감소
            
            const moveX = (dx / dist) * moveSpeed;
            const moveY = (dy / dist) * moveSpeed;
            
            // 새 위치 계산
            const newX = this.x + moveX;
            const newY = this.y + moveY;
            
            // 장애물 충돌 검사 (단순화)
            let canMove = true;
            for (let obs of G.obstacles) {
                const obstDist = Math.hypot(newX - obs.x, newY - obs.y);
                if (obstDist < obs.size + this.size * 0.7) {
                    canMove = false;
                    break;
                }
            }
            
            // 이동 또는 우회
            if (canMove) {
                this.x = newX;
                this.y = newY;
            } else {
                // 우회 시도 (왼쪽/오른쪽으로 조금씩 돌아가기)
                const oldX = this.x;
                const oldY = this.y;
                let moved = false;
                
                for (let angle of [0.5, -0.5, 1, -1]) {
                    const cos = Math.cos(angle);
                    const sin = Math.sin(angle);
                    const rotatedMoveX = moveX * cos - moveY * sin;
                    const rotatedMoveY = moveX * sin + moveY * cos;
                    
                    const newX = this.x + rotatedMoveX;
                    const newY = this.y + rotatedMoveY;
                    
                    // 장애물 충돌 검사
                    let canMove = true;
                    for (let obs of G.obstacles) {
                        const obstDist = Math.hypot(newX - obs.x, newY - obs.y);
                        if (obstDist < obs.size + this.size * 0.7) {
                            canMove = false;
                            break;
                        }
                    }
                    
                    if (canMove) {
                        this.x = newX;
                        this.y = newY;
                        moved = true;
                        break;
                    }
                }
                
                // 우회도 실패하면 원래 위치 유지
                if (!moved) {
                    this.x = oldX;
                    this.y = oldY;
                }
            }
        }
        
        // ===== 플레이어 공격 (공격 범위 감소) =====
        if (dist < this.size + 20) {  // 공격 범위: 적 크기 + 20
            const now = Date.now();
            if (now - this.lastDmg > 1000) {
                // [BUG FIX 1] 몬스터가 실제로 쫓는 대상(tx,ty)이 게스트이면
                // 호스트(p)에게 데미지를 주지 않는다.
                // 타겟이 호스트인지 확인: 로컬 플레이어와의 거리
                const _distToHost = p ? Math.hypot(tx - p.x, ty - p.y) : Infinity;
                const _targetIsGuest = _distToHost > 50; // 50px 이상 떨어져 있으면 게스트 타겟
                if (!_targetIsGuest) {
                    p.takeDamage(this.damage);
                }
                this.lastDmg = now;
            }
        }
        
        // ===== 원거리 공격 (악마: 불꽃, 거인: 돌) =====
        if (this.canRangedAttack) {
            // 거인은 더 먼 거리에서도 던짐
            const minDist = this.throwsRock ? 80 : 100;
            const maxDist = this.throwsRock ? 400 : 300;
            
            if (dist < maxDist && dist > minDist) {
                const now = Date.now();
                if (now - this.lastRangedAttack > this.rangedCooldown) {
                    this.lastRangedAttack = now;
                    G.enemyProjectiles = G.enemyProjectiles || [];
                    const angle = Math.atan2(p.y - this.y, p.x - this.x);
                    
                    if (this.throwsRock) {
                        // 거인의 돌 던지기 (느리지만 강력)
                        G.enemyProjectiles.push({
                            x: this.x,
                            y: this.y,
                            vx: Math.cos(angle) * 2,  // 매우 느림
                            vy: Math.sin(angle) * 2,
                            damage: this.damage * 1.2,  // 높은 데미지
                            life: 250,
                            isRock: true,  // 돌 표시
                            size: 18  // 큰 크기
                        });
                    } else {
                        // 악마의 불꽃
                        G.enemyProjectiles.push({
                            x: this.x,
                            y: this.y,
                            vx: Math.cos(angle) * 3,
                            vy: Math.sin(angle) * 3,
                            damage: this.damage * 0.35,  // 공격력 절반으로 감소
                            life: 180,
                            isRock: false,
                            size: 8
                        });
                    }
                }
            }
        }
        
        // ===== 상태 이상 효과 (화상) =====
        // 게임 일시정지 시에는 적용 안 됨
        if (!G.paused) {
            if (this.burning && this.burningTime > 0) {
                this.hp -= 0.5;
                this.burningTime--;
                if (this.burningTime <= 0) {
                    this.burning = false;
                }
            }
        }
    }
    
    draw() {
        ctx.save();
        ctx.translate(this.x, this.y);
        
        if (this.hp < this.maxHp) {
            ctx.fillStyle = '#333';
            ctx.fillRect(-this.size, -this.size - 12, this.size * 2, 4);
            ctx.fillStyle = this.isBoss ? '#ff0' : '#f00';
            ctx.fillRect(-this.size, -this.size - 12, this.size * 2 * (this.hp/this.maxHp), 4);
        }
        
        const scale = this.size / 20;
        const p = 2 * scale;
        const frame = Math.floor(Date.now() / 300) % 2;
        
        if (this.type === 0) {
            ctx.fillStyle = '#4a4';
            ctx.fillRect(-3*p, -4*p, 6*p, 8*p);
            ctx.fillStyle = '#333';
            ctx.fillRect(-2*p, 4*p, 2*p, 2*p - frame*p);
            ctx.fillRect(0, 4*p, 2*p, 2*p + frame*p);
            ctx.fillStyle = '#fff';
            ctx.fillRect(-1*p, -2*p, 0.5*p, 1*p);
            ctx.fillRect(0.5*p, -2*p, 0.5*p, 1*p);
            ctx.fillStyle = '#f00';
            ctx.fillRect(-1*p, -2*p, 0.5*p, 0.5*p);
            ctx.fillRect(0.5*p, -2*p, 0.5*p, 0.5*p);
        } else if (this.type === 1) {
            ctx.fillStyle = '#f44';
            ctx.fillRect(-3*p, -4*p, 6*p, 8*p);
            ctx.fillStyle = '#a00';
            ctx.fillRect(-3*p, -6*p, 1*p, 2*p);
            ctx.fillRect(2*p, -6*p, 1*p, 2*p);
            ctx.fillStyle = '#fff';
            ctx.fillRect(-1*p, -2*p, 0.5*p, 1*p);
            ctx.fillRect(0.5*p, -2*p, 0.5*p, 1*p);
            ctx.fillStyle = '#ff0';
            ctx.fillRect(-1*p, -2*p, 0.5*p, 0.5*p);
            ctx.fillRect(0.5*p, -2*p, 0.5*p, 0.5*p);
        } else if (this.type === 2) {
            // 유령 (보라색, 반투명, 출렁거림)
            ctx.globalAlpha = 0.7;
            ctx.fillStyle = '#a9f';
            for (let i = 0; i < 4; i++) {
                const wave = Math.sin(Date.now()/150 + i) * p/2;
                ctx.fillRect(-3*p + wave, -4*p + i*p*2, 6*p, p*1.5);
            }
            ctx.fillStyle = '#fff';
            ctx.fillRect(-1*p, -2*p, 0.5*p, 1*p);
            ctx.fillRect(0.5*p, -2*p, 0.5*p, 1*p);
            ctx.globalAlpha = 1;
        } else if (this.type === 3) {
            // 골렘 (갈색, 크고 각진 형태)
            ctx.fillStyle = '#8B4513';  // 갈색 몸통
            ctx.fillRect(-3.5*p, -4*p, 7*p, 9*p);
            ctx.fillStyle = '#654321';  // 어두운 갈색 그림자
            ctx.fillRect(-3.5*p, -4*p, 2*p, 9*p);
            // 돌 무늬
            ctx.fillStyle = '#6B4423';
            ctx.fillRect(-2*p, -2*p, 1.5*p, 2*p);
            ctx.fillRect(1*p, 0, 1.5*p, 2*p);
            // 눈 (빨간 빛)
            ctx.fillStyle = '#f00';
            ctx.shadowBlur = 5;
            ctx.shadowColor = '#f00';
            ctx.fillRect(-1.5*p, -2*p, 1*p, 0.8*p);
            ctx.fillRect(0.5*p, -2*p, 1*p, 0.8*p);
            ctx.shadowBlur = 0;
            // 다리
            ctx.fillStyle = '#654321';
            ctx.fillRect(-2.5*p, 5*p, 2*p, 2*p - frame*p);
            ctx.fillRect(0.5*p, 5*p, 2*p, 2*p + frame*p);
        } else if (this.type === 4) {
            // 박쥐 (파란색/보라색, 날개 펄럭임)
            const wingFlap = Math.sin(Date.now() / 100) * p;
            ctx.fillStyle = '#4466aa';  // 몸통
            ctx.fillRect(-2*p, -2*p, 4*p, 4*p);
            // 날개
            ctx.fillStyle = '#223366';
            ctx.beginPath();
            ctx.moveTo(-2*p, 0);
            ctx.lineTo(-5*p, -2*p + wingFlap);
            ctx.lineTo(-4*p, 2*p + wingFlap * 0.5);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(2*p, 0);
            ctx.lineTo(5*p, -2*p - wingFlap);
            ctx.lineTo(4*p, 2*p - wingFlap * 0.5);
            ctx.closePath();
            ctx.fill();
            // 귀
            ctx.fillStyle = '#4466aa';
            ctx.beginPath();
            ctx.moveTo(-1.5*p, -2*p);
            ctx.lineTo(-1*p, -4*p);
            ctx.lineTo(-0.5*p, -2*p);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(1.5*p, -2*p);
            ctx.lineTo(1*p, -4*p);
            ctx.lineTo(0.5*p, -2*p);
            ctx.closePath();
            ctx.fill();
            // 눈 (빨간색)
            ctx.fillStyle = '#ff0';
            ctx.fillRect(-1*p, -1*p, 0.6*p, 0.6*p);
            ctx.fillRect(0.4*p, -1*p, 0.6*p, 0.6*p);
        } else if (this.type === 5) {
            // 거인 (회색, 매우 큼, 근육질)
            const breathe = Math.sin(Date.now() / 500) * p * 0.3;
            
            // 몸통 (큰 사각형)
            ctx.fillStyle = '#556';
            ctx.fillRect(-4*p, -5*p + breathe, 8*p, 11*p);
            
            // 어깨/근육
            ctx.fillStyle = '#667';
            ctx.fillRect(-5*p, -4*p + breathe, 2*p, 4*p);
            ctx.fillRect(3*p, -4*p + breathe, 2*p, 4*p);
            
            // 다리 (걷는 애니메이션)
            ctx.fillStyle = '#445';
            ctx.fillRect(-3*p, 6*p, 2.5*p, 3*p - frame*p);
            ctx.fillRect(0.5*p, 6*p, 2.5*p, 3*p + frame*p);
            
            // 팔 (돌을 들고 있는 듯한 포즈)
            ctx.fillStyle = '#556';
            ctx.fillRect(-6*p, -2*p + breathe, 2*p, 5*p);
            ctx.fillRect(4*p, -2*p + breathe, 2*p, 5*p);
            
            // 머리
            ctx.fillStyle = '#667';
            ctx.fillRect(-2.5*p, -8*p + breathe, 5*p, 4*p);
            
            // 눈 (작고 빨간 빛)
            ctx.fillStyle = '#f44';
            ctx.shadowBlur = 8;
            ctx.shadowColor = '#f00';
            ctx.fillRect(-1.5*p, -6.5*p + breathe, 1*p, 0.8*p);
            ctx.fillRect(0.5*p, -6.5*p + breathe, 1*p, 0.8*p);
            ctx.shadowBlur = 0;
            
            // 입 (찡그린 표정)
            ctx.fillStyle = '#333';
            ctx.fillRect(-1.5*p, -5*p + breathe, 3*p, 0.5*p);
            
            // 손에 돌 (던지기 준비)
            ctx.fillStyle = '#777';
            ctx.beginPath();
            ctx.arc(-6*p, 1*p + breathe, 1.5*p, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#999';
            ctx.beginPath();
            ctx.arc(-6.3*p, 0.7*p + breathe, 0.5*p, 0, Math.PI * 2);
            ctx.fill();
        }
        
        if (this.frozen) {
            ctx.fillStyle = 'rgba(100,200,255,0.4)';
            ctx.fillRect(-this.size, -this.size, this.size*2, this.size*2);
        }
        
        if (this.burning) {
            ctx.fillStyle = 'rgba(255,100,0,0.3)';
            ctx.fillRect(-this.size, -this.size, this.size*2, this.size*2);
        }
        
        ctx.restore();
    }
}

class Boss extends Enemy {
    constructor(x, y, level) {
        super(x, y, 1);
        
        this.isBoss = true;
        this.bossLevel = level;
        this.size = 60 + level * 10;
        // 체력 대폭 증가 (레벨당 더 급격히 증가)
        this.hp = 1500 + level * 800;
        this.maxHp = this.hp;
        this.damage = 30 + level * 10;
        this.speed = hardMode ? 0.88 : 0.8;  // 하드모드: 1.1배
        this.score = 1000;
        this.exp = 1000;
        this.type = 1;
        this.animPhase = 0;
        
        // 공격 패턴 관련
        this.attackCooldown = 30; // 시작하자마자 공격
        this.currentAttack = null;
        this.attackPhase = 0;
        this.chargeTarget = null;
        this.isCharging = false;
        this.chargeSpeed = (10 + level * 2) * (hardMode ? 1.1 : 1);  // 하드모드: 1.1배
        this.originalSpeed = this.speed;
        
        // 탄막 패턴용
        this.burstCount = 0;
        this.burstMax = 3 + level * 2; // 연속 발사 횟수
        this.spiralAngle = 0;
        
        // 레이저 패턴용
        this.laserAngle = 0;
        this.laserWarningEffect = null;
        
        // 공격 범위 표시용
        this.burstWarningEffect = null;
        this.spreadWarningEffect = null;
        
        // 경고 표시 플래그
        this.burstWarningShown = false;
        this.spreadWarningShown = false;
        this.laserWarningShown = false;
        this.chargeWarningShown = false;
        this.slamWarningShown = false;
        this.spiralWarningShown = false;
        
        // 공격 실행 플래그 (데미지 중복 방지)
        this.chargeHit = false;
        this.slamExecuted = false;
    }
    
    update() {
        if (this.frozen) {
            this.frozenTime = Math.max(0,(this.frozenTime || 0)-1);
            if (this.freezeUntil ? Date.now() >= this.freezeUntil : this.frozenTime <= 0) this.frozen = false;
            if (this.frozen) return;
        }
        
        const player = G.player;
        // 플레이어가 없으면 리턴
        if (!player) return;
        
        // [BUG FIX 1] 보스도 가장 가까운 플레이어(호스트 or 게스트)를 타겟으로 함
        let _bTx = player.x, _bTy = player.y;
        let _bBestD = Math.hypot(player.x - this.x, player.y - this.y);
        try {
            const _bRs = window.__mxRemoteStates;
            if (_bRs) for (const rs of Object.values(_bRs)) {
                if (!rs) continue;
                const _hp = Number(rs.hp);
                if (Number.isFinite(_hp) && _hp <= 0) continue;
                const _rx = (rs.rx !== undefined && isFinite(rs.rx)) ? rs.rx : rs.x;
                const _ry = (rs.ry !== undefined && isFinite(rs.ry)) ? rs.ry : rs.y;
                if (!isFinite(_rx) || !isFinite(_ry)) continue;
                const _d = Math.hypot(_rx - this.x, _ry - this.y);
                if (_d < _bBestD) { _bBestD = _d; _bTx = _rx; _bTy = _ry; }
            }
        } catch(_) {}
        const _bTargetIsGuest = Math.hypot(_bTx - player.x, _bTy - player.y) > 50;
        
        const dx = _bTx - this.x;
        const dy = _bTy - this.y;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        
        // 공격 쿨다운 감소
        if (this.attackCooldown > 0) {
            this.attackCooldown -= gameSpeedMultiplier;
        }
        
        // 현재 공격 중이 아니고 쿨다운이 끝났으면 새 공격 선택
        if (!this.currentAttack && this.attackCooldown <= 0) {
            this.selectAttack(dist);
        }
        
        // 현재 공격 실행
        if (this.currentAttack) {
            this.executeAttack(player, dist, angle);
        } else {
            // 공격 중이 아닐 때는 플레이어를 향해 이동
            if (dist > 100) {
                this.x += Math.cos(angle) * this.speed * gameSpeedMultiplier;
                this.y += Math.sin(angle) * this.speed * gameSpeedMultiplier;
            }
        }
        
        // 맵 경계 제한
        this.x = Math.max(this.size, Math.min(MAP_WIDTH - this.size, this.x));
        this.y = Math.max(this.size, Math.min(MAP_HEIGHT - this.size, this.y));
        
        // 플레이어 충돌 데미지 (범위 축소 - 근접 공격 가능하도록)
        if (dist < this.size * 0.5 && !_bTargetIsGuest) {
            player.takeDamage(this.damage * 0.5);
        }
        
        // 화상 데미지
        if (this.burning && this.burnDamage && !isNaN(this.burnDamage)) {
            this.hp -= this.burnDamage * gameSpeedMultiplier;
            this.burnTime--;
            if (this.burnTime <= 0) this.burning = false;
        }
    }
    
    selectAttack(dist) {
        // 거리와 레벨에 따라 공격 선택
        let attack;
        const rand = Math.random();
        
        // 1라운드 보스 (bossLevel 0)는 근접 공격만 사용
        if (this.bossLevel === 0) {
            // 돌진과 슬램만 사용
            if (dist > 200) {
                attack = 'charge';  // 멀면 돌진
            } else {
                attack = rand < 0.6 ? 'slam' : 'charge';  // 가까우면 주로 슬램
            }
        } else {
            // 2라운드 이후 보스는 모든 패턴 사용 (레이저 포함)
            const attacks = ['charge', 'slam', 'burst', 'spiral', 'spread', 'laser'];
            
            if (dist > 350) {
                // 멀면 돌진 또는 탄막 또는 레이저
                attack = rand < 0.25 ? 'charge' : (rand < 0.5 ? 'spiral' : (rand < 0.75 ? 'spread' : 'laser'));
            } else if (dist > 200) {
                // 중간 거리
                attack = attacks[Math.floor(Math.random() * attacks.length)];
            } else {
                // 가까우면 슬램 또는 탄막 또는 레이저
                attack = rand < 0.25 ? 'slam' : (rand < 0.5 ? 'burst' : (rand < 0.75 ? 'spread' : 'laser'));
            }
        }
        
        this.currentAttack = attack;
        this.attackPhase = 0;
        this.burstCount = 0;
        
        if (attack === 'charge') {
            this.chargeTarget = { x: G.player.x, y: G.player.y };
            this.isCharging = false;
        }
        
        // 레이저 공격 초기화
        if (attack === 'laser') {
            this.laserAngle = Math.atan2(G.player.y - this.y, G.player.x - this.x);
            this.laserWarningShown = false;
        }
    }
    
    executeAttack(player, dist, angle) {
        this.attackPhase += gameSpeedMultiplier;
        
        try {
            switch (this.currentAttack) {
                case 'charge':
                    this.doChargeAttack(player, angle);
                    break;
                case 'slam':
                    this.doSlamAttack(player, dist);
                    break;
                case 'burst':
                    this.doBurstAttack(player, angle);
                    break;
                case 'spiral':
                    this.doSpiralAttack(player, angle);
                    break;
                case 'spread':
                    this.doSpreadAttack(player, angle);
                    break;
                case 'laser':
                    this.doLaserAttack(player, angle);
                    break;
                default:
                    // 알 수 없는 공격이면 리셋
                    this.currentAttack = null;
                    this.attackCooldown = 30;
            }
        } catch (err) {
            console.error('Boss attack error:', err);
            // 에러 발생 시 공격 리셋
            this.currentAttack = null;
            this.attackCooldown = 30;
            this.isCharging = false;
        }
    }
    
    doChargeAttack(player, angle) {
        // chargeTarget이 없으면 현재 플레이어 위치로 설정
        if (!this.chargeTarget) {
            this.chargeTarget = { x: player.x, y: player.y };
        }
        
        if (this.attackPhase < 40) {
            this.isCharging = false;
            if (this.attackPhase <= 2 && !this.chargeWarningShown) {
                this.chargeWarningShown = true;
                this.chargeHit = false; // 돌진 히트 플래그 초기화
                G.textParticle(this.x, this.y - this.size - 30, '💢', '#f00', 1);
            }
        } else if (this.attackPhase < 100) {
            this.isCharging = true;
            const targetDx = this.chargeTarget.x - this.x;
            const targetDy = this.chargeTarget.y - this.y;
            const targetDist = Math.hypot(targetDx, targetDy);
            
            if (targetDist > 20) {
                const chargeAngle = Math.atan2(targetDy, targetDx);
                this.x += Math.cos(chargeAngle) * this.chargeSpeed * gameSpeedMultiplier;
                this.y += Math.sin(chargeAngle) * this.chargeSpeed * gameSpeedMultiplier;
                // 맵 경계 이탈 방지
                const margin = this.size || 40;
                if (this.x < margin) { this.x = margin; this.attackPhase = 100; }
                else if (this.x > MAP_WIDTH - margin) { this.x = MAP_WIDTH - margin; this.attackPhase = 100; }
                if (this.y < margin) { this.y = margin; this.attackPhase = 100; }
                else if (this.y > MAP_HEIGHT - margin) { this.y = MAP_HEIGHT - margin; this.attackPhase = 100; }
                
                // 플레이어와 충돌 시 데미지 (한 번만)
                const playerDist = Math.hypot(player.x - this.x, player.y - this.y);
                const _chargeTargetIsGuest = Math.hypot(this.chargeTarget.x - player.x, this.chargeTarget.y - player.y) > 50;
                if (playerDist < this.size + 25 && !this.chargeHit && !_chargeTargetIsGuest) {
                    this.chargeHit = true;
                    player.takeDamage(this.damage * 1.5);
                    G.screenShake = 15;
                    this.attackPhase = 100;
                } else if (_chargeTargetIsGuest) {
                    // 게스트가 타겟인 차지는 게스트 위치에 도달 시 종료
                    const chargeDist = Math.hypot(this.chargeTarget.x - this.x, this.chargeTarget.y - this.y);
                    if (chargeDist < this.size + 25 && !this.chargeHit) {
                        this.chargeHit = true;
                        G.screenShake = 15;
                        this.attackPhase = 100;
                    }
                }
            } else {
                this.attackPhase = 100;
            }
        } else if (this.attackPhase < 120) {
            this.isCharging = false;
        } else {
            this.currentAttack = null;
            this.isCharging = false;
            this.chargeWarningShown = false;
            this.chargeHit = false;
            this.attackCooldown = 40 + Math.random() * 30;
        }
    }
    
    doSlamAttack(player, dist) {
        if (this.attackPhase < 30) {
            if (this.attackPhase <= 2 && !this.slamWarningShown) {
                this.slamWarningShown = true;
                this.slamExecuted = false; // 슬램 실행 플래그 초기화
                G.textParticle(this.x, this.y - this.size - 30, '⚡', '#ff0', 1);
            }
        } else if (this.attackPhase >= 30 && !this.slamExecuted) {
            // 슬램은 한 번만 실행
            this.slamExecuted = true;
            G.screenShake = 25;
            
            G.effects.push({
                type: 'shockwave',
                x: this.x,
                y: this.y,
                radius: 0,
                maxRadius: 180 + this.bossLevel * 40,
                life: 25
            });
            
            if (dist < 180 + this.bossLevel * 40 && !_bTargetIsGuest) {
                player.takeDamage(this.damage * 1.3);
            }
            
            // 슬램 후 방사형 탄막 발사 (2라운드 이후 보스만)
            if (this.bossLevel >= 1) {
                const bulletCount = 8 + this.bossLevel * 4;
                for (let i = 0; i < bulletCount; i++) {
                    const bulletAngle = (i / bulletCount) * Math.PI * 2;
                    G.enemyProjectiles.push({
                        x: this.x,
                        y: this.y,
                        vx: Math.cos(bulletAngle) * 4,
                        vy: Math.sin(bulletAngle) * 4,
                        damage: this.damage * 0.5,
                        life: 150,
                        isBossProjectile: true,
                        size: 10
                    });
                }
            }
        }
        
        if (this.attackPhase > 70) {
            this.currentAttack = null;
            this.slamWarningShown = false;
            this.slamExecuted = false;
            this.attackCooldown = 50 + Math.random() * 30;
        }
    }
    
    // 연속 발사 패턴 (탄막)
    doBurstAttack(player, angle) {
        const burstInterval = 12; // 발사 간격 (8→12로 증가)
        const totalBursts = this.burstMax;
        const spreadAngle = Math.PI / 4; // 45도 범위
        const warningTime = 35; // 경고 시간 (약 0.6초)
        
        // 첫 프레임에 경고 이펙트 생성 (범위 체크로 변경)
        if (this.attackPhase <= 2 && !this.burstWarningShown) {
            this.burstWarningShown = true;
            // 발사 방향 고정 (경고 시점의 플레이어 위치로)
            this.burstFixedAngle = Math.atan2(player.y - this.y, player.x - this.x);
            G.textParticle(this.x, this.y - this.size - 30, '🔥', '#f80', 1);
            // 공격 범위 표시 이펙트 추가
            this.burstWarningEffect = {
                type: 'attackWarning',
                x: this.x,
                y: this.y,
                angle: this.burstFixedAngle,
                spreadAngle: spreadAngle,
                range: 350,
                life: warningTime,
                maxLife: warningTime,
                color: '#ff8800'
            };
            G.effects.push(this.burstWarningEffect);
        }
        
        // 경고 중 범위 업데이트 (위치만, 방향은 고정)
        if (this.attackPhase <= warningTime && this.burstWarningEffect && this.burstWarningEffect.life > 0) {
            this.burstWarningEffect.x = this.x;
            this.burstWarningEffect.y = this.y;
            // 방향은 고정 (추적 안함)
        }
        
        // 연속 발사 (경고 후 시작)
        if (this.attackPhase > warningTime && this.burstCount < totalBursts) {
            if ((this.attackPhase - warningTime) % burstInterval < 1) {
                const bulletCount = 5 + this.bossLevel * 2;
                
                // 고정된 방향으로 발사 (추적 안함)
                const fixedAngle = this.burstFixedAngle || angle;
                
                for (let i = 0; i < bulletCount; i++) {
                    const offsetAngle = fixedAngle + (i - (bulletCount - 1) / 2) * (spreadAngle / (bulletCount - 1));
                    const speed = 6 + this.bossLevel;
                    
                    G.enemyProjectiles.push({
                        x: this.x,
                        y: this.y,
                        vx: Math.cos(offsetAngle) * speed,
                        vy: Math.sin(offsetAngle) * speed,
                        damage: this.damage * 0.6,
                        life: 120,
                        isBossProjectile: true,
                        size: 10
                    });
                }
                this.burstCount++;
            }
        }
        
        if (this.attackPhase > warningTime + totalBursts * burstInterval + 20) {
            this.currentAttack = null;
            this.burstWarningEffect = null;
            this.burstWarningShown = false;
            this.burstFixedAngle = null;
            this.attackCooldown = 30 + Math.random() * 20;
        }
    }
    
    // 나선형 탄막 패턴
    doSpiralAttack(player, angle) {
        const duration = 120 + this.bossLevel * 30;
        
        if (this.attackPhase <= 2 && !this.spiralWarningShown) {
            this.spiralWarningShown = true;
            G.textParticle(this.x, this.y - this.size - 30, '🌀', '#0ff', 1);
            this.spiralAngle = 0;
        }
        
        // 나선형으로 탄막 발사
        if (this.attackPhase > 10 && this.attackPhase < duration) {
            if (this.attackPhase % 5 < 1) { // 5프레임마다 발사 (3→5로 증가)
                const arms = 2 + Math.floor(this.bossLevel / 2); // 나선 팔 개수
                const speed = 3 + this.bossLevel * 0.5;
                
                for (let i = 0; i < arms; i++) {
                    const bulletAngle = this.spiralAngle + (i / arms) * Math.PI * 2;
                    G.enemyProjectiles.push({
                        x: this.x,
                        y: this.y,
                        vx: Math.cos(bulletAngle) * speed,
                        vy: Math.sin(bulletAngle) * speed,
                        damage: this.damage * 0.4,
                        life: 180,
                        isBossProjectile: true,
                        size: 8
                    });
                }
                this.spiralAngle += 0.25; // 회전 속도 (0.2→0.25로 증가)
            }
        }
        
        if (this.attackPhase > duration + 30) {
            this.currentAttack = null;
            this.spiralWarningShown = false;
            this.attackCooldown = 40 + Math.random() * 30;
        }
    }
    
    // 부채꼴 확산 패턴
    doSpreadAttack(player, angle) {
        const waves = 3 + this.bossLevel;
        const waveInterval = 35; // 웨이브 간격 (25→35로 증가)
        const spreadAngle = Math.PI / 2; // 90도 범위 (144도에서 축소)
        const warningTime = 40; // 경고 시간 (약 0.67초)
        
        // 첫 프레임에 경고 이펙트 생성 (범위 체크로 변경)
        if (this.attackPhase <= 2 && !this.spreadWarningShown) {
            this.spreadWarningShown = true;
            // 발사 방향 고정 (경고 시점의 플레이어 위치로)
            this.spreadFixedAngle = Math.atan2(player.y - this.y, player.x - this.x);
            G.textParticle(this.x, this.y - this.size - 30, '💥', '#f0f', 1);
            // 공격 범위 표시 이펙트 추가
            this.spreadWarningEffect = {
                type: 'attackWarning',
                x: this.x,
                y: this.y,
                angle: this.spreadFixedAngle,
                spreadAngle: spreadAngle,
                range: 400,
                life: warningTime,
                maxLife: warningTime,
                color: '#ff00ff'
            };
            G.effects.push(this.spreadWarningEffect);
        }
        
        // 경고 중 범위 업데이트 (위치만, 방향은 고정)
        if (this.attackPhase <= warningTime && this.spreadWarningEffect && this.spreadWarningEffect.life > 0) {
            this.spreadWarningEffect.x = this.x;
            this.spreadWarningEffect.y = this.y;
            // 방향은 고정 (추적 안함)
        }
        
        // 여러 번 확산 발사 (경고 후 시작)
        if (this.attackPhase > warningTime) {
            const waveNum = Math.floor((this.attackPhase - warningTime) / waveInterval);
            const wavePhase = (this.attackPhase - warningTime) % waveInterval;
            
            if (waveNum < waves && wavePhase < 1) {
                const bulletCount = 12 + this.bossLevel * 3;
                // 고정된 방향으로 발사 (추적 안함)
                const fixedAngle = this.spreadFixedAngle || angle;
                
                for (let i = 0; i < bulletCount; i++) {
                    const offsetAngle = fixedAngle + (i - (bulletCount - 1) / 2) * (spreadAngle / (bulletCount - 1));
                    // 속도에 약간의 랜덤성 추가
                    const speed = 4 + this.bossLevel * 0.5 + Math.random() * 2;
                    
                    G.enemyProjectiles.push({
                        x: this.x,
                        y: this.y,
                        vx: Math.cos(offsetAngle) * speed,
                        vy: Math.sin(offsetAngle) * speed,
                        damage: this.damage * 0.5,
                        life: 150,
                        isBossProjectile: true,
                        size: 9
                    });
                }
            }
        }
        
        if (this.attackPhase > warningTime + waves * waveInterval + 30) {
            this.currentAttack = null;
            this.spreadWarningEffect = null;
            this.spreadWarningShown = false;
            this.spreadFixedAngle = null;
            this.attackCooldown = 35 + Math.random() * 25;
        }
    }
    
    // 예고 레이저 패턴 (방향 표시 후 집중 탄막)
    doLaserAttack(player, angle) {
        const warningDuration = 60; // 경고 표시 시간 (1초)
        const fireDelay = 70; // 발사 시작 시간
        const fireDuration = 40; // 발사 지속 시간
        
        // laserAngle 초기화 확인 (안전 장치)
        if (this.laserAngle === undefined || this.laserAngle === null || isNaN(this.laserAngle)) {
            this.laserAngle = Math.atan2(player.y - this.y, player.x - this.x);
        }
        
        // 첫 프레임에 경고 이펙트 생성 (범위 체크로 변경)
        if (this.attackPhase <= 2 && !this.laserWarningShown) {
            this.laserWarningShown = true;
            G.textParticle(this.x, this.y - this.size - 30, '⚡', '#f00', 1.5);
            // 경고 이펙트 추가
            this.laserWarningEffect = {
                type: 'laserWarning',
                x: this.x,
                y: this.y,
                angle: this.laserAngle,
                life: warningDuration,
                maxLife: warningDuration
            };
            G.effects.push(this.laserWarningEffect);
        }
        
        // 경고 중에는 보스가 플레이어 방향으로 천천히 조준 조정
        if (this.attackPhase < warningDuration) {
            const targetAngle = Math.atan2(player.y - this.y, player.x - this.x);
            // 부드러운 추적 (빠르게 움직이면 피할 수 있음)
            const angleDiff = targetAngle - this.laserAngle;
            // 각도 차이를 -PI ~ PI 범위로 정규화
            const normalizedDiff = Math.atan2(Math.sin(angleDiff), Math.cos(angleDiff));
            this.laserAngle += normalizedDiff * 0.03; // 천천히 추적
            
            // 경고 이펙트 위치와 각도 업데이트 (이펙트가 아직 존재하는 경우만)
            if (this.laserWarningEffect && this.laserWarningEffect.life > 0) {
                this.laserWarningEffect.x = this.x;
                this.laserWarningEffect.y = this.y;
                this.laserWarningEffect.angle = this.laserAngle;
            }
        }
        
        // 탄막 발사 시작
        if (this.attackPhase >= fireDelay && this.attackPhase < fireDelay + fireDuration) {
            // 4프레임마다 탄막 발사
            if ((this.attackPhase - fireDelay) % 4 < 1) {
                const bulletCount = 8 + this.bossLevel * 2; // 한 번에 발사하는 탄막 수
                const spreadAngle = Math.PI / 8; // 좁은 범위 (22.5도)
                const speed = 7 + this.bossLevel;
                
                for (let i = 0; i < bulletCount; i++) {
                    // 좁은 범위 내에서 약간의 퍼짐
                    const offsetAngle = this.laserAngle + (Math.random() - 0.5) * spreadAngle;
                    // 속도에도 약간의 변화
                    const bulletSpeed = speed + Math.random() * 2;
                    
                    G.enemyProjectiles.push({
                        x: this.x + Math.cos(this.laserAngle) * 30,
                        y: this.y + Math.sin(this.laserAngle) * 30,
                        vx: Math.cos(offsetAngle) * bulletSpeed,
                        vy: Math.sin(offsetAngle) * bulletSpeed,
                        damage: this.damage * 0.5,
                        life: 120,
                        isBossProjectile: true,
                        size: 8,
                        isLaserBullet: true
                    });
                }
            }
        }
        
        if (this.attackPhase > fireDelay + fireDuration + 30) {
            this.currentAttack = null;
            this.laserWarningEffect = null; // 참조 정리
            this.laserWarningShown = false;
            this.attackCooldown = 50 + Math.random() * 30;
        }
    }
    
    draw() {
        ctx.save();
        ctx.translate(this.x, this.y);
        
        this.animPhase += 0.05;
        const pulse = Math.sin(this.animPhase) * 0.1 + 1;
        const breathe = Math.sin(this.animPhase * 0.5) * 3;
        const eyeGlow = Math.sin(this.animPhase * 2) * 0.3 + 0.7;
        
        // 돌진 중일 때 빨간 잔상 효과
        if (this.isCharging) {
            ctx.globalAlpha = 0.3;
            ctx.fillStyle = '#f00';
            ctx.beginPath();
            ctx.arc(0, 0, this.size * 1.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
        }
        
        // 체력바
        ctx.fillStyle = '#222';
        ctx.fillRect(-this.size - 5, -this.size - 25, this.size * 2 + 10, 14);
        ctx.strokeStyle = '#f00';
        ctx.lineWidth = 2;
        ctx.strokeRect(-this.size - 5, -this.size - 25, this.size * 2 + 10, 14);
        
        const hpRatio = this.hp / this.maxHp;
        const hpGradient = ctx.createLinearGradient(-this.size, 0, this.size, 0);
        hpGradient.addColorStop(0, '#ff0');
        hpGradient.addColorStop(0.5, '#f80');
        hpGradient.addColorStop(1, '#f00');
        ctx.fillStyle = hpGradient;
        ctx.fillRect(-this.size - 2, -this.size - 22, (this.size * 2 + 4) * hpRatio, 8);
        
        // BOSS 텍스트
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 10px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('BOSS', 0, -this.size - 30);
        
        const scale = this.size / 20;
        const p = 3 * scale;
        
        // 아우라 효과
        ctx.shadowBlur = 40 * pulse;
        ctx.shadowColor = this.bossLevel >= 2 ? '#f0f' : '#f00';
        
        // 날개/망토
        if (this.bossLevel >= 1) {
            ctx.fillStyle = 'rgba(100, 0, 50, 0.7)';
            ctx.beginPath();
            ctx.moveTo(-3*p, -3*p);
            ctx.lineTo(-7*p - breathe, -6*p);
            ctx.lineTo(-6*p, 0);
            ctx.lineTo(-3*p, 4*p);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(3*p, -3*p);
            ctx.lineTo(7*p + breathe, -6*p);
            ctx.lineTo(6*p, 0);
            ctx.lineTo(3*p, 4*p);
            ctx.closePath();
            ctx.fill();
        }
        
        // 몸통
        const bodyGradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 4*p);
        bodyGradient.addColorStop(0, '#f66');
        bodyGradient.addColorStop(0.5, '#c00');
        bodyGradient.addColorStop(1, '#600');
        ctx.fillStyle = bodyGradient;
        ctx.fillRect(-3*p, -4*p + breathe, 6*p, 9*p);
        
        // 갑옷 장식
        ctx.fillStyle = '#444';
        ctx.fillRect(-2.5*p, -3*p + breathe, 5*p, 1*p);
        ctx.fillRect(-2.5*p, -1*p + breathe, 5*p, 0.5*p);
        ctx.fillRect(-2.5*p, 1*p + breathe, 5*p, 0.5*p);
        
        // 어깨 갑옷
        ctx.fillStyle = '#555';
        ctx.shadowBlur = 10;
        ctx.shadowColor = '#f00';
        ctx.beginPath();
        ctx.arc(-3.5*p, -2*p + breathe, 1.5*p, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(3.5*p, -2*p + breathe, 1.5*p, 0, Math.PI * 2);
        ctx.fill();
        
        // 어깨 스파이크
        ctx.fillStyle = '#888';
        ctx.beginPath();
        ctx.moveTo(-3.5*p, -3.5*p + breathe);
        ctx.lineTo(-4.2*p, -5*p + breathe);
        ctx.lineTo(-2.8*p, -3.5*p + breathe);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(3.5*p, -3.5*p + breathe);
        ctx.lineTo(4.2*p, -5*p + breathe);
        ctx.lineTo(2.8*p, -3.5*p + breathe);
        ctx.closePath();
        ctx.fill();
        
        // 뿔
        const hornGradient = ctx.createLinearGradient(0, -7*p, 0, -4*p);
        hornGradient.addColorStop(0, '#ffd700');
        hornGradient.addColorStop(1, '#8b0000');
        ctx.fillStyle = hornGradient;
        ctx.shadowBlur = 15;
        ctx.shadowColor = '#ff0';
        
        ctx.beginPath();
        ctx.moveTo(-1.5*p, -4*p + breathe);
        ctx.lineTo(-3*p, -9*p + breathe);
        ctx.lineTo(-0.5*p, -4*p + breathe);
        ctx.closePath();
        ctx.fill();
        
        ctx.beginPath();
        ctx.moveTo(1.5*p, -4*p + breathe);
        ctx.lineTo(3*p, -9*p + breathe);
        ctx.lineTo(0.5*p, -4*p + breathe);
        ctx.closePath();
        ctx.fill();
        
        // 머리
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#c00';
        ctx.fillRect(-2*p, -4*p + breathe, 4*p, 3*p);
        
        // 이마 장식
        ctx.fillStyle = '#ffd700';
        ctx.beginPath();
        ctx.moveTo(0, -4*p + breathe);
        ctx.lineTo(-0.8*p, -3*p + breathe);
        ctx.lineTo(0, -2.5*p + breathe);
        ctx.lineTo(0.8*p, -3*p + breathe);
        ctx.closePath();
        ctx.fill();
        
        // 눈
        ctx.shadowBlur = 20 * eyeGlow;
        ctx.shadowColor = '#ff0';
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(-1*p, -2.5*p + breathe, 0.7*p, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(1*p, -2.5*p + breathe, 0.7*p, 0, Math.PI * 2);
        ctx.fill();
        
        // 눈동자
        const eyeMove = Math.sin(this.animPhase * 0.3) * 0.2*p;
        ctx.fillStyle = '#f00';
        ctx.shadowColor = '#f00';
        ctx.beginPath();
        ctx.arc(-1*p + eyeMove, -2.5*p + breathe, 0.4*p, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(1*p + eyeMove, -2.5*p + breathe, 0.4*p, 0, Math.PI * 2);
        ctx.fill();
        
        // 입
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#300';
        ctx.fillRect(-1.5*p, -1.3*p + breathe, 3*p, 1*p);
        ctx.fillStyle = '#fff';
        for (let i = 0; i < 4; i++) {
            ctx.beginPath();
            ctx.moveTo(-1.2*p + i * 0.8*p, -1.3*p + breathe);
            ctx.lineTo(-0.8*p + i * 0.8*p, -0.5*p + breathe);
            ctx.lineTo(-0.4*p + i * 0.8*p, -1.3*p + breathe);
            ctx.closePath();
            ctx.fill();
        }
        
        // 다리
        ctx.fillStyle = '#500';
        const legMove = Math.sin(this.animPhase * 2) * p * 0.5;
        ctx.fillRect(-2*p, 5*p, 1.5*p, 3*p - legMove);
        ctx.fillRect(0.5*p, 5*p, 1.5*p, 3*p + legMove);
        
        // 발
        ctx.fillStyle = '#444';
        ctx.fillRect(-2.3*p, 7.5*p - legMove, 2*p, 1*p);
        ctx.fillRect(0.3*p, 7.5*p + legMove, 2*p, 1*p);
        
        // 레벨 2+ 보스: 화염 아우라
        if (this.bossLevel >= 2) {
            ctx.globalAlpha = 0.3 + Math.sin(this.animPhase * 3) * 0.1;
            for (let i = 0; i < 8; i++) {
                const angle = (i / 8) * Math.PI * 2 + this.animPhase;
                const flameX = Math.cos(angle) * 5*p;
                const flameY = Math.sin(angle) * 5*p;
                ctx.fillStyle = i % 2 === 0 ? '#f80' : '#ff0';
                ctx.beginPath();
                ctx.arc(flameX, flameY, p, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        }
        
        ctx.restore();
    }
}

window.__mxDrawProjectile=function(ctx,p){
        ctx.save();
        
        if (p.isArrow) {
            // 궁수(ranger) 화살 — 날렵한 화살 모양
            ctx.translate(p.x, p.y);
            ctx.rotate(p.angle);
            
            // 화살 몸통 (나무)
            ctx.fillStyle = '#8B4513';  // 원본 색상
            ctx.fillRect(-16, -1.5, 24, 3);
            
            // 화살촉 (금속)
            ctx.fillStyle = '#D0D0D0';
            ctx.beginPath();
            ctx.moveTo(8, 0);
            ctx.lineTo(2, -4);
            ctx.lineTo(2, 4);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = '#aaa';
            ctx.lineWidth = 0.5;
            ctx.stroke();
            
            // 깃털 (초록)
            ctx.fillStyle = '#5dc75d';
            ctx.beginPath();
            ctx.moveTo(-14, 0);
            ctx.lineTo(-18, -3.5);
            ctx.lineTo(-14, -1.5);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(-14, 0);
            ctx.lineTo(-18, 3.5);
            ctx.lineTo(-14, 1.5);
            ctx.closePath();
            ctx.fill();
            
            // 화살 광택선
            ctx.strokeStyle = 'rgba(255,240,200,0.6)';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(-12, -0.5);
            ctx.lineTo(5, -0.5);
            ctx.stroke();
        } else {
            // 마법사(mage) 마법탄 — 하늘색 빛나는 구슬 (원본 색상 유지 + 품질 개선)
            // 꼬리 잔상
            ctx.globalAlpha = 0.2;
            ctx.fillStyle = '#0ff';
            ctx.beginPath();
            ctx.arc(p.x - Math.cos(p.angle) * 10, p.y - Math.sin(p.angle) * 10, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 0.1;
            ctx.beginPath();
            ctx.arc(p.x - Math.cos(p.angle) * 18, p.y - Math.sin(p.angle) * 18, 2.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            // 메인 구슬
            ctx.shadowBlur = 18;
            ctx.shadowColor = '#0ff';
            ctx.fillStyle = '#0ff';
            ctx.beginPath();
            ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
            ctx.fill();
            // 하이라이트
            ctx.shadowBlur = 0;
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(p.x - 2, p.y - 2, 3, 0, Math.PI * 2);
            ctx.fill();
        }
        
        ctx.restore();
};
window.__mxDrawSlash=function(ctx,s){
                ctx.save();
                ctx.globalAlpha = s.opacity;
                ctx.translate(s.x, s.y);
                ctx.rotate(s.angle);
                
                if (s.isHammer) {
                    // 망치 타격 효과
                    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 70);
                    gradient.addColorStop(0, 'rgba(255,215,0,0.8)');
                    gradient.addColorStop(0.5, 'rgba(255,165,0,0.4)');
                    gradient.addColorStop(1, 'transparent');
                    
                    ctx.fillStyle = gradient;
                    ctx.beginPath();
                    ctx.arc(0, 0, 70, 0, Math.PI * 2);
                    ctx.fill();
                    
                    // 충격파 링
                    ctx.strokeStyle = 'rgba(255,215,0,0.9)';
                    ctx.lineWidth = 6;
                    ctx.beginPath();
                    ctx.arc(0, 0, 50 * (1 - s.life / 20), 0, Math.PI * 2);
                    ctx.stroke();
                    
                    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.arc(0, 0, 40 * (1 - s.life / 20), 0, Math.PI * 2);
                    ctx.stroke();
                } else {
                    // 전사/발키리 베기 효과 — 대각선 직선 베기
                    const len = 55;
                    const fade = s.opacity;
                    // 메인 베기선
                    const g1 = ctx.createLinearGradient(-len, -len*0.3, len, len*0.3);
                    g1.addColorStop(0, 'transparent');
                    g1.addColorStop(0.3, s.color);
                    g1.addColorStop(0.7, s.color);
                    g1.addColorStop(1, 'transparent');
                    ctx.strokeStyle = g1;
                    ctx.lineWidth = 7;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.moveTo(-len, -len*0.3);
                    ctx.lineTo(len, len*0.3);
                    ctx.stroke();
                    // 빛 하이라이트
                    const g2 = ctx.createLinearGradient(-len*0.6, -len*0.2, len*0.6, len*0.2);
                    g2.addColorStop(0, 'transparent');
                    g2.addColorStop(0.5, 'rgba(255,255,255,0.85)');
                    g2.addColorStop(1, 'transparent');
                    ctx.strokeStyle = g2;
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.moveTo(-len*0.6, -len*0.2);
                    ctx.lineTo(len*0.6, len*0.2);
                    ctx.stroke();
                }
                
                ctx.restore();
};
class Projectile {
    constructor(x, y, angle, owner, isArrow = false) {
        this.x = x;
        this.y = y;
        this.angle = angle;
        this.vx = Math.cos(angle) * 10;
        this.vy = Math.sin(angle) * 10;
        this.owner = owner;
        this.damage = owner.damage;
        this.pierce = owner.pierce;
        this.hit = new Set();
        this.isArrow = isArrow;
    }
    
    update() {
        this.x += this.vx * gameSpeedMultiplier;
        this.y += this.vy * gameSpeedMultiplier;
        
        if (Math.abs(this.x - this.owner.x) > 400 || Math.abs(this.y - this.owner.y) > 400) {
            return false;
        }
        
        // 장애물 충돌 검사
        for (let obs of G.obstacles) {
            const obstDist = Math.hypot(this.x - obs.x, this.y - obs.y);
            if (obstDist < obs.size) {
                return false; // 투사체 소멸
            }
        }
        
        for (let e of G.enemies) {
            if (!this.hit.has(e) && Math.hypot(e.x - this.x, e.y - this.y) < e.size + 8) {
                this.owner.dealDamage(e, this.damage);
                this.hit.add(e);
                if (this.pierce <= 0) return false;
                this.pierce--;
            }
        }
        
        return true;
    }
    
    draw() { window.__mxDrawProjectile(ctx,this);
    }
}



 return {G,Player,Enemy,Boss,Pet,PetProjectile,Projectile,CHAR_DESIGNS,random:Math.random};
}
