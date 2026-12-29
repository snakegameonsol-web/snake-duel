"use strict";
const { randomUUID, randomBytes } = require("node:crypto");
module.exports = ({
  finance: f,
  run,
  post,
  all,
  atomic,
  register,
  user,
  admin,
  check,
  settings,
  club,
}) => {
  const { get, put, audit } = f;
  const live = require("./live")({
    finance: f,
    all,
    run,
    atomic,
    check,
    admin,
    user,
  });
  const insights = require("./insights")({ all, f });
  const cfg = () => ({
    access: "Open Beta",
    capacity: 0,
    initial: 10000,
    daily: 50000,
    round: 1,
    ...get("!", "beta", {}),
  });
  const names = {
    solo: "Single Player",
    free: "Free Duel",
    paid: "Cash Duel",
    timed: "Cash Sprint",
    practice: "Practice vs Bot",
  };
  const rows = (key, id = "!", limit = 100, offset = 0) =>
    all(
      "select body from community where owner=? and slot glob ? order by rowid desc limit ? offset ?",
      id,
      "6:" + key + "*",
      limit,
      offset,
    ).map((x) => JSON.parse(x.body));
  const number = (n, max = 100000000) =>
    Number.isSafeInteger(n) && n >= 0 && n <= max;
  const count = () =>
    all(
      "select count(*) n from community where slot='6:member' and json_extract(body,'$.round')=?",
      cfg().round,
    )[0].n;
  function availability() {
    const c = f.controls(),
      p = cfg(),
      maintenance = !!(
        c.all ||
        settings().maintenance ||
        p.access === "Maintenance"
      );
    return {
      maintenance,
      notice: c.notice || "",
      access: p.access,
      versions: get("!", "versions", {}),
      ...Object.fromEntries(
        Object.keys(names).map((k) => [
          k,
          !!c[k] || (k === "timed" && !!c.paid) || maintenance,
        ]),
      ),
    };
  }
  function stopped(mode, timed = false) {
    const k = timed
        ? "timed"
        : mode === "Free"
          ? "free"
          : ["USD", "GBP", "EUR"].includes(mode)
            ? "paid"
            : String(mode).startsWith("Practice")
              ? "practice"
              : "solo",
      s = availability();
    return s[k]
      ? s.maintenance
        ? s.notice || "Maintenance in progress. New games are paused."
        : names[k] +
          " is temporarily unavailable. Please try again later." +
          (s.notice ? " " + s.notice : "")
      : "";
  }
  function setControls(c) {
    const prev = availability();
    put("!", "controls", c);
    const next = availability(),
      versions = next.versions;
    for (const k of Object.keys(names))
      if (prev[k] && !next[k]) versions[k] = Date.now();
    put("!", "versions", versions);
  }
  function gift(id, c, n, ref) {
    check(["USD", "EUR", "GBP"].includes(c) && number(n) && n > 0 && user(id));
    const used = all(
      "select coalesce(sum(amount),0) n from ledger where id=? and currency=? and kind in ('Deposit','Beta gift') and at>=date('now')",
      id,
      c,
    )[0].n;
    check(used + n <= cfg().daily, "Daily credit limit exceeded.");
    post(id, c, n, "Beta gift", ref);
  }
  function admit(id, code) {
    if (user(id)) return;
    atomic(() => {
      const p = cfg(),
        key =
          "invite:" +
          String(code || "")
            .trim()
            .toUpperCase(),
        invite = get("!", key);
      if (!admin(id)) {
        check(
          live.current()?.round !== p.round || live.active(),
          "Testing admissions are closed.",
        );
        check(
          !f.controls().signup && p.access !== "Maintenance",
          "Registration is paused.",
        );
        check(
          !p.capacity || count() < p.capacity,
          "All beta places are taken.",
        );
        if (p.access === "Invite Only" || p.access === "Private") {
          check(
            invite &&
              invite.round === p.round &&
              !invite.disabled &&
              invite.expires > Date.now() &&
              invite.users.length < invite.max &&
              (p.access !== "Private" || invite.assigned === id) &&
              (!invite.assigned || invite.assigned === id),
            "Enter an active beta invitation code.",
          );
          invite.users.push(id);
          put("!", key, invite);
        }
      }
      register(id, "Player-" + id.slice(0, 6));
      if (!admin(id)) {
        put(id, "member", { at: Date.now(), round: p.round });
        if (p.initial)
          for (const c of ["USD", "EUR", "GBP"])
            gift(id, c, p.initial, "welcome-" + p.round + "-" + c);
      }
    });
  }
  function handle(client, m) {
    if (m.section === "Live Testing") return live.dashboard(client, m);
    const id = client.accountId,
      section = m.section,
      page = number(m.page, 100000) ? m.page : 0,
      offset = page * 25;
    if (section === "stats") return { section, stats: stats(id) };
    if (section === "history")
      return {
        section,
        page,
        items: all(
          "select body from community where owner=? and slot glob '6:journal:*' and (?='All' or json_extract(body,'$.c')=?) and json_extract(body,'$.at') like ? and body like ? order by rowid desc limit 26 offset ?",
          id,
          m.currency,
          m.currency,
          String(m.day || "") + "%",
          "%" + String(m.search || "").slice(0, 80) + "%",
          offset,
        ).map((x) => JSON.parse(x.body)),
      };
    if (section === "feedback" || section === "bug") {
      const text = String(m.text || "").trim();
      check(text.length <= 1200);
      const report = {
        id,
        text,
        at: Date.now(),
        liveRound:
          live.active()?.round === get(id, "member")?.round
            ? get(id, "member")?.round
            : null,
        ref: randomUUID(),
        match: String(m.match || "").slice(0, 50),
      };
      if (section === "feedback") {
        check(
          Array.isArray(m.stars) &&
            m.stars.length === 5 &&
            m.stars.every((n) => number(n, 5) && n),
        );
        report.stars = m.stars;
      } else {
        check(text, "Describe the issue.");
        Object.assign(report, {
          category: String(m.category).slice(0, 40),
          status: "New",
          priority: "Medium",
          details: m.consent
            ? {
                build: "6D",
                browser: client.agent,
                screen: String(m.screen).slice(0, 25),
                ping: client.rtt,
              }
            : null,
        });
      }
      put("!", section + ":" + report.ref, report);
      return { section, saved: true };
    }
    check(admin(id));
    if (section === "Snake Speed") {
      const speed = require("./movement");
      const current = get("!", "speedProfiles", {
        revision: 0,
        profiles: speed.defaults,
      });
      if (m.action) {
        check(
          m.action === "saveSpeed" && m.revision === current.revision,
          "Reload Snake Speed and try again.",
        );
        const profiles = speed.validate(m.profiles);
        check(
          typeof m.code === "string" && /^[0-9]{6}$/.test(m.code),
          "Enter a fresh six-digit authenticator code.",
        );
        f.security.validate(client, m.code);
        current.profiles = profiles;
        current.revision++;
        atomic(() => {
          put("!", "speedProfiles", current);
          audit(id, "Snake speed updated", JSON.stringify(profiles));
        });
      }
      return {
        section,
        ...current,
        bases: speed.bases,
        speedSaved: !!m.action,
      };
    }
    if (section === "Launch Readiness")
      return { section, checks: insights.readiness() };
    if (section === "Activity Trends") return { section, ...insights.trends() };
    if (section === "Fair Play Review") return { section, ...insights.risk() };
    const p = cfg();
    if (m.action) {
      if (m.action === "modes") {
        check(
          section === "Game Modes" &&
            Object.keys(names).every((k) => typeof m[k] === "boolean"),
          "Reload Game Modes and try again.",
        );
        check(
          typeof m.code === "string" && /^\d{6}$/.test(m.code),
          "Enter a fresh six-digit authenticator code.",
        );
      }
      if (m.action !== "triage") f.security.validate(client, m.code);
      atomic(() => {
        switch (m.action) {
          case "modes": {
            const controls = f.controls();
            for (const k of Object.keys(names)) {
              check(typeof m[k] === "boolean");
              controls[k] = m[k];
            }
            setControls(controls);
            break;
          }
          case "save":
            check(
              !live.current() ||
                (m.access === "Invite Only" &&
                  m.capacity === live.current().places),
              "Manage invitation access in Live Testing.",
            );
            check(
              ["Private", "Invite Only", "Open Beta", "Maintenance"].includes(
                m.access,
              ) &&
                number(m.capacity, 100000) &&
                number(m.initial) &&
                number(m.daily) &&
                m.initial <= m.daily &&
                m.daily > 0,
              "Check capacity, initial credit and daily limit.",
            );
            put("!", "beta", {
              ...p,
              access: m.access,
              capacity: m.capacity,
              initial: m.initial,
              daily: m.daily,
            });
            break;
          case "round":
            check(!live.current(), "Use Live Testing to manage rounds.");
            put("!", "beta", { ...p, round: p.round + 1 });
            break;
          case "invite": {
            check(!live.current(), "Use the current round invitations.");
            check(
              number(m.max, 1000) && m.max && number(m.days, 365) && m.days,
            );
            const value = randomBytes(8).toString("hex").toUpperCase();
            put("!", "invite:" + value, {
              value,
              round: p.round,
              max: m.max,
              assigned: String(m.assigned || "")
                .trim()
                .slice(0, 80),
              expires: Date.now() + m.days * 86400000,
              users: [],
            });
            break;
          }
          case "disable": {
            const k = "invite:" + m.ref,
              v = get("!", k);
            check(v);
            v.disabled = true;
            put("!", k, v);
            break;
          }
          case "gift": {
            const ref = randomUUID();
            check(
              typeof m.reason === "string" &&
                m.reason.trim() &&
                m.reason.length <= 120,
            );
            gift(m.target, m.c, m.n, ref);
            club.notify(
              m.target,
              "Test credit gift · " + m.c + " " + (m.n / 100).toFixed(2),
            );
            audit(id, "Gift " + ref, m.target + " · " + m.reason);
            break;
          }
          case "triage": {
            const k = "bug:" + m.ref,
              x = get("!", k);
            check(
              x &&
                [
                  "New",
                  "Investigating",
                  "Confirmed",
                  "In Progress",
                  "Fixed",
                  "Closed",
                ].includes(m.status) &&
                ["Critical", "High", "Medium", "Low"].includes(m.priority),
            );
            x.history = [
              ...(x.history || []),
              {
                at: Date.now(),
                by: id,
                from: x.status,
                oldPriority: x.priority,
                status: m.status,
                priority: m.priority,
              },
            ].slice(-50);
            x.status = m.status;
            x.priority = m.priority;
            put("!", k, x);
            break;
          }
          default:
            check(false);
        }
        audit(
          id,
          "Beta " + m.action,
          JSON.stringify({
            section,
            ref: m.ref,
            access: m.access,
            solo: m.solo,
            paid: m.paid,
            free: m.free,
            practice: m.practice,
          }),
        );
      });
    }
    const out = {
      section,
      page,
      changed: ["save", "modes"].includes(m.action),
    };
    if (section === "Game Modes") {
      out.controls = f.controls();
      const last = get(client.authID || id, "factor")?.last;
      out.waitSeconds = last
        ? Math.max(0, Math.ceil(((last + 1) * 30000 - Date.now()) / 1000))
        : 0;
    } else if (section === "Beta Management")
      Object.assign(out, {
        policy: cfg(),
        used: count(),
        items: rows("invite:", "!", 26, offset),
      });
    else if (section === "Test Credits")
      Object.assign(out, {
        policy: p,
        items: all(
          "select * from ledger where kind='Beta gift' order by rowid desc limit 26 offset ?",
          offset,
        ),
      });
    else if (section === "Bug Reports" || section === "Player Feedback") {
      out.items = rows(
        section === "Bug Reports" ? "bug:" : "feedback:",
        "!",
        26,
        offset,
      );
      if (section === "Bug Reports")
        Object.assign(out, insights.bugs(out.items));
      if (section === "Player Feedback")
        out.averages = all(
          "select json_each.key k,round(avg(json_each.value),2) score from community,json_each(community.body,'$.stars') where owner='!' and slot glob '6:feedback:*' group by json_each.key order by k",
        );
    } else if (
      section === "Business Dashboard" ||
      section === "Matchmaking Analytics"
    ) {
      out.report = report(section, m);
      if (section === "Business Dashboard") {
        const n = all(
          "select page_count * page_size bytes from pragma_page_count(),pragma_page_size()",
        )[0].bytes;
        out.report.push({
          workingDatabaseMiB: (n / 1048576).toFixed(2),
          savedReplays: all("select count(*) n from replay")[0].n,
        });
      }
    } else if (section === "Archive") {
      const table = {
        Players: "users",
        Matches: "games",
        Transactions: "ledger",
      }[m.table];
      check(["users", "games", "ledger"].includes(table));
      const q = "%" + String(m.query || "").slice(0, 80) + "%";
      out.items = all(
        "select * from " +
          table +
          " where id like ? or " +
          (table === "users" ? "name" : "ref") +
          " like ? order by rowid desc limit 26 offset ?",
        q,
        q,
        offset,
      );
    } else check(false);
    return out;
  }

  function track(p, event) {
    if (p.room || !p.accountId) return;
    const now = Date.now(),
      day = new Date(now).toISOString().slice(0, 10),
      key = "queue:" + day + ":" + p.mode;
    const x = get("!", key, {
      day,
      mode: p.mode,
      Requested: 0,
      Cancelled: 0,
      Matched: 0,
      Accepted: 0,
      Declined: 0,
      total: 0,
      longest: 0,
      amounts: {},
      hours: {},
    });
    x[event]++;
    if (event === "Requested") {
      const h = new Date().getUTCHours();
      x.hours[h] = (x.hours[h] || 0) + 1;
      if (p.n) x.amounts[p.n] = (x.amounts[p.n] || 0) + 1;
    }
    if (event === "Matched") {
      const ms = now - p.waitSince;
      x.total += ms;
      x.longest = Math.max(ms, x.longest);
    }
    put("!", key, x);
  }
  function active(p) {
    const day = new Date().toISOString().slice(0, 10),
      key = "visit:" + day;
    if (!get(p.accountId, key))
      put(p.accountId, key, {
        day,
        country: p.country,
        device: /mobile|android|iphone|ipad/i.test(p.agent)
          ? "Mobile"
          : "Desktop",
      });
  }
  function record(m, w, cancelled) {
    m.accountIds.forEach((id, i) => {
      if (!id) return;
      const group = m.solo
        ? "Single Player"
        : m.bot
          ? "Practice"
          : m.amount
            ? m.timed
              ? "Cash Sprint"
              : "Cash Duel"
            : "Free Duel";
      const key = "stats:" + group,
        x = get(id, key, {
          group,
          games: 0,
          wins: 0,
          losses: 0,
          draws: 0,
          streak: 0,
          best: 0,
          length: 0,
          fruit: 0,
          longest: 0,
          seconds: 0,
          walls: 0,
          self: 0,
          trend: [],
        });
      if (!cancelled) {
        x.games++;
        const win = m.solo ? m.reason === "Board filled" : w === i;
        if (win) x.wins++;
        else if (!m.solo && w === null) x.draws++;
        else if (!m.solo || m.reason?.includes("hit")) x.losses++;
        x.streak = win ? x.streak + 1 : 0;
        x.best = Math.max(x.best, x.streak);
        x.length = Math.max(x.length, m.snakes[i].body.length);
        x.fruit = Math.max(x.fruit, m.scores[i]);
        x.longest = Math.max(x.longest, m.elapsed || 0);
        x.seconds += m.elapsed || 0;
        const color = i ? "Red" : "Blue";
        if (m.reason?.includes(color + " hit the wall")) x.walls++;
        if (m.reason?.includes(color + " hit own body")) x.self++;
        x.trend = [...x.trend, m.scores[i]].slice(-20);
        put(id, key, x);
      }
    });
    if (!m.solo && !m.bot)
      put("!", "duration:" + m.id, {
        day: new Date().toISOString().slice(0, 10),
        seconds: m.elapsed || 0,
        interrupted: !!m.hadDisconnect,
      });
  }
  function stats(id) {
    return rows("stats:", id);
  }
  function report(section, m) {
    const iso = (x) => new Date(x).toISOString().slice(0, 10),
      end = m.to || iso(Date.now()),
      start = m.from || iso(Date.now() - 29 * 86400000);
    check(
      [start, end].every((x) => /^\d{4}-\d\d-\d\d$/.test(x)) && start <= end,
      "Check date range.",
    );
    const period = [start, end + " 23:59:59"];
    if (section === "Matchmaking Analytics") {
      const groups = {};
      for (const v of rows("queue:", "!", -1)) {
        if (v.day < start || v.day > end) continue;
        const x = (groups[v.mode] ??= {
          mode: v.mode,
          total: 0,
          Matched: 0,
          Accepted: 0,
          Declined: 0,
          Requested: 0,
          Cancelled: 0,
          longest: 0,
          hours: {},
          amounts: {},
        });
        for (const k of [
          "total",
          "Requested",
          "Matched",
          "Accepted",
          "Declined",
          "Cancelled",
        ])
          x[k] += v[k];
        for (const k of ["hours", "amounts"])
          for (const [a, n] of Object.entries(v[k]))
            x[k][a] = (x[k][a] || 0) + n;
        x.longest = Math.max(x.longest, v.longest);
      }
      const top = (o) => Object.keys(o).sort((a, b) => o[b] - o[a])[0];
      return Object.values(groups)
        .sort((a, b) => b.Requested - a.Requested)
        .map((x) => ({
          mode: x.mode,
          requests: x.Requested,
          matches: x.Matched / 2,
          cancelled: x.Cancelled,
          accepted: x.Accepted,
          declined: x.Declined,
          meanSeconds: (x.total / (x.Matched || 1) / 1000).toFixed(1),
          maxSeconds: x.longest / 1000,
          peakHourUTC: top(x.hours),
          popularEntry: (top(x.amounts) || 0) / 100,
        }));
    }
    const visits = all(
      "select owner,json_extract(body,'$.day') day,json_extract(body,'$.country') country,json_extract(body,'$.device') device from community where slot glob '6:visit:*' and json_extract(body,'$.day') between ? and ?",
      start,
      end,
    );
    const daysByPlayer = new Map();
    for (const v of visits)
      daysByPlayer.set(v.owner, (daysByPlayer.get(v.owner) || 0) + 1);
    const unique = (a) => new Set(a.map((x) => x.owner)).size,
      act = (n) =>
        all(
          "select count(distinct owner) n from community where slot glob '6:visit:*' and slot between ? and ?",
          "6:visit:" + iso(Date.parse(end) - (n - 1) * 86400000),
          "6:visit:" + end,
        )[0].n;
    const counts = {};
    for (const v of visits) counts[v.country] = (counts[v.country] || 0) + 1;
    const g = all(
      "select count(*) games,coalesce(sum(result='Draw'),0) draws,coalesce(sum(result='Refund'),0) refunds from games where seat=0 and mode in ('Free','USD','EUR','GBP') and at between ? and ?",
      ...period,
    )[0];
    const d = rows("duration:", "!", -1).filter(
      (x) => x.day >= start && x.day <= end,
    );
    const pct = (x, n) => ((100 * x) / (n || 1)).toFixed(1) + "%";
    const periods = [1, 7, 30].map((n) => ({
      days: n,
      activeUsers: act(n),
      duels: all(
        "select count(*) n from games where seat=0 and mode in ('Free','USD','EUR','GBP') and at between ? and ?",
        iso(Date.parse(end) - (n - 1) * 86400000),
        period[1],
      )[0].n,
    }));
    return [
      {
        registered: all("select count(*) n from users")[0].n,
        newPlayers: all(
          "select count(*) n from community where slot='6:member' and date(json_extract(body,'$.at')/1000,'unixepoch') between ? and ?",
          start,
          end,
        )[0].n,
        returning: pct(
          [...daysByPlayer.values()].filter((n) => n > 1).length,
          unique(visits),
        ),
        mobileVisits: pct(
          visits.filter((x) => x.device === "Mobile").length,
          visits.length,
        ),
        topCountries: Object.entries(counts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map((a) => a.join(" "))
          .join(" / "),
      },
      ...periods,
      {
        duels: g.games,
        drawRate: pct(g.draws, g.games),
        refundRate: pct(g.refunds, g.games),
        disconnectRate: pct(d.filter((x) => x.interrupted).length, d.length),
        meanSeconds: Math.round(
          d.reduce((n, x) => n + x.seconds, 0) / (d.length || 1),
        ),
      },
      ...f.overview().map((x) => {
        const r = all(
          "select kind,sum(amount) n from ledger where currency=? and at between ? and ? group by kind",
          x.c,
          ...period,
        );
        const sum = (k) => (r.find((v) => v.kind === k)?.n || 0) / 100;
        const paid = all(
          "select coalesce(sum(json_extract(body,'$.n')),0) n from community where slot glob '6:paid:*' and json_extract(body,'$.c')=? and date(json_extract(body,'$.at')/1000,'unixepoch') between ? and ?",
          x.c,
          start,
          end,
        )[0].n;
        return {
          currency: x.c,
          deposits: sum("Deposit"),
          withdrawals: paid / 100 - sum("Withdraw"),
          entries: -sum("Entry"),
          commission: sum("Commission"),
          draws: sum("Draw"),
          refunds: sum("Refund") + sum("Server restart"),
          gifts: sum("Beta gift"),
          availableNow: x.players / 100,
        };
      }),
    ];
  }
  return {
    live,
    admit,
    handle,
    track,
    active,
    closeSession: insights.closeSession,
    record,
    availability,
    stopped,
    setControls,
    stats,
    report,
  };
};
