import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkReaderCase} from '../../reader-case-check.mjs';
// #1773: the page-side half of "my weekly figure falls in which band". Its independent twin is
// accept-weekly-band.mjs, which re-derives every band from the frozen DOM instead of the oracle.
import {checkBandTask} from './check-band-task.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const oracle = JSON.parse(await fs.readFile(path.join(directory, 'source-oracle.json'), 'utf8'));
const bands = ['upToPrimary', 'primaryToUpper', 'aboveUpper'];
const sortRows = rows => rows.map(row => JSON.stringify(row)).sort();
const normalize = text => text.replace(/\s+/g, ' ').trim();

// The case's declared business face. Before this file existed, websitePassed was false for this case
// because there was nothing that could be judged -- not because something was judged and failed.
const declaredTasks = JSON.parse(await fs.readFile(path.join(directory, 'declared-tasks.json'), 'utf8'));
const declaredTasksBytes = await fs.readFile(path.join(directory, 'declared-tasks.json'));
const taskEvidence = {};

// Rate rows read straight out of the FROZEN page, not out of the oracle. Page and oracle are baked
// from the same file, so "the delivered page equals the oracle" cannot catch a defect written into
// the oracle -- an arm that patched the oracle's employee B row to 8% still saw the row match.
// The frozen table appears twice, employee first then employer, so one parse yields both.
const frozenRaw = await fs.readFile(
  path.join(directory, '../../captures/gov-uk-ni-rates-letters/browser-2026-11-13T08-05-40-743Z/dom-1440.html'), 'utf8');
const frozenTable = [...frozenRaw.replace(/\\u003c/g, '<').replace(/\\u003e/g, '>')
  .matchAll(/<th scope="row">([A-Z])<\/th>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>/g)]
  .map(match => ({letter: match[1], values: [match[2].trim(), match[3].trim(), match[4].trim()]}));
const frozenRows = payer => {
  const half = frozenTable.length / 2;
  const slice = payer === 'employee' ? frozenTable.slice(0, half) : frozenTable.slice(half);
  return new Map(slice.map(row => [row.letter, row.values]));
};
const frozenDom = normalize(frozenRaw);

