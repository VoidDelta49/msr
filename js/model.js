import { createBikeParts } from './bike-parts.js';
// Bike 3D models. Each builder fills the same handles (B.rearH, B.swing, B.steer, B.slider, B.thrG, levers,
// B.rider, B.cam, B.exh) and sets B.G, the geometry the animation in main.js reads.
// The wheel atlas also carries a helical alpha mask for eight-sided shock sleeves (palette mode 4).
// Front of the bike is -z; ct coordinates are ground-relative at static sag.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as skelClone } from 'three/addons/utils/SkeletonUtils.js';
import { attribute, uniformArray, uniform, texture, uv, vec2, vec3, float, step, select, instancedBufferAttribute, smoothstep, positionLocal } from 'three/tsl';
import { PI } from './util.js';
import { scene, std, sun, head } from './renderer.js';
import { Q, cfg } from './config.js';
import * as T from './tex.js';
import { mkTex } from './tex.js';
import { cluTex } from './hud.js';
import { buildMdl } from './mdl.js';
import { probeLit } from './probefig.js';
import { prof, JACKET, JEAN, HELM, VISOR, SHOE, GLOVE, TORSO_PTS, humanGeo, bakeFigure, riderPal, optMask } from './figure.js';

// MP = painted panels (white in the paint colour + the livery texture), MK = glossy black panels (the real bikes are two-tone)
const MP = std(0xffffff, .36, .2), MK = std(0x15161a, .34, .3), MB = std(0x141518, .6, .2), MR = std(0x0d0d0d, .95), MC = std(0xd5dae0, .22, 1), ME = std(0x2a2c30, .45, .6),
  MS = std(0x1b1b1b, .85), MG = std(0x2b2e33, .8), MRd = std(0x223344, .7), MTail = std(0x330000, .4, 0, 0xff1a1a), MHead = std(0xfff8e0, .2, 0, 0xfff4d0),
  MAmb = std(0x3a2400, .4, 0, 0xff9a1a);
MAmb.emissiveIntensity = .4; // 11.99: turn signals are amber lenses, not lamps that burn all the time
// Carbon fiber: one 2x2 twill canvas texture shared by every carbon part. Fenders (MF) and wheel spokes (MW) have their own
// materials so each garage option can switch just its parts; MCF is plain carbon (fenders, wheels, muffler cover).
const MF = std(0x15161a, .34, .3), MW = std(0x50545b, .4, .6);
const CF = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const h = (x + y) % 4 < 2, gr = h ? g.createLinearGradient(0, y * 8, 0, y * 8 + 8) : g.createLinearGradient(x * 8, 0, x * 8 + 8, 0);
    gr.addColorStop(0, h ? '#5a5a5a' : '#262626'); gr.addColorStop(.5, h ? '#c4c4c4' : '#6a6a6a'); gr.addColorStop(1, h ? '#5a5a5a' : '#262626');
    g.fillStyle = gr; g.fillRect(x * 8, y * 8, 8, 8);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
})();
const MCF = new THREE.MeshStandardMaterial({ color: 0x8a9099, map: CF, roughness: .22, metalness: .1 });
// switch a material between its stock look and carbon (needsUpdate only when the map changes: that recompiles the shader).
// MP's stock map is the livery (paint colour baked in), so its colour stays white.
function carbon(m, on, col, tint) {
  const want = on ? CF : (m.userData.base || null);
  if (m.map !== want) { if (!!m.map !== !!want) m.needsUpdate = true; m.map = want; }
  if (on) { m.color.set(tint ? col : 0x8a9099); if (tint) m.color.lerp(MCF.color, .25); m.roughness = .22; m.metalness = .1; m.userData.cc = 1; }
  else { m.color.set(m.userData.base ? 0xffffff : col); m.roughness = m.userData.r; m.metalness = m.userData.mt; m.userData.cc = m.userData.cc0 || 0; }
}
for (const m of [MP, MF, MW, MK]) m.userData = { r: m.roughness, mt: m.metalness };
// Clearcoat (11.98 PBR): real bike paint is a coloured base under a clear lacquer, so it carries two highlights: a soft
// one from the base (metal flake: some metalness, mid roughness) and a sharp, colourless mirror of the sky on top. Carbon
// is always lacquered. userData.cc = coat strength (0..1), ccr = coat roughness; cc0 = the stock value carbon() returns to.
// Read by writePal() into the palette (PB.z / PB.w), drawn by palMat() (MeshPhysical on Medium / High, ignored on Low).
const coat = (m, cc, ccr = .06) => { m.userData.cc = m.userData.cc0 = cc; m.userData.ccr = ccr; return m; };
coat(MP, 1); coat(MK, 1, .05); coat(MF, .8); coat(MW, 0); MCF.userData = { cc: 1, cc0: 1, ccr: .05 };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), cyl = (a, b, h, s = 8) => new THREE.CylinderGeometry(a, b, h, s);
function mk(geo, m, par, x, y, z, rx = 0, ry = 0, rz = 0) { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; par.add(o); return o; }
// prof(): low-poly panels from a side profile, extruded (figure.js, shared with the people)
// fender: annulus sector around the axle (angles from +z = rear, PI/2 = top, PI = front), width w
function arc(r1, r2, a0, a1, w, seg = 5) {
  const s = new THREE.Shape(); s.absarc(0, 0, r2, a0, a1, false); s.absarc(0, 0, r1, a1, a0, true);
  const d = w - .012, g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: .006, bevelSize: .006, bevelSegments: 1, curveSegments: seg });
  return g.rotateY(-PI / 2).translate(d / 2, 0, 0);
}
// scale a centred profile's width along z (and optionally y): stops [[z, s], ...] ascending. Fairings narrow to the
// nose and the tail to its tip; ys makes a panel narrower at the bottom or top (a V-shaped nose, a tucked belly pan)
const lerpSt = (st, v) => { if (v <= st[0][0]) return st[0][1]; for (let k = 1; k < st.length; k++) if (v <= st[k][0]) { const [a0, s0] = st[k - 1], [a1, s1] = st[k]; return s0 + (s1 - s0) * (v - a0) / (a1 - a0); } return st[st.length - 1][1]; };
function taper(g, zs, ys) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (zs ? lerpSt(zs, p.getZ(i)) : 1) * (ys ? lerpSt(ys, p.getY(i)) : 1));
  g.computeVertexNormals(); return g;
}
// cylinder from point a to point b ([x, y, z]), for pipes and rails
const UP = new THREE.Vector3(0, 1, 0);
// a rear shock's damper rod: hangs on the rear hub, so it rides up into the shock body (which stays on the chassis) as the wheel rises
function rod(a, b, r, m) { const p = B.rearH.position, la = [a[0] - p.x, a[1] - p.y, a[2] - p.z], lb = [b[0] - p.x, b[1] - p.y, b[2] - p.z], o = tube(la, lb, r, m, B.rearH); (B.shk ||= []).push(o); (B.rods ||= []).push([la, lb]); return o; }
// garage Shock springs (sp.sprC): a coil over each shock, hung on the hub with the rod (so it rides up with the wheel). la / lb = the rod's ends
// in rear-hub space; the coil runs from just above the lower eye to under the top mount, around the shock body
const MSpr = std(0x28282b, .35, .4);
function coil(la, lb) {
  const a = new THREE.Vector3(...la), d = new THREE.Vector3(...lb).sub(a), L = d.length();
  // Unwrap seven turns on an open sleeve. The diagonal repeats one pitch across its seam.
  const tile = wheelTile('spring', 1, c => {
    c.lineWidth = .115; c.strokeStyle = '#fff'; c.beginPath();
    for (let n = 0; n <= 7; n++) { const y = 1 - n * 2 / 7; c.moveTo(-1, y); c.lineTo(1, y - 2 / 7); }
    c.stroke();
  });
  const geo = new THREE.CylinderGeometry(.038, .038, L * .62, 8, 1, true);
  tileUV(geo, tile, 1); a.addScaledVector(d, .39);
  const o = mk(geo, MSpr, B.rearH, a.x, a.y, a.z); o.quaternion.setFromUnitVectors(UP, d.normalize()); B.shk.push(o);
}
function tube(a, b, r, m, par, seg = 6) {
  const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), L = D.length(), o = mk(cyl(r, r, L, seg), m, par, 0, 0, 0);
  o.position.copy(A).addScaledVector(D, .5); o.quaternion.setFromUnitVectors(UP, D.normalize()); return o;
}
// Steering parts are drawn in bike (ct) coordinates and converted into the tilted steering frame, so profiles can be
// laid out against the side view. T0 = steering-head pivot (z, y), R = rake.
let T0 = [0, 0], RK = 0;
const toSt = (z, y) => { const dz = z - T0[0], dy = y - T0[1], c = Math.cos(RK), s = Math.sin(RK); return [-dy * s + dz * c, dy * c + dz * s]; };
const profSt = (pts, w, b, seg) => prof(pts.map(p => p.length === 4 ? [...toSt(p[0], p[1]), ...toSt(p[2], p[3])] : toSt(p[0], p[1])), w, b, seg);
function mkSt(geo, m, x, z, y, rx = 0, ry = 0, rz = 0) { const [lz, ly] = toSt(z, y); return mk(geo, m, B.steer, x, ly, lz, rx - RK, ry, rz); }
// Garage shape options, set by buildModel() from the spec and read by the wheel builders, controls() and fit(): tyre section
// height x / width x / knobs / sidewall band, rim design, disc kind, wheel LEDs, mirror kind. Their own materials (palette
// entries, so a colour change never rebuilds): sidewall band, brake caliper, levers, grips, top box, LED strips, aux lamps.
const TY = { t: 1, w: 1, k: 0, s: 0, rd: 0, dk: 0, led: 0, mir: 0 };
const MSide = std(0xf1f1ec, .75), MCal = std(0x15161a, .34, .3), MLev = std(0xd5dae0, .22, 1), MGrip = std(0x0d0d0d, .95), MBox = std(0x17181b, .5, .1), MBoxC = std(0x1faa55, .7),
  MRefl = std(0x8a0d0d, .3, .2), MGlow = std(0x0c0c0c, .4, 0, 0xffffff), MWLed = std(0x0c0c0c, .4, 0, 0xffffff), MAux = std(0x202020, .2, 0, 0xffffff);
/* ---------- flat wheel faces ---------- */
// N64 trick: spokes, rim lip, hub, pinstripes and brake discs are NOT geometry. Each wheel gets one flat plane per side (and one
// per disc / drum) with a cut-out texture, so a wheel is a tyre torus + 4-8 triangles instead of ~700. All faces share one atlas
// (WTX, 128 px tiles, drawn lazily and cached by design). The texture holds no colours, only which part a pixel belongs to:
// R = wheel colour (palette entry 0 = MW: paint scheme colour or carbon), G = pinstripe (entry 1 = MRS), B = chrome / alloy
// (entry 2 = MC), black = dark parts, alpha = silhouette. The palette shader (palMat) turns that into colours and discards the
// transparent pixels (maskNode), so the garage's wheel colour / rim tape / carbon options still work and the faces batch into
// the one skinned bike mesh: no extra draw calls.
const WTS = 128, WTW = 16, WTH = 8, WTC = document.createElement('canvas'), MWF = std(0xffffff, .5, .3), WT = new Map();
WTC.width = WTS * WTW; WTC.height = WTS * WTH;
const WTG = WTC.getContext('2d'), WTX = new THREE.CanvasTexture(WTC); WTX.anisotropy = 4;
const WCOL = { R: '#f00', G: '#0f0', B: '#00f', K: '#000' };
// tile for a design: draw(g, k) paints in metres around the tile centre (k = px per metre); cached by key
function wheelTile(key, S, draw) {
  let i = WT.get(key); if (i === undefined) {
    i = Math.min(WT.size, WTW * WTH - 1); WT.set(key, i);
    const x = (i % WTW) * WTS, y = (i / WTW | 0) * WTS, k = WTS / (2 * S);
    WTG.save(); WTG.beginPath(); WTG.rect(x, y, WTS, WTS); WTG.clip(); WTG.clearRect(x, y, WTS, WTS); WTG.translate(x + WTS / 2, y + WTS / 2); WTG.scale(k, k);
    draw(WTG, k); WTG.restore(); WTX.needsUpdate = true;
  }
  return i;
}
// plane of half-size S facing +x (s = 1) or -x (s = -1), UVs on tile i
function wheelPlane(g, S, s, x, tile) {
  const geo = new THREE.PlaneGeometry(2 * S, 2 * S).rotateY(s * PI / 2);
  tileUV(geo, tile);
  return mk(geo, MWF, g, x, 0, 0);
}
function tileUV(geo, tile, inset = 0) {
  const uv = geo.attributes.uv, x = (tile % WTW) * WTS + inset, y = (tile / WTW | 0) * WTS + inset, size = WTS - 2 * inset;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * size) / WTC.width, 1 - (y + (1 - uv.getY(i)) * size) / WTC.height);
}
const wring = (g, r, hw) => { g.lineWidth = 2 * hw; g.beginPath(); g.arc(0, 0, r, 0, 2 * PI); g.stroke(); };
const wdisc = (g, r, c) => { g.fillStyle = WCOL[c]; g.beginPath(); g.arc(0, 0, r, 0, 2 * PI); g.fill(); };
// sp: rim (rim lip radius), lip (its half width), n/w/to (spoke count, width m, twin-pair offset rad or 0), r0/r1 (spoke radii), sc (spoke colour channel),
// hub / hc (hub radius + channel), sx (x of the pinstripes) with sr/sw (their radius, half width), plates [[x, r, kind]] ('disc' = brake disc, 'drum' = alloy drum)
// Garage: f = how much the tyre option grew / shrank the rim opening (the face plane is scaled, the tile is not redrawn), TY.rd swaps
// the spokes for an aftermarket design (RIMS, drawn once on a reference wheel and scaled to fit), TY.dk a wave / oversize disc,
// TY.led two LED rings at the rim.
const RIMS = [null, { n: 6, w: .026, to: 0 }, { n: 5, w: .015, to: .17 }, { n: 10, w: .011, to: 0 }, { n: 3, w: .06, to: 0 }, { n: 7, w: .013, y: .11, to: .21 }, { n: 18, w: .0055, to: 0, sc: 'B', hc: 'B', hub: .04 },
  { n: 8, w: .009, to: 0, hub: .04 }, { n: 9, w: .02, to: 0, tb: .5, hub: .055 }, { n: 4, w: .075, to: 0, hub: .07, r1: .19 }]; // 7 racing 8-spoke, 8 turbine (tb = blade sweep, rad), 9 dish 4-spoke
function wheelFaces(g, sp, f = 1) {
  const D = RIMS[TY.rd], rim0 = sp.rim; let pk = f;
  if (D) { pk = f * rim0 / .2; sp = { ...sp, rim: .2, lip: .013, y: 0, r0: .04, r1: .2, sc: 'R', hub: .048, hc: 'R', sr: sp.sr && .198, ...D }; }
  const S = sp.rim + .02;
  if (TY.led) for (const s of [-1, 1]) mk(new THREE.TorusGeometry(rim0 * f - .004, .006, 4, 28), MWLed, g, s * .03, 0, 0, 0, PI / 2);
  for (const s of [-1, 1]) {
    const st = (sp.sx || []).some(x => Math.sign(x) === s), key = JSON.stringify(['f', S, sp.lip, sp.n, sp.w, sp.to, sp.y || 0, sp.tb || 0, sp.r0, sp.r1, sp.sc, sp.hub, sp.hc, st ? [sp.sr, sp.sw] : 0]);
    wheelPlane(g, S, s, s * .016, wheelTile(key, S, (c, k) => {
      c.fillStyle = WCOL[sp.sc]; const w = Math.max(sp.w, 2.2 / k);
      if (sp.y) { // Y spokes: a stem from the hub to radius y, splitting into two arms that reach the rim 2 * to apart
        c.strokeStyle = WCOL[sp.sc]; c.lineWidth = w; c.lineCap = 'round';
        for (let i = 0; i < sp.n; i++) { const a = i * 2 * PI / sp.n, P = (r, d) => [Math.sin(a + d) * r, -Math.cos(a + d) * r];
          c.beginPath(); c.moveTo(...P(sp.r0, 0)); c.lineTo(...P(sp.y, 0)); c.lineTo(...P(sp.r1, -sp.to)); c.moveTo(...P(sp.y, 0)); c.lineTo(...P(sp.r1, sp.to)); c.stroke(); }
      } else if (sp.sc === 'B' && !sp.to) { // tangent-laced wire wheels: paired spokes leave each hub flange in opposite directions
        c.strokeStyle = WCOL.B; c.lineWidth = 1.25 / k;
        for (let i = 0; i < sp.n; i++) {
          const a = i * 2 * PI / sp.n; c.save(); c.rotate(a); c.beginPath();
          for (const side of [-1, 1]) { c.moveTo(side * sp.r0 * .8, -sp.r0 * .6); c.lineTo(-side * sp.r1 * .08, -sp.r1); }
          c.stroke(); c.restore();
        }
      } else if (sp.tb) { // turbine: blades swept round the hub, wide at the hub, thin at the rim
        for (let i = 0; i < sp.n; i++) { const a = i * 2 * PI / sp.n, P = (r, d) => [Math.sin(a + d) * r, -Math.cos(a + d) * r];
          c.beginPath(); c.moveTo(...P(sp.r0 * 1.3, -.34)); c.lineTo(...P(sp.r1 * .6, sp.tb * .5 - .1)); c.lineTo(...P(sp.r1, sp.tb - .05)); c.lineTo(...P(sp.r1, sp.tb + .07)); c.lineTo(...P(sp.r1 * .6, sp.tb * .5 + .13)); c.lineTo(...P(sp.r0 * 1.3, .34)); c.closePath(); c.fill(); }
      } else for (let i = 0; i < sp.n; i++) for (const o of sp.to ? [-sp.to, sp.to] : [0]) { c.save(); c.rotate(i * 2 * PI / sp.n + o); c.fillRect(-w / 2, -sp.r1, w, sp.r1 - sp.r0); c.restore(); }
      c.strokeStyle = WCOL.R; wring(c, sp.rim, sp.lip); if (sp.hub) wdisc(c, sp.hub, sp.hc);
      if (st) { c.strokeStyle = WCOL.G; wring(c, sp.sr, sp.sw); }
    })).scale.setScalar(pk);
  }
  for (let [x, r, kind] of sp.plates || []) {
    if (kind !== 'drum' && TY.dk) { kind = 'wave'; if (TY.dk > 1) r = Math.min(r * 1.22, rim0 * f - .012); }
    const S2 = r + .006;
    wheelPlane(g, S2, Math.sign(x), x, wheelTile(JSON.stringify(['p', S2, kind]), S2, c => {
      wdisc(c, r, 'B');
      if (kind === 'drum') { c.strokeStyle = WCOL.K; wring(c, r * .81, r * .025); wdisc(c, r * .22, 'K'); wdisc(c, r * .14, 'B'); }
      if (kind === 'disc' || kind === 'petal') { wdisc(c, r * .55, 'K'); c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 10; i++) { c.beginPath(); c.arc(Math.cos(i * PI / 5) * r * .78, Math.sin(i * PI / 5) * r * .78, r * .07, 0, 2 * PI); c.fill(); } }
      if (kind === 'petal') for (let i = 0; i < 8; i++) { const a = i * PI / 4; c.beginPath(); c.arc(Math.cos(a) * r * 1.2, Math.sin(a) * r * 1.2, r * .25, 0, 2 * PI); c.fill(); }
      if (kind === 'wave') { // floating wave (petal) disc: scalloped edge, slots, a narrow braking band on a dark carrier
        wdisc(c, r * .66, 'K'); c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 18; i++) { const a = i * PI / 9; c.beginPath(); c.arc(Math.cos(a) * r * .83, Math.sin(a) * r * .83, r * .045, 0, 2 * PI); c.fill(); }
        c.globalCompositeOperation = 'source-over'; c.fillStyle = WCOL.B; for (let i = 0; i < 6; i++) { const a = i * PI / 3 + .3; c.beginPath(); c.arc(Math.cos(a) * r * .66, Math.sin(a) * r * .66, r * .06, 0, 2 * PI); c.fill(); }
        c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 12; i++) { const a = i * PI / 6; c.beginPath(); c.arc(Math.cos(a) * r * 1.06, Math.sin(a) * r * 1.06, r * .13, 0, 2 * PI); c.fill(); } c.globalCompositeOperation = 'source-over';
      }
    }));
  }
}
// tyre: torus of tube radius t at centre radius R (width = stock section width in metres; six radial segments span sqrt(3) * t). The garage's tyre option reshapes it inside the same outer
// radius (physics keeps sp.r): TY.t = section height x (a low profile leaves a bigger rim, a balloon tyre a smaller one), TY.w =
// width x, TY.k = knobby blocks, TY.s = a painted sidewall band (whitewall, race stripe; colour in MSide). Returns the rim scale.
function tyre(g, R, t, width = Math.sqrt(3) * t, seg = 20) {
  const kn = TY.k ? .012 : 0, t2 = t * TY.t, R2 = R + t - t2 - kn, hw = width / Math.sqrt(3) * TY.w, f = (R2 - t2) / (R - t);
  mk(new THREE.TorusGeometry(R2, t2, 6, seg).scale(1, 1, hw / t2), MR, g, 0, 0, 0, 0, PI / 2);
  if (TY.s) for (const s of [-1, 1]) mk(new THREE.RingGeometry(R2 - .3 * t2, R2 + .3 * t2, seg * 2).rotateY(s > 0 ? PI / 2 : -PI / 2), MSide, g, s * (.866 * hw + .002), 0, 0);
  if (TY.k) { // two staggered rows of blocks
    const n = 30, ro = R2 + t2 * .93, L = [];
    for (let i = 0; i < n; i++) { const a = i * 2 * PI / n; L.push(box(hw * .95, .03, 2 * PI * ro / n * .55).translate((i % 2 ? 1 : -1) * hw * .42, 0, 0).rotateX(a).translate(0, Math.cos(a) * ro, Math.sin(a) * ro)); }
    mk(mergeGeometries(L), MR, g, 0, 0, 0);
  }
  return f;
}
// wheel: chunky low-poly tyre torus + flat faces (spokes: twin = "Y" pairs; disc on the right; ex = extra pinstripes / alloy drum)
function wheelG(R, t, rim, spokes, sw, twin, disc = .11, ex = {}, width) {
  const g = new THREE.Group(), f = tyre(g, R, t, width);
  wheelFaces(g, { rim, lip: .013, n: spokes, w: sw, to: ex.y ? ex.to : twin ? .15 : 0, y: ex.y, r0: .045, r1: rim + .015, sc: 'R', hub: .05, hc: 'R', sx: ex.sx, sr: ex.sr, sw: ex.sw, plates: [...(disc ? [[.058, disc, ex.wave ? 'petal' : 'disc']] : []), ...(ex.plates || [])] }, f);
  return g;
}
// sport wheel: fat tyre (stock section width), rim with paint pinstripes (MRS), 5 split "Y" spokes, floating discs
// (front: twin 310 mm, rear: 240 mm on the right)
const MRS = std(0x15161a, .4, .3), MGold = std(0xc39a45, .3, .85), MEng = std(0x3e4249, .5, .6), MCov = std(0x60656d, .4, .7);
function wheelS(R, t, width, rim, front, dr = front ? .155 : .12, one = false, rotor = 'disc') {
  const g = new THREE.Group(), f = tyre(g, R, t, width, 22);
  wheelFaces(g, { rim, lip: .014, n: 5, w: .028, to: .14, r0: .045, r1: rim - .005, sc: 'R', hub: .055, hc: 'R', sx: [-.045, .045], sr: rim - .002, sw: .006, plates: front && !one ? [[-.075, dr, 'disc'], [.075, dr, 'disc']] : [[front ? .075 : .072, dr, rotor]] }, f);
  return g;
}
const MVis = std(0x0c0f14, .1, .6), MVisG = std(0x2c3036, .15, .5), MAlu = std(0xb9bec4, .32, .75), MCop = std(0xb8682c, .35, .6),
  MPl = new THREE.MeshStandardMaterial({ map: mkTex(T.plate()), roughness: .5 }),
  MGrl = new THREE.MeshStandardMaterial({ map: mkTex(T.grille(), 18), roughness: .5, metalness: .5 }),
  MRib = new THREE.MeshStandardMaterial({ map: mkTex(T.ribs(), [8, 14]), roughness: .9 });

