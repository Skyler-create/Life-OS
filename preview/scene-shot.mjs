// Screenshots and checks of the 3D basecamp (scene3d/), drawn by software GL in headless Chromium through preview/scene.html.
// Exits 1 on any page error, anything the page writes to the console, any request that leaves this server, or a failed check.
//   node preview/scene-shot.mjs shot  --q "preset=phone-hero&hour=17.5" [--q ...] [--out /tmp/scene-shots] [--name dusk]
//   node preview/scene-shot.mjs sheet --q ... --q ... [--cols 3] [--name times]      one picture of several states, side by side
//   ... shot --q "preset=laptop-full" --eval "pg.camp.debug.probe()"                 also prints an expression evaluated in the page
//   ... shot --q "preset=phone-hero&bare=0" --page 1                                 the whole playground page, not only the picture
//   node preview/scene-shot.mjs check <name ...|all>                                   names: run `check list`. Each takes under two minutes
// Each --q is a query string for scene.html (its PARAMS comment lists them). Stills are drawn with rm=1 unless the query says rm=0.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import http from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
function playwright() {
  try { return require('playwright'); } catch {}
  try { return require(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')); } catch {}
  console.error('Playwright was not found. Install it once: npm install -g playwright && npx playwright install chromium'); process.exit(2);
}
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.md': 'text/plain' };
const GL_NOISE = /GPU stall|GL Driver/;          // software GL complains about its own speed; nothing the page did

/* ---------- arguments ---------- */
const argv = process.argv.slice(2), cmd = argv.shift() || 'help', opt = { q: [], out: '/tmp/scene-shots', name: '', cols: '3', scale: '1', eval: '', page: '' }, rest = [];
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) { rest.push(argv[i]); continue; }
  const [k, ...v] = argv[i].slice(2).split('='), val = v.length ? v.join('=') : argv[++i];
  if (!(k in opt)) { console.error('Unknown option: --' + k); process.exit(2); }
  if (Array.isArray(opt[k])) opt[k].push(val); else opt[k] = val;
}
mkdirSync(opt.out, { recursive: true });

/* ---------- a tiny static server for the repo: this computer only, any free port ---------- */
function serve() {
  return new Promise((ok, bad) => {
    const s = http.createServer(async (req, res) => {
      const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(body); };
      try {
        const p = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.resolve(ROOT, '.' + p), rel = path.relative(ROOT, file);
        if (req.method !== 'GET' || rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).some(x => x.startsWith('.')) || !(await stat(file)).isFile()) return send(404, 'text/plain', 'not found');
        send(200, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', await readFile(file));
      } catch (e) { send(404, 'text/plain', 'not found'); }
    });
    s.on('error', bad);
    s.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}`, close: () => new Promise(r => { s.close(r); s.closeAllConnections?.(); }) }));
  });
}

/* ---------- browser ---------- */
const problems = [];
let browser, srv, ctx;
async function open() {
  srv = await serve();
  browser = await playwright().chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  ctx = await context();
}
/* a browser context that refuses every request to another origin and notes what was asked for */
const requested = new Set();
async function context(more = {}) {
  const c = await browser.newContext({ viewport: { width: 1760, height: 1000 }, deviceScaleFactor: +opt.scale, timezoneId: 'America/Chicago', locale: 'en-US', ...more });
  await c.route(u => u.origin !== srv.url, r => { problems.push('off-origin request: ' + r.request().url()); return r.abort(); });
  c.on('request', r => requested.add(new URL(r.url()).pathname));
  return c;
}
/* a page that reports whatever goes wrong in it. `allow`: console lines of the browser itself that a check expects (they are
   counted in page.said); `context`: another browser context than the default one */
async function newPage(allow, context = ctx) {
  const page = await context.newPage();
  page.said = [];
  page.on('pageerror', e => problems.push('page error: ' + String(e.stack || e.message || e).split('\n').slice(0, 4).join(' | ')));
  page.on('console', m => {
    if (GL_NOISE.test(m.text())) return;
    if (allow && allow.test(m.text())) { page.said.push(m.text()); return; }
    problems.push(`console ${m.type()}: ${m.text()}`);
  });
  return page;
}
const params = q => Object.fromEntries(new URLSearchParams(q));
const MOUNT_KEYS = ['rm', 'debug', 'unknown', 'bare'];
/* shows a state: a fresh page when what mount() got changes, otherwise the page is told (much faster than a reload) */
async function show(page, q) {
  const p = { rm: '1', bare: '1', debug: '1', ...params(q) }, key = MOUNT_KEYS.map(k => p[k] || '').join('/');
  const tap = p.tap; delete p.tap;                 // tap=streak is for this script: it presses that tag after the state is shown
  if (page.__key !== key || page.__tapped) {
    page.__tapped = false;
    page.__key = key;
    await page.goto(`${srv.url}/preview/scene.html?${new URLSearchParams(p)}`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.pg && window.pg.settled, null, { timeout: 110000 });
    const err = await page.evaluate(() => window.pg.error);
    if (err) throw new Error('mount() rejected: ' + err);
  } else await page.evaluate(o => window.pg.set(o), p);
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  await frames();
  if (tap) { page.__tapped = true; await page.click(`.b3d-tag [data-tag="${tap}"]`); await frames(); }
  return p;
}
const shotOf = (page, file) => opt.page ? page.screenshot({ path: file, fullPage: true, timeout: 110000 }) : page.locator('#frame').screenshot({ path: file, timeout: 110000 });
async function close() { await browser?.close(); await srv?.close(); }

/* ---------- shot, sheet ---------- */
async function shots() {
  const page = await newPage(), files = [];
  await page.addInitScript(IN_PAGE);                // so that --eval can use chk and spy too
  for (let i = 0; i < opt.q.length; i++) {
    const t0 = Date.now(), file = path.join(opt.out, `${opt.name || cmd}${opt.q.length > 1 || cmd === 'sheet' ? '-' + (i + 1) : ''}.png`);
    await show(page, opt.q[i]);
    await shotOf(page, file);
    files.push(file);
    const info = await page.evaluate(() => { const c = window.pg.camp, i = c.info(); return { calls: i.calls, triangles: i.triangles, frames: i.frames, view: c.debug ? c.debug.probe() : {} }; });
    console.log(`${path.basename(file)}  ${opt.q[i]}  ${Date.now() - t0} ms  calls ${info.calls} tris ${info.triangles} fov ${info.view.fov} dist ${info.view.dist}`);
    if (opt.eval) console.log('  ' + JSON.stringify(await page.evaluate(`(() => (${opt.eval}))()`)));
  }
  await page.close();
  if (cmd === 'sheet') await sheet(files, opt.q, path.join(opt.out, (opt.name || 'sheet') + '.png'));
}
/* one picture of several: a local grid page, photographed once (its own context: it loads files, not the server) */
async function sheet(files, labels, out) {
  const c2 = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }), page = await c2.newPage();
  const cells = files.map((f, i) => `<figure><img src="file://${f}"><figcaption>${String(labels[i] || '').replace(/[<&]/g, ' ')}</figcaption></figure>`).join('');
  const html = `<!DOCTYPE html><meta charset="utf-8"><style>body{margin:0;background:#111;color:#ddd;font:12px system-ui}main{display:grid;grid-template-columns:repeat(${+opt.cols},max-content);gap:6px;padding:6px;width:max-content}
    figure{margin:0}img{display:block}figcaption{width:0;min-width:100%;box-sizing:border-box;padding:2px 0 4px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}</style><main>${cells}</main>`;   // width 0: a caption never makes its column wider than the picture
  const file = path.join(opt.out, '.sheet.html');
  writeFileSync(file, html);
  await page.goto('file://' + file);
  await page.locator('main').screenshot({ path: out });
  await c2.close();
  console.log('sheet: ' + out);
}

/* ---------- checks ----------
   Each check prints what it measured and returns true or false. They drive the playground the way a person or the app
   would, and look inside through camp.debug (mount's debug option) only where the contract's API cannot tell. */
const say = (ok, text) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${text}`); return ok; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* Runs in the page before anything else: counts what is left pending or attached, and holds helpers the checks call. */
const IN_PAGE = () => {
  /* Only what the module itself (scene3d/ and its three.js) asks for is counted: the call stack tells. */
  const spy = window.spy = { timers: new Set(), rafs: new Set(), observers: new Set(), listeners: new Map() };
  const mine = () => /\/(scene3d|vendor\/three)\//.test(new Error().stack);
  const st = window.setTimeout, ct = window.clearTimeout, ra = window.requestAnimationFrame, ca = window.cancelAnimationFrame;
  window.setTimeout = function (fn, ms, ...a) {
    if (!mine()) return st(fn, ms, ...a);
    const id = st(function () { spy.timers.delete(id); if (typeof fn === 'function') fn.apply(this, arguments); }, ms, ...a);
    spy.timers.add(id); return id;
  };
  window.clearTimeout = function (id) { spy.timers.delete(id); ct(id); };
  window.requestAnimationFrame = function (fn) {
    if (!mine()) return ra(fn);
    const id = ra(function (t) { spy.rafs.delete(id); fn(t); });
    spy.rafs.add(id); return id;
  };
  window.cancelAnimationFrame = function (id) { spy.rafs.delete(id); ca(id); };
  for (const kind of ['ResizeObserver', 'IntersectionObserver']) {
    const Real = window[kind];
    window[kind] = class extends Real {
      constructor(...a) { super(...a); this.kind = kind; this.mine = mine(); this.targets = new Set(); }
      observe(t, ...a) { this.targets.add(t); if (this.mine) spy.observers.add(this); super.observe(t, ...a); }
      unobserve(t) { this.targets.delete(t); if (!this.targets.size) spy.observers.delete(this); super.unobserve(t); }
      disconnect() { this.targets.clear(); spy.observers.delete(this); super.disconnect(); }      // and the spy lets go of it, so that it cannot keep a dead camp alive
    };
  }
  const add = EventTarget.prototype.addEventListener, remove = EventTarget.prototype.removeEventListener;
  const cap = o => !!(o && typeof o === 'object' ? o.capture : o);
  EventTarget.prototype.addEventListener = function (type, fn, o) {
    const t = this || window;
    if (fn && mine()) { let m = spy.listeners.get(t); if (!m) spy.listeners.set(t, m = []); if (!m.some(l => l.type === type && l.fn === fn && l.capture === cap(o))) m.push({ type, fn, capture: cap(o) }); }
    return add.call(t, type, fn, o);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, o) {
    const t = this || window, m = spy.listeners.get(t);
    if (m) { const i = m.findIndex(l => l.type === type && l.fn === fn && l.capture === cap(o)); if (i >= 0) m.splice(i, 1); if (!m.length) spy.listeners.delete(t); }
    return remove.call(t, type, fn, o);
  };
  const nameOf = t => t === window ? 'window' : t === document ? 'document' : t instanceof Element ? t.nodeName.toLowerCase() + (t.id ? '#' + t.id : '') + (typeof t.className === 'string' && t.className.trim() ? '.' + t.className.trim().split(/\s+/)[0] : '') : Object.prototype.toString.call(t);
  /* the module's listeners, by target */
  spy.heard = () => {
    const out = [];
    for (const [t, list] of spy.listeners) for (const l of list) out.push(nameOf(t) + ' ' + l.type + (l.capture ? ' (capture)' : ''));
    return out.sort();
  };
  /* what the module still has pending or attached; after destroy() all four must be empty */
  spy.left = () => {
    const observers = [];
    for (const o of spy.observers) for (const t of o.targets) observers.push(o.kind + ' on ' + nameOf(t));
    return { timers: spy.timers.size, rafs: spy.rafs.size, listeners: spy.heard(), observers };
  };

  const chk = window.chk = { R: 2816 };
  /* a grid of pixels read straight from the drawing buffer: how many colours, how many are not black */
  chk.pixels = (c = document.querySelector('.b3d-root canvas')) => {
    const gl = c.getContext('webgl2'), px = new Uint8Array(4), seen = new Set();
    let lit = 0;
    for (let j = 0; j < 12; j++) for (let i = 0; i < 16; i++) {
      px.fill(0);
      gl.readPixels(Math.floor((i + 0.5) / 16 * c.width), Math.floor((j + 0.5) / 12 * c.height), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      seen.add(px[0] << 16 | px[1] << 8 | px[2]); if (px[0] + px[1] + px[2] > 24) lit++;
    }
    return { colours: seen.size, lit, of: 192, w: c.width, h: c.height };
  };
  /* The edge of the world. Rays go out through a grid of points on the picture; each one that points below the horizon must
     hit ground, water or a far ridge before the haze has taken everything (99.5%), or still be over the ground there. */
  chk.rays = (n = 11, m = 9) => {
    const d = pg.camp.debug, { THREE, camera } = d, w = d.world, p = d.probe();
    const rc = new THREE.Raycaster(), ndc = new THREE.Vector2(), q = new THREE.Vector3();
    const targets = [...w.terrain.meshes, ...w.ridges.layers.map(L => L.mesh), w.water.mesh];
    const D = p.fogStart + 2.302 / p.fogDensity;
    let down = 0, hit = 0, hazed = 0, miss = 0;
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
      rc.setFromCamera(ndc.set(i / (n - 1) * 2 - 1, j / (m - 1) * 2 - 1), camera);
      if (rc.ray.direction.y > -0.0008) continue;                        // sky
      down++; rc.far = D;
      if (rc.intersectObjects(targets, false).length) { hit++; continue; }
      q.copy(rc.ray.origin).addScaledVector(rc.ray.direction, D);
      if (Math.hypot(q.x, q.z) < chk.R * 0.97) hazed++; else miss++;
    }
    return { down, hit, hazed, miss, D: Math.round(D) };
  };
  /* The same question without triangles, for the many poses of an orbit: no ray below the horizon may reach the rim of
     the ground (taken as flat, at its lowest) before the haze has taken everything. Hills and ridges only hide more. */
  chk.rim = (n = 11, m = 9) => {
    const d = pg.camp.debug, { THREE, camera } = d, p = d.probe(), rc = new THREE.Raycaster(), ndc = new THREE.Vector2(), q = new THREE.Vector3();
    const D = p.fogStart + 2.302 / p.fogDensity, floor = -4;
    let down = 0, miss = 0;
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
      rc.setFromCamera(ndc.set(i / (n - 1) * 2 - 1, j / (m - 1) * 2 - 1), camera);
      const dir = rc.ray.direction;
      if (dir.y > -0.0008) continue;
      down++;
      q.copy(rc.ray.origin).addScaledVector(dir, Math.min(D, (rc.ray.origin.y - floor) / -dir.y));
      if (!(Math.hypot(q.x, q.z) < chk.R * 0.97)) miss++;
    }
    return { down, hit: down - miss, hazed: 0, miss, D: Math.round(D) };
  };
  /* the tags that show, in px of the host */
  chk.tags = () => {
    const h = pg.host.getBoundingClientRect();
    return [...document.querySelectorAll('.b3d-root .b3d-tag.b3d-show')].map(e => {
      const r = e.getBoundingClientRect(), small = e.querySelector('small'), open = e.querySelector('.b3d-open');
      return { name: e.querySelector('[data-tag]').dataset.tag, x: r.left - h.left, y: r.top - h.top, w: r.width, h: r.height, text: e.querySelector('span').textContent,
        line: getComputedStyle(small).display !== 'none' ? small.textContent : null, open: getComputedStyle(open).display !== 'none', on: e.classList.contains('b3d-on') };
    });
  };
  /* one pose judged: the fit, the edge of the world, the tags. o: {fit, tags, all, hero, n, m} */
  chk.judge = o => {
    const d = pg.camp.debug, p = d.probe(), bad = [], tol = 0.75, [x0, y0, x1, y1] = p.free;
    const inside = (x, y) => x >= x0 - tol && x <= x1 + tol && y >= y0 - tol && y <= y1 + tol;
    if (o.fit) {
      if (!(p.fit[0] >= x0 - tol && p.fit[1] >= y0 - tol && p.fit[2] <= x1 + tol && p.fit[3] <= y1 + tol)) bad.push(`camp and summit ${p.fit} reach outside the free part ${p.free}`);
      if (!inside(p.summit[0], p.summit[1])) bad.push(`summit at ${p.summit} outside ${p.free}`);
      if (!inside(p.hiker[0], p.hiker[1])) bad.push(`hiker at ${p.hiker} outside ${p.free}`);
      if (!inside(p.fire[0], p.fire[1])) bad.push(`fire at ${p.fire} outside ${p.free}`);
    }
    const r = o.quick ? chk.rim(o.n, o.m) : chk.rays(o.n, o.m);
    if (r.miss) bad.push(`${r.miss} of ${r.down} downward rays leave the world`);
    const cam = d.camera.position, clear = cam.y - d.world.land.H(cam.x, cam.z);
    if (!(clear >= 1)) bad.push(`camera ${clear.toFixed(2)} above the ground`);
    let tags = 0;
    const root = document.querySelector('.b3d-root'), layer = root.querySelector('.b3d-tags');
    if (o.hero) {
      if (getComputedStyle(layer).display !== 'none') bad.push('tag layer shows in hero mode');
      if (getComputedStyle(root).pointerEvents !== 'none') bad.push('root takes pointer events in hero mode');
    }
    if (o.tags) {
      const b = chk.tags(), want = [...layer.querySelectorAll('.b3d-tag span')].filter(e => e.textContent).length;
      tags = b.length;
      if (o.all && b.length !== want) bad.push(`${b.length} of ${want} tags show`);
      for (const t of b) if (t.x < x0 - tol || t.y < y0 - tol || t.x + t.w > x1 + tol || t.y + t.h > y1 + tol) bad.push(`tag ${t.name} [${[t.x, t.y, t.w, t.h].map(Math.round)}] outside ${p.free}`);
      for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
        const s = b[i], t = b[j];                                       // hit areas reach 4px beyond what is seen: they must not overlap either
        if (Math.min(s.x + s.w, t.x + t.w) - Math.max(s.x, t.x) > -7.5 && Math.min(s.y + s.h, t.y + t.h) - Math.max(s.y, t.y) > -7.5) bad.push(`tags ${s.name} and ${t.name} overlap`);
      }
    }
    return { bad, margin: [p.fit[0] - x0, p.fit[1] - y0, x1 - p.fit[2], y1 - p.fit[3]], rays: r, tags, pitch: p.pitch, az: p.az, zoom: p.zoom, clear };
  };
};
async function playground(q, o = {}) {
  const page = await newPage(o.allow, o.context);
  await page.addInitScript(IN_PAGE);
  if (o.before) await page.addInitScript(o.before);
  await show(page, q);
  return page;
}

