"use strict";
const $ = (s) => document.querySelector(s),
  panel = $("#panel"),
  dialog = $("dialog"),
  canvas = $("canvas"),
  ctx = canvas.getContext("2d");
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const btn = (a, t, c = "") =>
    `<button data-a="${a}" class="${c}">${t}</button>`,
  primary = (a, t) => btn(a, t, "lime primary"),
  money = (n) => (n / 100).toFixed(2);
let ws,
  ready = false,
  account = false,
  data = null,
  busy = "",
  mode = "",
  seat = 0,
  timer,
  toast,
  offer,
  token = "",
  room = "",
  incoming = new URLSearchParams(location.search).get("invite") || "",
  sound = localStorage.sound !== "off",
  audio;
const callbackError =
  new URLSearchParams(location.hash.slice(1)).get("error_code") ||
  new URLSearchParams(location.search).get("error_code");
const auth = window.supabase?.createClient(
  window.SNAKE_DUEL_SUPABASE_URL,
  window.SNAKE_DUEL_SUPABASE_PUBLISHABLE_KEY,
).auth;
function notify(t) {
  const el = $("#notice");
  (dialog.open ? dialog : document.body).append(el);
  el.textContent = t;
  el.hidden = false;
  clearTimeout(toast);
  toast = setTimeout(() => (el.hidden = true), 3600);
}
function modal(title, html) {
  $("article").innerHTML = "<h2>" + title + "</h2>" + html;
  if (!dialog.open && !history.state?.duel)
    history.pushState({ duel: true }, "", location.href);
  dialog.showModal();
}
function send(type, params = {}) {
  if (!ready) return notify("Waiting for the server. Please try again.");
  ws.send(JSON.stringify({ type, ...params }));
}
let frameId, previous;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
function paint(state, animate = false) {
  cancelAnimationFrame(frameId);
  const from = previous;
  previous = state;
  if (
    !animate ||
    !from ||
    reduced.matches ||
    from.snakes.length !== state.snakes.length
  )
    return draw(state);
  const start = performance.now();
  function frame(now) {
    const t = Math.min(1, Math.max(0, (now - start) / 65));
    const snakes = state.snakes.map((snake, i) => ({
      ...snake,
      body: snake.body.map((point, j) => {
        const old = from.snakes[i].body[j] || point;
        if (Math.abs(old.x - point.x) + Math.abs(old.y - point.y) > 1)
          return point;
        return {
          x: old.x + (point.x - old.x) * t,
          y: old.y + (point.y - old.y) * t,
        };
      }),
    }));
    draw({ ...state, snakes, lift: Math.sin((t * Math.PI) / 2) });
    if (t < 1) frameId = requestAnimationFrame(frame);
  }
  frameId = requestAnimationFrame(frame);
}
function draw(state, ctx = canvas.getContext("2d")) {
  ctx.drawImage(arenaLayer(state), 0, 0);
  function tile(x, y, color, pad = 2, r = 7) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x * 30 + pad, y * 30 + pad, 30 - pad * 2, 30 - pad * 2, r);
    ctx.fill();
  }
  const order = state.snakes
    .map((_, i) => i)
    .sort(
      (a, b) => Number(!!state.snakes[a].jump) - Number(!!state.snakes[b].jump),
    );
  order.forEach((i) => {
    const { body: points, direction: d, jump } = state.snakes[i];
    const lift = jump ? (reduced.matches ? 1 : (state.lift ?? 1)) : 0;
    const body = lift
      ? points.map((p, j) =>
          j < 3 ? { x: p.x, y: p.y - lift * (3 - j) * 0.22 } : p,
        )
      : points;
    if (lift) {
      ctx.save();
      ctx.fillStyle = "#020810b0";
      ctx.beginPath();
      ctx.ellipse(
        points[0].x * 30 + 15,
        points[0].y * 30 + 20,
        18,
        9,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.restore();
    }
    const color = i ? "#ff465f" : "#249aff";
    ctx.save();
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    body.forEach(({ x, y }, j) =>
      ctx[
        j && Math.abs(x - body[j - 1].x) < 3 && Math.abs(y - body[j - 1].y) < 3
          ? "lineTo"
          : "moveTo"
      ](x * 30 + 15, y * 30 + 15),
    );
    ctx.lineWidth = 24;
    ctx.strokeStyle = i ? "#9b214a" : "#164bb8";
    ctx.stroke();
    ctx.lineWidth = 18;
    ctx.strokeStyle = color;
    ctx.stroke();
    body.forEach(({ x, y }, j) => {
      if (!j) return;
      ctx.fillStyle = i ? "#ff98aa" : "#86e2ff";
      ctx.beginPath();
      ctx.arc(x * 30 + 14, y * 30 + 12, 4 * (1 - j / body.length) + 1, 0, 7);
      ctx.fill();
    });
    pattern(ctx, body, state.skins?.[i], i);
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    if (lift) tile(body[0].x, body[0].y, "white", -4 * lift, 14);
    tile(body[0].x, body[0].y, color, -2 * lift, 11);
    ctx.restore();
    const { x, y } = body[0];
    ctx.save();
    ctx.translate(x * 30 + 15, y * 30 + 15);
    ctx.rotate(Math.atan2(d.y, d.x));
    arcadeArt.face(ctx, state.skins?.[i], i);
    ctx.restore();
  });
  if (state.food) arcadeArt.fruit(ctx, state);
}
function showArena(event) {
  const modeButton = event.target.closest("button.mode");
  if (
    !busy &&
    modeButton &&
    !dialog.open &&
    previous?.arena !== modeButton.dataset.a
  )
    preview(modeButton.dataset.a);
}
panel.addEventListener("pointerover", showArena);
panel.addEventListener("focusin", showArena);
function preview(arena = "solo") {
  $(".scores b").textContent = "VS";
  $(".scores b").classList.remove("sprintTime");
  const body = (points) => {
    const out = [];
    let [x, y] = points[0];
    for (const [a, b] of points) {
      while (a !== x || b !== y) {
        out.push({ x, y });
        x += Math.sign(a - x);
        y += Math.sign(b - y);
      }
    }
    out.push({ x, y });
    return out;
  };
  paint({
    arena,
    snakes: [
      {
        body: body([
          [10, 12],
          [5, 12],
          [5, 6],
          [13, 6],
          [13, 3],
        ]),
        direction: { x: 1, y: 0 },
      },
      {
        body: body([
          [14, 12],
          [19, 12],
          [19, 18],
          [11, 18],
          [11, 21],
        ]),
        direction: { x: -1, y: 0 },
      },
    ],
    food: { x: 12, y: 12 },
  });
  $("#blue").textContent = "● Blue player";
  $("#red").textContent = "Red player ●";
}
function overlay(text = "") {
  $("#overlay").hidden = !text;
  $("#overlay").textContent = text;
}
function privatePrompt(code, guest) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(code))
    return notify("Invalid invitation.");
  modal(
    "Private Duel",
    "<p>No entry fee · No XP or ranking changes</p>" +
      (guest
        ? "<p>Join your friend's private game?</p>"
        : '<label>Share this link<input readonly id="link" value="' +
          esc(location.origin + "/?invite=" + code) +
          '"></label>' +
          btn("copy", "Copy link")) +
      primary(
        "privateStart:" + code,
        guest ? "Join private duel" : "Start waiting",
      ) +
      btn("close", "Cancel"),
  );
}
function home() {
  if (document.body.classList.contains("focusBoard")) endFocus();
  arcadeFX.clear();
  room = "";
  clearInterval(timer);
  busy = "";
  document.body.classList.remove("playing");
  $("#pad").hidden = true;
  overlay();
  preview();
  const choice = (a, c, icon, t, p) =>
    btn(
      a,
      `<b style="--c:${c}">${icon}</b><span>${t}<em>${p}</em></span>›`,
      "mode",
    );
  panel.innerHTML = `<small>01 / PLAY</small><h1>Choose your mode</h1><p>Eat the fruit. Grow your snake. Stay alive.</p>
${choice("solo", "#bbfc56", "⚡", "Single Player", "Practice at your own speed")}
${choice("free", "#62b5ff", "⚔", "Free Duel", "Play online and earn points")}
${choice("cash", "#ffc867", "◎", "Cash Duel", "Test credits only · No real money")}
${choice("timed", "#56e1cd", "◷", "Cash Sprint", "3 minutes · Most fruit wins · Test credits")}
${choice("practice", "#bbfc56", "◇", "Practice vs Bot", "Four levels · No stakes or XP")}
${btn("invite", "＋ Invite a friend", "primary")}`;
  paintModes();
}
const back = btn("home", "Back");
function solo() {
  panel.innerHTML = `<small>SOLO / PRACTICE</small><h2>Single Player</h2><div class="card">${account ? "Your score and game history will be saved to your account." : "Guest scores and history are not saved. Sign up or sign in before playing to keep them.<br>" + btn("account", "Sign in or register")}</div><label>Difficulty<select id="difficulty"><option>Easy</option><option selected>Normal</option><option>Hard</option></select></label>${primary("play", "Start game") + back}`;
}
const currency =
  '<label>Currency<select id="currency"><option>USD</option><option>EUR</option><option>GBP</option></select></label>';
