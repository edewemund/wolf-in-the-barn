# Project Instructions

## 1. Project Overview
- Project name: Wolf in the Barn
- Purpose: Online social-stealth party game. Wolves hide as sheep among farm-animal bots and must copy the animals when the bell rings; the farmer tries to shoot them. Built for streamer/clip appeal (spectators can see the wolves, the farmer can't).
- Target users: Friend groups playing online; streamers and their viewers.
- Current development stage: Playable online 2D browser version. Live since 2026-12-30, at https://wolfinthebarn.onrender.com since 2027-01-02 (the old address wolf-in-the-barn.onrender.com forwards there).

## 2. Technology Stack
- Server: Node.js (v26 verified), `ws` 8.x for WebSockets, built-in `http` for static files.
- Client: plain HTML/CSS/JavaScript, Canvas 2D, Web Audio (synthesized sounds, no audio files). No build step, no frameworks.
- Fonts: Google Fonts (Lilita One, Nunito), loaded from the web with system fallbacks.

## 3. Architecture
- `game.js`: authoritative simulation (server only). `CFG` at the top holds all tuning numbers. `Game` class: `step(dt)`, `input(pid,msg)`, `snapshot(pid)`, `takeEvents()`.
- Movement: `steer()` in `game.js` is the only function that moves an animal, for players and bots alike (speed limits, gradual starts/stops, smooth turning, a slow natural weave, easing off near the fence). `stepWolf` and `stepBot` only choose a heading and a speed. Never move a sheep any other way, or the wolf becomes visible again.
- Teams: `SPLITS` in `game.js` is the one table with shells per farmer and chicken goal for each "farmers v wolves"; `BEST` is the suggested split. `splitsFor(n)` feeds the lobby, `pickFarmers()` shares out the turns. Each farmer has their own entry in `game.guns` (shells, reload time, crosshair); `game.shells` is the total.
- Bells: quiet -> `warn` (2 s, in every snapshot, bots ignore it) -> `bell`. Bots start and stop a bell action at slightly different times (`CFG.react`, `CFG.resume`).
- Wolf key buttons: `#keys` in `index.html`; `renderKeys()` sets `data-state` (`ready`/`lit`/`off`) from `CUES` in `client.js`. Buttons and keyboard meet in `wants()`.
- Touch: `body.touch` switches on with a finger and off with a key or mouse click (`setTouch()`). The joystick sends `a` (an angle) in the `in` message; the farmer aims with the same joystick (`stickAim()`, once per frame) or by dragging, and fires with `#shoot`. The aim slow-down must treat every living animal alike, or it would hint at the wolf.
- `new Game(players, { ready, practice })`: `ready` = seconds to read the role card; `practice` = one wolf alone, steps in `stepPractice()`. A practice game belongs to the connection (`ws.practice`), not to a room.
- `snap.me` (`near`, `eat`) is private to that wolf. Never send it to anyone else.
- `server.js`: static file server for `public/` + WebSocket rooms (4-letter codes, max 10 players). `/KWPT` serves the same page as `/`; the client reads the code from the address. One loop per active room (`everyTick()`, 20 steps per real second; plain 50 ms timers run slow on Windows). Client messages are never trusted: check types before using a value, or one bad message can crash every room.
- Google: `robots.txt`, `sitemap.xml` and the "What is this game?" text on the start page (added 2027-01-01). Invite links are `noindex` (a header from `server.js`, and a meta tag from `client.js` on the static site). Don't add a canonical tag to `index.html`: invite links serve the same file, and some chat apps would turn them into the start page.
- Online there are two Render services, both in `render.yaml` and both deployed by a push to `main` (since 2027-01-02). `wolfinthebarn` is a static site serving `public/`; it never sleeps, and it is the address to share. `wolf-in-the-barn` is the free game server; it sleeps after about 15 minutes and answers 502 until awake, which made Google reject the page. On `*.onrender.com`, `client.js` connects to the game server (`SERVER`), wakes it on page load, and `go()` keeps trying for 2 minutes. `SITE_URL` makes the game server forward `/` and invite links to the static site. Locally one server does both jobs.
- Lost connections: a closed socket is not a goodbye. `lostConnection()` marks the player `away`; after `AWAY_MS` they leave the round and lose the host role, after `HOLD_MS` they leave the room. `comeBack()` returns the place to whoever has the player's secret `key` (kept in the browser's sessionStorage). Never send a key to anyone else. Leaving on purpose is the `leave` message. An away wolf is moved by `stepBot()`, so a disconnect is invisible to farmers.
- `public/client.js`: lobby UI, input, rendering, interpolation, sounds. Draws whatever snapshots say; makes no game decisions.
- Credit on the start page: "Built by Eddy" and an Eddy City button. The address is `EDDY_CITY` in `client.js`; empty means "coming soon". The user will give the public, view-only address later. Never link a private version.
- `public/audio.js`: `window.Sound`, all music, ambience and effects, generated with Web Audio (no files; see `docs/CREDITS.md`). Animal noises are random per browser and must stay unrelated to who the wolf is. `Sound.probe()` reports the output level for tests.
- `test/sim-test.js`: headless rule tests for `game.js`.
- `test/motion.js`: measures player and bot walking side by side. `node test/motion.js [other-game.js]` prints the table; `sim-test.js` fails if they drift apart.
- `test/balance.js`: plays scripted wolves against scripted farmers and prints win rates for every split. Run it after changing any number in `CFG` or `SPLITS`. `node test/balance.js search 2 5` tries shells and goals for one split.
- `public/qrcode.js`: third-party QR library (MIT), don't edit. `public/preview.png`: picture for chat apps, a screenshot of the game with a title.
- `test/server-test.js`: starts the real server on port 3987 and tests it over HTTP/WebSocket (multi-wolf, mid-round join, farmer quitting, hostile input).
- Data flow: client sends inputs (`in`, `lie`, `cur`, `shoot`; around the round `create`, `join`, `peek`, `resume`, `leave`, `settings`, `start`, `practice`, `ping`) -> server simulates -> server sends a per-player `s` snapshot every tick plus `ev` events (`bell`, `shot`, `eat`) and `over`.
- Anti-cheat rule: `snapshot(pid)` filters hidden info per role. A farmer's snapshot never contains which living sheep is a wolf (only their own shells and the other farmers' crosshairs). A test swaps the wolf to another sheep and checks the farmer's data stays identical, and that no new fields appear (no speed, inputs or `wantLie`). Keep it that way for any new feature.

