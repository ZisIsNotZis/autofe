import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {compile,validate} from './core.mjs';
import {render,escape} from './projection.mjs';
import {loadArtifacts} from './artifacts.mjs';
import {inlineJSON} from './inline-json.mjs';
import {uiText} from './ui-text.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const languageKeys=new Set(['label','description','purpose','text','scope','title','meaning','summary']);
export function contentLanguage(model){
  let sample='';
  const collect=value=>{
    if(Array.isArray(value))return value.forEach(collect);
    if(!value||typeof value!=='object')return;
    for(const [key,child] of Object.entries(value)){
      if(languageKeys.has(key)&&typeof child==='string')sample+=' '+child;
      else collect(child);
    }
  };
  collect(model);
  const han=(sample.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g)||[]).length,latin=(sample.match(/[A-Za-z]/g)||[]).length;
  return han>=latin?'zh-CN':'en';
}
export function buildReaderDocument(model,{task=model.tasks[0].id,policy,artifactsDirectory,appearance={scheme:'light'},language}={}){
  const verdict=validate(model);if(!verdict.ok)throw Error('Invalid model: '+JSON.stringify(verdict.errors));
  const plan=compile(model,task);policy??=plan.task.verb==='compare'?'analytical':'reading';
  if(!appearance||Object.keys(appearance).some(k=>k!=='scheme')||!['light','dark'].includes(appearance.scheme))throw Error('Unknown presentation context');
  const documentLanguage=language??contentLanguage(model),context={...loadArtifacts(model.assets,artifactsDirectory),experience:'publication',language:documentLanguage},content=render(plan,policy,false,context),t=uiText(documentLanguage),files=['temporal.mjs','ui-text.mjs','core.mjs','resources.mjs','discourse-projection.mjs','projection.mjs','reader-query.mjs','reader-app.mjs'];
  const js='globalThis.AUTOFE_READER='+inlineJSON({model,task,policy,context})+';\n'+files.map(file=>fs.readFileSync(path.join(root,file),'utf8').replace(/^import .*?;\r?\n/gm,'').replace(/^export /gm,'')).join('\n');
  const css=fs.readFileSync(path.join(root,'lab/style.css'),'utf8')+'\n'+fs.readFileSync(path.join(root,'reader.css'),'utf8');
  const tasks=model.tasks.length>1?`<nav class="reader-tasks" lang="${documentLanguage}" aria-label="${t.chooseTask}">${model.tasks.map(t=>`<button data-reader-task="${escape(t.id)}" aria-current="${t.id===task}">${escape(t.purpose)}</button>`).join('')}</nav>`:'';
  return `<!doctype html><html lang="${documentLanguage}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(model.label)}</title><style>${css}</style></head><body class="reader publication" data-scheme="${appearance.scheme}" data-policy="${policy}"><header class="reader-top"><a href="#reader-main" class="reader-wordmark" lang="${documentLanguage}">${escape(model.label)}</a><div class="reader-controls" lang="${documentLanguage}"><label>${t.readingMode}<select id="reader-policy"><option value="reading" ${policy==='reading'?'selected':''}>${t.orderReading}</option><option value="analytical" ${policy==='analytical'?'selected':''}>${t.relationsComparison}</option></select></label><p>${t.keepsContent}</p></div></header><main id="reader-main">${tasks}<form id="reader-query" class="reader-query" lang="${documentLanguage}" role="search" aria-label="${t.searchInMaterial}" hidden></form><div id="reader-output">${content}</div><details class="reader-about" lang="${documentLanguage}"><summary>${t.aboutPage}</summary><p data-reader-description lang="${documentLanguage}">${escape(model.description)}</p></details><footer class="reader-footer" lang="${documentLanguage}"><p>${t.footerNote}</p><span>${t.brand}</span></footer></main><script type="module">${js.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const names=process.argv[2]?[process.argv[2]]:['ni-rates','bank-holidays','earthquake-events','reflow-story','quake-snapshot-story'];
  const directory=path.join(root,'dist/readers');fs.mkdirSync(directory,{recursive:true});
  for(const name of names){
    const file=name.endsWith('.json')?path.resolve(name):path.join(root,'models',name+'.json'),model=JSON.parse(fs.readFileSync(file,'utf8')),html=buildReaderDocument(model);
    fs.writeFileSync(path.join(directory,model.id+'.html'),html);console.log('Built reader: '+model.id+' ('+Buffer.byteLength(html)+' bytes)');
  }
}
