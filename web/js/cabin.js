// 瞭望台值勤室：四面大窗、值勤桌、方位儀與電話
// 材質與家具來自 Poly Haven（CC0），見 docs/assets.md
// 直接用 file:// 開啟時瀏覽器會擋下素材，畫面退回程式產生的替代品
(function (N) {
  const { T, V, add, canvas, texture, sprite } = N;

  const FLOOR = 20.65, CEILING = 26.3, SILL = 22.5, HEAD = 25.3; // 地板、天花板、窗台、窗頂高度
  const HALF = 6, FRONT = 4, BACK = 14;                          // 室內半寬、前後牆位置
  const DESK_Z = 12.3, DESK_Y = 22.1;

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

    const wall = surface('weathered_planks', 0x5a3d27, 0xb9a189), timber = surface('weathered_planks', 0x3a281a, 0x75604c),
      floor = surface('plank_flooring_02', 0x3a281a, 0x6f6a66, true);
    const brass = smooth(0xb08a48, .3, .9, 1.4), chrome = smooth(0xb9bec6, .18, 1, 1.5), bakelite = smooth(0x0c0c0e, .26, .05, 1.5),
      rubber = smooth(0x08080a, .65, 0, .5), steel = smooth(0x3b4046, .45, .7);
    const glass = new T.MeshStandardMaterial({
      color: 0x9fc0e8, roughness: .05, envMap: env, envMapIntensity: .35, transparent: true, opacity: .07, depthWrite: false, side: T.DoubleSide
    });

    // ---- 房屋結構 ----
    const depth = BACK - FRONT, midZ = (FRONT + BACK) / 2, high = CEILING - FLOOR;
    board(scene, HALF * 2 + .4, .2, depth + .4, floor, 0, FLOOR - .1, midZ);
    board(scene, HALF * 2 + 2, .2, depth + 1.2, timber, 0, CEILING + .1, midZ + .4);
    for (let z = FRONT + 1.4; z < BACK; z += 1.8) board(scene, HALF * 2, .24, .2, timber, 0, CEILING - .12, z);

    // 一面帶窗的牆：along 為 'x' 或 'z'，from~to 為範圍，at 為牆的位置
    function windowWall(along, from, to, at, panes) {
      const length = to - from, mid = (from + to) / 2;
      const part = (l, h, d, material, center, y) => along === 'x'
        ? board(scene, l, h, d, material, center, y, at) : board(scene, d, h, l, material, at, y, center);
      part(length, SILL - FLOOR, .2, wall, mid, (SILL + FLOOR) / 2);
      part(length, CEILING - HEAD, .2, wall, mid, (CEILING + HEAD) / 2);
      part(length, .1, .42, timber, mid, SILL);
      part(length, .12, .28, timber, mid, HEAD);
      for (let i = 0; i <= panes; i++) part(.13, HEAD - SILL, .24, timber, from + length * i / panes, (HEAD + SILL) / 2);
      part(length, .05, .08, timber, mid, SILL + (HEAD - SILL) * .62);
      const pane = add(scene, new T.PlaneGeometry(length, HEAD - SILL), glass, along === 'x' ? mid : at, (HEAD + SILL) / 2, along === 'x' ? at : mid);
      if (along === 'z') pane.rotation.y = Math.PI / 2;
    }
    windowWall('x', -HALF, HALF, BACK, 6);
    windowWall('z', FRONT, BACK, HALF, 5);
    windowWall('z', FRONT, BACK, -HALF, 5);
    windowWall('x', 1.1, HALF, FRONT, 3);
    windowWall('x', -HALF, -1.1, FRONT, 3);
    board(scene, 2.2, CEILING - 24.72, .2, wall, 0, (CEILING + 24.72) / 2, FRONT);
    [-1, 1].forEach(s => board(scene, .22, high, .3, timber, s * 1, (FLOOR + CEILING) / 2, FRONT));
    board(scene, 2.2, .16, .32, timber, 0, 24.7, FRONT);

    const door = new T.Group();
    door.position.set(-.89, 22.65, FRONT);
    scene.add(door);
    board(door, 1.78, 3.95, .1, wall, .89, 0, 0);
    [1.55, -1.55].forEach(y => board(door, 1.7, .26, .15, timber, .89, y, 0));
    const knob = new T.Group();
    knob.position.set(1.6, .1, -.08);
    door.add(knob);
    round(knob, .055, .055, .03, brass, 0, 0, 0).rotation.x = Math.PI / 2;
    const lever = shiny(knob, new T.CylinderGeometry(.02, .024, .24, 20), brass, -.1, 0, -.07);
    lever.rotation.z = Math.PI / 2;

    // ---- 家具 ----
    const deskStandIn = new T.Group();
    scene.add(deskStandIn);
    board(deskStandIn, 2.8, .1, 1.4, timber, 0, DESK_Y - .05, DESK_Z);
    place(scene, 'WoodenTable_01', { x: 0, y: FLOOR, z: DESK_Z, width: 2.8, height: DESK_Y - FLOOR }, () => { deskStandIn.visible = false; });
    place(scene, 'WoodenChair_01', { x: -2.3, y: FLOOR, z: DESK_Z - .1, height: 2.1, turn: 2.2 });
    place(scene, 'WoodenTable_01', { x: -5, y: FLOOR, z: 8.6, height: 1.45, turn: Math.PI / 2 });

    // 油燈是屋內唯一的光源，燈光位置就在火焰上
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
    oilLamp(1.02, DESK_Y, DESK_Z + .22, true);
    oilLamp(-4.9, FLOOR + 1.45, 9.2, false);

    // 桌上的值勤地圖
    const chart = add(scene, new T.PlaneGeometry(.78, .56), new T.MeshStandardMaterial({ map: mapTexture(false), roughness: .95 }), -.82, DESK_Y + .008, DESK_Z - .12);
    chart.rotation.set(-Math.PI / 2, 0, Math.PI + .18);
    chart.receiveShadow = true;

    // 方位儀：真實防火瞭望台用來判斷方位的設備
    const finder = new T.Group();
    finder.position.set(3.1, FLOOR, 8.7);
    scene.add(finder);
    round(finder, .2, .42, 1.3, steel, 0, .65, 0);
    round(finder, .8, .74, .1, steel, 0, 1.34, 0);
    const plate = add(finder, new T.CircleGeometry(.7, 64), new T.MeshStandardMaterial({ map: mapTexture(true), roughness: .9 }), 0, 1.395, 0);
    plate.rotation.x = -Math.PI / 2;
    shiny(finder, new T.TorusGeometry(.75, .035, 16, 72), brass, 0, 1.41, 0).rotation.x = Math.PI / 2;
    const sight = new T.Group();
    sight.position.y = 1.44;
    sight.rotation.y = .5;
    finder.add(sight);
    shiny(sight, new T.BoxGeometry(1.5, .02, .05), brass, 0, 0, 0);
    [-.73, .73].forEach(x => shiny(sight, new T.BoxGeometry(.02, .34, .07), brass, x, .17, 0));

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

    // 話筒架
    [-.13, .13].forEach(x => {
      shiny(phone, new T.BoxGeometry(.07, .03, .17), bakelite, x, .41, .1);
      [-.066, .066].forEach(z => {
        const prong = round(phone, .013, .016, .13, chrome, x, .475, .1 + z);
        prong.rotation.x = z > 0 ? .2 : -.2;
      });
    });

    const handset = new T.Group();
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
    const rest = V(0, DESK_Y + .5, DESK_Z + .05);
    handset.position.copy(rest);

    // 捲線：平放時落在桌面上，不會穿過桌子
    let cord = null;
    function drawCord() {
      const a = V(-.24, DESK_Y + .06, DESK_Z + .12);
      const b = V(-.37, -.08, 0).applyQuaternion(handset.quaternion).add(handset.position);
      const mid = a.clone().add(b).multiplyScalar(.5);
      mid.y = Math.min(a.y, b.y) - .35;
      mid.x -= .42;
      const curve = new T.QuadraticBezierCurve3(a, mid, b), points = [];
      for (let i = 0; i <= 260; i++) {
        const v = curve.getPoint(i / 260), r = i < 8 || i > 252 ? 0 : .02;
        if (Math.abs(v.x) < 1.35 && v.z > DESK_Z - .7) v.y = Math.max(v.y, DESK_Y + .034);
        v.z += Math.cos(i * 1.15) * r;
        v.y += Math.sin(i * 1.15) * r;
        points.push(v);
      }
      if (cord) { scene.remove(cord); cord.geometry.dispose(); }
      cord = shiny(scene, new T.TubeGeometry(new T.CatmullRomCurve3(points), 780, .0085, 6), rubber, 0, 0, 0);
    }

    const target = new T.Quaternion(), tilt = new T.Quaternion().setFromEuler(new T.Euler(0, -.85, 1.42));
    // up：0 掛著，1 貼在耳邊
    function lift(camera, up) {
      camera.updateMatrixWorld();
      // 放在畫面右緣、稍遠一點，才像拿在耳邊而不是貼在鏡頭上
      const ear = camera.localToWorld(V(.6 * camera.aspect, -.26, -1.15));
      handset.position.lerpVectors(rest, ear, up);
      handset.position.y += Math.sin(up * Math.PI) * .25;
      target.copy(camera.quaternion).multiply(tilt);
      handset.quaternion.identity().slerp(target, up);
      drawCord();
    }
    function hangUp() {
      handset.position.copy(rest);
      handset.quaternion.identity();
      drawCord();
    }
    drawCord();
    // standZ：打電話時站的位置；lookZ：桌上電話的位置
    return { door, knob, lift, hangUp, standZ: DESK_Z - 2.1, lookZ: DESK_Z };
  };
})(window.N);
