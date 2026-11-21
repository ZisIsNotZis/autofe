// Explicit replay adapter for offline verification. Never a fallback for live failure.
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {Rejection} from '../../workflow/protocol.mjs';
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
export async function createRecordedArticleProvider(){
  const root=new URL('../../../benchmarks/cases/36kr-com-search-ai/fixtures/',import.meta.url),index=JSON.parse(await fs.readFile(new URL('index.json',root),'utf8'));
  const cases=await Promise.all(index.cases.map(async item=>({...item,batches:await Promise.all(item.batches.map(async file=>{const bytes=await fs.readFile(new URL(file.file,root));if(hash(bytes)!==file.sha256)throw Error('Changed recorded source fixture');return JSON.parse(bytes);} ))})));
  const evidence={};
  async function verify(file,expected){
    if(!/^[a-zA-Z0-9.-]+$/.test(file))throw Error('Invalid recorded evidence path');
    const bytes=await fs.readFile(new URL(file,root)),actual=hash(bytes);
    if(expected&&actual!==expected)throw Error('Changed original source evidence');evidence[file]=actual;return bytes;
  }
  await verify('index.json');
  for(const item of cases)for(const batch of item.batches){
    const file=batch.source.artifact.split('/').at(-1),bytes=await verify(file,batch.source.sha256);
    if(file.endsWith('.json')){const source=JSON.parse(bytes);if(source.document)await verify(source.document.artifact,source.document.sha256);if(source.responseEvidence)await verify(source.responseEvidence.artifact,source.responseEvidence.sha256);}
  }
  for(const item of index.cases)for(const batch of item.batches)await verify(batch.file,batch.sha256);
  const cursors=new Map(),requests=new Map();let closed=false;
  const copy=value=>structuredClone(value);
  function result(session,position){const batch=copy(session.data.batches[position]),hasNext=position+1<session.data.batches.length,cursor=hasNext?crypto.randomUUID():null;if(cursor)cursors.set(cursor,{session,position:position+1,result:null});batch.source.scope='录制回放样本，非实时检索。'+batch.source.scope;return {...batch,term:session.data.term,ordering:session.data.ordering,cursor,at:batch.source.retrievedAt,emptyMessage:batch.emptyMessage??null};}
  return {
    mode:'recorded',description:'真实取证样本的显式回放，仅供验证参数、结果与续取，不是实时检索。',
    evidence:Object.freeze(evidence),
    hasCursor:(cursor,owner)=>{const c=cursors.get(cursor);return Boolean(c&&(owner===undefined||owner===c.session.owner));},
    async search({term,ordering='relevance',owner='local-reader',requestId=crypto.randomUUID()}){
      if(closed)throw Error('Recorded provider closed');const key=owner+':'+requestId,intent=JSON.stringify({term,ordering}),old=requests.get(key);if(old){if(old.intent!==intent)throw new Rejection('KEY_REUSED','同一个来源请求编号不能换用检索条件。',409);return copy(old.result);}
      const data=cases.find(c=>c.term===term&&c.ordering===ordering);if(!data)throw new Rejection('REPLAY_ONLY','录制模式仅包含“人工智能”“数据可视化”及已取证空结果词；未知输入不会伪装成空结果。',422,[{path:'keyword',message:'请使用录制样本词，或接入可用的实时来源。'}]);
      const session={id:crypto.randomUUID(),owner,data};const value=result(session,0);requests.set(key,{intent,result:value});return copy(value);
    },
    async next({cursor,owner='local-reader'}){
      if(closed)throw Error('Recorded provider closed');const entry=cursors.get(cursor);if(!entry||entry.session.owner!==owner)throw new Rejection('SOURCE_REQUERY_REQUIRED','此来源续取位置不属于当前读者。',422);
      if(entry.result)return copy(entry.result);entry.result=result(entry.session,entry.position);return copy(entry.result);
    },
    async close(){closed=true;cursors.clear();requests.clear();}
  };
}
