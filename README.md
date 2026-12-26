# Snake Duel

English-language test arcade. The web app, authoritative game engine and WebSocket endpoint run in a single Node process. Supabase Auth handles email. On Render, a server-only Supabase Postgres row stores a compressed snapshot of the SQLite working set. Local development uses a SQLite file. These contain the new profiles, games, replay frames, support inbox, simulated balances and site revenue. No payment provider, real deposit, cash withdrawal or redeemable prize is connected.

## Run locally

Use Node 22.19 or a compatible newer version with node:sqlite. In this directory run:

    npm ci --prefix server
    npm start --prefix server

Open http://localhost:10000/ in a browser. The single-player mode works without signing in. Opening index.html directly does not start a server. Use two distinct verified accounts in separate browser profiles to play a duel.

## Authentication and administration

- The existing public project URL and publishable key in supabase-config.js are defaults. To switch projects, supply SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY together. These settings are public in the browser. Never put a secret or service-role key there.
- Enable email sign-ups and Confirm email in Supabase Auth. Set Site URL to the deployed HTTPS origin and allow the exact root redirect URL with trailing slash. Add http://localhost:10000/ for local testing. Configure outgoing email and check sign-up, confirmation, sign-in, reset and delivery with a real inbox before inviting players.
- Set ADMIN_ID to the administrator's Supabase user UUID on the server. Restart and open Profile → Admin panel. Leave unset to disable. The panel displays the latest 500 players, 100 individual match results, 100 ledger entries, revenue by currency and 100 tickets prioritizing open issues. Blocking restricts access to account features and future matches. Support is an inbox without outgoing email.
- Previous Supabase match_history records are untouched. New game data starts in a separate SQLite database. The old SQL scripts and config.js are legacy files and are not needed for this build. There is no automatic import.

## Deploy the test arcade

The Render free web service runs from server/. Use Node 22.19+, one instance and the existing SUPABASE_SECRET_KEY server environment variable. Never put this key in a client file. Apply supabase/beta.sql once on a new Supabase project. Default app URL is https://snake-duel-match-server.onrender.com/ and GitHub Pages redirects there. Add the exact URL to Supabase Auth redirect settings. Verify public email delivery via custom SMTP before opening registration to external testers.

The free instance sleeps. Allow time for a cold start. The /health endpoint must report supabase. Persistent state is stored as one gzip-compressed JSON snapshot in public.snake_duel_beta with RLS and service-only privileges. This design is for a small test group only. Monitor database size and bandwidth. Each write replaces the whole snapshot with revision checking. A stale writer or storage error stops the instance to avoid overwriting data. Unsettled entries are returned on restart. Live games and queues are not recoverable. Existing match_history and local databases remain separate.

## Tests

    cd server
    node --test store.test.js replica.test.js
    node load.test.js
    node auth.test.js
    cd ..
    npm run browser --prefix server

Browser tests require Chrome and free ports 19991 and 19992. They use a local mock identity service, temporary in-memory balances and two isolated authenticated browser contexts. They do not send email or exercise a payment provider.

## Test credit rules

Use Wallet to simulate a deposit or withdrawal of at least 3.00 in USD, EUR or GBP. Each operation is capped at 1,000,000 units. Entry amounts use positive whole cents. Only identical currencies pair. Both players must accept the smaller entry within 15 seconds. A decline skips that pairing for the current search. Cancel and rejoin to reset. Reservations and settlement use SQLite transactions. The server rounds the 6% combined fee to the nearest cent. A draw credits 100% to the site, including simultaneous deaths and a double disconnect at timeout. Leaving forfeits the duel.

## Before considering real money

Keep the simulation separate. This code has no live payment switch. The operator still needs a confirmed jurisdiction, a country access policy, review of the rules and disclosures including the draw provision, provider approval for the exact business model, age and identity controls, responsible-play tools, verified payouts and reconciliation, fraud monitoring, support procedures, independent security testing and final legal/privacy documents. The existing English information pages describe only the test arcade.

## Test scope

The loopback load test uses ports 19987 and 19988, mock identity and in-memory storage. It checks 100 connections and 50 simultaneous free matches. It excludes hosted network latency, cloud snapshots and real email. Use a separate test database for any hosted load trial. The test wallet accepts unique request IDs and rejects conflicting replays. The per-account rate limit resets on process restart. Review independent session revocation, storage scalability, anti-automation and financial controls before moving beyond a small test group.
