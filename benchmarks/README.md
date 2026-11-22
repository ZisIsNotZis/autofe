# 真实网站对标

这是当前新内核的对标入口。整体目标仍未完成；原 m1 历史报告不计作新内核通过。

[inventory.json](inventory.json)记录原提交 `4e1e065e8a02b55cc505eab850afd30190ba8251` 的策展清单、来源 URL、当时入选理由和文件身份。`reference/legacy/` 保留原字节供审查，**旧模型不是独立的原站事实基准**。其中可能已有表达遗漏、误归属和页面耦合，必须与来源材料交叉核对；原始来源未恢复时明确记为缺失。

```sh
node benchmarks/recover-legacy.mjs
```

脚本从本地 Git 对象或独立恢复缓存读取，不恢复原工作区的删除，不覆盖现有参考文件。确需网络补取时使用 `--fetch`；传输配置只作用于该命令。初次恢复发现原仓库缺对象和连接问题，独立 bare 缓存能取得原对象；每份字节都核对 Git blob 身份及 SHA-256。

## 冻结候选

[candidates/](candidates/) 存的是**已冻结的候选**：一个案例连同它判过的字节、冻结来源、算期望值的脚本与入口，逐件 size+sha256 写进 `MANIFEST.json`。冻结的意思不是「更好」，是「以后谁跑都重算同一件事，且改一个字节就会报错」——入口先核身份再判定，所以篡改不会换个答案继续绿。

第一份是 `candidates/huawei-cn-consumer-phones-2026-11-21/`（开发案例冻结而成，**不是**留出集内容）：

```sh
node benchmarks/candidates/huawei-cn-consumer-phones-2026-11-21/judge.mjs
node benchmarks/candidates/huawei-cn-consumer-phones-2026-11-21/tamper-check.mjs   # 证明它会红
```

实测在只剩 HEAD 提交字节、没有 `.git` 的导出树里也 `ok:true`（54 张卡 / 11 台未列价 / 四阈值 6·10·18·36）；同一棵树里翻 1 个字节则三次都 `exit 1` 并指名文件。它只证明「这一份交付算出的那条业务判定可被第三人重算」，不证明对新案例成立。

第二份是同一天冻结的 `candidates/stripe-com-pricing-2026-11-21/`，业务任务**不是**预算查询而是逐行完整性：

```sh
node benchmarks/candidates/stripe-com-pricing-2026-11-21/judge.mjs
```

它判的是一条双向规则：读者能看到的每一行收费，其数字集合必须**等于**冻结来源为那一行写下的数字集合——多出一句来源没有的话要红，丢了一个来源写了的数字也要红。数字按（单位, 数值）签名比，不按文本比，所以同义改写、换序、拆句仍绿。实测 67 行 / 106 个数字 / 67 行全部相等，在无 `.git` 的导出树里同样 `ok:true`，翻 1 字节 `exit 1`。

为什么值得单独冻一件：原案例门禁只做记录→来源的**单向**归属比对，所以「来源写了的封顶被删掉」在那边仍绿（`docs/current-state.md` 记着这个缺口）。这个入口九臂实测有效——凭空加的「最低收费 US$0.10」、删掉的 `US$5.00 封顶`、只删数字留文字、`US$`→`€`、`5.00`→`6.00`、把银行卡费率搬到 ACH 行、整行消失（`Billing / 按月支付`）、整行多出（`Payments / 国内银行卡（重复条目）`），八臂全红且都指名行与数字；只改写同一组数字的那一臂保持绿。九臂的冻结身份与页面内联模型检查都通过，所以它们证的是规则，不是字节身份。它同样**只**证明这一份交付的这条判定可被第三人重算，不证明业务验收通过，也不证明对其他案例成立。

## 首屏可见性（测量，不是门禁）

```sh
node benchmarks/first-screen-survey.mjs [--width 390] [--json out.json]
```

它逐个案例、逐个任务、在 390 与 1440 两个宽度上量：打开任务后**不滚动**，读者能不能看到
任何业务内容。只量几何，不判内容，也**不是门禁**（无论量到什么它都 exit 0）——布局缺口是产品
决策，不是构建失败。

