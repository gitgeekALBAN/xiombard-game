import { View } from './view/view.js';
import { Sim } from './sim/game.js';
import { hostRoom, joinRoom, routeOf, joinLobby } from './net.js';
import { unlockAudio, setVolume, sfx, startMusic, setMusicVolume, setMusicMood } from './audio.js';
import { createUI } from './ui.js';
import { touch, initTouch, isTouchDevice, canTouch, setTouchMode, goLandscape } from './touch.js';
import { OUTFITS, RITES, CANDLES, MAX_CANDLES, blotSpan, SHOP } from './shared/layout.js';
import { smear } from './view/models/note.js';
import { drawCharm } from './view/models/charms.js';
import { createBots } from './sim/bots.js';
import { warmUp } from './view/warmup.js';
import { setSkyArc } from './shaders/toon.js';
import { TUNING } from './shared/tuning.js';

const $ = (id) => document.getElementById(id);
// which build is this? Shown at the bottom edge, on the menu and in the game (see build-info.js); the middle of the
// bottom edge is free on phones too, between the stick and the buttons
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev build';
const BUILD_N = typeof __BUILD_N__ === 'number' ? __BUILD_N__ : 0;
{
  const el = document.createElement('div');
  el.id = 'build';
  el.textContent = BUILD;
  el.style.cssText = 'position:fixed;z-index:3;left:50%;transform:translateX(-50%);bottom:calc(4px + env(safe-area-inset-bottom, 0px));font:11px/1.2 system-ui,sans-serif;color:#efe6d6;opacity:.62;text-shadow:1px 1px 0 #000;pointer-events:none;letter-spacing:.02em;white-space:nowrap';
  document.body.appendChild(el);
  // A newer build out? build.json sits next to index.html on the web host (written by build-info.js). Then the label
  // turns into a button: a tap fetches the page past the browser cache and reloads (what Ctrl+Shift+R does).
  // Not on the dev server or from a single file on disk: there is no build.json, so the check stays quiet.
  const hardReload = () => {
    const go = () => { try { location.reload(); } catch { /* nothing to do */ } };
    try { fetch(location.href.split('#')[0], { cache: 'reload' }).then(go, go); setTimeout(go, 2500); } catch { go(); }
  };
  const checkBuild = () => {
    if (!BUILD_N || el.dataset.upd || !/^https?:$/.test(location.protocol)) return;
    fetch(`./build.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!j || !(+j.n > BUILD_N)) return;
      el.dataset.upd = '1';
      el.textContent = `build ${BUILD_N} → ${j.n} is out · tap to update`;
      el.title = 'Reloads the page with the new build (a game in progress ends)';
      Object.assign(el.style, { pointerEvents: 'auto', cursor: 'pointer', opacity: '1', color: '#fff', background: '#b0401a',
        padding: '3px 10px', borderRadius: '7px', font: '700 12px/1.2 system-ui,sans-serif', textShadow: 'none' });
    }).catch(() => { /* offline or no build.json */ });
  };
  // keep the tap to itself: the canvas would grab the mouse, the touch zones would start a stick
  for (const ev of ['pointerdown', 'mousedown', 'touchstart']) el.addEventListener(ev, (e) => e.stopPropagation());
  el.addEventListener('click', (e) => { e.stopPropagation(); if (el.dataset.upd) { el.textContent = 'updating…'; hardReload(); } });
  checkBuild();
  setInterval(checkBuild, 90000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkBuild(); });
}
const view = new View(document.body);
const canvas = view.renderer.domElement;

// ---------- input ----------
const keys = new Set();
// pitch > 0 looks down; min/max change with the camera mode (see setFirstPerson)
const look = { yaw: Math.PI, pitch: 0.32, min: -0.35, max: 1.2 };
const clampPitch = (v) => Math.max(look.min, Math.min(look.max, v));
// First person is the default view; V switches to the third-person camera and back (?view=third starts there).
function setFirstPerson(on) {
  view.firstPerson = on;
  Object.assign(look, on ? { min: -1.3, max: 1.35 } : { min: -0.35, max: 1.2 });
  look.pitch = clampPitch(on ? Math.min(look.pitch, 0.15) : Math.max(look.pitch, 0.32));
}
setFirstPerson(new URLSearchParams(location.search).get('view') !== 'third');
// g/th/fl/pk count presses (one-shot actions survive a dropped packet); pv is the outfit picked with the last pk
// lmb: the left button is held (at a plot to dig or fill it digs, like F; see digZone in the sim)
const input = { mx: 0, mz: 0, yaw: look.yaw, run: false, jump: false, dig: false, lmb: false, g: 0, th: 0, fl: 0, pk: 0, pv: 0, cw: 0, cc: 0, cn: 1, us: 0, wk: 0, tc: 0, gn: 0, ws: 0, tp: 0 };
let lmbHeld = false;
let choosing = false; // the host says my outfit choice is open (dressing table)
const pickOutfit = (i) => { input.pv = i; input.pk++; };
// cw: the chapel charm I want in hand (index into RITES), sent with every input; the host applies it while I hold the charms
let myCharm = -1; // the charm the host says I hold (-1 none)
const pickCharm = (i) => { input.cw = ((i % RITES.length) + RITES.length) % RITES.length; };
// cc/cn: the candles I want at a headstone (color index into CANDLES, how many), applied while the candle choice is open
let myCandles = null; // [color, count, name] from the host while my candle choice is open
const setCandles = (c, n) => { input.cc = Math.max(0, Math.min(CANDLES.length - 1, c)); input.cn = Math.max(1, Math.min(MAX_CANDLES, n)); };
// The candles are chosen one step after the other: first the color, then how many. The wheel moves the highlight in
// the step at hand, E / Enter / a click confirms it (the second confirm lights them), Q goes back a step (from the
// first it cancels). Keys 1-3 take a color and move on; keys 1-4 then take a count.
let candleStep = 0;
const wrap = (v, n) => ((v % n) + n) % n;
function candleConfirm() {
  if (!myCandles) return;
  if (candleStep === 0) { candleStep = 1; renderCandles({ cnd: myCandles }); }
  else input.g++; // light them
}
addEventListener('wheel', (e) => {
  if (!playing || !e.deltaY) return;
  if (choosing && choiceN) moveChoice(Math.sign(e.deltaY)); // the outfit or name choice: the wheel moves the highlight
  else if (myCharm >= 0) pickCharm(myCharm + Math.sign(e.deltaY));
  else if (myCandles) { // the step at hand: the color, then how many (wheel up: one more)
    const d = Math.sign(e.deltaY);
    if (candleStep === 0) setCandles(wrap(myCandles[0] + d, CANDLES.length), myCandles[1]);
    else setCandles(myCandles[0], 1 + wrap(myCandles[1] - 1 - d, MAX_CANDLES));
  }
  else input.ws += Math.sign(e.deltaY); // no choice open: the wheel switches shovel / pistol / tommy gun (the host checks)
}, { passive: true });
let playing = false;
const SENS = 0.0024;
let sensK = 1, invertY = false; // from the settings (ui.js)

addEventListener('keydown', (e) => {
  if (!playing || e.target.tagName === 'INPUT') return;
  if (e.repeat) return;
  // Esc: the menu. With the mouse locked the browser takes that Esc to free the pointer, and the menu opens from
  // pointerlockchange below; otherwise it toggles here. Closing it with Esc locks the mouse again.
  if (e.code === 'Escape') { if (ui.open) { ui.close(); lockPointer(); } else ui.show(); return; }
  if (qte && qteKey(e.code)) return; // the workbench's timing game has the keys while it runs
  if (e.code === 'KeyN') { notePinned = !notePinned; lastCard = ''; }
  keys.add(e.code);
  if (choosing && choiceN && (e.code === 'KeyE' || e.code === 'Enter')) { pickOutfit(choiceSel); return; } // take the highlighted one
  if (myCandles && (e.code === 'KeyE' || e.code === 'Enter')) { candleConfirm(); return; } // confirm this step of the candles
  if (myCandles && candleStep === 1 && e.code === 'KeyQ') { candleStep = 0; renderCandles({ cnd: myCandles }); return; } // back to the color
  if (e.code === 'Space') input.sp = (input.sp || 0) + 1; // mashed while knocked out: come round sooner
  if (e.code === 'KeyE') input.g++;
  if (e.code === 'KeyQ') input.th++;
  if (e.code === 'KeyR') input.fl++;
  if (e.code === 'KeyT') input.tp++; // set a bear trap from the mummy's shop at your feet
  if (e.code === 'KeyG') input.gn++; // the gun out or away (bought from the mummy in the office)
  if (e.code === 'KeyU') input.us++; // unstick: wriggle out of whatever you got wedged in
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  if (digit && choosing && +digit[1] <= choiceN) pickOutfit(+digit[1] - 1); // an outfit or a name: the host knows which choice is open
  else if (digit && myCharm >= 0 && +digit[1] <= RITES.length) pickCharm(+digit[1] - 1);
  else if (digit && myCandles && candleStep === 0 && +digit[1] <= CANDLES.length) { setCandles(+digit[1] - 1, myCandles[1]); candleStep = 1; }
  else if (digit && myCandles && candleStep === 1 && +digit[1] <= MAX_CANDLES) setCandles(myCandles[0], +digit[1]);
  if (e.code === 'KeyH') ui.toggleHelp();
  if (e.code === 'KeyV') setFirstPerson(!view.firstPerson);
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
// Pointer lock needs a user gesture and is missing on phones — never let a refusal break the game.
function lockPointer() {
  if (touch.active) return;
  try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* not available */ }
}
canvas.addEventListener('pointerdown', (e) => {
  if (!playing || e.pointerType !== 'mouse') return;
  unlockAudio();
  if (ui.open) { ui.close(); lockPointer(); return; } // a click on the game resumes
  if (document.pointerLockElement !== canvas) { lockPointer(); return; }
  if (e.button === 0 && choosing && choiceN) { pickOutfit(choiceSel); return; } // a click takes the highlighted one
  if (e.button === 0 && myCandles) { candleConfirm(); return; } // a click confirms this step of the candles
  if (e.button === 0) { input.wk++; lmbHeld = true; } // left click: swing the shovel (E picks things up), or dig at a plot
  if (e.button === 2) input.th++;
});
addEventListener('pointerup', (e) => { if (e.button === 0) lmbHeld = false; });
addEventListener('blur', () => { lmbHeld = false; });
// The mouse freed while playing (Esc, or the window lost focus): open the menu, unless we freed it ourselves.
document.addEventListener('pointerlockchange', () => {
  if (playing && !touch.active && document.pointerLockElement !== canvas && !ui.open && !$('over').classList.contains('open')) ui.show(); // not over the defeat screen
});
addEventListener('mousemove', (e) => {
  if (!playing || document.pointerLockElement !== canvas) return;
  look.yaw -= e.movementX * SENS * sensK;
  look.pitch = clampPitch(look.pitch + e.movementY * SENS * sensK * (invertY ? -1 : 1));
});

function readInput(dt) {
  const k = (c) => keys.has(c);
  if (k('ArrowLeft')) look.yaw += dt * 2.2;
  if (k('ArrowRight')) look.yaw -= dt * 2.2;
  if (k('ArrowUp')) look.pitch = clampPitch(look.pitch - dt * 1.2);
  if (k('ArrowDown')) look.pitch = clampPitch(look.pitch + dt * 1.2);
  input.mz = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0) + touch.mz;
  input.tc = touch.active ? 1 : 0; // on a touch screen the GRAB button also swings the shovel (there is no mouse button)
  input.mx = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0) + touch.mx;
  input.run = k('ShiftLeft') || k('ShiftRight') || touch.run;
  input.jump = k('Space') || touch.jump;
  if (touch.jump && !readInput.tj) input.sp = (input.sp || 0) + 1; readInput.tj = touch.jump; // a tap on JUMP counts as a press
  input.dig = k('KeyF') || touch.dig;
  input.lmb = lmbHeld && document.pointerLockElement === canvas;
  input.yaw = look.yaw;
  if (qte) { input.mx = 0; input.mz = 0; input.run = false; input.jump = false; input.dig = false; } // at the workbench: hands on the hammer
  return input;
}

// ---------- session ----------
let sim = null;      // host only
let bots = null;     // host only: AI teammates
let myId = 0;
let hostConn = null; // guest only
const guests = new Map(); // conn -> { id, ver }
let netAcc = 0, inAcc = 0;
let ready = false;   // warmUp is done: the scene may be drawn and a game may start
let queued = null;   // a Host / Join pressed before that, run when it is

function startPlaying() {
  playing = true;
  unlockAudio(); startMusic(); // the waltz (audio.js): it needs the gesture that started the game
  document.body.classList.add('playing');
  $('menu').classList.add('hidden');
  $('hud').classList.add('visible');
  unlockAudio();
  lockPointer();
}

function playerName() {
  const n = $('name').value.trim() || 'Digger';
  try { localStorage.setItem('xiombard-name', n); } catch {}
  return n;
}

function makeBots(n) {
  const q = new URLSearchParams(location.search);
  bots = createBots(sim, { work: q.has('botwork'), ...(q.has('botlog') ? { log: (m) => (window.__botlog || (window.__botlog = [])).push(m) } : {}) });
  for (let i = 0; i < n; i++) bots.add(); // each takes the next free crew member and its name
}
// "Zombies in town": the host starts the run over with the same crew (guests are welcomed into the new game; ids
// carry on counting so nothing from the old one is mixed in).
function restart() {
  if (!sim) return;
  const q = new URLSearchParams(location.search), old = sim, nBots = bots ? bots.ids.length : 0;
  sim = new Sim({ dayLen: +q.get('daylen') || 0, nightLen: +q.get('nightlen') || 0, startId: old.nextId, version: old.version + 1 });
  myId = sim.addPlayer(playerName()).id;
  view.myId = myId;
  makeBots(nBots);
  for (const [conn, g] of guests) { g.id = sim.addPlayer(g.name).id; g.ver = -1; if (conn.open) conn.send({ t: 'welcome', id: g.id }); }
  window.__xiom = { sim, view, look, bots, qte: () => qte, qteHit: (l) => qteHit(l) };
  $('over').classList.remove('open');
  lockPointer();
}

async function host() {
  unlockAudio();
  setStatus('Opening the graveyard gates...');
  // ?daylen=<s>&nightlen=<s> shorten or stretch the two halves of the shift (testing, tuning)
  const q = new URLSearchParams(location.search);
  sim = new Sim({ dayLen: +q.get('daylen') || 0, nightLen: +q.get('nightlen') || 0 });
  myId = sim.addPlayer(playerName()).id;
  // AI teammates so nobody digs alone: ?bots=N (0..5), 3 by default; they step aside for joining humans
  // ?botlog: what the bots are up to; ?botwork: bots run the whole chain (by default they just stand outside)
  makeBots(Math.max(0, Math.min(5, +(q.get('bots') ?? 3))));
  window.__xiom = { sim, view, look, bots, qte: () => qte, qteHit: (l) => qteHit(l) };
  view.myId = myId;
  startPlaying();
  try {
    const { code } = await hostRoom(onGuest);
    showRoom(code);
    hosting = code;
    advertise();
  } catch (err) {
    showRoom(null, `Playing solo — couldn't open a co-op room (${err.type || err.message}).`);
  }
}

// A guest's link is up (net.js): they join the game once they say hello.
function onGuest(conn) {
  conn.on('data', (msg) => {
    if (msg.t === 'hello') {
      if ([...guests.values()].length >= 5) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 500); return; }
      // a bot steps aside so the yard never holds more than six diggers
      if (bots.ids.length && 1 + guests.size + bots.ids.length >= 6) bots.remove(bots.ids[bots.ids.length - 1]);
      const p = sim.addPlayer(msg.name);
      guests.set(conn, { id: p.id, ver: -1, name: msg.name });
      conn.send({ t: 'welcome', id: p.id });
      view.toast(`${p.name} joined the night shift`, [0, 3, 8], true);
      advertise();
      routeOf(conn).then((r) => { console.info(`[net] ${p.name} linked ${r}`); (window.__net ||= { routes: [] }).routes.push(r); });
    } else if (msg.t === 'in') {
      const g = guests.get(conn);
      if (g) sim.setInput(g.id, msg);
    }
  });
  const bye = () => {
    const g = guests.get(conn);
    if (!g) return;
    guests.delete(conn);
    sim.removePlayer(g.id);
    advertise();
  };
  conn.on('close', bye);
  conn.on('error', bye);
}

