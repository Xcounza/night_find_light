// 筆電端的實物介面：溫濕度小錶、欄杆方位牌、日誌、派遣棋子與首頁路標
// 文字貼在物件表面；可操作的地方另外放一個透明的 HTML 按鈕，鍵盤與螢幕閱讀器才用得到
(function (N) {
  const { T, V, add, box, cyl, rod, canvas, texture, sprite } = N;
  const SERIF = '"Mountain Serif", "Noto Serif TC", serif';
  const el = N.ui.el;

  // 讓 HTML 剛好蓋在 3D 平面上：平面中心 center、右方 right、上方 up（皆為半長向量）
  const p = V(0, 0, 0);
  function pin(node, camera, center, right, up) {
    const at = (a, b) => { p.copy(center).addScaledVector(right, a).addScaledVector(up, b).project(camera); return [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight]; };
    const [x0, y0] = at(-1, 1), [x1, y1] = at(1, -1);
    node.style.left = x0 + 'px'; node.style.top = y0 + 'px';
    node.style.width = x1 - x0 + 'px'; node.style.height = y1 - y0 + 'px';
    node.style.setProperty('--u', (y1 - y0) / 100 + 'px');
  }

  N.createProps = function (scene, camera, cabin) {
    const { smooth, shiny, place, FLOOR, DESK_Y, DESK_Z, BACK } = cabin;
    const brass = smooth(0xb5893f, .3, .85, 1.3), dark = smooth(0x1b1d20, .6, .5), post = cabin.beam;
    const layer = document.getElementById('spots'), spots = [];

    // ---------- 透明按鈕 ----------
    // object：跟著哪個物件；size：物件在世界中的寬高
    function spot(label, object, size, action, className = '') {
      const b = el('button', 'hot ' + className, label), s = { b, object, size, on: false, hover: 0, visible: false };
      b.onclick = () => { b.blur(); N.audio.unlock(); action(); };
      b.hidden = true;
      layer.append(b);
      spots.push(s);
      return s;
    }
    function updateSpots(dt) {
      spots.forEach(s => {
        let show = s.on;
        if (show) {
          s.object.getWorldPosition(p);
          const depth = p.distanceTo(camera.position);
          p.project(camera);
          show = p.z < 1 && Math.abs(p.x) < .97 && Math.abs(p.y) < .97;
          const k = innerHeight / (2 * Math.tan(camera.fov * Math.PI / 360) * depth);
          const w = Math.max(44, s.size[0] * k), h = Math.max(36, s.size[1] * k);
          s.b.style.transform = `translate(${((p.x + 1) / 2 * innerWidth - w / 2).toFixed(1)}px, ${((1 - p.y) / 2 * innerHeight - h / 2).toFixed(1)}px)`;
          s.b.style.width = w + 'px'; s.b.style.height = h + 'px';
        }
        if (s.b.hidden === show) s.b.hidden = !show;
        s.visible = show;
        s.hover += ((show && !s.b.disabled && s.b.matches(':hover, :focus-visible') ? 1 : 0) - s.hover) * Math.min(1, dt * 9);
      });
    }

    // ---------- 方位：釘在欄杆上的小銅牌，跟著欄杆留在原地 ----------
    const bearing = new T.Group(), RAIL = { x: 6.6, z: -3.7, y: 22.05 };
    scene.add(bearing);
    for (let d = -90; d <= 90; d += 10) {
      const a = d * Math.PI / 180, front = Math.abs(Math.tan(a)) * -RAIL.z <= RAIL.x && Math.abs(d) < 90;
      const spotAt = front ? V(Math.tan(a) * -RAIL.z, RAIL.y, RAIL.z) : V(Math.sign(d) * RAIL.x, RAIL.y, -RAIL.x / Math.tan(Math.abs(a)));
      const stud = new T.Group(), far = Math.hypot(spotAt.x, spotAt.z) / 3.7;
      stud.position.copy(spotAt);
      if (!front) stud.rotation.y = -Math.sign(d) * Math.PI / 2;
      bearing.add(stud);
      if (d % 30) { box(stud, .025 * far, .1, .02, brass, 0, .02, .07); continue; }
      const c = canvas(192, 96), g = c.getContext('2d'), map = texture(c), draw = () => {
        g.fillStyle = '#6f5429'; g.fillRect(0, 0, 192, 96);
        g.strokeStyle = 'rgba(30,18,6,.7)'; g.lineWidth = 4; g.strokeRect(7, 7, 178, 82);
        g.fillStyle = '#f0d79c'; g.font = '600 66px ' + SERIF; g.textAlign = 'center'; g.fillText(d ? Math.abs(d) : '前', 96, 72);
        map.needsUpdate = true;
      };
      draw();
      document.fonts.ready.then(draw);
      const plate = add(stud, new T.PlaneGeometry(.3 * far, .15 * far), new T.MeshStandardMaterial({ map, roughness: .55, metalness: .3, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: .42 }), 0, .1 * far, .08);
      plate.rotation.x = -.35;
    }

    // ---------- 值勤日誌：攤開在桌上，從正上方看 ----------
    const BOOK = { w: 1.96, h: 1.2 }, book = new T.Group();
    book.position.set(-.05, DESK_Y, DESK_Z - .03);
    book.rotation.y = Math.PI;
    scene.add(book);
    const leaf = canvas(1024, 1254), lg = leaf.getContext('2d');
    lg.fillStyle = '#e9ddc0'; lg.fillRect(0, 0, 1024, 1254);
    for (let i = 0; i < 1500; i++) { lg.fillStyle = `rgba(${i % 3 ? '120,88,44' : '255,250,232'},.035)`; lg.fillRect((i * 131) % 1024, (i * 389) % 1254, 30 + i % 50, 1); }
    const aged = lg.createLinearGradient(0, 0, 1024, 0);
    aged.addColorStop(0, 'rgba(74,48,20,.5)'); aged.addColorStop(.09, 'rgba(74,48,20,.1)'); aged.addColorStop(.9, 'rgba(120,84,38,0)'); aged.addColorStop(1, 'rgba(110,72,30,.3)');
    lg.fillStyle = aged; lg.fillRect(0, 0, 1024, 1254);
    const leafMap = texture(leaf);
    shiny(book, new T.BoxGeometry(BOOK.w + .07, .025, BOOK.h + .07), new T.MeshStandardMaterial({ color: 0x47201a, roughness: .7 }), 0, .013, 0);
    [-1, 1].forEach(s => {
      const geo = new T.PlaneGeometry(BOOK.w / 2, BOOK.h, 28, 1), a = geo.attributes.position;
      for (let i = 0; i < a.count; i++) { const k = (a.getX(i) / (BOOK.w / 2) + .5) * (s > 0 ? 1 : -1) + (s > 0 ? 0 : 1); a.setZ(i, .05 * Math.sin(Math.min(1, k * 2.4) * Math.PI / 2) * (1 - .35 * k)); }
      if (s < 0) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
      geo.computeVertexNormals();
      const m = shiny(book, geo, new T.MeshStandardMaterial({ map: leafMap, color: 0xc6baa4, roughness: 1 }), s * BOOK.w / 4, .046, 0);
      m.receiveShadow = m.castShadow = false;
      m.rotation.x = -Math.PI / 2;
      shiny(book, new T.BoxGeometry(BOOK.w / 2 - .02, .035, BOOK.h - .01), new T.MeshStandardMaterial({ color: 0xcbbd98, roughness: 1 }), s * BOOK.w / 4, .026, 0);
    });
    const ribbon = add(book, new T.PlaneGeometry(.03, .3), new T.MeshStandardMaterial({ color: 0x8e2419, roughness: .8, side: T.DoubleSide }), .1, .02, BOOK.h / 2 + .14);
    ribbon.rotation.x = -Math.PI / 2;
    book.visible = false;
    function lookAtBook(now) {
      const d = Math.max(BOOK.h / 2 / .82, BOOK.w / 2 / .9 / camera.aspect) / Math.tan(camera.fov * Math.PI / 360);
      camera.position.set(book.position.x, DESK_Y + .07 + d, book.position.z);
      camera.up.set(0, 0, 1);
      camera.lookAt(book.position.x, DESK_Y, book.position.z);
      camera.up.set(0, 1, 0);
    }
    const bookCenter = V(0, 0, 0), bookRight = V(-BOOK.w / 2, 0, 0), bookUp = V(0, 0, BOOK.h / 2);

    // ---------- 派遣棋子 ----------
    const table = cabin.table, HOME = { heli: V(-.4, 0, .24), team: V(-.08, 0, .28) }, TOWER = V(.22, 0, .3);
    const pine = new T.MeshStandardMaterial({ color: 0xc08d52, roughness: .55 }), walnut = new T.MeshStandardMaterial({ color: 0x6b4125, roughness: .55 });
    const tokens = { heli: new T.Group(), team: new T.Group() };
    const turned = points => new T.LatheGeometry(points.map(([x, y]) => new T.Vector2(x, y)), 36);
    {
      const h = tokens.heli, body = shiny(h, new T.SphereGeometry(.052, 28, 20), pine, 0, .1, .015);
      body.scale.set(.8, .82, 1.25);
      const tail = shiny(h, new T.CylinderGeometry(.007, .018, .13, 14), pine, 0, .112, -.1);
      tail.rotation.x = -Math.PI / 2;
      shiny(h, new T.BoxGeometry(.008, .05, .03), walnut, 0, .13, -.16);
      shiny(h, new T.CylinderGeometry(.006, .006, .03, 10), walnut, 0, .152, .01);
      h.rotor = new T.Group();
      h.rotor.position.set(0, .168, .01);
      h.add(h.rotor);
      [0, Math.PI / 2].forEach(a => { shiny(h.rotor, new T.BoxGeometry(.27, .005, .018), walnut, 0, 0, 0).rotation.y = a; });
      [-1, 1].forEach(s => {
        shiny(h, new T.CylinderGeometry(.006, .006, .14, 10), walnut, s * .036, .044, .01).rotation.x = Math.PI / 2;
        [-.03, .045].forEach(z => rod(h, V(s * .036, .044, z), V(s * .022, .08, z), .004, walnut));
      });
      shiny(h, turned([[0, 0], [.06, 0], [.062, .012], [.05, .022], [.014, .028], [.011, .062], [0, .062]]), walnut, 0, 0, 0);
      h.rotation.y = .9;
      const t = tokens.team;
      shiny(t, turned([[0, 0], [.06, 0], [.062, .014], [.046, .026], [.03, .06], [.021, .105], [.031, .112], [.02, .12], [0, .122]]), pine, 0, 0, 0);
      shiny(t, new T.SphereGeometry(.031, 24, 18), pine, 0, .146, 0);
      shiny(t, turned([[0, .186], [.014, .184], [.029, .168], [.034, .154], [.044, .151]]), walnut, 0, 0, 0);
      shiny(t, new T.BoxGeometry(.044, .055, .024), walnut, 0, .085, -.036);
      rod(t, V(.055, 0, .02), V(.05, .17, .012), .0045, walnut);
    }
    Object.entries(tokens).forEach(([key, t]) => { t.scale.setScalar(1.12); t.position.copy(HOME[key]); table.add(t); });
    const tag = (text, w, h, size, color, paper = '#e8dbb8', font = SERIF) => {
      const c = canvas(w * 1000, h * 1000), g = c.getContext('2d'), map = texture(c);
      const draw = () => {
        g.fillStyle = paper; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = color; g.font = `600 ${size}px ${font}`; g.textAlign = 'center'; g.fillText(text, c.width / 2, c.height / 2 + size * .36);
        map.needsUpdate = true;
      };
      draw();
      document.fonts.ready.then(draw);
      return shiny(table, new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map, roughness: 1, side: T.DoubleSide }), 0, 0, 0);
    };
    [['1  直升機', HOME.heli], ['2  地面隊', HOME.team]].forEach(([text, at]) => {
      const m = tag(text, .27, .075, 46, '#3a2412');
      m.position.set(at.x, .012, at.z + .125);
      m.rotation.x = -Math.PI / 2;
    });
    const grounded = tag('停飛', .17, .1, 64, '#f4e6cd', '#98291b');
    grounded.position.set(HOME.heli.x + .015, .06, HOME.heli.z + .085);
    grounded.rotation.x = -.5;
    const mark = shiny(table, new T.TorusGeometry(.055, .0045, 8, 40), new T.MeshStandardMaterial({ color: 0xa32416, roughness: .9 }), 0, .012, 0);
    mark.rotation.x = -Math.PI / 2;
    const towerPin = shiny(table, new T.ConeGeometry(.022, .06, 4), dark, TOWER.x, .04, TOWER.z);
    towerPin.castShadow = true;
    const goal = V(0, 0, 0);
    let shake = 0, sent = 0;
    // unit：已派出的單位；fog：直升機是否停飛
    function updateTokens(bearingDeg, unit, fog, dt, now) {
      const a = (bearingDeg || 0) * Math.PI / 180;
      goal.set(TOWER.x + Math.sin(a) * .34, 0, TOWER.z - Math.cos(a) * .55);
      mark.position.set(goal.x, .012, goal.z);
      grounded.visible = !!fog;
      sent = unit ? Math.min(1, sent + dt / 1.5) : 0;
      shake = Math.max(0, shake - dt * 1.4);
      const k = sent * sent * (3 - 2 * sent);
      Object.entries(tokens).forEach(([key, t]) => {
        const moving = key === unit, hover = moving ? 0 : dispatch[key].hover;
        t.position.copy(HOME[key]);
        if (moving) t.position.lerp(goal, k);
        t.position.y = .022 * hover + (moving ? Math.sin(k * Math.PI) * (key === 'heli' ? .16 : .03) : 0);
        if (key === 'heli') {
          t.position.x += Math.sin(now / 28) * .012 * shake;
          t.rotor.rotation.y += dt * (moving ? 16 : 5 * hover);
        }
      });
    }
    const dispatch = {};

    // ---------- 首頁路標 ----------
    const sign = new T.Group(), boards = [];
    scene.add(sign);
    sign.visible = false;
    const pole = add(sign, new T.CylinderGeometry(.085, .11, 4.6, 14), post, 0, -.3, -.06);
    pole.rotation.y = .4;
    function board(y, w, h, size, tilt, draw) {
      const s = new T.Shape(), tip = h * .42;
      s.moveTo(0, -h / 2); s.lineTo(w - tip, -h / 2); s.lineTo(w, 0); s.lineTo(w - tip, h / 2); s.lineTo(0, h / 2); s.lineTo(.03, .04); s.closePath();
      const geo = new T.ExtrudeGeometry(s, { depth: .06, bevelEnabled: true, bevelSize: .008, bevelThickness: .008, bevelSegments: 1 });
      const at = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / w, at.getY(i) / h + .5);
      const c = canvas(1024, Math.round(1024 * h / w)), g = c.getContext('2d'), map = texture(c);
      const material = new T.MeshStandardMaterial({ map, roughness: .95, emissive: 0xffc27a, emissiveMap: map, emissiveIntensity: 0 });
      const mesh = add(sign, geo, material, -.34, y, .06);
      mesh.rotation.z = tilt;
      const middle = new T.Object3D();
      middle.position.set(w / 2, 0, .08);
      mesh.add(middle);
      const b = {
        middle, size: [w, h], material, mesh,
        write(text, side = '') {
          const W = c.width, H = c.height;
          g.fillStyle = '#7d6143'; g.fillRect(0, 0, W, H);
          for (let i = 0; i < 90; i++) {
            const gy = (i * 61.8 + y * 90) % H;
            g.strokeStyle = `rgba(${i % 4 ? '40,24,12' : '196,160,112'},${.1 + (i % 5) * .035})`; g.lineWidth = 1 + i % 3;
            g.beginPath(); g.moveTo(0, gy);
            for (let x = 0; x <= W; x += 64) g.lineTo(x, gy + Math.sin(x / 170 + i) * 5);
            g.stroke();
          }
          const letters = (t, x, px, align) => {
            g.font = `600 ${px}px ${SERIF}`; g.textAlign = align;
            g.fillStyle = 'rgba(232,200,148,.55)'; g.fillText(t, x + 2, H / 2 + px * .36 + 3);
            g.fillStyle = '#1f1107'; g.fillText(t, x, H / 2 + px * .36);
          };
          letters(text, 74, size, 'left');
          if (side) letters(side, W - H * .62, size * .66, 'right');
          map.needsUpdate = true;
        }
      };
      [-1, 1].forEach(k => { cyl(mesh, .012, .012, .02, dark, .34, k * h * .39, .072).rotation.x = Math.PI / 2; });
      boards.push(b);
      return b;
    }
    // 掛在路標橫桿上的提燈，照亮刻字
    rod(sign, V(.06, 1.72, 0), V(-.82, 1.8, .2), .028, post);
    rod(sign, V(-.76, 1.78, .19), V(-.76, 1.64, .19), .008, dark);
    const lantern = new T.PointLight(0xffb667, 1.7, 9, 1.4);
    lantern.position.set(-.5, 1.36, .75);
    sign.add(lantern);
    sprite(sign, 0xffa94d, .75).position.set(-.76, 1.36, .22);
    place(sign, 'Lantern_01', { x: -.76, y: 1.1, z: .19, height: .55, shadow: false }, m => m.traverse(o => {
      if (o.isMesh && o.material.name.endsWith('_glass')) o.material = new T.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xff9a3c, emissiveIntensity: .6, transparent: true, opacity: .45, depthWrite: false });
    }));

    return {
      spot, updateSpots, pin, bearing, tokens, dispatch, table, updateTokens, sign, boards, board, book,
      refuse() { shake = 1; },
      lookAtBook,
      pinBook(node) { bookCenter.copy(book.position); bookCenter.y += .06; pin(node, camera, bookCenter, bookRight, bookUp); }
    };
  };
})(window.N);
