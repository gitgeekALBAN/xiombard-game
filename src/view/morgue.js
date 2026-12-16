import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Batch, MAT, G, M, paintBox } from './models/environment.js';
import { spec, P, paintMat, paintAttrs, glowSprites } from '../shaders/paint-env.js';
import { lampsOn, toon, LIGHTING_C, day3 } from '../shaders/toon.js';
import { part } from './models/common.js';
import { PAL } from './palette.js';
import { rng } from '../shared/rng.js';
import { MORGUE, ROAD_Z, SLOT, OUTFITS, RITES, morgueBoxes, TRAPS, FENCE_SECTIONS, FENCE_HP, fenceSectionAt } from '../shared/layout.js';
import { drawCharm } from './models/charms.js';
import { buildClerk } from './clerks.js';
import { buildGun } from './models/shovel.js';
import { TUNING } from '../shared/tuning.js';
import { buildShafts } from './shafts.js';

// The morgue and what the night does to the yard.
// The morgue's walls, floor and furniture go into the yard's static Batch (no draw calls of their own). The roof is
// a mesh of its own so it can hide while a third-person camera follows you indoors. All lettering (the two signs
// and the name tags on the board) is drawn into one canvas at runtime and shown by one mesh.

const I = new THREE.Matrix4();

// batch: the yard's static Batch. Returns { roof, setDay(k) }.
export function buildMorgue(scene, batch) {
  let boardMat = null, costumeMat = null; // the jobs board's chalk and the costumes, dimmed at night
  const Mg = MORGUE, R = rng(4711), w = batch.sub(I);
  const plaster = spec('#6a5a72', { pat: P.planks, p1: 0.3, rim: 0.8 }), floor = spec(PAL.woodLight, { pat: P.planks, p1: 0.35 });
  const cx = (Mg.x0 + Mg.x1) / 2, cz = (Mg.z0 + Mg.z1) / 2, wd = Mg.x1 - Mg.x0, dp = Mg.z1 - Mg.z0;
  // walls (the colliders' own boxes), with a slight crooked lean
  for (const b of morgueBoxes(false)) w(G.box, plaster, M(b.c, [0, 0, R.range(-0.012, 0.012)], [b.h[0] * 2, b.h[1] * 2, b.h[2] * 2]), 0.014);
  // corner posts, posts along the long walls, and a beam along their tops
  // (posts stand clear of the door and the hatch: none in an opening)
  const clear = (x, z) => !((z === Mg.z1 && x > Mg.hatch[0] - 0.3 && x < Mg.hatch[1] + 0.3) || (z === Mg.z0 && x > Mg.door[0] - 0.3 && x < Mg.door[1] + 0.3));
  for (const x of [Mg.x0, Mg.x1, -6.5, 6.5, 8.6]) for (const z of [Mg.z0, Mg.z1]) if (clear(x, z) && !(x === 8.6 && z === Mg.z0)) w(G.box, MAT.woodDark, M([x, Mg.h / 2, z], [0, 0, R.range(-0.03, 0.03)], [0.22, Mg.h + 0.1, 0.22]), 0.016);
  for (const z of [Mg.z0, Mg.z1]) w(G.box, MAT.boardDark, M([cx, Mg.h - 0.06, z], [0, 0, 0.01], [wd + 0.3, 0.14, 0.3]), 0.016);
  w(G.box, floor, M([cx, 0.012, cz], [0, 0, 0], [wd, 0.024, dp]), 0);
  // tie beams across the hall
  for (const x of [-9.8, -6.5, -3.2, 3.2, 6.5, 9.8]) w(G.box, MAT.boardDark, M([x, Mg.h - 0.2, cz], [0, 0, 0], [0.16, 0.16, dp]), 0.012);
  // door frame with a little skull over it, and a stone step
  const dc = (Mg.door[0] + Mg.door[1]) / 2, dw = Mg.door[1] - Mg.door[0];
  for (const x of Mg.door) w(G.box, MAT.board, M([x, 1.1, Mg.z0], [0, 0, 0], [0.14, 2.2, 0.3]), 0.014);
  w(G.box, MAT.board, M([dc, 2.25, Mg.z0], [0, 0, 0.03], [dw + 0.3, 0.16, 0.32]), 0.014);
  w(G.sph, MAT.skull2, M([dc, 2.45, Mg.z0 - 0.18], [0, Math.PI, 0], [0.13, 0.14, 0.07]), 0.012);
  w(G.box, MAT.stone, M([dc, 0.06, Mg.z0 - 0.45], [0, 0.03, 0], [dw, 0.12, 0.6]), 0.016);
  // hatch frame, sill and a little awning over it
  const hc = (Mg.hatch[0] + Mg.hatch[1]) / 2, hw = Mg.hatch[1] - Mg.hatch[0];
  for (const x of Mg.hatch) w(G.box, MAT.board, M([x, 1.45, Mg.z1], [0, 0, 0], [0.12, 1.2, 0.3]), 0.014);
  w(G.box, MAT.boardLight, M([hc, Mg.hatchSill, Mg.z1], [0, 0, 0], [hw + 0.2, 0.08, 0.5]), 0.014);
  w(G.box, MAT.shingle, M([hc, 2.2, Mg.z1 + 0.5], [0.45, 0, 0], [hw + 0.6, 0.06, 1.0]), 0.014);
  // warm windows
  const glass = spec(PAL.amber, { pat: P.window, p1: 0.33, p2: 0.33 });
  // a window on both faces of a wall: (x, z) on the wall's center line, (nx, nz) its outward normal
  const off = Mg.t + 0.03;
  const win = (x, z, nx, nz) => {
    const tilt = R.range(-0.06, 0.06), ry = Math.atan2(nx, nz);
    for (const s of [1, -1]) w(paintBox(0.66, 0.66, 0.07), glass, M([x + nx * off * s, 1.7, z + nz * off * s], [0, ry, tilt]), 0.012);
  };
  for (const [x, z, nx, nz] of Mg.wins) win(x, z, nx, nz); // south wall either side of the door, north wall, the office end

  // --- the stations, in the order a body goes through them ---
  const slab = spec('#9a93ad', { pat: P.stone }), cloth = spec('#d9cbb0', { pat: P.stripes, p1: 3 });
  const legs = (st, h, mat = MAT.iron, t = 0.07) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) w(G.box, mat, M([st.x + sx * (st.hx - 0.1), h / 2, st.z + sz * (st.hz - 0.08)], [0, 0, 0], [t, h, t]), 0.01);
  };
  // 1 intake: a stone slab on iron legs under the hatch
  const tb = Mg.table;
  w(G.box, slab, M([tb.x, tb.top - 0.05, tb.z], [0, 0, 0], [tb.hx * 2, 0.1, tb.hz * 2]), 0.016);
  legs(tb, tb.top - 0.1);
  // rollers across it and on through the hatch: the body rides in off the hearse (acceptBody)
  // (one solid rubber belt from the table up over the sill, with a drum at each end: thin rollers shimmered)
  {
    const rub = spec('#2b2433'), bw = tb.hx * 2 - 0.3, z0 = tb.z - tb.hz + 0.05, z1 = tb.z + tb.hz, zs = Mg.z1 + 0.3, ys = Mg.hatchSill + 0.025;
    w(G.box, rub, M([tb.x, tb.top + 0.006, (z0 + z1) / 2], [0, 0, 0], [bw, 0.024, z1 - z0]), 0.008);
    const len = Math.hypot(zs - z1, ys - tb.top), ang = Math.atan2(ys - tb.top - 0.006, zs - z1);
    w(G.box, rub, M([tb.x, (tb.top + 0.006 + ys) / 2, (z1 + zs) / 2], [-ang, 0, 0], [bw, 0.024, len]), 0.008);
    for (const z of [z0, z1]) w(G.cyl6, MAT.iron, M([tb.x, tb.top + 0.004, z], [0, 0, Math.PI / 2], [0.03, bw + 0.08, 0.03]), 0);
    // and on outside, level with the hearse's floor, right up to its side door: the bodies ride out of the dark
    const ze = ROAD_Z - 1.15;
    w(G.box, rub, M([tb.x, ys, (zs + ze) / 2], [0, 0, 0], [bw, 0.024, ze - zs]), 0.008);
    for (const sx of [-1, 1]) w(G.box, MAT.iron, M([tb.x + sx * (bw / 2 + 0.04), ys - 0.03, (zs + ze) / 2], [0, 0, 0], [0.05, 0.1, ze - zs]), 0.006); // its side rails
    for (const z of [zs + 0.1, ze - 0.12]) for (const sx of [-1, 1]) w(G.box, MAT.iron, M([tb.x + sx * (bw / 2 + 0.04), ys / 2, z], [0, 0, R.range(-0.04, 0.04)], [0.06, ys, 0.06]), 0.008); // legs
    w(G.cyl6, MAT.iron, M([tb.x, ys - 0.004, ze], [0, 0, Math.PI / 2], [0.035, bw + 0.08, 0.035]), 0); // the far drum
  }
  // 2 registry: a long clerk's counter with a panelled front; the ledger, an inkwell and a quill at the back edge
  const dk = Mg.desk;
  w(G.box, MAT.board, M([dk.x, dk.top - 0.04, dk.z], [0, 0, 0], [dk.hx * 2 + 0.1, 0.08, dk.hz * 2 + 0.08]), 0.016);
  w(paintBox(dk.hx * 2, dk.top - 0.08, 0.06), spec('#4a3550', { pat: P.door, p1: dk.hx, p2: (dk.top - 0.08) / 2 }), M([dk.x, (dk.top - 0.08) / 2, dk.z - dk.hz + 0.03]), 0.012);
  for (const sx of [-1, 1]) w(G.box, MAT.boardDark, M([dk.x + sx * (dk.hx - 0.05), (dk.top - 0.08) / 2, dk.z], [0, 0, 0], [0.08, dk.top - 0.08, dk.hz * 2]), 0.012);
  for (let i = 0; i < 3; i++) w(G.box, spec(i % 2 ? '#3d2e5a' : '#7a2e3a'), M([dk.x + dk.hx + 0.35, 0.05 + i * 0.09, dk.z], [0, 0.3 * i - 0.2, 0], [0.42, 0.08, 0.3]), 0.008); // old ledgers on the floor
  w(G.cyl6, MAT.iron, M([dk.x - dk.hx + 0.15, dk.top + 0.05, dk.z + dk.hz - 0.1], [0, 0, 0], [0.05, 0.1, 0.05]), 0.008); // inkwell
  w(G.cone4, MAT.bone, M([dk.x - dk.hx + 0.2, dk.top + 0.22, dk.z + dk.hz - 0.12], [0, 0, -0.35], [0.03, 0.32, 0.01]), 0); // quill
  // a pigeonhole cabinet for the tags on the wall behind the counter
  w(G.box, MAT.boardDark, M([dk.x, 1.75, Mg.z1 - 0.2], [0, 0, 0], [1.6, 0.7, 0.22]), 0.014);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) w(G.box, spec('#e9dcc0'), M([dk.x - 0.6 + i * 0.4, 1.6 + j * 0.3, Mg.z1 - 0.31], [0, 0, 0], [0.22, 0.12, 0.02]), 0);
  // 3 dressing: a table with a striped cloth, a tall mirror behind it, the outfits on show on the west wall
  const dr = Mg.dress;
  w(G.box, MAT.boardLight, M([dr.x, dr.top - 0.05, dr.z], [0, 0, 0], [dr.hx * 2, 0.1, dr.hz * 2]), 0.016);
  w(G.box, cloth, M([dr.x, dr.top - 0.18, dr.z - dr.hz - 0.01], [0, 0, 0], [dr.hx * 2, 0.28, 0.02]), 0);
  legs(dr, dr.top - 0.1, MAT.woodDark, 0.09);
  w(G.box, MAT.woodDark, M([dr.x, 1.55, Mg.z1 - 0.16], [0, 0, 0], [0.9, 1.5, 0.08]), 0.014);
  w(G.box, spec('#b9c4d6', { rim: 1.6 }), M([dr.x, 1.55, Mg.z1 - 0.21], [0, 0, 0], [0.72, 1.32, 0.02]), 0);
  const Rk = Mg.rack, rz = Rk.z0 + ((OUTFITS.length - 1) * Rk.dz) / 2;
  w(G.cyl6, MAT.iron, M([Rk.x + 0.2, Rk.y + 0.42, rz], [Math.PI / 2, 0, 0], [0.025, OUTFITS.length * Rk.dz + 0.3, 0.025]), 0.008);
  // The costumes on show, one per outfit, on wooden hangers along the rail, each with its name on a card: painted the
  // way the outfit looks on a body (uSuit in chars/material.js), so what hangs here is what the body will wear. One
  // canvas holds all five; each costume is a cut-out facing into the hall, spaced so none overlaps the next.
  {
    const CW = 220, CH = 470, cv = document.createElement('canvas'); cv.width = CW * OUTFITS.length; cv.height = CH;
    const g = cv.getContext('2d'), INK = '#120d1a';
    const shape = (x0, path, fill) => { g.save(); g.translate(x0, 0); g.beginPath(); path(g); g.closePath(); g.fillStyle = fill; g.fill(); g.lineWidth = 6; g.strokeStyle = INK; g.stroke(); g.restore(); };
    const clipTo = (x0, path, draw) => { g.save(); g.translate(x0, 0); g.beginPath(); path(g); g.closePath(); g.clip(); draw(); g.restore(); };
    // a shirt/jacket body with sleeves; long: down to the knees; skirt: a gown flaring to the floor
    const top = (g2, long = false) => { g2.moveTo(70, 40); g2.lineTo(150, 40); g2.lineTo(205, 70); g2.lineTo(200, 190); g2.lineTo(168, 190); g2.lineTo(165, long ? 300 : 230); g2.lineTo(55, long ? 300 : 230); g2.lineTo(52, 190); g2.lineTo(20, 190); g2.lineTo(15, 70); };
    const trousers = (g2) => { g2.moveTo(62, 228); g2.lineTo(158, 228); g2.lineTo(168, 430); g2.lineTo(118, 430); g2.lineTo(110, 300); g2.lineTo(102, 430); g2.lineTo(52, 430); };
    const gown = (g2) => { g2.moveTo(75, 40); g2.lineTo(145, 40); g2.lineTo(165, 150); g2.lineTo(210, 440); g2.lineTo(10, 440); g2.lineTo(55, 150); };
    const dot = (x, y, r, c) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = c; g.fill(); };
    OUTFITS.forEach((o, i) => {
      const x0 = i * CW;
      if (o.id === 'tux') { // black jacket with tails, a white shirt front in a V, a red bow tie, buttons
        shape(x0, (q) => { q.moveTo(95, 290); q.lineTo(60, 400); q.lineTo(108, 300); }, '#1c1822');
        shape(x0, (q) => { q.moveTo(125, 290); q.lineTo(160, 400); q.lineTo(112, 300); }, '#1c1822');
        shape(x0, (q) => top(q), '#1c1822');
        shape(x0, (q) => { q.moveTo(82, 40); q.lineTo(138, 40); q.lineTo(110, 200); }, '#f2eee6');
        shape(x0, (q) => { q.moveTo(86, 46); q.lineTo(110, 58); q.lineTo(86, 70); }, '#a01c34');
        shape(x0, (q) => { q.moveTo(134, 46); q.lineTo(110, 58); q.lineTo(134, 70); }, '#a01c34');
        for (let k = 0; k < 3; k++) dot(x0 + 110, 110 + k * 30, 6, '#120d1a');
      } else if (o.id === 'sailor') { // white blouse, a navy square collar with a white stripe, a red knot, navy trousers
        shape(x0, (q) => trousers(q), '#2c3e70');
        shape(x0, (q) => top(q), '#f2eee2');
        shape(x0, (q) => { q.moveTo(52, 40); q.lineTo(168, 40); q.lineTo(168, 95); q.lineTo(110, 150); q.lineTo(52, 95); }, '#2c3e70');
        g.strokeStyle = '#f2eee2'; g.lineWidth = 6; g.beginPath(); g.moveTo(x0 + 62, 50); g.lineTo(x0 + 62, 90); g.lineTo(x0 + 110, 136); g.lineTo(x0 + 158, 90); g.lineTo(x0 + 158, 50); g.stroke();
        shape(x0, (q) => { q.moveTo(96, 140); q.lineTo(124, 140); q.lineTo(118, 175); q.lineTo(102, 175); }, '#c8343a');
        clipTo(x0, (q) => top(q), () => { g.fillStyle = '#2c3e70'; g.fillRect(0, 205, CW, 30); });
      } else if (o.id === 'clown') { // a baggy white smock with big red, yellow and blue polka dots, a ruff, pompom buttons
        shape(x0, (q) => top(q, true), '#f4efe4');
        clipTo(x0, (q) => top(q, true), () => { const cs = ['#d8433a', '#f0c23a', '#3a6fd0']; let n = 0; for (let y = 80; y < 300; y += 46) for (let x = 10 + (y % 92 ? 23 : 0); x < 220; x += 46) dot(x, y, 13, cs[n++ % 3]); });
        shape(x0, (q) => { for (let k = 0; k <= 10; k++) { const a = Math.PI * (k / 10); q.lineTo(110 - Math.cos(a) * 70, 36 + Math.sin(a) * 26 + (k % 2) * 8); } }, '#fbf8f2');
        for (let k = 0; k < 3; k++) dot(x0 + 110, 120 + k * 55, 14, '#d8433a');
      } else if (o.id === 'gown') { // a long purple gown in folds, a lace neckline, a pale sash
        shape(x0, (q) => gown(q), '#6b3a7a');
        clipTo(x0, (q) => gown(q), () => {
          g.strokeStyle = 'rgba(30,10,40,0.45)'; g.lineWidth = 5;
          for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(110 + k * 8, 170); g.lineTo(110 + k * 30, 440); g.stroke(); }
          g.fillStyle = '#e9d9f0'; g.fillRect(0, 150, CW, 22);
        });
        for (let k = 0; k < 6; k++) dot(x0 + 80 + k * 12, 46, 7, '#efe4f4');
      } else { // pajamas: cream and blue stripes, a collar, buttons, and the trousers
        const stripes = () => { for (let x = 0; x < CW; x += 26) { g.fillStyle = '#5d6f8c'; g.fillRect(x, 0, 12, CH); } };
        shape(x0, (q) => trousers(q), '#e8e2d4'); clipTo(x0, (q) => trousers(q), stripes);
        shape(x0, (q) => top(q), '#e8e2d4'); clipTo(x0, (q) => top(q), stripes);
        shape(x0, (q) => { q.moveTo(80, 40); q.lineTo(110, 78); q.lineTo(140, 40); }, '#5d6f8c');
        for (let k = 0; k < 4; k++) dot(x0 + 110, 100 + k * 32, 6, '#f6f2e8');
        g.save(); g.translate(x0, 0); g.lineWidth = 6; g.strokeStyle = INK; g.beginPath(); top(g); g.closePath(); g.stroke(); g.restore();
      }
      // the hanger's name card at the bottom of the cell
      g.fillStyle = '#e9dcbc'; g.fillRect(x0 + 30, CH - 40, CW - 60, 34); g.strokeStyle = '#6a4a52'; g.lineWidth = 3; g.strokeRect(x0 + 30, CH - 40, CW - 60, 34);
      g.fillStyle = '#231d33'; g.font = 'bold 22px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(o.label, x0 + CW / 2, CH - 23, CW - 70);
    });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, fog: true });
    costumeMat = mat;
    const geos = [], gw = 0.4, gh = gw * CH / CW;
    OUTFITS.forEach((o, i) => {
      const z = Rk.z0 + i * Rk.dz, x = Rk.x + 0.22, topY = Rk.y + 0.36;
      // hook and wooden hanger (static)
      w(G.tube6, MAT.iron, M([x, Rk.y + 0.4, z], [0, 0, 0], [0.01, 0.08, 0.01]), 0);
      for (const sgn of [-1, 1]) w(G.box, MAT.boardLight, M([x, topY - 0.02, z + sgn * 0.09], [sgn * -0.42, 0, 0], [0.025, 0.025, 0.22]), 0.006);
      const pg = new THREE.PlaneGeometry(gw, gh);
      const uv = pg.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / OUTFITS.length);
      pg.rotateY(Math.PI / 2).translate(x, topY - gh / 2 + 0.04, z);
      geos.push(pg);
    });
    const costumes = new THREE.Mesh(mergeGeometries(geos), mat);
    costumes.name = 'costumes';
    scene.add(costumes);
  }
  // 5 the stock table against the west wall: the end of the coffin belt. Coffins built in the workshop outside ride in
  // through a slot in the wall (rubber flaps, a hood outside) on rollers across the table top.
  const sk = Mg.stock, bs = Mg.beltSlot, bw = bs.z1 - bs.z0, bc = (bs.z0 + bs.z1) / 2;
  w(G.box, MAT.woodDark, M([sk.x, sk.top - 0.06, sk.z], [0, 0, 0], [sk.hx * 2, 0.08, sk.hz * 2]), 0.016);
  legs(sk, sk.top - 0.1, MAT.woodDark, 0.1);
  w(G.box, spec('#2b2433'), M([sk.x - 0.15, sk.top - 0.008, sk.z], [0, 0, 0], [sk.hx * 2 + 0.3, 0.024, sk.hz * 2 - 0.14]), 0.008); // a rubber belt across it, out of the slot
  for (const dx of [-1, 1]) w(G.cyl6, MAT.iron, M([sk.x + dx * (sk.hx - 0.04), sk.top - 0.01, sk.z], [Math.PI / 2, 0, 0], [0.035, sk.hz * 2 - 0.06, 0.035]), 0); // its drums
  for (const sz of [-1, 1]) w(G.box, MAT.iron, M([sk.x, sk.top + 0.03, sk.z + sz * (sk.hz - 0.02)], [0, 0, 0], [sk.hx * 2, 0.08, 0.04]), 0); // side rails
  for (let i = 0; i < 7; i++) w(G.box, spec('#140f1c'), M([Mg.x0 + 0.02, (bs.y0 + bs.y1) / 2, bs.z0 + 0.21 + i * ((bw - 0.42) / 6)], [(i % 2 ? 1 : -1) * 0.04, 0, 0], [0.02, bs.y1 - bs.y0, bw / 7 - 0.02]), 0); // rubber flaps
  w(G.box, MAT.board, M([Mg.x0, bs.y1 + 0.06, bc], [0, 0, 0], [0.3, 0.12, bw + 0.3]), 0.012); // the slot's frame
  for (const z of [bs.z0, bs.z1]) w(G.box, MAT.board, M([Mg.x0, (bs.y0 + bs.y1) / 2, z], [0, 0, 0], [0.3, bs.y1 - bs.y0 + 0.1, 0.1]), 0.012);
  w(G.box, MAT.boardDark, M([Mg.x0 - Mg.t - 0.55, (bs.y1 + 0.1) / 2, bc], [0, 0, 0], [1.1, bs.y1 + 0.1, bw + 0.12]), 0.014); // the hood outside
  w(G.box, MAT.boardDark, M([Mg.x0 - Mg.t - 0.57, bs.y1 + 0.16, bc], [0, 0, -0.18], [1.25, 0.06, bw + 0.3]), 0.014); // its little roof
  // 4 the chapel: a draped bier, two tall candles at its ends, the charm board on the wall behind it
  // (the charms themselves are painted on a quad below, with the signs' material)
  const cp = Mg.chapel, rk = Mg.charmRack, cf = cp.z > (Mg.z0 + Mg.z1) / 2 ? -1 : 1; // cf: toward the hall
  w(G.box, LIGHTING_C ? MAT.boardDark : MAT.woodDark, M([cp.x, cp.top - 0.05, cp.z], [0, 0, 0], [cp.hx * 2, 0.1, cp.hz * 2]), 0.016);
  w(G.box, spec('#4a2a5a', { pat: P.stripes, p1: 3 }), M([cp.x, cp.top - 0.2, cp.z + cf * (cp.hz + 0.01)], [0, 0, 0], [cp.hx * 2, 0.3, 0.02]), 0);
  legs(cp, cp.top - 0.1, MAT.woodDark, 0.09);
  for (const sx of [-1, 1]) {
    w(G.cyl6, MAT.iron, M([cp.x + sx * (cp.hx + 0.28), 0.55, cp.z + cf * 0.1], [0, 0, 0], [0.03, 1.1, 0.03]), 0.008);
    w(G.cyl6, spec('#efe6d0'), M([cp.x + sx * (cp.hx + 0.28), 1.2, cp.z + cf * 0.1], [0, 0, 0], [0.05, 0.22, 0.05]), 0.008);
  }
  w(G.box, MAT.boardDark, M([rk.x, rk.y, rk.z + cf * 0.03], [0, 0, 0.02], [1.08, 0.38, 0.05]), 0.012);

  // the NO DELIVERY button: a striped plate on the north wall; its big red cap is a mesh of its own (setNoDelivery)
  const nb = Mg.noDelivery, wallIn = Mg.z1 - Mg.t;
  w(G.box, spec('#e0b83a', { pat: P.stripes, p1: 7 }), M([nb.x, nb.y, wallIn - 0.025], [0, 0, 0.785], [0.6, 0.6, 0.05]), 0.012);
  w(G.box, MAT.boardDark, M([nb.x, nb.y, wallIn - 0.055], [0, 0, 0], [0.5, 0.5, 0.02]), 0);

  // the two hand-in windows in the office end of the south wall: a shuttered hatch with a frame, a counter, a bell
  for (const wd of Object.values(Mg.windows)) {
    w(G.box, MAT.boardDark, M([wd.x, 1.5, Mg.z0 + Mg.t + 0.01], [0, 0, 0], [1.0, 0.9, 0.02]), 0);                       // the booth behind (the shutter slides: below)
    for (const sx of [-1, 1]) w(G.box, MAT.board, M([wd.x + sx * 0.55, 1.45, Mg.z0 + Mg.t + 0.05], [0, 0, 0], [0.1, 1.1, 0.08]), 0.01);
    w(G.box, MAT.board, M([wd.x, 2.02, Mg.z0 + Mg.t + 0.05], [0, 0, 0], [1.2, 0.1, 0.08]), 0.01);
    w(G.box, MAT.boardLight, M([wd.x, wd.top - 0.04, wd.z + 0.2], [0, 0, 0], [1.1, 0.08, 0.36]), 0.012);                // the counter
    w(G.box, MAT.boardDark, M([wd.x, (wd.top - 0.08) / 2, wd.z + 0.34], [0, 0, 0], [1.0, wd.top - 0.08, 0.06]), 0.01);
    w(G.sph, MAT.iron, M([wd.x + 0.38, wd.top + 0.05, wd.z + 0.25], [0, 0, 0], [0.07, 0.05, 0.07]), 0.008);           // the bell
  }

  // the clerk's office in the east end: crate of nails and boards, a desk with a lamp, filing cabinets, a bench
  const cr = Mg.crate;
  w(G.box, MAT.board, M([cr.x, cr.hy, cr.z], [0, 0.1, 0], [cr.hx * 2, cr.hy * 2, cr.hz * 2]), 0.016);
  for (let i = 0; i < 3; i++) w(G.box, MAT.boardLight, M([cr.x - 0.05 + i * 0.04, cr.hy * 2 + 0.04 + i * 0.05, cr.z], [0, 0.3 - i * 0.25, 0], [1.1, 0.04, 0.16]), 0.01);
  for (let i = 0; i < 7; i++) w(G.cyl6, MAT.iron, M([cr.x + 0.28 - i * 0.07, cr.hy * 2 + 0.03, cr.z + 0.22], [0, 0, 1.45], [0.012, 0.13, 0.012]), 0);
  for (const o of Mg.office) {
    const [x, y, z] = o.c, [hx, hy, hz] = o.h;
    if (o.kind === 'desk') {
      w(G.box, MAT.board, M([x, hy * 2 - 0.04, z], [0, 0, 0], [hx * 2, 0.08, hz * 2]), 0.014);
      for (const sx of [-1, 1]) w(G.box, MAT.boardDark, M([x + sx * (hx - 0.2), hy - 0.04, z], [0, 0, 0], [0.4, hy * 2 - 0.08, hz * 2 - 0.04]), 0.012);
      w(G.box, spec('#e9dcc0'), M([x - 0.2, hy * 2 + 0.01, z - 0.05], [0, 0.3, 0], [0.32, 0.01, 0.24]), 0);
      w(G.cyl6, MAT.iron, M([x + 0.55, hy * 2 + 0.12, z + 0.15], [0, 0, 0], [0.04, 0.24, 0.04]), 0);
      w(G.cone6, MAT.iron, M([x + 0.55, hy * 2 + 0.3, z + 0.15], [0, 0, 0.4], [0.14, 0.12, 0.14]), 0.008);
    } else if (o.kind === 'shelf') { // open shelves against the east wall, stocked: jars, bottles, boxes, candles, books
      const back = x + hx - 0.02, lean = R.range(-0.015, 0.015);
      w(G.box, MAT.woodDark, M([back, hy, z], [0, 0, lean], [0.04, hy * 2, hz * 2]), 0.012); // the back
      for (const sz of [-1, 1]) w(G.box, MAT.woodDark, M([x, hy, z + sz * (hz - 0.02)], [0, 0, lean], [hx * 2, hy * 2, 0.04]), 0.012); // the sides
      const levels = [0.06, 0.48, 0.9, 1.32, hy * 2 - 0.02];
      for (const y of levels) w(G.box, MAT.board, M([x, y, z], [0, 0, lean], [hx * 2, 0.04, hz * 2 - 0.04]), 0.01);
      const JAR = ['#9a3a5a', '#4f8a5a', '#d9a92e', '#5a6aa8', '#b8642e', '#7a4a8a'];
      const BOOK = ['#6a2a3a', '#2a4a5a', '#5a4a2a', '#3a2a5a', '#7a5a2a', '#2a5a3a'];
      for (let l = 0; l < 4; l++) {
        const y0 = levels[l] + 0.02;
        let zz = z - hz + 0.08;
        while (zz < z + hz - 0.1) {
          const kind = (l * 7 + Math.floor(R() * 5)) % 5, px = x - R.range(0.0, 0.08);
          if (kind === 0) { // a jar with something pickled in it, a cork lid
            const r = R.range(0.05, 0.07), h = R.range(0.12, 0.2);
            w(G.cyl6, spec(JAR[Math.floor(R() * JAR.length)], { rim: 1.2 }), M([px, y0 + h / 2, zz + r], [0, R() * 3, 0], [r, h, r]), 0.006);
            w(G.cyl6, spec('#a98a5a'), M([px, y0 + h + 0.015, zz + r], [0, 0, 0], [r * 0.8, 0.03, r * 0.8]), 0);
            zz += r * 2 + 0.03;
          } else if (kind === 1) { // a bottle with a long neck
            const r = R.range(0.035, 0.05), h = R.range(0.14, 0.22);
            const m = spec(JAR[Math.floor(R() * JAR.length)], { rim: 1.3 });
            w(G.cyl6, m, M([px, y0 + h / 2, zz + r], [0, 0, 0], [r, h, r]), 0.006);
            w(G.cyl6, m, M([px, y0 + h + 0.04, zz + r], [0, 0, 0], [r * 0.4, 0.08, r * 0.4]), 0);
            zz += r * 2 + 0.03;
          } else if (kind === 2) { // a few books, one leaning
            const n = 2 + Math.floor(R() * 3);
            for (let i = 0; i < n; i++) {
              const h = R.range(0.17, 0.26), t = R.range(0.03, 0.05), tilt = i === n - 1 ? 0.25 : R.range(-0.03, 0.03);
              w(G.box, spec(BOOK[Math.floor(R() * BOOK.length)]), M([px + 0.02, y0 + h / 2, zz + t / 2 + (tilt > 0.1 ? 0.02 : 0)], [tilt, 0, 0], [0.18, h, t]), 0.005);
              zz += t + 0.005;
            }
            zz += 0.04;
          } else if (kind === 3) { // a box with a lid
            const s3 = R.range(0.1, 0.16), h = R.range(0.08, 0.14);
            w(G.box, spec(R() < 0.5 ? '#b89a6a' : '#8a6a4a', { pat: P.planks, p1: 0.2 }), M([px, y0 + h / 2, zz + s3 / 2], [0, R.range(-0.2, 0.2), 0], [0.2, h, s3]), 0.008);
            zz += s3 + 0.04;
          } else { // candles, two or three, of different heights
            const n = 2 + Math.floor(R() * 2);
            for (let i = 0; i < n; i++) {
              const h = R.range(0.08, 0.18);
              w(G.cyl6, spec('#ece2c6'), M([px, y0 + h / 2, zz + 0.025], [0, 0, 0], [0.022, h, 0.022]), 0.004);
              w(G.cyl6, MAT.iron, M([px, y0 + h + 0.012, zz + 0.025], [0, 0, 0], [0.003, 0.025, 0.003]), 0);
              zz += 0.06;
            }
            zz += 0.03;
          }
        }
      }
      // on top: a skull and a stuffed raven-ish lump of a bird
      w(G.sph, MAT.skull2, M([x, levels[4] + 0.08, z - 0.15], [0, -Math.PI / 2, 0], [0.09, 0.1, 0.08]), 0.008);
      w(G.box, spec('#d9cbb0'), M([x, levels[4] + 0.1, z + 0.18], [0, 0.4, 0], [0.12, 0.18, 0.12]), 0.008);
    } else if (o.kind === 'slot') { // the slot machine: a plum cabinet with brass trim, its face (reels, lever) to the hall (-x)
      const plum = spec('#5a2a4a', { rim: 1.2 }), brass = spec('#c9a24a', { rim: 1.4 }), dark = spec('#1a1424');
      w(G.box, plum, M([x, 0.45, z], [0, 0, 0], [hx * 2, 0.9, hz * 2]), 0.014); // the base
      w(G.box, plum, M([x + 0.03, 1.22, z], [0, 0, -0.06], [hx * 2 - 0.06, 0.66, hz * 2 - 0.04]), 0.014); // the head, leaning back
      w(G.cyl6, plum, M([x + 0.05, 1.56, z], [Math.PI / 2, 0, 0], [0.26, hz * 2 - 0.04, 0.2]), 0.014); // the arched top
      w(G.box, brass, M([x - hx - 0.005, 0.92, z], [0, 0, 0], [0.04, 0.05, hz * 2 + 0.02]), 0.008); // the brass ledge
      w(G.box, dark, M([x - hx + 0.01, 1.17, z], [0, 0, -0.06], [0.02, 0.28, hz * 2 - 0.12]), 0); // round the reels
      w(G.box, brass, M([x - hx - 0.01, 0.42, z], [0, 0, 0], [0.08, 0.1, 0.34]), 0.008); // the coin tray
      w(G.box, dark, M([x - hx - 0.03, 0.43, z], [0, 0, 0], [0.02, 0.06, 0.28]), 0);
      w(G.box, brass, M([x - hx - 0.005, 0.72, z + 0.18], [0, 0, 0], [0.02, 0.06, 0.03]), 0); // the coin slot
      w(G.sph, MAT.skull2, M([x - 0.08, 1.88, z], [0, -Math.PI / 2, 0], [0.11, 0.12, 0.09]), 0.01); // a skull on top
      for (let i = 0; i < 7; i++) w(G.sph, spec(i % 2 ? '#ffd65a' : '#ff6a4a', { rim: 2 }), M([x - hx + 0.02, 1.5 + Math.sin(i / 6 * Math.PI) * 0.12, z - 0.24 + i * 0.08], [0, 0, 0], 0.022), 0); // bulbs
      w(G.cyl6, MAT.iron, M([x - 0.05, 1.0, z + hz + 0.03], [Math.PI / 2, 0, 0], [0.05, 0.06, 0.05]), 0.006); // the lever's hub
      for (const sz of [-1, 1]) w(G.box, plum, M([x, 0.03, z + sz * (hz - 0.06)], [0, 0, 0], [hx * 2 + 0.06, 0.06, 0.1]), 0.008); // feet
    } else if (o.kind === 'shredder') { // the paper shredder by the fax: a plum bin, an iron head with a slot on top, strips
      const plum = spec('#4a3258', { rim: 1.1 }), iron = MAT.iron, brass = spec('#c9a24a', { rim: 1.4 }), dark = spec('#120e18'), paper = spec('#ece2c6');
      w(G.box, plum, M([x, 0.25, z], [0, 0.04, -0.02], [0.38, 0.5, 0.3]), 0.012); // the bin, a little crooked
      w(G.box, brass, M([x, 0.03, z], [0, 0.04, 0], [0.41, 0.04, 0.33]), 0.006); // its foot band
      w(G.box, dark, M([x, 0.27, z - 0.152], [0, 0.04, 0], [0.24, 0.28, 0.01]), 0); // the window in front...
      for (let i = 0; i < 7; i++) w(G.box, paper, M([x - 0.1 + i * 0.033, 0.2 + (i % 3) * 0.03, z - 0.154], [0, 0, (i % 2 ? 0.25 : -0.2)], [0.012, 0.22, 0.006]), 0); // ...full of strips
      w(G.box, iron, M([x, 0.57, z], [0, 0.04, 0], [0.42, 0.14, 0.33]), 0.01); // the cutting head
      w(G.box, dark, M([x, 0.642, z], [0, 0.04, 0], [0.3, 0.008, 0.03]), 0); // the slot the notes go in
      w(G.box, brass, M([x, 0.645, z + 0.06], [0, 0.04, 0], [0.34, 0.012, 0.02]), 0); // a brass lip behind it
      for (let i = 0; i < 3; i++) w(G.box, paper, M([x - 0.06 + i * 0.05, 0.665, z + (i - 1) * 0.004], [0.05 * i, 0, 0.1 - i * 0.1], [0.012, 0.05, 0.004]), 0); // strips sticking up
      w(G.sph, spec('#6ad26a', { rim: 2 }), M([x + 0.15, 0.6, z - 0.168], [0, 0, 0], 0.018), 0); // the green lamp
      w(G.cyl6, brass, M([x - 0.14, 0.58, z - 0.17], [Math.PI / 2, 0, 0], [0.025, 0.02, 0.025]), 0); // the switch
    } else if (o.kind === 'sack') { // a fat burlap sack, tied at the neck with a rope, a little slumped, coins peeking out
      const burlap = spec('#b8965f', { rim: 0.8 }), rope = spec('#e2cc94'), gold = spec('#f0c060', { rim: 1.6 });
      w(G.sph, burlap, M([x, 0.24, z], [0, 0.4, 0.06], [0.26, 0.25, 0.23]), 0.014);
      w(G.cone6, burlap, M([x + 0.01, 0.54, z], [0, 0.2, 0.08], [0.1, 0.16, 0.1]), 0.01); // the gathered neck
      w(G.cyl6, rope, M([x + 0.01, 0.5, z], [0, 0, 0.08], [0.085, 0.035, 0.085]), 0.006); // the rope round it
      w(G.cone6, burlap, M([x + 0.03, 0.66, z], [Math.PI, 0.5, 0.3], [0.13, 0.09, 0.13]), 0.01); // the open frilled top
      for (let i = 0; i < 3; i++) w(G.cyl6, gold, M([x + 0.02 + i * 0.03, 0.7 + i * 0.012, z - 0.03 + i * 0.03], [0.5 + i * 0.4, i, 0.3], [0.045, 0.01, 0.045]), 0.004); // coins on top
    } else if (o.kind === 'counter') { // the mummy's counter: planks, a brass rail, a little bell, ammo boxes on top
      w(G.box, MAT.board, M([x, hy * 2 - 0.03, z], [0, 0, 0], [hx * 2 + 0.06, 0.06, hz * 2 + 0.04]), 0.012);
      w(G.box, MAT.boardDark, M([x, hy - 0.03, z], [0, 0, R.range(-0.01, 0.01)], [hx * 2, hy * 2 - 0.06, hz * 2]), 0.012);
      for (let i = 0; i < 4; i++) w(G.box, MAT.board, M([x - hx - 0.005, 0.15 + i * 0.22, z], [0, 0, R.range(-0.03, 0.03)], [0.02, 0.06, hz * 2 - 0.06]), 0);
      w(G.sph, MAT.iron, M([x - 0.05, hy * 2 + 0.04, z + hz - 0.12], [0, 0, 0], [0.06, 0.045, 0.06]), 0.006); // the bell
      for (let i = 0; i < 3; i++) w(G.box, spec(i ? '#6a7a3a' : '#8a3a2a'), M([x + 0.02, hy * 2 + 0.05 + (i === 2 ? 0.1 : 0), z - hz + 0.15 + (i === 2 ? 0.06 : i * 0.13)], [0, 0.2 * i, 0], [0.16, 0.1, 0.12]), 0.006); // bullets
    } else {
      w(G.box, MAT.board, M([x, hy * 2 - 0.04, z], [0, 0, 0], [hx * 2, 0.08, hz * 2]), 0.012);
      for (const sx of [-1, 1]) w(G.box, MAT.boardDark, M([x + sx * (hx - 0.12), hy - 0.04, z], [0, 0, 0], [0.08, hy * 2 - 0.08, hz * 2]), 0.01);
    }
  }
  // hanging lamps along the hall
  for (const [lx, lz] of Mg.lamps) {
    w(G.cyl6, MAT.iron, M([lx, Mg.h - 0.3, lz], [0, 0, 0], [0.012, 0.6, 0.012]), 0);
    w(G.cone6, MAT.iron, M([lx, Mg.h - 0.62, lz], [0, 0, 0], [0.2, 0.14, 0.2]), 0.01);
    w(G.sph, MAT.glass, M([lx, Mg.h - 0.72, lz], [0, 0, 0], 0.09), 0.01);
  }

  // roof: two crooked shingle slopes, a ridge beam, gable ends and two chimneys
  const roofB = new Batch(), rw = roofB.sub(I);
  for (const sz of [-1, 1]) rw(G.box, MAT.shingle, M([cx, Mg.h + 0.62, cz + sz * dp * 0.26], [sz * 0.4, 0, 0.006], [wd + 0.8, 0.12, dp * 0.62]), 0.016);
  rw(G.box, MAT.boardDark, M([cx, Mg.h + 1.2, cz], [Math.PI / 4, 0, 0.004], [wd + 0.9, 0.16, 0.16]), 0.016);
  for (const x of [Mg.x0, Mg.x1]) rw(G.box, plaster, M([x, Mg.h + 0.5, cz], [0, 0, 0], [0.1, 1.0, dp * 0.95]), 0.014);
  for (const x of [Mg.x1 - 2.4, Mg.x0 + 3.2]) rw(G.box, spec('#5a4a62', { pat: P.stone }), M([x, Mg.h + 1.1, cz + 1.0], [0, 0.1, 0.06], [0.45, 1.3, 0.45]), 0.016);
  const roof = new THREE.Group();
  roof.name = 'morgue-roof';
  roofB.build(roof);
  scene.add(roof);

  // lettering: one canvas, one sign per 128-pixel row: the two outside, then one over each station inside
  const SIGNS = [['MORGUE', 64], ['DELIVERIES', 60], ['INTAKE', 60], ['REGISTRY', 58], ['DRESSING', 58], ['COFFINS', 58], ['OFFICE', 60], ['CHAPEL', 60], ['LOST & FOUND', 52], ['POLICE!', 62], ['NO DELIVERY', 50]];
  const CW = 512, CH = 128 * SIGNS.length, canvas = document.createElement('canvas');
  canvas.width = CW; canvas.height = CH;
  const g = canvas.getContext('2d'), tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const quads = [];
  const quad = (px, py, pw, ph, wm, hm, m) => {
    const q = new THREE.PlaneGeometry(wm, hm), uv = q.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (px + uv.getX(i) * pw) / CW, 1 - (py + (1 - uv.getY(i)) * ph) / CH);
    quads.push(q.applyMatrix4(m));
  };
  SIGNS.forEach(([text, font], i) => {
    const py = i * 128;
    g.fillStyle = '#2a2236'; g.fillRect(0, py, CW, 128);
    g.strokeStyle = '#6a4a52'; g.lineWidth = 10; g.strokeRect(5, py + 5, CW - 10, 118);
    g.fillStyle = '#f0c060'; g.font = `bold ${font}px Georgia, serif`; g.textAlign = 'center'; g.fillText(text, CW / 2, py + 64 + font * 0.34, CW - 40);
  });
  const signAt = (i, wm, m) => quad(0, i * 128, CW, 128, wm, wm / 4, m);
  signAt(0, 1.68, M([dc, 2.68, Mg.z0 - 0.2], [0, Math.PI, 0.04]));
  signAt(1, 2.1, M([hc, 2.5, Mg.z1 + 0.2], [0, 0, 0.04]));
  // inside: on the north wall over the stations (facing into the hall), COFFINS over the belt on the west wall
  const north = (x, tilt) => M([x, 2.45, Mg.z1 - 0.2], [0, Math.PI, tilt]);
  signAt(2, 1.2, north(Mg.table.x, 0.03));
  signAt(3, 1.2, north(Mg.desk.x, -0.04));
  signAt(4, 1.2, north(Mg.dress.x, 0.05));
  signAt(5, 1.3, M([Mg.x0 + 0.2, 2.45, bc], [0, Math.PI / 2, -0.03])); // over the coffin belt
  signAt(6, 1.1, north(Mg.office[0].c[0], -0.02));
  signAt(7, 1.2, north(Mg.chapel.x, -0.04)); // on the north wall over the bier, facing into the hall
  signAt(8, 1.3, M([Mg.windows.lost.x, 2.4, Mg.z0 + 0.2], [0, 0, 0.03]));
  signAt(9, 1.2, M([Mg.windows.police.x, 2.4, Mg.z0 + 0.2], [0, 0, -0.03]));
  signAt(10, 1.2, M([Mg.noDelivery.x, Mg.noDelivery.y + 0.62, Mg.z1 - 0.2], [0, Math.PI, 0.03]));
  const textMat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, fog: true });
  const textMesh = new THREE.Mesh(mergeGeometries(quads), textMat);
  textMesh.name = 'morgue-text';
  scene.add(textMesh);

  const glow = glowSprites('#ffc070', Mg.lamps.length);
  for (const [lx, lz] of Mg.lamps) glow.add(new THREE.Vector3(lx, Mg.h - 0.72, lz), 2.2, 0.75);
  glow.mesh.visible = false;
  scene.add(glow.mesh);

  // the hatch counter: a square plate beside the DELIVERIES sign outside and the INTAKE sign inside, with the number
  // of bodies still waiting in the hearse (a dash while it is away). Same material settings as the signs, so it draws
  // with their shader. Repainted only when the number changes.
  const cc = document.createElement('canvas');
  cc.width = cc.height = 128;
  const cg = cc.getContext('2d'), ctex = new THREE.CanvasTexture(cc);
  ctex.colorSpace = THREE.SRGBColorSpace;
  const countMat = new THREE.MeshBasicMaterial({ map: ctex, alphaTest: 0.5, fog: true });
  const paintCount = (text) => {
    cg.fillStyle = '#2a2236'; cg.fillRect(0, 0, 128, 128);
    cg.strokeStyle = '#6a4a52'; cg.lineWidth = 10; cg.strokeRect(5, 5, 118, 118);
    cg.fillStyle = '#f0c060'; cg.textAlign = 'center';
    cg.font = 'bold 78px Georgia, serif'; cg.fillText(text, 64, 84);
    cg.font = 'bold 15px Georgia, serif'; cg.fillText('IN THE HEARSE', 64, 112);
    ctex.needsUpdate = true;
  };
  paintCount('-');
  // the charms on their board in the chapel: four discs painted on one strip, same material settings as the signs
  {
    const rc = document.createElement('canvas');
    rc.width = 512; rc.height = 128;
    const rg = rc.getContext('2d');
    RITES.forEach((r, i) => {
      const cx = 64 + i * 128;
      rg.fillStyle = '#efe6d0'; rg.beginPath(); rg.arc(cx, 64, 54, 0, Math.PI * 2); rg.fill();
      rg.strokeStyle = '#7a5f4a'; rg.lineWidth = 7; rg.beginPath(); rg.arc(cx, 64, 50, 0, Math.PI * 2); rg.stroke();
      drawCharm(rg, r.id, cx, 66, 78);
    });
    const rt = new THREE.CanvasTexture(rc);
    rt.colorSpace = THREE.SRGBColorSpace;
    const rack = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.25), new THREE.MeshBasicMaterial({ map: rt, alphaTest: 0.5, fog: true }));
    const cf2 = Mg.charmRack.z > (Mg.z0 + Mg.z1) / 2 ? -1 : 1;
    rack.position.set(Mg.charmRack.x, Mg.charmRack.y, Mg.charmRack.z + cf2 * 0.065);
    if (cf2 < 0) rack.rotation.y = Math.PI; // on the north wall: facing into the hall
    rack.name = 'charm-rack';
    scene.add(rack);
  }
  // The hand-in windows (see ringBell in game.js): a plank shutter that rolls up once the clerk has come, and behind it
  // a "portal" into their office (a swirl painted by portalMaterial: violet and teal for Lost & Found, flashing red and
  // blue for the police) with the clerk standing at the counter: one of our own kind, dressed for the job (clerks.js).
  // Beside each window a little card counts down: until it opens after the bell, until it shuts, or says ring / night.
  const slats = toon('#6a4a3a', { mottle: 0.6, color2: '#55392c', stripes: 9, axis: 0, stripeDuty: 0.2 });
  const card = () => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 176;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    let shown = '';
    return {
      mat: new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, fog: true }),
      paint(top, big) {
        const key = top + '|' + big;
        if (key === shown) return;
        shown = key;
        const g = c.getContext('2d');
        g.fillStyle = '#e9dcbc'; g.fillRect(0, 0, 256, 176);
        g.strokeStyle = '#6a4a52'; g.lineWidth = 10; g.strokeRect(5, 5, 246, 166);
        g.fillStyle = '#231d33'; g.textAlign = 'center';
        g.font = 'bold 22px Georgia, serif'; g.fillText(top, 128, big ? 50 : 96, 226);
        if (big) { g.font = 'bold 84px Georgia, serif'; g.fillText(big, 128, 148); }
        tex.needsUpdate = true;
      },
    };
  };
  const windows = Object.entries(Mg.windows).map(([k, wd]) => {
    const police = k === 'police';
    const portal = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.79), portalMaterial(police));
    portal.position.set(wd.x, 1.5, Mg.z0 + Mg.t + 0.022);
    const clerk = buildClerk(k, scene, wd.x, Mg.z0 + 0.04, 1.6); // back against the wall: feet behind the counter's front
    const shutter = part(new THREE.BoxGeometry(0.98, 0.88, 0.03), slats, { outline: 0.008 });
    shutter.position.set(wd.x, 1.5, Mg.z0 + Mg.t + 0.05);
    const cd = card(), plate = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.275), cd.mat);
    plate.position.set(wd.x - 0.9, 1.62, Mg.z0 + Mg.t + 0.03); // clear of the window's frame
    cd.paint('RING THE BELL', '');
    portal.name = shutter.name = plate.name = `window-${k}`;
    scene.add(portal, shutter, plate);
    return { k, portal, clerk, shutter, card: cd, open: 0, state: 0, mood: -1 };
  });
  // The office's two odd corners. The slot machine (south-east): three reels behind glass, painted into a canvas (the
  // symbols of SLOT), spinning while the host says so and stopping one after another on the drawn result; a lever that
  // dips when pulled. The mummy's shop (north-east): the mummy behind the counter (a clerk-style character wound in
  // bandages, clerks.js), the pistol and the tommy gun hung on the wall behind, and a sign over both corners.
  const office = (() => {
    const S = Mg.slot, SH = Mg.shop, sl = Mg.office.find((o) => o.kind === 'slot');
    const rc = document.createElement('canvas'); rc.width = 384; rc.height = 128;
    const rtex = new THREE.CanvasTexture(rc); rtex.colorSpace = THREE.SRGBColorSpace;
    const reels = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.21), new THREE.MeshBasicMaterial({ map: rtex, fog: true }));
    reels.position.set(sl.c[0] - sl.h[0] - 0.005, 1.17, S.z); reels.rotation.set(0, -Math.PI / 2, 0.06);
    reels.name = 'slot-reels';
    const lever = new THREE.Group();
    lever.add(part(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 6), toon('#9a98a8'), { pos: [0, 0.21, 0], outline: 0.006 }));
    lever.add(part(new THREE.SphereGeometry(0.06, 10, 8), toon('#c23a2e'), { pos: [0, 0.44, 0], outline: 0.008 }));
    lever.position.set(sl.c[0] - 0.05, 1.0, S.z + sl.h[2] + 0.08);
    lever.name = 'slot-lever';
    // the guns on show on the wall behind the mummy
    const wall = [1, 2].map((k, i) => {
      const g = buildGun(k);
      g.scale.setScalar(1.3);
      g.position.set(Mg.x1 - Mg.t - 0.05, 1.75 + i * 0.32, SH.z - 0.15);
      g.rotation.set(0, Math.PI / 2, -Math.PI / 2); // barrel along +z, top to the hall
      g.name = 'shop-gun';
      return g;
    });
    // a sign: one canvas, two planks
    const sc = document.createElement('canvas'); sc.width = 512; sc.height = 256;
    const sg = sc.getContext('2d');
    [['GUNS & GOODS', '#e9dcbc'], ['LUCKY SKULL', '#ffd65a']].forEach(([t, col], i) => {
      sg.fillStyle = i ? '#3b1a2e' : '#3a2a20'; sg.fillRect(0, i * 128, 512, 128);
      sg.strokeStyle = '#c9a24a'; sg.lineWidth = 8; sg.strokeRect(6, i * 128 + 6, 500, 116);
      sg.fillStyle = col; sg.font = 'bold 64px Georgia, serif'; sg.textAlign = 'center'; sg.textBaseline = 'middle'; sg.fillText(t, 256, i * 128 + 68, 470);
    });
    const stex = new THREE.CanvasTexture(sc); stex.colorSpace = THREE.SRGBColorSpace;
    const signMat = new THREE.MeshBasicMaterial({ map: stex, fog: true });
    const sign = (i, pos) => {
      const g = new THREE.PlaneGeometry(0.9, 0.225), uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setY(k, uv.getY(k) * 0.5 + (i ? 0 : 0.5));
      const m = new THREE.Mesh(g, signMat); m.position.set(...pos); m.rotation.y = -Math.PI / 2; m.name = 'office-sign'; return m;
    };
    const signs = [sign(0, [Mg.x1 - Mg.t - 0.02, 2.45, SH.z - 0.1]), sign(1, [Mg.x1 - Mg.t - 0.02, 2.3, S.z])];
    // the coin sack beside the machine: a tag on its rope says how many coins the crew has, and loose coins lie spilled
    // round it, more of them the more there are (none when the sack is empty)
    const sk = Mg.office.find((o) => o.kind === 'sack');
    const tc = document.createElement('canvas'); tc.width = 128; tc.height = 96;
    const ttex = new THREE.CanvasTexture(tc); ttex.colorSpace = THREE.SRGBColorSpace;
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.165), new THREE.MeshBasicMaterial({ map: ttex, fog: true, side: THREE.DoubleSide }));
    tag.position.set(sk.c[0] - 0.26, 0.4, sk.c[2] - 0.06); tag.rotation.set(0, -Math.PI / 2 + 0.35, -0.12);
    tag.name = 'coin-tag';
    const coinGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.012, 12), coinMat = toon('#ffd65a');
    const loose = Array.from({ length: 10 }, (_, i) => {
      const a = 1.6 + i * 0.55, r = 0.3 + (i % 3) * 0.07;
      const c = new THREE.Mesh(coinGeo, coinMat);
      c.position.set(sk.c[0] + Math.cos(a) * r, 0.03 + (i % 4 === 3 ? 0.008 : 0), sk.c[2] + Math.sin(a) * r);
      c.rotation.set((i % 5) * 0.08, i, (i % 3) * 0.1);
      c.visible = false; c.name = 'coin';
      scene.add(c);
      return c;
    });
    let coinsShown = -1;
    const paintCoins = (n) => {
      if (n === coinsShown) return;
      coinsShown = n;
      const g = tc.getContext('2d');
      g.fillStyle = '#e9dcbc'; g.fillRect(0, 0, 128, 96); g.strokeStyle = '#6a4a52'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 90);
      g.fillStyle = '#231d33'; g.textAlign = 'center'; g.font = 'bold 20px Georgia, serif'; g.fillText('COINS', 64, 30);
      g.font = 'bold 46px Georgia, serif'; g.fillText(String(n), 64, 80);
      ttex.needsUpdate = true;
      loose.forEach((c, i) => { c.visible = i < Math.min(loose.length, n); });
    };
    paintCoins(0);
    scene.add(reels, lever, ...wall, ...signs, tag);
    const mummy = buildClerk('mummy', scene, SH.x, SH.z, 1.75, -Math.PI / 2);
    mummy.setMood(0);
    // the reels: SLOT's symbols, drawn simply in a cell each
    const sym = (g, id, cx, cy, r) => {
      g.save(); g.translate(cx, cy); g.lineWidth = 4; g.strokeStyle = '#120d1a';
      const blob = (col, f) => { g.fillStyle = col; g.beginPath(); f(); g.fill(); g.stroke(); };
      if (id === 'skull') { blob('#efe6cf', () => g.arc(0, -4, r * 0.7, 0, Math.PI * 2)); g.fillStyle = '#120d1a'; for (const s of [-1, 1]) { g.beginPath(); g.arc(s * r * 0.28, -6, r * 0.17, 0, Math.PI * 2); g.fill(); } g.fillRect(-r * 0.3, r * 0.45, r * 0.6, 6); }
      else if (id === 'coin') { blob('#f0c060', () => g.arc(0, 0, r * 0.75, 0, Math.PI * 2)); g.fillStyle = '#7a5a1a'; g.font = `bold ${r}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', 0, 2); }
      else if (id === 'bag') { blob('#b8863a', () => { g.moveTo(-r * 0.7, r * 0.7); g.quadraticCurveTo(-r * 0.9, -r * 0.2, -r * 0.25, -r * 0.45); g.lineTo(r * 0.25, -r * 0.45); g.quadraticCurveTo(r * 0.9, -r * 0.2, r * 0.7, r * 0.7); g.closePath(); }); g.fillStyle = '#ffd65a'; g.font = `bold ${r * 0.8}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$$', 0, r * 0.2); }
      else if (id === 'croc') { blob('#5f8a3a', () => g.ellipse(0, 4, r * 0.9, r * 0.35, 0, 0, Math.PI * 2)); g.fillStyle = '#efe6cf'; for (let i = -3; i <= 3; i++) g.fillRect(i * 8 - 2, -4, 4, 6); g.fillStyle = '#120d1a'; g.beginPath(); g.arc(r * 0.45, -4, 4, 0, Math.PI * 2); g.fill(); }
      else if (id === 'boot') blob('#8a4f2e', () => { g.moveTo(-r * 0.4, -r * 0.7); g.lineTo(r * 0.1, -r * 0.7); g.lineTo(r * 0.1, r * 0.2); g.lineTo(r * 0.8, r * 0.3); g.lineTo(r * 0.8, r * 0.7); g.lineTo(-r * 0.4, r * 0.7); g.closePath(); });
      else if (id === 'shovel') { g.rotate(0.6); blob('#8a5f3e', () => g.rect(-4, -r * 0.9, 8, r * 1.1)); blob('#a3a6b4', () => { g.moveTo(-r * 0.35, r * 0.15); g.lineTo(r * 0.35, r * 0.15); g.lineTo(r * 0.25, r * 0.8); g.lineTo(0, r * 0.95); g.lineTo(-r * 0.25, r * 0.8); g.closePath(); }); }
      else if (id === 'gate') { for (let i = -2; i <= 2; i++) blob('#8a6a4a', () => g.rect(i * r * 0.32 - 5, -r * 0.7, 10, r * 1.4)); blob('#5b5868', () => g.rect(-r * 0.85, -r * 0.2, r * 1.7, 8)); }
      else if (id === 'crate') { blob('#b89a6a', () => g.rect(-r * 0.7, -r * 0.6, r * 1.4, r * 1.2)); g.beginPath(); g.moveTo(-r * 0.7, -r * 0.6); g.lineTo(r * 0.7, r * 0.6); g.stroke(); }
      else if (id === 'bullet') for (const s of [-1, 0, 1]) { blob('#c9a24a', () => g.rect(s * r * 0.45 - 7, -r * 0.2, 14, r * 0.8)); blob('#9a6a3a', () => { g.moveTo(s * r * 0.45 - 7, -r * 0.2); g.quadraticCurveTo(s * r * 0.45, -r * 0.9, s * r * 0.45 + 7, -r * 0.2); g.closePath(); }); }
      g.restore();
    };
    const STOP = [0.9, 1.4, 1.9]; // seconds after the pull each reel stops (TUNING.slotSpin is 2.4)
    let st = [99, 0, 1, 2, -1], recv = 0, drawn = '', leverT = 9;
    const paint = (et) => {
      const g = rc.getContext('2d');
      g.fillStyle = '#f3ead2'; g.fillRect(0, 0, 384, 128);
      for (let i = 0; i < 3; i++) {
        const cx = 64 + i * 128, spin = et < STOP[i];
        g.save(); g.beginPath(); g.rect(i * 128 + 4, 4, 120, 120); g.clip();
        if (spin) { // a blur of symbols rolling down
          const off = (et * 9 + i * 0.37) % 1;
          for (let k = -1; k <= 1; k++) { g.globalAlpha = 0.55; sym(g, SLOT[(Math.floor(et * 9) + k + i * 3 + 90) % SLOT.length].id, cx, 64 + (k + off) * 110, 40); }
          g.globalAlpha = 1;
        } else sym(g, SLOT[st[1 + i]].id, cx, 64, 44);
        g.restore();
        g.strokeStyle = '#3a2a20'; g.lineWidth = 6; g.strokeRect(i * 128 + 3, 3, 122, 122);
      }
      const won = et >= STOP[2] && st[4] > 0;
      if (won) { g.strokeStyle = Math.floor(et * 6) % 2 ? '#ffd65a' : '#ff6a4a'; g.lineWidth = 10; g.strokeRect(5, 5, 374, 118); }
      rtex.needsUpdate = true;
    };
    paint(99);
    return {
      coins(n) { paintCoins(n | 0); },
      set(slot) { if (!slot) return; if (slot[0] < st[0] - 0.5) leverT = 0; st = slot; recv = performance.now() / 1000; },
      update(dt, time) {
        const et = st[0] + (performance.now() / 1000 - recv), key = et < STOP[2] + 2.5 ? Math.floor(et * 30) : 'still' + st.join();
        if (key !== drawn) { drawn = key; paint(et); }
        leverT += dt;
        const pull = leverT < 0.5 ? Math.sin(Math.min(1, leverT / 0.5) * Math.PI) : 0;
        lever.rotation.z = pull * 1.1; // dips toward the hall
        mummy.update(dt, time, 1);
      },
    };
  })();
  // The old fax on the clerk's desk, a crooked plum box on little brass feet: a rotary dial and a handset on its cradle
  // on top, a paper roll at the back feeding into it, a brass gramophone horn curling up behind (it shrieks when a note
  // comes in), a slot in the front and a wire tray the note creeps out onto (printOut in the sim), a red lamp.
  {
    const F = Mg.fax, body = spec('#3b2a48', { rim: 1.1 }), brass = spec('#c9a24a', { rim: 1.4 }), ivory = spec('#ece2c6'), dark = spec('#1a1424');
    const fx = (x, y, z, rot, sc, mat, geo = G.box, o = 0.01) => w(geo, mat, M([F.x + x, F.y + y, F.z + z], rot, sc), o);
    const lean = 0.035;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) fx(sx * 0.2, 0.025, sz * 0.12, [0, 0, 0], 0.03, brass, G.sph, 0); // feet
    fx(0, 0.045, 0, [0, 0, lean], [0.52, 0.03, 0.36], brass, G.box, 0.008); // the brass band at the foot
    fx(0, 0.175, 0, [0, 0, lean], [0.5, 0.24, 0.34], body, G.box, 0.014); // the body
    fx(-0.005, 0.315, 0.01, [-0.18, 0, lean], [0.48, 0.05, 0.36], body, G.box, 0.012); // the lid, sloping to the front
    fx(0, 0.12, -0.172, [0, 0, lean], [0.38, 0.03, 0.012], dark, G.box, 0); // the slot the note comes out of
    fx(0, 0.006, -0.3, [0, 0, 0], [0.38, 0.012, 0.26], brass, G.box, 0.006); // the tray on the desk
    fx(0, 0.025, -0.425, [0, 0, 0], [0.38, 0.04, 0.012], brass, G.box, 0); // its lip
    fx(-0.13, 0.35, -0.05, [-0.18, 0, 0], [0.075, 0.016, 0.075], brass, G.cyl6, 0.006); // the dial
    fx(-0.13, 0.36, -0.05, [-0.18, 0, 0], [0.028, 0.016, 0.028], dark, G.cyl6, 0);
    for (const x of [0.04, 0.2]) fx(x, 0.375, 0.03, [0, 0, 0], [0.012, 0.07, 0.012], brass, G.cyl6, 0); // the cradle's forks
    fx(0.12, 0.415, 0.03, [0, 0, 0.04], [0.27, 0.04, 0.055], dark, G.box, 0.008); // the handset
    for (const x of [0, 0.24]) fx(x, 0.4, 0.03, [0, 0, 0], [0.045, 0.035, 0.045], dark, G.cyl6, 0.006);
    fx(0, 0.31, 0.225, [0, 0, Math.PI / 2], [0.065, 0.4, 0.065], ivory, G.cyl6, 0.008); // the paper roll at the back
    for (const sx of [-1, 1]) fx(sx * 0.215, 0.26, 0.21, [0, 0, 0], [0.025, 0.13, 0.03], brass, G.box, 0); // its brackets
    fx(0, 0.35, 0.165, [-0.75, 0, 0], [0.34, 0.006, 0.11], ivory, G.box, 0); // the paper feeding in
    fx(-0.2, 0.44, 0.14, [0.1, 0, 0], [0.022, 0.21, 0.022], brass, G.cyl6, 0); // the horn's neck, up from the lid
    fx(-0.2, 0.62, 0.105, [Math.PI - 0.5, 0, 0], [0.13, 0.2, 0.13], brass, G.cone6, 0.01); // its bell, open to the clerk
    fx(-0.2, 0.7115, 0.0552, [Math.PI - 0.5, 0, 0], [0.105, 0.006, 0.105], dark, G.cyl6, 0); // the dark mouth, inside a brass rim
    fx(0.19, 0.33, -0.12, [0, 0, 0], 0.025, spec('#e2584a', { rim: 2 }), G.sph, 0); // the red lamp
    fx(0.27, 0.18, 0, [0, 0, Math.PI / 2], [0.03, 0.05, 0.03], brass, G.cyl6, 0); // a crank on the side
    fx(0.3, 0.13, 0, [0, 0, 0], [0.02, 0.11, 0.02], brass, G.box, 0);
  }
  // The jobs board: a school chalkboard on the south wall beside the door, the day's jobs written in chalk (drawn into a
  // canvas at runtime, with a little jitter and smudge so it reads as chalk), in a wooden frame with a chalk tray.
  {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 560;
    const g = c.getContext('2d'), R2 = rng(808);
    g.fillStyle = '#23402f'; g.fillRect(0, 0, 1024, 560);
    for (let i = 0; i < 40; i++) { // old wiped-off chalk
      g.fillStyle = `rgba(230,235,220,${0.03 + R2() * 0.04})`;
      g.beginPath(); g.ellipse(R2() * 1024, R2() * 560, 60 + R2() * 160, 18 + R2() * 40, R2() * 3, 0, Math.PI * 2); g.fill();
    }
    const chalk = (text, x, y, size, col = '#eeeee4') => {
      g.font = `${size}px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive`;
      for (let k = 0; k < 3; k++) { g.fillStyle = col; g.globalAlpha = 0.45; g.fillText(text, x + (R2() - 0.5) * 2.5, y + (R2() - 0.5) * 2.5); }
      g.globalAlpha = 1;
    };
    chalk("TODAY'S JOBS", 330, 82, 64, '#f2e6a0');
    g.strokeStyle = 'rgba(242,230,160,0.7)'; g.lineWidth = 4; g.beginPath(); g.moveTo(320, 98); g.lineTo(720, 94); g.stroke();
    [['1.', 'Take them in · fax their note'], ['2.', 'Register  ·  Dress  ·  Bless'], ['3.', 'Build a coffin (the workshop, south-west)'],
      ['4.', 'Into the coffin  ·  lid  ·  nails'], ['5.', 'Dig  ·  Bury  ·  Light the candles']]
      .forEach(([n, t], i) => { chalk(n, 70, 170 + i * 76, 44, '#f6b8b8'); chalk(t, 130, 170 + i * 76, 44); });
    chalk('Guard the gates at night!', 540, 535, 34, '#bfe6ff');
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const bx = 1.9, by = 1.62, bz = Mg.z0 + Mg.t + 0.025, bw = 2.3, bh = bw * 560 / 1024;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshBasicMaterial({ map: tex, fog: true }));
    board.position.set(bx, by, bz);
    board.name = 'jobs-board';
    scene.add(board);
    boardMat = board.material;
    // the frame and the chalk tray (static, in the yard's batch)
    for (const [x, y, sx, sy] of [[bx, by + bh / 2 + 0.04, bw + 0.16, 0.08], [bx, by - bh / 2 - 0.04, bw + 0.16, 0.08], [bx - bw / 2 - 0.04, by, 0.08, bh], [bx + bw / 2 + 0.04, by, 0.08, bh]])
      w(G.box, MAT.board, M([x, y, bz - 0.005], [0, 0, 0], [sx, sy, 0.05]), 0.01);
    w(G.box, MAT.boardDark, M([bx, by - bh / 2 - 0.1, bz + 0.05], [0, 0, 0], [bw * 0.9, 0.04, 0.1]), 0.008);
    w(G.box, spec('#f2f0e6'), M([bx + 0.5, by - bh / 2 - 0.065, bz + 0.05], [0, 0.4, 0], [0.09, 0.025, 0.025]), 0); // a stick of chalk
  }
  // the button's cap: pushed in and gone dark red while today's deliveries are off
  const capOn = toon('#7a1e1a', { mottle: 0.3 }), capOff = toon('#e0402e', { mottle: 0.3, rim: 1.3 });
  const cap = part(new THREE.CylinderGeometry(0.17, 0.2, 0.12, 20).rotateX(Math.PI / 2), capOff, { outline: 0.012 });
  const capZ = Mg.z1 - Mg.t - 0.12;
  cap.position.set(Mg.noDelivery.x, Mg.noDelivery.y, capZ);
  cap.name = 'no-delivery-button';
  scene.add(cap);
  const plate = new THREE.PlaneGeometry(0.5, 0.5);
  const counters = [
    M([hc + 1.35, 2.5, Mg.z1 + 0.2], [0, 0, -0.05]),               // outside, right of DELIVERIES
    M([Mg.table.x + 0.95, 2.45, Mg.z1 - 0.2], [0, Math.PI, 0.05]),   // inside, right of INTAKE
  ].map((m) => { const c = new THREE.Mesh(plate, countMat); c.applyMatrix4(m); c.name = 'hatch-counter'; scene.add(c); return c; });
  let shown = null;
  const shafts = buildShafts(scene); // the sun's and the moon's beams in the hall's air

  return {
    roof,
    setDay(k) {
      shafts.setDay(k);
      glow.mesh.visible = lampsOn(k) > 0;
      if (LIGHTING_C) for (let i = 0; i < glow.count; i++) glow.set(i, day3(0.75, 0.75, 0.40, k), day3(1, 1, 0.65, k));
      textMat.color.setScalar(0.5 + 0.5 * k); // the paper is not a lamp: dimmer at night
      if (boardMat) boardMat.color.setScalar(0.42 + 0.48 * k); // the board too (chalk catches the lamplight)
      if (costumeMat) costumeMat.color.setScalar(0.45 + 0.5 * k);
      countMat.color.copy(textMat.color);
    },
    // n bodies in the hearse; parked: it is waiting at the hatch (away and empty shows a dash)
    setWaiting(n, parked) {
      const text = n || parked ? String(n) : '-';
      if (text !== shown) { shown = text; paintCount(text); }
    },
    counters,
    setNoDelivery(on) { cap.material = on ? capOn : capOff; cap.position.z = capZ + (on ? 0.05 : 0); },
    // from the host's state: win = { lost: [0 shut | 1 bell rung | 2 open | 3 night, clerk 0 waiting | 1 pleased | 2 cross,
    // seconds to go], police: [...] }
    setWindows(win) {
      if (!win) return;
      for (const w of windows) {
        const [s, m, left] = win[w.k] || [0, 0, 0];
        w.state = s;
        if (m !== w.mood) { w.mood = m; w.clerk.setMood(m); }
        if (s === 3) w.card.paint('CLOSED TILL DAWN', '');
        else if (s === 1) w.card.paint('OPENS IN', String(left));
        else if (s === 2) w.card.paint('OPEN · CLOSES IN', String(left));
        else w.card.paint('RING THE BELL', '');
      }
    },
    // per frame: the shutter rolls up when open (and rattles while the clerk is on the way), the clerk steps up to the
    // counter, the portal swirls
    setSlot(slot, coins) { office.set(slot); office.coins(coins); },
    updateWindows(dt, time) {
      shafts.update(time);
      office.update(dt, time);
      for (const w of windows) {
        w.open += ((w.state === 2 ? 1 : 0) - w.open) * Math.min(1, dt * 3);
        const rattle = w.state === 1 ? Math.sin(time * 40) * 0.006 : 0;
        w.shutter.position.y = 1.5 + w.open * 0.86 + rattle;
        w.portal.material.uniforms.uT.value = time;
        w.portal.visible = w.open > 0.02;
        w.clerk.update(dt, time, Math.max(0, (w.open - 0.4) / 0.6)); // hidden while the shutter is down
      }
    },

  };
}