async function join(code) {
  if (!/^[A-Za-z]{4}$/.test(code)) { setStatus('Room codes are 4 letters.'); return; }
  unlockAudio();
  setStatus('Knocking on the crypt door...');
  try {
    const { conn } = await joinRoom(code, setStatus);
    hostConn = conn;
    routeOf(conn).then((r) => { console.info(`[net] linked to the host ${r}`); (window.__net ||= { routes: [] }).routes.push(r); });
    conn.send({ t: 'hello', name: playerName() });
    conn.on('data', (msg) => {
      if (msg.t === 'welcome') { myId = msg.id; view.myId = myId; setStatus(''); startPlaying(); showRoom(code.toUpperCase()); lobby.leave(); }
      else if (msg.t === 'ents') view.setEntities(msg.list, msg.v);
      else if (msg.t === 'snap') { view.setTransforms(new Float32Array(msg.buf), msg.v, false); applyState(msg.st); }
      else if (msg.t === 'full') setStatus('That graveyard is full (6 diggers max).');
    });
    conn.on('close', () => { playing = false; document.body.classList.remove('playing'); document.exitPointerLock?.(); $('lost').classList.add('open'); });
  } catch (err) {
    setStatus(err.message || String(err));
  }
}

function setStatus(t) { $('status').textContent = t; }
function showRoom(code, note) {
  const box = $('room');
  if (!code) { box.innerHTML = `<span>${note}</span>`; return; }
  const link = `${location.origin}${location.pathname}?join=${code}`;
  box.innerHTML = `Room <b>${code}</b> <button id="copy">Copy invite link</button>`;
  $('copy').onclick = () => { navigator.clipboard?.writeText(link); $('copy').textContent = 'Copied!'; };
}

