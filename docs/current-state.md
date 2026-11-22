# 当前状态与下一步（2026-11-13）

**整体目标 active，尚未完成。** 0.8 是可运行原型；此前仅凭内核开发案例就宣布整个项目完成的判断已撤回。[目标与八项完成判据](project-goal.md)是唯一目标入口，[交付判断更正](delivery-assessment.md)保留原因。完整阶段记录移入[历史](history-current-state-2026-11-13.md)，不再把历史结果与当前待办混排。

## 2026-11-22 #1819：填完条件后，页面上有了一个把读者带到答案的真按钮（NI 页）

监签收口：**「一次到首条答案」已签；「两条答案同屏」不签。**

改前 `259855c261897417`（390×844，周薪 967 + 类别字母 A）：两条答案都在一屏之外，
首条费率格 **y=1374**（屏下 530px），**页面上 0 个把读者带到答案的控制**，状态行只说
`Showing 2 / 96 records`。改后 `a441996d5cdbe788`：状态行里多一个 **44px** 按钮
`↓ Go to the first answer`，**一次点击**后 scrollY=1002，雇员 A 的第 2 档标题 y=21、**费率格 y=402（屏内）**；
雇主那条的**标题** y=484（屏内）、**费率格 y=865（屏下 21px）**。按钮在答案进屏后 50ms 内自动隐藏；
`verify()` 为 true；空结果时按钮不出现且不留空行。

**判据**（`.scratch/1819/accept-answer-reach.mjs`，同入口跑两臂）：一次点击后，第一条答案的
标题**与它自己的费率格**都必须在 844px 内。改前臂（真改前字节）**FAIL**：
`the page offers no control that takes the reader to the answer; reaching it costs 1 screen(s) of guessing`。

**代价，不洗**：`first-screen-gate` 上 NI 三任务的「第一个字段值」从 1031px 增到 **1060px（+29）**，
原因是按钮与计数同行后状态行换行（41 → 70px）；门禁仍是红，**红的量变了 29px**。
我试过并否掉两个形态，读数都留着：独立一行 44px 按钮 → **1072px**；`sticky` 浮起 → **压住
「Add condition」「Clear」两个控件**（`covered` 实测），已回退。**不用遮挡或缩控件换可达。**

**看到第一条时知不知道有第二条**：知道——雇主那条的**标题**在 y=484 屏内；但「真人会不会把它
读成还有一条答案」**没测**，零成本测不了。

**改动面**：`semantic/reader-query.mjs` / `ui-text.mjs` / `reader.css` 合计 **+8051 字节**，
十个交付页各 +8051（逐字节相等）。十例门禁全 `websitePassed:true`，身份表 10/10 与盘一致。
全程被既有检查抓出三个我自己造的错：`verify()` 用整行 `textContent` 比对而按钮进了那一行；
`IntersectionObserver` 回调在按钮移除后触发（huawei 门禁崩）；把「答案可见时按钮必须已隐藏」
这一**异步时序**写成 `verify()` 断言，害三条既有浏览器检查假红。

## 读这份文档前必须先知道的一件事：页面字节读数的时点边界

**2026-11-22 #1624 改了共享投影 `semantic/projection.mjs`**：把记录列表前面那两段说明
（`div.context`）与来源范围（`p.coverage`）移到记录列表之后，理由是十个案例里有四处
在 390 宽度下首屏看不到任何答案（可见性测量见 `benchmarks/first-screen-survey.mjs`）。

这次改动**改变了所有案例页面的字节顺序——因此也改变了页面哈希**，但**没有增删一个字**
（`benchmarks/reorder-invariance.mjs` 比过：说明块的排序后指纹改前改后相同）。

同一天还有第二次调整，方向由实测决定：说明正文（`div.context`）留在记录**之后**，
但来源范围与抓取时间（`p.coverage`）改回**紧跟标题**。理由是第一次只移了说明，
来源行被一起推到了记录列表末尾——`huawei find-phone` 上它距标题 **44283px**，
读者看四万多像素的数据才知道是什么时候抓的。代价曾是 NI 两处在 390 宽度落回首屏外（1037px）。**同日第三次调整把这一步也收掉了**：
在 600px 以下的媒体查询里收紧导航与查询表单的间距与字号（`semantic/reader.css`，
**不动任何控件高度**），NI 两处回到 923px，五宽度 140 个读数**全部 0 处落空**，
控件仍全部 44px。

**按任务判定（`benchmarks/first-screen-by-task.mjs`）**：84 个读数，51 个任务声明了 `fields`、
33 个以散文作答，**答案在首屏外的 0 个**。判据取自任务自己的声明而不是渲染形态——
`verb` 单独不够（aliyun `compare-instances` 是 `verb=compare` 仍要读字段），渲染形态也会骗人
（linear `evaluate-fit` 同时渲染 47 条记录与 9 条陈述，但声明 `fields=0`，陈述在 381px）。
收尾前这一版还补了 600px 以下的表单间距，learn 的 `choose-family` / `list-series` 在 390
从 1045 / 1082 进到首屏内。

`render()` 还服务两条别的路径，已分别核过：**publication 体验**（`build-reader.mjs`）
实测子元素序为 `header -> p.coverage -> div.dossiers -> div.context -> details.evidence`，
context 与 coverage 都可见、所有任务 `verify` 通过；**`embedded` 模式在生产路径上没有调用方**
（全部调用是 `render(plan, mode)`），所以它是「无活跃路径」而不是「已验证」——
这一点不许写成已覆盖。
三次调整的逐步读数在 `.scratch/1624/`。
两组读数都在 `.scratch/1624/coverage-distance.json`，取舍是：**让来源信息始终在手边，
接受两处差 37px**。

## 2026-11-22 #1733：来源里的取值现在能从页面上看见

黑白照片的读者拿不到「反色」：`imageKind` 是文本字段，引擎按**子串**匹配
（`semantic/core.mjs:249-251`，`黑白` 不是 `黑/灰白` 的子串 ⇒ 0 条），而控件是自由输入框
（`semantic/reader-query.mjs` 的 `configure`），页面上**没有任何可选取值**。唯一的路是读题注、
逐字抄 `黑/灰白`。

改法：取值来自 plan 记录本身，不建同义词表。文本字段显示原值；**reference 字段显示来源标签、
按钮携带真值**（`payments` → `Payments`），因为页面只印标签，让读者输内部 id 是把同一缺陷换个地方。
取值只在**读者输入的不是来源写法时**出现在状态区——那正是答案为空、下方无内容可推的时刻。
先试过放在行内：行高 +53px，彩色答案 710 → 763px，把「一例发现不了」换成「所有人回归」，已撤。

读数（390×844，交付页真入口，全点击）：任务 y=224 → 字段 y=269 → 输入 `黑白` y=321 →
点 `黑/灰白` y=543 ⇒ `显示 1 / 2`、首行 `inversion`、`反色` 在 y=710。**三步点击、零猜测。**
来源里没有的取值（`彩色漫画`）⇒ 0 条 + 点名来源只写过哪几种，并明说不是闭集。
彩色路径首行 `replacement`/`替换` 仍在 **710px**——我先前记的 688 是「无条件」那一格，
改前真值是 stash 回改前、重烘后量的 710。

「是不是闭集」是量出来的：`n<=6 且每值 <=8 字符`，对十个案例全部文本字段跑过，选中 `imageKind`、
aliyun `term`、NI 各档百分比，**不选** `figureSuitability`(21)、huawei `series`(409)、
learn `workloads`(111)、stripe `pricing`(331)。第一版还要求「取值在记录间重复」，那一条把
`imageKind` 排除了——正是本单要修的字段，是那张表发现的。

**三次真错都由既有检查抓出，不是我自己发现的**：① `Pura` 那条（`reader-query-browser-check`）——
我把「不是来源写法」实现成相等比较，于是 `Pura`（真能查到 `Pura 系列`）被页面说成不存在，
而且我那一支**替换**了空答案提示、挤掉连接词建议；改成调用引擎自己的 `matchedText`
（`core.mjs` 只加 `export`，语义未动）并改为**追加**。② 任务点击不再切换计划——我删了
`configureValues` 而 `addRow()` 仍在调它，每次点击都抛错；`addValue` 也被同一次过宽的编辑删掉，
已按 HEAD 原文恢复。③ `verify` 三条红，其中 `m1/curated/gov-uk/ni-rates-letters.json` 的 ENOENT
**与本单无关**：该文件自 `66a5baa` 起在库，本工作区是 28% 稀疏检出、未落地，单独跑该测试 46/47，
唯一失败就是它——**记为没测到，不记为绿**。

重烘十个案例是必须的：`ui-text.mjs`/`reader-query.mjs` 是每个案例 `progress.json` 的输入指纹。
重烘后十个案例门禁的 checks/scenarios 与 `websitePassed` **逐例不变**，页面身份表已按盘重读。
**零先验也能看见**：每个文本/reference 字段都挂 `datalist`（不在页面流里、不占布局），输入前就列出取值。390 实测：未输入时字段已给出 `黑/灰白`、`彩色`。

**「点选 = 手输」是同一次性比对**，不是两次分别跑：同一会话里先手输 `黑/灰白` 取快照，再输 `黑白` 点按钮取第二份，逐字比较 `plan.query`、`plan.match`、每条记录的全部字段值、`#reader-output` 整段文本与状态行——**完全相同**（`query={"imageKind":"黑/灰白"}`、1 条、`显示 1 / 2`），第一格 `反色`，`verify` true。

细节与逐字节读数在 `.scratch/1733/REPORT.md`。

## 2026-11-22 #1626：动态阅读页 NI 两处落空，根因不是顶栏

上一段记了「动态页 NI `employee-rate` / `employer-rate` 在 390 仍 2 处落空」，并给了原因：
「这套外壳顶栏 212px（静态页 153px），来源是 700px 以下的 `flex-wrap:wrap`」。**那句话的两个数字都没量过，
而且都不对**。390 实测：动态顶栏 **212px**、静态顶栏 **215px**——静态那个还高 3px。顶栏不可能是差异来源。
据此推的「压成一行会横向溢出、所以不能修」修的是一个不存在的缺口（溢出那半是真测的，只是与这处落空无关）。

**真实差异在 `main` 里**，靠沿首个字段值的祖先链列上方盒子读出来（`.scratch/1626/probe-stack2.mjs`）：
动态外壳把说明段 `<p id="description">` 印在任务导航**之前**，静态外壳把同一段文字放在结果**之后**的折叠
`<details class="reader-about">` 里。差 50px 段落 + 42px 间距。归因只剩一条：**同一份模型、两套外壳，
上方盒子的排法不同。**

改法照静态外壳：`semantic/workflow/reader.html` 2035 `667cbd1b9a02ad6d`（改前 2035 `94521286ad0178f6`）
只把说明段挪到 `#reader-output` 之后，**一个字节的样式都没改**——`semantic/workflow/reader-runtime.css` 3162
`1efd1222fe6aae95` 与 `semantic/reader.css` 15055 `cfb0a5d41323f1fa` 均未变。

| | 首个字段值 @390×1000 | 首屏内 | 横向溢出 | `verify()` |
|---|---|---|---|---|
| 改前 | 1055px | 否 | 0 | true |
| 改后 | **977px** | **是** | 0 | true |

读数：`benchmarks/first-screen-dynamic.mjs` 全部案例 × 3 宽度 × 每任务 = **87 个读数、0 处在首屏外**
（改前 2 处）。静态页未动，`first-screen-by-task.mjs` 五宽度 **120 个读数、0 处在首屏外**。

**新门禁**：`benchmarks/first-screen-gate.mjs` 5930 `1bb573732c278faf`，17 个声明了 `fields` 的任务 ×
390×1000。绿：`ok: 17 task(s) …; not applicable: 2; unmeasured: 0`。红臂装回**改前的真实字节**
（1788 字符 / 2035 字节 / `94521286ad0178f6`）实跑：exit 1，逐条指名
`FAIL gov-uk-ni-rates-letters employee-rate: first value at 1055px of 1000px`，`employer-rate` 同一句。
「没测到」（素材载入失败）与「不适用」（模型不声明 `fields`）各自单列，都不算通过。

