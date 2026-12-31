// Wolf in the Barn - authoritative game simulation (runs on the server only).
// The server decides everything: where animals are, who got shot, who won.
// Clients only send inputs and draw what the server tells them.

const CFG = {
  W: 960, H: 600, fence: 30,
  tickRate: 20,                 // simulation steps per second
  roundSec: 180,
  readySec: 8,                  // time to read your role: no clock, no shooting, no eating
  bellEvery: [16, 28],          // seconds between bells (random in range, warning included)
  warnSec: 2,                   // everyone is told which bell is coming this long before it rings
  react: [0.15, 0.9],           // how late bots react to the bell (seconds)
  resume: [0.1, 1.3],           // how late bots go back to normal after it (seconds)
  eatSec: 0.8, eatRange: 28,
  dawnWinner: 'farmer',         // who wins when time runs out (was 'wolves', but then just hiding won 80-90% of rounds)
  yardPull: 0.35,               // how often a sheep or pig strolls to the chicken yard (gives wolves cover)
  roam: 0.3,                    // how often it crosses to a random far spot (keeps the field from emptying)
  shotCooldown: 0.9,
  refundSec: 0.6,               // two farmers fire at the same animal: the late shot costs nothing
  counts: { sheep: 12, pig: 5, chicken: 7 }, // big teams get a few more, see the constructor
  speed: { sheep: 36, pig: 28, chicken: 50 },
  runMul: 2.3,
  // How bodies move. Bots and players share these, so nobody stands out.
  accel:   { sheep: 110, pig: 90, chicken: 260 },  // speeding up, pixels/s per second
  brake:   { sheep: 170, pig: 150, chicken: 300 }, // slowing down
  turn:    { sheep: 3.2, pig: 2.8, chicken: 6 },   // fastest turn, radians per second
  turnAcc: { sheep: 18, pig: 16, chicken: 45 },    // how quickly a turn builds up
  drift: 0.35,                  // how far a walking animal weaves off its line (radians)
  pace: 0.1,                    // how much its speed rises and falls (0.1 = 10%)
  hitRadius: { sheep: 15, pig: 15, chicken: 10 },
  trough: { x: 110, y: 30, w: 180, h: 30 },
  hen: { x: 820, y: 470, w: 110, h: 100 },
  chickenArea: { x: 620, y: 330, w: 310, h: 130 },
};

// Fair teams, found by playing thousands of scripted rounds (test/balance.js).
// 'farmers v wolves': [shells for EACH farmer, chickens the wolves must eat].
// More farmers have more eyes, so each one gets fewer shells.
const SPLITS = {
  '1v1': [4, 3],
  '1v2': [5, 5], '2v1': [1, 3],
  '1v3': [4, 7], '2v2': [3, 4], '3v1': [1, 3],
  '1v4': [6, 9], '2v3': [3, 6], '3v2': [2, 4], '4v1': [1, 3],
  '2v4': [4, 7], '3v3': [2, 6], '4v2': [1, 5], '5v1': [1, 3], // no 1v5: one farmer cannot win it
  '2v5': [4, 10], '3v4': [2, 8], '4v3': [2, 5], '5v2': [1, 5],
  '3v5': [3, 8], '4v4': [2, 7], '5v3': [2, 5],
  '3v6': [3, 11], '4v5': [2, 8], '5v4': [2, 6], '6v3': [1, 7],
  '3v7': [3, 12], '4v6': [2, 11], '5v5': [2, 7], '6v4': [2, 5],
};
// What the game suggests for each number of players.
const BEST = { 2: '1v1', 3: '1v2', 4: '2v2', 5: '2v3', 6: '2v4', 7: '3v4', 8: '3v5', 9: '4v5', 10: '4v6' };
const HELP = { none: 0, wolves: -1, farmers: 1 }; // the host can move the goal by one chicken

// Every split for this many players: [{ f, w, shells, goal, best }]
function splitsFor(n) {
  return Object.entries(SPLITS).map(([k, [shells, goal]]) => {
    const [f, w] = k.split('v').map(Number);
    return { f, w, shells, goal, best: BEST[n] === k };
  }).filter(s => s.f + s.w === n);
}

// Who farms next: whoever has farmed least, then whoever has waited longest.
// players: [{ farmed, lastFarmed }] (number of times, and in which round)
function pickFarmers(players, count) {
  return [...players].sort((a, b) => a.farmed - b.farmed || a.lastFarmed - b.lastFarmed).slice(0, count);
}

