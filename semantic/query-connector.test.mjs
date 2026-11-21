// #1428: the query connector. Two conditions that belong to DIFFERENT records cannot both hold on
// one record, so `all` is right for narrowing and empty for collecting. `any` is the reader's
// statement "these are separate things that each apply to me".
//
// The fixture is deliberately generic (no charge, card or price vocabulary) so the test cannot
// pass by the engine knowing a case's business words.
import test from 'node:test';
import assert from 'node:assert/strict';
import {compile, obligations, validate} from './core.mjs';

function fixture() {
  const source = {id: 'source', url: 'https://example.org/list', sha256: 'a'.repeat(64), retrievedAt: '2026-11-13T00:00:00Z', artifact: 'fixture.json', scope: 'Controlled list.'};
  const clause = (id, label) => ({id, label, type: 'boolean'});
  return {
    version: '0.5', id: 'connector', label: 'Connector', description: 'Controlled connector fixture.',
    sources: [source],
    concepts: [{
      id: 'item', label: 'Item',
      properties: [
        {id: 'name', label: 'Name', type: 'text'},
        {id: 'percent', label: 'Percent', type: 'number', unit: '%'},
        clause('first', 'First clause'),
        clause('second', 'Second clause'),
        clause('third', 'Third clause'),
      ],
    }],
    collections: [{
      id: 'items', label: 'Items', concept: 'item', source: 'source',
      order: {kind: 'unordered'},
      coverage: {kind: 'snapshot', asOf: '2026-11-13T00:00:00Z', description: 'Controlled rows.'},
      records: [
        {id: 'a', label: 'A', values: {name: 'A', percent: 1.5, first: true, second: false, third: false}},
        {id: 'b', label: 'B', values: {name: 'B', percent: 1, first: false, second: true, third: false}},
        {id: 'c', label: 'C', values: {name: 'C', percent: 0.5, first: false, second: false, third: true}},
      ],
    }],
    statements: [], relations: [],
    tasks: [{id: 'find', purpose: 'Find items', verb: 'lookup', subject: 'items', fields: ['name', 'percent', 'first', 'second', 'third'], context: [], requires: []}],
    assets: [], actions: [],
  };
}

const ids = plan => plan.records.map(r => r.id);

test('`all` stays the default and is what a stored two-condition query already means', () => {
  const model = fixture();
  assert.equal(validate(model).ok, true);
  const query = {first: true, second: true};
  // No options at all: every existing caller passes three arguments and must keep its meaning.
  assert.deepEqual(ids(compile(model, 'find', query)), []);
  assert.deepEqual(ids(compile(model, 'find', query, {match: 'all'})), []);
  // The plan does not grow a `match` key on the default path, so page bytes and obligations of
  // every existing delivery are unchanged.
  assert.equal('match' in compile(model, 'find', query), false);
  assert.equal('match' in obligations(compile(model, 'find', query)), false);
  // Behaviour that never depended on the connector is untouched.
  assert.deepEqual(ids(compile(model, 'find', {first: true})), ['a']);
  assert.deepEqual(ids(compile(model, 'find', {})), ['a', 'b', 'c']);
});

test('`any` collects the rows that answer at least one stated condition', () => {
  const model = fixture();
  const plan = compile(model, 'find', {first: true, second: true}, {match: 'any'});
  assert.deepEqual(ids(plan), ['a', 'b']);
  assert.equal(plan.match, 'any');
  // The third clause was not stated, so the row answering only it is not collected.
  assert.equal(ids(plan).includes('c'), false);
  // One condition under `any` is the same set as under `all`: the connector only decides what to do
  // with more than one.
  assert.deepEqual(ids(compile(model, 'find', {second: true}, {match: 'any'})), ['b']);
});

test('each collected row states which of the stated conditions brought it in', () => {
  const model = fixture();
  const plan = compile(model, 'find', {first: true, second: true}, {match: 'any'});
  const reasons = obligations(plan).matchReasons;
  // Row A came in for `first`, row B for `second`; neither claims the other's clause.
  assert.deepEqual(reasons.map(r => [r.record, r.property]), [['a', 'first'], ['b', 'second']]);
  // A boolean reason carries the value the reader chose, not a keyword that was found in text.
  assert.deepEqual(reasons.map(r => r.value), ['true', 'true']);
});

test('an unknown connector is refused rather than silently treated as one of them', () => {
  const model = fixture();
  for (const bad of ['or', 'ALL', '', null, 1]) assert.throws(() => compile(model, 'find', {first: true}, {match: bad}), /connector/i);
});

test('numeric and span conditions answer `any` on their own terms, without becoming keywords', () => {
  const model = fixture();
  // A numeric bound is a value test, so it must not be routed through text matching under `any`.
  assert.deepEqual(ids(compile(model, 'find', {percent: {gte: 1}}, {match: 'any'})), ['a', 'b']);
  // lte 1 answers B (1) and C (0.5); first answers A (1.5). Nothing answers both.
  assert.deepEqual(ids(compile(model, 'find', {percent: {lte: 1}, first: true}, {match: 'any'})), ['a', 'b', 'c']);
  assert.deepEqual(ids(compile(model, 'find', {percent: {lte: 1}}, {match: 'any'})), ['b', 'c']);
  // `all` on the same pair is the intercept, which is the historical meaning.
  assert.deepEqual(ids(compile(model, 'find', {percent: {lte: 1}, first: true}, {match: 'all'})), []);
});
