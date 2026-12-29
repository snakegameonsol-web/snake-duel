const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
(async () => {
  const child = spawn(process.execPath, ["server.js"], {
    env: {
      ...process.env,
      PORT: "19995",
      SNAKE_LOCAL: "1",
      DB_PATH: ":memory:",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let b;
  try {
    await new Promise((r) => child.stdout.once("data", r));
    b = await chromium.launch({ channel: "chrome" });
    const p = await b.newPage({
      viewport: { width: 390, height: 760 },
      hasTouch: true,
      isMobile: true,
    });
    p.setDefaultTimeout(5000);
    const origin = "http://127.0.0.1:19995/";
    await p.route("**/auth.js", (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: `
window.calls=[];
window.supabase={createClient:()=>({auth:{
onAuthStateChange(fn){window.eventFn=fn;fn('INITIAL_SESSION',null)},
signInWithPassword(){return {error:{code:'invalid_credentials'}}},
signUp(){return {data:{user:{identities:[]}}}},
resend(o){calls.push(o);return {}},
resetPasswordForEmail(email,o){calls.push(o);return {}},
updateUser(){calls.push('updated');return {}}
}})}`,
      }),
    );
    await p.addInitScript(() => (localStorage.duelGuide = "seen"));
    await p.goto(origin);
    await p.click("#account");
    const eye = p.locator('button[aria-controls="password"]');
    const confirmEye = p.locator('button[aria-controls="confirm"]');
    const kind = (id) => p.getAttribute("#" + id, "type");
    await p.fill("#password", "local-test");
    await eye.tap();
    assert.equal(await kind("password"), "text");
    await eye.tap();
    assert.equal(await kind("password"), "password");
    assert.equal(await p.inputValue("#password"), "local-test");
    await eye.tap();
    await p.fill("#email", "test@example.invalid");
    assert.equal(await p.locator("[value=resend]").count(), 0);
    await p.click("[data-view=signup]");
    assert.equal(await p.locator("[data-view=forgot]").count(), 0);
    assert.equal(await kind("password"), "password");
    await p.fill("#confirm", "local-test");
    await confirmEye.tap();
    assert.equal(await kind("confirm"), "text");
    assert.equal(await kind("password"), "password");
    await p.click("[value=resend]");
    await p.waitForFunction(() => document.querySelector("#confirm").value === "");
    assert.equal(await kind("confirm"), "password");
    await p.click("[data-view=signin]");
    await p.click("[data-view=forgot]");
    await p.click("[value=forgot]");
    await p.click("[data-view=signin]");
    await p.fill("#password", "test1234");
    await p.click("[value=signin]");
    assert.match(await p.innerText("#authStatus"), /incorrect/);
    await p.click("[data-view=signup]");
    await p.fill("#password", "test1234");
    await p.fill("#confirm", "test1234");
    await p.click("[value=signup]");
    assert.match(await p.innerText("#authStatus"), /already registered/);
    await p.evaluate(() => eventFn("PASSWORD_RECOVERY", null));
    await p.fill("#password", "newtest123");
    await p.fill("#confirm", "different");
    await p.click("[value=reset]");
    assert.match(await p.innerText("#authStatus"), /do not match/);
    await p.fill("#confirm", "newtest123");
    await p.click("[value=reset]");
    assert.deepEqual(await p.evaluate(() => window.calls), [
      {
        type: "signup",
        email: "test@example.invalid",
        options: { emailRedirectTo: origin },
      },
      { redirectTo: origin },
      "updated",
    ]);
    await p.goto(origin + "?error_code=otp_expired");
    assert.match(await p.innerText("#authStatus"), /expired/);
    await p.click("[data-a=close]");
    const turns = [];
    p.on("websocket", (w) =>
      w.on("framesent", ({ payload }) => {
        const m = JSON.parse(payload);
        if (m.type === "turn") turns.push(m.direction);
      }),
    );
    await p.goto(origin);
    await p.waitForFunction(() =>
      document.querySelector("#online").textContent.includes("online"),
    );
    for (const width of [320, 390, 812, 1536]) {
      await p.setViewportSize({ width, height: width === 812 ? 375 : 820 });
      await p.evaluate(() => {
        scores({ ...previous, timed: true, overtime: true,
          scores: [1, 5], speedMultipliers: [1.08, 1.4] });
      });
      assert.deepEqual(await p.locator(".snakeSpeed").allTextContents(), ["1.08x", "1.40x"]);
      assert.equal(await p.textContent(".scores b"), "Overtime");
      assert(await p.evaluate(() => {
        const rect = s => document.querySelector(s).getBoundingClientRect();
        const left = rect("#blue .snakeSpeed"), right = rect("#red .snakeSpeed");
        const mid = rect(".scores b");
        return left.right <= mid.left && mid.right <= right.left && right.right <= innerWidth;
      }));
    }
    await p.setViewportSize({width:390,height:760});
    await p.evaluate(() => preview());
    await p.click("[data-a=solo]");
    await p.click("[data-a=play]");
    await p.waitForSelector("#pad");
    assert.equal(await p.textContent("#blue .snakeSpeed"), "1.00x");
    assert.equal(await p.locator("#red .snakeSpeed").count(), 0);
    for (const [width, height] of [
      [375, 812],
      [360, 800],
      [812, 375],
      [760, 360],
      [390, 760],
    ]) {
      await p.setViewportSize({ width, height });
      const rect = await p.locator(".board").boundingBox();
      const pad = await p.locator("#pad").boundingBox();
      assert.ok(
        rect.x + rect.width <= pad.x + 1 ||
          rect.y + rect.height <= pad.y + 1 ||
          pad.x + pad.width <= rect.x + 1,
        JSON.stringify({ rect, pad }),
      );
    }
    await p.waitForSelector("#overlay", { state: "hidden" });
    for (const dir of ["up", "left", "down", "right"]) {
      const key = p.locator('[data-direction="' + dir + '"]');
      const rect = await key.boundingBox();
      assert(rect.y + rect.height <= 760);
      await key.tap();
      await p.waitForTimeout(210);
    }
    assert.deepEqual(turns, ["up", "left", "down", "right"]);
    console.log(
      "Mobile auth, duplicate signup, recovery and four direction taps passed",
    );
  } finally {
    await b?.close();
    child.kill();
  }
})();
