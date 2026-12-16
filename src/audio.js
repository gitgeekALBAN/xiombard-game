// Tiny procedural sound effects (WebAudio oscillators and noise) — no audio files.
let ctx = null;
const MUTED = new URLSearchParams(location.search).has('mute'); // ?mute: silent (scripted tests, screenshots)
export function unlockAudio() {
  if (MUTED) return;
  if (!ctx) ctx =new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
}

function env(gain, t0, a, d, peak) {
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(peak, t0 + a);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
}
function tone(type, f0, f1, dur, vol, delay = 0) {
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, 0.01, dur, vol);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}
function noise(dur, freq, vol, delay = 0) {
  const t = ctx.currentTime + delay;
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = buf;
  f.type = 'lowpass';
  f.frequency.value = freq;
  env(g, t, 0.005, dur, vol);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t);
}

// The blessing at the chapel: a hummed "mmm" in a little made-up tune, a low voice through a soft vowel filter, with a
// slow wobble. Wordless on purpose (no real prayer).
function hum(vol, len = 3.1) {
  const t0 = ctx.currentTime, out = ctx.createGain(), f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 1.4;
  out.gain.setValueAtTime(0.0001, t0);
  out.gain.exponentialRampToValueAtTime(vol, t0 + 0.25);
  out.gain.setValueAtTime(vol, t0 + len - 0.5);
  out.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
  f.connect(out).connect(ctx.destination);
  const tune = [147, 165, 147, 131, 147, 175, 165, 147]; // D E D C D F E D, a note every ~0.39 s
  for (const [mult, type, g] of [[1, 'sawtooth', 0.35], [1.005, 'triangle', 0.5], [0.5, 'sine', 0.6]]) {
    const o = ctx.createOscillator(), og = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    o.type = type; og.gain.value = g;
    tune.forEach((n, i) => o.frequency.setTargetAtTime(n * mult, t0 + (i * len) / tune.length, 0.05));
    lfo.frequency.value = 5.2; lg.gain.value = 2.2 * mult; lfo.connect(lg).connect(o.frequency); // vibrato
    o.connect(og).connect(f);
    o.start(t0); lfo.start(t0); o.stop(t0 + len + 0.1); lfo.stop(t0 + len + 0.1);
  }
  f.frequency.setValueAtTime(420, t0);
  f.frequency.linearRampToValueAtTime(620, t0 + len * 0.5); // the mouth opening and closing a little
  f.frequency.linearRampToValueAtTime(400, t0 + len);
}

