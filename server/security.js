"use strict";
const crypto = require("node:crypto"),
  OTP = require("otpauth"),
  QR = require("qrcode"),
  fs = require("node:fs");
const hash = (x) => crypto.createHash("sha256").update(x).digest("hex");
const random = () => crypto.randomBytes(32).toString("hex");
let master;
function key() {
  if (master) return master;
  let seed = process.env.ARENA_MFA_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!seed) {
    if (process.env.RENDER === "true" || process.env.ARENA_CLOUD === "1")
      throw Error("Missing MFA key");
    if (process.env.DB_PATH === ":memory:") seed = random();
    else {
      const file = (process.env.DB_PATH || "arena.sqlite") + ".mfa-key";
      if (!fs.existsSync(file))
        fs.writeFileSync(file, random(), { flag: "wx", mode: 0o600 });
      seed = fs.readFileSync(file, "utf8");
    }
  }
  master = crypto.hkdfSync(
    "sha256",
    seed,
    "snake-duel",
    "authenticator/v1",
    32,
  );
  return master;
}
function protect(id, secret) {
  const iv = crypto.randomBytes(12),
    cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(id));
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}
function reveal(id, blob) {
  const raw = Buffer.from(blob, "base64"),
    cipher = crypto.createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([
    cipher.update(raw.subarray(28)),
    cipher.final(),
  ]).toString();
}
const totp = (id, s) =>
  new OTP.TOTP({
    issuer: "Snake Duel",
    label: id,
    secret: OTP.Secret.fromBase32(s),
    period: 30,
    digits: 6,
  });
module.exports = ({ get, put, check, audit, club, admin }) => {
  function prepare(c, token, device) {
    const id = c.authID;
    let sid = token;
    try {
      sid =
        JSON.parse(Buffer.from(token.split(".")[1], "base64url")).session_id ||
        token;
    } catch {}
    c.sid = hash(sid);
    c.device = hash(String(device || c.sid));
    const state = get(id, "security", { sessions: [], history: [] });
    check(
      !state.sessions.some((s) => s.sid === c.sid && s.revoked),
      "This session was revoked. Sign in again.",
    );
    const recent = state.sessions.find(
      (s) => s.sid === c.sid && s.device === c.device && s.expires > Date.now(),
    );
    const mfa = get(id, "factor");
    return mfa ? (!recent || !recent.verified ? "verify" : "") : "";
  }
  function register(c) {
    const id = c.authID,
      s = get(id, "security", { sessions: [], history: [] });
    const prior = s.sessions.find((v) => v.sid === c.sid);
    check(!prior?.revoked, "Session revoked.");
    if (!prior) {
      if (!s.history.some((x) => x.device === c.device))
        club.notify(id, "New device sign-in · " + c.agent + " · " + c.country);
      s.history.unshift({
        agent: c.agent,
        country: c.country,
        at: Date.now(),
        device: c.device,
      });
      s.history = s.history.slice(0, 40);
    }
    s.sessions = s.sessions.filter(
      (v) => v.sid !== c.sid && v.expires > Date.now(),
    );
    s.sessions.unshift({
      sid: c.sid,
      device: c.device,
      agent: c.agent,
      country: c.country,
      at: Date.now(),
      expires: Date.now() + 3600000,
      verified: !!get(id, "factor"),
    });
    put(id, "security", s);
  }
  async function setup(c, replace = false) {
    check(replace || !get(c.authID, "factor"), "Already enrolled.");
    c.replacing = replace ? get(c.authID, "factor").secret : null;
    c.seed = new OTP.Secret({ size: 20 }).base32;
    c.deadline = Date.now() + 300000;
    const otp = totp(club.identify(c.authID), c.seed);
    return {
      type: "factor",
      stage: "setup",
      secret: c.seed,
      qr: await QR.toDataURL(otp.toString(), { width: 210, margin: 2 }),
    };
  }
  function validate(c, value, allowRecovery = false, replace = false) {
    if (replace)
      check(
        c.replacing && get(c.authID, "factor")?.secret === c.replacing,
        "Restart setup.",
      );
    const id = c.authID,
      now = Date.now(),
      f = replace ? null : get(id, "factor"),
      attempts = get(id, "attempts", []);
    const recent = attempts.filter((x) => x > now - 300000);
    check(recent.length < 5, "Too many attempts. Try again in five minutes.");
    check(f || (c.seed && c.deadline > now), "Set up an authenticator first.");
    const code = typeof value === "string" ? value.trim().slice(0, 50) : "";
    const index = allowRecovery && f ? f.codes.indexOf(hash(code)) : -1;
    const delta = /^\d{6}$/.test(code)
      ? totp(id, f ? reveal(id, f.secret) : c.seed).validate({
          token: code,
          window: 1,
          timestamp: now,
        })
      : null;
    const step = Math.floor(now / 30000) + (delta ?? 0);
    if (index < 0 && (delta === null || step <= (f?.last || 0))) {
      if (recent.length === 4)
        club.notify(
          id,
          "Five failed authenticator checks. Verification locked for five minutes.",
        );
      put(id, "attempts", [...recent, now]);
      audit(id, "Risk · invalid second factor", c.country);
      if (delta !== null)
        throw Error(
          "This code was already used. Wait for a new code in your authenticator.",
        );
      throw Error("Invalid or used code. Wait for the next code.");
    }
    put(id, "attempts", []);
    let codes;
    if (!f) {
      codes = Array.from({ length: 8 }, () =>
        crypto.randomBytes(10).toString("hex"),
      );
      put(id, "factor", {
        secret: protect(id, c.seed),
        codes: codes.map(hash),
        last: step,
      });
      delete c.seed;
      delete c.replacing;
      if (replace) {
        const s = get(id, "security");
        for (const session of s.sessions)
          if (session.sid !== c.sid) session.verified = false;
        put(id, "security", s);
        club.notify(id, "Authenticator changed. Old recovery codes disabled.");
      }
      audit(id, "Authenticator enabled", c.country);
    } else {
      if (index >= 0) {
        f.codes.splice(index, 1);
        audit(id, "Recovery code used", c.country);
        club.notify(
          id,
          "A recovery code was used. Remaining: " + f.codes.length,
        );
      } else f.last = step;
      put(id, "factor", f);
    }
    return codes;
  }
  function revoke(id, sid) {
    const s = get(id, "security");
    check(s);
    for (const session of s.sessions)
      if (!sid || session.sid === sid) {
        session.revoked = true;
        session.expires = Date.now() + 90 * 86400000;
      }
    put(id, "security", s);
    audit(id, "Session revoked", sid || "All");
  }
  function summary(id) {
    const s = get(id, "security", { sessions: [], history: [] });
    return {
      enrolled: !!get(id, "factor"),
      sessions: s.sessions
        .filter((x) => !x.revoked && x.expires > Date.now())
        .map(({ sid, country, agent, at }) => ({ sid, country, agent, at })),
      history: s.history.map(({ country, agent, at }) => ({
        country,
        agent,
        at,
      })),
    };
  }
  return {
    regenerate(c, code) {
      validate(c, code);
      const id = c.authID,
        f = get(id, "factor");
      const codes = Array.from({ length: 8 }, () =>
        crypto.randomBytes(10).toString("hex"),
      );
      f.codes = codes.map(hash);
      put(id, "factor", f);
      audit(id, "Recovery codes replaced", c.country);
      club.notify(id, "New recovery codes generated.");
      return codes;
    },
    prepare,
    register,
    setup,
    validate,
    revoke,
    summary,
    required: (id) => admin(id) && !get(id, "factor"),
  };
};
