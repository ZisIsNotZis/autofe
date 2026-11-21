# 当前状态与下一步（2026-11-13）

**整体目标 active，尚未完成。** 0.8 是可运行原型；此前仅凭内核开发案例就宣布整个项目完成的判断已撤回。[目标与八项完成判据](project-goal.md)是唯一目标入口，[交付判断更正](delivery-assessment.md)保留原因。完整阶段记录移入[历史](history-current-state-2026-11-13.md)，不再把历史结果与当前待办混排。

## 已有能力与当前证据

业务语言表达事实、稳定身份、引用、陈述／依据／限定、任务、条件、动作与结果；模型中没有表格、横幅、组件、位置或滚动。当前源码试验读取 0.5／运行封套 0.6，通用投影与前端不按站点、角色或命令名称分支。准入理由和边界见 [BOUNDARY.md](../semantic/BOUNDARY.md)。

最新完整源码复核为 **272 项测试、12 组浏览器检查**：[current.json](../semantic/evidence/current.json)绑定日志、源码与报告。**这个数有两档，读的时候必须分清哪档：**

- **release 档（不设任何变量、真起浏览器）**：2026-11-20 在删掉 `semantic/dist` 的干净副本上跑 `node semantic/verify.mjs`，读数是 **272 通过 / 0 失败 / 0 skip**，12 组浏览器逐组真跑、`browserReports` 12 条齐全、`releaseEligible=true`，末行 `Current bounded release checks passed.`；耗时 68 秒（空闲）/ 101 秒（机器有负载）。**这是唯一能证明浏览器检查通过的一档。**
- **source-checks 档（`AUTOFE_SKIP_BROWSER=1`）**：270 通过 / 0 失败 / 2 个浏览器测试 skip，12 组浏览器整段未跑、`browserReports` 为空并写明原因——**不是全绿**。工作区当前 `semantic/evidence/current.json` 记录的是这一档（`mode=source-checks`、`at=2026-11-20T08:01:45Z`），所以它的 `releaseEligible=false`，`build-release.mjs` 会拒绝用它打包。

`node semantic/verify.mjs --check-only` 同样不跑浏览器、不打包，且不切换已部署的 0.8 不可变资源包；它不会把 `mode` 变成 `release`。测试通过证明所覆盖的能力，不等于网站或项目完成。

| 能力 | 当前证明与边界 |
|---|---|
| 多参与者事务 | 借用、报修、预约已有输入→后端权限／规则→持久化→更新模型闭环，包含身份、冲突、重试、失败和精确时间。演示身份不是正式认证。 |
| 普通阅读 | 同一模型支持理解、查找、对照和多种表现；事实归属、来源、未知值及可达内容有 DOM 正反例。离线页初始正文无需 JavaScript，动态入口仍需脚本。 |
| 内容素材 | 静态／动态共用内容身份与格式核验；动态素材按当前身份可读模型授权，浏览器再核对哈希、类型并实际解码。少数派与华为原模型直接接入，32 场景、6 项检查通过：[素材报告](../semantic/evidence/runtime-media/report.json)。 |
| 本地组合查询 | 两种入口共用 [reader-query.mjs](../semantic/reader-query.mjs)，不同属性条件求交，保留数值单位及布尔／未知区别。预算 ≤5000 对应来源 18 款，再限定 Pura 得到 2 款；14 项检查、16 个跨宽度／表现组合通过：[查询报告](../semantic/evidence/reader-query/report.json)。每属性仍限一个条件，不支持同字段区间或任选记录集合。 |
| 参数化外部检索 | 现有封套接通查询、来源顺位、不透明续取、私人上下文和准确重试。36氪已保存真实首批／下一批／明确空结果；当前公开源要求验证码，实时端到端未通过。显式回放可用，不静默替代实时或伪装空结果：[报告](../semantic/experiments/article-search/evidence/browser-report.json)、[业务约束](../semantic/experiments/article-search/POLICY.md)。 |

切换表现及同一上下文刷新保留本地查询，换任务／身份重置；编辑器明确只查当前已取得资料。存在外部检索等输入命令时，本地筛选默认可展开，收起仍显示启用条件及匹配数。责任／请求关系继续由已接受的工作台承载，两个入口尚非完全等价。

## 原优秀网站对标

原清单为 **40 份模型、19 个站点**，已按原 Git 对象恢复字节；旧模型不是独立事实基准。入口为 [benchmarks/README.md](../benchmarks/README.md)，原意图、URL 与身份见 [inventory.json](../benchmarks/inventory.json)。新 HTTP 诊断 32 项有响应、8 项失败；浏览器 36 项有双设备捕获、4 项失败。有响应或未触发自动警示均不证明主体、任务或体验完整。

