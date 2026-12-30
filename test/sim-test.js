// Headless checks of the game rules. Run: npm test
const assert = require('assert');
const { Game, CFG, BELLS, F } = require('../game');
const { compare } = require('./motion');

const players = () => [
  { id: 1, name: 'Farmer', role: 'farmer' },
  { id: 2, name: 'Wolfy', role: 'wolf' },
  { id: 3, name: 'Watcher', role: 'spectator' },
];
// Skips the warning and rings this bell right now.
function ring(g, type) { g.warn = { type, left: 0.01 }; g.step(0.05); assert.strictEqual(g.bell.type, type); }
const run = (g, sec) => { for (let i = 0; i < Math.round(sec / 0.05); i++) g.step(0.05); };
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };

test('setup: one wolf sheep, shells and chicken goal', () => {
  const g = new Game(players());
  const wolves = g.animals.filter(a => a.owner !== null);
  assert.strictEqual(wolves.length, 1);
  assert.strictEqual(wolves[0].kind, 'sheep');
  assert.strictEqual(g.shells, 1 + CFG.extraShells);
  assert.strictEqual(g.need, 3);
});

test('farmer snapshot never reveals a living wolf', () => {
  const g = new Game(players());
  for (let i = 0; i < 200; i++) g.step(0.05);
  const snap = g.snapshot(1);
  assert.ok(snap.a.every(r => !(r[5] & F.wolf)));
  assert.strictEqual(snap.cur, null);
});

test('wolf and spectator see the wolf', () => {
  const g = new Game(players());
  const id = g.players[1].animal;
  for (const pid of [2, 3]) assert.ok(g.snapshot(pid).a.find(r => r[0] === id)[5] & F.wolf);
});

test('wolf moves with input, bots stay inside the fence', () => {
  const g = new Game(players());
  const w = g.animals.find(a => a.owner === 2);
  const x0 = w.x;
  g.input(2, { t: 'in', l: true });
  for (let i = 0; i < 20; i++) g.step(0.05);
  assert.ok(w.x < x0 || w.x <= CFG.fence + 9);
  for (let i = 0; i < 2000; i++) g.step(0.05);
  for (const a of g.animals.filter(a => a.alive)) {
    assert.ok(a.x >= CFG.fence && a.x <= CFG.W - CFG.fence && a.y >= CFG.fence && a.y <= CFG.H - CFG.fence, 'animal escaped');
  }
});

test('bell rings and bots react to it', () => {
  const g = new Game(players());
  ring(g, 'lie');
  for (let i = 0; i < 25; i++) g.step(0.05);
  const bots = g.animals.filter(a => a.owner === null && a.alive);
  assert.ok(bots.every(a => a.lying), 'all bots should be lying down after reacting');
});

test('shooting a sheep wastes a shell, shooting the wolf ends the round', () => {
  const g = new Game(players());
  const w = g.animals.find(a => a.owner === 2);
  const sheep = g.animals.find(a => a.kind === 'sheep' && a.owner === null && Math.hypot(a.x - w.x, a.y - w.y) > 40);
  g.input(1, { t: 'shoot', x: sheep.x, y: sheep.y });
  assert.strictEqual(g.shells, CFG.extraShells);
  assert.strictEqual(sheep.alive, false);
  assert.ok(!g.over);
  g.input(1, { t: 'shoot', x: w.x, y: w.y }); // cooldown: ignored
  assert.strictEqual(g.shells, CFG.extraShells);
  g.step(1);
  g.input(1, { t: 'shoot', x: w.x, y: w.y });
  assert.strictEqual(g.over.winner, 'farmer');
});

test('running out of shells gives the wolves the win', () => {
  const g = new Game(players());
  for (let i = 0; i < 1 + CFG.extraShells; i++) { g.input(1, { t: 'shoot', x: 5, y: 5 }); g.step(1); }
  assert.strictEqual(g.over.winner, 'wolves');
});

test('wolf eats chickens and wins the feast', () => {
  const g = new Game(players());
  const w = g.animals.find(a => a.owner === 2);
  g.nextBell = 999;
  for (let n = 0; n < 3; n++) {
    const c = g.animals.find(a => a.kind === 'chicken' && a.alive);
    w.x = c.x - 15; w.y = c.y;
    g.input(2, { t: 'in', eat: true });
    // The wolf eats the nearest chicken, which may be a neighbour of c.
    for (let i = 0; i < 100 && g.eaten === n; i++) { if (c.alive) { w.x = c.x - 15; w.y = c.y; } g.step(0.05); }
    assert.strictEqual(g.eaten, n + 1, 'a chicken should be eaten');
  }
  assert.strictEqual(g.over.winner, 'wolves');
});

test('timer runs out: hungry wolves lose', () => {
  const g = new Game(players());
  g.left = 0.04; g.step(0.05);
  assert.strictEqual(g.over.winner, 'farmer');
});

