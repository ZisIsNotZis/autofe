import fs from 'node:fs';
import {validate as validateV06} from '../../compat/v06/core.mjs';
const root=new URL('../../',import.meta.url),model=JSON.parse(fs.readFileSync(new URL('models/earthquake-events.json',root),'utf8'));
model.version='0.3';model.id='quake-snapshot-story';model.label='这份地震快照告诉我们什么';model.description='先确认这份观测的范围，再查看支持说明的具体事件；区分来源收录与全球总体。';
const count=model.collections[0].records.length;
model.statements[0].label='来源的收录范围';
model.statements.push(
  {id:'snapshot-claim',label:'本次响应的收录',text:'本次冻结的 USGS 响应收录 '+count+' 条事件。下列观测记录是这项说明的依据。',source:'usgs-feed'},
  {id:'snapshot-limits',label:'快照结论的边界',text:'这是一份特定来源和筛选范围的历史快照；收录条目不等于全球所有地震，也不代表此刻的实时状态。',source:'usgs-feed'},
  {id:'interpretation-scope',label:'这次理解任务的范围',text:'这里核对的是来源收录、时间顺序与具体观测；不从这些条目推断灾害风险。',source:'usgs-feed'},
);
model.relations.push(
  {id:'observations-support-claim',type:'supports',from:'quake-events',to:'snapshot-claim'},
  {id:'limits-qualify-claim',type:'qualifies',from:'snapshot-limits',to:'snapshot-claim'},
  {id:'scope-qualifies-task',type:'qualifies',from:'interpretation-scope',to:'understand-snapshot'},
);
model.tasks.unshift({id:'understand-snapshot',purpose:'理解收录依据与快照的边界',verb:'understand',subject:'snapshot-claim',fields:[],context:[],requires:[]});
const path=new URL('experiments/mixed-evidence/evidence/',root);fs.mkdirSync(path,{recursive:true});
const baseline=new URL('initial-validation.json',path);if(!fs.existsSync(baseline))fs.writeFileSync(baseline,JSON.stringify({baseline:'0.6',validation:validateV06(model)},null,2)+'\n');
fs.writeFileSync(new URL('models/quake-snapshot-story.json',root),JSON.stringify(model,null,2)+'\n');console.log(JSON.stringify({model:model.id,baselineAccepted:validateV06(model).ok,records:count}));
