// 兩端共用的紙張：舊紙底、鉛筆筆觸與印刷的摩斯電碼卡
(function (N) {
  const SERIF = '"Mountain Serif", "Noto Serif TC", serif';
  const random = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;

  // 舊紙：纖維、泛黃的邊、磨損的邊緣；邊緣以外是透明的
  function stock(g, w, h, { base = '#e4d8bb', seed = 11, wear = 3, folds = [] } = {}) {
    const rnd = random(seed), u = w / 512;
    g.clearRect(0, 0, w, h);
    g.save();
    g.beginPath();
    const edge = (x0, y0, x1, y1, nx, ny) => {
      for (let i = 0; i < 26; i++) {
        const k = i / 26, d = (1 + rnd() * wear * .5 + (rnd() > .93 ? wear : 0)) * u, corner = i === 0 ? wear * 1.2 * u : 0;
        g.lineTo(x0 + (x1 - x0) * k + nx * d + Math.sign(x1 - x0) * corner, y0 + (y1 - y0) * k + ny * d + Math.sign(y1 - y0) * corner);
      }
    };
    edge(0, 0, w, 0, 0, 1); edge(w, 0, w, h, -1, 0); edge(w, h, 0, h, 0, -1); edge(0, h, 0, 0, 1, 0);
    g.closePath();
    g.clip();
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {          // 大片的色差
      const x = rnd() * w, y = rnd() * h, r = (50 + rnd() * 130) * u, s = g.createRadialGradient(x, y, 0, x, y, r);
      s.addColorStop(0, `rgba(${rnd() > .5 ? '150,112,58' : '255,248,226'},${.03 + rnd() * .05})`); s.addColorStop(1, 'rgba(150,112,58,0)');
      g.fillStyle = s; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 2600; i++) {        // 纖維
      g.fillStyle = `rgba(${rnd() > .45 ? '92,66,32' : '255,252,238'},${rnd() * .09})`;
      g.fillRect(rnd() * w, rnd() * h, (1 + rnd() * 7) * u, u * .8);
    }
    folds.forEach(([vertical, at]) => {
      const p = at * (vertical ? w : h), s = vertical ? g.createLinearGradient(p - 9 * u, 0, p + 9 * u, 0) : g.createLinearGradient(0, p - 9 * u, 0, p + 9 * u);
      [[0, 'rgba(70,46,18,0)'], [.47, 'rgba(70,46,18,.17)'], [.5, 'rgba(255,250,232,.5)'], [.56, 'rgba(255,250,232,.12)'], [1, 'rgba(255,250,232,0)']].forEach(c => s.addColorStop(...c));
      g.fillStyle = s;
      if (vertical) g.fillRect(p - 9 * u, 0, 18 * u, h); else g.fillRect(0, p - 9 * u, w, 18 * u);
    });
    const dim = g.createRadialGradient(w * .42, h * .3, w * .25, w * .5, h * .5, Math.max(w, h) * .78);
    dim.addColorStop(0, 'rgba(82,54,20,0)'); dim.addColorStop(1, 'rgba(82,54,20,.38)');
    g.fillStyle = dim; g.fillRect(0, 0, w, h);
    g.restore();
  }

  // 有顆粒的筆觸
  function lead(g, color, seed = 5) {
    const c = document.createElement('canvas'), x = c.getContext('2d'), rnd = random(seed);
    c.width = c.height = 128;
    x.fillStyle = color;
    for (let i = 0; i < 128; i += 2) for (let j = 0; j < 128; j += 2) { x.globalAlpha = .62 + rnd() * .38; x.fillRect(i, j, 2, 2); }
    return g.createPattern(c, 'repeat');
  }

  // 一個字母的點與劃，回傳寬度；size 是點的直徑
  function marks(g, code, x, y, size) {
    let at = x;
    [...code].forEach(s => {
      if (s === '.') { g.beginPath(); g.arc(at + size / 2, y, size / 2, 0, 7); g.fill(); at += size; }
      else { g.fillRect(at, y - size * .4, size * 2.7, size * .8); at += size * 2.7; }
      at += size * .75;
    });
    return at - x - size * .75;
  }

  // 印在紙上的對照表；mark 是用色鉛筆標出的字母
  function table(g, x, y, w, h, { mark = null, ink = '#33291b' } = {}) {
    const step = h / 13, half = w / 2, size = step * .27;
    g.save();
    g.textBaseline = 'middle'; g.textAlign = 'center';
    g.strokeStyle = 'rgba(70,50,24,.28)'; g.lineWidth = Math.max(1, step * .022);
    g.beginPath(); g.moveTo(x + half, y); g.lineTo(x + half, y + h); g.stroke();
    Object.keys(N.ui.MORSE).forEach((letter, i) => {
      const cx = x + (i > 12 ? half + w * .035 : 0), cy = y + (i % 13 + .5) * step, cw = half - w * .035;
      if (letter === mark) {
        g.fillStyle = 'rgba(214,142,34,.42)';
        g.beginPath(); g.moveTo(cx + step * .02, cy - step * .4); g.lineTo(cx + cw, cy - step * .46); g.lineTo(cx + cw - step * .1, cy + step * .4); g.lineTo(cx - step * .05, cy + step * .45); g.fill();
      }
      if (i % 13) { g.beginPath(); g.moveTo(cx, cy - step / 2); g.lineTo(cx + cw, cy - step / 2); g.stroke(); }
      g.fillStyle = ink;
      g.font = `600 ${step * .66}px ${SERIF}`;
      g.fillText(letter, cx + cw * .13, cy + step * .03);
      marks(g, N.ui.MORSE[letter], cx + cw * .32, cy, size);
    });
    g.restore();
  }

  N.paper = { stock, lead, marks, table, random, SERIF };
})(window.N);
