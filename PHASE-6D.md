# Snake Duel · 6D development build

This isolated working copy starts from bc3cf7c. The original 6C site, repository and live round have not been updated. All evidence here comes from synthetic accounts and test credits. No player data is packaged.

## 1. Cohorts
Live Testing suggests 10, 20 and 50 new seats after the first five. This is a suggestion only. Selecting a new size does not start a round. Starting a new round still requires an explicit authorized action after pausing or closing the previous one. The cohort tests fill all three sizes locally and compare an existing player's wallets. Live enrollment is deferred.

## 2. Performance
The server encodes each state frame once per match. It skips stale state frames when a socket has over 64 KiB waiting to send. Results, accounting and control messages still use the existing delivery path. Static assets support conditional HTTP requests. The board uses the cached grid without repainting the background underneath. Verify battery, real mobile latency and long sessions with actual devices.

## 3. Capacity
Each local run starts one game server, a mock login service and simulated WebSocket players. All join public Free Duel, receive frames and finish matches. The test uses in-memory SQLite and loopback networking. It does not exercise hosted storage latency, cash duels, mobile devices, sustained play or real internet traffic. The ping statistic is the server's sampled round trip time. Use the measurements below only for comparison on this computer.

## 4. Fair play
Fair Play Review lists up to 50 pairs per query across currencies with at least five decisive credit matches in the last 24 hours and at least 90% of wins on one side. Each group is one pair and one currency. A burst of 20 reverse inputs in ten seconds can add a rate-limited risk audit entry. Existing movement validation, server outcomes and financial rules remain in force. Check receipts and replays before drawing conclusions. Small cohorts often play the same opponent.

## 5. Matchmaking
The waiting display adds an estimate once five public matches in the same mode have started in the last hour. It uses the median longer wait per pair over at most 30 starts, including offer time. The offer labels each ping and explains lower entries. Exact entry preference, mutual acceptance, the existing connection checks and rules stay unchanged. Skill grouping remains deferred until there is enough evidence about queue sizes and player performance.

## 6. Bug reports
Open Bug Reports for the seven-day UTC chart, unresolved critical count, matching text and category, participant-verified match details, and the last 50 status changes per issue going forward. The critical count depends on staff triage. Matching text is a review hint. Reports are never merged automatically.

## 7. Activity Trends
Charts use UTC. Visits count one signed-in player per day. Returning players visited on at least two days in 30 days. Mobile share uses player-days. New players use beta membership time. Average online time uses completed authenticated connections recorded from this build. Reconnects can split sessions and outages can omit sessions. Entry rankings count seats. Revenue is simulated commission plus draw proceeds, by currency. Periods are today, rolling seven days and rolling 30 days.

## 8. Backups
Manual encrypted downloads remain available in Backup Management. Optional scheduled archiving is disabled by default. It requires an existing private, persistent directory outside the project in DUEL_ARCHIVE_DIR and a separate secret in DUEL_ARCHIVE_PASSWORD (16–256 characters). Never commit the password or an archive. Use a location with verified durability and available space. No storage plan or cloud service has been provisioned.

When configured, the running server checks hourly. It attempts a new file on startup if due, then daily after success, retrying an hour after failure. Each snapshot is restored in memory before and after writing. Files use unique names and are never pruned automatically. Monitor space and retain separate copies. Snapshot generation is synchronous. Benchmark on a staging dataset before enabling during play.

For trusted exports only, provide BACKUP_PASSWORD privately and run `node server/vault.js path-to-export.enc` to verify in memory. To restore into a new disposable SQLite file, run `node server/backup.js path-to-export.enc new-file.sqlite`. This does not restore Supabase Auth, external service settings or the hosted database. Never point a rehearsal at production. Existing recovery and duplicate-entry checks remain covered by tests.

## 9. Installable web app
The manifest, app icons, supported-browser installation prompt and iOS instructions are included. The service worker handles failed navigations with a retry page. It does not cache accounts, balances or games. Playing requires a connection. HTTPS or localhost is required. Device installation and visual revisions based on tester comments are outstanding.

## 10. Launch Readiness
Refresh the panel to recalculate cross-round goals, completion, recorded refunds, settlement alerts, duplicate receipt groups, currency balances, unresolved critical issues, overall experience and backup evidence. Global financial checks include all site activity. The presence of matching refund receipts cannot prove that every interruption was classified correctly. Check incident eligibility separately. Manual reviews remain pending. No button enables real money.

## Reproduction
Use an isolated machine with Node.js 22.19, installed server dependencies and Chrome. From server, run npm ci, npm test, node stress.test.js, node browser.test.js --live, node auth.test.js, node browser.test.js --beta and node browser.test.js. Run node load.test.js separately for each client count. The optional replica test uses PG_TEST=1 with @electric-sql/pglite available on NODE_PATH. Do not pass production settings to test processes.

## Local results
- 22/22 automated tests passed including PostgreSQL emulation, simulated cohort changes, receipt association, aggregate metrics, review-only risk indicators, wait sampling, encrypted archive validation and rejection of damaged files.
- 35,000 simulated financial operations including 10,000 deposits, 5,000 withdrawals, 10,000 settlements, 5,000 refunds and 5,000 retries. USD, EUR and GBP each ended with zero difference and zero broken entries.
- Chrome with mock authentication covered the new admin tabs, mobile invitations, manifest icons, HTTP 304, offline retry, authentication, touch controls, free and credit results, double disconnect, disputed matches, spectator access and emergency controls. An early report scope error was fixed and the affected browser test passed on rerun.

### Final local capacity run

| Simulated clients | Completed duels | Peak server memory (MiB) | Event loop p95 (ms) | Ping p95 (ms) | Server errors |
|---:|---:|---:|---:|---:|---:|
| 10 | 5 | 195 | 22 | 40 | 0 |
| 50 | 25 | 205 | 21 | 65 | 0 |
| 100 | 50 | 215 | 22 | 92 | 0 |
| 500 | 250 | 257 | 39 | 327 | 0 |

At 500 clients, ping p95 reached 340 ms in an earlier run and 327 ms on the final build. Both exceed the existing 250 ms credit entry threshold. These results do not qualify the hosted service for 500 concurrent credit players.
