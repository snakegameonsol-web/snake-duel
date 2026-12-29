const { DatabaseSync } = require("node:sqlite");
const cloud = process.env.RENDER === "true" || process.env.ARENA_CLOUD === "1";
const db = new DatabaseSync(
  cloud ? ":memory:" : process.env.DB_PATH || "arena.sqlite",
);
let replica;
const run = (q, ...p) => {
    const result = db.prepare(q).run(...p);
    if (result.changes) replica?.change();
    return result;
  },
  all = (q, ...p) => db.prepare(q).all(...p);
db.exec(`pragma journal_mode=WAL;
create table if not exists users(id text primary key,name text,icon text default '◆',blocked integer default 0);
create table if not exists ledger(id text, currency text,amount integer,kind text,ref text,at text default current_timestamp);
create index if not exists wallet on ledger(id,currency);
create unique index if not exists wallet_requests on ledger(id,ref) where ref<>'' and kind in ('Deposit','Withdraw');
create table if not exists holds(ref text primary key,a text,b text,c text,n integer);
create table if not exists games(ref text,id text,mode text,opponent text,result text,points integer,seat integer,at text default current_timestamp,primary key(ref,id));
create table if not exists replay(ref text primary key,data text);
create table if not exists support(id text,msg text,at text default current_timestamp,closed integer default 0);`);
if (!all("pragma table_info(support)").some((x) => x.name === "closed"))
  db.exec("alter table support add column closed integer default 0");
for (const [table, columns] of Object.entries({
  games: ["reason text"],
  support: ["category text default 'Support'", "ref text", "reply text"],
}))
  for (const col of columns)
    if (
      !all("pragma table_info(" + table + ")").some(
        (c) => c.name === col.split(" ")[0],
      )
    )
      db.exec("alter table " + table + " add column " + col);
db.exec(`create table if not exists events(id text,event text,detail text,at text default current_timestamp);
create table if not exists settings(fee integer,minimum integer,entry integer,maximum integer,maintenance integer);`);
db.exec(
  "create table if not exists community(owner text not null,slot text not null,body text not null,primary key(owner,slot));",
);
db.exec(
  "create index if not exists games_by_user on games(id,at);create index if not exists support_ref on support(ref);create index if not exists ledger_kind on ledger(id,kind);",
);
function atomic(fn) {
  db.exec("begin immediate");
  try {
    fn();
    db.exec("commit");
  } catch (e) {
    db.exec("rollback");
    throw e;
  }
}
function check(ok, msg = "Invalid request.") {
  if (!ok) throw Error(msg);
}
const admin = (id) => !!id && id === process.env.ADMIN_ID;
const user = (id) => all("select * from users where id=?", id)[0];
const club = require("./community")({
  all,
  run,
  user,
  admin,
  check,
  atomic,
  log,
});
const finance = require("./finance")({
  all,
  run,
  check,
  user,
  admin,
  settings,
  log,
  atomic,
  post,
  club,
});
const beta = require("./beta")({
  finance,
  post,
  all,
  run,
  atomic,
  register,
  user,
  admin,
  check,
  settings,
  club,
});
function register(id, name) {
  run("insert or ignore into users(id,name) values(?,?)", id, name);
  club.identify(id);
  return user(id);
}
function post(id, c, n, kind, ref = "") {
  check(
    ["USD", "EUR", "GBP"].includes(c) &&
      Number.isSafeInteger(n) &&
      Math.abs(n) <= 200000000,
  );
  const total = all(
    "select coalesce(sum(amount),0) total from ledger where id=? and currency=?",
    id,
    c,
  )[0].total;
  check(total + n >= 0, "Insufficient test balance.");
  const rid = Number(
    run(
      "insert into ledger(id,currency,amount,kind,ref) values(?,?,?,?,?)",
      id,
      c,
      n,
      kind,
      ref,
    ).lastInsertRowid,
  );
  finance.journal(
    rid,
    id,
    c,
    n,
    kind,
    ref,
    total,
    all("select at from ledger where rowid=?", rid)[0].at,
  );
}
function log(id, event, detail = "") {
  run(
    "insert into events(id,event,detail) values(?,?,?)",
    id || "Guest",
    event,
    String(detail).slice(0, 250),
  );
  run(
    "delete from events where rowid <= (select rowid from events order by rowid desc limit 1 offset 3000)",
  );
}
function settings() {
  return (
    all("select * from settings")[0] || {
      fee: 6,
      minimum: 300,
      entry: 100,
      maximum: 100000000,
      maintenance: 0,
    }
  );
}
const prize = (amount, fee) =>
  2 * amount - Math.round((2 * amount * fee) / 100);