const HERO_SIZES = ['preset=phone-hero', 'preset=laptop-hero', 'preset=wide-hero', 'w=1800&h=300&mode=hero&top=0&left=325&bottom=50', 'w=320&h=260&mode=hero&top=80&bottom=28',
  'w=2400&h=420&mode=hero&top=0&left=325&bottom=50', 'w=700&h=700&mode=hero&top=0&bottom=0'];
const FULL_SIZES = ['preset=phone-full', 'preset=laptop-full', 'w=360&h=800&mode=full&top=62&bottom=0', 'w=1024&h=1366&mode=full&top=62&bottom=0', 'w=844&h=390&mode=full&top=62&bottom=0'];
const EVERYTHING = 'score=100&streak=30&credits=60&session=DEEP&trophies=12&shields=3&cantmiss=6&overdue=2&emails=4&load=over&coffee=200&break=1';
const STATES = [
  ['tier 0, resting', 'tier=0&session=none&shields=0&trophies=0&cantmiss=0&emails=0'],
  ['tier 4, everything on, at the summit', 'tier=4&' + EVERYTHING],
  ['tier 2, half way up', 'tier=2&session=FOCUS&score=46'],
  ['tier 4, in the hammock', 'tier=4&session=none&break=1&trophies=12&shields=3'],
  ['tier 3, just set off', 'tier=3&session=LIGHT&score=2'],
  ['everything unknown', 'unknown=1'],
];
const CHECKS = {};

/* check 2: at every size the summit, the hiker and the camp are inside the uncovered part; no edge of the world; tags inside and apart */
CHECKS.fit = async () => {
  const page = await playground('preset=phone-hero');
  let ok = true, poses = 0, rays = 0, hazed = 0, tags = 0;
  const least = [1e9, 1e9, 1e9, 1e9];
  for (const size of [...HERO_SIZES, ...FULL_SIZES]) for (const [name, st] of STATES) {
    const full = /full/.test(size);
    await show(page, `${size}&month=12&hour=13&${st}`);
    const r = await page.evaluate(o => chk.judge(o), { fit: true, tags: full, all: true, hero: !full });
    poses++; rays += r.rays.down; hazed += r.rays.hazed; tags += r.tags;
    r.margin.forEach((m, i) => { least[i] = Math.min(least[i], m); });
    if (r.bad.length) ok = say(false, `${size} · ${name}: ${r.bad.join('; ')}`);
  }
  await page.close();
  if (!ok) return say(false, `fit: ${poses} pictures judged; see the failures above`);
  return say(ok, `fit: ${poses} pictures drawn (${HERO_SIZES.length} hero sizes, ${FULL_SIZES.length} full sizes, aspect 0.45 to 6, ${STATES.length} states each). Camp, summit, hiker and fire inside the uncovered part in all; `
    + `least spare room left/top/right/bottom ${least.map(v => v.toFixed(1)).join(' / ')} px. ${rays} rays below the horizon: ${rays - hazed} hit the world, ${hazed} end in full haze over ground, 0 leave it. ${tags} tags placed, all inside, none overlapping.`);
};

/* check 2, the moving part: every orbit angle, tilt and zoom of the full view, and the hero's drift (poses are computed, not drawn) */
CHECKS.orbit = async () => {
  const page = await playground('preset=phone-full');
  let ok = true, poses = 0, rays = 0, tags = 0, low = 1e9, pitch = [99, -99];
  for (const size of FULL_SIZES) for (const [name, st] of [STATES[1], STATES[0], STATES[2]]) {
    await show(page, `${size}&month=12&hour=13&${st}`);
    const r = await page.evaluate(() => {
      const d = pg.camp.debug, v = d.view, out = { poses: 0, rays: 0, tags: 0, bad: [], low: 1e9, pitch: [99, -99] };
      for (const az of [-50, -25, 0, 25, 50]) for (const tilt of [-1, 0, 1]) for (const zoom of [0.82, 1, 1.5, 2.2]) {
        v.az = v.azTo = az * Math.PI / 180; v.tilt = v.tiltTo = tilt; v.zoom = v.zoomTo = zoom; d.pose();
        const j = chk.judge({ fit: zoom <= 1, tags: true, all: zoom <= 1, quick: true, n: 15, m: 11 });
        out.poses++; out.rays += j.rays.down; out.tags += j.tags; out.low = Math.min(out.low, j.clear);
        out.pitch[0] = Math.min(out.pitch[0], j.pitch); out.pitch[1] = Math.max(out.pitch[1], j.pitch);
        for (const b of j.bad) if (out.bad.length < 4) out.bad.push(`az ${az} tilt ${tilt} zoom ${zoom}: ${b}`);
      }
      v.az = v.azTo = 0; v.tilt = v.tiltTo = 0; v.zoom = v.zoomTo = 1; d.draw();
      return out;
    });
    poses += r.poses; rays += r.rays; tags += r.tags; low = Math.min(low, r.low); pitch = [Math.min(pitch[0], r.pitch[0]), Math.max(pitch[1], r.pitch[1])];
    if (r.bad.length) ok = say(false, `${size} · ${name}: ${r.bad.join('; ')}`);
  }
  let drift = 0;
  for (const size of HERO_SIZES) {
    await show(page, `${size}&month=12&hour=13&${STATES[1][1]}`);
    const r = await page.evaluate(() => {
      const d = pg.camp.debug, v = d.view, bad = [];
      for (const az of [-0.04, 0.04]) { v.az = v.azTo = az; d.pose(); for (const b of chk.judge({ fit: true, hero: true, quick: true, n: 15, m: 11 }).bad) bad.push(`drift ${az}: ${b}`); }
      v.az = v.azTo = 0; d.draw();
      return bad;
    });
    drift += 2;
    if (r.length) ok = say(false, `${size}: ${r.join('; ')}`);
  }
  await page.close();
  if (!ok) return say(false, `orbit: ${poses} poses of the full view and ${drift} of the hero's drift judged; see the failures above`);
  return say(ok, `orbit: ${poses} poses of the full view (${FULL_SIZES.length} sizes, 3 states, 5 angles from -50 to 50 degrees, tilt at both stops and between, zoom 0.82 to 2.2): pitch stays within ${pitch[0]} to ${pitch[1]} degrees, `
    + `the fit holds at zoom 1 and below, none of ${rays} rays below the horizon can reach the rim of the ground before the haze is total, the camera is never less than ${low.toFixed(1)} above the ground, ${tags} tags inside and apart. Hero drift: ${drift} poses at its widest swing, fit holds.`);
};

