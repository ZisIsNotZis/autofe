// The defect this arm reproduces: one step that never returns used to kill the whole round before
// the ledger was written, so `current.json` on disk belonged to an earlier run and read as normal.
//
// Here the FIRST step is replaced with a process that never exits, and the step cap is 3 s.
// Expected: step 1 is recorded as exit 124 / timeout:true with its last output, every later step
// still runs, the round's status is 'complete' (it finished, it just failed), and the ledger on
// disk carries THIS round id.
//
//   node .scratch/4508-verify-round/hang-arm.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';

const semantic = '/mnt/d/vibe/autofe/semantic';
const source = await fs.readFile(path.join(semantic, 'verify.mjs'), 'utf8');
const hang = "['-e','console.log(\"pretending to work\");setInterval(()=>{},1000)']";
const firstStep = /await run\('derive model artifacts from frozen sources',\['build-models\.mjs'\],'current-models-build\.log'\);/;
if (!firstStep.test(source)) { console.error('first step not found in verify.mjs'); process.exit(2); }
const mutated = source
  .replace(firstStep, "await run('derive model artifacts from frozen sources'," + hang + ",'current-models-build.log');")
  .replace("from './tap-summary.mjs'", "from " + JSON.stringify(path.join(semantic, 'tap-summary.mjs')))
  .replace("const root=path.dirname(fileURLToPath(import.meta.url))", "const root=" + JSON.stringify(semantic));
const scratch = path.join(semantic, '.tmp', 'hang-arm-copy.mjs');
await fs.mkdir(path.dirname(scratch), {recursive: true});
await fs.writeFile(scratch, mutated);
console.log('wrote ' + path.relative('/mnt/d/vibe/autofe', scratch) + ' (first step replaced with a never-exiting process)');

const started = Date.now();
const child = spawn(process.execPath, [scratch, '--check-only'], {
  cwd: '/mnt/d/vibe/autofe',
  env: {...process.env, AUTOFE_SKIP_BROWSER: '1', AUTOFE_STEP_TIMEOUT_MS: '3000'},
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out = '';
child.stdout.on('data', d => (out += d));
child.stderr.on('data', d => (out += d));
child.once('close', async code => {
  const wall = Date.now() - started;
  const ledger = JSON.parse(await fs.readFile(path.join(semantic, 'evidence/current.json'), 'utf8'));
  const hung = ledger.steps[0];
  const later = ledger.steps.filter(s => !s.skipped && s.name !== hung.name);
  const reading = {
    childExit: code,
    wallMs: wall,
    round: ledger.round,
    status: ledger.status,
    aborted: ledger.aborted,
    finishedAt: ledger.finishedAt,
    hungStep: {name: hung.name, code: hung.code, timeout: hung.timeout, ms: hung.ms, lastOutput: hung.lastOutput},
    laterStepsRan: later.length,
    laterStepCodes: later.map(s => s.code),
    failures: ledger.failures.slice(0, 2),
  };
  console.log(JSON.stringify(reading, null, 1));
  const good = code === 1
    && hung.code === 124 && hung.timeout === true
    && ledger.status === 'complete' && ledger.aborted === false
    && later.length >= 8;
  console.log(good
    ? 'ARM RED AS INTENDED: the hang is one named red, the round still completed, the ledger is this round'
    : 'ARM DID NOT BEHAVE AS EXPECTED');
  await fs.rm(scratch, {force: true});
  console.log('removed ' + path.relative('/mnt/d/vibe/autofe', scratch));
  process.exitCode = good ? 0 : 1;
});
