# 空间预约：区间、隐私与时间精度

运行 `node semantic/experiments/reservations/server.mjs`，打开 [4178](http://127.0.0.1:4178)。也可按 [统一入口](../../README.md)启动三个业务。

[业务规则](POLICY.md)先区分使用承诺、半开占用区间和隐私边界。领域实现只提供后端状态／规则与模型，网页、输入、活动编排、HTTP 和存储均复用。

首次迁移在冻结引擎上通过，保存在 `evidence/v05-transfer/`。目检随后促成了通用时间可读性修正；当前回归指纹在 `evidence/engine-baseline.json` 与 `evidence/browser-report.json`。不把后续改动隐去并宣称整个开发过程零前端修改。

0.8 在[政策](POLICY.md)先登记人数与通行需求，使用数值、单位、布尔事实和类型化常量表达资格。新增共享类型测试覆盖前后端同一规则、未知与否、错误 JSON 类型、旧记录不补造答案。64 个浏览器场景、12 个任务／负控检查还覆盖实际输入、动态候选、私有要求、精确时间及 DOM 含义；总证据见 [current.json](../../evidence/current.json)。

日历标准为时间区间提供依据，不意味着本例实现了完整 iCalendar 或真实场地接入。这仍是开发用参考业务，不是统计留出集。
