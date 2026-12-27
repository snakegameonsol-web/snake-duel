"use strict";
const assert = require("node:assert/strict");
process.env.RENDER = "false";
process.env.ARENA_CLOUD = "0";
process.env.DB_PATH = ":memory:";
process.env.ADMIN_ID = "manager";
const store = require("./store"),
  f = store.finance,
  sec = f.security;
const manager = { accountId: "manager", country: "GB" };
const counts = { deposit: 0, withdraw: 0, settle: 0, refund: 0, retry: 0 };
async function run() {
  await store.initialize();
  f.put("!", "beta", { daily: 1000000 });
  store.register("manager", "manager");
  const original = Date.now;
  let now = original();
  Date.now = () => now;
  for (let i = 0; i < 100; i++) {
    const ids = ["a" + i, "b" + i],
      c = ["USD", "EUR", "GBP"][i % 3];
    for (const id of ids) {
      store.register(id, id);
      const p = { accountId: id, authID: id, country: "GB" },
        op = (m) => f.operate(p, m);
      op({ op: "identity", age: 22, country: "GB", result: "Verified" });
      const { secret } = await sec.setup(p),
        otp = new (require("otpauth").TOTP)({ secret });
      sec.validate(p, otp.generate({ timestamp: now }));
      for (let j = 0; j < 50; j++) {
        const ref = crypto.randomUUID(),
          req = {
            op: "order",
            kind: "Deposit",
            method: "Test debit card",
            ref,
            n: 5000,
            c,
          };
        op(req);
        op({ op: "move", ref, state: "Processing" });
        op({ op: "move", ref, state: "Completed" });
        counts.deposit++;
        if (j % 2) continue;
        op(req);
        op({ op: "move", ref, state: "Completed" });
        counts.retry++;
        now += 30000;
        const wd = crypto.randomUUID();
        op({
          ...req,
          kind: "Withdraw",
          ref: wd,
          n: 300,
          code: otp.generate({ timestamp: now }),
        });
        f.operate(manager, {
          op: "move",
          ref: wd,
          target: id,
          state: j % 4 ? "Rejected" : "Completed",
        });
        counts.withdraw++;
      }
    }
    for (let j = 0; j < 150; j++) {
      const id = crypto.randomUUID(),
        cancel = j >= 100;
      store.hold(id, ...ids, c, 600);
      store.finish(
        {
          id,
          mode: c,
          players: ids.map((name) => ({ name })),
          accountIds: ids,
          scores: [1, 1],
          replayFrames: [],
        },
        j % 5 ? j % 2 : null,
        cancel,
      );
      counts[cancel ? "refund" : "settle"]++;
    }
  }
  Date.now = original;
  assert.deepEqual(counts, {
    deposit: 10000,
    withdraw: 5000,
    settle: 10000,
    refund: 5000,
    retry: 5000,
  });
  const result = f.overview();
  console.log(counts, result);
  for (const x of result)
    assert.equal(Math.abs(x.difference) + x.broken + x.pending + x.locked, 0);
  assert.equal(
    result.reduce((a, x) => a + x.commission, 0),
    8000 * 72,
  );
  assert.equal(
    result.reduce((a, x) => a + x.draws, 0),
    2000 * 1200,
  );
  assert.equal(
    result.reduce((a, x) => a + x.deposits, 0),
    50000000,
  );
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
