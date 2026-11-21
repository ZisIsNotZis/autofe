// Does each task's OWN answer reach the first screen?
//
// first-screen-survey.mjs answers a weaker question: "is this first screen empty?" Its rule -- a
// statement is visible OR a record's first value is visible -- is right for understanding tasks and too
// generous for lookup ones, which is why a zero there does not settle this. This asks per task, using
// what the task itself declares.
//
//   node benchmarks/first-screen-by-task.mjs [--width 390] [--json out.json]
//
// The rule comes from the model, not from what happens to be rendered:
//   a task with `fields` asks the reader to read a field -> its answer is the first field value;
//   a task with no `fields` answers in prose             -> its answer is a visible statement.
//
// Classifying by render shape produced a wrong answer: linear's evaluate-fit renders 47 records as well
// as 9 statements, so "records exist" made it look like a lookup task whose answer sat at 2647px -- but
// it declares fields=0 and its statement is at 381px. The rendering is context; the declaration is the
// claim. `verb` alone is also not enough: aliyun's compare-instances and github's
// compare-signin-fields are verb=compare and still ask for field values.
//
// Not a gate: it exits 0 whatever it measures.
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

const MEASURE = `(() => {
  const row = document.querySelector('main [data-record]');
  const value = row ? row.querySelector('[data-property]') : null;
  const valueBox = value ? value.getBoundingClientRect() : null;
  const statements = [...document.querySelectorAll('[data-story-statement]')];
  const visibleStatements = statements.filter(node => {
    const box = node.getBoundingClientRect();
    return box.height > 0 && box.bottom > 0 && box.top < innerHeight;
  }).length;
  return {firstValueTop: valueBox ? Math.round(valueBox.top) : null,
    valueOnScreen: valueBox ? valueBox.top < innerHeight : null,
    statements: statements.length, visibleStatements, viewportHeight: innerHeight};
})()`;

const casesDirectory = path.join(ROOT, 'benchmarks/cases');
const rows = [];
for (const name of (await fs.readdir(casesDirectory)).sort()) {
  let html, model;
  try {
    html = await fs.readFile(path.join(casesDirectory, name, 'prototype.html'));
    model = JSON.parse(await fs.readFile(path.join(casesDirectory, name, 'model.json'), 'utf8'));
  } catch {
    continue;
  }
  const declared = new Map(model.tasks.map(task => [task.id, {verb: task.verb, fields: (task.fields || []).length}]));
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-by-task-'));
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
    // Five widths by default, matching first-screen-survey.mjs. Three was a narrower claim than the
    // one I quoted: "0 / 84" named a number that only covered 390, 768 and 1440.
    for (const width of (onlyWidth ? [onlyWidth] : [390, 600, 768, 1024, 1440])) {
      await send('Emulation.setDeviceMetricsOverride', {width, height: VIEWPORT_HEIGHT, deviceScaleFactor: 1, mobile: width <= 480});
      for (const task of tasks) {
        const decl = declared.get(task);
        if (!decl) continue;
        await evaluate('(() => { const b = [...document.querySelectorAll("[data-reader-task]")]'
          + '.find(x => x.dataset.readerTask === ' + JSON.stringify(task) + '); if (b) b.click(); })()');
        await evaluate('scrollTo(0,0)');
        await new Promise(resolve => setTimeout(resolve, 180));
        const measured = await evaluate(MEASURE);
        const wantsField = decl.fields > 0;
        const answerOnScreen = wantsField ? measured.valueOnScreen === true : measured.visibleStatements > 0;
        rows.push({name, width, task, verb: decl.verb, fields: decl.fields, wantsField,
          ...measured, answerOnScreen});
      }
    }
  } catch (error) {
    rows.push({name, error: String(error && error.message || error).slice(0, 160)});
  } finally {
    try {
      await browser?.close();
      await host?.close();
      await fs.rm(dir, {recursive: true, force: true});
    } catch {}
  }
}

const measured = rows.filter(row => !row.error);
const below = measured.filter(row => row.answerOnScreen === false);
if (jsonOut) {
  await fs.writeFile(path.resolve(jsonOut), JSON.stringify({rows, summary: {
    readings: measured.length,
    lookupWithFields: measured.filter(row => row.wantsField).length,
    proseOnly: measured.filter(row => !row.wantsField).length,
    answerBelowFirstScreen: below.length,
  }}, null, 2) + '\n');
}

console.log(`${measured.length} readings: `
  + `${measured.filter(row => row.wantsField).length} tasks that declare fields, `
  + `${measured.filter(row => !row.wantsField).length} that answer in prose`);
console.log(`answer below the first screen: ${below.length}`);
for (const row of below) {
  console.log(`  ${row.name} @${row.width} ${row.task} [${row.verb}, fields=${row.fields}] -> `
    + (row.wantsField ? `first value at ${row.firstValueTop}px`
      : `${row.visibleStatements}/${row.statements} statements visible`));
}