/* ---------- livery ---------- */
// One small texture per bike holds the paint colour AND the factory graphics (black areas, stripes), drawn in side-view
// metres: painted panels get planar UVs u = z, v = y (setLiveryUV), so a polygon drawn at (z, y) lands on the bike there.
// Seen from the left the graphics are mirrored, so they're shapes, not lettering. Redrawn only when the paint changes.
const LZ0 = -.9, LZ1 = 1.1, LY0 = .1, LY1 = 1.3, LW = 224, LH = 128;
const LIV = (() => { const c = document.createElement('canvas'); c.width = LW; c.height = LH; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(1 / (LZ1 - LZ0), 1 / (LY1 - LY0)); t.offset.set(-LZ0 / (LZ1 - LZ0), -LY0 / (LY1 - LY0)); t.anisotropy = 4; return { c, t, g: c.getContext('2d'), key: '' }; })();
MP.userData.base = LIV.t; MP.map = LIV.t;
function drawLivery(kind, paint, lv = '') {
  const k = kind + paint + lv; if (LIV.key === k) return; LIV.key = k; const g = LIV.g;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = paint; g.fillRect(0, 0, LW, LH);
  g.setTransform(LW / (LZ1 - LZ0), 0, 0, -LH / (LY1 - LY0), -LZ0 * LW / (LZ1 - LZ0), LY1 * LH / (LY1 - LY0)); // draw in (z, y) metres
  const poly = (col, ...p) => { g.fillStyle = col; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.closePath(); g.fill(); };
  const K = '#15161a';
  if (kind === 'supersport') { // CBR650R: graphics traced from Honda's side photos (R: red Tricolour photo px, Q: black photo px)
    const R = (col, ...p) => poly(col, ...p.map((v, i) => i % 2 ? (333 - v) / 232 : .72 - (v - 132) / 232));
    const Q = (...p) => p.map((v, i) => i % 2 ? (800 - v) / 603 : .72 - (v - 265) / 603);
    const line = (col, w, ...p) => { const q = Q(...p); g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'miter'; g.beginPath(); g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.stroke(); };
    if (lv === 'tri') { // Grand Prix Red Tricolour: blue over white sweep on the tank, long blue/white flash along the fairing
      const W = '#f1f1ec', Bl = '#1f3d9e';
      R(Bl, 279, 124, 300, 128, 347, 139, 350, 144, 300, 135, 281, 131); R(W, 284, 133, 300, 137, 346, 146, 342, 150, 300, 142, 287, 138);
      R(W, 355, 150, 383, 151, 393, 165, 377, 167, 360, 158);
      R(Bl, 365, 145, 420, 149, 477, 164, 486, 171, 440, 167, 392, 157); R(W, 432, 147, 462, 150, 476, 160, 446, 157);
      R(Bl, 352, 180, 400, 178, 402, 186, 356, 192); R(W, 401, 180, 441, 178, 431, 200, 405, 203);
    } else { // black schemes: one pinstripe along the fairing, the belly pan and the tail (red on Matt Gunpowder, copper on Graphite)
      const c = lv === 'cop' ? '#c8742f' : lv === 'yel' ? '#f2c500' : '#c01c24';                            // 2026 EU black: bright yellow accent
      line(c, .02, 900, 345, 1047, 354, 1080, 378, 866, 462); line(c, .016, 714, 606, 833, 640); line(c, .016, 250, 272, 380, 296, 402, 330);
    }
  } else if (kind === 'h2') {
    // The studio bike has a silver crown and a dark tank base. Keep the shoulder
    // and the long radiator blade in the selected body finish.
    const trim = lv === 'k' ? '#33383c' : '#22262c', green = '#528b37';
    poly(trim, -.35,.79, -.23,.83, -.07,.872, .075,.862, .15,.819, .15,.76, -.35,.76);
    poly(trim, .34,.74, .57,.82, .82,.924, .84,.922, .65,.80, .39,.706);
    poly(trim, -.87,.825, -.759,.893, -.634,.938, -.63,.929, -.761,.877, -.87,.818);
    poly(green, -.864,.847, -.744,.911, -.656,.944, -.664,.938, -.75,.9, -.864,.842);
    if (lv === 'c') poly(trim, -.854,.868, -.696,.982, -.602,.988, -.665,.951);
    if (lv === 'k') poly(green, -.27,.875, -.09,.916, .068,.898, .097,.879, .062,.89, -.09,.908, -.27,.869);
  } else if (kind === 'sniper') { // Sniper 155R (reference photos): a silver / white block slash along the front cowl and a short bar on the side
    // panel (shapes only, no lettering), black leading edge on the side panel, a long slash on the side cowl, black seam under the tail
    const W = lv === 'c' ? '#16b3cc' : '#eef2f6', Sv = lv === 'c' ? '#7d8a96' : '#a9b4c0';
    poly(W, -.4, .7, -.2, .665, -.06, .615, -.12, .6, -.24, .625, -.42, .655);                 // cowl slash
    poly(Sv, -.36, .63, -.2, .6, -.04, .575, -.1, .56, -.22, .575, -.38, .6);                  // second stripe under it
    poly(K, -.48, .59, -.41, .34, -.34, .14, -.3, .14, -.37, .34, -.43, .57);                  // side panel leading edge
    poly(W, -.33, .4, -.21, .385, -.21, .36, -.33, .375);                                      // name bar on the side panel
    poly(W, .12, .695, .5, .75, .62, .78, .62, .755, .5, .725, .12, .67);                      // side cowl slash (block)
    poly(Sv, .12, .65, .42, .7, .42, .685, .12, .635);                                         // slash underline
    poly(K, .56, .76, .8, .81, .9, .84, .9, .82, .6, .75);                                     // tail underside seam
  } else if (kind === 'winner') { // Honda Winner X (dealer studio shots): the side fairing's middle is a black panel on every colour, the belly pan
    // and the cowl above it carry the paint; lv: k matte black (gold pinstripe), m matte red, s Infinity Red, w white, r ABS Racing tricolour
    const W = '#eef0f2', Rd = '#c81e28', Bl = '#1f3fa6', Gd = '#c9a24a', A = { k: Gd, m: Gd, s: W, w: Rd, r: W }[lv] || W;
    poly(lv === 'k' ? '#0b0b0d' : K, -.5, .52, -.3, .5, -.06, .52, .06, .5, .06, .4, -.02, .37, -.2, .31, -.42, .35);    // black wing panel
    if (lv !== 'k' && lv !== 'm') poly(A, -.47, .36, -.22, .3, -.05, .36, -.05, .345, -.22, .285, -.47, .345);          // V line under the panel (the Premium colours are plain)
    for (const z of [-.3, -.25, -.2]) poly(K, z, .25, z + .05, .25, z + .03, .19, z - .02, .19);                         // belly vent slits
    poly(K, .1, .56, .34, .6, .56, .72, .7, .84, .9, .84, .9, .5, .1, .5);                                               // black underside of the side cowl / tail
    if (lv === 'r') { // Racing: white nose top, blue + white bands slanting back across the fairing, white HONDA block on the belly, blue / white tail flash
      poly(W, -.72, .78, -.5, .88, -.36, .92, -.36, .8, -.52, .76, -.66, .7); poly(Bl, -.5, .62, -.1, .6, -.02, .56, -.44, .56); poly(W, -.44, .56, -.02, .56, .04, .525, -.4, .525);
      poly(W, -.36, .215, -.14, .225, -.13, .18, -.35, .17); poly(Bl, .1, .68, .5, .76, .66, .83, .6, .78, .46, .7, .1, .63); poly(W, .1, .63, .46, .7, .6, .78, .56, .74, .44, .665, .1, .6);
    } else {
      poly(A, -.62, .7, -.46, .785, -.32, .8, -.32, .788, -.46, .772, -.61, .69);                                        // accent line along the cowl under the mask
      if (lv === 's' || lv === 'w') { const C2 = lv === 'w' ? K : W; poly(C2, .1, .68, .5, .755, .68, .835, .62, .79, .48, .715, .1, .645); poly(A, .1, .64, .46, .705, .46, .69, .1, .625); } // tail slash + underline
    }
  } else if (kind === 'sport' && lv === 'gb') { // Raider R150 Fi matte grey/blue (reference photos): grey shroud + belly pan, black tank band,
    // black side panel and tail with grey jagged camo and blue fades, dark "R150" plate on the shroud, black cowl with a blue edge
    const Bl = '#1f48d8', D = '#3d4045', G = '#8d9197';
    poly(K, -.45, .76, .12, .76, .12, 1.2, -.45, 1.2);                                         // tank band above the shroud
    poly(D, .08, .62, -.33, .575, -.36, .555, -.2, .5, .1, .55);                                // dark name plate (forward wedge)
    poly(Bl, .1, .545, -.2, .495, -.12, .46, -.02, .39, .04, .43);                              // blue fade under it
    poly(Bl, -.16, .43, -.3, .52, -.32, .505, -.2, .41);                                         // blue sliver along the wedge
    poly(K, .1, .4, .1, .62, .2, .62, .2, .4);                                                  // seam to the black frame cover
    poly(K, .12, .6, .6, .6, 1.1, .6, 1.1, 1.2, .12, 1.2);                                      // side panel + tail black
    poly(G, .12, .63, .3, .7, .34, .78, .4, .73, .52, .82, .47, .71, .58, .76, .5, .66, .26, .62); // grey jagged camo
    poly(G, .62, .86, .8, .9, .9, .93, .78, .87, .7, .84);                                       // grey slash on the tail
    poly(Bl, .42, .77, .56, .86, .66, .9, .6, .82, .5, .75); poly(Bl, .66, .82, .8, .86, .72, .8); // blue fades
    poly(K, -1, .76, -.45, .76, -.45, 1.3, -1, 1.3);                                             // cowl black
    poly(Bl, -.32, 1.075, -.5, 1.0, -.6, .94, -.62, .925, -.5, .975, -.32, 1.05);               // blue edge stripe on the cowl
  } else if (kind === 'sport') { // Raider R150: paint upper shroud with an accent slash, black lower shroud, black "R150" blocks on the side panel, black tail
    const O = { r: '#c01c24', w: '#e8e8e3', k: '#4a4d52', y: '#f2c500' }[lv] || '#e8731e';             // MY2026 accents (from the paint name; graphics layout estimated)
    poly(K, -.42, .3, .1, .3, .1, .63, -.06, .62, -.2, .56, -.42, .58);                       // lower shroud + radiator area
    poly(O, -.31, .80, -.12, .80, -.02, .71, -.07, .69, -.18, .75, -.31, .755);               // orange slash
    poly(K, -.27, .78, -.17, .78, -.14, .76, -.25, .76);                                       // emblem bar
    poly(K, .1, .64, .2, .79, .27, .80, .17, .64); poly(K, .22, .64, .32, .81, .39, .82, .29, .65); // R150 blocks
    poly(K, .34, .66, .44, .83, .5, .84, .4, .67);
    poly(O, .05, .655, .46, .725, .47, .74, .05, .67);                                         // orange pinstripe
    poly(K, .54, .5, 1.05, .5, 1.05, 1.2, .58, 1.2);                                           // tail black
    poly(K, -.8, .7, -.52, .84, -.36, .88, -.3, .93, -.3, .7);                                 // cowl lower edge
    poly(O, -.55, .97, -.36, 1.03, -.36, 1.045, -.55, .985);                                   // cowl accent
  } else if (kind === 'tmx') { // TMX Supremo (reference photos): white arrow stripe along the tank with an accent line, black knee panel
    const W = '#f1f1ec', Gy = '#9aa0a8', R = '#d42a2a';
    const ac = lv === 'k' ? R : lv === 'b' ? Gy : K;
    poly(K, -.34, .8, -.1, .8, -.04, .86, -.26, .86);                                               // dark lower tank edge
    poly(W, -.33, .875, -.12, .905, .07, .955, .08, .93, -.1, .875, -.3, .845);                      // arrow stripe
    poly(ac, -.31, .835, -.1, .862, .08, .918, .08, .905, -.1, .85, -.31, .822);                     // accent under it
    poly(W, -.22, .93, -.05, .965, .0, .985, -.2, .945);                                            // upper flash
  } else if (kind === 'underbone') { // Smash 115 / Fi (reference photos): sweeping stripes along the legshield and side covers
    const W = '#f1f1ec', R = '#d42a2a', N = '#1f2a5c', Au = '#c9a24a', G = '#7d828a';
    const sweep = (c, o, t = .022) => { poly(c, -.52, .76 + o, -.3, .86 + o, -.24, .9 + o, -.24, .9 + o + t, -.3, .86 + o + t, -.52, .76 + o + t);   // legshield
      poly(c, .05, .6 + o, .4, .68 + o, .75, .78 + o, .92, .82 + o, .92, .82 + o + t, .75, .78 + o + t, .4, .68 + o + t, .05, .6 + o + t); };     // side cover
    if (lv === 'wb') { poly(N, -.6, .3, -.2, .3, -.2, .6, -.46, .58, -.6, .5); poly(N, -.1, .3, .45, .3, .45, .56, .1, .55, -.1, .5); sweep(R, 0); sweep(N, -.035); }
    else if (lv === 'kr') { poly(G, .1, .58, .5, .66, .8, .74, .55, .62); sweep(R, .02, .016); poly(R, -.52, .62, -.42, .72, -.42, .74, -.52, .645); }
    else if (lv === 'ng') { poly(K, .55, .62, 1.0, .62, 1.0, .9, .75, .8); sweep(Au, 0, .014); sweep(Au, -.03, .014); sweep(Au, -.06, .014); }
    else if (lv === 'sb') { poly(K, .05, .3, 1.05, .3, 1.05, .62, .55, .6, .3, .55, .05, .52); sweep('#c8ccd2', .02, .016); sweep(R, -.012, .01); } // Smash Fi Matte Stellar Blue: silver sweep with a red pinline
    else { poly(K, .05, .3, 1.05, .3, 1.05, .9, .9, .84, .55, .7, .3, .6, .05, .56); poly(K, -.6, 1.04, -.2, 1.04, -.2, 1.2, -.6, 1.2); sweep(W, .03, .016); sweep(W, 0, .016); }
  } else if (kind === 'aerox') { // Aerox 155 (reference photos): black V face, lower apron and lower rear, sharp accent slashes on the apron and the rear body
    const A = lv === 'c' ? '#16b3cc' : lv === 'r' ? '#d0331f' : K;
    poly(K, -.7, .3, -.3, .3, -.27, .44, -.42, .5, -.7, .5);                                    // lower apron
    poly(K, -.7, .5, -.53, .6, -.48, .72, -.44, .84, -.36, 1.2, -.7, 1.2);                      // V face
    poly(K, .05, .3, .95, .3, .95, .62, .6, .57, .36, .52, .12, .52);                           // lower rear
    poly(A, .1, .6, .5, .69, .86, .8, .93, .84, .5, .73, .12, .64);                             // rear slash
    poly(A, -.5, .6, -.3, .67, -.24, .64, -.46, .56);                                           // apron slash
    poly(K, .3, .74, .62, .8, .62, .82, .3, .76);                                               // crease
  } else if (kind === 'nmax') { // NMAX 155 (reference photos): black face + lower apron, big "boomerang" lower side panel from the skirt up under the
    // seat (gunmetal on the black bike, black on the others), dark crease along the rear body
    const Bm = lv === 'k' ? '#3a3d42' : K;
    poly(K, -.8, .22, -.3, .22, -.3, .44, -.48, .46, -.62, .5, -.8, .52);                                   // lower apron
    poly(K, -.8, .52, -.72, .55, -.68, .7, -.62, .84, -.57, 1.0, -.8, 1.0);                                 // face edge
    poly(Bm, -.56, .22, .3, .22, .55, .32, .7, .5, .72, .6, .5, .6, .3, .54, .1, .5, -.1, .44, -.5, .4);     // boomerang panel
    poly(K, .2, .63, .56, .7, .9, .8, .9, .82, .56, .72, .2, .65);                                           // crease
    poly(K, .5, .3, .95, .3, .95, .52, .66, .46);                                                            // lower rear
  } else if (kind === 'xmax') { // XMAX 300 (reference photos): the painted panels are separate parts; dark accent along the lower edge of the rear
    // cover and a dark band on the shield's back edge (red bike: darker accents)
    const D = lv === 'r' ? '#1d1f23' : '#2a2c30';
    poly(D, .08, .615, .7, .69, 1.0, .755, 1.0, .775, .7, .71, .08, .64);
    poly(D, -.45, 1.04, -.4, 1.04, -.36, .86, -.34, .45, -.39, .45, -.41, .86);
  } else if (kind === 'rouser') { // Rouser NS125 (reference photos): grey band + black lower on the shrouds, black side panel with a grey slash, black tail underside, black cowl edge
    const Gy = lv === 'g' ? '#4b4f55' : '#7d8288';
    poly(K, -.48, .62, -.08, .62, -.08, .8, -.3, .82, -.48, .78);                               // shroud lower
    poly(Gy, -.46, .8, -.3, .84, -.1, .82, -.1, .87, -.3, .9, -.46, .86);                       // grey band
    poly(K, .03, .6, .5, .6, .5, .91, .03, .91);                                                // side panel
    poly(Gy, .1, .7, .46, .79, .46, .82, .1, .73);                                              // grey slash
    poly(K, .4, .6, 1.1, .6, 1.1, .9, .86, .89, .5, .85, .4, .86);                              // tail underside
    poly(K, -.75, .8, -.5, .86, -.62, .98, -.75, 1.0);                                          // cowl lower edge
  } else if (kind === 'barako') {
    const stripe=(color,...uv)=>poly(color,...uv.map((v,i)=>i%2 ? .2921+(451+(uv[i-1]-186)*14/497-v)*1.25/497 : .625-(v-186)*1.25/497));
    stripe('#34363a',351,304,370,270,389,266,535,273,530,299,377,293);
    stripe('#ae9461',366,274,390,271,532,278,532,280,389,274);
    for (let u=382;u<512;u+=12) stripe(K,u,292,u+9,279,u+14,280,u+5,293);
  } else if (kind === 'surf') {
    const stripe=(c,...uv)=>poly(c,...uv.map((v,i)=>i%2 ? .28575+(408+(uv[i-1]-158)*8/524-v)*1.23/524 : .615-(v-158)*1.23/524));
    const accent=lv==='k' ? '#9dc140' : lv==='o' ? '#ed982d' : '#becbd3';
    stripe(K,39,176,143,197,287,237,370,284,382,324,233,303,103,250,43,214);
    stripe('#c9ced0',75,201,233,244,322,280,344,300,243,264);
    stripe(accent,134,220,240,249,318,279,356,315,328,307,299,285);
    stripe(accent,538,310,569,239,612,222,606,234,576,246);
  } else if (kind === 'macho') {
    // Tank cartouche and tool-cover flashes traced in the same 768 px elevation as the panels.
    const stripe = (c, ...xy) => poly(c, ...xy.map((v,i) => i%2 ? .2921+(399-v)*1.26/468 : .62-(v-178)*1.26/468));
    const silver = '#deded9', gold = lv === 'k' ? '#e8b72c' : '#d9ceae';
    stripe(silver,330,232,370,215,465,201,491,204,516,218,518,226,485,263,475,267,331,265,332,257,473,257,500,226,480,212,463,211,369,224);
    stripe(gold,334,251,475,236,463,249,335,255);
    stripe(K,223,268,360,268,348,330,237,310);
    stripe(gold,263,296,276,283,326,281,321,286,280,288,275,299);
  } else if (kind === 'scooter' && lv !== 'm') {
    // Standard's broken flank graphics and narrow accent on the two-tone apron.
    poly(K,.27,.642,.293,.676,.328,.688,.304,.651);
    poly(K,.318,.656,.343,.69,.374,.697,.349,.666);
    poly('#737980',.352,.675,.394,.712,.47,.729,.419,.699);
    poly('#bf3737',.41,.71,.525,.744,.537,.744,.445,.714);
    poly('#8c9096',-.485,.631,-.415,.696,-.411,.709,-.479,.651);
    poly('#bd3639',-.643,.685,-.54,.737,-.53,.738,-.602,.695);
  }
  LIV.t.needsUpdate = true;
}
// planar side UVs (bike metres) on every painted part, wherever it hangs (steering frame included)
function setLiveryUV() {
  B.ct.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(B.ct.matrixWorld).invert(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  B.ct.traverse(o => {
    if (!o.isMesh || o.material !== MP) return; m.multiplyMatrices(inv, o.matrixWorld); const p = o.geometry.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); uv[i * 2] = v.z; uv[i * 2 + 1] = v.y; }
    o.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  });
}

