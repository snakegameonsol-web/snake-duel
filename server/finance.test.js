const assert = require("node:assert/strict"),
  test = require("node:test");
process.env.DB_PATH = ":memory:";
process.env.ADMIN_ID = "admin";
const store = require("./store"),
  f = store.finance,
  sec = f.security;
test("Deposits, approval holds, receipts, MFA, limits and encrypted recovery", async () => {
  await store.initialize();
  for (const id of ["admin", "a"]) store.register(id, id);
  const c = {
      accountId: "a",
      authID: "a",
      country: "GB",
      rtt: 42,
      lastSeen: Date.now(),
    },
    op = (m) => f.operate(c, m),
    admin = (m) => f.operate({ accountId: "admin", country: "GB" }, m);
  const ref = crypto.randomUUID(),
    request = {
      op: "order",
      kind: "Deposit",
      method: "Test debit card",
      ref,
      n: 5000,
      c: "USD",
    };
  assert.throws(() => op(request));
  op({ op: "identity", age: 21, country: "GB", result: "Verified" });
  op(request);
  op(request);
  for (const state of ["Processing", "Completed", "Completed"])
    op({ op: "move", state, ref });
  const w = () => f.data("a").wallets[0];
  assert.equal(w().available, 5000);
  sec.prepare(c, "sample", "browser");
  const { secret } = await sec.setup(c),
    otp = new (require("otpauth").TOTP)({ secret });
  const now = Date.now();
  const codes = sec.validate(c, otp.generate({ timestamp: now - 30000 }));
  assert.throws(() =>
    sec.validate(c, otp.generate({ timestamp: now - 30000 })),
  );
  sec.register(c);
  const wd = {
    ...request,
    kind: "Withdraw",
    ref: crypto.randomUUID(),
    n: 400,
    code: otp.generate(),
  };
  op(wd);
  assert.equal(w().pending, 400);
  assert.throws(() => op({ op: "move", state: "Completed", ref: wd.ref }));
  admin({ op: "move", target: "a", state: "Rejected", ref: wd.ref });
  assert.equal(w().available, 5000);
  const next = crypto.randomUUID();
  op({ ...wd, ref: next, code: otp.generate({ timestamp: now + 30000 }) });
  admin({ op: "move", target: "a", state: "Completed", ref: next });
  assert.equal(w().available, 4600);
  assert.equal(w().pending, 0);
  sec.validate(c, codes[0], true);
  assert.throws(() => sec.validate(c, codes[0], true));
  assert.ok(f.overview().every((x) => !x.difference && !x.broken));
  op({
    op: "limits",
    c: "USD",
    minutes: 30,
    reminder: 10,
    values: {
      deposit0: 5000,
      deposit1: 0,
      deposit2: 0,
      entry: 1000,
      loss0: 500,
      loss1: 0,
      loss2: 0,
    },
  });
  assert.throws(() => op({ ...request, ref: crypto.randomUUID() }));
  f.canPlay(c, "USD", 400);
  assert.throws(() => f.canPlay(c, "USD", 600));
  op({ op: "pause", hours: 24 });
  assert.throws(() => f.canPlay(c, "USD", 400));
  f.put("!", "controls", { deposit: true });
  assert.throws(() => op({ ...request, ref: crypto.randomUUID() }));
  f.put("!", "controls", {});
  const replacement = await sec.setup(c, true);
  assert.throws(() => sec.validate(c, "invalid", false, true));
  const newOtp = new (require("otpauth").TOTP)({ secret: replacement.secret });
  const renewed = sec.validate(
    c,
    newOtp.generate({ timestamp: Date.now() - 30000 }),
    false,
    true,
  );
  assert.throws(() => sec.validate(c, codes[1], true));
  const fresh = sec.regenerate(c, newOtp.generate());
  assert.throws(() => sec.validate(c, renewed[0], true));
  sec.validate(c, fresh[0], true);
  store.finish(
    {
      id: "practice",
      mode: "Easy",
      accountIds: ["a"],
      solo: true,
      players: [{ name: "A" }],
      scores: [4],
      replayFrames: [],
    },
    null,
  );
  const pass = crypto.randomUUID(),
    bytes = store.snapshot(pass),
    { restore } = require("./backup");
  assert.throws(() => restore(bytes, "invalid", ":memory:"));
  assert.equal(restore(bytes, pass, ":memory:"), 4);
});
