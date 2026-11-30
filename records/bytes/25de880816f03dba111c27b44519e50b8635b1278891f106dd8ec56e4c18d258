// The signed delivery declares semantic/verify.mjs = 81f9d543… That file is not on disk (this slice
// edits it) and is not in any git object. So rebuild it by inverting exactly this slice's edits and
// then CHECK THE DIGEST. Two spots in the original text are not knowable from the current file
// (`'\n'` written as an escape vs String.fromCharCode(10)); those are enumerated, and only a variant
// whose digest equals the signed value is accepted. No match = no preimage claim.
//
//   node .scratch/4508-verify-round/reconstruct-preimage.mjs
import fs from 'node:fs/promises';
import crypto from 'node:crypto';

const ROOT = '/mnt/d/vibe/autofe';
const SIGNED = '81f9d54346fa92adf707d7700e2a6fce75e6ef3f168b9edefe5f317dc27827e7';
const ESC = '\\n'; // the two characters backslash-n, as they appear in source
const current = await fs.readFile(ROOT + '/semantic/verify.mjs', 'utf8');
const results = [];

function build({releaseWrite, finallyWrite}) {
  let text = current;
  const region = (name, from, to, original) => {
    const a = text.indexOf(from);
    if (a < 0) throw Error('anchor missing for ' + name);
    const b = text.indexOf(to, a);
    if (b < 0) throw Error('end anchor missing for ' + name);
    text = text.slice(0, a) + original + text.slice(b);
  };
  region('round-identity-and-step-runner',
    'const round=crypto.randomUUID();process.env.AUTOFE_GATE_ROUND=round;',
    'async function fingerprint(directory){',
    `const round=crypto.randomUUID();process.env.AUTOFE_GATE_ROUND=round;
const report={version:'0.9-dev',round,mode:checkOnly?'source-checks':'release',releaseEligible:!checkOnly,ok:false,at:new Date().toISOString(),node:process.version,gpu:'disabled',steps:[],sources:{}};
async function run(name,args,artifact){
  console.log('Checking '+name);const child=spawn(process.execPath,args,{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',d=>stdout+=d);child.stderr.on('data',d=>stderr+=d);
  const code=await new Promise((ok,no)=>{child.once('error',no);child.once('close',ok);});await fs.writeFile(path.join(evidence,artifact),stdout+stderr);
  report.steps.push({name,code,artifact:'evidence/'+artifact,sha256:crypto.createHash('sha256').update(stdout+stderr).digest('hex')});if(code!==0)failures.push(name+' (exit '+code+'; see evidence/'+artifact+')');
}
async function skip(name,reason){skipped.push({name,reason});report.steps.push({name,skipped:true,reason});}
`);
  region('test-failure-classification',
    '  // 把本轮的红分成两类',
    '  if(!tap.present||tap.pass===null||tap.fail>0)failures.push',
    `  report.steps.push({name:'test artifact reading',artifact:'evidence/current-tests.tap',pass:tap.pass,fail:tap.fail,skipped:tap.skipped,todo:tap.todo,failing:tap.failing,reading:tapReading});
  console.log('Test artifact: '+tapReading);
`);
  region('status-complete',
    '  report.skipped=skipped;report.failures=failures;report.ok=failures.length===0;',
    '  if(failures.length)process.exitCode=1;',
    '  report.skipped=skipped;report.failures=failures;report.ok=failures.length===0;\n');
  region('release-write', '      await writeLedger();',
    '      // Package the candidate first and check the candidate on its own.',
    `      await fs.writeFile(path.join(evidence,'current.json'),JSON.stringify(report,null,2)+${releaseWrite});\n`);
  region('catch-status', '}catch(error){report.ok=false;report.status=', '\n',
    "}catch(error){report.ok=false;report.error=error.message;console.error(error.message);process.exitCode=1;}\n");
  text = text.replace(/finally\{report\.aborted=[^\n]*\n/,
    `finally{await fs.writeFile(path.join(evidence,'current.json'),JSON.stringify(report,null,2)+${finallyWrite});}\n`);
  if (text.includes('report.aborted')) throw Error('finally did not restore');
  return text;
}

for (const releaseWrite of ["'" + ESC + "'", 'String.fromCharCode(10)']) {
  for (const finallyWrite of ["'" + ESC + "'", 'String.fromCharCode(10)']) {
    for (const eof of ['', String.fromCharCode(10)]) {
      const text = build({releaseWrite, finallyWrite}) + eof;
      const digest = crypto.createHash('sha256').update(text).digest('hex');
      results.push({releaseWrite, finallyWrite, eof: eof ? 'newline' : 'none', digest, match: digest === SIGNED, bytes: Buffer.byteLength(text)});
    }
  }
}
const hit = results.find(r => r.match);
console.log(JSON.stringify({signed: SIGNED, variants: results.map(r => ({releaseWrite: r.releaseWrite, finallyWrite: r.finallyWrite, eof: r.eof, digest: r.digest, match: r.match, bytes: r.bytes})), firstMatch: hit ?? null}, null, 1));
if (hit) {
  const text = build({releaseWrite: hit.releaseWrite, finallyWrite: hit.finallyWrite}) + (hit.eof === 'newline' ? String.fromCharCode(10) : '');
  await fs.mkdir(ROOT + '/.scratch/4508-verify-round/preimage', {recursive: true});
  await fs.writeFile(ROOT + '/.scratch/4508-verify-round/preimage/verify.mjs', text);
  console.log('wrote preimage/verify.mjs, digest matches the signed value');
}
process.exitCode = hit ? 0 : 1;