/* check 3: draw calls and triangles; lights, pixel ratio and shadow map as the budget has them */
CHECKS.budget = async () => {
  const page = await playground('preset=phone-hero');
  let ok = true;
  const WHEN = ['month=12&hour=13', 'month=12&hour=21', 'month=7&hour=13', 'month=7&hour=22.5', 'month=10&hour=17.2', 'month=4&hour=6.4'];
  for (const [name, size, tier] of [['hero, tier 0', 'preset=phone-hero', 0], ['hero, tier 4', 'preset=laptop-hero', 4], ['full, tier 0', 'preset=phone-full', 0], ['full, tier 4', 'preset=laptop-full', 4]]) {
    let calls = 0, tris = 0, worst = '';
    for (const when of WHEN) {
      await show(page, `${size}&${when}&tier=${tier}&${EVERYTHING}`);
      const r = await page.evaluate(full => {
        const d = pg.camp.debug, v = d.view, out = [pg.camp.info()];
        if (full) for (const az of [-50, 50]) { v.az = v.azTo = az * Math.PI / 180; v.zoom = v.zoomTo = 0.82; d.draw(); out.push(pg.camp.info()); }
        if (full) { v.az = v.azTo = 0; v.zoom = v.zoomTo = 1; d.draw(); }
        return out;
      }, /full/.test(size));
      for (const i of r) { if (i.calls > calls) { calls = i.calls; worst = when; } tris = Math.max(tris, i.triangles); }
    }
    ok = say(calls <= 150 && tris <= 200000, `budget ${name}, everything on: at most ${calls} draw calls and ${tris} triangles in a frame with its shadow pass (heaviest at ${worst}; ${WHEN.length} seasons and hours${/full/.test(size) ? ', 3 orbit poses' : ''})`) && ok;
  }
  await show(page, `preset=laptop-full&month=12&hour=21&tier=4&${EVERYTHING}`);
  const big = await page.evaluate(() => { const d = pg.camp.debug; let point = 0, casting = 0; d.scene.traverse(o => { if (o.isPointLight) point++; if (o.isLight && o.castShadow) casting++; }); return { point, casting, shadow: d.stats().shadow, programs: d.stats().programs, info: pg.camp.info() }; });
  await show(page, 'preset=phone-hero&month=12&hour=21');
  const small = await page.evaluate(() => pg.camp.debug.stats().shadow);
  ok = say(big.point <= 4 && big.casting === 1, `lights: ${big.point} point lights, ${big.casting} light casts shadows; shadow map ${small} px in the phone hero, ${big.shadow} px in the laptop full view; ${big.programs} shader programs, ${big.info.geometries} geometries, ${big.info.textures} textures`) && ok;
  await page.close();
  const c3 = await context({ deviceScaleFactor: 3 }), p3 = await playground('preset=phone-hero&month=12&hour=17', { context: c3 });
  const dpr = await p3.evaluate(() => { const c = document.querySelector('.b3d-root canvas'); return { device: devicePixelRatio, width: c.width, css: c.clientWidth, used: pg.camp.debug.stats().dpr }; });
  await c3.close();
  return say(dpr.used === 2 && dpr.width === dpr.css * 2, `pixel ratio: on a device with ratio ${dpr.device} the canvas is ${dpr.width} px for ${dpr.css} CSS px (ratio ${dpr.used})`) && ok;
};

/* check 4: 300 random states with every kind of bad value, a frame after each: nothing throws, nothing is said */
CHECKS.fuzz = async () => {
  const page = await playground('w=390&h=295&mode=hero&top=80&bottom=28&month=12&hour=17');
  const run = (n, seed) => page.evaluate(({ n, seed }) => {
    let x = seed;
    const rnd = () => (x = (x * 1664525 + 1013904223) >>> 0) / 4294967296, pick = a => a[Math.floor(rnd() * a.length)];
    const boom = () => { throw new Error('getter'); };
    const NUM = [undefined, null, NaN, Infinity, -Infinity, -1, -1e9, 0, -0, 0.5, 1, 3, 46, 69.5, 70, 100, 101, 1e9, 1e308, '12', ' 7 ', 'abc', '', true, false, {}, [], [5], () => 1, Symbol('s'), 10n,
      new Date(), { valueOf() { return 5; } }, { valueOf: boom }];
    const STR = [undefined, null, '', 'Draft the lab report intro', 'x'.repeat(5000), '<img src=x onerror="window.hacked=1"><b>bold</b>', '  spaced \n out  ', 42, NaN, {}, [], true, '\u202Eright to left', '\u{1F600}'.repeat(60), { toString: boom }];
    const NOW = [undefined, null, 0, -1, 1797000000000, 1797000000000 + 9 * 3600000, 8.64e15, 8.64e15 + 1, -8.64e15, 1e300, NaN, 'soon', '1797000000000', new Date(), new Date(NaN), new Date(2027, 5, 21, 22), { getTime: boom }, {}, []];
    const SESSION = () => pick([undefined, null, false, true, 5, 'DEEP', [], {}, { energy: pick(['DEEP', 'FOCUS', 'LIGHT', 'deep', 'NAP', 5, null, undefined, {}]), label: pick(STR), startedAt: pick(NOW) },
      { get energy() { return boom(); }, label: 'x' }, new Proxy({}, { get: boom })]);
    const DETAIL = () => pick([undefined, null, 5, 'text', [], {}, { score: pick(STR), streak: pick(STR), credits: pick(STR), you: pick(STR), cantmiss: pick(STR), emails: pick(STR) }, new Proxy({}, { get: boom })]);
    const state = () => {
      const s = {}, put = (k, v) => { if (rnd() < 0.8) s[k] = v; };
      put('now', pick(NOW));
      for (const k of ['score', 'goal', 'streak', 'shields', 'credits', 'sleepHours', 'doneToday', 'campTier', 'trophies', 'cantMiss', 'overdue', 'emails', 'coffeeMg']) put(k, pick(NUM));
      put('session', SESSION()); put('detail', DETAIL());
      put('load', pick(['ok', 'tight', 'over', 'OVER', '', null, 5, {}, undefined])); put('onBreak', pick([true, false, null, 0, 1, 'yes', {}, undefined]));
      put('season', pick(['winter', 'spring', 'summer', 'autumn', 'WINTER', 'monsoon', '', null, 3, {}, undefined]));
      if (rnd() < 0.04) Object.defineProperty(s, pick(['score', 'now', 'session', 'detail', 'streak']), { get: boom, enumerable: true });
      return s;
    };
    const camp = pg.camp, show = v => { try { return JSON.stringify(v, (k, w) => typeof w === 'bigint' || typeof w === 'symbol' || typeof w === 'function' ? String(w) : w).slice(0, 300); } catch (e) { return '(a state that cannot be printed)'; } };
    const out = { states: 0, frames: 0, calls: 0, error: null };
    const before = camp.info().frames;
    for (let i = 0; i < n && !out.error; i++) {
      const s = rnd() < 0.03 ? pick([undefined, null, 5, 'state', [], () => {}, new Date(), new Proxy({}, { get: boom })]) : state();
      try {
        camp.update(s); camp.debug.draw(); out.states++;
        if (rnd() < 0.12) { camp.setInsets(pick([null, undefined, 5, 'a', {}, [], { top: NaN, left: -5, right: 1e9, bottom: '12' }, { top: 1e9, bottom: 1e9 }, { top: 80, right: 0, bottom: 28, left: 0 }, new Proxy({}, { get: boom })])); out.calls++; }
        if (rnd() < 0.1) { camp.setMode(pick([undefined, null, 'FULL', 5, {}, 'hero', 'full', 'full'])); out.calls++; }
        if (rnd() < 0.08) { camp.setRunning(pick([undefined, null, 0, 1, 'yes', {}, true])); out.calls++; }
      } catch (e) { out.error = String(e && e.stack || e).split('\n').slice(0, 3).join(' | ') + ' after ' + show(s); }
    }
    out.frames = camp.info().frames - before;
    // and then an ordinary day must still look ordinary
    try { camp.setMode('full'); camp.setInsets({ top: 62, right: 0, bottom: 0, left: 0 }); camp.setRunning(true); camp.update(pg.state()); camp.debug.draw(); } catch (e) { out.error = out.error || 'afterwards: ' + String(e && e.stack || e); }
    const root = document.querySelector('.b3d-root'), info = camp.info();
    out.label = root.getAttribute('aria-label');
    out.texts = [...root.querySelectorAll('.b3d-tag span, .b3d-tag small')].map(e => e.textContent).filter(Boolean);
    out.odd = [out.label, ...out.texts].filter(t => /NaN|undefined|null|Infinity|\[object|function/.test(t));
    out.markup = root.querySelectorAll('img, b, script').length + (window.hacked ? 1 : 0);
    out.info = info; out.px = chk.pixels(); out.longest = Math.max(...out.texts.map(t => t.length));
    camp.setMode('hero'); camp.setInsets({ top: 80, right: 0, bottom: 28, left: 0 });
    return out;
  }, { n, seed });
  let ok = true, states = 0, frames = 0, calls = 0, last = null;
  for (const [n, seed] of [[150, 20261226], [150, 7]]) {
    const r = last = await run(n, seed);
    states += r.states; frames += r.frames; calls += r.calls;
    if (r.error) ok = say(false, `fuzz threw: ${r.error}`);
    if (r.odd.length) ok = say(false, `fuzz left odd text: ${r.odd.join(' | ').slice(0, 300)}`);
    if (r.markup) ok = say(false, 'fuzz: text from the state became markup');
    if (!(r.px.colours > 12 && Number.isFinite(r.info.triangles) && r.info.triangles > 1000)) ok = say(false, `fuzz: the picture afterwards is not right (${JSON.stringify(r.px)})`);
  }
  await page.close();
  if (!ok) return say(false, `fuzz: stopped after ${states} states; see the failure above`);
  return say(ok, `fuzz: ${states} random states (nulls, NaN, infinities, strings, negatives, 1e308, objects, symbols, bigints, getters that throw, long and HTML-like text), ${frames} frames, ${calls} junk calls to setInsets, setMode and setRunning: `
    + `nothing thrown, nothing written to the console. An ordinary day afterwards: ${last.px.colours} colours in the sample, ${last.info.calls} calls, tags ${JSON.stringify(last.texts.slice(0, 3))}, longest text ${last.longest} characters.`);
};

/* check 5: the host is moved 20 times while the loop is paused; update() must leave a fresh picture each time, before it returns */
CHECKS.reparent = async () => {
  let ok = true;
  const moves = (page, n, pause) => page.evaluate(async ({ n, pause }) => {
    const camp = pg.camp, host = pg.host, wait = ms => new Promise(r => setTimeout(r, ms)), out = { moves: 0, bad: [], colours: 1e9, idle: 0, sizes: new Set() };
    if (pause) camp.setRunning(false);
    await wait(300);
    const a = document.createElement('div'), b = document.createElement('div');
    a.style.cssText = 'position:relative;width:420px;height:300px;flex:none'; b.style.cssText = 'position:fixed;left:40px;top:40px;width:560px;height:640px;z-index:9';
    document.querySelector('main').append(a); document.body.append(b);
    if (pause) { const f = camp.info().frames; await wait(500); out.idle = camp.info().frames - f; }
    for (let i = 0; i < n; i++) {
      const to = i % 2 ? a : b, before = camp.info().frames;
      to.appendChild(host);
      camp.update(pg.state());
      const px = chk.pixels(), drawn = camp.info().frames - before, c = host.querySelector('canvas');
      out.moves++; out.colours = Math.min(out.colours, px.colours); out.sizes.add(c.width + 'x' + c.height);
      if (drawn !== 1) out.bad.push(`move ${i + 1}: update() drew ${drawn} frames`);
      if (px.colours < 12 || px.lit < 150) out.bad.push(`move ${i + 1}: canvas empty right after update() (${px.colours} colours, ${px.lit} of ${px.of} lit)`);
      if (c.width !== Math.floor(to.clientWidth * Math.min(2, devicePixelRatio)) || c.height !== Math.floor(to.clientHeight * Math.min(2, devicePixelRatio))) out.bad.push(`move ${i + 1}: canvas ${c.width}x${c.height} in a ${to.clientWidth}x${to.clientHeight} parent`);
      if (i % 4 === 3) await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));      // the page lays out and paints now and then, as it would
    }
    const f = camp.info().frames; await wait(600);
    out.after = camp.info().frames - f; out.sizes = [...out.sizes];
    // back where it was, and an update that changes nothing draws nothing
    pg.frame.insertBefore(host, pg.frame.firstChild); camp.update(pg.state());
    const g = camp.info().frames; camp.update(pg.state()); camp.update(pg.state()); out.same = camp.info().frames - g;
    a.remove(); b.remove();
    return out;
  }, { n, pause });
  for (const [name, q, n, pause] of [['loop paused', 'preset=phone-hero&rm=0&month=12&hour=17', 20, true], ['reduced motion', 'preset=phone-hero&rm=1&month=12&hour=17', 6, false], ['reduced motion and paused', 'preset=phone-hero&rm=1&month=12&hour=17', 6, true]]) {
    const page = await playground(q), r = await moves(page, n, pause);
    await page.close();
    const fine = !r.bad.length && r.idle === 0 && (!pause || r.after === 0) && r.same === 0;
    ok = say(fine, `reparent, ${name}: ${r.moves} moves between a ${r.sizes.join(' and a ')} parent, update() after each: ` + (r.bad.length ? r.bad.slice(0, 3).join('; ')
      : `exactly one frame drawn inside every update(), at least ${r.colours} colours in the 192-pixel sample read straight after; ${pause ? `${r.idle} frames while paused before, ${r.after} after; ` : ''}${r.same} frames for two updates that change nothing`)) && ok;
  }
  // a host that is not in the page when mount() is called, and one that has no size then (its parent is display:none)
  const page = await playground('preset=phone-hero&rm=0&month=12&hour=17');
  const late = await page.evaluate(async () => {
    const { mount } = await import('/scene3d/basecamp.js'), wait = ms => new Promise(r => setTimeout(r, ms)), out = {};
    pg.destroy();
    const run = async (hidden, reduced) => {
      const host = document.createElement('div'), box = document.createElement('div'), o = {};
      host.style.cssText = 'position:absolute;inset:0'; box.style.cssText = 'position:relative;width:420px;height:300px;flex:none' + (hidden ? ';display:none' : '');
      if (hidden) { box.appendChild(host); document.querySelector('main').append(box); }
      const camp = await mount(host, { mode: 'hero', reducedMotion: reduced, debug: true }), c = host.querySelector('canvas'), f = camp.info().frames;
      o.atMount = c.width + 'x' + c.height;
      if (hidden) { box.style.display = ''; camp.update(pg.state()); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); await wait(60); o.frames = camp.info().frames - f; camp.setInsets({}); }
      else { document.querySelector('main').append(box); box.appendChild(host); camp.update(pg.state()); o.frames = camp.info().frames - f; }
      o.px = chk.pixels(c).colours; o.size = c.width + 'x' + c.height;         // read straight after a frame
      camp.destroy(); box.remove(); o.left = camp.info().geometries + camp.info().textures;
      return o;
    };
    out.detached = await run(false, false); out.hidden = await run(true, false); out.still = await run(true, true);
    return out;
  });
  await page.close();
  const d = late.detached, h = late.hidden, st = late.still;
  ok = say(d.frames === 1 && d.size === '420x300' && d.px > 12 && d.left === 0, `mounted while the host is outside the page: mount() resolves (canvas ${d.atMount}); put into a 420x300 parent, update() draws ${d.frames} frame at ${d.size} before it returns, ${d.px} colours`) && ok;
  ok = say(h.frames >= 1 && h.size === '420x300' && h.px > 12 && st.frames >= 1 && st.size === '420x300' && st.px > 12 && h.left + st.left === 0,
    `mounted while the host has no size (parent display:none): mount() resolves (canvas ${h.atMount}); shown, the canvas follows to ${h.size} and ${h.frames} frames are drawn within two animation frames, ${h.px} colours; under reduced motion ${st.frames} frame, ${st.size}, ${st.px} colours`) && ok;
  return ok;
};