test('farmer leaving ends the round', () => {
  const g = new Game(players());
  g.dropPlayer(1);
  assert.strictEqual(g.over.winner, 'wolves');
});

test('every bell is announced 2 seconds early to everyone, and nobody reacts yet', () => {
  for (const type of Object.keys(BELLS)) {
    const g = new Game(players());
    g.nextBell = 0.01; g.step(0.05);
    assert.ok(g.warn && !g.bell, 'the warning should come before the bell');
    g.warn.type = type;
    for (const pid of [1, 2, 3]) {
      const w = g.snapshot(pid).warn;
      assert.deepStrictEqual(w, { type, label: BELLS[type].label, left: 2 });
    }
    let sec = 0;
    while (g.warn) {
      assert.ok(g.animals.every(a => !a.act && !a.wantLie && !a.lying && !a.running), 'a bot reacted during the warning');
      g.step(0.05); sec += 0.05;
    }
    assert.ok(Math.abs(sec - 2) < 0.11, `warning lasted ${sec}`);
    assert.strictEqual(g.bell.type, type);
    assert.strictEqual(g.snapshot(1).warn, null);
    assert.ok(g.takeEvents().some(e => e.t === 'bell' && e.type === type));
  }
});

test('bots do not all wake up at the same moment', () => {
  const g = new Game(players());
  ring(g, 'lie'); run(g, BELLS.lie.dur - 0.2);
  const bots = g.animals.filter(a => a.owner === null);
  assert.ok(bots.every(a => a.lying));
  const woke = new Map();
  for (let i = 0; i < 60; i++) { g.step(0.05); for (const a of bots) if (!a.lying && !woke.has(a.id)) woke.set(a.id, i); }
  assert.strictEqual(woke.size, bots.length, 'everyone should wake up');
  assert.ok(new Set(woke.values()).size >= 6, 'wake-up times should be spread out');
});

test('a wolf brakes before lying down, then wakes up on the second press', () => {
  const g = new Game(players());
  const w = g.animals.find(a => a.owner === 2);
  g.nextBell = 999; w.x = 480; w.y = 300; w.dir = 0;
  g.input(2, { t: 'in', r: true, run: true }); run(g, 1.5);
  assert.ok(w.running);
  g.input(2, { t: 'lie' }); g.step(0.05);
  assert.ok(!w.lying && w.v > 0, 'should still be slowing down');
  run(g, 0.7);
  assert.ok(w.lying && !w.moving);
  g.input(2, { t: 'lie' }); run(g, 0.2);
  assert.ok(!w.lying && w.moving);
});

test('a player can answer the trough bell as well as the bots do', () => {
  // Same bell, started from anywhere: the player only uses the arrow keys and Shift.
  let botIn = 0, bots = 0, meIn = 0, botTop = 0, meTop = 0;
  const rounds = 60;
  for (let n = 0; n < rounds; n++) {
    const g = new Game(players());
    const w = g.animals.find(a => a.owner === 2);
    const T = CFG.trough, gx = T.x + T.w / 2, gy = T.y + T.h + 30;
    const there = a => Math.abs(a.x - gx) < T.w / 2 + 25 && a.y < gy + 45;
    ring(g, 'trough');
    for (let i = 0; g.bell; i++) {
      if (i > 8) {
        const dx = gx - w.x, dy = gy - w.y, d = Math.hypot(dx, dy);
        g.input(2, d < 20 ? { t: 'in' } : { t: 'in', l: dx < -10, r: dx > 10, u: dy < -10, d: dy > 10, run: d > 90 });
      }
      g.step(0.05);
      meTop = Math.max(meTop, w.v);
      for (const a of g.animals) if (a.kind === 'sheep' && a !== w) botTop = Math.max(botTop, a.v);
    }
    const others = g.animals.filter(a => a.kind === 'sheep' && a !== w);
    bots += others.length; botIn += others.filter(there).length; meIn += there(w);
  }
  console.log(`     at the trough in time: bots ${(botIn / bots * 100).toFixed(0)}%, player ${(meIn / rounds * 100).toFixed(0)}%  |  top speed: bots ${botTop.toFixed(1)}, player ${meTop.toFixed(1)}`);
  assert.ok(botIn / bots > 0.85 && meIn / rounds > 0.8);
  assert.ok(Math.abs(botTop - meTop) < 4);
});

test('player sheep and bot sheep move alike (measured)', () => {
  const { bot, me } = compare({ Game, CFG }, 25, 60, true);
  const close = (k, tol) => assert.ok(Math.abs(bot[k] - me[k]) <= tol * Math.max(bot[k], me[k]), `${k}: bots ${bot[k]}, player ${me[k]}`);
  close('speedMid', 0.1); close('speedTop', 0.1);
  close('turnTop', 0.3); close('accelTop', 0.3);
  assert.ok(me.turnMid > 0.05, 'the player should not walk in ruler-straight lines');
  assert.ok(me.onGrid < 0.35, `the player faces exact keyboard directions ${me.onGrid} of the time`);
});

