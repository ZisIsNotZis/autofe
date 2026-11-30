// Prove the timing probe's file list is identical (same entries, same order) to the argv
// verify.mjs passes for the "semantic and domain tasks" step. If they differ, the timing
// would explain a different step.
import fs from 'node:fs';
const root = '/mnt/d/vibe/autofe';
const source = fs.readFileSync(root + '/semantic/verify.mjs', 'utf8');
const step = /await run\('semantic and domain tasks',(\[.*?\]),'current-tests\.tap'\)/.exec(source);
if (!step) { console.error('step not found in verify.mjs'); process.exit(2); }
const argv = JSON.parse(step[1].replaceAll("'", '"'));
const files = argv.filter(a => a.endsWith('.mjs'));
const probe = fs.readFileSync(root + '/.scratch/4508-verify-round/time-tests.mjs', 'utf8');
const mine = JSON.parse(/const FILES = (\[.*?\]);/.exec(probe)[1].replaceAll("'", '"'));
const missing = files.filter(f => !mine.includes(f));
const extra = mine.filter(f => !files.includes(f));
const sameOrder = JSON.stringify(files) === JSON.stringify(mine);
console.log(JSON.stringify({verifyFiles: files.length, probeFiles: mine.length, missing, extra, sameOrder}, null, 1));
process.exit(missing.length || extra.length || !sameOrder ? 1 : 0);
