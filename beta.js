"use strict";
const betaTabs = [
  "Launch Readiness",
  "Activity Trends",
  "Fair Play Review",
  "Live Testing",
  "Game Modes",
  "Snake Speed",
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
  timed: "Cash Sprint",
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
  let n = 1;
  try {
    n = Number(localStorage.getItem("betaGames") || 0) + 1;
    localStorage.setItem("betaGames", String(n));
  } catch {
    /* Feedback is optional. */
  }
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
  if (
    m.type === "error" &&
    $("#speedMessage") &&
    $('[data-a="saveSpeed"]')?.disabled
  ) {
    $("#speedMessage").textContent = m.message;
    $("#speedOTP").value = "";
    $('[data-a="saveSpeed"]').disabled = false;
    return true;
  }
  if (
    m.type === "error" &&
    $("#modeFeedback") &&
    $('[data-a="saveModes"]')?.disabled
  ) {
    $("#modeFeedback").textContent =
      m.message === "Invalid or used code. Wait for the next code."
        ? "Incorrect or expired code. Check the Snake Duel entry in your authenticator and use the next code."
        : m.message;
    $("#bOTP").value = "";
    $('[data-a="saveModes"]').disabled = false;
    return true;
  }
  if (m.type === "inviteChecked") {
    inviteReply?.(m.ok);
    return true;
  }
  if (m.availability) {
    modeState = m.availability;
    if ($("#inviteRow"))
      $("#inviteRow").style.display = inviteNeeded() ? "grid" : "none";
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
    if (m.section === "Game Modes") {
      const hint = $("#modeHint"),
        end = Date.now() + m.waitSeconds * 1000;
      function refreshHint() {
        if (!hint.isConnected) return;
        const left = Math.ceil((end - Date.now()) / 1000);
        hint.textContent =
          left > 0
            ? "The last code was used. Wait about " +
              left +
              "s for a fresh code."
            : "Use a new code for each save. A sign-in code cannot be reused.";
        if (left > 0) setTimeout(refreshHint, 1000);
      }
      refreshHint();
    }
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
  if (a === "saveSpeed") {
    const form = $("#speedForm"),
      msg = $("#speedMessage"),
      profiles = {};
    if (!form.reportValidity()) return true;
    for (const key of Object.keys(betaCurrent.bases)) {
      const row = (profiles[key] = {});
      for (const attr of ["start", "growth", "max"])
        row[attr] = form.elements[key + attr].valueAsNumber;
      if (row.max < row.start) {
        msg.textContent = "Maximum speed must be at least the starting speed.";
        form.elements[key + "max"].focus();
        return true;
      }
    }
    const code = $("#speedOTP").value.trim();
    if (!/^[0-9]{6}$/.test(code)) {
      msg.textContent = "Enter a fresh six-digit authenticator code.";
      return true;
    }
    $('[data-a="saveSpeed"]').disabled = true;
    msg.textContent = "Saving…";
    betaOpen("Snake Speed", 0, {
      action: a,
      profiles,
      code,
      revision: betaCurrent.revision,
    });
    return true;
  }
  const k = {
    solo: "solo",
    play: "solo",
    free: "free",
    invite: "free",
    privateStart: "free",
    cash: "paid",
    timed: "timed",
    search: $("#sprintRules") ? "timed" : "paid",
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
    case "livePage":
      betaOpen(adminPage, +id, { number: betaCurrent.round.number });
      break;
    case "liveView":
      betaOpen(adminPage, 0, { number: +id });
      break;
    case "liveCopy":
      navigator.clipboard.writeText(betaCurrent.codes[+id].value).then(
        () => notify("Code copied."),
        () => notify("Select the code to copy it."),
      );
      break;
    case "liveAction":
      if (
        id !== "new" ||
        confirm("Close this round and replace its invitations?")
      )
        save(id, {
          number: betaCurrent.round.number,
          places: +fv("places"),
          days: +fv("days"),
          targets: [0, 1, 2].map((i) => +fv("goal" + i)),
        });
      break;
    case "liveDrill":
      save("drill", { number: betaCurrent.round.number, ref: id });
      break;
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
    case "saveModes": {
      const input = $("#bOTP"),
        code = input.value.replace(/\s/g, "");
      const msg = $("#modeFeedback");
      if (!/^\d{6}$/.test(code)) {
        msg.textContent =
          "Enter the fresh six-digit code from your authenticator app.";
        input.focus();
        return true;
      }
      if (!ready) return true;
      input.value = code;
      msg.textContent = "Saving…";
      $('[data-a="saveModes"]').disabled = true;
      save(
        "modes",
        Object.fromEntries(
          Object.keys(modesBeta).map((k) => [k, !$("#available" + k).checked]),
        ),
      );
      break;
    }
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
    case "Launch Readiness":
      return (
        "<h3>Launch Readiness</h3><p>All testing rounds · Financial checks and critical reports cover the entire site. Refresh to recalculate. No controls here enable payments.</p>" +
        btn("betaPage:0", "Refresh") +
        frows(
          m.checks,
          (x) =>
            '<div class="gate" data-status="' +
            esc(x.status) +
            '"><b>' +
            esc(x.label) +
            "</b><strong>" +
            esc(x.status) +
            "</strong><span>" +
            esc(x.detail) +
            "</span></div>",
        )
      );
    case "Activity Trends":
      return (
        "<h3>Activity · UTC</h3>" +
        statsFields(m.summary) +
        "<p>Returning players visited on two or more days in 30 days. Mobile share counts player-days. Session length uses closed connections since this update.</p>" +
        weekBars("Daily players", m.daily) +
        weekBars("New beta players", m.joined) +
        weekBars("Matches", m.games) +
        "<h3>Last 30 days · modes</h3>" +
        m.modes.map(statsFields).join("") +
        "<h3>Most frequent entries</h3>" +
        m.entries.map(statsFields).join("") +
        "<h3>Test revenue · including draws</h3>" +
        m.revenue
          .map(
            (x) => statsFields(x.summary) + weekBars(x.currency, x.dailyValues),
          )
          .join("")
      );
    case "Fair Play Review":
      return (
        "<h3>Repeated one-sided outcomes</h3><p>Last 24 hours · At least five decisive credit matches per pair and currency, with one player winning 90% or more. Review context in Players and Audit Logs. This is not proof of abuse. No automatic sanctions.</p>" +
        (m.pairs.length
          ? frows(m.pairs, (x) =>
              statsFields({
                ...x,
                entriesPerPlayer: (x.entriesPerPlayer / 100).toFixed(2),
              }),
            )
          : "No patterns to review.")
      );
    case "Live Testing":
      return livePanel(m, otp);
    case "Snake Speed": {
      const labels = {
        Easy: "Single Player · Easy",
        Normal: "Single Player · Normal",
        Hard: "Single Player · Hard",
        free: "Free Duel",
        paid: "Cash Duel",
        timed: "Cash Sprint",
        practice: "Practice vs Bot",
      };
      return (
        '<p>Changes apply to new games only. 1.00x is the original starting speed. Each fruit adds a percentage of your starting speed.</p><form id="speedForm" method="dialog">' +
        Object.entries(labels)
          .map(([key, name]) => {
            const limit = m.bases[key] / 50;
            return (
              "<fieldset><legend>" +
              name +
              " · up to " +
              limit +
              "x</legend>" +
              [
                ["start", "Start (x)"],
                ["growth", "Per fruit (%)"],
                ["max", "Max (x)"],
              ]
                .map(
                  ([attr, label]) =>
                    `<label>${label}<input required type="number" step="0.01" name="${key + attr}" min="${attr === "growth" ? 0 : 0.25}" max="${attr === "growth" ? 100 : limit}" value="${m.profiles[key][attr]}"></label>`,
                )
                .join("") +
              "</fieldset>"
            );
          })
          .join("") +
        '</form><label>Fresh authenticator code<input id="speedOTP" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label>' +
        btn("saveSpeed", "Save speeds", "lime") +
        '<p role="status" id="speedMessage">' +
        (m.speedSaved ? "Speeds saved for new games." : "") +
        "</p>"
      );
    }
    case "Game Modes":
      return (
        "<p>Checked modes allow new games unless globally paused. Cash Sprint also requires Cash Duel.</p>" +
        '<div class="availabilityGrid">' +
        Object.entries(modesBeta)
          .map(
            ([k, label]) =>
              '<label class="modeToggle"><input type="checkbox" id="available' +
              k +
              '" ' +
              (m.controls[k] ? "" : "checked") +
              "> " +
              label +
              "</label>",
          )
          .join("") +
        '</div><label class="modeAuth">Fresh authenticator code<input id="bOTP" type="text" autocomplete="one-time-code" inputmode="numeric" maxlength="8" placeholder="6-digit code" aria-describedby="modeHint"></label><p id="modeHint"></p><p id="modeFeedback" role="status">' +
        (m.changed ? "Availability saved." : "") +
        "</p>" +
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
        (m.critical
          ? '<p role="alert" class="urgent">' +
            m.critical +
            " unresolved critical reports</p>"
          : "<p>No unresolved critical reports</p>") +
        weekBars("Reports received", m.days) +
        frows(
          items,
          (x) =>
            esc(x.category + " · " + fdate(x.at) + " · " + x.id) +
            "<p>" +
            esc(x.text) +
            "</p>" +
            esc(x.match) +
            (x.similar
              ? "<p>" +
                x.similar +
                " other reports with matching category and text</p>"
              : "") +
            (x.results
              ? "<details><summary>Match and transactions</summary>" +
                x.results
                  .map((p) => statsFields({ ...p, reason: p.reason || "—" }))
                  .join("") +
                x.receipts
                  .map((p) =>
                    statsFields({ ...p, amount: (p.amount / 100).toFixed(2) }),
                  )
                  .join("") +
                "</details>"
              : "") +
            (x.history?.length
              ? "<details><summary>Change history</summary>" +
                x.history
                  .map((h) => statsFields({ ...h, at: fdate(h.at) }))
                  .join("") +
                "</details>"
              : "") +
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
        ) +
        nav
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
      "During live tests we record connection timing, disconnections, match outcomes and error categories for enrolled players. For support or privacy requests, use Support or email snakeduel1@gmail.com.",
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

let inviteReply;
function inviteNeeded() {
  return ["Private", "Invite Only"].includes(modeState.access);
}
function checkInvitation(code) {
  return new Promise((resolve) => {
    if (!ready || inviteReply) return resolve(false);
    const t = setTimeout(() => inviteReply?.(false), 6000);
    inviteReply = (ok) => {
      clearTimeout(t);
      inviteReply = null;
      resolve(ok);
    };
    send("inviteCheck", { code });
  });
}
let lostConnection = false;
function liveSignal(kind) {
  if (ready && ws?.readyState === 1 && account) send("diagnostic", { kind });
}
window.addEventListener(
  "error",
  (e) =>
    liveSignal(
      e.target !== window
        ? "resource"
        : busy === "result"
          ? "result"
          : busy === "game"
            ? "render"
            : "script",
    ),
  true,
);
window.addEventListener("unhandledrejection", () => liveSignal("script"));
window.addEventListener("offline", () => (lostConnection = true));
function livePanel(m, otp) {
  if (m.empty) return "<p>No hosted round is available.</p>";
  const r = m.round,
    s = m.summary,
    now = m.current === r.number,
    items = m.items.slice(0, 20),
    names = ["Cash Duel", "Free Duel", "Disconnect drills"];
  const all = [s, ...m.prior.filter((x) => x.round !== s.round)];
  const totals = ["credit", "free", "drills"].map((k) =>
    all.reduce((v, x) => v + x[k], 0),
  );
  const card = (body) =>
    '<div class="card" style="display:block;overflow-wrap:anywhere;margin:10px 0">' +
    body +
    "</div>";
  const line = (x) =>
    Object.entries(x)
      .map(
        ([k, v]) => esc(k.replace(/([A-Z])/g, " $1")) + " · " + esc(String(v)),
      )
      .join(" &nbsp; ");
  const date = (t) =>
    new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const player = (id) => esc(m.members.find((p) => p.id === id)?.name || id);
  betaRows = items.flatMap((x) =>
    x.players.map((p) => ({
      round: r.name,
      match: x.ref,
      time: date(x.at),
      mode: x.mode,
      status: x.status,
      winner: x.players[x.winner]?.id || "",
      reason: x.reason,
      delay: x.delay,
      alert: x.issue,
      drill: !!x.drill,
      ...p,
      ledger: JSON.stringify(x.lines || []),
    })),
  );
  return (
    "<h3>" +
    r.name +
    "</h3>" +
    date(r.start) +
    " – " +
    date(r.ended || r.end) +
    card(
      line(s) +
        "<p>" +
        s.registered +
        " / " +
        r.places +
        " admitted · " +
        m.members.map((p) => player(p.id)).join(", ") +
        "</p>" +
        names
          .map(
            (name, i) =>
              name +
              " · " +
              [s.credit, s.free, s.drills][i] +
              " / " +
              r.targets[i],
          )
          .join("<br>"),
    ) +
    card(
      "Baseline · " +
        r.baseline.users +
        " players · " +
        r.baseline.receipts +
        " receipts<br>" +
        r.baseline.balances
          .map((x) => x.c + " " + (x.total / 100).toFixed(2))
          .join(" · "),
    ) +
    (now
      ? card(
          "All rounds · Cash " +
            totals[0] +
            " / 500 · Free " +
            totals[1] +
            " / 100 · Drills " +
            totals[2] +
            " / 20",
        )
      : "") +
    btn("liveView:" + m.current, "Refresh current round") +
    (now
      ? card(
          "<h3>Private invitations</h3>Share one code per new player. Each code works once." +
            m.codes
              .map(
                (x, i) =>
                  "<p>" +
                  (x.users.length
                    ? "Used by " + player(x.users[0])
                    : x.disabled
                      ? "Disabled"
                      : '<code style="user-select:all">' +
                        esc(x.value) +
                        "</code> " +
                        btn("liveCopy:" + i, "Copy")) +
                  "</p>",
              )
              .join(""),
        ) +
        card(
          otp +
            "<p>Pausing stops new admissions and tracking for new matches. Existing players can keep playing.</p>" +
            btn(
              "liveAction:" + (r.paused ? "resume" : "pause"),
              r.paused ? "Resume" : "Pause",
            ) +
            names
              .map((n, i) => finField("goal" + i, n, r.targets[i], "number"))
              .join("") +
            btn("liveAction:targets", "Update targets") +
            fsSelect(
              "places",
              "Next round size",
              ["5", "10", "20", "50"],
              String([10, 20, 50].find((size) => size > r.places) || 50),
            ) +
            "<p>Suggested sequence · 5 → 10 → 20 → 50 new testers. Review results first. Starting another round expires unused codes. No automatic enrollment.</p>" +
            finField("days", "Days", 7, "number") +
            (s.status !== "Active"
              ? btn("liveAction:new", "Start next round")
              : ""),
        )
      : "") +
    "<h3>Previous rounds</h3>" +
    m.prior
      .map((x, i) =>
        card(line(x) + btn("liveView:" + (m.current - i - 1), "Review")),
      )
      .join("") +
    "<h3>Recent diagnostics</h3>" +
    (m.errors
      .map((x) =>
        card(
          date(x.at) +
            " · " +
            esc(x.kind) +
            " × " +
            x.count +
            " " +
            esc(x.ref || ""),
        ),
      )
      .join("") || "No events recorded.") +
    "<h3>Match details</h3>Latency, offline time and server delay in ms. Ledger amounts in minor units." +
    (items.length
      ? btn("betaCSV", "Export this page")
      : "Waiting for matches.") +
    items
      .map((x) =>
        card(
          date(x.at) +
            " · " +
            esc(x.mode) +
            " · " +
            esc(x.ref) +
            "<br>" +
            esc(x.status) +
            " · " +
            esc(x.reason) +
            " · Delay " +
            x.delay +
            (x.issue ? " · REVIEW SETTLEMENT" : "") +
            x.players
              .map(
                (p, i) =>
                  "<p>" +
                  player(p.id) +
                  (x.winner === i ? " · Winner" : "") +
                  "<br>" +
                  line({
                    start: p.start,
                    mean: p.mean,
                    max: p.max,
                    drops: p.drops,
                    returns: p.returns,
                    offline: p.offline,
                  }) +
                  "</p>",
              )
              .join("") +
            (x.lines || [])
              .map((y) => player(y.id) + " · " + esc(y.kind) + " " + y.amount)
              .join("<br>") +
            (now &&
            !x.private &&
            x.players.length === 2 &&
            x.players.some((p) => p.drops)
              ? btn(
                  "liveDrill:" + x.ref,
                  x.drill ? "Unmark drill" : "Mark as drill",
                )
              : ""),
        ),
      )
      .join("") +
    (m.page ? btn("livePage:" + (m.page - 1), "Previous") : "") +
    (m.items.length > 20 ? btn("livePage:" + (m.page + 1), "Next") : "")
  );
}

function weekBars(title, values) {
  const dates = Array.from({ length: 7 }, (_, i) =>
    new Date(Date.now() - (6 - i) * 86400000).toISOString().slice(0, 10),
  );
  const max = Math.max(1, ...dates.map((d) => Number(values[d] || 0)));
  return (
    '<section class="trend"><h4>' +
    esc(title) +
    " · 7 days</h4>" +
    dates
      .map(
        (d) =>
          "<div><time>" +
          d.slice(5) +
          '</time><progress value="' +
          Number(values[d] || 0) +
          '" max="' +
          max +
          '"></progress><b>' +
          esc(values[d] ?? 0) +
          "</b></div>",
      )
      .join("") +
    "</section>"
  );
}
