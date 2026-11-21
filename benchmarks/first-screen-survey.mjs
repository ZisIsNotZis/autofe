// First-screen survey over the delivered cases.
//
// Question: after a reader opens a case and picks a task, is ANY business content visible without
// scrolling? This is geometry, not judgement -- it says nothing about whether the content is right.
// It exists because #1621 found one case where the first matching row sat 87px below a 1000px
// viewport, and one case is an anecdote. Run it before concluding anything about "the page shows the
// answer".
//
//   node benchmarks/first-screen-survey.mjs [--width 390] [--json out.json]
//
// Deliberately NOT a gate: it exits 0 whatever it measures. A layout shortfall is a product decision,
// not a build failure, and turning it into one would force the fix rather than report it.
//
// LIMIT worth knowing before quoting a result: "the answer is on screen" is decided by a rule
// (a statement is visible, OR a record's first value is visible), not by the case's declared task
// face. That rule is right for understanding tasks, whose answer IS the statement, and too generous
// for lookup tasks -- learn-microsoft's read-series-name shows its heading and a statement on the
// first screen while the fields a reader would actually read are further down, and this tool counts
// that as visible. So a zero here means "no first screen is empty", not "every task's answer is
// above the fold", and the second claim would need the declared face to decide per task.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../semantic/test-browser.mjs';
import {createArtifactHost} from '../semantic/artifact-host.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const VIEWPORT_HEIGHT = 1000;
const argv = process.argv.slice(2);
const argOf = flag => {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : null;
};
const onlyWidth = argOf('--width') ? Number(argOf('--width')) : null;
const jsonOut = argOf('--json');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

const casesDirectory = path.join(ROOT, 'benchmarks/cases');
const cases = [];
for (const name of (await fs.readdir(casesDirectory)).sort()) {
  const page = path.join(casesDirectory, name, 'prototype.html');
  try {
    await fs.access(page);
    cases.push({name, page});
  } catch {
    // No delivered page: nothing to measure.
  }
}

/** What a reader sees, per task and width: where the first record and its first value land. */
async function measureOne({name, page}) {
  const html = await fs.readFile(page);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-first-screen-'));
  let browser, host;
  try {
    await fs.writeFile(path.join(dir, 'lab.html'), html);
    await fs.writeFile(path.join(dir, 'manifest.json'), JSON.stringify({files: {'lab.html': hash(html)}}));
    host = await createArtifactHost({bundleRoot: dir});
    browser = await launchBrowser();
    const {send, evaluate, wait} = browser;
    await send('Page.navigate', {url: host.origin});
    await wait('Boolean(globalThis.autoFEReader)', {timeout: 30000});
    const tasks = await evaluate('[...document.querySelectorAll("[data-reader-task]")].map(b => b.dataset.readerTask)');
    const readings = [];
    // Five widths by default, not two. The first version measured 390 and 1440 and reported "zero
    // below the fold", which was true of those two and said nothing about the tablets in between --
    // a conclusion narrower than it looked. 600 / 768 / 1024 straddle the layout breakpoints.
    for (const width of (onlyWidth ? [onlyWidth] : [390, 600, 768, 1024, 1440])) {
      await send('Emulation.setDeviceMetricsOverride', {width, height: VIEWPORT_HEIGHT, deviceScaleFactor: 1, mobile: width <= 480});
      for (const task of tasks) {
        await evaluate('(() => { const b = [...document.querySelectorAll("[data-reader-task]")]'
          + '.find(x => x.dataset.readerTask === ' + JSON.stringify(task) + '); if (b) b.click(); })()');
        await evaluate('scrollTo(0,0)');
        await new Promise(resolve => setTimeout(resolve, 200));
        const measured = await evaluate(`(() => {
          // What kind of task is this? A task that answers with a STATEMENT (an understanding task) is
          // not short of an answer just because its record list starts far down the page. My first
          // version preferred a record whenever one existed and reported linear's evaluate-fit as a
          // 2647px shortfall, while the task's own statement -- the actual answer -- sat at 335px.
          const statementsOnScreen = [...document.querySelectorAll('[data-story-statement]')]
            .filter(node => { const b = node.getBoundingClientRect();
              return b.height > 0 && b.bottom > 0 && b.top < innerHeight; }).length;
          const row = document.querySelector('main [data-record]');
          const value = row ? row.querySelector('[data-property]') : null;
          const statement = document.querySelector('[data-story-statement]');
          const box = node => node ? node.getBoundingClientRect() : null;
          const rowBox = box(row), valueBox = box(value), statementBox = box(statement);
          // Any text of its own that is inside the viewport -- this is what "the reader sees" means.
          let visible = 0;
          const walk = node => {
            if (!node || node.nodeType !== 1) return;
            const b = node.getBoundingClientRect();
            if (b.height > 0) {
              const own = [...node.childNodes].filter(n => n.nodeType === 3)
                .map(n => n.textContent.trim()).filter(Boolean).length;
              if (own && b.bottom > 0 && b.top < innerHeight) visible++;
            }
            for (const child of node.children) walk(child);
          };
          walk(document.querySelector('main'));
          return {records: document.querySelectorAll('main [data-record]').length,
            firstRecordTop: rowBox ? Math.round(rowBox.top) : null,
            firstValueTop: valueBox ? Math.round(valueBox.top) : null,
            firstStatementTop: statementBox ? Math.round(statementBox.top) : null,
            statementsOnScreen, visibleTextNodes: visible, viewportHeight: innerHeight};
        })()`);
        // The answer counts as on-screen if EITHER form is there: a statement the task is about, or the
        // first value of a record. Which one is "the answer" depends on the task, and this tool cannot
        // tell without the case's declared face -- so it reports both and never claims more than that.
        const statementVisible = measured.statementsOnScreen > 0;
        const valueVisible = measured.firstValueTop !== null
          && measured.firstValueTop < measured.viewportHeight;
        readings.push({width, task, ...measured, statementVisible, valueVisible,
          answerOnFirstScreen: statementVisible || valueVisible});
      }
    }
    return {name, readings};
  } finally {
    try {
      await browser?.close();
      await host?.close();
      await fs.rm(dir, {recursive: true, force: true});
    } catch {}
  }
}

const results = [];
for (const entry of cases) {
  try {
    results.push(await measureOne(entry));
  } catch (error) {
    results.push({name: entry.name, error: String(error && error.message || error).slice(0, 200)});
  }
}

const report = {measuredAt: new Date().toISOString(), viewportHeight: VIEWPORT_HEIGHT, cases: results};
if (jsonOut) await fs.writeFile(path.resolve(jsonOut), JSON.stringify(report, null, 2) + '\n');

let shortfalls = 0;
for (const entry of results) {
  if (entry.error) { console.log(entry.name.padEnd(32), 'ERROR', entry.error); continue; }
  for (const reading of entry.readings) {
    if (reading.answerOnFirstScreen === false) {
      shortfalls++;
      const where = reading.records > 0
        ? 'first value at ' + reading.firstValueTop
        : 'first statement at ' + reading.firstStatementTop;
      console.log('BELOW-FOLD', entry.name, '@' + reading.width, reading.task, '--', where,
        'in a ' + reading.viewportHeight + 'px viewport (' + reading.visibleTextNodes + ' text nodes visible)');
    }
  }
}
console.log('\n' + shortfalls + ' task/width combination(s) put the answer below the first screen.');
