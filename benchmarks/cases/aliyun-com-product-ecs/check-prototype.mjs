import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkReaderCase} from '../../reader-case-check.mjs';

// The case's declared business face. Before this file existed, websitePassed was false for this case
// because there was nothing that could be judged -- not because something was judged and failed. The
// face is a file, never a constant here, and every expectation below is re-derived at check time from
// source-oracle.json and from what the delivered page shows, never from model.json.
const declaredTasks = JSON.parse(await fs.readFile(new URL('./declared-tasks.json', import.meta.url), 'utf8'));
const declaredTasksBytes = await fs.readFile(new URL('./declared-tasks.json', import.meta.url));
const taskEvidence = {};

const directory = path.dirname(fileURLToPath(import.meta.url));
const oracle = JSON.parse(await fs.readFile(path.join(directory, 'source-oracle.json'), 'utf8'));
const normalize = value => value.replace(/\s+/g, ' ').trim();
const sortedRows = records => records.map(record => JSON.stringify(record)).sort();
const domFile = path.join(directory, '../../captures/aliyun-com-product-ecs/browser-2026-11-13T08-14-50-705Z/dom-1440.html');

await checkReaderCase({
  directory,
  script: import.meta.url,
  declaredTasks,
  declaredTasksBytes,
  taskEvidence,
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

    // ---------------------------------------------------------------- declared task face
    // Each task is DRIVEN here with reader controls only, and each carries an arm that must go red.
    // A distinction that survives every mutation is not being enforced, so the negative arms assert
    // the page's OWN verify() goes false -- they never consult a second, friendlier oracle.
    // `compact` compares wording with whitespace squashed, so a re-wrapped line is not a difference.
    // `compact` compares wording with whitespace squashed, so a re-wrapped line is not a difference.
    const compact = text => String(text ?? '').replace(/\s+/g, '');
    // The frozen DOM twice: squashed for wording comparison, raw for locating a label on its href.
    const frozenRawDom = await fs.readFile(domFile, 'utf8');
    const frozenDom = compact(frozenRawDom);
    const setText = (selector, value) => run(({selector, value}) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const previous = node.textContent;
      node.textContent = value;
      return previous;
    }, {selector, value});
    const statements = () => run(() => [...document.querySelectorAll('[data-story-statement]')].map(node => ({
      label: node.parentElement.querySelector('[data-story-label]')?.textContent?.trim() ?? null,
      text: node.textContent.trim(),
    })));

    // Task 1: the two availability scopes, each figure attached to its own wording.
    try {
      await selectTask('understand-ecs');
      assert.equal(await verify(), true);
      const shown = await statements();
      const availability = shown.find(entry => entry.text.includes('99.975%')) ?? null;
      const sourceLine = oracle.benefits['高稳定性'];
      const figuresAttached = Boolean(availability)
        && availability.label === '高稳定性'
        // Order matters: each figure must FOLLOW the scope it belongs to, not merely co-occur with it.
        && availability.text.indexOf('单实例') >= 0
        && availability.text.indexOf('单实例') < availability.text.indexOf('99.975%')
        && availability.text.indexOf('99.975%') < availability.text.indexOf('跨可用区')
        && availability.text.indexOf('跨可用区') < availability.text.indexOf('99.995%')
        // The sentence must equal what the frozen source wrote, and the frozen DOM must carry it too:
        // "the page equals the oracle" cannot stand in for "the oracle is right".
        && compact(availability.text) === compact(sourceLine)
        && frozenDom.includes(compact(sourceLine));
      let swapped = null;
      let swapRed = null;
      let restoreGreen = null;
      if (figuresAttached) {
        // Swap the two figures in place. This is the defect the task is about: two scopes whose
        // numbers got attributed to the other one.
        swapped = await run(() => {
          const node = [...document.querySelectorAll('[data-story-statement]')]
            .find(candidate => candidate.textContent.includes('99.975%'));
          if (!node) return {found: false};
          const before = node.textContent;
          node.textContent = before.replace('99.975%', '@@A@@')
            .replace('99.995%', '99.975%')
            .replace('@@A@@', '99.995%');
          return {found: true, before};
        });
        swapRed = await verify();
        // Restore through the same door, then require the page to recover: a mutation that cannot be
        // undone would leave every later check measuring this one.
        if (swapped.found) {
          await run(({before}) => {
            const node = [...document.querySelectorAll('[data-story-statement]')]
              .find(candidate => candidate.textContent.includes('99.975%'));
            if (!node) return {found: false};
            node.textContent = before;
            return {found: true};
          }, {before: swapped.before});
        }
        restoreGreen = await verify();
      }
      const ok = figuresAttached && swapped?.found === true && swapRed === false && restoreGreen === true;
      taskEvidence['tell-the-two-availability-scopes-apart'] = {
        status: ok ? 'passed' : 'failed',
        evidence: {label: availability?.label ?? null, figuresAttached,
          expectationAlsoInFrozenDom: frozenDom.includes(compact(sourceLine)),
          mutationFoundTheNode: swapped?.found ?? null, swapMadeVerifyFalse: swapRed,
          restoreMadeVerifyTrue: restoreGreen, shownText: availability?.text ?? null},
      };
    } catch (error) {
      taskEvidence['tell-the-two-availability-scopes-apart'] = {status: 'failed', evidence: {error: String(error && error.message || error).slice(0, 240)}};
    }

    // Task 2: same specification with a different term; same cores with different memory.
    try {
      await selectTask('compare-instances');
      await clear();
      await filter('cores', '4');
      assert.equal(await verify(), true);
      const fourCore = await rows();
      const fourById = byId(fourCore);
      const termTellsApart = fourCore.length === 2
        && fourById.c9a?.values.term === '1个月' && fourById.c9i?.values.term === '1年'
        && fourById.c9a?.values.memory === fourById.c9i?.values.memory;
      await clear();
      await filter('cores', '2');
      assert.equal(await verify(), true);
      const twoCore = await rows();
      const twoMemories = twoCore.map(row => row.values.memory);
      // Same core count, so cores alone cannot stand in for the specification: memory must differ.
      const memoryTellsApart = twoCore.length === 4 && new Set(twoMemories).size === 3
        && twoMemories.filter(value => value === '4').length === 2;
      // Negative arm: relabel the monthly 4-core 8G offer as the yearly offer it is not.
      await clear();
      const previousTerm = await setText('[data-record="c9a"] [data-property="term"]', '1年');
      const relabelRed = await verify();
      if (previousTerm !== null) await setText('[data-record="c9a"] [data-property="term"]', previousTerm);
      const relabelGreen = await verify();
      const ok = termTellsApart && memoryTellsApart && relabelRed === false && relabelGreen === true;
      taskEvidence['distinguish-offers-by-term-then-by-memory'] = {
        status: ok ? 'passed' : 'failed',
        evidence: {
          fourCoreRows: fourCore.map(row => [row.id, row.values.term, row.values.memory]),
          twoCoreRows: twoCore.map(row => [row.id, row.values.memory]),
          termTellsApart, memoryTellsApart,
          relabelMadeVerifyFalse: relabelRed, restoreMadeVerifyTrue: relabelGreen,
        },
      };
    } catch (error) {
      taskEvidence['distinguish-offers-by-term-then-by-memory'] = {status: 'failed', evidence: {error: String(error && error.message || error).slice(0, 240)}};
    }

    // Task 3: continue from the source's own entry points, and never invent a purchase destination.
    try {
      await selectTask('continue-official');
      assert.equal(await verify(), true);
      const handed = await run(() => [...document.querySelectorAll('main [data-handoff]')].map(node => ({
        label: node.querySelector('[data-handoff-label]')?.textContent?.trim() ?? null,
        target: node.querySelector('[data-handoff-purpose]')?.getAttribute('href') ?? null,
        inRecord: node.closest('[data-record]') !== null,
      })));
      const shownPairs = sortedRows(handed.map(item => [item.label, item.target]));
      const expectedPairs = sortedRows(Object.entries(oracle.handoffs));
      const onStatementOnly = handed.every(item => item.inRecord === false);
      // The frozen source recorded no purchase target for any card, so none may appear on the page.
      const offersOnScreen = await run(() => [...document.querySelectorAll('[data-record]')]
        .map(node => [...node.querySelectorAll('[data-handoff] a')].map(link => link.getAttribute('href'))));
      const noPurchaseTarget = offersOnScreen.every(links => links.length === 0);
      // Anchor each handoff OUTSIDE this page: the frozen DOM must carry that label on that destination.
      // Anchor each handoff OUTSIDE this page: the frozen DOM must carry that label on that destination.
      // The source writes the two /product/ecs/... entries as RELATIVE hrefs, so this compares paths
      // resolved against the source origin. Comparing absolute strings reported every relative entry as
      // missing -- that read as a page defect when it was this line's own assumption.
      const pathOf = target => {
        try { return new URL(target, 'https://www.aliyun.com').pathname.replace(/\/$/, ''); }
        catch { return null; }
      };
      const escapePattern = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const anchored = handed.map(item => {
        // A root destination (https://free.aliyun.com/) has an EMPTY pathname once the trailing slash is
        // dropped. Treating that as "no path" skipped the anchor and reported the page as wrong -- the
        // falsy string was the meter's fault, not the handoff's.
        const path = item.target ? pathOf(item.target) : null;
        if (!item.label || path === null) return {label: item.label, path, anchored: false};
        const pattern = new RegExp('<a[^>]+href="([^"]*' + escapePattern(path) + '/?)"[^>]*>(?:<[^>]*>)*'
          + escapePattern(item.label));
        return {label: item.label, path, anchored: pattern.test(frozenRawDom)};
      });
      const sourceAnchored = anchored.length > 0 && anchored.every(entry => entry.anchored);
      const ok = JSON.stringify(shownPairs) === JSON.stringify(expectedPairs)
        && onStatementOnly && noPurchaseTarget && sourceAnchored;
      taskEvidence["continue-from-the-source's-own-entry-points"] = {
        status: ok ? 'passed' : 'failed',
        evidence: {handoffs: handed, expected: Object.entries(oracle.handoffs), onStatementOnly,
          offersOnScreen, noPurchaseTarget, anchoredInFrozenSource: anchored},
      };
    } catch (error) {
      taskEvidence["continue-from-the-source's-own-entry-points"] = {status: 'failed', evidence: {error: String(error && error.message || error).slice(0, 240)}};
    }

    // Last: every arm above mutated and restored the page, so it must still be self-consistent.
    await selectTask('compare-instances');
    await clear();
    assert.equal(await verify(), true);
  },
});
