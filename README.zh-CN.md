> **当前目标仍在执行**：[项目目标](docs/project-goal.md)与[当前状态](docs/current-state.md)是权威入口。0.8 是可运行的内核与领域原型，尚未完成整个项目。新源码正在用原来 **40 个案例、19 个站点**重新验证；见[真实网站对标](benchmarks/README.md)。

> **运行与验证**：不需要 `npm install`，没有依赖，Node 24+（本机实测 24.22.2）。能跑哪几条命令取决于你手上是哪种树，所以下面分成两种情形写。**A** 是有源码的工作区（包括这个，但它的 `dist` 有一处要说清）。**B** 是今天 `git clone` 拿到的东西，里面没有 A 要跑的代码。
>
> **A. 有源码的工作区**——`semantic/dist/` 不被 Git 跟踪，也不打算入库：它是生成物，唯一生成它的命令是 `node semantic/verify.mjs`（写出 `dist/index.html`、`dist/readers/*.html` 和 `dist/runtime/` 下的资源包）。没有别的东西构建它，这个仓库也不附带任何预生成的 `dist`。所以 `demo.mjs` 服务什么，取决于这棵树里跑没跑过构建，而不取决于它是哪棵树。一次都没构建过的树没有 `dist/runtime/current.json`，起的是**源码态**（A1）。跑过一次 `node semantic/verify.mjs` 之后这个指针就在了，demo 改服务打包好的实验台（**A2**）。构建过一次的树以后每次启动都用那份包，而那份包就是当时那次构建的产物——这个工作区的 `dist` 来自更早的一轮，所以它今天的 4179 给的是那个旧包（`/` 119,859 B、`/readers/reflow-story.html` 68,933 B），不是 A2 描述的 153,134 B 那份。这个落差没有任何提示；`node semantic/verify.mjs` 会重建并把它合上。
>
> ```sh
> node semantic/demo.mjs                 # 4176-4178 总有；4179 的第四行只在已构建过时才出现
> node semantic/verify.mjs               # 发布链：重建、272 项测试、12 组浏览器、打包（本机 68-101 秒）
> node semantic/demo.mjs                 # 重启：多一行，4179 开始服务打包好的实验台
> ```
>
> **A1. 源码态**——下面的数字来自一份删掉 `semantic/dist` 与 `.data` 的副本（`.scratch/429/t-src2`，5,579 文件），不是这棵树今天 `dist` 的读数（见 A）：4176 设备借用、4177 异步报修、4178 空间预约各自返回 2,742 字节的应用外壳，`/app.mjs`（11,055 B）、`/style.css`（15,154 B）、`/policy`（2,825 B）都是 200。进程只打印三行然后等着，没有别的东西自己起来。**这个态下没有 4179**——`semantic/demo.mjs:13-17` 默认指向 `semantic/compat/v05/workflow`，`dist/runtime/current.json` 不存在时就保持这个默认，而 `:26-27` 只有在资源包根目录已有 `lab.html` 时才挂 artifact host；`semantic/compat/v05/` 里没有 `lab.html`，所以第四行永远不打印，4179 也拒绝连接。
>
> **A2. 资源包态**——在同一份新副本上实测，所以这是拿当前源码构建出来的东西，不是这棵树今天在服务的包（见 A）：不带参数的 `node semantic/verify.mjs` 从源码重建了 `dist/index.html`，跑完 272 项测试 0 失败、12 组浏览器 0 跳过（**负载下 101 秒，空闲 68 秒**；差别在浏览器启动与机器负载，不在代码），并由 `semantic/build-release.mjs` 先把资源包与候选指针写进 `dist/runtime/<release>/`，在真实 HTTP／CSP 下核查这个候选，通过后才原子地把 `dist/runtime/current.json` 指过去（`build-release.mjs:34`）；候选没通过包级核查时指针原地不动。「不可变」在这里的意思是内容寻址、且同一份源码配同一版 `build-release.mjs` 可重现：本机三份独立干净副本得到同一个 release id `b313767b…`，那个 id 是对 manifest 里文件哈希取的 `sha256`。但它不是纯粹由字节决定的——哈希取在保插入顺序的文件映射上（`build-release.mjs:59`），换个顺序，同样的内容会得到另一个 id。这时重启 demo 会多打印第四行 `semantic-lab: http://127.0.0.1:<port-base + 3>`——本机实测的两次分别用 `--port-base 4296` 与 `4386`，打印的是 4299 和 4389，所以默认的 4176 就是 4179。该端口 `GET /` 返回 153,134 字节，`GET /readers/reflow-story.html` 返回 120,063 字节。`node semantic/verify.mjs --check-only` 跑同样的源码与测试步骤，但不跑浏览器、不打包，因此不改动已部署的指针。在**同一棵树**里再起一次 demo，会先卡在数据目录上而不是端口上：store 用 `<dir>/store.lock` 记着占用者的 pid，第二个进程退出码 1，报 `Error: This data directory is already locked. Stop its owner before opening another server.`，什么也没改（`semantic/workflow/store.mjs:21,25`）。换**另一棵树**去占已被占用的端口则是另一种失败：第一个绑不上的领域报 `listen EADDRINUSE: address already in use 127.0.0.1:<port>` 并退出码 1，循环里先前绑上的那些会随之关闭。两种情形都不会留下第二份在跑。换一个 `--port-base N`，它就用 N、N+1、N+2，A2 之后再加 N+3。
>
> **B. clone 拿到什么。**这里要分开两个日期。**当前 `HEAD` 已经包含 `semantic/`**，所以 clone 它再到 A 只差一条命令 `node semantic/verify.mjs`，而且不需要仓库里带 `dist`：这是在这次提交自己的树上实测的（3,312 个文件，无 `dist`、无 `.scratch`），它重建出的 release 是 `b313767b…`，与工作区构建出的同一个 id，实验台端口给 153,134 字节。**但这次提交没有 push**，所以 clone `origin/master` 拿到的仍是下面描述的旧树；那条实测保留在这里，因为它正是这次提交的理由。2026-11-20 实测 `origin/master`，比「没有受跟踪的 dist」更靠前一档：那个仓库里**根本没有 `semantic/` 目录**。`git ls-tree -r --name-only origin/master semantic` 输出为空；`git cat-file -e HEAD:semantic/demo.mjs` 报 `fatal: path 'semantic/demo.mjs' exists on disk, but not in 'HEAD'`；顶层是 `.scratch assets corpus docs m1 tools` 加 `CONTRIBUTING.md`、`LICENSE.md` 和两个 README。它的 `README.md` 是 10,097 字节的 m1 时代文件：快速开始写的是 `node m1/eval/pipeline.mjs`，全文没提过 `semantic/demo.mjs`——所以 clone 下来你连这一节都看不到。在那里敲 A 的第一条命令会报 `Error: Cannot find module ... semantic/demo.mjs`。要让 B 追到 A，需要一次提交把 `semantic/` **和这两个根 README** 一起加进去，再加上那些步骤要读的 `benchmarks/` 数据——这一步已经做了（460 个路径：425 个新路径加 35 个改动过的已跟踪文件，含两个根 README，不含 `dist`），但没有 push。实测而不是估计：只提交 `semantic/` 时 verify EXIT 1、**7 个步骤红**（`Cannot find module ... benchmarks/cases/huawei-cn-consumer-phones/build-model.mjs`）；只补 `benchmarks/cases` + `benchmarks/artifacts` 仍然 EXIT 1、红 **8 个**（`ENOENT ... benchmarks/captures/huawei-cn-consumer-phones/browser-2026-11-13T07-15-01-852Z/capture.json`）。真正实测到全绿的唯一一棵树（`.scratch/429/t-425exact`）在开跑前是 564 个文件：那 425 条**加 139 个 HEAD 已跟踪的文件**，没有 `dist`。在那里跑 verify 得到 272 项测试 0 失败、12 组浏览器、`releaseEligible=true`、72 秒，并生成另外 69 个文件（dist 与两个案例的 model）。这是在加这 425 条之前做的摸底，也是它为什么必须连 `benchmarks/` 一起加的理由。你现在读的这段现在已经在 HEAD 里，于是再 clone 一次 `HEAD` 就能看到它。**这条不是 fetch 核的：**本地 `origin/master` ref 是 2026-11-12 的，两次 `git fetch` 都在传输中途断开，所以这里描述的远端状态是拿 GitHub 网页在 2026-11-20 核的；两个来源在顶层清单上一致。
>
> [当前检查](semantic/evidence/current.json)保留最近一次真实运行的成功或失败结果。`node benchmarks/build-exhibit.mjs` 与 `node benchmarks/serve-exhibit.mjs` 提供原站／生成网页的本地对照。详见[运行说明](semantic/README.md)。

