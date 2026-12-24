// 搜救員畫面。流程與正確答案都由後端決定，這裡只負責顯示與送出操作
(function (N) {
  const $ = id => document.getElementById(id);
  const center = $('center'), subtitle = $('subtitle'), hint = $('hint'), keys = $('keys'), hud = $('hud'),
    tint = $('tint'), iris = $('iris'), overlay = $('overlay'), corner = $('corner'), toast = $('toast');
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
  const held = {};

  // ---------- 畫面工具 ----------
  function element(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function say(text, chips = []) {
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
  function clear() {
    center.textContent = '';
    subtitle.textContent = '';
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
    if (type === 'state') { S = p; sync(); }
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
    else if (type === 'refused') { subtitle.textContent = '「山區起霧，直升機無法起飛，請改派地面隊。」'; }
    else if (type === 'note') notify(p.text);
    else if (type === 'error') { notify(p.text); if (p.type === 'answer') grading = false; }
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
    else if (want === 'result' && (state === 'call' || state === 'rescue')) return;   // 等動畫播完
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
      const list = element('div', 'online');
      [['phone', '手機'], ['device', '主控板']].forEach(([k, name]) =>
        list.append(element('span', S.online[k] ? 'ok' : 'bad', (S.online[k] ? '✓ ' : '✕ ') + name)));
      overlay.append(list);
      const row = element('div', 'buttons');
      button('繼續任務', () => link.send('resume'), row).disabled = !(S.online.phone && S.online.device);
      button('結束任務', () => link.send('end'), row);
      overlay.append(row);
    }
  }
  function showCorner() {
    corner.textContent = '';
    if (S.env) corner.append(element('span', 'weather', `${S.env.temperature.toFixed(0)}°C　${S.env.humidity.toFixed(0)}%　${S.fog ? '起霧' : '晴'}`));
    if (S.state === 'idle') {
      button('紀錄', records, corner);
      button('設定', openSettings, corner);
    } else if (!['pairing', 'paused', 'done'].includes(S.state)) {
      const b = button('停止', () => link.send('stop'), corner);
      b.className = 'danger';
      b.title = '也可以按 Esc';
    }
  }

  // ---------- 首頁、設定、紀錄 ----------
  function home() {
    state = 'home'; clear(); open = false; lit = true; lightOn = false;
    cabin.door.rotation.y = 0; cabin.hangUp(); book.reset();
    center.append(element('h1', '', '夜山尋光'));
    button('開始搜救', () => link.send('new_mission', { hard: settings.hard, fog_threshold: settings.fog }));
    const label = () => '搜救員難度：' + (settings.hard ? '困難' : '簡易');
    button(label(), b => { settings.hard = !settings.hard; save(); b.textContent = label(); });
    button('全螢幕', () => document.documentElement.requestFullscreen().catch(() => notify('這個瀏覽器不支援全螢幕')));
  }
  function dialog(title) {
    center.textContent = '';
    const box = element('div', 'panel dialog');
    box.append(element('h3', '', title));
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
    center.textContent = '';
    const box = element('div', 'panel pair');
    if (pairInfo) {
      const qr = element('img');
      qr.src = pairInfo.qr;
      qr.alt = '手機配對 QR code';
      box.append(qr);
    }
    const info = element('div');
    info.append(element('h3', '', '請受困者用手機掃描'));
    if (pairInfo) info.append(element('p', 'small', pairInfo.url), element('p', 'code', pairInfo.code));
    [['手機', S.online.phone ? (S.ready ? '準備好了' : '已連線，等待準備') : '等待連線', S.ready],
      ['主控板', S.online.device ? (S.simulated ? '已連線（模擬）' : '已連線') : '等待連線', S.online.device]].forEach(([name, text, ok]) =>
      info.append(element('div', ok ? 'ok' : 'wait', (ok ? '✓ ' : '◌ ') + name + '：' + text)));
    box.append(info);
    center.append(box);
    const row = element('div', 'buttons');
    button('開始自檢', () => link.send('start_check'), row).disabled = !(S.ready && S.online.device);
    button('回首頁', () => link.send('end'), row);
    center.append(row);
  }
  function check() { state = 'check'; clear(); drawCheck(); }
  function drawCheck() {
    center.textContent = '';
    const box = element('div', 'panel checks');
    let failed = false;
    Object.entries(CHECKS).forEach(([key, name]) => {
      const c = S.checks[key] || { status: 'wait', detail: '' };
      failed = failed || c.status === 'fail';
      const line = element('div', 'check ' + c.status);
      line.append(element('i', 'part ' + key), element('span', '', name),
        element('em', '', { ok: '正常', fail: c.detail || '異常', run: '檢查中', ask: '有聽到嗶聲嗎？', wait: '等待' }[c.status]));
      box.append(line);
    });
    center.append(box);
    const row = element('div', 'buttons');
    if (S.checks.buzzer && S.checks.buzzer.status === 'ask') {
      button('有聽到，開始搜救', () => link.send('heard', { ok: true }), row);
      button('沒聽到', () => link.send('heard', { ok: false }), row);
    }
    if (failed) button('重新檢查', () => link.send('start_check'), row);
    center.append(row);
  }

  // ---------- 搜尋與解碼 ----------
  function search() {
    state = 'search'; clear(); open = false;
    cabin.door.rotation.y = 0;
    searchHud();
  }
  const scanText = () => lightOn ? '看到光了，停在這裡，等它亮滿 3 秒' : '轉動探照燈，尋找手電筒的光';
  // 連續照到光的進度：提示列底部的細線，後端判定滿 3 秒才算找到
  function spotting() {
    const on = lightOn && !!S && S.state === 'search' && state === 'search';
    hud.style.setProperty('--spot', (S && S.spot_seconds || 3) + 's');
    hud.classList.toggle('spot', on);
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
  function pickUp() { state = 'call'; t = 0; hang = -1; say(''); }
  function choices() {
    subtitle.textContent = '「這裡是指揮中心，請說。」';
    say(S && S.fog ? '外面起霧了，選擇支援單位' : '選擇支援單位', [
      ['1', '直升機', () => link.send('dispatch', { unit: 'heli' })], ['2', '地面隊', () => link.send('dispatch', { unit: 'team' })]]);
  }
  function answerCall() {
    if (hang >= 0) return;
    hang = 0; say('');
    subtitle.textContent = S.unit === 'heli' ? '「收到，直升機立刻起飛。」' : '「收到，地面隊出發。」';
  }
  function rescue() {
    state = 'rescue'; t = 0; lit = true; clear(); cabin.hangUp();
    say(S.unit === 'heli' ? '直升機接近中' : '地面搜救隊前進中');
  }
  function result() {
    state = 'result'; clear();
    const r = S.report || {}, report = element('div', 'report');
    report.append(element('div', 'seal', '任務完成'), element('h2', '', '搜救任務報告'));
    [['收到訊號', r.word], ['支援單位', r.unit === 'heli' ? '直升機' : '地面搜救隊'], ['任務時間', r.seconds + ' 秒'],
      ['解讀錯誤', r.wrong + ' 次'], ['難度', (S.hard ? '搜救困難' : '搜救簡易') + '／' + (S.victim_hard ? '受困困難' : '受困簡易')]].forEach(([k, v], i) => {
      const row = element('div', 'row');
      row.style.animationDelay = .3 + i * .15 + 's';
      row.append(element('span', '', k), element('span', '', v));
      report.append(row);
    });
    center.append(report);
    const row = element('div', 'buttons');
    button('再搜救一次', () => link.send('new_mission', { hard: settings.hard, fog_threshold: settings.fog }), row);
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
    else if (state === 'call' && keys.childNodes.length && hang < 0) {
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

  // ---------- 每格更新 ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000), running = !(S && S.state === 'paused');
    last = now;
    if (running) t += dt;
    world.updateLight(dt, lit);
    scene.fog.density += ((S && S.fog ? .017 : .0055) - scene.fog.density) * Math.min(1, dt);
    yaw += (targetYaw - yaw) * Math.min(1, dt * 10);
    if (waiting.length && !grading) {
      waiting.splice(0).forEach(p => { if (p.symbol) book.addSymbol(p.symbol); else book.finishLetter(p.letter); });
    }
    const note = book.update(dt, now, state === 'search' && open);

    const outside = ['', 'home', 'pairing', 'check', 'search'].includes(state);
    flash.visible = lightOn && state === 'search';
    rig.visible = outside;
    world.hideRescue();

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
        if (hang >= 0) { if (running) hang += dt; up = 1 - ease((hang - 1.8) / 1.2); }
      }
      camera.position.set(0, 24, cabin.standZ);
      camera.lookAt(0, 22.75 + .85 * up, cabin.lookZ);
      cabin.lift(camera, up);
      if (state === 'call' && hang < 0) {
        if (t > 1.3 && t < 2.6) subtitle.textContent = '嘟…… 嘟……';
        else if (t >= 2.6 && !keys.childNodes.length) choices();
      }
      if (hang > 3.4) wipe(rescue);
    } else {
      camera.position.set(0, 24, 0);
      const sway = state === 'result' ? Math.sin(now / 3000) * 6 : 0;
      camera.lookAt(victim.x + sway, victim.y + (state === 'result' ? 10 : 4), victim.z);
      if (state === 'rescue') {
        world.rescue(S.unit, t, dt, now);
        if (t > 6.5) {
          if (S.state === 'done') wipe(result);
          else if (hint.textContent !== '等待受困者按下「收到」') say('等待受困者按下「收到」');
        }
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