// cute rider: chunky jacket, jeans, white sneakers, round helmet with a dark visor. All one vertex-coloured material, so
// the whole rider is one draw (+1 shadow). legs: [thigh, shin] as [x, y, z, rx, len, width]. The parts, colours and proportions
// are the character system's (figure.js), which also builds the rider on foot, friends' walkers, the pedestrians and their passengers;
// on the bike the rider keeps its hand-placed per-bike seated pose here.
// Rig (one draw kept): every rider vertex carries rk = (rotation channel 1 left leg / 2 right leg / 3 right glove, shear weight along the
// arm 0 shoulder..1 hand, side -1/1, helmet tag 1 = helmet only / -1 = bare head only), rp / ra = pivot + axis of its rotation (bike frame).
// The vertex shader turns legs about hip->ankle (knee out into the turn), rolls the right glove with the throttle and shears the arms after
// the grips. Values are per object (mesh.userData.rig, set by riderRig() each frame), so friends' twins and the pillion stay neutral.
const SKIN = 0xc08a5e, HAIR = 0x1d1a18; // bare head (figlook.js DEF skin / hair)
const MRider = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .6, metalness: .1 });
{
  const rg = (k, d) => ({ object: o }) => { const r = o.userData.rig; return r ? r[k] : d; };
  const uL = uniform(0).onObjectUpdate(rg('aL', 0)), uR = uniform(0).onObjectUpdate(rg('aR', 0)), uT = uniform(0).onObjectUpdate(rg('aT', 0)), uH = uniform(1).onObjectUpdate(rg('helm', 1));
  const sv = k => uniform(new THREE.Vector3()).onObjectUpdate((f, u) => { const r = f.object.userData.rig; u.value.set(0, r ? r[k + 'y'] : 0, r ? r[k + 'z'] : 0); });
  const shL = sv('l'), shR = sv('r');
  const rk = attribute('rk', 'vec4'), rp = attribute('rp', 'vec3'), k = attribute('ra', 'vec3');
  const a = select(rk.x.greaterThan(2.5), uT, select(rk.x.greaterThan(1.5), uR, select(rk.x.greaterThan(.5), uL, float(0)))), c = a.cos(), sn = a.sin();
  const d = positionLocal.sub(rp), p = rp.add(d.mul(c).add(k.cross(d).mul(sn)).add(k.mul(k.dot(d)).mul(c.oneMinus()))).add(select(rk.z.greaterThan(0), shR, shL).mul(rk.y));
  MRider.positionNode = select(rk.w.mul(uH).lessThan(-.5), vec3(0), p); // wrong head for the helmet setting: collapsed to a point
  probeLit(MRider); // light probes (probefig.js): local bounce + sky occlusion, neutral unless the mesh is tagged userData.pk
}
const tint = (g, c) => { const k = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = k.r; a[i * 3 + 1] = k.g; a[i * 3 + 2] = k.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
function rider(ct, torso, head, arms, legs) {
  B.riderDims = { al: arms[4], lt: legs[0][4], tw: legs[0][5], ls: legs[1][4], sw: legs[1][5] }; // limb sizes, for riderStand() (B.rider is merged into one mesh at the end of the build)
  B.hip = [legs[0][1] - Math.sin(legs[0][3]) * legs[0][4] / 2, legs[0][2] + Math.cos(legs[0][3]) * legs[0][4] / 2]; // hip joint [y, z] in the bike's frame (tools/pillion.mjs checks the pillion seat data against it)
  // rig attributes (see MRider): ch channel, t shear weight (a function of the part's local position) or a number, side, helmet tag, pivot, axis
  const r = (g, c, rig, ...p) => {
    const [ch, t, sd, hm, pv, ax] = rig || [0, 0, 0, 0, [0, 0, 0], [1, 0, 0]], n = tint(g, c).attributes.position.count, P = g.attributes.position, K = new Float32Array(n * 4), V = new Float32Array(n * 3), A = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { K.set([ch, typeof t === 'function' ? t(P.getZ(i)) : t, sd, hm], i * 4); V.set(pv, i * 3); A.set(ax, i * 3); }
    g.setAttribute('rk', new THREE.BufferAttribute(K, 4)); g.setAttribute('rp', new THREE.BufferAttribute(V, 3)); g.setAttribute('ra', new THREE.BufferAttribute(A, 3));
    return mk(g, MRider, ct, ...p);
  };
  const HM = [0, 0, 0, 1, [0, 0, 0], [1, 0, 0]], BARE = [0, 0, 0, -1, [0, 0, 0], [1, 0, 0]];
  B.rider = [r(prof(TORSO_PTS, .36, .03), JACKET, null, 0, torso[0], torso[1], torso[2]),
    r(new THREE.IcosahedronGeometry(.15, 1), HELM, HM, 0, head[0], head[1]), r(box(.2, .085, .05), VISOR, HM, 0, head[0] - .01, head[1] - .13),
    // no helmet: face, hair, eyes (figure.js's head, same colours as the rider on foot)
    r(new THREE.IcosahedronGeometry(.13, 1), SKIN, BARE, 0, head[0], head[1] + .01), r(box(.26, .09, .26), HAIR, BARE, 0, head[0] + .085, head[1] + .025), r(box(.26, .16, .07), HAIR, BARE, 0, head[0] + .01, head[1] + .12)];
  for (const s of [-1, 1]) {
    const [ax, ay, az, arx, al] = arms, [th, sh] = legs, gy = ay + Math.sin(arx) * al / 2, gz = az - Math.cos(arx) * al / 2;
    B.rider.push(r(box(.035, .035, .02), HAIR, BARE, s * .045, head[0] + .01, head[1] - .115));
    B.rider.push(r(box(.09, .09, al), JACKET, [0, z => (al / 2 - z) / al, s, 0, [0, 0, 0], [1, 0, 0]], s * ax, ay, az, arx),
      r(box(.08, .07, .08), GLOVE, [s > 0 ? 3 : 0, 1, s, 0, [s * (ax + .02), gy, gz], [1, 0, 0]], s * (ax + .02), gy, gz));
    const hip = [s * th[0], th[1] - Math.sin(th[3]) * th[4] / 2, th[2] + Math.cos(th[3]) * th[4] / 2], ank = [s * sh[0], sh[1] - Math.cos(sh[3]) * sh[4] / 2, sh[2] - Math.sin(sh[3]) * sh[4] / 2];
    const u = ank.map((v, i) => v - hip[i]), ul = Math.hypot(...u), L = [s > 0 ? 2 : 1, 0, s, 0, hip, u.map(v => v / ul)];
    B.rider.push(r(box(th[5], th[5], th[4]), JEAN, L, s * th[0], th[1], th[2], th[3]), r(box(sh[5], sh[4], sh[5]), JEAN, L, s * sh[0], sh[1], sh[2], sh[3]));
    B.rider.push(r(box(.1, .07, .17), SHOE, L, ank[0], ank[1], ank[2] - .04));
  }
}
// Per frame (main.js): knees out on the inside of the turn (lean, or the bars at walking pace), hands follow the grips round the steering axis,
// the right wrist rolls with the throttle. Writes the merged rider mesh's rig (the material reads it per object).
export function riderRig(S, helm) {
  const m = B.rider && B.rider.find(o => o.material === MRider); if (!m) return;
  const r = m.userData.rig || (m.userData.rig = {}), k = Math.max(-1, Math.min(1, S.lean * 1.3 + S.delta * 1.5)), hw = B.bar ? B.bar.hw : .35, dz = hw * Math.sin(S.delta);
  r.aL = Math.max(0, -k) * -.35; r.aR = Math.max(0, k) * .35; // a leg turns about its hip->ankle line: + swings the knee to +x
  r.aT = S.thr * .9; r.ly = 0; r.lz = -dz; r.ry = -S.thr * .02; r.rz = dz; r.helm = helm ? 1 : -1;
}
// The same rider standing (on foot, footfig.js): legs straight down on the shoes, torso upright, arms hanging, one merged geometry with the
// feet at y = 0 facing -z. Limb lengths come from this bike's rider(). Returns { geo, mat, eye } (eye = visor height) or null before a bike is built.
export function riderStand() {
  const d = B.riderDims; if (!d) return null;
  const g = humanGeo(d); // the character system's body with this bike's limb sizes, helmet on, baked standing straight
  return { geo: bakeFigure(g, riderPal(), optMask(['helmet']), [0, 0, 0, 0, 0, 0, 0, 0]), mat: MRider, eye: g.userData.J.hy };
}
// Pillion passenger (ride.js): the rider mesh again, shifted back onto the pillion seat and recoloured. It shares the rider's position,
// normal and index buffers (only the colour buffer is new, a few KB), so a passenger costs one draw call and no extra modelling.
// Outfits: [jacket, helmet, jeans]; the vertices are found by the rider's own colours, so any bike's rider works.
const PAX_OUTFIT = [['#e8463a', '#f1f1ec', '#2d3d63'], ['#f2c230', '#2b2d33', '#4a4f57'], ['#3aa0e8', '#f1f1ec', '#1f2226'], ['#56c46a', '#2b2d33', '#7b6a4f'],
  ['#c060d0', '#f2c230', '#2d3d63'], ['#f08a30', '#2b2d33', '#4a4f57'], ['#f1f1ec', '#e8463a', '#1f2226'], ['#2b2d33', '#3aa0e8', '#7b6a4f']];
const PAX_ROLE = new WeakMap(), PAX_GEO = new WeakMap();
export const MPax = MRider;
export function pillionGeo(src, id) {
  const k = id % PAX_OUTFIT.length; let by = PAX_GEO.get(src); if (!by) PAX_GEO.set(src, by = new Map()); if (by.has(k)) return by.get(k);
  const c = src.attributes.color, n = c.count; let role = PAX_ROLE.get(src);
  if (!role) { // 1 jacket, 2 helmet, 3 jeans (0: visor, gloves, shoes keep their colour)
    role = new Uint8Array(n); const key = [JACKET, HELM, JEAN].map(h => new THREE.Color(h));
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) if (Math.abs(c.getX(i) - key[j].r) + Math.abs(c.getY(i) - key[j].g) + Math.abs(c.getZ(i) - key[j].b) < .01) role[i] = j + 1;
    PAX_ROLE.set(src, role);
  }
  const g = new THREE.BufferGeometry(); if (src.index) g.setIndex(src.index); for (const [name, a] of Object.entries(src.attributes)) if (name !== 'color') g.setAttribute(name, a);
  const col = c.array.slice(), o = PAX_OUTFIT[k].map(h => new THREE.Color(h));
  for (let i = 0; i < n; i++) if (role[i]) { const q = o[role[i] - 1]; col[i * 3] = q.r; col[i * 3 + 1] = q.g; col[i * 3 + 2] = q.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeBoundingSphere(); by.set(k, g); return g;
}
export const palUsed = () => PAL.size; // tools: how many of the PN palette entries the built bike uses
export const B = { root: new THREE.Group(), lean: new THREE.Group(), body: new THREE.Group(), ct: new THREE.Group(), MP };
B.root.add(B.lean); B.lean.add(B.body); B.body.add(B.ct); B.ct.position.y = -.6; scene.add(B.root);

// lift: pushed out along its own facing so the edges clear the cover/cowl it sits in (they used to sink into the body)
function clusterPlane(par, x, y, z, rx, w = .25, lift = .025) { const p = mk(new THREE.PlaneGeometry(w, w * 224 / 512), new THREE.MeshBasicMaterial({ map: cluTex }), par, x, y, z, rx); p.translateZ(lift); p.castShadow = false; }
// handlebar, grips, throttle, levers, mirrors (st-local, shared by both bikes). y/z = bar height/offset, hw = half width
function controls(st, y, z, hw, lv, mir, noClu) {
  tube([-hw + .06, y, z], [hw - .06, y, z], .011, MB, st);
  mk(cyl(.019, .019, .12), MGrip, st, -hw, y, z, 0, 0, PI / 2);
  B.thrG = new THREE.Group(); B.thrG.position.set(hw, y, z); st.add(B.thrG); mk(cyl(.02, .02, .12), MGrip, B.thrG, 0, 0, 0, 0, 0, PI / 2); mk(box(.1, .006, .04), std(0x888888, .5), B.thrG, 0, .02, 0);
  B.brkL = new THREE.Group(); B.brkL.position.set(lv, y + .005, z - .03); st.add(B.brkL); mk(box(.15, .014, .022), MLev, B.brkL, .08, 0, -.05);
  B.cluL = new THREE.Group(); B.cluL.position.set(-lv, y + .005, z - .03); st.add(B.cluL); if (!noClu) mk(box(.15, .014, .022), MLev, B.cluL, -.08, 0, -.05);
  B.bar = { y, z, hw, lv, mir: !!mir };
  for (const s of [-1, 1]) {
    mk(box(.07, .06, .08), MB, st, s * (lv + .055), y + .01, z);                                                   // switch pods
    if (!mir || TY.mir === 3) continue;                                                                             // garage: mirrors taken off
    if (TY.mir === 1) { // bar-end mirrors: a round glass on a short arm below the grip's end
      tube([s * (hw + .065), y, z], [s * (hw + .1), y - .035, z - .01], .007, MB, st, 5); mk(cyl(.05, .05, .012, 14), MB, st, s * (hw + .115), y - .075, z - .005, PI / 2 - .1, 0, 0); mk(cyl(.019, .019, .02, 8), MLev, st, s * (hw + .065), y, z, 0, 0, PI / 2); continue;
    }
    const k = TY.mir === 2 ? .5 : 1, a = [s * (lv - .02), y + .03, z - .01], b = [s * (a[0] * s + (mir[0] - a[0] * s) * k), y + .03 + (mir[1] - .03) * k, z + mir[2] * k]; tube(a, b, .006, MB, st, 5); // 2 = short sport stalks, small heads
    mk(prof([[-.05, -.02], [.05, -.03], [.055, .025], [-.045, .035]].map(p => [p[0] * (k < 1 ? .72 : 1), p[1] * (k < 1 ? .72 : 1)]), .016, .005), MB, st, b[0], b[1] + .02 * k, b[2], -.35, PI / 2 + s * .25, 0); // angular mirror head, facing the rider
  }
}

/* ---------- sport underbone (Suzuki Raider R150, 5th gen MY2026 Blade / Shadow) ---------- */
// MY2026 (launched Nov 2025): "air-slicing" panels with small plane-style winglets on the front shrouds, full-LED head and tail
// lamps (Blade keeps the Raider-shaped headlamp), full-digital cluster, petal discs both ends, 17" cast mags.
// Hyper-underbone. Reference: white/black/orange. Sharp handlebar cowl (white wings, black face, LED lamp, smoked
// visor), black spine, big angular shrouds over the radiator, white side panel with black blocks, black upswept tail
// with grab rails and a long plate hanger, silver heat-shielded can, copper 6-spoke mags with petal discs.
function sport(ct) {
  B.G = { rw: .29, rearZ: .65, fork: .728, rake: .436, pivotY: .42, pivotZ: .08, swingX: 0 }; B.wheelCol = 0x16171a; B.cargo = { y: .9, z: .47 };
  B.rearH = new THREE.Group(); B.rearH.position.set(0, .29, .65); ct.add(B.rearH); B.rearW = wheelG(.25, .04, .212, 6, .02, false, .095, { wave: true }, .080); B.rearH.add(B.rearW);
  mk(cyl(.075, .075, .012, 10), MB, B.rearH, -.065, 0, 0, 0, 0, PI / 2);                                       // sprocket
  mk(arc(.305, .33, 1.35, 2.6, .11), MF, B.rearH, 0, 0, 0);                                                   // inner rear fender
  // double-sided box swingarm + chain (one mesh, stretched pivot->axle each frame)
  B.swing = mk(mergeGeometries([box(.03, .065, 1).translate(.1, 0, 0), box(.03, .065, 1).translate(-.1, 0, 0), box(.012, .012, 1).translate(-.065, .045, 0), box(.012, .012, 1).translate(-.065, -.04, 0), box(.2, .04, .05).translate(0, 0, -.46)]), MK, ct, 0, .36, .37);
  // engine: crankcase, forward cylinder with fins, covers
  mk(prof([[-.06, .5], [.16, .5], [.22, .4], [.18, .24], [-.02, .2], [-.12, .3]], .26, .02), ME, ct, 0, 0, 0);
  mk(prof([[-.28, .47], [-.06, .51], [-.06, .32], [-.26, .34]], .18, .015), MG, ct, 0, 0, 0);
  for (const z of [-.1, -.15, -.2]) mk(box(.21, .17, .012), MG, ct, 0, .42, z);
  mk(cyl(.085, .085, .03, 10), ME, ct, .145, .36, .05, 0, 0, PI / 2); mk(cyl(.045, .045, .036, 8), MB, ct, .145, .36, .05, 0, 0, PI / 2); mk(prof([[-.04, .42], [.14, .44], [.18, .32], [.02, .28]], .02, .005), MAlu, ct, -.145, 0, 0);
  mk(box(.23, .2, .035), MGrl, ct, 0, .55, -.34, .1);                                                         // radiator front
  mk(prof([[-.37, .58], [-.2, .44], [-.16, .35], [-.38, .36]], .27, .008), MGrl, ct, 0, 0, 0);               // radiator side cover (silver mesh, under the shroud wedge)
  // bodywork
  mk(prof([[-.31, .93], [-.14, .92, .02, .86], [.08, .8], [.05, .72], [-.18, .72], [-.3, .8]], .22, .02), MK, ct, 0, 0, 0); // black spine / "tank"
  mk(prof([[-.31, .88], [-.18, .87], [-.06, .83], [.05, .71], [-.02, .62], [-.06, .45], [-.18, .42], [-.37, .57], [-.34, .68]], .32, .022), MP, ct, 0, 0, 0); // shroud (front edge: forward wedge over the radiator)
  mk(prof([[-.05, .47], [.03, .4], [-.03, .28], [-.16, .15], [-.22, .17], [-.22, .33], [-.17, .42]], .29, .02), MP, ct, 0, 0, 0); // belly pan chin
  for (const s of [-1, 1]) for (const [y, z, w] of [[.7, -.27, .07], [.62, -.3, .06]]) mk(box(w, .012, .11), MK, ct, s * (.155 + w / 2), y, z, .15, 0, s * -.18); // MY2026 winglets on the shrouds
  mk(prof([[.04, .8], [.36, .82], [.6, .87], [.62, .82], [.42, .7], [.18, .62], [.04, .64]], .24, .02), MP, ct, 0, 0, 0); // side panel
  mk(prof([[.52, .86], [.76, .905], [.9, .935], [.92, .905], [.82, .82], [.6, .78], [.5, .8]], .17, .02), MP, ct, 0, 0, 0); // tail
  mk(prof([[.04, .66], [.34, .7], [.4, .58], [.3, .48], [.08, .48]], .2, .01), MK, ct, 0, 0, 0);            // frame cover
  mk(prof([[.03, .82], [.07, .85], [.34, .845], [.44, .875], [.6, .9], [.64, .885], [.44, .8], [.06, .79]], .25, .025, 2), MS, ct, 0, 0, 0); // seat
  for (const s of [-1, 1]) { tube([s * .1, .88, .5], [s * .1, .915, .76], .014, MK, ct); tube([s * .1, .915, .76], [s * .05, .925, .8], .014, MK, ct); } // grab rails
  mk(box(.13, .04, .03), MTail, ct, 0, .9, .945, .5);                                                       // LED tail lamp
  mk(prof([[.84, .84], [.9, .85], [.97, .66], [.94, .62], [.88, .68]], .08, .01), MK, ct, 0, 0, 0);           // plate hanger
  mk(box(.2, .12, .008), MPl, ct, 0, .59, .975, .35); for (const s of [-1, 1]) mk(box(.05, .028, .045), MAmb, ct, s * .1, .79, .93);
  for (const s of [-1, 1]) { mk(box(.09, .02, .035), MB, ct, s * .17, .33, .18); mk(box(.025, .08, .06), MAlu, ct, s * .13, .37, .2); mk(box(.07, .02, .03), MB, ct, s * .15, .42, .5); } // pegs + hangers
  // steering: fork, cowl, lamps, bars
  T0 = [-.32, .95]; RK = .436;
  const tilt = new THREE.Group(); tilt.position.set(0, .95, -.32); tilt.rotation.x = .436; ct.add(tilt);
  const st = B.steer = new THREE.Group(); tilt.add(st);
  for (const s of [-1, 1]) mk(cyl(.021, .021, .46), MC, st, s * .08, -.18, 0);
  mk(box(.22, .03, .08), MB, st, 0, .04, 0); mk(box(.2, .025, .07), MB, st, 0, -.13, 0);                    // yokes
  B.slider = new THREE.Group(); st.add(B.slider); B.slider.position.y = -.728;
  for (const s of [-1, 1]) mk(cyl(.031, .028, .34, 8), MK, B.slider, s * .08, .17, 0);                        // black fork lowers
  B.frontW = wheelG(.25, .04, .212, 6, .02, false, .13, { wave: true }, .070); B.slider.add(B.frontW);
  mk(arc(.3, .325, 1.05 + .436, 2.5 + .436, .1), MF, B.slider, 0, 0, 0);                                      // front fender
  mk(box(.05, .075, .1), MCal, B.slider, .088, .03, .07);                                                      // caliper
  mk(profSt([[-.3, 1.07], [-.4, 1.06], [-.5, .98], [-.545, .9], [-.51, .84], [-.42, .84], [-.36, .88], [-.3, .96]], .25, .02), MP, st, 0, 0, 0); // cowl: short and tall, tight to the fork (11.99 accuracy round: it was a long beak)
  mk(profSt([[-.41, 1.02], [-.51, .95], [-.555, .9], [-.52, .835], [-.44, .87]], .14, .012), MK, st, 0, 0, 0);   // black face
  mk(profSt([[-.31, 1.07], [-.41, 1.06], [-.47, 1.02], [-.43, 1.1], [-.33, 1.13]], .2, .008), MVisG, st, 0, 0, 0); // smoked grey visor
  mkSt(box(.13, .12, .02), MK, 0, -.543, .905, 1.05); mkSt(box(.1, .03, .02), MHead, 0, -.541, .935, 1.05); mkSt(box(.07, .03, .02), MHead, 0, -.553, .885, 1.05); // full-LED headlamp (two light bars in a dark housing)
  for (const s of [-1, 1]) { mkSt(box(.05, .014, .02), MHead, s * .095, -.47, .985, .85, 0, s * .5); mkSt(box(.03, .03, .07), MAmb, s * .135, -.43, .9); } // position LEDs, signals
  clusterPlane(st, 0, .2, -.08, -.9);
  controls(st, .16, .07, .29, .2, [.3, .17, -.06]);
  rider(ct, [1.12, .3, -.35], [1.48, .14], [.22, 1.18, 0, .6, .45], [[.15, .9, .2, .2, .45, .14], [.18, .58, .02, -.2, .42, .11]]);
  B.cam = new THREE.Group(); B.cam.position.set(0, 1.36, .1); ct.add(B.cam);
  B.exh = new THREE.Group(); ct.add(B.exh);
  // stock: black header under the engine into a long brushed-silver can with a black heat shield, angled up; aftermarket: shorter, louder cans
  B.buildExh = (s, cf) => {
    B.exh.clear(); const L = [.52, .4, .34][s], Rr = [.066, .058, .053][s], col = [0xaeb3b9, 0x111111, 0x6f7fa8][s], m = cf ? MCF : xstd(col, s ? .35 : .4, s ? .8 : .7);
    tube([.04, .33, -.26], [.07, .16, -.1], .022, MB, B.exh); tube([.07, .16, -.1], [.13, .2, .3], .024, MB, B.exh);
    const an = .55, a = [.15, .23, .32], d = [0, Math.sin(an), Math.cos(an)], at = t => a.map((v, i) => v + d[i] * t), b = at(L);
    tube(a, b, Rr, m, B.exh, 8); tube(b, at(L + .06), Rr * .85, MB, B.exh, 8);                     // can + end cap
    if (s === 0) { // heat shield: a silver wedge over the lower outside of the can, running down to the header
      const Q = (t, n) => [a[2] + d[2] * t + Math.sin(an) * n, a[1] + d[1] * t - Math.cos(an) * n];
      mk(prof([Q(-.1, .02), Q(.02, .07), Q(.3, .06), Q(.36, .01), Q(.1, -.02)], .016, .004), MB, B.exh, .155 + Rr, 0, 0); mk(box(.03, .05, .08), MB, B.exh, .14, .4, .42);
    }
    batchExh();
  };
}

/* ---------- sport underbone (Yamaha Sniper 155R) ---------- */
// Reference photos (blue PH unit + a square-on side shot, traced at 341 px/m): an underbone, so the bodywork is on the
// frame and only the small handlebar cover turns: a blue visor with a slit position lamp and the meter behind it. The
// front cowl is one long wedge from a pointed nose above the front wheel (twin slanted LED eyes) back to the seat nose,
// black centre panel on top, a side panel each side of the wheel running down to the belly (150 mm clearance), the
// radiator between them. Black tunnel dipping to a 795 mm stepped seat, blue side cowl rising to a pointed tail, black
// grab loop, slim black can with a black shield and a silver tip, blue 5-spoke mags, gold front caliper, black fork legs.
function sniper(ct) {
  B.G = { rw: .3, rearZ: .67, fork: .73, rake: .436, pivotY: .43, pivotZ: .09, swingX: 0 }; B.wheelCol = 0x1f44d8; B.cargo = { y: .89, z: .5 }; B.fenderPaint = true;
  B.rearH = new THREE.Group(); B.rearH.position.set(0, .3, .67); ct.add(B.rearH); B.rearW = wheelS(.255, .045, .120, .21, false, .115); B.rearH.add(B.rearW);
  mk(cyl(.075, .075, .012, 10), MB, B.rearH, -.065, 0, 0, 0, 0, PI / 2);                                       // sprocket
  mk(box(.03, .06, .07), MGold, B.rearH, .095, .1, -.09);                                                      // rear caliper
  mk(arc(.31, .335, 1.35, 2.6, .12), MF, B.rearH, 0, 0, 0);                                                   // inner rear fender
  // double-sided box swingarm + chain (one mesh, stretched pivot->axle each frame)
  B.swing = mk(mergeGeometries([box(.03, .065, 1).translate(.1, 0, 0), box(.03, .065, 1).translate(-.1, 0, 0), box(.012, .012, 1).translate(-.065, .045, 0), box(.012, .012, 1).translate(-.065, -.04, 0), box(.2, .04, .05).translate(0, 0, -.46)]), MK, ct, 0, .365, .38);
  // engine: crankcase, forward cylinder with fins, covers
  mk(prof([[-.06, .5], [.16, .5], [.22, .4], [.18, .24], [-.02, .2], [-.12, .3]], .26, .02), ME, ct, 0, 0, 0);
  mk(prof([[-.28, .47], [-.06, .51], [-.06, .32], [-.26, .34]], .18, .015), MG, ct, 0, 0, 0);
  for (const z of [-.1, -.15, -.2]) mk(box(.21, .17, .012), MG, ct, 0, .42, z);
  mk(cyl(.085, .085, .03, 10), MC, ct, .145, .36, .05, 0, 0, PI / 2); mk(prof([[-.04, .42], [.14, .44], [.18, .32], [.02, .28]], .02, .005), MAlu, ct, -.145, 0, 0);
  mk(box(.2, .2, .035), MGrl, ct, 0, .46, -.42, .08);                                                         // radiator, between the side panels
  // bodywork
  mk(taper(prof([[-.72, .66], [-.6, .76], [-.44, .84], [-.34, .83], [-.26, .74], [-.08, .64], [.08, .59], [.02, .555], [-.26, .5], [-.44, .58], [-.54, .615], [-.66, .63]], .34, .022), [[-.72, .4], [-.58, .8], [-.44, 1], [-.2, 1], [.08, .8]]), MP, ct, 0, 0, 0); // front cowl: nose to seat wedge
  mk(taper(prof([[-.65, .775], [-.45, .885], [-.33, .887], [-.33, .83], [-.45, .825], [-.63, .73]], .13, .006), [[-.63, .45], [-.45, 1]]), MK, ct, 0, 0, 0); // black centre panel on the cowl
  mk(prof([[-.36, .85], [-.3, .85], [-.22, .755], [-.06, .655], [.05, .7], [.05, .56], [-.3, .56]], .2, .015), MK, ct, 0, 0, 0); // tunnel: the underbone dip between cowl and seat
  for (const s of [-1, 1]) {
    mk(prof([[-.47, .585], [-.3, .52], [-.1, .52], [-.15, .42], [-.18, .19], [-.33, .15], [-.4, .34]], .035, .01), MP, ct, s * .135, 0, 0); // side panel down to the belly
    mk(box(.1, .045, .025), MHead, ct, s * .078, .665, -.728, .2, -s * .5, s * .3); tube([s * .08, .7, -.722], [s * .128, .768, -.6], .009, MHead, ct, 4); // slanted LED eye + DRL line
    mk(box(.025, .035, .08), MAmb, ct, s * .168, .575, -.5, .15, 0, 0);                                        // signal on the cowl's winglet
  }
  mk(box(.08, .05, .03), MK, ct, 0, .66, -.735);                                                            // black nose between the eyes
  mk(prof([[-.33, .2], [-.18, .23], [-.16, .16], [-.32, .14]], .25, .01), MK, ct, 0, 0, 0);                    // belly joint under the engine
  mk(prof([[.04, .76], [.34, .78], [.6, .84], [.66, .82], [.5, .7], [.3, .6], [.12, .56], [.04, .58]], .25, .02), MP, ct, 0, 0, 0); // side cowl
  mk(taper(prof([[.56, .84], [.8, .9], [.92, .925], [.94, .895], [.84, .8], [.62, .76], [.54, .78]], .16, .02), [[.54, 1], [.94, .7]]), MP, ct, 0, 0, 0); // tail
  mk(prof([[.04, .66], [.34, .7], [.4, .58], [.3, .48], [.08, .48]], .2, .01), MK, ct, 0, 0, 0);            // frame cover
  mk(prof([[.02, .775], [.06, .81], [.28, .8], [.38, .84], [.62, .885], [.66, .86], [.44, .76], [.06, .75]], .25, .025, 2), MS, ct, 0, 0, 0); // stepped seat
  for (const s of [-1, 1]) { tube([s * .1, .86, .5], [s * .1, .9, .78], .014, MK, ct); tube([s * .1, .9, .78], [s * .05, .91, .84], .014, MK, ct); } // grab loop
  tube([-.1, .9, .78], [.1, .9, .78], .013, MK, ct);                                                         // loop cross bar
  mk(box(.12, .03, .035), MTail, ct, 0, .885, .93, .7);                                                        // LED tail lamp
  mk(prof([[.86, .8], [.92, .81], [.99, .66], [.96, .62], [.9, .68]], .08, .01), MK, ct, 0, 0, 0);           // plate hanger
  mk(box(.2, .12, .008), MPl, ct, 0, .59, .995, .35); for (const s of [-1, 1]) mk(box(.05, .028, .045), MAmb, ct, s * .1, .77, .95);
  for (const s of [-1, 1]) { mk(box(.09, .02, .035), MB, ct, s * .17, .33, .18); mk(box(.025, .08, .06), MAlu, ct, s * .13, .37, .2); mk(box(.07, .02, .03), MB, ct, s * .15, .42, .52); } // pegs + hangers
  // steering: fork, fairing, screen, lamps, bars
  T0 = [-.32, .95]; RK = .436;
  const tilt = new THREE.Group(); tilt.position.set(0, .95, -.32); tilt.rotation.x = .436; ct.add(tilt);
  const st = B.steer = new THREE.Group(); tilt.add(st);
  for (const s of [-1, 1]) mk(cyl(.021, .021, .46), MC, st, s * .08, -.18, 0);
  mk(box(.22, .03, .08), MB, st, 0, .04, 0); mk(box(.2, .025, .07), MB, st, 0, -.13, 0);                    // yokes
  B.slider = new THREE.Group(); st.add(B.slider); B.slider.position.y = -.73;
  for (const s of [-1, 1]) mk(cyl(.031, .028, .34, 8), MK, B.slider, s * .08, .17, 0);                        // black fork legs
  B.frontW = wheelS(.246, .042, .090, .204, true, .13, true); B.slider.add(B.frontW);
  mk(arc(.295, .32, 1.05 + .436, 2.5 + .436, .1), MF, B.slider, 0, 0, 0);                                     // front fender (paint)
  mk(box(.05, .075, .1), MGold, B.slider, .09, .03, .07);                                                    // gold caliper
  // handlebar cover (turns with the bars): black body, blue pointed visor, slit position lamp, smoked lip, meter on the rear slope
  mk(profSt([[-.46, .9], [-.42, .86], [-.24, .86], [-.17, .93], [-.19, .99], [-.26, 1.03], [-.36, .99]], .2, .015), MK, st, 0, 0, 0);
  mk(taper(profSt([[-.49, .905], [-.4, .99], [-.31, 1.06], [-.285, 1.045], [-.37, .965], [-.47, .885]], .22, .008), [[-.14, .45], [-.05, 1]]), MP, st, 0, 0, 0);
  mk(profSt([[-.33, 1.045], [-.29, 1.085], [-.275, 1.075], [-.3, 1.04]], .16, .005), MVisG, st, 0, 0, 0);
  mkSt(box(.11, .028, .02), MHead, 0, -.468, .888, .35);
  clusterPlane(st, 0, .096, .06, -1.4, .19);
  controls(st, .07, .05, .28, .2, [.27, .2, -.06]);
  rider(ct, [1.08, .3, -.25], [1.45, .18], [.22, 1.16, -.015, -.61, .49], [[.15, .86, .2, .2, .45, .14], [.18, .54, .02, -.2, .42, .11]]);
  B.cam = new THREE.Group(); B.cam.position.set(0, 1.36, .1); ct.add(B.cam);
  B.exh = new THREE.Group(); ct.add(B.exh);
  // stock: black header under the engine into a slim black can with a silver heat shield; aftermarket: shorter, louder cans
  B.buildExh = (s, cf) => {
    B.exh.clear(); const L = [.46, .38, .32][s], Rr = [.058, .052, .048][s], col = [0x17181b, 0x111111, 0x6f7fa8][s], m = cf ? MCF : xstd(col, s ? .35 : .55, s ? .8 : .3);
    tube([.04, .33, -.26], [.07, .16, -.1], .022, MB, B.exh); tube([.07, .16, -.1], [.13, .2, .3], .024, MB, B.exh);
    const an = .5, a = [.15, .23, .32], d = [0, Math.sin(an), Math.cos(an)], at = t => a.map((v, i) => v + d[i] * t), b = at(L);
    tube(a, b, Rr, m, B.exh, 8); tube(b, at(L + .06), Rr * .85, s ? MB : MAlu, B.exh, 8);                     // can + end cap
    if (s === 0) {
      const Q = (t, n) => [a[2] + d[2] * t + Math.sin(an) * n, a[1] + d[1] * t - Math.cos(an) * n];
      mk(prof([Q(-.1, .02), Q(.06, .08), Q(.36, .05), Q(.42, 0), Q(.1, -.02)], .016, .004), MB, B.exh, .155 + Rr, 0, 0); mk(prof([Q(.27, .078), Q(.4, .062), Q(.45, .005), Q(.33, .012)], .018, .004), MAlu, B.exh, .157 + Rr, 0, 0);
    }
    batchExh();
  };
}

/* ---------- sport underbone (Honda Winner X, 2024 PH model = the 2022 "v3" body) ---------- */
// Reference: Honda PH dealer studio shots of all four colours, Top Gear PH launch / track photos, owner's photos (both sides).
// 2,019 x 725 x 1,104 mm, 1,278 mm wheelbase, 795 mm seat, 151 mm clearance, 90/80-17 + 120/70-17. An underbone: the bodywork is
// on the frame, only the small black handlebar cover (stubby smoked visor, meter) turns. Big angular LED headlamp in the nose
// of the front cowl with a black mask above it, a full side fairing each side from the cowl down to a belly pan (black "wing"
// panel in the middle, three vent slits low down), black tunnel, stepped seat, sharp two-level tail with black grab handles
// and a long drooping plate hanger, short fat black can angled up on the right, silver cast pillion-peg hangers and heel
// plates, 5 twin-spoke mags, wave disc + 2-pot caliper in front (right side), rear disc, chain on the left. Fork legs are
// gold on the ABS Premium colours (B.look), black on the others.
const MFkW = std(0x15161a, .34, .3);
function winner(ct) {
  B.G = { rw: .3, rearZ: .645, fork: .73, rake: .445, pivotY: .43, pivotZ: .09, swingX: 0 }; B.wheelCol = 0x16171a; B.cargo = { y: .9, z: .5 }; B.fenderPaint = true; B.decal = MDec;
  B.look = sp => { const gold = sp.lv === 'k' || sp.lv === 'm'; MFkW.color.set(gold ? 0xb8923c : 0x15161a); MFkW.metalness = gold ? .8 : .3; };
  B.rearH = new THREE.Group(); B.rearH.position.set(0, .3, .645); ct.add(B.rearH); B.rearW = wheelS(.257, .045, .120, .212, false, .11); B.rearH.add(B.rearW);
  mk(cyl(.078, .078, .012, 10), MB, B.rearH, -.065, 0, 0, 0, 0, PI / 2);                                       // 44T sprocket
  mk(box(.03, .06, .07), MCal, B.rearH, .095, .1, -.07);                                                       // rear caliper
  mk(arc(.312, .336, 1.3, 2.55, .13), MF, B.rearH, 0, 0, 0);                                                  // inner rear fender (hugger under the tail)
  // double-sided box swingarm + chain (one mesh, stretched pivot->axle each frame)
  B.swing = mk(mergeGeometries([box(.03, .065, 1).translate(.1, 0, 0), box(.03, .065, 1).translate(-.1, 0, 0), box(.012, .012, 1).translate(-.065, .045, 0), box(.012, .012, 1).translate(-.065, -.04, 0), box(.2, .04, .05).translate(0, 0, -.46)]), MK, ct, 0, .365, .37);
  // engine (mostly behind the fairing): crankcase, forward-leaning DOHC head, round clutch cover on the right, generator cover on the left
  mk(prof([[-.06, .5], [.16, .5], [.22, .4], [.18, .24], [-.02, .2], [-.12, .3]], .25, .02), ME, ct, 0, 0, 0);
  mk(prof([[-.3, .5], [-.06, .53], [-.06, .32], [-.27, .35]], .17, .015), MG, ct, 0, 0, 0);
  mk(cyl(.09, .09, .03, 12), ME, ct, .14, .36, .05, 0, 0, PI / 2); mk(cyl(.05, .05, .036, 10), MCov, ct, .14, .36, .05, 0, 0, PI / 2); mk(cyl(.07, .07, .03, 10), ME, ct, -.14, .35, .02, 0, 0, PI / 2);
  mk(box(.2, .2, .035), MGrl, ct, 0, .47, -.4, .1);                                                           // radiator, between the fairing sides
  // bodywork
  mk(taper(prof([[-.715, .655], [-.7, .7], [-.62, .775], [-.5, .86], [-.4, .9], [-.32, .885], [-.25, .78], [-.08, .665], [.08, .61], [.03, .56], [-.26, .5], [-.44, .56], [-.58, .6], [-.68, .62]], .37, .022), [[-.72, .5], [-.6, .86], [-.44, 1], [-.2, 1], [.08, .78]]), MP, ct, 0, 0, 0); // front cowl: headlamp nose to seat wedge
  mk(taper(prof([[-.68, .745], [-.5, .875], [-.38, .915], [-.3, .9], [-.3, .85], [-.4, .86], [-.5, .825], [-.66, .705]], .15, .006), [[-.68, .5], [-.5, 1]]), MK, ct, 0, 0, 0); // black mask / centre panel above the lamp
  mk(prof([[-.34, .9], [-.28, .895], [-.2, .79], [-.05, .685], [.06, .72], [.06, .56], [-.3, .56]], .2, .015), MK, ct, 0, 0, 0); // tunnel: the underbone dip between cowl and seat
  mk(taper(prof([[-.735, .64], [-.7, .715], [-.62, .735], [-.6, .665], [-.66, .625]], .3, .01), [[-.74, .55], [-.6, 1]]), MK, ct, 0, 0, 0); // headlamp housing across the nose
  for (const s of [-1, 1]) {
    mk(prof([[-.52, .6], [-.3, .56], [-.02, .57], [.06, .5], [-.02, .38], [-.14, .24], [-.24, .16], [-.4, .14], [-.47, .3], [-.5, .46]], .045, .012), MP, ct, s * .145, 0, 0); // side fairing down to the belly
    mk(box(.125, .06, .03), MHead, ct, s * .078, .69, -.727, .25, -s * .42, s * .26);                             // LED headlamp eye
    tube([s * .1, .725, -.705], [s * .15, .8, -.58], .009, MHead, ct, 4);                                      // position light line up the cowl edge
    mk(box(.014, .032, .06), MAmb, ct, s * .172, .615, -.49, .5, 0, 0);                                           // turn signal let into the fairing's leading edge
    mk(new THREE.PlaneGeometry(.075, .05), MDec, ct, s * .171, .46, -.24, 0, s * PI / 2, 0);                   // wing badge on the black panel
    mk(prof([[.28, .5], [.47, .575], [.52, .56], [.46, .42], [.4, .4], [.36, .46]], .014, .004), MAlu, ct, s * .13, 0, 0); // silver pillion-peg hanger
    mk(prof([[.12, .43], [.21, .44], [.24, .31], [.15, .28]], .012, .004), MAlu, ct, s * .135, 0, 0);            // silver heel plate
    mk(box(.09, .02, .035), MB, ct, s * .18, .32, .17); mk(box(.07, .02, .03), MB, ct, s * .165, .43, .5);       // rider + pillion pegs
  }
  mk(prof([[-.38, .2], [-.2, .22], [-.1, .2], [-.12, .15], [-.36, .13]], .27, .01), MK, ct, 0, 0, 0);          // belly joint under the engine
  mk(prof([[.04, .77], [.34, .79], [.6, .86], [.68, .845], [.52, .71], [.3, .6], [.12, .56], [.04, .58]], .25, .02), MP, ct, 0, 0, 0); // side cowl
  mk(taper(prof([[.54, .84], [.72, .89], [.85, .913], [.86, .895], [.78, .83], [.62, .77], [.54, .79]], .17, .02), [[.54, 1], [.86, .45]]), MP, ct, 0, 0, 0); // tail, pointed and upswept
  mk(prof([[.04, .66], [.34, .7], [.4, .58], [.3, .48], [.08, .48]], .2, .01), MK, ct, 0, 0, 0);            // frame cover
  mk(prof([[.02, .775], [.06, .81], [.28, .8], [.38, .85], [.64, .905], [.69, .885], [.46, .77], [.06, .75]], .25, .025, 2), MS, ct, 0, 0, 0); // stepped seat (795 mm)
  for (const s of [-1, 1]) { tube([s * .105, .875, .56], [s * .105, .912, .75], .015, MK, ct); tube([s * .105, .912, .75], [s * .06, .93, .84], .015, MK, ct); } // grab handles along the tail
  mk(box(.1, .03, .04), MTail, ct, 0, .895, .85, .6);                                                         // LED tail lamp in the tip
  mk(prof([[.74, .82], [.84, .84], [.86, .76], [1.075, .515], [1.045, .52], [.79, .72]], .1, .01), MK, ct, 0, 0, 0); // long rear fender / plate hanger
  mk(box(.2, .12, .008), MPl, ct, 0, .615, .995, .75); for (const s of [-1, 1]) mk(box(.05, .028, .045), MAmb, ct, s * .11, .75, .90);
  // steering: fork, handlebar cover, bars
  T0 = [-.32, .95]; RK = .445;
  const tilt = new THREE.Group(); tilt.position.set(0, .95, -.32); tilt.rotation.x = .445; ct.add(tilt);
  const st = B.steer = new THREE.Group(); tilt.add(st);
  for (const s of [-1, 1]) mk(cyl(.0155, .0155, .46), MC, st, s * .08, -.18, 0);                              // 31 mm stanchions
  mk(box(.22, .03, .08), MB, st, 0, .04, 0); mk(box(.2, .025, .07), MB, st, 0, -.13, 0);                    // yokes
  B.slider = new THREE.Group(); st.add(B.slider); B.slider.position.y = -.73;
  for (const s of [-1, 1]) { mk(cyl(.029, .027, .2, 8), MFkW, B.slider, s * .08, .24, 0); mk(cyl(.027, .025, .15, 8), MK, B.slider, s * .08, .075, 0); } // fork legs (gold tops on the ABS Premium)
  B.frontW = wheelS(.246, .042, .090, .204, true, .148, true, 'petal'); B.slider.add(B.frontW);                        // 296 mm wave disc
  for (const s of [-1, 1]) mk(prof([[-.025, .05], [-.05, .28], [-.025, .308], [.04, .29], [.015, .065]], .008, .002), MF, B.slider, s * .072, 0, 0); // Winner X studio side: painted fender cheeks run down the fork lowers
  mk(arc(.295, .32, 1.0 + .445, 2.55 + .445, .11), MF, B.slider, 0, 0, 0);                                    // front fender (paint)
  mk(box(.05, .08, .1), MCal, B.slider, .09, .03, .08);                                                      // 2-pot caliper
  mk(profSt([[-.45, .93], [-.42, .88], [-.24, .88], [-.17, .95], [-.19, 1.0], [-.27, 1.045], [-.38, 1.0]], .22, .015), MK, st, 0, 0, 0); // black handlebar cover
  mk(taper(profSt([[-.47, .93], [-.4, 1.0], [-.31, 1.06], [-.285, 1.045], [-.37, .975], [-.45, .905]], .2, .008), [[-.14, .5], [-.05, 1]]), MK, st, 0, 0, 0); // its pointed front
  mk(profSt([[-.35, 1.035], [-.3, 1.095], [-.28, 1.085], [-.3, 1.045]], .17, .005), MVisG, st, 0, 0, 0);       // stubby smoked visor
  clusterPlane(st, 0, .106, .06, -1.4, .19);
  controls(st, .08, .05, .29, .2, [.305, .07, -.05]);
  rider(ct, [1.08, .3, -.25], [1.45, .18], [.22, 1.16, -.015, -.61, .49], [[.15, .86, .2, .2, .45, .14], [.18, .54, .02, -.2, .42, .11]]);
  B.cam = new THREE.Group(); B.cam.position.set(0, 1.36, .1); ct.add(B.cam);
  B.exh = new THREE.Group(); ct.add(B.exh);
  // stock: black header under the engine into a short fat black can with a black shield and end cap; aftermarket: slimmer, louder cans
  B.buildExh = (s, cf) => {
    B.exh.clear(); const L = [.42, .38, .32][s], Rr = [.068, .054, .048][s], col = [0x17181b, 0x111111, 0x6f7fa8][s], m = cf ? MCF : xstd(col, s ? .35 : .6, s ? .8 : .25);
    tube([.04, .33, -.26], [.07, .16, -.1], .022, MB, B.exh); tube([.07, .16, -.1], [.13, .2, .3], .024, MB, B.exh);
    const an = s ? .4 : .52, a = [.155, .25, s ? .3 : .235], d = [0, Math.sin(an), Math.cos(an)], at = t => a.map((v, i) => v + d[i] * t), b = at(L);
    tube(a, b, Rr, m, B.exh, 10); tube(b, at(L + .05), Rr * .8, MB, B.exh, 8); tube(at(-.07), a, Rr * .6, MB, B.exh, 8); // can, end cap, inlet cone
    if (s === 0) {
      const Q = (t, n) => [a[2] + d[2] * t + Math.sin(an) * n, a[1] + d[1] * t - Math.cos(an) * n];
      mk(prof([Q(.02, -.02), Q(.08, -.085), Q(.36, -.08), Q(.41, -.03), Q(.38, .03), Q(.06, .03)], .016, .004), MB, B.exh, .16 + Rr, 0, 0); // black heat shield over the upper outside
    }
    batchExh();
  };
}

/* ---------- Philippine Click125 Standard, 2026 ---------- */
// Model Maker supplies the frame panels. The folded apron is laid out across the
// front elevation so the lens, reflector and painted brow share their seams.
function click125(ct) {
  const f = MESH.frame, rake = f.rake * PI / 180, frontRadius = .1778 + .09 * .80;
  const fork = (f.head[1] - frontRadius) / Math.cos(rake);
  const headZ = f.rearZ - f.wb + fork * Math.sin(rake);
  function group(parent, x, y, z) {
    const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g;
  }
  B.G = { rw: f.rw, rearZ: f.rearZ, fork, rake, pivotZ: f.pivot[0], pivotY: f.pivot[1], swingX: -.102 };
  B.cargo = { y: .861, z: .64 }; B.wheelCol = 0x232429; B.decal = MDec;
  T0 = [headZ, f.head[1]]; RK = rake;
  const crown = group(ct, 0, f.head[1], headZ); crown.rotation.x = rake;
  B.steer = group(crown, 0, 0, 0); B.slider = group(B.steer, 0, -fork, 0);
  hardware.fork(B.steer, B.slider, { usd: false, span: .146, radius: .015, length: fork, travel: .092 });
  B.frontW = hardware.wheel({ rimInches: 14, widthMm: 90, aspect: 80, spokes: 5, plates: [[.054,.10,'petal']] });
  B.slider.add(B.frontW); hardware.caliper(B.slider, .068, TY.dk > 1 ? .122 : .10);
  mk(arc(.261,.278,.98+rake,2.53+rake,.112,8), MF, B.slider, 0,0,0);
  B.rearH = group(ct, 0, f.rw, f.rearZ);
  B.rearW = hardware.wheel({ rimInches: 14, widthMm: 100, aspect: 80, spokes: 5, plates: [[.053,.065,'drum']] });
  B.rearH.add(B.rearW);
  mk(arc(.269,.278,.64,2.69,.115,7), MB, B.rearH, 0,0,0);
  hardware.shock(ct, [-.097,.281,.626], [-.107,.624,.486]);

  // Swing coordinates are normalised along the pivot-to-axle segment by the ride rig.
  const dy = f.rw - f.pivot[1], dz = f.rearZ - f.pivot[0];
  B.swing = group(ct, B.G.swingX, f.pivot[1]+dy/2, f.pivot[0]+dz/2);
  B.swing.rotation.x = -Math.atan2(dy,dz); B.swing.scale.z = Math.hypot(dy,dz);
  mk(prof([[-.56,-.032],[-.53,.061],[-.4,.098],[-.15,.085],[.18,.063],[.41,.086],[.54,.056],[.6,.008],[.55,-.053],[.42,-.077],[-.16,-.059],[-.43,-.081]],.093,.008), MCov,B.swing,0,0,0);
  for (const [z,y] of [[-.44,.046],[-.39,-.055],[.04,.047],[.42,.061],[.5,-.038]])
    mk(cyl(.007,.007,.008,6),MAlu,B.swing,-.048,y,z,0,0,PI/2);
  mk(prof([[-.34,.122],[-.19,.164],[.294,.159],[.466,.101],[.419,.073],[-.174,.083]],.089,.007), MB,B.swing,-.008,0,0);
  mk(prof([[-.52,-.064],[-.53,.048],[-.265,.112],[-.142,.052],[-.163,-.083],[-.38,-.106]],.165,.012), ME,B.swing,.119,0,0);
  mk(cyl(.093,.092,.034,12), MB,B.swing,.214,0,-.31,0,0,PI/2);
  mk(cyl(.076,.076,.006,12), MGrl,B.swing,.234,0,-.31,0,0,PI/2);

  // Triangulated ribbons between matching contours, flat shaded and mirrored.
  function ribbon(side, material, first, second, normal) {
    const positions = [], uvs = [], axis = new THREE.Vector3(side*normal[0],normal[1],normal[2]);
    const point = ([x,y,z]) => new THREE.Vector3(side*x,y,z);
    function tri(a,b,c) {
      if (b.clone().sub(a).cross(c.clone().sub(a)).dot(axis) < 0) [b,c] = [c,b];
      for (const v of [a,b,c]) { positions.push(v.x,v.y,v.z); uvs.push(v.z+1,v.y); }
    }
    for (let i=1; i<first.length; i++) {
      const a=point(first[i-1]), b=point(first[i]), c=point(second[i]), d=point(second[i-1]);
      tri(a,b,c); tri(a,c,d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2)); g.computeVertexNormals();
    mk(g,material,ct,0,0,0);
  }
  const tip = [[0,.612,-.744],[.094,.636,-.713],[.182,.707,-.627],[.207,.79,-.503]];
  const brow = [[0,.695,-.763],[.094,.737,-.706],[.182,.811,-.612],[.207,.891,-.466]];
  const hood = [[0,.924,-.423],[.094,.935,-.407],[.182,.924,-.412],[.207,.891,-.456]];
  const inner = [[0,.859,-.272],[.094,.868,-.275],[.168,.86,-.302],[.19,.811,-.327]];
  for (const side of [-1,1]) {
    ribbon(side,MK,tip,brow,[0,0,-1]);
    ribbon(side,MP,brow,hood,[0,.7,-1]);
    ribbon(side,MB,hood,inner,[0,1,1]);
    ribbon(side,MK,[[0,.735,-.716],[.042,.771,-.651],[.082,.88,-.503]],
      [[0,.93,-.427],[.08,.938,-.416],[.124,.926,-.429]],[0,1,-1]);
    ribbon(side,MHead,[[.016,.64,-.749],[.083,.657,-.729],[.155,.713,-.666]],
      [[.019,.68,-.76],[.091,.709,-.724],[.171,.775,-.643]],[0,0,-1]);
    ribbon(side,MHead,[[.11,.762,-.688],[.163,.819,-.604],[.185,.861,-.536]],
      [[.116,.777,-.682],[.17,.834,-.596],[.19,.871,-.529]],[0,0,-1]);
    const shoulder = [[.182,.707,-.627],[.207,.79,-.503],[.207,.891,-.466],[.19,.811,-.327]];
    const lower = [[.135,.587,-.641],[.194,.533,-.487],[.176,.461,-.411],[.142,.336,-.279]];
    // Return the lens housing into the cheek and wrap its lower lip under the nose.
    const lip = [[0,.595,-.71],[.085,.612,-.681],lower[0],[.176,.706,-.49]];
    ribbon(side,MK,tip,lip,[0,-.5,-1]);
    ribbon(side,MB,lip,[[0,.60,-.619],[.071,.60,-.61],[.119,.582,-.589],[.128,.68,-.455]],[0,-1,0]);
    ribbon(side,MAmb,[[.177,.823,-.601],[.19,.859,-.533]],
      [[.18,.832,-.593],[.191,.868,-.527]],[0,0,-1]);
    ribbon(side,MP,shoulder,lower,[1,0,0]);
    ribbon(side,MB,lower,[[.068,.588,-.62],[.099,.542,-.47],[.104,.458,-.392],[.126,.328,-.262]],[0,-1,0]);
    ribbon(side,MB,[[.203,.741,-.50],[.201,.717,-.472],[.186,.569,-.433]],
      [[.205,.743,-.477],[.201,.703,-.45],[.184,.562,-.421]],[1,0,0]);
    mk(box(.108,.007,.305),MRib,ct,side*.082,.325,-.076);
    mk(new THREE.PlaneGeometry(.115,.024),MDec,ct,side*.169,.719,.556,0,side*(PI/2+.10),side*.16);
    mk(box(.042,.019,.027),MAmb,ct,side*.104,.681,.95);
  }
  // A single sculpted cushion narrows around the rider's knees and at the tail.
  mk(taper(prof([[-.093,.725],[-.059,.756],[.045,.769],[.17,.761],[.285,.77],[.435,.817],[.639,.85],[.754,.851],[.795,.83],[.746,.802],[.373,.746],[.024,.691],[-.064,.695]],.305,.008),
    [[-.101,.53],[.028,.79],[.21,.96],[.49,1],[.688,.86],[.803,.59]]),MS,ct,0,0,0);
  mk(box(.162,.088,.008),MPl,ct,0,.49,.991,.32);
  mk(box(.067,.022,.014),MTail,ct,0,.649,.963);
  // Rider-facing fittings on the inner apron.
  mk(box(.098,.027,.057),MK,ct,-.079,.796,-.249,-.13);
  mk(box(.068,.004,.029),MR,ct,-.079,.811,-.249,-.13);
  mk(box(.024,.01,.007),MAlu,ct,-.077,.771,-.248);
  mk(box(.014,.004,.008),MR,ct,-.077,.772,-.244);
  mk(cyl(.025,.025,.013,10),MAlu,ct,.084,.766,-.246,PI/2);
  mk(box(.014,.003,.01),MK,ct,.084,.766,-.236);
  tube([0,.645,-.238],[0,.618,-.206],.009,MB,ct);
  tube([0,.618,-.206],[0,.634,-.196],.009,MB,ct);
  // Narrow nose, broad meter bezel, then a swept lip facing the rider.
  const cowl = prof([[-.496,.979],[-.452,1.031],[-.38,1.071],[-.328,1.062],[-.264,.99],[-.291,.956],[-.399,.945]],.321,.005);
  mkSt(taper(cowl,[[-.51,.19],[-.453,.56],[-.367,1],[-.264,.80]]),MK,0,0,0);
  const cap = prof([[-.501,.987],[-.448,1.045],[-.383,1.071],[-.34,1.067],[-.375,1.051],[-.455,.997]],.286,.004);
  mkSt(taper(cap,[[-.505,.12],[-.452,.62],[-.38,1],[-.34,.87]]),MP,0,0,0);
  const [meterZ,meterY] = toSt(-.306,1.025);
  clusterPlane(B.steer,0,meterY,meterZ,-.75-rake,.185,.009);
  hardware.controls(B.steer,.147,.025,.2835,.187,[.28,.269,-.058]);
  rider(ct,[1.07,.3,-.1],[1.43,.25],[.25,1.11,0,-.58,.66],[[.14,.84,.12,-.05,.42,.14],[.16,.56,-.12,.08,.44,.11]]);
  B.cam = group(ct,0,1.38,.2);
  B.exh = group(ct,0,0,0);
  B.buildExh = (option, carbonCover) => {
    B.exh.clear();
    const finish = option === 2 ? xstd(0x66758a,.35,.7) : ME;
    tube([.071,.226,.081],[.131,.169,.244],.018,finish,B.exh);
    tube([.131,.169,.244],[.161,.204,.407],.02,finish,B.exh);
    const end = option ? .739 : .827;
    hardware.muffler(B.exh,[.16,.205,.395],[.167,.259,.482],[.174,.392,end],option ? .058 : .077,finish);
    cone([.174,.386,end-.017],[.174,.402,end+.015],.059,.051,MAlu,B.exh,8);
    tube([.174,.398,end+.01],[.174,.407,end+.023],.031,MB,B.exh,8);
    const shield = [[.415,.246],[.469,.298],[end-.059,.416],[end-.009,.393],[end-.049,.337],[.503,.213]];
    mk(prof(shield,.017,.004),carbonCover ? MCF : MK,B.exh,.229,0,0);
    for (const [z,y] of [[.505,.266],[end-.073,.365]])
      mk(cyl(.008,.008,.006,6),MAlu,B.exh,.24,y,z,0,0,PI/2);
    batchExh();
  };
}

/* ---------- supersport (Honda CBR650R) ---------- */
// Full-fairing inline-four. 1,450 mm wheelbase, 25.5° rake, 120/70-17 front (r ≈ .30) and 180/55-17 rear (r ≈ .315),
// 810 mm seat, 1,150 mm tall. Outlines traced from Honda's side photo (PX: photo px at 2x, axles at x 265 / 1140,
// 603 px per metre). Upper fairing, screen, lamps, mirrors and TFT are frame-mounted (they don't turn with the bars),
// gold Showa SFF-BP upside-down fork, black Y-spoke wheels, four stainless headers into a belly muffler.
const pp = a => a.map(([x, y]) => [.72 - (x - 265) / 603, (800 - y) / 603]);
// belly-pan "word": no real branding, just five chunky pseudo-letters (seeded pixel noise with letter-like stems) on a
// tiny canvas, magnified with nearest filtering so it reads as pixelated N64 gibberish
const DEC = (() => { const c = document.createElement('canvas'); c.width = 36; c.height = 9; const g = c.getContext('2d'); let sd = 0x5eed1e;
  const rnd = () => { sd ^= sd << 13; sd ^= sd >>> 17; sd ^= sd << 5; return (sd >>> 0) / 4294967296; };
  g.fillStyle = '#fff';
  for (let k = 0; k < 5; k++) { const x0 = 1 + k * 7;
    for (let y = 1; y < 8; y++) for (let x = 0; x < 5; x++) { const stem = (x === 0 || x === 4) && rnd() < .8, bar = (y === 1 || y === 4 || y === 7) && rnd() < .55; if (stem || bar || rnd() < .12) g.fillRect(x0 + x, y, 1, 1); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; return t; })();
const MDec = new THREE.MeshStandardMaterial({ map: DEC, alphaTest: .5, roughness: .4 });
function supersport(ct) {
  const rw = .315, rake = .445, headY = .92, fz = -.731, fy = .30, fork = (headY - fy) / Math.cos(rake), headZ = fz + fork * Math.sin(rake);
  B.G = { rw, rearZ: .72, fork, rake, pivotY: .505, pivotZ: .28, swingX: 0 }; B.wheelCol = 0x15161a; B.cargo = { y: .84, z: .6 }; B.fenderPaint = true; B.decal = MDec;
  // rear wheel, sprocket (left), caliper (right), hugger
  B.rearH = new THREE.Group(); B.rearH.position.set(0, rw, .72); ct.add(B.rearH); B.rearW = wheelS(.265, .05, .180, .216, false); B.rearH.add(B.rearW);
  mk(cyl(.1, .1, .012, 12), MB, B.rearH, -.085, 0, 0, 0, 0, PI / 2); mk(box(.03, .06, .07), MCal, B.rearH, .1, .09, -.08);
  mk(arc(.33, .35, 1.45, 2.45, .16), MK, B.rearH, 0, 0, 0);
  // cast box swingarm + chain on the left (unit length, stretched pivot -> axle each frame)
  B.swing = mk(mergeGeometries([box(.04, .09, 1).translate(.11, 0, 0), box(.04, .09, 1).translate(-.11, 0, 0), box(.22, .07, .07).translate(0, 0, -.42),
    box(.012, .012, 1).translate(-.085, .05, 0), box(.012, .012, 1).translate(-.085, -.045, 0)]), MK, ct, 0, .4, .5);
  // engine: forward-tilted inline-four block, side covers, radiator
  mk(prof(pp([[560, 420], [600, 385], [660, 362], [840, 372], [885, 420], [875, 520], [845, 600], [700, 632], [600, 610], [560, 540]]), .4, .02), MEng, ct, 0, 0, 0);
  mk(prof(pp([[660, 362], [840, 372], [872, 405], [680, 398]]), .36, .015), MCov, ct, 0, .012, 0);         // cam cover
  for (const [x, y, z, r] of [[.21, .45, .02, .085], [.205, .41, -.1, .055], [-.21, .44, .05, .08]]) mk(cyl(r, r, .03, 10), MCov, ct, x, y, z, 0, 0, PI / 2);
  for (const z of [-.06, -.12, -.18]) mk(box(.41, .012, .03), MCov, ct, 0, .56 - z * .55, z, -.5);            // cylinder block ribs
  mk(box(.42, .26, .05), MGrl, ct, 0, .56, -.43, -.25);                                                      // radiator
  // frame spars, under-seat panel, tank, seats, tail
  mk(prof(pp([[900, 280], [955, 320], [900, 370], [660, 470], [575, 505], [530, 470], [600, 420], [820, 320]]), .34, .015), MK, ct, 0, 0, 0);
  mk(prof(pp([[400, 345], [600, 345], [610, 400], [540, 440], [470, 400]]), .26, .01), MK, ct, 0, 0, 0);
  mk(taper(prof(pp([[600, 300], [650, 240], [720, 205], [800, 198], [870, 222], [905, 255], [895, 300], [870, 345], [780, 345], [650, 348], [605, 340]]), .37, .03, 2), [[-.34, 1], [.164, .74]]), MP, ct, 0, 0, 0);
  mk(prof(pp([[870, 222], [930, 240], [960, 270], [940, 300], [895, 300], [905, 255]]), .26, .015), MK, ct, 0, 0, 0); // tank front / airbox cover
  mk(prof(pp([[410, 298], [470, 304], [560, 310], [605, 300], [615, 345], [560, 352], [420, 348]]), .3, .025, 2), MS, ct, 0, 0, 0); // rider seat
  mk(prof(pp([[228, 230], [300, 236], [370, 248], [398, 268], [400, 300], [380, 298], [300, 272], [240, 255]]), .22, .02), MS, ct, 0, 0, 0); // pillion
  mk(taper(prof(pp([[180, 225], [228, 230], [300, 240], [380, 252], [402, 300], [420, 345], [380, 352], [300, 318], [240, 298], [200, 268]]), .25, .02), [[.46, 1], [.86, .45]]), MP, ct, 0, 0, 0);
  mk(box(.11, .035, .05), MTail, ct, 0, .875, .835, .5);                                                       // LED tail lamp
  mk(prof(pp([[270, 302], [200, 315], [130, 325], [70, 340], [60, 358], [130, 352], [220, 335], [280, 330]]), .1, .01), MK, ct, 0, 0, 0); // hugger / plate arm
  mk(prof(pp([[70, 345], [95, 350], [78, 470], [52, 470]]), .06, .008), MK, ct, 0, 0, 0);
  mk(box(.18, .12, .008), MPl, ct, 0, .63, 1.05, .25); for (const s of [-1, 1]) mk(box(.045, .025, .045), MAmb, ct, s * .1, .76, .96);
  // pegs: rider hangers (alu) + passenger hangers
  for (const s of [-1, 1]) {
    mk(prof(pp([[515, 520], [570, 525], [565, 600], [530, 605]]), .02, .005), MAlu, ct, s * .19, 0, 0); mk(box(.09, .02, .03), MB, ct, s * .23, .37, .27);
    mk(prof(pp([[400, 410], [470, 405], [475, 425], [420, 480], [400, 475]]), .02, .005), MAlu, ct, s * .16, 0, 0); mk(box(.07, .02, .03), MB, ct, s * .19, .54, .46);
  }
  // fairing: side band, lower fairing + belly pan, upper cowl, screen (frame-mounted)
  mk(taper(prof(pp([[860, 350], [960, 335], [1100, 335], [1185, 362], [1090, 425], [990, 470], [900, 470], [850, 440]]), .56, .02), [[-.81, .5], [-.5, 1], [-.27, .82]], [[.5, .82], [.75, 1]]), MP, ct, 0, 0, 0);
  mk(taper(prof(pp([[860, 470], [960, 470], [1060, 445], [1012, 500], [998, 580], [992, 738], [880, 742], [760, 712], [705, 690], [700, 612], [790, 600], [860, 560]]), .46, .02), [[-.48, 1], [0, .84]], [[.1, .66], [.55, 1]]), MP, ct, 0, 0, 0);
  mk(taper(prof(pp([[990, 235], [1060, 200], [1120, 225], [1170, 262], [1205, 305], [1215, 335], [1180, 352], [1100, 340], [990, 348], [960, 330]]), .5, .025), [[-.855, .3], [-.78, .62], [-.6, .9], [-.48, 1]], [[.75, 1], [1.0, .72]]), MP, ct, 0, 0, 0);
  mk(taper(prof(pp([[1000, 215], [1030, 165], [1060, 125], [1085, 120], [1095, 150], [1110, 210], [1060, 215]]), .34, .006), [[-.75, .6], [-.5, 1]], [[.95, 1], [1.16, .55]]), MVis, ct, 0, 0, 0);
  for (const s of [-1, 1]) {
    mk(box(.13, .045, .05), MHead, ct, s * .075, .79, -.8, .3, s * .62, s * .32);                              // twin LED headlamps (slanted eyes)
    mk(box(.09, .012, .02), MHead, ct, s * .085, .835, -.76, .3, s * .62, s * .32);                             // position light strips
    mk(box(.03, .02, .05), MAmb, ct, s * .2, .72, -.72);                                                        // front signals
    tube([s * .19, .99, -.64], [s * .27, 1.07, -.63], .007, MB, ct, 5);                                         // mirror stalks + heads
    mk(prof([[-.045, -.02], [.045, -.026], [.05, .022], [-.04, .03]], .018, .005), MB, ct, s * .29, 1.08, -.63, -.25, PI / 2 + s * .25, 0);
  }
  mk(box(.06, .1, .06), MK, ct, 0, .75, -.85, .3);                                                                 // centre intake between the lamps
  // unbranded pixel 'lettering' on the belly pan, both sides (one decal material)
  for (const s of [-1, 1]) mk(new THREE.PlaneGeometry(.36, .068), MDec, ct, s * .213, .18, -.19, 0, s * (PI / 2 - .077), 0);
  // stainless headers live in B.exh (the full system swaps them)
  // steering: gold USD fork, yokes, clip-ons, front wheel and fender
  T0 = [headZ, headY]; RK = rake;
  const tilt = new THREE.Group(); tilt.position.set(0, headY, headZ); tilt.rotation.x = rake; ct.add(tilt);
  const st = B.steer = new THREE.Group(); tilt.add(st);
  for (const s of [-1, 1]) mk(cyl(.029, .029, .44), MGold, st, s * .1, -.2, 0);
  mk(box(.3, .03, .09), MB, st, 0, .015, 0); mk(box(.28, .03, .08), MB, st, 0, -.13, 0);                     // yokes
  B.slider = new THREE.Group(); st.add(B.slider); B.slider.position.y = -fork;
  for (const s of [-1, 1]) { mk(cyl(.021, .021, .34, 8), MC, B.slider, s * .1, .19, 0); mk(box(.05, .07, .07), MB, B.slider, s * .1, .02, 0); mk(box(.035, .1, .06), MCal, B.slider, s * .108, .1, .1); } // inner tubes, axle feet, radial calipers
  B.frontW = wheelS(.25, .05, .120, .216, true); B.slider.add(B.frontW);
  mk(arc(.315, .335, 1.35 + rake, 2.45 + rake, .13), MF, B.slider, 0, 0, 0);                                  // front fender (body colour)
  controls(st, -.003, .04, .34, .24, null);
  clusterPlane(ct, 0, .995, -.505, -.55, .2);                                                                   // 5" TFT
  // rider: sporty crouch, hands on the clip-ons, knees on the tank, feet on rear-set pegs
  rider(ct, [1.07, .133, -.7], [1.42, -.1], [.23, 1.075, -.22, -.77, .5], [[.17, .785, .14, -.56, .42, .14], [.19, .53, .132, -.7, .42, .11]]);
  B.cam = new THREE.Group(); B.cam.position.set(0, 1.34, -.08); ct.add(B.cam);
  B.exh = new THREE.Group(); ct.add(B.exh);
  // stock: 4 headers sweep down in front of the engine into a collector and the short silver belly box;
  // slip-on / full system: link pipe to a side can on the right (full system: heat-blued titanium headers)
  B.buildExh = (s, cf) => {
    B.exh.clear(); const hm = s === 2 ? xstd(0x8a7f9a, .3, .85) : MAlu;
    for (const x of [-.12, -.04, .04, .12]) { tube([x, .6, -.31], [x * .9, .3, -.4], .019, hm, B.exh); tube([x * .9, .3, -.4], [x * .5, .17, -.25], .019, hm, B.exh); tube([x * .5, .17, -.25], [.03, .17, -.06], .02, hm, B.exh); }
    if (s === 0) {
      mk(prof(pp([[430, 615], [470, 598], [650, 640], [690, 690], [665, 705], [440, 660]]), .17, .015), cf ? MCF : MAlu, B.exh, .04, 0, 0);
      mk(box(.12, .05, .02), MB, B.exh, .04, .29, .45, .5);
    } else {
      const L = [0, .34, .3][s], Rr = [0, .056, .05][s], m = cf ? MCF : xstd([0, 0x9a9ea4, 0x6f7fa8][s], .3, .85);
      tube([.03, .17, -.06], [.06, .19, .12], .03, hm, B.exh); tube([.06, .19, .12], [.15, .29, .34], .028, hm, B.exh);
      const a = [.15, .29, .34], d = [0, Math.sin(.25), Math.cos(.25)], b = a.map((v, i) => v + d[i] * L);
      tube(a, b, Rr, m, B.exh, 8); tube(b, b.map((v, i) => v + d[i] * .04), Rr * .75, MB, B.exh, 8);
    }
    batchExh();
  };
}

/* ---------- hyperbike (Kawasaki Ninja H2) ---------- */
// Body panels and their frame datums live in the Model Maker file data/models/ninjah2.json.
// cone from a (radius r0) to b (radius r1)
function cone(a, b, r0, r1, m, par, seg = 8) {
  const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), L = D.length(), o = mk(cyl(r1, r0, L, seg), m, par, 0, 0, 0);
  o.position.copy(A).addScaledVector(D, .5); o.quaternion.setFromUnitVectors(UP, D.normalize()); return o;
}
const MFrm = std(0x3fae2a, .36, .45); MFrm.userData.cc = .9; MFrm.userData.ccr = .07;
const hardware = createBikeParts({ THREE, mk, cyl, box, tube, cone, rod, tyre, wheelFaces, controls,
  materials: { black: MB, chrome: MC, alu: MAlu, cal: MCal, metal: ME, glass: MVisG } });

function ninjaH2(ct, variant) {
  const f = MESH.frame, track = variant === 1, rake = f.rake * PI / 180;
  const frontRadius = .2159 + .120 * .70, fork = (f.head[1] - frontRadius) / Math.cos(rake);
  const headZ = f.rearZ - f.wb + Math.sin(rake) * fork;
  const group = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  B.G = { rw: f.rw, rearZ: f.rearZ, fork, rake, pivotY: f.pivot[1], pivotZ: f.pivot[0], swingX: 0 };
  B.decal = MDec; B.cargo = { y: .966, z: .69 }; B.wheelCol = 0x1a1c20; B.rimCol = 0x659940; B.calCol = 0x989798;
  RK = rake; T0 = [headZ, f.head[1]];
  const crown = group(ct, 0, f.head[1], headZ); crown.rotation.x = rake;
  B.steer = group(crown, 0, 0, 0); B.slider = group(B.steer, 0, -fork, 0);
  hardware.fork(B.steer, B.slider, { usd: true, span: .203, radius: .0215, length: fork, travel: .12 });
  B.frontW = hardware.wheel({ rimInches: 17, widthMm: 120, aspect: 70, spokes: 5, plates: [[-.078,.165,'disc'],[.078,.165,'disc']] });
  B.slider.add(B.frontW);
  for (const sign of [-1, 1]) hardware.caliper(B.slider, sign * .085, TY.dk > 1 ? .2013 : .165);
  mk(arc(.311,.323, .98 + rake, 2.58 + rake, .137, 14), MF, B.slider, 0, 0, 0);
  B.rearH = group(ct, 0, f.rw, f.rearZ);
  B.rearW = hardware.wheel({ rimInches: 17, widthMm: 200, aspect: 55, spokes: 5, plates: [[.086,.125,'disc']] });
  B.rearH.add(B.rearW); hardware.caliper(B.rearH, .09, TY.dk > 1 ? .1525 : .125);
  B.swing = group(ct, 0, (f.rw + f.pivot[1]) / 2, (f.rearZ + f.pivot[0]) / 2);
  const rise = f.rw - f.pivot[1], run = f.rearZ - f.pivot[0];
  B.swing.rotation.x = -Math.atan2(rise, run); B.swing.scale.z = Math.hypot(rise, run);
  tube([-.079,0,-.49],[-.138,.017,.21],.049,MAlu,B.swing,8);
  tube([-.138,.017,.21],[-.135,0,.5],.043,MAlu,B.swing,8);
  mk(cyl(.069,.064,.201,14), MAlu, B.rearH, -.052,0,0,0,0,PI/2);
  hardware.chain(B.swing, B.rearH, -.156, .105);
  hardware.shock(ct, [0,.414,.188], [0,.704,.28], { link: [0,.393,.287] });
  for (const sign of [-1, 1]) {
    mk(box(.005,.011,.11), MDec, ct, sign*.217,.755,-.486,-.25,sign*.10,0);
    const nodes = [[.088,.861,-.418],[.178,.803,-.203],[.19,.687,-.169],[.177,.767,.028],[.18,.597,.079],[.144,.718,.207],[.138,.45,.118]];
    for (const [i,j] of [[0,1],[0,2],[1,2],[1,3],[2,3],[2,4],[3,4],[3,5],[4,5],[4,6],[5,6]]) {
      const point = k => [sign*nodes[k][0],nodes[k][1],nodes[k][2]];
      tube(point(i),point(j),.0125,MFrm,ct,8);
    }
    tube([sign*.14,.513,.129],[sign*.193,.406,.249],.019,MAlu,ct);
    tube([sign*.181,.407,.249],[sign*.248,.407,.249],.012,MGrip,ct);
    if (track) mk(box(.13,.014,.123), MCF, ct, sign*.26,.793,-.612,.09,sign*.14,sign*.09);
  }
  hardware.controls(B.steer, .008,.051,.304,.226,track ? null : TY.mir ? [.323,.143,-.167] : null);
  if (!track && !TY.mir) {
    hardware.mirrors(ct, [.168,.938,-.635], [.329,1.018,-.619]);
    for (const s of [-1,1]) mk(box(.063,.009,.008), MAmb, ct, s*.331,1.013,-.646);
  }
  if (!track) {
    tube([0,.924,.766],[0,.669,.974],.018,MB,ct);
    mk(box(.172,.101,.009), MPl,ct,0,.66,.971,.24);
    for (const s of [-1,1]) mk(box(.039,.023,.039), MAmb,ct,s*.094,.733,.925);
  }
  clusterPlane(ct,0,.972,-.478,-.62,.192,.012);
  rider(ct,[1.072,.155,-.69],[1.421,-.09],[.284,1.074,-.215,-.76,.49],[[.169,.79,.154,-.55,.42,.14],[.205,.614,.137,-.70,.42,.11]]);
  B.cam = group(ct,0,1.345,-.077);
  B.exh = group(ct,0,0,0);
  B.buildExh = (option, carbonCover) => {
    B.exh.clear();
    const finish = option === 2 ? xstd(0x938a9c,.32,.84) : MAlu;
    for (const x of [-.112,-.038,.038,.112]) {
      const elbow = [x,.311,-.359], collector = [x*.35,.161,-.123];
      tube([x,.554,-.275],elbow,.019,finish,B.exh,10);
      tube(elbow,collector,.019,finish,B.exh,10);
      tube(collector,[.091,.163,.107],.02,finish,B.exh,10);
    }
    const inlet = [.181,.241,.272];
    tube([.091,.163,.107],inlet,.036,finish,B.exh,10);
    hardware.muffler(B.exh,inlet,[.222,.376,.585],[.229,.518,.851],option || track ? .063 : .097,carbonCover ? MCF : finish);
    if (!option && !track) {
      const shield = prof([[.397,.294],[.57,.338],[.845,.484],[.822,.522],[.722,.511],[.506,.38]],.014,.004);
      mk(shield,carbonCover ? MCF : MB,B.exh,.30,0,0);
    }
    batchExh();
  };
}

// Draw-call diet (Build 8.2). Every plain-coloured part of the bike (all MeshStandardMaterials without a texture, plus
// the livery-painted panels and carbon parts) is drawn by ONE material, MT: each source material becomes an entry in a
// small uniform palette (colour, roughness, metalness, emissive, texture mode), and every vertex carries its entry's
// index ('pal'). The bike's animated groups (steering, fork slider, wheels, rear hub, swingarm, levers, throttle) become
// the bones of one SkinnedMesh, so the whole bike is a single draw with the parts still moving exactly as before (main.js
// keeps animating the same groups). The source materials stay the garage's handles: carbon()/colour changes edit them
// and syncPal() copies them into the palette (no shader recompiles; switching bikes reuses the same shaders too).
// Leftovers with their own textures (grille, plate, floor mat, decal, cluster) are merged per material per group.
const PN = 48, PA = [], PB = [], PE = [], PAL = new Map();
for (let i = 0; i < PN; i++) { PA.push(new THREE.Vector4(1, 1, 1, .5)); PB.push(new THREE.Vector4()); PE.push(new THREE.Vector4()); }
function writePal(m, i) { const c = m.color, e = m.emissive, k = m.emissiveIntensity; PA[i].set(c.r, c.g, c.b, m.roughness); PB[i].set(m.metalness, m === MSpr ? 4 : m === MWF ? 3 : m.map === LIV.t ? 1 : m.map === CF ? 2 : 0, m.userData.cc || 0, m.userData.ccr || .06); PE[i].set(e.r * k, e.g * k, e.b * k, 0); }
function palIdx(m) { let i = PAL.get(m); if (i === undefined) { if (PAL.size >= PN) console.warn('bike palette full (PN): a material shares the last entry'); i = Math.min(PAL.size, PN - 1); PAL.set(m, i); writePal(m, i); } return i; }
function syncPal() { for (const [m, i] of PAL) writePal(m, i); }
const palable = m => m.isMeshStandardMaterial && !m.vertexColors && !m.transparent && !m.alphaTest && (!m.map || m.map === LIV.t || m.map === CF);
// palMat(): the palette material for one set of palette arrays + livery texture. MT is the ridden bike's; remote
// players (snapshot() below) get their own frozen copy (same shader code, so three reuses the compiled program).
function palMat(PA, PB, PE, lt) {
  const uA = uniformArray(PA, 'vec4'), uB = uniformArray(PB, 'vec4'), uE = uniformArray(PE, 'vec4');
  const m = Q.lite ? new THREE.MeshStandardNodeMaterial() : new THREE.MeshPhysicalNodeMaterial(), i = attribute('pal', 'float').add(.5).toInt(), a = uA.element(i), b = uB.element(i), u = uv();
  const liv = texture(lt, u.mul(vec2(1 / (LZ1 - LZ0), 1 / (LY1 - LY0))).add(vec2(-LZ0 / (LZ1 - LZ0), -LY0 / (LY1 - LY0)))), cf = texture(CF, u.mul(4));
  // wheel faces (mode 3, see "flat wheel faces"): the colour comes from palette entries 0 / 1 / 2 by the texture's R / G / B, black = dark parts
  const wt = texture(WTX, u), isW = b.y.equal(3), wsum = wt.r.add(wt.g).add(wt.b).min(1), wk = float(1).sub(wsum);
  const ent = j => uA.element(j).rgb.mul(select(uB.element(j).y.greaterThan(1.5), cf.rgb, vec3(1))), wmix = (f, dark) => f(0).mul(wt.r).add(f(1).mul(wt.g)).add(f(2).mul(wt.b)).add(float(dark).mul(wk));
  m.colorNode = select(isW, ent(0).mul(wt.r).add(ent(1).mul(wt.g)).add(ent(2).mul(wt.b)).add(vec3(WDARK.r, WDARK.g, WDARK.b).mul(wk)), a.rgb.mul(select(b.y.equal(2), cf.rgb, select(b.y.equal(1), liv.rgb, vec3(1)))));
  m.roughnessNode = select(isW, wmix(j => uA.element(j).w, .6), a.w); m.metalnessNode = select(isW, wmix(j => uB.element(j).x, .3), b.x); m.emissiveNode = uE.element(i).rgb;
  if (m.isMeshPhysicalNodeMaterial) { m.clearcoatNode = select(isW, wmix(j => uB.element(j).z, 0), b.z); m.clearcoatRoughnessNode = select(isW, wmix(j => uB.element(j).w, .1), b.w); } // lacquer (see coat())
  m.maskNode = select(b.y.greaterThan(2.5), step(.4, wt.a), float(1)); return probeLit(m); // + light probes (probefig.js)
}
const WDARK = new THREE.Color(0x14161a), MT = palMat(PA, PB, PE, LIV.t);
// one mesh's geometry in the frame `rel` (a Matrix4 from its world to the target), with pal (+ bone) attributes
function palGeo(o, rel, bone) {
  const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, g = new THREE.BufferGeometry(), n = src.attributes.position.count;
  g.setAttribute('position', src.attributes.position.clone()); g.setAttribute('normal', src.attributes.normal.clone());
  g.setAttribute('uv', src.attributes.uv ? src.attributes.uv.clone() : new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(rel, o.matrixWorld));
  g.setAttribute('pal', new THREE.BufferAttribute(new Float32Array(n).fill(palIdx(o.material)), 1));
  if (bone !== undefined) { const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4); for (let k = 0; k < n; k++) { si[k * 4] = bone; sw[k * 4] = 1; } g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); }
  return g;
}
// exhaust: rebuilt on garage changes, one plain palette mesh (casts its own shadow)
let EXF = null; // garage Pipe finish [colour, roughness, metal] (applyLook), or null = each builder's own
const XC = new Map(), xstd = (c, r, mt) => { const k = c + '/' + r + '/' + mt; let m = XC.get(k); if (!m) XC.set(k, m = std(c, r, mt)); return m; };
function batchExh() {
  const L = B.exh.children.filter(o => o.isMesh); if (!L.length) return; B.exh.updateMatrixWorld(true);
  if (EXF) for (const o of L) { const m = o.material; if (m !== MB && m !== MK && m !== MR && m !== MCF && m.isMeshStandardMaterial && !m.map && !m.emissive.getHex()) o.material = xstd(...EXF); } // the black header / brackets and carbon stay
  const inv = new THREE.Matrix4().copy(B.exh.matrixWorld).invert(), m = new THREE.Mesh(mergeGeometries(L.map(o => palGeo(o, inv))), MT);
  m.castShadow = !!B.castSh; m.userData.pk = 1; for (const o of L) { B.exh.remove(o); o.geometry.dispose(); } B.exh.add(m); // pk: the local bike's light probes (rebuilt after buildModel's tagging; snapshot() resets it)
}
function batchBike() {
  // the swingarm mesh is rescaled every frame: its transform moves to an empty group (still B.swing) that becomes a bone
  const sw = new THREE.Group(), sm = B.swing; sw.position.copy(sm.position); sw.quaternion.copy(sm.quaternion); sw.scale.copy(sm.scale); sm.parent.add(sw); sw.add(sm); sm.position.set(0, 0, 0); sm.quaternion.identity(); sm.scale.set(1, 1, 1); B.swing = sw;
  const bones = [B.ct, B.steer, B.slider, B.frontW, B.rearW, B.rearH, sw, B.thrG, B.brkL, B.cluL], bi = new Map(bones.map((b, i) => [b, i]));
  B.root.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(B.ct.matrixWorld).invert(), skip = new Set(B.rider), L = [], parts = [];
  B.ct.traverse(o => { if (o === B.exh) return; if (o.isMesh && !skip.has(o) && palable(o.material) && !(o.parent === B.exh)) L.push(o); });
  for (const o of L) { let p = o.parent; while (!bi.has(p)) p = p.parent; parts.push(palGeo(o, inv, bi.get(p))); o.parent.remove(o); o.geometry.dispose(); }
  const m = new THREE.SkinnedMesh(mergeGeometries(parts), MT); m.castShadow = true; m.frustumCulled = false; B.ct.add(m);
  m.bind(new THREE.Skeleton(bones)); B.skin = m;
}
function mergeList(L, par) {
  const g = mergeGeometries(L.map(o => { o.updateMatrix(); return (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrix); }));
  const m = new THREE.Mesh(g, L[0].material); m.castShadow = true; par.add(m); for (const o of L) { par.remove(o); o.geometry.dispose(); } return m;
}
function mergeStatic(par, skip) {
  const by = new Map();
  for (const o of [...par.children]) {
    if (o.isGroup) { if (o !== B.exh) mergeStatic(o, skip); continue; }
    if (!o.isMesh || o.isSkinnedMesh || skip.has(o) || o.material.map === cluTex) continue;
    if (!by.has(o.material)) by.set(o.material, []); by.get(o.material).push(o);
  }
  for (const L of by.values()) if (L.length > 1) mergeList(L, par);
}
/* ---------- step-through underbone (Suzuki Smash 115 / Smash Fi 115) ---------- */
// The Smash Fi (Nov 2023) keeps the Smash 115 body: new decals, a sportier meter and muffler, an engine heat guard.
// 17" wheels (80/90-17 rear ≈ 0.285 m radius), 1,240 mm wheelbase, ~26° rake, 750 mm seat, near-horizontal single up
// front. Reference: painted handlebar cover with the headlamp and meter, slim legshield that runs down into the front
// fender line, low black spine (the step-through), long side covers sweeping up to a small tail, silver heat-shielded
// muffler, black chain case. v = trim: 0 spoke wheels + drum/drum, 1 spokes + front disc, 2 five-spoke mags + front disc.
// The "Smash" side script and the front badge are pseudo-letter decals (MDec), not real lettering.
function wheelWire(R, t, rim, drum, disc, width) {
  const g = new THREE.Group(), f = tyre(g, R, t, width);
  wheelFaces(g, { rim, lip: .012, n: 16, w: .007, to: 0, r0: .045, r1: rim - .005, sc: 'B', hub: 0, hc: 'R', plates: [[-.04, drum, 'drum'], [.04, drum, 'drum'], ...(disc ? [[.05, disc, 'disc']] : [])] }, f);
  return g;
}
function underbone(ct, v, sf = 0) { // sf: Rusi Surf 125 (maker's side + front pictures): black 5-spoke mags + front disc, black tail with a stripe,
  // position lamps in the legshield, no visor, long chrome muffler
  const rw = .285, rake = .454, headY = .9, fork = (headY - rw) / Math.cos(rake), headZ = -.62 + fork * Math.sin(rake);
  B.G = { rw, rearZ: .62, fork, rake, pivotY: .37, pivotZ: .06, swingX: 0 }; B.wheelCol = v === 2 ? 0x1c1d21 : 0xc3c8cd; B.cargo = { y: .86, z: .62 };
  B.fenderPaint = true; B.decal = MDec; B.halo = true; // halogen bulb
  const width = front => sf ? (front ? .0635 : .06985) : (front ? .070 : .080);
  const wheel = front => v === 2 ? wheelG(.25, .035, .215, 5, .034, false, front ? .11 : 0, {}, width(front)) : wheelWire(.25, .035, .215, front ? .06 : .075, front && v ? .11 : 0, width(front));
  B.rearH = new THREE.Group(); B.rearH.position.set(0, rw, .62); ct.add(B.rearH); B.rearW = wheel(false); B.rearH.add(B.rearW);
  if (v === 2) mk(cyl(.075, .075, .08, 10), MAlu, B.rearH, 0, 0, 0, 0, 0, PI / 2);                         // rear drum on the mag
  mk(arc(.305, .33, 1.3, 2.5, .1), MK, B.rearH, 0, 0, 0);                                                   // rear hugger
  // swingarm + enclosed chain case on the left (one mesh, stretched pivot->axle each frame)
  B.swing = mk(mergeGeometries([box(.03, .05, 1).translate(.09, 0, 0), box(.05, .1, 1).translate(-.085, .01, 0), box(.2, .035, .05).translate(0, 0, -.46)]), MK, ct, 0, .33, .34);
  for (const s of [-1, 1]) { rod([s * .09, .33, .6], [s * .09, .72, .46], .012, MC); tube([s * .09, .4, .57], [s * .09, .64, .49], .028, s > 0 ? MC : MB, ct, 8); } // twin shocks
  // engine: near-horizontal cylinder pointing forward, finned, crankcase with the round clutch cover (right), kick lever
  mk(prof([[-.12, .44], [.14, .45], [.2, .34], [.16, .2], [-.02, .17], [-.14, .24]], .24, .02), ME, ct, 0, 0, 0);
  mk(prof([[-.36, .37], [-.1, .43], [-.1, .26], [-.34, .26]], .16, .015), MG, ct, 0, 0, 0);
  for (const z of [-.16, -.21, -.26, -.31]) mk(box(.19, .17, .012), MG, ct, 0, .33, z);
  mk(cyl(.085, .085, .03, 10), MCov, ct, .135, .32, .04, 0, 0, PI / 2); mk(cyl(.06, .06, .02, 8), MAlu, ct, -.13, .33, .02, 0, 0, PI / 2);
  tube([.15, .33, .14], [.17, .45, .3], .012, MC, ct, 5); mk(box(.03, .02, .08), MB, ct, .17, .45, .34);       // kick starter
  for (const s of [-1, 1]) { mk(box(.09, .02, .035), MB, ct, s * .17, .3, .14); mk(box(.025, .07, .05), MAlu, ct, s * .13, .33, .14); } // pegs
  mk(box(.03, .02, .22), MC, ct, -.17, .32, .08, .1);                                                       // heel-toe gear pedal
  if (!sf) mk(prof([[-.3, .37], [-.12, .43], [-.06, .36], [-.1, .27], [-.28, .27]], .012, .004), MB, ct, .135, 0, 0);  // Smash Fi heat guard over the leg side of the cylinder
  // bodywork
  // 11.99 accuracy round: the legshield is slim and swept back (down the fork line, then a fin running back past the cylinder), not an upright slab
  const front = prof([[-.27, .98], [-.4, .95], [-.5, .84], [-.525, .7], [-.47, .56], [-.36, .46], [-.22, .385], [-.1, .36], [-.08, .43], [-.2, .5], [-.255, .62], [-.23, .76], [-.24, .9]], .32, .025);
  mk(taper(front, [[-.54, .62], [-.35, 1]]), MP, ct, 0, 0, 0);                                                  // front legshield cowl
  mk(prof([[-.25, .92], [-.23, .76], [-.255, .62], [-.2, .5], [-.14, .5], [-.18, .62], [-.17, .78], [-.2, .92]], .29, .015), MK, ct, 0, 0, 0); // inner legshield
  mk(prof([[-.24, .82], [-.08, .58], [.1, .53], [.14, .62], [-.03, .67], [-.18, .86]], .15, .015), MK, ct, 0, 0, 0); // low spine cover (the step-through)
  mk(taper(prof([[.0, .6], [.04, .73], [.3, .77], [.6, .81], [.9, .88], [.98, .875], [.87, .75], [.55, .62], [.3, .53], [.08, .5]], .27, .025), [[.5, 1], [.98, .55]]), MP, ct, 0, 0, 0); // side covers
  mk(prof([[.06, .51], [.3, .54], [.44, .47], [.32, .38], [.08, .41]], .22, .01), MK, ct, 0, 0, 0);            // lower frame cover
  mk(prof([[.0, .74], [.04, .8], [.3, .815], [.43, .805], [.58, .84], [.8, .88], [.84, .86], [.58, .79], [.02, .72]], .26, .025, 2), MS, ct, 0, 0, 0); // seat: thick, a step up to the pillion, rising to the tail
  for (const s of [-1, 1]) tube([s * .12, .81, .62], [s * .1, .885, .9], .014, MC, ct); mk(box(.22, .025, .04), MC, ct, 0, .89, .91); // grab rail
  mk(box(.14, .04, .03), MTail, ct, 0, .85, .98, .6); for (const s of [-1, 1]) mk(box(.04, .03, .04), MAmb, ct, s * .1, .815, .945);
  mk(prof([[.86, .76], [.96, .8], [1.02, .6], [.98, .55], [.91, .64]], .1, .01), MK, ct, 0, 0, 0);               // plate hanger
  mk(box(.18, .1, .008), MPl, ct, 0, .57, 1.01, .3);
  for (const s of [-1, 1]) { mk(new THREE.PlaneGeometry(.26, .05), MDec, ct, s * .138, .69, .4, 0, s * PI / 2, 0); mk(box(.04, .03, .04), MAmb, ct, s * .14, .87, -.44); } // side script, front signals
  if (sf) for (const s of [-1, 1]) mk(box(.04, .055, .02), MHead, ct, s * .075, .73, -.522, .15, 0, s * .25); // position lamps
  mk(new THREE.PlaneGeometry(.12, .025), MDec, ct, 0, .78, -.522, .21, PI, 0);                                  // front badge
  // steering: fork, painted handlebar cover with the headlamp and meter
  T0 = [headZ, headY]; RK = rake;
  const tilt = new THREE.Group(); tilt.position.set(0, headY, headZ); tilt.rotation.x = rake; ct.add(tilt);
  const st = B.steer = new THREE.Group(); tilt.add(st);
  for (const s of [-1, 1]) mk(cyl(.018, .018, .42), MC, st, s * .07, -.2, 0);
  mk(box(.18, .025, .07), MB, st, 0, -.1, 0);
  B.slider = new THREE.Group(); st.add(B.slider); B.slider.position.y = -fork;
  for (const s of [-1, 1]) mk(cyl(.027, .025, .3, 8), MAlu, B.slider, s * .07, .15, 0);
  B.frontW = wheel(true); B.slider.add(B.frontW);
  mk(arc(.3, .325, 1.05 + rake, 2.45 + rake, .1), MF, B.slider, 0, 0, 0);                                     // front fender (body colour)
  if (v) mk(box(.045, .07, .09), MCal, B.slider, .08, .03, .06);                                                // disc caliper
  mk(profSt([[-.24, 1.05], [-.36, 1.085], [-.5, 1.065], [-.58, 1.01], [-.585, .93], [-.45, .945], [-.3, .985], [-.23, 1.0]], .3, .022), MP, st, 0, 0, 0); // handlebar cover (tall front face for the lamp)
  mk(profSt([[-.585, .93], [-.53, .885], [-.42, .885], [-.29, .94], [-.45, .945]], .2, .012), MK, st, 0, 0, 0); // black lower cover
  if (!sf) mk(profSt([[-.42, 1.06], [-.52, 1.035], [-.56, 1.0], [-.5, 1.1], [-.44, 1.12]], .16, .008), MVisG, st, 0, 0, 0); // small visor
  mkSt(box(.18, .085, .02), MC, 0, -.612, .97, .1); mkSt(box(.15, .06, .02), MHead, 0, -.62, .97, .1);          // headlamp
  clusterPlane(st, 0, .19, .0, -1.0, .22);
  controls(st, .16, .06, .3, .2, [.28, .2, -.04], true);
  rider(ct, [1.1, .28, -.12], [1.46, .24], [.24, 1.17, 0, -.59, .5], [[.14, .79, .125, -.38, .38, .14], [.16, .51, .025, -.4, .39, .11]]);
  B.cam = new THREE.Group(); B.cam.position.set(0, 1.34, .15); ct.add(B.cam);
  B.exh = new THREE.Group(); ct.add(B.exh);
  // stock: header from the head down under the engine into a long silver can with a chrome heat guard; aftermarket: shorter, louder
  B.buildExh = (s, cf) => {
    B.exh.clear(); const L = [sf ? .6 : .48, .38, .32][s], Rr = [sf ? .045 : .05, .047, .045][s], col = [sf ? 0xd5dae0 : 0x9aa0a8, 0x111111, 0x6f7fa8][s], m = cf ? MCF : xstd(col, s ? .35 : sf ? .2 : .4, s ? .8 : sf ? 1 : .6), MH = sf ? MC : MB;
    tube([.04, .3, -.34], [.06, .13, -.2], .018, MH, B.exh); tube([.06, .13, -.2], [.145, .17, .16], .02, MH, B.exh);
    const an = sf && !s ? .12 : .3, a = [.155, .19, .2], d = [0, Math.sin(an), Math.cos(an)], at = t => a.map((v, i) => v + d[i] * t), b = at(L);
    tube(a, b, Rr, m, B.exh, 8); tube(b, at(L + .05), Rr * .8, s ? MB : MC, B.exh, 8);
    if (s === 0) { const Q = (t, n) => [a[2] + d[2] * t + Math.sin(an) * n, a[1] + d[1] * t - Math.cos(an) * n]; mk(prof([Q(-.08, .03), Q(.04, .07), Q(.34, .06), Q(.38, 0), Q(.06, -.02)], .014, .004), MC, B.exh, .158 + Rr, 0, 0); }
    batchExh();
  };
}