// The delivery note card: who this is, what they should wear, and the laying-to-rest checklist.
let lastCard = '', notePinned = false; // N pins the last note you saw open (me.memo), wherever you are
function renderCard(me) {
  const live = me && me.card, c = live || (notePinned && me ? me.memo : null), key = JSON.stringify([c, !live && notePinned]);
  if (key === lastCard) return;
  lastCard = key;
  const el = $('card');
  el.classList.toggle('show', !!c);
  if (!c) return;
  const li = (ok, text, bad) => `<li class="${ok ? 'ok' : bad ? 'bad' : ''}">${text}</li>`;
  const closed = c.stage === 'closed' || c.stage === 'nailed', dressed = c.outfit !== 'Plain shroud';
  // a line the fax smeared (c.blot) shows the same letters smeared as on the card itself (blotSpan)
  const bl = (text, line) => {
    if (!(c.blot & (1 << line))) return escapeHtml(text);
    const [a, b] = blotSpan(text, c.seed || 0, line);
    return escapeHtml(text.slice(0, a)) + `<span class="blot">${escapeHtml(text.slice(a, b))}</span>` + escapeHtml(text.slice(b));
  };
  el.innerHTML = `<h3>DELIVERY NOTE</h3><div class="who">${c.anon ? `<small>toe tag:</small> ${escapeHtml(c.name)}` : bl(c.name, 0)}</div><div>wants: ${bl(c.suit.toLowerCase(), 1)}</div>`
    + `<div>blessing: ${bl(c.rite, 2)} · candles: ${bl(c.cand, 3)}</div><ul>`
    // a smeared line gives no tick or cross: the crew has to guess what it said
    + li(!(c.blot & 1) && c.tagOk, c.tag ? `toe tag: ${escapeHtml(c.tag)}` : 'registry desk: the toe tag', !(c.blot & 1) && c.tag && !c.tagOk)
    + li(!(c.blot & 2) && c.suitOk, dressed ? `wearing: ${escapeHtml(c.outfit.toLowerCase())}` : 'dress at the dressing table', !(c.blot & 2) && dressed && !c.suitOk)
    + li(!(c.blot & 4) && c.riteOk, c.blessed ? `blessed with the ${escapeHtml(c.blessed)}` : 'bless them at the chapel', !(c.blot & 4) && c.blessed && !c.riteOk)
    + li(c.stage === 'coffin' || closed, 'in a coffin') + li(closed, 'lid closed') + li(c.stage === 'nailed', 'nailed shut (a bad grave digs out slower)')
    + li(false, 'buried, then candles at the headstone') + '</ul>'
    + (live ? '' : `<span class="pinned">the last note you saw · ${touch.active ? 'NOTE' : 'N'} to put it away</span>`);
}

// The outfit choice at the dressing table: a list of the outfits, picked with keys 1-5 or a tap.
// The outfit choice (dressing table) and the name choice (registry desk) share one panel. One row is highlighted:
// the wheel (or the mouse over a row) moves the highlight and E, Enter or a click takes it; keys 1-5 or a tap take a
// row at once.
let choiceKey = '', choiceN = 0, choiceSel = 0;
function showChoice() { $('wardrobe').querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === choiceSel)); }
function moveChoice(d) { choiceSel = (choiceSel + d + choiceN) % choiceN; showChoice(); }
function renderWardrobe(me) {
  const names = me && me.nm, shop = !!(me && me.shop), open = !!(me && (me.choose || names || shop));
  const key = names ? 'n:' + names.join('|') : shop ? 'shop' : open ? 'outfits' : '';
  const el = $('wardrobe');
  choosing = open;
  if (key === choiceKey) return;
  choiceKey = key;
  el.classList.toggle('show', open);
  el.innerHTML = '';
  if (!open) return;
  const items = names || (shop ? SHOP.map((o) => `${o.label} · ${o.price ? '$' + o.price : 'free'}${o.gun ? ` · ${o.ammo} bullets` : ''}`) : OUTFITS.map((o) => o.label));
  choiceN = items.length;
  el.innerHTML = `<h3>${names ? 'WRITE ON THE TOE TAG' : shop ? 'THE MUMMY SELLS' : 'DRESS THEM IN'}</h3>` + items.map((t, i) => `<button data-i="${i}"><kbd>${i + 1}</kbd>${escapeHtml(t)}</button>`).join('')
    + `<small>${names ? 'check the name on the note<br>' : shop ? 'G takes the gun out or puts it away<br>' : ''}${touch.active ? 'tap one · THROW to cancel' : 'wheel to choose · E or click to take · 1-' + items.length + ' · Q to cancel'}</small>`;
  choiceSel = 0;
  showChoice();
  el.querySelectorAll('button').forEach((b, i) => b.addEventListener('pointerenter', () => { choiceSel = i; showChoice(); }));
  for (const b of el.querySelectorAll('button')) b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); pickOutfit(+b.dataset.i); });
}

// The chapel's charms while I hold them: four buttons along the bottom, the one in hand lit; wheel, keys 1-4 or a tap.
function renderCharms(me) {
  const ch = me ? me.ch ?? -1 : -1, el = $('charms');
  myCharm = ch;
  el.classList.toggle('show', ch >= 0);
  if (ch < 0) return;
  if (!el.childElementCount) {
    el.innerHTML = '<h3>BLESS WITH</h3>' + RITES.map((r, i) => `<button data-i="${i}"><canvas width="64" height="64"></canvas><span><kbd>${i + 1}</kbd>${escapeHtml(r.label)}</span></button>`).join('')
      + `<small>${touch.active ? 'GRAB: bless · THROW: put back' : 'wheel or 1-4 to pick · E: bless · Q: put back'}<br>wrong one? hold F at the bier to bless again</small>`;
    el.querySelectorAll('button').forEach((b, i) => {
      drawCharm(b.querySelector('canvas').getContext('2d'), RITES[i].id, 32, 33, 52, '#efe6d0');
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); pickCharm(i); });
    });
  }
  el.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === ch));
  el.classList.toggle('chant', !!me.chant);
}

