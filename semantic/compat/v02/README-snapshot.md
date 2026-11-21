# AutoFE 语义实验台

> **当前已推进到 v0.4**：[当前事项工作台](workflow/README.md)保留服务端业务闭环，并按当前身份的责任、请求与结果组织体验。以下是仍可离线使用、且内核已冻结的 v0.2 读取切片；当前证据见 [v0.4 验证](workflow/evidence/RESULTS.md)。

> **最新引擎工作**：[异步工单迁移](experiments/support/README.md)在不改前端和 v0.4 契约的条件下复用宿主、协议与持久化。动态投影通过，分钟级期限、跨输入条件和整页文案中立性仍有限制，详见[迁移证据](experiments/support/evidence/RESULTS.md)。

当前入口：[离线实验台](dist/index.html)。下载/在本机浏览器打开即可；所有代码、模型和样式已内嵌，无 CDN、无后端、无自动联网、无 npm 安装。不是部署版本。

## 这轮交付了什么

- [边界与理论依据](BOUNDARY.md)：六项准入、业务/任务/传达/表现分层、例外与验收。
- [94 项旧语法表面审计](LEGACY-AUDIT.md)：保留、重定契约、移出、拆解等迁移候选；机器版本 `legacy-audit.json`。未删除旧引擎。
- [纯语义内核](core.mjs)：闭式结构、领域内属性定义、引用/身份/类型校验、任务依赖检查、查询与语义义务。不导入 DOM、文件系统、布局或网络。
- [表现层](projection.mjs)：同一语义计划可选择对照表或逐项阅读。实际 DOM 检查记录/属性归属、文本、值、顺序、字段标签/单位和来源链接。
- 三个真实案例：[费率](models/ni-rates.json)、[事件告知](models/bank-holidays.json)、[有序事件](models/earthquake-events.json)。范围和来源哈希在各模型内；原始来源在 `sources/`。

先切换案例和视图，再尝试“交换两条记录的一个值”“移除适用上下文”。模型编辑器允许尝试新领域属性，也会拒绝 `layout` 之类的输入。所有反例在副本上执行。

## 重建与验证

在仓库根目录执行（Node 24+；重建 NI 模型额外需要 Python 3 标准库）：

```sh
node semantic/build-models.mjs
node semantic/audit-legacy.mjs
node --test semantic/test.mjs
node semantic/build-demo.mjs
node semantic/browser-check.mjs
```

重建仅使用冻结文件，不重新抓取网络。浏览器检查默认使用本地 Windows Edge；其他环境设 `AUTOFE_CHROME_PATH` 为已安装 Chromium 的路径。浏览器始终 `--headless --disable-gpu`；缺失浏览器明确失败，不降级报通过。

`evidence/browser-report.json` 把实际 24 个宽度/案例/策略场景和交互负控绑定到离线 HTML 的 SHA-256。`dist/build.json` 是构建指纹。截图是选定状态的目检辅助，不声称逐一目检全部组合。

## 表达与证据的边界

此候选不是完整业务语言。只实现读取、查找、对照、理解类任务。`requires` 仅检查依赖，不执行工作流；自然语言目的不参与自动推理。业务命令、授权、后端规则、状态转换、交易与持久化均未交付。

NI 从保存的官方 HTML 直接抽取两表（32 条记录），与旧模型单独核对全部单元；只迁移费率和年度范围，不宣称完整指南迁移或提供计算工具。假日只覆盖 England/Wales 2026 年的 title/date/notes；USGS 保留单次响应全部 42 个事件的四项属性，是冻结快照。空注记保持空文本，未知数值可表示为 null，二者不等价。源范围是模型承诺，不由内核自动核实；来源对齐由额外测试负责。

语义准入需要人的判断。一个人仍能把 UI 指令写进目的或伪装成领域字段；闭式结构不能证明语义诚实。两个投影一致也可能共同出错，故保留来源对齐、负控及实际 DOM 检查。元数据块用于审查 schema/范围等声明，不能独立证明这些声明的现实真实性。

## 下一项值得做的实验

冻结此版本，另选一个未参与设计的有状态业务任务，先写任务义务和领域事实，再尝试输入→后端规则→模型更新闭环。记录表达缺口和新增引擎代码；不要先调完规则再把案例称为 hold-out。当前三个案例全部是开发集。
