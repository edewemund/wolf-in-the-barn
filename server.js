// Wolf in the Barn - web server + multiplayer rooms.
// Serves the files in /public and runs one game simulation per room.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');
const { Game, CFG } = require('./game');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const MAX_PLAYERS = 10;
const MAX_MSGS = 100;      // messages per second from one player; the game itself sends far fewer
const PING_MS = Number(process.env.PING_MS) || 10000; // how often we check that players are still there

// --- static files ------------------------------------------------------------
const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); }
  catch { res.writeHead(400); return res.end(); } // malformed address like /%
  if (url === '/') url = '/index.html';
  const file = path.normalize(path.join(PUBLIC, url));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); } // block ../ tricks
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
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

function lobbyState(room) {
  return {
    t: 'lobby', code: room.code, wolves: room.wolves, playing: !!room.game,
    players: room.players.map(p => ({ id: p.id, name: p.name, host: p.id === room.host })),
  };
}
const broadcast = (room, msg) => room.players.forEach(p => send(p.ws, msg));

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
  const n = room.players.length;
  if (n < 2) return;
  // Farmer rotates every round so everyone gets a turn.
  const farmer = room.players[room.farmerTurn % n];
  room.farmerTurn++;
  const others = room.players.filter(p => p !== farmer).sort(() => Math.random() - 0.5);
  const wolfCount = Math.min(room.wolves, others.length);
  const gp = [{ id: farmer.id, name: farmer.name, role: 'farmer' }];
  others.forEach((p, i) => gp.push({ id: p.id, name: p.name, role: i < wolfCount ? 'wolf' : 'spectator' }));

  for (const p of room.players) stopPractice(p.ws);
  room.game = new Game(gp, { ready: CFG.readySec });
  for (const p of room.players) {
    const g = gp.find(x => x.id === p.id);
    const pack = g.role === 'wolf' ? gp.filter(x => x.role === 'wolf').map(x => ({ name: x.name, id: x.animal })) : [];
    send(p.ws, { t: 'start', role: g.role, you: g.animal ?? null, pack, farmer: farmer.name, shells: room.game.shells, need: room.game.need, wolves: wolfCount, roundSec: CFG.roundSec });
  }
  broadcast(room, lobbyState(room));

  clearInterval(room.loop);
  room.loop = everyTick(dt => tick(room, dt));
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
    broadcast(room, lobbyState(room));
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
  send(ws, { t: 'start', practice: true, role: 'wolf', you: game.players[0].animal, pack: [], farmer: '', shells: 0, need: 1, wolves: 1, roundSec: CFG.roundSec });
}
function stopPractice(ws, done = false) {
  if (!ws.practice) return;
  clearInterval(ws.practice.loop);
  ws.practice = null;
  send(ws, { t: 'practiceEnd', done });
}

function leave(ws) {
  if (ws.practice) { clearInterval(ws.practice.loop); ws.practice = null; }
  const room = rooms.get(ws.room);
  if (!room) return;
  room.players = room.players.filter(p => p.ws !== ws);
  if (room.game) room.game.dropPlayer(ws.pid);
  if (!room.players.length) { clearInterval(room.loop); rooms.delete(room.code); return; }
  if (room.host === ws.pid) room.host = room.players[0].id;
  if (room.game && room.players.length < 2) room.game.end('wolves', 'Not enough players left.');
  broadcast(room, lobbyState(room));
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

    if (ws.practice && ['create', 'join', 'practiceQuit'].includes(m.t)) stopPractice(ws);
    if (ws.practice) {
      if (['in', 'lie'].includes(m.t)) ws.practice.game.input(ws.pid, m);
      if (m.t !== 'start' && m.t !== 'settings') return;
    }

    if (m.t === 'practice' && !(room && room.game)) {
      startPractice(ws);
    } else if (m.t === 'create' && !room) {
      const r = { code: newCode(), players: [], host: ws.pid, wolves: 1, farmerTurn: 0, game: null, loop: null };
      rooms.set(r.code, r);
      ws.room = r.code;
      r.players.push({ id: ws.pid, name: cleanName(m.name), ws });
      send(ws, { t: 'joined', code: r.code, you: ws.pid });
      broadcast(r, lobbyState(r));
    } else if (m.t === 'join' && !room) {
      const r = rooms.get(text(m.code).toUpperCase().trim());
      if (!r) return send(ws, { t: 'err', msg: 'No room with that code.' });
      if (r.players.length >= MAX_PLAYERS) return send(ws, { t: 'err', msg: 'That room is full.' });
      ws.room = r.code;
      r.players.push({ id: ws.pid, name: cleanName(m.name), ws });
      send(ws, { t: 'joined', code: r.code, you: ws.pid });
      broadcast(r, lobbyState(r));
      // Joined mid-round: watch as a spectator until the next round.
      if (r.game) {
        r.game.players.push({ id: ws.pid, name: cleanName(m.name), role: 'spectator' });
        send(ws, { t: 'start', role: 'spectator', you: null, pack: [], farmer: r.game.players.find(p => p.role === 'farmer')?.name || '', shells: r.game.shells, need: r.game.need, wolves: r.game.players.filter(p => p.animal !== undefined).length, roundSec: CFG.roundSec });
      }
    } else if (!room) {
      return;
    } else if (m.t === 'settings' && ws.pid === room.host && !room.game) {
      room.wolves = Math.max(1, Math.min(3, Number.isInteger(m.wolves) ? m.wolves : 1));
      broadcast(room, lobbyState(room));
    } else if (m.t === 'start' && ws.pid === room.host && !room.game) {
      if (room.players.length < 2) return send(ws, { t: 'err', msg: 'You need at least 2 players.' });
      startRound(room);
    } else if (room.game && ['in', 'lie', 'cur', 'shoot'].includes(m.t)) {
      room.game.input(ws.pid, m);
    }
  });
  ws.on('error', () => {}); // bad or oversized data: ws closes the connection, 'close' cleans up
  ws.on('close', () => leave(ws));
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
