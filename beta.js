"use strict";
const betaTabs = [
  "Game Modes",
  "Beta Management",
  "Test Credits",
  "Matchmaking Analytics",
  "Player Feedback",
  "Bug Reports",
  "Business Dashboard",
  "Archive",
];
const modesBeta = {
  solo: "Single Player",
  free: "Free Duel",
  paid: "Cash Duel",
  practice: "Practice vs Bot",
};
let modeNewsTimer,
  modeState = {},
  lastRef = "",
  betaRows = [],
  betaCurrent = {},
  archiveTable = "Players",
  archiveQuery = "",
  fromDay = "",
  toDay = "",
  waitingPractice = false;
function paintModes() {
  for (const [k, label] of Object.entries(modesBeta)) {
    const b = document.querySelector(
      '#panel .mode[data-a="' + (k === "paid" ? "cash" : k) + '"]',
    );
    if (!b) continue;
    b.classList.toggle("unavailable", !!modeState[k]);
    const small = b.querySelector("em");
    small.dataset.normal ??= small.textContent;
    small.textContent = modeState[k]
      ? "Temporarily unavailable"
      : small.dataset.normal;
  }
}
function betaEnd(m) {
  const n = Number(localStorage.betaGames || 0) + 1;
  localStorage.betaGames = n;
  return (
    '<div class="endTools">' +
    (m.state.currency.startsWith("Practice")
      ? btn("practice", "Practice again")
      : "") +
    (m.state.snakes.length === 1 ? btn("home", "Main menu") : "") +
    (account
      ? btn("bug", "Report a bug") +
        (n % 3 === 0 ? btn("feedback", "Rate this game", "lime") : "")
      : "") +
    "</div>"
  );
}
function betaOpen(section, page = 0, x = {}) {
  fsend("beta", {
    section,
    page,
    table: archiveTable,
    query: archiveQuery,
    from: fromDay,
    to: toDay,
    ...x,
  });
}
function betaReceive(m) {
  if (m.availability) {
    modeState = m.availability;
    paintModes();
    const back = [];
    for (const [k, label] of Object.entries(modesBeta)) {
      const key = "duelMode." + k,
        current = modeState.versions[k] || 0;
      if (
        !modeState[k] &&
        localStorage[key] !== undefined &&
        (localStorage[key] === "off" || Number(localStorage[key]) < current)
      )
        back.push(label);
      localStorage[key] = modeState[k] ? "off" : current;
    }
    if (back.length) {
      const news = $("#modeNews");
      news.textContent =
        back.join(", ") +
        (back.length === 1 ? " is" : " are") +
        " available again. You can play now.";
      news.hidden = false;
      clearTimeout(modeNewsTimer);
      modeNewsTimer = setTimeout(() => (news.hidden = true), 10000);
    }
  }
  if (m.type === "availability") return true;
  if (m.type === "admission") {
    modal(
      "Beta access",
      "<p>" +
        esc(m.message) +
        "</p>" +
        finField("betaCode", "Invitation code") +
        primary("useBeta", "Continue") +
        btn("logout", "Sign out"),
    );
    return true;
  }
  if (m.type === "welcome" && m.authenticated)
    sessionStorage.removeItem("betaCode");
  if (m.type === "queue_cancelled" && waitingPractice) {
    waitingPractice = false;
    home();
    showPractice();
    return true;
  }
  if (m.type === "match_found" || m.type === "error") waitingPractice = false;
  if (m.type !== "beta") return false;
  if (m.saved) {
    dialog.close();
    notify("Thank you. Your report has been recorded.");
    return true;
  }
  if (m.section === "stats") {
    modal(
      "My statistics",
      "<p>Completed runs since the 6C update. Bars show fruit collected in your last 20 games.</p>" +
        frows(
          m.stats,
          (x) =>
            "<h3>" +
            esc(x.group) +
            "</h3>" +
            statsFields({
              games: x.games,
              wins: x.wins,
              losses: x.losses,
              draws: x.draws,
              winRate: ((100 * x.wins) / x.games).toFixed(1) + "%",
              bestStreak: x.best,
              longestSnake: x.length,
              mostFruit: x.fruit,
              longestRun: clockText(x.longest),
              averageSurvival: clockText(Math.round(x.seconds / x.games)),
              wallHits: x.walls,
              selfHits: x.self,
              timePlayed: clockText(x.seconds),
            }) +
            '<div class="spark">' +
            x.trend
              .map(
                (n) =>
                  '<i title="' +
                  n +
                  '" style="height:' +
                  (4 + (46 * n) / (x.fruit || 1)) +
                  'px"></i>',
              )
              .join("") +
            "</div>",
        ),
    );
    return true;
  }
  if (m.section === "history") {
    if ($("#receipts")) renderReceipts(m);
    return true;
  }
  if (adminPage === m.section && dialog.open && $("#betaRoot")) {
    betaCurrent = m;
    $("#betaRoot").innerHTML = betaAdmin(m);
  }
  return true;
}
function showPractice() {
  modal(
    "Practice vs Bot",
    "<p>Play the blue snake against a computer opponent. No credits, XP or ranking changes.</p>" +
      fsSelect("botLevel", "Difficulty", ["Easy", "Normal", "Hard", "Expert"]) +
      primary("botStart", "Start practice"),
  );
}
const ratings = [
  "Overall experience",
  "Performance",
  "Mobile controls",
  "Matchmaking",
  "Fairness",
];
function betaClick(a, id) {
  const k = {
    solo: "solo",
    play: "solo",
    free: "free",
    invite: "free",
    privateStart: "free",
    cash: "paid",
    search: "paid",
    practice: "practice",
    botStart: "practice",
  }[a];
  if (k && modeState[k]) {
    modal(
      modesBeta[k],
      "<p>" +
        modesBeta[k] +
        " is temporarily unavailable. Please try again later.</p>" +
        (modeState.maintenance
          ? "<p>Maintenance in progress. New games are paused.</p>"
          : "") +
        (modeState.notice ? "<p>" + esc(modeState.notice) + "</p>" : "") +
        btn("close", "Got it", "lime"),
    );
    return true;
  }
  const save = (action, x = {}) =>
    betaOpen(adminPage, betaCurrent.page || 0, {
      action,
      code: fv("bOTP"),
      ...x,
    });
  switch (a) {
    case "useBeta":
      sessionStorage.betaCode = fv("betaCode").trim();
      dialog.close();
      connect();
      break;
    case "practice":
      showPractice();
      break;
    case "botStart":
      if (!ready) return notify("Waiting for the server.") || true;
      const bot = fv("botLevel");
      dialog.close();
      mode = "Practice · " + bot;
      send("solo", { mode, bot });
      break;
    case "practiceWait":
      waitingPractice = true;
      send("cancel_queue");
      break;
    case "guide":
      guidePage(+id || 0);
      break;
    case "helpBeta":
      modal("Beta information", betaHelp());
      break;
    case "stats":
      betaOpen("stats");
      break;
    case "feedback":
    case "bug":
      if (!data) {
        login();
        return true;
      }
      modal(
        a === "bug" ? "Report a bug" : "How was your experience?",
        (a === "feedback"
          ? ratings
              .map((v, i) => fsSelect("star" + i, v, ["Select", 1, 2, 3, 4, 5]))
              .join("")
          : fsSelect("category", "Category", [
              "Gameplay",
              "Connection",
              "Wallet",
              "Matchmaking",
              "Login",
              "Mobile Controls",
              "Visual Issues",
              "Other",
            ]) +
            '<label><input type="checkbox" id="details"> Include browser, screen size, app version and ping</label>') +
          '<label>Comments<textarea maxlength="1200" id="betaText" placeholder="Do not enter passwords, codes or personal details."></textarea></label>' +
          (lastRef
            ? '<label><input type="checkbox" id="matchConsent"> Include last match ID</label>'
            : "") +
          primary("betaSubmit:" + a, "Submit"),
      );
      break;
    case "betaSubmit": {
      const stars = ratings.map((_, i) => Number(fv("star" + i)));
      if (id === "feedback" && stars.some((n) => !n)) {
        notify("Select all five ratings.");
        break;
      }
      betaOpen(id, 0, {
        stars,
        text: fv("betaText"),
        category: fv("category"),
        match: $("#matchConsent")?.checked ? lastRef : "",
        consent: !!$("#details")?.checked,
        screen: innerWidth + " × " + innerHeight,
      });
      break;
    }
    case "saveModes":
      save(
        "modes",
        Object.fromEntries(
          Object.keys(modesBeta).map((k) => [k, !$("#available" + k).checked]),
        ),
      );
      break;
    case "saveBeta":
      save("save", {
        access: fv("access"),
        capacity: +fv("capacity"),
        daily: fc("daily"),
        initial: fc("initial"),
      });
      break;
    case "newRound":
      if (
        confirm(
          "Expire previous invitations and start another round? Existing accounts and balances are preserved.",
        )
      )
        save("round");
      break;
    case "createCode":
      save("invite", {
        max: +fv("maxUses"),
        days: +fv("days"),
        assigned: fv("assigned"),
      });
      break;
    case "disableCode":
      save("disable", { ref: id });
      break;
    case "sendGift":
      save("gift", {
        target: fv("recipient").trim(),
        c: fv("giftCurrency"),
        n: fc("giftAmount"),
        reason: fv("giftReason"),
      });
      break;
    case "triage":
      save("triage", {
        ref: id,
        status: fv("status" + id),
        priority: fv("priority" + id),
      });
      break;
    case "betaPage":
      betaOpen(adminPage, +id);
      break;
    case "betaApply":
      fromDay = fv("bFrom") || "";
      toDay = fv("bTo") || "";
      archiveTable = fv("archiveTable") || archiveTable;
      archiveQuery = fv("bQuery") || "";
      betaOpen(adminPage);
      break;
    case "betaCSV": {
      const keys = [...new Set(betaRows.flatMap((r) => Object.keys(r)))];
      finDownload(
        [keys, ...betaRows.map((r) => keys.map((k) => r[k] ?? ""))]
          .map((r) =>
            r
              .map(
                (v) =>
                  '"' +
                  String(v)
                    .replace(/^[=+@-]/, "'$&")
                    .replaceAll('"', '""') +
                  '"',
              )
              .join(","),
          )
          .join("\r\n"),
        "simulation.csv",
      );
      break;
    }
    case "receiptPage":
      loadReceipts(+id);
      break;
    default:
      return false;
  }
  return true;
}
function statsFields(x) {
  return (
    '<div class="bFields">' +
    Object.entries(x)
      .map(
        ([k, v]) =>
          "<span>" +
          esc(k.replace(/([A-Z])/g, " $1")) +
          "<b>" +
          esc(v) +
          "</b></span>",
      )
      .join("") +
    "</div>"
  );
}
function betaPanels() {
  return betaTabs.includes(adminPage)
    ? { [adminPage]: '<div id="betaRoot">Loading…</div>' }
    : {};
}
function betaAdmin(m) {
  const otp = finField("bOTP", "Fresh authenticator code"),
    p = m.policy,
    items = m.items?.slice(0, 25) || [];
  const nav =
    (m.page ? btn("betaPage:" + (m.page - 1), "Previous") : "") +
    (m.items?.length > 25 ? btn("betaPage:" + (m.page + 1), "Next") : "");
  switch (m.section) {
    case "Game Modes":
      return (
        "<p>Checked modes are open. Changes affect new games only. Maintenance and global pauses take priority.</p>" +
        Object.entries(modesBeta)
          .map(
            ([k, label]) =>
              '<label><input type="checkbox" id="available' +
              k +
              '" ' +
              (m.controls[k] ? "" : "checked") +
              "> " +
              label +
              "</label>",
          )
          .join("") +
        otp +
        primary("saveModes", "Save availability")
      );
    case "Beta Management":
      return (
        "<p>Round " +
        p.round +
        " · " +
        m.used +
        " enrolled · " +
        (p.capacity ? Math.max(0, p.capacity - m.used) : "Unlimited") +
        " places left. Existing accounts retain access. Private invitations require an assigned account ID.</p>" +
        fsSelect(
          "access",
          "New player access",
          ["Open Beta", "Invite Only", "Private", "Maintenance"],
          p.access,
        ) +
        finField(
          "capacity",
          "Beta capacity (0 for unlimited)",
          p.capacity,
          "number",
        ) +
        finField(
          "initial",
          "Starting credits per currency",
          p.initial / 100,
          "number",
        ) +
        finField(
          "daily",
          "Daily credit limit per currency",
          p.daily / 100,
          "number",
        ) +
        otp +
        btn("saveBeta", "Save settings", "lime") +
        btn("newRound", "New round") +
        "<h3>Invitations</h3>" +
        finField("assigned", "Assigned Auth user ID (optional)") +
        finField("days", "Valid days", 7, "number") +
        finField("maxUses", "Maximum uses", 20, "number") +
        btn("createCode", "Generate invitation") +
        frows(
          items,
          (x) =>
            "<b>" +
            esc(x.value) +
            "</b>" +
            statsFields({
              expires: fdate(x.expires),
              round: x.round,
              uses: x.users.length + "/" + x.max,
              assigned: x.assigned || "Any",
              players: x.users.join(", "),
            }) +
            (x.disabled
              ? "Disabled"
              : btn("disableCode:" + x.value, "Disable")),
        ) +
        nav
      );
    case "Test Credits":
      return (
        "<p>Simulated only · Daily cap " +
        money(p.daily) +
        ". Use Reconciliation for signed corrections.</p>" +
        finField("recipient", "Player ID") +
        fsSelect("giftCurrency", "Currency", ["USD", "EUR", "GBP"]) +
        finField("giftAmount", "Gift amount", 5, "number") +
        finField("giftReason", "Reason") +
        otp +
        btn("sendGift", "Grant credits", "lime") +
        frows(items, (x) =>
          esc(
            x.at +
              " · " +
              x.id +
              " · " +
              x.currency +
              " " +
              money(x.amount) +
              " · " +
              x.ref,
          ),
        ) +
        nav
      );
    case "Bug Reports":
      return (
        frows(
          items,
          (x) =>
            esc(x.category + " · " + fdate(x.at) + " · " + x.id) +
            "<p>" +
            esc(x.text) +
            "</p>" +
            esc(x.match) +
            statsFields(x.details || {}) +
            fsSelect(
              "status" + x.ref,
              "Status",
              [
                "New",
                "Investigating",
                "Confirmed",
                "In Progress",
                "Fixed",
                "Closed",
              ],
              x.status,
            ) +
            fsSelect(
              "priority" + x.ref,
              "Priority",
              ["Critical", "High", "Medium", "Low"],
              x.priority,
            ) +
            btn("triage:" + x.ref, "Update"),
        ) + nav
      );
    case "Player Feedback":
      return (
        statsFields(
          Object.fromEntries(m.averages.map((r) => [ratings[r.k], r.score])),
        ) +
        frows(items, (x) =>
          esc(fdate(x.at) + " · " + x.stars.join(" / ") + " · " + x.text),
        ) +
        nav
      );
    case "Archive":
      return (
        fsSelect(
          "archiveTable",
          "Records",
          ["Players", "Matches", "Transactions"],
          archiveTable,
        ) +
        finField(
          "bQuery",
          "Search player ID, name or reference",
          archiveQuery,
        ) +
        btn("betaApply", "Search") +
        frows(items, statsFields) +
        nav
      );
    default:
      betaRows = m.report;
      return (
        "<p>Simulated · UTC · Default 30 days · " +
        esc($("#online").textContent) +
        "</p>" +
        finField("bFrom", "From", fromDay, "date") +
        finField("bTo", "Through", toDay, "date") +
        btn("betaApply", "Apply") +
        btn("betaCSV", "Download CSV") +
        '<div class="bChart">' +
        m.report
          .filter((x) => x.days || x.requests)
          .map(
            (x) =>
              "<label>" +
              esc(x.mode || x.days + " days") +
              '<progress max="' +
              Math.max(1, ...m.report.map((y) => y.requests || y.duels || 0)) +
              '" value="' +
              (x.requests || x.duels || 0) +
              '"></progress></label>',
          )
          .join("") +
        "</div>" +
        frows(m.report, statsFields)
      );
  }
}

