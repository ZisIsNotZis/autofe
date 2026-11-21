import test from 'node:test';
import assert from 'node:assert/strict';
import {instantFromLocal,localAtOffset,instantOffset,offsetText} from './instant-input.mjs';
test('native date/time editor creates explicit instants without guessing a geographic zone',()=>{
  assert.equal(instantFromLocal('2026-11-12T15:30',480),'2026-11-12T15:30:00+08:00');assert.equal(Date.parse(instantFromLocal('2026-11-12T15:30',480)),Date.parse('2026-11-12T07:30:00Z'));
  assert.equal(instantFromLocal('2026-02-31T15:30',480),'');assert.equal(instantFromLocal('2026-11-12T15:30',1440),'');
});
test('offset conversion preserves the instant through day boundaries and subsecond precision',()=>{
  const instant='2026-11-12T23:59:59.123Z';for(const offset of [-720,-210,0,345,480,840]){const local=localAtOffset(instant,offset),encoded=instantFromLocal(local,offset);assert.equal(Date.parse(encoded),Date.parse(instant));assert.equal(instantOffset(encoded),offset);}
  assert.equal(offsetText(345),'+05:45');assert.equal(instantOffset('2026-11-12T07:00:00Z'),0);
});
