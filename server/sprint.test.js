"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { step, remaining, outcome, distance } = require("./sprint");
function snake(x, y, dx, dy) {
  return { body: [{ x, y }], nextDirection: { x: dx, y: dy }, alive: true };
}
function race(a, b) {
  return { snakes: [a, b], scores: [0, 0], food: { x: 10, y: 10 } };
}
test("Sprint wraps all edges, including across the shortest route to food", () => {
  const m = race(snake(1, 3, -1, 0), snake(23, 7, 1, 0));
  step(m, 25, 1);
  assert.deepEqual(
    m.snakes.map((s) => s.body[0].x),
    [23, 1],
  );
  const v = race(snake(5, 1, 0, -1), snake(6, 23, 0, 1));
  step(v, 25, 1);
  assert.deepEqual(
    v.snakes.map((s) => s.body[0].y),
    [23, 1],
  );
  assert.equal(distance(1, 23, 23), 1);
});
test("A crossing jumps one snake without any extra movement or deaths", () => {
  const m = race(snake(9, 10, 1, 0), snake(11, 10, -1, 0));
  step(m, 25, 1);
  assert.deepEqual(m.scores, [1, 1]);
  assert.equal(m.snakes.filter((s) => s.jump).length, 1);
  assert(m.snakes.every((s) => s.alive && s.body.length === 2));
  const n = race(snake(4, 3, 1, 0), snake(5, 3, -1, 0));
  step(n, 25, 1);
  assert.equal(n.snakes.filter((s) => s.jump).length, 1);
  const z = race(snake(6, 3, 1, 0), snake(7, 6, 0, 1));
  z.snakes[1].body.push({ x: 7, y: 3 }, { x: 7, y: 2 });
  step(z, 25, 1);
  assert(z.snakes[0].jump);
  z.snakes[0].body.push({ x: 8, y: 3 });
  step(z, 25, 2);
  assert(z.snakes.every((s) => s.alive));
});
test("Exactly three minutes of play then the next decisive fruit", () => {
  assert.deepEqual(
    [0, 1, 179999, 180000, 181000].map(remaining),
    [180, 180, 1, 0, 0],
  );
  const m = race(snake(9, 10, 1, 0), snake(11, 10, -1, 0));
  assert.equal(outcome({ scores: [0, 2] }, 179999), null);
  assert.equal(outcome({ scores: [0, 2] }, 180000).winner, 1);
  assert.equal(outcome(m, 180000), null);
  assert(m.overtime);
  step(m, 25, 180010);
  assert.equal(outcome(m, 180010), null);
  m.food = { x: 11, y: 10 };
  step(m, 25, 180200);
  assert.equal(outcome(m, 180200).winner, 0);
});
test("Cash Sprint queues cannot match classic or different currency players", () => {
  Object.assign(process.env, {
    DB_PATH: ":memory:",
    ARENA_CLOUD: "0",
    RENDER: "false",
  });
  const s = require("./store"),
    offers = [],
    wait = [],
    q = require("./queue")(
      wait,
      (c, m) => {
        if (m.type === "offer") offers.push(m);
      },
      () => {},
    );
  const check = s.finance.canPlay,
    balance = s.finance.balance;
  try {
    s.finance.canPlay = () => {};
    s.finance.balance = () => 20000;
    const join = (id, timed, mode) =>
      q.join({ accountId: id }, { timed, mode, amount: 600 });
    join("a", false, "USD");
    join("b", true, "USD");
    join("c", true, "GBP");
    assert.equal(offers.length, 0);
    join("d", true, "USD");
    assert.equal(offers.length, 2);
    assert(offers.every((o) => o.timed && o.currency === "USD"));
    s.beta.setControls({ timed: true });
    assert(s.beta.stopped("USD", true));
    assert.equal(s.beta.stopped("USD"), "");
    s.beta.setControls({ paid: true });
    assert(s.beta.stopped("USD", true));
  } finally {
    q.clear();
    s.finance.canPlay = check;
    s.finance.balance = balance;
  }
});
