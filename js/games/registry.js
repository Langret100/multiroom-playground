(function(){
  // Game registry. Room creation cards and the in-room help panel both read this metadata.
  const GAME_REGISTRY = [
{"id": "random", "name": "랜덤 생성", "category": "미스터리 · 무작위", "type": "random", "badgeClass": "coop", "maxClients": 8, "cardImage": "assets/images/game_cards/random.webp?v=20261005", "lobbyDesc": "방 생성 시 게임이 무작위로 정해집니다. 해당 게임의 최대 인원으로 생성하며 시작 전에는 게임을 공개하지 않습니다.", "descLines": ["게임은 방 생성 시 결정됩니다.", "게임 정보는 ?로 표시되며 조작법과 선택 옵션만 볼 수 있습니다."], "pcHint": "방에서 선택된 게임의 조작법을 확인하세요.", "mobileHint": "방에서 선택된 게임의 조작법을 확인하세요."},
    {
      id:'bloomshot', name:'블룸샷', category:'턴제 · 포격', type:'coop', badgeClass:'coop', maxClients:8,
      embedPath:'games/bloomshot/index.html?v=20261216-latency5', cardImage:'games/bloomshot/assets/card-bloomshot.webp?v=1',
      lobbyDesc:'귀여운 정령 대포로 겨루는 최대 8인 턴제 포격전. 각도·바람·지형 파괴를 읽고 끝까지 살아남으세요.',
      descLines:['30초 턴 안에 이동하고 각도·파워를 맞춰 일반탄과 특수탄을 발사하세요.','폭발로 발판이 부서지고 낙하산 보급이 내려옵니다. 2연발·파워·회복 아이템을 적절히 활용하세요.','정령 8종마다 체력, 이동력, 탄 모양, 특수탄, 연출이 다르며 혼자 시작하면 CPU와 연습합니다.'],
      pcHint:'PC: ←→ 이동 · ↑↓ 각도 · A/D 파워 · Space 누르고 놓기 발사 · J 점프 · 1/2/3 아이템',
      mobileHint:'모바일: 이동 버튼 · 점프 · 각도/파워 슬라이더 · 탄 선택 후 발사',
      pcControls:[['← →','이동 / 방향'],['↑ ↓','각도'],['A D','파워'],['SPACE','길게 누른 뒤 놓아 발사'],['J','점프'],['1 2 3','아이템'],['드래그 / Q E','화면 이동']],
      mobileControls:[['◀ ▶','이동 / 방향'],['점프','점프'],['슬라이더','각도 / 파워'],['발사','현재 탄 발사']]
    },
    {
      id:'starpaint', name:'스타페인트', category:'액션 · 점령', type:'coop', badgeClass:'coop', maxClients:8,
      embedPath:'games/starpaint/index.html?v=20261218-skin2', cardImage:'assets/images/game_cards/starpaint.webp',
      lobbyDesc:'최대 8명이 말랑한 별빛 블록을 뛰어다니며 자기 색으로 칠하고 아이템으로 상대를 밀쳐내는 점령전.',
      descLines:['3개의 60초 라운드 동안 더 많은 블록을 자기 색으로 칠하세요.','1~4인은 기본 맵, 5~8인은 확장 맵에서 시작하며 10초마다 인원수에 맞춰 아이템이 보급됩니다.','아이템으로 상대를 밀치거나 바닥을 부수세요. 빙결 아이템은 X를 짧게 누르면 바로 앞에 던집니다. 3라운드에는 보스가 등장합니다.'],
      pcHint:'PC: ←→ 이동 · Z 점프 · X 액션 · 폭탄/로켓/대포는 X 길게 조준(↑↓ 각도) · C 아이템 교체',
      mobileHint:'모바일: 조이스틱 이동 · 점프/액션/교체 · 폭탄/로켓/대포는 액션 길게 누르고 위아래 드래그해 조준',
      pcControls:[['← →','이동'],['Z','점프'],['X','액션 · 짧게 즉시 사용 / 길게 조준'],['↑ ↓','조준 중 발사 각도'],['C','아이템 1↔2 교체']],
      mobileControls:[['왼쪽 터치','조이스틱 이동'],['점프','점프'],['액션','짧게 즉시 사용 / 길게 조준'],['위·아래 드래그','조준 각도'],['교체','아이템 1↔2 교체']]
    },
    {
      id:'malrang', name:'말랑 라이프', category:'퍼즐 · 대전', type:'coop', badgeClass:'coop', maxClients:5,
      embedPath:'games/malrang/index.html?v=20261216-authority-controlqa27', cardImage:'assets/images/game_cards/malrang.webp?v=1',
      lobbyDesc:'2~5인: 좌측 상단에 표시된 내 색만 드래그해 6개를 먼저 합체하면 승리! 일반·하드는 방에서 선택하고, 혼자서는 보스에 도전합니다.',
      descLines:['온라인 2~5인: 시작 3초간 내 큐브 위에 화살표와 닉네임이 표시됩니다. 좌측 상단에서 내 색과 합체 블록 수를 확인하고, 목표는 내 색 블록 6개를 모두 하나로 합치는 것입니다. 먼저 완성하면 승리합니다. 2개 이상 합쳐진 내 말랑이를 빠르게 5번 누르면 낱개로 흩어집니다.','일반: 시간 제한 없음. 하드: 가속 20% 증가, 회전 톱니에 닿으면 분해·5초 뒤 재생성, 3분 제한.','싱글: 6개 합체 시 보스 등장, 보스 조각까지 12개를 합치면 성공. 온라인에는 보스가 없습니다.'],
      pcHint:'PC: 내 색을 마우스로 잡아 드래그 · 놓으면 해제 · 2개 이상 뭉친 내 말랑이 5연타 또는 벽 충돌로 분리',
      mobileHint:'모바일: 내 색을 손가락으로 터치 드래그 · 떼면 해제 · 2개 이상 뭉친 내 말랑이 5연타 또는 벽 충돌로 분리',
      pcControls:[['드래그','내 색 낱개 흡수'],['놓기','잡기 해제'],['5연타','합체된 내 말랑이 분리']], mobileControls:[['터치','내 색 드래그'],['떼기','잡기 해제'],['5회 빠른 터치','합체된 내 말랑이 분리']]
    },
    {
      id:'stackga', name:'블록쌓기', category:'퍼즐 · 대전', type:'duel', badgeClass:'tetris', maxClients:2,
      embedPath:'games/stackga/index.html?v=20261212-audit-v8', cardImage:'assets/images/game_cards/stackga.webp?v=20260831-cards7',
      lobbyDesc:'떨어지는 블록으로 줄을 만들고 상대보다 오래 버티는 1:1 퍼즐 대전.',
      descLines:['블록으로 줄을 맞추면 사라집니다.','두 줄 이상 지우면 상대에게 한 줄 추가합니다.'],
      pcHint:'PC: ←→ 이동 · ↓ 빠른 하강 · ↑ 회전 · Space 즉시 낙하 · P 일시정지',
      mobileHint:'모바일: 좌우 스와이프 이동 · 아래 스와이프 하강 · 탭/버튼으로 회전·낙하',
      pcControls:[['← →','이동'],['↓','빠른 하강'],['↑','회전'],['SPACE','즉시 낙하'],['P','일시정지']],
      mobileControls:[['↔','좌우 스와이프'],['↓','아래 스와이프'],['↻','회전'],['⇩','즉시 낙하']]
    },
    {
      id:'suika', name:'도형게임', category:'퍼즐 · 대전', type:'duel', badgeClass:'suika', maxClients:2,
      embedPath:'games/suika/index.html?v=20261212-audit-v7', cardImage:'assets/images/game_cards/suika.webp?v=20260831-cards7',
      lobbyDesc:'같은 도형을 합쳐 더 큰 도형을 만들고 연쇄 합체로 상대를 압박하는 대전 퍼즐.',
      descLines:['같은 도형 두 개를 합쳐 다음 도형이 됩니다.','연속으로 도형을 합치면 상대에게 돌을 뿌립니다.'],
      pcHint:'PC: 마우스로 위치를 잡고 클릭/놓기로 도형을 떨어뜨립니다.',
      mobileHint:'모바일: 손가락으로 좌우 위치를 잡고 화면에서 손을 떼어 떨어뜨립니다.',
      pcControls:[['🖱','좌우 위치 조절'],['CLICK','도형 떨어뜨리기']],
      mobileControls:[['☝','드래그로 위치 조절'],['↓','손 떼어 떨어뜨리기']]
    },
    {
      id:'drawanswer', name:'그림맞추기', category:'파티 · 추리', type:'coop', badgeClass:'coop', maxClients:4,
      embedPath:'games/drawanswer/index.html?v=20261217-rules1', cardImage:'assets/images/game_cards/drawanswer.webp?v=20260831-cards7',
      lobbyDesc:'한 명이 제시어를 그림으로 표현하고 나머지가 채팅으로 정답을 맞히는 파티 게임.',
      descLines:['그리는 사람만 제시어를 보고 그림으로 표현합니다.','나머지는 채팅으로 맞추기! 2연속 정답 또는 5문제 최다정답 승리'],
      pcHint:'PC: 마우스로 그리기 · 색/지우개 선택 · 채팅 입력 후 Enter',
      mobileHint:'모바일: 손가락으로 그리기 · 도구 버튼 선택 · 채팅으로 정답 입력',
      pcControls:[['🖱','그림 그리기'],['COLOR','색/지우개'],['ENTER','정답 전송']],
      mobileControls:[['☝','손가락으로 그리기'],['🎨','색/지우개'],['💬','정답 입력']]
    },
    {
      id:'togester', name:'투게스터', category:'협동 · 퍼즐', type:'coop', badgeClass:'coop', maxClients:4,
      embedPath:'games/togester/index.html?v=20261216-authority-controlqa27', cardImage:'assets/images/game_cards/togester.webp?v=20260831-cards7',
      lobbyDesc:'함정과 퍼즐을 함께 풀고 아이템을 활용해 20개 스테이지의 깃발까지 도달하는 협동 액션.',
      descLines:['둘이 힘을 합쳐 퍼즐을 풀고 탈출하세요.','버튼을 밟고 박스를 밀어 문을 여는 협동 플랫폼!'],
      pcHint:'PC: ←→ 이동 · Z 점프 · 가까이서 상자 밀기 · 아이템 버튼으로 사용',
      mobileHint:'모바일: 좌/우 이동 버튼 · 점프 버튼 · 아이템 버튼으로 사용',
      pcControls:[['← →','이동'],['Z','점프'],['몸으로','상자 밀기'],['ITEM','아이템 사용']],
      mobileControls:[['◀ ▶','이동'],['↑','점프'],['🎒','아이템 사용']]
    },
    {
      id:'suhaktokki', name:'수학토끼', category:'학습 · 추리', type:'coop', badgeClass:'coop', maxClients:8,
      embedPath:'games/suhaktokki/embed.html?v=20261216-authority-controlqa27', cardImage:'assets/images/game_cards/suhaktokki.webp?v=20260831-cards7',
      lobbyDesc:'수학 미션을 해결해 물을 막고 선생토끼를 피해 제한시간 안에 팀 목표를 완수하는 협동 추리.',
      descLines:['토끼굴에서 미션을 풀어 동굴에 물이 차지 않도록 막으세요.','선생토끼(술래)를 피해 제한시간 내 협동하고 숨어있는 술래를 찾아내자!'],
      pcHint:'PC: 마우스 클릭/드래그 이동 · X 조작 · Q 물막기 · F 강제미션',
      mobileHint:'모바일: 왼쪽 조이스틱 이동 · 오른쪽 조작 버튼 · 선생토끼는 검은당근 버튼',
      pcControls:[['🖱','클릭/드래그 이동'],['X','상호작용'],['Q','물막기'],['F','강제미션']],
      mobileControls:[['◉','조이스틱 이동'],['✋','조작'],['🥕','검은당근(술래)']]
    },
    {
      id:'mathexplorer', name:'수학 탐험대', category:'학습 · 액션 RPG', type:'coop', badgeClass:'coop', maxClients:4,
      embedPath:'games/mathexplorer/index.html?v=20261217-px1', cardImage:'assets/images/game_cards/mathexplorer.webp?v=20260831-cards7',
      lobbyDesc:'수학 문제를 풀고 몬스터를 쓰러뜨리며 아이템과 레벨업 효과로 함께 성장하는 협동 RPG.',
      descLines:['수학 문제를 풀며 몬스터를 물리치는 협동 RPG!','캐릭터 선택 후 라운드를 함께 버티고 성장하세요.'],
      pcHint:'PC: 키보드/마우스로 이동·공격 · 문제/보상은 화면 버튼으로 선택',
      mobileHint:'모바일: 가상 조이스틱 이동 · 공격/스킬 버튼 · 터치로 문제·업그레이드 선택',
      pcControls:[['WASD','이동'],['🖱','공격/선택'],['KEY','스킬']],
      mobileControls:[['◉','조이스틱 이동'],['⚔','공격'],['✨','스킬'],['☝','문제/보상 선택']]
    },
    {
      id:'backrooms3d', name:'백룸3d', category:'공포 · 탐험', type:'coop', badgeClass:'coop', maxClients:8,
      embedPath:'games/backrooms3d/embed.html?v=20261218-br1', cardImage:'assets/images/game_cards/backrooms3d.webp?v=20260831-cards7',
      lobbyDesc:'미로를 탐색해 열쇠를 모으고 잠금을 풀어 탈출하는 3D 협동 공포 게임.',
      descLines:['토끼는 열쇠를 모아 탈출문의 잠금 3개를 풀고 탈출하세요.','2명 이상이면 무작위 1명이 괴물! 12시 방향 방에 갇혔다가 10초 후 출발합니다.'],
      pcHint:'PC: WASD 이동 · Shift 질주 · E 상호작용 · Enter 채팅',
      mobileHint:'모바일: 조이스틱 이동 · E/조작 버튼으로 상호작용 · 질주 버튼',
      pcControls:[['WASD','이동'],['SHIFT','질주'],['E','상호작용'],['ENTER','채팅']],
      mobileControls:[['◉','조이스틱 이동'],['E','상호작용'],['≫','질주']]
    },
    {
      id:'snaketail', name:'꼬리잡기', category:'액션 · 생존', type:'coop', badgeClass:'snake', maxClients:8,
      embedPath:'games/snaketail/index.html?v=20261216-authority-budgetqa29', cardImage:'assets/images/game_cards/snaketail.webp?v=20260831-cards7',
      lobbyDesc:'먹이를 먹어 몸집을 키우고 다른 꼬리를 피하거나 노리며 최후까지 살아남는 생존전.',
      descLines:['금색 화살표를 따라 수식 4개를 모으면 성장 보너스!','3분 동안 작은 뱀을 추격하고 살아남은 뱀 중 가장 크게 성장하면 승리!'],
      pcHint:'PC: 마우스 포인터 방향으로 회전 이동 · 화면 버튼으로 보조 조작',
      mobileHint:'모바일: 화면을 누른 방향으로 부드럽게 회전 이동',
      pcControls:[['🖱','포인터 방향으로 회전'],['HOLD','방향 유지']],
      mobileControls:[['☝','가고 싶은 방향 터치'],['↻','터치 방향으로 회전']]
    },
    {
      id:'soccer', name:'수학축구', category:'스포츠 · 수학', type:'coop', badgeClass:'coop', maxClients:8,
      embedPath:'games/soccer/index.html?v=20261216-authority-controlqa27', cardImage:'assets/images/game_cards/soccer.webp?v=20260831-cards7',
      lobbyDesc:'문제를 풀어 선공을 정하고 팀원과 패스·슛·태클로 더 많은 골을 노리는 수학 스포츠.',
      descLines:['문제를 풀어 선공을 정하고, 2분 동안 더 많은 골을 넣으면 승리!','이동 · 킥(길게 누르면 강슛) · 태클을 사용하세요.','득점 후 중앙에서 중립 공으로 바로 재개합니다.'],
      pcHint:'PC: WASD/방향키 이동 · Z/Space 길게 강슛 · X 헤딩 · C/Shift 태클',
      mobileHint:'모바일: 왼쪽 조이스틱 이동 · 킥 버튼 길게 강슛 · 헤딩/태클 버튼',
      pcControls:[['WASD','이동'],['Z / SPACE','킥·강슛'],['X','헤딩'],['C / SHIFT','태클']],
      mobileControls:[['◉','조이스틱 이동'],['⚽','킥·강슛'],['↑','헤딩'],['💨','태클']]
    },
    {
      id:'geumchikeo', name:'금칙어 게임', category:'파티 · 언어', type:'coop', badgeClass:'coop', maxClients:4,
      embedPath:'games/geumchikeo/index.html?v=20261212-party-v6', cardImage:'assets/images/game_cards/geumchikeo.webp?v=20260831-cards7',
      lobbyDesc:'자연스럽게 대화하며 상대가 자신의 금칙어를 말하게 유도하고 점수를 지키는 심리 파티 게임.',
      descLines:['내 비밀 함정 단어를 상대가 말하면 상대 -30점, 나는 +10점(최대 100).','40초마다 대화 주제 변경 · 30초 침묵 감점 · 점수와 함정 성공 횟수로 승부!'],
      pcHint:'PC: 이동키로 캐릭터 이동 · 채팅 입력 후 Enter 또는 전송 버튼',
      mobileHint:'모바일: 조이스틱으로 이동 · 채팅 패널에서 입력/전송',
      pcControls:[['WASD','이동'],['ENTER','채팅 전송'],['💬','대화 유도']],
      mobileControls:[['◉','조이스틱 이동'],['💬','채팅 입력'],['SEND','전송']]
    },
    {
      id:'waterblast', name:'슬라임 아레나', category:'액션 · 대전', type:'coop', badgeClass:'coop', maxClients:4,
      embedPath:'games/waterblast/index.html?v=20261217-rules2', cardImage:'assets/images/game_cards/waterblast-v7.webp',
      lobbyDesc:'최대 4명이 넓어진 정원에서 슬라임을 설치하고 밀며, 색색의 물줄기를 피해 겨루는 아케이드 대전.',
      descLines:['Z로 설치, X로 자기 슬라임을 바라보는 방향으로 1칸 밉니다.','제거 포션은 최대 1개. 갇힘·탈락 직전 기절 중 C로 탈출합니다. 팀전은 아군 접촉 구조도 가능합니다.','속도·물줄기·설치 수 강화와 보호막을 활용해 생존하세요.'],
      pcHint:'PC: 방향키/WASD 이동 · Z/SPACE 설치 · X 자기 슬라임 밀기 · C 제거 포션',
      mobileHint:'모바일: 조이스틱 이동 · 설치 / 밀기 / 제거 포션 버튼',
      pcControls:[['WASD / 방향키','이동'],['Z / SPACE','슬라임 설치'],['X','자기 슬라임 밀기'],['C','제거 포션 · 최대 1개']],
      mobileControls:[['왼쪽 조이스틱','이동'],['Z · 설치 버튼','슬라임 설치'],['X · 밀기 버튼','자기 슬라임 밀기'],['제거 포션 버튼','갇힘/기절 중 사용 · 최대 1개']]
    },
{"id": "dungeonwarden", "name": "던전 아레나", "category": "액션 · 던전", "type": "coop", "badgeClass": "coop", "maxClients": 8, "embedPath": "games/dungeonwarden/index.html?gameId=dungeonwarden&v=20261216-qa25", "cardImage": "assets/images/game_cards/dungeonwarden.webp?v=20261005", "lobbyDesc": "최대 8인 던전 액션. 방 안에서 아레나 생존전 또는 방장이 마스터가 되는 던전 모드를 선택하세요.", "descLines": ["방 안에서 아레나 모드 또는 던전 모드를 선택합니다.", "아레나 개인전/팀전: 시작 위치를 고르고 용암을 피해 생존합니다.", "던전: 방장은 던전마스터, 나머지는 모험가입니다. 장비를 모아 던전을 공략하세요."], "pcHint": "WASD 이동 · Shift 질주 · 클릭/Space 공격 · Q 특수 · E 줍기/상자 · I 장비 · M 지도", "mobileHint": "왼쪽 조이스틱 이동 · 오른쪽 공격/특수/상호작용 버튼", "pcControls": [["WASD", "이동"], ["SHIFT", "질주"], ["CLICK / SPACE", "일반 공격"], ["Q", "특수 공격"], ["E", "줍기 / 상자"], ["I / TAB", "장비"], ["M", "지도"]], "mobileControls": [["조이스틱", "이동"], ["공격", "일반 공격"], ["특수", "무기 고유 공격"], ["상호작용", "줍기 / 상자"]]},
{ id:'mathfront',name:'매스프론트',category:'3D FPS · 거점 점령',type:'coop',badgeClass:'coop',maxClients:8,embedPath:'games/mathfront/index.html?v=20261219-city5',cardImage:'games/mathfront/assets/card.webp',lobbyDesc:'최대 4 VS 4 · 3분 도심 파쿠르 FPS. 벽 타기 · 난간 오르기 · 슬라이딩으로 지름길을 만듭니다. 처치 1점 · 거점 점령 5점, 50점 선취 또는 3분 뒤 점수가 높은 팀 승리. 거점(A·B·C) 안에 들어가면 구구단 문제가 뜨고, 맞히면 점령합니다. 퇴장한 자리는 AI가 이어받습니다.',descLines:['거점(A·B·C)에 들어가 구구단 정답 → 점령 +5점 · 처치 +1점 · 50점 선취 승리','쓰러지면 30초 뒤 기지·아군 거점에서 부활, F로 문제를 풀면 즉시 부활','벽을 타고 달리면서도 사격 가능 · 자동차와 낮은 벽은 바로 넘고, 높은 벽도 올라 넘을 수 있지만 그동안 무방비','멈춰 쏘면 정확, 달리면 탄이 퍼짐 · 보급 상자(E)로 MP9·NOVA·AWP·RPG 교체'],pcHint:'게임 화면을 한 번 클릭하면 마우스 조준이 켜집니다 · Esc를 누르면 메뉴와 나가기',mobileHint:'왼쪽 스틱 이동 · 오른쪽 화면 드래그로 시점 · FIRE를 누른 채 끌면 쏘면서 조준',pcControls:[['WASD','이동'],['SHIFT','달리기'],['CTRL / C','앉기 · 달리며 누르면 슬라이드'],['SPACE','점프 · 차나 낮은 벽 앞에서 누르면 바로 넘기'],['높은 벽 앞 W + SPACE','벽 타고 오르기 (약 2초, 그동안 사격 불가 · W를 떼면 내려옴 · SPACE로 벽 차고 물러나기)'],['벽 옆에서 점프','벽 타고 달리기 (앞으로 계속 누르기, 사격 가능)'],['벽 타는 중 SPACE','벽 차고 뛰기'],['좌클릭','사격'],['우클릭 / Q','확대 조준 (Q는 켜고 끄기)'],['AWP 우클릭','스코프 1단계 → 2단계 → 해제'],['R','재장전'],['E','보급 무기 줍기'],['G / T','수류탄 던지기 / 종류 바꾸기'],['1~4','문제 답 · 사망 시 부활 위치'],['F','문제 풀고 즉시 부활'],['TAB','점수판']],mobileControls:[['왼쪽 스틱','이동'],['오른쪽 드래그','시점'],['FIRE','사격'],['조준','확대 조준 켜기/끄기 · AWP는 누를 때마다 배율 변경'],['점프','점프 · 장애물 앞에서 넘기 · 높은 벽 앞에서 오르기 · 벽 옆에서 벽 타기'],['앉기','앉기'],['장전 · 수류탄 · 획득','재장전 / 투척 / 보급']]},
    { id:'jellyrun',name:'젤리 런',category:'파티 · 장애물 레이스',type:'coop',badgeClass:'coop',maxClients:8,embedPath:'games/jellyrun/index.html?v=20261218-jr6',cardImage:'assets/images/game_cards/jellyrun.webp?v=1',lobbyDesc:'최대 8명 · 말랑한 젤리가 되어 3라운드 장애물 서바이벌. 룰렛으로 고른 레이스 맵을 달리고, 서로 붙잡아 방해하고, 구구단 문을 맞혀 통과하고, 마지막 왕관을 먼저 잡으면 우승!',descLines:['1R 젤리 레이스: 룰렛으로 맵 결정(사탕 협곡·젤리 공장·구름 정원), 정해진 인원만 결승선 통과','함정: 휘두르는 해머, 사라지는 발판, 옆바람 다리, 거꾸로 컨베이어, 점프 패드','구구단 문: 맞는 답이 적힌 문만 바닥이 있음. 틀리면 떨어짐 (7초마다 문제 바뀜)','2R 회전 발판: 돌아가는 막대를 점프로 넘고 끝까지 버티기, 떨어지면 탈락','3R 왕관 언덕: 굴러오는 공을 피해 꼭대기 왕관을 먼저 잡으면 우승','잡기: 앞 젤리를 붙잡으면 느려지고 끌려옴. 떨어질 때 누르면 발판 끝에 매달림','레이스·왕관 언덕은 떨어져도 마지막 체크포인트에서 다시 시작'],pcHint:'WASD 이동 · Space 점프 · Shift 다이브 · F/우클릭 잡기 · 마우스 시점',mobileHint:'왼쪽 스틱 이동 · 점프/다이브/잡기 버튼 · 오른쪽 드래그 시점',pcControls:[['WASD / 방향키','이동'],['SPACE','점프 (짧게 누르면 낮게)'],['SHIFT / E','다이브 (앞으로 몸날리기)'],['F / 마우스 우클릭 (누르고 있기)','잡기 · 매달리기 (점프로 기어오르기)'],['마우스','시점 (화면 클릭 시 잠금)'],['클릭','탈락 후 관전 대상 바꾸기']],mobileControls:[['왼쪽 스틱','이동'],['점프','점프 (짧게 누르면 낮게)'],['다이브','앞으로 몸날리기'],['잡기 (누르고 있기)','붙잡기 · 발판 끝 매달리기'],['오른쪽 드래그','시점']]}
  ];

  function gameById(id){ return GAME_REGISTRY.find(g => g.id === (id==='math-explorer'?'mathexplorer':id)) || null; }
  window.pickRandomGame = ()=>{const games=GAME_REGISTRY.filter(g=>g.id!=='random'&&!g.disabled);if(!games.length)throw new Error('No available games');const n=new Uint32Array(1);const limit=Math.floor(4294967296/games.length)*games.length;do{crypto.getRandomValues(n);}while(n[0]>=limit);return games[n[0]%games.length];};
  window.GAME_REGISTRY = GAME_REGISTRY;
  window.gameById = gameById;
})();

