// Headless checks of the game rules. Run: npm test
const assert = require('assert');
const { Game, CFG, F } = require('../game');

const players = () => [
  { id: 1, name: 'Farmer', role: 'farmer' },
  { id: 2, name: 'Wolfy', role: 'wolf' },
  { id: 3, name: 'Watcher', role: 'spectator' },
];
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
  g.nextBell = 0.01;
  g.step(0.05);
  assert.ok(g.bell);
  g.bell.type = 'lie';
  for (let i = 0; i < 25; i++) g.step(0.05);
  const bots = g.animals.filter(a => a.owner === null && a.alive);
  assert.ok(bots.every(a => a.lying), 'all bots should be lying down after reacting');
});

test('shooting a sheep wastes a shell, shooting the wolf ends the round', () => {
  const g = new Game(players());
  const w = g.animals.find(a => a.owner === 2);
  const sheep = g.animals.find(a => a.kind === 'sheep' && a.owner === null && Math.hypot(a.x - w.x, a.y - w.y) > 40);
  g.input(1, { t: 'shoot', x: sheep.x, y: sheep.y });
  assert.strictEqual(g.shells, 2);
  assert.strictEqual(sheep.alive, false);
  assert.ok(!g.over);
  g.input(1, { t: 'shoot', x: w.x, y: w.y }); // cooldown: ignored
  assert.strictEqual(g.shells, 2);
  g.step(1);
  g.input(1, { t: 'shoot', x: w.x, y: w.y });
  assert.strictEqual(g.over.winner, 'farmer');
});

test('running out of shells gives the wolves the win', () => {
  const g = new Game(players());
  for (let i = 0; i < 3; i++) { g.input(1, { t: 'shoot', x: 5, y: 5 }); g.step(1); }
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

test('timer runs out: wolves survive', () => {
  const g = new Game(players());
  g.left = 0.04; g.step(0.05);
  assert.strictEqual(g.over.winner, 'wolves');
});

test('farmer leaving ends the round', () => {
  const g = new Game(players());
  g.dropPlayer(1);
  assert.strictEqual(g.over.winner, 'wolves');
});

console.log(`\n${passed} tests passed`);
