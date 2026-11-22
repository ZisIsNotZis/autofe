// Interface wording only. Everything here describes the reader's own chrome; business content
// comes from the model. Renderers and observers read the same table so a visible label can be
// verified against the language the document declares.
const zh={
  language:'zh-CN',
  readingMode:'阅读方式',orderReading:'顺序阅读',relationsComparison:'关系与对照',
  keepsContent:'保留内容、适用范围与来源。',chooseTask:'选择阅读任务',aboutPage:'关于本页',
  footerNote:'内容依据注明的来源与获取时间，不实时更新。',
  brand:'AutoFE · 同一份含义，不同阅读方式',searchInMaterial:'在当前资料中查找',
  relExplains:'解释',relSupports:'支持',relQualifies:'限定',relContrasts:'对照',
  ctxQualifies:'阅读时需同时考虑',ctxSupports:'这项说明的依据',ctxExplains:'相关解释',
  pointPrefix:'要点 ',focusSuffix:' · 当前要理解的内容',
  verifiableFacts:'可核查的事实依据',howConnects:'这些内容怎样关联',
  howStatementsConnect:'查看说明间的关系',sourcesScope:'来源与范围',backToSources:'回到原始依据',
  checkTaskSources:'检查任务与来源声明',
  unknown:'未知',yes:'是',no:'否',
  coverageComplete:'当前范围完整',coveragePartial:'部分资料',coverageSnapshot:'来源快照',
  tableHint:'↔ 横向滚动查看其余属性，或切换为逐项阅读。',
  objectHeader:'对象',resourcesHeader:'内容与后续操作',
  emptyTitle:'没有匹配的记录',emptyBody:'请修改查询。这不表示来源中不存在相关对象。',
  checkViewClaims:'检查本次投影的语义义务与来源',
  noOrder:'这些对象没有业务上的先后顺序。',orderBasis:'顺序依据：',
  showRecordsBefore:'查看 ',showRecordsAfter:' 条完整记录',supportingContext:n=>'详细依据与说明（'+n+'）',
  scrollableAria:label=>label+'，可横向滚动',
  sourceLabel:(index,host)=>'来源 '+index+' · '+host,
  queryEquals:'等于',queryLte:'不超过',queryGte:'不少于',queryBetween:'介于',queryContains:'包含此金额',spanOpen:'及以上',
  // #1773: a band the source states as "Over £967 a week" — the figure itself is not in it.
  spanAbove:'超过',spanBetween:'至',
  // #1789: the source's own wording is something a reader can go and look at, not something the
  // page decides to print for them. It stays collapsed until they open it.
  valueListSummary:field=>'看看「'+field+'」有哪些写法',valueListNote:field=>'这些是当前资料在「'+field+'」上实际出现过的写法；选一个就填进条件。不是闭集，引擎仍按包含关系匹配。',
  // The second end of one range condition: it is the same condition, so it is labelled as its upper end.
  rangeUpperAria:label=>label+'的上限',
  queryScope:'条件同时适用，仅查找当前已取得的资料。',
  // Why a row is in the answer: the field and the stored text that matched. A lookup that finds
  // more than the reader expects must be readable on the page, not inferred from the query.
  matchReason:(field,value)=>'因「'+field+'」包含「'+value+'」而列出',
  // A boolean is not a word the reader typed; saying "contains true" prints a machine value. The
  // reason a boolean row is here is that the field IS the stated value.
  matchReasonBoolean:(field,value)=>'因「'+field+'」为「'+(value==='true'?zh.yes:zh.no)+'」而列出',
  matchAll:'同时满足以下条件',matchAny:'满足任一条件',matchLabel:'条件之间的关系',
  queryCount:(shown,total)=>'显示 '+shown+' / '+total+' 条资料',
  // #1467: an answer about a quantity is only complete for the records that STATE that quantity.
  // The empty-result text already says an empty answer is not evidence of absence; a non-empty one
  // needs the same honesty about the rows that were never checked, or "18 / 54" reads as "the 18".
  undecidedTitle:count=>'另有 '+count+' 条记录没有参与比较',
  undecidedBody:(fields,count)=>'来源未列出这些记录的'+fields+'，所以无法判断是否满足你给的条件；它们既不在上面的结果里，也不代表不满足。',
  undecidedList:records=>'未参与比较：'+records.join('、'),
  // #1489: a qualification that points at another SET of records, not at a sentence. The reader
  // asking "what will be charged on my transaction" cannot use the surcharges without the rate they
  // are added to, so the composed records travel with the answer and say why they are here.
  // #1509: where the base rate sits in the source is a fact about the SOURCE, not about how many
  // surcharges the reader's conditions matched. Both branches state it through this one phrase, so an
  // empty answer can never describe the source's layout differently from a non-empty one.
  compositionPosition:'价格段',
  compositionTitle:(label,answered)=>answered?'上面这些附加费所加的基准费率：'+label:'同一价格段里的基础报价：'+label,
  compositionNote:(subject,label,answered)=>answered
    ?'这块基准费率与那些加收条件在来源里写在同一'+zh.compositionPosition+'（基础报价在前，加收条件接在后面），所以两块要一起读。下面的计费口径与数字是来源原话，本页只说明这两块的关系。上面 '+answered+' 条只说明哪几条附加费命中了你的条件——它们与这块基准合起来这一笔要多少，来源没有写，本页也不替你算。'
    :'你问的「'+subject+'」按你的条件一条也没命中，那只说明这些条件没有选出来源里的任何一条附加费——它不说明这块基础费率不适用。「'+label+'」与那几条加收条件在来源里写在同一'+zh.compositionPosition+'（基础报价在前，加收条件接在后面），下面的计费口径与数字是来源原话，本页只说明两者同处一段。它没有参与上面这项查询，也不因为那条查询为空而变成不适用；你这笔交易是否落在这块口径里、加收之后到底多少，来源没有替你判断，本页也不替你算。',
  // #1601: an empty answer has two causes that need opposite actions, and naming the wrong one is
  // worse than saying nothing: where the conditions genuinely never co-occur, "switch to 满足任一" is a
  // dead end the reader reads as a broken page. The page can tell the two apart -- it can ask the same
  // engine what the other connector would return -- so it names the cause and the action in one move.
  queryEmptySingle:'。没有记录满足这个条件——换一项，或放宽它。',
  queryEmptyConnector:n=>'。没有一条记录同时满足这里的所有条件，但满足其中任意一条的记录有 '+n+' 条：把「条件之间的关系」拨到「满足任一条件」就能看到它们。若你要的确实是每条都成立，就得放宽或换掉其中一条。',
  queryEmptyNeither:'。没有任何一条记录满足其中任意一条条件，把「条件之间的关系」拨到「满足任一条件」也一样是 0 条——要改的是条件本身：换一项，或放宽其中一条。',
  queryEmptyAnyEmpty:'。没有任何一条记录满足其中任意一条条件——要改的是条件本身：换一项，或放宽其中一条。',
  // Only when the page cannot count the other connector. Two causes, both stated, no claim about which.
  queryEmptyUnknown:'。可能没有一条记录同时满足这些条件——那就把「条件之间的关系」拨到「满足任一条件」看看；也可能连任意一条都没命中——那就得换一项或放宽一条。上面框里能选的关系只有这两种。',
  // #1446: when an input is refused, the rows on screen do not answer what was just typed. Saying so
  // is cheaper than clearing the reader's work, and it stops a stale answer from reading as an answer.
  queryStale:'当前条件无效，下面显示的不是这些条件下的结果。',
  // #1819: says WHERE the answer is, not how many -- the row count on the same line already says
  // that, and two counts next to each other read as a contradiction.
  answerJump:n=>'↓ 跳到第一条答案',
  // #1733: the source's own values, on screen, so a reader does not have to reproduce a caption's
  // wording from memory. "来源里出现过的写法" is deliberately weaker than "可选值": the query matches
  // part of a value, so this list is where to start, not the only thing that can work.
  valuesInSource:n=>'这一项在来源里只写过 '+n+' 种写法，可以直接点选（不用自己拼）：',
  useValue:value=>'用「'+value+'」作为这个条件的值',
  valueNotInSource:(asked,known)=>'你输入的「'+asked+'」不是来源里出现过的写法；来源里这个字段只写过：'+known+'。点上面的写法就能直接查到——本页不会替你把它换成别的词。',
  // Same fact, but the list is collapsed: do not claim a control is "above" when it is not shown.
  valueNotInSourceClosed:(asked,known)=>'你输入的「'+asked+'」不是来源里出现过的写法；来源里这个字段只写过：'+known+'。展开上面的「这一项在来源里…」就能点选——本页不会替你把它换成别的词。',
  addCondition:'添加条件',clearCondition:'清除',removeConditionShort:'移除',findLabel:'查找',
  // #1450: one more value for the SAME field in this row ("replacement or inversion").
  addValue:'或者…',removeValueLabel:label=>'移除「'+label+'」的这个取值',errorNoMoreValues:'这个字段已经是数值条件，不能再添加取值。',
  findAria:'按哪项信息查找',removeCondition:'移除此条件',
  allOption:'全部',searchPlaceholder:label=>'搜索'+label,numericAria:'数值条件',
  errorDuplicateField:'查询属性重复或不存在。',errorBadNumber:'请输入有效数值。',
  errorBadCondition:'请输入有效的数值条件。',errorBadRange:'「介于」需要填写两个数值。',errorRangeReversed:'下限不能大于上限。',errorBadBoolean:'请选择是或否。',errorBadMatch:'请选择条件之间的关系。',
};
const en={
  language:'en',
  readingMode:'Reading mode',orderReading:'In order',relationsComparison:'Relations and comparison',
  keepsContent:'Keeps the content, its scope and its sources.',chooseTask:'Choose a reading task',
  aboutPage:'About this page',
  footerNote:'Content follows the cited sources and their capture time; it is not live.',
  brand:'AutoFE · One meaning, different ways to read',searchInMaterial:'Search within this material',
  relExplains:'explains',relSupports:'supports',relQualifies:'qualifies',relContrasts:'contrasts',
  ctxQualifies:'Read together with',ctxSupports:'What this rests on',ctxExplains:'Related explanation',
  pointPrefix:'Point ',focusSuffix:' · what you are reading now',
  verifiableFacts:'Verifiable source facts',howConnects:'How this content connects',
  howStatementsConnect:'Show how the statements connect',sourcesScope:'Sources and scope',
  backToSources:'Back to the original sources',checkTaskSources:'Check the task and source claims',
  unknown:'Unknown',yes:'Yes',no:'No',
  coverageComplete:'Complete for this scope',coveragePartial:'Partial material',coverageSnapshot:'Source snapshot',
  tableHint:'↔ Scroll sideways for the remaining attributes, or switch to reading one item at a time.',
  objectHeader:'Object',resourcesHeader:'Content and next steps',
  emptyTitle:'No matching records',
  emptyBody:'Change the query. This does not mean the source lacks such objects.',
  checkViewClaims:'Check what this view claims and its sources',
  noOrder:'These objects have no business order.',orderBasis:'Ordered by: ',
  showRecordsBefore:'Show all ',showRecordsAfter:' records',supportingContext:n=>'Supporting details and notes ('+n+')',
  scrollableAria:label=>label+', scrolls sideways',
  sourceLabel:(index,host)=>'Source '+index+' · '+host,
  queryEquals:'equals',queryLte:'at most',queryGte:'at least',queryBetween:'between',queryContains:'includes this amount',spanOpen:'and above',
  spanAbove:'more than',spanBetween:'to',
  valueListSummary:field=>'See the wordings “'+field+'” actually uses',valueListNote:field=>'These are the wordings this material actually holds for “'+field+'”. Picking one fills it in. Not a closed set: the engine still matches by containment.',
  rangeUpperAria:label=>'Upper end of '+label,
  queryScope:'All conditions apply together; only the material already retrieved is searched.',
  matchReason:(field,value)=>'Listed because '+field+' contains “'+value+'”',
  matchReasonBoolean:(field,value)=>'Listed because '+field+' is “'+(value==='true'?en.yes:en.no)+'”',
  matchAll:'All of the following apply',matchAny:'Any one of these applies',matchLabel:'How the conditions combine',
  queryCount:(shown,total)=>'Showing '+shown+' / '+total+' records',
  undecidedTitle:count=>count+' more records were not compared',
  undecidedBody:(fields,count)=>'The source states no '+fields+' for these records, so whether they meet the condition cannot be decided. They are neither in the answer above nor shown as failing it.',
  undecidedList:records=>'Not compared: '+records.join(', '),
  // #1509: one phrase, both branches -- the source's layout does not depend on how many rows matched.
  compositionPosition:'price block',
  compositionTitle:(label,answered)=>answered?'The base rate these surcharges are added to: '+label:'The base quote in the same '+en.compositionPosition+': '+label,
  compositionNote:(subject,label,answered)=>answered
    ?'This base rate and those surcharge conditions are written in the same '+en.compositionPosition+' of the source (the base quote first, the conditions after it), so the two have to be read together. The basis and figures below are the source\u2019s own words; this page only states how the two parts relate. The '+answered+' row(s) above say which surcharges met your conditions -- what they add up to for this transaction is not stated by the source, and this page does not work it out for you.'
    :'None of the surcharges you asked for met your conditions. That only means these conditions selected none of the surcharges the source lists -- it does not mean this base rate does not apply. “'+label+'” and those surcharge conditions are written in the same '+en.compositionPosition+' of the source (the base quote first, the conditions after it); the basis and figures below are the source\u2019s own words, and this page only says the two share one block. It did not take part in the query above, and an empty query does not turn it into “not applicable”; whether your transaction falls under this basis, and what it comes to with the surcharges, is not decided by the source for you, and this page does not work it out either.',
  queryEmptySingle:'. No record meets this condition -- change it, or loosen it.',
  queryEmptyConnector:n=>'. No record meets all of these conditions, but '+n+' record'+(n===1?' meets':'s meet')+' at least one of them: set “How the conditions combine” to “Any one of these applies” to see '+(n===1?'it':'them')+'. If you did mean every condition, loosen or change one of them.',
  queryEmptyNeither:'. No record meets any one of these conditions, so setting “How the conditions combine” to “Any one of these applies” is still 0 -- what has to change is the conditions themselves: change one, or loosen it.',
  queryEmptyAnyEmpty:'. No record meets any one of these conditions -- what has to change is the conditions themselves: change one, or loosen it.',
  queryEmptyUnknown:'. Either no record meets all of these conditions -- then set “How the conditions combine” to “Any one of these applies” and look -- or none of them was met at all, and then one condition has to change or be loosened. The box above offers only those two relations.',
  queryStale:'The current condition is not valid; the rows below are not its answer.',
  // Says WHERE, not how many: the status line beside it already prints "Showing 2 / 96", and a label
  // repeating "2 records below" read as a second, contradictory count. Kept short so the line does
  // not wrap (wrapping cost 29px of height above the answer: 1031px -> 1060px on the NI page).
  answerJump:n=>'↓ Go to the first answer',
  valuesInSource:n=>'The source writes this '+(n===1?'value in '+n+' way':'in '+n+' ways')+' -- pick one instead of retyping it:',
  useValue:value=>'Use “'+value+'” as the value of this condition',
  valueNotInSource:(asked,known)=>' “'+asked+'” is not wording this field holds in the source; the source only writes: '+known+'. Click one above to reach it directly -- this page will not swap your words for others on your behalf.',
  valueNotInSourceClosed:(asked,known)=>' “'+asked+'” is not wording this field holds in the source; the source only writes: '+known+'. Expand “The source writes this …” above to pick one -- this page will not swap your words for others on your behalf.',
  addCondition:'Add condition',clearCondition:'Clear',removeConditionShort:'Remove',findLabel:'Find',
  addValue:'or…',removeValueLabel:label=>'Remove this value of '+label,errorNoMoreValues:'This field is already a numeric condition and cannot take another value.',
  findAria:'Search by which piece of information',removeCondition:'Remove this condition',
  allOption:'All',searchPlaceholder:label=>'Search '+label,numericAria:'Numeric condition',
  errorDuplicateField:'Query field is duplicated or unknown.',errorBadNumber:'Enter a valid number.',
  errorBadCondition:'Enter a valid numeric condition.',errorBadRange:'“Between” needs two numbers.',errorRangeReversed:'The lower end cannot be above the upper end.',errorBadBoolean:'Choose yes or no.',errorBadMatch:'Choose how the conditions combine.',
};
export const uiLanguages=[zh.language,en.language];
export function uiLanguage(language){return String(language??'').toLowerCase().startsWith('en')?en.language:zh.language;}
export function uiText(language){return uiLanguage(language)===en.language?en:zh;}
export const relationLabels=language=>{const t=uiText(language);return {explains:t.relExplains,supports:t.relSupports,qualifies:t.relQualifies,contrasts:t.relContrasts};};
export const coverageLabels=language=>{const t=uiText(language);return {complete:t.coverageComplete,partial:t.coveragePartial,snapshot:t.coverageSnapshot};};
export const numericQueryOperators=language=>{const t=uiText(language);return {eq:t.queryEquals,lte:t.queryLte,gte:t.queryGte,between:t.queryBetween,contains:t.queryContains};};
