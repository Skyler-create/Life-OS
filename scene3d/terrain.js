// scene3d/terrain.js: the land. Height field, switchback trail, stream and lake,
// the terrain mesh, far ridges, and everything that grows or lies on the ground.
// Pure construction code: nothing here runs per frame except the tiny update() hooks.
import * as THREE from '../vendor/three/three.module.min.js';

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/* Seeded random numbers, so the world is the same on every device and every visit. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Where things are. x is right, z is towards the viewer, y is up. One unit is about a metre. */
export const SITE = {
  peak: { x: 0, z: -17 },
  fire: { x: 0, z: 5.4 },
  tent: { x: -4.4, z: 4.6, rot: 0.55 },
  lampA: { x: 2.7, z: 3.4 },
  lampB: { x: 7.1, z: 5.4 },
  lake: { x: 13.6, z: 12.2, rx: 7.6, rz: 5.4, level: -0.42 },
  cabin: { x: 6.0, z: -0.8, rot: -0.1, y: 0.62, hw: 1.9, hd: 1.5 },
  bridge: { x: 1.5, z: 1.95 },
  hammock: { ax: -9.7, az: 4.5, bx: -7.3, bz: 2.9 },
  stage: { x: 0, z: -8 },           // middle of the part of the world the camera looks at
};

/* ---------- noise ---------- */
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z) {
  return vnoise(x, z) * 0.5 + vnoise(x * 2.03 + 11.3, z * 2.03 - 7.1) * 0.3 + vnoise(x * 4.1 - 3.7, z * 4.1 + 5.9) * 0.2;
}
/* the concept's gentle ground ripple: kept, because it is part of the look around camp */
const ripple = (x, z) => Math.sin(x * 0.55 + z * 0.23) * 0.5 + Math.sin(z * 0.71 - x * 0.31 + 2) * 0.35 + Math.sin(x * 1.7 + z * 1.3) * 0.16;

/* Lesser peaks around the main one: x, z, height, radius, rocky (1) or wooded (0). */
const PEAKS = [
  [-19, -25, 9.5, 14, 1], [20, -28, 11, 15, 1], [-8, -46, 12.5, 19, 1], [31, -52, 14, 22, 1], [-45, -47, 13, 21, 1],
  [-35, -9, 6.2, 16, 0], [39, -13, 7.6, 18, 0], [-62, -22, 9, 24, 0], [66, -30, 10, 26, 0], [58, 14, 5.5, 20, 0], [-56, 20, 5, 19, 0],
];

/* Cliff bands: a bench and a steep step cut into the flanks of the main mountain.
   a0..a1 is the compass sector (radians, atan2(dz, dx) from the peak), h0..h1 the heights it reshapes.
   The left band is the one the waterfall drops over. */
const BANDS = [
  { a0: 2.06, a1: 3.18, h0: 4.4, h1: 7.4 },
  { a0: -0.09, a1: 1.08, h0: 6.3, h1: 9.1 },
  { a0: -2.7, a1: -0.5, h0: 8.6, h1: 11.8 },
  { a0: 2.2, a1: 3.0, h0: 10.4, h1: 12.6 },
];
const bench = t => t < 0.62 ? t * (0.18 / 0.62) : t < 0.88 ? 0.18 + (t - 0.62) * (0.77 / 0.26) : 0.95 + (t - 0.88) * (0.05 / 0.12);

function mainPeak(x, z) {
  const dx = x - SITE.peak.x, dz = z - SITE.peak.z, d = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
  const ridge = 1 + 0.13 * Math.sin(a * 3 + 0.6) + 0.07 * Math.sin(a * 7);
  let m = 18 * Math.pow(clamp(1 - d / (20 * ridge)), 1.3);
  for (let i = 0; i < BANDS.length; i++) {               // the height is asked for in every frame: plain loops, nothing made
    const b = BANDS[i];
    if (m <= b.h0 || m >= b.h1) continue;
    let w = Math.min(sstep(b.a0, b.a0 + 0.2, a), 1 - sstep(b.a1 - 0.2, b.a1, a));
    if (w <= 0) continue;
    m = lerp(m, b.h0 + (b.h1 - b.h0) * bench((m - b.h0) / (b.h1 - b.h0)), w);
  }
  return m;
}

/* The ground before anything is cut into it. */
function rawH(x, z) {
  const d = Math.hypot(x - SITE.peak.x, z - SITE.peak.z);
  let m = mainPeak(x, z);
  for (let i = 0; i < PEAKS.length; i++) {
    const p = PEAKS[i], dd = Math.hypot(x - p[0], z - p[1]);
    if (dd < p[3]) m = Math.max(m, p[2] * Math.pow(1 - dd / p[3], 1.2));
  }
  // rolling country further out; the valley in front of camp stays low so the camera has a clear view
  const rr = Math.hypot(x - SITE.stage.x, z - SITE.stage.z);
  if (rr > 34) {
    const valley = Math.exp(-(x * x) / (46 * 46)) * sstep(-6, 26, z);
    const near = 11 * sstep(34, 120, rr) * (1 - 0.9 * valley) * Math.max(0, fbm(x / 41 + 3.1, z / 41 - 1.7) - 0.4) * 2.2;
    const far = 30 * sstep(140, 560, rr) * (1 - 0.6 * valley) * Math.max(0, fbm(x / 170 - 8.3, z / 170 + 4.4) - 0.36);
    m = Math.max(m, near + far);
  }
  const flat = clamp((Math.hypot(x, z - 4) - 6) / 7);
  return m + ripple(x, z) * (0.12 + 0.55 * flat) * (d < 3 ? 0.3 : 1);
}

