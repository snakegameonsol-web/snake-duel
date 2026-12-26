"use strict";
const { randomUUID } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");
const { deepStrictEqual } = require("node:assert");
const tables = [
  "users",
  "ledger",
  "games",
  "holds",
  "replay",
  "support",
  "events",
  "settings",
  "community",
];
const unpack = (s) => gunzipSync(Buffer.from(s, "base64")).toString();
module.exports = function replica(db, url, key) {
  if (!key) throw Error("Missing server storage key");
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;
  let revision, pending;
  async function rpc(body) {
    const res = await fetch(url + "/rest/v1/rpc/duel_sync", {
      headers,
      method: "POST",
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      const code = /^[A-Z0-9]{5,12}$/.test(error?.code)
        ? error.code
        : "unknown";
      throw Error("Storage HTTP " + res.status + " (" + code + ")");
    }
    return res.json();
  }
  const read = (t, where = "") =>
    db
      .prepare("select rowid rid,* from " + t + " " + where + " order by rowid")
      .all()
      .map((r) => ({ ...r }));
  async function save(changes) {
    const target = randomUUID();
    const request = { expected: revision, target, changes };
    let saved;
    try {
      saved = await rpc(request);
    } catch {
      saved = await rpc(request);
    }
    if (saved !== target) throw Error("Revision conflict");
    revision = target;
  }
  async function load() {
    const head = await rpc({});
    if (!head?.revision) throw Error("Missing storage revision");
    revision = head.revision;
    const migrating = Object.hasOwn(head, "legacy");
    const legacy =
      migrating && head.legacy ? JSON.parse(unpack(head.legacy)) : {};
    if (head.legacy)
      for (const t of tables.slice(0, 6))
        if (!Array.isArray(legacy[t])) throw Error("Incomplete backup");
    const changes = {};
    db.exec("begin");
    try {
      for (const t of tables) {
        const cols = [
          "rid",
          ...db
            .prepare("pragma table_info(" + t + ")")
            .all()
            .map((c) => c.name),
        ];
        const insert = db.prepare(
          "insert into " +
            t +
            "(rowid," +
            cols.slice(1).join(",") +
            ") values(" +
            cols.map(() => "?").join(",") +
            ")",
        );
        let cursor_id = 0;
        while (true) {
          const rows = migrating
            ? legacy[t] || []
            : await rpc({ source: t, expected: revision, cursor_id });
          for (const item of rows) {
            if (!migrating && t === "replay") item.data = unpack(item.data);
            insert.run(
              ...cols.map(
                (c) => item[c] ?? { closed: 0, category: "Support" }[c] ?? null,
              ),
            );
            cursor_id = item.rid;
          }
          if (migrating || rows.length < 200) break;
        }
        if (migrating) changes[t] = { ids: [], rows: read(t) };
      }
      db.exec("commit");
    } catch (e) {
      db.exec("rollback");
      throw e;
    }
    if (migrating) {
      compress(changes);
      await save(changes);
      for (const t of tables) {
        const saved = [];
        do {
          const page = await rpc({
            source: t,
            expected: revision,
            cursor_id: saved.at(-1)?.rid || 0,
          });
          saved.push(...page);
          if (page.length < 200) break;
        } while (true);
        try {
          deepStrictEqual(saved, changes[t].rows);
        } catch {
          throw Error("Migration mismatch in " + t);
        }
      }
    }
    db.exec("create temp table dirty(t text,rid integer,primary key(t,rid))");
    for (const t of tables)
      for (const op of ["insert", "update", "delete"]) {
        db.exec(`create temp trigger track_${op}_${t} after ${op} on ${t} begin
    insert or ignore into dirty values('${t}',${op === "delete" ? "old" : "new"}.rowid); end;`);
      }
    // Fence the prior writer before recovering interrupted matches.
    if (!migrating) await save({});
  }
  function compress(changes) {
    for (const row of changes.replay?.rows || [])
      row.data = gzipSync(row.data, { level: 2 }).toString("base64");
  }
  async function flush() {
    while (true) {
      const changes = {};
      for (const { t, rid } of db.prepare("select * from dirty").all()) {
        (changes[t] ??= { ids: [] }).ids.push(rid);
      }
      if (!Object.keys(changes).length) break;
      for (const t of Object.keys(changes))
        changes[t].rows = read(
          t,
          "where rowid in (select rid from dirty where t='" + t + "')",
        );
      db.exec("delete from dirty");
      compress(changes);
      await save(changes);
    }
    pending = null;
  }
  function change() {
    if (!pending)
      pending = Promise.resolve()
        .then(flush)
        .catch((e) => {
          console.error("Persistence stopped:", e.message);
          process.exit(1);
        });
  }
  return { load, change, wait: () => pending };
};
