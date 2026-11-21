import fs from 'node:fs';
import {validate} from '../../core.mjs';
import {validate as validateV05} from '../../compat/v05/core.mjs';
const root=new URL('../../',import.meta.url);
const source=(id,name,scope)=>{const meta=JSON.parse(fs.readFileSync(new URL('sources/'+name+'.meta.json',root),'utf8'));return {id,url:meta.url+(id==='wcag-norm'?'#reflow':''),sha256:meta.sha256,retrievedAt:meta.retrievedAt,artifact:'sources/'+name+'.html',scope};};
const model={version:'0.3',id:'reflow-story',label:'放大后仍然读得懂',description:'内容缩窄或放大时，要求如何适用？哪些部分可以例外，例外到哪里为止？',sources:[
  source('wcag-norm','wcag22-reflow-normative','W3C WCAG 2.2，2024-12-12 推荐版本，成功准则 1.4.10 与注记；本模型仅为节选转述。'),
  source('wcag-explanation','wcag22-reflow-understanding','W3C Understanding Reflow 的解释内容；它不是新增的规范要求。'),
],concepts:[],collections:[],statements:[
  {id:'reflow-rule',label:'重排要求',text:'内容应在不丢失信息或功能、无需双向滚动的情况下呈现：通常纵向滚动的内容对应 320 CSS 像素宽度；通常横向滚动的内容对应 256 CSS 像素高度。',source:'wcag-norm'},
  {id:'two-dimensional-exception',label:'二维布局例外',text:'例外只针对那些必须依靠二维布局才能使用或理解的内容部分。它不是“只要宽了就能例外”。',source:'wcag-norm'},
  {id:'table-scope',label:'表格例外的边界',text:'规范注记把数据表列为可能需要二维布局的例子，同时明确区分表格整体与单个单元格。不能据此让单元格内的正文无限横向延伸。',source:'wcag-norm'},
  {id:'local-exception',label:'例外仅限对应部分',text:'解释文档进一步澄清：某一部分符合例外，不会使同页其他不依赖二维布局的内容也获得豁免。',source:'wcag-explanation'},
  {id:'reading-burden',label:'重排为什么有用',text:'理由是放大后仍能顺畅阅读：如果每一行都要左右来回滚动，读者容易丢失位置，身体与认知负担也会增加。',source:'wcag-explanation'},
  {id:'source-status',label:'来源与转述范围',text:'这是依据 W3C 来源制作的中文节选转述，并非 W3C 官方翻译或对任意网站的合规认定。具体要求应回到原规范核对。',source:'wcag-explanation'},
],relations:[
  {id:'exception-limits-rule',type:'qualifies',from:'two-dimensional-exception',to:'reflow-rule'},
  {id:'table-limits-exception',type:'qualifies',from:'table-scope',to:'two-dimensional-exception'},
  {id:'local-limits-exception',type:'qualifies',from:'local-exception',to:'two-dimensional-exception'},
  {id:'rationale-explains-rule',type:'explains',from:'reading-burden',to:'reflow-rule'},
  {id:'status-limits-story',type:'qualifies',from:'source-status',to:'reflow-rule'},
],tasks:[{id:'understand-reflow',purpose:'理解要求、理由与例外的边界',verb:'understand',subject:'reflow-rule',fields:[],context:[],requires:[]}]};
fs.writeFileSync(new URL('models/reflow-story.json',root),JSON.stringify(model,null,2)+'\n');
const verdict=validate(model);fs.mkdirSync(new URL('experiments/discourse/evidence/',root),{recursive:true});
const initial=new URL('experiments/discourse/evidence/initial-validation.json',root);
if(!fs.existsSync(initial))fs.writeFileSync(initial,JSON.stringify({expectation:'0.5 cannot represent a direct statement understanding task without a fabricated collection',validation:validateV05(model)},null,2)+'\n');
fs.writeFileSync(new URL('experiments/discourse/evidence/current-validation.json',root),JSON.stringify(verdict,null,2)+'\n');
console.log(JSON.stringify({model:model.id,ok:verdict.ok,errors:verdict.errors}));
