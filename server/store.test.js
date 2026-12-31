const { test } = require("node:test");
const assert = require("node:assert/strict");
process.env.DB_PATH = ":memory:";
process.env.ADMIN_ID = "admin";
const { register, hold, finish, action } = require("./store");
const deposit = (id, currency, amount, kind = "Deposit") =>
  action(id, {
    type: "wallet",
    requestId: crypto.randomUUID(),
    amount,
    currency,
    kind,
  });
const get = (id) => action(id, { type: "data" });
const total = (id, c = "USD") =>
  get(id).balances.find((x) => x.currency === c)?.total || 0;
for (const id of ["a", "b", "admin"]) register(id, id);
test("minimum, currency isolation, transaction rollback, draw and commission", () => {
  assert.throws(() => deposit("a", "USD", 299));
  assert.throws(() => deposit("a", "CAD", 300));
  deposit("a", "GBP", 300);
  deposit("a", "EUR", 500);
  deposit("a", "USD", 5000);
  assert.throws(() => deposit("a", "GBP", 299, "Withdraw"));
  deposit("a", "GBP", 300, "Withdraw");
  assert.equal(total("a", "GBP"), 0);
  assert.equal(total("a", "EUR"), 500);
  assert.throws(() => hold("bad", "a", "b", "USD", 600));
  assert.equal(total("a"), 5000);
  deposit("b", "USD", 1200);
  const m = {
    id: "tie",
    mode: "USD",
    players: [{ name: "A" }, { name: "B" }],
    accountIds: ["a", "b"],
    scores: [2, 2],
    replayFrames: [],
  };
  hold(m.id, "a", "b", "USD", 600);
  finish(m, null);
  assert.equal(
    get("admin").admin.revenue.find((x) => x.currency === "USD").total,
    1200,
  );
  assert.equal(total("a"), 4400);
  assert.equal(total("b"), 600);
  assert.throws(() => finish(m, null));
  m.id = "win";
  hold(m.id, "a", "b", "USD", 600);
  finish(m, 0);
  assert.equal(total("a"), 4928);
  assert.equal(get("a").club.cupRank.played, 0);
  assert.equal(total("b"), 0);
  assert.equal(
    get("admin").admin.revenue.find((x) => x.currency === "USD").total,
    1272,
  );
  assert.equal(get("a").admin, null);
  assert.throws(() => action("a", { type: "block", id: "b" }));
  assert.equal(get("admin").admin.revenue[0].total, 1272);
  assert.throws(() => action("admin", { type: "replay", ref: "tie" }));
  assert.equal(
    action("admin", { type: "replay", ref: "tie", review: true }).type,
    "replay",
  );
});

test("only the administrator may resolve tickets", () => {
  action("a", { type: "support", msg: "test" });
  const ticket = get("admin").admin.tickets[0].ticket;
  const request = { type: "resolve", ticket, closed: true };
  assert.throws(() => action("b", request));
  assert.equal(action("admin", request).admin.summary.open, 0);
  assert.equal(
    action("admin", { ...request, closed: false }).admin.summary.open,
    1,
  );
});

test("retries and suspended account checks", () => {
  const m = {
    type: "wallet",
    requestId: crypto.randomUUID(),
    currency: "GBP",
    kind: "Deposit",
    amount: 450,
  };
  const before = total("b", "GBP");
  action("b", m);
  action("b", m);
  assert.equal(total("b", "GBP"), before + 450);
  assert.throws(() => action("b", { ...m, amount: 550 }));
  assert.throws(() => action("b", { ...m, requestId: null }));
  action("admin", { type: "block", id: "b" });
  assert.throws(() => deposit("b", "GBP", 500));
  action("admin", { type: "block", id: "b" });
});
test("admin-only player details, independent histories and paging", () => {
  const { playerDetails } = require("./store");
  const m = { id: "b", section: "transactions", page: 0 };
  assert.throws(() => playerDetails("a", m));
  assert.throws(() => playerDetails("admin", { ...m, id: "absent" }));
  assert.throws(() => playerDetails("admin", { ...m, page: -1 }));
  for (let i = 0; i < 12; i++) deposit("b", "EUR", 300 + i);
  const first = playerDetails("admin", m);
  assert.equal(first.records.length, 10);
  assert.equal(first.more, true);
  assert.equal(first.records[0].amount, 311);
  assert.equal(
    playerDetails("admin", { ...m, page: 1 }).records[0].amount,
    301,
  );
  assert.ok(first.records.every((x) => x.id === "b"));
  const games = playerDetails("admin", { ...m, section: "matches" });
  assert.equal(games.stats.losses, 1);
  assert.equal(games.stats.draws, 1);
  assert.equal(games.stats.wins, 0);
  assert.ok(games.records.every((x) => x.id === "b"));
});

test("Interrupted games return both entries once and never credit the house", () => {
  for (const id of ["left", "right"]) {
    register(id, id);
    deposit(id, "EUR", 900);
  }
  const m = {
    id: "refund",
    mode: "EUR",
    accountIds: ["left", "right"],
    players: [{ name: "A" }, { name: "B" }],
    scores: [2, 1],
    reason: "Technical interruption",
    replayFrames: [],
  };
  const before = get("admin").admin.revenue;
  hold(m.id, ...m.accountIds, m.mode, 600);
  finish(m, null, true);
  assert.throws(() => finish(m, null, true));
  assert.throws(() => hold(m.id, ...m.accountIds, m.mode, 600));
  for (const id of m.accountIds) {
    assert.equal(total(id, "EUR"), 900);
    assert.equal(get(id).history[0].result, "Refund");
  }
  assert.deepEqual(get("admin").admin.revenue, before);
});
test("Ticket ownership, replies and administrator controls", () => {
  const config = {
    type: "configure",
    minimum: 400,
    maximum: 5000,
    entry: 100,
    fee: 8,
    maintenance: true,
  };
  assert.throws(() => action("a", config));
  assert.throws(() => action("admin", { ...config, fee: 101 }));
  assert.throws(() =>
    action("a", {
      type: "support",
      category: "Dispute",
      ref: "refund",
      msg: "test",
    }),
  );
  action("left", {
    type: "support",
    category: "Dispute",
    ref: "refund",
    msg: "test",
  });
  const ticket = get("left").inbox[0].ticket;
  const reply = { type: "respond", ticket, reply: "Reviewed" };
  assert.throws(() => action("right", reply));
  action("admin", reply);
  assert.equal(get("left").inbox[0].reply, "Reviewed");
  assert.equal(get("right").inbox.length, 0);
  assert.equal(action("admin", config).settings.maintenance, 1);
  assert.throws(() => deposit("a", "USD", 300));
});
