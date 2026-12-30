// Measures how sheep move, so "the player looks like a bot" is a number and not a feeling.
// Positions are measured from outside, the way a watching farmer sees them.
// Run on its own to print the table: node test/motion.js [path/to/other/game.js]
const wrap = r => Math.atan2(Math.sin(r), Math.cos(r));
const rand = (a, b) => a + Math.random() * (b - a);
const pct = (arr, p) => { const s = arr.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };

function summary(m) {
  return {
    speedMid: pct(m.speed, 0.5), speedTop: pct(m.speed, 0.95),
    turnMid: pct(m.turn, 0.5), turnTop: pct(m.turn, 0.98),
    accelTop: pct(m.accel, 0.98),
    onGrid: m.grid / m.speed.length, // share of walking time facing an exact 45-degree step
  };
}

// Plays quiet rounds (no bells). The player is an ordinary keyboard user:
// holds one or two arrow keys for a while, lets go, waits, repeats.
function compare({ Game, CFG }, rounds, seconds, print) {
  const dt = 0.05;
  const data = { bot: { speed: [], turn: [], accel: [], grid: 0 }, me: { speed: [], turn: [], accel: [], grid: 0 } };
  for (let n = 0; n < rounds; n++) {
    const g = new Game([{ id: 1, name: 'F', role: 'farmer' }, { id: 2, name: 'W', role: 'wolf' }]);
    g.nextBell = 1e9; g.left = 1e9;
    const sheep = g.animals.filter(a => a.kind === 'sheep');
    const prev = new Map();
    let wait = 0, walking = false;
    for (let i = 0; i < seconds / dt; i++) {
      wait -= dt;
      if (wait <= 0) {
        walking = !walking;
        wait = walking ? rand(0.6, 4) : rand(0.5, 4);
        const [x, y] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]][Math.floor(rand(0, 8))];
        g.input(2, walking ? { t: 'in', r: x > 0, l: x < 0, d: y > 0, u: y < 0 } : { t: 'in' });
      }
      g.step(dt);
      for (const a of sheep) {
        const p = prev.get(a.id), m = a.owner !== null ? data.me : data.bot;
        const now = { x: a.x, y: a.y, dir: a.dir, v: 0 };
        // Skip moments when another animal is close enough to shove this one.
        const alone = g.animals.every(b => b === a || Math.hypot(a.x - b.x, a.y - b.y) > 22);
        if (p) {
          now.v = Math.hypot(a.x - p.x, a.y - p.y) / dt;
          if (alone && p.alone) {
            // only real starts and stops, however rare they are; steady walking and standing don't count
            const change = Math.abs(now.v - p.v) / dt;
            if (p.ready && change > 40) m.accel.push(change);
            now.ready = true;
            if (now.v > 4) {
              m.speed.push(now.v); m.turn.push(Math.abs(wrap(a.dir - p.dir)) / dt);
              const off = Math.abs(wrap(a.dir * 8)) / 8;
              if (off < 0.02) m.grid++;
            }
          }
        }
        now.alone = alone;
        prev.set(a.id, now);
      }
    }
  }
  const bot = summary(data.bot), me = summary(data.me);
  if (print) {
    const row = (name, k, d, unit) => console.log('     ' + name.padEnd(30) + bot[k].toFixed(d).padStart(8) + me[k].toFixed(d).padStart(8) + '  ' + unit);
    console.log('     ' + ''.padEnd(30) + '    bots  player');
    row('usual walking speed', 'speedMid', 1, 'px/s'); row('fast end of walking', 'speedTop', 1, 'px/s');
    row('usual turning while walking', 'turnMid', 2, 'rad/s'); row('sharpest turns', 'turnTop', 2, 'rad/s');
    row('hardest starts and stops', 'accelTop', 0, 'px/s per s'); row('time on exact 45-degree lines', 'onGrid', 2, '(share)');
  }
  return { bot, me };
}

module.exports = { compare };
if (require.main === module) compare(require(require('path').resolve(process.argv[2] || 'game.js')), 40, 60, true);
