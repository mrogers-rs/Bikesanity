/* BikeSanity: an original bike jump game.
 * Hold GAS to build speed over the hills, launch off the ramp, clear the
 * crevasse and land on the far ramp. Too slow falls in, too fast overshoots.
 */
(() => {
  'use strict';

  // ---------- Screen ----------
  // The game thinks in a 320x180 world; the canvas is rendered at the
  // display's real resolution so shapes stay smooth.
  const W = 320, H = 180;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  let S = 1;
  // On tall screens (phones held upright) the view grows taller than the
  // 320x180 frame: VH is the visible height, FY centres the frame in it, and
  // BZ zooms the world in a little so the bike is bigger.
  let VH = H, FY = 0, OY = 0, BZ = 1, gradsReady = false;
  // Effective world zoom; on tall screens the jump zoom is toned down because
  // the base zoom is already high.
  const ez = z => BZ * (1 + (z - 1) * (BZ > 1 ? 0.45 : 1));

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(320, Math.min(2560, Math.round(rect.width * dpr)));
    const vh = clamp(Math.round(rect.height / rect.width * W), H, 560);
    const ph = Math.round(pw * vh / W);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
      VH = vh;
      FY = (VH - H) * 0.62;
      OY = (VH - H) * 0.5;
      BZ = VH > H + 20 ? Math.min(1.75, 1 + (VH - H) / 220) : 1;
      if (gradsReady) buildGradients();
    }
    S = canvas.width / W;
  }
  window.addEventListener('resize', resize);

  // ---------- World and physics (world pixels, seconds) ----------
  const G = 360;            // gravity
  const ACC = 110;          // acceleration while holding gas
  const COAST = 30;         // slowdown while off the gas
  const BRAKE = 140;        // slowdown after a landing
  const VMAX = 330;         // top speed
  const GROUND = 130;
  const START_X = 40;
  const RAMP_START = 440;
  const RAMP_RUN = 60, RAMP_RISE = 30;
  const SLOPE = RAMP_RISE / RAMP_RUN;
  const THETA = Math.atan(SLOPE);
  const LIP_X = RAMP_START + RAMP_RUN;
  const LIP_Y = GROUND - RAMP_RISE;
  const LAND_RUN = 60;
  const EDGE = 3;
  const PX_PER_FT = 2;
  const MIN_GAP = 40, MAX_GAP = 160;
  const HILL_K1 = Math.PI * 2 / 190, HILL_K2 = Math.PI * 2 / 117;
  const toMph = v => Math.round(Math.abs(v) / 3.3);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

  resize();

  function hillAmp(level) { return Math.min(4.5 + level * 1.1, 10); }

  function makeCourse(gap, level = 1, rand = Math.random) {
    const gapEnd = LIP_X + gap;
    return {
      gap, gapEnd, landEnd: gapEnd + LAND_RUN, sweet: gapEnd + LAND_RUN * 0.4,
      amp: hillAmp(level), p1: rand() * Math.PI * 2, p2: rand() * Math.PI * 2,
    };
  }

  // Gentle rolling hills on the run-up, flat at the start and before the ramp.
  function hill(c, x) {
    const t = smooth(START_X + 20, START_X + 110, x) * (1 - smooth(RAMP_START - 130, RAMP_START - 35, x));
    if (t <= 0) return 0;
    return c.amp * t * (0.6 * Math.sin(x * HILL_K1 + c.p1) + 0.4 * Math.sin(x * HILL_K2 + c.p2));
  }

  // Height of the riding surface at x, or null over the crevasse.
  function surfaceAt(c, x) {
    if (x < RAMP_START) return GROUND - hill(c, x);
    if (x < LIP_X) return GROUND - (x - RAMP_START) * SLOPE;
    if (x < c.gapEnd) return null;
    if (x < c.landEnd) return LIP_Y + (x - c.gapEnd) * SLOPE;
    return GROUND;
  }

  function slopeAt(c, x) {
    const a = surfaceAt(c, x - 0.5), b = surfaceAt(c, x + 0.5);
    return a === null || b === null ? 0 : Math.atan(b - a);
  }

  function newBike() {
    return { x: START_X, y: GROUND, v: 0, vx: 0, vy: 0, ang: 0, air: false, wheel: 0, launchV: 0 };
  }

  // One step on the run-up or launch ramp. Returns 'launch' at the lip.
  function stepRide(c, b, gas, dt) {
    const ang = slopeAt(c, b.x);          // positive = downhill to the right
    let a = gas ? ACC : 0;
    a += G * Math.sin(ang);
    if (!gas && b.v !== 0) a -= COAST * Math.sign(b.v);
    const before = b.v;
    b.v += a * dt;
    if (!gas && Math.abs(ang) < 0.03 && Math.sign(b.v) !== Math.sign(before)) b.v = 0;
    if (b.v > VMAX) b.v = VMAX;
    b.x += b.v * Math.cos(ang) * dt;
    if (b.x < START_X - 30) { b.x = START_X - 30; b.v = 0; }
    if (b.x >= LIP_X) {
      b.x = LIP_X; b.y = LIP_Y;
      b.vx = b.v * Math.cos(THETA);
      b.vy = -b.v * Math.sin(THETA);
      b.launchV = b.v;
      b.air = true;
      b.ang = -THETA;
      return 'launch';
    }
    b.y = surfaceAt(c, b.x);
    b.ang += (ang - b.ang) * Math.min(1, dt * 25);
    b.wheel += b.v * dt;
    return null;
  }

  // One step in the air. Returns null while flying, or an outcome.
  function stepAir(c, b, dt, visual = true) {
    const px = b.x;
    b.vy += G * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (visual) b.ang += (Math.atan2(b.vy, b.vx) * 0.6 - b.ang) * Math.min(1, dt * 6);
    if (px < c.gapEnd && b.x >= c.gapEnd && b.y > LIP_Y + 2) {
      b.x = c.gapEnd - 1;
      return { kind: 'wall', x: b.x };
    }
    const s = surfaceAt(c, b.x);
    if (s === null) return b.y > GROUND + 6 ? { kind: 'fall', x: b.x } : null;
    if (b.y < s) return null;
    b.y = s;
    if (b.x < c.gapEnd + EDGE) return { kind: 'edge', x: b.x };
    if (b.x >= c.landEnd) return { kind: 'over', x: b.x };
    return { kind: 'land', x: b.x };
  }

  function predict(c, b) {
    const t = { ...b };
    for (let i = 0; i < 4000; i++) {
      const r = stepAir(c, t, 1 / 240, false);
      if (r) return r;
    }
    return { kind: 'fall', x: t.x };
  }

  // Run a whole jump with the gas held until releaseX (tests, tuning).
  function simulate(gap, releaseX, level = 1, seed = 1, dt = 1 / 240) {
    let s = seed;
    const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const c = makeCourse(gap, level, rand), b = newBike();
    let still = 0;
    for (let i = 0; i < 40000; i++) {
      if (!b.air) {
        stepRide(c, b, b.x < releaseX, dt);
        still = Math.abs(b.v) < 1 && b.x > START_X + 5 ? still + dt : 0;
        if (still > 1) return { kind: 'stall', x: b.x };
      } else {
        const r = stepAir(c, b, dt, false);
        if (r) { r.launchMph = toMph(b.launchV); return r; }
      }
    }
    return { kind: 'stall', x: b.x };
  }

  // ---------- Bitmap font (5x7, drawn for this game) ----------
  const FONT = {
    A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
    C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
    D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
    E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
    F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
    G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
    H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
    J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
    K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
    L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
    M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
    N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
    O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
    Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
    R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
    S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
    T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
    W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
    X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
    Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
    Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
    0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
    1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
    3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
    4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
    5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
    6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
    7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
    8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
    9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
    '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
    '.': ['.....', '.....', '.....', '.....', '.....', '.....', '..#..'],
    ',': ['.....', '.....', '.....', '.....', '.....', '..#..', '.#...'],
    ':': ['.....', '..#..', '.....', '.....', '.....', '..#..', '.....'],
    '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
    '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
    '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
    '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
    "'": ['..#..', '..#..', '.....', '.....', '.....', '.....', '.....'],
    '*': ['.....', '..#..', '#####', '.###.', '.#.#.', '.....', '.....'],
    ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  };

  function textWidth(str, scale = 1) { return str.length * 6 * scale - scale; }

  function drawText(str, x, y, color, scale = 1, align = 'left', shadow = 'rgba(0,0,0,0.55)') {
    str = String(str).toUpperCase();
    if (align === 'center') x = x - textWidth(str, scale) / 2;
    else if (align === 'right') x = x - textWidth(str, scale);
    if (shadow) drawTextRaw(str, x + scale * 0.7, y + scale * 0.7, shadow, scale);
    drawTextRaw(str, x, y, color, scale);
  }

  function drawTextRaw(str, x, y, color, scale) {
    ctx.fillStyle = color;
    const p = scale + 0.04; // tiny overlap hides seams at fractional sizes
    for (let i = 0; i < str.length; i++) {
      const g = FONT[str[i]] || FONT['?'];
      for (let r = 0; r < 7; r++) {
        const row = g[r];
        for (let col = 0; col < 5; col++) {
          if (row[col] === '#') ctx.fillRect(x + (i * 6 + col) * scale, y + r * scale, p, p);
        }
      }
    }
  }

  // ---------- Sound: a synthesized twin-cylinder motorcycle ----------
  const Sound = {
    ac: null, muted: false,
    // Phones only let audio start inside a tap, and iPhones keep web audio
    // silent while the ring/silent switch is on. unlock() runs on every tap
    // and key press until audio is running: it resumes the audio context,
    // plays a silent blip, and asks the phone to treat the game as media
    // playback so it isn't silenced by the switch.
    unlock() {
      try {
        if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback';
      } catch (e) { /* not supported */ }
      this.init();
      if (!this.ac) return;
      if (this.ac.state !== 'running') this.ac.resume().catch(() => {});
      try {
        const b = this.ac.createBuffer(1, 1, this.ac.sampleRate);
        const src = this.ac.createBufferSource();
        src.buffer = b; src.connect(this.ac.destination); src.start(0);
      } catch (e) { /* ignore */ }
      if (!this.mediaEl) {
        // A looping silent <audio> element moves older iPhones onto the media
        // channel, which ignores the silent switch.
        const rate = 8000, n = 800, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
        const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
        str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt ');
        v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
        v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
        str(36, 'data'); v.setUint32(40, n, true);
        for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
        const el = this.mediaEl = document.createElement('audio');
        el.src = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
        el.loop = true; el.setAttribute('playsinline', ''); el.preload = 'auto';
      }
      if (this.mediaEl.paused) this.mediaEl.play().catch(() => {});
    },
    running() { return !!this.ac && this.ac.state === 'running' && this.mediaEl && !this.mediaEl.paused; },
    init() {
      if (this.ac) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = this.ac = new AC();
      this.master = ac.createGain();
      this.master.gain.value = this.muted ? 0 : 0.6;
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      this.master.connect(comp); comp.connect(ac.destination);

      const noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const nd = noiseBuf.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      this.noiseBuf = noiseBuf;

      // Firing pulses: a rich sawtooth, a sub-octave "lope" and a rasp.
      const mix = ac.createGain();
      const mk = (type, gain) => {
        const o = ac.createOscillator(); o.type = type; o.frequency.value = 30;
        const g = ac.createGain(); g.gain.value = gain;
        o.connect(g); g.connect(mix); o.start(); return o;
      };
      this.o1 = mk('sawtooth', 0.55);
      this.o2 = mk('square', 0.35);
      this.o3 = mk('sawtooth', 0.16);
      // Exhaust noise chopped by the firing frequency
      const nsrc = ac.createBufferSource(); nsrc.buffer = noiseBuf; nsrc.loop = true;
      const nbp = ac.createBiquadFilter(); nbp.type = 'bandpass'; nbp.frequency.value = 900; nbp.Q.value = 0.7;
      this.nam = ac.createGain(); this.nam.gain.value = 0;
      this.amOsc = ac.createOscillator(); this.amOsc.type = 'square'; this.amOsc.frequency.value = 30;
      this.amDepth = ac.createGain(); this.amDepth.gain.value = 0.25;
      this.amOsc.connect(this.amDepth); this.amDepth.connect(this.nam.gain);
      nsrc.connect(nbp); nbp.connect(this.nam); this.nam.connect(mix);
      nsrc.start(); this.amOsc.start();

      const shaper = ac.createWaveShaper();
      const curve = new Float32Array(1024), k = 10;
      for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = (1 + k) * x / (1 + k * Math.abs(x)); }
      shaper.curve = curve; shaper.oversample = '2x';
      this.lp = ac.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = 2.5; this.lp.frequency.value = 400;
      const body = ac.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 110; body.gain.value = 7; body.Q.value = 1;
      this.engGain = ac.createGain(); this.engGain.gain.value = 0;
      mix.connect(shaper); shaper.connect(this.lp); this.lp.connect(body); body.connect(this.engGain); this.engGain.connect(this.master);

      // Wind rush
      const wsrc = ac.createBufferSource(); wsrc.buffer = noiseBuf; wsrc.loop = true; wsrc.playbackRate.value = 0.7;
      const whp = ac.createBiquadFilter(); whp.type = 'bandpass'; whp.frequency.value = 700; whp.Q.value = 0.4;
      this.windGain = ac.createGain(); this.windGain.gain.value = 0;
      wsrc.connect(whp); whp.connect(this.windGain); this.windGain.connect(this.master);
      wsrc.start();
    },
    setMuted(m) {
      this.muted = m;
      if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ac.currentTime, 0.02);
    },
    engine(rpm, throttle, on, pitch, wind) {
      if (!this.ac) return;
      const t = this.ac.currentTime, f = (rpm / 60) * pitch;
      this.o1.frequency.setTargetAtTime(f, t, 0.03);
      this.o2.frequency.setTargetAtTime(f * 0.5, t, 0.03);
      this.o3.frequency.setTargetAtTime(f * 2.02, t, 0.03);
      this.amOsc.frequency.setTargetAtTime(f, t, 0.03);
      this.lp.frequency.setTargetAtTime((220 + throttle * 1500 + rpm * 0.09) * pitch, t, 0.05);
      this.engGain.gain.setTargetAtTime(on ? 0.1 + throttle * 0.2 : 0, t, 0.06);
      this.windGain.gain.setTargetAtTime(wind * 0.14, t, 0.1);
    },
    burst(dur, vol, freq, q = 1, delay = 0) {
      if (!this.ac) return;
      const t = this.ac.currentTime + delay;
      const src = this.ac.createBufferSource(); src.buffer = this.noiseBuf;
      const f = this.ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const g = this.ac.createGain();
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t, Math.random()); src.stop(t + dur + 0.05);
    },
    tone(freq, dur, type = 'square', vol = 0.2, slideTo = null, delay = 0) {
      if (!this.ac) return;
      const t = this.ac.currentTime + delay;
      const o = this.ac.createOscillator(), g = this.ac.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
    },
    pops() { const n = 2 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) this.burst(0.05, 0.5, 300 + Math.random() * 300, 1.5, 0.05 + i * (0.06 + Math.random() * 0.08)); },
    land() { this.burst(0.25, 0.8, 120, 0.8); this.burst(0.12, 0.3, 2500, 1); },
    crash() { this.burst(0.9, 0.9, 400, 0.5); this.burst(0.5, 0.6, 2400, 0.8, 0.05); this.burst(0.3, 0.5, 900, 1, 0.3); },
    fall() { this.tone(700, 1.6, 'sine', 0.12, 90); },
    win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.18, null, i * 0.09)); },
    perfect() { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.18, null, i * 0.07)); },
    over() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.32, 'triangle', 0.2, null, i * 0.22)); },
    start() { [262, 392, 523].forEach((f, i) => this.tone(f, 0.12, 'triangle', 0.18, null, i * 0.08)); },
  };

  // ---------- Input ----------
  let gasHeld = false;
  let gasPressed = false;
  const gasBtn = document.getElementById('gas');
  const muteBtn = document.getElementById('mute');

  const unlockAudio = () => { if (!Sound.running()) Sound.unlock(); };
  for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    window.addEventListener(ev, unlockAudio, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Sound.ac && Sound.ac.state !== 'running') Sound.ac.resume().catch(() => {});
  });

  function gasDown() {
    unlockAudio();
    if (!gasHeld) gasPressed = true;
    gasHeld = true;
    gasBtn.classList.add('down');
  }
  function gasUp() {
    gasHeld = false;
    gasBtn.classList.remove('down');
  }

  const GAS_KEYS = new Set(['Space', 'ArrowUp', 'ArrowRight', 'KeyW', 'KeyD', 'Enter']);
  const typing = e => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON');
  window.addEventListener('keydown', e => {
    if (typing(e)) return;
    if (GAS_KEYS.has(e.code)) { e.preventDefault(); if (!e.repeat) gasDown(); }
    else if (e.code === 'KeyM') toggleMute();
  });
  window.addEventListener('keyup', e => { if (typing(e)) return; if (GAS_KEYS.has(e.code)) { e.preventDefault(); gasUp(); } });
  window.addEventListener('blur', gasUp);

  for (const el of [gasBtn, canvas]) {
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture?.(e.pointerId); gasDown(); });
    el.addEventListener('pointerup', e => { e.preventDefault(); gasUp(); });
    el.addEventListener('pointercancel', gasUp);
    el.addEventListener('lostpointercapture', gasUp);
    el.addEventListener('contextmenu', e => e.preventDefault());
  }

  function toggleMute() {
    Sound.setMuted(!Sound.muted);
    muteBtn.textContent = Sound.muted ? 'SOUND OFF' : 'SOUND ON';
    try { localStorage.setItem('bikesanity.muted', Sound.muted ? '1' : '0'); } catch (e) { /* ignore */ }
  }
  muteBtn.addEventListener('click', e => { e.preventDefault(); toggleMute(); muteBtn.blur(); });
  try {
    if (localStorage.getItem('bikesanity.muted') === '1') { Sound.muted = true; muteBtn.textContent = 'SOUND OFF'; }
  } catch (e) { /* ignore */ }

  // ---------- Game state ----------
  let state = 'title', stateT = 0;
  let level = 1, lives = 3, score = 0, hi = 0;
  let course = makeCourse(MIN_GAP);
  let bike = newBike();
  let rider = null;           // thrown rider during a crash
  let particles = [];
  let banner = null;
  let shake = 0, time = 0, realTime = 0;
  let lastResult = null;
  let timeScale = 1;
  const cam = { x: 210, y: H / 2, z: 1 };
  let gesture = null;         // { kind, t, started, lines }
  let crowdMood = 'idle', crowdT = 0;
  let rpm = 1200, throttle = 0, gear = 1;

  try { hi = parseInt(localStorage.getItem('bikesanity.hi') || '0', 10) || 0; } catch (e) { /* ignore */ }

  function gapForLevel(n) {
    const base = MIN_GAP + (n - 1) * 12 + Math.floor(Math.random() * 11);
    if (base <= MAX_GAP) return base;
    return 120 + Math.floor(Math.random() * (MAX_GAP - 120 + 1));
  }

  function setState(s) { state = s; stateT = 0; }

  function newGame() {
    level = 1; lives = 3; score = 0;
    startLevel(gapForLevel(1));
    Sound.start();
  }

  function startLevel(gap, keepHills) {
    course = keepHills ? { ...course } : makeCourse(gap, level);
    bike = newBike();
    rider = null;
    particles = [];
    gesture = null;
    crowdMood = 'idle';
    cam.x = W / 2 - 20; cam.y = H / 2; cam.z = 1;
    banner = { lines: [[`LEVEL ${level}`, '#ffd23f', 2], [`GAP ${Math.round(gap / PX_PER_FT)} FT`, '#7fe3ff', 1]], t: 2.2 };
    setState('ride');
  }

  function saveHi() {
    if (score > hi) {
      hi = score;
      try { localStorage.setItem('bikesanity.hi', String(hi)); } catch (e) { /* ignore */ }
    }
  }

  function loseLife() {
    lives--;
    if (lives <= 0) {
      saveHi();
      Sound.over();
      if (qualifies(score)) openEntry();
      else setState('over');
    } else {
      startLevel(course.gap, true);
      banner = { lines: [[`${lives} ${lives === 1 ? 'BIKE' : 'BIKES'} LEFT`, '#ff4f9a', 2], [`GAP ${Math.round(course.gap / PX_PER_FT)} FT`, '#7fe3ff', 1]], t: 2.2 };
    }
  }

  function burst(x, y, n, colors, speed = 120, size = 1.2) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * speed;
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.5, life: 0.6 + Math.random() * 0.8, color: colors[i % colors.length], g: true, r: size * (0.5 + Math.random()) });
    }
  }

  function dust(x, y, n, spread = 40) {
    for (let i = 0; i < n; i++) {
      particles.push({ x: x + (Math.random() - 0.5) * 4, y: y - 1, vx: -spread * (0.3 + Math.random()), vy: -8 - Math.random() * 18, life: 0.5 + Math.random() * 0.5, color: 'rgba(214,170,120,0.32)', g: false, r: 1 + Math.random() * 1.5, grow: 3 });
    }
  }

  function crash(kind) {
    setState('crash');
    shake = 0.5;
    Sound.crash();
    burst(bike.x, bike.y - 6, 26, ['#ffd23f', '#ff9a1f', '#e8243c', '#e6e9f2']);
    dust(bike.x, bike.y, 14, 60);
    rider = { x: bike.x, y: bike.y - 8, vx: Math.min(bike.vx * 0.7 + 20, 150), vy: -140, ang: 0, spin: 10 };
    bike.spin = kind === 'over' ? 9 : 6;
    bike.vx = Math.max(bike.vx * 0.6, 40);
    bike.vy = -80;
    lastResult = kind;
    crowdMood = 'gasp'; crowdT = 0;
    banner = {
      lines: kind === 'over'
        ? [['OVERSHOT!', '#ff4f9a', 2], ['TOO MUCH SPEED', '#ffffff', 1]]
        : [['CLIPPED THE EDGE!', '#ff4f9a', 2], ['A LITTLE MORE SPEED', '#ffffff', 1]],
      t: 2.4,
    };
  }

  function fall(kind) {
    setState('fall');
    Sound.fall();
    lastResult = kind;
    crowdMood = 'gasp'; crowdT = 0;
    if (kind === 'wall') {
      shake = 0.3;
      Sound.crash();
      bike.vx = -25;
      bike.vy = 20;
      burst(bike.x, bike.y, 16, ['#bff4ff', '#ffffff', '#7a6a9a']);
    }
    bike.spin = 3;
    banner = { lines: [['TOO SLOW!', '#ff4f9a', 2], ['INTO THE CREVASSE...', '#ffffff', 1]], t: 2.4 };
  }

  function landed() {
    const dist = Math.abs(bike.x - course.sweet);
    const perfect = dist < 4;
    const bonus = perfect ? 500 : Math.max(0, Math.round((300 - dist * 10) / 10) * 10);
    const pts = 100 * level + bonus;
    score += pts;
    saveHi();
    bike.v = Math.hypot(bike.vx, bike.vy) * 0.75;
    bike.air = false;
    shake = 0.18;
    Sound.land();
    if (perfect) Sound.perfect(); else Sound.win();
    dust(bike.x, bike.y, 16, 70);
    lastResult = perfect ? 'perfect' : 'land';
    crowdMood = 'cheer'; crowdT = 0;
    banner = {
      lines: [[perfect ? 'PERFECT LANDING!' : 'CLEARED IT!', perfect ? '#ffd23f' : '#5cff8a', 2], [`+${pts}`, '#ffffff', 1]],
      t: 2.6,
    };
    setState('landed');
  }

  // Mid-air antics depend on how the jump is going to end.
  const GESTURE_LINES = {
    cool: ['NO HANDS!', 'TOO EASY!'],
    happy: ['WHEEEE!', 'HI MOM!'],
    nervous: ['C\'MON...', 'C\'MON C\'MON!'],
    panic: ['UH OH.', 'MOMMY!!'],
    yikes: ['TOO FAST!', 'AAAAAH!'],
  };
  function planGesture() {
    const r = predict(course, bike);
    let kind;
    if (r.kind === 'land') kind = Math.abs(r.x - course.sweet) < 7 ? 'cool' : 'happy';
    else if (r.kind === 'edge') kind = 'nervous';
    else if (r.kind === 'over') kind = 'yikes';
    else kind = 'panic';
    if (r.kind === 'land' && r.x < course.gapEnd + 10) kind = 'nervous';
    gesture = { kind, t: 0, started: false, lines: GESTURE_LINES[kind] };
  }

  // ---------- Global high score board ----------
  const TOP = 10;
  let board = null;
  let myRank = 0;
  const entryForm = document.getElementById('entry');
  const entryInput = document.getElementById('initials');
  const entryError = document.getElementById('entry-error');
  const entrySave = document.getElementById('entry-save');

  async function fetchBoard() {
    try {
      const r = await fetch('api/scores', { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      if (Array.isArray(d.scores)) board = d.scores;
    } catch (e) { /* offline or opened from a file: no global board */ }
  }

  function qualifies(s) {
    return board !== null && s > 0 && (board.length < TOP || s > board[board.length - 1].score);
  }

  function openEntry() {
    gasUp();
    setState('entry');
    myRank = 0;
    document.getElementById('entry-score').textContent = `SCORE ${score}  LEVEL ${level}`;
    entryError.textContent = '';
    entrySave.disabled = false;
    try { entryInput.value = localStorage.getItem('bikesanity.initials') || ''; } catch (e) { entryInput.value = ''; }
    entryForm.hidden = false;
    setTimeout(() => { entryInput.focus(); entryInput.select(); }, 50);
  }

  function closeEntry() {
    entryForm.hidden = true;
    entryInput.blur();
    gasUp();
    setState('over');
  }

  entryInput.addEventListener('input', () => {
    const clean = entryInput.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    if (clean !== entryInput.value) entryInput.value = clean;
    entryError.textContent = '';
  });

  entryForm.addEventListener('submit', async e => {
    e.preventDefault();
    const initials = entryInput.value.toUpperCase();
    if (!/^[A-Z]{3}$/.test(initials)) { entryError.textContent = 'TYPE 3 LETTERS'; return; }
    entrySave.disabled = true;
    entryError.textContent = '';
    try {
      const r = await fetch('api/scores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initials, score, level }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        entryError.textContent = String(d.error || 'COULD NOT SAVE').toUpperCase();
        entrySave.disabled = false;
        return;
      }
      try { localStorage.setItem('bikesanity.initials', initials); } catch (err) { /* ignore */ }
      if (Array.isArray(d.scores)) board = d.scores;
      closeEntry();
      myRank = d.rank || 0;
    } catch (err) {
      entryError.textContent = 'NO CONNECTION. TRY AGAIN.';
      entrySave.disabled = false;
    }
  });
  document.getElementById('entry-skip').addEventListener('click', closeEntry);

  fetchBoard();

  // ---------- Update ----------
  const GEARS = [0, 55, 105, 160, 225, VMAX + 1];

  function updateEngine(realDt) {
    const riding = state === 'ride' || state === 'air' || state === 'landed';
    const wantGas = gasHeld && (state === 'ride' || state === 'air');
    const prevThrottle = throttle;
    throttle += ((wantGas ? 1 : 0) - throttle) * Math.min(1, realDt * 10);
    let target;
    if (state === 'air') {
      target = wantGas ? 9800 : 3000;
    } else {
      const v = Math.abs(bike.v);
      let g = 1;
      while (g < GEARS.length - 1 && v >= GEARS[g]) g++;
      if (g > gear && riding && throttle > 0.5) rpm *= 0.92;
      gear = g;
      const lo = GEARS[g - 1], hiV = GEARS[g];
      target = 1400 + clamp((v - lo) / (hiV - lo), 0, 1) * 7600;
      if (g === 1) target = Math.max(target, wantGas ? 3600 : 1300);
    }
    rpm += (target - rpm) * Math.min(1, realDt * (target > rpm ? 9 : 5));
    rpm += (Math.random() - 0.5) * 40;
    if (prevThrottle > 0.7 && throttle <= 0.7 && !wantGas && rpm > 5200 && riding) Sound.pops();
    const speed = state === 'air' ? Math.hypot(bike.vx, bike.vy) : Math.abs(bike.v);
    const pitch = 0.55 + 0.45 * timeScale;
    Sound.engine(rpm, throttle, riding, pitch, riding ? Math.min(1, speed / VMAX) * (state === 'air' ? 1.3 : 0.6) : 0);
  }

  function update(dt) {
    time += dt;
    stateT += dt;
    if (shake > 0) shake = Math.max(0, shake - dt);
    crowdT += dt;
    const pressed = gasPressed;
    gasPressed = false;

    switch (state) {
      case 'title':
        if (pressed) newGame();
        break;

      case 'ride': {
        const r = stepRide(course, bike, gasHeld, dt);
        if (gasHeld && bike.v > 20 && Math.random() < 0.35) dust(bike.x - 9, bike.y, 1, 30 + bike.v * 0.2);
        if (r === 'launch') { planGesture(); setState('air'); Sound.burst(0.3, 0.25, 1800, 0.6); }
        break;
      }

      case 'air': {
        if (gesture) {
          gesture.t += dt;
          if (!gesture.started && (bike.vy > -35 || stateT > 0.22)) { gesture.started = true; gesture.t = 0; }
        }
        const r = stepAir(course, bike, dt);
        if (r) {
          if (r.kind === 'land') landed();
          else if (r.kind === 'over' || r.kind === 'edge') crash(r.kind);
          else fall(r.kind);
        }
        break;
      }

      case 'landed': {
        const onRamp = bike.x < course.landEnd;
        bike.v = Math.max(0, bike.v + ((onRamp ? G * Math.sin(THETA) * 0.3 : 0) - BRAKE) * dt);
        bike.x += bike.v * (onRamp ? Math.cos(THETA) : 1) * dt;
        bike.y = surfaceAt(course, bike.x) ?? GROUND;
        bike.ang += ((bike.x < course.landEnd ? THETA : 0) - bike.ang) * Math.min(1, dt * 12);
        bike.wheel += bike.v * dt;
        if (bike.v > 30 && Math.random() < 0.4) dust(bike.x - 9, bike.y, 1, 20);
        if (stateT > 2.6) {
          level++;
          startLevel(gapForLevel(level));
        }
        break;
      }

      case 'crash': {
        bike.vy += G * dt;
        bike.x += bike.vx * dt;
        bike.y += bike.vy * dt;
        const s = surfaceAt(course, bike.x) ?? GROUND;
        if (bike.y >= s) {
          bike.y = s;
          bike.vy = -Math.abs(bike.vy) * 0.3;
          bike.vx *= 0.7;
          if (Math.abs(bike.vx) < 8) { bike.vx = 0; bike.spin = 0; }
        }
        bike.ang += (bike.spin || 0) * dt;
        if (rider) {
          rider.vy += G * dt;
          rider.x += rider.vx * dt;
          rider.y += rider.vy * dt;
          rider.ang += rider.spin * dt;
          const rs = surfaceAt(course, rider.x) ?? GROUND;
          if (rider.y >= rs) {
            if (rider.vy > 60) dust(rider.x, rs, 5, 30);
            rider.y = rs; rider.vy = -Math.abs(rider.vy) * 0.35; rider.vx *= 0.6; rider.spin *= 0.5;
          }
        }
        if (stateT > 2.6) loseLife();
        break;
      }

      case 'fall':
        bike.vy += G * dt;
        bike.x += bike.vx * dt;
        bike.y += bike.vy * dt;
        if (bike.x > course.gapEnd - 8) { bike.x = course.gapEnd - 8; bike.vx = -Math.abs(bike.vx) * 0.3; }
        if (bike.x < LIP_X + 8) { bike.x = LIP_X + 8; bike.vx = Math.abs(bike.vx) * 0.3; }
        bike.ang += (bike.spin || 0) * dt;
        if (gesture) gesture.t += dt;
        if (stateT > 2.4) loseLife();
        break;

      case 'entry':
        break;

      case 'over':
        if (pressed && stateT > 1.2) { setState('title'); fetchBoard(); }
        break;
    }

    for (const p of particles) {
      p.life -= dt;
      if (p.g) p.vy += G * 0.6 * dt;
      else { p.vx *= 1 - dt * 2; p.vy *= 1 - dt * 2; }
      if (p.grow) p.r += p.grow * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    particles = particles.filter(p => p.life > 0);
  }

  function updateCamera(realDt) {
    let tx, ty, tz;
    const approaching = state === 'ride' && bike.x > RAMP_START - 70;
    if (state === 'title' || state === 'over' || state === 'entry') {
      tx = LIP_X - 10 + Math.sin(realTime * 0.3) * 60; ty = H / 2; tz = 1;
    } else if (approaching) {
      tz = 1.55; tx = bike.x + 30; ty = Math.max(bike.y - 16, GROUND - 68 / tz);
    } else if (state === 'air') {
      tz = 1.6; tx = bike.x + 20; ty = Math.max(bike.y - 6, GROUND - 68 / tz);
    } else if (state === 'landed') {
      tz = stateT < 0.7 ? 1.6 : 1; tx = bike.x + (tz > 1 ? 10 : 40); ty = tz > 1 ? bike.y - 12 : H / 2;
    } else if (state === 'crash') {
      tz = 1.35; tx = rider ? (bike.x + rider.x) / 2 : bike.x; ty = Math.min(bike.y - 20, H / 2 + 10);
    } else if (state === 'fall') {
      tz = 1.5; tx = (LIP_X + course.gapEnd) / 2; ty = Math.min(bike.y - 10, GROUND + 110);
    } else {
      tz = 1; tx = bike.x + 50; ty = H / 2;
    }
    tx = Math.max(tx, W / 2 / ez(tz) - 20);
    const k = Math.min(1, realDt * (state === 'air' ? 5 : 3.5));
    cam.z += (tz - cam.z) * Math.min(1, realDt * 2.6);
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
  }

  // ---------- Drawing ----------
  function seeded(n) { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }
  const STARS = Array.from({ length: 110 }, (_, i) => ({ x: seeded(i) * 640, y: seeded(i + 99) * 60 - (i % 3) * 70, r: 0.3 + seeded(i + 7) * 0.5 }));
  const MOUNTAINS = Array.from({ length: 33 }, (_, i) => 26 + seeded(i) * 30 + (i % 4 === 0 ? 12 : 0));
  MOUNTAINS[32] = MOUNTAINS[0];
  const HILLS = Array.from({ length: 25 }, (_, i) => 10 + seeded(i + 300) * 16);
  HILLS[24] = HILLS[0];
  const CLOUDS = Array.from({ length: 6 }, (_, i) => ({ x: seeded(i + 50) * 700, y: 22 + seeded(i + 60) * 40, w: 30 + seeded(i + 70) * 40 }));
  const CROWD_COLORS = ['#ff4f9a', '#ffd23f', '#5cff8a', '#7fe3ff', '#ff9a1f', '#c08bff', '#ffffff'];

  let skyGrad = null, sunGlow, groundGrad, crevGrad, vignette;
  function buildGradients() {
    skyGrad = ctx.createLinearGradient(0, 0, 0, GROUND);
    skyGrad.addColorStop(0, '#0c0a2a');
    skyGrad.addColorStop(0.35, '#2c1758');
    skyGrad.addColorStop(0.65, '#8a2f72');
    skyGrad.addColorStop(0.85, '#e0566a');
    skyGrad.addColorStop(1, '#ffad66');
    sunGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, 80);
    sunGlow.addColorStop(0, 'rgba(255,214,140,0.55)');
    sunGlow.addColorStop(0.35, 'rgba(255,140,110,0.22)');
    sunGlow.addColorStop(1, 'rgba(255,120,120,0)');
    groundGrad = ctx.createLinearGradient(0, GROUND - 14, 0, GROUND + 90);
    groundGrad.addColorStop(0, '#e2ad72');
    groundGrad.addColorStop(0.12, '#c48a52');
    groundGrad.addColorStop(0.35, '#8e5a35');
    groundGrad.addColorStop(1, '#3b2216');
    crevGrad = ctx.createLinearGradient(0, GROUND, 0, GROUND + 160);
    crevGrad.addColorStop(0, '#36295c');
    crevGrad.addColorStop(0.4, '#140d2c');
    crevGrad.addColorStop(1, '#020107');
    vignette = ctx.createRadialGradient(W / 2, VH / 2, Math.min(VH, W) * 0.45, W / 2, VH / 2, Math.max(W, VH) * 0.62);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(10,0,25,0.5)');
  }
  buildGradients();
  gradsReady = true;

  function drawBackground() {
    const px = cam.x - 210;
    const bz = 1 + (cam.z - 1) * 0.12;
    ctx.save();
    ctx.translate(0, FY);
    ctx.translate(W / 2, H / 2); ctx.scale(bz, bz); ctx.translate(-W / 2, -H / 2);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-40, -FY - 60, W + 80, GROUND + FY + 100);
    ctx.fillStyle = '#ffffff';
    for (const s of STARS) {
      const x = ((s.x - px * 0.03) % 640 + 640) % 640;
      if (x > W) continue;
      ctx.globalAlpha = 0.4 + 0.4 * Math.sin(realTime * 2 + s.x);
      ctx.beginPath(); ctx.arc(x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    const sx = 240 - px * 0.02, sy = GROUND - 44;
    ctx.save(); ctx.translate(sx, sy); ctx.fillStyle = sunGlow; ctx.fillRect(-80, -80, 160, 160); ctx.restore();
    const sg = ctx.createLinearGradient(0, sy - 22, 0, sy + 22);
    sg.addColorStop(0, '#fff3b0'); sg.addColorStop(0.6, '#ffb36b'); sg.addColorStop(1, '#ff6f91');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(sx, sy, 21, 0, Math.PI * 2); ctx.fill();
    for (const c of CLOUDS) {
      const x = ((c.x - px * 0.08 - realTime * 3) % 760 + 760) % 760 - 60;
      ctx.fillStyle = 'rgba(255,190,200,0.16)';
      ctx.beginPath(); ctx.ellipse(x, c.y, c.w / 2, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x + c.w * 0.15, c.y - 3, c.w / 3.2, 4, 0, 0, Math.PI * 2); ctx.fill();
    }
    drawRidge(MOUNTAINS, 20, 0.12, GROUND - 4, ['#4a2a78', '#7b3f86']);
    drawRidge(HILLS, 26, 0.3, GROUND + 2, ['#2a1650', '#4c2366']);
    const hz = ctx.createLinearGradient(0, GROUND - 30, 0, GROUND + 4);
    hz.addColorStop(0, 'rgba(255,150,130,0)'); hz.addColorStop(1, 'rgba(255,150,130,0.25)');
    ctx.fillStyle = hz; ctx.fillRect(-40, GROUND - 30, W + 80, 34);
    ctx.restore();
  }

  function drawRidge(heights, step, parallax, baseY, colors) {
    const span = (heights.length - 1) * step;
    const off = (((cam.x - 210) * parallax) % span + span) % span;
    const g = ctx.createLinearGradient(0, baseY - 60, 0, baseY);
    g.addColorStop(0, colors[1]); g.addColorStop(1, colors[0]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-40, baseY + 400);
    for (let sx = -40; sx <= W + 40; sx += 2) {
      const wx = ((sx + off) % span + span) % span;
      const i = Math.floor(wx / step), f = (wx % step) / step;
      const fs = f * f * (3 - 2 * f);
      ctx.lineTo(sx, baseY - lerp(heights[i], heights[i + 1], fs));
    }
    ctx.lineTo(W + 40, baseY + 400);
    ctx.closePath();
    ctx.fill();
  }

  function viewRange() {
    const half = W / 2 / (ez(cam.z));
    return [cam.x - half - 10, cam.x + half + 10];
  }

  function groundLine(x) { return x < RAMP_START ? surfaceAt(course, x) : GROUND; }

  function drawGround() {
    const c = course;
    const [v0, v1] = viewRange();
    const bottom = GROUND + 260;
    const a0 = Math.max(-400, v0), a1 = Math.min(LIP_X, v1);
    if (a1 > a0) {
      ctx.fillStyle = groundGrad;
      ctx.beginPath();
      ctx.moveTo(a0, bottom);
      for (let x = a0; x <= a1; x += 2) ctx.lineTo(x, groundLine(x));
      ctx.lineTo(a1, GROUND); ctx.lineTo(a1, bottom); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(90,50,25,0.35)'; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = a0; x <= a1; x += 2) { const y = groundLine(x) + 3; if (x === a0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
      ctx.strokeStyle = '#f3c88f'; ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let x = a0; x <= a1; x += 2) { const y = groundLine(x); if (x === a0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    }
    const b0 = Math.max(c.gapEnd, v0), b1 = v1;
    if (b1 > b0) {
      ctx.fillStyle = groundGrad;
      ctx.fillRect(b0, GROUND, b1 - b0, bottom - GROUND);
      ctx.fillStyle = 'rgba(90,50,25,0.35)'; ctx.fillRect(b0, GROUND + 2, b1 - b0, 2);
      ctx.fillStyle = '#f3c88f'; ctx.fillRect(b0, GROUND - 0.4, b1 - b0, 0.8);
    }
    for (let i = Math.floor(v0 / 9); i < v1 / 9; i++) {
      const x = i * 9 + seeded(i) * 6;
      if (x > LIP_X - 2 && x < c.gapEnd + 2) continue;
      const y = groundLine(x) + 6 + seeded(i + 3) * 30;
      ctx.fillStyle = seeded(i + 5) > 0.5 ? 'rgba(255,220,170,0.25)' : 'rgba(40,20,10,0.3)';
      ctx.beginPath(); ctx.ellipse(x, y, 0.8 + seeded(i + 8), 0.5, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (c.gapEnd > v0 && LIP_X < v1) {
      ctx.fillStyle = crevGrad;
      ctx.fillRect(LIP_X, GROUND, c.gap, bottom - GROUND);
      for (const [x0, dir] of [[LIP_X, 1], [c.gapEnd, -1]]) {
        const wg = ctx.createLinearGradient(x0, 0, x0 + dir * 7, 0);
        wg.addColorStop(0, '#dff8ff'); wg.addColorStop(0.4, '#7cc4e4'); wg.addColorStop(1, 'rgba(60,100,160,0)');
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.moveTo(x0, GROUND);
        for (let y = GROUND; y <= bottom; y += 4) ctx.lineTo(x0 + dir * (2.5 + 2.5 * Math.sin(y * 0.55) + 1.5 * Math.sin(y * 1.7)), y);
        ctx.lineTo(x0, bottom); ctx.closePath(); ctx.fill();
      }
      const fg = ctx.createLinearGradient(0, GROUND + 20, 0, GROUND + 120);
      fg.addColorStop(0, 'rgba(120,160,255,0)'); fg.addColorStop(1, 'rgba(120,160,255,0.08)');
      ctx.fillStyle = fg; ctx.fillRect(LIP_X, GROUND + 20, c.gap, 100);
      drawText(`${Math.round(c.gap / PX_PER_FT)} FT`, LIP_X + c.gap / 2, GROUND + 18, 'rgba(160,230,255,0.85)', 1, 'center', null);
    }
  }

  function drawRamp(x0, x1, rising) {
    const yTop = LIP_Y;
    const top = x => rising ? GROUND - (x - x0) * SLOPE : yTop + (x - x0) * SLOPE;
    const g = ctx.createLinearGradient(0, yTop, 0, GROUND);
    g.addColorStop(0, '#b97a3f'); g.addColorStop(1, '#6e4220');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x0, top(x0)); ctx.lineTo(x1, top(x1));
    ctx.lineTo(x1, GROUND); ctx.lineTo(x0, GROUND); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(60,32,12,0.6)'; ctx.lineWidth = 0.8;
    for (let x = x0 + 8; x < x1 - 2; x += 12) {
      ctx.beginPath(); ctx.moveTo(x, top(x) + 1.5); ctx.lineTo(x, GROUND); ctx.stroke();
      const xe = Math.min(x1, x + 12);
      ctx.beginPath(); ctx.moveTo(x, GROUND); ctx.lineTo(xe, top(xe) + 2); ctx.stroke();
    }
    const bx = rising ? x1 : x0;
    ctx.fillStyle = 'rgba(40,20,8,0.45)';
    ctx.fillRect(rising ? bx - 2 : bx, yTop, 2, GROUND - yTop);
    const n = Math.ceil((x1 - x0) / 3);
    for (let i = 0; i < n; i++) {
      const a = x0 + i * 3, b = Math.min(x1, a + 3);
      ctx.fillStyle = i % 2 ? '#ffd23f' : '#1e1a24';
      ctx.beginPath();
      ctx.moveTo(a, top(a) - 0.2); ctx.lineTo(b, top(b) - 0.2); ctx.lineTo(b, top(b) + 1.6); ctx.lineTo(a, top(a) + 1.6);
      ctx.closePath(); ctx.fill();
    }
  }

  function drawProps() {
    const [v0, v1] = viewRange();
    if (START_X - 16 > v0 - 30 && START_X - 16 < v1 + 30) {
      const fx = START_X - 16;
      ctx.fillStyle = '#d8dbe6'; ctx.fillRect(fx, GROUND - 28, 1.2, 28);
      for (let r = 0; r < 4; r++) for (let q = 0; q < 6; q++) {
        ctx.fillStyle = (r + q) % 2 ? '#15131c' : '#ffffff';
        ctx.fillRect(fx + 1.2 + q * 2, GROUND - 28 + r * 2 + Math.sin(realTime * 4 + q) * 0.4, 2.05, 2.05);
      }
    }
    for (let k = 1; RAMP_START - k * 100 > START_X + 30; k++) {
      const x = RAMP_START - k * 100;
      if (x < v0 - 20 || x > v1 + 20) continue;
      const y = surfaceAt(course, x);
      const label = String(k * 100 / PX_PER_FT), tw = textWidth(label);
      ctx.fillStyle = '#4a4458'; ctx.fillRect(x - 0.5, y - 10, 1, 10);
      ctx.fillStyle = '#ffffff';
      roundRect(x - tw / 2 - 2.5, y - 19.5, tw + 5, 10, 1.5); ctx.fill();
      drawText(label, x - tw / 2, y - 18, '#e8243c', 1, 'left', null);
    }
    const tx = course.sweet, ty = surfaceAt(course, tx);
    ctx.fillStyle = '#e6e9f2'; ctx.fillRect(tx - 0.4, ty - 15, 0.8, 14);
    ctx.fillStyle = '#5cff8a';
    ctx.beginPath(); ctx.moveTo(tx + 0.4, ty - 15); ctx.lineTo(tx + 7 + Math.sin(realTime * 6), ty - 13); ctx.lineTo(tx + 0.4, ty - 11); ctx.closePath(); ctx.fill();
    for (let i = 0; i < 8; i++) {
      const x = course.landEnd + 22 + i * 10 + seeded(i) * 4;
      if (x < v0 - 10 || x > v1 + 10) continue;
      drawFan(x, GROUND, i);
    }
  }

  function drawFan(x, y, i) {
    const col = CROWD_COLORS[i % CROWD_COLORS.length];
    let hop = 0, armUp = false, onHead = false;
    if (crowdMood === 'cheer' && crowdT < 3) { hop = Math.abs(Math.sin(crowdT * 9 + i)) * 3.5; armUp = true; }
    else if (crowdMood === 'gasp' && crowdT < 3) onHead = true;
    else hop = Math.abs(Math.sin(realTime * 2 + i)) * 0.6;
    const by = y - hop;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#2a1e33'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x - 1, by - 4); ctx.lineTo(x - 1.4, by); ctx.moveTo(x + 1, by - 4); ctx.lineTo(x + 1.4, by); ctx.stroke();
    ctx.fillStyle = col;
    roundRect(x - 2.2, by - 10, 4.4, 6.5, 1.8); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.1;
    ctx.beginPath();
    if (armUp) { const w = Math.sin(crowdT * 12 + i) * 1.5; ctx.moveTo(x - 2, by - 9); ctx.lineTo(x - 4 + w, by - 14); ctx.moveTo(x + 2, by - 9); ctx.lineTo(x + 4 - w, by - 14); }
    else if (onHead) { ctx.moveTo(x - 2, by - 9); ctx.lineTo(x - 2.6, by - 13); ctx.moveTo(x + 2, by - 9); ctx.lineTo(x + 2.6, by - 13); }
    else { ctx.moveTo(x - 2, by - 9); ctx.lineTo(x - 2.8, by - 5); ctx.moveTo(x + 2, by - 9); ctx.lineTo(x + 2.8, by - 5); }
    ctx.stroke();
    ctx.fillStyle = '#f0c8a0';
    ctx.beginPath(); ctx.arc(x, by - 12, 1.8, 0, Math.PI * 2); ctx.fill();
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ---------- Rider poses (bike-local coordinates, up is negative y) ----------
  const P = (x, y) => ({ x, y });
  const RIDE = {
    hip: P(-3, -15.5), sh: P(2.5, -24), head: P(5, -28.5),
    elbF: P(3.6, -20.2), handF: P(7.2, -18.6), elbB: P(3, -20), handB: P(6.6, -18.4),
    kneeF: P(3, -12.5), footF: P(-1, -8.5), kneeB: P(2.4, -12.2), footB: P(-1.6, -8.3),
  };

  function posePoints(kind, t) {
    const s = Math.sin, c = Math.cos;
    switch (kind) {
      case 'cool': { // both hands up, waving, feet on the pegs
        const w = s(t * 10) * 1.5;
        return { ...RIDE, sh: P(1.5, -24.5), head: P(3.5, -29.5),
          elbF: P(5, -28), handF: P(6.5 + w, -32.5), elbB: P(0.5, -28), handB: P(-0.5 - w, -32.5) };
      }
      case 'happy': { // one-hand wave to the crowd
        const w = s(t * 14) * 2.2;
        return { ...RIDE, sh: P(2, -24.3), head: P(4.2, -29),
          elbF: P(4.5, -28), handF: P(4 + w, -32.5) };
      }
      case 'nervous': { // leaning hard, legs pedalling the air
        const a = t * 16;
        return { ...RIDE, hip: P(-1.5, -16.5), sh: P(4.5, -22.5), head: P(7.5, -25.5),
          elbF: P(5, -18.5), elbB: P(4.4, -18.3),
          kneeF: P(3 + 2 * c(a), -14 + 2 * s(a)), footF: P(3.5 * c(a), -8.5 + 3 * s(a)),
          kneeB: P(3 - 2 * c(a), -14 - 2 * s(a)), footB: P(-3.5 * c(a), -8.5 - 3 * s(a)) };
      }
      case 'panic': { // let go of everything, windmill arms, kicking legs
        const a = t * 15, b = t * 11;
        const sh = P(0.5, -24.5);
        return { hip: P(-3.5, -16.5), sh, head: P(1.5 + s(t * 20) * 0.6, -29),
          elbF: P(sh.x + 3 * c(a - 0.6), sh.y + 3 * s(a - 0.6)), handF: P(sh.x + 6 * c(a), sh.y + 6 * s(a)),
          elbB: P(sh.x + 3 * c(a + 2.5), sh.y + 3 * s(a + 2.5)), handB: P(sh.x + 6 * c(a + 3.1), sh.y + 6 * s(a + 3.1)),
          kneeF: P(1 + 2 * s(b), -12), footF: P(-1 + 4 * s(b), -6 + 1.5 * c(b)),
          kneeB: P(-2 * s(b), -12.5), footB: P(-2 - 4 * s(b), -6.5 - 1.5 * c(b)) };
      }
      case 'yikes': { // hanging on, body streaming out behind like a flag
        const f = s(t * 22);
        return { hip: P(-7, -20.5), sh: P(1, -23), head: P(4.2, -26.5),
          elbF: P(4.2, -21.5), handF: P(7.2, -18.6), elbB: P(3.8, -21.2), handB: P(6.6, -18.4),
          kneeF: P(-12.5, -21 + f * 0.8), footF: P(-18, -21.5 + f * 1.6), kneeB: P(-12.5, -20 - f * 0.8), footB: P(-18, -19.5 - f * 1.6) };
      }
    }
    return RIDE;
  }

  function blendPose(a, b, k) {
    const out = {};
    for (const key in a) out[key] = P(lerp(a[key].x, b[key].x, k), lerp(a[key].y, b[key].y, k));
    return out;
  }

  function currentPose() {
    if (state === 'crash' || state === 'fall') return posePoints('panic', time);
    if (state === 'air' && gesture && gesture.started) {
      return blendPose(RIDE, posePoints(gesture.kind, gesture.t), smooth(0, 0.18, gesture.t));
    }
    if (state === 'landed' && gesture && stateT < 0.25) {
      return blendPose(posePoints(gesture.kind, gesture.t), RIDE, smooth(0, 0.25, stateT));
    }
    const bob = state === 'ride' ? Math.sin(bike.wheel * 0.35) * Math.min(1, Math.abs(bike.v) / 120) * 0.35 : 0;
    if (!bob) return RIDE;
    const out = {};
    for (const key in RIDE) out[key] = P(RIDE[key].x, RIDE[key].y + (key.startsWith('foot') ? 0 : bob));
    return out;
  }

  function limb(a, b, c2, color, w) {
    ctx.strokeStyle = color; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c2.x, c2.y); ctx.stroke();
  }

  function drawRiderFar(p) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    limb(p.hip, p.kneeB, p.footB, '#141c40', 2.4);
    ctx.fillStyle = '#c9ccd6'; ctx.beginPath(); ctx.arc(p.footB.x, p.footB.y, 1.1, 0, Math.PI * 2); ctx.fill();
    limb(p.sh, p.elbB, p.handB, '#1b8fb8', 1.9);
  }

  function drawRiderNear(p) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    limb(p.hip, p.kneeF, p.footF, '#1f2c66', 2.7);
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(p.footF.x + 0.3, p.footF.y, 1.6, 1.1, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#25c4f5'; ctx.lineWidth = 4.4;
    ctx.beginPath(); ctx.moveTo(p.hip.x, p.hip.y); ctx.lineTo(p.sh.x, p.sh.y); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(lerp(p.hip.x, p.sh.x, 0.25), lerp(p.hip.y, p.sh.y, 0.25)); ctx.lineTo(lerp(p.hip.x, p.sh.x, 0.85), lerp(p.hip.y, p.sh.y, 0.85)); ctx.stroke();
    const hx = p.head.x, hy = p.head.y;
    const hg = ctx.createLinearGradient(hx - 3, hy - 3, hx + 3, hy + 3);
    hg.addColorStop(0, '#ffc266'); hg.addColorStop(1, '#ff6a1f');
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(hx, hy, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1a1830'; ctx.beginPath(); ctx.ellipse(hx + 1.8, hy + 0.2, 1.7, 1.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(160,220,255,0.6)'; ctx.fillRect(hx + 1.2, hy - 0.6, 1.4, 0.5);
    ctx.fillStyle = '#ff6a1f'; ctx.beginPath(); ctx.moveTo(hx + 1.5, hy - 2.6); ctx.lineTo(hx + 5, hy - 1.8); ctx.lineTo(hx + 2.5, hy - 1.2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(hx - 1.2, hy - 1.6, 0.9, 0, Math.PI * 2); ctx.fill();
    limb(p.sh, p.elbF, p.handF, '#25c4f5', 2.1);
    ctx.fillStyle = '#ff3d6e'; ctx.beginPath(); ctx.arc(p.handF.x, p.handF.y, 1.2, 0, Math.PI * 2); ctx.fill();
  }

  function drawWheel(x, y, rot) {
    ctx.fillStyle = '#16161c'; ctx.beginPath(); ctx.arc(x, y, 5.6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#3a3a46'; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.arc(x, y, 5.1, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#c9ced8'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.arc(x, y, 3.9, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(220,225,235,0.7)'; ctx.lineWidth = 0.35;
    for (let i = 0; i < 8; i++) {
      const a = rot + i * Math.PI / 4;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 3.8, y + Math.sin(a) * 3.8); ctx.stroke();
    }
    ctx.fillStyle = '#9aa0ad'; ctx.beginPath(); ctx.arc(x, y, 1, 0, Math.PI * 2); ctx.fill();
  }

  function drawBikeBody(rot) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#3b3d48'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-9, -5.6); ctx.lineTo(-2, -9.5); ctx.stroke();
    drawWheel(-9, -5.6, rot);
    drawWheel(9, -5.6, rot);
    ctx.strokeStyle = '#d9dde6'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(9, -5.6); ctx.lineTo(5.6, -16.5); ctx.stroke();
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(8.2, -8.4); ctx.lineTo(6.6, -13.5); ctx.stroke();
    ctx.fillStyle = '#4a4d5a'; roundRect(-4.5, -11, 7, 5, 1.2); ctx.fill();
    ctx.fillStyle = '#6d7180'; ctx.fillRect(-3.6, -10.2, 5, 0.8); ctx.fillRect(-3.6, -8.7, 5, 0.8);
    ctx.strokeStyle = '#c9ced8'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.quadraticCurveTo(-6, -7.5, -11.5, -12.5); ctx.stroke();
    ctx.fillStyle = '#8d93a2'; roundRect(-13.5, -14.2, 4.2, 2.2, 1); ctx.fill();
    const bg = ctx.createLinearGradient(0, -17, 0, -9);
    bg.addColorStop(0, '#ff4a5e'); bg.addColorStop(1, '#b3122a');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(-6, -13.2); ctx.lineTo(5, -16.2); ctx.lineTo(7.2, -14); ctx.lineTo(3.2, -10.2); ctx.lineTo(-4.5, -10.6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(-1, -14.4); ctx.lineTo(4.4, -15.8); ctx.lineTo(5, -15.2); ctx.lineTo(-0.6, -13.7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1d1d26';
    ctx.beginPath(); ctx.moveTo(-11.5, -14); ctx.lineTo(-1.5, -14.6); ctx.lineTo(-2, -13.2); ctx.lineTo(-10.5, -12.6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ff4a5e';
    ctx.beginPath(); ctx.moveTo(-9, -12.8); ctx.lineTo(-16, -15.2); ctx.lineTo(-15, -13.6); ctx.lineTo(-9, -11.4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(6.5, -12.4); ctx.quadraticCurveTo(11, -13.6, 14.5, -11.6); ctx.lineTo(13.5, -10.9); ctx.quadraticCurveTo(10.5, -12.2, 7, -11.4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(6.4, -15.4, 1.2, 1.9, 0.35, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#26262e'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(5.6, -16.5); ctx.lineTo(6.9, -18.8); ctx.stroke();
  }

  function drawShadow(x, y) {
    const s = surfaceAt(course, x);
    if (s === null) return;
    const h = Math.max(0, s - y);
    const k = Math.max(0.15, 1 - h / 70);
    ctx.fillStyle = `rgba(30,10,30,${0.35 * k})`;
    ctx.beginPath(); ctx.ellipse(x, s + 0.6, 13 * k, 1.8 * k, slopeAt(course, x), 0, Math.PI * 2); ctx.fill();
  }

  function drawBikeAndRider() {
    const pose = currentPose();
    if (state !== 'fall') drawShadow(bike.x, bike.y);
    if (state === 'crash' && rider) drawShadow(rider.x, rider.y);
    const rot = bike.wheel / 5.6;
    ctx.save();
    ctx.translate(bike.x, bike.y);
    ctx.rotate(bike.ang);
    const withRider = state !== 'crash';
    if (withRider) drawRiderFar(pose);
    drawBikeBody(rot);
    if (withRider) drawRiderNear(pose);
    ctx.restore();
    if (state === 'crash' && rider) {
      ctx.save();
      ctx.translate(rider.x, rider.y - 4);
      ctx.rotate(rider.ang);
      ctx.translate(3, 16);
      drawRiderFar(pose);
      drawRiderNear(pose);
      ctx.restore();
    }
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 0.4));
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r || 0.8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function worldToScreen(x, y) {
    return [(x - cam.x) * ez(cam.z) + W / 2, (y - cam.y) * ez(cam.z) + FY + H / 2];
  }

  function drawSpeechBubble() {
    if (!gesture || !gesture.started) return;
    if (!(state === 'air' || (state === 'fall' && stateT < 1.2) || (state === 'landed' && stateT < 0.6))) return;
    const txt = gesture.t < 0.55 ? gesture.lines[0] : gesture.lines[1];
    const [sx, sy] = worldToScreen(bike.x + 4, bike.y - 36);
    const w = textWidth(txt) + 8, h = 13;
    const x = clamp(sx - w / 2, 4, W - w - 4), y = clamp(sy - h, 26, VH - h - 16);
    const tail = clamp(sx, x + 6, x + w - 6);
    const pop = 1 + Math.max(0, 0.15 - (gesture.t % 0.55)) * 1.5;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2); ctx.scale(pop, pop); ctx.translate(-(x + w / 2), -(y + h / 2));
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; roundRect(x + 1, y + 1.5, w, h, 4); ctx.fill();
    ctx.fillStyle = '#ffffff'; roundRect(x, y, w, h, 4); ctx.fill();
    ctx.beginPath(); ctx.moveTo(tail - 3, y + h - 0.5); ctx.lineTo(tail + 1, y + h + 4); ctx.lineTo(tail + 3, y + h - 0.5); ctx.closePath(); ctx.fill();
    const col = { cool: '#1a9c4a', happy: '#1a7fc0', nervous: '#c47a00', panic: '#d8203c', yikes: '#d8203c' }[gesture.kind];
    drawText(txt, x + 4, y + 3, col, 1, 'left', null);
    ctx.restore();
  }

  function pad(n, len) { return String(n).padStart(len, '0'); }

  function panel(x, y, w, h) {
    ctx.fillStyle = 'rgba(12,8,36,0.55)';
    roundRect(x, y, w, h, 3); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 0.5; ctx.stroke();
  }

  function drawHud() {
    panel(3, 3, 44, 19);
    drawText('SCORE', 6, 5, '#ff7ab6');
    drawText(pad(score, 6), 6, 13, '#ffffff');
    panel(W - 47, 3, 44, 19);
    drawText('HI', W - 6, 5, '#ff7ab6', 1, 'right');
    drawText(pad(hi, 6), W - 6, 13, '#ffffff', 1, 'right');
    if (state === 'title') return;
    panel(51, 3, 64, 19);
    drawText(`LVL ${level}`, 55, 5, '#ffd23f');
    drawText(`GAP ${Math.round(course.gap / PX_PER_FT)}FT`, 55, 13, '#7fe3ff');
    panel(119, 3, 150, 19);
    const sp = state === 'air' ? bike.launchV : bike.v;
    drawText(`${pad(toMph(sp), 3)} MPH`, 123, 5, '#ffffff');
    drawText(`GEAR ${gear}`, 123, 13, '#c9b8ff');
    const bw = 70, bx = 175, filled = bw * Math.min(1, Math.abs(sp) / VMAX);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; roundRect(bx, 6, bw, 6, 3); ctx.fill();
    if (filled > 1) {
      const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      g.addColorStop(0, '#5cff8a'); g.addColorStop(0.55, '#ffd23f'); g.addColorStop(1, '#ff4f9a');
      ctx.fillStyle = g; roundRect(bx, 6, Math.max(3, filled), 6, 3); ctx.fill();
    }
    const rk = clamp((rpm - 1000) / 9000, 0, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(bx, 15, bw, 2);
    ctx.fillStyle = rk > 0.85 ? '#ff4f9a' : '#7fe3ff'; ctx.fillRect(bx, 15, bw * rk, 2);
    for (let i = 0; i < Math.max(0, lives); i++) {
      const hx = 252 + i * 5.5, hy = 9;
      ctx.fillStyle = '#ff8a1f'; ctx.beginPath(); ctx.arc(hx, hy, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1a1830'; ctx.fillRect(hx + 0.4, hy - 0.5, 1.6, 1.2);
    }
  }

  function drawBanner() {
    if (!banner) return;
    let y = 40;
    for (const [txt, color, scale] of banner.lines) {
      drawText(txt, W / 2, y, color, scale, 'center');
      y += 7 * scale + 6;
    }
  }

  function drawBoard(y, highlightRank) {
    drawText('WORLD TOP 10', W / 2, y, '#ffd23f', 1, 'center');
    y += 11;
    if (!board || board.length === 0) {
      drawText(board ? 'NO SCORES YET. BE THE FIRST!' : 'BOARD OFFLINE', W / 2, y + 10, '#c9b8ff', 1, 'center');
      return;
    }
    for (let i = 0; i < board.length; i++) {
      const row = board[i], col = i < 5 ? 0 : 1, r = i % 5;
      const x = col === 0 ? 30 : 170;
      const color = i + 1 === highlightRank ? '#5cff8a' : i === 0 ? '#ffd23f' : '#ffffff';
      drawText(`${String(i + 1).padStart(2, ' ')} ${row.initials} ${pad(row.score, 6)}`, x, y + r * 10, color);
    }
  }

  function dim(a) {
    const g = ctx.createLinearGradient(0, -OY, 0, VH - OY);
    g.addColorStop(0, `rgba(12,8,36,${a})`); g.addColorStop(1, `rgba(12,8,36,${a * 0.6})`);
    ctx.fillStyle = g; ctx.fillRect(0, -OY, W, VH);
  }

  function drawTitle() {
    dim(0.5);
    const wob = Math.sin(realTime * 3) * 1.5;
    const showBoard = board !== null && Math.floor(realTime / 6) % 2 === 1;
    const ty = showBoard ? 28 : 36;
    drawText('BIKESANITY', W / 2 + 1.5, ty + wob + 1.5, 'rgba(255,79,154,0.85)', 3, 'center', null);
    drawText('BIKESANITY', W / 2, ty + wob, '#ffd23f', 3, 'center', null);
    if (showBoard) {
      drawBoard(58, 0);
    } else {
      drawText('HOLD GAS TO SPEED UP, FEATHER IT ON THE HILLS', W / 2, 68, '#7fe3ff', 1, 'center');
      drawText('CLEAR THE CREVASSE, LAND ON THE RAMP', W / 2, 78, '#7fe3ff', 1, 'center');
      drawText('TOO SLOW: YOU FALL. TOO FAST: YOU CRASH.', W / 2, 88, '#ffffff', 1, 'center');
    }
    if (Math.floor(realTime * 2) % 2 === 0) drawText('PRESS GAS TO START', W / 2, showBoard ? 122 : 108, '#5cff8a', 1, 'center');
  }

  function drawOver() {
    dim(0.65);
    drawText('GAME OVER', W / 2, 28, '#ff4f9a', 2, 'center');
    drawText(`SCORE ${score}   LEVEL ${level}`, W / 2, 46, '#ffffff', 1, 'center');
    if (board !== null) drawBoard(62, myRank);
    else if (score >= hi && score > 0) drawText('NEW HIGH SCORE!', W / 2, 72, '#5cff8a', 1, 'center');
    if (stateT > 1.2 && Math.floor(realTime * 2) % 2 === 0) drawText('PRESS GAS', W / 2, 130, '#7fe3ff', 1, 'center');
  }

  function draw() {
    ctx.setTransform(S, 0, 0, S, 0, 0);
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake * 10, (Math.random() - 0.5) * shake * 10);
    drawBackground();
    ctx.save();
    ctx.translate(W / 2, FY + H / 2);
    const zz = ez(cam.z);
    ctx.scale(zz, zz);
    ctx.translate(-cam.x, -cam.y);
    drawGround();
    drawRamp(RAMP_START, LIP_X, true);
    drawRamp(course.gapEnd, course.landEnd, false);
    drawProps();
    if (state !== 'title' && state !== 'over' && state !== 'entry') drawBikeAndRider();
    drawParticles();
    ctx.restore();
    ctx.restore();
    const lb = clamp((1 - timeScale) / 0.7, 0, 1) * 12;
    if (lb > 0.2) {
      ctx.fillStyle = '#05030c';
      ctx.fillRect(0, 0, W, lb); ctx.fillRect(0, VH - lb, W, lb);
    }
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, VH);
    drawSpeechBubble();
    drawHud();
    ctx.translate(0, OY);
    if (state === 'title') drawTitle();
    else if (state === 'over' || state === 'entry') drawOver();
    else drawBanner();
  }

  // ---------- Main loop (fixed physics step, scaled for slow motion) ----------
  const homeLink = document.getElementById('home-link');
  // Taps on the link must not count as gas.
  for (const ev of ['pointerdown', 'pointerup']) homeLink.addEventListener(ev, e => e.stopPropagation());
  const STEP = 1 / 240;
  let acc = 0, last = performance.now();
  function frame(now) {
    const realDt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    realTime += realDt;
    if (banner) { banner.t -= realDt; if (banner.t <= 0) banner = null; }
    const slowTarget = state === 'air' ? 0.3 : 1;
    timeScale += (slowTarget - timeScale) * Math.min(1, realDt * (slowTarget < timeScale ? 10 : 6));
    acc += realDt * timeScale;
    while (acc >= STEP) { update(STEP); acc -= STEP; }
    updateEngine(realDt);
    updateCamera(realDt);
    resize();
    draw();
    const onTitle = state === 'title';
    if (homeLink.hidden === onTitle) homeLink.hidden = !onTitle;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Read-only hooks for automated tests.
  window.BikeSanity = {
    simulate, makeCourse, MIN_GAP, MAX_GAP, PX_PER_FT,
    snapshot: () => ({ board, state, level, lives, score, gap: course.gap, x: bike.x, v: bike.v, result: lastResult, timeScale, zoom: cam.z, gesture: gesture && gesture.kind, rpm: Math.round(rpm), gear }),
  };
})();
