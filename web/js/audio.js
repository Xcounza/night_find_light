// 哨音：兩個相近頻率加快速顫動，模擬哨子裡的滾珠
(function (N) {
  let ctx = null, master = null, blowing = null;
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
    }
  };
})(window.N = window.N || {});
