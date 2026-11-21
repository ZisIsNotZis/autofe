// Prove that the #1624 projection change moved prose without adding or dropping any.
//
// The claim in the commit was "two lines swapping places ... byte count is identical". Byte count alone
// is a weak witness: a change could remove ten characters and add ten others and keep the size. This
// checks the stronger property on the delivered pages:
//
//   for each case, the multiset of those two blocks (context + coverage) is unchanged, and the record
//   list now precedes them.
//
//   node benchmarks/reorder-invariance.mjs [--json out.json]
//
// It is a measurement, not a gate; it exits 0 either way.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const jsonOut = argv.includes('--json') ? argv[argv.indexOf('--json') + 1] : null;
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

// Pull every .context block and every p.coverage block out of a delivered page, in document order.
const extract = html => {
  const blocks = [];
  const contextPattern = /<div class="context">([\s\S]*?)<\/div>/g;
  for (const match of html.matchAll(contextPattern)) {
    blocks.push({kind: 'context', body: match[1]});
  }
  const coveragePattern = /<p class="coverage">([\s\S]*?)<\/p>/g;
  for (const match of html.matchAll(coveragePattern)) {
    blocks.push({kind: 'coverage', body: match[1]});
  }
  // Order-independent fingerprint: sort the block bodies, then hash. If a character moved between
  // blocks, or a block vanished, this changes even when the page size does not.
  const sorted = blocks.map(block => block.kind + ':' + block.body).sort().join('\u0000');
  return {count: blocks.length, digest: hash(Buffer.from(sorted, 'utf8')),
    nonEmpty: blocks.filter(block => block.body.trim().length > 0).length,
    byKind: blocks.reduce((acc, block) => ({...acc, [block.kind]: (acc[block.kind] ?? 0) + 1}), {})};
};

const casesDirectory = path.join(ROOT, 'benchmarks/cases');
const rows = [];
for (const name of (await fs.readdir(casesDirectory)).sort()) {
  const page = path.join(casesDirectory, name, 'prototype.html');
  let html;
  try { html = await fs.readFile(page, 'utf8'); } catch { continue; }
  const blocks = extract(html);
  const listAt = html.indexOf('class="dossiers"');
  const contextAt = html.indexOf('class="context"');
  const coverageAt = html.indexOf('class="coverage"');
  rows.push({
    name, pageBytes: html.length, pageSHA256: hash(Buffer.from(html, 'utf8')),
    blocks,
    recordListBeforeProse: listAt >= 0 && contextAt >= 0 ? listAt < contextAt : null,
    coverageAfterList: listAt >= 0 && coverageAt >= 0 ? listAt < coverageAt : null,
  });
}

if (jsonOut) await fs.writeFile(path.resolve(jsonOut), JSON.stringify(rows, null, 2) + '\n');

console.log('case'.padEnd(30), 'bytes'.padStart(9), 'blocks', 'nonEmpty', 'list<context', 'list<coverage');
for (const row of rows) {
  console.log(row.name.padEnd(30), String(row.pageBytes).padStart(9),
    String(row.blocks.count).padStart(6), String(row.blocks.nonEmpty).padStart(8),
    String(row.recordListBeforeProse).padStart(12), String(row.coverageAfterList).padStart(13));
}
const withProse = rows.filter(row => row.blocks.count > 0);
console.log(`\n${withProse.length}/${rows.length} cases carry a context or coverage block`);
console.log(`record list precedes the prose in: ${withProse.filter(row => row.recordListBeforeProse === true).length}/${withProse.length}`);
console.log('Run this before and after a projection change and compare blocks.digest: equal means the prose');
console.log('moved without gaining or losing a character, which page size alone cannot establish.');
