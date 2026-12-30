// Wolf in the Barn - authoritative game simulation (runs on the server only).
// The server decides everything: where animals are, who got shot, who won.
// Clients only send inputs and draw what the server tells them.

const CFG = {
  W: 960, H: 600, fence: 30,
  tickRate: 20,                 // simulation steps per second
  roundSec: 180,
  bellEvery: [16, 28],          // seconds between bells (random in range)
  react: [0.15, 0.9],           // how late bots react to the bell (seconds)
  eatSec: 1.6, eatRange: 28,
  shotCooldown: 0.9,
  extraShells: 2,               // shells = wolves + extraShells
  counts: { sheep: 12, pig: 5, chicken: 7 },
  speed: { sheep: 36, pig: 28, chicken: 50 },
  runMul: 2.3,
  hitRadius: { sheep: 15, pig: 15, chicken: 10 },
  trough: { x: 110, y: 30, w: 180, h: 30 },
  hen: { x: 820, y: 470, w: 110, h: 100 },
  chickenArea: { x: 620, y: 330, w: 310, h: 130 },
};

const BELLS = {
  freeze:  { dur: 4,   label: 'Freeze!' },
  lie:     { dur: 5,   label: 'Lie down!' },
  trough:  { dur: 9,   label: 'Dinner at the trough!' },
  scatter: { dur: 2.5, label: 'Scatter!' },
};
const BELL_TYPES = Object.keys(BELLS);
const KIND_CODE = { sheep: 0, pig: 1, chicken: 2 };

// Flags packed into one number per animal in each snapshot (saves bandwidth).
const F = { moving: 1, lying: 2, dead: 4, wolf: 8, struggle: 16, running: 32 };

