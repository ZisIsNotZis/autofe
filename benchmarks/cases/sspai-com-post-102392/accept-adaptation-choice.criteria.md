# 判据：sspai `post-102392` 的「我这张彩色照片用哪种方式」业务判定

写定时间：2026-11-22 02:50（+08，本机）。本文件写定于 `accept-adaptation-choice.mjs` 存在之前，也写定于本条判据要判的那句页面文案被改动之前。

> **顺序的诚实说明（不许含糊）**：在写这份文件之前，我已经用三个只读探针看过交付页（`.scratch/1513/probe.mjs`、`probe2.mjs`、`probe3.mjs`，只读 DOM、不写仓），因此「本判据是在看见页面之后写的」这一点成立。我接受这个代价并把它写在这里：**判据里每一条期望值都不来自页面，而来自冻结源**——`artifacts.json` 的四条 `caption` 与 `benchmarks/captures/…/dom-1440.html` 的正文，两者都随案例入库、并由 `build-model.mjs` 逐字节校验过 sha256。页面只被用来**选**「哪一处缺口最可能改变 verdict」，不被用来**定**任何期望值。

## 零、为什么这一单不是「再润色」

`case.json` 的 goal 是「在反色与替换两种方法中作选择」。此前三条声明任务判的都是「把哪些行查出来」：按适配方式查、按参数名查、一个字段取两个值查。**没有一条判「读者手上有一张彩色照片时，这页有没有让他做出那个选择，并写对那行语法」。**

这不是小差别。三条已签任务都有一个隐藏前提：读者**已经知道**自己要问「替换」。真实读者是先有图、后有方法名；他问的是「我这张彩色照片该用哪个」，页面必须把这句判断的依据和那行字面一起给他。

## 一、被判的业务决定（逐字）

> 读者手上是一张**彩色**、**普通分辨率**的照片，他要在「反色」与「替换」之间选定一种夜间适配方式，并写出对应的那行 URL 参数。

判定点为三件事同时成立，且都能在屏上核实：

1. 这页把他导向**替换**，并给出属于替换的字面 `darksrc=xxx.jpg`；
2. 这页说明这一步的依据是来源自己的**「一般适合彩色图片」**（作者给的是一般适合，不是规则、不是强制资格）；
3. 这页**不把**「高清屏才用得到的 `darksrcset`」说成他这种普通分辨率图片也要写的东西。

## 二、冻结源允许页面说的话（期望值只从这里来）

来源对两种方式的适用性，只有三处字面，分别属于不同的说话人：

| 说话人 | 冻结位置 | 逐字 |
|---|---|---|
| 文章的题注（正文文字） | `artifacts.json` `method-1-image-2.caption` | `在 Dark Mode 时「反色」显示的效果（一般适合黑/灰白图片）` |
| 文章的题注（正文文字） | `artifacts.json` `method-2-image-2.caption` | `在 Dark Mode 时显示指定的图片（一般适合彩色图片）` |
| 反色的语法图（图片里的字） | `artifacts.json` `method-1-image-1`（`42037c39…`）目检 | 图首行写 `特别适合「黑/白/灰」类型的图片` |

由此可得三条**可机器核对的**规则：

- 规则 A（词）：来源对「该用哪种方式」用的词是**适合**。「推荐」在正文明文只出现过一次，指的是 OSCHINA **推荐** VLOOK 这个产品，与选哪种适配方式无关。**页面不得把「适合」升级成「推荐」。**
- 规则 B（等级归属）：「**特别**适合」只出现在反色的**语法图**里；文章**文字**对反色说的是「**一般**适合」。**页面不得把「特别」记在「原文」名下**——那是一句作者没说过的话。
- 规则 C（说话人）：哪句是来源写的、哪句是页面在解释，必须可分辨（`data-statement-source` 指回来源 URL 已有门禁）。

## 三、判定规则

规则 1（可达性，verdict 的一半）：

> 在交付页的任务「理解与选择方法」（`understand-adaptation`）里，屏上必须同时出现：方法**替换**、字面 `darksrc=xxx.jpg`、以及「**适合**彩色」这一依据。三者缺一，读者无法完成第一节那个决定。

