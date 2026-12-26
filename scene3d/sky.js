// scene3d/sky.js: everything above the ground and in the air. The sky dome with sun, moon and stars,
// the light of each hour and season, drifting clouds, and the small shaders for glows and particles.
import * as THREE from '../vendor/three/three.module.min.js';
import { clamp, lerp, sstep, Builder, ico } from './terrain.js';

const C = hex => new THREE.Color(hex);
const RAD = Math.PI / 180;

/* Sunrise and sunset by month, clock time at mid northern latitudes (daylight saving included).
   The device does not tell us where it is; this keeps a December evening dark and a June evening light. */
const DAYLIGHT = [[7.3, 16.9], [6.8, 17.5], [7.0, 19.0], [6.2, 19.6], [5.6, 20.1], [5.3, 20.5], [5.5, 20.4], [6.0, 19.8], [6.5, 19.0], [7.1, 18.1], [6.7, 16.6], [7.2, 16.4]];
const SEASON_MONTH = { winter: 0, spring: 3, summer: 6, autumn: 9 };
export const seasonOfMonth = m => (m === 11 || m < 2 ? 'winter' : m < 5 ? 'spring' : m < 8 ? 'summer' : 'autumn');
export const daylight = (month, seasonOverride) => DAYLIGHT[seasonOverride ? SEASON_MONTH[seasonOverride] : month] || DAYLIGHT[6];

/* The look of each moment: sky top, horizon, light colour, light power, ambient, horizon band. Times are relative to sunrise and sunset. */
const LOOKS = {
  midnight: ['#0d1230', '#2b2a50', '#93a4ff', 1.0, 0.62, 0],
  night: ['#141a3d', '#4a3a60', '#93a4ff', 0.95, 0.6, 0],
  blueAm: ['#27336b', '#8a5f86', '#a9a6f2', 1.05, 0.72, 0.3],
  dawn: ['#5a6fa8', '#ffb27a', '#ffc08a', 2.4, 1.1, 0.55],
  day: ['#4f9bdc', '#c6e0ee', '#fff0d6', 3.0, 1.42, 0],
  day2: ['#4c96d8', '#d2e3e6', '#fff0d6', 3.1, 1.42, 0],
  golden: ['#8a5a80', '#ff9d5c', '#ffa964', 3.1, 1.15, 0.45],
  dusk: ['#3a2c5c', '#e0665a', '#ff8a6a', 1.5, 0.85, 0.6],
  bluePm: ['#1f2450', '#7a4a70', '#a3a0f0', 1.0, 0.68, 0.25],
};
for (const k in LOOKS) { const L = LOOKS[k]; LOOKS[k] = { top: C(L[0]), hor: C(L[1]), light: C(L[2]), power: L[3], amb: L[4], band: L[5] }; }
const BAND = C('#ff8a50');
const keyframes = (sr, ss) => [
  [0, LOOKS.midnight], [sr - 1.5, LOOKS.night], [sr - 0.55, LOOKS.blueAm], [sr + 0.3, LOOKS.dawn], [sr + 2.4, LOOKS.day],
  [ss - 3.0, LOOKS.day2], [ss - 1.1, LOOKS.golden], [ss + 0.35, LOOKS.dusk], [ss + 1.0, LOOKS.bluePm], [ss + 1.8, LOOKS.night], [24, LOOKS.midnight],
];

