import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {compile,validate} from './core.mjs';
import {render,escape} from './projection.mjs';
import {loadArtifacts} from './artifacts.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
export function buildReaderDocument(model,{task=model.tasks[0].id,policy,artifactsDirectory,appearance={scheme:'light'}}={}){
  const verdict=validate(model);if(!verdict.ok)throw Error('Invalid model: '+JSON.stringify(verdict.errors));
  const plan=compile(model,task);policy??=plan.task.verb==='compare'?'analytical':'reading';
  if(!appearance||Object.keys(appearance).some(k=>k!=='scheme')||!['light','dark'].includes(appearance.scheme))throw Error('Unknown presentation context');
  const context={...loadArtifacts(model.assets,artifactsDirectory),experience:'publication'},content=render(plan,policy,false,context),files=['temporal.mjs','core.mjs','resources.mjs','discourse-projection.mjs','projection.mjs','reader-query.mjs','reader-app.mjs'];
  const js='globalThis.AUTOFE_READER='+JSON.stringify({model,task,policy,context}).replace(/</g,'\\u003c')+';\n'+files.map(file=>fs.readFileSync(path.join(root,file),'utf8').replace(/^import .*?;\r?\n/gm,'').replace(/^export /gm,'')).join('\n');
  const css=fs.readFileSync(path.join(root,'lab/style.css'),'utf8')+'\n'+fs.readFileSync(path.join(root,'reader.css'),'utf8');
  const tasks=model.tasks.length>1?`<nav class="reader-tasks" aria-label="选择阅读任务">${model.tasks.map(t=>`<button data-reader-task="${escape(t.id)}" aria-current="${t.id===task}">${escape(t.purpose)}</button>`).join('')}</nav>`:'';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(model.label)}</title><style>${css}</style></head><body class="reader publication" data-scheme="${appearance.scheme}" data-policy="${policy}"><header class="reader-top"><a href="#reader-main" class="reader-wordmark">${escape(model.label)}</a><div class="reader-controls"><label>阅读方式<select id="reader-policy"><option value="reading" ${policy==='reading'?'selected':''}>顺序阅读</option><option value="analytical" ${policy==='analytical'?'selected':''}>关系与对照</option></select></label><p>保留内容、适用范围与来源。</p></div></header><main id="reader-main">${tasks}<form id="reader-query" class="reader-query" role="search" aria-label="在当前资料中查找" hidden></form><div id="reader-output">${content}</div><details class="reader-about"><summary>关于本页</summary><p data-reader-description>${escape(model.description)}</p></details><footer class="reader-footer"><p>内容依据注明的来源与获取时间，不实时更新。</p><span>AutoFE · 同一份含义，不同阅读方式</span></footer></main><script type="module">${js.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const names=process.argv[2]?[process.argv[2]]:['ni-rates','bank-holidays','earthquake-events','reflow-story','quake-snapshot-story'];
  const directory=path.join(root,'dist/readers');fs.mkdirSync(directory,{recursive:true});
  for(const name of names){
    const file=name.endsWith('.json')?path.resolve(name):path.join(root,'models',name+'.json'),model=JSON.parse(fs.readFileSync(file,'utf8')),html=buildReaderDocument(model);
    fs.writeFileSync(path.join(directory,model.id+'.html'),html);console.log('Built reader: '+model.id+' ('+Buffer.byteLength(html)+' bytes)');
  }
}
