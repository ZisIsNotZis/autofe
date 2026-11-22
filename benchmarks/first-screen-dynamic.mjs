// The second delivery path: does the DYNAMIC reader put each task's answer on the first screen?
//
//   node benchmarks/first-screen-dynamic.mjs [case ...]
//
// The static pages are covered by first-screen-by-task.mjs. There is another path -- server.mjs with
// presentation:'reader', driven by reading-client.mjs -- and it runs the same render(), so a projection
// change reaches it too. Two things about that path are easy to get wrong and are the reason this script
// exists rather than reusing the static one:
//
//   1. its task buttons are [data-runtime-task], not [data-reader-task]. Querying the static name returns
//      zero elements, which reads as "this page has no tasks" rather than "wrong selector".
//   2. it exposes `runtimeReader`, not `autoFEReader`.
//
// Not a gate: it exits 0 whatever it measures.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../semantic/test-browser.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const requested = process.argv.slice(2).filter(a => !a.startsWith('--'));
// Default to every case that has a delivered model, not a hand-picked three. A default list is a
// coverage claim: when it was three cases, "30 readings, 2 below the fold" read as the state of the
// dynamic path while seven cases had never been through it.
const CASES = requested.length ? requested
  : (await fs.readdir(path.join(ROOT, 'benchmarks/cases'))).sort();
const WIDTHS = [390, 768, 1440];

