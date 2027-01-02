// End-to-end checks of the real server over HTTP and WebSockets.
// Starts its own copy on a spare port. Run: npm test
const assert = require('assert');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const WebSocket = require('ws');
const { F } = require('../game');

const PORT = 3987;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
// test(): these use rooms of their own, so they all run side by side.
// alone(): these stress or time the whole server, so they run one by one afterwards.
const together = [], oneByOne = [];
const test = (name, fn) => together.push([name, fn]), alone = (name, fn) => oneByOne.push([name, fn]);
async function run([name, fn]) {
  try { await fn(); console.log('ok -', name); }
  catch (e) { failed++; console.log('FAIL -', name, '\n    ', e.message); }
}

async function until(ok, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (ok()) return;
  throw new Error('waited too long for: ' + ok);
}

const get = p => new Promise((ok, no) => {
  const r = http.get({ host: '127.0.0.1', port: PORT, path: p, agent: false }, res => { res.resume(); res.on('end', () => ok(res.statusCode)); });
  r.on('error', no);
  r.setTimeout(3000, () => r.destroy(new Error('timeout')));
});

const page = async p => { const r = await fetch(`http://127.0.0.1:${PORT}${p}`); return { status: r.status, type: r.headers.get('content-type'), robots: r.headers.get('x-robots-tag'), body: await r.text() }; };

async function player() {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  const p = { ws, log: [], send: m => ws.send(JSON.stringify(m)) };
  p.quit = () => { if (ws.readyState === 1) p.send({ t: 'leave' }); ws.close(); }; // on purpose, unlike a lost connection
  ws.on('message', m => p.log.push(JSON.parse(m)));
  ws.on('error', () => {});
  p.last = t => p.log.filter(m => m.t === t).pop();
  p.wait = async t => {
    for (let i = 0; i < 100; i++) { if (p.last(t)) return p.last(t); await sleep(30); }
    throw new Error(`never received "${t}"`);
  };
  await new Promise((ok, no) => { ws.once('open', ok); ws.once('error', no); });
  return p;
}