/* check 6 and the DOM rules: what mount() adds, what destroy() leaves (nothing), five mounts in a row */
CHECKS.destroy = async () => {
  let ok = true;
  const page = await playground('preset=laptop-full&rm=0&debug=0&month=12&hour=17&tier=4&session=DEEP');
  const cdp = await ctx.newCDPSession(page);
  const heap = async () => { for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576; };
  await sleep(700);
  const live = await page.evaluate(() => {
    const host = pg.host, root = host.querySelector(':scope > .b3d-root'), canvas = root && root.querySelector('canvas'), cs = getComputedStyle(root), rules = [];
    const walk = list => { for (const r of list) { if (r.cssRules && !r.selectorText) walk(r.cssRules); else if (r.selectorText) rules.push(...r.selectorText.split(',').map(x => x.trim())); } };
    const styles = document.querySelectorAll('style#b3d-css'); walk(styles[0].sheet.cssRules);
    const global = spy.heard().filter(l => /^(window|document|html|body)\b/.test(l));
    const role = root.getAttribute('role'); pg.camp.setMode('hero'); const heroRole = root.getAttribute('role'), heroLabel = root.getAttribute('aria-label'); pg.camp.setMode('full');
    return { heroRole, heroLabel, back: root.getAttribute('role'), kids: host.children.length, rootKids: [...root.children].map(e => e.nodeName.toLowerCase() + (e.className ? '.' + e.className : '')), position: cs.position, inset: [cs.top, cs.right, cs.bottom, cs.left],
      hidden: canvas.getAttribute('aria-hidden'), role, label: root.getAttribute('aria-label'), styles: styles.length, inHead: styles[0].parentNode === document.head, rules: rules.length, stray: rules.filter(r => !r.startsWith('.b3d-root')),
      global, heard: spy.heard(), tags: [...root.querySelectorAll('.b3d-tag')].map(e => e.querySelector('[data-tag]').nodeName + '/' + e.querySelector('.b3d-open').nodeName), touch: cs.touchAction, info: pg.camp.info(), debug: 'debug' in pg.camp, keys: Object.keys(pg.camp).sort().join(' '),
      infoKeys: Object.keys(pg.camp.info()).join(' ') };
  });
  ok = say(live.kids === 1 && live.rootKids.join(' ') === 'canvas div.b3d-tags' && live.position === 'absolute' && live.inset.every(v => v === '0px'), `DOM: the host has ${live.kids} child, .b3d-root (${live.position}, inset ${live.inset.join(' ')}), holding ${live.rootKids.join(' and ')}`) && ok;
  ok = say(live.styles === 1 && live.inHead && live.stray.length === 0, `style: ${live.styles} <style id="b3d-css"> in the head, ${live.rules} selectors, ${live.stray.length} not under .b3d-root ${live.stray.slice(0, 3).join(' ')}`) && ok;
  ok = say(live.hidden === 'true' && live.role === 'group' && live.heroRole === 'img' && live.back === 'group' && live.heroLabel === live.label && /^[^.]+\.$/.test(live.label),
    `accessibility: canvas aria-hidden="${live.hidden}", root role="${live.role}" in full mode (the tags can be reached), "${live.heroRole}" in hero mode, "${live.back}" again in full; the same one sentence as its label: "${live.label}"`) && ok;
  ok = say(live.global.join() === 'document visibilitychange', `listeners outside the root: ${live.global.join(', ') || 'none'}. All listeners while mounted in full mode: ${live.heard.join(', ')}`) && ok;
  ok = say(live.tags.every(t => t === 'BUTTON/BUTTON') && live.touch === 'none', `tags: ${live.tags.length} pairs of real buttons (tag and Open); touch-action of the root in full mode: ${live.touch}`) && ok;
  ok = say(live.keys === 'destroy info setInsets setMode setRunning update' && live.infoKeys === 'mode running frames calls triangles geometries textures' && !live.debug, `API without the debug option: camp has { ${live.keys} }, info() has { ${live.infoKeys} }`) && ok;

  const gone = await page.evaluate(async () => {
    const camp = pg.camp; pg.destroy();
    const out = { info: camp.info(), kids: pg.host.children.length, styles: document.querySelectorAll('#b3d-css').length, canvases: document.querySelectorAll('canvas').length, threw: null };
    try { camp.update(pg.state()); camp.setMode('full'); camp.setMode('hero'); camp.setInsets({ top: 1 }); camp.setRunning(true); camp.setRunning(false); camp.destroy(); camp.info(); } catch (e) { out.threw = String(e); }
    const f = camp.info().frames; await new Promise(r => setTimeout(r, 700));
    out.later = camp.info().frames - f; out.left = spy.left();
    return out;
  });
  const clean = l => l.timers === 0 && l.rafs === 0 && l.listeners.length === 0 && l.observers.length === 0;
  ok = say(gone.info.geometries === 0 && gone.info.textures === 0 && gone.kids === 0 && gone.styles === 0 && gone.canvases === 0, `destroy(): renderer.info.memory has ${gone.info.geometries} geometries and ${gone.info.textures} textures (before: ${live.info.geometries} and ${live.info.textures}); host has ${gone.kids} children, ${gone.styles} style elements, ${gone.canvases} canvases left`) && ok;
  ok = say(clean(gone.left) && gone.later === 0 && !gone.threw, `after destroy(): ${gone.left.timers} timers, ${gone.left.rafs} animation frames, ${gone.left.listeners.length} listeners ${gone.left.listeners.join(', ')}, ${gone.left.observers.length} observers ${gone.left.observers.join(', ')} left; ${gone.later} frames in the next 0.7 s; calling every method again ${gone.threw ? 'threw ' + gone.threw : 'does nothing and throws nothing'}`) && ok;

  const heaps = [];
  let cycles = 0, cyclesOk = true, stat = null;
  for (let i = 0; i < 5; i++) {
    const r = stat = await page.evaluate(async () => {
      await pg.mount();
      if (pg.error) return { error: pg.error };
      await new Promise(r => setTimeout(r, 500));
      const a = pg.camp.info(), camp = pg.camp; pg.destroy(); pg.last = null;
      const z = camp.info(); await new Promise(r => setTimeout(r, 150));
      return { frames: a.frames, geometries: a.geometries, textures: a.textures, zero: z.geometries + z.textures, left: spy.left(), kids: pg.host.children.length, styles: document.querySelectorAll('#b3d-css').length };
    });
    cycles++;
    if (r.error || r.zero !== 0 || !clean(r.left) || r.kids || r.styles || !(r.frames > 0)) { cyclesOk = false; say(false, `mount and destroy, round ${i + 1}: ${JSON.stringify(r).slice(0, 400)}`); }
    heaps.push(await heap());
  }
  const growth = heaps[4] - heaps[1];
  ok = say(cyclesOk && growth < 3, `mount and destroy ${cycles} times: each round drew frames (${stat.frames} in the last half second), had ${stat.geometries} geometries and ${stat.textures} textures and went back to 0; nothing pending or attached after any round. JS heap after a forced collection, MB: ${heaps.map(h => h.toFixed(1)).join(', ')} (rounds 2 to 5: ${growth >= 0 ? '+' : ''}${growth.toFixed(2)})`) && ok;

  const two = await page.evaluate(async () => {
    const m = await import('/scene3d/basecamp.js'), h2 = document.createElement('div');
    h2.style.cssText = 'position:relative;width:300px;height:200px;flex:none'; document.querySelector('main').append(h2);
    await pg.mount(); const c2 = await m.mount(h2, { mode: 'hero', reducedMotion: true });
    const out = { during: document.querySelectorAll('#b3d-css').length }; pg.destroy(); out.one = document.querySelectorAll('#b3d-css').length; out.second = h2.querySelectorAll('.b3d-root').length;
    c2.destroy(); out.none = document.querySelectorAll('#b3d-css').length; h2.remove();
    // starts that cannot work reject without a word and leave nothing behind
    const fails = [];
    for (const [name, host, opts] of [['no host', null, {}], ['a string as host', 'host', {}]]) await m.mount(host, opts).then(() => fails.push(name + ' resolved'), () => {});
    const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...a) { return type === 'webgl2' ? null : real.call(this, type, ...a); };
    await m.mount(pg.host, { mode: 'hero' }).then(() => fails.push('mount without a context resolved'), () => {});
    HTMLCanvasElement.prototype.getContext = real;
    out.fails = fails; out.kids = pg.host.children.length; out.styles = document.querySelectorAll('#b3d-css').length; out.left = spy.left();
    return out;
  });
  ok = say(two.during === 1 && two.one === 1 && two.second === 1 && two.none === 0, `two camps at once share ${two.during} style element; it stays (${two.one}) while one camp lives and goes (${two.none}) with the last`) && ok;
  ok = say(!two.fails.length && two.kids === 0 && two.styles === 0 && clean(two.left), `starts that cannot work (no host, a string as host, no WebGL2 context to be had): mount() rejects each time${two.fails.length ? ' EXCEPT ' + two.fails.join(', ') : ''}, leaves ${two.kids} children and ${two.styles} style elements, nothing pending`) && ok;
  await page.close();

  const none = await playground('preset=phone-hero', { before: () => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...a) { return type === 'webgl2' ? null : real.call(this, type, ...a); }; } }).catch(e => e);
  if (none instanceof Error) return say(false, 'a browser without WebGL2: the playground did not settle: ' + none.message);
  const off = await none.evaluate(async () => { const m = await import('/scene3d/basecamp.js'); let rejected = false; await m.mount(pg.host, {}).catch(() => { rejected = true; }); return { supported: m.supported(), rejected, kids: pg.host.children.length, styles: document.querySelectorAll('#b3d-css').length }; });
  await none.close();
  ok = say(off.supported === false && off.rejected && off.kids === 0 && off.styles === 0, `a browser without WebGL2: supported() is ${off.supported}, mount() rejects, ${off.kids} children and ${off.styles} style elements added`) && ok;
  const files = [...requested].filter(f => !/^\/preview\/scene\.html$/.test(f)).sort();
  return say(files.every(f => /^\/(scene3d\/(basecamp|terrain|sky|camp|tags)\.js|vendor\/three\/three\.(module|core)\.min\.js)$/.test(f)), `requests in this run besides the playground page: ${files.join(', ')} (no image, font or model; nothing off this origin)`) && ok;
};

