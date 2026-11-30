// Signed bytes must be recoverable from their digest alone.
//
// The defect this exists for: `#4493` signed `semantic/verify.mjs` = 81f9d54346fa92ad... and that
// byte version no longer exists anywhere — not on disk, not in HEAD, not in any git object, not
// reproducible. The digest survived; the bytes did not. So a signed number in a delivery document was
// a claim nobody could check, and ANY later edit could turn a signed artifact into folklore with no
// trace. #4493 fixed "a green receipt that does not name what it measured". This fixes the layer
// below it: "a name that no longer points at anything".
//
// The mechanism is deliberately dull. Before the first edit of a file whose digest is signed or
// declared, archive its current bytes under their own sha256 and append one row to an append-only
// registry. The gate then asks five questions, and each one reds on its own assertion:
//
//   A0  the registry itself is well formed (parses, `n` contiguous, fields the right shape)
//   A1  the bytes on disk equal the last registered digest for that file      <-- unregistered edit
//   A2  every registered digest has an archived blob that really hashes to it <-- digest with no bytes
//   A3  every row's `previous` equals the prior row's digest for that file    <-- rewritten history
//   A4  every `loss` row is re-anchored by a later `register` row for that file
//   A5  every digest the delivery document declares is archived              <-- declared, not retrievable
//
// A `loss` row declares a digest that was signed and then lost before this mechanism existed. There
// are no bytes to archive, so it can never be made green — and it is printed on every run, including
// passing ones, because a loss that only appears when something else breaks is a loss nobody reads.
//
//   node records/signed-bytes.mjs                                  # the gate, exit 0/1
//   node records/signed-bytes.mjs register <file> --reason "..."    # archive current bytes, append a row
//   node records/signed-bytes.mjs show <sha256> [--out <file>]      # read archived bytes back
//
// Exit 0 = nothing in the registry is false. Exit 1 = printed, naming the assertion, the file, the
// digest the registry claims and the digest the bytes on disk actually have.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const NL = String.fromCharCode(10);
const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(here);
// Arms run the gate against a copy so they can mutate a row without touching the real registry.
// That copy is a directory holding REGISTRY.jsonl and bytes/.
const STORE = process.env.AUTOFE_SIGNED_BYTES_DIR ? path.resolve(process.env.AUTOFE_SIGNED_BYTES_DIR) : here;
const REGISTRY = path.join(STORE, 'REGISTRY.jsonl');
const BLOBS = path.join(STORE, 'bytes');
// Overridable so an arm can point A5 at a copy with a corrupted last block, instead of mutating the
// real delivery document.
const DOCUMENT_OF_RECORD = process.env.AUTOFE_SIGNED_BYTES_DOCUMENT
  ? path.resolve(process.env.AUTOFE_SIGNED_BYTES_DOCUMENT)
  : path.join(ROOT, '.scratch/4493-receipt-binding/RESULT.md');
const MAX_BYTES = 4 * 1024 * 1024;
const SHA = /^[a-f0-9]{64}$/;
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

const argv = process.argv.slice(2);
const command = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'check';
const option = (name, fallback) => {
  const index = argv.indexOf('--' + name);
  const value = index >= 0 ? argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
};