规则 2（等级保真，verdict 的另一半）：

> 屏上任何把方法适用性与「推荐」相连的表述都判红（规则 A）。屏上若对**反色**使用「特别」这个等级，则该句**不得**把「原文」列为说话人（规则 B）：来源文字只说了「一般」。

规则 3（可选性保真）：

> `darksrcset` 那一行必须仍带「可选」的意思（`transcriptions.json` 的 `usage` 原文是「适配高清屏的可选参数」）。把高清屏参数写成普通分辨率图片也得写，判红。

规则 4（辅助，不单独构成 verdict）：上述四处判断的期望值必须从 `artifacts.json` 与冻结 DOM 现算；入口不得 import `semantic/core.mjs`、`build-model.mjs`，不得读 `model.json` 定期望。

## 四、什么算我错（先写，避免事后给读数找理由）

1. **我把「适合」和「推荐」当成同义词。** 它们不是：「一般适合彩色图片」是作者给的经验性适用，读者仍可能对自己的图另有判断；「推荐」是作者表态。页面把前者说成后者，就是替作者加了一句他没用过力度的话。这就是本判据要判的东西，不是措辞洁癖。
2. **我把图片里的字当成正文明文。** 图片里的「特别适合」确实属于来源（随案例入库、已目检），所以规则 B 不是禁止页面说「特别」，而是禁止把它记到「原文」名下。若我把两者混成一条，就会误判一遍。
3. **我把「读者能不能自己判断」当成「页面说没说」。** 我只判屏上可核实的事实与字面，不判读者最终选了哪个；页面不替他计算、也不替他承诺效果。
4. **我为凑绿放宽。** 也不许把「读数红了」改写成「这条不适合作为声明任务」——除非能指名冻结源里根本没有这个事实。
5. **我不要第三条恒绿 check。** 若某条规则在当前页面上恒真且未来不可能为假（例如「方法名在屏上」），它不单独构成 verdict，只作为附注。

## 五、可红性（判据自己先证明能红，且红在不同断言上）

入口必须有两条红臂，**各自红在不同理由上**：

- `--red-arm-rule`：用 `buildReaderDocument` 重烘一份模型仍合法、`verify().ok` 仍为真的页面，把两种方法的说明句替换成**规则/模板句**（「彩色图片用替换方式，黑白图片用反色方式。」——即一个关键词回填器会写出的那种句子：没有「适合」的保留、没有等级归属、没有一句来源措辞）。该页必须 exit 1，**且失败理由必须是规则 2 的那两条**（升级成规则 / 丢失来源措辞），不是规则 1 或 3。这条红臂就是「语义表达 vs 规则凑样例」的分界：**能过规则 1 的模板句，过不了规则 2。**
- `--red-arm-optional`：重烘一份把 `darksrcset` 的「可选」拿掉的页面。必须 exit 1，**且失败理由必须是规则 3**。

两条红臂都走交付页的同一个入口；只有两条真红了，绿臂的绿才算证据。

## 六、边界（不判什么）

- 不判整站业务、评论、支持作者；不判四幅图内容与题注是否相符（`artifacts.json` 已声明目检）。
- 不判读者最终选择是否正确（那是他的判断，不是页面的事实义务）。
- 不改匹配语义、不新增恒绿 check、不扩匹配器词表。
- 不动其他四例的答案集；本单若不改引擎，另四例应逐字节不变。
- 不 push；`prototype.html`/`model.json`/`progress.json`/`prototype-checks.json`/截图不入库。


## 七、本单读数与边界（读数之后追加，不改 §1–§6）

### 7.1 被判出的真实缺陷（第一次跑交付页，`ok:false`）

入口第一次跑**旧交付页**，`rule 1` 与 `rule 2` 同时红，逐字理由：

1. `rule 1 (reachability): nothing on the page says the colour photo is suited to 替换 (the source hedges it as 一般适合彩色图片)` —— 页面确实有替换的行与字面，但**没有一句话把「彩色照片」与「替换」连起来**。原因的根在 §7.2。
2. `rule 2 (word): the page says 推荐 about choosing a method, which the source's prose never does (source occurrences of 推荐 for choosing a method: 0)`，指名两句：`原文及示例图特别推荐对黑、白、灰图像采用反色方式…` 与 `原文一般推荐彩色图像采用替换方式…`。
3. `rule 2 (attribution): the page puts 特别 on the source's own words, but the prose never says 特别适合 (source occurrences: 0)`。