/* check 7: the context is taken away with WEBGL_lose_context. A restore recovers, however often; no restore in time, or a rebuild that fails, calls onLost once */
const LOSE = /CONTEXT_LOST_WEBGL: loseContext: context lost/;             // Chromium's own line about a lost context: its business, counted below
CHECKS.lost = async () => {
  let ok = true, heard = 0;
  const clean = l => l.timers === 0 && l.rafs === 0 && l.listeners.length === 0 && l.observers.length === 0;
  /* in the page: helpers shared by the four runs below */
  const prep = page => page.evaluate(() => {
    window.wait = ms => new Promise(r => setTimeout(r, ms));
    window.ext = () => pg.host.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
    window.same = () => { const c = pg.camp; c.setInsets({ top: pg.P.top, right: pg.P.right, bottom: pg.P.bottom, left: pg.P.left }); return chk.pixels(); };   // redraws now, reads it back
  });

  let page = await playground('preset=phone-hero&rm=0&month=12&hour=17', { allow: LOSE });
  await prep(page);
  const a = await page.evaluate(async () => {
    const camp = pg.camp, x = ext(), st = () => camp.debug.stats(), f = () => camp.info().frames, o = {};
    await wait(500); o.before = same().colours;
    x.loseContext(); await wait(250);
    o.lost = st().lost; o.f1 = f(); await wait(500); o.whileLost = f() - o.f1; o.dark = chk.pixels().colours;
    x.restoreContext(); await wait(900);
    o.restores = st().restores; o.back = !st().lost; o.onLost = pg.lost; o.px = same(); o.info = camp.info();
    o.f2 = f(); await wait(500); o.running = f() - o.f2;
    // again and again, as a phone does each time the app goes to the background: every loss waits for its restore
    o.more = [];
    for (let i = 0; i < 3; i++) {
      x.loseContext(); await wait(250); const told = pg.lost, wasLost = st().lost;
      x.restoreContext(); await wait(900);
      const px = same(), g = f(); await wait(300);
      o.more.push({ told, wasLost, onLost: pg.lost, restores: st().restores, back: !st().lost, colours: px.colours, frames: f() - g, info: camp.info() });
    }
    // a loss with no restore after all that is still waited for, then told once
    x.loseContext(); await wait(250); o.second = pg.lost; await wait(3000); o.early = pg.lost; await wait(1600); o.later = pg.lost; o.gone = st().gone;
    camp.update(pg.state()); camp.setMode('full'); camp.setMode('hero');           // a camp that gave up still answers
    pg.destroy(); o.zero = camp.info(); await wait(250); o.left = spy.left();
    return o;
  });
  ok = say(a.lost && a.whileLost === 0 && a.restores === 1 && a.back && a.onLost === 0 && a.px.colours > 12 && a.running > 0,
    `lose then restore: lost seen, ${a.whileLost} frames while lost (sample of the dead canvas: ${a.dark} colour), restored once, onLost not called (${a.onLost}), picture back with ${a.px.colours} colours (${a.before} before), `
    + `${a.info.geometries} geometries and ${a.info.textures} textures uploaded again, loop running again (${a.running} frames in 0.5 s)`) && ok;
  const last = a.more[a.more.length - 1];
  ok = say(a.more.length === 3 && a.more.every((m, i) => m.wasLost && m.told === 0 && m.onLost === 0 && m.back && m.restores === i + 2 && m.colours > 12 && m.frames > 0 && m.info.geometries === a.info.geometries && m.info.textures === a.info.textures),
    `three more losses, each restored: onLost never called (${a.more.map(m => m.onLost).join(', ')}), restored ${last.restores} times in all, the picture back each time (${a.more.map(m => m.colours).join(', ')} colours), `
    + `the loop running each time (${a.more.map(m => m.frames).join(', ')} frames in 0.3 s), ${last.info.geometries} geometries and ${last.info.textures} textures as after the first restore`) && ok;
  ok = say(a.second === 0 && a.early === 0 && a.later === 1 && a.gone, `a fifth loss that is not restored: onLost not called at once (${a.second}) nor after 3.2 s (${a.early}), called once after 4.8 s (${a.later})`) && ok;
  ok = say(a.zero.geometries === 0 && a.zero.textures === 0 && clean(a.left), `destroy() after that: ${a.zero.geometries} geometries, ${a.zero.textures} textures, ${JSON.stringify(a.left)}`) && ok;
  heard += page.said.length; await page.close();

  page = await playground('preset=phone-hero&rm=0&month=12&hour=17', { allow: LOSE });
  await prep(page);
  const b = await page.evaluate(async () => {
    const camp = pg.camp, x = ext(), o = {};
    await wait(400); x.loseContext(); await wait(3300); o.early = pg.lost; await wait(1200); o.after = pg.lost; await wait(1500); o.later = pg.lost;
    x.restoreContext(); await wait(600); o.afterLateRestore = pg.lost; o.gone = camp.debug.stats().gone; const f = camp.info().frames; await wait(400); o.frames = camp.info().frames - f;
    pg.destroy(); await wait(200); o.left = spy.left(); o.zero = camp.info();
    return o;
  });
  ok = say(b.early === 0 && b.after === 1 && b.later === 1 && b.afterLateRestore === 1 && b.frames === 0 && clean(b.left) && b.zero.geometries + b.zero.textures === 0,
    `lose and never restore: onLost not yet called after 3.3 s (${b.early}), called once after 4.5 s (${b.after}), still once 1.5 s later (${b.later}) and after a late restore (${b.afterLateRestore}); no frames after giving up (${b.frames}); destroy leaves nothing`) && ok;
  heard += page.said.length; await page.close();

  page = await playground('preset=phone-hero&rm=0&month=12&hour=17', { allow: LOSE });
  await prep(page);
  const c = await page.evaluate(async () => {
    const x = ext(), o = {};
    let hid = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hid }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hid ? 'hidden' : 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(200); x.loseContext(); await wait(5200); o.hidden = pg.lost;
    hid = false; document.dispatchEvent(new Event('visibilitychange')); await wait(600);
    x.restoreContext(); await wait(900); o.restored = pg.camp.debug.stats().restores; o.onLost = pg.lost; o.px = same().colours;
    pg.destroy(); return o;
  });
  ok = say(c.hidden === 0 && c.restored === 1 && c.onLost === 0 && c.px > 12, `lost while the page is hidden (hidden state emulated): no onLost in 5.2 s (${c.hidden}); shown again and restored: recovered, ${c.px} colours, onLost ${c.onLost}`) && ok;
  heard += page.said.length; await page.close();

  page = await playground('preset=phone-hero&rm=1&month=12&hour=17', { allow: LOSE });
  await prep(page);
  const d = await page.evaluate(async () => {
    const camp = pg.camp, x = ext(), o = {};
    await wait(300); const f = camp.info().frames;
    // what the frame after the restore holds is read inside that frame: a moment later the browser has shown and emptied the buffer
    const r = camp.debug.renderer, real = r.render.bind(r); let seen = 0; r.render = (s, c) => { real(s, c); seen = chk.pixels().colours; };
    x.loseContext(); await wait(250); x.restoreContext(); await wait(900);
    o.frames = camp.info().frames - f; o.px = seen; o.restores = camp.debug.stats().restores; o.onLost = pg.lost;
    pg.destroy(); return o;
  });
  ok = say(d.frames === 1 && d.restores === 1 && d.onLost === 0 && d.px > 12, `under reduced motion: after the restore exactly ${d.frames} frame is drawn again (${d.px} colours), onLost ${d.onLost}`) && ok;
  heard += page.said.length; await page.close();

  page = await playground('preset=phone-hero&rm=0&month=12&hour=17', { allow: LOSE });
  await prep(page);
  const e = await page.evaluate(async () => {
    const camp = pg.camp, x = ext(), o = {}, r = camp.debug.renderer, real = r.render;
    await wait(300);
    x.loseContext(); await wait(250);
    r.render = () => { throw new Error('the rebuild fails'); };                    // what a driver that cannot take the world back looks like from here
    x.restoreContext(); await wait(700);
    o.onLost = pg.lost; o.gone = camp.debug.stats().gone; r.render = real;
    const f = camp.info().frames; camp.update(pg.state()); await wait(400); o.frames = camp.info().frames - f; o.still = pg.lost;
    pg.destroy(); await wait(200); o.left = spy.left(); o.zero = camp.info();
    return o;
  });
  ok = say(e.onLost === 1 && e.gone && e.still === 1 && e.frames === 0 && clean(e.left) && e.zero.geometries + e.zero.textures === 0,
    `restored, but the rebuild throws: onLost called once (${e.onLost}), nothing thrown at the page, no frames afterwards (${e.frames}), still one call (${e.still}); destroy leaves nothing`) && ok;
  heard += page.said.length; await page.close();
  // any console line that is not the browser's own would already have failed this check (see newPage)
  return say(true, `console during 9 losses and 8 restores: nothing from the module or three.js; the browser itself wrote ${heard} lines`) && ok;
};

