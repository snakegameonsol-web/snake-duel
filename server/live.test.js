"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
Object.assign(process.env, {
  DB_PATH: ":memory:",
  RENDER: "false",
  ARENA_CLOUD: "0",
  ADMIN_ID: "boss",
});
const s = require("./store"),
  b = s.beta,
  l = b.live;
test("Private live round, five seats, existing users, telemetry and receipts", async () => {
  await s.initialize();
  b.admit("legacy");
  const before = s.finance.data("legacy").wallets;
  l.prepare();
  l.prepare();
  b.admit("legacy");
  assert.deepEqual(s.finance.data("legacy").wallets, before);
  const read = () =>
    b.handle({ accountId: "boss" }, { section: "Live Testing" });
  assert.throws(() => l.dashboard({ accountId: "legacy" }, {}));
  const codes = read().codes;
  assert.equal(new Set(codes.map((x) => x.value)).size, 5);
  assert.equal(l.summary().available, 5);
  assert(!l.validate("bad"));
  for (const [i, x] of codes.entries()) {
    assert(l.validate(x.value));
    assert(l.validate(x.value));
    b.admit("seat" + i, x.value);
    assert(!l.validate(x.value));
    assert.throws(() => b.admit("another", x.value));
  }
  assert.equal(l.summary().available, 0);
  assert.equal(read().members.length, 5);
  for (const [id, w, cancel] of [
    ["win", 0, false],
    ["draw", null, false],
    ["fault", null, true],
    ["free", 1, false],
  ]) {
    const accountIds = ["seat0", "seat1"],
      players = accountIds.map((accountId, playerIndex) => ({
        accountId,
        playerIndex,
        name: accountId,
        rtt: 25,
      }));
    const m = {
      id,
      mode: id === "free" ? "Free" : "USD",
      amount: id === "free" ? 0 : 600,
      players,
      accountIds,
      scores: [1, 0],
      elapsed: 20,
      replayFrames: [],
    };
    if (m.amount) s.hold(id, ...accountIds, m.mode, m.amount);
    l.begin(m);
    const c = { ...players[0], match: m };
    l.sample(c, 75);
    l.drop(c);
    l.resume(m, 0);
    l.diagnostic("offline", c);
    s.finish(m, w, cancel);
  }
  const out = read();
  assert.equal(out.summary.credit, 2);
  assert.equal(out.summary.free, 1);
  assert.equal(out.summary.refunds, 1);
  assert.equal(out.summary.settlementAlerts, 0);
  assert.equal(out.items[0].players[0].mean, 50);
  assert.equal(out.errors[0].count, 4);
});
test("Round controls require verification and preserve prior results", () => {
  const c = { accountId: "boss", authID: "boss" };
  const act = (action, extra = {}) =>
    l.dashboard(c, { action, number: 1, ...extra });
  assert.throws(() => act("pause"));
  const verify = s.finance.security.validate;
  try {
    s.finance.security.validate = () => {};
    assert.equal(act("pause").summary.status, "Paused");
    assert.equal(act("resume").summary.status, "Active");
    assert.deepEqual(
      act("targets", { targets: [20, 10, 2] }).round.targets,
      [20, 10, 2],
    );
    assert.equal(act("drill", { ref: "win" }).summary.drills, 1);
    assert.throws(() => act("new", { places: 5, days: 7 }));
    act("pause");
    const n = act("new", { places: 5, days: 7 });
    assert.equal(n.prior[0].credit, 2);
    assert.equal(n.members.length, 0);
    assert.equal(n.codes.length, 5);
    b.admit("seat0");
    assert.equal(l.summary().available, 5);
    const r = l.current();
    s.finance.put("!", "live", { ...r, end: Date.now() - 1 });
    assert(!l.validate(n.codes[0].value));
    assert.throws(() => b.admit("late", n.codes[0].value));
  } finally {
    s.finance.security.validate = verify;
  }
});
