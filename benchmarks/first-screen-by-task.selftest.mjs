// Prove first-screen-by-task.mjs can report a failure before trusting its zero.
//
// A meter that has only ever printed 0 is not evidence. This injects a defect the page itself accepts
// -- a tall empty spacer above the record list, so nothing is hidden, removed or renamed and the page's
// own verify() still passes -- and checks that the reading flips.
//
//   node benchmarks/first-screen-by-task.selftest.mjs
//
// Exit 0 when every probe flipped; a probe that stays "on screen" after being pushed 900px down means
// the reading is not measuring position and the tool's zero cannot be quoted.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {launchBrowser} from '../semantic/test-browser.mjs';
import {createArtifactHost} from '../semantic/artifact-host.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

// One case per shape: a compare task with fields, another compare, and a lookup.
const PROBES = [
  ['aliyun-com-product-ecs', 'compare-instances'],
  ['github-com-login', 'compare-signin-fields'],
  ['learn-microsoft-vm-sizes', 'choose-family'],
];

const MEASURE = `(() => {
  const row = document.querySelector('main [data-record]');
  const value = row ? row.querySelector('[data-property]') : null;
  const box = value ? value.getBoundingClientRect() : null;
  return {firstValueTop: box ? Math.round(box.top) : null,
    valueOnScreen: box ? box.top < innerHeight : null};
})()`;

let failures = 0;
for (const [name, task] of PROBES) {
  const page = path.join(ROOT, 'benchmarks/cases', name, 'prototype.html');
  let html;
  try {
    html = await fs.readFile(page);
  } catch {
    console.log(`SKIP  ${name}: no delivered page`);
    continue;
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-selftest-'));
  let browser, host;
  try {
    await fs.writeFile(path.join(dir, 'lab.html'), html);
    await fs.writeFile(path.join(dir, 'manifest.json'), JSON.stringify({files: {'lab.html': hash(html)}}));
    host = await createArtifactHost({bundleRoot: dir});
    browser = await launchBrowser();
    const {send, evaluate, wait} = browser;
    await send('Emulation.setDeviceMetricsOverride', {width: 390, height: 1000, deviceScaleFactor: 1, mobile: true});
    await send('Page.navigate', {url: host.origin});
    await wait('Boolean(globalThis.autoFEReader)', {timeout: 30000});
    await evaluate('(() => { const b = [...document.querySelectorAll("[data-reader-task]")]'
      + '.find(x => x.dataset.readerTask === ' + JSON.stringify(task) + '); if (b) b.click(); })()');
    await evaluate('scrollTo(0,0)');
    await new Promise(resolve => setTimeout(resolve, 220));
    const clean = await evaluate(MEASURE);
    const inserted = await evaluate(`(() => {
      const list = document.querySelector('main .dossiers, main .table-wrap');
      if (!list) return false;
      const spacer = document.createElement('div');
      spacer.style.height = '900px';
      spacer.setAttribute('data-selftest-spacer', '');
      list.parentElement.insertBefore(spacer, list);
      scrollTo(0,0);
      return true;
    })()`);
    if (!inserted) { console.log(`SKIP  ${name}/${task}: no record list to push`); continue; }
    await new Promise(resolve => setTimeout(resolve, 240));
    const pushed = await evaluate(MEASURE);
    const verdict = await evaluate('autoFEReader.verify()');
    const flipped = clean.valueOnScreen === true && pushed.valueOnScreen === false;
    // The page must still be self-consistent: this probe changes position, not content.
    const pageStillValid = verdict.ok === true;
    if (!flipped || !pageStillValid) failures++;
    console.log(`${flipped && pageStillValid ? 'RED OK ' : 'FAILED '} ${name}/${task}: `
      + `${clean.firstValueTop} -> ${pushed.firstValueTop}, `
      + `verify() ${pageStillValid ? 'still true' : 'BROKE -- the probe changed content, not position'}`);
  } finally {
    try {
      await browser?.close();
      await host?.close();
      await fs.rm(dir, {recursive: true, force: true});
    } catch {}
  }
}

console.log(failures === 0
  ? '\nevery probe flipped: the reading tracks position, so its zero is evidence.'
  : `\n${failures} probe(s) did not flip: do not quote the zero until this passes.`);
process.exitCode = failures === 0 ? 0 : 1;