test('the farmer gets the same data whichever sheep is the wolf', () => {
  for (const type of Object.keys(BELLS)) {
    const g = new Game(players());
    const sheep = g.animals.filter(a => a.kind === 'sheep');
    const check = () => {
      const w = sheep.find(a => a.owner !== null), other = sheep.find(a => a.owner === null);
      const before = JSON.stringify(g.snapshot(1));
      w.owner = null; other.owner = 2; g.players[1].animal = other.id;
      assert.strictEqual(JSON.stringify(g.snapshot(1)), before);
      other.owner = null; w.owner = 2; g.players[1].animal = w.id;
      const s = g.snapshot(1);
      assert.deepStrictEqual(Object.keys(s).sort(), ['a', 'bell', 'cur', 'eaten', 'left', 'need', 'ready', 'shells', 't', 'warn', 'wolves']);
      assert.ok(s.a.every(r => r.length === 6), 'no extra fields per animal');
    };
    g.input(2, { t: 'in', r: true, run: true }); run(g, 0.5); check();
    g.warn = { type, left: 2 }; run(g, 1); check();
    g.input(2, { t: 'lie' }); run(g, 1.5); check();
    run(g, 1); check();
  }
});

test('get-ready time: nobody can shoot or eat and the clock waits', () => {
  const g = new Game(players(), { ready: CFG.readySec });
  const w = g.animals.find(a => a.owner === 2), c = g.animals.find(a => a.kind === 'chicken');
  g.input(2, { t: 'in', eat: true });
  for (let i = 0; i < 100; i++) { w.x = c.x - 15; w.y = c.y; g.step(0.05); }
  g.input(1, { t: 'shoot', x: w.x, y: w.y });
  assert.ok(g.eaten === 0 && w.alive && g.shells === 1 + CFG.extraShells && g.left === CFG.roundSec);
  run(g, 4);
  assert.ok(g.ready === 0 && g.left < CFG.roundSec, 'the round should have started');
});

test('only the wolf itself is told it can eat', () => {
  const g = new Game(players()); g.nextBell = 999;
  const w = g.animals.find(a => a.owner === 2), c = g.animals.find(a => a.kind === 'chicken');
  g.input(2, { t: 'in', eat: true });
  for (let i = 0; i < 9; i++) { w.x = c.x - 15; w.y = c.y; g.step(0.05); }
  const me = g.snapshot(2).me;
  assert.ok(me.near && me.eat > 0 && me.eat < 1, JSON.stringify(me));
  for (const pid of [1, 3]) assert.ok(!('me' in g.snapshot(pid)));
});

test('practice teaches walk, sleep, wake and eat, and repeats a missed bell', () => {
  const g = new Game([{ id: 2, name: 'You', role: 'wolf' }], { practice: true });
  const w = g.wolfAnimals()[0], step = () => g.snapshot(2).step;
  assert.strictEqual(step(), 'walk');
  g.input(2, { t: 'in', r: true }); run(g, 5);
  assert.strictEqual(step(), 'sleep');
  g.input(2, { t: 'in' }); run(g, 10); // sleeps through nothing: the bell passes
  assert.strictEqual(step(), 'sleep');
  for (let i = 0; i < 400 && !g.bell; i++) g.step(0.05);
  g.input(2, { t: 'lie' }); run(g, 1);
  assert.strictEqual(step(), 'wake');
  run(g, 6); g.input(2, { t: 'lie' }); run(g, 0.2);
  assert.strictEqual(step(), 'eat');
  g.input(2, { t: 'in', eat: true });
  for (let i = 0; i < 80 && !g.eaten; i++) { const c = g.animals.find(a => a.kind === 'chicken' && a.alive); w.x = c.x - 15; w.y = c.y; g.step(0.05); }
  g.step(0.05);
  assert.strictEqual(step(), 'done');
  assert.ok(!g.over);
});

test('joystick: any angle works, nonsense is ignored', () => {
  const g = new Game(players()); g.nextBell = 999;
  const w = g.animals.find(a => a.owner === 2);
  const heading = a => { w.x = 480; w.y = 300; g.input(2, { t: 'in', a }); run(g, 2); let sx = 0, sy = 0; for (let i = 0; i < 200; i++) { w.x = 480; w.y = 300; g.step(0.05); sx += Math.cos(w.dir); sy += Math.sin(w.dir); } return Math.atan2(sy, sx); };
  assert.ok(Math.abs(heading(0.4) - 0.4) < 0.35);
  assert.ok(Math.abs(heading(0.4 + Math.PI * 8) - 0.4) < 0.35);
  for (const bad of [NaN, Infinity, '1', null, {}, [2]]) {
    g.input(2, { t: 'in', a: bad }); run(g, 1);
    assert.ok(!w.moving && Number.isFinite(w.x) && Number.isFinite(w.dir));
  }
});

console.log(`\n${passed} tests passed`);