// Opens a room with n players and starts a round.
async function round(n, farmers) {
  const host = await player();
  host.send({ t: 'create', name: 'P0' });
  const { code } = await host.wait('joined');
  const all = [host];
  for (let i = 1; i < n; i++) {
    const p = await player();
    p.send({ t: 'join', name: 'P' + i, code });
    await p.wait('joined');
    all.push(p);
  }
  host.send({ t: 'settings', farmers });
  host.send({ t: 'start' });
  for (const p of all) { p.role = (await p.wait('start')).role; await p.wait('s'); }
  return { code, all, farmer: all.find(p => p.role === 'farmer'), farmers: all.filter(p => p.role === 'farmer'), wolves: all.filter(p => p.role === 'wolf') };
}
const close = r => r.all.forEach(p => p.quit());
const wolfCount = p => p.last('s').a.filter(a => a[5] & F.wolf).length;

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, PING_MS: 600, AWAY_MS: 1200, HOLD_MS: 2400 }, stdio: 'ignore' });
  try {
    let up = false;
    for (let i = 0; i < 50 && !up; i++) { await sleep(100); up = await get('/').then(c => c === 200, () => false); }
    assert.ok(up, 'server did not start');

    test('search engines can list the start page, but not invite links', async () => {
      const home = await page('/'), invite = await page('/KWPT'), robots = await page('/robots.txt'), map = await page('/sitemap.xml');
      assert.strictEqual(home.robots, null);
      assert.ok(!/<meta[^>]+noindex/i.test(home.body));
      assert.strictEqual(invite.robots, 'noindex');
      assert.ok(robots.status === 200 && robots.type.startsWith('text/plain') && !/^Disallow: *\//m.test(robots.body));
      assert.ok(map.status === 200 && map.type.startsWith('application/xml') && map.body.includes('<loc>https://wolfinthebarn.onrender.com/</loc>'));
    });

    test('with SITE_URL set, the old address forwards players to the static site', async () => {
      const old = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: PORT + 1, SITE_URL: 'https://example.test' }, stdio: 'ignore' });
      try {
        const ask = p => fetch(`http://127.0.0.1:${PORT + 1}${p}`, { redirect: 'manual' });
        let r; for (let i = 0; i < 50 && !r; i++) { await sleep(100); r = await ask('/').catch(() => null); }
        assert.deepStrictEqual([r.status, r.headers.get('location')], [301, 'https://example.test/']);
        r = await ask('/KWPT');
        assert.deepStrictEqual([r.status, r.headers.get('location')], [301, 'https://example.test/KWPT']);
        assert.strictEqual((await ask('/robots.txt')).status, 200); // Render's health check
      } finally { old.kill(); }
    });

    test('two farmers, three wolves: the pack sees each other, no farmer sees a wolf', async () => {
      const r = await round(5, 2);
      assert.strictEqual(r.wolves.length, 3);
      assert.strictEqual(new Set(r.wolves.map(w => w.last('start').you)).size, 3, 'each wolf needs its own sheep');
      for (const w of r.wolves) assert.strictEqual(wolfCount(w), 3);
      assert.strictEqual(r.farmers.length, 2);
      for (const f of r.farmers) {
        assert.strictEqual(wolfCount(f), 0);
        assert.strictEqual(f.last('start').pack.length, 0);
        assert.strictEqual(f.last('start').farmers.length, 2);
      }
      close(r);
    });

    test('joining mid-round makes you a spectator who sees the wolf', async () => {
      const r = await round(2, 1);
      const late = await player();
      late.send({ t: 'join', name: 'Late', code: r.code });
      assert.strictEqual((await late.wait('start')).role, 'spectator');
      await late.wait('s');
      assert.strictEqual(wolfCount(late), 1);
      late.quit(); close(r);
    });

    test('farmer quitting ends the round for everyone else', async () => {
      const r = await round(3, 1);
      r.farmer.quit();
      assert.strictEqual((await r.wolves[0].wait('over')).winner, 'wolves');
      close(r);
    });

    test('practice works alone and in a lobby, and a real round takes over', async () => {
      const solo = await player();
      solo.send({ t: 'practice' });
      const st = await solo.wait('start');
      assert.ok(st.practice && st.role === 'wolf');
      assert.strictEqual((await solo.wait('s')).step, 'walk');
      solo.send({ t: 'practiceQuit' });
      assert.strictEqual((await solo.wait('practiceEnd')).done, false);
      solo.send({ t: 'create', name: 'A' });
      const { code } = await solo.wait('joined');
      const b = await player(); b.send({ t: 'join', name: 'B', code }); await b.wait('joined');
      b.log.length = 0; b.send({ t: 'practice' }); await b.wait('s');
      solo.send({ t: 'start' });
      await b.wait('practiceEnd');
      await sleep(200);
      assert.ok(!b.last('start').practice, 'the real round should replace the practice');
      assert.ok(!('step' in b.last('s')));
      solo.quit(); b.quit();
    });

    alone('strange messages cannot crash the server', async () => {
      const evil = '{"toString":1,"valueOf":1}'; // JavaScript throws when it turns this into text or a number
      const bad = ['null', '[]', '5', '"x"', '{', '{"t":1}', '{"t":"__proto__"}',
        `{"t":"create","name":${evil}}`, `{"t":"join","code":${evil},"name":${evil}}`, `{"t":"resume","code":${evil},"key":${evil}}`, '{"t":"resume"}', `{"t":"peek","code":${evil}}`, '{"t":"leave"}', '{"t":"practiceQuit"}', '{"t":"start"}'];
      for (const b of bad) { const p = await player(); p.ws.send(b); await sleep(15); p.ws.close(); }
      const r = await round(2, 1);
      for (const p of r.all) for (const b of [`{"t":"settings","farmers":${evil},"help":${evil}}`, '{"t":"settings","farmers":99,"help":"__proto__"}', `{"t":"resume","code":${evil},"key":${evil}}`, `{"t":"peek","code":${evil}}`, `{"t":"cur","x":${evil},"y":${evil}}`, '{"t":"cur","x":1e999,"y":-1e999}',
        `{"t":"shoot","x":${evil},"y":2}`, '{"t":"shoot"}', '{"t":"shoot","x":1e999,"y":1}', `{"t":"in","a":${evil},"u":${evil}}`, '{"t":"in","a":1e999}', '{"t":"lie","x":[[]]}', '{"t":"start"}', '{"t":"practice"}']) p.ws.send(b);
      await sleep(300);
      assert.strictEqual(await get('/'), 200);
      const n = r.farmer.log.length; await sleep(200);
      assert.ok(r.farmer.log.length > n, 'the round should still be running');
      assert.ok(r.farmer.last('s').a.every(a => a.every(Number.isFinite)));
      close(r);
    });

    test('a wolf quitting updates the goal, the last wolf quitting ends the round', async () => {
      const r = await round(3, 1);
      assert.strictEqual(r.farmer.last('s').wolves, 2);
      assert.strictEqual(r.farmer.last('s').need, 5);
      r.wolves[0].quit(); await sleep(200);
      assert.strictEqual(r.farmer.last('s').wolves, 1);
      assert.strictEqual(r.farmer.last('s').need, 3);
      assert.ok(!r.farmer.last('over'));
      r.wolves[1].quit();
      assert.strictEqual((await r.farmer.wait('over')).winner, 'farmer');
      close(r);
    });

    test('people leaving in the lobby, mid-round and after it never break the room', async () => {
      const r = await round(4, 1);
      const spec = await player(); spec.send({ t: 'join', name: 'Late', code: r.code }); await spec.wait('start');
      spec.quit(); await sleep(120);
      const left = r.all;
      assert.strictEqual(left[0].last('lobby').players.length, 4);
      r.farmer.quit();
      const rest = left.filter(p => p !== r.farmer);
      await rest[0].wait('over'); await sleep(100);
      // the host was the farmer, so somebody else must be able to start the next round
      const lob = rest[0].last('lobby');
      assert.strictEqual(lob.playing, false);
      const hostId = lob.players.find(p => p.host).id;
      const host = rest.find(p => p.last('joined').you === hostId);
      assert.ok(host, 'a new host is chosen');
      for (const p of rest) p.log.length = 0;
      host.send({ t: 'start' });
      for (const p of rest) await p.wait('start');
      rest.slice(1).forEach(p => p.quit());
      await rest[0].wait('over');
      rest[0].quit(); await sleep(100);
      const late = await player(); late.send({ t: 'join', code: r.code });
      assert.ok(/No room/.test((await late.wait('err')).msg), 'an empty room should be gone');
      late.ws.close();
    });

    test('several rooms run at once without mixing', async () => {
      const rs = await Promise.all([round(2, 1), round(4, 1), round(3, 2), round(10, 4)]);
      assert.strictEqual(new Set(rs.map(r => r.code)).size, 4);
      rs[0].farmer.quit();
      await rs[0].wolves[0].wait('over');
      await sleep(150);
      for (const r of rs.slice(1)) { assert.ok(!r.farmer.last('over')); assert.strictEqual(wolfCount(r.farmer), 0); assert.strictEqual(r.farmer.last('lobby').players.length, r.all.length); }
      const full = await player(); full.send({ t: 'join', code: rs[3].code });
      assert.ok(/full/.test((await full.wait('err')).msg));
      full.ws.close(); rs.forEach(close);
    });

    alone('a flood of messages is cut down and nobody else notices', async () => {
      const r = await round(2, 1);
      const w = r.wolves[0];
      for (let i = 0; i < 5000; i++) w.ws.send('{"t":"lie"}');
      const n = r.farmer.log.filter(m => m.t === 's').length; await sleep(1000);
      const got = r.farmer.log.filter(m => m.t === 's').length - n;
      assert.ok(got >= 14, `only ${got} updates in a second`);
      close(r);
    });

    test('a player who silently vanished is shown as away, then leaves the round, then the room', async () => {
      const r = await round(3, 1), gone = r.wolves[0], seen = () => r.farmer.last('lobby').players.find(p => p.id === gone.last('joined').you);
      gone.ws._socket.pause(); // like a phone that lost its signal: no goodbye, no answers
      await until(() => seen()?.away);
      assert.strictEqual(r.farmer.last('s').wolves, 2, 'still in the round for now');
      await until(() => r.farmer.last('s').wolves === 1);
      await until(() => !seen());
      assert.ok(!r.farmer.last('over'));
      gone.ws.terminate(); close(r);
    });

    test('invite links open the game and say whose room it is', async () => {
      const host = await player(); host.send({ t: 'create', name: 'Sam' });
      const { code } = await host.wait('joined');
      assert.strictEqual(await get('/' + code), 200);
      assert.strictEqual(await get('/' + code.toLowerCase()), 200);
      assert.strictEqual(await get('/toolong'), 404);
      const p = await player(); p.send({ t: 'peek', code: code.toLowerCase() });
      const room = await p.wait('room');
      assert.deepStrictEqual([room.host, room.count, room.full, room.playing], ['Sam', 1, false, false]);
      assert.ok(!JSON.stringify(room).includes(host.last('joined').key));
      p.log.length = 0; p.send({ t: 'peek', code: 'ZZZZZ' });
      assert.strictEqual((await p.wait('room')).code, null);
      p.ws.close(); host.quit();
    });

    test('a host who leaves to share the link gets the room back', async () => {
      const host = await player(); host.send({ t: 'create', name: 'Sam' });
      const seat = await host.wait('joined');
      host.ws.terminate(); await sleep(300); // alone in the room, connection gone
      const friend = await player(); friend.send({ t: 'join', name: 'Ana', code: seat.code }); await friend.wait('joined');
      assert.ok(friend.last('lobby').players[0].away);
      assert.strictEqual(friend.last('lobby').split, null, 'nobody can start without the second player');
      const thief = await player(); thief.send({ t: 'resume', code: seat.code, key: 'guess' });
      assert.ok((await thief.wait('err')).gone);
      const back = await player(); back.send({ t: 'resume', code: seat.code, key: seat.key });
      assert.strictEqual((await back.wait('joined')).you, seat.you);
      await sleep(100);
      const L = friend.last('lobby');
      assert.ok(L.players[0].host && !L.players[0].away && L.split);
      assert.ok(!JSON.stringify(friend.log).includes(seat.key), 'nobody else is told the key');
      await sleep(2600); // the old timers must not throw the player out later
      assert.strictEqual(friend.last('lobby').players.length, 2);
      thief.ws.close(); back.quit(); friend.quit();
    });

    test('coming back in the middle of a round keeps your sheep and your role', async () => {
      const r = await round(3, 1), w = r.wolves[0], seat = w.last('joined'), sheep = w.last('start').you;
      w.ws.terminate(); await sleep(200);
      const back = await player(); back.send({ t: 'resume', code: seat.code, key: seat.key });
      const st = await back.wait('start');
      assert.deepStrictEqual([st.role, st.you, st.resumed], ['wolf', sheep, true]);
      await back.wait('s');
      const f = r.farmer, seatF = f.last('joined'); // a second tab with the same key takes over
      const f2 = await player(); f2.send({ t: 'resume', code: seatF.code, key: seatF.key });
      assert.strictEqual((await f2.wait('start')).role, 'farmer');
      await f2.wait('s'); assert.strictEqual(wolfCount(f2), 0);
      await sleep(200); assert.ok(f.ws.readyState > 1, 'the old tab is closed');
      assert.ok(!back.last('over'));
      back.quit(); f2.quit(); close(r);
    });

    test('an absent host hands over, and the teams follow the people who are there', async () => {
      const ps = [await player()]; ps[0].send({ t: 'create', name: 'A' });
      const { code } = await ps[0].wait('joined');
      for (const name of ['B', 'C', 'D']) { const p = await player(); p.send({ t: 'join', name, code }); await p.wait('joined'); ps.push(p); }
      const L = () => ps[1].last('lobby');
      ps[0].send({ t: 'settings', farmers: 3, help: 'wolves' }); await sleep(100);
      assert.deepStrictEqual([L().split.f, L().split.shells, L().help], [3, 1, 'wolves']);
      ps[1].send({ t: 'settings', farmers: 1 }); await sleep(100);
      assert.strictEqual(L().split.f, 3, 'only the host may choose');
      ps[0].ws.terminate(); await sleep(150);
      assert.deepStrictEqual([L().split.f, L().split.w], [1, 2], 'three people left: back to the suggested teams');
      assert.ok(L().players[0].host);
      await until(() => L().players[1].host);
      ps.slice(1).forEach(p => p.quit());
    });

    alone('the game runs at the right speed', async () => {
      const r = await round(2, 1);
      const count = () => r.farmer.log.filter(m => m.t === 's').length;
      const a = count(), t = Date.now(); await sleep(2000);
      const rate = (count() - a) / (Date.now() - t) * 1000;
      assert.ok(rate > 18.5 && rate < 21.5, `${rate.toFixed(1)} updates per second instead of 20`);
      close(r);
    });

    test('files outside public/ are not served', async () => {
      assert.notStrictEqual(await get('/..%2fserver.js'), 200);
    });

    alone('a malformed web address does not crash the server', async () => {
      await get('/%').catch(() => {});
      await sleep(200);
      assert.strictEqual(await get('/'), 200);
    });

    alone('an oversized message does not crash the server', async () => {
      const p = await player();
      p.ws.send('x'.repeat(10000));
      await sleep(300);
      assert.strictEqual(await get('/'), 200);
    });

    await Promise.all(together.map(run));
    for (const t of oneByOne) await run(t);
  } finally { srv.kill(); }
  console.log(failed ? `\n${failed} server tests failed` : '\nall server tests passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