**这处落空上我量具出的两个假象，记下来**：

1. 第一版候选测试给了八条不同规则、八次**完全相同**的读数。不是页面不敏感——交付页带
   `style-src 'sha256-…'` 的 CSP，我插的 `<style>` 被挡，每次量的都是基线。现在注入走
   `adoptedStyleSheets`，且**先要求一条标记规则改到计算值**才算量具能动（逐个机制实测见
   `.scratch/1626/probe-inject.mjs`：内联 `<style>` 不动、adopted 与 CSSOM 动）。
2. 「谁是脆弱的那个」也搞反过方向：我一直在想怎么把动态顶栏压矮，而它根本不比静态高。

**仍未足（不许写成已覆盖）**：

1. 本单判的是「第一个字段值在 390×1000 首屏内」，**不是**「答案完整或正确」，也**不是**「五个宽度都量过」
   ——动态门禁只量 390。量的宽度数本身是一句覆盖声明，写下时要说明。
2. 上面那段写的「控件仍全部 44px」与实测不符，**我没有改那句历史结论**，但记账在这里：390 下
   `select#reader-policy`（阅读方式）在静态页 **38px**、动态页 **35px**，动态页「更新资料」按钮 **33px**；
   其余表单控件、表单内按钮、任务导航按钮均为 44px。这与本单的落空是两件事
   （这几处不在首个字段值上方，不参与那 78px），但**「44px」这个说法需要一次单独复核**，不能继续照着抄。
3. 动态页读数依赖 `serve-reader.mjs` 的会话锁；同一案例连跑会撞 `.cache/publication-sessions/<id>` 而
   **跳过该案例**。跳过现在进 `skippedServers` 并让汇总行写 `INCOMPLETE`，不再是「0 处落空」；
   但清锁仍要人手做（清本轮目录，保留 8.5 天前那个）。

后果：**本文中 2026-11-22 之前写的所有「交付页 N 字节 `sha16`」读数都指向改动前的页面。**
它们是当时的真实读数，不要据此判断当前页面不对；也不要逐条改成新值——那会把历史记录改错。
当前值请直接重新烘：

```sh
node benchmarks/cases/<case>/build-model.mjs
```

2026-11-22 改动后的**全部十个**交付页（供对照用，不是长期契约）。**#1773 之后这张表第三次重读**：`semantic/ui-text.mjs` 新增了区间分隔词与「超过」两处界面文字，而每个交付页都内嵌它，所以**十行全部移动**（每页 +2339 字节，与各自的界面文字块等长）；`gov-uk-ni-rates-letters` 另因新增 96 条收入档费率格而涨到 352732。**#1789 之后第四次重读**：查询行新增一个折叠的「来源有哪些写法」控件，每页再 +5412 字节，十行再次全部移动。两轮里 `websitePassed` 与 checks/scenarios 都是重跑后逐例读出来的，不是沿用旧值：

| 案例 | 字节 | sha16 |
|---|---|---|
| sspai-com-post-102392 | 623858 | `1af7f6e46efa86b4` |
| stripe-com-pricing | 262566 | `daf77ee444b13227` |
| linear-app-home | 5014072 | `ce69d7a6b6a9fced` |
| learn-microsoft-vm-sizes | 335314 | `9b68bf1f67e80875` |
| huawei-cn-consumer-phones | 37343893 | `fb82d41605db6311` |
| gov-uk-ni-rates-letters | 367744 | `a441996d5cdbe788` |
| aliyun-com-product-ecs | 203912 | `1bdd86c835603a84` |
| github-com-login | 205079 | `8cad0e3866017586` |
| stripe-docs-payments | 220296 | `1c55df8d3fc5b7c3` |
| gov-uk-register-birth-abroad | 209697 | `29e3e500802423ee` |

**这张表先前只有六行，而盘上有十个 `prototype.html`**——`verify` 的 `document page identities match disk`
那一步只核表里列出的行，所以另外四页从来没人核过，「匹配磁盘」这句话的实际覆盖是 6/10。
现在是十个全列，且 `benchmarks/docs-match-disk.mjs` 会**反过来点名**盘上有页却不在表里的案例，
所以新增一个案例页不会悄悄落在覆盖之外。

## 2026-11-22 #1789：来源的写法变成读者能打开的一次交互

上一轮「零先验也能看见」的说法被监督否掉是对的：它靠的是 `datalist` 里两个 `<option>` 节点，页面正文没有可见入口，
原生弹层从未打开过，裸控件对照也没选中过。**节点数不是体验证据。**

现在每个查询行带一个默认收起的 `<details>`，标题点名字段（`看看「来源对适用图像的说明」有哪些写法`）；
点开才出现来源里实际出现过的写法，每个都是真按钮，按一个就填进条件。只对「短闭集」字段出现（`n<=6 且每值 <=8 字符`），
散文型字段不出现。可选取值 `reader-query.mjs` 自己 `verify()`：内容与可达性都核，不数 option。

读数（390×844，真点击，`accept-attire-discovery.mjs`）：收起时 `chipsVisible:false` → 点开 `open:true`、两个按钮都 `height>0` →
按 `黑/灰白` 得 `{imageKind:'黑/灰白'}`、回 `inversion`、`显示 1 / 2`、`verify:true` → 与手输该词**逐字相同**。
改前臂是 HEAD 源码重建的页面，第一步就红（`the page offers no value list`）。

**两处我自己踩到的错**：CSS 的 `display:flex` 覆盖了收起态，取值在没人打开前就露出来了（验收第 2 步红）；
390 下查询行是 grid，`flex-basis:100%` 无效，控件挤进操作符那一窄列折成三行。两处都是**亲开图**才发现，不是读 diff。

**一处没修好、照实记**：这一行占 44px 布局高（触控下限），把 `gov-uk-ni-rates-letters` 三个任务的首字段值从 977px 推到 **1031px**，
`first-screen-gate` 红。退还高度这条既有做法在本页走不通：退 6px 无重叠但不回车，退 12px 起摘要与上方控件重叠
（实测点击中心命中 `select` 而非摘要）。**没有无重叠的退让能回到 1000px 以内** ⇒ 是页面装不下这个控件，不是 CSS 没调好；
我没有为了让门禁变绿去缩触控目标。其余九个案例 18 个任务仍全在首屏内。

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

**对外的能力主张按实测收窄，此前「归属投影」的说法不再使用。** 消融读数：把 `actions[].subject.statement` 全部置空后十题逐字节相同；同作用域的纯关键词基线只掉 0–1 题；分解为「文本分段 +2／关系图 +1／归属字段 0」。因此当前能主张的是**按 statement 级的文本分段作用域 + 关系图检索**——这比原来的说法弱，但它是被实测支持的。来源保真由外部检查守，不由页面自检守：同一条页面上 `autoFEReader.verify()` 返回 `true` 的同时，外部 check 可以因段落身份不符而判红（已复现，见 `.scratch/916/REPORT.md`）。阅读侧同理收窄：现有 P1 只验**八条答案是否都在页面上**，不验能否按业务意图读到——把 Fees 与 How long it takes 的正文互换后 P1 仍绿、只有按「答案应属哪一段」判读才红；因此当前能主张的是事实覆盖与段落归属，不是「几秒内读通」，读序偏好仍未进判据。

## 原优秀网站对标

原清单为 **40 份模型、19 个站点**，已按原 Git 对象恢复字节；旧模型不是独立事实基准。入口为 [benchmarks/README.md](../benchmarks/README.md)，原意图、URL 与身份见 [inventory.json](../benchmarks/inventory.json)。新 HTTP 诊断 32 项有响应、8 项失败；浏览器 36 项有双设备捕获、4 项失败。有响应或未触发自动警示均不证明主体、任务或体验完整。

五个开发案例已复核最新共享代码，**没有任何一个完成了自身业务范围的验收**；但现状不是同一档，按 `websitePassed` 这个可算字段分两档（读数取各案例 `prototype-checks.json`，第三人可直接打开核对）：

- **有声明任务面、且算出 `true`**：Linear、华为、少数派、GOV.UK 登记说明四者 `websitePassed:true`、`unverified:0`；**Stripe 定价自 #1420 起为 `false`**（声明面新增两条附加费任务：单条件 passed、组合情境 failed，读数见下文 #1416/#1420 段）——**但这句已过期**：`d3ba7a9` 之后四条全过、`websitePassed:true`，归因与红臂见下文「顺带更正一处文档旧读数」那段。这只说明「声明的这几项任务在真浏览器里用读控件做到了」，不说明整站业务验收——例如华为那两项是「按参考起价 ≤3000 收窄目录（10/54）」与「按电池 ≥6000 收窄对比表（5 条）」，`declared-tasks.json` 写定了口径；GOV.UK 的两项只能判正文与归属，判不到任何记录字段（它 `collections:[]`）。
- **没有声明任务面的案例现在是 0 个**（2026-11-22 少数派与 GOV.UK 各自立起声明面，见下文两段）。这个分档因此已经空了：`websitePassed` 在五例上全部算得出来（当时 stripe 为 `false`，现已 `true`，见下文的归因更正）。这不缩小整站验收的缺口，只是把「无从判定」这种结构性缺口清掉了。

**#1467：读者问一个价格条件时，没有标价的那几条手机怎么交代。** 这一格不是猜的，是我在交付页字节上亲跑出来的：huawei 页选「参考起价 · 不超过 · 5000」，状态行写「显示 18 / 54 条资料」，而冻结源里 **11 条记录 `price: null`**（华为畅享 100m、畅享 70S、70X、70X 尊享版、畅享 80、畅享 90m Plus、HUAWEI Mate 70、Mate 70 RS 非凡大师、nova 14、nova 14 Pro、Pocket 2 优享版）。屏上没有一个字说这 11 台**没被比较过**，`18 / 54` 因此会读成「够便宜的就这 18 台」。同一页面已经在空结果上承认过这件事（`emptyBody`：「这不表示来源中不存在相关对象」），非空结果却没有。

改法在引擎的通用层，不在这一例：一个数量条件是**三值**的（真 / 假 / 判不了），`null` 仍不参与比较、**答案集一个字节没动**，但「判不了」现在被数出来、点名、并作为语义义务读回。连接词也尊重三值：`同时满足` 里一条答否即定论，`满足任一` 里一条答是即定论，剩下的才叫判不了——所以同一行在不同连接词下「判不了」与否可以不同，这是关于提问的事实，不是关于记录的性质。

读数（`node benchmarks/cases/huawei-cn-consumer-phones/check-prototype.mjs`）：`{"ok":true,"checks":14,"scenarios":16,"websitePassed":true,"unverified":0}`，声明面四条任务 `4/4 passed`，新增条目是 `state-what-a-bound-could-not-decide`。它的证据里有三条红臂，都是真跑出来的：带着这段声明时 `verify=true`；**从活页面上把这段删掉**后 `verify=false`；**把计数改大 1** 后 `verify=false`；重渲染后 `verify=true` 且计数回到 11。答案集那一半也同时被钉住：`shown=43 / priced=43`、`leakedIntoAnswer=[]`、`missingPriced=[]`。

引擎层测试 `semantic/undecided.test.mjs`（6 条）已登记进 `verify.mjs` 的测试清单，门禁从 `pass=294` 变为 `pass=300 fail=0`；把 `missingFigure` 退化成恒 `false`（即回到「未知=假」的老语义）后 **4/6 翻红**，恢复后 6/6 绿。这一段是必要的：第一版我把测试写完却忘了登记，门禁仍是 294，等于新测试不存在——这正是「能跑绿但不在闸里」的形状。

两宽度证据图亲开原尺寸核对过（`.scratch/1467/undecided-1440.png` 237261 `cee72da605a6e73c`、`undecided-390.png` 103333 `33b46c47e3a13b3b`）：1440 下这段在结果区之前、独立成段；390 下换行正常、不溢出。

