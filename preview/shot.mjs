// Screenshots of the preview. Exits 1 on any page error, console error, stuck load or off-origin request.
//   node preview/shot.mjs --view today --scenario normal --out C:\some\folder   (default: a temp folder, printed at the end)
//   --view a,b|all  --scenario a,b|all  --device phone,desktop  --scale 1  --no-full  --motion  --now 2027-02-09T22:30  --ls key:value
//   --eval "js" runs in the page once it has loaded (e.g. "openGameSheet()"), then the shot is taken.  --jobs 6 pages at once.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { start } from './serve.mjs';

const require = createRequire(import.meta.url);
function playwright(){
  try { return require('playwright'); } catch {}
  try { return require(path.join(execSync('npm root -g', {encoding: 'utf8'}).trim(), 'playwright')); } catch {}
  console.error('Playwright was not found. Install it once: npm install -g playwright && npx playwright install chromium'); process.exit(2);
}
const SCENARIOS = ['normal', 'clocked-task', 'clocked-general', 'overfull', 'empty', 'new-user-nulls', 'vacation', 'edges', 'failed'];
const VIEWS = ['today', 'tasks', 'brief', 'cal', 'quests', 'explore', 'chat', 'reflect', 'coffee', 'time', 'log', 'trends', 'money', 'jobs', 'cards', 'settings', 'more'];
const DEVICES = {
  phone: {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true},
  desktop: {viewport: {width: 1440, height: 900}},
};
const opt = {view: 'today', scenario: 'normal', device: 'phone,desktop', out: path.join(tmpdir(), 'lifeos-shots'), scale: '1', jobs: '6'};
const argv = process.argv.slice(2), FLAGS = ['no-full', 'motion'], KNOWN = [...Object.keys(opt), 'eval', 'now', 'ls', ...FLAGS];
for (let i = 0; i < argv.length; i++) {
  const [k, ...v] = argv[i].replace(/^--/, '').split('=');
  if (!argv[i].startsWith('--') || !KNOWN.includes(k)) { console.error('Unknown option: ' + argv[i]); process.exit(2); }
  opt[k] = FLAGS.includes(k) ? true : v.length ? v.join('=') : argv[++i];
}
const pick = (s, all, what) => { const l = s === 'all' ? all : s.split(','); const bad = l.filter(x => !all.includes(x)); if (bad.length) { console.error(`Unknown ${what}: ${bad.join(', ')}. Use: ${all.join(', ')}`); process.exit(2); } return l; };
const jobs = pick(opt.scenario, SCENARIOS, 'scenario').flatMap(scenario => pick(opt.view, VIEWS, 'view').flatMap(view => pick(opt.device, Object.keys(DEVICES), 'device').map(device => ({scenario, view, device}))));
const FONT = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
mkdirSync(opt.out, {recursive: true});

/* in the page: every query has been answered and painted, including the late background groups */
const settled = () => typeof LD !== 'undefined' && LD.everFull && !LD.chain && !LD.pending.size && !S._rdirty && !!LD.at.jobs && !!LD.at.quests && !!LD.at.explore
  && !document.getElementById('toast').classList.contains('show') && !document.querySelector('.g-ov');
/* in the page: how much taller the window must be for nothing to scroll (#main, or the desktop TODAY columns) */
const overflow = () => Math.max(0, ...[...document.querySelectorAll('#main, #main .dash-col, #main .dash-r, #sheetroot .sheet')].map(e => e.scrollHeight - e.clientHeight));

