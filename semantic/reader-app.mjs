import {compile} from './core.mjs';
import {render,verifyDOM,revealEvidenceTarget} from './projection.mjs';
import {ReaderQueryController} from './reader-query.mjs';
const readerData=globalThis.AUTOFE_READER;
let readerTask=readerData.task,readerPolicy=readerData.policy,readerPlan,readerQuery={};
// #1601: an empty answer has to say WHICH cause applies, so the page counts the same question under the
// other connector with the same engine the answer came from. Nothing is inferred from the words.
const countAlternative=query=>compile(readerData.model,readerTask,query,{match:'any'}).records.length;
const readerQueryEditor=new ReaderQueryController(document.querySelector('#reader-query'),query=>{readerQuery=query;drawReader();},readerData.context?.language,{countAlternative});
function drawReader(reset=false){
  readerQuery=readerQueryEditor.setBase(compile(readerData.model,readerTask),readerData.model.version,{reset});
  readerPlan=compile(readerData.model,readerTask,readerQuery,{match:readerQueryEditor.match??'all'});document.querySelector('#reader-output').innerHTML=render(readerPlan,readerPolicy,false,readerData.context);readerQueryEditor.update(readerPlan);
  document.body.dataset.policy=readerPolicy;for(const el of document.querySelectorAll('[data-reader-task]'))el.setAttribute('aria-current',el.dataset.readerTask===readerTask?'true':'false');
  for(const el of document.querySelectorAll('#reader-output .evidence'))el.hidden=true;document.querySelector('#reader-policy').value=readerPolicy;
}
document.querySelector('#reader-output').addEventListener('click',event=>revealEvidenceTarget(event,document.querySelector('#reader-output')));
for(const el of document.querySelectorAll('[data-reader-task]'))el.onclick=()=>{readerTask=el.dataset.readerTask;drawReader(true);};
document.querySelector('#reader-policy').onchange=event=>{readerPolicy=event.target.value;drawReader();};
drawReader(true);
globalThis.autoFEReader={get plan(){return readerPlan;},get policy(){return readerPolicy;},verify:()=>{try{
  if(document.querySelector('.reader-wordmark')?.textContent!==readerData.model.label||document.querySelector('[data-reader-description]')?.textContent!==readerData.model.description)throw Error('Document identity or description changed');
  readerQueryEditor.verify(readerPlan);return verifyDOM(readerPlan,document.querySelector('#reader-output'),readerData.context);
}catch(error){return {ok:false,errors:[{path:'reader',message:error.message}]};}}};
