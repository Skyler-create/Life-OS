// scene3d/basecamp.js: the entry of the 3D basecamp. The contract is scene3d/README.md: supported(), mount(host, opts) and
// the object mount() resolves to. This file owns the renderer, the camera, the frame loop and the mapping from the app's
// state to what the world shows; terrain.js, sky.js and camp.js build the world, tags.js is the DOM layer of the full view.
// One thing here is not in the README: mount(host, {debug: true}) adds camp.debug, a seam for preview/scene-shot.mjs.
import * as THREE from '../vendor/three/three.module.min.js';
import { createLand, buildTerrain, buildWater, buildRidges, buildPlants, rng, clamp, lerp, sstep } from './terrain.js';
import { newSkyState, skyAt, daylight, seasonOfMonth, buildSky, buildClouds, buildGlows, buildPoints, buildSnow } from './sky.js';
import { buildCamp, ENERGY, KEEP_OUT } from './camp.js';
import { CSS, createTags } from './tags.js';

/* three.js announces a lost and a restored context with console.log. Both are expected here and handled below, so those two
   lines are dropped. Everything else three.js has to say still reaches the console. */
THREE.setConsoleFunction((type, message, ...rest) => { if (!/Context (Lost|Restored)/.test(message)) console[type](message, ...rest); });

/* Haze that begins at a distance. Wide banners are drawn through a long lens from far back, where plain fog would swallow the
   whole stage. This module has its own copy of three.js, so its linear fog (THREE.Fog) is redefined: `near` is where the haze
   begins, `far` is its density, and the falloff is the exponential-squared one. If a newer three.js words the chunk
   differently, FOG_START stays false and the code below falls back to plain FogExp2 with a thinned density. */
const FOG_LINEAR = 'smoothstep( fogNear, fogFar, vFogDepth )';
const FOG_START = THREE.ShaderChunk.fog_fragment.includes(FOG_LINEAR);
if (FOG_START) THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(FOG_LINEAR, '1.0 - exp( - pow( max( 0.0, vFogDepth - fogNear ) * fogFar, 2.0 ) )');

const DEG = Math.PI / 180;
const TAN_V = Math.tan(19 * DEG);            // the concept's lens: 38 degrees upright
const TAN_H = Math.tan(35 * DEG);            // never wider than 70 degrees across: wide banners get a longer lens instead
const D_REF = 46;                            // camera distance the haze was tuned at
const STILL_T = 1.3;                         // the moment a reduced-motion frame shows
const STREAK_STEPS = [1, 3, 7, 14, 30];      // days at which the fire steps up
const EMPTY = Object.freeze({});
const TAGS = ['score', 'streak', 'credits', 'you', 'cantmiss', 'emails'];
const STAGE = new THREE.Vector3(0, 7, -7);   // the middle of what the picture is about

/* ---------- reading values the app sends: nothing in here may throw ---------- */
/* one property of the state; a getter that throws reads as unknown */
const get = (o, k) => { try { return o[k]; } catch (e) { return undefined; } };
/* a finite or infinite number, also from a numeric string; undefined for everything else (unknown) */
function num(v) {
  if (typeof v === 'string') { if (v.trim() === '') return undefined; v = Number(v); }
  else if (typeof v === 'bigint') v = Number(v);
  return typeof v === 'number' && v === v ? v : undefined;
}
const int = (v, lo, hi) => { v = num(v); return v === undefined ? undefined : Math.round(clamp(v, lo, hi)); };
const lim = (v, lo, hi) => { v = num(v); return v === undefined ? undefined : clamp(v, lo, hi); };
function ms(v) {
  if (v !== null && typeof v === 'object') { try { v = typeof v.getTime === 'function' ? v.getTime() : undefined; } catch (e) { v = undefined; } }
  v = num(v);
  return v !== undefined && Math.abs(v) <= 8.64e15 ? v : undefined;
}
function text(v, max) {
  if (typeof v === 'number' && isFinite(v)) v = String(v);
  if (typeof v !== 'string') return '';
  v = v.replace(/\s+/g, ' ').trim();
  return v.length > max ? v.slice(0, max - 1).trimEnd() + '…' : v;
}

/* ---------- supported(): asked once, on a throwaway canvas ---------- */
let glOK = null;
export function supported() {
  if (glOK === null) {
    try {
      const g = document.createElement('canvas').getContext('webgl2'), x = g && g.getExtension('WEBGL_lose_context');
      glOK = !!g; if (x) x.loseContext();                                        // the context is given back at once
    } catch (e) { glOK = false; }
  }
  return glOK;
}

let mounted = 0;                             // live instances share the one <style id="b3d-css">

export function mount(host, opts) {
  return new Promise((resolve, reject) => {
    let camp = null;
    try {
      if (!host || host.nodeType !== 1 || !supported()) throw new Error('basecamp: WebGL2 is not available');
      camp = create(host, opts !== null && typeof opts === 'object' ? opts : EMPTY);
    } catch (e) { reject(e); return; }
    camp.start().then(() => resolve(camp.api), e => { camp.api.destroy(); reject(e); });
  });
}

