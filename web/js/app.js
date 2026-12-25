// 搜救員畫面。流程與正確答案都由後端決定，這裡只負責顯示與送出操作
(function (N) {
  const $ = id => document.getElementById(id);
  const { el: element, title, chapter } = N.ui;
  const center = $('center'), subtitle = $('subtitle'), hint = $('hint'), keys = $('keys'), hud = $('hud'),
    tint = $('tint'), iris = $('iris'), overlay = $('overlay'), corner = $('corner'), toast = $('toast'),
    scope = $('scope'), compass = $('compass'), ring = $('ring');
  let world;
  try {
    // 首頁鏡頭站在塔下，望向塔頂的路上不種樹
    world = N.createWorld({ keepClear: (x, z) => x > 0 && x < 62 && Math.abs(z + 2) < 17 });
  } catch (error) {
    center.textContent = '無法啟動 3D：' + error.message;
    return;
  }
  const { renderer, scene, camera, rig, flash, victim } = world;
  const book = N.createNotebook(camera);
  const cabin = N.createCabin(scene, renderer);
  N.createTower(scene, world.height);
  const rescuers = N.createRescue(world), props = N.createProps(scene, camera, cabin);
  const ease = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  // 開發用：?scene=walk 或 ?scene=phone 直接看該場景，不連後端
  const jump = new URLSearchParams(location.search).get('scene');

  const REASONS = {
    stop_console: '你按下了停止', stop_phone: '受困者按下了緊急停止', lost_console: '主控台曾經斷線',
    lost_phone: '手機斷線', lost_device: '主控板斷線', device_timeout: '主控板沒有回應指令', device_error: '主控板回報錯誤'
  };
  const CHECKS = { phone: '手機', board: '主控板', oled: 'OLED 螢幕', dht: '溫濕度感測', light: '燈光與光感測', buzzer: '蜂鳴器' };
  const RESULTS = { completed: '完成', completed_no_reply: '完成（未確認）', cancelled: '取消', interrupted: '中斷' };
  const GROUP = { walk: 'indoor', phone: 'indoor', call: 'indoor' };
  const NO_STOP = ['idle', 'pairing', 'paused', 'done'];
  const SCENE_OF = {
    idle: 'home', pairing: 'pairing', check: 'check', search: 'search', found: 'search', receiving: 'search',
    decoding: 'search', dispatch: 'indoor', rescue: 'rescue', done: 'result'
  };

  const settings = Object.assign({ hard: false, fog: 80, volume: 50 }, JSON.parse(localStorage.getItem('settings') || '{}'));
  N.audio.setVolume(settings.volume / 100);
  const save = () => localStorage.setItem('settings', JSON.stringify(settings));

  let S = null;            // 後端送來的最新狀態
  let state = '', t = 0, yaw = 0, targetYaw = 0, lit = true, open = false, lightOn = false, direction = 0;
  let hang = -1, walkFrom = 0, wiping = null, grading = false, waiting = [], pairInfo = null;
  let choosing = false, finaleAt = 0, drawn = '', introduced = false, announced = '', idleAt = 0, page = '', lean = 0, rung = false;
  const held = {};

  // ---------- 畫面工具 ----------
  // 提示只有幾個字和鍵帽；操作過就熄滅，停住一陣子才再亮
  function say(text, chips = []) {
    if (hint.textContent !== text || chips.length !== keys.childNodes.length) wake();
    hint.textContent = text;
    keys.textContent = '';
    chips.forEach(([key, label, action, holdName]) => {
      const b = element('button');
      b.append(element('kbd', '', key), element('span', '', label));
      if (holdName) {
        b.onpointerdown = () => { held[holdName] = true; steer(); };
        b.onpointerup = b.onpointerleave = b.onpointercancel = () => { held[holdName] = false; steer(); };
      } else {
        b.onclick = () => { b.blur(); used(); action(); };
      }
      keys.appendChild(b);
    });
    hud.classList.toggle('empty', !text && !chips.length);
  }
  function button(text, action, parent = center) {
    const b = element('button', '', text);
    b.onclick = () => { b.blur(); N.audio.unlock(); action(b); };
    parent.appendChild(b);
    return b;
  }
  function wake() { hud.classList.remove('spent'); idleAt = Infinity; }
  function used() { hud.classList.add('spent'); idleAt = performance.now() + 8000; }
  function speak(text) {
    if (subtitle.textContent === text) return;
    subtitle.textContent = '';
    if (text) subtitle.append(element('span', 'line', text));
  }
  // 內容相同就不重畫，動畫才不會一直重來
  function changed(key) { if (drawn === key) return false; drawn = key; return true; }
  function clear() {
    center.textContent = '';
    center.className = '';
    drawn = page = '';
    choosing = false;
    speak('');
    say('');
    held.a = held.d = false;
    direction = 0;
  }
  let toastTimer;
  function notify(text) {
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
  }
  // 轉場：畫面跟著場景動作暗下，全黑時執行 change；結束後再對一次後端狀態
  function wipe(change) {
    if (!wiping) wiping = { t: 0, change };
  }

  // ---------- 後端 ----------
  let connected = true, link = { send: () => false };
  function onMessage(type, p) {
    if (type === 'state') {
      if (S && S.state === 'rescue' && p.state === 'done') finaleAt = performance.now();
      else if (p.state !== 'done') finaleAt = 0;
      N.rescueClock.set(p.rescue);
      S = p;
      announce();
      sync();
      drawMotor();
    }
    else if (type === 'angle') targetYaw = p.deg;
    else if (type === 'light') {
      lightOn = p.on;
      spotting();
      if (p.on && S && S.bearing === null) world.placeVictim(targetYaw);   // 還沒鎖定前，光就在目前照的方向
    }
    else if (type === 'capture') { waiting = []; if (!grading) book.reset(p.length); }
    else if (type === 'rx') { waiting.push(p); }
    else if (type === 'graded') grade(p.ok);
    else if (type === 'whistle') { N.audio.whistle(p.on); if (p.on) notify('遠方傳來哨音'); }
    else if (type === 'refused') { props.refuse(); speak('山區起霧，直升機無法起飛，請改派地面隊。'); }
    else if (type === 'note') notify(p.text);
    else if (type === 'error') { notify(p.text); if (p.type === 'answer') grading = false; }
  }

  // 重要階段的短標題，同一場只出現一次
  function announce() {
    const now = S.state === 'found' || (S.found && S.state === 'receiving') ? 'found' : S.state === 'decoding' ? 'decoding' : '';
    if (S.state === 'search' || S.state === 'pairing') announced = '';
    if (!now || announced === now || announced === 'decoding' || open) return;
    announced = now;
    if (now === 'found') chapter('找到受困者');
    else chapter('收到完整訊號');
  }

  // 讓畫面跟上後端狀態；可重複呼叫
  function sync() {
    if (!S || jump) return;
    showOverlay();
    spotting();
    if (S.bearing !== null) world.placeVictim(S.bearing);
    if (S.state === 'paused') { N.audio.whistle(false); return; }
    if (wiping || grading) return;
    const want = SCENE_OF[S.state], now = GROUP[state] || state;
    if (want === now) {
      if (want === 'pairing' || want === 'check') drawDuty(center, want);
      if (want === 'search') searchHud();
      return;
    }
    if (want === 'indoor' && now === 'search') walk();
    else if (want === 'indoor') wipe(walk);
    else if (want === 'rescue' && state === 'call') answerCall();
    else if (want === 'result' && state === 'rescue' && finaleAt) return;   // 等動畫播完
    else wipe({ home, pairing, check, search, rescue, result }[want]);
  }

  function showOverlay() {
    const paused = S && S.state === 'paused';
    overlay.className = !connected ? 'show lost' : paused ? 'show' : '';
    center.style.visibility = connected && paused ? 'hidden' : '';
    if (connected && paused) {
      drawDuty(overlay, 'paused');
      return;
    }
    overlay.textContent = '';
    if (!connected) overlay.append(element('p', '', '後端沒有回應，重新連線中'));
  }

  // ---------- 首頁：塔下的路標 ----------
  const start = () => link.send('new_mission', { hard: settings.hard, fog_threshold: settings.fog });
  const signs = [
    [1.34, 2.1, .44, 116, .02, '開始搜救', start],
    [.85, 1.9, .34, 96, -.025, '難度', () => { settings.hard = !settings.hard; save(); writeSigns(); }],
    [.44, 1.32, .31, 120, .03, '紀錄', records],
    [.07, 1.32, .31, 120, -.02, '設定', openSettings],
    [-.27, 1.2, .26, 112, .015, '全螢幕', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => notify('這個瀏覽器不支援全螢幕'))]
  ].map(([y, w, h, size, tilt, text, action]) => {
    const b = props.board(y, w, h, size, tilt);
    return Object.assign(b, { text, spot: props.spot(text, b.middle, b.size, action) });
  });
  function writeSigns() {
    signs.forEach(b => b.write(b.text, b.text === '難度' ? (settings.hard ? '困難' : '簡易') : ''));
    signs[1].spot.b.textContent = '難度：' + (settings.hard ? '困難' : '簡易');
  }
  writeSigns();
  document.fonts.load('600 40px "Mountain Serif"').then(writeSigns);

  function home() {
    state = 'home'; clear(); open = false; lit = true; lightOn = false;
    cabin.door.rotation.y = 0; cabin.hangUp(); book.reset();
    center.className = 'home' + (introduced ? ' seen' : '');
    introduced = true;
    center.append(title('夜山尋光'));
  }
  // 離開首頁、翻開日誌
  function turnTo(name, draw) {
    if (wiping) { wiping.next = () => turnTo(name, draw); return; }   // 轉場中按的先記住，結束後接著做
    wipe(() => { center.textContent = ''; center.className = ''; drawn = ''; page = name; if (name) draw(); else home(); });
  }
  function openSettings() { turnTo('settings', () => drawDuty(center, 'settings')); }

  // 日誌：左頁是歷次任務，右頁是選到的那一次的過程
  function ledger(name) {
    const box = element('section', 'ledger ' + name), left = element('div', 'leaf'), right = element('div', 'leaf'), marks = element('div', 'marks-row');
    box.append(left, right, marks);
    center.append(box);
    return { left, right, marks };
  }
  function records() {
    turnTo('records', async () => {
      const { left, right, marks } = ledger('list');
      button('回首頁', () => turnTo('', null), marks);
      left.append(element('h2', '', '任務紀錄'));
      const table = element('div', 'rows');
      left.append(table);
      try {
        const rows = await (await fetch('/api/missions')).json();
        if (!rows.length) table.textContent = '還沒有紀錄';
        rows.forEach((r, i) => {
          const line = element('button', 'row');
          [new Date(r.started * 1000).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }),
            r.word || '—', (RESULTS[r.result] || r.result) + (r.simulated ? '・模擬' : ''), r.seconds === null ? '—' : r.seconds + ' 秒']
            .forEach(text => line.append(element('span', '', text)));
          line.onclick = () => {
            table.querySelectorAll('.on').forEach(x => x.classList.remove('on'));
            line.classList.add('on');
            missionLog(r, right);
          };
          table.append(line);
          if (!i) line.click();
        });
      } catch (error) {
        table.textContent = '讀取失敗：' + error.message;
      }
    });
  }
  async function missionLog(r, leaf) {
    const list = element('div', 'rows log');
    leaf.textContent = '';
    leaf.append(element('h2', '', `第 ${r.id} 次　答錯 ${r.wrong} 次`), list);
    try {
      const log = await (await fetch('/api/missions/' + r.id)).json();
      const lines = [
        ...log.events.map(e => [e.ts, e.source, e.name, e.detail === '{}' ? '' : e.detail]),
        ...log.commands.map(c => [c.ts, '指令', c.name, c.status + (c.latency_ms === null ? '' : ' ' + c.latency_ms + ' ms')])
      ].sort((a, b) => a[0] - b[0]);
      lines.forEach(([ts, ...rest]) => {
        const line = element('div', 'row');
        [new Date(ts * 1000).toLocaleTimeString('zh-TW', { hour12: false }), ...rest].forEach(text => line.append(element('span', '', text)));
        list.append(line);
      });
    } catch (error) {
      list.textContent = '讀取失敗：' + error.message;
    }
  }

  // ---------- 日誌的值勤頁：配對、出發前檢查、暫停、設定 ----------
  // 每一項的狀態與寫在後面的小字
  function marksOf(mode) {
    const wait = ['wait', ''], link2 = (up, ready, text) => up ? [ready ? 'ok' : 'run', text] : wait;
    if (mode === 'pairing') return { phone: link2(S.online.phone, S.ready, S.ready ? '' : '準備中'), board: link2(S.online.device, true, S.simulated ? '模擬' : '') };
    if (mode === 'paused') return { phone: S.online.phone ? ['ok', ''] : ['fail', '斷線'], board: S.online.device ? ['ok', ''] : ['fail', '斷線'] };
    return Object.fromEntries(Object.keys(CHECKS).map(key => {
      const c = S.checks[key] || { status: 'wait' };
      return [key, [c.status, c.status === 'fail' ? c.detail || '異常' : '']];
    }));
  }
  const PEN = { ok: 'M4 13l5 6L21 3', fail: 'M5 5l14 14M19 4L5 20', run: 'M5 12h14', ask: 'M5 12h14' };
  let penned = {};   // 已經寫上的記號，重畫時不再重寫一次
  function checklist(info) {
    const list = element('ul', 'checks');
    Object.entries(CHECKS).forEach(([key, name]) => {
      const [mark, text] = info[key] || ['wait', ''];
      if (!info[key] && S.state === 'paused') return;   // 暫停時只看兩個連線
      const line = element('li', mark), pen = N.ui.svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
      N.ui.svg('rect', { x: 2, y: 4, width: 18, height: 17 }, pen);
      if (PEN[mark]) N.ui.svg('path', { d: PEN[mark], pathLength: 1, class: penned[key] === mark ? '' : 'new' }, pen);
      penned[key] = mark;
      line.append(pen, element('span', '', name), element('small', '', text));
      list.append(line);
    });
    return list;
  }
  const DIALS = [{ key: 'fog', name: '起霧濕度', min: 30, max: 100 }, { key: 'volume', name: '音量', min: 0, max: 100 }];
  // 頁角的鋼筆速寫：瞭望台
  function sketch() {
    const s = N.ui.svg('svg', { viewBox: '0 0 200 210', class: 'sketch', 'aria-hidden': 'true' });
    ['M62 58L100 34L138 58ZM70 58V82H130V58M85 58V82M100 58V82M115 58V82', 'M54 84H146M56 72V84M144 72V84M54 72H68M132 72H146',
      'M66 86L44 194M134 86L156 194M88 86L82 194M112 86L118 194', 'M61 110L145 138M139 110L55 138M55 138L151 168M145 138L49 168M49 168L156 194M151 168L44 194',
      'M8 196C40 190 60 198 100 195S170 190 194 197', 'M20 194L30 160L40 194M24 180H36M164 194L174 166L184 194M168 182H180', 'M138 66L190 50M138 70L192 74']
      .forEach((d, i) => { N.ui.svg('path', { d, pathLength: 1 }, s).style.animationDelay = i * .12 + 's'; });
    return s;
  }
  // 馬達方向：燈放右邊，由主控板掃描判斷左右有沒有相反
  let motorLine;
  function drawMotor() {
    if (page !== 'settings' || !motorLine || !S) return;
    const m = S.motor || {}, running = m.status === 'run', key = JSON.stringify([m, S.online.device]);
    if (motorLine.dataset.key === key) return;
    motorLine.dataset.key = key;
    motorLine.textContent = '';
    motorLine.append(element('span', '', '馬達方向'));
    button(running ? '停止' : '自動校正', () => link.send(running ? 'direction_stop' : 'direction'), motorLine);
    motorLine.append(element('small', '', !S.online.device ? '主控板沒有連線' : m.text || '先把求救燈放在右邊'));
  }
  function closeSettings() {
    if (S && S.motor && S.motor.status === 'run') link.send('direction_stop');
    turnTo('', null);
  }
  function drawDuty(host, mode) {
    const info = mode === 'settings' ? {} : marksOf(mode);
    const key = JSON.stringify([mode, info, S && S.ready, mode === 'pairing' && pairInfo && pairInfo.code, mode === 'paused' && S.reason]);
    if (host.dataset.key === key && host.firstChild) return;
    const again = host.dataset.mode === mode && host.firstChild;
    if (!again) penned = {};
    host.dataset.key = key;
    host.dataset.mode = mode;
    host.textContent = '';
    const page2 = element('section', 'ledger duty' + (again ? ' still' : '')), left = element('div', 'leaf slip ' + mode), right = element('div', 'leaf'), marks = element('div', 'marks-row');
    page2.append(left, right, marks);
    if (mode === 'pairing') {
      const ready = S.ready && S.online.device;
      if (pairInfo) {
        const qr = element('img');
        qr.src = pairInfo.qr;
        qr.alt = '手機配對 QR code，網址 ' + pairInfo.url;
        left.append(qr, element('b', 'code', pairInfo.code), element('small', '', pairInfo.url.replace(/^https?:\/\//, '')));
      }
      right.append(element('h2', '', '出發前檢查'), checklist(info));
      if (!ready) right.append(element('p', 'aside', !S.online.phone ? '用手機掃描左頁' : !S.ready ? '等受困者準備' : '等主控板連線'));
      if (ready) button('開始自檢', () => link.send('start_check'), marks);
      button('回首頁', () => link.send('end'), marks);
    } else if (mode === 'check') {
      const failed = Object.keys(info).some(k => info[k][0] === 'fail'), ask = info.buzzer[0] === 'ask';
      left.append(sketch());
      right.append(element('h2', '', '出發前檢查'), checklist(info));
      if (ask) {
        const row = element('p', 'answers');
        row.append(element('span', '', '聽到嗶聲了嗎？'));
        button('聽到了', () => link.send('heard', { ok: true }), row);
        button('沒聽到', () => link.send('heard', { ok: false }), row);
        right.append(row);
      }
      if (failed) button('重新檢查', () => link.send('start_check'), marks);
    } else if (mode === 'paused') {
      left.append(sketch());
      right.append(element('h2', 'fault', '任務暫停'), element('p', '', REASONS[S.reason] || S.reason), checklist(info));
      if (S.online.phone && S.online.device) button('繼續任務', () => link.send('resume'), marks);
      else right.append(element('p', 'aside', '等裝置連回來'));
      button('結束任務', () => link.send('end'), marks);
    } else {
      left.append(sketch());
      right.append(element('h2', '', '設定'));
      DIALS.forEach(k => {
        const line = element('label', 'ruler'), value = element('b', '', settings[k.key] + '%'), input = element('input');
        Object.assign(input, { type: 'range', min: k.min, max: k.max, value: settings[k.key] });
        line.append(element('span', '', k.name), value, input);
        right.append(line);
        input.oninput = () => {
          settings[k.key] = Number(input.value);
          value.textContent = input.value + '%';
          N.audio.setVolume(settings.volume / 100);
          save();
        };
      });
      motorLine = element('div', 'motor');
      right.append(motorLine);
      drawMotor();
      button('完成', closeSettings, marks);
    }
    host.append(page2);
  }
  function pairing() {
    state = 'pairing'; clear();
    book.reset(); cabin.hangUp(); cabin.door.rotation.y = 0; lit = true; open = false;
    drawDuty(center, 'pairing');
    if (!pairInfo) fetch('/api/pairing').then(r => r.json()).then(p => { pairInfo = p; if (state === 'pairing') drawDuty(center, 'pairing'); })
      .catch(() => notify('讀不到配對資料'));
  }
  function check() { state = 'check'; clear(); drawDuty(center, 'check'); }

  // ---------- 搜尋與解碼 ----------
  function search() {
    state = 'search'; clear(); open = false;
    cabin.door.rotation.y = 0;
    searchHud();
  }
  const scanText = () => lightOn ? '看到光，停住' : '';
  // 連續照到光的進度：圍著光點的圓環，後端判定滿 3 秒才算找到
  function spotting() {
    const on = lightOn && !!S && S.state === 'search' && state === 'search';
    ring.style.setProperty('--spot', (S && S.spot_seconds || 3) + 's');
    ring.classList.toggle('on', on);
    if (S && S.state === 'search' && state === 'search' && !open) hint.textContent = scanText();
  }
  function searchHud() {
    const scanning = S.state === 'search';
    if (!open) {
      const chips = scanning ? [['A', '', null, 'a'], ['D', '轉動', null, 'd']] : S.found ? [['N', '記錄', toggleBook]] : [];
      chips.push(['L', '燈', () => { lit = !lit; }]);
      // 正在按住方向鍵時不重畫，避免按鈕被換掉而收不到放開
      if (!(scanning && (held.a || held.d))) say(scanning ? scanText() : S.found ? '' : '對準中', chips);
    } else if (S.hard) {
      say('', [['.', '點', () => symbol('.')], ['-', '劃', () => symbol('-')], ['空白', '下一字', () => book.nextRow()],
        ['⌫', '擦掉', () => book.erase()], ['Enter', '送出', submit], ['Tab', '收起', toggleBook]]);
    } else {
      say(S.state === 'decoding' ? '寫下解讀' : '抄寫中', [['⌫', '擦掉', () => book.erase()], ['Enter', '送出', submit], ['Tab', '收起', toggleBook]]);
    }
  }
  function steer() {
    const next = state === 'search' && !open && S && S.state === 'search' ? (held.d ? 1 : 0) - (held.a ? 1 : 0) : 0;
    if (next === direction) return;
    direction = next;
    if (S && S.state === 'search') link.send('turn', { dir: next });
  }
  function toggleBook() {
    if (grading || !S.found) return;
    open = !open;
    held.a = held.d = false;
    if (open && S.state === 'found') link.send('open_book');
    searchHud();
  }
  function symbol(s) { if (!grading) book.addSymbol(s); }
  function submit() {
    if (grading || book.busy) return;
    if (book.answer.length < S.length) { notify('還要 ' + (S.length - book.answer.length) + ' 個字母'); return; }
    grading = link.send('answer', { text: book.answer });
    if (grading) say('');
  }
  function grade(ok) {
    grading = true;
    book.grade(ok, () => { grading = false; if (ok) sync(); else searchHud(); });
  }

  // ---------- 進屋打電話 ----------
  function walk() {
    state = 'walk'; clear(); open = false; t = 0; walkFrom = yaw * Math.PI / 180;
  }
  function atPhone() {
    state = 'phone'; t = 0; hang = -1;
    say('', [['E', '接起', pickUp]]);
  }
  function pickUp() { state = 'call'; t = 0; hang = -1; choosing = false; rung = false; say(''); N.audio.tap(620, .35); }
  function choices() {
    choosing = true;
    speak('指揮中心，需要哪一組支援？');
  }
  const sendUnit = unit => { if (choosing && hang < 0) { N.audio.tap(300, .3); link.send('dispatch', { unit }); } };
  props.dispatch.heli = props.spot('直升機', props.tokens.heli, [.3, .34], () => sendUnit('heli'), 'unit');
  props.dispatch.team = props.spot('地面搜救隊', props.tokens.team, [.24, .34], () => sendUnit('team'), 'unit');
  function answerCall() {
    if (hang >= 0) return;
    hang = 0; say(''); choosing = false; center.textContent = '';
    speak(S.unit === 'heli' ? '收到，直升機立刻起飛。' : '收到，地面隊馬上出發。');
  }
  function rescue() {
    state = 'rescue'; t = 0; lit = true; clear(); cabin.hangUp();
    chapter(S.unit === 'heli' ? '直升機出發' : '搜救隊出發');
  }
  function result() {
    state = 'result'; clear();
    const level = hard => hard ? '困難' : '簡易', page2 = N.ui.report(S.report || {}, [['搜救員', level(S.hard)], ['受困者', level(S.victim_hard)]]);
    page2.classList.add('ledger');
    const marks = element('div', 'marks-row');
    button('再搜救一次', start, marks);
    button('回首頁', () => link.send('end'), marks);
    page2.append(marks);
    center.append(page2);
    N.audio.tap(110, .5, 3.5);
  }

  // ---------- 停止 ----------
  function halt() { N.audio.tap(140, .6); link.send('stop'); }
  corner.onclick = () => { corner.blur(); halt(); };

  // ---------- 鍵盤 ----------
  addEventListener('keydown', e => {
    const code = e.code;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    N.audio.unlock();
    if (code === 'Escape' && S && !NO_STOP.includes(S.state)) { halt(); return; }
    if (code === 'Escape' && page) { page === 'settings' ? closeSettings() : turnTo('', null); return; }
    if (wiping || (S && S.state === 'paused')) return;
    if (state === 'phone' && code === 'KeyE') pickUp();
    else if (state === 'call' && choosing && hang < 0) {
      if (code === 'Digit1') sendUnit('heli');
      else if (code === 'Digit2') sendUnit('team');
    }
    if (state !== 'search') return;
    if (/^(Key[A-Z]|Period|Minus|Space|Backspace|Enter|Tab|Numpad.*)$/.test(code)) used();
    if (!open) {
      if (code === 'KeyA') { held.a = true; steer(); }
      else if (code === 'KeyD') { held.d = true; steer(); }
      else if (code === 'KeyL' && !e.repeat) lit = !lit;
      else if (code === 'KeyN' && !e.repeat) toggleBook();
      return;
    }
    if (['Tab', 'Space', 'Backspace', 'Enter'].includes(code)) e.preventDefault();
    if (code === 'Tab') toggleBook();
    else if (grading) return;
    else if (/^Key[A-Z]$/.test(code)) book.addAnswer(code[3]);
    else if (code === 'Backspace') book.erase();
    else if (code === 'Enter' || code === 'NumpadEnter') submit();
    else if (S.hard && (code === 'Period' || code === 'NumpadDecimal')) symbol('.');
    else if (S.hard && (code === 'Minus' || code === 'NumpadSubtract')) symbol('-');
    else if (S.hard && code === 'Space') book.nextRow();
  });
  addEventListener('keyup', e => {
    if (e.code === 'KeyA') held.a = false;
    if (e.code === 'KeyD') held.d = false;
    steer();
  });
  addEventListener('blur', () => { held.a = held.d = false; steer(); });

  // ---------- 望遠鏡裡的救援 ----------
  const gaze = new N.T.Vector3(), chartAt = new N.T.Vector3(-.88, 22.12, 11.92);
  function zoom(fov) {
    if (Math.abs(camera.fov - fov) < .02) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  function watch(dt, now) {
    const clock = N.rescueClock, e = clock.time() - clock.call, length = clock.arrive - clock.call;
    const finale = finaleAt ? (now - finaleAt) / 1000 : -1, air = S.unit === 'heli';
    const r = rescuers.update(S.unit, e, length, finale, running() ? dt : 0, now);
    // 先跟著救援移動，接近後把受困者也收進畫面
    // 舉望遠鏡時身體探出欄杆，欄杆才不會擋住畫面
    camera.position.addScaledVector(gaze.set(victim.x, 0, victim.z).normalize(), 5);
    const both = ease((e - 2.5) / 3.5) * (air ? .5 : .55);
    gaze.set(victim.x, victim.y - (air ? 3.5 : 5.6), victim.z).lerp(r.focus, 1 - both);
    camera.lookAt(gaze.x + Math.sin(now / 1700) * .25, gaze.y + Math.sin(now / 1300) * .2, gaze.z);
    zoom(64 - (air ? 47 : 55.5) * ease((e - .6) / 4));
    scope.style.opacity = ease((e - .3) / 1.4) * (finale > 0 ? 1 - ease((finale - 3.6) / .8) : 1);
    const sound = running() ? r.near * .45 : 0;
    if (air) N.audio.rotor(sound); else N.audio.steps(sound * .7);
    if (finale > N.FINALE - .3) wipe(result);
    else if (S.state === 'rescue') {
      if (e > length + .1) { if (hint.textContent !== '等待回應') say('等待回應'); }
      else if (hint.textContent) say('');
    } else if (hint.textContent) say('');
  }
  const running = () => !(S && S.state === 'paused');

  const degrees = element('b');   // 給螢幕閱讀器的方位
  compass.append(degrees);

  // ---------- 右上角的溫濕度：數值變了才重寫 ----------
  const weather = $('weather'), [warmth, damp] = weather.querySelectorAll('b');
  let sky = '';
  function showWeather(on) {
    weather.classList.toggle('show', on);
    if (!on) return;
    const env = S.online && S.online.device === false ? null : S.env, limit = S.fog_threshold || settings.fog;
    const next = [env && Math.round(env.temperature), env && Math.round(env.humidity), !!(env && S.fog), limit].join();
    if (next === sky) return;
    sky = next;
    warmth.textContent = env ? Math.round(env.temperature) + '°' : '—';
    damp.textContent = env ? Math.round(env.humidity) + '%' : '—';
    weather.querySelector('small').textContent = env && S.fog ? '起霧' : '濕度';
    weather.classList.toggle('fog', !!(env && S.fog));
    const line = weather.querySelector('.damp').style;
    line.setProperty('--damp', (env ? env.humidity : 0) + '%');
    line.setProperty('--fog', limit + '%');
  }

  // ---------- 首頁鏡頭：站在塔下往上看 ----------
  const foot = new N.T.Vector3(49, 0, -2), upward = new N.T.Vector3();
  foot.y = world.height(foot.x, foot.z) + 2.7;
  props.sign.rotation.y = 2.28;
  const lens = N.sprite(rig, 0xfff2cc, 3);
  lens.position.z = -.5;
  const windows = N.sprite(scene, 0xffa648, 9);   // 遠看時窗戶透出的燈火
  windows.position.set(5, 24, 8.5);
  windows.material.opacity = .75;
  function atFoot(now, rise) {
    camera.position.set(foot.x - 12 * rise, foot.y + 36 * rise * rise, foot.z);
    upward.set(foot.x - 34, camera.position.y + 13.2 - 14 * rise, foot.z + 18 + Math.sin(now / 5200) * .5 - 11 * rise);
    camera.lookAt(upward);
    // 視窗越窄，路標越往畫面中間靠，牌子才不會被切掉
    const aside = 2.2 * Math.max(0, 1.78 - camera.aspect);
    props.sign.position.set(foot.x - 2.1 - .468 * aside, foot.y - .1, foot.z + 3.55 - .884 * aside);
    const sweep = -.75 + Math.sin(now / 5200) * .8;
    rig.rotation.y = sweep;
    lens.material.opacity = .25 + .75 * Math.max(0, Math.cos(sweep + 1.35)) ** 12;
  }
  // 目前該看哪個實物：日誌、路標，或一般場景
  function focus() {
    if (S && S.state === 'paused') return 'book';
    if (!state || state === 'home') return page ? 'book' : 'sign';
    return ['pairing', 'check', 'result'].includes(state) ? 'book' : '';
  }

  // ---------- 每格更新 ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    if (running()) t += dt;
    world.updateLight(dt, lit);
    scene.fog.density += ((S && S.fog ? (state === 'rescue' ? .0065 : .0115) : .0042) - scene.fog.density) * Math.min(1, dt);
    yaw += (targetYaw - yaw) * Math.min(1, dt * 10);
    if (waiting.length && !grading) {
      waiting.splice(0).forEach(p => { if (p.symbol) book.addSymbol(p.symbol); else book.finishLetter(p.letter); });
    }
    const seen = focus(), note = book.update(dt, now, state === 'search' && open && !seen);

    const searching = state === 'search' && !seen;
    flash.visible = lightOn && searching;
    rig.visible = searching || seen === 'sign';
    lens.visible = windows.visible = props.sign.visible = seen === 'sign';
    if ((rig.parent === scene) !== (seen === 'sign')) {
      if (seen === 'sign') { scene.add(rig); rig.position.set(0, 22.9, -2.9); }
      else { camera.add(rig); rig.position.set(0, -1.12, -2.85); rig.rotation.set(0, 0, 0); }
    }
    props.bearing.visible = searching;
    cabin.clear(seen === 'book');
    props.book.visible = seen === 'book';

    if (seen === 'sign') atFoot(now, wiping && !page && wiping.t < .5 ? ease(wiping.t * 2) : 0);
    else if (seen === 'book') props.lookAtBook(now);
    else if (state === 'search') {
      const a = yaw * Math.PI / 180;
      camera.position.set(0, 24, 0);
      camera.lookAt(Math.sin(a) * 40, 16.6 - 1.5 * note.open, -Math.cos(a) * 40);
    } else if (state === 'walk') {
      const target = walkFrom < 0 ? -Math.PI : Math.PI, turn = ease(t / 1.5), a = walkFrom + (target - walkFrom) * turn;
      const stepOut = ease((t - 1.1) / 1.2), k = ease((t - 4) / 4.2), down = ease((t - 6.4) / 1.9);
      const at = cabin.way.getPointAt(k), stepping = (t > 1.1 && t < 2.3) || (t > 4.2 && t < 7.9);
      if (!k) at.z = 1.5 * stepOut;
      camera.position.set(at.x, 24 + (stepping ? Math.abs(Math.sin(t * 5.6)) * .06 - .02 : 0), at.z);
      // 開門後先看整間屋子，走近時視線落到電話上
      camera.lookAt((at.x + Math.sin(a) * 10) * (1 - down), (16.6 + 6.6 * turn) * (1 - down) + 22.75 * down,
        (at.z - Math.cos(a) * 10) * (1 - down) + cabin.lookZ * down);
      cabin.knob.rotation.z = -.7 * ease((t - 2.3) / .3) * (1 - ease((t - 3) / .3));
      cabin.door.rotation.y = -1.75 * ease((t - 2.6));
      if (t > 8.4) atPhone();
    } else if (state === 'phone' || state === 'call') {
      let up = 0;
      if (state === 'call') {
        up = Math.min(1, t / 1.6);
        if (hang >= 0) { if (running()) hang += dt; up = 1 - Math.max(0, Math.min(1, (hang - 1.7) / 1.4)); }
      }
      camera.position.set(0, 24, cabin.standZ);
      const look = ease((up - .15) / .85);
      lean += ((choosing || (hang >= 0 && hang < 1.6) ? 1 : 0) - lean) * Math.min(1, dt * 3);
      camera.position.lerp(gaze.set(-.86, 23.2, 10.98), lean);
      // 選支援時俯身看桌上的地圖，其他時候抬頭看窗外
      gaze.set(0, 22.75 + .95 * look, cabin.lookZ).lerp(chartAt, lean);
      camera.lookAt(gaze);
      camera.rotateZ(-.035 * look);
      cabin.lift(camera, up, dt, now);
      if (state === 'call' && hang < 0) {
        if (t > 1.3 && t < 2.6) speak('嘟……　嘟……');
        else if (t >= 2.6 && !choosing) choices();
      }
      if (hang > 3 && !rung) { rung = true; N.audio.tap(420, .45); }
      if (hang > 3.3) wipe(rescue);
    } else {
      camera.position.set(0, 24, 0);
      if (state === 'rescue') watch(dt, now);
    }
    if (state !== 'rescue' || seen) {
      rescuers.hide();
      N.audio.rotor(0);
      zoom(64);
      scope.style.opacity = 0;
    }
    if (state !== 'call') lean = 0;
    if (now > idleAt) wake();
    hud.classList.toggle('away', !!seen);
    subtitle.style.visibility = seen ? 'hidden' : '';

    // 實物的狀態與可按的位置
    const settled = !wiping, can = !!S && !NO_STOP.includes(S.state) && state !== 'result' && settled;
    showWeather(!!S && !seen && (state === 'search' || GROUP[state] === 'indoor'));
    signs.forEach(b => { b.spot.on = settled && seen === 'sign' && !!S; b.material.emissiveIntensity = .55 * b.spot.hover; b.mesh.position.x = -.34 + .06 * b.spot.hover; });
    Object.values(props.dispatch).forEach(d => { d.on = choosing && hang < 0 && lean > .6 && !seen; });
    props.updateTokens(S && S.bearing, hang >= 0 ? S && S.unit : null, S && S.fog, dt, now);
    camera.updateMatrixWorld();
    props.updateSpots(dt);
    corner.hidden = !can;
    document.querySelectorAll('.ledger').forEach(props.pinBook);
    if (state === 'search') {
      degrees.textContent = Math.abs(yaw) < .5 ? '0°' : (yaw < 0 ? '左 ' : '右 ') + Math.abs(yaw).toFixed(0) + '°';
      if (lightOn) {
        const at = flash.position.clone().project(camera);
        ring.style.transform = `translate(${((at.x + 1) / 2 * innerWidth - 60).toFixed(1)}px, ${((1 - at.y) / 2 * innerHeight - 60).toFixed(1)}px)`;
      }
    }

    if (note.tint) tint.style.background = `radial-gradient(ellipse, transparent 40%, ${note.tint[0]})`;
    tint.style.opacity = note.tint ? note.tint[1] : 0;

    if (wiping) {
      const before = wiping.t;
      wiping.t += dt * (seen === 'sign' && !page ? 1 : 1.7);
      if (before < .5 && wiping.t >= .5) wiping.change();
      iris.style.opacity = ease(1.25 - Math.abs(wiping.t - .5) * 2.5);
      if (wiping.t >= 1) {
        const { next } = wiping;
        wiping = null; iris.style.opacity = 0;
        sync();
        if (next && !wiping && state === 'home') next();
      }
    }

    if (GROUP[state] === 'indoor' || seen === 'book') {
      renderer.shadowMap.needsUpdate = true;
      cabin.fire.intensity = .7 + .12 * Math.sin(now / 130) + .08 * Math.sin(now / 47);
    }
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  say('');
  // 示範用的天氣，例：?scene=search&damp=90
  const wet = Number(new URLSearchParams(location.search).get('damp')), air = wet ? { env: { temperature: 22, humidity: wet }, fog: wet >= settings.fog } : {};
  if (jump === 'walk') walk();
  else if (jump === 'phone') { S = { state: 'dispatch', online: {}, checks: {}, ...air }; atPhone(); }
  else if (jump === 'search') { S = { state: 'search', online: {}, checks: {}, spot_seconds: 3, bearing: null, ...air }; search(); }
  else if (jump === 'notes') { S = { state: 'decoding', found: true, hard: true, length: 4, online: {}, checks: {}, spot_seconds: 3, bearing: 20, ...air }; book.reset(4); search(); toggleBook(); }
  else if (['home', 'pairing', 'check', 'result', 'paused', 'settings', 'records'].includes(jump)) {   // 只看畫面，資料是示範用
    const ok = { status: 'ok', detail: '' };
    S = {
      state: { home: 'idle', settings: 'idle', records: 'idle', result: 'done' }[jump] || jump, online: { phone: true, device: jump !== 'paused' }, ready: true, reason: 'lost_device',
      checks: { phone: ok, board: ok, oled: ok, dht: { status: 'fail', detail: '讀不到' }, light: { status: 'run' } }, env: { temperature: 24, humidity: 63 }, bearing: 26, unit: 'heli',
      report: { word: 'SOS', seconds: 96, wrong: 1, unit: 'heli', bearing: 26, simulated: true, phases: { search: 22, receiving: 18, decoding: 15, dispatch: 20, rescue: 16 } }
    };
    ({ home, pairing, check, result, paused() { search(); showOverlay(); }, settings() { home(); openSettings(); }, records() { home(); records(); } })[jump]();
  }
  else if (jump === 'rescue') {     // 例：?scene=rescue&unit=team&t=9
    const q = new URLSearchParams(location.search);
    S = { state: 'rescue', unit: q.get('unit') || 'heli', online: {} };
    N.rescueClock.set({ ms: Number(q.get('t') || 0) * 1000 + 4000, call_ms: 4000, arrive_ms: 14000, running: true });
    if (q.has('end')) finaleAt = performance.now() - Number(q.get('end')) * 1000;
    rescue();
  }
  else {
    connected = false;
    link = N.connect('/ws/console', {
      onMessage,
      onOpen() { connected = true; showOverlay(); },
      onClose(code) {
        connected = false;
        lightOn = false;
        direction = 0;
        showOverlay();
        if (code === 4000) {
          overlay.textContent = '';
          overlay.append(element('p', '', '主控台已在另一個分頁開啟'));
          return false;
        }
      }
    });
  }
  requestAnimationFrame(frame);
})(window.N);
