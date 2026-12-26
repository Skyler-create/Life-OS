// scene3d/tags.js: the DOM side of the basecamp. The style sheet, and the layer of the full view: tags that are real buttons
// pinned to things in the world, kept inside the free rectangle and off each other; a drag orbits, the wheel or a pinch
// zooms, a tap picks. In hero mode the layer is hidden and no listener is attached: the picture takes no input at all.
import * as THREE from '../vendor/three/three.module.min.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const DEG = Math.PI / 180;
const AZ_MAX = 50 * DEG, PITCH_MIN = 4 * DEG, PITCH_MAX = 28 * DEG, ZOOM_MIN = 0.82, ZOOM_MAX = 2.2;
const PRIORITY = ['you', 'streak', 'score', 'credits', 'cantmiss', 'emails'];      // who gets the best spot when tags crowd
const DOT = { score: '#FBBF24', streak: '#FF8A3D', credits: '#FFD27A', you: '#F4ECE1', cantmiss: '#F4ECE1', emails: '#9FB4F2' };
const ENERGY_NAME = { DEEP: 'Deep', FOCUS: 'Focus', LIGHT: 'Light' }, ENERGY_DOT = { DEEP: '#818CF8', FOCUS: '#FBBF24', LIGHT: '#6EE7B7' };
const HIT = 4;                                // tags are 36px tall to look at and 44px to hit

/* Every selector sits under .b3d-root. The font is the app's (Fredoka is loaded there); nothing is fetched here. */
export const CSS = `
.b3d-root{position:absolute;inset:0;overflow:hidden;pointer-events:none;-webkit-user-select:none;user-select:none}
.b3d-root canvas{position:absolute;left:0;top:0;width:100%;height:100%;display:block}
.b3d-root.b3d-full{pointer-events:auto;touch-action:none;cursor:grab}
.b3d-root.b3d-full.b3d-drag{cursor:grabbing}
.b3d-root .b3d-tags{position:absolute;inset:0;display:none;font:600 14px/1.2 'Fredoka',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#F4ECE1}
.b3d-root.b3d-full .b3d-tags{display:block}
.b3d-root .b3d-tag{position:absolute;left:0;top:0;display:flex;align-items:center;box-sizing:border-box;border-radius:18px;background:rgba(26,18,15,.9);box-shadow:0 2px 0 rgba(0,0,0,.35);opacity:0;visibility:hidden;transition:opacity .2s,background-color .2s;cursor:default}
.b3d-root .b3d-tag.b3d-show{opacity:1;visibility:visible}
.b3d-root .b3d-tag button{font:inherit;color:inherit;background:none;border:0;margin:0;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.b3d-root .b3d-tag button:focus-visible{outline:3px solid #FBBF24;outline-offset:2px}
.b3d-root .b3d-tag [data-tag]{position:relative;display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;column-gap:8px;min-width:44px;min-height:36px;padding:0 14px 0 12px;border-radius:18px;text-align:left}
.b3d-root .b3d-tag [data-tag]::after{content:"";position:absolute;inset:-${HIT}px}
.b3d-root .b3d-tag i{width:8px;height:8px;border-radius:50%;background:#F4ECE1}
.b3d-root .b3d-tag span,.b3d-root .b3d-tag small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.b3d-root .b3d-tag small{display:none;grid-column:2;font-weight:400;font-size:13px;opacity:.82;margin-top:2px}
.b3d-root .b3d-tag .b3d-open{display:none;flex:none;min-width:64px;min-height:44px;margin:6px 6px 6px 0;padding:0 16px;border-radius:14px;background:#E1251B;color:#fff;box-shadow:0 2px 0 rgba(0,0,0,.3)}
.b3d-root .b3d-tag.b3d-on{background:#F4ECE1;color:#211B17;z-index:2}
.b3d-root .b3d-tag.b3d-on [data-tag]{min-height:56px;padding-top:6px;padding-bottom:6px}
.b3d-root .b3d-tag.b3d-on small:not(:empty){display:block}
.b3d-root .b3d-tag.b3d-on .b3d-open{display:block}
.b3d-root .b3d-pin{position:absolute;left:0;top:0;height:2px;margin-top:-1px;border-radius:1px;transform-origin:0 50%;background:rgba(244,236,225,.62);opacity:0;pointer-events:none;transition:opacity .2s}
.b3d-root .b3d-pin.b3d-show{opacity:1}
.b3d-root .b3d-pin::before{content:"";position:absolute;left:-4px;top:-3px;width:8px;height:8px;border-radius:50%;background:#F4ECE1;box-shadow:0 0 0 2px rgba(26,18,15,.45)}
.b3d-root.b3d-still .b3d-tag,.b3d-root.b3d-still .b3d-pin{transition:none}
@media (prefers-reduced-motion: reduce){.b3d-root .b3d-tag,.b3d-root .b3d-pin{transition:none}}
`;