## 4. Development Commands
- Install: `npm install`
- Run: `npm start` (http://localhost:3000; prints LAN addresses for friends on the same Wi-Fi). `PORT` env var overrides the port.
- Play online (public link): `powershell -ExecutionPolicy Bypass -File .\play-online.ps1` (starts server + Cloudflare quick tunnel; link changes each run; works only while the PC is on).
- Test: `npm test`
- Lint/type-check: none.
- From the parent folder, `.claude/launch.json` entry `wolf-server` starts it for the Claude browser preview.

## 5. Feature Status
- Implemented and verified (unit tests + two-tab browser test, 2026-12-16): rooms/lobby/join by code; host picks 1-3 wolves; farmer rotates each round; extra players spectate and see wolves; bot AI (graze, wander); bells (freeze, lie down, trough, scatter) with random bot reaction delay; wolf move/run/lie/eat; farmer shooting with shells and cooldown; farmer wins by catching all wolves or when time runs out, wolves by eating enough chickens or when shells run out; farmer cursor shown to others; disconnect handling; end screen with wolf reveal.
- Stage 1 of `PLAN.md` (shared movement, natural wandering, bell warnings, key buttons, one more shell): implemented and verified with tests and a two-tab round, 2026-12-30. Live since 2026-12-31, with Stages 2-4.
- Stage 2 (goal pill, role cards, `ready` time, eat hint, solo practice): implemented and tested 2026-12-31. No pig role: the user meant the wolves.
- Stage 3 (ambience, music, volume, mute): implemented 2026-12-31. Signal levels tested; nobody has judged it by ear yet.
- Stage 4 (phone layout, joystick, drag to aim): implemented 2026-12-31, tested with emulated touch only.
- Stage 5 (invite links, QR code, reconnecting, several farmers, fair splits for 2-10 players): implemented 2026-12-31, tested with automated tests and six separate headless browsers, not on real phones. Live since 2026-12-31, checked there with a six-player round. It replaces "host picks 1-3 wolves" and "extra players spectate" above; only people who join mid-round spectate now.
- Implemented but not yet verified by a real multi-person playtest: game balance (timings, speeds, shells, chicken goal). Multi-wolf rounds and mid-round joining pass automated tests (2026-12-30).
- Planned: playtest-driven tuning, emotes, better art, then possible Godot 3D version (Stages 3-7 of the plan).

## 6. Development Principles
- Understand existing code before changing it.
- Preserve working functionality.
- Avoid unnecessary dependencies.
- Prefer small, maintainable changes.
- Server is the source of truth; clients only send inputs and draw.
- Explain new concepts (game loop, state machines, netcode) before using them.

## 7. Testing and Verification
- Run `npm test` after changing `game.js` or `server.js`.
- For client/server changes: `npm start`, open two browser tabs, create + join a room, play a round in each role.
- Report untested functionality honestly.

## 8. Important Decisions
- 2026-12-16: Build a complete online 2D browser game first (user's choice) instead of Godot 3D. Reason: Node already installed, playable with friends quickly; Godot remains an option later.
- Authoritative server with per-role snapshots, so nobody can find the wolf by reading network data.
- Wolf eating is sticky to the first chicken targeted (prevents progress resets when chickens cluster).
- 2026-12-30: The trough bell is a run (bots gallop, then walk the last bit) because walking could not reach it in 9 s and players had no matching speed.
- 2026-12-31: When time runs out the farmer wins (`CFG.dawnWinner`), because in simulations a wolf that just hid won 80-90% of rounds. Default chosen while the user was asleep; they have not confirmed it yet.
- 2026-12-31: No game skills installed. Read three from gamedev-skills/awesome-gamedev-agent-skills (Apache-2.0) and only borrowed ideas; their code targets other engines.
- 2026-12-31: The user chose teams where everybody plays and the host picks the split, with fewer shells per farmer when there are more farmers. The numbers in `SPLITS` come from simulation, aiming at about 50% for average players. 1 v 5 is left out: even with 8 shells the farmer won 37%.
- 2026-12-31: A late shot at an animal a teammate shot less than 0.6 s earlier costs nothing.
- No eat-progress bar: the shaking chicken is the intended tell for the farmer.

## 9. Known Limitations
- Online only via a temporary Cloudflare quick tunnel (cloudflared installed 2026-12-16 via winget): PC must stay on, link changes each run. On 2026-12-30 two quick tunnels registered but their names never appeared in public DNS, so check the name resolves publicly before sharing a link.
- Permanent hosting: code is in the public GitHub repo `edewemund/wolf-in-the-barn` with `render.yaml` for Render's free plan. Live at https://wolf-in-the-barn.onrender.com (free plan, Singapore), verified with a two-player round 2026-12-30. Pushing to `main` should redeploy the live game, so run `npm test` first. The free server sleeps when idle, and a restart drops all rooms. GitHub Pages cannot run this game (it needs a live Node server).
- Some networks block QUIC/UDP, so cloudflared uses `--protocol http2` (verified 2026-12-16).
- A server restart (every deploy, or the free server falling asleep) still closes all rooms.
- Good farmers beat good wolves in 90%+ of simulated rounds, in every split.
- Walking now matches the bots in measurements, but a player can still give themselves away by habits (never pausing, heading straight for chickens). That is the intended game; tune after playtests.
- Phones: tested only with an emulated phone in Edge (844x390 and 667x375), never on a real one. Reconnecting after switching apps is tested by cutting the connection, not on a real phone.

## 10. Token Efficiency
- Inspect only relevant files.
- Avoid repeated investigation.
- Batch related commands.
- Summarise large outputs.
- Never sacrifice correctness to save tokens.

---
Keep this document concise, accurate and updated.
Never invent architecture or claim unimplemented features exist.