async function readRegistry() {
  const text = await fs.readFile(REGISTRY, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const lines = text.split(/\r?\n/).filter(line => line.trim());
  const rows = [];
  const bad = [];
  lines.forEach((line, index) => {
    try {
      rows.push({...JSON.parse(line), __line: index + 1});
    } catch (error) {
      bad.push({line: index + 1, error: error.message, text: line.slice(0, 140)});
    }
  });
  return {rows, bad, lines: lines.length};
}

const isRelativeFile = file => typeof file === 'string' && file.length > 0 && !path.isAbsolute(file) && !file.split(/[\\/]/).includes('..');

// ---------------------------------------------------------------- A0
function checkShape({rows, bad}) {
  const failures = [];
  for (const entry of bad) failures.push({assertion: 'A0', file: 'records/REGISTRY.jsonl', detail: `line ${entry.line} does not parse (${entry.error}): ${entry.text}`});
  rows.forEach((row, index) => {
    const line = row.__line;
    const fail = why => failures.push({assertion: 'A0', file: row.file ?? 'records/REGISTRY.jsonl', detail: `line ${line}: ${why}`});
    if (row.n !== index + 1) fail(`n is ${JSON.stringify(row.n)}, expected ${index + 1} — the registry has a gap or a duplicate, so "the last row" is ambiguous`);
    if (row.kind !== 'register' && row.kind !== 'loss') fail(`kind is ${JSON.stringify(row.kind)}, expected register or loss`);
    if (!isRelativeFile(row.file)) fail(`file is ${JSON.stringify(row.file)}, expected a repo-relative path without ..`);
    if (typeof row.sha256 !== 'string' || !SHA.test(row.sha256)) fail(`sha256 is ${JSON.stringify(row.sha256)}, expected 64 lowercase hex digits`);
    if (!(row.previous === null || (typeof row.previous === 'string' && SHA.test(row.previous)))) fail(`previous is ${JSON.stringify(row.previous)}, expected null or 64 lowercase hex digits`);
    if (!(Number.isInteger(row.bytes) && row.bytes >= 0)) fail(`bytes is ${JSON.stringify(row.bytes)}, expected a non-negative integer`);
    if (typeof row.at !== 'string' || Number.isNaN(Date.parse(row.at))) fail(`at is ${JSON.stringify(row.at)}, expected an ISO timestamp`);
    if (typeof row.reason !== 'string' || !row.reason.trim()) fail('reason is empty — an unexplained row is indistinguishable from a silent edit');
  });
  return failures;
}

// ---------------------------------------------------------------- A3 / A4
// Rows are appended, so the chain per file is read in `n` order. `previous` is what makes the
// archive a history rather than a pile: rewriting a row's digest to match new bytes breaks the
// NEXT row's `previous`, which is a different assertion than A1 and fires even when the disk agrees.
function checkChain(rows) {
  const rewritten = [], abandoned = [];
  const byFile = new Map();
  for (const row of rows) {
    if (!byFile.has(row.file)) byFile.set(row.file, []);
    byFile.get(row.file).push(row);
  }
  for (const [file, chain] of byFile) {
    chain.forEach((row, index) => {
      const expected = index === 0 ? null : chain[index - 1].sha256;
      if (row.previous !== expected) {
        rewritten.push({assertion: 'A3', file, detail: `row n=${row.n} declares previous=${row.previous ?? 'null'} but the row before it (n=${index === 0 ? 'none' : chain[index - 1].n}) has sha256=${expected ?? 'null'} — the registry was rewritten, not appended`});
      }
    });
    // A4: a declared loss must be accompanied by a live anchor for the same file. The loss says
    // "these bytes are gone"; without a register row the registry also has no idea what the file is
    // NOW, so the very next edit is invisible again — the loss was recorded and then forgotten.
    // The anchor may sit before or after the loss row: `loss A, register B` and `register B, loss A`
    // describe the same two facts, and demanding one order would be a fact about my typing, not about
    // the bytes. (My first version demanded a LATER row and redded on a correctly anchored file.)
    if (chain.some(row => row.kind === 'loss') && !chain.some(row => row.kind === 'register')) {
      const lost = chain.filter(row => row.kind === 'loss');
      abandoned.push({assertion: 'A4', file, detail: `${lost.map(row => row.sha256).join(', ')} declared lost (row n=${lost.map(row => row.n).join(', ')}) and no register row anchors ${file} at all — the loss is declared but the file is not tracked going forward, so the next edit is invisible`});
    }
  }
  return {rewritten, abandoned};
}

// ---------------------------------------------------------------- A1
async function checkDisk(rows) {
  const failures = [];
  const checked = [];
  const lastRegister = new Map();
  for (const row of rows) if (row.kind === 'register') lastRegister.set(row.file, row);
  for (const [file, row] of lastRegister) {
    const absolute = path.join(ROOT, file);
    const bytes = await fs.readFile(absolute).catch(error => {
      failures.push({assertion: 'A1', file, detail: `registered as ${row.sha256} (row n=${row.n}) but cannot be read now (${error.code ?? error.message}) — the file this digest names is gone`});
      return null;
    });
    if (bytes === null) continue;
    const onDisk = hash(bytes);
    if (onDisk !== row.sha256) {
      failures.push({assertion: 'A1', file, detail: `last registered digest is ${row.sha256} (row n=${row.n}) but the bytes on disk are ${onDisk} — edited without registering`});
    } else {
      checked.push({file, sha256: onDisk, bytes: bytes.length});
    }
  }
  return {failures, checked};
}

// ---------------------------------------------------------------- A2 / A5
async function blobDigest(digest) {
  const absolute = path.join(BLOBS, digest);
  const bytes = await fs.readFile(absolute).catch(() => null);
  if (bytes === null) return null;
  return {actual: hash(bytes), bytes: bytes.length};
}

async function checkArchive(rows) {
  const failures = [];
  const archived = [];
  for (const row of rows) {
    if (row.kind !== 'register') continue;
    const blob = await blobDigest(row.sha256);
    if (blob === null) {
      failures.push({assertion: 'A2', file: row.file, detail: `row n=${row.n} registers ${row.sha256} but records/bytes/${row.sha256} does not exist — the digest is a claim again, exactly the #4493 loss`});
    } else if (blob.actual !== row.sha256) {
      failures.push({assertion: 'A2', file: row.file, detail: `records/bytes/${row.sha256} exists but hashes to ${blob.actual} — the archive is corrupted`});
    } else {
      archived.push({file: row.file, sha256: row.sha256, bytes: blob.bytes});
    }
  }
  return {failures, archived};
}

// A5 applies the same rule to what the delivery document declares. Read from the LAST block:
// the first block in RESULT.md is #4493's historical signed claim, which is a `loss` row, not a
// current declaration. Selecting by index rather than "first match" is deliberate — a `sed` range
// once captured both blocks here and printed FAILED next to OK.
async function checkDeclarations() {
  const failures = [];
  const text = await fs.readFile(DOCUMENT_OF_RECORD, 'utf8').catch(error => {
    // A missing document is NOT "nothing to check". The first version returned declared:0 with no
    // failure, so pointing the gate at a path that does not exist made A5 vanish silently — a green
    // reading from a gauge that never read anything. (Found by arm 10, which used a nonexistent path
    // by accident and got declared=0, A5:0.)
    failures.push({assertion: 'A5', file: path.relative(ROOT, DOCUMENT_OF_RECORD) || DOCUMENT_OF_RECORD, detail: `cannot be read (${error.code ?? error.message}) — the delivery document this check exists for is not there, so no declaration was verified at all`});
    return null;
  });
  if (text === null) return {failures, declared: 0, blockIndex: null, blocks: 0};
  const blocks = [...text.matchAll(/<!--\s*DELIVERY-HASHES\r?\n([\s\S]*?)-->/g)];
  if (!blocks.length) {
    failures.push({assertion: 'A5', file: path.relative(ROOT, DOCUMENT_OF_RECORD), detail: 'the delivery document declares no DELIVERY-HASHES block, so its digests cannot be compared with the archive at all'});
    return {failures, declared: 0, blocks: 0};
  }
  const body = blocks[blocks.length - 1][1];
  const declared = body.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
    const match = /^([a-f0-9]{64})\s+(.+)$/.exec(line);
    return match ? {digest: match[1], file: match[2].trim()} : null;
  }).filter(Boolean);
  for (const {digest, file} of declared) {
    const blob = await blobDigest(digest);
    if (blob === null) failures.push({assertion: 'A5', file, detail: `the delivery document declares ${digest} but records/bytes/${digest} does not exist — declared, not retrievable`});
    else if (blob.actual !== digest) failures.push({assertion: 'A5', file, detail: `the delivery document declares ${digest} but records/bytes/${digest} hashes to ${blob.actual}`});
  }
  return {failures, declared: declared.length, blockIndex: blocks.length, blocks: blocks.length};
}

