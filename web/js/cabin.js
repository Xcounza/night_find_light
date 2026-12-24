// 瞭望台值勤室：美式防火瞭望台的格局，四面玻璃、方位儀在正中央，家具都低於窗台
// 材質與家具來自 Poly Haven（CC0），見 docs/assets.md
// 直接用 file:// 開啟時瀏覽器會擋下素材，畫面退回程式產生的替代品
(function (N) {
  const { T, V, flat, add, canvas, texture, sprite } = N;

  const FLOOR = 20.65, SILL = 22.5, HEAD = 25.05, EAVE = 25.4, PEAK = 27.5; // 地板、窗台、窗頂、屋簷、屋頂內側最高處
  const HALF = 4.5, FRONT = 4, BACK = 13;                                  // 室內半寬、前後牆位置
  const DESK_Z = 11.95, DESK_Y = 22.1, FINDER_Z = 7.8;

  const textures = new T.TextureLoader();
  // 先用替代顏色，圖片載入成功才換上；tint 用來壓低圖片亮度
  function surface(name, fallback, tint, matte = false) {
    const material = new T.MeshStandardMaterial({ color: fallback, roughness: .9 });
    [['map', 'diff'], ['normalMap', 'nor'], ['roughnessMap', 'rough']].forEach(([slot, file]) => {
      if (matte && slot === 'roughnessMap') return; // 舊地板不要像打過蠟
      textures.load(`assets/${name}/${file}.jpg`, t => {
        t.wrapS = t.wrapT = T.RepeatWrapping;
        t.anisotropy = 8;
        material[slot] = t;
        if (slot === 'map') material.color.set(tint);
        material.needsUpdate = true;
      });
    });
    return material;
  }

  // 依實際尺寸鋪材質的木板（每 2 單位重複一次），避免大小牆面木紋比例不同
  function board(parent, w, h, d, material, x, y, z) {
    const geo = new T.BoxGeometry(w, h, d), uv = geo.attributes.uv;
    [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]].forEach(([u, v], face) => {
      for (let i = face * 4; i < face * 4 + 4; i++) uv.setXY(i, uv.getX(i) * u / 2, uv.getY(i) * v / 2);
    });
    const mesh = add(parent, geo, material, x, y, z);
    mesh.receiveShadow = true;
    return mesh;
  }

  // 把模型縮放到指定大小，底部中心放在 (x, y, z)
  function place(scene, name, { x, y, z, width, height, turn = 0, shadow = true }, prepare) {
    new T.GLTFLoader().load(`assets/${name}/model.gltf`, gltf => {
      const model = gltf.scene, holder = new T.Group();
      model.traverse(o => {
        if (!o.isMesh) return;
        if (o.material.map) { o.material.map.encoding = T.LinearEncoding; o.material.needsUpdate = true; }
        o.castShadow = shadow;
        o.receiveShadow = true;
      });
      model.rotation.y = turn;
      const bounds = new T.Box3().setFromObject(model), size = bounds.getSize(V(0, 0, 0)), mid = bounds.getCenter(V(0, 0, 0));
      model.position.set(-mid.x, -bounds.min.y, -mid.z);
      holder.add(model);
      const sy = height / size.y, sx = width ? width / size.x : sy;
      holder.scale.set(sx, sy, width ? Math.min(sx, 1.6 / size.z) : sy);
      holder.position.set(x, y, z);
      scene.add(holder);
      if (prepare) prepare(model);
    });
  }

  // 金屬與電木需要反射才有質感：用夜窗加暖燈的小場景產生環境貼圖
  function reflections(renderer) {
    const room = new T.Scene();
    const panel = (color, w, h, x, y, z) => {
      const m = add(room, new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color, side: T.DoubleSide }), x, y, z);
      m.lookAt(0, 0, 0);
    };
    room.background = new T.Color(0x0d0a08);
    panel(0x3a5688, 7, 2.2, 0, 1.5, 5);
    panel(0x2c4470, 7, 2.2, 5, 1.5, 0);
    panel(0x2c4470, 7, 2.2, -5, 1.5, 0);
    panel(0xffc47a, 1.1, 1.1, 2.4, 1, 1);
    panel(0x3a2614, 9, 9, 0, -4, 0);
    const pmrem = new T.PMREMGenerator(renderer), map = pmrem.fromScene(room, .03).texture;
    pmrem.dispose();
    return map;
  }

  // 等高線地圖；round 為方位儀用的圓形刻度盤
  function mapTexture(round) {
    const c = canvas(512, 512), x = c.getContext('2d');
    x.fillStyle = '#cdbb8d';
    x.fillRect(0, 0, 512, 512);
    x.lineWidth = 1.5;
    [[170, 190, .4], [350, 330, 1.1], [330, 120, .2]].forEach(([cx, cy, turn], k) => {
      x.strokeStyle = 'rgba(96,66,34,.55)';
      for (let i = 1; i < 11; i++) { x.beginPath(); x.ellipse(cx, cy, i * (11 + k), i * (7 + k), turn, 0, 7); x.stroke(); }
    });
    x.strokeStyle = 'rgba(52,92,120,.7)';
    x.lineWidth = 4;
    x.beginPath(); x.moveTo(0, 330); x.bezierCurveTo(150, 260, 230, 420, 512, 400); x.stroke();
    if (round) {
      x.strokeStyle = x.fillStyle = '#2c1e10';
      for (let i = 0; i < 72; i++) {
        const a = i / 72 * Math.PI * 2, r = i % 6 ? 238 : 226;
        x.lineWidth = i % 6 ? 1.5 : 3;
        x.beginPath(); x.moveTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r); x.lineTo(256 + Math.cos(a) * 252, 256 + Math.sin(a) * 252); x.stroke();
      }
    }
    return texture(c);
  }

  N.createCabin = function (scene, renderer) {
    const env = reflections(renderer);
    const smooth = (color, roughness, metalness, envMapIntensity = 1) =>
      new T.MeshStandardMaterial({ color, roughness, metalness, envMap: env, envMapIntensity });
    const shiny = (parent, geo, material, x, y, z) => {
      const m = add(parent, geo, material, x, y, z);
      m.castShadow = m.receiveShadow = true;
      return m;
    };
    const round = (parent, top, bottom, h, material, x, y, z) =>
      shiny(parent, new T.CylinderGeometry(top, bottom, h, 48), material, x, y, z);

    const wall = surface('distressed_painted_planks', 0x9c927c, 0xc9bfa8), timber = surface('distressed_painted_planks', 0x2f4236, 0x49604f),
      beam = surface('weathered_planks', 0x4a3626, 0x92775e), floor = surface('wood_floor_worn', 0x5d4127, 0x9a8f82, true);
    const brass = smooth(0xb08a48, .3, .9, 1.4), chrome = smooth(0xb9bec6, .18, 1, 1.5), bakelite = smooth(0x0c0c0e, .26, .05, 1.5),
      rubber = smooth(0x08080a, .65, 0, .5), steel = smooth(0x3b4046, .45, .7);
    const glass = new T.MeshStandardMaterial({
      color: 0x9fc0e8, roughness: .05, envMap: env, envMapIntensity: .35, transparent: true, opacity: .07, depthWrite: false, side: T.DoubleSide
    });

    // ---- 房屋結構 ----
    const depth = BACK - FRONT, midZ = (FRONT + BACK) / 2, high = EAVE - FLOOR;
    board(scene, HALF * 2 + .2, .2, depth + .2, floor, 0, FLOOR - .1, midZ);
    // 四坡天花板，外露斜樑往中央收
    const peak = V(0, PEAK, midZ), eaves = [[-HALF, FRONT], [HALF, FRONT], [HALF, BACK], [-HALF, BACK]];
    const strut = (a, b, size) => {
      const o = board(scene, size, a.distanceTo(b), size * 1.5, beam, 0, 0, 0);
      o.position.copy(a).add(b).multiplyScalar(.5);
      o.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
    };
    const ceiling = wall.clone();
    ceiling.side = T.DoubleSide;
    textures.load('assets/distressed_painted_planks/diff.jpg', map => {
      map.wrapS = map.wrapT = T.RepeatWrapping;
      ceiling.map = map;
      ceiling.color.set(0xb3a88f);
      ceiling.needsUpdate = true;
    });
    eaves.forEach(([x0, z0], i) => {
      const [x1, z1] = eaves[(i + 1) % 4], geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute([x0, EAVE, z0, x1, EAVE, z1, peak.x, peak.y, peak.z], 3));
      geo.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 4.5, 0, 2.25, 2.4], 2));
      geo.computeVertexNormals();
      add(scene, geo, ceiling);
      strut(V(x0, EAVE, z0), peak, .15);
      [.33, .67].forEach(k => strut(V(x0 + (x1 - x0) * k, EAVE, z0 + (z1 - z0) * k),
        peak.clone().lerp(V(x0 + (x1 - x0) * k, EAVE, z0 + (z1 - z0) * k), .33), .1));
    });
    [-1.6, 1.6].forEach(z => board(scene, HALF * 2, .2, .15, beam, 0, EAVE + .02, midZ + z));

    // 一面帶窗的牆：along 為 'x' 或 'z'，from~to 為範圍，at 為牆的位置
    function windowWall(along, from, to, at, panes) {
      const length = to - from, mid = (from + to) / 2;
      const part = (l, h, d, material, center, y) => along === 'x'
        ? board(scene, l, h, d, material, center, y, at) : board(scene, d, h, l, material, at, y, center);
      part(length, SILL - FLOOR, .2, wall, mid, (SILL + FLOOR) / 2);
      part(length, EAVE - HEAD, .2, wall, mid, (EAVE + HEAD) / 2);
      part(length, .09, .4, timber, mid, SILL);
      part(length, .1, .26, timber, mid, HEAD);
      for (let i = 0; i <= panes; i++) part(.1, HEAD - SILL, .2, timber, from + length * i / panes, (HEAD + SILL) / 2);
      [.34, .67].forEach(k => part(length, .035, .06, timber, mid, SILL + (HEAD - SILL) * k));
      const pane = add(scene, new T.PlaneGeometry(length, HEAD - SILL), glass, along === 'x' ? mid : at, (HEAD + SILL) / 2, along === 'x' ? at : mid);
      if (along === 'z') pane.rotation.y = Math.PI / 2;
    }
    windowWall('x', -HALF, HALF, BACK, 6);
    windowWall('z', FRONT, BACK, HALF, 5);
    windowWall('z', FRONT, BACK, -HALF, 5);
    windowWall('x', 1.1, HALF, FRONT, 3);
    windowWall('x', -HALF, -1.1, FRONT, 3);
    board(scene, 2.2, EAVE - 24.72, .2, wall, 0, (EAVE + 24.72) / 2, FRONT);
    [-1, 1].forEach(s => board(scene, .22, high, .3, timber, s * 1, (FLOOR + EAVE) / 2, FRONT));
    board(scene, 2.2, .16, .32, timber, 0, 24.7, FRONT);

    const door = new T.Group();
    door.position.set(-.89, 22.65, FRONT);
    scene.add(door);
    // 木門上半截是玻璃，開門前就看得到屋裡的燈
    board(door, 1.78, 1.9, .1, wall, .89, -1.02, 0);
    [.09, 1.69].forEach(x => board(door, .2, 2.05, .12, timber, x, .93, 0));
    [1.88, .9, -.05, -1.86].forEach(y => board(door, 1.78, .16, .13, timber, .89, y, 0));
    const doorGlass = add(door, new T.PlaneGeometry(1.5, 1.9), glass, .89, .93, 0);
    const knob = new T.Group();
    knob.position.set(1.6, .1, -.08);
    door.add(knob);
    round(knob, .055, .055, .03, brass, 0, 0, 0).rotation.x = Math.PI / 2;
    const lever = shiny(knob, new T.CylinderGeometry(.02, .024, .24, 20), brass, -.1, 0, -.07);
    lever.rotation.z = Math.PI / 2;

    // ---- 家具 ----
    const deskStandIn = new T.Group();
    scene.add(deskStandIn);
    board(deskStandIn, 3, .1, 1.3, beam, 0, DESK_Y - .05, DESK_Z);
    place(scene, 'small_wooden_table_01', { x: 0, y: FLOOR, z: DESK_Z, width: 3.1, height: DESK_Y - FLOOR }, () => { deskStandIn.visible = false; });
    place(scene, 'painted_wooden_chair_01', { x: -2.35, y: FLOOR, z: DESK_Z - .35, height: 1.95, turn: 2.5 }, m => tone(m, 0x8f9a86));
    place(scene, 'painted_wooden_cabinet', { x: 3.05, y: FLOOR, z: BACK - .75, height: 1.72, turn: Math.PI });
    place(scene, 'brass_pan_01', { x: 3.55, y: FLOOR + 1.55, z: 8.55, height: .1, turn: 2.2 });
    place(scene, 'wooden_crate_01', { x: -3.75, y: FLOOR, z: 11.7, height: .78, turn: Math.PI / 2 });
    const glasses = new T.Group();
    scene.add(glasses);
    place(glasses, 'vintage_binocular', { x: .78, y: DESK_Y, z: DESK_Z - .42, height: .15, turn: 2.9 });
    function tone(model, color) { model.traverse(o => { if (o.isMesh) o.material.color.set(color); }); }

    // 床：鐵床架、床墊、摺好的格紋毛毯與枕頭；床頭在後牆那側
    const BED = { x: -3.45, z: 8.5 };
    place(scene, 'old_bed_frame', { x: BED.x, y: FLOOR, z: BED.z, height: 2.15 });
    const cloth = (w, h, draw) => { const c = canvas(w, h); draw(c.getContext('2d')); const t = texture(c); t.wrapS = t.wrapT = T.RepeatWrapping; return t; };
    const weave = (g, w, h) => { for (let i = 0; i < w * h / 9; i++) { g.fillStyle = `rgba(${i % 2 ? '255,240,220' : '0,0,0'},.05)`; g.fillRect((i * 37) % w, (i * 101 + (i >> 5)) % h, 3, 1); } };
    const plaid = cloth(256, 256, g => {
      g.fillStyle = '#7d2f26'; g.fillRect(0, 0, 256, 256);
      [[20, 44, 'rgba(18,24,34,.55)'], [96, 14, 'rgba(232,210,164,.4)'], [150, 44, 'rgba(18,24,34,.55)'], [226, 8, 'rgba(232,210,164,.4)']]
        .forEach(([p, w, color]) => { g.fillStyle = color; g.fillRect(p, 0, w, 256); g.fillRect(0, p, 256, w); });
      weave(g, 256, 256);
    });
    plaid.repeat.set(1.4, 1.8);
    // 圓角、表面微微起伏的軟墊
    function cushion(w, h, d, material, x, y, z, bump) {
      const geo = new T.BoxGeometry(w, h, d, 22, 5, 30), p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) / w * 2, v = p.getY(i) / h * 2, s = p.getZ(i) / d * 2;
        const edge = (1 - Math.pow(Math.abs(u), 7)) * (1 - Math.pow(Math.abs(s), 9));
        const wave = v > 0 ? (Math.sin(u * 7 + s * 3) + Math.sin(s * 13 - u * 4)) * bump : 0;
        p.setXYZ(i, p.getX(i) * (1 - .03 * v * v), p.getY(i) * (.5 + .5 * edge) + wave * edge, p.getZ(i) * (1 - .015 * v * v));
      }
      geo.computeVertexNormals();
      return shiny(scene, geo, material, x, y, z);
    }
    const linen = new T.MeshStandardMaterial({ color: 0xcfc5ae, roughness: 1 }), blanket = new T.MeshStandardMaterial({ map: plaid, roughness: 1 });
    cushion(1.72, .34, 3.85, linen, BED.x, FLOOR + 1.02, BED.z, .004);
    cushion(1.86, .4, 2.7, blanket, BED.x, FLOOR + 1.04, BED.z - .55, .012);
    cushion(1.2, .34, .72, linen, BED.x, FLOOR + 1.32, BED.z + 1.45, .012).rotation.x = .1;

    // 地毯：從門口鋪向方位儀
    const rugMap = cloth(256, 512, g => {
      g.fillStyle = '#4c5a55'; g.fillRect(0, 0, 256, 512);
      [[0, 26, '#b59a68'], [34, 10, '#7a3529'], [486, 26, '#b59a68'], [468, 10, '#7a3529'], [236, 40, '#7a3529']].forEach(([y, h, color]) => { g.fillStyle = color; g.fillRect(0, y, 256, h); });
      g.fillStyle = '#c8b183';
      for (let i = 0; i < 8; i++) { g.beginPath(); g.moveTo(i * 32, 256); g.lineTo(i * 32 + 16, 242); g.lineTo(i * 32 + 32, 256); g.lineTo(i * 32 + 16, 270); g.fill(); }
      weave(g, 256, 512);
    });
    const rug = add(scene, new T.PlaneGeometry(2.3, 4.6), new T.MeshStandardMaterial({ map: rugMap, roughness: 1 }), 0, FLOOR + .012, 7.1);
    rug.rotation.x = -Math.PI / 2;
    rug.receiveShadow = true;

    // 鑄鐵柴爐：爐門縫透出火光，煙管彎向屋頂
    const iron = smooth(0x17181a, .62, .55, .7), STOVE = { x: 3.5, z: 8.3 }, stove = new T.Group();
    stove.position.set(STOVE.x, FLOOR, STOVE.z);
    stove.rotation.y = -Math.PI / 2;
    scene.add(stove);
    shiny(stove, new T.BoxGeometry(1.25, .95, 1), iron, 0, .98, 0);
    shiny(stove, new T.BoxGeometry(1.42, .08, 1.16), iron, 0, 1.49, 0);
    shiny(stove, new T.BoxGeometry(1.36, .07, 1.1), iron, 0, .5, 0);
    [-.32, .32].forEach(x => round(stove, .22, .22, .03, iron, x, 1.54, .08));
    [-1, 1].forEach(a => [-1, 1].forEach(b => {
      const leg = round(stove, .055, .035, .5, iron, a * .52, .25, b * .38);
      leg.rotation.z = a * .16;
    }));
    shiny(stove, new T.BoxGeometry(.8, .62, .06), iron, 0, .98, .52);
    const ember = new T.MeshBasicMaterial({ color: 0xff7a2c, fog: false });
    for (let i = 0; i < 5; i++) add(stove, new T.BoxGeometry(.055, .2, .02), ember, -.2 + i * .1, .92, .555);
    const latch = round(stove, .02, .02, .22, brass, .33, 1.02, .6);
    latch.rotation.x = .3;
    round(stove, .14, .14, 1.9, iron, 0, 2.45, -.22);
    round(stove, .16, .16, .06, iron, 0, 1.56, -.22);
    round(stove, .14, .14, 2.6, iron, 0, 4.6, -.22);
    round(stove, .155, .155, .07, iron, 0, 3.38, -.22);
    const fire = new T.PointLight(0xff6a24, .75, 5, 1.6);
    fire.position.set(STOVE.x - .95, FLOOR + .9, STOVE.z);
    scene.add(fire);
    // 劈好的柴與斧頭
    const bark = flat(0x4a3524, .95), cutWood = flat(0xa67c4c, .95);
    for (let i = 0; i < 11; i++) {
      const row = i < 5 ? 0 : i < 9 ? 1 : 2, n = i - [0, 5, 9][row];
      const log = shiny(scene, new T.CylinderGeometry(.13, .13, .95, 7, 1), [bark, cutWood, cutWood], 3.65, FLOOR + .14 + row * .23, 6 + n * .26 + row * .13);
      log.rotation.set(0, n * .3, Math.PI / 2 + .02 * (i % 3));
    }
    place(scene, 'wooden_axe_02', { x: 4.1, y: FLOOR, z: 7.2, height: 1.45, turn: 1.4 });

    // 門邊牆上的雨衣與帽子
    const coat = new T.Group(), oilskin = new T.MeshStandardMaterial({ color: 0xa87a1e, roughness: .55, side: T.DoubleSide });
    coat.position.set(-HALF + .2, 24.6, 5.35);
    coat.rotation.y = Math.PI / 2;
    scene.add(coat);
    round(coat, .02, .02, .22, brass, 0, .12, 0).rotation.x = Math.PI / 2;
    const drape = new T.CylinderGeometry(.16, .52, 2.35, 40, 12, true), dp = drape.attributes.position;
    for (let i = 0; i < dp.count; i++) {
      const a = Math.atan2(dp.getZ(i), dp.getX(i)), k = .5 - dp.getY(i) / 2.35, fold = 1 + .13 * k * Math.sin(a * 9);
      dp.setXYZ(i, dp.getX(i) * fold * 1.05, dp.getY(i), dp.getZ(i) * fold * .42);
    }
    drape.computeVertexNormals();
    shiny(coat, drape, oilskin, 0, -1.1, .06);
    [-1, 1].forEach(s => {
      const sleeve = shiny(coat, new T.CylinderGeometry(.1, .14, 1.5, 16), oilskin, s * .42, -1, .08);
      sleeve.rotation.z = s * .13;
    });
    const hat = shiny(coat, new T.LatheGeometry([[0, .2], [.13, .2], [.17, .15], [.18, .02], [.34, -.03], [.35, -.01]].map(([x, y]) => new T.Vector2(x, y)), 36), new T.MeshStandardMaterial({ color: 0x5b4a33, roughness: 1, side: T.DoubleSide }), 0, .12, .16);
    hat.rotation.x = .9;

    // 桌上油燈是主光，燈光位置就在火焰上
    function oilLamp(x, y, z, castShadow) {
      place(scene, 'vintage_oil_lamp', { x, y, z, height: .85, shadow: false }, model => model.traverse(o => {
        if (!o.isMesh) return;
        if (o.material.name.endsWith('_glass')) {
          o.material = new T.MeshStandardMaterial({
            color: 0xffe2b8, roughness: .06, envMap: env, envMapIntensity: 1.6, transparent: true, opacity: .1, depthWrite: false, side: T.DoubleSide
          });
        } else if (o.material.name.endsWith('_flame')) {
          o.material.blending = T.AdditiveBlending;
          o.material.depthWrite = false;
        } else {
          o.material.envMap = env;
        }
      }));
      sprite(scene, 0xffa94d, .75).position.set(x, y + .53, z);
      const light = new T.PointLight(0xffb468, castShadow ? 1.7 : 1.3, castShadow ? 11 : 9, 1.4);
      light.position.set(x, y + .56, z);
      if (castShadow) {
        light.castShadow = true;
        light.shadow.mapSize.set(1024, 1024);
        light.shadow.camera.near = .12;
        light.shadow.bias = -.004;
      }
      scene.add(light);
    }
    oilLamp(1.12, DESK_Y, DESK_Z + .2, true);
    // 方位儀上方的煤油燈
    const HANG = V(0, 24.95, FINDER_Z + .1);
    place(scene, 'Lantern_01', { x: HANG.x, y: HANG.y, z: HANG.z, height: .72, shadow: false }, model => model.traverse(o => {
      if (!o.isMesh) return;
      if (o.material.name.endsWith('_glass')) o.material = new T.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xff9a3c, emissiveIntensity: .55, roughness: .1, transparent: true, opacity: .4, depthWrite: false });
      else o.material.envMap = env;
    }));
    N.rod(scene, V(HANG.x, HANG.y + .7, HANG.z), V(HANG.x, PEAK - .15, HANG.z), .012, iron);
    sprite(scene, 0xffa94d, .8).position.set(HANG.x, HANG.y + .26, HANG.z);
    const hanging = new T.PointLight(0xffb873, 1.15, 12, 1.3);
    hanging.position.set(HANG.x, HANG.y + .1, HANG.z);
    scene.add(hanging);

    // 桌上的值勤地圖，派遣棋子放在上面；table 的 +x 是右手邊，+z 靠近自己
    const table = new T.Group();
    table.position.set(-.94, DESK_Y + .006, DESK_Z - .02);
    table.rotation.y = Math.PI;
    scene.add(table);
    const chart = add(table, new T.PlaneGeometry(1.16, 1), new T.MeshStandardMaterial({ map: mapTexture(false), roughness: .95 }), 0, 0, 0);
    chart.rotation.x = -Math.PI / 2;
    chart.receiveShadow = true;

    // 方位儀：木製高台、圓形地圖盤、黃銅刻度環與前後準星，真實防火瞭望台用來判斷方位
    const finder = new T.Group(), TOP = 1.92;
    finder.position.set(0, FLOOR, FINDER_Z);
    scene.add(finder);
    [-1, 1].forEach(a => [-1, 1].forEach(b => board(finder, .14, TOP - .1, .14, beam, a * .48, (TOP - .1) / 2, b * .48)));
    [.5, TOP - .22].forEach(y => { [-1, 1].forEach(s => { board(finder, 1.1, .12, .07, beam, 0, y, s * .48); board(finder, .07, .12, 1.1, beam, s * .48, y, 0); }); });
    board(finder, 1.05, .05, 1.05, beam, 0, .56, 0);
    board(finder, 1.5, .09, 1.5, beam, 0, TOP - .06, 0);
    round(finder, .74, .76, .07, iron, 0, TOP + .03, 0);
    const plate = add(finder, new T.CircleGeometry(.66, 64), new T.MeshStandardMaterial({ map: mapTexture(true), roughness: .9 }), 0, TOP + .07, 0);
    plate.rotation.x = -Math.PI / 2;
    shiny(finder, new T.TorusGeometry(.7, .032, 16, 72), brass, 0, TOP + .08, 0).rotation.x = Math.PI / 2;
    const sight = new T.Group();
    sight.position.y = TOP + .11;
    sight.rotation.y = .5;
    finder.add(sight);
    shiny(sight, new T.BoxGeometry(1.42, .018, .045), brass, 0, 0, 0);
    [-.69, .69].forEach(x => { shiny(sight, new T.BoxGeometry(.018, .36, .09), brass, x, .18, 0); });
    // 台下層板的書
    [0x6b2f28, 0x2f4a40, 0x7a6236, 0x2c3a52, 0x5a4030].forEach((color, i) => shiny(finder, new T.BoxGeometry(.1, .42 + (i % 3) * .04, .32), new T.MeshStandardMaterial({ color, roughness: .9 }), -.25 + i * .115, .8, 0));

    // ---- 電話：黑色電木機身、金屬撥盤（面向 -z，也就是來人的方向）----
    const phone = new T.Group();
    phone.position.set(0, DESK_Y + .03, DESK_Z - .05);
    scene.add(phone);
    const BEVEL = .03;
    const side = new T.Shape();
    side.moveTo(-.34, 0);
    side.lineTo(-.36, .05);
    side.quadraticCurveTo(-.35, .09, -.31, .12);
    side.lineTo(-.05, .34);
    side.quadraticCurveTo(0, .37, .06, .37);
    side.lineTo(.17, .37);
    side.quadraticCurveTo(.25, .36, .27, .28);
    side.quadraticCurveTo(.29, .12, .33, 0);
    side.closePath();
    const shell = new T.ExtrudeGeometry(side, { depth: .38, bevelSize: BEVEL, bevelThickness: BEVEL, bevelSegments: 8, curveSegments: 20 });
    shell.translate(0, 0, -.19);
    shell.rotateY(-Math.PI / 2);
    shiny(phone, shell, bakelite, 0, 0, 0);
    [-.17, .17].forEach(x => [-.28, .26].forEach(z => round(phone, .035, .03, .03, rubber, x, -.03, z)));

    // 撥盤貼在斜面上：斜面方向由側面輪廓 (-.31,.12) → (-.05,.34) 算出
    const slope = Math.atan2(.22, .26), dial = new T.Group();
    dial.position.set(0, .23 + Math.cos(slope) * BEVEL, -.18 - Math.sin(slope) * BEVEL);
    dial.rotation.x = -slope;
    phone.add(dial);
    const faceUp = geo => geo.rotateX(-Math.PI / 2).rotateY(Math.PI);
    const holeAngle = i => (62 + i * 29) * Math.PI / 180;
    const digits = canvas(512, 512), dx = digits.getContext('2d');
    dx.fillStyle = '#e9e2cf';
    dx.fillRect(0, 0, 512, 512);
    dx.fillStyle = '#17171a';
    dx.font = '700 46px Georgia, serif';
    dx.textAlign = 'center';
    dx.textBaseline = 'middle';
    for (let i = 0; i < 10; i++) dx.fillText((i + 1) % 10, 256 + Math.cos(holeAngle(i)) * 178, 256 - Math.sin(holeAngle(i)) * 178);
    round(dial, .182, .186, .02, chrome, 0, .008, 0);
    add(dial, faceUp(new T.CircleGeometry(.172, 64)), new T.MeshStandardMaterial({ map: texture(digits), roughness: .5 }), 0, .02, 0);
    const ring = new T.Shape();
    ring.absarc(0, 0, .166, 0, Math.PI * 2, false);
    for (let i = 0; i < 10; i++) {
      const hole = new T.Path();
      hole.absarc(Math.cos(holeAngle(i)) * .12, Math.sin(holeAngle(i)) * .12, .0265, 0, Math.PI * 2, true);
      ring.holes.push(hole);
    }
    shiny(dial, faceUp(new T.ExtrudeGeometry(ring, { depth: .006, bevelSize: .002, bevelThickness: .002, bevelSegments: 2, curveSegments: 40 })), chrome, 0, .034, 0);
    round(dial, .058, .062, .012, bakelite, 0, .046, 0);
    const stop = shiny(dial, new T.BoxGeometry(.012, .008, .07), chrome, -.105, .05, -.125);
    stop.rotation.y = .7;

    // 話筒架：話筒拿走後會彈起一點
    const hook = new T.Group();
    hook.position.set(0, .41, .1);
    phone.add(hook);
    [-.13, .13].forEach(x => {
      shiny(hook, new T.BoxGeometry(.07, .03, .17), bakelite, x, 0, 0);
      [-.066, .066].forEach(z => {
        const prong = round(hook, .013, .016, .13, chrome, x, .065, z);
        prong.rotation.x = z > 0 ? .2 : -.2;
      });
    });

    const SIZE = .7, handset = new T.Group();    // 話筒約比機身寬一點
    handset.scale.setScalar(SIZE);
    scene.add(handset);
    const grip = new T.CatmullRomCurve3([V(-.36, 0, 0), V(-.29, .05, 0), V(-.15, .075, 0), V(0, .08, 0), V(.15, .075, 0), V(.29, .05, 0), V(.36, 0, 0)]);
    shiny(handset, new T.TubeGeometry(grip, 64, .036, 24), bakelite, 0, 0, 0);
    const cup = new T.LatheGeometry([[0, .045], [.03, .044], [.05, .03], [.066, .0], [.088, -.045], [.094, -.075], [.09, -.092], [.078, -.098], [0, -.09]]
      .map(([r, y]) => new T.Vector2(r, y)), 48);
    const cupMat = bakelite.clone();
    cupMat.side = T.DoubleSide;
    [-1, 1].forEach(s => {
      const end = new T.Group();
      end.position.set(s * .36, 0, 0);
      end.rotation.z = -s * .12;
      handset.add(end);
      shiny(end, cup, cupMat, 0, 0, 0);
      for (let i = 0; i < 9; i++) {
        const a = i * Math.PI / 4, r = i < 8 ? .045 : 0;
        round(end, .007, .007, .006, steel, Math.cos(a) * r, -.096, Math.sin(a) * r);
      }
    });
    const rest = V(0, DESK_Y + .495, DESK_Z + .05), IDLE = new T.Quaternion();

    // 捲線：平放時落在桌面上；話筒移動時中段會慢半拍跟上
    let cord = null, sag = null;
    function drawCord(dt = 1) {
      const a = V(-.24, DESK_Y + .06, DESK_Z + .12), b = V(-.37, -.08, 0).multiplyScalar(SIZE).applyQuaternion(handset.quaternion).add(handset.position);
      const mid = a.clone().add(b).multiplyScalar(.5), far = a.distanceTo(b);
      mid.y = Math.min(a.y, b.y) - .3;
      mid.x -= .4 * Math.max(0, 1 - far / 1.6);
      // 話筒拿遠時，線沿著桌緣垂下，不橫過地圖
      mid.lerp(V(-.2, DESK_Y - .5, DESK_Z - 1.25), Math.min(1, Math.max(0, far - .5) / .5));
      if (!sag || dt >= 1) sag = mid.clone(); else sag.lerp(mid, 1 - Math.exp(-dt * 7));
      const curve = new T.QuadraticBezierCurve3(a, sag, b), points = [];
      for (let i = 0; i <= 260; i++) {
        const v = curve.getPoint(i / 260), r = i < 8 || i > 252 ? 0 : .018;
        if (Math.abs(v.x) < 1.5 && v.z > DESK_Z - .66) v.y = Math.max(v.y, DESK_Y + .03);
        v.z += Math.cos(i * 1.15) * r;
        v.y += Math.sin(i * 1.15) * r;
        points.push(v);
      }
      if (cord) { scene.remove(cord); cord.geometry.dispose(); }
      cord = shiny(scene, new T.TubeGeometry(new T.CatmullRomCurve3(points), 780, .0085, 6), rubber, 0, 0, 0);
    }

    // 話筒貼在右耳時，聽筒在鏡頭後方，眼角只看得到送話口與一小段把手
    const smooth01 = (x, a, b) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
    const along = V(.12, .36, .62).normalize(), outward = V(1, -.1, 0);
    outward.addScaledVector(along, -outward.dot(along)).normalize();
    const held = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(along, outward, along.clone().cross(outward)));
    const target = new T.Quaternion(), p0 = V(0, 0, 0), p1 = V(0, 0, 0), p2 = V(0, 0, 0);
    // up：0 掛著，1 貼在耳邊。前段垂直提起，後段沿弧線靠向右耳
    function lift(camera, up, dt = 1, now = 0) {
      camera.updateMatrixWorld();
      const rise = smooth01(up, 0, .34), carry = smooth01(up, .2, 1), breath = Math.sin(now / 900) * .006 * carry;
      p0.copy(rest);
      p0.y += .38 * rise;
      const mouth = V(.3 * camera.aspect, -.37 + breath, -.66).addScaledVector(along, .36 * SIZE);
      p2.copy(camera.localToWorld(mouth));
      p1.copy(p0).lerp(p2, .45);
      p1.y += .18;
      handset.position.copy(p0).multiplyScalar((1 - carry) ** 2).addScaledVector(p1, 2 * carry * (1 - carry)).addScaledVector(p2, carry ** 2);
      target.copy(camera.quaternion).multiply(held);
      handset.quaternion.copy(IDLE).slerp(target, smooth01(up, .24, .9));
      hook.position.y = .41 + .03 * smooth01(up, 0, .12);
      drawCord(dt);
    }
    function hangUp() {
      handset.position.copy(rest);
      handset.quaternion.copy(IDLE);
      hook.position.y = .41;
      drawCord();
    }
    drawCord();
    // standZ：打電話時站的位置；lookZ：桌上電話的位置；way：從門口繞過方位儀走到桌前
    const way = new T.CatmullRomCurve3([V(0, 0, 1.5), V(.05, 0, 4.2), V(1.35, 0, 6.2), V(1.75, 0, 7.9), V(.9, 0, 9.3), V(0, 0, DESK_Z - 2.05)]);
    // 桌面只留日誌時，把電話、地圖和望遠鏡收起來
    function clear(hidden) { [phone, handset, cord, table, glasses].forEach(o => { o.visible = !hidden; }); }
    return { smooth, shiny, place, beam, table, clear, FLOOR, DESK_Y, DESK_Z, BACK, door, knob, lift, hangUp, way, fire, ember, standZ: DESK_Z - 2.05, lookZ: DESK_Z };
  };
})(window.N);
