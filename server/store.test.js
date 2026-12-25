const { test } = require("node:test");
const assert = require("node:assert/strict");
process.env.DB_PATH = ":memory:";
process.env.ADMIN_ID = "admin";
const { register, hold, finish, action } = require("./store");
const deposit = (id, currency, amount, kind = "Deposit") =>
  action(id, { type: "wallet", amount, currency, kind });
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
  assert.equal(total("house"), 1200);
  assert.equal(total("a"), 4400);
  assert.equal(total("b"), 600);
  assert.throws(() => finish(m, null));
  m.id = "win";
  hold(m.id, "a", "b", "USD", 600);
  finish(m, 0);
  assert.equal(total("a"), 4928);
  assert.equal(total("b"), 0);
  assert.equal(total("house"), 1272);
  assert.equal(get("a").admin, null);
  assert.throws(() => action("a", { type: "block", id: "b" }));
  assert.equal(get("admin").admin.revenue[0].total, 1272);
  assert.throws(() => action("admin", { type: "replay", ref: "tie" }));
});
