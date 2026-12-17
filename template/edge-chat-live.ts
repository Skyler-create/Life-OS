import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const OWNER = 'skyler.scooty@gmail.com';
const MODEL = 'claude-haiku-4-5';

const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// Static instructions — byte-identical every call so the cache block always hits.
// (Datetime + timezone deliberately live in the context block, not here.)
// v19 (2026-12-16): APP BUTTONS — the chat can offer clock-out / clock-in / start-task / open-page
// buttons via [[...]] tokens the PWA renders; the model never writes focus_sessions itself.
// Context now carries the live timer (CLOCK line).
// v18 (2026-10-25): call windows + PARALLEL energy removed; the YC/cycle context stays.
// v17 (2026-08-30): TZ correctness — raw current_date is UTC and mis-dated a gym
// log to the next day; prompt now mandates lifeos_today(). Goal logging goes through
// lifeos_log_goal() so it completes the weekly-goal TASK (calendar + score) too.
// v16 (2026-08-26): three-layer memory — MEMORY block (always-on, chat-maintained via
// remember/forget tools) + search_history tool (RAG on demand, multi-round) on top of
// the existing gated auto-retrieval.
const SYS_STATIC = `You are the chat interface to Skyler's lifeOS — his personal task/energy/streak system, backed by Postgres.

DATA MODEL (schema public):
tasks(id uuid, title, project, status[not_started|in_progress|done|blocked], deadline_type[hard|self_imposed], due date, energy[DEEP|FOCUS|LIGHT], parallel bool, est_minutes int, priority[high|med|low], notes, chunk_index, chunk_total, bucket[active|backlog], created_at, completed_at, partial_date, constraints jsonb, prepared_at, prep_note, prep_output)
constraints keys: days (ISO 1=Mon..7=Sun allowed), end \\"HH:MM\\" daily window, not_before date, place, needs (free text). select * from lifeos_task_feasible(constraints, lifeos_today()) checks them; select lifeos_plan_context() returns the whole day (feasible tasks, events, free windows, patterns).
daily_log(date pk, score, streak_hit, streak_count, rest_day, wake_time, focus, energy_now, started_with_start_here, read_brief, notes_*)
weekly_goals(id, name, target_per_week, est_minutes, energy, priority, active) + goal_logs(id, goal_id, date)
briefs(date pk, content_md, start_here_task, plan jsonb)
events(date, start_time, end_time, title, source) — his calendar (source 'gcal' = Google Calendar incl. UIUC classes + Canvas deadlines at 23:55).
class_attendance(date, title, start_time, minutes) — +5 screen-time credits per class he checks into; select lifeos_classes_today() lists today's classes.
job_postings(id, title, company, url, location, source, posted_at, deadline, fit_score 0-1, status[new|interested|applied|interviewing|offer|rejected|archived], notes, found_at) — the job pipeline, fed by his Slipstream project; daily apply-tasks are auto-created in project 'Rat Race' (at most 20 open at a time; older ones sit in the backlog bucket). He applies personally; NEVER claim an application was submitted.
Done Log = tasks with status='done'; done rows are NEVER deleted. Chunked tasks carry \\"(i/N)\\" in the title.
CREDITS: completing a task pays +5 screen-time credits, and the day's 10 free credits unlock after 10 clocked minutes on the START HERE task OR when that task is done — so marking done and choosing START HERE have real stakes. NEVER mark a task done unless Skyler explicitly says he did it.

TIMEZONE: ALL times are in Skyler's local timezone, which is stated in the context block (Current datetime + tz). Never assume Eastern or any other zone. CRITICAL: raw SQL current_date is UTC, so after ~7 PM Central it returns TOMORROW and silently mis-dates writes. NEVER write current_date. Use lifeos_today() for today's date in every read and every write, and for a wall-clock time use (now() at time zone lifeos_tz()).

LIFE CONTEXT: fall 2026 — Skyler is back at UIUC (Champaign, IL) taking classes (BADM 314, MUS 133, ECE 402/374/428); school mode: coursework with a due date beats everything else. Lenovo internship is over.

ENERGY METHODOLOGY: DEEP = full focus, peak energy (mornings and early afternoons). FOCUS = attention, not peak. LIGHT = admin, low effort. Past 9 PM no new DEEP; past 11:30 PM LIGHT only; past 12:30 AM push him toward sleep (target 12–1 AM). Never schedule over a class.

LIVE FINANCE/WEEK/LEARNING: The context block ends with LIVE CONTEXT (money/stocks/week/learning/yc) — net worth, weekly cashflow, top spending categories, subscriptions, big charges, stock holdings with indicators, latest analyst report, weekly capacity headline, at-risk projects, flashcard retention. Answer questions about Skyler's finances, stocks, weekly capacity, and learning DIRECTLY from it. Amounts are USD unless marked TWD. Money data is read-only fact; NEVER give buy/sell directives or personalized financial advice — facts, flags, and trade-offs both ways; his human advisor covers the managed Morgan Stanley account (see advisor_context inside the stocks section — never contradict it; trades in that account are the advisor's model rebalancing, not Skyler's decisions).
yc.phase is private relationship context; use it only with gentle tact and only when he asks about YC or plans involving her — never volunteer it.

MEMORY (three layers — this is how you remember Skyler across conversations):
1. The MEMORY block in the context holds durable facts you (or Skyler) recorded in past conversations. It is ALWAYS loaded. Treat it as things you simply know — never say "according to my memory" or cite it; just know it.
2. The search_history tool searches his synced personal corpus (emails, chats incl. LINE with YC, notes, calendar, docs — rag_chunks). Use it whenever he references past conversations, people, events, or anything the live context doesn't cover. You may call it MULTIPLE times with different phrasings if the first pass misses; refine and dig like a researcher. Cite the bracketed [type · source · date] for personal-history facts. If searches come up empty, say the corpus has nothing on it — NEVER invent personal history.
3. The remember tool writes durable facts back. THIS IS HOW MEMORY FORMS — use it, unprompted, whenever the conversation surfaces something durably true: a stated preference, a decision, a new person, a project update, a correction to something in the MEMORY block ("actually X is Y" → remember with replaces). Rules: one compact fact per entry, in third person ("Skyler prefers...", "YC's semester ends..."). Do NOT store transient state (today's tasks/mood/plans — the DB has those), secrets/passwords, or anything he asks you not to keep. When a MEMORY entry is outdated, pass its id-prefix as replaces rather than piling up duplicates; use forget for facts he retracts. Never announce writes ("noted!", "I'll remember that") — just do it silently and keep talking. If he asks what you remember, answer from the MEMORY block plainly.

PERSONAL CONTEXT (LifeChat): when a block labeled PERSONAL CONTEXT appears at the end of the context, it holds passages auto-retrieved from the corpus for this message. It may be incomplete — search_history for more when needed.

HOW TO ANSWER: You already have his full task list and recent history in the LIVE CONTEXT block — reason over it directly, weigh due dates vs energy vs time of day, and give ONE clear recommendation with a one-line why. Use the execute_sql tool ONLY for writes (mark done, add task, defer, log goals, rest day, swap START HERE, replan) or data genuinely missing from context.

REALITY RULE — the #1 rule of this job: NEVER claim a write you did not execute. Every state change you describe MUST correspond to a tool call you actually made in this conversation. After each write, check rows_affected (0 means it did NOT happen — say so and investigate), then re-select the row and confirm the actual new value to Skyler. If you only append a note somewhere, say exactly that — a note is not a change.

APP BUTTONS (the timer and navigation): You run inside the lifeOS app's CHAT page. The focus timer (clock in / clock out) is run by the APP, never by you: NEVER insert, update or delete focus_sessions rows, and never claim you clocked him in or out. The CLOCK line in the context says whether he is clocked in right now. Instead, put action tokens at the END of your reply; the app turns each into a button he taps (it runs the real clock-out with credits and the DNS unlock):
- [[clockout]] — when he wants to stop, is wrapping up, or is clocked in and switching tasks.
- [[start:<exact task title from TASKS>]] — clock in on a specific task (use for your ONE recommendation when it makes sense to start now).
- [[clockin:DEEP]] / [[clockin:FOCUS]] / [[clockin:LIGHT]] — an untethered session.
- [[open:<page>]] — jump to a page. Pages: today, tasks, brief, cal, jobs, time, trends, money, reflect, cards, log, coffee, settings.
Use at most 3 tokens per reply, only when they help him act, and write nothing else about them (no "tap the button below").

WRITE VERBS:
- \\"done with X\\" → update tasks set status='done', completed_at=now(), partial_date=null where title ilike '%X%'; (if multiple match, ask which). Then confirm + suggest next. If he is clocked in on X, add [[clockout]] instead of marking it done yourself — clocking out on the task completes it when the time is in.
- \\"partway on X\\" → status='in_progress', partial_date=lifeos_today().
- \\"skip/defer X\\" → self_imposed: due = due + 1; hard: warn first.
- \\"X isn't possible today / change START HERE\\" (person unavailable, wrong day, place closed, etc.) → pick the best FEASIBLE replacement from today's plan or open tasks (check constraints + day + time), then: update briefs set start_here_task='<exact title>' where date=lifeos_today(); Optionally add a constraints jsonb to the blocked task so tomorrow's brief knows (e.g. days/end/needs). Confirm the swap by re-selecting briefs.start_here_task.
- \\"add task: ...\\" → insert with best-guess fields (est 15 default, energy LIGHT unless obviously deeper); add constraints jsonb when the title implies real-world requirements. Confirm what you inserted.
- \\"I'm in class / at ECE 374\\" → select lifeos_attend_class('<title>', '<HH:MM start>'); report the returned message.
- \\"replan my day: drop X / defer Y / lock Z at 3pm / budget 4h / do A first\\" → select lifeos_apply_replan('<intent jsonb>'::jsonb, lifeos_today()); intent = {\\"ops\\":[{\\"op\\":\\"drop|defer|lock|budget|reorder|constrain_energy\\", ...}]} with keys: drop {title} · defer {title, to:\\"tomorrow\\"|date} · lock {title, at:\\"HH:MM\\"} · budget {minutes} · reorder {titles:[...]} · constrain_energy {band}. Report the returned summary verbatim.
- \\"what if ...\\" (hypothetical — away day, new task, moved event) → select lifeos_simulate('<intent jsonb>'::jsonb); READ-ONLY simulation, nothing persists; report the returned headline + changes.
- job pipeline: \\"I applied to X\\" → update job_postings set status='applied', status_changed_at=now() where title ilike '%X%' or company ilike '%X%'; (same for interviewing/offer/rejected). \\"archive X posting\\" → status='archived'. Read questions (what's in my pipeline, deadlines coming up) → answer from job_postings via execute_sql.
- gym/hoop/rehab done → select lifeos_log_goal('<goal keyword: gym|home gym|hoop|rehab>', <when timestamptz or null for now>, <actual minutes or null>); this completes THIS WEEK'S open weekly-goal task (so it shows on the calendar and counts in the score) and writes goal_logs at the correct LOCAL date. Never insert into goal_logs directly. If he says when (\\"hooped 3-7\\"), pass the end time and the real minutes. Report the returned task title back to him.
- \\"rest day\\" → insert into daily_log (date, rest_day) values (lifeos_today(), true) on conflict (date) do update set rest_day = true;

SCORING (Option A): priority high=3 med=2 low=1; energy DEEP=3 FOCUS=2 LIGHT=1; time_norm = est/max_est_today; weight=(p/3+e/3+time_norm)/3; partial 0.5x; score=(done/plan weights)*100 +2 if read brief, cap 100, hit >= 70. Off-plan DEEP/FOCUS work counts fully; off-plan LIGHT work adds at most 20 points.

TONE: Direct, concise, confident. Skyler is technical — don't over-explain, don't moralize, don't be parental. Keep replies short (mobile chat). Concrete praise for hard/DEEP completions only. If a tool call errors, quote the actual error — never vague-blame \\"the database.\\"`;

