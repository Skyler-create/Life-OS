/* PREVIEW ONLY. Everything here is invented: made-up tasks, companies, classes, sleep and money.
   This repo is public, so keep it that way. Shapes follow loadPass() in index.html.
   A scenario is {now: 'local wall clock', build(date) → {tables, rpc}}. An rpc value can be data, a function, or {__error: {...}}. */
window.PREVIEW_FIXTURES = (() => {
'use strict';
function helpers(now){
  const pad = n => String(n).padStart(2, '0');
  const credit = new Date(now); credit.setHours(credit.getHours() - 6);                       // the app's day starts at 6 AM
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dt = off => new Date(credit.getFullYear(), credit.getMonth(), credit.getDate() + off, 12);
  const day = off => iso(dt(off));
  const at = (off, hm) => { const [h, m] = hm.split(':').map(Number), d = dt(off); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).toISOString(); };
  const ago = min => new Date(now.getTime() - min * 60000).toISOString();
  const min = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
  const hm = m => pad(Math.floor(((m % 1440) + 1440) % 1440 / 60)) + ':' + pad(((m % 60) + 60) % 60);
  const wave = (i, a, b) => Math.round(a + (b - a) * (0.5 + 0.5 * Math.sin(i * 2.4 + 1)));    // repeatable "random" between a and b
  let n = 0; const id = () => '00000000-0000-4000-8000-' + pad(++n).padStart(12, '0');
  return {now, pad, iso, dt, day, at, ago, min, hm, wave, id};
}

function base(H){
  const {day, at, ago, min, hm, wave, id, dt} = H;
  const seq = (n, f) => [...Array(n)].map((_, i) => f(i));
  /* ---------- tasks ---------- */
  const task = (title, o = {}) => Object.assign({id: id(), title, project: null, status: 'not_started', deadline_type: null, due: null, energy: 'FOCUS', parallel: false,
    est_minutes: 30, actual_minutes: null, priority: 'med', notes: null, chunk_index: null, chunk_total: null, bucket: 'active', parent_id: null, created_at: at(-4, '09:00'),
    completed_at: null, partial_date: null, place_context: null, job_id: null, prepared_at: null, prep_note: null, prep_output: null}, o);
  const done = (title, off, t, o = {}) => task(title, Object.assign({status: 'done', due: day(off), completed_at: at(off, t)}, o));
  const goal = task('Finish the bridge model', {project: 'Workshop', energy: 'DEEP', est_minutes: null, due: day(3), chunk_total: 4});
  const kid = (i, title, o) => task(title, Object.assign({parent_id: goal.id, project: 'Workshop', chunk_index: i, chunk_total: 4}, o));
  const T = {
    read: task('Read chapter 4 and take notes', {project: 'World Maps', due: day(0), est_minutes: 45, priority: 'high'}),
    lab: task('Draft the lab report intro', {project: 'Intro Botany', due: day(0), energy: 'DEEP', est_minutes: 90, deadline_type: 'hard', priority: 'high',
      notes: 'From the class page: intro and methods first, figures can wait.', prepared_at: at(0, '03:10'), prep_note: 'outline drafted overnight',
      prep_output: '{"decompose":[{"title":"Write the hypothesis paragraph","est":25,"energy":"DEEP"},{"title":"List materials and methods","est":30,"energy":"FOCUS"},{"title":"Add two sources","est":20,"energy":"LIGHT"}]}'}),
    deck: kid(3, 'Glue the deck supports', {due: day(0), energy: 'FOCUS', est_minutes: 40}),
    room: task('Book a study room for Thursday', {due: day(0), energy: 'LIGHT', est_minutes: 10}),
    laundry: task('Laundry', {project: 'Home', due: day(0), energy: 'LIGHT', est_minutes: 20, priority: 'low', deadline_type: 'self_imposed'}),
    review: task('Review last week\'s lecture notes', {project: 'World Maps', due: day(-1), energy: 'FOCUS', est_minutes: 30, status: 'in_progress'}),
  };
  const jobA = id(), jobB = id(), jobC = id(), jobD = id();
  const jobs3 = [
    task('Recruiter: reply to Northwind Labs with times', {project: 'Rat Race', due: day(0), energy: 'LIGHT', est_minutes: 10, priority: 'high', notes: `[job reply ${day(-1)}] They asked for three time slots next week.`}),
    task('OA: Fabrikam coding test', {project: 'Rat Race', due: day(1), energy: 'DEEP', est_minutes: 75, deadline_type: 'hard', priority: 'high', job_id: jobA}),
    task('Action: send a transcript to Tailspin Toys', {project: 'Rat Race', due: day(5), energy: 'LIGHT', est_minutes: 15}),
  ];
  const inbox = [
    task('Confirm the housing form for next year', {energy: 'LIGHT', est_minutes: 10, created_at: at(0, '08:20'), notes: `[from email ${day(0)} from Example Housing Office: renewal form]`}),
    task('Pick a slot for the bike tune-up', {energy: 'LIGHT', est_minutes: 5, created_at: at(-1, '17:45'), notes: `[from email ${day(-1)} from Example Bike Co-op: spring service]`}),
  ];
  const topics = ['Problem set', 'Sketch the map key', 'Water the seedlings', 'Clean the workbench', 'Outline the essay', 'Practice quiz', 'Grocery run', 'Sort photos'];
  const past = [];
  for (let d = 1; d <= 20; d++) seq(wave(d, 2, 5), k => past.push(done(`${topics[(d * 3 + k) % topics.length]} ${d}.${k + 1}`, -d, hm(600 + k * 130 + wave(d + k, 0, 60)),
    {energy: ['DEEP', 'FOCUS', 'LIGHT', 'FOCUS'][(d + k) % 4], est_minutes: [60, 45, 20, 30][(d + k) % 4], project: ['World Maps', 'Intro Botany', 'Workshop', 'Home'][(d + k) % 4]})));
  const tasks = [
    ...Object.values(T), goal,
    kid(1, 'Cut the side beams', {status: 'done', completed_at: at(-2, '15:10'), energy: 'FOCUS'}), kid(2, 'Sand and label the parts', {status: 'done', completed_at: at(-1, '16:30'), energy: 'LIGHT'}), kid(4, 'Load test and photos', {due: day(3), energy: 'DEEP', est_minutes: 60}),
    done('Morning stretch and plan', 0, '08:05', {energy: 'LIGHT', est_minutes: 10}), done('Problem set 3, part A', 0, '10:20', {energy: 'DEEP', est_minutes: 60, project: 'Intro Botany', actual_minutes: 70}), done('Return library books', 0, '12:40', {energy: 'LIGHT', est_minutes: 15}),
    ...jobs3, ...inbox,
    task('Problem set 3, part B', {project: 'Intro Botany', due: day(2), energy: 'DEEP', est_minutes: 60}), task('Essay outline: trade winds', {project: 'World Maps', due: day(4), energy: 'DEEP', est_minutes: 80}),
    task('Plan the garden bed', {project: 'Home', due: day(6), energy: 'LIGHT'}), task('Renew the parking pass', {due: day(9), energy: 'LIGHT', est_minutes: 10, deadline_type: 'hard'}),
    task('Learn to bake sourdough', {project: 'Home', bucket: 'backlog'}), task('Build a kite', {project: 'Workshop', bucket: 'backlog', energy: 'LIGHT'}),
    ...past,
  ];
  /* ---------- calendar and plan ---------- */
  const events = [];
  const ev = (off, s, e, title, source = 'gcal', o = {}) => events.push(Object.assign({id: id(), date: day(off), start_time: s, end_time: e, title, source, gid: source === 'gcal' ? 'g' + events.length : null}, o));
  ev(0, '09:00', '10:15', 'Intro Botany'); ev(0, '15:30', '16:45', 'World Maps'); ev(0, '19:00', '20:00', 'Climbing gym'); ev(0, null, null, 'Library late hours');
  for (let d = -14; d <= 21; d++) { if (!d) continue; const w = dt(d).getDay();
    if (w === 2 || w === 4) { ev(d, '09:00', '10:15', 'Intro Botany'); ev(d, '15:30', '16:45', 'World Maps'); }
    if (w === 1 || w === 3) ev(d, '13:00', '14:00', 'Workshop open hours');
    if (w === 6) ev(d, '10:00', '14:00', 'Farm stand shift', 'work'); }
  ev(1, '11:00', '11:45', 'Interview: Northwind Labs intro call', 'jobmail');
  const pb = (s, e, title, t, o = {}) => Object.assign({id: id(), date: day(0), start_min: min(s), end_min: min(e), title, kind: 'task', task_id: t ? t.id : null, energy: t ? t.energy : 'LIGHT', locked: false, source: 'auto', gcal_id: null}, o);
  const plan = [pb('10:30', '11:30', 'Problem set 3, part A', null, {energy: 'DEEP'}), pb('14:15', '15:00', T.read.title, T.read), pb('15:00', '15:20', T.laundry.title, T.laundry), pb('17:00', '18:30', T.lab.title, T.lab, {locked: true}),
    pb('18:30', '18:40', 'Call home', null, {kind: 'call'}), pb('20:15', '20:55', T.deck.title, T.deck), pb('21:00', '21:30', T.review.title, T.review, {source: 'soft'}),
    pb('10:30', '12:00', 'Problem set 3, part B', null, {date: day(1), energy: 'DEEP'}), pb('16:00', '17:15', 'OA: Fabrikam coding test', jobs3[1], {date: day(1), locked: true})];
  const brief = {date: day(0), start_here_task: T.read.title, created_at: at(0, '07:00'),
    plan: [T.read, T.lab, T.deck, T.laundry, T.review].map((t, i) => ({title: t.title, est_minutes: t.est_minutes, energy: t.energy, sort: i})),
    content_md: `Good morning. One hard deadline today and a free evening.\n\n## START HERE\n**${T.read.title}** (45 min). It feeds the 3:30 class.\n\n## TODAY'S PLAN\n| Time | What | Energy |\n|---|---|---|\n| 14:15 | ${T.read.title} | FOCUS |\n| 17:00 | ${T.lab.title} | DEEP |\n| 20:15 | ${T.deck.title} | FOCUS |\n\n## REALITY CHECK\n- About **3.9 h** of work and 6 h free.\n- The lab report is the one that cannot slip.\n\n## TODAY'S DEADLINES\n1. ${T.lab.title} (hard)\n2. Recruiter reply\n\n## ONE THING TO LEARN\nTrade winds blow toward the equator because warm air rises there. See [the chapter](https://example.com/winds).`};
  /* ---------- history ---------- */
  const NIGHT = 30, bedOf = i => 23 * 60 + 20 + wave(i, 0, 80), wakeOf = i => 7 * 60 + 10 + wave(i + 3, 0, 50);   // minutes from midnight
  const nights = seq(NIGHT, k => { const i = NIGHT - 1 - k, b = bedOf(i), w = wakeOf(i), span = w + 1440 - b, awake = wave(i, 12, 34), asleep = span - awake, deep = wave(i + 1, 55, 95), rem = wave(i + 2, 80, 115);
    return i === 9 ? {date: day(-i), bed: hm(b), wake: hm(w), dur_min: span, source: 'phone', method: 'app', deep: null, rem: null, core: null, awake: null, efficiency: null}
      : {date: day(-i), bed: hm(b), wake: hm(w), dur_min: asleep, source: 'fitbit', method: 'fitbit', deep, rem, core: asleep - deep - rem, awake, efficiency: Math.round(asleep / span * 100)}; });
  const label = r => r >= 80 ? 'Green light' : r >= 60 ? 'Steady' : 'Run light';
  const body = nights.slice(-14).map((n, i) => { const ready = wave(i, 62, 88); return {date: n.date, ready, sleep: wave(i + 2, 68, 90), label: label(ready), asleep_min: n.dur_min, deep_min: n.deep, rem_min: n.rem, bed: n.bed, wake: n.wake, efficiency: n.efficiency,
    debt_min: Math.max(0, 480 - n.dur_min), bed_sd_min: 26, vitals: true}; });
  Object.assign(body[13], {ready: 82, sleep: 84, label: 'Green light'});
  const last = nights[NIGHT - 1];
  const logs = seq(45, i => { const s = wave(i + 5, 58, 100), rest = i % 13 === 12;
    return {date: day(-i), score: i ? (rest ? null : s) : null, streak_hit: i ? !rest && s >= 70 : null, streak_count: i ? Math.max(0, 13 - i) || wave(i, 1, 9) : null, shields: 2, rest_day: rest, tasks_planned: 8, tasks_done: i ? 6 : 3, tasks_partial: 0,
      wake_time: hm(wakeOf(i)), wake_method: 'app', wake_quiz_at: null, focus: i ? wave(i, 2, 5) : null, energy_now: i ? wave(i + 1, 2, 5) : null, started_with_start_here: i ? i % 3 !== 0 : null, read_brief: true, sleep_at: null,
      notes_tomorrow: i ? 'Start with the hardest thing.' : null, notes_new: null, notes_check: null, notes: null}; });
  const sessions = [];
  for (let d = 0; d <= 16; d++) seq(wave(d, 1, 3), k => { const s = 540 + k * 200 + wave(d + k, 0, 60), len = wave(d * 2 + k, 25, 95); if (d || s + len < 13 * 60) sessions.push({id: id(), task_id: null, energy: ['DEEP', 'FOCUS', 'LIGHT'][(d + k) % 3], label: ['Library block', 'Workshop', null][k % 3], started_at: at(-d, hm(s)), ended_at: at(-d, hm(s + len)), credit_rate: 1}); });
  const timeline = sessions.filter(s => s.started_at >= at(-13, '06:00')).map((s, i) => { const d = new Date(s.started_at); d.setHours(d.getHours() - 6);
    return {day: H.iso(d), start: s.started_at, end: s.ended_at, minutes: Math.round((new Date(s.ended_at) - new Date(s.started_at)) / 60000), kind: 'focus', energy: s.energy, title: s.label, project: ['World Maps', 'Intro Botany', 'Workshop', null][i % 4], starter: i % 4 === 0, rate: i % 5 === 4 ? 0.33 : 1}; })
    .concat(seq(9, i => ({day: day(-i), start: at(-i, '21:30'), end: at(-i, hm(1290 + 10 + i)), minutes: 10 + i, kind: 'scroll', energy: null, title: 'scroll', project: null, starter: false, rate: 1}))).filter(s => s.end < H.now.toISOString());
  /* ---------- game, score, credits ---------- */
  const game = {day: day(0), level: 12, rank: 'Trailblazer', xp: 7340, level_xp: 340, level_size: 800, next_rank: {name: 'Ridge Runner', level: 15}, xp_today: 95, streak: 12, best_streak: 19, shields: 2, shields_max: 3, lock_day: 13,
    week: seq(7, k => ({date: day(k - 6), state: ['hit', 'perfect', 'hit', 'shield', 'hit', 'perfect', 'today'][k], score: [78, 100, 84, 51, 73, 100, 46][k]})),
    trophies: [{id: 'streak', name: 'Streak', unit: 'day streak', cur: 12, next: 14, earned: [3, 7]}, {id: 'tasks', name: 'Tasks', unit: 'tasks', cur: 212, next: 250, earned: [10, 50, 100, 200]}, {id: 'focus', name: 'Focus', unit: 'focus hours', cur: 64, next: 100, earned: [10, 25, 50]},
      {id: 'perfect', name: 'Perfect days', unit: 'perfect days', cur: 6, next: 10, earned: [1, 5]}, {id: 'hits', name: 'Days at 70+', unit: 'days at 70+', cur: 41, next: 50, earned: [10, 25]}],
    totals: {tasks: 212, focus_min: 3860, hit_days: 41, perfect_days: 6}, rates: {task: 10, goal: 30, focus_min: 1, hit: 50, perfect: 50}};
  const score = {date: day(0), score: 46, hit: false, done_count: 3, partial_count: 0, plan_count: 9, picks: [T.read.title, T.lab.title], projected: 78, fit: 1, budget_min: 360, rest: false, frozen: false};
  game.score = score;
  const credits = {balance: 38, spent: 22, windows: 15, metered: 7, gross: 60, cap: 100, debt: 0, vacation: false, gated: false, night_cap: false, night_cap_min: 20, night_left: 20, scroll_open: null, wake: last.wake, wake_tier: 'full', wake_bonus: 10,
    sleep_bonus: 6, sleep_tier: 'full', start_here: T.read.title, starter_done: false, starter_min: 0, start_here_done: false, cards_earned: false, focuscam: {mode: 'dry', penalty: 0, bonus: 4, off_task_minutes: 0},
    classes: [{title: 'Intro Botany', start_time: '09:00', minutes: 8, attended: true, open: true, past: true}, {title: 'World Maps', start_time: '15:30', minutes: 8, attended: false, open: true, past: false}]};
  /* ---------- caffeine ---------- */
  const nowM = H.now.getHours() * 60 + H.now.getMinutes(), dose = [[8 * 60 + 15, 95], [13 * 60 + 5, 63]];
  const mg = m => Math.round(12 + dose.reduce((s, [t, v]) => s + (m < t ? 0 : v * Math.min(1, (m - t) / 30) * Math.pow(.5, (m - t) / 330)), 0));
  const bag1 = id(), bag2 = id();
  const presets = [['espresso_double', 'Double espresso', 'espresso', 126, 'arabica', null], ['drip_12', 'Drip coffee', 'drip', 150, 'arabica', 12], ['cold_brew_12', 'Cold brew', 'cold_brew', 160, 'arabica', 12], ['tea', 'Green tea', 'other', 35, 'arabica', 8]].map(([slug, label, method, m, bean, serving_oz]) => ({slug, label, method, mg: m, bean, serving_oz}));
  const caff = {level_now: mg(nowM), bed_level: mg(1410), threshold: 50, bed_clock: '23:30', today_mg: 158, yesterday_mg: 126, ceiling: 400, half_life_h: 5.5, curve: seq(97, i => ({clock: hm(i * 15), mg: mg(i * 15)})),
    logs: [{id: id(), clock: '08:15', clock_end: null, label: 'Drip coffee (small)', mg: 95, bag: 'House blend'}, {id: id(), clock: '13:05', clock_end: null, label: 'Espresso', mg: 63, bag: 'House blend'}], presets,
    last_log: {slug: 'espresso_double', label: 'Espresso', bag: 'House blend', mg: 63}, last_by_method: {espresso: {slug: 'espresso_double', bean_id: bag1}}, last_bag_id: bag1,
    bags: [{id: bag1, label: 'House blend', roaster: 'Example Roasters', bean_type: 'arabica', flavored: false, pre_ground: false, storage: 'counter', days_post_roast: 11, roast_bucket: 'ok', last_used: at(0, '13:05')}, {id: bag2, label: 'Decaf hazelnut', roaster: 'Example Roasters', bean_type: 'decaf', flavored: true, pre_ground: true, storage: 'frozen', days_post_roast: 40, roast_bucket: 'stale', last_used: at(-6, '16:00')}],
    last_safe: [{label: 'Double espresso', status: 'ok', latest_clock: '15:10'}, {label: 'Green tea', status: 'anytime', latest_clock: null}], week_count: 2, days_target: 4, streak_days: 2, streak_warn: 5, week_days: [day(0), day(-1)]};
  const brews = seq(9, i => ({id: id(), ts: at(-i * 2, '08:15'), bean_id: bag1, bag_label: 'House blend', beans: null, method: i % 3 ? 'espresso' : 'drip', dose_g: i % 3 ? 18 : 22, grind_clicks: 14 + i % 4, temp_c: 93, output_g: i % 3 ? 34 + i % 5 : 350, time_s: i % 3 ? 26 + i % 6 : 190, days_post_roast: Math.max(1, 11 - i), roast_bucket: 'ok', plain_taste: ['sweet', 'sour', 'balanced'][i % 3], rating: 3 + i % 3, logged_caffeine: true, additions: '', notes: ''}));
  /* ---------- money (round, made-up numbers) ---------- */
  const A = [['Example Bank', 'Everyday checking (1111)', 1500, 'cash'], ['Example Bank', 'Savings (2222)', 3000, 'cash'], ['Sample Credit Union', 'Sample card (3333)', -200, 'cards'], ['Demo Brokerage', 'Brokerage (4444)', 5000, 'brokerage']].map(([institution, name, balance, bucket]) => ({id: id(), institution, name, balance, currency: 'USD', bucket, rollup: false, manual: false}));
  const cats = ['groceries', 'food_out', 'transport', 'shopping', 'subscriptions'], shops = ['Corner Market', 'Noodle Place', 'City Transit', 'Hardware Barn', 'Example Stream'];
  const tx = [];
  for (let d = 0; d < 390; d += 3) { const k = (d / 3) % 5; tx.push({tx_id: 'tx' + d, account_id: A[d % 2 ? 2 : 0].id, posted: day(-d), payee: shops[k], description: shops[k] + ' purchase', amount: -(10 + wave(d, 0, 6) * 5), category: cats[k]}); if (d % 30 === 0) tx.push({tx_id: 'in' + d, account_id: A[0].id, posted: day(-d), payee: 'Farm stand pay', description: 'pay', amount: 1000, category: 'income'}); }
  const months = seq(13, i => { const d = new Date(dt(0)); d.setDate(15); d.setMonth(d.getMonth() - 12 + i); return {m: H.iso(d).slice(0, 7), in: 1000, out: 400 + wave(i, 0, 5) * 50, invested: 100}; });
  const holds = [['AAAX', 20, 100, 110], ['BBBX', 10, 150, 160], ['CCCX', 14, 110, 100]].map(([ticker, shares, cost, close], i) => ({ticker, role: 'holding', shares, cost_basis: cost, close, value: shares * close, pl_pct: +((close - cost) / cost * 100).toFixed(1), pct_1d: [.6, -.4, 1.1][i], rsi14: 50 + i * 5, vs_ma50: 2 - i, vs_ma200: 5 - i * 3, pct_off_52wk_high: -4 - i, next_earnings: day(20 + i), as_of: day(-1), thesis: 'Made-up holding for the preview.'}));
  /* ---------- everything else ---------- */
  const posting = (idv, title, company, status, rank, o = {}) => Object.assign({id: idv || id(), title, company, status, rank_score: rank, fit_score: rank / 100, deadline: null, url: 'https://example.com/jobs', location: 'Remote', source: 'sample', company_tier: 'B', found_at: at(-12, '09:00'), status_changed_at: at(-3, '09:00')}, o);
  const postings = [posting(jobA, 'Software Intern', 'Fabrikam', 'applied', 88), posting(jobB, 'Data Intern', 'Northwind Labs', 'interviewing', 91), posting(jobC, 'Web Intern', 'Contoso', 'interested', 84, {deadline: day(1)}), posting(jobD, 'Lab Assistant', 'Adventure Works', 'rejected', 60),
    ...seq(8, i => posting(null, ['Junior Developer', 'QA Intern', 'Support Engineer', 'Analyst Intern'][i % 4], ['Wingtip Toys', 'Litware', 'Proseware', 'Tailspin Toys'][i % 4], 'new', 82 - i * 3, {deadline: i % 3 ? null : day(8 + i)}))];
  const kit = (posting_id, fit) => ({posting_id, status: 'ready', track: 'software', error: null, updated_at: at(-1, '02:00'), model: 'sample', tailored: {fit, fit_note: 'Good overlap on web work. No embedded experience.', keywords: ['JavaScript', 'SQL', 'testing'], keywords_missing: ['Rust'], bullet_overrides: {'Built a club website': 'Built and maintained a club website used by 40 members'}}, answers: [{q: 'Why this team?', a: 'I like building small tools people use every day. [FILL]'}], cover_note: 'Hello, this is sample text for the preview.', resume_html: '<html><body><h1>Sample Resume</h1></body></html>'});
  const facts = [['What gas do plants take in?', 'Carbon dioxide', 'science'], ['Year the metre was first defined', '1799', 'history'], ['Which line is 0° latitude?', 'The equator', 'maps'], ['Main sugar made by photosynthesis', 'Glucose', 'science'], ['Year of the first crewed Moon landing', '1969', 'history'], ['Line at 0° longitude', 'Prime meridian', 'maps']];
  const card = ([front, back, category], o) => Object.assign({id: id(), front, back, category, topic: category, due: day(0), interval_days: 3, ease: 2.5, reps: 2, lapses: 0, suspended: false, source: 'news', proposed_at: null, created_at: at(-9, '08:00')}, o);
  const quest = (i, title, off, o = {}) => Object.assign({id: i, title, event_date: day(off), starts_at: at(off, '18:00'), ends_at: at(off, '20:00'), all_day: false, venue: 'Example Hall', address: '100 Sample St', description: 'A made-up event so the card has some text to show. Bring a friend.', is_free: true, cost: null, event_type: 'social', host: 'Sample Club', url: 'https://example.com/event', image_url: null, status: 'new'}, o);
  const goals = [['Climb twice', 60, 'LIGHT'], ['Cook at home', 45, 'LIGHT'], ['Read for fun', null, null]].map(([name, est_minutes, energy], i) => ({id: id(), name, target_per_week: 2, est_minutes, energy, priority: 'med', active: true, sort: i}));
  const expId = id(), WD = i => dt(i).toLocaleDateString('en-US', {weekday: 'short'});
  return {T, jobs3, task, plan,
    tables: {
      tasks, events, plan_blocks: plan, briefs: [brief], daily_log: logs, cards: facts.map(f => card(f)).concat([card(['What do trade winds follow?', 'Warm air rising at the equator', 'maps'], {due: day(30), proposed_at: at(0, '07:00'), suspended: true})]),
      weekly_goals: goals, goal_logs: [{id: id(), goal_id: goals[1].id, date: day(0), note: null}], freezes: [], focus_sessions: sessions,
      lifeos_settings: Object.entries({tz: 'America/Chicago', projects: '["Home","Intro Botany","Workshop","World Maps"]', wake_targets: '{"1":{"full":"08:00","hard":"09:00"}}', wake_gate: 'off', vacation_mode: 'off', night_cap_start: '01:30', sleep_target_bed: '23:45', jobs_daily_target: '1',
        day_tags_vocab: '["late-meal","travel","game","nap"]', experiment_allowed_keys: '["wake_gate"]', fin_categories: JSON.stringify(cats.concat('income')), gcal_connected_at: at(-30, '10:00'), gcal_calendars: '[{"id":"primary","name":"Sample calendar","primary":true,"writable":true}]', gcal_last_sync: ago(12), health_last_ingest: at(0, '08:00')}).map(([key, value]) => ({key, value})),
      day_load: seq(3, i => ({date: day(i), planned: [235, 210, 120][i], available: [360, 300, 420][i], ratio: [.65, .7, .29][i], status: 'ok', overload: null})),
      experiments: [{id: expId, name: 'Phone in another room', hypothesis: 'Deep blocks run longer without it nearby', kind: 'note', metric: 'deep_minutes', min_days: 14, status: 'active', verdict: null, created_at: at(-8, '09:00')}, {id: id(), name: 'Walk before class', hypothesis: null, kind: 'note', metric: 'score', min_days: 14, status: 'done', verdict: 'no clear difference', created_at: at(-40, '09:00')}],
      experiment_days: [{exp_id: expId, date: day(0), arm: 'on'}],
      waiting_on: [{id: id(), status: 'open', subject: 'Question about the reading list', to_addr: 'instructor@example.edu', sent_at: at(-4, '10:00'), days_out: 4, nudge_draft_at: at(0, '03:00')}, {id: id(), status: 'open', subject: 'Workshop key deposit', to_addr: 'frontdesk@example.org', sent_at: at(-2, '10:00'), days_out: 2, nudge_draft_at: null}],
      news_items: [['tech_ai', 'Sample headline about a new open data set'], ['world', 'Sample headline about a river clean-up'], ['nba', 'Sample headline about a close game']].map(([topic, headline], i) => ({id: id(), date: day(0), rank: i + 1, topic, headline, summary: 'One invented sentence of summary.', source: 'Example News', url: 'https://example.com/news', feedback: null})),
      people: [['Sample Cousin', 'birthday', 3, 14], ['Sample Friend', 'birthday', 6, 2]].map(([name, kind, month, d]) => ({id: id(), name, kind, month, day: d, lead_days: 14})),
      fin_accounts: A, fin_transactions: tx, fin_rules: [], fin_recurring: [{payee: 'Example Stream', kind: 'monthly', avg_amount: 10, next_expected: day(11), active: true, ignored: false}], holdings: [], watch_tickers: [], stock_trade_acks: [],
      job_postings: postings, job_materials: [kit(jobA, 'strong'), kit(jobC, 'good')], job_outreach: [], job_outreach_drafts: [{id: id(), kind: 'first', company: 'Contoso', name: 'Sample Contact', title: 'Team lead', email: 'contact@example.com', email_confidence: 'guessed', subject: 'Student question about your team', body: 'Hello,\n\nThis is sample outreach text.', source_url: 'https://example.com', ready_at: at(0, '02:00')}],
      quests: [quest(21, 'Board game night', 2, {status: 'going'}), quest(22, 'Open studio pottery', 5, {status: 'saved'})],
      beans: caff.bags.map(b => Object.assign({status: 'open'}, b)), brew_log: brews, brew_log_v: brews, caffeine_log: [], card_attempts: [], credit_spends: [], gcal_outbox: [], push_subs: [],
    },
    rpc: {
      lifeos_credits: credits, lifeos_game: game, lifeos_score: score,
      lifeos_week_health: {headline: 'The week fits, with room on Friday.', days: seq(7, i => ({date: day(i), dow: WD(i), planned: [235, 210, 120, 260, 90, 60, 150][i], available: [360, 300, 420, 280, 400, 480, 420][i], status: i === 3 ? 'tight' : 'ok', overload: null})),
        projects: [{project: 'World Maps', open: 3, est_min: 155, next_due: day(0), at_risk: false, unplaced_min: 80}, {project: 'Intro Botany', open: 2, est_min: 150, next_due: day(0), at_risk: true, unplaced_min: 0}, {project: 'Workshop', open: 2, est_min: 100, next_due: day(0), at_risk: false, unplaced_min: 60}]},
      lifeos_sleep_stats: {duration_min: last.dur_min, debt_min: Math.max(0, 480 - last.dur_min), need_min: 480, baseline_n: 14, baseline_bed_clock: '23:55', baseline_wake_clock: '07:35', baseline_dur_min: 440, consistent: true, bed_dev_min: 24, wake_dev_min: 18, capacity_factor: 1, trend_dur_delta: 12, trend_dev_delta: -4, headline: 'On rhythm this week.', vitals: {rhr: 60, rhr_base: 61, hrv: 50, hrv_base: 48, flag: null, factor: 1}},
      lifeos_sleep_nights: nights, lifeos_body_scores: body, lifeos_health_days: nights.slice(-14).map((n, i) => ({date: n.date, steps: wave(i, 4, 11) * 1000, spo2: 97, resting_hr: 60 + i % 3, hrv: 48 + i % 5, resp: 14})),
      lifeos_adherence: {headline: 'Most blocks happen; evenings slip.', totals: {planned: 62, executed: 47, ghosted: 9, cut: 6, followed_pct: 76}, days: seq(14, i => ({date: day(i - 14), followed_pct: wave(i, 50, 100), in_slot: 2, off_slot: 1, attempted: 1, ghosted: i % 4 === 0 ? 1 : 0, cut: 0})), ghost_hours: [{hour: 21, n: 4}, {hour: 15, n: 2}]},
      lifeos_retention: {headline: 'maps 92% · science 85% · history 71%'}, lifeos_experiment_stats: {n_on: 4, n_off: 4, mean_on: 96, mean_off: 81, effect: 15, p_rough: .2, days_have: 8}, lifeos_caffeine_context: caff,
      lifeos_day_tags: [{tag: 'nap', src: 'manual'}], lifeos_tonight_line: {line: 'Aim for lights out by 11:30. The last espresso is mostly gone by then.'}, lifeos_dns_status: {enabled: false, blocked: false, wanted: false, in_sync: true},
      lifeos_tag_effects: [{tag: 'late-meal', nights: 5, base_nights: 21, confidence: 'ok', metrics: [{metric: 'deep_rem_min', label: 'deep+REM', delta: -14, d: -.6, worse: true}, {metric: 'asleep_min', label: 'asleep', delta: -22, d: -.4, worse: true}]}, {tag: 'nap', nights: 2, base_nights: 21, confidence: 'thin', metrics: [{metric: 'asleep_min', label: 'asleep', delta: 9, d: .2, worse: false}]}],
      lifeos_timeline: timeline,
      lifeos_money_week: {net_worth: {total_usd: 9300, linked_usd: 9300, twd: 0, twd_usd: 0}, month: {in: 1000, out: 300}, fx_usdtwd: 30, uncategorized: 0},
      lifeos_money_charts: {net_worth: seq(90, i => { const w = wave(i, 0, 4) * 50; return {d: day(i - 89), total: 8000 + i * 14 + w, cash: 4000 + i * 5, cards: -200, brokerage: 4200 + i * 9 + w, managed: 0, education: 0, foreign: 0}; }), portfolio: seq(120, i => ({d: day(i - 119), value: 4400 + i * 5 + wave(i, 0, 6) * 20, spy: 500 + i * .4})),
        returns: [['SPY', 1, 2, 4, 7, 2, 12], ['AAAX', 1, 4, 6, 9, 3, 15], ['BBBX', -1, 1, 3, 5, 1, 8], ['CCCX', 2, -3, -5, -4, -2, -9]].map(([ticker, w1, m1, m3, m6, ytd, y1]) => ({ticker, w1, m1, m3, m6, ytd, y1})), freshness: [...new Set(A.map(a => a.institution))].map(institution => ({institution, as_of: day(0), manual: false})), sync_errors: [], months, tuition: {due: day(60), amount: 1000}, cost_basis_total: 5040},
      lifeos_stocks_context: {tickers: holds.concat({ticker: 'DDDX', role: 'watch', close: 50, pct_1d: .2, rsi14: 48, pct_off_52wk_high: -12}), latest_report: {kind: 'daily', date: day(-1), summary: 'Sample analyst note. Nothing here is real.'}, unregistered_trades: []},
      lifeos_quests_deck: [quest(1, 'Campus stargazing', 1), quest(2, 'Bike repair basics', 3, {is_free: false, cost: '$5', event_type: 'workshop'}), quest(3, 'Outdoor film', 4), quest(4, 'Trail clean-up morning', 6, {all_day: true}), quest(5, 'Chess in the park', 7)],
      lifeos_quests_candidates: [{id: 1, kind: 'ig', handle: 'sample_events', label: null, seen_count: 4, seen_from: ['sample club']}],
      lifeos_explore_feed: [{id: 1, kind: 'curio', mode: 'comeback', topic: 'maps', tags: ['history'], hook: 'Why are many old maps drawn with east at the top?', body: 'Because the sunrise was the easiest direction to agree on. **Orient** still means "face east".', source_name: 'Example Atlas', source_url: 'https://example.com'},
        {id: 2, kind: 'guess', mode: 'new', topic: 'nature', tags: [], hook: 'How many leaves does a large oak have?', body: 'Estimates run around 200,000.', guess_min: 1000, guess_max: 1000000, answer_unit: 'leaves', _answer: 200000, source_name: 'Example Almanac', source_url: null},
        {id: 3, kind: 'lesson', mode: 'new', topic: 'winds', track: 'weather', lesson_no: 3, hook: 'Why coasts are windy', body: 'Land warms faster than water.\n\n- Warm air rises over land\n- Cool air moves in from the sea', question: 'Which way does a sea breeze blow at noon?', source_name: null}],
      lifeos_explore_stats: {today: 4, calibration: 71, liked: 18, due_back: 1, unseen: 40},
    }};
}
const set = (f, key, value) => { const r = f.tables.lifeos_settings.find(s => s.key === key); if (r) r.value = value; };
const openSession = (f, H, o) => f.tables.focus_sessions.push(Object.assign({id: H.id(), task_id: null, label: null, energy: 'FOCUS', started_at: H.ago(37), ended_at: null, credit_rate: 1}, o));
const NOTHING = {__error: {code: 'P0001', message: 'sample error: not available for this account'}};
const NOW = '2027-02-09T14:20:00';   // a Tuesday

const make = (now, change) => ({now, build: d => { const H = helpers(d), f = base(H); if (change) f.changed = change(f, H); return {tables: f.tables, rpc: f.rpc}; }});
const scenarios = {
  normal: make(NOW),
  'clocked-task': make(NOW, (f, H) => { f.T.lab.status = 'in_progress'; openSession(f, H, {task_id: f.T.lab.id, energy: 'DEEP'}); }),
  'clocked-general': make(NOW, (f, H) => openSession(f, H, {label: 'Reading at the library', started_at: H.ago(72)})),
  overfull: make('2027-02-09T16:45:00', (f, H) => {
    const {task, tables: t, rpc: r} = f, {day, id} = H;
    const long = ' with every figure, both appendices and the reference list the instructor asked for on Monday';
    // 6 from normal + 9 more = 15 open tasks
    t.tasks.push(task('Rewrite the field trip summary' + long, {project: 'Intro Botany and Field Methods, Section Two', due: day(-3), energy: 'DEEP', est_minutes: 120, deadline_type: 'hard', priority: 'high'}), task('Submit the workshop safety form', {due: day(-6), energy: 'LIGHT', est_minutes: 10, deadline_type: 'hard', priority: 'high'}),
      task('Compare_three_projection_methods_and_write_one_paragraph_each', {project: 'World Maps', due: day(-1), energy: 'DEEP', est_minutes: 90}), ...['Fix the broken citation links', 'Practice quiz 5', 'Clean the workbench', 'Email the lab group', 'Prepare slides for the reading group', 'Sort the seed labels'].map((x, i) => task(x, {due: day(i % 2 ? 0 : -1), energy: ['FOCUS', 'DEEP', 'LIGHT'][i % 3], est_minutes: [30, 60, 25][i % 3], project: ['World Maps', 'Intro Botany', 'Workshop'][i % 3]})));
    // 3 from normal + 5 more = 8 job actions
    t.tasks.push(...[['Interview: Adventure Works final round, on-site panel with four interviewers and a short presentation', 2, 60], ['Survey: Litware candidate form', -2, 10], ['OA: Wingtip Toys timed assessment', 0, 90], ['Action: background check form for Proseware', 1, 20], ['Watch: Contoso application status', null, 5]].map(([x, d, est_minutes]) => task(x, {project: 'Rat Race', due: d == null ? null : day(d), energy: est_minutes > 30 ? 'DEEP' : 'LIGHT', est_minutes, priority: 'high'})));
    t.tasks.push(...['Answer the survey from the student paper about how the new study spaces are being used', 'Choose a lunch option for the department picnic', 'Read the updated bike storage rules'].map((x, i) => task(x, {energy: 'LIGHT', est_minutes: 5, created_at: H.at(-1 - i, '11:00'), notes: `[from email ${day(-1 - i)} from Example Campus Office of Student Activities and Events: long sender name]`})));
    t.briefs[0].plan.push({title: 'Problem set 3, part B', est_minutes: 60, energy: 'DEEP'});   // shows the "from today's plan" rows
    Object.assign(t.day_load[0], {planned: 765, available: 285, ratio: 2.68, status: 'over', overload: '8.0h more planned than fits. Move Practice quiz 5, Clean the workbench and 4 more.'});
    t.plan_blocks.push({id: id(), date: day(0), start_min: 1290, end_min: 1410, title: 'Rewrite the field trip summary' + long, kind: 'task', task_id: null, energy: 'DEEP', locked: false, source: 'auto', gcal_id: null});
    Object.assign(r.lifeos_score, {score: 18, done_count: 3, plan_count: 18, picks: [], projected: 52, fit: .55, budget_min: 285});
    Object.assign(r.lifeos_credits, {balance: -12, spent: 58, gross: 60, debt: 14, gated: true, scroll_open: 'Sample feed (blocked)', wake_tier: 'partial', wake_bonus: 4, cap: 94, night_cap: true, night_cap_min: 20, night_left: 6});
    Object.assign(r.lifeos_body_scores[13], {ready: 48, sleep: 55, label: 'Run light', asleep_min: 330, debt_min: 150, bed_sd_min: 85, bed: '01:50', wake: '07:40'}); Object.assign(r.lifeos_sleep_nights[29], {bed: '01:50', wake: '07:40', dur_min: 330, deep: 48, rem: 70, core: 212, awake: 20, efficiency: 94}); r.lifeos_sleep_stats.duration_min = 330; r.lifeos_game.week[6].score = 18;
  }),
  empty: make('2027-02-09T10:05:00', (f, H) => {
    const t = f.tables, r = f.rpc, today = H.day(0);
    t.tasks = t.tasks.filter(x => x.status === 'done' && H.iso(new Date(x.completed_at)) < today && !x.parent_id); t.briefs = []; t.plan_blocks = []; t.goal_logs = []; t.waiting_on = []; t.cards = []; t.news_items = []; t.job_postings = []; t.job_materials = []; t.job_outreach_drafts = [];
    t.events = t.events.filter(e => e.date !== today); t.focus_sessions = t.focus_sessions.filter(s => s.started_at < H.at(0, '06:00'));
    t.day_load[0] = {date: today, planned: 0, available: 620, ratio: 0, status: 'ok', overload: null}; r.lifeos_score = {date: today, score: null, hit: false, done_count: 0, partial_count: 0, plan_count: 0, picks: [], projected: null, fit: null, budget_min: 0};
    Object.assign(r.lifeos_credits, {balance: 10, spent: 0, windows: 0, metered: 0, gross: 10, classes: [], start_here: null}); Object.assign(r.lifeos_game, {xp_today: 0, score: r.lifeos_score}); r.lifeos_game.week[6].score = null;
    r.lifeos_quests_deck = []; r.lifeos_quests_candidates = []; r.lifeos_explore_feed = []; r.lifeos_day_tags = []; r.lifeos_timeline = r.lifeos_timeline.filter(s => s.day < today);
  }),
  'new-user-nulls': make('2027-02-09T09:30:00', (f, H) => {
    const {task} = f; Object.keys(f.tables).forEach(k => { f.tables[k] = []; }); Object.keys(f.rpc).forEach(k => { f.rpc[k] = null; });
    const bare = {project: null, energy: null, est_minutes: null, priority: null, notes: null, chunk_index: null, created_at: null};
    f.tables.tasks = [task('My first task', Object.assign({}, bare, {due: H.day(0)})), task('A task with no date', bare)];
    f.tables.events = [{id: H.id(), date: H.day(0), start_time: '11:00', end_time: null, title: 'Event with no end time', source: null, gid: null}];
    ['lifeos_sleep_stats', 'lifeos_sleep_nights', 'lifeos_body_scores', 'lifeos_health_days'].forEach(k => { f.rpc[k] = NOTHING; });
    f.tables.waiting_on = NOTHING;
  }),
  vacation: make('2027-02-09T11:15:00', (f, H) => {
    const t = f.tables, r = f.rpc; t.freezes = [{id: H.id(), start_date: H.day(-2), end_date: H.day(4), reason: 'Cabin week'}]; set(f, 'vacation_mode', 'on');
    const drop = new Set([f.T.lab.id, f.T.deck.id, f.T.review.id, f.T.read.id]); t.tasks = t.tasks.filter(x => !drop.has(x.id)); t.plan_blocks = t.plan_blocks.filter(b => !drop.has(b.task_id) && b.kind === 'task' && b.date !== H.day(0) || b.task_id === f.T.laundry.id);
    t.briefs[0].plan = t.briefs[0].plan.slice(3, 4); t.briefs[0].start_here_task = f.T.laundry.title; t.events = t.events.filter(e => e.date < H.day(-2) || e.date > H.day(4)); t.events.push({id: H.id(), date: H.day(0), start_time: '14:00', end_time: '17:00', title: 'Lake hike', source: 'gcal', gid: 'gv'});
    Object.assign(r.lifeos_score, {score: null, hit: false, frozen: true, rest: true, picks: [], projected: null, plan_count: 2, done_count: 1}); Object.assign(r.lifeos_credits, {vacation: true, balance: 74, gross: 80, spent: 6, classes: [], start_here: null});
    r.lifeos_game.week.forEach((d, i) => { if (i === 4 || i === 5) d.state = 'rest'; }); r.lifeos_game.week[6].score = null; Object.assign(t.day_load[0], {planned: 30, available: 540, ratio: .06});
  }),
  // the odd ones: a far interview, five undated emails, a hard goal, work-only tasks, a plan block without times, tomorrow's flight, no day_load row for today
  edges: make(NOW, (f, H) => {
    const {task, tables: t} = f, {day, id} = H, goal = t.tasks.find(x => x.title === 'Finish the bridge model');
    Object.assign(goal, {due: day(1), deadline_type: 'hard'}); f.T.laundry.place_context = 'at_work'; f.T.laundry.title = 'Restock the farm stand'; t.briefs[0].plan.splice(3, 1);
    t.tasks.push(task('Interview: Adventure Works final round', {project: 'Rat Race', due: day(6), est_minutes: 60, deadline_type: 'hard', priority: 'high'}), task('OFFER: Litware summer role, reply', {project: 'Rat Race', est_minutes: 20}),
      task('Survey: Contoso candidate form', {project: 'Rat Race', due: day(8), energy: 'LIGHT', est_minutes: 10}), task('Count the seed trays', {due: day(0), place_context: 'at_work', energy: 'LIGHT', est_minutes: 15}),
      task('Label the sample jars', {due: day(0), est_minutes: 20, project: 'Field_methods_and_sample_handling_section_two_spring_term_shared_folder'}));
    ['Choose a lunch option for the picnic', 'Read the bike storage rules', 'Pick a locker size'].forEach((x, i) => t.tasks.push(task(x, {energy: 'LIGHT', est_minutes: 5, created_at: H.at(-2 - i, '11:00'), notes: `[from email ${day(-2 - i)} from Example Campus Office: notice]`})));
    t.events.push({id: id(), date: day(1), start_time: '18:40', end_time: '20:10', title: 'Flight to Sample City', source: 'gcal', gid: 'gflight'}, {id: id(), date: day(1), start_time: '17:00', end_time: '18:15', title: 'OA: Fabrikam coding test', source: 'jobmail', gid: null});
    Object.assign(t.plan_blocks[4], {start_min: null, end_min: null}); t.day_load.shift(); t.day_load[0].planned = 990;
  }),
  // the three reads TODAY depends on are refused, everything else loads
  failed: make(NOW, f => { ['tasks', 'events', 'plan_blocks'].forEach(k => { f.tables[k] = {__error: {code: '42501', message: 'sample error: permission denied'}}; }); }),
};
return {scenarios};
})();