/* the words of a tag, '' when the state has nothing to say (README, "Tag wording") */
function words(name, T, nowMs) {
  if (name === 'score') {
    if (T.score === undefined) return '';
    return T.score >= 100 ? 'Summit reached' : T.score >= T.goal ? `Camp ${T.goal} reached` : `Camp ${T.goal} · ${Math.max(1, Math.ceil(T.goal - T.score))} to go`;
  }
  if (name === 'streak') return T.streak === undefined ? '' : T.streak > 0 ? `${T.streak} day streak` : 'Fire is out';
  if (name === 'credits') return T.credits === undefined ? '' : T.credits >= 1 ? `${Math.floor(T.credits)} min left` : 'Lanterns out';
  if (name === 'you') {
    if (T.session === undefined) return '';
    if (T.session === null) return 'Resting';
    const q = T.session, parts = [];
    if (ENERGY_NAME[q.energy]) parts.push(ENERGY_NAME[q.energy]);
    if (q.startedAt !== undefined) { const m = clamp(Math.floor((nowMs - q.startedAt) / 60000), 0, 5999); parts.push(`${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`); }
    if (q.label) parts.push(q.label);
    return parts.join(' · ') || 'Climbing';
  }
  if (name === 'cantmiss') return T.cantMiss > 0 ? `${T.cantMiss} can't miss` + (T.overdue > 0 ? ` · ${T.overdue} overdue` : '') : '';
  if (name === 'emails') return T.emails > 0 ? `${T.emails} email${T.emails === 1 ? '' : 's'} to answer` : '';
  return '';
}

