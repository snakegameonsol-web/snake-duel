"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
process.env.DB_PATH = ":memory:";
process.env.RENDER = "false";
process.env.ARENA_CLOUD = "0";
process.env.ADMIN_ID = "boss";
const s = require("./store"),
  b = s.beta,
  f = s.finance;
test("Admission preserves legacy balances, grants once, supports one-time invitations and enforces UTC cap", async () => {
  await s.initialize();
  s.register("legacy", "Legacy");
  s.register("boss", "Admin");
  const view = { section: "Snake Speed" };
  const boss = { accountId: "boss" };
  assert.throws(() => b.handle({ accountId: "legacy" }, view));
  const initial = b.handle(boss, view);
  assert.equal(initial.profiles.timed.growth, 8);
  const update = {
    ...view,
    action: "saveSpeed",
    revision: initial.revision,
    profiles: initial.profiles,
  };
  assert.throws(() => b.handle(boss, update));
  assert.throws(() =>
    b.handle(boss, { ...update, revision: initial.revision + 1 }),
  );
  assert.deepEqual(b.handle(boss, view), initial);
  f.put("!", "beta", {
    access: "Invite Only",
    capacity: 2,
    initial: 10000,
    daily: 50000,
    round: 1,
  });
  b.admit("legacy");
  assert.equal(f.data("legacy").wallets[0].available, 0);
  assert.throws(() => b.admit("a", "invalid"));
  assert.ok(!s.user("a"));
  f.put("!", "invite:ABC", {
    expires: Date.now() + 30000,
    max: 1,
    users: [],
    round: 1,
  });
  b.admit("a", "abc");
  b.admit("a", "abc");
  assert.throws(() => b.admit("b", "abc"));
  assert.deepEqual(
    f.data("a").wallets.map((x) => x.available),
    [10000, 10000, 10000],
  );
  const c = { accountId: "a", country: "GB", agent: "Test Mobile" };
  f.operate(c, { op: "identity", age: 24, result: "Verified", country: "GB" });
  const req = {
    op: "order",
    kind: "Deposit",
    method: "Test debit card",
    c: "USD",
    n: 40000,
    ref: crypto.randomUUID(),
  };
  f.operate(c, req);
  for (const state of ["Processing", "Completed"])
    f.operate(c, { op: "move", ref: req.ref, state });
  assert.throws(
    () => f.operate(c, { ...req, n: 300, ref: crypto.randomUUID() }),
    /Daily/,
  );
  assert.ok(f.overview().every((x) => x.difference === 0 && !x.broken));
  assert.equal(
    b.handle(c, { section: "history", currency: "USD" }).items.length,
    2,
  );
  assert.throws(() => b.handle(c, { section: "Game Modes", action: "modes" }));
  b.active(c);
  b.handle(c, { section: "feedback", stars: [5, 4, 3, 4, 5] });
  b.handle(c, { section: "bug", text: "Example", consent: false });
  assert.equal(
    b.handle({ accountId: "boss" }, { section: "Player Feedback" }).averages[0]
      .score,
    5,
  );
  assert.equal(
    b.handle({ accountId: "boss" }, { section: "Bug Reports" }).items[0]
      .details,
    null,
  );
  assert.ok(
    b.handle(
      { accountId: "boss" },
      { section: "Archive", table: "Players", query: "legacy" },
    ).items.length,
  );
  assert.ok(
    b
      .handle({ accountId: "boss" }, { section: "Business Dashboard" })
      .report.at(-1).workingDatabaseMiB,
  );
  assert.equal(
    b.report("Business Dashboard", {}).find((x) => x.currency === "USD").gifts,
    100,
  );
});
test("Independent modes stop new games and persist reactivation events", () => {
  for (const [key, mode] of Object.entries({
    solo: "Normal",
    free: "Free",
    paid: "GBP",
    practice: "Practice · Expert",
  })) {
    b.setControls({ [key]: true });
    assert.match(b.stopped(mode), /temporarily unavailable/);
    assert.equal(b.stopped(key === "paid" ? "Free" : "USD"), "");
    b.setControls({ [key]: false });
    assert.equal(b.stopped(mode), "");
    assert.ok(b.availability().versions[key]);
  }
});
test("Practice never pays or awards XP and stores one human result", () => {
  const xp = s.club.summary("a").xp,
    amount = f.data("a").wallets[0].available;
  s.finish(
    {
      id: "bot-round",
      mode: "Practice · Normal",
      bot: "Normal",
      players: [{ name: "A" }, { name: "Bot" }],
      accountIds: ["a"],
      scores: [2, 0],
      snakes: [{ body: [1, 2, 3] }],
      elapsed: 12,
      replayFrames: [],
    },
    0,
  );
  assert.equal(s.club.summary("a").xp, xp);
  assert.equal(f.data("a").wallets[0].available, amount);
  assert.equal(b.stats("a")[0].wins, 1);
});

test("Every practice level turns away from a wall and stays on the board", () => {
  const steer = require("./bot"),
    dirs = {
      left: { x: -1, y: 0 },
      right: { x: 1, y: 0 },
      up: { x: 0, y: -1 },
      down: { x: 0, y: 1 },
    };
  for (const bot of ["Easy", "Normal", "Hard", "Expert"]) {
    const snake = {
      body: [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
      ],
      direction: dirs.left,
      nextDirection: dirs.left,
    };
    steer(
      {
        bot,
        snakes: [{ body: [{ x: 15, y: 15 }] }, snake],
        food: { x: 3, y: 4 },
      },
      25,
      dirs,
    );
    assert.deepEqual(snake.nextDirection, dirs.down);
  }
});
