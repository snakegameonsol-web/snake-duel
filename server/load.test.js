const { spawn } = require("node:child_process");
const http = require("node:http"),
  WS = require("ws"),
  assert = require("node:assert/strict");
const count = Number(process.argv[2] || 140);
const auth = http.createServer((q, r) =>
  r.end(
    JSON.stringify({
      id: q.headers.authorization.slice(7),
      email_confirmed_at: "yes",
    }),
  ),
);
auth.listen(19987, "127.0.0.1", async () => {
  const child = spawn(process.execPath, ["server.js"], {
    env: {
      ...process.env,
      PORT: "19988",
      LOAD_TEST: "yes",
      DUEL_ARCHIVE_DIR: "",
      SNAKE_LOCAL: "1",
      DB_PATH: ":memory:",
      SUPABASE_URL: "http://127.0.0.1:19987",
      SUPABASE_PUBLISHABLE_KEY: "mock",
      RENDER: "false",
      ARENA_CLOUD: "0",
    },
    stdio: ["ignore", "pipe", "inherit", "ipc"],
  });
  let peakMemory = 0,
    cpu = 0,
    p95 = 0,
    errors = 0;
  const latency = [];
  child.on("message", (m) => {
    peakMemory = Math.max(peakMemory, m.memoryMB);
    cpu = m.cpuSeconds;
    p95 = m.loopP95ms;
    errors = m.errors;
  });
  const sockets = [],
    matches = new Map();
  let active = 0,
    peak = 0,
    frames = 0;
  try {
    await Promise.race([
      new Promise((r) => child.stdout.once("data", r)),
      new Promise((_, fail) =>
        setTimeout(() => fail(Error("Startup timeout")), 8000).unref(),
      ),
    ]);
    await Promise.all(
      Array.from(
        { length: count },
        (_, i) =>
          new Promise((resolve, reject) => {
            const ws = new WS("ws://127.0.0.1:19988/ws");
            sockets.push(ws);
            const timer = setTimeout(
              () => reject(Error("Timeout " + i)),
              60000,
            );
            timer.unref();
            const send = (o) => ws.send(JSON.stringify(o));
            ws.on("error", reject);
            ws.on("open", () =>
              send({ type: "hello", accessToken: "tester" + i }),
            );
            ws.on("message", (raw) => {
              const m = JSON.parse(raw);
              if (m.type === "online" && Number.isFinite(m.ping))
                latency.push(m.ping);
              if (m.type === "welcome")
                send({ type: "join_queue", mode: "Free" });
              if (m.type === "match_found")
                matches.set(m.matchId, 1 + (matches.get(m.matchId) || 0));
              if (m.type === "match_start") peak = Math.max(peak, ++active);
              if (m.type === "state") frames++;
              if (m.type === "match_over") {
                active--;
                clearTimeout(timer);
                resolve();
              }
              if (m.type === "error") reject(Error(m.message));
            });
          }),
      ),
    );
    assert.equal(errors, 0);
    assert.ok(frames >= count);
    assert.equal(matches.size, count / 2);
    assert.equal(peak, count);
    assert.equal(active, 0);
    assert([...matches.values()].every((x) => x === 2));
    console.log({
      clients: sockets.length,
      peakMemory,
      cpu,
      p95,
      errors,
      ping95: latency.sort((a, b) => a - b)[Math.floor(latency.length * 0.95)],
      peakMatches: peak / 2,
      completed: matches.size,
      frames,
    });
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    for (const ws of sockets) ws.terminate();
    child.kill();
    auth.close();
  }
});
