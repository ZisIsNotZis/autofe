import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {validate,compile,canonical} from './core.mjs';
import {compile as compileV02,validate as validateV02} from './compat/v02/core.mjs';
import {validateModel} from './workflow/contract.mjs';
import {planActivity} from './workflow/activity.mjs';
import {planActivity as activityV04} from './compat/v04/workflow/activity.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url),'utf8'));
test('all original v0.2 source models retain exactly the same semantic plans',()=>{
  for(const name of ['ni-rates','bank-holidays','earthquake-events']){const m=read('./compat/v02/models/'+name+'.json');assert.equal(validateV02(m).ok,true);assert.equal(validate(m).ok,true);for(const task of m.tasks)assert.equal(canonical(compile(m,task.id)),canonical(compileV02(m,task.id)));}
});
test('actual archived runtime v0.4 date-only models remain accepted and preserve activity ownership',()=>{
  const fixture=read('./compat/v04/support-models.json');for(const model of [fixture.dispatcher,fixture.engineer]){assert.equal(model.version,'0.4');assert.equal(validateModel(model).ok,true);assert.equal(canonical(planActivity(model)),canonical(activityV04(model)));}
});
test('runtime v0.3 without relationships is still accepted as the original command envelope',()=>{
  const model=structuredClone(read('./compat/v04/support-models.json').dispatcher);model.version='0.3';delete model.relationships;assert.equal(validateModel(model).ok,true);
});
test('the deployed v0.6 public baseline remains byte-identical',()=>{
  const manifest=read('./compat/v06/manifest.json');for(const [file,hash]of Object.entries(manifest.files))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL('./compat/v06/'+file,import.meta.url))).digest('hex'),hash,file);
});