// Bear traps (armed / sprung / broken) and the fence as the night left it.
// fence: { bars: { mesh, mats }, rails: { mesh, mats } } from buildWorld (instanced; mats are the intact matrices).
// Returns { set(state) } fed with the host's state every snapshot.
export function buildYardDamage(scene, fence) {
  const teeth = spec('#b8b3c4');
  // one geometry per trap state, drawn instanced: three draw calls for all the traps
  const looks = ['armed', 'sprung', 'broken'].map((kind, ki) => {
    const b = new Batch(), w = b.sub(I), R = rng(500 + ki);
    w(G.cyl6, MAT.iron, M([0, 0.03, 0], [kind === 'broken' ? 0.25 : 0, 0, 0], [0.24, 0.05, 0.24]), 0);
    for (const side of [-1, 1]) for (let i = 0; i < 7; i++) {
      if (kind === 'broken' && i % 2) continue; // half the jaw is gone
      const a = (i / 6) * Math.PI, r = 0.3, sprung = kind === 'sprung';
      const pos = sprung ? [Math.cos(a) * r, 0.05 + Math.sin(a) * r, side * 0.02] : [Math.cos(a) * r, 0.06, side * Math.sin(a) * r];
      if (kind === 'broken') { pos[0] += R.range(-0.25, 0.25); pos[2] += R.range(-0.25, 0.25); }
      w(G.box, MAT.iron, M(pos, sprung ? [0, 0, a + Math.PI / 2] : [0, -side * a, 0], [0.03, 0.03, 0.09]), 0);
      if (i % 2 === 0) w(G.cone4, teeth, M([pos[0], pos[1] + (sprung ? 0 : 0.05), pos[2] - (sprung ? 0 : side * 0.03)], sprung ? [0, 0, a + Math.PI] : [0, 0, 0], [0.02, 0.06, 0.02]), 0);
    }
    const m = new THREE.InstancedMesh(mergeGeometries(b.geos), paintMat(), TRAPS.length + TUNING.maxSnares); // the yard's and the bought ones
    m.count = 0;
    m.frustumCulled = false;
    m.name = 'traps-' + kind;
    scene.add(m);
    return m;
  });
  const trapAt = TRAPS.map(([x, z], i) => M([x, 0, z], [0, rng(900 + i)() * 6.3, 0]));
  let trapKey = '', fenceKey = '';
  const snareAt = new THREE.Matrix4();

  const section = (m) => fenceSectionAt(m.elements[12], m.elements[14]);
  const bars = fence.bars.mats.map((base) => ({ base, sec: section(base) }));
  const rails = fence.rails.mats.map((base) => ({ base, sec: section(base) }));
  const tmp = new THREE.Matrix4(), tilt = new THREE.Matrix4(), none = new THREE.Matrix4().makeScale(0, 0, 0);

  return {
    set(st) {
      const tk = (st.traps || []).join(',') + '|' + (st.snares || []).map((v) => v.join(':')).join(',');
      if (tk !== trapKey) {
        trapKey = tk;
        const n = [0, 0, 0];
        (st.traps || []).forEach((v, i) => { // v = snaps left * 2 + armed
          const k = v >> 1 <= 0 ? 2 : v & 1 ? 0 : 1;
          if (trapAt[i]) looks[k].setMatrixAt(n[k]++, trapAt[i]);
        });
        (st.snares || []).forEach(([x, z, hp, held], i) => { // bought traps: open, or shut on a zombie; nearly broken ones look it
          const k = hp <= 3 ? 2 : held ? 1 : 0;
          if (n[k] < looks[k].instanceMatrix.count) looks[k].setMatrixAt(n[k]++, snareAt.makeRotationY(i * 2.39).setPosition(x, 0, z));
        });
        looks.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; });
      }
      const fk = (st.fence || []).join(',');
      if (!st.fence || fk === fenceKey) return;
      fenceKey = fk;
      // a worn section leans, the more the worse it is; a broken one lies flat, pushed in
      bars.forEach((p, i) => {
        const hp = p.sec >= 0 ? st.fence[p.sec] : FENCE_HP;
        if (hp >= FENCE_HP) tmp.copy(p.base);
        else {
          const f = FENCE_SECTIONS[p.sec], inward = -(Math.sign(f.at) || 1), jit = Math.sin(i * 12.9898) ** 2;
          const lean = inward * (hp <= 0 ? 1.42 + 0.12 * jit : (1 - hp / FENCE_HP) * 0.55 * jit);
          if (f.axis === 'z') tilt.makeRotationX(lean); else tilt.makeRotationZ(-lean);
          tmp.copy(p.base).multiply(tilt);
        }
        fence.bars.mesh.setMatrixAt(i, tmp);
      });
      rails.forEach((p, i) => fence.rails.mesh.setMatrixAt(i, p.sec >= 0 && st.fence[p.sec] <= 0 ? none : p.base));
      fence.bars.mesh.instanceMatrix.needsUpdate = true;
      fence.rails.mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// instanced rails for the fence (dark iron, no hull): returns the mesh for the given matrices
export function railMesh(mats) {
  const m = new THREE.InstancedMesh(paintAttrs(G.box.toNonIndexed(), MAT.iron), paintMat(), mats.length);
  mats.forEach((mat, i) => m.setMatrixAt(i, mat));
  m.frustumCulled = false;
  return m;
}

// The view through an open hand-in window: a swirling "portal" into the clerk's own office. Lost & Found swirls violet
// and teal with drifting sparkles; the police flash red and blue. One small ShaderMaterial (compiled in warmup.js).
export function portalMaterial(police) {
  return new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uPolice: { value: police ? 1 : 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uT, uPolice; varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * vec2(2.3, 2.0);
        float r = length(p), a = atan(p.y, p.x);
        float s = 0.5 + 0.5 * sin(a * 3.0 + r * 9.0 - uT * 2.6);
        vec3 c1 = mix(vec3(0.42, 0.22, 0.62), vec3(0.85, 0.15, 0.2), uPolice);
        vec3 c2 = mix(vec3(0.2, 0.62, 0.66), vec3(0.15, 0.3, 0.9), uPolice);
        if (uPolice > 0.5 && fract(uT * 1.3) > 0.5) { vec3 k = c1; c1 = c2; c2 = k; } // the lights on a police car
        vec3 col = mix(c1, c2, s) * (0.35 + 0.9 * smoothstep(1.4, 0.1, r));
        vec2 g = floor(p * 18.0 + vec2(uT * 2.0, -uT));
        float spark = step(0.97, fract(sin(dot(g, vec2(12.9898, 78.233))) * 43758.5453));
        col += spark * vec3(0.9, 0.85, 0.6) * (1.0 - uPolice * 0.5);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
