# 判据：sspai `post-102392` 的声明任务与独立判定

写定时间：2026-11-21 23:19:20（+08，本机；见下方注，这是原文写下的时刻，不是当前 mtime）。**先于任何交付页读数写下**，也先于入口脚本（23:27:25）与案例门禁（23:27:03）开写。本文件写定后若改动，改动必须注时点并说明是哪一版读数之前／之后的规则；规则本身按「什么算我错」写成，不许为凑绿放宽。

> 注时点的改动（订正时刻 2026-11-21 23:51 前后；本文件 mtime 记录的是这一次订正）：上面原写「写定时间：2026-11-22 01:4x」，与原文写下的时刻（23:19:20，即 #1367 提交前的 mtime）差约两个半小时，是**把时刻记错了**，不是文件被谁动过。规则正文一字未动；这个订正发生在两条声明句跑绿之后，只改「何时写下」，不改「判什么」与「什么算我错」。因此本文件的 mtime 现在晚于入口脚本与门禁的 mtime——先后关系以本注与 `git log`（`8034028`）为准，不以当前 mtime 为准：入口 23:27:25、门禁 23:27:03、提交 23:28:40 都晚于 23:19:20。

## 零、为什么这份判据存在

该案例此前的 `websitePassed` 是 `false`，原因是 `no declared task face`——**不是「判过没过」，是「没有可判的对象」**。一个不声明业务任务的案例永远不可能达到「真实业务任务被完成」这个目标。所以本单要先立一个**真声明任务**，再用独立于实现的方式判它。若从冻结源里确实提不出可判的业务任务，本单的结论就写成「提不出」并指名为什么，那同样改变「五个开发案例」这个说法。

## 一、被判的声明原文（`declared-tasks.json`，本单新建）

读者原话来自 `case.json` 的 `goal`：「理解文中工具的适用范围，在反色与替换两种方法中作选择，读懂实际语法和效果并能继续查阅文档。」

两条声明任务（正文与 `declared-tasks.json` 必须逐字一致）：

1. `id: find-parameter-by-adaptation-method`
   - purpose: `find the image parameters that belong to one adaptation method`
   - expects: `query field 适配方式 = '替换' -> exactly the parameters whose method is replacement, every returned row rendered as the 替换 reference, and each row's 原图示例 equal to that parameter's transcribed example`

2. `id: find-parameter-by-name`
   - purpose: `find one parameter by its literal name`
   - expects: `query field 参数 = 'darksrc' -> exactly the parameters named darksrc, and never the parameter named darksrcset`

第二条是为这个案例选的，理由是它和本目录上一单抓到的 `Payments`/`Managed Payments` 是**同一类缺陷形状**：一个参数名是另一个参数名的前缀（`darksrc` ⊂ `darksrcset`）。读者在「参数」字段里敲 `darksrc` 问的是「哪个参数叫 darksrc」，把 `darksrcset` 一起返回就是在回答另一个问题。区别在于：stripe 那一格发生在**引用字段**上（按产品名收窄 vs 查找），这里发生在**记录自己的文本字段**上，页面承诺的就是「查找」，不存在「筛选器语义」这一层争议——所以这一格可以判，判红就是缺陷，不需要上报。

## 二、判定规则

规则 1（任务 1 的 verdict）：

> 在交付页任务「查询语法参数」（`find-image-parameter`）里，把「适配方式」条件设为 `替换`，返回记录的集合必须**等于**冻结源里 `method === 'replacement'` 的全部参数（按记录 id 双向相等，写进本判据时源里是 2 条，但入口不许写死条数），每条返回记录的「适配方式」必须渲染成 `替换` 这一引用标签，且每条记录的「原图示例」必须**逐字等于**该参数在转写里的 `example`。

规则 2（任务 2 的 verdict）：

> 在同一任务里把「参数」条件设为 `darksrc`，返回记录的集合必须**等于**冻结源里 `name === 'darksrc'` 的全部参数（双向相等），并且返回集合里**不得出现** `name !== 'darksrc'` 的记录——`darksrcset` 出现在答案里就是判红。

