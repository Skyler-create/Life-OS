/* PREVIEW ONLY: stands in for scene3d/basecamp.js. Same API (scene3d/README.md), no WebGL: a flat sky on a 2D canvas, with the
   part of the host the app left free (insets) outlined, so a screenshot shows what the scene was told. `shot.mjs --scene stub` serves it.
   Every call is recorded in window.__campCalls as {fn, args, connected, slot, moved, t}: slot numbers the host's parents in the order
   they were seen, moved says the parent changed since the last frame. window.__campStub drives the callbacks from a test:
   __campStub.tag('score'), __campStub.lost(). Set window.__campStubOpts = {delay: ms, reject: true} before the page loads to slow
   mount() down or make it fail. */
const calls = window.__campCalls = window.__campCalls || [];
const TAGS = ['score', 'streak', 'credits', 'you', 'cantmiss', 'emails'];
const CSS = `.b3d-root{position:absolute;inset:0;overflow:hidden}.b3d-root canvas{display:block;width:100%;height:100%}
.b3d-root.b3d-full{touch-action:none}.b3d-root .b3d-tags{position:absolute;display:none;flex-direction:column;align-items:flex-start;gap:6px}
.b3d-root.b3d-full .b3d-tags{display:flex}.b3d-root .b3d-tags button{min-width:44px;min-height:44px;padding:0 14px;border-radius:22px;background:rgba(26,18,15,.86);color:#F4ECE1;font:600 14px/1.2 system-ui,sans-serif;text-align:left}
.b3d-root .b3d-tags button.b3d-open{background:#FF6A3D;color:#fff}.b3d-root .b3d-tags small{display:block;font-weight:400;opacity:.75}`;
const plain = v => JSON.parse(JSON.stringify(v, (k, x) => typeof x === 'function' ? '[function]' : x === undefined ? null : x));
const seen = new WeakMap(); let slots = 0;
const slotOf = p => { if (!p) return 0; if (!seen.has(p)) seen.set(p, ++slots); return seen.get(p); };

export function supported(){ calls.push({fn: 'supported', args: [], t: Math.round(performance.now())}); return true; }