// MP Surf 125. The 800 px right elevation is levelled through its axle centres.
// Side stations come from the photo. Transverse sections use Rusi's head-on view.
function surf(ct) {
  const f = MESH.frame, rim = 17*.0254/2, sectionF = 2.5*.0254, sectionR = 2.75*.0254;
  const station = (x,u,v) => [x, f.rw + (408 + (u-158)*8/524 - v)*f.wb/524, f.rearZ - (u-158)*f.wb/524];
  const group = (parent,x,y,z) => {
    const g = new THREE.Group(); g.position.set(x,y,z); parent.add(g); return g;
  };
  RK = f.rake*PI/180;
  const fork = (f.head[1]-rim-sectionF)/Math.cos(RK);
  T0 = [f.rearZ-f.wb+fork*Math.sin(RK), f.head[1]];
  B.G = { rw:f.rw, rearZ:f.rearZ, fork, rake:RK, pivotZ:f.pivot[0], pivotY:f.pivot[1], swingX:0 };
  B.wheelCol = 0x191a1c; B.calCol = 0xb68e47; B.fenderPaint = true; B.halo = true;
  B.cargo = { y:.849, z:.798 }; B.decal = MDec;
  B.rearH = group(ct,0,f.rw,f.rearZ);
  const crown = group(ct,0,T0[1],T0[0]); crown.rotation.x = RK;
  B.steer = group(crown,0,0,0); B.slider = group(B.steer,0,-fork,0);
  B.rearW = wheelG(rim+sectionR/2,sectionR/2,rim,5,.024,false,0,{plates:[[.043,.068,'drum'],[-.043,.068,'drum']]},sectionR);
  B.frontW = wheelG(rim+sectionF/2,sectionF/2,rim,5,.024,false,.103,{wave:true},sectionF);
  B.rearH.add(B.rearW); B.slider.add(B.frontW);
  hardware.fork(B.steer,B.slider,{span:.154,radius:.017,length:fork,travel:.116});
  hardware.caliper(B.slider,.071,TY.dk>1 ? .126 : .103);
  const dy = f.rw-f.pivot[1], dz = f.rearZ-f.pivot[0];
  B.swing = group(ct,0,f.pivot[1]+dy/2,f.pivot[0]+dz/2);
  B.swing.rotation.x = -Math.atan2(dy,dz); B.swing.scale.z = Math.hypot(dy,dz);
  for (const side of [-1,1]) {
    mk(box(.031,.047,1.05),MAlu,B.swing,side*.085,0,0);
    hardware.shock(ct,station(side*.099,157,401),station(side*.105,187,281));
  }
  hardware.chain(B.swing,B.rearH,-.073,.069);
  mk(prof([[-.53,.055],[-.45,.087],[.36,.082],[.54,.049],[.47,.038],[-.44,.046]],.042,.003),MB,B.swing,-.077,0,0);

  // Join corresponding vertices of successive sections. Keep a separate facet normal per triangle.
  function surface(parent, material, faces) {
    const vertices = [];
    for (const face of faces) for (let i=2;i<face.length;i++) vertices.push(...face[0],...face[i-1],...face[i]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3)); geo.computeVertexNormals();
    // Coordinates are authored in frame space, even for shells carried by the steering or fork.
    const mesh = mk(geo,material,ct,0,0,0);
    if (parent !== ct) parent.attach(mesh);
  }
  function strip(parent,mat,a,b) {
    const faces = [];
    for (let i=1;i<a.length;i++) faces.push([a[i-1],b[i-1],b[i],a[i]]);
    surface(parent,mat,faces);
  }
  // Each transverse section runs left to right, with raised shoulders and a crowned centreline.
  function crownPanel(parent,mat,rows,closed) {
    let last;
    for (const [u,top,bottom,w] of rows) {
      const edge = top+(bottom-top)*.22;
      const section = [[-w*.84,bottom],[-w,edge],[-w*.66,top+1],[0,top],[w*.66,top+1],[w,edge],[w*.84,bottom]].map(([x,v])=>station(x,u,v));
      if (closed) section.push(section[0]);
      if (last) strip(parent,mat,section,last);
      else surface(parent,mat,[section.slice(0,7).reverse()]);
      last = section;
    }
    surface(parent,mat,[last.slice(0,7)]);
  }
  crownPanel(ct,MS,[[68,177,189,.043],[97,179,200,.102],[175,185,213,.128],[255,198,231,.135],
    [327,201,238,.116],[364,200,237,.089],[383,211,235,.063],[389,226,230,.032]],true);
  crownPanel(B.slider,MF,[[574,263,315,.038],[603,246,295,.064],[631,244,281,.069],
    [668,249,270,.066],[706,264,276,.052],[737,282,285,.024]],false);

  // Half-sections across the nose, ordered from front centre to rear centre.
  function shell(parent,rows,mats,frontSplit,lenses) {
    for (const side of [-1,1]) {
      const rings = rows.map(([v,nose,cheek,rear,w])=>[
        station(0,nose,v),station(side*w*frontSplit,nose-(nose-cheek)*.32,v-2),
        station(side*w,cheek,v),station(side*w*.83,rear+4,v+1),station(0,rear,v)
      ]);
      const face = points => side>0 ? points : points.slice().reverse();
      surface(parent,mats[0],[face(rings[0].slice().reverse()),face(rings.at(-1))]);
      for (let j=1;j<rings.length;j++) for (let i=0;i<4;i++) {
        const a=rings[j-1][i], b=rings[j-1][i+1], c=rings[j][i+1], d=rings[j][i];
        const patch=[a,b,c,d], lamp=lenses?.(j,i);
        if (lamp) {
          // Inset the lens inside its painted surround on the same face, with no coplanar overlay.
          const interp=(s,t)=>a.map((v,k)=>(1-t)*(v*(1-s)+b[k]*s)+t*(d[k]*(1-s)+c[k]*s));
          const inset=lamp.points.map(([s,t])=>interp(s,t));
          for (let k=0;k<4;k++) surface(parent,mats[i],[face([patch[k],patch[(k+1)%4],inset[(k+1)%4],inset[k]])]);
          surface(parent,lamp.mat,[face(inset)]);
        } else surface(parent,mats[i],[face(patch)]);
      }
    }
  }
  const apron=[[153,532,524,499,.057],[175,572,550,505,.104],[194,597,570,513,.147],
    [230,638,587,518,.166],[251,607,569,504,.144],[270,570,543,490,.097]];
  shell(ct,apron,[MP,MP,MP,MB],.38,(j,i)=>j===3 && i===1 ?
    {mat:MSil,points:[[.09,.85],[.93,.12],[.95,.65],[.12,.98]]} : null);
  const nacelle=[[64,531,518,501,.072],[75,548,530,492,.121],[90,556,535,480,.151],
    [133,568,542,465,.146],[151,537,515,474,.091]];
  shell(B.steer,nacelle,[MP,MP,MK,MB],.69,(j,i)=>j===3 && i<2 ?
    {mat:MHead,points:[[i===0?0:.02,.05],[.99,.10],[i===0?.99:.64,.84],[i===0?0:.02,.96]]} : null);
  const [,meterHeight,meterStation] = station(0,500,86);
  const [meterZ,meterY] = toSt(meterStation,meterHeight);
  clusterPlane(B.steer,0,meterY,meterZ,-.74-RK,.159,.009);
  const [,gripHeight,gripStation] = station(0,486,117);
  const [barZ,barY] = toSt(gripStation,gripHeight);
  tube([0,0,0],[0,barY,barZ],.021,MB,B.steer);
  hardware.controls(B.steer,barY,barZ,.278,.184,[.30,.159,-.037],true);
  const plate = station(0,39,288);
  mk(box(.153,.084,.005),MPl,ct,...plate,-.62);
  // A narrow shadow under the apron seam and the raised central crest follow its V.
  for (const side of [-1,1]) {
    const p=(x,u,v)=>station(side*x,u,v);
    const seam=[p(0,633,237),p(.093,618,235),p(.103,611,236),p(0,631,240)];
    const crest=[p(0,590,188),p(.012,585,185),p(.009,590,190),p(0,595,193)];
    surface(ct,MB,[side>0 ? seam : seam.reverse()]);
    surface(ct,MAlu,[side>0 ? crest : crest.reverse()]);
  }
  for (const s of [-1,1]) {
    const [x,y,z]=station(s*.127,226,255);
    mk(new THREE.PlaneGeometry(.19,.03),MDec,ct,x,y,z,0,s*PI/2,-s*.29);
  }
  rider(ct,[1.077,.255,-.12],[1.438,.214],[.235,1.14,-.008,-.59,.48],
    [[.142,.801,.101,-.38,.38,.14],[.16,.522,.004,-.4,.39,.11]]);
  B.cam=group(ct,0,1.34,.15);
  B.exh=group(ct,0,0,0);
  B.buildExh=(stage,carbon)=>{
    B.exh.clear();
    const bend=[[.05,468,396],[.062,466,430],[.083,446,446],[.131,400,450],[.147,343,448]];
    const curve=new THREE.CatmullRomCurve3(bend.map(p=>new THREE.Vector3(...station(...p))));
    mk(new THREE.TubeGeometry(curve,10,.015,6,false),MC,B.exh,0,0,0);
    const outletU=[25,101,144][stage], radius=[.053,.047,.04][stage];
    const inlet=station(.147,343,448), shoulder=station(.153,246,431), exit=station(.163,outletU,398);
    const finish=carbon ? MCF : [MC,MB,MCov][stage];
    cone(inlet,shoulder,.018,.031,finish,B.exh,10); cone(shoulder,exit,.031,radius,finish,B.exh,12);
    const lip=station(.163,outletU-3,397);
    cone(exit,lip,radius,radius*.91,finish,B.exh,12);
    tube(lip,station(.163,outletU-4,397),radius*.55,MB,B.exh,10); batchExh();
  };
}

