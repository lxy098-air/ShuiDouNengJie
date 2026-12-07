
      // ---------- 牌的数据：每张牌都有人物 / 地点 / 事件三项分析 ----------
      var CARDS = {
        beach: { img:'assets/cards/beach.jpg',   title:'海边日落全家福', line:'2019 年夏天去海边那次，小宝才到奶奶腰这么高。', people:['爸爸','妈妈','奶奶','小宝'], place:'海边',   event:'旅行' },
        seaside: { img:'assets/cards/seaside.jpg', title:'缆车上看海',     line:'坐缆车那天风超大，小姨的帽子差点飞进海里。',   people:['小姨','表哥'],               place:'海边',   event:'旅行' },
        field: { img:'assets/cards/field.jpg',   title:'草地牵手散步',   line:'郊游那天妈妈穿了红裙子，一路上被夸了三次。',   people:['爸爸','妈妈','小宝'],         place:'草地',   event:'郊游' },
        sofa: { img:'assets/cards/sofa.jpg',    title:'沙发上看平板',   line:'下雨天哪儿也不去，三个人挤一张沙发看动画片。', people:['妈妈','小宝','妹妹'],         place:'家里',   event:'日常' },
        cake: { img:'assets/cards/cake.jpg',    title:'小宝的生日蛋糕', line:'蜡烛插满了，小宝许愿许了整整一分钟。',         people:['小宝'],                       place:'家里',   event:'生日' },
        cafe: { img:'assets/cards/cafe.jpg',    title:'咖啡馆小姐妹',   line:'表姐考上大学那天，请大家喝的第一杯咖啡。',     people:['表姐'],                       place:'咖啡馆', event:'聚会' },
        wedding: { img:'assets/cards/wedding.jpg', title:'小姨的婚礼捧花', line:'小姨结婚那天，捧花在手里，夕阳在身后。',       people:['小姨','姨夫'],               place:'户外',   event:'婚礼' },
        woods: { img:'assets/cards/woods.jpg',   title:'林子里抢球',     line:'小宝在林子里抢球，跑得比谁都快。',             people:['小宝'],                       place:'林间',   event:'玩耍' },
        baby: { img:'assets/cards/baby.jpg',    title:'泳圈小妹妹',     line:'妹妹第一次下水，墨镜比脸还大。',               people:['妹妹'],                       place:'泳池',   event:'玩水' },
        hilltop: { img:'assets/cards/hilltop.jpg', title:'山顶看日落',     line:'爬到山顶刚好赶上日落，四个人的影子拉得老长。', people:['爸爸','表哥'],               place:'山顶',   event:'旅行' },
        balloons: { img:'assets/cards/balloons.jpg',title:'气球生日派对',   line:'气球买多了，最后全飘到了天花板上。',           people:['小宝','妹妹'],               place:'家里',   event:'生日' },
        park: { img:'assets/cards/park.jpg',    title:'公园里笑出声',   line:'小宝坐在长椅上，不知道想到什么笑成这样。',     people:['小宝'],                       place:'公园',   event:'玩耍' },
        dad: { img:'assets/cards/dad.jpg',     title:'爸爸带娃日常',   line:'一个挂脖子上，一个抱手里，爸爸说这是甜蜜的负担。', people:['爸爸','小宝','妹妹'],     place:'院子',   event:'日常' },
        camera: { img:'assets/cards/camera.jpg',  title:'妹妹的小相机',   line:'妹妹第一次拿相机，拍的全是天花板。',           people:['妹妹'],                       place:'家里',   event:'日常' },
        newborn: { img:'assets/cards/newborn.jpg', title:'妹妹出生那天',   line:'妹妹刚出生那天，爸爸抱着她，手都不敢抖。',     people:['爸爸','妈妈','妹妹'],         place:'家里',   event:'出生' }
      };

      var OPPONENTS = [
        { key:'mom',  name:'妈妈', el:'oppMom',  countKey:'mom',  countEl:'momCount',  poolKey:'momPool' },
        { key:'dad',  name:'爸爸', el:'oppDad',  countKey:'dad',  countEl:'dadCount',  poolKey:'dadPool' },
        { key:'aunt', name:'小姨', el:'oppAunt', countKey:'aunt', countEl:'auntCount', poolKey:'auntPool' }
      ];
      var state = {
        top: 'beach',
        topBy: '妈妈开局',
        hand: ['seaside','field','sofa','cake','cafe','wedding','woods','baby'],
        momPool: ['hilltop'],
        dadPool: ['camera'],
        auntPool: ['park'],
        drawPool: ['balloons','dad','newborn'],
        mom: 7, dad: 6, aunt: 6, deck: 24,
        played: 0, critUsed: 0, total: 1,
        busy: false, over: false,
        inCritBonus: false,
        lastArrived: null,
        timeLeft: 20, timerId: null
      };
      var TURN_SECONDS = 20;
      var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      var $ = function(id){ return document.getElementById(id); };
      var handEl = $('hand'), statusEl = $('status'), turnChip = $('turnChip');

      function relations(a, b){
        var A = CARDS[a], B = CARDS[b], out = [];
        var shared = A.people.filter(function(p){ return B.people.indexOf(p) >= 0; });
        if (shared.length) out.push({ type:'person', label:'同人 · ' + shared[0], detail:'人物「' + shared[0] + '」' });
        if (A.place === B.place) out.push({ type:'place', label:'同地 · ' + A.place, detail:'地点「' + A.place + '」' });
        if (A.event === B.event) out.push({ type:'event', label:'同事 · ' + A.event, detail:'事件「' + A.event + '」' });
        return out;
      }
      function relText(rel){ return rel.map(function(r){ return r.label; }).join('、'); }
      function relDetail(rel){ return rel.map(function(r){ return r.detail; }).join(' ＋ '); }
      var SUITS = { '生日':'♥', '婚礼':'♥', '出生':'♥', '聚会':'♦', '玩耍':'♦', '旅行':'♠', '郊游':'♠', '日常':'♣', '玩水':'♣' };
      function suitFor(c){
        var s = SUITS[c.event] || '♠';
        return { ch: s, cls: (s === '♥' || s === '♦') ? 'red' : 'dark' };
      }
      function cornerHtml(c){
        var s = suitFor(c);
        return '<span class="corner tl ' + s.cls + '">' + s.ch + '</span>' +
               '<span class="corner br ' + s.cls + '">' + s.ch + '</span>';
      }
      function anaTagsHtml(c){
        var extra = c.people.length > 1 ? '<span class="multi">等 ' + c.people.length + ' 人</span>' : '';
        return '' +
          '<div class="ana-tag person"><small>人物</small><span>' + c.people[0] + '</span>' + extra + '</div>' +
          '<div class="ana-tag place"><small>地点</small><span>' + c.place + '</span></div>' +
          '<div class="ana-tag event"><small>事件</small><span>' + c.event + '</span></div>';
      }
      function handAnaHtml(id){
        var c = CARDS[id], top = CARDS[state.top];
        var pHit = c.people.some(function(p){ return top.people.indexOf(p) >= 0; });
        var lHit = c.place === top.place;
        var eHit = c.event === top.event;
        return '<div class="h-ana">' +
          '<span class="p' + (pHit ? ' hit' : '') + '">' + c.people[0] + '</span>' +
          '<span class="l' + (lHit ? ' hit' : '') + '">' + c.place + '</span>' +
          '<span class="e' + (eHit ? ' hit' : '') + '">' + c.event + '</span>' +
        '</div>';
      }

      // ---------- 机械翻牌数字：数值变化时逐位翻，85ms 交错 ----------
      function flapNum(el, val){
        if (!el) return;
        val = String(val);
        if (el._v === val) { if (el.textContent !== val && !el.querySelector('.flap-d')) el.textContent = val; return; }
        el._v = val;
        if (REDUCED) { el.textContent = val; return; }
        el.innerHTML = '';
        val.split('').forEach(function(ch, i){
          var s = document.createElement('span');
          s.className = 'flap-d';
          s.style.animationDelay = (i * 85) + 'ms';
          s.textContent = ch;
          el.appendChild(s);
        });
      }
      function setCount(id, val){
        var el = $(id);
        if (!el) return;
        if (id === 'deckCount') { flapNum(el, val); return; }
        flapNum(el, val);
      }

      // ---------- 桌面大牌：机械 3D 翻页（上片折落 → 下片展开） ----------
      function flipPhotoTo(newSrc){
        var frame = $('photoFrame'), img = $('bigImg');
        var oldSrc = img.getAttribute('src');
        if (REDUCED || !oldSrc || oldSrc === newSrc) { img.src = newSrc; return; }
        img.src = newSrc;
        var topOld = document.createElement('div');
        topOld.className = 'half top fold';
        topOld.innerHTML = '<img src="' + oldSrc + '" alt="" />';
        var botOld = document.createElement('div');
        botOld.className = 'half bottom';
        botOld.innerHTML = '<img src="' + oldSrc + '" alt="" />';
        var botNew = document.createElement('div');
        botNew.className = 'half bottom unfold';
        botNew.innerHTML = '<img src="' + newSrc + '" alt="" />';
        frame.appendChild(botOld);
        frame.appendChild(botNew);
        frame.appendChild(topOld);
        setTimeout(function(){ if (botOld.parentNode) botOld.parentNode.removeChild(botOld); }, 285);
        setTimeout(function(){
          [topOld, botNew].forEach(function(n){ if (n.parentNode) n.parentNode.removeChild(n); });
        }, 680);
      }

      function setTop(id, by){
        var c = CARDS[id];
        var first = !$('bigTitle').textContent;
        state.top = id; state.topBy = by;
        if (first) { $('bigImg').src = c.img; } else { flipPhotoTo(c.img); }
        $('bigImg').alt = c.title;
        $('bigTitle').textContent = c.title;
        $('bigLine').textContent = c.line;
        $('bigTags').innerHTML = anaTagsHtml(c);
        var bs = suitFor(c);
        $('bigSuitTl').textContent = bs.ch; $('bigSuitTl').className = 'corner tl ' + bs.cls;
        $('bigSuitBr').textContent = bs.ch; $('bigSuitBr').className = 'corner br ' + bs.cls;
        $('bigBy').textContent = by + ' · ' + c.title;
        $('condPerson').textContent = c.people[0] + (c.people.length > 1 ? ' 等' + c.people.length + '人' : '');
        $('condPlace').textContent = c.place;
        $('condEvent').textContent = c.event;
        state.total++;
      }

      // ---------- 手牌物理：黑钛 3D 反光（指针驱动倾角 + 高光位移）＋ 滑动张力锁定与折叠 ----------
      var SWIPE_THRESH = 78; // 原始拖动位移（px）超过它即「锁定」，松手出牌
      function tension(dx){ // 张力曲线：拖得越远阻力越大，位移渐近 190px，永远追不上手指
        var a = Math.abs(dx);
        return (dx < 0 ? -1 : 1) * (a * 190) / (a + 190);
      }
      function addCardPhysics(btn, id, playable){
        if (REDUCED) return;
        var band = btn.querySelector('.band');
        var drag = null;
        function setGlare(e){
          var r = btn.getBoundingClientRect();
          var fx = (e.clientX - r.left) / r.width;
          var fy = (e.clientY - r.top) / r.height;
          btn.style.setProperty('--mx', (fx * 100).toFixed(1) + '%');
          btn.style.setProperty('--my', (fy * 100).toFixed(1) + '%');
          btn.style.setProperty('--ang', (95 + fx * 70).toFixed(1) + 'deg');
          return { fx: fx, fy: fy };
        }
        btn.addEventListener('pointermove', function(e){
          if (drag) {
            var dx = e.clientX - drag.x0;
            if (!drag.active) {
              if (Math.abs(dx) < 6) return; // 6px 内仍算点击/悬停，不进拖动
              drag.active = true;
              activeDragBtn = btn;
              btn.classList.add('dragging');
              try { btn.setPointerCapture(e.pointerId); } catch (err) {}
              btn.style.setProperty('--rx', '0deg');
              btn.style.setProperty('--ry', '0deg');
            }
            var eff = tension(dx);
            var p = Math.min(1, Math.abs(dx) / SWIPE_THRESH);
            btn.style.setProperty('--tx', eff.toFixed(1) + 'px');
            btn.style.setProperty('--rz', (eff * 0.055).toFixed(2) + 'deg');
            btn.style.setProperty('--dragp', p.toFixed(2));
            if (band) band.style.background = 'linear-gradient(90deg, var(--gold) ' + (p * 100).toFixed(0) + '%, #cbbfa8 ' + (p * 100).toFixed(0) + '%)';
            setGlare(e);
            var armed = Math.abs(dx) >= SWIPE_THRESH;
            if (armed !== drag.armed) {
              drag.armed = armed;
              btn.classList.toggle('armed', armed);
              if (armed && navigator.vibrate) navigator.vibrate(12);
            }
            // 橡皮筋倾角：滑动速度（平滑后）直接驱动牌面侧倾，拖得越快倾得越狠
            var now = performance.now();
            var dt = Math.max(1, now - drag.lastT);
            var instV = (e.clientX - drag.lastX) / dt; // px/ms
            drag.vel = drag.vel * 0.62 + instV * 0.38;
            drag.lastX = e.clientX; drag.lastT = now;
            var vx = Math.max(-24, Math.min(24, drag.vel * 15));
            btn.style.setProperty('--vx', vx.toFixed(1) + 'deg');
            // 拖出软边界后橡皮筋形变：横向拉伸 + 纵向压扁，越拖越扁，松手靠弹性过渡回弹
            var over = Math.max(0, Math.abs(eff) - 105);
            var kk = Math.min(1, over / 75);
            btn.style.setProperty('--scx', (1 + 0.16 * kk).toFixed(3));
            btn.style.setProperty('--scy', (1 - 0.13 * kk).toFixed(3));
            drag.dx = dx;
            return;
          }
          if (e.pointerType === 'touch') return;
          var f = setGlare(e);
          var px = f.fx - 0.5, py = f.fy - 0.5;
          btn.style.setProperty('--ry', (px * 14) + 'deg');
          btn.style.setProperty('--rx', (-py * 12) + 'deg');
          btn.style.setProperty('--shx', (-px * 11) + 'px');
          btn.style.setProperty('--shy', (10 - py * 9) + 'px');
        });
        btn.addEventListener('pointerdown', function(e){
          if (e.button !== undefined && e.button !== 0) return;
          if (state.busy || state.over) return;
          drag = { x0: e.clientX, dx: 0, active: false, armed: false, lastX: e.clientX, lastT: performance.now(), vel: 0 };
        });
        function endDrag(){
          if (!drag) return;
          var d = drag; drag = null;
          if (!d.active) return;
          btn._swipeTs = Date.now(); // 紧接着的 click 是拖动的余波，吞掉
          btn.classList.remove('dragging');
          btn.classList.remove('armed');
          btn.style.setProperty('--dragp', '0');
          if (band) band.style.background = '';
          btn.style.setProperty('--vx', '0deg');
          btn.style.setProperty('--scx', '1');
          btn.style.setProperty('--scy', '1');
          // 拖动结束一并复位 Dock/磁吸偏移，避免残留上浮
          btn.style.setProperty('--dock', '1');
          btn.style.setProperty('--dy', '0px');
          btn.style.setProperty('--gx', '0px');
          btn.style.setProperty('--gy', '0px');
          btn.style.setProperty('--plx', '0px');
          btn.style.setProperty('--ply', '0px');
          btn.style.zIndex = '';
          activeDragBtn = null;
          if (d.armed && playable) {
            swipePlay(id, btn, d.dx < 0 ? -1 : 1);
          } else {
            // 没过阈值（或这张接不上）：松手后靠弹性过渡「啪」地弹回原位
            btn.style.setProperty('--tx', '0px');
            btn.style.setProperty('--rz', '0deg');
            if (d.armed && !playable) setStatus('这张和桌面牌的人物、地点、事件都对不上，<b>接不上</b>，拖不出去。换一张亮起来的，或点头牌区右上角的<b>摸牌</b>。');
          }
        }
        btn.addEventListener('pointerup', endDrag);
        btn.addEventListener('pointercancel', endDrag);
        btn.addEventListener('pointerleave', function(){
          if (drag && drag.active) return;
          btn.style.setProperty('--rx', '0deg');
          btn.style.setProperty('--ry', '0deg');
          btn.style.setProperty('--shx', '0px');
          btn.style.setProperty('--shy', '10px');
          btn.style.setProperty('--mx', '28%');
          btn.style.setProperty('--my', '16%');
          // 单张牌离开时也复位 Dock/磁吸偏移，避免残留上浮
          btn.style.setProperty('--dock', '1');
          btn.style.setProperty('--dy', '0px');
          btn.style.setProperty('--gx', '0px');
          btn.style.setProperty('--gy', '0px');
          btn.style.setProperty('--plx', '0px');
          btn.style.setProperty('--ply', '0px');
          btn.style.zIndex = '';
        });
      }

      // ---------- 滑动出牌：弹簧飞出归档 → 横向折叠到零宽 → 邻牌丝滑补位 → 走原出牌流程 ----------
      function swipePlay(id, btn, dir){
        if (state.busy || state.over) return;
        var rel = relations(id, state.top);
        if (!rel.length) return;
        stopTimer();
        state.busy = true;
        var wasBonus = state.inCritBonus;
        btn.classList.add('flinging');
        btn.style.setProperty('--tx', (dir * 200) + 'px');
        btn.style.setProperty('--rz', (dir * 13) + 'deg');
        btn.style.opacity = '0';
        setTimeout(function(){
          if (!btn.parentNode) return;
          var w = btn.offsetWidth;
          btn.style.width = w + 'px';
          btn.style.flexBasis = w + 'px';
          btn.style.minWidth = w + 'px';
          btn.classList.add('collapsing');
          void btn.offsetWidth; // 先把当前宽度钉死，再折到零，过渡才跑得起来
          btn.style.width = '0px';
          btn.style.flexBasis = '0px';
          btn.style.minWidth = '0px';
          btn.style.paddingLeft = '0px';
          btn.style.paddingRight = '0px';
          btn.style.borderLeftWidth = '0px';
          btn.style.borderRightWidth = '0px';
          btn.style.marginRight = '-12px'; // 连牌间距一起吃掉，邻牌严丝合缝补位
          setTimeout(function(){
            state.hand = state.hand.filter(function(x){ return x !== id; });
            state.played++;
            setTop(id, '你打出的');
            afterPlayerPlay(id, rel, wasBonus);
          }, 520);
        }, 300);
      }

      function renderHand(){
        handEl.innerHTML = '';
        state.hand.forEach(function(id){
          var c = CARDS[id];
          var rel = relations(id, state.top);
          var playable = rel.length > 0;
          var critReady = rel.length >= 2 && !state.inCritBonus;
          var btn = document.createElement('button');
          btn.className = 'hcard ' + (playable ? 'playable' : 'dim') + (critReady ? ' crit-ready' : '') + (state.lastArrived === id ? ' arriving' : '');
          btn.setAttribute('role', 'listitem');
          btn.setAttribute('aria-label', c.title + '，人物' + c.people[0] + '，地点' + c.place + '，事件' + c.event + (playable ? (critReady ? '，两项相同，可以接并触发回忆暴击' : '，可以接上') : '，暂时接不上'));
          btn.innerHTML =
            cornerHtml(c) +
            '<div class="l-photo"><img src="' + c.img + '" alt="' + c.title + '" /></div>' +
            '<div class="l-text">' +
              '<div class="h-title">' + c.title + '</div>' +
              handAnaHtml(id) +
              '<div class="band"></div>' +
            '</div>' +
            '<span class="swipe-tag">' + (playable ? '松手出牌' : '接不上') + '</span>';
          if (playable) {
            btn.addEventListener('click', function(){
              if (btn._swipeTs && Date.now() - btn._swipeTs < 400) return;
              onPlay(id, btn);
            });
          } else {
            btn.addEventListener('click', function(){
              if (btn._swipeTs && Date.now() - btn._swipeTs < 400) return;
              if (!state.busy && !state.over) setStatus('这张和桌面牌的人物、地点、事件都对不上，<b>接不上</b>。换一张亮起来的，或点头牌区右上角的<b>摸牌</b>。');
            });
          }
          addCardPhysics(btn, id, playable);
          handEl.appendChild(btn);
        });
        state.lastArrived = null;
        flapNum($('handCount'), state.hand.length);
        syncDrawBtn();
      }

      function setStatus(html){ statusEl.innerHTML = html; }
      function setTurn(text, thinking){
        turnChip.textContent = text;
        turnChip.classList.toggle('thinking', !!thinking);
      }
      function syncCounts(){
        setCount('momCount', state.mom);
        setCount('dadCount', state.dad);
        setCount('auntCount', state.aunt);
        setCount('deckCount', state.deck);
        $('drawDeckN').textContent = '牌堆 ' + state.deck;
        syncDrawBtn();
      }
      function syncDrawBtn(){
        var btn = $('drawBtn');
        var myTurn = !state.busy && !state.over;
        var anyPlayable = state.hand.some(function(id){ return relations(id, state.top).length > 0; });
        btn.classList.toggle('glow', myTurn && !anyPlayable && state.deck > 0);
        btn.disabled = state.over || state.deck <= 0;
      }
      function setActiveOpp(key){
        OPPONENTS.forEach(function(o){ $(o.el).classList.toggle('active', o.key === key); });
      }
      function hideEndBonus(){ $('endBonusBtn').hidden = true; }
      function closeCritOverlay(){
        var ov = $('critOverlay');
        ov.classList.remove('show'); ov.setAttribute('aria-hidden', 'true');
      }

      // ---------- 光学焦距刻度尺 + 瑞士表盘 ----------
      var TICKS = 121, TICK_SP = 12, tickEls = [];
      (function buildRuler(){
        var box = $('rulerTicks');
        for (var i = 0; i < TICKS; i++) {
          var t = document.createElement('div');
          t.className = 'tick' + (i % 10 === 0 ? ' major' : '');
          t.style.left = (i * TICK_SP) + 'px';
          box.appendChild(t);
          tickEls.push(t);
        }
      })();
      function gauss(d, sigma){ return Math.exp(-(d * d) / (2 * sigma * sigma)); }
      function paintRuler(){
        var ruler = $('ruler');
        var cx = ruler.clientWidth / 2;
        var progress = 1 - state.timeLeft / TURN_SECONDS;
        var idx = progress * (TICKS - 1);
        $('rulerTicks').style.transform = 'translateX(' + (cx - idx * TICK_SP) + 'px)';
        for (var i = 0; i < TICKS; i++) {
          var d = i - idx;
          var g = gauss(d, 3.4);
          var t = tickEls[i];
          t.style.height = (9 + 21 * g) + 'px';
          t.style.opacity = (0.32 + 0.68 * gauss(d, 20)).toFixed(2);
          t.style.background = g > 0.45 ? '#c99327' : (g > 0.12 ? '#b8934a' : '#a98f5f');
        }
      }
      function paintDial(){
        var cv = $('dialCv');
        var ctx = cv.getContext('2d');
        var W = cv.width, C = W / 2, R = C - 7;
        ctx.clearRect(0, 0, W, W);
        var active = Math.round(60 * state.timeLeft / TURN_SECONDS);
        var start = Math.PI * 0.75, sweep = Math.PI * 1.5;
        for (var i = 0; i < 60; i++) {
          var a = start + sweep * (i / 59);
          var on = i < active;
          var len = (i % 5 === 0) ? 11 : 6.5;
          var r1 = R - len, r0 = R;
          ctx.beginPath();
          ctx.moveTo(C + Math.cos(a) * r1, C + Math.sin(a) * r1);
          ctx.lineTo(C + Math.cos(a) * r0, C + Math.sin(a) * r0);
          ctx.lineWidth = i % 5 === 0 ? 2.6 : 1.5;
          ctx.strokeStyle = on ? (state.timeLeft <= 5 ? '#b03a1e' : '#9c4523') : 'rgba(146,112,58,.30)';
          ctx.stroke();
        }
        // 指针：指向当前进度端点
        var pa = start + sweep * ((active - 1) / 59);
        if (active > 0) {
          ctx.beginPath();
          ctx.moveTo(C + Math.cos(pa) * (R - 16), C + Math.sin(pa) * (R - 16));
          ctx.lineTo(C + Math.cos(pa) * (R - 3), C + Math.sin(pa) * (R - 3));
          ctx.lineWidth = 2.4;
          ctx.strokeStyle = state.timeLeft <= 5 ? '#b03a1e' : '#4a3823';
          ctx.stroke();
        }
        var dn = $('dialNum');
        dn.textContent = Math.ceil(state.timeLeft);
        dn.classList.toggle('low', state.timeLeft <= 5 && state.timeLeft > 0);
      }

      // ---------- 回合计时：每回合 20 秒 ----------
      function startTimer(){
        stopTimer();
        state.timeLeft = TURN_SECONDS;
        $('timerWrap').classList.remove('idle');
        paintTimer();
        state.timerId = setInterval(function(){
          state.timeLeft = Math.max(0, state.timeLeft - 0.2);
          paintTimer();
          if (state.timeLeft <= 0) { stopTimer(); onTimeout(); }
        }, 200);
      }
      function stopTimer(){
        if (state.timerId) { clearInterval(state.timerId); state.timerId = null; }
      }
      function pauseTimerIdle(){
        stopTimer();
        state.timeLeft = TURN_SECONDS;
        $('timerWrap').classList.add('idle');
        paintTimer._s = null;
        paintTimer();
        $('timerNum').classList.remove('low');
      }
      function paintTimer(){
        paintRuler();
        paintDial();
        var sec = Math.ceil(state.timeLeft);
        if (sec !== paintTimer._s) {
          paintTimer._s = sec;
          flapNum($('timerSec'), sec);
        }
        $('timerNum').classList.toggle('low', state.timeLeft <= 5);
      }
      function onTimeout(){
        if (state.over || state.busy) return;
        if (state.inCritBonus) {
          setStatus('时间到，暴击追加结束，轮到下一家。');
          endCritBonus();
          return;
        }
        var playable = state.hand.filter(function(id){ return relations(id, state.top).length > 0; });
        if (playable.length) {
          playable.sort(function(x, y){ return relations(y, state.top).length - relations(x, state.top).length; });
          setStatus('时间到，自动打出「' + CARDS[playable[0]].title + '」。');
          onPlay(playable[0], null);
        } else if (state.deck > 0) {
          setStatus('时间到，没有能接的牌，自动摸一张。');
          doDraw(true);
        } else {
          setStatus('时间到，牌堆也空了，跳过这一轮。');
          state.busy = true; syncDrawBtn();
          setTimeout(function(){ opponentTurn(0); }, 700);
        }
      }

      // ---------- 出牌 ----------
      function commitPlay(id, rel, wasBonus){
        state.hand = state.hand.filter(function(x){ return x !== id; });
        state.played++;
        setTop(id, '你打出的');
        // 大牌「吞」下新牌的回弹：融合落点的一下弹性起伏
        var bc = $('bigCard');
        if (bc && bc.animate && !REDUCED) {
          bc.animate([
            { transform:'perspective(1100px) rotateX(0deg) rotateY(0deg) scale(1)' },
            { transform:'perspective(1100px) rotateX(0deg) rotateY(0deg) scale(1.045)', offset:0.45 },
            { transform:'perspective(1100px) rotateX(0deg) rotateY(0deg) scale(1)' }
          ], { duration:420, easing:'cubic-bezier(0.34, 1.56, 0.64, 1)' });
        }
        afterPlayerPlay(id, rel, wasBonus);
      }

      // ---------- 出牌飞行：手牌克隆本身液态拉伸飞向大牌，落点贴合照片框淡出融进去（无任何附带小球） ----------
      function fusePlay(id, btn, rel, wasBonus){
        var frame = $('photoFrame').getBoundingClientRect();
        var r = btn.getBoundingClientRect();
        var cx0 = r.left + r.width / 2, cy0 = r.top + r.height / 2;
        var cx1 = frame.left + frame.width / 2, cy1 = frame.top + frame.height / 2;
        var dx = cx1 - cx0, dy = cy1 - cy0;
        var ang = Math.atan2(dy, dx) * 180 / Math.PI;
        // 飞行克隆：中途沿飞行方向液态拉伸（长/扁），落点前回缩，最后贴合照片框淡出=融进去
        var clone = btn.cloneNode(true);
        clone.classList.add('fuse-clone');
        clone.style.left = r.left + 'px'; clone.style.top = r.top + 'px';
        clone.style.width = r.width + 'px'; clone.style.height = r.height + 'px';
        ['--tx','--gx','--gy','--dy','--plx','--ply','--rx','--ry','--vx'].forEach(function(v){ clone.style.setProperty(v, v === '--rx' || v === '--ry' || v === '--vx' ? '0deg' : '0px'); });
        clone.style.setProperty('--dock', '1');
        clone.style.setProperty('--scx', '1');
        clone.style.setProperty('--scy', '1');
        document.body.appendChild(clone);
        btn.style.visibility = 'hidden';
        var D = 660, EASE = 'cubic-bezier(.3,.65,.3,1)';
        if (clone.animate) {
          clone.animate([
            { transform:'translate(0px,0px) rotate(0deg) scale(1,1)', opacity:'1' },
            { transform:'translate(' + (dx * 0.42).toFixed(1) + 'px,' + (dy * 0.42 - 26).toFixed(1) + 'px) rotate(' + (ang * 0.18).toFixed(1) + 'deg) scale(1.3,0.8)', opacity:'1', offset:0.42 },
            { transform:'translate(' + (dx * 0.78).toFixed(1) + 'px,' + (dy * 0.78).toFixed(1) + 'px) rotate(0deg) scale(0.88,1.1)', opacity:'1', offset:0.74 },
            { transform:'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px) rotate(0deg) scale(' + (frame.width / r.width).toFixed(2) + ',' + (frame.height / r.height).toFixed(2) + ')', opacity:'0' }
          ], { duration:D, easing:EASE, fill:'forwards' });
        }
        setTimeout(function(){
          if (clone.parentNode) clone.parentNode.removeChild(clone);
          commitPlay(id, rel, wasBonus);
        }, D + 30);
      }

      function onPlay(id, el){
        if (state.busy || state.over) return;
        var rel = relations(id, state.top);
        if (!rel.length) return;
        stopTimer();
        state.busy = true;
        var wasBonus = state.inCritBonus;
        if (el && el.animate && !REDUCED) { fusePlay(id, el, rel, wasBonus); return; }
        if (el) el.classList.add('leaving');
        setTimeout(function(){ commitPlay(id, rel, wasBonus); }, 200);
      }

      function afterPlayerPlay(id, rel, wasBonus){
        var c = CARDS[id];
        if (state.hand.length === 0) { renderHand(); syncCounts(); setTimeout(win, 650); return; }
        if (!wasBonus && rel.length >= 2) {
          state.critUsed++;
          state.inCritBonus = true;
          showCritOverlay(id, rel);
          return;
        }
        hideEndBonus();
        renderHand(); syncCounts();
        if (wasBonus) {
          setStatus('暴击追加的「' + c.title + '」接上了，追加结束，轮到下一家。');
        } else {
          setStatus('你用 <b>' + relText(rel) + '</b> 接上了「' + c.title + '」（只对上一项，不触发暴击）。');
        }
        setTimeout(function(){ opponentTurn(0); }, 1150);
      }

      function showCritOverlay(id, rel){
        var ov = $('critOverlay');
        $('critImg').src = CARDS[id].img;
        $('critSub').innerHTML = '这张牌和桌面牌有 <b>' + rel.length + ' 项标签相同</b>：' + relDetail(rel) + ' 都一样！<br />奖励：可以再出 1 张牌（追加的牌不能再触发暴击）。';
        ov.classList.add('show'); ov.setAttribute('aria-hidden', 'false');
        if (navigator.vibrate) navigator.vibrate(60);
        renderHand(); syncCounts();
      }
      $('critGoBtn').addEventListener('click', function(){
        if (!state.inCritBonus || state.over) return;
        closeCritOverlay();
        state.busy = false;
        $('endBonusBtn').hidden = false;
        setTurn('暴击追加 · 还是你出', false);
        setStatus('暴击触发！再出 1 张<b>亮起来</b>的牌，或点手牌区右上角<b>结束追加</b>。计时重新开始。');
        renderHand(); syncCounts();
        startTimer();
      });
      $('critEndBtn').addEventListener('click', function(){
        if (!state.inCritBonus || state.over) return;
        closeCritOverlay();
        endCritBonus();
      });
      function endCritBonus(){
        state.inCritBonus = false;
        hideEndBonus();
        state.busy = true;
        renderHand(); syncCounts();
        setTimeout(function(){ opponentTurn(0); }, 600);
      }
      $('endBonusBtn').addEventListener('click', function(){
        if (state.busy || state.over || !state.inCritBonus) return;
        stopTimer();
        endCritBonus();
      });

      // ---------- 对手回合：妈妈 → 爸爸 → 小姨 → 你 ----------
      function opponentTurn(idx){
        if (state.over) return;
        if (idx >= OPPONENTS.length) { yourTurn(); return; }
        var o = OPPONENTS[idx];
        var pool = state[o.poolKey];
        setActiveOpp(o.key);
        setTurn('轮到' + o.name, true);
        setStatus(o.name + '正在翻相册找能接的照片…');
        handEl.classList.add('locked');
        pauseTimerIdle();
        syncDrawBtn();
        setTimeout(function(){
          var pick = null, pickRel = null;
          for (var i = 0; i < pool.length; i++) {
            var rel = relations(pool[i], state.top);
            if (rel.length) { pick = pool[i]; pickRel = rel; break; }
          }
          if (pick) {
            pool.splice(pool.indexOf(pick), 1);
            state[o.countKey]--;
            setTop(pick, o.name + '打出的');
            var critNote = pickRel.length >= 2 ? ' 两项相同，本可暴击——' + o.name + '选择稳一手，只出这一张。' : '';
            setStatus(o.name + '用 <b>' + relText(pickRel) + '</b> 接上了「' + CARDS[pick].title + '」。' + critNote);
          } else if (state.deck > 0) {
            state.deck--;
            state[o.countKey]++;
            setStatus(o.name + '没有能接的，从牌堆 <b>摸了一张牌</b>。');
          } else {
            setStatus(o.name + '没有能接的，跳过这一轮。');
          }
          syncCounts();
          setTimeout(function(){ opponentTurn(idx + 1); }, 1150);
        }, 900);
      }

      function yourTurn(){
        if (state.over) return;
        state.busy = false;
        state.inCritBonus = false;
        hideEndBonus();
        setActiveOpp(null);
        handEl.classList.remove('locked');
        setTurn('轮到你了', false);
        renderHand(); syncCounts();
        var anyPlayable = state.hand.some(function(id){ return relations(id, state.top).length > 0; });
        if (anyPlayable) {
          setStatus('轮到你了，点一张 <b>亮起来</b> 的牌接上「' + CARDS[state.top].title + '」；红框的牌有两项相同，能触发暴击。20 秒内出牌。');
        } else {
          setStatus('手里没有能接的牌了，点头牌区右上角发亮的 <b>摸牌</b> 按钮摸一张。');
        }
        startTimer();
      }

      // ---------- 3D 卡片栈无限洗牌：顶卡划弧线飞出 → 顶点切层级绕回栈底 → 后两张弹性补位 ----------
      var deckCards = Array.prototype.slice.call(document.querySelectorAll('#deckStack .dc'));
      var shuffleBusy = false;
      function deckByPos(cls){
        for (var i = 0; i < deckCards.length; i++) if (deckCards[i].classList.contains(cls)) return deckCards[i];
        return null;
      }
      function deckAdvance(top, mid, bot){
        // 层级轮换：飞出的顶卡落到栈底，原第二张顶到顶位、原第三张升到第二位（CSS 弹性过渡负责顺滑补位）
        top.classList.remove('p0'); top.classList.add('p2');
        mid.classList.remove('p1'); mid.classList.add('p0');
        bot.classList.remove('p2'); bot.classList.add('p1');
      }
      function deckShuffle(){
        if (shuffleBusy || state.over) return;
        var top = deckByPos('p0'), mid = deckByPos('p1'), bot = deckByPos('p2');
        if (!top || !mid || !bot) return;
        if (REDUCED || !top.animate) { deckAdvance(top, mid, bot); return; }
        shuffleBusy = true;
        var D = 1350;
        // 弧线关键帧：带倾角划出 → 顶点(52%)处已绕到栈后 → 沉回栈底 p2 的静止位姿，首尾与位置类变换严丝合缝
        var anim = top.animate([
          { transform:'translate(0px, 0px) rotate(0deg) scale(1) translateZ(26px)' },
          { transform:'translate(30px, -28px) rotate(13deg) scale(1.04) translateZ(36px)', offset:0.32 },
          { transform:'translate(48px, -6px) rotate(21deg) scale(.99) translateZ(10px)', offset:0.52 },
          { transform:'translate(16px, 12px) rotate(9deg) scale(.94) translateZ(3px)', offset:0.78 },
          { transform:'translate(-4px, 6px) rotate(3deg) scale(.92) translateZ(0px)' }
        ], { duration:D, easing:'cubic-bezier(0.34, 1.35, 0.64, 1)', fill:'forwards' });
        // 飞到弧线顶点时瞬间切层级：顶卡切到栈底，后两张同时开始弹性上顶补位
        setTimeout(function(){ deckAdvance(top, mid, bot); }, Math.round(D * 0.52));
        var released = false;
        function release(){
          if (released) return;
          released = true;
          try { anim.cancel(); } catch (e) {}
          shuffleBusy = false;
        }
        anim.onfinish = function(){ setTimeout(release, 80); };
        setTimeout(release, D + 600); // 兜底：动画异常时也要解锁
      }
      // 无限循环：每 2.5 秒洗一次，节奏舒缓
      if (!REDUCED) {
        setTimeout(function(){
          deckShuffle();
          setInterval(deckShuffle, 2500);
        }, 900);
      }

      // ---------- 摸牌：3D 牌栈洗牌补位 + 顶卡弧线飞入手牌 ----------
      function doDraw(fromAuto){
        if (state.busy || state.over || state.deck <= 0) return;
        stopTimer();
        state.busy = true; syncDrawBtn();
        var id = state.drawPool.shift();
        flyCardToHand(function(){
          state.deck--;
          if (id) {
            state.hand.push(id);
            state.lastArrived = id;
            setStatus('你从牌堆摸到了「' + CARDS[id].title + '」（人物 ' + CARDS[id].people[0] + ' / 地点 ' + CARDS[id].place + ' / 事件 ' + CARDS[id].event + '），看看能不能接上。');
          } else {
            setStatus('牌堆摸空了，这一轮先跳过。');
            syncCounts();
            setTimeout(function(){ opponentTurn(0); }, 800);
            return;
          }
          renderHand(); syncCounts();
          var anyPlayable = state.hand.some(function(x){ return relations(x, state.top).length > 0; });
          if (state.inCritBonus) {
            state.busy = false; syncDrawBtn(); startTimer();
          } else if (!anyPlayable || fromAuto) {
            setTimeout(function(){ opponentTurn(0); }, 900);
          } else {
            state.busy = false; syncDrawBtn(); startTimer();
          }
        });
      }
      $('drawBtn').addEventListener('click', function(){ doDraw(false); });

      function flyCardToHand(done){
        deckShuffle(); // 摸牌同时触发一次牌栈洗牌：顶卡划弧绕回栈底，后两张自动补位
        var deckEl = $('deckPile'), handRectEl = $('hand');
        var d = deckEl.getBoundingClientRect();
        var h = handRectEl.getBoundingClientRect();
        var x0 = d.left + d.width / 2 - 26, y0 = d.top;
        var x1 = h.left + h.width / 2 - 26, y1 = h.top + 6;
        var dx = x1 - x0, dy = y1 - y0;
        var fly = document.createElement('div');
        fly.className = 'fly-card';
        fly.style.left = x0 + 'px';
        fly.style.top = y0 + 'px';
        document.body.appendChild(fly);
        var finished = false;
        function finish(){
          if (finished) return;
          finished = true;
          if (fly.parentNode) fly.parentNode.removeChild(fly);
          done();
        }
        if (fly.animate && !REDUCED) {
          var anim = fly.animate([
            { transform:'translate(0px, 0px) rotate(-4deg) scale(1)', opacity:'1' },
            { transform:'translate(' + (dx * 0.45) + 'px, ' + (dy * 0.45 - 84) + 'px) rotate(9deg) scale(1.07)', opacity:'1', offset:0.52 },
            { transform:'translate(' + (dx * 0.82) + 'px, ' + (dy * 0.82 - 26) + 'px) rotate(3deg) scale(.98)', opacity:'.9', offset:0.8 },
            { transform:'translate(' + dx + 'px, ' + dy + 'px) rotate(0deg) scale(.9)', opacity:'.3' }
          ], { duration:640, easing:'cubic-bezier(0.34, 1.56, 0.64, 1)' });
          anim.onfinish = finish;
          setTimeout(finish, 760);
        } else {
          fly.style.transition = 'all .55s cubic-bezier(0.34, 1.56, 0.64, 1)';
          requestAnimationFrame(function(){
            requestAnimationFrame(function(){
              fly.style.left = x1 + 'px';
              fly.style.top = y1 + 'px';
              fly.style.transform = 'rotate(6deg) scale(.92)';
              fly.style.opacity = '.35';
            });
          });
          setTimeout(finish, 580);
        }
      }

      // ---------- 磁力微点向量场 ----------
      (function dotField(){
        var cv = $('dotField'), zone = $('tableZone');
        if (!cv || !zone || REDUCED) return;
        var ctx = cv.getContext('2d');
        var dots = [], W = 0, H = 0, SP = 26;
        var pointer = null;
        function resize(){
          var r = zone.getBoundingClientRect();
          var dpr = Math.min(window.devicePixelRatio || 1, 2);
          W = r.width; H = r.height;
          cv.width = W * dpr; cv.height = H * dpr;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          dots = [];
          for (var y = SP / 2; y < H; y += SP) {
            for (var x = SP / 2; x < W; x += SP) {
              dots.push({ x:x, y:y, ox:0, oy:0, g:0 });
            }
          }
        }
        resize();
        window.addEventListener('resize', resize);
        zone.addEventListener('mousemove', function(e){
          var r = zone.getBoundingClientRect();
          pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
        });
        zone.addEventListener('mouseleave', function(){ pointer = null; });
        (function frame(){
          ctx.clearRect(0, 0, W, H);
          for (var i = 0; i < dots.length; i++) {
            var p = dots[i];
            var tx = 0, ty = 0, tg = 0;
            if (pointer) {
              var dx = p.x - pointer.x, dy = p.y - pointer.y;
              var dist = Math.sqrt(dx * dx + dy * dy) || 1;
              tg = Math.exp(-(dist * dist) / (2 * 115 * 115));
              tx = (dx / dist) * tg * 15;
              ty = (dy / dist) * tg * 15;
            }
            p.ox += (tx - p.ox) * 0.075;
            p.oy += (ty - p.oy) * 0.075;
            p.g += (tg - p.g) * 0.075;
            var rr = 1.15 + p.g * 2.3;
            var blue = Math.round(p.g * 255);
            ctx.beginPath();
            ctx.arc(p.x + p.ox, p.y + p.oy, rr, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(' + Math.round(146 - p.g * 92) + ',' + Math.round(112 + p.g * 42) + ',' + Math.round(58 + p.g * 162) + ',' + (0.16 + p.g * 0.55).toFixed(2) + ')';
            ctx.fill();
          }
          requestAnimationFrame(frame);
        })();
      })();

      // ---------- 结算 ----------
      function win(){
        state.over = true;
        stopTimer(); pauseTimerIdle();
        $('winImg').src = CARDS[state.top].img;
        $('winStats').innerHTML =
          '这一局你一共接出了 <b>' + state.played + ' 张</b>照片，' +
          '触发了 <b>' + state.critUsed + ' 次</b>回忆暴击。<br />' +
          '妈妈还剩 ' + state.mom + ' 张，爸爸还剩 ' + state.dad + ' 张，小姨还剩 ' + state.aunt + ' 张——这本相册，你翻得最快。';
        var ov = $('winOverlay');
        ov.classList.add('show'); ov.setAttribute('aria-hidden', 'false');
      }
      $('againBtn').addEventListener('click', function(){ location.reload(); });

      // ---------- 桌面大牌：黑钛 3D 反光（指针同时驱动倾角、高光位移与投影漂移） ----------
      (function bigCardGlare(){
        var bc = $('bigCard');
        if (!bc || REDUCED) return;
        bc.addEventListener('pointermove', function(e){
          var r = bc.getBoundingClientRect();
          var fx = (e.clientX - r.left) / r.width;
          var fy = (e.clientY - r.top) / r.height;
          bc.style.setProperty('--mx', (fx * 100).toFixed(1) + '%');
          bc.style.setProperty('--my', (fy * 100).toFixed(1) + '%');
          bc.style.setProperty('--ang', (95 + fx * 70).toFixed(1) + 'deg');
          bc.style.setProperty('--ry', ((fx - 0.5) * 7).toFixed(2) + 'deg');
          bc.style.setProperty('--rx', (-(fy - 0.5) * 6).toFixed(2) + 'deg');
          bc.style.setProperty('--bshx', (-(fx - 0.5) * 16).toFixed(1) + 'px');
          bc.style.setProperty('--bshy', ((fy - 0.5) * 10).toFixed(1) + 'px');
        });
        bc.addEventListener('pointerleave', function(){
          bc.style.setProperty('--rx', '0deg');
          bc.style.setProperty('--ry', '0deg');
          bc.style.setProperty('--mx', '30%');
          bc.style.setProperty('--my', '20%');
          bc.style.setProperty('--bshx', '0px');
          bc.style.setProperty('--bshy', '0px');
        });
      })();

      // ---------- 手牌区力场：高斯距离放大 Dock + 磁吸视差（只作用于手牌区，牌堆不参与） ----------
      var activeDragBtn = null;
      function gaussD(d, s){ return Math.exp(-(d * d) / (2 * s * s)); }
      (function handField(){
        if (REDUCED) return;
        handEl.addEventListener('pointermove', function(e){
          if (e.pointerType === 'touch' || activeDragBtn || handEl.classList.contains('locked')) return;
          var cards = handEl.children;
          for (var i = 0; i < cards.length; i++) {
            var el = cards[i];
            var r = el.getBoundingClientRect();
            var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            var dx = e.clientX - cx, dy = e.clientY - cy;
            // Dock：高斯曲线按指针水平距离连续缩放 + 轻微上浮，整排像水面起伏（σ 收紧到 55，同一时刻只有一张明显放大）
            var g = gaussD(dx, 55);
            el.style.setProperty('--dock', (1 + 0.12 * g).toFixed(3));
            el.style.setProperty('--dy', (-4 * g).toFixed(1) + 'px');
            el.style.zIndex = g > 0.03 ? String(2 + Math.round(g * 6)) : '';
            // 磁吸：引力半径内整牌被柔和吸向指针（限幅 6px），照片层与文字层按不同比例跟随=分层视差
            var dist = Math.sqrt(dx * dx + dy * dy), R = 120;
            if (dist < R && dist > 0.01) {
              var pull = 1 - dist / R;
              var gx = dx * 0.09 * pull, gy = dy * 0.12 * pull;
              var m = Math.sqrt(gx * gx + gy * gy);
              if (m > 6) { gx = gx / m * 6; gy = gy / m * 6; }
              el.style.setProperty('--gx', gx.toFixed(1) + 'px');
              el.style.setProperty('--gy', gy.toFixed(1) + 'px');
              el.style.setProperty('--plx', (dx * 0.028 * pull).toFixed(1) + 'px');
              el.style.setProperty('--ply', (dy * 0.028 * pull).toFixed(1) + 'px');
            } else {
              el.style.setProperty('--gx', '0px');
              el.style.setProperty('--gy', '0px');
              el.style.setProperty('--plx', '0px');
              el.style.setProperty('--ply', '0px');
            }
          }
        });
        handEl.addEventListener('pointerleave', function(){
          var cards = handEl.children;
          for (var i = 0; i < cards.length; i++) {
            var el = cards[i];
            el.style.setProperty('--dock', '1');
            el.style.setProperty('--dy', '0px');
            el.style.setProperty('--gx', '0px');
            el.style.setProperty('--gy', '0px');
            el.style.setProperty('--plx', '0px');
            el.style.setProperty('--ply', '0px');
            el.style.zIndex = '';
          }
        });
      })();

      // ---------- 摸牌按钮：磁吸视差（指针靠近时柔和吸附，离开回弹） ----------
      (function magnetDrawBtn(){
        var btn = $('drawBtn');
        if (!btn || REDUCED) return;
        var head = document.querySelector('.hand-head');
        if (!head) return;
        head.addEventListener('pointermove', function(e){
          if (e.pointerType === 'touch') return;
          var r = btn.getBoundingClientRect();
          var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          var dx = e.clientX - cx, dy = e.clientY - cy;
          var d = Math.sqrt(dx * dx + dy * dy), R = 115;
          if (d < R) {
            var k = 1 - d / R;
            btn.style.transform = 'translate(' + (dx * 0.16 * k).toFixed(1) + 'px,' + (dy * 0.3 * k).toFixed(1) + 'px)';
          } else {
            btn.style.transform = '';
          }
        });
        head.addEventListener('pointerleave', function(){ btn.style.transform = ''; });
      })();

      // ---------- 开局 ----------
      setTop('beach', '妈妈开局');
      state.total = 1;
      renderHand(); syncCounts();
      setStatus('妈妈用「海边日落全家福」开了局。看顶部栏的接牌条件，点一张 <b>亮起来</b> 的牌接上它，红框牌两项相同可触发暴击。');
      paintTimer();
      startTimer();
    