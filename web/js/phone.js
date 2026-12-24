// 受困者畫面：第一人稱、直式。流程由後端決定
(function (N) {
  const { T, V, flat, add, box, cyl, rod, canvas, texture, sprite } = N;
  const { el: element, icon, morse, contours, title, links, chapter } = N.ui;
  const $ = id => document.getElementById(id);
  const center = $('center'), status = $('status'), stop = $('stop'), controls = $('controls'), use = $('use'),
    tip = $('tip'), useText = $('use-text'), propBar = $('props'), fade = $('fade'), veil = $('veil'), toast = $('toast'), overlay = $('overlay');

  // ---------- 場景 ----------
  const AT = { x: 35, z: -60.6 };          // 與筆電預設的求救位置相同
  // 受困者四周，以及望向瞭望台的視線上不種樹
  const keepClear = (x, z) => {
    const along = (x * AT.x + z * AT.z) / 4898;
    const off = Math.hypot(x - AT.x * along, z - AT.z * along);
    return Math.hypot(x - AT.x, z - AT.z) < 7 || (along > 0 && along < 1 && off < 1.5 + 5 * along);
  };
  let world;
  try {
    world = N.createWorld({ trees: 1500, detail: 160, ratio: 1.5, keepClear });
  } catch (error) {
    center.textContent = '無法啟動 3D：' + error.message;
    return;
  }
  const { scene, camera, renderer, rig, flash, height } = world;
  rig.visible = flash.visible = false;
  world.placeVictim(30);
  const rescuers = N.createRescue(world, { self: true, low: true });
  const eye = V(AT.x, height(AT.x, AT.z) + 2.1, AT.z);

  // 遠方的瞭望台：窗戶與探照燈是光的來源
  const wood = flat(0x5a4028, .9), tower = new T.Group();
  scene.add(tower);
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => rod(tower, V(a * 4, -1, b * 4), V(a * 3, 20.4, b * 3), .28, wood));
  for (let y = 3; y < 19; y += 5) {
    rod(tower, V(-3.7, y, -3.7), V(3.4, y + 5, -3.4), .13, wood);
    rod(tower, V(3.7, y, 3.7), V(3.4, y + 5, -3.4), .13, wood);
  }
  box(tower, 7, 4, 6, wood, 0, 22.6, 5);
  const roof = add(tower, new T.ConeGeometry(6.4, 2.6, 4), flat(0x2c2119, .9), 0, 25.9, 5);
  roof.rotation.y = Math.PI / 4;
  const pane = new T.MeshBasicMaterial({ color: 0xffc068, fog: false });
  [-2.1, 0, 2.1].forEach(x => box(tower, 1.6, 1.7, .1, pane, x, 23, 1.95));
  box(tower, .1, 1.7, 3.4, pane, 3.55, 23, 5);
  sprite(tower, 0xffa648, 9).position.set(1, 23, 1.7);
  const lens = sprite(tower, 0xfff2cc, 5);
  lens.position.set(0, 22.9, -2.6);
  const searchlight = new T.SpotLight(0xffefc0, 3, 220, .16, .9, 1);
  searchlight.position.copy(lens.position);
  scene.add(searchlight, searchlight.target);

  // ---------- 道具 ----------
  const lit = (c, ro, me) => { const m = flat(c, ro, me); m.emissive = new T.Color(c).multiplyScalar(.2); return m; };
  const metal = lit(0x68717c, .45, .4), grip = lit(0x1c1f24, .8, .1), brass = lit(0xc79a3a, .35, .7);

  const torch = new T.Group();
  cyl(torch, .046, .046, .46, metal, 0, 0, .1).rotation.x = Math.PI / 2;
  for (let i = 0; i < 4; i++) add(torch, new T.TorusGeometry(.046, .004, 8, 28), grip, 0, 0, .12 + i * .035);
  cyl(torch, .046, .08, .12, metal, 0, 0, -.18).rotation.x = Math.PI / 2;
  add(torch, new T.TorusGeometry(.08, .009, 10, 32), grip, 0, 0, -.24);
  box(torch, .024, .014, .06, brass, 0, .048, -.04);
  const bulb = sprite(torch, 0xfff1c8, .7);
  bulb.position.z = -.27;
  const torchLight = new T.SpotLight(0xffefc8, 0, 60, .42, .8, 1);
  torchLight.position.z = -.25;
  torchLight.target.position.set(0, 0, -20);
  torch.add(torchLight, torchLight.target);

  const whistle = new T.Group();
  cyl(whistle, .1, .1, .12, brass, 0, 0, 0).rotation.z = Math.PI / 2;
  box(whistle, .1, .062, .2, brass, 0, .068, .13);
  box(whistle, .07, .02, .05, grip, 0, .1, .02);
  add(whistle, new T.TorusGeometry(.035, .008, 8, 24), metal, 0, 0, -.13);
  rod(whistle, V(0, -.02, -.16), V(-.14, -.4, -.1), .008, lit(0xb04a30));

  const paperCanvas = canvas(512, 640), pg = paperCanvas.getContext('2d'), paperTex = texture(paperCanvas);
  const paper = new T.Mesh(new T.PlaneGeometry(.62, .775), new T.MeshBasicMaterial({ map: paperTex, side: T.DoubleSide, fog: false, color: 0xd8d2c4 }));
  const MORSE = N.ui.MORSE;
  function drawPaper() {
    const word = S && S.word, hard = S && S.hard;
    pg.fillStyle = '#efe3c2';
    pg.fillRect(0, 0, 512, 640);
    pg.fillStyle = '#4a3514';
    pg.textAlign = 'center';
    pg.font = '30px "DFKai-SB", "Microsoft JhengHei", serif';
    pg.fillText(word ? (hard ? '請用手電筒送出這個字' : '你送出的求救字') : '被發現後，這裡會出現單字', 256, 54);
    if (word) {
      pg.font = '600 58px Consolas, monospace';
      [...word].forEach((ch, i) => {
        const x = 256 + (i - (word.length - 1) / 2) * 70;
        pg.fillStyle = i < (S.sent || '').length ? '#2f7d4f' : '#3a3f47';
        pg.fillText(ch, x, 126);
      });
    }
    if (hard) {
      pg.fillStyle = '#4a3514';
      pg.font = '600 27px Consolas, monospace';
      pg.textAlign = 'left';
      Object.keys(MORSE).forEach((letter, i) => {
        const on = word && word[(S.sent || '').length] === letter;
        pg.fillStyle = on ? '#b0531a' : '#4a3514';
        pg.fillText(letter + ' ' + MORSE[letter].replace(/\./g, '•').replace(/-/g, '—'), 56 + (i > 12 ? 230 : 0), 190 + (i % 13) * 34);
      });
    } else if (word) {
      pg.font = '27px "DFKai-SB", "Microsoft JhengHei", serif';
      pg.fillText('燈號會自動重複閃爍', 256, 210);
    }
    paperTex.needsUpdate = true;
  }
  const PROPS = [
    { name: '手電筒', icon: 'torch', mesh: torch, at: V(.2, -.36, -1.05), turn: [.12, .1, 0] },
    { name: '哨子', icon: 'whistle', mesh: whistle, at: V(.06, -.32, -.95), turn: [.35, -.7, .1] },
    { name: '紙條', icon: 'note', mesh: paper, at: V(0, .02, -1.5), turn: [-.12, .04, .02] }
  ];
  PROPS.forEach((p, i) => {
    camera.add(p.mesh);
    p.show = 0;
    p.tab = element('button');
    p.tab.append(icon(p.icon), element('span', '', p.name));
    p.tab.onclick = () => choose(i);
    propBar.append(p.tab);
  });

  // ---------- 狀態 ----------
  let S = null, view = '', prop = 0, pressing = false, received = false, connected = false, t = 0;
  let seenLight = false, wasFound = false, hard = false, word = '', link = null;
  let finaleAt = 0, introduced = false, departed = false, dark = 1;
  let session = localStorage.getItem('session') || '';
  let code = /^#\d{6}$/.test(location.hash) ? location.hash.slice(1) : '';
  if (code) history.replaceState(null, '', location.pathname);   // 配對碼不留在網址列

  const REASONS = {
    stop_console: '搜救員按下了停止', stop_phone: '你按下了緊急停止', lost_console: '主控台斷線', lost_phone: '手機曾經斷線',
    lost_device: '主控板斷線', device_timeout: '主控板沒有回應', device_error: '主控板回報錯誤'
  };
  const RESULTS = { completed: '獲救', completed_no_reply: '獲救', cancelled: '取消', interrupted: '中斷' };
  const buzz = pattern => { if (navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate(pattern); };

  function button(text, action, className, parent = center) {
    const b = element('button', className, text);
    b.onclick = action;
    parent.append(b);
    return b;
  }
  let toastTimer;
  function notify(text) {
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
  }

  // ---------- 連線與配對 ----------
  function connect() {
    if (link) link.close();
    link = N.connect('/ws/phone', {
      hello: () => ({ code, session }),
      onMessage,
      onClose(reason) {
        connected = false;
        release();
        if (reason === 4401) { session = code = ''; localStorage.removeItem('session'); S = null; askCode('配對碼不正確或已更新'); return false; }
        if (reason === 4409) { S = null; askCode('已經有另一支手機在使用'); return false; }
        if (reason === 4429) { S = null; askCode('錯誤太多次，請一分鐘後再試'); return false; }
        if (reason === 4000) { showOverlay('已在另一個分頁開啟', ''); return false; }
        if (S) showOverlay('連線中斷', '正在重新連線…');
        else status.textContent = '正在連線…';
      }
    });
  }
  function askCode(message = '') {
    view = 'code'; hideOverlay(); center.className = ''; controls.hidden = stop.hidden = true; status.textContent = '';
    center.textContent = '';
    const note = element('div', 'note'), label = element('label', '', '輸入筆電上的 6 位配對碼'), input = element('input');
    Object.assign(input, { inputMode: 'numeric', maxLength: 6, autocomplete: 'off', id: 'code' });
    label.htmlFor = 'code';
    note.append(label, input);
    center.append(contours(), title('夜山尋光', '受困者'), note);
    if (message) center.append(element('p', 'soft', message));
    button('配對', () => {
      if (!/^\d{6}$/.test(input.value)) { notify('配對碼是 6 個數字'); return; }
      code = input.value;
      connect();
    }, 'primary');
  }
  function onMessage(type, p) {
    if (type === 'paired') { session = p.session; localStorage.setItem('session', session); connected = true; hideOverlay(); }
    else if (type === 'state') {
      if (p.state === 'search' && S && S.state !== 'search') release();   // 重新搜尋時燈已熄，要重新按
      if (S && S.state === 'rescue' && p.state === 'done') finaleAt = performance.now();
      else if (p.state !== 'done') finaleAt = 0;
      N.rescueClock.set(p.rescue);
      S = p; sync();
    }
    else if (type === 'light') { seenLight = p.on; if (S) { showStatus(); showControls(); } }
    else if (type === 'sent') { S.sent = p.text; drawPaper(); showStatus(); }
    else if (type === 'history') showHistory(p.rows);
    else if (type === 'note' || type === 'error') { notify(p.text); if (p.type === 'key') release(); if (p.type === 'received') received = false; }
  }

  function showOverlay(heading, text, online) {
    overlay.textContent = '';
    overlay.append(element('h2', '', heading));
    if (online) overlay.append(links([
      { icon: 'phone', name: '你', ok: true, text: '已連線' },
      { icon: 'console', name: '主控台', ok: online.console, text: online.console ? '已連線' : '斷線' },
      { icon: 'board', name: '主控板', ok: online.device, text: online.device ? '已連線' : '斷線' }], 1));
    overlay.append(element('p', 'soft', text));
    overlay.classList.add('show');
  }
  function hideOverlay() { overlay.classList.remove('show'); }

  const VIEWS = {
    idle: 'home', pairing: 'home', check: 'wait', search: 'play', found: 'play', receiving: 'play', decoding: 'play',
    dispatch: 'play', rescue: 'rescue', done: 'done'
  };
  function sync() {
    if (S.state === 'paused') {
      release();
      stop.hidden = true;
      showOverlay('任務暫停', (REASONS[S.reason] || '') + '。燈光與馬達已停止，等搜救員按繼續', S.online);
      return;
    }
    hideOverlay();
    let want = VIEWS[S.state];
    if (want === 'home' && S.ready) want = 'wait';
    if (want === 'done' && view === 'rescue' && finaleAt) { center.textContent = ''; stop.hidden = true; status.textContent = ''; return; }   // 等收尾播完
    stop.hidden = !['check', 'search', 'found', 'receiving', 'decoding', 'dispatch', 'rescue'].includes(S.state);
    controls.hidden = want !== 'play' || S.state === 'dispatch';
    if (S.found && !wasFound && want === 'play') { buzz([120, 80, 120]); chapter('你被發現了', S.hard ? '看紙條上的單字，用手電筒打出來' : '燈號會自動發送'); if (S.hard) choose(2); }
    wasFound = S.found;
    if (want !== view) {
      view = want; t = 0; center.textContent = ''; center.className = '';
      ({ home, wait: waitScreen, play, rescue, done })[want]();
    }
    drawPaper();
    showStatus();
    showControls();
  }
  const spotted = () => S.state === 'search' && pressing && prop === 0 && seenLight;
  function showStatus() {
    const sent = S.sent ? '　已送出 ' + S.sent : '';
    status.textContent = {
      search: spotted() ? '探照燈照到你了' : '用手電筒讓搜救員發現你', found: '你被發現了', receiving: (S.hard ? '用手電筒打出 ' + S.word : '求救燈號發送中') + sent,
      decoding: '搜救員正在解讀' + sent, dispatch: '搜救員讀懂了，正在呼叫支援', rescue: N.rescueClock.time() < N.rescueClock.call ? '搜救員正在呼叫支援' : S.unit === 'heli' ? '直升機正在接近' : '地面搜救隊正在接近'
    }[S.state] || '';
  }

  // ---------- 各畫面 ----------
  function home() {
    center.textContent = '';
    center.className = 'home' + (introduced ? ' seen' : '');
    introduced = true;
    center.append(contours(), title('夜山尋光', '受困者'), element('p', 'soft', '你在山裡迷路了，用光讓搜救員找到你'));
    const toggle = element('div', 'toggle');
    center.append(toggle);
    [['簡易', false], ['困難', true]].forEach(([text, value]) => {
      button(text, () => { hard = value; home(); }, hard === value ? 'on' : '', toggle);
    });
    let input = null;
    if (hard) {
      center.append(element('p', 'soft', '被發現後會拿到一個單字，自己按手電筒打出摩斯密碼'));
    } else {
      const note = element('div', 'note'), label = element('label', '', '寫下求救字（2～6 個英文字母）');
      input = element('input');
      Object.assign(input, { id: 'word', maxLength: 6, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, value: word });
      label.htmlFor = 'word';
      const code = element('div'), preview = () => { code.textContent = ''; code.append(morse(word)); };
      input.oninput = () => { word = input.value = input.value.toUpperCase().replace(/[^A-Z]/g, ''); preview(); };
      preview();
      note.append(label, input, code);
      center.append(note);
    }
    button('我準備好了', () => {
      if (!hard && !/^[A-Z]{2,6}$/.test(word)) { notify('請寫 2 到 6 個英文字母'); return; }
      if (input) input.blur();
      N.audio.unlock();
      link.send('ready', { hard, word: hard ? null : word });
    }, 'primary');
    button('紀錄', () => link.send('history'), 'link');
  }
  function waitScreen() {
    center.append(morse('READY', { step: .12 }), element('h2', '', '準備好了'), element('p', 'soft', '等搜救員完成裝置檢查'));
  }
  function play() { choose(0); }
  function rescue() { received = departed = false; center.className = 'low'; }
  function done() {
    center.className = 'ending';
    const scroll = element('div', 'scroll');
    scroll.append(N.ui.report(S.report || {}, [['你的難度', S.hard ? '困難' : '簡易']]));
    center.append(scroll, element('p', 'soft', '等搜救員開始下一次任務'));
  }
  function showHistory(rows) {
    overlay.textContent = '';
    const list = element('div', 'records');
    if (!rows.length) list.textContent = '還沒有紀錄';
    rows.forEach(r => {
      const line = element('div', 'record');
      [new Date(r.started * 1000).toLocaleDateString('zh-TW', { month: 'numeric', day: 'numeric' }), r.word || '—',
        RESULTS[r.result] || r.result, r.seconds === null ? '—' : r.seconds + ' 秒'].forEach(text => line.append(element('span', '', text)));
      list.append(line);
    });
    overlay.append(element('h2', '', '紀錄'), list);
    button('返回', hideOverlay, '', overlay);
    overlay.classList.add('show');
  }

  // ---------- 操作 ----------
  function choose(index) {
    release();
    prop = (index + PROPS.length) % PROPS.length;
    showControls();
  }
  function showControls() {
    if (!S) return;
    PROPS.forEach((p, i) => p.tab.classList.toggle('on', i === prop));
    use.style.setProperty('--spot', S.spot_seconds + 's');
    use.classList.toggle('spot', spotted());
    const auto = !S.hard && S.state !== 'search';
    if (prop === 0) {
      const waiting = S.state === 'found';
      useText.textContent = waiting ? '等一下' : auto ? '自動閃爍中' : '按住打燈';
      use.disabled = auto || waiting;
      tip.textContent = waiting ? '搜救員正在拿出筆記本' : auto ? '燈號會自動重複，不用按' : S.state === 'search' ? (spotted() ? '按住不要放，亮滿 3 秒就會被找到' : '按住亮燈，放開熄燈') : '短按是點，長按是劃，字母之間停一秒';
    } else if (prop === 1) {
      useText.textContent = '按住吹哨'; use.disabled = false; tip.textContent = '搜救員的電腦會聽到哨音';
    } else {
      const again = S.hard && ['receiving', 'decoding'].includes(S.state);
      useText.textContent = again ? '從頭重打' : '紙條'; use.disabled = !again;
      tip.textContent = again ? '打錯時按這裡，重新開始' : '';
    }
  }
  function press() {
    N.audio.unlock();
    if (pressing || use.disabled || !connected) return;
    if (prop === 2) { link.send('again'); choose(0); return; }
    pressing = true;
    use.classList.add('down');
    link.send(prop === 0 ? 'key' : 'whistle', { on: true });
    buzz(15);
    showStatus(); showControls();
  }
  function release() {
    if (!pressing) return;
    pressing = false;
    use.classList.remove('down');
    link.send(prop === 0 ? 'key' : 'whistle', { on: false });
    if (S) { showStatus(); showControls(); }
  }
  use.onpointerdown = e => { e.preventDefault(); press(); };
  ['pointerup', 'pointercancel', 'blur'].forEach(name => addEventListener(name, release));
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  addEventListener('contextmenu', e => e.preventDefault());

  let holdTimer = null;
  stop.onpointerdown = () => {
    stop.classList.add('holding');
    holdTimer = setTimeout(() => { link.send('stop'); buzz(200); cancelHold(); }, 800);
  };
  const cancelHold = () => { clearTimeout(holdTimer); stop.classList.remove('holding'); };
  ['pointerup', 'pointercancel'].forEach(name => addEventListener(name, cancelHold));
  stop.onpointerleave = cancelHold;

  // ---------- 每格更新 ----------
  const look = V(0, 26, 0), aim = V(0, 0, 0), stand = V(0, 0, 0), toTower = V(-eye.x, 0, -eye.z).normalize();
  const ease = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  camera.position.copy(eye);
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000), running = !(S && S.state === 'paused');
    last = now;
    if (running) t += dt;
    world.updateLight(dt, true);
    scene.fog.density += ((S && S.fog ? .017 : .0055) - scene.fog.density) * Math.min(1, dt);

    // 探照燈：搜尋時左右掃，發現後照向受困者
    const found = S && S.found && view !== 'home';
    const sweep = Math.PI / 6 + Math.sin(now / 4200) * .9;
    aim.lerp(found || (S && spotted()) ? eye : V(Math.sin(sweep) * 70, 4, -Math.cos(sweep) * 70), Math.min(1, dt * 3));
    searchlight.target.position.copy(aim);
    const facing = Math.max(0, 1 - aim.distanceTo(eye) / 28);
    lens.scale.setScalar(4 + 15 * facing);

    // 亮燈：搜尋時與困難模式看手指，簡易模式收訊時看光敏實際收到的光
    let on = pressing && prop === 0;
    if (S && !S.hard && running && ['receiving', 'decoding'].includes(S.state)) on = seenLight;
    if (S && S.state === 'found' && !S.found) on = true;   // 對準期間燈保持亮
    bulb.material.opacity = on ? 1 : 0;
    torchLight.intensity = on ? 2.4 : 0;

    PROPS.forEach((p, i) => {
      p.show += ((view === 'play' && i === prop ? 1 : 0) - p.show) * Math.min(1, dt * 9);
      const sway = Math.sin(now / 1100 + i) * .008, blow = pressing && prop === 1 && i === 1 ? Math.sin(now / 18) * .004 : 0;
      p.mesh.visible = p.show > .02;
      p.mesh.position.set(p.at.x + blow, p.at.y + sway - (1 - p.show) * .8, p.at.z);
      p.mesh.rotation.set(p.turn[0] - (1 - p.show) * .6, p.turn[1], p.turn[2]);
    });

    let goal = V(0, view === 'home' || view === 'wait' || view === 'done' ? 48 : 21, 0), quick = 2.5;
    stand.copy(eye);
    if (view === 'rescue') {
      const clock = N.rescueClock, e = clock.time() - clock.call, length = clock.arrive - clock.call, air = S.unit === 'heli';
      const f = finaleAt ? (now - finaleAt) / 1000 : -1, r = rescuers.update(S.unit, e, length, f, running ? dt : 0, now);
      if (e > 0 && !departed) { departed = true; chapter('救援出發', air ? '抬頭看，直升機來了' : '前方有頭燈靠近'); showStatus(); }
      if (e > 0) {
        goal = r.focus.clone();
        // 直升機到頭頂後，視線跟著吊下來的隊員
        if (air) goal.lerp(r.medic, .92 * ease((e - 7.2) / 1.8));
        quick = 5;
      }
      if (f >= 0) {
        // 收尾：直升機把你吊起帶走，或跟著隊員走
        stand.addScaledVector(toTower, air ? 5.9 * ease(f / .7) : r.walk).add(r.ride);
        stand.y += air ? Math.min(r.lift, 9) : Math.abs(Math.sin(r.walk * 2.6)) * .06;
        goal = air ? r.focus.clone().lerp(V(0, 17, 0), f > 2.6 ? 1 : .15) : r.focus.clone().addScaledVector(toTower, 4);
      }
      const sound = running ? r.near : 0;
      if (air) N.audio.rotor(sound); else N.audio.steps(sound);
      if (e > length + .1 && f < 0 && !center.childNodes.length && !received) {
        center.append(element('h2', '', air ? '直升機到了' : '搜救隊到了'));
        button('收到', () => { received = link.send('received'); if (received) center.textContent = ''; }, 'primary');
        buzz([200, 100, 200]);
      }
      if (f > N.FINALE) { view = 'done'; t = 0; center.textContent = ''; done(); look.set(0, 40, 0); }
    } else {
      rescuers.hide();
      N.audio.rotor(0);
    }
    // 開場與收尾用黑場接起來
    const after = finaleAt ? Math.abs((now - finaleAt) / 1000 - N.FINALE) : 9;
    dark = after < .6 ? 1 - after / .6 : Math.max(0, dark - dt * 1.4);
    fade.style.opacity = dark;
    veil.classList.toggle('show', view !== 'play' && view !== 'rescue');
    look.lerp(goal, Math.min(1, dt * quick));
    camera.position.set(stand.x, stand.y + Math.sin(now / 1500) * .03, stand.z);
    camera.lookAt(look);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  drawPaper();
  if (code || session) { status.textContent = '正在連線…'; connect(); } else askCode();
  requestAnimationFrame(frame);
})(window.N);
