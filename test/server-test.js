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
async function test(name, fn) {
  try { await fn(); console.log('ok -', name); }
  catch (e) { failed++; console.log('FAIL -', name, '\n    ', e.message); }
}

const get = p => new Promise((ok, no) => {
  const r = http.get({ host: '127.0.0.1', port: PORT, path: p, agent: false }, res => { res.resume(); res.on('end', () => ok(res.statusCode)); });
  r.on('error', no);
  r.setTimeout(3000, () => r.destroy(new Error('timeout')));
});

async function player() {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  const p = { ws, log: [], send: m => ws.send(JSON.stringify(m)) };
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
async function round(n, wolves) {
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
  host.send({ t: 'settings', wolves });
  host.send({ t: 'start' });
  for (const p of all) { p.role = (await p.wait('start')).role; await p.wait('s'); }
  return { code, all, farmer: all.find(p => p.role === 'farmer'), wolves: all.filter(p => p.role === 'wolf') };
}
const close = r => r.all.forEach(p => p.ws.close());
const wolfCount = p => p.last('s').a.filter(a => a[5] & F.wolf).length;

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, PING_MS: 600 }, stdio: 'ignore' });
  try {
    let up = false;
    for (let i = 0; i < 50 && !up; i++) { await sleep(100); up = await get('/').then(c => c === 200, () => false); }
    assert.ok(up, 'server did not start');

    await test('three wolves: pack sees each other, farmer sees none', async () => {
      const r = await round(5, 3);
      assert.strictEqual(r.wolves.length, 3);
      assert.strictEqual(new Set(r.wolves.map(w => w.last('start').you)).size, 3, 'each wolf needs its own sheep');
      for (const w of r.wolves) assert.strictEqual(wolfCount(w), 3);
      assert.strictEqual(wolfCount(r.farmer), 0);
      assert.ok(!('pack' in r.farmer.last('start')) || r.farmer.last('start').pack.length === 0);
      close(r);
    });

    await test('joining mid-round makes you a spectator who sees the wolf', async () => {
      const r = await round(2, 1);
      const late = await player();
      late.send({ t: 'join', name: 'Late', code: r.code });
      assert.strictEqual((await late.wait('start')).role, 'spectator');
      await late.wait('s');
      assert.strictEqual(wolfCount(late), 1);
      late.ws.close(); close(r);
    });

    await test('farmer quitting ends the round for everyone else', async () => {
      const r = await round(3, 2);
      r.farmer.ws.close();
      assert.strictEqual((await r.wolves[0].wait('over')).winner, 'wolves');
      close(r);
    });

    await test('practice works alone and in a lobby, and a real round takes over', async () => {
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
      solo.ws.close(); b.ws.close();
    });

    await test('strange messages cannot crash the server', async () => {
      const evil = '{"toString":1,"valueOf":1}'; // JavaScript throws when it turns this into text or a number
      const bad = ['null', '[]', '5', '"x"', '{', '{"t":1}', '{"t":"__proto__"}',
        `{"t":"create","name":${evil}}`, `{"t":"join","code":${evil},"name":${evil}}`, '{"t":"practiceQuit"}', '{"t":"start"}'];
      for (const b of bad) { const p = await player(); p.ws.send(b); await sleep(15); p.ws.close(); }
      const r = await round(2, 1);
      for (const p of r.all) for (const b of [`{"t":"settings","wolves":${evil}}`, `{"t":"cur","x":${evil},"y":${evil}}`, '{"t":"cur","x":1e999,"y":-1e999}',
        `{"t":"shoot","x":${evil},"y":2}`, '{"t":"shoot"}', '{"t":"shoot","x":1e999,"y":1}', `{"t":"in","a":${evil},"u":${evil}}`, '{"t":"in","a":1e999}', '{"t":"lie","x":[[]]}', '{"t":"start"}', '{"t":"practice"}']) p.ws.send(b);
      await sleep(300);
      assert.strictEqual(await get('/'), 200);
      const n = r.farmer.log.length; await sleep(200);
      assert.ok(r.farmer.log.length > n, 'the round should still be running');
      assert.ok(r.farmer.last('s').a.every(a => a.every(Number.isFinite)));
      close(r);
    });

    await test('a wolf quitting updates the goal, the last wolf quitting ends the round', async () => {
      const r = await round(4, 2);
      assert.strictEqual(r.farmer.last('s').wolves, 2);
      assert.strictEqual(r.farmer.last('s').need, 5);
      r.wolves[0].ws.close(); await sleep(200);
      assert.strictEqual(r.farmer.last('s').wolves, 1);
      assert.strictEqual(r.farmer.last('s').need, 3);
      assert.ok(!r.farmer.last('over'));
      r.wolves[1].ws.close();
      assert.strictEqual((await r.farmer.wait('over')).winner, 'farmer');
      close(r);
    });

    await test('people leaving in the lobby, mid-round and after it never break the room', async () => {
      const r = await round(5, 1);
      const spec = r.all.find(p => p.role === 'spectator');
      spec.ws.close(); await sleep(120);
      const left = r.all.filter(p => p !== spec);
      assert.strictEqual(left[0].last('lobby').players.length, 4);
      r.farmer.ws.close();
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
      rest.slice(1).forEach(p => p.ws.close());
      await rest[0].wait('over');
      rest[0].ws.close(); await sleep(100);
      const late = await player(); late.send({ t: 'join', code: r.code });
      assert.ok(/No room/.test((await late.wait('err')).msg), 'an empty room should be gone');
      late.ws.close();
    });

    await test('several rooms run at once without mixing', async () => {
      const rs = await Promise.all([round(2, 1), round(4, 3), round(3, 1), round(10, 2)]);
      assert.strictEqual(new Set(rs.map(r => r.code)).size, 4);
      rs[0].farmer.ws.close();
      await rs[0].wolves[0].wait('over');
      await sleep(150);
      for (const r of rs.slice(1)) { assert.ok(!r.farmer.last('over')); assert.strictEqual(wolfCount(r.farmer), 0); assert.strictEqual(r.farmer.last('lobby').players.length, r.all.length); }
      const full = await player(); full.send({ t: 'join', code: rs[3].code });
      assert.ok(/full/.test((await full.wait('err')).msg));
      full.ws.close(); rs.forEach(close);
    });

    await test('a flood of messages is cut down and nobody else notices', async () => {
      const r = await round(2, 1);
      const w = r.wolves[0];
      for (let i = 0; i < 5000; i++) w.ws.send('{"t":"lie"}');
      const n = r.farmer.log.filter(m => m.t === 's').length; await sleep(1000);
      const got = r.farmer.log.filter(m => m.t === 's').length - n;
      assert.ok(got >= 14, `only ${got} updates in a second`);
      close(r);
    });

    await test('a player who silently vanished is removed', async () => {
      const r = await round(3, 1);
      const gone = r.all.find(p => p.role === 'spectator');
      gone.ws._socket.pause(); // like a phone that lost its signal: no goodbye, no answers
      await sleep(1900);
      assert.strictEqual(r.farmer.last('lobby').players.length, 2);
      gone.ws.terminate(); close(r);
    });

    await test('the game runs at the right speed', async () => {
      const r = await round(2, 1);
      const count = () => r.farmer.log.filter(m => m.t === 's').length;
      const a = count(), t = Date.now(); await sleep(2000);
      const rate = (count() - a) / (Date.now() - t) * 1000;
      assert.ok(rate > 18.5 && rate < 21.5, `${rate.toFixed(1)} updates per second instead of 20`);
      close(r);
    });

    await test('files outside public/ are not served', async () => {
      assert.notStrictEqual(await get('/..%2fserver.js'), 200);
    });

    await test('a malformed web address does not crash the server', async () => {
      await get('/%').catch(() => {});
      await sleep(200);
      assert.strictEqual(await get('/'), 200);
    });

    await test('an oversized message does not crash the server', async () => {
      const p = await player();
      p.ws.send('x'.repeat(10000));
      await sleep(300);
      assert.strictEqual(await get('/'), 200);
    });
  } finally { srv.kill(); }
  console.log(failed ? `\n${failed} server tests failed` : '\nall server tests passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