const BELLS = {
  freeze:  { dur: 4,   label: 'Freeze' },
  lie:     { dur: 5,   label: 'Sleep' },
  trough:  { dur: 9,   label: 'Run to the trough' },
  scatter: { dur: 2.5, label: 'Scatter' },
};
const BELL_TYPES = Object.keys(BELLS);
const KIND_CODE = { sheep: 0, pig: 1, chicken: 2 };

// Flags packed into one number per animal in each snapshot (saves bandwidth).
const F = { moving: 1, lying: 2, dead: 4, wolf: 8, struggle: 16, running: 32 };

const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = r => Math.atan2(Math.sin(r), Math.cos(r)); // any angle -> -PI..PI
const EDGE = CFG.fence + 8;   // closest an animal's centre gets to the outside
const STILL = 4;              // slower than this counts as standing
const inBuilding = (x, y, pad) => [CFG.trough, CFG.hen].some(r =>
  x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad);

function randomSpot(kind) {
  const m = CFG.fence + 20;
  if (kind === 'chicken') {
    const a = CFG.chickenArea;
    return { x: rand(a.x, a.x + a.w), y: rand(a.y, a.y + a.h) };
  }
  return { x: rand(m, CFG.W - m), y: rand(CFG.trough.y + CFG.trough.h + 20, CFG.H - m) };
}

class Game {
  // players: [{ id, name, role: 'farmer' | 'wolf' | 'spectator' }]
  // ready: seconds before the round really starts.
  // practice: one wolf alone, guided step by step, with no clock and no farmer.
  // help: 'none' | 'wolves' | 'farmers', an easier or harder chicken goal.
  constructor(players, { ready = 0, practice = false, help = 'none' } = {}) {
    this.players = players;
    this.ready = ready;
    this.practice = practice ? { step: 'walk', walked: 0, slept: false, doneFor: 0 } : null;
    this.left = CFG.roundSec;
    this.animals = [];
    this.events = [];
    this.inputs = {};
    this.over = null;
    this.eaten = 0;
    this.bell = null;
    this.warn = null;           // the announced bell that has not rung yet
    this.nextBell = rand(...CFG.bellEvery) - CFG.warnSec; // seconds until the next warning
    this.time = 0;

    const farmers = players.filter(p => p.role === 'farmer'), wolfCount = players.filter(p => p.role === 'wolf').length;
    const [shells, goal] = SPLITS[`${farmers.length}v${wolfCount}`] || [4, wolfCount + 2];
    this.need = practice ? 1 : goal + (HELP[help] || 0); // chickens the wolves must eat to win
    this.guns = new Map(farmers.map(p => [p.id, { shells, cool: 0, cur: null }])); // each farmer has their own
    // Enough sheep to hide among, and a couple of chickens more than the goal.
    const counts = { ...CFG.counts, sheep: Math.max(CFG.counts.sheep, wolfCount + 9), chicken: Math.max(CFG.counts.chicken, this.need + 2) };

    let id = 0;
    for (const kind of ['sheep', 'pig', 'chicken']) {
      for (let i = 0; i < counts[kind]; i++) {
        const p = randomSpot(kind);
        this.animals.push({
          id: id++, kind, x: p.x, y: p.y, dir: rand(0, Math.PI * 2),
          state: 'idle', t: rand(0, 3), tx: p.x, ty: p.y,
          v: 0, w: 0,           // current speed and turning speed
          sway: [rand(0.5, 1.1), rand(0, 7), rand(1.6, 2.4), rand(0, 7), rand(0.3, 0.8), rand(0, 7)],
          alive: true, eaten: false, diedAt: -Infinity, away: false, wantLie: false, lying: false, moving: false, running: false,
          owner: null, struggle: false, eatT: 0, eatId: -1,
          giveUp: 0, act: null, heard: null, react: 0, resume: 0, heading: 0, runTo: 0, // bot brain
        });
      }
    }

    // Each wolf player secretly takes over a random sheep.
    const sheep = this.animals.filter(a => a.kind === 'sheep');
    for (const p of players.filter(p => p.role === 'wolf')) {
      const free = sheep.filter(a => a.owner === null);
      const a = pick(free);
      a.owner = p.id;
      p.animal = a.id;
      this.inputs[p.id] = {};
    }
    if (this.practice) {
      this.nextBell = Infinity; // the lesson rings its own bell
      const w = this.wolfAnimals()[0];
      w.x = CFG.W / 2; w.y = CFG.H / 2 + 20;
    }
  }

