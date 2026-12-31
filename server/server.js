"use strict";

const http = require("node:http");
const { randomUUID } = require("node:crypto");
const { WebSocket, WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT) || 10000;
const BOARD = 25;
const sprint = require("./sprint");
const HEARTBEAT_MS = 25;
const movement = require("./movement");
const COUNTDOWN_SECONDS = 3;
const RECONNECT_GRACE_MS = 15000;
const CLIENT_HEARTBEAT_MS = 2500;
const settings = require("../supabase-config.js");
const SUPABASE_URL = (
  process.env.SUPABASE_URL ||
  settings.SNAKE_DUEL_SUPABASE_URL ||
  ""
).replace(/\/$/, "");
const SUPABASE_PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  settings.SNAKE_DUEL_SUPABASE_PUBLISHABLE_KEY ||
  "";

const MAX_CLIENTS = 500;
const MAX_MESSAGE_BYTES = 8192;
const MAX_REPLAY_FRAMES = 3000;
const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
);
const DIRECTIONS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const clients = new Set(),
  activity = new Map();
setInterval(() => {
  for (const [key, list] of activity)
    if (Date.now() - list.at(-1).at > 10000) activity.delete(key);
}, 30000).unref();
const networks = new Map();
function flag(c, event, detail) {
  const now = Date.now();
  if (now - (c.lastFlag || 0) < 10000) return;
  c.lastFlag = now;
  store.finance.audit(
    c.accountId || "Guest",
    "Risk · " + event,
    String(detail || "").slice(0, 180),
  );
}
setInterval(() => {
  for (const [key, r] of networks)
    if (Date.now() - r.start > 60000) networks.delete(key);
}, 60000).unref();
const waiting = [];
const matches = new Map();
const suspendedPlayers = new Map();
const expiredSessions = new Map();
const rematches = new Map();
const online = (id) =>
  id &&
  [...clients].find(
    (c) => c.accountId === id && c.ready && c.ws.readyState === WebSocket.OPEN,
  );
const available = (p) =>
  p && !p.match && !waiting.includes(p) && !store.user(p.accountId)?.blocked;
function refresh(p) {
  if (available(p))
    send(p, { type: "clubUpdate", club: store.club.summary(p.accountId) });
}
function community(c, m) {
  const id = c.accountId,
    club = store.club;
  store.check(available(c));
  if (m.op === "challenge" || m.op === "join") {
    store.check(!stopped("Free"), stopped("Free"));
    const other = online(club.resolve(m.code));
    store.check(
      available(other) &&
        club.friends(id, other.accountId) &&
        !store.settings().maintenance,
      "Friend unavailable.",
    );
    if (m.op === "challenge") {
      c.invite = { to: other, until: Date.now() + 45000 };
      club.notify(
        other.accountId,
        c.name + " invited you to a private Free Duel (45s).",
        club.identify(id),
      );
      refresh(other);
      return send(c, {
        type: "notice",
        text: "Invite sent. Stay available for 45 seconds.",
      });
    }
    store.check(
      other.invite?.to === c && other.invite.until > Date.now(),
      "This invitation has expired.",
    );
    const room = randomUUID();
    for (const p of [other, c]) {
      cancelRematch(p.rematch);
      p.mode = "Free";
      p.room = room;
    }
    return createMatch(other, c, 0);
  }
  const result = club.act(id, m, (uid) => {
    const p = online(uid);
    return !p
      ? "Offline"
      : p.match
        ? "In game"
        : p.invite?.to === c && p.invite.until > Date.now()
          ? "Invited"
          : waiting.includes(p)
            ? "Searching"
            : "Online";
  });
  if (result.type) return send(c, result);
  if (result.changed) refresh(online(result.changed));
  if (["announce", "adjust", "toggle", "mission"].includes(m.op)) {
    for (const p of clients) if (p.accountId && p !== c) refresh(p);
    send(c, store.action(id, { type: "data" }));
  } else refresh(c);
  send(c, {
    type: "notice",
    text:
      {
        message: "Message sent.",
        request: "Friend request sent.",
        report: "Report submitted.",
        announce: "Announcement published.",
      }[m.op] || "Saved.",
  });
}

function rematch(c, m) {
  const r = rematches.get(m.ref);
  store.check(
    r && r.players.includes(c) && !waiting.includes(c) && !c.match,
    "Rematch unavailable.",
  );
  if (m.cancel) {
    cancelRematch(r);
    return;
  }
  store.check(
    !store.settings().maintenance && r.fee === store.settings().fee,
    "Match terms changed. Search again.",
  );
  r.accept.add(c);
  for (const p of r.players)
    send(p, { type: "rematch_status", ref: r.ref, accepted: r.accept.has(p) });
  if (r.accept.size === 2) {
    cancelRematch(r, false);
    try {
      for (const p of r.players) {
        store.check(
          !p.match &&
            !waiting.includes(p) &&
            p.ws.readyState === WebSocket.OPEN &&
            !store.user(p.accountId).blocked,
        );
        p.mode = r.mode;
        p.timed = r.timed;
        p.room = r.room;
      }
      createMatch(...r.players, r.amount);
    } catch {
      for (const p of r.players)
        send(p, {
          type: "error",
          message: "Rematch unavailable. Check test balances.",
        });
    }
  }
}
function cancelRematch(r, notify = true) {
  if (!r || !rematches.delete(r.ref)) return;
  clearTimeout(r.timer);
  for (const p of r.players) {
    p.rematch = null;
    if (notify) send(p, { type: "rematch_status", ref: r.ref, closed: true });
  }
}

let startupUnchanged = false;
let integrity = "checking",
  lastCheck = 0,
  errors = 0;
const { monitorEventLoopDelay } = require("node:perf_hooks"),
  delay = monitorEventLoopDelay({ resolution: 20 });
delay.enable();
function metrics() {
  return {
    integrity,
    lastCheck,
    errors,
    connections: clients.size,
    waiting: waiting.length,
    matches: matches.size,
    uptimeSeconds: Math.round(process.uptime()),
    memoryMB: Math.round(process.memoryUsage().rss / 1048576),
    cpuSeconds: Math.round(
      (process.cpuUsage().user + process.cpuUsage().system) / 1000000,
    ),
    loopP95ms: Math.round(delay.percentile(95) / 1e6),
  };
}
function reconcile() {
  const broken = store.finance.overview().some((x) => x.difference || x.broken);
  if (broken && integrity !== "review")
    store.finance.audit(
      "system",
      "Risk · reconciliation mismatch",
      "Review financial reports",
    );
  integrity = broken ? "review" : "balanced";
  lastCheck = Date.now();
}
const server = http.createServer((request, response) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader(
    "Content-Security-Policy",
    "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  );
  response.setHeader("Cache-Control", "no-cache");
  request.url = request.url.split("?")[0];
  const files = {
    "/": "index.html",
    "/manifest.webmanifest": "manifest.webmanifest",
    "/app-192.png": "app-192.png",
    "/app-512.png": "app-512.png",
    "/install.js": "install.js",
    "/sw.js": "sw.js",
    "/beta.js": "beta.js",
    "/finance.js": "finance.js",
    "/club.js": "club.js",
    "/arcade.js": "arcade.js",
    "/arenas.js": "arenas.js",
    "/game.js": "game.js",
    "/style.css": "style.css",
    "/supabase-config.js": "supabase-config.js",
    "/auth.js":
      "server/node_modules/@supabase/supabase-js/dist/umd/supabase.js",
  };
  if (request.url === "/supabase-config.js") {
    response.setHeader("Content-Type", "text/javascript");
    return response.end(
      "window.SNAKE_DUEL_SUPABASE_URL=" +
        JSON.stringify(SUPABASE_URL) +
        ";window.SNAKE_DUEL_SUPABASE_PUBLISHABLE_KEY=" +
        JSON.stringify(SUPABASE_PUBLISHABLE_KEY),
    );
  }
  if (Object.hasOwn(files, request.url)) {
    response.setHeader(
      "Content-Type",
      request.url.endsWith(".png")
        ? "image/png"
        : request.url.endsWith(".webmanifest")
          ? "application/manifest+json"
          : request.url === "/"
            ? "text/html; charset=utf-8"
            : request.url.endsWith("css")
              ? "text/css"
              : "text/javascript",
    );
    const path = require("node:path").join(__dirname, "..", files[request.url]);
    const stat = require("node:fs").statSync(path, { throwIfNoEntry: false });
    if (!stat) {
      response.writeHead(404);
      response.end();
      return;
    }
    // Revalidate the entry page before loading versioned account form assets.
    if (request.url === "/") response.setHeader("Cache-Control", "no-store");
    const tag = 'W/"' + stat.size + "-" + stat.mtimeMs + '"';
    response.setHeader("ETag", tag);
    if (request.headers["if-none-match"] === tag) {
      response.writeHead(304);
      response.end();
      return;
    }
    require("node:fs")
      .createReadStream(path)
      .on("error", () => response.end())
      .pipe(response);
    return;
  }
  if (request.url === "/health") {
    response.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(
      JSON.stringify({
        status: "ok",
        integrity,
        lastCheck,
        errors,
        schema: "arena-v6d-sprint",
        startupUnchanged,
        testing: live.summary(),
        storage: store.cloud ? "supabase" : "local",
        service: "snake-duel-match-server",
        queuedPlayers: waiting.length,
        activeMatches: matches.size,
      }),
    );
    return;
  }
  response.writeHead(404, {
    "content-type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify({ error: "Not found" }));
});

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_MESSAGE_BYTES,
  perMessageDeflate: false,
});

