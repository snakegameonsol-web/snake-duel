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
  assert.equal(club.summary("first").xp, 230);
  assert.throws(() => play("a", 0, 20));
  play("b", 0, 1);
  play("c", null, 0);
  assert.equal(club.summary("first").xp, 230 + 55 + 75 + 15 + 30 + 100);
  assert.equal(club.summary("first").tasks.filter((x) => x.done).length, 4);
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
