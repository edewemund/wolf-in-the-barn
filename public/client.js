// Wolf in the Barn - browser client.
// Sends inputs to the server and draws the snapshots it receives.
{
const W = 960, H = 600, FENCE = 30;
const TROUGH = { x: 110, y: 30, w: 180, h: 30 };
const HEN = { x: 820, y: 470, w: 110, h: 100 };
const KINDS = ['sheep', 'pig', 'chicken'];
const F = { moving: 1, lying: 2, dead: 4, wolf: 8, struggle: 16, running: 32 };

const $ = id => document.getElementById(id);
const cv = $('c'); let ctx = cv.getContext('2d');

// ---------- state ----------
const S = {
  ws: null, me: null, code: null, lobby: null, screen: 'home',
  seat: null,        // { code, key }: proves this browser owns a place in a room
  returning: false,  // busy getting that place back after a lost connection
  invite: null,      // room code from an invite link, before joining
  role: null, practice: false, start: null, you: null, pack: [], playing: false, over: null,
  ents: new Map(), snap: null, cur: null,
  mouse: { x: W / 2, y: H / 2, in: false }, lastCur: 0,
  keys: {}, held: {}, stick: null, aim: null, touch: false, sentIn: '', warnLeft: 0, parts: [], pops: [], shake: 0, flash: 0,
};

// ---------- canvas sizing (sharp on high-DPI screens) ----------
function fit() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr; cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
fit();
window.addEventListener('resize', fit);

// ---------- background, drawn once ----------
const bg = document.createElement('canvas');
bg.width = W; bg.height = H;
{
  const g = bg.getContext('2d');
  g.fillStyle = '#8cbf4f'; g.fillRect(0, 0, W, H);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    g.fillStyle = rnd() < .5 ? 'rgba(70,120,40,.18)' : 'rgba(200,230,120,.18)';
    g.beginPath(); g.ellipse(rnd() * W, rnd() * H, 20 + rnd() * 60, 10 + rnd() * 30, rnd() * 3, 0, 7); g.fill();
  }
  // dirt patch in front of the trough
  g.fillStyle = 'rgba(150,105,60,.45)';
  g.beginPath(); g.ellipse(TROUGH.x + TROUGH.w / 2, TROUGH.y + TROUGH.h + 30, 130, 42, 0, 0, 7); g.fill();
  // chicken yard straw
  g.fillStyle = 'rgba(235,200,90,.35)';
  g.beginPath(); g.ellipse(790, 420, 190, 95, -.2, 0, 7); g.fill();
  for (let i = 0; i < 140; i++) {
    g.strokeStyle = 'rgba(200,160,60,.5)'; g.lineWidth = 1.5;
    const x = 640 + rnd() * 290, y = 340 + rnd() * 160, a = rnd() * 3;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 7, y + Math.sin(a) * 7); g.stroke();
  }
  // trough
  g.fillStyle = '#7a4a26'; g.fillRect(TROUGH.x, TROUGH.y, TROUGH.w, TROUGH.h);
  g.fillStyle = '#5a9bd4'; g.fillRect(TROUGH.x + 6, TROUGH.y + 6, TROUGH.w - 12, TROUGH.h - 12);
  g.fillStyle = '#c9a24a'; for (let i = 0; i < 12; i++) g.fillRect(TROUGH.x + 14 + i * 13, TROUGH.y + 9, 6, 4);
  // hen house
  g.fillStyle = '#b3261e'; g.fillRect(HEN.x, HEN.y + 22, HEN.w, HEN.h - 22);
  g.fillStyle = '#6e1b14';
  g.beginPath(); g.moveTo(HEN.x - 8, HEN.y + 26); g.lineTo(HEN.x + HEN.w / 2, HEN.y - 4); g.lineTo(HEN.x + HEN.w + 8, HEN.y + 26); g.fill();
  g.fillStyle = '#2b1d14'; g.fillRect(HEN.x + HEN.w / 2 - 14, HEN.y + 58, 28, 42);
  g.fillStyle = '#fff8ec'; g.font = '700 13px Nunito, sans-serif'; g.textAlign = 'center';
  g.fillText('Hen house', HEN.x + HEN.w / 2, HEN.y + 46);
  g.fillStyle = '#2b1d14'; g.fillText('Trough', TROUGH.x + TROUGH.w / 2, TROUGH.y + TROUGH.h + 14);
  // fence
  g.fillStyle = '#a0703f';
  for (const [x, y, w, h] of [[0, 0, W, FENCE], [0, H - FENCE, W, FENCE], [0, 0, FENCE, H], [W - FENCE, 0, FENCE, H]]) g.fillRect(x, y, w, h);
  g.strokeStyle = '#6b4523'; g.lineWidth = 3;
  for (let x = 0; x < W; x += 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, FENCE); g.moveTo(x, H - FENCE); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y < H; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(FENCE, y); g.moveTo(W - FENCE, y); g.lineTo(W, y); g.stroke(); }
}

// ---------- sound (made in audio.js) ----------
const sfx = Sound.sfx;
function renderSound() {
  const off = Sound.muted || Sound.volume === 0;
  $('soundBtn').classList.toggle('off', off);
  $('soundBtn').setAttribute('aria-label', off ? 'Sound settings (sound is off)' : 'Sound settings');
  $('mute').textContent = Sound.muted ? 'Unmute' : 'Mute';
  $('volume').value = Sound.muted ? 0 : Math.round(Sound.volume * 100);
}
$('soundBtn').onclick = () => { $('soundBox').hidden = !$('soundBox').hidden; $('soundBtn').blur(); };
$('mute').onclick = () => { Sound.setMuted(!Sound.muted); renderSound(); $('mute').blur(); };
$('volume').oninput = () => { Sound.setVolume($('volume').value / 100); renderSound(); };
for (const t of ['change', 'pointerup']) $('volume').addEventListener(t, () => $('volume').blur()); // give the arrow keys back to the game
cv.addEventListener('pointerdown', () => { $('soundBox').hidden = true; });
renderSound();

// ---------- networking ----------
// Online, this page comes from a free static site that never sleeps, and the game runs on its own
// server, which does. At home (localhost, Wi-Fi, tunnel) one server does both.
const ONLINE = location.hostname.endsWith('.onrender.com');
const SERVER = ONLINE ? 'https://wolf-in-the-barn.onrender.com' : location.origin;
let connecting = null; // a second click while connecting waits for the same connection
function connect() {
  if (S.ws && S.ws.readyState === 1) return Promise.resolve();
  if (connecting) return connecting;
  connecting = new Promise((ok, fail) => {
    const ws = new WebSocket(SERVER.replace(/^http/, 'ws'));
    let opened = false;
    S.ws = ws;
    ws.onopen = () => { opened = true; ok(); };
    ws.onerror = () => fail();
    ws.onclose = () => {
      if (S.ws !== ws) return;
      S.ws = null;
      if (!opened) return; // connect() already reported this one
      if (S.seat) return comeBack();
      if (S.screen !== 'home') goHome('Lost connection to the server. Try again.');
    };
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
  }).finally(() => { connecting = null; });
  return connecting;
}
const send = m => { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(m)); };