  // Shells left, all farmers together.
  get shells() { let n = 0; for (const g of this.guns.values()) n += g.shells; return n; }
  get theFarmer() { return this.players.filter(p => p.role === 'farmer').length > 1 ? 'The farmers' : 'The farmer'; }

  wolfAnimals() { return this.animals.filter(a => a.owner !== null); }

  // How many wolves take part, caught ones included.
  wolfTotal() { return this.players.filter(p => p.animal !== undefined).length; }

  // --- inputs from players -------------------------------------------------
  input(pid, msg) {
    if (this.over) return;
    const p = this.players.find(p => p.id === pid);
    if (!p) return;
    if (p.role === 'wolf') {
      const a = this.animals.find(a => a.owner === pid);
      if (!a || !a.alive) return;
      if (msg.t === 'in') {
        this.inputs[pid] = { u: !!msg.u, d: !!msg.d, l: !!msg.l, r: !!msg.r, run: !!msg.run, eat: !!msg.eat,
          a: Number.isFinite(msg.a) ? wrap(msg.a) : null }; // a: joystick direction, any angle
      } else if (msg.t === 'lie') {
        a.wantLie = !a.wantLie;
      }
    } else if (p.role === 'farmer') {
      if (msg.t === 'cur') {
        if (Number.isFinite(msg.x) && Number.isFinite(msg.y)) this.guns.get(pid).cur = { x: clamp(msg.x, 0, CFG.W), y: clamp(msg.y, 0, CFG.H) };
      }
      else if (msg.t === 'shoot') this.shoot(p, msg.x, msg.y);
    }
  }

