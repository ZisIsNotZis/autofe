// #1450: SEVERAL values of ONE field -- "replacement or inversion". The connector from #1428 composes
// different FIELDS; it cannot state two values of the same field, and a reader control de-duplicates
// by field. This is the missing spelling, and it must not invent a new matching rule: each stated
// value is answered by the single-value meaning the field already had.
//
// The fixture is deliberately generic (no method, product or price vocabulary).
import test from 'node:test';
import assert from 'node:assert/strict';
import {compile, obligations, validate} from './core.mjs';

function fixture() {
  const source = {id: 'source', url: 'https://example.org/things', sha256: 'a'.repeat(64), retrievedAt: '2026-11-13T00:00:00Z', artifact: 'fixture.json', scope: 'Controlled things.'};
  return {
    version: '0.5', id: 'multi', label: 'Multi', description: 'Controlled multi-value fixture.',
    sources: [source],
    concepts: [
      {id: 'kind', label: 'Kind', properties: [{id: 'name', label: 'Kind name', type: 'text'}]},
      {id: 'thing', label: 'Thing', properties: [
        {id: 'name', label: 'Name', type: 'text'},
        {id: 'kind', label: 'Kind', type: 'reference', collection: 'kinds'},
        {id: 'size', label: 'Size', type: 'number', unit: 'mm'},
        {id: 'flagged', label: 'Flagged', type: 'boolean'},
      ]},
    ],
    collections: [
      {id: 'kinds', label: 'Kinds', concept: 'kind', source: 'source', order: {kind: 'unordered'},
       coverage: {kind: 'snapshot', asOf: '2026-11-13T00:00:00Z', description: 'Controlled kinds.'},
       records: [{id: 'alpha', label: 'Alpha', values: {name: 'Alpha'}}, {id: 'beta', label: 'Beta', values: {name: 'Beta'}}, {id: 'gamma', label: 'Gamma', values: {name: 'Gamma'}}]},
      {id: 'things', label: 'Things', concept: 'thing', source: 'source', order: {kind: 'unordered'},
       coverage: {kind: 'snapshot', asOf: '2026-11-13T00:00:00Z', description: 'Controlled things.'},
       records: [
         {id: 't1', label: 'One', values: {name: 'One', kind: 'alpha', size: 10, flagged: true}},
         {id: 't2', label: 'Two', values: {name: 'Two', kind: 'beta', size: 20, flagged: false}},
         {id: 't3', label: 'Three', values: {name: 'Three', kind: 'gamma', size: 30, flagged: true}},
         {id: 't4', label: 'Four', values: {name: 'Four', kind: null, size: null, flagged: null}},
       ]},
    ],
    statements: [], relations: [],
    tasks: [{id: 'find', purpose: 'Find things', verb: 'lookup', subject: 'things', fields: ['name', 'kind', 'size', 'flagged'], context: [], requires: []}],
    assets: [], actions: [],
  };
}
const ids = (model, query, options) => compile(model, 'find', query, options).records.map(r => r.id).sort();

test('two values of one field is ONE condition that collects both situations', () => {
  const model = fixture();
  assert.equal(validate(model).ok, true);
  assert.deepEqual(ids(model, {kind: ['alpha', 'beta']}), ['t1', 't2']);
  // A single value keeps its exact old shape: still a plain scalar, not a one-item list.
  const plan = compile(model, 'find', {kind: 'alpha'});
  assert.deepEqual(plan.query, {kind: 'alpha'});
  assert.deepEqual(plan.records.map(r => r.id), ['t1']);
});

