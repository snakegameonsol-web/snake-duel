"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
process.env.DB_PATH = ":memory:";
process.env.ADMIN_ID = "manager";
process.env.ARENA_CLOUD = "0";
process.env.RENDER = "false";
const { club, register, finish, action } = require("./store");
for (const id of ["first", "second", "manager"]) register(id, id);
const play = (id, w, points, extra = {}) =>
  finish(
    {
      id,
      players: [{ name: "A" }, { name: "B" }],
      accountIds: ["first", "second"],
      scores: [points, 1],
      mode: "Free",
      replayFrames: [],
      ...extra,
    },
    w,
  );
const act = (id, op, m = {}) => club.act(id, { op, ...m }, () => "Online");
test("XP, first win, UTC challenges, duplicate protection and private exclusions", () => {
  play("a", 0, 20);
  const claim = (k) =>
    act("first", "claim", {
      token: club.summary("first").tasks.find((x) => x.key === k).token,
    });
  assert.equal(club.summary("first").xp, 180);
  assert.throws(() => claim("duels"));
  claim("fruit");
  assert.throws(() => claim("fruit"));
  assert.equal(club.summary("first").xp, 230);
  assert.throws(() => play("a", 0, 20));
  play("b", 0, 1);
  play("c", null, 0);
  claim("duels");
  claim("wins");
  assert.equal(club.summary("first").xp, 230 + 55 + 75 + 15 + 30);
  assert.equal(club.summary("first").tasks.filter((x) => x.done).length, 3);
  const prior = club.summary("first").xp;
  play("private", 0, 250, { private: true });
  play("quit", 1, 17, { reason: "forfeit" });
  assert.equal(club.summary("first").xp, prior);
  const board = act("first", "browse", { metric: "fruit", period: "Weekly" });
  assert.equal(board.me.score, 21);
  assert.ok(club.summary("first").awards.includes("First Victory"));
  act("first", "pin", { item: "First Victory" });
  assert.equal(club.summary("first").pins.length, 1);
});
test("Public profiles, friend consent, preset messages, blocking", () => {
  const code = club.identify("first"),
    other = club.identify("second");
  assert.throws(() =>
    act("first", "message", { code: other, text: "Thanks!" }),
  );
  act("first", "request", { code: other });
  act("second", "accept", { code });
  assert.throws(() =>
    act("first", "message", { code: other, text: "free text" }),
  );
  act("first", "message", { code: other, text: "Thanks!" });
  const page = act("first", "browse", { code: other });
  assert.equal(page.person.status, "Online");
  assert.ok(
    !/balances|mail|transactions|second"/.test(
      JSON.stringify(page.person.public),
    ),
  );
  act("second", "ignore", { code });
  assert.equal(act("first", "browse", { code: other }).person, undefined);
  assert.throws(() => act("first", "request", { code: other }));
});
test("Admin tools, announcements, audit and level gate", () => {
  const code = club.identify("first");
  assert.throws(() => act("first", "adjust", { code, delta: 5000 }));
  assert.throws(() => act("first", "skin", { item: "Legendary" }));
  act("manager", "adjust", { code, delta: 5000 });
  act("first", "skin", { item: "Neon" });
  assert.equal(club.skin("first"), "Neon");
  act("manager", "toggle", { item: "Neon" });
  assert.equal(club.skin("first"), "Classic");
  act("manager", "announce", { text: "Welcome" });
  assert.match(club.summary("first").mail[0].text, /Welcome/);
  assert.ok(
    action("manager", { type: "data" }).admin.logs.some((x) =>
      x.event.includes("adjust"),
    ),
  );
});