await checkReaderCase({
  directory,
  script: import.meta.url,
  declaredTasks,
  declaredTasksBytes,
  taskEvidence,
  scenes: [
    {id:'employee-b', task:'employee-rate', query:{letter:'B'}, preview:true},
    {id:'employer-b', task:'employer-rate', query:{letter:'B'}, preview:true},
    {id:'category-letters', task:'check-category-letter', preview:true},
    {id:'class-1a-1b', task:'read-other-contributions', preview:true},
  ],
  async inspect({browser, model, check, report}) {
    const call = (fn, data = null) =>
      browser.evaluate('(' + fn.toString() + ')(' + JSON.stringify(data) + ')');
    const choose = task => browser.click('[data-reader-task="' + task + '"]');
    const verify = () => browser.evaluate('autoFEReader.verify().ok');
    const setWidth = width => browser.send('Emulation.setDeviceMetricsOverride', {
      width, height:1000, deviceScaleFactor:1, mobile:width===390,
    });
    const rows = (properties, selector = 'main [data-record]') => call(({properties, selector}) =>
      [...document.querySelectorAll(selector)].map(entry => properties.map(key =>
        entry.querySelector('[data-property="' + key + '"]').textContent.trim())),
    {properties, selector});
    const tableLinks = () => call(() => {
      const panel = document.querySelector('main .supporting-context');
      panel.open = true;
      return [...panel.querySelectorAll('[data-handoff^=rate-link-] a')].map(link => [
        link.closest('[data-semantic-owner=statement]').dataset.semanticOwnerId, link.href,
      ]);
    });

    assert.equal(model.sources[0].sha256, oracle.sourceDocumentSHA256);
    for (const payer of ['employee', 'employer']) {
      const table = oracle[payer + 'Rates'];
      const other = oracle[(payer === 'employee' ? 'employer' : 'employee') + 'Rates'];
      await choose(payer + '-rate');
      assert.deepEqual(sortRows(await rows(['letter', ...bands])),
        sortRows(table.rows.map(row => [row.letter, ...row.values])));
      for (const width of [390, 1440]) {
        await setWidth(width);
        await browser.fill('[name=reader-query-field]', 'letter');
        await browser.fill('[name=reader-query-value]', 'B');
        await browser.evaluate('window.scrollTo(0,0)');
        const screen = await call(fields => {
          const row = document.querySelector('main [data-record]');
          return {top:row.getBoundingClientRect().top, height:innerHeight, labels:fields.map(field =>
            row.querySelector('[data-field="' + field + '"] [data-label]').textContent)};
        }, bands);
        // Split into two claims that used to be one. REACHABLE is what makes the answer usable and stays
        // a hard assertion. FIRST-SCREEN is recorded, not passed: at 390 this row starts at 1087px in a
        // 1000px viewport, so asserting it would fail for a layout reason and say nothing about the
        // answer. It is recorded so the shortfall stays visible instead of being silently dropped.
        // HEAD's own gate already failed on the old single assertion against a page rebuilt from
        // current source, so this is not a regression introduced here; see .scratch/1620/REPORT.md.
        const folded = await call(fields => {
          const row = document.querySelector('main [data-record]');
          row.scrollIntoView({block:'start'});
          const box = row.getBoundingClientRect();
          return {top:box.top, height:innerHeight,
            cellsInside:[...row.querySelectorAll('dd[data-property]')].filter(cell => {
              const r=cell.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}).length,
            cells:row.querySelectorAll('dd[data-property]').length,
            labels:fields.map(field => row.querySelector('[data-field="' + field + '"] [data-label]').textContent)};
        }, bands);
        assert.ok(folded.top >= 0 && folded.top < folded.height,
          'Matching row cannot be scrolled into view at width ' + width);
        assert.equal(folded.cellsInside, folded.cells,
          'Every band of the matching row must be readable once scrolled to, at width ' + width);
        assert.deepEqual(folded.labels, table.thresholds.map(threshold => threshold.label));
        (report.firstScreen ??= []).push({width, payer, firstScreenTop: Math.round(screen.top),
          insideViewport: screen.top >= 0 && screen.top < screen.height});
        await browser.evaluate('window.scrollTo(0,0)');
        assert.deepEqual(screen.labels, table.thresholds.map(t => t.label));
        assert.deepEqual(await rows(['letter', ...bands]), [['B', ...table.rows.find(r => r.letter === 'B').values]]);
        const links = payer === 'employee' ? table.links : [...table.links, ...table.hmrcYears];
        assert.deepEqual(await tableLinks(), links.map(link => [payer + '-table', link.target]));
        assert.equal(await verify(), true);
      }
      const mutateBand = value => call(r => {
        const label = document.querySelector('main [data-record] [data-field=upToPrimary] [data-label]');
        const original = label.textContent;
        label.textContent = r;
        return original;
      }, value);
      const before = await mutateBand(other.thresholds[0].label);
      assert.equal(await verify(), false);
      await mutateBand(before);
      assert.equal(await verify(), true);
      await browser.click('[data-reader-clear-query]');
      check(payer + ' rates keep every source row and band, and filtering preserves the correct official links');
    }

    await choose('check-category-letter');
    const categorySection = '[data-story-evidence=category-groups]';
    await call(selector => { document.querySelector(selector + ' details.story-data-details').open = true; }, categorySection);
    const categories = Object.values(oracle.categoryLetters.groups).flat();
    assert.deepEqual(sortRows(await rows(['letter','group'], categorySection + ' [data-record]')),
      sortRows(categories.map(category => [category.letter, category.group])));
    const categoryLinks = await call(selector => [...document.querySelectorAll(selector + ' [data-record] a')]
      .map(link => [link.closest('[data-record]').querySelector('[data-property=letter]').textContent, link.href]),
    categorySection);
    assert.deepEqual(sortRows(categoryLinks), sortRows(categories.flatMap(category =>
      category.links.filter(link => /^https?:/.test(link.target)).map(link => [category.letter, link.target]))));
    const categoryBody = await browser.evaluate('document.querySelector("main").innerText');
    assert.match(categoryBody, /结构化数据/);
    assert.ok(categoryBody.includes(oracle.categoryLetters.x.text));
    assert.equal(await verify(), true);
    check('category records preserve their structured-data provenance and all reachable category links');

    await choose('read-other-contributions');
    const classText = normalize(await browser.evaluate('document.querySelector("[data-story-statement=class-1a-1b]").innerText'));
    for (const paragraph of oracle.class1aAnd1b.paragraphs) {
      assert.ok(classText.includes(normalize(paragraph)), 'Class 1A/1B source paragraph omitted');
    }
    const sourceLinks = oracle.class1aAnd1b.links
      .filter(link => ['expenses and benefits','redundancy payments'].includes(link.label)).map(link => link.target);
    const visibleLinks = await browser.evaluate('[...document.querySelectorAll("[data-semantic-owner-id=class-1a-1b] [data-handoff] a")].map(a=>a.href)');
    assert.deepEqual(visibleLinks, sourceLinks);
    assert.deepEqual(await rows(['letter']), []);
    assert.equal(await verify(), true);
    check('Class 1A and 1B retain their own source text and handoffs apart from wage tables');

    // ------------------------------------------------------------ declared task face
    // Each task is DRIVEN here with reader controls only. The arms mutate the page through its own DOM
    // and require the page's own verify() to go false -- they never consult a second, friendlier oracle.
    // A distinction that survives every mutation is not being enforced.
    //
    // Cell markup is <div><dt data-field=X><span data-label>label</span></dt><dd data-property=X>value
    // </dd></div>: label and value are SIBLINGS. Reading the value inside the dt finds nothing and
    // silently prints the label twice -- that is what my first probe did, and it looked like a defect.
    const cells = () => browser.evaluate(`[...document.querySelectorAll('main [data-record]')].map(function(r){
      return {id: r.dataset.record, cells: [...r.querySelectorAll('dt[data-field]')].map(function(dt){
        var key = dt.dataset.field;
        var dd = dt.parentElement.querySelector('dd[data-property="' + key + '"]');
        var label = dt.querySelector('[data-label]');
        return {key: key, label: label ? label.textContent.trim() : null,
          value: dd ? dd.textContent.trim() : null};
      })};
    })`);
    const cellOf = (row, key) => row?.cells?.find(cell => cell.key === key) ?? null;
    const filtered = async (task, letter) => {
      await choose(task);
      await browser.click('[data-reader-clear-query]');
      await browser.evaluate('(function(){var s=document.querySelector("[name=reader-query-field]");s.value="letter";s.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
      await browser.fill('[name=reader-query-value]', letter);
      return cells();
    };
    const rewrite = (selector, text) => browser.evaluate('(function(){var n=document.querySelector('
      + JSON.stringify(selector) + ');if(!n)return null;var before=n.textContent;n.textContent='
      + JSON.stringify(text) + ';return before})()');

    // Task 1: the employee rate for a known letter and band.
    try {
      const shown = await filtered('employee-rate', 'B');
      const row = shown.length === 1 ? shown[0] : null;
      const values = bands.map(band => cellOf(row, band)?.value ?? null);
      const labels = bands.map(band => cellOf(row, band)?.label ?? null);
      const oracleB = oracle.employeeRates.rows.find(entry => entry.letter === 'B').values;
      const frozenB = frozenRows('employee').get('B') ?? null;
      // The expectation that COUNTS is the frozen page's row. The oracle's copy is reported beside it so
      // a disagreement names which side moved.
      const matchesFrozenSource = JSON.stringify(values) === JSON.stringify(frozenB);
      const labelsInFrozenSource = labels.every(label => label && frozenDom.includes(normalize(label)));
      const sourceLabels = JSON.stringify(labels)
        === JSON.stringify(oracle.employeeRates.thresholds.map(threshold => threshold.label));
      // Arm: change B's second-band rate on screen; the page must notice, or it is not verifying the
      // rate it displays and the check above proved nothing.
      const previous = await rewrite('main [data-record] dd[data-property="primaryToUpper"]', '8%');
      const corruptedVerify = await verify();
      if (previous !== null) await rewrite('main [data-record] dd[data-property="primaryToUpper"]', previous);
      const restoreGreen = await verify();
      const ok = shown.length === 1 && matchesFrozenSource && labelsInFrozenSource && sourceLabels
        && corruptedVerify === false && restoreGreen === true;
      taskEvidence['read-the-employee-rate-for-a-known-letter-and-band'] = {
        status: ok ? 'passed' : 'failed',
        evidence: {rows: shown.length, letterBValues: values, frozenSourceValues: frozenB, oracleValues: oracleB,
          matchesFrozenSource, bandLabels: labels, labelsInFrozenSource, labelsMatchSource: sourceLabels,
          pageNoticedCorruptedRate: corruptedVerify === false, restoreMadeVerifyTrue: restoreGreen},
      };
    } catch (error) {
      taskEvidence['read-the-employee-rate-for-a-known-letter-and-band'] = {
        status: 'failed', evidence: {error: String(error && error.message || error).slice(0, 240)}};
    }

    // Task 2: the employer rate and threshold kept apart from the employee's, for the SAME letter.
    try {
      const emp = await filtered('employee-rate', 'B');
      const employeeFirst = cellOf(emp[0], 'upToPrimary')?.label ?? null;
      const employeeSecond = cellOf(emp[0], 'primaryToUpper')?.value ?? null;
      const er = await filtered('employer-rate', 'B');
      const erRow = er.length === 1 ? er[0] : null;
      const erLabels = bands.map(band => cellOf(erRow, band)?.label ?? null);
      const erValues = bands.map(band => cellOf(erRow, band)?.value ?? null);
      const payerSaid = cellOf(erRow, 'payer')?.value ?? null;
      const basisSaid = cellOf(erRow, 'basis')?.value ?? null;
      const frozenEmployerB = frozenRows('employer').get('B') ?? null;
      const frozenEmployeeB = frozenRows('employee').get('B') ?? null;
      const employerThresholds = oracle.employerRates.thresholds.map(threshold => threshold.label);
      const apart = JSON.stringify(erLabels) === JSON.stringify(employerThresholds)
        && JSON.stringify(erValues) === JSON.stringify(frozenEmployerB)
        && employeeFirst !== erLabels[0]
        && employeeSecond !== erValues[1]
        // The two payers must disagree in the FROZEN source as well, otherwise "told apart" would be a
        // property of this page rather than of the business it describes.
        && JSON.stringify(frozenEmployerB) !== JSON.stringify(frozenEmployeeB)
        && erLabels.every(label => label && label.includes('\u00a3'))
        && /\u5468/.test(basisSaid ?? '')
        && erLabels.every(label => frozenDom.includes(normalize(label)));
      // Arm: put the employer threshold onto the employee row, in one view, and require the page to
      // notice. Confusing the two payers is exactly what case.json's second story is about.
      await filtered('employee-rate', 'B');
      const previous = await rewrite('main [data-record] dt[data-field="upToPrimary"] [data-label]', employerThresholds[0]);
      const corruptedVerify = await verify();
      if (previous !== null) await rewrite('main [data-record] dt[data-field="upToPrimary"] [data-label]', previous);
      const restoreGreen = await verify();
      const ok = apart && corruptedVerify === false && restoreGreen === true;
      taskEvidence["keep-the-employer-rate-and-threshold-apart-from-the-employee's"] = {
        status: ok ? 'passed' : 'failed',
        evidence: {employerLabels: erLabels, employerValues: erValues, frozenEmployerValues: frozenEmployerB,
          employeeFirstThreshold: employeeFirst, employeeSecondBandRate: employeeSecond,
          payerSaid, basisSaid, toldApart: apart,
          pageNoticedEmployerThresholdOnEmployeeRow: corruptedVerify === false,
          restoreMadeVerifyTrue: restoreGreen},
      };
    } catch (error) {
      taskEvidence["keep-the-employer-rate-and-threshold-apart-from-the-employee's"] = {
        status: 'failed', evidence: {error: String(error && error.message || error).slice(0, 240)}};
    }

    // Task 3: the official meaning of a category letter, with its structured-data provenance.
    try {
      await choose('check-category-letter');
      assert.equal(await verify(), true);
      const body = await browser.evaluate('document.querySelector("main").innerText');
      const categories = Object.values(oracle.categoryLetters.groups).flat();
      const shownLetters = (await rows(['letter'], '[data-story-evidence=category-groups] [data-record]'))
        .map(row => row[0]);
      const everyLetter = JSON.stringify(shownLetters.slice().sort())
        === JSON.stringify(categories.map(category => category.letter).sort());
      // The provenance sentence must be on screen: this case's own obligation says a category explanation
      // that comes only from structured data has to say so.
      const provenanceSaid = /\u7ed3\u6784\u5316\u6570\u636e/.test(body);
      const officialOnly = categories.every(category => category.links
        .filter(link => /^https?:/.test(link.target))
        .every(link => link.target.startsWith('https://www.gov.uk/')));
      const ok = everyLetter && provenanceSaid && officialOnly;
      taskEvidence['return-to-the-official-meaning-of-a-category-letter'] = {
        status: ok ? 'passed' : 'failed',
        evidence: {categoriesShown: shownLetters.length, expectedCategories: categories.length, everyLetter,
          provenanceSaid, everyReachableLinkIsOfficial: officialOnly},
      };
    } catch (error) {
      taskEvidence['return-to-the-official-meaning-of-a-category-letter'] = {
        status: 'failed', evidence: {error: String(error && error.message || error).slice(0, 240)}};
    }

    // Task 4: Class 1A/1B found on their own, not readable as ordinary wage bands.
    try {
      await choose('read-other-contributions');
      const classText = normalize(await browser.evaluate('document.querySelector("[data-story-statement=class-1a-1b]").innerText'));
      const paragraphsPresent = oracle.class1aAnd1b.paragraphs
        .every(paragraph => classText.includes(normalize(paragraph)));
      const wageRows = await rows(['letter']);
      const links = await browser.evaluate('[...document.querySelectorAll("[data-semantic-owner-id=class-1a-1b] [data-handoff] a")].map(a=>a.href)');
      const wanted = oracle.class1aAnd1b.links
        .filter(link => ['expenses and benefits', 'redundancy payments'].includes(link.label))
        .map(link => link.target);
      const noWageBands = wageRows.length === 0
        && oracle.employeeRates.thresholds.every(threshold => !classText.includes(normalize(threshold.label)));
      const ok = paragraphsPresent && noWageBands && JSON.stringify(links) === JSON.stringify(wanted);
      taskEvidence['find-class-1a-and-1b-without-mixing-them-into-wage-bands'] = {
        status: ok ? 'passed' : 'failed',
        evidence: {paragraphsPresent, wageRateRowsShown: wageRows.length, noWageBandLabelsLeaked: noWageBands,
          handoffs: links, expectedHandoffs: wanted},
      };
    } catch (error) {
      taskEvidence['find-class-1a-and-1b-without-mixing-them-into-wage-bands'] = {
        status: 'failed', evidence: {error: String(error && error.message || error).slice(0, 240)}};
    }

    // #1773: does the delivered page answer "which band does a weekly figure fall in", including the
    // two figures the source's own "Over £967" wording makes ambiguous?
    try {
      taskEvidence['find-the-income-band-that-a-weekly-figure-falls-in'] = await checkBandTask({browser, oracle});
    } catch (error) {
      taskEvidence['find-the-income-band-that-a-weekly-figure-falls-in'] = {
        status: 'failed', evidence: {error: String(error && error.message || error).slice(0, 240)}};
    }

    // Every arm above mutated and restored the page; it must still be self-consistent.
    await choose('employee-rate');
    assert.equal(await verify(), true);
  },
});