test('each value is answered by the field\u2019s existing single-value meaning', () => {
  const model = fixture();
  // A reference value answers on its LABEL, because that is the text the reader can see -- the same
  // rule the single-value query already uses (#1367). Measured, not assumed: the single-value query
  // `kind:'Al'` also finds nothing, because "Al" is a Latin word and the label is "Alpha" (no word
  // boundary after it). The list must agree with the single-value meaning exactly, so it must agree
  // on this too. A full label does match.
  assert.deepEqual(ids(model, {kind: ['Alpha', 'Beta']}), ['t1', 't2']);
  assert.deepEqual(ids(model, {kind: ['Al', 'Beta']}), ids(model, {kind: 'Beta'}));
  // A text field keeps its existing matching rule too. Measured: a Latin term is matched as a WORD,
  // so "On" does not answer "One" -- the single-value query does not either. A CJK term keeps
  // substring matching, which is the case that actually needs it.
  assert.deepEqual(ids(model, {name: ['One', 'Three']}), ['t1', 't3']);
  assert.deepEqual(ids(model, {name: ['On']}), ids(model, {name: 'On'}));
  // A number does NOT take a list: two numbers on one field already mean a bound (#1446), so a list
  // there would be a second spelling of the same question. It is refused rather than quietly supported.
  assert.throws(() => ids(model, {size: [10, 30]}), /Several values are not supported/i);
  // A boolean is the value itself.
  assert.deepEqual(ids(model, {flagged: [true]}), ['t1', 't3']);
});

test('the row says WHICH stated value brought it in', () => {
  const model = fixture();
  const plan = compile(model, 'find', {kind: ['alpha', 'gamma']});
  const reasons = (plan.matchReasons ?? []).filter(r => r.property === 'kind');
  assert.deepEqual(reasons.map(r => [r.record, r.value]).sort(), [['t1', 'Alpha'], ['t3', 'Gamma']]);
  // The reason names a value the reader typed or the label the page shows -- never the whole list,
  // and never a value the row does not hold.
  for (const reason of reasons) assert.ok(reason.value !== 'alpha,gamma' && !reason.value.includes(','));
});

test('an empty or ill-typed list is refused rather than silently answering', () => {
  const model = fixture();
  // An empty list would read as "no such thing" when the reader actually stated nothing.
  assert.throws(() => compile(model, 'find', {kind: []}), /cannot be empty/i);
  assert.throws(() => compile(model, 'find', {kind: [1]}), /valid text value|valid reference value/i);
  assert.throws(() => compile(model, 'find', {size: ['10']}), /Several values are not supported/i);
  // A numeric field cannot take a list at all: two numbers on one field already mean a bound (#1446),
  // so a list there would be a second spelling of the same question.
  assert.throws(() => compile(model, 'find', {size: [10]}, {}), /Several values are not supported/i);
});

test('several values compose with the connector and do not disturb the default shape', () => {
  const model = fixture();
  // "kind is alpha or gamma, AND flagged is true" -- one list condition plus one scalar condition.
  assert.deepEqual(ids(model, {kind: ['alpha', 'gamma'], flagged: true}), ['t1', 't3']);
  // With `any`, the list stays ONE condition (not two), so it must not be OR-ed into unrelated rows.
  assert.deepEqual(ids(model, {kind: ['alpha'], flagged: false}, {match: 'any'}), ['t1', 't2']);
  const plan = obligations(compile(model, 'find', {kind: ['alpha', 'gamma']}));
  assert.deepEqual(plan.query, {kind: ['alpha', 'gamma']});
  // A list is ONE condition even under `any`: it must not be expanded into two conditions that could
  // be OR-ed against unrelated rows. `t1` (alpha, flagged true) and `t3` (gamma, flagged true) answer
  // the list; `t2` (beta, flagged false) answers neither, so it stays out under BOTH connectors.
  // The readings must differ from the scalar-only answer, otherwise the test would pass on a stub.
  assert.deepEqual(ids(model, {kind: ['alpha', 'gamma'], flagged: false}, {match: 'any'}), ['t1', 't2', 't3']);
  assert.deepEqual(ids(model, {kind: ['alpha', 'gamma'], flagged: false}), []);
  assert.notDeepEqual(
    ids(model, {kind: ['alpha', 'gamma'], flagged: false}, {match: 'any'}),
    ids(model, {kind: ['alpha'], flagged: false}, {match: 'any'}),
    'the second stated value must actually contribute rows');
  // No stored query that used a scalar gained a list: the default path is unchanged.
  assert.deepEqual(obligations(compile(model, 'find', {kind: 'alpha'})).query, {kind: 'alpha'});
});