/* ---------- utility single (Honda TMX Supremo) + PH tricycle sidecar ---------- */
// 18" spoke wheels (80/100-18, 90/90-18 ≈ 0.31 m radius), 1,306 mm wheelbase, ~27° rake, 782 mm seat. Reference photos:
// painted teardrop tank with an arrow stripe, black side covers, long flat seat, black rear carrier, upright finned single with
// silver cases, long chrome muffler with a heat shield, silver front fender, drum hubs both ends, small black headlamp cowl with a
// chrome-rimmed lamp, amber signals on stalks, round dials. The tank badge is a pseudo-letter decal (MDec).
// v = 1: the tricycle sidecar on the right (the owner's own rig): stainless body on a diamond-plate floor, rounded nose with a
// framed windscreen and black band, red vinyl bench, stainless roof on four posts with a signboard (gibberish letters) and a top
// rail, wire grille on the bike side, spare-wheel cover on the back, stainless fender over its own wheel, chrome bumpers.
const MSS = std(0xd3d7dc, .34, .55), MDia = std(0xb0b4ba, .55, .5), MGls = new THREE.MeshStandardMaterial({ color: 0x9fb4c4, roughness: .05, metalness: .2, transparent: true, opacity: .28, depthWrite: false }), MVin = std(0xc81c1c, .45, .05), MSil = std(0xb3b8bf, .35, .75),
  MDecY = new THREE.MeshStandardMaterial({ map: DEC, alphaTest: .5, roughness: .4, color: 0xf2b632 });
MVin.userData.cc = .35; MVin.userData.ccr = .25; // vinyl bench: a thin satin sheen
// Generic: any bike whose data/bikes/<id>.json has a "sidecar" block and a part option with sc: 1 gets it. The body is
// built in its own group, slid along z (dz) so it centres on the bike's wheelbase; the struts run from the bike's own
// frame points (sidecar.struts: [x, y, z, y on the sidecar wall], ct coordinates) to the sidecar's bike-side wall.
function sidecar(ct, mt, wb) {
  const dz = mt.dz ?? (B.G.rearZ - wb / 2 + .033); B.scDz = dz; // .033: the body below is laid out round the TMX's wheelbase centre
  const g = new THREE.Group(); g.position.z = dz; ct.add(g);
  for (const [x, y, z, sy] of mt.struts) tube([x, y, z], [.5, sy, z], .022, MK, ct);
  ct = g;
  const X0 = .5, X1 = 1.44, XC = (X0 + X1) / 2, W = X1 - X0, ZF = -.62, ZB = .56, NR = W / 2;
  mk(box(W, .05, ZB - ZF), MDia, ct, XC, .31, (ZF + ZB) / 2);                                                  // diamond-plate floor
  mk(new THREE.CylinderGeometry(NR, NR, .62, 10, 1, false, PI / 2, PI), MSS, ct, XC, .62, ZF);               // rounded nose
  mk(new THREE.CircleGeometry(NR, 10, PI, PI).rotateX(-PI / 2), MDia, ct, XC, .315, ZF);                       // nose floor
  mk(new THREE.CylinderGeometry(NR + .015, NR + .015, .14, 10, 1, true, PI / 2, PI), MK, ct, XC, .86, ZF);    // black band
  mk(box(.03, .6, ZB - ZF), MSS, ct, X1, .62, (ZF + ZB) / 2);                                                  // outer wall
  mk(box(.03, .4, ZB - ZF), MSS, ct, X0, .52, (ZF + ZB) / 2);                                                  // bike-side wall
  mk(box(W, .74, .03), MSS, ct, XC, .69, ZB);                                                                   // back panel
  mk(cyl(.2, .2, .02, 10), MSil, ct, XC, .74, ZB + .025, PI / 2); mk(cyl(.07, .07, .03, 8), MSS, ct, XC, .74, ZB + .035, PI / 2); // spare-wheel cover
  // windscreen: frame on the nose, smoked glass, posts up to the roof
  mk(box(W - .1, .04, .04), MSS, ct, XC, .95, ZF - .02); mk(box(W - .1, .04, .04), MSS, ct, XC, 1.32, ZF + .06);
  mk(box(W - .14, .36, .01), MGls, ct, XC, 1.135, ZF + .02, -.2);
  for (const x of [X0 + .02, X1 - .02]) { tube([x, .93, ZF - .02], [x, 1.56, ZF + .14], .018, MSS, ct); tube([x, .9, ZB - .02], [x, 1.56, ZB - .02], .018, MSS, ct); }
  // roof, signboard, top rail
  mk(box(W + .12, .04, ZB - ZF + .36), MSS, ct, XC, 1.58, (ZF + ZB) / 2 - .04);
  mk(box(W - .1, .12, .03), MK, ct, XC, 1.5, ZF + .13); mk(new THREE.PlaneGeometry(.66, .08), MDecY, ct, XC, 1.5, ZF + .113, 0, PI, 0);
  for (const x of [X0 + .06, X1 - .06]) { tube([x, 1.6, ZF + .1], [x, 1.68, ZF + .2], .01, MSS, ct); tube([x, 1.68, ZF + .2], [x, 1.68, ZB - .1], .01, MSS, ct); tube([x, 1.68, ZB - .1], [x, 1.6, ZB], .01, MSS, ct); }
  tube([X0 + .06, 1.68, ZB - .1], [X1 - .06, 1.68, ZB - .1], .01, MSS, ct); tube([X0 + .06, 1.68, ZF + .2], [X1 - .06, 1.68, ZF + .2], .01, MSS, ct);
  // wire grille on the bike side (zig-zag stainless rods)
  for (let i = 0; i < 6; i++) { const z0 = ZF + .1 + i * .18; tube([X0, .74, z0], [X0, 1.0, z0 + .09], .006, MSS, ct, 4); tube([X0, 1.0, z0 + .09], [X0, .74, z0 + .18], .006, MSS, ct, 4); }
  tube([X0, 1.0, ZF + .1], [X0, 1.0, ZB - .06], .01, MSS, ct);
  // bench + backrest, red vinyl
  mk(box(W - .08, .1, .36), MVin, ct, XC, .52, ZB - .23); mk(box(W - .08, .4, .08), MVin, ct, XC, .8, ZB - .06, -.12);
  mk(box(W - .08, .16, .3), MSS, ct, XC, .4, ZB - .23);                                                          // bench base
  // its own wheel under a stainless fender (no brake), its axle tube to the outer wall
  const wx = 1.5, wz = .08, wr = .28; mk(new THREE.TorusGeometry(wr - .04, .04, 6, 18), MR, ct, wx, wr, wz, 0, PI / 2); mk(cyl(.07, .07, .1, 8), MAlu, ct, wx, wr, wz, 0, 0, PI / 2);
  mk(arc(wr + .03, wr + .06, .25, 2.9, .18), MSS, ct, wx, wr, wz);
  tube([X1, .32, wz], [wx, wr, wz], .025, MK, ct);
  // chrome bumpers, nose lamps
  for (const y of [.36, .45]) { tube([X0 + .05, y, ZB + .08], [X1 - .05, y, ZB + .08], .02, MC, ct); }
  for (const x of [X0 + .1, X1 - .1]) mk(cyl(.03, .03, .02, 8), MAmb, ct, x, .8, ZF - Math.sqrt(NR * NR - (x - XC) ** 2) - .005, PI / 2);
}
// TC 125 right elevation. Frame stations and body profiles share the studio photo's axle datum.
function macho(ct) {
  const f = MESH.frame, rim = 17 * .0254 / 2, frontSection = 2.75 * .0254, rearSection = 3 * .0254;
  RK = f.rake * PI / 180;
  const fork = (f.head[1] - rim - frontSection) / Math.cos(RK);
  T0 = [f.rearZ - f.wb + fork * Math.sin(RK), f.head[1]];
  B.G = { rw: f.rw, rearZ: f.rearZ, rake: RK, fork, pivotZ: f.pivot[0], pivotY: f.pivot[1], swingX: 0 };
  B.cargo = { y: .831, z: .9 }; B.wheelCol = 0xc3c8cd; B.halo = true;
  const group = (parent, x, y, z) => {
    const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g;
  };
  const wheel = (section, drum) => wheelWire(rim + section / 2, section / 2, rim, drum, 0, section);
  B.rearH = group(ct, 0, f.rw, f.rearZ);
  B.rearW = wheel(rearSection, .079); B.rearH.add(B.rearW);
  const dy = f.rw - f.pivot[1], dz = f.rearZ - f.pivot[0];
  B.swing = group(ct, 0, f.pivot[1] + dy / 2, f.pivot[0] + dz / 2);
  B.swing.rotation.x = -Math.atan2(dy, dz); B.swing.scale.z = Math.hypot(dy, dz);
  for (const s of [-1, 1]) {
    mk(box(.03, .039, 1.04), MK, B.swing, s * .091, 0, 0);
    hardware.shock(ct, [s*.105,.299,.621], [s*.107,.632,.554]);
  }
  hardware.chain(B.swing, B.rearH, -.073, .078);
  mk(prof([[-.52,.052],[-.46,.085],[.46,.087],[.55,.058],[.41,.043]],.046,.003), MK, B.swing,-.076,0,0);

  const crown = group(ct, 0, T0[1], T0[0]); crown.rotation.x = RK;
  B.steer = group(crown, 0, 0, 0); B.slider = group(B.steer, 0, -fork, 0);
  B.frontW = wheel(frontSection, .081); B.slider.add(B.frontW);
  hardware.fork(B.steer, B.slider, { span:.152, radius:.016, travel:.119, length:fork });
  for (const s of [-1, 1]) {
    const pleats = Array.from({ length: 17 }, (_, i) => new THREE.Vector2(i%2 ? .032 : .024, i*.0115));
    mk(new THREE.LatheGeometry(pleats, 6), MR, B.steer, s*.076,.208-fork,0);
    tube([s*.068,.012,0],[s*.063,.192,.234],.006,MC,B.slider);
    tube([s*.053,.004,.018],[s*.051,.073,.09],.005,MAlu,B.slider);
  }
  // Rolled fender lip and shallow transverse crown on one open shell.
  const fender = [[.292,-.052],[.302,-.051],[.312,-.031],[.315,0],[.312,.031],[.302,.051],[.292,.052]];
  mk(new THREE.LatheGeometry(fender.map(([r,x]) => new THREE.Vector2(r,x)), 12, RK-.14, 2.31),
    MF, B.slider,0,0,0,0,0,PI/2);
  B.look = sp => {
    if (!sp.cff) { MF.color.copy(MC.color); MF.roughness = MC.roughness; MF.metalness = MC.metalness; }
    if (!sp.sprC) MSpr.color.set(0xbac1c4);
    if (!sp.ec) MCov.color.set(0xb4b9bf);
  };
  clusterPlane(B.steer,0,.066,-.012,-1.04,.165);
  for (const s of [-1,1]) tube([s*.046,.015,0],[s*.13,.093,.093],.011,MC,B.steer);
  controls(B.steer,.093,.093,.305,.197,[.324,.165,-.025]);
  rider(ct,[1.052,.27,-.1],[1.422,.22],[.25,1.132,-.01,-.45,.47],
    [[.15,.762,.11,-.35,.36,.14],[.17,.457,.035,-.42,.51,.11]]);
  B.cam = group(ct,0,1.325,.18);

  if (!macho.badges) {
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 96;
    const c = canvas.getContext('2d'); c.fillStyle = '#f3c22a'; c.textAlign = 'center';
    c.font = 'italic 900 46px sans-serif'; c.fillText('R U S I',128,41);
    c.font = 'italic bold 39px sans-serif'; c.fillText('TC 125',128,88);
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    macho.badges = new THREE.MeshStandardMaterial({ map, alphaTest:.4, roughness:.42 });
  }
  B.decal = macho.badges;
  for (const side of [-1,1]) {
    for (const [x,y,z,w,h,row] of [[.144,.762,-.067,.235,.042,1],[.116,.58,.302,.146,.032,0]]) {
      const geo = new THREE.PlaneGeometry(w,h), uv = geo.attributes.uv;
      for (let i=0; i<uv.count; i++) uv.setY(i,(uv.getY(i)+row)/2);
      mk(geo,B.decal,ct,side*x,y,z,0,side*PI/2,side*.09);
    }
  }

  // Head and barrel have separate fin stacks, pitched together along the cylinder axis.
  const barrel = group(ct,0,.402,-.016); barrel.rotation.x = -.245;
  for (let i=0; i<10; i++) {
    const w = i<6 ? .163 : .184, d = i<6 ? .14 : .151;
    mk(cyl(1,1,.007,8).scale(w/2,1,d/2), MAlu,barrel,0,i*.019,0);
  }
  tube([.066,.592,-.091],[.095,.518,-.03],.004,MB,ct);
  mk(cyl(.023,.023,.105), MAlu,ct,0,.446,.09,0,0,PI/2);

  B.exh = group(ct,0,0,0);
  B.buildExh = (stage, cf) => {
    B.exh.clear();
    const bend = [[.074,.5,-.138],[.104,.476,-.19],[.121,.436,-.211],[.131,.395,-.209],
      [.144,.28,-.16],[.149,.215,-.11],[.151,.187,-.046],[.153,.18,.116]];
    const header = new THREE.CatmullRomCurve3(bend.map(p => new THREE.Vector3(...p)));
    mk(new THREE.TubeGeometry(header, 12, .017, 6, false),MC,B.exh,0,0,0);
    const end = [.156, [.258,.246,.242][stage], [.879,.626,.498][stage]];
    const shell = cf ? MCF : [MC,MB,MCov][stage];
    cone(bend.at(-1), [.155,.193,.253], .018,.028,shell,B.exh,12);
    cone([.155,.193,.253],end,.028,.047,shell,B.exh,12);
    const tip = [end[0],end[1]+.002,end[2]+.013];
    cone(end,tip,.046,.044,shell,B.exh,12);
    tube(tip,[tip[0],tip[1],tip[2]+.002],.026,MB,B.exh,10);
    batchExh();
  };
}

