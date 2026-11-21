import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkReaderCase} from '../../reader-case-check.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const oracle = JSON.parse(await fs.readFile(path.join(directory, 'source-oracle.json'), 'utf8'));
const normalize = value => value.replace(/\s+/g, ' ').trim();
const sortedRows = records => records.map(record => JSON.stringify(record)).sort();
const domFile = path.join(directory, '../../captures/aliyun-com-product-ecs/browser-2026-11-13T08-14-50-705Z/dom-1440.html');

await checkReaderCase({
  directory,
  script: import.meta.url,
  scenes: [
    {id:'compare-cores', task:'compare-instances', preview:true, query:{cores:{eq:4}}},
    {id:'compare-term', task:'compare-instances', preview:true, query:{term:'1个月'}},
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

    // 每个推荐实例的规格、周期、数量都与冻结来源一致，且冻结页面没有可核对的购买目标。
    await selectTask('compare-instances');
    const all = await rows();
    assert.equal(all.length, oracle.cards.length);
    assert.deepEqual(sortedRows(all.map(({values, actions}) => [
      values.offer, values.cores, values.memory, values.term, values.quantity, actions,
    ])), sortedRows(oracle.cards.map(card => [
      card.label, String(card.cores), String(card.memory), card.term, String(card.quantity),
      card.purchaseTarget ? [card.purchaseTarget] : [],
    ])));
    for (const card of oracle.cards) assert.equal(card.purchaseTarget, null);
    for (const record of all) assert.deepEqual(record.actions, [], record.id + ' 不应凭空出现购买目标');
    check('six original offers keep their own cores, memory, term and quantity, and none invents a purchase target');

    // 同为 4 核 8G 的实例仍须保留各自周期。
    await filter('cores', '4');
    assert.equal(await verify(), true);
    const four = await rows();
    assert.deepEqual(idsOf(four), ['c9a', 'c9i']);
    assert.deepEqual(byLabel(four.map(row => row.values.memory)), ['8', '8']);
    assert.deepEqual(sortedRows(four.map(row => [row.id, row.values.term])), sortedRows([['c9a', '1个月'], ['c9i', '1年']]));
    check('the two four-core 8G offers retain distinct identities and terms');

    await browser.click('[data-reader-add-query]');
    await browser.fill('[name=reader-query-field-1]', 'memory');
    await browser.fill('[name=reader-query-value-1]', '8');
    assert.equal(await verify(), true);
    assert.deepEqual(idsOf(await rows()), ['c9a', 'c9i']);

    await clear();
    await filter('cores', '2');
    assert.equal(await verify(), true);
    const two = await rows();
    assert.deepEqual(idsOf(two), ['c9ae', 'e', 'g9i', 'u2a']);
    assert.deepEqual(Object.fromEntries(two.map(row => [row.id, row.values.memory])), {c9ae: '4', e: '2', g9i: '8', u2a: '4'});
    assert.deepEqual(byLabel(two.map(row => row.values.term)), ['1年', '1年', '1年', '1年']);
    check('two-core offers stay distinct by memory, so cores alone cannot stand in for the specification');

    // 同规格不同周期：4核8G 的 c9i 是 1年，c9a 是 1个月。
    await clear();
    await filter('term', '1个月');
    assert.equal(await verify(), true);
    assert.deepEqual(idsOf(await rows()), ['c9a']);
    const setVisibleField = async (id, field, value) => run(({id, field, value}) => {
      const node = document.querySelector('[data-record="' + id + '"] [data-property="' + field + '"]');
      const previous = node.textContent;
      node.textContent = value;
      return previous;
    }, {id, field, value});
    await clear();
    const c9a = byId(await rows())['c9a'];
    assert.equal(c9a.values.term, '1个月');
    const oldTerm = await setVisibleField('c9a', 'term', '1年');
    assert.equal(await verify(), false);
    await setVisibleField('c9a', 'term', oldTerm);
    assert.equal(await verify(), true);
    check('a monthly 4-core 8G offer cannot be relabelled as the yearly offer with the same specification');

    // 三项官方入口来自原页，挂在语句而非记录上。
    await selectTask('continue-official');
    const handoffs = await run(() => [...document.querySelectorAll('main [data-handoff]')].map(node => ({
      id: node.dataset.handoff,
      target: node.querySelector('[data-handoff-purpose]')?.getAttribute('href'),
      label: node.querySelector('[data-handoff-label]')?.textContent.trim(),
      inRecord: node.closest('[data-record]') !== null,
    })));
    assert.equal(handoffs.length, Object.keys(oracle.handoffs).length);
    const expectedHandoffs = sortedRows(Object.entries(oracle.handoffs));
    const sourcePairs = entries => sortedRows(entries.map(({label, target}) => [label, target]));
    assert.deepEqual(sourcePairs(handoffs), expectedHandoffs);
    const swapped = handoffs.map(item => ({...item}));
    [swapped[0].target, swapped[1].target] = [swapped[1].target, swapped[0].target];
    assert.notDeepEqual(sourcePairs(swapped), expectedHandoffs, 'A swap of two valid targets is incorrect');
    for (const item of handoffs) assert.equal(item.inRecord, false, item.id + ' 不该挂在推荐实例记录上');
    const modelTargets = model.actions.map(action => action.target);
    assert.deepEqual(byLabel(handoffs.map(item => item.target)), byLabel(modelTargets));
    check('three official handoffs point at the original destinations and stay on the statement, not on the offers');

    const dom = await fs.readFile(domFile, 'utf8');
    for (const fragment of ['/product/ecs/pricing', '/product/ecs/getting-started', 'https://free.aliyun.com/'])
      assert.ok(dom.includes(fragment), '冻结页面缺少入口 ' + fragment);
    for (const card of oracle.cards) assert.ok(normalize(dom).includes(normalize(card.label)), '冻结页面缺少推荐实例 ' + card.label);
    for (const label of Object.keys(oracle.handoffs)) assert.ok(dom.includes(label), '冻结页面缺少入口名称 ' + label);
    assert.ok(dom.includes('1个月'), '冻结页面缺少 1个月 周期');
    check('the frozen source page itself carries the six offer labels, both terms and the three official destinations');

    await selectTask('compare-instances');
    await clear();
    assert.equal(await verify(), true);
  },
});
