// Business-task acceptance for stripe-com-pricing: "what would this charge be composed of, for a
// stated transaction?"  Judged independently of the implementation.
//
//   node benchmarks/cases/stripe-com-pricing/accept-charge-scenario.mjs [--page|--red-arm]
//
// Expectations come from the frozen capture (dom-1440.html) only. This file does not import the
// matcher, build-model.mjs or the plan, and does not read model.json: the source says which
// surcharges exist and under which condition, so the source is what decides.
//
// The task under judgement (accept-charge-scenario.criteria.md):
//   scenario = 线上收款 / 客户用国际银行卡 / 本笔需要货币兑换 / 卡不是手动输入的
//   E1 the components that apply to that scenario must be OBTAINABLE through the page's own
//      reader controls (not merely printed somewhere);
//   E2 the one surcharge that does not apply (手动输入的银行卡, 0.5%) must be distinguishable
//      from the applicable ones for that scenario;
//   E3 the page must not present a total: the frozen source states no combined rate, so any
//      single "your rate is N%" would be an invention.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
import {launchBrowser} from '../../../semantic/test-browser.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const caseRoot = path.join(directory, '..', '..', '..');
const capture = path.join(caseRoot, 'benchmarks', 'captures', 'stripe-com-pricing', 'browser-2026-11-13T03-30-15-445Z', 'dom-1440.html');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

// ---- expectations, from the frozen source text -----------------------------------------------
const decode = s => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#\d+;/g, ' ');
function visibleLines(html) {
  const stripped = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, '\n');
  return decode(stripped).split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const sourceBytes = await fs.readFile(capture);
const lines = visibleLines(sourceBytes.toString('utf8'));

// A surcharge is (percent, condition) taken as adjacent lines in the source, which writes each
// as "+ <percent> <condition>". Doing it by adjacency keeps this file from matching on model ids.
const surcharges = [];
for (let i = 0; i + 1 < lines.length; i++) {
  const pct = /^\+? ?(\d+(?:\.\d+)?)%$/.exec(lines[i]);
  if (!pct) continue;
  const cond = lines[i + 1];
  if (!cond || cond === '+' || /\d%/.test(cond)) continue;
  // Two-line conditions in the source ("如果需要" / "货币兑换") are joined when the next line is a bare noun.
  const joined = cond === '如果需要' && lines[i + 2] === '货币兑换' ? cond + lines[i + 2] : cond;
  surcharges.push({percent: Number(pct[1]), condition: joined, at: i});
}
// Keep only the card-payment composition near the Payments product: the base rate block precedes it.
const SCENARIO = {international: true, currencyConversion: true, manuallyKeyed: false};
const applicable = surcharges.filter(s => /国际银行卡/.test(s.condition) || /货币兑换/.test(s.condition));
const notApplicable = surcharges.filter(s => /手动输入的银行卡/.test(s.condition));

// E3 evidence: the source must not state a combined rate.
const totalVocabulary = ['总计', '合计', '总费率', '最终费率', '总成本', '合计费率'];
const statedTotals = totalVocabulary.flatMap(word => lines.filter(l => l.includes(word)).map(l => word + ': ' + l));

const expectations = {
  scenario: SCENARIO,
  applicable: applicable.map(s => ({percent: s.percent, condition: s.condition})),
  notApplicable: notApplicable.map(s => ({percent: s.percent, condition: s.condition})),
  statedTotals,
};

// ---- drive the delivered page ------------------------------------------------------------------
const problems = [];
const evidence = {};
const redArmCondition = process.argv.includes('--red-arm');
const redArmTotal = process.argv.includes('--red-arm-total');
// #1428: the E1c arm removes the reader's connector control and nothing else. If E1c cannot be told
// apart from a page that offers no way to state how conditions combine, it is not measuring anything.
const redArmConnector = process.argv.includes('--red-arm-connector');
const redArm = redArmCondition || redArmTotal || redArmConnector;
let pageBytes, pageSha, mode = redArmConnector ? 'red-arm (no way to choose how conditions combine)' : redArmCondition ? 'red-arm (non-applicable surcharge reworded)' : redArmTotal ? 'red-arm (a combined rate injected)' : 'delivered page';

