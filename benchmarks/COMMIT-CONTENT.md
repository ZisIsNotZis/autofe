# 这次提交里有什么、没什么

本文件描述提交 `fe3907c`（`benchmarks: first reproducibility set`）实际采用的规则。
它只是描述，不重排任何已提交文件。

## 一、入库：手写源与构建必需输入

构建或检查一个案例所必需、且不能由工具从别的东西生成的东西。
例：`benchmarks/cases/linear-app-home/build-model.mjs` 与 `source-oracle.json`。

## 二、入库：不可再生观测

**判据不是「有没有生成脚本」，而是「能不能在不依赖外部页面当前状态的前提下再生成」。**
`capture-demonstration.mjs` 与 `inspect-feature-detail.mjs` 都必须先 `Page.navigate` 到
`https://linear.app/` 才能产出那些文件；源页一变，同样的字节就再也拿不到。
例：`benchmarks/cases/linear-app-home/demonstration-dom-*.html`（6 份）与
`feature-detail-*.html`（3 份），以及 `benchmarks/captures/**/source-390.png`、`source-1440.png`。

## 三、不入库：有重建路径的生成物

能用本仓库里的源重新生成的东西，提交它们只会制造「库里的字节与实际构建不一致」的风险。
例：`model.json`、`prototype.html`、`progress.json`、`prototype-checks.json`。
（它们仍在工作树里，作为当前交付物存在，只是不进版本控制。）

## 四、不入库：无引用的探针临时件

调查过程中写过、没有脚本读、也不构成证据的一次性文件。
例：`benchmarks/cases/stripe-docs-payments/.probe-hrefs.py` 这类点前缀探针。

## 五、为什么 stripe 的两份 `prototype-checks.json` 也不入

它们的 `checkScriptSHA256` 与当前脚本字节相等，但那**不是**产生该读数时的脚本 —— 那份脚本的原始字节已不可恢复（全仓无 `28046` 字节的副本）。一个「绑定已断」的读数进库，会被后来的人当成「这个脚本产出过这个结论」。它们有重建路径，不入。

## 六、两层与两代：读数可复现，交付字节另属一层

`semantic/` 下 19 个文件是提交前就存在的在途改动，**不在**这次提交里。它不是文案调整，而是
一项**未被验收的新能力**（`span` 类型：`validSpan`、`SPAN_QUERY_OPERATORS=['contains']`、
`data-span-from/to/open` 渲染、`queryContains` 与 `spanOpen` 两个标签）。

在 `cffc065` 之前，从归档复现时用的是 HEAD 版语义层，而交付页是用工作树那层烘的，
所以**当时能复现的只是读数，不是交付字节**。当时的实测（`fe3907c` 归档 vs 工作树交付，按字节）：

| 案例 | 归档建出 | 交付 | 差值 | 交付页含 span |
|---|---|---|---|---|
| aliyun / github / gov-uk-ni / learn-microsoft / stripe-docs | 同左 | 同左 | **0** | 否 |
| gov-uk-register / sspai / stripe / huawei | 见各案 | +3507 | **3507** | 是 |

**两代划分**：交付页含那层 span 源码的是五例（huawei / linear / sspai / stripe / gov-uk-register），
不含的是五例（aliyun / github / gov-uk-ni / learn-microsoft / stripe-docs）。
**这个 3507 是历史值，不是当前状态。** `cffc065` 把那层源码提交后，含 span 的五例
（gov-uk-register / sspai / stripe / huawei / linear）重建已与交付**逐字节相同**（第九节实测）。
不含的五例本来差异就是 0。

**能力边界（与字节无关，两件事分开）**：十个案例的模型里 `span` 类型属性命中数全为 0，
所以这层是「代码在、无人使用」——它不改变任何判定，也不构成产品主张成立。

## 七、重建必需的冻结历史输入（`benchmarks/reference/`）

`benchmarks/reference/` 41 个文件、1,309,084 字节，是旧版（v0.4 时代）模型的冻结存档，
**不是本仓库的手写源**：产出那些字节的上游已经不存在，所以它不可再生。
它被多处读：`cases/linear-app-home/build-model.mjs`（整份模型建在它之上）、
已在库的 `benchmarks/recover-legacy.mjs:46,51`，以及 `inventory.json` / `browser-source-status.json`
里成串的 `registeredReference` 指针。缺了它，干净检出任的 linear 无法构建、
`recover-legacy.mjs` 也无法运行。

同类还有各案例的观测记录（如 `linear-app-home/artifacts.json`）：它们带 witness 哈希、
捕获时间与检查备注，是捕获当时的产物，构建器读它们。

## 八、怎么自己问「干净检出缺什么输入」

```
node benchmarks/check-inputs.mjs [--root <dir>]
```

它扫已提交文件里指向仓库内相对路径的引用（案例脚本、共享脚本、索引 JSON），逐个 stat，
报缺失清单。实测两向：带 `benchmarks/reference/` 的树 **exit 0 / 223 引用 / 0 缺失**；
把该目录移走后 **exit 1 / 84 条缺失**逐条列出。
扫描到 0 个文件时它不会报绿——那说明它看错了地方。

## 九、归档复现的当前结果（逐字节）

`cffc065` 的归档里，`check-inputs.mjs` 绿（30 文件 / 223 引用 / **0 缺失**），
五个含 span 分支的案例全部 build exit 0，且**重建的 `prototype.html` 与交付逐字节相同**：

| 案例 | size | sha16 | 相等 |
|---|---|---|---|
| gov-uk-register-birth-abroad | 129600 | `0ee85582af621744` | **是** |
| sspai-com-post-102392 | 542482 | `53f6115ec14d308b` | **是** |
| stripe-com-pricing | 181657 | `fdffd5da2b9925ab` | **是** |
| huawei-cn-consumer-phones | 37263790 | `3db55bf471e612e1` | **是** |
| linear-app-home | 4933927 | `8e9e928a5788f235` | **是** |

`linear-app-home` 的读数：check exit 0，14 checks / 16 scenarios / wp:true / unverified 0。

**所以交付字节可从干净检出重建，不是「差 3507 已解释」——差的那些已经归零。**