// ---------- keeping your place ----------
// Phones cut the connection when you switch to another app, for example to share
// the link. The server holds your place, and the key stored here gets it back.
function setSeat(seat) {
  S.seat = seat;
  try { if (seat) sessionStorage.setItem('witb-seat', JSON.stringify(seat)); else sessionStorage.removeItem('witb-seat'); } catch {}
}
const nap = ms => new Promise(r => setTimeout(r, ms));
async function comeBack() {
  if (S.returning || !S.seat) return;
  S.returning = true; $('net').hidden = false;
  S.keys = {}; S.held = {};
  const giveUp = Date.now() + 120000;
  while (S.returning) {
    try {
      await connect();
      if (!S.returning) break;
      const ws = S.ws, until = Date.now() + 5000;
      send({ t: 'resume', ...S.seat });
      while (S.returning && S.ws === ws && Date.now() < until) await nap(100); // onMsg() ends the wait
      if (S.returning && S.ws === ws) { S.ws = null; ws.close(); } // open, but nobody answers
    } catch {}
    if (!S.returning) break;
    if (Date.now() > giveUp) return goHome('Could not reach the server. Join again with the room code.');
    await nap(1500);
  }
}
// Back from another app: a connection can look fine and still be dead, so ask.
function checkAlive() {
  if (!S.seat || S.returning) return;
  const ws = S.ws;
  if (!ws || ws.readyState !== 1) { S.ws = null; return comeBack(); }
  S.pong = false; send({ t: 'ping' });
  setTimeout(() => { if (!S.pong && S.ws === ws) { S.ws = null; ws.close(); comeBack(); } }, 3000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkAlive(); });
addEventListener('online', checkAlive);
setInterval(() => { if (S.seat && !document.hidden) send({ t: 'ping' }); }, 60000); // or the free server falls asleep in a quiet lobby

// Leaves everything behind and shows the first screen.
function goHome(message = '') {
  const ws = S.ws;
  S.ws = null; if (ws) ws.close();
  setSeat(null); S.returning = false; $('net').hidden = true;
  clearTimeout(S.overTimer); clearTimeout(S.cardTimer);
  S.playing = false; S.practice = false; S.role = null; S.code = null; S.lobby = null; S.over = null;
  cv.classList.remove('aim');
  Sound.setScene({ playing: false, left: 999, animals: demo });
  setInvite(null);
  show('home');
  $('homeErr').textContent = message;
}

function onMsg(m) {
  if (m.t === 'joined') {
    S.me = m.you; S.code = m.code; S.returning = false; $('net').hidden = true;
    S.playing = false; S.practice = false; S.role = null; clearTimeout(S.overTimer); clearTimeout(S.cardTimer); // a running round sends "start" right after this
    cv.classList.remove('aim');
    setSeat({ code: m.code, key: m.key });
    history.replaceState(null, '', '/' + m.code); // copying the address bar works as an invite too
    setInvite(null); show('lobby');
  }
  else if (m.t === 'pong') S.pong = true;
  else if (m.t === 'room') showInvite(m);
  else if (m.t === 'err' && m.gone) goHome(m.msg);
  else if (m.t === 'err') { $(S.screen === 'lobby' ? 'lobbyErr' : 'homeErr').textContent = m.msg; }
  else if (m.t === 'lobby') { S.lobby = m; renderLobby(); }
  else if (m.t === 'start') startRound(m);
  else if (m.t === 's') applySnap(m);
  else if (m.t === 'ev') m.list.forEach(onEvent);
  else if (m.t === 'over') endRound(m);
  else if (m.t === 'practiceEnd') endPractice(m.done);
}

// ---------- screens ----------
function show(name) {
  S.screen = name;
  for (const id of ['home', 'lobby', 'card', 'over']) $(id).hidden = id !== name;
  const inGame = name === 'game' || name === 'card' || name === 'over';
  $('hud').hidden = !inGame;
  $('coach').hidden = !(S.practice && name === 'game');
  $('hint').hidden = name !== 'game' || !$('hint').textContent; // the wolf has key buttons instead
  const keys = inGame && S.role === 'wolf';
  $('keys').hidden = !keys;
  document.body.classList.toggle('with-keys', keys);
  document.body.classList.toggle('in-game', inGame);
  $('shoot').hidden = !(name === 'game' && S.role === 'farmer');
  $('stick').hidden = !keys && $('shoot').hidden;
  $('eatenPill').hidden = S.role === 'wolf'; // it is already in the wolf's goal
  $('stats').hidden = S.practice; // no clock, shells or score while practising
}