读数的历史：开初是 **3 个案例、4 处**把内容推到首屏之外（github `compare-signin-fields` @390、
NI `employee-rate` / `employer-rate` @390、huawei `compare-phones` @390）。四处同一形状：
记录前面横着一段说明正文（`div.context` 124–324px）与来源范围（`p.coverage` 55px）。

**按任务判定的一版：`node benchmarks/first-screen-by-task.mjs`。** 它不看渲染形态，看任务自己的声明：
有 `fields` 的任务，答案就是第一个字段值；没有 `fields` 的，答案是可见的陈述。
读数 **140 个（五个宽度：390 / 600 / 768 / 1024 / 1440；10 个案例；85 个声明了 fields、
55 个以散文作答），答案在首屏外的 0 个**。
两条来自实测的分流理由：`verb` 单独不够（aliyun `compare-instances` 是 `verb=compare` 却要读字段）；
渲染形态会骗人（linear `evaluate-fit` 同时渲染 47 条记录与 9 条陈述，按形态会被判成查找任务、
字段在 2647px——但它声明 `fields=0`，陈述在 381px）。

**工具判法的限度（引用「0 处」之前必须知道）**：它判「答案在首屏」的规则是
「陈述可见 **或** 记录的第一个值可见」，不看该案例的声明任务面。这对理解型任务是对的
（答案就是陈述），对查找型任务则偏宽：learn-microsoft 的 `read-series-name` 首屏是标题
与一段陈述，读者真正要读的字段在更下面，工具却算它可见。所以 **0 处 ≠ 每个任务的
答案都在首屏**，只是「没有哪个首屏是空的」。按任务判定要读声明面，那是另一件事，没做。

**现在为 0 处**——默认量五个宽度（390 / 600 / 768 / 1024 / 1440）× 十个案例 × 每个任务，
共 **140 个读数，0 处落空**。原先只量 390 与 1440 就写「0 处」，那个结论只对两个宽度成立；
600 / 768 / 1024 是补测后才加进默认集合的。 改法不是压缩控件，而是把这两块从记录之前移到记录之后（两行换位，
字节数不变 28863）。十个案例重建后：首屏普查 0 处落空、十个案例门禁全部 `websitePassed:true`、
`verify.mjs --check-only` 306 通过 / 0 失败。

早先试过压缩查询表单与导航：同样修好四处，但 **18 个案例/宽度对的控件降到 44px 触控目标
以下**。那条路没采用，理由是它与已批的触控目标冲突；而重排不需要任何取舍。
两个变体都留在 `benchmarks/first-screen-candidate.mjs` 里，可随时重量而不是再讨论。

候选修法可以**不改任何文件**地在运行时注入测量：

```sh
node benchmarks/first-screen-candidate.mjs [--json out.json]
```

实测（56 个读数，每个改前/改后各重新加载一次）：**4 处全部修好、0 处回归、`verify()` 零失败**；
代价是 **18 个案例/宽度对的控件降到 44px 触控目标以下**。

只压查询表单、按钮保留 44px 的版本（A'）另测过：**修好 1/3**（1179→1071、1178→1068、1015→912），
另两处仍差 71–106px，`verify()` 全过。这组规则只压缩尺寸与间距，
不隐藏也不删除——因为页面自己会拒绝隐藏：加一条 `display:none` 后 `verify()` 报
`"Business content is hidden"`。

这个候选**没有落地**：把控件降到 44px 以下和已批的触控目标直接冲突，需要用户裁决。

第一版工具虚报了 7 处，原因是它优先看记录、不认陈述：`linear evaluate-fit` 被判成 2647px
缺口，而那个任务自己的陈述就在 335px。**量「读者能不能看到答案」必须先知道这个任务的答案
是什么形式的。**

## 动态阅读页的首屏（第二条交付路径）

```sh
node benchmarks/first-screen-dynamic.mjs [case ...]
```

静态交付页由 `first-screen-by-task.mjs` 覆盖；**动态阅读页**（`server.mjs` 的
`presentation:'reader'`，由 `reading-client.mjs` 驱动）走的是同一个 `render()`，所以改投影也会到它。

实测（默认全部案例 × 3 个宽度 × 每任务 = 87 个读数）：**0 处在首屏外**。

