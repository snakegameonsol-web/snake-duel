"use strict";
const finTabs = [
  "Financial Dashboard",
  "Deposits",
  "Withdrawals",
  "KYC Management",
  "Fraud Detection",
  "Financial Reports",
  "Reconciliation",
  "Country Restrictions",
  "Payment Settings",
  "Responsible Play",
  "Audit Logs",
];
const fv = (id) => $("#" + id)?.value,
  fc = (id) => Math.round(Number(fv(id)) * 100),
  fsend = (op, x = {}) => send("finance", { op, ...x });
const finField = (id, label, value = "", type = "text") =>
  "<label>" +
  label +
  '<input id="' +
  id +
  '" type="' +
  type +
  '" value="' +
  esc(value) +
  '"></label>';
const fsSelect = (id, label, items, val) =>
  "<label>" +
  label +
  '<select id="' +
  id +
  '">' +
  items
    .map(
      (x) =>
        "<option " + (val === x ? "selected" : "") + ">" + esc(x) + "</option>",
    )
    .join("") +
  "</select></label>";
const frows = (arr, fn) =>
  arr.map((x) => '<section class="frow">' + fn(x) + "</section>").join("") ||
  "<p>No records yet.</p>";
const fdate = (t) => new Date(t).toLocaleString(),
  fstatus = [
    "Verified",
    "Pending",
    "Rejected",
    "Additional Information Required",
  ],
  limitLabels = {
    deposit0: "Daily deposit",
    deposit1: "Weekly deposit",
    deposit2: "Monthly deposit",
    loss0: "Daily loss",
    loss1: "Weekly loss",
    loss2: "Monthly loss",
    entry: "Per entry",
  };
let finPage = "Overview",
  finCurrency = "USD",
  filtered = [],
  pendingChange;
