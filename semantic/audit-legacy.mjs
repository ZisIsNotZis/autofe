import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {RESERVED,VOCAB,SCOPE_VALUES,SUBJECT_VALUES,COMPOSITES} from '../m1/model-lib.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const choices={
  semantic:{decision:'保留语义，重定契约',reason:'对应事实或领域关系；不得顺带规定组件与布局。',test:'改变表现仍能按对象身份验证同一事实/关系。'},
  task:{decision:'重新定义任务语义',reason:'需要明确参与者、对象与结果，不能以点击或视觉状态代替。',test:'不依赖控件名称描述目的、输入输出及成功条件。'},
  domain:{decision:'移入领域 schema',reason:'名称和类型由业务声明；新增业务字段不修改引擎共享词表。',test:'新增一个领域字段，仅修改领域模型仍能校验与投影。'},
  content:{decision:'作为内容角色审查',reason:'可能有独立编辑含义，也可能只是为了字号层级拆字段；不能自动当基础原语。',test:'有独立内容依据和删除损失，不能以当前 DOM 标签当依据。'},
  presentation:{decision:'移出业务输入',reason:'选择的是交互/布局手段，没有独立的业务结果。',test:'更换布局或控件，领域事实与任务义务保持不变。'},
  composition:{decision:'拆解后保留组合',reason:'复用价值不等于语义不可分；分离事实/任务/条件与实现。',test:'列出规范组成与独立义务，多种表现均能履行。'},
};
const override={
  _intent:['task','自由文本可保留为目的解释，但不能宣称引擎已理解它；任务对象与义务需结构化。'],
  _primary:['task','主任务、论证中心和视觉强调必须分开；路径不应自动成为主视觉。'],
  _key:['semantic','业务身份稳定且跨投影一致；不把树地址当身份。'],
  _when:['semantic','资格/适用条件可保留；折叠与可见性偏好不属于业务条件。'],
  _action:['task','业务命令需输入、前置条件、结果和失败；不能只声明一个按钮动词。'],
  _rel:['semantic','关系必须有定义；并排/同高/横滚不是关系。'],
  _lines:['composition','拆开传达依赖、业务顺序与作者展示顺序；不能由数组自动推断章节形态。'],
  _items:['semantic','对象集合可以保留；实例数和字段数不能改变其业务身份与关系。'],
  _expose:['task','拆开业务输入、查询状态、服务端认证事实；认证不能由客户端输入自行成立。'],
  _fields:['domain','领域属性应在模型所属 schema 声明，不把收入区间等业务数据固化在引擎词表。'],
  _empty:['semantic','无记录、无匹配、未授权、未加载和来源不完整不是同一种状态。'],
  _composite:['composition','具名组合不是新公理；当前 registry 还混入控件暗示。'],
  _default:['semantic','事实默认值与输入示例/水印必须分开。'],
  _scope:['task','页面角色不是完整业务任务；form→authentication 的现有映射是反例。'],
  _subject:['domain','主体领域类型不能直接决定整页构图。'],
  table:['presentation','业务只保留记录/属性及查找对照任务；行列与滚动由表现策略选择。'],
  paginator:['presentation','集合覆盖、继续获取能力与 UI 分开；cursor 属协议。'],
  login:['composition','身份认证能力、凭据、服务端结果与输入界面分开。'],
  form:['composition','收集哪些输入、为完成什么命令、有哪些约束；不声明字段排列。'],
  search:['composition','查询对象、条件、结果及来源完整性；不声明搜索框。'],
};
export function legacySurface(){
  return [
    ...[...RESERVED].map(name=>({group:'reserved',name})),
    ...Object.entries(VOCAB.roles).flatMap(([group,names])=>names.map(name=>({group:'role:'+group,name}))),
    ...VOCAB.verbs.map(name=>({group:'verb',name})),
    ...[...new Set([...VOCAB.valueTypes,'video','icon','list'])].map(name=>({group:'value-type',name})),
    ...SCOPE_VALUES.map(name=>({group:'scope',name})),...SUBJECT_VALUES.map(name=>({group:'subject',name})),
    ...Object.keys(COMPOSITES.composites).map(name=>({group:'composite',name})),
    ...['compare','order','level'].map(name=>({group:'relation',name})),
    ...['sequence','time','rank','stream','none'].map(name=>({group:'order',name})),
    ...['header/footer child names','one action per element','global domain field dictionary'].map(name=>({group:'convention',name})),
  ];
}
export function auditLegacy(){
  return legacySurface().map(({group,name})=>{
    let category=group==='verb'?'task':group==='scope'?'task':group==='subject'?'domain':group==='composite'?'composition':group.startsWith('role:identity')||group.startsWith('role:description')?'content':'semantic';
    let reason;
    if(group==='reserved'||group==='composite') {const o=override[name];if(o)[category,reason]=o;}
    if(group==='relation'&&name==='level'){category='presentation';reason='目前按 level 做降级/强调；必须分开风险、任务重要性与论证中心性。';}
    if(group==='relation'&&name==='compare'){category='task';reason='保留对照任务；禁止捆绑“实体作列、属性作行、窄屏横滚”。';}
    if(group==='order'){reason='说明顺序的业务依据；不能从 sequence/rank/stream 推导唯一组件。';}
    if(name==='icon'){category='presentation';reason='界面图标选择归表现；若图像本身为业务对象，应作为有身份的内容资产。';}
    if(group==='value-type'&&name==='time')reason='词表声明 time，但当前 model-lib VALUE_SHAPE 无 time：需统一契约，不据名称认定已实现。';
    if(group==='convention'){
      category=name==='global domain field dictionary'?'domain':name==='one action per element'?'composition':'presentation';
      reason=name==='one action per element'?'是当前编码限制，不是业务公理；同一实体可参与多个命令，不应制造伪业务子实体来迁就按钮。':name==='header/footer child names'?'regionOf 根据命名键决定位置，构成隐式表现通道；名字开放不代表语义独立。':undefined;
    }
    return {id:group+'/'+name,group,name,category,...choices[category],...(reason?{reason}:{})};
  });
}
const rows=auditLegacy();
fs.writeFileSync(path.join(root,'legacy-audit.json'),JSON.stringify(rows,null,2)+'\n');
fs.writeFileSync(path.join(root,'LEGACY-AUDIT.md'),'# m1 → 语义边界逐项审计\n\n生成命令：`node semantic/audit-legacy.mjs`。覆盖当前 reserved、roles、通用 verbs、value types、scope/subject、composites、relations、order 和三项隐式约定；不声称审计了每个 CSS 分支或全部领域动词。所有结论是迁移决策候选，未修改 m1。\n\n| 项目 | 决策 | 理由 | 验收 |\n|---|---|---|---|\n'+rows.map(r=>`| ${r.id} | ${r.decision} | ${r.reason} | ${r.test} |`).join('\n')+'\n');
console.log('Audited '+rows.length+' legacy surface entries');
