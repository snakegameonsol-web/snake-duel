"use strict";
const duration = 180000;
const same = (a, b) => a.x === b.x && a.y === b.y;
function distance(a, b, size) {
  const delta = Math.abs(a - b);
  return Math.min(delta, size - delta);
}
function remaining(elapsed) {
  return Math.max(0, Math.ceil((duration - elapsed) / 1000));
}
function outcome(match, elapsed) {
  if (elapsed < duration) return null;
  const [a, b] = match.scores;
  if (a === b) {
    match.overtime = true;
    return null;
  }
  return {
    winner: a > b ? 0 : 1,
    reason: match.overtime
      ? "Overtime · deciding fruit"
      : "Time up · most fruit",
  };
}
// Resolve both moves from the same snapshot. No jump gives extra speed or distance.
function step(match, board, now, moving = [true, true]) {
  const span = board - 2,
    wrap = (n) => 1 + ((n - 1 + span) % span);
  const snakes = match.snakes;
  const heads = snakes.map(({ body: [h], nextDirection: d }, i) =>
    moving[i]
      ? {
          x: wrap(h.x + d.x),
          y: wrap(h.y + d.y),
        }
      : h,
  );
  const eat = heads.map((h, i) => moving[i] && same(h, match.food));
  const over = heads.map(
    (h, i) => moving[i] && snakes[1 - i].body.some((p) => same(p, h)),
  );
  const crossing =
    moving.every(Boolean) && (same(...heads) || (over[0] && over[1]));
  if (crossing) {
    const i = match.nextJumper ?? 0;
    over[i] = true;
    over[1 - i] = false;
    match.nextJumper = 1 - i;
  }
  snakes.forEach((s, i) => {
    if (!moving[i]) return;
    s.direction = s.nextDirection;
    s.body.unshift(heads[i]);
    // Leave at least one open cell even during an arbitrarily long overtime.
    if (eat[i]) match.scores[i]++;
    if (!eat[i] || s.body.length > Math.floor((span * span - 1) / 2))
      s.body.pop();
    s.lastMovedAt = now;
    s.turnLocked = false;
    s.jump = over[i];
  });
  return eat.some(Boolean);
}
module.exports = { distance, remaining, outcome, step };