const amount =
  '<label>Amount<input type="number" id="amount" min=".01" step=".01" value="6"></label>';
const balance = () =>
  ["USD", "EUR", "GBP"]
    .map(
      (c) =>
        c +
        " " +
        money(data?.balances.find((x) => x.currency === c)?.total || 0),
    )
    .join(" · ");
const warning = (fee = data?.settings?.fee ?? 6) =>
  `A win pays both entries minus ${fee}% (rounded to cents). The site keeps both entries on a draw. If both players disconnect or the server interrupts play, both entries are returned in full with no fee.`;
const clockText = (s) =>
  [Math.floor(s / 60), s % 60].map((x) => String(x).padStart(2, "0")).join(":");
const latency = (n) =>
  n == null
    ? "Measuring…"
    : n < 0
      ? "Offline"
      : n + " ms · " + (n < 100 ? "Good" : n < 200 ? "Fair" : "Slow");
function gameReport(m) {
  const s = m.state,
    d = m.summary || {},
    cup = d.cup,
    players = d.players || [],
    other = players[1 - seat];
  const order = s.snakes.length === 1 ? [0] : [seat, 1 - seat];
  const pair = (label, fn) =>
    '<div class="comparison"><span>' +
    label +
    "</span>" +
    order
      .map((i) => '<strong class="side' + i + '">' + fn(i) + "</strong>")
      .join("") +
    "</div>";
  let html =
    '<div class="matchReport">' +
    pair("Player", (i) =>
      esc(
        (players[i]?.icon || "") +
          " " +
          (i === seat
            ? "You" + (players[i]?.name ? " · " + players[i].name : "")
            : players[i]?.name || "Rival"),
      ),
    ) +
    pair("Skin", (i) => esc(s.skins?.[i] || "Classic")) +
    pair(
      "Fruit",
      (i) =>
        s.scores[i] +
        '<meter min="0" max="' +
        Math.max(1, ...s.scores) +
        '" value="' +
        s.scores[i] +
        '"></meter>',
    ) +
    pair("Length", (i) => s.snakes[i].body.length) +
    pair("Final speed", (i) =>
      Number.isFinite(s.speedMultipliers?.[i])
        ? s.speedMultipliers[i].toFixed(2) + "x"
        : "—",
    );
  if (s.timed)
    html +=
      "<p>Overtime · " +
      (s.overtime ? clockText(Math.max(0, s.elapsedSeconds - 180)) : "None") +
      "</p>";
  if (
    !d.personal &&
    !account &&
    (s.snakes.length === 1 || s.currency?.startsWith("Practice")) &&
    !m.cancelled
  ) {
    try {
      const key = "localBest:" + s.currency,
        prior = Number(localStorage.getItem(key) || 0);
      d.personal = {
        record: s.scores[0] > prior,
        best: Math.max(prior, s.scores[0]),
      };
      localStorage.setItem(key, String(d.personal.best));
    } catch {}
  }
  if (d.personal)
    html +=
      "<p>" +
      (d.personal.record ? "New personal best" : "Personal best") +
      " · " +
      d.personal.best +
      " fruit</p>";
  if (cup) {
    const up = tier(cup.after) > tier(cup.before);
    html +=
      '<div class="cupChange">' +
      crest(cup.after) +
      "<div><strong>" +
      (up ? "Rank up · " : "") +
      tiers[tier(cup.after)] +
      "</strong><br>" +
      (cup.delta > 0 ? "+" : "") +
      cup.delta +
      " Cups · " +
      cup.after +
      " total</div></div>";
  }
  if (d.completed?.length)
    html +=
      "<p>Completed · " +
      d.completed.map(missionLabel).join(" · ") +
      "</p>" +
      btn("tasks", "Claim rewards");
  if (m.ref) html += "<small>Match ID · " + esc(m.ref) + "</small>";
  html += "</div>";
  if (d.replay && account && m.ref)
    html += btn("replay:" + m.ref, "Watch Replay");
  if (other?.code && account)
    html += btn("report:" + other.code, "Report Player");
  return html;
}
function buzz(pattern) {
  if (
    localStorage.haptic === "on" &&
    navigator.vibrate &&
    document.visibilityState === "visible"
  )
    navigator.vibrate(pattern);
}
function endFocus() {
  document.body.classList.remove("focusBoard");
  if (document.fullscreenElement === document.documentElement)
    document.exitFullscreen().catch(() => {});
}
async function focusBoard() {
  if (document.body.classList.contains("focusBoard")) endFocus();
  else {
    document.body.classList.add("focusBoard");
    if (document.fullscreenEnabled)
      try {
        await document.documentElement.requestFullscreen();
      } catch {}
  }
  if (busy !== "game") endFocus();
  syncFocus();
}
function syncFocus() {
  if ($("#focusBoard"))
    $("#focusBoard").textContent = document.body.classList.contains(
      "focusBoard",
    )
      ? "Exit fullscreen"
      : "Fullscreen";
}
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) document.body.classList.remove("focusBoard");
  syncFocus();
});
function mobileOptions() {
  return (
    '<label>Swipe sensitivity<input id="sensitivity" type="range" min="1" max="30" value="' +
    (Number(localStorage.sensitivity) || 19) +
    '"></label><label>Swipe controls<select id="swipeEnabled"><option value="on">On</option><option value="off">Off</option></select></label><label>Haptic feedback<select id="haptic"><option value="off">Off</option><option value="on">On</option></select></label><p>Vibration depends on your device. Select Swipe only to hide the buttons.</p>' +
    btn("resetMobile", "Reset mobile controls")
  );
}
function bindMobile() {
  for (const key of ["sensitivity", "swipeEnabled", "haptic"]) {
    const input = $("#" + key);
    input.value = localStorage[key] || input.value;
    input.onchange = () => {
      localStorage[key] = input.value;
      if (
        key === "swipeEnabled" &&
        input.value === "off" &&
        $("#hand").value === "swipe"
      )
        localStorage.pad = $("#hand").value = "center";
      if (key === "haptic") buzz(25);
      applyPad();
    };
  }
}
function outcome(m, single) {
  const s = m.state,
    refund = m.cancelled || m.reason === "both_disconnected";
  const reason =
    {
      both_disconnected: "Both players disconnected",
      forfeit: m.winner === seat ? "Opponent forfeited" : "You forfeited",
      opponent_left: "Opponent left",
      reconnect_timeout: "Reconnect time expired",
    }[m.reason] ||
    m.reason ||
    "Game ended";
  let html = `<small>${clockText(s.elapsedSeconds)} · ${s.scores[seat]} fruit</small><h2 id="verdict" role="status" class="${refund || m.reason === "Run ended" ? "neutral" : single ? (m.reason === "Board filled" ? "won" : "lost") : m.winner == null ? "neutral" : m.winner === seat ? "won" : "lost"}">${refund ? (s.amount ? "Match refunded" : "Match cancelled") : single ? (m.reason === "Run ended" ? "Run ended" : m.reason === "Board filled" ? "You won!" : "You lost") : m.winner == null ? "It's a draw" : m.winner === seat ? "You won!" : "You lost"}</h2><small>${single ? "Single Player" : esc(s.currency.startsWith("Practice") ? s.currency : s.timed ? "Cash Sprint" : s.amount ? "Cash Duel" : "Free Duel")} · Game over</small><p>${esc(reason)}</p>`;
  html += gameReport(m);
  if (s.amount) {
    const credit = refund ? s.amount : m.winner === seat ? s.prize : 0;
    const fee = refund
      ? 0
      : m.winner == null
        ? 2 * s.amount
        : 2 * s.amount - s.prize;
    html += `<div class="card"><small>${esc(s.currency)} · TEST CREDITS</small><p>Entry per player · ${money(s.amount)}<br>Total pool · ${money(s.amount * 2)}<br>${refund ? "Refund" : m.winner == null ? "Both entries went to the site." : "Your payout"} ${refund || m.winner != null ? money(credit) : ""}<br>${m.winner == null && !refund ? "Site total" : "Commission"} · ${money(fee)}</p><strong>Net change · ${money(credit - s.amount)}</strong></div>`;
  }
  if (s.amount && m.ref && account)
    html += btn("matchReceipt:" + m.ref, "View Receipt");
  if (m.again)
    html += `<div id="again" data-cost="${s.amount ? " · " + esc(s.currency) + " " + money(s.amount) : ""}" data-ref="${esc(m.ref)}">${primary("again", "Rematch" + (s.amount ? " · " + esc(s.currency) + " " + money(s.amount) : ""))}</div>`;
  return (
    html + (single ? primary("solo", "Play again") : btn("home", "Choose mode"))
  );
}
const sprintRules = (fee = data?.settings?.fee ?? 6) =>
  `Collect the most fruit in 3 minutes. Each fruit speeds up your snake until it reaches top speed. Wrap around edges and jump over snakes automatically. Tied when time runs out? The next fruit that breaks the tie wins. Both entries minus ${fee}% go to the winner. Leaving forfeits your entry. Both offline or a technical interruption? Full refunds.`;