const rows = [];
const unmeasured = [];
const notCases = [];
const skippedServers = [];
for (const name of CASES) {
  const modelPath = path.join(ROOT, 'benchmarks/cases', name, 'model.json');
  let model;
  try {
    model = JSON.parse(await fs.readFile(modelPath, 'utf8'));
  } catch {
    notCases.push(name);
    continue;
  }
  const fieldsPerTask = new Map(model.tasks.map(task => [task.id, (task.fields || []).length]));
  // Port 0 lets the OS pick a free one; a random port collided with something else during a run
  // and the case was skipped as if it had no model.
  const port = 0;
  // Cases whose model declares assets need --artifacts; without it the page refuses to load and
  // reports nothing, which is not a reading. benchmarks/artifacts holds them by full sha256.
  const artifactsDir = path.join(ROOT, 'benchmarks/artifacts');
  const needsArtifacts = (model.assets || []).length > 0;
  const args = ['semantic/serve-reader.mjs', '--model', modelPath, '--port', String(port)];
  if (needsArtifacts) args.push('--artifacts', artifactsDir);
  const child = spawn(process.execPath, args,
    {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']});
  let log = '';
  child.stdout.on('data', chunk => { log += chunk.toString(); });
  child.stderr.on('data', chunk => { log += chunk.toString(); });
  let browser;
  try {
    for (let i = 0; i < 120 && !/Read-only publication: http/.test(log); i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const origin = (log.match(/Read-only publication: (http:\/\/\S+)/) || [])[1];
    if (!origin) {
      skippedServers.push({name, why: log.replace(/\s+/g, ' ').slice(0, 120)});
      continue;
    }
    browser = await launchBrowser();
    const {send, evaluate, wait} = browser;
    for (const width of WIDTHS) {
      await send('Emulation.setDeviceMetricsOverride', {width, height: 1000, deviceScaleFactor: 1, mobile: width <= 480});
      await send('Page.navigate', {url: origin + '/'});
      await wait('Boolean(globalThis.runtimeReader)', {timeout: 30000});
      // Wait for records rather than a fixed sleep: a zero here would otherwise mean "not loaded yet".
      for (let i = 0; i < 40 && (await evaluate('document.querySelectorAll("[data-record]").length')) === 0; i++) {
        await new Promise(resolve => setTimeout(resolve, 150));
      }
      // A model with assets needs --artifacts; without it the page says it could not load the
      // materials and renders nothing. Reporting that as "no task below the fold" would be a green
      // earned by never having run, so it is recorded as unmeasured instead.
      const loadState = await evaluate(`(() => ({
        notice: (document.querySelector('#notice') || {}).textContent || '',
        records: document.querySelectorAll('[data-record]').length}))()`);
      if (/无法载入资料|未能取得/.test(loadState.notice) && loadState.records === 0) {
        unmeasured.push({name, width, why: loadState.notice.slice(0, 60),
          assets: (model.assets || []).length});
        continue;
      }
      const tasks = await evaluate('[...document.querySelectorAll("[data-runtime-task]")].map(b => b.dataset.runtimeTask)');
      for (const task of tasks) {
        await evaluate('(() => { const b = [...document.querySelectorAll("[data-runtime-task]")]'
          + '.find(x => x.dataset.runtimeTask === ' + JSON.stringify(task) + '); if (b) b.click(); })()');
        await evaluate('scrollTo(0,0)');
        await new Promise(resolve => setTimeout(resolve, 260));
        const measured = await evaluate(`(() => {
          const row = document.querySelector('[data-record]');
          const value = row ? row.querySelector('[data-property]') : null;
          const box = value ? value.getBoundingClientRect() : null;
          const statements = [...document.querySelectorAll('[data-story-statement]')];
          const visible = statements.filter(s => { const b = s.getBoundingClientRect();
            return b.height > 0 && b.bottom > 0 && b.top < innerHeight; }).length;
          return {firstValueTop: box ? Math.round(box.top) : null,
            valueOnScreen: box ? box.top < innerHeight : null,
            statements: statements.length, visibleStatements: visible, viewport: innerHeight};
        })()`);
        const wantsField = (fieldsPerTask.get(task) || 0) > 0;
        const answerOnScreen = wantsField ? measured.valueOnScreen === true : measured.visibleStatements > 0;
        rows.push({name, width, task, wantsField, ...measured, answerOnScreen});
      }
      const verdict = await evaluate('runtimeReader.verify().ok');
      if (verdict !== true) console.log(`VERIFY FALSE ${name} @${width}`);
    }
  } finally {
    try { await browser?.close(); } catch {}
    try { child.kill(); } catch {}
  }
}

const below = rows.filter(row => row.answerOnScreen === false);
const notRun = skippedServers.length + unmeasured.length;
console.log(`\n${rows.length} readings on the dynamic reader; answer below the first screen: ${below.length}`
  + (notRun ? `  -- INCOMPLETE: ${notRun} case(s) produced no readings` : ''));
for (const row of below) {
  console.log(`  ${row.name} @${row.width} ${row.task}: first value at ${row.firstValueTop}px `
    + `(viewport ${row.viewport})`);
}
if (notCases.length) {
  console.log(`\nNOT A CASE (no model.json, nothing to measure): ${notCases.join(', ')}`);
}
if (skippedServers.length) {
  console.log('\nSERVER DID NOT START -- no readings taken for these:');
  for (const item of skippedServers) console.log(`  ${item.name}: ${item.why}`);
  console.log('  (usually a stale .cache/publication-sessions/<id> lock from an earlier run)');
}
if (unmeasured.length) {
  const byCase = [...new Set(unmeasured.map(u => `${u.name} (assets=${u.assets})`))];
  console.log(`\nUNMEASURED -- page could not load materials, so nothing was measured: ${byCase.join(', ')}`);
  console.log('  pass --artifacts <dir> for cases whose model declares assets; otherwise these are not');
  console.log('  readings, they are a missing input.');
}
// This line used to say the dynamic topbar was 212px against a static 153px, and blamed the wrap.
// Both numbers were wrong when measured at 390 (dynamic 212, static 215 -- the static one is taller),
// and so was the cause: the 139px came from a description paragraph printed above the task nav here
// while the static shell keeps the same text in a collapsed <details> after the results. Kept as a
// warning, because "same model, different shell" is still the thing to check first -- just measure the
// boxes (.scratch/1626/probe-stack2.mjs) instead of trusting a remembered number.
console.log('\nSame model, different shell: the two presentations do not lay out the same boxes above '
  + 'the results, so a task can be on screen in one and not the other. Measure the stack for the case '
  + 'in question; do not assume the topbar is the difference -- at 390 it was not.');