**这条路径我一度只跑了 3 个案例，并在另外 3 个上差点记成绿。** 它们（huawei / linear / sspai）
的模型声明了素材（assets 59 / 5 / 4），而 `serve-reader.mjs` 需要 `--artifacts <dir>` 才取得到；
不给就渲染成「无法载入资料：内容素材未能取得」，旧版本把这种沉默算成「0 处落空」。
现在脚本自己传 `benchmarks/artifacts`（素材按完整 sha256 命名），并把仍然载入失败的案例
单列为 **UNMEASURED**、在汇总行写 `N reading(s) not taken`；默认案例列表也改成了**全部**，
不再是手挑的三个——手挑的默认值本身就是一句覆盖声明。

**这段归因我写错过两次，两次都留在这里，因为第二次的教训比结论值钱。**

第一次说「动态页不加载 `reader.css`」——不成立：`reader.html` 链了 `/reader.css`。

第二次说「差距在顶栏：动态 212px，静态 153px，来源是 700px 以下的 `flex-wrap:wrap`」。
**两个数字都没量过，而且都不对**：390 宽度实测动态顶栏 **212px**、静态 **215px**——静态那个
还高 3px。所以顶栏不可能是差异来源，我据此做的「压成一行会横向溢出、所以不能修」的推论，
修的是一个不存在的缺口（`scrollWidth` 溢出那半是真测的，只是与这处落空无关）。

真正的差异在 `main` 里，靠**沿首个字段值的祖先链列上方盒子**读出来
（`.scratch/1626/probe-stack2.mjs`）：动态外壳把说明段 `<p id="description">` 印在任务导航**之前**，
静态外壳把同一段文字放在结果**之后**的折叠 `<details class="reader-about">` 里。差 50px 段落
＋ 42px 间距。归因只有一条是真的：**同一份模型、两套外壳，上方盒子的排法不同**。

改法就是让动态外壳照静态外壳的位置放那段说明（`semantic/workflow/reader.html`，只挪元素顺序，
一个字节的样式都没改）。读数：

| | 首个字段值 @390×1000 | 首屏内 | 横向溢出 | 控件最小高 | `verify()` |
|---|---|---|---|---|---|
| 改前 | 1055px | 否 | 0 | 33px | true |
| 改后 | **977px** | **是** | 0 | 33px | true |

**探针自己的假象，记一次**：第一版候选测试给了八条不同的规则、八次完全相同的读数。
不是页面不敏感，是交付页带 `style-src 'sha256-…'` 的 CSP，我插的 `<style>` 被挡了，
每次量的都是基线。现在注入走 `adoptedStyleSheets` 并**先要求一条标记规则改到计算值**
（`.scratch/1626/probe-inject.mjs` 逐个机制实测过：内联 `<style>` 不动、adopted 与 CSSOM 动）。

**能翻红的门禁**：`node benchmarks/first-screen-gate.mjs`（17 个声明了 `fields` 的任务 × 390×1000）。
绿：`ok: 17 task(s) …; not applicable: 2; unmeasured: 0`。红臂用**改前的真实字节**
（`reader.html` 1788 字符 / 2035 字节 / `94521286ad0178f6`）装回去实跑：exit 1，逐条指名
`FAIL gov-uk-ni-rates-letters employee-rate: first value at 1055px of 1000px` 与 `employer-rate` 同一句。
「没测到」（素材载入失败）与「不适用」（模型不声明 fields）各自单列，都不算通过。

两个容易撞错的点，也是这个脚本存在的理由：

- 动态页的任务按钮是 `[data-runtime-task]`，不是静态页的 `[data-reader-task]`。
  查错名字会得到 0 个任务，读起来像「这页没有任务」而不是「选择器写错了」。
- 它暴露的全局名是 `runtimeReader`，不是 `autoFEReader`。

## 文档里的页面身份可复跑核对

```sh
node benchmarks/docs-match-disk.mjs
```

`docs/current-state.md` 里有一张当前页面身份表（字节 + sha16）。每次改共享文件并重烘案例，它们都会变；这个入口把它读回来和磁盘逐个比，不一致就 `exit 1` 并指名。已实测能翻红（改一个字节的数字即报 `1 listed page identity does not match disk`）。

