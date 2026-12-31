"use strict";
const { randomBytes, randomUUID } = require("node:crypto");
const skins = [
  "Classic",
  "Neon",
  "Metallic",
  "Crystal",
  "Electric",
  "Dragon",
  "Cyber",
  "Galaxy",
  "Legendary",
]
  .map((name, i) => ({ name, level: [1, 5, 10, 20, 30, 40, 50, 75, 100][i] }))
  .concat(
    ["Fire", "Ice", "Diamond", "Rainbow", "Royal", "Shadow"].map((name) => ({
      name,
      level: 1,
    })),
  );
const medals = [
  ["First Victory", "wins", 1],
  ["On Fire", "best", 5],
  ["Unstoppable", "best", 10],
  ["Fruit Hunter", "fruit", 100],
  ["Giant Snake", "length", 50],
  ["Duel Master", "wins", 100],
  ["Elite Player", "level", 50],
  ["Legend", "level", 100],
  ["Veteran", "duels", 1000],
];
const missions = [
  ["Daily", "duels", 3, 30],
  ["Daily", "fruit", 20, 50],
  ["Daily", "wins", 2, 75],
  ["Daily", "all", 3, 100],
  ["Weekly", "wins", 15, 300],
  ["Weekly", "fruit", 200, 400],
  ["Weekly", "duels", 30, 500],
];
const phrases = [
  "Good game!",
  "Well played!",
  "Ready for a duel?",
  "Thanks!",
  "Maybe later.",
];
const day = (t) => new Date(t).toISOString().slice(0, 10);
const week = (t) => day(t - ((new Date(t).getUTCDay() + 6) % 7) * 86400000);
const threshold = (l) => 25 * (l - 1) * (l + 2);
function level(xp) {
  let n = 1;
  while (xp >= threshold(n + 1)) n++;
  return {
    xp,
    level: n,
    title: [
      "Rookie",
      "Bronze",
      "Silver",
      "Gold",
      "Platinum",
      "Diamond",
      "Master",
      "Grandmaster",
      "Legend",
    ][[1, 10, 20, 30, 40, 50, 60, 80, 100].filter((l) => n >= l).length - 1],
    base: threshold(n),
    next: threshold(n + 1),
  };
}
module.exports = ({ all, run, user, admin, check, atomic, log }) => {
  const get = (id, key, fallback = null) =>
    JSON.parse(
      all("select body from community where owner=? and slot=?", id, key)[0]
        ?.body ?? "null",
    ) ?? fallback;
  const put = (id, key, val) =>
    run(
      "insert into community values(?,?,?) on conflict(owner,slot) do update set body=excluded.body",
      id,
      key,
      JSON.stringify(val),
    );
  const del = (id, key) =>
    run("delete from community where owner=? and slot=?", id, key);
  const options = () => get("*", "options", { disabled: [], missions });
  const enabled = (name) => !options().disabled.includes(name);
  function identify(id) {
    let code = get(id, "code");
    if (code) return code;
    do {
      code = "SD-" + randomBytes(4).toString("hex").toUpperCase();
    } while (resolve(code));
    put(id, "code", code);
    return code;
  }
  const resolve = (code) =>
    all(
      "select owner from community where slot='code' and body=?",
      JSON.stringify(code),
    )[0]?.owner;
  function notify(id, text, from = null) {
    const mail = get(id, "mail", []);
    mail.unshift({ text, from, at: Date.now(), read: false });
    put(id, "mail", mail.slice(0, 80));
  }
  const records = (id) =>
    all(
      "select body from community where owner=? and slot glob 'game:*' order by rowid",
      id,
    ).map((x) => JSON.parse(x.body));
  function stats(games) {
    const s = {
      wins: 0,
      losses: 0,
      draws: 0,
      duels: 0,
      fruit: 0,
      best: 0,
      streak: 0,
      solo: 0,
      length: 0,
      xp: 0,
    };
    for (const g of games) {
      if (g.private) continue;
      s.xp += g.xp;
      s.fruit += g.fruit;
      s.length = Math.max(s.length, 4 + g.fruit);
      if (g.result === "Score") {
        s.solo = Math.max(s.solo, g.fruit);
        continue;
      }
      if (!g.quit) s.duels++;
      if (g.result === "Win") {
        s.wins++;
        s.streak++;
        s.best = Math.max(s.best, s.streak);
      } else {
        s.streak = 0;
        if (g.result === "Loss") s.losses++;
        else s.draws++;
      }
    }
    return s;
  }
  function rank(id) {
    return get(id, "cupRank", {
      cups: 0,
      peak: 0,
      streak: 0,
      best: 0,
      played: 0,
      wins: 0,
    });
  }
  function compete(m, w) {
    const prior = m.accountIds.map(rank);
    const stake =
      w == null
        ? 0
        : Math.round(
            10 + 30 / (1 + 10 ** ((prior[w].cups - prior[1 - w].cups) / 400)),
          );
    m.cups = prior.map((r, i) => {
      const before = r.cups;
      r.cups = Math.max(0, before + (i === w ? stake : -stake));
      r.peak = Math.max(r.peak, r.cups);
      r.played++;
      if (i === w) r.wins++;
      r.streak = i === w ? r.streak + 1 : 0;
      r.best = Math.max(r.best, r.streak);
      put(m.accountIds[i], "cupRank", r);
      return { before, after: r.cups, delta: r.cups - before };
    });
  }
  function tasks(games, t, id) {
    const list = [];
    for (const period of ["Daily", "Weekly"]) {
      const start = period === "Daily" ? day(t) : week(t);
      const rows = games.filter(
        (g) => !g.legacy && !g.private && g.date >= start && g.date <= day(t),
      );
      const auto = rows.some((g) => !g.manual);
      const eligible = rows.filter((g) => !g.quit);
      const counts = stats(eligible);
      counts.games = eligible.length;
      counts.expert = get(id, "expert", null) === day(t) ? 1 : 0;
      let streak = 0;
      counts.chain = 0;
      for (const g of rows)
        if (g.free) {
          streak = g.result === "Win" ? streak + 1 : 0;
          counts.chain = Math.max(counts.chain, streak);
        }
      const defs = auto ? options().missions : challengeConfig();
      const group = [];
      defs.forEach(([p, key, goal, reward], i) => {
        if (p !== period) return;
        const count =
          key === "all"
            ? group.filter((x) => x.count >= x.goal).length
            : counts[key] || 0;
        const token = period + "-" + start + "-" + key;
        const done = auto
          ? rows.some((g) => g.claims.includes(i))
          : !!get(id, "claimed:" + token);
        const x = {
          period,
          start,
          key,
          count,
          goal,
          reward,
          done,
          auto,
          token,
          i,
        };
        list.push(x);
        group.push(x);
      });
    }
    return list;
  }
  function challengeConfig() {
    const updated = options().challenges;
    if (updated) return updated;
    return [
      ...missions.slice(0, 3),
      ["Daily", "games", 5, 75],
      ["Daily", "expert", 1, 100],
      ["Daily", "all", 5, 150],
      ...missions.slice(4),
      ["Weekly", "chain", 5, 250],
      ["Weekly", "all", 4, 500],
    ].map((x) => [...x]);
  }
  function claim(id, token) {
    const list = tasks(records(id), Date.now(), id);
    const task = list.find((x) => x.token === token);
    check(
      task && !task.auto && !task.done && task.count >= task.goal,
      "Challenge unavailable or already claimed.",
    );
    const before = progress(id);
    put(id, "claimed:" + token, { xp: task.reward, date: day(Date.now()) });
    put(id, "bonusXP", get(id, "bonusXP", 0) + task.reward);
    const after = progress(id);
    notify(id, "Reward claimed · +" + task.reward + " XP");
    if (after.level > before.level)
      notify(id, "Level " + after.level + " · " + after.title);
  }
  function finishRound(m, w) {
    const now = Date.now();
    const before = m.accountIds.map((id) => tasks(records(id), now, id));
    if (!m.bot) complete(m, w);
    else if (w === 0 && m.bot === "Expert")
      put(m.accountIds[0], "expert", day(now));
    m.completed = m.accountIds.map((id, i) =>
      tasks(records(id), now, id)
        .filter(
          (x) =>
            !x.auto &&
            x.count >= x.goal &&
            !before[i].some((y) => y.token === x.token && y.count >= y.goal),
        )
        .map((x) => x.key),
    );
    if (m.bot || m.solo) {
      const id = m.accountIds[0];
      const past = all(
        "select max(points) n from games where id=? and mode=? and ref<>? and result not in ('Cancelled','Refund')",
        id,
        m.mode,
        m.id,
      )[0].n;
      m.personal = {
        best: Math.max(past || 0, m.scores[0]),
        record: m.scores[0] > (past || 0),
      };
    }
  }
  function progress(id, games = records(id)) {
    const s = stats(games);
    return {
      ...s,
      ...level(
        Math.max(0, s.xp + get(id, "bonusXP", 0) + get(id, "adjust", 0)),
      ),
    };
  }
  const earned = (p) =>
    medals
      .filter(([name, key, min]) => p[key] >= min && enabled(name))
      .map((x) => x[0]);
  function reward(id, g, legacy = false) {
    const key = "game:" + g.ref;
    if (get(id, key) || !["Win", "Loss", "Draw", "Score"].includes(g.result))
      return;
    const date = g.at.slice(0, 10),
      t = Date.parse(date + "T00:00:00Z");
    const old = records(id),
      before = progress(id, old);
    const quit =
      (g.result === "Loss" &&
        ["forfeit", "reconnect_timeout"].includes(
          g.reason?.replace(/^Cash Sprint · /, ""),
        )) ||
      g.reason === "Run ended" ||
      g.reason === "Disconnected";
    const entry = {
      date,
      manual: true,
      free: g.mode === "Free",
      cash: ["USD", "GBP", "EUR"].includes(g.mode),
      result: g.result,
      fruit: quit ? 0 : g.points,
      private: !!g.private,
      legacy,
      quit,
      claims: [],
      xp: 0,
    };
    if (!entry.private && !quit) {
      entry.xp =
        g.points * (g.result === "Score" ? 2 : 5) +
        { Score: 0, Win: 50, Loss: 10, Draw: 15 }[g.result];
      if (
        g.result === "Win" &&
        !old.some((x) => !x.private && x.date === date && x.result === "Win")
      )
        entry.xp += 30;
      if (!legacy) {
        const list = tasks([...old, entry], t, id);
        for (const x of list) {
          if (x.auto && !x.done && x.count >= x.goal) {
            entry.claims.push(x.i);
            entry.xp += x.reward;
            notify(id, x.period + " challenge complete · +" + x.reward + " XP");
          }
        }
      }
    }
    put(id, key, entry);
    if (!legacy) {
      const after = progress(id, [...old, entry]);
      if (after.level > before.level)
        notify(id, "Level " + after.level + " · " + after.title);
      for (const skin of skins)
        if (
          skin.level > before.level &&
          skin.level <= after.level &&
          enabled(skin.name)
        )
          notify(id, skin.name + " skin unlocked");
      for (const name of earned(after))
        if (!earned(before).includes(name)) notify(id, "Achievement · " + name);
    }
    return entry.xp;
  }
  function bootstrap() {
    for (const { id } of all("select id from users")) identify(id);
    if (!get("*", "imported")) {
      for (const g of all("select * from games order by rowid"))
        reward(g.id, g, true);
      put("*", "imported", true);
    }
  }
  function complete(m, w) {
    m.xp = m.accountIds.map((id) =>
      reward(id, {
        ...all("select * from games where id=? and ref=?", id, m.id)[0],
        private: m.private,
      }),
    );
    if (!m.private && m.accountIds.length === 2 && m.mode === "Free") {
      compete(m, w);
      const count = all(
        "select count(*) n from games a join games b using(ref) where a.id=? and b.id=? and a.at>=datetime('now','-1 hour')",
        ...m.accountIds,
      )[0].n;
      if (count % 10 === 0)
        log(
          m.accountIds[0],
          "Repeated opponents",
          m.accountIds[1] + " · " + count + " duels",
        );
    }
  }
  function skin(id, p) {
    if (!id) return "Classic";
    const name = get(id, "skin", "Classic");
    return name !== "Classic" &&
      enabled(name) &&
      skins.find((x) => x.name === name)?.level <= (p || progress(id)).level
      ? name
      : "Classic";
  }
  function summary(id) {
    const games = records(id),
      p = progress(id, games),
      awards = earned(p);
    return {
      code: identify(id),
      ...p,
      awards,
      pins: get(id, "pins", []).filter((x) => awards.includes(x)),
      skin: skin(id, p),
      skins,
      medals,
      options: { ...options(), missions: challengeConfig() },
      cupRank: rank(id),
      tasks: tasks(games, Date.now(), id),
      mail: get(id, "mail", []),
      phrases,
    };
  }
  const relation = (id, to) => get(id, "link:" + to, "");
  const blocked = (a, b) =>
    relation(a, b) === "blocked" || relation(b, a) === "blocked";
  const friends = (a, b) =>
    relation(a, b) === "friend" && relation(b, a) === "friend";
  function directory(id, m, status) {
    const now = Date.now(),
      start =
        {
          Daily: day(now),
          Weekly: week(now),
          Monthly: day(now).slice(0, 7),
          "All Time": "",
        }[m.period] || "";
    const metric = ["wins", "xp", "best", "solo", "fruit"].includes(m.metric)
      ? m.metric
      : "xp";
    const rows = [];
    for (const u of all("select id,name,icon from users where blocked=0")) {
      const code = identify(u.id),
        rel = relation(id, u.id);
      if (blocked(id, u.id) && rel !== "blocked") continue;
      const self = id === u.id;
      const games = records(u.id),
        p = progress(u.id, games);
      const eligible = games.filter(
        (g) =>
          !g.private &&
          (!g.legacy || g.result === "Score" || g.cash) &&
          g.date >= start,
      );
      const bonus =
        metric === "xp"
          ? all(
              "select body from community where owner=? and slot glob 'claimed:*'",
              u.id,
            )
              .map((x) => JSON.parse(x.body))
              .filter((x) => x.date >= start)
              .reduce((v, x) => v + x.xp, 0)
          : 0;
      const rating = rank(u.id);
      const row = {
        code,
        name: u.name,
        icon: u.icon,
        rel,
        self,
        level: p.level,
        title: p.title,
        cupRank: rating,
        score:
          m.metric === "cups" ? rating.cups : stats(eligible)[metric] + bonus,
        active:
          m.metric === "cups"
            ? rating.played > 0
            : !!eligible.length || bonus > 0,
      };
      if (rel === "friend") row.status = status(u.id);
      if (m.code === code && rel !== "blocked")
        row.public = {
          cupRank: rank(u.id),
          ...p,
          pins: get(u.id, "pins", []).filter((x) => earned(p).includes(x)),
          skin: skin(u.id, p),
        };
      rows.push(row);
    }
    const ranked = rows
      .filter(
        (x) =>
          x.active &&
          x.rel !== "blocked" &&
          (!m.friends || x.self || x.rel === "friend"),
      )
      .sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
    ranked.forEach((x, i) => (x.rank = i + 1));
    const query = String(m.query || "")
      .trim()
      .toLowerCase();
    const list =
      m.view === "ranking"
        ? ranked.slice(0, 25)
        : rows
            .filter(
              (x) =>
                !x.self &&
                (query
                  ? (x.name + " " + x.code).toLowerCase().includes(query)
                  : x.rel),
            )
            .slice(0, 100);
    return {
      list,
      me: rows.find((x) => x.self),
      person: rows.find((x) => x.code === m.code),
    };
  }
  function manage(id, m) {
    check(admin(id), "Administrator access required.");
    const cfg = options();
    if (m.op === "toggle") {
      check(
        [
          ...skins.slice(1).map((x) => x.name),
          ...medals.map((x) => x[0]),
        ].includes(m.item),
      );
      cfg.disabled = cfg.disabled.includes(m.item)
        ? cfg.disabled.filter((n) => n !== m.item)
        : [...cfg.disabled, m.item];
      put("*", "options", cfg);
    } else if (m.op === "mission") {
      cfg.challenges = challengeConfig();
      check(
        Number.isInteger(m.index) &&
          cfg.challenges[m.index] &&
          [m.goal, m.reward].every(
            (x) => Number.isInteger(x) && x >= 1 && x <= 10000,
          ),
      );
      const task = cfg.challenges[m.index];
      if (task[1] !== "all") task[2] = m.goal;
      task[3] = m.reward;
      put("*", "options", cfg);
    } else if (m.op === "adjust") {
      const to = resolve(m.code);
      check(
        to &&
          Number.isInteger(m.delta) &&
          m.delta !== 0 &&
          Math.abs(m.delta) <= 100000 &&
          progress(to).xp + m.delta >= 0,
        "Check player ID and XP.",
      );
      put(to, "adjust", get(to, "adjust", 0) + m.delta);
      notify(to, "XP adjustment · " + m.delta);
    } else if (m.op === "announce") {
      check(
        typeof m.text === "string" && m.text.trim() && m.text.length <= 300,
      );
      for (const u of all("select id from users where blocked=0"))
        notify(u.id, "Announcement · " + m.text.trim());
    } else check(false);
    log(
      id,
      "Community · " + m.op,
      JSON.stringify({
        code: m.code,
        delta: m.delta,
        item: m.item,
        task: m.index,
        goal: m.goal,
        reward: m.reward,
        text: m.text,
      }),
    );
  }
  function act(id, m, status) {
    check(user(id) && !user(id).blocked);
    if (m.op === "browse")
      return { type: "directory", view: m.view, ...directory(id, m, status) };
    let changed;
    atomic(() => {
      if (["adjust", "toggle", "mission", "announce"].includes(m.op))
        return manage(id, m);
      if (m.op === "claim") return claim(id, m.token);
      if (m.op === "read")
        return put(
          id,
          "mail",
          get(id, "mail", []).map((x) => ({ ...x, read: true })),
        );
      if (m.op === "skin") {
        check(
          skins.some(
            (x) => x.name === m.item && x.level <= progress(id).level,
          ) && enabled(m.item),
        );
        return put(id, "skin", m.item);
      }
      if (m.op === "pin") {
        check(earned(progress(id)).includes(m.item));
        const pins = summary(id).pins;
        check(
          pins.includes(m.item) || pins.length < 3,
          "Choose up to three medals.",
        );
        return put(
          id,
          "pins",
          pins.includes(m.item)
            ? pins.filter((x) => x !== m.item)
            : [...pins, m.item],
        );
      }
      const to = resolve(m.code);
      check(to && id !== to && !user(to).blocked, "Player unavailable.");
      const mine = "link:" + to,
        theirs = "link:" + id,
        rel = relation(id, to),
        name = user(id).name,
        from = identify(id);
      changed = to;
      if (m.op === "unblock") {
        check(rel === "blocked");
        del(id, mine);
        return;
      }
      check(!blocked(id, to), "Player unavailable.");
      if (m.op === "request") {
        check(!rel && !relation(to, id));
        put(id, mine, "sent");
        put(to, theirs, "received");
        notify(to, name + " sent a friend request.", from);
      } else if (m.op === "accept") {
        check(rel === "received" && relation(to, id) === "sent");
        put(id, mine, "friend");
        put(to, theirs, "friend");
        notify(to, name + " accepted your friend request.", from);
      } else if (["remove", "ignore"].includes(m.op)) {
        del(id, mine);
        del(to, theirs);
        if (m.op === "ignore") put(id, mine, "blocked");
      } else if (m.op === "message") {
        check(friends(id, to) && phrases.includes(m.text));
        notify(to, name + " · " + m.text, from);
      } else if (m.op === "report") {
        check(
          typeof m.text === "string" && m.text.trim() && m.text.length <= 300,
        );
        run(
          "insert into support(id,msg,category,ref) values(?,?,?,?)",
          id,
          m.text,
          "Social",
          m.code,
        );
        changed = null;
      } else check(false);
    });
    return { changed };
  }
  function adminRows() {
    return all("select id,name from users where blocked=0")
      .map((u) => ({ name: u.name, code: identify(u.id), ...progress(u.id) }))
      .sort((a, b) => b.xp - a.xp);
  }
  return {
    summary,
    complete,
    finishRound,
    rank,
    bootstrap,
    identify,
    resolve,
    skin,
    act,
    notify,
    friends,
    adminRows,
  };
};
