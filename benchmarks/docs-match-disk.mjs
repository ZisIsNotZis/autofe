// Do the page identities quoted in docs/current-state.md still match the files on disk?
//
//   node benchmarks/docs-match-disk.mjs
//
// The document quotes sizes and sha16 digests for delivered pages. Every time a shared file changes and
// the cases are rebuilt, those move -- and a document that quotes numbers nobody re-checks turns them
// into decoration. This reads the table back and compares it with disk.
//
// Exits non-zero when a listed page is missing or differs, so it can be run after a rebuild instead of
// trusting the prose.
//
// Scope, stated so the number is not read wider than it is: it checks the page-identity TABLE only.
// Other readings in that document (`{"ok":true,"checks":N,...}`, per-file fingerprints inside prose)
// describe historical runs at a point in time and are deliberately not compared with today's files --
// making them match today would rewrite what was observed.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const hash16 = bytes => crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);

const doc = await fs.readFile(path.join(ROOT, 'docs/current-state.md'), 'utf8');
const rows = [...doc.matchAll(/\| ([a-z0-9-]+) \| (\d+) \| `([0-9a-f]{16})` \|/g)]
  .map(match => ({name: match[1], bytes: Number(match[2]), sha16: match[3]}));

if (rows.length === 0) {
  console.log('no page-identity table found in docs/current-state.md');
  process.exitCode = 1;
} else {
  let mismatches = 0;
  for (const row of rows) {
    const page = path.join(ROOT, 'benchmarks/cases', row.name, 'prototype.html');
    let bytes, sha;
    try {
      const buffer = await fs.readFile(page);
      bytes = buffer.length;
      sha = hash16(buffer);
    } catch {
      console.log(`MISSING ${row.name}: the document names a page that is not on disk`);
      mismatches++;
      continue;
    }
    const ok = bytes === row.bytes && sha === row.sha16;
    if (!ok) mismatches++;
    console.log(`${ok ? 'ok   ' : 'STALE'} ${row.name.padEnd(30)} doc ${row.bytes}/${row.sha16}  disk ${bytes}/${sha}`);
  }
  console.log(mismatches
    ? `\n${mismatches} listed page identit${mismatches === 1 ? 'y does' : 'ies do'} not match disk -- `
      + 'rebuild the cases and update the table, or mark the rows as historical'
    : `\nall ${rows.length} listed page identities match disk`);
  process.exitCode = mismatches ? 1 : 0;
}