### 7.2 缺陷的根不在文案层，在模型的 statement 与转写上

冻原文只有三处适用性字面（§2 表）：文章题注对**两种**方法都写「**一般**适合」；「**特别**适合」只出现在**反色的语法图里**。而模型把两者写反了：

- `invert-method` 原写「原文及示例图**特别推荐**」——`推荐` 是原文没有的词，`特别` 本来属于图、却被记到「原文」名下；
- `replacement-method` 原写「原文**一般推荐**彩色」——`推荐` 同样是升级；
- `transcriptions.json` 的 `invert-parameter.usage` 原写「原图**特别推荐**用于黑、白、灰」——我亲手开原图核对，图上第一行逐字是「**特别适合**『黑/白/灰』类型的图片」。**这是转写本身的错**，不是页面渲染的错。

这段是**上游转写错误向下游漂移**：转写把「适合」写成「推荐」，模型照抄，页面照印。`accept-parameter-lookup.mjs` 判不到它，因为那三条任务只看「哪些行、哪行写了什么字面」，不看适用性措辞——这正是本单补上的那一格。

### 7.3 改动（两处，都是让说法回到来源）

- `build-model.mjs` 11900 `6e9d9438e8a91356`：`invert-method` 改为「文章题注说反色效果「一般适合黑/灰白图片」；反色的语法图里写的是「特别适合『黑/白/灰』类型的图片」，两处都只是适合、不是强制。可按实际图像效果选择。」；`replacement-method` 改为「文章题注说替换效果「一般适合彩色图片」，是作者给的经验性适用、不是资格约束。除指定普通图片外，示例还列出可选的高清屏图片集合参数。」
- `transcriptions.json` 1128 `f387e1743979e2de`：`invert-parameter.usage` 的「特别推荐」→「特别适合」（按原图字面）。

**期望值没有跟着改**：入口的期望一直来自 `artifacts.json` 的题注与冻结 DOM 的正文（§2），改的是被判断的页面，不是尺子。

### 7.4 终态读数（交付页）

`node benchmarks/cases/sspai-com-post-102392/accept-adaptation-choice.mjs` → **exit 0**，`ok:true`，三条规则全绿：`rule1 {saysColour:true, literalOnChoice:true, literalOnRows:true, colourRowsVisible:true}`、`rule2 {keepsHedge:true, upgrades:[], inventedSpecial:[]}`、`rule3 {parameter:'darksrcset', visible:true, saysOptional:true}`。

入口 `accept-adaptation-choice.mjs` 16292 `db1ef9b95b5c5090`。判据文件有两个身份，都要记：**§1–§6 冻结体**在追加本节之前是 7663 `229bf2719d490fb5`（写定于入口存在之前）；**追加 §7 后的整份文件**是 13984 `f03372cc93cd0f15`。区别只在末尾多了一节读数，§1–§6 一字未动。

### 7.5 两条红臂，**各自红在不同断言上**（第一版这里踩过坑，记下来）

- `--red-arm-rule`（把两句换成关键词模板句「黑白灰图片用反色方式。」「彩色图片用替换方式。」，模型仍合法）：exit 1，**只**红在 `rule 2 (basis)`。第一版这里 `rule 1` 也红了，因为我把「有没有说 适合」写进了可达性；那会让两条臂**红在同一个理由上**，等于空臂。已把 `rule 1` 收窄成「彩色是否被连到该方法、字面是否可达」，措辞归 `rule 2`。**这条臂是本单的核心证据**：一个关键词回填器写出的句子，行集、字面、`verify` 全对，却过不了 `rule 2`——「语义表达」与「规则凑样例」在此分界。
- `--red-arm-optional`（把 `darksrcset` 的「可选」拿掉，模型仍合法）：exit 1，**只**红在 `rule 3 (optionality)`，理由指名「so an ordinary-resolution reader would think he must write it too」。`rule 1`、`rule 2` 在该页仍为绿。