export function mount(host, opts = {}){
  const o = window.__campStubOpts || {};
  let mode = opts.mode === 'full' ? 'full' : 'hero', insets = Object.assign({top: 0, right: 0, bottom: 0, left: 0}, opts.insets), running = false, state = {}, frames = 0, drawnIn = null, picked = null, dead = false;
  const rec = (fn, args, extra) => calls.push(Object.assign({fn, args: plain(args), connected: host.isConnected, slot: slotOf(host.parentNode), t: Math.round(performance.now())}, extra));
  rec('mount', [opts]);
  return new Promise((ok, bad) => setTimeout(() => {
    if (o.reject) return bad(new Error('preview stub: mount() was told to reject'));
    if (!document.getElementById('b3d-css')) document.head.appendChild(Object.assign(document.createElement('style'), {id: 'b3d-css', textContent: CSS}));
    const root = document.createElement('div'), cv = document.createElement('canvas'), tags = document.createElement('div');
    root.className = 'b3d-root'; root.setAttribute('role', 'img'); cv.setAttribute('aria-hidden', 'true'); tags.className = 'b3d-tags';
    root.append(cv, tags); host.appendChild(root);
    /* full mode: one button per tag the state has something for; a second press target, "Open", calls onTag */
    const words = n => { const s = state; return ({
      score: s.score == null ? null : s.score >= 100 ? 'Summit reached' : s.score >= (s.goal || 70) ? `Camp ${s.goal || 70} reached` : `Camp ${s.goal || 70} · ${(s.goal || 70) - s.score} to go`,
      streak: s.streak == null ? null : s.streak > 0 ? `${s.streak} day streak` : 'Fire is out',
      credits: s.credits == null ? null : s.credits > 0 ? `${s.credits} min left` : 'Lanterns out',
      you: s.session ? `${s.session.energy[0] + s.session.energy.slice(1).toLowerCase()} · ${s.session.label}` : 'Resting',
      cantmiss: s.cantMiss > 0 ? `${s.cantMiss} can't miss` + (s.overdue > 0 ? ` · ${s.overdue} overdue` : '') : null,
      emails: s.emails > 0 ? `${s.emails} email${s.emails === 1 ? '' : 's'} to answer` : null})[n]; };
    const layTags = () => {
      tags.style.left = insets.left + 12 + 'px'; tags.style.top = insets.top + 12 + 'px'; tags.textContent = '';
      if (mode !== 'full') return;
      TAGS.forEach(n => { const w = words(n); if (w == null) return;
        const b = document.createElement('button'); b.type = 'button'; b.dataset.tag = n; b.textContent = w;
        if (picked === n && (state.detail || {})[n]) b.appendChild(Object.assign(document.createElement('small'), {textContent: state.detail[n]}));
        b.onclick = () => { picked = picked === n ? null : n; layTags(); };
        tags.appendChild(b);
        if (picked === n) { const g = document.createElement('button'); g.type = 'button'; g.className = 'b3d-open'; g.dataset.open = n; g.textContent = 'Open'; g.onclick = () => opts.onTag && opts.onTag(n); tags.appendChild(g); }
      });
    };
    const draw = () => {
      const w = host.clientWidth, h = host.clientHeight; drawnIn = host.parentNode; frames++;
      root.classList.toggle('b3d-full', mode === 'full');
      root.setAttribute('aria-label', `Camp preview. Score ${state.score ?? 'unknown'}, streak ${state.streak ?? 'unknown'}.`);
      layTags();
      if (!w || !h) return;
      const k = Math.min(window.devicePixelRatio || 1, 2), x = cv.getContext('2d'); cv.width = Math.round(w * k); cv.height = Math.round(h * k); x.setTransform(k, 0, 0, k, 0, 0);
      const hr = new Date(state.now || Date.now()).getHours(), day = hr >= 8 && hr < 17, sky = x.createLinearGradient(0, 0, 0, h);   // a noon sky is the hard case for the text on top
      (day ? ['#6FB4E8', '#BFE3F5', '#F3E9D2'] : ['#341E15', '#8C4C30', '#C46E42']).forEach((c, i) => sky.addColorStop(i / 2, c));
      x.fillStyle = sky; x.fillRect(0, 0, w, h);
      const fx = insets.left, fy = insets.top, fw = Math.max(0, w - insets.left - insets.right), fh = Math.max(0, h - insets.top - insets.bottom), gy = fy + fh;   // the free box; the ground line is its bottom
      x.fillStyle = '#7A4632'; x.beginPath(); x.moveTo(0, gy - fh * .18); for (let i = 1; i <= 8; i++) x.lineTo(w * i / 8, gy - fh * (.14 + .12 * ((i * 7) % 3))); x.lineTo(w, h); x.lineTo(0, h); x.fill();
      x.fillStyle = '#4E3027'; x.beginPath(); x.moveTo(fx + fw * .5, fy + fh * .08); x.lineTo(fx + fw * .5 + fh * .7, gy); x.lineTo(fx + fw * .5 - fh * .7, gy); x.fill();   // the summit sits inside the free box
      x.fillStyle = '#F4E3C3'; x.beginPath(); x.moveTo(fx + fw * .5, fy + fh * .08); x.lineTo(fx + fw * .5 + fh * .14, fy + fh * .22); x.lineTo(fx + fw * .5 - fh * .14, fy + fh * .22); x.fill();
      x.fillStyle = '#2A1C17'; x.fillRect(0, gy - 1, w, h - gy + 1);
      x.fillStyle = '#FF6A3D'; x.beginPath(); x.moveTo(fx + fw * .5 - fh * .5, gy); x.lineTo(fx + fw * .5 - fh * .5 + 12, gy - 16); x.lineTo(fx + fw * .5 - fh * .5 + 24, gy); x.fill();   // the tent
      x.setLineDash([6, 5]); x.lineWidth = 1.5; x.strokeStyle = 'rgba(255,255,255,.75)'; x.strokeRect(fx + .75, fy + .75, Math.max(0, fw - 1.5), Math.max(0, fh - 1.5)); x.setLineDash([]);
      x.font = '600 11px system-ui, sans-serif'; x.fillStyle = 'rgba(255,255,255,.9)'; x.textBaseline = 'top';
      if (fw > 150 && fh > 40) x.fillText(`stub · ${mode} · free ${Math.round(fw)}×${Math.round(fh)} of ${w}×${h}`, fx + 8, fy + 6);
    };
    const ro = new ResizeObserver(() => { if (!dead) draw(); }); ro.observe(host);
    const camp = {
      update(s){ const moved = host.parentNode !== drawnIn; rec('update', [s], {moved}); state = Object.assign({}, state, Object.fromEntries(Object.entries(s || {}).filter(([, v]) => v != null))); if (s && 'session' in s) state.session = s.session; draw(); },
      setMode(m){ rec('setMode', [m]); mode = m === 'full' ? 'full' : 'hero'; if (mode !== 'full') picked = null; draw(); },
      setInsets(i){ rec('setInsets', [i]); insets = Object.assign({top: 0, right: 0, bottom: 0, left: 0}, i); draw(); },
      setRunning(b){ rec('setRunning', [b]); running = !!b; },
      info(){ return {mode, running, frames, calls: 0, triangles: 0, geometries: 0, textures: 0}; },
      destroy(){ rec('destroy', []); dead = true; ro.disconnect(); root.remove(); const st = document.getElementById('b3d-css'); if (st) st.remove(); },
    };
    window.__campStub = {camp, host, tag: n => opts.onTag && opts.onTag(n), lost: () => opts.onLost && opts.onLost()};
    draw();
    ok(camp);
  }, o.delay || 0));
}
