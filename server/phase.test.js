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
  admin = { accountId: "boss" };
const query = (section, m = {}) => b.handle(admin, { section, ...m });
test("Simulate later cohorts without opening the live site", async () => {
  await s.initialize();
  b.live.prepare();
  const codes = query("Live Testing").codes;
  codes.forEach((x, i) => b.admit("p" + i, x.value));
  const wallets = s.finance.data("p0").wallets;
  const verify = s.finance.security.validate;
  try {
    s.finance.security.validate = () => {};
    for (const places of [10, 20, 50]) {
      const number = b.live.current().number;
      query("Live Testing", { action: "pause", number });
      const next = query("Live Testing", {
        action: "new",
        number,
        places,
        days: 7,
      });
      assert.equal(next.codes.length, places);
      assert.equal(new Set(next.codes.map((x) => x.value)).size, places);
      assert.equal(next.summary.registered, 0);
      for (const [i, x] of next.codes.entries())
        b.admit("round" + places + "-" + i, x.value);
      assert.equal(b.live.summary().available, 0);
    }
  } finally {
    s.finance.security.validate = verify;
  }
  assert.deepEqual(s.finance.data("p0").wallets, wallets);
});
test("Staff-only aggregate reporting, session and fair play signals", () => {
  for (const section of [
    "Activity Trends",
    "Fair Play Review",
    "Launch Readiness",
  ])
    assert.throws(() => b.handle({ accountId: "p0" }, { section }));
  b.active({ accountId: "p0", agent: "Mobile", country: "GB" });
  b.closeSession(Date.now() - 120000);
  for (let i = 0; i < 5; i++) {
    const m = {
      id: "case" + i,
      mode: "USD",
      amount: 600,
      players: [{ name: "A" }, { name: "B" }],
      accountIds: ["p0", "p1"],
      scores: [1, 0],
      elapsed: 30,
      replayFrames: [],
    };
    s.hold(m.id, "p0", "p1", "USD", 600);
    s.finish(m, 0, false);
  }
  const before = s.finance.data("p0").wallets;
  assert.equal(query("Fair Play Review").pairs[0].games, 5);
  const t = query("Activity Trends");
  assert.equal(t.summary.today, 1);
  assert.equal(t.summary.mobile, "100.0%");
  assert.equal(t.summary.meanSessionMinutes, "2.0");
  assert.equal(t.revenue[0].summary.today, 3.6);
  assert.equal(t.entries[0].seats, 10);
  assert.deepEqual(s.finance.data("p0").wallets, before);
  assert.equal(
    query("Launch Readiness").checks.find((c) => c.label === "Real payments")
      .status,
    "Disabled",
  );
});
test("Match receipts are linked only for participants. Changes retain a timeline", () => {
  for (const id of ["p0", "p2"])
    b.handle(
      { accountId: id },
      {
        section: "bug",
        category: "Wallet",
        text: "Missing receipt",
        match: "case0",
      },
    );
  const all = query("Bug Reports").items,
    own = all.find((x) => x.id === "p0");
  assert.equal(own.similar, 1);
  assert.equal(own.receipts.length, 4);
  assert(!all.find((x) => x.id === "p2").receipts);
  const x = query("Bug Reports", {
    action: "triage",
    ref: own.ref,
    status: "Confirmed",
    priority: "Critical",
  });
  assert.equal(x.critical, 1);
  assert.equal(x.items.find((x) => x.ref === own.ref).history.length, 1);
  assert.equal(
    query("Launch Readiness").checks.find((x) => x.label === "Critical bugs")
      .status,
    "Review",
  );
});
test("Independent encrypted archives and corruption detection", () => {
  const vault = require("./vault"),
    fs = require("node:fs"),
    path = require("node:path");
  const dir = fs.mkdtempSync(
    path.join(require("node:os").tmpdir(), "duel-check-"),
  );
  const pass = require("node:crypto").randomUUID();
  const one = vault.archive(s, dir, pass),
    two = vault.archive(s, dir, pass);
  assert.notEqual(one.file, two.file);
  const bytes = fs.readFileSync(one.file);
  assert.equal(vault.verify(bytes, pass), one.count);
  assert.throws(() => vault.verify(bytes, "wrong"));
  bytes[bytes.length - 1] ^= 1;
  assert.throws(() => vault.verify(bytes, pass));
  fs.unlinkSync(one.file);
  fs.unlinkSync(two.file);
  fs.rmdirSync(dir);
});
test("No published wait estimate before five public matches", () => {
  const queue = require("./queue")(
    [],
    () => {},
    () => {},
  );
  const join = (i) => queue.join({ accountId: "p" + i }, { mode: "Free" });
  for (let i = 0; i < 4; i++) {
    join(0);
    join(1);
  }
  assert.equal(queue.estimate("Free"), null);
  join(0);
  join(1);
  assert.ok(queue.estimate("Free") >= 1);
  assert.equal(queue.estimate("USD"), null);
});