**它只核那张表。** 文档里其它读数（`{"ok":true,"checks":N,…}`、散在正文里的文件指纹）描述的是**当时**的运行，故意不与今天的文件比——把它们改成今天成立，等于重写当时观测到的东西。

## 声明任务与模型任务是两层，id 不同是正常的

把十个案例的读数并排看会发现：**五个案例的 `declared-tasks.json` 里的 id 与 `model.json` 的
`tasks[].id` 完全没有交集**（GOV.UK 登记、华为、Azure、Linear、Stripe 定价）。这不是缺陷，
两边回答的是不同的问题：

- `model.json` 的 `tasks` 是**页面上的任务按钮**（`[data-reader-task]`），决定读者打开哪个视图；
- `declared-tasks.json` 的 `tasks` 是**业务任务**，从 `case.json` 的 goal 与来源措辞写定，
  由门禁用读者控件驱动出 `taskEvidence`，再交 `website-passed.mjs` 算 `websitePassed`。

两者数量相等纯属巧合——stripe 定价是 5 个阅读任务对 4 条声明任务，Azure 是 3 对 2。
**不要去「对齐」它们**：把声明任务改写成阅读任务的 id，会让 `websitePassed` 变成
「读者能点开这几个视图」，那正是这些声明面当初要避免的东西。

按任务判首屏的 `first-screen-by-task.mjs` 用的是 `model.json` 的 `tasks`（它问的是「这个视图的
答案在不在首屏」）；`websitePassed` 用的是声明面（它问的是「业务任务做到了没有」）。两个数字
不能互相印证，也不该互相替代。

## 判定方式

先恢复来源和明确业务故事，再选择表现；先记录缺口，再修改语言。一个案例的“完成”必须同时有事实／动作／关系完整性、实际任务、不同设备与整体体验的证据。旧模型通过、新页面生成或浏览器不溢出，都不足以单独判定完成。

第一条完整切片从 Linear 产品介绍开始，检验现有工作台样例未触及的产品说明、实际媒体、客户依据和外部动作；随后用商业报价、商品选择和长文等不同故事验证组合。具体来源内容仍以捕获字节为准，不把旧模型中的文字自动认定为原站事实。

该切片的[业务义务](cases/linear-app-home/case.json)、[基线失败](cases/linear-app-home/baseline-failures.json)、[当前进展](cases/linear-app-home/progress.json)分开记录。`prototype.html` 是实验产物；构建记录绑定输入、源码和输出，检查拒绝陈旧产物。它尚未通过完整网站验收，源码检查也不会自动替换已有部署。

Linear、Stripe 定价、少数派图片教程、华为手机目录、GOV.UK 登记说明、Azure VM 选型、GOV.UK NI 费率查询和阿里云 ECS 选型已有实际 HTTP/CSP 与跨设备的部分原型证据，八个案例仍待整站验收。对照入口可选择案例、业务任务和宽度，包含 20 个场景和 40 个截图组合。对照工具自身通过 48 项浏览器检查，保留来源完整截图及当前任务生成结果。构建器拒绝陈旧或未通过检查的输入。

[Azure VM 选型检查](cases/learn-microsoft-vm-sizes/prototype-checks.json)覆盖 24 个宽度、表现和任务组合。在浏览器里核对 family 归属、工作负载、原始跳转、命名脚注和退役状态，并用篡改显示值和链接的反例确认检查能拦住错误。 两种宽度都要求筛选后首条 family 名称无需滚动即可看到，Series 和 Size 的示例及来源脚注按各自的规则集显示。覆盖范围由[案例义务](cases/learn-microsoft-vm-sizes/case.json)给出，与来源体验的整体比较仍未完成。

[GOV.UK NI 浏览器检查](cases/gov-uk-ni-rates-letters/prototype-checks.json)覆盖雇员与雇主费率、类别说明、Class 1A 与 1B。已验证两套收入档、类别来源及对应官方链接，覆盖 32 个宽度、表现和任务组合。案例绑定冻结取证，不用于实时费率查询。

[阿里云 ECS 浏览器检查](cases/aliyun-com-product-ecs/prototype-checks.json)覆盖六个实例的规格、周期、数量及三个通用官方入口，共 24 个宽度、表现和任务组合。冻结页面的实例购买按钮未记录可核对的去向。

