"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { randomUUID } = require("node:crypto");
const verify = (bytes, password) =>
  require("./backup").restore(bytes, password, ":memory:");
function archive(store, dir, password) {
  if (!path.isAbsolute(dir) || !fs.statSync(dir).isDirectory())
    throw Error("Choose an existing external backup directory");
  const folder = fs.realpathSync(dir);
  const relative = path.relative(path.resolve(__dirname, ".."), folder);
  if (!relative.startsWith(".." + path.sep) && !path.isAbsolute(relative))
    throw Error("Use a folder outside the project");
  const bytes = store.snapshot(password),
    count = verify(bytes, password);
  const file = path.join(
    folder,
    "duel-" + Date.now() + "-" + randomUUID() + ".enc",
  );
  fs.writeFileSync(file, bytes, { mode: 0o600, flag: "wx", flush: true });
  if (verify(fs.readFileSync(file), password) !== count)
    throw Error("Receipt mismatch");
  return { file, count };
}
function schedule(store) {
  const dir = process.env.DUEL_ARCHIVE_DIR,
    password = process.env.DUEL_ARCHIVE_PASSWORD;
  if (!dir || !password) return;
  const save = () => {
    try {
      const { count } = archive(store, dir, password);
      store.finance.put("!", "scheduledBackup", {
        at: Date.now(),
        ok: true,
        count,
      });
    } catch {
      console.error("Scheduled backup failed");
      store.finance.put("!", "scheduledBackup", { at: Date.now(), ok: false });
    }
  };
  const check = () => {
    const previous = store.finance.get("!", "scheduledBackup");
    if (
      !previous ||
      Date.now() - previous.at >= (previous.ok ? 86400000 : 3600000)
    )
      save();
  };
  check();
  setInterval(check, 3600000).unref();
}
module.exports = { verify, archive, schedule };
if (require.main === module) {
  const count = verify(
    fs.readFileSync(process.argv[2]),
    process.env.BACKUP_PASSWORD,
  );
  console.log("Verified in memory:", count, "receipts");
}