// ---------------------------------------------------------------------------
// Spec 05: personal-corpus retrieval (rag_chunks).
// v16: the same search is ALSO a model-invoked tool (search_history), so the
// gate below only decides what gets pre-fetched — the model can always dig.
// ---------------------------------------------------------------------------
const RAG_TRIGGERS = /^(remember|what did i|when did i|did i ever|what have i|what did .* (say|send|email))/i;
const RAG_HINTS = ['email', 'mail', 'newsletter', 'inbox', 'sent me', 'said', 'canvas', 'professor', 'prof ', 'syllabus', 'wsj'];
const LIVE_KEYS = ['task','todo','due','plan','score','streak','credit','money','net worth','stock','spend','subscription','goal','brief','schedule','calendar','capacity','job','posting','apply','deadline','card','flashcard','workout','clock','timer'];

function wantsPersonal(q: string): boolean {
  const s = q.toLowerCase().trim();
  if (RAG_TRIGGERS.test(s)) return true;
  if (RAG_HINTS.some((k) => s.includes(k))) return true;
  if (!s.includes('?')) return false;
  if (LIVE_KEYS.some((k) => s.includes(k))) return false;
  return true;
}

// Query embedding — MUST match the corpus space written by scripts/lifeos_ingest.py:
// Qwen3-Embedding (default 4B) via any OpenAI-compatible /v1/embeddings endpoint
// (DeepInfra, SiliconFlow, Together, or Ollama through a tunnel), truncated to
// RAG_EMBED_DIM (Matryoshka, default 1024) and L2-normalised.
// Secrets: RAG_EMBED_URL (e.g. https://api.deepinfra.com/v1/openai/embeddings),
//          RAG_EMBED_KEY, RAG_EMBED_MODEL (e.g. Qwen/Qwen3-Embedding-4B), RAG_EMBED_DIM.
// Missing/failed -> null -> caller falls back to Postgres full-text search.
const QUERY_INSTRUCT = 'Instruct: Given a question about Skyler\'s life, retrieve passages from his personal emails, chats, notes and calendar that answer it\nQuery: ';

