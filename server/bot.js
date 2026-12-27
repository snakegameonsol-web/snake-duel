"use strict";
module.exports = function steer(match, size, dirs) {
  const level = ["Easy", "Normal", "Hard", "Expert"].indexOf(match.bot);
  const [rival, bot] = match.snakes,
    head = bot.body[0],
    target = match.food;
  const blocked = new Set(
    match.snakes.flatMap((s) => s.body.map((p) => p.x + p.y * size)),
  );
  const distance = (p, q) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
  const directions = Object.values(dirs);
  const safe = (p) =>
    p.x > 0 &&
    p.y > 0 &&
    p.x < size - 1 &&
    p.y < size - 1 &&
    !blocked.has(p.x + p.y * size);
  const add = (p, d) => ({ x: p.x + d.x, y: p.y + d.y });
  function space(p) {
    const open = [p],
      seen = new Set([p.x + p.y * size]),
      max = level === 3 ? 120 : 28;
    for (let i = 0; i < open.length && seen.size < max; i++)
      for (const d of directions) {
        const next = add(open[i], d),
          key = next.x + size * next.y;
        if (safe(next) && !seen.has(key)) {
          open.push(next);
          seen.add(key);
        }
      }
    return seen.size;
  }
  let best = -Infinity;
  for (const d of directions) {
    if (d.x === -bot.direction.x && d.y === -bot.direction.y) continue;
    const p = add(head, d);
    if (!safe(p)) continue;
    const score =
      -distance(p, target) +
      Math.random() * [12, 3, 1, 0.25][level] +
      (level >= 2 ? space(p) * 0.25 : 0) -
      (level === 3 && distance(p, rival.body[0]) <= 1 ? 40 : 0);
    if (score > best) {
      best = score;
      bot.nextDirection = d;
    }
  }
};