// Barako II G. Stations use the 800 px Kawasaki electric-start right elevation.
// Both axles lie on the same game datum after removing the photo's slight tilt.
function barako(ct) {
  const f = MESH.frame, scale = f.wb/497, rim = 17*.0254/2, section = 3*.0254;
  const at = (x,u,v) => [x, f.rw+(451+(u-186)*14/497-v)*scale, f.rearZ-(u-186)*scale];
  const group = (parent,x,y,z) => {
    const g = new THREE.Group(); g.position.set(x,y,z); parent.add(g); return g;
  };
  RK = f.rake*PI/180; T0 = f.head;
  const fork = (f.head[1]-f.rw)/Math.cos(RK);
  B.G = { rw:f.rw, rearZ:f.rearZ, fork, rake:RK, pivotY:f.pivot[1], pivotZ:f.pivot[0], swingX:0 };
  B.cargo = { y:at(0,40,233)[1], z:at(0,40,233)[2] }; B.halo = true;
  B.fenderPaint = true; B.wheelCol = 0xc6c9cb;
  B.rearH = group(ct,0,f.rw,f.rearZ);
  const wheel = () => wheelWire(rim+section/2,section/2,rim,.075,0,section);
  B.rearW = wheel(); B.rearH.add(B.rearW);
  const dy = f.rw-f.pivot[1], dz = f.rearZ-f.pivot[0];
  B.swing = group(ct,0,f.pivot[1]+dy/2,f.pivot[0]+dz/2);
  B.swing.rotation.x = -Math.atan2(dy,dz); B.swing.scale.z = Math.hypot(dy,dz);
  for (const side of [-1,1]) {
    mk(box(.03,.045,1.04),MK,B.swing,side*.093,0,0);
    for (const [u,v] of [[170,201],[198,231]]) {
      const lower=at(side*.106,u,436), upper=at(side*.106,v,314);
      rod(lower,upper,.011,MC);
      const axis = new THREE.Vector3(...upper).sub(new THREE.Vector3(...lower));
      const neck = new THREE.Vector3(...upper).addScaledVector(axis,-.28);
      const body = mk(new THREE.CylinderGeometry(.026,.026,axis.length()*.56,6,1,true),MK,ct,neck.x,neck.y,neck.z);
      body.quaternion.setFromUnitVectors(UP,axis.normalize());
    }
  }
  hardware.chain(B.swing,B.rearH,-.075,.083);
  mk(prof([[-.54,.045],[-.46,.079],[.38,.092],[.55,.059],[.49,.046],[-.43,.046]],.048,0),MK,B.swing,-.079,0,0);
  const crown = group(ct,0,T0[1],T0[0]); crown.rotation.x = RK;
  B.steer = group(crown,0,0,0); B.slider = group(B.steer,0,-fork,0);
  B.frontW = wheel(); B.slider.add(B.frontW);
  const sleeve = (parent,x,y,z,r,length,material) =>
    mk(new THREE.CylinderGeometry(r,r,length,8,1,true),material,parent,x,y,z);
  for (const y of [.004,-.108]) mk(box(.192,.02,.059),MAlu,B.steer,0,y,0);
  tube(at(0,554,245),at(0,549,305),.029,MK,ct);
  tube(at(0,549,305),at(0,575,274),.022,MK,ct);
  const bellows = Array.from({length:15},(_,i)=>new THREE.Vector2(i%2 ? .033 : .025,i*.0125));
  for (const s of [-1,1]) {
    sleeve(B.steer,s*.074,-.25,0,.017,.50,MC);
    sleeve(B.slider,s*.074,.159,0,.025,.318,MAlu);
    mk(cyl(.029,.029,.018,6),MAlu,B.slider,s*.074,0,0,0,0,PI/2);
    mk(new THREE.LatheGeometry(bellows,6),MR,B.steer,s*.074,.31-fork,0);
    tube([s*.068,.016,0],[s*.058,.244,.167],.005,MAlu,B.slider,5);
  }
  const lip = [[.298,-.053],[.315,-.052],[.324,0],[.315,.052],[.298,.053]];
  mk(new THREE.LatheGeometry(lip.map(p=>new THREE.Vector2(...p)),12,RK-.24,2.65),MF,B.slider,0,0,0,0,0,PI/2);

  // Closed cross-sections give the tank and saddle a crown, broad flanks and tucked lower edges.
  function shell(parent,material,rows) {
    const vertices = [];
    const tri = (a,b,c) => vertices.push(...a,...b,...c);
    let prev;
    for (const [u,top,bottom,width] of rows) {
      const depth = bottom-top;
      const ring = [[0,top],[.73,top+.035*depth],[1,top+.22*depth],[1,bottom-.25*depth],
        [.79,bottom],[0,bottom],[-.79,bottom],[-1,bottom-.25*depth],[-1,top+.22*depth],[-.73,top+.035*depth]]
        .map(([x,v])=>at(x*width,u,v));
      if (prev) for (let i=0;i<ring.length;i++) {
        const j=(i+1)%ring.length; tri(ring[i],prev[i],prev[j]); tri(ring[i],prev[j],ring[j]);
      } else for (let i=1;i<ring.length-1;i++) tri(ring[0],ring[i+1],ring[i]);
      prev=ring;
    }
    for (let i=1;i<prev.length-1;i++) tri(prev[0],prev[i],prev[i+1]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3)); g.computeVertexNormals();
    const mesh = mk(g,material,ct,0,0,0); if (parent!==ct) parent.attach(mesh);
  }
  shell(ct,MS,[[81,248,272,.094],[91,234,284,.122],[135,239,290,.136],[205,246,297,.136],
    [279,258,302,.128],[321,263,305,.11],[347,261,303,.093],[370,259,269,.063]]);
  shell(ct,MP,[[345,302,312,.092],[371,267,315,.126],[397,250,315,.147],[469,236,318,.147],
    [510,231,319,.142],[532,233,312,.112],[548,249,285,.066]]);
  const cap = at(0,493,230);
  mk(cyl(.045,.047,.012,10),MK,ct,...cap,.06);
  mk(cyl(.027,.03,.005,8),MCov,ct,0,cap[1]+.007,cap[2],.06);

  // The blunted nose of the bikini fairing surrounds a recessed rectangular reflector.
  shell(B.steer,MK,[[580,167,195,.054],[597,159,239,.093],[615,154,263,.117],
    [640,176,272,.123],[662,197,266,.119],[674,211,217,.094]]);
  function frontPanel(mat,width,height,u,v) {
    const [x,y,z] = at(0,u,v); mkSt(box(width,height,.009),mat,x,z,y,-.19);
  }
  frontPanel(MB,.211,.122,669,236); frontPanel(MAlu,.190,.102,672,236); frontPanel(MHead,.177,.089,674,236);
  const [,meterY,meterZ] = at(0,590,196), [mz,my] = toSt(meterZ,meterY);
  clusterPlane(B.steer,0,my,mz,-.8-RK,.157,.008);
  const [,gripY,gripZ] = at(0,514,171), [gz,gy] = toSt(gripZ,gripY);
  for (const s of [-1,1]) tube([s*.04,.024,.004],[s*.18,gy,gz],.011,MC,B.steer,6);
  controls(B.steer,gy,gz,.3425,.237,[.326,.193,-.045]);
  const plate = at(0,58,356); mk(box(.148,.087,.006),MPl,ct,...plate,-.48);
  rider(ct,[1.075,.285,-.105],[1.447,.23],[.25,1.141,-.004,-.47,.47],
    [[.151,.791,.13,-.35,.36,.14],[.17,.493,.048,-.42,.51,.11]]);
  B.cam = group(ct,0,1.349,.18);

  const barrel = group(ct,...at(0,441,411)); barrel.rotation.x=-.235;
  for (let i=0;i<8;i++) {
    const head=i>4, w=head ? .18 : .153, d=head ? .157 : .142;
    mk(cyl(1,1,.007,6).scale(w*.58,1,d*.58),MAlu,barrel,0,i*.024,0);
  }
  tube(at(.084,466,349),at(.081,499,375),.004,MB,ct,5);
  B.look = sp => { if (!sp.ec) MCov.color.set(0xb6babd); };
  if (!barako.badges) {
    const canvas=document.createElement('canvas'); canvas.width=256; canvas.height=192;
    const c=canvas.getContext('2d'); c.textAlign='center'; c.fillStyle='#efefeb';
    c.font='italic 900 59px sans-serif'; c.save(); c.translate(128,0); c.scale(1.75,1); c.fillText('175',0,55); c.restore();
    c.font='italic bold 39px sans-serif'; c.fillText('BARAKO II',128,115);
    c.font='bold 39px sans-serif'; c.fillText('Kawasaki',128,177);
    const map=new THREE.CanvasTexture(canvas); map.colorSpace=THREE.SRGBColorSpace;
    barako.badges=new THREE.MeshStandardMaterial({map,alphaTest:.4,roughness:.48});
  }
  B.decal=barako.badges;
  for (const s of [-1,1]) for (const [x,u,v,w,h,row,angle] of
    [[.1365,159,274,.215,.064,2,-.093],[.1475,435,282,.198,.036,1,-.022],[.1195,332,340,.168,.038,0,-.04]]) {
    const g=new THREE.PlaneGeometry(w,h), uv=g.attributes.uv;
    for (let i=0;i<uv.count;i++) uv.setY(i,(uv.getY(i)+row)/3);
    mk(g,B.decal,ct,...at(s*x,u,v),0,s*PI/2,s*angle);
  }
  B.exh=group(ct,0,0,0);
  B.buildExh=(stage,carbon)=>{
    B.exh.clear();
    const path=[[.054,489,370],[.08,510,378],[.10,523,409],[.114,520,449],
      [.119,505,480],[.129,478,492],[.143,422,493],[.148,355,488]];
    const curve=new THREE.CatmullRomCurve3(path.map(p=>new THREE.Vector3(...at(...p))));
    mk(new THREE.TubeGeometry(curve,10,.019,6,false),ME,B.exh,0,0,0);
    const endU=[76,145,196][stage], start=at(.148,355,488), shoulder=at(.16,244,474), end=at(.17,endU,444);
    const body=stage===2 ? MCov : MK;
    cone(start,shoulder,.022,.051,body,B.exh,10); cone(shoulder,end,.051,.055,body,B.exh,10);
    const outlet=at(.17,endU-3,443); cone(end,outlet,.055,.049,body,B.exh,10);
    tube(outlet,at(.17,endU-4,443),.029,MB,B.exh,8);
    const guard=[[354,480],[268,455],[245,450],[241,483],[257,499],[318,496],[352,493]].map(([u,v])=>{
      const [,y,z]=at(0,u,v); return [z,y];
    });
    mk(prof(guard,.012,.003),carbon ? MCF : MSil,B.exh,.203,0,0);
    for (let i=0;i<3;i++) mk(box(.002,.032,.008),MB,B.exh,...at(.211,269+i*11,478),-.62);
    batchExh();
  };
}

function tmx(ct, v, m = 0) { // v: unused (the sidecar is generic now, see buildModel). m: 1 = Macho 125, 2 = Barako II 175
  // Barako (Kawasaki's side + 3/4 photos): 3.00-17 both ends, 1,250 mm wheelbase, two shocks per side, black frame / carrier / megaphone
  // muffler with a silver heat shield, painted front fender, fork gaiters, square lamp in a black bikini cowl, "175" on the seat
  const bk = m === 2, rw = bk ? .295 : m ? .29 : .31, rake = .47, headY = 1.0, fZ = bk ? -.63 : m ? -.64 : -.686, fork = (headY - rw) / Math.cos(rake), headZ = fZ + fork * Math.sin(rake);
  B.G = { rw, rearZ: .62, fork, rake, pivotY: .37, pivotZ: .1, swingX: 0 }; B.wheelCol = 0xc3c8cd; B.cargo = { y: .97, z: .52 }; B.decal = MDec; B.halo = true; if (bk) B.fenderPaint = true;
  const wheel = front => bk ? wheelWire(.255, .04, .215, .075, 0, .0762) : m ? wheelWire(.255, .035, .215, front ? .07 : .075, 0, front ? .06985 : .0762) : wheelWire(.27, .04, .23, front ? .078 : .082, 0, front ? .080 : .090);
  B.rearH = new THREE.Group(); B.rearH.position.set(0, rw, .62); ct.add(B.rearH); B.rearW = wheel(false); B.rearH.add(B.rearW);
  mk(cyl(.085, .085, .012, 10), MB, B.rearH, -.07, 0, 0, 0, 0, PI / 2);                                       // sprocket
  // swingarm (tubes) + top chain guard on the left (one mesh, stretched pivot->axle each frame)
  B.swing = mk(mergeGeometries([box(.03, .045, 1).translate(.1, 0, 0), box(.03, .045, 1).translate(-.1, 0, 0), box(.05, .02, .9).translate(-.075, .06, .02), box(.22, .035, .05).translate(0, 0, -.46)]), MK, ct, 0, .33, .36);
  for (const s of [-1, 1]) { rod([s * .11, .36, .6], [s * .11, .8, .44], .012, MC); tube([s * .11, .42, .575], [s * .11, .68, .48], .03, m === 1 ? MC : MK, ct, 8);
    if (bk) { rod([s * .11, .36, .52], [s * .11, .8, .36], .012, MC); tube([s * .11, .42, .495], [s * .11, .68, .4], .03, MK, ct, 8); } } // twin shocks (Barako: two per side)
  // frame: backbone under the tank, downtube in front of the engine, seat rails
  tube([0, .93, headZ + .03], [0, .8, .1], .03, MK, ct); tube([0, .88, headZ + .05], [0, .24, -.2], .028, MK, ct); tube([0, .24, -.2], [0, .22, .12], .025, MK, ct);
  for (const s of [-1, 1]) { tube([s * .08, .8, .1], [s * .08, .8, .7], .015, MK, ct); tube([s * .08, .4, .14], [s * .08, .79, .45], .015, MK, ct); }
  // engine: silver cases, cylinder leaning forward with deep fins, round clutch cover on the right, kick lever
  mk(prof([[-.2, .44], [.12, .46], [.18, .34], [.14, .2], [-.06, .17], [-.2, .24]], .26, .02), MSil, ct, 0, 0, 0);
  const MCy = MAlu; // bare alloy cylinder and fins on both (11.99 accuracy round: they were dark)
  mk(prof([[-.2, .44], [-.05, .46], [-.12, .78], [-.28, .76]], .17, .015), MCy, ct, 0, 0, 0);
  for (let i = 0; i < 5; i++) mk(box(.23, .016, .2), MCy, ct, 0, .52 + i * .055, -.15 - i * .016, .25);
  mk(prof([[-.27, .78], [-.11, .8], [-.1, .86], [-.27, .84]], .19, .012), MSil, ct, 0, 0, 0);                    // head cover
  mk(cyl(.1, .1, .03, 12), MCov, ct, .14, .33, .0, 0, 0, PI / 2); mk(cyl(.065, .065, .02, 8), MSil, ct, -.14, .34, -.02, 0, 0, PI / 2);
  tube([.16, .33, .14], [.18, .45, .3], .012, MC, ct, 5); mk(box(.03, .02, .08), MB, ct, .18, .45, .34);       // kick starter
  for (const s of [-1, 1]) { mk(box(.1, .022, .035), MR, ct, s * .18, .3, .12); mk(box(.025, .07, .05), MB, ct, s * .13, .33, .12); } // rubber pegs
  mk(box(.03, .02, .2), MC, ct, -.18, .3, .0, .1);                                                             // gear pedal
  tube([-.17, .36, .15], [-.1, .7, .22], .008, MB, ct, 4);                                                      // carb / air box hint
  mk(box(.16, .14, .16), MK, ct, 0, .62, .08);
  // bodywork
  mk(taper(prof(m ? [[-.34, .93], [-.27, .995], [.07, .985], [.15, .93], [.14, .83], [-.1, .79], [-.34, .8]] : [[-.34, .93], [-.24, 1.0], [-.02, .99], [.08, .93], [.07, .82], [-.1, .79], [-.34, .8]], .3, .03), m ? [[-.36, .8], [-.2, 1], [.16, .92]] : [[-.36, .78], [-.15, 1], [.1, .86]]), MP, ct, 0, 0, 0); // teardrop tank (Macho: the long flat-topped CG tank)
  for (const s of [-1, 1]) mk(new THREE.PlaneGeometry(.17, .045), MDec, ct, s * .152, .89, -.13, 0, s * PI / 2, -.12 * s);      // tank badge
  mk(prof([[.04, .82], [.36, .82], [.42, .74], [.36, .55], [.08, .52], [.02, .66]], .25, .015), MP, ct, 0, 0, 0); // side covers (painted on both: the Supremo's carry the tank's colour and stripe)
  mk(prof(bk ? [[.04, .82], [.08, .915], [.5, .92], [.72, .905], [.71, .815], [.06, .8]] : [[.04, .82], [.09, .89], [.5, .89], [.7, .87], [.69, .815], [.06, .8]], .27, .025, 2), MS, ct, 0, 0, 0); // long flat seat (thick; the Barako's is a deep slab)
  mk(arc(rw + .02, rw + .045, .9, 2.5, .13), m === 1 ? MC : MK, B.rearH, 0, 0, 0);                                                     // rear fender
  mk(prof([[.62, .8], [.86, .78], [.92, .7], [.86, .66], [.66, .74]], .15, .01), MK, ct, 0, 0, 0);             // tail
  mk(box(.15, .06, .05), MTail, ct, 0, .76, .9, .3); for (const s of [-1, 1]) { tube([s * .1, .74, .86], [s * .2, .74, .88], .007, MB, ct, 4); mk(box(.045, .035, .05), MAmb, ct, s * .22, .74, .88); }
  mk(box(.18, .1, .008), MPl, ct, 0, .6, .96, .25);
  // black carrier rack over the back of the seat
  const MRk = m === 1 ? MC : MK;
  if (bk) for (const s of [-1, 1]) mk(new THREE.PlaneGeometry(.13, .055), MDec, ct, s * .139, .865, .57, 0, s * PI / 2, 0); // "175" on the seat
  const cz = bk ? .93 : m ? .98 : .995; // the Macho's chrome carrier reaches well behind the seat
  for (const s of [-1, 1]) { tube([s * .13, .9, .38], [s * .13, .9, cz], .012, MRk, ct); tube([s * .13, .9, .4], [s * .1, .8, .35], .012, MRk, ct); tube([s * .13, .9, cz], [s * .11, .78, cz - .1], .012, MRk, ct); }
  for (const z of bk ? [.55, .68, .8, .93] : m ? [.55, .68, .8, .9, .98] : [.72, .86, cz]) tube([-.13, .9, z], [.13, .9, z], .01, MRk, ct);
  // steering: chrome fork with painted upper covers (Supremo) or black ones + gaiters (Macho), silver fender, small black cowl with the chrome-rimmed lamp, signals on stalks, round dials
  T0 = [headZ, headY]; RK = rake;
  const tilt = new THREE.Group(); tilt.position.set(0, headY, headZ); tilt.rotation.x = rake; ct.add(tilt);
  const st = B.steer = new THREE.Group(); tilt.add(st);
  for (const s of [-1, 1]) { mk(cyl(.019, .019, .44), MC, st, s * .075, -.22, 0); mk(cyl(.03, .03, m ? .16 : .22), m ? MK : MP, st, s * .075, m ? -.06 : -.08, 0); mk(cyl(.025, .025, .18, 8), MR, st, s * .075, -.355, 0); for (let i = 0; i < 5; i++) mk(cyl(.031, .032, .018, 8), MR, st, s * .075, -.28 - i * .035, 0); } // stanchions + upper covers (rubber gaiters on the PH Supremo, Macho and Barako)
  mk(box(.2, .03, .07), MB, st, 0, .03, 0); mk(box(.19, .025, .06), MB, st, 0, -.14, 0);                     // yokes
  B.slider = new THREE.Group(); st.add(B.slider); B.slider.position.y = -fork;
  for (const s of [-1, 1]) mk(cyl(.028, .026, .3, 8), MAlu, B.slider, s * .075, .15, 0);
  B.frontW = wheel(true); B.slider.add(B.frontW);
  mk(arc(rw + .02, rw + .042, 1.0 + rake, 2.45 + rake, .1), bk ? MF : m ? MC : MSil, B.slider, 0, 0, 0);                                    // silver front fender
  mk(profSt([[headZ - .03, 1.12], [headZ - .2, 1.1], [headZ - .27, 1.0], [headZ - .26, .9], [headZ - .1, .9], [headZ - .03, 1.0]], .22, .02), MK, st, 0, 0, 0); // headlamp cowl
  mk(profSt([[headZ - .04, 1.16], [headZ - .2, 1.15], [headZ - .22, 1.11], [headZ - .04, 1.11]], .16, .01), MK, st, 0, 0, 0); // little top cover
  if (bk) mk(profSt([[headZ - .03, 1.2], [headZ - .22, 1.17], [headZ - .29, 1.08], [headZ - .27, 1.0], [headZ - .05, 1.02]], .24, .02), MK, st, 0, 0, 0); // Barako: the tall bikini cowl round the lamp
  if (m) { mkSt(box(.2, .16, .02), bk ? MK : MC, 0, headZ - .278, .98, .2); mkSt(box(.17, .13, .02), MHead, 0, headZ - .285, .98, .2); mkSt(box(.2, .1, .01), MVis, 0, headZ - .22, 1.1, -.5); } // square lamp + visor
  else { mkSt(box(.17, .14, .02), MC, 0, headZ - .275, .985, .2); mkSt(box(.14, .11, .02), MHead, 0, headZ - .282, .985, .2); } // lamp + chrome rim
  for (const s of [-1, 1]) { tube([s * .08, 0, 0], [s * .17, -.03, -.08], .007, MB, st, 4); mkSt(box(.06, .045, .05), MAmb, s * .2, headZ - .21, .97, 0, s * .3); }
  clusterPlane(st, 0, .19, .02, -1.0, .22);
  controls(st, .17, .06, .36, .22, [.33, .22, -.02]);
  rider(ct, [1.17, .27, -.1], [1.54, .22], [.25, 1.25, -.01, -.45, .47], [[.15, .88, .11, -.35, .36, .14], [.17, .575, .035, -.42, .51, .11]]);
  B.cam = new THREE.Group(); B.cam.position.set(0, 1.44, .18); ct.add(B.cam);
  B.exh = new THREE.Group(); ct.add(B.exh);
  // stock: chrome header round the front of the engine into a long chrome muffler with a heat shield; aftermarket: shorter, louder
  B.buildExh = (s, cf) => {
    B.exh.clear(); const L = [.62, .44, .36][s], Rr = [bk ? .055 : .05, .048, .045][s], col = [bk ? 0x17181b : 0xd5dae0, 0x111111, 0x6f7fa8][s], m = cf ? MCF : xstd(col, s ? .35 : bk ? .5 : .22, s ? .8 : bk ? .4 : 1), MH = bk ? MB : MC;
    tube([.05, .55, -.27], [.08, .22, -.24], .02, MH, B.exh); tube([.08, .22, -.24], [.15, .22, .1], .021, MH, B.exh);
    const an = .16, a = [.16, .23, .12], d = [0, Math.sin(an), Math.cos(an)], at = t => a.map((v, i) => v + d[i] * t), b = at(L);
    tube(a, b, Rr, m, B.exh, 8); tube(b, at(L + .05), Rr * .75, s || bk ? MB : MC, B.exh, 8);
    if (s === 0) { const Q = (t, n) => [a[2] + d[2] * t + Math.sin(an) * n, a[1] + d[1] * t - Math.cos(an) * n]; mk(prof(bk ? [Q(-.06, .0), Q(.0, .06), Q(.2, .065), Q(.26, .02), Q(.2, -.03), Q(.0, -.03)] : [Q(.02, .03), Q(.08, .07), Q(.36, .065), Q(.4, .02), Q(.06, -.01)], .014, .004), bk ? MSil : MC, B.exh, .163 + Rr, 0, 0); }
    batchExh();
  };
}

/* ---------- maxi-sport scooter (Yamaha Aerox, 2025 all-new) ---------- */
// 2025 (PH 1 Aug 2025, "Mio" dropped, MAX Series): extended angular XMAX-style headlamp housing with twin LED lamps, short smoked
// screen, forged-carbon-look trim under the headlamp and on the inner fairings (SP: red accents instead, red wheels and red seat
// stitching: paint lv 'r'), pointed LED tail lamp with the signals sticking out at each side, new 230 mm rear disc.
const MTrim = std(0x202226, .4, .2), MStch = std(0x2a2c30, .6, .1); MTrim.userData = { r: .4, mt: .2 }; coat(MTrim, .6, .12);
// 14" alloys (110/80-14, 140/70-14 ≈ 0.27 m), 1,350 mm wheelbase, ~26° rake, 790 mm seat. Reference photos: sharp front apron
// with a black V face and twin LED eyes, small smoked visor, high centre tunnel between the floorboards, long stepped seat, high
// sharp tail with split grab handles, twin rear shocks, liquid-cooled unit swing (radiator cover on the right), big black
// muffler with a silver guard, black 5-twin-spoke wheels (rim tape from the paint scheme), 230 mm front disc.
function aerox(ct) {
  const rw = .272, rake = .45, headY = .92, fZ = -.7, fork = (headY - rw) / Math.cos(rake), headZ = fZ + fork * Math.sin(rake);
  B.G = { rw, rearZ: .65, fork, rake, pivotY: .34, pivotZ: .04, swingX: -.1 }; B.wheelCol = 0x15161a; B.cargo = { y: .88, z: .55 };
  const wheel = (t, disc, width) => wheelG(.215, t, .175, 5, .024, true, disc, { sx: [.045], sr: .173, sw: .005 }, width);
  B.rearH = new THREE.Group(); B.rearH.position.set(0, rw, .65); ct.add(B.rearH); B.rearW = wheel(.057, .115, .140); B.rearH.add(B.rearW);
  mk(arc(.285, .31, 1.3, 2.6, .13), MF, B.rearH, 0, 0, 0);                                                   // rear hugger
  mk(box(.045, .065, .085), MCal, B.rearH, .09, .06, -.06);                                                      // rear caliper (2025: 230 mm rear disc)
  B.look = sp => { const red = sp.lv === 'r'; carbon(MTrim, !red, red ? 0xc81e26 : 0x202226); MStch.color.set(red ? 0xd3202b : 0x2a2c30); };
  B.swing = mk(prof([[-.5, -.07], [-.5, .07], [-.2, .11], [.42, .09], [.52, .02], [.48, -.07], [.2, -.1]], .13, .015), MG, ct, -.1, .3, .345); // unit swing
  mk(prof([[-.14, .2], [.06, .2], [.08, .4], [-.12, .42]], .17, .015), MG, ct, -.02, 0, 0);                 // cylinder + head
  mk(box(.02, .17, .2), MGrl, ct, .14, .37, .1, -.35);                                                       // radiator cover (right)
  for (const s of [-1, 1]) { rod([s * .12, .33, .63], [s * .12, .66, .44], .014, MC); tube([s * .12, .38, .6], [s * .12, .58, .48], .032, MB, ct, 8); } // twin shocks
  // bodywork
  mk(prof([[-.34, .28], [.12, .28], [.14, .33], [-.34, .33]], .36, .012), MK, ct, 0, 0, 0); for (const s of [-1, 1]) mk(box(.11, .008, .4), MRib, ct, s * .12, .367, -.12); // floorboards
  mk(prof([[-.44, .31], [-.34, .27], [.26, .27], [.36, .33], [.32, .35], [-.36, .35]], .37, .012), MP, ct, 0, 0, 0); // floor skirt
  mk(prof([[-.3, .33], [.12, .33], [.16, .5], [.1, .66], [-.06, .64], [-.24, .5]], .2, .03), MP, ct, 0, 0, 0); // centre tunnel
  mk(prof([[-.3, .97], [-.23, .95], [-.18, .66], [-.15, .34], [-.24, .34], [-.27, .66]], .4, .015), MK, ct, 0, 0, 0); // inner leg shield
  mk(prof([[-.6, .6], [-.55, .74], [-.47, .9], [-.4, .99], [-.28, 1.0], [-.23, .76], [-.18, .4], [-.33, .34], [-.42, .44], [-.5, .5], [-.58, .54]], .46, .035), MP, ct, 0, 0, 0); // front apron
  mk(prof([[-.63, .55], [-.6, .64], [-.56, .7], [-.5, .62], [-.52, .52], [-.58, .5]], .2, .02), MK, ct, 0, 0, 0); // V nose
  // 2025 extended angular headlamp housing (XMAX-like): a dark pointed pod pushed out ahead of the apron, twin slim LED lamps across it
  // 11.99 accuracy round: the pod reaches out over the front tyre as a pointed nose under a body-colour brow (it was a stub on an upright slab)
  mk(taper(prof([[-.73, .735], [-.71, .78], [-.6, .88], [-.46, .94], [-.46, .8], [-.56, .69], [-.67, .675]], .3, .02), [[-.74, .4], [-.5, 1]]), MK, ct, 0, 0, 0);
  mk(taper(prof([[-.715, .785], [-.6, .895], [-.44, .985], [-.3, 1.0], [-.3, .94], [-.44, .915], [-.58, .835], [-.69, .755]], .35, .015), [[-.73, .36], [-.5, 1]]), MP, ct, 0, 0, 0); // painted brow / upper cowl
  mk(taper(prof([[-.66, .845], [-.58, .92], [-.44, 1.0], [-.34, 1.012], [-.34, .995], [-.44, .98], [-.58, .9], [-.66, .825]], .15, .006), [[-.68, .3], [-.45, 1]]), MK, ct, 0, 0, 0); // black centre panel up to the screen
  for (const s of [-1, 1]) { mk(box(.11, .032, .03), MHead, ct, s * .075, .735, -.69, .75, s * .35, s * .18); mk(box(.09, .012, .02), MHead, ct, s * .125, .785, -.625, .85, 0, s * .5); mk(box(.04, .02, .02), MAmb, ct, s * .2, .7, -.535, .5, 0, s * .4); } // twin LED lamps, position strips, signals
  mk(taper(prof([[-.6, .56], [-.56, .7], [-.52, .73], [-.54, .62], [-.57, .54]], .24, .006), [[-.6, .6], [-.52, 1]]), MTrim, ct, 0, 0, 0); // carbon-look (SP: red) chin under the lamps
  for (const s of [-1, 1]) mk(prof([[-.3, .62], [-.22, .68], [-.2, .5], [-.26, .44]], .006, .002), MTrim, ct, s * .2, 0, 0); // inner-fairing trim
  mk(prof([[.04, .74], [.4, .79], [.74, .86], [.94, .9], [.97, .85], [.86, .72], [.6, .58], [.36, .53], [.16, .52], [.06, .6]], .32, .03), MP, ct, 0, 0, 0); // rear body
  mk(prof([[.12, .5], [.32, .48], [.54, .54], [.64, .42], [.5, .31], [.18, .31]], .27, .01), MK, ct, 0, 0, 0); // lower rear cover
  mk(prof([[0, .76], [.05, .8], [.32, .81], [.4, .85], [.74, .9], [.81, .88], [.77, .85], [.38, .8], [.02, .74]], .31, .03, 2), MS, ct, 0, 0, 0); // stepped seat
  for (const s of [-1, 1]) { tube([s * .14, .86, .62], [s * .12, .9, .86], .016, MK, ct); tube([s * .156, .805, .04], [s * .156, .83, .36], .004, MStch, ct, 4); } // split grab handles, seat stitching (SP red)
  mk(taper(prof([[.88, .87], [.97, .86], [.99, .84], [.9, .83]], .14, .008), [[.88, 1], [.99, .35]]), MTail, ct, 0, 0, 0); for (const s of [-1, 1]) mk(box(.09, .03, .03), MTail, ct, s * .05, .86, 1.0, .5, 0, -s * .3); // pointed LED tail lamp, a V from behind
  for (const s of [-1, 1]) { tube([s * .1, .8, .9], [s * .19, .8, .92], .008, MB, ct, 4); mk(box(.045, .025, .035), MAmb, ct, s * .2, .8, .925); } // signals sticking out at the sides
  mk(prof([[.84, .72], [.9, .74], [1.0, .46], [.97, .41], [.9, .56]], .1, .012), MK, ct, 0, 0, 0);          // plate hanger
  mk(box(.2, .12, .008), MPl, ct, 0, .42, 1.0, .35);
  // steering
  T0 = [headZ, headY]; RK = rake;
  const tilt = new THREE.Group(); tilt.position.set(0, headY, headZ); tilt.rotation.x = rake; ct.add(tilt);
  const st = B.steer = new THREE.Group(); tilt.add(st);
  for (const s of [-1, 1]) mk(cyl(.021, .021, .42), MC, st, s * .075, -.22, 0);
  B.slider = new THREE.Group(); st.add(B.slider); B.slider.position.y = -fork;
  for (const s of [-1, 1]) mk(cyl(.032, .029, .3, 8), MK, B.slider, s * .075, .15, 0);
  B.frontW = wheel(.051, .115, .110); B.slider.add(B.frontW);
  mk(arc(.28, .305, .95 + rake, 2.6 + rake, .12), MF, B.slider, 0, 0, 0); mk(box(.045, .07, .09), MCal, B.slider, .085, .02, .06); // fender, caliper
  mk(prof([[-.2, .06], [-.1, .03], [.09, .03], [.12, .09], [.05, .14], [-.1, .15], [-.22, .1]], .52, .022), MK, st, 0, 0, 0); // handlebar cover
  mk(box(.24, .14, .008), MVis, st, 0, .21, -.17, -.5);                                                         // smoked visor
  clusterPlane(st, 0, .18, .03, -1.05, .26);
  controls(st, .13, .02, .33, .24, [.29, .21, -.05]);
  rider(ct, [1.1, .33, -.1], [1.46, .28], [.26, 1.14, 0, -.58, .68], [[.15, .87, .13, -.05, .42, .14], [.17, .59, -.11, .08, .44, .11]]);
  B.cam = new THREE.Group(); B.cam.position.set(0, 1.42, .22); ct.add(B.cam);
  B.exh = new THREE.Group(); ct.add(B.exh);
  B.buildExh = (s, cf) => {
    B.exh.clear(); const col = [0x1a1b1e, 0x111111, 0x6f7fa8][s], m = cf ? MCF : xstd(col, .45, .5), L = [1, .85, .75][s];
    tube([.05, .2, -.04], [.14, .25, .28], .024, MC, B.exh);
    const P = [[.26, .38], [.26 + .42 * L, .46], [.34 + .44 * L, .44], [.34 + .44 * L, .3], [.34, .23], [.24, .28]];
    mk(prof(P, .11, .015), m, B.exh, .18, 0, 0); mk(cyl(.03, .03, .05, 8), MC, B.exh, .18, .37, .36 + .45 * L, PI / 2);
    if (s === 0) mk(prof([[.3, .4], [.64, .45], [.64, .37], [.3, .31]], .012, .004), MAlu, B.exh, .24, 0, 0); // silver guard
    batchExh();
  };
}