// ---------------------------------------------------------------- commands
async function writeBlob(bytes, digest) {
  await fs.mkdir(BLOBS, {recursive: true});
  const target = path.join(BLOBS, digest);
  const existing = await fs.readFile(target).catch(() => null);
  if (existing) {
    if (hash(existing) !== digest) throw Error('archive already holds ' + target + ' but its bytes hash elsewhere');
    return {created: false};
  }
  const temporary = target + '.' + process.pid + '.tmp';
  await fs.writeFile(temporary, bytes);
  await fs.rename(temporary, target);
  return {created: true};
}

async function register() {
  const file = argv[1];
  if (!file || file.startsWith('--')) throw Error('usage: register <repo-relative-file> --reason "why"');
  const reason = option('reason', '').trim();
  if (!reason) throw Error('--reason is required: an unexplained row is indistinguishable from a silent edit');
  const absolute = path.join(ROOT, file);
  const bytes = await fs.readFile(absolute);
  if (bytes.length > MAX_BYTES) throw Error(file + ' is ' + bytes.length + ' B, over the ' + MAX_BYTES + ' B cap; archive it somewhere meant for binaries instead');
  const digest = hash(bytes);
  const {rows} = await readRegistry();
  const chain = rows.filter(row => row.file === file).sort((a, b) => a.n - b.n);
  const last = chain.at(-1) ?? null;
  if (last && last.kind === 'register' && last.sha256 === digest) {
    console.log(JSON.stringify({unchanged: true, file, sha256: digest, bytes: bytes.length, lastRow: last.n, reason: 'these exact bytes are already the last registered version; nothing appended'}, null, 1));
    return 0;
  }
  const blob = await writeBlob(bytes, digest);
  const row = {n: rows.length + 1, kind: 'register', file, sha256: digest, previous: last ? last.sha256 : null, bytes: bytes.length, at: new Date().toISOString(), reason};
  await fs.appendFile(REGISTRY, JSON.stringify(row) + NL);
  console.log(JSON.stringify({appended: row, archive: 'records/bytes/' + digest + (blob.created ? ' (created)' : ' (already present)')}, null, 1));
  return 0;
}