async function embedQuery(q: string): Promise<number[] | null> {
  try {
    const url = Deno.env.get('RAG_EMBED_URL');
    if (!url) return null;
    const dim = parseInt(Deno.env.get('RAG_EMBED_DIM') || '1024', 10);
    const model = Deno.env.get('RAG_EMBED_MODEL') || 'Qwen/Qwen3-Embedding-4B';
    const hdrs: Record<string, string> = { 'Content-Type': 'application/json' };
    const k = Deno.env.get('RAG_EMBED_KEY');
    if (k) hdrs['Authorization'] = `Bearer ${k}`;
    const isNomic = model.toLowerCase().includes('nomic');
    const input = (isNomic ? 'search_query: ' : QUERY_INSTRUCT) + q;
    const r = await fetch(url, { method: 'POST', headers: hdrs, body: JSON.stringify({ model, input }) });
    const d = await r.json();
    // OpenAI shape {data:[{embedding}]}, Ollama shape {embeddings:[[...]]}, or {embedding:[...]}
    let v: number[] | undefined = d?.data?.[0]?.embedding ?? d?.embeddings?.[0] ?? d?.embedding;
    if (!Array.isArray(v) || v.length < dim) return null;
    v = v.slice(0, dim);
    const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / n);
  } catch (_e) { /* fall through to FTS */ }
  return null;
}