test("Cup stakes use pre-match ratings and cannot go negative", () => {
  const ids = ["newA", "newB"];
  ids.forEach((id) => register(id, id));
  const run = (id, w, opts = {}, cancelled = false) => {
    const m = {
      id,
      players: [{ name: "A" }, { name: "B" }],
      accountIds: ids,
      mode: "Free",
      scores: [1, 1],
      replayFrames: [],
      ...opts,
    };
    finish(m, w, cancelled);
    return m;
  };
  assert.deepEqual(
    ids.map((id) => club.rank(id).cups),
    [0, 0],
  );
  assert.deepEqual(
    run("equal", 0).cups.map((x) => x.delta),
    [25, 0],
  );
  const upset = run("upset", 1, { reason: "forfeit" }).cups;
  assert.deepEqual(
    upset.map((x) => x.delta),
    [-25, 26],
  );
  const before = ids.map((id) => club.rank(id).cups);
  run("private-no-cups", 1, { private: true });
  run("refund-no-cups", null, {}, true);
  run("draw-no-cups", null);
  assert.deepEqual(
    ids.map((id) => club.rank(id).cups),
    before,
  );
  assert.throws(() => run("upset", 1));
  const page = act(ids[0], "browse", { metric: "cups", view: "ranking" });
  assert.equal(page.me.score, 0);
  assert.ok(page.list.some((row) => row.score === 26));
});
test("Promotion, demotion, peak and weekly win streak", () => {
  const ids = ["climber", "rival"];
  ids.forEach((id) => register(id, id));
  let i = 0;
  const run = (w) =>
    finish(
      {
        id: "climb" + ++i,
        players: [{ name: "A" }, { name: "B" }],
        accountIds: ids,
        mode: "Free",
        scores: [1, 1],
        replayFrames: [],
      },
      w,
    );
  while (club.rank(ids[0]).cups < 500 && i < 55) run(0);
  const peak = club.rank(ids[0]).cups;
  assert.ok(peak >= 500);
  run(1);
  assert.ok(club.rank(ids[0]).cups < 500);
  assert.equal(club.rank(ids[0]).peak, peak);
  assert.equal(club.rank(ids[0]).streak, 0);
  const list = club.summary(ids[0]).tasks;
  assert.equal(list.length, 11);
  assert.ok(list.find((x) => x.key === "chain").count >= 5);
  assert.equal(list.find((x) => x.key === "expert").count, 0);
  finish(
    {
      id: "expert-bot",
      mode: "Practice · Expert",
      bot: "Expert",
      players: [{}, {}],
      accountIds: [ids[0]],
      scores: [4, 0],
      replayFrames: [],
    },
    0,
  );
  assert.equal(
    club.summary(ids[0]).tasks.find((x) => x.key === "expert").count,
    1,
  );
  assert.ok(club.rank(ids[0]).cups < 500);
});
test("UTC rollover invalidates tokens and legacy automatic rewards survive the transition", (t) => {
  const now = Date.parse("2026-12-27T23:59:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const saved = new Map();
  const club2 = require("./community")({
    all: (sql, id, key) => {
      if (sql.includes("glob 'game:"))
        return [
          {
            body: JSON.stringify({
              date: "2026-12-27",
              result: "Win",
              fruit: 23,
              claims: [1],
              xp: 155,
            }),
          },
        ];
      if (sql.includes("where slot='code'")) return [];
      return saved.has(key) ? [{ body: saved.get(key) }] : [];
    },
    run: (sql, id, key, val) => saved.set(key, val),
    user: () => ({}),
    atomic: (fn) => fn(),
    check: (v) => assert.ok(v),
  });
  const old = club2.summary("old");
  assert.equal(old.xp, 155);
  assert.ok(old.tasks.find((x) => x.key === "fruit").done);
  assert.equal(old.tasks.length, 7);
  t.mock.timers.tick(61000);
  const fresh = club2.summary("old");
  assert.equal(fresh.tasks.length, 11);
  assert.equal(fresh.xp, 155);
  assert.ok(fresh.tasks.every((x) => x.start === "2026-12-28" && !x.done));
  assert.throws(() =>
    club2.act("old", { op: "claim", token: old.tasks[1].token }),
  );
});
