// CPU-only geometry regression for table explanations. Requires a local CDP browser;
// unavailable browser is an error, never a skipped success. No real corpus required.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { render } from '../render.mjs';
import { validate } from '../validate.mjs';

import { browserAvailability, skipLine, SKIP_EXIT_CODE } from './browser-availability.mjs';
// 缺件是 SKIP，不是 pass 也不是 fail：点名缺 playwright-core/浏览器，并给出退出码 3。
const browserEnv = browserAvailability();
if (!browserEnv.ok) {
  console.log(skipLine('table-reading-selftest（表阅读/移动端几何）', browserEnv));
  process.exit(SKIP_EXIT_CODE);
}
const browser = browserEnv.chrome;
const model = {
  _intent: 'Read explanations and compare tabular values', _scope: 'entity', _subject: 'dataset',
  _title: { text: 'Table reading regression' },
  complex: {
    _intent: 'Explain a calculation', _title: { text: 'A differently sized section heading' },
    _summary: { text: 'This introduction must share its reading baseline with the list below.' },
    guide: { _title: { text: 'This introduction' }, _action: { verb: 'navigate', label: 'This introduction', to: 'https://example.invalid/guide' } },
    _items: [{ _name: { text: 'First calculation step' } }, { _name: { text: 'Second calculation step' } }],
    _text: { text: 'The concluding paragraph stays with the same explanatory group.' },
    more: { _title: { text: 'Read more' }, _action: { verb: 'navigate', label: 'Read more', to: 'https://example.invalid/help' } },
  },
  toolbar: {
    _intent: 'Choose a supporting guide', _summary: { text: 'Related short actions stay compact.' },
    one: { _title: { text: 'Guide one' }, _action: { verb: 'navigate', label: 'Guide one', to: 'https://example.invalid/one' } },
    two: { _title: { text: 'Guide two' }, _action: { verb: 'navigate', label: 'Guide two', to: 'https://example.invalid/two' } },
  },
  simple: {
    _intent: 'Show rates', _composite: 'table', _title: { text: 'Simple table lead-in' },
    _summary: { text: 'A single sentence introduces this full-width data table.' },
    _items: ['A', 'B'].map((name) => ({ _fields: { 'category-letter': { text: name }, 'employee-rate-low': { text: '0%' }, 'employee-rate-mid': { text: '8%' }, 'rate-over-967': { text: '2%' } } })),
  },
};
assert.equal(validate(model).ok, true, JSON.stringify(validate(model)));
const html = render(model);
const viewport = '<meta name="viewport" content="width=device-width,initial-scale=1">';
assert.ok(html.includes(viewport), 'HTML must opt into the real mobile device width');
assert.match(html, /depth-0 table-page/);
const newRule = /\/\* Table explanations[\s\S]*?\.table-page \.node>:is\(\.ctl,\.controls,\.action,\.action-plain\)\{justify-self:start;max-width:100%\}/;
assert.match(html, newRule);
const oldRule = '.table-page .node>.title:has(+.fact),.table-page .node>.title:has(+.prose),.table-page .node>.title+.fact,.table-page .node>.title+.prose{max-width:var(--measure);margin-inline:auto}';
const legacy = html.replace(newRule, oldRule);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'autofe-table-reading-'));
const profile = path.join(temp, 'profile');
const active = path.join(profile, 'DevToolsActivePort');
fs.mkdirSync(profile);
fs.writeFileSync(path.join(temp, 'after.html'), html);
fs.writeFileSync(path.join(temp, 'before.html'), legacy);
fs.writeFileSync(path.join(temp, 'without-viewport.html'), html.replace(viewport, ''));
const stretched = html.replace('.table-page .node>:is(.ctl,.controls,.action,.action-plain){justify-self:start;max-width:100%}', '.table-page .node>:is(.action,.action-plain){justify-self:start}');
assert.notEqual(stretched, html);
fs.writeFileSync(path.join(temp, 'stretched.html'), stretched);
// Same DOM under a different prototype is an isolation control for scoped CSS.
fs.writeFileSync(path.join(temp, 'reading-after.html'), html.replace('depth-0 table-page', 'depth-0 reading-page'));
fs.writeFileSync(path.join(temp, 'reading-before.html'), legacy.replace('depth-0 table-page', 'depth-0 reading-page'));
const child = spawn(browser, ['--headless', '--disable-gpu', '--no-first-run', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
let socket;
let checks = 0;
const results = [];
try {
  let launchError;
  child.on('error', (error) => { launchError = error; });
  for (let i = 0; i < 100 && !fs.existsSync(active); i++) {
    if (launchError) throw launchError;
    await sleep(100);
  }
  assert.ok(fs.existsSync(active), 'CPU browser did not expose CDP');
  const port = fs.readFileSync(active, 'utf8').split('\n')[0];
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let seq = 0;
  const waiting = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const pending = waiting.get(message.id);
    if (!pending) return;
    waiting.delete(message.id); clearTimeout(pending.timer);
    message.error ? pending.reject(Error(JSON.stringify(message.error))) : pending.resolve(message.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { waiting.delete(id); reject(Error(`CDP timeout: ${method}`)); }, 20_000);
    waiting.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  await send('Page.enable');
  const measure = async (name, width, mobile = false, expectedWidth = width) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile });
    await send('Page.navigate', { url: pathToFileURL(path.join(temp, name + '.html')).href });
    for (let i = 0; i < 50; i++) {
      const status = await send('Runtime.evaluate', { expression: 'document.readyState' });
      if (status.result.value === 'complete') break;
      await sleep(50);
    }
    const response = await send('Runtime.evaluate', { returnByValue: true, expression: `JSON.stringify({width:innerWidth,client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,groups:['complex','simple','toolbar'].map(key=>{const node=document.querySelector('.g-'+key+'>.node');return {key,node:node.getBoundingClientRect().toJSON(),children:[...node.children].filter(e=>e.matches('.title,.fact,.linklist,.controls,.ctl,.action,.action-plain')).map(e=>({class:e.className,rect:e.getBoundingClientRect().toJSON()}))};}),anchors:[...document.querySelectorAll('.node>.ctl,.node>.action,.node>.controls .ctl')].map(e=>({text:e.textContent,rect:e.getBoundingClientRect().toJSON()})),table:document.querySelector('.data-scroll').getBoundingClientRect().toJSON()})` });
    assert.ok(!response.exceptionDetails, JSON.stringify(response.exceptionDetails));
    const metrics = JSON.parse(response.result.value);
    assert.equal(metrics.width, expectedWidth);
    return metrics;
  };
  for (const width of [1440, 390]) {
    const actual = await measure('after', width);
    for (const group of actual.groups) {
      assert.ok(group.children.length >= (group.key === 'complex' ? 5 : 2), JSON.stringify(group));
      const xs = group.children.map((entry) => entry.rect.x);
      assert.ok(Math.max(...xs) - Math.min(...xs) <= 1, `${width} ${group.key}: unstable baselines ${xs}`);
      checks++;
    }
    assert.ok(actual.anchors.length >= 3, 'missing direct/toolbar control fixtures');
    for (const anchor of actual.anchors) assert.ok(anchor.rect.width < 260, `${width}: stretched control ${anchor.text} width ${anchor.rect.width}`);
    checks++;
    assert.ok(actual.scroll <= actual.client, `${width}: document overflows`); checks++;
    assert.ok(Math.abs(actual.table.width - actual.groups[1].node.width) <= 1, `${width}: table lost full frame`); checks++;
    if (width === 1440) {
      assert.ok(actual.table.width > actual.groups[1].children[1].rect.width + 100, 'wide data table was squeezed to the prose track'); checks++;
      const before = await measure('before', width);
      const xs = before.groups[0].children.map((entry) => entry.rect.x);
      assert.ok(Math.max(...xs) - Math.min(...xs) > 20, 'negative control did not reproduce old drifting baselines'); checks++;
      const stretchedMetrics = await measure('stretched', width);
      assert.ok(stretchedMetrics.anchors.some((anchor) => anchor.rect.width >= 600), 'compact-control negative control did not reproduce stretched pill'); checks++;
      results.push({ variant: 'stretched-control-negative-control', ...stretchedMetrics });
      results.push({ variant: 'legacy-negative-control', ...before });
    }
    const unrelatedBefore = await measure('reading-before', width);
    const unrelatedAfter = await measure('reading-after', width);
    assert.deepEqual(unrelatedAfter, unrelatedBefore, `${width}: table CSS changed reading prototype geometry`); checks++;
    results.push({ variant: 'fixed', ...actual });
  }
  // Desktop CSS-width overrides cannot detect a missing viewport declaration.
  // A real mobile layout defaults to 980px without it, regardless of the 390px device.
  const mobileActual = await measure('after', 390, true);
  assert.ok(mobileActual.scroll <= mobileActual.client, 'real mobile viewport has page overflow'); checks++;
  const mobileMissing = await measure('without-viewport', 390, true, 980);
  assert.ok(mobileMissing.width > 390, 'negative control did not expose legacy mobile scaling'); checks++;
  results.push({ variant: 'mobile-viewport', ...mobileActual }, { variant: 'missing-viewport-negative-control', ...mobileMissing });
  console.log(JSON.stringify({ checks, browserMode: 'headless --disable-gpu', results }, null, 2));
  console.log(`Table reading geometry regression: ${checks}/${checks} passed`);
  await send('Browser.close').catch(() => {});
} finally {
  socket?.close();
  child.kill();
  await sleep(300);
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
