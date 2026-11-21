import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkReaderCase} from '../../reader-case-check.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const oracle = JSON.parse(await fs.readFile(path.join(directory, 'source-oracle.json'), 'utf8'));
const bands = ['upToPrimary', 'primaryToUpper', 'aboveUpper'];
const sortRows = rows => rows.map(row => JSON.stringify(row)).sort();
const normalize = text => text.replace(/\s+/g, ' ').trim();

await checkReaderCase({
  directory,
  script: import.meta.url,
  scenes: [
    {id:'employee-b', task:'employee-rate', query:{letter:'B'}, preview:true},
    {id:'employer-b', task:'employer-rate', query:{letter:'B'}, preview:true},
    {id:'category-letters', task:'check-category-letter', preview:true},
    {id:'class-1a-1b', task:'read-other-contributions', preview:true},
  ],
  async inspect({browser, model, check}) {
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
        assert.ok(screen.top >= 0 && screen.top < screen.height, 'First matching row at width ' + width);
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
  },
});