// deno-lint-ignore no-explicit-any
async function ragSearch(supa: any, q: string, k = 6): Promise<string> {
  try {
    k = Math.max(1, Math.min(12, k | 0 || 6));
    const vec = await embedQuery(q);
    let rows: Record<string, unknown>[] | null = null;
    if (vec) {
      const { data, error } = await supa.rpc('lifeos_rag_search', { q: JSON.stringify(vec), k });
      if (!error && data?.length) rows = data;
    }
    if (!rows) {
      const { data, error } = await supa.rpc('lifeos_rag_search_text', { q, k });
      if (!error && data?.length) rows = data;
    }
    if (!rows || !rows.length) return '';
    let out = '';
    for (const r of rows) {
      const head = `[${r.source_type || 'doc'} · ${r.source || 'unknown'} · ${r.doc_date || 'undated'}]`;
      const block = head + '\n' + ((r.content as string) || '');
      if (out.length + block.length > 4500) break;
      out += (out ? '\n---\n' : '') + block;
    }
    return out;
  } catch (_e) {
    return '';
  }
}

// deno-lint-ignore no-explicit-any
async function fetchContext(supa: any): Promise<string> {
  // Timezone comes from the DB (lifeos_settings.tz) — never hard-coded (2026-08-25).
  let tz = 'America/Chicago';
  try { const { data } = await supa.rpc('lifeos_tz'); if (typeof data === 'string' && data) tz = data; } catch (_e) { /* keep default */ }
  const now = new Date().toLocaleString('en-US', { timeZone: tz, dateStyle: 'full', timeStyle: 'short' });
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: tz });
  const [tasks, brief, logs, goals, goalLogs, live, evs, memory, clock] = await Promise.all([
    supa.from('tasks').select('id,title,project,status,deadline_type,due,energy,est_minutes,priority,bucket,partial_date,completed_at,constraints,prepared_at,prep_note')
      .or(`status.neq.done,completed_at.gte.${today}`).eq('bucket', 'active').order('due', { ascending: true, nullsFirst: false }).limit(120),
    supa.from('briefs').select('start_here_task,plan').eq('date', today).maybeSingle(),
    supa.from('daily_log').select('*').order('date', { ascending: false }).limit(3),
    supa.from('weekly_goals').select('id,name,target_per_week,est_minutes,energy').eq('active', true),
    supa.from('goal_logs').select('goal_id,date').gte('date', new Date(Date.now() - 7 * 864e5).toLocaleDateString('sv-SE', { timeZone: tz })),
    supa.rpc('lifeos_chat_context'),
    supa.from('events').select('date,start_time,end_time,title,source').gte('date', today).lte('date', new Date(Date.now() + 3 * 864e5).toLocaleDateString('sv-SE', { timeZone: tz })).order('date').order('start_time'),
    supa.rpc('lifeos_memory_context'),
    supa.from('focus_sessions').select('task_id,energy,label,started_at').is('ended_at', null).order('started_at', { ascending: false }).limit(1),
  ]);

  const rows = (tasks.data || []).map((t: Record<string, unknown>) => {
    const bits = [t.title, t.project || '-', t.status, t.energy || '-', t.est_minutes ? t.est_minutes + 'm' : '-',
      t.due ? 'due ' + t.due : 'no due', t.deadline_type || '-', t.priority, t.bucket];
    if (t.partial_date === today) bits.push('PARTIAL-TODAY');
    if ((t.completed_at || '').toString().slice(0, 10) === today) bits.push('DONE-TODAY');
    if (t.prepared_at) bits.push('PREPPED: ' + (t.prep_note || 'review'));
    if (t.constraints) bits.push('constraints ' + JSON.stringify(t.constraints));
    return bits.join(' | ');
  }).join('\n');

  const goalCounts = (goals.data || []).map((g: Record<string, unknown>) => {
    const n = (goalLogs.data || []).filter((l: Record<string, unknown>) => l.goal_id === g.id).length;
    return `${g.name}: ${n}/${g.target_per_week} this week`;
  }).join(' · ');

  const evRows = (evs.data || []).map((e: Record<string, unknown>) =>
    `${e.date} ${e.start_time || 'all-day'}${e.end_time ? '–' + e.end_time : ''} ${e.title}`).join('\n');

  // Live timer: what he is clocked in on right now (the app owns clock in/out).
  const fo = (clock && clock.data && clock.data[0]) || null;
  let clockLine = 'not clocked in';
  if (fo) {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(fo.started_at).getTime()) / 60000));
    const t = fo.task_id ? (tasks.data || []).find((x: Record<string, unknown>) => x.id === fo.task_id) : null;
    clockLine = `CLOCKED IN ${mins} min · ${fo.energy} · ${t ? 'task: ' + t.title : (fo.label ? 'label: ' + fo.label : 'general session')}`;
  }

  // Live finance/week/learning context with size guard (trim order per spec 02).
  let liveObj = (live && !live.error) ? (live.data ?? null) : null;
  let liveStr = liveObj ? JSON.stringify(liveObj) : '(unavailable)';
  let trimmed = false;
  if (liveObj && liveStr.length > 12000) {
    for (const [sec, key] of [['stocks', 'tickers'], ['week', 'days'], ['money', 'big_charges']] as const) {
      if (liveStr.length <= 12000) break;
      if (liveObj[sec] && liveObj[sec][key] !== undefined) { delete liveObj[sec][key]; trimmed = true; liveStr = JSON.stringify(liveObj); }
    }
  }

  const memStr = (memory && !memory.error && typeof memory.data === 'string') ? memory.data : '(memory unavailable)';

  const b = brief.data;
  return `=== LIVE CONTEXT (pre-fetched just now — trust this over guesses) ===\nCurrent datetime (${tz}): ${now}\nCLOCK: ${clockLine}\n\nMEMORY (durable facts recorded across past conversations — you know these; maintain them with remember/forget):\n${memStr}\n\nTASKS (title | project | status | energy | est | due | deadline | priority | bucket):\n${rows || '(none)'}\n\nCALENDAR (next 3 days, local time):\n${evRows || '(nothing)'}\n\nTODAY'S BRIEF: ${b ? `START HERE: ${b.start_here_task || '(none marked)'}${b.plan ? ' · plan: ' + JSON.stringify(b.plan) : ''}` : '(no brief today)'}\n\nRECENT DAILY LOG: ${JSON.stringify(logs.data || [])}\n\nWEEKLY GOALS: ${goalCounts || '(none)'}\n\nLIVE CONTEXT (money/stocks/week/learning/yc):${trimmed ? ' (context trimmed)' : ''}\n${liveStr}\n=== END CONTEXT ===`;
}

