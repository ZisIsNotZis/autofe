// Reproduce the defect against actual unchanged archived 0.8 runtime modules.
import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {canonical,verify} from './v08/core.mjs';
import {observeValue} from './v08/projection.mjs';
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(new URL(file,import.meta.url))).digest('hex');
const report={scope:'Actual archived 0.8 behavior; this records a defect rather than a successful product check',sources:{'core.mjs':digest('./v08/core.mjs'),'projection.mjs':digest('./v08/projection.mjs')},nanCanonical:canonical(NaN),nullCanonical:canonical(null),nanAcceptedAsUnknown:verify({value:null},{value:NaN}).ok,blankObservedAsZero:observeValue({dataset:{type:'number',null:'false'},textContent:''})===0};
assert.equal(report.nanAcceptedAsUnknown,true);assert.equal(report.blankObservedAsZero,true);fs.writeFileSync(new URL('../evidence/failures/archived-v08-numeric-loss.json',import.meta.url),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