**这一格仍不是「读者陈述自己的情形」的全部**。它解决的是「我问了一个数量条件，你不知道的部分得说出来」；一个读者说「我要一台能卫星通话、价格 6000 以内、并且有货」这种多字段且含否定/缺席的情形，仍要看各例自己的声明面。而且它只对被问到的数量字段生效：文本字段留空仍是「答否」而不是「判不了」，这是刻意的——把文本也做成三值等于换一套匹配语义，本目录不许。

**顺带更正一处文档旧读数**：上面「Stripe 定价自 #1420 起为 `false`」在本轮实测是 `true`（`counts={total:4,passed:4,failed:0,unverified:0}`，尾行 `websitePassed:true`）。**归因已核**：沿提交史读 `prototype-checks.json`，`websitePassed` 的翻转点是 `0e8be19`（变 `false`，`counts=3/4`）→ **`d3ba7a9`（#1500/#1509，回到 `true`，`4/4`）**。那一单修的是一条真实缺陷：两条条件都陈述、连接词留在默认时答案为 0 行，而合格分项区仍以「同时适用：基础手续费」作标题压在源文的**国内卡**计费基数上——「你要的附加费一条也没命中」和「基础费率仍然适用」被同一句话说掉了。所以这不是把断言放宽换来的绿：它带两条红臂（把标题恢复成「同时适用」、把 `answered` 设成 2）都在活页面上翻红。文档第 86 行那句停在 `0e8be19` 当时，此处按「已过期」读，不据此改口径。

另有 learn-microsoft-vm-sizes 已写好 `declared-tasks.json`（2 项）。**这段也已过期**：它现在有 `taskVerdict`，`counts={total:2,passed:2,failed:0,unverified:0}`、`websitePassed:true`（2026-11-22 复跑确认）。

| 案例 | 已覆盖的主要故事 | 当前记录 |
|---|---|---|
| Linear | 产品说明、功能归属、原始示例与外部注册／更新交接 | [义务与进展](../benchmarks/cases/linear-app-home/case.json) |
| Stripe | 产品费用、计费单位、地区／条件与下一步 | [义务与进展](../benchmarks/cases/stripe-com-pricing/case.json) |
| 少数派 | 两种图片适配方法、参数语法、原始效果与参考资料；**已声明两项可判任务**（按适配方式查参数、按名字查参数） | [义务与进展](../benchmarks/cases/sspai-com-post-102392/case.json)、[声明面](../benchmarks/cases/sspai-com-post-102392/declared-tasks.json) |
| 华为 | 54 款目录、预算／系列查询、5 款来源规格与产品交接 | [义务与进展](../benchmarks/cases/huawei-cn-consumer-phones/case.json) |
| GOV.UK | 本地登记义务、可选英国登记、费用／时间和官方申请／帮助 | [义务与进展](../benchmarks/cases/gov-uk-register-birth-abroad/case.json) |

两处案例产物的当轮口径，读它们时必须分清「提交页」与「当轮重建页」：**learn-microsoft-vm-sizes** 提交的 `prototype.html`（251704）由旧 `ui-text.mjs` 烘出，用当前源码经案例自己的 `build-model.mjs` 重建得 255211，差异只在 `queryContains`/`spanOpen` 两条新文案，`model.json` 两侧逐字相同（重建 exit 0，2026-11-21 实测）；按「生成物有源码重建路径时不把工作区 dist 入库」的约定不重烘、不改交付字节，该案例的验收读数只引当轮重建的产物。**少数派**提交页与当轮重建页逐字相同（542482），不存在这个差异；它的业务验收缺口在数据侧：源文对两种适配方式的适用图像类型都写了，而 `transcriptions.json` 只把其中一条记进参数的 `usage`，因此「彩色图用哪个参数」要从方法正文或图注跳一次才能答出，案例门禁（8 项检查）不覆盖这一属性。**Stripe 定价**的门禁缺口是另一种形状：15 项检查**确实覆盖**了同一条收费记录（`product-fees` 的 `pricing`）的包含式比对，但只比一个方向——实测在 ACH 那条记录末尾追加源文没有的「最低收费 US$0.10」，门禁 15/15 全绿、`websitePassed` 仍 false，而读者在正常入口读得到这句假条款（`最低` 查询命中数 3→4）。因此口径要分开写：**门禁绿 + `websitePassed` false + 业务问题答不出（或答错）可以同时成立；差额总落在某一条记录的某个字段上，而门禁对该字段只做包含式比对**——少数派是「该问的没问」，Stripe 是「多出来的没拦」。证据 `.scratch/1081/REPORT.md`。

**上述 Stripe 缺口已于 2026-11-21 修补，读这段时必须分清修前修后。** stripe 与 huawei 两例门禁里以 `text.includes(源文措辞)` 逐字比对的那两条断言，已改为「源文的数字与币种在场，且归属同一条记录」，并在末尾追加第 16 条独立检查 `source-numbers-owned-by-record`（共享模块 `benchmarks/source-numbers.mjs` 10681 `2b85bdaba3640442`）；`ok` 的算法、`websitePassed` 的含义与其余 13 条断言一字未动。实测：`base` 仍 16/16 绿（32 场景），正当同义／换序／拆句三臂绿，追加源文没有的「最低收费 US$0.10」、封顶 2.00→4.00、费率 0.5→0.9、华为 9499→8499 四臂红；`US$5→€5` 由旧版绿变红。**但能力主张必须窄写：能抓某些数值篡改，币种只在源文明确写了币种时可判（源文未声明币种时记「判不出」而不是判过）；不含数字的凭空条款、记录归属错置（A 记录的数字搬到 B）、计数与硬件量、无 collections 的案例都覆盖不到。** 第 16 条目前只接进了 stripe 与 huawei 两例的门禁（其余案例的门禁脚本尚未 import 它）；对十个案例单独跑该检查的基线是**新增不通过 0 例**，但只有 stripe（66 条判过）、huawei（48 条判过）是真判过，其余 8 例是「判不到」的绿——所以要按案例逐个看它有没有接线，不能读成「十例门禁都已带上这条牙」。身份（2026-11-21 #1319 更正，此前这一句的 17202／21870／7877／8337／9576／12622 复算不出，已换成 `git show <rev>:<path>` 可直接核对的字节数与摘要前缀）：`benchmarks/source-numbers.mjs` `fe3907c^`… 即 `c23e57e^` 16048 `f61f8571c362d605` → `c23e57e` 17859 `58a8ffcdf30d0775`；stripe `check-prototype.mjs` `c23e57e` 32280 `08a5965679343bcc`，`prototype-checks.json` `c23e57e` 10490 `e631c560d61495d6`；huawei `check-prototype.mjs` `c23e57e` 15462 `6556113449424a2a`，`prototype-checks.json` `c23e57e` 7904 `a66e58472c53eedf`。证据 `.scratch/1119/REPORT.md`。**注意这一句原先说的「冻结 `model.json`／`prototype.html` 未动」要收窄**：这两份文件根本不在版本库里（`git ls-files benchmarks/cases/stripe-com-pricing` 只列出 `build-model.mjs`／`case.json`／`check-prototype.mjs`／`declared-tasks.json`／`extract-source.py`／`prototype-checks.json`／`source-oracle.json`），所以「未动」只能相对于我自己开工前的备份说，第三人拿仓库字节无法核对它们。

**2026-11-21 补上门禁的第 18 条：同一字段内数值集合双向相等（#1296）。** 第 16 条只问「记录里的数在不在源文里」（包含式），所以**记录丢掉一个源文仍写着的数**它看不见。第 18 条 `source-figure-set-equality-per-field` 改成等式：每条收费记录 `pricing` 字段的数字集合必须**等于**源文该条记录的数字集合，签名是（单位, 数值, 限定词角色），故 `5 working days` 与 `at least 5 working days` 是两个事实；改写、换序、拆句、币种换写法仍自由。实测 `base` 62 个字段全等（`compared=62 unequalTotal=0`），`typecheck`/发布仍绿、32 场景不变。**红臂：把 `0.4% 按交易总额计费 US$2.00 每份账单封顶` 的「封顶」删掉而保留数字（走 `buildReaderDocument` 重烘，模型仍合法）**，门禁 exit 1 并指名 `payment-links/付款后账单 missing=money:USD:2[cap] extra=money:USD:2`。**上一轮的教训改了这里：第 16、17 条只把 `ok:false` 写进报告、不让整轮失败，所以删「封顶」那版曾 exit 0 且打印 `ok:true`；能红却报绿的不算门禁，第 18 条是 `assert` 的。** 边界：只接进 stripe 一例；源文该字段无数值时按规则跳过（不是判过）；不覆盖无 records 的案例（如 GOV.UK 登记说明），也不管记录归属错置（A 记录的数搬到 B）。证据 `.scratch/1296/`。

**2026-11-21 第二个开发案例的一个声明任务，第一次被独立判对（#1319）。** stripe-com-pricing 的 `find-fee-rows-by-pricing-term` 声明原文是「query field 收费与适用条件 = 'ACH' -> at least one row, every returned row's pricing text mentions ACH」。**它此前被算作通过，但条件是假的**：读者侧关键词匹配是不区分大小写的子串包含，`ACH` 因此命中英文单词 `each`——交付页对 `收费与适用条件 = ACH` 返回 6 条，其中 `争议`（"for each dispute you appeal"）与 `Postgres 数据库同步`（"each time Stripe creates"）都不含 `ACH` 一词。门禁之所以仍绿，是**因为它自己的检查用了与实现同一条子串测试**（`/ACH/i.test(pricing)`）：检查与实现互为镜像，两边同时错也全绿。

新增普通入口 `node benchmarks/cases/stripe-com-pricing/accept-fee-term-search.mjs`（6613 `19cbab4a81eef214`）：期望集合从冻结源 `source-oracle.json` 按「词」重算（不写死行数、不写死 id、不 import 实现的匹配函数），观测集合从交付页的读者控件取，双向比对。**红→绿同一条入口**：修前 `ok:false`、`expectedRows:4 returnedRows:6`、指名上述两行；修后 `ok:true`、`4/4`、`显示 4 / 67 条资料`。

修在共享引擎 `semantic/core.mjs` 的 `containsTerm`：拉丁字母词按**词**匹配（`ACH` 不命中 `each`／`ACHIEVE`），中文词与纯数字词仍按子串（中文无词边界；数字前缀是人们查数的方式，`500` 仍命中 `5000`，`semantic/numeric-query.test.mjs` 里 “Existing keyword queries retain their meaning” 那条的原义保留）。**这是共享改动，波及面必须看**：stripe／huawei／linear／sspai 四例重建交付页后门禁全绿（stripe 19 检查 32 场景 `websitePassed:true`；huawei 13/16 `websitePassed:true`；linear 14/16 `true`；sspai 9/16 `false` 且原因是 `no declared task face`），`semantic/verify.mjs --check-only` 277 通过／0 失败／0 skip。核心 27421 `9f201814c2fb2304`；stripe `prototype.html` 182795 `d50c4a6d7fb2c839`、`model.json` 79832 `869d04787b611533`（重建后与开工前备份逐字节相同，已核——引擎只进页面不进模型）、`prototype-checks.json` 10490 `89d8adf7ac8ec366`。页面字节确实变了（181657 `fdffd5da2b9925ab` → 182795 `d50c4a6d7fb2c839`），因为 `core.mjs` 在构建时被内联进 `prototype.html`。

**这一条只证明「这一个声明任务在普通入口被独立判对」，不能写成案例验收完成**：整站业务、FAQ、地区变体、体验对比都未做。**而且交付页与 `model.json` 不在版本库里**，第三人拿仓库字节只能先跑 `build-model.mjs` 自建页面再判，无法核对「他判的这一页」就是「我判的这一页」。

