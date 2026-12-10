/* BikeSanity: an original retro bike jump game.
 * Hold GAS to build speed, launch off the ramp, clear the crevasse,
 * and land on the far ramp. Too slow falls in, too fast overshoots.
 */
(() => {
  'use strict';

  // ---------- Screen ----------
  const W = 320, H = 180;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  canvas.width = W;
  canvas.height = H;
  ctx.imageSmoothingEnabled = false;

  // ---------- World and physics (pixels, seconds) ----------
  const G = 360;            // gravity
  const ACC = 110;          // acceleration while holding gas
  const COAST = 30;         // slowdown while off the gas
  const BRAKE = 140;        // slowdown after a landing
  const VMAX = 330;         // top speed
  const GROUND = 130;       // ground height on screen
  const START_X = 40;
  const RAMP_START = 440;
  const RAMP_RUN = 60, RAMP_RISE = 30;
  const SLOPE = RAMP_RISE / RAMP_RUN;
  const THETA = Math.atan(SLOPE);
  const LIP_X = RAMP_START + RAMP_RUN;
  const LIP_Y = GROUND - RAMP_RISE;
  const LAND_RUN = 60;      // horizontal length of the landing ramp
  const EDGE = 3;           // landing this close to the far edge clips it
  const PX_PER_FT = 2;
  const MIN_GAP = 40, MAX_GAP = 160;
  const toMph = v => Math.round(Math.abs(v) / 3.3);

  function makeCourse(gap) {
    const gapEnd = LIP_X + gap;
    return { gap, gapEnd, landEnd: gapEnd + LAND_RUN, sweet: gapEnd + LAND_RUN * 0.4 };
  }

  // Height of the riding surface at x, or null over the crevasse.
  function surfaceAt(c, x) {
    if (x < RAMP_START) return GROUND;
    if (x < LIP_X) return GROUND - (x - RAMP_START) * SLOPE;
    if (x < c.gapEnd) return null;
    if (x < c.landEnd) return LIP_Y + (x - c.gapEnd) * SLOPE;
    return GROUND;
  }

  function newBike() {
    return { x: START_X, y: GROUND, v: 0, vx: 0, vy: 0, ang: 0, air: false, wheel: 0, launchV: 0 };
  }

  // One physics step while the wheels are on the run-up or launch ramp.
  // Returns 'launch' when the bike leaves the lip.
  function stepRide(b, gas, dt) {
    const onRamp = b.x >= RAMP_START;
    let a = gas ? ACC : 0;
    if (onRamp) a -= G * Math.sin(THETA);
    if (!gas && b.v !== 0) a -= COAST * Math.sign(b.v);
    const before = b.v;
    b.v += a * dt;
    if (!gas && !onRamp && Math.sign(b.v) !== Math.sign(before)) b.v = 0;
    if (b.v > VMAX) b.v = VMAX;
    b.x += b.v * (onRamp ? Math.cos(THETA) : 1) * dt;
    if (b.x < START_X - 30) { b.x = START_X - 30; b.v = 0; }
    if (b.x >= LIP_X) {
      b.x = LIP_X; b.y = LIP_Y;
      b.vx = b.v * Math.cos(THETA);
      b.vy = -b.v * Math.sin(THETA);
      b.launchV = b.v;
      b.air = true;
      return 'launch';
    }
    b.y = b.x >= RAMP_START ? GROUND - (b.x - RAMP_START) * SLOPE : GROUND;
    b.ang = b.x >= RAMP_START ? -THETA : 0;
    b.wheel += b.v * dt;
    return null;
  }

  // One physics step in the air. Returns null while flying, or an outcome.
  function stepAir(c, b, dt) {
    const px = b.x;
    b.vy += G * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.ang = Math.atan2(b.vy, b.vx) * 0.7;
    if (px < c.gapEnd && b.x >= c.gapEnd && b.y > LIP_Y + 2) {
      b.x = c.gapEnd - 1;
      return { kind: 'wall', x: b.x };
    }
    const s = surfaceAt(c, b.x);
    if (s === null) {
      return b.y > GROUND + 6 ? { kind: 'fall', x: b.x } : null;
    }
    if (b.y < s) return null;
    b.y = s;
    if (b.x < c.gapEnd + EDGE) return { kind: 'edge', x: b.x };
    if (b.x >= c.landEnd) return { kind: 'over', x: b.x };
    return { kind: 'land', x: b.x };
  }

  // Run a whole jump with the gas held until releaseX. Used by tests and
  // to make sure every level can be cleared.
  function simulate(gap, releaseX, dt = 1 / 240) {
    const c = makeCourse(gap), b = newBike();
    for (let i = 0; i < 20000; i++) {
      if (!b.air) {
        if (stepRide(b, b.x < releaseX, dt) === null && b.v <= 0 && b.x > START_X + 5) {
          return { kind: 'stall', x: b.x };
        }
      } else {
        const r = stepAir(c, b, dt);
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

  function drawText(str, x, y, color, scale = 1, align = 'left', shadow = '#000') {
    str = String(str).toUpperCase();
    if (align === 'center') x = Math.round(x - textWidth(str, scale) / 2);
    else if (align === 'right') x = Math.round(x - textWidth(str, scale));
    if (shadow) drawTextRaw(str, x + scale, y + scale, shadow, scale);
    drawTextRaw(str, x, y, color, scale);
  }

  function drawTextRaw(str, x, y, color, scale) {
    ctx.fillStyle = color;
    for (let i = 0; i < str.length; i++) {
      const g = FONT[str[i]] || FONT['?'];
      for (let r = 0; r < 7; r++) {
        const row = g[r];
        for (let col = 0; col < 5; col++) {
          if (row[col] === '#') ctx.fillRect(x + (i * 6 + col) * scale, y + r * scale, scale, scale);
        }
      }
    }
  }

  // ---------- Sprites (pixel maps drawn for this game) ----------
  const PAL = {
    k: '#111111', g: '#8a8a9a', s: '#d8d8e8', d: '#3a3a4a', r: '#e8243c',
    o: '#ff9a1f', v: '#1a1a40', c: '#3fd0ff', b: '#2050c0', w: '#ffffff', y: '#ffd23f',
  };
  const RIDER_CHARS = 'ovcbw';
  const BODY = [
    '............ooo.........',
    '...........ooooo........',
    '...........ooovvv.......',
    '...........oooo.........',
    '...........ccc..........',
    '..........cccccccc......',
    '..........cbcc....ww....',
    '.........ccbcc....ddd...',
    '.........cccccc...d.....',
    '.....rrrrrrcccrrrrs.....',
    '....rr...dddccdd..s.....',
    '...ss...ddddd.cc..s.....',
    '..ss.....ddd......s.....',
  ];
  const WHEELS = [
    ['..kkkkk..', '.kgggggk.', 'kgg.s.ggk', 'kg..s..gk', 'kgsssssgk', 'kg..s..gk', 'kgg.s.ggk', '.kgggggk.', '..kkkkk..'],
    ['..kkkkk..', '.kgggggk.', 'kgs...sgk', 'kg.s.s.gk', 'kg..s..gk', 'kg.s.s.gk', 'kgs...sgk', '.kgggggk.', '..kkkkk..'],
  ];

  function paint(c2, map, ox, oy, filter) {
    for (let r = 0; r < map.length; r++) {
      for (let col = 0; col < map[r].length; col++) {
        const ch = map[r][col];
        if (ch === '.' || !filter(ch)) continue;
        c2.fillStyle = PAL[ch];
        c2.fillRect(ox + col, oy + r, 1, 1);
      }
    }
  }

  function makeSprite(frame, part) {
    const cv = document.createElement('canvas');
    cv.width = 24; cv.height = 18;
    const c2 = cv.getContext('2d');
    const isRider = ch => RIDER_CHARS.includes(ch);
    if (part !== 'rider') {
      paint(c2, WHEELS[frame], 1, 9, () => true);
      paint(c2, WHEELS[frame], 14, 9, () => true);
    }
    paint(c2, BODY, 0, 0, ch => part === 'all' || (part === 'rider') === isRider(ch));
    return cv;
  }

  const SPR = {
    full: [makeSprite(0, 'all'), makeSprite(1, 'all')],
    bike: makeSprite(0, 'bike'),
    rider: makeSprite(0, 'rider'),
  };

  // ---------- Sound (synthesized, no files) ----------
  const Sound = {
    ac: null, master: null, eng: null, engGain: null, engFilter: null, muted: false,
    init() {
      if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ac = new AC();
      this.master = this.ac.createGain();
      this.master.gain.value = this.muted ? 0 : 0.35;
      this.master.connect(this.ac.destination);
      this.eng = this.ac.createOscillator();
      this.eng.type = 'sawtooth';
      this.eng2 = this.ac.createOscillator();
      this.eng2.type = 'square';
      this.engFilter = this.ac.createBiquadFilter();
      this.engFilter.type = 'lowpass';
      this.engFilter.frequency.value = 600;
      this.engGain = this.ac.createGain();
      this.engGain.gain.value = 0;
      this.eng.connect(this.engFilter);
      this.eng2.connect(this.engFilter);
      this.engFilter.connect(this.engGain);
      this.engGain.connect(this.master);
      this.eng.frequency.value = 40;
      this.eng2.frequency.value = 20;
      this.eng.start();
      this.eng2.start();
    },
    setMuted(m) {
      this.muted = m;
      if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.35, this.ac.currentTime, 0.02);
    },
    engine(speed, gas, on) {
      if (!this.ac) return;
      const t = this.ac.currentTime;
      const f = 38 + Math.abs(speed) * 0.42 + (gas ? 14 : 0);
      this.eng.frequency.setTargetAtTime(f, t, 0.06);
      this.eng2.frequency.setTargetAtTime(f * 0.5, t, 0.06);
      this.engGain.gain.setTargetAtTime(on ? (gas ? 0.22 : 0.1) : 0, t, 0.08);
    },
    tone(freq, dur, type = 'square', vol = 0.3, slideTo = null, delay = 0) {
      if (!this.ac) return;
      const t = this.ac.currentTime + delay;
      const o = this.ac.createOscillator(), gn = this.ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      gn.gain.setValueAtTime(vol, t);
      gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(gn); gn.connect(this.master);
      o.start(t); o.stop(t + dur + 0.02);
    },
    noise(dur, vol = 0.5, cutoff = 900) {
      if (!this.ac) return;
      const t = this.ac.currentTime;
      const len = Math.floor(this.ac.sampleRate * dur);
      const buf = this.ac.createBuffer(1, len, this.ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ac.createBufferSource();
      src.buffer = buf;
      const f = this.ac.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = cutoff;
      const gn = this.ac.createGain();
      gn.gain.setValueAtTime(vol, t);
      gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(gn); gn.connect(this.master);
      src.start(t);
    },
    jump() { this.tone(220, 0.35, 'square', 0.2, 880); },
    land() { this.tone(110, 0.12, 'square', 0.3); this.noise(0.15, 0.3, 500); },
    crash() { this.noise(0.9, 0.7, 1200); this.tone(160, 0.6, 'sawtooth', 0.25, 40); },
    fall() { this.tone(900, 1.4, 'triangle', 0.25, 60); },
    win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, 'square', 0.18, null, i * 0.09)); },
    perfect() { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => this.tone(f, 0.14, 'square', 0.18, null, i * 0.07)); },
    over() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.25, null, i * 0.22)); },
    start() { [262, 392, 523].forEach((f, i) => this.tone(f, 0.12, 'square', 0.2, null, i * 0.08)); },
  };

  // ---------- Input ----------
  let gasHeld = false;
  let gasPressed = false; // edge, consumed by the state machine
  const gasBtn = document.getElementById('gas');
  const muteBtn = document.getElementById('mute');

  function gasDown() {
    Sound.init();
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
  let banner = null;          // { lines: [[text,color,scale]], t }
  let camX = 0, shake = 0, time = 0;
  let lastResult = null;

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

  function startLevel(gap) {
    course = makeCourse(gap);
    bike = newBike();
    rider = null;
    particles = [];
    camX = 0;
    banner = { lines: [[`LEVEL ${level}`, '#ffd23f', 2], [`GAP ${Math.round(gap / PX_PER_FT)} FT`, '#3fd0ff', 1]], t: 2.2 };
    setState('ride');
  }

  function loseLife(reason) {
    lives--;
    if (lives <= 0) {
      if (score > hi) {
        hi = score;
        try { localStorage.setItem('bikesanity.hi', String(hi)); } catch (e) { /* ignore */ }
      }
      Sound.over();
      if (qualifies(score)) openEntry();
      else setState('over');
    } else {
      startLevel(course.gap);
      banner = { lines: [[`${lives} ${lives === 1 ? 'BIKE' : 'BIKES'} LEFT`, '#ff2e88', 2], [`GAP ${Math.round(course.gap / PX_PER_FT)} FT`, '#3fd0ff', 1]], t: 2.2 };
    }
  }

  function burst(x, y, n, colors, speed = 120) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * speed;
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.5, life: 0.6 + Math.random() * 0.8, color: colors[i % colors.length], g: true });
    }
  }

  function crash(kind) {
    setState('crash');
    shake = 0.5;
    Sound.crash();
    burst(bike.x, bike.y - 6, 30, ['#ffd23f', '#ff9a1f', '#e8243c', '#d8d8e8']);
    rider = { x: bike.x, y: bike.y - 10, vx: Math.min(bike.vx * 0.7 + 20, 150), vy: -140, ang: 0, spin: 10 };
    bike.spin = kind === 'over' ? 9 : 6;
    bike.vx = Math.max(bike.vx * 0.6, 40);
    bike.vy = -80;
    lastResult = kind;
    banner = {
      lines: kind === 'over'
        ? [['OVERSHOT!', '#ff2e88', 2], ['TOO MUCH SPEED', '#ffffff', 1]]
        : [['CLIPPED THE EDGE!', '#ff2e88', 2], ['A LITTLE MORE SPEED', '#ffffff', 1]],
      t: 2.4,
    };
  }

  function fall(kind) {
    setState('fall');
    Sound.fall();
    lastResult = kind;
    if (kind === 'wall') {
      shake = 0.3;
      Sound.crash();
      bike.vx = -25;
      bike.vy = 20;
      burst(bike.x, bike.y, 16, ['#9fe8ff', '#ffffff', '#6a5a8a']);
    }
    bike.spin = 4;
    banner = { lines: [['TOO SLOW!', '#ff2e88', 2], ['INTO THE CREVASSE...', '#ffffff', 1]], t: 2.4 };
  }

  function landed() {
    const dist = Math.abs(bike.x - course.sweet);
    const perfect = dist < 4;
    const bonus = perfect ? 500 : Math.max(0, Math.round((300 - dist * 10) / 10) * 10);
    const pts = 100 * level + bonus;
    score += pts;
    if (score > hi) {
      hi = score;
      try { localStorage.setItem('bikesanity.hi', String(hi)); } catch (e) { /* ignore */ }
    }
    bike.v = Math.hypot(bike.vx, bike.vy) * 0.75;
    bike.air = false;
    shake = 0.15;
    Sound.land();
    if (perfect) Sound.perfect(); else Sound.win();
    burst(bike.x, bike.y, 12, ['#c9a46a', '#8a6a3a'], 60);
    lastResult = perfect ? 'perfect' : 'land';
    banner = {
      lines: [[perfect ? 'PERFECT LANDING!' : 'CLEARED IT!', perfect ? '#ffd23f' : '#5cff8a', 2], [`+${pts}`, '#ffffff', 1]],
      t: 2.6,
    };
    setState('landed');
  }

  // ---------- Global high score board ----------
  const TOP = 10;
  let board = null;           // null until the server answers (or if offline)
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
  function update(dt) {
    time += dt;
    stateT += dt;
    if (banner) { banner.t -= dt; if (banner.t <= 0) banner = null; }
    if (shake > 0) shake = Math.max(0, shake - dt);
    const pressed = gasPressed;
    gasPressed = false;

    switch (state) {
      case 'title':
        if (pressed) newGame();
        break;

      case 'ride': {
        const r = stepRide(bike, gasHeld, dt);
        if (gasHeld && Math.random() < 0.5) {
          particles.push({ x: bike.x - 12, y: bike.y - 2, vx: -30 - Math.random() * 30, vy: -10 - Math.random() * 20, life: 0.4, color: '#8a6a4a', g: false });
        }
        if (r === 'launch') { Sound.jump(); setState('air'); }
        break;
      }

      case 'air': {
        const r = stepAir(course, bike, dt);
        if (r) {
          if (r.kind === 'land') landed();
          else if (r.kind === 'over' || r.kind === 'edge') crash(r.kind);
          else fall(r.kind);
        }
        break;
      }

      case 'landed': {
        const s = surfaceAt(course, bike.x);
        const onRamp = bike.x < course.landEnd;
        bike.v = Math.max(0, bike.v + ((onRamp ? G * Math.sin(THETA) * 0.3 : 0) - BRAKE) * dt);
        bike.x += bike.v * (onRamp ? Math.cos(THETA) : 1) * dt;
        bike.y = surfaceAt(course, bike.x) ?? s;
        bike.ang = bike.x < course.landEnd ? THETA : 0;
        bike.wheel += bike.v * dt;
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
          if (rider.y >= rs) { rider.y = rs; rider.vy = -Math.abs(rider.vy) * 0.35; rider.vx *= 0.6; rider.spin *= 0.5; }
        }
        if (stateT > 2.6) loseLife();
        break;
      }

      case 'fall':
        bike.vy += G * dt;
        bike.x += bike.vx * dt;
        bike.y += bike.vy * dt;
        if (bike.x > course.gapEnd - 6) { bike.x = course.gapEnd - 6; bike.vx = -Math.abs(bike.vx) * 0.3; }
        if (bike.x < LIP_X + 6) { bike.x = LIP_X + 6; bike.vx = Math.abs(bike.vx) * 0.3; }
        bike.ang += (bike.spin || 0) * dt;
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
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    particles = particles.filter(p => p.life > 0);

    const riding = state === 'ride' || state === 'air' || state === 'landed';
    Sound.engine(state === 'air' ? bike.launchV * 1.1 : bike.v, gasHeld && state === 'ride', riding);

    // Camera follows the bike but keeps the crevasse in view while airborne.
    let target = bike.x - 110;
    if (state === 'crash' && rider) target = (bike.x + rider.x) / 2 - W / 2;
    if (state === 'title' || state === 'over' || state === 'entry') target = LIP_X - 150 + Math.sin(time * 0.3) * 60;
    target = Math.max(0, Math.min(target, Math.max(course.landEnd + 160, bike.x + 120, rider ? rider.x + 60 : 0) - W));
    camX += (target - camX) * Math.min(1, dt * 6);
  }

  // ---------- Drawing ----------
  const SKY = ['#0b0620', '#140a33', '#1f0d47', '#2e1059', '#46136b', '#6a1773', '#951d74', '#c2256d', '#e8415c', '#ff6b4a'];
  const STARS = Array.from({ length: 60 }, (_, i) => ({ x: (i * 97) % 640, y: (i * 53) % 70, c: i % 3 }));

  function seeded(n) { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }
  const MOUNTAINS = Array.from({ length: 81 }, (_, i) => 30 + seeded(i) * 26 + (i % 5 === 0 ? 10 : 0));
  MOUNTAINS[80] = MOUNTAINS[0];
  const HILLS = Array.from({ length: 41 }, (_, i) => 12 + seeded(i + 300) * 14);
  HILLS[40] = HILLS[0];

  function drawSky() {
    const bandH = Math.ceil(GROUND / SKY.length);
    for (let i = 0; i < SKY.length; i++) {
      ctx.fillStyle = SKY[i];
      ctx.fillRect(0, i * bandH, W, bandH);
    }
    for (const s of STARS) {
      const x = ((s.x - camX * 0.05) % 640 + 640) % 640;
      if (x > W) continue;
      const tw = (Math.floor(time * 2 + s.x) % 7 === 0);
      ctx.fillStyle = s.c === 0 ? '#ffffff' : s.c === 1 ? '#ffd2f0' : '#9fe8ff';
      if (!tw) ctx.fillRect(x, s.y, 1, 1);
    }
    // Striped setting sun, partly behind the mountains
    const sx = 230 - camX * 0.02, sy = GROUND - 62, R = 24;
    for (let y = -R; y <= R; y++) {
      if (y > -6 && ((y + 40) % 4 === 0)) continue;
      const half = Math.floor(Math.sqrt(R * R - y * y));
      ctx.fillStyle = y < -10 ? '#ffe45c' : y < 4 ? '#ffb347' : '#ff6b8a';
      ctx.fillRect(Math.round(sx - half), sy + y, half * 2, 1);
    }
    drawRidge(MOUNTAINS, 8, 0.15, GROUND - 6, '#2b1259');
    drawRidge(HILLS, 16, 0.35, GROUND, '#1a0b3a');
  }

  function drawRidge(heights, step, parallax, baseY, color) {
    const span = (heights.length - 1) * step;
    const off = ((camX * parallax) % span + span) % span;
    ctx.fillStyle = color;
    for (let sx = 0; sx < W; sx++) {
      const wx = (sx + off) % span;
      const i = Math.floor(wx / step), f = (wx % step) / step;
      const h = Math.round(heights[i] * (1 - f) + heights[i + 1] * f);
      ctx.fillRect(sx, baseY - h, 1, h + 1);
    }
  }

  function wx(x) { return Math.round(x - camX); }

  function drawGround() {
    const c = course;
    const segs = [[-100, LIP_X], [c.gapEnd, c.landEnd + 4000]];
    for (const [a, b] of segs) {
      const x0 = Math.max(0, wx(a)), x1 = Math.min(W, wx(b));
      if (x1 <= x0) continue;
      ctx.fillStyle = '#c9a46a'; ctx.fillRect(x0, GROUND, x1 - x0, 2);
      ctx.fillStyle = '#9c7440'; ctx.fillRect(x0, GROUND + 2, x1 - x0, 4);
      ctx.fillStyle = '#6b4a2a'; ctx.fillRect(x0, GROUND + 6, x1 - x0, 10);
      ctx.fillStyle = '#45301e'; ctx.fillRect(x0, GROUND + 16, x1 - x0, H - GROUND - 16);
      ctx.fillStyle = '#7d5a34';
      for (let x = x0 - ((x0 + Math.round(camX)) % 12); x < x1; x += 12) {
        if (x >= x0) ctx.fillRect(x, GROUND + 9 + ((x + Math.round(camX)) % 24 === 0 ? 3 : 0), 2, 1);
      }
    }
    // Crevasse: dark depths with icy walls
    const g0 = wx(LIP_X), g1 = wx(c.gapEnd);
    if (g1 > 0 && g0 < W) {
      const depth = ['#2a1d4a', '#1e1438', '#140d28', '#0b0718', '#050309'];
      for (let i = 0; i < depth.length; i++) {
        ctx.fillStyle = depth[i];
        ctx.fillRect(g0, GROUND + i * 10, g1 - g0, i === depth.length - 1 ? H : 10);
      }
      for (let y = GROUND; y < H; y += 2) {
        const j1 = Math.round(2 + 2 * Math.sin(y * 0.7)), j2 = Math.round(2 + 2 * Math.sin(y * 0.9 + 1));
        ctx.fillStyle = y % 6 === 0 ? '#bff4ff' : '#6fc8e8';
        ctx.fillRect(g0, y, j1, 2);
        ctx.fillRect(g1 - j2, y, j2, 2);
      }
      drawText(`${Math.round(c.gap / PX_PER_FT)} FT`, (g0 + g1) / 2, GROUND + 22, '#3fd0ff', 1, 'center');
    }
  }

  function drawRamp(x0, x1, yTop, rising) {
    // Wooden ramp with hazard stripes on the riding surface
    const a = wx(x0), b = wx(x1);
    if (b < 0 || a > W) return;
    for (let x = a; x < b; x++) {
      const t = (x - a) / (b - a);
      const top = Math.round(rising ? GROUND - t * (GROUND - yTop) : yTop + t * (GROUND - yTop));
      ctx.fillStyle = '#8a5a2b';
      ctx.fillRect(x, top, 1, GROUND - top);
      ctx.fillStyle = ((x + Math.round(camX)) >> 2) % 2 ? '#ffd23f' : '#1a1a1a';
      ctx.fillRect(x, top, 1, 2);
    }
    ctx.fillStyle = '#5e3a17';
    for (let x = a + 6; x < b; x += 10) {
      const t = (x - a) / (b - a);
      const top = Math.round(rising ? GROUND - t * (GROUND - yTop) : yTop + t * (GROUND - yTop));
      ctx.fillRect(x, top + 3, 1, GROUND - top - 3);
    }
  }

  function drawProps() {
    // Start line flag
    const fx = wx(START_X - 14);
    if (fx > -10 && fx < W) {
      ctx.fillStyle = '#d8d8e8'; ctx.fillRect(fx, GROUND - 26, 1, 26);
      for (let r = 0; r < 4; r++) for (let q = 0; q < 6; q++) {
        ctx.fillStyle = (r + q) % 2 ? '#111' : '#fff';
        ctx.fillRect(fx + 1 + q * 2, GROUND - 26 + r * 2, 2, 2);
      }
    }
    // Target pennant marking the sweet spot on the landing ramp
    const tx = wx(course.sweet);
    if (tx > -10 && tx < W) {
      const ty = Math.round(surfaceAt(course, course.sweet));
      ctx.fillStyle = '#d8d8e8'; ctx.fillRect(tx, ty - 14, 1, 12);
      ctx.fillStyle = (Math.floor(time * 4) % 2) ? '#5cff8a' : '#2ecc71';
      ctx.fillRect(tx + 1, ty - 14, 5, 2); ctx.fillRect(tx + 1, ty - 12, 3, 2);
    }
    // Distance-to-ramp boards along the run-up
    for (let k = 1; RAMP_START - k * 100 > START_X + 30; k++) {
      const bx = wx(RAMP_START - k * 100);
      if (bx < -20 || bx > W + 20) continue;
      const label = String(k * 100 / PX_PER_FT), tw = textWidth(label);
      ctx.fillStyle = '#3a3a4a'; ctx.fillRect(bx, GROUND - 10, 1, 10);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(bx - Math.ceil(tw / 2) - 2, GROUND - 19, tw + 4, 10);
      drawText(label, bx - Math.ceil(tw / 2), GROUND - 18, '#e8243c', 1, 'left', null);
    }
  }

  function drawBike() {
    const sprite = state === 'crash' ? SPR.bike : SPR.full[Math.floor(Math.abs(bike.wheel) / 6) % 2];
    ctx.save();
    ctx.translate(wx(bike.x), Math.round(bike.y));
    ctx.rotate(bike.ang);
    ctx.drawImage(sprite, -12, -18);
    ctx.restore();
    if (state === 'crash' && rider) {
      ctx.save();
      ctx.translate(wx(rider.x), Math.round(rider.y) - 6);
      ctx.rotate(rider.ang);
      ctx.drawImage(SPR.rider, -14, -6);
      ctx.restore();
    }
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.fillStyle = p.color;
      ctx.fillRect(wx(p.x), Math.round(p.y), 1, 1);
    }
  }

  function pad(n, len) { return String(n).padStart(len, '0'); }

  function drawHud() {
    ctx.fillStyle = 'rgba(11,6,32,0.75)';
    ctx.fillRect(0, 0, W, 20);
    drawText('SCORE', 4, 2, '#ff2e88');
    drawText(pad(score, 6), 4, 11, '#ffffff');
    drawText('HI', W - 4, 2, '#ff2e88', 1, 'right');
    drawText(pad(hi, 6), W - 4, 11, '#ffffff', 1, 'right');
    if (state !== 'title') {
      drawText(`LVL ${level}`, 70, 2, '#ffd23f');
      drawText(`GAP ${Math.round(course.gap / PX_PER_FT)} FT`, 70, 11, '#3fd0ff');
      // Lives as helmets
      for (let i = 0; i < Math.max(0, lives); i++) {
        const hx = 136 + i * 8;
        ctx.fillStyle = '#ff9a1f'; ctx.fillRect(hx, 4, 5, 4); ctx.fillRect(hx + 1, 3, 3, 1);
        ctx.fillStyle = '#1a1a40'; ctx.fillRect(hx + 3, 5, 2, 2);
      }
      // Speedometer
      const sp = state === 'air' ? bike.launchV : bike.v;
      const mph = toMph(sp);
      drawText(`${pad(mph, 3)} MPH`, 136, 11, '#ffffff');
      const bw = 66, bx = W - 4 - 42 - bw - 8, filled = Math.round(bw * Math.min(1, Math.abs(sp) / VMAX));
      ctx.fillStyle = '#2b1259'; ctx.fillRect(bx, 4, bw, 12);
      for (let i = 0; i < filled; i++) {
        const t = i / bw;
        ctx.fillStyle = t < 0.5 ? '#5cff8a' : t < 0.8 ? '#ffd23f' : '#ff2e88';
        ctx.fillRect(bx + i, 6, 1, 8);
      }
      ctx.fillStyle = '#ffffff'; ctx.fillRect(bx - 1, 4, 1, 12); ctx.fillRect(bx + bw, 4, 1, 12);
    }
  }

  function drawBanner() {
    if (!banner) return;
    let y = 46;
    for (const [txt, color, scale] of banner.lines) {
      drawText(txt, W / 2, y, color, scale, 'center');
      y += 7 * scale + 6;
    }
  }

  function drawBoard(y, highlightRank) {
    drawText('WORLD TOP 10', W / 2, y, '#ffd23f', 1, 'center');
    y += 11;
    if (!board || board.length === 0) {
      drawText(board ? 'NO SCORES YET. BE THE FIRST!' : 'BOARD OFFLINE', W / 2, y + 10, '#a990d6', 1, 'center');
      return;
    }
    for (let i = 0; i < board.length; i++) {
      const row = board[i], col = i < 5 ? 0 : 1, r = i % 5;
      const x = col === 0 ? 30 : 170;
      const color = i + 1 === highlightRank ? '#5cff8a' : i === 0 ? '#ffd23f' : '#ffffff';
      drawText(`${String(i + 1).padStart(2, ' ')} ${row.initials} ${pad(row.score, 6)}`, x, y + r * 10, color);
    }
  }

  function drawTitle() {
    ctx.fillStyle = 'rgba(11,6,32,0.55)';
    ctx.fillRect(0, 20, W, H - 20);
    const wob = Math.round(Math.sin(time * 3) * 2);
    const showBoard = board !== null && Math.floor(time / 6) % 2 === 1;
    const ty = showBoard ? 26 : 34;
    drawText('BIKESANITY', W / 2 + 2, ty + wob + 2, '#2b1259', 3, 'center', null);
    drawText('BIKESANITY', W / 2, ty + wob, '#ffd23f', 3, 'center', '#ff2e88');
    if (showBoard) {
      drawBoard(56, 0);
    } else {
      drawText('HOLD GAS TO BUILD SPEED', W / 2, 66, '#3fd0ff', 1, 'center');
      drawText('CLEAR THE CREVASSE, LAND ON THE RAMP', W / 2, 76, '#3fd0ff', 1, 'center');
      drawText('TOO SLOW: YOU FALL. TOO FAST: YOU CRASH.', W / 2, 86, '#ffffff', 1, 'center');
    }
    if (Math.floor(time * 2) % 2 === 0) drawText('PRESS GAS TO START', W / 2, showBoard ? 120 : 104, '#5cff8a', 1, 'center');
  }

  function drawOver() {
    ctx.fillStyle = 'rgba(11,6,32,0.7)';
    ctx.fillRect(0, 20, W, H - 20);
    drawText('GAME OVER', W / 2, 26, '#ff2e88', 2, 'center');
    drawText(`SCORE ${score}   LEVEL ${level}`, W / 2, 44, '#ffffff', 1, 'center');
    if (board !== null) drawBoard(60, myRank);
    else if (score >= hi && score > 0) drawText('NEW HIGH SCORE!', W / 2, 70, '#5cff8a', 1, 'center');
    if (stateT > 1.2 && Math.floor(time * 2) % 2 === 0) drawText('PRESS GAS', W / 2, 128, '#3fd0ff', 1, 'center');
  }

  function draw() {
    ctx.save();
    if (shake > 0) ctx.translate(Math.round((Math.random() - 0.5) * 6 * shake * 4), Math.round((Math.random() - 0.5) * 6 * shake * 4));
    drawSky();
    drawGround();
    drawRamp(RAMP_START, LIP_X, LIP_Y, true);
    drawRamp(course.gapEnd, course.landEnd, LIP_Y, false);
    drawProps();
    if (state !== 'title' && state !== 'over' && state !== 'entry') drawBike();
    drawParticles();
    ctx.restore();
    drawHud();
    if (state === 'title') drawTitle();
    else if (state === 'over' || state === 'entry') drawOver();
    else drawBanner();
    // Scanlines for a CRT feel
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = 0; y < H; y += 2) ctx.fillRect(0, y, W, 1);
  }

  // ---------- Main loop (fixed physics step) ----------
  const STEP = 1 / 240;
  let acc = 0, last = performance.now();
  function frame(now) {
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (acc >= STEP) { update(STEP); acc -= STEP; }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Read-only hooks for automated tests.
  window.BikeSanity = {
    simulate, makeCourse, MIN_GAP, MAX_GAP, PX_PER_FT,
    snapshot: () => ({ board, state, level, lives, score, gap: course.gap, x: bike.x, v: bike.v, result: lastResult }),
  };
})();
