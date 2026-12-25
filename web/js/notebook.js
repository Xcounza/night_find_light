// 筆記本、摩斯表、鉛筆：所有筆畫都排進佇列，逐格連續移動
(function (N) {
  const { T, V, canvas, texture } = N;

  N.MORSE = {
    A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
    N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..'
  };
  // 手寫字型：座標 x 0~4、y 0~6，| 分隔不同筆畫
  const FONT = {
    A: '06,20,46|13,33', B: '00,06,36,45,44,33,03|00,30,41,42,33', C: '41,30,10,01,05,16,36,45', D: '00,06,26,45,41,20,00',
    E: '40,00,06,46|03,33', F: '40,00,06|03,33', G: '41,30,10,01,05,16,36,45,43,23', H: '00,06|40,46|03,43', I: '10,30|20,26|16,36',
    J: '40,45,36,16,05', K: '00,06|40,03,46', L: '00,06,46', M: '06,00,23,40,46', N: '06,00,46,40', O: '10,30,41,45,36,16,05,01,10',
    P: '06,00,30,41,42,33,03', Q: '10,30,41,45,36,16,05,01,10|24,46', R: '06,00,30,41,42,33,03|23,46',
    S: '41,30,10,01,02,13,33,44,45,36,16,05', T: '00,40|20,26', U: '00,05,16,36,45,40', V: '00,26,40', W: '00,16,23,36,40',
    X: '00,46|40,06', Y: '00,23,40|23,26', Z: '00,40,06,46', '?': '01,10,30,41,42,23,24|26,27'
  };
  const REST = [489, 476], GRAPHITE = '#343a48', RED = '#c0271a', MAX_ROWS = 6, MAX_SYMBOLS = 5;
  const ease = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

  N.createNotebook = function (camera) {
    const kit = new T.Group();
    camera.add(kit);
    kit.visible = false;

    function sheet(w, h, map, order, parent, segments = 1) {
      const m = new T.Mesh(new T.PlaneGeometry(w, h, segments, segments),
        new T.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, side: T.DoubleSide, fog: false }));
      m.renderOrder = order;
      parent.add(m);
      return m;
    }

    const PAD = .34, R = 2;            // 本子的中心；貼圖是 512 座標的幾倍
    const { stock, lead, table, random, SERIF } = N.paper;

    // 本子投在暗處的影子
    const dark = canvas(256, 256), dg = dark.getContext('2d');
    dg.shadowColor = '#000'; dg.shadowBlur = 30; dg.shadowOffsetX = 512;
    dg.fillRect(40 - 512, 40, 176, 176);
    const shadow = sheet(1.78, 1.78, texture(dark), 8, kit);
    shadow.position.set(PAD + .02, -.05, 0);
    shadow.material.opacity = .6;

    // 封底：磨舊的油布硬板
    const cover = canvas(512, 524), cg = cover.getContext('2d');
    {
      const rnd = random(23);
      cg.beginPath(); cg.moveTo(14, 0); cg.lineTo(498, 0); cg.quadraticCurveTo(512, 0, 512, 14); cg.lineTo(512, 508); cg.quadraticCurveTo(511, 523, 496, 524);
      cg.lineTo(16, 524); cg.quadraticCurveTo(1, 523, 0, 508); cg.lineTo(0, 14); cg.quadraticCurveTo(0, 0, 14, 0); cg.clip();
      cg.fillStyle = '#39382b'; cg.fillRect(0, 0, 512, 524);
      for (let i = 0; i < 5200; i++) { cg.fillStyle = `rgba(${rnd() > .5 ? '196,186,146' : '0,0,0'},${rnd() * .1})`; cg.fillRect(rnd() * 512, rnd() * 524, 1 + rnd() * 2, 1 + rnd() * 2); }
      for (let i = 0; i < 150; i++) {       // 邊角磨出底下的紙板
        const k = rnd(), d = rnd() * rnd() * 9, side = i % 4;
        cg.fillStyle = `rgba(150,124,82,${.15 + rnd() * .4})`;
        cg.fillRect(side < 2 ? k * 512 : side === 2 ? d : 510 - d, side > 1 ? k * 524 : side ? 522 - d : d, side < 2 ? 4 + rnd() * 16 : 2, side < 2 ? 2 : 4 + rnd() * 16);
      }
    }
    sheet(1.2, 1.228, texture(cover), 10, kit).position.set(PAD, -.004, 0);

    // 底下還沒用到的紙
    const spare = canvas(512, 512);
    stock(spare.getContext('2d'), 512, 512, { base: '#cdbf9d', seed: 31 });
    const spareTex = texture(spare);
    [[.011, -.016, -.006], [.005, -.008, .003]].forEach(([x, y, turn]) => {
      const m = sheet(1.1, 1.1, spareTex, 11, kit);
      m.position.set(PAD + x, y, 0);
      m.rotation.z = turn;
    });

    // 紙面 = 印刷的底 + 鉛筆層（可擦）
    const paper = canvas(512 * R, 512 * R), pctx = paper.getContext('2d'), paperTex = texture(paper);
    const ink = canvas(512 * R, 512 * R), ictx = ink.getContext('2d');
    const form = canvas(512 * R, 512 * R), fg = form.getContext('2d');
    ictx.scale(R, R);
    const PENS = { graphite: lead(ictx, GRAPHITE), red: lead(ictx, RED, 9) };
    sheet(1.1, 1.1, paperTex, 12, kit).position.x = PAD;
    let dirty = true;

    // 印好的格式：左邊欄放編號，上面抄燈號，下面寫答案
    function print() {
      stock(fg, 512 * R, 512 * R, { seed: 11 });
      fg.save();
      fg.scale(R, R);
      const line = (x0, y0, x1, y1, color, width) => { fg.strokeStyle = color; fg.lineWidth = width; fg.beginPath(); fg.moveTo(x0, y0); fg.lineTo(x1, y1); fg.stroke(); };
      for (let i = 0; i < 17; i++) {        // 線圈孔
        fg.fillStyle = '#1c1a13';
        fg.beginPath(); fg.ellipse(32 + i * 28, 16, 4.6, 5.4, 0, 0, 7); fg.fill();
        line(27.5 + i * 28, 21, 36.5 + i * 28, 21, 'rgba(255,250,230,.5)', 1);
      }
      for (let i = 0; i < MAX_ROWS; i++) line(14, 116 + i * 46, 498, 116 + i * 46, 'rgba(84,104,116,.42)', 1.1);
      line(60, 44, 60, 498, 'rgba(158,58,40,.45)', 1.3);
      line(14, 366, 498, 366, 'rgba(60,46,26,.6)', 1.6);
      line(14, 370, 498, 370, 'rgba(60,46,26,.4)', .8);
      fg.fillStyle = 'rgba(50,36,18,.95)';
      fg.textAlign = 'center';
      fg.font = '600 19px ' + SERIF;
      fg.fillText('燈號', 37, 62);
      fg.fillText('解讀', 37, 394);
      fg.font = '600 15px ' + SERIF;
      for (let i = 0; i < MAX_ROWS; i++) fg.fillText(i + 1, 37, 106 + i * 46);
      for (let i = 0; i < wordLength; i++) line(70 + i * 65, 470, 118 + i * 65, 470, 'rgba(60,46,26,.75)', 1.8);
      fg.restore();
      dirty = true;
    }
    function compose() {
      pctx.clearRect(0, 0, 512 * R, 512 * R);
      pctx.drawImage(form, 0, 0);
      pctx.drawImage(ink, 0, 0);
      paperTex.needsUpdate = true;
    }

    // 上緣的雙線圈
    const wire = canvas(1024, 158), wg = wire.getContext('2d');
    for (let i = 0; i < 17; i++) for (const s of [-1, 1]) {
      const x = (32 + i * 28) * 2 + s * 5;
      [['rgba(0,0,0,.45)', 9, 3], ['#4c4d4a', 6.5, 0], ['#a9a89f', 3, -1], ['#e9e4d2', 1.1, -1.6]].forEach(([color, width, shift]) => {
        wg.strokeStyle = color; wg.lineWidth = width; wg.lineCap = 'round';
        wg.beginPath(); wg.moveTo(x + shift, 121); wg.bezierCurveTo(x + shift - 7, 80, x + shift - 5, 26, x + shift + 5, 24); wg.stroke();
      });
    }
    sheet(1.1, .17, texture(wire), 14, kit).position.set(PAD, .56, 0);

    // 壓在本子底下的電碼卡
    const chart = canvas(1120, 1240), cctx = chart.getContext('2d'), chartTex = texture(chart);
    const under = sheet(1.4, 1.54, shadow.material.map, 8, kit);
    under.position.set(-.67, -.02, 0);
    under.material.opacity = .5;
    const card = sheet(.94, 1.04, chartTex, 9, kit);
    card.position.set(-.68, .01, 0);
    card.rotation.z = under.rotation.z = .028;
    let halo = null;

    function drawChart() {
      stock(cctx, 1120, 1240, { base: '#d3bf92', seed: 47, wear: 2.5, folds: [[false, .52]] });
      cctx.strokeStyle = cctx.fillStyle = '#33291b';
      cctx.lineWidth = 4; cctx.strokeRect(48, 48, 966, 1144);
      cctx.lineWidth = 1.5; cctx.strokeRect(58, 58, 946, 1124);
      cctx.textAlign = 'center';
      cctx.font = '600 50px ' + SERIF;
      cctx.fillText('摩 斯 電 碼', 531, 128);
      cctx.fillRect(58, 158, 946, 2);
      table(cctx, 82, 168, 898, 1004, { mark: halo });
      chartTex.needsUpdate = true;
    }

    // 印章
    const seal = canvas(256, 256), s = seal.getContext('2d');
    s.strokeStyle = s.fillStyle = RED;
    const sealTex = texture(seal);
    function engrave() {
      const rnd = random(3);
      s.globalCompositeOperation = 'source-over';
      s.clearRect(0, 0, 256, 256);
      s.lineWidth = 9; s.beginPath(); s.arc(128, 128, 108, 0, 7); s.stroke();
      s.lineWidth = 3; s.beginPath(); s.arc(128, 128, 94, 0, 7); s.stroke();
      s.font = '600 66px ' + SERIF; s.textAlign = 'center'; s.fillText('正確', 128, 152);
      s.globalCompositeOperation = 'destination-out';     // 印泥沒沾滿的地方
      for (let i = 0; i < 900; i++) { s.globalAlpha = rnd() * .7; s.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 3, 1 + rnd() * 2); }
      s.globalAlpha = 1;
      sealTex.needsUpdate = true;
    }
    const stamp = sheet(.36, .36, sealTex, 18, kit);
    stamp.visible = false;

    // 鉛筆：原點是筆尖接觸點；翻轉時以筆身中點旋轉
    const LENGTH = .66;
    const pencil = new T.Group(), body = new T.Group();
    body.position.y = LENGTH / 2;
    pencil.add(body);
    kit.add(pencil);
    // 六角木桿：每一面亮度不同，舊漆、銅箍和用過的橡皮擦
    const facets = (color, bands, lines) => {
      const c = canvas(96, 64), g = c.getContext('2d');
      g.fillStyle = color; g.fillRect(0, 0, 96, 64);
      bands.forEach((v, i) => { g.fillStyle = v > 0 ? `rgba(255,240,205,${v})` : `rgba(12,6,0,${-v})`; g.fillRect(i * 96 / bands.length, 0, 96 / bands.length + 1, 64); });
      (lines || []).forEach(([y, h, tone]) => { g.fillStyle = tone; g.fillRect(0, y, 96, h); });
      return new T.MeshBasicMaterial({ map: texture(c), transparent: true, fog: false });
    };
    const SIX = [-.42, -.1, .2, .04, -.28, -.5], ROUND = [-.5, -.34, -.12, .12, .34, .16, -.02, -.16, -.3, -.42, -.5, -.55];
    [[.002, .007, .035, .0175, '#33363b', ROUND, 12], [.007, .023, .075, .0725, '#b98f5a', ROUND, 12],
      [.0235, .0235, .43, .325, '#a5691f', SIX, 6, [[2, 2, 'rgba(240,214,150,.6)'], [58, 1, 'rgba(60,30,6,.5)']]],
      [.0245, .0245, .06, .57, '#a98d58', ROUND, 24, [[12, 5, 'rgba(50,34,10,.55)'], [26, 5, 'rgba(50,34,10,.55)'], [40, 5, 'rgba(50,34,10,.55)']]],
      [.021, .018, .045, .6225, '#a4665c', ROUND, 24]].forEach(([bottom, top, h, y, color, bands, sides, lines]) => {
      const m = new T.Mesh(new T.CylinderGeometry(top, bottom, h, sides), facets(color, bands, lines));
      m.position.y = y - LENGTH / 2;
      m.renderOrder = 20;
      body.add(m);
    });
    // 鉛筆落在紙上的影子
    const smear = canvas(32, 256), mg = smear.getContext('2d');
    for (let i = 0; i < 16; i++) { mg.fillStyle = 'rgba(20,10,0,.09)'; mg.fillRect(i, i * 1.5, 32 - 2 * i, 256 - i * 4); }
    const cast = sheet(.075, .6, texture(smear), 16, kit);
    cast.geometry.translate(0, .3, 0);
    cast.rotation.z = -.78;
    pencil.rotation.set(.35, 0, -.6);

    let jobs = [], pen = REST.slice(), end = REST.slice(), flip = 0;
    let wordLength = 4, row = 0, col = 0, symbolX = 70, answer = '', entries = [];
    let judge = null, balls = [];

    function move(to) {
      const d = Math.hypot(to[0] - end[0], to[1] - end[1]);
      if (d > 1) jobs.push({ type: 'move', a: end.slice(), b: to, dur: Math.min(.3, .09 + d / 1600), t: 0 });
      end = to.slice();
    }
    function path(points, type, color, width, speed) {
      move(points[0]);
      for (let i = 1; i < points.length; i++) {
        const d = Math.hypot(points[i][0] - end[0], points[i][1] - end[1]);
        jobs.push({ type, color, width, a: end.slice(), b: points[i], dur: Math.max(.005, d / speed), t: 0 });
        end = points[i].slice();
      }
    }
    // 轉折平緩的地方走弧線，銳角保留，寫出來才像手寫而不是折線
    function curve(points) {
      const out = [points[0]], dir = (a, b) => [b[0] - a[0], b[1] - a[1]], len = v => Math.hypot(v[0], v[1]) || 1;
      const tangent = i => {
        const a = points[i - 1], b = points[i], c = points[i + 1];
        if (!a || !c) return null;
        const u = dir(a, b), v = dir(b, c), lu = len(u), lv = len(v);
        if ((u[0] * v[0] + u[1] * v[1]) / (lu * lv) < .45) return null;
        const m = [u[0] / lu + v[0] / lv, u[1] / lu + v[1] / lv], k = len(m);
        return [m[0] / k, m[1] / k];
      };
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1], d = dir(a, b), l = len(d), ta = tangent(i), tb = tangent(i + 1);
        if (!ta && !tb) { out.push(b); continue; }
        const u = ta || [d[0] / l, d[1] / l], v = tb || [d[0] / l, d[1] / l];
        for (let k = 1; k <= 5; k++) {
          const f = k / 5, g = f * f, h = g * f, p = [0, 1].map(n => a[n] * (2 * h - 3 * g + 1) + u[n] * l * (h - 2 * g + f) + b[n] * (3 * g - 2 * h) + v[n] * l * (h - g));
          out.push(p);
        }
      }
      return out;
    }
    function writeLetter(ch, x, y, scale) {
      const shaky = {}, at = p => {
        const [dx, dy] = shaky[p] = shaky[p] || [(Math.random() - .5) * .34, (Math.random() - .5) * .34];
        return [x + (Number(p[0]) + dx + (6 - p[1]) * .1 - .3) * scale, y + (Number(p[1]) + dy) * scale];
      };
      FONT[ch].split('|').forEach(stroke => path(curve(stroke.split(',').map(at)), 'ink', 'graphite', scale > 7 ? 5.4 : 3.6, scale * 36));
    }
    const call = fn => jobs.push({ type: 'call', fn, dur: 0, t: 0 });

    function addSymbol(symbol) {
      if (row >= MAX_ROWS || col >= MAX_SYMBOLS) return false;
      const y = 100 + row * 46, width = symbol === '.' ? 5 : 34;
      const slope = (Math.random() - .5) * 4;
      path([[symbolX, y - slope / 2], [symbolX + width, y + slope / 2]], 'ink', 'graphite', symbol === '.' ? 9 : 7, 190);
      entries.push({ kind: 'symbol', row, col, x: symbolX, box: [symbolX - 6, y - 10, width + 12, 20] });
      symbolX += width + 20;
      col++;
      return true;
    }
    function nextRow() {
      if (col === 0 || row >= MAX_ROWS - 1) return false;
      row++; col = 0; symbolX = 70;
      return true;
    }
    function addAnswer(ch) {
      if (answer.length >= wordLength) return false;
      writeLetter(ch, 73 + answer.length * 65, 402, 10);
      entries.push({ kind: 'answer', box: [66 + answer.length * 65, 395, 56, 68] });
      answer += ch;
      if (answer.length === wordLength) move(REST);
      return true;
    }
    // 簡易模式：後端從光訊號認出一個字母後，寫在該列右側並亮起對照表
    function finishLetter(ch) {
      const y = 100 + row * 46;
      call(() => { halo = ch; drawChart(); });
      writeLetter(ch, 422, y - 19, 5);
      entries.push({ kind: 'note', box: [412, y - 26, 44, 50] });
      move(REST);
      row = Math.min(row + 1, MAX_ROWS - 1); col = 0; symbolX = 70;
    }

    // Backspace：鉛筆翻轉，用筆尾橡皮擦掉最後寫的東西，再翻回
    function erase() {
      if (jobs.length || judge) return false;
      let i = entries.length - 1;
      while (i >= 0 && entries[i].kind === 'note') i--;
      if (i < 0) return false;
      const entry = entries.splice(i, 1)[0];
      const [x, y, w, h] = entry.box, zigzag = [];
      const passes = Math.max(3, Math.ceil(h / 9));
      for (let k = 0; k <= passes; k++) zigzag.push([k % 2 ? x + w : x, y + h * k / passes]);
      move(zigzag[0]);
      jobs.push({ type: 'flip', from: 0, to: Math.PI, dur: .3, t: 0 });
      path(zigzag, 'erase', null, 26, 420);
      jobs.push({ type: 'flip', from: Math.PI, to: 0, dur: .3, t: 0 });
      move(REST);
      if (entry.kind === 'answer') answer = answer.slice(0, -1);
      else { row = entry.row; col = entry.col; symbolX = entry.x; }
      return true;
    }

    function reset(length = wordLength) {
      wordLength = length;
      jobs = []; entries = []; answer = ''; row = 0; col = 0; symbolX = 70; halo = null; judge = null; flip = 0;
      pen = REST.slice(); end = REST.slice();
      stamp.visible = false;
      ictx.clearRect(0, 0, 512, 512);
      print();
      drawChart();
    }

    // ok：紅筆圈＋印章；否則打叉＋晃動＋揉紙
    function grade(ok, done) {
      if (ok) {
        const circle = [];
        const cx = 60 + wordLength * 32.5, rx = wordLength * 32.5 + 32;
        for (let i = 0; i <= 40; i++) {
          const a = -2.6 + i / 40 * 6.6;
          circle.push([cx + Math.cos(a) * rx, 431 + Math.sin(a) * 52]);
        }
        path(circle, 'ink', 'red', 4.5, 900);
      } else {
        const right = 60 + wordLength * 65;
        path([[72, 395], [right, 466]], 'ink', 'red', 7, 700);
        path([[right, 395], [72, 466]], 'ink', 'red', 7, 700);
      }
      move(REST);
      call(() => { judge = { ok, t: 0, done }; });
    }

    function crumple() {
      const snapshot = canvas(1024, 1024);
      snapshot.getContext('2d').drawImage(paper, 0, 0);
      const geo = new T.PlaneGeometry(1.1, 1.1, 22, 22);
      const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({
        map: texture(snapshot), emissive: 0x8d8168, emissiveMap: texture(snapshot), roughness: 1, flatShading: true, side: T.DoubleSide, transparent: true
      }));
      mesh.renderOrder = 17;
      mesh.position.set(.34, 0, .03);
      kit.add(mesh);
      const from = geo.attributes.position.array.slice(), to = [];
      for (let i = 0; i < geo.attributes.position.count; i++) {
        const u = from[i * 3] * 4.5, v = from[i * 3 + 1] * 3, r = .115 + .022 * Math.sin(u * 3.1 + v * 2.3) + .012 * Math.sin(v * 7.7 - u * 5.3) + Math.random() * .008;
        to.push(Math.sin(u) * Math.cos(v) * r, Math.sin(v) * r, Math.cos(u) * Math.cos(v) * r);
      }
      balls.push({ mesh, t: 0, from, to });
      reset();
    }

    const world = (x, y, z) => V(.34 + (x / 512 - .5) * 1.1, (.5 - y / 512) * 1.1, z);

    let open = 0;
    // 回傳目前開啟程度 0~1
    function update(dt, now, show) {
      open += ((show ? 1 : 0) - open) * Math.min(1, dt * 6);
      const e = ease(open);

      let left = dt, drawing = null;
      while (jobs.length && (left > 0 || jobs[0].type === 'call')) {
        const j = jobs[0];
        if (j.type === 'call') { jobs.shift(); j.fn(); continue; }
        const step = Math.min(left, j.dur - j.t);
        j.t += step;
        left -= step;
        const f = j.dur ? j.t / j.dur : 1;
        if (j.type === 'flip') {
          flip = j.from + (j.to - j.from) * ease(f);
        } else {
          const k = j.type === 'move' ? ease(f) : f;
          const x = j.a[0] + (j.b[0] - j.a[0]) * k, y = j.a[1] + (j.b[1] - j.a[1]) * k;
          if (j.type !== 'move') {
            ictx.save();
            ictx.lineCap = 'round';
            ictx.lineWidth = j.type === 'erase' ? j.width : j.width * (.92 + .16 * Math.sin((x + y) * .19));
            if (j.type === 'erase') ictx.globalCompositeOperation = 'destination-out';
            else ictx.strokeStyle = PENS[j.color];
            ictx.beginPath(); ictx.moveTo(pen[0], pen[1]); ictx.lineTo(x, y); ictx.stroke();
            ictx.restore();
            dirty = true;
            drawing = j.type;
          }
          pen = [x, y];
        }
        if (j.t >= j.dur - 1e-6) jobs.shift();
      }
      if (dirty) { compose(); dirty = false; }

      const head = jobs[0];
      // 沒在寫的時候，鉛筆沿著紙的右緣平放
      const lying = flip ? 0 : ease(1 - Math.hypot(pen[0] - REST[0], pen[1] - REST[1]) / 110);
      let lift = drawing ? 0 : .04 * (1 - lying);
      if (head && head.type === 'move') lift = .03 + .05 * Math.sin(Math.PI * head.t / head.dur);
      if (head && head.type === 'flip') lift = .05 + .14 * Math.sin(Math.PI * head.t / head.dur);
      pencil.position.copy(world(pen[0], pen[1], lift));
      body.rotation.z = flip;
      cast.position.copy(pencil.position).setZ(.004);
      pencil.rotation.x = .35 - .33 * lying;
      pencil.rotation.z = -.6 + .6 * lying;
      cast.rotation.z = -.78 + .7 * lying;
      cast.position.x += .02 + lift * .6; cast.position.y -= lift * .5;
      cast.material.opacity = Math.max(.15, .85 - lift * 6) * (flip ? .4 : 1);

      let shake = 0, tint = null;
      if (judge) {
        judge.t += dt;
        const t = judge.t;
        if (judge.ok) {
          const k = ease(t / .22), bounce = t > .22 ? Math.sin((t - .22) * 18) * .12 * Math.max(0, 1 - (t - .22) * 3) : 0;
          const scale = 2.6 - 1.6 * k + bounce;
          stamp.visible = true;
          stamp.scale.set(scale, scale, 1);
          stamp.material.opacity = k;
          stamp.position.set(.62, -.1, .05);
          stamp.rotation.z = .25;
          shake = t > .22 && t < .45 ? Math.sin(t * 90) * .02 : 0;
          if (t < 1.2) tint = ['#3ddc84', .55 * Math.sin(Math.PI * t / 1.2)];
          if (t > 1.9) { const done = judge.done; judge = null; done(); }
        } else {
          shake = t < .6 ? Math.sin(t * 40) * .05 * (1 - t / .6) : 0;
          if (t < 1) tint = ['#e2402f', .6 * Math.sin(Math.PI * t)];
          if (t > 1) { const done = judge.done; judge = null; crumple(); done(); }
        }
      }

      kit.visible = e > .02 || balls.length > 0;
      // 窄視窗時縮小，避免左右被切掉；底部要留空間給提示列
      const fit = Math.min(1, camera.aspect / 1.45);
      kit.scale.setScalar(fit);
      kit.position.set(shake, -.45 - (1 - e) * 1.5, -2);
      kit.rotation.set(-.12 - (1 - e) * .6, 0, shake * .6);

      balls = balls.filter(b => {
        b.t += dt;
        const c = ease(b.t / .8), a = b.mesh.geometry.attributes.position;
        for (let i = 0; i < a.array.length; i++) {
          const wrinkle = c < 1 ? Math.sin(i * 12.9) * .05 * Math.sin(Math.PI * c) : 0;
          a.array[i] = b.from[i] + (b.to[i] - b.from[i]) * c + wrinkle;
        }
        a.needsUpdate = true;
        b.mesh.geometry.computeVertexNormals();
        const f = Math.max(0, b.t - 1);
        b.mesh.position.set(.34 + f * 1.9, f * 1.9 - f * f * 3, .03 + .25 * c - f * .6);
        b.mesh.rotation.set(f * 6, f * 4, f * 2);
        if (b.t > 2.3) { kit.remove(b.mesh); return false; }
        return true;
      });
      return { open: e, tint };
    }

    const redraw = () => { print(); drawChart(); engrave(); };
    redraw();
    document.fonts.load('600 20px "Mountain Serif"', '燈號解讀摩斯電碼正確').then(redraw);
    return {
      update, reset, addSymbol, nextRow, addAnswer, finishLetter, erase, grade,
      get busy() { return jobs.length > 0 || judge !== null; },
      get answer() { return answer; }
    };
  };
})(window.N);