const SOUNDS = {
  hum: (v) => hum(0.32 * v),
  // a hand-in window's shutter rolling up or down: a rattling slide
  shutter: (v) => { noise(0.55, 1400, 0.18 * v); for (let i = 0; i < 7; i++) tone('square', 220 + i * 18, 200 + i * 18, 0.03, 0.04 * v, i * 0.07); },
  // the big red NO DELIVERY button: a low factory buzzer
  buzzer: (v) => { tone('sawtooth', 78, 74, 0.9, 0.22 * v); tone('square', 58, 56, 0.9, 0.12 * v); noise(0.9, 220, 0.06 * v); },
  // a grave's ghost: happy, a rising sparkly arpeggio; sad, a long wavering "wooo" sliding down
  ghostHappy: (v) => { [523, 659, 784, 1046, 1318].forEach((f, i) => tone('sine', f, f * 1.02, 0.35, 0.12 * v, i * 0.09)); },
  ghostSad: (v) => { tone('sine', 520, 260, 1.6, 0.16 * v); tone('triangle', 515, 255, 1.6, 0.06 * v, 0.05); },
  bell: (v) => { [1046, 1568, 2093].forEach((f, i) => tone('sine', f, f * 0.995, 1.2 - i * 0.3, (0.12 - i * 0.03) * v, i * 0.01)); },
  dig: (v) => { noise(0.18, 900, 0.5 * v); tone('sine', 140, 70, 0.12, 0.3 * v); },
  grab: (v) => tone('sine', 300, 420, 0.08, 0.15 * v),
  throw: (v) => tone('triangle', 500, 180, 0.25, 0.2 * v),
  slip: (v) => { tone('sine', 900, 200, 0.45, 0.25 * v); },
  flop: (v) => { noise(0.12, 400, 0.4 * v); tone('sine', 200, 60, 0.2, 0.3 * v); },
  thud: (v) => { noise(0.15, 300, 0.5 * v); tone('sine', 90, 40, 0.2, 0.4 * v); },
  honk: (v) => { tone('square', 330, 320, 0.22, 0.12 * v); tone('square', 262, 255, 0.3, 0.12 * v, 0.25); },
  // the night shift
  swish: (v) => noise(0.16, 2600, 0.22 * v),
  bonk: (v) => { tone('sine', 520, 140, 0.16, 0.45 * v); noise(0.07, 1400, 0.4 * v); tone('triangle', 900, 300, 0.07, 0.2 * v); },
  groan: (v) => { tone('sawtooth', 110, 72, 0.7, 0.13 * v); tone('sine', 92, 60, 0.8, 0.2 * v, 0.05); },
  bark: (v) => { tone('square', 520, 300, 0.09, 0.14 * v); tone('square', 600, 320, 0.1, 0.14 * v, 0.14); },
  poof: (v) => { noise(0.4, 700, 0.3 * v); tone('sine', 300, 700, 0.3, 0.1 * v); },
  night: (v) => { [196, 185, 147].forEach((f, i) => tone('sine', f, f * 0.98, 1.3, 0.2 * v, i * 0.5)); },
  rooster: (v) => { [[660, 880, 0.14], [880, 990, 0.14], [990, 1180, 0.5], [1180, 700, 0.35]].reduce((t, [a, b, d]) => { tone('square', a, b, d, 0.09 * v, t); return t + d; }, 0); },
  // the old fax: an urgent double ring, a dial-up warble while it is tuned, a rattling print
  faxRing: (v) => { for (const d of [0, 0.32]) { tone('square', 880, 870, 0.22, 0.06 * v, d); tone('square', 1170, 1160, 0.22, 0.04 * v, d); } },
  coin: (v) => { tone('square', 988, 988, 0.08, 0.08 * v); tone('square', 1319, 1319, 0.3, 0.08 * v, 0.08); },
  slotPull: (v) => { noise(0.12, 900, 0.3 * v); for (let i = 0; i < 18; i++) tone('triangle', 700 + (i % 3) * 120, 700 + (i % 3) * 120, 0.04, 0.05 * v, 0.15 + i * 0.1); },
  jackpot: (v) => { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone('square', f, f, 0.12, 0.07 * v, i * 0.09)); },
  pistol: (v) => { noise(0.18, 2600, 0.9 * v); tone('sine', 160, 45, 0.16, 0.6 * v); },
  tommy: (v) => { noise(0.08, 3200, 0.7 * v); tone('sine', 140, 60, 0.07, 0.45 * v); },
  click: (v) => { tone('square', 2200, 1800, 0.02, 0.15 * v); },
  faxBeep: (v) => { [1300, 2100, 1700, 980, 2400].forEach((f, i) => tone('sine', f, f * 1.02, 0.09, 0.07 * v, i * 0.1)); },
  // the shredder by the fax: a grinding motor chewing a card into strips
  shred: (v) => { tone('sawtooth', 95, 88, 0.9, 0.1 * v); for (let i = 0; i < 9; i++) noise(0.06, 1800 + (i % 3) * 500, 0.16 * v, i * 0.09); },
  faxPrint: (v) => { for (let i = 0; i < 10; i++) noise(0.04, 2400, 0.12 * v, i * 0.07); tone('square', 220, 200, 0.7, 0.03 * v); },
  // the last seconds before sunset: a heartbeat, lub-dub: two soft, muffled low thumps, the second a little higher
  // and quieter (no click on top, so it does not read as a footstep)
  heartbeat: (v) => { tone('sine', 62, 38, 0.16, 0.5 * v); noise(0.05, 140, 0.18 * v); tone('sine', 74, 44, 0.13, 0.36 * v, 0.17); noise(0.04, 150, 0.12 * v, 0.17); },
  bury: (v) => { [523, 466, 392, 311].forEach((f, i) => tone('triangle', f, f, 0.5, 0.18 * v, i * 0.16)); },
};