### 7.6 没变的东西（回退线与不变量）

- 已签三条声明任务复跑：`accept-parameter-lookup.mjs` → `ok:true`（`替换` 2/2、`darksrc` 2/2、`parameterNameSearch.failingNames:0`）；`accept-multi-value.mjs` → `ok:true`（3/3，`{"method":["替换","反色"]}`，一行条件）。
- 案例门禁 `check-prototype.mjs` → `{"ok":true,"checks":9,"scenarios":16,"websitePassed":true,"unverified":0}`。
- 全门禁 `node semantic/verify.mjs` → `pass=306 fail=0 skipped=0`，与改动前同为 306 ⇒ 本单**没有**新增恒绿 check，新入口不在门禁测试清单里（它是独立入口，与 `accept-parameter-lookup.mjs` 同一惯例）。其余四例未改动。
- 亲开两宽度：`.scratch/1513/choice-1440.png` 923866 `b90afdfa5aa63bad`、`choice-390.png` 273583 `67d50a8695801dfe`，`overflow:0`、`verify:true`，390 宽读回两句方法说明与「来源 1」归属。

### 7.7 回退

`git revert` 本单提交；`prototype.html`/`model.json`/`prototype-checks.json` 由 `build-model.mjs` 重烘（`node benchmarks/cases/sspai-com-post-102392/build-model.mjs`）即可恢复。转写与模型是唯一改动的输入。

### 7.8 仍未足（下一刀候选，写清缺什么）

**「读者能否算出/选对」这件事现在只被判到「页面把依据和字面给全了」**，没有判「读者按这个依据真的会选对」——后者需要真人或一个独立判断器，零付费、无真人条件下确实验不了，缺的是**「谁、在什么时机、拿哪张图来问」**。本单不把它写成已覆盖。另外 §7.2 那个上游漂移只修了 sspai 这一例，其余四例是否有同类「转写→模型→页面」三跳里的措辞升级，**未查**。

## 八、窄视口下「我先选哪条路」的可找到性（#1544，写定于改动之前）

监督在真机上复核 `875aa07419b7d683`（390×844）：事实与语法都对，但彩照适用性那句在当前视口 **y=1733（2.05 屏）**，普通图那行语法 y=1977。所以 §7 的结论要拆成两句，不许合并：

- **签**：这一页把支撑这个选择的内容给全了（§7.4 三条规则仍成立）。
- **不签**：手机上能迅速完成这次选择。

### 8.1 先量出来的机制（不是猜的）

`.scratch/1544/probe-anatomy.mjs`（390）与 `probe-internals.mjs` 读数：焦点陈述 `choose-adaptation` 自身 520px（正文 77 + 标题 84 + 限定 aside 71 + 两个折叠 details 各 35 + 来源 44），紧随其后的 `tool-scope` 231px，然后 `invert-method` 602px、`replacement-method` 614px。彩照那句在 `replacement-method` 内偏移 81px。

**根因不在文案，在 `semantic/discourse-projection.mjs:17` 的排序规则**：

```js
const nodes=policy==='reading'?[focus,...others.filter(qualifies),...others.filter(s=>!qualifies(s))]:plan.statements;
```

它把「只限定焦点」的陈述抬到焦点之后、所有解释之前。对 `understand-adaptation` 而言，`tool-scope` 只是**限定**（`qualifies → choose-adaptation`），而 `invert-method`/`replacement-method` 才是**解释**（`explains → choose-adaptation`）——后者才是这个选择的内容。于是边界条件排在内容之前。这是引擎的通用排序，不是这一页的文案。

另一条实测（`variant-probe.mjs`）：**改 `model.json` 里 statements 的先后完全没有用**——`colourY` 一变不变（1733），因为顺序由关系算出来，不由模型数组算出来。所以「只调这一例的模型顺序」这个诱人做法是无效的，记下来。

### 8.2 被改的业务判断（逐字）

> 一个拿**彩色**、普通分辨率照片来的读者，在窄视口点开「理解与选择方法」之后，**应当先读到解释这个选择的两条方法，再读到「这篇指南只谈 Typora/VLOOK」这条适用范围限制**；而不是先读限制、再读内容。

