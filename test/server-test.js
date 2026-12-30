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
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT }, stdio: 'ignore' });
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
