"use strict";
const { randomUUID } = require("node:crypto");
const currencies = ["USD", "EUR", "GBP"];
const methods = ["Test debit card", "Test bank transfer", "Test e-wallet"];
const periods = ["Daily", "Weekly", "Monthly"];
function starts() {
  const d = new Date(),
    iso = (t) => new Date(t).toISOString().slice(0, 10);
  return [
    iso(d),
    iso(+d - ((d.getUTCDay() + 6) % 7) * 86400000),
    iso(d).slice(0, 7) + "-01",
  ];
}
module.exports = ({
  all,
  run,
  check,
  user,
  admin,
  settings,
  log,
  atomic,
  post,
  club,
}) => {
  const get = (id, k, f = null) =>
    JSON.parse(
      all(
        "select body from community where owner=? and slot=?",
        id,
        "6:" + k,
      )[0]?.body || "null",
    ) ?? f;
  const put = (id, k, x) =>
    run(
      "insert into community values(?,?,?) on conflict(owner,slot) do update set body=excluded.body",
      id,
      "6:" + k,
      JSON.stringify(x),
    );
  const list = (prefix, id) =>
    all(
      "select body from community where slot glob ?" +
        (id ? " and owner=?" : "") +
        " order by rowid desc",
      "6:" + prefix + "*",
      ...(id ? [id] : []),
    ).map((r) => JSON.parse(r.body));
  const audit = (id, action, detail) => {
    const ref = randomUUID();
    put("!", "audit:" + ref, { id, action, detail, at: Date.now(), ref });
    log(id, action, detail);
  };
  const balance = (id, c) =>
    all(
      "select coalesce(sum(amount),0) n from ledger where id=? and currency=?",
      id,
      c,
    )[0].n;
  const journal = (rid, id, c, n, kind, ref, before, at) => {
    const contra =
      {
        Deposit: "clearing",
        Withdraw: "clearing",
        "Deposit refund": "clearing",
        "Withdrawal reserved": "pending",
        "Withdrawal returned": "pending",
        "Beta gift": "promotions",
        Correction: "adjustments",
      }[kind] || "escrow";
    const row = {
      rid,
      id,
      c,
      n,
      kind,
      ref,
      at,
      before,
      after: before + n,
      contra,
      opposite: -n,
    };
    run(
      "insert into community values(?,?,?)",
      id,
      "6:journal:" + rid,
      JSON.stringify(row),
    );
  };
  function bootstrap() {
    if (get("!", "initialized")) return;
    const sums = new Map();
    for (const x of all("select rowid rid,* from ledger order by rowid")) {
      const k = x.id + ":" + x.currency,
        before = sums.get(k) || 0;
      journal(x.rid, x.id, x.currency, x.amount, x.kind, x.ref, before, x.at);
      sums.set(k, before + x.amount);
    }
    put("!", "initialized", true);
  }
  function controls() {
    return get("!", "controls", {});
  }
  const policy = () =>
    get("!", "policy", { countries: {}, methods, paused: false, cap: 10000 });
  const limits = (id) =>
    get(id, "limits", { until: 0, minutes: 0, reminder: 30 });
  const kyc = (id) =>
    get(id, "kyc", { status: "Unverified", country: "", age: 0 });
  const access = (country) =>
    policy().countries[country] || { mode: "Full Access", age: 18 };
  function allowed(id, ip) {
    return policy().methods.filter((m) =>
      [ip, kyc(id).country].every(
        (c) => !access(c).methods || access(c).methods.includes(m),
      ),
    );
  }
  function eligibility(id, ip, withdraw = false) {
    const k = kyc(id),
      p = policy();
    check(!p.paused, "Test payments are paused.");
    check(
      k.status === "Verified" &&
        k.age >= Math.max(18, access(k.country).age, access(ip).age),
      "Complete the age and identity simulation first.",
    );
    check(
      [ip, k.country].every((c) => access(c).mode === "Full Access"),
      "Test credits are unavailable in this region.",
    );
    if (!withdraw)
      check(
        limits(id).until <= Date.now(),
        "Test play is paused for this account.",
      );
  }
  function totals(id, c, start = "") {
    const rows = all(
      "select kind,sum(amount) n from ledger where id=? and currency=? and at>=? group by kind",
      id,
      c,
      start,
    );
    const sum = (...types) =>
      rows.filter((x) => types.includes(x.kind)).reduce((s, x) => s + x.n, 0);
    const locked = all(
      "select coalesce(sum(n),0) n from holds where c=? and (a=? or b=?)",
      c,
      id,
      id,
    )[0].n;
    const pending = list("order:", id)
      .filter(
        (x) => x.c === c && x.kind === "Withdraw" && x.state === "Pending",
      )
      .reduce((n, x) => n + x.n, 0);
    return {
      c,
      available: balance(id, c),
      locked,
      pending,
      deposits: sum("Deposit"),
      net: sum("Entry", "Prize", "Refund", "Server restart") + locked,
    };
  }
  function canPlay(p, c, n) {
    const id = p.accountId,
      l = limits(id);
    check(!controls().paid && !controls().all, "New paid matches are paused.");
    eligibility(id, p.country);
    check(
      !(p.unstableUntil > Date.now()) &&
        Date.now() - (p.measuredAt ?? p.lastSeen) < 5000 &&
        Number.isFinite(p.rtt) &&
        p.rtt <= 250 &&
        Date.now() - p.lastSeen < 5000,
      "Wait for a stable connection with ping below 251 ms.",
    );
    check(
      n >= settings().entry &&
        n <=
          Math.min(settings().maximum, policy().cap, l[c]?.entry || Infinity),
      "Entry outside your limits.",
    );
    check(
      !l.minutes ||
        Date.now() - get(id, "playStart", Date.now()) >= 86400000 ||
        Date.now() - get(id, "playStart", Date.now()) < l.minutes * 60000,
      "Session limit reached. Take a break.",
    );
    starts().forEach((since, i) => {
      const max = l[c]?.["loss" + i];
      if (max)
        check(
          n - totals(id, c, since).net <= max,
          periods[i] + " loss limit reached.",
        );
    });
  }
  function depositAllowed(id, c, n, ip) {
    eligibility(id, ip);
    const cap = get("!", "beta", {}).daily ?? 50000;
    check(
      all(
        "select coalesce(sum(amount),0) n from ledger where id=? and currency=? and kind in ('Deposit','Beta gift') and at>=date('now')",
        id,
        c,
      )[0].n +
        n <=
        cap,
      "Daily test credit limit reached.",
    );
    starts().forEach((since, i) => {
      const max = limits(id)[c]?.["deposit" + i];
      if (max)
        check(
          totals(id, c, since).deposits + n <= max,
          periods[i] + " deposit limit reached.",
        );
    });
  }
  function order(id, m, ip) {
    const { kind, c, n, method, ref } = m;
    check(
      !controls()[kind === "Deposit" ? "deposit" : "withdraw"],
      "This operation is paused.",
    );
    check(
      currencies.includes(c) &&
        ["Deposit", "Withdraw"].includes(kind) &&
        Number.isSafeInteger(n) &&
        n >= settings().minimum &&
        n <= settings().maximum,
      "Check amount and currency.",
    );
    check(
      typeof ref === "string" &&
        /^[a-f0-9-]{36}$/.test(ref) &&
        allowed(id, ip).includes(method),
    );
    const prior = get(id, "order:" + ref);
    if (prior) {
      check(prior.n === n && prior.kind === kind && prior.c === c);
      return;
    }
    const x = {
      ip,
      id,
      kind,
      c,
      n,
      method,
      ref,
      state: "Pending",
      at: Date.now(),
    };
    if (kind === "Deposit") depositAllowed(id, c, n, ip);
    else {
      eligibility(id, ip, true);
      post(id, c, -n, "Withdrawal reserved", ref);
    }
    put(id, "order:" + ref, x);
    audit(id, kind + " requested", ref);
    if (
      n >= 100000 ||
      list("order:", id).filter((r) => r.at > Date.now() - 60000).length >= 5
    )
      audit(id, "Risk · large or frequent requests", ref);
  }
  function transition(id, m, ip) {
    const target = m.target || id;
    check(target === id || admin(id));
    const x = get(target, "order:" + m.ref);
    check(x, "Request unavailable.");
    const { state, kind, c, n, ref } = x,
      next = m.state;
    if (state === next) return;
    if (["Processing", "Completed"].includes(next))
      check(
        !controls()[kind === "Deposit" ? "deposit" : "withdraw"],
        "This operation is paused.",
      );
    if (kind === "Deposit") {
      check(target === id || next === "Refunded");
      check(
        {
          Pending: ["Processing", "Cancelled"],
          Processing: ["Completed", "Failed", "Cancelled"],
          Completed: ["Refunded"],
        }[state]?.includes(next),
        "Invalid deposit state.",
      );
      if (next === "Completed") {
        depositAllowed(target, c, n, ip);
        check(allowed(id, ip).includes(x.method));
        post(target, c, n, "Deposit", ref);
      }
      if (next === "Refunded") {
        check(admin(id));
        post(target, c, -n, "Deposit refund", ref);
      }
    } else {
      check(
        state === "Pending" &&
          ["Completed", "Rejected", "Cancelled"].includes(next),
        "Already reviewed.",
      );
      if (next === "Cancelled") check(id === target);
      else check(admin(id), "Admin review required.");
      if (next === "Completed") {
        eligibility(target, x.ip, true);
        check(allowed(target, x.ip).includes(x.method));
        put(target, "paid:" + ref, {
          ref,
          c,
          n,
          account: "pending",
          contra: "clearing",
          opposite: -n,
          at: Date.now(),
        });
      } else post(target, c, n, "Withdrawal returned", ref);
    }
    x.state = next;
    x.updated = Date.now();
    put(target, "order:" + ref, x);
    audit(id, kind + " · " + next, ref);
    club.notify(
      target,
      kind + " · " + next + " · " + c + " " + (n / 100).toFixed(2),
    );
  }
  function overview() {
    const orders = list("order:"),
      entries = list("journal:"),
      paid = list("paid:");
    return currencies.map((c) => {
      const rows = entries.filter((x) => x.c === c),
        sum = (fn) => rows.reduce((s, x) => s + (fn(x) ? x.n : 0), 0);
      const deposits = sum((x) =>
          ["Deposit", "Deposit refund"].includes(x.kind),
        ),
        withdrawals =
          paid.filter((x) => x.c === c).reduce((n, x) => n + x.n, 0) -
          sum((x) => x.kind === "Withdraw");
      const pending = orders
        .filter(
          (x) => x.kind === "Withdraw" && x.c === c && x.state === "Pending",
        )
        .reduce((s, x) => s + x.n, 0);
      const locked = all(
        "select coalesce(sum(2*n),0) n from holds where c=?",
        c,
      )[0].n;
      const players = all(
        "select coalesce(sum(amount),0) n from ledger where currency=? and id!='house'",
        c,
      )[0].n;
      const commission = sum((x) => x.kind === "Commission"),
        draws = sum((x) => x.kind === "Draw"),
        adjustments = sum((x) => x.kind === "Correction"),
        gifts = sum((x) => x.kind === "Beta gift");
      const difference =
        deposits +
        adjustments +
        gifts -
        withdrawals -
        locked -
        pending -
        players -
        commission -
        draws;
      const ledger = new Map(
          all("select rowid rid,* from ledger where currency=?", c).map((v) => [
            v.rid,
            v,
          ]),
        ),
        running = new Map();
      let unmatched = 0;
      for (const x of [...rows].reverse()) {
        const v = ledger.get(x.rid),
          prior = running.get(x.id) || 0;
        if (
          !v ||
          v.id !== x.id ||
          v.kind !== x.kind ||
          v.ref !== x.ref ||
          v.amount !== x.n ||
          prior !== x.before
        )
          unmatched++;
        running.set(x.id, prior + x.n);
      }
      const broken =
        unmatched +
        rows.filter((x) => x.n + x.opposite !== 0 || x.before + x.n !== x.after)
          .length +
        Math.abs(
          rows.length -
            all("select count(*) n from ledger where currency=?", c)[0].n,
        );
      return {
        c,
        deposits,
        withdrawals,
        players,
        pending,
        locked,
        commission,
        draws,
        adjustments,
        gifts,
        difference,
        broken,
      };
    });
  }

  const security = require("./security")({
    get,
    put,
    check,
    audit,
    club,
    admin,
  });
  const states = [
    "Pending",
    "Verified",
    "Rejected",
    "Additional Information Required",
  ];
  const country = (v) => typeof v === "string" && /^[A-Z]{2}$/.test(v);
  function operate(client, m) {
    const id = client.accountId,
      ip = client.country;
    check(user(id) && !user(id).blocked);
    if (m.op === "order" && m.kind === "Withdraw") {
      check(
        security.summary(id).enrolled,
        "Enable two-step verification first.",
      );
      security.validate(client, m.code);
    }
    atomic(() => {
      const p = policy();
      if (m.op === "order") return order(id, m, ip);
      if (m.op === "move") return transition(id, m, ip);
      if (m.op === "identity") {
        check(
          country(m.country) &&
            Number.isInteger(m.age) &&
            m.age >= 1 &&
            m.age <= 110 &&
            states.includes(m.result),
        );
        const k = {
          country: m.country,
          age: m.age,
          status:
            m.age >= Math.max(18, access(m.country).age)
              ? m.result
              : "Rejected",
          ip,
        };
        put(id, "kyc", k);
        if (ip !== "ZZ" && m.country !== ip)
          audit(id, "Risk · country mismatch", ip + " / " + m.country);
        audit(id, "Identity simulation", k.status);
        return;
      }
      if (m.op === "limits") {
        check(currencies.includes(m.c));
        const l = limits(id),
          values = {};
        for (const k of [
          "deposit0",
          "deposit1",
          "deposit2",
          "loss0",
          "loss1",
          "loss2",
          "entry",
        ]) {
          const n = m.values?.[k];
          check(Number.isInteger(n) && n >= 0 && n <= 100000000);
          values[k] = n;
        }
        for (const n of [m.minutes, m.reminder])
          check(Number.isInteger(n) && n >= 0 && n <= 1440);
        check(
          !l.minutes ||
            !get(id, "playStart") ||
            Date.now() - get(id, "playStart") >= 86400000 ||
            (m.minutes > 0 && m.minutes <= l.minutes),
          "Session limits can only be tightened today.",
        );
        l[m.c] = values;
        l.minutes = m.minutes;
        l.reminder = m.reminder;
        put(id, "limits", l);
        audit(id, "Play limits updated", m.c);
        return;
      }
      if (m.op === "pause") {
        check([1, 24, 168, 720, 4320, 8760].includes(m.hours));
        const l = limits(id);
        l.until = Math.max(l.until, Date.now() + m.hours * 3600000);
        put(id, "limits", l);
        audit(id, "Play suspended until", new Date(l.until).toISOString());
        return;
      }
      check(admin(id), "Administrator access required.");
      if (m.op === "review") {
        check(user(m.target) && states.includes(m.result));
        const k = kyc(m.target);
        check(k.country && k.age >= access(k.country).age);
        k.status = m.result;
        put(m.target, "kyc", k);
        club.notify(m.target, "Test verification · " + k.status);
        audit(id, "KYC review", m.target + " " + k.status);
      } else if (m.op === "region") {
        check(
          country(m.country) &&
            ["Full Access", "Free Play Only", "Restricted"].includes(m.mode) &&
            Number.isInteger(m.age) &&
            m.age >= 18 &&
            m.age <= 100,
        );
        p.countries[m.country] = {
          mode: m.mode,
          age: m.age,
          methods: methods.filter(
            (v) => Array.isArray(m.methods) && m.methods.includes(v),
          ),
        };
        put("!", "policy", p);
        audit(id, "Region policy", m.country + " " + m.mode + " " + m.age);
      } else if (m.op === "policy") {
        check(
          Array.isArray(m.methods) &&
            Number.isSafeInteger(m.cap) &&
            m.cap >= settings().entry &&
            m.cap <= 100000000 &&
            typeof m.paused === "boolean",
        );
        p.methods = methods.filter((x) => m.methods.includes(x));
        p.cap = m.cap;
        p.paused = m.paused;
        put("!", "policy", p);
        audit(
          id,
          "Payment simulation policy",
          JSON.stringify([p.cap, p.paused, p.methods]),
        );
      } else if (m.op === "correct") {
        check(
          user(m.target) &&
            currencies.includes(m.c) &&
            Number.isSafeInteger(m.n) &&
            m.n !== 0 &&
            Math.abs(m.n) <= 100000000 &&
            typeof m.reason === "string" &&
            m.reason.trim() &&
            m.reason.length <= 150,
        );
        const ref = randomUUID();
        post(m.target, m.c, m.n, "Correction", ref);
        audit(
          id,
          "Correction " + ref,
          m.target + " " + m.c + " " + m.n + " " + m.reason,
        );
        club.notify(m.target, "Test balance correction · " + m.reason);
      } else check(false);
    });
  }
  function insights(id) {
    const s = security.summary(id),
      l = limits(id),
      k = kyc(id);
    return {
      enrolled: s.enrolled,
      last: s.history[0],
      country: k.country,
      until: l.until,
      blocked: !!user(id)?.blocked,
      disconnects: all(
        "select count(*) n from community where owner='!' and slot glob '6:audit:*' and json_extract(body,'$.id')=? and json_extract(body,'$.action')='Connection lost'",
        id,
      )[0].n,
      cancellations: all(
        "select count(*) n from games where id=? and result in ('Refund','Cancelled')",
        id,
      )[0].n,
      reports: all(
        "select count(*) n from support where category='Social' and ref=?",
        club.identify(id),
      )[0].n,
      totals: currencies.map((c) => ({
        ...totals(id, c),
        withdrawals:
          list("paid:", id)
            .filter((x) => x.c === c)
            .reduce((n, x) => n + x.n, 0) -
          all(
            "select coalesce(sum(amount),0) n from ledger where id=? and currency=? and kind='Withdraw'",
            id,
            c,
          )[0].n,
      })),
    };
  }
  function recent() {
    return all(
      "select rowid receipt,* from ledger order by rowid desc limit 50",
    );
  }
  function data(id, compact = false) {
    const p = policy();
    return {
      methods,
      enabled: p.methods,
      paused: p.paused,
      cap: p.cap,
      limits: limits(id),
      kyc: kyc(id),
      security: security.summary(id),
      wallets: currencies.map((c) => totals(id, c)),
      orders: list("order:", id),
      history: [],
      manager:
        !compact && admin(id)
          ? {
              policy: p,
              receipts: recent(),
              backup: get("!", "backupState"),
              controls: controls(),
              orders: list("order:"),
              overview: overview(),
              audit: all(
                "select body from community where owner='!' and slot glob '6:audit:*' order by rowid desc limit 200",
              ).map((x) => JSON.parse(x.body)),
              accounts: all("select id,name from users").map((u) => ({
                ...u,
                enrolled: security.summary(u.id).enrolled,
                identity: kyc(u.id),
                limits: limits(u.id),
              })),
            }
          : null,
    };
  }
  function started(id) {
    const now = Date.now();
    if (!get(id, "playStart") || now - get(id, "playStart") >= 86400000)
      put(id, "playStart", now);
  }
  return {
    balance,
    allowed,
    insights,
    recent,
    controls,
    security,
    bootstrap,
    journal,
    operate,
    data,
    access,
    kyc,
    canPlay,
    limits,
    overview,
    audit,
    started,
    get,
    put,
  };
};
