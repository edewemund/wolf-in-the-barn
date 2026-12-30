// Plays many fast rounds with scripted wolves and farmers and prints who wins.
//   node test/balance.js [wolves] [rounds] [extraShells] [eatSec] [roundSec]
// The farmer script only gets the farmer's own snapshot, like a real player, and it
// misses things, reacts late and aims badly depending on its level.
// These are guesses about people, not people: use it to compare settings, not to prove fun.
const { Game, CFG, F } = require('../game');
const R = (a, b) => a + Math.random() * (b - a), chance = p => Math.random() < p;
const gauss = s => s * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(R(0, 6.283));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const WOLVES = {
  new:  { react: [0.4, 1.6], miss: 0.15, rest: [2, 9],   cover: 0,  stop: false },
  ok:   { react: [0.3, 1.0], miss: 0.05, rest: [7, 18],  cover: 4,  stop: true },
  good: { react: [0.2, 0.7], miss: 0.01, rest: [10, 26], cover: 12, stop: true },
  hides: { react: [0.3, 1.0], miss: 0.05, rest: [999, 999], cover: 0, stop: true }, // never eats, just waits
};
const FARMERS = {
  new:  { shake: 0.35, squawk: 0.4, bell: 0.12, delay: [1, 2],     sure: 0.6, aim: 9, nervous: 50 },
  ok:   { shake: 0.6,  squawk: 0.6, bell: 0.3,  delay: [0.7, 1.5], sure: 0.8, aim: 6, nervous: 120 },
  good: { shake: 0.85, squawk: 0.8, bell: 0.55, delay: [0.4, 1],   sure: 0.9, aim: 4, nervous: Infinity },
};

// ---------- wolf ----------
function wolfBrain(g, pid, L) {
  const b = { mode: 'rest', t: R(3, 8), rest: R(...L.rest), dir: 0, going: false, bell: null, target: null, waited: 0, resume: 0, asleep: false };
  const go = (a, run) => g.input(pid, { t: 'in', a, run }), halt = eat => g.input(pid, { t: 'in', eat });
  return dt => {
    const a = g.animals.find(x => x.owner === pid);
    if (!a || !a.alive) return;
    if (g.bell && b.bell?.of !== g.bell) b.bell = { of: g.bell, type: g.bell.type, in: chance(L.miss) ? 99 : R(...L.react), dir: Math.atan2(a.y - 300, a.x - 480) + R(-0.8, 0.8), spot: { x: R(120, 280), y: R(75, 105) }, end: R(0.2, 1.1) };
    if (b.bell) {
      b.bell.in -= dt;
      if (g.bell === b.bell.of && b.bell.in <= 0) {
        const T = b.bell.type;
        if (T === 'lie' && !b.asleep) { g.input(pid, { t: 'lie' }); b.asleep = true; }
        if (T === 'lie' || T === 'freeze') halt(false);
        if (T === 'scatter') { if (a.x < 70 || a.x > 890) b.bell.dir = Math.PI - b.bell.dir; if (a.y < 70 || a.y > 530) b.bell.dir = -b.bell.dir; go(b.bell.dir, true); }
        if (T === 'trough') { const d = dist(a, b.bell.spot); if (d < 14) halt(false); else go(Math.atan2(b.bell.spot.y - a.y, b.bell.spot.x - a.x), d > 90); }
        b.target = null; return;
      }
      if (g.bell !== b.bell.of) { b.bell.end -= dt; if (b.bell.end > 0) return; if (b.asleep) { g.input(pid, { t: 'lie' }); b.asleep = false; } b.bell = null; b.mode = 'rest'; b.going = false; b.t = R(0.3, 2); }
    }
    if (g.warn && L.stop && b.mode === 'eat') { b.mode = 'rest'; b.going = false; b.t = 1; }
    if (b.mode === 'rest') {
      // behave like a sheep: walk a bit, stand a bit, and drift towards the chickens
      b.rest -= dt; b.t -= dt;
      if (b.t <= 0) { b.going = !b.going; b.t = b.going ? R(1, 4) : R(0.5, 4); b.dir = chance(0.5) ? Math.atan2(395 - a.y, 760 - a.x) + R(-0.7, 0.7) : R(-3.14, 3.14); }
      b.going ? go(b.dir, false) : halt(false);
      if (b.rest <= 0) { b.mode = 'eat'; b.target = null; b.waited = 0; b.pause = 0; }
      return;
    }
    const hens = g.animals.filter(c => c.kind === 'chicken' && c.alive);
    if (!b.target || !b.target.alive) {
      if (b.target) { b.target = null; b.mode = 'rest'; b.rest = R(...L.rest); b.going = true; b.t = R(1, 3); b.dir = R(-3.14, 3.14); return; } // eaten: stroll away
      b.target = hens.sort((p, q) => dist(p, a) - dist(q, a))[0];
      if (!b.target) return;
    }
    const d = dist(a, b.target);
    if (d < 20) {
      const near = g.animals.some(s => s.kind === 'sheep' && s !== a && s.alive && dist(s, b.target) < 60);
      b.waited += dt;
      return halt(near || b.waited > L.cover); // better wolves wait for another sheep to stand close by
    }
    if ((b.pause -= dt) > 0) return halt(false);
    if (L.cover && chance(dt / 4)) { b.pause = R(0.4, 2); return halt(false); }
    go(Math.atan2(b.target.y - a.y, b.target.x - a.x), false);
  };
}