function cash(timed = false) {
  panel.innerHTML =
    "<small>TEST CREDITS ONLY</small><h2>" +
    (timed ? "Cash Sprint" : "Cash Duel") +
    "</h2><p>" +
    balance() +
    "</p><p>Entry " +
    money(data.settings.entry) +
    "–" +
    money(Math.min(data.settings.maximum, data.finance.cap)) +
    " · Ping ≤ 250 ms · " +
    esc(data.finance.kyc.status) +
    "</p>" +
    (data.finance.kyc.status === "Verified"
      ? ""
      : btn("fin:Identity", "Verify test profile")) +
    currency +
    amount +
    '<div class="card">' +
    (timed ? '<div id="sprintRules">' + sprintRules() + "</div>" : warning()) +
    "</div>" +
    '<p id="queueInfo">' +
    esc(queueInfo) +
    "</p>" +
    primary("search", "Find opponent") +
    back;
}
function waiting() {
  clearInterval(timer);
  busy = "queue";
  panel.innerHTML =
    "<small>MATCHMAKING</small><h2>Looking for a rival…</h2><p>" +
    esc(mode) +
    (sprintQueue ? " sprint · " : " duel · ") +
    (room && mode === "Free" ? "Private room" : "Online") +
    "</p>" +
    '<p id="waitTime">Connecting…</p>' +
    btn("cancel", "Cancel search") +
    '<div id="waitPractice"></div>';
  setTimeout(() => {
    if ($("#waitPractice") && busy === "queue")
      $("#waitPractice").innerHTML = btn(
        "practiceWait",
        "Leave queue and practice",
      );
  }, 20000);
  const start = Date.now();
  timer = setInterval(() => {
    if ($("#waitTime"))
      $("#waitTime").textContent =
        clockText(Math.floor((Date.now() - start) / 1000)) + " · " + queueInfo;
  }, 500);
}
let sprintQueue = false;
let queueInfo = "Checking connection";
function showOffer(m) {
  clearInterval(timer);
  offer = m;
  busy = "offer";
  let n = 15;
  panel.innerHTML = `<small>${m.timed ? "CASH SPRINT · " : ""}TEST CREDITS · <span id="seconds">15</span>s</small><h2>Opponent found</h2><p>Requested ${money(m.requested)} · Opponent ${money(m.other)}</p>${m.amount < m.requested ? "<p>Lower entry offered. Keep searching to decline without spending credits.</p>" : ""}<strong>Each pays ${m.currency} ${money(m.amount)}<br>Pool ${money(2 * m.amount)} · Fee ${money(2 * m.amount - m.prize)}<br>Winner receives ${money(m.prize)}<br>Your ping ${m.ping[0]} ms · Rival ${m.ping[1]} ms</strong><div class="card">${m.timed ? sprintRules(m.fee) : warning(m.fee)}</div>${primary("accept", "Accept match") + btn("reject", "Keep searching")}`;
  timer = setInterval(() => {
    if ($("#seconds")) $("#seconds").textContent = Math.max(0, --n);
  }, 1000);
}
function scores(s, animate = false) {
  const time = s.overtime
    ? "Overtime"
    : clockText(s.remaining ?? s.elapsedSeconds ?? 0);
  $(".scores b").textContent = s.timed ? time : "VS";
  $(".scores b").classList.toggle("sprintTime", !!s.timed);
  if ($("#telemetry") && s.ping)
    $("#telemetry").textContent = s.ping
      .map((p, i) => (i ? "Red " : "Blue ") + latency(p))
      .join("  /  ");
  if ($("#clock") && s.ping) $("#clock").textContent = time;
  s.scores.forEach((points, i) => {
    const side = $(i ? "#red" : "#blue");
    const name = (seat === i ? "YOU · " : "") + (i ? "Red" : "Blue");
    const speed = s.speedMultipliers?.[i];
    // Older replays have no recorded speeds.
    if (!Number.isFinite(speed)) {
      side.textContent = name + "  " + points;
      return;
    }
    if (!side.firstElementChild) {
      side.innerHTML =
        '<span class="snakeName"></span><span class="snakeStats"><span></span><span class="snakeSpeed" title="Current speed"></span></span>';
    }
    const stats = side.lastElementChild;
    const value = speed.toFixed(2) + "x";
    if (side.firstElementChild.textContent !== name)
      side.firstElementChild.textContent = name;
    if (stats.firstElementChild.textContent !== String(points))
      stats.firstElementChild.textContent = points;
    if (stats.lastElementChild.textContent !== value) {
      stats.lastElementChild.textContent = value;
      stats.lastElementChild.setAttribute("aria-label", "Speed " + value);
    }
  });
  if (s.scores.length === 1) $("#red").textContent = "Solo";
  if (animate && busy === "game") {
    if (s.scores[seat] > previous?.scores?.[seat]) buzz(12);
    arcadeFX.update(previous, s);
  }
  paint(s, animate);
}
let registrationPaused = false,
  reconnectClock;
