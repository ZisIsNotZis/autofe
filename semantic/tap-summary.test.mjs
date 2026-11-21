import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeTap,describeTap} from './tap-summary.mjs';

test('a missing test artifact reads as not-run, never as a pass',()=>{
  const s=summarizeTap(null);
  assert.equal(s.present,false);
  assert.equal(s.pass,null);
  assert.match(describeTap(s),/did not run, which is not a pass/);
});

test('an empty artifact is not-run, not zero failures and not a pass',()=>{
  const s=summarizeTap('');
  assert.equal(s.present,true);
  assert.equal(s.bytes,0);
  assert.equal(s.pass,null);
  assert.match(describeTap(s),/no TAP summary/);
});

test('a truncated artifact without the summary block is not-run',()=>{
  const s=summarizeTap('TAP version 13\nok 1 - one thing\n');
  assert.equal(s.pass,null);
  assert.match(describeTap(s),/did not run, which is not a pass/);
});

test('a green run reports its counts',()=>{
  const s=summarizeTap('TAP version 13\nok 1 - a\nok 2 - b\n# pass 2\n# fail 0\n# skipped 0\n# todo 0\n');
  assert.equal(s.pass,2);assert.equal(s.fail,0);
  assert.deepEqual(s.failing,[]);
  assert.equal(describeTap(s),'pass=2 fail=0 skipped=0 todo=0');
});

test('a red run names every failing test so nobody has to open the raw file',()=>{
  const s=summarizeTap('TAP version 13\nnot ok 13 - slow thing\nnot ok 114 - other thing\n# pass 270\n# fail 2\n# skipped 0\n# todo 0\n');
  assert.equal(s.fail,2);
  assert.deepEqual(s.failing,['slow thing','other thing']);
  assert.match(describeTap(s),/fail=2.*failing: slow thing \| other thing/);
});