2026-11-22 起它也有自己的[声明任务面](cases/aliyun-com-product-ecs/declared-tasks.json)，三条对应 `case.json` 自己的三条故事；此前 `websitePassed` 是 false 因为「没有可判的对象」，不是判了不合格。每条任务的期望值都可在冻结 DOM 里独立复核（不是只跟烘出来的页面比），且各带一条必须变红的臂：改数值、改周期都会让页面自己的 `verify()` 失败。读数 `{ok:true,checks:8,scenarios:24,websitePassed:true,unverified:0}`。

重建并查看对照页面：

```sh
node benchmarks/build-exhibit.mjs
node benchmarks/serve-exhibit.mjs
```

默认本地入口为 <http://127.0.0.1:4189>。修改源代码后需重建模型并运行案例检查，再重建对照。它不会覆盖 0.8 演示的不可变资源包。

### 在隔离树里重建一个案例

要在不动仓库的前提下试改内核或来源，需要把案例**连同它读到的每一处输入**复制出去。少一样，
失败发生在很远的地方，而且读起来像是内核坏了。下面这条最小集合是实测出来的，不是推出来的
（证据 `../.scratch/817/stages.json`、`checks.json`、`confirm.jsonl`）：

```
semantic/                                   内核，含 build-reader.mjs / reader.css
benchmarks/cases/<case>/                    案例自身
benchmarks/captures/<case>/                 冻结捕获；少了这一处，build 报 ENOENT capture.json
benchmarks/source_dom.py                    build-model.mjs 把它列为指纹输入
benchmarks/reader-case-check.mjs            案例检查的入口；少了它 check 报 ERR_MODULE_NOT_FOUND
benchmarks/reference/                       只有 build 读旧模型（如 linear）时才需要
benchmarks/artifacts/                       只有来源带图片产物（如 linear、stripe）时才需要
```

三点值得记住：

1. **`semantic/dist/` 可有可无。**实测（`.scratch/817/dist.jsonl`）：带 103 个 dist 文件与完全不带时，
   `model.json` 都是 40,268 B / `419109a46553da8a`、`prototype.html` 都是 172,106 B / `baf3f89e4928dc9f`，
   check 都是 `{ok:true,checks:5,scenarios:32}`。
   没有代码把它当来源读。留着不会骗人，但会让树大一圈，也容易在比对文件清单时分心。
2. **`source_dom.py` 是指纹输入，不是工具。**`build-model.mjs` 把它列进 `inputs`，所以缺它时
   build 直接 ENOENT，而不是「提取器跑不了」。
3. **build 通过不等于树完整。**同一个少了 `reader-case-check.mjs` 的树，build 是绿的，check 才报错：
   `ERR_MODULE_NOT_FOUND ... benchmarks/reader-case-check.mjs`。建树后要跑到底。

已确认可跑通的三个集合（build + check 都绿）：

| 案例 | 需要的项 | check 读数 |
|---|---|---|
| `gov-uk-ni-rates-letters` | 上面第 1–5 行 | `{ok:true,checks:5,scenarios:32}` |
| `linear-app-home` | 再加 `reference/` 与 `artifacts/` | `{ok:true,checks:13,scenarios:16}` |
| `stripe-com-pricing` | 再加 `reference/` 与 `artifacts/` | `{ok:true,checks:15,scenarios:32}` |

另外，`progress.json` 记的是**构建时**的指纹。只把 `semantic/` 换掉不重跑 build，检查会报
`Stale reader case: ...`——那是陈旧，不是缺陷，别据此改结论。

## 全清单的来源状态

**`cases/36kr-com-search-ai/` 不是对标案例，不要给它找「声明任务面」。** 它没有
`case.json`、`prototype.html` 或门禁，入库的只有 `build-replay-fixtures.py` 与 `fixtures/`
（两批真实字段、两批数据可视化、一个明确的空结果、三份冻结 HTML）。它是**检索回放用的证据集**，
要回答的问题是「同一批输入重放会不会得到同一批结果、明确空结果会不会被伪装成零条」，
不是「读者能不能完成一项业务任务」。两者的可判对象不同，所以「它还没有声明任务面」
对它是错位的（我一度就是这么写的，并在待办里追了两轮）。

