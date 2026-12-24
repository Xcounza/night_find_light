// 筆記本、摩斯表、鉛筆：所有筆畫都排進佇列，逐格連續移動
(function (N) {
  const { T, V, canvas, texture, cyl } = N;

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
    X: '00,46|40,06', Y: '00,23,40|23,26', Z: '00,40,06,46', '?': '01,10,30,41,42,23,24|26,26'
  };
  const REST = [610, 430], GRAPHITE = '#343a48', RED = '#c0271a', MAX_ROWS = 6, MAX_SYMBOLS = 5;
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

    const cover = canvas(4, 4);
    cover.getContext('2d').fillStyle = '#6e2a22';
    cover.getContext('2d').fillRect(0, 0, 4, 4);
    sheet(1.2, 1.2, texture(cover), 10, kit).position.x = .34;

    // 紙面 = 底圖 + 鉛筆層（可擦）
    const paper = canvas(512, 512), pctx = paper.getContext('2d'), paperTex = texture(paper);
    const ink = canvas(512, 512), ictx = ink.getContext('2d');
    sheet(1.1, 1.1, paperTex, 11, kit).position.x = .34;
    let dirty = true;

    function compose() {
      pctx.fillStyle = '#f6f1e2';
      pctx.fillRect(0, 0, 512, 512);
      pctx.strokeStyle = '#a9bcd8';
      pctx.lineWidth = 2;
      for (let i = 0; i < MAX_ROWS; i++) {
        pctx.beginPath(); pctx.moveTo(20, 116 + i * 46); pctx.lineTo(492, 116 + i * 46); pctx.stroke();
      }
      pctx.fillStyle = '#333';
      pctx.font = '28px "DFKai-SB", serif';
      pctx.fillText('收到的燈號', 40, 56);
      pctx.fillText('解讀', 40, 390);
      for (let i = 0; i < wordLength; i++) {
        pctx.beginPath(); pctx.moveTo(68 + i * 65, 466); pctx.lineTo(118 + i * 65, 466); pctx.stroke();
      }
      pctx.drawImage(ink, 0, 0);
      paperTex.needsUpdate = true;
    }

    const chart = canvas(560, 620), cctx = chart.getContext('2d'), chartTex = texture(chart);
    sheet(.8, .886, chartTex, 12, kit).position.set(-.66, -.02, 0);
    let halo = null;

    function drawChart(now) {
      cctx.fillStyle = '#e8d8ae';
      cctx.fillRect(0, 0, 560, 620);
      cctx.fillStyle = '#4a3514';
      cctx.textAlign = 'center';
      cctx.font = '36px "DFKai-SB", serif';
      cctx.fillText('摩斯密碼表', 280, 50);
      cctx.textAlign = 'left';
      Object.keys(N.MORSE).forEach((letter, i) => {
        const x = i < 13 ? 40 : 310, y = 100 + (i % 13) * 41;
        if (letter === halo) {
          const g = cctx.createRadialGradient(x + 100, y - 10, 4, x + 100, y - 10, 112);
          const a = .42 + Math.sin(now / 420) * .08;
          g.addColorStop(0, `rgba(255,186,40,${a})`);
          g.addColorStop(1, 'rgba(255,186,40,0)');
          cctx.save();
          cctx.translate(x + 100, y - 10);
          cctx.scale(1, .24);
          cctx.translate(-x - 100, -y + 10);
          cctx.fillStyle = g;
          cctx.beginPath(); cctx.arc(x + 100, y - 10, 112, 0, 7); cctx.fill();
          cctx.restore();
        }
        cctx.fillStyle = '#4a3514';
        cctx.font = '600 28px Consolas, monospace';
        cctx.fillText(letter + '  ' + N.MORSE[letter].replace(/\./g, '•').replace(/-/g, '—'), x, y);
      });
      chartTex.needsUpdate = true;
    }

    // 印章
    const seal = canvas(256, 256), s = seal.getContext('2d');
    s.strokeStyle = s.fillStyle = RED;
    s.lineWidth = 12; s.beginPath(); s.arc(128, 128, 108, 0, 7); s.stroke();
    s.lineWidth = 4; s.beginPath(); s.arc(128, 128, 90, 0, 7); s.stroke();
    s.font = '700 66px "DFKai-SB", serif'; s.textAlign = 'center'; s.fillText('正確', 128, 152);
    const stamp = sheet(.42, .42, texture(seal), 18, kit);
    stamp.visible = false;

    // 鉛筆：原點是筆尖接觸點；翻轉時以筆身中點旋轉
    const LENGTH = .66;
    const pencil = new T.Group(), body = new T.Group();
    body.position.y = LENGTH / 2;
    pencil.add(body);
    kit.add(pencil);
    [[.004, .006, .03, .015, 0x3a3f47], [.026, .006, .08, .07, 0xd9b074], [.026, .026, .42, .32, 0xe2a31b],
      [.028, .028, .06, .56, 0xbfc5cc], [.025, .025, .07, .625, 0xe58f8f]].forEach(([bottomR, , h, y, color], i) => {
      const lower = [.004, .006, .026, .028, .025][i], upper = [.006, .026, .026, .028, .025][i];
      const m = cyl(body, upper, lower, h, new T.MeshBasicMaterial({ color, transparent: true }), 0, y - LENGTH / 2, 0);
      m.renderOrder = 20;
    });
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
        jobs.push({ type, color, width, a: end.slice(), b: points[i], dur: Math.max(.022, d / speed), t: 0 });
        end = points[i].slice();
      }
    }
    function writeLetter(ch, x, y, scale) {
      FONT[ch].split('|').forEach(stroke =>
        path(stroke.split(',').map(p => [x + p[0] * scale, y + p[1] * scale]), 'ink', GRAPHITE, scale > 7 ? 7 : 5, scale * 36));
    }
    const call = fn => jobs.push({ type: 'call', fn, dur: 0, t: 0 });

    function addSymbol(symbol) {
      if (row >= MAX_ROWS || col >= MAX_SYMBOLS) return false;
      const y = 100 + row * 46, width = symbol === '.' ? 5 : 34;
      path([[symbolX, y], [symbolX + width, y]], 'ink', GRAPHITE, 11, 190);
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
      call(() => { halo = ch; });
      writeLetter(ch, 420, y - 20, 6);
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
      dirty = true;
      drawChart(0);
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
        path(circle, 'ink', RED, 7, 900);
      } else {
        const right = 60 + wordLength * 65;
        path([[72, 395], [right, 466]], 'ink', RED, 13, 700);
        path([[right, 395], [72, 466]], 'ink', RED, 13, 700);
      }
      move(REST);
      call(() => { judge = { ok, t: 0, done }; });
    }

    function crumple() {
      const snapshot = canvas(512, 512);
      snapshot.getContext('2d').drawImage(paper, 0, 0);
      const geo = new T.PlaneGeometry(1.1, 1.1, 18, 18);
      const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({
        map: texture(snapshot), emissive: 0x444444, roughness: 1, flatShading: true, side: T.DoubleSide, transparent: true, depthTest: false
      }));
      mesh.renderOrder = 17;
      mesh.position.set(.34, 0, .03);
      kit.add(mesh);
      const from = geo.attributes.position.array.slice(), to = [];
      for (let i = 0; i < geo.attributes.position.count; i++) {
        const u = from[i * 3] * 4.5, v = from[i * 3 + 1] * 3, r = .11 + Math.random() * .035;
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
            ictx.lineWidth = j.width;
            if (j.type === 'erase') ictx.globalCompositeOperation = 'destination-out';
            else ictx.strokeStyle = j.color;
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
      let lift = drawing ? 0 : .04;
      if (head && head.type === 'move') lift = .03 + .05 * Math.sin(Math.PI * head.t / head.dur);
      if (head && head.type === 'flip') lift = .05 + .14 * Math.sin(Math.PI * head.t / head.dur);
      pencil.position.copy(world(pen[0], pen[1], lift));
      body.rotation.z = flip;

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
      const fit = Math.min(1, camera.aspect / 1.3) * .9;
      kit.scale.setScalar(fit);
      kit.position.set(shake, -.47 - (1 - e) * 1.4, -2);
      kit.rotation.set(-.12 - (1 - e) * .6, 0, shake * .6);
      if (halo && kit.visible) drawChart(now);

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

    compose();
    drawChart(0);
    return {
      update, reset, addSymbol, nextRow, addAnswer, finishLetter, erase, grade,
      redrawChart: () => drawChart(performance.now()),
      get busy() { return jobs.length > 0 || judge !== null; },
      get answer() { return answer; }
    };
  };
})(window.N);
