"use strict";
// Layers are drawn once per theme, independently of the simulation and skins.
const arenaLayer = (() => {
  const cache = new Map();
  const palettes = {
    solo: ["#235840", "#103630", "#183b31", "#68954d", "#a0cc66"],
    free: ["#15516a", "#092438", "#14394a", "#347895", "#81ddd7"],
    cash: ["#393045", "#1c1728", "#48323a", "#aa713d", "#ffd688"],
    timed: ["#35235c", "#14142e", "#381e61", "#9261ed", "#64ffed"],
    practice: ["#304455", "#14212c", "#273642", "#667788", "#ffa757"],
  };
  function themeOf(s) {
    return (
      s.arena ||
      (s.timed
        ? "timed"
        : s.snakes.length === 1
          ? "solo"
          : s.currency?.startsWith("Practice")
            ? "practice"
            : s.amount
              ? "cash"
              : "free")
    );
  }
  function build(key) {
    const layer = document.createElement("canvas");
    layer.width = layer.height = 750;
    const c = layer.getContext("2d"),
      [mid, edge, dark, rim, accent] = palettes[key];
    let seed = 712;
    function rand() {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    }
    function box(x, y, w, h, color, r = 0) {
      c.fillStyle = color;
      c.beginPath();
      c.roundRect(x, y, w, h, r);
      c.fill();
    }
    function oval(x, y, w, h, color, a = 0) {
      c.beginPath();
      c.ellipse(x, y, w, h, a, 0, Math.PI * 2);
      c.fillStyle = color;
      c.fill();
    }
    function path(color, width, ...coords) {
      c.beginPath();
      c.moveTo(coords[0], coords[1]);
      for (let i = 2; i < coords.length; i += 2)
        c.lineTo(coords[i], coords[i + 1]);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    }
    function turn(x, y, a, fn) {
      c.save();
      c.translate(x, y);
      c.rotate(a);
      fn();
      c.restore();
    }
    function radial(x, y, r, inside, outside) {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, inside);
      g.addColorStop(1, outside);
      return g;
    }
    box(0, 0, 750, 750, radial(375, 350, 480, mid, edge));
    for (let x = 1; x <= 23; x++)
      for (let y = 1; y <= 23; y++) {
        const u = x * 30,
          v = y * 30;
        box(u, v, 30, 30, (x + y) % 2 ? "#ffffff06" : "#02081c18");
        if (key === "solo") {
          for (let j = 0; j < 4; j++) {
            const a = u + rand() * 30,
              b = v + rand() * 30;
            path(
              j % 2 ? "#b1dc7230" : "#011f2045",
              1.6,
              a - 2,
              b - 3,
              a,
              b,
              a + 3,
              b - 5,
            );
          }
        } else if (key === "free" && rand() < 0.24) {
          const b = v + rand() * 23;
          path(
            "#7aecee30",
            1.5,
            u + 2,
            b,
            u + 9,
            b,
            u + 13,
            b - 2,
            u + 19,
            b - 2,
          );
          box(u + 11, b + 4, 9, 1, "#9ef4fc26");
        } else if (key === "practice") {
          box(u + 3, v + 3, 3, 3, "#99b9c331", 1);
        } else if (key === "cash" && x % 3 === 0 && y % 3 === 0) {
          turn(u, v, Math.PI / 4, () => box(-4, -4, 8, 8, "#f9c57942"));
        }
      }
    if (key === "cash" || key === "timed" || key === "practice") {
      const ink = accent + "26";
      turn(375, 375, 0, () => {
        for (const r of [111, 119, 168]) {
          c.beginPath();
          c.arc(0, 0, r, 0, 7);
          c.strokeStyle = ink;
          c.lineWidth = 2;
          c.stroke();
        }
        for (let i = 0; i < 60; i++)
          turn(0, 0, (i * Math.PI) / 30, () =>
            box(-1, -165, 2, i % 5 ? 6 : 17, ink),
          );
        if (key === "cash") {
          for (let i = 0; i < 8; i++)
            turn(0, 0, (i * Math.PI) / 4, () =>
              path(ink, 3, -24, -25, 0, -99, 24, -25),
            );
        } else if (key === "timed") {
          for (const x of [-24, 24])
            path(ink, 16, x - 20, -53, x + 20, 0, x - 20, 53);
        } else {
          box(-67, -39, 134, 85, ink, 22);
          box(-5, -66, 10, 29, ink);
          oval(0, -71, 10, 10, ink);
          for (const x of [-29, 29]) box(x - 8, -18, 16, 34, edge, 8);
        }
      });
    }
    for (let i = 1; i < 25; i++) {
      const pos = i * 30;
      path("#01091735", 1, pos, 30, pos, 720);
      path("#01091735", 1, 30, pos, 720, pos);
    }
    function leaves(x, y, r) {
      oval(x + 2, y + 6, r * 1.1, r, "#081c2599");
      for (let j = 0; j < 3; j++) {
        const radius = r * (1 - j * 0.23);
        for (let i = 0; i < 9; i++) {
          const a = (i * 2 * Math.PI) / 9,
            u = x + Math.cos(a) * radius * 0.7,
            v = y + Math.sin(a) * radius * 0.7 - j * 2;
          oval(
            u,
            v,
            radius * 0.44,
            radius * 0.42,
            ["#155137", "#337640", "#619844"][j],
          );
          oval(
            u - 1,
            v - 3,
            radius * 0.32,
            radius * 0.29,
            ["#21653b", "#46893e", "#85b549"][j],
          );
        }
      }
      oval(x - 2, y - 6, r * 0.33, r * 0.32, "#87b84c");
    }
    function lotus(x, y) {
      oval(x, y + 3, 17, 10, "#061e37");
      oval(x, y, 16, 10, "#328379");
      for (let j = -2; j <= 2; j++)
        oval(x + j * 3, y - 6 + Math.abs(j) * 2, 3.5, 8, "#e4a2cc", j * 0.57);
      oval(x, y, 4, 2, "#fff0c3");
    }
    for (let side = 0; side < 4; side++)
      turn(375, 375, (side * Math.PI) / 2, () => {
        c.translate(-375, -375);
        box(0, 0, 750, 30, dark);
        if (key === "timed") {
          box(0, 25, 750, 4, accent);
          box(0, 1, 750, 3, rim);
          for (let i = 0; i < 25; i++) {
            const x = i * 30 + 15;
            path(i % 4 ? rim : accent, 3, x - 8, 18, x, 10, x + 8, 18);
          }
        } else {
          for (let i = 0; i < 25; i++) {
            const x = i * 30;
            box(x + 1, 1, 28, 28, "#061420", 5);
            box(x + 1, 1, 28, 24, rim, 5);
            box(x + 4, 2, 22, 3, accent + "88", 2);
            box(x + 2, 18, 26, 7, "#00041638", 3);
            if (key === "solo") {
              box(x, 1, 30, 14, "#477d3a", 4);
              for (let j = 0; j < 10; j++)
                oval(
                  x + rand() * 30,
                  rand() * 12,
                  5,
                  4,
                  j % 2 ? "#578d39" : "#76a643",
                );
            } else if (key === "free") {
              path(
                "#83d5d77a",
                2,
                x + 4,
                13,
                x + 10,
                9,
                x + 18,
                14,
                x + 24,
                10,
              );
            } else if (key === "cash") {
              box(x, 4, 30, 20, dark);
              turn(x + 15, 14, Math.PI / 4, () => box(-4, -4, 8, 8, accent));
            } else {
              path(i % 4 === 0 ? accent : dark, 7, x + 6, 22, x + 22, 5);
            }
          }
        }
        path(accent + "99", 1, 30, 30, 720, 30);
      });
    for (let side = 0; side < 4; side++)
      turn(375, 375, (side * Math.PI) / 2, () => {
        c.translate(-375, -375);
        if (key === "solo") {
          for (let j = 0; j < 17; j++) {
            const x = 47 + j * 5,
              y = 12 + rand() * 9;
            oval(x, y, 4, 9, j % 2 ? "#417737" : "#9dbd4e", rand() * 2);
            if (j % 5 === 0) {
              oval(x, y, 4, 4, "#f6ecd1");
              oval(x, y, 2, 2, "#ffb34b");
            }
          }
          leaves(14, 64, 17);
          leaves(25, 23, 31);
        } else if (key === "free") {
          for (let j = 0; j < 7; j++)
            oval(10 + rand() * 17, 20 + j * 8, 11, 7, "#225f60", rand());
          lotus(25, 27);
          lotus(87, 15);
        } else if (key === "cash") {
          for (const dist of [36, 44, 52])
            path(accent + "aa", 2, dist, 0, dist, dist, 0, dist);
          turn(18, 18, Math.PI / 4, () => {
            box(-16, -16, 32, 32, accent, 4);
            box(-12, -12, 24, 24, dark, 3);
            box(-6, -6, 12, 12, rim, 2);
          });
        } else if (key === "practice") {
          for (let i = 0; i < 10; i++)
            turn(20, 20, (i * Math.PI) / 5, () =>
              box(-5, -26, 10, 13, accent, 2),
            );
          oval(20, 20, 20, 20, accent);
          oval(20, 20, 14, 14, dark);
          oval(20, 20, 7, 7, rim);
        }
      });
    return layer;
  }
  return (state) => {
    const key = themeOf(state);
    if (!cache.has(key)) {
      if (cache.size >= 2) cache.delete(cache.keys().next().value);
      cache.set(key, build(key));
    }
    return cache.get(key);
  };
})();