function guidePage(i) {
  const slides = [
    [
      "Welcome to Snake Duel",
      "Play solo or against another player. This beta uses test credits only.",
    ],
    [
      "How to play",
      "Eat fruit to grow. Avoid walls, your body and the other snake. Move with arrows, WASD, swipes or the mobile pad.",
    ],
    [
      "Know your snake",
      "Your label and snake have the same color. Look for YOU beside Blue or Red. In practice you control Blue.",
    ],
    [
      "Test credits only",
      "No real money is involved. " +
        warning() +
        " You have 15 seconds to reconnect. Leaving a duel forfeits it.",
    ],
  ];
  const [title, body] = slides[i];
  modal(
    title,
    "<small>" +
      (i + 1) +
      " / 4</small><p>" +
      esc(body) +
      "</p>" +
      (i === 3
        ? primary("close", "Start playing")
        : primary("guide:" + (i + 1), "Next") + btn("close", "Skip")),
  );
}
function betaHelp() {
  return Object.entries({
    "Beta testing agreement":
      "Use fictional verification details only. Features may change. Test credits cannot be sold or withdrawn as money.",
    "Fair play":
      "No automation, coordinated losses, shared accounts or intentional network disruption. Report issues through Support.",
    "Refund rules": warning(),
    "Cookies and storage":
      "This site stores session information, device ID, control preferences and onboarding progress in your browser. Clearing storage may sign you out.",
    "Privacy and feedback":
      "Signed-in activity, approximate country, device category and gameplay statistics help evaluate the beta. Feedback is linked to your account. Bug diagnostics are optional. Never include passwords or recovery codes.",
    FAQ: "How do I join a friend? Share a private link and select Start waiting. Why is Cash Duel locked? Check mode availability, test verification and connection quality.",
    Contact:
      "For support or privacy requests, use Support or email snakeduel1@gmail.com.",
  })
    .map(([t, v]) => "<h3>" + t + "</h3><p>" + esc(v) + "</p>")
    .join("");
}
function loadReceipts(page) {
  betaOpen("history", page, {
    currency: fv("fcurrency"),
    day: fv("fday"),
    search: fv("fsearch"),
  });
}
function renderReceipts(m) {
  filtered = m.items.slice(0, 25);
  $("#receipts").innerHTML =
    frows(
      filtered,
      (x) =>
        esc("#" + x.rid + " · " + x.kind + " · " + x.c + " " + money(x.n)) +
        "<p>" +
        esc(x.at + " UTC · " + x.ref) +
        "<br>" +
        money(x.before) +
        " → " +
        money(x.after) +
        "</p>",
    ) +
    (m.page ? btn("receiptPage:" + (m.page - 1), "Previous") : "") +
    (m.items.length > 25 ? btn("receiptPage:" + (m.page + 1), "Next") : "");
}
