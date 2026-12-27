// scene3d/camp.js: everything people put on the land. The camp and its five tiers, the fire, the lantern line,
// the trail markers, the goal camp, the summit, the hiker, the deer and the birds, and how each of them shows the day.
import * as THREE from '../vendor/three/three.module.min.js';
import { SITE, clamp, lerp, sstep, Builder, box, cyl, cone, ico, lump } from './terrain.js';

const C = hex => new THREE.Color(hex);
const WOOD = '#7d4f34', WOOD_DARK = '#6b4029', WOOD_PALE = '#c9a27a', BARK = '#5b3a29', STONE = '#8d7466', CREAM = '#f1dfc4', ROPE = '#3a261c', SNOW = '#f4f3f6';
export const ENERGY = { DEEP: C('#818CF8'), FOCUS: C('#FBBF24'), LIGHT: C('#6EE7B7'), NONE: C('#F4ECE1') };
const GOLD = C('#ffc23c'), AMBER = C('#ff9c1a'), BEAD_OFF = C('#8f7b6c');   // lit markers: amber by day (gold is lost on snow), gold in the dark
const NB = 50;                                   // trail markers
/* Circles (x, z, radius) that plants and stones keep clear of: everything any camp tier puts on the ground. */
export const KEEP_OUT = [
  [-4.4, 4.6, 3.2], [0, 5.4, 2.6], [1.9, 6.4, 1.5], [-1.7, 6.6, 1.5], [2.7, 3.4, 0.8], [7.1, 5.4, 0.8], [4.9, 4.4, 1.2], [-1.5, 2.9, 1.5], [4.9, 7.5, 0.9], [-6.8, 5.6, 1.4],
  [-3.25, 2.55, 0.7], [4.95, 3.65, 1.2], [3.65, 5.15, 0.8], [-2.45, 6.15, 0.8], [-6.3, 7.7, 1.5], [7.4, 10.2, 2.6], [2.95, 0.75, 0.8], [8.95, 6.95, 0.7],
  [6.0, -0.8, 3.6], [3.3, -1.3, 0.9], [1.5, 1.95, 1.9], [-8.5, 3.7, 1.7], [0.7, 3.9, 1.0],
];
const WIND = 0.9;                                // flags and smoke lean this way (towards +x)

/* a tent: ridge along z, door at +z. Fabric only, so the whole mesh can glow from inside at night. */
function tentGeometry(c1, c2) {
  const b = new Builder(), w = 1.35, h = 1.75, d = 1.25, k = 0.3;      // k: height of the darker hem
  const wk = w * (1 - k / h);
  for (const s of [-1, 1]) {
    const lo = [[s * w, 0, -d], [s * w, 0, d], [s * wk, k, d], [s * wk, k, -d]], hi = [[s * wk, k, -d], [s * wk, k, d], [0, h, d], [0, h, -d]];
    if (s < 0) { b.quad(lo[0], lo[1], lo[2], lo[3], c2); b.quad(hi[0], hi[1], hi[2], hi[3], c1); }
    else { b.quad(lo[1], lo[0], lo[3], lo[2], c2); b.quad(hi[1], hi[0], hi[3], hi[2], c1); }
  }
  b.tri([-w, 0, -d], [0, h, -d], [w, 0, -d], c2).tri([-w, 0, d], [w, 0, d], [0, h, d], c1);
  return b.build();
}
const doorGeometry = () => new Builder().tri([-0.55, 0, 1.27], [0.55, 0, 1.27], [0, 1.25, 1.27], [1, 1, 1]).build();
const tentSnow = () => {
  const b = new Builder(), d = 1.27;
  for (const s of [-1, 1]) { const a = [s * 0.74, 0.82, -d], e = [s * 0.74, 0.82, d], f = [0, 1.79, d], g = [0, 1.79, -d]; if (s < 0) b.quad(a, e, f, g, SNOW); else b.quad(e, a, g, f, SNOW); }
  return b;
};

/* a log lying along x, pale at the cut ends */
function logOn(b, len, r, x, y, z, ry, color = WOOD) {
  b.push(x, y, z, ry);
  b.add(cyl(r, r, len, 8, true), color, 0, 0, 0, 0, 0, Math.PI / 2);
  b.add(cyl(r * 0.96, r * 0.96, 0.02, 8), WOOD_PALE, len / 2, 0, 0, 0, 0, Math.PI / 2).add(cyl(r * 0.96, r * 0.96, 0.02, 8), WOOD_PALE, -len / 2, 0, 0, 0, 0, Math.PI / 2);
  return b.pop();
}

