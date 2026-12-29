"use strict";
const arcadeArt = (() => {
  const designs = {
    Fire: ["#ff962d", "#fff292"],
    Ice: ["#74e6ff", "#edffff"],
    Electric: ["#c792ff", "#fff843"],
    Dragon: ["#31e4b3", "#fde29e"],
    Diamond: ["#63c4ff", "#fff"],
    Rainbow: ["#fd93de", "#fff"],
    Royal: ["#ffb632", "#fff5aa"],
    Shadow: ["#241944", "#cf9aff"],
  };
  function disc(g, x, y, r, color) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
  }
  function shape(g, color, ...p) {
    g.fillStyle = color;
    g.beginPath();
    for (let j = 0; j < p.length; j += 2) g.lineTo(p[j], p[j + 1]);
    g.closePath();
    g.fill();
  }
  function gem(g, x, y, r, c, h) {
    shape(
      g,
      c,
      x - r,
      y - 2,
      x - r * 0.5,
      y - r * 0.75,
      x + r * 0.5,
      y - r * 0.75,
      x + r,
      y - 2,
      x,
      y + r,
    );
    shape(g, h, x - r, y - 2, x, y - r * 0.7, x + r, y - 2);
    shape(g, "#fff9", x - r * 0.5, y - 2, x + r * 0.5, y - 2, x, y + r);
  }
  function scales(g, body, name, i) {
    if (!designs[name]) return false;
    const [a, b] = designs[name];
    body.slice(1).forEach(({ x, y }, j) => {
      const prev = body[j];
      g.save();
      g.translate(x * 30 + 15, y * 30 + 15);
      g.rotate(Math.atan2(prev.y - y, prev.x - x));
      g.fillStyle = "#08123188";
      g.beginPath();
      g.roundRect(-12, -8, 24, 16, 7);
      g.fill();
      switch (name) {
        case "Fire":
          shape(
            g,
            a,
            -13,
            -5,
            -3,
            -4,
            -6,
            -8,
            8,
            -5,
            12,
            0,
            7,
            6,
            -2,
            7,
            -11,
            3,
            -3,
            2,
          );
          shape(g, b, -7, -2, 7, -2, 10, 1, 4, 4);
          break;
        case "Ice":
          for (let k = 0; k < 3; k++) {
            g.rotate(Math.PI / 3);
            shape(g, b, 0, -9, 2, 0, 0, 9, -2, 0);
          }
          disc(g, 0, 0, 3, a);
          break;
        case "Electric":
          shape(g, b, -14, 5, 2, -8, 1, -1, 13, -5, -3, 8, -2, 1);
          break;
        case "Dragon":
          for (let n = -7; n <= 7; n += 7)
            shape(
              g,
              n === 0 ? b : a,
              n + 5,
              -7,
              n,
              0,
              n + 5,
              7,
              n - 1,
              6,
              n - 5,
              0,
              n - 1,
              -6,
            );
          break;
        case "Diamond":
          gem(g, 0, 0, 8, a, b);
          break;
        case "Rainbow":
          for (let k = 0; k < 3; k++) {
            g.fillStyle = "hsl(" + ((j * 55 + k * 18) % 360) + " 95% 67%)";
            g.fillRect(k * 7 - 10, -6, 7, 12);
          }
          g.fillStyle = "#fff7";
          g.fillRect(-10, -5, 21, 3);
          break;
        case "Royal":
          shape(g, a, -9, -5, -4, 0, 0, -8, 4, 0, 9, -5, 7, 5, -7, 5);
          disc(g, 0, 2, 2, b);
          break;
        case "Shadow":
          disc(g, 0, 0, 8, b);
          disc(g, 3, -2, 7, a);
          disc(g, 6, -3, 1.7, "white");
          break;
      }
      g.restore();
    });
    return true;
  }
  function face(g, name, i) {
    const d = designs[name];
    if (d) {
      const [a, b] = d;
      for (const sign of [-1, 1]) {
        g.save();
        g.scale(1, sign);
        if (name === "Dragon" || name === "Fire")
          shape(g, b, -2, 9, -16, 15, -10, 6);
        if (name === "Ice" || name === "Diamond") gem(g, -6, 8, 4, a, b);
        if (name === "Electric") shape(g, b, -2, 9, -15, 6, -9, 11, -15, 14);
        if (name === "Royal")
          shape(g, a, -3, 0, -13, 0, -14, 11, -7, 6, -4, 10);
        if (name === "Shadow") shape(g, a, -10, 0, 7, 0, 13, 9, 0, 13);
        if (name === "Rainbow")
          for (let n = 0; n < 3; n++)
            disc(
              g,
              -9 + n * 3,
              5 + n * 2,
              2,
              ["#ffcb43", "#5affa3", "#df99ff"][n],
            );
        g.restore();
      }
      gem(g, -6, 0, 4, a, b);
    }
    for (const y of [-7, 7]) {
      disc(g, 6, y, 5.6, "#091939");
      disc(g, 6, y, 4.8, d?.[1] || "white");
      disc(g, 7.5, y, 3, "#06152a");
      disc(g, 8, y - 1, 1, "white");
    }
  }
  function sample(g, name, i) {
    g.save();
    g.scale(1.55, 1.55);
    const body = Array.from({ length: 6 }, (_, j) => ({
      x: 5.35 - j,
      y: i ? 1.4 : 0.18,
    }));
    const color = i ? "#ff465f" : "#249aff";
    g.lineCap = "round";
    g.strokeStyle = color;
    g.lineWidth = 21;
    g.beginPath();
    g.moveTo(26, body[0].y * 30 + 15);
    g.lineTo(175, body[0].y * 30 + 15);
    g.stroke();
    pattern(g, body, name, i);
    g.translate(body[0].x * 30 + 15, body[0].y * 30 + 15);
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(-15, -15, 30, 30, 11);
    g.fill();
    face(g, name, i);
    g.restore();
  }

  function fruit(g, state, kind) {
    const { x, y } = state.food;
    // A stable mix of the shared position and score keeps both clients and replays in sync.
    let seed = Math.imul(
      x + 31 * y + 997 * (state.scores?.reduce((n, v) => n + v, 0) || 0),
      0x45d9f3b,
    );
    kind ??= ((seed ^ (seed >>> 16)) >>> 0) % 7;
    g.save();
    g.translate(x * 30 + 15, y * 30 + 15);
    g.shadowColor = "#dbff62";
    g.shadowBlur = 13;
    disc(g, 0, 0, 14, "#0a1923");
    g.shadowBlur = 0;
    g.strokeStyle = "#eeff9a";
    g.lineWidth = 1.6;
    g.stroke();
    function leaf(u, v) {
      shape(g, "#9aff50", u, v, u + 3, v - 5, u + 9, v - 5, u + 6, v - 1);
    }
    switch (kind) {
      case 0:
        disc(g, -4, 2, 7.5, "#ff3854");
        disc(g, 4, 2, 7.5, "#ff3445");
        leaf(-1, -5);
        break;
      case 1:
        shape(g, "#ff4762", -11, -3, -7, -8, 7, -8, 11, -3, 6, 7, 0, 12, -6, 7);
        for (let i = -6; i <= 6; i += 6) disc(g, i, 0, 1.3, "#ffed9a");
        disc(g, 0, 6, 1.3, "#ffed9a");
        leaf(-3, -5);
        leaf(-8, -4);
        break;
      case 2:
        disc(g, 0, 1, 10, "#ff8425");
        disc(g, -1, 0, 8, "#ffb21a");
        leaf(-1, -7);
        break;
      case 3:
        for (let row = 0; row < 3; row++)
          for (let k = 0; k < 3 - row; k++) {
            const u = (k - 1 + row / 2) * 7,
              v = row * 6 - 4;
            disc(g, u, v, 4.2, "#823af4");
            disc(g, u - 1, v - 1, 2.5, "#cf92ff");
          }
        leaf(-3, -6);
        break;
      case 4:
        for (const [r, col] of [
          [12, "#60ee71"],
          [10, "#fff7cf"],
          [8.8, "#ff4461"],
        ]) {
          g.beginPath();
          g.arc(0, -2, r, 0, Math.PI);
          g.fillStyle = col;
          g.fill();
        }
        for (const u of [-5, 0, 5]) disc(g, u, u ? 1 : 4, 1.1, "#361629");
        break;
      case 5:
        shape(g, "#aeef46", -6, 2, 0, -10, 3, -10, 7, 2, 5, 2, 1, -6, -4, 2);
        disc(g, -5, 4, 6, "#ff2556");
        disc(g, 6, 3, 5.7, "#ff4963");
        leaf(-2, -6);
        break;
      case 6:
        shape(
          g,
          "#62ef85",
          -3,
          -4,
          -9,
          -9,
          -3,
          -7,
          0,
          -13,
          3,
          -7,
          9,
          -9,
          4,
          -3,
        );
        disc(g, 0, 3, 8, "#ffba22");
        for (let n = -1; n < 2; n++)
          gem(g, n * 4, 3, 2.5, "#e58016", "#fff287");
        break;
    }
    disc(g, -5, kind === 5 ? 2 : kind === 4 ? 0 : -3, 1.8, "#ffffffe6");
    g.restore();
  }
  return { face, scales, sample, fruit };
})();