/* Fills `out` with the sky and light for an hour of the day (0 to 24). No allocations. */
export function newSkyState() {
  return { top: C(0), hor: C(0), light: C(0), band: C(0), power: 1, amb: 1, dark: 0, stars: 0, day: 1, high: 0, key: new THREE.Vector3(), sunAz: 0, sunEl: 0, moonAz: 0, moonEl: 0, moon: 0, sun: 1 };
}
let kfCache = null, kfSr = -1, kfSs = -1;
export function skyAt(hour, sr, ss, band, out) {              // band: how high a disc can stand and still be seen whole, in picture degrees
  if (sr !== kfSr || ss !== kfSs) { kfCache = keyframes(sr, ss); kfSr = sr; kfSs = ss; }
  const KF = kfCache, h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < KF.length - 2 && KF[i + 1][0] <= h) i++;
  const a = KF[i][1], b = KF[i + 1][1], t = clamp((h - KF[i][0]) / (KF[i + 1][0] - KF[i][0]));
  out.top.copy(a.top).lerp(b.top, t); out.hor.copy(a.hor).lerp(b.hor, t); out.light.copy(a.light).lerp(b.light, t);
  out.power = lerp(a.power, b.power, t); out.amb = lerp(a.amb, b.amb, t);
  out.band.copy(BAND).multiplyScalar(lerp(a.band, b.band, t));
  out.dark = clamp(1 - out.amb / 1.3 + 0.1);
  out.stars = clamp((out.dark - 0.3) * 2.2);
  /* Where the sun and the moon stand on the painted sky. The sun rises on the left and sets on the right; around midday it
     is above the picture, so it never sits behind the summit. The moon keeps to the left of the summit all night. */
  const p = (h - sr) / (ss - sr), night = 24 - ss + sr, pn = (((h - ss) % 24) + 24) % 24 / night;
  const below = h < sr ? sr - h : h > ss ? h - ss : 0, high = Math.sin(Math.PI * clamp(p));
  out.day = h > sr && h < ss ? 1 : 0;
  out.high = out.day * high;
  out.sunAz = lerp(-24, 24, clamp(p, -0.1, 1.1)) * RAD;
  out.sunEl = (1.6 + (band + 11) * high - below * 13) * RAD;
  out.sun = sstep(-9, -1, out.sunEl / RAD);
  out.moonAz = lerp(-21, -8, pn) * RAD;
  out.moonEl = (band * (0.6 + 0.4 * Math.sin(Math.PI * pn)) - 14 * (1 - sstep(0.02, 0.12, pn)) - 14 * sstep(0.9, 0.99, pn)) * RAD;
  out.moon = out.day ? 0 : sstep(0.25, 0.5, out.dark);
  // the key light always comes from the viewer's side so the climb is never in shadow; it swings across at dusk and dawn
  const dayX = -Math.cos(Math.PI * clamp(p)) * 0.95, dayY = Math.max(0.1, Math.sin(Math.PI * clamp(p)) * 0.8);
  const nightX = -Math.cos(Math.PI * pn) * 0.95, nightY = Math.max(0.1, Math.sin(Math.PI * pn) * 0.5);
  const toNight = h < 12 ? 1 - sstep(sr - 0.35, sr + 0.35, h) : sstep(ss - 0.35, ss + 0.35, h);
  out.key.set(lerp(dayX, nightX, toNight) * 42, 20 + lerp(dayY, nightY, toNight) * 28, 26);
  return out;
}

/* ---------- sky dome ----------
   Drawn at the far plane behind everything. Wide banners use a long lens, which would show only a sliver of sky,
   so the sky is painted in "picture angles": real angles from the view axis times uK, as a normal lens would see them. */
export function buildSky(env) {
  const uniforms = {
    uTime: env.time, uTop: { value: C(0) }, uHor: { value: C(0) }, uBand: { value: C(0) },
    uAz: { value: 0 }, uK: { value: new THREE.Vector2(1, 1) }, uSpan: { value: 0.55 },             // uSpan: sine of the height at which the top colour is reached
    uSun: { value: new THREE.Vector3() }, uSunCol: { value: C(0) }, uSunGlow: { value: 1 },       // x: azimuth from the view axis, y: elevation, z: strength (picture angles)
    uSunDisc: { value: 1 },                                                                       // 0 while the top of the picture would cut the disc: it is drawn whole or not at all
    uMoon: { value: new THREE.Vector3() }, uMoonCol: { value: C('#e8ecff') }, uStars: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, depthWrite: false, side: THREE.BackSide, fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uHor, uBand, uSun, uSunCol, uMoon, uMoonCol;
      uniform vec2 uK;
      uniform float uTime, uAz, uSpan, uSunGlow, uSunDisc, uStars;
      varying vec3 vDir;
      const float PI = 3.14159265;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float el = asin(clamp(d.y, -1.0, 1.0)) * uK.y;
        float az = (mod(atan(d.x, -d.z) - uAz + PI, 2.0 * PI) - PI) * uK.x;
        float up = sin(clamp(el, -1.5, 1.5));
        vec3 c = mix(uHor, uTop, smoothstep(-0.05, uSpan, up));
        // warm band along the horizon on the sun's side
        c += uBand * exp(-abs(el) * 6.5) * exp(-pow(az - uSun.x, 2.0) * 1.1);
        // sun: disc and glow
        vec2 s = vec2(az - uSun.x, el - uSun.y);
        float sd = length(s);
        c += uSunCol * uSun.z * (exp(-7.0 * sd * sd) * 0.35 * uSunGlow + exp(-90.0 * sd * sd) * 0.25 + smoothstep(0.046, 0.039, sd) * uSunDisc);
        // moon: a crescent with a little earthshine, and a halo
        vec2 m = vec2(az - uMoon.x, el - uMoon.y);
        float md = length(m), disc = smoothstep(0.038, 0.033, md), bite = smoothstep(0.035, 0.03, length(m - vec2(0.016, 0.009)));
        c += uMoonCol * uMoon.z * (disc * (1.0 - 0.8 * bite) + exp(-60.0 * md * md) * 0.2 + exp(-6.0 * md * md) * 0.06);
        // stars: one per cell of a grid on the sky, round in screen pixels, each with its own twinkle
        vec2 sp = vec2(az, el) * 24.0, cell = floor(sp);
        float r = hash(cell);
        vec2 px = (fract(sp) - (vec2(hash(cell + 7.3), hash(cell + 31.7)) * 0.8 + 0.1)) / max(fwidth(sp), vec2(1e-5));
        float star = step(0.5, r) * smoothstep(1.7, 0.5, length(px)) * (0.55 + 0.45 * sin(uTime * (1.2 + r * 2.6) + r * 50.0));
        c += uStars * star * (0.35 + 0.65 * fract(r * 7.0)) * smoothstep(0.02, 0.22, up) * (1.0 - disc) * vec3(1.0, 0.96, 0.88);
        c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;                    // breaks up banding in the gradient
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), material);
  mesh.frustumCulled = false; mesh.renderOrder = 50; mesh.matrixAutoUpdate = false;     // after the opaque world, so it only fills what is left
  return { mesh, uniforms };
}

