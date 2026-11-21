import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkReaderCase} from '../../reader-case-check.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const oracle = JSON.parse(await fs.readFile(path.join(directory, 'source-oracle.json'), 'utf8'));
const normalize = value => value.replace(/\s+/g, ' ').trim();
const sortedRows = records => records.map(record => JSON.stringify(record)).sort();
const domFile = path.join(directory, '../../captures/stripe-docs-payments/browser-2026-11-13T08-08-27-867Z/dom-1440.html');
const shown = value => value === null ? '未知' : value === true ? '是' : value === false ? '否' : String(value);
// 源页面的分组是「h2 一级分区 →（更多指南内）子组标题」两层，「支付方式」在卡片区与更多指南各出现一次。
const idByHref = new Map(oracle.guides.map(guide => [guide.href, guide.id]));
const groups = oracle.groups.map(group => ({
  label: group.label,
  path: group.path,
  section: group.parent ?? group.label,
  ids: group.guides.map(guide => {
    const id = idByHref.get(guide.href);
    assert.ok(id, 'oracle 分组里的 href 应能对应到一条指南：' + guide.href);
    return id;
  }).sort(),
}));
assert.equal(groups.length, 9);
assert.equal(new Set(groups.map(group => group.path)).size, 9);
assert.equal(new Set(groups.map(group => group.section)).size, 5);
// 阅读器的查询是包含式匹配：卡片区的「支付方式」被「更多指南 / 支付方式」包含，只能靠一级分区字段单独定位；
// 其余分组路径互不为子串，直接用 groupPath。
const selectorOf = group => groups.some(other => other !== group && other.path.includes(group.path))
  ? {field: 'section', value: group.section}
  : {field: 'groupPath', value: group.path};
assert.deepEqual(selectorOf(groups.find(group => group.path === '支付方式')), {field: 'section', value: '支付方式'});
assert.deepEqual(selectorOf(groups.find(group => group.path === '更多指南 / 支付方式')), {field: 'groupPath', value: '更多指南 / 支付方式'});