/* ---------- the land: heights, trail, stream ---------- */
export function createLand() {
  const lake = SITE.lake, cabin = SITE.cabin;

  /* lake: q is 1 on the nominal shore, below 1 inside */
  const lakeQ = (x, z) => {
    const dx = (x - lake.x) / lake.rx, dz = (z - lake.z) / lake.rz;
    const a = Math.atan2(dz, dx);
    return Math.hypot(dx, dz) / (1 + 0.1 * Math.sin(a * 3 + 1.3) + 0.06 * Math.sin(a * 5 + 0.4));
  };
  /* ground with the lake basin and the levelled cabin site, but no stream or trail yet */
  function baseH(x, z) {
    let h = rawH(x, z);
    const cx = x - cabin.x, cz = z - cabin.z;
    if (Math.abs(cx) < 5 && Math.abs(cz) < 5) {
      const c = Math.cos(cabin.rot), s = Math.sin(cabin.rot);
      const lx = Math.abs(cx * c - cz * s), lz = Math.abs(cx * s + cz * c);
      const k = Math.max(lx - cabin.hw, lz - cabin.hd);
      h = lerp(cabin.y, h, sstep(0.5, 1.9, k));
    }
    if (Math.abs(x - lake.x) < lake.rx * 1.5 && Math.abs(z - lake.z) < lake.rz * 1.5) {
      const q = lakeQ(x, z);
      if (q < 1.3) h = lerp(h, lake.level - 0.12 - 1.0 * sstep(1.0, 0.3, q), sstep(1.3, 0.8, q));
    }
    return h;
  }

  /* ----- stream: from above the waterfall on the left flank, round the foot of the mountain, into the lake ----- */
  const SM = 110;
  const sCurve = new THREE.CatmullRomCurve3([
    [-7.5, -10.7], [-8.35, -9.99], [-9.1, -9.36], [-9.75, -8.8], [-10.7, -7.9], [-11.3, -5.6], [-10.7, -3.0], [-9.3, -0.8],
    [-6.8, 0.95], [-2.8, 1.85], [1.5, 1.95], [5.0, 1.6], [9.0, 1.75], [12.1, 3.5], [13.6, 5.9], [13.9, 8.3],
  ].map(p => new THREE.Vector3(p[0], 0, p[1])), false, 'catmullrom', 0.5);
  const sPts = sCurve.getSpacedPoints(SM);
  const stream = new Float32Array((SM + 1) * 4);        // x, y (water surface), z, half width
  {
    // water only runs downhill: follow the ground, never rise again, and never sink below the lake
    let run = Infinity;
    for (let i = 0; i <= SM; i++) {
      const p = sPts[i];
      run = Math.max(lake.level + 0.12, Math.min(run - 0.004, baseH(p.x, p.z)));
      stream[i * 4] = p.x; stream[i * 4 + 1] = run - 0.1; stream[i * 4 + 2] = p.z;
      stream[i * 4 + 3] = lerp(0.36, 0.6, sstep(0.15, 0.8, i / SM));
    }
    // the plunge pool under the fall is wider
    for (let i = 0; i <= SM; i++) {
      const d = Math.hypot(stream[i * 4] + 9.75, stream[i * 4 + 2] + 8.8);
      stream[i * 4 + 3] += 0.55 * sstep(1.3, 0.2, d);
    }
  }
  const SB = { x0: -13.5, x1: 16, z0: -12.5, z1: 10 };
  /* distance to the stream's centre line; out[0] = distance, out[1] = water height there, out[2] = half width */
  const sOut = [0, 0, 0];
  function streamNear(x, z) {
    sOut[0] = 99; sOut[1] = 0; sOut[2] = 0.5;
    if (x < SB.x0 || x > SB.x1 || z < SB.z0 || z > SB.z1) return sOut;
    let best = 1e9, j = 0;
    for (let i = 0; i <= SM; i++) {
      const dx = stream[i * 4] - x, dz = stream[i * 4 + 2] - z, d = dx * dx + dz * dz;
      if (d < best) { best = d; j = i; }
    }
    sOut[0] = Math.sqrt(best); sOut[1] = stream[j * 4 + 1]; sOut[2] = stream[j * 4 + 3];
    return sOut;
  }

  /* ----- trail: camp, footbridge, seven switchbacks, summit ----- */
  const pts = [[0.7, 3.9], [SITE.bridge.x, SITE.bridge.z], [1.9, 0.3]];
  const legs = 7;
  for (let i = 1; i <= legs; i++) {
    const t = i / legs, z = lerp(0.5, -15.6, Math.pow(t, 0.92)), w = lerp(6.4, 0.5, Math.pow(t, 0.8));
    pts.push([i === legs ? 0 : (i % 2 ? -w : w), z]);
  }
  pts.push([SITE.peak.x, SITE.peak.z]);
  const tCurve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], 0, p[1])), false, 'catmullrom', 0.35);
  const TN = 260;
  const tPts = tCurve.getSpacedPoints(TN);
  const trail = new Float32Array((TN + 1) * 3);
  {
    const ys = new Float32Array(TN + 1);
    for (let i = 0; i <= TN; i++) ys[i] = baseH(tPts[i].x, tPts[i].z);
    for (let k = 0; k < 3; k++) for (let i = 1; i < TN; i++) ys[i] = (ys[i - 1] + ys[i] * 2 + ys[i + 1]) / 4;
    for (let i = 0; i <= TN; i++) {
      const p = tPts[i];
      // lift the path onto the bridge deck where it crosses the stream
      const ds = streamNear(p.x, p.z)[0];
      trail[i * 3] = p.x; trail[i * 3 + 1] = ys[i] + 0.3 * sstep(2.1, 0.7, ds); trail[i * 3 + 2] = p.z;
    }
  }
  const tOut = [0, 0, 0];
  /* distance to the trail's centre line; out[1] = trail height there, out[2] = index of the nearest sample */
  function trailNear(x, z) {
    tOut[0] = 99; tOut[1] = 0; tOut[2] = 0;
    if (Math.abs(x) > 11 || z > 6 || z < -20) return tOut;
    let best = 1e9, j = 0;
    for (let i = 0; i <= TN; i++) {
      const dx = trail[i * 3] - x, dz = trail[i * 3 + 2] - z, d = dx * dx + dz * dz;
      if (d < best) { best = d; j = i; }
    }
    tOut[0] = Math.sqrt(best); tOut[1] = trail[j * 3 + 1]; tOut[2] = j;
    return tOut;
  }
  /* point on the trail, t from 0 (camp) to 1 (summit) */
  function trailAt(t, out) {
    const f = clamp(t) * TN, i = Math.min(TN - 1, Math.floor(f)), k = f - i, a = i * 3;
    return out.set(lerp(trail[a], trail[a + 3], k), lerp(trail[a + 1], trail[a + 4], k), lerp(trail[a + 2], trail[a + 5], k));
  }

  /* the finished ground */
  function H(x, z) {
    let h = baseH(x, z);
    const s = streamNear(x, z), ds = s[0], sy = s[1], sw = s[2];
    const t = trailNear(x, z);
    if (t[0] < 1.4) h = lerp(t[1], h, Math.max(clamp((t[0] - 0.45) / 0.9), 1 - sstep(sw + 0.2, sw + 0.8, ds)));
    if (ds < sw + 1.3) h = lerp(Math.min(h, sy - 0.2), h, sstep(sw + 0.15, sw + 1.25, ds));
    return h;
  }

  /* waterfall: the steepest stretch of the stream */
  let fallTop = 0, fallBase = 0;
  for (let i = 1; i <= SM; i++) {
    const drop = stream[(i - 1) * 4 + 1] - stream[i * 4 + 1];
    if (drop > 0.25) { if (!fallTop) fallTop = i - 1; fallBase = i; }
  }
  return { H, baseH, lakeQ, trail, TN, trailAt, trailNear, stream, SM, streamNear, fallTop, fallBase, lake };
}

/* ---------- colours by season ---------- */
const C = hex => new THREE.Color(hex);
const SEASONS = {
  //         meadow, meadow 2, dry patch, forest floor, rock, rock 2, cliff, snow, trail, snow line, snow patches, far hills
  summer: { grass: C('#7d8a48'), grass2: C('#96974f'), grass3: C('#8d8046'), floor: C('#5f6f3f'), rock: C('#93715d'), rock2: C('#7c5d4e'), cliff: C('#6a4f44'), snow: C('#fff4e6'), path: C('#f0cd96'), far: C('#64743f'), snowLine: 11.2, patch: 0, farSnow: 0 },
  spring: { grass: C('#76934a'), grass2: C('#93a552'), grass3: C('#a3a85a'), floor: C('#587340'), rock: C('#93715d'), rock2: C('#7c5d4e'), cliff: C('#6a4f44'), snow: C('#fff4e6'), path: C('#eecb94'), far: C('#5f7a42'), snowLine: 10.0, patch: 0, farSnow: 0.15 },
  autumn: { grass: C('#8f8a45'), grass2: C('#aa974b'), grass3: C('#b48a42'), floor: C('#6e6a3c'), rock: C('#93715d'), rock2: C('#7c5d4e'), cliff: C('#6a4f44'), snow: C('#fff4e6'), path: C('#f0cd96'), far: C('#7a7240'), snowLine: 10.6, patch: 0, farSnow: 0.1 },
  winter: { grass: C('#7d7f55'), grass2: C('#918d60'), grass3: C('#a59c78'), floor: C('#5f6848'), rock: C('#8f7262'), rock2: C('#7a6053'), cliff: C('#66504a'), snow: C('#f6f3f4'), path: C('#d3ae7c'), far: C('#8d937a'), snowLine: 7.0, patch: 0.42, farSnow: 0.75 },
};
const C_BED = C('#5d6b62'), C_SAND = C('#d8c79c'), C_EARTH = C('#9a7a52'), C_LAKEBED = C('#4a6a6c');

/* ---------- terrain mesh ----------
   A fine 0.5 m grid on the stage, then eight rings, each with cells twice as large, out to about 2.6 km.
   Where a ring meets the finer grid inside it, the coarse cells are split at the finer grid's extra vertex,
   so the surface is watertight with no seams. The far rim is always lost in the haze. */
