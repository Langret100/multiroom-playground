// Existing 20-round map geometry and item definitions extracted from games/togester/index.html.
const clamp=(v,min,max)=>max<min?min:Math.max(min,Math.min(v,max));
        const TG_STAGE_W = 520;
        const TG_GROUND_Y = 2400;
        const TG_TOP_GOAL_Y = 90;

        function _lerp(a,b,t){ return a + (b-a)*t; }
        function _mulberry32(a){
            return function(){
                let t = a += 0x6D2B79F5;
                t = Math.imul(t ^ (t >>> 15), t | 1);
                t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        }
        function _rint(rng, a, b){
            a = Math.floor(a); b = Math.floor(b);
            return a + Math.floor(rng() * (b - a + 1));
        }
        function _rfloat(rng, a, b){ return a + rng() * (b - a); }
        function _pick(rng, arr){ return arr[Math.floor(rng() * arr.length)]; }

        function _addPlatform(platforms, x, y, w, h=20, color='#636e72'){
            platforms.push({ x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h), color });
        }

        function _buttonOn(platformY){
            // 버튼은 플랫폼 상단에 '올려놓는' 형태 (기존 맵과 동일한 방식)
            return Math.round(platformY - 12);
        }

        function _chunkStairs({rng, platforms, y, step, wMin, wMax}){
            // PICO PARK-like readable staircase: clear left/right roles, generous landing zones.
            const sides = [28, 292];
            let side = rng() < 0.5 ? 0 : 1;
            for (let i=0;i<3;i++){
                const w = _rint(rng, Math.max(200,wMin), Math.max(245,wMax));
                const x = sides[side] + _rint(rng, -8, 8);
                _addPlatform(platforms, clamp(x, 18, TG_STAGE_W - w - 18), y - i*step, w, 20);
                side = 1 - side;
            }
            return y - step*3;
        }

        function _chunkSpike({rng, platforms, spikes, y, step, wMin, wMax, diff}){
            // 중앙 스파이크 + 좌/우 발판
            const y1 = y - step;
            const y2 = y - step*2;
            const leftW = _rint(rng, wMin, wMax);
            const rightW = _rint(rng, wMin, wMax);
            _addPlatform(platforms, 35, y1, leftW, 20);
            _addPlatform(platforms, TG_STAGE_W - 35 - rightW, y1, rightW, 20);
            _addPlatform(platforms, 120 + _rint(rng,-25,25), y2, _rint(rng, wMin, wMax), 20);

            const spikeW = Math.round(_lerp(160, 300, diff));
            const spikeX = Math.round((TG_STAGE_W - spikeW)/2 + _rint(rng, -20, 20));
            spikes.push({ x: clamp(spikeX, 30, TG_STAGE_W - spikeW - 30), y: y1 + 18, width: spikeW, height: 40 });
            if (diff > 0.55 && rng() < 0.55){
                const spikeW2 = Math.round(_lerp(120, 260, diff));
                const spikeX2 = _rint(rng, 40, TG_STAGE_W - spikeW2 - 40);
                spikes.push({ x: spikeX2, y: y2 + 18, width: spikeW2, height: 40 });
            }
            return y - step*3;
        }

        function _chunkDoor({rng, platforms, doors, buttons, y, step, wMin, wMax, diff}){
            // 전체 폭 문 + 버튼(협동)
            const yApproach = y - step;
            const yDoor = y - step*2 + 10;
            // 접근 발판
            _addPlatform(platforms, 120, yApproach, 280, 20);
            // 문 (전체 폭)
            doors.push({ x: 0, y: yDoor, width: TG_STAGE_W, height: 30, open: false, color: '#d63031' });
            // 버튼 발판
            const btnSideLeft = rng() < 0.5;
            const btnPlatW = _rint(rng, 165, 205);
            const btnPlatX = btnSideLeft ? 35 : (TG_STAGE_W - 35 - btnPlatW);
            const btnPlatY = yApproach + 105;
            _addPlatform(platforms, btnPlatX, btnPlatY, btnPlatW, 20);
            buttons.push({ x: btnSideLeft ? 55 : (TG_STAGE_W - 55 - 70), y: _buttonOn(btnPlatY), width: 70, height: 12, pressed: false, doorId: doors.length-1, color: '#e17055' });

            // 문 위쪽 진행 발판
            const topW = _rint(rng, wMin, wMax);
            _addPlatform(platforms, 140, yDoor - 90, 240, 20);

            return y - step*3;
        }

        function _chunkBridge({rng, platforms, bridges, buttons, spikes, y, step, diff}){
            const yGap = y - step;
            _addPlatform(platforms, 35, yGap, 175, 20);
            _addPlatform(platforms, 335, yGap, 150, 20);
            bridges.push({ x: 210, y: yGap, width: 125, height: 20, color: '#00cec9', active: false });

            // 버튼은 아래쪽에
            const btnPlatY = yGap + 115;
            const btnPlatX = rng() < 0.5 ? 45 : 285;
            _addPlatform(platforms, btnPlatX, btnPlatY, 190, 20);
            buttons.push({ x: btnPlatX + 45, y: _buttonOn(btnPlatY), width: 70, height: 12, pressed: false, bridgeId: bridges.length-1, color: '#00b894' });

            // 위쪽 진행 발판
            _addPlatform(platforms, 140 + _rint(rng,-30,30), yGap - step, 240, 20);
            return y - step*3;
        }

        function _chunkLift({rng, platforms, lifts, buttons, spikes, y, step, diff}){
            // 버튼 누르는 동안만 올라가는 리프트
            const bottomY = y;
            const topY = bottomY - Math.round(step * _lerp(2.1, 2.6, diff));
            // 접근 발판
            _addPlatform(platforms, 55, bottomY - step, 210, 20);
            // 리프트
            lifts.push({ x: 360, y: bottomY, width: 120, height: 20, minY: topY, maxY: bottomY, speed: _lerp(2.6, 3.4, diff), color: '#6c5ce7' });
            // 버튼 발판
            const btnPlatY = bottomY + 115;
            _addPlatform(platforms, 40, btnPlatY, 195, 20);
            buttons.push({ x: 85, y: _buttonOn(btnPlatY), width: 70, height: 12, pressed: false, liftId: lifts.length-1, color: '#a29bfe' });
            // 리프트 상단 하차 발판
            _addPlatform(platforms, 245, topY - 60, 225, 20);

            return y - step*3;
        }

        function _chunkBox({rng, platforms, doors, buttons, boxes, spikes, y, step, diff}){
            // 상자(수단)로 버튼을 눌러 문을 열기
            const yApproach = y - step;
            _addPlatform(platforms, 70, yApproach, 360, 20);

            const yDoor = yApproach - 110;
            doors.push({ x: 0, y: yDoor, width: TG_STAGE_W, height: 30, open: false, color: '#d35400' });

            // 버튼 포켓
            const pocketLeft = rng() < 0.5;
            const pocketX = pocketLeft ? 40 : 330;
            const pocketY = yApproach + 110;
            _addPlatform(platforms, pocketX, pocketY, 190, 20);
            buttons.push({ x: pocketX + 40, y: _buttonOn(pocketY), width: 70, height: 12, pressed: false, doorId: doors.length-1, color: '#fdcb6e' });

            // 상자 (접근 발판 위)
            boxes.push({ x: pocketLeft ? 330 : 150, y: yApproach - 40, width: 40, height: 40 });

            // 문 위 진행 발판
            _addPlatform(platforms, 140, yDoor - 90, 240, 20);
            return y - step*3;
        }

        function _chunkGap({rng, platforms, spikes, y, step, diff}){
            // 큰 갭: 점프만으로는 빡빡(바닥 1~2개 활용하면 쉬워짐)
            const yGap = y - step;
            _addPlatform(platforms, 35, yGap, 180, 20);
            _addPlatform(platforms, 335, yGap, 150, 20);

            // 갭 아래에 스파이크(중반 이후)
            if (diff > 0.28){
                spikes.push({ x: 180, y: yGap + 88, width: 165, height: 36 });
            }

            // 위쪽 연결 발판
            _addPlatform(platforms, 140 + _rint(rng,-35,35), yGap - step, 240, 20);
            return y - step*3;
        }


        function _chunkRelayPuzzle({rng, platforms, doors, buttons, bridges, lifts, spikes, y, step, diff}){
            // 협동 릴레이 퍼즐: 버튼1(다리) -> 버튼2(문) -> 버튼3(리프트)
            const yA = y - step;
            const yB = y - step*2;
            const yC = y - step*3;

            _addPlatform(platforms, 30, yA, 150, 20);
            _addPlatform(platforms, 340, yA, 150, 20);
            bridges.push({ x: 180, y: yA, width: 160, height: 20, color: '#00cec9', active: false });

            const btn1PlatY = yA + 112;
            _addPlatform(platforms, 35, btn1PlatY, 195, 20);
            buttons.push({ x: 85, y: _buttonOn(btn1PlatY), width: 70, height: 12, pressed: false, bridgeId: bridges.length-1, color: '#00b894' });

            doors.push({ x: 0, y: yB - 40, width: TG_STAGE_W, height: 26, open: false, color: '#d63031' });
            _addPlatform(platforms, 330, yB, 160, 20);
            buttons.push({ x: 370, y: _buttonOn(yB), width: 70, height: 12, pressed: false, doorId: doors.length-1, color: '#e17055' });

            const liftBottom = yC + 70;
            const liftTop = yC - 80;
            _addPlatform(platforms, 35, yC + 40, 160, 20);
            lifts.push({ x: 355, y: liftBottom, width: 120, height: 20, minY: liftTop, maxY: liftBottom, speed: _lerp(2.4, 3.6, diff), color: '#6c5ce7' });
            _addPlatform(platforms, 35, yC + 125, 195, 20);
            buttons.push({ x: 95, y: _buttonOn(yC + 125), width: 70, height: 12, pressed: false, liftId: lifts.length-1, color: '#a29bfe' });

            _addPlatform(platforms, 230, liftTop - 40, 220, 20);
            if (diff > 0.35) spikes.push({ x: 170, y: yA + 58, width: 180, height: 34 });
            if (diff > 0.65) spikes.push({ x: 205, y: yC + 104, width: 120, height: 34 });
            return y - step*4;
        }

        function _chunkSplitDual({rng, platforms, doors, buttons, bridges, y, step, diff}){
            const y0 = y - step;
            const y1 = y - step*2;
            const y2 = y - step*3;
            _addPlatform(platforms, 35, y0, 150, 20);
            _addPlatform(platforms, 345, y0, 150, 20);
            bridges.push({ x: 185, y: y0, width: 160, height: 20, color: '#00cec9', active: false });
            const b1y = y0 + 112; _addPlatform(platforms, 35, b1y, 195, 20);
            buttons.push({ x: 95, y: _buttonOn(b1y), width:70, height:12, pressed:false, bridgeId: bridges.length-1, color:'#00b894' });
            doors.push({ x: 0, y: y1, width: TG_STAGE_W, height: 26, open:false, color:'#d63031' });
            _addPlatform(platforms, 140, y1 - 85, 220, 20);
            const b2y = y1 + 105; _addPlatform(platforms, 300, b2y, 185, 20);
            buttons.push({ x: 365, y: _buttonOn(b2y), width:70, height:12, pressed:false, doorId: doors.length-1, color:'#e17055' });
            _addPlatform(platforms, 60, y2, 150, 20);
            _addPlatform(platforms, 300, y2, 150, 20);
            if (diff > 0.45) _addPlatform(platforms, 190, y2 - 90, 120, 20);
            return y - step*4;
        }

        function _chunkBoxRelay({rng, platforms, doors, buttons, boxes, lifts, spikes, y, step, diff}){
            const yA = y - step; const yB = y - step*2; const yC = y - step*3;
            _addPlatform(platforms, 90, yA, 300, 20);
            boxes.push({ x: 210, y: yA - 40, width:40, height:40 });
            const pocketX = (rng() < 0.5) ? 40 : 330;
            _addPlatform(platforms, pocketX, yA + 112, 175, 20);
            doors.push({ x:0, y:yB, width:TG_STAGE_W, height:26, open:false, color:'#d35400' });
            buttons.push({ x:pocketX + 48, y:_buttonOn(yA + 112), width:70, height:12, pressed:false, doorId: doors.length-1, color:'#fdcb6e' });
            _addPlatform(platforms, 150, yB - 85, 220, 20);
            lifts.push({ x: 350, y: yC + 80, width: 120, height: 20, minY: yC - 90, maxY: yC + 80, speed: _lerp(2.5,3.7,diff), color:'#6c5ce7' });
            _addPlatform(platforms, 40, yC + 125, 195, 20);
            buttons.push({ x: 105, y: _buttonOn(yC + 125), width:70, height:12, pressed:false, liftId: lifts.length-1, color:'#a29bfe' });
            _addPlatform(platforms, 220, yC - 120, 220, 20);
            if (diff > 0.5) spikes.push({ x: 180, y: yA + 68, width: 160, height: 34 });
            return y - step*4;
        }

        function _seqForLevel(lv, rng){
            // One readable mechanic per vertical band. Dense relay/split/boxrelay chunks
            // looked cluttered and made the intended route hard to read on a phone-sized view.
            if (lv <= 3) return ['stairs','stairs'];
            if (lv === 4) return ['stairs','bridge','stairs'];
            if (lv === 5) return ['stairs','door','stairs'];
            if (lv === 6) return ['stairs','box','door'];
            if (lv === 7) return ['bridge','lift','stairs'];
            if (lv === 8) return ['box','bridge','lift'];
            if (lv === 9) return ['door','bridge','stairs'];
            if (lv === 10) return ['box','lift','door'];
            if (lv === 11) return ['bridge','door','lift'];
            if (lv === 12) return ['box','bridge','door'];
            if (lv === 13) return ['lift','stairs','bridge'];
            if (lv === 14) return ['box','door','lift'];
            if (lv === 15) return ['bridge','lift','door'];
            if (lv === 16) return ['box','bridge','lift'];
            if (lv === 17) return ['door','gap','lift'];
            if (lv === 18) return ['box','door','gap'];
            if (lv === 19) return ['bridge','lift','gap'];
            return ['box','bridge','door','lift'];
        }

        function _genLevel(lv){
            const rng = _mulberry32(0x51F15 + lv * 1337);
            const diff = clamp((lv - 1) / 19, 0, 1);

            const step = Math.round(_lerp(150, 140, diff));
            const wMax = Math.round(_lerp(340, 280, diff));
            const wMin = Math.round(_lerp(255, 210, diff));

            const platforms = [];
            const spikes = [];
            const doors = [];
            const buttons = [];
            const boxes = [];
            const lifts = [];
            const bridges = [];
            if (lv === 1){
                // 튜토리얼 1: 매우 짧은 이동/점프 입문 (혼자 쉽게 가능)
                platforms.push({ x: 0, y: TG_GROUND_Y, width: TG_STAGE_W, height: 70, color: '#2d3436' });
                _addPlatform(platforms, 45, 2210, 240, 20);
                _addPlatform(platforms, 295, 2065, 185, 20);
                _addPlatform(platforms, 55, 1915, 210, 20);
                _addPlatform(platforms, 285, 1765, 195, 20);
                return {
                    spawn:{x:120,y:2320},
                    goal:{x:330,y:1665,width:90,height:80},
                    platforms, buttons, doors, spikes, boxes, lifts, bridges,
                    message:'튜토리얼 1: 이동/점프로 짧게 도착!'
                };
            }

            if (lv === 2){
                // 튜토리얼 2: 상자→버튼→다리 (혼자 안전하게 체험)
                platforms.push({ x: 0, y: TG_GROUND_Y, width: TG_STAGE_W, height: 70, color: '#2d3436' });
                _addPlatform(platforms, 45, 2220, 410, 20);
                _addPlatform(platforms, 35, 2090, 210, 20);
                boxes.push({ x: 310, y: 2180, width: 40, height: 40 });
                buttons.push({ x: 95, y: _buttonOn(2090), width: 70, height: 12, pressed: false, bridgeId: 0, color: '#00b894' });

                const yBridge = 1960;
                _addPlatform(platforms, 40, yBridge, 150, 20);
                bridges.push({ x: 190, y: yBridge, width: 140, height: 20, color: '#00cec9', active: false });
                _addPlatform(platforms, 330, yBridge, 150, 20);

                _addPlatform(platforms, 285, 1840, 195, 20);
                _addPlatform(platforms, 55, 1720, 210, 20);
                return {
                    spawn:{x:120,y:2320},
                    goal:{x:115,y:1630,width:95,height:80},
                    platforms, buttons, doors, spikes, boxes, lifts, bridges,
                    message:'튜토리얼 2: 상자를 버튼에 올리면 다리가 생겨요!'
                };
            }

            if (lv === 3){
                // 튜토리얼 3: 문/리프트를 순서대로 익히는 퍼즐 입문 (혼자 가능)
                platforms.push({ x: 0, y: TG_GROUND_Y, width: TG_STAGE_W, height: 70, color: '#2d3436' });
                _addPlatform(platforms, 45, 2220, 410, 20);

                // 1) 문 기믹 소개
                _addPlatform(platforms, 35, 2085, 205, 20);
                _addPlatform(platforms, 305, 2085, 180, 20);
                boxes.push({ x: 360, y: 2045, width: 40, height: 40 });
                buttons.push({ x: 92, y: _buttonOn(2085), width: 70, height: 12, pressed: false, doorId: 0, color: '#fdcb6e' });
                doors.push({ x: 210, y: 1975, width: 120, height: 24, open: false, color: '#d35400' });
                _addPlatform(platforms, 185, 1968, 175, 20);
                _addPlatform(platforms, 40, 1848, 220, 20);

                // 2) 리프트 기믹 소개
                _addPlatform(platforms, 35, 1720, 205, 20);
                buttons.push({ x: 82, y: _buttonOn(1720), width: 70, height: 12, pressed: false, liftId: 0, color: '#a29bfe' });
                boxes.push({ x: 160, y: 1680, width: 40, height: 40 });
                lifts.push({ x: 355, y: 1720, width: 110, height: 20, minY: 1545, maxY: 1720, speed: 1.75, color: '#6c5ce7' });
                _addPlatform(platforms, 245, 1495, 215, 20);
                return {
                    spawn:{x:120,y:2320},
                    goal:{x:315,y:1405,width:95,height:80},
                    platforms, buttons, doors, spikes, boxes, lifts, bridges,
                    message:'튜토리얼 3: 문과 리프트를 순서대로 사용해보세요!'
                };
            }

            // 바닥
            platforms.push({ x: 0, y: TG_GROUND_Y, width: TG_STAGE_W, height: 70, color: '#2d3436' });

            // 시작 높이
            let y = 2230;

            // 초반 안정 발판 1~2개
            for (let i=0;i<2;i++){
                const w = _rint(rng, wMin+30, wMax);
                const x = _rint(rng, 50, TG_STAGE_W - w - 50);
                _addPlatform(platforms, x, y - i*step, w, 20);
            }
            y -= step*2;

            const seq = _seqForLevel(lv, rng);
            for (const t of seq){
                // Keep every puzzle inside the visible 2400px tower. A chunk that would
                // overshoot the goal is skipped and replaced by the final staircase below.
                if (y < 610) break;
                if (t === 'stairs') y = _chunkStairs({rng, platforms, y, step, wMin, wMax});
                else if (t === 'spike') y = _chunkSpike({rng, platforms, spikes, y, step, wMin, wMax, diff});
                else if (t === 'door') y = _chunkDoor({rng, platforms, doors, buttons, y, step, wMin, wMax, diff});
                else if (t === 'bridge') y = _chunkBridge({rng, platforms, bridges, buttons, spikes, y, step, diff});
                else if (t === 'lift') y = _chunkLift({rng, platforms, lifts, buttons, spikes, y, step, diff});
                else if (t === 'box') y = _chunkBox({rng, platforms, doors, buttons, boxes, spikes, y, step, diff});
                else if (t === 'gap') y = _chunkGap({rng, platforms, spikes, y, step, diff});
                else if (t === 'relay') y = _chunkRelayPuzzle({rng, platforms, doors, buttons, bridges, lifts, spikes, y, step, diff});
                else if (t === 'split') y = _chunkSplitDual({rng, platforms, doors, buttons, bridges, y, step, diff});
                else if (t === 'boxrelay') y = _chunkBoxRelay({rng, platforms, doors, buttons, boxes, lifts, spikes, y, step, diff});
                else y = _chunkStairs({rng, platforms, y, step, wMin, wMax});
            }

            // Clean, readable finish: alternating broad landings lead to the flag.
            let finishY = Math.min(520, Math.max(300, y));
            let finishSide = lv % 2;
            while (finishY > 265){
                const fw = 230;
                const fx = finishSide ? 255 : 35;
                _addPlatform(platforms, fx, finishY, fw, 20);
                finishSide = 1 - finishSide;
                finishY -= 135;
            }
            _addPlatform(platforms, 140, 220, 240, 20);
            _addPlatform(platforms, 120, 140, 280, 20);

            const spawn = { x: 120, y: 2320 };
            const goal  = { x: 200, y: TG_TOP_GOAL_Y, width: 110, height: 90 };

            return {
                spawn, goal,
                platforms,
                buttons,
                doors,
                spikes,
                boxes,
                lifts,
                bridges,
                message: ""
            };
        }

        function _polishLevelGeometry(level){
            if(!level || !Array.isArray(level.platforms)) return level;
            const src=level.platforms.map(p=>({...p}));
            // 1~29px짜리 틈은 플레이 중 '틈인지 한 판인지' 애매하므로 같은 높이의 발판끼리 연결한다.
            let changed=true;
            while(changed){
                changed=false;
                outer: for(let i=0;i<src.length;i++){
                    const a=src[i]; if(!a || a.height>35)continue;
                    for(let j=i+1;j<src.length;j++){
                        const b=src[j]; if(!b || b.height>35 || Math.abs(a.y-b.y)>8)continue;
                        const left=a.x<=b.x?a:b, right=a.x<=b.x?b:a;
                        const gap=right.x-(left.x+left.width);
                        if(gap>0 && gap<30){
                            const nx=Math.min(a.x,b.x), nr=Math.max(a.x+a.width,b.x+b.width);
                            src[i]={...a,x:Math.round(nx),y:Math.round((a.y+b.y)/2),width:Math.round(nr-nx)};
                            src.splice(j,1); changed=true; break outer;
                        }
                    }
                }
            }
            level.platforms=src;
            return level;
        }

        const LEVELS = Array.from({ length: 20 }, (_, i) => _polishLevelGeometry(_genLevel(i + 1)));

        function findGroundYAt(x, gameObjects) {
            // 해당 x 아래에서 가장 "낮은"(y가 큰) 플랫폼 y를 찾는다.
            let groundY = null;
            for (const p of (gameObjects?.platforms || [])) {
                if (x >= p.x && x <= p.x + p.width) {
                    if (groundY === null || p.y > groundY) groundY = p.y;
                }
            }
            return (groundY === null) ? 400 : groundY;
        }

        function stageMaxX(gameObjects) {
            let mx = 1200;
            const objs = gameObjects || {};
            (objs.platforms || []).forEach(p => mx = Math.max(mx, p.x + p.width));
            (objs.doors || []).forEach(d => mx = Math.max(mx, d.x + d.width));
            if (objs.goal) mx = Math.max(mx, objs.goal.x + (objs.goal.width || 0));
            return mx;
        }

        function ensureDoorButtonsAccessible(level, gameObjects) {
            if (!gameObjects?.doors || !gameObjects?.buttons) return;

            const spawnX = level.spawn.x;
            const mx = stageMaxX(gameObjects);

            gameObjects.doors.forEach((door, doorId) => {
                // 해당 doorId를 제어하는 버튼이 있는 경우만
                const related = gameObjects.buttons.filter(b => b.doorId === doorId);
                if (related.length === 0) return;

                const needLeft = spawnX < door.x;
                const needRight = spawnX > (door.x + door.width);
                if (!needLeft && !needRight) return;

                if (needLeft) {
                    const hasLeft = related.some(b => (b.x + b.width) <= (door.x - 5));
                    if (hasLeft) return;
                    addFallbackDoorButton(level, door, doorId, 'left', mx, gameObjects);
                } else if (needRight) {
                    const hasRight = related.some(b => b.x >= (door.x + door.width + 5));
                    if (hasRight) return;
                    addFallbackDoorButton(level, door, doorId, 'right', mx, gameObjects);
                }
            });
        }

        function addFallbackDoorButton(level, door, doorId, side, mx, gameObjects) {
            const groundY = findGroundYAt(level.spawn.x, gameObjects);
            const step = 70; // 점프(2/3) 기준으로 안정적으로 오를 수 있는 높이
            const midY = Math.max(80, groundY - step);
            const topY = Math.max(60, groundY - step * 2);

            // 스폰 근처에 작은 2층 발판을 만들고 위층에 버튼 배치
            let baseX;
            if (side === 'left') {
                baseX = level.spawn.x + 110;
                baseX = Math.min(baseX, door.x - 220);
                baseX = Math.max(30, baseX);
            } else {
                baseX = level.spawn.x - 250;
                baseX = Math.max(baseX, door.x + door.width + 60);
                baseX = Math.min(mx - 200, baseX);
            }

            // 발판 추가 (중복 생성 방지: 같은 doorId fallback이 이미 있으면 skip)
            if (gameObjects.buttons.some(b => b.doorId === doorId && b.fallback)) return;

            gameObjects.platforms.push(
                { x: baseX, y: midY, width: 150, height: 20, color: '#636e72' },
                { x: baseX + 20, y: topY, width: 120, height: 20, color: '#636e72' }
            );

            gameObjects.buttons.push({
                x: baseX + 50,
                y: topY - 20,
                width: 60,
                height: 20,
                color: door.color || '#e17055',
                doorId,
                pressed: false,
                fallback: true
            });
        }
        
        const ITEM_DEFS = {
            gun:        { name:'총',         charges:6, color:'#74b9ff' },
            lightsaber: { name:'칼',         charges:8, color:'#55efc4' },
            jetpack:    { name:'백팩',       charges:5, color:'#fdcb6e' },
            missile:    { name:'로켓',       charges:2, color:'#e17055' },
            grenade:    { name:'수류탄',     charges:2, color:'#636e72' },
            pan:        { name:'후라이팬',   charges:6, color:'#b2bec3' },
            hammer:     { name:'망치',       charges:4, color:'#ff7675' },
            spring:     { name:'스프링부츠', charges:4, color:'#ffeaa7' },
            ice:        { name:'빙결탄',     charges:3, color:'#81ecec' },
            boomerang:  { name:'부메랑',     charges:5, color:'#fab1a0' }
        };
        const ITEM_TYPES = Object.keys(ITEM_DEFS);
        const ITEM_SUPPLY_INTERVAL_MS = 14000;
        const ITEM_SUPPLY_EMPTY_MAX_WAIT_MS = 5000;
        const ITEM_SUPPLY_MAX_WORLD = 7;
        function buildRoundItems(level, levelNum){
            const itemCount = 5;
            const buttons = level.buttons || [];
            const spikes = level.spikes || [];
            const goal = level.goal || {x:-9999,y:-9999,width:0,height:0};
            const nearRect = (p, r, padX=28, padY=60) => {
                const px=p.x+p.width/2, py=p.y;
                const rx=r.x+(r.width||0)/2, ry=r.y;
                return Math.abs(px-rx) < (p.width+(r.width||0))/2 + padX && Math.abs(py-ry) < padY;
            };
            // 아이템은 퍼즐 버튼/가시/골 바로 위가 아니라, 폭이 충분한 실제 진행 발판에 둔다.
            let plats = (level.platforms || []).filter(p => {
                if(!p || p.width < 150 || p.height > 35) return false;
                if(Math.abs(p.y-TG_GROUND_Y)<8) return false;
                if(p.y < (goal.y - 80) || p.y > (level.spawn.y + 90)) return false;
                if(buttons.some(b=>nearRect(p,b,18,55))) return false;
                if(spikes.some(sp=>nearRect(p,sp,20,72))) return false;
                if(nearRect(p,goal,35,100)) return false;
                return true;
            });
            if(plats.length < itemCount){
                plats=(level.platforms||[]).filter(p=>p&&p.width>=125&&p.height<=35&&Math.abs(p.y-TG_GROUND_Y)>8&&p.y>=(goal.y-100)&&p.y<=(level.spawn.y+90));
            }
            plats.sort((a,b)=>b.y-a.y || a.x-b.x); // 시작점 -> 골 방향
            if(!plats.length) plats=[{x:level.spawn.x-30,y:level.spawn.y+40,width:180}];
            const picked=[];
            for(let i=0;i<itemCount;i++){
                const t=itemCount===1?0:i/(itemCount-1);
                let idx=Math.round(t*(plats.length-1));
                // 같은 발판이 반복 선택되면 가까운 미사용 발판을 찾는다.
                let best=idx;
                for(let d=0;d<plats.length;d++){
                    for(const cand of [idx-d,idx+d]){
                        if(cand>=0&&cand<plats.length&&!picked.includes(cand)){best=cand;d=plats.length;break;}
                    }
                }
                picked.push(best);
            }
            return picked.map((idx,i)=>{
                const p=plats[idx]||plats[0];
                const type=ITEM_TYPES[(levelNum*4+i*3+(i%2?2:0))%ITEM_TYPES.length];
                const usable=Math.max(28,p.width-56);
                const offset=28+((levelNum*53+i*97)%usable);
                return {id:`r${levelNum}-i${i}`,type,x:Math.round(p.x+offset),y:Math.round(p.y-24),vx:0,vy:0,landed:true};
            });
        }


