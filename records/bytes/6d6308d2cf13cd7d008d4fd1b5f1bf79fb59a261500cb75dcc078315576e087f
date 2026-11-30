// A verification ledger that cannot say which round wrote it is the defect this slice fixed: after a
// killed round, semantic/evidence/current.json on disk belonged to an earlier run and read as normal.
//
// This checks the identity fields against each other and against disk:
//   1. a finished round (status 'complete' or 'aborted') has finishedAt + ms; a 'running' one has neither
//   2. status 'complete' or 'aborted'  <=>  aborted === false / true   (aborted means "did not finish")
//   3. script.sha256 equals the verify.mjs on disk (a ledger written by another version says so)
//   4. round is a UUID, and differs from a round id given as the second argument (the previous ledger)
//
//   node .scratch/4508-verify-round/ledger-identity.mjs [ledger.json] [previous-round-id]
//
// Exit 0 = no field is false. Exit 1 = printed, naming the field and both values.
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';

const ROOT = '/mnt/d/vibe/autofe';
const ledgerPath = path.resolve(process.argv[2] ?? path.join(ROOT, 'semantic/evidence/current.json'));
const previousRound = process.argv[3] ?? null;
const failures = [];

const ledger = JSON.parse(await fs.readFile(ledgerPath, 'utf8'));
const finished = ledger.status === 'complete' || ledger.status === 'aborted';

if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(ledger.round))) {
  failures.push(`round is not a UUID: ${JSON.stringify(ledger.round)}`);
}
if (previousRound && ledger.round === previousRound) {
  failures.push(`round equals the previous round (${previousRound}) — this ledger is not from a new run`);
}
if (finished && (!ledger.finishedAt || typeof ledger.ms !== 'number')) {
  failures.push(`status '${ledger.status}' but finishedAt=${JSON.stringify(ledger.finishedAt)} ms=${JSON.stringify(ledger.ms)} — a finished round must carry both`);
}
if (!finished && (ledger.finishedAt !== null || ledger.ms !== null)) {
  failures.push(`status '${ledger.status}' but finishedAt=${JSON.stringify(ledger.finishedAt)} ms=${JSON.stringify(ledger.ms)} — a running round must carry neither`);
}
if (ledger.aborted !== !finished) {
  failures.push(`aborted=${JSON.stringify(ledger.aborted)} next to status '${ledger.status}' — aborted must mean "did not finish"`);
}
const scriptPath = path.join(ROOT, ledger.script?.path ?? '');
const onDisk = await fs.readFile(scriptPath).then(
  bytes => crypto.createHash('sha256').update(bytes).digest('hex'),
  error => { failures.push(`script.path ${JSON.stringify(ledger.script?.path)} cannot be read (${error.code})`); return null; }
);
if (onDisk && ledger.script?.sha256 !== onDisk) {
  failures.push(`ledger was written by verify.mjs ${String(ledger.script?.sha256).slice(0, 12)} but the file on disk is ${onDisk.slice(0, 12)}`);
}

console.log(JSON.stringify({ok: failures.length === 0, ledger: path.relative(ROOT, ledgerPath), round: ledger.round, status: ledger.status, aborted: ledger.aborted, finishedAt: ledger.finishedAt, ms: ledger.ms, script: ledger.script, failures}, null, 1));
if (failures.length) process.exitCode = 1;
