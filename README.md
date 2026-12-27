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