---

以下为保留的 **m1 历史说明**；其中画廊、命令及通过结论不代表当前新内核，历史快速开始不是当前运行入口。

[English](README.md) | **简体中文**

<img src="assets/logo.svg" alt="AutoFE" width="200" height="40">

# AutoFE

### 写业务意图，出前端形态。

**AutoFE 是一套意图驱动前端：作者只声明页面「是什么、为什么在这儿、能做什么、彼此什么关系」，由唯一一层决策代码把同一份模型渲染成 HTML、纯文本与 Markdown 三种形态——表现可以换，业务含义不用跟着改。**

![引擎渲染的 `linear-app/home`](m1/curated/assets/62-linear-demo-0.png)

<sub>一份策展模型（`m1/curated/linear-app/home.json`）经 `m1/render.mjs` 渲染，1320×720。没有站点级 CSS，也没有站点级模板——整页只由模型生成。</sub>

## 快速开始

```sh
git clone https://github.com/ZisIsNotZis/autofe.git
cd autofe
node m1/eval/pipeline.mjs          # 渲染全部策展模型并跑门禁（约 1 分钟）
```

不需要 `npm install`——语法层、校验器与三个渲染器都没有依赖。

渲染单页，或校验单个模型：

```sh
node m1/render.mjs m1/curated/gov-uk/ni-rates-letters.json /tmp/ni-rates.html
node m1/render-md.mjs m1/curated/sspai-com/post-114716.json /tmp/post.md
node m1/validate.mjs m1/curated/*/*.json
```