**2026-11-21 补上 stripe 第二项声明任务的独立入口（本单）。** 判据先落盘再看读数：`benchmarks/cases/stripe-com-pricing/accept-fee-narrow.criteria.md`（5788 `eab4cdc8e331825a`；v1 的 3899 字节版本只在写定当时存在，§2 规则 2 原文保留在文件里注明降级时点），§1–5 写定后未改，§6 是读数之后追加的边界（见下）。入口 `node benchmarks/cases/stripe-com-pricing/accept-fee-narrow.mjs`（10464 `9800acf077652383`）：期望从冻结源 `source-oracle.json` 按产品分组重算（不 import 被测匹配函数、不读 `plan.records.length`），观测走交付页「产品」控件，双向比对并逐行核引用渲染。**声明句成立**：`产品 = Billing` → `2/2`、`显示 2 / 67 条资料`、两条都渲染为 `Billing`。**红臂同一入口 `--red-arm`**：把一条 Billing 收费记录改挂到别的产品、经 `buildReaderDocument` 重烘（模型仍合法）后 exit 1 并指名 `产品 = Billing: 1 source row(s) of Billing are missing: Billing/按月支付`。

**但入口对同一控件的读数还多一条，不许藏：把「按产品名收窄」推广到源里全部 23 个产品名，`产品 = Payments` 返回 16 行而非 15 行，多出 `Managed Payments/备案商家服务`。** 根因是 `semantic/core.mjs:260` 对引用字段同时比「存储值」与「被引用记录标签」且用子串：`Payments` 是 `Managed Payments` 的子串。**我把这一条判为「上报而非裁」，所以入口用 exit 2 与「声明句不成立」的 exit 1 分开**：声明 `expects` 只写了 Billing 一次查询，把 Billing 换成 Payments 是推广不是声明原文；而「产品名该收窄还是该查找」取决于页面承诺，页面自己写的是「查找」/`搜索产品`，在查找语义下命中 `Managed Payments` 不算错。若要求收窄，改法是引用字段匹配改为等值，**那会动共享引擎并影响 linear 的「原站分组」等案例，属产品语义变更，需用户裁定，本单不偷偷做**。完整理由在判据 §6。

当前读数因此是：**stripe 两项声明任务都不再由门禁自判（各有一个独立入口），但案例验收仍未完成**——第二项的声明句绿、purpose 推广有一处红（Payments/Managed Payments），且这一处要不要算错由用户裁。

**2026-11-22 用户裁定：不改匹配语义，改「为什么命中」上屏（#1367）。** 裁定原文的意思：在「搜索产品」里敲 `Payments` 看到 `Managed Payments` 不是谎话，错的是**把搜索框当筛选器来声明任务**；所以既不许把引用匹配改成等值（那会把一个正确的搜索改成漏结果，并连坐 linear 等案例），也不许把这一格写成「已验」。修法是**屏上能看出每一条结果因为哪个字段、哪个值才对上**。

实现：`semantic/core.mjs`（28827 `2f89ad671b618d86`）把「匹配到哪段文本」抽成一个函数 `matchedText`，**过滤与陈述原因调同一个函数**，所以两者不可能各说一套；命中文本按「被引用记录的标签优先、存储 id 兜底」取——读者只看得见标签，照抄存储 id 等于报一个页面上不存在的字符串（第一版正是如此，读数里出现 `contains “managed-payments”`，已改并加断言）。`compileFacts` 只在**有关键词条件**时产出 `matchReasons`（`{record, property, value}`），数值条件不产出（界限本来印在行上），没有查询更不产出。`obligations` 把它当语义义务排序带出；`projection.observe` 从**页面上**读回该元素并逐字核对文案（文案在 `semantic/ui-text.mjs` 6540 `5999dce1e4343987` 的 `matchReason`），行没了或换一句话就是 `verify().ok=false`。`semantic/projection.mjs`（17847 `46091d5253c25e50`）在逐项阅读里把它放在标题下，在表格里单独占一列。

**改前／改后逐字对照**（同一份 `model.json`、同一次 `产品 = Payments` 查询；「改前」是把新字段从同一 plan 里去掉后的渲染，不是用旧内核重烘，标明）：

```
改前：<h3><span data-record-label>备案商家服务</span></h3><dl>…（没有一句说它为什么回来）
改后：<h3><span data-record-label>备案商家服务</span></h3>
      <p class="match-reason" data-match-reason data-match-property="product" data-match-value="Managed Payments">因「产品」包含「Managed Payments」而列出</p><dl>…
同页计数：改前写明原因的元素 0 个、该行写明原因 = false；改后 16 个、= true
```

入口随之多读了这一句：`benchmarks/cases/stripe-com-pricing/accept-fee-narrow.mjs`（11091 `08ad51ed2c9fab1f`）在报「哪一行不属于该产品」时把那一行自己写的理由一并打印，读数现在是 `Managed Payments/备案商家服务 (belongs to Managed Payments; the row says product contains “Managed Payments”)`——读者不用重跑入口也能在页面上核对这句话。exit 码不变：声明句红 exit 1、推广红 exit 2（现在仍是 2：声明句只写 Billing，推广是上报不是判决）。

波及面（**这一行是 2026-11-22 03:2x #1367 当时的读数**；GOV.UK 的声明面在那之后才立，当前读数见下方「GOV.UK」段与更下面的新一段）：`semantic/verify.mjs --check-only` **279 通过 / 0 失败 / 0 skip**，尾行 `Source checks passed; the deployed bundle pointer is unchanged.`；stripe 门禁 19 检查 / 32 场景 `websitePassed:true`；`accept-fee-term-search.mjs` 仍 4/4；`--red-arm` 仍 exit 1 并指名 `Billing/按月支付` 缺失；huawei 13/16 `true`、linear 14/16 `true`、sspai 9/16、GOV.UK 13/8 `false` 且原因仍是 `no declared task face`。四例交付页因内联内核而字节变化：stripe 186341 `3ecfc272bb14fd99`、linear 4938611 `e7185d129086a3b6`、huawei 37268474 `9d118961025b6f53`、gov-uk 134284 `ccce68aa674a7cd4`。**新增判据**：`semantic/numeric-query.test.mjs`（8461 `0508c434caea6eb6`）一条——同一接口仍返回两行（匹配集不变），但每行必须写明字段与被引用标签；删掉原因或改一个值 `verify` 必须红；无查询不得产出原因；原因必须是标签而不是存储 id。

**2026-11-22 少数派立起了它自己的声明任务面，不再是「无从判定」（#1367）。** 这件事比 Payments 那一格重要：一个**不声明业务任务**的案例永远不可能达到「真实业务任务被完成」这个目标，它不是「还没做」，而是**没有可做的对象**。判据先落盘再看读数：`benchmarks/cases/sspai-com-post-102392/accept-parameter-lookup.criteria.md`（写定 2026-11-21 23:19:20 +08，早于入口脚本 23:27:25 与门禁 23:27:03；含「什么算我错」五条与「提不出就写清为什么」；文件身份随本次订正变为 8071 `c1b0ec4be39b0d2c`（订正前 7261 `0ba746c0b0bbf753`）；订正后该文件 mtime 晚于入口与门禁，先后关系改以该文件内的注与 `git log` 为准——原文此处误记为「2026-11-22 01:4x」，与文件 mtime 差约两个半小时，已按该文件自己的注时点规矩改正并留下改动前原句）。声明面是 `declared-tasks.json`（1498 `d27320c77efbf4e9`）两项，都取自 `case.json` 自己的 `goal`：①`适配方式 = '替换'` → 恰是转写里 `method === 'replacement'` 的参数、每条渲染为 `替换`、每条的「原图示例」逐字等于转写；②`参数 = 'darksrc'` → 恰是名叫 darksrc 的参数，**且永不得把 `darksrcset` 一起答出来**。第二条是特意选的：它和 `Payments`/`Managed Payments` 同一种缺陷形状（一个名字是另一个名字的前缀），但发生在**记录自己的文本字段**上，页面承诺的就是查找，没有「筛选器语义」这层争议——所以这一格可以判，判红就是缺陷，不需要上报。

入口 `node benchmarks/cases/sspai-com-post-102392/accept-parameter-lookup.mjs`（15744 `6482260b3bbc5b9a`）：期望集合只从 `transcriptions.json`（人工逐图目检转写）与 `artifacts.json`（原图身份）算，不 import 匹配函数与 `build-model.mjs`、不读 `model.json`、不写死条数/`id`/示例；观测走交付页自己的「适配方式」「参数」控件，双向比对并逐行核渲染的引用与示例。**两条声明句子都成立**：`替换` → `2/2`、`显示 2 / 3 条资料`，两条的示例分别是 `darksrc=xxx.jpg` 与 `darksrcset=...`；`darksrc` → `2/2`，两条都叫 darksrc，`darksrcset` 没有混进来。

**可红性两条，都实跑**：`--red-arm` 把一条非 `替换` 参数改挂到 `替换`（模型仍合法、`verify().ok` 仍真）→ exit 1，指名 `适配方式 = 替换: 1 returned row(s) do not belong there: invert-parameter/darksrc (its transcribed method is 反色)`；`--red-arm-name` 把另一个参数改名成 `darksrc` → exit 1，同时打印两句：`参数 = darksrc: 1 returned row(s) answer a different question: resolution-parameter/darksrcset` 与 `resolution-parameter: renders 参数 "darksrc" but the transcription says "darksrcset"`。第二条是对「只比 id 集合」的补丁：名称本身就是答案的一部分，只数行数会放过改名。

门禁也接上了这个面（否则 `websitePassed` 仍无从计算）：`benchmarks/cases/sspai-com-post-102392/check-prototype.mjs`（8354 `626c852911304f6e`）用页面自己的控件跑同一对任务产生 `taskEvidence`，最后一行读数是 **`{"ok":true,"checks":9,"scenarios":16,"websitePassed":true,"unverified":0}`**。交付页 547166 `a0a61ab070f8dc93`、`model.json` 20045 `a0dcb5ef99d4e3d7`（内核改动后重烘，模型逐字节未变）、`prototype-checks.json` 6699 `d8abbcb166607ae2`。**但和另外四例同一个限制**：交付页与 `model.json` 不在版本库，第三人要先跑 `build-model.mjs`。

**GOV.UK 登记说明的声明任务面（2026-11-22）。** 它 `collections:[]`，记录级检查判不到它，所以可判对象只能是正文与归属。两项声明取自 `case.json` 的 goal：`decide-optional-uk-registration`（可选性条款、`on or after 1 January 1983`、「不办也能申请英国护照」三句必须在**同一条**正文里、在源文给的同一标题下）与 `budget-fees-and-processing-time`（`£150`、`£50 per certificate`、`between £6 and £42`、`at least 5 working days`、`plus courier or postage time` 五处各只出现一次、各落在源文那一组下）。判据先落盘 `accept-guidance-answers.criteria.md` 5962 `354625bd4c9b4892`（写定 23:35，含「什么算我错」六条）。

期望与判定都从冻结捕获 `dom-1440.html` 算，代码在 `guidance-expectations.mjs`：不读 model、不 import 引擎、不渲染。**案例门禁与独立入口共用这一个模块**，所以门禁不可能持有一份与验收入口相矛盾的源文读法；两者各自写自己的 verdict 与 exit 码。独立入口 `accept-guidance-answers.mjs` 在两种表现政策下各读一次，政策不一致就 exit 2 上报而不裁。

读数：绿臂 `ok:true`、两项 `passed`、`problems:[]`。**三条红臂都实跑**，且都对被测改动敏感、都指名：`--red-arm-qualifier`（重烘一页、只把可见工期里的 `at least` 去掉，模型仍合法）→ exit 1，`"at least 5 working days" is not readable anywhere on the page`；`--red-arm-owner`（把回寄费那句挪到 `How long it takes`）→ exit 1，`"between £6 and £42" sits under "How long it takes", but the frozen source states it under "Fees"`；`--red-arm-split`（三句一字不改，只把护照那句挪出可选性正文）→ exit 1，并逐句打出它们现在落在哪：`"You do not need to do this" is readable under optional-uk-registration ("Register a birth abroad with the UK authorities")`、……、`"You can still apply for a UK passport …" is readable under processing-time ("How long it takes")`。第三条是第一项声明唯一的失败形态（三句都在、字也没错，只是不在一处），前两条碰不到它。门禁侧另有一条同形态的反向探针（直接在渲染出的段落上删下限，再切政策重渲还原），并核对过还原后 `verify().ok` 仍真。