规则 3（辅助，不单独构成 verdict）：声明任务 1 里每条记录的「原图示例」必须能被它的来源素材解释：该参数的 `sourceAsset` 在 `artifacts.json` 中存在、`visualInspection === 'inspected'`、其 `uri` 的 sha256 与 `sourceURI` 一致。**期望值只从这两份冻结文件算，不从 `model.json`、`build-model.mjs` 或 `semantic/core.mjs` 的任何函数算。**

## 三、什么算我错（先写，避免事后给读数找理由）

1. 我拿被测实现当期望：入口不得 import `semantic/core.mjs` 的匹配函数、不得 import `build-model.mjs`、不得读 `model.json` 或 `plan.records.length` 来定条数或定 id。只读 `transcriptions.json`（人工逐图目检转写，随案例入库）与 `artifacts.json`（原图身份）。
2. 我把「转写」当成「原文」：`transcriptions.json` 的记录是**人看图写下**的字面标记，源文 HTML 里没有代码块（`case.json` 的 scope 已写明没有 pre/code 元素）。因此本判据判的是「页面上的参数名字面与图片里写的一致」，不判「源文正文里有没有这句话」。若这条转写本身读错了图，那是上游案例的错，不是本入口能判的——所以规则 3 要求每条转写都能追到一张已目检的原图。
3. 我把查找当成等值筛选：读者控件自述是「条件同时适用，仅查找当前已取得的资料」（`semantic/ui-text.mjs` 的 `queryScope`），不是 SQL 等值。所以 `dark`、`par` 这类半词输入不判；规则 2 判的也不是「不许命中前缀」，而是「敲一个完整参数名时不许把另一个参数名一起答出来」。
4. 期望值不许写成常量：条数、id、示例字符串必须从冻结文件算出来，源变了入口跟着变（或明确报错），不许写死 2 条。
5. 不许为凑绿放宽条件；也不许把「读数红了」写成「不适合作为声明任务」——除非能指名冻结源里根本没有这个事实。

## 四、可红性（判据自己先证明能红）

入口必须有 `--red-arm`，用 `buildReaderDocument` 重烘一份**模型仍合法**、`verify().ok` 仍为真的页面，其中把 `darksrcset` 那条记录的 `name` 改成 `darksrc`（或把一条 `替换` 记录改挂到 `inversion`），然后判**那一页**：

- 红臂必须 exit 1；
- 红臂的理由必须指名是哪个参数、哪个字段（例如「多出一条属于 inversion 的记录」或「问 darksrc 却答出了 darksrcset」）。

绿臂（交付页）与红臂走**同一个入口**；只有在红臂确实红了之后，绿臂的绿才算证据。

## 五、边界（不判什么）

- 不判整站业务、原作者资料页、平台评论与支持作者；不判发布时间与许可声明的真实性（那是 `statements` 的事，已有 8 项门禁检查覆盖一部分）。
- 不判四幅图的内容是否与图注相符（人工目检已在 `artifacts.json` 里声明，本入口只判它声明的身份链，不重新判图）。
- 不判 `understand-adaptation` 这个理解型任务（它没有记录，按「没有 records 时任何记录级检查都判不到」的既有口径，它的绿是「无话可说」）。
- 不新增第三个候选冻结目录；不改已验九臂；不读 holdout；不 push。

## 六、判定结果的形态

- exit 0：两条声明句子都成立。
- exit 1：任一条不成立，输出指名记录与字段。
- exit 2：声明句子都成立，但推广到源里全部参数名／全部适配方式时出现了同一形状的问题（例如另一个参数名也是别人的前缀）。这一档只上报，不当判决——除非像规则 2 那样，声明本身就点名了这个查询。

读数与结论写进交付回铃，并与 `docs/current-state.md` 里那段「少数派没有声明任务面」的旧状态同步更正。