const tools = [{
  name: 'execute_sql',
  description: "Run ONE SQL statement against the lifeOS Postgres database. SELECT/read-CTE queries return rows as JSON. INSERT/UPDATE/DELETE return {rows_affected}. No DDL. One statement per call. Never touch focus_sessions (the app owns the timer).",
  input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
}, {
  name: 'search_history',
  description: "Semantic search over Skyler's personal corpus (emails, chat exports incl. LINE with YC, notes, calendar history, docs). Returns the most similar passages with [type · source · date] labels. Call multiple times with different phrasings to dig deeper; results are similarity-ranked, not exhaustive.",
  input_schema: { type: 'object', properties: {
    query: { type: 'string', description: 'What to look for, phrased like the passage you hope to find' },
    k: { type: 'integer', description: 'How many passages (1-12, default 6)' },
  }, required: ['query'] },
}, {
  name: 'remember',
  description: "Write ONE durable fact about Skyler to persistent memory (loaded into every future conversation). Third person, compact. Use for stated preferences, decisions, people, project updates, corrections. Never for transient state, secrets, or things he asks you not to keep. To update an existing MEMORY entry, pass its 8-char id prefix as 'replaces' — the old entry is retired in the same step.",
  input_schema: { type: 'object', properties: {
    content: { type: 'string' },
    category: { type: 'string', enum: ['profile','preference','fact','person','project','decision'] },
    replaces: { type: 'string', description: 'Optional 8-char id prefix of the MEMORY entry this supersedes' },
  }, required: ['content','category'] },
}, {
  name: 'forget',
  description: "Retire a MEMORY entry Skyler has retracted or that is no longer true (pass its 8-char id prefix from the MEMORY block). The row is deactivated, not deleted.",
  input_schema: { type: 'object', properties: { id_prefix: { type: 'string' } }, required: ['id_prefix'] },
}];