const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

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
  constructor(players) {
    this.players = players;
    this.left = CFG.roundSec;
    this.animals = [];
    this.events = [];
    this.inputs = {};
    this.over = null;
    this.cool = 0;
    this.eaten = 0;
    this.bell = null;
    this.nextBell = rand(...CFG.bellEvery);
    this.farmerCursor = null;

    let id = 0;
    for (const kind of ['sheep', 'pig', 'chicken']) {
      for (let i = 0; i < CFG.counts[kind]; i++) {
        const p = randomSpot(kind);
        this.animals.push({
          id: id++, kind, x: p.x, y: p.y, dir: rand(0, Math.PI * 2),
          state: 'idle', t: rand(0, 3), tx: p.x, ty: p.y,
          alive: true, eaten: false, lying: false, moving: false, running: false,
          owner: null, inBell: false, react: 0, struggle: false, eatT: 0, eatId: -1,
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
    const wolves = this.wolfAnimals().length;
    this.shells = wolves + CFG.extraShells;
    this.need = 1 + wolves * 2; // chickens the wolves must eat to win
  }

  wolfAnimals() { return this.animals.filter(a => a.owner !== null); }

  // --- inputs from players -------------------------------------------------
  input(pid, msg) {
    if (this.over) return;
    const p = this.players.find(p => p.id === pid);
    if (!p) return;
    if (p.role === 'wolf') {
      const a = this.animals.find(a => a.owner === pid);
      if (!a || !a.alive) return;
      if (msg.t === 'in') {
        this.inputs[pid] = { u: !!msg.u, d: !!msg.d, l: !!msg.l, r: !!msg.r, run: !!msg.run, eat: !!msg.eat };
      } else if (msg.t === 'lie') {
        a.lying = !a.lying;
      }
    } else if (p.role === 'farmer') {
      if (msg.t === 'cur') this.farmerCursor = { x: +msg.x || 0, y: +msg.y || 0 };
      else if (msg.t === 'shoot') this.shoot(p, +msg.x, +msg.y);
    }
  }

  shoot(p, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (this.cool > 0 || this.shells <= 0) return;
    this.shells--;
    this.cool = CFG.shotCooldown;
    let hit = null, best = Infinity;
    for (const a of this.animals) {
      if (!a.alive) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < CFG.hitRadius[a.kind] && d < best) { best = d; hit = a; }
    }
    const ev = { t: 'shot', x: Math.round(x), y: Math.round(y), id: hit ? hit.id : null, wolf: false, name: null };
    if (hit) {
      hit.alive = false;
      hit.moving = hit.running = hit.lying = false;
      if (hit.owner !== null) {
        ev.wolf = true;
        const owner = this.players.find(pl => pl.id === hit.owner);
        ev.name = owner ? owner.name : 'a wolf';
      }
    }
    this.events.push(ev);
    const wolvesLeft = this.wolfAnimals().filter(a => a.alive).length;
    if (wolvesLeft === 0) this.end('farmer', 'Every wolf was caught.');
    else if (this.shells === 0) this.end('wolves', 'The farmer ran out of shells.');
  }

  // A wolf player left mid-round: their sheep goes back to being a normal bot.
  dropPlayer(pid) {
    const p = this.players.find(p => p.id === pid);
    if (!p) return;
    if (p.role === 'farmer') return this.end('wolves', 'The farmer left the game.');
    const a = this.animals.find(a => a.owner === pid);
    if (a) { a.owner = null; a.state = 'idle'; a.t = 1; }
    p.role = 'spectator';
    if (p.role !== 'farmer' && this.wolfAnimals().filter(a => a.alive).length === 0 && !this.over)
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
    this.left -= dt;
    this.cool = Math.max(0, this.cool - dt);
    if (this.left <= 0) { this.left = 0; return this.end('wolves', 'The wolves survived until morning.'); }

    // Bell timer
    if (this.bell) {
      this.bell.left -= dt;
      if (this.bell.left <= 0) {
        this.bell = null;
        this.nextBell = rand(...CFG.bellEvery);
        for (const a of this.animals) {
          if (a.owner !== null) continue;
          if (a.inBell) { a.inBell = false; a.lying = false; a.state = 'idle'; a.t = rand(0.5, 2); }
        }
      }
    } else {
      this.nextBell -= dt;
      if (this.nextBell <= 0) {
        const type = pick(BELL_TYPES);
        this.bell = { type, left: BELLS[type].dur };
        this.events.push({ t: 'bell', type, label: BELLS[type].label });
        for (const a of this.animals) { a.inBell = false; a.react = rand(...CFG.react); }
      }
    }

    for (const a of this.animals) a.struggle = false;
    for (const a of this.animals) {
      if (!a.alive) continue;
      if (a.owner !== null) this.stepWolf(a, dt);
      else this.stepBot(a, dt);
    }
    this.separate();
  }

  stepWolf(a, dt) {
    const k = this.inputs[a.owner] || {};
    let vx = (k.r ? 1 : 0) - (k.l ? 1 : 0);
    let vy = (k.d ? 1 : 0) - (k.u ? 1 : 0);
    a.moving = false; a.running = false;
    if (!a.lying && (vx || vy)) {
      const len = Math.hypot(vx, vy);
      const sp = CFG.speed.sheep * (k.run ? CFG.runMul : 1);
      a.x += vx / len * sp * dt;
      a.y += vy / len * sp * dt;
      a.dir = Math.atan2(vy, vx);
      a.moving = true; a.running = !!k.run;
    }
    // Eating: hold eat while standing next to a chicken.
    if (k.eat && !a.moving && !a.lying) {
      // Stick with the chicken we already started eating, so two chickens
      // standing close together can't keep resetting the progress.
      let target = this.animals.find(c => c.id === a.eatId && c.alive && Math.hypot(c.x - a.x, c.y - a.y) < CFG.eatRange) || null;
      let best = CFG.eatRange;
      if (!target) for (const c of this.animals) {
        if (c.kind !== 'chicken' || !c.alive) continue;
        const d = Math.hypot(c.x - a.x, c.y - a.y);
        if (d < best) { best = d; target = c; }
      }
      if (target) {
        if (a.eatId !== target.id) { a.eatId = target.id; a.eatT = 0; }
        a.eatT += dt;
        target.struggle = true;
        a.dir = Math.atan2(target.y - a.y, target.x - a.x);
        if (a.eatT >= CFG.eatSec) {
          target.alive = false; target.eaten = true;
          this.eaten++;
          this.events.push({ t: 'eat', id: target.id, x: Math.round(target.x), y: Math.round(target.y) });
          a.eatT = 0; a.eatId = -1;
          if (this.eaten >= this.need) this.end('wolves', 'The wolves had a chicken feast.');
        }
        return;
      }
    }
    a.eatT = 0; a.eatId = -1;
  }

  stepBot(a, dt) {
    const sp = CFG.speed[a.kind];
    a.running = false;
    if (a.struggle) { a.moving = false; return; } // being eaten: frozen in fear

    if (this.bell && !a.inBell) {
      a.react -= dt;
      if (a.react <= 0) this.startBell(a, this.bell.type);
    }
    if (this.bell && a.inBell) {
      const type = this.bell.type;
      if (type === 'freeze' || type === 'lie') { a.moving = false; return; }
      if (type === 'scatter') {
        a.x += Math.cos(a.dir) * sp * CFG.runMul * dt;
        a.y += Math.sin(a.dir) * sp * CFG.runMul * dt;
        a.moving = true; a.running = true;
        return;
      }
      if (type === 'trough' && a.kind !== 'chicken') { this.walkTo(a, sp * 1.4, dt, true); return; }
    }

    // Normal life: graze for a while, then wander to a new spot.
    if (a.state === 'idle') {
      a.moving = false;
      a.t -= dt;
      if (a.t <= 0) {
        const p = randomSpot(a.kind);
        const reach = a.kind === 'chicken' ? 70 : 160;
        a.tx = clamp(p.x, a.x - reach, a.x + reach);
        a.ty = clamp(p.y, a.y - reach, a.y + reach);
        a.state = 'walk';
      }
    } else {
      this.walkTo(a, sp, dt, false);
    }
  }

  startBell(a, type) {
    a.inBell = true;
    if (type === 'lie') a.lying = true;
    if (type === 'scatter') {
      const away = Math.atan2(a.y - CFG.H / 2, a.x - CFG.W / 2);
      a.dir = away + rand(-0.8, 0.8);
    }
    if (type === 'trough') {
      const t = CFG.trough;
      a.tx = rand(t.x + 8, t.x + t.w - 8);
      a.ty = t.y + t.h + rand(10, 45);
      a.state = 'walk';
    }
  }

  walkTo(a, sp, dt, stayWhenArrived) {
    const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy);
    if (d < 4) {
      a.moving = false;
      if (!stayWhenArrived && a.state === 'walk') {
        a.state = 'idle';
        a.t = a.kind === 'chicken' ? rand(0.3, 1.6) : rand(1, 4.5);
      }
      return;
    }
    const step = Math.min(d, sp * dt);
    a.x += dx / d * step; a.y += dy / d * step;
    a.dir = Math.atan2(dy, dx);
    a.moving = true;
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
    const m = CFG.fence + 8;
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
      if (a.x < m || a.x > CFG.W - m) { a.x = clamp(a.x, m, CFG.W - m); if (a.running) a.dir = Math.PI - a.dir; }
      if (a.y < m || a.y > CFG.H - m) { a.y = clamp(a.y, m, CFG.H - m); if (a.running) a.dir = -a.dir; }
    }
  }

  // --- what each player is allowed to see ---------------------------------
  // The farmer must never learn which sheep is a wolf, so their snapshot
  // contains no wolf info at all. Wolves see their pack; spectators see all.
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
    return {
      t: 's', left: Math.ceil(this.left), shells: this.shells, eaten: this.eaten, need: this.need,
      bell: this.bell ? { type: this.bell.type, label: BELLS[this.bell.type].label, left: Math.ceil(this.bell.left) } : null,
      cur: role === 'farmer' ? null : this.farmerCursor,
      a,
    };
  }

  takeEvents() { const e = this.events; this.events = []; return e; }
}

module.exports = { Game, CFG, BELLS, F };
