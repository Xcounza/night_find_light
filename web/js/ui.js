// 兩端共用的圖形元件：摩斯點劃、等高線、連線圖、階段標題、任務報告
(function (N) {
  const NS = 'http://www.w3.org/2000/svg';
  const MORSE = {
    A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
    N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..'
  };
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function svg(tag, attributes = {}, parent) {
    const e = document.createElementNS(NS, tag);
    Object.entries(attributes).forEach(([k, v]) => e.setAttribute(k, v));
    if (parent) parent.append(e);
    return e;
  }

  // 24×24 線條圖示
  const ICONS = {
    phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
    board: 'M6 6h12v12H6zM10 10h4v4h-4zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3',
    console: 'M4 5h16v11H4zM2 19h20',
    oled: 'M3 6h18v12H3zM7 10h6M7 14h9',
    dht: 'M12 3s5 6 5 10a5 5 0 0 1-10 0c0-4 5-10 5-10zM10 14a2 2 0 0 0 2 2',
    light: 'M4 10v4h5l5 4V6l-5 4zM17 8l3-2M18 12h3M17 16l3 2',
    buzzer: 'M5 10v4h3l4 4V6l-4 4zM15 9a4 4 0 0 1 0 6M17.5 6.5a8 8 0 0 1 0 11',
    heli: 'M2 5h17M10.5 5v3M4 12l4 1c0-3 2-5 5-5 4 0 7 3 7 6 0 1-1 2-2 2h-6c-2 0-4-1-4-3M4 10v4M9 19h11M12 16v3M17 16v3M15 8v4h5',
    team: 'M8 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM5 20l2-6-1-5h4l2 3 2 1M7 14l3 2 1 4M16 9v11M17 7a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3',
    torch: 'M3 9v6h5l3 2h3V7h-3L8 9zM17 9l4-2M18 12h4M17 15l4 2',
    whistle: 'M3 8h13v4a5 5 0 1 1-9-1H3zM19 5l2-2M20 9h2',
    note: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5',
    check: 'M5 12.5l4.5 4.5L19 7'
  };
  function icon(name, className = '') {
    const s = svg('svg', { viewBox: '0 0 24 24', class: 'icon ' + className, 'aria-hidden': 'true' });
    svg('path', { d: ICONS[name] }, s);
    return s;
  }

  // 一個字的點劃；step 是每一格的延遲秒數，依序亮起
  function morse(word, { letters = false, delay = 0, step = .09 } = {}) {
    const box = el('span', 'morse' + (letters ? ' with-letters' : ''));
    box.setAttribute('aria-label', word);
    let n = 0;
    [...word].forEach(ch => {
      const group = el('span', 'letter'), marks = el('span', 'marks');
      [...(MORSE[ch] || '')].forEach(s => {
        const m = el('i', s === '-' ? 'dash' : 'dot');
        m.style.animationDelay = delay + n * step + 's';
        n += s === '-' ? 2 : 1;
        marks.append(m);
      });
      group.append(marks);
      if (letters) {
        const b = el('b', '', ch);
        b.style.animationDelay = delay + n * step + 's';
        group.append(b);
      }
      n += 1.5;
      box.append(group);
    });
    return box;
  }

  // 等高線：一圈圈略微變形的封閉曲線
  function ring(cx, cy, r, seed, squash = .7) {
    let d = '';
    for (let i = 0; i <= 72; i++) {
      const a = i / 72 * Math.PI * 2;
      const k = r * (1 + .13 * Math.sin(a * 2 + seed) + .07 * Math.sin(a * 3 - seed * 2 + r * .012) + .035 * Math.sin(a * 5 + seed * 3));
      d += (i ? 'L' : 'M') + (cx + Math.cos(a) * k).toFixed(1) + ' ' + (cy + Math.sin(a) * k * squash).toFixed(1);
    }
    return d + 'Z';
  }
  function contours(className, count = 11) {
    const s = svg('svg', { viewBox: '0 0 800 600', class: 'contours ' + (className || ''), 'aria-hidden': 'true', preserveAspectRatio: 'xMidYMid slice' });
    for (let i = 0; i < count; i++) {
      const path = svg('path', { d: ring(330, 330, 34 + i * 44, 1.7, .72), pathLength: 1 }, s);
      path.style.animationDelay = i * .09 + 's';
    }
    return s;
  }

  function title(text, sub) {
    const box = el('div', 'title'), h = el('h1');
    h.setAttribute('aria-label', text);
    [...text].forEach((ch, i) => {
      const s = el('span', '', ch);
      s.style.animationDelay = .35 + i * .28 + 's';
      h.append(s);
    });
    const line = el('div', 'title-line');
    line.append(morse('SOS', { delay: 1.7, step: .13 }), el('span', '', sub));
    box.append(h, el('i', 'sweep'), line);
    return box;
  }

  // 裝置連線圖：nodes = [{ icon, name, text, ok }]，中間以線相連；線的狀態看右邊（center 左側則看左邊）
  function links(nodes, center) {
    const box = el('div', 'links');
    nodes.forEach((n, i) => {
      if (i) {
        const other = i <= center ? nodes[i - 1] : n;
        box.append(el('i', 'wire ' + (other.ok ? 'on' : 'off')));
      }
      const node = el('div', 'node ' + (n.ok ? 'on' : 'off')), chip = el('span', 'chip');
      chip.append(icon(n.icon));
      node.append(chip, el('strong', '', n.name), el('small', '', n.text || ''));
      box.append(node);
    });
    return box;
  }

  // 階段標題：短暫出現，不擋操作
  let chapterTimer;
  function chapter(text, sub = '') {
    let box = document.getElementById('chapter');
    if (!box) { box = el('div'); box.id = 'chapter'; document.body.append(box); }
    box.textContent = '';
    box.className = '';
    void box.offsetWidth;
    box.append(el('strong', '', text), el('i'), el('span', '', sub));
    box.className = 'show';
    clearTimeout(chapterTimer);
    chapterTimer = setTimeout(() => { box.className = ''; }, 2400);
  }

  function count(node, to, delay, suffix = '') {
    if (still || !to) { node.textContent = to + suffix; return; }
    node.textContent = '0' + suffix;
    const from = performance.now() + delay * 1000;
    requestAnimationFrame(function tick(now) {
      const k = Math.max(0, Math.min(1, (now - from) / 1100)), v = 1 - Math.pow(1 - k, 3);
      node.textContent = Math.round(to * v) + suffix;
      if (k < 1 && node.isConnected) requestAnimationFrame(tick);
    });
  }

  const PHASES = [['search', '搜尋'], ['receiving', '收訊'], ['decoding', '解讀'], ['dispatch', '呼叫'], ['rescue', '救援']];

  // 瞭望台到受困者的地圖；方位 0 度朝上
  function map(r) {
    const s = svg('svg', { viewBox: '0 0 340 340', class: 'map', role: 'img', 'aria-label': '瞭望台到受困者的路線，方位 ' + Math.round(r.bearing || 0) + ' 度' });
    const tower = [170, 262], a = (r.bearing || 0) * Math.PI / 180, far = 176;
    const goal = [tower[0] + Math.sin(a) * far, tower[1] - Math.cos(a) * far];
    const lines = svg('g', { class: 'map-lines' }, s);
    for (let i = 0; i < 7; i++) svg('path', { d: ring(goal[0] * .75 + 30, goal[1] * .8 + 20, 22 + i * 27, 2.4, .8) }, lines);
    for (let i = 0; i < 4; i++) svg('path', { d: ring(tower[0], tower[1] + 6, 16 + i * 19, .6, .6) }, lines);
    const arc = svg('g', { class: 'map-arc' }, s);
    for (let d = -90; d <= 90; d += 15) {
      const t = d * Math.PI / 180, inner = far + 12, outer = inner + (d % 45 ? 5 : 10);
      svg('line', { x1: tower[0] + Math.sin(t) * inner, y1: tower[1] - Math.cos(t) * inner, x2: tower[0] + Math.sin(t) * outer, y2: tower[1] - Math.cos(t) * outer }, arc);
    }
    const spread = .1, edge = w => (tower[0] + Math.sin(a + w) * far) + ' ' + (tower[1] - Math.cos(a + w) * far);
    svg('path', { class: 'map-beam', d: `M${tower[0]} ${tower[1]}L${edge(-spread)}L${edge(spread)}Z` }, s);
    let route;
    if (r.unit === 'heli') {
      const bend = [(tower[0] + goal[0]) / 2 - Math.cos(a) * 46, (tower[1] + goal[1]) / 2 - Math.sin(a) * 46];
      route = `M${tower[0]} ${tower[1]}Q${bend[0]} ${bend[1]} ${goal[0]} ${goal[1]}`;
    } else {
      route = `M${tower[0]} ${tower[1]}`;
      for (let i = 1; i <= 24; i++) {
        const k = i / 24, side = Math.sin(k * 9) * 15 * Math.sin(k * Math.PI);
        route += `L${tower[0] + Math.sin(a) * far * k + Math.cos(a) * side} ${tower[1] - Math.cos(a) * far * k + Math.sin(a) * side}`;
      }
    }
    const mask = svg('mask', { id: 'route-mask' }, svg('defs', {}, s));
    svg('path', { d: route, class: 'map-draw', pathLength: 1 }, mask);
    svg('path', { d: route, class: 'map-route', mask: 'url(#route-mask)' }, s);
    svg('path', { class: 'map-tower', d: `M${tower[0] - 7} ${tower[1] + 9}L${tower[0]} ${tower[1] - 9}L${tower[0] + 7} ${tower[1] + 9}Z` }, s);
    svg('circle', { class: 'map-ping', cx: goal[0], cy: goal[1], r: 8 }, s);
    svg('circle', { class: 'map-goal', cx: goal[0], cy: goal[1], r: 5 }, s);
    const label = (x, y, text, anchor) => { svg('text', { x, y, 'text-anchor': anchor || 'middle' }, s).textContent = text; };
    label(tower[0], tower[1] + 28, '瞭望台');
    label(goal[0] + (goal[0] > 210 ? -14 : 14), goal[1] + 4, '受困者', goal[0] > 210 ? 'end' : 'start');
    return s;
  }

  // 任務報告。facts：[[名稱, 內容]]，由各端決定
  function report(r, facts) {
    const box = el('section', 'dossier'), left = el('div', 'dossier-map'), right = el('div', 'dossier-body');
    left.append(map(r), el('span', 'bearing', `方位 ${Math.round(r.bearing || 0)}°${r.simulated ? '（模擬）' : ''}`), el('div', 'seal', '已尋獲'));
    const head = el('header');
    head.append(el('small', '', '搜救任務報告'), el('h2', '', r.unit === 'heli' ? '直升機完成吊掛救援' : '地面搜救隊完成救援'));
    const word = el('div', 'dossier-word');
    word.append(morse(r.word || '', { letters: true, delay: 1.5, step: .07 }));
    const numbers = el('div', 'numbers');
    [[r.seconds || 0, '秒', '總時間'], [r.wrong || 0, '次', '解讀錯誤']].forEach(([value, unit, name]) => {
      const cell = el('div'), big = el('b');
      count(big, value, 2.2);
      const line = el('span', 'big');
      line.append(big, el('em', '', unit));
      cell.append(line, el('small', '', name));
      numbers.append(cell);
    });
    facts.forEach(([name, value]) => {
      const cell = el('div', 'fact');
      cell.append(el('span', '', value), el('small', '', name));
      numbers.append(cell);
    });
    const phases = el('div', 'phases'), bar = el('div', 'phase-bar'), key = el('div', 'phase-key');
    const all = PHASES.map(([id, name]) => [name, (r.phases || {})[id] || 0]), longest = Math.max(1, ...all.map(x => x[1]));
    all.forEach(([name, value], i) => {
      const row = el('div', 'phase'), track = el('i'), fill = el('u');
      fill.style.setProperty('--w', value / longest);
      fill.style.animationDelay = 2.6 + i * .14 + 's';
      track.append(fill);
      row.append(el('span', '', name), track, el('b', '', value < 1 ? '不到 1 秒' : Math.round(value) + ' 秒'));
      bar.append(row);
    });
    phases.append(bar, key);
    right.append(head, word, numbers, phases);
    box.append(left, right);
    return box;
  }

  N.ui = { MORSE, el, svg, icon, morse, contours, title, links, chapter, report, still };
})(window.N = window.N || {});
