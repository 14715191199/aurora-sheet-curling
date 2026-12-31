import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../game/curling-core.js');

const HACK = { x: 158, y: 362 };
const HOUSE = { x: 1052, y: 362 };
const BOUNDS = { left: 36, right: 1244, top: 126, bottom: 598, backX: 1204 };

test('draw weight stops near the button', () => {
  const r = C.simulatePath(HACK, 0, C.CONST.DRAW_SPEED, 0, [], BOUNDS, false);
  assert.ok(Math.abs(r.rest.x - HOUSE.x) < 30, `rest x=${r.rest.x}`);
  assert.ok(Math.abs(r.rest.y - HOUSE.y) < 5, `rest y=${r.rest.y}`);
});

test('spin curls the stone sideways, sign flips direction', () => {
  const down = C.simulatePath(HACK, 0, C.CONST.DRAW_SPEED, 2, [], BOUNDS, false);
  const up = C.simulatePath(HACK, 0, C.CONST.DRAW_SPEED, -2, [], BOUNDS, false);
  assert.ok(down.rest.y > HOUSE.y + 25, `down y=${down.rest.y}`);
  assert.ok(up.rest.y < HOUSE.y - 25, `up y=${up.rest.y}`);
});

test('sweeping carries the stone further and straightens it', () => {
  const plain = C.simulatePath(HACK, 0, C.CONST.DRAW_SPEED, 1.5, [], BOUNDS, false);
  const swept = C.simulatePath(HACK, 0, C.CONST.DRAW_SPEED, 1.5, [], BOUNDS, true);
  assert.ok(swept.rest.x > plain.rest.x + 40, `${swept.rest.x} vs ${plain.rest.x}`);
  assert.ok(Math.abs(swept.rest.y - HOUSE.y) < Math.abs(plain.rest.y - HOUSE.y));
});

test('collision transfers momentum and can knock a stone out', () => {
  const target = C.makeStone('cpu', HOUSE.x, HOUSE.y);
  const shooter = C.makeStone('player', HOUSE.x - 120, HOUSE.y);
  shooter.vx = 380; shooter.delivered = true;
  const stones = [target, shooter];
  for (let t = 0; t < 6 && C.anyMoving(stones); t += 1 / 60) {
    C.stepPhysics(stones, 1 / 60, { bounds: BOUNDS });
  }
  assert.ok(target.x > HOUSE.x + 60, `target moved to ${target.x}`);
  assert.ok(shooter.touched && target.touched);
});

test('stones leaving the sheet are removed', () => {
  const s = C.makeStone('player', HOUSE.x, HOUSE.y);
  s.vx = 420;
  for (let t = 0; t < 6 && !s.out; t += 1 / 60) {
    C.stepPhysics([s], 1 / 60, { bounds: BOUNDS });
  }
  assert.equal(s.out, true);
});

test('scoring counts only stones closer than the best opponent stone', () => {
  const stones = [
    Object.assign(C.makeStone('player', HOUSE.x + 10, HOUSE.y), {}),
    C.makeStone('player', HOUSE.x - 40, HOUSE.y + 20),
    C.makeStone('cpu', HOUSE.x + 70, HOUSE.y - 30),
    C.makeStone('player', HOUSE.x - 300, HOUSE.y) // outside the house
  ];
  const res = C.scoreEnd(stones, HOUSE);
  assert.equal(res.scorer, 'player');
  assert.equal(res.points, 2);
  assert.equal(res.counting.length, 2);
});

test('blank end scores nobody; hammer rules', () => {
  assert.deepEqual(C.scoreEnd([], HOUSE), { scorer: null, points: 0, counting: [] });
  assert.equal(C.nextHammer('cpu', null), 'cpu');       // blank: hammer stays
  assert.equal(C.nextHammer('cpu', 'cpu'), 'player');   // scorer gives it up
  assert.equal(C.nextHammer('cpu', 'player'), 'cpu');
});

test('throw order: non-hammer first, hammer throws last', () => {
  assert.deepEqual(
    C.throwOrder('cpu', 4),
    ['player', 'cpu', 'player', 'cpu', 'player', 'cpu', 'player', 'cpu']
  );
});

test('AI draws into the house on an empty sheet most of the time', () => {
  let inHouse = 0;
  const trials = 60;
  for (let i = 0; i < trials; i++) {
    const shot = C.chooseAiShot({
      stones: [], house: HOUSE, hack: HACK, bounds: BOUNDS,
      stonesLeftCpu: 4, stonesLeftPlayer: 4
    });
    const r = C.simulatePath(HACK, shot.angle, shot.speed, shot.spin, [], BOUNDS, false);
    if (Math.hypot(r.rest.x - HOUSE.x, r.rest.y - HOUSE.y) <= C.CONST.HOUSE_R + C.CONST.STONE_R) inHouse++;
  }
  assert.ok(inHouse >= trials * 0.55, `only ${inHouse}/${trials} AI draws reached the house`);
});

test('AI attempts a takeout when the player sits on the button', () => {
  const stones = [C.makeStone('player', HOUSE.x, HOUSE.y)];
  let takeouts = 0;
  for (let i = 0; i < 40; i++) {
    const shot = C.chooseAiShot({
      stones, house: HOUSE, hack: HACK, bounds: BOUNDS,
      stonesLeftCpu: 3, stonesLeftPlayer: 3
    });
    if (shot.kind === 'takeout') takeouts++;
  }
  assert.ok(takeouts >= 24, `only ${takeouts}/40 takeouts`);
});

test('a full 6-end match completes with consistent scoring and hammer', () => {
  let hammer = 'cpu';
  const totals = { player: 0, cpu: 0 };
  for (let end = 1; end <= 6; end++) {
    const order = C.throwOrder(hammer, 4);
    assert.equal(order[order.length - 1], hammer, 'hammer throws last');
    const stones = [];
    order.forEach((team, i) => {
      const shot = C.chooseAiShot({
        stones, house: HOUSE, hack: HACK, bounds: BOUNDS,
        stonesLeftCpu: order.slice(i).filter(t => t === 'cpu').length,
        stonesLeftPlayer: order.slice(i).filter(t => t === 'player').length
      });
      const s = C.makeStone(team, HACK.x, HACK.y);
      s.vx = Math.cos(shot.angle) * shot.speed;
      s.vy = Math.sin(shot.angle) * shot.speed;
      s.spin = shot.spin; s.delivered = true;
      stones.push(s);
      for (let t = 0; t < 20 && C.anyMoving(stones); t += 1 / 60) {
        C.stepPhysics(stones, 1 / 60, { bounds: BOUNDS });
      }
      s.delivered = false;
      if (!s.out && !s.touched && s.x < 700) s.out = true; // hog rule
    });
    const res = C.scoreEnd(stones, HOUSE);
    if (res.scorer) {
      totals[res.scorer] += res.points;
      assert.ok(res.points >= 1 && res.points <= 4);
      assert.notEqual(C.nextHammer(hammer, res.scorer), res.scorer,
        'scoring team must give up the hammer');
    }
    hammer = C.nextHammer(hammer, res.scorer);
  }
  assert.ok(totals.player + totals.cpu > 0, 'somebody should score in 6 ends');
});