async function shoot(browser, url, j){
  const errors = [], notes = new Set(), dev = DEVICES[j.device];
  const ctx = await browser.newContext({...dev, deviceScaleFactor: +opt.scale, timezoneId: 'America/Chicago', locale: 'en-US', reducedMotion: opt.motion ? 'no-preference' : 'reduce', serviceWorkers: 'block'});
  try {
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('page error: ' + (e.stack || e.message || e).split('\n').slice(0, 3).join(' | ')));
    page.on('console', m => { if (m.type() !== 'error') return; if (FONT.test(m.location().url)) notes.add('web font did not load, fallback font used'); else errors.push('console error: ' + m.text()); });
    page.on('dialog', d => d.accept().catch(() => {}));
    await ctx.route(u => u.origin !== url, r => { const u = r.request().url(); if (FONT.test(u) || /^(data|blob):/.test(u)) return r.continue(); errors.push('off-origin request: ' + u); return r.abort(); });
    const q = new URLSearchParams({scenario: j.scenario, view: j.view}); if (opt.now) q.set('now', opt.now); if (opt.ls) q.set('ls', opt.ls);
    await page.goto(`${url}/preview?${q}`, {waitUntil: 'load', timeout: 20000});
    const wait = what => page.waitForFunction(settled, null, {timeout: 20000}).catch(async () => errors.push(`${what} did not settle: ` + await page.evaluate(() => { try { return JSON.stringify({view: S.view, loaded: !!S._loadedOnce, full: LD.everFull, pending: [...LD.pending], at: Object.keys(LD.at), bar: document.getElementById('stalebar')?.textContent}); } catch (e) { return String(e); } })));
    await wait('page');
    if (opt.eval) { await page.evaluate(opt.eval); await page.waitForTimeout(400); await wait('page after --eval'); }
    await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150);
    const name = path.join(opt.out, `${j.view}-${j.scenario}-${j.device}`);
    await page.screenshot({path: name + '.png'});   // what is on screen when the page opens
    if (!opt['no-full']) {
      let h = dev.viewport.height;
      for (let i = 0; i < 5; i++) { const more = await page.evaluate(overflow); if (more <= 0) break; h += more; if (h * +opt.scale > 16000) { h = Math.floor(16000 / +opt.scale); notes.add('page taller than 16000 px, full shot is cut'); i = 9; }
        await page.setViewportSize({width: dev.viewport.width, height: Math.ceil(h)}); await page.waitForTimeout(150); }
      await page.evaluate(() => { document.getElementById('main').scrollTop = 0; }); await page.waitForTimeout(100);
      await page.screenshot({path: name + '-full.png'});
    }
    const seen = await page.evaluate(() => { const m = document.getElementById('main'), t = m.innerText;
      return {text: t.trim().length, junk: (t.match(/[^\n]*\b(undefined|NaN|null|Infinity|\[object Object\])\b[^\n]*/g) || []).slice(0, 5), wide: m.scrollWidth - m.clientWidth, bar: document.getElementById('stalebar')?.textContent, blocked: [...new Set(window.__blocked.map(b => b.kind + ' ' + b.url))], writes: window.__writes.length}; });
    if (!seen.text) errors.push('#main is empty');
    if (seen.bar) errors.push('stale bar showing: ' + seen.bar);
    seen.junk.forEach(x => notes.add('suspicious text: ' + x.trim().slice(0, 90)));
    if (seen.wide > 0) notes.add(`#main is ${seen.wide}px too wide`);
    if (seen.blocked.length) notes.add('refused: ' + seen.blocked.join(', '));
  } catch (e) { errors.push(String(e.message || e).split('\n')[0]); }
  await ctx.close();
  console.log(`${errors.length ? 'FAIL' : 'ok  '} ${j.view} · ${j.scenario} · ${j.device}` + errors.map(e => '\n       ' + e).join('') + [...notes].map(n => '\n       note: ' + n).join(''));
  return errors.length;
}

const srv = await start(0), browser = await playwright().chromium.launch();
let bad = 0; const todo = jobs.slice();
await Promise.all([...Array(Math.min(+opt.jobs || 1, jobs.length))].map(async () => { for (let j; (j = todo.shift());) if (await shoot(browser, srv.url, j)) bad++; }));
await browser.close(); await srv.close();
console.log(`${jobs.length - bad}/${jobs.length} clean. Images: ${path.resolve(opt.out)}`);
process.exitCode = bad ? 1 : 0;
