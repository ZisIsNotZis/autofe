// Publish an immutable LOCAL asset bundle only after matching verification.
// Two steps, because a package that has not passed its own delivery check must never
// become the pointer the demo serves: --prepare writes the candidate, --publish moves
// dist/runtime/current.json onto it and refuses without a fresh passing bundle check.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url)),base=path.join(root,'dist/runtime'),args=process.argv.slice(2);
const prepare=args.includes('--prepare'),publish=args.includes('--publish');
if(prepare&&publish)throw Error('Choose one: --prepare writes a candidate, --publish switches the pointer to one that passed its check');
const readJSON=async file=>JSON.parse(await fs.readFile(file,'utf8'));
// The list must cover the browser module closure of the packaged page: workflow/index.html
// loads app.mjs, and every relative import below app.mjs has to ship or the module graph
// stops at the first 404/500. ui-text.mjs is imported by projection.mjs, which app.mjs imports.
const files=['core.mjs','resources.mjs','temporal.mjs','projection.mjs','discourse-projection.mjs','ui-text.mjs','lab/style.css','workflow/index.html','workflow/app.mjs','workflow/style.css','workflow/contract.mjs','workflow/activity.mjs','workflow/command-renderer.mjs','workflow/rules.mjs','workflow/attention.mjs','workflow/instant-input.mjs'];

async function publishCandidate(){
  const candidate=await readJSON(path.join(base,'candidate.json'));
  if(!/^[a-f0-9]{64}$/.test(candidate.release??''))throw Error('No prepared candidate to publish');
  const target=path.join(base,candidate.release),ready=path.join(target,'manifest.json');
  // The candidate must be complete on disk before anything points at it.
  await fs.access(ready);const manifest=await readJSON(ready);
  if(manifest.release!==candidate.release)throw Error('Prepared candidate manifest does not match its own identity');
  // The delivery check has to describe THIS candidate from THIS round: a pass left from an
  // earlier run, or a pass for a different release, cannot authorize this switch.
  let smoke;try{smoke=await readJSON(path.join(root,'evidence/bundle-smoke.json'));}catch(error){if(error.code!=='ENOENT')throw error;}
  if(!smoke)throw Error('Candidate '+candidate.release.slice(0,8)+' has no package-level delivery check; refusing to publish an unchecked bundle');
  if(smoke.ok!==true)throw Error('Package-level delivery check did not pass for '+candidate.release.slice(0,8)+' ('+(smoke.failure??'package-failed')+'); the previous entry stays in place');
  if(smoke.release!==candidate.release)throw Error('Delivery check belongs to release '+String(smoke.release).slice(0,8)+', not to the prepared candidate');
  if(!smoke.round||smoke.round!==process.env.AUTOFE_GATE_ROUND)throw Error('Delivery check is not from this run; run semantic/verify.mjs instead of publishing by hand');
  const temporary=path.join(base,'current.'+crypto.randomUUID()+'.tmp');
  await fs.writeFile(temporary,JSON.stringify({version:'0.8',release:candidate.release},null,2)+'\n');
  await fs.rename(temporary,path.join(base,'current.json'));
  console.log('Published verified local assets: '+candidate.release);
}

if(publish){await publishCandidate();}
else{
  const verification=await readJSON(path.join(root,'evidence/current.json'));
  if(!verification.ok||verification.releaseEligible!==true)throw Error('Current source has not passed release verification');
  // The gate document must describe THIS run, not an earlier one. A release-mode verification
  // writes it before these steps and exports its round id; a --check-only run never does, and is
  // refused above by releaseEligible. Comparing round ids makes the check deterministic — no clock,
  // no window — and it also refuses a stale pass left on disk from a previous run.
  if(verification.mode!=='release')throw Error('Current source has not passed release verification (gate document is not from a release run)');
  if(!verification.round||verification.round!==process.env.AUTOFE_GATE_ROUND)throw Error('Release verification gate is not from this run; run verify.mjs without --check-only instead of build-release.mjs directly');
  const hash=x=>crypto.createHash('sha256').update(x).digest('hex'),buffers=new Map();
  for(const file of files){const bytes=await fs.readFile(path.join(root,file));if(hash(bytes)!==verification.sources[file])throw Error('Verification is stale: '+file);buffers.set(file,bytes);}
  const readReportBytes=await fs.readFile(path.join(root,'evidence/browser-report.json'));
  if(hash(readReportBytes)!==verification.browserReports['evidence/browser-report.json'])throw Error('Read-artifact verification report changed');
  const lab=await fs.readFile(path.join(root,'dist/index.html'));if(hash(lab)!==JSON.parse(readReportBytes).sha256)throw Error('Offline artifact changed after browser verification');buffers.set('lab.html',lab);
  const readerReportBytes=await fs.readFile(path.join(root,'evidence/reader-browser-report.json'));
  if(hash(readerReportBytes)!==verification.browserReports['evidence/reader-browser-report.json'])throw Error('Reader verification report changed');
  for(const [file,expected]of Object.entries(JSON.parse(readerReportBytes).artifacts)){
    const bytes=await fs.readFile(path.join(root,file));if(hash(bytes)!==expected)throw Error('Reader changed after browser verification: '+file);
    buffers.set(file.replace('dist/',''),bytes);
  }
  const hashes=Object.fromEntries([...buffers].map(([file,bytes])=>[file,hash(bytes)])),release=hash(JSON.stringify(hashes));
  const manifest={version:'0.8',release,files:hashes,verifiedSourceDigest:hash(JSON.stringify(Object.entries(verification.sources).sort())),browserReports:verification.browserReports};
  await fs.mkdir(base,{recursive:true});const target=path.join(base,release);await fs.mkdir(target,{recursive:true});
  // A release directory is invisible to consumers until its final manifest and
  // the atomic current pointer exist. Avoid renaming whole freshly scanned trees
  // on Windows; it can fail with EPERM even though every file is already complete.
  for(const [file,bytes]of buffers){
    const name=path.join(target,file);await fs.mkdir(path.dirname(name),{recursive:true});
    try{if(hash(await fs.readFile(name))!==hash(bytes))throw Error('Existing immutable release is corrupt: '+file);}
    catch(error){if(error.code!=='ENOENT')throw error;await fs.writeFile(name,bytes,{flag:'wx'});}
  }
  const ready=path.join(target,'manifest.json');
  try{const existing=JSON.parse(await fs.readFile(ready,'utf8'));if(JSON.stringify(existing.files)!==JSON.stringify(hashes))throw Error('Immutable release manifest mismatch');}
  catch(error){if(error.code!=='ENOENT')throw error;await fs.writeFile(ready,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});}
  // The candidate pointer is not the deployed pointer: demo.mjs keeps reading current.json only.
  await fs.writeFile(path.join(base,'candidate.json'),JSON.stringify({version:'0.8',release},null,2)+'\n');
  console.log('Prepared candidate local assets: '+release+' (not published until its delivery check passes)');
  if(!prepare)await publishCandidate();
}