let pendingMatch = "";
try {
  pendingMatch = sessionStorage.pendingMatch || "";
} catch {}
function rememberMatch(ref) {
  pendingMatch = ref;
  try {
    sessionStorage.pendingMatch = ref;
  } catch {}
}
function receive(m) {
  if (m.type === "resume_unavailable") rememberMatch("");
  if (
    busy === "result" &&
    [
      "countdown",
      "state",
      "match_start",
      "opponent_disconnected",
      "opponent_reconnected",
    ].includes(m.type)
  )
    return;
  if (betaReceive(m)) return;
  if (m.registrationPaused !== undefined)
    registrationPaused = m.registrationPaused;
  if (finReceive(m)) return;
  if (m.online !== undefined) $("#online").textContent = m.online + " online";
  switch (m.type) {
    case "online":
      queueInfo =
        Object.entries(
          ($("#sprintRules") || (busy === "queue" && sprintQueue)
            ? m.sprintQueues
            : m.queues) || {},
        )
          .map(([c, n]) => c + " " + n)
          .join(" · ") +
        " waiting · " +
        (m.waitEstimate ? "Typical wait ~" + m.waitEstimate + "s · " : "") +
        latency(m.ping) +
        " · Jitter " +
        (m.jitter || 0) +
        " ms";
      if ($("#queueInfo")) $("#queueInfo").textContent = queueInfo;
      if (ready && ws.readyState === WebSocket.OPEN && m.echo)
        send("ping", { echo: m.echo });
      break;
    case "welcome":
      if (
        !localStorage.duelGuide &&
        !incoming &&
        !dialog.open &&
        !m.authenticated &&
        !token &&
        !callbackError
      ) {
        localStorage.duelGuide = "seen";
        guidePage(0);
      }
      if (incoming && !m.authenticated && !dialog.open)
        login("signin", "Sign in to review your private invitation.");
      ready = true;
      account = m.authenticated;
      if (account && lostConnection) {
        liveSignal("offline");
        lostConnection = false;
      }
      if (account) send("data", { compact: true });
      else if (token)
        notify("Email verification or a fresh sign-in is required.");
      break;
    case "live":
      liveView(m);
      break;
    case "player":
      if (
        dialog.open &&
        data?.admin &&
        $("#playerDetails")?.dataset.id === m.player.id
      )
        renderPlayer(m);
      break;
    case "directory":
      directoryResult(m);
      break;
    case "notice":
      arcadeFX.cue(/invit|challenge/i.test(m.text) ? "invite" : "notice");
      notify(m.text);
      break;
    case "clubUpdate":
      if (data) updateClub(m.club);
      break;
    case "data": {
      const prior = data?.club;
      data = { ...m };
      if (m.club) {
        data.club = prior;
        updateClub(m.club);
      }
      if (incoming && !dialog.open && !busy) {
        const code = incoming;
        incoming = "";
        history.replaceState(null, "", location.pathname);
        privatePrompt(code, true);
      }
      if (dialog.open && $("#topic") && !$("#msg").value)
        $("#myTickets").innerHTML = lines(data.inbox, ticketLine);
      if (!m.club)
        $("#account").textContent = m.profile.icon + " " + m.profile.name;
      if (dialog.open && $("#balances")) wallet();
      if (dialog.open && $("#admin") && m.admin?.summary) admin();
      if (dialog.open && $("#ranking")) ranking();
      break;
    }
    case "rematch_status": {
      const el = $("#again");
      if (el?.dataset.ref === m.ref)
        el.innerHTML = m.closed
          ? "Rematch closed"
          : m.accepted
            ? "Waiting for rival… " + btn("cancelAgain", "Cancel")
            : primary("again", "Accept rematch" + (el.dataset.cost || ""));
      break;
    }
    case "queue":
      waiting();
      break;
    case "offer":
      arcadeFX.cue("offer");
      buzz([18, 45, 18]);
      showOffer(m);
      break;
    case "queue_cancelled":
      if (busy !== "result") home();
      break;
    case "match_found":
    case "match_resumed":
      clearInterval(reconnectClock);
      if (m.type === "match_found" && m.players.length === 2 && !m.state.amount)
        buzz([18, 45, 18]);
      lastRef = m.matchId;
      rememberMatch(account ? lastRef : "");
      room = "";
      dialog.close();
      clearInterval(timer);
      busy = "game";
      $("#notice").hidden = true;
      mode = m.mode;
      seat = m.playerIndex;
      arcadeFX.clear();
      if (m.type === "match_found") arcadeFX.cue("offer");
      document.body.classList.add("playing");
      document.body.dataset.seat = seat;
      $("#pad").hidden = false;
      panel.innerHTML = `<small>${m.state.timed ? "Cash Sprint · " : ""}${esc(mode)} / LIVE · <span id="clock">00:00</span></small><div id="telemetry"></div>${m.state.amount ? `<p>Entry · ${money(m.state.amount)} &nbsp; Prize · ${money(m.state.prize)}</p>` : ""}<h2 style="color:${seat ? "#ff667c" : "#59b2ff"}">You are ${seat ? "Red" : "Blue"}</h2><p>${m.players.map((p) => esc(p.name) + (p.cups != null ? " · " + tiers[tier(p.cups)] : "")).join(" vs ")}</p>${btn("leave", m.players.length === 1 ? "End run" : "Forfeit duel")}`;
      panel.insertAdjacentHTML(
        "beforeend",
        '<button id="focusBoard" data-a="focusBoard">Fullscreen</button>',
      );
      overlay(
        m.paused
          ? "Waiting for opponent"
          : m.phase === "playing"
            ? ""
            : "Get ready",
      );
      scores(m.state);
      window.scrollTo(0, 0);
      break;
    case "countdown":
      overlay(m.seconds);
      arcadeFX.cue("countdown");
      if (arcadeFX.enabled())
        $("#overlay").animate(
          [
            { opacity: 0.45, filter: "brightness(2)" },
            { opacity: 1, filter: "brightness(1)" },
          ],
          { duration: 390 },
        );
      break;
    case "match_start":
    case "state":
    case "opponent_reconnected":
      clearInterval(reconnectClock);
      overlay();
      if (m.state) scores(m.state, m.type === "state");
      if (m.type === "match_start") {
        arcadeFX.pop("GO!", 12, 10, "#cdff67", true);
        arcadeFX.cue("go");
      }
      break;
    case "opponent_disconnected":
      clearInterval(reconnectClock);
      const end = Date.now() + 1000 * (m.reconnectInSeconds || 15);
      const tick = () => {
        if (busy !== "game" || Date.now() >= end)
          return clearInterval(reconnectClock);
        overlay(
          "Opponent offline · " +
            Math.ceil((end - Date.now()) / 1000) +
            "s to return",
        );
      };
      tick();
      reconnectClock = setInterval(tick, 250);
      break;
    case "match_over":
    case "opponent_left":
    case "match_expired": {
      seat = m.playerIndex ?? seat;
      clearInterval(reconnectClock);
      clearInterval(timer);
      rememberMatch("");
      if (m.ref) lastRef = m.ref;
      busy = "result";
      if (document.body.classList.contains("focusBoard")) endFocus();
      $("#pad").hidden = true;
      const single = m.state.snakes.length === 1;
      panel.innerHTML =
        (m.xp != null ? '<div class="xpGain">+' + m.xp + " XP</div>" : "") +
        outcome(m, single);
      document.body.classList.remove("playing");
      const verdict = $("#verdict");
      verdict.scrollIntoView({ block: "nearest" });
      overlay(verdict.textContent);
      if (verdict.classList.contains("won")) buzz([30, 60, 30]);
      else if (verdict.classList.contains("lost")) buzz(105);
      if (
        m.summary?.cup &&
        tier(m.summary.cup.after) > tier(m.summary.cup.before) &&
        arcadeFX.enabled()
      )
        $(".cupChange")?.animate(
          [{ transform: "scale(.8)" }, { transform: "scale(1)" }],
          { duration: 500 },
        );
      panel.insertAdjacentHTML("beforeend", betaEnd(m));
      scores(m.state);
      arcadeFX.result(m.state, verdict.className);
      if (!single && m.winner === seat && arcadeFX.enabled())
        panel.animate(
          [
            { transform: "translateY(12px)", opacity: 0.5 },
            { transform: "translateY(0)", opacity: 1 },
          ],
          { duration: 350 },
        );
      if (account) send("data", { compact: true });
      break;
    }
    case "replay":
      replay(m);
      break;
    case "error":
      document
        .querySelectorAll('[data-a="Deposit"],[data-a="Withdraw"]')
        .forEach((b) => (b.disabled = false));
      if (busy === "queue" || busy === "offer") home();
      notify(m.message);
  }
}
window.addEventListener("popstate", () => {
  if (dialog.open) dialog.close();
  else if (!["game", "queue", "offer", "result"].includes(busy)) home();
});
dialog.addEventListener("close", () => {
  if (!dialog.open) {
    if (dialog.contains($("#notice"))) document.body.append($("#notice"));
    $("article").replaceChildren();
    pendingChange = null;
  }
});
function connect() {
  pendingChange = null;
  adminPage = "Dashboard";
  adminQuery = "";
  watching = "";
  if (dialog.open && !$("#login")) dialog.close();
  if (ws) {
    ws.onclose = null;
    ws.close();
  }
  ready = false;
  $("#online").textContent =
    "Connecting… Free server startup may take a moment.";
  ws = new WebSocket(
    (location.protocol === "https:" ? "wss://" : "ws://") +
      location.host +
      "/ws",
  );
  const socket = ws;
  ws.onopen = () =>
    socket.send(
      JSON.stringify({
        type: "hello",
        resumeMatch: token ? pendingMatch : "",
        device: (localStorage.duelDevice ||= crypto.randomUUID()),
        betaCode: sessionStorage.betaCode,
        accessToken: token,
      }),
    );
  ws.onmessage = (e) => {
    if (socket === ws) receive(JSON.parse(e.data));
  };
  ws.onclose = (e) => {
    ready = false;
    data = null;
    account = false;
    $("#account").textContent = "Sign in";
    if (dialog.open && !$("#login")) dialog.close();
    $("#bell").textContent = "🔔";
    $("#online").textContent = "Offline";
    clearInterval(reconnectClock);
    if (["game", "queue", "offer", "replay"].includes(busy)) home();
    if (e.code !== 4001)
      setTimeout(() => {
        if (ws === socket) connect();
      }, 1300);
    else notify("Account opened elsewhere. Reload to reconnect.");
  };
}
function replay(m) {
  dialog.close();
  busy = "replay";
  seat = m.seat;
  let i = 0,
    paused = false;
  panel.innerHTML =
    '<h2>Replay</h2><input id="seek" type="range" min="0" max="' +
    (m.frames.length - 1) +
    '" value="0">' +
    btn("pause", "Pause / Resume") +
    back;
  function frame() {
    const f = m.frames[i];
    $("#seek").value = i;
    const point = (n) => ({ x: n % 25, y: Math.floor(n / 25) });
    scores({
      currency: m.frames[0].currency,
      amount: m.frames[0].amount,
      timed: f.timed,
      remaining: f.remaining,
      overtime: f.overtime,
      skins: f.skins || m.frames[0].skins,
      scores: f.s,
      speedMultipliers: f.speed,
      food: f.f === null ? null : point(f.f),
      snakes: f.n.map((x) => ({
        jump: x.jump,
        body: x.b.map(point),
        direction: [
          { x: 0, y: -1 },
          { x: 1, y: 0 },
          { x: 0, y: 1 },
          { x: -1, y: 0 },
        ][x.d],
      })),
    });
  }
  frame();
  $("#seek").oninput = (e) => {
    i = +e.target.value;
    frame();
  };
  $("[data-a=pause]").onclick = () => {
    paused = !paused;
  };
  timer = setInterval(() => {
    if (!paused && i < m.frames.length - 1) {
      i++;
      frame();
    }
  }, 160);
}