// A loss is declared, never inferred. Before this mechanism existed a digest could be signed and then
// overwritten with no trace, so there are no bytes to archive — the only honest record is the claim
// plus the date it was discovered. It is not a register row: A2 would then demand a blob that cannot
// exist, and A4 would have nothing to re-anchor it to.
async function loss() {
  const file = argv[1];
  if (!file || file.startsWith('--')) throw Error('usage: loss <repo-relative-file> --sha256 <64 hex> --reason "why it is gone"');
  const declared = option('sha256', '').trim();
  if (!SHA.test(declared)) throw Error('--sha256 must be 64 lowercase hex digits (the digest that was signed and lost)');
  const reason = option('reason', '').trim();
  if (!reason) throw Error('--reason is required: a loss with no explanation is a deleted claim');
  const {rows} = await readRegistry();
  if (rows.some(row => row.kind === 'loss' && row.file === file && row.sha256 === declared)) {
    console.log(JSON.stringify({unchanged: true, file, sha256: declared, reason: 'this loss is already recorded; nothing appended'}, null, 1));
    return 0;
  }
  const chain = rows.filter(row => row.file === file).sort((a, b) => a.n - b.n);
  const last = chain.at(-1) ?? null;
  const row = {n: rows.length + 1, kind: 'loss', file, sha256: declared, previous: last ? last.sha256 : null, bytes: 0, at: new Date().toISOString(), reason};
  await fs.appendFile(REGISTRY, JSON.stringify(row) + NL);
  console.log(JSON.stringify({appended: row, note: 'recorded, not archived: the bytes are gone, so this can never be made green'}, null, 1));
  return 0;
}

async function show() {
  const digest = argv[1];
  if (!SHA.test(digest ?? '')) throw Error('usage: show <64 hex digits> [--out <file>]');
  const bytes = await fs.readFile(path.join(BLOBS, digest)).catch(() => null);
  if (!bytes) throw Error('records/bytes/' + digest + ' does not exist — that digest cannot be turned back into bytes');
  const actual = hash(bytes);
  if (actual !== digest) throw Error('records/bytes/' + digest + ' hashes to ' + actual + ', refusing to present it as ' + digest);
  const out = option('out', null);
  if (out) await fs.writeFile(path.resolve(out), bytes);
  console.log(JSON.stringify({sha256: actual, bytes: bytes.length, writtenTo: out ? path.resolve(out) : null}, null, 1));
  return 0;
}

async function gate() {
  const registry = await readRegistry();
  const a0 = checkShape(registry);
  const chain = checkChain(registry.rows);
  const a1 = await checkDisk(registry.rows);
  const a2 = await checkArchive(registry.rows);
  const a5 = await checkDeclarations();
  const failures = [...a0, ...a1.failures, ...a2.failures, ...chain.rewritten, ...chain.abandoned, ...a5.failures];
  const assertions = {
    A0: a0.length, A1: a1.failures.length, A2: a2.failures.length, A3: chain.rewritten.length, A4: chain.abandoned.length, A5: a5.failures.length
  };
  const losses = registry.rows.filter(row => row.kind === 'loss').map(row => ({file: row.file, sha256: row.sha256, at: row.at, reason: row.reason}));
  const report = {
    ok: failures.length === 0,
    registry: path.relative(ROOT, REGISTRY),
    rows: registry.rows.length,
    protectedFiles: [...new Set(registry.rows.filter(row => row.kind === 'register').map(row => row.file))],
    checkedAgainstDisk: a1.checked,
    archived: a2.archived.length,
    declaredInDelivery: a5.declared,
    // Which DELIVERY-HASHES block was read, and how many the document has. Without this a reader
    // cannot tell "4 declarations" from the current block apart from the 4-line #4493 block.
    declaredBlock: a5.blockIndex ?? null,
    documentBlocks: a5.blocks ?? null,
    failuresByAssertion: assertions,
    failures,
    // Printed on every run, passing or not. A loss is not a pass.
    losses
  };
  // stdout is the machine-readable report and nothing else: an earlier version printed the losses
  // line to stdout too and every consumer that parsed the report got a SyntaxError instead of a
  // reading. Prose goes to stderr, so `node records/signed-bytes.mjs > read.json` always parses.
  console.log(JSON.stringify(report, null, 1));
  if (losses.length) console.error('KNOWN LOSSES (' + losses.length + '), never green: ' + losses.map(loss => loss.file + ' ' + loss.sha256).join('; '));
  if (failures.length) console.error('signed-bytes: ' + failures.length + ' assertion failure(s); see failures[] above');
  return failures.length ? 1 : 0;
}

try {
  process.exitCode = await ({register, loss, show, check: gate}[command] ?? (() => { throw Error('unknown command ' + command); }))();
} catch (error) {
  console.error('signed-bytes: ' + error.message);
  process.exitCode = 1;
}