function renderLobby() {
  const L = S.lobby; if (!L) return;
  const link = location.origin + '/' + L.code;
  if ($('roomCode').textContent !== L.code) { $('roomCode').textContent = L.code; $('roomLink').textContent = link.replace(/^https?:\/\//, ''); drawQr(link); }
  $('count').textContent = L.players.length === 1 ? 'Just you so far' : `${L.players.length} in the barn`;
  const ul = $('players'); ul.textContent = '';
  for (const p of L.players) {
    const li = document.createElement('li');
    li.append(Object.assign(document.createElement('b'), { textContent: p.name + (p.id === S.me ? ' (you)' : '') }));
    li.className = p.away ? 'away' : p.next ? 'next' : '';
    const tag = document.createElement('span');
    tag.textContent = p.away ? 'Reconnecting...' : [p.host ? 'Host' : '', p.practice ? 'Practising' : p.next ? 'Farmer next' : ''].filter(Boolean).join(' · ');
    li.append(tag); ul.append(li);
  }
  const host = L.players.some(p => p.host && p.id === S.me);
  const s = L.split;
  renderTeams(L, host);
  $('start').hidden = !host;
  $('waitHost').hidden = host;
  $('start').disabled = !s || L.playing;
  $('start').textContent = L.playing ? 'Round in progress' : s ? 'Start round' : 'Waiting for one more player';
  const next = L.players.filter(p => p.next).map(p => p.id === S.me ? 'you' : p.name);
  $('overNext').textContent = next.length ? `Farming next: ${names(next)}` : '';
  $('again').hidden = !host || !s;
  $('overWait').hidden = host;
}

const names = list => list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
const many = (n, word) => `${n} ${n === 1 ? word : word === 'wolf' ? 'wolves' : word + 's'}`;

// The host picks the teams. Shells and chickens follow from that, so it stays fair.
function renderTeams(L, host) {
  const s = L.split;
  $('setup').hidden = !s;
  if (!s) return;
  $('splits').hidden = $('splitsLabel').hidden = !host || L.splits.length < 2;
  $('splits').replaceChildren(...L.splits.map(o => {
    const b = document.createElement('button');
    b.textContent = `${o.f} v ${o.w}` + (o.best ? ' ★' : '');
    b.setAttribute('aria-label', `${many(o.f, 'farmer')} against ${many(o.w, 'wolf')}${o.best ? ', suggested' : ''}`);
    b.setAttribute('aria-pressed', o.f === s.f);
    b.onclick = () => send({ t: 'settings', farmers: o.f });
    return b;
  }));
  const goal = s.goal + { none: 0, wolves: -1, farmers: 1 }[L.help];
  $('splitText').textContent = `${many(s.f, 'farmer')} with ${many(s.shells, 'shell')}${s.f > 1 ? ' each' : ''}, against ${many(s.w, 'wolf')} who must eat ${goal} chickens.`;
  $('helpRow').hidden = !host;
  $('help').value = L.help;
}

// ---------- inviting ----------
function drawQr(link) {
  const q = qrcode(0, 'M'); // 0 = pick the smallest size that fits
  q.addData(link); q.make();
  const n = q.getModuleCount(), c = $('qr'), g = c.getContext('2d'), edge = 4; // the white edge is part of the standard
  c.width = c.height = n + edge * 2;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect(x + edge, y + edge, 1, 1);
}
async function copyLink() {
  const link = location.origin + '/' + S.code;
  let ok = false;
  try { await navigator.clipboard.writeText(link); ok = true; } catch {
    // the modern way only works on https, so fall back to selecting the text
    const t = Object.assign(document.createElement('textarea'), { value: link });
    document.body.append(t); t.select();
    try { ok = document.execCommand('copy'); } catch {}
    t.remove();
  }
  $('copy').textContent = ok ? 'Copied!' : 'Copy it by hand';
  clearTimeout(S.copyTimer); S.copyTimer = setTimeout(() => { $('copy').textContent = 'Copy link'; }, 2500);
}
$('copy').onclick = copyLink;
$('share').hidden = !navigator.share;
if (!navigator.share) $('copy').className = 'big';
$('share').onclick = () => navigator.share({ title: 'Wolf in the Barn', text: 'Come play Wolf in the Barn with me!', url: location.origin + '/' + S.code })
  .catch(e => { if (e.name !== 'AbortError') copyLink(); }); // AbortError = they closed the share menu
$('qrBtn').onclick = () => { $('qrBtn').textContent = $('qrBox').classList.toggle('open') ? 'Hide QR' : 'Show QR code'; };

// Opened from an invite link: only ask for a name.
const TAG = 'You\'re a wolf dressed as a sheep. Fool the farmers and steal the chickens.';
function setInvite(code) {
  S.invite = code;
  $('invited').hidden = !code; $('fresh').hidden = !!code;
  $('homeTitle').textContent = code ? 'You\'re invited!' : 'Wolf in the Barn';
  $('homeTag').textContent = code ? `Room ${code}` : TAG;
  if (!code && !S.seat) history.replaceState(null, '', '/');
}
function showInvite(m) {
  if (!S.invite) return;
  if (!m.code) { setInvite(null); $('homeErr').textContent = 'That room has closed. Ask for a new link, or create your own room.'; return; }
  $('homeTitle').textContent = m.host ? `${m.host} invited you` : 'You\'re invited!';
  $('homeTag').textContent = m.full ? `Room ${m.code} is full right now.` : `Room ${m.code}, ${many(m.count, 'player')} ${m.playing ? 'in a round. You can watch until the next one.' : 'waiting.'}`;
}

// ---------- round flow ----------
function startRound(m) {
  S.role = m.role; S.practice = !!m.practice; S.start = m; S.you = m.you; S.pack = m.pack || []; S.over = null; S.playing = true;
  S.ents.clear(); S.parts = []; S.pops = []; S.snap = null; S.cur = null; S.shellsMax = 0; S.warnLeft = 0; S.held = {}; S.stick = null; S.sentIn = '';
  clearTimeout(S.overTimer);
  S.mouse = { x: W / 2, y: H / 2, in: S.touch };
  renderKeys();
  const tag = $('roleTag');
  tag.className = 'pill ' + m.role;
  renderGoal();
  if (S.practice) return show('game');
  const mates = S.pack.filter(p => p.id !== S.you).map(p => p.name);
  const team = m.farmers.filter(p => p.id !== S.me).map(p => p.name); // the other farmers, if I am one
  $('cardTitle').textContent = { farmer: team.length ? 'You are a farmer' : 'You are the farmer', wolf: 'You are a wolf in disguise', spectator: 'You are watching' }[m.role];
  $('cardText').textContent = {
    farmer: (m.wolves > 1 ? `${m.wolves} of these sheep are really wolves. They want to eat your chickens.` : 'One of these sheep is really a wolf. It wants to eat your chickens.') + (team.length ? ` Farming with you: ${names(team)}.` : ''),
    wolf: `You look like a sheep, and only you can see your yellow ring.${mates.length ? ` Your pack: ${names(mates)}.` : ''}`,
    spectator: `You're in the next round. Farming now: ${names(m.farmers.map(p => p.name))}. Red rings show you the wolves. Farmers can't see them.`,
  }[m.role];
  const list = {
    farmer: ['Look for a sheep that moves oddly or answers the bell too early or too late.', `${S.touch ? 'Aim with the joystick or by dragging, then tap Shoot' : 'Click to shoot'}. You have ${many(m.shells, 'shell')}${m.shells === 1 ? ', so be sure before you use it' : ''}.`, 'A chicken that shakes is being eaten! Look who stands next to it.', `You win if time runs out. The wolves win if ${team.length ? 'all of you' : 'you'} run out of shells.`],
    wolf: [`Win by eating ${m.need} chickens${mates.length ? ' together' : ''}. Stand next to one and hold ${S.touch ? 'Eat' : 'F'}.`, 'Do it before the time runs out, without getting shot.', 'When the bell rings, do what the other animals do.'],
    spectator: [],
  }[m.role];
  $('cardList').replaceChildren(...list.map(t => Object.assign(document.createElement('li'), { textContent: t })));
  drawCardPic(m.role);
  $('hint').textContent = {
    farmer: S.touch ? '' : 'Click to shoot  ·  watch for odd movement  ·  listen for chickens',
    wolf: '',
    spectator: 'Red rings show the wolves. Farmers can\'t see them.',
  }[m.role];
  cv.classList.toggle('aim', m.role === 'farmer');
  if (m.resumed) return show('game'); // back after a lost connection: no time for reading
  show('card');
  clearTimeout(S.cardTimer);
  S.cardTimer = setTimeout(() => { if (S.screen === 'card') show('game'); }, 8000); // same as the server's readySec
}

// The pill at the top left always says what you are trying to do.
function renderGoal() {
  const m = S.start; if (!m) return;
  const wolves = S.snap ? S.snap.wolves : m.wolves, need = S.snap ? S.snap.need : m.need; // these drop if a wolf quits
  const caught = [...S.ents.values()].filter(e => (e.f & F.wolf) && (e.f & F.dead)).length;
  const me = S.ents.get(S.you), eaten = S.snap ? S.snap.eaten : 0;
  let text = 'Watching';
  if (S.practice) text = 'Practice';
  else if (m.role === 'farmer') text = S.snap && !S.snap.shells ? 'Out of shells! Help your team look' : `Catch the ${wolves > 1 ? 'wolves' : 'wolf'}: ${caught}/${wolves}`;
  else if (m.role === 'wolf') text = me && (me.f & F.dead) ? 'Caught! Now you\'re watching' : `Eat ${need} chickens: ${eaten}/${need}`;
  if ($('roleTag').textContent !== text) $('roleTag').textContent = text;
}

// ---------- practice ----------
const COACH = {
  walk: 'This sheep with the yellow ring is you, a wolf in disguise. Walk around with W A S D.',
  sleep: 'The farmer watches who misses the bell. Wait until it rings, then press SPACE to sleep.',
  wake: 'Nice. Stay asleep until the others get up, then press SPACE to wake up.',
  eat: 'Now what you came for. Walk up to a chicken, stand still and hold F until it\'s gone.',
  done: 'That\'s all there is to it. In a real round a farmer is watching, so blend in!',
};
const COACH_TOUCH = {
  ...COACH,
  walk: 'This sheep with the yellow ring is you, a wolf in disguise. Drag the joystick on the left to walk.',
  sleep: 'The farmer watches who misses the bell. Wait until it rings, then tap Sleep.',
  wake: 'Nice. Stay asleep until the others get up, then tap Wake up.',
  eat: 'Now what you came for. Walk up to a chicken, stand still and hold Eat until it\'s gone.',
};
function endPractice(done) {
  if (!S.practice) return;
  Sound.setScene({ playing: false, left: 999, animals: demo });
  S.playing = false; S.practice = false; S.role = null; S.keys = {}; S.held = {};
  if (done) try { localStorage.setItem('witb-practised', '1'); } catch {}
  show(S.code ? 'lobby' : 'home');
  practiceButtons();
}
function practiceButtons() {
  let done = false; try { done = !!localStorage.getItem('witb-practised'); } catch {}
  $('practiceLobby').textContent = done ? 'Practise again' : 'New here? Practise first (1 minute)';
}

function endRound(m) {
  S.playing = false; S.over = m;
  Sound.setScene({ playing: false, left: 999, animals: demo });
  cv.classList.remove('aim');
  sendInput(true);
  const wolvesWon = m.winner === 'wolves';
  const iWon = (S.role === 'farmer' && !wolvesWon) || (S.role === 'wolf' && wolvesWon);
  if (S.role === 'spectator') sfx.win(); else (iWon ? sfx.win : sfx.lose)();
  $('overTitle').textContent = wolvesWon ? (m.wolves.length > 1 ? 'The wolves win!' : 'The wolf wins!') : S.start.farmers.length > 1 ? 'The farmers win!' : 'The farmer wins!';
  $('overReason').textContent = m.reason;
  $('overWolves').textContent = 'Wolves: ' + (m.wolves.map(w => w.name).join(', ') || 'nobody');
  $('overStats').textContent = `Chickens eaten ${m.eaten}/${m.need}  ·  shells left: ${m.shellsLeft}  ·  round lasted ${fmt(m.time)}`;
  renderLobby();
  clearTimeout(S.cardTimer);
  S.overTimer = setTimeout(() => show('over'), 900);
}

const fmt = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

function applySnap(m) {
  S.snap = m;
  const seen = new Set();
  for (const [id, k, x, y, dir, f] of m.a) {
    seen.add(id);
    let e = S.ents.get(id);
    if (!e) { e = { id, kind: KINDS[k], x, y, dir, phase: Math.random() * 6 }; S.ents.set(id, e); }
    e.tx = x; e.ty = y; e.tdir = dir; e.f = f;
  }
  for (const id of S.ents.keys()) if (!seen.has(id)) S.ents.delete(id);
  S.cur = m.cur;
  // Every living animal is equally likely to make a noise, wolf or not.
  Sound.setScene({ playing: S.playing && !S.practice, left: m.left, animals: [...S.ents.values()].filter(e => !(e.f & F.dead)) });
  $('time').textContent = fmt(m.left);
  $('eaten').textContent = m.eaten + '/' + m.need;
  const sh = $('shells'); const total = (S.shellsMax = Math.max(S.shellsMax || 0, m.shells));
  if (sh.dataset.v !== m.shells + '/' + total) {
    sh.dataset.v = m.shells + '/' + total;
    sh.innerHTML = (total > 6 ? m.shells + ' ' : Array.from({ length: total }, (_, i) => `<i class="${i < m.shells ? '' : 'used'}"></i>`).join('') + ' ') + `<span class="${total > 6 ? '' : 'word'}">${S.role === 'farmer' && S.start.farmers.length > 1 ? 'your ' : ''}shells</span>`;
  }
  const lesson = S.practice && (S.touch ? COACH_TOUCH : COACH)[m.step];
  if (lesson && lesson !== $('coachText').textContent) $('coachText').textContent = lesson;
  renderGoal();
  const b = $('bell');
  b.hidden = !m.bell && !m.warn && !m.ready;
  b.classList.toggle('warn', !!m.warn || !!m.ready);
  if (m.warn) b.textContent = `${m.warn.label} in ${m.warn.left}...`;
  else if (m.bell) b.textContent = `${m.bell.label}! ${m.bell.left}`;
  else if (m.ready) b.textContent = `Starts in ${m.ready}`;
  const left = m.warn ? m.warn.left : 0;
  if (left && left !== S.warnLeft) sfx.warn(left);
  S.warnLeft = left;
  renderKeys();
}

function onEvent(e) {
  if (e.t === 'bell') sfx.bell();
  if (e.t === 'eat') {
    sfx.squawk();
    for (let i = 0; i < 18; i++) S.parts.push({ x: e.x, y: e.y, vx: (Math.random() - .5) * 120, vy: (Math.random() - .5) * 120 - 30, life: 1.4, kind: 'feather' });
  }
  if (e.t === 'shot') {
    sfx.bang(); S.shake = 10; S.flash = .35;
    for (let i = 0; i < 12; i++) S.parts.push({ x: e.x, y: e.y, vx: (Math.random() - .5) * 60, vy: (Math.random() - .5) * 60 - 20, life: 1, kind: 'smoke' });
    const hit = e.id !== null ? S.ents.get(e.id) : null;
    const text = e.wolf ? `Got ${e.name}!` : hit ? `Not a wolf. Poor ${hit.kind}.` : 'Missed!';
    S.pops.push({ x: Math.max(130, Math.min(W - 130, e.x)), y: Math.max(60, e.y - 20), text, life: 2, good: e.wolf });
  }
}

// ---------- on-screen keys (wolf) ----------
// Which buttons matter for each bell. "off" means: let go of these.
const CUES = {
  freeze: { off: ['move', 'run'] },
  lie: { on: ['sleep'] },
  trough: { on: ['move', 'run'] },
  scatter: { on: ['move', 'run'] },
};
// "ready" = coming up, don't press yet. "lit" = do it now. "off" = hands off.
function renderKeys() {
  if (S.role !== 'wolf') return;
  const { warn, bell } = S.snap || {};
  const me = S.ents.get(S.you);
  const asleep = !!me && !!(me.f & F.lying), dead = !!me && !!(me.f & F.dead);
  const now = warn || bell, cue = (now && CUES[now.type]) || {};
  const state = {};
  for (const n of cue.on || []) state[n] = warn ? 'ready' : 'lit';
  for (const n of cue.off || []) state[n] = 'off';
  // Asleep: stay down through the Sleep bell, otherwise it is time to get up.
  if (asleep) state.sleep = now && now.type === 'lie' ? '' : 'lit';
  if (S.snap?.me?.near && !dead) state.eat = 'lit';
  $('sleepText').textContent = asleep ? 'Wake up' : 'Sleep';
  const w = wants();
  for (const el of document.querySelectorAll('[data-cue]')) {
    const s = dead ? '' : state[el.dataset.cue] || '';
    if (el.dataset.state !== s) el.dataset.state = s;
  }
  for (const b of document.querySelectorAll('#keys button')) b.classList.toggle('down', !!w[b.dataset.act]);
  $('keys').classList.toggle('dead', dead);
}

// ---------- input ----------
// What the wolf wants to do, from the keyboard or from the on-screen buttons.
function wants() {
  const k = S.keys, h = S.held;
  return {
    u: !!(k.KeyW || k.ArrowUp || h.u), d: !!(k.KeyS || k.ArrowDown || h.d),
    l: !!(k.KeyA || k.ArrowLeft || h.l), r: !!(k.KeyD || k.ArrowRight || h.r),
    run: !!(k.ShiftLeft || k.ShiftRight || h.run), eat: !!(k.KeyF || k.KeyE || h.eat),
    sleep: !!(k.Space || h.sleep),
  };
}
const typing = () => ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
function sendInput(release) {
  if (S.role !== 'wolf') return;
  const { sleep, ...move } = wants(); // sleep is a single press, sent on its own
  const m = release ? { t: 'in' } : { t: 'in', ...move, ...(S.stick !== null && { a: S.stick }) };
  renderKeys();
  const sig = JSON.stringify(m);
  if (sig !== S.sentIn) { S.sentIn = sig; send(m); }
}
addEventListener('keydown', e => {
  if (typing()) return;
  setTouch(false);
  if (e.code === 'KeyM' && !e.repeat) { Sound.setMuted(!Sound.muted); renderSound(); return; }
  if (S.screen === 'card' && (e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); show('game'); return; }
  if (!S.playing) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.code === 'Space' && !e.repeat && S.role === 'wolf') send({ t: 'lie' });
  S.keys[e.code] = true; sendInput();
});
addEventListener('keyup', e => { S.keys[e.code] = false; if (S.playing) sendInput(); });
addEventListener('blur', () => { S.keys = {}; S.held = {}; dropStick(); if (S.playing) sendInput(); });

// The on-screen buttons do the same as the keys, with a mouse or a finger.
for (const b of document.querySelectorAll('#keys button')) {
  const act = b.dataset.act;
  const release = () => { if (S.held[act]) { S.held[act] = false; sendInput(); } };
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (!S.playing) return;
    if (S.screen === 'card') show('game');
    b.setPointerCapture(e.pointerId); // still get the release if the finger slides off
    S.held[act] = true;
    if (act === 'sleep') send({ t: 'lie' });
    sendInput();
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, release);
  b.addEventListener('contextmenu', e => e.preventDefault()); // long press on phones
}

