# Project Instructions

## 1. Project Overview
- Project name: Wolf in the Barn
- Purpose: Online social-stealth party game. Wolves hide as sheep among farm-animal bots and must copy the animals when the bell rings; the farmer tries to shoot them. Built for streamer/clip appeal (spectators can see the wolves, the farmer can't).
- Target users: Friend groups playing online; streamers and their viewers.
- Current development stage: Playable online 2D browser version (v0.1). Live at https://wolf-in-the-barn.onrender.com since 2026-12-30.

## 2. Technology Stack
- Server: Node.js (v26 verified), `ws` 8.x for WebSockets, built-in `http` for static files.
- Client: plain HTML/CSS/JavaScript, Canvas 2D, Web Audio (synthesized sounds, no audio files). No build step, no frameworks.
- Fonts: Google Fonts (Lilita One, Nunito), loaded from the web with system fallbacks.

## 3. Architecture
- `game.js`: authoritative simulation (server only). `CFG` at the top holds all tuning numbers. `Game` class: `step(dt)`, `input(pid,msg)`, `snapshot(pid)`, `takeEvents()`.
- `server.js`: static file server for `public/` + WebSocket rooms (4-letter codes, max 10 players). One `setInterval` loop per active room at `CFG.tickRate` (20 Hz).
- `public/client.js`: lobby UI, input, rendering, interpolation, sounds. Draws whatever snapshots say; makes no game decisions.
- `test/sim-test.js`: headless rule tests for `game.js`.
- `test/server-test.js`: starts the real server on port 3987 and tests it over HTTP/WebSocket (multi-wolf, mid-round join, farmer quitting, hostile input).
- Data flow: client sends inputs (`in`, `lie`, `cur`, `shoot`) -> server simulates -> server sends a per-player `s` snapshot every tick plus `ev` events (`bell`, `shot`, `eat`) and `over`.
- Anti-cheat rule: `snapshot(pid)` filters hidden info per role. The farmer's snapshot never contains which living sheep is a wolf. Keep it that way for any new feature.

## 4. Development Commands
- Install: `npm install`
- Run: `npm start` (http://localhost:3000; prints LAN addresses for friends on the same Wi-Fi). `PORT` env var overrides the port.
- Play online (public link): `powershell -ExecutionPolicy Bypass -File .\play-online.ps1` (starts server + Cloudflare quick tunnel; link changes each run; works only while the PC is on).
- Test: `npm test`
- Lint/type-check: none.
- From the parent folder, `.claude/launch.json` entry `wolf-server` starts it for the Claude browser preview.

## 5. Feature Status
- Implemented and verified (unit tests + two-tab browser test, 2026-12-16): rooms/lobby/join by code; host picks 1-3 wolves; farmer rotates each round; extra players spectate and see wolves; bot AI (graze, wander); bells (freeze, lie down, trough, scatter) with random bot reaction delay; wolf move/run/lie/eat; farmer shooting with shells and cooldown; win by catching all wolves / eating chickens / out of shells / timer; farmer cursor shown to others; disconnect handling; end screen with wolf reveal.
- Implemented but not yet verified by a real multi-person playtest: game balance (timings, speeds, shells, chicken goal). Multi-wolf rounds and mid-round joining pass automated tests (2026-12-30).
- Planned: internet hosting, playtest-driven tuning, emotes, better art, then possible Godot 3D version (Stages 3-7 of the plan).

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
- No eat-progress bar: the shaking chicken is the intended tell for the farmer.

## 9. Known Limitations
- Online only via a temporary Cloudflare quick tunnel (cloudflared installed 2026-12-16 via winget): PC must stay on, link changes each run. On 2026-12-30 two quick tunnels registered but their names never appeared in public DNS, so check the name resolves publicly before sharing a link.
- Permanent hosting: code is in the public GitHub repo `edewemund/wolf-in-the-barn` with `render.yaml` for Render's free plan. Live at https://wolf-in-the-barn.onrender.com (free plan, Singapore), verified with a two-player round 2026-12-30. Pushing to `main` should redeploy the live game, so run `npm test` first. The free server sleeps when idle, and a restart drops all rooms. GitHub Pages cannot run this game (it needs a live Node server).
- Some networks block QUIC/UDP, so cloudflared uses `--protocol http2` (verified 2026-12-16).
- No reconnect: a dropped connection returns the player to the home screen.
- Keyboard movement is smoother than bot movement; may be too easy to spot. Tune after playtests.

## 10. Token Efficiency
- Inspect only relevant files.
- Avoid repeated investigation.
- Batch related commands.
- Summarise large outputs.
- Never sacrifice correctness to save tokens.

---
Keep this document concise, accurate and updated.
Never invent architecture or claim unimplemented features exist.
