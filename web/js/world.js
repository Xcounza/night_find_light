// 山景、瞭望台、探照燈與求救閃光（救援隊伍在 rescue.js）
window.N = window.N || {};
(function (N) {
  const T = window.THREE;
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const flat = (c, ro = 1, me = 0) => new T.MeshStandardMaterial({ color: c, roughness: ro, metalness: me, flatShading: true });
  const add = (p, g, m, x = 0, y = 0, z = 0) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); p.add(o); return o; };
  const box = (p, a, b, c, m, x, y, z) => add(p, new T.BoxGeometry(a, b, c), m, x, y, z);
  const cyl = (p, a, b, h, m, x, y, z) => add(p, new T.CylinderGeometry(a, b, h, 24), m, x, y, z);
  const rod = (p, a, b, r, m) => {
    const o = cyl(p, r, r, a.distanceTo(b), m);
    o.position.copy(a).add(b).multiplyScalar(.5);
    o.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
    return o;
  };
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const texture = c => { const t = new T.CanvasTexture(c); t.anisotropy = 8; return t; };

  const glowCanvas = canvas(128, 128);
  const g2 = glowCanvas.getContext('2d');
  const grad = g2.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(.35, 'rgba(255,255,255,.4)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g2.fillStyle = grad;
  g2.fillRect(0, 0, 128, 128);
  const glow = texture(glowCanvas);
  const sprite = (p, color, size) => {
    const s = new T.Sprite(new T.SpriteMaterial({ map: glow, color, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false }));
    s.scale.set(size, size, 1);
    p.add(s);
    return s;
  };

  Object.assign(N, { T, V, flat, add, box, cyl, rod, canvas, texture, sprite });

  // 手機用較少的樹與地形格數；keepClear(x, z) 為 true 的位置不種樹
  N.createWorld = function ({ trees: treeCount = 3200, detail = 240, ratio = 1.5, keepClear = () => false } = {}) {
    const renderer = new T.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, ratio));
    // 陰影只在屋內需要，由 app.js 指定何時更新
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    document.getElementById('stage').appendChild(renderer.domElement);

    const scene = new T.Scene();
    scene.fog = new T.FogExp2(0x16294a, .0055);
    scene.background = new T.Color(0x0c1a34);
    const camera = new T.PerspectiveCamera(64, 1, .1, 1500);
    camera.position.set(0, 24, 0);
    scene.add(camera);
    const resize = () => {
      renderer.setSize(innerWidth, innerHeight);
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
    };
    addEventListener('resize', resize);
    resize();

    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    const noise = (x, y) => {
      const i = Math.floor(x), j = Math.floor(y);
      let f = x - i, g = y - j;
      f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g);
      return (hash(i, j) * (1 - f) + hash(i + 1, j) * f) * (1 - g) + (hash(i, j + 1) * (1 - f) + hash(i + 1, j + 1) * f) * g;
    };
    const fbm = (x, y) => { let v = 0, a = .5; for (let k = 0; k < 5; k++) { v += a * noise(x, y); x *= 2.03; y *= 2.03; a *= .5; } return v; };
    const height = (x, z) => {
      const r = Math.hypot(x, z);
      return Math.min(1, r / 45) * (fbm(x * .02 + 7, z * .02 + 3) - .5) * 22 + Math.max(0, r - 50) * .05 + Math.max(0, r - 150) * fbm(x * .012, z * .012) * .75;
    };

    const hemi = new T.HemisphereLight(0x6a8ad0, 0x0b1208, .55);
    scene.add(hemi);
    const moonLight = new T.DirectionalLight(0xaec4ff, .55);
    moonLight.position.set(70, 70, -170);
    scene.add(moonLight);

    const stars = [];
    for (let i = 0; i < 1800; i++) {
      const a = rnd() * 6.283, e = .05 + rnd() * 1.4;
      stars.push(Math.sin(a) * Math.cos(e) * 800, Math.sin(e) * 800, Math.cos(a) * Math.cos(e) * 800);
    }
    const starGeo = new T.BufferGeometry();
    starGeo.setAttribute('position', new T.Float32BufferAttribute(stars, 3));
    scene.add(new T.Points(starGeo, new T.PointsMaterial({ color: 0xbfd0ff, size: 1.3, sizeAttenuation: false, fog: false })));
    // 月亮：月海用幾塊暗斑，外圈一層淡暈
    const moonCanvas = canvas(256, 256), mg = moonCanvas.getContext('2d');
    mg.fillStyle = '#f4eed6';
    mg.fillRect(0, 0, 256, 256);
    [[92, 84, 34], [128, 106, 26], [150, 76, 20], [84, 134, 28], [168, 128, 16], [118, 172, 12]].forEach(([x, y, r]) => {
      const shade = mg.createRadialGradient(x, y, r * .2, x, y, r);
      shade.addColorStop(0, 'rgba(150,146,134,.55)');
      shade.addColorStop(1, 'rgba(150,146,134,0)');
      mg.fillStyle = shade;
      mg.fillRect(0, 0, 256, 256);
    });
    const moon = add(scene, new T.CircleGeometry(13, 48), new T.MeshBasicMaterial({ map: texture(moonCanvas), fog: false }), 220, 210, -520);
    moon.lookAt(0, 24, 0);
    const halo = sprite(scene, 0x8fa9e0, 92);
    halo.position.set(222, 212, -526);
    halo.material.opacity = .4;

    const plane = new T.PlaneGeometry(760, 760, detail, detail);
    plane.rotateX(-Math.PI / 2);
    const pos = plane.attributes.position, colors = [], c = new T.Color(), dark = new T.Color(0x2c5034), pale = new T.Color(0x66634c);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, height(x, z));
      c.copy(dark).lerp(pale, Math.min(1, Math.max(0, fbm(x * .08, z * .08) * 2.2 - .6)));
      const j = .8 + rnd() * .35;
      colors.push(c.r * j, c.g * j, c.b * j);
    }
    plane.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    plane.computeVertexNormals();
    scene.add(new T.Mesh(plane, new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));

    // 畫面上地面的實際高度（地形是三角網，和 height() 會差一點），人要站在上面
    const cell = 760 / detail;
    const ground = (x, z) => {
      const i = Math.floor((x + 380) / cell), j = Math.floor((z + 380) / cell), u = (x + 380) / cell - i, v = (z + 380) / cell - j;
      const at = (a, b) => height((i + a) * cell - 380, (j + b) * cell - 380);
      return u + v <= 1 ? at(0, 0) + u * (at(1, 0) - at(0, 0)) + v * (at(0, 1) - at(0, 0))
        : at(1, 1) + (1 - u) * (at(0, 1) - at(1, 1)) + (1 - v) * (at(1, 0) - at(1, 1));
    };

    seed = 4242; // 兩端的樹種在同樣位置
    const dummy = new T.Object3D(), trees = [];
    for (let i = 0; i < treeCount; i++) {
      const a = rnd() * 6.283, r = 14 + Math.pow(rnd(), .8) * 230, x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (fbm(x * .035, z * .035) < .42 || keepClear(x, z)) continue;
      trees.push([x, height(x, z), z, .55 + rnd() * .85]);
    }
    const layers = [[2, 3.2, 2.2, 0x21482f], [1.55, 2.8, 3.7, 0x2a5638], [1.05, 2.6, 5.1, 0x336442]].map(([r, h, y, color]) =>
      [new T.InstancedMesh(new T.ConeGeometry(r, h, 9), flat(0xffffff), trees.length), y, new T.Color(color)]);
    layers.push([new T.InstancedMesh(new T.CylinderGeometry(.16, .26, 1.4, 6), flat(0xffffff), trees.length), .5, new T.Color(0x3a2c20)]);
    layers.forEach(([mesh, , color]) => {
      trees.forEach((t, i) => mesh.setColorAt(i, c.copy(color).multiplyScalar(.78 + .5 * hash(t[0], t[2]))));
      scene.add(mesh);
    });
    // hidden(x, z) 為 true 的樹縮成零，讓出救援路線
    function clearTrees(hidden) {
      layers.forEach(([mesh, y]) => {
        trees.forEach((t, i) => {
          dummy.position.set(t[0], t[1] + y * t[3], t[2]);
          dummy.rotation.y = t[3] * 40;
          dummy.scale.setScalar(hidden && hidden(t[0], t[2]) ? 0 : t[3]);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
      });
    }
    clearTrees();

    const wood = flat(0x6a4a2f, .85), black = flat(0x23272d, .55, .45), rubber = flat(0x111316, .8, .2),
      yellow = flat(0xe0a521, .5, .35), steel = flat(0x8b939d, .35, .8), red = flat(0xc0392b, .5, .3);

    const post = (a, y) => V(Math.sin(a) * 4.4, y, Math.cos(a) * 4.4);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * 6.283 + .26, n = a + 6.283 / 12;
      if (Math.cos(a) > .3 || Math.cos(n) > .3) continue;
      rod(scene, post(a, 20.6), post(a, 22), .11, wood);
      rod(scene, post(a, 22), post(n, 22), .09, wood);
    }
    cyl(scene, 4.7, 4.7, .3, wood, 0, 20.45, 0);

    // 探照燈：固定在鐵架上，所有光都掛在燈身上
    const rig = new T.Group();
    rig.position.set(0, -1.12, -2.85);
    camera.add(rig);
    cyl(rig, .4, .33, .72, black, 0, 0, 0).rotation.x = -Math.PI / 2;
    add(rig, new T.TorusGeometry(.41, .05, 12, 40), rubber, 0, 0, -.37);
    add(rig, new T.TorusGeometry(.405, .018, 8, 40), yellow, 0, 0, -.29);
    for (let i = -4; i <= 4; i++) {
      const x = i * .062;
      box(rig, .022, 2 * Math.sqrt(Math.max(.01, .085 - x * x)), .09, rubber, x, 0, .45);
    }
    [-1, 1].forEach(s => {
      rod(rig, V(s * .36, -.06, .2), V(s * .6, -.1, .52), .028, steel);
      rod(rig, V(s * .6, -.28, .52), V(s * .6, .06, .52), .055, rubber);
      rod(rig, V(s * .47, -.48, 0), V(s * .47, 0, 0), .04, yellow);
    });
    rod(rig, V(-.49, -.48, 0), V(.49, -.48, 0), .055, yellow);
    rod(rig, V(0, -.48, 0), V(0, -2.4, 0), .085, black);
    const spot = angle => {
      const s = new T.SpotLight(0xffefc0, 0, 260, angle, .9, 1);
      s.position.z = -.45;
      s.target.position.set(0, -12, -80);
      rig.add(s, s.target);
      return s;
    };
    const spotCore = spot(.16), spotWide = spot(.36);
    const warm = new T.PointLight(0xffc9a0, .7, 4);
    warm.position.set(1.3, -.1, -1.1);
    camera.add(warm);

    const flash = sprite(scene, 0xfff0c0, 8);
    flash.material.depthTest = false;
    const victim = { bearing: 30, x: 0, y: 0, z: 0 };
    const placeVictim = bearing => {
      const a = bearing * Math.PI / 180;
      victim.bearing = bearing;
      victim.x = Math.sin(a) * 70;
      victim.z = -Math.cos(a) * 70;
      victim.y = height(victim.x, victim.z) + 7;
      flash.position.set(victim.x, victim.y, victim.z);
    };
    placeVictim(30);

    const bgOn = new T.Color(0x0c1a34), bgOff = new T.Color(0x02050c);
    let lamp = 1;
    // lit：探照燈開關；回傳目前亮度 0~1
    function updateLight(dt, lit) {
      lamp += ((lit ? 1 : 0) - lamp) * Math.min(1, dt * 10);
      const on = rig.visible ? lamp : 0;
      spotCore.intensity = 6 * on;
      spotWide.intensity = 2.6 * on;
      hemi.intensity = .14 + .42 * lamp;
      moonLight.intensity = .14 + .42 * lamp;
      warm.intensity = .7 * on;
      scene.background.copy(bgOff).lerp(bgOn, lamp);
    }

    return { height, ground, clearTrees, renderer, scene, camera, rig, flash, victim, placeVictim, updateLight };
  };
})(window.N);