function toWorld(e) {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
}
cv.addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') return; // fingers aim by dragging, see below
  const p = toWorld(e); S.mouse.x = p.x; S.mouse.y = p.y; S.mouse.in = true;
  sendAim();
});
function sendAim() {
  if (S.role === 'farmer' && S.playing && performance.now() - S.lastCur > 66) {
    S.lastCur = performance.now(); send({ t: 'cur', x: Math.round(S.mouse.x), y: Math.round(S.mouse.y) });
  }
}
cv.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') S.mouse.in = false; });
cv.addEventListener('pointerdown', e => {
  if (S.screen === 'card') { show('game'); return; }
  if (e.pointerType === 'touch' || S.role !== 'farmer' || !S.playing || S.screen !== 'game') return;
  const p = toWorld(e); send({ t: 'shoot', x: p.x, y: p.y });
});

// ---------- touch ----------
// Switches by itself: a finger turns the phone controls on, a key or mouse click turns them off.
function setTouch(on) {
  if (S.touch === on) return;
  S.touch = on;
  document.body.classList.toggle('touch', on);
  if (!on) dropStick();
}
setTouch(matchMedia('(hover: none) and (pointer: coarse)').matches);
addEventListener('pointerdown', e => { if (e.pointerType) setTouch(e.pointerType === 'touch'); }, true);

