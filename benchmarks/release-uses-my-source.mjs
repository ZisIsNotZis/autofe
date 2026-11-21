// Is the delivered bundle built from the source I am looking at?
//
// This directory has a rule about it -- "verified in a copy is not changed in production" -- and this
// ticket changed semantic/projection.mjs and semantic/reader.css, so the question is concrete: does the
// bundle the smoke test actually serves contain those bytes?
//
//   node benchmarks/release-uses-my-source.mjs
//
// It compares two things that are easy to confuse:
//   runtime/<release>/projection.mjs  -- the module the runtime imports;
//   runtime/<release>/readers/*.html  -- built pages, which INLINE reader.css at build time.
// The second is where a stylesheet change has to show up; runtime/<release>/lab.html does NOT carry
// reader.css at all (it is the lab, styled by lab/style.css), and checking it there finds nothing even
// when the release is perfectly current. That false negative is why this script exists.
//
// Exits non-zero if the release does not match the working tree, so it can be used before trusting a
// bundle.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

const smoke = JSON.parse(await fs.readFile(path.join(ROOT, 'semantic/evidence/bundle-smoke.json'), 'utf8'));
const release = smoke.release;
if (!release) {
  console.log('no release recorded in bundle-smoke.json; run semantic/verify.mjs first');
  process.exitCode = 1;
} else {
  const runtime = path.join(ROOT, 'semantic/dist/runtime', release);
  const problems = [];

  // 1. The projection module the runtime imports must be the one on disk.
  const sourceProjection = await fs.readFile(path.join(ROOT, 'semantic/projection.mjs'));
  let bundledProjection = null;
  try {
    bundledProjection = await fs.readFile(path.join(runtime, 'projection.mjs'));
  } catch {
    problems.push('runtime/' + release + '/projection.mjs is missing');
  }
  const projectionMatches = bundledProjection !== null
    && hash(bundledProjection) === hash(sourceProjection);
  console.log(`projection.mjs  source ${hash(sourceProjection).slice(0, 16)}  `
    + `bundle ${bundledProjection ? hash(bundledProjection).slice(0, 16) : '(missing)'}  `
    + `${projectionMatches ? 'identical' : 'DIFFERS'}`);
  if (!projectionMatches) problems.push('projection.mjs in the bundle is not the working-tree version');

  // 2. reader.css is inlined into built reader pages, so look for its actual text there rather than
  //    hashing a file that does not exist in the bundle.
  const readerCss = (await fs.readFile(path.join(ROOT, 'semantic/reader.css'), 'utf8'))
    .replace(/\r\n/g, '\n');
  // Pick a distinctive line that only exists in the current stylesheet, so this can actually fail when
  // the bundle is stale instead of matching some old shared prefix.
  const marker = readerCss.split('\n')
    .map(line => line.trim())
    .filter(line => line.startsWith('@media(max-width:600px)') && line.includes('.reader-query'))
    .pop();
  const readersDir = path.join(runtime, 'readers');
  let readerPages = [];
  try {
    readerPages = (await fs.readdir(readersDir)).filter(name => name.endsWith('.html'));
  } catch {
    problems.push('runtime/' + release + '/readers is missing');
  }
  if (!marker) problems.push('could not find the narrow-screen rule in semantic/reader.css to look for');
  else {
    const stale = [];
    for (const page of readerPages) {
      const html = (await fs.readFile(path.join(readersDir, page), 'utf8')).replace(/\r\n/g, '\n');
      if (!html.includes(marker)) stale.push(page);
    }
    console.log(`reader pages carrying the current narrow-screen rule: `
      + `${readerPages.length - stale.length}/${readerPages.length}`);
    if (stale.length) problems.push('stale reader page(s): ' + stale.join(', '));
  }

  // 3. State the trap, so the next person does not repeat it.
  let labCarriesReaderCss = false;
  try {
    const lab = await fs.readFile(path.join(runtime, 'lab.html'), 'utf8');
    labCarriesReaderCss = lab.includes('.reader-query');
  } catch {}
  console.log(`(for reference: runtime lab.html carries reader.css: ${labCarriesReaderCss} -- `
    + 'it is the experiment bench and never did, so looking there proves nothing)');

  console.log(problems.length ? '\n' + problems.join('\n') : '\nthe delivered bundle is built from the working tree');
  process.exitCode = problems.length ? 1 : 0;
}