function hold(ref, a, b, c, n) {
  atomic(() => {
    check(a !== b && Number.isInteger(n) && n > 0 && n <= 100000000);
    check(
      !all("select 1 from games where ref=?", ref).length,
      "Already settled.",
    );
    check(
      !all("select 1 from holds where a in (?,?) or b in (?,?)", a, b, a, b)
        .length,
      "Entry already reserved.",
    );
    for (const id of [a, b]) {
      finance.started(id);
      post(id, c, -n, "Entry", ref);
    }
    run("insert into holds values(?,?,?,?,?)", ref, a, b, c, n);
  });
}
function release(h, kind) {
  for (const id of [h.a, h.b]) post(id, h.c, h.n, kind, h.ref);
  run("delete from holds where ref=?", h.ref);
}
function refund() {
  atomic(() => {
    for (const h of all("select * from holds")) {
      release(h, "Server restart");
      beta.live.finish({ id: h.ref, reason: "Server restart" }, null, true);
      for (const [i, id] of [h.a, h.b].entries())
        run(
          "insert into games(ref,id,mode,opponent,result,points,seat,reason) values(?,?,?,?,?,?,?,?)",
          h.ref,
          id,
          h.c,
          user(i ? h.a : h.b)?.name || "Opponent",
          "Refund",
          0,
          i,
          "Server restart",
        );
    }
  });
}
// Check for any local writes after loading the persisted replica, before accepting clients.
const changes = () => all("select total_changes() as n")[0].n;
let loadedChanges;
async function initialize(url) {
  if (cloud) {
    replica = require("./replica")(db, url, process.env.SUPABASE_SECRET_KEY);
    await replica.load();
  }
  loadedChanges = changes();
  atomic(() => {
    club.bootstrap();
    finance.bootstrap();
  });
  refund();
  await replica?.wait();
}
function pending() {
  return replica?.wait();
}
function finish(m, w, cancelled = false) {
  atomic(() => {
    const h = all("select * from holds where ref=?", m.id)[0];
    if (["USD", "EUR", "GBP"].includes(m.mode))
      check(
        h &&
          h.a === m.accountIds[0] &&
          h.b === m.accountIds[1] &&
          h.c === m.mode,
        "Entry unavailable or already settled.",
      );
    check(cancelled || w === 0 || w === 1 || w === null);
    if (h && m.foodLog) finance.put("!", "food:" + m.id, m.foodLog);
    if (h && cancelled) release(h, "Refund");
    else if (h) {
      const fee = w === null ? 2 * h.n : 2 * h.n - prize(h.n, m.fee ?? 6);
      if (w !== null) post([h.a, h.b][w], h.c, 2 * h.n - fee, "Prize", m.id);
      post("house", h.c, fee, w === null ? "Draw" : "Commission", m.id);
      run("delete from holds where ref=?", m.id);
    }
    if (!m.accountIds[0]) return;
    m.accountIds.forEach((id, i) =>
      run(
        "insert into games(ref,id,mode,opponent,result,points,seat,reason) values(?,?,?,?,?,?,?,?)",
        m.id,
        id,
        m.mode,
        m.players[1 - i]?.name || "Solo",
        cancelled
          ? h
            ? "Refund"
            : "Cancelled"
          : m.solo
            ? "Score"
            : w === null
              ? "Draw"
              : w === i
                ? "Win"
                : "Loss",
        m.scores[i],
        i,
        m.timed
          ? "Cash Sprint · " + (m.reason || "Finished")
          : m.reason || null,
      ),
    );
    beta.live.finish(m, w, cancelled);
    if (m.snakes) beta.record(m, w, cancelled);
    if (!cancelled && !m.bot) club.complete(m);
    if (h && !cancelled && w !== null) {
      const n = all(
        "select count(*) n from games g join games o on g.ref=o.ref where g.id=? and o.id=? and g.result='Win' and g.mode<>'Free' and g.at>=datetime('now','-1 hour')",
        m.accountIds[w],
        m.accountIds[1 - w],
      )[0].n;
      if (n === 5 || n % 10 === 0)
        finance.audit(
          m.accountIds[w],
          "Risk · repeated wins against one rival",
          m.accountIds[1 - w] + " · " + n + " wins in one hour",
        );
    }
    run("insert into replay values(?,?)", m.id, JSON.stringify(m.replayFrames));
    run(
      "delete from replay where rowid <= (select rowid from replay order by rowid desc limit 1 offset 500)",
    );
  });
}
function data(id, compact = false) {
  const profile = user(id);
  return {
    type: "data",
    profile,
    finance: finance.data(id, compact),
    club: club.summary(id),
    settings: settings(),
    balances: all(
      "select currency,sum(amount) total from ledger where id=? group by currency",
      id,
    ),
    transactions: all(
      "select * from ledger where id=? order by rowid desc limit 25",
      id,
    ),
    history: all(
      "select g.*,r.ref available from games g left join replay r using(ref) where id=? order by g.rowid desc limit 50",
      id,
    ),
    stats: all(
      "select result,count(*) count,max(points) best,sum(points) points from games where id=? and mode not like 'Practice%' group by result",
      id,
    ),
    leaders: all(
      "select name,icon,sum(points) points,sum(result='Win') wins from games join users using(id) where mode='Free' and result in ('Win','Loss','Draw') and blocked=0 and not exists(select 1 from community c where c.owner=games.id and c.slot='game:'||games.ref and json_extract(c.body,'$.private')=1) group by id order by points desc,wins desc limit 25",
    ),
    inbox: all(
      "select rowid ticket,* from support where id=? order by rowid desc limit 50",
      id,
    ),
    admin: compact
      ? admin(id)
      : admin(id)
        ? {
            progression: club.adminRows(),
            logs: all("select * from events order by rowid desc limit 200"),
            reports: all(
              "select currency,sum(case when at>=date('now') then amount else 0 end) today,sum(case when at>=date('now','-6 days') then amount else 0 end) week,sum(case when at>=date('now','start of month') then amount else 0 end) month,sum(amount) total from ledger where id='house' group by currency",
            ),
            summary: all(
              "select (select count(*) from ledger) transactions,(select count(*) from users where blocked=1) suspended,(select count(*) from games where result='Refund' and seat=0) refunds,(select count(*) from users) players,(select count(distinct ref) from games) matches,(select count(*) from support where closed=0) open",
            )[0],
            users: all("select * from users order by rowid desc limit 500"),
            matches: all("select * from games order by rowid desc limit 100"),
            entries: all("select * from ledger order by rowid desc limit 100"),
            revenue: all(
              "select currency,sum(amount) total from ledger where id='house' group by currency",
            ),
            tickets: all(
              "select rowid as ticket,* from support order by closed,rowid desc limit 100",
            ),
          }
        : null,
  };
}
function playerDetails(actor, m) {
  check(
    admin(actor) && !user(actor)?.blocked && !!user(actor),
    "Administrator access required.",
  );
  check(typeof m.id === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(m.id));
  const player = user(m.id);
  check(player, "Player unavailable.");
  check(
    ["matches", "transactions"].includes(m.section) &&
      Number.isSafeInteger(m.page) &&
      m.page >= 0 &&
      m.page < 10000000,
  );
  const table = m.section === "matches" ? "games" : "ledger";
  const records = all(
    "select * from " +
      table +
      " where id=? order by rowid desc limit 11 offset ?",
    m.id,
    m.page * 10,
  );
  return {
    type: "player",
    insights: finance.insights(m.id),
    player,
    section: m.section,
    page: m.page,
    more: records.length > 10,
    records: records.slice(0, 10),
    balances: all(
      "select currency,sum(amount) total from ledger where id=? group by currency",
      m.id,
    ),
    stats: all(
      "select count(*) total, count(case when result='Win' then 1 end) wins,count(case when result='Loss' then 1 end) losses,count(case when result='Draw' then 1 end) draws from games where id=?",
      m.id,
    )[0],
    transactions: all("select count(*) total from ledger where id=?", m.id)[0]
      .total,
  };
}
function action(id, m) {
  check(user(id) && !user(id).blocked, "Account unavailable.");
  switch (m.type) {
    case "wallet":
      check(
        Number.isInteger(m.amount) &&
          m.amount >= settings().minimum &&
          m.amount <= settings().maximum,
        "Allowed range: " +
          (settings().minimum / 100).toFixed(2) +
          " to " +
          (settings().maximum / 100).toFixed(2) +
          ".",
      );
      check(["Deposit", "Withdraw"].includes(m.kind));
      check(
        typeof m.requestId === "string" &&
          /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
            m.requestId,
          ),
        "Please reload the game before using the wallet.",
      );
      const prior = all(
        "select * from ledger where id=? and ref=?",
        id,
        m.requestId,
      )[0];
      if (prior) {
        check(
          prior.currency === m.currency &&
            prior.kind === m.kind &&
            Math.abs(prior.amount) === m.amount,
          "Conflicting request.",
        );
        break;
      }
      post(
        id,
        m.currency,
        m.kind === "Deposit" ? m.amount : -m.amount,
        m.kind,
        m.requestId,
      );
      break;
    case "profile":
      check(
        typeof m.name === "string" &&
          /^[a-z0-9 _-]{2,18}$/i.test(m.name.trim()) &&
          ["◆", "⚡", "★", "☘", "♜", "☀"].includes(m.icon),
        "Use 2–18 letters, digits, spaces, _ or -.",
      );
      run(
        "update users set name=?,icon=? where id=?",
        m.name.trim(),
        m.icon,
        id,
      );
      break;
    case "configure": {
      check(admin(id));
      const { fee, minimum, entry, maximum, maintenance } = m;
      check(
        [fee, minimum, entry, maximum].every(Number.isSafeInteger) &&
          fee >= 0 &&
          fee <= 100 &&
          minimum >= 300 &&
          entry >= 100 &&
          entry <= finance.data(id).cap &&
          maximum >= Math.max(minimum, entry) &&
          maximum <= 100000000 &&
          typeof maintenance === "boolean",
        "Check fee and limits.",
      );
      atomic(() => {
        run(
          "insert into settings(rowid,fee,minimum,entry,maximum,maintenance) values(1,?,?,?,?,?) on conflict(rowid) do update set fee=excluded.fee,minimum=excluded.minimum,entry=excluded.entry,maximum=excluded.maximum,maintenance=excluded.maintenance",
          fee,
          minimum,
          entry,
          maximum,
          +maintenance,
        );
        log(id, "Updated settings", JSON.stringify(settings()));
      });
      break;
    }
    case "respond":
      check(
        admin(id) &&
          Number.isSafeInteger(m.ticket) &&
          typeof m.reply === "string" &&
          m.reply.trim() &&
          m.reply.length <= 500,
      );
      check(
        run(
          "update support set reply=? where rowid=? and reply is null",
          m.reply.trim(),
          m.ticket,
        ).changes,
        "Ticket already answered.",
      );
      club.notify(
        all("select id from support where rowid=?", m.ticket)[0].id,
        "Team reply · Ticket #" + m.ticket,
      );
      log(id, "Ticket reply", m.ticket);
      break;
    case "resolve":
      check(
        admin(id) &&
          Number.isSafeInteger(m.ticket) &&
          typeof m.closed === "boolean",
      );
      run(
        "update support set closed=? where rowid=?",
        Number(m.closed),
        m.ticket,
      );
      {
        const t = all("select id from support where rowid=?", m.ticket)[0];
        if (t)
          club.notify(
            t.id,
            "Ticket #" + m.ticket + (m.closed ? " resolved" : " reopened"),
          );
      }
      break;
    case "block":
      check(admin(id) && m.id !== id);
      check(typeof m.id === "string" && user(m.id));
      run("update users set blocked=1-blocked where id=?", m.id);
      log(
        id,
        user(m.id).blocked ? "Account suspended" : "Account restored",
        m.id,
      );
      break;
    case "support":
      check(typeof m.msg === "string" && m.msg.trim() && m.msg.length <= 500);
      check(["Support", "Report", "Dispute"].includes(m.category ?? "Support"));
      if (m.category === "Dispute")
        check(
          typeof m.ref === "string" &&
            all("select 1 from games where id=? and ref=?", id, m.ref).length,
          "Choose one of your matches.",
        );
      run(
        "insert into support(id,msg,category,ref) values(?,?,?,?)",
        id,
        m.msg.trim(),
        m.category ?? "Support",
        m.category === "Dispute" ? m.ref : null,
      );
      break;
    case "replay": {
      const row = all(
        "select data,seat from replay join games using(ref) where (id=? or ?=1) and ref=?",
        id,
        Number(admin(id) && m.review === true),
        m.ref,
      )[0];
      check(row, "Replay unavailable.");
      if (m.review && admin(id)) log(id, "Reviewed replay", m.ref);
      return { type: "replay", frames: JSON.parse(row.data), seat: row.seat };
    }
    case "data":
      break;
    default:
      check(false);
  }
  return data(id, m.compact === true);
}
module.exports = {
  beta,
  finance,
  snapshot: (phrase) => require("./backup").snapshot(db, phrase),
  club,
  admin,
  log,
  settings,
  prize,
  playerDetails,
  initialize,
  unchangedSinceLoad: () => changes() === loadedChanges,
  pending,
  cloud,
  user,
  register,
  hold,
  finish,
  action,
  check,
};