五个开发案例已复核最新共享代码，**均尚未正式完成其业务范围的验收**：

| 案例 | 已覆盖的主要故事 | 当前记录 |
|---|---|---|
| Linear | 产品说明、功能归属、原始示例与外部注册／更新交接 | [义务与进展](../benchmarks/cases/linear-app-home/case.json) |
| Stripe | 产品费用、计费单位、地区／条件与下一步 | [义务与进展](../benchmarks/cases/stripe-com-pricing/case.json) |
| 少数派 | 两种图片适配方法、参数语法、原始效果与参考资料 | [义务与进展](../benchmarks/cases/sspai-com-post-102392/case.json) |
| 华为 | 54 款目录、预算／系列查询、5 款来源规格与产品交接 | [义务与进展](../benchmarks/cases/huawei-cn-consumer-phones/case.json) |
| GOV.UK | 本地登记义务、可选英国登记、费用／时间和官方申请／帮助 | [义务与进展](../benchmarks/cases/gov-uk-register-birth-abroad/case.json) |

对照工具保留原站与生成结果，五例十个场景、20 个截图组合，21 项工具检查通过。构建绑定来源、生成器、检查程序及图像身份；不把工具通过计作网站通过。运行 `node benchmarks/build-exhibit.mjs`、`node benchmarks/serve-exhibit.mjs`，本地入口 4189。

来源限制继续保留：36氪验证码；Bilibili 三页和淘宝的证书／连接问题；Airbnb 主体稀少、Grafana 入口变化、华为两个旧搜索地址 404。小米手机设备与宽布局视口分别记录。不得凭 `mi15` 文件名推断产品变化；其原意图本来就是净化器。GOV.UK 原策展本来就是办理说明，不能误称国家选择流程。详见 [来源诊断](../benchmarks/browser-source-status.json)。留出集已登记 6 项，尚未取内容，候选尚未冻结。

## 接下来的执行重点

**先完成已有案例的业务验收，再按真实缺口扩展引擎。** 负责人是当前 agent，不需要用户管理任务。下一步从 GOV.UK 登记说明开始：以原登记意图和当前公开正文为准，逐条核对完整故事、条件／归属、真正交接与跨设备体验，产出范围明确、绑定当前产物的验收判断。

修正记录方法：生成器中的 `remaining` 不是独立验收；其中仍有已被后续检查覆盖的事项，以及“外部服务继续办理”这样的刻意边界。不能把交接边界当成必须克隆外部服务的缺口，也不能据此提前判定通过。将这些记录与实际证据逐案对齐，避免只累计内核功能而始终没有完整案例。

后续仍需审计其余原清单、完整故事与专业体验；按原站实际对比任务决定任选对象、同字段区间等是否需要表达演化；统一阅读与责任工作台的必要能力。真实来源不可用的项目保留缺口，不绕验证码／TLS，也不换样本消除义务。候选成熟后才冻结并检查未参与开发的留出样本。

## 运行与保留

启动及接入见 [semantic/README.md](../semantic/README.md)、[ADAPTER.md](../semantic/workflow/ADAPTER.md)。源码演示：4191 为明确录制的文章检索，4192 为少数派动态阅读，4193 为华为目录及组合查询；它们与旧 0.8 演示及原数据分开。新只读会话位于 `.cache/publication-sessions/`，检索会话位于 `.cache/article-search-session-recorded/`。用户暂停本地 GPU 依赖工作的约束仍有效，所有浏览器显式 `--disable-gpu`，不安排 GPU 重试、预约或训练。

0.8 当前包身份仍为 `55324d1d9a48b952d63413ce3e2c7c036970f59648cf7df018ef10628311e5f0`；原借用、报修、预约三份状态及包指针的哈希持续核对，不重置或改写归档。重要真实失败保存在 `semantic/evidence/failures/`：身份入站竞态、数值未知混淆、动态素材原先拒绝，以及本轮 JSON 字面量吞掉 `__proto__` 属性的[可运行复现](../semantic/evidence/failures/inline-json-2026-11-13T11-35-14.270Z/reproduction.html)。当前离线阅读与实验台共用 JSON 数据嵌入修复，历史原件保持不变。

本次状态归档因未等待复制终态而误存新摘要，已从删除事件完整恢复原 27877 字节，并核对此前 74 行独立读取：[恢复证明](evidence/history-recovery-2026-11-13.json)。依赖操作必须先确认上一进程结束；归档先核对副本字节，再替换入口。该失误未修改业务数据、源码或验证产物。
