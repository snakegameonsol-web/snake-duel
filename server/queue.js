const store = require("./store");
module.exports = function (waiting, send, createMatch) {
  const waits = new Map();
  function estimate(mode) {
    const samples = (waits.get(mode) || [])
      .filter((x) => Date.now() - x.at < 3600000)
      .map((x) => x.ms)
      .sort((a, b) => a - b);
    if (samples.length < 5) return null;
    return Math.max(
      1,
      Math.round(samples[Math.floor(samples.length / 2)] / 1000),
    );
  }
  function cancel(c, keep = false) {
    const pair = c.offer;
    if (pair) {
      clearTimeout(pair.timer);
      for (const p of pair) {
        p.offer = null;
        p.skip.add(pair.find((x) => x !== p).ticket);
      }
    }
    if (!keep && waiting.includes(c)) {
      store.beta.track(c, "Cancelled");
      waiting.splice(waiting.indexOf(c), 1);
    }
    if (pair)
      for (const p of pair) if (waiting.includes(p)) send(p, { type: "queue" });
    pump();
  }
  function pump() {
    if (store.settings().maintenance) return;
    for (const a of [...waiting]) {
      if (!waiting.includes(a) || a.offer) continue;
      const options = waiting.filter(
        (b) =>
          a !== b &&
          !b.offer &&
          a.mode === b.mode &&
          a.timed === b.timed &&
          a.room === b.room &&
          !a.skip.has(b.ticket) &&
          b.accountId !== a.accountId,
      );
      const b = options.find((p) => p.n === a.n) || options[0];
      if (!b) continue;
      const pair = [a, b];
      if (!a.n) {
        start(pair);
        continue;
      }
      pair.n = Math.min(a.n, b.n);
      pair.key = require("node:crypto").randomUUID();
      pair.timer = setTimeout(() => cancel(a, true), 15000);
      for (const p of pair) {
        p.offer = pair;
        p.accepted = false;
        send(p, {
          type: "offer",
          timed: p.timed,
          key: pair.key,
          currency: p.mode,
          amount: pair.n,
          fee: store.settings().fee,
          prize: store.prize(pair.n, store.settings().fee),
          ping: [p.rtt, pair.find((q) => q !== p).rtt],
          requested: p.n,
          other: p === a ? b.n : a.n,
        });
      }
    }
  }
  function start(pair) {
    clearTimeout(pair.timer);
    for (const p of pair) {
      p.offer = null;
      waiting.splice(waiting.indexOf(p), 1);
    }
    try {
      createMatch(...pair, pair.n);
      if (!pair[0].room) {
        const now = Date.now(),
          mode = pair[0].timed ? "Sprint " + pair[0].mode : pair[0].mode;
        const samples = waits.get(mode) || [];
        samples.push({
          at: now,
          ms: now - Math.min(...pair.map((p) => p.waitSince)),
        });
        waits.set(mode, samples.slice(-30));
      }
      for (const p of pair) store.beta.track(p, "Matched");
    } catch (e) {
      for (const p of pair)
        send(p, {
          type: "error",
          message: "Unable to reserve entries. Check test balances.",
        });
    }
  }
  return {
    estimate,
    clear() {
      for (const p of waiting.splice(0)) {
        clearTimeout(p.offer?.timer);
        p.offer = null;
        send(p, {
          type: "error",
          message: "Match settings changed. Please check the new terms.",
        });
      }
    },
    cancel,
    join(c, m) {
      store.check(!waiting.includes(c) && !c.match);
      store.check(
        !m.room ||
          (typeof m.room === "string" && /^[a-f0-9-]{36}$/.test(m.room)),
        "Invalid invite.",
      );
      store.check(!m.room || m.mode === "Free", "Private games are free only.");
      c.invite = null;
      c.mode = m.mode;
      c.timed = m.timed === true;
      store.check(!c.timed || c.mode !== "Free");
      store.check(["Free", "USD", "EUR", "GBP"].includes(c.mode));
      c.room =
        typeof m.room === "string" && /^[a-f0-9-]{36}$/.test(m.room)
          ? m.room
          : "";
      c.n = c.mode === "Free" ? 0 : m.amount;
      if (c.mode !== "Free") store.finance.canPlay(c, c.mode, c.n);
      if (c.mode !== "Free")
        store.check(
          Number.isInteger(c.n) &&
            c.n >= store.settings().entry &&
            c.n <= store.settings().maximum &&
            store.finance.balance(c.accountId, c.mode) >= c.n,
          "Check your entry and test balance.",
        );
      c.waitSince = Date.now();
      store.beta.track(c, "Requested");
      c.ticket = Symbol();
      c.skip = new Set();
      waiting.push(c);
      send(c, { type: "queue" });
      pump();
    },
    reply(c, m) {
      if (!c.offer || m.key !== c.offer.key) return;
      if (c.accepted && m.accept === true) return;
      store.beta.track(c, m.accept === true ? "Accepted" : "Declined");
      if (m.accept !== true) return cancel(c, true);
      c.accepted = true;
      if (c.offer.every((x) => x.accepted)) start(c.offer);
    },
  };
};
