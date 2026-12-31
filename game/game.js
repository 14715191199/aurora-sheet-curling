/*
 * Aurora Sheet — Midnight Curling
 * An original top-down curling game: you (red) vs the CPU (gold),
 * 6 ends, 4 stones each per end, hammer, sweeping and full scoring.
 * Rendering + input live here; physics/scoring/AI live in curling-core.js.
 */
(function () {
  'use strict';
  var C = window.CurlingCore;
  var canvas = document.getElementById('game');
  if (!canvas || !canvas.getContext) {
    var fb = document.getElementById('fallback');
    if (fb) fb.hidden = false;
    return;
  }
  var ctx = canvas.getContext('2d');

  var W = 1280, H = 720;
  var SHEET = { left: 36, right: 1244, top: 126, bottom: 598 };
  var CENTER_Y = (SHEET.top + SHEET.bottom) / 2;      // 362
  var HOUSE = { x: 1052, y: CENTER_Y };
  var HACK = { x: 158, y: CENTER_Y };
  var HOG_X = 700;
  var BOUNDS = { left: SHEET.left, right: SHEET.right, top: SHEET.top, bottom: SHEET.bottom, backX: HOUSE.x + 152 };
  var ENDS_TOTAL = 6;
  var STONES_PER_TEAM = 4;
  var TEAM = {
    player: { name: 'YOU', color: '#e11d48', dark: '#881337', light: '#fda4af' },
    cpu: { name: 'CPU', color: '#f59e0b', dark: '#92400e', light: '#fde68a' }
  };

  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ---------------- state ---------------- */
  var S = null;
  function newMatch() {
    S = {
      end: 1,
      scores: { player: 0, cpu: 0 },
      endScores: [],
      hammer: 'cpu',               // CPU has hammer in end 1, you throw first
      stones: [],
      order: [],
      throwIndex: 0,
      phase: 'aim',                // aim | charge | slide | aiWait | banner | over
      aimAngle: -0.012,
      spin: 1.2,
      power: 0,
      powerDir: 1,
      aiShot: null,
      aiTimer: 0,
      delivered: null,
      sweep: 0,                    // 0..1 sweeping intensity
      brush: { x: 0, y: 0, visible: false, angle: 0 },
      trail: [],                   // brush-trail particles on the ice
      spray: [],                   // ice spray particles
      banner: null,                // {title, sub, timer, kind}
      message: 'Your throw — aim for the button.',
      counting: [],                // stones counting at end of end
      muted: false,
      demo: null,
      time: 0,
      stoneSeq: 0
    };
    startEnd();
  }

  function startEnd() {
    S.stones = [];
    S.counting = [];
    S.delivered = null;
    S.order = C.throwOrder(S.hammer, STONES_PER_TEAM);
    S.throwIndex = 0;
    beginTurn();
  }

  function currentTeam() { return S.order[Math.min(S.throwIndex, S.order.length - 1)]; }

  function stonesLeft(team) {
    var left = 0;
    for (var i = S.throwIndex; i < S.order.length; i++) if (S.order[i] === team) left++;
    return left;
  }

  function beginTurn() {
    S.sweep = 0;
    S.brush.visible = false;
    if (S.throwIndex >= S.order.length) { finishEnd(); return; }
    var team = currentTeam();
    if (team === 'player') {
      S.phase = 'aim';
      S.power = 0; S.powerDir = 1;
      S.message = 'Your throw — move mouse to aim, hold & release to deliver.';
    } else {
      S.phase = 'aiWait';
      S.aiTimer = 1.25;
      S.aiShot = C.chooseAiShot({
        stones: S.stones, house: HOUSE, hack: HACK, bounds: BOUNDS,
        stonesLeftCpu: stonesLeft('cpu'), stonesLeftPlayer: stonesLeft('player')
      });
      S.message = 'CPU is reading the ice…';
    }
  }

  function deliver(team, angle, speed, spin) {
    var s = C.makeStone(team, HACK.x, HACK.y);
    s.id = ++S.stoneSeq;
    s.vx = Math.cos(angle) * speed;
    s.vy = Math.sin(angle) * speed;
    s.spin = spin;
    s.delivered = true;
    s.moving = true;
    for (var i = 0; i < S.stones.length; i++) S.stones[i].delivered = false;
    S.stones.push(s);
    S.delivered = s;
    S.throwIndex++;
    S.phase = 'slide';
    S.sweep = 0;
    S.message = team === 'player'
      ? 'Sweep! Wiggle the mouse fast, or hold S, to carry it further.'
      : 'CPU stone away — sweep to bend its line, if you dare.';
    Sound.slide();
  }

  function settleDelivery() {
    var s = S.delivered;
    if (s && !s.out && !s.touched && s.x < HOG_X) {
      s.out = true;
      S.message = 'Hogged! The stone never crossed the hog line and is removed.';
    }
    S.delivered = null;
    S.brush.visible = false;
    beginTurn();
  }

  function finishEnd() {
    var res = C.scoreEnd(S.stones, HOUSE);
    S.counting = res.counting;
    if (res.scorer) S.scores[res.scorer] += res.points;
    S.endScores.push({
      player: res.scorer === 'player' ? res.points : 0,
      cpu: res.scorer === 'cpu' ? res.points : 0
    });
    var title, sub;
    if (!res.scorer) {
      title = 'Blank end';
      sub = 'No stone in the house. ' + TEAM[S.hammer].name + ' keeps the hammer.';
    } else {
      title = TEAM[res.scorer].name + ' score' + (res.scorer === 'player' ? '' : 's') + ' ' + res.points;
      sub = 'End ' + S.end + ' of ' + ENDS_TOTAL + '  ·  YOU ' + S.scores.player +
            ' — ' + S.scores.cpu + ' CPU';
    }
    S.banner = { title: title, sub: sub, timer: 3.4, kind: 'end', scorer: res.scorer };
    S.phase = 'banner';
    S.message = 'End complete.';
    Sound.chime(res.scorer === 'player');
    S.pendingHammer = C.nextHammer(S.hammer, res.scorer);
  }

  function advanceAfterBanner() {
    if (S.end >= ENDS_TOTAL) {
      S.phase = 'over';
      var p = S.scores.player, c = S.scores.cpu;
      S.banner = {
        title: p > c ? 'YOU WIN THE MATCH' : (c > p ? 'CPU WINS THE MATCH' : 'A DRAWN MATCH'),
        sub: 'Final score  YOU ' + p + ' — ' + c + ' CPU   ·   Press R or click NEW MATCH to play again',
        timer: 1e9, kind: 'final'
      };
      return;
    }
    S.end++;
    S.hammer = S.pendingHammer;
    S.banner = null;
    startEnd();
  }

  /* ---------------- sound (synthesised, no files) ---------------- */
  var Sound = (function () {
    var ac = null, slideGain = null;
    function ensure() {
      if (ac || S.muted) return ac;
      try {
        ac = new (window.AudioContext || window.webkitAudioContext)();
        var len = ac.sampleRate * 1.2;
        var buf = ac.createBuffer(1, len, ac.sampleRate);
        var d = buf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
        var src = ac.createBufferSource();
        src.buffer = buf; src.loop = true;
        var filt = ac.createBiquadFilter();
        filt.type = 'bandpass'; filt.frequency.value = 900; filt.Q.value = 0.7;
        slideGain = ac.createGain(); slideGain.gain.value = 0;
        src.connect(filt); filt.connect(slideGain); slideGain.connect(ac.destination);
        src.start();
      } catch (e) { ac = null; }
      return ac;
    }
    function tone(freq, dur, type, vol, when) {
      if (!ensure()) return;
      var t = ac.currentTime + (when || 0);
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.12, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + dur + 0.02);
    }
    return {
      unlock: function () { ensure(); if (ac && ac.state === 'suspended') ac.resume(); },
      slide: function () { ensure(); },
      setSlide: function (v) {
        if (slideGain) slideGain.gain.setTargetAtTime(S.muted ? 0 : v, ac.currentTime, 0.08);
      },
      clack: function (impact) {
        var v = Math.min(0.5, 0.08 + impact / 260);
        tone(1900 + Math.random() * 500, 0.07, 'triangle', v);
        tone(340, 0.09, 'sine', v * 0.8);
      },
      chime: function (good) {
        if (good) { tone(659, 0.22, 'sine', 0.14); tone(880, 0.3, 'sine', 0.14, 0.12); tone(1318, 0.4, 'sine', 0.1, 0.24); }
        else { tone(392, 0.25, 'sine', 0.12); tone(311, 0.35, 'sine', 0.12, 0.14); }
      }
    };
  })();

  /* ---------------- input ---------------- */
  var mouse = { x: 700, y: CENTER_Y, down: false, lastX: 700, lastY: CENTER_Y, speed: 0 };
  var keys = {};
  var buttons = [];   // {x,y,w,h,label,action} rebuilt every frame

  function toGame(ev) {
    var r = canvas.getBoundingClientRect();
    return {
      x: (ev.clientX - r.left) * W / r.width,
      y: (ev.clientY - r.top) * H / r.height
    };
  }

  canvas.addEventListener('mousemove', function (ev) {
    var p = toGame(ev);
    mouse.speed = Math.hypot(p.x - mouse.x, p.y - mouse.y);
    mouse.lastX = mouse.x; mouse.lastY = mouse.y;
    mouse.x = p.x; mouse.y = p.y;
    if ((S.phase === 'aim' || S.phase === 'charge') && !S.demo) {
      var a = Math.atan2(p.y - HACK.y, Math.max(60, p.x - HACK.x));
      S.aimAngle = C.clamp(a, -0.17, 0.17);
    }
    if (S.phase === 'slide' && mouse.down) {
      // Fast side-to-side mouse work = sweeping.
      S.sweep = C.clamp(S.sweep + mouse.speed / 260, 0, 1);
      S.brush.x = p.x; S.brush.y = p.y; S.brush.visible = true;
      S.brush.angle = Math.atan2(p.y - mouse.lastY, p.x - mouse.lastX);
    }
  });

  canvas.addEventListener('mousedown', function (ev) {
    Sound.unlock();
    var p = toGame(ev);
    mouse.x = p.x; mouse.y = p.y; mouse.down = true;
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
        b.action(); mouse.down = false; return;
      }
    }
    if (S.phase === 'banner') { advanceAfterBanner(); return; }
    if (S.phase === 'over') { newMatch(); return; }
    if (S.phase === 'aim' && !S.demo) {
      S.phase = 'charge'; S.power = 0; S.powerDir = 1;
    }
  });

  window.addEventListener('mouseup', function () {
    if (mouse.down && S.phase === 'charge' && !S.demo) throwPlayer();
    mouse.down = false;
  });

  function throwPlayer() {
    var speed = C.CONST.MIN_SPEED + S.power * (C.CONST.MAX_SPEED - C.CONST.MIN_SPEED);
    deliver('player', S.aimAngle, speed, S.spin);
  }

  window.addEventListener('keydown', function (ev) {
    var k = ev.key.toLowerCase();
    if (keys[k]) return;
    keys[k] = true;
    Sound.unlock();
    if (k === 'a' || k === 'q') S.spin = C.clamp(S.spin - 0.3, -3, 3);
    if (k === 'd' || k === 'e') S.spin = C.clamp(S.spin + 0.3, -3, 3);
    if (k === 'arrowup') { S.aimAngle = C.clamp(S.aimAngle - 0.004, -0.17, 0.17); ev.preventDefault(); }
    if (k === 'arrowdown') { S.aimAngle = C.clamp(S.aimAngle + 0.004, -0.17, 0.17); ev.preventDefault(); }
    if (k === 'arrowleft') S.spin = C.clamp(S.spin - 0.3, -3, 3);
    if (k === 'arrowright') S.spin = C.clamp(S.spin + 0.3, -3, 3);
    if (k === 'm') S.muted = !S.muted;
    if (k === 'r') newMatch();
    if (k === ' ' || k === 'enter') {
      ev.preventDefault();
      if (S.phase === 'banner') advanceAfterBanner();
      else if (S.phase === 'over') newMatch();
      else if (k === ' ' && S.phase === 'aim' && !S.demo) {
        S.phase = 'charge'; S.power = 0; S.powerDir = 1;
      }
    }
  });
  window.addEventListener('keyup', function (ev) {
    var k = ev.key.toLowerCase();
    keys[k] = false;
    if (k === ' ' && S.phase === 'charge' && !S.demo) throwPlayer();
  });

  /* ---------------- update ---------------- */
  function update(dt) {
    S.time += dt;
    // Fade brush trail + spray.
    for (var i = S.trail.length - 1; i >= 0; i--) {
      S.trail[i].life -= dt;
      if (S.trail[i].life <= 0) S.trail.splice(i, 1);
    }
    for (i = S.spray.length - 1; i >= 0; i--) {
      var p = S.spray[i];
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 0.92; p.vy *= 0.92;
      if (p.life <= 0) S.spray.splice(i, 1);
    }

    if (S.phase === 'charge') {
      S.power += S.powerDir * dt / 1.45;
      if (S.power >= 1) { S.power = 1; S.powerDir = -1; }
      if (S.power <= 0) { S.power = 0; S.powerDir = 1; }
    }

    if (S.phase === 'aiWait' && !S.demo) {
      S.aiTimer -= dt;
      if (S.aiTimer <= 0 && S.aiShot) {
        var shot = S.aiShot; S.aiShot = null;
        deliver('cpu', shot.angle, shot.speed, shot.spin);
      }
    }

    if (S.phase === 'slide') {
      // Holding S (or Space) sweeps with the broom auto-tracking the stone.
      var keySweep = keys['s'] || keys[' '];
      if (keySweep && S.delivered && !S.delivered.out) {
        S.sweep = C.clamp(S.sweep + dt * 2.6, 0, 0.92);
        var d = S.delivered;
        var sp = Math.max(1, C.speedOf(d));
        var px = -d.vy / sp, py = d.vx / sp;
        var wiggle = Math.sin(S.time * 26) * 26;
        S.brush.x = d.x + d.vx / sp * 34 + px * wiggle;
        S.brush.y = d.y + d.vy / sp * 34 + py * wiggle;
        S.brush.visible = true;
        S.brush.angle = Math.atan2(py, px);
      }
      S.sweep = Math.max(0, S.sweep - dt * (keySweep || mouse.down ? 0.25 : 1.5));
      var sweeping = S.sweep > 0.32;
      if (sweeping && S.brush.visible) spawnTrail();
      var events = C.stepPhysics(S.stones, dt, { sweeping: sweeping, bounds: BOUNDS });
      for (i = 0; i < events.length; i++) {
        Sound.clack(events[i].impact);
        spawnSpray(events[i].x, events[i].y, Math.min(22, 6 + events[i].impact / 9));
      }
      var dSpeed = S.delivered && !S.delivered.out ? C.speedOf(S.delivered) : 0;
      Sound.setSlide(Math.min(0.16, dSpeed / 2400) + (sweeping ? 0.05 : 0));
      if (!C.anyMoving(S.stones)) {
        Sound.setSlide(0);
        settleDelivery();
      }
    } else {
      Sound.setSlide(0);
    }

    if (S.phase === 'banner' && S.banner && !S.demo) {
      S.banner.timer -= dt;
      if (S.banner.timer <= 0) advanceAfterBanner();
    }
  }

  function spawnTrail() {
    for (var i = 0; i < 3; i++) {
      S.trail.push({
        x: S.brush.x + (Math.random() - 0.5) * 44,
        y: S.brush.y + (Math.random() - 0.5) * 16,
        r: 7 + Math.random() * 13,
        life: 1.5 + Math.random() * 0.9,
        max: 2.2
      });
    }
    if (S.trail.length > 420) S.trail.splice(0, S.trail.length - 420);
  }

  function spawnSpray(x, y, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = 24 + Math.random() * 90;
      S.spray.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35 + Math.random() * 0.4 });
    }
  }

  /* ---------------- pre-rendered ice texture ---------------- */
  var iceCanvas = document.createElement('canvas');
  iceCanvas.width = SHEET.right - SHEET.left;
  iceCanvas.height = SHEET.bottom - SHEET.top;
  (function paintIce() {
    var g = iceCanvas.getContext('2d');
    var w = iceCanvas.width, h = iceCanvas.height;
    var grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#dceefb');
    grad.addColorStop(0.5, '#f4faff');
    grad.addColorStop(1, '#d3e7f8');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    // Long skating sheen bands.
    var rng = mulberry32(20261231);
    for (var i = 0; i < 46; i++) {
      g.fillStyle = 'rgba(255,255,255,' + (0.02 + rng() * 0.045) + ')';
      var bw = 30 + rng() * 150;
      g.fillRect(rng() * w, 0, bw, h);
    }
    // Pebble texture.
    for (i = 0; i < 5200; i++) {
      g.fillStyle = rng() < 0.5 ? 'rgba(148,197,255,0.20)' : 'rgba(255,255,255,0.55)';
      g.beginPath();
      g.arc(rng() * w, rng() * h, 0.7 + rng() * 1.5, 0, 6.284);
      g.fill();
    }
    // Faint skate scratches.
    g.strokeStyle = 'rgba(125,178,232,0.16)';
    g.lineWidth = 1;
    for (i = 0; i < 90; i++) {
      var x = rng() * w, y = rng() * h, len = 24 + rng() * 130;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y + (rng() - 0.5) * 14); g.stroke();
    }
  })();

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function drawHouse(g, cx, cy, alpha) {
    var rings = [
      [C.CONST.HOUSE_R, '#2563eb'],
      [79, '#f8fafc'],
      [40, '#dc2626'],
      [13, '#f8fafc']
    ];
    g.save();
    g.globalAlpha = alpha;
    for (var i = 0; i < rings.length; i++) {
      g.beginPath();
      g.arc(cx, cy, rings[i][0], 0, 6.284);
      g.fillStyle = rings[i][1];
      g.fill();
      g.lineWidth = 1.6;
      g.strokeStyle = 'rgba(15,45,90,0.35)';
      g.stroke();
    }
    g.beginPath();
    g.arc(cx, cy, 3.4, 0, 6.284);
    g.fillStyle = '#1e3a8a';
    g.fill();
    g.restore();
  }

  function drawSheet() {
    // Arena backdrop.
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0a1734');
    bg.addColorStop(0.55, '#0b2148');
    bg.addColorStop(1, '#061026');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    // Aurora ribbons.
    var rng = mulberry32(77);
    for (var band = 0; band < 3; band++) {
      ctx.beginPath();
      for (var x = 0; x <= W; x += 32) {
        var y = 26 + band * 22 + Math.sin(x / 210 + band * 1.7 + S.time * 0.14) * 15;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = ['rgba(45,212,191,0.20)', 'rgba(96,165,250,0.16)', 'rgba(192,132,252,0.12)'][band];
      ctx.lineWidth = 17 - band * 4;
      ctx.stroke();
    }
    for (var i = 0; i < 90; i++) {
      ctx.fillStyle = 'rgba(226,240,255,' + (0.25 + rng() * 0.6) + ')';
      ctx.fillRect(rng() * W, rng() * 104, 1.6, 1.6);
    }
    // Sheet shadow + ice.
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, SHEET.left, SHEET.top, SHEET.right - SHEET.left, SHEET.bottom - SHEET.top, 16);
    ctx.fillStyle = '#eaf5ff';
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundRect(ctx, SHEET.left, SHEET.top, SHEET.right - SHEET.left, SHEET.bottom - SHEET.top, 16);
    ctx.clip();
    ctx.drawImage(iceCanvas, SHEET.left, SHEET.top);
    // Delivery-end house (faint) and target house.
    drawHouse(ctx, HACK.x, CENTER_Y, 0.22);
    drawHouse(ctx, HOUSE.x, HOUSE.y, 1);
    // Lines.
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(30,64,175,0.55)';
    ctx.beginPath(); ctx.moveTo(SHEET.left, CENTER_Y); ctx.lineTo(SHEET.right, CENTER_Y); ctx.stroke();
    ctx.strokeStyle = 'rgba(220,38,38,0.75)';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(HOG_X, SHEET.top); ctx.lineTo(HOG_X, SHEET.bottom); ctx.stroke();
    ctx.strokeStyle = 'rgba(30,64,175,0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(HOUSE.x, SHEET.top); ctx.lineTo(HOUSE.x, SHEET.bottom); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(BOUNDS.backX, SHEET.top); ctx.lineTo(BOUNDS.backX, SHEET.bottom); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(HACK.x - 92, SHEET.top); ctx.lineTo(HACK.x - 92, SHEET.bottom); ctx.stroke();
    // Hack footholds.
    ctx.fillStyle = '#334155';
    roundRect(ctx, HACK.x - 34, CENTER_Y - 30, 30, 9, 4); ctx.fill();
    roundRect(ctx, HACK.x - 34, CENTER_Y + 21, 30, 9, 4); ctx.fill();
    // Labels on the ice.
    ctx.fillStyle = 'rgba(30,64,175,0.62)';
    ctx.font = '700 13px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('HOG LINE', HOG_X, SHEET.top + 20);
    ctx.fillText('TEE LINE', HOUSE.x, SHEET.top + 20);
    ctx.fillText('BACK LINE', BOUNDS.backX, SHEET.bottom - 12);
    ctx.restore();
    // Sheet border.
    roundRect(ctx, SHEET.left, SHEET.top, SHEET.right - SHEET.left, SHEET.bottom - SHEET.top, 16);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(191,225,255,0.75)';
    ctx.stroke();
  }

  function drawTrail() {
    for (var i = 0; i < S.trail.length; i++) {
      var t = S.trail[i];
      var a = Math.max(0, t.life / t.max) * 0.55;
      var g = ctx.createRadialGradient(t.x, t.y, 0, t.x, t.y, t.r * 2.1);
      g.addColorStop(0, 'rgba(255,255,255,' + a + ')');
      g.addColorStop(0.6, 'rgba(186,230,253,' + a * 0.55 + ')');
      g.addColorStop(1, 'rgba(186,230,253,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(t.x, t.y, t.r * 2.1, t.r * 0.95, 0, 0, 6.284);
      ctx.fill();
    }
  }

  function drawStone(s) {
    var r = C.CONST.STONE_R;
    var team = TEAM[s.team];
    // Shadow.
    ctx.beginPath();
    ctx.ellipse(s.x + 3, s.y + 6, r * 0.98, r * 0.82, 0, 0, 6.284);
    ctx.fillStyle = 'rgba(15,45,90,0.30)';
    ctx.fill();
    // Granite body.
    var g = ctx.createRadialGradient(s.x - r * 0.38, s.y - r * 0.42, r * 0.15, s.x, s.y, r);
    g.addColorStop(0, '#f1f5f9');
    g.addColorStop(0.45, '#b6c2cf');
    g.addColorStop(0.82, '#64748b');
    g.addColorStop(1, '#475569');
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, 6.284);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(30,41,59,0.65)';
    ctx.stroke();
    // Granite speckles (stable per stone).
    var rng = mulberry32((s.id || 1) * 7919);
    ctx.fillStyle = 'rgba(51,65,85,0.5)';
    for (var i = 0; i < 16; i++) {
      var a = rng() * 6.284, d = rng() * r * 0.8;
      ctx.beginPath();
      ctx.arc(s.x + Math.cos(a) * d, s.y + Math.sin(a) * d, 0.9 + rng(), 0, 6.284);
      ctx.fill();
    }
    // Team colour band.
    ctx.beginPath();
    ctx.arc(s.x, s.y, r * 0.72, 0, 6.284);
    ctx.lineWidth = r * 0.30;
    ctx.strokeStyle = team.color;
    ctx.stroke();
    // Handle.
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle || 0);
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 2;
    roundRect(ctx, -r * 0.52, -r * 0.20, r * 1.04, r * 0.40, r * 0.20);
    var hg = ctx.createLinearGradient(0, -r * 0.2, 0, r * 0.2);
    hg.addColorStop(0, team.light);
    hg.addColorStop(0.45, team.color);
    hg.addColorStop(1, team.dark);
    ctx.fillStyle = hg;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    roundRect(ctx, -r * 0.40, -r * 0.13, r * 0.8, r * 0.10, r * 0.05);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fill();
    ctx.restore();
    // Counting highlight at end of end.
    if (S.counting.indexOf(s) >= 0) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, r + 6 + Math.sin(S.time * 5) * 1.6, 0, 6.284);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(250,204,21,0.95)';
      ctx.stroke();
    }
  }

  function drawBroom() {
    if (!S.brush.visible) return;
    var x = S.brush.x, y = S.brush.y;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(S.brush.angle || 0);
    // Motion streaks.
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2;
    for (var i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(-34 - Math.abs(i) * 5, i * 8);
      ctx.lineTo(26, i * 8);
      ctx.stroke();
    }
    // Handle.
    ctx.strokeStyle = '#7c4a21';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-58, -34); ctx.stroke();
    // Brush head.
    roundRect(ctx, -30, -11, 60, 22, 8);
    var g = ctx.createLinearGradient(0, -11, 0, 11);
    g.addColorStop(0, '#0ea5e9');
    g.addColorStop(1, '#075985');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(224,242,254,0.85)';
    ctx.lineWidth = 1.4;
    for (i = -24; i <= 24; i += 6) {
      ctx.beginPath(); ctx.moveTo(i, 8); ctx.lineTo(i + 3, 15); ctx.stroke();
    }
    ctx.restore();
    if (S.sweep > 0.32) {
      ctx.font = '900 25px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(8,47,73,0.85)';
      ctx.strokeText('SWEEP!', x, y - 34);
      ctx.fillStyle = '#fef08a';
      ctx.fillText('SWEEP!', x, y - 34);
    }
  }

  function drawTrajectory(team, angle, speed, spin, alpha) {
    var sim = C.simulatePath(HACK, angle, speed, spin, S.stones, BOUNDS, false);
    ctx.save();
    ctx.globalAlpha = alpha;
    for (var i = 2; i < sim.points.length; i += 2) {
      var p = sim.points[i];
      var t = i / sim.points.length;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.4 - t * 1.2, 0, 6.284);
      ctx.fillStyle = TEAM[team].color;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.stroke();
    }
    // Predicted rest marker.
    ctx.beginPath();
    ctx.arc(sim.rest.x, sim.rest.y, C.CONST.STONE_R * 0.72, 0, 6.284);
    ctx.lineWidth = 2.4;
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = TEAM[team].dark;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function teamChip(x, y, team, alignRight) {
    var t = TEAM[team];
    var hasHammer = S.hammer === team;
    ctx.save();
    ctx.font = '900 21px "Segoe UI", Arial, sans-serif';
    var label = t.name + '  ' + S.scores[team];
    var w = ctx.measureText(label).width;
    var badgeW = hasHammer ? 86 : 0;
    var totalW = w + 34 + (hasHammer ? badgeW + 10 : 0);
    var x0 = alignRight ? x - totalW : x;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, x0, y);
    ctx.beginPath(); ctx.arc(x0 + w + 17, y - 7, 9, 0, 6.284);
    ctx.fillStyle = t.color; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.stroke();
    if (hasHammer) {
      var bx = x0 + w + 34;
      roundRect(ctx, bx, y - 17, badgeW, 20, 10);
      ctx.fillStyle = '#facc15'; ctx.fill();
      ctx.font = '800 12px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#422006';
      ctx.fillText('🔨 HAMMER', bx + badgeW / 2, y - 3);
    }
    // Remaining-stone pips on the second row.
    var left = stonesLeft(team);
    ctx.font = '700 11px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(186,230,253,0.85)';
    ctx.fillText('stones', x0, y + 24);
    for (var i = 0; i < STONES_PER_TEAM; i++) {
      ctx.beginPath(); ctx.arc(x0 + 52 + i * 21, y + 20, 7.5, 0, 6.284);
      ctx.fillStyle = i < left ? t.color : 'rgba(148,163,184,0.28)';
      ctx.fill();
      ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.stroke();
    }
    ctx.restore();
  }

  function drawHud() {
    // Top bar.
    roundRect(ctx, 36, 22, W - 72, 84, 16);
    var g = ctx.createLinearGradient(0, 22, 0, 106);
    g.addColorStop(0, 'rgba(15,35,75,0.94)');
    g.addColorStop(1, 'rgba(8,20,48,0.94)');
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(147,197,253,0.35)'; ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = '900 27px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#f0f9ff';
    ctx.fillText('AURORA SHEET', 58, 58);
    ctx.font = '700 14px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('MIDNIGHT CURLING · 极光冰壶', 59, 82);

    // Centre: end + score.
    ctx.textAlign = 'center';
    ctx.font = '900 17px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('END ' + Math.min(S.end, ENDS_TOTAL) + ' / ' + ENDS_TOTAL, W / 2, 50);
    ctx.font = '900 34px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(S.scores.player + '  —  ' + S.scores.cpu, W / 2, 90);
    // Per-end mini scoreboard.
    ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = 'rgba(186,230,253,0.85)';
    var line = '';
    for (var e = 0; e < ENDS_TOTAL; e++) {
      var es = S.endScores[e];
      line += 'E' + (e + 1) + ' ' + (es ? es.player + ':' + es.cpu : '–') + '   ';
    }
    ctx.fillText(line.trim(), W / 2, 104 - 0);

    teamChip(322, 56, 'player', false);
    teamChip(958, 56, 'cpu', true);

    // Buttons (top-right inside bar is crowded; put at far right).
    buttons = [];
    addButton(1092, 34, 62, 30, S.muted ? 'SOUND ✕' : 'SOUND ♪', function () { S.muted = !S.muted; });
    addButton(1162, 34, 62, 30, 'RESTART', function () { newMatch(); });
    ctx.font = '600 11px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = 'rgba(186,230,253,0.75)';
    ctx.textAlign = 'center';
    ctx.fillText('M mute · R restart', 1158, 84);
  }

  function addButton(x, y, w, h, label, action) {
    buttons.push({ x: x, y: y, w: w, h: h, label: label, action: action });
    roundRect(ctx, x, y, w, h, 9);
    ctx.fillStyle = 'rgba(56,130,246,0.28)';
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = 'rgba(147,197,253,0.65)';
    ctx.stroke();
    ctx.font = '800 12px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText(label, x + w / 2, y + h / 2 + 4);
  }

  function drawBottomBar() {
    roundRect(ctx, 36, 612, W - 72, 88, 16);
    var g = ctx.createLinearGradient(0, 612, 0, 700);
    g.addColorStop(0, 'rgba(15,35,75,0.94)');
    g.addColorStop(1, 'rgba(8,20,48,0.94)');
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(147,197,253,0.35)'; ctx.stroke();

    // Power meter.
    var mx = 58, my = 648, mw = 330, mh = 20;
    ctx.textAlign = 'left';
    ctx.font = '900 14px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('POWER', mx, 640);
    var drawPower = (C.CONST.DRAW_SPEED - C.CONST.MIN_SPEED) / (C.CONST.MAX_SPEED - C.CONST.MIN_SPEED);
    roundRect(ctx, mx, my, mw, mh, 10);
    ctx.fillStyle = 'rgba(30,58,95,0.9)'; ctx.fill();
    var pg = ctx.createLinearGradient(mx, 0, mx + mw, 0);
    pg.addColorStop(0, '#22c55e'); pg.addColorStop(0.55, '#facc15'); pg.addColorStop(1, '#ef4444');
    ctx.save();
    roundRect(ctx, mx, my, mw, mh, 10); ctx.clip();
    ctx.fillStyle = pg;
    ctx.fillRect(mx, my, mw * (S.phase === 'charge' || S.demo ? Math.max(S.power, 0.02) : 0.02), mh);
    ctx.restore();
    // Draw-weight zone.
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(mx + mw * drawPower - 1.5, my - 5, 3, mh + 10);
    ctx.font = '800 11px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DRAW', mx + mw * drawPower, my + mh + 16);
    ctx.fillText('TAKEOUT →', mx + mw - 34, my + mh + 16);

    // Curl meter.
    var cx0 = 452, cw = 210;
    ctx.textAlign = 'left';
    ctx.font = '900 14px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('CURL  (A / D)', cx0, 640);
    roundRect(ctx, cx0, my, cw, mh, 10);
    ctx.fillStyle = 'rgba(30,58,95,0.9)'; ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(cx0 + cw / 2 - 1, my + 2, 2, mh - 4);
    var curlPos = cx0 + cw / 2 + (S.spin / 3) * (cw / 2 - 12);
    ctx.beginPath(); ctx.arc(curlPos, my + mh / 2, 9, 0, 6.284);
    ctx.fillStyle = '#38bdf8'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#f0f9ff'; ctx.stroke();
    ctx.font = '800 11px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText('◀ bends up', cx0 + 36, my + mh + 16);
    ctx.fillText('bends down ▶', cx0 + cw - 40, my + mh + 16);

    // Sweep meter.
    var sx = 706, sw = 150;
    ctx.textAlign = 'left';
    ctx.font = '900 14px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('SWEEP', sx, 640);
    roundRect(ctx, sx, my, sw, mh, 10);
    ctx.fillStyle = 'rgba(30,58,95,0.9)'; ctx.fill();
    ctx.save();
    roundRect(ctx, sx, my, sw, mh, 10); ctx.clip();
    ctx.fillStyle = S.sweep > 0.32 ? '#facc15' : '#64748b';
    ctx.fillRect(sx, my, sw * S.sweep, mh);
    ctx.restore();
    ctx.font = '800 11px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText('wiggle mouse / hold S', sx + sw / 2, my + mh + 16);

    // Message + controls.
    ctx.textAlign = 'left';
    ctx.font = '800 16px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#fef9c3';
    wrapText(S.message, 892, 642, 332, 20, 2);
    ctx.font = '600 12px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = 'rgba(186,230,253,0.85)';
    ctx.fillText('Aim: mouse · Throw: hold & release · Curl: A/D', 892, 690);
  }

  function wrapText(text, x, y, maxW, lh, maxLines) {
    var words = String(text).split(' ');
    var line = '', lines = 0;
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + ' ' + words[i] : words[i];
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, y + lines * lh);
        lines++; line = words[i];
        if (lines >= maxLines) return;
      } else line = test;
    }
    if (line && lines < maxLines) ctx.fillText(line, x, y + lines * lh);
  }

  function drawBanner() {
    if (!S.banner || (S.phase !== 'banner' && S.phase !== 'over')) return;
    ctx.save();
    ctx.fillStyle = 'rgba(4,12,32,0.58)';
    ctx.fillRect(0, 0, W, H);
    var bw = 640, bh = 196, bx = (W - bw) / 2, by = 238;
    roundRect(ctx, bx, by, bw, bh, 22);
    var g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, 'rgba(23,52,110,0.97)');
    g.addColorStop(1, 'rgba(10,26,60,0.97)');
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(125,211,252,0.8)'; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = '900 44px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(S.banner.title, W / 2, by + 74);
    ctx.font = '700 19px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(S.banner.sub, W / 2, by + 114);
    // Scoreboard table.
    ctx.font = '800 15px "Segoe UI", Arial, sans-serif';
    var colW = 64, tx = W / 2 - (ENDS_TOTAL * colW) / 2;
    for (var e = 0; e < ENDS_TOTAL; e++) {
      var es = S.endScores[e];
      ctx.fillStyle = 'rgba(186,230,253,0.8)';
      ctx.fillText('END ' + (e + 1), tx + e * colW + colW / 2, by + 148);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(es ? es.player + ' : ' + es.cpu : '–', tx + e * colW + colW / 2, by + 172);
    }
    ctx.restore();
  }

  function draw() {
    drawSheet();
    drawTrail();
    // Trajectory previews.
    if (S.phase === 'aim' || S.phase === 'charge') {
      var speed = S.phase === 'charge'
        ? C.CONST.MIN_SPEED + S.power * (C.CONST.MAX_SPEED - C.CONST.MIN_SPEED)
        : C.CONST.DRAW_SPEED;
      drawTrajectory('player', S.aimAngle, speed, S.spin, 0.95);
      // Stone waiting in the hack.
      var ghost = C.makeStone('player', HACK.x, HACK.y);
      ghost.id = 999; ghost.angle = S.spin * 0.4;
      drawStone(ghost);
    }
    if (S.phase === 'aiWait' && S.aiShot) {
      drawTrajectory('cpu', S.aiShot.angle, S.aiShot.speed, S.aiShot.spin, 0.55);
      var cg = C.makeStone('cpu', HACK.x, HACK.y);
      cg.id = 998; cg.angle = S.aiShot.spin * 0.4;
      drawStone(cg);
    }
    var sorted = S.stones.slice().sort(function (a, b) { return a.y - b.y; });
    for (var i = 0; i < sorted.length; i++) {
      if (!sorted[i].out) drawStone(sorted[i]);
    }
    // Ice spray.
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (i = 0; i < S.spray.length; i++) {
      var p = S.spray[i];
      ctx.globalAlpha = Math.min(1, p.life * 2);
      ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, 6.284); ctx.fill();
    }
    ctx.globalAlpha = 1;
    drawBroom();
    drawHud();
    drawBottomBar();
    drawBanner();
  }

  /* ---------------- staged demo scenes (for screenshots) ---------------- */
  function place(team, x, y, angle) {
    var s = C.makeStone(team, x, y);
    s.id = ++S.stoneSeq;
    s.angle = angle || 0;
    S.stones.push(s);
    return s;
  }

  function applyDemo(name) {
    S.demo = name;
    S.muted = true;
    if (name === 'aim') {
      S.end = 3; S.scores = { player: 4, cpu: 3 };
      S.endScores = [{ player: 3, cpu: 0 }, { player: 1, cpu: 3 }];
      S.hammer = 'cpu'; S.order = C.throwOrder(S.hammer, STONES_PER_TEAM);
      S.throwIndex = 4; S.phase = 'aim';
      place('cpu', 1040, 338, 0.6);
      place('player', 1080, 394, -0.4);
      place('cpu', 902, 326, 1.1);
      place('player', 988, 432, 0.2);
      S.aimAngle = -0.021; S.spin = 1.4; S.power = 0.43;
      S.message = 'Your throw — bend it around the guard to the button.';
    } else if (name === 'sweep') {
      S.end = 2; S.scores = { player: 2, cpu: 2 };
      S.endScores = [{ player: 2, cpu: 0 }];
      S.hammer = 'player'; S.order = C.throwOrder(S.hammer, STONES_PER_TEAM);
      S.throwIndex = 3; S.phase = 'slide';
      place('cpu', 1052, 362, 0.3);
      place('player', 1008, 412, -0.7);
      place('cpu', 918, 298, 0.9);
      var d = place('player', 588, 334, 0.5);
      d.delivered = true; d.vx = 190; d.vy = 9; d.spin = 1.6;
      S.delivered = d;
      S.sweep = 0.94; S.power = 0.5; S.spin = 1.6;
      S.brush = { x: 646, y: 322, visible: true, angle: -0.35 };
      var rng = mulberry32(4242);
      for (var i = 0; i < 110; i++) {
        var t = i / 110;
        S.trail.push({
          x: 360 + t * 292 + (rng() - 0.5) * 30,
          y: 300 + t * 30 + Math.sin(t * 22) * 17 + (rng() - 0.5) * 14,
          r: 8 + rng() * 13, life: 1.1 + t * 1.1, max: 2.2
        });
      }
      S.message = 'Sweep! Warm the ice to carry the stone to the house.';
    } else if (name === 'house') {
      S.end = 5; S.scores = { player: 5, cpu: 5 };
      S.endScores = [
        { player: 2, cpu: 0 }, { player: 0, cpu: 3 },
        { player: 3, cpu: 0 }, { player: 0, cpu: 2 }
      ];
      S.hammer = 'cpu'; S.order = C.throwOrder(S.hammer, STONES_PER_TEAM);
      S.throwIndex = 6; S.phase = 'charge';
      place('cpu', 1052, 362, 0.4);
      place('player', 1022, 328, -0.5);
      place('cpu', 1088, 400, 0.8);
      place('player', 972, 436, 0.1);
      place('cpu', 916, 300, 1.2);
      place('player', 1118, 318, -0.9);
      S.aimAngle = -0.007; S.spin = 0.35; S.power = 0.82;
      S.message = 'Takeout weight — clear the gold stone off the button!';
    } else if (name === 'score') {
      S.end = 4; S.scores = { player: 6, cpu: 4 };
      S.endScores = [
        { player: 2, cpu: 0 }, { player: 0, cpu: 3 },
        { player: 2, cpu: 0 }, { player: 2, cpu: 1 }
      ];
      S.hammer = 'cpu'; S.order = C.throwOrder(S.hammer, STONES_PER_TEAM);
      S.throwIndex = 8; S.phase = 'banner';
      var a = place('player', 1046, 356, 0.5);
      var b = place('player', 1076, 388, -0.3);
      place('cpu', 1012, 404, 0.9);
      place('cpu', 1104, 330, 0.2);
      place('player', 952, 300, 1.0);
      place('cpu', 918, 420, -0.6);
      S.counting = [a, b];
      S.banner = {
        title: 'YOU score 2',
        sub: 'End 4 of 6  ·  YOU 6 — 4 CPU  ·  hammer passes to CPU',
        timer: 1e9, kind: 'end', scorer: 'player'
      };
      S.message = 'Two red stones count. Click to start the next end.';
    }
  }

  /* ---------------- boot + main loop ---------------- */
  newMatch();
  var params = new URLSearchParams(window.location.search);
  var demo = params.get('demo');
  if (demo) applyDemo(demo);
  window.__aurora = { state: function () { return S; }, newMatch: newMatch };

  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    if (S.demo) S.time += dt;   // staged scene: render only, physics frozen
    else update(dt);
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