server.on("upgrade", (request, socket, head) => {
  const origin = request.headers.origin;
  if (
    request.url !== "/ws" ||
    (origin &&
      !ALLOWED_ORIGINS.has(origin) &&
      origin !== "https://" + request.headers.host &&
      origin !== "http://localhost:" + PORT &&
      origin !== "http://127.0.0.1:" + PORT)
  ) {
    socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  if (clients.size >= MAX_CLIENTS) {
    socket.write(
      "HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n",
    );
    socket.destroy();
    return;
  }
  const network =
    process.env.RENDER === "true"
      ? request.headers["x-forwarded-for"]?.split(",").at(-1).trim()
      : socket.remoteAddress;
  if (network) {
    let r = networks.get(network);
    if (!r || Date.now() - r.start > 60000)
      networks.set(
        network,
        (r = { start: Date.now(), count: 0, ids: new Set() }),
      );
    if (
      ++r.count >
      (process.env.SNAKE_LOCAL === "1" &&
      process.env.DB_PATH === ":memory:" &&
      !store.cloud &&
      process.env.LOAD_TEST === "yes"
        ? 500
        : 150)
    ) {
      if (r.count === 151) store.log(null, "Connection limit reached");
      socket.destroy();
      return;
    }
    request.network = r;
    request.region = geo.lookup(network)?.country || "ZZ";
  }
  wss.handleUpgrade(request, socket, head, (ws) =>
    wss.emit("connection", ws, request),
  );
});

function send(client, message, encoded = null) {
  if (message.type === "data") {
    message.finance.enabled = store.finance.allowed(
      client.accountId,
      client.country,
    );
    if (message.finance.manager) message.finance.manager.metrics = metrics();
    message.finance.ip = client.country;
    message.finance.sid = client.sid;
  }
  if (client?.bot) return;
  if (message.type === "state" && client.ws?.bufferedAmount > 65536) return;
  const packet =
    typeof encoded === "string" ? encoded : JSON.stringify(message);
  const deliver = () => {
    if (client?.ws?.readyState === WebSocket.OPEN) {
      client.bytesSent = (client.bytesSent || 0) + Buffer.byteLength(packet);
      client.ws.send(packet);
    }
  };
  const pending = [
    "state",
    "online",
    "pong",
    "countdown",
    "match_start",
  ].includes(message.type)
    ? null
    : store.pending();
  if (pending) pending.then(deliver);
  else deliver();
}

async function verifySupabaseToken(token) {
  if (!token) return { accountId: null, status: "guest" };
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY)
    return { accountId: null, status: "server_unconfigured" };
  if (typeof token !== "string" || token.length > 7000)
    return { accountId: null, status: "invalid" };
  try {
    const response = await fetch(SUPABASE_URL + "/auth/v1/user", {
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        authorization: "Bearer " + token,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok)
      return {
        accountId: null,
        status: response.status === 401 ? "invalid" : "unavailable",
      };
    const user = await response.json();
    return {
      accountId:
        user.email_confirmed_at && typeof user.id === "string" ? user.id : null,
      status: user.id ? "authenticated" : "invalid",
    };
  } catch {
    return { accountId: null, status: "unavailable" };
  }
}

const store = require("./store");
const live = store.beta.live;
const sec = store.finance.security;
const geo = require("geoip-lite");
const queue = require("./queue")(waiting, send, createMatch);
function removeFromQueue(client) {
  if (waiting.includes(client)) queue.cancel(client);
}
function makeSnake(x, y, direction, tailDirection) {
  const body = [];
  for (let segment = 0; segment < 4; segment++)
    body.push({
      x: x + tailDirection.x * segment,
      y: y + tailDirection.y * segment,
    });
  return {
    body,
    direction,
    nextDirection: direction,
    alive: true,
    turnLocked: false,
    lastMovedAt: 0,
  };
}

function makeFood(match) {
  const { snakes } = match;
  const occupied = new Set(
    snakes.flatMap((snake) =>
      snake.body.map((point) => `${point.x},${point.y}`),
    ),
  );
  const available = [];
  for (let y = 1; y < BOARD - 1; y++)
    for (let x = 1; x < BOARD - 1; x++)
      if (!occupied.has(`${x},${y}`)) available.push({ x, y });
  if (snakes.length === 2 && available.length) {
    const distances = (point) =>
      snakes.map(({ body: [h] }) =>
        match.timed
          ? sprint.distance(h.x, point.x, BOARD - 2) +
            sprint.distance(h.y, point.y, BOARD - 2)
          : Math.abs(h.x - point.x) + Math.abs(h.y - point.y),
      );
    const gap = (point) => {
      const [a, b] = distances(point);
      return Math.abs(a - b);
    };
    const best = Math.min(...available.map(gap)),
      pool = available.filter((p) => gap(p) === best);
    const food = pool[require("node:crypto").randomInt(pool.length)];
    (match.foodLog ??= []).push({
      food,
      distances: distances(food),
      candidates: pool.length,
      at: Date.now(),
    });
    return food;
  }
  return available.length
    ? available[Math.floor(Math.random() * available.length)]
    : null;
}

function publicState(match) {
  const now = match.pausedAt ?? Date.now();
  const elapsedMs = match.startedAt
    ? Math.max(0, now - match.startedAt - match.pausedDurationMs)
    : 0;
  return {
    ...(match.timed
      ? {
          timed: true,
          remaining: sprint.remaining(elapsedMs),
          overtime: !!match.overtime,
        }
      : {}),
    skins: match.skins,
    snakes: match.snakes.map((snake) => ({
      body: snake.body,
      direction: snake.direction,
      alive: snake.alive,
      jump: snake.jump,
    })),
    scores: match.scores,
    ping: match.players.map((p) => (p.connected ? (p.rtt ?? null) : -1)),
    amount: match.amount,
    prize: match.prize,
    currency: match.mode,
    elapsedMs,
    speedMultipliers: match.scores.map((_, i) => movement.multiplier(match, i)),
    food: match.food,
    elapsedSeconds: Math.floor(elapsedMs / 1000),
  };
}

function recordReplayFrame(match, state) {
  if (!match.replayFrames) match.replayFrames = [];
  const frame = {
    ...(match.replayFrames.length === 0 ||
    match.replayFrames[0].t === state.elapsedMs
      ? { currency: state.currency, amount: state.amount }
      : {}),
    skins:
      match.replayFrames.length && match.replayFrames[0].t !== state.elapsedMs
        ? undefined
        : state.skins,
    timed: state.timed,
    remaining: state.remaining,
    overtime: state.overtime,
    t: Math.max(0, Number(state.elapsedMs) || 0),
    speed: state.speedMultipliers,
    s: state.scores.map((score) => Number(score) || 0),
    n: state.snakes.map((snake) => ({
      jump: snake.jump,
      b: snake.body.map((point) => point.y * BOARD + point.x),
      d:
        snake.direction.x === 1
          ? 1
          : snake.direction.y === 1
            ? 2
            : snake.direction.x === -1
              ? 3
              : 0,
      a: Boolean(snake.alive),
    })),
    f: state.food ? state.food.y * BOARD + state.food.x : null,
  };
  const previous = match.replayFrames[match.replayFrames.length - 1];
  if (previous && previous.t === frame.t)
    match.replayFrames[match.replayFrames.length - 1] = frame;
  else {
    if (match.replayFrames.length >= MAX_REPLAY_FRAMES)
      match.replayFrames = match.replayFrames.filter(
        (_item, index) => index % 2 === 0,
      );
    match.replayFrames.push(frame);
  }
}

const stopped = store.beta.stopped;
function createMatch(first, second, amount) {
  const timed = !!amount && first.timed === true;
  store.check(!amount || first.timed === second.timed);
  store.check(!stopped(first.mode, timed), stopped(first.mode, timed));
  const cfg = store.settings();
  store.check(
    !cfg.maintenance &&
      (!amount || (amount >= cfg.entry && amount <= cfg.maximum)),
  );
  const players = [first, second].filter(Boolean);
  for (const p of players) {
    store.check(
      store.finance.access(p.country).mode !== "Restricted" &&
        (!p.accountId ||
          store.finance.access(store.finance.kyc(p.accountId).country).mode !==
            "Restricted"),
      "Region restricted.",
    );
    if (amount) store.finance.canPlay(p, first.mode, amount);
  }
  const match = {
    id: randomUUID(),
    players,
    accountIds: players.map((player) => player.accountId || null),
    finished: false,
    phase: "countdown",
    snakes: [
      makeSnake(5, 7, DIRECTIONS.right, DIRECTIONS.left),
      makeSnake(19, 17, DIRECTIONS.left, DIRECTIONS.right),
    ],
    scores: [0, 0],
    food: null,
    startedAt: 0,
    tickTimer: null,
    replayFrames: [],
    countdownTimer: null,
    countdownSeconds: COUNTDOWN_SECONDS,
    disconnected: new Map(),
    paused: false,
    pausedAt: null,
    pausedDurationMs: 0,
  };
  match.timed = timed;
  match.amount = amount || 0;
  match.fee = store.settings().fee;
  match.prize = store.prize(match.amount, match.fee);
  match.bot = second?.bot;
  if (match.bot) match.accountIds.pop();
  match.solo = !second;
  match.mode = first.mode;
  match.speedProfile = movement.profile(
    match,
    store.finance.get("!", "speedProfiles", {}).profiles,
  );
  match.private = !!second && !!first.room;
  match.room = match.private ? first.room : "";
  match.skins = match.accountIds.map((id) => store.club.skin(id));
  if (match.bot) match.skins.push(match.skins[0]);
  for (const p of players) p.invite = null;
  if (match.solo) {
    match.snakes.pop();
    match.scores.pop();
  }
  if (amount) store.hold(match.id, ...match.accountIds, match.mode, amount);
  live.begin(match);
  match.food = makeFood(match);
  matches.set(match.id, match);
  players.forEach((player, index) => {
    player.excessTurns = 0;
    player.match = match;
    player.playerIndex = index;
    player.connected = true;
    send(player, {
      type: "match_found",
      state: publicState(match),
      mode: match.mode,
      matchId: match.id,
      playerIndex: index,
      players: players.map((item) => ({
        name: item.name,
        cups: item.accountId ? store.club.rank(item.accountId).cups : null,
      })),
    });
  });
  const saved = store.pending();
  if (saved) saved.then(() => runCountdown(match));
  else runCountdown(match);
}

function stopCountdown(match) {
  if (!match.countdownTimer) return;
  clearInterval(match.countdownTimer);
  match.countdownTimer = null;
}

function runCountdown(match) {
  if (
    match.finished ||
    match.phase !== "countdown" ||
    match.paused ||
    match.countdownTimer
  )
    return;
  match.countdownTimer = setInterval(() => {
    if (match.finished || match.paused) {
      stopCountdown(match);
      return;
    }
    if (
      match.players.some(
        (player) =>
          !player.connected || player.ws.readyState !== WebSocket.OPEN,
      )
    ) {
      stopCountdown(match);
      return;
    }
    const seconds = match.countdownSeconds;
    match.players.forEach((player) =>
      send(player, { type: "countdown", seconds }),
    );
    match.countdownSeconds -= 1;
    if (match.countdownSeconds < 1) {
      stopCountdown(match);
      startMatch(match);
    }
  }, 1000);
}

function startMatch(match) {
  if (match.finished) return;
  match.phase = "playing";
  match.startedAt = Date.now();
  match.snakes.forEach((snake) => {
    snake.lastMovedAt = match.startedAt;
  });
  const state = publicState(match);
  recordReplayFrame(match, state);
  match.players.forEach((player) =>
    send(player, { type: "match_start", state }),
  );
  scheduleNextTick(match);
}

function scheduleNextTick(match) {
  if (match.review) return;
  if (match.finished || match.paused) return;
  match.lastTick = Date.now();
  const delay = movement.delay(match, match.lastTick, HEARTBEAT_MS);
  match.tickTimer = setTimeout(() => {
    try {
      if (match.live)
        match.live.delay = Math.max(
          match.live.delay,
          Date.now() - match.lastTick - delay,
        );
      if (Date.now() - match.lastTick > 2000) throw Error("Server delay");
      tickMatch(match);
    } catch (err) {
      if (match.finished) throw err;
      if (match.live)
        live.diagnostic(err.message === "Server delay" ? "delay" : "render");
      finishMatch(match, null, {
        cancelled: true,
        reason: "Technical interruption",
      });
    }
    scheduleNextTick(match);
  }, delay);
}

function isSame(a, b) {
  return a.x === b.x && a.y === b.y;
}

function tickMatch(match) {
  if (match.finished || match.paused) return;
  const now = Date.now();
  const moving = movement.due(match, now);
  if (match.timed) {
    const elapsed = now - match.startedAt - match.pausedDurationMs;
    const ended = sprint.outcome(match, elapsed);
    if (ended) {
      match.reason = ended.reason;
      return finishMatch(match, ended.winner);
    }
    if (!moving.some(Boolean)) return;
    if (sprint.step(match, BOARD, now, moving)) {
      match.food = makeFood(match);
      const final = sprint.outcome(match, elapsed);
      if (final) {
        match.reason = final.reason;
        return finishMatch(match, final.winner);
      }
    }
    return sendFrame(match);
  }
  if (!moving.some(Boolean)) return;
  if (match.bot && moving[1]) require("./bot")(match, BOARD, DIRECTIONS);
  const nextHeads = match.snakes.map((snake, index) =>
    moving[index]
      ? {
          x: snake.body[0].x + snake.nextDirection.x,
          y: snake.body[0].y + snake.nextDirection.y,
        }
      : snake.body[0],
  );
  const eating = nextHeads.map(
    (head, index) =>
      moving[index] && Boolean(match.food && isSame(head, match.food)),
  );
  const dead = [false, false],
    causes = [];

  match.snakes.forEach((snake, index) => {
    if (!moving[index]) return;
    const head = nextHeads[index];
    const ownBody = eating[index] ? snake.body : snake.body.slice(0, -1);
    if (
      head.x < 1 ||
      head.y < 1 ||
      head.x >= BOARD - 1 ||
      head.y >= BOARD - 1 ||
      ownBody.some((point) => isSame(point, head))
    ) {
      dead[index] = true;
      causes[index] = ownBody.some((p) => isSame(p, head))
        ? "hit own body"
        : "hit the wall";
    }
  });

  for (let index = 0; index < (match.solo ? 0 : 2); index++) {
    if (!moving[index]) continue;
    const otherIndex = 1 - index;
    const other = match.snakes[otherIndex];
    const otherBody =
      moving[otherIndex] && !eating[otherIndex]
        ? other.body.slice(0, -1)
        : other.body;
    if (otherBody.some((point) => isSame(point, nextHeads[index]))) {
      dead[index] = true;
      causes[index] = "hit the other snake";
    }
  }
  if (moving[0] && moving[1] && isSame(nextHeads[0], nextHeads[1])) {
    dead[0] = true;
    dead[1] = true;
  }
  if (
    moving[0] &&
    moving[1] &&
    isSame(nextHeads[0], match.snakes[1].body[0]) &&
    isSame(nextHeads[1], match.snakes[0].body[0])
  ) {
    dead[0] = true;
    dead[1] = true;
  }

  if (dead[0] || dead[1]) {
    match.reason =
      moving[0] &&
      moving[1] &&
      (isSame(nextHeads[0], nextHeads[1]) ||
        (isSame(nextHeads[0], match.snakes[1].body[0]) &&
          isSame(nextHeads[1], match.snakes[0].body[0])))
        ? "Head-on collision"
        : causes
            .map((v, i) => (i ? "Red" : "Blue") + " " + v)
            .filter(Boolean)
            .join(" · ");
    match.snakes.forEach((snake, index) => {
      snake.alive = !dead[index];
    });
    finishMatch(match, dead[0] === dead[1] ? null : dead[0] ? 1 : 0);
    return;
  }

  match.snakes.forEach((snake, index) => {
    if (!moving[index]) return;
    snake.direction = snake.nextDirection;
    snake.body.unshift(nextHeads[index]);
    if (eating[index]) match.scores[index] += 1;
    else snake.body.pop();
    snake.lastMovedAt = now;
    snake.turnLocked = false;
  });
  if (eating.some(Boolean)) match.food = makeFood(match);
  sendFrame(match);
  if (!match.food) match.reason = "Board filled";
  if (!match.food)
    finishMatch(
      match,
      match.solo
        ? 0
        : match.scores[0] === match.scores[1]
          ? null
          : match.scores[0] > match.scores[1]
            ? 0
            : 1,
    );
}
function sendFrame(match) {
  const state = publicState(match);
  recordReplayFrame(match, state);
  const frame = { type: "state", state },
    encoded = JSON.stringify(frame);
  match.players.forEach((player) => send(player, frame, encoded));
}

function clearMatchReconnects(match) {
  stopCountdown(match);
  for (const player of match.disconnected.values()) {
    clearTimeout(player.reconnectTimer);
    if (player.playerId) suspendedPlayers.delete(player.playerId);
  }
  match.disconnected.clear();
  if (match.pausedAt !== null) {
    match.pausedDurationMs += Date.now() - match.pausedAt;
    match.pausedAt = null;
  }
  match.paused = false;
}

function rememberExpiredSession(playerId, result) {
  if (!playerId) return;
  const previous = expiredSessions.get(playerId);
  if (previous) clearTimeout(previous.timer);
  const record = {
    ...(!result.ref ? { summary: previous?.summary, xp: previous?.xp } : {}),
    ...result,
    expiresAt: Date.now() + 60000,
    timer: setTimeout(() => expiredSessions.delete(playerId), 60000),
  };
  expiredSessions.set(playerId, record);
}

function checkResult(match, winner) {
  clearTimeout(match.review?.timer);
  const r = (match.review = {
    winner,
    key: randomUUID(),
    seen: new Set(),
    at: Date.now(),
  });
  r.timer = setTimeout(() => {
    if (match.finished || r !== match.review) return;
    if (Date.now() - r.at > 2200)
      return finishMatch(match, null, {
        cancelled: true,
        reason: "Technical interruption",
      });
    for (const p of match.players)
      if (!r.seen.has(p) && p.ws.readyState === WebSocket.OPEN)
        p.ws.terminate();
  }, 1500);
  for (const p of match.players)
    if (p.ws.readyState === WebSocket.OPEN) p.ws.ping(r.key);
}
function finishMatch(match, winner, options = {}) {
  if (match.finished) return;
  if (
    match.amount &&
    !options.cancelled &&
    options.forfeitIndex == null &&
    !options.checked
  )
    return checkResult(match, winner);
  clearTimeout(match.review?.timer);
  match.finished = true;
  clearTimeout(match.tickTimer);
  clearMatchReconnects(match);
  matches.delete(match.id);
  const state = publicState(match);
  recordReplayFrame(match, state);
  match.reason = options.reason || match.reason;
  match.elapsed = state.elapsedSeconds;
  try {
    store.finish(match, winner, options.cancelled);
  } catch (e) {
    if (match.live) live.diagnostic("settlement");
    throw e;
  }
  if (match.amount && options.forfeitIndex != null) {
    const p = match.players[options.forfeitIndex],
      now = Date.now();
    const recent = store.finance
      .get(p.accountId, "forfeits", [])
      .filter((t) => now - t < 3600000);
    recent.push(now);
    store.finance.put(p.accountId, "forfeits", recent.slice(-20));
    if (recent.length >= 3)
      flag(p, "Repeated paid forfeits", match.id + " · " + match.reason);
  }
  const again =
    !match.solo &&
    !match.bot &&
    !options.cancelled &&
    match.players.every((p) => p.ws.readyState === WebSocket.OPEN);
  if (again) {
    const r = {
      players: match.players,
      mode: match.mode,
      timed: match.timed,
      room: match.room,
      amount: match.amount,
      fee: match.fee,
      ref: match.id,
      accept: new Set(),
    };
    rematches.set(r.ref, r);
    for (const p of r.players) p.rematch = r;
    r.timer = setTimeout(() => cancelRematch(r), 45000);
  }
  match.players.forEach((player, index) => {
    const summary = {
      cup: match.cups?.[index],
      completed: match.completed?.[index],
      personal: match.personal,
      replay: !!match.accountIds[0] && !!match.replayFrames?.length,
      players: match.players.map((p) => ({
        name: p.name,
        skin: match.skins?.[match.players.indexOf(p)],
        icon: p.accountId ? store.user(p.accountId)?.icon : "",
        code: p.accountId ? store.club.identify(p.accountId) : null,
      })),
    };
    player.match = null;
    player.playerIndex = null;
    if (player.accountId)
      rememberExpiredSession(player.playerId, {
        type: "match_expired",
        ref: match.id,
        playerIndex: index,
        winner,
        state,
        reason: match.reason,
        cancelled: options.cancelled,
        summary,
        xp: match.xp?.[index],
      });
    if (options.forfeitIndex !== undefined && index !== options.forfeitIndex) {
      send(player, {
        type: "opponent_left",
        playerIndex: index,
        summary,
        xp: match.xp?.[index],
        ref: match.id,
        again,
        winner,
        state,
        reason: options.reason || "forfeit",
      });
    } else {
      send(player, {
        type: "match_over",
        playerIndex: index,
        summary,
        xp: match.xp?.[index],
        ref: match.id,
        again,
        winner,
        state,
        reason: match.reason,
        cancelled: options.cancelled,
      });
    }
  });
}

function leaveMatch(client) {
  const match = client.match;
  if (!match || match.finished) return;
  if (match.review) return;
  if (match.solo) return finishMatch(match, null, { reason: "Run ended" });
  const quitterIndex = client.playerIndex;
  const winner = 1 - quitterIndex;
  const disconnectedOpponent = match.disconnected.get(winner);
  const state = publicState(match);
  finishMatch(match, winner, { forfeitIndex: quitterIndex, reason: "forfeit" });
  if (disconnectedOpponent) {
    rememberExpiredSession(disconnectedOpponent.playerId, {
      type: "match_expired",
      winner,
      playerIndex: winner,
      state,
      reason: "opponent_left",
      replayFrames: match.replayFrames || [],
      players: match.players.map((player) => ({ name: player.name })),
    });
  }
}

function pauseMatchForDisconnect(client) {
  const match = client.match;
  if (!match || match.finished || client.playerIndex === null) return;
  const index = client.playerIndex;
  live.drop(client);
  if (match.solo || match.bot)
    return finishMatch(match, null, {
      cancelled: !!match.bot,
      reason: "Disconnected",
    });
  if (client.accountId)
    store.finance.audit(
      client.accountId,
      "Connection lost",
      match.id + " · " + (client.rtt ?? "?") + " ms",
    );
  match.hadDisconnect = true;
  client.connected = false;
  if (!match.paused) {
    match.paused = true;
    match.pausedAt = Date.now();
    clearTimeout(match.tickTimer);
    match.tickTimer = null;
    stopCountdown(match);
  }
  match.disconnected.set(index, client);
  suspendedPlayers.set(client.playerId, { match, client, index });
  client.reconnectTimer = setTimeout(
    () => expireDisconnectedPlayer(match, index, client),
    RECONNECT_GRACE_MS,
  );
  if (match.disconnected.size === 2)
    return expireDisconnectedPlayer(match, index, client);
  const opponent = match.players[1 - index];
  send(opponent, {
    type: "opponent_disconnected",
    phase: match.phase,
    reconnectInSeconds: Math.ceil(RECONNECT_GRACE_MS / 1000),
    state: publicState(match),
  });
}

function resumeDisconnectedPlayer(client) {
  const suspended = suspendedPlayers.get(client.playerId);
  if (!suspended) return false;
  const { match, client: previousClient, index } = suspended;
  if (match.finished || match.disconnected.get(index) !== previousClient) {
    suspendedPlayers.delete(client.playerId);
    return false;
  }

  store.finance.audit(client.accountId, "Connection restored", match.id);
  live.resume(match, index);
  clearTimeout(previousClient.reconnectTimer);
  suspendedPlayers.delete(client.playerId);
  match.disconnected.delete(index);
  client.name = previousClient.name;
  client.match = match;
  client.playerIndex = index;
  client.connected = true;
  match.players[index] = client;
  previousClient.match = null;
  previousClient.playerIndex = null;

  if (match.disconnected.size === 0 && match.paused) {
    const now = Date.now();
    if (match.pausedAt !== null) match.pausedDurationMs += now - match.pausedAt;
    match.pausedAt = null;
    match.paused = false;
    if (match.phase === "playing") {
      match.snakes.forEach((snake) => {
        snake.lastMovedAt = now;
      });
      if (match.review) checkResult(match, match.review.winner);
      else scheduleNextTick(match);
    } else {
      runCountdown(match);
    }
  }

  const state = publicState(match);
  const players = match.players.map((player) => ({
    name: player.name,
    cups: player.accountId ? store.club.rank(player.accountId).cups : null,
  }));
  send(client, {
    type: "match_resumed",
    mode: match.mode,
    matchId: match.id,
    playerIndex: index,
    players,
    phase: match.phase,
    paused: match.paused,
    countdownSeconds: match.countdownSeconds,
    state,
    replayFrames: match.replayFrames || [],
  });
  send(match.players[1 - index], {
    type: "opponent_reconnected",
    phase: match.phase,
    paused: match.paused,
    countdownSeconds: match.countdownSeconds,
    state,
  });
  return true;
}

function resumeActivePlayer(client) {
  const previousClient = [...clients].find(
    (item) =>
      item !== client &&
      item.playerId === client.playerId &&
      item.match &&
      !item.match.finished,
  );
  if (!previousClient) return false;
  const match = previousClient.match;
  const index = previousClient.playerIndex;
  if (!match.paused) {
    match.paused = true;
    match.pausedAt = Date.now();
    clearTimeout(match.tickTimer);
    match.tickTimer = null;
    stopCountdown(match);
  }
  previousClient.connected = false;
  clients.delete(previousClient);
  match.disconnected.set(index, previousClient);
  suspendedPlayers.set(client.playerId, {
    match,
    client: previousClient,
    index,
  });
  previousClient.ws.close(4001, "Player reconnected");
  return resumeDisconnectedPlayer(client);
}

function expireDisconnectedPlayer(match, index, client) {
  if (match.finished || match.disconnected.get(index) !== client) return;
  const otherIndex = 1 - index;
  const state = publicState(match);
  if (match.disconnected.has(otherIndex)) {
    const disconnectedPlayers = [...match.disconnected.entries()];
    finishMatch(match, null, { cancelled: true, reason: "both_disconnected" });
    for (const [playerIndex, player] of disconnectedPlayers) {
      rememberExpiredSession(player.playerId, {
        type: "match_expired",
        winner: null,
        playerIndex,
        state,
        reason: "both_disconnected",
        replayFrames: match.replayFrames || [],
        players: match.players.map((item) => ({
          name: item.name,
          cups: item.accountId ? store.club.rank(item.accountId).cups : null,
        })),
      });
    }
    return;
  }
  finishMatch(match, otherIndex, {
    forfeitIndex: index,
    reason: "reconnect_timeout",
  });
  rememberExpiredSession(client.playerId, {
    type: "match_expired",
    winner: otherIndex,
    playerIndex: index,
    state,
    reason: "reconnect_timeout",
    replayFrames: match.replayFrames || [],
    players: match.players.map((player) => ({ name: player.name })),
  });
}

async function processHello(client, message, requestId) {
  client.resumeMatch = message.resumeMatch;
  client.token = message.accessToken;
  const auth = await verifySupabaseToken(message.accessToken);
  if (client.ws.readyState !== WebSocket.OPEN) return;
  if (auth.accountId) {
    if (store.user(auth.accountId)?.blocked)
      return send(client, { type: "error", message: "Account suspended." });
    if (
      store.finance.controls().signup &&
      !store.user(auth.accountId) &&
      !store.admin(auth.accountId)
    )
      return send(client, {
        type: "factor",
        stage: "locked",
        message: "Game registration is paused.",
      });
    client.betaCode = message.betaCode;
    client.authID = auth.accountId;
    try {
      const stage = sec.prepare(client, message.accessToken, message.device);
      if (stage || sec.required(client.authID)) {
        client.gate = { auth, until: Date.now() + 300000 };
        return send(
          client,
          stage ? { type: "factor", stage } : await sec.setup(client),
        );
      }
    } catch (e) {
      return send(client, {
        type: "factor",
        stage: "locked",
        message: e.message,
      });
    }
  }
  welcome(client, auth);
}
function welcome(client, auth) {
  if (auth.accountId && !store.user(auth.accountId)) {
    try {
      store.beta.admit(auth.accountId, client.betaCode);
    } catch (e) {
      client.admission = true;
      return send(client, { type: "admission", message: e.message });
    }
  }
  client.accountId = auth.accountId;
  client.playerId = auth.accountId || randomUUID();
  if (auth.accountId) {
    const u = store.register(
      auth.accountId,
      "Player-" + auth.accountId.slice(0, 6),
    );
    sec.register(client);
    client.name = u.name;
    if (u.blocked) {
      send(client, { type: "error", message: "Account suspended." });
      client.ws.close(4001, "Account suspended");
      return;
    }
    const ids = client.network?.ids;
    if (ids && !ids.has(auth.accountId)) {
      ids.add(auth.accountId);
      if (ids.size === 3)
        flag(client, "Multiple accounts on one network", [...ids].join(" · "));
    }
    for (const other of clients)
      if (
        other !== client &&
        other.accountId === auth.accountId &&
        !other.match
      ) {
        removeFromQueue(other);
        other.ws.close(4001, "Another session");
      }
  }
  client.ready = true;
  if (client.accountId) store.beta.active(client);
  client.loginAt = Date.now();
  if (client.accountId) {
    let expiry = Date.now() + 3600000;
    try {
      const exp = JSON.parse(
        Buffer.from((client.token || "").split(".")[1], "base64url"),
      ).exp;
      if (Number.isFinite(exp)) expiry = Math.min(expiry, exp * 1000);
    } catch {}
    delete client.token;
    const expiryTimer = setTimeout(
      () => client.ws.close(4003, "Refresh session"),
      Math.max(0, expiry - Date.now()),
    );
    client.ws.once("close", () => clearTimeout(expiryTimer));
  }
  send(client, {
    type: "welcome",
    availability: store.beta.availability(),
    registrationPaused: !!store.finance.controls().signup,
    authenticated: !!auth.accountId,
    online: clients.size,
  });
  if (
    auth.accountId &&
    (resumeDisconnectedPlayer(client) || resumeActivePlayer(client))
  )
    return;
  const expired = expiredSessions.get(client.playerId);
  if (
    expired &&
    (!expired.ref || expired.ref === client.resumeMatch) &&
    expired.expiresAt > Date.now()
  ) {
    clearTimeout(expired.timer);
    expiredSessions.delete(client.playerId);
    send(client, {
      type: expired.type,
      ref: expired.ref,
      cancelled: expired.cancelled,
      summary: expired.summary,
      xp: expired.xp,
      winner: expired.winner,
      playerIndex: expired.playerIndex,
      state: expired.state,
      reason: expired.reason,
      players: expired.players,
      replayFrames: expired.replayFrames || [],
    });
  } else if (client.resumeMatch) send(client, { type: "resume_unavailable" });
}

async function lookupEmail(id) {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return null;
  const headers = { apikey: key };
  if (!key.startsWith("sb_secret_")) headers.authorization = "Bearer " + key;
  try {
    const response = await fetch(
      SUPABASE_URL + "/auth/v1/admin/users/" + encodeURIComponent(id),
      { headers, signal: AbortSignal.timeout(5000), redirect: "error" },
    );
    if (!response.ok) return null;
    const record = await response.json();
    return record.id === id && typeof record.email === "string"
      ? record.email
      : null;
  } catch {
    return null;
  }
}
async function handleMessage(client, payload) {
  let message;
  try {
    message = JSON.parse(payload.toString());
  } catch {
    send(client, { type: "error", message: "Invalid message format." });
    return;
  }
  if (!message || typeof message.type !== "string") return;
  if (message.type === "inviteCheck" && client.ready) {
    const now = Date.now();
    const ok = !(client.inviteAfter > now) && live.validate(message.code);
    client.inviteAfter = now + 750;
    return send(client, { type: "inviteChecked", ok });
  }
  if (message.type === "diagnostic" && client.ready) {
    if (
      ["script", "resource", "offline", "socket", "result", "render"].includes(
        message.kind,
      ) &&
      !(client.logAfter > Date.now())
    ) {
      client.logAfter = Date.now() + 2000;
      live.diagnostic(message.kind, client);
    }
    return;
  }
  if (message.type === "factor" && client.gate) {
    try {
      store.check(
        Date.now() < client.gate.until,
        "Reload to restart verification.",
      );
      const codes = sec.validate(client, message.code, true);
      const { auth } = client.gate;
      client.gate = null;
      welcome(client, auth);
      send(client, { type: "verified", codes });
    } catch (e) {
      send(client, { type: "error", message: e.message });
    }
    return;
  }
  if (
    message.type !== "hello" &&
    (!client.ready || client.ws.readyState !== WebSocket.OPEN)
  )
    return;
  if (
    ["player", "block", "resolve", "configure", "respond", "live"].includes(
      message.type,
    ) &&
    (!store.admin(client.accountId) || store.user(client.accountId)?.blocked)
  ) {
    flag(client, "Denied administrator action", message.type);
    return send(client, {
      type: "error",
      message: "Administrator access required.",
    });
  }
  if (
    ![
      "club",
      "rematch",
      "live",
      "configure",
      "respond",
      "hello",
      "solo",
      "join_queue",
      "reply",
      "cancel_queue",
      "turn",
      "leave_match",
      "ping",
      "finance",
      "data",
      "profile",
      "support",
      "player",
      "replay",
      "resolve",
      "block",
    ].includes(message.type)
  ) {
    flag(client, "Unsupported action", message.type);
    return send(client, { type: "error", message: "Unsupported action." });
  }
  if (
    message.type === "turn" &&
    !["up", "down", "left", "right"].includes(message.direction)
  )
    return flag(client, "Invalid direction", client.match?.id);
  if (message.type === "ping") {
    // Use native pong frames to measure latency.
    return;
  }
  if (client.match && message.type === "cancel_queue") return;
  if (
    client.accountId &&
    [
      "club",
      "rematch",
      "block",
      "configure",
      "resolve",
      "respond",
      "live",
      "finance",
      "support",
      "profile",
      "join_queue",
      "data",
      "player",
      "replay",
      "solo",
    ].includes(message.type)
  ) {
    const now = Date.now(),
      key = client.accountId;
    const events = (activity.get(key) || []).filter((x) => now - x.at < 10000);
    const limit = {
      club: 20,
      rematch: 6,
      block: 6,
      configure: 4,
      resolve: 10,
      respond: 8,
      live: 16,
      finance: 16,
      support: 2,
      profile: 5,
      join_queue: 10,
      solo: 10,
      player: 20,
      replay: 8,
      data: 25,
    }[message.type];
    if (events.filter((x) => x.type === message.type).length >= limit) {
      flag(client, "Request limit reached", message.type);
      return send(client, {
        type: "error",
        message: "Please wait a few seconds before trying again.",
      });
    }
    events.push({ type: message.type, at: now });
    activity.set(key, events);
  }

  if (message.type === "hello") {
    if (client.identityReady) return;
    client.identityReady = processHello(client, message);
    await client.identityReady;
    return;
  }
  if (!client.ready || client.ws.readyState !== WebSocket.OPEN) return;
  if (["solo", "join_queue"].includes(message.type)) {
    if (
      store.finance.access(client.country).mode === "Restricted" ||
      (client.accountId &&
        store.finance.access(store.finance.kyc(client.accountId).country)
          .mode === "Restricted")
    )
      return send(client, {
        type: "error",
        message: "Games are restricted in this region.",
      });
    if (
      stopped(
        message.bot ? "Practice" : message.mode,
        message.type === "join_queue" && message.timed === true,
      )
    )
      return send(client, {
        type: "error",
        message: stopped(
          message.bot ? "Practice" : message.mode,
          message.type === "join_queue" && message.timed === true,
        ),
      });
    if (store.settings().maintenance)
      return send(client, {
        type: "error",
        message: "Maintenance in progress. New games are paused.",
      });
    cancelRematch(client.rematch);
  }
  if (message.type === "solo" && !client.match && !waiting.includes(client)) {
    if (client.accountId && store.user(client.accountId).blocked)
      return send(client, { type: "error", message: "Account suspended." });
    if (["Easy", "Normal", "Hard", "Expert"].includes(message.bot)) {
      client.mode = "Practice · " + message.bot;
      client.room = "";
      const bot = {
        bot: message.bot,
        connected: true,
        name: "Bot · " + message.bot,
        ws: { readyState: WebSocket.OPEN, send() {} },
        country: client.country,
      };
      if (stopped(client.mode))
        return send(client, { type: "error", message: stopped(client.mode) });
      createMatch(client, bot);
      return;
    }
    if (!["Easy", "Normal", "Hard"].includes(message.mode)) return;
    client.mode = message.mode;
    createMatch(client);
    return;
  }
  if (!client.match && message.type !== "cancel_queue") {
    try {
      store.check(
        client.accountId && !store.user(client.accountId).blocked,
        "Sign in with an active verified account.",
      );
      if (message.type === "rematch") rematch(client, message);
      else if (message.type === "join_queue") queue.join(client, message);
      else if (message.type === "reply") queue.reply(client, message);
      else if (!waiting.includes(client)) {
        if (
          message.type === "turn" ||
          message.type === "leave_match" ||
          message.type === "ping"
        )
          return;

        if (message.type === "finance") {
          const id = client.accountId;
          if (message.op === "beta") {
            const out = store.beta.handle(client, message);
            if (out.section === "Matchmaking Analytics") {
              out.report.unshift({
                waitingNow: waiting.filter((p) => !p.room).length,
              });
            }
            if (out.section === "Business Dashboard") {
              out.report.unshift({
                onlinePlayers: clients.size,
                sessionTrafficMiB: (
                  [...clients].reduce((sum, p) => sum + (p.bytesSent || 0), 0) /
                  1048576
                ).toFixed(2),
              });
            }
            if (out.changed) {
              queue.clear();
              for (const p of clients)
                if (p.ready)
                  send(p, {
                    type: "availability",
                    availability: store.beta.availability(),
                  });
            }
            return send(client, { type: "beta", ...out });
          }
          if (message.op === "emergency") {
            store.check(
              store.admin(id) &&
                typeof message.notice === "string" &&
                message.notice.length <= 160,
            );
            sec.validate(client, message.code);
            const controls = {
              ...store.finance.controls(),
              notice: message.notice.trim(),
            };
            for (const k of [
              "deposit",
              "withdraw",
              "paid",
              "signup",
              "free",
              "all",
            ])
              controls[k] = message[k] === true;
            store.beta.setControls(controls);
            store.finance.audit(
              id,
              "Emergency controls",
              JSON.stringify(controls),
            );
            queue.clear();
            for (const r of rematches.values()) cancelRematch(r);
            for (const p of clients)
              if (p.ready && !p.match)
                send(p, {
                  type: "notice",
                  availability: store.beta.availability(),
                  text: controls.notice || "Service availability updated.",
                });
            return send(client, store.action(id, { type: "data" }));
          }
          if (
            ["policy", "region", "correct"].includes(message.op) ||
            (message.op === "move" &&
              (["Refunded", "Rejected"].includes(message.state) ||
                (message.state === "Completed" &&
                  store.finance.get(
                    message.target || id,
                    "order:" + message.ref,
                  )?.kind === "Withdraw")))
          ) {
            store.check(store.admin(id));
            sec.validate(client, message.code);
          }
          if (message.op === "pulse") {
            store.check(store.admin(id));
            return send(client, {
              type: "pulse",
              metrics: metrics(),
              receipts: store.finance.recent(),
            });
          }
          if (message.op === "food") {
            store.check(store.admin(id) && typeof message.ref === "string");
            return send(client, {
              type: "foodAudit",
              rows: store.finance.get("!", "food:" + message.ref, []),
            });
          }
          if (message.op === "backup") {
            store.check(store.admin(id));
            sec.validate(client, message.code);
            let body;
            try {
              const bytes = store.snapshot(message.phrase);
              const count = require("./backup").restore(
                bytes,
                message.phrase,
                ":memory:",
              );
              body = bytes.toString("base64");
              store.finance.put("!", "backupState", {
                at: Date.now(),
                count,
                ok: true,
              });
            } catch (e) {
              store.finance.put("!", "backupState", {
                at: Date.now(),
                ok: false,
              });
              store.finance.audit(
                id,
                "Risk · backup failed",
                "Check password and storage",
              );
              throw e;
            }
            store.finance.audit(id, "Encrypted export", "Simulation");
            return send(client, { type: "backup", body });
          }
          if (message.op === "replace" || message.op === "codes") {
            store.check(sec.summary(id).enrolled);
            if (message.op === "codes")
              return send(client, {
                type: "verified",
                codes: sec.regenerate(client, message.code),
              });
            sec.validate(client, message.code, true);
            return send(client, await sec.setup(client, true));
          }
          if (message.op === "setup")
            return send(client, await sec.setup(client));
          if (message.op === "enroll") {
            store.check(!sec.summary(id).enrolled || client.replacing);
            const codes = sec.validate(
              client,
              message.code,
              false,
              !!client.replacing,
            );
            sec.register(client);
            send(client, { type: "verified", codes });
          } else if (message.op === "revoke") {
            sec.revoke(id, message.sid);
            for (const p of clients)
              if (p.accountId === id && (!message.sid || p.sid === message.sid))
                p.ws.close(4001, "Session revoked");
          } else if (message.op === "step") {
            store.check(sec.summary(id).enrolled);
            sec.validate(client, message.code);
            store.club.notify(
              id,
              "Account change requested. If unexpected, review your sessions.",
            );
            store.finance.audit(id, "Account change requested", client.country);
            return send(client, { type: "stepped" });
          } else {
            store.finance.operate(client, message);
            if (["policy", "region", "review"].includes(message.op))
              queue.clear();
            const other = online(message.target);
            if (other && other !== client && available(other))
              send(other, store.action(other.accountId, { type: "data" }));
          }
          send(client, store.action(id, { type: "data" }));
          send(client, { type: "notice", text: "Simulation updated." });
          return;
        }
        if (message.type === "club") return community(client, message);
        if (message.type === "live") {
          const selected = matches.get(message.ref);
          return send(client, {
            type: "live",
            online: clients.size,
            queued: waiting.length,
            rows: [...matches.values()].map((x) => ({
              ref: x.id,
              mode: x.timed ? "Cash Sprint · " + x.mode : x.mode,
              names: x.players.map((p) => p.name),
              scores: x.scores,
              paused: x.paused,
              phase: x.phase,
            })),
            ref: message.ref,
            state: selected ? publicState(selected) : null,
          });
        }
        if (message.type === "player") {
          const detail = store.playerDetails(client.accountId, message);
          if (message.includeEmail === true)
            store.log(client.accountId, "Viewed player details", message.id);
          if (message.includeEmail === true)
            detail.email = await lookupEmail(detail.player.id);
          if (!store.user(client.accountId)?.blocked) send(client, detail);
          return;
        }
        if (["configure", "block"].includes(message.type)) {
          store.check(store.admin(client.accountId));
          sec.validate(client, message.code);
        }
        const result = store.action(client.accountId, message);
        if (["respond", "resolve"].includes(message.type)) {
          const t = result.admin.tickets.find(
            (x) => x.ticket === message.ticket,
          );
          if (t && t.id !== client.accountId) refresh(online(t.id));
        }
        if (message.type === "configure") {
          queue.clear();
          const availability = store.beta.availability();
          for (const p of clients)
            if (p.ready) send(p, { type: "availability", availability });
          for (const r of rematches.values()) cancelRematch(r);
        }
        if (message.type === "block" && store.user(message.id)?.blocked)
          for (const p of waiting.slice())
            if (p.accountId === message.id) {
              removeFromQueue(p);
              send(p, { type: "error", message: "Account suspended." });
            }

        if (result.profile) client.name = result.profile.name;
        send(client, result);
      }
    } catch (e) {
      if (
        message.type === "finance" &&
        message.op === "move" &&
        !(client.errorAfter > Date.now())
      ) {
        client.errorAfter = Date.now() + 5000;
        live.diagnostic("payment", client);
      }
      if (e.code === "ERR_SQLITE_ERROR") live.diagnostic("storage", client);
      send(client, { type: "error", message: e.message });
    }
  } else if (message.type === "cancel_queue") {
    removeFromQueue(client);
    send(client, { type: "queue_cancelled" });
  } else if (message.type === "turn") {
    if (!Object.hasOwn(DIRECTIONS, message.direction)) return;
    const next = DIRECTIONS[message.direction];
    const snake = client.match?.snakes[client.playerIndex];
    if (
      !next ||
      !snake ||
      client.match.finished ||
      client.match.paused ||
      !client.match.startedAt
    )
      return;
    if (snake.turnLocked) {
      if ((client.excessTurns = (client.excessTurns || 0) + 1) === 60)
        flag(client, "Excess direction commands", client.match.id);
      return;
    }
    if (next.x === snake.nextDirection.x && next.y === snake.nextDirection.y)
      return;
    if (
      next.x === -snake.nextDirection.x &&
      next.y === -snake.nextDirection.y
    ) {
      const now = Date.now();
      if (!client.reverseWindow || now - client.reverseWindow.at > 10000)
        client.reverseWindow = { at: now, n: 0 };
      if (++client.reverseWindow.n === 20)
        flag(client, "Repeated reverse inputs", client.match.id);
      return;
    }
    const now = Date.now(),
      turns = (client.turns ??= []);
    turns.push(now);
    if (turns.length > 24) turns.shift();
    if (turns.length === 24) {
      const gap = (now - turns[0]) / 23;
      if (turns.slice(1).every((t, i) => Math.abs(t - turns[i] - gap) < 3))
        flag(client, "Uniform turn timing", client.match.id);
    }
    snake.nextDirection = next;
    snake.turnLocked = true;
  } else if (message.type === "leave_match") {
    removeFromQueue(client);
    leaveMatch(client);
  }
}

wss.on("connection", (ws, request) => {
  const client = {
    ws,
    playerId: null,
    name: "Guest",
    accountId: null,
    country: request.region || "ZZ",
    agent: String(request.headers["user-agent"] || "Unknown").slice(0, 140),
    network: request.network,
    authStatus: "guest",
    identityReady: null,
    identityRequestId: 0,
    queued: false,
    match: null,
    playerIndex: null,
    lastSeen: Date.now(),
    connected: true,
  };
  clients.add(client);
  client.pingAt = Date.now();
  client.challenge = randomUUID();
  ws.ping(client.challenge);
  const helloTimer = setTimeout(() => {
    if (!client.ready && !client.gate && !client.admission)
      ws.close(1008, "Handshake timeout");
    else if (client.gate || client.admission)
      setTimeout(() => {
        if (!client.ready) ws.close(1008);
      }, 300000).unref();
  }, 15000);
  ws.once("close", () => clearTimeout(helloTimer));
  ws.on("pong", (payload) => {
    client.lastSeen = Date.now();
    const match = client.match,
      r = match?.review;
    if (r && payload.toString() === r.key) {
      r.seen.add(client);
      if (!match.paused && match.players.every((p) => r.seen.has(p)))
        finishMatch(match, r.winner, { checked: true });
      return;
    }
    if (!client.challenge || payload.toString() !== client.challenge) return;
    client.challenge = null;
    recordPing(client);
  });
  let count = 0,
    last = Date.now();
  ws.on("message", (payload) => {
    client.lastSeen = Date.now();
    if (Date.now() - last > 1000) {
      last = Date.now();
      count = 0;
    }
    if (++count > 40) {
      flag(client, "Message flood");
      return ws.close(1008);
    }
    handleMessage(client, payload).catch((error) => {
      if (!(client.errorAfter > Date.now())) {
        client.errorAfter = Date.now() + 5000;
        live.diagnostic("request", client);
      }
      errors++;
      console.warn("Message handling failed:", error.message);
      send(client, {
        type: "error",
        message: "Could not process that request.",
      });
    });
  });
  ws.on("error", (error) => {
    if (client.ready) live.diagnostic("socket", client);
    console.warn("WebSocket error:", error.message);
  });
  ws.on("close", () => {
    if (client.accountId && client.loginAt && !shuttingDown)
      store.beta.closeSession(client.loginAt);
    cancelRematch(client.rematch);
    removeFromQueue(client);
    if (!shuttingDown) pauseMatchForDisconnect(client);
    clients.delete(client);
  });
});

let shuttingDown = false;
function recordPing(c) {
  const ms = Date.now() - c.pingAt;
  c.jitter = Math.abs(ms - (c.rtt ?? ms));
  live.sample(c, ms);
  c.rtt = ms;
  c.measuredAt = Date.now();
  if (ms > 250 || c.jitter > 150) c.unstableUntil = Date.now() + 2500;
}
if (
  process.send &&
  process.env.LOAD_TEST === "yes" &&
  process.env.SNAKE_LOCAL === "1" &&
  process.env.DB_PATH === ":memory:"
)
  setInterval(() => process.send(metrics()), 250).unref();
const heartbeat = setInterval(() => {
  const availability = store.beta.availability();
  const registrationPaused = !!store.finance.controls().signup;
  const sprintQueues = Object.fromEntries(
    ["USD", "EUR", "GBP"].map((c) => [
      c,
      waiting.filter((p) => p.timed && p.mode === c).length,
    ]),
  );
  const queues = Object.fromEntries(
    ["Free", "USD", "EUR", "GBP"].map((k) => [
      k,
      waiting.filter(
        (p) => (p.timed ? "Sprint " + p.mode : p.mode) === k && !p.room,
      ).length,
    ]),
  );
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (Date.now() - client.lastSeen >= 10000) {
      client.ws.terminate();
      continue;
    }
    if (client.ready && client.accountId) {
      const r = store.finance.limits(client.accountId).reminder;
      if (
        r &&
        Date.now() - (client.lastReminder || client.loginAt) >= r * 60000
      ) {
        client.lastReminder = Date.now();
        send(client, {
          type: "notice",
          text:
            "Time check · " +
            Math.floor((Date.now() - client.loginAt) / 60000) +
            " minutes online. Consider taking a break.",
        });
      }
    }
    if (client.challenge) recordPing(client);
    client.pingAt = Date.now();
    client.challenge = randomUUID();
    client.ws.ping(client.challenge);
    send(client, {
      type: "online",
      availability,
      online: clients.size,
      registrationPaused,
      queues,
      sprintQueues,
      waitEstimate:
        client.ticket && !client.room && waiting.includes(client)
          ? queue.estimate(client.timed ? "Sprint " + client.mode : client.mode)
          : null,
      ping: client.rtt,
      jitter: client.jitter,
    });
  }
}, CLIENT_HEARTBEAT_MS);

