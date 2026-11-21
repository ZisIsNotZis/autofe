# 判据：一条「价格落在某个区间内」的业务任务（#1446）

写定时间：本文件 mtime，**先于**本轮任何代码改动、任何模型重烘与任何读数。

## 零、要判的那句话

读者的话：「我想要**参考起价在 3000 到 6000 之间**的手机。」

这不是我编的问法。它是购物目录页面最普通的一类提问，而且这句话的两个端点属于**同一个业务数量**——不是两个不同的属性，也不是两个不同的记录。

## 一、为什么它现在答不出来（改前已实测，不是推断）

不是「页面没配规则」，也不是「模型没建字段」。`price` 字段在模型里存在、类型是 number、读者控件也已经轮得到它。答不出来的原因是**查询语言缺一个词**：

```
node -e "compile(model,'find-phone',{price:{gte:3000,lte:6000}})"
  => THROW  Expected one finite numeric query comparison
node -e "compile(model,'find-phone',{price:{between:[3000,6000]}})"
  => THROW  Expected one finite numeric query comparison
```

`semantic/core.mjs` 的 `NUMERIC_QUERY_OPERATORS=['eq','lte','gte']` 每个算子只带一个端点，校验处要求 `Object.keys(value).length===1`。于是「一个数量、一个条件、两个端点」在任何数值字段上都写不出来。

`core.mjs` 里已经有一句注释承认过这件事：「One business quantity, one condition. Without this a reader had to type the same weekly figure into two separate bounds and could submit bounds that contradict.」——但它只对 `span` 类型实现了（`contains`），普通 `number` 字段没有。

**所以这一刀的判据是：一个普通数值字段上，「介于两个端点之间」必须是可表达的。** 不许用「加两条条件行再靠连接词 `all` 凑」来充数：那正是上面注释说的「两个可能互相矛盾的边界」，而且读者控件按字段去重（`errorDuplicateField`），同一个字段根本开不出第二行——这一点是结构性的，不是配置问题。

## 二、要成立的形态

1. 算子是查询语言的一等属性：`{price:{between:[low,high]}}`，两个端点都必须是有限数且 `low<=high`；`low>high` 是调用错误，要报错而不是静默返回空集。
2. 读者在**页面上**能选到这个算子，并填两个端点；不许任何案例替读者预选它。
3. 命中理由（`matchReasons`）不得因为值是数组而把数组当关键词去比对——那会在屏上印出「因「参考起价」包含「3000,6000」而列出」这种假理由。
4. **默认路径不动**：`eq/lte/gte` 的语义、query 形状、选项文案、页面字节中与它们有关的部分一律不变；已验九臂的读数不得移动。
5. 端点边界是**闭区间**：价格恰好等于 low 或 high 的记录在集合内。这是源文 sop 的读法（「3000 到 6000 之间」在日常汉语里含两端），判据把它写定，避免事后按读数挑口径。

## 三、期望值怎么算（独立，不 import 被测实现）

`accept-price-range.mjs` 只读冻结源的 DOM（`dom-1440.html`），按 `class="product-wrap"` 的产品卡片结构取「标题链接里的 id」与「`class="price-origin"` 里的价格数字」，全文件不写任何产品名、价格、记录 id，也不 import `semantic/` 的任何代码。期望集合 = 源里价格非 null 且 `low<=price<=high` 的记录。

被测侧只经**交付页自己的读者控件**取数，然后双向比对（源有而页面缺 = 错；页面有而源不支持 = 错）。

## 四、什么算我错（六条）

1. **我为了让这条绿，给这个案例写了一条专用推导**（比如在 `build-model.mjs` 里算好一个「3000-6000 档」字段，或为 price 加一个预置区间）。这条任务必须是引擎的表达能力在答。
2. **期望值来自被测实现**（import 了 `core.mjs` 的 `compile`，或复用了页面算出的记录集合再自比）。
3. **`low>high` 静默返回空集**而不是报错——那会让读者把「我填反了」读成「没有这种手机」。
4. **命中理由是假的**：数组被当关键词印上屏。
5. **默认路径被改软**：已有 `lte/gte/eq` 的语义、选项清单或既有页面读数发生变化（已验九臂里任何一条翻红即算）。
6. **红臂对改动不敏感**：把 `between` 的语义故意弄坏（比如端点开闭写反、或退化成只看 low），这条任务必须翻红并指名。做不到这一点，说明这条绿是橡皮章。

## 五、判据落在哪

- 声明任务入 `declared-tasks.json`，`expects` 写清闭区间与双向比对。
- 独立入口 `accept-price-range.mjs` 产出读数，案例 `check-prototype.mjs` 用同一对读数产生 `taskEvidence`，再交 `website-passed.mjs`。
- 若重烘后仍红，`websitePassed` 变 `false` 就是真结论，照实报，不改口径去救。