await checkReaderCase({
  directory,
  script: import.meta.url,
  scenes: [
    {id:'card-area-payment-methods', task:'compare-routes', preview:true, query:{section:'支付方式'}},
    {id:'more-guides-payment-methods', task:'compare-routes', preview:true, query:{groupPath:'更多指南 / 支付方式'}},
    {id:'understand-options', task:'understand-payment-options', preview:true},
    {id:'official-links', task:'continue-official', preview:true},
  ],
  async inspect({browser, model, check}) {
    const run = (operation, payload = null) =>
      browser.evaluate('(' + operation.toString() + ')(' + JSON.stringify(payload) + ')');
    const verify = () => browser.evaluate('autoFEReader.verify().ok');
    const selectTask = id => browser.click('[data-reader-task="' + id + '"]');
    const clear = () => browser.click('[data-reader-clear-query]');
    const filter = async (field, value) => {
      await browser.fill('[name=reader-query-field]', field);
      await browser.fill('[name=reader-query-value]', value);
    };
    const rows = () => run(() => [...document.querySelectorAll('main [data-record]')].map(node => ({
      id: node.dataset.record,
      values: Object.fromEntries([...node.querySelectorAll('[data-property]')]
        .map(field => [field.dataset.property, field.textContent.trim()])),
      actions: [...node.querySelectorAll('[data-handoff] a')].map(link => link.getAttribute('href')),
    })));
    const idsOf = records => records.map(record => record.id).sort();
    const byId = records => Object.fromEntries(records.map(record => [record.id, record]));
    const byLabel = values => values.map(value => String(value)).sort();

    assert.equal(model.sources[0].sha256, oracle.sourceDocumentSHA256);

    // 每一条指南的名称、分组、说明、无需代码标记与官方地址都与冻结来源一致。
    await selectTask('compare-routes');
    const all = await rows();
    assert.equal(all.length, oracle.guides.length);
    assert.deepEqual(sortedRows(all.map(({values}) => [
      values.label, values.group, values.href, values.codeFree, values.description,
    ])), sortedRows(oracle.guides.map(guide => [
      guide.label, guide.group, guide.href, shown(guide.codeFree), shown(guide.description),
    ])));
    check('all twenty-nine guides keep their own label, group, description, 无需代码 flag and official address');

    // 标签自身不能充当身份：交换两条指南的地址必须被判错。
    const swapped = all.map(({values}) => [values.label, values.href]);
    const [firstHref, secondHref] = [swapped[0][1], swapped[1][1]];
    swapped[0][1] = secondHref;
    swapped[1][1] = firstHref;
    assert.notDeepEqual(sortedRows(swapped), sortedRows(oracle.guides.map(guide => [guide.label, guide.href])),
      'A swap of two valid addresses is incorrect');
    check('swapping two valid addresses breaks the guide-to-destination pairing');

    // 页面必须同时呈现两级分组：一级分区与所在分区路径各二十九格，五个分区、九条路径互不相同。
    const cells = field => run(field => [...document.querySelectorAll('main [data-property="' + field + '"]')]
      .map(node => node.textContent.trim()), field);
    const sectionCells = byLabel(await cells('section'));
    const pathCells = byLabel(await cells('groupPath'));
    assert.equal(sectionCells.length, 29);
    assert.equal(pathCells.length, 29);
    assert.deepEqual(sectionCells, byLabel(all.map(row => row.values.section)));
    assert.deepEqual(pathCells, byLabel(all.map(row => row.values.groupPath)));
    assert.deepEqual([...new Set(sectionCells)].sort(), byLabel(['支付选项', '支付方式', '支付之外', '平台和市场', '更多指南']));
    assert.equal(new Set(pathCells).size, 9);
    check('the prototype keeps both heading levels on all twenty-nine guides: five h2 sections and nine distinct group paths');

    // 九个分组标题各自只筛出自己的条目：同名的「支付方式」在卡片区与更多指南里分属不同路径。
    const groupResults = [];
    for (const group of groups) {
      const selector = selectorOf(group);
      await clear();
      await filter(selector.field, selector.value);
      assert.equal(await verify(), true, '分组「' + group.path + '」筛选后校验应通过');
      const filtered = await rows();
      assert.deepEqual(idsOf(filtered), group.ids, '分组「' + group.path + '」的条目不对');
      for (const record of filtered) {
        assert.equal(record.values.group, group.label, record.id + ' 的分组标题不符');
        assert.equal(record.values.groupPath, group.path, record.id + ' 的所在分区路径不符');
        assert.equal(record.values.section, group.section, record.id + ' 的一级分区不符');
      }
      groupResults.push({path: group.path, section: group.section, field: selector.field, count: filtered.length});
    }
    assert.deepEqual(groupResults.map(item => item.path), ['支付选项', '支付方式', '支付之外', '平台和市场',
      '更多指南 / 支付界面', '更多指南 / 管理支付', '更多指南 / 支付方式', '更多指南 / API 基础知识', '更多指南 / 开始开发']);
    assert.deepEqual(groupResults.map(item => item.section), ['支付选项', '支付方式', '支付之外', '平台和市场',
      '更多指南', '更多指南', '更多指南', '更多指南', '更多指南']);
    const countOf = groupPath => groupResults.find(item => item.path === groupPath).count;
    assert.equal(countOf('支付方式'), 3);
    assert.equal(countOf('更多指南 / 支付方式'), 4);
    assert.equal(groupResults.reduce((sum, item) => sum + item.count, 0), 29);
    check('each of the nine source group paths keeps exactly its own guides — card-area 支付方式 three, 更多指南 / 支付方式 four');

    // 「无需代码」只在来源标了徽标的两条指南上。
    await clear();
    const codeFree = all.filter(row => row.values.codeFree === '是');
    assert.deepEqual(byLabel(codeFree.map(row => row.values.label)), byLabel(['动态支付方式', '充值并发送提现']));
    assert.deepEqual(codeFree.map(row => row.id).sort(), ['dynamic-payment-methods', 'global-payouts']);
    assert.equal(all.filter(row => row.values.codeFree === '否').length, 27);
    assert.equal(oracle.codeFreeCount, 2);
    check('only the two guides the source badges as 无需代码 show that flag');

    // 地址不能被就地改写：改一条已验证的地址，页面必须自报不通过。
    const setVisibleField = async (id, field, value) => run(({id, field, value}) => {
      const node = document.querySelector('[data-record="' + id + '"] [data-property="' + field + '"]');
      const previous = node.textContent;
      node.textContent = value;
      return previous;
    }, {id, field, value});
    const target = byId(all)['dynamic-payment-methods'];
    assert.equal(target.values.href, 'https://docs.stripe.com/payments/payment-methods/dynamic-payment-methods');
    const oldHref = await setVisibleField('dynamic-payment-methods', 'href', 'https://docs.stripe.com/payments/link');
    assert.equal(await verify(), false);
    await setVisibleField('dynamic-payment-methods', 'href', oldHref);
    assert.equal(await verify(), true);
    check('relabelling one guide with another valid address is rejected, and restoring it passes again');

    // 每条指南的 handoff 挂在它自己的记录上，指向自己的原始地址。
    await selectTask('continue-official');
    const handoffs = await run(() => [...document.querySelectorAll('main [data-handoff]')].map(node => ({
      id: node.dataset.handoff,
      target: node.querySelector('[data-handoff-purpose]')?.getAttribute('href'),
      label: node.querySelector('[data-handoff-label]')?.textContent.trim(),
      record: node.closest('[data-record]')?.dataset.record ?? null,
    })));
    assert.equal(handoffs.length, oracle.guides.length);
    const expectedPairs = sortedRows(oracle.guides.map(guide => [guide.label, guide.href]));
    assert.deepEqual(sortedRows(handoffs.map(item => [item.label, item.target])), expectedPairs);
    const swapHandoffs = handoffs.map(item => ({...item}));
    [swapHandoffs[0].target, swapHandoffs[1].target] = [swapHandoffs[1].target, swapHandoffs[0].target];
    assert.notDeepEqual(sortedRows(swapHandoffs.map(item => [item.label, item.target])), expectedPairs,
      'A swap of two valid handoff targets is incorrect');
    for (const item of handoffs) {
      assert.ok(item.record, item.id + ' 应挂在指南记录上');
      assert.equal(item.id, 'guide-' + item.record, item.id + ' 挂错了记录');
    }
    assert.deepEqual(byLabel(handoffs.map(item => item.target)), byLabel(model.actions.map(action => action.target)));
    check('twenty-nine handoffs each sit inside their own guide record and point at that guide\'s address');

    // 冻结页面本身带这些分组标题、无需代码徽标与地址片段。
    const dom = normalize(await fs.readFile(domFile, 'utf8'));
    for (const heading of ['支付选项', '支付方式', '支付之外', '平台和市场', '更多指南', '支付界面', '管理支付', 'API 基础知识', '开始开发'])
      assert.ok(dom.includes(heading), '冻结页面缺少分组标题 ' + heading);
    assert.ok(dom.includes('无需代码'), '冻结页面缺少无需代码徽标');
    for (const fragment of ['/payments/payment-methods/dynamic-payment-methods', '/global-payouts', '/connect/saas', '/agents'])
      assert.ok(dom.includes(fragment), '冻结页面缺少地址 ' + fragment);
    for (const guide of oracle.guides) assert.ok(dom.includes(normalize(guide.label)), '冻结页面缺少指南 ' + guide.label);
    for (const hidden of oracle.hiddenTabs) assert.ok(dom.includes(hidden), '冻结页面缺少标签 ' + hidden);
    check('the frozen source page itself carries every group heading, the badge, the addresses and the five tabs');

    await selectTask('compare-routes');
    await clear();
    assert.equal(await verify(), true);
  },
});
