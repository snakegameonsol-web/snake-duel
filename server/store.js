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
function register(id, name) {
  run("insert or ignore into users(id,name) values(?,?)", id, name);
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
  run(
    "insert into ledger(id,currency,amount,kind,ref) values(?,?,?,?,?)",
    id,
    c,
    n,
    kind,
    ref,
  );
}
function hold(ref, a, b, c, n) {
  atomic(() => {
    check(a !== b && Number.isInteger(n) && n > 0 && n <= 100000000);
    for (const id of [a, b]) post(id, c, -n, "Entry", ref);
    run("insert into holds values(?,?,?,?,?)", ref, a, b, c, n);
  });
}
function refund() {
  atomic(() => {
    for (const h of all("select * from holds")) {
      for (const id of [h.a, h.b]) post(id, h.c, h.n, "Server restart", h.ref);
      run("delete from holds where ref=?", h.ref);
    }
  });
}
async function initialize(url) {
  if (cloud) {
    replica = require("./replica")(db, url, process.env.SUPABASE_SECRET_KEY);
    await replica.load();
  }
  refund();
  await replica?.wait();
}
function pending() {
  return replica?.wait();
}
function finish(m, w) {
  atomic(() => {
    const h = all("select * from holds where ref=?", m.id)[0];
    if (h) {
      const fee = w === null ? 2 * h.n : Math.round((h.n * 12) / 100);
      if (w !== null) post([h.a, h.b][w], h.c, 2 * h.n - fee, "Prize", m.id);
      post("house", h.c, fee, w === null ? "Draw" : "Commission", m.id);
      run("delete from holds where ref=?", m.id);
    }
    if (!m.accountIds[0]) return;
    m.accountIds.forEach((id, i) =>
      run(
        "insert into games(ref,id,mode,opponent,result,points,seat) values(?,?,?,?,?,?,?)",
        m.id,
        id,
        m.mode,
        m.players[1 - i]?.name || "Solo",
        m.solo ? "Score" : w === null ? "Draw" : w === i ? "Win" : "Loss",
        m.scores[i],
        i,
      ),
    );
    run("insert into replay values(?,?)", m.id, JSON.stringify(m.replayFrames));
    run(
      "delete from replay where rowid <= (select rowid from replay order by rowid desc limit 1 offset 500)",
    );
  });
}
function data(id) {
  const profile = user(id);
  return {
    type: "data",
    profile,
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
      "select result,count(*) count,max(points) best,sum(points) points from games where id=? group by result",
      id,
    ),
    leaders: all(
      "select name,icon,sum(points) points,sum(result='Win') wins from games join users using(id) where mode='Free' and blocked=0 group by id order by points desc,wins desc limit 25",
    ),
    admin: admin(id)
      ? {
          summary: all(
            "select (select count(*) from users) players,(select count(distinct ref) from games) matches,(select count(*) from support where closed=0) open",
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
        Number.isInteger(m.amount) && m.amount >= 300 && m.amount <= 100000000,
        "Enter at least 3.00.",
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
      break;
    case "block":
      check(admin(id) && m.id !== id);
      run("update users set blocked=1-blocked where id=?", m.id);
      break;
    case "support":
      check(typeof m.msg === "string" && m.msg.trim() && m.msg.length <= 500);
      run("insert into support(id,msg) values(?,?)", id, m.msg);
      break;
    case "replay": {
      const row = all(
        "select data,seat from replay join games using(ref) where id=? and ref=?",
        id,
        m.ref,
      )[0];
      check(row, "Replay unavailable.");
      return { type: "replay", frames: JSON.parse(row.data), seat: row.seat };
    }
    case "data":
      break;
    default:
      check(false);
  }
  return data(id);
}
module.exports = {
  playerDetails,
  initialize,
  pending,
  cloud,
  user,
  register,
  hold,
  finish,
  action,
  check,
};