// Short synthesized effects. No external audio files or services.
const arcadeFX = (() => {
  const cues = {
    fruit: [620, 1070, 0.105, "sine"],
    speed: [860, 1550, 0.14, "sine"],
    collision: [135, 34, 0.19, "triangle"],
    win: [350, 1240, 0.45, "sine"],
    loss: [320, 86, 0.42, "triangle"],
    countdown: [440, 415, 0.13, "sine"],
    go: [490, 980, 0.26, "triangle"],
    offer: [395, 760, 0.23, "sine"],
    invite: [650, 1150, 0.27, "sine"],
    notice: [875, 690, 0.16, "sine"],
    tick: [810, 540, 0.075, "sine"],
    overtime: [230, 1150, 0.42, "triangle"],
  };
  let master,
    volume = Math.max(0, Math.min(100, Number(localStorage.duelVolume ?? 55)));
  const enabled = () => localStorage.duelEffects !== "off" && !reduced.matches;
  function unlock() {
    if (!sound || !window.AudioContext) return;
    try {
      if (!audio) {
        audio = new AudioContext();
        master = audio.createGain();
        master.connect(audio.destination);
      }
      master.gain.value = volume / 100;
      if (audio.state === "suspended") audio.resume().catch(() => {});
    } catch {
      /* Gameplay remains available without audio. */
    }
  }
  function synth(context, out, key, start) {
    const [from, to, duration, type] = cues[key];
    const osc = context.createOscillator(),
      gain = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + duration);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.22, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(out);
    osc.start(start);
    osc.stop(start + duration);
  }
  function cue(key, delay = 0) {
    if (sound && master && volume && audio.state === "running")
      synth(audio, master, key, audio.currentTime + delay);
  }
  function toggleSound() {
    if (master) master.gain.value = sound ? volume / 100 : 0;
    if (sound) {
      unlock();
      cue("notice");
    }
  }
  function settings() {
    const input = $("#duelVolume");
    input.oninput = () => {
      volume = Number(input.value);
      localStorage.duelVolume = volume;
      $("#volumeLabel").textContent = volume + "%";
      if (master && sound) master.gain.value = volume / 100;
    };
    input.onchange = () => {
      unlock();
      cue("fruit");
    };
    $("#effectsToggle").onclick = () => {
      localStorage.duelEffects =
        localStorage.duelEffects === "off" ? "on" : "off";
      $("#effectsToggle").textContent =
        "Visual effects " + localStorage.duelEffects;
      if (!enabled()) clear();
    };
  }
  function controls() {
    return (
      '<label>Sound volume · <span id="volumeLabel">' +
      volume +
      '%</span><input id="duelVolume" type="range" min="0" max="100" value="' +
      volume +
      '"></label><button type="button" id="effectsToggle">Visual effects ' +
      (localStorage.duelEffects === "off" ? "off" : "on") +
      "</button>"
    );
  }
  function clear() {
    document.querySelectorAll(".board .arcadeFX").forEach((el) => el.remove());
  }
  function pop(text, x = 12, y = 12, color = "#deff7c", large = false) {
    if (!enabled()) return;
    const el = document.createElement("span");
    el.className = "arcadeFX" + (large ? " bigFX" : "");
    el.textContent = text;
    el.style.color = color;
    el.style.left = Math.min(90, Math.max(10, x * 4 + 2)) + "%";
    el.style.top = Math.min(92, Math.max(10, y * 4 + 2)) + "%";
    $(".board").append(el);
    const animation = el.animate(
      [
        { opacity: 0, transform: "translate(-50%,-50%) scale(.6)" },
        {
          opacity: 1,
          transform: "translate(-50%,-85%) scale(1.08)",
          offset: 0.23,
        },
        { opacity: 0, transform: "translate(-50%,-165%) scale(1)" },
      ],
      { duration: large ? 760 : 540, easing: "ease-out" },
    );
    animation.onfinish = () => el.remove();
  }
  function burst(p, color) {
    if (!enabled()) return;
    const ring = document.createElement("span");
    ring.className = "arcadeFX ringFX";
    ring.style.left = p.x * 4 + 2 + "%";
    ring.style.top = p.y * 4 + 2 + "%";
    ring.style.borderColor = color;
    $(".board").append(ring);
    ring.animate(
      [
        { transform: "translate(-50%,-50%) scale(.6)", opacity: 1 },
        { transform: "translate(-50%,-50%) scale(2.2)", opacity: 0 },
      ],
      { duration: 330 },
    ).onfinish = () => ring.remove();
  }
  function update(old, s) {
    if (!old?.scores) return;
    if (s.overtime && !old.overtime) {
      pop("OVERTIME", 12, 9, "#ffcf55", true);
      cue("overtime");
    }
    if (
      s.timed &&
      !s.overtime &&
      s.remaining > 0 &&
      s.remaining <= 10 &&
      s.remaining !== old.remaining
    )
      cue("tick");
    s.scores.forEach((score, i) => {
      if (!(score > old.scores[i])) return;
      const p = s.snakes[i].body[0],
        color = i ? "#ff91ab" : "#83dcff";
      burst(p, color);
      pop("+1", p.x, p.y, color);
      const faster = s.speedMultipliers?.[i] > old.speedMultipliers?.[i];
      if (faster && enabled())
        $(i ? "#red .snakeSpeed" : "#blue .snakeSpeed")?.animate(
          [
            { color: "#fff", textShadow: "0 0 9px #bbff44" },
            { color: color, textShadow: "none" },
          ],
          { duration: 550 },
        );
      if (i === seat) {
        cue("fruit");
        if (faster) cue("speed", 0.085);
      }
    });
  }
  function result(state, verdict) {
    clear();
    const crash = state.snakes.some((s) => s.alive === false);
    if (crash) {
      cue("collision");
      for (const s of state.snakes)
        if (s.alive === false) burst(s.body[0], "#ff8658");
    }
    if (!["won", "lost"].includes(verdict)) return;
    const win = verdict === "won";
    cue(win ? "win" : "loss", crash ? 0.13 : 0);
    if (!enabled()) return;
    $("#overlay").animate(
      [
        { boxShadow: "0 0 0 transparent" },
        { boxShadow: "0 0 42px " + (win ? "#bbff56" : "#ff5076") },
        { boxShadow: "0 0 0 transparent" },
      ],
      { duration: 950 },
    );
    if (win)
      for (let n = 0; n < 9; n++)
        pop(
          "✦",
          2 + n * 2.5,
          5 + ((n * 7) % 15),
          n % 2 ? "#ffdd68" : "#baff66",
        );
  }
  for (const event of ["pointerdown", "keydown"])
    document.addEventListener(event, unlock, { capture: true, passive: true });
  return {
    cue,
    burst,
    pop,
    enabled,
    clear,
    controls,
    settings,
    toggleSound,
    update,
    result,
    synth,
  };
})();