门禁读数 `{"ok":true,"checks":14,"scenarios":8,"websitePassed":true,"unverified":0,"verdictReason":"every declared task passed and none was left unverified"}`；`prototype-checks.json`（9316 `2dea7c5a288a5170`）里 `taskVerdict.counts` 为 `{total:2,passed:2,failed:0,unverified:0}`，两条任务各自带 `policies:{reading,analytical}` 两档读数、详细的 `anchors/phrases`、`owner` 与 `occurrences`。**两档都记而不是取最后一遍**：先前那版让后读的一档覆盖前一档，第三人从文件里看不出另一档是不是也过了。

本案例改动文件：`declared-tasks.json` 1695 `3ccbd30cc9d9797e`、`accept-guidance-answers.criteria.md` 5962 `354625bd4c9b4892`、`accept-guidance-answers.mjs` 9721 `efc57b9bf24d1ad9`、`guidance-expectations.mjs` 10288 `8bc39c9064088834`、`check-prototype.mjs` 23148 `0a6214d47fd2b539`。**`prototype.html` 134284 `ccce68aa674a7cd4` 与 `model.json` 6829 `967809e2efdb7a8c` 逐字节未变**——这单只加了判据与判定，没动交付页，也没动语义内核。回退即删除上述四个新文件并把 `check-prototype.mjs` / `docs/current-state.md` 回到前一版；不需要重烘。

本轮波及面（实跑）：`semantic/verify.mjs --check-only` **279 通过 / 0 失败 / 0 skip**，尾行 `Source checks passed; the deployed bundle pointer is unchanged.`。`guidance-expectations.mjs` 是案例目录内的模块，不进引擎、不被其它案例引用，所以另外四例的门禁不需要重跑也不需要重烘（文件未变：sspai 8354 `626c852911304f6e`、linear 19059 `d326d737aaafd740`、huawei 15462 `6556113449424a2a`、stripe 32280 `08a5965679343bcc`）。五例的交付页与 `model.json` 本轮一个字节都没动。

**五个开发案例现在全部说得清「它应该完成什么业务任务」**：Linear、Stripe、华为、少数派、GOV.UK 在真浏览器里都能算出 `websitePassed`。**五个现在全部为 `true`**，`unverified` 全为 0。Stripe 的状态变过两次，两次都是真读数：`#1420` 的 `false` 是因为当时引擎表达不了跨记录适用集（两个同时成立的条件落在两条记录上，记录内合取必然为空），`#1428` 补上「满足任一」连接词后回到 `true`（见下文 #1428 段）。这仍不等于整站业务验收，每例的结论只覆盖它宣言的那几项。
**五个开发案例现在全部说得清「它应该完成什么业务任务」**：Linear、Stripe、华为、少数派、GOV.UK 在真浏览器里都能算出 `websitePassed`。**五个现在全部为 `true`**，`unverified` 全为 0。Stripe 的状态变过两次，两次都是真读数：`#1420` 的 `false` 是因为当时引擎表达不了跨记录适用集（两个同时成立的条件落在两条记录上，记录内合取必然为空），`#1428` 补上「满足任一」连接词后回到 `true`（见下文 #1428 段）。这仍不等于整站业务验收，每例的结论只覆盖它宣言的那几项。

**#1446：一个数值字段上的区间。** 实测（不是推断）「参考起价在 3000 到 6000 之间」这种最普通的问法当时写不出来——`{price:{gte:3000,lte:6000}}` 与 `{price:{between:[…]}}` 都直接抛 `Expected one finite numeric query comparison`，因为一个数值字段只容一个算子，而读者控件按字段去重、同一个字段开不出第二行。判据先落盘在 `benchmarks/cases/huawei-cn-consumer-phones/accept-price-range.criteria.md`（含六条「什么算我错」），随后 `core.mjs` 加 `between`（`RANGE_QUERY_OPERATOR`，两端**闭区间**，`low>high` 报错而不是返回空集），`queryOperators` 只对 `number` 加这一个算子，`span` 不动。华为声明面加第三条任务 `filter-catalogue-by-price-range`，独立入口 `accept-price-range.mjs` 只读冻结源 DOM、五个区间双向比对。读数：五臂全对，`websitePassed` 保持 `true`。

**#1450：同一个字段上的两个取值。** 上一段收尾时我把「最自然的那句业务问法」写成了结论：少数派与 Linear 上读者真正会说的是「**替换或反色**」「**Product 或 Features**」——一个字段、两个值。当时实测写不出来：`{method:['replacement','inversion']}` 抛 `Query requires finite scalar values`，而页面上加第二行时该字段选项 `disabled`（控件按字段去重）。这不是案例缺任务，是引擎缺词，而且 `#1428` 的连接词补不了它（`any` 组的是**不同字段**）。

**这一格更正了一条旧说法。** 之前的记录写的是「其余四例缺跨记录收集任务，不是引擎能力问题」。那半句在 sspai 与 Linear 上是**错的**：这两例确实是被引擎挡住的——一个字段两个取值写不出来，而控件又按字段去重，读者连试都试不了。是补了引擎才立得起任务，不是先有任务再发现引擎能答。huawei 的区间同理。所以现在的分档是：**三例的缺口在引擎（已补），GOV.UK 的缺口在案例自身（无 collections，正当做不到）**。

判据先落盘在 `benchmarks/cases/sspai-com-post-102392/accept-multi-value.criteria.md`（含六条「什么算我错」）。引擎侧：数组值只对 `text`/`reference`/`boolean` 开放，每一项按该字段**已有的单值语义**回答（reference 比可见标签、text 保持词边界规则、boolean 比等值），任一成立即命中；`number`/`span` 上的列表被**明确拒绝**，因为一个字段两个数已经是区间（#1446），那会是同一问题的第二种拼法。命中理由逐行指名**是哪一个值**把它带进来的，不把数组当关键词印上屏。控件侧：行内多一个「或者…」按钮，多出的取值仍在**同一条件**里（不是第二行）。

两例各立一条真声明任务，独立入口从冻结源算：少数派 `find-parameters-for-either-method`（`accept-multi-value.mjs`，期望来自 `transcriptions.json`，3/3 全对）；Linear `collect-resources-for-two-groups`（`accept-group-pair.mjs`，期望来自 `resourceGroups`，15/15 全对，另 25 条他组条目不得出现）。两例 `websitePassed` 保持 `true`，`unverified` 为 0。门禁 **294 pass / 0 fail**（289→294）。

**这一格的自查错**：① 第一版红臂打错了分支——`method` 是 reference 字段，走的是关键词比对，而我把数值分支弄坏了，于是红臂「通过」了，那是赤裸的自欺；改打正确分支后立即翻红并指名缺 `invert-parameter`。② 数值字段的列表一开始被我**静默接受**了（守护测试抓出来的），已改成明确拒绝。③ 独立入口一度把读者陈述的可见标签（「替换」）与内部记录 id（`replacement`）相比，判据错不在功能。④ 页面表达式里我用箭头函数写对象方法报 `Unexpected token ':'`，改为在 Node 侧做归一化——**量具出错时先怀疑量具**。敏感性证据两份，打的是不同的东西：`.scratch/1450/break-multivalue.mjs` 把多值退化成只看第一项，5 条守护里 4 条翻红；`.scratch/1450/prove-linear-red.mjs` 用同一退化重烘**真实交付页**后跑 linear 案例门禁，结果是只回 6/15、`websitePassed` 翻 `false`、且**只**翻 `collect-resources-for-two-groups` 那一条，另两条不动；恢复后全绿。后者是必要的，因为前一份只证明守护单测敏感，而声明面的判据是另一条路径——最初我只有行数计数器当证据，那不够。

**组合已验证**：多值与连接词叠加不是猜测。真实模型上 `any` + 列表回 3 行、`all` + 列表回 2 行；`any` + 区间回 18 行、`all` + 区间回 4 行——两种连接词给出有区分的读数。守护写进 `multi-value.test.mjs` 第 5 条，并用两种退化验过它会红：把列表换成只看第一项，以及把列表换成恒真（后者正是「列表被拆成多个条件」这类缺陷的形态）。

**仍然成立的限制**：这一格是「同一字段取多个值」，仍不等于「读者陈述自己的情形」。该目录目标要求的是「真实业务任务被完成」，而每例只能判它自己宣言的那几项。五例里真正用上跨记录/多值表达的现在是 stripe（`any`）、huawei（区间）、sspai 与 Linear（同字段多值）四例；GOV.UK 是 discourse 且 `collections:[]`，判不到记录字段，这是正当的做不到。
这一格里我自己错了三次，都发生在量具上：① 第一版区间端点选了 3000/6000，而源价里没有这两个价——闭区间规则实际没被测到，改成 3399/5499（源里各有多台）；② 第一版拿 `--red-arm-upper` 清空上限，页面自检直接拒绝输入，走不到判据，改成「声明成 `gte` 只看下端」这种页面自洽的失败形态；③ 独立入口判的是**已烘页面**（JS 内联），所以单改 `core.mjs` 不会让它变红——真正的敏感性证据是 `.scratch/1446/negative-engine.mjs`：同深度副本里退化引擎再重烘，同一入口判红并指名超集行。另外量具抓到两个真缺陷：上限输入原先不触发重读（填了上限答案不动），以及区间无效时页面把上一轮的行留成看似答案——两者都已修，后者让状态行明说「下面显示的不是这些条件下的结果」。

**#1439：连接词在真实模型上被断言，并撞出一个真缺陷。** `reader-query-browser-check.mjs` 的 phone 分支原先只验默认路径。补断言时发现：`obligations(plan)` 会把 `match:'any'` 当义务，但 `projection.observe()` **从不从页面回读它**，于是读者选了「满足任一」后 `autoFEReader.verify()` 必然报 `match: semantic obligation mismatch`。#1428 的读数没撞上这条，是因为它走的是案例入口自己的比对。修法是让连接词上屏可回读（证据块新增 `match`），不是弱化义务。敏感性证据 `.scratch/1446/prove-connector-inert-red.mjs`：让 `any` 上屏但不生效（页面自检仍通过），新断言红并指名 `choosing "either" must return at least the rows of "both"`。
修复过程中我自己弄错过三次，都记在这里：第一版 `OPTIONALITY` 用句子边界正则，源文那条 colon-list 没有句号，锚点把整段吞成一句永远匹配不上的期望——读数因此红了，改的是切片方式而不是判据；抽模块时两次把 `negCandidates` 的收集行/`chosen` 的定义行截掉，`#879` 探针一度掉进「跳过」分支并假绿一次、随后 `ReferenceError` 暴露——两次都是我用行号范围覆盖时选错区间造成的，不是逻辑错。

**「差额落在某条记录的某个字段」这句话本身有边界：当案例没有 records 时，差额落在「没有 records」本身**，此时任何记录级检查都判不到，绿是「无话可说」而不是「判过没问题」。GOV.UK 登记说明正是这一形状，所以它的声明任务只能判**正文与归属**（哪句话在哪个标题下、限定词在不在、同一组里是不是只出现一次），判不到任何记录字段（见下文「GOV.UK」段）。

对照工具保留原站与生成结果，五例十个场景、20 个截图组合，21 项工具检查通过。构建绑定来源、生成器、检查程序及图像身份；不把工具通过计作网站通过。运行 `node benchmarks/build-exhibit.mjs`、`node benchmarks/serve-exhibit.mjs`，本地入口 4189。