const LEVELS = (() => {
  const out = [{ cell: 0.5, x0: -26, x1: 26, z0: -38, z1: 20 }];
  for (let k = 1; k <= 8; k++) {
    const p = out[k - 1], cell = p.cell * 2, next = cell * 2, pad = 10 * cell;
    out.push({ cell, x0: Math.floor((p.x0 - pad) / next) * next, x1: Math.ceil((p.x1 + pad) / next) * next,
      z0: Math.floor((p.z0 - pad) / next) * next, z1: Math.ceil((p.z1 + pad) / next) * next });
  }
  return out;
})();

function gridFaces(land, from, to) {
  const { H } = land;
  let quads = 0;
  for (let k = from; k <= to; k++) {
    const L = LEVELS[k], P = k ? LEVELS[k - 1] : null;
    quads += ((L.x1 - L.x0) * (L.z1 - L.z0) - (P ? (P.x1 - P.x0) * (P.z1 - P.z0) : 0)) / (L.cell * L.cell);
  }
  const pos = new Float32Array(Math.ceil(quads * 2.2) * 9);
  let n = 0;
  const tri = (a, b, c) => { for (const v of [a, b, c]) { pos[n++] = v[0]; pos[n++] = v[1]; pos[n++] = v[2]; } };
  for (let k = from; k <= to; k++) {
    const L = LEVELS[k], P = k ? LEVELS[k - 1] : null, cell = L.cell;
    const nx = Math.round((L.x1 - L.x0) / cell), nz = Math.round((L.z1 - L.z0) / cell), W = nx + 1;
    const vx = new Float32Array(W * (nz + 1)), vy = new Float32Array(W * (nz + 1)), vz = new Float32Array(W * (nz + 1));
    const onInner = (x, z) => P && x >= P.x0 && x <= P.x1 && z >= P.z0 && z <= P.z1;
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      let x = L.x0 + i * cell, z = L.z0 + j * cell;
      if (P && x > P.x0 && x < P.x1 && z > P.z0 && z < P.z1) continue;                 // covered by the finer level
      // vertices are nudged off the grid for the hand-cut look, except on the seams between levels
      if (i > 0 && i < nx && j > 0 && j < nz && !onInner(x, z)) {
        x += (hash2(i * 7 + k * 131, j * 13 + 17) - 0.5) * cell * 0.46;
        z += (hash2(i * 11 + 5, j * 3 + k * 71) - 0.5) * cell * 0.46;
      }
      const q = j * W + i;
      vx[q] = x; vy[q] = H(x, z); vz[q] = z;
    }
    const V = q => [vx[q], vy[q], vz[q]];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x0 = L.x0 + i * cell, z0 = L.z0 + j * cell, x1 = x0 + cell, z1 = z0 + cell;
      if (P && x0 >= P.x0 && x1 <= P.x1 && z0 >= P.z0 && z1 <= P.z1) continue;
      const a = V(j * W + i), b = V(j * W + i + 1), c = V((j + 1) * W + i), d = V((j + 1) * W + i + 1);
      const ring = [a, c, d, b];                                                        // counter-clockwise seen from above
      // which edge, if any, lies on the finer level's rim: 0 = left (a-c), 1 = near (c-d), 2 = right (d-b), 3 = far (b-a)
      let e = -1;
      if (P && z0 >= P.z0 && z1 <= P.z1) { if (x0 === P.x1) e = 0; else if (x1 === P.x0) e = 2; }
      if (P && x0 >= P.x0 && x1 <= P.x1) { if (z1 === P.z0) e = 1; else if (z0 === P.z1) e = 3; }
      if (e >= 0) {
        const p = ring[e], q = ring[(e + 1) % 4], mx = (p[0] + q[0]) / 2, mz = (p[2] + q[2]) / 2, m = [mx, H(mx, mz), mz];
        tri(m, ring[(e + 1) % 4], ring[(e + 2) % 4]); tri(m, ring[(e + 2) % 4], ring[(e + 3) % 4]); tri(m, ring[(e + 3) % 4], ring[e]);
      } else if (hash2(i * 3 + k, j * 5 + 1) > 0.5) { tri(a, c, b); tri(b, c, d); } else { tri(a, c, d); tri(a, d, b); }
    }
  }
  return pos.subarray(0, n);
}

