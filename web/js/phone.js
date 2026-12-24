// 受困者畫面：第一人稱、直式。流程由後端決定
(function (N) {
  const { T, V, flat, add, box, cyl, rod, canvas, texture, sprite } = N;
  const { el: element, icon, morse, title, chapter } = N.ui;
  const $ = id => document.getElementById(id);
  const center = $('center'), status = $('status'), stop = $('stop'), controls = $('controls'), use = $('use'),
    useText = $('use-text'), propBar = $('props'), fade = $('fade'), veil = $('veil'), toast = $('toast'), overlay = $('overlay');

  // ---------- 場景 ----------
  const AT = { x: N.DISTANCE * .5, z: -N.DISTANCE * .866 };          // 與筆電預設的求救位置相同
  // 受困者四周，以及望向瞭望台的視線上不種樹
  const keepClear = (x, z) => {
    const along = (x * AT.x + z * AT.z) / (N.DISTANCE * N.DISTANCE);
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
  const tower = N.createTower(scene, height, { solid: true });
  const lens = sprite(tower, 0xfff2cc, 5);
  lens.position.set(0, 22.9, -2.6);
  const searchlight = new T.SpotLight(0xffefc0, 3, 220, .16, .9, 1);
  searchlight.position.copy(lens.position);
  scene.add(searchlight, searchlight.target);

  // ---------- 道具 ----------
  const lit = (c, ro, me) => { const m = flat(c, ro, me); m.emissive = new T.Color(c).multiplyScalar(.2); return m; };
  const metal = lit(0x68717c, .45, .4), grip = lit(0x1c1f24, .8, .1), brass = lit(0xc79a3a, .35, .7);

  const torch = new T.Group();
  cyl(torch, .046, .046, .95, metal, 0, 0, .345).rotation.x = Math.PI / 2;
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

  // 紙條：上面是手寫的單字，下面印著電碼
  const paperCanvas = canvas(1024, 1280), pg = paperCanvas.getContext('2d'), paperTex = texture(paperCanvas);
  const paper = new T.Mesh(new T.PlaneGeometry(.62, .775), new T.MeshBasicMaterial({ map: paperTex, side: T.DoubleSide, fog: false, transparent: true, color: 0xe2dccd }));
  const { MORSE } = N.ui;
  function drawPaper() {
    const word = S && S.word, hard = S && S.hard, sent = (S && S.sent || '').length;
    N.paper.stock(pg, 1024, 1280, { base: '#dccda6', seed: 19, wear: 4, folds: [[false, hard ? .235 : .5]] });
    const hand = px => { pg.font = px + 'px "Mountain Hand", "DFKai-SB", serif'; };
    pg.textAlign = 'center';
    pg.fillStyle = '#33291b';
    if (!word) { hand(58); pg.fillText('等對方發現你', 512, hard ? 180 : 640); }
    else {
      const gap = Math.min(hard ? 150 : 190, 860 / word.length), y = hard ? 196 : 600;
      [...word].forEach((ch, i) => {
        const x = 512 + (i - (word.length - 1) / 2) * gap;
        pg.save();
        pg.translate(x, y);
        pg.rotate((i % 3 - 1) * .035);
        hand(hard ? 150 : 200);
        pg.fillStyle = hard && i < sent ? 'rgba(52,58,72,.38)' : '#343a48';   // 打完的字淡掉
        pg.fillText(ch, 0, 0);
        pg.restore();
        if (hard && i === sent) {      // 現在要打的字：紅筆底線
          pg.strokeStyle = '#a53220'; pg.lineWidth = 9; pg.lineCap = 'round';
          pg.beginPath(); pg.moveTo(x - 50, y + 32); pg.quadraticCurveTo(x, y + 24, x + 54, y + 30); pg.stroke();
        }
        if (!hard) {
          const code = MORSE[ch] || '', size = Math.min(24, gap / 13), wide = [...code].reduce((w, s) => w + size * (s === '.' ? 1.75 : 3.45), -size * .75);
          N.paper.marks(pg, code, x - wide / 2, y + 100, size);
        }
      });
    }
    if (hard) {
      pg.fillStyle = 'rgba(51,41,27,.8)';
      pg.fillRect(70, 306, 884, 4); pg.fillRect(70, 314, 884, 1.5);
      N.paper.table(pg, 84, 326, 856, 900, { mark: word ? word[sent] : null });
    }
    paperTex.needsUpdate = true;
  }
  const PROPS = [
    { name: '手電筒', icon: 'torch', mesh: torch, at: V(0, -.3, -1.05), turn: [.12, .1, 0] },
    { name: '哨子', icon: 'whistle', mesh: whistle, at: V(0, -.28, -.95), turn: [.35, -.7, .1] },
    { name: '紙條', icon: 'note', mesh: paper, at: V(0, .1, -1.5), turn: [-.12, .04, .02] }
  ];
  PROPS.forEach((p, i) => {
    camera.add(p.mesh);
    p.show = 0;
    p.tab = element('button');
    p.tab.append(icon(p.icon));
    p.tab.ariaLabel = p.tab.title = p.name;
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
    const note = element('div', 'note'), label = element('label', '', '筆電日誌上的六個數字'), input = element('input');
    Object.assign(input, { inputMode: 'numeric', maxLength: 6, autocomplete: 'off', id: 'code' });
    label.htmlFor = 'code';
    note.append(label, input);
    if (message) note.append(element('p', 'fault', message));
    center.append(title('夜山尋光'), note);
    button('配對', () => {
      if (!/^\d{6}$/.test(input.value)) { notify('配對碼是 6 個數字'); return; }
      code = input.value;
      connect();
    }, 'sign', note);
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

  function showOverlay(heading, text) {
    overlay.textContent = '';
    const note = element('div', 'note');
    note.append(element('h2', '', heading), element('p', '', text));
    overlay.append(note);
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
      showOverlay('任務暫停', (REASONS[S.reason] || '') + '，等搜救員繼續');
      return;
    }
    hideOverlay();
    let want = VIEWS[S.state];
    if (want === 'home' && S.ready) want = 'wait';
    if (want === 'done' && view === 'rescue' && finaleAt) { center.textContent = ''; stop.hidden = true; status.textContent = ''; return; }   // 等收尾播完
    stop.hidden = !['check', 'search', 'found', 'receiving', 'decoding', 'dispatch', 'rescue'].includes(S.state);
    controls.hidden = want !== 'play' || S.state === 'dispatch';
    if (S.found && !wasFound && want === 'play') { buzz([120, 80, 120]); chapter('你被發現了'); if (S.hard) choose(2); }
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
    status.textContent = {
      search: spotted() ? '照到你了，別放開' : '', found: '', receiving: S.sent ? '已送出 ' + S.sent : '',
      decoding: '對方正在解讀', dispatch: '對方正在呼叫支援', rescue: ''
    }[S.state] || '';
  }

  // ---------- 各畫面 ----------
  function home() {
    center.textContent = '';
    center.className = 'home' + (introduced ? ' seen' : '');
    introduced = true;
    const note = element('div', 'note'), toggle = element('div', 'toggle');
    note.append(toggle);
    [['簡易', false], ['困難', true]].forEach(([text, value]) => {
      const b = button(text, () => { hard = value; home(); }, hard === value ? 'on' : '', toggle);
      b.ariaPressed = hard === value;
    });
    let input = null;
    if (hard) note.append(element('p', 'rule', '被發現後拿到單字，自己按燈打出來'));
    else {
      const label = element('label', '', '寫下求救字'), code = element('div', 'code'), preview = () => { code.textContent = ''; code.append(morse(word)); };
      input = element('input');
      Object.assign(input, { id: 'word', maxLength: 6, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, value: word });
      label.htmlFor = 'word';
      input.oninput = () => { word = input.value = input.value.toUpperCase().replace(/[^A-Z]/g, ''); preview(); };
      preview();
      note.append(label, input, code);
    }
    button('準備好了', () => {
      if (!hard && !/^[A-Z]{2,6}$/.test(word)) { notify('請寫 2 到 6 個英文字母'); return; }
      if (input) input.blur();
      N.audio.unlock();
      link.send('ready', { hard, word: hard ? null : word });
    }, 'sign', note);
    center.append(title('夜山尋光'), note);
    button('過去的紀錄', () => link.send('history'), 'link');
  }
  function waitScreen() {
    center.append(morse('READY', { step: .12 }), element('p', 'soft', '等搜救員檢查裝置'));
  }
  function play() { choose(0); }
  function rescue() { received = departed = false; center.className = 'low'; }
  function done() {
    center.className = 'ending';
    const scroll = element('div', 'scroll');
    scroll.append(N.ui.report(S.report || {}, [['難度', S.hard ? '困難' : '簡易']]));
    center.append(scroll);
    N.audio.tap(110, .5, 3.5);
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
    const note = element('div', 'note wide');
    note.append(element('h2', '', '過去的紀錄'), list);
    button('收起', hideOverlay, 'sign', note);
    overlay.append(note);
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
      useText.textContent = waiting ? '等一下' : auto ? '自動發送' : S.state === 'search' ? '按住' : '短點長劃';
      use.disabled = auto || waiting;
    } else if (prop === 1) {
      useText.textContent = '吹哨'; use.disabled = false;
    } else {
      const again = S.hard && ['receiving', 'decoding'].includes(S.state);
      useText.textContent = again ? '重打' : ''; use.disabled = !again;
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

  let holdTimer = null, heldAt = 0;
  stop.onpointerdown = () => {
    stop.classList.add('holding');
    heldAt = performance.now();
    holdTimer = setTimeout(() => { link.send('stop'); buzz(200); cancelHold(); }, 800);
  };
  const cancelHold = () => { clearTimeout(holdTimer); stop.classList.remove('holding'); };
  stop.onclick = () => { if (performance.now() - heldAt < 800) notify('按住才會停止'); };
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
    scene.fog.density += ((S && S.fog ? .0115 : .0042) - scene.fog.density) * Math.min(1, dt);

    // 探照燈：搜尋時左右掃，發現後照向受困者
    const found = S && S.found && view !== 'home';
    const sweep = Math.PI / 6 + Math.sin(now / 4200) * .9;
    aim.lerp(found || (S && spotted()) ? eye : V(Math.sin(sweep) * N.DISTANCE, eye.y, -Math.cos(sweep) * N.DISTANCE), Math.min(1, dt * 3));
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
      if (e > 0 && !departed) { departed = true; chapter(air ? '聽，直升機' : '有燈靠近'); showStatus(); }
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
                button('收到', () => { received = link.send('received'); if (received) center.textContent = ''; }, 'got');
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
    veil.classList.toggle('show', view === 'wait' || view === 'done');
    look.lerp(goal, Math.min(1, dt * quick));
    camera.position.set(stand.x, stand.y + Math.sin(now / 1500) * .03, stand.z);
    camera.lookAt(look);
    placeUse();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  // 按鈕是圍著手上道具的光圈，跟著道具在畫面上的位置
  const spotAt = V(0, 0, 0);
  function placeUse() {
    if (controls.hidden) return;
    camera.updateMatrixWorld();
    PROPS[prop].mesh.getWorldPosition(spotAt).project(camera);
    const y = prop === 2 ? innerHeight - 190 : (1 - spotAt.y) / 2 * innerHeight, x = prop === 2 ? innerWidth / 2 : (spotAt.x + 1) / 2 * innerWidth;
    use.style.left = Math.max(84, Math.min(innerWidth - 84, x)) + 'px';
    use.style.top = Math.min(innerHeight - 170, y) + 'px';
  }

  drawPaper();
  Promise.all([document.fonts.load('30px "Mountain Hand"'), document.fonts.load('600 30px "Mountain Serif"')]).then(drawPaper);
  if (new URLSearchParams(location.search).has('view')) hideOverlay();
  else if (code || session) { status.textContent = '正在連線…'; connect(); } else askCode();
  // 只看畫面：?view=home|play|hard|rescue|done|paused|history，資料是示範用
  const demo = new URLSearchParams(location.search).get('view');
  if (demo) {
    if (link) link.close();
    connected = true;
    link = { send: () => true, close() {} };
    S = {
      state: { home: 'pairing', play: 'search', hard: 'receiving', history: 'pairing' }[demo] || demo, online: { console: true, device: false }, reason: 'lost_device', hard: demo === 'hard', word: demo === 'home' ? '' : 'SOS', sent: 'S',
      found: demo === 'hard', spot_seconds: 3, unit: 'heli', report: { word: 'SOS', seconds: 96, wrong: 1, unit: 'heli', bearing: 26, simulated: true, phases: { search: 22, receiving: 18, decoding: 15, dispatch: 20, rescue: 16 } }
    };
    if (demo === 'rescue') N.rescueClock.set({ ms: 14500, call_ms: 4000, arrive_ms: 14000, running: true });
    sync();
    if (demo === 'history') showHistory([{ started: Date.now() / 1000, word: 'SOS', result: 'completed', seconds: 96 }, { started: Date.now() / 1000, word: 'HELP', result: 'cancelled', seconds: 31 }]);
  }
  requestAnimationFrame(frame);
})(window.N);
