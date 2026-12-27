# Snake Duel

English-language test arcade. The web app, authoritative game engine and WebSocket endpoint run in a single Node process. Supabase Auth handles email. On Render, private PostgreSQL tables store per-row changes from a single SQLite working set. Local development uses a SQLite file. These contain the new profiles, games, replay frames, support inbox, simulated balances and site revenue. No payment provider, real deposit, cash withdrawal or redeemable prize is connected.

## Run locally

Use Node 22.19 or a compatible newer version with node:sqlite. In this directory run:

    npm ci --prefix server
    npm start --prefix server

Open http://localhost:10000/ in a browser. The single-player mode works without signing in. Opening index.html directly does not start a server. Use two distinct verified accounts in separate browser profiles to play a duel.

## Authentication and administration

- The existing public project URL and publishable key in supabase-config.js are defaults. To switch projects, supply SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY together. These settings are public in the browser. Never put a secret or service-role key there.
- Enable email sign-ups and Confirm email in Supabase Auth. Set Site URL to the deployed HTTPS origin and allow the exact root redirect URL with trailing slash. Add http://localhost:10000/ for local testing. Configure outgoing email and check sign-up, confirmation, sign-in, reset and delivery with a real inbox before inviting players.
- Set ADMIN_ID to the administrator's Supabase user UUID on the server. Restart and open Profile → Admin panel. Leave unset to disable. The panel displays the latest 500 players, 100 individual match results, 100 ledger entries, revenue by currency and 100 tickets prioritizing open issues. Blocking restricts access to account features and future matches. Replies appear in the player's Support inbox. Review alerts manually. Shared networks or repeated opponents alone do not prove abuse.
- Previous Supabase match_history records are untouched. New game data starts in a separate SQLite database. The old SQL scripts and config.js are legacy files and are not needed for this build. There is no automatic import.

## Deploy the test arcade

The Render free web service runs from server/. Use Node 22.19+, one instance and the existing SUPABASE_SECRET_KEY server environment variable. Never put this key in a client file. Apply supabase/beta.sql once on a new Supabase project, then supabase/arena.sql. Existing beta projects need arena.sql. Then apply supabase/community.sql once before deploying this release. Existing arena-v2 installations only need community.sql. Default app URL is https://snake-duel-match-server.onrender.com/ and GitHub Pages redirects there. Add the exact URL to Supabase Auth redirect settings. Verify public email delivery via custom SMTP before opening registration to external testers.

The free instance sleeps. Allow time for a cold start. The /health endpoint must report supabase. First startup imports and verifies the old snapshot. The previous payload remains in public.snake_duel_beta. Do not roll back to the legacy server after migration. The first commit each UTC day saves a seven-day rolling backup in duel.backups. This is in the same database, so it does not protect against project loss. This design is for a small test group only. Monitor database size and bandwidth. Each batch commits changed rows through the service-only duel_sync function with revision checking. A stale writer or storage error stops the instance to avoid overwriting data. Unsettled entries are returned on restart. Live games and queues are not recoverable. Existing match_history and local databases remain separate.

## Tests

    cd server
    # For the PostgreSQL migration test, install @electric-sql/pglite locally and set PG_TEST=1.
    node --test store.test.js replica.test.js community.test.js
    node load.test.js
    node auth.test.js
    cd ..
    npm run browser --prefix server

Browser tests require Chrome and free ports 19991 and 19992. They use a local mock identity service, temporary in-memory balances and two isolated authenticated browser contexts. They do not send email or exercise a payment provider.

## Test credit rules

Use Wallet to simulate a deposit or withdrawal of at least 3.00 in USD, EUR or GBP. Each operation is capped at 1,000,000 units. Entry amounts use positive whole cents. Only identical currencies pair. Both players must accept the smaller entry within 15 seconds. A decline skips that pairing for the current search. Cancel and rejoin to reset. Reservations and settlement use SQLite transactions. The server rounds the 6% combined fee to the nearest cent. A draw credits 100% to the site, including simultaneous deaths. Double disconnects and technical cancellations refund both entries without a fee. The default 6% fee is locked at match start. Settings changes clear pending offers. Leaving forfeits the duel.