function finReceive(m) {
  if (m.type === "foodAudit") {
    if ($("#foodAudit"))
      $("#foodAudit").innerHTML = frows(m.rows, (x) =>
        esc(
          fdate(x.at) +
            " · (" +
            x.food.x +
            ", " +
            x.food.y +
            ") · Distances " +
            x.distances.join(" / ") +
            " · Choices " +
            x.candidates,
        ),
      );
    return true;
  }
  if (m.type === "factor") {
    modal(
      "Two-step verification",
      m.stage === "locked"
        ? esc(m.message) + btn("logout", "Sign out")
        : (m.qr
            ? '<p>Scan with your authenticator. Keep this key private.</p><img alt="Setup QR" src="' +
              esc(m.qr) +
              '"><p id="setupSecret">' +
              esc(m.secret) +
              "</p>"
            : "<p>Enter an authenticator or recovery code.</p>") +
            finField("otp", "Verification code") +
            primary("confirmOTP", "Verify") +
            btn("logout", "Sign out"),
    );
    return true;
  }
  if (m.type === "verified") {
    if (m.codes)
      modal(
        "Save recovery codes",
        '<p>Keep these offline. Each code works once.</p><div id="codes">' +
          m.codes.map(esc).join("<br>") +
          "</div>" +
          btn("close", "Saved", "lime"),
      );
    else if ($("#otp")) dialog.close();
    return true;
  }
  if (m.type === "stepped") {
    const x = pendingChange;
    pendingChange = null;
    if (x)
      auth.updateUser(x).then(({ error }) => {
        if (!error) dialog.close();
        notify(
          error?.message ||
            "Request accepted. Check your email for confirmation.",
        );
      });
    return true;
  }
  if (m.type === "backup") {
    finDownload(
      Uint8Array.from(atob(m.body), (c) => c.charCodeAt(0)),
      "duel-" + Date.now() + ".enc",
    );
    return true;
  }
  if (m.type === "error") pendingChange = null;
  return false;
}
function finDownload(bytes, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function orderLine(x, manager = false) {
  const move = (s) => btn("move" + s + ":" + x.ref + "," + x.id, s);
  return (
    "<b>" +
    esc(x.kind + " · " + x.c + " " + money(x.n) + " · " + x.state) +
    "</b><p>" +
    esc(x.method + " · " + fdate(x.at)) +
    "<br>" +
    esc(x.ref) +
    (manager ? " · " + esc(x.id) : "") +
    "</p>" +
    (manager
      ? x.kind === "Withdraw" && x.state === "Pending"
        ? move("Completed") + move("Rejected")
        : x.kind === "Deposit" && x.state === "Completed"
          ? move("Refunded")
          : ""
      : x.state === "Pending"
        ? (x.kind === "Deposit" ? move("Processing") : "") + move("Cancelled")
        : x.state === "Processing"
          ? move("Completed") + move("Failed") + move("Cancelled")
          : "")
  );
}
function walletUI() {
  const f = data.finance,
    k = f.kyc,
    l = f.limits,
    s = f.security;
  const currencies = f.wallets.map((x) => x.c);
  let html =
    '<div id="balances"><small>SIMULATION ONLY · NO CASH VALUE</small><p>' +
    balance() +
    "</p>" +
    ["Overview", "History", "Identity", "Limits", "Security"]
      .map((t) => btn("fin:" + t, t, t === finPage ? "lime" : ""))
      .join("") +
    "</div>";
  if (finPage === "Overview")
    html +=
      frows(
        f.wallets,
        (x) =>
          "<b>" +
          x.c +
          " · Total " +
          money(x.available + x.locked + x.pending) +
          "</b><p>Available " +
          money(x.available) +
          " · In play " +
          money(x.locked) +
          " · Pending withdrawal " +
          money(x.pending) +
          " · Net play " +
          money(x.net) +
          "</p>",
      ) +
      "<h3>Test payments</h3><p>" +
      (f.paused ? "Payments paused. " : "") +
      "Minimum " +
      money(data.settings.minimum) +
      " · Entry cap " +
      money(f.cap) +
      " · " +
      esc(k.status) +
      "</p>" +
      (k.status !== "Verified"
        ? btn("fin:Identity", "Simulate verification")
        : "") +
      currency +
      amount +
      fsSelect("method", "Simulated method", f.enabled) +
      finField("otpWithdraw", "Authenticator code for withdrawals") +
      btn("Deposit", "Test deposit", "lime") +
      btn("Withdraw", "Test withdrawal") +
      "<p>Choose the next test status below. Withdrawals require admin review.</p>" +
      frows(f.orders, (x) => orderLine(x));
  if (finPage === "History")
    html +=
      fsSelect("fcurrency", "Currency", ["All", ...currencies]) +
      finField("fday", "UTC date", "", "date") +
      finField("fsearch", "Search receipts") +
      btn("fcsv", "Download CSV") +
      '<div id="receipts"></div>';
  if (finPage === "Identity")
    html +=
      "<h3 " +
      (k.status === "Verified" ? 'id="verified"' : "") +
      ">" +
      esc(k.status) +
      "</h3><p>Use fictional details only. No documents. Network region · " +
      esc(f.ip) +
      "</p>" +
      finField(
        "country",
        "Test country code",
        k.country || (f.ip === "ZZ" ? "GB" : f.ip),
      ) +
      finField("age", "Test age", k.age || 21, "number") +
      fsSelect("result", "Simulated outcome", fstatus) +
      primary("simulate", "Run simulation");
  if (finPage === "Limits")
    html +=
      "<p>UTC periods · Weeks start Monday. Zero disables a limit.</p>" +
      fsSelect("lc", "Currency", currencies, finCurrency) +
      Object.entries(limitLabels)
        .map(([key, label]) =>
          finField(key, label, (l[finCurrency]?.[key] || 0) / 100, "number"),
        )
        .join("") +
      finField(
        "minutes",
        "Minutes from first paid entry per 24 hours",
        l.minutes,
        "number",
      ) +
      finField(
        "reminder",
        "Reminder interval in minutes",
        l.reminder,
        "number",
      ) +
      primary("saveLimits", "Save limits") +
      "<h3>Break or self-exclusion</h3><p>" +
      (l.until > Date.now()
        ? "Paused until " + fdate(l.until)
        : "Stops deposits and test-credit play. You can still withdraw.") +
      "</p>" +
      fsSelect("hours", "Duration in hours", [1, 24, 168, 720, 4320, 8760]) +
      btn("pausePlay", "Start break");
  if (finPage === "Security")
    html +=
      "<h3>Authenticator · " +
      (s.enrolled ? "Enabled" : "Off") +
      "</h3>" +
      (!s.enrolled
        ? btn("enableOTP", "Set up authenticator", "lime")
        : finField("fresh", "Fresh authenticator code") +
          finField("newPass", "New password", "", "password") +
          btn("changePass", "Change password") +
          finField("newEmail", "New email", "", "email") +
          btn("changeEmail", "Request email change")) +
      "<h3>Sessions</h3>" +
      btn("revokeAll", "Sign out everywhere") +
      frows(
        s.sessions,
        (x) =>
          esc(x.agent + " · " + x.country + " · " + fdate(x.at)) +
          (x.sid === f.sid
            ? " · This device"
            : btn("revoke:" + x.sid, "Revoke")),
      ) +
      "<h3>Login history</h3>" +
      frows(s.history, (x) =>
        esc(x.agent + " · " + x.country + " · " + fdate(x.at)),
      );
  modal("Wallet · " + finPage, html);
  if ($("#lc"))
    $("#lc").onchange = () => {
      finCurrency = fv("lc");
      walletUI();
    };
  if ($("#receipts")) {
    const filter = () => {
      filtered = f.history.filter(
        (x) =>
          (fv("fcurrency") === "All" || fv("fcurrency") === x.c) &&
          x.at.startsWith(fv("fday")) &&
          JSON.stringify(x).toLowerCase().includes(fv("fsearch").toLowerCase()),
      );
      $("#receipts").innerHTML = frows(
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
      );
    };
    for (const id of ["fcurrency", "fday", "fsearch"])
      $("#" + id).oninput = filter;
    filter();
  }
}
function financePanels() {
  if (!finTabs.includes(adminPage)) return {};
  const f = data.finance,
    m = f.manager,
    p = m.policy;
  const methods = f.methods
    .map(
      (v, i) =>
        '<label><input type="checkbox" id="pay' +
        i +
        '" ' +
        (p.methods.includes(v) ? "checked" : "") +
        "> " +
        esc(v) +
        "</label>",
    )
    .join("");
  let h = "";
  switch (adminPage) {
    case "Deposits":
    case "Withdrawals":
      h = frows(
        m.orders.filter(
          (x) => x.kind === (adminPage === "Deposits" ? "Deposit" : "Withdraw"),
        ),
        (x) => orderLine(x, true),
      );
      break;
    case "KYC Management":
      h =
        fsSelect("result", "Review outcome", fstatus) +
        frows(
          m.accounts,
          (x) =>
            esc(
              x.name +
                " · " +
                x.identity.status +
                " · " +
                x.identity.country +
                " · Age " +
                x.identity.age,
            ) +
            (x.identity.country ? btn("review:" + x.id, "Apply outcome") : ""),
        );
      break;
    case "Responsible Play":
      h = frows(m.accounts, (x) =>
        esc(x.name + " · " + JSON.stringify(x.limits)),
      );
      break;
    case "Fraud Detection":
    case "Audit Logs":
      h = frows(
        m.audit.filter(
          (x) => adminPage === "Audit Logs" || x.action.startsWith("Risk"),
        ),
        (x) =>
          esc(fdate(x.at) + " · " + x.action + " · " + x.id + " · " + x.detail),
      );
      break;
    case "Country Restrictions":
      h =
        finField("country", "Country code", "GB") +
        finField("age", "Minimum age", 18, "number") +
        fsSelect("regionMode", "Access", [
          "Full Access",
          "Free Play Only",
          "Restricted",
        ]) +
        methods +
        btn("saveRegion", "Save country") +
        frows(Object.entries(p.countries), ([c, x]) =>
          esc(
            c + " · " + x.mode + " · " + x.age + "+ · " + x.methods?.join(", "),
          ),
        );
      break;
    case "Payment Settings":
      h =
        methods +
        finField("cap", "Maximum entry", p.cap / 100, "number") +
        '<label><input id="paused" type="checkbox" ' +
        (p.paused ? "checked" : "") +
        "> Pause test payments and paid entries</label>" +
        btn("savePolicy", "Save policy");
      break;
    default:
      h = frows(
        m.overview,
        (x) =>
          "<b>" +
          x.c +
          (x.difference || x.broken ? " · REVIEW REQUIRED" : " · Balanced") +
          "</b><p>" +
          Object.entries(x)
            .slice(1)
            .map(([k, v]) => esc(k) + " · " + (k === "broken" ? v : money(v)))
            .join("<br>") +
          "</p>",
      );
      if (adminPage === "Reconciliation")
        h +=
          "<h3>Adjustment receipt</h3>" +
          finField("target", "Player ID") +
          currency +
          finField("delta", "Signed amount", 0, "number") +
          finField("reason", "Reason") +
          btn("adjust", "Post correction");
      if (adminPage === "Audit Logs")
        h =
          finField("foodRef", "Paid match ID") +
          btn("foodLog", "Review food placement") +
          '<div id="foodAudit"></div>' +
          h;
      if (adminPage === "Financial Reports")
        h += btn("reportCSV", "Export totals");
      if (adminPage === "Financial Dashboard")
        h +=
          "<h3>Encrypted backup</h3>" +
          finField(
            "phrase",
            "New backup password (16+ characters)",
            "",
            "password",
          ) +
          finField("fresh", "Fresh authenticator code") +
          btn("backup", "Download backup");
  }
  return { [adminPage]: h };
}
function finClick(a, id) {
  const methods = () =>
    data.finance.methods.filter((_, i) => $("#pay" + i).checked);
  if (a.startsWith("move")) {
    const [ref, target] = id.split(",");
    fsend("move", { ref, target, state: a.slice(4) });
    return true;
  }
  switch (a) {
    case "wallet":
      finPage = "Overview";
      return false;
    case "fin":
      finPage = id;
      walletUI();
      break;
    case "confirmOTP":
      if (ready) fsend("enroll", { code: fv("otp") });
      else ws.send(JSON.stringify({ type: "factor", code: fv("otp") }));
      break;
    case "enableOTP":
      fsend("setup");
      break;
    case "revoke":
      fsend("revoke", { sid: id });
      break;
    case "revokeAll":
      fsend("revoke");
      auth.signOut({ scope: "global" }).then(({ error }) => {
        dialog.close();
        if (error) notify(error.message);
      });
      break;
    case "changePass":
    case "changeEmail":
      pendingChange =
        a === "changePass"
          ? { password: fv("newPass") }
          : { email: fv("newEmail") };
      fsend("step", { code: fv("fresh") });
      break;
    case "simulate":
      fsend("identity", {
        age: +fv("age"),
        country: fv("country").trim().toUpperCase(),
        result: fv("result"),
      });
      break;
    case "Deposit":
    case "Withdraw":
      document
        .querySelectorAll("[data-a=Deposit],[data-a=Withdraw]")
        .forEach((b) => (b.disabled = true));
      fsend("order", {
        kind: a,
        n: fc("amount"),
        c: fv("currency"),
        ref: crypto.randomUUID(),
        method: fv("method"),
        code: fv("otpWithdraw"),
      });
      break;
    case "saveLimits":
      fsend("limits", {
        c: finCurrency,
        minutes: +fv("minutes"),
        reminder: +fv("reminder"),
        values: Object.fromEntries(
          Object.keys(limitLabels).map((k) => [k, fc(k)]),
        ),
      });
      break;
    case "pausePlay":
      if (confirm("This pause cannot be shortened. Continue?"))
        fsend("pause", { hours: +fv("hours") });
      break;
    case "saveRegion":
      fsend("region", {
        country: fv("country").toUpperCase(),
        mode: fv("regionMode"),
        age: +fv("age"),
        methods: methods(),
      });
      break;
    case "savePolicy":
      fsend("policy", {
        paused: $("#paused").checked,
        cap: fc("cap"),
        methods: methods(),
      });
      break;
    case "review":
      fsend("review", { target: id, result: fv("result") });
      break;
    case "adjust":
      fsend("correct", {
        target: fv("target"),
        reason: fv("reason"),
        c: fv("currency"),
        n: fc("delta"),
      });
      break;
    case "foodLog":
      fsend("food", { ref: fv("foodRef") });
      break;
    case "backup":
      fsend("backup", { code: fv("fresh"), phrase: fv("phrase") });
      $("#phrase").value = "";
      break;
    case "fcsv":
    case "reportCSV": {
      const rows = a === "fcsv" ? filtered : data.finance.manager.overview;
      if (!rows.length) return true;
      const keys = Object.keys(rows[0]);
      finDownload(
        [keys, ...rows.map((x) => keys.map((k) => x[k]))]
          .map((r) =>
            r
              .map((x) =>
                JSON.stringify(
                  typeof x === "string"
                    ? x.replace(/^([=+@-])/, "'$1").replaceAll('"', '""')
                    : x,
                ),
              )
              .join(","),
          )
          .join("\r\n"),
        "duel-cents.csv",
      );
      break;
    }
    default:
      return false;
  }
  return true;
}
