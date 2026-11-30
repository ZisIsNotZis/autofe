// Negative arm for the ledger's status field: a round that THROWS (not just fails steps) must be
// recorded as status:'aborted', aborted:true, with finishedAt set — and must be distinguishable
// from a round killed by SIGKILL (status:'running', finishedAt:null).
//
// This is a copy of semantic/verify.mjs with one deliberate throw inserted as the first step.
// It writes to the real ledger on purpose: the point is what a reader of semantic/evidence/current.json
// sees after an abnormal end. Run from the repository root:
//   node .scratch/4508-verify-round/abort-arm.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const semantic = '/mnt/d/vibe/autofe/semantic';
const source = await fs.readFile(path.join(semantic, 'verify.mjs'), 'utf8');
// Insert the throw right after the step runner is defined and the first step begins.
const marker = "try{\n";
if (!source.includes(marker)) { console.error('marker not found in verify.mjs'); process.exit(2); }
const mutated = source.replace(marker, marker + "  throw Error('abort-arm: deliberate exception before any step ran');\n")
  // only the relative import specifier matters before the throw; the spawned step args are unchanged
  .replace("from './tap-summary.mjs'", "from " + JSON.stringify(path.join(semantic, 'tap-summary.mjs')))
  // root derives from the module's own location; pin it to the real semantic/ so the arm writes
  // and is read from the real ledger (that is the file the claim is about)
  .replace("const root=path.dirname(fileURLToPath(import.meta.url))", "const root=" + JSON.stringify(semantic));
// verify.mjs imports ./tap-summary.mjs relatively, so the copy has to sit in semantic/ itself;
// semantic/.tmp is the disposable place, and the file is removed at the end of this arm.
const scratch = path.join(semantic, '.tmp', 'abort-arm-copy.mjs');
await fs.mkdir(path.dirname(scratch), {recursive: true});
await fs.writeFile(scratch, mutated);
console.log('wrote ' + path.relative('/mnt/d/vibe/autofe', scratch) + ' (throw inserted after "try{")');

const {spawn} = await import('node:child_process');
const child = spawn(process.execPath, [scratch, '--check-only'], {cwd: '/mnt/d/vibe/autofe', stdio: ['ignore', 'inherit', 'inherit'], env: {...process.env, AUTOFE_SKIP_BROWSER: '1'}});
child.once('close', async code => {
  const ledger = JSON.parse(await fs.readFile(path.join(semantic, 'evidence/current.json'), 'utf8'));
  const reading = {childExit: code, round: ledger.round, status: ledger.status, aborted: ledger.aborted, startedAt: ledger.startedAt, finishedAt: ledger.finishedAt, ms: ledger.ms, ok: ledger.ok, error: ledger.error, stepsRun: ledger.steps.length};
  console.log(JSON.stringify(reading, null, 1));
  const good = code === 1 && ledger.status === 'aborted' && ledger.aborted === true && typeof ledger.error === 'string' && ledger.steps.length === 0;
  console.log(good ? 'ARM RED AS INTENDED (ledger says aborted, not complete)' : 'ARM DID NOT BEHAVE AS EXPECTED');
  await fs.rm(scratch, {force: true});
  await fs.rm(path.join(semantic, '.tmp', 'evidence'), {recursive: true, force: true});
  console.log('removed ' + path.relative('/mnt/d/vibe/autofe', scratch));
  process.exitCode = good ? 0 : 1;
});
