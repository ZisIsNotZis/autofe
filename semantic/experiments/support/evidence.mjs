import fs from 'node:fs';
import crypto from 'node:crypto';
import {initialState,execute,modelFor} from './domain.mjs';
import {validateModel,validateInputs} from '../../workflow/contract.mjs';
import {validateModel as oldModel,validateInputs as oldInputs} from '../../compat/v04/workflow/contract.mjs';
const root=new URL('./',import.meta.url),now='2026-11-12T07:00:00Z',historical=JSON.parse(fs.readFileSync(new URL('../../compat/v04/support-models.json',root),'utf8'));
const oldPrecise=structuredClone(historical.engineer);oldPrecise.relationships[0].due='2026-11-12T07:30:00Z';
let state=initialState(now,false),id;
for(const [actor,commandId,inputs]of [['mei','submit-report',{category:'category-apps',title:'条件表达验证',problem:'以业务身份和规则验证条件，不识别页面控件。'}],['qiao','assign-work',null]]){
  const r=execute(state,actor,{commandId,inputs:inputs??{ticket:id,engineer:'han',due:'2026-11-14'},expectedRevision:state.revision,idempotencyKey:crypto.randomUUID()},now);state=r.state;id=r.receipt.record;
}
const dispatcher=modelFor(state,'qiao',now),precise=modelFor(state,'han',now);precise.relationships[0].due={instant:'2026-11-12T07:30:00Z'};
const sameOwner=validateInputs(dispatcher,'adjust-owner',{ticket:id,engineer:'han'}),differentOwner=validateInputs(dispatcher,'adjust-owner',{ticket:id,engineer:'xu'});
const findings={version:'0.5',frontendChanged:true,historicalArchive:'evidence/v04',requirements:[
  {id:'minute-deadline',historicalAccepted:oldModel(oldPrecise).ok,currentAccepted:validateModel(precise).ok,precision:precise.relationships[0].due},
  {id:'cross-input-owner-inequality',historicalAcceptedInvalid:oldInputs(historical.dispatcher,'adjust-owner',{ticket:historical.id,engineer:'han'}).ok,currentAcceptedInvalid:sameOwner.ok,currentAcceptedValid:differentOwner.ok,rejection:sameOwner.errors},
  {id:'whole-page-language-neutrality',historical:'equipment shell',current:fs.readFileSync(new URL('../../workflow/index.html',root),'utf8').includes('业务资料与完整记录')?'general business shell':'coupled'},
],files:Object.fromEntries(['domain.mjs','evidence.mjs','../../workflow/contract.mjs','../../workflow/rules.mjs','../../temporal.mjs'].map(f=>[f,crypto.createHash('sha256').update(fs.readFileSync(new URL(f,root))).digest('hex')]))};
if(findings.requirements[0].historicalAccepted||!findings.requirements[0].currentAccepted||!findings.requirements[1].historicalAcceptedInvalid||sameOwner.ok||!differentOwner.ok||findings.requirements[2].current!=='general business shell')throw Error('Language comparison failed');
fs.writeFileSync(new URL('evidence/findings.json',root),JSON.stringify(findings,null,2)+'\n');console.log('Three historical gaps resolved by the shared current language/engine; original evidence retained.');