## Before considering real money

Keep the simulation separate. This code has no live payment switch. The operator still needs a confirmed jurisdiction, a country access policy, review of the rules and disclosures including the draw provision, provider approval for the exact business model, age and identity controls, responsible-play tools, verified payouts and reconciliation, fraud monitoring, support procedures, independent security testing and final legal/privacy documents. The existing English information pages describe only the test arcade.

## Test scope

The loopback load test uses ports 19987 and 19988, mock identity and in-memory storage. It checks 140 connections and 70 simultaneous free matches. It excludes hosted network latency, cloud snapshots and real email. Use a separate test database for any hosted load trial. The test wallet accepts unique request IDs and rejects conflicting replays. The per-account rate limit resets on process restart. Review independent session revocation, storage scalability, anti-automation and financial controls before moving beyond a small test group.

## Progression and friends

The first startup awards base XP from completed history once. Old Free games lack a private flag and count toward profile progress only, outside the competitive boards. No retroactive challenge rewards. New private matches are free and excluded from competitive progression. A player who abandons a run receives no XP. Daily periods start at 00:00 UTC and weeks start Monday. Level L requires 25 × (L − 1) × (L + 2) total XP. Manual adjustments affect unlocks but do not rewrite earned competitive XP. Up to 80 in-app notifications are retained per player. Direct invitations last 45 seconds. No free-text player messaging.

## Phase 6A simulation

Use Wallet → Identity and fictional data. The default region permits simulated play at 18+. IP geolocation is approximate (ZZ means unknown). Configure stricter rules in Country Restrictions. No document upload, payment connector or production identity verification is available. Use Overview to create a test deposit, choose Processing and then Completed or Failed. Review withdrawals in Admin → Withdrawals. Rejection or cancellation releases the reservation. Amounts in CSV files are in cents. UTC limits use Monday as the start of a week. Session minutes measure elapsed time from the first paid entry in a 24-hour window. Test entry defaults to 1–100. Older custom settings are retained. Ping must be at most 250 ms.

The first admin login requires authenticator enrollment. Use a trusted device and save recovery codes offline. Wallet → Security enables this for other players. Withdrawals need a fresh code. Recovery codes are single-use sign-in credentials. The game verifies the second factor separately from Supabase Auth. Supabase native recovery, email confirmation and password policies are managed in that project. The game cannot enforce MFA on direct calls to Supabase Auth. Keep ARENA_MFA_KEY stable and private. It defaults to the server Supabase secret in hosted mode or the adjacent .mfa-key file locally. Back up the key separately before rotation. Losing or changing it can lock users out.

Run node server/monitor.js followed by the site URL for a one-time check. Reconciliation runs every minute while awake. The server reports handled message exceptions since startup and financial integrity at /health. No external alert subscription is active. Financial Dashboard exports a password-encrypted snapshot on demand. Save it outside the project. It excludes Supabase Auth and server secrets. For offline recovery on a trusted machine set BACKUP_PASSWORD privately in the process environment and run node server/backup.js snapshot.enc new-file.sqlite. Restore only your own trusted snapshots. Existing files are never replaced. Verify the receipt count and keep the restored database private. This does not write to hosted PostgreSQL.

## Phase 6B operations

Only test credits are supported. A private link opens a confirmation dialog. Copying a link never changes public matchmaking. Use Start waiting on the host device and Join private duel on the invited device. Dismiss or cancel to leave. Private games award no ranking points.

Wallet → Security supports replacing an authenticator. Enter the current code or an unused recovery code, then confirm the new device. Keep the old app until confirmation succeeds. Save the replacement codes privately. If the phone is lost, use a recovery code to sign in and a second one to authorize the replacement. Without any remaining proof of possession, there is no automatic reset. In-game security checks do not replace Supabase Auth policies.

Emergency Controls pauses new operations only. Pausing game registration disables the site's sign-up action and prevents creation of new non-admin game profiles. It does not change Supabase project settings. Keep the notice short and in English. The separate Settings maintenance switch also blocks new games. Use a fresh code for each protected change. Players may cancel pending requests. For a suspected issue, pause new games and operations, allow active games to settle, then examine Reconciliation, Connection Logs, Match Review and the audit trail. Review indicators manually. Timing patterns and network flags do not establish cheating.