export function createTags(root, o) {
  const { camp, view } = o;
  const layer = document.createElement('div');
  layer.className = 'b3d-tags';
  if (o.reduced) root.classList.add('b3d-still');
  const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  const tags = o.names.map(name => {
    const box = el('div', 'b3d-tag'), btn = el('button'), dot = el('i'), title = el('span'), detail = el('small'), open = el('button', 'b3d-open'), pin = el('div', 'b3d-pin');
    btn.type = open.type = 'button'; btn.dataset.tag = name; open.dataset.open = name; open.textContent = 'Open';
    btn.setAttribute('aria-expanded', 'false'); dot.style.background = DOT[name];
    btn.append(dot, title, detail); box.append(btn, open); layer.append(pin, box);
    return { name, box, btn, dot, title, detail, open, pin, on: false, sel: false, text: '', line: '', dirty: true, w: 0, h: 0,
      ax: 0, ay: 0, seen: false, want: false, reach: 20, bx0: 0, by0: 0, bx1: 0, by1: 0,           // where it points, and the patch its thing covers
      spot: 0, x: -1, y: -1, pinX: -1, pinY: -1, pinA: 0, pinL: -1, shown: false, pinShown: false };  // what was last written to the DOM
  });
  const byName = {}; for (const t of tags) byName[t.name] = t;
  root.appendChild(layer);

  let full = false, last = null, ticker = 0, W = 1, H = 1, maxW = 0, cam = null, movedAt = -1e9;
  const v3 = new THREE.Vector3();
  const nowMs = () => last ? last.now0 + (performance.now() - last.perf0) : Date.now();

  /* texts and which tags exist; called when the state changes and once a minute while a session runs */
  function sync(T) {
    last = T;
    for (const t of tags) {
      const text = words(t.name, T, nowMs()), line = text && T.detail[t.name] || '';
      if (text !== t.text) { t.text = text; t.title.textContent = text; t.dirty = true; }       // textContent: the label comes from the app's data
      if (line !== t.line) { t.line = line; t.detail.textContent = line; t.dirty = true; }
      t.on = text !== '';
      if (t.name === 'you') t.dot.style.background = T.session && ENERGY_DOT[T.session.energy] || DOT.you;
      if (t.name === 'cantmiss') t.dot.style.background = T.overdue > 0 ? '#E1251B' : DOT.cantmiss;
    }
    if (view.sel && !byName[view.sel].on) o.select(null);
    clearTimeout(ticker); ticker = 0;
    if (full && T.session && T.session.startedAt !== undefined) {
      const into = ((nowMs() - T.session.startedAt) % 60000 + 60000) % 60000;
      ticker = setTimeout(() => { ticker = 0; sync(last); solve(); }, 60000 - into + 40);        // the timer in "you" ticks over
    }
  }

  /* where each tag points on screen; then they are laid out */
  function frame(camera, _view, w, h) {
    if (!full) return;
    W = w; H = h; cam = camera;
    for (let i = 0; i < tags.length; i++) {
      const t = tags[i];
      if (!t.on) continue;
      v3.copy(camp.anchors[t.name].p).project(camera);
      t.seen = v3.z > -1 && v3.z < 1;
      t.ax = (v3.x * 0.5 + 0.5) * W; t.ay = (0.5 - v3.y * 0.5) * H;
    }
    solve();
  }

  /* Layout. Each tag tries a list of spots round the point it names (above first, then beside, then below, then further
     out) and takes the one that covers least: other tags count most, then the things the tags name. The spot it had last
     frame is tried first and keeps a small advantage, so tags do not hop about while the camera moves. */
  const placed = [];                               // the boxes taken so far in one pass; the objects are kept and used again
  let nPlaced = 0;
  const SPOT = [];                                 // [across, up]: across 0 centred, 1 and -1 shifted, 2 and -2 clear to one side; up 0 above, 0.5 beside, negative below
  for (const c of [0, 1, -1]) SPOT.push([c, 0]);
  SPOT.push([2, 0.5], [-2, 0.5], [2, 0], [-2, 0]);
  for (const r of [-1, 1, -2, 2, -3, 3, -4, 4, -5, 5]) for (const c of [0, 1, -1, 2, -2]) SPOT.push([c, r]);
  const SPOTS = SPOT.length;
  function spot(t, k, bw, bh, out) {
    const col = SPOT[k][0], row = SPOT[k][1], side = Math.max(16, t.reach * 0.8 + 6);
    out.y = row === 0.5 ? t.ay - bh / 2 : row >= 0 ? t.ay - 12 - bh - row * (bh + 2) : t.ay + 16 + (-row - 1) * (bh + 2);
    out.x = col === 0 ? t.ax - bw / 2 : col === 1 ? t.ax - 20 : col === -1 ? t.ax - bw + 20 : col === 2 ? t.ax + side : t.ax - bw - side;
  }
  const cover = (x, y, w, h, bx0, by0, bx1, by1) => { const ox = Math.min(x + w, bx1) - Math.max(x, bx0), oy = Math.min(y + h, by1) - Math.max(y, by0); return ox > 0 && oy > 0 ? ox * oy : 0; };
  const cand = { x: 0, y: 0 };
  function solve() {
    if (!full) return;
    const x0 = view.fx0 + 4, y0 = view.fy0 + 4, x1 = view.fx1 - 4, y1 = view.fy1 - 4;
    const room = Math.max(120, Math.round(x1 - x0 - 2 * HIT));
    if (room !== maxW) { maxW = room; for (const t of tags) { t.box.style.maxWidth = room + 'px'; t.dirty = true; } }
    // who shows, and the patch of picture each named thing takes up (it hangs a little below the point its tag names)
    for (let i = 0; i < tags.length; i++) {
      const t = tags[i], sel = view.sel === t.name;
      const inside = t.ax >= view.fx0 - 4 && t.ax <= view.fx1 + 4 && t.ay >= view.fy0 - 4 && t.ay <= view.fy1 + 40;
      t.want = t.on && t.seen && (sel || inside);                                     // a tag points at a thing: no thing in the picture, no tag
      if (t.want) {
        const a = camp.anchors[t.name], reach = t.reach = clamp(a.r / (o.worldPerPx(a.p) || 1), 12, 70);
        t.bx0 = t.ax - reach * 0.8; t.bx1 = t.ax + reach * 0.8; t.by0 = t.ay - 2; t.by1 = t.ay + reach * 1.5;
      }
    }
    nPlaced = 0;
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < PRIORITY.length; i++) {
      const t = byName[PRIORITY[i]], sel = view.sel === t.name, show = t.want;
      if ((pass === 0) !== sel) continue;                                              // the selected tag is placed first
      if (sel !== t.sel) { t.sel = sel; t.box.classList.toggle('b3d-on', sel); t.btn.setAttribute('aria-expanded', sel ? 'true' : 'false'); t.dirty = true; movedAt = performance.now(); }
      if (show !== t.shown) { t.shown = show; t.box.classList.toggle('b3d-show', show); }
      if (!show) { if (t.pinShown) { t.pinShown = false; t.pin.classList.remove('b3d-show'); } continue; }
      if (t.dirty) { t.dirty = false; t.w = t.box.offsetWidth; t.h = t.box.offsetHeight; }
      const bw = t.w + 2 * HIT, bh = t.h + 2 * HIT;
      let best = 0, bestX = 0, bestY = 0, bestCost = Infinity;
      for (let n = -1; n < SPOTS && bestCost > 0; n++) {
        const k = n < 0 ? t.spot : n;
        if (n >= 0 && k === t.spot) continue;
        spot(t, k, bw, bh, cand);
        const x = clamp(cand.x, x0, Math.max(x0, x1 - bw)), y = clamp(cand.y, y0, Math.max(y0, y1 - bh));
        let cost = 0;
        for (let j = 0; j < nPlaced; j++) { const p = placed[j], over = cover(x, y, bw, bh, p.x, p.y, p.x + p.w, p.y + p.h); if (over > 0) cost += 1e6 + over * 100; }   // tags never share room if any spot avoids it
        for (let j = 0; j < tags.length; j++) { const q = tags[j]; if (q.want) cost += cover(x, y, bw, bh, q.bx0, q.by0, q.bx1, q.by1) * (q === t ? 1.5 : 1); }
        if (cost > 0) cost += n < 0 ? 0 : 60 + k * 4;                                     // the old spot is kept unless another is clearly better
        if (cost < bestCost) { bestCost = cost; best = k; bestX = x; bestY = y; }
      }
      t.spot = best;
      if (bestCost >= 1e6) {
        // crowded (a small room, zoomed far out): every spot near the thing lies on another tag. Take the free place closest to it
        let near = Infinity;
        for (let y = y0; y <= y1 - bh; y += 22) for (let x = x0; x <= x1 - bw; x += 36) {
          let free = true;
          for (let j = 0; j < nPlaced && free; j++) { const p = placed[j]; free = cover(x, y, bw, bh, p.x, p.y, p.x + p.w, p.y + p.h) === 0; }
          const far = free ? Math.hypot(x + bw / 2 - t.ax, y + bh / 2 - t.ay) : Infinity;
          if (far < near) { near = far; bestX = x; bestY = y; }
        }
      }
      const box = placed[nPlaced] || (placed[nPlaced] = { x: 0, y: 0, w: 0, h: 0 });
      box.x = bestX; box.y = bestY; box.w = bw; box.h = bh; nPlaced++;
      const x = Math.round(bestX + HIT), y = Math.round(bestY + HIT);
      if (x !== t.x || y !== t.y) { t.x = x; t.y = y; t.box.style.transform = `translate(${x}px,${y}px)`; }
      // the pin: a line from the thing to the nearest point of its tag
      const px = t.ax < x ? x : t.ax > x + t.w ? x + t.w : clamp(t.ax, x + 10, Math.max(x + 10, x + t.w - 10)), py = t.ay < y ? y : t.ay > y + t.h ? y + t.h : t.ay, len = Math.hypot(px - t.ax, py - t.ay);
      // compared as numbers (tenths of a pixel, thousandths of a radian): a pin that has not moved makes no string
      const pinOn = len > 7, pinX = Math.round(t.ax * 10), pinY = Math.round(t.ay * 10), pinA = Math.round(Math.atan2(py - t.ay, px - t.ax) * 1000), pinL = Math.round(len * 10);
      if (pinOn && (pinX !== t.pinX || pinY !== t.pinY || pinA !== t.pinA || pinL !== t.pinL)) {
        t.pinX = pinX; t.pinY = pinY; t.pinA = pinA; t.pinL = pinL;
        t.pin.style.transform = `translate(${pinX / 10}px,${pinY / 10}px) rotate(${pinA / 1000}rad)`; t.pin.style.width = pinL / 10 + 'px';
      }
      if (pinOn !== t.pinShown) { t.pinShown = pinOn; t.pin.classList.toggle('b3d-show', pinOn); }
    }
  }

  /* ----- input, full mode only ----- */
  const pointers = new Map();
  let drag = null, pinch = null;
  const spread = () => { const p = [...pointers.values()]; return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1; };
  function down(e) {
    if (e.target.closest('.b3d-tag') || (e.pointerType === 'mouse' && e.button !== 0)) return;   // a press on a tag is a button press
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { root.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
    if (pointers.size === 1) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, az: view.azTo, tilt: view.tiltTo, moved: false };
    else if (pointers.size === 2) { pinch = { d: spread(), zoom: view.zoomTo }; if (drag) drag.moved = true; }
  }
  function move(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (pinch && pointers.size >= 2) { view.zoomTo = clamp(pinch.zoom * spread() / pinch.d, ZOOM_MIN, ZOOM_MAX); o.redraw(); return; }
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved) { if (Math.hypot(dx, dy) < 6) return; drag.moved = true; root.classList.add('b3d-drag'); }
    view.azTo = clamp(drag.az - dx * 0.0045, -AZ_MAX, AZ_MAX);
    view.tiltTo = clamp(drag.tilt + dy * 0.003, PITCH_MIN - view.pitch0, PITCH_MAX - view.pitch0);
    o.redraw();
  }
  function up(e) {
    if (!pointers.delete(e.pointerId)) return;
    if (pinch) {
      pinch = null;
      const rest = pointers.entries().next().value;                                   // one finger stays down: it orbits on from where it is
      drag = rest ? { id: rest[0], x: rest[1].x, y: rest[1].y, az: view.azTo, tilt: view.tiltTo, moved: true } : null;
      return;
    }
    if (!drag || drag.id !== e.pointerId) return;
    const tap = !drag.moved && e.type === 'pointerup';
    drag = null; root.classList.remove('b3d-drag');
    if (tap && !twice(e)) pick(e.clientX, e.clientY);
  }
  function wheel(e) {
    e.preventDefault();
    view.zoomTo = clamp(view.zoomTo * Math.exp(-e.deltaY * (e.deltaMode ? 0.04 : e.ctrlKey ? 0.01 : 0.0014)), ZOOM_MIN, ZOOM_MAX);
    o.redraw();
  }
  /* A tap at the place of the last one, sooner than a person can have seen what that one did (a double tap, or a second
     try in a page that was busy), does nothing. The first has opened a tag, which grows, moves its neighbours and shows
     its Open button: the second would land on whatever came under the finger. The time is the event's own, not when it
     got its turn; movedAt is when the tags last showed a change of selection. */
  let tapAt = -1e9, tapX = 0, tapY = 0;
  const twice = e => {
    const t = Math.min(e.timeStamp, performance.now()), same = Math.hypot(e.clientX - tapX, e.clientY - tapY) < 32 && t - Math.max(tapAt, movedAt) < 350;
    tapAt = t; tapX = e.clientX; tapY = e.clientY;
    return same;
  };
  /* a tap on the picture: the thing under it, or nothing (back to the overview) */
  function pick(px, py) {
    const r = root.getBoundingClientRect(), x = px - r.left, y = py - r.top;
    let best = null, bestD = 1;
    for (let i = 0; i < tags.length && cam; i++) {
      const t = tags[i], a = camp.anchors[t.name];
      if (!t.on || !t.seen) continue;
      for (let k = 0; k < 2; k++) {
        const c = k ? a.c2 : a.c;                                                      // the thing's middle; some have a second one
        if (!c) continue;
        v3.copy(c).project(cam);
        if (!(v3.z > -1 && v3.z < 1)) continue;
        const reach = Math.max(24, a.r / (o.worldPerPx(c) || 1)), d = Math.hypot(x - (v3.x * 0.5 + 0.5) * W, y - (0.5 - v3.y * 0.5) * H) / reach;
        if (d < bestD) { bestD = d; best = t.name; }
      }
    }
    o.select(best);
  }
  function click(e) {
    const b = e.target.closest('button');
    if (!b || !layer.contains(b)) return;
    if (!e.detail) tapX = -1e9;                                                  // a press by keyboard always counts, and what it changes is not held against the next tap
    else if (twice(e)) return;
    if (b.dataset.open) { if (o.onTag) o.onTag(b.dataset.open); }
    else if (b.dataset.tag) o.select(view.sel === b.dataset.tag ? null : b.dataset.tag);
  }
  const LISTEN = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['click', click]];
  function setMode(mode) {
    const on = mode === 'full';
    if (on === full) return;
    full = on;
    root.classList.toggle('b3d-full', full);
    for (const [type, fn] of LISTEN) root[full ? 'addEventListener' : 'removeEventListener'](type, fn);
    root[full ? 'addEventListener' : 'removeEventListener']('wheel', wheel, { passive: false });
    pointers.clear(); drag = pinch = null; root.classList.remove('b3d-drag');
    if (!full) { clearTimeout(ticker); ticker = 0; }
    for (const t of tags) {
      t.dirty = true; t.spot = 0;
      if (!full && t.sel) { t.sel = false; t.box.classList.remove('b3d-on'); t.btn.setAttribute('aria-expanded', 'false'); }   // closed with a tag open: the hidden layer does not keep it
    }
  }
  function destroy() {
    setMode('hero');
    clearTimeout(ticker); ticker = 0;
    root.classList.remove('b3d-still');
    layer.remove();
  }
  return { sync, frame, solve, setMode, destroy, layer };
}
