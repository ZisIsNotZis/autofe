// Proof that the freeze has teeth. Flips exactly one byte in each of three frozen files, runs the
// entry point after each flip, and restores the original bytes.
//
//   node benchmarks/candidates/huawei-cn-consumer-phones-2026-11-21/.tamper-check.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const run=async()=>new Promise(resolve=>{
  const child=spawn(process.execPath,[path.join(here,'judge.mjs')],{cwd:path.resolve(here,'../../..')});
  let out='';child.stdout.on('data',chunk=>out+=chunk);child.stderr.on('data',chunk=>out+=chunk);
  child.on('exit',code=>resolve({code,out}));
});

for(const file of ['prototype.html','model.json','source/dom-1440.html']){
  const target=path.join(here,file),original=await fs.readFile(target);
  // Flip one byte in the middle of the file: not a truncation, not a rename -- one byte.
  const tampered=Buffer.from(original);
  const at=Math.floor(tampered.length/2);
  tampered[at]=tampered[at]===0x41?0x42:0x41;
  await fs.writeFile(target,tampered);
  const {code,out}=await run();
  await fs.writeFile(target,original);
  const restored=hash(await fs.readFile(target))===hash(original);
  const parsed=JSON.parse(out.slice(out.indexOf('{')));
  console.log(JSON.stringify({
    file,
    flippedByteAt:at,
    exitCode:code,
    stage:parsed.stage,
    restored,
    failures:parsed.failures
  }));
  if(code===0)console.log('FAIL: the entry stayed green after a byte flip in '+file);
}