async function pageBytesOf() {
  if (!redArm) return fs.readFile(path.join(directory, 'prototype.html'));
  if (redArmConnector) {
    // A page that answers only under "both conditions" is not an answer to this transaction. The
    // model is untouched, so a failure below is the missing control, not an invalid page.
    const base = await fs.readFile(path.join(directory, 'prototype.html'), 'utf8');
    const control = /<label class="reader-query-match">[\s\S]*?<\/label>/;
    if (!control.test(base)) throw new Error('red arm: the delivered page has no connector control to remove');
    return Buffer.from(base.replace(control, ''), 'utf8');
  }
  if (redArmTotal) {
    // E3 sensitivity: inject the total the source never states, into an otherwise untouched page.
    const base = await fs.readFile(path.join(directory, 'prototype.html'), 'utf8');
    const patched = base.replace('</body>', '<p class="injected-total">您的总费率：5.9%</p></body>');
    if (patched === base) throw new Error('red arm: could not inject a total into the delivered page');
    return Buffer.from(patched, 'utf8');
  }
  // Red arm: rebuild a page from the model with one surcharge's condition reworded so it no longer
  // says what the source says. The model stays valid -- this tests the judgement, not the validator.
  const {buildReaderDocument} = await import('../../../semantic/build-reader.mjs');
  const model = JSON.parse(await fs.readFile(path.join(directory, 'model.json'), 'utf8'));
  const surchargesCollection = model.collections.find(c => c.id === 'card-surcharges');
  // E2 judges whether the NON-applicable surcharge can be told apart, so the arm must reword
  // that one. (The first version of this arm touched the international-card row and was rightly
  // reported as insensitive: it was the wrong arm, not a wrong judgement.)
  const victim = surchargesCollection.records.find(r => /手动输入的银行卡/.test(r.values.condition));
  if (!victim) throw new Error('red arm: no manually-keyed surcharge in the source model');
  victim.values.condition = '适用于国际银行卡';
  // The base-rate quotation keeps the composition readable, so only the condition is wrong.
  const html = buildReaderDocument(model, {policy: 'reading', appearance: {scheme: 'light'}});
  return Buffer.from(html, 'utf8');
}

