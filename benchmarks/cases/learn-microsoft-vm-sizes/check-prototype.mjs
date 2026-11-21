import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkReaderCase} from '../../reader-case-check.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const oracle = JSON.parse(await fs.readFile(path.join(directory, 'source-oracle.json'), 'utf8'));
const normalize = value => value.replace(/\s+/g, ' ').trim();
const sortedRows = records => records.map(record => JSON.stringify(record)).sort();
const types = oracle.types;
const general = types.find(type => type.id === 'general-purpose');
const dc = general.families.find(family => family.label === 'DC-family');

// #1221: this case's declared task face, driven here with reader controls only.
const declaredTasksBytes = await fs.readFile(new URL('./declared-tasks.json', import.meta.url));
const declaredTasks = JSON.parse(declaredTasksBytes.toString('utf8'));
const taskEvidence = {};
await checkReaderCase({
  directory,
  script: import.meta.url,
  declaredTasks,
  declaredTasksBytes,
  taskEvidence,
  scenes: [
    {id:'choose-family', task:'choose-family', preview:true, query:{type:general.heading}},
    {id:'read-series-name', task:'read-series-name', preview:true},
    {id:'list-series', task:'list-series', preview:true, query:{family:dc.label}},
  ],
  async inspect({browser, model, check}) {
    // #1221: drive the two declared tasks.
    {
      const setField = async label => browser.evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");const o=[...s.options].find(o=>o.textContent.trim()===' + JSON.stringify(label) + ' || o.textContent.indexOf(' + JSON.stringify(label) + ')>=0);if(!o)throw Error("no query field: "+' + JSON.stringify(label) + ');s.value=o.value;s.dispatchEvent(new Event("change",{bubbles:true}));return o.value})()');
      try {
        await browser.click('[data-reader-task=choose-family]');
        const field = await setField('所属 Type');
        await browser.fill('[name=reader-query-value]', 'General purpose');
        const rows = await browser.evaluate('document.querySelectorAll("[data-record]").length');
        taskEvidence['see-series-of-one-family'] = {
          status: rows > 0 && rows < 20 ? 'passed' : 'failed',
          evidence: {field, rows, total: 20, status: await browser.evaluate('(document.querySelector("[data-reader-query-status]")??{}).textContent??null')},
        };
      } catch (error) { taskEvidence['see-series-of-one-family'] = {status: 'failed', evidence: {error: String(error && error.message || error).slice(0, 180)}}; }
      try {
        await browser.click('[data-reader-task=list-series]');
        const field = await setField('生命周期');
        await browser.fill('[name=reader-query-value]', '退役入口（End of Life）');
        const rows = await browser.evaluate('document.querySelectorAll("[data-record]").length');
        taskEvidence['separate-retired-series'] = {status: rows === 9 ? 'passed' : 'failed', evidence: {field, rows, expected: 9}};
      } catch (error) { taskEvidence['separate-retired-series'] = {status: 'failed', evidence: {error: String(error && error.message || error).slice(0, 180)}}; }
    }
    const run = (operation, payload = null) =>
      browser.evaluate('(' + operation.toString() + ')(' + JSON.stringify(payload) + ')');
    const verify = () => browser.evaluate('autoFEReader.verify().ok');
    const selectTask = id => browser.click('[data-reader-task="' + id + '"]');
    const filter = async (field, value) => {
      await browser.fill('[name=reader-query-field]', field);
      await browser.fill('[name=reader-query-value]', value);
    };
    const rows = () => run(() => [...document.querySelectorAll('main [data-record]')].map(node => ({
      id: node.dataset.record,
      values: Object.fromEntries([...node.querySelectorAll('[data-property]')]
        .map(field => [field.dataset.property, field.textContent.trim()])),
      actions: [...node.querySelectorAll('[data-handoff] a')].map(link => link.href),
    })));

    assert.equal(model.sources[0].sha256, oracle.sourceDocumentSHA256);
    await selectTask('choose-family');
    const displayed = await rows();
    const expected = types.flatMap(type => type.families.map(family => [
      type.heading, family.label, family.workloads.join('；'), family.target ? [family.target] : [],
    ]));
    assert.deepEqual(sortedRows(displayed.map(({values, actions}) => [
      values.type, values.name, values.workloads, actions,
    ])), sortedRows(expected));
    check('all family names, workloads, type membership and available handoffs match the source');

    await filter('type', general.heading);
    const selected = await rows();
    assert.deepEqual(selected.map(row => row.values.name).sort(), general.families.map(f => f.label).sort());
    const dcId = selected.find(row => row.values.name === dc.label).id;
    const setVisibleField = async (id, field, value) => run(({id, field, value}) => {
      const node = document.querySelector('[data-record="' + id + '"] [data-property="' + field + '"]');
      const previous = node.textContent;
      node.textContent = value;
      return previous;
    }, {id, field, value});
    const oldType = await setVisibleField(dcId, 'type', 'Compute optimized');
    assert.equal(await verify(), false);
    await setVisibleField(dcId, 'type', oldType);
    assert.equal(await verify(), true);
    check('filter preserves General purpose membership and rejects putting DC-family in another Type');
    for(const width of [390, 1440]) {
      await browser.send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width===390});
      const firstResult = await run(() => {
        const name = document.querySelector('main [data-record] [data-record-label]');
        const box = name.getBoundingClientRect();
        return {label:name.textContent, visible:box.top >= 0 && box.bottom <= innerHeight};
      });
      assert.ok(firstResult.visible, 'First filtered result is out of view at width ' + width);
      assert.ok(general.families.some(family => family.label === firstResult.label));
    }
    check('the first filtered family is visible without scrolling on mobile and desktop');

    await selectTask('read-series-name');
    const text = normalize(await run(() => document.querySelector('main').innerText));
    const firstSections = await run(() => [...document.querySelectorAll('.story-statements > article')]
      .slice(0,3).map(node => node.dataset.semanticOwnerId));
    assert.deepEqual(firstSections, ['naming-rules','naming-series-example','naming-size-example']);
    assert.equal(await run(() => Boolean(document.querySelector('[data-story-statement=family-placement]'))), false);
    for (const step of oracle.steps) assert.ok(text.includes(step.step + '：' + normalize(step.description)), step.step);
    const nameParts = Object.values(oracle.breakdown);
    for (const part of nameParts) {
      for (const note of part.footnotes) assert.ok(text.includes(normalize(note.text)), note.text);
      assert.ok(text.includes(normalize(part.note)));
    }
    const ruleSets = await run(() => [...document.querySelectorAll('[data-story-evidence]')].map(section => ({
      id: section.dataset.storyEvidence,
      open: section.querySelector('details.story-data-details').open,
      rows: [...section.querySelectorAll('[data-record]')].map(row => ({
        part: row.querySelector('[data-property=part]').textContent,
        text: row.querySelector('[data-property=explanation]').textContent,
      })),
    })));
    assert.deepEqual(ruleSets.map(section => section.id), ['naming-series-rules','naming-size-rules']);
    for(const [index, section] of ruleSets.entries()) {
      assert.equal(section.open, true);
      assert.deepEqual(section.rows.map(row => row.text), nameParts[index].footnotes.map(note => note.text));
      assert.equal(section.rows[2].part, 'CPU 厂商');
      assert.match(section.rows[2].text, /Intel x86-64/);
    }
    const namingUrl = nameParts[0].links[0].target;
    assert.ok((await run(() => [...document.querySelectorAll('main [data-handoff] a')].map(a => a.href)))
      .includes(namingUrl));
    check('rendered naming task keeps Type, Series and Size distinct and exposes both sets of naming notes');

    await selectTask('list-series');
    await filter('family', dc.label);
    const entries = await rows();
    assert.deepEqual(sortedRows(entries.map(({values, actions}) => [
      values.type, values.family, values.name, actions, values.status.includes('End of Life'),
    ])), sortedRows(dc.series.map(entry => [
      general.heading, dc.label, entry.label, [entry.target], entry.retiring,
    ])));
    const retiring = entries.find(entry => entry.values.status.includes('End of Life'));
    const current = entries.find(entry => !entry.values.status.includes('End of Life'));
    const oldStatus = await setVisibleField(retiring.id, 'status', current.values.status);
    assert.equal(await verify(), false);
    await setVisibleField(retiring.id, 'status', oldStatus);
    const setTarget = (id, target) => run(({id, target}) => {
      const link = document.querySelector('[data-record="' + id + '"] [data-handoff] a');
      const old = link.getAttribute('href');
      link.setAttribute('href', target);
      return old;
    }, {id, target});
    const oldTarget = await setTarget(retiring.id, current.actions[0]);
    assert.equal(await verify(), false);
    await setTarget(retiring.id, oldTarget);
    assert.equal(await verify(), true);
    check('DC-family series stay in their family and a retirement entry cannot become an active series or link');

    await filter('family', 'no-such-family');
    assert.deepEqual(await rows(), []);
    assert.equal(await verify(), true);
    await browser.click('[data-reader-clear-query]');
    assert.ok((await rows()).length > entries.length);
    check('series lookup has an empty state and clearing it restores the available records');
  },
});
