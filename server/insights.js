"use strict";
// Read-only indicators for staff review. No scoring or settlement changes.
module.exports = ({ all, f }) => {
  function risk() {
    const pairs = all(`with recent as (
 select min(a.id,b.id) first,max(a.id,b.id) second,a.mode currency,
 case when a.result='Win' then a.id else b.id end winner,
 a.ref, a.at, -l.amount stake
 from games a join games b on a.ref=b.ref and b.seat=1
 join ledger l on l.ref=a.ref and l.id=a.id and l.kind='Entry'
 where a.seat=0 and a.result in ('Win','Loss') and a.at>=datetime('now','-1 day'))
 select first,second,currency,count(*) games,sum(winner=first) firstWins,
 sum(stake) entriesPerPlayer,max(at) latest
 from recent group by first,second,currency
 having games>=5 and max(firstWins,games-firstWins)*10>=games*9
 order by games desc limit 50`);
    return { pairs };
  }
  function bugs(items) {
    const reports = all(
      "select body from community where owner='!' and slot glob '6:bug:*'",
    ).map((r) => JSON.parse(r.body));
    const counts = new Map(),
      days = {};
    let critical = 0;
    const key = (x) =>
      x.category + "|" + x.text.toLowerCase().trim().replace(/\s+/g, " ");
    for (const x of reports) {
      counts.set(key(x), (counts.get(key(x)) || 0) + 1);
      const day = new Date(x.at).toISOString().slice(0, 10);
      days[day] = (days[day] || 0) + 1;
      if (x.priority === "Critical" && !["Fixed", "Closed"].includes(x.status))
        critical++;
    }
    for (const x of items) {
      x.similar = counts.get(key(x)) - 1;
      if (!x.match) continue;
      const match = all(
        "select id,result,points,mode,reason from games where ref=?",
        x.match,
      );
      if (match.some((p) => p.id === x.id)) {
        x.results = match;
        x.receipts = all(
          "select id,amount,currency,kind from ledger where ref=? and kind in ('Entry','Commission','Prize','Refund','Draw','Server restart')",
          x.match,
        );
      }
    }
    return { critical, days };
  }

  function closeSession(start) {
    const now = Date.now(),
      key = "durations:" + new Date(now).toISOString().slice(0, 10);
    const row = f.get("!", key, { n: 0, ms: 0 });
    row.n++;
    row.ms += Math.max(0, now - start);
    f.put("!", key, row);
  }
  function trends() {
    const series = (sql, ...params) =>
      Object.fromEntries(all(sql, ...params).map((r) => [r.day, r.n]));
    const visits =
      "select owner,substr(slot,9) day,json_extract(body,'$.device') device from community where slot glob '6:visit:*' and substr(slot,9)>=date('now','-29 days')";
    const daily = series(
      "select day,count(*) n from (" + visits + ") group by day",
    );
    const joined = series(
      "select date(json_extract(body,'$.at')/1000,'unixepoch') day,count(*) n from community where slot='6:member' group by day",
    );
    const games = series(
      "select date(at) day,count(*) n from games where seat=0 and at>=date('now','-29 days') group by day",
    );
    const [v] = all(
      "select count(*) mau,sum(n>1) returningUsers,sum(mobile) mobile,sum(n) visits from (select owner,count(*) n,sum(device='Mobile') mobile from (" +
        visits +
        ") group by owner)",
    );
    const [dur] = all(
      "select sum(json_extract(body,'$.ms')) ms,sum(json_extract(body,'$.n')) n from community where owner='!' and slot glob '6:durations:*' and substr(slot,13)>=date('now','-29 days')",
    );
    const modes = all(
      "select mode,count(*) matches from games where seat=0 and at>=date('now','-29 days') group by mode order by matches desc",
    );
    const entries = all(
      "select currency,printf('%.2f',-amount/100.0) entry,count(*) seats from ledger where kind='Entry' and at>=date('now','-29 days') group by currency,amount order by seats desc limit 6",
    );
    const revenue = ["USD", "EUR", "GBP"].map((currency) => {
      const dailyValues = series(
        "select date(at) day,printf('%.2f',sum(amount)/100.0) n from ledger where id='house' and currency=? and kind in ('Commission','Draw') and at>=date('now','-29 days') group by day",
        currency,
      );
      const total = (n) =>
        Object.entries(dailyValues)
          .filter(
            ([d]) =>
              d >=
              new Date(Date.now() - (n - 1) * 86400000)
                .toISOString()
                .slice(0, 10),
          )
          .reduce((s, [, x]) => s + Math.round(Number(x) * 100), 0) / 100;
      return {
        currency,
        dailyValues,
        summary: {
          currency,
          today: total(1),
          week: total(7),
          last30Days: total(30),
        },
      };
    });
    const [players] = all(
      "select count(*) seats,count(distinct id) n from games where at>=date('now','-29 days')",
    );
    const percent = (x, n) =>
      n ? ((100 * x) / n).toFixed(1) + "%" : "Pending";
    return {
      daily,
      joined,
      games,
      modes,
      entries,
      revenue,
      summary: {
        today: daily[new Date().toISOString().slice(0, 10)] || 0,
        active30Days: v.mau,
        returning: percent(v.returningUsers, v.mau),
        mobile: percent(v.mobile, v.visits),
        meanSessionMinutes: dur.n
          ? (dur.ms / dur.n / 60000).toFixed(1)
          : "Pending",
        gamesPerPlayer: players.n
          ? (players.seats / players.n).toFixed(1)
          : "Pending",
      },
    };
  }

  function readiness() {
    const checks = [];
    const add = (label, status, detail) =>
      checks.push({ label, status, detail });
    const metric = (name, n, target) =>
      add(name, n >= target ? "Passed" : "Pending", n + " / " + target);
    const traces = all(
      "select body from community where owner='!' and slot glob '6:trace:*'",
    ).map((x) => JSON.parse(x.body));
    const duels = traces.filter((x) => !x.private && x.players.length === 2);
    const complete = duels.filter(
      (x) => !["Refunded", "Cancelled"].includes(x.status),
    );
    const paid = complete.filter((x) => x.amount);
    metric("Credit duels", paid.length, 500);
    metric("Free duels", complete.filter((x) => x.mode === "Free").length, 100);
    metric("Disconnect drills", duels.filter((x) => x.drill).length, 20);
    const rate = duels.length ? (100 * complete.length) / duels.length : null;
    add(
      "Technical completion",
      rate === null ? "Pending" : rate >= 98 ? "Passed" : "Review",
      rate === null ? "No duels" : rate.toFixed(2) + "% · target 98%",
    );
    const refunds = duels.filter((x) => x.status === "Refunded");
    const alerts = traces.filter((x) => x.issue).length;
    add(
      "Recorded refund receipts",
      !refunds.length
        ? "Pending"
        : refunds.some((x) => x.issue)
          ? "Review"
          : "Passed",
      refunds.length + " refunds · verify eligibility separately",
    );
    add(
      "Settlement checks",
      alerts ? "Review" : paid.length ? "Passed" : "Pending",
      alerts + " alerts",
    );
    const duplicates = all(
      "select count(*) n from (select ref,id,kind from ledger where kind in ('Commission','Draw','Prize','Refund','Server restart') group by ref,id,kind having count(*)>1)",
    )[0].n;
    add(
      "Duplicate receipts",
      duplicates ? "Review" : "Passed",
      duplicates + " duplicate groups",
    );
    for (const x of f.overview())
      add(
        x.c + " reconciliation",
        x.broken || x.difference ? "Review" : "Passed",
        "Difference " +
          (x.difference / 100).toFixed(2) +
          " · broken " +
          x.broken,
      );
    const reports = bugs([]);
    add(
      "Critical bugs",
      reports.critical ? "Review" : "Clear",
      reports.critical + " unresolved · check new reports too",
    );
    const [rating] = all(
      "select avg(json_extract(body,'$.stars[0]')) score,count(*) n from community where owner='!' and slot glob '6:feedback:*' and json_extract(body,'$.liveRound') is not null",
    );
    add(
      "Overall experience",
      !rating.n ? "Pending" : rating.score >= 4 ? "Passed" : "Review",
      rating.n
        ? rating.score.toFixed(2) + " / 5 · " + rating.n + " reviews"
        : "No cohort feedback",
    );
    for (const key of ["backupState", "scheduledBackup"]) {
      const x = f.get("!", key);
      add(
        key === "backupState" ? "Encrypted export" : "Scheduled archive",
        !x
          ? "Pending"
          : !x.ok || Date.now() - x.at > 2 * 86400000
            ? "Review"
            : "Verified",
        x ? new Date(x.at).toISOString() : "No verified record",
      );
    }
    for (const name of [
      "Physical mobile devices",
      "Hosted capacity",
      "Security review",
      "Fair play review",
      "Legal review",
    ])
      add(name, "Pending", "Manual evidence required");
    add("Real payments", "Disabled", "Test credits only");
    return checks;
  }
  return { risk, bugs, closeSession, trends, readiness };
};
