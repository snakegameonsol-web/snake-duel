# Cash Sprint · 6D local build

The existing 6C online service has not been updated. This package contains source code, tests and documentation only. No hosted account, setting or credit balance was modified.

## Playing
Sign in, complete the existing test profile checks and select Cash Sprint. The server pairs players within the same currency and match type. Players must agree to the entry. Both start at the same speed. Each fruit increases the collecting snake’s speed independently, up to the movement cap. The three-minute clock starts after the countdown and excludes connection pauses. Play wraps through the four edges. Snakes can cross, jump over each other and cross their own bodies without being eliminated. Each fruit is worth one point. Simultaneous collection gives each player a point. If scores are level at zero, the next fruit that separates the scores decides the result. Overtime has no artificial draw timeout. The test-credit fee, refunds, reconnect window and forfeit policy are unchanged.

## Controls
Game Modes requires an unused six-digit Snake Duel authenticator code for each save. A code used at sign-in cannot be reused. Wait for the next code if needed. Cash Duel remains the global paid-play switch. Cash Sprint can be paused separately. Turning off both is not necessary to stop new paid matches. Changes do not interrupt ongoing games.

## Local evidence
- All 26 automated tests passed, including PostgreSQL emulation, four new sprint tests and existing finance and recovery checks.
- Two mock Chrome players entered a six-credit match each. The clocks showed 03:00. Reloading one client resumed at 02:55. Regulation ended level. Overtime ended at 03:02. One player won, one lost and the test fee was 0.72.
- Browser checks covered admin sorting, retained sidebar position, fresh and reused codes, notifications navigation, mode disable and restore, legacy duels, reconnects, history, mobile controls, admin pages and refunds. The UI test includes widths 390, 1024, 1280 and 1536 pixels. Device widths are simulated.
- Run npm test with the optional PG_TEST setup described in PHASE-6D.md. The additional browser switches are node browser.test.js --ui and node browser.test.js --sprint from server. The full-duration test takes over three minutes. Use local fixtures only.