// ---------- farmer ----------
function farmerBrain(g, L) {
  const sus = new Map(), shaking = new Map(), plans = [];
  let time = 0, bell = null, cleared = new Set();
  const add = (id, v) => { if (!cleared.has(id)) sus.set(id, (sus.get(id) || 0) + v); };
  return (dt, events) => {
    time += dt;
    const s = g.snapshot(1), all = s.a.map(([id, k, x, y, dir, f]) => ({ id, k, x, y, f })).filter(a => !(a.f & F.dead));
    const sheep = all.filter(a => a.k === 0), near = (p, r) => sheep.filter(q => dist(p, q) < r).sort((p1, p2) => dist(p, p1) - dist(p, p2));
    const blame = (list, v) => list.forEach((q, i) => add(q.id, (i ? 0.45 : 1) * v / (list.length > 1 ? 1.3 : 1)));
    for (const [id, v] of sus) sus.set(id, v * Math.pow(0.5, dt / 40));
    // a chicken shakes
    for (const c of all.filter(a => a.k === 2)) {
      if (!(c.f & F.struggle)) { shaking.delete(c.id); continue; }
      if (!shaking.has(c.id)) shaking.set(c.id, chance(L.shake) ? R(...L.delay) : 99);
      const left = shaking.get(c.id) - dt; shaking.set(c.id, left);
      if (left <= 0) { shaking.set(c.id, 99); blame(near(c, 32), 1.1); }
    }
    // a chicken was just eaten: who is standing there?
    for (const e of events) if (e.t === 'eat' && chance(L.squawk)) plans.push({ at: time + R(...L.delay) * 0.5, who: near(e, 40).map(q => q.id) });
    for (const p of plans.filter(p => p.at <= time)) { plans.splice(plans.indexOf(p), 1); blame(p.who.map(id => ({ id })), 0.8); }
    // who gets the bell wrong?
    if (s.bell && !bell) bell = { type: s.bell.type, t: 0, watch: new Set(sheep.filter(() => chance(L.bell)).map(q => q.id)) };
    if (bell) {
      const t0 = bell.t; bell.t += dt;
      const when = { lie: 1.5, freeze: 1.5, scatter: 1.7, trough: 2.5 }[bell.type];
      if (t0 < when && bell.t >= when && s.bell) for (const q of sheep) if (bell.watch.has(q.id)) {
        const T = bell.type, wrong = T === 'lie' ? !(q.f & F.lying) : T === 'freeze' ? q.f & F.moving
          : T === 'scatter' ? !(q.f & F.running) && q.x > 80 && q.x < 880 && q.y > 80 && q.y < 520 : !(q.f & F.moving) && dist(q, { x: 200, y: 95 }) > 150;
        if (wrong) add(q.id, 0.95);
      }
      if (!s.bell) bell = null;
    }
    // shoot?
    if (g.cool > 0 || g.ready > 0) return;
    const top = sheep.map(q => ({ q, v: sus.get(q.id) || 0 })).sort((p, q) => q.v - p.v)[0];
    if (!top) return;
    const last = s.shells === 1 && s.left > 25, sure = last ? L.sure * 1.4 : L.sure;
    let target = top.v >= sure || (s.left < 15 && top.v > 0.2) ? top.q : null;
    if (!target && s.shells > 1 && chance(dt / L.nervous)) target = sheep[Math.floor(R(0, sheep.length))];
    if (!target) return;
    const before = g.shells;
    g.input(1, { t: 'shoot', x: target.x + gauss(L.aim), y: target.y + gauss(L.aim) });
    if (g.shells < before) { sus.set(target.id, top.v * 0.5); if (!g.animals.find(a => a.id === target.id).alive) cleared.add(target.id); }
  };
}

function play(wolves, wl, fl) {
  const g = new Game([{ id: 1, name: 'F', role: 'farmer' }, ...Array.from({ length: wolves }, (_, i) => ({ id: 2 + i, name: 'W' + i, role: 'wolf' }))]);
  const w = Array.from({ length: wolves }, (_, i) => wolfBrain(g, 2 + i, WOLVES[wl])), f = farmerBrain(g, FARMERS[fl]);
  while (!g.over) { for (const b of w) b(0.05); g.step(0.05); f(0.05, g.takeEvents()); }
  return g.over;
}

function table(wolves, rounds) {
  const out = [];
  for (const fl of Object.keys(FARMERS)) for (const wl of Object.keys(WOLVES)) {
    const c = { farmer: 0, feast: 0, shells: 0, time: 0, len: 0 };
    for (let i = 0; i < rounds; i++) { const o = play(wolves, wl, fl); c.len += o.time; if (o.winner === 'farmer') c.farmer++; else if (/feast/.test(o.reason)) c.feast++; else if (/shells/.test(o.reason)) c.shells++; else c.time++; }
    const p = n => Math.round(n / rounds * 100) + '%';
    out.push({ farmer: fl, wolf: wl, 'farmer wins': p(c.farmer), 'wolves: feast': p(c.feast), 'wolves: no shells': p(c.shells), 'wolves: time up': p(c.time), 'avg sec': Math.round(c.len / rounds) });
  }
  return out;
}
// One line per setting: farmer win % for each farmer/wolf pair.
function line(wolves, rounds, name) {
  const t = table(wolves, rounds);
  console.log(name.padEnd(44), t.map(r => `${r.farmer[0]}/${r.wolf[0]}:${r['farmer wins'].padStart(4)}(${r['wolves: feast']})`).join(' '));
}
module.exports = { table, play, line };
if (require.main === module) {
  const [wolves = 1, rounds = 200, extra, eat, sec] = process.argv.slice(2).map(Number);
  if (extra) CFG.extraShells = extra; if (eat) CFG.eatSec = eat; if (sec) CFG.roundSec = sec;
  console.log(`${wolves} wolf/wolves, ${wolves + CFG.extraShells} shells, eating takes ${CFG.eatSec}s, ${CFG.roundSec}s rounds, ${rounds} rounds each`);
  console.table(table(wolves, rounds));
}