// The candle choice at a headstone: three colors and one to four candles; keys/wheel on a computer, taps on a phone.
function renderCandles(me) {
  const c = me ? me.cnd : null, el = $('candles');
  if (c && !myCandles) { candleStep = 0; setCandles(0, 1); } // a fresh choice starts with the color, from the first one
  myCandles = c;
  el.classList.toggle('show', !!c);
  if (!c) return;
  if (!el.childElementCount) {
    el.innerHTML = '<h3>CANDLES FOR <b></b></h3><div class="step s0"><em>1 · Color</em><div class="row colors">'
      + CANDLES.map((k, i) => `<button data-c="${i}"><i style="background:${k.color}"></i><span><kbd>${i + 1}</kbd>${escapeHtml(k.label)}</span></button>`).join('')
      + '</div></div><div class="step s1"><em>2 · How many</em><div class="row count">' + Array.from({ length: MAX_CANDLES }, (_, i) => `<button data-n="${i + 1}">${i + 1}</button>`).join('')
      + '</div></div><button class="light"></button><small></small>';
    const tap = (b, fn) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
    el.querySelectorAll('[data-c]').forEach((b) => tap(b, () => { setCandles(+b.dataset.c, myCandles ? myCandles[1] : 1); candleStep = 1; renderCandles({ cnd: myCandles }); }));
    el.querySelectorAll('[data-n]').forEach((b) => tap(b, () => { setCandles(myCandles ? myCandles[0] : 0, +b.dataset.n); candleStep = 1; renderCandles({ cnd: myCandles }); }));
    tap(el.querySelector('.light'), candleConfirm);
  }
  // after a local change (wheel, key) the host's echo comes a moment later: show what was asked for
  const col = Number.isFinite(input.cc) ? input.cc : c[0], n = Number.isFinite(input.cn) ? input.cn : c[1];
  el.querySelector('h3 b').textContent = c[2];
  el.classList.toggle('step1', candleStep === 1);
  el.querySelectorAll('[data-c]').forEach((b) => b.classList.toggle('on', +b.dataset.c === col));
  el.querySelectorAll('[data-n]').forEach((b) => b.classList.toggle('on', +b.dataset.n <= n));
  el.querySelector('.light').textContent = candleStep === 0 ? 'Next: how many' : `Light ${n} ${CANDLES[col].label.toLowerCase()}`;
  el.querySelector('small').textContent = touch.active ? 'tap a color, then how many · THROW to cancel'
    : candleStep === 0 ? 'wheel: color · E or click: next · Q: cancel' : 'wheel: how many · E or click: light them · Q: back to the color';
}

function applyState(st) {
  view.setState(st);
  if (!sim) pausedBy = st.pause || []; // a guest learns from the host who has the game paused
  showPausedBy();
  for (const ev of st.ev || []) if (ev.type === 'reward') ui.showReward(ev);
  ui.renderTasks(st, myId);
  renderCard(st.players.find((p) => p.id === myId));
  renderWardrobe(st.players.find((p) => p.id === myId));
  renderCharms(st.players.find((p) => p.id === myId));
  renderCandles(st.players.find((p) => p.id === myId));
  { const me = st.players.find((p) => p.id === myId); if (me && me.qte && !qte) startQte(me.qte === 2 ? me.faxNote : null); else if (me && !me.qte && qte && !qte.sent) stopQte(); }
  { const me = st.players.find((p) => p.id === myId), inf = !!(me && me.inf); document.body.classList.toggle('infected', inf); } // only my own bite shows (the task list says it too)
  document.body.classList.toggle('choosing', choosing || myCharm >= 0 || !!myCandles || !!qte); // a choice is open: the hint line steps aside
  { const me = st.players.find((p) => p.id === myId); document.body.classList.toggle('has-gun', !!(me && me.gun)); document.body.classList.toggle('has-trap', !!(me && me.traps)); } // the touch GUN button
  if (st.phase) {
    const [night, left, day, light, zombies, warn, arc = 0.5] = st.phase;
    setSkyArc(arc, !!night); // the sun and the moon cross the sky through their half
    // the last minute before sunset: the sky reddens toward dusk (the sim's own twilight takes over at the end)
    view.setDay?.(warn ? Math.min(light, 0.5 + 0.5 * Math.max(0, (left - 10) / 50)) : light);
    sunsetLeft = warn ? left : -1;
    setMusicMood(night, warn ? 1 - left / 60 : 0); // the waltz: the night's version; quicker through the last minute
    document.body.classList.toggle('night', !!night);
    $('phase').classList.toggle('warn', !!warn);
    const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    $('phase').innerHTML = night ? `<b>Night ${day}</b> ${clock} to dawn<small>${zombies ? `${zombies} on their feet: guard the gates!` : 'quiet... for now'}</small>`
      : warn ? `<b>Day ${day}</b> ${clock} to sunset!<small>One minute to sunset!</small>` : `<b>Day ${day}</b> ${clock} to dusk<small>bury them before dark</small>`;
  }
  showOver(st.over);
  showKo(st.players.find((p) => p.id === myId));
  const me = st.players.find((p) => p.id === myId);
  $('hint').textContent = me ? hintText(me.hint) : '';
  const grip = me ? me.grip : -1;
  $('grip').classList.toggle('show', grip >= 0);
  $('gripfill').style.width = `${Math.max(0, grip) * 100}%`;
  $('gripfill').style.background = grip < 0.3 ? '#e2584a' : '#cfe8a0';
}
// Knocked out: a ring in the middle of the screen fills with every Space (or the GET UP button), and a countdown.
// Buried alive: the screen goes to earth with a countdown to digging out.
let koShown = '';
function showKo(me) {
  const ko = me && me.ko, gr = me && me.grave, key = ko ? `k${ko[0]}|${ko[1]}` : gr ? `g${gr}` : '';
  if (key === koShown) return;
  koShown = key;
  const el = $('ko');
  el.className = ko ? 'show' : gr ? 'show grave' : '';
  if (ko) el.innerHTML = `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" class="bg"/><circle cx="50" cy="50" r="42" class="fill" style="stroke-dashoffset:${(264 * (1 - ko[0])).toFixed(1)}"/></svg>`
    + `<b>KNOCKED OUT</b><span>${touch.active ? 'tap JUMP' : 'mash Space'} to get up · ${ko[1]}s</span><small>a friend's shovel wakes you at once</small>`;
  else if (gr) el.innerHTML = `<b>BURIED ALIVE</b><span>digging your way out... ${gr}s</span>`;
}
// "Paused by ..." at the top of every screen while anyone has the menu open
let pausedShown = '';
function showPausedBy() {
  const key = hostConn || guests.size ? pausedBy.join(', ') : ''; // alone, the menu itself says it
  if (key === pausedShown) return;
  pausedShown = key;
  const el = $('pausedby');
  el.classList.toggle('show', !!key);
  el.innerHTML = key ? `<b>Paused</b> by ${escapeHtml(key)}<small>${pausedBy.length > 1 ? 'they close their menus' : 'it closes its menu'} to play on</small>` : '';
}
// The run is lost (a gate broke, or a body walked off to town): the screen, with Restart for the host.
let overShown = '';
function showOver(over) {
  const key = over ? over.join('|') : '';
  if (key === overShown) return;
  overShown = key;
  const el = $('over');
  el.classList.toggle('open', !!over);
  if (!over) return;
  const [days, buried, why] = over;
  el.innerHTML = `<div class="gq-title">Zombies in town</div>`
    + `<p>${why === 'walked' ? 'A body left outside the fence walked off to town.' : 'A gate gave way and they are out on the road.'}</p>`
    + `<div class="line"><span>Days survived</span><b>${days}</b></div><div class="line"><span>Bodies buried</span><b>${buried}</b></div>`
    + (sim ? '<button class="gq-item" id="restart">Restart</button>' : '<small>Waiting for the host to start again...</small>');
  document.exitPointerLock?.();
  const b = $('restart');
  if (b) b.addEventListener('click', restart);
}
// The last seconds before sunset: a heartbeat, lub-dub, from BEAT_FROM seconds left, quickening from a calm 70
// beats a minute to a racing 150 at sunset. The minute before that is quiet: the red sky, the blinking timer and the
// warning say it.
const BEAT_FROM = 15;
let sunsetLeft = -1, drumAcc = 0;
function sunsetDrum(dt) {
  if (sunsetLeft < 0 || sunsetLeft > BEAT_FROM) { drumAcc = 1; return; } // the first beat comes at once
  drumAcc += dt;
  const bpm = 70 + 80 * (1 - sunsetLeft / BEAT_FROM);
  if (drumAcc >= 60 / bpm) { drumAcc = 0; sfx('heartbeat'); }
}
// Hints are written by the host in keyboard terms; on a touch screen show the button names instead.
const TOUCH_WORDS = [[/Hold F/g, 'Hold WORK'], [/\bE:/g, 'GRAB:'], [/(?:wheel and E, or )?[kK]eys 1-[45] · Q to cancel/g, 'tap one · THROW to cancel'], [/Right-click to throw/g, 'THROW to throw'], [/E to pick up/g, 'Tap GRAB'], [/E to drop/g, 'GRAB to drop'], [/Click to whack/g, 'Tap GRAB to whack'],
  [/Click to drop/g, 'GRAB to drop'], [/Press R/g, 'Tap LIMP']];