/* check 8: doneToday rising makes the hiker cheer once; the first count heard never does */
CHECKS.cheer = async () => {
  let ok = true;
  let page = await playground('preset=phone-hero&rm=0&month=12&hour=17');
  const a = await page.evaluate(async () => {
    const camp = pg.camp, d = camp.debug, wait = ms => new Promise(r => setTimeout(r, ms)), n = () => d.stats().cheers, sparks = () => d.world.fx.sparks.mesh.geometry.drawRange.count;
    const send = v => camp.update({ ...pg.state(), doneToday: v }), o = {};
    await wait(500);
    o.first = n(); const base = sparks();
    send(3); o.same = n();
    send(4); o.rise = n(); await wait(450); o.burst = sparks() - base; o.cheering = d.V.time - d.V.cheerAt < 1.7;
    send(4); o.again = n();
    await wait(2300); o.after = sparks() - base;
    send(2); o.fall = n(); send(null); send(undefined); send('x'); o.unknown = n();
    send(5); o.riseAfterFall = n(); send(9); o.jump = n();
    return o;
  });
  ok = say(a.first === 0 && a.same === 0 && a.rise === 1 && a.again === 1 && a.fall === 1 && a.unknown === 1 && a.riseAfterFall === 2 && a.jump === 3,
    `cheers counted: first update ${a.first}, same count ${a.same}, 3 to 4 ${a.rise}, 4 again ${a.again}, down to 2 ${a.fall}, unknown values ${a.unknown}, 2 to 5 ${a.riseAfterFall}, 5 to 9 ${a.jump}`) && ok;
  ok = say(a.burst > 0 && a.cheering && a.after === 0, `the cheer shows: ${a.burst} extra sparks in the air 0.45 s after the rise, the pose is on; ${a.after} extra sparks 2.3 s later`) && ok;
  await page.close();
  page = await playground('preset=phone-hero&rm=0&month=12&hour=17&unknown=1');
  const b = await page.evaluate(() => { const camp = pg.camp, n = () => camp.debug.stats().cheers, o = { start: n() }; camp.update({ doneToday: 3 }); o.firstKnown = n(); camp.update({ doneToday: 4 }); o.rise = n(); return o; });
  ok = say(b.start === 0 && b.firstKnown === 0 && b.rise === 1, `after a first update with everything unknown: the first known count cheers ${b.firstKnown} times, the next rise ${b.rise}`) && ok;
  await page.close();
  page = await playground('preset=phone-hero&rm=1&month=12&hour=17');
  const c = await page.evaluate(() => { const camp = pg.camp, d = camp.debug, o = {}; const base = d.world.fx.sparks.mesh.geometry.drawRange.count; camp.update({ ...pg.state(), doneToday: 4 }); d.draw(); o.cheers = d.stats().cheers; o.burst = d.world.fx.sparks.mesh.geometry.drawRange.count - base; return o; });
  await page.close();
  return say(c.cheers === 1 && c.burst === 0, `under reduced motion the rise is noted (${c.cheers}) and nothing bursts (${c.burst} extra sparks)`) && ok;
};

