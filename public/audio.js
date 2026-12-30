// Wolf in the Barn - all sound. Everything is generated here with Web Audio:
// there are no sound files to download, and nothing to license.
//
//   music ----> duck --\
//   ambience -----------+--> master (volume) --> limiter --> speakers
//   effects -----------/
//
// Fairness: animal noises are picked at random by each player's own browser
// from the animals it can see. They are decoration and never a clue. The only
// real clue is the squawk when a chicken is eaten, which everyone hears.
window.Sound = (() => {
  let ac = null, master, duckGain, music, ambience, effects, meter;
  let volume = 0.7, muted = false;
  let scene = { playing: false, left: 999, animals: [] };
  try {
    const v = parseFloat(localStorage.getItem('witb-volume'));
    if (v >= 0 && v <= 1) volume = v;
    muted = localStorage.getItem('witb-muted') === '1';
  } catch {}

  const rand = (a, b) => a + Math.random() * (b - a);
  const gain = (value, to) => { const g = ac.createGain(); g.gain.value = value; if (to) g.connect(to); return g; };

  // Browsers only allow sound after a click or key press, so this runs on the first one.
  function unlock() {
    if (ac) { if (ac.state !== 'running' && !document.hidden) ac.resume().catch(() => {}); return; }
    try { ac = new AudioContext(); } catch { return; }
    const limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -8; limiter.ratio.value = 12; limiter.connect(ac.destination);
    master = gain(0, limiter);
    meter = ac.createAnalyser(); master.connect(meter);
    duckGain = gain(1, master);
    music = gain(0.5, duckGain); ambience = gain(0.6, master); effects = gain(1, master);
    applyVolume();
    startWind();
    nextNote = ac.currentTime + 0.3;
    nextBird = nextBird || ac.currentTime + 1; nextAnimal = ac.currentTime + 3;
    setInterval(tick, 100);
  }
  // Ears hear loudness on a curve, so the slider is squared to feel even.
  function applyVolume() { if (ac) master.gain.setTargetAtTime(muted ? 0 : volume * volume, ac.currentTime, 0.03); }
  function save() { try { localStorage.setItem('witb-volume', volume); localStorage.setItem('witb-muted', muted ? '1' : '0'); } catch {} }
  function setVolume(v) { volume = Math.max(0, Math.min(1, v)); muted = false; applyVolume(); save(); }
  function setMuted(m) { muted = m; applyVolume(); save(); }
  // Dip the music for a moment so the bell warning is easy to hear.
  function duck(sec) {
    if (!ac) return;
    const g = duckGain.gain, t = ac.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(0.25, t, 0.08); g.setTargetAtTime(1, t + sec, 0.2);
  }

  // ---------- building blocks ----------
  function tone(freq, dur, { type = 'sine', vol = 0.2, slide = 0, at = 0, attack = 0.005, to = effects, pan = 0 } = {}) {
    const t = Math.max(ac.currentTime, at || ac.currentTime), o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.01));
    o.connect(g).connect(panned(pan, to)); o.start(t); o.stop(t + dur + 0.05);
    return { o, g, t };
  }
  function panned(pan, to) {
    if (!pan) return to;
    const p = ac.createStereoPanner(); p.pan.value = Math.max(-0.7, Math.min(0.7, pan)); p.connect(to); return p;
  }
  let noiseBuf = null;
  function noise() {
    if (!noiseBuf) {
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true; return s;
  }
  function burst(dur, vol, freq, { q = 0.7, type = 'lowpass', at = 0, to = effects, pan = 0 } = {}) {
    const t = Math.max(ac.currentTime, at || ac.currentTime), s = noise(), f = ac.createBiquadFilter(), g = ac.createGain();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(panned(pan, to)); s.start(t, rand(0, 2)); s.stop(t + dur + 0.05);
  }

  // ---------- farm ambience ----------
  function startWind() {
    const s = noise(), f = ac.createBiquadFilter(), g = gain(0.05, ambience), lfo = ac.createOscillator(), depth = gain(0.03, g.gain);
    f.type = 'lowpass'; f.frequency.value = 420;
    lfo.frequency.value = 0.09; lfo.connect(depth); lfo.start(); // slow gusts
    s.connect(f).connect(g); s.start();
  }
  function bird() {
    const base = rand(2300, 3900), pan = rand(-0.7, 0.7), n = Math.floor(rand(2, 6)), vol = rand(0.012, 0.035);
    let t = ac.currentTime + 0.05;
    for (let i = 0; i < n; i++) { const f = base * rand(0.9, 1.12); tone(f, rand(0.05, 0.12), { vol, slide: f * rand(0.75, 1.3), at: t, attack: 0.01, to: ambience, pan }); t += rand(0.08, 0.17); }
  }
  // Voices: a buzzy tone with a wobble, squeezed through a "mouth" filter.
  function voice(freq, dur, { wobble, depth, mouth, vol, slide, pan, type = 'sawtooth' }) {
    const t = ac.currentTime, o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(), l = ac.createOscillator(), d = gain(freq * depth, o.frequency);
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.linearRampToValueAtTime(freq * slide, t + dur);
    l.frequency.value = wobble; l.connect(d);
    f.type = 'bandpass'; f.frequency.value = mouth; f.Q.value = 1.4;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.05); g.gain.setValueAtTime(vol, t + dur * 0.6); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(panned(pan, ambience)); o.start(t); l.start(t); o.stop(t + dur + 0.05); l.stop(t + dur + 0.05);
  }
  const animalSounds = {
    sheep(pan) { voice(rand(290, 400), rand(0.5, 0.9), { wobble: rand(7, 9), depth: 0.06, mouth: rand(900, 1200), vol: 0.09, slide: 0.88, pan }); },
    pig(pan) { for (let i = 0, n = Math.floor(rand(1, 4)); i < n; i++) setTimeout(() => { voice(rand(95, 130), 0.16, { wobble: 34, depth: 0.25, mouth: 520, vol: 0.16, slide: 0.7, pan }); burst(0.12, 0.05, 700, { type: 'bandpass', to: ambience, pan }); }, i * 210); },
    chicken(pan) { for (let i = 0, n = Math.floor(rand(2, 5)); i < n; i++) setTimeout(() => { const f = rand(560, 720); tone(f, 0.07, { type: 'triangle', vol: 0.05, slide: f * (i === n - 1 ? 1.5 : 0.7), to: ambience, pan }); }, i * rand(130, 190)); },
  };

  // ---------- music ----------
  // Calm: a slow happy pluck. Last 30 seconds: faster, minor key, with a heartbeat.
  const hz = n => 440 * Math.pow(2, (n - 69) / 12);
  const CALM = { beat: 60 / 92 / 2, bass: [48, 0, 0, 0, 53, 0, 0, 0, 45, 0, 0, 0, 43, 0, 0, 0], tune: [64, 0, 67, 0, 69, 67, 0, 0, 72, 0, 69, 0, 67, 0, 62, 0, 64, 0, 0, 67, 69, 0, 72, 0, 74, 72, 0, 69, 67, 0, 0, 0] };
  const TENSE = { beat: 60 / 138 / 2, bass: [45, 0, 45, 0, 45, 0, 44, 0, 41, 0, 41, 0, 40, 0, 40, 0], tune: [69, 0, 72, 71, 69, 0, 68, 0, 65, 0, 69, 68, 64, 0, 68, 0] };
  let nextNote = 0, step = 0, mode = 'calm';
  function playStep(t) {
    const want = scene.playing && scene.left <= 30 ? 'tense' : 'calm';
    if (want !== mode) { mode = want; step = 0; }
    const s = mode === 'tense' ? TENSE : CALM, bass = s.bass[step % s.bass.length], note = s.tune[step % s.tune.length];
    if (bass) tone(hz(bass), s.beat * 3, { type: 'triangle', vol: 0.16, at: t, attack: 0.01, to: music });
    // now and then a note is left out, so the loop does not get boring
    if (note && (mode === 'tense' || Math.random() < 0.85)) tone(hz(note), s.beat * 2.2, { type: 'triangle', vol: mode === 'tense' ? 0.09 : 0.075, at: t, to: music });
    if (mode === 'tense' && step % 4 < 2) tone(95, 0.13, { vol: step % 4 ? 0.2 : 0.3, slide: 45, at: t, to: music });
    step++;
    return s.beat;
  }

  let nextBird = 0, nextAnimal = 0;
  function tick() {
    if (ac.state !== 'running') return;
    const now = ac.currentTime;
    if (nextNote < now - 0.5) nextNote = now + 0.05; // the tab was asleep: carry on, don't catch up
    while (nextNote < now + 0.35) nextNote += playStep(nextNote);
    if (now > nextBird) { bird(); nextBird = now + rand(2.5, 9); }
    if (now > nextAnimal) {
      const a = scene.animals.length ? scene.animals[Math.floor(Math.random() * scene.animals.length)] : null;
      if (a) animalSounds[a.kind](a.x / 960 * 1.4 - 0.7);
      nextAnimal = now + rand(3, 8);
    }
  }

  // ---------- effects ----------
  const later = (fn, ms) => setTimeout(() => { if (ac) fn(); }, ms);
  const list = {
    bell() { tone(880, 1.2, { vol: 0.25 }); later(() => tone(1320, 0.9, { vol: 0.12 }), 60); },
    // two wooden knocks, higher on the last second before the bell
    warn(left) { duck(1.1); const f = left > 1 ? 330 : 440; for (const at of [0, 130]) later(() => tone(f, 0.16, { type: 'triangle', vol: 0.3, slide: f * 0.7 }), at); },
    bang() { burst(0.35, 0.8, 2600); tone(90, 0.3, { type: 'square', vol: 0.25, slide: 40 }); duck(0.5); },
    squawk() { const k = rand(0.94, 1.06); tone(700 * k, 0.12, { type: 'square', vol: 0.1, slide: 1200 * k }); later(() => tone(900 * k, 0.15, { type: 'square', vol: 0.1, slide: 500 * k }), 120); },
    win() { [523, 659, 784, 1047].forEach((f, i) => later(() => tone(f, 0.25, { type: 'triangle', vol: 0.18 }), i * 110)); },
    lose() { [392, 330, 262].forEach((f, i) => later(() => tone(f, 0.35, { type: 'triangle', vol: 0.18 }), i * 160)); },
  };
  const sfx = {};
  for (const [name, fn] of Object.entries(list)) sfx[name] = (...a) => { if (ac && ac.state === 'running') fn(...a); };

  document.addEventListener('visibilitychange', () => { if (ac) (document.hidden ? ac.suspend() : ac.resume()).catch(() => {}); });
  for (const t of ['pointerdown', 'pointerup', 'keydown']) addEventListener(t, unlock, { capture: true, passive: true });

  return {
    sfx, setVolume, setMuted,
    get volume() { return volume; }, get muted() { return muted; },
    setScene(s) { scene = s; },
    // for tests: is anything actually coming out, and which music is on?
    probe() { if (!ac) return null; const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); return { state: ac.state, rms: Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length), peak: Math.max(...d.map(Math.abs)), mode }; },
    test: { bird: () => bird(), animal: k => animalSounds[k](0) },
  };
})();