/* ---------- clouds: a handful of low-poly puffs, placed in picture angles like the sun ---------- */
export function buildClouds(rnd, count = 9) {
  const b = new Builder();
  b.add(ico(1, 1), [1, 1, 1], 0, 0, 0, 0, 0, 0, 1.7, 0.72, 1.1).add(ico(1, 1), [0.96, 0.96, 0.96], 1.45, -0.12, 0.25, 0, 0.6, 0, 1.15, 0.55, 0.9)
    .add(ico(1, 1), [0.96, 0.96, 0.96], -1.5, -0.16, -0.1, 0, 1.4, 0, 1.25, 0.5, 0.85).add(ico(1, 1), [1, 1, 1], 0.35, 0.34, -0.25, 0, 2.2, 0, 0.95, 0.58, 0.8);
  // unlit: each facet is shaded once, lighter the more it faces up, and the whole cloud is tinted by the sky every frame
  const geo = b.build(), nor = geo.attributes.normal, col = geo.attributes.color;
  for (let i = 0; i < col.count; i++) { const k = 0.8 + 0.2 * nor.getY(i); col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k); }
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false });
  const mesh = new THREE.InstancedMesh(geo, material, count);
  mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
  const list = [];
  // az: picture angle from the middle of the view; el: share of the visible sky above the horizon
  for (let i = 0; i < count; i++) list.push({ az: lerp(-1.7, 1.7, (i + rnd() * 0.8) / count), el: 0.42 + rnd() * 0.5, size: 0.75 + rnd() * 0.8, speed: 0.0016 + rnd() * 0.0022, turn: rnd() * 0.5 - 0.25 });
  return { mesh, material, list };
}