**它的实际状态：今天没有任何代码读这些夹具。** 全仓 `grep` 只有它自己的 `index.json`
与 `.cache/` 下的旧探针提到它们，`semantic/experiments/article-search/` 走的是自己的录制通道。
所以它目前是一份**没有消费者的冻结证据**，不是一条在跑的链路——这一点我先前写成「服务于
article-search」是推的，不是查到的。

公开文章检索正在补齐静态切片没有覆盖的参数输入和来源续取。原 36氪页面已取得真实首批、下一批和明确空结果的取证；当前再次访问要求验证码，实时端到端尚未通过。可明确启动保存样本的集成演示：

```sh
node semantic/experiments/article-search/server.mjs --recorded --port 4191
```

演示通过现有运行封套和通用阅读前端执行查询、继续取得结果、切换演示读者及准确重试。它不是实时搜索；未录制输入会拒绝并保留旧结果，不伪装成零条。来源排序、已取得数量和来源报告的总量分别保留，全文命中的标题不必重复关键词。适配器的[业务约束](../semantic/experiments/article-search/POLICY.md)、原始取证和录制输入分别保存；回放检查不计作原网站通过。后端持有原生续取状态，模型中没有滚动、分页按钮或站点选择器原语。

[http-source-status.json](http-source-status.json)记录 40 个原始目标的新 HTTP 取证和原始 HTML 诊断，链接到每份响应及其 SHA-256。当前 32 个取得响应，其中 6 个原始 HTML 文本稀少；8 个传输失败。浏览器内容、交互状态和信息归属仍需单独核对。HTTP 200 既不代表取到了主体内容，也不代表新引擎支持该案例；不能据此补造业务事实或删掉失败目标。

```sh
python benchmarks/capture-http.py
python benchmarks/inspect-http.py captures/http/index-<timestamp>.json
node benchmarks/capture-inventory.mjs
python benchmarks/inspect-browser.py captures/browser-audit-<timestamp>/index.json
```

`capture-http.py --id <inventory-id>` 可只取一项，`--proxy` 只影响该次传输；不关闭 TLS 验证。捕获按时间追加，不覆盖旧来源。当前推进商品选择、检索、服务办理和其余场景，同时补齐已有案例的整站故事与体验证据。原始清单全部保留，开发案例与冻结后检验分别登记。

`capture-inventory.mjs` 对原清单做双设备浏览器取证，复用已核对字节的成功捕获，其余目标最多两个独立 CPU 浏览器并行；日志与索引保存在新建的 `captures/browser-audit-<timestamp>/`。它不抓取另行登记的留出集，不提交登录、评论或订单。可用 `AUTOFE_BROWSER_PROXY` 指定该次浏览器代理，仍保留证书验证。页面有可读正文即可开始观察，不强制它必须使用 h1；取到错误页、登录墙或验证码并不代表业务内容可用，仍需来源检查。

最新浏览器[来源诊断](browser-source-status.json)覆盖全部 40 项：36 项取得捕获，4 项失败；正文稀少、入口变化和 404 分别标出。原始索引与失败捕获保留，成功捕获不等于主内容完整或任务可用。固定宽度网页在手机上可能有更宽的 CSS 布局视口，设备请求、布局视口、视觉缩放和图像尺寸分别记录。诊断同时展示原登记意图，不能凭 `mi15` 等历史文件名推断产品事实，也不能没有核对就贬弃旧策展内容。

原始图片可由显式 `asset-requests.json` 经 `capture-assets.py <case-folder>` 保存。字节身份、来源归属与视觉检查分别记录；`review-assets.mjs <case-folder>` 只生成原生浏览器分组预览，不会自动将其标为已目检。模型素材只能使用实际核对过的内容，不能靠文件名推测图中含义。

冻结后验证的样本应与开发案例分开登记；一旦用于修改语言或表现，该样本转为开发案例，不能继续声称独立留出通过。原 40 份模型已被旧实现使用，不能把它们冒充从未见过的新样本。

[首组保留样本登记](holdout/registration.json)已预先固定 6 个目标及其任务问题，当前尚未取其内容，也没有冻结候选引擎。它区分新站点与既有站点的新页面，不宣称统计代表性；开发清单完成后才绑定候选源码并开始检查。不能把登记动作当作泛化验证通过。