## 现在能做什么

- **一套表达页面含义的闭式语法。** 模型只允许保留键（`_intent`、`_scope`、`_subject`、`_rel`、`_when`、`_expose`、`_fields`、`_primary`、`_empty`、`_items`、`_lines`、`_action`）。未知键是硬错误而不是警告——语法没有给「顺手写样式」留逃生口。
- **一份模型，三个渲染目标。** HTML（`m1/render.mjs`）、纯文本（`m1/render-text.mjs`）与 GFM Markdown（`m1/render-md.mjs`）。三者都只 import `m1/axis.mjs` 与 `m1/model-lib.mjs`，**互不 import**；渲染器代码里模型语义 token 出现 0 次。
- **页面构图是推出来的，不是手填的。** `_scope`/`_subject` 决定页面原型（营销、目录、搜索、阅读、个人、表格、详情）以及双区 feed+rail 或瀑布流骨架；`default` 已不再是合法结果。
- **受 schema 约束的复合元语。** `m1/composites.json` 把 `search`、`table`、`login`、`paginator`、`form` 声明为带类型槽位的具名展开，模型声称自己是某个复合件却缺槽位时，校验会带路径报错。
- **确定性输出。** 同一模型 + 同一上下文 ⇒ 逐字节相同的 HTML。渲染器是纯函数：不用 AI、不联网、不读时钟。
- **26 道门禁，每道都有反例自测。** 事实保真（HTML 与 Markdown）、源覆盖、采集↔模型一致性、图片不放大、链接覆盖与归属、标签语言、引文、可供性、构图、页框、品味几何，以及一份「截图 ⇄ HTML」哈希清单：PNG 与它声称展示的页面不再同源时，门禁拒绝放行。
- **基于真实站点的采集管线。** `tools/capture/` 用本机 `chrome-headless-shell` 加 `playwright-core`，采集 DOM、无障碍树、JSON-LD、截图与逐元素几何；遵守 robots 判定、主机节流与产物上限，并把每一次失败如实写进 `corpus/failures.json`。
- **可看的证据。** 19 个站点、41 个策展模型及其渲染产物，以及「原站 | 渲染」并排画廊（`node m1/eval/side-by-side.mjs`）。

## 工作原理

```
model.json ──► m1/model-lib.mjs ──► m1/axis.mjs ──┬─► m1/render.mjs      → HTML
 （业务         （模型语义：角色、      （唯一决策    ├─► m1/render-text.mjs → 纯文本
   意图）        路径、表达式解析）      层）        └─► m1/render-md.mjs   → Markdown
```

