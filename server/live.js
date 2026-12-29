"use strict";
const { randomBytes } = require("node:crypto");
const day = 86400000;
const label = (n) => "LIVE-" + String(n).padStart(3, "0");
const keys = [
  "script",
  "resource",
  "offline",
  "socket",
  "result",
  "render",
  "request",
  "storage",
  "settlement",
  "delay",
  "payment",
];
module.exports = ({ finance: f, all, run, atomic, check, admin, user }) => {
  const { get, put } = f;
  const current = () => get("!", "live");
  const cfg = () =>
    get("!", "beta", { round: 1, initial: 10000, daily: 50000 });
  const members = (n) =>
    all(
      "select u.id,u.name from community c join users u on c.owner=u.id where c.slot='6:member' and json_extract(c.body,'$.round')=?",
      n,
    );
  const cohort = (id) => id && get(id, "member")?.round;
  function provision(n = 5, days = 7, targets = [50, 25, 4]) {
    const before = current(),
      p = cfg(),
      number = (before?.number || 0) + 1,
      now = Date.now();
    if (before) {
      before.ended = now;
      put("!", "period:" + before.number, before);
    }
    const r = {
      number,
      name: label(number),
      round: p.round + 1,
      start: now,
      end: now + days * day,
      paused: false,
      places: n,
      targets,
      baseline: {
        users: all("select count(*) n from users")[0].n,
        receipts: all("select count(*) n from ledger")[0].n,
        balances: f
          .overview()
          .map((x) => ({ c: x.c, total: x.players, difference: x.difference })),
      },
    };
    check(
      !r.baseline.balances.some((x) => x.difference),
      "Review balances before opening a round.",
    );
    for (let i = 0; i < n; i++) {
      const value = randomBytes(10).toString("hex").toUpperCase();
      put("!", "invite:" + value, {
        round: r.round,
        value,
        expires: r.end,
        users: [],
        max: 1,
        assigned: "",
        live: r.name,
      });
    }
    put("!", "beta", {
      ...p,
      round: r.round,
      capacity: n,
      access: "Invite Only",
    });
    put("!", "live", r);
    f.audit("system", "Live testing prepared", r.name + " · " + n + " places");
  }
  function prepare() {
    if (!current()) atomic(() => provision());
  }
  function state(r) {
    return r.ended || r.end <= Date.now()
      ? "Ended"
      : r.paused
        ? "Paused"
        : "Active";
  }
  function active() {
    const r = current();
    return r && state(r) === "Active" && r.round === cfg().round ? r : null;
  }
  function invites(r) {
    return all(
      "select body from community where owner='!' and slot glob '6:invite:*' and json_extract(body,'$.round')=? order by rowid",
      r.round,
    ).map((x) => JSON.parse(x.body));
  }
  function summary() {
    const r = current();
    if (!r) return null;
    const p = cfg();
    return {
      round: r.name,
      status: state(r),
      access: p.access,
      capacity: p.capacity,
      available:
        state(r) === "Active"
          ? invites(r).filter(
              (x) =>
                !x.disabled && x.expires > Date.now() && x.users.length < x.max,
            ).length
          : 0,
      expires: r.end,
    };
  }
  function validate(value) {
    const p = cfg(),
      r = current();
    if (f.controls().signup || p.access === "Maintenance") return false;
    if (r && p.round === r.round && state(r) !== "Active") return false;
    if (!p.access || p.access === "Open Beta") return true;
    if (
      typeof value !== "string" ||
      !/^[A-F0-9]{16,20}$/.test(value.trim().toUpperCase())
    )
      return false;
    const x = get("!", "invite:" + value.trim().toUpperCase());
    return !!(
      x &&
      x.round === p.round &&
      x.expires > Date.now() &&
      !x.disabled &&
      x.users.length < x.max &&
      (!p.capacity || members(p.round).length < p.capacity)
    );
  }
  function begin(m) {
    const r = active();
    if (!r || !m.accountIds.every((id) => cohort(id) === r.round)) return;
    m.live = {
      round: r.round,
      ref: m.id,
      at: Date.now(),
      mode: m.timed ? "Cash Sprint · " + m.mode : m.mode,
      private: m.private,
      delay: 0,
      amount: m.amount,
      players: m.players
        .filter((p) => !p.bot)
        .map((p) => ({
          id: p.accountId,
          start: p.rtt ?? null,
          total: p.rtt ?? 0,
          max: p.rtt ?? 0,
          n: Number(Number.isFinite(p.rtt)),
          drops: 0,
          returns: 0,
          offline: 0,
        })),
    };
    if (m.amount) put("!", "pendingLive:" + m.id, m.live);
  }
  function sample(c, ms) {
    const row = c.match?.live?.players[c.playerIndex];
    if (!row) return;
    row.total += ms;
    row.max = Math.max(row.max, ms);
    row.n++;
  }
  function drop(c) {
    const x = c.match?.live?.players[c.playerIndex];
    if (x && !x.since) {
      x.since = Date.now();
      x.drops++;
    }
  }
  function resume(m, i) {
    const x = m.live?.players[i];
    if (x?.since) {
      x.offline += Date.now() - x.since;
      delete x.since;
      x.returns++;
    }
  }
  function finish(m, w, cancelled) {
    const x = m.live || get("!", "pendingLive:" + m.id);
    if (!x) return;
    const now = Date.now();
    for (const p of x.players) {
      if (p.since) {
        p.offline += now - p.since;
        delete p.since;
      }
      p.mean = p.n ? Math.round(p.total / p.n) : null;
    }
    x.reason = m.reason || "Finished";
    x.winner = cancelled ? null : w;
    x.seconds = m.elapsed ?? null;
    x.status = cancelled
      ? x.amount
        ? "Refunded"
        : "Cancelled"
      : !x.amount
        ? "No stake"
        : w === null
          ? "Draw"
          : "Paid";
    x.issue = false;
    if (x.amount) {
      const lines = all("select id,amount,kind from ledger where ref=?", m.id);
      x.lines = lines;
      const has = (id, kind, amount) =>
        lines.filter(
          (a) => a.id === id && a.kind === kind && a.amount === amount,
        ).length === 1;
      const fee =
        w == null
          ? 2 * x.amount
          : Math.round((2 * x.amount * (m.fee ?? 6)) / 100);
      x.issue = !(
        x.players.every((p) => has(p.id, "Entry", -x.amount)) &&
        (cancelled
          ? lines.length === 4 &&
            x.players.every(
              (p) =>
                has(p.id, "Refund", x.amount) ||
                has(p.id, "Server restart", x.amount),
            )
          : w === null
            ? lines.length === 3 && has("house", "Draw", fee)
            : lines.length === 4 &&
              has("house", "Commission", fee) &&
              has(x.players[w].id, "Prize", 2 * x.amount - fee))
      );
      run(
        "delete from community where owner='!' and slot=?",
        "6:pendingLive:" + m.id,
      );
    }
    put("!", "trace:" + x.round + ":" + m.id, x);
  }
  function diagnostic(kind, c) {
    if (!keys.includes(kind)) return;
    const r = active();
    if (!r || (c && cohort(c.accountId) !== r.round)) return;
    const at = Date.now(),
      key =
        "diagnostic:" + r.round + ":" + Math.floor(at / 3600000) + ":" + kind;
    const x = get("!", key, { kind, count: 0 });
    x.count++;
    x.at = at;
    if (c?.match?.live) x.ref = c.match.id;
    put("!", key, x);
  }
  function list(prefix) {
    return all(
      "select body from community where owner='!' and slot glob ? order by rowid desc",
      "6:" + prefix + "*",
    ).map((x) => JSON.parse(x.body));
  }
  function stats(r) {
    const games = list("trace:" + r.round + ":"),
      duels = games.filter((x) => x.players.length === 2 && !x.private);
    const ratings = list("feedback:").filter((x) => x.liveRound === r.round);
    const bugs = list("bug:").filter((x) => x.liveRound === r.round);
    const enrolled = members(r.round);
    return {
      round: r.name,
      status: state(r),
      registered: enrolled.length,
      played: new Set(games.flatMap((x) => x.players.map((y) => y.id))).size,
      credit: duels.filter((x) => x.amount && x.status !== "Refunded").length,
      free: duels.filter((x) => x.mode === "Free" && x.status !== "Cancelled")
        .length,
      drills: duels.filter((x) => x.drill).length,
      completion: duels.length
        ? (
            (100 *
              duels.filter((x) => !["Cancelled", "Refunded"].includes(x.status))
                .length) /
            duels.length
          ).toFixed(1) + "%"
        : "Pending",
      refunds: duels.filter((x) => x.status === "Refunded").length,
      settlementAlerts: games.filter((x) => x.issue).length,
      reviews: ratings.length,
      satisfaction: ratings.length
        ? (
            ratings.reduce((n, x) => n + x.stars[0], 0) / ratings.length
          ).toFixed(2)
        : "Pending",
      critical: bugs.filter(
        (x) =>
          x.priority === "Critical" && !["Fixed", "Closed"].includes(x.status),
      ).length,
    };
  }
  function dashboard(client, m) {
    const id = client.accountId;
    check(admin(id));
    let r = current();
    if (!r) return { section: "Live Testing", empty: true };
    if (m.action) {
      f.security.validate(client, m.code);
      atomic(() => {
        check(m.number === r.number, "Refresh the round.");
        if (m.action === "pause" || m.action === "resume") {
          r.paused = m.action === "pause";
          put("!", "live", r);
        } else if (m.action === "new") {
          check(
            (r.paused || state(r) === "Ended") &&
              [5, 10, 20, 50].includes(m.places) &&
              Number.isInteger(m.days) &&
              m.days > 0 &&
              m.days <= 30,
          );
          provision(m.places, m.days, [50, 25, 4]);
          r = current();
        } else if (m.action === "targets") {
          check(
            Array.isArray(m.targets) &&
              m.targets.length === 3 &&
              m.targets.every(
                (n) => Number.isSafeInteger(n) && n > 0 && n <= 50000,
              ),
          );
          r.targets = m.targets;
          put("!", "live", r);
        } else if (m.action === "drill") {
          const key = "trace:" + r.round + ":" + String(m.ref),
            x = get("!", key);
          check(
            x &&
              !x.private &&
              x.players.length === 2 &&
              x.players.some((p) => p.drops),
          );
          x.drill = !x.drill;
          put("!", key, x);
        } else check(false);
        f.audit(id, "Live testing · " + m.action, r.name);
      });
    }
    const selected =
      m.number && m.number !== r.number && !m.action
        ? get("!", "period:" + Number(m.number))
        : r;
    check(selected);
    const page = Number.isSafeInteger(m.page) && m.page >= 0 ? m.page : 0;
    return {
      section: "Live Testing",
      current: r.number,
      round: selected,
      summary: stats(selected),
      prior: list("period:").map(stats),
      members: members(selected.round),
      codes: selected === r ? invites(r) : [],
      errors: list("diagnostic:" + selected.round + ":").slice(0, 50),
      items: list("trace:" + selected.round + ":").slice(
        page * 20,
        page * 20 + 21,
      ),
      page,
    };
  }
  return {
    prepare,
    current,
    summary,
    validate,
    active,
    begin,
    sample,
    drop,
    resume,
    finish,
    diagnostic,
    dashboard,
    members,
  };
};