/* ---------- glows: additive discs that always face the camera (fire, lanterns, lit markers, windows) ---------- */
export function buildGlows(max, env, depthTest) {
  const quad = new THREE.PlaneGeometry(2, 2), g = new THREE.InstancedBufferGeometry();
  g.index = quad.index; g.setAttribute('position', quad.attributes.position);
  const pos = new Float32Array(max * 3), size = new Float32Array(max), col = new Float32Array(max * 3);
  const aPos = new THREE.InstancedBufferAttribute(pos, 3), aSize = new THREE.InstancedBufferAttribute(size, 1), aCol = new THREE.InstancedBufferAttribute(col, 3);
  for (const a of [aPos, aSize, aCol]) a.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aPos', aPos); g.setAttribute('aSize', aSize); g.setAttribute('aCol', aCol);
  g.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    uniforms: { uFogDensity: env.fogDensity, uFogStart: env.fogStart }, transparent: true, depthWrite: false, depthTest, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec3 aPos, aCol; attribute float aSize;
      uniform float uFogDensity, uFogStart;
      varying vec2 vUv; varying vec3 vCol;
      void main() {
        vec4 mv = viewMatrix * vec4(aPos, 1.0);
        float fd = max(0.0, -mv.z - uFogStart) * uFogDensity;                       // dimmed by the same haze as the ground
        vCol = aCol * exp(-fd * fd); vUv = position.xy;
        mv.xy += position.xy * aSize;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vUv; varying vec3 vCol;
      void main() { float a = max(0.0, 1.0 - length(vUv)); gl_FragColor = vec4(vCol * a * a * (0.55 + 0.45 * a), 1.0); }`,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = depthTest ? 60 : 61;
  let n = 0;
  return {
    mesh, max,
    begin() { n = 0; },
    add(x, y, z, s, r, gg, b) { if (n >= max || s <= 0) return; const o = n * 3; pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; size[n] = s; col[o] = r; col[o + 1] = gg; col[o + 2] = b; n++; },
    end() { g.instanceCount = n; aPos.needsUpdate = aSize.needsUpdate = aCol.needsUpdate = true; },
  };
}

/* ---------- point sprites: embers, sparks, fireflies (additive) and foam, steam (plain) ---------- */
export function buildPoints(max, env, additive) {
  const pos = new Float32Array(max * 3), col = new Float32Array(max * 4), size = new Float32Array(max);
  const g = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(pos, 3), aCol = new THREE.BufferAttribute(col, 4), aSize = new THREE.BufferAttribute(size, 1);
  for (const a of [aPos, aCol, aSize]) a.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', aPos); g.setAttribute('aCol', aCol); g.setAttribute('aSize', aSize);
  g.setDrawRange(0, 0);
  const material = new THREE.ShaderMaterial({
    uniforms: { uPx: env.px, uMinPx: env.minPx, uFogDensity: env.fogDensity, uFogStart: env.fogStart }, transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: /* glsl */`
      attribute vec4 aCol; attribute float aSize;
      uniform float uPx, uMinPx, uFogDensity, uFogStart;
      varying vec4 vCol;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = max(uMinPx, aSize * uPx / max(0.1, -mv.z));
        float fd = max(0.0, -mv.z - uFogStart) * uFogDensity;
        vCol = aCol; vCol.a *= exp(-fd * fd);
      }`,
    fragmentShader: /* glsl */`
      varying vec4 vCol;
      void main() { float a = smoothstep(0.5, 0.12, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(vCol.rgb, vCol.a * a); }`,
  });
  const mesh = new THREE.Points(g, material);
  mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = additive ? 63 : 62;
  let n = 0;
  return {
    mesh, max,
    begin() { n = 0; },
    add(x, y, z, s, r, gg, b, a) { if (n >= max || a <= 0) return; const o = n * 3, k = n * 4; pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; col[k] = r; col[k + 1] = gg; col[k + 2] = b; col[k + 3] = a; size[n] = s; n++; },
    end() { g.setDrawRange(0, n); aPos.needsUpdate = aCol.needsUpdate = aSize.needsUpdate = true; },
  };
}

/* ---------- snowfall: the flakes fall inside a box that follows the view; all motion is in the shader ---------- */
export function buildSnow(count, env, rnd) {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count);
  for (let i = 0; i < count; i++) { pos[i * 3] = rnd(); pos[i * 3 + 1] = rnd(); pos[i * 3 + 2] = rnd(); seed[i] = rnd(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const uniforms = { uTime: env.time, uPx: env.px, uMinPx: env.minPx, uCenter: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(60, 30, 50) }, uColor: { value: C('#ffffff') }, uAmount: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      attribute float aSeed;
      uniform float uTime, uPx, uMinPx, uAmount;
      uniform vec3 uCenter, uBox;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y = fract(p.y - uTime * (0.028 + 0.026 * aSeed));
        p.x = fract(p.x + sin(uTime * 0.35 + aSeed * 40.0) * 0.012 + uTime * 0.003);
        vec4 mv = viewMatrix * vec4(uCenter + (p - 0.5) * uBox, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = max(uMinPx * (0.9 + aSeed * 0.5), (0.07 + 0.06 * aSeed) * uPx / max(0.1, -mv.z));
        vA = (0.55 + 0.45 * aSeed) * smoothstep(0.0, 0.08, p.y) * smoothstep(1.0, 0.9, p.y) * step(aSeed, uAmount);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; varying float vA;
      void main() { gl_FragColor = vec4(uColor, vA * smoothstep(0.5, 0.2, length(gl_PointCoord - 0.5))); }`,
  });
  const mesh = new THREE.Points(g, material);
  mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.renderOrder = 62; mesh.visible = false;
  return { mesh, uniforms };
}