const hintText = (h) => (touch.active ? TOUCH_WORDS.reduce((t, [re, w]) => t.replace(re, w), h) : h);
const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- loop ----------
let last = performance.now();
// The pause is for everyone (decided 2026-12-07): the Esc menu open on any screen, the host's or a guest's, halts the
// game for the whole crew (unless that player turned "Pause the game" off in the settings). A guest says so in its
// input (ps); the host eases the simulation to a halt and sends who paused it with every snapshot (st.pause), and
// every screen shows "Paused by ...". The network keeps running all the while: dt is real time, simDt the game's.
let timeScale = 1; // eases toward 0 while anyone has the menu open (see frame)
let pausedBy = []; // who has the game paused right now (names)
function tick(dt, simDt = dt) {
  sunsetDrum(simDt);
  if (sim) {
    if (playing) sim.setInput(myId, { ...readInput(dt) });
    bots.update(simDt);
    sim.update(simDt);
    if (sim.version !== view.version) view.setEntities(sim.describe(), sim.version);
    view.setTransforms(sim.transforms(), sim.version, true);
    netAcc += dt;
    if (netAcc >= 0.05) {
      netAcc = 0;
      const st = sim.state();
      st.pause = pausedBy;
      applyState(st);
      if (guests.size) {
        const buf = sim.transforms().buffer;
        const desc = sim.describe();
        for (const [conn, g] of guests) {
          if (!conn.open) continue;
          if (g.ver !== sim.version) { conn.send({ t: 'ents', list: desc, v: sim.version }); g.ver = sim.version; }
          conn.send({ t: 'snap', buf, v: sim.version, st });
        }
      }
    }
  } else if (hostConn && playing) {
    readInput(dt);
    input.ps = ui.open && ui.settings.pause ? 1 : 0; // my menu is open: the host pauses everyone
    inAcc += dt;
    if (inAcc >= 1 / 30) { inAcc = 0; hostConn.send({ t: 'in', ...input }); }
  }
}
// Performance meter: F3 toggles it, or open the page with ?fps or #fps. Shows real frame rate, worst frame,
// draw calls and triangles, so testers on real hardware can report numbers.
const perf = { el: null, n: 0, t0: 0, worst: 0 };
function togglePerf(on = !perf.el) {
  if (on && !perf.el) {
    perf.el = Object.assign(document.createElement('div'), { id: 'perf' });
    perf.el.style.cssText = 'position:fixed;right:max(8px,env(safe-area-inset-right,0px));bottom:max(8px,env(safe-area-inset-bottom,0px));z-index:5;'
      + 'font:12px/1.35 ui-monospace,Consolas,monospace;color:#efe6d6;background:rgba(20,15,28,.82);padding:6px 9px;border-radius:8px;pointer-events:none;white-space:pre';
    perf.el.textContent = 'measuring...';
    document.body.appendChild(perf.el);
  } else if (!on && perf.el) { perf.el.remove(); perf.el = null; }
}
if (/fps/.test(location.search + location.hash)) togglePerf(true);
// the game's own interface: the task list, the controls list, rewards and the Esc menu with its settings (ui.js)
const ui = createUI({
  setFirstPerson, isFirstPerson: () => view.firstPerson,
  setQuality: (q) => view.post?.setQuality?.(q), quality: () => view.post?.quality || 'high',
  setVolume, setMusic: (v) => setMusicVolume(v), setSens: (k) => { sensK = k; }, setInvertY: (b) => { invertY = b; },
  togglePerf: (on) => togglePerf(!!on || /fps/.test(location.search + location.hash)),
  solo: () => !hostConn && !guests.size,
  leave: () => location.reload(),
  onClose: () => {},
});
for (const [id, fn] of [['t-menu', () => ui.toggle()], ['t-note', () => { notePinned = !notePinned; lastCard = ''; }]]) {
  const b = $(id);
  if (!b) continue;
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
}
addEventListener('keydown', (e) => { if (e.code === 'F3') { e.preventDefault(); togglePerf(); } });
function measure(now, dt) {
  if (!perf.el) return;
  perf.n++;
  perf.worst = Math.max(perf.worst, dt);
  if (now - perf.t0 < 1000) return;
  const fps = (perf.n * 1000) / (now - perf.t0), r = view.renderer.info.render;
  perf.el.textContent = `${fps.toFixed(0)} fps  worst ${(perf.worst * 1000).toFixed(0)} ms\n`
    + `${r.calls} draws  ${(r.triangles / 1000).toFixed(0)}k tris\n${innerWidth}x${innerHeight} @${view.renderer.getPixelRatio()}x  post ${view.post?.quality ?? '-'}`;
  perf.n = 0; perf.t0 = now; perf.worst = 0;
}