/* ---------- street commuter (Kawasaki Rouser NS125 Fi) ---------- */
// 17" alloys (80/100-17, 100/90-17 ≈ 0.30 m), 1,320 mm wheelbase, ~26° rake. Reference photos: muscular tank with big shrouds
// (paint over a grey band and black lower), angular cowl with a smoked visor and twin pilot lamps, black engine with silver fins,
// black belly cowl, split stepped seat, sharp upswept tail with split grab rails, twin gas shocks, black 5-split-spoke wheels
// with rim tape, 240 mm front disc, rear drum, black muffler with a silver end cap on the right. Shroud badge is pseudo-letters.
function rouser(ct) {
  const rw = .3, rake = .46, headY = 1.03, fZ = -.7, fork = (headY - rw) / Math.cos(rake), headZ = fZ + fork * Math.sin(rake);
  B.G = { rw, rearZ: .62, fork, rake, pivotY: .4, pivotZ: .08, swingX: 0 }; B.wheelCol = 0x15161a; B.cargo = { y: 1.02, z: .6 }; B.decal = MDec; B.halo = true;
  const wheel = front => wheelG(.262, .04, .218, 5, .024, true, front ? .12 : 0, { sx: [-.04, .04], sr: .216, sw: .005, plates: front ? [] : [[-.05, .075, 'drum']] }, front ? .080 : .100);
  B.rearH = new THREE.Group(); B.rearH.position.set(0, rw, .62); ct.add(B.rearH); B.rearW = wheel(false); B.rearH.add(B.rearW);
  mk(cyl(.085, .085, .012, 10), MB, B.rearH, -.08, 0, 0, 0, 0, PI / 2);                                      // sprocket
  mk(arc(rw + .02, rw + .045, 1.0, 2.4, .12), MF, B.rearH, 0, 0, 0);                                         // rear hugger
  B.swing = mk(mergeGeometries([box(.035, .05, 1).translate(.1, 0, 0), box(.035, .05, 1).translate(-.1, 0, 0), box(.05, .02, .9).translate(-.075, .065, .02), box(.22, .04, .05).translate(0, 0, -.46)]), MK, ct, 0, .35, .35);
  for (const s of [-1, 1]) { rod([s * .115, .36, .6], [s * .115, .84, .42], .012, MC); tube([s * .115, .42, .575], [s * .115, .74, .46], .032, MK, ct, 8); mk(cyl(.022, .022, .12, 8), MGold, ct, s * .145, .66, .49, -1.2); } // twin gas shocks
  // frame
  tube([0, 1.0, headZ + .03], [0, .86, .1], .03, MK, ct); tube([0, .95, headZ + .05], [0, .3, -.24], .03, MK, ct); tube([0, .3, -.24], [0, .25, .12], .026, MK, ct);
  for (const s of [-1, 1]) { tube([s * .08, .86, .1], [s * .07, .9, .75], .015, MK, ct); tube([s * .08, .42, .14], [s * .08, .85, .45], .015, MK, ct); }
  // engine: black cases, near-upright cylinder with silver fins, clutch cover on the right
  mk(prof([[-.22, .48], [.12, .5], [.18, .38], [.14, .24], [-.06, .21], [-.22, .28]], .27, .02), MEng, ct, 0, 0, 0);
  mk(prof([[-.2, .48], [-.06, .5], [-.1, .8], [-.25, .78]], .18, .015), MEng, ct, 0, 0, 0);
  for (let i = 0; i < 5; i++) mk(box(.24, .014, .19), MAlu, ct, 0, .55 + i * .05, -.15 - i * .01, .18);
  mk(prof([[-.27, .8], [-.1, .82], [-.1, .88], [-.27, .86]], .19, .012), MEng, ct, 0, 0, 0);                 // head cover
  mk(cyl(.1, .1, .03, 12), MCov, ct, .15, .36, 0, 0, 0, PI / 2); mk(cyl(.065, .065, .02, 8), MEng, ct, -.15, .37, -.02, 0, 0, PI / 2);
  for (const s of [-1, 1]) { mk(box(.1, .022, .035), MR, ct, s * .19, .34, .14); mk(box(.025, .07, .05), MB, ct, s * .14, .37, .14); } // pegs
  mk(box(.03, .02, .2), MB, ct, -.19, .34, .02, .1);                                                          // gear pedal
  mk(box(.16, .14, .16), MK, ct, 0, .66, .1);                                                                 // throttle body / air box
  mk(prof([[-.34, .3], [.1, .22], [.16, .3], [-.06, .4], [-.3, .42]], .28, .02), MP, ct, 0, 0, 0);           // belly cowl (painted, like the tank shrouds)
  // bodywork
  mk(taper(prof([[-.36, .97], [-.24, 1.06], [0, 1.06], [.1, .99], [.08, .87], [-.12, .84], [-.36, .86]], .32, .03), [[-.38, .8], [-.15, 1], [.12, .85]]), MP, ct, 0, 0, 0); // tank
  mk(prof([[-.46, 1.0], [-.3, .99], [-.12, .9], [-.08, .72], [-.26, .66], [-.44, .76]], .42, .02), MP, ct, 0, 0, 0); // tank shrouds
  for (const s of [-1, 1]) mk(new THREE.PlaneGeometry(.15, .04), MDec, ct, s * .222, .86, -.26, 0, s * PI / 2, -.35 * s); // shroud badge
  mk(prof([[.06, .88], [.44, .9], [.48, .8], [.32, .68], [.1, .66], [.04, .76]], .27, .015), MK, ct, 0, 0, 0); // side panel (dark on the real bike: the colour is on the tank, shrouds and belly)
  mk(prof([[.04, .89], [.1, .94], [.4, .94], [.46, .91], [.07, .87]], .26, .025, 2), MS, ct, 0, 0, 0);      // rider seat
  mk(prof([[.44, .93], [.5, .99], [.76, 1.01], [.8, .98], [.48, .92]], .21, .02, 2), MS, ct, 0, 0, 0);      // pillion
  mk(prof([[.4, .92], [.76, .965], [.91, .995], [.93, .95], [.8, .88], [.5, .84], [.42, .87]], .22, .02), MK, ct, 0, 0, 0); // tail (dark)
  for (const s of [-1, 1]) tube([s * .12, .99, .6], [s * .1, 1.015, .82], .014, MK, ct);                    // split grab rails
  for (const s of [-1, 1]) mk(box(.05, .014, .03), MTail, ct, s * .035, .972, .93, .5, 0, s * .35);          // twin LED strip tail lamps
  tube([0, .88, .84], [0, .66, .98], .015, MK, ct); mk(box(.18, .1, .008), MPl, ct, 0, .62, 1.0, .25);      // plate hanger
  for (const s of [-1, 1]) { tube([s * .03, .8, .9], [s * .15, .8, .91], .007, MB, ct, 4); mk(box(.045, .035, .05), MAmb, ct, s * .17, .8, .91); }
  // steering
  T0 = [headZ, headY]; RK = rake;
  const tilt = new THREE.Group(); tilt.position.set(0, headY, headZ); tilt.rotation.x = rake; ct.add(tilt);
  const st = B.steer = new THREE.Group(); tilt.add(st);
  for (const s of [-1, 1]) { mk(cyl(.02, .02, .46), MC, st, s * .078, -.23, 0); mk(cyl(.03, .03, .12), MK, st, s * .078, -.04, 0); }
  mk(box(.21, .03, .07), MB, st, 0, .04, 0); mk(box(.2, .025, .06), MB, st, 0, -.12, 0);                    // yokes
  B.slider = new THREE.Group(); st.add(B.slider); B.slider.position.y = -fork;
  for (const s of [-1, 1]) mk(cyl(.031, .028, .32, 8), MK, B.slider, s * .078, .16, 0);
  B.frontW = wheel(true); B.slider.add(B.frontW);
  mk(box(.04, .07, .09), MCal, B.slider, .085, .03, .07);                                                       // caliper
  mk(arc(rw + .025, rw + .045, 1.0 + rake, 2.4 + rake, .1), MF, B.slider, 0, 0, 0);                           // front fender
  mk(profSt([[headZ - .02, 1.16], [headZ - .18, 1.14], [headZ - .3, 1.03], [headZ - .3, .93], [headZ - .2, .88], [headZ - .04, .95]], .3, .02), MK, st, 0, 0, 0); // angular cowl (dark, not painted)
  mkSt(box(.2, .1, .01), MVis, 0, headZ - .16, 1.19, -.6);                                                    // smoked visor
  mkSt(box(.16, .1, .02), MHead, 0, headZ - .338, .985, .15); for (const s of [-1, 1]) mkSt(box(.06, .02, .02), MHead, s * .1, headZ - .305, 1.065, .8, 0, s * .4); // lamp + pilot lamps
  for (const s of [-1, 1]) { tube([s * .1, 0, 0], [s * .18, -.03, -.08], .007, MB, st, 4); mkSt(box(.06, .04, .05), MAmb, s * .21, headZ - .2, .97, 0, s * .3); }
  clusterPlane(st, 0, .2, .02, -1.0, .22);
  controls(st, .16, .06, .37, .23, [.33, .2, -.02]);
  rider(ct, [1.23, .27, -.15], [1.6, .2], [.25, 1.3, -.02, -.5, .48], [[.15, .94, .11, -.35, .36, .14], [.17, .615, .04, -.42, .51, .11]]);
  B.cam = new THREE.Group(); B.cam.position.set(0, 1.5, .18); ct.add(B.cam);
  B.exh = new THREE.Group(); ct.add(B.exh);
  // stock: chrome header under the engine into a short black muffler angled up under the pillion, silver end cap
  B.buildExh = (s, cf) => {
    B.exh.clear(); const L = [.46, .38, .32][s], Rr = [.058, .05, .047][s], col = [0x1b1c1f, 0x111111, 0x6f7fa8][s], m = cf ? MCF : xstd(col, .4, .6);
    tube([.04, .56, -.28], [.07, .24, -.25], .02, MC, B.exh); tube([.07, .24, -.25], [.17, .26, .14], .021, MC, B.exh);
    const an = .38, a = [.19, .28, .16], d = [0, Math.sin(an), Math.cos(an)], at = t => a.map((v, i) => v + d[i] * t), b = at(L);
    tube(a, b, Rr, m, B.exh, 8); tube(b, at(L + .05), Rr * .8, s ? MB : MAlu, B.exh, 8);
    batchExh();
  };
}

/* ---------- maxi scooter (Yamaha NMAX 155, 2025 all-new; PH sales from March 2025) ---------- */
// 13" alloys (110/70-13 ≈ 0.242 m front, 130/70-13 ≈ 0.256 m rear), 1,340 mm wheelbase, ~26° rake, 765 mm seat, 1,935 mm long,
// 1,160 / 1,200 mm tall (Standard / Tech MAX screen). Reference photos (black, PH): tall apron with a black face, an X of thin LED
// strips meeting in the middle, small projector lamps low at each side and amber signals at the lower corners, tuning-fork badge
// on the apron side, tall smoked screen fixed to the body with the meter under it, exposed bar on a black riser, flat floorboard
// (the tank lives under it), deep side skirt + big "boomerang" lower side panel sweeping up under the seat (gunmetal on the black
// bike), long stepped seat, loop grab rail, twin rear shocks with copper sub-tanks, liquid-cooled unit swing (radiator on the right),
// big black muffler with a black guard on the right, black 5-twin-spoke wheels, 230 mm discs front and rear (ABS ring on the front).
// v = 1: Tech MAX (taller screen, carbon-pattern inserts, gold stitching; the TFT is drawn by hud.js nmax()).
function nmax(ct, v) {
  const rw = .256, fr = .242, rake = .46, headY = .9, fZ = -.7, fork = (headY - fr) / Math.cos(rake), headZ = fZ + fork * Math.sin(rake);
  B.G = { rw, rearZ: .64, fork, rake, pivotY: .32, pivotZ: .02, swingX: -.1 }; B.wheelCol = 0x141518; B.cargo = { y: .86, z: .55 }; B.decal = MDec;
  if (v) B.rimCol = 0xc9a24b;                                                                                  // Tech MAX: gold wheel appliques
  const wheel = (t, disc, width) => wheelG(.2, t, .16, 5, .022, true, disc, { sx: [.045], sr: .158, sw: v ? .009 : .004 }, width);
  B.rearH = new THREE.Group(); B.rearH.position.set(0, rw, .64); ct.add(B.rearH); B.rearW = wheel(.056, .115, .130); B.rearH.add(B.rearW);
  mk(arc(.27, .295, 1.3, 2.6, .13), MF, B.rearH, 0, 0, 0);                                                    // rear hugger
  mk(box(.045, .065, .085), MCal, B.rearH, .09, .06, -.06);                                                      // rear caliper (disc on the right)
  B.swing = mk(prof([[-.5, -.07], [-.5, .07], [-.2, .11], [.42, .09], [.52, .02], [.48, -.07], [.2, -.1]], .13, .015), MG, ct, -.1, .29, .33); // unit swing (CVT case left)
  mk(prof([[-.14, .19], [.06, .19], [.08, .39], [-.12, .41]], .17, .015), MG, ct, -.02, 0, 0);                 // cylinder + head
  mk(box(.02, .16, .2), MGrl, ct, .145, .35, .08, -.35);                                                       // radiator louvres (right)
  for (const s of [-1, 1]) {                                                                                   // twin shocks, copper sub-tanks
    rod([s * .12, .31, .62], [s * .12, .64, .42], .013, MC); tube([s * .12, .37, .585], [s * .12, .56, .47], .031, MB, ct, 8);
    mk(cyl(.021, .021, .1, 8), MCop, ct, s * .152, .57, .465, -1.03);
  }
  // bodywork
  mk(prof([[-.36, .3], [.14, .3], [.16, .35], [-.36, .35]], .38, .012), MK, ct, 0, 0, 0); for (const s of [-1, 1]) mk(box(.13, .008, .42), MRib, ct, s * .12, .399, -.12); // floorboards + mats
  // 11.99 accuracy round: the NMAX has a raised centre tunnel between the boards (fuel filler on top), painted along its sides
  mk(prof([[-.27, .35], [-.25, .6], [-.1, .65], [.06, .65], [.1, .56], [.1, .35]], .15, .03), MK, ct, 0, 0, 0); mk(cyl(.032, .032, .012, 10), MRd, ct, 0, .652, -.04);
  for (const s of [-1, 1]) mk(prof([[-.26, .44], [-.24, .57], [-.08, .6], [.09, .58], [.09, .5], [-.08, .48]], .012, .005), MP, ct, s * .079, 0, 0);
  mk(prof([[-.56, .32], [-.44, .22], [.3, .22], [.42, .3], [.38, .37], [-.48, .38]], .4, .014), MP, ct, 0, 0, 0); // deep side skirt
  mk(prof([[-.32, .35], [-.12, .35], [-.08, .4], [-.3, .4]], .2, .02), MK, ct, 0, 0, 0);                      // low centre rise at the toe (fuel lid)
  mk(prof([[-.31, .98], [-.24, .96], [-.19, .66], [-.16, .35], [-.25, .35], [-.28, .66]], .42, .015), MK, ct, 0, 0, 0); // inner leg shield
  mk(taper(prof([[-.74, .56], [-.72, .66], [-.66, .78], [-.58, .9], [-.5, .98], [-.32, 1.0], [-.25, .76], [-.18, .4], [-.34, .35], [-.48, .4], [-.6, .46], [-.7, .5]], .5, .035), [[-.76, .55], [-.55, 1]]), MP, ct, 0, 0, 0); // front apron (pointed nose)
  mk(taper(prof([[-.775, .54], [-.752, .66], [-.695, .78], [-.625, .89], [-.585, .89], [-.655, .74], [-.705, .58], [-.745, .5]], .3, .02), null, [[.5, .75], [.9, 1]]), MK, ct, 0, 0, 0); // black face
  for (const s of [-1, 1]) {
    mk(box(.14, .013, .014), MHead, ct, s * .05, .7, -.765, .4, 0, s * .62);                               // X of LED strips meeting mid-face
    mk(box(.07, .013, .014), MHead, ct, s * .1, .81, -.71, .55, 0, -s * .3);                                    // upper DRL brows
    mk(box(.055, .035, .02), MHead, ct, s * .095, .6, -.758, .3, s * .3, 0);                                      // projector lamps
    mk(box(.035, .02, .02), MAmb, ct, s * .15, .555, -.735, .3, s * .45, 0);                                      // signals
    mk(cyl(.026, .026, .006, 12), MC, ct, s * .252, .86, -.45, 0, 0, PI / 2);                                    // tuning-fork badge (plain disc)
  }
  mk(box(.035, .03, .02), MC, ct, 0, .705, -.78, .4);                                                          // centre emblem where the strips cross
  // windscreen: fixed to the body, raked back; meter under it
  mk(taper(prof([[-.6, .93], [-.46, v ? 1.2 : 1.16], [-.45, v ? 1.2 : 1.16], [-.59, .93]], .38, .004), null, [[.93, 1], [1.2, .72]]), MVisG, ct, 0, 0, 0);
  mk(prof([[-.5, .95], [-.47, 1.09], [-.45, 1.09], [-.31, 1.03], [-.3, 1.0], [-.46, .93]], .3, .015), MK, ct, 0, 0, 0); // meter hood: visor peak at the front, meter on the rear slope (a rear peak hid it from the rider); tall enough to swallow the bar riser cover
  clusterPlane(ct, 0, 1.06, -.38, -1.166, v ? .24 : .22, .02);
  if (v) for (const s of [-1, 1]) {                                                                            // Tech MAX carbon-pattern inserts
    mk(prof([[-.5, .6], [-.38, .64], [-.33, .52], [-.44, .49]], .006, .002), MCF, ct, s * .252, 0, 0);
    mk(prof([[.2, .64], [.48, .69], [.45, .655], [.22, .61]], .006, .002), MCF, ct, s * .168, 0, 0);
  }
  mk(prof([[.04, .72], [.4, .74], [.74, .8], [.95, .84], [.98, .79], [.86, .68], [.6, .54], [.36, .48], [.14, .46], [.04, .56]], .33, .03), MP, ct, 0, 0, 0); // rear body
  mk(prof([[.12, .46], [.32, .44], [.54, .5], [.64, .4], [.5, .3], [.18, .3]], .28, .01), MK, ct, 0, 0, 0);   // lower rear cover
  for (const s of [-1, 1]) mk(new THREE.PlaneGeometry(.14, .035), MDec, ct, s * .168, .74, .72, 0, s * PI / 2, -.12 * s); // model badge (pseudo-letters)
  mk(prof([[-.02, .74], [.03, .775], [.36, .77], [.45, .8], [.78, .845], [.84, .825], [.8, .79], [.42, .76], [0, .72]], .34, .035, 2), MS, ct, 0, 0, 0); // stepped seat
  if (v) for (const s of [-1, 1]) tube([s * .168, .765, .02], [s * .168, .775, .4], .004, MGold, ct, 4);       // gold stitching (Tech MAX)
  for (const s of [-1, 1]) tube([s * .15, .82, .56], [s * .13, .86, .88], .015, MK, ct); tube([-.13, .86, .88], [.13, .86, .88], .015, MK, ct); // loop grab rail
  for (const s of [-1, 1]) { mk(box(.1, .024, .022), MTail, ct, s * .05, .805, 1.005, .5, 0, -s * .22); mk(box(.04, .03, .04), MAmb, ct, s * .1, .58, .9); } // 2025 slim LED tail (the butterfly lamp is gone)
  mk(prof([[.8, .66], [.9, .68], [1.0, .42], [.96, .36], [.86, .44]], .11, .012), MK, ct, 0, 0, 0);            // plate hanger
  mk(box(.2, .12, .008), MPl, ct, 0, .4, 1.0, .35);
  // steering
  T0 = [headZ, headY]; RK = rake;
  const tilt = new THREE.Group(); tilt.position.set(0, headY, headZ); tilt.rotation.x = rake; ct.add(tilt);
  const st = B.steer = new THREE.Group(); tilt.add(st);
  for (const s of [-1, 1]) mk(cyl(.02, .02, .42), MC, st, s * .075, -.24, 0);
  B.slider = new THREE.Group(); st.add(B.slider); B.slider.position.y = -fork;
  for (const s of [-1, 1]) mk(cyl(.031, .028, .3, 8), MK, B.slider, s * .075, .15, 0);
  B.frontW = wheel(.042, .115, .110); B.slider.add(B.frontW);
  mk(arc(.265, .29, .95 + rake, 2.6 + rake, .12), MF, B.slider, 0, 0, 0); mk(box(.045, .07, .09), MCal, B.slider, .085, .02, .06); // fender, caliper
  mk(cyl(.05, .05, .008, 12), MAlu, B.slider, .07, 0, 0, 0, 0, PI / 2);                                         // ABS sensor ring
  mk(prof([[-.08, .03], [.06, .03], [.08, .1], [-.06, .12]], .2, .02), MK, st, 0, 0, 0);                        // bar riser cover
  controls(st, .13, .03, .34, .24, [.31, .22, -.06]);
  rider(ct, [1.07, .33, -.1], [1.43, .28], [.26, 1.12, 0, -.42, .68], [[.15, .84, .12, -.05, .42, .14], [.17, .575, -.12, .1, .43, .11]]);
  B.cam = new THREE.Group(); B.cam.position.set(0, 1.39, .22); ct.add(B.cam);
  B.exh = new THREE.Group(); ct.add(B.exh);
  // stock: big black can angled up on the right with a black guard and end cap; aftermarket: shorter, louder cans
  B.buildExh = (s, cf) => {
    B.exh.clear(); const col = [0x18191c, 0x111111, 0x6f7fa8][s], m = cf ? MCF : xstd(col, .5, .45), L = [1, .85, .75][s];
    tube([.05, .2, -.04], [.14, .24, .26], .024, MC, B.exh);
    const P = [[.24, .36], [.24 + .44 * L, .47], [.32 + .46 * L, .45], [.32 + .46 * L, .3], [.32, .22], [.22, .26]];
    mk(prof(P, .12, .016), m, B.exh, .18, 0, 0); mk(cyl(.032, .032, .05, 8), MB, B.exh, .18, .38, .35 + .47 * L, PI / 2);
    if (s === 0) mk(prof([[.28, .41], [.66, .47], [.66, .37], [.28, .3]], .014, .004), MB, B.exh, .25, 0, 0); // black guard
    batchExh();
  };
}

/* ---------- big maxi scooter (Yamaha XMAX 300, PH 2023 body, 2025 update: electric screen, 4.2" TFT + 3.2" LCD) ---------- */
// Own builder (the XMAX is not a stretched NMAX): 120/70-15 front (≈ 0.274 m) and 140/70-14 rear (≈ 0.276 m), 1,540 mm wheelbase,
// ~26.5° rake, 795 mm seat, 2,180 mm long, 1,410 mm tall with the screen up. Reference photos (light grey with bronze wheels, matte
// dark grey, red): two-tone body. Painted: tall angular front side shields from the screen base down to the floor, a lower front
// panel behind the front wheel, a sharp fin along the bottom of the front skirt, the rear side covers (crisp lower edge rising to
// the tail) and the split grab rails. Dark gunmetal: the narrow face with two slim horizontal LED headlamps under an X of DRL
// strips, the cowl under the screen, floor, lower skirt, the lower rear panel with its grille, the plate hanger. Tall CLEAR screen
// on dark stays, light units at the top corners of the shields, bar on the fork top (exposed, black) with long mirror stalks,
// meter in the cowl ahead of the bar, wide two-step seat, sharp tail lamp, exposed twin rear springs, grey engine case, black
// muffler with a silver end cap on the right, 5 split-spoke wheels, single 267 mm front disc.
function xmax(ct) {
  const rw = .276, fr = .274, rake = .4625, headY = .92, fZ = -.8, fork = (headY - fr) / Math.cos(rake), headZ = fZ + fork * Math.sin(rake);
  B.G = { rw, rearZ: .74, fork, rake, pivotY: .3, pivotZ: 0, swingX: -.1 }; B.wheelCol = 0x141518; B.cargo = { y: .92, z: .62 }; B.decal = MDec; B.fenderPaint = true; // big body-colour front fender
  const wheel = (R, t, rim, disc, width) => wheelG(R, t, rim, 5, .016, true, disc, { sx: [.05], sr: rim - .002, sw: .004 }, width);
  B.rearH = new THREE.Group(); B.rearH.position.set(0, rw, .74); ct.add(B.rearH); B.rearW = wheel(.21, .066, .17, .122, .140); B.rearH.add(B.rearW);
  mk(arc(.29, .315, 1.3, 2.6, .15), MF, B.rearH, 0, 0, 0);                                                     // rear hugger
  mk(box(.045, .065, .085), MCal, B.rearH, .1, .06, -.07);                                                       // rear caliper (disc on the right)
  // engine + drive
  B.swing = mk(prof([[-.55, -.07], [-.55, .08], [-.2, .12], [.5, .1], [.6, .02], [.56, -.08], [.2, -.11]], .14, .015), MEng, ct, -.1, .3, .36); // unit swing (CVT case left)
  mk(prof([[-.16, .2], [.08, .2], [.1, .42], [-.14, .44]], .18, .015), MEng, ct, -.02, 0, 0);                // cylinder + head
  for (const s of [-1, 1]) {                                                                                   // twin shocks, exposed springs
    rod([s * .13, .32, .71], [s * .13, .67, .5], .013, MC); tube([s * .13, .4, .665], [s * .13, .6, .545], .034, MK, ct, 8);
  }
  // body
  mk(prof([[-.52, .36], [.06, .36], [.09, .42], [-.5, .42]], .42, .012), ME, ct, 0, 0, 0);                    // floorboard
  for (const s of [-1, 1]) mk(box(.13, .008, .46), MRib, ct, s * .13, .438, -.2);                             // floor mats
  mk(prof([[-.46, .42], [-.22, .42], [-.2, .48], [-.44, .5]], .16, .02), ME, ct, 0, 0, 0);                    // low centre rise at the toe
  // 11.99 accuracy round: the XMAX is not a flat-floor step-through. A tall centre tunnel (fuel tank, filler on top) joins the
  // leg shield to the seat, with the painted "boomerang" trim along each side of it
  mk(prof([[-.42, .42], [-.4, .68], [-.2, .72], [.02, .72], [.06, .62], [.06, .42]], .2, .03), ME, ct, 0, 0, 0);
  for (const s of [-1, 1]) mk(prof([[-.4, .52], [-.38, .64], [-.16, .66], [.06, .64], [.06, .56], [-.14, .54]], .014, .005), MP, ct, s * .104, 0, 0);
  mk(cyl(.035, .035, .012, 10), MRd, ct, 0, .722, -.12);                                                       // fuel lid
  mk(prof([[-.6, .4], [-.52, .24], [.0, .19], [.12, .3], [.06, .42], [-.52, .42]], .4, .014), ME, ct, 0, 0, 0); // lower skirt under the floor
  mk(prof([[.0, .42], [.06, .62], [.36, .62], [.6, .66], [.64, .5], [.46, .34], [.12, .3]], .38, .014), ME, ct, 0, 0, 0); // lower rear panel
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) mk(box(.006, .018, .14), MGrl, ct, s * .19, .44 + i * .035, .22 + i * .018, 0, 0, 0); // its grille slats
  mk(prof([[-.5, .62], [-.36, .58], [-.4, .96], [-.5, 1.0]], .4, .015), ME, ct, 0, 0, 0);                    // inner leg shield
  mk(taper(prof([[-.98, .72], [-.95, .84], [-.86, .96], [-.72, 1.03], [-.58, 1.06], [-.48, 1.0], [-.46, .74], [-.52, .58], [-.66, .54], [-.84, .58], [-.94, .64]], .38, .03),
    [[-.98, .5], [-.72, 1]]), ME, ct, 0, 0, 0);                                                               // narrow dark face / nose
  for (const s of [-1, 1]) {
    mk(prof([[-.76, 1.03], [-.44, 1.04], [-.38, .86], [-.35, .45], [-.46, .44], [-.86, .72], [-.84, .84]], .05, .012), MP, ct, s * .205, 0, 0); // front side shield (lower edge: a diagonal from the nose down to the floor)
    mk(prof([[-.76, .7], [-.5, .55], [-.46, .36], [-.56, .3], [-.68, .4], [-.76, .56]], .04, .01), MP, ct, s * .2, 0, 0); // lower front panel under the diagonal, beside the wheel
    mk(prof([[-.58, .3], [-.44, .36], [-.12, .3], [.02, .21], [-.3, .2], [-.5, .24]], .03, .008), MP, ct, s * .205, 0, 0); // sharp fin along the skirt
    mk(cyl(.028, .028, .006, 12), MC, ct, s * .232, .9, -.58, 0, 0, PI / 2);                                   // tuning-fork badge (plain disc)
    mk(box(.06, .03, .05), MC, ct, s * .2, 1.03, -.7, .2);                                                     // clear light units at the shield tops
    mk(box(.1, .04, .03), MHead, ct, s * .06, .835, -.985, .25, s * .3, 0);                                 // slim horizontal headlamp
    mk(box(.11, .014, .014), MHead, ct, s * .05, .915, -.93, .6, 0, s * .6);                               // X of DRL strips above
    mk(box(.035, .02, .02), MAmb, ct, s * .17, .7, -.86, .3, s * .45, 0);                                   // lower position / signal
  }
  mk(box(.03, .025, .02), MC, ct, 0, .92, -.87, .45);                                                          // where the DRL strips cross
  // cowl under the screen (meter on its rear slope, ahead of the bar), tall clear screen on dark stays
  mk(prof([[-.68, 1.0], [-.64, 1.12], [-.56, 1.15], [-.47, 1.1], [-.46, 1.02], [-.56, .98]], .34, .015), ME, ct, 0, 0, 0);
  clusterPlane(ct, 0, 1.125, -.515, Math.atan2(.05, .09) - PI / 2, .22, .02);
  mk(taper(prof([[-.7, 1.06], [-.58, 1.41], [-.55, 1.41], [-.67, 1.05]], .46, .004), null, [[1.05, .7], [1.41, 1]]), MGls, ct, 0, 0, 0);
  for (const s of [-1, 1]) tube([s * .13, 1.0, -.62], [s * .15, 1.2, -.64], .008, MK, ct, 5);               // screen stays
  // rear
  mk(taper(prof([[.0, .6], [.0, .76], [.4, .78], [.62, .8], [.85, .86], [1.03, .895], [1.07, .86], [.98, .76], [.7, .68], [.35, .62]], .36, .03), [[.8, 1], [1.07, .55]]), MP, ct, 0, 0, 0); // rear side covers + tail
  for (const s of [-1, 1]) mk(new THREE.PlaneGeometry(.15, .036), MDec, ct, s * .182, .71, .82, 0, s * PI / 2, -.12 * s); // model badge (pseudo-letters)
  mk(prof([[-.1, .76], [-.06, .815], [.3, .815], [.42, .845], [.5, .89], [.9, .92], [.95, .895], [.9, .86], [.45, .82], [-.02, .75]], .37, .035, 2), MS, ct, 0, 0, 0); // two-step seat
  for (const s of [-1, 1]) { tube([s * .15, .84, .5], [s * .15, .9, .62], .018, MP, ct); tube([s * .15, .9, .62], [s * .12, .93, .96], .018, MP, ct); } // split grab rails
  for (const s of [-1, 1]) { mk(box(.1, .028, .03), MTail, ct, s * .05, .875, 1.1, .4, 0, 0, s * .4); mk(box(.1, .028, .03), MTail, ct, s * .05, .84, 1.1, .4, 0, 0, -s * .4); } // X-shaped LED tail lamps                                                          // sharp tail lamp
  mk(prof([[.83, .66], [.93, .68], [1.07, .42], [1.02, .36], [.89, .46]], .1, .012), MK, ct, 0, 0, 0);          // plate hanger
  for (const s of [-1, 1]) mk(box(.04, .03, .04), MAmb, ct, s * .1, .55, 1.03);                               // rear signals
  mk(box(.2, .12, .008), MPl, ct, 0, .44, 1.05, .35);
  // steering: bar on the fork top
  T0 = [headZ, headY]; RK = rake;
  const tilt = new THREE.Group(); tilt.position.set(0, headY, headZ); tilt.rotation.x = rake; ct.add(tilt);
  const st = B.steer = new THREE.Group(); tilt.add(st);
  for (const s of [-1, 1]) mk(cyl(.021, .021, .44), MC, st, s * .08, -.24, 0);
  B.slider = new THREE.Group(); st.add(B.slider); B.slider.position.y = -fork;
  for (const s of [-1, 1]) mk(cyl(.033, .03, .3, 8), MK, B.slider, s * .08, .15, 0);
  B.frontW = wheel(.222, .052, .18, .133, .120); B.slider.add(B.frontW);
  mk(arc(.29, .315, .95 + rake, 2.6 + rake, .15), MF, B.slider, 0, 0, 0); mk(box(.045, .07, .09), MCal, B.slider, .09, .02, .06); // fender, caliper
  mk(cyl(.05, .05, .008, 12), MAlu, B.slider, .075, 0, 0, 0, 0, PI / 2);                                        // ABS sensor ring
  mk(box(.2, .05, .07), MK, st, 0, .12, 0);                                                                     // top clamp
  controls(st, .15, .0, .37, .26, [.34, .3, -.05]);
  rider(ct, [1.1, .33, -.14], [1.46, .27], [.27, 1.145, -.065, -.33, .77], [[.15, .875, .1, -.05, .42, .14], [.17, .645, -.15, .15, .43, .11]]);
  B.cam = new THREE.Group(); B.cam.position.set(0, 1.43, .24); ct.add(B.cam);
  B.exh = new THREE.Group(); ct.add(B.exh);
  // stock: black can on the right with a silver end cap; aftermarket: shorter, louder cans
  B.buildExh = (s, cf) => {
    B.exh.clear(); const col = [0x17181b, 0x111111, 0x6f7fa8][s], m = cf ? MCF : xstd(col, .5, .45), L = [1, .85, .75][s];
    tube([.06, .2, -.02], [.15, .26, .3], .026, MC, B.exh);
    mk(prof([[.28, .3], [.32 + .5 * L, .43], [.38 + .5 * L, .41], [.38 + .5 * L, .29], [.36, .23], [.26, .26]], .13, .018), m, B.exh, .2, 0, 0);
    mk(cyl(.045, .045, .04, 10), s ? MB : MSil, B.exh, .2, .35, .4 + .5 * L, PI / 2 - .2);                       // end cap
    batchExh();
  };
}

