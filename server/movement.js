"use strict";

const soloStart = { Easy: 225, Normal: 160, Hard: 100 };
const bases = { ...soloStart, free: 160, paid: 160, timed: 160, practice: 160 };
const defaults = Object.fromEntries(
  Object.entries(bases).map(([key, base]) => [
    key,
    { start: 1, growth: 8, max: Number((base / 75).toFixed(2)) },
  ]),
);
function profile(match, profiles = defaults) {
  const key = match.solo
    ? match.mode
    : match.bot
      ? "practice"
      : match.timed
        ? "timed"
        : match.amount
          ? "paid"
          : "free";
  return { ...(profiles[key] ?? defaults[key]) };
}
function validate(profiles) {
  return Object.fromEntries(
    Object.entries(bases).map(([key, base]) => {
      const { start, growth, max } = profiles?.[key] || {};
      if (
        ![start, growth, max].every(
          (n) => Number.isFinite(n) && Number(n.toFixed(2)) === n,
        ) ||
        start < 0.25 ||
        max < start ||
        max > base / 50 ||
        growth < 0 ||
        growth > 100
      )
        throw new Error("Check speed limits and use up to two decimal places.");
      return [key, { start, growth, max }];
    }),
  );
}
function startMs(match) {
  return match.solo ? soloStart[match.mode] : 160;
}
function interval(match, index) {
  const { start, growth, max } = match.speedProfile || profile(match);
  const base = startMs(match);
  const ms =
    base / Math.min(max, start * (1 + (growth / 100) * match.scores[index]));
  // Keep legacy tick rounding for unchanged profiles. Custom settings retain
  // fractional deadlines so UI multipliers match the administrator's values.
  return start === 1 && growth === 8 && max === Number((base / 75).toFixed(2))
    ? Math.round(ms)
    : ms;
}
function multiplier(match, index) {
  return Number((startMs(match) / interval(match, index)).toFixed(2));
}

function delay(match, now, heartbeat) {
  let wait = heartbeat;
  match.snakes.forEach((snake, i) => {
    wait = Math.min(wait, snake.lastMovedAt + interval(match, i) - now);
  });
  if (match.timed && !match.overtime)
    wait = Math.min(
      wait,
      match.startedAt + match.pausedDurationMs + 180000 - now,
    );
  return Math.max(1, wait);
}

function due(match, now) {
  return match.snakes.map(
    (snake, i) => now - snake.lastMovedAt >= interval(match, i),
  );
}
module.exports = {
  bases,
  defaults,
  validate,
  profile,
  interval,
  multiplier,
  delay,
  due,
};
