// Ask the repository a question it could not answer before: does a clean checkout carry every
// input its own committed scripts point at?
//
// It scans COMMITTED files for references to in-repo relative paths and stats each one.
// Run it in a clean tree and it must be green; remove an input directory and it must list what is gone.
//
// Usage: node benchmarks/check-inputs.mjs [--root <dir>]
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.indexOf('--root');
const ROOT = argRoot > -1 ? path.resolve(process.argv[argRoot + 1]) : path.resolve(here, '..');

// Which committed files are scanned for references, and how a reference is recognised.
const SCAN = [
  {glob: /^benchmarks\/cases\/[^/]+\/(build-model|check-prototype|check-baseline|record-baseline)\.mjs$/, kind: 'case script'},
  {glob: /^benchmarks\/(recover-legacy|build-exhibit|check-exhibit|capture-inventory|reader-case-check)\.mjs$/, kind: 'shared script'},
  {glob: /^benchmarks\/(inventory|browser-source-status|http-source-status)\.json$/, kind: 'index'}
];

// A reference is a string literal that names a path inside this repo.
function referencesIn(text) {
  const out = new Set();
  for (const m of text.matchAll(/['"`]([A-Za-z0-9_.\/\-]*?(?:cases|reference|captures|artifacts|semantic)\/[A-Za-z0-9_.\/%\-{}]+)['"`]/g)) {
    const s = m[1];
    if (/^(https?:)?\/\//.test(s)) continue;
    if (s.includes('${')) continue;              // computed at runtime, cannot be checked statically
    if (s.startsWith('/')) continue;
    out.add(s);
  }
  // `registeredReference` style pointers inside index JSON.
  for (const m of text.matchAll(/"(?:registeredReference|artifact|domArtifact|capture)"\s*:\s*"([^"]+)"/g)) {
    const s = m[1];
    if (/^(https?:)?\/\//.test(s) || s.startsWith('/') || s.includes('${')) continue;
    out.add(s);
  }
  return [...out];
}

const listCommitted = () => {
  // Only trust git when ROOT *is* the checkout it describes. An extracted archive has no .git of its
  // own, and asking this repo about it would return THIS repo's file list -- a silent false green.
  const isOwnCheckout = fs.existsSync(path.join(ROOT, '.git'));
  if (isOwnCheckout) {
    try {
      const out = execFileSync('git', ['-C', ROOT, 'ls-tree', '-r', '--name-only', 'HEAD'], {encoding: 'utf8', maxBuffer: 1 << 28});
      return out.split('\n').filter(Boolean);
    } catch { }
  }
  {
    // Not a git checkout (e.g. an extracted archive): walk the tree instead.
    const acc = [];
    const walk = d => {
      for (const e of fs.readdirSync(d, {withFileTypes: true})) {
        if (['node_modules', '.git', '.scratch'].includes(e.name)) continue;
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else acc.push(path.relative(ROOT, p).split(path.sep).join('/'));
      }
    };
    walk(ROOT);
    return acc;
  }
};

// Resolve a reference against likely bases: repo root, and the referring file's directory.
const resolveRef = (ref, fromFile) => {
  const bases = [ROOT, path.join(ROOT, 'benchmarks'), path.dirname(path.join(ROOT, fromFile))];
  for (const b of bases) {
    const p = path.resolve(b, ref);
    if (fs.existsSync(p)) return p;
  }
  return null;
};

const committed = listCommitted();
const scanned = [];
const missing = [];
let refCount = 0;

for (const rel of committed) {
  const rule = SCAN.find(r => r.glob.test(rel));
  if (!rule) continue;
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) { missing.push({from: rel, ref: '(the file itself)', why: 'committed but absent from the tree'}); continue; }
  const text = fs.readFileSync(abs, 'utf8');
  scanned.push({file: rel, kind: rule.kind});
  for (const ref of referencesIn(text)) {
    refCount++;
    if (!resolveRef(ref, rel)) missing.push({from: rel, ref, why: 'referenced path does not exist'});
  }
}

// Scanning nothing is not a pass: it means the scan is looking in the wrong place.
if (!scanned.length) {
  console.log(JSON.stringify({root: ROOT, scannedFiles: 0, references: 0, missing: 0, ok: false, reason: 'no scannable committed files found; the scan cannot speak for this tree'}, null, 1));
  process.exitCode = 1;
  process.exit();
}
console.log(JSON.stringify({
  root: ROOT,
  scannedFiles: scanned.length,
  references: refCount,
  missing: missing.length,
  ok: missing.length === 0,
}, null, 1));
if (missing.length) {
  console.log('MISSING INPUTS:');
  for (const m of missing.slice(0, 200)) console.log('  -', m.ref, '  <-', m.from, '(' + m.why + ')');
  process.exitCode = 1;
}