来源限制继续保留：36氪验证码；Bilibili 三页和淘宝的证书／连接问题；Airbnb 主体稀少、Grafana 入口变化、华为两个旧搜索地址 404。小米手机设备与宽布局视口分别记录。不得凭 `mi15` 文件名推断产品变化；其原意图本来就是净化器。GOV.UK 原策展本来就是办理说明，不能误称国家选择流程。详见 [来源诊断](../benchmarks/browser-source-status.json)。留出集已登记 6 项，尚未取内容。**候选已有两份冻结件**（2026-11-21，均由开发案例冻结而成，不是留出集内容）：第一件 `benchmarks/candidates/huawei-cn-consumer-phones-2026-11-21/`（判「参考起价 ≤ 预算收窄目录、未列价不当已知价」，54 卡）；第二件 `benchmarks/candidates/stripe-com-pricing-2026-11-21/`（判「每行收费数字集合与来源双向相等」，67 行、106 个数字全等，规则按（单位,数值）签名比而非文本比）。第一件的入口如下：`benchmarks/candidates/huawei-cn-consumer-phones-2026-11-21/`，入口 `node .../judge.mjs`，`MANIFEST.json` 逐件 size+sha256（含它 import 的四个 harness 模块）；改冻结件任一字节则入口在身份步以 exit 1 报出文件名与两版摘要。冻结只证明「这份交付当时算出的判定可被第三人重算」，不证明它对新案例成立。

**#1402：一条现有规则没覆盖过的业务任务（stripe「这笔交易怎么收费」），红，且指名到层。** 判据先落盘 `benchmarks/cases/stripe-com-pricing/accept-charge-scenario.criteria.md`（写定于任何读数之前，含「什么算我错」六条，并把「跑不了」单列一档）。任务取自 `case.json` 的 `stories[2] interpret-charge` 与 `obligations` 的「分项分别解释；来源不支持时不创造计算公式」：**给定一个交易情形（国际卡、需货币兑换、非手输卡），读者能否得到属于该情形的费率构成**。五例此前没有任何一例判过这件事——它们判的都是「按词/按产品把行查出来」。

读数（入口 `benchmarks/cases/stripe-com-pricing/accept-charge-scenario.mjs`，交付页 186341 `3ecfc272bb14fd99`，exit 1）：**E1a「能落到含该情境的行」= 是**（`产品=Payments` ＋ `收费与适用条件=国际银行卡` 两条条件，得 `显示 1 / 67 条资料`、`query={"product":"Payments","pricing":"国际银行卡"}`）；**E1b「返回的答案是否已按情境切分」= 否**（那一行的 `pricing` 仍是 `2.9% + US$0.30 … + 0.5%手输 … + 1.5%国际 … + 1%货币兑换` 整串，哪几项适用于本笔交易仍需读者自己从文字里拆）；**E1c「两个事实能否同时提出」= 否**（同一字段不能用两次，且两个事实都落在 `收费与适用条件` 上）；E2「不适用的那条可区分」= **是（靠读，不能靠问）**；E3「没有凭空合计」= **是**（源文里「总计/合计/总费率/最终费率/总成本」0 处；唯一的 `5.99%` 是 Klarna 自己的费率，不是合计）。

**这一格我先判错过，改正的过程本身就是记录：** 第一版 E1 写的是「没有任何控件能让读者陈述情境」，依据只是「把每个 task 的查询字段名列了一遍，没有一个是交易属性」。后来我专门去试反例（`.scratch/probe-e1-precision.mjs`）：加第二个条件行就能精确落到那一行——所以“读者问不到”是假的。判据与入口都已改成先量后判：**E1a 实测为能，红只能落在 E1b/E1c**。这一步必须留痕，因为「列出字段名就断定问不到」正是我自己在别处反复抓的那种假结论（读代码当结论）。

**量具自检，两臂都实跑且各只翻自己那一项**：`--red-arm`（把「手动输入的银行卡」改写成「适用于国际银行卡」再重烘，模型仍合法）→ E2 翻 `false`、exit 1、指名那条附加费；`--red-arm-total`（在交付页注入「您的总费率：5.9%」）→ E3 翻 `false`、exit 1。这一条是必需的：E1 在交付页上结构性为红，所以「整轮跑红了」本身不能证明 E2/E3 的量具有分辨力。中途我自己错过两次并已改正：第一次在 `find-product-fees` 档读附加费集合，那一档根本不渲染它，读到空数组而把 E2 判红（错在量具站错了房间）；第一次红臂改的是国际卡那条，而 E2 判的是手输卡那条，读数报「不敏感」是**对的**——错的是臂。

**归因实验（`.scratch/probe-boolean-capacity.mjs`，只在内存里改模型，不落盘、不改案例）**：给 `card-surcharge` 加三个 boolean（国际卡／货币兑换／手输）并按源文措辞填值，第一次构建被引擎拒绝，理由是 `$.tasks[3].fields: unknown property: internationalCard`——**因为没有任何 task 以 `card-surcharges` 为主语**，这集合只作为 `understand-pricing` 的 evidence 出现，读者控件永远轮不到它。在内存里补一个主语为 `card-surcharges` 的 task 之后：模型合法、控件渲染成「是/否」下拉、选「是」得 `plan.query={"internationalCard":true}`、`显示 1 / 3 条资料`、只返回 `1.5% 适用于国际银行卡`。**所以引擎能按情境筛选；缺口在这个案例的模型**——源文那三行条件从没被建成可问的字段，附加费也没有属于自己的业务任务。红的准确写法是「案例模型没把费率各自的适用条件表达成可问的东西」，不是「引擎不具语义泛化」。引擎对 boolean 的支持本来就在（`github-com-login`、`stripe-docs-payments` 已在用），这条任务没有为它新写任何推导。

这条任务**故意没有入 `declared-tasks.json`**：一旦入了声明面而判红，该案例 `websitePassed` 会从 `true` 变 `false`，那是改变五例对外读数的选择，须用户裁。本单只交出「做不到 + 指名到层」。

**#1416/#1420：把上面那条红做到模型侧，结论是「单条件绿、组合情境红」。** 上游裁定：先修 E1b/E1c 再入声明面，做完无论绿红都入，让 `websitePassed` 按真读数走。三步都在模型侧，引擎未改：`build-model.mjs` 里 (a) `card-surcharge` 概念多了三个 boolean，标签就是源文那三串条件原文（`适用于国际银行卡`／`如果需要货币兑换`／`手动输入的银行卡`），(b) 每条附加费记录对**自己**那串条件答「是」、其余答「否」（判据是**与源文措辞相等**，不是关键词表，也没有任何代码知道「国际」意味着 1.5%），(c) 新增主语为 `card-surcharges` 的任务 `which-surcharges-apply`（「我的交易会被加收哪些费用」），于是读者控件第一次轮得到这个集合。交付页 187147 `9091c15037f40350`、`model.json` 80849 `cd1325c2bd846b2e`。

读数（入口 `accept-charge-scenario.mjs`，exit 1）：**E1a 仍为是**（落到含情境的行）；**E1b 由红转绿**——单独陈述任一条件，只返那一条附加费、且该行自己的费率与条件分开可读（`适用于国际银行卡` → `1.5%`，`如果需要货币兑换` → `1%`）；**E1c 仍为红，但红的位置换了**——两个条件行**能同时提出**（`query={"applies-1":true,"applies-2":true}`），可是返回 **0 行**。原因是结构性的：可适用的两条附加费是**两条记录**，而查询是在**同一条记录**的字段上求合取（`semantic/core.mjs:263`），所以「国际卡 AND 需兑换」永远凑不出并集。E2、E3 仍为是。

**入口量具我自己错过一次并已改正**：第一版 `askClause(1,…)` 在设第二行时重新点了一次任务按钮，把第一行清掉，读数因此显示「1 行（只需要货币兑换）」——那是我的操作把两条件退化成了一条。改成只在设第一行时重置、第二行只点「添加条件」，并让「没有第二行」直接报错；改后读数才是真正同时两条件的 0 行。这条记在这里，因为「1 行」与「0 行」对结论意义完全不同。

声明面按上游要求**分开写**：`declared-tasks.json`（当时的读数 2462 `e3d6b47e843e4cd7`；**现已过期**，2026-11-22 复核当前为 3042 `463851917e3d4434`，#1590 订正 `charge-composition-for-a-stated-scenario` 的 `expects` 一句后为 **3042 `463851917e3d4434`**，四条任务 id 与 purpose 未动）里新增两条任务——`which-surcharges-apply-to-one-condition`（单条件，**passed**）与 `charge-composition-for-a-stated-scenario`（组合情境，**failed**，证据里写明「两条规则是两条记录，AND 凑不出并集」）。案例门禁 `check-prototype.mjs` 35993 `9395a9609059d292` 用同一对读数产生 `taskEvidence`，再交 `website-passed.mjs`，尾行读数是 **`{"ok":true,"checks":19,"scenarios":40,"websitePassed":false,"unverified":0}`**，`taskVerdict.counts={total:4,passed:3,failed:1,unverified:0}`。**`websitePassed` 由 `true` 变 `false` 是本轮的真结论，不是回归**：声明面变严了，而组合情境确实答不出来。

**哪些是源文直接支持的、哪些是我新写的映射**（上游要的分界线）：分项存在的三条、各自的百分比、各自的条件措辞、基础费率与其计费基数，全部逐字来自冻结捕获；`applies-i` 三个字段的**命名**取源文原话，取值只做「这条记录的条件措辞 == 这个字段的名字」的相等判断——**没有**任何「国际卡 ⇒ 1.5%」「需兑换 ⇒ 1%」的映射，也没有为这个案例写的专用推导。唯一由我决定的是「把条件拆成可问的 boolean」这个建模范式，以及给附加费一个自己的任务；这两条是通用能力（引擎本来就支持 boolean 查询与多任务），换个案例同样能用。

**引擎侧发现（#1428 已修，留痕）**：布尔查询命中时，页面把理由写成「因「适用于国际银行卡」包含「true」而列出」——`ui-text.mjs:30` 的模板给所有非数值条件用同一句「包含」，布尔值 `true` 因此漏成机器词。它不影响任何判据，但对读者是句错话；改它属于引擎侧（`core.mjs:282` 对 boolean 也要产 reason、`ui-text.mjs` 要有「是／否」的说法），不在本轮模型侧范围内。→ **#1428 已修**：布尔改为按值相等回答，理由说「因「…」为「是」而列出」，不再印 `true`（见下文 #1428 段）。

**这条任务现在算不算「引擎在表达意图」**：单条件那半算——读者说的条件名就是源文的条件措辞，引擎按值筛选，没有为案例特制任何东西；组合情境那半**不算**，因为它的失败不在于模型缺字段，而在于查询语言只有记录内合取，表达不了「这几条各自适用、合起来构成本笔交易的费率构成」这种跨记录收集。下一刀若要做，应该做通用表达（跨记录的条件收集，或「适用集」这种一等概念），而不是给 stripe 再配一条推导。→ **#1428 已按此做**：连接词 `all`/`any` 是查询语言的一等属性，`all` 仍为默认，组合情境转绿。
## 接下来的执行重点

**先完成已有案例的业务验收，再按真实缺口扩展引擎。** 负责人是当前 agent，不需要用户管理任务。GOV.UK 登记说明的**声明任务面已于 2026-11-22 立起**（见上），下面这次 2026-11-21 的 9 条外部标准核对仍然成立，但它当时不产生 `websitePassed`，现在也不再是判定该案例的唯一依据：

登记说明于 2026-11-21 做过一次：以冻结源捕获写定的 9 条外部标准（早于打开产物）逐条核对，9/9 答对，三条灵敏度对照（改 £150／删 at least／区间改固定价）都能如实读回，1440 与 390 两宽度逐字相同。**但结论只能记「按外部标准读得对」，不能记「业务上被独立判对」**：该案例没有 collections，第 16 条判到 0 条记录；9 条答案全在 statements 的整段里；其门禁仍有两处是逐字包含式（`:8`、`:24`），换个同义整段会红、多加一句不带数字的源文外句子会绿。所以它是「没人去改它」，不是「改不动」。证据 `.scratch/1119/REPORT.md` §④；外部标准 `.scratch/1119/BUSINESS-STANDARD.md` 2842 `e82d3bc63ed7d0f4`。