/* check 9: the hero takes no pointer events; clicks reach what lies over or under it, wheel and touch scroll the page. The full view takes them */
CHECKS.pointer = async () => {
  let ok = true;
  const touch = await context({ hasTouch: true });                            // a screen that can be touched, for real touch gestures
  const page = await playground('preset=phone-hero&rm=1&bare=0&month=12&hour=17', { context: touch }), cdp = await touch.newCDPSession(page);
  await page.evaluate(() => {
    const main = document.querySelector('main'), tall = document.createElement('div');
    tall.style.cssText = 'height:2600px;width:10px;flex:none'; main.append(tall);
    window.clicks = { over: 0, host: 0 };
    document.getElementById('over').addEventListener('click', () => clicks.over++); pg.host.addEventListener('click', () => clicks.host++);
    window.top0 = () => document.querySelector('main').scrollTop;
    // a point of the picture with no tag on it, low in the picture where the ground is empty; in page coordinates
    window.bare = () => { const r = pg.host.getBoundingClientRect(); for (const dy of [24, 60, 96, 140]) for (const fx of [0.5, 0.2, 0.8, 0.35, 0.65, 0.08, 0.92]) { const x = r.left + r.width * fx, y = r.bottom - dy, e = document.elementFromPoint(x, y); if (e && e.closest('.b3d-root') && !e.closest('.b3d-tag')) return [x, y]; } return null; };
    window.seen = () => { const v = pg.camp.debug.view; return { az: v.azTo, tilt: v.tiltTo, zoom: v.zoomTo, top: top0() }; };
  });
  const mid = async () => { const b = await page.locator('#frame').boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  // real touch input, finger by finger (Chromium's ready-made "synthesized scroll gesture" sends the touches but never scrolls in headless mode)
  const touches = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const swipe = async (x, y, dx, dy, steps = 10) => {
    await touches('touchStart', [{ x, y }]);
    for (let i = 1; i <= steps; i++) { await touches('touchMove', [{ x: x + dx * i / steps, y: y + dy * i / steps }]); await sleep(16); }
    await touches('touchEnd', []); await sleep(500);                          // time for a fling to run out
  };
  const pinch = async (x, y, from, to, steps = 8) => {
    const two = d => [{ x: x - d / 2, y, id: 0 }, { x: x + d / 2, y, id: 1 }];
    await touches('touchStart', two(from));
    for (let i = 1; i <= steps; i++) { await touches('touchMove', two(from + (to - from) * i / steps)); await sleep(16); }
    await touches('touchEnd', []); await sleep(300);
  };
  let [x, y] = await mid();
  await page.mouse.click(x, y);
  const h = await page.evaluate(([x, y]) => {
    const root = document.querySelector('.b3d-root'), cs = getComputedStyle(root), o = { over: clicks.over, at: document.elementFromPoint(x, y).id, pe: cs.pointerEvents, touch: cs.touchAction, heard: spy.heard().filter(l => l.startsWith('div.b3d-root')) };
    document.getElementById('over').style.display = 'none';
    const under = document.elementFromPoint(x, y); o.under = under.id || under.className; o.inRoot = !!under.closest('.b3d-root');
    return o;
  }, [x, y]);
  await page.mouse.click(x, y);
  const h2 = await page.evaluate(() => { const o = { host: clicks.host }; document.getElementById('over').style.display = ''; return o; });
  ok = say(h.over === 1 && h.at === 'over' && h.pe === 'none' && !h.inRoot && h2.host === 1,
    `hero: a click in the middle reaches the button laid over it (${h.over} click); with the button taken away the click lands on #${h.under}, behind the picture (${h2.host} click); pointer-events of the root: ${h.pe}; listeners on the root: ${h.heard.join(', ')}`) && ok;
  await page.mouse.move(x, y); await page.mouse.wheel(0, 240); await sleep(250);
  const w1 = await page.evaluate(() => top0());
  await page.evaluate(() => { document.querySelector('main').scrollTop = 0; });
  await swipe(x, y, 0, -200);                                                // a finger moving up: the page goes down
  const t1 = await page.evaluate(() => top0());
  ok = say(w1 >= 200 && t1 >= 120, `hero: a wheel turn of 240 px over the picture scrolls the page by ${w1} px; a finger swiping 200 px up over it scrolls the page by ${Math.round(t1)} px`) && ok;

  await page.evaluate(() => { document.querySelector('main').scrollTop = 0; pg.set({ w: 390, h: 520, mode: 'full', top: 62, bottom: 0, rm: 1, bare: 0, month: 12, hour: 17 }); });
  await sleep(400);
  [x, y] = await page.evaluate(() => bare());
  const css = await page.evaluate(() => { const cs = getComputedStyle(document.querySelector('.b3d-root')); return { pe: cs.pointerEvents, touch: cs.touchAction }; });
  const f0 = await page.evaluate(() => seen());
  await page.mouse.move(x, y); await page.mouse.wheel(0, -240); await sleep(300);
  const f1 = await page.evaluate(() => seen());
  await page.mouse.down(); await page.mouse.move(x + 60, y, { steps: 3 }); await page.mouse.move(x + 120, y, { steps: 3 }); await page.mouse.up(); await sleep(200);
  const f2 = await page.evaluate(() => seen());
  [x, y] = await page.evaluate(() => bare());                                // the tags moved with the view: find open ground again
  await swipe(x, y, 0, -120);                                                // a finger moving up: the view tilts, the page stays
  const f3 = await page.evaluate(() => seen());
  [x, y] = await page.evaluate(() => bare());
  await swipe(x, y, -100, 0);
  const f4 = await page.evaluate(() => seen());
  await page.evaluate(() => { const v = pg.camp.debug.view; v.zoomTo = 1; v.azTo = 0; v.tiltTo = 0; pg.camp.debug.draw(); });
  [x, y] = await page.evaluate(() => bare());
  await pinch(x, y, 60, 96);                                                 // two fingers moving apart, to 1.6 times their distance
  const f5 = await page.evaluate(() => seen());
  const deg = r => (r * 180 / Math.PI).toFixed(1);
  ok = say(css.pe === 'auto' && css.touch === 'none' && f1.zoom > f0.zoom && f1.top === 0 && f2.az < f1.az && f3.tilt < f2.tilt && f3.top === 0 && f4.az > f3.az && Math.abs(f5.zoom - 1.6) < 0.12 && f5.top === 0,
    `full: pointer-events ${css.pe}, touch-action ${css.touch}; the wheel zooms (${f0.zoom} to ${f1.zoom.toFixed(2)}) and the page stays (${f1.top} px); a mouse drag of 120 px turns the view by ${deg(f2.az - f1.az)} degrees; `
    + `a finger swiping 120 px up tilts it by ${deg(f3.tilt - f2.tilt)} degrees and the page stays (${f3.top} px); a finger swiping 100 px left turns it by ${deg(f4.az - f3.az)} degrees; two fingers spreading to 1.6 times their distance zoom from 1 to ${f5.zoom.toFixed(2)}`) && ok;
  await page.evaluate(() => pg.set({ preset: 'phone-hero', rm: 1, bare: 0, month: 12, hour: 17 }));
  await sleep(300);
  [x, y] = await mid();
  await page.mouse.move(x, y); await page.mouse.wheel(0, 200); await sleep(250);
  const back = await page.evaluate(() => ({ ...seen(), heard: spy.heard().filter(l => l.startsWith('div.b3d-root')) }));
  await page.close(); await touch.close();
  return say(back.top >= 150 && back.heard.length === 2 && back.zoom === 1 && back.az === 0 && back.tilt === 0, `back in hero mode: the wheel scrolls the page again (${back.top} px), the view is reset, the root listens only to ${back.heard.join(' and ')}`) && ok;
};

/* check 10: frames only while running, on screen and visible; the hero at 30 a second at most; shadows at most every fourth frame */
CHECKS.frames = async () => {
  let ok = true;
  let page = await playground('w=260&h=200&mode=hero&top=0&bottom=0&rm=0&bare=0&month=12&hour=17');
  await page.evaluate(() => {
    const main = document.querySelector('main'), tall = document.createElement('div'); tall.style.cssText = 'height:2600px;width:10px;flex:none'; main.append(tall);
    // every frame the renderer draws: when, and whether the shadow map was refreshed in it
    const r = pg.camp.debug.renderer, real = r.render.bind(r); window.drawn = [];
    // with `cheap` set the frame is counted and not drawn: software GL needs about 50 ms a frame, too slow to ever reach a frame cap
    window.cheap = false;
    r.render = (s, c) => { drawn.push([performance.now(), r.shadowMap.needsUpdate ? 1 : 0]); if (cheap) r.shadowMap.needsUpdate = false; else real(s, c); };
    window.count = async ms => { const a = pg.camp.info().frames, n = drawn.length, t = performance.now(); let raf = 0, on = true; const tick = () => { if (on) { raf++; requestAnimationFrame(tick); } }; requestAnimationFrame(tick);
      await new Promise(r => setTimeout(r, ms)); on = false;
      const part = drawn.slice(n), gaps = part.slice(1).map((d, i) => d[0] - part[i][0]), s = (performance.now() - t) / 1000;
      return { frames: pg.camp.info().frames - a, perSecond: +((pg.camp.info().frames - a) / s).toFixed(1), rafPerSecond: +(raf / s).toFixed(1), minGap: gaps.length ? +Math.min(...gaps).toFixed(1) : null, shadows: part.reduce((x, d) => x + d[1], 0) }; };
  });
  const count = ms => page.evaluate(ms => count(ms), ms);
  await sleep(600);
  const hero = await count(3000);
  ok = say(hero.frames > 0 && hero.perSecond <= 30.5 && hero.minGap >= 30.9 && hero.shadows <= Math.ceil(hero.frames / 4) + 1,
    `hero, running, really drawn (260x200, software GL): ${hero.frames} frames in 3 s, ${hero.perSecond} a second while the page gets ${hero.rafPerSecond} animation frames a second; shortest gap between two frames ${hero.minGap} ms; the shadow map was refreshed in ${hero.shadows} of them`) && ok;
  await page.evaluate(() => { cheap = true; }); await sleep(300);
  const cap = await count(3000);
  ok = say(cap.rafPerSecond > 45 && cap.perSecond <= 30.5 && cap.perSecond >= 24 && cap.minGap >= 30.9 && cap.shadows <= Math.ceil(cap.frames / 4) + 1,
    `hero, the cap itself (frames counted but not drawn, so the page gets ${cap.rafPerSecond} animation frames a second): ${cap.frames} frames in 3 s, ${cap.perSecond} a second; shortest gap ${cap.minGap} ms; shadow refresh asked for in ${cap.shadows} of them`) && ok;
  await page.evaluate(() => { cheap = false; }); await sleep(200);
  await page.evaluate(() => pg.camp.setRunning(false)); await sleep(150);
  const paused = await count(2000);
  await page.evaluate(() => pg.camp.setRunning(true)); await sleep(300);
  const resumed = await count(700);
  ok = say(paused.frames === 0 && resumed.frames > 0, `setRunning(false): ${paused.frames} frames in 2 s; setRunning(true): ${resumed.frames} frames in the next 0.7 s`) && ok;
  await page.evaluate(() => { document.querySelector('main').scrollTop = 1800; }); await sleep(400);
  const off = await count(2000);
  await page.evaluate(() => { document.querySelector('main').scrollTop = 0; }); await sleep(400);
  const on = await count(700);
  ok = say(off.frames === 0 && on.frames > 0, `scrolled off screen: ${off.frames} frames in 2 s; scrolled back: ${on.frames} frames in the next 0.7 s`) && ok;
  // a hidden tab: a second tab in front first; headless Chromium may keep the first one "visible", then the hidden state is emulated
  const other = await ctx.newPage(); await other.goto('about:blank'); await other.bringToFront(); await sleep(500);
  let how = 'another tab brought to the front', hidden = await page.evaluate(() => document.hidden);
  if (!hidden) {
    how = 'document.hidden emulated, because headless Chromium keeps a background tab visible';
    await page.evaluate(() => { window.hid = true; Object.defineProperty(document, 'hidden', { configurable: true, get: () => hid }); document.dispatchEvent(new Event('visibilitychange')); });
  }
  await sleep(300);
  const hid = await count(2000);
  if (hidden) await page.bringToFront(); else await page.evaluate(() => { hid = false; document.dispatchEvent(new Event('visibilitychange')); });
  await other.close(); await sleep(400);
  const shown = await count(700);
  ok = say(hid.frames === 0 && shown.frames > 0, `hidden page (${how}): ${hid.frames} frames in 2 s; shown again: ${shown.frames} frames in the next 0.7 s`) && ok;
  await page.evaluate(() => pg.set({ w: 260, h: 200, mode: 'full', top: 0, bottom: 0, rm: 0, bare: 0, month: 12, hour: 17 })); await sleep(500);
  const full = await count(3000);
  ok = say(full.frames > 0 && full.perSecond <= 61 && full.shadows <= Math.ceil(full.frames / 4) + 1, `full, running, really drawn: ${full.frames} frames in 3 s, ${full.perSecond} a second (the page gets ${full.rafPerSecond}); shortest gap ${full.minGap} ms; shadow map refreshed in ${full.shadows}`) && ok;
  await page.evaluate(() => { cheap = true; }); await sleep(300);
  const fcap = await count(3000);
  ok = say(fcap.rafPerSecond > 45 && fcap.perSecond <= 61 && fcap.perSecond > 40 && fcap.minGap >= 14.4 && fcap.shadows <= Math.ceil(fcap.frames / 4) + 1,
    `full, frames counted but not drawn (the page gets ${fcap.rafPerSecond} animation frames a second, a 60 Hz screen: the cap of 60 is met, a faster screen was not tried): ${fcap.frames} frames in 3 s, ${fcap.perSecond} a second; shortest gap ${fcap.minGap} ms; shadow refresh asked for in ${fcap.shadows}`) && ok;
  await page.close();

  page = await playground('preset=phone-hero&rm=1&month=12&hour=17');
  const still = await page.evaluate(async () => {
    const camp = pg.camp, wait = ms => new Promise(r => setTimeout(r, ms)), f = () => camp.info().frames, o = {};
    await wait(300); let a = f(); await wait(2000); o.idle = f() - a;
    a = f(); camp.update({ ...pg.state(), score: 60 }); o.change = f() - a; a = f(); camp.update({ ...pg.state(), score: 60 }); camp.update({ ...pg.state(), score: 60 }); o.same = f() - a;
    camp.setRunning(false); a = f(); camp.update({ ...pg.state(), score: 80 }); await wait(300); o.paused = f() - a; camp.setRunning(true); await wait(100); o.resumed = f() - a;
    return o;
  });
  await page.close();
  return say(still.idle === 0 && still.change === 1 && still.same === 0 && still.paused === 0 && still.resumed === 1,
    `reduced motion: ${still.idle} frames in 2 s with nothing changing; ${still.change} frame for a changed score, ${still.same} for the same state twice more; a change while paused draws ${still.paused}, and ${still.resumed} once running again`) && ok;
};

/* the full view by hand: wording of the tags, selecting by tag and by object, Open, back to the overview, orbit limits, keyboard */
CHECKS.tags = async () => {
  let ok = true;
  const page = await playground('w=760&h=600&mode=full&top=62&bottom=0&month=12&hour=17');
  const SIZE = 'w=760&h=600&mode=full&top=62&bottom=0&month=12&hour=17';
  const texts = async q => { await show(page, `${SIZE}&${q}`); return page.evaluate(() => Object.fromEntries(chk.tags().map(t => [t.name, t.text]))); };
  const WORDS = [
    ['', { score: 'Camp 70 · 24 to go', streak: '12 day streak', credits: '38 min left', you: 'Resting', cantmiss: "3 can't miss", emails: '2 emails to answer' }],
    ['score=70&streak=0&credits=0&overdue=1&emails=1', { score: 'Camp 70 reached', streak: 'Fire is out', credits: 'Lanterns out', you: 'Resting', cantmiss: "3 can't miss · 1 overdue", emails: '1 email to answer' }],
    ['score=100&streak=1&credits=-15&cantmiss=0&emails=0&session=DEEP&mins=37', { score: 'Summit reached', streak: '1 day streak', credits: 'Lanterns out', you: 'Deep · 0h37 · Draft the lab report intro' }],
    ['goal=50&score=19.4&credits=9.9&session=FOCUS&mins=125&label=Read%20chapter%204', { score: 'Camp 50 · 31 to go', streak: '12 day streak', credits: '9 min left', you: 'Focus · 2h05 · Read chapter 4', cantmiss: "3 can't miss", emails: '2 emails to answer' }],
    ['session=LIGHT&mins=0&label=', { score: 'Camp 70 · 24 to go', streak: '12 day streak', credits: '38 min left', you: 'Light · 0h00', cantmiss: "3 can't miss", emails: '2 emails to answer' }],
  ];
  let right = 0;
  for (const [q, want] of WORDS) { const got = await texts(q); if (JSON.stringify(got, Object.keys(want).sort()) === JSON.stringify(want, Object.keys(want).sort()) && Object.keys(got).length === Object.keys(want).length) right++; else ok = say(false, `tag wording for "${q}": ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`); }
  const unknown = await texts('unknown=1');
  ok = say(right === WORDS.length, `wording: ${right} of ${WORDS.length} states read exactly as the README has it, e.g. ${JSON.stringify(WORDS[2][1])}; with every field unknown (session null) the tags are ${JSON.stringify(unknown)}`) && ok;

  await show(page, `${SIZE}&session=DEEP&mins=37&score=46`);
  const sel = () => page.evaluate(() => { const p = pg.camp.debug.probe(), t = chk.tags(), on = t.find(x => x.on); return { sel: p.sel, dist: p.dist, on: on || null, judge: chk.judge({ tags: true, quick: true }).bad, expanded: [...document.querySelectorAll('.b3d-tag [aria-expanded="true"]')].map(e => e.dataset.tag), onTag: pg.tags.slice() }; });
  const far = (await sel()).dist;
  let picked = 0, opened = 0, lines = 0, apart = 0, released = 0; const sample = {};
  for (const name of ['score', 'streak', 'credits', 'you', 'cantmiss', 'emails']) {
    await page.click(`.b3d-tag [data-tag="${name}"]`); await sleep(120);
    const s = await sel();
    if (s.sel === name && s.on && s.on.name === name && s.expanded.join() === name && s.on.open && s.dist < far) picked++; else say(false, `selecting ${name}: ${JSON.stringify(s).slice(0, 300)}`);
    if (s.on && s.on.line) { lines++; sample[name] = s.on.line; }
    if (!s.judge.length) apart++; else say(false, `selected ${name}: ${s.judge.join('; ')}`);
    await page.click(`.b3d-tag .b3d-open[data-open="${name}"]`); await sleep(60);
    if ((await sel()).onTag.slice(-1)[0] === name) opened++;
    await page.click(`.b3d-tag [data-tag="${name}"]`); await sleep(120);              // the same tag again: let go, back to the overview
    const r = await sel();
    if (r.sel === null && !r.on && !r.expanded.length && Math.abs(r.dist - far) < 0.5) released++; else say(false, `letting go of ${name}: ${JSON.stringify(r).slice(0, 300)}`);
  }
  const called = (await sel()).onTag;
  ok = say(picked === 6 && opened === 6 && lines === 6 && apart === 6 && released === 6 && called.length === 6,
    `selecting: ${picked} of 6 tags select on a press (the camera moves in, the tag grows, aria-expanded), ${lines} show their detail line (${JSON.stringify(sample.you)}, ${JSON.stringify(sample.streak)}), ${apart} layouts stay inside and apart; `
    + `"Open" called onTag with the right name ${opened} times (${called.join(', ')}); a second press lets go and the overview returns ${released} times`) && ok;
  // a double tap counts once: the tag opens and stays open, and "Open", which the first tap may have put under the finger, is not pressed
  let once = 0;
  for (const name of ['score', 'streak', 'credits', 'you', 'cantmiss', 'emails']) {
    const at = await page.locator(`.b3d-tag [data-tag="${name}"]`).boundingBox();
    await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2); await sleep(150);
    const s = await sel();
    if (s.sel === name && s.expanded.join() === name && s.onTag.length === called.length) once++; else say(false, `a double tap on ${name}: ${JSON.stringify(s).slice(0, 300)}`);
    await sleep(500); await page.click(`.b3d-tag [data-tag="${name}"]`); await sleep(120);   // later, the same place again: that is a press of its own and lets go
  }
  ok = say(once === 6 && (await sel()).sel === null, `a double tap counts once: ${once} of 6 tags open and stay open, "Open" is not pressed; a press at the same place a moment later lets go`) && ok;
  const box = await page.locator('#frame').boundingBox();
  // empty ground: a point of the picture low down, off every tag and far from every thing
  const ground = () => page.evaluate(() => { const r = pg.host.getBoundingClientRect(); for (const dy of [14, 30, 50]) for (const fx of [0.04, 0.96, 0.12, 0.88, 0.5]) { const x = r.left + r.width * fx, y = r.bottom - dy, e = document.elementFromPoint(x, y); if (e && e.closest('.b3d-root') && !e.closest('.b3d-tag')) return [x, y]; } return null; });
  await page.click('.b3d-tag [data-tag="streak"]'); await sleep(120);
  const before = (await sel()).sel;
  await page.mouse.click(...await ground()); await sleep(150);
  const overview = await sel();
  // taps on the things themselves, at points a person would call "the fire", "the hiker" ...: worked out here from where the
  // things stand in the world, not from the module's own tap targets
  const THINGS = [['streak', 'the flames', 'FIRE', 0.5], ['you', 'the hiker', 'hikerPos', 1.0], ['score', 'the flag on the summit', 'SUMMIT', 2.4], ['score', 'the camp it aims for', 'score', -1.7],
    ['cantmiss', 'the notice board', 'cantmiss', -1.2], ['emails', 'the mailbox', 'emails', -0.8], ['credits', 'the lanterns', 'credits', -0.5]];
  const got = [];
  for (const [want, what, from, up] of THINGS) {
    const at = await page.evaluate(([from, up]) => {
      const d = pg.camp.debug, c = d.world.camp, src = c[from] || c.anchors[from].p, v = new d.THREE.Vector3(src.x, src.y + up * (from === 'hikerPos' ? c.hiker.scale : 1), src.z).project(d.camera), p = d.probe();
      const x = (v.x * 0.5 + 0.5) * p.w, y = (0.5 - v.y * 0.5) * p.h, r = pg.host.getBoundingClientRect(), e = document.elementFromPoint(r.left + x, r.top + y);
      return { x: r.left + x, y: r.top + y, tag: e && e.closest('.b3d-tag') ? e.closest('.b3d-tag').querySelector('[data-tag]').dataset.tag : null };
    }, [from, up]);
    await page.mouse.click(at.x, at.y); await sleep(150);
    const s = await sel();
    got.push(`${what}: ${s.sel}${at.tag ? ' (a tag lay over it: ' + at.tag + ')' : ''}`);
    if (s.sel !== want || at.tag) ok = say(false, `a tap on ${what} at ${Math.round(at.x - box.x)},${Math.round(at.y - box.y)} selects ${s.sel}, not ${want}${at.tag ? '; the tag of ' + at.tag + ' covers that point' : ''}`);
    await page.mouse.click(...await ground()); await sleep(150);
  }
  const end = await sel();
  ok = say(before === 'streak' && overview.sel === null && Math.abs(overview.dist - far) < 0.5 && end.sel === null,
    `a tap on empty ground returns to the overview (selection ${overview.sel}, distance ${overview.dist} as before ${far}); taps on the things themselves select: ${got.join('; ')}`) && ok;

  // keyboard, hit size, text that looks like markup, the clock in "you"
  await page.focus('.b3d-tag [data-tag="score"]'); await page.keyboard.press('Enter'); await sleep(100);
  const k1 = (await sel()).sel; await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await sleep(60);
  const k2 = await page.evaluate(() => ({ last: pg.tags.slice(-1)[0], focus: document.activeElement.className }));
  await page.mouse.click(...await ground()); await sleep(150);
  const hit = await page.evaluate(() => {
    const h = pg.host.getBoundingClientRect(), out = { n: 0, small: [] };
    for (const t of chk.tags()) { out.n++;
      const cx = h.left + t.x + t.w / 2, top = document.elementFromPoint(cx, h.top + t.y - 3), bottom = document.elementFromPoint(cx, h.top + t.y + t.h + 3);
      const is = e => !!e && !!e.closest('.b3d-tag') && e.closest('.b3d-tag').querySelector('[data-tag]').dataset.tag === t.name;
      if (!is(top) || !is(bottom) || t.w < 44 || t.h + 8 < 44) out.small.push(t.name + ' ' + Math.round(t.w) + 'x' + Math.round(t.h)); }
    return out;
  });
  ok = say(k1 === 'score' && k2.last === 'score' && hit.n === 6 && !hit.small.length, `keyboard: Enter on a focused tag selects it (${k1}), Tab and Enter press its Open (onTag "${k2.last}"); hit size: ${hit.n} tags are 36 px tall to look at and answer 3 px above and below that (44 px)${hit.small.length ? ' EXCEPT ' + hit.small.join(', ') : ''}`) && ok;
  const xss = await page.evaluate(async () => {
    const camp = pg.camp, evil = '<img src=x onerror="window.hacked=1"><b>bold</b>', now = pg.state().now;
    camp.update({ ...pg.state(), session: { energy: 'DEEP', label: evil, startedAt: now - 37 * 60000 - 58600 }, detail: { you: evil, streak: evil } });
    document.querySelector('.b3d-tag [data-tag="you"]').click();
    await new Promise(r => setTimeout(r, 150));
    const root = document.querySelector('.b3d-root'), you = chk.tags().find(t => t.name === 'you'), o = { text: you.text, line: you.line, markup: root.querySelectorAll('img, b, script').length, hacked: !!window.hacked };
    await new Promise(r => setTimeout(r, 2200));
    o.later = chk.tags().find(t => t.name === 'you').text;
    return o;
  });
  ok = say(xss.markup === 0 && !xss.hacked && xss.text.includes('<img') && /0h37/.test(xss.text) && /0h38/.test(xss.later), `text from the state stays text: a label of HTML shows as ${JSON.stringify(xss.text.slice(0, 44))}…, ${xss.markup} elements came of it; the clock in the tag ticked from 0h37 to ${(xss.later.match(/\dh\d\d/) || [])[0]} by itself`) && ok;

  // orbit and zoom by hand, to their stops
  await show(page, `${SIZE}`);
  const drag = async (dx, dy) => { const x = box.x + 40, y = box.y + box.height - 60; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2); await page.mouse.move(x + dx, y + dy); await page.mouse.up(); await sleep(120); return page.evaluate(() => { const p = pg.camp.debug.probe(); return [p.az, p.pitch, p.zoom]; }); };
  const left = await drag(-600, 0), right2 = await drag(1200, 0), up = await drag(0, 700), down = await drag(0, -1400);
  await page.mouse.move(box.x + 380, box.y + 400); await page.mouse.wheel(0, -3000); await sleep(150);
  const zin = await page.evaluate(() => pg.camp.debug.probe().zoom);
  await page.mouse.wheel(0, 6000); await sleep(150);
  const zout = await page.evaluate(() => pg.camp.debug.probe().zoom);
  await page.close();
  return say(Math.abs(left[0] - 50) < 0.1 && Math.abs(right2[0] + 50) < 0.1 && Math.abs(up[1] - 28) < 0.1 && Math.abs(down[1] - 4) < 0.1 && Math.abs(zin - 2.2) < 0.01 && Math.abs(zout - 0.82) < 0.01,
    `orbit by dragging stops at ${left[0]} and ${right2[0]} degrees round, ${down[1]} and ${up[1]} degrees up; the wheel zooms between ${zout} and ${zin}`) && ok;
};