store
  .initialize(SUPABASE_URL)
  .then(async () => {
    reconcile();
    if (
      ((store.cloud && process.env.ADMIN_ID) ||
        (!store.cloud &&
          process.env.LIVE_FIXTURE === "1" &&
          process.env.DB_PATH === ":memory:")) &&
      integrity === "balanced" &&
      !live.current()
    ) {
      const phrase = require("node:crypto").randomBytes(32).toString("hex");
      require("./backup").restore(store.snapshot(phrase), phrase, ":memory:");
      live.prepare();
      await store.pending();
    }
    require("./vault").schedule(store);
    startupUnchanged = store.unchangedSinceLoad();
    setInterval(reconcile, 60000).unref();
  })
  .then(() =>
    server.listen(PORT, process.env.SNAKE_LOCAL ? "127.0.0.1" : "0.0.0.0", () =>
      console.log(
        process.env.SNAKE_LOCAL
          ? `Open http://127.0.0.1:${PORT}/ to play Snake Duel`
          : `Snake Duel match server listening on ${PORT}`,
      ),
    ),
  )
  .catch((error) => {
    console.error(error.message);
    process.exit(1);
  });

function shutdown() {
  shuttingDown = true;
  clearInterval(heartbeat);
  for (const match of matches.values()) {
    clearTimeout(match.review?.timer);
    clearTimeout(match.tickTimer);
    stopCountdown(match);
    clearMatchReconnects(match);
  }
  for (const expired of expiredSessions.values()) clearTimeout(expired.timer);
  expiredSessions.clear();
  wss.clients.forEach((client) => client.close(1001, "Server restarting"));
  server.close(async () => {
    await store.pending();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
