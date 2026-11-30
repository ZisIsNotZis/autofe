// Per-file timing for the exact list verify.mjs passes to `node --test`.
// Purpose: explain the previous round's 900 s cap (killed inside "semantic and domain tasks")
// before deciding whether the round needs a bigger cap or a real hang needs fixing.
// Each file runs in its own process with a wall-clock cap, so one hanging file cannot
// swallow the whole probe. rc 0 = pass, 1 = test failure, 124 = file exceeded the cap.
import {spawn} from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const semantic = '/mnt/d/vibe/autofe/semantic';
const CAP_MS = Number(process.env.CAP_MS ?? 300000);

// Same list as semantic/verify.mjs, in the same order.
const FILES = ['test.mjs','compatibility.test.mjs','identity.test.mjs','cdp-http.test.mjs','test-browser.test.mjs','reader.test.mjs','resources.test.mjs','ordering.test.mjs','numeric-query.test.mjs','query-connector.test.mjs','numeric-range.test.mjs','multi-value.test.mjs','undecided.test.mjs','composition.test.mjs','span.test.mjs','span-above.test.mjs','artifact-host.test.mjs','http-listener.test.mjs','text-projection.test.mjs','workflow/test.mjs','workflow/runtime-artifacts.test.mjs','workflow/activity.test.mjs','workflow/language.test.mjs','workflow/attention.test.mjs','workflow/instant-input.test.mjs','workflow/recovery.test.mjs','workflow/provenance.test.mjs','workflow/value-types.test.mjs','experiments/support/test.mjs','experiments/reservations/test.mjs','experiments/discourse/test.mjs','experiments/mixed-evidence/test.mjs','experiments/article-search/test.mjs','experiments/article-search/http.test.mjs','experiments/article-search/provider.test.mjs'];

const rows = [];
const stamp = () => new Date().toISOString();
const overallStart = Date.now();
for (const file of FILES) {
  const start = Date.now();
  const child = spawn(process.execPath, ['--test', '--test-reporter=tap', file], {
    cwd: semantic,
    env: {...process.env, AUTOFE_SKIP_BROWSER: '1'},
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', d => (out += d));
  child.stderr.on('data', d => (out += d));
  const capped = new Promise(resolve => setTimeout(() => resolve('cap'), CAP_MS));
  const exit = new Promise(resolve => child.once('close', code => resolve(code)));
  const code = await Promise.race([exit, capped]);
  if (code === 'cap') child.kill('SIGKILL');
  const ms = Date.now() - start;
  const pass = (out.match(/^ok \d+/gm) || []).length;
  const fail = (out.match(/^not ok \d+/gm) || []).length;
  const skip = (out.match(/^ok \d+ .*# SKIP/gm) || []).length;
  rows.push({file, code, ms, pass, fail, skip});
  console.log(`${file}\trc=${code}\t${ms} ms\tpass=${pass} fail=${fail} skip=${skip}`);
  if (code === 'cap') { console.log(`  HANG: ${file} did not exit within ${CAP_MS} ms`); break; }
}
const total = Date.now() - overallStart;
await fs.writeFile(path.join(here, 'test-timings.json'), JSON.stringify({stamp: stamp(), cap_ms: CAP_MS, total_ms: total, rows}, null, 2) + '\n');
const slowest = [...rows].sort((a, b) => b.ms - a.ms).slice(0, 8);
console.log('\nSLOWEST: ' + slowest.map(r => `${r.file} ${r.ms}ms rc=${r.code}`).join('; '));
console.log(`TOTAL ${(total / 1000).toFixed(1)} s over ${rows.length} files (cap ${CAP_MS} ms/file)`);
