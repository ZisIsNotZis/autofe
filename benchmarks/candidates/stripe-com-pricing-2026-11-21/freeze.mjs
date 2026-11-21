// Writes MANIFEST.json for this candidate directory. Run it once when the candidate is frozen, or
// again only to publish a deliberate re-freeze -- a silent re-hash would defeat the point.
//
//   node benchmarks/candidates/stripe-com-pricing-2026-11-21/freeze.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), repository = path.resolve(here, '../../..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
// Files whose bytes are the judged material. prototype.html and source/dom-1440.html are the two
// sides of the judgement; model.json is the recorded model the page must carry and the document
// that declares which source DOM it was built from; case.json states the business task;
// derive-expected.mjs and judge.mjs are the ruler itself.
const files = ['prototype.html', 'model.json', 'case.json', 'source/dom-1440.html', 'derive-expected.mjs', 'judge.mjs'];
// Harness modules the judge imports. Pinned so a later engine change cannot silently re-judge this
// candidate against different code; a mismatch is reported, never auto-accepted.
const toolchain = ['semantic/artifact-host.mjs', 'semantic/test-browser.mjs', 'semantic/http-listener.mjs', 'semantic/cdp-http.mjs'];

const existing = await fs.readFile(path.join(here, 'MANIFEST.json'), 'utf8').catch(() => null);
if (existing && !process.argv.includes('--refreeze')) {
  console.error('MANIFEST.json already exists. This candidate is frozen.\nPass --refreeze only to publish a deliberate re-freeze, and say in .scratch what changed and why.');
  process.exit(2);
}
const previous = existing ? JSON.parse(existing) : null;

const entry = async relative => ({size: (await fs.stat(path.join(repository, relative))).size, sha256: hash(await fs.readFile(path.join(repository, relative)))});
const manifest = {
  id: 'stripe-com-pricing-2026-11-21',
  frozenAt: previous?.frozenAt ?? new Date().toISOString(),
  reFrozenAt: previous ? new Date().toISOString() : undefined,
  supersededManifest: previous ? {frozenAt: previous.frozenAt, files: previous.files} : undefined,
  role: 'candidate',
  task: 'For every fee row the reader can see, the figures it states equal the figures the frozen source states for that row: no invented clause, no dropped clause.',
  entry: 'node benchmarks/candidates/stripe-com-pricing-2026-11-21/judge.mjs',
  rule: 'per-row figure-set equality, both directions; figures compared as (unit, value) signatures',
  files: Object.fromEntries(await Promise.all(files.map(async file => [file, await entry(path.join(path.relative(repository, here), file))]))),
  toolchain: Object.fromEntries(await Promise.all(toolchain.map(async file => [file, await entry(file)]))),
};
await fs.writeFile(path.join(here, 'MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify(Object.fromEntries(Object.entries(manifest.files).map(([file, identity]) => [file, `${identity.size} ${identity.sha256.slice(0, 16)}`])), null, 2));
