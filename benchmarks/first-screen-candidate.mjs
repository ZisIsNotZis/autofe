// Try candidate first-screen layouts against every delivered case, without touching a single file.
//
// The delivered pages carry their own CSS and DOM, so a candidate can be applied at runtime: nothing on
// disk changes and the delivered readings stay valid. This answers "would this fix the shortfall, and
// what would it cost" with numbers rather than an opinion.
//
//   node benchmarks/first-screen-candidate.mjs [--variant reorder|compress] [--json out.json]
//
// Two variants, because they trade differently:
//
//   reorder  (default) move the explanatory prose that sits between the section heading and the record
//            list to AFTER the list. Nothing shrinks and nothing hides, so the 44px touch target the
//            page keeps for controls survives. This is the variant that costs nothing visible.
//
//   compress shrink the query form and task nav. Fixes the same four places but takes controls below
//            the 44px target -- the report prints that count so the trade is not buried.
//
// What it checks, in order of importance:
//   1. the page still passes its OWN verify(). A candidate that hides content fails here, because the
//      page reports "Business content is hidden" rather than letting anyone fake a shorter page;
//   2. no case that already showed its answer on the first screen loses it;
//   3. how many cases gain a visible answer;
//   4. the smallest control height, so a trade against the touch target is stated, not implied.
//
// It is not a gate: it exits 0 whatever it measures.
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
const variant = argOf('--variant') === 'compress' ? 'compress' : 'reorder';
const jsonOut = argOf('--json');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

export const COMPRESS_RULES = [
  '.reader .reader-tasks{margin-bottom:6px !important;gap:6px !important}',
  '.reader .reader-tasks button{min-height:32px !important;padding:4px 10px !important;font-size:12px !important}',
  '.reader .reader-query{gap:2px !important;margin-bottom:6px !important}',
  '.reader .reader-query-row{margin-bottom:2px !important;gap:6px !important}',
  '.reader .reader-query input,.reader .reader-query select,.reader .reader-query button{min-height:30px !important;padding:1px 8px !important;font-size:12px !important}',
  '.reader .reader-query p{font-size:11px !important;line-height:1.2 !important;margin:0 !important}',
  '.reader .reader-query label{font-size:12px !important;line-height:1.2 !important}',
];

// Move the prose between the heading and the rows to after the rows. The heading stays: a record list
// with no heading is a different problem, not a fix.
const REORDER = `(() => {
  const list = document.querySelector('main div.dossiers');
  if (!list) return {found: false, moved: 0};
  const parent = list.parentElement;
  const movable = [];
  for (const sibling of parent.children) {
    if (sibling === list) break;
    if (sibling.tagName === 'HEADER') continue;
    if (sibling.classList.contains('context')
        || String(sibling.className || '').includes('coverage')
        || sibling.classList.contains('scope')
        || sibling.querySelector('time')) movable.push(sibling);
  }
  for (const node of movable) parent.insertBefore(node, list.nextSibling);
  return {found: true, moved: movable.length};
})()`;

const MEASURE = `(() => {
  const row = document.querySelector('main [data-record]');
  const value = row ? row.querySelector('[data-property]') : null;
  const statement = document.querySelector('[data-story-statement]');
  const valueBox = value ? value.getBoundingClientRect() : null;
  const statementBox = statement ? statement.getBoundingClientRect() : null;
  const valueVisible = valueBox ? valueBox.top < innerHeight : false;
  const statementVisible = statementBox ? (statementBox.bottom > 0 && statementBox.top < innerHeight) : false;
  let smallest = Infinity;
  for (const el of document.querySelectorAll('.reader-query button, .reader-query input, '
      + '.reader-query select, .reader-tasks button')) {
    const height = el.getBoundingClientRect().height;
    if (height > 0 && height < smallest) smallest = height;
  }
  return {valueVisible, statementVisible, answerOnScreen: valueVisible || statementVisible,
    firstValueTop: valueBox ? Math.round(valueBox.top) : null,
    smallestControl: Number.isFinite(smallest) ? Math.round(smallest) : null,
    viewportHeight: innerHeight};
})()`;

const casesDirectory = path.join(ROOT, 'benchmarks/cases');
const names = [];
for (const entry of await fs.readdir(casesDirectory)) {
  try {
    await fs.access(path.join(casesDirectory, entry, 'prototype.html'));
    names.push(entry);
  } catch {}
}
names.sort();

