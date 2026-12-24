// 搜救員畫面。流程與正確答案都由後端決定，這裡只負責顯示與送出操作
(function (N) {
  const $ = id => document.getElementById(id);
  const { el: element, icon, morse, contours, title, links, chapter } = N.ui;
  const center = $('center'), subtitle = $('subtitle'), hint = $('hint'), keys = $('keys'), hud = $('hud'),
    tint = $('tint'), iris = $('iris'), overlay = $('overlay'), corner = $('corner'), toast = $('toast'),
    scope = $('scope'), veil = $('veil'), compass = $('compass'), ring = $('ring');
  let world;
  try {
    world = N.createWorld();
  } catch (error) {
    center.textContent = '無法啟動 3D：' + error.message;
    return;
  }
  const { renderer, scene, camera, rig, flash, victim } = world;
  const book = N.createNotebook(camera);
  const cabin = N.createCabin(scene, renderer);
  const rescuers = N.createRescue(world);
  const ease = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  // 開發用：?scene=walk 或 ?scene=phone 直接看該場景，不連後端
  const jump = new URLSearchParams(location.search).get('scene');

  const REASONS = {
    stop_console: '你按下了停止', stop_phone: '受困者按下了緊急停止', lost_console: '主控台曾經斷線',
    lost_phone: '手機斷線', lost_device: '主控板斷線', device_timeout: '主控板沒有回應指令', device_error: '主控板回報錯誤'
  };
  const CHECKS = { phone: '手機', board: '主控板', oled: 'OLED 螢幕', dht: '溫濕度感測', light: '求救燈、探照燈與光感測', buzzer: '蜂鳴器' };
  const RESULTS = { completed: '完成', completed_no_reply: '完成（未確認）', cancelled: '取消', interrupted: '中斷' };
  const GROUP = { walk: 'indoor', phone: 'indoor', call: 'indoor' };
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
  let choosing = false, finaleAt = 0, drawn = '', introduced = false, announced = '', quietAt = 0;
  const held = {};

  // ---------- 畫面工具 ----------
  function say(text, chips = []) {
    if (hint.textContent !== text || chips.length !== keys.childNodes.length) wake();
    if (hint.textContent !== text) {
      hint.textContent = text;
      hint.style.animation = 'none';
      void hint.offsetWidth;
      hint.style.animation = '';
    }
    keys.textContent = '';
    chips.forEach(([key, label, action, holdName]) => {
      const b = element('button');
      b.append(element('kbd', '', key), label);
      if (holdName) {
        b.onpointerdown = () => { held[holdName] = true; steer(); };
        b.onpointerup = b.onpointerleave = b.onpointercancel = () => { held[holdName] = false; steer(); };
      } else {
        b.onclick = () => { b.blur(); action(); };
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
  // 提示剛出現時清楚，過幾秒沒有變化就淡下去
  function wake() { quietAt = performance.now() + 7000; hud.classList.remove('quiet'); }
  // 電影字幕；說話時旁邊有聲波
  function speak(text) {
    if (subtitle.dataset.text === text) return;
    subtitle.dataset.text = text;
    subtitle.textContent = '';
    if (!text) return;
    const wave = element('span', 'wave');
    for (let i = 0; i < 9; i++) wave.append(element('i'));
    subtitle.append(wave, element('span', 'line', text));
  }
  // 內容相同就不重畫，動畫才不會一直重來
  function changed(key) { if (drawn === key) return false; drawn = key; return true; }
  function clear() {
    center.textContent = '';
    center.className = '';
    drawn = '';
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
  // 圓形收合轉場：收到全黑時執行 change；結束後再對一次後端狀態
  function wipe(change) {
    if (!wiping) wiping = { t: 0, change };
  }

  // ---------- 後端 ----------
  let link = { send: () => false };
  function onMessage(type, p) {
    if (type === 'state') {
      if (S && S.state === 'rescue' && p.state === 'done') finaleAt = performance.now();
      else if (p.state !== 'done') finaleAt = 0;
      N.rescueClock.set(p.rescue);
      S = p;
      announce();
      sync();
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
    else if (type === 'refused') { speak('山區起霧，直升機無法起飛，請改派地面隊。'); }
    else if (type === 'note') notify(p.text);
    else if (type === 'error') { notify(p.text); if (p.type === 'answer') grading = false; }
  }

  // 重要階段的短標題，同一場只出現一次
  function announce() {
    const now = S.state === 'found' || (S.found && S.state === 'receiving') ? 'found' : S.state === 'decoding' ? 'decoding' : '';
    if (S.state === 'search' || S.state === 'pairing') announced = '';
    if (!now || announced === now || announced === 'decoding' || open) return;
    announced = now;
    if (now === 'found') chapter('找到受困者', '正在鎖定光的方位');
    else chapter('收到完整訊號', '寫下你解讀的字');
  }

  // 讓畫面跟上後端狀態；可重複呼叫
  function sync() {
    if (!S || jump) return;
    showOverlay();
    showCorner();
    spotting();
    if (S.bearing !== null) world.placeVictim(S.bearing);
    if (S.state === 'paused') { N.audio.whistle(false); return; }
    if (wiping || grading) return;
    const want = SCENE_OF[S.state], now = GROUP[state] || state;
    if (want === now) {
      if (want === 'pairing') drawPairing();
      if (want === 'check') drawCheck();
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
    overlay.textContent = '';
    const paused = S && S.state === 'paused';
    overlay.classList.toggle('show', !connected || paused);
    if (!connected) {
      overlay.append(element('h2', '', '後端沒有回應'), element('p', '', '正在重新連線…'));
    } else if (paused) {
      overlay.append(element('h2', '', '任務暫停'), element('p', '', REASONS[S.reason] || S.reason));
      overlay.append(links([
        { icon: 'phone', name: '手機', ok: S.online.phone, text: S.online.phone ? '已連線' : '斷線' },
        { icon: 'console', name: '主控台', ok: true, text: '已連線' },
        { icon: 'board', name: '主控板', ok: S.online.device, text: S.online.device ? '已連線' : '斷線' }], 1));
      const row = element('div', 'buttons');
      button('繼續任務', () => link.send('resume'), row).disabled = !(S.online.phone && S.online.device);
      button('結束任務', () => link.send('end'), row);
      overlay.append(row);
    }
  }
  function showCorner() {
    corner.textContent = '';
    if (S.env) {
      const w = element('span', 'weather' + (S.fog ? ' fog' : ''));
      w.append(element('b', '', S.env.temperature.toFixed(0) + '°'), element('span', '', '濕度 ' + S.env.humidity.toFixed(0) + '%'), element('span', '', S.fog ? '起霧' : '晴朗'));
      corner.append(w);
    }
    if (S.state !== 'idle' && !['pairing', 'paused', 'done'].includes(S.state)) {
      const b = button('停止', () => link.send('stop'), corner);
      b.className = 'danger';
      b.title = '也可以按 Esc';
    }
  }

  // ---------- 首頁、設定、紀錄 ----------
  function home() {
    state = 'home'; clear(); open = false; lit = true; lightOn = false;
    cabin.door.rotation.y = 0; cabin.hangUp(); book.reset();
    center.className = 'home' + (introduced ? ' seen' : '');
    introduced = true;
    center.append(contours('home-lines'), title('夜山尋光', '山區夜間搜救模擬'));
    const menu = element('nav', 'menu');
    const item = (text, value, action) => {
      const b = button('', action, menu);
      b.append(element('span', '', text), element('em', '', value));
      return b;
    };
    item('開始搜救', '', () => link.send('new_mission', { hard: settings.hard, fog_threshold: settings.fog })).classList.add('first');
    const level = () => settings.hard ? '困難　自己抄點劃' : '簡易　自動抄寫';
    item('難度', level(), b => { settings.hard = !settings.hard; save(); b.lastChild.textContent = level(); });
    item('任務紀錄', '', records);
    item('設定', '', openSettings);
    item('全螢幕', '', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => notify('這個瀏覽器不支援全螢幕')));
    center.append(menu);
  }
  function dialog(name) {
    center.textContent = '';
    center.className = 'reading';
    const box = element('div', 'panel dialog');
    box.append(element('h2', '', name));
    center.append(box);
    return box;
  }
  function openSettings() {
    const box = dialog('設定');
    [['fog', '起霧濕度門檻', 30, 100, '%'], ['volume', '音量', 0, 100, '%']].forEach(([key, name, min, max, suffix]) => {
      const row = element('label', 'slider'), input = element('input'), value = element('output', '', settings[key] + suffix);
      Object.assign(input, { type: 'range', min, max, value: settings[key] });
      input.oninput = () => {
        settings[key] = Number(input.value);
        value.textContent = input.value + suffix;
        N.audio.setVolume(settings.volume / 100);
        save();
      };
      row.append(element('span', '', name), input, value);
      box.append(row);
    });
    button('完成', home, box);
  }
  async function records() {
    const box = dialog('任務紀錄');
    const table = element('div', 'records');
    box.append(table);
    try {
      const rows = await (await fetch('/api/missions')).json();
      if (!rows.length) table.textContent = '還沒有紀錄';
      rows.forEach(r => {
        const line = element('button', 'record');
        [new Date(r.started * 1000).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
          r.word || '—', RESULTS[r.result] || r.result, r.seconds === null ? '—' : r.seconds + ' 秒', '答錯 ' + r.wrong + (r.simulated ? '　模擬' : '')]
          .forEach(text => line.append(element('span', '', text)));
        line.onclick = () => missionLog(r.id);
        table.append(line);
      });
    } catch (error) {
      table.textContent = '讀取失敗：' + error.message;
    }
    button('返回', home, box);
  }
  async function missionLog(id) {
    const box = dialog('任務 ' + id + ' 的過程'), list = element('div', 'records log');
    box.append(list);
    try {
      const log = await (await fetch('/api/missions/' + id)).json();
      const lines = [
        ...log.events.map(e => [e.ts, e.source, e.name, e.detail === '{}' ? '' : e.detail]),
        ...log.commands.map(c => [c.ts, '指令', c.name, c.status + (c.latency_ms === null ? '' : ' ' + c.latency_ms + ' ms')])
      ].sort((a, b) => a[0] - b[0]);
      lines.forEach(([ts, ...rest]) => {
        const line = element('div', 'record');
        [new Date(ts * 1000).toLocaleTimeString('zh-TW', { hour12: false }), ...rest].forEach(text => line.append(element('span', '', text)));
        list.append(line);
      });
    } catch (error) {
      list.textContent = '讀取失敗：' + error.message;
    }
    button('返回', records, box);
  }

  // ---------- 配對與自檢 ----------
  function pairing() {
    state = 'pairing'; clear();
    book.reset(); cabin.hangUp(); cabin.door.rotation.y = 0; lit = true; open = false;
    drawPairing();
    if (!pairInfo) fetch('/api/pairing').then(r => r.json()).then(p => { pairInfo = p; if (state === 'pairing') drawPairing(); })
      .catch(() => notify('讀不到配對資料'));
  }
  function drawPairing() {
    if (!changed(JSON.stringify(['pair', pairInfo && pairInfo.code, S.online, S.ready, S.simulated]))) return;
    const first = !center.childNodes.length;
    center.textContent = '';
    center.className = 'stage-screen' + (first ? '' : ' still');
    const card = element('div', 'qr'), info = element('div', 'pair-info');
    if (pairInfo) {
      const qr = element('img');
      qr.src = pairInfo.qr;
      qr.alt = '手機配對 QR code';
      card.append(qr);
      if (!S.online.phone) card.append(element('i', 'scan'));
    }
    info.append(element('h2', '', S.ready && S.online.device ? '隊伍到齊' : S.online.phone ? '等待受困者準備' : '請受困者用手機掃描'));
    if (pairInfo) info.append(element('p', 'small', '或在同一個 Wi-Fi 開啟 ' + pairInfo.url), element('p', 'code', pairInfo.code));
    info.append(links([
      { icon: 'phone', name: '手機', ok: S.online.phone, text: S.online.phone ? (S.ready ? '準備好了' : '選擇難度中') : '等待連線' },
      { icon: 'console', name: '主控台', ok: true, text: '已就緒' },
      { icon: 'board', name: '主控板', ok: S.online.device, text: S.online.device ? (S.simulated ? '已連線（模擬）' : '已連線') : '等待連線' }], 1));
    const row = element('div', 'buttons');
    button('開始自檢', () => link.send('start_check'), row).disabled = !(S.ready && S.online.device);
    row.lastChild.classList.add('primary');
    button('回首頁', () => link.send('end'), row);
    info.append(row);
    const pair = element('div', 'pair');
    pair.append(card, info);
    center.append(pair);
  }
  function check() { state = 'check'; clear(); drawCheck(); }
  // 主控板在中間，六個項目以線路相連，通過一項亮一項
  const SPOTS = { phone: [16, 18], light: [50, 9], oled: [84, 18], buzzer: [16, 82], board: [50, 50], dht: [84, 82] };
  function drawCheck() {
    if (!changed(JSON.stringify(S.checks))) return;
    let box = center.querySelector('.circuit');
    if (!box) {
      center.textContent = '';
      center.className = 'stage-screen';
      box = element('div', 'circuit');
      const wires = N.ui.svg('svg', { viewBox: '0 0 760 400', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
      Object.entries(SPOTS).forEach(([key, [x, y]]) => {
        if (key !== 'board') N.ui.svg('path', { d: `M380 200H${x * 7.6}V${(y < 50 ? y + 13.5 : y) * 4}`, class: 'trace ' + key, pathLength: 1 }, wires);
      });
      box.append(wires);
      Object.entries(SPOTS).forEach(([key, [x, y]]) => {
        const n = element('div', 'check'), chip = element('span', 'chip');
        n.dataset.key = key;
        n.style.left = x + '%';
        n.style.top = y + '%';
        chip.append(icon(key));
        n.append(chip, element('strong', '', CHECKS[key]), element('small'));
        box.append(n);
      });
      center.append(element('h2', 'screen-title', '出發前檢查'), box, element('div', 'buttons'));
    }
    let failed = false;
    Object.keys(CHECKS).forEach(key => {
      const c = S.checks[key] || { status: 'wait', detail: '' }, n = box.querySelector(`[data-key=${key}]`), wire = box.querySelector('.trace.' + key);
      failed = failed || c.status === 'fail';
      n.className = 'check ' + c.status;
      if (wire) wire.setAttribute('class', `trace ${key} ${c.status}`);
      n.lastChild.textContent = { ok: '正常', fail: c.detail || '異常', run: '檢查中', ask: '有聽到嗶聲嗎？', wait: '等待' }[c.status];
    });
    const row = center.querySelector('.buttons');
    row.textContent = '';
    if (S.checks.buzzer && S.checks.buzzer.status === 'ask') {
      button('有聽到，開始搜救', () => link.send('heard', { ok: true }), row).classList.add('primary');
      button('沒聽到', () => link.send('heard', { ok: false }), row);
    }
    if (failed) button('重新檢查', () => link.send('start_check'), row).classList.add('primary');
  }

  // ---------- 搜尋與解碼 ----------
  function search() {
    state = 'search'; clear(); open = false;
    cabin.door.rotation.y = 0;
    searchHud();
  }
  const scanText = () => lightOn ? '看到光了，停在這裡，等它亮滿 3 秒' : '轉動探照燈，尋找手電筒的光';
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
      const chips = [['L', '開關燈', () => { lit = !lit; }]];
      if (scanning) chips.unshift(['A', '左轉', null, 'a'], ['D', '右轉', null, 'd']);
      else if (S.found) chips.push(['N', '筆記本', toggleBook]);
      // 正在按住方向鍵時不重畫，避免按鈕被換掉而收不到放開
      if (!(scanning && (held.a || held.d))) say(scanning ? scanText() : S.found ? '發現求救燈號，打開筆記本記錄' : '看到光了，正在對準', chips);
    } else if (S.hard) {
      say('看閃光打點劃，再寫解讀', [
        ['.', '點', () => symbol('.')], ['-', '劃', () => symbol('-')], ['空白', '下一字', () => book.nextRow()],
        ['⌫', '擦掉', () => book.erase()], ['Enter', '送出', submit], ['Tab', '收起', toggleBook]]);
    } else {
      say(S.state === 'decoding' ? '燈號抄完了，直接打字寫解讀' : '正在接收燈號，光圈是剛收到的字母', [
        ['A–Z', '作答', () => {}], ['⌫', '擦掉', () => book.erase()], ['Enter', '送出', submit], ['Tab', '收起', toggleBook]]);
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
    if (book.answer.length < S.length) { notify('解讀還沒寫完，需要 ' + S.length + ' 個字母'); return; }
    grading = link.send('answer', { text: book.answer });
    if (grading) say('批改中');
  }
  function grade(ok) {
    grading = true;
    book.grade(ok, () => { grading = false; if (ok) sync(); else searchHud(); });
  }

  // ---------- 進屋打電話 ----------
  function walk() {
    state = 'walk'; clear(); open = false; t = 0; walkFrom = yaw * Math.PI / 180;
    say('解讀正確，進屋呼叫支援');
  }
  function atPhone() {
    state = 'phone'; t = 0; hang = -1;
    say('桌上是通往指揮中心的電話', [['E', '拿起話筒', pickUp]]);
  }
  function pickUp() { state = 'call'; t = 0; hang = -1; choosing = false; say(''); }
  function choices() {
    choosing = true;
    speak('這裡是指揮中心，請說明需要的支援。');
    center.className = 'choices';
    [['heli', '1', '直升機', S && S.fog ? '起霧，可能無法起飛' : '從空中吊掛，速度快'], ['team', '2', '地面搜救隊', '沿山路步行，不受起霧影響']].forEach(([unit, key, name, text]) => {
      const b = button('', () => link.send('dispatch', { unit })), words = element('span', 'words');
      words.append(element('strong', '', name), element('small', '', text));
      b.className = 'unit' + (unit === 'heli' && S && S.fog ? ' fogged' : '');
      b.append(icon(unit), words, element('kbd', '', key));
    });
  }
  function answerCall() {
    if (hang >= 0) return;
    hang = 0; say(''); choosing = false; center.textContent = '';
    speak(S.unit === 'heli' ? '收到，直升機立刻起飛。' : '收到，地面隊馬上出發。');
  }
  function rescue() {
    state = 'rescue'; t = 0; lit = true; clear(); cabin.hangUp();
    chapter(S.unit === 'heli' ? '直升機出發' : '地面搜救隊出發', '舉起望遠鏡觀察');
  }
  function result() {
    state = 'result'; clear();
    center.className = 'ending';
    const level = hard => hard ? '困難' : '簡易';
    center.append(N.ui.report(S.report || {}, [['搜救員難度', level(S.hard)], ['受困者難度', level(S.victim_hard)]]));
    const row = element('div', 'buttons');
    button('再搜救一次', () => link.send('new_mission', { hard: settings.hard, fog_threshold: settings.fog }), row).classList.add('primary');
    button('回首頁', () => link.send('end'), row);
    center.append(row);
  }

  // ---------- 鍵盤 ----------
  addEventListener('keydown', e => {
    const code = e.code;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    N.audio.unlock();
    if (code === 'Escape' && S && !['idle', 'pairing', 'paused', 'done'].includes(S.state)) { link.send('stop'); return; }
    if (wiping || (S && S.state === 'paused')) return;
    if (state === 'phone' && code === 'KeyE') pickUp();
    else if (state === 'call' && choosing && hang < 0) {
      if (code === 'Digit1') link.send('dispatch', { unit: 'heli' });
      else if (code === 'Digit2') link.send('dispatch', { unit: 'team' });
    }
    if (state !== 'search') return;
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
  const gaze = new N.T.Vector3();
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
    zoom(64 - (air ? 40 : 52) * ease((e - .6) / 4));
    scope.style.opacity = ease((e - .3) / 1.4) * (finale > 0 ? 1 - ease((finale - 3.6) / .8) : 1);
    const sound = running() ? r.near * .45 : 0;
    if (air) N.audio.rotor(sound); else N.audio.steps(sound * .7);
    if (finale > N.FINALE - .3) wipe(result);
    else if (S.state === 'rescue') {
      if (e > length + .1) { if (hint.textContent !== '等待受困者按下「收到」') say('等待受困者按下「收到」'); }
      else if (hint.textContent) say('');
    } else if (hint.textContent) say('');
  }
  const running = () => !(S && S.state === 'paused');

  // 方位刻度：左右各 90 度，每度 6 像素
  const strip = element('div', 'strip'), degrees = element('b');
  for (let d = -90; d <= 90; d += 5) {
    const mark = element('i', d % 15 ? '' : 'major', d % 15 ? '' : d === 0 ? '正前' : String(Math.abs(d)));
    mark.style.left = d * 6 + 'px';
    strip.append(mark);
  }
  compass.append(strip, degrees);

  // ---------- 每格更新 ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    if (running()) t += dt;
    world.updateLight(dt, lit);
    scene.fog.density += ((S && S.fog ? (state === 'rescue' ? .0095 : .017) : .0055) - scene.fog.density) * Math.min(1, dt);
    yaw += (targetYaw - yaw) * Math.min(1, dt * 10);
    if (waiting.length && !grading) {
      waiting.splice(0).forEach(p => { if (p.symbol) book.addSymbol(p.symbol); else book.finishLetter(p.letter); });
    }
    const note = book.update(dt, now, state === 'search' && open);

    const outside = ['', 'home', 'pairing', 'check', 'search'].includes(state);
    flash.visible = lightOn && state === 'search';
    rig.visible = outside;

    if (outside) {
      const a = state === 'search' ? yaw * Math.PI / 180 : Math.sin(now / 5000) * .5;
      camera.position.set(0, 24, 0);
      camera.lookAt(Math.sin(a) * 40, 19.5 - 2.5 * note.open, -Math.cos(a) * 40);
    } else if (state === 'walk') {
      const target = walkFrom < 0 ? -Math.PI : Math.PI, turn = ease(t / 1.5), a = walkFrom + (target - walkFrom) * turn;
      const z = 1.5 * ease((t - 1.1) / 1.2) + (cabin.standZ - 1.5) * ease((t - 3.4) / 4.4);
      const stepping = (t > 1.1 && t < 2.3) || (t > 3.6 && t < 7.5), down = ease((t - 5.4) / 2.4);
      camera.position.set(0, 24 + (stepping ? Math.abs(Math.sin(t * 6.5)) * .07 - .03 : 0), z);
      camera.lookAt(Math.sin(a) * 10 * (1 - down), (19.5 + 3.6 * turn) * (1 - down) + 22.75 * down,
        (z - Math.cos(a) * 10) * (1 - down) + cabin.lookZ * down);
      cabin.knob.rotation.z = -.7 * ease((t - 2.3) / .3) * (1 - ease((t - 3) / .3));
      cabin.door.rotation.y = -1.9 * ease((t - 2.6));
      if (t > 7.9) atPhone();
    } else if (state === 'phone' || state === 'call') {
      let up = 0;
      if (state === 'call') {
        up = ease(t / 1.3);
        if (hang >= 0) { if (running()) hang += dt; up = 1 - ease((hang - 1.8) / 1.2); }
      }
      camera.position.set(0, 24, cabin.standZ);
      camera.lookAt(0, 22.75 + .85 * up, cabin.lookZ);
      cabin.lift(camera, up);
      if (state === 'call' && hang < 0) {
        if (t > 1.3 && t < 2.6) speak('嘟……　嘟……');
        else if (t >= 2.6 && !choosing) choices();
      }
      if (hang > 3.3) wipe(rescue);
    } else {
      camera.position.set(0, 24, 0);
      if (state === 'rescue') watch(dt, now);
      else camera.lookAt(victim.x + Math.sin(now / 3000) * 6, victim.y + 10, victim.z);
    }
    if (state !== 'rescue') {
      rescuers.hide();
      N.audio.rotor(0);
      zoom(64);
      scope.style.opacity = 0;
    }
    veil.classList.toggle('show', state === 'result' || center.classList.contains('stage-screen') || center.classList.contains('reading'));
    if (now > quietAt) hud.classList.add('quiet');
    compass.classList.toggle('show', state === 'search' && !open && !!S && S.state !== 'paused');
    if (state === 'search') {
      strip.style.transform = `translateX(${(-yaw * 6).toFixed(1)}px)`;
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
      wiping.t += dt * 1.6;
      if (before < .5 && wiping.t >= .5) wiping.change();
      const radius = Math.abs(wiping.t - .5) * 2 * Math.hypot(innerWidth, innerHeight) / 2;
      iris.style.display = 'block';
      iris.style.background = `radial-gradient(circle at 50% 50%, transparent ${radius}px, #000 ${radius + 2}px)`;
      if (wiping.t >= 1) { wiping = null; iris.style.display = 'none'; sync(); }
    }

    if (GROUP[state] === 'indoor') renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  let connected = true;
  say('');
  if (jump === 'walk') walk();
  else if (jump === 'phone') atPhone();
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
          overlay.append(element('h2', '', '主控台已在另一個分頁開啟'));
          return false;
        }
      }
    });
  }
  requestAnimationFrame(frame);
})(window.N);