// Joystick: the base jumps to wherever the thumb lands, then only the direction counts.
const stick = { id: null, x: 0, y: 0 };
function dropStick() {
  stick.id = null; S.stick = S.aim = null;
  $('base').style.transform = $('knob').style.transform = '';
}
$('stick').addEventListener('pointerdown', e => {
  e.preventDefault();
  if (!S.playing || stick.id !== null) return;
  if (S.screen === 'card') show('game');
  $('stick').setPointerCapture(e.pointerId);
  const r = $('stick').getBoundingClientRect(), half = $('base').offsetWidth / 2;
  stick.id = e.pointerId; stick.x = e.clientX; stick.y = e.clientY;
  const cx = r.left + r.width / 2, cy = r.bottom - half - 14; // where the base rests
  $('base').style.transform = `translate(${e.clientX - cx}px,${Math.min(0, e.clientY - cy)}px)`;
});
$('stick').addEventListener('pointermove', e => {
  if (e.pointerId !== stick.id) return;
  const dx = e.clientX - stick.x, dy = e.clientY - stick.y, d = Math.hypot(dx, dy), k = Math.min(1, 34 / (d || 1));
  $('knob').style.transform = `translate(${dx * k}px,${dy * k}px)`;
  if (S.role === 'farmer') { // the further you push, the faster the crosshair goes
    const push = Math.min(1, Math.max(0, d - 6) / 28);
    S.aim = push ? { x: dx / d * push, y: dy / d * push } : null;
    return;
  }
  S.stick = d < 10 ? null : Math.round(Math.atan2(dy, dx) * 10) / 10; // rounded, so tiny wobbles send nothing
  sendInput();
});
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) $('stick').addEventListener(t, e => {
  if (e.pointerId === stick.id) { dropStick(); if (S.playing) sendInput(); }
});