/* ---------- Model Maker parts (data/models/<id>.json, maker/model.html, js/mdl.js) ---------- */
// A bike's "mesh": its parts are added to whatever its builder made (accessories, a new body kit), or, with "model": "custom", they are
// the whole body on the bare running gear below. Parts are drawn in bike (ct) coordinates and then hung on the handle their group names,
// keeping where they are: steer turns with the bars, slider rides with the fork lowers, rear with the rear hub.
let MESH = null;
const MATK = { paint: MP, black: MK, matte: MB, chrome: MC, alu: MAlu, metal: ME, cover: MCov, cal: MCal, rubber: MR, seat: MS, glass: MVisG, gold: MGold, light: MHead, tail: MTail, amber: MAmb };
function addMesh(M, ct, exh) {
  const { g } = buildMdl(THREE, M, k => MATK[k] || xstd(parseInt(k.slice(1), 16), .5, .1)), to = { ct, steer: B.steer, slider: B.slider, rear: B.rearH, exh: exh || ct };
  ct.updateMatrixWorld(true);
  for (const [k, grp] of Object.entries(g)) for (const o of [...grp.children]) { ct.add(o); if (to[k] !== ct) to[k].attach(o); }
}
// bare running gear for "model": "custom", placed from the model's frame (the maker's blue guides): wheels, fork, swing arm, bars, rider
// optional frame keys: disc [front, rear] disc radius m, rider [torso, head, arms, legs] = rider() arguments (a scooter's feet-forward pose)
function custom(ct) {
  const f = MESH.frame, rw = f.rw, R = rw - .04, fz = f.rearZ - f.wb, [hz, hy] = f.head, dy = f.seat[1] - .85, dz = f.seat[0] - .35, sh = (a, i, j) => a.map((v, n) => v + (n === i ? dy : n === j ? dz : 0));
  T0 = [hz, hy]; RK = f.rake * PI / 180; const [az, ay] = toSt(fz, rw);
  B.G = { rw, rearZ: f.rearZ, fork: -ay, rake: RK, pivotY: f.pivot[1], pivotZ: f.pivot[0], swingX: 0 }; B.wheelCol = 0x16171a; B.cargo = { y: f.seat[1] + .05, z: f.seat[0] + .12 };
  B.rearH = new THREE.Group(); B.rearH.position.set(0, rw, f.rearZ); ct.add(B.rearH); const [dF, dR] = f.disc || [.13, .095]; B.rearW = wheelG(R, .04, R - .038, 5, .02, true, dR); B.rearH.add(B.rearW);
  B.swing = mk(mergeGeometries([box(.03, .065, 1).translate(.1, 0, 0), box(.03, .065, 1).translate(-.1, 0, 0), box(.2, .04, .05).translate(0, 0, -.46)]), MK, ct, 0, f.pivot[1], f.pivot[0]);
  const tilt = new THREE.Group(); tilt.position.set(0, hy, hz); tilt.rotation.x = RK; ct.add(tilt);
  const st = B.steer = new THREE.Group(); tilt.add(st);
  for (const s of [-1, 1]) tube([s * .08, .05, az], [s * .08, ay + .12, az], .021, MC, st);
  mk(box(.22, .03, .08), MB, st, 0, .04, az / 2); mk(box(.2, .025, .07), MB, st, 0, -.13, az / 2);                // yokes
  B.slider = new THREE.Group(); B.slider.position.set(0, ay, az); st.add(B.slider);
  B.frontW = wheelG(R, .04, R - .038, 5, .02, true, dF); B.slider.add(B.frontW);
  clusterPlane(st, 0, .2, -.08, -.9); controls(st, .16, .07, .29, .2, [.3, .17, -.06]);
  if (f.rider) rider(ct, ...f.rider); else rider(ct, sh([1.12, .3, -.35], 0, 1), sh([1.48, .14], 0, 1), sh([.22, 1.18, 0, .6, .45], 1, 2), [sh([.15, .9, .2, .2, .45, .14], 1, 2), sh([.18, .58, .02, -.2, .42, .11], 1, 2)]);
  B.cam = new THREE.Group(); B.cam.position.set(0, 1.36 + dy, .1 + dz); ct.add(B.cam);
  B.exh = new THREE.Group(); ct.add(B.exh); const M = { ...MESH, parts: MESH.parts.filter(q => !q.v || q.v.includes(B.var)) }; // v: only on these variants (a Variant part's var)
  addMesh({ ...M, parts: M.parts.filter(q => q.g !== 'exh') }, ct);
  B.buildExh = () => { B.exh.clear(); addMesh({ ...M, parts: M.parts.filter(q => q.g === 'exh') }, ct, B.exh); batchExh(); };
}
const MODELS = { custom, sport, sniper, winner, scooter: click125, supersport, underbone, tmx, aerox, rouser, h2: ninjaH2, nmax, xmax, macho, barako, surf };
// Lamps (11.99). Colour: LED units are cool white, the halogen bikes (B.halo: Smash, TMX, Macho, Rouser) warm; the beam on the
// road (renderer's `head`) follows. lamps(on, brake): headlamp and tail lamp burn with the ignition on, the tail lamp
// brightens under braking. A fresh build is lit, so the frozen copies of other players' bikes (snapshot) keep their lights.
// hl = the garage's bulb colour (spec.hlC: yellow fog-style, ice blue...), ax = the aux lamps' own colour.
const LAMP = { on: -1, br: -1 };
function lampKind(hl, ax) { const c = hl || (B.halo ? 0xffe2a8 : 0xeef4ff); MHead.emissive.set(c); MHead.color.set(c); head.color.set(hl || (B.halo ? 0xffe6b8 : 0xf2f6ff)); if (hl) head.color.lerp(WHITEC, .25); MAux.emissive.set(ax || 0xf4f7ff); MHead.emissiveIntensity = 1.5; MTail.emissiveIntensity = 1.2; LAMP.on = LAMP.br = -1; }
const WHITEC = new THREE.Color(0xffffff);
export function lamps(on, br) {
  if (on === LAMP.on && br === LAMP.br) return; LAMP.on = on; LAMP.br = br;
  MHead.emissiveIntensity = on ? 1.5 : .05; MTail.emissiveIntensity = br ? 2.6 : on ? .8 : .06; MAux.emissiveIntensity = on ? 2.2 : .04; LED.d = 1;
  for (const m of [MHead, MTail, MAux]) { const i = PAL.get(m); if (i !== undefined) writePal(m, i); }
}
// LEDs (garage > LIGHTS): underglow strips (MGlow, plus a pool of light on the road: GLOW, placed in blobTick) and wheel rings
// (MWLed). A colour, or 'rgb' = the controller cycling through the hues. On with the ignition. ledTick runs every frame but only
// writes two palette entries, and only while something changes.
const LED = { g: 0, w: 0, d: 1, c: new THREE.Color() }, GLOWC = new THREE.Color(0);
const ledCol = (v, t, ph) => v === 'rgb' ? LED.c.setHSL((t * .22 + ph) % 1, 1, .5) : LED.c.set(v);
export function ledTick(t) {
  if (!LED.d && LED.g !== 'rgb' && LED.w !== 'rgb') return; LED.d = 0; const on = LAMP.on ? 1 : 0;
  for (const [m, v, ph] of [[MGlow, LED.g, 0], [MWLed, LED.w, .33]]) {
    if (v) m.emissive.copy(ledCol(v, t, ph)); m.emissiveIntensity = v && on ? 1.2 : 0; const i = PAL.get(m); if (i !== undefined) writePal(m, i);
    if (m === MGlow) { GLOWC.copy(v && on ? m.emissive : LED.c.set(0)); GLOW.visible = !!v && !!B.skin; }
  }
}
// what the garage can change about the model's shape: a different key = buildModel() again (main.js). Colours never rebuild.
export const shapeOf = (sp, bike) => sp ? [sp.var | 0, sp.sc && bike.sidecar ? 1 : 0, sp.tyT || 1, sp.tyW || 1, sp.tyK | 0, sp.tyS ? 1 : 0, sp.rimD | 0, sp.dscK | 0, sp.wledC ? 1 : 0, sp.mirK | 0, sp.boxK | 0, sp.glowC ? 1 : 0, sp.auxK | 0, sp.swl || 0].join() : '';
// Bolt-ons that are the same on every bike, placed from what each builder leaves behind (B.G, B.cargo, B.bar): top box on a rack
// over the tail, LED strips under the belly, a pair of aux lamps (on the bar by the switch pods; on the fork legs of the clip-on bikes).
function fit(ct, sp, wb) {
  const G = B.G;
  if (sp.boxK) {
    const [w, h, d] = [[.38, .27, .36], [.5, .31, .42], [.46, .44, .44]][sp.boxK - 1], bag = sp.boxK === 3, y0 = B.cargo.y + .025, z = Math.max(B.cargo.z + .3, G.rearZ + .1) + d / 2 - .1, m = bag ? MBoxC : MBox;
    mk(box(.2, .016, d * .8), MB, ct, 0, y0 - .012, z); for (const s of [-1, 1]) tube([s * .08, y0 - .012, z + .04], [s * .07, y0 - .13, z - d / 2 - .06], .009, MB, ct, 5); // rack plate + stays down to the tail
    if (bag) { mk(box(w, h, d), m, ct, 0, y0 + h / 2, z); mk(box(w + .012, .05, d + .012), MB, ct, 0, y0 + h - .04, z); mk(box(w * .6, h * .45, .006), MSide, ct, 0, y0 + h * .5, z + d / 2 + .003); } // insulated delivery bag: zip band, a blank panel on the back
    else {
      mk(prof([[-d / 2, 0], [d / 2 - .03, 0], [d / 2, .05], [d / 2, h * .62], [-d / 2, h * .62]].map(p => [p[0] + z, p[1] + y0]), w, .03), m, ct, 0, 0, 0);                       // base
      mk(prof([[-d / 2, h * .64], [d / 2, h * .64], [d / 2 - .04, h], [-d / 2 + .08, h]].map(p => [p[0] + z, p[1] + y0]), w * .98, .04), m, ct, 0, 0, 0);                           // lid
      mk(box(w * .7, .035, .008), MRefl, ct, 0, y0 + h * .5, z + d / 2 + .004); mk(box(w * .5, h * .4, .03), MS, ct, 0, y0 + h * .42, z - d / 2 - .012);                              // reflector, backrest pad
    }
  }
  if (sp.glowC) { const zc = G.rearZ - wb / 2, L = wb * .58; for (const s of [-1, 1]) mk(box(.016, .012, L), MGlow, ct, s * .11, .175, zc); mk(box(.2, .012, .016), MGlow, ct, 0, .175, zc + L / 2); }
  if (sp.auxK) for (const s of [-1, 1]) {
    const b = B.bar, on = b && b.mir, par = on ? B.steer : B.slider, x = s * (on ? b.lv + .06 : .15), y = on ? b.y - .05 : .27, z = on ? b.z - .06 : -.02, g = new THREE.Group(); g.position.set(x, y, z); g.rotation.x = on ? G.rake : 0; par.add(g);
    mk(cyl(.03, .024, .05, 10), MB, g, 0, 0, 0, PI / 2); mk(cyl(.025, .025, .006, 10), MAux, g, 0, 0, -.027, PI / 2); mk(box(.012, .03, .012), MB, g, 0, on ? .03 : 0, on ? .01 : .0, 0, 0, 0).position.x = on ? 0 : -s * .025;
  }
}
export function buildModel(bike, spec) {
  const sp = spec || {}; B.shape = shapeOf(sp, bike);
  Object.assign(TY, { t: sp.tyT || 1, w: sp.tyW || 1, k: sp.tyK | 0, s: sp.tyS ? 1 : 0, rd: sp.rimD | 0, dk: sp.dscK | 0, led: sp.wledC ? 1 : 0, mir: sp.mirK | 0 });
  if (B.skin) { B.skin.geometry.dispose(); B.skin.skeleton.dispose(); B.skin = null; }
  B.var = spec?.var | 0;
  B.ct.clear(); B.halo = false; B.fenderPaint = false; B.decal = null; B.look = null; B.rimCol = null; B.calCol = null; B.bar = null; B.sc = 0; B.scDz = 0; B.shk = null; B.rods = null; PAL.clear(); for (const m of [MW, MRS, MC, MWF]) palIdx(m); MESH = bike.meshData || null; MODELS[bike.model](B.ct, B.var); B.kind = bike.model; if (MESH && bike.model !== 'custom') addMesh({ ...MESH, parts: MESH.parts.filter(q => !q.v || q.v.includes(B.var)) }, B.ct);
  if (B.rods) for (const [a, b] of B.rods) coil(a, b);
  fit(B.ct, sp, bike.chassis.wb); lampKind(sp.hlC, sp.auxC); LED.d = 1;
  if (spec?.sc && bike.sidecar) { B.sc = 1; sidecar(B.ct, bike.sidecar, bike.chassis.wb); } SC_BLOB.p.z = B.scDz; // any bike with sidecar mount data
  // swing-arm length / Engine Support (sp.swl, parts-gen swarm): the rear wheel sits further back. A chain bike's arm stretches to it
  // (main.js, every frame; the shocks stay on their mounts); a scooter's whole unit swing hangs back on a visible bracket instead
  if (sp.swl) {
    const d = sp.swl, G = B.G; B.rearH.position.z += d; G.rearZ += d; if (B.shk) for (const o of B.shk) o.position.z -= d; // the shocks stay on their mounts
    if (bike.drivetrain === 'cvt') { for (const s of [-1, 1]) mk(box(.012, .05, d + .05), MAlu, B.ct, G.swingX + .1 + s * .075, G.pivotY, G.pivotZ + d / 2); mk(cyl(.014, .014, .19, 8), MC, B.ct, G.swingX + .1, G.pivotY, G.pivotZ + d, 0, 0, PI / 2); G.pivotZ += d; }
  }
  setLiveryUV();
  const pc = bike.chassis.pil; // pillion seat (data/bikes/*.json chassis.pil): where the recoloured rider copy goes + the passenger's eye (ride.js)
  B.G.pil = pc ? { dz: pc.dz, dy: pc.dy, hip: B.hip, cam: { x: .1, y: B.cam.position.y + pc.dy + .08, z: B.cam.position.z + pc.dz } } : null;
  // rider: one mesh per material, still listed in B.rider (camera toggles visibility, crashes move them)
  const rm = new Map(); for (const o of B.rider) { if (!rm.has(o.material)) rm.set(o.material, []); rm.get(o.material).push(o); }
  B.rider = [...rm.values()].map(L => L.length > 1 ? mergeList(L, B.ct) : L[0]);
  batchBike(); mergeStatic(B.ct, new Set(B.rider));
  // shadows: on the island the bike draws a contact blob (below) instead of casting into the sun's shadow map; only the
  // garage studio turns real casting back on (skinned bike, rider, exhaust; the small textured leftovers never cast)
  bikeShadow(!!B.castSh);
  const bb = B.skin.geometry.boundingBox || (B.skin.geometry.computeBoundingBox(), B.skin.geometry.boundingBox), front = bb.min.z + B.G.rw;
  B.G.sh = { zc: (front + B.G.rearZ) / 2, d: Math.max(.8, B.G.rearZ - front), w: Math.min(.8, Math.max(.5, bb.max.x - bb.min.x)) }; bikeBlob(BLOB_ME, B.G);
  B.root.traverse(o => { if (o.isMesh) o.userData.pk = 1; }); // the local bike reads the light probes' sample (probefig.js); snapshot() sets remote copies back to 0
}
export function bikeShadow(on) {
  B.castSh = on; const keep = new Set([B.skin, ...B.rider]);
  B.ct.traverse(o => { if (o.isMesh) o.castShadow = on && (keep.has(o) || o.parent === B.exh); });
}

/* ---------- contact shadows ---------- */
// Bikes (local + remote) and the thrown rider don't cast into the sun's shadow map: a skinned bike + rider per player was
// the priciest part of the shadow pass, and Low had no bike shadow at all. Instead one InstancedMesh of soft ground blobs,
// one draw call for every bike: an ellipse under the bike with darker cores at the two tyre contacts. Each blob sits on
// the ground under the bike's centre (so it slides out as the bike leans, and follows a crash), spreads as the bike tips
// over, tilts with the slope between the wheels, fades out with height (jumps), and slides a little away from the sun
// (or moon) so it peeks out from under the bike like a real shadow would. Fogged like the ground under it.
// bk per instance: x = strength, y = tyre cores.
const BLOBN = 16, BK = new THREE.InstancedBufferAttribute(new Float32Array(BLOBN * 2), 2), WQ = .5 / 1.6; // quad = 1.6 x the wheel spacing
BK.setUsage(THREE.DynamicDrawUsage);
const blobMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
{
  const k = instancedBufferAttribute(BK), q = uv().sub(.5);
  const body = smoothstep(0, .55, q.mul(2).length().oneMinus());                                            // soft ellipse, flat middle
  const c = smoothstep(0, .7, vec2(q.x.div(.3), q.y.abs().sub(WQ).div(.13)).length().oneMinus());            // tyre contacts
  blobMat.colorNode = vec3(0); blobMat.opacityNode = body.mul(.6).max(c.mul(k.y).mul(.85)).mul(k.x);
}
const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2); // bk reaches the shader through the node only: also adding it to the geometry reads as 0 (r186 WebGL)
const BLOB = new THREE.InstancedMesh(blobGeo, blobMat, BLOBN); BLOB.name = 'bikeBlobs'; BLOB.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
BLOB.frustumCulled = false; BLOB.castShadow = BLOB.receiveShadow = false; BLOB.count = 1; BLOB.setMatrixAt(0, new THREE.Matrix4()); scene.add(BLOB); // 1 empty instance: the warm-up compiles it
// Underglow (garage > LIGHTS): one additive pool of light on the road under the player's own bike, placed like its blob below.
const GLOW = new THREE.Mesh(blobGeo, new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
{ const q = uv().sub(.5).mul(2), e = smoothstep(0, 1, q.length().oneMinus()); GLOW.material.colorNode = uniform(GLOWC).mul(e.mul(e).mul(1.6).add(e.mul(.35))); }
GLOW.name = 'underglow'; GLOW.matrixAutoUpdate = false; GLOW.frustumCulled = false; GLOW.castShadow = GLOW.receiveShadow = false; GLOW.visible = false; scene.add(GLOW);
// entry: b = the object whose frame is the bike's (its point p = the bike's middle, h0 above the ground when upright),
// d = wheel spacing, w = width, spread = widening when tipped over (default 1.4), cores = tyre-contact strength, vis() = draw it now, ground = optional floor height fn
const BL = new Set();
export const blobAdd = e => (BL.add(e), e), blobDel = e => { BL.delete(e); };
// the player's own bike (studio.js sets ground / off while the garage is open)
export const BLOB_ME = blobAdd({ b: B.body, p: new THREE.Vector3(), h0: .45, d: 1.3, w: .7, cores: 1, vis: () => !!B.skin, ground: null, off: false });
const SC_BLOB = blobAdd({ b: B.body, p: new THREE.Vector3(.97, -.15, 0), h0: .45, d: 1.9, w: 1.1, cores: 0, vis: () => !!B.skin && !!B.sc, ground: null, off: false }); // tricycle sidecar
export function bikeBlob(e, G) { const s = G.sh; if (s) { e.p.set(0, -.15, s.zc); e.d = s.d; e.w = s.w; } return e; } // body-local: ct sits .6 below body
const bp = new THREE.Vector3(), bf = new THREE.Vector3(), bu = new THREE.Vector3(), bm = new THREE.Matrix4(), bq = new THREE.Quaternion(), be = new THREE.Euler(0, 0, 0, 'YXZ'), bs = new THREE.Vector3();
const sd = new THREE.Vector3();
export function blobTick(H) {
  // away-from-light offset per metre of height (the bike's middle is ~.5 m up): tan of the light's zenith angle, capped
  sd.subVectors(sun.position, sun.target.position).normalize(); const sh = Math.hypot(sd.x, sd.z), lit = Math.min(1, sun.intensity / 1.2);
  const off = sh > 1e-3 ? Math.min(.6, .5 * sh / Math.max(.3, sd.y)) * lit / sh : 0, ox = -sd.x * off, oz = -sd.z * off;
  let n = 0;
  for (const e of BL) {
    if (n >= BLOBN || e.off || !e.vis()) continue;
    e.b.updateWorldMatrix(true, false); const mw = e.b.matrixWorld;
    bp.copy(e.p).applyMatrix4(mw); bf.set(0, 0, -1).transformDirection(mw); bu.set(0, 1, 0).transformDirection(mw);
    bf.y = 0; if (bf.lengthSq() < .04) { bf.set(bu.x, 0, bu.z); if (bf.lengthSq() < 1e-4) bf.set(0, 0, -1); } bf.normalize(); // nose straight up/down: the up axis lies along the ground
    const gr = e.ground || H, hd = e.d / 2, hf = gr(bp.x + bf.x * hd, bp.z + bf.z * hd), hr = gr(bp.x - bf.x * hd, bp.z - bf.z * hd), gy = (hf + hr) / 2;
    const air = Math.max(0, bp.y - gy - e.h0), fade = 1 - Math.min(1, Math.max(0, (air - .1) / 2.1)), grow = 1 + air * .25, tip = 1 - Math.abs(bu.y), spread = e.spread ?? 1.4;
    if (fade <= 0) continue;
    be.set(Math.atan2(hf - hr, e.d), Math.atan2(-bf.x, -bf.z), 0); bq.setFromEuler(be);
    bs.set(e.w * (1 + tip * spread) * grow, 1, e.d * 1.6 * grow); bm.compose(bp.set(bp.x + ox * fade, gy + .02, bp.z + oz * fade), bq, bs);
    BLOB.setMatrixAt(n, bm); BK.array[n * 2] = .85 * fade; BK.array[n * 2 + 1] = e.cores * (1 - tip); n++;
  }
  if (GLOW.visible) { // same placement as the player's blob (which the garage's real shadows switch off), without the sun's offset
    const e = BLOB_ME; e.b.updateWorldMatrix(true, false); const mw = e.b.matrixWorld; bp.copy(e.p).applyMatrix4(mw); bf.set(0, 0, -1).transformDirection(mw); bf.y = 0; if (bf.lengthSq() < .04) bf.set(0, 0, -1); bf.normalize();
    const gr = e.ground || H, hd = e.d / 2, hf = gr(bp.x + bf.x * hd, bp.z + bf.z * hd), hr = gr(bp.x - bf.x * hd, bp.z - bf.z * hd), gy = (hf + hr) / 2, air = Math.max(0, bp.y - gy - e.h0);
    be.set(Math.atan2(hf - hr, e.d), Math.atan2(-bf.x, -bf.z), 0); bq.setFromEuler(be); bs.set(1.7 + air, 1, e.d * 2 + air); GLOW.matrix.compose(bp.set(bp.x, gy + .03, bp.z), bq, bs); GLOW.matrixWorldNeedsUpdate = true;
    GLOW.material.opacity = Math.max(0, 1 - air / 1.5); // fades out over a jump
  }
  if (!n) { BK.array[0] = 0; n = 1; } // keep one (invisible) instance: count 0 would skip the draw and its pipeline
  BLOB.count = n; BLOB.instanceMatrix.needsUpdate = true; BK.needsUpdate = true;
}
// cfb: body 0 paint / 1 carbon / 2 paint-tinted carbon · cff fenders · cfw wheels · cfx muffler cover · B.rimCol: a builder's stock rim tape
export function applyLook(spec) {
  drawLivery(B.kind, '#' + new THREE.Color(spec.c).getHexString(), spec.lv || ''); MP.userData.r = spec.pfR ?? spec.rough ?? .3; MP.userData.mt = spec.pfM ?? spec.metal ?? .2; // matt paints: rougher; mirror-coated paints: metallic
  MP.userData.cc0 = spec.pfC ?? 1; EXF = spec.exC ? [spec.exC, spec.exR ?? .3, spec.exM ?? 1] : null; MSpr.color.set(spec.sprC || 0x28282b); // garage Paint finish (lacquer), Pipe finish, Shock springs
  carbon(MP, !!spec.cfb, spec.c, spec.cfb === 2); carbon(MF, !!spec.cff, B.fenderPaint ? spec.c : 0x15161a); const wc = spec.wc || B.wheelCol; carbon(MW, !!spec.cfw, wc); // wc: paint scheme's own wheel colour
  MRS.color.set(spec.rim || B.rimCol || wc); MCov.color.set(spec.ec || 0x60656d); MFrm.color.set(spec.fc || 0x3fae2a); if (B.decal) B.decal.color.set(spec.hd || '#f1f1ec');
  MCal.color.set(spec.calC || B.calCol || 0x15161a); MLev.color.set(spec.levC || 0xd5dae0); MGrip.color.set(spec.grpC || 0x0d0d0d); MS.color.set(spec.seatC || 0x1b1b1b);
  MSide.color.set(spec.tyS || 0xf1f1ec); MBoxC.color.set(spec.boxC || 0x1faa55); lampKind(spec.hlC, spec.auxC); LED.g = spec.glowC || 0; LED.w = spec.wledC || 0; LED.d = 1;
  if (B.look) B.look(spec); B.buildExh(spec.snd, !!spec.cfx); syncPal(); ledTick(0); // B.look: a builder's own trim colours (palette entries, so no rebuild)
}

/* ---------- remote players (net.js) ---------- */
// snapshot(): a frozen copy of the bike exactly as it is built and painted right now (main.js builds the remote bike into
// B, snapshots it, then rebuilds the local one). Own palette arrays + livery canvas, so later paint changes don't leak.
// twin(tpl): one more instance of a snapshot (shares geometry and materials). h = the animated handles in the copy.
const HK = ['lean', 'body', 'steer', 'slider', 'frontW', 'rearW', 'rearH', 'swing'];
function pair(a, b, m) { m.set(a, b); for (let i = 0; i < a.children.length; i++) pair(a.children[i], b.children[i], m); }
function handles(src, h0, m) { const h = {}; for (const k of HK) h[k] = m.get(h0[k]); h.rider = h0.rider.map(r => m.get(r)); return h; }
export function snapshot() {
  const cams = []; B.root.traverse(o => { if (o.isCamera) cams.push([o, o.parent]); }); for (const [c, p] of cams) p.remove(c);
  const o = skelClone(B.root), m = new Map(); pair(B.root, o, m); for (const [c, p] of cams) p.add(c);
  const cv = document.createElement('canvas'); cv.width = LW; cv.height = LH; cv.getContext('2d').drawImage(LIV.c, 0, 0);
  const lt = new THREE.CanvasTexture(cv); lt.colorSpace = THREE.SRGBColorSpace; lt.anisotropy = 4;
  const mt = palMat(PA.map(v => v.clone()), PB.map(v => v.clone()), PE.map(v => v.clone()), lt), dec = B.decal ? B.decal.clone() : null, drop = [];
  o.traverse(x => { if (!x.isMesh) return; x.castShadow = false; x.userData.pk = 0; if (x.material === MT) x.material = mt; else if (dec && x.material === B.decal) x.material = dec; else if (x.material.map === cluTex) drop.push(x); });
  for (const x of drop) x.parent.remove(x);
  const h = handles(B.root, B, m); h.rider.forEach(r => r.visible = true);
  return { o, h, G: { ...B.G }, kind: B.kind, dispose() { mt.dispose(); lt.dispose(); if (dec) dec.dispose(); } };
}
export function twin(tpl) { const o = skelClone(tpl.o), m = new Map(); pair(tpl.o, o, m); return { o, h: handles(tpl.o, tpl.h, m) }; }
// the local bike's skinned mesh now belongs to a snapshot: buildModel() must not dispose its geometry
export function releaseSkin() { B.skin = null; }
