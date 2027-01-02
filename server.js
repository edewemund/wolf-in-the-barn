// Wolf in the Barn - web server + multiplayer rooms.
// Serves the files in /public and runs one game simulation per room.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { randomUUID } = require('crypto');
const { WebSocketServer } = require('ws');
const { Game, CFG, HELP, splitsFor, pickFarmers } = require('./game');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8' };
const SITE_URL = process.env.SITE_URL || ''; // set online: players belong on the static site, so send them there
const MAX_PLAYERS = 10;
const MAX_MSGS = 100;      // messages per second from one player; the game itself sends far fewer
const PING_MS = Number(process.env.PING_MS) || 10000; // how often we check that players are still there
const AWAY_MS = Number(process.env.AWAY_MS) || 45000;  // disconnected this long: out of the round, and no longer host
const HOLD_MS = Number(process.env.HOLD_MS) || 300000; // disconnected this long: out of the room

// --- static files ------------------------------------------------------------
const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); }
  catch { res.writeHead(400); return res.end(); } // malformed address like /%
  const invite = /^\/[a-z]{4}$/i.test(url); // /KWPT is an invite link, the page reads the code itself
  if (SITE_URL && (url === '/' || invite)) { res.writeHead(301, { Location: SITE_URL + url, 'Cache-Control': 'no-cache' }); return res.end(); }
  if (url === '/' || invite) url = '/index.html';
  const file = path.normalize(path.join(PUBLIC, url));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); } // block ../ tricks
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    if (invite) res.setHeader('X-Robots-Tag', 'noindex'); // rooms are temporary: search engines should only list the start page
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// --- rooms -------------------------------------------------------------------
const rooms = new Map(); // code -> room
let nextId = 1;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O (look like 1 and 0)

function newCode() {
  let c;
  do { c = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join(''); }
  while (rooms.has(c));
  return c;
}
const text = v => (typeof v === 'string' ? v : ''); // never trust the type of anything a client sends
const cleanName = n => text(n).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 16) || 'Player';
const send = (ws, msg) => {
  if (ws.readyState !== 1) return;
  if (msg.t === 's' && ws.bufferedAmount > 100000) return; // slow connection: skip a frame, don't pile them up
  ws.send(JSON.stringify(msg));
};

const here = room => room.players.filter(p => !p.away);

// The host's choice of teams if it fits the number of players, otherwise the suggested one.
function currentSplit(room) {
  const all = splitsFor(here(room).length);
  return all.find(s => s.f === room.farmers) || all.find(s => s.best) || null;
}

function lobbyState(room) {
  const split = currentSplit(room), next = split ? pickFarmers(here(room), split.f) : [];
  return {
    t: 'lobby', code: room.code, playing: !!room.game, help: room.help, split, splits: splitsFor(here(room).length),
    players: room.players.map(p => ({ id: p.id, name: p.name, host: p.id === room.host, away: p.away, practice: !!p.ws.practice, next: next.includes(p) })),
  };
}
const broadcast = (room, msg) => room.players.forEach(p => send(p.ws, msg));
const updateLobby = room => broadcast(room, lobbyState(room));

// Runs fn(dt) 20 times per real second. A plain 50 ms timer is not enough: Windows
// rounds timers up to about 62 ms, which made the whole game run 20% too slow.
function everyTick(fn) {
  const dt = 1 / CFG.tickRate;
  let last = performance.now(), owed = 0;
  return setInterval(() => {
    const now = performance.now();
    owed = Math.min(owed + (now - last) / 1000, 0.25); // after a long hiccup, don't race to catch up
    last = now;
    if (owed >= dt) { owed -= dt; fn(dt); }
  }, 10);
}

function startRound(room) {
  const split = currentSplit(room);
  if (!split) return;
  const farmers = pickFarmers(here(room), split.f);
  room.round++;
  for (const p of farmers) { p.farmed++; p.lastFarmed = room.round; }
  const playing = here(room);
  for (const p of playing) stopPractice(p.ws);
  room.game = new Game(playing.map(p => ({ id: p.id, name: p.name, role: farmers.includes(p) ? 'farmer' : 'wolf' })), { ready: CFG.readySec, help: room.help });
  for (const p of playing) sendStart(room, p);
  updateLobby(room);

  clearInterval(room.loop);
  room.loop = everyTick(dt => tick(room, dt));
}

