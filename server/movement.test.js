"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const movement = require("./movement");
const sprint = require("./sprint");

for (const [name, options, base] of [
  ["Single Player Easy", { solo: true, mode: "Easy" }, 225],
  ["Single Player Normal", { solo: true, mode: "Normal" }, 160],
  ["Single Player Hard", { solo: true, mode: "Hard" }, 100],
  ["Free Duel", { mode: "Free" }, 160],
  ["Cash Duel", { mode: "USD" }, 160],
  ["Cash Sprint", { mode: "GBP", timed: true }, 160],
  ["Practice vs Bot", { bot: "Expert" }, 160],
]) {
  test(name + " speeds up at every fruit until the cap", () => {
    const match = {
      ...options,
      startedAt: 0,
      pausedDurationMs: 0,
      scores: [0],
      snakes: [{ lastMovedAt: 0 }],
    };
    let now = 0,
      prev = base + 1;
    for (let score = 0; score <= 30; score++) {
      match.scores[0] = score;
      const start = now;
      do {
        now += movement.delay(match, now, 25);
      } while (!movement.due(match, now)[0]);
      const elapsed = now - start;
      assert(elapsed >= 75);
      if (score === 0) assert.equal(elapsed, base);
      assert(prev === 75 ? elapsed === 75 : elapsed < prev);
      assert.equal(
        movement.multiplier(match, 0),
        Number((base / elapsed).toFixed(2)),
      );
      match.snakes[0].lastMovedAt = now;
      prev = elapsed;
    }
    assert.equal(prev, 75);
  });
}
test("Sprint keeps the other snake still until its deadline and preserves its queued turn", () => {
  const match = {
    timed: true,
    mode: "EUR",
    startedAt: 0,
    pausedDurationMs: 0,
    scores: [0, 0],
    food: { x: 3, y: 3 },
    snakes: [2, 12].map((x) => ({
      body: [{ x, y: 3 }],
      lastMovedAt: 0,
      nextDirection: { x: 1, y: 0 },
    })),
  };
  const move = (now) => sprint.step(match, 25, now, movement.due(match, now));
  move(160);
  assert.deepEqual(match.scores, [1, 0]);
  match.food = { x: 13, y: 4 };
  const second = match.snakes[1];
  second.turnLocked = true;
  second.nextDirection = { x: 0, y: 1 };
  assert.deepEqual(movement.due(match, 308), [true, false]);
  move(308);
  assert(second.turnLocked);
  assert.equal(second.lastMovedAt, 160);
  assert.deepEqual(second.body[0], { x: 13, y: 3 });
  move(320);
  assert.deepEqual(match.scores, [1, 1]);
  assert.equal(second.turnLocked, false);
  assert.equal(match.snakes[0].lastMovedAt, 308);
  for (const s of match.snakes) s.lastMovedAt = 5000;
  assert.deepEqual(movement.due(match, 5001), [false, false]);
  assert.deepEqual(movement.due(match, 5148), [true, true]);
});

test("Each speed profile applies to new games only, with separate score and cap per snake", () => {
  for (const [key, options] of Object.entries({
    Easy: { solo: true, mode: "Easy" },
    Normal: { solo: true, mode: "Normal" },
    Hard: { solo: true, mode: "Hard" },
    free: {},
    paid: { amount: 600 },
    timed: { amount: 600, timed: true },
    practice: { bot: "Expert" },
  })) {
    const profiles = movement.validate({
      ...movement.defaults,
      [key]: { start: 1.25, growth: 10, max: 1.5 },
    });
    const m = { ...options, scores: [0, 1] };
    m.speedProfile = movement.profile(m, profiles);
    profiles[key].start = 1;
    const base = movement.bases[key];
    assert.equal(movement.interval(m, 0), base / 1.25);
    assert.equal(movement.interval(m, 1), base / 1.375);
    assert.equal(movement.multiplier(m, 0), 1.25);
    m.scores[1] = 1000;
    assert.equal(movement.multiplier(m, 1), 1.5);
    assert.equal(movement.interval(m, 1), base / 1.5);
    assert.equal(movement.profile(m, profiles).start, 1);
  }
});
test("Speed editor rejects incomplete, unbounded and inconsistent rules", () => {
  assert.throws(() => movement.validate({}));
  for (const bad of [
    { start: 0 },
    { max: 0.99 },
    { growth: -1 },
    { growth: 101 },
    { growth: NaN },
    { max: 3.21 },
    { max: null },
    { start: 1.001 },
  ]) {
    assert.throws(() =>
      movement.validate({
        ...movement.defaults,
        paid: { ...movement.defaults.paid, ...bad },
      }),
    );
  }
});
