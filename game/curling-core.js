/*
 * Aurora Sheet — core curling physics, scoring and AI aim.
 * Pure logic only: no DOM, no rendering. Loaded by the browser as a
 * classic script (works from file://) and by Node tests via require().
 */
(function (root) {
  'use strict';

  var CONST = {
    STONE_R: 17,
    HOUSE_R: 118,
    FRICTION: 46,          // px / s^2, constant ice deceleration
    CURL_K: 10,            // lateral acceleration scale from spin
    RESTITUTION: 0.94,     // stone-on-stone bounciness
    MIN_SPEED: 150,        // slowest delivery (px/s)
    MAX_SPEED: 470,        // fastest delivery (px/s)
    DRAW_SPEED: 288,       // speed that stops near the button from the hack
    STOP_EPS: 4            // below this speed a stone is at rest
  };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
  function speedOf(s) { return Math.sqrt(s.vx * s.vx + s.vy * s.vy); }

  function makeStone(team, x, y) {
    return {
      team: team,            // 'player' | 'cpu'
      x: x, y: y, vx: 0, vy: 0,
      spin: 0,               // -3..3, sign = curl direction
      angle: 0,              // handle rotation for rendering
      moving: false,
      out: false,            // removed from play
      delivered: false,      // this stone was the one just thrown
      touched: false         // made contact during this delivery
    };
  }

  /*
   * Advance every stone by dt seconds.
   * opts: { sweeping: bool, bounds: {left,right,top,bottom,backX} }
   * Returns list of collision events {a, b, impact} for sound/particles.
   */
  function stepPhysics(stones, dt, opts) {
    opts = opts || {};
    var events = [];
    var sub = Math.max(1, Math.ceil(dt / (1 / 240)));
    var h = dt / sub;
    for (var k = 0; k < sub; k++) {
      var i, s;
      for (i = 0; i < stones.length; i++) {
        s = stones[i];
        if (s.out) continue;
        var sp = speedOf(s);
        if (sp <= 0) { s.moving = false; continue; }
        s.moving = true;
        var ux = s.vx / sp, uy = s.vy / sp;
        // Curl: lateral acceleration, stronger as the stone slows.
        var curlScale = opts.sweeping && s.delivered ? 0.6 : 1;
        var lat = s.spin * CONST.CURL_K * (70 / (sp + 70)) * curlScale;
        s.vx += -uy * lat * h;
        s.vy += ux * lat * h;
        // Friction (sweeping warms the ice: less friction).
        var fric = CONST.FRICTION * (opts.sweeping && s.delivered ? 0.9 : 1);
        var nsp = Math.max(0, speedOf(s) - fric * h);
        if (nsp <= CONST.STOP_EPS && sp < 26) {
          s.vx = 0; s.vy = 0; s.moving = false;
        } else {
          var cur = speedOf(s) || 1;
          s.vx *= nsp / cur; s.vy *= nsp / cur;
          s.x += s.vx * h; s.y += s.vy * h;
          s.angle += s.spin * h * 0.55;
        }
      }
      // Collisions (equal mass, impulse with restitution).
      for (i = 0; i < stones.length; i++) {
        for (var j = i + 1; j < stones.length; j++) {
          var a = stones[i], b = stones[j];
          if (a.out || b.out) continue;
          var dx = b.x - a.x, dy = b.y - a.y;
          var d = Math.sqrt(dx * dx + dy * dy);
          var minD = CONST.STONE_R * 2;
          if (d === 0 || d >= minD) continue;
          var nx = dx / d, ny = dy / d;
          var overlap = (minD - d) / 2;
          a.x -= nx * overlap; a.y -= ny * overlap;
          b.x += nx * overlap; b.y += ny * overlap;
          var rvx = b.vx - a.vx, rvy = b.vy - a.vy;
          var vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            var impulse = -(1 + CONST.RESTITUTION) * vn / 2;
            a.vx -= impulse * nx; a.vy -= impulse * ny;
            b.vx += impulse * nx; b.vy += impulse * ny;
            // A little spin rubs off on contact.
            a.spin *= 0.82; b.spin *= 0.82;
            a.touched = true; b.touched = true;
            if (k === 0) events.push({ a: a, b: b, impact: -vn, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
          }
        }
      }
      // Boundaries.
      if (opts.bounds) {
        var bd = opts.bounds;
        for (i = 0; i < stones.length; i++) {
          s = stones[i];
          if (s.out) continue;
          if (s.y < bd.top + CONST.STONE_R * 0.4 || s.y > bd.bottom - CONST.STONE_R * 0.4 ||
              s.x > bd.backX || s.x < bd.left - CONST.STONE_R) {
            s.out = true; s.vx = 0; s.vy = 0; s.moving = false;
          }
        }
      }
    }
    return events;
  }

  function anyMoving(stones) {
    for (var i = 0; i < stones.length; i++) {
      if (!stones[i].out && speedOf(stones[i]) > CONST.STOP_EPS) return true;
    }
    return false;
  }

  /*
   * Simulate a delivery without touching the real stones.
   * Returns sampled points for the trajectory preview and the rest position.
   * Other stones are treated as obstacles: the preview stops at first contact.
   */
  function simulatePath(start, angle, speed, spin, obstacles, bounds, sweeping) {
    var ghost = makeStone('ghost', start.x, start.y);
    ghost.vx = Math.cos(angle) * speed;
    ghost.vy = Math.sin(angle) * speed;
    ghost.spin = spin;
    ghost.delivered = true;
    var pts = [{ x: ghost.x, y: ghost.y }];
    var dt = 1 / 60;
    for (var t = 0; t < 14; t += dt) {
      stepPhysics([ghost], dt, { sweeping: !!sweeping, bounds: bounds });
      if (t % (dt * 3) < dt) pts.push({ x: ghost.x, y: ghost.y });
      if (ghost.out) break;
      var hit = false;
      for (var i = 0; i < (obstacles || []).length; i++) {
        var o = obstacles[i];
        if (!o.out && dist(ghost, o) < CONST.STONE_R * 2) { hit = true; break; }
      }
      if (hit) { pts.push({ x: ghost.x, y: ghost.y }); break; }
      if (speedOf(ghost) <= CONST.STOP_EPS) break;
    }
    pts.push({ x: ghost.x, y: ghost.y });
    return { points: pts, rest: { x: ghost.x, y: ghost.y }, out: ghost.out };
  }

  /*
   * Score an end. Only stones touching the house count.
   * Returns { scorer: 'player'|'cpu'|null, points, counting: [stones] }.
   */
  function scoreEnd(stones, house) {
    var inHouse = stones.filter(function (s) {
      return !s.out && dist(s, house) <= CONST.HOUSE_R + CONST.STONE_R;
    }).sort(function (a, b) { return dist(a, house) - dist(b, house); });
    if (!inHouse.length) return { scorer: null, points: 0, counting: [] };
    var scorer = inHouse[0].team;
    var counting = [];
    for (var i = 0; i < inHouse.length; i++) {
      if (inHouse[i].team !== scorer) break;
      counting.push(inHouse[i]);
    }
    return { scorer: scorer, points: counting.length, counting: counting };
  }

  /* Who throws next / hammer bookkeeping for one end. */
  function throwOrder(hammerTeam, stonesPerTeam) {
    var first = hammerTeam === 'player' ? 'cpu' : 'player';
    var order = [];
    for (var i = 0; i < stonesPerTeam; i++) { order.push(first); order.push(hammerTeam); }
    return order;
  }

  /* Hammer for the next end: scoring team gives it up, blank end keeps it. */
  function nextHammer(currentHammer, scorer) {
    if (!scorer) return currentHammer;
    return scorer === 'player' ? 'cpu' : 'player';
  }

  function gaussian(rng) {
    var u = 0, v = 0;
    while (!u) u = rng();
    while (!v) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /*
   * Pick the CPU's shot.
   * ctx: { stones, house, hack, stonesLeftCpu, stonesLeftPlayer, rng }
   * Returns { angle, speed, spin, kind: 'draw'|'takeout'|'guard', target }
   */
  function chooseAiShot(ctx) {
    var rng = ctx.rng || Math.random;
    var house = ctx.house, hack = ctx.hack;
    var live = ctx.stones.filter(function (s) { return !s.out; });
    var playerInHouse = live.filter(function (s) {
      return s.team === 'player' && dist(s, house) <= CONST.HOUSE_R + CONST.STONE_R;
    }).sort(function (a, b) { return dist(a, house) - dist(b, house); });
    var cpuInHouse = live.filter(function (s) {
      return s.team === 'cpu' && dist(s, house) <= CONST.HOUSE_R + CONST.STONE_R;
    });
    var best = scoreEnd(live, house);

    var kind, target, speed, spin;
    var wantTakeout = playerInHouse.length > 0 &&
      (best.scorer === 'player' || playerInHouse.length >= 2) &&
      rng() < 0.82;
    if (wantTakeout) {
      kind = 'takeout';
      target = playerInHouse[0];
      // Aim slightly through the stone so it leaves the house.
      speed = CONST.DRAW_SPEED + 118 + rng() * 26;
      spin = (rng() < 0.5 ? -1 : 1) * (0.4 + rng() * 0.5);
    } else if (!cpuInHouse.length && ctx.stonesLeftCpu > 1 && rng() < 0.3) {
      kind = 'guard';
      target = { x: house.x - CONST.HOUSE_R - 58, y: house.y + (rng() - 0.5) * 70 };
      speed = CONST.DRAW_SPEED - 34;
      spin = (rng() < 0.5 ? -1 : 1) * (1 + rng());
    } else {
      kind = 'draw';
      // Draw to the button, or tuck behind a guard / beside own stone.
      var off = cpuInHouse.length ? (rng() - 0.5) * 90 : (rng() - 0.5) * 44;
      target = { x: house.x + (rng() - 0.5) * 30, y: house.y + off };
      speed = CONST.DRAW_SPEED + (rng() - 0.5) * 10;
      spin = (rng() < 0.5 ? -1 : 1) * (1.2 + rng() * 1.1);
    }

    // Compensate aim for the expected curl so the stone bends onto target:
    // simulate, measure lateral miss, correct the angle once.
    var angle = Math.atan2(target.y - hack.y, target.x - hack.x);
    for (var iter = 0; iter < 2; iter++) {
      var sim = simulatePath(hack, angle, speed, spin, [], ctx.bounds, false);
      var miss = sim.rest.y - target.y;
      var run = Math.max(200, sim.rest.x - hack.x);
      angle -= Math.atan2(miss, run);
    }
    // Human-like error: moderate, sometimes costly.
    angle += gaussian(rng) * 0.0038;
    speed *= 1 + gaussian(rng) * 0.016;
    speed = clamp(speed, CONST.MIN_SPEED, CONST.MAX_SPEED);
    return { angle: angle, speed: speed, spin: spin, kind: kind, target: target };
  }

  var api = {
    CONST: CONST,
    clamp: clamp,
    dist: dist,
    speedOf: speedOf,
    makeStone: makeStone,
    stepPhysics: stepPhysics,
    anyMoving: anyMoving,
    simulatePath: simulatePath,
    scoreEnd: scoreEnd,
    throwOrder: throwOrder,
    nextHammer: nextHammer,
    chooseAiShot: chooseAiShot
  };

  root.CurlingCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
