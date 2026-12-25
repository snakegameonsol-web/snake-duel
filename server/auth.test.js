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
    stdio: "inherit",
  });
  let b;
  try {
    b = await chromium.launch({ channel: "chrome" });
    const p = await b.newPage();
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
signUp(){return {data:{}}},
resend(o){calls.push(o);return {}},
resetPasswordForEmail(email,o){calls.push(o);return {}},
updateUser(){calls.push('updated');return {}}
}})}`,
      }),
    );
    await p.goto(origin);
    await p.click("#account");
    await p.fill("#email", "test@example.invalid");
    await p.click("[value=resend]");
    await p.click("[value=forgot]");
    await p.fill("#password", "test1234");
    await p.click("[value=signin]");
    assert.match(await p.innerText("#authStatus"), /incorrect/);
    await p.click("[value=signup]");
    assert.match(await p.innerText("#authStatus"), /Signing up again/);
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
    console.log("Auth form tests passed");
  } finally {
    await b?.close();
    child.kill();
  }
})();
