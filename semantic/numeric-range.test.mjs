// #1446: one business quantity, one condition, BOTH ends. The fixture is deliberately generic (no
// price, band or product vocabulary) so the test cannot pass by the engine knowing a case's words.
import test from 'node:test';
import assert from 'node:assert/strict';
import {compile, queryOperators, obligations, validate, NUMERIC_QUERY_OPERATORS} from './core.mjs';

function fixture() {
  const source = {id: 'source', url: 'https://example.org/measurable', sha256: 'a'.repeat(64), retrievedAt: '2026-11-13T00:00:00Z', artifact: 'fixture.json', scope: 'Controlled measurements.'};
  return {
    version: '0.5', id: 'range', label: 'Range', description: 'Controlled range fixture.',
    sources: [source],
    concepts: [{id: 'item', label: 'Item', properties: [
      {id: 'name', label: 'Name', type: 'text'},
      {id: 'size', label: 'Size', type: 'number', unit: 'mm'},
    ]}],
    collections: [{
      id: 'items', label: 'Items', concept: 'item', source: 'source',
      order: {kind: 'unordered'},
      coverage: {kind: 'snapshot', asOf: '2026-11-13T00:00:00Z', description: 'Controlled rows.'},
      records: [
        {id: 'a', label: 'A', values: {name: 'A', size: 10}},
        {id: 'b', label: 'B', values: {name: 'B', size: 20}},
        {id: 'c', label: 'C', values: {name: 'C', size: 30}},
        {id: 'd', label: 'D', values: {name: 'D', size: 40}},
        {id: 'u', label: 'U', values: {name: 'U', size: null}},
      ],
    }],
    statements: [], relations: [],
    tasks: [{id: 'find', purpose: 'Find items', verb: 'lookup', subject: 'items', fields: ['name', 'size'], context: [], requires: []}],
    assets: [], actions: [],
  };
}
const ids = (model, query) => compile(model, 'find', query).records.map(r => r.id).sort();

test('a range is one condition with two closed ends', () => {
  const model = fixture();
  assert.equal(validate(model).ok, true);
  // Both ends are on real values: 20 and 30 must be INSIDE, which is the point of "closed".
  assert.deepEqual(ids(model, {size: {between: [20, 30]}}), ['b', 'c']);
  // A row exactly on an end is not excluded, and a row outside is not included.
  assert.deepEqual(ids(model, {size: {between: [10, 10]}}), ['a']);
  // An unknown value never satisfies a bound, even a wide one.
  assert.deepEqual(ids(model, {size: {between: [0, 1000]}}), ['a', 'b', 'c', 'd']);
});

test('the upper end is actually applied, not ignored', () => {
  const model = fixture();
  // This is the assertion that catches a "lower bound only" implementation: the set must SHRINK.
  assert.deepEqual(ids(model, {size: {between: [20, 40]}}), ['b', 'c', 'd']);
  assert.deepEqual(ids(model, {size: {between: [20, 20]}}), ['b']);
  assert.notDeepEqual(ids(model, {size: {between: [20, 30]}}), ids(model, {size: {gte: 20}}));
});

test('a reversed pair is refused instead of answered with an empty set', () => {
  const model = fixture();
  // "No such item" and "you typed it backwards" must not look the same to a reader.
  assert.throws(() => compile(model, 'find', {size: {between: [30, 20]}}), /range starts above where it ends/i);
  assert.throws(() => compile(model, 'find', {size: {between: [20]}}), /two finite numbers/i);
  assert.throws(() => compile(model, 'find', {size: {between: ['20', 30]}}), /two finite numbers/i);
  // An empty answer for a legitimate but empty band is still legal and stays empty.
  assert.deepEqual(ids(model, {size: {between: [21, 29]}}), []);
});

test('the open-ended operators keep their exact meaning and the range is additive', () => {
  const model = fixture();
  assert.deepEqual(ids(model, {size: {lte: 20}}), ['a', 'b']);
  assert.deepEqual(ids(model, {size: {gte: 30}}), ['c', 'd']);
  assert.deepEqual(ids(model, {size: {eq: 30}}), ['c']);
  // The reader's operator list for a numeric field gained exactly one entry.
  assert.deepEqual(queryOperators({type: 'number'}), [...NUMERIC_QUERY_OPERATORS, 'between']);
  // A span already IS a band: it must not gain a second way to state one.
  assert.deepEqual(queryOperators({type: 'span'}), ['contains']);
  // A range condition must not print a fake keyword match reason (the ends are not keywords).
  const plan = compile(model, 'find', {size: {between: [20, 30]}});
  assert.equal(plan.matchReasons, undefined);
});

test('the connector still composes with a range on a different field', () => {
  const model = fixture();
  model.concepts[0].properties.push({id: 'tag', label: 'Tag', type: 'text'});
  for (const record of model.collections[0].records) record.values.tag = 'plain';
  model.collections[0].records[0].values.tag = 'small';
  model.collections[0].records[3].values.tag = 'large';
  model.tasks[0].fields.push('tag');
  const both = compile(model, 'find', {size: {between: [20, 30]}, tag: 'large'});
  assert.deepEqual(both.records.map(r => r.id), [], 'no single row is both mid-sized and tagged large');
  const either = compile(model, 'find', {size: {between: [20, 30]}, tag: 'large'}, {match: 'any'});
  assert.deepEqual(either.records.map(r => r.id).sort(), ['b', 'c', 'd']);
  // A range inside `any` must not be silently dropped from the obligations.
  const plan = obligations(either);
  assert.equal(plan.match, 'any');
  assert.deepEqual(plan.query, {size: {between: [20, 30]}, tag: 'large'});
});
