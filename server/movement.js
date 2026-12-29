"use strict";

const soloStart = { Easy: 225, Normal: 160, Hard: 100 };
const minimumMs = 75;

function startMs(match) {
  return match.solo ? soloStart[match.mode] : 160;
}

// Every fruit adds 8% of the initial speed, up to the existing movement cap.
function interval(match, index) {
  return Math.max(
    minimumMs,
    Math.round(startMs(match) / (1 + 0.08 * match.scores[index])),
  );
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
module.exports = { interval, multiplier, delay, due };