**「把六段陈述拆成记录级」这个设想已经实测过，只成了一半，不要再当成既定的下一步。** 手写候选把四项事实各自落成一条记录的一个带单位字段（£150／每份 £50／£6–£42／至少 5 工作日），第 16 条读数从 `judged=0` 变成 `judged=4 skip=0`，重烘面没有变化（候选在 `.scratch`，提交产物未动）。能判红的是**多出来或改错的方向**：£150→£120、£6–£42→£24、只改下界 £6→£9、只改上界 £42→£60、£150→€150、追加源文没有的「minimum charge £20」，六条全红；正常改写四条全绿（`GBP 150`、`50 pounds each`、en dash 区间、`between … and …` 重排）。**判不出的是丢掉的方向**：区间砍成单值 £6 或 £42（N7／N8）仍绿，`per certificate`→`total`、`at least` 删掉也仍绿——检查只问「记录里的数在不在源文里」，不问「源文里的数在不在记录里」，也不把不含数字的限定词当作字段身份。缺的观测量是「同一字段内的数值集合双向相等」与「限定词进签名」，这已超出当前检查的形态，不是调阈值能解决的。两条读数方法上的教训一并记下：候选能不能被这个构建器产出尚不具备（`collections:[]` 是硬编码），所以候选不是案例物；以及 **`ok=true` 但 `judged` 少于记录数不是绿，是缺判**——第一版候选把源文整句当字段值，篡改后归属找不到、整条 skip，五条负对照全部假绿，只有把 label 换成小节标题才暴露。证据 `.scratch/1119/followup/REPORT.md`（判据 3045 `889e486d3cd4557d`，写于读数前）。

修正记录方法：生成器中的 `remaining` 不是独立验收；其中仍有已被后续检查覆盖的事项，以及“外部服务继续办理”这样的刻意边界。不能把交接边界当成必须克隆外部服务的缺口，也不能据此提前判定通过。将这些记录与实际证据逐案对齐，避免只累计内核功能而始终没有完整案例。

后续仍需审计其余原清单、完整故事与专业体验；按原站实际对比任务决定任选对象、同字段区间等是否需要表达演化；统一阅读与责任工作台的必要能力。真实来源不可用的项目保留缺口，不绕验证码／TLS，也不换样本消除义务。候选成熟后才冻结并检查未参与开发的留出样本。

## 运行与保留

启动及接入见 [semantic/README.md](../semantic/README.md)、[ADAPTER.md](../semantic/workflow/ADAPTER.md)。源码演示：4191 为明确录制的文章检索，4192 为少数派动态阅读，4193 为华为目录及组合查询；它们与旧 0.8 演示及原数据分开。新只读会话位于 `.cache/publication-sessions/`，检索会话位于 `.cache/article-search-session-recorded/`。用户暂停本地 GPU 依赖工作的约束仍有效，所有浏览器显式 `--disable-gpu`，不安排 GPU 重试、预约或训练。

0.8 当前包身份仍为 `55324d1d9a48b952d63413ce3e2c7c036970f59648cf7df018ef10628311e5f0`；原借用、报修、预约三份状态及包指针的哈希持续核对，不重置或改写归档。重要真实失败保存在 `semantic/evidence/failures/`：身份入站竞态、数值未知混淆、动态素材原先拒绝，以及本轮 JSON 字面量吞掉 `__proto__` 属性的[可运行复现](../semantic/evidence/failures/inline-json-2026-11-13T11-35-14.270Z/reproduction.html)。当前离线阅读与实验台共用 JSON 数据嵌入修复，历史原件保持不变。

本次状态归档因未等待复制终态而误存新摘要，已从删除事件完整恢复原 27877 字节，并核对此前 74 行独立读取：[恢复证明](evidence/history-recovery-2026-11-13.json)。依赖操作必须先确认上一进程结束；归档先核对副本字节，再替换入口。该失误未修改业务数据、源码或验证产物。

**#1428：把这条红做在引擎的通用表达上，组合情境转绿。** 上游把选择权交回本目录，要求「跨记录适用集」要么做成通用能力、要么指名卡在哪一处。选前者的理由：`core.mjs:263` 的层因不是词表也不是建模——**查询语言缺少一个连接词**。当两个同时成立的条件落在不同记录上，记录内合取必然为空。补一个连接词，五例里所有「读者陈述情形 → 拿到各自适用的分项」都走同一机制；只修 match-reason 的措辞则一点也动不了这一条。

改动（引擎侧，案例未获得任何专属推导）：`semantic/core.mjs` 加 `QUERY_MATCHES=['all','any']` 与 `compile(model,task,query,{match})`，谓词改为 `answersPredicate` 数组，`all` 用 `every`、`any` 用 `some`；**默认 `all`，`plan.match` 只在 `any` 时才出现**，所以既有 query 形状、计划义务与页面字节零变化。`semantic/reader-query.mjs` 加连接词选择框（`[data-reader-query-match]`，模板默认 `all`、只有两行条件时才可用、`verify()` 会核对屏上选择与实际 `plan.match` 一致）。`semantic/projection.mjs` 与 `ui-text.mjs`：布尔命中理由改说「因「适用于国际银行卡」为「是」而列出」，不再把机器词 `true` 印给读者。

读数（入口 `benchmarks/cases/stripe-com-pricing/accept-charge-scenario.mjs`，交付页 191920 `dfa8469c69e89473`，exit 0）：**E1a 是；E1b 是；E1c 转绿**——读者在两行条件上选「满足任一」，恰好返回源文那两条（`如果需要货币兑换 1%`、`适用于国际银行卡 1.5%`），每行各写自己因哪一条被列入。**反向对照也在同一次读数里**：连接词未动（`all`）时同样两条件仍返回 **0 行**，`defaultRows:0`、`connectorBeforeChoice:"all"`——默认语义没被改软。E2、E3 仍为是。

声明面：`declared-tasks.json` 四项不变，`charge-composition-for-a-stated-scenario` 由 failed 转 **passed**，`websitePassed` 由 `false` 回到 **`true`**，尾行 `{"ok":true,"checks":19,"scenarios":40,"websitePassed":true,"unverified":0}`。这个 `true` 有两道独立证明不是橡皮章：① 入口新增 `--red-arm-connector`，把页面的连接词控件摘掉（模型合法），E1c 翻红且只翻 E1c，指名「页面没有让读者选择条件如何组合」；② 受控负向（`.scratch/1428/negative-face.mjs`）在模型层摘掉「货币兑换」这一条可问字段后重烘，页面仍自洽、`validate().ok` 仍真，声明面翻 `false` 并精确指名那两项。

**这一格仍是「取到」而不是「理解」**：引擎不知道国际卡、兑换或附加费，它只知道自己被要求「满足任一」；读者必须自己在屏上选这个连接词（模板默认仍是「同时满足」，任何案例都无法替读者预选）。分项哪几项适用，仍由每条记录对**自己那串源文措辞**答「是」得出，没有 `国际卡 ⇒ 1.5%` 这类映射。


**2026-11-22 少数派判到了「读者拿自己的照片来要选方法」这一格，并判出一处上游转写漂移（#1513）。** 此前三条声明任务都只判「把哪些行查出来」，都隐含「读者已经知道要问替换」。真实读者是先有图、后有方法名。新判据 `accept-adaptation-choice.criteria.md` §1–§6 冻结体 7663 `229bf2719d490fb5`（写定于入口存在之前；追加 §7 读数后整份 13984 `f03372cc93cd0f15`），入口 `accept-adaptation-choice.mjs` 16292 `db1ef9b95b5c5090`，期望只从 `artifacts.json` 的题注与冻结 DOM 正文算。
**旧页第一次跑就红**：页面有替换的行与字面，却没有一句把「彩色照片」连到「替换」；更深的原因是模型把来源的措辞写反了——冻结原文对**两种**方法都只说「**一般适合**」（`proseRecommendsChoosingAMethod: 0`、`proseSaysGenerallySuits: 2`），「**特别适合**」只出现在反色的**语法图**里，而 `invert-method` 写成「原文及示例图**特别推荐**」、`replacement-method` 写成「原文**一般推荐**」。`transcriptions.json` 里 `invert-parameter.usage` 也把图上的「特别适合」记成了「特别推荐」——我亲开原图核对，图上首行逐字是「特别适合『黑/白/灰』类型的图片」。**这是转写错、模型照抄、页面照印的三跳漂移**，此前三条任务都判不到，因为它们只看行集与字面。
**修的是被判断的页面，不是尺子**：`build-model.mjs` 11900 `6e9d9438e8a91356` 两句改为来源原话（并点明「题注」与「语法图」两个说话人，`特别` 只以引语出现）、`transcriptions.json` 1128 `f387e1743979e2de` 按原图改为「特别适合」。终态 exit 0，三规则全绿。
**两条红臂红在不同断言上**：模板句臂（「黑白灰图片用反色方式。」）只在 `rule 2 (basis)` 红——这是本单核心证据，一个关键词回填器行集、字面、`verify` 全对却过不了语义那一关；去掉「可选」臂只在 `rule 3` 红。第一版 `rule 1` 也把「说没说适合」写进去，两条臂曾红在同一理由（=空臂），已把可达性与措辞分开。
**不变量**：已签三任务复跑全绿（lookup 2/2 与 2/2、multi-value 3/3）、案例门禁 `websitePassed:true`、全门禁 `pass=306 fail=0 skipped=0`（与改动前同数 ⇒ 未新增恒绿 check，新入口是独立入口不入清单）。亲开 1440/390 两宽，`overflow:0`、`verify:true`。
**未足**：只判到「页面把依据与字面给全了」，没判「读者按此真的会选对」——后者要真人或独立判断器，零付费无真人确实验不了，缺的是「谁、在什么时机、拿哪张图来问」。另外「转写→模型→页面」三跳的措辞升级在**其余四例是否也存在，未查**。

**#1513 已 commit（`3286d1f`，未 push）。** 少数派「我这张彩色照片用哪种方式」判据与入口落盘：判出一条真实缺陷**不是文案**——冻结原文对两种方法都只说「一般适合」，「特别适合」只在反色的语法图里；而模型的**转写**把图上字记成「特别推荐」，模型照抄、页面照印。已修转写与两句模型文字，尺子未动。两条红臂各红在不同断言上（模板句只红 `rule 2 (basis)`；拿掉 `可选` 只红 `rule 3`），全门禁 `pass=306` 与改动前同数。**仍未足**：只判到「页面把依据与字面给全了」，没判「读者按此真的会选对」（零付费无真人确证不了）；且同一「转写→模型→页面」升级形状在其余四例只在 sspai 修了。详见判据 §7 与 `docs` 上文。

**#1544：内容对 ≠ 用户能找到——窄视口下「选哪条路」到答案要翻两屏。** 监督在真机 390×844 复核：事实与语法都对（彩照应选替换、`darksrc=xxx.jpg`、`darksrcset` 只在高清屏可选、无横向溢出），但彩照适用性那句在**视口 y=1733（2.05 屏）**、普通图那行语法 y=1977。因此把结论拆成两句并分开写：**签「这一页把支撑选择的内容给全了」，不签「手机上能迅速完成这次选择」**。

根因不在文案，在**引擎的阅读顺序**：`semantic/discourse-projection.mjs` 的 `nodes` 把「只限定焦点」的陈述抬到焦点之后、所有解释之前。对「理解与选择方法」而言，`tool-scope` 只是限定，`invert-method`/`replacement-method` 才是解释——**边界排在内容之前**。另经实测：**改 `model.json` 里 statements 的先后完全无效**（答案位置 1733 一点没变），因为顺序由关系算出而不由数组算出；这条诱人的错法记在这里。

改法：给那行排序加一个谓词 `onlyBoundsFocus`（限定焦点**且不解释**焦点的陈述排到解释之后）。没有媒体查询分支、没有去掉任何内容、没有改匹配语义。读数：390×844 下答案句 `1733px/2.05 屏 → 1502px/1.78 屏`，语法行 `1977px/2.34 屏 → 1746px/2.07 屏`；1440 下 `2195px/2.44 屏 → 1934px/2.15 屏`。**必须照实说：1.78 屏仍超过一屏**，本单签的是「边界不再排在内容之前」，不是「能迅速完成」。另一条已实测的可执行路径（不作为验收替代）：390 下「相关解释」折叠标题在 677px（首屏内），展开后「替换」跳转在 701px，点它答案落在视口 `top=97px`。