export function buildCamp(land, env, rnd, mats, plants) {
  const { H, trailAt } = land;
  const root = new THREE.Group();
  root.matrixAutoUpdate = false;
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), col = new THREE.Color(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S1 = new THREE.Vector3();
  const mesh = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m); return m; };
  const live = (geo, mat, parent = root, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = cast; parent.add(m); return m; };   // moves every frame
  const FIRE = new THREE.Vector3(SITE.fire.x, H(SITE.fire.x, SITE.fire.z) + 0.02, SITE.fire.z);
  const A = new THREE.Vector3(SITE.lampA.x, H(SITE.lampA.x, SITE.lampA.z), SITE.lampA.z), B = new THREE.Vector3(SITE.lampB.x, H(SITE.lampB.x, SITE.lampB.z), SITE.lampB.z);
  const TENT = new THREE.Vector3(SITE.tent.x, H(SITE.tent.x, SITE.tent.z), SITE.tent.z);
  const SEAT = new THREE.Vector3(1.95, H(1.95, 6.3) - 0.12, 6.3);
  const BOARD = new THREE.Vector3(-1.5, H(-1.5, 2.9), 2.9), MAIL = new THREE.Vector3(4.9, H(4.9, 7.5), 7.5), RACK = new THREE.Vector3(-6.8, H(-6.8, 5.6), 5.6);
  const POLE_L = new THREE.Vector3(-3.25, H(-3.25, 2.55), 2.55);
  const CABIN = new THREE.Vector3(SITE.cabin.x, SITE.cabin.y, SITE.cabin.z), FLAGPOLE = new THREE.Vector3(3.3, H(3.3, -1.3), -1.3);
  const SUMMIT = trailAt(1, new THREE.Vector3());
  const wires = { always: [], bunting: [], drying: [], hammock: [] };
  const seg = (list, a, b) => list.push(a.x, a.y, a.z, b.x, b.y, b.z);
  /* a rope that sags between two points, as line segments; returns the points along it */
  const rope = (list, a, b, sag, n = 16) => {
    const pts = [];
    for (let i = 0; i <= n; i++) { const t = i / n, p = new THREE.Vector3().lerpVectors(a, b, t); p.y -= Math.sin(t * Math.PI) * sag; pts.push(p); if (i) seg(list, pts[i - 1], p); }
    return pts;
  };

  /* ===== the camp, tier by tier ===== */
  const tiers = [0, 1, 2, 3, 4].map(() => new Builder());
  const snow0 = new Builder(), snow4 = new Builder();
  {
    // tier 0: fire ring, one log seat with a mug, the lantern posts, tent poles, notice board, mailbox
    const b = tiers[0];
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; b.add(lump(0.22, i, 0.22), STONE, FIRE.x + Math.cos(a) * 0.82, FIRE.y + 0.1, FIRE.z + Math.sin(a) * 0.82, i, i * 2, 0); }
    b.add(cyl(0.6, 0.66, 0.05, 9), '#4a3f3a', FIRE.x, FIRE.y + 0.03, FIRE.z);                                     // ash bed
    logOn(b, 1.7, 0.27, 1.9, H(1.9, 6.4) + 0.24, 6.4, -0.7);
    b.push(1.9, H(1.9, 6.4) + 0.51, 6.4, -0.7).add(cyl(0.075, 0.06, 0.14, 7), '#ece4d2', -0.56, 0.07, 0.02).add(box(0.03, 0.08, 0.07), '#ece4d2', -0.56, 0.07, 0.11).pop();
    for (const p of [A, B]) b.add(cyl(0.09, 0.12, 2.9, 6), WOOD, p.x, p.y + 1.45, p.z).add(lump(0.16, 3, 0.2), STONE, p.x + 0.16, p.y + 0.06, p.z + 0.1);
    b.push(TENT.x, TENT.y, TENT.z, SITE.tent.rot, 1.25);
    b.add(cyl(0.04, 0.04, 0.42, 5), BARK, 0, 1.86, 1.2).add(cyl(0.04, 0.04, 0.3, 5), BARK, 0, 1.8, -1.2);
    b.add(cyl(0.07, 0.07, 0.9, 6), '#f4dcb0', -0.66, 0.5, 1.3, 0, 0, 0.83);                                        // the rolled-up door flap
    for (const [x, z] of [[-1.75, 1.45], [1.75, 1.45], [-1.75, -1.45], [1.75, -1.45]]) b.add(cone(0.05, 0.22, 4), BARK, x, 0.08, z, 0, 0, x > 0 ? 0.5 : -0.5);
    b.pop();
    // notice board
    b.push(BOARD.x, BOARD.y, BOARD.z, 0.16);
    b.add(cyl(0.06, 0.07, 2.1, 5), WOOD_DARK, -0.8, 1.05, 0).add(cyl(0.06, 0.07, 2.1, 5), WOOD_DARK, 0.8, 1.05, 0);
    b.add(box(1.72, 1.16, 0.07), '#b98a58', 0, 1.42, 0.02).add(box(1.82, 0.08, 0.11), WOOD_DARK, 0, 0.82, 0.02).add(box(1.82, 0.08, 0.11), WOOD_DARK, 0, 2.02, 0.02);
    b.add(box(1.06, 0.07, 0.42), '#8f3a2a', -0.47, 2.27, 0.04, 0, 0, 0.32).add(box(1.06, 0.07, 0.42), '#8f3a2a', 0.47, 2.27, 0.04, 0, 0, -0.32);
    snow0.push(BOARD.x, BOARD.y, BOARD.z, 0.16).add(box(0.9, 0.06, 0.44), SNOW, -0.42, 2.36, 0.04, 0, 0, 0.32).add(box(0.9, 0.06, 0.44), SNOW, 0.42, 2.36, 0.04, 0, 0, -0.32).pop();
    b.pop();
    // mailbox
    b.push(MAIL.x, MAIL.y, MAIL.z, -0.3);
    b.add(box(0.11, 1.1, 0.11), WOOD_DARK, 0, 0.55, 0).add(box(0.42, 0.26, 0.66), '#5a6ea8', 0, 1.22, 0).add(cyl(0.21, 0.21, 0.66, 8), '#5a6ea8', 0, 1.35, 0, Math.PI / 2, 0, 0).add(box(0.36, 0.3, 0.03), '#46578a', 0, 1.27, 0.345);
    snow0.push(MAIL.x, MAIL.y, MAIL.z, -0.3).add(box(0.34, 0.07, 0.6), SNOW, 0, 1.58, 0).pop();
    b.pop();
    snow0.push(1.9, H(1.9, 6.4) + 0.5, 6.4, -0.7).add(box(1.1, 0.07, 0.34), SNOW, 0.2, 0.03, 0).pop();

    // tier 1: second log seat, wood pile, stump with an axe
    const t1 = tiers[1];
    logOn(t1, 1.6, 0.26, -1.7, H(-1.7, 6.6) + 0.23, 6.6, 0.62);
    t1.push(4.95, H(4.95, 3.65), 3.65, 0.4);
    [[-0.3, 0.14], [0, 0.14], [0.3, 0.14], [-0.15, 0.4], [0.15, 0.4], [0, 0.66]].forEach(([x, y], i) => logOn(t1, 1.05, 0.145, x, y, (i % 2) * 0.05, Math.PI / 2, i % 2 ? WOOD : WOOD_DARK));
    t1.add(cyl(0.04, 0.05, 0.9, 5), BARK, -0.52, 0.45, 0.3).add(cyl(0.04, 0.05, 0.9, 5), BARK, 0.52, 0.45, 0.3).pop();
    t1.push(3.65, H(3.65, 5.15), 5.15, 0.5).add(cyl(0.3, 0.36, 0.44, 7), WOOD_DARK, 0, 0.22, 0).add(cyl(0.29, 0.29, 0.02, 7), WOOD_PALE, 0, 0.45, 0)
      .add(box(0.05, 0.72, 0.05), '#a9764a', 0.16, 0.74, 0, 0, 0, -0.5).add(box(0.24, 0.15, 0.05), '#9aa3ad', 0.03, 0.5, 0, 0, 0, -0.5).pop();

    // tier 2: cooking tripod with a pot over the fire, backpack and crates
    const t2 = tiers[2];
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + i * 2.094 + 0.5, fx = Math.cos(a) * 1.2, fz = Math.sin(a) * 1.2, len = Math.hypot(1.2, 2.6);
      t2.add(cyl(0.035, 0.045, len + 0.3, 5), BARK, FIRE.x + fx / 2, FIRE.y + 1.3, FIRE.z + fz / 2, 0, -a, Math.atan2(1.2, 2.6));
    }
    t2.add(box(0.02, 0.95, 0.02), '#2b2826', FIRE.x, FIRE.y + 2.1, FIRE.z).add(cyl(0.3, 0.23, 0.3, 8), '#3b3836', FIRE.x, FIRE.y + 1.5, FIRE.z).add(cyl(0.33, 0.33, 0.04, 8), '#4a4744', FIRE.x, FIRE.y + 1.66, FIRE.z);
    t2.push(-2.45, H(-2.45, 6.15), 6.15, 0.9).add(box(0.5, 0.66, 0.34), '#3d5f78', 0, 0.36, 0, -0.18, 0, 0).add(cyl(0.13, 0.13, 0.56, 7), '#d8c49a', 0, 0.78, -0.06, 0, 0, Math.PI / 2).add(box(0.34, 0.24, 0.1), '#335066', 0, 0.3, 0.2, -0.18, 0, 0).pop();
    for (const [x, z, y, r] of [[-5.9, 7.9, 0, 0.2], [-6.75, 7.5, 0, -0.35], [-6.25, 7.72, 0.6, 0.6]]) {
      t2.push(x, H(x, z) + y, z, r, y ? 0.78 : 1).add(box(0.72, 0.6, 0.72), '#a9764a', 0, 0.3, 0).add(box(0.76, 0.08, 0.76), '#8a5a3a', 0, 0.6, 0).add(box(0.76, 0.08, 0.76), '#8a5a3a', 0, 0.04, 0).pop();
    }

    // tier 3: canoe on the lake shore, signpost at the trailhead, drying line
    const t3 = tiers[3], cy = Math.max(H(7.4, 10.2), land.lake.level) + 0.26;
    t3.push(7.4, cy, 10.2, 0.95, 1, 0, 0.07);
    t3.add(cyl(0.4, 0.4, 2.3, 6, true), '#c9452f', 0, 0, 0, 0, 0, Math.PI / 2, 0.6, 1, 1).add(cone(0.4, 0.95, 6), '#c9452f', 1.62, 0, 0, 0, 0, -Math.PI / 2, 0.6, 1, 1).add(cone(0.4, 0.95, 6), '#c9452f', -1.62, 0, 0, 0, 0, Math.PI / 2, 0.6, 1, 1);
    t3.add(box(2.5, 0.04, 0.6), '#5a3a24', 0, 0.2, 0).add(box(0.08, 0.05, 0.7), '#e8d7b0', 0.45, 0.24, 0).add(box(0.08, 0.05, 0.7), '#e8d7b0', -0.55, 0.24, 0).add(box(3.3, 0.05, 0.06), '#f4dcb0', 0, 0.22, 0.36).add(box(3.3, 0.05, 0.06), '#f4dcb0', 0, 0.22, -0.36);
    t3.add(box(0.05, 1.5, 0.05), '#a9764a', 0.3, 0.5, 0.42, 0.5, 0, 0.9).add(box(0.2, 0.42, 0.03), '#a9764a', -0.36, 0.92, 0.66, 0.5, 0, 0.9).pop();
    t3.push(2.95, H(2.95, 0.75), 0.75, -0.3).add(cyl(0.06, 0.07, 2.0, 5), WOOD_DARK, 0, 1, 0);
    for (const [y, r, c] of [[1.72, 0.5, '#e8d7b0'], [1.38, -2.4, '#d8c49a']]) t3.push(0, y, 0, r).add(box(0.86, 0.22, 0.05), c, 0.42, 0, 0.06).add(cone(0.16, 0.2, 3, false), c, 0.93, 0, 0.06, 0, 0.52, -Math.PI / 2, 1, 1, 0.3).pop();
    t3.pop();
    const d0 = new THREE.Vector3(B.x, B.y + 2.05, B.z), d1 = new THREE.Vector3(8.95, H(8.95, 6.95) + 1.85, 6.95);
    t3.add(cyl(0.05, 0.07, 1.95, 5), WOOD, d1.x, d1.y - 0.92, d1.z);
    const line = rope(wires.drying, d0, d1, 0.14, 8), dry = Math.atan2(d0.z - d1.z, d1.x - d0.x);
    [[2, '#c8402c', 0.36, 0.42], [4, '#f1e6cc', 0.42, 0.5], [6, '#4f79a8', 0.16, 0.3], [7, '#4f79a8', 0.16, 0.3]].forEach(([i, c, w, h]) => t3.add(box(w, h, 0.03), c, line[i].x, line[i].y - h / 2, line[i].z, 0, dry, 0));

    // tier 4: a small log cabin with a window that is lit at night, and a flagpole
    const t4 = tiers[4];
    t4.push(CABIN.x, CABIN.y, CABIN.z, SITE.cabin.rot);
    t4.add(box(3.9, 0.3, 3.1), STONE, 0, -0.02, 0);
    for (let i = 0; i < 6; i++) t4.add(box(i % 2 ? 3.52 : 3.68, 0.31, i % 2 ? 2.86 : 2.72), i % 2 ? '#7a4e33' : '#6b432c', 0, 0.28 + i * 0.31, 0);
    t4.quad([-2.1, 1.92, 1.78], [2.1, 1.92, 1.78], [2.1, 3.12, 0], [-2.1, 3.12, 0], '#8f3a2a').quad([2.1, 1.92, -1.78], [-2.1, 1.92, -1.78], [-2.1, 3.12, 0], [2.1, 3.12, 0], '#7d3225');
    t4.tri([-1.8, 2.0, -1.4], [-1.8, 2.0, 1.4], [-1.8, 3.0, 0], '#6b432c').tri([1.8, 2.0, 1.4], [1.8, 2.0, -1.4], [1.8, 3.0, 0], '#6b432c');
    t4.add(box(0.46, 1.25, 0.46), STONE, 1.15, 3.0, -0.7).add(box(0.56, 0.1, 0.56), '#75604f', 1.15, 3.66, -0.7);
    t4.add(box(0.66, 1.28, 0.08), '#4a3024', -0.8, 0.86, 1.44).add(box(0.07, 0.07, 0.05), '#fbbf24', -0.6, 0.86, 1.5).add(box(1.1, 0.14, 0.5), '#8a5a3a', -0.8, 0.2, 1.7);
    t4.add(box(0.86, 0.72, 0.07), '#4a3024', 0.82, 1.18, 1.44).add(box(0.9, 0.07, 0.16), '#8a5a3a', 0.82, 0.8, 1.48);
    snow4.push(CABIN.x, CABIN.y, CABIN.z, SITE.cabin.rot).quad([-2.12, 2.2, 1.42], [2.12, 2.2, 1.42], [2.12, 3.17, 0], [-2.12, 3.17, 0], SNOW).quad([2.12, 2.2, -1.42], [-2.12, 2.2, -1.42], [-2.12, 3.17, 0], [2.12, 3.17, 0], SNOW).add(box(0.5, 0.08, 0.5), SNOW, 1.15, 3.74, -0.7).pop();
    t4.pop();
    t4.add(cyl(0.06, 0.09, 5.7, 6), CREAM, FLAGPOLE.x, FLAGPOLE.y + 2.85, FLAGPOLE.z).add(ico(0.11), '#fbbf24', FLAGPOLE.x, FLAGPOLE.y + 5.76, FLAGPOLE.z).add(lump(0.26, 5, 0.2), STONE, FLAGPOLE.x + 0.1, FLAGPOLE.y + 0.1, FLAGPOLE.z + 0.12);
  }
  const tierMesh = tiers.map(b => mesh(b.build(), mats.flat));
  /* the home tent: fabric glows from inside at night, the door shows the light */
  const tentGeo = tentGeometry('#e2563c', '#c9452f'), doorGeo = doorGeometry();
  const tentMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, emissive: C('#e2563c'), emissiveIntensity: 0 });
  const doorMat = new THREE.MeshBasicMaterial({ color: '#7a2c20' });
  const home = new THREE.Group();
  home.position.copy(TENT); home.rotation.y = SITE.tent.rot; home.scale.setScalar(1.25); root.add(home);
  live(tentGeo, tentMat, home); live(doorGeo, doorMat, home, false);
  home.updateMatrix(); home.matrixAutoUpdate = false; home.children.forEach(c => { c.matrixAutoUpdate = false; });
  seg(wires.always, v1.set(0, 2.06, 1.2).applyMatrix4(home.matrix).clone(), v2.set(0, 0.02, 2.7).applyMatrix4(home.matrix).clone());
  seg(wires.always, v1.set(0, 1.95, -1.2).applyMatrix4(home.matrix).clone(), v2.set(0, 0.02, -2.6).applyMatrix4(home.matrix).clone());

  /* shield rack (shown once the number of shields is known) and the shields on it */
  const rackB = new Builder().push(RACK.x, RACK.y, RACK.z, 0.2).add(cyl(0.05, 0.06, 1.5, 5), WOOD_DARK, -0.72, 0.75, 0).add(cyl(0.05, 0.06, 1.5, 5), WOOD_DARK, 0.72, 0.75, 0).add(box(1.6, 0.07, 0.07), WOOD, 0, 1.4, 0).add(box(1.5, 0.05, 0.05), WOOD, 0, 0.5, 0).pop();
  const rack = mesh(rackB.build(), mats.flat);
  const shieldGeo = new Builder().add(cyl(0.33, 0.33, 0.05, 10), '#fbbf24', 0, 0, 0, Math.PI / 2, 0, 0).add(cyl(0.28, 0.28, 0.07, 10), '#7f8ff0', 0, 0, 0.01, Math.PI / 2, 0, 0).add(cone(0.09, 0.1, 6, false), '#fbbf24', 0, 0, 0.08, Math.PI / 2, 0, 0).build();
  const shields = new THREE.InstancedMesh(shieldGeo, mats.flat, 3);
  for (let i = 0; i < 3; i++) shields.setMatrixAt(i, M.compose(v1.set((i - 1) * 0.47, 0.98, 0.09).applyAxisAngle(v2.set(0, 1, 0), 0.2).add(RACK), Q.setFromEuler(E.set(-0.12, 0.2, (i - 1) * 0.08)), S1.set(1, 1, 1)));
  shields.castShadow = true; shields.matrixAutoUpdate = false; shields.count = 0; shields.frustumCulled = false; root.add(shields);   // not culled: a bounding sphere taken while count is 0 would hide it for good

  /* notes on the board: up to six, the overdue ones red */
  const noteGeo = new Builder().add(box(0.36, 0.4, 0.02), [1, 1, 1], 0, 0, 0).add(ico(0.035), [0.9, 0.25, 0.2], 0, 0.14, 0.02).build();
  const notes = new THREE.InstancedMesh(noteGeo, mats.flat, 6);
  const NOTE_COLORS = ['#f6ecd2', '#ffe08a', '#f2f2ee', '#f6ecd2', '#cfe6d2', '#ffe08a'].map(C), NOTE_RED = C('#e1251b');
  for (let i = 0; i < 6; i++) {
    v1.set((i % 3 - 1) * 0.5 + (i > 2 ? 0.04 : -0.03), 1.67 - Math.floor(i / 3) * 0.5, 0.07).applyAxisAngle(v2.set(0, 1, 0), 0.16).add(BOARD);
    notes.setMatrixAt(i, M.compose(v1, Q.setFromEuler(E.set(0, 0.16, ((i * 37) % 7 - 3) * 0.035)), S1.set(1, 1, 1)));
    notes.setColorAt(i, NOTE_COLORS[i]);
  }
  notes.matrixAutoUpdate = false; notes.count = 0; notes.frustumCulled = false; root.add(notes);

  /* mailbox flag: up when there is mail */
  const mailFlag = live(new Builder().add(box(0.03, 0.34, 0.05), '#e1251b', 0, 0.17, 0).add(box(0.03, 0.16, 0.2), '#e1251b', 0, 0.3, 0.1).build(), mats.flat);
  mailFlag.position.set(0.225, 1.2, 0.1).applyAxisAngle(v2.set(0, 1, 0), -0.3).add(MAIL); mailFlag.rotation.set(Math.PI / 2, -0.3, 0, 'YXZ');

  /* trophies: a pole and a line of pennants across the back of camp */
  const trophyPole = mesh(new Builder().add(cyl(0.06, 0.08, 3.1, 5), WOOD, POLE_L.x, POLE_L.y + 1.55, POLE_L.z).build(), mats.flat);
  const bunt = rope(wires.bunting, v1.set(POLE_L.x, POLE_L.y + 3.05, POLE_L.z).clone(), v2.set(A.x, A.y + 2.86, A.z).clone(), 0.42, 26);

  /* lantern line: six lanterns on a sagging wire between two posts */
  const wire = rope(wires.always, v1.set(A.x, A.y + 2.8, A.z).clone(), v2.set(B.x, B.y + 2.8, B.z).clone(), 0.62, 20);
  const lampGeo = new Builder().add(cyl(0.19, 0.15, 0.42, 8), [1, 1, 1], 0, -0.34, 0).add(cone(0.23, 0.16, 8, false), [0.2, 0.13, 0.1], 0, -0.08, 0).add(cyl(0.16, 0.16, 0.04, 8), [0.2, 0.13, 0.1], 0, -0.56, 0).build();
  const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const lamps = new THREE.InstancedMesh(lampGeo, lampMat, 6), lampAt = [];
  for (let i = 0; i < 6; i++) lampAt.push(wire[Math.round((i + 0.7) / 6.4 * 20)]);
  lamps.castShadow = true; lamps.frustumCulled = false; lamps.matrixAutoUpdate = false; root.add(lamps);
  const LAMP_ON = C('#ffd27a'), LAMP_OFF = C('#6d5a4c');

  /* ===== fire ===== */
  const logGeo = new Builder().add(cyl(0.1, 0.12, 1.2, 6), [1, 1, 1], 0, 0, 0).build();
  const fireLogs = new THREE.InstancedMesh(logGeo, mats.flat, 8);
  for (let i = 0; i < 8; i++) {
    const big = i >= 4, a = i * 0.8 + (big ? 0.4 : 0);
    fireLogs.setMatrixAt(i, M.compose(v1.set(FIRE.x, FIRE.y + (big ? 0.3 : 0.18), FIRE.z), Q.setFromEuler(E.set(Math.PI / 2 - (big ? 0.5 : 0.25), a, 0, 'YXZ')), S1.setScalar(big ? 1.2 : 1)));
  }
  fireLogs.castShadow = true; fireLogs.matrixAutoUpdate = false; fireLogs.frustumCulled = false; root.add(fireLogs);
  const LOG_WARM = C('#6b4029'), LOG_COLD = C('#2e2623');
  const flameGeo = new THREE.ConeGeometry(1, 1, 7); flameGeo.translate(0, 0.5, 0);
  const flameMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.93, fog: false });
  const flames = new THREE.InstancedMesh(flameGeo, flameMat, 5);
  const FLAMES = [['#ff6a2b', 0.5, 1.5, 0, 0], ['#ffa632', 0.35, 1.1, 0, 0], ['#ffe08a', 0.2, 0.7, 0, 0], ['#ff7a30', 0.22, 0.8, 0.3, 0.12], ['#ff8a35', 0.2, 0.7, -0.26, -0.18]];
  FLAMES.forEach((f, i) => flames.setColorAt(i, col.set(f[0])));
  flames.frustumCulled = false; flames.matrixAutoUpdate = false; flames.renderOrder = 55; root.add(flames);
  const smokeMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.17, depthWrite: false });
  const NSMOKE = 16, smoke = new THREE.InstancedMesh(ico(1, 0), smokeMat, NSMOKE);
  smoke.frustumCulled = false; smoke.matrixAutoUpdate = false; smoke.renderOrder = 56; root.add(smoke);
  const fireL = new THREE.PointLight('#ff9a4a', 0, 22, 1.6); fireL.position.set(FIRE.x, FIRE.y + 1.5, FIRE.z); root.add(fireL);
  const lampL = new THREE.PointLight('#ffb95e', 0, 14, 1.7); lampL.position.set(4.9, A.y + 2.6, 4.8); root.add(lampL);
  const winL = new THREE.PointLight('#ffb35a', 0, 9, 1.8); winL.position.set(0.82, 1.2, 2.3).applyAxisAngle(v2.set(0, 1, 0), SITE.cabin.rot).add(CABIN); root.add(winL);

  /* cabin window panes: lit at night */
  const paneMat = new THREE.MeshBasicMaterial({ color: '#9fc7d6', toneMapped: false });
  const panes = mesh(new Builder().push(CABIN.x, CABIN.y, CABIN.z, SITE.cabin.rot).add(box(0.32, 0.56, 0.03), [1, 1, 1], 0.63, 1.18, 1.485).add(box(0.32, 0.56, 0.03), [1, 1, 1], 1.01, 1.18, 1.485).pop().build(), paneMat, false);
  const WINDOW = new THREE.Vector3(0.82, 1.18, 1.6).applyAxisAngle(v2.set(0, 1, 0), SITE.cabin.rot).add(CABIN);

  /* ===== world props that are always there: footbridge, summit pole and cairn ===== */
  const wb = new Builder();
  {
    let tb = 0.05, near = 9;
    for (let t = 0.02; t < 0.1; t += 0.001) { const p = trailAt(t, v1), d = land.streamNear(p.x, p.z)[0]; if (d < near) { near = d; tb = t; } }
    const p0 = trailAt(tb - 0.016, v1).clone(), p1 = trailAt(tb + 0.016, v2).clone(), mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
    const yaw = Math.atan2(-(p1.z - p0.z), p1.x - p0.x), len = 2.5, deck = Math.max(p0.y, p1.y) + 0.02;
    wb.push(mid.x, deck, mid.z, yaw);
    for (let i = 0; i < 6; i++) { const t = (i + 0.5) / 6 - 0.5; wb.add(box(len / 6 - 0.03, 0.07, 1.05), i % 2 ? '#8a5a3a' : '#96643f', t * len, 0.06 - t * t * 0.28, 0, 0, 0, -t * 0.22); }
    for (const s of [-1, 1]) {
      wb.add(box(len, 0.1, 0.09), WOOD_DARK, 0, -0.02, s * 0.5);
      for (const e of [-1, 1]) wb.add(cyl(0.045, 0.05, 0.78, 5), WOOD_DARK, e * (len / 2 - 0.12), 0.34, s * 0.5);
      wb.add(box(len - 0.1, 0.06, 0.06), WOOD, 0, 0.66, s * 0.5);
      snow0.push(mid.x, deck, mid.z, yaw).add(box(len - 0.3, 0.05, 0.1), SNOW, 0, 0.71, s * 0.5).pop();
    }
    wb.pop();
    wb.add(cyl(0.06, 0.07, 2.6, 6), CREAM, SUMMIT.x, SUMMIT.y + 1.3, SUMMIT.z);
    // the beacon: a cairn with a fire bowl, lit when the summit is reached
    wb.push(SUMMIT.x + 0.75, SUMMIT.y - 0.15, SUMMIT.z + 0.35).add(lump(0.42, 2, 0.2), STONE, 0, 0.2, 0).add(lump(0.32, 4, 0.2), '#7c665a', 0.03, 0.62, 0.02).add(lump(0.24, 6, 0.2), STONE, -0.02, 0.96, 0).add(cone(0.26, 0.24, 7, false), '#3b3836', 0, 1.28, 0, Math.PI, 0, 0).pop();
  }
  mesh(wb.build(), mats.flat);
  // snow that lies on the camp in winter: tent roof, log, board, mailbox and bridge rails; and the cabin roof
  snow0.push(TENT.x, TENT.y, TENT.z, SITE.tent.rot, 1.25).append(tentSnow()).pop();
  const snowMesh = [mesh(snow0.build(), mats.flat, false), mesh(snow4.build(), mats.flat, false)];
  const BEACON = new THREE.Vector3(SUMMIT.x + 0.75, SUMMIT.y + 1.25, SUMMIT.z + 0.35);

  /* goal camp: a small tent and a flag beside the trail, wherever the goal puts it */
  const goal = new THREE.Group(); root.add(goal);
  const goalTentMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, emissive: C('#6f8f5b'), emissiveIntensity: 0 });
  const goalDoorMat = new THREE.MeshBasicMaterial({ color: '#33402c' });
  const goalTent = new THREE.Group(); goalTent.scale.setScalar(0.62); goal.add(goalTent);
  live(tentGeometry('#6f8f5b', '#5f7d4e'), goalTentMat, goalTent); live(doorGeo, goalDoorMat, goalTent, false);
  const goalSnow = live(tentSnow().build(), mats.flat, goalTent, false);
  const goalProps = live(new Builder().add(cyl(0.055, 0.065, 2.35, 6), CREAM, 0, 1.17, 0).add(lump(0.2, 8, 0.2), STONE, 0.12, 0.05, 0.1).build(), mats.flat, goal);
  const goalPos = new THREE.Vector3(), goalFlagBase = new THREE.Vector3();
  let goalT = -1;
  function setGoal(t) {
    t = clamp(t, 0.06, 0.965);
    if (Math.abs(t - goalT) < 1e-4) return;
    goalT = t;
    const p = trailAt(t, v1), side = p.x > 0 ? -1 : 1;                       // tuck the tent towards the middle of the face
    goalPos.copy(p);
    goalTent.position.set(p.x + side * 0.1, 0, p.z - 1.15); goalTent.position.y = H(goalTent.position.x, goalTent.position.z) - 0.05;
    goalProps.position.set(p.x - side * 0.95, p.y - 0.05, p.z - 0.15);
    goalFlagBase.copy(goalProps.position);
    goal.updateMatrixWorld(true);
  }

  /* ===== trail markers: fifty beads from camp to summit, lit up to the score ===== */
  const beads = new THREE.InstancedMesh(ico(0.17, 0), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), NB);
  const beadAt = [];
  for (let i = 0; i < NB; i++) { const p = trailAt((i + 1) / NB, new THREE.Vector3()); p.y += 0.24; beadAt.push(p); }
  beads.frustumCulled = false; beads.matrixAutoUpdate = false; root.add(beads);
  let beadScale = 0, beadLit = -2, beadDark = -1;

  /* ===== cloth: the flags and the pennants live in one mesh whose corners are moved every frame ===== */
  const FLAGS = [                                   // width, height, columns, rows
    { w: 1.2, h: 0.72, rows: 1, c: [C('#fbbf24')] },                    // goal camp
    { w: 1.35, h: 0.8, rows: 1, c: [C('#f2382c')] },                    // summit
    { w: 1.75, h: 1.05, rows: 2, c: [C('#e1251b'), C('#fbbf24')] },     // flagpole
  ];
  const FLAG_COLS = 8, PENNANTS = 12;
  const clothVerts = FLAGS.reduce((n, f) => n + f.rows * FLAG_COLS * 6, 0) + PENNANTS * 3;
  const clothPos = new Float32Array(clothVerts * 3), clothCol = new Float32Array(clothVerts * 3), clothNor = new Float32Array(clothVerts * 3);
  for (let i = 1; i < clothNor.length; i += 3) clothNor[i] = 1;
  const clothGeo = new THREE.BufferGeometry();
  const clothAttr = new THREE.BufferAttribute(clothPos, 3); clothAttr.setUsage(THREE.DynamicDrawUsage);
  clothGeo.setAttribute('position', clothAttr); clothGeo.setAttribute('normal', new THREE.BufferAttribute(clothNor, 3)); clothGeo.setAttribute('color', new THREE.BufferAttribute(clothCol, 3));
  const cloth = new THREE.Mesh(clothGeo, mats.flatDouble);
  cloth.frustumCulled = false; cloth.matrixAutoUpdate = false; cloth.receiveShadow = true; root.add(cloth);
  const PENNANT_COLORS = ['#e1251b', '#fbbf24', '#6ee7b7', '#818cf8', '#f4ecd8'].map(C);
  function paintCloth(goalBright) {
    let o = 0;
    FLAGS.forEach((f, fi) => { for (let r = 0; r < f.rows; r++) for (let k = 0; k < FLAG_COLS * 6; k++) { const c = f.c[r], m = fi === 0 ? goalBright : 1.15; clothCol[o++] = c.r * m; clothCol[o++] = c.g * m; clothCol[o++] = c.b * m; } });
    for (let i = 0; i < PENNANTS; i++) for (let k = 0; k < 3; k++) { const c = PENNANT_COLORS[i % 5]; clothCol[o++] = c.r; clothCol[o++] = c.g; clothCol[o++] = c.b; }
    clothGeo.attributes.color.needsUpdate = true;
  }
  /* writes one flag: ox, oy, oz is the top corner at the pole; it streams towards +x and ripples. Six corners a cell, written
     one by one: this runs every frame and must not make an array */
  function writeFlag(o, f, ox, oy, oz, t, show) {
    if (!show) { for (let n = f.rows * FLAG_COLS * 6; n > 0; n--) { clothPos[o++] = 0; clothPos[o++] = -60; clothPos[o++] = 0; } return o; }
    for (let r = 0; r < f.rows; r++) {
      const y0 = oy - r * f.h / f.rows, y1 = oy - (r + 1) * f.h / f.rows;
      for (let j = 0; j < FLAG_COLS; j++) {
        const xa = j / FLAG_COLS * f.w, xb = (j + 1) / FLAG_COLS * f.w;
        const za = Math.sin(t * 5 - xa * 3.2) * 0.13 * xa, zb = Math.sin(t * 5 - xb * 3.2) * 0.13 * xb, da = xa * xa * 0.035, db = xb * xb * 0.035;
        // two triangles: (top a, bottom a, top b) and (top b, bottom a, bottom b)
        clothPos[o++] = ox + xa; clothPos[o++] = y0 - da; clothPos[o++] = oz + za;
        clothPos[o++] = ox + xa; clothPos[o++] = y1 - da; clothPos[o++] = oz + za * 0.9;
        clothPos[o++] = ox + xb; clothPos[o++] = y0 - db; clothPos[o++] = oz + zb;
        clothPos[o++] = ox + xb; clothPos[o++] = y0 - db; clothPos[o++] = oz + zb;
        clothPos[o++] = ox + xa; clothPos[o++] = y1 - da; clothPos[o++] = oz + za * 0.9;
        clothPos[o++] = ox + xb; clothPos[o++] = y1 - db; clothPos[o++] = oz + zb * 0.9;
      }
    }
    return o;
  }

  /* ===== hammock between two pines (on a break) ===== */
  const hm = SITE.hammock;
  const HA = new THREE.Vector3(hm.ax, H(hm.ax, hm.az) + 1.62, hm.az), HB = new THREE.Vector3(hm.bx, H(hm.bx, hm.bz) + 1.62, hm.bz);
  const HMID = new THREE.Vector3().addVectors(HA, HB).multiplyScalar(0.5), HLEN = HA.distanceTo(HB), HYAW = Math.atan2(-(HB.z - HA.z), HB.x - HA.x);
  const hb = new Builder();
  {
    const n = 10, half = HLEN / 2 - 0.55, sag = 0.5;
    const P = (i, s) => { const t = i / n, x = lerp(-half, half, t); return [x, -Math.sin(t * Math.PI) * sag - 0.1 + Math.abs(s) * 0.14 * Math.sin(t * Math.PI), s * 0.42 * (0.35 + 0.65 * Math.sin(t * Math.PI))]; };
    for (let i = 0; i < n; i++) for (const [s0, s1] of [[-1, 0], [0, 1]]) hb.quad(P(i, s0), P(i, s1), P(i + 1, s1), P(i + 1, s0), i % 2 ? '#e9d9b6' : '#c8402c');
    for (const e of [-1, 1]) {
      const end = new THREE.Vector3(e * half, -0.1, 0).applyAxisAngle(v2.set(0, 1, 0), HYAW).add(HMID);
      seg(wires.hammock, e < 0 ? HA : HB, end);
    }
  }
  const hammock = live(hb.build(), mats.flatDouble);
  hammock.position.copy(HMID); hammock.rotation.order = 'YXZ'; hammock.rotation.y = HYAW; hammock.visible = false;
  const HREST = new THREE.Vector3(HMID.x, HMID.y - 0.52, HMID.z);

  /* wires: lantern wire, guy lines, bunting, drying line, hammock ropes. One pixel wide at any distance. */
  const lineMat = new THREE.LineBasicMaterial({ color: ROPE });
  const lines = {};
  for (const k in wires) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wires[k], 3)); const l = new THREE.LineSegments(g, lineMat); l.matrixAutoUpdate = false; root.add(l); lines[k] = l; }

  /* ===== the hiker ===== */
  const me = new THREE.Group(), bod = new THREE.Group();
  root.add(me); me.add(bod);
  const part = b => { const m = new THREE.Mesh(b.build(), mats.flat); m.castShadow = true; bod.add(m); return m; };
  part(new Builder()
    .add(cyl(0.25, 0.31, 0.78, 7), '#f2b632', 0, 1.0, 0).add(cyl(0.32, 0.32, 0.09, 7), '#d99a1e', 0, 0.66, 0)                // jacket and hem
    .add(ico(0.265, 1), '#eab58d', 0, 1.68, 0).add(box(0.05, 0.06, 0.03), '#2b1c14', -0.1, 1.71, 0.245).add(box(0.05, 0.06, 0.03), '#2b1c14', 0.1, 1.71, 0.245)
    .add(new THREE.SphereGeometry(0.295, 8, 4, 0, 6.283, 0, 1.5), '#c8402c', 0, 1.74, 0).add(cyl(0.3, 0.3, 0.1, 8, true), '#a83424', 0, 1.76, 0).add(ico(0.095), '#f4ecd8', 0, 2.06, 0)   // hat with a pompom
    .add(cyl(0.2, 0.23, 0.12, 7), '#3d7f6e', 0, 1.43, 0).add(box(0.1, 0.3, 0.05), '#3d7f6e', 0.12, 1.27, 0.24, 0, 0, 0.15)                                                              // scarf
    .add(box(0.5, 0.62, 0.3), '#3d5f78', 0, 1.08, -0.37).add(cyl(0.12, 0.12, 0.56, 7), '#d8c49a', 0, 1.49, -0.37, 0, 0, Math.PI / 2).add(box(0.32, 0.24, 0.1), '#335066', 0, 0.95, -0.56));  // backpack and bedroll
  const limb = (b, x, y) => { const m = part(b); m.position.set(x, y, 0); return m; };
  const arm = () => new Builder().add(box(0.15, 0.55, 0.17), '#e0a324', 0, -0.25, 0).add(ico(0.095), '#c8402c', 0, -0.56, 0);
  const leg = () => new Builder().add(box(0.2, 0.6, 0.22), '#4b3a48', 0, -0.3, 0).add(box(0.22, 0.15, 0.31), '#3a2a22', 0, -0.55, 0.045);
  const arms = [limb(arm(), -0.37, 1.25), limb(arm().add(cyl(0.025, 0.032, 1.6, 5), '#8a5a3a', 0.03, -0.5, 0.14, 0.12, 0, 0), 0.37, 1.25)];   // the right hand holds the walking stick
  const legs = [limb(leg(), -0.15, 0.62), limb(leg(), 0.15, 0.62)];
  const ringMat = new THREE.MeshBasicMaterial({ color: '#818CF8', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.82, 28), ringMat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.14; ring.renderOrder = 57; ring.visible = false; me.add(ring);
  const beamGeo = new THREE.ConeGeometry(0.6, 2.6, 10, 1, true); beamGeo.translate(0, -1.3, 0);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: '#fff2c0', transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  beam.position.set(0, 1.74, 0.28); beam.rotation.x = -(Math.PI / 2 - 0.42); beam.renderOrder = 58; beam.visible = false; bod.add(beam);
  const meL = new THREE.PointLight('#c9ccff', 0, 9, 1.6); meL.position.set(0, 2.4, 1); me.add(meL);
  const hiker = { pos: 0, sit: 1, ham: 0, heading: -2.15, scale: 1.12, moving: false };
  const hikerPos = new THREE.Vector3().copy(SEAT), TRAIL0 = trailAt(0, new THREE.Vector3());

  /* ===== a deer on a ledge near the tree line; it browses, and lifts its head now and then ===== */
  const deer = new THREE.Group(), FUR = '#b8834f', FUR_DARK = '#94653a', FUR_PALE = '#ecdcbc';
  deer.position.set(plants.deer.x, plants.deer.y - 0.03, plants.deer.z); deer.rotation.y = Math.PI * 0.86; deer.scale.setScalar(1.3); root.add(deer);
  live(new Builder()
    .add(box(0.95, 0.4, 0.34), FUR, 0, 1.0, 0).add(box(0.36, 0.44, 0.3), FUR, 0.4, 1.04, 0, 0, 0, 0.3)                    // barrel and chest
    .add(box(0.5, 0.1, 0.26), FUR_PALE, -0.05, 0.8, 0).add(box(0.1, 0.2, 0.14), FUR_PALE, -0.5, 1.12, 0, 0, 0, 0.5)         // belly and tail
    .add(box(0.08, 0.84, 0.08), FUR_DARK, 0.4, 0.42, 0.11).add(box(0.08, 0.84, 0.08), FUR_DARK, 0.32, 0.42, -0.11)
    .add(box(0.08, 0.84, 0.08), FUR_DARK, -0.4, 0.42, 0.11).add(box(0.08, 0.84, 0.08), FUR_DARK, -0.32, 0.42, -0.11).build(), mats.flat, deer);
  // neck, head and antlers turn about the shoulder: forward and down to browse, up to look
  const deerHead = live(new Builder()
    .add(box(0.2, 0.66, 0.2), FUR, 0, 0.3, 0).add(box(0.38, 0.22, 0.22), FUR, 0.12, 0.68, 0).add(box(0.12, 0.13, 0.16), '#3a2a22', 0.34, 0.65, 0)
    .add(cone(0.06, 0.2, 4), FUR, -0.06, 0.84, 0.12, 0.5, 0, 0.2).add(cone(0.06, 0.2, 4), FUR, -0.06, 0.84, -0.12, -0.5, 0, 0.2)
    .add(cone(0.028, 0.5, 4), FUR_PALE, 0.0, 1.02, 0.1, 0.35, 0, 0.1).add(cone(0.028, 0.5, 4), FUR_PALE, 0.0, 1.02, -0.1, -0.35, 0, 0.1)
    .add(cone(0.022, 0.24, 4), FUR_PALE, 0.1, 1.06, 0.17, 0.6, 0, -0.8).add(cone(0.022, 0.24, 4), FUR_PALE, 0.1, 1.06, -0.17, -0.6, 0, -0.8).build(), mats.flat, deer);
  deerHead.position.set(0.5, 1.1, 0);

  /* ===== birds: seven flecks circling the flank by day ===== */
  const NBIRD = 7, birdPos = new Float32Array(NBIRD * 18), birdGeo = new THREE.BufferGeometry();
  const birdAttr = new THREE.BufferAttribute(birdPos, 3); birdAttr.setUsage(THREE.DynamicDrawUsage); birdGeo.setAttribute('position', birdAttr);
  const birds = new THREE.Mesh(birdGeo, new THREE.MeshBasicMaterial({ color: '#2b2430', side: THREE.DoubleSide }));
  birds.frustumCulled = false; birds.matrixAutoUpdate = false; root.add(birds);
  const birdSeed = []; for (let i = 0; i < NBIRD; i++) birdSeed.push([rnd() * 6.28, 5.5 + rnd() * 5, 11 + rnd() * 6.5, 0.22 + rnd() * 0.12, rnd() * 6.28]);

  /* ===== storm cap: dark clouds round the summit when the day is overfull ===== */
  const stormGeo = new Builder().add(ico(1, 1), '#4b4658', 0, 0, 0, 0, 0, 0, 1.5, 0.7, 1.1).add(ico(1, 1), '#403c4e', 1.1, -0.15, 0.3, 0, 1, 0, 1.0, 0.55, 0.85).build();
  const storm = new THREE.InstancedMesh(stormGeo, mats.flat, 6);
  storm.frustumCulled = false; storm.matrixAutoUpdate = false; storm.visible = false; root.add(storm);

  /* ===== small moving things: seeds for embers, sparks, fireflies, smoke, foam ===== */
  const NEMBER = 36, NBURST = 60, NFLY = 34, NFOAM = 14, NSTEAM = 5;
  const ember = new Float32Array(NEMBER * 4), burst = new Float32Array(NBURST * 4), fly = new Float32Array(NFLY * 5), puff = new Float32Array(NSMOKE * 3), foam = new Float32Array(NFOAM * 3);
  for (let i = 0; i < NEMBER; i++) ember.set([rnd(), rnd() - 0.5, rnd() - 0.5, 0.25 + rnd() * 0.35], i * 4);
  for (let i = 0; i < NBURST; i++) { const a = rnd() * 6.28, u = rnd(); burst.set([Math.cos(a) * (0.4 + u), 0.8 + rnd() * 1.5, Math.sin(a) * (0.4 + u), 0.6 + rnd() * 0.8], i * 4); }
  for (let i = 0; i < NFLY; i++) {
    const a = rnd() * 6.28, r = 5 + rnd() * 13, x = Math.cos(a) * r, z = 6 + Math.sin(a) * r * 0.8;
    fly.set([x, Math.max(H(x, z), land.lake.level) + 0.5 + rnd() * 1.9, z, rnd() * 6.28, 0.5 + rnd() * 0.7], i * 5);
  }
  for (let i = 0; i < NSMOKE; i++) puff.set([rnd(), rnd() - 0.5, rnd() - 0.5], i * 3);
  for (let i = 0; i < NFOAM; i++) foam.set([rnd(), rnd() - 0.5, rnd() - 0.5], i * 3);
  const MUG = new THREE.Vector3(-0.56, 0.2, 0.02).applyAxisAngle(v2.set(0, 1, 0), -0.7).add(v3.set(1.9, H(1.9, 6.4) + 0.51, 6.4));
  const CHIMNEY = new THREE.Vector3(1.15, 3.75, -0.7).applyAxisAngle(v2.set(0, 1, 0), SITE.cabin.rot).add(CABIN);
  const burstAt = new THREE.Vector3();

  /* For each tag: where it points (p, just above the thing) and the thing itself, for taps: its middle (c) and how near a
     tap must be (r, world units). The score has two things, the camp it aims for and the flag on the summit (c2). */
  const at = (v, up) => new THREE.Vector3(v.x, v.y + up, v.z);
  const anchors = {
    score: { p: new THREE.Vector3(), c: new THREE.Vector3(), c2: at(SUMMIT, 1.6), r: 1.9 },
    streak: { p: new THREE.Vector3(), c: at(FIRE, 0.9), r: 1.7 },
    credits: { p: new THREE.Vector3(4.9, A.y + 3.25, 4.4), c: new THREE.Vector3(4.9, A.y + 2.6, 4.4), r: 2.6 },
    you: { p: new THREE.Vector3(), c: new THREE.Vector3(), r: 1.4 },
    cantmiss: { p: at(BOARD, 2.55), c: at(BOARD, 1.4), r: 1.3 },
    emails: { p: at(MAIL, 1.8), c: at(MAIL, 0.9), r: 1.0 },
  };
  /* what must stay in the picture: the camp as built so far, and the summit with its flag */
  const FIT = [
    [[-6.7, 0, 4.15], [-5.0, 0, 6.9], [-4.4, 2.4, 4.6], [0, 2.9, 5.4], [0, 0, 7.6], [2.9, 0.5, 7.1], [5.3, 1.6, 7.6], [7.35, 3.1, 5.4], [7.35, 0, 5.4], [2.7, 3.1, 3.4], [-1.5, 2.6, 2.9], [SUMMIT.x, SUMMIT.y + 3.0, SUMMIT.z], [SUMMIT.x + 1.5, SUMMIT.y + 2.6, SUMMIT.z]],
    [[-2.5, 0.5, 7.3], [5.6, 1, 3.6]], [[-7.2, 0.8, 7.9], [-6.4, 0, 8.5]], [[6.0, 0, 12.2], [8.8, 0.5, 8.4], [9.1, 2.0, 6.95]],
    [[7.95, 3.4, -0.8], [6, 4.4, -0.8], [FLAGPOLE.x, FLAGPOLE.y + 6.0, FLAGPOLE.z], [FLAGPOLE.x + 1.8, FLAGPOLE.y + 5.4, FLAGPOLE.z]],
  ];
  const fitBuf = new Float32Array(40 * 3);
  /* fills fitBuf with the points to keep in view and returns how many */
  let fitN = 0;
  const put = (x, y, z) => { fitBuf[fitN * 3] = x; fitBuf[fitN * 3 + 1] = y; fitBuf[fitN * 3 + 2] = z; fitN++; };
  function fitPoints(tier, withRack, withBunting, withHammock) {        // asked several times a frame: makes nothing
    fitN = 0;
    for (let k = 0; k <= tier; k++) { const list = FIT[k]; for (let i = 0; i < list.length; i++) put(list[i][0], list[i][1], list[i][2]); }
    if (withRack) put(-7.6, 1.5, 5.6);
    if (withBunting) put(POLE_L.x, POLE_L.y + 3.1, POLE_L.z);
    if (withHammock) { put(HA.x - 0.9, HA.y - 1.62, HA.z); put(HA.x - 0.9, HA.y + 1.3, HA.z); }   // the far pine it hangs from: in an upright picture the hammock is not cut
    put(hikerPos.x, hikerPos.y + 2.4, hikerPos.z); put(hikerPos.x, hikerPos.y, hikerPos.z);
    return fitN;
  }

  let tier = -1, winter = false;
  function setTier(n) {
    tier = n;
    tierMesh.forEach((m, k) => { m.visible = k <= n; });
    panes.visible = n >= 4; lines.drying.visible = n >= 3;
    snowMesh[0].visible = winter; snowMesh[1].visible = winter && n >= 4;
  }
  function setSeason(name) {
    winter = name === 'winter';
    snowMesh[0].visible = winter; snowMesh[1].visible = winter && tier >= 4; goalSnow.visible = winter;
  }
  const approach = (v, target, step) => v + clamp(target - v, -step, step);

  const UP = new THREE.Vector3(0, 1, 0), DOOR = new THREE.Vector3(0, 0.6, 1.4).applyMatrix4(home.matrix), GOAL_DOOR = new THREE.Vector3();
  const DOOR_DAY = C('#7a2c20'), DOOR_NIGHT = C('#ffd58a'), GDOOR_OFF = C('#33402c'), GDOOR_ON = C('#ffe3a0'), PANE_DAY = C('#86aab8'), PANE_NIGHT = C('#ffd27a'), SMOKE = C('#b9afa6'), BEAD_NEUTRAL = C('#b59f84');
  const HAM_HEADING = Math.atan2(HB.x - HA.x, HB.z - HA.z), SEAT_HEADING = -2.15;
  let lastCold = null, lastNotes = -1, lastRed = -1, lastBright = -1, lastLogs = -1;
  const turnTo = (from, to, k) => { let d = ((to - from + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return from + d * k; };

  /* One frame. V is the eased state from basecamp.js, fx holds the glow and particle writers. Allocates nothing. */
  function update(V, fx) {
    const t = V.time, dt = V.dt, dark = V.dark, sin = Math.sin, still = V.still, jump = still || V.snap;   // still: no motion at all; jump: places are taken at once

    /* fire: size from the streak; cold ring at zero */
    const fs = V.flame, cold = fs < 0.02;
    flames.visible = !cold;
    if (!cold) {
      for (let i = 0; i < 5; i++) {
        const f = FLAMES[i];
        flames.setMatrixAt(i, M.compose(v1.set(FIRE.x + f[3] * fs, FIRE.y + 0.16, FIRE.z + f[4] * fs), Q.setFromAxisAngle(UP, t * (1 + i * 0.4)),
          S1.set(f[1] * fs * (1 + 0.09 * sin(t * 9 + i * 2)), f[2] * fs * (1 + 0.17 * sin(t * 11 + i * 1.7)), f[1] * fs)));
      }
      flames.instanceMatrix.needsUpdate = true;
      const flick = 1 + 0.12 * sin(t * 13) + 0.07 * sin(t * 23);
      fx.glow.add(FIRE.x, FIRE.y + 0.9 * fs, FIRE.z, 3.3 * fs + 0.6, 0.5 * (0.22 + dark * 0.5) * flick, 0.26 * (0.22 + dark * 0.5) * flick, 0.08 * (0.22 + dark * 0.5) * flick);
      fx.glow.add(FIRE.x, FIRE.y + 0.6 * fs, FIRE.z, 1.25 * fs + 0.2, 0.55 * flick, 0.36 * flick, 0.14 * flick);
      fireL.intensity = fs * (16 + dark * 46) * flick;
    } else fireL.intensity = 0;
    const logs = cold ? 4 : Math.min(8, 4 + V.fireLevel - 1);
    if (cold !== lastCold || logs !== lastLogs) {
      lastCold = cold; lastLogs = logs; fireLogs.count = logs;
      for (let i = 0; i < 8; i++) fireLogs.setColorAt(i, cold ? LOG_COLD : LOG_WARM);
      fireLogs.instanceColor.needsUpdate = true;
    }

    /* lanterns: one per ten minutes of credits; they sway a little */
    let litSum = 0;
    for (let i = 0; i < 6; i++) {
      const l = V.lamps[i], p = lampAt[i], a = still ? 0 : sin(t * 1.3 + i * 1.7) * 0.07 + sin(t * 2.1 + i) * 0.03;
      litSum += l;
      lamps.setMatrixAt(i, M.compose(p, Q.setFromEuler(E.set(a * 0.6, 0, a)), S1.set(1, 1, 1)));
      lamps.setColorAt(i, col.copy(LAMP_OFF).multiplyScalar(0.4 + 0.6 * (1 - dark)).lerp(LAMP_ON, l));
      if (l > 0.02) { const g = l * (0.2 + dark * 0.5); fx.glow.add(p.x, p.y - 0.34, p.z, 0.75 + dark * 0.45, g, 0.72 * g, 0.32 * g); }
    }
    lamps.instanceMatrix.needsUpdate = true; lamps.instanceColor.needsUpdate = true;
    lampL.intensity = litSum * (1.2 + dark * 7);

    /* tents and windows glow after dark */
    const night = sstep(0.22, 0.45, dark);
    tentMat.emissiveIntensity = dark * 0.42; doorMat.color.copy(DOOR_DAY).lerp(DOOR_NIGHT, night);
    if (night > 0.02) fx.glow.add(DOOR.x, DOOR.y, DOOR.z, 1.7, 0.42 * night, 0.3 * night, 0.14 * night);
    const reached = V.reached;
    goalTentMat.emissiveIntensity = reached * (0.25 + dark * 0.5); goalDoorMat.color.copy(GDOOR_OFF).lerp(GDOOR_ON, reached);
    if (reached > 0.02) { GOAL_DOOR.set(goalTent.position.x, goalTent.position.y + 0.4, goalTent.position.z + 0.85); fx.glow.add(GOAL_DOOR.x, GOAL_DOOR.y, GOAL_DOOR.z, 1.3 * V.mark, 0.4 * reached * (0.3 + dark), 0.32 * reached * (0.3 + dark), 0.14 * reached * (0.3 + dark)); }
    if (V.tier >= 4) {
      paneMat.color.copy(PANE_DAY).multiplyScalar(0.5 + 0.5 * (1 - dark)).lerp(PANE_NIGHT, night);
      winL.intensity = night * 9;
      if (night > 0.02) fx.glow.add(WINDOW.x, WINDOW.y, WINDOW.z, 1.5, 0.5 * night, 0.34 * night, 0.13 * night);
      lines.always.visible = true;
    } else winL.intensity = 0;

    /* shields, notes, mail, trophies */
    rack.visible = V.shields >= 0; shields.count = Math.max(0, V.shields);
    if (V.notes !== lastNotes || V.red !== lastRed) {
      lastNotes = V.notes; lastRed = V.red; notes.count = V.notes;
      for (let i = 0; i < 6; i++) notes.setColorAt(i, i < V.red ? NOTE_RED : NOTE_COLORS[i]);
      notes.instanceColor.needsUpdate = true;
    }
    mailFlag.rotation.x = lerp(Math.PI / 2, 0, V.mail);
    trophyPole.visible = lines.bunting.visible = V.trophies > 0;
    hammock.visible = lines.hammock.visible = V.hammock;
    if (V.hammock) hammock.rotation.x = still ? 0 : sin(t * 1.1) * 0.05 * (1 + hiker.ham);

    /* cloth: goal flag (raised once the goal is reached), summit flag, camp flag, pennants */
    let o = 0;
    o = writeFlag(o, FLAGS[0], goalFlagBase.x + 0.04, goalFlagBase.y + lerp(1.2, 2.28, reached), goalFlagBase.z, t, true);
    o = writeFlag(o, FLAGS[1], SUMMIT.x + 0.04, SUMMIT.y + 2.55, SUMMIT.z, t + 1.3, true);
    o = writeFlag(o, FLAGS[2], FLAGPOLE.x + 0.05, FLAGPOLE.y + 5.6, FLAGPOLE.z, t + 2.1, V.tier >= 4);
    for (let i = 0; i < PENNANTS; i++) {
      const a = bunt[1 + i * 2], b = bunt[2 + i * 2];
      if (i < V.trophies) {
        clothPos[o++] = a.x; clothPos[o++] = a.y; clothPos[o++] = a.z;
        clothPos[o++] = (a.x + b.x) / 2; clothPos[o++] = (a.y + b.y) / 2 - 0.44; clothPos[o++] = (a.z + b.z) / 2 + (still ? 0 : sin(t * 4 + i * 1.9) * 0.07);
        clothPos[o++] = b.x; clothPos[o++] = b.y; clothPos[o++] = b.z;
      } else for (let k = 0; k < 3; k++) { clothPos[o++] = 0; clothPos[o++] = -60; clothPos[o++] = 0; }
    }
    clothAttr.needsUpdate = true;
    const bright = Math.round((0.8 + 0.75 * reached) * 20) / 20;
    if (bright !== lastBright) { lastBright = bright; paintCloth(bright); }

    /* trail markers */
    const bs = clamp(V.mark, 1, 3.2);
    const lit = V.scoreKnown ? Math.floor(V.score / 100 * NB + 0.05) : -1, dq = Math.round(dark * 8);
    if (Math.abs(bs - beadScale) > 0.02 * bs || lit !== beadLit) {
      beadScale = bs;                                                            // the lit ones are larger: in a small picture the size tells them apart before the colour does
      for (let i = 0; i < NB; i++) beads.setMatrixAt(i, M.compose(beadAt[i], Q.identity(), S1.setScalar(bs * (lit < 0 ? 1 : i < lit ? 1.3 : 0.8))));
      beads.instanceMatrix.needsUpdate = true;
    }
    if (lit !== beadLit || dq !== beadDark) {
      beadLit = lit; beadDark = dq;
      for (let i = 0; i < NB; i++) beads.setColorAt(i, lit < 0 ? col.copy(BEAD_NEUTRAL).multiplyScalar(1 - dark * 0.3) : i < lit ? col.copy(AMBER).lerp(GOLD, dark) : col.copy(BEAD_OFF).multiplyScalar(1 - dark * 0.35));
      beads.instanceColor.needsUpdate = true;
    }
    const bz = 0.5 * bs, bg = 0.14 + dark * 0.42, bg1 = 0.72 * bg, bg2 = 0.2 * bg;      // worked out before the loop: inside it the engine may park each on the heap once per marker
    for (let i = 0; i < lit; i++) { const p = beadAt[i]; fx.glowD.add(p.x, p.y, p.z, bz, bg, bg1, bg2); }

    /* summit beacon at 100 */
    if (V.beacon > 0.02) {
      const k = V.beacon * (still ? 1 : 0.9 + 0.1 * sin(t * 6)), g = 0.35 + dark * 0.5;
      fx.glow.add(BEACON.x, BEACON.y + 0.1, BEACON.z, 1.1 * bs, k, 0.8 * k, 0.4 * k);
      fx.glow.add(BEACON.x, BEACON.y + 0.3, BEACON.z, 3.4, 0.42 * k * g, 0.3 * k * g, 0.12 * k * g);
      for (let j = 1; j <= 5; j++) fx.glow.add(BEACON.x, BEACON.y + 1.2 + j * 1.5, BEACON.z, 1.2 - j * 0.14, 0.22 * k * g * (1 - j / 7), 0.17 * k * g * (1 - j / 7), 0.08 * k * g * (1 - j / 7));   // a column of light above the flag
    }

    /* the hiker: climbs to the score while a session runs, otherwise rests by the fire or in the hammock */
    const climbing = V.session, target = climbing ? (V.scoreKnown ? clamp(V.score / 100, 0.02, 1) : 0.12) : 0;
    const wantHam = !climbing && V.hammock ? 1 : 0, wantSit = !climbing && !V.hammock ? 1 : 0;
    const before = hiker.pos, restBefore = hiker.sit + hiker.ham;
    if (jump) { hiker.pos = target; hiker.sit = wantSit; hiker.ham = wantHam; }
    else if (climbing && hiker.sit + hiker.ham > 0) { hiker.sit = approach(hiker.sit, 0, dt * 1.6); hiker.ham = approach(hiker.ham, 0, dt * 1.6); }   // stand up first
    else {
      hiker.pos = approach(hiker.pos, target, dt * (climbing ? 0.07 : 0.26));
      if (hiker.pos < 0.004 && !climbing) { hiker.sit = approach(hiker.sit, wantSit, dt * 1.1); hiker.ham = approach(hiker.ham, wantHam, dt * 1.1); }
    }
    const onTrail = hiker.pos >= 0.004 || climbing && hiker.sit + hiker.ham === 0;
    hiker.moving = !still && (Math.abs(hiker.pos - before) > 1e-6 || Math.abs(hiker.sit + hiker.ham - restBefore) > 1e-6 && hiker.sit < 0.85 && hiker.ham < 0.85);
    let heading;
    if (onTrail) {
      trailAt(hiker.pos, v1);
      const ahead = target >= hiker.pos - 0.002 ? 0.012 : -0.012;
      trailAt(clamp(hiker.pos + ahead), v2);
      if (v2.distanceToSquared(v1) < 1e-6) trailAt(clamp(hiker.pos - ahead), v2).sub(v1).negate().add(v1);
      heading = Math.atan2(v2.x - v1.x, v2.z - v1.z);
    } else {
      v1.copy(TRAIL0).lerp(SEAT, hiker.sit).lerp(HREST, hiker.ham);
      heading = hiker.ham > 0.5 ? HAM_HEADING : hiker.sit > 0.8 ? SEAT_HEADING : Math.atan2(SEAT.x - TRAIL0.x, SEAT.z - TRAIL0.z);
    }
    me.position.copy(v1); hikerPos.copy(v1);
    hiker.heading = jump ? heading : turnTo(hiker.heading, heading, 1 - Math.exp(-dt * 9));
    me.rotation.y = hiker.heading;
    const sitPose = sstep(0.8, 1, hiker.sit) * (1 - hiker.ham), hamPose = sstep(0.75, 1, hiker.ham), rest = Math.max(sitPose, hamPose);
    const amp = hiker.moving ? 0.6 : climbing ? 0.42 : 0, w = sin(t * (hiker.moving ? 8 : 5.2)) * amp * (1 - rest);
    legs[0].rotation.x = lerp(w, -1.45, sitPose); legs[1].rotation.x = lerp(-w, -1.45, sitPose);
    arms[0].rotation.x = lerp(-w, -0.9, sitPose); arms[1].rotation.x = lerp(w * 0.75 - (amp > 0 ? 0.28 : 0), -0.9, sitPose);
    arms[0].rotation.z = arms[1].rotation.z = 0;
    bod.position.set(0, Math.abs(w) * 0.09 + hamPose * 0.28, hamPose * 0.95);
    bod.rotation.x = lerp(climbing && rest < 0.5 ? 0.1 : 0, -Math.PI / 2, hamPose);
    const tau = t - V.cheerAt;
    if (tau >= 0 && tau < 1.7) {                                                  // a short cheer when a task gets done
      const k = sstep(0, 0.12, tau) * (1 - sstep(1.35, 1.7, tau));
      arms[0].rotation.x = lerp(arms[0].rotation.x, -2.75, k); arms[1].rotation.x = lerp(arms[1].rotation.x, -2.75, k);
      arms[0].rotation.z = -0.35 * k; arms[1].rotation.z = 0.35 * k;
      bod.position.y += Math.abs(sin(tau * 9)) * 0.26 * k * (1 - rest);
    }
    const wantScale = 1.12 * lerp(1, clamp(V.wpp / 0.05, 1, 1.6), onTrail ? sstep(0.004, 0.03, hiker.pos) : 0);
    hiker.scale = jump ? wantScale : lerp(hiker.scale, wantScale, 1 - Math.exp(-dt * 4));
    me.scale.setScalar(hiker.scale);
    ring.visible = climbing;
    if (climbing) {
      ringMat.color.copy(V.energy);
      ring.scale.setScalar(clamp(9 * V.wpp / (0.82 * hiker.scale), 1, 2.6) * (still ? 1 : 1 + 0.12 * sin(t * 4)));
      const g = 0.2 + dark * 0.3;
      fx.glow.add(v1.x, v1.y + 0.5, v1.z, 1.7 * hiker.scale, V.energy.r * g, V.energy.g * g, V.energy.b * g);
    }
    meL.intensity = climbing ? 8 + dark * 20 : 0;
    beam.visible = climbing && dark > 0.35 && rest < 0.5;
    if (beam.visible) fx.glow.add(v1.x, v1.y + 1.95 * hiker.scale, v1.z, 0.5 * hiker.scale, 0.8, 0.74, 0.5);

    anchors.you.p.set(v1.x, v1.y + (hamPose > 0.5 ? 1.2 : 2.5 * hiker.scale), v1.z);
    anchors.you.c.set(v1.x, v1.y + (hamPose > 0.5 ? 0.5 : 1.1 * hiker.scale), v1.z);
    anchors.streak.p.set(FIRE.x, FIRE.y + 1.9 + Math.min(1.2, fs * 0.7), FIRE.z);
    if (V.beacon > 0.5) { anchors.score.p.set(SUMMIT.x, SUMMIT.y + 3.3, SUMMIT.z); anchors.score.c.copy(anchors.score.c2); }
    else { anchors.score.p.set(goalPos.x, goalPos.y + 2.5, goalPos.z); anchors.score.c.set(goalPos.x, goalPos.y + 1.0, goalPos.z); }

    /* deer: grazes, then looks up for a while */
    const u = (t / 13 + 0.3) % 1, alert = sstep(0.55, 0.62, u) - sstep(0.9, 1, u);
    deerHead.rotation.z = lerp(-2.0, -0.4, alert);

    /* birds by day */
    birds.visible = V.birds > 0.02;
    if (birds.visible) {
      const span = 0.42 * V.birds * clamp(V.mark, 1, 2);
      for (let i = 0, k = 0; i < NBIRD; i++) {
        const s = birdSeed[i], a = s[0] + t * s[3], cx = SITE.peak.x + 4 + Math.cos(a) * s[1], cy = s[2] + sin(a * 0.6 + s[4]) * 1.1, cz = SITE.peak.z + 7 + sin(a) * s[1] * 0.7;
        let dx = -sin(a), dz = Math.cos(a) * 0.7; const l = Math.hypot(dx, dz); dx /= l; dz /= l;
        const flap = sin((still ? 1.3 : t) * 8.5 + s[4]) * 0.55 * span, nx = cx + dx * 0.4 * span, nz = cz + dz * 0.4 * span, tx = cx - dx * 0.3 * span, tz = cz - dz * 0.3 * span;
        birdPos[k++] = nx; birdPos[k++] = cy; birdPos[k++] = nz; birdPos[k++] = tx; birdPos[k++] = cy; birdPos[k++] = tz; birdPos[k++] = cx - dz * span; birdPos[k++] = cy + flap; birdPos[k++] = cz + dx * span;
        birdPos[k++] = nx; birdPos[k++] = cy; birdPos[k++] = nz; birdPos[k++] = cx + dz * span; birdPos[k++] = cy + flap; birdPos[k++] = cz - dx * span; birdPos[k++] = tx; birdPos[k++] = cy; birdPos[k++] = tz;
      }
      birdAttr.needsUpdate = true;
    }

    /* storm cap */
    storm.visible = V.storm > 0.02;
    if (storm.visible) {
      for (let i = 0; i < 6; i++) {
        const a = i * 1.047 + t * 0.045, r = 4.3 + (i % 2) * 1.8;
        storm.setMatrixAt(i, M.compose(v2.set(SUMMIT.x + Math.cos(a) * r, SUMMIT.y - 1.7 + (i % 3) * 1.2, SUMMIT.z + sin(a) * r * 0.8), Q.setFromAxisAngle(UP, a * 0.7), S1.setScalar(V.storm * (1.3 + (i % 3) * 0.35))));
      }
      storm.instanceMatrix.needsUpdate = true;
    }

    /* smoke from the fire, and from the cabin chimney */
    smokeMat.color.copy(SMOKE).lerp(V.fogColor, 0.35).multiplyScalar(1 - dark * 0.78);
    for (let i = 0; i < NSMOKE; i++) {
      const chimney = i >= 12, p = (puff[i * 3] + t * (chimney ? 0.11 : 0.085)) % 1, fade = Math.pow(sin(Math.PI * Math.min(1, p * 1.06)), 0.6);
      let s;
      if (chimney) { s = V.tier >= 4 ? (0.12 + p * 0.5) * fade : 0; v2.set(CHIMNEY.x + WIND * p * p * 1.8 + puff[i * 3 + 1] * 0.1, CHIMNEY.y + p * 2.8, CHIMNEY.z + puff[i * 3 + 2] * 0.1); }
      else { s = cold ? 0 : (0.2 + p * 0.7) * fade * Math.min(1, fs * 1.3); v2.set(FIRE.x + WIND * p * p * 4.4 + puff[i * 3 + 1] * 0.4 + sin(t * 0.7 + i) * 0.25 * p, FIRE.y + 1.1 * fs + p * (5.2 + fs * 2), FIRE.z + puff[i * 3 + 2] * 0.4 + p * 0.5); }
      smoke.setMatrixAt(i, M.compose(v2, Q.setFromAxisAngle(UP, i + t * 0.2), S1.setScalar(Math.max(s, 1e-4))));
    }
    smoke.instanceMatrix.needsUpdate = true;

    /* embers, the cheer's spark burst, fireflies */
    if (!cold) for (let i = 0; i < NEMBER; i++) {
      const o4 = i * 4, p = (ember[o4] + t * ember[o4 + 3]) % 1;
      fx.sparks.add(FIRE.x + ember[o4 + 1] * (0.5 + p * 1.3) + sin(t * 2 + i) * 0.12 + WIND * p * p * 1.3, FIRE.y + 0.5 + p * 4 * fs, FIRE.z + ember[o4 + 2] * (0.5 + p), 0.1, 1, 0.76, 0.4, (1 - p) * 0.95);
    }
    if (tau >= 0 && tau < 1.6) {
      const e = still ? 0.35 : tau / 1.6;
      for (let i = 0; i < NBURST; i++) {
        const o4 = i * 4, sp = burst[o4 + 3] * 3.4 * e;
        fx.sparks.add(burstAt.x + burst[o4] * sp, burstAt.y + burst[o4 + 1] * sp * 1.1 - e * e * 3.6, burstAt.z + burst[o4 + 2] * sp, 0.15, 1, i % 3 ? 0.78 : 0.95, i % 3 ? 0.3 : 0.75, Math.pow(1 - e, 1.2));
      }
    }
    if (V.fireflies > 0.02) for (let i = 0; i < NFLY; i++) {
      const o5 = i * 5, ph = fly[o5 + 3], s = fly[o5 + 4], blink = Math.max(0, sin(t * 1.6 * s + ph * 3));
      fx.sparks.add(fly[o5] + sin(t * s + ph) * 0.8, fly[o5 + 1] + sin(t * s * 1.3 + ph * 2) * 0.35, fly[o5 + 2] + Math.cos(t * s * 0.8 + ph) * 0.8, 0.11, 0.8, 1, 0.4, blink * blink * V.fireflies);
    }
    /* foam under the waterfall, steam over the mug */
    const day = 0.4 + 0.6 * (1 - dark);
    for (let i = 0; i < NFOAM; i++) {
      const o3 = i * 3, p = (foam[o3] + t * 0.9) % 1;
      fx.flakes.add(V.fall[0] + foam[o3 + 1] * 1.3, V.fall[1] + 0.12 + sin(Math.PI * p) * 0.55, V.fall[2] + foam[o3 + 2] * 1.3 + 0.2, 0.17, day, day, day, 0.75 * (1 - p));
    }
    if (V.steam > 0.02) for (let i = 0; i < NSTEAM; i++) {
      const p = (i / NSTEAM + t * 0.35) % 1;
      fx.flakes.add(MUG.x + sin(t * 1.3 + i * 2) * 0.05 * p, MUG.y + 0.04 + p * 0.62, MUG.z, 0.1 + p * 0.14, day, day, day, 0.5 * (1 - p) * V.steam);
    }
  }

  function cheer() { burstAt.copy(hikerPos); burstAt.y += 1.9 * hiker.scale; }
  return { root, update, setTier, setSeason, setGoal, cheer, anchors, fitBuf, fitPoints, hikerPos, hiker, lights: [fireL, lampL, winL, meL], FIRE, SUMMIT };
}