/* Builds the two ground meshes (the stage and the country around it) and a repaint() for seasons. */
export function buildTerrain(land, material) {
  const parts = [gridFaces(land, 0, 1), gridFaces(land, 2, 8)].map((pos, part) => {
    const faces = pos.length / 9, nor = new Int8Array(pos.length), col = new Float32Array(pos.length);
    const kind = new Uint8Array(faces), rnd = new Float32Array(faces), slope = new Float32Array(faces);
    for (let f = 0; f < faces; f++) {
      const o = f * 9;
      const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
      const wx = pos[o + 6] - pos[o], wy = pos[o + 7] - pos[o + 1], wz = pos[o + 8] - pos[o + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      for (let v = 0; v < 3; v++) { nor[o + v * 3] = nx * 127; nor[o + v * 3 + 1] = ny * 127; nor[o + v * 3 + 2] = nz * 127; }
      slope[f] = ny; rnd[f] = hash2(f * 31 + part * 977, f * 17 + 3);
      if (part) continue;
      const cx = (pos[o] + pos[o + 3] + pos[o + 6]) / 3, cy = (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3, cz = (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3;
      const s = land.streamNear(cx, cz), ds = s[0], sw = s[2];
      if (ds < sw + 0.4) kind[f] = 2;
      else if (land.trailNear(cx, cz)[0] < 0.62 && ds > sw + 0.75) kind[f] = 1;
      else if (Math.abs(cx - land.lake.x) < 12 && Math.abs(cz - land.lake.z) < 9 && land.lakeQ(cx, cz) < 1.32 && cy < land.lake.level + 0.24) kind[f] = cy < land.lake.level - 0.03 ? 3 : 4;
      else if (Math.hypot(cx - SITE.fire.x, cz - SITE.fire.z) < 2.3 + rnd[f] * 0.9) kind[f] = 5;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true; mesh.castShadow = false;   // the ground only receives: its own shadows cost 30k triangles a pass and add little
    mesh.matrixAutoUpdate = false;
    if (part) mesh.frustumCulled = false;
    return { mesh, pos, col, kind, rnd, slope, faces };
  });

  const c = new THREE.Color(), rockyPeaks = PEAKS.filter(p => p[4]);
  /* how bare the ground is at a place: 1 on the big mountain and the rocky peaks, 0 on the wooded hills */
  const rocky = (x, z) => {
    if (Math.hypot(x - SITE.peak.x, z - SITE.peak.z) < 21.5) return 1;
    for (const p of rockyPeaks) if (Math.hypot(x - p[0], z - p[1]) < p[3]) return 1;
    return Math.hypot(x, z + 8) > 150 ? 0.6 : 0;
  };
  function repaint(seasonName) {
    const P = SEASONS[seasonName] || SEASONS.summer;
    for (const part of parts) {
      const { pos, col, kind, rnd, slope, faces } = part;
      for (let f = 0; f < faces; f++) {
        const o = f * 9, r = rnd[f], ny = slope[f];
        const x = (pos[o] + pos[o + 3] + pos[o + 6]) / 3, y = (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3, z = (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3;
        const k = kind[f];
        if (k === 1) c.copy(P.path).multiplyScalar(0.93 + r * 0.09);
        else if (k === 2) c.copy(C_BED).multiplyScalar(0.85 + r * 0.25);
        else if (k === 3) c.copy(C_LAKEBED).multiplyScalar(0.8 + r * 0.3);
        else if (k === 4) c.copy(C_SAND).multiplyScalar(0.9 + r * 0.14);
        else {
          const patchy = fbm(x / 9 + 2.2, z / 9 - 4.1), rk = rocky(x, z), far = sstep(90, 420, Math.hypot(x, z + 8));
          c.copy(P.grass).lerp(P.grass2, r).lerp(P.grass3, sstep(0.55, 0.75, patchy) * 0.6);
          c.lerp(P.floor, sstep(0.5, 0.3, patchy) * 0.45 * (1 - rk));
          if (far > 0) c.lerp(P.far, far * 0.8);
          if (k === 5) c.lerp(C_EARTH, 0.75);
          const bare = rk > 0.9 ? clamp((y - 1.6) / 2.6 + (ny < 0.72 ? 0.35 : 0)) : clamp((y - 6.5) / 4 * (0.4 + rk) + (ny < 0.62 ? 0.5 : 0));
          c.lerp(r > 0.5 ? P.rock : P.rock2, bare);
          if (ny < 0.5 && bare > 0.3) c.lerp(P.cliff, 0.7);
          // snow sits on everything above the snow line except the steepest faces; in winter it also lies in patches
          const line = P.snowLine + ripple(x * 2, z * 2) * 1.3 - far * 3 * P.farSnow;
          let white = (y > line && ny > 0.42) || (y > 7.6 + ripple(x, z) && z < -22 && ny > 0.42 && rk > 0.5);
          if (!white && P.patch && k !== 5) {
            const lie = fbm(x / 3.4 + 7.7, z / 3.4 + 1.9) + (ny - 0.9) * 0.5 + clamp(y / 14) * 0.5 + far * P.farSnow * 0.5;
            const melt = sstep(5.5, 2.5, Math.hypot(x - SITE.fire.x, z - SITE.fire.z)) * 0.4;
            white = lie - melt > 1 - P.patch * 0.74;
          }
          if (white) c.copy(P.snow).multiplyScalar(0.93 + r * 0.07);
        }
        for (let v = 0; v < 3; v++) { col[o + v * 3] = c.r; col[o + v * 3 + 1] = c.g; col[o + v * 3 + 2] = c.b; }
      }
      part.mesh.geometry.attributes.color.needsUpdate = true;
    }
  }
  return { meshes: parts.map(p => p.mesh), repaint, triangles: parts.reduce((s, p) => s + p.faces, 0) };
}

/* ---------- geometry builder ----------
   Collects simple shapes into one flat-shaded, vertex-coloured geometry, so a whole group of props
   (a camp tier, a tree, the hiker's body) costs one draw call. */
const colorCache = new Map();
function tint(c) {
  if (c && c.isColor) return c;
  if (Array.isArray(c)) return { r: c[0], g: c[1], b: c[2] };
  let k = colorCache.get(c);
  if (!k) colorCache.set(c, k = new THREE.Color(c));
  return k;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _v = new THREE.Vector3();
export class Builder {
  constructor() { this.pos = []; this.col = []; this.stack = [new THREE.Matrix4()]; }
  /* enter a local frame: everything added until pop() is placed relative to it */
  push(x = 0, y = 0, z = 0, ry = 0, s = 1, rx = 0, rz = 0) {
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(s, s, s));
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(_m));
    return this;
  }
  pop() { this.stack.pop(); return this; }
  /* add a geometry (it is used up), with a colour, a position, a rotation and a scale */
  add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    const g = geo.index ? geo.toNonIndexed() : geo, a = g.attributes.position, c = tint(color);
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz)).premultiply(this.stack[this.stack.length - 1]);
    for (let i = 0; i < a.count; i++) {
      _v.fromBufferAttribute(a, i).applyMatrix4(_m);
      this.pos.push(_v.x, _v.y, _v.z); this.col.push(c.r, c.g, c.b);
    }
    if (g !== geo) g.dispose();
    geo.dispose();
    return this;
  }
  /* one triangle in the current frame; corners counter-clockwise seen from outside */
  tri(a, b, c, color) {
    const k = tint(color), m = this.stack[this.stack.length - 1];
    for (const p of [a, b, c]) { _v.set(p[0], p[1], p[2]).applyMatrix4(m); this.pos.push(_v.x, _v.y, _v.z); this.col.push(k.r, k.g, k.b); }
    return this;
  }
  quad(a, b, c, d, color) { return this.tri(a, b, c, color).tri(a, c, d, color); }
  /* everything another builder holds, placed in the current frame */
  append(other) {
    const m = this.stack[this.stack.length - 1];
    for (let i = 0; i < other.pos.length; i += 3) {
      _v.set(other.pos[i], other.pos[i + 1], other.pos[i + 2]).applyMatrix4(m);
      this.pos.push(_v.x, _v.y, _v.z); this.col.push(other.col[i], other.col[i + 1], other.col[i + 2]);
    }
    return this;
  }
  get triangles() { return this.pos.length / 9; }
  build() {
    const pos = new Float32Array(this.pos), nor = new Float32Array(pos.length);
    for (let o = 0; o < pos.length; o += 9) {
      const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
      const wx = pos[o + 6] - pos[o], wy = pos[o + 7] - pos[o + 1], wz = pos[o + 8] - pos[o + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const l = Math.hypot(nx, ny, nz) || 1;
      for (let v = 0; v < 9; v += 3) { nor[o + v] = nx / l; nor[o + v + 1] = ny / l; nor[o + v + 2] = nz / l; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    return g;
  }
}
export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const cyl = (rTop, rBottom, h, seg = 6, open = false) => new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open);
export const cone = (r, h, seg = 6, open = true) => new THREE.ConeGeometry(r, h, seg, 1, open);
export const ico = (r, detail = 0) => new THREE.IcosahedronGeometry(r, detail);
/* a lumpy stone: an icosahedron with its corners pushed in and out */
export function lump(r, seed, amount = 0.28) {
  const g = new THREE.IcosahedronGeometry(r, 0), a = g.attributes.position;
  for (let i = 0; i < a.count; i++) {
    _v.fromBufferAttribute(a, i);
    const k = 1 + (hash2(Math.round(_v.x * 91 / r) + seed * 13, Math.round(_v.y * 53 / r + _v.z * 37 / r)) - 0.5) * 2 * amount;
    a.setXYZ(i, _v.x * k, _v.y * k, _v.z * k);
  }
  return g;
}

/* ---------- water: lake, stream and waterfall in one mesh ----------
   Unlit on purpose: the colours come from the sky, facets glint towards the sun or moon and the campfire. */
export function buildWater(land, env) {
  const { lake, stream, SM, fallTop, fallBase } = land;
  const pos = [], kind = [], flow = [], shore = [];
  const put = (x, y, z, k, f, s) => { pos.push(x, y, z); kind.push(k); flow.push(f); shore.push(s); };
  // lake: a jittered grid, kept where the basin is; the terrain hides its rim
  const step = 1.05, x0 = lake.x - lake.rx * 1.4, z0 = lake.z - lake.rz * 1.4, nx = Math.ceil(lake.rx * 2.8 / step), nz = Math.ceil(lake.rz * 2.8 / step);
  const P = (i, j) => {
    const x = x0 + i * step + (hash2(i * 5 + 1, j * 9 + 2) - 0.5) * 0.6, z = z0 + j * step + (hash2(i * 3 + 7, j * 11 + 4) - 0.5) * 0.6;
    return [x, z, land.lakeQ(x, z)];
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = P(i, j), b = P(i + 1, j), c = P(i, j + 1), d = P(i + 1, j + 1);
    if (Math.min(a[2], b[2], c[2], d[2]) > 1.2) continue;
    for (const t of (i + j) % 2 ? [a, c, b, b, c, d] : [a, c, d, a, d, b]) put(t[0], lake.level, t[1], 0, 0, clamp((1.02 - t[2]) / 0.5));
  }
  // stream: a ribbon along the centre line, a little narrower than its bed
  let run = 0;
  const L = [], R = [];
  for (let i = 0; i <= SM; i++) {
    const a = Math.max(0, i - 1) * 4, b = Math.min(SM, i + 1) * 4, o = i * 4;
    let tx = stream[b] - stream[a], tz = stream[b + 2] - stream[a + 2];
    const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const w = stream[o + 3] * 0.92;
    if (i) run += Math.hypot(stream[o] - stream[o - 4], stream[o + 1] - stream[o - 3], stream[o + 2] - stream[o - 2]);
    L.push([stream[o] - tz * w, stream[o + 1], stream[o + 2] + tx * w, run, 0]);
    R.push([stream[o] + tz * w, stream[o + 1], stream[o + 2] - tx * w, run, 1]);
  }
  for (let i = 0; i < SM; i++) {
    const k = i >= fallTop && i < fallBase ? 2 : 1;
    for (const t of [L[i], L[i + 1], R[i], R[i], L[i + 1], R[i + 1]]) put(t[0], t[1], t[2], k, t[3], t[4]);     // for the stream, aShore says which bank: 0 or 1
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 1));
  g.setAttribute('aShore', new THREE.Float32BufferAttribute(shore, 1));
  const uniforms = {
    uTime: env.time, uFogColor: env.fogColor, uFogDensity: env.fogDensity, uFogStart: env.fogStart,
    uDeep: { value: new THREE.Color('#2f6f80') }, uSky: { value: new THREE.Color('#9fc7d6') }, uFoam: { value: new THREE.Color('#eef6f4') },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(0, 0, 0) },
    uFire: { value: new THREE.Vector3(SITE.fire.x, 1.2, SITE.fire.z) }, uFireI: { value: 0 },
    uIce: { value: 0 }, uIceCol: { value: new THREE.Color('#dfeaf0') },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute float aKind, aFlow, aShore;
      uniform float uTime, uIce;
      varying vec3 vWorld; varying float vKind, vFlow, vShore, vDepth;
      void main() {
        vec3 p = position;
        if (aKind < 0.5) p.y += 0.05 * aShore * (1.0 - uIce * 0.7) * (sin(p.x * 1.3 + uTime * 1.1) + sin(p.z * 1.7 - uTime * 0.9 + p.x * 0.6));
        vec4 w = modelMatrix * vec4(p, 1.0), mv = viewMatrix * w;
        vWorld = w.xyz; vKind = aKind; vFlow = aFlow; vShore = aShore; vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uDeep, uSky, uFoam, uSunDir, uSunCol, uFire, uIceCol, uFogColor;
      uniform float uTime, uFireI, uIce, uFogDensity, uFogStart;
      varying vec3 vWorld; varying float vKind, vFlow, vShore, vDepth;
      void main() {
        vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        if (n.y < 0.0) n = -n;
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        vec3 c = mix(uDeep, uSky, 0.22 + 0.7 * fres);
        if (vKind < 0.5) {
          c = mix(c, uSky, (1.0 - vShore) * 0.25);
          c += uSunCol * pow(max(dot(n, normalize(uSunDir + v)), 0.0), 120.0) * 1.4;
          vec3 l = uFire - vWorld; float dl = length(l);
          c += vec3(1.0, 0.5, 0.18) * uFireI * pow(max(dot(n, normalize(l / dl + v)), 0.0), 26.0) / (1.0 + dl * dl * 0.012);
          c = mix(c, uIceCol * (0.55 + 0.45 * length(uSky)), uIce * step(vShore, 0.5));
        } else {
          // the stream: bluer than the lake at a flat angle, with a few bright threads running down it; the fall is mostly foam
          float across = vShore * 2.0 - 1.0, fall = step(1.5, vKind);
          c = mix(uDeep * 1.2, uSky, 0.18 + 0.4 * fres);
          float thread = smoothstep(0.9, 1.0, sin(vFlow * 2.3 - uTime * 2.4 + sin(across * 2.6 + vFlow * 0.7) * 1.7)) * (1.0 - across * across);
          vec3 foam = uFoam * (0.45 + 0.4 * length(uSky));
          c = mix(c, foam, thread * 0.5 + fall * (0.55 + 0.3 * sin(vFlow * 8.0 - uTime * 9.0 + across * 3.0)));
          c = mix(c, uIceCol * (0.55 + 0.45 * length(uSky)), uIce * (1.0 - fall) * smoothstep(0.45, 0.9, abs(across)));   // ice along the banks in winter
        }
        float fd = max(0.0, vDepth - uFogStart) * uFogDensity, fog = 1.0 - exp(-fd * fd);       // the same haze as the ground beside it
        gl_FragColor = vec4(mix(c, uFogColor, fog), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.matrixAutoUpdate = false;
  return { mesh, uniforms, fall: [stream[fallBase * 4], stream[fallBase * 4 + 1], stream[fallBase * 4 + 2]], fallTop: [stream[fallTop * 4], stream[fallTop * 4 + 1], stream[fallTop * 4 + 2]] };
}

/* ---------- far ridges: three rings of peaks and a distant wall, each hazier than the one before ---------- */
const RIDGES = [
  { d0: 96, d1: 128, n: 20, r0: 12, r1: 21, h0: 12, h1: 26, arc: 2.25, haze: 0.1, seg: 6 },
  { d0: 175, d1: 235, n: 22, r0: 26, r1: 44, h0: 20, h1: 37, arc: 2.3, haze: 0.34, seg: 6 },
  { d0: 330, d1: 450, n: 24, r0: 55, r1: 92, h0: 32, h1: 54, arc: 2.35, haze: 0.56, seg: 7 },
  { d0: 720, d1: 1000, n: 30, r0: 150, r1: 240, h0: 44, h1: 70, arc: Math.PI, haze: 0.76, seg: 7 },
];
export function buildRidges(rnd, baseMaterial) {
  const rock = [new THREE.Color('#6f4a48'), new THREE.Color('#7a5348'), new THREE.Color('#64443f')], snow = new THREE.Color('#fff4e6');
  const layers = RIDGES.map((R, li) => {
    const b = new Builder(), zone = [];                        // zone per vertex: 0 rock, 1 snow in winter only, 2 snow whenever the peak is high
    for (let i = 0; i < R.n; i++) {
      const a = lerp(-R.arc, R.arc, (i + 0.15 + rnd() * 0.7) / R.n), d = lerp(R.d0, R.d1, rnd()), h = lerp(R.h0, R.h1, rnd()), r = lerp(R.r0, R.r1, rnd());
      const x = Math.sin(a) * d, z = -Math.cos(a) * d + SITE.stage.z, turn = rnd() * 6.28, sx = 0.8 + rnd() * 0.5, c = rock[i % 3];
      const tall = h > lerp(R.h0, R.h1, 0.5), base = -0.25 * h, total = h - base;
      // three stacked sections so the snow line is a crisp edge
      const cuts = [0, 0.5, 0.72, 1];
      for (let s = 0; s < 3; s++) {
        const y0 = base + total * cuts[s], y1 = base + total * cuts[s + 1], r0 = r * (1 - cuts[s]), r1 = r * (1 - cuts[s + 1]);
        const before = b.pos.length / 3;
        b.add(s === 2 ? cone(r0, y1 - y0, R.seg) : cyl(r1, r0, y1 - y0, R.seg, true), c, x, (y0 + y1) / 2, z, 0, turn, 0, sx, 1, 2 - sx);
        for (let v = before; v < b.pos.length / 3; v++) zone.push(s === 0 ? 0 : s === 1 ? 1 : tall ? 2 : 1);
      }
    }
    const g = b.build(), base = g.attributes.color.array.slice();
    const material = baseMaterial.clone();
    const mesh = new THREE.Mesh(g, material);
    mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
    return { mesh, material, haze: R.haze, dist: (R.d0 + R.d1) / 2, zone, base, li };
  });
  function repaint(seasonName) {
    const winter = seasonName === 'winter', spring = seasonName === 'spring';
    for (const L of layers) {
      const col = L.mesh.geometry.attributes.color;
      for (let v = 0; v < col.count; v++) {
        const z = L.zone[v], white = z === 2 || (z === 1 && (winter || (spring && L.li > 0)));
        if (white) col.setXYZ(v, snow.r, snow.g, snow.b); else col.setXYZ(v, L.base[v * 3], L.base[v * 3 + 1], L.base[v * 3 + 2]);
      }
      col.needsUpdate = true;
    }
  }
  return { layers, repaint };
}

/* ---------- plants and stones, all instanced ---------- */
const GREENS = ['#3f6b4a', '#4f7a4c', '#355c48', '#6a8446'].map(C);
const AVG_GREEN = GREENS.reduce((a, c) => a.add(c), new THREE.Color(0, 0, 0)).multiplyScalar(1 / GREENS.length);
/* instance colours multiply vertex colours, so a part that should not take the tint is pre-divided by the average tint */
const untinted = hex => { const c = new THREE.Color(hex); return [c.r / AVG_GREEN.r, c.g / AVG_GREEN.g, c.b / AVG_GREEN.b]; };
const PINES = [
  { trunk: [0.12, 0.17, 0.8, 0.4], tiers: [[1.05, 1.5, 1.2], [0.8, 1.3, 2.05], [0.52, 1.15, 2.85]] },                                   // the concept's pine
  { trunk: [0.1, 0.16, 1.1, 0.45], tiers: [[0.95, 1.35, 1.3], [0.8, 1.25, 2.0], [0.62, 1.15, 2.7], [0.45, 1.05, 3.35], [0.28, 0.9, 3.95]] }, // tall spruce
  { trunk: [0.08, 0.12, 0.5, 0.2], tiers: [[0.85, 1.15, 0.85], [0.6, 1.0, 1.45], [0.36, 0.8, 1.95]] },                                    // young pine
];
function pineGeometry(shape, snowOnly, sides = 7) {
  const b = new Builder();
  if (!snowOnly && shape.trunk) b.add(cyl(shape.trunk[0], shape.trunk[1], shape.trunk[2], 5, true), untinted('#5b3a29'), 0, shape.trunk[3], 0);
  for (const [r, h, y] of shape.tiers) {
    if (!snowOnly) b.add(cone(r, h, sides), [1, 1, 1], 0, y, 0);
    else b.add(cone(r * 0.68, h * 0.6, sides), '#f4f3f6', 0, y + h * 0.2 + 0.035, 0);   // a mantle over the top of each tier
  }
  return b.build();
}

export function buildPlants(land, rnd, material, keepOut) {
  const { H, lakeQ, trailNear, streamNear, lake } = land;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(), col = new THREE.Color();
  const place = (mesh, i, x, y, z, ry, sx, sy = sx, sz = sx, rx = 0, rz = 0) => { mesh.setMatrixAt(i, M.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz))); };
  const steep = (x, z) => Math.hypot(H(x + 0.6, z) - H(x - 0.6, z), H(x, z + 0.6) - H(x, z - 0.6)) / 1.2;
  const blocked = (x, z, pad) => { for (const k of keepOut) if (Math.hypot(x - k[0], z - k[1]) < k[2] + pad) return true; return false; };
  const forest = (x, z) => sstep(0.4, 0.6, fbm(x / 19 + 5.2, z / 19 - 3.1));
  /* true where a tree of this height may stand: not in camp, not in the view of camp, not on the trail, in the water or above the tree line */
  function treeOk(x, z, height) {
    const rc = Math.hypot(x, z - 5);
    if (rc < 11) return false;
    if (rc < 30 && Math.abs(Math.atan2(x, z - 5)) < 1.2) return false;                               // the meadow in front of camp
    if (z > 5 && z < 66 && Math.abs(x) < 12 + (z - 5) * 0.45 && height > 2.7) return false;         // keep the valley open towards the viewer
    if (Math.abs(x) < 7.5 && z < 1.5 && z > -18) return false;                                       // the switchbacks
    if (x > -13 && x < -5.5 && z > -10.5 && z < -0.5) return false;                                  // the view of the waterfall
    if (Math.abs(x - SITE.cabin.x) < 4.2 && Math.abs(z - SITE.cabin.z) < 4.5) return false;
    if (Math.abs(x - lake.x) < 13 && Math.abs(z - lake.z) < 10 && lakeQ(x, z) < 1.3) return false;
    if (streamNear(x, z)[0] < 1.7 || trailNear(x, z)[0] < 1.8) return false;
    const y = H(x, z), onMain = Math.hypot(x - SITE.peak.x, z - SITE.peak.z) < 21;
    if (y > (onMain ? 6.4 : 8.6) || y < lake.level + 0.15) return false;
    return steep(x, z) < 1.15;
  }

  /* detailed pines near the stage, three shapes */
  const spots = [[], [], []];
  const hm = SITE.hammock;
  spots[0].push([hm.ax, H(hm.ax, hm.az), hm.az, 1.3, 0.4], [hm.bx, H(hm.bx, hm.bz), hm.bz, 1.2, 2.1]);     // the two pines the hammock hangs from
  for (let guard = 0, n = 2; n < 430 && guard < 16000; guard++) {
    const x = (rnd() - 0.5) * 140, z = lerp(58, -78, rnd()), rr = Math.hypot(x, z + 8);
    if (rr > 68) continue;
    const edge = Math.hypot(x, z - 5) < 17;                                 // a ring of trees round the clearing
    if (rnd() > (edge ? 1 : 0.22 + 0.78 * forest(x, z))) continue;
    const kind = rnd() < 0.5 ? 0 : rnd() < 0.62 ? 1 : 2, s = (kind === 2 ? 0.7 : 0.75) + rnd() * (kind === 1 ? 0.6 : 0.85);
    const height = (kind === 0 ? 3.4 : kind === 1 ? 4.4 : 2.35) * s;
    if (!treeOk(x, z, height) || Math.hypot(x - hm.ax, z - hm.az) < 2 || Math.hypot(x - hm.bx, z - hm.bz) < 2) continue;
    spots[kind].push([x, H(x, z) - 0.08, z, s, rnd() * 6.28]); n++;
  }
  const pines = spots.map((list, k) => {
    const m = new THREE.InstancedMesh(pineGeometry(PINES[k], false), material, list.length);
    list.forEach((p, i) => { place(m, i, p[0], p[1], p[2], p[4], p[3]); m.setColorAt(i, GREENS[(i * 7 + k) % 4]); });
    m.castShadow = m.receiveShadow = true;
    const snow = new THREE.InstancedMesh(pineGeometry(PINES[k], true), material, list.length);
    snow.instanceMatrix = m.instanceMatrix;                                  // same places, one copy of the matrices
    snow.receiveShadow = true; snow.visible = false;
    return { mesh: m, snow };
  });

  /* simpler pines further out (no trunk, five sides, no shadows), and single cones on the far hills */
  const MID = { trunk: null, tiers: [[1.1, 1.55, 1.0], [0.82, 1.35, 1.9], [0.52, 1.2, 2.75]] };
  const midList = [];
  for (let gx = -175; gx <= 175; gx += 6.5) for (let gz = -185; gz <= 150; gz += 6.5) {
    const x = gx + (rnd() - 0.5) * 6, z = gz + (rnd() - 0.5) * 6, rr = Math.hypot(x, z + 8);
    if (rr < 60 || rr > 175 || rnd() > 0.12 + 0.88 * sstep(0.42, 0.62, fbm(x / 34 + 1.7, z / 34 + 9.3))) continue;
    if (z > 5 && Math.abs(x) < 12 + (z - 5) * 0.45) continue;                   // the valley stays open all the way out: a long lens puts the camera far down it
    const s = 1.1 + rnd() * 0.8;
    if (!treeOk(x, z, 3.3 * s)) continue;
    midList.push([x, H(x, z) - 0.15, z, s, rnd() * 6.28, rnd()]);
  }
  const mid = new THREE.InstancedMesh(pineGeometry(MID, false, 5), material, midList.length);
  midList.forEach((p, i) => place(mid, i, p[0], p[1], p[2], p[4], p[3]));
  const midSnow = new THREE.InstancedMesh(pineGeometry(MID, true, 5), material, midList.length);
  midSnow.instanceMatrix = mid.instanceMatrix; midSnow.visible = false;
  const farGeo = new Builder().add(cone(1.7, 4.8, 4), [1, 1, 1], 0, 2.2, 0).build();
  const farList = [];
  for (let gx = -640; gx <= 640; gx += 13) for (let gz = -660; gz <= 420; gz += 13) {
    const x = gx + (rnd() - 0.5) * 12, z = gz + (rnd() - 0.5) * 12, rr = Math.hypot(x, z + 8);
    if (rr < 172 || rr > 640) continue;
    const thin = 1 - sstep(260, 640, rr) * 0.75;                              // the forest thins towards the horizon
    if (rnd() > thin * sstep(0.44, 0.6, fbm(x / 60 - 2.9, z / 60 + 6.1))) continue;
    if (z > 5 && Math.abs(x) < 12 + (z - 5) * 0.45) continue;
    const y = H(x, z);
    if (y > 15) continue;
    farList.push([x, y - 0.3, z, 1 + rnd() * 1.3, rnd() * 6.28, rnd()]);
  }
  const far = new THREE.InstancedMesh(farGeo, material, farList.length);
  farList.forEach((p, i) => place(far, i, p[0], p[1], p[2], p[4], p[3] * 1.25, p[3], p[3] * 1.25));

  /* aspens in a few groves: white trunks, crowns that turn with the season */
  const trunkGeo = new Builder().add(cyl(0.05, 0.1, 2.7, 5, true), '#ece6d8', 0, 1.35, 0)
    .add(cone(0.035, 0.95, 4), '#d9d2c2', 0.2, 2.75, 0, 0, 0, -0.55).add(cone(0.035, 0.85, 4), '#d9d2c2', -0.18, 2.55, 0.08, 0.2, 0, 0.6)
    .add(cone(0.03, 0.8, 4), '#d9d2c2', 0.02, 3.0, -0.15, -0.5, 0, 0.1).build();
  const crownGeo = new Builder().add(lump(0.85, 3, 0.16), [1, 1, 1], 0, 2.75, 0, 0, 0, 0, 1, 1.25, 1).add(lump(0.55, 5, 0.16), [0.9, 0.9, 0.9], 0.38, 2.15, 0.2).build();
  const aspenList = [];
  for (const [gx, gz, n] of [[19.5, 4.2, 8], [-13.5, 9.5, 7], [22.5, 16, 6], [-16, -1.5, 6], [11.5, -3.2, 5], [-20, 17, 5], [30, 8, 5]]) {
    for (let i = 0, guard = 0; i < n && guard < 60; guard++) {
      const a = rnd() * 6.28, r = 0.6 + rnd() * 3.6, x = gx + Math.cos(a) * r, z = gz + Math.sin(a) * r;
      if (lakeQ(x, z) < 1.12 || streamNear(x, z)[0] < 1.3 || trailNear(x, z)[0] < 1.6 || blocked(x, z, 1) || Math.hypot(x, z - 5) < 9.5) continue;
      aspenList.push([x, H(x, z) - 0.05, z, 0.85 + rnd() * 0.55, rnd() * 6.28, rnd()]); i++;
    }
  }
  const trunks = new THREE.InstancedMesh(trunkGeo, material, aspenList.length), crowns = new THREE.InstancedMesh(crownGeo, material, aspenList.length);
  aspenList.forEach((p, i) => { place(trunks, i, p[0], p[1], p[2], p[4], p[3]); });
  crowns.instanceMatrix = trunks.instanceMatrix;
  trunks.castShadow = crowns.castShadow = true; crowns.receiveShadow = true;

  /* stones: one lumpy shape, turned and stretched */
  const rockList = [];
  const rock = (x, z, s, sink = 0.3) => { if (!blocked(x, z, s * 0.7) && trailNear(x, z)[0] > 0.9 + s * 0.6) rockList.push([x, H(x, z) + s * (0.35 - sink), z, s, rnd()]); };
  for (let i = 0; i < 44; i++) { const x = (rnd() - 0.5) * 34, z = lerp(12, -13, rnd()); if (Math.hypot(x, z - 5.4) > 5.8 && lakeQ(x, z) > 1.05) rock(x, z, 0.2 + rnd() * 0.5); }
  for (let i = 4; i < land.SM - 6; i += 2) {                                   // pebbles and a few boulders along the stream
    const o = i * 4, side = rnd() < 0.5 ? -1 : 1, off = land.stream[o + 3] + 0.25 + rnd() * 0.7, j = Math.min(land.SM, i + 1) * 4;
    const tx = land.stream[j] - land.stream[o], tz = land.stream[j + 2] - land.stream[o + 2], l = Math.hypot(tx, tz) || 1;
    rock(land.stream[o] - tz / l * off * side, land.stream[o + 2] + tx / l * off * side, rnd() < 0.12 ? 0.5 + rnd() * 0.4 : 0.14 + rnd() * 0.22);
  }
  for (let i = 0; i < 30; i++) {                                               // the lake shore
    const a = rnd() * 6.28, q = 1.0 + rnd() * 0.16, k = 1 + 0.1 * Math.sin(a * 3 + 1.3) + 0.06 * Math.sin(a * 5 + 0.4);
    rock(lake.x + Math.cos(a) * lake.rx * q * k, lake.z + Math.sin(a) * lake.rz * q * k, rnd() < 0.15 ? 0.6 + rnd() * 0.5 : 0.16 + rnd() * 0.3);
  }
  for (const [x, z, s] of [[-12.5, 12.5, 1.5], [9.5, -6.2, 1.3], [-14.5, -3.5, 1.7], [18, 0.5, 1.2], [-3.5, 15.5, 0.9], [24, 10.5, 1.6], [-22, 6, 1.4], [3.2, -1.2, 0.7], [-8.6, -6.3, 1.0], [-10.4, -9.6, 0.9]]) rock(x, z, s, 0.45);
  for (let i = 0, guard = 0; i < 38 && guard < 600; guard++) {                 // loose blocks on the mountain itself
    const a = rnd() * 6.28, d = 3 + rnd() * 16, x = SITE.peak.x + Math.cos(a) * d, z = SITE.peak.z + Math.sin(a) * d;
    if (trailNear(x, z)[0] < 1.6 || streamNear(x, z)[0] < 1.2) continue;
    rock(x, z, 0.22 + rnd() * 0.5, 0.42); i++;
  }
  const rocks = new THREE.InstancedMesh(new Builder().add(lump(1, 1), [1, 1, 1]).build(), material, rockList.length);   // through the builder: the material wants vertex colours
  const ROCK = ['#a98672', '#9c7b6a', '#b3917c', '#8e7163'].map(C);
  rockList.forEach((p, i) => { place(rocks, i, p[0], p[1], p[2], p[4] * 6.28, p[3] * (0.8 + p[4] * 0.5), p[3] * (0.6 + ((p[4] * 7) % 1) * 0.4), p[3], p[4] * 2, p[4] * 3); });
  rocks.castShadow = rocks.receiveShadow = true;

  /* bushes */
  const bushGeo = new Builder().add(lump(0.55, 7, 0.2), [1, 1, 1], 0, 0.3, 0, 0, 0, 0, 1, 0.72, 1).add(lump(0.36, 9, 0.2), [0.88, 0.88, 0.88], 0.42, 0.22, 0.12, 0, 0, 0, 1, 0.75, 1).build();
  const bushList = [];
  for (let guard = 0; bushList.length < 120 && guard < 4000; guard++) {
    const x = (rnd() - 0.5) * 76, z = lerp(34, -30, rnd()), rc = Math.hypot(x, z - 5);
    if (rc < 7.5 || blocked(x, z, 0.8) || lakeQ(x, z) < 1.1 || trailNear(x, z)[0] < 1.3 || streamNear(x, z)[0] < 1.0) continue;
    const y = H(x, z);
    if (y > 7.5 || steep(x, z) > 1 || rnd() > 0.25 + 0.6 * forest(x + 9, z - 4) + (rc < 14 ? 0.3 : 0)) continue;
    bushList.push([x, y - 0.05, z, 0.6 + rnd() * 0.8, rnd() * 6.28, rnd()]);
  }
  const bushes = new THREE.InstancedMesh(bushGeo, material, bushList.length);
  bushList.forEach((p, i) => place(bushes, i, p[0], p[1], p[2], p[4], p[3]));
  bushes.castShadow = bushes.receiveShadow = true;

  /* grass tufts (and reeds at the lake, which are the same shape, taller) */
  const gb = new Builder();
  for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.3, c = Math.cos(a), s = Math.sin(a), h = 0.42 + k * 0.07; gb.tri([-0.05 * s, 0, 0.05 * c], [0.05 * s, 0, -0.05 * c], [c * 0.2, h, s * 0.2], [1, 1, 1]); }
  const grassList = [];
  for (let guard = 0; grassList.length < 880 && guard < 9000; guard++) {
    const a = rnd() * 6.28, r = 3.2 + Math.sqrt(rnd()) * 30, x = Math.cos(a) * r, z = 5 + Math.sin(a) * r * 0.85;
    if (blocked(x, z, 0.3) || lakeQ(x, z) < 1.05 || trailNear(x, z)[0] < 0.8 || streamNear(x, z)[0] < 0.9) continue;
    const y = H(x, z);
    if (y > 4.5) continue;
    grassList.push([x, y - 0.02, z, 0.7 + rnd() * 0.9, rnd() * 6.28, rnd(), 0]);
  }
  for (let i = 0; i < 70; i++) {
    const a = rnd() * 6.28, k = 1 + 0.1 * Math.sin(a * 3 + 1.3) + 0.06 * Math.sin(a * 5 + 0.4), q = 0.9 + rnd() * 0.12;
    const x = lake.x + Math.cos(a) * lake.rx * q * k, z = lake.z + Math.sin(a) * lake.rz * q * k;
    if (Math.hypot(x - 7.4, z - 10.2) < 2.4) continue;                         // leave the canoe's landing clear
    grassList.push([x, Math.max(H(x, z), lake.level) - 0.05, z, 1.7 + rnd() * 1.2, rnd() * 6.28, rnd(), 1]);
  }
  const grassMat = material.clone(); grassMat.side = THREE.DoubleSide;
  const grass = new THREE.InstancedMesh(gb.build(), grassMat, grassList.length);
  grassList.forEach((p, i) => place(grass, i, p[0], p[1], p[2], p[4], p[3]));
  grass.receiveShadow = true;

  /* flowers, in patches of one colour */
  const fb = new Builder().add(new THREE.OctahedronGeometry(0.11, 0), [1, 1, 1], 0, 0.24, 0, 0, 0, 0, 1, 0.62, 1).tri([-0.02, 0, 0], [0.02, 0, 0], [0, 0.2, 0], [0.3, 0.55, 0.25]);
  const FLOWERS = ['#fff6e0', '#ffd34d', '#f08a9c', '#b9a2f2', '#ff9a4a', '#ffffff'].map(C), flowerList = [];
  for (let c = 0; c < 26; c++) {
    const a = rnd() * 6.28, r = 6 + rnd() * 20, cx = Math.cos(a) * r, cz = 6 + Math.sin(a) * r * 0.8, kindC = Math.floor(rnd() * 6);
    for (let i = 0; i < 13; i++) {
      const x = cx + (rnd() - 0.5) * 4.4, z = cz + (rnd() - 0.5) * 4.4;
      if (blocked(x, z, 0.4) || lakeQ(x, z) < 1.1 || trailNear(x, z)[0] < 0.9 || streamNear(x, z)[0] < 1.0 || H(x, z) > 3.5) continue;
      flowerList.push([x, H(x, z), z, 0.8 + rnd() * 0.7, rnd() * 6.28, rnd() < 0.85 ? kindC : Math.floor(rnd() * 6)]);
    }
  }
  const flowerMat = material.clone(); flowerMat.side = THREE.DoubleSide;
  const flowers = new THREE.InstancedMesh(fb.build(), flowerMat, flowerList.length);
  flowerList.forEach((p, i) => { place(flowers, i, p[0], p[1], p[2], p[4], p[3]); flowers.setColorAt(i, FLOWERS[p[5]]); });

  /* a quiet ledge for the deer: the flattest spot on the right flank, in view of camp */
  let deer = { x: 9, y: H(9, -5), z: -5 }, bestSlope = 9;
  for (let x = 7.5; x <= 12.5; x += 0.5) for (let z = -9.5; z <= -2; z += 0.5) {
    const y = H(x, z), s = steep(x, z);
    if (y > 3 && y < 8 && trailNear(x, z)[0] > 3 && s < bestSlope) { bestSlope = s; deer = { x, y, z }; }
  }

  const SEASON = {
    summer: { crown: ['#86a84a', '#93b052', '#7a9c46'], bush: ['#5f7f45', '#6f8a48', '#547a4a'], grass: '#8fa04e', reed: '#6f7f3f', grassN: 1, flowerN: 0.62, frost: 0 },
    spring: { crown: ['#a4c75c', '#b2d066', '#98bd58'], bush: ['#6c9450', '#7ba054', '#e9a6b8'], grass: '#8fb055', reed: '#7a8f45', grassN: 1, flowerN: 1, frost: 0 },
    autumn: { crown: ['#f0b93a', '#e8a22e', '#f5cb52', '#de8a2a'], bush: ['#b5622e', '#8a8a45', '#c98a34'], grass: '#b39a4c', reed: '#9a7f3f', grassN: 0.85, flowerN: 0.22, frost: 0 },
    winter: { crown: ['#cfc8b8'], bush: ['#7c7a64', '#8d8a72', '#a9a696'], grass: '#bdb48c', reed: '#a8966a', grassN: 0.45, flowerN: 0, frost: 1 },
  };
  const white = new THREE.Color('#eef0f2'), BARE = ['#b9b1a4', '#a9a092', '#c6bfb3'];
  function setSeason(name) {
    const P = SEASON[name] || SEASON.summer;
    for (const p of pines) p.snow.visible = P.frost > 0;
    midSnow.visible = P.frost > 0;
    rockList.forEach((p, i) => rocks.setColorAt(i, col.copy(ROCK[i % 4]).lerp(white, P.frost * (0.18 + p[4] * 0.3))));       // frosted in winter
    midList.forEach((p, i) => mid.setColorAt(i, GREENS[i % 4]));
    farList.forEach((p, i) => far.setColorAt(i, col.copy(GREENS[i % 4]).multiplyScalar(0.92).lerp(white, P.frost * (0.2 + p[5] * 0.25))));
    aspenList.forEach((p, i) => crowns.setColorAt(i, col.set(P.crown[Math.floor(p[5] * P.crown.length)])));
    crowns.count = P.frost ? 0 : aspenList.length;                              // bare in winter
    aspenList.forEach((p, i) => trunks.setColorAt(i, col.set(P.frost ? BARE[i % 3] : '#ffffff')));   // and toned down: bare, bright white trunks read as ladders in a small picture
    bushList.forEach((p, i) => bushes.setColorAt(i, col.set(P.bush[Math.floor(p[5] * P.bush.length)])));
    grassList.forEach((p, i) => grass.setColorAt(i, col.set(p[6] ? P.reed : P.grass).multiplyScalar(0.85 + p[5] * 0.3)));
    grass.count = Math.round(grassList.length * P.grassN);
    flowers.count = Math.round(flowerList.length * P.flowerN);
    for (const m of [mid, far, trunks, crowns, rocks, bushes, grass]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  const meshes = [...pines.map(p => p.mesh), ...pines.map(p => p.snow), mid, midSnow, far, trunks, crowns, rocks, bushes, grass, flowers];
  // bounding spheres are taken now, with every instance counted: three.js would take them at the first frame, and a season
  // that starts with count 0 (aspen crowns and flowers in winter) would leave an empty sphere that hides the mesh for good
  for (const m of meshes) { m.matrixAutoUpdate = false; m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); }
  return { meshes, setSeason, deer, counts: { pines: spots.map(s => s.length), mid: midList.length, far: farList.length, aspens: aspenList.length, rocks: rockList.length, bushes: bushList.length, grass: grassList.length, flowers: flowerList.length } };
}
