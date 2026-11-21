import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {createPublicArticleProvider} from './provider.mjs';
const at=new Date().toISOString(),directory=path.resolve('benchmarks/captures/36kr-com-search-ai','provider-'+at.replace(/[:.]/g,'-')),provider=createPublicArticleProvider({directory}),hash=b=>crypto.createHash('sha256').update(b).digest('hex'),files=['provider.mjs','probe-provider.mjs','../../test-browser.mjs','../../cdp-http.mjs'],fingerprints=async()=>Object.fromEntries(await Promise.all(files.map(async file=>[file,hash(await fs.readFile(new URL(file,import.meta.url)))]))),sources=await fingerprints(),report={ok:false,at,scope:'Live public source retrieval, not a generated frontend or holdout result.',sources,steps:[]};
try{
  const first=await provider.search({term:'人工智能'});report.steps.push({operation:'search',term:first.term,items:first.items.length,ordering:first.observedOrdering,more:first.moreOffered,source:first.source});
  if(!first.cursor)throw Error('Expected a real continuation for the large public result set');const next=await provider.next({cursor:first.cursor});if(next.items.some(item=>first.items.some(old=>old.id===item.id)))throw Error('Continuation returned duplicate identities');report.steps.push({operation:'next',items:next.items.length,total:next.reportedTotal,more:next.moreOffered,source:next.source});
  const published=await provider.search({term:'数据可视化',ordering:'published'});report.steps.push({operation:'search',term:published.term,items:published.items.length,ordering:published.observedOrdering,total:published.reportedTotal,source:published.source});
  const empty=await provider.search({term:'AutoFE-no-results-20261113-7f3b'});if(empty.items.length||empty.cursor||!empty.emptyMessage)throw Error('Empty source result is not explicit');report.steps.push({operation:'empty',items:0,source:empty.source});if(JSON.stringify(await fingerprints())!==JSON.stringify(sources))throw Error('Provider source changed during this experiment');report.ok=true;
}catch(error){report.error=error.stack;throw error;}finally{try{await provider.close();}catch(error){report.ok=false;report.cleanupError=error.stack;process.exitCode=1;}await fs.mkdir(directory,{recursive:true});await fs.writeFile(path.join(directory,'probe.json'),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report));
