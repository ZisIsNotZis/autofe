// Recover reference bytes without restoring or changing the existing worktree.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url)),workspace=path.dirname(root);
const commit='4e1e065e8a02b55cc505eab850afd30190ba8251';
const cache=path.join(workspace,'.cache/semantic-reference-recovery.git');
const env={...process.env,GIT_NO_LAZY_FETCH:'1',GIT_OPTIONAL_LOCKS:'0'};
const run=(args,input)=>{
  const r=spawnSync('git',args,{cwd:workspace,env,input,windowsHide:true,maxBuffer:16*1024*1024});
  if(r.error)throw r.error;if(r.status!==0)throw Error(r.stderr.toString('utf8').trim());return r.stdout;
};
const tree=run(['ls-tree','-r',commit,'m1/curated','tools/capture/sites.json']).toString('utf8').trim().split('\n').map(line=>{const [meta,file]=line.split('\t');return {file,blob:meta.split(' ')[2]};});
const models=tree.filter(x=>x.file.startsWith('m1/curated/')&&x.file.endsWith('.json')&&!x.file.includes('/renders/'));
const seed=tree.find(x=>x.file==='tools/capture/sites.json');if(!models.length||!seed)throw Error('Reference tree is incomplete');
if(process.argv.includes('--fetch')){
  if(!fs.existsSync(cache))run(['init','--bare',cache]);
  // Command-scoped transport settings; no changes to user or repository config.
  const proxy=process.env.AUTOFE_GIT_PROXY;
  run(['--git-dir='+cache,'-c','http.sslBackend=openssl',...(proxy?['-c','http.proxy='+proxy]:[]),'fetch','--no-tags','--no-write-fetch-head','--filter=blob:none','https://github.com/ZisIsNotZis/autofe.git','--stdin'],[...models,seed].map(x=>x.blob).join('\n')+'\n');
}
const sha256=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const objects=new Map();
const readBatch=(prefix,entries)=>{
  if(!entries.length)return;
  const output=run([...prefix,'cat-file','--batch'],entries.map(x=>x.blob).join('\n')+'\n');let offset=0;
  for(const entry of entries){
    const end=output.indexOf(10,offset),header=output.subarray(offset,end).toString('utf8').split(' ');offset=end+1;
    if(header[1]==='missing')continue;
    if(header[0]!==entry.blob||header[1]!=='blob'||!Number.isSafeInteger(Number(header[2])))throw Error('Unexpected Git batch response');
    const size=Number(header[2]);objects.set(entry.blob,output.subarray(offset,offset+size));offset+=size+1;
  }
};
if(fs.existsSync(cache))readBatch(['--git-dir='+cache],[...models,seed]);
readBatch([],[...models,seed].filter(x=>!objects.has(x.blob)));
const recover=(entry,relative)=>{
  const bytes=objects.get(entry.blob);if(!bytes)throw Error('Missing reference object; use --fetch: '+entry.file);
  const identity=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');if(identity!==entry.blob)throw Error('Git identity mismatch: '+entry.file);
  const target=path.resolve(root,relative);if(!target.startsWith(root+path.sep))throw Error('Reference path escaped');
  fs.mkdirSync(path.dirname(target),{recursive:true});
  if(fs.existsSync(target)){if(!fs.readFileSync(target).equals(bytes))throw Error('Existing reference differs: '+target);}else fs.writeFileSync(target,bytes,{flag:'wx'});
  return {artifact:relative.replaceAll('\\','/'),originalPath:entry.file,gitBlob:entry.blob,sha256:sha256(bytes),bytes:bytes.length,value:JSON.parse(bytes.toString('utf8'))};
};
const config=recover(seed,'reference/legacy/sites.json'),entries=[];
for(const item of models){
  const key=item.file.slice('m1/curated/'.length,-'.json'.length),[site,page]=key.split('/');
  const source=config.value.sites.find(s=>s.slug===site),capture=source?.pages.find(p=>p.slug===page);
  if(!source||!capture)throw Error('Missing source registration: '+key);
  const saved=recover(item,'reference/legacy/models/'+key+'.json');
  const {value,...artifact}=saved;
  entries.push({id:key,site,page,url:capture.url,historicalTier:source.tier,historicalJustification:source.justification,sourceScenario:capture.archetype,intent:value._intent,...artifact});
}
const {value,...configuration}=config;
const inventory={version:1,commit,scope:'Historical curated reference bytes, not raw website captures or new-engine passes.',configuration,counts:{models:entries.length,sites:new Set(entries.map(x=>x.site)).size},entries};
fs.writeFileSync(path.join(root,'inventory.json'),JSON.stringify(inventory,null,2)+'\n');
console.log(JSON.stringify({ok:true,...inventory.counts,commit,worktreeRestored:false}));