export const TG_LEVEL_COUNT=LEVELS.length;
export function createTogesterPuzzle(level=1, stamp=Date.now()){
 const src=LEVELS[level-1];if(!src)throw new RangeError('invalid round');
 const game=JSON.parse(JSON.stringify(src));
 game.boxes=game.boxes.map((b,i)=>({...b,id:String(b.id??`b${i}`),vx:0,vy:0}));
 game.lifts=game.lifts.map(l=>({...l,y:Number.isFinite(l.y)?l.y:Number(l.maxY)||0}));
 ensureDoorButtonsAccessible(src,game);
 const worldItems=buildRoundItems(src,level);
 let last=stamp,acc=0,lastPublished=-Infinity,lastSig='',seq=0;
 const state={level,game,worldItems,endsAt:stamp+120000};
 const pushes=new Map(),held=new Map(),seen=new Map(),lastUse=new Map();
 let nextDrop=stamp+9000,dropSeq=0,itemLast=-Infinity,itemSig='',itemSeq=0;let floors=[];
 const solids=()=>game.platforms.concat(floors,game.lifts,game.bridges.filter(b=>b.active));
 const reach={lightsaber:72,pan:50,hammer:55,gun:560,ice:470,boomerang:380,missile:420};
 function clearPath(ax,ay,bx,by){for(const p of solids()){let lo=0,hi=1;for(const [a,b,min,max] of [[ax,bx,p.x,p.x+p.width],[ay,by,p.y,p.y+p.height]]){const d=b-a;if(Math.abs(d)<.0001){if(a<=min||a>=max){hi=-1;break;}}else{const u=(min-a)/d,v=(max-a)/d;lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));}}if(lo<hi&&hi>0&&lo<1)return false;}return true;}
 function validPlayer(p,now){return p&&p.level===level&&!p.isDead&&now-p._at<=750;}
 function itemPacket(now,force=false,event=null){if(!force&&now-itemLast<100)return null;const world=worldItems.map(it=>({...it,x:Math.round(it.x*10)/10,y:Math.round(it.y*10)/10}));const inventory=Object.fromEntries(held);const sig=JSON.stringify([world,inventory]);if(!force&&sig===itemSig&&now-itemLast<1000)return null;itemLast=now;itemSig=sig;return {level,seq:++itemSeq,world,inventory,event};}
 function item(sid,req,players,now){
  const p=players[sid],evt=String(req?.evt||'').slice(0,100);if(!evt||Number(req.level)!==level||!['pick','drop','use'].includes(req.action))return null;
  const key=sid+':'+evt;if(seen.has(key))return {event:seen.get(key),pushes:[],duplicate:true};
  const e={action:req.action,level,evt,from:sid,accepted:false};const impulses=[];
  const finish=()=>{seen.set(key,e);if(seen.size>512)seen.delete(seen.keys().next().value);return {event:e,pushes:impulses};};
  if(!validPlayer(p,now))return finish();
  const inv=held.get(sid),dir=Number(req.dir)<0?-1:1,sx=p.x+20,sy=p.y+18;
  if(req.action==='pick'){
   const i=worldItems.findIndex(it=>it.id===String(req.id));if(inv||i<0)return finish();const it=worldItems[i];
   if(Math.hypot(it.x+12-sx,it.y+12-(p.y+20))>62||!clearPath(sx,p.y+20,it.x+12,it.y+12))return finish();
   worldItems.splice(i,1);const item={id:it.id,type:it.type,charges:it.charges||ITEM_DEFS[it.type].charges};held.set(sid,item);Object.assign(e,{accepted:true,id:item.id,itemType:item.type,charges:item.charges});return finish();
  }
  if(!inv||String(req.id||req.item?.id)!==inv.id)return finish();
  if(req.action==='drop'){held.delete(sid);const it={...inv,x:p.x+10+dir*24,y:p.y+5,vx:dir*2.5,vy:-2,landed:false};worldItems.push(it);Object.assign(e,{accepted:true,item:it});return finish();}
  if(now-(lastUse.get(sid)??-Infinity)<240)return finish();lastUse.set(sid,now);
  const type=inv.type,others=Object.entries(players).filter(([id,r])=>id!==sid&&validPlayer(r,now));
  let target=null,bd=Infinity;for(const [id,r] of others){const cx=r.x+20,cy=r.y+20,ahead=dir*(cx-sx);if(ahead<0||ahead>(reach[type]||0)+16||Math.abs(cy-sy)>(type==='boomerang'?42:24)||!clearPath(sx,sy,cx,cy))continue;if(ahead<bd){bd=ahead;target={...r,sid:id};}}
  let effect={kind:type,x:sx,y:sy,tx:sx+dir*(reach[type]||72),ty:sy,color:ITEM_DEFS[type].color};const impacts=[];
  const hit=(r,dx,dy,kind,stunMs=0)=>{impulses.push({to:r.sid,dx,dy,from:sid});if(kind)impacts.push({sid:r.sid,kind,stunMs});};
  const blast=(r,x,y,rad)=>Math.hypot(r.x+20-x,r.y+20-y)<=rad&&clearPath(x,y,r.x+20,r.y+20);
  if(type==='jetpack')effect.ty=sy+90;
  else if(type==='spring')effect={kind:'spring',x:sx,y:p.y+36,tx:sx,ty:p.y+78,color:effect.color};
  else if(type==='grenade'){const ex=sx+dir*115,ey=sy+20;effect={kind:'explosion',x:ex,y:ey,tx:ex,ty:ey,color:'#fdcb6e'};for(const [id,r] of others)if(blast(r,ex,ey,72))hit({...r,sid:id},Math.sign(r.x+20-ex||dir)*15,-13,null);}
  else if(type==='missile'){const ex=target?target.x+20:sx+dir*420,ey=target?target.y+20:sy;effect={...effect,tx:ex,ty:ey,explode:true};for(const [id,r] of others){const dx=r.x+20-ex,dy=r.y+20-ey,d=Math.hypot(dx,dy);if(blast(r,ex,ey,80))hit({...r,sid:id},(d>1?dx/d:dir)*32,Math.min(-6,(d>1?dy/d:-.3)*23.1-5),'rocket');}}
  else if(target){const spec={lightsaber:[24,-16.1,'sword',0],gun:[16,-6.3,'gun',2000],hammer:[32,-18.9,'hammer',0],ice:[10.4,-3.5,'ice',1200],boomerang:[20,-10.5,'boomerang',0],pan:[16,-11,'pan',0]}[type];if(spec){hit(target,dir*spec[0],spec[1],spec[2],spec[3]);effect.tx=target.x+20;effect.ty=target.y+20;}}
  const remaining=inv.charges-1;if(remaining>0)held.set(sid,{...inv,charges:remaining});else held.delete(sid);
  Object.assign(e,{accepted:true,id:inv.id,itemType:type,effect,impacts});return finish();
 }
 function tickItems(now){
  if(worldItems.length===0&&nextDrop>now+ITEM_SUPPLY_EMPTY_MAX_WAIT_MS)nextDrop=now+ITEM_SUPPLY_EMPTY_MAX_WAIT_MS;
  if(now>=nextDrop){nextDrop=now+ITEM_SUPPLY_INTERVAL_MS;if(worldItems.length<ITEM_SUPPLY_MAX_WORLD){const ps=game.platforms.filter(p=>p.width>=100),p=ps[Math.floor(Math.random()*ps.length)]||game.platforms[0];const type=ITEM_TYPES[Math.floor(Math.random()*ITEM_TYPES.length)];worldItems.push({id:`supply-${level}-${now}-${++dropSeq}`,type,x:p.x+18+Math.random()*Math.max(10,p.width-54),y:p.y-280,vx:0,vy:0,landed:false});}}
  const ps=solids();for(const it of worldItems){if(it.landed)continue;const bottom=it.y+24;it.vy=Math.min(7,(it.vy||0)+.18);it.x+=it.vx||0;it.y+=it.vy;it.vx*=.98;for(const p of ps){if(it.x+22>p.x&&it.x<p.x+p.width&&bottom<=p.y+4&&it.y+24>=p.y){it.y=p.y-24;it.vy=0;it.vx=0;it.landed=true;break;}}}
  for(let i=worldItems.length-1;i>=0;i--)if(worldItems[i].y>3040)worldItems.splice(i,1);
 }

 function push(sid,id,vx,player,now){
  const b=game.boxes.find(b=>b.id===String(id));if(!b||!player||player.isDead||player.level!==level||now-player._at>500)return false;
  const dx=player.x+20-b.x-b.width/2,dy=player.y+20-b.y-b.height/2;
  if(Math.abs(dx)>b.width/2+42||Math.abs(dy)>b.height/2+25||!Number.isFinite(vx)||!vx||Math.sign(vx)===Math.sign(dx))return false;
  pushes.set(String(id),{sid,vx:Math.sign(vx)*3,until:now+170});return true;
 }
 function overlap(b,r){return b.x+b.width>r.x&&b.x<r.x+r.width&&b.y+b.height>r.y&&b.y<r.y+r.height;}
 function liftStep(){for(const [i,l] of game.lifts.entries()){const linked=game.buttons.filter(b=>b.liftId===i);const target=linked.length&&linked.every(b=>b.pressed)?l.minY:l.maxY; if(!Number.isFinite(target))continue;const d=target-l.y,speed=l.speed||2;l.y+=Math.sign(d)*Math.min(Math.abs(d),speed);}}
 function tick(players,now){
  liftStep();
  const solid=solids();const obstacles=solid.concat(game.doors.filter(d=>!d.open));
  for(const b of game.boxes){b.vy=Math.min(4.4,b.vy+.18);const p=pushes.get(b.id);if(p&&p.until>now)b.vx=p.vx;else pushes.delete(b.id);
   b.x+=b.vx;for(let i=0;i<2;i++)for(const r of obstacles)if(overlap(b,r)){b.x=b.x+b.width-r.x<r.x+r.width-b.x?r.x-b.width:r.x+r.width;b.vx=0;}
   b.y+=b.vy;let ground=false;for(let i=0;i<2;i++)for(const r of obstacles)if(overlap(b,r)){if(b.y+b.height-r.y<r.y+r.height-b.y){b.y=r.y-b.height;b.vy=0;ground=true;}else{b.y=r.y+r.height;if(b.vy<0)b.vy=0;}}
   b.vx*=ground?.72:.96;if(ground&&Math.abs(b.vx)<.08)b.vx=0;
  }
  const active=Object.values(players).filter(p=>p&&p.level===level&&!p.isDead&&now-p._at<=1000);
  for(const b of game.buttons)b.pressed=active.some(p=>p.x+20>b.x&&p.x<b.x+b.width&&p.y+40>b.y&&p.y+40<b.y+b.height+10)||game.boxes.some(p=>p.x+p.width/2>b.x&&p.x<b.x+b.width&&p.y+p.height>b.y&&p.y+p.height<b.y+b.height+10);
  for(const [i,d] of game.doors.entries()){const linked=game.buttons.filter(b=>b.doorId===i);d.open=!!d.open||!!(linked.length&&linked.every(b=>b.pressed));}
  for(const [i,d] of game.bridges.entries()){const linked=game.buttons.filter(b=>b.bridgeId===i);d.active=!!d.active||!!(linked.length&&linked.every(b=>b.pressed));}
  liftStep();tickItems(now);
 }
 function step(players,now,activeFloors=[]){floors=activeFloors;acc+=Math.min(100,Math.max(0,now-last));last=now;while(acc>=1000/60){acc-=1000/60;tick(players,now);}}
 function snapshot(){return {level,boxes:game.boxes.map(({id,x,y,vx,vy,width,height})=>({id,x,y,vx,vy,width,height})),buttons:Object.fromEntries(game.buttons.map((b,i)=>[i,!!b.pressed])),doors:game.doors.map(d=>({open:!!d.open})),lifts:game.lifts.map(l=>({y:l.y})),bridges:game.bridges.map(b=>({active:!!b.active}))};}
 function packet(now,force=false){if(!force&&now-lastPublished<50)return null;const p=snapshot();const sig=JSON.stringify(p);if(!force&&sig===lastSig&&now-lastPublished<650)return null;lastPublished=now;lastSig=sig;return {...p,seq:++seq,remainingMs:Math.max(0,state.endsAt-now)};}
 function disconnect(sid,player){for(const [id,p] of pushes)if(p.sid===sid)pushes.delete(id);const inv=held.get(sid);if(inv&&player)worldItems.push({...inv,x:player.x+10,y:player.y+5,vx:0,vy:0,landed:false});held.delete(sid);lastUse.delete(sid);}
 return {state,step,push,packet,snapshot,disconnect,item,itemPacket,held};
}