新判据 R4 判的是结构（谁先被读到），与像素无关，因此任何宽度都成立；像素只作为现象记录。红臂 `--red-arm-order` 把纯限定陈述挪回前面（模型/关系/来源/页面自检全不动，`verify()` 仍 `true`），exit 1 且**唯一失败理由是 R4**，并复现监督那一版的 `1733px`。同类页验证是同一段代码生效而非特调：stripe `understand-pricing` 顺序 `['pricing-choice','regional-scope','card-payments']` → `['pricing-choice','card-payments','regional-scope']`；linear 与 GOV.UK 因无「只限定焦点」的陈述**逐项不变**（用改动前/后引擎分别渲染比对，不是「看起来没变」）。四例 `model.json` 逐字节不变，`prototype.html` 全变（引擎内联，与 #1319 同形——不许写成「四例未动」）。已签两条入口与四例门禁全绿，全门禁 `pass=306 fail=0`（同数 ⇒ 未新增恒绿 check）。

**#1571：同一页、两个读者请求——第一次判「两个答案必须不同」。** 到此为止的所有声明任务（含 #1513 与 #1544）都隐含同一前提：读者已经知道要问哪个字段。真实读者拿的是一张图，问的是「我这图该用哪个方式」。同一张方法页上两个请求语料相同、业务正确答案不同：**彩色 → 替换（题注「一般适合彩色图片」）**；**黑/灰白 → 反色（题注「一般适合黑/灰白图片」，另加反色语法图那句「特别适合…黑…白…灰」）**。

**改前读数（不是失败，是缺口）**：交付页 `0b7511f3c136afcc` 只有两个任务，`understand-adaptation` 是 discourse 无查询控件，`find-image-parameter` 四个字段里没有「适用图像」。两个请求落在**同一屏**、逐字节相同。按判据 §1 判红（行集与依据句都没被区分）。

**改在案例模型侧，引擎一字节未动**：`build-model.mjs` 13687 `180f87aee0e3e325` 三处——`adaptation-method` 加 `来源对适用图像的说明／题注原句／语法图里的说法` 三个字段；两条记录的值由 `suitability(method)` **从该方法自己的 `result` 题注与 `syntax` 图转写现算**（构建时若题注不再说「一般适合」或转写里没有「特别适合」就<b>构建失败</b>，不静默写空）；新任务 `find-method-for-image`（lookup，subject `adaptation-methods`）让控件第一次轮得到这个集合。**没有「彩色 ⇒ 替换」这类映射表。**

**终态（`21b49313a679c309`，588039 字节）**：彩色 → `["replacement"]`、黑/灰白 → `["inversion"]`，两行各带自己那条题注原句（`一般适合彩色图片`／`一般适合黑/灰白图片`），灰白行另带「语法示例图：特别适合用于黑、白、灰类型图片」，`特别` 只记在图名下，彩色行 0 处「特别」。判据 `accept-two-readers.criteria.md`（§1–6 冻结体 7788 `d2a052167c143d50`）+ 入口 `accept-two-readers.mjs` 15811 `5bfceb59443592ee`。

**三条红臂各自红在不同断言上**：`--red-arm-flatten`（两记录 `imageKind` 都改成「图」，模型合法、`verify()` 仍真）→ 两请求都回 0 行，**证明「分开」指在字段取值上**；`--red-arm-merge`（两记录共用一句 `适合不同图像`，行集仍不同）→ 唯一失败句是「答案用了同一句依据 = 只换了措辞」；`--red-arm-template`（依据句换成 `彩色图片用替换方式。`）→ 行集仍对、`rule1` 仍绿，只红在「不是来源原句」。**merge 与 template 第一版红在同一句话上，等于空臂**——把依据改成读 `[data-property=sourceBasis]` 格并把「两行同句」单列一条断言后才分开。

**量具自伤两次并已修**：绿臂曾同时打印 `ok:true` 与 `rule2.ok:false`（`gBasis` 错用 `cText`）；报告 `ok` 与退出码已改为「`failures` 为空**且**每条规则为真」，否则以后还会出现「规则红、总结绿」。另有一次运行在 `CDP WebSocket failed` 上失败，被如实写成「页面无法被询问」——那是浏览器启动失败，不是页面缺陷。

**不变量（实跑）**：`accept-parameter-lookup.mjs` `ok:true`（替换 2/2、darksrc 2/2）、`accept-multi-value.mjs` `ok:true`（3/3）、`accept-adaptation-choice.mjs` `ok:true`（rule1–4 全绿，390 下答案句 1548px/1.83 屏）；案例门禁 `{"ok":true,"checks":9,"scenarios":24,"websitePassed":true,"unverified":0}`（检查数仍 9 ⇒ 未新增 check，场景 16→24 是新任务的屏）；全门禁 `pass=306 fail=0 skipped=0`（与 #1544 同数）。

**仍未足（不许写成已覆盖）**：① 新任务**没有进 `declared-tasks.json`** —— 入了声明面而判红会让 `websitePassed` 由 `true` 变 `false`，这是改变五例对外读数的选择，须用户裁（与 #1402 同一取舍）；今天它是独立入口，不进门禁自判。② 来源没写过的说法查不到：`imageKind = 黑白` → `显示 0 / 2 条资料`，来源题注写的是「黑/灰白」；不扩词表让它变绿，作为边界上报。③ 它判的是「页面按读者自己的图给出不同答案并各带来源原句」，**仍不是**「读者按依据真的会选对」。

**#1601：空结果的提示指错了地方，而且不能单向掰。** #1590 收尾时留下的唯一用户面口子：读者同时说两个条件拿到 0 行，状态行却把他引向「查找」框（`queryEmptyHint`，一句共用文案，对单条件与多条件一样说），而他该做的是把「条件之间的关系」拨到「满足任一」。**但反过来错得更狠**：一律叫他拨连接词，在两条条件真的都不命中时是第二种误导——他拨了还是 0 行，会以为页面坏了。

**根因是提示只有一句话、而空结果有两种成因**，两种成因要求的动作相反。页面能不能分辨？能，而且不必发明判断：同一引擎算一遍「另一侧连接词会返回几条」即可（`compile(model,task,query,{match:'any'})`），那是**已经存在的通用能力**，不是给这个案例写的推导。

改动（引擎侧四处，逐字节列出）：`semantic/ui-text.mjs` 15437 `41625c0136b22828` 把一句 `queryEmptyHint` 拆成五条分支（单条件／拨过去有行／拨过去也没行／已在「满足任一」／页面前算不出时并列两种成因），中英各一套；`semantic/reader-query.mjs` 19516 `4c1f245a525c6b56` 在 `queryStatus` 里按「陈述了几条条件 + 当前连接词 + 另一侧条数」选分支，控制器新增可注入的 `countAlternative`，**没有注入时退回并列两种成因的写法，绝不猜方向**；`semantic/reader-app.mjs` 2481 `f96ab9f0a03ce5d0` 与 `semantic/workflow/reading-client.mjs` 11486 `87397c95daef50a5` 各自把 `countAlternative` 接到自己那份 model 上（离线页与动态页共用同一个控制器，两处都要接，否则只有一半页面会说实话）。**`core.mjs` 一字节未动**，默认连接词仍是「同时满足」，没有任何案例能替读者预选。

**两向实跑（交付页，只用读者控件，未改模型）**，入口 `.scratch/1601/two-way.mjs`（`--page` 可指向任意页）：
- **正例**（Pura 系列 × 参考起价 ≤1000：两个条件各命中、无一记录同时命中）：`all` 0 行 → 提示「……但满足其中任意一条的记录有 16 条：把「条件之间的关系」拨到「满足任一条件」就能看到它们」→ 照做 `any` **16 行**。提示里的数就是拨过去真会得到的数。
- **反例**（不存在系列 × 不存在型号：两条件都不命中）：提示「……把「条件之间的关系」拨到「满足任一条件」也一样是 0 条——要改的是条件本身」，照做 `any` **仍 0 行**，且提示**没有**承诺拨过去会好。
- **单条件**（一个条件不命中）：提示只说「换一项，或放宽它」，**不提连接词**——一条件时连接词是禁用的，提它就是让读者去按一个按不动的开关。

**红对照三条，红在不同断言上**：① 把交付页五条分支整体换回旧那一句（`.scratch/1601/red-prototype.html` 37311729 `dbf4ee432db38a91`）⇒ 只红「提示点名了连接词」这一条，另一侧不受影响；② 换成「一律叫他拨连接词」的有害版本（`always-flip-prototype.html` `76324a77b179ca96`）⇒ 红在**反例**与**单条件**两条上——这正是本单要防的那个方向，它是被抓住的，不是靠正例顺带过的；③ 仓库门禁 `reader-query-browser-check.mjs` 16980 `973e9ff8d4e33996` 新增一段同样两向的判断，**在旧代码上是红的**（`AssertionError: an empty conjunction whose rows exist under "either" must name the connector`），在新代码上绿（`{"ok":true,"checks":18,"scenarios":16}`）。
**量具自伤两次并已修**（记下因为两次都会伪装成页面缺陷）：第一版红臂的正则只替换到第一个引号，新句子留在旧句子后面，正例**假绿**——一个翻不成红的红臂；第二版替换式吃掉了结尾引号，页面脚本解析失败、`autoFEReader` 起不来，超时被读成「红了」，也是假红。两处都改成「替换整条 + 断言新措辞在红页上确实不存在」。

**五例改前/改后并列（同一套门禁、同一台机，改前是把四个文件换回 HEAD 后重烘再跑，不是引旧报告）**：

| 案例 | 页字节 改前→改后 | 差值 | 页 sha16 改前→改后 | `websitePassed` | 检查/场景 | 声明任务 counts |
|---|---|---|---|---|---|---|
| sspai-com-post-102392 | 588039 → 592298 | +4259 | `21b49313a679c309` → `fa909b67baab8334` | true → true | 9/24 → 9/24 | 3/3 不变 |
| linear-app-home | 4978253 → 4982512 | +4259 | `93132721c8f7e6f5` → `2b4ca7bd55ee0898` | true → true | 14/16 → 14/16 | 3/3 不变 |
| huawei-cn-consumer-phones | 37308074 → 37312333 | +4259 | `c24ef9a200e3880a` → `0c784860fd2ad262` | true → true | 14/16 → 14/16 | 4/4 不变 |
| stripe-com-pricing | 226747 → 231006 | +4259 | `55ae9408166e61c8` → `8bb26307749f2170` | true → true | 21/40 → 21/40 | 4/4 不变 |
| gov-uk-register-birth-abroad | 173878 → 178137 | +4259 | `17509a42a4627270` → `bbc64aa9f5fc65b3` | true → true | 14/8 → 14/8 | 2/2 不变 |

**五例全部 +4259 字节，一例不多一例不少**——这是共用文案表改动的预期形状。「哪一例本应不变而变了」：**没有**。反过来说，「一例都不动」会才是缺陷（说明改了没走到页面），这里每例都动了同样的量。五例的 `websitePassed` 与 counts 全不变，因为门禁不解析这段提示，**改动不靠门禁变绿来证明**。

**不变量**：`semantic/verify.mjs` 全跑 exit 0，`pass=306 fail=0 skipped=0`（与改动前同数 ⇒ 未新增恒绿 check），12 组浏览器组全跑、0 组跳过，打包与 HTTP/CSP 交付检查通过。桩：`core.mjs` 默认连接词、其余四例声明面、holdout、`find-method-for-image` 的独立入口地位均未动；未 push，零付费。

**仍未足（不许写成已覆盖）**：① 本单判的是「提示说的方向与拨过去实际得到的行数一致」，**不是**「读者读完就一定判断得对」——后者要真人，零付费没有。② 页面前算不出另一侧条数时（动态页拿不到 model 的场合）退回并列两种成因的写法，那句话是**两种可能都摆出来**，不给方向；它在真页上今天不会出现，所以**没有被任何实跑读到过**，只由代码路径保证。③ `queryEmptyHint` 这个名字已从文案表移除，若别处还有引用会在运行时报错而不是静默降级——这是刻意的。
