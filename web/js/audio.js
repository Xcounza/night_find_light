// 全部即時合成。哨音：兩個相近頻率加快速顫動，模擬哨子裡的滾珠
(function (N) {
  let ctx = null, master = null, blowing = null, engine = null, hiss = null, lastStep = 0;
  function noise() {
    if (hiss) return hiss;
    hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return hiss;
  }
  N.audio = {
    volume: .5,
    // 瀏覽器規定要在使用者點擊後才能發聲
    unlock() {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        master = ctx.createGain();
        master.connect(ctx.destination);
      }
      master.gain.value = this.volume;
      if (ctx.state === 'suspended') ctx.resume();
    },
    setVolume(v) { this.volume = v; if (master) master.gain.value = v; },
    whistle(on) {
      if (!ctx) return;
      const now = ctx.currentTime;
      if (on && !blowing) {
        const gain = ctx.createGain(), wobble = ctx.createOscillator(), depth = ctx.createGain();
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(.16, now + .04);
        gain.connect(master);
        wobble.frequency.value = 34;
        depth.gain.value = 90;
        wobble.connect(depth);
        const tones = [2350, 2790].map(f => {
          const o = ctx.createOscillator();
          o.type = 'triangle';
          o.frequency.value = f;
          depth.connect(o.frequency);
          o.connect(gain);
          o.start();
          return o;
        });
        wobble.start();
        blowing = { gain, all: [...tones, wobble] };
      } else if (!on && blowing) {
        const b = blowing;
        blowing = null;
        b.gain.gain.cancelScheduledValues(now);
        b.gain.gain.setValueAtTime(b.gain.gain.value, now);
        b.gain.gain.linearRampToValueAtTime(0, now + .12);
        b.all.forEach(o => o.stop(now + .15));
      }
    },
    // 機械聲：停止、話筒、棋子、蓋章；pitch 越低越沉，delay 是幾秒後響
    tap(pitch, level, delay = 0) {
      if (!ctx) return;
      const at = ctx.currentTime + delay, gain = ctx.createGain(), source = ctx.createBufferSource(), band = ctx.createBiquadFilter(), body = ctx.createOscillator();
      source.buffer = noise();
      band.type = 'bandpass';
      band.frequency.value = pitch * 5;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(level * .5, at + .002);
      gain.gain.exponentialRampToValueAtTime(.0005, at + .13);
      body.frequency.setValueAtTime(pitch, at);
      body.frequency.exponentialRampToValueAtTime(pitch * .6, at + .1);
      source.connect(band); band.connect(gain); body.connect(gain); gain.connect(master);
      source.start(at, Math.random(), .15);
      body.start(at); body.stop(at + .15);
    },
    // 旋翼：低頻噪音以每秒 13 次起伏；level 0 就停掉
    rotor(level) {
      if (!ctx) return;
      if (level <= .01 && !engine) return;
      if (!engine) {
        const source = ctx.createBufferSource(), low = ctx.createBiquadFilter(), chop = ctx.createGain(), beat = ctx.createOscillator(), depth = ctx.createGain(), gain = ctx.createGain();
        source.buffer = noise();
        source.loop = true;
        low.type = 'lowpass';
        chop.gain.value = .5;
        beat.type = 'sawtooth';
        beat.frequency.value = 13;
        depth.gain.value = .45;
        gain.gain.value = 0;
        beat.connect(depth);
        depth.connect(chop.gain);
        source.connect(low); low.connect(chop); chop.connect(gain); gain.connect(master);
        source.start(); beat.start();
        engine = { source, beat, low, gain };
      }
      const now = ctx.currentTime;
      engine.gain.gain.setTargetAtTime(level * .55, now, .15);
      engine.low.frequency.setTargetAtTime(140 + 520 * level, now, .2);   // 越近越清楚
      if (level <= .01) {
        const old = engine;
        engine = null;
        old.source.stop(now + 1);
        old.beat.stop(now + 1);
      }
    },
    // 腳步：踩在碎石上的短噪音；依時間間隔自己決定要不要響
    steps(level) {
      if (!ctx || level <= .02 || ctx.currentTime - lastStep < .27 + Math.random() * .08) return;
      lastStep = ctx.currentTime;
      const source = ctx.createBufferSource(), band = ctx.createBiquadFilter(), gain = ctx.createGain();
      source.buffer = noise();
      band.type = 'bandpass';
      band.frequency.value = 700 + Math.random() * 900;
      gain.gain.setValueAtTime(level * .16, lastStep);
      gain.gain.exponentialRampToValueAtTime(.0005, lastStep + .11);
      source.connect(band); band.connect(gain); gain.connect(master);
      source.start(lastStep, Math.random(), .12);
    }
  };
})(window.N = window.N || {});