// Farmer joystick, once per frame. Gentle pushes are extra slow for careful aiming.
// Over any living animal the crosshair slows down, which makes it easier to stop on.
// That is the same for every animal, so it says nothing about who the wolf is.
const AIM_SPEED = 600, AIM_SLOW = 0.45, AIM_NEAR = 24;
function stickAim(dt) {
  if (!S.aim || !S.playing || S.role !== 'farmer' || S.screen !== 'game') return;
  const m = S.mouse, push = Math.hypot(S.aim.x, S.aim.y);
  let speed = AIM_SPEED * push; // times the direction below, so speed grows with push squared
  for (const e of S.ents.values()) if (!(e.f & F.dead) && Math.hypot(e.x - m.x, e.y - m.y) < AIM_NEAR) { speed *= AIM_SLOW; break; }
  m.x = Math.max(0, Math.min(W, m.x + S.aim.x * speed * dt));
  m.y = Math.max(0, Math.min(H, m.y + S.aim.y * speed * dt));
  m.in = true;
  sendAim();
}

// Farmer: drag anywhere to push the crosshair around, like a laptop touchpad,
// so the finger never covers the target. The Shoot button fires.
const drag = { id: null, x: 0, y: 0 };
addEventListener('pointerdown', e => {
  if (e.pointerType !== 'touch' || drag.id !== null || S.role !== 'farmer' || S.screen !== 'game' || e.target.closest('button,input,.panel,#stick')) return;
  drag.id = e.pointerId; drag.x = e.clientX; drag.y = e.clientY; S.mouse.in = true;
});
addEventListener('pointermove', e => {
  if (e.pointerId !== drag.id) return;
  const k = W / cv.getBoundingClientRect().width * 1.3;
  S.mouse.x = Math.max(0, Math.min(W, S.mouse.x + (e.clientX - drag.x) * k));
  S.mouse.y = Math.max(0, Math.min(H, S.mouse.y + (e.clientY - drag.y) * k));
  drag.x = e.clientX; drag.y = e.clientY;
  sendAim();
});
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => { if (e.pointerId === drag.id) drag.id = null; });
$('shoot').addEventListener('pointerdown', e => {
  e.preventDefault();
  if (S.playing && S.role === 'farmer') send({ t: 'shoot', x: S.mouse.x, y: S.mouse.y });
});

// ---------- buttons ----------
const nameVal = () => { const n = $('name').value.trim(); try { localStorage.setItem('witb-name', n); } catch {} return n || 'Player'; };
try { $('name').value = localStorage.getItem('witb-name') || ''; } catch {}
// The free server naps when nobody plays. Asleep, it refuses connections until it is up again,
// which can take a minute, so keep trying. Messages wait here; a new click replaces the last one.
let waiting = null;
async function go(msg) {
  if (S.returning) return;
  const peek = msg.t === 'peek';
  if (waiting) { if (peek) waiting.peek = msg; else waiting.click = msg; return; }
  const mine = waiting = peek ? { peek: msg } : { click: msg };
  const giveUp = Date.now() + (ONLINE ? 120000 : 8000);
  const slow = setTimeout(() => { $('homeErr').textContent = ONLINE ? 'Waking up the barn. This can take a minute...' : 'Looking for the server...'; }, 1500);
  $('homeErr').textContent = '';
  let ok = false;
  while (!ok && Date.now() < giveUp) {
    try { await connect(); ok = true; } catch { await nap(1500); }
  }
  clearTimeout(slow); waiting = null;
  $('homeErr').textContent = ok ? '' : 'Could not reach the server. Check your internet and try again.';
  if (!ok) return;
  if (mine.peek && S.invite === mine.peek.code) send(mine.peek); // still looking at that invite?
  if (mine.click) send(mine.click);
}
// Eddy's other project. Put the public address here and the button opens it in a new tab.
// Until then it only says that it is coming.
const EDDY_CITY = '';
$('eddySoon').hidden = !!EDDY_CITY;
$('eddyCity').onclick = () => {
  if (EDDY_CITY) window.open(EDDY_CITY, '_blank', 'noopener');
  else {
    $('eddyNote').textContent = 'Eddy City is still being built. Check back soon!';
    $('home').scrollTop = $('home').scrollHeight; // small phones: the note is below the edge
  }
};

$('create').onclick = () => go({ t: 'create', name: nameVal() });
$('join').onclick = () => {
  const code = $('code').value.trim().toUpperCase();
  if (code.length !== 4) { $('homeErr').textContent = 'Room codes have 4 letters.'; return; }
  go({ t: 'join', name: nameVal(), code });
};
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') $('join').click(); });
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') $(S.invite ? 'joinInvite' : 'create').click(); });
$('joinInvite').onclick = () => go({ t: 'join', name: nameVal(), code: S.invite });
$('notThis').onclick = () => { $('homeErr').textContent = ''; setInvite(null); };
$('start').onclick = () => { $('lobbyErr').textContent = ''; send({ t: 'start' }); };
$('again').onclick = () => { send({ t: 'start' }); };
$('help').onchange = () => { send({ t: 'settings', help: $('help').value }); $('help').blur(); };
$('leaveRoom').onclick = $('netQuit').onclick = () => { send({ t: 'leave' }); goHome(); };
$('toLobby').onclick = () => show('lobby');
$('cardGo').onclick = () => show('game');
$('practiceHome').onclick = $('practiceLobby').onclick = () => go({ t: 'practice' });
$('coachQuit').onclick = () => send({ t: 'practiceQuit' });
practiceButtons();

// ---------- demo animals for the menu background ----------
const demo = [];
for (let i = 0; i < 16; i++) {
  const kind = i < 9 ? 'sheep' : i < 12 ? 'pig' : 'chicken';
  const x = 80 + Math.random() * 800, y = 110 + Math.random() * 420;
  demo.push({ id: -i - 1, kind, x, y, tx: x, ty: y, dir: Math.random() * 6, tdir: 0, f: 0, phase: 0, wait: Math.random() * 3 });
}
function demoStep(dt) {
  for (const d of demo) {
    d.wait -= dt;
    if (d.wait <= 0) { d.tx = Math.max(60, Math.min(900, d.x + (Math.random() - .5) * 200)); d.ty = Math.max(100, Math.min(540, d.y + (Math.random() - .5) * 160)); d.wait = 3 + Math.random() * 4; }
    const dx = d.tx - d.x, dy = d.ty - d.y, dist = Math.hypot(dx, dy);
    if (dist > 2) { const s = Math.min(dist, 30 * dt); d.x += dx / dist * s; d.y += dy / dist * s; d.dir = Math.atan2(dy, dx); d.f = F.moving; d.phase += dt * 10; }
    else d.f = 0;
  }
}

