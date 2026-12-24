// 高塔外觀：塔架、樓梯、走道、欄杆、窗板與屋頂。筆電與手機用同一座
(function (N) {
  const { T, V, flat, add, box, rod, canvas, texture, sprite } = N;
  // 塔頂平台範圍與屋身，屋內見 cabin.js（座標相同）
  const DECK = { x: 6.6, front: -3.7, back: 15.1, y: 20.55 }, HOUSE = { x: 4.6, front: 4, back: 13.1, sill: 22.5, eave: 25.4 };

  N.createTower = function (scene, height, { solid = false } = {}) {
    const tower = new T.Group();
    scene.add(tower);
    const beam = flat(0x57402b, .92), plankCanvas = canvas(256, 256), g = plankCanvas.getContext('2d');
    for (let i = 0; i < 8; i++) {
      g.fillStyle = `hsl(28,${22 + i % 3 * 4}%,${24 + (i * 7) % 5 * 1.6}%)`;
      g.fillRect(0, i * 32, 256, 31);
      g.fillStyle = 'rgba(0,0,0,.16)';
      for (let k = 0; k < 14; k++) g.fillRect((k * 73 + i * 41) % 256, i * 32 + (k * 11) % 30, 40 + k * 5, 1);
      g.fillStyle = '#0e0a07';
      g.fillRect(0, i * 32 + 31, 256, 1);
    }
    const plank = texture(plankCanvas);
    plank.wrapS = plank.wrapT = T.RepeatWrapping;
    plank.repeat.set(1, 3);
    const planks = new T.MeshStandardMaterial({ map: plank, roughness: .95 });
    const { x: X, front: F, back: B, y: Y } = DECK, midZ = (F + B) / 2;

    // ---- 平台與欄杆 ----
    box(tower, X * 2, .14, HOUSE.front - F, planks, 0, Y - .05, (F + HOUSE.front) / 2);
    box(tower, X * 2, .14, B - HOUSE.back, planks, 0, Y - .05, (B + HOUSE.back) / 2);
    [-1, 1].forEach(s => box(tower, X - HOUSE.x, .14, HOUSE.back - HOUSE.front, planks, s * (X + HOUSE.x) / 2, Y - .05, (HOUSE.front + HOUSE.back) / 2));
    box(tower, X * 2, .3, .3, beam, 0, Y - .3, F);
    box(tower, X * 2, .3, .3, beam, 0, Y - .3, B);
    [-1, 0, 1].forEach(s => box(tower, .3, .3, B - F, beam, s * X, Y - .3, midZ));
    const TOP = 22.05;
    const corners = [[-X, F], [X, F], [X, B], [-X, B]];
    corners.forEach(([x0, z0], i) => {
      const [x1, z1] = corners[(i + 1) % 4], n = i % 2 ? 6 : 4;
      [TOP, Y + .75].forEach((y, k) => rod(tower, V(x0, y, z0), V(x1, y, z1), k ? .045 : .075, beam));
      for (let j = 0; j < n; j++) {
        const k = j / n, x = x0 + (x1 - x0) * k, z = z0 + (z1 - z0) * k;
        box(tower, .15, TOP - Y + .06, .15, beam, x, (TOP + Y) / 2, z);
      }
    });

    // ---- 塔架：四支往外撐開的柱子，逐層橫樑與交叉斜撐 ----
    const base = height(0, midZ) - 1.5, at = (sx, sz, y) => {
      const k = (Y - .4 - y) / (Y - .4 - base);
      return V(sx * (5 + 3.4 * k), y, midZ + sz * (7 + 3 * k));
    };
    const signs = [[-1, -1], [1, -1], [1, 1], [-1, 1]], levels = 5;
    signs.forEach(([a, b]) => rod(tower, at(a, b, base), at(a, b, Y - .4), .3, beam));
    for (let i = 0; i < levels; i++) {
      const y0 = base + 1.6 + (Y - base - 2) * i / levels, y1 = base + 1.6 + (Y - base - 2) * (i + 1) / levels;
      signs.forEach((a, k) => {
        const b = signs[(k + 1) % 4];
        rod(tower, at(...a, y0), at(...b, y0), .15, beam);
        rod(tower, at(...a, y0), at(...b, y1), .09, beam);
        rod(tower, at(...b, y0), at(...a, y1), .09, beam);
      });
      // 之字形樓梯：每層換一次方向
      const s = i % 2 ? -1 : 1, za = midZ - 3.4 * s, zb = midZ + 3.4 * s;
      [-.75, .75].forEach(x => {
        rod(tower, V(x, y0, za), V(x, y1, zb), .08, beam);
        rod(tower, V(x, y0 + 1.8, za), V(x, y1 + 1.8, zb), .04, beam);
      });
      for (let k = 1; k < 12; k++) box(tower, 1.5, .06, .36, beam, 0, y0 + (y1 - y0) * k / 12, za + (zb - za) * k / 12);
      box(tower, 2.4, .1, 1.5, planks, 0, y1 - .05, zb + .6 * s);
    }

    // ---- 屋頂與往外撐開的窗板 ----
    const E = 1.15, apex = V(0, 28, (HOUSE.front + HOUSE.back) / 2), ey = HOUSE.eave - .05;
    const c = [[-HOUSE.x - E, HOUSE.front - E], [HOUSE.x + E, HOUSE.front - E], [HOUSE.x + E, HOUSE.back + E], [-HOUSE.x - E, HOUSE.back + E]];
    const shingle = canvas(256, 256), sg = shingle.getContext('2d');
    for (let row = 0; row < 16; row++) for (let i = -1; i < 9; i++) {
      sg.fillStyle = `hsl(${24 + (row * i) % 3 * 3},16%,${15 + ((row * 5 + i * 7) % 6 + 6) % 6 * 1.5}%)`;
      sg.fillRect(i * 32 + (row % 2) * 16, row * 16, 31, 15);
    }
    const roofMap = texture(shingle);
    roofMap.wrapS = roofMap.wrapT = T.RepeatWrapping;
    const roof = new T.MeshStandardMaterial({ map: roofMap, roughness: .9, side: T.DoubleSide });
    c.forEach(([x0, z0], i) => {
      const [x1, z1] = c[(i + 1) % 4], geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute([x0, ey, z0, x1, ey, z1, apex.x, apex.y, apex.z], 3));
      geo.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 4, 0, 2, 2.4], 2));
      geo.computeVertexNormals();
      add(tower, geo, roof);
      rod(tower, V(x0, ey, z0), V(x1, ey, z1), .09, beam);
      rod(tower, V(x0, ey, z0), apex, .06, beam);
    });
    // 窗板的鉸鏈在窗頂，撐到接近水平；從屋外才看得到
    const shutter = (length, x, z, side) => {
      const s = new T.Group();
      s.position.set(x, HOUSE.eave - .22, z);
      s.rotation.y = side;
      tower.add(s);
      const leaf = box(s, length, .07, 1.7, planks, 0, .12, -.85);
      leaf.rotation.x = -.14;
      [-1, 1].forEach(k => rod(s, V(k * (length / 2 - .2), -1.6, -.12), V(k * (length / 2 - .2), .2, -1.55), .035, beam));
    };
    const long = HOUSE.back - HOUSE.front - .5, mid = (HOUSE.front + HOUSE.back) / 2;
    shutter(HOUSE.x * 2 - .5, 0, HOUSE.back, Math.PI);
    shutter(long, HOUSE.x, mid, -Math.PI / 2);
    shutter(long, -HOUSE.x, mid, Math.PI / 2);
    // 避雷針
    rod(tower, apex, V(apex.x, apex.y + 1.6, apex.z), .035, flat(0x7d858e, .4, .7));

    // 遠看用的屋身：實心牆與亮著的窗（屋內另有細節時不需要）
    if (solid) {
      const wall = flat(0x9d9078, .95), glow = new T.MeshBasicMaterial({ color: 0xffc777, fog: false });
      box(tower, HOUSE.x * 2, HOUSE.sill - Y, HOUSE.back - HOUSE.front, wall, 0, (HOUSE.sill + Y) / 2, mid);
      box(tower, HOUSE.x * 2, .3, HOUSE.back - HOUSE.front, wall, 0, HOUSE.eave - .15, mid);
      const wh = HOUSE.eave - .3 - HOUSE.sill, wy = HOUSE.sill + wh / 2;
      for (let i = 0; i < 6; i++) {
        const w = HOUSE.x * 2 / 6 - .16, d = (HOUSE.back - HOUSE.front) / 6 - .16;
        box(tower, w, wh, .05, glow, -HOUSE.x + (i + .5) * HOUSE.x / 3, wy, HOUSE.front + .05);
        [-1, 1].forEach(s => box(tower, .05, wh, d, glow, s * (HOUSE.x - .05), wy, HOUSE.front + (i + .5) * (HOUSE.back - HOUSE.front) / 6));
      }
      sprite(tower, 0xffa648, 11).position.set(0, 24, HOUSE.front - .4);
    }
    return tower;
  };
})(window.N);