  shoot(p, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const gun = this.guns.get(p.id);
    if (this.ready > 0 || !gun || gun.cool > 0 || gun.shells <= 0) return;
    let hit = null, best = Infinity;
    for (const a of this.animals) {
      if (!a.alive) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < CFG.hitRadius[a.kind] && d < best) { best = d; hit = a; }
    }
    // A teammate shot this animal a blink earlier: don't waste a shell on it.
    if (!hit && this.animals.some(a => this.time - a.diedAt < CFG.refundSec && Math.hypot(a.x - x, a.y - y) < CFG.hitRadius[a.kind])) return;
    gun.shells--;
    gun.cool = CFG.shotCooldown;
    const ev = { t: 'shot', x: Math.round(x), y: Math.round(y), id: hit ? hit.id : null, wolf: false, name: null };
    if (hit) {
      hit.alive = false;
      hit.diedAt = this.time;
      hit.moving = hit.running = hit.lying = hit.wantLie = false;
      hit.v = hit.w = 0;
      if (hit.owner !== null) {
        ev.wolf = true;
        const owner = this.players.find(pl => pl.id === hit.owner);
        ev.name = owner ? owner.name : 'a wolf';
      }
    }
    this.events.push(ev);
    const wolvesLeft = this.wolfAnimals().filter(a => a.alive).length;
    if (wolvesLeft === 0) this.end('farmer', 'Every wolf was caught.');
    else if (this.shells === 0) this.end('wolves', `${this.theFarmer} ran out of shells.`);
  }

  // The connection dropped (or came back). Until the player returns, a wolf's
  // sheep behaves like any other sheep, so the farmers can't spot the disconnect.
  setAway(pid, away) {
    const gun = this.guns.get(pid);
    if (gun) gun.cur = null;
    const a = this.animals.find(a => a.owner === pid);
    if (!a || !a.alive || a.away === away) return;
    a.away = away;
    this.inputs[pid] = {};
    if (away) this.toBot(a);
    else { a.act = null; a.wantLie = a.lying; } // still asleep? the player decides when to get up
  }

  // Hands a player's sheep to the bot brain without a visible jump.
  toBot(a) {
    a.state = 'idle'; a.t = rand(0.3, 2); a.eatT = 0; a.eatId = -1;
    a.react = rand(0, 0.4); a.resume = rand(...CFG.resume);
    const asleep = a.wantLie && this.bell && this.bell.type === 'lie';
    a.act = asleep ? 'lie' : null;
    a.heard = asleep ? this.bell : null;
    a.wantLie = !!asleep;
  }

  // A player left for good. A wolf's sheep goes back to being a normal bot.
  dropPlayer(pid) {
    const p = this.players.find(p => p.id === pid);
    if (!p) return;
    if (p.role === 'farmer') {
      p.role = 'spectator';
      this.guns.delete(pid);
      if (!this.guns.size) this.end('wolves', 'The farmer left the game.');
      else if (this.shells === 0) this.end('wolves', `${this.theFarmer} ran out of shells.`);
      return;
    }
    const a = this.animals.find(a => a.owner === pid), before = this.wolfTotal();
    if (a) { a.owner = null; if (a.alive && !a.away) this.toBot(a); a.away = false; }
    p.role = 'spectator';
    if (a && a.alive) {
      delete p.animal; // it really is just a sheep now
      this.need = Math.max(this.eaten + 1, Math.round(this.need * this.wolfTotal() / before)); // fewer wolves, smaller goal
    }
    if (this.wolfAnimals().filter(a => a.alive).length === 0 && !this.over)
      this.end('farmer', 'All the wolves left.');
  }

  end(winner, reason) {
    if (this.over) return;
    this.over = {
      winner, reason,
      wolves: this.players.filter(p => p.animal !== undefined).map(p => ({ name: p.name, id: p.animal })),
      eaten: this.eaten, need: this.need, shellsLeft: this.shells,
      time: Math.round(CFG.roundSec - this.left),
    };
  }

  // --- simulation ---------------------------------------------------------
  step(dt) {
    if (this.over) return;
    this.time += dt;
    if (this.ready > 0) {
      this.ready = Math.max(0, this.ready - dt);
      return this.moveAll(dt);
    }
    if (this.practice) this.stepPractice(dt);
    else this.left -= dt;
    for (const g of this.guns.values()) g.cool = Math.max(0, g.cool - dt);
    if (this.left <= 0) { this.left = 0; return this.end(CFG.dawnWinner, CFG.dawnWinner === 'farmer' ? 'Morning came and the wolves were still hungry.' : 'The wolves survived until morning.'); }

    // Bells: quiet -> warning (nobody reacts yet) -> bell -> quiet
    if (this.bell) {
      this.bell.left -= dt;
      if (this.bell.left <= 0) {
        this.bell = null;
        this.nextBell = rand(...CFG.bellEvery) - CFG.warnSec;
      }
    } else if (this.warn) {
      this.warn.left -= dt;
      if (this.warn.left <= 0) {
        const type = this.warn.type;
        this.warn = null;
        this.bell = { type, left: BELLS[type].dur };
        this.events.push({ t: 'bell', type, label: BELLS[type].label });
        for (const a of this.animals) { a.react = rand(...CFG.react); a.resume = rand(...CFG.resume); }
      }
    } else {
      this.nextBell -= dt;
      if (this.nextBell <= 0) this.warn = { type: pick(BELL_TYPES), left: CFG.warnSec };
    }

    this.moveAll(dt);
  }

  moveAll(dt) {
    for (const a of this.animals) a.struggle = false;
    for (const a of this.animals) {
      if (!a.alive) continue;
      if (a.owner !== null && !a.away) this.stepWolf(a, dt);
      else this.stepBot(a, dt);
    }
    this.separate();
  }

  // Walk about -> sleep when the bell rings -> wake up -> eat a chicken.
  stepPractice(dt) {
    const p = this.practice, w = this.wolfAnimals()[0];
    if (!w) return;
    if (p.step === 'walk') {
      p.walked += w.v * dt;
      if (p.walked > 60) p.step = 'sleep';
    } else if (p.step === 'sleep') {
      if (!this.bell && !this.warn) this.warn = { type: 'lie', left: CFG.warnSec + 1 }; // missed it? it rings again
      if (this.bell && w.lying) p.step = 'wake';
    } else if (p.step === 'wake') {
      if (!this.bell && !w.lying) p.step = 'eat';
    } else if (p.step === 'eat') {
      if (this.eaten > 0) p.step = 'done';
    } else p.doneFor += dt;
  }

  // Not while everyone reads their role, and not before the practice gets to it.
  canEat() { return this.ready <= 0 && (!this.practice || this.practice.step === 'eat'); }

  // The chicken this wolf could eat right now, if any. It sticks with the one
  // it already started on, so two chickens close together can't reset the progress.
  chickenInReach(a) {
    const dist = c => Math.hypot(c.x - a.x, c.y - a.y);
    const near = this.animals.filter(c => c.kind === 'chicken' && c.alive && dist(c) < CFG.eatRange);
    return near.find(c => c.id === a.eatId) || near.sort((p, q) => dist(p) - dist(q))[0] || null;
  }

  // The one and only way an animal moves. Bots and players both come through
  // here, so speed, turning, starting and stopping always look the same.
  // heading: which way it wants to go (null = no wish), speed: how fast (0 = stop).
  steer(a, heading, speed, dt) {
    if (a.wantLie) { speed = 0; heading = null; }
    if (a.lying && !a.wantLie) a.lying = false;

    if (heading !== null && speed > 0) {
      // Nothing alive walks a ruler-straight line: weave a little.
      const [f1, p1, f2, p2, f3, p3] = a.sway, t = this.time;
      heading += CFG.drift * (0.7 * Math.sin(f1 * t + p1) + 0.3 * Math.sin(f2 * t + p2));
      speed *= 1 + CFG.pace * Math.sin(f3 * t + p3);
      // Close to the fence, ease off and turn along it instead of pushing into it.
      let hx = Math.cos(heading), hy = Math.sin(heading);
      const room = d => clamp(d / 30, 0, 1);
      hx *= room(hx < 0 ? a.x - EDGE : CFG.W - EDGE - a.x);
      hy *= room(hy < 0 ? a.y - EDGE : CFG.H - EDGE - a.y);
      const free = Math.hypot(hx, hy);
      if (free < 0.12) { heading = null; speed = 0; }
      else { heading = Math.atan2(hy, hx); speed *= free; }
    }

    // Turning: speeds up, holds, then eases out as the body lines up.
    const err = heading === null ? 0 : wrap(heading - a.dir);
    const wantW = clamp(err * 5, -CFG.turn[a.kind], CFG.turn[a.kind]);
    const dw = CFG.turnAcc[a.kind] * dt;
    a.w += clamp(wantW - a.w, -dw, dw);
    a.dir = wrap(a.dir + a.w * dt);

    // Speed: builds up and dies down gradually, and drops in sharp turns.
    const goal = speed * clamp(Math.cos(err), 0.2, 1);
    a.v += clamp(goal - a.v, -CFG.brake[a.kind] * dt, CFG.accel[a.kind] * dt);
    a.x += Math.cos(a.dir) * a.v * dt;
    a.y += Math.sin(a.dir) * a.v * dt;

    if (a.wantLie && a.v < STILL) { a.v = a.w = 0; a.lying = true; }
    a.moving = a.v >= STILL;
    a.running = a.v > CFG.speed[a.kind] * 1.35;
  }

  stepWolf(a, dt) {
    const k = this.inputs[a.owner] || {};
    const vx = (k.r ? 1 : 0) - (k.l ? 1 : 0);
    const vy = (k.d ? 1 : 0) - (k.u ? 1 : 0);
    const stick = Number.isFinite(k.a), walking = stick || vx !== 0 || vy !== 0;
    // Eating: hold eat while standing next to a chicken.
    if (k.eat && this.canEat() && !walking && !a.moving && !a.lying && !a.wantLie) {
      const target = this.chickenInReach(a);
      if (target) {
        if (a.eatId !== target.id) { a.eatId = target.id; a.eatT = 0; }
        a.eatT += dt;
        target.struggle = true;
        this.steer(a, Math.atan2(target.y - a.y, target.x - a.x), 0, dt); // turn to face it
        if (a.eatT >= CFG.eatSec) {
          target.alive = false; target.eaten = true;
          this.eaten++;
          this.events.push({ t: 'eat', id: target.id, x: Math.round(target.x), y: Math.round(target.y) });
          a.eatT = 0; a.eatId = -1;
          if (this.eaten >= this.need && !this.practice) this.end('wolves', 'The wolves had a chicken feast.');
        }
        return;
      }
    }
    a.eatT = 0; a.eatId = -1;
    if (walking) this.steer(a, stick ? k.a : Math.atan2(vy, vx), CFG.speed.sheep * (k.run ? CFG.runMul : 1), dt);
    else this.steer(a, null, 0, dt);
  }

  stepBot(a, dt) {
    const walk = CFG.speed[a.kind], run = walk * CFG.runMul;
    if (a.struggle) return this.steer(a, null, 0, dt); // being eaten: frozen in fear

    // Each bot hears the bell a little late, and also stops a little late.
    if (this.bell && a.heard !== this.bell) {
      a.react -= dt;
      if (a.react <= 0) { a.heard = this.bell; this.startBell(a, this.bell.type); }
    }
    if (a.act && this.bell !== a.heard) {
      a.resume -= dt;
      if (a.resume <= 0) { a.act = null; a.wantLie = false; a.state = 'idle'; a.t = rand(0.3, 3); }
    }

    if (a.act === 'freeze' || a.act === 'lie') return this.steer(a, null, 0, dt);
    if (a.act === 'scatter') {
      // Bounce off the fence by choosing a new way to run, then turning into it.
      const near = EDGE + 35, hx = Math.cos(a.heading), hy = Math.sin(a.heading);
      if ((a.x < near && hx < 0) || (a.x > CFG.W - near && hx > 0)) a.heading = Math.PI - a.heading;
      if ((a.y < near && hy < 0) || (a.y > CFG.H - near && hy > 0)) a.heading = -a.heading;
      return this.steer(a, a.heading, run, dt);
    }
    if (a.act === 'trough') {
      // Gallop over, walk the last bit, then stay put.
      if (a.state === 'walk' && this.goTo(a, Math.hypot(a.tx - a.x, a.ty - a.y) > a.runTo ? run : walk, dt)) a.state = 'idle';
      if (a.state !== 'walk') this.steer(a, null, 0, dt);
      return;
    }

    // Normal life: graze for a while, then wander somewhere.
    if (a.state === 'idle') {
      this.steer(a, null, 0, dt);
      a.t -= dt;
      if (a.t <= 0) this.wander(a);
    } else if (this.goTo(a, walk, dt)) {
      // Sometimes carry straight on to another spot, which makes longer, bendy walks.
      if (Math.random() < 0.35) this.wander(a);
      else { a.state = 'idle'; a.t = this.pause(a.kind); }
    }
  }

  // Mostly ordinary pauses, with some very short stops and some long grazes.
  pause(kind) {
    if (kind === 'chicken') return Math.random() < 0.8 ? rand(0.2, 1.6) : rand(1.6, 4);
    const r = Math.random();
    return r < 0.3 ? rand(0.25, 1) : r < 0.8 ? rand(1, 4) : rand(4, 8);
  }

  // Pick the next place to walk to, usually roughly ahead.
  wander(a) {
    const hen = a.kind === 'chicken', c = CFG.chickenArea;
    const box = hen ? [c.x, c.y, c.x + c.w, c.y + c.h] : [EDGE + 12, CFG.trough.y + CFG.trough.h + 20, CFG.W - EDGE - 12, CFG.H - EDGE - 12];
    const r = hen ? 1 : Math.random();
    let spot = r < CFG.yardPull ? randomSpot('chicken') : r < CFG.yardPull + CFG.roam ? randomSpot(a.kind) : null;
    for (let i = 0; i < 8 && !spot; i++) {
      const ang = a.dir + (Math.random() < 0.75 ? rand(-1.6, 1.6) : rand(-Math.PI, Math.PI));
      const far = hen ? rand(20, 80) : rand(40, 200);
      const x = a.x + Math.cos(ang) * far, y = a.y + Math.sin(ang) * far;
      if (x > box[0] && x < box[2] && y > box[1] && y < box[3] && !inBuilding(x, y, 12)) spot = { x, y };
    }
    while (!spot || inBuilding(spot.x, spot.y, 12)) spot = randomSpot(a.kind);
    a.tx = spot.x; a.ty = spot.y; a.state = 'walk';
    a.giveUp = Math.hypot(a.tx - a.x, a.ty - a.y) / CFG.speed[a.kind] * 1.5 + 2;
  }

  // Walk towards tx,ty. Returns true on arrival, or when it gives up (blocked).
  goTo(a, speed, dt) {
    a.giveUp -= dt;
    this.steer(a, Math.atan2(a.ty - a.y, a.tx - a.x), speed, dt);
    return a.giveUp <= 0 || Math.hypot(a.tx - a.x, a.ty - a.y) < 14;
  }

  startBell(a, type) {
    if (type === 'trough' && a.kind === 'chicken') return; // chickens don't eat there
    a.act = type;
    if (type === 'lie') a.wantLie = true;
    if (type === 'scatter') a.heading = Math.atan2(a.y - CFG.H / 2, a.x - CFG.W / 2) + rand(-0.8, 0.8);
    if (type === 'trough') {
      const t = CFG.trough;
      a.tx = rand(t.x + 8, t.x + t.w - 8);
      a.ty = t.y + t.h + rand(14, 48);
      a.state = 'walk'; a.runTo = rand(40, 130); a.giveUp = 30;
    }
  }

  // Keep animals from overlapping each other, the fence and the buildings.
  separate() {
    const live = this.animals.filter(a => a.alive);
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const a = live[i], b = live[j];
        const min = (a.kind === 'chicken' || b.kind === 'chicken') ? 12 : 18;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01;
        if (d < min) {
          const push = (min - d) / 2 * 0.6;
          a.x -= dx / d * push; a.y -= dy / d * push;
          b.x += dx / d * push; b.y += dy / d * push;
        }
      }
    }
    const m = EDGE;
    for (const a of live) {
      for (const r of [CFG.trough, CFG.hen]) {
        const x0 = r.x - 8, x1 = r.x + r.w + 8, y0 = r.y - 8, y1 = r.y + r.h + 8;
        if (a.x > x0 && a.x < x1 && a.y > y0 && a.y < y1) {
          const opts = [[a.x - x0, x0, 'x'], [x1 - a.x, x1, 'x'], [a.y - y0, y0, 'y'], [y1 - a.y, y1, 'y']]
            .filter(o => o[2] === 'x' ? (o[1] > m && o[1] < CFG.W - m) : (o[1] > m && o[1] < CFG.H - m));
          opts.sort((p, q) => p[0] - q[0]);
          if (opts[0]) a[opts[0][2]] = opts[0][1];
        }
      }
      if (a.x < m || a.x > CFG.W - m) a.x = clamp(a.x, m, CFG.W - m);
      if (a.y < m || a.y > CFG.H - m) a.y = clamp(a.y, m, CFG.H - m);
    }
  }

  // --- what each player is allowed to see ---------------------------------
  // The farmer must never learn which sheep is a wolf, so their snapshot
  // contains no wolf info at all. Position, direction and flags come out of
  // steer() the same way for everyone; never add inputs, speeds or "wantLie".
  // Wolves see their pack; spectators see all.
  snapshot(pid) {
    const p = this.players.find(p => p.id === pid);
    const role = p ? p.role : 'spectator';
    const showAll = role === 'spectator' || !!this.over;
    const a = [];
    for (const x of this.animals) {
      if (x.eaten) continue;
      let f = 0;
      if (x.moving) f |= F.moving;
      if (x.lying) f |= F.lying;
      if (!x.alive) f |= F.dead;
      if (x.struggle) f |= F.struggle;
      if (x.running) f |= F.running;
      const isWolf = x.owner !== null || (!x.alive && this.players.some(pl => pl.animal === x.id));
      if (isWolf && (showAll || role === 'wolf' || !x.alive)) f |= F.wolf;
      a.push([x.id, KIND_CODE[x.kind], Math.round(x.x * 10) / 10, Math.round(x.y * 10) / 10, Math.round(x.dir * 100) / 100, f]);
    }
    const gun = role === 'farmer' && this.guns.get(pid); // farmers see their own shells, everyone else the total
    const snap = {
      t: 's', ready: Math.ceil(this.ready), left: Math.ceil(this.left), shells: gun ? gun.shells : this.shells, eaten: this.eaten, need: this.need, wolves: this.wolfTotal(),
      bell: this.bell ? { type: this.bell.type, label: BELLS[this.bell.type].label, left: Math.ceil(this.bell.left) } : null,
      warn: this.warn ? { type: this.warn.type, label: BELLS[this.warn.type].label, left: Math.ceil(this.warn.left) } : null,
      cur: [...this.guns].filter(([id, g]) => id !== pid && g.cur).map(([id, g]) => [id, Math.round(g.cur.x), Math.round(g.cur.y)]), // the other farmers' crosshairs
      a,
    };
    // Private hints for the wolf's own screen. Nobody else gets these.
    if (role === 'wolf') {
      const me = this.animals.find(x => x.owner === pid);
      if (me && me.alive) snap.me = {
        near: this.canEat() && !me.wantLie && !!this.chickenInReach(me),
        eat: Math.round(me.eatT / CFG.eatSec * 100) / 100,
      };
      if (this.practice) snap.step = this.practice.step;
    }
    return snap;
  }

  takeEvents() { const e = this.events; this.events = []; return e; }
}

module.exports = { Game, CFG, BELLS, F, HELP, SPLITS, splitsFor, pickFarmers };
