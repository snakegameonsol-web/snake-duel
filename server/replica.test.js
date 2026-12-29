const assert = require("node:assert/strict");
const test = require("node:test");
const { gzipSync } = require("node:zlib");
const fs = require("node:fs");
test(
  "Postgres migration, isolation, recovery and backup restore",
  { skip: !process.env.PG_TEST },
  async () => {
    const { PGlite } = require("@electric-sql/pglite");
    const pg = new PGlite();
    await pg.exec(
      "create role anon;create role authenticated;create role service_role;" +
        fs.readFileSync(__dirname + "/../supabase/beta.sql", "utf8") +
        fs.readFileSync(__dirname + "/../supabase/arena.sql", "utf8"),
    );
    await pg.exec(
      fs.readFileSync(__dirname + "/../supabase/community.sql", "utf8"),
    );
    const seed = {
      users: [{ id: "a", name: "A", icon: "X", blocked: 0 }],
      ledger: [],
      games: [
        {
          id: "a",
          ref: "old",
          mode: "Easy",
          points: 7,
          result: "Score",
          at: "2026-01-01 12:00:00",
          seat: 0,
          opponent: "Solo",
        },
      ],
      replay: [{ ref: "old", data: "[]" }],
      support: [{ id: "a", msg: "hi" }],
      holds: [],
    };
    await pg.query("update snake_duel_beta set payload=$1", [
      gzipSync(JSON.stringify(seed)).toString("base64"),
    ]);
    await pg.exec("set role anon");
    await assert.rejects(pg.query("select public.duel_sync()"));
    await pg.exec("reset role;set role service_role");
    process.env.ARENA_CLOUD = "1";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
    global.fetch = async (url, { body }) => {
      const { expected, target, changes, source, cursor_id } = JSON.parse(body);
      const out = await pg.query(
        "select public.duel_sync($1,$2,$3,$4,$5) as x",
        [
          expected ?? null,
          target ?? null,
          changes ? JSON.stringify(changes) : null,
          source ?? null,
          cursor_id ?? 0,
        ],
      );
      return Response.json(out.rows[0].x);
    };
    async function boot() {
      delete require.cache[require.resolve("./store")];
      const store = require("./store");
      await store.initialize("https://test.invalid");
      return store;
    }
    const store = await boot();
    assert.equal(store.user("a").name, "A");
    for (const id of ["a", "b"]) {
      store.register(id, id);
      store.action(id, {
        type: "wallet",
        requestId: crypto.randomUUID(),
        currency: "USD",
        amount: 600,
        kind: "Deposit",
      });
    }
    store.finance.operate(
      { accountId: "a", country: "GB" },
      { op: "identity", age: 22, country: "GB", result: "Verified" },
    );
    store.beta.admit("newbie");
    store.beta.live.prepare();
    const round = store.beta.live.summary();
    assert.equal(round.available, 5);
    store.beta.setControls({ practice: true });
    store.hold("first", "a", "b", "USD", 600);
    await store.pending();
    const code = store.club.identify("a");
    assert.equal(store.club.summary("a").xp, 14);
    const restored = await boot();
    assert.equal(restored.finance.balance("newbie", "USD"), 10000);
    restored.beta.live.prepare();
    assert.deepEqual(restored.beta.live.summary(), round);
    assert.ok(restored.beta.stopped("Practice"));
    restored.beta.admit("newbie");
    assert.equal(restored.finance.balance("newbie", "GBP"), 10000);
    assert.equal(restored.finance.kyc("a").status, "Verified");
    assert.ok(
      restored.finance.overview().every((x) => !x.difference && !x.broken),
    );
    assert.equal(restored.club.summary("a").xp, 14);
    assert.equal(restored.club.identify("a"), code);
    for (const id of ["a", "b"]) {
      const data = restored.action(id, { type: "data" });
      assert.equal(data.balances[0].total, 600);
      assert.equal(data.history[0].result, "Refund");
    }
    await restored.pending();
    const cleanBoot = await boot();
    assert.equal(cleanBoot.unchangedSinceLoad(), true);
    assert.deepEqual(cleanBoot.beta.live.summary(), round);
    assert.equal(cleanBoot.finance.balance("newbie", "USD"), 10000);
    await pg.exec("reset role");
    const backup = (await pg.query("select content from duel.backups")).rows[0]
      .content;
    assert.equal(backup.users[0].name, "A");
    await pg.exec(
      "begin;delete from duel.users;insert into duel.users select * from jsonb_populate_recordset(null::duel.users,(select content->'users' from duel.backups));",
    );
    assert.equal(
      (await pg.query("select name from duel.users")).rows[0].name,
      "A",
    );
    await pg.exec("rollback");
    await pg.close();
  },
);
