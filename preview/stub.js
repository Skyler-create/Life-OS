/* PREVIEW ONLY: a fake supabase-js for rendering index.html with preview/fixtures.js. Never loaded by the shipped app.
   URL options: scenario, view, now=2027-02-09T22:30, lag=300 (ms per request), ls=key:value,key2:value2 (seed localStorage), keep=1.
   Inspect from the console: __writes, __blocked, __preview.db */
(() => {
'use strict';
const Q = new URLSearchParams(location.search);
const FX = window.PREVIEW_FIXTURES;
const scenario = FX.scenarios[Q.get('scenario') || 'normal'];
if (!scenario) { document.write('<pre style="color:#fff">Unknown scenario. Use one of: ' + Object.keys(FX.scenarios).join(', ') + '</pre>'); throw new Error('unknown preview scenario'); }
const writes = window.__writes = [], blocked = window.__blocked = [];
const block = (kind, url) => { blocked.push({kind, url: String(url)}); console.info('[preview] blocked ' + kind + ': ' + url); };

/* ---- clock: starts at the scenario's wall-clock time and runs from there. It must run: the app postpones
        renders while "Date.now() - lastScroll < 1200", so a stopped clock would postpone them for ever. ---- */
const RealDate = Date, t0 = performance.now();
const base = new RealDate(Q.get('now') || scenario.now).getTime();   // no zone suffix = local wall clock
const now = () => Math.floor(base + performance.now() - t0);
window.Date = new Proxy(RealDate, {
  construct: (T, a, N) => Reflect.construct(T, a.length ? a : [now()], N === window.Date ? T : N),
  apply: () => new RealDate(now()).toString(),
  get: (T, k) => k === 'now' ? now : Reflect.get(T, k),
});
let seed = 7; Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/* ---- storage: every load starts clean, so one scenario never leaks into the next ---- */
if (!Q.get('keep')) { localStorage.clear(); sessionStorage.clear(); }
if (Q.get('view')) localStorage.setItem('view', Q.get('view'));
(Q.get('ls') || '').split(',').filter(Boolean).forEach(p => { const i = p.indexOf(':'); localStorage.setItem(p.slice(0, i), p.slice(i + 1)); });

/* ---- fixtures → in-memory database ---- */
const db = scenario.build(new Date());   // {tables: {name: rows}, rpc: {name: value | (args, db) => value | {__error}}}
let idN = 0;
const newId = () => 'ffffffff-0000-4000-8000-' + String(++idN).padStart(12, '0');
const clone = v => v === undefined ? null : JSON.parse(JSON.stringify(v));
const PK = {daily_log: 'date', briefs: 'date', lifeos_settings: 'key', job_materials: 'posting_id'};
const DEFAULTS = {
  tasks: () => ({project: null, status: 'not_started', deadline_type: null, due: null, energy: null, est_minutes: null, actual_minutes: null, priority: 'med', notes: null,
    bucket: 'active', parent_id: null, chunk_index: null, chunk_total: null, created_at: new Date().toISOString(), completed_at: null, partial_date: null, place_context: null, job_id: null, prepared_at: null}),
  focus_sessions: () => ({task_id: null, label: null, started_at: new Date().toISOString(), ended_at: null, credit_rate: 1}),
};
const fail = (message, code) => ({data: null, error: {message, code: code || 'PREVIEW', details: null, hint: null}});

/* SQL semantics: a comparison with NULL is never true (so neq skips null rows, like PostgREST) */
const cmp = (a, b) => typeof a === 'number' || typeof b === 'number' ? Number(a) - Number(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
const OPS = {
  eq: (a, b) => a != null && String(a) === String(b), neq: (a, b) => a != null && String(a) !== String(b),
  gt: (a, b) => a != null && cmp(a, b) > 0, gte: (a, b) => a != null && cmp(a, b) >= 0, lt: (a, b) => a != null && cmp(a, b) < 0, lte: (a, b) => a != null && cmp(a, b) <= 0,
  is: (a, b) => (b === null || b === 'null') ? a == null : String(a) === String(b),
  in: (a, b) => a != null && b.map(String).includes(String(a)),
  ilike: (a, b) => a != null && new RegExp('^' + String(b).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i').test(a),
};
function project(row, cols){
  if (!cols || cols === '*') return row;
  const o = {};
  cols.split(',').forEach(c => { const m = c.trim().match(/^(?:(\w+):)?(\w+)(?:->>?(\w+))?$/); if (!m) return;
    const v = row[m[2]]; o[m[1] || m[3] || m[2]] = m[3] ? (v ? v[m[3]] ?? null : null) : v === undefined ? null : v; });
  return o;
}
function runTable(op){
  const rows = db.tables[op.table];
  if (!rows) { console.error('[preview] no fixture table "' + op.table + '": add it to preview/fixtures.js'); return fail('no fixture table ' + op.table, '42P01'); }
  if (rows.__error) return {data: null, error: clone(rows.__error)};
  const hit = r => op.filters.every(f => f(r));
  let out, payload = op.payload;
  if (op.kind === 'select') out = rows.filter(hit);
  else {
    if (op.kind === 'insert' || op.kind === 'upsert') {
      const pk = op.onConflict || PK[op.table] || 'id';
      out = [].concat(payload).map(p => {
        const old = op.kind === 'upsert' && rows.find(r => r[pk] != null && r[pk] === p[pk]);
        if (old) return Object.assign(old, clone(p));
        const r = Object.assign(PK[op.table] ? {} : {id: newId()}, (DEFAULTS[op.table] || (() => ({})))(), clone(p)); rows.push(r); return r;
      });
    } else if (op.kind === 'update') { out = rows.filter(hit); out.forEach(r => Object.assign(r, clone(payload))); }
    else { out = rows.filter(hit); db.tables[op.table] = rows.filter(r => !hit(r)); }
    writes.push({at: new Date().toISOString(), op: op.kind, table: op.table, where: op.where, payload: clone(payload), rows: out.length});
    if (!op.returning) return {data: null, error: null};
  }
  for (const [col, o] of op.orders.slice().reverse()) {
    const up = !o || o.ascending !== false, nf = o && o.nullsFirst != null ? o.nullsFirst : !up;
    out = out.slice().sort((a, b) => a[col] == null || b[col] == null ? (a[col] == null ? (b[col] == null ? 0 : nf ? -1 : 1) : nf ? 1 : -1) : up ? cmp(a[col], b[col]) : cmp(b[col], a[col]));
  }
  if (op.limit != null) out = out.slice(0, op.limit);
  out = clone(out.map(r => project(r, op.cols)));
  if (op.one) {
    if (out.length > 1 || (!out.length && op.one === 'single')) return fail('JSON object requested, multiple (or no) rows returned', 'PGRST116');
    return {data: out[0] || null, error: null};
  }
  return {data: out, error: null};
}

/* ---- server functions that write: just enough of each for the screen to react the way the real one does ---- */
const T = n => db.tables[n];
const minsOf = s => Math.floor((Date.now() - new Date(s.started_at)) / 60000);
function finish(t){
  Object.assign(t, {status: 'done', completed_at: new Date().toISOString(), partial_date: null});
  const kids = t.parent_id ? T('tasks').filter(x => x.parent_id === t.parent_id) : [];
  return kids.length > 0 && kids.every(k => k.status === 'done');
}
const WRITE_RPC = {
  lifeos_task_clockout({p_session}){
    const s = T('focus_sessions').find(x => x.id === p_session); if (!s) return {minutes: 0, error: 'no such session'};
    const m = minsOf(s), t = T('tasks').find(x => x.id === s.task_id); s.ended_at = new Date().toISOString();
    if (!t) return {minutes: m, remaining: 0};
    if (m >= (t.est_minutes || 15) * .9) return {minutes: m, completed: true, parent_confirm: finish(t)};
    t.est_minutes = Math.max(5, (t.est_minutes || 15) - m); return {minutes: m, completed: false, remaining: t.est_minutes};
  },
  lifeos_task_autocomplete({p_session}){
    const s = T('focus_sessions').find(x => x.id === p_session), t = s && T('tasks').find(x => x.id === s.task_id); if (!t) return {done: false};
    s.task_id = null; return {done: true, title: t.title, parent_confirm: finish(t)};
  },
  lifeos_dismiss_task({p_id}){ const t = T('tasks').find(x => x.id === p_id); db.tables.tasks = T('tasks').filter(x => x.id !== p_id && x.parent_id !== p_id); return {ok: !!t, learned: !!t && /\[from email /.test(t.notes || '')}; },
  lifeos_attend_class({p_title, p_start}){
    const c = db.rpc.lifeos_credits, k = c && (c.classes || []).find(x => x.title === p_title && x.start_time === p_start); if (!k || k.attended) return {ok: false, message: 'class not found'};
    k.attended = true; c.gross += k.minutes; c.balance += k.minutes; return {ok: true, message: `✓ ${p_title}: +${k.minutes}m`};
  },
  lifeos_apply_decomposition({p_task, p_items}){
    const p = T('tasks').find(x => x.id === p_task); p.prepared_at = null;
    p_items.forEach((it, i) => T('tasks').push(Object.assign({id: newId()}, DEFAULTS.tasks(), {title: it.title, est_minutes: it.est || 30, energy: it.energy || p.energy, project: p.project, due: p.due, parent_id: p.id, chunk_index: i + 1, chunk_total: p_items.length})));
    return {ok: true, children: p_items.length, replaced_chunks: 0};
  },
  lifeos_tag_toggle({p_tag}){ const a = db.rpc.lifeos_day_tags || [], i = a.findIndex(t => t.tag === p_tag); if (i >= 0) a.splice(i, 1); else a.push({tag: p_tag, src: 'manual'}); db.rpc.lifeos_day_tags = a; return {ok: true, tags: a}; },
  lifeos_news_feedback({p_id, p_vote}){ const n = T('news_items').find(x => x.id === p_id); if (n) n.feedback = p_vote; return {ok: !!n, topic: n && n.topic, weight: 1.1}; },
  lifeos_set_tz({p_tz}){ const r = T('lifeos_settings').find(x => x.key === 'tz'); if (r) r.value = p_tz; return {ok: true, changed: true, tz: p_tz}; },
  lifeos_set_vacation({p_on}){ const r = T('lifeos_settings').find(x => x.key === 'vacation_mode'); if (r) r.value = p_on ? 'on' : 'off'; return {ok: true}; },
  lifeos_money_unlock(){ db.moneyUntil = Date.now() + 15 * 60000; return {ok: true, until: new Date(db.moneyUntil).toISOString()}; },   // any 4-8 digits work
  lifeos_money_lock(){ db.moneyUntil = 0; return {ok: true}; },
  lifeos_quests_swipe({p_id}){ db.rpc.lifeos_quests_deck = (db.rpc.lifeos_quests_deck || []).filter(q => q.id !== p_id); return {ok: true}; },
  lifeos_quests_source_swipe({p_id}){ db.rpc.lifeos_quests_candidates = (db.rpc.lifeos_quests_candidates || []).filter(q => q.id !== p_id); return {ok: true}; },
  lifeos_explore_act({p_id, p_action, p_value}){
    if (p_action === 'guess') { const c = (db.rpc.lifeos_explore_feed || []).find(x => x.id === p_id) || {}; return {ok: true, answer: c._answer ?? 100, guess: p_value.guess, pts: 60, log_err: .2}; }
    db.rpc.lifeos_explore_feed = (db.rpc.lifeos_explore_feed || []).filter(c => c.id !== p_id); return {ok: true};
  },
  lifeos_card_review({p_id, p_grade}){ const c = T('cards').find(x => x.id === p_id); if (c) { const d = new Date(); d.setDate(d.getDate() + 1 + p_grade * 3); c.due = d.toLocaleDateString('sv-SE'); } return {ok: true}; },
  lifeos_card_decide({p_id}){ const c = T('cards').find(x => x.id === p_id); if (c) c.proposed_at = null; return {ok: true}; },
  lifeos_experiment_stop({p_id}){ const e = T('experiments').find(x => x.id === p_id); if (e) e.status = 'stopped'; return {ok: true}; },
};
['lifeos_save_reflection', 'lifeos_plan_day', 'lifeos_claim_card_bonus', 'lifeos_wake_quiz_done', 'lifeos_money_set_pin', 'lifeos_stocks_sync', 'lifeos_log_caffeine'].forEach(n => { WRITE_RPC[n] = () => ({ok: true}); });   // recorded, changes nothing here

const MONEY_T = ['fin_accounts', 'fin_transactions', 'fin_recurring', 'holdings', 'watch_tickers'], MONEY_R = ['lifeos_money_week', 'lifeos_money_charts', 'lifeos_stocks_context'];
const unlocked = () => (db.moneyUntil || 0) > Date.now();
function run(op){
  if (!op.rpc) return op.kind === 'select' && MONEY_T.includes(op.table) && !unlocked() ? {data: [], error: null} : runTable(op);
  const n = op.rpc, args = op.payload || {};
  if (WRITE_RPC[n]) { writes.push({at: new Date().toISOString(), op: 'rpc', name: n, args: clone(args)}); return {data: clone(WRITE_RPC[n](args)), error: null}; }
  if (!(n in db.rpc)) { console.error('[preview] no fixture for rpc "' + n + '": add it to preview/fixtures.js'); return fail('no fixture for rpc ' + n, '42883'); }
  if (MONEY_R.includes(n) && !unlocked()) return {data: n === 'lifeos_money_charts' ? {locked: true} : null, error: null};
  const v = typeof db.rpc[n] === 'function' ? db.rpc[n](args, db) : db.rpc[n];
  return v && v.__error ? {data: null, error: clone(v.__error)} : {data: clone(v), error: null};
}

/* ---- query builder. A thenable with only .then(), like the real one. Every request goes through the app's own
        fetch wrapper (options.global.fetch), so its write tracking and targeted reloads behave as in production. ---- */
const REST = 'https://preview.invalid/rest/v1/', lag = +Q.get('lag') || 0;
class Query {
  constructor(op, f){ this.op = Object.assign({kind: 'select', cols: '*', filters: [], where: [], orders: []}, op); this.f = f; }
  select(cols){ if (this.op.kind === 'select') this.op.cols = cols || '*'; else { this.op.returning = true; this.op.cols = cols || '*'; } return this; }
  insert(p){ this.op.kind = 'insert'; this.op.payload = p; return this; }
  update(p){ this.op.kind = 'update'; this.op.payload = p; return this; }
  upsert(p, o){ this.op.kind = 'upsert'; this.op.payload = p; this.op.onConflict = o && o.onConflict; return this; }
  delete(){ this.op.kind = 'delete'; return this; }
  _w(txt, fn){ this.op.where.push(txt); this.op.filters.push(fn); return this; }
  filter(c, o, v){ return this._w(`${c}.${o}.${v}`, r => OPS[o](r[c], v)); }
  not(c, o, v){ return this._w(`${c}.not.${o}.${v}`, r => o === 'is' ? !OPS.is(r[c], v) : r[c] != null && !OPS[o](r[c], v)); }
  match(o){ Object.entries(o).forEach(([k, v]) => this.eq(k, v)); return this; }
  or(s){ const parts = s.split(',').map(p => { const m = p.match(/^(\w+)\.(\w+)\.(.*)$/); if (!m || !OPS[m[2]]) throw new Error('[preview] or() part not supported: ' + p); return m; });
    return this._w('or(' + s + ')', r => parts.some(([, c, o, v]) => OPS[o](r[c], v))); }
  order(c, o){ this.op.orders.push([c, o]); return this; }
  limit(n){ this.op.limit = n; return this; }
  single(){ this.op.one = 'single'; return this; }
  maybeSingle(){ this.op.one = 'maybe'; return this; }
  then(ok, bad){
    const method = this.op.rpc ? 'POST' : {select: 'GET', insert: 'POST', upsert: 'POST', update: 'PATCH', delete: 'DELETE'}[this.op.kind];
    return Promise.resolve(this.f(REST + (this.op.rpc ? 'rpc/' + this.op.rpc : this.op.table), {method, __op: this.op})).then(r => r.__result, e => fail(e.message)).then(ok, bad);
  }
}
Object.keys(OPS).forEach(o => { Query.prototype[o] = function(c, v){ return this.filter(c, o, v); }; });

/* ---- network: fixtures answer REST calls, same-origin files pass, everything else is refused and recorded ---- */
const realFetch = window.fetch.bind(window);
const offOrigin = u => { try { const x = new URL(u, location.href); return /^(https?|wss?):$/.test(x.protocol) && x.host !== location.host; } catch (e) { return false; } };
const refuse = (kind, url) => { block(kind, url); return new TypeError('Failed to fetch (blocked by preview)'); };
window.fetch = async (input, init) => {
  if (init && init.__op) { await (lag ? new Promise(r => setTimeout(r, lag)) : null); return {ok: true, status: 200, __result: run(init.__op)}; }
  const url = typeof input === 'string' ? input : (input && input.url) || String(input);
  if (offOrigin(url)) throw refuse('fetch', url);
  return realFetch(input, init);
};
const xo = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function(m, u, ...r){ if (offOrigin(u)) throw refuse('xhr', u); return xo.call(this, m, u, ...r); };
navigator.sendBeacon = u => { block('beacon', u); return false; };
window.WebSocket = function(u){ throw refuse('websocket', u); };
window.EventSource = function(u){ throw refuse('eventsource', u); };
const wo = window.open.bind(window);
window.open = (u, ...r) => { if (u && offOrigin(u)) { block('window.open', u); return null; } return wo(u, ...r); };
document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[href]'); if (a && (offOrigin(a.href) || /^mailto:/.test(a.href))) { e.preventDefault(); block('link', a.href); } }, true);
if (window.navigation) navigation.addEventListener('navigate', e => { if (e.cancelable && (offOrigin(e.destination.url) || /^shortcuts:/.test(e.destination.url))) { e.preventDefault(); block('navigation', e.destination.url); } });
document.addEventListener('securitypolicyviolation', e => block('csp ' + e.effectiveDirective, e.blockedURI));
if ('serviceWorker' in navigator) navigator.serviceWorker.register = () => Promise.reject(new Error('no service worker in preview'));

/* ---- the client ---- */
window.supabase = { createClient(url, key, opts){
  const f = (opts && opts.global && opts.global.fetch) || ((u, i) => window.fetch(u, i));
  let session = {access_token: 'preview', user: {id: 'preview-user', email: 'preview@example.com'}};
  const subs = [], emit = ev => subs.forEach(cb => cb(ev, session));
  const chan = () => { const c = {on: () => c, subscribe: cb => { if (cb) setTimeout(() => cb('SUBSCRIBED'), 0); return c; }, unsubscribe: async () => 'ok', send: async () => 'ok'}; return c; };
  return {
    from: table => new Query({table}, f),
    rpc: (name, args) => new Query({rpc: name, payload: args}, f),
    channel: chan, removeChannel: async () => 'ok', removeAllChannels: async () => [],
    functions: {invoke: async n => { block('edge function', n); return {data: null, error: {message: 'edge functions are off in preview'}}; }},
    auth: {
      onAuthStateChange(cb){ subs.push(cb); setTimeout(() => cb('INITIAL_SESSION', session), 0); return {data: {subscription: {unsubscribe(){ subs.splice(subs.indexOf(cb), 1); }}}}; },
      getSession: async () => ({data: {session}, error: null}),
      getUser: async () => ({data: {user: session && session.user}, error: null}),
      refreshSession: async () => ({data: {session}, error: null}),
      signInWithPassword: async () => { session = {access_token: 'preview', user: {id: 'preview-user', email: 'preview@example.com'}}; emit('SIGNED_IN'); return {data: {session}, error: null}; },
      signUp: async () => ({data: {}, error: {message: 'sign-up is off in preview'}}),
      signOut: async () => { session = null; emit('SIGNED_OUT'); return {error: null}; },
    },
  };
}};
window.__preview = {scenario: Q.get('scenario') || 'normal', db};

/* ---- marked: a small Markdown renderer in place of the CDN one (headings, lists, tables, bold/italic/code/links) ---- */
const md = src => {
  const e = s => s.replace(/&(?!\w+;)/g, '&amp;').replace(/</g, '&lt;');
  const inl = s => e(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|\W)[*_]([^*_]+)[*_](?=\W|$)/g, '$1<em>$2</em>').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
  return String(src || '').trim().split(/\n{2,}|\n(?=#{1,6} )|(?<=^#{1,6} .*)\n/m).map(b => {
    const L = b.split('\n').filter(x => x.trim()); if (!L.length) return '';
    const h = L[0].match(/^(#{1,6}) (.*)/); if (h) return `<h${h[1].length}>${inl(h[2])}</h${h[1].length}>`;
    if (/^-{3,}$/.test(L[0])) return '<hr>';
    if (/^\|/.test(L[0])) { const r = L.filter(x => !/^\|[\s:|-]+\|?$/.test(x)).map(x => x.replace(/^\||\|$/g, '').split('|')); return '<table>' + r.map((c, i) => '<tr>' + c.map(x => i ? `<td>${inl(x.trim())}</td>` : `<th>${inl(x.trim())}</th>`).join('') + '</tr>').join('') + '</table>'; }
    if (L.every(x => /^\s*([-*]|\d+\.) /.test(x))) { const o = /^\s*\d/.test(L[0]) ? 'ol' : 'ul'; return `<${o}>` + L.map(x => `<li>${inl(x.replace(/^\s*([-*]|\d+\.) (\[[ x]\] )?/, ''))}</li>`).join('') + `</${o}>`; }
    if (/^> /.test(L[0])) return `<blockquote><p>${inl(L.map(x => x.replace(/^> ?/, '')).join(' '))}</p></blockquote>`;
    return `<p>${inl(L.join('\n'))}</p>`;
  }).join('\n');
};
window.marked = {parse: md, setOptions(){}, use(){}};
})();