// the master volume from the settings (0..1)
let VOLUME = 1;
export function setVolume(v) { VOLUME = Math.max(0, Math.min(1, v)); setMusicVolume(musicVol); }

export function sfx(name, pos, listener) {
  if (!ctx || ctx.state !== 'running' || !SOUNDS[name] || VOLUME <= 0) return;
  let v = VOLUME;
  if (pos && listener) {
    const d = Math.hypot(pos[0] - listener.x, pos[1] - listener.y, pos[2] - listener.z);
    v = Math.max(0, 1 - d / 35);
  }
  if (v > 0.02) SOUNDS[name](v);
}

// ---------- music: "The Undertaker's Waltz" (written for the game, played by the browser) ----------
// A gloomy little waltz in D minor, 3/4, 32 bars: A (the tune), A' (it climbs and comes home), B (it turns to F major
// for a moment of warmth), A'' (home again). By day a music box sings it over a soft plucked bass and harp-like
// pah-pahs; by night the same tune, slower, on a hollow organ behind a dark filter, over a pad of the chords and a low
// drone, with the music box far off in the echo. In the last minute before sunset it quickens (100 up to 144 a minute).
// Everything goes through one bus: a gentle lowpass and a hall made of decaying noise (a generated impulse, no file).
// Day and night are balanced to the same loudness (musicProbe measures it). Nothing here is a file: every note is an
// oscillator. Notes are MIDI numbers; a bar is three beats; each melody entry is [note, beats] (0 = a rest).
const A1 = [
  [[69, 1], [74, 1], [76, 1]], [[77, 2], [76, 0.5], [74, 0.5]], [[70, 1], [74, 1], [79, 1]], [[79, 2], [77, 1]],
];
const MEL = [
  ...A1, [[76, 1], [73, 1], [76, 1]], [[79, 1.5], [77, 0.5], [76, 1]], [[77, 1], [74, 1], [69, 1]], [[76, 2], [73, 1]],
  ...A1, [[77, 1], [82, 1], [81, 1]], [[79, 1.5], [77, 0.5], [76, 1]], [[76, 1], [73, 1], [69, 1]], [[74, 3]],
  [[72, 1], [77, 1], [81, 1]], [[84, 2], [81, 1]], [[82, 1], [79, 1], [76, 1]], [[77, 2], [72, 1]],
  [[74, 1], [77, 1], [82, 1]], [[81, 1.5], [79, 0.5], [77, 1]], [[76, 1], [79, 1], [82, 1]], [[81, 2], [0, 1]],
  ...A1, [[77, 1], [82, 1], [81, 1]], [[79, 1], [77, 1], [76, 1]], [[73, 1.5], [76, 0.5], [73, 1]], [[74, 3]],
];
// the chords under it, one per bar: [bass, chord tones]
const DM = [38, [62, 65, 69]], GM = [43, [62, 67, 70]], A7 = [45, [61, 64, 67]], BB = [46, [62, 65, 70]], FF = [41, [60, 65, 69]], C7 = [48, [60, 64, 70]];
const HAR = [DM, DM, GM, GM, A7, A7, DM, A7, DM, DM, GM, GM, BB, GM, A7, DM, FF, FF, C7, FF, BB, GM, C7, A7, DM, DM, GM, GM, BB, GM, A7, DM];
const BARS = MEL.length;
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const BUS = 0.5, NIGHT_TRIM = 1.0; // the bus level under the volume slider; night's extra gain (set by ear and by musicProbe)
let musicOut = null, musicDark = null, musicWet = null, musicVol = 0.6, musicNext = 0, musicBar = 0, musicTimer = null;
const music = { night: false, warn: 0 }; // warn: 0..1 through the last minute before sunset
export function setMusicVolume(v) { musicVol = Math.max(0, Math.min(1, v)); if (musicOut && ctx) musicOut.gain.setTargetAtTime(musicVol * VOLUME * BUS, ctx.currentTime, 0.3); }
export function setMusicMood(night, warn) { music.night = !!night; music.warn = Math.max(0, Math.min(1, warn || 0)); }
function mTone(type, f, t, dur, vol, out, attack = 0.005) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.02));
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
}
// a music box tine: a sine that rings, an octave partial that fades sooner, a glassy touch on top
function box(m, t, vol, out) { mTone('sine', hz(m), t, 1.8, vol, out, 0.004); mTone('sine', hz(m) * 2, t, 0.7, vol * 0.3, out, 0.004); mTone('sine', hz(m) * 5.04, t, 0.12, vol * 0.08, out, 0.002); }
// a soft plucked bass and a harp-like pah
function pluck(m, t, dur, vol, out) { mTone('sine', hz(m), t, dur, vol, out, 0.006); mTone('sine', hz(m) * 2, t, dur * 0.4, vol * 0.25, out, 0.006); }
// a hollow little organ: two detuned triangles, a slow swell (played behind the dark filter)
function organ(m, t, dur, vol, out) { mTone('triangle', hz(m), t, dur, vol, out, 0.07); mTone('triangle', hz(m) * 1.004, t, dur, vol * 0.6, out, 0.09); mTone('sine', hz(m) * 0.5, t, dur, vol * 0.35, out, 0.12); }
// a pad of the chord: quiet sines that swell over the bar
function pad(notes, t, dur, vol, out) { for (const n of notes) mTone('sine', hz(n - 12), t, dur, vol, out, dur * 0.35); }
let drone = null;
function startDrone() {
  const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
  o1.type = 'sawtooth'; o2.type = 'sawtooth'; o1.frequency.value = hz(38); o2.frequency.value = hz(45) * 1.003;
  f.type = 'lowpass'; f.frequency.value = 260; lfo.frequency.value = 0.07; lg.gain.value = 110; lfo.connect(lg).connect(f.frequency);
  g.gain.value = 0;
  o1.connect(f); o2.connect(f); f.connect(g).connect(musicDark);
  o1.start(); o2.start(); lfo.start();
  drone = g;
}
// the bus: out -> a gentle lowpass -> the speakers, and a share of it into the hall; night voices go through `dark` first
function makeBus(dest) {
  const out = ctx.createGain(), lp = ctx.createBiquadFilter(), dark = ctx.createBiquadFilter(), hall = ctx.createConvolver(), wet = ctx.createGain(), send = ctx.createGain();
  lp.type = 'lowpass'; lp.frequency.value = 4200; lp.Q.value = 0.5;
  dark.type = 'lowpass'; dark.frequency.value = 1300; dark.Q.value = 0.6;
  const T = 2.6, n = Math.ceil(ctx.sampleRate * T), ir = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); }
  hall.buffer = ir; wet.gain.value = 0.32; send.gain.value = 1;
  dark.connect(out); out.connect(lp); lp.connect(dest); lp.connect(hall); send.connect(hall); hall.connect(wet).connect(dest);
  musicOut = out; musicDark = dark; musicWet = send;
}
// the chord tone a third to a fourth under a melody note (the second voice in B)
function under(n, chord) { for (let d = 3; d <= 5; d++) if (chord.some((c) => (c - (n - d)) % 12 === 0)) return n - d; return n - 5; }
function scheduleBar(t, beat, night) {
  const bar = musicBar % BARS, [bass, chord] = HAR[bar], out = musicOut, B = bar >= 16 && bar < 24; // B: the F major part
  if (night) {
    const N = NIGHT_TRIM, dk = musicDark;
    organ(bass, t, beat * 2.9, 0.055 * N, dk);
    pad(chord, t, beat * 3, 0.016 * N, dk);
    let at = 0;
    for (const [n, len] of MEL[bar]) {
      if (n) { organ(n - 12, t + at * beat, len * beat * 0.97, 0.05 * N, dk); if (Math.random() < 0.3) box(n + 12, t + at * beat, 0.02 * N, musicWet); }
      at += len;
    }
  } else {
    // the oom on one, the pah-pah on two and three, each a different pair of chord tones like a harp
    pluck(bass, t, beat * 1.3, 0.075, out);
    pluck(chord[0], t + beat, beat * 0.7, 0.018, out); pluck(chord[2], t + beat, beat * 0.7, 0.014, out);
    pluck(chord[1], t + 2 * beat, beat * 0.7, 0.018, out); pluck(chord[2], t + 2 * beat, beat * 0.7, 0.014, out);
    let at = 0;
    for (const [n, len] of MEL[bar]) {
      if (n) {
        box(n, t + at * beat, 0.05, out);
        if (B) box(under(n, chord), t + at * beat + 0.012, 0.018, out); // in B a softer voice under it
      }
      at += len;
    }
  }
  musicBar++;
}
function musicTick() {
  if (!ctx || ctx.state !== 'running' || !musicOut) return;
  if (drone) drone.gain.setTargetAtTime(music.night ? 0.03 * NIGHT_TRIM : 0, ctx.currentTime, 2);
  const bpm = music.night ? 80 : 100 + 44 * music.warn, beat = 60 / bpm;
  if (musicNext < ctx.currentTime) musicNext = ctx.currentTime + 0.1;
  while (musicNext < ctx.currentTime + 0.6) { scheduleBar(musicNext, beat, music.night); musicNext += beat * 3; }
}
// start the music (after the first gesture: the audio context needs one). Safe to call again.
export function startMusic() {
  if (MUTED || !ctx || musicTimer) return;
  makeBus(ctx.destination);
  musicOut.gain.value = musicVol * VOLUME * BUS;
  startDrone();
  musicTimer = setInterval(musicTick, 150);
}
// For balancing (dev only): render `secs` of day or night music offline and return its RMS and peak.
export async function musicProbe(night, secs = 16) {
  const keep = { ctx, musicOut, musicDark, musicWet, drone, musicBar };
  const off = new OfflineAudioContext(2, Math.ceil(44100 * secs), 44100);
  // weighted roughly like the ear (A-weighting's shape: the lows count far less, 2-4 kHz a little more)
  const h1 = off.createBiquadFilter(), h2 = off.createBiquadFilter(), sh = off.createBiquadFilter();
  h1.type = h2.type = 'highpass'; h1.frequency.value = h2.frequency.value = 180; h1.Q.value = h2.Q.value = 0.6;
  sh.type = 'peaking'; sh.frequency.value = 3000; sh.gain.value = 2; sh.Q.value = 0.5;
  h1.connect(h2).connect(sh).connect(off.destination);
  ctx = off; makeBus(h1); musicOut.gain.value = BUS; musicBar = 0;
  if (night) { startDrone(); drone.gain.value = 0.03 * NIGHT_TRIM; }
  const beat = 60 / (night ? 80 : 100);
  for (let t = 0.05; t < secs; t += beat * 3) scheduleBar(t, beat, night);
  const buf = await off.startRendering();
  ({ ctx, musicOut, musicDark, musicWet, drone, musicBar } = keep);
  let s = 0, pk = 0; const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) { s += d[i] * d[i]; pk = Math.max(pk, Math.abs(d[i])); }
  return { rms: Math.sqrt(s / d.length), peak: pk };
}

// Rain: a steady hiss (filtered noise looped) and a soft low patter under it, faded in while it rains. Quieter under
// the morgue's roof (indoors: a duller, lower hiss on the shingles).
let rainNodes = null;
export function setRain(on, indoors = false) {
  if (!ctx) return;
  if (!rainNodes) {
    const len = 2 * ctx.sampleRate, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.6 + b * 3 + (Math.random() < 0.0015 ? (Math.random() - 0.5) * 3 : 0); }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3500;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f).connect(g).connect(ctx.destination); src.start();
    rainNodes = { f, g };
  }
  const t = ctx.currentTime;
  rainNodes.g.gain.setTargetAtTime(on ? (indoors ? 0.05 : 0.11) * VOLUME : 0, t, 0.8);
  rainNodes.f.frequency.setTargetAtTime(indoors ? 900 : 3500, t, 0.3);
}