// ---------- the workbench: a timing game (QTE) ----------
// The host says my workbench is open (me.qte); the game runs here, where the keys are, so its timing is exact.
// In the middle lies a blueprint of a coffin. Nails fly in from four sides (W from the top, A from the left, S from
// the bottom, D from the right; the arrows too, or a tap on that side): press the key as a nail crosses the ring. Every
// hit nails the next board onto the blueprint, a miss leaves a red crack; TUNING.craftHits of craftNotes builds it.
// The count goes to the host (input qk/qv).
const LANE_KEYS = [['KeyW', 'ArrowUp'], ['KeyA', 'ArrowLeft'], ['KeyS', 'ArrowDown'], ['KeyD', 'ArrowRight']];
const LANE_DIR = [[0, -1], [-1, 0], [0, 1], [1, 0]], LANE_TXT = 'WASD';
const QTE_TRAVEL = 1.5, QTE_WINDOW = 0.24, QTE_GOOD = 0.1; // seconds: a nail's flight, the window to hit it, a perfect hit
const FAX_TRAVEL = 1.7, FAX_WINDOW = 0.3, FAX_GOOD = 0.12; // the fax's beeps fall slower and forgive more
const QS = 400, QC = QS / 2, QR = 128; // the canvas, its middle, the ring the nails must be hit on
let qte = null;
window.__qte = () => qte; // scripted tests
// fax: the note's lines when the fax is being tuned ([name, outfit, charm, candles]), null at the workbench
function startQte(fax = null) {
  const t0 = performance.now() / 1000 + 1.2, notes = [], N = fax ? TUNING.faxNotes : TUNING.craftNotes, beat = fax ? TUNING.faxBeat : TUNING.craftBeat;
  const K = fax ? 3 : 4, win = fax ? FAX_WINDOW : QTE_WINDOW;
  let last = -1;
  for (let i = 0; i < N; i++) { let lane = Math.floor(Math.random() * K); if (lane === last) lane = (lane + 1 + Math.floor(Math.random() * (K - 1))) % K; last = lane; notes.push({ lane, t: t0 + i * beat, state: 0, at: 0 }); }
  qte = { fax, travel: fax ? FAX_TRAVEL : QTE_TRAVEL, win, need: fax ? TUNING.faxHits : TUNING.craftHits, n: N, notes, hits: 0, boards: [], sent: false, done: 0, flash: [0, 0, 0, 0], wrong: [0, 0, 0, 0], end: notes[notes.length - 1].t + win + 0.2 };
  const el = $('qte');
  el.innerHTML = (fax ? '<h3>THE FAX <small>press A S D (or the arrows) as each beep falls onto the print line</small></h3>' : '<h3>BUILD A COFFIN <small>press W A S D as each nail crosses the ring</small></h3>')
    + `<canvas width="${QS}" height="${QS}"></canvas>`
    + `<div class="score"><b>0</b> ${fax ? 'lines' : 'boards'} · need ${qte.need} of ${N}</div><small>${touch.active ? (fax ? 'tap the lane of the beep' : 'tap the side it comes from') + ' · THROW to stop' : 'X to stop'}</small>`;
  const cv = el.querySelector('canvas');
  cv.addEventListener('pointerdown', (ev) => { // a tap: the side of the canvas it lands on
    ev.preventDefault(); ev.stopPropagation();
    const r = cv.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width - 0.5, y = (ev.clientY - r.top) / r.height - 0.5;
    if (qte && qte.fax) { qteHit(Math.max(0, Math.min(2, Math.floor(((x + 0.5) * QS - FX.x0) / FX.lw)))); return; } // the fax: tap the lane
    qteHit(Math.abs(x) > Math.abs(y) ? (x < 0 ? 1 : 3) : (y < 0 ? 0 : 2));
  });
  el.classList.add('show');
}
function stopQte() { qte = null; $('qte').classList.remove('show'); $('qte').innerHTML = ''; }
function qteKey(code) {
  if (code === 'KeyX' || code === 'Backspace') { input.th++; stopQte(); return true; } // stop (the host closes the bench)
  const lane = (qte.fax ? FAX_KEYS : LANE_KEYS).findIndex((ks) => ks.includes(code));
  if (lane < 0) return qte.fax && LANE_KEYS.some((ks) => ks.includes(code)); // W in the fax: swallowed, no step away
  qteHit(lane);
  return true;
}
function qteHit(lane) {
  if (!qte || qte.sent) return;
  const now = performance.now() / 1000;
  let best = null;
  for (const n of qte.notes) if (n.state === 0 && Math.abs(n.t - now) < qte.win && (!best || Math.abs(n.t - now) < Math.abs(best.t - now))) best = n;
  if (best && best.lane === lane) {
    best.state = Math.abs(best.t - now) < (qte.fax ? FAX_GOOD : QTE_GOOD) ? 1 : 3; best.at = now; qte.hits++;
    qte.boards.push({ ok: true, at: now });
    qte.flash[lane] = now;
    sfx(qte.fax ? 'faxBeep' : 'bonk');
  } else {
    if (best) { best.state = 2; best.at = now; qte.boards.push({ ok: false, at: now }); }
    qte.wrong[lane] = now;
    sfx('thud');
  }
  $('qte').querySelector('.score b').textContent = qte.hits;
}
// The fax: a sheet of curling paper comes out of the machine on the left; on the right a signal strip with three lanes
// (A S D, or the arrows) where beeps fall from the top to the print line at the foot, as in a rhythm game. A key as a
// beep crosses the line prints the next line of the note (the 6 beeps are its 6 lines, top to bottom); a beep missed
// smears part of that line, on the paper here and on the card that comes out (blotSpan: the same letters).
const FAX_KEYS = [['KeyA', 'ArrowLeft'], ['KeyS', 'ArrowDown'], ['KeyD', 'ArrowRight']], FAX_TXT = 'ASD';
const FX = { x0: 250, lw: 46, top: 26, hit: 334 }; // the strip's left edge, a lane's width, where beeps appear, the print line
function faxDraw(g, now) {
  const f = qte.fax || ['?', '?', '?', '?', 0], seed = f[4] || 0;
  g.fillStyle = '#21182a'; g.fillRect(0, 0, QS, QS);
  // the machine's mouth: a brass slot the paper comes out of
  g.fillStyle = '#3b2a48'; g.fillRect(6, 0, 236, 18); g.fillStyle = '#c9a24a'; g.fillRect(14, 12, 220, 6);
  // the paper: as long as the lines printed so far, curling at its free end
  const done = qte.notes.filter((n) => n.state !== 0).length, x0 = 16, w = 216, y0 = 16, lh = 46;
  const h = 26 + Math.max(1, done) * lh + 4;
  g.save();
  g.fillStyle = '#efe6cf'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + w, y0); g.lineTo(x0 + w, y0 + h - 10); g.quadraticCurveTo(x0 + w * 0.55, y0 + h + 12, x0, y0 + h - 2); g.closePath(); g.fill();
  g.strokeStyle = '#120d1a'; g.lineWidth = 2.5; g.stroke();
  g.strokeStyle = 'rgba(120,100,80,0.18)'; g.lineWidth = 1; for (let y = y0 + 8; y < y0 + h - 6; y += 4) { g.beginPath(); g.moveTo(x0 + 3, y); g.lineTo(x0 + w - 3, y); g.stroke(); } // thermal paper streaks
  const lines = [['DELIVERY NOTE', ''], [f[0], ''], [f[1], 'Dress: '], [f[2], 'Bless: '], [f[3], 'Candles: '], ['handle with care', '']];
  qte.notes.forEach((n, k) => {
    if (n.state === 0) return;
    const y = y0 + 30 + k * lh, ink = Math.min(1, (now - n.at) / 0.25), [txt, pre] = lines[k];
    g.globalAlpha = ink; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#231d33';
    g.font = k === 1 ? 'bold italic 18px Georgia, serif' : k === 0 ? 'bold 13px Georgia, serif' : k === 5 ? 'italic 12px Georgia, serif' : '15px Georgia, serif';
    g.fillText(pre + txt, x0 + 10, y, w - 18);
    if (n.state === 2) { // lost signal: a smear over part of the line (the name, dress, charm or candles: as on the card)
      const [a, b] = k >= 1 && k <= 4 ? blotSpan(txt, seed, k - 1) : [0, txt.length];
      const px = x0 + 10 + Math.min(w - 40, g.measureText(pre + txt.slice(0, a)).width), pw = Math.min(w - 20, Math.max(18, g.measureText(txt.slice(a, b)).width));
      smear(g, px, y - 4, pw, 20, seed + k * 7);
    }
    g.globalAlpha = 1;
  });
  g.restore();
  // the signal strip: three dark lanes, a grid falling with the beeps
  const X = FX.x0, L = FX.lw, W3 = L * 3, sp = (FX.hit - FX.top) / qte.travel, span = qte.win * sp;
  g.fillStyle = '#0f1a14'; g.fillRect(X - 6, 6, W3 + 12, QS - 12);
  g.strokeStyle = '#c9a24a'; g.lineWidth = 2; g.strokeRect(X - 6, 6, W3 + 12, QS - 12);
  g.strokeStyle = 'rgba(140,220,160,0.10)'; g.lineWidth = 1;
  const off = (now * sp) % 26;
  for (let y = 8 + off; y < QS - 8; y += 26) { g.beginPath(); g.moveTo(X - 4, y); g.lineTo(X + W3 + 4, y); g.stroke(); }
  for (let r = 1; r < 3; r++) { g.beginPath(); g.moveTo(X + r * L, 8); g.lineTo(X + r * L, QS - 8); g.stroke(); }
  const live = [false, false, false], pulse = 0.5 + 0.5 * Math.sin(now * 18);
  for (const n of qte.notes) if (n.state === 0 && Math.abs(n.t - now) < qte.win) live[n.lane] = true;
  // where a beep counts: a gold band across the strip at the print line, a lane lit when a beep is in it
  g.fillStyle = 'rgba(240,200,120,0.14)'; g.fillRect(X - 4, FX.hit - span, W3 + 8, span * 2);
  for (let l = 0; l < 3; l++) if (live[l]) { g.fillStyle = `rgba(255,214,90,${0.3 + 0.2 * pulse})`; g.fillRect(X + l * L + 2, FX.hit - span, L - 4, span * 2); }
  g.fillStyle = '#c9a24a'; g.fillRect(X - 8, FX.hit - 2, W3 + 16, 4); // the print line
  // the beeps: a little burst of waveform falling down its lane
  g.save(); g.beginPath(); g.rect(X - 6, 8, W3 + 12, QS - 16); g.clip();
  for (const n of qte.notes) {
    const y = FX.hit - (n.t - now) * sp;
    if (y < -20 || (n.state !== 0 && now - n.at > 0.3)) continue;
    const x = X + n.lane * L + L / 2, hot = n.state === 0 && Math.abs(n.t - now) < qte.win;
    g.globalAlpha = n.state === 0 ? 1 : 1 - (now - n.at) / 0.3;
    const col = n.state === 1 ? '#a9e07a' : n.state === 3 ? '#e3c27a' : n.state === 2 ? '#e2584a' : hot ? '#ffd65a' : '#8fe0a8';
    g.fillStyle = 'rgba(15,26,20,0.9)'; g.strokeStyle = col; g.lineWidth = hot ? 3 : 2;
    if (hot) { g.shadowColor = '#ffd65a'; g.shadowBlur = 14; } else g.shadowBlur = 0;
    g.beginPath(); g.roundRect(x - 18, y - 11, 36, 22, 7); g.fill(); g.stroke();
    g.beginPath(); g.lineWidth = 2;
    for (let i = 0; i <= 20; i++) { const u = i / 20, env = Math.sin(u * Math.PI); g.lineTo(x - 14 + u * 28, y + Math.sin(u * Math.PI * 6 + (n.state === 2 ? now * 40 : 0)) * (hot ? 8 : 6) * env); }
    g.stroke();
  }
  g.restore(); g.globalAlpha = 1;
  // the keys under the print line
  for (let l = 0; l < 3; l++) {
    const x = X + l * L + L / 2, y = FX.hit + 30, fl = now - qte.flash[l] < 0.2, wr = now - qte.wrong[l] < 0.2, on = live[l] && !fl && !wr;
    g.save(); if (on) { g.shadowColor = '#ffd65a'; g.shadowBlur = 12 + 8 * pulse; }
    g.fillStyle = fl ? '#a9e07a' : wr ? '#e2584a' : on ? '#ffd65a' : 'rgba(18,13,26,0.9)'; g.strokeStyle = '#f0c060'; g.lineWidth = 2;
    g.beginPath(); g.roundRect(x - 17, y - 15, 34, 30, 6); g.fill(); g.stroke(); g.restore();
    g.fillStyle = fl || wr || on ? '#120d1a' : '#f0c060'; g.font = 'bold 18px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(FAX_TXT[l], x, y + 1);
  }
  g.fillStyle = 'rgba(240,200,120,0.85)'; g.font = '11px ui-monospace, monospace'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillText(`lines ${qte.hits}/${qte.need}`, 16, QS - 10);
  if (qte.sent) { // the verdict, stamped on the paper
    const okay = qte.hits >= qte.need;
    g.save(); g.translate(124, 150); g.rotate(-0.16); g.strokeStyle = okay ? '#3e8a3a' : '#c23a2e'; g.fillStyle = g.strokeStyle; g.lineWidth = 4;
    g.strokeRect(-96, -24, 192, 48); g.font = 'bold 26px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(okay ? 'RECEIVED' : 'PAPER JAM', 0, 2); g.restore();
  }
}
// the blueprint and the flying nails, drawn every frame
function qteDraw(now) {
  const cv = $('qte').querySelector('canvas');
  if (!cv) return;
  const g = cv.getContext('2d');
  if (qte.fax) { faxDraw(g, now); return; }
  // blueprint paper: deep blue, a fine grid, a pale border
  g.fillStyle = '#163a6b'; g.fillRect(0, 0, QS, QS);
  g.strokeStyle = 'rgba(190,220,255,0.12)'; g.lineWidth = 1;
  for (let k = 0; k <= QS; k += 20) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, QS); g.moveTo(0, k); g.lineTo(QS, k); g.stroke(); }
  g.strokeStyle = 'rgba(220,235,255,0.5)'; g.lineWidth = 2; g.strokeRect(6, 6, QS - 12, QS - 12);
  // the coffin: a toe-pincher outline, head up, with its boards across it
  const W = 46, Wh = 58, H = 106, sh = -54; // half widths at foot / shoulder, half height, shoulder y offset
  const outline = () => { g.beginPath(); g.moveTo(QC - 28, QC - H); g.lineTo(QC + 28, QC - H); g.lineTo(QC + Wh, QC + sh); g.lineTo(QC + W - 12, QC + H); g.lineTo(QC - W + 12, QC + H); g.lineTo(QC - Wh, QC + sh); g.closePath(); };
  const N = TUNING.craftNotes, bh = (2 * H) / N;
  g.save(); outline(); g.clip();
  qte.boards.forEach((b, k) => { // from the foot up: the latest board drops into place
    const y = QC + H - (k + 1) * bh, drop = Math.max(0, 1 - (now - b.at) / 0.18) * 30;
    if (b.ok) {
      g.fillStyle = k % 2 ? '#a8723f' : '#b98247'; g.fillRect(QC - 70, y - drop, 140, bh - 1.5);
      g.strokeStyle = 'rgba(70,40,20,0.55)'; g.lineWidth = 1; for (let q = 0; q < 3; q++) { g.beginPath(); g.moveTo(QC - 70, y - drop + 5 + q * 7); g.bezierCurveTo(QC - 20, y - drop + 3 + q * 7, QC + 20, y - drop + 8 + q * 7, QC + 70, y - drop + 5 + q * 7); g.stroke(); } // grain
      g.fillStyle = '#2a2230'; for (const sx of [-1, 1]) { g.beginPath(); g.arc(QC + sx * 34, y - drop + bh / 2, 2.6, 0, Math.PI * 2); g.fill(); } // nail heads
    } else { // a split board: a red crack where it should be
      g.strokeStyle = '#ff6a5a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(QC - 60, y + bh * 0.3); g.lineTo(QC - 20, y + bh * 0.7); g.lineTo(QC + 10, y + bh * 0.25); g.lineTo(QC + 60, y + bh * 0.65); g.stroke();
    }
  });
  g.restore();
  // the drawing's lines: the outline, the board lines still to fill, a cross on the lid, measurements
  g.strokeStyle = '#e6f2ff'; g.lineWidth = 2.5; outline(); g.stroke();
  g.setLineDash([5, 5]); g.lineWidth = 1; g.strokeStyle = 'rgba(230,242,255,0.55)';
  for (let k = qte.boards.length + 1; k < N; k++) { const y = QC + H - k * bh; g.beginPath(); g.moveTo(QC - 62, y); g.lineTo(QC + 62, y); g.stroke(); }
  g.setLineDash([]);
  g.strokeStyle = 'rgba(230,242,255,0.6)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(QC + Wh + 14, QC - H); g.lineTo(QC + Wh + 14, QC + H); g.stroke();
  for (const y of [QC - H, QC + H]) { g.beginPath(); g.moveTo(QC + Wh + 8, y); g.lineTo(QC + Wh + 20, y); g.stroke(); }
  g.fillStyle = 'rgba(230,242,255,0.75)'; g.font = '11px ui-monospace, monospace'; g.save(); g.translate(QC + Wh + 28, QC); g.rotate(Math.PI / 2); g.textAlign = 'center'; g.fillText('2.24 m', 0, 0); g.restore();
  g.textAlign = 'left'; g.fillText('COFFIN No. ' + (1 + ((Math.floor(qte.notes[0].t) % 97))), 14, 24); g.fillText(`boards ${qte.hits}/${TUNING.craftHits}`, 14, QS - 16);
  qteRing(g, now);
}
function qteRing(g, now) {
  const W = 46, Wh = 58, H = 106, N = qte.n, bh = (2 * H) / N;
  if (!qte.fax) { // the line that has to be reached: the needed boards
    const y = QC + H - TUNING.craftHits * bh; g.strokeStyle = 'rgba(240,200,120,0.85)'; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(QC - Wh - 10, y); g.lineTo(QC + Wh + 6, y); g.stroke(); g.setLineDash([]);
  }
  // the ring the nails must be hit on, with a key on each side
  g.strokeStyle = 'rgba(240,200,120,0.55)'; g.lineWidth = 2; g.beginPath(); g.arc(QC, QC, QR, 0, Math.PI * 2); g.stroke();
  // where a nail can be hit: a gold band along each path around the ring (the whole window, in pixels of flight)
  const span = QTE_WINDOW / QTE_TRAVEL * (QC + 10 - QR), live = [false, false, false, false];
  for (const n of qte.notes) if (n.state === 0 && Math.abs(n.t - now) < QTE_WINDOW) live[n.lane] = true;
  const pulse = 0.5 + 0.5 * Math.sin(now * 18);
  LANE_DIR.forEach(([dx, dy], l) => {
    const a = QR - span, b = QR + span, w = 16;
    g.fillStyle = live[l] ? `rgba(255,214,90,${0.32 + 0.2 * pulse})` : 'rgba(240,200,120,0.1)';
    if (dx) g.fillRect(QC + dx * (dx > 0 ? a : b), QC - w, b - a, 2 * w); else g.fillRect(QC - w, QC + dy * (dy > 0 ? a : b), 2 * w, b - a);
  });
  LANE_DIR.forEach(([dx, dy], l) => {
    const x = QC + dx * QR, y = QC + dy * QR, fl = now - qte.flash[l] < 0.2, wr = now - qte.wrong[l] < 0.2, on = live[l] && !fl && !wr;
    g.save();
    if (on) { g.shadowColor = '#ffd65a'; g.shadowBlur = 14 + 10 * pulse; }
    g.fillStyle = fl ? '#a9e07a' : wr ? '#e2584a' : on ? '#ffd65a' : 'rgba(18,13,26,0.85)'; g.strokeStyle = '#f0c060'; g.lineWidth = 2;
    const sz = on ? 20 : 17;
    g.beginPath(); g.roundRect(x - sz, y - sz, sz * 2, sz * 2, 6); g.fill(); g.stroke();
    g.restore();
    g.fillStyle = fl || wr || on ? '#120d1a' : '#f0c060'; g.font = `bold ${on ? 21 : 18}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(LANE_TXT[l], x, y + 1);
  });
  // the nails, flying in along their four paths from the edge to the ring
  for (const n of qte.notes) {
    const k = 1 - (n.t - now) / QTE_TRAVEL; // 0 at the edge .. 1 on the ring
    if (k < 0 || (n.state !== 0 && now - n.at > 0.25)) continue;
    const [dx, dy] = LANE_DIR[n.lane], r = QC + 10 - (QC + 10 - QR) * Math.min(1.25, k);
    const x = QC + dx * r, y = QC + dy * r;
    const hot = n.state === 0 && Math.abs(n.t - now) < QTE_WINDOW; // in the zone: hit it now
    g.save(); g.translate(x, y); g.rotate(Math.atan2(-dy, -dx));
    if (hot) { g.scale(1.3, 1.3); g.shadowColor = '#ffd65a'; g.shadowBlur = 16; }
    g.globalAlpha = n.state === 0 ? 1 : 1 - (now - n.at) / 0.25;
    g.fillStyle = n.state === 1 ? '#a9e07a' : n.state === 3 ? '#e3c27a' : n.state === 2 ? '#e2584a' : hot ? '#ffd65a' : '#d6d8e2';
    g.strokeStyle = '#120d1a'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-14, -9); g.lineTo(-10, -9); g.lineTo(-10, -3); g.lineTo(12, -2); g.lineTo(18, 0); g.lineTo(12, 2); g.lineTo(-10, 3); g.lineTo(-10, 9); g.lineTo(-14, 9); g.closePath(); g.fill(); g.stroke(); // a nail, point first
    g.restore();
  }
  g.globalAlpha = 1;
  if (qte.sent) { // the verdict, stamped on the drawing
    const okay = qte.hits >= qte.need;
    g.save(); g.translate(QC, QC + 6); g.rotate(-0.18); g.strokeStyle = okay ? '#a9e07a' : '#e2584a'; g.fillStyle = g.strokeStyle; g.lineWidth = 4;
    g.strokeRect(-104, -26, 208, 52); g.font = 'bold 28px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(okay ? (qte.fax ? 'RECEIVED' : 'APPROVED') : (qte.fax ? 'PAPER JAM' : 'BOTCHED'), 0, 2); g.restore();
  }
}
function qteFrame() {
  if (!qte) return;
  const now = performance.now() / 1000, el = $('qte');
  for (const n of qte.notes) if (n.state === 0 && now - n.t > qte.win) { n.state = 2; n.at = now; qte.boards.push({ ok: false, at: now }); }
  qteDraw(now);
  if (!qte.sent && now > qte.end) {
    qte.sent = true;
    input.qv = qte.hits; input.qm = qte.notes.reduce((m, n, i) => (i >= 1 && i <= 4 && n.state === 2 ? m | (1 << (i - 1)) : m), 0); // the lines lost (fax)
    input.qk = (input.qk || 0) + 1; // tell the host
    el.querySelector('.score').innerHTML = qte.fax ? (qte.hits >= qte.need ? '<b>Note printed!</b> It is on the desk' : `<b>${qte.hits}</b> of ${qte.need} lines: paper jam, try again`)
      : qte.hits >= qte.need ? '<b>Coffin built!</b> It goes onto the belt' : `<b>${qte.hits}</b> of ${qte.need} boards: botched, try again`;
    setTimeout(stopQte, 1400);
  }
}

function frame(now) {
  qteFrame();
  const raw = (now - last) / 1000;
  const dt = Math.min(0.05, raw);
  last = now;
  if (sim) { // the host decides: its own menu, or any guest's
    pausedBy = [];
    if (playing && ui.open && ui.settings.pause) pausedBy.push(playerName());
    for (const g of guests.values()) { const p = sim.byId(g.id); if (p && p.input && p.input.ps) pausedBy.push(p.name); }
  }
  const halt = pausedBy.length > 0;
  timeScale += ((halt ? 0 : 1) - timeScale) * Math.min(1, dt * 6);
  if (timeScale < 0.02 && halt) timeScale = 0;
  tick(dt, dt * timeScale);
  if (ready) view.frame(dt * Math.max(timeScale, 0.15), look); // nothing is drawn until warmUp has compiled the shaders: a draw would compile them on the spot
  measure(now, raw);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Browsers pause requestAnimationFrame in background tabs. If the host switches tabs the whole
// game would freeze for everyone, so a worker timer keeps the simulation ticking while hidden.
try {
  const ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' })));
  ticker.onmessage = () => {
    if (!document.hidden || !sim) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    keys.clear();
    for (let t = dt; t > 0; t -= 0.05) tick(Math.min(0.05, t));
  };
} catch { /* no worker support: the game just pauses in the background */ }

// ---------- menu ----------
try { $('name').value = localStorage.getItem('xiombard-name') || ''; } catch {}
// on a phone the game goes fullscreen and sideways on the tap that starts it (the tap is the gesture both need)
const sideways = () => { if (touch.active) goLandscape(); };
$('host').onclick = () => { sideways(); whenReady(host); };
$('join').onclick = () => { sideways(); const c = $('code').value.trim(); whenReady(() => join(c)); };
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { sideways(); const c = $('code').value.trim(); whenReady(() => join(c)); } });

// ---------- the lobby: open games in the menu, one click to join (net.js joinLobby) ----------
let hosting = null; // our room code while we host
const lobby = joinLobby(renderGames);
setTimeout(() => { if (!$('games').querySelector('button')) renderGames([]); }, 4000); // nobody announced: say so
// tell the lobby about our game: who hosts it and how many diggers are in (bots do not count)
function advertise() { if (hosting) lobby.announce({ code: hosting, name: playerName(), n: 1 + guests.size, max: 6 }); }
function renderGames(list) {
  const el = $('games');
  el.innerHTML = '';
  if (!list.length) { el.innerHTML = '<small>No open games yet. Host one, and friends will see it here.</small>'; return; }
  for (const g of list) {
    const b = document.createElement('button');
    b.innerHTML = `<b>${escapeHtml(g.name)}'s graveyard</b><span>${g.n}/${g.max} ${g.old ? '· other version' : '· Join'}</span>`;
    b.disabled = g.old || g.n >= g.max;
    if (g.old) b.title = 'They run another build of the game: everyone reload the page';
    b.onclick = () => { sideways(); whenReady(() => join(g.code)); };
    el.appendChild(b);
  }
}

// ---------- warm-up: shaders and meshes made behind a progress bar (view/warmup.js) ----------
// The menu works meanwhile: you can type your name, and Host / Join pressed early start the moment it is done.
function whenReady(fn) {
  if (ready) { fn(); return; }
  queued = fn;
  setStatus('Starting as soon as the graveyard is ready...');
}
{
  const bar = $('loadbar'), note = $('loadnote');
  warmUp(view, ({ done, total, stage }) => {
    bar.style.width = `${((100 * done) / Math.max(1, total)).toFixed(1)}%`;
    note.textContent = `${stage}... ${Math.floor((100 * done) / Math.max(1, total))}%`;
  }).catch((err) => console.error('warm-up failed, compiling on the fly instead', err)).finally(() => {
    ready = true;
    document.body.classList.add('ready');
    if (queued) { const fn = queued; queued = null; setStatus(''); fn(); }
  });
}
$('lost').onclick = () => location.reload();
// Touch controls are built wherever a screen can be touched, but shown only on phones and tablets to begin with. On a
// laptop with a touch screen the controls follow what is used: a mouse click hides them and grabs the pointer (the
// invisible touch layer would otherwise eat every click, and the mouse never locks), a touch brings them back.
if (canTouch()) {
  initTouch($('touch'), look, { grab: () => input.g++, throw: () => input.th++, flop: () => input.fl++, gun: () => input.gn++, trap: () => input.tp++ });
  setTouchMode(isTouchDevice());
  if (isTouchDevice()) view.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && touch.active) {
      setTouchMode(false);
      if (e.target.closest && e.target.closest('#touch')) e.stopPropagation(); // it was meant for the game, not the stick
      if (playing) lockPointer();
    } else if (e.pointerType === 'touch' && !touch.active) {
      setTouchMode(true);
      document.exitPointerLock?.();
    }
  }, { capture: true });
}
try { if (innerHeight < 520 && !localStorage.getItem('gq-settings') && ui.settings.help) ui.toggleHelp(); } catch { /* storage blocked */ } // short screens start uncluttered
const autoJoin = new URLSearchParams(location.search).get('join');
if (autoJoin) { $('code').value = autoJoin.toUpperCase(); $('join').textContent = 'Join friends'; $('join').focus(); }