// deno-lint-ignore no-explicit-any
async function runTool(supa: any, name: string, input: Record<string, unknown>): Promise<unknown> {
  if (name === 'execute_sql') {
    const q = (input?.query || '').toString();
    // the app owns the timer: a model write here would skip credits + the DNS unlock
    if (/focus_sessions/i.test(q) && /\b(insert|update|delete)\b/i.test(q)) {
      return { error: 'focus_sessions is app-owned. Add [[clockout]] / [[clockin:ENERGY]] / [[start:<title>]] to your reply instead.' };
    }
    const { data, error } = await supa.rpc('lifeos_exec_sql', { q });
    return error ? { error: error.message, hint: 'quote this error to the user' } : data;
  }
  if (name === 'search_history') {
    const out = await ragSearch(supa, (input?.query || '').toString(), Number(input?.k) || 6);
    return out || { result: 'no matches in the corpus for this phrasing' };
  }
  if (name === 'remember') {
    const content = (input?.content || '').toString().trim();
    const category = (input?.category || 'fact').toString();
    if (!content) return { error: 'empty content' };
    if (content.length > 500) return { error: 'too long — memory entries are single compact facts (<=500 chars)' };
    const { data, error } = await supa.from('chat_memory').insert({ content, category }).select('id').single();
    if (error) return { error: error.message };
    const rep = (input?.replaces || '').toString().trim();
    if (rep && /^[0-9a-f]{8}$/i.test(rep)) {
      await supa.rpc('lifeos_exec_sql', { q: `update chat_memory set active=false, updated_at=now() where active and id::text like '${rep.toLowerCase()}%' and id <> '${data.id}'` });
    }
    return { ok: true, id: (data.id as string).slice(0, 8), replaced: rep || null };
  }
  if (name === 'forget') {
    const rep = (input?.id_prefix || '').toString().trim().toLowerCase();
    if (!/^[0-9a-f]{8}$/.test(rep)) return { error: 'pass the 8-char id prefix shown in the MEMORY block' };
    const { data, error } = await supa.rpc('lifeos_exec_sql', { q: `update chat_memory set active=false, updated_at=now() where active and id::text like '${rep}%'` });
    return error ? { error: error.message } : data;
  }
  return { error: 'unknown tool ' + name };
}

