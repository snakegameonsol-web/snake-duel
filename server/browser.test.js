const { chromium } = require("playwright"),
  http = require("node:http"),
  { spawn } = require("node:child_process"),
  assert = require("node:assert/strict");
const mock = http.createServer((req, res) =>
  res.end(
    JSON.stringify({
      id: req.url.endsWith("/admin/users/beta")
        ? "beta"
        : req.headers.authorization.slice(7),
      email: "beta@example.invalid",
      email_confirmed_at: "yes",
    }),
  ),
);
async function test() {
  const ui = process.argv.includes("--ui");
  await new Promise((r) => mock.listen(ui ? 19982 : 19992, "127.0.0.1", r));
  const child = spawn(process.execPath, ["server.js"], {
    env: {
      ...process.env,
      PORT: ui ? "19981" : "19991",
      RENDER: "false",
      ARENA_CLOUD: "0",
      SNAKE_LOCAL: "1",
      DUEL_ARCHIVE_DIR: "",
      LIVE_FIXTURE: process.argv.includes("--live") ? "1" : "0",
      DB_PATH: ":memory:",
      ADMIN_ID: "alpha",
      SUPABASE_SECRET_KEY: "sb_secret_mock",
      SUPABASE_URL: ui ? "http://127.0.0.1:19982" : "http://127.0.0.1:19992",
      SUPABASE_PUBLISHABLE_KEY: "mock",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let b;
  try {
    await Promise.race([
      new Promise((r) => child.stdout.once("data", r)),
      new Promise((_, reject) =>
        setTimeout(() => reject(Error("Startup timeout")), 10000).unref(),
      ),
    ]);
    b = await chromium.launch({ channel: "chrome" });
    let testOTP;
    const errors = [];
    async function open(id, width) {
      const p = await b.newPage({ viewport: { width, height: 850 } });
      p.setDefaultTimeout(10000);
      p.on("websocket", (ws) =>
        ws.on("framereceived", (e) => {
          const m = JSON.parse(e.payload);
          if (m.type === "error") console.log("Server reply", m.message);
        }),
      );
      p.on("pageerror", (e) => {
        console.log(e);
        errors.push(e);
      });
      if (id)
        await p.route("**/auth.js", (r) =>
          r.fulfill({
            contentType: "text/javascript",
            body:
              "window.supabase={createClient:()=>({auth:{onAuthStateChange:fn=>fn('INITIAL_SESSION',{access_token:'" +
              id +
              "'})}})}",
          }),
        );
      await p.addInitScript(() => {
        if (location.protocol === "http:") localStorage.cashRules = "seen";
      });
      await p.goto(ui ? "http://127.0.0.1:19981/" : "http://127.0.0.1:19991/");
      if (!id) {
        await p.getByText("Skip", { exact: true }).click();
      }
      if (id === "alpha") {
        const secret = await p.textContent("#setupSecret");
        await p.fill(
          "#otp",
          (testOTP = new (require("otpauth").TOTP)({ secret })).generate({
            timestamp: Date.now() - 30000,
          }),
        );
        await p.click("[data-a=confirmOTP]");
        await p.waitForSelector("#codes");
        await click(p, "close");
      }
      await p.waitForFunction(() =>
        document.querySelector("#online").textContent.includes("online"),
      );
      if (id)
        await p.waitForFunction(() =>
          document.querySelector("#account").textContent.includes("Player"),
        );
      assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
      return p;
    }
    const click = (p, a) => p.click('[data-a="' + a + '"]:visible');
    if (process.argv.includes("--cups")) {
      const a = await open("alpha", 1320),
        c = await open("beta", 390);
      const shot = async (p, name, selector) => {
        if (process.env.SHOW_CUPS)
          await p
            .locator(selector)
            .screenshot({ path: "../../6EB-" + name + ".png" });
      };
      await click(c, "settings");
      await c.selectOption("#hand", "swipe");
      await c.selectOption("#swipeEnabled", "off");
      assert.equal(await c.inputValue("#hand"), "center");
      await c.selectOption("#haptic", "on");
      await c.fill("#sensitivity", "30");
      await click(c, "resetMobile");
      assert.equal(await c.inputValue("#haptic"), "off");
      assert.equal(await c.inputValue("#sensitivity"), "19");
      await click(c, "close");
      c.on("dialog", (d) => d.accept());
      for (let i = 0; i < 2; i++) {
        await click(a, "free");
        await click(c, "free");
        await c.waitForSelector("[data-a=leave]");
        if (!i) {
          await click(c, "focusBoard");
          await c.waitForSelector("body.focusBoard");
          await c.waitForTimeout(250);
          await shot(c, "Mobile", "body");
          await c.setViewportSize({ width: 844, height: 390 });
          await c.waitForTimeout(150);
          await shot(c, "Landscape", "body");
          await click(c, "focusBoard");
          await c.setViewportSize({ width: 390, height: 844 });
        }
        await click(c, "leave");
        await a.waitForSelector(".cupChange");
        await c.waitForSelector(".cupChange");
        console.log(
          await a.textContent(".cupChange"),
          await c.textContent(".cupChange"),
        );
        if (i === 0) {
          assert.match(await a.textContent(".cupChange"), /25 Cups/);
          await click(a, "home");
          await click(c, "home");
        }
      }
      await a.waitForFunction(() => data.club.cupRank.cups > 25);
      await shot(a, "Summary", "#panel");
      await a.click("#panel [data-a=tasks]");
      await a.waitForSelector('[data-a^="claimTask"]');
      await shot(a, "Challenges", "dialog");
      const prior = await a.evaluate(() => data.club.xp);
      await a.click('[data-a^="claimTask"]');
      await a.waitForFunction((x) => data.club.xp === x + 75, prior);
      await click(a, "close");
      await click(a, "home");
      await click(a, "account");
      await shot(a, "Profile", "dialog");
      await click(a, "close");
      await click(a, "leaders");
      await a.selectOption("#metric", "cups");
      await a.waitForSelector(".standing");
      await shot(a, "Leaderboard", "dialog");
      if (process.env.SHOW_CUPS) {
        await a.evaluate(() => {
          modal(
            "Competitive ranks",
            '<div id="tierGallery" style="display:flex;justify-content:space-around;gap:14px">' +
              tiers
                .map(
                  (name, i) =>
                    '<div style="display:grid;justify-items:center;gap:12px;padding:16px 4px">' +
                    crest(i * 500) +
                    "<strong>" +
                    name +
                    "</strong><small>" +
                    i * 500 +
                    "+ Cups</small></div>",
                )
                .join("") +
              "</div>",
          );
          document.querySelector("dialog").style.cssText =
            "width:1120px;max-width:96%;max-height:none;padding:20px";
        });
        await shot(a, "Ranks", "dialog");
      }
      assert.deepEqual(errors, []);
      console.log("Cups, XP claim, leaderboard and mobile focus passed");
      return;
    }
    if (process.argv.includes("--arcade")) {
      const p = await open("", 390);
      await click(p, "settings");
      await p.click("#effectsToggle");
      await p.fill("#duelVolume", "24");
      assert.equal(await p.textContent("#volumeLabel"), "24%");
      assert.equal(await p.evaluate(() => arcadeFX.enabled()), false);
      await p.click("#effectsToggle");
      await click(p, "sound");
      assert.equal(await p.evaluate(() => sound), false);
      await click(p, "sound");
      await click(p, "close");
      await click(p, "solo");
      await click(p, "play");
      await p.waitForSelector("#clock");
      await p.waitForFunction(
        () => document.querySelector(".bigFX")?.textContent === "GO!",
      );
      const effects = await p.evaluate(() => {
        const old = { scores: [0], speedMultipliers: [1] };
        arcadeFX.update(old, {
          ...previous,
          scores: [1],
          speedMultipliers: [1.08],
        });
        return Array.from(
          document.querySelectorAll(".arcadeFX"),
          (el) => el.textContent,
        );
      });
      assert(effects.includes("+1"));
      await p.waitForSelector("#verdict");
      assert.equal(await p.textContent("#verdict"), "You lost");
      await p.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await p.evaluate(() => arcadeFX.enabled()), false);
      assert.deepEqual(errors, []);
      console.log("Volume, mute, reduced motion, GO, fruit and verdict passed");
      return;
    }
    if (process.argv.includes("--arenas")) {
      const page = await open("", 1280);
      const samples = [
        ["solo", "Single Player", { snakes: [{}] }],
        ["free", "Free Duel", {}],
        ["cash", "Cash Duel", { amount: 600 }],
        ["timed", "Cash Sprint", { amount: 600, timed: true }],
        ["practice", "Practice vs Bot", { currency: "Practice Expert" }],
      ];
      for (const [key, , state] of samples) {
        await page.hover('[data-a="' + key + '"].mode');
        assert(
          await page.evaluate(
            ({ key, state }) =>
              previous.arena === key &&
              arenaLayer(previous) ===
                arenaLayer({ snakes: [{}, {}], ...state }),
            { key, state },
          ),
        );
      }
      const png = await page.evaluate((samples) => {
        const out = document.createElement("canvas");
        out.width = 1080;
        out.height = 780;
        const g = out.getContext("2d");
        g.fillStyle = "#090f1e";
        g.fillRect(0, 0, 1080, 780);
        g.fillStyle = "#bcff4b";
        g.font = "italic bold 36px Arial";
        g.fillText("SNAKE DUEL", 45, 173);
        g.fillStyle = "white";
        g.font = "22px Arial";
        g.fillText("Arena collection", 45, 213);
        samples.forEach(([key, label], i) => {
          preview(key);
          const x = ((i + 1) % 3) * 360 + 10,
            y = Math.floor((i + 1) / 3) * 390 + 10;
          g.drawImage(canvas, x, y, 340, 340);
          g.fillText(label, x, y + 368);
        });
        return out.toDataURL().split(",")[1];
      }, samples);
      if (process.env.ARENA_PREVIEW)
        require("node:fs").writeFileSync(
          process.env.ARENA_PREVIEW,
          Buffer.from(png, "base64"),
        );
      await page.setViewportSize({ width: 390, height: 844 });
      await click(page, "solo");
      await click(page, "play");
      await page.waitForSelector("#verdict");
      assert(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
      assert.deepEqual(errors, []);
      console.log("Five arena previews, match mapping and mobile solo passed");
      return;
    }
    if (process.argv.includes("--speed")) {
      const a = await open("alpha", 1200);
      await click(a, "account");
      await click(a, "admin");
      await click(a, "tab:Snake Speed");
      await a.setViewportSize({ width: 390, height: 844 });
      assert(
        await a
          .locator("#speedForm")
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      await a.fill("[name=Normalstart]", "1.25");
      await a.fill("[name=Normalmax]", "1");
      await click(a, "saveSpeed");
      assert.match(await a.textContent("#speedMessage"), /Maximum speed/);
      await a.fill("[name=Normalmax]", "2.13");
      await a.setViewportSize({ width: 1200, height: 850 });
      await a.fill("#speedOTP", testOTP.generate());
      await click(a, "saveSpeed");
      await a
        .waitForFunction(
          () =>
            document
              .querySelector("#speedMessage")
              ?.textContent.includes("saved"),
          null,
          { timeout: 5000 },
        )
        .catch(async (e) => {
          throw Error(await a.textContent("article"));
        });
      await click(a, "tab:Dashboard");
      await click(a, "tab:Snake Speed");
      assert.equal(await a.inputValue("[name=Normalstart]"), "1.25");
      await click(a, "close");
      await click(a, "solo");
      await click(a, "play");
      await a.waitForSelector("#blue .snakeSpeed");
      assert.equal(await a.textContent("#blue .snakeSpeed"), "1.25x");
      // Simulate loss of the last packet, then block the optional feedback counter.
      await a.evaluate(() => {
        const handle = receive;
        receive = (m) => {
          if (m.type === "match_over") {
            receive = handle;
            ws.close();
            return;
          }
          handle(m);
        };
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === "betaGames") throw Error("disabled");
          return original.call(this, key, value);
        };
      });
      await a.waitForSelector("#verdict", { timeout: 15000 });
      assert.equal(await a.textContent("#overlay"), "You lost");
      await a.evaluate(() => ws.close());
      await a.waitForFunction(() => !ready);
      await a.waitForFunction(() => ready);
      assert.equal(await a.textContent("#verdict"), "You lost");
      assert.deepEqual(errors, []);
      console.log("Speed settings and result persistence passed");
      return;
    }
    if (ui) {
      const a = await open("alpha", 1536);
      for (const width of [1536, 1280, 1024, 390]) {
        await a.setViewportSize({ width, height: 864 });
        const sizes = await a.evaluate(() => {
          const rect = (s) => document.querySelector(s).getBoundingClientRect();
          return {
            width: document.body.scrollWidth,
            board: rect("canvas").width,
            arena: rect(".arena").left,
            right: innerWidth - rect(".mode").right,
            height: rect(".mode").height,
          };
        });
        console.log(width, sizes);
        assert(sizes.width <= width);
        if (width === 1536) {
          await a.waitForSelector("#notice", { state: "hidden" });
          assert(sizes.board > 600 && sizes.height < 85);
          await a.screenshot({ path: "../../sprint-desktop.png" });
        }
      }
      await a.setViewportSize({ width: 1332, height: 670 });
      await click(a, "mail");
      await a.click("#community [data-a=friends]");
      await a.click("#fromMail button");
      await a.getByText("Notifications", { exact: true }).waitFor();
      await click(a, "support:mail");
      await a.click("article [data-a=mail]");
      await a.getByText("Notifications", { exact: true }).waitFor();
      await click(a, "close");
      await click(a, "account");
      await click(a, "admin");
      const aside = a.locator("#admin aside");
      assert(await aside.evaluate((el) => el.scrollWidth <= el.clientWidth));
      const names = await aside.locator("button").allTextContents();
      assert.deepEqual(
        names,
        [...names].sort((a, b) => a.localeCompare(b, "en")),
      );
      const tab = a.locator('[data-a="tab:Transactions"]');
      await tab.scrollIntoViewIfNeeded();
      const top = await aside.evaluate((el) => el.scrollTop);
      assert(top > 0);
      await tab.click();
      assert.equal(await aside.evaluate((el) => el.scrollTop), top);
      await click(a, "tab:Game Modes");
      await a.uncheck("#availablepaid");
      await click(a, "saveModes");
      await a
        .locator("#modeFeedback")
        .getByText(/six-digit/)
        .waitFor();
      const used = testOTP.generate();
      await a.fill("#bOTP", used);
      await click(a, "saveModes");
      await a.getByText("Availability saved.").waitFor();
      assert(await a.evaluate(() => modeState.paid && modeState.timed));
      await a.evaluate(
        () => (document.querySelector("#admin .workspace").scrollTop = 0),
      );
      await a.screenshot({ path: "../../sprint-admin.png" });
      await a.check("#availablepaid");
      await a.fill("#bOTP", used);
      await click(a, "saveModes");
      await a
        .locator("#modeFeedback")
        .getByText(/already used/)
        .waitFor();
      assert(await a.evaluate(() => modeState.paid));
      await a.fill(
        "#bOTP",
        testOTP.generate({ timestamp: Date.now() + 30000 }),
      );
      await click(a, "saveModes");
      await a.waitForFunction(() => !modeState.paid && !modeState.timed);
      assert.deepEqual(errors, []);
      console.log(
        "Notifications, menu position, OTP validation and mode controls passed",
      );
      return;
    }
    if (process.argv.includes("--sprint")) {
      const a = await open("alpha", 1536),
        c = await open("beta", 390);
      for (const p of [a, c]) {
        await click(p, "wallet");
        await click(p, "fin:Identity");
        await click(p, "simulate");
        await p.waitForSelector("#verified");
        await click(p, "fin:Overview");
        await p.fill("#amount", "50");
        await click(p, "Deposit");
        await p.click('[data-a^="moveProcessing"]');
        await p.click('[data-a^="moveCompleted"]');
        await p.getByText(p === a ? /USD 50.00 ·/ : /USD 150.00 ·/).waitFor();
        await click(p, "close");
        await click(p, "timed");
        await p.fill("#amount", "6");
        await click(p, "search");
      }
      await click(a, "accept");
      await click(c, "accept");
      for (const p of [a, c])
        await p.locator(".scores b").getByText("03:00").waitFor();
      console.log("Both clocks at 03:00");
      await a.waitForFunction(
        () => previous?.remaining === 175,
        {},
        { timeout: 15000 },
      );
      await a.reload();
      await a.waitForFunction(
        () => previous?.timed && previous.remaining < 180,
      );
      console.log(
        "Rejoined sprint after wall wrap",
        await a.textContent(".scores b"),
      );
      await a.waitForFunction(
        () => previous?.overtime || document.querySelector("#verdict"),
        null,
        { timeout: 195000 },
      );
      if (await a.evaluate(() => previous.overtime)) {
        console.log("Overtime");
        for (const p of [a, c])
          await p.evaluate(() => {
            const id = setInterval(() => {
              if (busy !== "game") {
                clearInterval(id);
                return;
              }
              const s = previous.snakes[seat],
                h = s.body[0],
                f = previous.food,
                d = s.direction;
              const dx = (f.x - h.x + 23) % 23,
                dy = (f.y - h.y + 23) % 23;
              if (d.x && dy)
                send("turn", { direction: dy <= 11 ? "down" : "up" });
              else if (d.y && dx)
                send("turn", { direction: dx <= 11 ? "right" : "left" });
            }, 120);
          });
      }
      await a.waitForSelector("#verdict", { timeout: 35000 });
      await c.waitForSelector("#verdict");
      assert.deepEqual(
        [
          await a.textContent("#verdict"),
          await c.textContent("#verdict"),
        ].sort(),
        ["You lost", "You won!"],
      );
      assert.deepEqual(errors, []);
      console.log("Full duration sprint passed", await a.textContent("#panel"));
      return;
    }
    if (process.argv.includes("--live")) {
      const a = await open("alpha", 1200);
      await click(a, "account");
      await click(a, "admin");
      await click(a, "tab:Live Testing");
      await a.getByText("LIVE-001", { exact: true }).first().waitFor();
      const codes = await a.evaluate(() =>
        betaCurrent.codes.map((x) => x.value),
      );
      assert.equal(codes.length, 5);
      for (const name of [
        "Launch Readiness",
        "Fair Play Review",
        "Activity Trends",
      ]) {
        await click(a, "tab:" + name);
        await a.waitForFunction(
          (n) =>
            betaCurrent?.section === n &&
            document.querySelector("#betaRoot").textContent !== "Loading…",
          name,
        );
        if (name === "Launch Readiness")
          assert((await a.locator(".gate").count()) > 10);
        if (name === "Activity Trends")
          assert((await a.locator(".trend").count()) >= 3);
      }
      const g = await open(null, 390);
      await g.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      const icons = await g.evaluate(async () => {
        const manifest = await (await fetch("/manifest.webmanifest")).json();
        return Promise.all(
          manifest.icons.map(async (x) => {
            const i = new Image();
            i.src = x.src;
            await i.decode();
            return i.width;
          }),
        );
      });
      assert.deepEqual(icons, [192, 512]);
      await g.evaluate(() => login("signup"));
      await g.waitForSelector("#inviteCode");
      assert.equal(await g.evaluate(() => checkInvitation("invalid")), false);
      await g.waitForTimeout(900);
      assert.equal(
        await g.evaluate((code) => checkInvitation(code), codes[0]),
        true,
      );
      await g.evaluate(() => login());
      assert.equal(await g.locator("#inviteCode").count(), 0);
      assert.equal(errors.length, 0);
      const cache = await g.evaluate(async () => {
        const res = await fetch("/game.js");
        const tag = res.headers.get("etag");
        const check = await fetch("/game.js", {
          headers: { "If-None-Match": tag },
          cache: "no-store",
        });
        return [!!tag, check.status];
      });
      assert.deepEqual(cache, [true, 304]);
      await g.context().setOffline(true);
      await g.reload({ waitUntil: "domcontentloaded" });
      await g.getByText("Retry", { exact: true }).waitFor();
      await g.context().setOffline(false);
      await g.getByText("Retry", { exact: true }).click();
      await g.waitForFunction(() => typeof ready !== "undefined" && ready);
      console.log(
        "Admin, trends, readiness, mobile invitations, icons, ETag, offline and retry passed",
      );
      return;
    }
    if (process.argv.includes("--beta")) {
      const a = await open("alpha", 1200),
        c = await open("beta", 390);
      await click(a, "account");
      await click(a, "admin");
      await click(a, "tab:Game Modes");
      for (const key of ["solo", "free", "paid"])
        await a.uncheck("#available" + key);
      await a.fill("#bOTP", testOTP.generate());
      await click(a, "saveModes");
      await c.waitForSelector(".unavailable[data-a=cash]");
      for (const key of ["cash", "solo", "free"]) {
        await click(c, key);
        await c.getByText(/is temporarily unavailable/).waitFor();
        await click(c, "close");
      }
      await c.goto("about:blank");
      for (const key of ["solo", "free", "paid"])
        await a.check("#available" + key);
      await a.fill(
        "#bOTP",
        testOTP.generate({ timestamp: Date.now() + 30000 }),
      );
      await click(a, "saveModes");
      await a.waitForFunction(() => !modeState.paid);
      await c.goto("http://127.0.0.1:19991/");
      await c.getByText(/available again/).waitFor();
      await c.waitForFunction(() => !!data);
      await click(c, "feedback");
      for (let i = 0; i < 5; i++) await c.selectOption("#star" + i, "4");
      await click(c, "betaSubmit:feedback");
      await c.waitForSelector("dialog", { state: "hidden" });
      await click(c, "bug");
      await c.fill("#betaText", "Synthetic test");
      await click(c, "betaSubmit:bug");
      await c.waitForSelector("dialog", { state: "hidden" });
      await click(a, "tab:Bug Reports");
      await a.getByText("Synthetic test").waitFor();
      await click(c, "wallet");
      await click(c, "fin:History");
      await c
        .getByText(/Beta gift/)
        .first()
        .waitFor();
      await click(c, "close");
      await click(a, "close");
      await click(a, "free");
      await click(c, "free");
      await c.waitForSelector("[data-a=leave]");
      c.on("dialog", (d) => d.accept());
      await click(c, "leave");
      await a.locator("#overlay").filter({ hasText: "You won!" }).waitFor();
      await c.locator("#overlay").filter({ hasText: "You lost" }).waitFor();
      assert.deepEqual(errors, []);
      console.log(
        "Mode controls, offline reactivation, feedback, diagnostics, history and Free Duel win/loss passed",
      );
      return;
    }
    const g = await open("", 390);
    await click(g, "solo");
    await click(g, "play");
    await g.waitForSelector("[data-a=leave]");
    await g.waitForSelector("[data-a=solo]");
    assert.equal(await g.textContent("#verdict"), "You lost");
    await click(g, "home");
    await click(g, "practice");
    await g.selectOption("#botLevel", "Expert");
    await click(g, "botStart");
    await g.waitForSelector("[data-a=leave]");
    await g.waitForSelector("#verdict");
    assert.equal(
      await g.textContent("#overlay"),
      await g.textContent("#verdict"),
    );
    console.log("Guest solo and expert bot results passed");
    const a = await open("alpha", 1280),
      c = await open("beta", 375);
    await click(a, "invite");
    const url = await a.inputValue("#link");
    await click(a, "close");
    assert.equal(await a.locator("#panel").getByText("Dismiss").count(), 0);
    await c.goto(url);
    await c.getByText("Join private duel", { exact: true }).click();
    await c.getByText(/Private room/).waitFor();
    await click(c, "cancel");
    await c.getByText("Play online and earn points").waitFor();
    await click(a, "invite");
    await a.locator('[data-a^="privateStart:"]').click();
    await click(a, "cancel");
    await a.getByText("Play online and earn points").waitFor();
    console.log(
      "Private invite dismissal, link confirmation and cancellation passed",
    );
    await click(a, "account");
    const code = await a.innerText(".passport small");
    await click(a, "close");
    for (const p of [a, c]) {
      await click(p, "account");
      await click(p, "tasks");
      await p.getByText("Weekly", { exact: true }).waitFor();
      await click(p, "close");
      await click(p, "account");
      await click(p, "medals");
      await p.getByText("✦ Legend", { exact: true }).waitFor();
      await click(p, "close");
    }
    await click(c, "friends");
    await c.fill("#lookup input", code);
    await c.click("#lookup button");
    await c.locator('[data-a^="request:"]').click();
    await click(a, "friends");
    await a.locator('[data-a^="acceptFriend:"]').click();
    await a.locator('[data-a^="challenge:"]').click();
    await c.locator('[data-a^="join:"]').click();
    await a.waitForSelector("[data-a=leave]");
    await c.waitForSelector("[data-a=leave]");
    await a.getByText("Game over").waitFor();
    assert.equal(await a.textContent("#verdict"), "It's a draw");
    assert.equal(await a.evaluate(() => data.club.xp), 0);
    for (const p of [a, c]) await click(p, "home");
    await click(c, "skins");
    await c.waitForSelector(".item canvas");
    assert.equal(await c.locator(".item").count(), 15);
    await click(c, "equip:Fire");
    await c.waitForFunction(() => data.club.skin === "Fire");
    await click(c, "close");
    await c.click("#dock [data-a=leaders]");
    await c.waitForSelector("#period");
    await c.selectOption("#period", "Weekly");
    await click(c, "close");
    console.log(
      "Friend request, private challenge, skins and weekly ranking passed",
    );
    for (const p of [a, c]) {
      await click(p, "wallet");
      await click(p, "fin:Identity");
      await click(p, "simulate");
      await p.waitForSelector("#verified");
      await click(p, "fin:Overview");
      await p.fill("#amount", "50");
      await click(p, "Deposit");
      await p.click('[data-a^="moveProcessing"]');
      await p.click('[data-a^="moveCompleted"]');
      await p.getByText(p === a ? /USD 50.00 ·/ : /USD 150.00 ·/).waitFor();
      await click(p, "close");
      await click(p, "cash");
      await p.fill("#amount", p === a ? "20" : "6");
      await click(p, "search");
    }
    await click(a, "reject");
    await click(c, "cancel");
    await click(c, "cash");
    await click(c, "search");
    await click(a, "accept");
    await click(c, "accept");
    await a.waitForSelector("[data-a=leave]");
    c.on("dialog", (d) => d.accept());
    await click(c, "leave");
    await a.locator("#overlay").filter({ hasText: "You won!" }).waitFor();
    assert.equal(await a.textContent("#verdict"), "You won!");
    assert.equal(await a.locator(".cupChange").count(), 0);
    if (process.env.SHOW_CUPS)
      await a.locator("#panel").screenshot({ path: "../../6EB-Cash.png" });
    await a.click('[data-a^="matchReceipt:"]');
    await a.waitForFunction(() =>
      document
        .querySelector("#receipts")
        ?.textContent.includes(document.querySelector("#fsearch").value),
    );
    await click(a, "close");
    await a.evaluate(() => {
      finPage = "Overview";
    });
    assert.equal(await c.textContent("#verdict"), "You lost");
    await click(a, "again");
    await c.getByText(/Accept rematch/).waitFor();
    await click(c, "again");
    await a.waitForSelector("[data-a=leave]");
    await Promise.all([
      a.context().setOffline(true),
      c.context().setOffline(true),
    ]);
    await Promise.all([
      a.evaluate(() => ws.close()),
      c.evaluate(() => ws.close()),
    ]);
    await Promise.all([
      a.context().setOffline(false),
      c.context().setOffline(false),
    ]);
    await a.locator("#overlay").filter({ hasText: "Match refunded" }).waitFor();
    await c.locator("#overlay").filter({ hasText: "Match refunded" }).waitFor();
    console.log("Mutual rematch and double disconnect refund passed");
    await click(a, "home");
    await click(a, "wallet");
    await a.getByText(/USD 55.28 ·/).waitFor();
    await click(a, "close");
    console.log("Unequal entry, rejection, rematch, forfeit and payout passed");
    await click(a, "cash");
    await click(a, "search");
    await click(c, "home");
    await click(c, "cash");
    await click(c, "search");
    await click(a, "accept");
    await click(c, "accept");
    await a.locator("#overlay").filter({ hasText: "It's a draw" }).waitFor();
    await click(a, "home");
    await click(a, "account");
    await click(a, "admin");
    await a.getByText("USD 12.72", { exact: true }).waitFor();
    for (const section of [
      "XP & Levels",
      "Skins",
      "Achievements",
      "Challenges",
      "Rankings",
      "Announcements",
      "Social Reports",
    ]) {
      await click(a, "tab:" + section);
      assert.equal(await a.innerText(".workspace h3:first-of-type"), section);
    }
    await click(a, "tab:Players");
    await click(a, "player:beta");
    await a.getByText("beta@example.invalid").waitFor();
    assert.match(await a.innerText("#playerRows"), /Loss/);
    assert.match(await a.innerText("#playerDetails"), /138.00/);
    await a.click("[data-section=transactions]");
    await a
      .locator("#playerRows")
      .getByText("Deposit", { exact: true })
      .waitFor();
    assert.match(await a.innerText("#playerRows"), /50.00/);
    await click(a, "tab:Players");
    console.log(
      "Player detail email, balance, results and transactions passed",
    );
    await click(a, "close");
    console.log("Simultaneous crash and site revenue passed");
    await click(c, "home");
    await click(c, "support");
    await c.selectOption("#topic", "Dispute");
    await c.fill("#msg", "Review this result");
    await click(c, "ticket");
    await click(a, "account");
    await click(a, "admin");
    for (const page of await a.evaluate(() => betaTabs)) {
      console.log("Loading", page);
      await click(a, "tab:" + page);
      await a.waitForFunction(
        (n) =>
          betaCurrent?.section === n &&
          document.querySelector("#betaRoot")?.textContent !== "Loading…",
        page,
      );
    }
    console.log("Beta tabs loaded");
    for (const page of await a.evaluate(() => finTabs)) {
      await click(a, "tab:" + page);
      assert.equal(
        await a.innerText("#admin .workspace h3:first-of-type"),
        page,
      );
    }
    await click(a, "tab:Disputes");
    await a.locator('[data-a^="respond:"]').first().click();
    await a.fill("#response", "Reviewed");
    await a.locator('[data-a^="answer:"]').click();
    await a.getByText("Reviewed", { exact: true }).waitFor();
    await click(c, "support");
    await c.getByText("Reviewed", { exact: true }).waitFor();
    await click(c, "close");
    await click(a, "tab:Settings");
    const maintenance = a.locator('[name="maintenance"]');
    await maintenance.check();
    await a.fill("[name=code]", testOTP.generate());
    await a.click("#config button");
    await a.waitForFunction(() => data.settings.maintenance === 1);
    await click(c, "free");
    await c.getByText(/Maintenance in progress/).waitFor();
    if (await c.locator("dialog").isVisible()) await click(c, "close");
    await maintenance.uncheck();
    await a.fill(
      "[name=code]",
      testOTP.generate({ timestamp: Date.now() + 30000 }),
    );
    await a.click("#config button");
    await a.waitForFunction(() => data.settings.maintenance === 0);
    await click(a, "tab:Live Matches");
    await click(c, "solo");
    await click(c, "play");
    await a.locator('[data-a^="watch:"]').first().click();
    await a.waitForSelector("#monitor:visible");
    await click(c, "leave");
    await click(a, "close");
    console.log("Dispute, reply, maintenance and spectator passed");
    await click(a, "free");
    await click(c, "solo");
    await click(c, "home");
    await click(c, "free");
    await a.waitForSelector("[data-a=leave]");
    await a.reload();
    await a.waitForSelector("[data-a=leave]");
    await a.getByText("Game over").waitFor();
    await click(a, "home");
    await click(a, "history");
    await a.locator('[data-a^="replay:"]').first().click();
    await a.waitForSelector("#seek");
    await click(a, "home");
    await click(a, "account");
    await click(a, "admin");
    await click(a, "tab:Emergency Controls");
    a.on("dialog", (d) => d.accept());
    await a.check("#stopfree");
    await a.fill("#stopNotice", "Free play temporarily paused");
    await a.fill("#stopCode", "invalid");
    await click(a, "stopSave");
    await a.getByText(/Invalid or used code/).waitFor();
    assert.ok(!(await a.evaluate(() => data.finance.manager.controls.free)));
    await a.waitForTimeout(31000);
    await a.fill(
      "#stopCode",
      testOTP.generate({ timestamp: Date.now() + 30000 }),
    );
    await click(a, "stopSave");
    await a.waitForFunction(() => data.finance.manager.controls.free);
    await c.waitForFunction(() => modeState.free);
    await click(c, "home");
    await click(c, "free");
    await c
      .locator("article")
      .getByText(/Free play temporarily paused/)
      .waitFor();
    await c
      .locator("article")
      .getByText(/Free Duel is temporarily unavailable/)
      .waitFor();
    console.log("Emergency control rejects invalid OTP and blocks free play");
    assert.deepEqual(errors, []);
    console.log("Free, reconnect, history, replay passed");
  } finally {
    child.kill();
    mock.close();
    await b?.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