function authMessage(error) {
  const messages = {
    invalid_credentials:
      "Email or password is incorrect. If you already registered, use Forgot password? to reset your password.",
    email_not_confirmed:
      "Verify your email before signing in. Open Sign up to request a new verification email.",
    over_email_send_rate_limit:
      "Email limit reached. Wait before requesting another email.",
    over_request_rate_limit: "Too many requests. Please try again later.",
    email_address_not_authorized:
      "Email delivery is restricted for this address. Contact support.",
    same_password: "Choose a password different from your current password.",
    otp_expired:
      "This link has expired or was already used. Request a new link.",
    user_already_exists: "This email is already registered. Please sign in.",
  };
  return (
    messages[error.code] ||
    (error.status === 429
      ? messages.over_request_rate_limit
      : error.message || "Unable to contact the account service. Try again.")
  );
}
function login(mode = "signin", message = "", address = "") {
  const reset = mode === "reset",
    signup = mode === "signup",
    forgot = mode === "forgot";
  const headings = {
    signin: "Sign in",
    signup: "Create account",
    forgot: "Reset password",
    reset: "Set a new password",
  };
  const labels = {
    signin: "Sign in",
    signup: "Sign up",
    forgot: "Send reset link",
    reset: "Save password",
  };
  const emailField =
    '<label>Email address<input id="email" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="you@example.com" required></label>';
  const secretField = (
    id,
    label,
    attributes,
  ) => `<label for="${id}">${label}</label>
    <div class="secretField">
      <input id="${id}" type="password" ${attributes} required spellcheck="false" autocapitalize="none">
      <button type="button" class="eye" aria-controls="${id}" aria-label="Show ${label.toLowerCase()}">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3.1"/><path class="slash" d="M3 3L21 21"/>
        </svg>
      </button>
    </div>`;
  const passwordField = secretField(
    "password",
    reset ? "New password" : "Password",
    signup || reset
      ? 'autocomplete="new-password" minlength="8" placeholder="At least 8 characters"'
      : 'autocomplete="current-password" placeholder="Enter your password"',
  );
  const confirmField = secretField(
    "confirm",
    "Confirm password",
    'autocomplete="new-password"',
  );
  const links = {
    signin:
      'New to Snake Duel? <button type="button" data-view="signup">Sign up</button>',
    signup:
      'Already registered? <button type="button" data-view="signin">Sign in</button>',
    forgot: '<button type="button" data-view="signin">Back to sign in</button>',
    reset: "",
  };
  modal(
    headings[mode],
    `<form id="login">
    ${reset ? "" : emailField}
    ${forgot ? "<p>Enter your account email to get a password reset link.</p>" : passwordField}
    ${reset || signup ? confirmField : ""}
 ${signup ? '<label id="inviteRow" style="display:' + (inviteNeeded() ? "grid" : "none") + '">Invitation code<input id="inviteCode" maxlength="20" autocomplete="off" spellcheck="false"></label>' : ""}
    ${mode === "signin" ? '<button type="button" class="forgot" data-view="forgot">Forgot password?</button>' : ""}
    <p role="status" id="authStatus"></p>
    <button class="lime primary" value="${mode}">${labels[mode]} <span aria-hidden="true">→</span></button>
    ${signup ? '<button class="resend" formnovalidate value="resend">Resend Verification Email</button>' : ""}
    ${links[mode] ? '<div class="authLinks">' + links[mode] + "</div>" : ""}
  </form>`,
  );
  const form = $("#login"),
    status = $("#authStatus");
  const title = $("article h2");
  title.id = "accountHeading";
  title.insertAdjacentHTML(
    "beforebegin",
    '<div class="authBrand"><span aria-hidden="true">◆</span> SNAKE DUEL</div>',
  );
  form.setAttribute("aria-labelledby", "accountHeading");
  if (!reset) $("#email").value = address;
  status.textContent = message;
  for (const eye of form.querySelectorAll(".eye")) {
    const field = eye.previousElementSibling;
    const name =
      field.id === "confirm"
        ? "confirmation password"
        : field.labels[0].textContent.toLowerCase();
    const toggle = (show) => {
      field.type = show ? "text" : "password";
      eye.setAttribute("aria-label", (show ? "Hide " : "Show ") + name);
    };
    toggle(false);
    eye.onmousedown = (event) => event.preventDefault();
    eye.onclick = () => toggle(field.type === "password");
    form.addEventListener("submit", () => toggle(false));
  }
  form
    .querySelectorAll("[data-view]")
    .forEach(
      (button) =>
        (button.onclick = () =>
          login(button.dataset.view, "", $("#email").value.trim())),
    );
  (address && !forgot ? $("#password") : form.querySelector("input")).focus({
    preventScroll: true,
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (form.hasAttribute("aria-busy")) return;
    const action = e.submitter?.value || mode;
    const email = form.querySelector("#email")?.value.trim(),
      password = $("#password")?.value;
    if (!reset && !$("#email").reportValidity()) return;
    if (!auth) {
      status.textContent = "Account service unavailable. Please reload.";
      return;
    }
    if ((reset || action === "signup") && password !== $("#confirm").value) {
      status.textContent = "Passwords do not match.";
      return;
    }
    if (action === "signup" && password.length < 8) {
      status.textContent = "Use at least 8 characters.";
      return;
    }
    const redirectTo = location.origin + "/";
    form.setAttribute("aria-busy", "true");
    const buttons = form.querySelectorAll("button");
    buttons.forEach((b) => (b.disabled = true));
    delete status.dataset.error;
    status.textContent = "Please wait…";
    try {
      let result;
      switch (action) {
        case "reset":
          result = await auth.updateUser({ password });
          break;
        case "forgot":
          result = await auth.resetPasswordForEmail(email, { redirectTo });
          break;
        case "resend":
          result = await auth.resend({
            type: "signup",
            email,
            options: { emailRedirectTo: redirectTo },
          });
          break;
        case "signup":
          if (registrationPaused) throw Error("Game registration is paused.");
          if (!ready || !modeState.access) {
            status.textContent = "Waiting for the server. Try again shortly.";
            return;
          }
          if (inviteNeeded()) {
            const code = $("#inviteCode").value.trim();
            if (!code || !(await checkInvitation(code))) {
              status.textContent =
                "Enter an unused invitation code for the active round or try again shortly.";
              return;
            }
            sessionStorage.betaCode = code;
          }
          result = await auth.signUp({
            email,
            password,
            options: { emailRedirectTo: redirectTo },
          });
          break;
        default:
          result = await auth.signInWithPassword({ email, password });
      }
      if (result.error) throw result.error;
      if (action === "signup" && result.data?.user?.identities?.length === 0)
        throw { code: "user_already_exists" };
      if (!form.isConnected) return;
      if (action === "signin" || reset) {
        dialog.close();
        notify(reset ? "Password updated." : "Signed in.");
        return;
      }
      form
        .querySelectorAll(".secretField input")
        .forEach((field) => (field.value = ""));
      status.textContent = forgot
        ? "If this account exists, check your inbox and spam for a reset link."
        : "Check your inbox and spam for a verification link. If you already have an account, sign in.";
    } catch (error) {
      status.dataset.error = "true";
      status.textContent = authMessage(error);
    } finally {
      form.removeAttribute("aria-busy");
      buttons.forEach((b) => (b.disabled = false));
    }
  };
}
const lines = (list, fn) =>
  list.length
    ? list.map((x) => '<div class="line">' + fn(x) + "</div>").join("")
    : "<p>No records yet.</p>";
const entry = (x) =>
  esc(x.at) +
  " UTC · " +
  esc(x.kind) +
  " · " +
  x.currency +
  " " +
  money(x.amount);
function wallet() {
  walletUI();
}
function profile() {
  const count = (r) => data.stats.find((x) => x.result === r)?.count || 0,
    w = count("Win"),
    n = w + count("Loss") + count("Draw");
  modal(
    "Profile",
    playerCard(data.club, data.profile.name, data.club.code) +
      btn("stats", "My statistics") +
      btn("fin:Security", "Security center") +
      btn("person:" + data.club.code, "Public profile") +
      btn("medals", "Achievements") +
      btn(
        "tasks",
        "Challenges" +
          (availableCount(data.club)
            ? " · " + availableCount(data.club) + " ready"
            : ""),
      ) +
      btn("skins", "Skins") +
      btn("friends", "Friends") +
      `<p>${w} wins · ${count("Loss")} losses · ${count("Draw")} draws · ${n ? Math.round((w * 100) / n) : 0}% wins<br>Solo best · ${data.stats.find((x) => x.result === "Score")?.best || 0}</p><label>Display name<input id="name" maxlength="18" value="${esc(data.profile.name)}"></label><label>Avatar<select id="icon">${["◆", "⚡", "★", "☘", "♜", "☀"].map((x) => "<option " + (x === data.profile.icon ? "selected" : "") + ">" + x + "</option>").join("")}</select></label>${btn("save", "Save profile", "lime") + btn("logout", "Sign out") + (data.admin ? btn("admin", "Admin panel") : "")}`,
  );
}
let adminPage = "Dashboard",
  adminQuery = "";
function renderPlayer(m) {
  const root = $("#playerDetails"),
    matches = m.section === "matches",
    stats = m.stats;
  const email =
    m.email === undefined
      ? root.querySelector(".playerEmail")?.textContent
      : m.email;
  const rows = lines(m.records, (x) => {
    const label = matches
      ? x.result === "Score"
        ? "Single Player · " + esc(x.mode)
        : (x.reason?.startsWith("Cash Sprint · ") ? "Cash Sprint · " : "") +
          esc(x.mode) +
          " vs " +
          esc(x.opponent)
      : esc(x.kind);
    const value = matches
      ? esc(x.result) + " · " + x.points + " pts"
      : esc(x.currency) + " " + (x.amount > 0 ? "+" : "") + money(x.amount);
    return `<div class="recordHead"><strong>${label}</strong><b>${value}</b></div><em>${esc(x.at)} UTC</em>${x.ref ? "<em>Ref · " + esc(x.ref) + "</em>" : ""}`;
  });
  root.innerHTML = `<h3>${esc(m.player.icon)} ${esc(m.player.name)}</h3>
 ${detailPanel(m.insights)}<div class="playerEmail">${esc(email || "Email unavailable")}</div>
 <em>${m.player.blocked ? "Suspended" : "Active"} · ${esc(m.player.id)}</em>
 <h4>Test balances</h4>
 <div class="metrics">${["USD", "EUR", "GBP"].map((c) => "<div>" + c + "<strong>" + money(m.balances.find((b) => b.currency === c)?.total || 0) + "</strong></div>").join("")}</div>
 <h4>Duel results</h4>
 <div class="metrics"><div>Wins<strong>${stats.wins}</strong></div><div>Losses<strong>${stats.losses}</strong></div><div>Draws<strong>${stats.draws}</strong></div></div>
 <div class="row"><button data-section="matches" class="${matches ? "lime" : ""}">Matches (${stats.total})</button><button data-section="transactions" class="${matches ? "" : "lime"}">Transactions (${m.transactions})</button></div>
 <div id="playerRows">${rows}</div>
 ${m.page || m.more ? `<div class="row"><button data-page="${m.page - 1}" ${m.page ? "" : "disabled"}>Previous</button>Page ${m.page + 1}<button data-page="${m.page + 1}" ${m.more ? "" : "disabled"}>Next</button></div>` : ""}`;
  root.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    send("player", {
      id: m.player.id,
      section: b.dataset.section || m.section,
      page: Number(b.dataset.page || 0),
    });
  };
  if (m.page || dialog.scrollTop > 100)
    root.querySelector(".row").scrollIntoView({ block: "nearest" });
}
let watching = "";
function liveView(m) {
  if (!dialog.open || !$("#liveList") || !data?.admin) return;
  $("#liveStats").textContent =
    m.online +
    " online · " +
    m.queued +
    " queued · " +
    m.rows.length +
    " active";
  if (!$("#liveList")) return;
  const list = lines(
    m.rows,
    (x) =>
      btn("watch:" + x.ref, esc(x.names.join(" vs "))) +
      " " +
      esc(x.mode) +
      " · " +
      x.scores.join(" – ") +
      " · " +
      (x.paused ? "paused" : x.phase),
  );
  if ($("#liveList").innerHTML !== list) $("#liveList").innerHTML = list;
  if (watching && m.ref === watching) {
    $("#monitor").hidden = !m.state;
    if (m.state) draw(m.state, $("#monitor").getContext("2d"));
    else watching = "";
  }
}
setInterval(() => {
  if (ready && dialog.open && $("#liveList") && data?.admin)
    send("live", { ref: watching });
}, 1000);
const ticketLine = (x) =>
  `<small>#${x.ticket} · ${esc(x.category)} · ${x.closed ? "Resolved" : "Open"}</small><br>${esc(x.at)} UTC · ${esc(x.id)}<p>${esc(x.ref)} ${esc(x.msg)}</p>${x.reply ? "<strong>Team reply</strong><p>" + esc(x.reply) + "</p>" : ""}`;