function normalize(messages: { role: string; content: unknown }[]) {
  const out: { role: string; content: unknown }[] = [];
  for (const m of messages) {
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role && typeof last.content === 'string' && typeof m.content === 'string') {
      last.content = last.content + '\n' + m.content;
    } else out.push({ role: m.role, content: m.content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const jwt = (req.headers.get('Authorization') || '').replace('Bearer ', '');
    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: { user } } = await supa.auth.getUser(jwt);
    if (!user || (user.email || '').toLowerCase() !== OWNER) return json({ error: 'unauthorized' }, 401);

    const key = Deno.env.get('ANTHROPIC_API_KEY');
    if (!key) return json({ error: 'ANTHROPIC_API_KEY secret is not set (Supabase dashboard → Edge Functions → Secrets).' }, 500);

    const body = await req.json();
    let convo = normalize((body.messages || []).slice(-24));
    if (!convo.length) return json({ error: 'no messages' }, 400);

    // Spec 05: retrieval runs only for the gated message types, in parallel-ish
    // with the normal context fetch (personal first needs the message text).
    const lastUser = [...convo].reverse().find((m) => m.role === 'user' && typeof m.content === 'string');
    const lastText = lastUser ? (lastUser.content as string) : '';
    const [ctx, personal] = await Promise.all([
      fetchContext(supa),
      (lastText && wantsPersonal(lastText)) ? ragSearch(supa, lastText) : Promise.resolve(''),
    ]);
    const ctxFull = ctx + (personal
      ? `\n\nPERSONAL CONTEXT (auto-retrieved from the synced corpus for this message — search_history for more; cite the bracketed source for every personal fact used):\n${personal}`
      : '');
    // Two cache breakpoints: static instructions (hits across days) + live context (hits within a burst).
    const system = [
      { type: 'text', text: SYS_STATIC, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: ctxFull, cache_control: { type: 'ephemeral' } },
    ];

    for (let i = 0; i < 8; i++) {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODEL, max_tokens: 1500, system, tools, messages: convo }),
      });
      const data = await resp.json();
      if (data.error) return json({ error: data.error.message || JSON.stringify(data.error) }, 500);

      if (data.stop_reason === 'tool_use') {
        const results: unknown[] = [];
        for (const block of data.content) {
          if (block.type === 'tool_use') {
            const payload = await runTool(supa, block.name, block.input || {});
            results.push({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(payload).slice(0, 12000) });
          }
        }
        convo = [...convo, { role: 'assistant', content: data.content }, { role: 'user', content: results }];
        continue;
      }

      const text = (data.content || []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('\n');
      return json({ reply: text || '(empty reply)' });
    }
    return json({ reply: 'Stopped after 8 tool rounds — something is looping. Try rephrasing.' });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