function create(host, opts) {
  const reduced = !!opts.reducedMotion, debug = !!opts.debug;
  const onLost = typeof opts.onLost === 'function' ? opts.onLost : null;
  let mode = opts.mode === 'full' ? 'full' : 'hero';
  let running = true, onScreen = false, dead = false, lost = false, started = false;
  let raf = 0, again = 0, lastTs = 0, frames = 0, time = 0, needsFrame = true, drawnIn = null, cheers = 0, lostTimer = 0, restores = 0, gone = false;
  let W = 0, H = 0, dpr = 1, shadowSize = 0, maxCalls = 0, maxTris = 0, builtMs = 0, warmMs = 0, firstMs = 0;
  const ins = { top: 0, right: 0, bottom: 0, left: 0 };
  const setIns = v => { for (const k in ins) { const n = v !== null && typeof v === 'object' ? num(get(v, k)) : undefined; ins[k] = n === undefined ? 0 : clamp(n, 0, 1e5); } };
  setIns(opts.insets);

  /* ---------- DOM: one child of the host, one style element in the head ---------- */
  let style = document.getElementById('b3d-css');
  if (!style) { style = document.createElement('style'); style.id = 'b3d-css'; style.textContent = CSS; document.head.appendChild(style); }
  mounted++;
  const root = document.createElement('div'), canvas = document.createElement('canvas');
  root.className = 'b3d-root'; root.setAttribute('role', mode === 'full' ? 'group' : 'img'); root.setAttribute('aria-label', 'Mountain basecamp');
  canvas.setAttribute('aria-hidden', 'true');
  root.appendChild(canvas); host.appendChild(root);

  /* ---------- renderer ---------- */
  let renderer = null, gl = null;
  try {
    // the context is asked for here, not by three.js, so that a refusal is silent
    gl = canvas.getContext('webgl2', { alpha: false, antialias: true, depth: true, stencil: false, powerPreference: 'low-power', premultipliedAlpha: true, preserveDrawingBuffer: false });
    if (!gl) throw new Error('basecamp: no WebGL2 context');
    renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  } catch (e) { unmountDom(); throw e; }
  renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
  function unmountDom() {
    root.remove();
    if (--mounted <= 0) { mounted = 0; const st = document.getElementById('b3d-css'); if (st) st.remove(); }
  }

  /* ---------- the world ---------- */
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 1, 1, 4600);
  const env = {                                   // uniforms shared by the hand-written shaders
    time: { value: STILL_T }, fogColor: { value: new THREE.Color('#885544') }, fogDensity: { value: 0.008 }, fogStart: { value: 0 },
    px: { value: 600 }, minPx: { value: 1.5 },
  };
  scene.fog = FOG_START ? new THREE.Fog(0x885544, 0, 0.008) : new THREE.FogExp2(0x885544, 0.008);
  scene.fog.color = env.fogColor.value;
  const mats = {
    ground: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }),
    flat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
    flatDouble: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
    ridge: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }),
  };
  const sun = new THREE.DirectionalLight('#ffffff', 3), hemi = new THREE.HemisphereLight('#ffffff', '#6b4a35', 1);
  sun.castShadow = true; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -22, near: 8, far: 130 });
  sun.target.position.set(0, 3, -5);
  scene.add(sun, sun.target, hemi);

  let land, terrain, water, ridges, plants, camp, sky, clouds, snow, fx, tags = null;
  const sk = newSkyState();
  /* Building takes about as long as ten frames, most of it the ground. It stops twice to let the page scroll and answer taps. */
  async function buildWorld(breath) {
    const rnd = rng(20261226);
    land = createLand();
    terrain = buildTerrain(land, mats.ground);
    await breath();
    water = buildWater(land, env);
    ridges = buildRidges(rnd, mats.ridge);
    for (const L of ridges.layers) {
      // far ridges take a fixed share of the horizon's colour instead of fog by distance, so they never vanish through a long lens
      const u = L.hazeU = { value: L.haze };
      L.material.onBeforeCompile = sh => {
        sh.uniforms.uHaze = u;
        sh.fragmentShader = sh.fragmentShader.replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\nuniform float uHaze;')
          .replace('#include <fog_fragment>', 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, uHaze );');
      };
    }
    plants = buildPlants(land, rnd, mats.flat, KEEP_OUT);
    await breath();
    camp = buildCamp(land, env, rnd, mats, plants);
    sky = buildSky(env);
    clouds = buildClouds(rnd, 9);
    snow = buildSnow(520, env, rnd);
    fx = { glow: buildGlows(96, env, false), glowD: buildGlows(64, env, true), sparks: buildPoints(160, env, true), flakes: buildPoints(40, env, false) };
    V.fall = water.fall;
    scene.add(...terrain.meshes, water.mesh, ...ridges.layers.map(L => L.mesh), ...plants.meshes, camp.root, sky.mesh, clouds.mesh, snow.mesh,
      fx.glow.mesh, fx.glowD.mesh, fx.sparks.mesh, fx.flakes.mesh);
  }

  /* ---------- state: T is what the app last said (undefined = never known), V is what is drawn (eased) ---------- */
  const T = {
    now0: 0, hour0: 12, perf0: 0, month: 6, seasonSaid: undefined,
    score: undefined, goal: 70, streak: undefined, shields: undefined, credits: undefined, sleep: undefined, session: undefined,
    done: undefined, tier: undefined, trophies: undefined, cantMiss: undefined, overdue: undefined, emails: undefined,
    load: undefined, coffee: undefined, onBreak: undefined, detail: EMPTY, updates: 0,
  };
  const V = {
    time: STILL_T, dt: 0, still: reduced, snap: true, hour: 12, dark: 0, fogColor: env.fogColor.value, fall: null,
    score: 0, scoreKnown: false, reached: 0, beacon: 0, flame: 0.95, fireLevel: 2, lamps: [0.85, 0.85, 0.85, 0.85, 0.85, 0.85], haze: 0.0075,
    tier: 0, shields: -1, notes: 0, red: 0, mail: 0, trophies: 0, hammock: false, session: false, energy: ENERGY.NONE,
    storm: 0, steam: 0, birds: 0, fireflies: 0, cheerAt: -99, wpp: 0.05, mark: 1,
  };
  let season = '', seasonDrawn = '', tierDrawn = -1, goalDrawn = -1, hourDrawn = -99, stateDirty = true;
  {
    const d = new Date();
    T.now0 = d.getTime(); T.hour0 = d.getHours() + d.getMinutes() / 60; T.perf0 = performance.now(); T.month = d.getMonth();
    season = seasonOfMonth(T.month);
  }
  const hourNow = () => (T.hour0 + (performance.now() - T.perf0) / 3.6e6) % 24;
  const levelOf = days => { let level = 0; for (let i = 0; i < STREAK_STEPS.length; i++) if (days >= STREAK_STEPS[i]) level++; return level; };
  const flameOf = days => { const level = levelOf(days); return level ? 0.45 + 0.19 * level + 0.3 * clamp(Math.log(1 + days) / Math.log(61)) : 0; };

  function update(state) {
    if (dead) return;
    const s = state !== null && typeof state === 'object' ? state : EMPTY;
    // the clock: `now` anchors it, the device clock carries it on between updates
    let now = ms(get(s, 'now')); if (now === undefined) now = Date.now();
    const d = new Date(now);
    T.now0 = now; T.hour0 = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; T.perf0 = performance.now(); T.month = d.getMonth();
    const said = get(s, 'season');
    if (said === 'winter' || said === 'spring' || said === 'summer' || said === 'autumn') T.seasonSaid = said;
    const was = season; season = T.seasonSaid || seasonOfMonth(T.month);
    if (season !== was) stateDirty = true;
    let dh = Math.abs(T.hour0 - hourDrawn); if (dh > 12) dh = 24 - dh;
    if (dh > 1 / 120) stateDirty = true;

    // numbers: unknown (null, missing, not a number) keeps what was known; everything else is clamped to what can be shown
    put('score', lim(get(s, 'score'), 0, 100));
    put('goal', int(get(s, 'goal'), 5, 100));
    put('streak', int(get(s, 'streak'), 0, 99999));
    put('shields', int(get(s, 'shields'), 0, 3));
    put('credits', lim(get(s, 'credits'), -99999, 99999));
    put('sleep', lim(get(s, 'sleepHours'), 0, 24));
    put('tier', int(get(s, 'campTier'), 0, 4));
    put('trophies', int(get(s, 'trophies'), 0, 99999));
    put('cantMiss', int(get(s, 'cantMiss'), 0, 99999));
    put('overdue', int(get(s, 'overdue'), 0, 99999));
    put('emails', int(get(s, 'emails'), 0, 99999));
    put('coffee', lim(get(s, 'coffeeMg'), 0, 1e6));
    const load = get(s, 'load'), onBreak = get(s, 'onBreak');
    if (load === 'ok' || load === 'tight' || load === 'over') put('load', load);
    if (typeof onBreak === 'boolean') put('onBreak', onBreak);
    // the session: missing is unknown (keep), null is resting, an object is a climb
    const q = get(s, 'session');
    if (q === null) put('session', null);
    else if (q !== null && typeof q === 'object') {
      const energy = get(q, 'energy'), e = typeof energy === 'string' ? energy.toUpperCase() : '';
      const next = { energy: e === 'DEEP' || e === 'FOCUS' || e === 'LIGHT' ? e : '', label: text(get(q, 'label'), 80), startedAt: ms(get(q, 'startedAt')) };
      const old = T.session;
      if (!old || old.energy !== next.energy || old.label !== next.label || old.startedAt !== next.startedAt) { T.session = next; stateDirty = true; }
    }
    const lines = get(s, 'detail');
    if (lines !== null && typeof lines === 'object') {
      const next = {}; let same = T.detail !== EMPTY;
      for (const k of TAGS) { next[k] = text(get(lines, k), 120); if (next[k] !== T.detail[k]) same = false; }
      if (!same) { T.detail = next; stateDirty = true; }
    }
    // a task got done since the last update: the hiker cheers. Never on the first count we hear of
    const done = int(get(s, 'doneToday'), 0, 1e9);
    if (done !== undefined) {
      if (T.done !== undefined && done > T.done) { cheers++; if (!reduced && started) { V.cheerAt = time; camp.cheer(); stateDirty = true; } }
      T.done = done;
    }
    if (T.updates++ === 0) V.snap = true;
    if (stateDirty) { if (tags) tags.sync(T); label(); }
    // the host may sit in a new parent now: the canvas must not be seen empty or stale there
    if (host.parentNode !== drawnIn) { measure(); drawNow(); }
    else if (stateDirty) refresh();
  }
  function put(k, v) { if (v !== undefined && T[k] !== v) { T[k] = v; stateDirty = true; } }

  /* one sentence for screen readers */
  function label() {
    const h = hourNow(), parts = [];
    const when = h < 5 || h >= 22 ? 'night' : h < 8 ? 'early morning' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 20 ? 'evening' : 'late evening';
    if (T.score !== undefined) parts.push(T.score >= 100 ? 'the summit is reached' : `the trail is lit to ${Math.round(T.score)} of 100, the camp to reach is at ${T.goal}`);
    if (T.streak !== undefined) parts.push(T.streak > 0 ? `the campfire burns for a ${T.streak} day streak` : 'the campfire is out');
    if (T.credits !== undefined) parts.push(T.credits >= 1 ? `the lanterns show ${Math.floor(T.credits)} minutes of credits` : 'the lanterns are out');
    if (T.session) parts.push('the hiker is climbing' + (T.session.label ? ': ' + T.session.label : ''));
    else if (T.session === null) parts.push(T.onBreak ? 'the hiker rests in the hammock' : 'the hiker rests by the fire');
    root.setAttribute('aria-label', `Mountain basecamp on a ${season} ${when}` + (parts.length ? ': ' + parts.join(', ') : '') + '.');
  }

  /* ---------- season, tier and goal: applied when they change ---------- */
  let sunrise = 6, sunset = 20;
  function applyWorld() {
    if (season !== seasonDrawn) {
      seasonDrawn = season;
      terrain.repaint(season); ridges.repaint(season); plants.setSeason(season); camp.setSeason(season);
      snow.mesh.visible = season === 'winter';
      water.uniforms.uIce.value = season === 'winter' ? 1 : 0;
    }
    const dl = daylight(T.month, T.seasonSaid); sunrise = dl[0]; sunset = dl[1];
    const tier = T.tier === undefined ? 0 : T.tier;
    if (tier !== tierDrawn) { tierDrawn = tier; camp.setTier(tier); }
    if (T.goal !== goalDrawn) { goalDrawn = T.goal; camp.setGoal(T.goal / 100); }
  }

  /* ---------- eases V towards T; `snap` jumps ---------- */
  const to = (key, target, k) => { V[key] += (target - V[key]) * k; };
  function ease(dt, snap) {
    const k = snap ? 1 : 1 - Math.exp(-dt * 4), slow = snap ? 1 : 1 - Math.exp(-dt * 1.6);
    let dh = ((hourNow() - V.hour + 36) % 24) - 12;
    V.hour = (V.hour + dh * (snap ? 1 : 1 - Math.exp(-dt * 2.2)) + 24) % 24;
    V.scoreKnown = T.score !== undefined;
    if (V.scoreKnown) to('score', T.score, k);
    to('reached', V.scoreKnown && T.score >= T.goal ? 1 : 0, k);
    to('beacon', V.scoreKnown && T.score >= 100 ? 1 : 0, k);
    // unknown streak and credits look like a quiet, lived-in camp: a modest fire, every lantern lit
    if (T.streak === undefined) { to('flame', 0.95, k); V.fireLevel = 2; }
    else { to('flame', flameOf(T.streak), k); V.fireLevel = levelOf(T.streak); }
    for (let i = 0; i < 6; i++) V.lamps[i] += ((T.credits === undefined ? 0.85 : clamp((T.credits - i * 10) / 10)) - V.lamps[i]) * k;
    // haze by sleep: 8 hours or more is clear, 4 is thick. Unknown reads as an ordinary night
    to('haze', lerp(0.0045, 0.0185, Math.pow(clamp((8 - (T.sleep === undefined ? 7 : T.sleep)) / 4.5), 1.3)), slow);
    V.tier = tierDrawn < 0 ? 0 : tierDrawn;
    V.shields = T.shields === undefined ? -1 : T.shields;
    V.notes = T.cantMiss === undefined ? 0 : Math.min(6, T.cantMiss);
    V.red = T.overdue > 0 && V.notes > 0 ? 1 : 0;
    to('mail', T.emails > 0 ? 1 : 0, k);
    V.trophies = T.trophies === undefined ? 0 : Math.min(12, T.trophies);
    V.hammock = T.onBreak === true;
    V.session = !!T.session;
    V.energy = T.session && ENERGY[T.session.energy] || ENERGY.NONE;
    to('storm', T.load === 'over' ? 1 : 0, slow);
    to('steam', T.coffee > 0 ? 1 : 0, k);
  }

  /* ---------- camera ----------
     The camera is fitted, not aimed. Its direction comes from an angle round the stage and a pitch; its position is then
     solved so that every point camp.fitPoints() lists (camp, summit, hiker) lies inside the part of the host the app left
     uncovered. That is exact for any host shape, any insets and any orbit angle. */
  const R = new THREE.Vector3(), U = new THREE.Vector3(), F = new THREE.Vector3(), B = new THREE.Vector3(), basisM = new THREE.Matrix4();
  const fitPos = new THREE.Vector3(), want = new THREE.Vector3(), tmp = new THREE.Vector3();
  const view = {
    ty: TAN_V, tx: TAN_V, K: 1, xl: -1, xr: 1, yb: -1, yt: 1, fx0: 0, fy0: 0, fx1: 1, fy1: 1,       // lens, free rectangle (tangents and CSS px)
    az: 0, azNow: 0, azTo: 0, tilt: 0, tiltTo: 0, zoom: 1, zoomTo: 1, pitch: 0.08, pitch0: 0.08, eye: 10,
    from: new THREE.Vector3(), blend: 1, sel: null, selDrawn: null, dist: D_REF, refit: true,
  };
  function layout() {
    const aspect = W / H;
    view.ty = Math.min(TAN_V, TAN_H / aspect); view.tx = view.ty * aspect; view.K = TAN_V / view.ty;
    // the free rectangle: never less than a quarter of the host, whatever the insets say
    let l = Math.min(ins.left, W), r = Math.min(ins.right, W), t = Math.min(ins.top, H), b = Math.min(ins.bottom, H);
    if (l + r > W * 0.75) { const k = W * 0.75 / (l + r); l *= k; r *= k; }
    if (t + b > H * 0.75) { const k = H * 0.75 / (t + b); t *= k; b *= k; }
    view.fx0 = l; view.fy0 = t; view.fx1 = W - r; view.fy1 = H - b;
    const fw = W - l - r, fh = H - t - b, pad = clamp(Math.min(fw, fh) * 0.045, 3, 16);
    view.xl = view.tx * (2 * (l + pad) / W - 1); view.xr = view.tx * (1 - 2 * (r + pad) / W);
    view.yb = view.ty * (2 * (b + pad) / H - 1); view.yt = view.ty * (1 - 2 * (t + pad) / H);
    // how high the eye is: about half way up the mountain, so the summit stands against the sky. An upright room has height to
    // spare, so there the eye goes up and looks down into the camp
    view.eye = lerp(13, 9.6, sstep(0.9, 2.2, fw / fh)) + 11 * (1 - sstep(0.45, 0.9, fw / fh));
    camera.fov = 2 * Math.atan(view.ty) / DEG; camera.aspect = aspect; camera.updateProjectionMatrix();
    view.refit = true;                                    // a new shape: the pitch is found afresh, not eased
    env.px.value = H * dpr / (2 * view.ty); env.minPx.value = 1.5 * dpr;
  }
  function aim(dt, snap) {
    const k = snap ? 1 : 1 - Math.exp(-dt * 9);
    view.az += (view.azTo - view.az) * k; view.tilt += (view.tiltTo - view.tilt) * k; view.zoom += (view.zoomTo - view.zoom) * k;
    let az = view.az;
    if (mode !== 'full' && !reduced) az += Math.sin(time * 0.21) * 0.026 + Math.sin(time * 0.13 + 1) * 0.011;       // the hero's idle drift
    view.azNow = az;
    // the pitch that puts the eye at the wanted height: found by a few fitted tries, then kept warm from frame to frame
    for (let i = snap || view.refit ? 6 : 1; i > 0; i--) {
      basis(az, view.pitch0); fit(fitPos);
      view.pitch0 = clamp(view.pitch0 + (view.eye - fitPos.y) / Math.max(30, fitPos.distanceTo(STAGE)) * 0.85, -2 * DEG, 30 * DEG);
    }
    let pitch = view.pitch0 + view.tilt;
    if (mode === 'full') pitch = clamp(pitch, 4 * DEG, 28 * DEG);
    else if (!reduced) pitch += Math.sin(time * 0.17) * 0.004;
    view.pitch = pitch; view.refit = false;
    basis(az, pitch);
    camera.quaternion.setFromRotationMatrix(basisM.makeBasis(R, U, B));
  }
  function basis(az, pitch) {
    const ca = Math.cos(az), sa = Math.sin(az), cp = Math.cos(pitch), sp = Math.sin(pitch);
    R.set(ca, 0, -sa); F.set(-sa * cp, -sp, -ca * cp); U.crossVectors(R, F); B.copy(F).negate();
  }
  /* where the camera must stand to hold every fit point inside the free rectangle (see above) */
  function fit(out) {
    const n = camp.fitPoints(V.tier, V.shields >= 0, V.trophies > 0, V.hammock), p = camp.fitBuf, { xl, xr, yb, yt } = view;
    let mL = Infinity, mR = Infinity, mB = Infinity, mT = Infinity;
    for (let i = 0; i < n; i++) {
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
      const pr = x * R.x + y * R.y + z * R.z, pu = x * U.x + y * U.y + z * U.z, pf = x * F.x + y * F.y + z * F.z;
      mL = Math.min(mL, pr - xl * pf); mR = Math.min(mR, xr * pf - pr); mB = Math.min(mB, pu - yb * pf); mT = Math.min(mT, yt * pf - pu);
    }
    const g = Math.min((mL + mR) / (xr - xl), (mB + mT) / (yt - yb));
    const a = lerp(xr * g - mR, mL + xl * g, 0.5), b = lerp(yt * g - mT, mB + yb * g, 0.6);        // spare room: centred, a little low
    return out.set(0, 0, 0).addScaledVector(R, a).addScaledVector(U, b).addScaledVector(F, g);
  }
  function place(dt, snap) {
    fit(fitPos);
    const a = view.sel && tags ? camp.anchors[view.sel] : null;
    if (a) {
      // a selected tag: its object in the middle of the free rectangle, about eleven metres of world from top to bottom
      const d = 11 / (2 * view.ty) * clamp(H / W, 1, 1.5);
      want.copy(a.p).addScaledVector(F, -d).addScaledVector(R, -(view.xl + view.xr) / 2 * d).addScaledVector(U, -lerp(view.yb, view.yt, 0.42) * d);
      tmp.copy(a.p);
    } else { want.copy(fitPos); tmp.copy(STAGE); }
    want.sub(tmp).multiplyScalar(1 / view.zoom).add(tmp);                                        // zoom towards the subject
    if (view.sel !== view.selDrawn) { view.selDrawn = view.sel; view.from.copy(camera.position); view.blend = snap ? 1 : 0; }
    if (view.blend < 1) {
      view.blend = snap ? 1 : Math.min(1, view.blend + dt / 0.9);
      const e = view.blend * view.blend * (3 - 2 * view.blend);
      want.lerpVectors(view.from, want, e);
    }
    const floor = land.H(want.x, want.z) + 2.5;                                                  // never under ground
    if (want.y < floor) want.y = floor;
    camera.position.copy(want);
    view.dist = tmp.copy(STAGE).sub(want).dot(F);
    V.wpp = 2 * view.ty * Math.max(1, view.dist) / H;
    V.mark = V.wpp / 0.075;
  }

  /* ---------- light, sky and air ---------- */
  const skyCol = new THREE.Color(), deep = new THREE.Color('#2f6f80'), nightDeep = new THREE.Color('#16263f'), white = new THREE.Color('#ffffff');
  const M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion(), E4 = new THREE.Euler(), S4 = new THREE.Vector3(), P4 = new THREE.Vector3();
  let skyAz = 0, skyTop = 12;
  function light() {
    // how much sky the free rectangle shows above the horizon, in picture degrees: the sun and the moon stay inside it
    skyTop = clamp((Math.atan(view.yt) - view.pitch) * view.K / DEG, 5, 22);
    skyAt(V.hour, sunrise, sunset, clamp(skyTop - 4.5, 3, 13), sk);
    V.dark = sk.dark;
    sun.color.copy(sk.light); sun.intensity = sk.power;
    sun.position.copy(sk.key).add(sun.target.position);
    hemi.color.copy(sk.top).lerp(white, 0.45); hemi.groundColor.copy(sk.hor).multiplyScalar(0.6); hemi.intensity = sk.amb;
    env.fogColor.value.copy(sk.hor);
    const night = 1 - sk.day;
    V.birds += ((sk.day && V.storm < 0.5 ? 1 : 0) - V.birds) * (V.snap ? 1 : 0.05);
    V.fireflies += ((night && seasonDrawn !== 'winter' ? sstep(0.4, 0.6, sk.dark) : 0) - V.fireflies) * (V.snap ? 1 : 0.05);
  }
  function air(t) {
    // haze: the same on the stage through any lens (see FOG_START)
    env.fogDensity.value = V.haze;
    if (FOG_START) { scene.fog.near = env.fogStart.value = view.dist - D_REF; scene.fog.far = V.haze; }
    else { env.fogStart.value = 0; scene.fog.density = env.fogDensity.value = V.haze * D_REF / Math.max(8, view.dist); }
    for (let i = 0; i < ridges.layers.length; i++) {
      const L = ridges.layers[i], far = 1 - Math.exp(-Math.pow(V.haze * (D_REF + 60 + L.dist * 0.12), 2));
      L.hazeU.value = 1 - (1 - L.haze) * (1 - far);
      if (L.squash !== view.K) { L.squash = view.K; L.mesh.scale.y = 0.62 / view.K; L.mesh.updateMatrix(); }   // kept below the summit; a long lens would make them tower
    }
    // sky: painted in picture angles, anchored to the direction of the stage so the sun arcs over the free rectangle
    const u = sky.uniforms, K = view.K;
    skyAz = Math.atan2(STAGE.x - camera.position.x, -(STAGE.z - camera.position.z)) + view.azNow;
    u.uTop.value.copy(sk.top); u.uHor.value.copy(sk.hor); u.uBand.value.copy(sk.band); u.uAz.value = skyAz; u.uK.value.set(K, K);
    u.uSpan.value = clamp(Math.sin(skyTop * DEG) * 1.45, 0.2, 0.55);                // the whole gradient inside the sky this picture shows
    // In the hero the sun keeps inside the sides of what the app leaves uncovered: an upright picture is narrower than the sun's
    // path, and the disc would stand half cut at the edge after sunrise and before sunset. (The full view can be turned: there
    // the sun leaves the picture as anything else does.) 0.04 is for the idle drift, 0.055 for half the disc and a little.
    const sunMax = Math.max(0, ((Math.atan(view.xr) - Math.atan(view.xl)) / 2 - 0.04) * K - 0.055), sunAz = mode === 'full' ? sk.sunAz : clamp(sk.sunAz, -sunMax, sunMax);
    u.uSun.value.set(sunAz, sk.sunEl, sk.sun); u.uSunCol.value.copy(sk.light).multiplyScalar(sk.day ? 1 : 0.8); u.uSunGlow.value = sk.day ? 1 - 0.7 * sk.high : 0.35;
    // the disc is whole or not there: it fades out before the top of the picture would cut it (in the hero: the top of what the app
    // leaves uncovered). `room` is how far its middle is below that edge, in picture degrees; the disc is 2.6 across its half
    const sa = skyAz + sunAz / K, se = sk.sunEl / K;
    tmp.set(Math.sin(sa) * Math.cos(se), Math.sin(se), -Math.cos(sa) * Math.cos(se));
    const sy = tmp.dot(U) / Math.max(1e-3, tmp.dot(F)), room = ((mode === 'full' ? view.ty : view.yt) - sy) * K / (1 + sy * sy) / DEG;
    u.uSunDisc.value = sstep(3, 4, room);
    u.uMoon.value.set(sk.moonAz, sk.moonEl, sk.moon); u.uStars.value = sk.stars;
    // clouds drift along the same picture sky
    for (let i = 0; i < clouds.list.length; i++) {
      const c = clouds.list[i], azp = ((c.az + t * c.speed + 1.9) % 3.8 + 3.8) % 3.8 - 1.9, az = skyAz + azp / K, el = c.el * skyTop * DEG / K;
      const edge = sstep(1.9, 1.5, Math.abs(azp)), s = c.size * 15 / K * (0.25 + 0.75 * edge);
      P4.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(820).add(camera.position);
      clouds.mesh.setMatrixAt(i, M4.compose(P4, Q4.setFromEuler(E4.set(0, -az + c.turn, 0)), S4.setScalar(s)));
    }
    clouds.mesh.instanceMatrix.needsUpdate = true;
    clouds.material.color.copy(white).lerp(sk.light, 0.5).multiplyScalar(clamp(sk.amb / 1.5, 0.3, 1)).lerp(sk.hor, 0.25 + 0.3 * sk.dark);
    // water takes its colours from the sky; the lake glints towards the sun or the moon and the fire
    const w = water.uniforms;
    skyCol.copy(sk.hor).lerp(sk.top, 0.55);
    w.uSky.value.copy(skyCol); w.uDeep.value.copy(deep).lerp(nightDeep, sk.dark).multiplyScalar(0.35 + 0.65 * (1 - sk.dark));
    w.uSunDir.value.copy(sk.key).normalize(); w.uSunCol.value.copy(sk.light).multiplyScalar(sk.day ? 0.9 : 0.5);
    w.uFireI.value = V.flame * (0.25 + sk.dark * 0.9);
    // snowfall: a box of flakes that covers the view of the stage
    if (snow.mesh.visible) {
      const s = snow.uniforms, wide = 2 * view.tx * view.dist;
      s.uBox.value.set(Math.max(60, wide * 1.15), 34, Math.max(60, wide * 0.5));
      s.uCenter.value.copy(STAGE).addScaledVector(B, 6); s.uCenter.value.y = 12;
      s.uColor.value.copy(white).multiplyScalar(0.45 + 0.55 * (1 - sk.dark));
    }
  }

  /* ---------- size ---------- */
  function measure() {
    const w = root.clientWidth, h = root.clientHeight;
    let r = Math.min(window.devicePixelRatio || 1, 2);
    if (w * h * r * r > 5e6) r = Math.max(1, Math.sqrt(5e6 / (w * h)));          // very large windows: fewer pixels, not fewer frames
    if (w < 2 || h < 2 || (w === W && h === H && r === dpr)) return false;
    W = w; H = h; dpr = r;
    renderer.setPixelRatio(dpr); renderer.setSize(W, H, false);
    // one shadow map: small for small pictures
    const size = W * H * dpr * dpr < 7e5 ? 1024 : 2048;
    if (size !== shadowSize) {
      shadowSize = size; sun.shadow.mapSize.set(size, size);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      renderer.shadowMap.needsUpdate = true;                                  // the next frame must not wait its turn for shadows
    }
    layout();
    return true;
  }

  /* ---------- one frame ---------- */
  function draw(dt, snap, dry) {
    if (dead || lost || !(started || dry) || W < 2 || H < 2) return;
    snap = snap || reduced || V.snap;
    if (!reduced) time += dt;
    const t = reduced ? STILL_T : time;
    env.time.value = V.time = t; V.dt = dt; V.snap = snap;
    applyWorld();
    ease(dt, snap);
    aim(dt, snap);
    light();
    if (snap) { fx.glow.begin(); fx.glowD.begin(); fx.sparks.begin(); fx.flakes.begin(); camp.update(V, fx); }    // puts the hiker in place before the camera is fitted to it
    place(dt, snap);
    fx.glow.begin(); fx.glowD.begin(); fx.sparks.begin(); fx.flakes.begin();
    camp.update(V, fx);
    fx.glow.end(); fx.glowD.end(); fx.sparks.end(); fx.flakes.end();
    air(t);
    V.snap = false;
    camera.updateMatrixWorld();                                                // the tags are pinned through this frame's camera
    if (tags) tags.frame(camera, view, W, H);
    if (dry) { scene.updateMatrixWorld(); return; }                            // the checks ask where things would be, without a picture
    if (snap || frames % 4 === 0) renderer.shadowMap.needsUpdate = true;       // shadows: every fourth frame is plenty
    renderer.render(scene, camera);
    frames++; needsFrame = false; stateDirty = false; drawnIn = host.parentNode; hourDrawn = V.hour;
    const info = renderer.info.render;
    if (info.calls > maxCalls) maxCalls = info.calls;
    if (info.triangles > maxTris) maxTris = info.triangles;
  }
  /* a frame right now, outside the loop: after a move, a resize, a change of mode or insets */
  function drawNow() {
    const ts = performance.now(), dt = raf && lastTs ? clamp((ts - lastTs) / 1000, 0, 0.05) : 0;
    lastTs = ts;
    draw(dt, false);
  }
  /* something changed: the loop will show it, or one still frame does */
  function refresh() {
    needsFrame = true;
    if (looping()) schedule();
    else if (reduced && running && onScreen && !document.hidden) drawNow();
  }

  /* ---------- the loop: only while running, on screen and in a visible page ---------- */
  const looping = () => running && onScreen && !reduced && !lost && !dead && started && !document.hidden;
  function schedule() { if (!raf && looping()) raf = requestAnimationFrame(tick); }
  function tick(ts) {
    raf = 0;
    if (!looping()) return;
    raf = requestAnimationFrame(tick);
    const gap = ts - lastTs;
    if (gap < (mode === 'hero' ? 31 : 14.5)) return;                            // the hero is a picture: 30 frames a second at most. The full view: 60
    lastTs = ts;
    draw(clamp(gap / 1000, 0, 0.05), false);
  }
  function stop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }
  function wake() {
    if (looping()) { if (!raf) { lastTs = performance.now(); schedule(); } }
    else { stop(); if (reduced && running && needsFrame && onScreen && !document.hidden && started) drawNow(); }
  }

  const ro = new ResizeObserver(() => { if (!dead && measure()) drawNow(); });
  const io = new IntersectionObserver(es => { onScreen = es[es.length - 1].isIntersecting; wake(); });
  const onVis = () => { if (lost && !gone && !dead) armLost(); wake(); };

  /* ---------- a lost context: every loss waits for its restore, however often a phone takes the context away. The app is
     told only when no restore comes in time, or when the rebuild fails (README, "Budget") ----------
     Both listeners sit on the root and catch the canvas's events on the way down, so they run before three.js's own. */
  function onContextLost(e) {
    e.preventDefault();                                                          // without this the browser never restores the context
    if (dead || lost) return;
    lost = true; stop();
    if (again) { cancelAnimationFrame(again); again = 0; }
    // Let go of everything on the GPU now, while the dead context swallows the calls without a word. three.js would
    // otherwise try to delete these objects after the restore, when they are no longer the context's, and the browser
    // would warn about each one. Whatever is drawn again is simply uploaded again.
    release();
    armLost();
  }
  /* the wait counts only while the page can be seen: a phone may drop the context of a page in the background and bring it back on return */
  function armLost() { clearTimeout(lostTimer); lostTimer = document.hidden ? 0 : setTimeout(giveUp, 4000); }
  function onContextRestored() {
    if (dead || !lost || gone) return;
    clearTimeout(lostTimer); lostTimer = 0; lost = false; restores++;
    needsFrame = true; V.snap = true;
    again = requestAnimationFrame(afterRestore);                                 // three.js hears of the restore after this listener and rebuilds its side then
  }
  function afterRestore() {
    again = 0;
    if (dead || lost || !started) return;
    try { drawNow(); wake(); } catch (e) { lost = true; stop(); giveUp(); }       // the rebuild failed: gone for good
  }
  function giveUp() {
    clearTimeout(lostTimer); lostTimer = 0;
    if (dead || gone) return;
    gone = true;
    if (started && onLost) onLost();                                             // before the first frame, start() rejects instead
  }
  /* frees every geometry, material and the shadow map; the objects stay usable and upload again when drawn */
  function release() {
    // three.js r185 shares one small lookup texture among all standard materials and never frees it: found here, freed below
    const held = renderer.properties.get(mats.ground).uniforms, lut = held && held.dfgLUT ? held.dfgLUT.value : null;
    scene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
    for (const k in mats) mats[k].dispose();
    sun.shadow.dispose(); sun.shadow.map = null;
    if (lut && lut.isTexture) lut.dispose();
  }
  root.addEventListener('webglcontextlost', onContextLost, true);
  root.addEventListener('webglcontextrestored', onContextRestored, true);

  /* ---------- start: build, compile, first frame ---------- */
  /* Every shader is compiled before the first frame, and the page is not held up for it. Where the browser compiles in the
     background (KHR_parallel_shader_compile) everything is asked for at once and waited for. Elsewhere a question about one
     program waits for all that were asked for before it, so they are asked for one object at a time. Either way each program
     is then finished here (three.js reads its uniforms on first use), with a breath whenever that took a few milliseconds.
     A shader that does not link fails the start, not the picture.
     (renderer.compileAsync() would do the first case, but it writes a warning to the console in the second.) */
  async function warm(breath) {
    const all = renderer.info.programs || [], r0 = restores, off = () => lost || dead || restores !== r0, parts = [];
    if (renderer.extensions.has('KHR_parallel_shader_compile')) parts.push(scene);
    else scene.traverse(o => { if (o.material) parts.push(o); });
    let n = 0, t = performance.now();
    const pause = async () => { if (performance.now() - t > 6) { await breath(); t = performance.now(); } };
    for (const part of parts) {
      renderer.compile(part, camera, scene);
      for (; n < all.length; n++) {
        while (!off() && !all[n].isReady()) await new Promise(r => setTimeout(r, 10));
        if (off()) return;
        if (!gl.getProgramParameter(all[n].program, gl.LINK_STATUS)) {                 // the reason goes with the rejection, where the playground shows it
          throw new Error('basecamp: a shader did not link. ' + [gl.getProgramInfoLog(all[n].program), gl.getShaderInfoLog(all[n].vertexShader), gl.getShaderInfoLog(all[n].fragmentShader)].join(' ').trim());
        }
        all[n].getUniforms();
        await pause();
        if (off()) return;
      }
      await pause();
      if (off()) return;
    }
  }
  async function start() {
    const breath = () => new Promise(r => setTimeout(r, 0));
    await breath();                                                              // the renderer was made in the caller's task: the world is not built in it too
    const t0 = performance.now();
    await buildWorld(breath);
    builtMs = performance.now() - t0;
    await breath();
    if (lost || dead) throw new Error('basecamp: the context was lost while starting');
    applyWorld();
    measure();
    if (W < 2 || H < 2) { W = Math.max(2, W); H = Math.max(2, H); renderer.setSize(W, H, false); layout(); }
    draw(0, true, true);                                                         // the world posed as the first frame will show it; nothing is drawn yet
    const t1 = performance.now();
    await warm(breath);
    warmMs = performance.now() - t1;
    if (lost || dead) throw new Error('basecamp: the context was lost while starting');
    tags = createTags(root, { names: TAGS, onTag: typeof opts.onTag === 'function' ? opts.onTag : null,
      camp, view, select, redraw: refresh, reduced, worldPerPx: p => 2 * view.ty * Math.max(1, tmp.copy(p).sub(camera.position).dot(F)) / H });
    tags.setMode(mode);
    measure();                                                                   // the host may have been moved or sized while the shaders compiled
    started = true;
    const t2 = performance.now();
    draw(0, true);
    firstMs = performance.now() - t2;
    if (lost) throw new Error('basecamp: the context was lost while starting');
    ro.observe(root); io.observe(root);
    document.addEventListener('visibilitychange', onVis);
    label();
  }

  function select(name) {
    if (view.sel === name) return;
    view.sel = name;
    refresh();
  }

  /* ---------- the object mount() resolves to ---------- */
  const api = {
    update,
    setMode(m) {
      m = m === 'full' ? 'full' : 'hero';
      if (dead || m === mode) return;
      mode = m; view.sel = null; view.azTo = view.az = 0; view.tiltTo = view.tilt = 0; view.zoomTo = view.zoom = 1;
      root.setAttribute('role', mode === 'full' ? 'group' : 'img');               // a group in the full view, so the tags can be reached
      if (tags) { tags.setMode(mode); tags.sync(T); }
      V.snap = true; measure(); drawNow(); wake();
    },
    setInsets(v) {
      if (dead) return;
      setIns(v);
      if (!measure() && W >= 2) layout();                 // the app often changes the size in the same breath
      V.snap = true; drawNow();
    },
    setRunning(on) { running = !!on; if (!dead) wake(); },
    info() {
      const i = renderer.info;
      return { mode, running, frames, calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures };
    },
    destroy() {
      if (dead) return;
      dead = true; stop();
      if (again) { cancelAnimationFrame(again); again = 0; }
      clearTimeout(lostTimer); lostTimer = 0;
      ro.disconnect(); io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      root.removeEventListener('webglcontextlost', onContextLost, true);
      root.removeEventListener('webglcontextrestored', onContextRestored, true);
      if (tags) tags.destroy();
      release();
      renderer.renderLists.dispose();
      renderer.dispose();
      // the context is given back now, not when the collector gets to the canvas (three.js no longer listens to it)
      if (!gl.isContextLost()) { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
      unmountDom();
    },
  };
  /* A seam for preview/scene-shot.mjs and the playground, not part of the contract: mount(host, {debug: true}) adds
     camp.debug. The app never asks for it. */
  if (debug) api.debug = {
    THREE, renderer, scene, camera, view, T, V,
    get world() { return { land, terrain, water, ridges, plants, camp, sky, clouds, snow, fx }; },
    draw() { V.snap = true; drawNow(); },
    pose() { V.snap = true; draw(0, true, true); },          // camera, world and tags as a frame would leave them, nothing drawn
    /* where things are on screen, in CSS px of the host: the checks assert the fit with this */
    probe() {
      const px = v => { tmp.copy(v).project(camera); return [+((tmp.x * 0.5 + 0.5) * W).toFixed(1), +((0.5 - tmp.y * 0.5) * H).toFixed(1)]; };
      const n = camp.fitPoints(V.tier, V.shields >= 0, V.trophies > 0, V.hammock), box = [1e9, 1e9, -1e9, -1e9], q = new THREE.Vector3();
      for (let i = 0; i < n; i++) { const p = px(q.fromArray(camp.fitBuf, i * 3)); box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]); box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]); }
      return { w: W, h: H, free: [view.fx0, view.fy0, view.fx1, view.fy1], fit: box, summit: px(camp.SUMMIT), hiker: px(camp.hikerPos), fire: px(camp.FIRE),
        fov: +camera.fov.toFixed(2), lens: +view.K.toFixed(3), pitch: +(view.pitch / DEG).toFixed(2), az: +(view.azNow / DEG).toFixed(2), zoom: +view.zoom.toFixed(3), dist: +view.dist.toFixed(1),
        horizonY: +(H / 2 * (1 - Math.tan(view.pitch) / view.ty)).toFixed(1), sel: view.sel, hour: +V.hour.toFixed(3), fogStart: env.fogStart.value, fogDensity: V.haze };
    },
    stats() {
      return { maxCalls, maxTriangles: maxTris, programs: renderer.info.programs ? renderer.info.programs.length : 0, cheers, lost, restores, gone, looping: looping(), season: seasonDrawn,
        shadow: shadowSize, dpr, lights: camp.lights.length, time, builtMs: Math.round(builtMs), warmMs: Math.round(warmMs), firstFrameMs: Math.round(firstMs) };
    },
  };

  return { api, start };
}
