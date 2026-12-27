"use strict";
const fs = require("node:fs"),
  crypto = require("node:crypto"),
  z = require("node:zlib"),
  { DatabaseSync } = require("node:sqlite");
function snapshot(db, phrase) {
  if (typeof phrase !== "string" || phrase.length < 16 || phrase.length > 256)
    throw Error("Choose a backup password of 16–256 characters.");
  const tables = db
    .prepare(
      "select name,sql from sqlite_schema where type='table' and name not like 'sqlite_%'",
    )
    .all()
    .map(({ name, sql }) => ({
      name,
      sql,
      rows: db.prepare("select rowid,* from " + name).all(),
    }));
  const indexes = db
    .prepare(
      "select sql from sqlite_schema where type='index' and sql is not null",
    )
    .all();
  const salt = crypto.randomBytes(16),
    iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    crypto.scryptSync(phrase, salt, 32),
    iv,
  );
  const data = Buffer.concat([
    cipher.update(z.gzipSync(JSON.stringify({ tables, indexes }))),
    cipher.final(),
  ]);
  return Buffer.concat([salt, iv, cipher.getAuthTag(), data]);
}
function restore(bytes, phrase, file) {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    crypto.scryptSync(phrase, bytes.subarray(0, 16), 32),
    bytes.subarray(16, 28),
  );
  decipher.setAuthTag(bytes.subarray(28, 44));
  const { tables, indexes } = JSON.parse(
    z.gunzipSync(
      Buffer.concat([decipher.update(bytes.subarray(44)), decipher.final()]),
    ),
  );
  if (file !== ":memory:") fs.closeSync(fs.openSync(file, "wx", 0o600));
  const db = new DatabaseSync(file);
  try {
    db.exec("begin");
    for (const { name, sql, rows } of tables) {
      db.exec(sql);
      if (!rows.length) continue;
      const keys = Object.keys(rows[0]),
        insert = db.prepare(
          "insert into " +
            name +
            "(" +
            keys.join(",") +
            ") values(" +
            keys.map(() => "?").join(",") +
            ")",
        );
      for (const row of rows) insert.run(...keys.map((k) => row[k]));
    }
    for (const x of indexes) db.exec(x.sql);
    if (db.prepare("pragma integrity_check").get().integrity_check !== "ok")
      throw Error("Invalid snapshot");
    for (const { name, rows } of tables) {
      const actual = db.prepare("select rowid,* from " + name).all();
      require("node:assert/strict").deepEqual(
        JSON.parse(JSON.stringify(actual)),
        rows,
      );
    }
    db.exec("commit");
    return db.prepare("select count(*) n from ledger").get().n;
  } finally {
    db.close();
  }
}
module.exports = { snapshot, restore };
if (require.main === module)
  console.log(
    "Restored receipts",
    restore(
      fs.readFileSync(process.argv[2]),
      process.env.BACKUP_PASSWORD,
      process.argv[3],
    ),
  );