const rows = [];
for (const name of names) {
  const html = await fs.readFile(path.join(casesDirectory, name, 'prototype.html'));
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-candidate-'));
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
    for (const width of [390, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', {width, height: VIEWPORT_HEIGHT, deviceScaleFactor: 1, mobile: width <= 480});
      for (const task of tasks) {
        // A fresh document for EACH half of the comparison. Applying the candidate and then walking
        // tasks on the same document leaves it in place, so every later "before" is already changed --
        // a comparison inside a polluted document measures nothing, which is how an earlier version of
        // this script reported one shortfall where there are four.
        const openTask = async () => {
          await send('Page.navigate', {url: host.origin});
          await wait('Boolean(globalThis.autoFEReader)', {timeout: 30000});
          await evaluate('(() => { const b = [...document.querySelectorAll("[data-reader-task]")]'
            + '.find(x => x.dataset.readerTask === ' + JSON.stringify(task) + '); if (b) b.click(); })()');
          await evaluate('scrollTo(0,0)');
          await new Promise(resolve => setTimeout(resolve, 180));
        };
        await openTask();
        const before = await evaluate(MEASURE);
        await openTask();
        if (variant === 'compress') {
          await evaluate(`(() => { const sheet = document.styleSheets[0];
            for (const rule of ${JSON.stringify(COMPRESS_RULES)}) {
              try { sheet.insertRule(rule, sheet.cssRules.length); } catch (error) {}
            } })()`);
        } else {
          await evaluate(REORDER);
        }
        await evaluate('scrollTo(0,0)');
        await new Promise(resolve => setTimeout(resolve, 220));
        const after = await evaluate(MEASURE);
        const verdict = await evaluate('autoFEReader.verify()');
        rows.push({name, width, task, before, after, verifyOk: verdict.ok,
          errors: verdict.errors.map(entry => entry.message ?? String(entry)).slice(0, 3)});
      }
    }
  } catch (error) {
    rows.push({name, error: String(error && error.message || error).slice(0, 200)});
  } finally {
    try {
      await browser?.close();
      await host?.close();
      await fs.rm(dir, {recursive: true, force: true});
    } catch {}
  }
}

const measured = rows.filter(row => !row.error);
const gained = measured.filter(row => !row.before.answerOnScreen && row.after.answerOnScreen);
const lost = measured.filter(row => row.before.answerOnScreen && !row.after.answerOnScreen);
const stillBelow = measured.filter(row => !row.before.answerOnScreen && !row.after.answerOnScreen);
const verifyBroken = measured.filter(row => !row.verifyOk);
const controls = measured.map(row => row.after.smallestControl).filter(value => value !== null);
const belowTarget = new Set(measured.filter(row => row.after.smallestControl !== null
  && row.after.smallestControl < 44).map(row => row.name + '@' + row.width)).size;

if (jsonOut) {
  await fs.writeFile(path.resolve(jsonOut), JSON.stringify({variant, rows, summary: {
    readings: measured.length, gained: gained.length, lost: lost.length,
    stillBelowFold: stillBelow.length, verifyFailures: verifyBroken.length,
    smallestControl: controls.length ? Math.min(...controls) : null,
    controlBelow44: belowTarget,
  }}, null, 2) + '\n');
}

console.log(`variant: ${variant}`);
console.log(`${measured.length} readings across ${names.length} cases, each reloaded for before and after`);
console.log(`below the first screen before: ${measured.filter(row => !row.before.answerOnScreen).length}`);
console.log(`gained: ${gained.length}   still below: ${stillBelow.length}   lost: ${lost.length}`);
console.log(`verify() failures under the candidate: ${verifyBroken.length}`);
console.log(`smallest control after: ${controls.length ? Math.min(...controls) : null}px `
  + `(the page keeps 44px for controls)`);
for (const row of gained) console.log(`  GAINED ${row.name} @${row.width} ${row.task}: ${row.before.firstValueTop} -> ${row.after.firstValueTop}`);
for (const row of stillBelow) console.log(`  STILL  ${row.name} @${row.width} ${row.task}: ${row.before.firstValueTop} -> ${row.after.firstValueTop}`);
for (const row of verifyBroken) console.log(`  VERIFY ${row.name} @${row.width} ${row.task}: ${JSON.stringify(row.errors)}`);
console.log(`case/width pairs where a control ended below 44px: ${belowTarget}`);
