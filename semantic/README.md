# AutoFE 0.8：业务语义与通用前端

作者声明对象、事实、任务、关系、输入条件和动作结果；同一引擎组织当前事项、呈现资料并完成服务端交易。业务模型中没有表格、banner、弹窗、无限滚动、组件或布局参数。运行时不调用 AI，没有 npm 依赖。

0.8 是已验证的本地原型，整个项目目标仍在推进。[总目标与交付判据](../docs/project-goal.md)是方向入口；[当前状态](../docs/current-state.md)与[真实网站对标](../benchmarks/README.md)说明尚未完成的工作；[业务／页面边界](BOUNDARY.md)是语言准入规则。源码正在试验读取语言 0.5，尚未替换已部署资源包；日常源码验证使用 `node semantic/verify.mjs --check-only`，不把实验源码重新标成 0.8 发布。

## 直接运行

仓库根目录，Node 24+：

```sh
node semantic/demo.mjs
```

同一份前端、同一 HTTP 宿主和持久化机制，接入三种业务：

| 本地入口 | 完成什么 | 检验什么差异 |
|---|---|---|
| [设备借用 · 4176](http://127.0.0.1:4176) | 申请、审批、借出、归还 | 审核与库存分开，当前持有优先 |
| [异步报修 · 4177](http://127.0.0.1:4177) | 分派、转交、解决、确认或重开 | 两种对象引用、换人条件、多方确认、历史方案 |
| [空间预约 · 4178](http://127.0.0.1:4178) | 预约、冲突拒绝、取消、释放时段 | 精确时间、区间占用、公开占用与私人用途分开 |
| [普通阅读页 · 4179](http://127.0.0.1:4179/readers/reflow-story.html) | 理解要求、理由和例外 | 理解任务直接指向陈述，限定附在对应内容旁 |

前三行在源码态直接可用。**第四行 4179 需要先跑过 `node semantic/verify.mjs`**（该步打包候选、在真实 HTTP／CSP 下核查它，通过之后才把 `dist/runtime/current.json` 指向它），否则 `demo.mjs` 跳过实验台、4179 连不上；这不是崩溃，是源码态本来就没有资源包可服务。打包成功但包级核查没通过时，指针不动，4179 继续服务上一个通过核查的包。

演示身份由服务端提供；换身份会清除私人输入草稿。未获批结果可收起、刷新后仍保持，并可恢复；原决定和历史不变，决定内容改变后会重新出现。布局沿用已接受的当前事项工作台。

如果某个旧服务已在运行，先在它的终端按 Ctrl+C，再启动合集，或单独启动另外的例子：

```sh
node semantic/workflow/server.mjs
node semantic/experiments/support/server.mjs
node semantic/experiments/reservations/server.mjs
```

合集支持 `--port-base 4276`，单独服务支持 `--port`。默认借用数据沿用 `workflow/.data/state.json`；报修沿用 `experiments/support/.data/state.json`；预约在 `workflow/.data/room-reservations/state.json`。停止、重启不清空记录；损坏、错域或已有写入者会明确失败。仅监听本机，无外部部署。

合集默认服务已验证的不可变资源包，后续源码编辑不会改变正在查看的页面；`--source` 用于本地开发。验证和打包后重启合集切换版本。当前三份状态文件在本次切换前后哈希一致。

另有[真实来源读取实验台](http://127.0.0.1:4179)，包含四种独立来源、五份模型；新增[观测快照解读](http://127.0.0.1:4179/readers/quake-snapshot-story.html)把陈述、实际观测资料与适用范围组合起来。它复用 USGS 来源，不算新增独立数据。也可离线打开 [dist/index.html](dist/index.html)。

普通阅读产物在 `dist/readers/`，无需实验台控件，初始正文在禁用 JavaScript 时仍可读。它和实验台消费同一份模型及投影，没有另写一份业务页面。

实验源码另提供同一运行协议下的动态阅读宿主，已能传输有内容身份的原始图片，适用于已有 0.5 读取模型：

```sh
node semantic/serve-reader.mjs --model benchmarks/cases/sspai-com-post-102392/model.json --artifacts benchmarks/artifacts --port 4192
```

服务端按当前身份的可读模型授权素材，浏览器核对字节并实际解码；图片缺失不会被静默接受。它与离线页面共用投影和本地查询编辑，可同时按不同属性的关键词、布尔与数值条件查找当前资料，未增加文章或商品页面类型。动态入口仍需 JavaScript，也不承载责任／请求工作台；详见[接入边界](workflow/ADAPTER.md)。这是源码实验入口，不切换已部署的 0.8 资源包。

## 接入你的领域

业务适配器提供状态检查、按身份可读快照、语义模型和服务端动作；通用宿主不解释领域角色、状态或命令 ID。[完整端口约定](workflow/ADAPTER.md)；三个实例的 `domain.mjs` 是可运行参考。

```js
import {createApp} from './semantic/workflow/server.mjs';
import {myDomain} from './my-domain.mjs';
const app = await createApp({domain: myDomain, directory: './my-data', port: 4180});
console.log(app.origin);
```

新类型采用读取模型 `knowledge.version: '0.4'`、运行封套 `version: '0.6'`，预约已使用；借用与报修仍使用 0.3／0.5。旧模型有实际兼容回归，既有数据没有重置。详细结构以 [core.mjs](core.mjs) 与 [contract.mjs](workflow/contract.mjs) 为准，未知键明确拒绝。

`understand` 可直接指向有来源的陈述，结构化集合可通过已有关系提供依据，限定可附到陈述、集合或当前任务。证据仍保留实际记录、类型、单位、顺序和来源，不转写成不可核对的摘要。只收集传入的必要上下文；其他任务的定义不冒充已完成的结果。参见[混合证据实验](experiments/mixed-evidence/README.md)。

对象身份是集合范围内的不透明字符串，保留斜线、引号和原始编号；引用携带目标集合，名称来自按身份可读的快照。重名候选补充身份区分，查名词典不自动变成导航任务。业务条件是闭式、类型检查的谓词，例如：

```js
{
  id: 'different-owner', field: 'engineer',
  message: '新的处理人必须与当前不同。',
  predicate: {
    op: 'ne', left: {input: 'engineer'},
    right: {input: 'ticket', property: 'assignee'}
  }
}
```

浏览器与服务端共用求值器。候选项如何提示、禁用属于表现决策；条件中没有“下拉框”。完整提交时条件必须为 true；缺事实、缺输入不能冒充通过。权限、并发库存／时段冲突、状态转换仍由服务端最终决定。

数值输入声明 `min`、`max`、`integer` 及可选 `unit`，布尔输入声明必答与否；JSON 提交保留实际数字和布尔，不接受字符串强转。常量操作数形如 `{literal:{type:'boolean',value:false}}`，与输入／引用属性同样检查类型与单位。“必答”允许回答否，`null` 与缺答保持未知。预约的容量及通行规则使用这些通用构造，旧记录未采集的要求不会补造。

期限分别表达 `{date: '2026-11-12', timeZone: 'Asia/Shanghai'}` 或 `{instant: '2026-11-12T15:30:00+08:00'}`；不截断精度。日期时间输入提供原生控件与明确 UTC 时差；切换时差保持同一瞬间，不猜测夏令时重复时间。界面倒计时基于最近一次服务端模型获取时刻，刷新可更新，并非实时推送。

## 复用内核与其他输出

```js
import {compile, validateModel, validateInputs, renderText} from './semantic/index.mjs';
const plan = compile(model.knowledge, 'inspect-tickets');
const markdown = renderText(plan, 'markdown');
```

同一读取计划支持 HTML 对照／逐项阅读、纯文本和 Markdown。文本导出保留对象归属、名称与引用身份、时间原值、单位、上下文、范围和来源，不把阅读输出冒充可执行交易终端。

```sh
node semantic/export.mjs semantic/models/bank-holidays.json understand-holidays markdown
node semantic/build-reader.mjs semantic/models/reflow-story.json
```

任务 ID 以相应模型 `tasks[].id` 为准；CLI 也接受保存的运行模型或 `/api/model` JSON 响应。

## 一次验证

```sh
node semantic/verify.mjs
```

先重建离线产物（`dist/index.html`），再运行语义／协议／领域测试，然后重建阅读产物、顺序验证 **12 组**实际浏览器体验，再打包并核查真实 HTTP／CSP 下的交付。本步是唯一会写 `dist/runtime/current.json` 的地方（`build-release.mjs --publish`，它要求候选自己的包级核查报告属于本轮且通过；`--prepare` 只写 `dist/runtime/candidate.json`），也就是唯一让 `demo.mjs` 起 4179 实验台的步骤；删掉 `semantic/dist` 的树从这一步从零重建，本机实测 **68 秒（空闲）/ 101 秒（有负载）**，差别在浏览器启动与机器负载、不在代码。默认使用 Windows Edge，其他环境设置 `AUTOFE_CHROME_PATH`；始终禁用 GPU，缺浏览器明确失败。本轮不起浏览器时设 `AUTOFE_SKIP_BROWSER=1`：12 组浏览器检查整段跳过并打印「this is not a pass」，`current.json` 的 `browserReports` 留空并写明原因；不设该变量则照常起浏览器，起不来就是失败，不会写成 skip。浏览器和存储使用隔离临时数据，不写入上述演示记录。

[当前验收记录](evidence/current.json)绑定源码指纹、TAP、离线构建和浏览器报告；[工单旧缺口比较](experiments/support/evidence/findings.json)保留失败与修复的区别。v0.4 原字节基线在 `compat/v04/`；预约的首次无前端修改迁移在 `experiments/reservations/evidence/v05-transfer/`，之后通用时间可读性修正单独复测。

## 已知边界

样例证明了当前这些任务，不证明所有网站或业务都能表达。目的与说明是人审内容，不进行自然语言推理；闭式模型也不能阻止作者把 UI 意图伪装成领域词。样例均参与开发，不报告统计覆盖率。

当前没有真实组织认证、日历系统接入、分布式存储、自动工作流调度或实时推送；不支持富媒体叙事、任意逻辑与任意计算。输入支持文本、数值、布尔、日期、时刻与对象引用；没有任意列表或嵌套对象输入。时间采用明确的受限标准配置，不接收闰秒、未知时差和毫秒以上精度。新需求应先说明真实业务损失，再决定组合、外围接入还是语言扩展，不新增页面专用分支。

旧 m1 与[旧语法审计](LEGACY-AUDIT.md)保留供比较；40 页截图修补不再是当前目标。
