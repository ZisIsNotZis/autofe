// Gate: for every case whose model declares a task with fields, the first field value of its
// first screen must be inside a 390x1000 viewport, in the DYNAMIC presentation.
//
// Why a separate script instead of a flag on first-screen-dynamic.mjs: that one is a measuring
// instrument and exits 0 whatever it finds (it is quoted in reports and must never be unable to
// report a bad number). This one only judges, and it must be able to fail.
//
// What it does NOT claim: not that the answer is complete or correct, only that the first value of
// the first row is not below the fold at one width. A case with no tasks/fields is reported as not
// applicable; a case whose materials fail to load is reported as unmeasured. Neither is a pass.
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../semantic/test-browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIDTH = 390;
const HEIGHT = 1000;
const only = process.argv.slice(2).filter(a => !a.startsWith('--'));

const casesDirectory = path.join(ROOT, 'benchmarks/cases');
const names = only.length ? only : (await fs.readdir(casesDirectory)).sort();
const rows = [];
const notApplicable = [];

const browser = await launchBrowser();
const {send, evaluate, wait} = browser;
try {
  for (const name of names) {
    const modelPath = path.join(casesDirectory, name, 'model.json');
    let model;
    try { model = JSON.parse(await fs.readFile(modelPath, 'utf8')); }
    catch { notApplicable.push({name, why: 'no model.json'}); continue; }
    const withFields = (model.tasks || []).filter(task => (task.fields || []).length > 0);
    if (!withFields.length) { notApplicable.push({name, why: 'no task declares fields'}); continue; }
    const args = ['semantic/serve-reader.mjs', '--model', modelPath, '--port', '0'];
    if ((model.assets || []).length) args.push('--artifacts', path.join(ROOT, 'benchmarks/artifacts'));
    const child = spawn(process.execPath, args, {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']});
    let log = '';
    child.stdout.on('data', c => { log += c; });
    child.stderr.on('data', c => { log += c; });
    try {
      const t0 = Date.now();
      while (!/Read-only publication: http/.test(log) && Date.now() - t0 < 30000) {
        await new Promise(r => setTimeout(r, 100));
      }
      const origin = (log.match(/Read-only publication: (http:\/\/\S+)/) || [])[1];
      if (!origin) {
        rows.push({name, task: '*', ok: false, why: 'server did not start: ' + log.replace(/\s+/g, ' ').slice(0, 100)});
        continue;
      }
      await send('Emulation.setDeviceMetricsOverride', {width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: true});
      await send('Page.navigate', {url: origin + '/'});
      await wait('Boolean(globalThis.runtimeReader)', {timeout: 30000});
      for (let i = 0; i < 60 && (await evaluate('document.querySelectorAll("[data-record]").length')) === 0; i++) {
        await new Promise(r => setTimeout(r, 150));
      }
      const notice = await evaluate("(document.querySelector('#notice') || {}).textContent || ''");
      const records = await evaluate('document.querySelectorAll("[data-record]").length');
      if (/无法载入资料|未能取得/.test(notice) && records === 0) {
        rows.push({name, task: '*', ok: false, unmeasured: true, why: notice.slice(0, 80)});
        continue;
      }
      const available = await evaluate('[...document.querySelectorAll("[data-runtime-task]")].map(b => b.dataset.runtimeTask)');
      for (const task of withFields) {
        if (!available.includes(task.id)) {
          rows.push({name, task: task.id, ok: false, why: 'task button absent from the page'});
          continue;
        }
        await evaluate(`(() => { const b = [...document.querySelectorAll("[data-runtime-task]")]`
          + `.find(x => x.dataset.runtimeTask === ${JSON.stringify(task.id)}); b.click(); })()`);
        await evaluate('scrollTo(0,0)');
        await new Promise(r => setTimeout(r, 320));
        const measured = await evaluate(`(() => {
          const row = document.querySelector('[data-record]');
          const value = row ? row.querySelector('[data-property]') : null;
          const box = value ? value.getBoundingClientRect() : null;
          return {top: box ? Math.round(box.top) : null, viewport: innerHeight,
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth};
        })()`);
        const onScreen = measured.top !== null && measured.top < measured.viewport;
        rows.push({name, task: task.id, ok: onScreen, top: measured.top,
          viewport: measured.viewport, overflow: measured.overflow,
          why: measured.top === null ? 'no first value rendered' : null});
      }
    } finally {
      try { child.kill(); } catch {}
    }
  }
} finally {
  try { await browser.close(); } catch {}
}

const failed = rows.filter(row => !row.ok);
const unmeasured = rows.filter(row => row.unmeasured);
// A vacuous pass is the failure mode this project keeps hitting: run in a fresh `git archive` of
// HEAD, every `model.json` is generated and absent, and an earlier version of this file printed
// "ok: 0 task(s) put their first value on a first screen" and exited 0 -- a green earned by
// measuring nothing. Zero measured tasks is a broken gate, not a clean bill.
const nothingMeasured = rows.filter(row => row.ok).length === 0;
for (const row of rows) {
  if (row.ok) continue;
  console.log(`${row.unmeasured ? 'UNMEASURED' : 'FAIL'} ${row.name} ${row.task}`
    + (row.top !== undefined ? `: first value at ${row.top}px of ${row.viewport}px` : '')
    + (row.why ? ` (${row.why})` : ''));
}
for (const item of notApplicable) console.log(`NOT APPLICABLE ${item.name}: ${item.why}`);
const measured = rows.length - unmeasured.length;
console.log(`\n${nothingMeasured
  ? `nothing measured: 0 task(s) judged, ${notApplicable.length} case(s) not applicable`
  : failed.length === 0
    ? `ok: ${measured} task(s) put their first value on a ${WIDTH}x${HEIGHT} first screen`
    : `${failed.length} of ${rows.length} task(s) did not`}`
  + `; not applicable: ${notApplicable.length}; unmeasured: ${unmeasured.length}`);
if (nothingMeasured) {
  console.log('no task was measured at all -- a gate that judged nothing cannot pass.');
  process.exitCode = 1;
} else if (failed.length) {
  console.log('a task whose answer is below the fold, or unmeasured, is not a pass.');
  process.exitCode = 1;
}
