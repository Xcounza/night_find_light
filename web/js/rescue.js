// 救援動畫：直升機與地面隊。位置只由「派遣後經過的時間」算出，筆電與手機用同一個時鐘，所以同步
(function (N) {
  const { T, V, flat, add, rod, canvas, texture, sprite } = N;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const ease = x => { x = clamp(x); return x * x * (3 - 2 * x); };
  const mix = (a, b, k) => a + (b - a) * k;

  // 後端每次送狀態都帶已過的毫秒數，這裡只負責兩次之間往前走
  N.rescueClock = {
    base: 0, held: 0, running: false, call: 4, arrive: 14,
    set(r) {
      if (!r) { this.held = this.time(); this.running = false; return; }
      this.call = r.call_ms / 1000;
      this.arrive = r.arrive_ms / 1000;
      this.running = r.running;
      this.held = r.ms / 1000;
      this.base = performance.now() - r.ms;
    },
    time() { return this.running ? (performance.now() - this.base) / 1000 : this.held; }
  };
  N.FINALE = 4.8;    // 按下「收到」後，兩端一起播的收尾秒數

  // 複製帶骨架的模型：骨頭要改指到新的那一份
  function cloneRig(source) {
    const copy = source.clone(true), pairs = new Map();
    const from = [], to = [];
    source.traverse(o => from.push(o));
    copy.traverse(o => to.push(o));
    from.forEach((o, i) => pairs.set(o, to[i]));
    to.forEach((o, i) => {
      if (!o.isSkinnedMesh) return;
      const skeleton = from[i].skeleton;
      o.bind(new T.Skeleton(skeleton.bones.map(b => pairs.get(b)), skeleton.boneInverses), from[i].bindMatrix);
    });
    return copy;
  }

  // self：true 表示這一端就是受困者（手機），不畫受困者本人
  N.createRescue = function (world, { self = false, low = false } = {}) {
    const { scene, victim, ground } = world;
    // 以受困者為原點，+z 朝瞭望台
    const root = new T.Group();
    root.visible = false;
    // 燈另外放在永遠可見的群組：燈數一變，所有材質都要重新編譯，畫面會頓
    const lights = new T.Group();
    scene.add(root, lights);
    let floor = 0, placed = null;
    const p3 = V(0, 0, 0);
    const groundAt = (x, z) => {
      p3.set(x, 0, z).applyAxisAngle(V(0, 1, 0), root.rotation.y).add(root.position);
      return ground(p3.x, p3.z);
    };
    function place() {
      if (placed === victim.bearing) return;
      placed = victim.bearing;
      root.position.set(victim.x, 0, victim.z);
      root.rotation.y = Math.atan2(-victim.x, -victim.z);
      root.updateMatrixWorld();
      lights.position.copy(root.position);
      lights.rotation.y = root.rotation.y;
      floor = ground(victim.x, victim.z);
      if (self) return;
      const a = root.rotation.y, sin = Math.sin(a), cos = Math.cos(a);
      world.clearTrees((x, z) => {
        const dx = x - victim.x, dz = z - victim.z, along = dx * sin + dz * cos, side = Math.abs(dx * cos - dz * sin);
        return along > -9 && along < 48 && side < 8;
      });
    }

    // ---------- 直升機 ----------
    const heli = new T.Group(), body = new T.Group();
    heli.add(body);
    root.add(heli);
    const paint = {
      'Material': flat(0xc23d2a, .45, .25), 'Material.005': flat(0xe9e4d8, .5, .2), 'Material.001': flat(0x2a2f36, .5, .5),
      'Material.004': flat(0x15181c, .6, .2), 'Material.002': flat(0x7f9bb8, .15, .6)
    };
    Object.values(paint).forEach(m => { m.emissive = m.color.clone().multiplyScalar(.13); m.side = T.DoubleSide; });
    let blades = null;
    // 模型讀不到時的簡單替代品
    const spare = add(body, new T.SphereGeometry(1.6, 20, 14), paint.Material, 0, 1.6, 0);
    spare.scale.z = 2;
    new T.GLTFLoader().load('assets/rescue_helicopter/scene.gltf', gltf => {
      gltf.scene.traverse(o => { if (o.isMesh) o.material = paint[o.material.name] || paint.Material; });
      body.remove(spare);
      body.add(gltf.scene);
      blades = new T.AnimationMixer(gltf.scene);
      gltf.animations.forEach(clip => blades.clipAction(clip).play());
      warm();
    }, undefined, () => {});

    // 高速旋翼看起來是一片半透明的盤，帶幾道較亮的殘影
    const discCanvas = canvas(256, 256), dg = discCanvas.getContext('2d');
    dg.translate(128, 128);
    for (let i = 0; i < 90; i++) {
      const near = Math.min(...[0, 1, 2, 3].map(k => { const d = (i / 90 * 4 - k + 4) % 4; return d; }));
      dg.fillStyle = `rgba(190,204,226,${.035 + .14 * Math.max(0, 1 - near * 1.6)})`;
      dg.beginPath();
      dg.moveTo(0, 0);
      dg.arc(0, 0, 124, i / 90 * 6.2832, (i + 1.15) / 90 * 6.2832);
      dg.fill();
    }
    const disc = add(body, new T.CircleGeometry(6.4, 48),
      new T.MeshBasicMaterial({ map: texture(discCanvas), transparent: true, depthWrite: false, side: T.DoubleSide }), 0, 4.02, -1);
    disc.rotation.x = -Math.PI / 2;
    const navRed = sprite(body, 0xff4a3a, 1.3), navGreen = sprite(body, 0x5dffa0, 1.3), strobe = sprite(body, 0xffffff, 2.6);
    navRed.position.set(-1.5, 1.4, 0);
    navGreen.position.set(1.5, 1.4, 0);
    strobe.position.set(0, 3.2, 6.4);
    const lamp = sprite(body, 0xfff3cf, 2.6);
    lamp.position.set(0, .2, -2.6);

    // 直升機探照燈與領隊頭燈共用這一盞，避免中途增減燈數造成卡頓
    const beam = new T.SpotLight(0xfff0cf, 0, 90, .26, .85, 1);
    lights.add(beam, beam.target);
    const poolTexture = lamp.material.map;
    const pool = (size, color, opacity) => {
      const o = new T.Mesh(new T.PlaneGeometry(size, size), new T.MeshBasicMaterial({
        map: poolTexture, color, opacity, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      o.rotation.x = -Math.PI / 2;
      root.add(o);
      return o;
    };
    const spot = pool(15, 0xf3ecdf, .22);

    // 浮塵（光柱裡）與下洗氣流（貼地往外吹）
    const cloud = (count, size, color, opacity) => {
      const g = new T.BufferGeometry(), a = new Float32Array(count * 3);
      g.setAttribute('position', new T.BufferAttribute(a, 3));
      const o = new T.Points(g, new T.PointsMaterial({
        size, color, opacity, map: poolTexture, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false }));
      o.frustumCulled = false;
      o.seeds = Array.from({ length: count }, (_, i) => [(i * .61803) % 1, (i * .7548) % 1, (i * .5698) % 1]);
      root.add(o);
      return o;
    };
    const motes = cloud(low ? 60 : 150, .22, 0xffecc4, .5), wash = cloud(low ? 60 : 170, 1.5, 0xb9a98a, .16);

    const rope = rod(root, V(0, 0, 0), V(0, 1, 0), .035, flat(0xd8c7a0, .8));

    // ---------- 人 ----------
    const cloth = (jacket, helmet) => {
      const tone = { Green: jacket, LightGreen: jacket, Brown: 0x2e3440, Brown2: 0x3a4150, Hair: helmet, Gold: 0xe8c66a, Skin: 0xc99672, Black: 0x15181d, Grey: 0x4a515c };
      return name => {
        const m = flat(tone[name] === undefined ? 0x2a2420 : tone[name], .8, 0);
        m.skinning = true;
        m.emissive = m.color.clone().multiplyScalar(.34);
        return m;
      };
    };
    const people = [];
    function person(jacket, helmet) {
      const holder = new T.Group(), who = { holder, mixer: null, clips: {}, now: '', head: sprite(root, 0xfff0cf, .9), pool: pool(5.5, 0xffe2ae, .3) };
      // 模型載入前先用簡單人形
      who.stub = add(holder, new T.CylinderGeometry(.22, .3, 1.7, 10), flat(jacket, .8), 0, .85, 0);
      who.dress = cloth(jacket, helmet);
      root.add(holder);
      people.push(who);
      return who;
    }
    const team = [[0xe2702a, 0xf0ead8], [0xd9632a, 0xd8432f], [0xe27a34, 0xf0ead8], [0xcf5c28, 0xd8432f]].map(c => person(...c));
    const lost = self ? null : person(0x3f6fa8, 0x3a2a20);
    new T.GLTFLoader().load('assets/adventurer/adventurer.glb', gltf => {
      const box = new T.Box3().setFromObject(gltf.scene), scale = 1.8 / (box.max.y - box.min.y);
      people.forEach(who => {
        const copy = cloneRig(gltf.scene);
        copy.scale.setScalar(scale);
        copy.traverse(o => {
          if (!o.isMesh) return;
          o.frustumCulled = false;
          o.material = who.dress(o.material.name);
        });
        who.holder.remove(who.stub);
        who.holder.add(copy);
        who.mixer = new T.AnimationMixer(copy);
        gltf.animations.forEach(clip => {
          const name = clip.name.split('|').pop();
          if (['Walk', 'Wave', 'Idle_Neutral'].includes(name)) who.clips[name] = who.mixer.clipAction(clip);
        });
      });
      warm();
    }, undefined, () => {});
    function pose(who, name, rate = 1) {
      if (!who.mixer) return;
      if (who.now !== name) {
        const before = who.clips[who.now], next = who.clips[name];
        next.reset().setEffectiveWeight(1).play();
        next.time = people.indexOf(who) * .31;
        if (before) next.crossFadeFrom(before, .35, false);
        who.now = name;
      }
      who.clips[name].timeScale = rate;
    }
    // 站在地上（或吊在 lift 高度）、面向 yaw
    function stand(who, x, z, yaw, light, lift = 0) {
      const y = groundAt(x, z);
      who.holder.visible = true;
      who.holder.position.set(x, y + lift, z);
      who.holder.rotation.y = yaw;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      who.head.visible = who.pool.visible = light > 0;
      who.head.position.set(x + fx * .16, y + lift + 1.72, z + fz * .16);
      who.head.material.opacity = .85 * light;
      who.pool.position.set(x + fx * 3, groundAt(x + fx * 3, z + fz * 3) + .12, z + fz * 3);
      who.pool.material.opacity = .3 * light * clamp(1 - lift / 4);
    }

    const focus = V(0, 0, 0), local = V(0, 0, 0);
    // 兩個模型都讀好後先編譯材質，第一次出現時才不會卡
    const warm = () => { if (out.ready()) world.renderer.compile(scene, world.camera); };
    const ride = V(0, 0, 0);     // 收尾時受困者跟著直升機移動的量
    const out = { focus, ride, medic: V(0, 0, 0), near: 0, lift: 0, walk: 0, ready: () => people.every(w => w.mixer) && !!blades };

    // 直升機航線：從瞭望台後方飛來，減速，停在受困者前方上空
    const HOVER = V(0, 13, 8.5);
    function route(e, finale, to) {
      const k = 1 - Math.pow(1 - clamp(e / 7), 2.4), away = finale > 2.6 ? Math.pow((finale - 2.6) / 2.4, 2) : 0;
      return to.set(mix(-42, HOVER.x, k) + 46 * away, floor + mix(44, HOVER.y, ease(clamp(e / 7) ** 1.15)) + 10 * away, mix(135, HOVER.z, k) - 50 * away);
    }
    const ahead = V(0, 0, 0);

    // e：抵達動畫已播秒數（0＝開始接近）；length：接近總長；finale：按下「收到」後的秒數，-1 表示還沒
    out.update = function (unit, e, length, finale, dt, now) {
      place();
      root.visible = true;
      e = clamp(e, 0, 1e4);
      const byAir = unit === 'heli', f = Math.max(0, finale);
      heli.visible = rope.visible = spot.visible = motes.visible = wash.visible = byAir;
      people.forEach(who => { who.holder.visible = who.head.visible = who.pool.visible = false; });
      out.lift = out.walk = 0;
      if (byAir) {
        const at = route(e, f, heli.position), next = route(e + .12, f + (finale >= 0 ? .12 : 0), ahead);
        const speed = next.distanceTo(at) / .12, hover = clamp(1 - speed / 12);
        const heading = ease((e - 5) / 2) * (f > 2.6 ? 0 : 1);
        const course = Math.atan2(-(next.x - at.x), -(next.z - at.z)), side = -Math.PI / 2 - .35;
        // 飛行時機頭朝前，懸停時轉成側面，兩端都看得到機身
        let turn = side - course;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        if (speed > .4 || !heli.course) heli.course = course;
        heli.rotation.y = f > 2.6 ? side + Math.atan2(Math.sin(course - side), Math.cos(course - side)) * ease((f - 2.6) / 1.2)
          : heli.course + (speed > .4 ? turn : Math.atan2(Math.sin(side - heli.course), Math.cos(side - heli.course))) * heading;
        body.rotation.x = -.012 * Math.min(speed, 22) * (e > 5.4 && f < 2.6 ? -.5 : 1);
        body.rotation.z = Math.sin(now / 900) * .025;
        body.position.y = Math.sin(now / 700) * .18 * hover;
        if (blades) blades.update(dt * 2.2);
        disc.rotation.z += dt * 9;
        strobe.visible = now % 1000 < 120;

        // 吊索：7～10 秒放下隊員，收尾時連受困者一起吊起
        const down = ease((e - 7) / (length - 7.2)), up = ease((f - .5) / 2.3), g = groundAt(HOVER.x, HOVER.z);
        const lift = finale >= 0 ? (at.y + .2 - g) * up : (at.y + .2 - g) * (1 - down);
        const hung = f > 2.7, medic = team[0];
        if (e > 6.6 && !hung) {
          stand(medic, 0, HOVER.z, Math.PI, 1, lift);
          pose(medic, finale < 0 && down > .98 ? 'Wave' : 'Idle_Neutral');
        }
        rope.visible = e > 6.6 && !hung;
        const low2 = g + lift + 1.5, high = at.y + 1;
        rope.position.set(0, (low2 + high) / 2, HOVER.z);
        rope.scale.y = Math.max(.01, high - low2);
        if (lost && !hung) {
          const near = ease(f / .5);
          stand(lost, .5 * near, mix(0, HOVER.z - .5, near), 0, 0, finale >= 0 ? lift : 0);
          pose(lost, finale < 0 ? 'Wave' : 'Idle_Neutral');
        }
        out.lift = finale >= 0 ? lift : 0;

        // 燈照向受困者前方；光落點、光中浮塵、貼地氣流都跟著它
        const reach = ease((e - 3.2) / 2.4), tx = mix(at.x, 0, reach), tz = mix(at.z - 14, 5.5, reach), ty = groundAt(tx, tz);
        const bright = f > 2.6 ? 1 - ease((f - 2.6) / 1) : 1;
        beam.position.set(at.x, at.y + .2, at.z);
        beam.target.position.set(tx, ty, tz);
        beam.intensity = 1.5 * bright;
        spot.position.set(tx, ty + .25, tz);
        spot.material.opacity = .22 * bright * reach;
        lamp.material.opacity = .4 + .6 * bright;
        const mp = motes.geometry.attributes.position, wp = wash.geometry.attributes.position;
        motes.seeds.forEach(([a, b, c2], i) => {
          const k = (b + now / 9000 * (.5 + c2)) % 1, r = k * 3.6 * Math.sqrt(c2), t = a * 6.283 + now / 2600;
          mp.setXYZ(i, mix(at.x, tx, k) + Math.cos(t) * r, mix(at.y, ty, k), mix(at.z, tz, k) + Math.sin(t) * r);
        });
        mp.needsUpdate = true;
        motes.material.opacity = .5 * reach * bright * (self && finale >= 0 ? 0 : 1);
        const force = hover * ease((e - 5) / 1.5) * bright;
        wash.seeds.forEach(([a, b, c2], i) => {
          const k = (b + now / 1500) % 1, r = 2 + k * 13, t = a * 6.283 + k * .5, x = Math.cos(t) * r, z = HOVER.z + Math.sin(t) * r;
          wp.setXYZ(i, x, floor + .3 + c2 * 1.6 * k, z);
        });
        wp.needsUpdate = true;
        wash.material.opacity = .15 * force * (self && finale >= 0 ? 0 : 1);
        out.near = clamp(1.15 - at.length() / 150) * (f > 2.6 ? 1 - .6 * ease((f - 2.6) / 2) : 1);
        local.copy(at).setY(at.y + 1.5);
        out.medic.set(0, g + lift + 1.2, HOVER.z).applyAxisAngle(V(0, 1, 0), root.rotation.y).add(root.position);
        ride.copy(at).sub(HOVER).setY(f > 2.6 ? at.y - HOVER.y - floor : 0).applyAxisAngle(V(0, 1, 0), root.rotation.y).multiplyScalar(f > 2.6 ? 1 : 0);
      } else {
        const k = clamp(e / (length - .4)), walking = k < 1 && e > 0;
        team.forEach((who, i) => {
          const slot = [[-.7, 4.4], [1.1, 5], [-2.3, 5.7], [2.5, 6.3]][i], from = 31 + i * 2.3;
          let z = mix(from, slot[1], k), x = mix(Math.sin(i * 2) * .7, slot[0], ease((k - .55) / .45)) + Math.sin(z * .32) * 1.3 * (1 - k), yaw = Math.PI;
          if (finale >= 0) {
            const go = Math.max(0, f - .7 - i * .12);
            yaw = Math.PI - Math.PI * ease((f - .1 - i * .12) / .8);
            z += go * 1.5;
          }
          stand(who, x, z, yaw, clamp((z - 2.5) / 5 + .25));
          pose(who, finale >= 0 ? 'Walk' : walking ? 'Walk' : i === 0 ? 'Wave' : 'Idle_Neutral', walking ? 1.75 : 1);
        });
        if (lost) {
          stand(lost, .3, Math.max(0, f - .9) * 1.4, 0, 0);
          pose(lost, finale >= 0 ? 'Walk' : 'Wave');
        }
        const lead = team[0].holder.position;
        beam.position.set(lead.x, lead.y + 1.75, lead.z);
        beam.target.position.set(lead.x, lead.y - .3, lead.z + (finale > .7 ? 7 : -7));
        beam.intensity = 1.5;
        out.near = walking || finale > .4 ? clamp(1.1 - lead.z / 38) : 0;
        out.walk = finale >= 0 ? Math.max(0, f - .9) * 1.4 : 0;
        local.copy(lead).setY(lead.y + 1.3);
      }
      people.forEach(who => { if (who.mixer && who.holder.visible) who.mixer.update(dt); });
      focus.copy(local).applyAxisAngle(V(0, 1, 0), root.rotation.y).add(root.position);
      return out;
    };
    out.hide = function () {
      if (!root.visible) return;
      root.visible = false;
      beam.intensity = 0;
      out.near = 0;
    };
    return out;
  };
})(window.N);