let browser, host, temporary;
try {
  const bytes = await pageBytesOf();
  pageBytes = bytes.length; pageSha = hash(bytes).slice(0, 16);
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-charge-'));
  await fs.writeFile(path.join(temporary, 'lab.html'), bytes);
  await fs.writeFile(path.join(temporary, 'manifest.json'), JSON.stringify({files: {'lab.html': hash(bytes)}}));
  host = await createArtifactHost({bundleRoot: temporary});
  browser = await launchBrowser();
  const {send, evaluate, wait, click, fill} = browser;
  await send('Page.navigate', {url: host.origin});
  await wait('Boolean(globalThis.autoFEReader)', {timeout: 30000});

  // What controls exist at all, per task: this is the question E1 turns on.
  const taskIds = await evaluate('[...document.querySelectorAll("[data-reader-task]")].map(b=>b.dataset.readerTask)');
  const controls = {};
  for (const id of taskIds) {
    await click('[data-reader-task=' + JSON.stringify(id) + ']');
    controls[id] = await evaluate(`(()=>{const sel=document.querySelector('[data-reader-query-field]');
      return {hasQuery: !!(sel && sel.options.length), fields: sel ? [...sel.options].map(o=>o.textContent.trim()) : [],
              collections:[...document.querySelectorAll('[data-collection-id]')].map(c=>c.dataset.collectionId)}})()`);
  }
  evidence.controls = controls;

  // Does ANY control accept the scenario's attributes (an international card / currency
  // conversion / not manually keyed)? Only query *fields* can name what a reader may ask about.
  const allFields = [...new Set(Object.values(controls).flatMap(c => c.fields))];
  evidence.queryFieldsOffered = allFields;
  const scenarioFields = allFields.filter(f => /国际|跨境|兑换|卡|地区/.test(f));
  evidence.scenarioExpressibleFields = scenarioFields;
  // E1 is three separate claims, and the first two were settled by measurement rather than assumed.
  // An earlier version of this file said "no control lets a reader state the scenario"; a probe
  // showed that untrue (two conditions DO reach the row), so that wording is gone. What remains
  // red is narrower and checkable: the answer comes back undivided, and one field cannot carry
  // two facts about the same transaction.
  evidence.E1a_reaches_the_row = await (async () => {
    await click('[data-reader-task=find-product-fees]');
    const canAdd = await evaluate('(()=>{const b=document.querySelector("[data-reader-add-query]");return !!b&&!b.disabled})()');
    if (!canAdd) return {reached: false, why: 'the page offers no second condition row on this task'};
    await evaluate('(()=>{const b=document.querySelector("[data-reader-add-query]");if(!b.disabled)b.click()})()');
    await evaluate(`(()=>{const s=[...document.querySelectorAll('[data-reader-query-field]')][0];
      const o=[...s.options].find(o=>o.textContent.trim()==='产品');if(o){s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}))}})()`);
    await evaluate(`(()=>{const i=[...document.querySelectorAll('[data-reader-query-value]')][0];
      i.value='Payments';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await evaluate(`(()=>{const s=[...document.querySelectorAll('[data-reader-query-field]')][1];
      const o=[...s.options].find(o=>o.textContent.trim()==='收费与适用条件');if(o){s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}))}})()`);
    await evaluate(`(()=>{const i=[...document.querySelectorAll('[data-reader-query-value]')][1];
      i.value='国际银行卡';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    const r = await evaluate(`(()=>({query:JSON.stringify(globalThis.autoFEReader?.plan?.query??null),
      status:(document.querySelector('[data-reader-query-status]')??{}).textContent??null,
      rows:[...document.querySelectorAll('[data-record]')].map(x=>({product:x.querySelector('[data-property=product]')?.textContent.trim()??null,
        pricing:x.querySelector('[data-property=pricing]')?.innerText.replace(/\\s+/g,' ').trim()??null}))}))()`);
    return {reached: r.rows.length === 1 && r.rows[0].product === 'Payments', query: r.query, status: r.status, rows: r.rows.length};
  })();
  evidence.E1c_one_field_twice = await evaluate(`(()=>{for(const b of document.querySelectorAll('[data-reader-remove-query]'))b.click();
    const add=document.querySelector('[data-reader-add-query]');if(add&&!add.disabled)add.click();
    const list=[...document.querySelectorAll('[data-reader-query-field]')];const sel=list[list.length-1];
    return sel?{rows:list.length,disabled:[...sel.options].filter(o=>o.disabled).map(o=>o.textContent.trim())}:{rows:list.length}})()`);

  // The closest available path: look the scenario keywords up in the fee table's own condition
  // field, then check whether the answer distinguishes applicable from non-applicable.
  await click('[data-reader-task=find-product-fees]');
  const fieldLabel = await evaluate('(()=>{const s=document.querySelector("[data-reader-query-field]");const o=[...s.options].find(o=>o.textContent.trim()==="收费与适用条件");if(!o)throw Error("no 收费与适用条件 field");s.value=o.value;s.dispatchEvent(new Event("change",{bubbles:true}));return o.textContent.trim()})()');
  await fill('[name=reader-query-value]', '国际银行卡');
  const reading = await evaluate(`(()=>({status:(document.querySelector('[data-reader-query-status]')??{}).textContent??null,
    rows:[...document.querySelectorAll('[data-record]')].map(r=>({
      id:r.dataset.record,
      product:r.querySelector('[data-property=product]')?.textContent.trim()??null,
      pricing:r.querySelector('[data-property=pricing]')?.innerText.replace(/\\s+/g,' ').trim()??null,
      reason:r.querySelector('[data-match-reason]')?.textContent.trim()??null}))}))()`);
  evidence.lookup = {field: fieldLabel, term: '国际银行卡', status: reading.status, rows: reading.rows.length,
    paymentsRow: reading.rows.find(r => r.product === 'Payments') ?? null};

  // E1 (partial credit, measured): the Payments row does carry the whole additive chain, so the
  // components are readable in one place -- that is what makes this a red on "asking", not on "facts".
  const paymentsRow = evidence.lookup.paymentsRow;
  const chainReadable = !!paymentsRow && applicable.every(s => paymentsRow.pricing.includes(String(s.percent) + '%'));
  evidence.chainReadableInOneRow = chainReadable;
  // #1416 correction (criteria §7.1): the old E1b asked whether the ONE returned string had been
  // split. That is insensitive to the improvement being judged -- once each charge is its own row,
  // the string is gone and the test went green for the wrong reason -- and it never asked whether a
  // reader can state the scenario at all. E1b/E1c are now measured on the page's own surcharge task.
  const clauseFields = await (async () => {
    await click('[data-reader-task=which-surcharges-apply]');
    return evaluate(`(()=>{const s=document.querySelector('[data-reader-query-field]');
      return s?[...s.options].map(o=>o.textContent.trim()):null})()`);
  })().catch(() => null);
  evidence.surchargeTaskFields = clauseFields;
  // E1b/E1c, corrected measurement (criteria §7.1). Ask the scenario on the page's own surcharge
  // task, one clause at a time and then both at once. A single clause is answered; the two clauses
  // that this transaction really does satisfy are separate records, and the query conjoins fields on
  // one record, so asking both together returns neither. That is the red, stated in the page's terms.
  const clausePercent = clause => applicable.concat(notApplicable).find(s => s.condition === clause)?.percent;
  const askClause = async (index, clause) => {
    // Only reset by (re)selecting the task for the FIRST row: clicking it again on the second row
    // would clear row 0 and silently reduce the query to one condition. (Measured: that mistake
    // reported 1 row where the honest reading of two conditions is 0 rows.)
    if (index === 0) await click('[data-reader-task=which-surcharges-apply]');
    if (index === 1) await evaluate('(()=>{const b=document.querySelector("[data-reader-add-query]");if(b&&!b.disabled)b.click()})()');
    await evaluate(`(()=>{const s=[...document.querySelectorAll('[data-reader-query-field]')][${index}];
      const o=[...s.options].find(o=>o.textContent.trim()===${JSON.stringify(clause)});if(!o)throw Error('no clause field '+${JSON.stringify(clause)});
      s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));const v=[...document.querySelectorAll('[data-reader-query-value]')][${index}];
      v.value='true';v.dispatchEvent(new Event('input',{bubbles:true}));v.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    return evaluate(`(()=>[...document.querySelectorAll('[data-record]')].map(r=>({condition:(r.querySelector('[data-property=condition]')??{}).textContent??null,
      percent:(r.querySelector('[data-property=percent]')??{}).textContent??null})))()`);
  };
  const scenarioClauses = ['适用于国际银行卡', '如果需要货币兑换'];
  const single = {};
  try {
    for (const clause of scenarioClauses) {
      const rows = await askClause(0, clause);
      single[clause] = {percent: clausePercent(clause), rows, ok: rows.length === 1 && rows[0].condition === clause && Number(rows[0].percent) === clausePercent(clause)};
    }
  } catch (error) { single.error = String(error?.message ?? error).slice(0, 160); }
  evidence.E1b_single_clause = single;
  evidence.E1b_answer_is_divided = Object.values(single).every(s => s?.ok);
  if (!evidence.E1b_answer_is_divided) {
    problems.push('E1b: a single stated condition does not return just its own surcharge with its own percentage (' + JSON.stringify(single) + '), so even one fact about this transaction cannot be asked');
  }
  // #1428: the reader states the two facts and chooses how they combine. The connector is the PAGE's
  // own control -- this file never sets it in the model or in the plan.
  const readRows = () => evaluate(`(()=>[...document.querySelectorAll('[data-record]')].map(r=>({condition:(r.querySelector('[data-property=condition]')??{}).textContent??null,
    percent:(r.querySelector('[data-property=percent]')??{}).textContent??null,
    reasons:[...r.querySelectorAll('[data-match-reason]')].map(e=>({property:e.dataset.matchProperty,value:e.dataset.matchValue,text:e.textContent.trim()}))})))()`);
  const readQuery = () => evaluate('JSON.stringify(globalThis.autoFEReader.plan.query)');
  const setConnector = value => evaluate(`(()=>{const s=document.querySelector('[data-reader-query-match]');if(!s)throw Error('the page offers no condition connector');
    if(s.disabled)throw Error('the condition connector is disabled while two conditions are stated');
    s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}));return s.value})()`);
  let together = {twoConditionRows: false, rows: [], query: null, connectorOffered: null};
  const asked = {};
  try {
    await askClause(0, scenarioClauses[0]);
    const addable = await evaluate('(()=>{const b=document.querySelector("[data-reader-add-query]");return !!b&&!b.disabled})()');
    if (!addable) throw new Error('the page offers no second condition row on its surcharge task');
    await askClause(1, scenarioClauses[1]);
    together.twoConditionRows = true;
    // Before the reader chooses, the page must still mean "all": the two conditions on one record
    // cannot both hold, so the answer is empty. This is also the reverse control for the change.
    const beforeChoice = {connector: await evaluate('(document.querySelector("[data-reader-query-match]")??{}).value??null'), rows: await readRows(), query: await readQuery()};
    together.connectorOffered = beforeChoice.connector;
    together.connectorBeforeChoice = beforeChoice.connector; together.defaultRows = beforeChoice.rows.length; together.defaultQuery = beforeChoice.query;
    // A page that offers no way to choose has not been shown to answer this differently from the
    // default, so the reading must say THAT and stop -- not fall through to a confusing row count.
    if (!beforeChoice.connector) throw new Error('the page offers no way for the reader to choose how the stated conditions combine');
    // The connector control is NOT preselected for the reader: it starts on `all`.
    await setConnector('any');
    together.query = await readQuery(); together.rows = await readRows();
  } catch (error) { together.error = String(error?.message ?? error).slice(0, 160); }
  evidence.E1c_two_conditions_at_once = together;
  const bothApplicablePresent = scenarioClauses.every(c => together.rows.some(r => r.condition === c && Number(r.percent) === clausePercent(c)));
  // The bound here is the SCENARIO's own two clauses, not every surcharge the whole page mentions:
  // `applicable` scans the entire capture and finds the same wordings in other sections too (7 rows),
  // which made an earlier version of this line report the correct two rows as wrong. Measured, then
  // corrected: the task states two conditions, so exactly those two rows may come back.
  const onlyApplicable = together.rows.length === scenarioClauses.length && together.rows.every(r => scenarioClauses.includes(r.condition));
  // Each collected row must say which stated condition brought it in -- on screen, in the reader's words.
  const reasonsPointAtOwnClause = together.rows.every(r => r.reasons.length === 1 && r.reasons[0].text.length > 0);
  evidence.E1c_each_row_states_its_own_reason = reasonsPointAtOwnClause;
  evidence.E1c_scenario_answerable = together.twoConditionRows && bothApplicablePresent && onlyApplicable && reasonsPointAtOwnClause;
  if (!together.twoConditionRows) {
    problems.push('E1c: ' + (together.error ?? 'the page offers no second condition row on its surcharge task, so the transaction cannot be stated at all'));
  } else if (together.connectorOffered === null) {
    problems.push('E1c: ' + String(together.error));
  } else if (!together.defaultRows && together.defaultRows !== 0) {
    problems.push('E1c instrument: the page could not report its answer before the connector was chosen');
  } else if (together.defaultRows !== 0) {
    problems.push('E1c reverse control: with the connector untouched (page showed ' + JSON.stringify(together.connectorBeforeChoice) + ') the two conditions returned ' + together.defaultRows + ' row(s); they cannot both hold on one record, so the default meaning was changed rather than extended');
  } else if (!bothApplicablePresent || !onlyApplicable) {
    problems.push('E1c: choosing "either condition" returns ' + JSON.stringify(together.rows.map(r => r.condition + ' ' + r.percent + '%')) + ' (query ' + String(together.query) + '), not exactly the ' + scenarioClauses.length + ' conditions this task stated');
  } else if (!reasonsPointAtOwnClause) {
    problems.push('E1c: a returned surcharge does not state on screen which stated condition brought it in');
  }

  // E2: is the non-applicable surcharge distinguishable for this scenario? The page prints each
  // condition beside its percent, so a reader can tell -- but only by reading, never by asking.
  // Read the surcharge table where the page actually shows it. Measuring it on the fee-lookup
  // task returned [] because that task renders no surcharge collection at all -- an instrument
  // defect (wrong room), not a page defect, and it would have reported E2 red for the wrong reason.
  await click('[data-reader-task=understand-pricing]');
  const surchargeReading = await evaluate(`(()=>[...document.querySelectorAll('[data-collection-id=card-surcharges] [data-record]')].map(r=>({
    id:r.dataset.record,
    condition:r.querySelector('[data-property=condition]')?.textContent.trim()??null,
    percent:r.querySelector('[data-property=percent]')?.textContent.trim()??null,
    effect:r.querySelector('[data-property=effect]')?.textContent.trim()??null})))()`);
  evidence.surchargeRows = surchargeReading;
  const conditionsReadable = notApplicable.every(s => surchargeReading.some(r => r.condition === s.condition && Number(r.percent) === s.percent));
  evidence.notApplicableConditionReadable = conditionsReadable;
  // E2 is a claim about the non-applicable surcharge specifically: it must be present, with its
  // own percent, saying it is conditional — and it must NOT be worded as if it applied here.
  const notApplicableIsStanding = notApplicable.length > 0 && surchargeReading.some(r => Number(r.percent) === 0.5 && /手动输入/.test(r.condition ?? ''));
  evidence.nonApplicableSurchargeDistinct = notApplicableIsStanding;
  const effectsSayConditional = surchargeReading.every(r => /符合条件|另加/.test(r.effect ?? ''));
  evidence.everySurchargeStatesItIsConditional = effectsSayConditional;
  if (!conditionsReadable || !notApplicableIsStanding) problems.push('E2: the page does not put the non-applicable surcharge (' + JSON.stringify(notApplicable.map(s => s.condition + ' ' + s.percent + '%')) + ') beside its own percent under its own condition wording, so a reader cannot tell that it does not apply to this scenario');

  // E3: no invented total anywhere on the page.
  const bodyText = await evaluate('document.body.innerText.replace(/\\s+/g," ")');
  const invented = totalVocabulary.filter(word => bodyText.includes(word));
  const base = surcharges.length ? lines.find(l => /^\d+(\.\d+)?% \+ US\$/.test(l)) : null;
  evidence.inventedTotalVocabulary = invented;
  evidence.sourceBaseRate = base;
  if (statedTotals.length) problems.push('E3 is void: the frozen source itself states a combined figure (' + statedTotals[0] + '), so the "no total" expectation must be rewritten rather than judged');
  else if (invented.length) problems.push('E3: the page states a total using ' + JSON.stringify(invented) + ', but the frozen source states no combined rate');

  // Sensitivity, per part. The overall verdict is NOT the evidence here: E1 is structurally red
  // on the delivered page, so "the run went red" would prove nothing about E2/E3. Each part is
  // judged separately, and the red arm must flip exactly the parts it tampered with.
  evidence.parts = {
    E2: conditionsReadable && notApplicableIsStanding,
    E3: !invented.length && !statedTotals.length,
  };
  // Each arm asserts sensitivity only for the part it tampered with: the total arm agrees with the
  // page on E2 and must not be reported as an E2 failure.
  if (redArmConnector) {
    // The tampered page must flip E1c and leave the other parts exactly as the delivered page reads.
    if (evidence.E1c_scenario_answerable) problems.push('red arm (E1c): a page with no way to choose how conditions combine still answered the scenario, so E1c is not sensitive');
    if (!together.error) problems.push('red arm (E1c): the missing connector control was not reported, so the reading would have been taken from something else');
    if (!evidence.parts.E2 || !evidence.parts.E3) problems.push('red arm (E1c): removing the connector also moved E2/E3, so this arm is not specific');
  }
  if (redArmCondition && evidence.parts.E2) {
    problems.push('red arm (E2): rewording the non-applicable surcharge did not make the judgement fail, so E2 is not sensitive to the page');
  }
  if (redArmTotal && evidence.parts.E3) problems.push('red arm (E3): a page that states a combined rate still passed E3, so E3 is not sensitive');
} catch (error) {
  console.log(JSON.stringify({ok: false, mode, status: 'unavailable', error: String(error?.message ?? error).split('\n')[0].slice(0, 300), expectations}, null, 1));
  process.exitCode = 2;
}

try { await browser?.close(); } catch {}
try { await host?.close(); } catch {}
try { if (temporary) await fs.rm(temporary, {recursive: true, force: true, maxRetries: 3, retryDelay: 200}); } catch {}

if (process.exitCode !== 2) {
  const ok = problems.length === 0;
  console.log(JSON.stringify({
    ok, mode, pageBytes, pageSha,
    task: 'charge-composition-for-a-stated-scenario',
    verdict: ok ? 'the page answers the stated scenario through its own controls' : 'the page cannot answer the stated scenario through its own controls',
    parts: {
      E1a_reaches_the_row: evidence.E1a_reaches_the_row?.reached ? 'yes (two conditions: 产品=Payments and 收费与适用条件=国际银行卡)' : 'no',
      E1b_one_condition_answerable: evidence.E1b_answer_is_divided ? 'yes -- each stated clause returns only its own surcharge with its own percent' : 'no',
      E1c_two_conditions_at_once: evidence.E1c_scenario_answerable
        ? 'yes -- with the reader choosing "either condition", exactly the two applicable surcharges come back (' + JSON.stringify((evidence.E1c_two_conditions_at_once?.rows ?? []).map(r => r.condition + ' ' + r.percent + '%')) + '), each stating its own reason; with the connector untouched the same two conditions still return 0 rows'
        : 'no -- choosing "either condition" returns ' + JSON.stringify((evidence.E1c_two_conditions_at_once?.rows ?? []).map(r => r.condition + ' ' + r.percent + '%')) + ' (query ' + String(evidence.E1c_two_conditions_at_once?.query) + ', default rows ' + String(evidence.E1c_two_conditions_at_once?.defaultRows) + ')' + (evidence.E1c_two_conditions_at_once?.error ? ' [' + evidence.E1c_two_conditions_at_once.error + ']' : ''),
      E1_components_readable_in_one_row: evidence.chainReadableInOneRow ? 'yes' : 'no',
      E2_non_applicable_distinguishable: evidence.notApplicableConditionReadable ? 'readable (by reading, not by asking)' : 'no',
      E3_no_invented_total: (evidence.inventedTotalVocabulary ?? []).length ? 'no' : 'yes',
    },
    expectations, evidence, problems,
  }, null, 1));
  process.exitCode = ok ? 0 : 1;
}