### Recovery drill

1. Download a fresh encrypted file from Backup Management with a unique passphrase. The server checks the decrypted snapshot in memory against every exported table. Check that the download completed. The timestamp is for the verified export, not proof of a saved file. The automatic database backup is separate.
2. Use the offline restore command in the 6A section. Preserve the original encrypted file, the MFA key and the previous database. Do not upload them to source control.
3. On an isolated local instance with cloud mode disabled, set DB_PATH to the new file and use the matching MFA key. Check users, game history, holds, balances and receipts. Restart recovery refunds outstanding entries once. Confirm zero differences for all three currencies. Never point a second game server at the live database.
4. A hosted recovery requires a separate database recovery procedure and an independent Supabase Auth recovery. Do not overwrite the live project during a drill.

### Repeatable tests

From server, run npm test, node browser.test.js, node auth.test.js and node stress.test.js. For the PostgreSQL test install PGlite in an isolated test environment and set PG_TEST=1. Run node load.test.js N separately for N = 100, 200, 300, 400, 500. Only the local in-memory load harness allows 500 loopback connections from one source. The hosted per-network limit remains 150 per minute. Metrics sample the server process. CPU is cumulative process time in seconds. Load tests use synthetic free duels with mock login and no hosted database traffic. The financial test runs in memory with synthetic authenticator time and real settlement logic.

## Phase 6C development

No live cohort has been enrolled as part of deployment. Existing profiles keep their access and balances. New non-admin game profiles receive a one-time 100.00 test grant in each wallet. The default daily 500.00 cap per currency includes gifts, welcome credit and completed deposits, measured on the UTC calendar. Reversals do not reset this cap. Personal limits can lower deposit availability. Corrections, match payouts and refunds are separate. The high-volume test uses a higher isolated cap to exercise the settlement pipeline. The beta tests cover the production default.

### Admin tools

Game Modes independently pauses Single Player, Practice vs Bot, Free Duel (including private games) and Cash Duel. The switches require a fresh authenticator code. Existing games keep their terms. Availability is checked on the server at match creation. The browser remembers the last observed status and announces reactivation on that browser. Maintenance and Emergency Controls also apply.

Beta Management preserves open access by default. Switch to Invite Only to require a beta code after email authentication, or Private for invitations assigned to a specific Supabase Auth user ID. A zero capacity means unlimited places. Capacity counts beta profiles created since this release, across rounds. New rounds expire previous invitations without clearing balances or granting credits again. Existing profiles keep access, including accounts created before invitation mode. Guest solo and practice remain open unless paused. These gates govern game admission, not account creation at the external identity provider. No invitation email is sent automatically.

Archive searches profiles by name or ID and games or receipts by reference or ID. Wallet receipt searches are paged. CSV downloads of receipts contain the current page in cents. Business Dashboard amounts are simulated units. The working database size is local SQLite usage, not hosted billing or provider quotas. Login activity counts one visit per account per UTC day. The fixed 1/7/30-day columns end at the selected end date. Return rate counts accounts seen on multiple days within the selected window. Device shares and country counts use visits. Queue times cover matched public searches. All new visit, connection, duration, personal and queue metrics start at rollout. Daily performance and private session history are not retroactively reconstructed.

Run node browser.test.js --beta for separate mode, reactivation and win/loss checks. Run node browser.test.js and node auth.test.js for the longer multiplayer and mobile flows. The mock accounts, OTP secrets and funds used by these scripts are local fixtures.

### Live testing remains pending

When authorized, collect opt-in feedback from cohorts of 5, 10, 20 and 50. Check mobile and desktop layouts, login and email delivery, wireless handoffs, app backgrounding, sleep, interruptions and reconnection on physical devices. Keep credit-only play visible. Review every disputed payout, unresolved critical issue and resource limit before increasing the group. Record at least 500 credit games, 100 free games and 20 disconnect scenarios. Report sample sizes, completion rate, refund correctness, duplicate settlements, reconciliation by currency and mean satisfaction. Mark insufficient data explicitly. Do not infer hosted capacity from loopback tests.