/* "No allocations inside the frame loop". The scene's code creates no object, array, closure or string in a frame; that is
   read from the source. What can be measured is the browser's own sampling of every allocation while the loop runs, booked to
   the file whose code asked for the memory. In Chromium that is not zero: its engine parks a fraction on the heap whenever
   one is handed to a function it did not build in (12 bytes each; the sampler's totals were checked against loops that
   allocate a known amount). The loop first runs 2500 frames so that the engine has compiled it; frames are counted, not
   drawn, and come as fast as timers go. This check is a guard: it fails when a frame allocates more than those numbers. */
CHECKS.alloc = async () => {
  let ok = true;
  const RUNS = [
    ['hero, winter dusk, everything on', 'w=260&h=200&mode=hero&top=0&bottom=0&rm=0&month=12&hour=17&tier=4&' + EVERYTHING],
    ['hero, summer night, everything on', 'w=260&h=200&mode=hero&top=0&bottom=0&rm=0&month=7&hour=22&tier=4&' + EVERYTHING],
    ['full, winter noon, camera at rest', 'w=260&h=200&mode=full&top=0&bottom=0&rm=0&month=12&hour=12&tier=4&' + EVERYTHING],
  ];
  for (const [name, q] of RUNS) {
    const page = await playground(q), cdp = await ctx.newCDPSession(page);
    // added as a script of the page, so that what the harness and its timers allocate is booked to the page, not to the scene
    await page.addScriptTag({ content: `{
      const r = pg.camp.debug.renderer; r.render = () => { r.shadowMap.needsUpdate = false; };
      let clock = performance.now();                                           // animation frames 34 ms apart by their own clock
      window.requestAnimationFrame = cb => setTimeout(() => { clock += 34; cb(clock); }, 0); window.cancelAnimationFrame = clearTimeout;
      pg.camp.setRunning(false); pg.camp.setRunning(true);
    }` });
    const frames = () => page.evaluate(() => pg.camp.info().frames), until = async n => { for (let i = 0; i < 400 && await frames() < n; i++) await sleep(100); };
    const f0 = await frames(); await until(f0 + 2500);
    await cdp.send('HeapProfiler.enable');
    await cdp.send('HeapProfiler.startSampling', { samplingInterval: 64, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    const f1 = await frames(); await until(f1 + 1000);
    const f2 = await frames();
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    await page.close();
    // every sampled allocation goes to the nearest function up its call stack that has a file
    const by = { scene: 0, three: 0, other: 0 }, fn = new Map();
    const walk = (node, own) => {
      const u = node.callFrame.url || '';
      if (u) own = /\/scene3d\//.test(u) ? `${u.split('/').pop()}:${node.callFrame.lineNumber + 1} ${node.callFrame.functionName || '(anonymous)'}` : /\/vendor\/three\//.test(u) ? 'three' : 'other';
      else if (/^window\./.test(node.callFrame.functionName)) own = 'other';   // this script's own wrappers round the timers (see spy): they note a call stack each time
      if (node.selfSize) { if (own === 'three' || own === 'other') by[own] += node.selfSize; else { by.scene += node.selfSize; fn.set(own, (fn.get(own) || 0) + node.selfSize); } }
      for (const c of node.children || []) walk(c, own);
    };
    walk(profile.head, 'other');
    const n = Math.max(1, f2 - f1), per = k => Math.round(by[k] / n), top = [...fn].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${Math.round(v / n)}`).join(', ');
    ok = say(n >= 1000 && per('scene') <= 12000, `${name}: ${n} frames sampled after ${f1 - f0} to warm up; bytes allocated per frame while the scene's own code runs: ${per('scene')}${top ? ' (' + top + ')' : ''}; `
      + `in three.js, its drawing left out: ${per('three')}; in the page and the harness: ${per('other')}`) && ok;
  }
  return ok;
};

/* ---------- main ---------- */
try {
  if (cmd === 'shot' || cmd === 'sheet') {
    if (!opt.q.length) opt.q.push('preset=phone-hero');
    await open(); await shots();
  } else if (cmd === 'check') {
    if (rest[0] === 'list') { console.log(Object.keys(CHECKS).join('\n')); process.exit(0); }
    const names = !rest.length || rest[0] === 'all' ? Object.keys(CHECKS) : rest;
    for (const n of names) if (!CHECKS[n]) { console.error(`Unknown check: ${n}. Use: ${Object.keys(CHECKS).join(', ')}`); process.exit(2); }
    await open();
    for (const n of names) {
      const t0 = Date.now(), before = problems.length;
      let ok = false;
      try { ok = await CHECKS[n](); } catch (e) { problems.push(`check ${n} threw: ${String(e.stack || e).split('\n').slice(0, 3).join(' | ')}`); }
      if (!ok) problems.push(`check ${n} failed`);
      console.log(`${ok && problems.length === before ? 'PASS' : 'FAIL'} ${n}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    }
  } else { console.log('Usage: node preview/scene-shot.mjs shot|sheet|check ...  (see the top of this file)'); }
} catch (e) { problems.push(String(e.stack || e).split('\n').slice(0, 4).join(' | ')); }
await close();
for (const p of [...new Set(problems)]) console.log('PROBLEM ' + p);
process.exitCode = problems.length ? 1 : 0;
