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

因此从本提交归档复现时，用的是 HEAD 版语义层。**能复现的是读数，不是交付字节。**

实测（`fe3907c` 归档建出 vs 工作树交付，按字节）：

| 案例 | 归档建出 | 交付 | 差值 | 交付页含 span |
|---|---|---|---|---|
| aliyun / github / gov-uk-ni / learn-microsoft / stripe-docs | 同左 | 同左 | **0** | 否 |
| gov-uk-register / sspai / stripe / huawei | 见各案 | +3507 | **3507** | 是 |

**两代划分**：交付页含那层 span 源码的是五例（huawei / linear / sspai / stripe / gov-uk-register），
不含的是五例（aliyun / github / gov-uk-ni / learn-microsoft / stripe-docs）。
对含的四例，「从归档重建 = 交付字节」**不成立**，差的 3507 字节就是那层源码被内联进页面的总量——
四例增量完全一致，因为用的是同一份语义层。对不含的五例，建出的字节与交付**逐字节相同**。

**这套能力没有任何案例依赖**：十个案例的模型里 `span` 类型属性命中数全为 0，所以它在 HEAD 上缺失
既不阻碍读数复现，也不改变任何一个判定。

## 七、本提交已知的缺口

`linear-app-home/build-model.mjs` 需要 `benchmarks/reference/legacy/models/linear-app/home.json`
（旧版模型存档，7660 字节），而 `benchmarks/reference/` 整个目录**不在本提交里**。
后果：在归档里 `linear-app-home` 的 build 会以 `ENOENT` 失败，**该案例的读数本提交复现不了**。
其余九个案例不受影响。补入这 41 个文件（1,309,084 字节）需单独一次提交。