// Tells one player their role. Somebody who wasn't there when the round began watches it.
function sendStart(room, p, resumed = false) {
  const g = room.game;
  let me = g.players.find(x => x.id === p.id);
  if (!me) g.players.push(me = { id: p.id, name: p.name, role: 'spectator' });
  const names = role => g.players.filter(x => x.role === role).map(x => ({ id: x.id, name: x.name }));
  send(p.ws, {
    t: 'start', role: me.role, you: me.animal ?? null, resumed, farmers: names('farmer'),
    pack: me.role === 'wolf' ? g.players.filter(x => x.role === 'wolf').map(x => ({ name: x.name, id: x.animal })) : [],
    shells: me.role === 'farmer' ? g.guns.get(p.id).shells : g.shells, need: g.need, wolves: g.wolfTotal(), roundSec: CFG.roundSec,
  });
}

function tick(room, dt) {
  const g = room.game;
  if (!g) return;
  g.step(dt);
  const events = g.takeEvents();
  for (const p of room.players) {
    send(p.ws, g.snapshot(p.id));
    if (events.length) send(p.ws, { t: 'ev', list: events });
  }
  if (g.over) {
    clearInterval(room.loop);
    broadcast(room, { t: 'over', ...g.over });
    room.game = null;
    updateLobby(room);
  }
}

// --- practice ----------------------------------------------------------------
// A private one-player game that teaches the wolf's moves. It belongs to the
// connection, not to a room, so it works before or after joining one.
function startPractice(ws) {
  const game = new Game([{ id: ws.pid, name: 'You', role: 'wolf' }], { practice: true });
  const loop = everyTick(dt => {
    game.step(dt);
    const events = game.takeEvents();
    send(ws, game.snapshot(ws.pid));
    if (events.length) send(ws, { t: 'ev', list: events });
    if (game.practice.doneFor > 5) stopPractice(ws, true);
    else if (game.time > 300) stopPractice(ws); // forgotten in a background tab
  });
  ws.practice = { game, loop };
  send(ws, { t: 'start', practice: true, role: 'wolf', you: game.players[0].animal, pack: [], farmers: [], shells: 0, need: 1, wolves: 1, roundSec: CFG.roundSec });
  if (rooms.has(ws.room)) updateLobby(rooms.get(ws.room));
}
function stopPractice(ws, done = false) {
  if (!ws.practice) return;
  clearInterval(ws.practice.loop);
  ws.practice = null;
  send(ws, { t: 'practiceEnd', done });
  if (rooms.has(ws.room)) updateLobby(rooms.get(ws.room));
}

// --- joining, leaving and coming back ----------------------------------------
// Sharing the link on a phone means leaving the browser, which often cuts the
// connection. So a player who disappears keeps their place for a while, and can
// take it back with the secret key that only their own browser was given.
function addPlayer(room, ws, name) {
  // Newcomers count as having farmed as often as the least busy player, so they don't farm many rounds in a row.
  const farmed = room.players.length ? Math.min(...room.players.map(p => p.farmed)) : 0;
  const p = { id: ws.pid, name: cleanName(name), ws, key: randomUUID(), away: false, timers: [], farmed, lastFarmed: 0 };
  room.players.push(p);
  welcome(room, p);
  if (room.game) sendStart(room, p);
}
function welcome(room, p, resumed = false) {
  p.ws.room = room.code;
  send(p.ws, { t: 'joined', code: room.code, you: p.id, key: p.key, resumed });
  updateLobby(room);
}

function lostConnection(ws) {
  if (ws.practice) { clearInterval(ws.practice.loop); ws.practice = null; }
  const room = rooms.get(ws.room), p = room && room.players.find(p => p.ws === ws);
  if (!p) return;
  p.away = true;
  p.timers = [
    setTimeout(() => { if (room.game) room.game.dropPlayer(p.id); passHost(room, p); updateLobby(room); }, AWAY_MS),
    setTimeout(() => removePlayer(room, p), HOLD_MS),
  ];
  if (room.game) room.game.setAway(p.id, true);
  updateLobby(room);
}

function comeBack(ws, code, key) {
  const room = rooms.get(text(code)), p = room && room.players.find(p => p.key === key);
  if (!p) return send(ws, { t: 'err', gone: true, msg: 'You were away too long, or the room has closed. Join again, or create a new room.' });
  p.timers.forEach(clearTimeout);
  const old = p.ws;
  p.ws = ws; p.away = false; ws.pid = p.id;
  if (old !== ws) { stopPractice(old); old.room = null; old.terminate(); }
  welcome(room, p, true);
  if (room.game) { room.game.setAway(p.id, false); sendStart(room, p, true); }
}