所有共享决策都归 `m1/axis.mjs`：形态选择、可比性、表头与行标签解析、节点渲染计划、控件可见性。渲染器只负责把同一批决策画成自己的记号（`<table>` · 对齐文本 · `| 表格 |`）。这个设计是可检验的：新增 Markdown 目标时只需写画法，仍未上移的重复推导被登记而不是藏起来（见 `docs/three-targets.md`）。

## 仓库结构

```
m1/                引擎
  axis.mjs         共享决策层（三个渲染器都 import 它）
  model-lib.mjs    模型语义：角色、路径、表达式解析
  render.mjs       HTML 目标
  render-text.mjs  纯文本目标
  render-md.mjs    Markdown 目标
  validate.mjs     闭式语法校验器（未知键 = 错误）
  composites.json  具名复合元语及其类型化槽位
  curated/         策展模型、渲染产物、素材、策展日志
  eval/            流水线、度量、26 道门禁与自测、画廊
  extract/         从采集页面派生的模型草稿
tools/capture/      无头采集管线（语料生产者）
corpus/             采集页面与持久证据（页面采集可随时再生）
docs/               产品承诺、设计基线、语法/构图/布局规格
.scratch/           每轮的推进记录与复核报告
```

## 开发

```sh
node m1/eval/pipeline.mjs                      # 渲染 + 保真 + 校验 + 全部门禁（约 1 分钟）
node m1/eval/pipeline.mjs --shots              # 追加重拍 PNG 并重建画廊（约 3 分钟）
node m1/eval/pipeline.mjs --check-shots        # 只断言 PNG 与当前 HTML 同源，不重渲染
node m1/validate.mjs m1/curated/*/*.json       # 仅校验模型
node m1/eval/side-by-side.mjs [site/page ...]  # 「原站 | 渲染」并排对照图
node m1/eval/three-target-preview.mjs          # 用真实产物重生成 docs/three-targets.md
```

需要浏览器的部分（`--shots`、`side-by-side`、视觉自查）用的是本机已装的浏览器，可显式指定：

```sh
AUTOFE_CHROME_PATH=/path/to/chrome-headless-shell \
AUTOFE_PLAYWRIGHT_CORE=/path/to/playwright-core node m1/eval/pipeline.mjs --shots
```

不会失败的门禁不算门禁：`m1/eval/` 里每一项检查都带一个喂坏样本的自测，而这些自测本身在流水线里执行。

## 贡献

见 [CONTRIBUTING.md](CONTRIBUTING.md)。本项目目前是闭式的单作者研究代码库——语法有版本、变更先登记后编码。

## 路线图

**已实现**

- 闭式语法、校验器，以及共享同一决策层的三个同构渲染目标。
- 构图推导（七类页面原型、feed+rail、居中阅读列、瀑布流），以及「声明了却运行时没兑现」即失败的门禁。
- 复合元语：`search`、`table`、`login`、`paginator`、`form`，槽位受 schema 约束。
- 语料采集管线（robots、节流、失败记账）；19 个站点、41 个策展模型。
- 设计语言：中文感知字阶、band 节奏、从采集到的品牌 chrome 量出的 accent token、媒体角色尺寸、绝不放大。
- 证据门禁、画廊与并排交付物。

**计划中**

- dashboard / 数据可视化原语——语料里有 dashboard 页，但语法没有图表、序列或带单位的值原语。
- `search`、`table`、`profile` 的原型专属框架，当前只有通用框架。
- `_region` 作为语义声明，替代目前由结构推导的双区布局。
- 采集保真：节点记录图片 `src`/`alt`、折叠面板逐元素采集、节点文本 1000 字符上限。
- M5 品牌层：货币字形、字阶与圆角 token。

方向是让后端永远不必描述像素：随着原语词表变厚，真实页面里越来越多东西可以声明为意图，而引擎始终保留「同一份含义换设备、换品牌、换语言再渲染一次」的自由。

> 状态如实说明：当前 HEAD 是轮 62 视觉修复的未完成检查点。早前修订版的数字与报告都是快照——请重跑流水线，不要相信文档里引用的数字。已知缺口见 `docs/m1/composition.md` §8 与 `m1/failures.md`。

## 许可证

[GNU Affero 通用公共许可证 v3.0](LICENSE.md) © ZisIsNotZis。