function admin() {
  const a = data?.admin;
  if (!a?.summary) return;
  const cfg = data.settings;
  const ticket = (x) =>
    ticketLine(x) +
    (!x.reply ? btn("respond:" + x.ticket, "Reply") : "") +
    btn(
      (x.closed ? "reopen:" : "resolve:") + x.ticket,
      x.closed ? "Reopen" : "Resolve",
    );
  const views = {
    Players: [
      a.users,
      (x) =>
        `<div class="person">${btn("player:" + x.id, `<span>${esc(x.icon)} &nbsp;${esc(x.name)}${x.id === data.profile.id ? " (you)" : ""}<em>${x.blocked ? "Suspended" : "Active"} · ${esc(x.id)}</em></span> ›`, "personLink")}${x.id === data.profile.id ? "" : btn("block:" + x.id, x.blocked ? "Unblock" : "Block")}</div>`,
    ],
    Matches: [
      a.matches,
      (x) =>
        esc(
          x.at +
            " UTC · " +
            x.mode +
            " · " +
            x.result +
            " · " +
            x.points +
            " pts · " +
            (x.reason || ""),
        ) +
        "<br>" +
        esc(x.id + " vs " + x.opponent) +
        "<br>" +
        esc(x.ref),
    ],
    Transactions: [
      a.entries,
      (x) => entry(x) + "<br>" + esc(x.id + " " + x.ref),
    ],

    Support: [a.tickets.filter((x) => x.category === "Support"), ticket],
    "Social Reports": [
      a.tickets.filter((x) => x.category === "Social"),
      ticket,
    ],
    Reports: [a.tickets.filter((x) => x.category === "Report"), ticket],
    Disputes: [a.tickets.filter((x) => x.category === "Dispute"), ticket],
    "Security Logs": [
      a.logs,
      (x) =>
        `<strong>${esc(x.event)}</strong><br>${esc(x.at)} UTC · ${esc(x.id)}<br>${esc(x.detail)}`,
    ],
  };
  const tabs = [
    "Dashboard",
    "Live Matches",
    "Players",
    "Matches",
    "Transactions",
    "Revenue",
    "Reports",
    "Disputes",
    "Support",
    "Security Logs",
    "XP & Levels",
    "Skins",
    "Achievements",
    "Challenges",
    "Rankings",
    "Announcements",
    "Social Reports",
    ...betaTabs,
    ...finTabs,
    "Settings",
  ];
  tabs.sort((a, b) => a.localeCompare(b, "en"));
  const menuTop = $("#admin aside")?.scrollTop || 0;
  const stats = a.summary;
  const metric = (name, n) => `<div>${name}<strong>${n}</strong></div>`;
  const special = {
    ...clubAdmin(a),
    ...financePanels(),
    ...betaPanels(),
    Dashboard: `<div class="metrics">${metric("Players", stats.players) + metric("Matches", stats.matches) + metric("Open tickets", stats.open) + metric("Suspended", stats.suspended) + metric("Refunds", stats.refunds) + metric("Transactions", stats.transactions)}</div><h3>Test revenue</h3><span>${a.revenue.map((x) => x.currency + " " + money(x.total)).join(" · ") || "0.00"}</span><h3>Server</h3><p>${cfg.maintenance ? "New games paused" : "Accepting games"} · ${cfg.fee}% commission</p>${btn("tab:Live Matches", "View live matches")}`,
    "Live Matches":
      '<p id="liveStats">Connecting…</p><canvas width="750" height="750" id="monitor" hidden></canvas><div id="liveList"></div>',
    Revenue: `<p>Test credits · UTC · Includes commission and draw proceeds</p>${[
      "USD",
      "EUR",
      "GBP",
    ]
      .map((c) => {
        const x = a.reports.find((v) => v.currency === c) || {};
        return (
          "<h3>" +
          c +
          " · All time " +
          money(x.total || 0) +
          "</h3><div class=metrics>" +
          metric("Today", money(x.today || 0)) +
          metric("Last 7 days", money(x.week || 0)) +
          metric("This month", money(x.month || 0)) +
          "</div>"
        );
      })
      .join("")}`,
    Settings: `<p>Changes close pending offers. Active games keep their terms.</p><form id="config">${[
      ["fee", "Commission (%)", 0, 100, 1],
      ["minimum", "Minimum deposit / withdrawal", 3, 1000000, 100],
      ["entry", "Minimum entry", 1, 1000000, 100],
      ["maximum", "Maximum per operation", 3, 1000000, 100],
    ]
      .map(
        ([k, label, min, max, d]) =>
          `<label>${label}<input required type="number" name="${k}" min="${min}" max="${max}" step="${1 / d}" value="${cfg[k] / d}"></label>`,
      )
      .join(
        "",
      )}<label><input type="checkbox" name="maintenance" ${cfg.maintenance ? "checked" : ""}> Maintenance · Pause new games</label><label>Fresh authenticator code<input name="code" required autocomplete="one-time-code"></label><button class="lime">Save settings</button></form>`,
  };
  modal(
    "Admin panel",
    `<div id="admin"><aside>${tabs.map((t) => btn("tab:" + t, t, t === adminPage ? "lime" : "")).join("")}</aside><div class="workspace"><small>TEST ARCADE</small><h3>${adminPage}</h3>${special[adminPage] ?? '<input id="filter" type="search" placeholder="Search recent records" aria-label="Search recent records"><div id="records"></div>'}</div></div>`,
  );
  $("#admin aside").scrollTop = menuTop;
  if ($("#config"))
    $("#config").onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const cents = (k) => Math.round(Number(f.get(k)) * 100);
      send("configure", {
        code: f.get("code"),
        fee: Number(f.get("fee")),
        minimum: cents("minimum"),
        entry: cents("entry"),
        maximum: cents("maximum"),
        maintenance: f.has("maintenance"),
      });
    };
  if ($("#liveList")) send("live", { ref: watching });
  const filter = $("#filter");
  if (!filter) return;
  filter.value = adminQuery;
  filter.oninput = () => {
    adminQuery = filter.value;
    const [items, render] = views[adminPage];
    $("#records").innerHTML = lines(
      items.filter((x) =>
        Object.values(x)
          .join(" ")
          .toLowerCase()
          .includes(adminQuery.trim().toLowerCase()),
      ),
      render,
    );
  };
  filter.oninput();
}
const pages = {
  get rules() {
    return (
      "Classic modes · Eat fruit for one point each. Avoid walls, your own body and your rival. In all modes, each fruit speeds up your snake until it reaches top speed. The last survivor wins. Simultaneous crashes are draws. Leaving forfeits the duel. You have 15 seconds to reconnect. " +
      warning() +
      "<br><br><strong>Cash Sprint</strong><br>" +
      sprintRules()
    );
  },
  terms:
    "This is a test arcade. Credits cannot be bought, redeemed or transferred for real money. Do not cheat, automate play or share accounts. Test balances may be reset.",
  privacy:
    "Supabase handles email and authentication. The online test server saves game data to Supabase, including your player ID, public name, avatar, results, replay data, test transactions and support requests. Public profiles show your display name, player code, level, badges, skin and play statistics. Friends can see your online status. Administrators can watch active games and review abuse alerts, including shared-network activity. Rankings display names and scores publicly. Your browser stores your session and sound preference. Contact support for account or deletion requests.",
  responsible:
    "Play for fun. Take regular breaks, set a time limit and stop if playing feels stressful. Never chase losses. This version uses test credits only.",
};
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-a]");
  if (!el) return;
  const [a, id] = el.dataset.a.split(":");
  if (a === "account" && token && !ready) {
    connect();
    return;
  }
  if (a === "close") return dialog.close();
  if (a === "home" && ["game", "queue", "offer"].includes(busy)) return;
  if (a === "home") {
    if ($("#again") && $("#again button"))
      send("rematch", { ref: $("#again").dataset.ref, cancel: true });
    home();
    return;
  }
  if (
    ["game", "queue", "offer"].includes(busy) &&
    ![
      "cancel",
      "accept",
      "reject",
      "leave",
      "focusBoard",
      "practiceWait",
    ].includes(a)
  )
    return notify("Finish your game or cancel matchmaking first.");
  if (betaClick(a, id)) return;
  if (a === "cash" && data && !localStorage.cashRules) {
    if (
      !confirm(
        warning() +
          " You have 15 seconds to reconnect. Leaving forfeits the duel. Continue with simulated credits?",
      )
    )
      return;
    localStorage.cashRules = "seen";
  }
  if (finClick(a, id)) return;
  if (clubClick(a, id)) return;
  if (pages[a]) return modal(el.textContent, "<p>" + pages[a] + "</p>");
  if (
    [
      "account",
      "history",
      "leaders",
      "wallet",
      "free",
      "cash",
      "timed",
      "support",
      "invite",
    ].includes(a) &&
    !data
  )
    return account ? notify("Loading profile…") : login();
  if (["play", "free", "search"].includes(a)) {
    if (!ready) return notify("Waiting for connection.");
    clearInterval(timer);
    if (a === "play") {
      mode = $("#difficulty").value;
      send("solo", { mode });
      return;
    }
    mode = a === "free" ? "Free" : $("#currency").value;
    sprintQueue = a === "search" && !!$("#sprintRules");
    send("join_queue", {
      mode,
      timed: sprintQueue,
      room: "",
      amount: Math.round(Number($("#amount")?.value) * 100),
    });
    waiting();
    return;
  }
  switch (a) {
    case "solo":
      home();
      solo();
      window.scrollTo(0, 0);
      break;
    case "timed":
    case "cash":
      home();
      cash(a === "timed");
      break;
    case "accept":
    case "reject":
      send("reply", { key: offer.key, accept: a === "accept" });
      if (a === "accept") {
        el.disabled = true;
        el.textContent = "Waiting for rival…";
      }
      break;
    case "again":
    case "cancelAgain":
      send("rematch", {
        ref: $("#again").dataset.ref,
        cancel: a === "cancelAgain",
      });
      break;
    case "cancel":
      send("cancel_queue");
      break;
    case "leave":
      if (confirm("Leave this game? Leaving a duel counts as a loss."))
        send("leave_match");
      break;
    case "invite":
      privatePrompt(crypto.randomUUID(), false);
      break;
    case "privateStart": {
      if (!data || !ready) return notify("Sign in first.");
      const code = el.dataset.a.split(":")[1];
      dialog.close();
      mode = "Free";
      room = code;
      send("join_queue", { mode, room });
      waiting();
      break;
    }
    case "copy":
      $("#link").select();
      try {
        await navigator.clipboard.writeText($("#link").value);
        notify("Copied.");
      } catch {
        notify("Copy the selected link.");
      }
      break;
    case "wallet":
      wallet();
      send("data", { compact: true });
      break;
    case "account":
      profile();
      break;
    case "logout":
      await auth.signOut();
      dialog.close();
      break;
    case "save":
      send("profile", { name: $("#name").value, icon: $("#icon").value });
      dialog.close();
      break;
    case "matchReceipt":
      if (!data) return notify("Waiting for your account to reconnect.");
      finPage = "History";
      walletUI();
      $("#fsearch").value = id;
      loadReceipts(0);
      break;
    case "history":
      modal(
        "Match history",
        lines(
          data.history,
          (x) =>
            esc(x.at) +
            " UTC · " +
            esc(x.mode) +
            " · " +
            esc(x.opponent) +
            "<br>" +
            x.result +
            " · " +
            x.points +
            " pts · " +
            esc(x.reason || "") +
            " " +
            (x.available ? btn("replay:" + x.ref, "Replay") : ""),
        ),
      );
      break;
    case "replay":
      home();
      send("replay", { ref: id });
      break;
    case "leaders":
      ranking();
      break;
    case "focusBoard":
      focusBoard();
      break;
    case "resetMobile":
      for (const k of [
        "sensitivity",
        "haptic",
        "swipeEnabled",
        "pad",
        "padOpacity",
        "padSize",
      ])
        localStorage.removeItem(k);
      applyPad();
    case "settings":
      modal(
        "Settings",
        btn("guide", "How to play") +
          btn("sound", "Sound " + (sound ? "on" : "off")) +
          arcadeFX.controls() +
          '<label>Mobile controls<select id="hand">' +
          ["center", "left", "right", "swipe"]
            .map(
              (v) =>
                '<option value="' +
                v +
                '" ' +
                (v === document.body.dataset.pad ? "selected" : "") +
                ">" +
                {
                  left: "Left hand",
                  right: "Right hand",
                  center: "Centered",
                  swipe: "Swipe only",
                }[v] +
                "</option>",
            )
            .join("") +
          "</select></label>" +
          '<label>Button size<input id="padSize" type="range" min="46" max="78" value="' +
          (Number(localStorage.padSize) || 62) +
          '"></label><label>Visibility<input id="padOpacity" type="range" min="35" max="100" value="' +
          (Number(localStorage.padOpacity) || 100) +
          '"></label>' +
          mobileOptions() +
          "<p>Move with arrow keys, WASD or swipe across the board.</p>",
      );
      bindMobile();
      arcadeFX.settings();
      for (const k of ["padSize", "padOpacity"])
        $("#" + k).oninput = (e) => {
          localStorage[k] = e.target.value;
          applyPad();
        };
      $("#hand").onchange = (e) => {
        localStorage.pad = e.target.value;
        applyPad();
      };
      break;
    case "sound":
      sound = !sound;
      arcadeFX.toggleSound();
      localStorage.sound = sound ? "on" : "off";
      el.textContent = "Sound " + localStorage.sound;
      break;
    case "support":
      modal(
        "Support",
        (id === "mail" ? btn("mail", "← Back to Notifications") : "") +
          `<label>Topic<select id="topic"><option>Support</option><option>Report</option><option>Dispute</option></select></label><div id="dispute" hidden><label>Match<select id="ref">${data.history.map((x) => `<option value="${esc(x.ref)}">${esc(x.at + " · " + x.opponent + " · " + x.result)}</option>`).join("")}</select></label></div><label>Message to the site team<textarea maxlength="500" id="msg"></textarea></label>${btn("ticket", "Send message", "lime")}<h3>My tickets</h3><div id="myTickets">${lines(data.inbox, ticketLine)}</div>`,
      );
      send("data", { compact: true });
      $("#topic").onchange = () =>
        ($("#dispute").hidden = $("#topic").value !== "Dispute");
      break;
    case "ticket":
      if ($("#msg").value.trim()) {
        send("support", {
          msg: $("#msg").value,
          category: $("#topic").value,
          ref: $("#ref").value,
        });
        dialog.close();
      }
      break;
    case "watch":
      watching = id;
      send("live", { ref: id });
      break;
    case "respond":
      modal(
        "Reply to ticket #" + Number(id),
        '<label>Reply<textarea id="response" maxlength="500"></textarea></label>' +
          btn("answer:" + id, "Send reply", "lime") +
          btn("tab:" + adminPage, "Back"),
      );
      break;
    case "answer":
      if ($("#response").value.trim()) {
        send("respond", { ticket: Number(id), reply: $("#response").value });
        admin();
      }
      break;
    case "admin":
      adminPage = "Dashboard";
      adminQuery = "";
      modal("Admin panel", '<div id="admin">Loading management tools…</div>');
      send("data");
      break;
    case "player":
      modal(
        "Player details",
        btn("tab:Players", "← Players") +
          '<div id="playerDetails" data-id="' +
          esc(id) +
          '">Loading…</div>',
      );
      send("player", { id, section: "matches", page: 0, includeEmail: true });
      break;
    case "tab":
      watching = "";
      adminPage = id;
      if (betaTabs.includes(id)) betaOpen(id);
      adminQuery = "";
      admin();
      break;
    case "resolve":
    case "reopen":
      send("resolve", { ticket: Number(id), closed: a === "resolve" });
      break;
    case "block":
      if (confirm(el.textContent + " this player?"))
        send("block", { id, code: prompt("Fresh authenticator code") });
      break;
  }
});
window.addEventListener("keydown", (e) => {
  if (busy !== "game" || dialog.open) return;
  const direction = {
    w: "up",
    a: "left",
    s: "down",
    d: "right",
    arrowup: "up",
    arrowdown: "down",
    arrowleft: "left",
    arrowright: "right",
  }[e.key.toLowerCase()];
  if (direction) {
    e.preventDefault();
    if (!e.repeat) send("turn", { direction });
  }
});
let start;
canvas.onpointerdown = (e) => {
  start = e;
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
  if (
    localStorage.swipeEnabled === "off" ||
    !start ||
    !e.buttons ||
    busy !== "game"
  )
    return;
  const x = e.clientX - start.clientX,
    y = e.clientY - start.clientY;
  if (
    Math.max(Math.abs(x), Math.abs(y)) >
    35 - (Number(localStorage.sensitivity) || 19)
  ) {
    send("turn", {
      direction:
        Math.abs(x) > Math.abs(y)
          ? x > 0
            ? "right"
            : "left"
          : y > 0
            ? "down"
            : "up",
    });
    start = e;
  }
};
canvas.onpointerup = canvas.onpointercancel = () => (start = null);
home();
if (auth)
  auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") login("reset");
    if (!ws || token !== (session?.access_token || "")) {
      const old = token;
      token = session?.access_token || "";
      if (!old || !token || !ws || (event === "SIGNED_IN" && !account)) {
        account = false;
        data = null;
        $("#account").textContent = "Sign in";
        if (busy !== "game") home();
        connect();
      }
    }
  });
else connect();
if (callbackError) {
  history.replaceState(null, "", location.pathname);
  login(
    "signin",
    authMessage({
      code: callbackError,
      message: "This email link is invalid. Request a new link.",
    }),
  );
}

function ranking() {
  openClub("ranking");
}
function applyPad() {
  document.body.style.setProperty(
    "--pad-size",
    (Number(localStorage.padSize) || 62) + "px",
  );
  document.body.style.setProperty(
    "--pad-opacity",
    (Number(localStorage.padOpacity) || 100) / 100,
  );
  document.body.dataset.pad = localStorage.pad || "center";
}
applyPad();
function steer(event) {
  const direction = event.target.closest("button")?.dataset.direction;
  if (direction && busy === "game" && !dialog.open) send("turn", { direction });
}
$("#pad").onpointerdown = (e) => {
  if (e.button === 0) steer(e);
};
$("#pad").onclick = (e) => {
  if (e.detail === 0) steer(e);
};