function passHost(room, p) {
  const other = room.host === p.id && here(room).find(x => x !== p);
  if (other) room.host = other.id;
}

function removePlayer(room, p) {
  p.timers.forEach(clearTimeout);
  passHost(room, p);
  room.players = room.players.filter(x => x !== p);
  p.ws.room = null;
  if (room.game) room.game.dropPlayer(p.id);
  if (!room.players.length) { clearInterval(room.loop); rooms.delete(room.code); return; }
  if (room.host === p.id) room.host = room.players[0].id; // only disconnected players left
  if (room.game && room.players.length < 2) room.game.end('wolves', 'Not enough players left.');
  updateLobby(room);
}

// --- websocket messages ------------------------------------------------------
const wss = new WebSocketServer({ server, maxPayload: 4096 });
wss.on('connection', ws => {
  ws.pid = nextId++;
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  let second = 0, count = 0;
  ws.on('message', raw => {
    const now = Math.floor(Date.now() / 1000);
    if (now !== second) { second = now; count = 0; }
    if (++count > MAX_MSGS) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    const room = rooms.get(ws.room);

    if (m.t === 'ping') return send(ws, { t: 'pong' }); // also keeps the free server awake while people wait in a lobby
    if (ws.practice && ['create', 'join', 'resume', 'leave', 'practiceQuit'].includes(m.t)) stopPractice(ws);
    if (ws.practice) {
      if (['in', 'lie'].includes(m.t)) ws.practice.game.input(ws.pid, m);
      if (m.t !== 'start' && m.t !== 'settings') return; // the host may start a round straight from practice
    }

    if (m.t === 'practice' && !(room && room.game)) {
      startPractice(ws);
    } else if (m.t === 'create' && !room) {
      const r = { code: newCode(), players: [], host: ws.pid, farmers: null, help: 'none', round: 0, game: null, loop: null };
      rooms.set(r.code, r);
      addPlayer(r, ws, m.name);
    } else if (m.t === 'peek' && !room) {
      // Shown on an invite link before joining: whose room is this, and is it still open?
      const r = rooms.get(text(m.code).toUpperCase().trim());
      if (!r) return send(ws, { t: 'room', code: null });
      send(ws, { t: 'room', code: r.code, host: r.players.find(p => p.id === r.host)?.name || '', count: r.players.length, playing: !!r.game, full: r.players.length >= MAX_PLAYERS });
    } else if (m.t === 'resume' && !room) {
      comeBack(ws, m.code, m.key);
    } else if (m.t === 'join' && !room) {
      const r = rooms.get(text(m.code).toUpperCase().trim());
      if (!r) return send(ws, { t: 'err', msg: 'No room with that code.' });
      if (r.players.length >= MAX_PLAYERS) return send(ws, { t: 'err', msg: 'That room is full.' });
      addPlayer(r, ws, m.name);
    } else if (!room) {
      return;
    } else if (m.t === 'leave') {
      removePlayer(room, room.players.find(p => p.ws === ws));
    } else if (m.t === 'settings' && ws.pid === room.host && !room.game) {
      if (splitsFor(here(room).length).some(s => s.f === m.farmers)) room.farmers = m.farmers;
      if (typeof m.help === 'string' && Object.hasOwn(HELP, m.help)) room.help = m.help;
      updateLobby(room);
    } else if (m.t === 'start' && ws.pid === room.host && !room.game) {
      if (here(room).length < 2) return send(ws, { t: 'err', msg: 'You need at least 2 players.' });
      startRound(room);
    } else if (room.game && ['in', 'lie', 'cur', 'shoot'].includes(m.t)) {
      room.game.input(ws.pid, m);
    }
  });
  ws.on('error', () => {}); // bad or oversized data: ws closes the connection, 'close' cleans up
  ws.on('close', () => lostConnection(ws));
});

// Phones that lose their signal never say goodbye. No answer to a ping = gone.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, PING_MS);

server.listen(PORT, () => {
  console.log(`Wolf in the Barn running at http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || [])
      if (i.family === 'IPv4' && !i.internal) console.log(`  Friends on the same Wi-Fi: http://${i.address}:${PORT}`);
});