// ---------- drawing ----------
function angLerp(a, b, t) { let d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return a + d * t; }

function legs(e, len, spread, color) {
  if (e.f & F.lying) return;
  const s = (e.f & F.moving) ? Math.sin(e.phase) * 3 : 0;
  ctx.fillStyle = color;
  for (const [lx, ly, o] of [[6, -spread, s], [6, spread, -s], [-6, -spread, -s], [-6, spread, s]]) ctx.fillRect(lx + o - 2, ly - len / 2, 4, len);
}

function drawSheep(e) {
  legs(e, 4, 8, '#2b2420');
  ctx.fillStyle = '#f4f1ea'; ctx.strokeStyle = '#cfc8b8'; ctx.lineWidth = 1;
  for (const [x, y, r] of [[-9, 0, 5], [-5, -5, 6], [-5, 5, 6], [4, -5, 6], [4, 5, 6], [0, 0, 8]]) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.fillStyle = '#2b2420';
  ctx.beginPath(); ctx.ellipse(11, 0, 5.5, 4.2, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(9, -5, 2.5, 1.5, -.6, 0, 7); ctx.ellipse(9, 5, 2.5, 1.5, .6, 0, 7); ctx.fill();
}
function drawPig(e) {
  legs(e, 4, 7, '#d98a96');
  ctx.fillStyle = '#f4a7b3';
  ctx.beginPath(); ctx.ellipse(0, 0, 13, 9, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(11, 0, 6.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#e48797';
  ctx.beginPath(); ctx.ellipse(17, 0, 2.6, 3.6, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(8, -5); ctx.lineTo(12, -10); ctx.lineTo(13, -4); ctx.moveTo(8, 5); ctx.lineTo(12, 10); ctx.lineTo(13, 4); ctx.fill();
  ctx.strokeStyle = '#e48797'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(-15, 0, 2.5, 0, 5); ctx.stroke();
}
function drawChicken(e) {
  if (e.f & F.struggle) ctx.translate((Math.random() - .5) * 4, (Math.random() - .5) * 4);
  ctx.fillStyle = '#e7d9c4';
  ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-11, -3); ctx.lineTo(-11, 3); ctx.fill();
  ctx.fillStyle = '#fffdf8';
  ctx.beginPath(); ctx.arc(0, 0, 6, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(6, 0, 3.6, 0, 7); ctx.fill();
  ctx.fillStyle = '#d7322a'; ctx.beginPath(); ctx.ellipse(6, 0, 2.2, 1.2, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#f2b233'; ctx.beginPath(); ctx.moveTo(9, -1.5); ctx.lineTo(12.5, 0); ctx.lineTo(9, 1.5); ctx.fill();
  if (e.f & F.struggle) { ctx.fillStyle = '#fffdf8'; ctx.beginPath(); ctx.ellipse(0, -7, 5, 2, Math.random(), 0, 7); ctx.ellipse(0, 7, 5, 2, -Math.random(), 0, 7); ctx.fill(); }
}
function drawWolfBody() {
  ctx.fillStyle = '#6e7280';
  ctx.beginPath(); ctx.ellipse(0, 0, 14, 8, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-12, 0); ctx.quadraticCurveTo(-22, -6, -24, 2); ctx.quadraticCurveTo(-18, 2, -12, 3); ctx.fill();
  ctx.beginPath(); ctx.arc(12, 0, 6.5, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(15, -3); ctx.lineTo(23, 0); ctx.lineTo(15, 3); ctx.fill();
  ctx.beginPath(); ctx.moveTo(9, -4); ctx.lineTo(10, -11); ctx.lineTo(14, -5); ctx.moveTo(9, 4); ctx.lineTo(10, 11); ctx.lineTo(14, 5); ctx.fill();
}

function drawAnimal(e) {
  const dead = e.f & F.dead, isWolf = e.f & F.wolf;
  ctx.save();
  ctx.translate(e.x, e.y);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.15)';
  ctx.beginPath(); ctx.ellipse(2, 4, e.kind === 'chicken' ? 8 : 15, e.kind === 'chicken' ? 5 : 9, 0, 0, 7); ctx.fill();
  ctx.save();
  ctx.rotate(e.dir);
  if (e.f & F.lying) ctx.scale(1.15, .8);
  if (dead) ctx.globalAlpha = .7;
  if (dead && isWolf) drawWolfBody();
  else if (e.kind === 'sheep') drawSheep(e);
  else if (e.kind === 'pig') drawPig(e);
  else drawChicken(e);
  ctx.restore();
  if (dead) {
    ctx.strokeStyle = '#b3261e'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-5, -5); ctx.lineTo(5, 5); ctx.moveTo(5, -5); ctx.lineTo(-5, 5); ctx.stroke();
  }
  if ((e.f & F.lying) && !dead) {
    ctx.fillStyle = '#fff8ec'; ctx.font = '800 11px Nunito, sans-serif';
    const b = (performance.now() / 600 + e.id) % 1;
    ctx.globalAlpha = 1 - b; ctx.fillText('z', 8 + b * 6, -12 - b * 10); ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawMarks() {
  const t = performance.now() / 1000;
  for (const e of S.ents.values()) {
    const mine = S.role === 'wolf' && e.id === S.you;
    const isWolf = (e.f & F.wolf) || S.over?.wolves.some(w => w.id === e.id);
    if (!mine && !isWolf) continue;
    if (mine && !(e.f & F.dead)) {
      ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2.5; ctx.setLineDash([5, 4]); ctx.lineDashOffset = -t * 20;
      ctx.beginPath(); ctx.arc(e.x, e.y, 20, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    } else if (isWolf && (S.role !== 'farmer' || S.over || (e.f & F.dead))) {
      ctx.strokeStyle = '#e0322a'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(e.x, e.y, 20, 0, 7); ctx.stroke();
      const name = S.over?.wolves.find(w => w.id === e.id)?.name || S.pack.find(p => p.id === e.id)?.name;
      if (name) {
        ctx.font = '800 12px Nunito, sans-serif'; ctx.textAlign = 'center';
        const w = ctx.measureText(name).width + 10;
        const lx = Math.max(w / 2 + 4, Math.min(W - w / 2 - 4, e.x)), ly = Math.max(52, e.y - 28);
        ctx.fillStyle = '#e0322a'; ctx.fillRect(lx - w / 2, ly - 12, w, 16);
        ctx.fillStyle = '#fff'; ctx.fillText(name, lx, ly);
      }
    }
  }
}

// "Hold F to eat" with a progress ring, drawn only on that wolf's own screen.
function drawEatHint() {
  const h = S.role === 'wolf' && S.snap?.me, e = S.ents.get(S.you);
  if (!h || !e || !h.near) return;
  if (h.eat > 0) {
    ctx.strokeStyle = '#b3261e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(e.x, e.y, 25, -Math.PI / 2, -Math.PI / 2 + h.eat * Math.PI * 2); ctx.stroke(); ctx.lineCap = 'butt';
  }
  const text = h.eat > 0 ? 'Keep holding...' : S.touch ? 'Hold Eat' : 'Hold F to eat';
  ctx.font = '800 14px Nunito, sans-serif'; ctx.textAlign = 'center';
  const w = ctx.measureText(text).width + 18, x = Math.max(w / 2 + 34, Math.min(W - w / 2 - 34, e.x)), y = e.y > 90 ? e.y - 44 : e.y + 44;
  ctx.fillStyle = '#2b1d14'; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 12, w, 24, 8); ctx.fill();
  ctx.fillStyle = '#ffd23f'; ctx.fillText(text, x, y + 5);
}

// Little picture on the role card: a wolf + a sheep costume = you.
function drawCardPic(role) {
  const c = $('cardPic'), g = c.getContext('2d');
  c.hidden = role !== 'wolf';
  if (c.hidden) return;
  g.clearRect(0, 0, c.width, c.height);
  const main = ctx; ctx = g; // borrow the animal drawing code for this small canvas
  const at = (x, fn) => { g.save(); g.translate(x, 72); g.scale(3.2, 3.2); fn(); g.restore(); };
  g.font = '92px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#4a4f5c'; g.fillText('\u{1F43A}', 110, 78); // wolf face
  at(410, () => {
    g.strokeStyle = '#ffd23f'; g.lineWidth = 2.5; g.setLineDash([5, 4]); g.beginPath(); g.arc(0, 0, 20, 0, 7); g.stroke(); g.setLineDash([]);
    drawSheep({ f: 0, phase: 0 });
  });
  g.fillStyle = '#b3261e'; g.beginPath(); g.moveTo(222, 64); g.lineTo(270, 64); g.lineTo(270, 48); g.lineTo(304, 73); g.lineTo(270, 98); g.lineTo(270, 82); g.lineTo(222, 82); g.fill();
  ctx = main;
}

function crosshair(x, y, remote) { // remote: the name of the farmer it belongs to
  ctx.save();
  ctx.globalAlpha = remote ? .65 : 1;
  ctx.strokeStyle = '#e0322a'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(x, y, 14, 0, 7);
  ctx.moveTo(x - 22, y); ctx.lineTo(x - 7, y); ctx.moveTo(x + 7, y); ctx.lineTo(x + 22, y);
  ctx.moveTo(x, y - 22); ctx.lineTo(x, y - 7); ctx.moveTo(x, y + 7); ctx.lineTo(x, y + 22);
  ctx.stroke();
  if (remote) { ctx.fillStyle = '#e0322a'; ctx.font = '800 13px Nunito, sans-serif'; ctx.textAlign = 'center'; ctx.globalAlpha = 1; ctx.lineWidth = 3; ctx.strokeStyle = '#fff8ec'; ctx.strokeText(remote, x, y + 36); ctx.fillText(remote, x, y + 36); }
  ctx.restore();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  stickAim(dt);
  const inRound = S.screen === 'game' || S.screen === 'card' || S.screen === 'over';
  const list = inRound ? [...S.ents.values()] : demo;
  if (!inRound) demoStep(dt);
  else {
    const k = 1 - Math.exp(-dt * 14);
    for (const e of list) {
      e.x += (e.tx - e.x) * k; e.y += (e.ty - e.y) * k; e.dir = angLerp(e.dir, e.tdir, k);
      if (e.f & F.moving) e.phase += dt * ((e.f & F.running) ? 22 : 11);
      if ((e.f & F.running) && Math.random() < dt * 6) S.parts.push({ x: e.x, y: e.y + 4, vx: (Math.random() - .5) * 20, vy: -10, life: .6, kind: 'dust' });
    }
  }

  ctx.save();
  if (S.shake > 0) { ctx.translate((Math.random() - .5) * S.shake, (Math.random() - .5) * S.shake); S.shake = Math.max(0, S.shake - dt * 40); }
  ctx.drawImage(bg, 0, 0, W, H);
  // dead bodies first, then living animals sorted by y so lower ones overlap upper ones
  list.sort((a, b) => ((b.f & F.dead) - (a.f & F.dead)) || a.y - b.y);
  for (const e of list) drawAnimal(e);
  if (inRound) { drawMarks(); drawEatHint(); }

  for (const p of S.parts) {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .96; p.vy = p.vy * .96 + (p.kind === 'feather' ? 25 * dt : 0);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    if (p.kind === 'feather') { ctx.fillStyle = '#fffdf8'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 4, 1.6, p.life * 4, 0, 7); ctx.fill(); }
    else if (p.kind === 'smoke') { ctx.fillStyle = '#ddd'; ctx.beginPath(); ctx.arc(p.x, p.y, 6 + (1 - p.life) * 10, 0, 7); ctx.fill(); }
    else { ctx.fillStyle = '#b89565'; ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
  S.parts = S.parts.filter(p => p.life > 0);

  for (const p of S.pops) {
    p.life -= dt; p.y -= 18 * dt;
    ctx.globalAlpha = Math.min(1, p.life);
    ctx.font = '22px "Lilita One", sans-serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 5; ctx.strokeStyle = '#2b1d14'; ctx.strokeText(p.text, p.x, p.y);
    ctx.fillStyle = p.good ? '#ffd23f' : '#fff8ec'; ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
  S.pops = S.pops.filter(p => p.life > 0);

  if (S.playing) for (const [id, x, y] of S.cur || []) crosshair(x, y, S.start.farmers.find(p => p.id === id)?.name || 'Farmer');
  if (S.playing && S.role === 'farmer' && S.mouse.in) crosshair(S.mouse.x, S.mouse.y, null);
  ctx.restore();

  if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,240,${S.flash})`; ctx.fillRect(0, 0, W, H); S.flash = Math.max(0, S.flash - dt * 1.5); }
  if (!inRound) { ctx.fillStyle = 'rgba(43,29,20,.25)'; ctx.fillRect(0, 0, W, H); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
Sound.setScene({ playing: false, left: 999, animals: demo });
show('home');

// Start waking the server now, while the player is still typing a name.
if (ONLINE) fetch(SERVER + '/robots.txt', { mode: 'no-cors', cache: 'no-store' }).catch(() => {});

// Reloaded the page, or opened an invite link?
{
  const code = (location.pathname.match(/^\/([a-z]{4})$/i) || [])[1]?.toUpperCase() || null;
  if (code) { // rooms are temporary: search engines should only list the start page
    const no = document.createElement('meta'); no.name = 'robots'; no.content = 'noindex'; document.head.append(no);
  }
  let seat = null; try { seat = JSON.parse(sessionStorage.getItem('witb-seat')); } catch {}
  if (seat && (!code || seat.code === code)) { S.seat = seat; setInvite(null); comeBack(); }
  else { setInvite(code); if (code) go({ t: 'peek', code }); }
}
}