为什么这是业务主次而不是排版口味：限定说的是**这条选择在哪些情形下成立**，解释说的是**这条选择本身**。读者没有先看到选择是什么，无法判断限制限制了什么。

### 8.3 判据（两条，期望值都不来自页面）

**可达性判据 R4（结构，可机判，不依赖像素）**：在 `understand-adaptation` 这个任务的阅读视图里，对读者这种情形适用的那条方法陈述（由 `artifacts.json` 题注算出，即 §2 的 `colourMethod`），**必须排在所有「只限定焦点、不解释焦点」的陈述之前**。陈述属于哪一类由 `model.json` 的 `relations` 现算，不写死 id、不写死顺序。

R4 与屏幕高度无关，所以在任何宽度、任何像素密度下都能判；它抓的正是「边界排在内容之前」这个形状。附带的像素读数（改前/改后、两档宽度）只作为现象说明，不构成 verdict——因为像素距离会随字体与视口变化，不是业务事实。

**像素现象记录（不作为判据）**：390 下彩照句 2.05 屏 → 改后应下降；1440 同理。若改后仍 >1 屏，**必须照实写**，不许把「少了一点」说成「能迅速完成」。

### 8.4 这条判据自己先证明能红

- `--red-arm-order`：用 `buildReaderDocument` 重烘一份模型仍合法、`verify().ok` 仍为真的页面，但把节点顺序**推回旧的「限定先行」**（即把方法陈述挪到限定陈述之后）。必须 exit 1，**且失败理由必须是 R4**，不是规则 1/2/3，也不是页面自检。这就是监督要的那条「把答案重新推回两屏之外」的臂。
- 反向：交付页在同一入口上 R4 绿，且规则 1/2/3 仍绿——只有红没有绿说明造了个恒红场景，不算表达力。

### 8.5 同类页（证明不是这一页的特调）

排序规则是共享引擎，所以同一改动会在另一个「焦点被限定、内容被解释」的案例上生效：**stripe 定价的 `understand-pricing`**（`regional-scope` 限定 `pricing-choice`，`pricing-approaches`/`card-payments` 解释它）。要求：

- 该案例重建后**答案集逐字节不变**（排序不是语义），且其案例门禁与已签入口不退。
- 该案例的 understand 屏上，解释陈述同样排在限定陈述之前——**由同一段代码保证，不由另写一份规则保证**。
- linear 与 GOV.UK 两例没有「只限定焦点」的陈述，因此它们的 understand 屏节点顺序应**逐字不变**（这是本单的回退线之一，比「看起来没变」可核）。

### 8.6 不做什么

- 不给手机单独硬编码布局、不用媒体查询改业务顺序、不隐藏任何事实或来源。
- 不改匹配语义、不删已签答案集、不新增恒绿 check（新判据进独立入口，不进 `verify.mjs` 清单）。
- 不为了「答案更靠前」删减任何来源内容（限定、依据、来源归属全部保留，限定仍然在首屏以带跳转的 aside 出现）。
- 不碰 holdout、不 push、生成物不入库。

### 8.7 读数（改动之后填，不改 §8.1–§8.6）

**改动位置**：`semantic/discourse-projection.mjs`，`nodes` 那一行的排序规则加了一个谓词 `onlyBoundsFocus`（一个陈述若「限定焦点、且不解释焦点」就排到解释陈述之后）。没有改渲染、没有改数据、没有加宽高/媒体查询分支。

**R4 绿（交付页，`node accept-adaptation-choice.mjs`，390×844 固定视口）**：
`rule4 {ok:true, subject:'choose-adaptation', renderedOrder:['choose-adaptation','invert-method','replacement-method','tool-scope'], answerStatement:'replacement-method', answerPosition:2, boundariesBehindAnswer:true, pureBoundaries:['tool-scope']}`；rule1/2/3 仍全绿；`ok:true` exit 0。

