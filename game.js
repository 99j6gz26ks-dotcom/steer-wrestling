(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants and helpers
  // ---------------------------------------------------------------------------

  var TAU = Math.PI * 2;
  var BEST_KEY = 'steer-wrestling-best-v1';
  var SOUND_KEY = 'steer-wrestling-sound-v1';
  var GAP_START = 300;
  var GAP_MIN = 54;
  var GAP_MAX = 430;
  var GAP_SWEET_MIN = 72;
  var GAP_SWEET_MAX = 142;
  var GAP_ACCEPT_MAX = 175;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOutCubic(t) { var u = 1 - clamp(t, 0, 1); return 1 - u * u * u; }
  function easeInOut(t) { t = clamp(t, 0, 1); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function damp(a, b, rate, dt) { return lerp(a, b, 1 - Math.exp(-rate * dt)); }
  function fmt(t) { return (t === null || t === undefined) ? '—' : Number(t).toFixed(2); }
  function fmtSigned(v) { return (v >= 0 ? '+' : '') + v.toFixed(2); }

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rr(c, x, y, w, h, r) {
    var rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    c.beginPath();
    c.moveTo(x + rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad);
    c.arcTo(x + w, y + h, x, y + h, rad);
    c.arcTo(x, y + h, x, y, rad);
    c.arcTo(x, y, x + w, y, rad);
    c.closePath();
  }

  function limb(c, x0, y0, x1, y1, x2, y2, w, color) {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
  }

  function loadBest() {
    try {
      var v = parseFloat(localStorage.getItem(BEST_KEY));
      return (isFinite(v) && v > 0) ? v : null;
    } catch (e) { return null; }
  }

  function loadSoundPref() {
    try { return localStorage.getItem(SOUND_KEY) !== '0'; } catch (e) { return true; }
  }

  // ---------------------------------------------------------------------------
  // Audio — all sounds are synthesized with Web Audio, no asset files
  // ---------------------------------------------------------------------------

  function RodeoAudio() {
    this.ctx = null;
    this.master = null;
    this.crowdGain = null;
    this.noiseBuffer = null;
    this.enabled = true;
    this.masterLevel = 0.5;
    this.excitement = 0.35;
  }

  RodeoAudio.prototype.ensure = function () {
    if (!this.enabled) return null;
    try {
      if (!this.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.masterLevel;
        this.master.connect(this.ctx.destination);
        this.noiseBuffer = this.makeNoise();
        this.startCrowd();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(function () {});
      }
      return this.ctx;
    } catch (err) {
      this.ctx = null;
      return null;
    }
  };

  RodeoAudio.prototype.makeNoise = function () {
    var len = Math.floor(this.ctx.sampleRate * 2);
    var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  };

  RodeoAudio.prototype.startCrowd = function () {
    if (!this.ctx || !this.noiseBuffer) return;
    try {
      var g = this.ctx.createGain();
      g.gain.value = 0.05;
      g.connect(this.master);
      this.crowdGain = g;

      var src1 = this.ctx.createBufferSource();
      src1.buffer = this.noiseBuffer;
      src1.loop = true;
      var lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      lp.Q.value = 0.4;
      var g1 = this.ctx.createGain();
      g1.gain.value = 0.55;
      src1.connect(lp); lp.connect(g1); g1.connect(g);

      var src2 = this.ctx.createBufferSource();
      src2.buffer = this.noiseBuffer;
      src2.loop = true;
      var bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 760;
      bp.Q.value = 0.65;
      var g2 = this.ctx.createGain();
      g2.gain.value = 0.5;
      src2.connect(bp); bp.connect(g2); g2.connect(g);

      src1.start(0);
      src2.start(0);
      this.applyExcitement();
    } catch (err) { /* audio is optional */ }
  };

  RodeoAudio.prototype.setExcitement = function (v) {
    this.excitement = clamp(v, 0, 1);
    this.applyExcitement();
  };

  RodeoAudio.prototype.applyExcitement = function () {
    if (!this.ctx || !this.crowdGain) return;
    try {
      var target = 0.025 + this.excitement * 0.11;
      this.crowdGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.35);
    } catch (err) {}
  };

  RodeoAudio.prototype.setEnabled = function (on) {
    this.enabled = on;
    if (this.ctx && this.master) {
      try {
        this.master.gain.setTargetAtTime(on ? this.masterLevel : 0.0001, this.ctx.currentTime, 0.04);
      } catch (err) {}
    }
  };

  RodeoAudio.prototype.noiseHit = function (dur, vol, type, freq, q, when, freqEnd) {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    try {
      var t = this.ctx.currentTime + (when || 0);
      var src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      var flt = this.ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.setValueAtTime(freq, t);
      if (freqEnd) flt.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
      flt.Q.value = q || 1;
      var g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(0.025, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      src.start(t);
      src.stop(t + dur + 0.06);
    } catch (err) {}
  };

  RodeoAudio.prototype.tone = function (freq, dur, type, vol, when, slideTo) {
    if (!this.ctx || !this.master) return;
    try {
      var t = this.ctx.currentTime + (when || 0);
      var osc = this.ctx.createOscillator();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      var g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(0.025, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(this.master);
      osc.start(t);
      osc.stop(t + dur + 0.06);
    } catch (err) {}
  };

  RodeoAudio.prototype.beep = function (high) {
    if (!this.ensure()) return;
    this.tone(high ? 880 : 540, 0.13, 'square', 0.06);
  };

  RodeoAudio.prototype.hornGO = function () {
    if (!this.ensure()) return;
    this.tone(185, 0.4, 'sawtooth', 0.1, 0, 250);
  };

  RodeoAudio.prototype.hoof = function (power) {
    if (!this.ctx) return;
    var p = power === undefined ? 0.5 : power;
    this.noiseHit(0.06, 0.07 + 0.05 * p, 'lowpass', 165, 0.8);
    this.tone(88, 0.055, 'sine', 0.06, 0, 56);
  };

  RodeoAudio.prototype.jumpWhoosh = function () {
    if (!this.ensure()) return;
    this.noiseHit(0.26, 0.15, 'bandpass', 340, 1.1, 0, 1500);
  };

  RodeoAudio.prototype.thud = function () {
    if (!this.ensure()) return;
    this.tone(150, 0.24, 'sine', 0.28, 0, 44);
    this.noiseHit(0.15, 0.2, 'lowpass', 300, 0.7);
  };

  RodeoAudio.prototype.weak = function () {
    if (!this.ensure()) return;
    this.noiseHit(0.05, 0.06, 'lowpass', 220, 0.7);
  };

  RodeoAudio.prototype.tug = function (power) {
    if (!this.ensure()) return;
    var p = power === undefined ? 0.5 : power;
    this.tone(92 + p * 40, 0.07, 'triangle', 0.11, 0, 58);
    this.noiseHit(0.07, 0.1, 'lowpass', 260, 0.7);
  };

  RodeoAudio.prototype.cheer = function (intensity) {
    if (!this.ensure()) return;
    var i = Math.max(0.35, intensity === undefined ? 1 : intensity);
    this.noiseHit(1.2 * i, 0.16 * i, 'bandpass', 950, 0.55, 0, 1300);
    this.noiseHit(0.85 * i, 0.11 * i, 'highpass', 620, 0.5, 0.08);
  };

  RodeoAudio.prototype.finish = function () {
    if (!this.ensure()) return;
    this.cheer(1);
    this.cheer(0.7);
    this.thud();
    var notes = [392, 523.25, 659.25, 783.99];
    for (var i = 0; i < notes.length; i++) {
      this.tone(notes[i], 0.16, 'sawtooth', 0.09, i * 0.11);
    }
  };

  // ---------------------------------------------------------------------------
  // DOM
  // ---------------------------------------------------------------------------

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var overlayEl = document.getElementById('overlay');
  var hudEl = document.getElementById('hud');
  var timerEl = document.getElementById('timer');
  var timerWrap = timerEl.parentElement;
  var hudBestEl = document.getElementById('hudBest');
  var hudModeEl = document.getElementById('hudMode');
  var coachEl = document.getElementById('coach');
  var gapMeterEl = document.getElementById('gapMeter');
  var gapHintEl = document.getElementById('gapHint');
  var gapMarkerEl = document.getElementById('gapMarker');
  var wrenchMeterEl = document.getElementById('wrenchMeter');
  var wrenchFillEl = document.getElementById('wrenchFill');
  var wrenchHintEl = document.getElementById('wrenchHint');
  var controlsEl = document.getElementById('controls');
  var btnLeft = document.getElementById('btnLeft');
  var btnRight = document.getElementById('btnRight');
  var leftIcon = document.getElementById('leftIcon');
  var leftLabel = document.getElementById('leftLabel');
  var leftSub = document.getElementById('leftSub');
  var rightIcon = document.getElementById('rightIcon');
  var rightLabel = document.getElementById('rightLabel');
  var rightSub = document.getElementById('rightSub');
  var toastEl = document.getElementById('toast');
  var soundBtn = document.getElementById('soundBtn');

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  var W = 0, H = 0, DPR = 1;
  var S = 0.58, laneY = 0, railY = 0, standTop = 0, roofH = 0, dirtTop = 0;
  var bgCache = null;
  var crowd = [];
  var groundMarks = [];
  var arenaLights = [];
  var dust = [];
  var scrollX = 0;
  var shake = 0;
  var excitement = 0.3;
  var excitementTarget = 0.35;
  var soundEnabled = loadSoundPref();
  var audio = new RodeoAudio();
  audio.enabled = soundEnabled;
  var bestTime = loadBest();
  var lastCoach = '';
  var lastGapHint = '';
  var lastWrenchHint = '';
  var lastTimerText = '';
  var toastTimerId = null;
  var deferredInstallPrompt = null;
  var appInstalled = false;

  var game = {
    phase: 'attract',
    phaseT: 0,
    elapsed: 0,
    countdown: 0,
    countStep: -1,
    goFlash: 0,
    gap: GAP_START,
    horseSpeed: 300,
    steerSpeed: 385,
    gapAtJump: GAP_START,
    jumpQuality: 1,
    horseDrift: 0,
    lastTwist: null,
    wrench: 0,
    tilt: 0,
    tiltTarget: 0,
    tiltHold: 0,
    runSpeed: 0,
    finalTime: 0,
    newBest: false,
    resultsShown: false,
    mode: 'solo',
    player: 1,
    times: [null, null],
    horsePhase: 0,
    steerPhase: 0,
    spur: false,
    dustTimer: 0,
    controlMode: 'none',
    celebration: 0
  };

  function setExcitementTarget(v) {
    var c = clamp(v, 0, 1);
    if (Math.abs(c - excitementTarget) > 0.015) {
      excitementTarget = c;
      audio.setExcitement(c);
    }
  }

  // ---------------------------------------------------------------------------
  // Layout and arena cache
  // ---------------------------------------------------------------------------

  function resize() {
    W = Math.max(280, window.innerWidth || 390);
    H = Math.max(280, window.innerHeight || 844);
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    roofH = Math.max(54, H * 0.14);
    standTop = roofH;
    railY = Math.round(H * 0.535);
    dirtTop = railY + Math.max(22, Math.round(H * 0.036));
    laneY = Math.round(H * 0.775);
    S = clamp(Math.min(W / 860, H / 700), 0.58, 1.15);

    buildArena();
    dust.length = 0;
  }

  function buildCrowd(c, rand) {
    crowd = [];
    var top = standTop + 9;
    var bottom = railY - 14;
    var avail = bottom - top;
    if (avail < 20) return;

    var rowH = clamp(Math.min(W, H) * 0.042, 15, 28);
    var cols, rows, tries = 0;
    while (tries < 18) {
      rows = Math.max(1, Math.floor((avail - rowH * 0.8) / (rowH * 0.9)) + 1);
      cols = Math.max(1, Math.floor(W / (rowH * 0.82)));
      if (rows * cols <= 620) break;
      rowH *= 1.08;
      tries++;
    }

    var palette = ['#c84b31', '#e0a458', '#3a6ea5', '#6a994e', '#b56576', '#d9c5b2', '#8d5a97', '#e76f51', '#2a9d8f', '#f4a261', '#a44a3f', '#5c677d', '#c9a227', '#7b4b94'];
    var skins = ['#f0c09a', '#d39a6a', '#a86b43', '#7a4a2b', '#f5d0b0'];
    var hats = ['#5a3a22', '#2c211a', '#7a4e2b', '#d0b48a', '#3a2a20'];

    var aisleAt = Math.floor(rows * 0.56);
    var stepX = W / cols;
    var y = top + rowH * 0.6;
    var addedRows = 0;

    for (var r = 0; r < rows + 3 && y <= bottom; r++) {
      if (r === aisleAt) y += rowH * 0.55;
      if (y > bottom) break;

      for (var col = 0; col < cols; col++) {
        var x = (col + 0.5) * stepX + (rand() - 0.5) * stepX * 0.42;
        var yy = y + (rand() - 0.5) * rowH * 0.22;
        var color = palette[Math.floor(rand() * palette.length)];
        var fill = 0.86 + (addedRows / Math.max(1, rows)) * 0.2;
        crowd.push({
          x: x,
          y: yy,
          color: color,
          skin: skins[Math.floor(rand() * skins.length)],
          hat: rand() < 0.4,
          hatColor: hats[Math.floor(rand() * hats.length)],
          bw: rowH * 0.27 * fill,
          bh: rowH * 0.33 * fill,
          hr: rowH * 0.19 * fill,
          arms: rand() < 0.3,
          glow: rand() < 0.055,
          phase: rand() * TAU,
          speed: 0.85 + rand() * 1.25,
          amp: rowH * (0.1 + rand() * 0.16)
        });
      }

      y += rowH * 0.9;
      addedRows++;
    }
  }

  function buildArena() {
    bgCache = document.createElement('canvas');
    bgCache.width = canvas.width;
    bgCache.height = canvas.height;
    var c = bgCache.getContext('2d');
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    var rand = rng(Math.round(W * 131 + H * 977 + 17));

    // --- Roof ---
    var roofGrad = c.createLinearGradient(0, 0, 0, roofH);
    roofGrad.addColorStop(0, '#070b13');
    roofGrad.addColorStop(0.55, '#101827');
    roofGrad.addColorStop(1, '#1a2335');
    c.fillStyle = roofGrad;
    c.fillRect(0, 0, W, roofH + 2);

    // Roof trusses
    c.strokeStyle = 'rgba(74, 92, 124, 0.5)';
    c.lineWidth = 2;
    var beam1 = roofH * 0.3;
    var beam2 = roofH * 0.68;
    c.beginPath();
    c.moveTo(0, beam1); c.lineTo(W, beam1);
    c.moveTo(0, beam2); c.lineTo(W, beam2);
    c.stroke();

    var bay = Math.max(74, W / 9);
    c.strokeStyle = 'rgba(54, 70, 98, 0.55)';
    c.lineWidth = 1.6;
    for (var bx = 0; bx <= W + bay; bx += bay) {
      c.beginPath();
      c.moveTo(bx, beam1); c.lineTo(bx + bay * 0.5, beam2);
      c.moveTo(bx + bay, beam1); c.lineTo(bx + bay * 0.5, beam2);
      c.stroke();
    }

    // Hanging championship banners
    var bannerCount = W < 520 ? 4 : 7;
    for (var i = 0; i < bannerCount; i++) {
      var bw = Math.min(46, W / bannerCount * 0.5);
      var bh = roofH * 0.36;
      var bxp = (i + 0.5) * (W / bannerCount);
      c.fillStyle = i % 2 === 0 ? '#8e2c1f' : '#173a5e';
      c.beginPath();
      c.moveTo(bxp - bw / 2, 4);
      c.lineTo(bxp + bw / 2, 4);
      c.lineTo(bxp + bw / 2, bh);
      c.lineTo(bxp, bh - 8);
      c.lineTo(bxp - bw / 2, bh);
      c.closePath();
      c.fill();
      c.fillStyle = 'rgba(255, 220, 150, 0.35)';
      c.fillRect(bxp - bw / 2 + 3, 8, bw - 6, 2);
    }

    // Light fixtures
    arenaLights = [];
    var lightCount = W < 520 ? 3 : 5;
    for (var li = 0; li < lightCount; li++) {
      var lx = (li + 0.5) * (W / lightCount);
      var ly = roofH * 0.78;
      arenaLights.push({ x: lx, y: ly });
      var glow = c.createRadialGradient(lx, ly, 1, lx, ly, 30);
      glow.addColorStop(0, 'rgba(255, 240, 200, 0.95)');
      glow.addColorStop(0.25, 'rgba(255, 212, 130, 0.55)');
      glow.addColorStop(1, 'rgba(255, 190, 90, 0)');
      c.fillStyle = glow;
      c.beginPath(); c.arc(lx, ly, 30, 0, TAU); c.fill();
      c.fillStyle = '#fff5d9';
      c.beginPath(); c.arc(lx, ly, 4.5, 0, TAU); c.fill();
      c.fillStyle = '#1a1f2b';
      rr(c, lx - 11, ly - 15, 22, 9, 3);
      c.fill();
    }

    // --- Stands base ---
    var standGrad = c.createLinearGradient(0, standTop, 0, railY);
    standGrad.addColorStop(0, '#0c1220');
    standGrad.addColorStop(0.6, '#121b2c');
    standGrad.addColorStop(1, '#192338');
    c.fillStyle = standGrad;
    c.fillRect(0, standTop, W, railY - standTop + 2);

    // Aisle bands
    c.fillStyle = 'rgba(4, 7, 13, 0.55)';
    c.fillRect(0, standTop, W, 5);
    c.fillStyle = 'rgba(255, 190, 100, 0.16)';
    c.fillRect(0, railY - 10, W, 4);

    // Crowd
    buildCrowd(c, rand);
    c.save();
    for (var ci = 0; ci < crowd.length; ci++) {
      var f = crowd[ci];
      c.fillStyle = f.color;
      c.beginPath();
      c.ellipse(f.x, f.y + f.bh * 0.4, f.bw, f.bh, 0, 0, TAU);
      c.fill();
      c.fillStyle = f.skin;
      c.beginPath();
      c.arc(f.x, f.y - f.hr * 0.65, f.hr, 0, TAU);
      c.fill();
      if (f.hat) {
        c.fillStyle = f.hatColor;
        c.fillRect(f.x - f.hr * 1.55, f.y - f.hr * 1.15, f.hr * 3.1, f.hr * 0.48);
        c.fillRect(f.x - f.hr * 0.8, f.y - f.hr * 1.85, f.hr * 1.6, f.hr * 0.85);
      }
      if (f.glow) {
        c.fillStyle = 'rgba(255, 240, 200, 0.55)';
        c.fillRect(f.x + f.hr * 1.2, f.y - f.hr * 0.1, Math.max(1.5, f.hr * 0.5), Math.max(2, f.hr * 0.85));
      }
    }
    c.restore();

    // Upper fascia with a little marquee lettering
    c.fillStyle = '#0a0f19';
    c.fillRect(0, railY - 12, W, 12);
    c.fillStyle = '#e0a247';
    c.fillRect(0, railY - 12, W, 2);
    c.font = '900 ' + clamp(W * 0.017, 8, 13) + 'px Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    var signWords = W < 520 ? ['LONGHORN DAYS', 'RODEO'] : ['LONGHORN DAYS', 'STEER WRESTLING', 'CHAMPIONSHIP', 'RODEO'];
    for (var si = 0; si < signWords.length; si++) {
      var sx = (si + 0.5) * (W / signWords.length);
      c.fillStyle = 'rgba(255, 214, 140, 0.62)';
      c.fillText(signWords[si], sx, railY - 22);
    }

    // Back wall timber + sponsor boards
    c.fillStyle = '#1d140e';
    c.fillRect(0, railY, W, dirtTop - railY + 2);
    var adCount = W < 520 ? 2 : 4;
    var adWords = ['RODEO', 'LONGHORN', 'DIRT & IRON', 'BULLDOGGER'];
    for (var ai = 0; ai < adCount; ai++) {
      var ax = ai * (W / adCount) + 5;
      var aw = W / adCount - 10;
      var ay = railY + 3;
      var ah = Math.max(14, dirtTop - railY - 8);
      c.fillStyle = ai % 2 === 0 ? '#6f261b' : '#16324f';
      rr(c, ax, ay, aw, ah, 4);
      c.fill();
      c.strokeStyle = 'rgba(255, 220, 160, 0.28)';
      c.lineWidth = 1;
      c.stroke();
      c.fillStyle = 'rgba(255, 232, 190, 0.72)';
      c.font = '900 ' + clamp(H * 0.013, 9, 13) + 'px Arial, sans-serif';
      c.fillText(adWords[ai % adWords.length], ax + aw / 2, ay + ah / 2 + 1);
    }

    // --- Dirt floor ---
    var dirtGrad = c.createLinearGradient(0, dirtTop, 0, H);
    dirtGrad.addColorStop(0, '#6f3d1c');
    dirtGrad.addColorStop(0.28, '#9e5a2b');
    dirtGrad.addColorStop(0.62, '#965228');
    dirtGrad.addColorStop(1, '#572b12');
    c.fillStyle = dirtGrad;
    c.fillRect(0, dirtTop, W, H - dirtTop);

    // Soft pool of arena light on the dirt
    var pool = c.createRadialGradient(W * 0.5, laneY - H * 0.02, 10, W * 0.5, laneY, Math.max(W, H) * 0.62);
    pool.addColorStop(0, 'rgba(255, 202, 126, 0.26)');
    pool.addColorStop(0.55, 'rgba(255, 180, 100, 0.08)');
    pool.addColorStop(1, 'rgba(40, 16, 4, 0.22)');
    c.fillStyle = pool;
    c.fillRect(0, dirtTop, W, H - dirtTop);

    // Dirt texture
    var speckCount = Math.floor((W * H) / 1500) + 120;
    for (var s = 0; s < speckCount; s++) {
      var px = rand() * W;
      var py = dirtTop + rand() * (H - dirtTop);
      var rdl = 0.6 + rand() * 1.9;
      c.fillStyle = rand() < 0.55 ? 'rgba(50, 24, 8, 0.22)' : 'rgba(255, 214, 156, 0.15)';
      c.beginPath();
      c.ellipse(px, py, rdl * 1.6, rdl, 0, 0, TAU);
      c.fill();
    }

    // Scuff arcs and raked patterns
    c.lineCap = 'round';
    for (var sc = 0; sc < 26; sc++) {
      var scx = rand() * W;
      var scy = dirtTop + 22 + rand() * (H - dirtTop - 40);
      var scr = 12 + rand() * 46;
      c.strokeStyle = 'rgba(52, 25, 8, 0.14)';
      c.lineWidth = 1.4 + rand() * 2.2;
      c.beginPath();
      c.arc(scx, scy, scr, Math.PI * (1.05 + rand() * 0.2), Math.PI * (1.55 + rand() * 0.35));
      c.stroke();
    }

    // Rope along the back of the arena
    c.strokeStyle = '#c9a36a';
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(0, dirtTop + 2);
    c.lineTo(W, dirtTop + 2);
    c.stroke();
    c.strokeStyle = 'rgba(62, 32, 14, 0.55)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(0, dirtTop + 5);
    c.lineTo(W, dirtTop + 5);
    c.stroke();

    // Scrolling ground marks used to sell speed
    groundMarks = [];
    var markCount = Math.floor((W * H) / 9000) + 26;
    for (var m = 0; m < markCount; m++) {
      groundMarks.push({
        x: rand() * (W + 80),
        y: dirtTop + 14 + rand() * (H - dirtTop - 28),
        len: 7 + rand() * 26,
        alpha: 0.06 + rand() * 0.11,
        width: 1 + rand() * 2.2,
        speed: 0.28 + rand() * 0.85,
        light: rand() < 0.5
      });
    }

    // Darken edges of the floor slightly
    var edge = c.createLinearGradient(0, 0, W, 0);
    edge.addColorStop(0, 'rgba(8, 5, 3, 0.35)');
    edge.addColorStop(0.16, 'rgba(8, 5, 3, 0)');
    edge.addColorStop(0.84, 'rgba(8, 5, 3, 0)');
    edge.addColorStop(1, 'rgba(8, 5, 3, 0.35)');
    c.fillStyle = edge;
    c.fillRect(0, dirtTop, W, H - dirtTop);
  }

  // ---------------------------------------------------------------------------
  // Particles
  // ---------------------------------------------------------------------------

  function spawnDust(x, y, count, power) {
    for (var i = 0; i < count; i++) {
      var ang = Math.random() * TAU;
      var sp = (0.25 + Math.random() * 0.75) * power;
      dust.push({
        x: x + (Math.random() - 0.5) * 18 * S,
        y: y - Math.random() * 6 * S,
        vx: -Math.abs(Math.cos(ang) * sp) * 0.9 + 10,
        vy: -Math.abs(Math.sin(ang) * sp) * 0.55 - 8,
        life: 0.45 + Math.random() * 0.55,
        max: 0.9,
        size: (3.5 + Math.random() * 8) * S,
        dark: Math.random() < 0.25
      });
      if (dust.length > 220) dust.shift();
    }
  }

  function updateDust(dt) {
    for (var i = dust.length - 1; i >= 0; i--) {
      var p = dust[i];
      p.life -= dt;
      if (p.life <= 0) { dust.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= (1 - 1.8 * dt);
      p.vy = p.vy * (1 - 1.5 * dt) - 6 * dt;
    }
  }

  function drawDust() {
    for (var i = 0; i < dust.length; i++) {
      var p = dust[i];
      var a = clamp(p.life / p.max, 0, 1) * 0.48;
      ctx.fillStyle = p.dark ? 'rgba(84, 44, 18, ' + a.toFixed(3) + ')' : 'rgba(214, 158, 95, ' + a.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.15 - p.life * 0.35), 0, TAU);
      ctx.fill();
    }
  }

  // ---------------------------------------------------------------------------
  // Character art (base units, scaled by S at draw time)
  // ---------------------------------------------------------------------------

  function drawHorseLeg(c, sx, sy, phase, offset, col, w) {
    var a1 = Math.sin(phase + offset) * 0.82;
    var bend = 0.35 + Math.max(0, Math.sin(phase + offset + 1.3)) * 0.85;
    var L1 = 40, L2 = 44;
    var kx = sx + Math.sin(a1) * L1;
    var ky = sy + Math.cos(a1) * L1;
    var a2 = a1 - bend;
    var fx = kx + Math.sin(a2) * L2;
    var fy = ky + Math.cos(a2) * L2;
    limb(c, sx, sy, kx, ky, fx, fy, w, col);
    c.fillStyle = '#1b100a';
    c.beginPath();
    c.ellipse(fx + 2, fy + 2, 8, 5, a2 * 0.4, 0, TAU);
    c.fill();
  }

  function drawRider(c, phase, spur) {
    // Far leg
    limb(c, -13, -170, 4, -151, -4, -126, 13, '#2e4259');
    c.fillStyle = '#2a1b12';
    c.beginPath(); c.ellipse(-3, -123, 10, 5, 0.2, 0, TAU); c.fill();

    // Near leg (jeans + chaps + boot)
    limb(c, -7, -171, 17, -152, 11, -125, 15, '#3d5874');
    limb(c, -7, -171, 12, -155, 15, -148, 18, '#8e5d36');
    c.fillStyle = '#3a2215';
    c.beginPath(); c.ellipse(12, -121, 11, 5.5, 0.15, 0, TAU); c.fill();
    c.fillStyle = '#c7a05d';
    c.beginPath(); c.arc(19, -123, 2.2, 0, TAU); c.fill();

    // Torso
    limb(c, -8, -172, 2, -193, 10, -214, 24, '#d8c39f');
    limb(c, -4, -178, 3, -194, 9, -211, 17, '#b33a23');
    c.fillStyle = 'rgba(255, 230, 190, 0.25)';
    c.beginPath(); c.arc(2, -197, 3, 0, TAU); c.fill();

    // Far arm reaching for the reins
    limb(c, 10, -210, 28, -201, 50, -188, 10, '#c8b18c');
    c.fillStyle = '#d39c6c';
    c.beginPath(); c.arc(53, -187, 5, 0, TAU); c.fill();
    c.strokeStyle = '#3a1f10';
    c.lineWidth = 2.5;
    c.beginPath(); c.moveTo(53, -187); c.lineTo(70, -182); c.stroke();

    // Near arm — swings with the gallop, out for balance while spurring
    var armSwing = spur ? Math.sin(phase * 1.2) * 5 : Math.sin(phase * 1.2) * 3;
    limb(c, 8, -211, -2, -224 + armSwing * 0.3, -10 - armSwing, -237 + armSwing, 11, '#e0cba6');
    c.fillStyle = '#d39c6c';
    c.beginPath(); c.arc(-11 - armSwing, -239 + armSwing, 5, 0, TAU); c.fill();

    // Neck and bandana
    c.fillStyle = '#b33a23';
    c.beginPath(); c.moveTo(7, -218); c.lineTo(21, -216); c.lineTo(14, -205); c.closePath(); c.fill();

    // Head
    c.fillStyle = '#d39c6c';
    c.beginPath(); c.arc(21, -231, 10.5, 0, TAU); c.fill();
    c.fillStyle = '#2a170e';
    c.beginPath(); c.arc(25, -232, 1.7, 0, TAU); c.fill();
    // Hat
    c.fillStyle = '#4d3321';
    c.beginPath(); c.ellipse(22, -239, 22, 5.5, -0.04, 0, TAU); c.fill();
    rr(c, 11, -254, 22, 15, 5);
    c.fill();
    c.fillStyle = '#c98f3c';
    c.fillRect(12, -244, 20, 3);
  }

  function drawHorse(c, x, ground, phase, opts) {
    opts = opts || {};
    c.save();
    c.translate(x, ground);
    c.scale(S, S);

    c.fillStyle = 'rgba(20, 10, 4, 0.32)';
    c.beginPath(); c.ellipse(0, 7, 74, 12, 0, 0, TAU); c.fill();

    var bob = Math.sin(phase * 2) * 3 * (opts.rider === false ? 0.7 : 1);
    c.translate(0, bob);

    // Tail
    c.strokeStyle = '#2a170d';
    c.lineWidth = 9;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-58, -138);
    c.quadraticCurveTo(-88, -122 + Math.sin(phase + 0.5) * 14, -112, -132 + Math.cos(phase) * 18);
    c.stroke();

    // Far legs
    drawHorseLeg(c, 32, -104, phase, Math.PI + 0.3, '#6a371c', 13);
    drawHorseLeg(c, -38, -106, phase, Math.PI + 2.1, '#6a371c', 13);

    // Body
    c.fillStyle = '#8a4828';
    c.beginPath(); c.ellipse(-4, -128, 66, 35, -0.07, 0, TAU); c.fill();
    c.fillStyle = 'rgba(50, 25, 11, 0.24)';
    c.beginPath(); c.ellipse(-37, -122, 32, 27, 0, 0, TAU); c.fill();

    // Neck
    c.strokeStyle = '#8a4828';
    c.lineWidth = 34;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(34, -142);
    c.quadraticCurveTo(54, -166, 74, -178);
    c.stroke();

    // Head
    c.save();
    c.translate(82, -180);
    c.rotate(0.52 + Math.sin(phase) * 0.03);
    c.fillStyle = '#8a4828';
    c.beginPath(); c.ellipse(8, 0, 30, 16, 0, 0, TAU); c.fill();
    c.fillStyle = '#d7b192';
    c.beginPath(); c.ellipse(30, 0, 10, 9, 0, 0, TAU); c.fill();
    c.fillStyle = '#2a170d';
    c.beginPath(); c.arc(32, -2, 2.2, 0, TAU); c.fill();
    c.fillStyle = '#f6ead0';
    c.beginPath(); c.arc(4, -6, 4, 0, TAU); c.fill();
    c.fillStyle = '#130b07';
    c.beginPath(); c.arc(5, -6, 2.2, 0, TAU); c.fill();
    c.fillStyle = '#7a3c20';
    c.beginPath(); c.moveTo(-16, -10); c.lineTo(-21, -26); c.lineTo(-7, -13); c.closePath(); c.fill();
    c.restore();

    // Bridle
    c.strokeStyle = '#3a1f10';
    c.lineWidth = 4;
    c.beginPath(); c.moveTo(96, -174); c.lineTo(110, -161); c.stroke();

    // Mane
    c.strokeStyle = '#2a170d';
    c.lineWidth = 8;
    c.lineCap = 'round';
    for (var i = 0; i < 5; i++) {
      var mx = 34 + i * 9;
      var my = -158 - i * 5 + Math.sin(phase + i) * 3;
      c.beginPath(); c.moveTo(mx, my); c.lineTo(mx - 9, my + 11); c.stroke();
    }

    // Near legs
    drawHorseLeg(c, 30, -104, phase, -0.2, '#93502d', 15);
    drawHorseLeg(c, -42, -106, phase, 1.6, '#93502d', 15);

    // Saddle blanket and saddle
    c.fillStyle = '#a82f20';
    rr(c, -34, -157, 64, 26, 8);
    c.fill();
    c.fillStyle = '#f2d7a4';
    c.fillRect(-30, -137, 56, 4);
    c.fillStyle = '#5e301a';
    rr(c, -18, -171, 38, 18, 7);
    c.fill();
    c.strokeStyle = '#3a1f10';
    c.lineWidth = 3;
    c.beginPath(); c.moveTo(18, -154); c.lineTo(26, -142); c.stroke();

    if (opts.rider !== false) {
      drawRider(c, phase, !!opts.spur);
    }

    c.restore();
  }

  function drawDownedSteer(c, e, tilt) {
    c.save();
    c.translate(e * 26, e * 38);
    c.rotate(-e * 0.16);

    // Tail on the dirt
    c.strokeStyle = '#241710';
    c.lineWidth = 6;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-58, -100);
    c.quadraticCurveTo(-84, -106, -94, -94);
    c.stroke();

    function legDown(sx, sy, kx, ky, fx, fy, col, w) {
      limb(c, sx, sy, kx, ky, fx, fy, w, col);
      c.fillStyle = '#1a110b';
      c.beginPath();
      c.ellipse(fx + 2, fy + 1, 7, 4.4, Math.atan2(fy - ky, fx - kx), 0, TAU);
      c.fill();
    }

    // Far legs
    legDown(34, -64, 54, -52, 76, -48, '#2b1d14', 12);
    legDown(-34, -62, -10, -50, 16, -46, '#2b1d14', 12);

    // Body and shoulder hump, lying on its side
    c.fillStyle = '#3c2a1e';
    c.beginPath(); c.ellipse(-2, -86, 66, 33, 0.03, 0, TAU); c.fill();
    c.beginPath(); c.arc(30, -106, 25, 0, TAU); c.fill();
    c.fillStyle = 'rgba(22, 13, 8, 0.35)';
    c.beginPath(); c.ellipse(-10, -71, 46, 15, 0.02, 0, TAU); c.fill();
    c.fillStyle = 'rgba(120, 86, 58, 0.25)';
    c.beginPath(); c.ellipse(-18, -103, 38, 13, -0.08, 0, TAU); c.fill();

    // Near legs, splayed out as the steer goes down
    legDown(32, -58, 56, -38, 84, -28, '#4b3525', 14);
    legDown(-34, -56, -10, -42, 22, -36, '#4b3525', 14);

    // Head resting low
    c.save();
    c.translate(40 + e * 22, -92 + e * 35);
    c.rotate(-e * 0.35 + (tilt || 0) * 0.2);
    c.strokeStyle = '#3c2a1e';
    c.lineWidth = 29;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(-4, -2); c.lineTo(16, -2); c.stroke();

    // Far horn
    c.strokeStyle = '#d6c09b';
    c.lineWidth = 6;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(21, -13); c.quadraticCurveTo(21, -37, 4, -45); c.stroke();
    c.strokeStyle = '#3a2a1f';
    c.lineWidth = 5;
    c.beginPath(); c.moveTo(9, -42); c.lineTo(4, -45); c.stroke();

    // Head
    c.fillStyle = '#3c2a1e';
    c.beginPath(); c.ellipse(29, 2, 24, 19, 0.1, 0, TAU); c.fill();
    c.fillStyle = '#5c4332';
    c.beginPath(); c.ellipse(50, 9, 13, 10, 0.15, 0, TAU); c.fill();
    c.fillStyle = '#22150e';
    c.beginPath(); c.arc(58, 8, 2.2, 0, TAU); c.fill();
    c.beginPath(); c.arc(24, 1, 2.6, 0, TAU); c.fill();
    // Dazed eye
    c.strokeStyle = '#f6ead0';
    c.lineWidth = 2;
    c.beginPath(); c.moveTo(21, -5); c.lineTo(29, -3); c.stroke();
    c.fillStyle = '#3c2a1e';
    c.beginPath(); c.moveTo(8, -12); c.lineTo(0, -27); c.lineTo(15, -17); c.closePath(); c.fill();

    // Near horn
    c.strokeStyle = '#f3e5c8';
    c.lineWidth = 7;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(32, -13);
    c.quadraticCurveTo(45, -36, 70, -36);
    c.quadraticCurveTo(86, -35, 90, -23);
    c.stroke();
    c.strokeStyle = '#3a2a1f';
    c.lineWidth = 5;
    c.beginPath(); c.moveTo(84, -29); c.lineTo(90, -23); c.stroke();

    c.restore();
    c.restore();
  }

  function drawSteer(c, x, ground, phase, opts) {
    opts = opts || {};
    var fall = clamp(opts.fall || 0, 0, 1);
    var tilt = opts.tilt || 0;

    c.save();
    c.translate(x, ground);
    c.scale(S, S);

    c.fillStyle = 'rgba(20, 10, 4, 0.3)';
    c.beginPath(); c.ellipse(0, 7, 72, 11, 0, 0, TAU); c.fill();

    if (fall > 0) {
      drawDownedSteer(c, easeOutCubic(fall), tilt);
      c.restore();
      return;
    } else if (tilt) {
      c.rotate(tilt * 0.05);
    }

    var runPhase = phase;

    function steerLeg(sx, sy, off, col, w) {
      var a1 = Math.sin(runPhase + off) * 0.7 * (1 - fall);
      var bend = 0.22 + Math.max(0, Math.sin(runPhase + off + 1.2)) * 0.75 * (1 - fall);
      var L1 = 27, L2 = 29;
      var kx = sx + Math.sin(a1) * L1;
      var ky = sy + Math.cos(a1) * L1;
      var a2 = a1 - bend;
      var fx = kx + Math.sin(a2) * L2;
      var fy = ky + Math.cos(a2) * L2;
      limb(c, sx, sy, kx, ky, fx, fy, w, col);
      c.fillStyle = '#1a110b';
      c.beginPath(); c.ellipse(fx + 1.5, fy + 1.5, 7, 4.4, a2 * 0.4, 0, TAU); c.fill();
    }

    // Tail
    c.strokeStyle = '#241710';
    c.lineWidth = 6;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-58, -100);
    c.quadraticCurveTo(-76, -112 + Math.sin(phase) * 7, -86, -122 + Math.sin(phase * 1.3) * 8 * (1 - fall));
    c.stroke();

    // Far legs
    steerLeg(36, -58, Math.PI + 0.5, '#2b1d14', 12);
    steerLeg(-32, -58, Math.PI + 2.2, '#2b1d14', 12);

    // Body and shoulder hump
    c.fillStyle = '#3c2a1e';
    c.beginPath(); c.ellipse(-2, -86, 64, 34, 0.03, 0, TAU); c.fill();
    c.beginPath(); c.arc(30, -106, 25, 0, TAU); c.fill();
    c.fillStyle = 'rgba(22, 13, 8, 0.35)';
    c.beginPath(); c.ellipse(-10, -71, 46, 15, 0.02, 0, TAU); c.fill();
    c.fillStyle = 'rgba(120, 86, 58, 0.25)';
    c.beginPath(); c.ellipse(-18, -103, 38, 13, -0.08, 0, TAU); c.fill();

    // Near legs
    steerLeg(34, -58, -0.35, '#4b3525', 14);
    steerLeg(-34, -58, 1.45, '#4b3525', 14);

    // Head group
    c.save();
    c.translate(40, -92);
    c.rotate(tilt * 0.2 + Math.sin(phase * 0.5) * 0.025);

    // Neck
    c.strokeStyle = '#3c2a1e';
    c.lineWidth = 29;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(0, 0); c.lineTo(16, -2); c.stroke();

    // Far horn
    c.strokeStyle = '#d6c09b';
    c.lineWidth = 6;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(21, -13); c.quadraticCurveTo(21, -37, 4, -45); c.stroke();
    c.strokeStyle = '#3a2a1f';
    c.lineWidth = 5;
    c.beginPath(); c.moveTo(9, -42); c.lineTo(4, -45); c.stroke();

    // Head
    c.fillStyle = '#3c2a1e';
    c.beginPath(); c.ellipse(29, 2, 24, 19, 0.1, 0, TAU); c.fill();
    c.fillStyle = '#5c4332';
    c.beginPath(); c.ellipse(50, 9, 13, 10, 0.15, 0, TAU); c.fill();
    c.fillStyle = '#22150e';
    c.beginPath(); c.arc(58, 8, 2.2, 0, TAU); c.fill();
    c.beginPath(); c.arc(24, 1, 2.6, 0, TAU); c.fill();
    c.fillStyle = '#f6ead0';
    c.beginPath(); c.arc(26, -4, 3.5, 0, TAU); c.fill();
    c.fillStyle = '#130b07';
    c.beginPath(); c.arc(27, -4, 1.9, 0, TAU); c.fill();
    // Ear
    c.fillStyle = '#3c2a1e';
    c.beginPath(); c.moveTo(8, -12); c.lineTo(0, -27); c.lineTo(15, -17); c.closePath(); c.fill();

    // Near horn — the big sweeping longhorn
    c.strokeStyle = '#f3e5c8';
    c.lineWidth = 7;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(32, -13);
    c.quadraticCurveTo(45, -36, 70, -36);
    c.quadraticCurveTo(86, -35, 90, -23);
    c.stroke();
    c.strokeStyle = '#3a2a1f';
    c.lineWidth = 5;
    c.beginPath(); c.moveTo(84, -29); c.lineTo(90, -23); c.stroke();

    c.restore();
    c.restore();
  }

  function drawWrestlerAttached(c, steerX, ground, opts) {
    var tilt = opts.tilt || 0;
    var strain = Math.sin((opts.wrench || 0) * 0.35) * 1.2;
    c.save();
    c.translate(steerX - tilt * 4, ground);
    c.scale(S, S);

    // Far leg, braced in the dirt
    limb(c, -55, -62, -27, -33, -37, 0, 14, '#2e4259');
    c.fillStyle = '#2a1b12';
    c.beginPath(); c.ellipse(-42, 1, 12, 5.5, -0.15, 0, TAU); c.fill();

    // Near leg, heels dug in
    limb(c, -63, -64, -47, -27, -68, 0, 16, '#3d5874');
    limb(c, -63, -64, -53, -42, -50, -33, 18, '#8e5d36');
    c.fillStyle = '#3a2215';
    c.beginPath(); c.ellipse(-73, 1, 12, 5.5, 0.2, 0, TAU); c.fill();
    c.fillStyle = '#c7a05d';
    c.beginPath(); c.arc(-66, -1, 2.3, 0, TAU); c.fill();

    // Torso bent across the steer's neck
    var shoulderX = 2 + strain + tilt * 2;
    var shoulderY = -101 + Math.abs(tilt) * 2;
    limb(c, -57, -68, -28, -86, shoulderX, shoulderY, 25, '#d8c39f');
    limb(c, -51, -75, -26, -91, shoulderX - 3, shoulderY - 1, 18, '#b33a23');

    // Arms locked onto the horns
    limb(c, shoulderX - 2, shoulderY - 3, 31, -99, 63, -105, 11, '#c8b18c');
    c.fillStyle = '#d39c6c';
    c.beginPath(); c.arc(66, -105, 5.5, 0, TAU); c.fill();
    limb(c, shoulderX, shoulderY + 5, 32, -82, 65, -92, 10, '#b9a17b');
    c.fillStyle = '#c98f62';
    c.beginPath(); c.arc(68, -92, 5.5, 0, TAU); c.fill();

    // Head tucked low
    var headX = 15 + tilt * 4;
    var headY = -111 + Math.abs(tilt) * 2;
    c.fillStyle = '#b33a23';
    c.beginPath(); c.moveTo(headX - 14, headY + 8); c.lineTo(headX + 8, headY + 6); c.lineTo(headX - 2, headY + 18); c.closePath(); c.fill();
    c.fillStyle = '#d39c6c';
    c.beginPath(); c.arc(headX, headY, 10.5, 0, TAU); c.fill();
    // Hat, hanging on
    c.save();
    c.translate(headX + 1, headY - 8);
    c.rotate(0.25 + tilt * 0.18);
    c.fillStyle = '#4d3321';
    c.beginPath(); c.ellipse(0, 0, 21, 5.2, 0, 0, TAU); c.fill();
    rr(c, -10, -14, 21, 14, 5);
    c.fill();
    c.fillStyle = '#c98f3c';
    c.fillRect(-9, -5, 19, 3);
    c.restore();

    c.restore();
  }

  function drawRiderAir(c, x, y, rot, scale) {
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.scale(scale, scale);

    // Trailing legs
    limb(c, 0, 0, -22, 11, -46, 6, 15, '#3d5874');
    limb(c, 0, 0, -22, 11, -34, 9, 18, '#8e5d36');
    c.fillStyle = '#2a1b12';
    c.beginPath(); c.ellipse(-49, 6, 11, 5.5, 0.1, 0, TAU); c.fill();
    limb(c, 0, -4, -20, -10, -44, -15, 14, '#2e4259');
    c.fillStyle = '#2a1b12';
    c.beginPath(); c.ellipse(-47, -16, 11, 5.5, -0.1, 0, TAU); c.fill();

    // Torso
    limb(c, 0, 0, 17, -10, 36, -19, 24, '#d8c39f');
    limb(c, 3, -3, 18, -12, 32, -19, 17, '#b33a23');

    // Arms reaching for the horns
    limb(c, 33, -20, 52, -12, 72, -8, 11, '#c8b18c');
    c.fillStyle = '#d39c6c';
    c.beginPath(); c.arc(75, -8, 5.5, 0, TAU); c.fill();
    limb(c, 31, -14, 50, -2, 69, 2, 10, '#b9a17b');
    c.fillStyle = '#c98f62';
    c.beginPath(); c.arc(72, 2, 5.5, 0, TAU); c.fill();

    // Scarf and head
    c.fillStyle = '#b33a23';
    c.beginPath(); c.moveTo(22, -24); c.lineTo(34, -19); c.lineTo(25, -12); c.closePath(); c.fill();
    c.fillStyle = '#d39c6c';
    c.beginPath(); c.arc(47, -26, 10.5, 0, TAU); c.fill();
    c.fillStyle = '#4d3321';
    c.beginPath(); c.ellipse(48, -34, 21, 5.2, 0.15, 0, TAU); c.fill();
    rr(c, 38, -48, 21, 14, 5);
    c.fill();
    c.fillStyle = '#c98f3c';
    c.fillRect(39, -39, 19, 3);

    c.restore();
  }

  function drawCowboyStanding(c, x, ground, armUp) {
    c.save();
    c.translate(x, ground);
    c.scale(S, S);

    c.fillStyle = 'rgba(20, 10, 4, 0.3)';
    c.beginPath(); c.ellipse(0, 6, 42, 10, 0, 0, TAU); c.fill();

    // Legs planted wide
    limb(c, 0, -64, -10, -32, -16, 0, 17, '#3d5874');
    limb(c, 0, -64, -6, -42, -8, -26, 19, '#8e5d36');
    c.fillStyle = '#3a2215';
    c.beginPath(); c.ellipse(-20, 1, 12, 5.5, -0.15, 0, TAU); c.fill();

    limb(c, 0, -64, 12, -32, 18, 0, 17, '#3d5874');
    limb(c, 0, -64, 8, -42, 10, -26, 19, '#8e5d36');
    c.fillStyle = '#3a2215';
    c.beginPath(); c.ellipse(22, 1, 12, 5.5, 0.15, 0, TAU); c.fill();
    c.fillStyle = '#c7a05d';
    c.beginPath(); c.arc(8, -3, 2.4, 0, TAU); c.fill();
    c.beginPath(); c.arc(28, -3, 2.4, 0, TAU); c.fill();

    // Torso
    limb(c, 1, -64, 1, -88, 2, -112, 27, '#d8c39f');
    limb(c, 1, -68, 1, -90, 2, -109, 20, '#b33a23');
    c.fillStyle = '#3a2215';
    c.fillRect(-11, -69, 24, 6);
    c.fillStyle = '#e0b45c';
    c.fillRect(-3, -69, 7, 6);

    // Hanging arm
    limb(c, -8, -107, -17, -89, -12, -70, 11, '#c8b18c');
    c.fillStyle = '#d39c6c';
    c.beginPath(); c.arc(-11, -67, 5, 0, TAU); c.fill();

    // Raised arm
    var up = clamp(armUp, 0, 1);
    var handX = lerp(-8, 25, up);
    var handY = lerp(-72, -162, up);
    var elbowX = lerp(-15, 23, up);
    var elbowY = lerp(-90, -136, up);
    limb(c, 10, -109, elbowX, elbowY, handX, handY, 11.5, '#e0cba6');
    c.fillStyle = '#d39c6c';
    c.beginPath(); c.arc(handX, handY, 6, 0, TAU); c.fill();
    c.fillStyle = '#d8c39f';
    c.beginPath(); c.arc(handX + 2, handY - 8, 5.5, 0, TAU); c.fill();

    // Scarf, head, hat
    c.fillStyle = '#b33a23';
    c.beginPath(); c.moveTo(-5, -115); c.lineTo(11, -114); c.lineTo(3, -103); c.closePath(); c.fill();
    c.fillStyle = '#d39c6c';
    c.beginPath(); c.arc(3, -126, 11, 0, TAU); c.fill();
    c.fillStyle = '#2a170e';
    c.beginPath(); c.arc(8, -127, 1.8, 0, TAU); c.fill();
    c.fillStyle = '#4d3321';
    c.beginPath(); c.ellipse(3, -135, 22, 5.5, 0, 0, TAU); c.fill();
    rr(c, -8, -151, 22, 15, 5);
    c.fill();
    c.fillStyle = '#c98f3c';
    c.fillRect(-7, -141, 20, 3);

    c.restore();
  }

  // ---------------------------------------------------------------------------
  // Arena drawing (animated layers)
  // ---------------------------------------------------------------------------

  function drawCrowd(c, t) {
    var ex = excitement;
    for (var i = 0; i < crowd.length; i++) {
      var f = crowd[i];
      var bnc = -Math.abs(Math.sin(t * f.speed * 2.2 + f.phase)) * f.amp * (0.55 + ex * 2.1);
      var y = f.y + bnc;
      var cheering = f.arms || ex > 0.52;
      var wave = Math.sin(t * 3.1 + f.phase * 1.7);

      if (cheering && wave > -0.25) {
        c.strokeStyle = f.color;
        c.lineWidth = Math.max(1.5, f.hr * 0.5);
        c.lineCap = 'round';
        var sw = Math.sin(t * 6 + f.phase) * f.hr * 0.75;
        c.beginPath();
        c.moveTo(f.x - f.bw * 0.65, y + f.bh * 0.15);
        c.lineTo(f.x - f.bw * 1.25 + sw, y - f.bh * 1.05 - f.hr);
        c.moveTo(f.x + f.bw * 0.65, y + f.bh * 0.15);
        c.lineTo(f.x + f.bw * 1.25 - sw, y - f.bh * 1.05 - f.hr);
        c.stroke();
      }

      c.fillStyle = f.color;
      c.beginPath();
      c.ellipse(f.x, y + f.bh * 0.42, f.bw, f.bh, 0, 0, TAU);
      c.fill();

      c.fillStyle = f.skin;
      c.beginPath();
      c.arc(f.x, y - f.hr * 0.65, f.hr, 0, TAU);
      c.fill();

      if (f.hat) {
        c.fillStyle = f.hatColor;
        c.fillRect(f.x - f.hr * 1.55, y - f.hr * 1.15, f.hr * 3.1, f.hr * 0.48);
        c.fillRect(f.x - f.hr * 0.8, y - f.hr * 1.85, f.hr * 1.6, f.hr * 0.85);
      }

      if (f.glow) {
        var gl = 0.4 + 0.4 * Math.sin(t * 4 + f.phase);
        c.fillStyle = 'rgba(255, 240, 200, ' + gl.toFixed(2) + ')';
        c.fillRect(f.x + f.hr * 1.2, y - f.hr * 0.1, Math.max(1.5, f.hr * 0.5), Math.max(2, f.hr * 0.85));
      }
    }
  }

  function drawLightBeams(c, t) {
    c.save();
    c.globalCompositeOperation = 'screen';
    for (var i = 0; i < arenaLights.length; i++) {
      var L = arenaLights[i];
      var sway = Math.sin(t * 0.55 + i * 1.7) * W * 0.055;
      var tx = L.x + sway + (L.x - W / 2) * 0.16;
      var g = c.createLinearGradient(L.x, L.y, tx, laneY + 40);
      g.addColorStop(0, 'rgba(255, 226, 160, 0.15)');
      g.addColorStop(0.6, 'rgba(255, 216, 140, 0.04)');
      g.addColorStop(1, 'rgba(255, 216, 140, 0)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(L.x - 7, L.y + 6);
      c.lineTo(L.x + 7, L.y + 6);
      var spread = Math.max(46, W * 0.075);
      c.lineTo(tx + spread, laneY + 50);
      c.lineTo(tx - spread, laneY + 50);
      c.closePath();
      c.fill();
    }
    c.restore();
  }

  function drawGroundMarks(c, speed) {
    if (speed <= 1) return;
    var span = W + 80;
    for (var i = 0; i < groundMarks.length; i++) {
      var m = groundMarks[i];
      var mx = ((m.x - scrollX * m.speed) % span + span) % span - 40;
      c.strokeStyle = m.light
        ? 'rgba(255, 219, 164, ' + m.alpha.toFixed(3) + ')'
        : 'rgba(48, 23, 8, ' + (m.alpha * 1.25).toFixed(3) + ')';
      c.lineWidth = m.width;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(mx, m.y);
      c.lineTo(mx + m.len * (0.7 + (speed > 420 ? 0.3 : 0.05)), m.y);
      c.stroke();
    }
  }

  function drawArena(t) {
    if (!bgCache) return;
    ctx.drawImage(bgCache, 0, 0, W, H);
    drawCrowd(ctx, t);
    // Knock the stands back a touch so the HUD and the action stay on top
    var shade = ctx.createLinearGradient(0, standTop, 0, railY);
    shade.addColorStop(0, 'rgba(6, 10, 18, 0.34)');
    shade.addColorStop(0.55, 'rgba(6, 10, 18, 0.2)');
    shade.addColorStop(1, 'rgba(6, 10, 18, 0.24)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, standTop, W, railY - standTop);
    drawLightBeams(ctx, t);
    var speed = 0;
    if (game.phase === 'chase') speed = game.horseSpeed;
    else if (game.phase === 'leap' || game.phase === 'wrestle') speed = game.runSpeed * 0.8;
    else if (game.phase === 'attract') speed = 150;
    drawGroundMarks(ctx, speed);
  }

  // ---------------------------------------------------------------------------
  // Scene drawing
  // ---------------------------------------------------------------------------

  function drawJumpCue(x, y, now) {
    var sweet = game.gap >= GAP_SWEET_MIN && game.gap <= GAP_SWEET_MAX;
    var late = game.gap < GAP_SWEET_MIN;
    var label = sweet ? 'JUMP NOW!' : (late ? 'TOO CLOSE!' : 'GET READY');
    var color = sweet ? '#9dffb0' : (late ? '#ff9a7a' : '#ffd27a');
    var cx = clamp(x, 62, W - 62);

    ctx.save();
    ctx.translate(cx, y);
    var sc = 1 + Math.sin(now * 12) * 0.045;
    ctx.scale(sc, sc);
    ctx.font = '900 18px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var tw = ctx.measureText(label).width + 26;
    rr(ctx, -tw / 2, -25, tw, 32, 10);
    ctx.fillStyle = 'rgba(8, 12, 21, 0.82)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(label, 0, -8);
    ctx.beginPath();
    ctx.moveTo(-8, 7);
    ctx.lineTo(8, 7);
    ctx.lineTo(0, 17);
    ctx.closePath();
    ctx.fillStyle = 'rgba(8, 12, 21, 0.82)';
    ctx.fill();
    ctx.restore();
  }

  function drawScene(now) {
    var phase = game.phase;

    if (phase === 'attract') {
      var ax = W * 0.22;
      var sep = Math.max(150 * S, Math.min(W * 0.32, 230 * S));
      drawSteer(ctx, ax + sep, laneY, now * 8.2, { tilt: Math.sin(now * 1.5) * 0.14 });
      drawHorse(ctx, ax, laneY, now * 11, { rider: true, spur: false });
      return;
    }

    if (phase === 'countdown') {
      var chx = W * 0.22;
      var csx = chx + game.gap * 0.75 * S;
      drawSteer(ctx, csx, laneY, now * 2.2, { tilt: Math.sin(now * 3) * 0.08 });
      drawHorse(ctx, chx, laneY, now * 2.4, { rider: true, spur: false });
      return;
    }

    if (phase === 'chase') {
      var hx = W * 0.22 + Math.sin(game.horsePhase) * 1.5 * S;
      var sx = hx + game.gap * 0.75 * S;
      drawSteer(ctx, sx, laneY, game.steerPhase, { tilt: clamp((game.gap - 190) / 240, -0.2, 0.2) });
      drawHorse(ctx, hx, laneY, game.horsePhase, { rider: true, spur: game.spur });
      if (game.gap <= GAP_ACCEPT_MAX) {
        drawJumpCue(sx, laneY - 164 * S, now);
      }
      return;
    }

    if (phase === 'leap') {
      var p = clamp(game.phaseT / 0.36, 0, 1);
      var ep = easeInOut(p);
      var startX = W * 0.22 + game.gapAtJump * 0.75 * S;
      var endX = W * 0.56;
      var stx = lerp(startX, endX, ep * 0.72);
      var hox = lerp(W * 0.22, W * 0.22 - 100 * S, p);

      drawHorse(ctx, hox, laneY, game.horsePhase + 1.4, { rider: false, spur: false });
      drawSteer(ctx, stx, laneY, game.steerPhase, { tilt: Math.sin(p * Math.PI) * 0.28 });

      var fromX = W * 0.22 + 26 * S;
      var fromY = laneY - 226 * S;
      var toX = stx + 58 * S;
      var toY = laneY - 96 * S;
      var cx = lerp(fromX, toX, ep);
      var cy = lerp(fromY, toY, ep) - Math.sin(p * Math.PI) * 58 * S;
      var rot = lerp(-0.18, 0.72, ep) + p * 0.08;
      drawRiderAir(ctx, cx, cy, rot, S);
      return;
    }

    if (phase === 'wrestle') {
      var wsx = W * 0.56;
      var whx = Math.max(-140 * S, W * 0.22 - game.horseDrift * S);
      drawHorse(ctx, whx, laneY, game.steerPhase * 0.7, { rider: false, spur: false });
      drawSteer(ctx, wsx, laneY, game.steerPhase, { tilt: game.tilt });
      drawWrestlerAttached(ctx, wsx, laneY, { tilt: game.tilt, wrench: game.wrench });
      return;
    }

    if (phase === 'finish' || phase === 'results') {
      var fsx = W * 0.56;
      var fall = phase === 'results' ? 1 : clamp(game.phaseT / 0.58, 0, 1);
      var celebrate = phase === 'results' ? 1 : clamp((game.phaseT - 0.56) / 0.36, 0, 1);
      var fhx = Math.max(-140 * S, W * 0.22 - game.horseDrift * S);

      drawHorse(ctx, fhx, laneY, game.steerPhase * 0.4, { rider: false, spur: false });
      drawSteer(ctx, fsx, laneY, game.steerPhase, { fall: fall, tilt: 0 });
      if (celebrate > 0.02) {
        drawCowboyStanding(ctx, fsx - 104 * S - celebrate * 10 * S, laneY, celebrate);
      } else if (fall < 0.45) {
        drawWrestlerAttached(ctx, fsx, laneY, { tilt: 0, wrench: 100 });
      }
      return;
    }
  }

  function drawAnnouncements(now) {
    var phase = game.phase;
    if (phase === 'countdown' && game.countdown > 0) {
      var step = Math.ceil(game.countdown / 0.8);
      if (step > 0) {
        var frac = clamp((game.countdown - (step - 1) * 0.8) / 0.8, 0, 1);
        var size = Math.min(W, H) * 0.34;
        ctx.save();
        ctx.fillStyle = 'rgba(4, 7, 13, 0.26)';
        ctx.fillRect(0, 0, W, H);
        ctx.translate(W / 2, H * 0.44);
        var sc = 1.18 - frac * 0.18;
        ctx.scale(sc, sc);
        ctx.font = '900 ' + size + 'px Impact, "Arial Black", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(8, size * 0.055);
        ctx.strokeStyle = '#4a1f0c';
        ctx.strokeText(String(step), 0, 0);
        ctx.fillStyle = '#ffe8b8';
        ctx.fillText(String(step), 0, 0);
        ctx.restore();
        ctx.save();
        ctx.font = '900 ' + clamp(W * 0.03, 12, 20) + 'px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255, 225, 170, 0.85)';
        ctx.fillText('GET READY', W / 2, H * 0.24);
        ctx.restore();
      }
    }

    if (game.goFlash > 0 && (phase === 'chase' || phase === 'leap')) {
      var alpha = clamp(game.goFlash / 0.75, 0, 1);
      var gs = Math.min(W, H) * 0.26;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(W / 2, H * 0.34);
      ctx.font = '900 ' + gs + 'px Impact, "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(7, gs * 0.06);
      ctx.strokeStyle = '#123d20';
      ctx.strokeText('GO!', 0, 0);
      ctx.fillStyle = '#b9ff9d';
      ctx.fillText('GO!', 0, 0);
      ctx.restore();
    }
  }

  function render(now) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!bgCache) return;

    var ox = 0, oy = 0;
    if (shake > 0.15) {
      ox = (Math.random() * 2 - 1) * shake;
      oy = (Math.random() * 2 - 1) * shake;
    }
    ctx.save();
    ctx.translate(ox, oy);
    drawArena(now);
    drawScene(now);
    drawDust();
    ctx.restore();
    drawAnnouncements(now);
  }

  // ---------------------------------------------------------------------------
  // HUD helpers
  // ---------------------------------------------------------------------------

  function setCoach(text, flash) {
    if (text === lastCoach) return;
    lastCoach = text;
    coachEl.textContent = text;
    if (flash) {
      coachEl.classList.remove('flash');
      void coachEl.offsetWidth;
      coachEl.classList.add('flash');
    }
  }

  function updateTimerDisplay(force) {
    var text = game.elapsed.toFixed(2);
    if (force || text !== lastTimerText) {
      lastTimerText = text;
      timerEl.textContent = text;
    }
  }

  function showToast(text, type, dur) {
    toastEl.textContent = text;
    toastEl.className = 'toast show' + (type ? ' ' + type : '');
    if (toastTimerId) clearTimeout(toastTimerId);
    toastTimerId = setTimeout(function () {
      toastEl.className = 'toast' + (type ? ' ' + type : '');
    }, Math.round((dur || 0.7) * 1000));
  }

  function updateGapMeter() {
    var prog = clamp((GAP_START - game.gap) / (GAP_START - GAP_MIN), 0, 1);
    gapMarkerEl.style.left = (prog * 100).toFixed(1) + '%';
    var sweet = game.gap >= GAP_SWEET_MIN && game.gap <= GAP_SWEET_MAX;
    var late = game.gap < GAP_SWEET_MIN;
    gapMarkerEl.classList.toggle('sweet', sweet);
    gapMarkerEl.classList.toggle('late', late);

    var hint = game.gap > GAP_ACCEPT_MAX ? 'FAR'
      : game.gap > GAP_SWEET_MAX ? 'CLOSE'
      : sweet ? 'JUMP!'
      : late ? 'TOO CLOSE' : 'CLOSE';

    if (hint !== lastGapHint) {
      lastGapHint = hint;
      gapHintEl.textContent = hint;
      gapHintEl.style.color = sweet ? '#8df29b' : (late ? '#ff9a7a' : '');
    }

    btnRight.classList.toggle('ready', game.gap <= GAP_ACCEPT_MAX);
    btnRight.classList.toggle('sweet', sweet);
  }

  function updateWrenchMeter() {
    var p = clamp(game.wrench, 0, 100);
    wrenchFillEl.style.width = p.toFixed(1) + '%';
    wrenchMeterEl.classList.toggle('danger', p > 70);
    var hint = p > 70 ? 'HE’S GOING DOWN!' : (p > 0 ? 'KEEP ALTERNATING!' : 'ALTERNATE!');
    if (hint !== lastWrenchHint) {
      lastWrenchHint = hint;
      wrenchHintEl.textContent = hint;
    }
  }

  function updateChaseCoach() {
    var text;
    if (game.gap > 215) text = 'Hold SPUR to run him down!';
    else if (game.gap > GAP_ACCEPT_MAX) text = 'Almost there — get alongside!';
    else if (game.gap > GAP_SWEET_MAX) text = 'Ease off — hit JUMP in the green!';
    else if (game.gap >= GAP_SWEET_MIN) text = 'NOW! Hit JUMP!';
    else text = 'Too close! Hit JUMP anyway!';
    var flash = (text === 'NOW! Hit JUMP!' && lastCoach !== text);
    setCoach(text, flash);
  }

  // ---------------------------------------------------------------------------
  // Controls
  // ---------------------------------------------------------------------------

  function pulseCtrl(btn) {
    btn.classList.add('pressed');
    setTimeout(function () { btn.classList.remove('pressed'); }, 95);
  }

  function clearCtrlPressed() {
    btnLeft.classList.remove('pressed');
    btnRight.classList.remove('pressed');
  }

  function setControlsMode(mode) {
    clearCtrlPressed();
    game.controlMode = mode;
    btnLeft.classList.remove('disabled');
    btnRight.classList.remove('disabled');
    btnRight.classList.remove('ready', 'sweet');

    if (mode === 'chase') {
      controlsEl.dataset.mode = 'chase';
      controlsEl.classList.remove('hidden');
      leftIcon.textContent = '»';
      leftLabel.textContent = 'SPUR';
      leftSub.textContent = 'HOLD';
      rightIcon.textContent = '↗';
      rightLabel.textContent = 'JUMP';
      rightSub.textContent = 'TAP';
    } else if (mode === 'wrestle') {
      controlsEl.dataset.mode = 'wrestle';
      controlsEl.classList.remove('hidden');
      leftIcon.textContent = '↺';
      leftLabel.textContent = 'LEFT';
      leftSub.textContent = 'TWIST · TAP';
      rightIcon.textContent = '↻';
      rightLabel.textContent = 'RIGHT';
      rightSub.textContent = 'TWIST · TAP';
    } else {
      hideControls();
    }
  }

  function hideControls() {
    controlsEl.classList.add('hidden');
    clearCtrlPressed();
    btnLeft.classList.remove('disabled');
    btnRight.classList.remove('disabled');
    btnRight.classList.remove('ready', 'sweet');
    game.spur = false;
  }

  function hideMeters() {
    gapMeterEl.classList.add('hidden');
    wrenchMeterEl.classList.add('hidden');
    gapMarkerEl.classList.remove('sweet', 'late');
    btnRight.classList.remove('ready', 'sweet');
    lastGapHint = '';
    lastWrenchHint = '';
  }

  function bindPress(btn, onDown, onUp) {
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (btn.classList.contains('disabled')) return;
      try { btn.setPointerCapture(e.pointerId); } catch (err) {}
      btn.classList.add('pressed');
      onDown(e);
    });
    var release = function () {
      btn.classList.remove('pressed');
      if (onUp) onUp();
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', function () {
      btn.classList.remove('pressed');
      if (onUp) onUp();
    });
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  bindPress(btnLeft, function () {
    if (game.phase === 'chase') {
      audio.ensure();
      game.spur = true;
    } else if (game.phase === 'wrestle') {
      twist('left');
    }
  }, function () {
    if (game.spur) game.spur = false;
  });

  bindPress(btnRight, function () {
    if (game.phase === 'chase') {
      attemptJump();
    } else if (game.phase === 'wrestle') {
      twist('right');
    }
  }, null);

  window.addEventListener('keydown', function (e) {
    var overlayOpen = !overlayEl.classList.contains('hidden');
    if (overlayOpen) return;
    var code = e.code;

    if (game.phase === 'chase') {
      if (code === 'ArrowUp' || code === 'KeyW') {
        e.preventDefault();
        if (!game.spur) {
          game.spur = true;
          audio.ensure();
          setPressedKey(btnLeft, true);
        }
        return;
      }
      if (code === 'Space') {
        e.preventDefault();
        if (!e.repeat) {
          setPressedKey(btnRight, true);
          attemptJump();
          setTimeout(function () { btnRight.classList.remove('pressed'); }, 85);
        }
        return;
      }
    }

    if (game.phase === 'wrestle') {
      if (code === 'KeyA' || code === 'ArrowLeft') {
        e.preventDefault();
        if (!e.repeat) { twist('left'); pulseCtrl(btnLeft); }
        return;
      }
      if (code === 'KeyD' || code === 'ArrowRight') {
        e.preventDefault();
        if (!e.repeat) { twist('right'); pulseCtrl(btnRight); }
        return;
      }
      if (code === 'Space') e.preventDefault();
    }
  });

  function setPressedKey(btn, on) {
    if (on) btn.classList.add('pressed');
    else btn.classList.remove('pressed');
  }

  window.addEventListener('keyup', function (e) {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') {
      if (game.spur) {
        game.spur = false;
        btnLeft.classList.remove('pressed');
      }
    }
    if (e.code === 'Space' && game.phase === 'chase') {
      btnRight.classList.remove('pressed');
    }
  });

  window.addEventListener('blur', function () {
    if (game.spur) {
      game.spur = false;
      btnLeft.classList.remove('pressed');
    }
  });

  // ---------------------------------------------------------------------------
  // Game flow
  // ---------------------------------------------------------------------------

  function resetRunState() {
    game.phaseT = 0;
    game.elapsed = 0;
    game.countdown = 2.4;
    game.countStep = -1;
    game.goFlash = 0;
    game.gap = GAP_START;
    game.horseSpeed = 320;
    game.steerSpeed = 385;
    game.gapAtJump = GAP_START;
    game.jumpQuality = 1;
    game.horseDrift = 0;
    game.lastTwist = null;
    game.wrench = 0;
    game.tilt = 0;
    game.tiltTarget = 0;
    game.tiltHold = 0;
    game.runSpeed = 0;
    game.finalTime = 0;
    game.newBest = false;
    game.resultsShown = false;
    game.spur = false;
    game.dustTimer = 0;
    game.celebration = 0;
    game.controlMode = 'none';
    dust.length = 0;
  }

  function startRun(player) {
    resetRunState();
    game.mode = game.mode || 'solo';
    game.player = player;
    game.phase = 'countdown';

    overlayEl.classList.add('hidden');
    overlayEl.innerHTML = '';
    hudEl.classList.remove('hidden');
    hideMeters();
    hideControls();
    timerWrap.classList.remove('running');

    if (game.mode === 'two') {
      hudModeEl.textContent = '2-PLAYER · PLAYER ' + player;
      hudModeEl.classList.add('two-player');
    } else {
      hudModeEl.textContent = 'SOLO TIME TRIAL';
      hudModeEl.classList.remove('two-player');
    }

    hudBestEl.textContent = fmt(bestTime);
    game.elapsed = 0;
    updateTimerDisplay(true);
    setCoach('Get ready...', false);
    coachEl.classList.remove('flash');
    setExcitementTarget(0.45);
    lastGapHint = '';
    lastWrenchHint = '';
  }

  function beginChase() {
    game.phase = 'chase';
    game.phaseT = 0;
    game.elapsed = 0;
    game.gap = GAP_START;
    game.horseSpeed = 320;
    game.spur = false;
    game.goFlash = 0.75;
    game.dustTimer = 0;
    updateTimerDisplay(true);
    timerWrap.classList.add('running');

    gapMeterEl.classList.remove('hidden');
    wrenchMeterEl.classList.add('hidden');
    lastGapHint = '';
    updateGapMeter();
    setControlsMode('chase');
    setCoach('GO! Hold SPUR to run him down!', true);
    setExcitementTarget(0.62);
    audio.hornGO();
    audio.cheer(0.55);
    game.dustTimer = 0.04;
  }

  function attemptJump() {
    if (game.phase !== 'chase') return;
    audio.ensure();

    if (game.gap > GAP_ACCEPT_MAX) {
      showToast('TOO EARLY!', 'bad', 0.55);
      setCoach('Not yet — get right alongside him!', true);
      audio.weak();
      return;
    }

    var perfect = game.gap >= GAP_SWEET_MIN && game.gap <= GAP_SWEET_MAX;
    game.jumpQuality = perfect ? 1 : 0;
    game.gapAtJump = game.gap;
    game.runSpeed = game.steerSpeed;
    game.phase = 'leap';
    game.phaseT = 0;
    game.spur = false;

    hideControls();
    gapMeterEl.classList.add('hidden');
    btnRight.classList.remove('ready', 'sweet');

    audio.jumpWhoosh();
    shake = Math.max(shake, 4);
    spawnDust(W * 0.22 - 18 * S, laneY - 2, 8, 95);
    setCoach('Grab those horns!', true);
    setExcitementTarget(0.8);
    showToast(perfect ? 'CLEAN LEAP!' : 'LOOSE GRIP!', perfect ? 'good' : 'bad', 0.55);
  }

  function beginWrestle() {
    game.phase = 'wrestle';
    game.phaseT = 0;
    game.lastTwist = null;
    game.wrench = game.jumpQuality ? 0 : 18;
    game.tilt = 0;
    game.tiltTarget = 0;
    game.tiltHold = 0;
    game.runSpeed = game.steerSpeed;
    game.horseDrift = 0.01;
    game.dustTimer = 0;
    game.jumpQuality = 1;

    gapMeterEl.classList.add('hidden');
    wrenchMeterEl.classList.remove('hidden');
    lastWrenchHint = '';
    updateWrenchMeter();
    setControlsMode('wrestle');

    audio.thud();
    audio.cheer(0.68);
    shake = Math.max(shake, 7);
    spawnDust(W * 0.56, laneY - 2, 14, 130);
    setCoach('Alternate LEFT / RIGHT to throw him!', true);
    setExcitementTarget(0.76);
  }

  function twist(side) {
    if (game.phase !== 'wrestle') return;
    audio.ensure();

    if (game.lastTwist === side) {
      game.wrench = Math.min(100, game.wrench + 2.2);
      game.tiltTarget = side === 'left' ? -0.55 : 0.55;
      game.tiltHold = 0.12;
      audio.weak();
      shake = Math.max(shake, 2);
      setCoach('Alternate! Left, right, left...', true);
    } else {
      var gain = 7.6 + Math.random() * 2.2 + (side === 'left' ? game.wrench * 0.004 : 0.2);
      game.wrench = Math.min(100, game.wrench + gain);
      game.tiltTarget = side === 'left' ? -1 : 1;
      game.tiltHold = 0.16;
      audio.tug(game.wrench / 100);
      shake = Math.max(shake, 4.5 + game.wrench * 0.04);
      spawnDust(W * 0.56 + (side === 'left' ? -36 : 46) * S, laneY - 2, 3, 62);
      if (lastCoach.indexOf('Alternate!') === 0) {
        setCoach('That’s it — alternate LEFT / RIGHT!', true);
      }
    }

    game.lastTwist = side;
    updateWrenchMeter();

    if (game.wrench >= 100) {
      finishRun();
    }
  }

  function finishRun() {
    if (game.phase !== 'wrestle') return;
    game.phase = 'finish';
    game.phaseT = 0;
    game.finalTime = game.elapsed;
    game.resultsShown = false;
    game.celebration = 0;
    game.spur = false;
    game.controlMode = 'none';

    var isNew = (bestTime === null || game.finalTime < bestTime);
    if (isNew) {
      bestTime = game.finalTime;
      try { localStorage.setItem(BEST_KEY, String(bestTime)); } catch (err) {}
    }
    game.newBest = isNew;
    game.times[game.player - 1] = game.finalTime;

    hudBestEl.textContent = fmt(bestTime);
    timerWrap.classList.remove('running');
    updateTimerDisplay(true);
    hideMeters();
    hideControls();
    setCoach(isNew ? 'NEW ARENA RECORD!' : 'THAT’S A TAKEDOWN!', true);
    showToast(isNew ? 'NEW RECORD!' : 'DOWN HE GOES!', 'good', 1.1);

    audio.finish();
    audio.cheer(1);
    shake = Math.max(shake, 12);
    spawnDust(W * 0.56, laneY - 2, 28, 200);
    setExcitementTarget(1);
  }

  function showResults() {
    game.phase = 'results';
    game.phaseT = 0;
    game.celebration = 0;
    overlayEl.classList.remove('hidden');
    overlayEl.scrollTop = 0;
    renderResults();
  }

  function renderResults() {
    if (game.mode === 'solo') {
      var diff = game.finalTime - bestTime;
      var sub;
      if (game.newBest) {
        sub = '<div class="ribbon">New Arena Record!</div>';
      } else {
        sub = '<div class="result-sub">Arena best <strong>' + fmt(bestTime) + '</strong> · ' + fmtSigned(diff) + ' off the pace</div>';
      }
      overlayEl.innerHTML =
        '<div class="panel"><div class="score-card">' +
          '<div class="eyebrow">RUN COMPLETE</div>' +
          '<div class="big-time">' + fmt(game.finalTime) + '</div>' +
          sub +
          '<div class="btn-stack">' +
            '<button class="btn btn-primary" data-action="again" type="button">Run Again</button>' +
            '<button class="btn btn-secondary" data-action="menu" type="button">Main Menu</button>' +
          '</div>' +
        '</div></div>';
      return;
    }

    if (game.player === 1) {
      overlayEl.innerHTML =
        '<div class="panel pass-card"><div class="score-card">' +
          '<div class="eyebrow p1">2-PLAYER · PLAYER 1</div>' +
          '<div class="big-time">' + fmt(game.finalTime) + '</div>' +
          (game.newBest ? '<div class="ribbon">New Arena Record!</div>' : '') +
          '<div class="result-sub">Player 2, you’re up. Beat that time!</div>' +
          '<div class="btn-stack">' +
            '<button class="btn btn-primary" data-action="start-p2" type="button">Player 2: Start Run</button>' +
            '<button class="btn btn-secondary wide" data-action="menu" type="button">Quit to Menu</button>' +
          '</div>' +
        '</div></div>';
      return;
    }

    var t1 = game.times[0];
    var t2 = game.times[1];
    var tie = Math.abs(t1 - t2) < 0.0005;
    var p1wins = t1 < t2;
    var winner = tie ? 'Dead Heat!' : (p1wins ? 'Player 1 Wins!' : 'Player 2 Wins!');

    overlayEl.innerHTML =
      '<div class="panel"><div class="score-card">' +
        '<div class="eyebrow">2-PLAYER SHOWDOWN</div>' +
        '<div class="big-time" style="font-size:clamp(34px, 9vw, 54px)">' + winner + '</div>' +
        '<div class="versus">' +
          '<div class="versus-side ' + (!tie && p1wins ? 'winner' : '') + '">' +
            '<div class="versus-name">Player 1</div>' +
            '<div class="versus-time">' + fmt(t1) + '</div>' +
          '</div>' +
          '<div class="versus-vs">VS</div>' +
          '<div class="versus-side ' + (!tie && !p1wins ? 'winner' : '') + '">' +
            '<div class="versus-name">Player 2</div>' +
            '<div class="versus-time">' + fmt(t2) + '</div>' +
          '</div>' +
        '</div>' +
        (game.newBest ? '<div class="ribbon">New Arena Record!</div>' : '') +
        '<div class="btn-stack">' +
          '<button class="btn btn-primary" data-action="rematch" type="button">Rematch</button>' +
          '<button class="btn btn-secondary wide" data-action="menu" type="button">Main Menu</button>' +
        '</div>' +
      '</div></div>';
  }

  function isStandalone() {
    return appInstalled ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }

  function appLink() {
    return location.origin + location.pathname.replace(/index\.html$/, '');
  }

  function installButtonHTML() {
    if (isStandalone()) {
      return '<button class="btn btn-installed" type="button" disabled>' +
        '<span>Installed on Your Phone</span><small>Opened from your Home Screen</small>' +
      '</button>';
    }
    return '<button class="btn btn-install" id="installSlot" data-action="install" type="button">' +
      '<span>Install on Your Phone</span><small>' +
      (deferredInstallPrompt ? 'One tap install · plays offline' : 'Add to Home Screen · plays offline') +
      '</small></button>';
  }

  function refreshInstallSlot() {
    var slot = document.getElementById('installSlot');
    if (slot) slot.outerHTML = installButtonHTML();
  }

  function showInstallHelp(copied) {
    var ua = navigator.userAgent || '';
    var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var isAndroid = /Android/i.test(ua);
    var steps;

    if (isIOS) {
      steps = [
        'Copy the app link below.',
        'Open it in <strong>Safari</strong> (not inside another app).',
        'Tap the <strong>Share</strong> button, then <strong>Add to Home Screen</strong>, then <strong>Add</strong>.'
      ];
    } else if (isAndroid) {
      steps = [
        'Copy the app link below.',
        'Open it in <strong>Chrome</strong>.',
        'Tap the browser menu, then <strong>Install app</strong> or <strong>Add to Home screen</strong>.'
      ];
    } else {
      steps = [
        'Copy the app link below.',
        'Open it in Safari or Chrome on your phone.',
        'Choose <strong>Add to Home Screen</strong> or <strong>Install app</strong>.'
      ];
    }

    var stepsHtml = '';
    for (var i = 0; i < steps.length; i++) {
      stepsHtml += '<li><span class="step-num">' + (i + 1) + '</span><span>' + steps[i] + '</span></li>';
    }

    var linkText = appLink().replace(/^https?:\/\//, '');
    var previewNote = /--preview\./.test(location.hostname)
      ? '<p class="install-tip">This is a preview link and may only open inside FreeMilk. If Safari says nothing is published, publish the project in FreeMilk first and add your published freemilk.app site to the Home Screen instead.</p>'
      : '';

    overlayEl.innerHTML =
      '<div class="panel install-panel"><div class="score-card">' +
        '<div class="eyebrow">STEER WRESTLING APP</div>' +
        '<h2 class="install-title">Put It on Your Home Screen</h2>' +
        '<p class="result-sub">It opens full screen like any other app and plays without a signal.</p>' +
        '<ol class="install-steps">' + stepsHtml + '</ol>' +
        '<div class="app-link" aria-label="App link">' + linkText + '</div>' +
        previewNote +
        '<div class="btn-stack">' +
          '<button class="btn btn-primary" data-action="copy-link" type="button">' +
            '<span>' + (copied ? 'Link Copied!' : 'Copy App Link') + '</span>' +
            '<small>' + (copied ? 'Now open it in Safari or Chrome' : 'Paste it into your phone browser') + '</small>' +
          '</button>' +
          '<button class="btn btn-secondary wide" data-action="back-menu" type="button">Back</button>' +
        '</div>' +
      '</div></div>';

    overlayEl.classList.remove('hidden');
    overlayEl.scrollTop = 0;
  }

  function copyAppLink() {
    var link = appLink();
    var done = function () { showInstallHelp(true); };
    var fail = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = link;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, link.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) { done(); return; }
      } catch (err) {}
      // The link stays visible and selectable above, so it can still be copied by hand.
      showInstallHelp(false);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(done).catch(fail);
    } else {
      fail();
    }
  }

  function handleInstall() {
    if (deferredInstallPrompt) {
      var promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try {
        promptEvent.prompt();
        if (promptEvent.userChoice && promptEvent.userChoice.then) {
          promptEvent.userChoice.then(function () {
            refreshInstallSlot();
          }).catch(function () {});
        }
      } catch (err) {
        showInstallHelp(false);
      }
    } else {
      showInstallHelp(false);
    }
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstallPrompt = e;
    refreshInstallSlot();
  });

  window.addEventListener('appinstalled', function () {
    appInstalled = true;
    deferredInstallPrompt = null;
    refreshInstallSlot();
  });

  function showMenu() {
    game.phase = 'attract';
    game.phaseT = 0;
    game.mode = 'solo';
    game.player = 1;
    game.times = [null, null];
    game.spur = false;
    game.controlMode = 'none';
    game.resultsShown = false;

    hideControls();
    hideMeters();
    hudEl.classList.add('hidden');
    timerWrap.classList.remove('running');
    overlayEl.classList.remove('hidden');
    overlayEl.scrollTop = 0;

    var bestLine = bestTime === null
      ? 'No record yet — lay down the first time!'
      : 'Arena record: <strong>' + fmt(bestTime) + '</strong>';

    overlayEl.innerHTML =
      '<div class="panel menu-panel">' +
        '<div class="arena-chip">INDOOR RODEO ARENA</div>' +
        '<h1 class="title">Steer<span>Wrestling</span></h1>' +
        '<p class="tagline">Run him down. Jump off. Throw him down.<br>Fastest time takes the buckle.</p>' +
        '<div class="btn-stack">' +
          '<button class="btn btn-primary" data-action="solo" type="button">' +
            '<span>Solo Time Trial</span><small>Chase the arena record</small>' +
          '</button>' +
          '<button class="btn btn-secondary" data-action="two" type="button">' +
            '<span>2-Player Pass &amp; Play</span><small>Two runs · lowest time wins</small>' +
          '</button>' +
          installButtonHTML() +
        '</div>' +
        '<details class="howto">' +
          '<summary>How to Play</summary>' +
          '<div class="howto-body">' +
            '<ol>' +
              '<li><strong>Ride him down.</strong> Hold <strong>SPUR</strong> to close the gap. Ease off when you get alongside.</li>' +
              '<li><strong>Dismount.</strong> Tap <strong>JUMP</strong> when the marker hits the green zone. A clean leap gives a strong grip.</li>' +
              '<li><strong>Throw him down.</strong> Alternate <strong>LEFT</strong> and <strong>RIGHT</strong> twists as fast as you can. The timer stops when the steer hits the dirt.</li>' +
            '</ol>' +
            '<p class="keys">Keyboard: hold ↑ or W to spur · Space to jump · A / D or ← / → to twist left / right.<br>2-Player is pass-and-play: Player 1 runs, then Player 2. Lowest time wins.</p>' +
          '</div>' +
        '</details>' +
        '<div class="best-line">' + bestLine + '</div>' +
      '</div>';

    setExcitementTarget(0.38);
    audio.setExcitement(0.38);
  }

  overlayEl.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('button[data-action]') : null;
    if (!btn) return;
    var action = btn.getAttribute('data-action');
    audio.ensure();

    if (action === 'solo') {
      game.mode = 'solo';
      game.times = [null, null];
      startRun(1);
    } else if (action === 'two') {
      game.mode = 'two';
      game.times = [null, null];
      startRun(1);
    } else if (action === 'start-p2') {
      startRun(2);
    } else if (action === 'again') {
      game.mode = 'solo';
      game.times = [null, null];
      startRun(1);
    } else if (action === 'rematch') {
      game.mode = 'two';
      game.times = [null, null];
      startRun(1);
    } else if (action === 'install') {
      handleInstall();
    } else if (action === 'copy-link') {
      copyAppLink();
    } else if (action === 'back-menu') {
      showMenu();
    } else if (action === 'menu') {
      showMenu();
    }
  });

  soundBtn.addEventListener('click', function () {
    soundEnabled = !soundEnabled;
    try { localStorage.setItem(SOUND_KEY, soundEnabled ? '1' : '0'); } catch (err) {}
    soundBtn.textContent = soundEnabled ? 'SOUND ON' : 'SOUND OFF';
    soundBtn.classList.toggle('muted', !soundEnabled);
    soundBtn.setAttribute('aria-pressed', soundEnabled ? 'false' : 'true');
    audio.setEnabled(soundEnabled);
    if (soundEnabled) audio.ensure();
  });

  // ---------------------------------------------------------------------------
  // Update loop
  // ---------------------------------------------------------------------------

  function update(dt) {
    var phase = game.phase;

    excitement = damp(excitement, excitementTarget, 3.0, dt);
    if (shake > 0.1) {
      shake = Math.max(0, shake - shake * 7 * dt - 1.5 * dt);
    } else {
      shake = 0;
    }
    if (game.goFlash > 0) game.goFlash = Math.max(0, game.goFlash - dt);
    updateDust(dt);

    if (phase === 'attract') {
      game.phaseT += dt;
      scrollX += 150 * dt;
      game.horsePhase += 9.2 * dt;
      game.steerPhase += 8.2 * dt;
      setExcitementTarget(0.34 + 0.12 * Math.sin(game.phaseT * 0.8));
      if (Math.random() < dt * 2.2) {
        spawnDust(W * 0.22 - 48 * S, laneY - 2, 1, 30);
      }
      return;
    }

    if (phase === 'countdown') {
      game.countdown -= dt;
      var step = Math.max(0, Math.ceil(game.countdown / 0.8));
      if (step !== game.countStep && step > 0) {
        game.countStep = step;
        audio.beep(false);
      }
      setExcitementTarget(0.46);
      if (game.countdown <= 0) beginChase();
      return;
    }

    if (phase === 'chase') {
      game.elapsed += dt;
      updateTimerDisplay(false);

      var steerSpeed = 385 + Math.sin(game.elapsed * 2.7) * 17 + Math.sin(game.elapsed * 1.1 + 0.7) * 9;
      game.steerSpeed = steerSpeed;

      if (game.spur) game.horseSpeed += 450 * dt;
      else game.horseSpeed -= 265 * dt;
      game.horseSpeed = clamp(game.horseSpeed, 250, 670);

      game.gap += (steerSpeed - game.horseSpeed) * dt;
      if (game.gap <= GAP_MIN) {
        game.gap = GAP_MIN;
        game.horseSpeed = Math.min(game.horseSpeed, steerSpeed);
      } else if (game.gap > GAP_MAX) {
        game.gap = GAP_MAX;
      }

      game.horsePhase += game.horseSpeed * dt * 0.036;
      game.steerPhase += steerSpeed * dt * 0.046;
      scrollX += game.horseSpeed * dt;

      if (game.gap > GAP_MIN + 3) {
        game.dustTimer -= dt;
        if (game.spur && game.dustTimer <= 0) {
          game.dustTimer = 0.062;
          spawnDust(W * 0.22 - 58 * S, laneY - 2, 2, 52 + game.horseSpeed * 0.07);
          audio.hoof(clamp((game.horseSpeed - 250) / 420, 0, 1));
        }
      }

      updateGapMeter();
      updateChaseCoach();
      setExcitementTarget(clamp(0.36 + game.horseSpeed / 1150 + (GAP_START - game.gap) / 900, 0.36, 0.88));
      return;
    }

    if (phase === 'leap') {
      game.elapsed += dt;
      updateTimerDisplay(false);
      game.phaseT += dt;
      game.runSpeed = Math.max(0, game.runSpeed - 240 * dt);
      game.steerPhase += Math.max(170, game.runSpeed) * dt * 0.042;
      scrollX += game.runSpeed * dt;
      game.horseDrift += 180 * dt;
      if (Math.random() < dt * 24) {
        spawnDust(W * 0.56 - 20 * S, laneY - 2, 1, 45);
      }
      if (game.phaseT >= 0.36) beginWrestle();
      return;
    }

    if (phase === 'wrestle') {
      game.elapsed += dt;
      updateTimerDisplay(false);
      game.phaseT += dt;

      game.runSpeed = Math.max(0, game.runSpeed - (30 + game.wrench * 0.95) * dt);
      game.steerPhase += Math.max(90, game.runSpeed) * dt * 0.044;
      scrollX += game.runSpeed * 0.55 * dt;
      game.horseDrift += 195 * dt;

      game.tiltHold -= dt;
      if (game.tiltHold <= 0) game.tiltTarget = damp(game.tiltTarget, 0, 9, dt);
      game.tilt = damp(game.tilt, game.tiltTarget, 13, dt);

      if (game.wrench > 0) game.wrench = Math.max(0, game.wrench - 1.1 * dt);
      updateWrenchMeter();

      game.dustTimer -= dt;
      if (game.dustTimer <= 0) {
        game.dustTimer = 0.11 + Math.random() * 0.08;
        spawnDust(W * 0.56 - 52 * S * Math.random(), laneY - 2, 2, 36 + game.wrench * 0.25);
      }
      if (Math.random() < dt * 2.6) shake = Math.max(shake, 1.4);
      setExcitementTarget(clamp(0.5 + game.wrench / 165, 0.5, 0.95));

      if (game.wrench >= 100) finishRun();
      return;
    }

    if (phase === 'finish') {
      game.phaseT += dt;
      game.runSpeed = Math.max(0, game.runSpeed - 460 * dt);
      game.horseDrift += 160 * dt;
      scrollX += game.runSpeed * 0.4 * dt;
      game.dustTimer -= dt;
      if (game.phaseT < 0.9 && game.dustTimer <= 0) {
        game.dustTimer = 0.08;
        spawnDust(W * 0.56 - 28 * S, laneY - 2, 2, 82);
      }
      setExcitementTarget(1);
      if (game.phaseT > 1.55 && !game.resultsShown) {
        game.resultsShown = true;
        showResults();
      }
      return;
    }

    if (phase === 'results') {
      game.phaseT += dt;
      game.celebration += dt;
      setExcitementTarget(0.82);
      return;
    }
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------

  var lastTs = 0;

  function frame(ts) {
    var dt = (ts - lastTs) / 1000;
    if (!isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05);
    lastTs = ts;
    update(dt);
    render(ts / 1000);
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () {
    setTimeout(resize, 120);
  });

  soundBtn.textContent = soundEnabled ? 'SOUND ON' : 'SOUND OFF';
  soundBtn.classList.toggle('muted', !soundEnabled);
  soundBtn.setAttribute('aria-pressed', soundEnabled ? 'false' : 'true');

  if ('serviceWorker' in navigator) {
    try {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    } catch (err) {}
  }

  resize();
  showMenu();
  lastTs = performance.now();
  requestAnimationFrame(frame);
})();
