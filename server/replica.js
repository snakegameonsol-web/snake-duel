"use strict";
const { randomUUID } = require("node:crypto");
const { gzipSync, gunzipSync } = require("node:zlib");

// The free beta has a single writer. An old process must never overwrite a newer revision.
module.exports = function replica(db, url, key) {
  if (!key) throw Error("Missing server storage key");
  const endpoint = url + "/rest/v1/snake_duel_beta?id=eq.1";
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;
  const tables = ["users", "ledger", "holds", "games", "support", "replay"];
  let revision,
    pending,
    dirty = false;
  async function request(query, options = {}) {
    const response = await fetch(endpoint + query, {
      headers,
      signal: AbortSignal.timeout(8000),
      ...options,
    });
    if (!response.ok) throw Error("Game storage HTTP " + response.status);
    const rows = await response.json();
    if (rows.length !== 1) throw Error("Missing or superseded game revision");
    return rows[0];
  }
  async function load() {
    const row = await request("&select=revision,payload");
    revision = row.revision;
    if (!row.payload) return;
    const snapshot = JSON.parse(gunzipSync(Buffer.from(row.payload, "base64")));
    db.exec("begin");
    try {
      for (const table of tables) {
        const cols = db.prepare("pragma table_info(" + table + ")").all();
        const insert = db.prepare(
          "insert into " +
            table +
            " values(" +
            cols.map(() => "?").join(",") +
            ")",
        );
        for (const item of snapshot[table])
          insert.run(
            ...cols.map(
              (c) => item[c.name] ?? (c.name === "closed" ? 0 : null),
            ),
          );
      }
      db.exec("commit");
    } catch (e) {
      db.exec("rollback");
      throw e;
    }
  }
  async function flush() {
    while (dirty) {
      dirty = false;
      const state = Object.fromEntries(
        tables.map((t) => [
          t,
          db.prepare("select * from " + t + " order by rowid").all(),
        ]),
      );
      const payload = gzipSync(JSON.stringify(state), { level: 2 }).toString(
        "base64",
      );
      const next = randomUUID();
      const saved = await request(
        "&revision=eq." + revision + "&select=revision",
        {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify({
            revision: next,
            payload,
            saved_at: new Date().toISOString(),
          }),
        },
      );
      if (saved.revision !== next) throw Error("Game save failed");
      revision = next;
    }
    pending = null;
  }
  function change() {
    dirty = true;
    if (!pending)
      pending = Promise.resolve()
        .then(flush)
        .catch((e) => {
          console.error(
            "Persistence unavailable, stopping to preserve the last saved revision.",
            e.message,
          );
          process.exit(1);
        });
  }
  return { load, change, wait: () => pending };
};