**R4 红（`--red-arm-order`）**：把唯一的纯限定陈述 `tool-scope` 挪回解释之前（模型、关系、来源、页面自检全部不动，页面 `verify()` 仍为 `true`），exit 1，**唯一失败理由是 R4**：
`rule 4 (reading order): the scope note ["tool-scope"] is read BEFORE the statement that answers this reader (replacement-method) ... rendered order: tool-scope -> choose-adaptation -> invert-method -> replacement-method`。该臂的像素读数恰好复现监督量的那一版：`answer 1733px / 2.05 屏`、`literal 1977px / 2.34 屏`。rule1/2/3 在该臂上仍绿 ⇒ **红只来自排序判断**。

**像素现象（390×844，改前 → 改后）**：答案句 `1733px / 2.05 屏 → 1502px / 1.78 屏`；`darksrc=xxx.jpg` 那行 `1977px / 2.34 屏 → 1746px / 2.07 屏`。1440×900：答案句 `2195px / 2.44 屏 → 1934px / 2.15 屏`。

**必须照实说的**：**1.78 屏仍然超过一屏**。这一单签的是「边界不再排在内容之前」，不签「手机上能迅速完成这次选择」。改后读者仍需滚动一次以上才能读到那句适用性。真实减到一屏以内需要动版式（例如把方法选择做成焦点处的一处二选一摘要，而那是新的表达构造，须先有真实表达失败依据），本单不做。

**另一条可执行的路径（实测，非补救说法）**：390 下 `.story-explanation` 的折叠标题在 **677px，首屏内**；展开后「替换：使用指定的夜间图片」链接在 **701px**，也在首屏内；点它跳到答案句后该句位于视口 `top=97px`。也就是说**一次滚动加上两次点击**能到，但这不是「答案自己先出现」，不作为验收替代。

### 8.8 同类页与回退线（实测）

- **stripe `understand-pricing`**：`['pricing-choice','regional-scope','card-payments']` → `['pricing-choice','card-payments','regional-scope']`。同一段代码生效，不是另写一份规则。该案 `model.json` 逐字节不变（80849 `cd1325c2bd846b2e`），案例门禁 `{"ok":true,"checks":21,"scenarios":40,"websitePassed":true,"unverified":0}`。
- **linear `evaluate-fit`**：`['product-proposition','capability-1'…'product-branding']` **逐项不变**（该模型没有「只限定焦点」的陈述）。门禁 `{"ok":true,"checks":14,"scenarios":16,"websitePassed":true,"unverified":0}`。
- **GOV.UK `understand-registration`**：`['registration-overview','local-registration'…'application-help']` **逐项不变**。门禁 `{"ok":true,"checks":14,"scenarios":8,"websitePassed":true,"unverified":0}`。
- **huawei**：无 discourse 任务，`model.json` 逐字节不变（132938 `eea1506ebdd59b99`）。
- 上述三条不变是**用改动后的引擎与改动前的引擎分别渲染、逐项比对**得到的（旧引擎在 `.scratch/1544/old-engine/` 的副本里恢复旧排序规则），不是「看起来没变」。
- 四例 `model.json` 全部逐字节不变；`prototype.html` 都变了，因为引擎被内联进页面（与 #1319 同一个形状），这一条不许写成「四例未动」。
- sspai 已签两条入口复跑绿：`accept-parameter-lookup.mjs` exit 0、`accept-multi-value.mjs` `ok:true` 3/3。案例门禁 `{"ok":true,"checks":9,"scenarios":16,"websitePassed":true,"unverified":0}`。
- 全门禁 `node semantic/verify.mjs` → **`pass=306 fail=0 skipped=0`**，与改动前同数 ⇒ 没有新增恒绿 check（R4 在独立入口里，不进 `verify.mjs` 清单）。
- 两宽度截图亲开核对：`.scratch/1544/choice-390.png` 273452 `59bfa25f2a733c7f`、`choice-1440.png` 921854 `7bbb63c910e2ca88`，`overflow:0`、`verify:true`；390 下顺序读得到「反色 → 替换 → 先确认工具范围」，且焦点处仍有「阅读时需同时考虑 先确认工具范围 ↗」的跳转，限制没有被删掉或藏起来。

### 8.9 回退

`git revert` 本单提交 + 各案例 `build-model.mjs` 重烘。旧排序规则的两行代码在提交 diff 里可逐字看见；`.scratch/1544/old-engine/` 那副本只用于比对，不入库。
