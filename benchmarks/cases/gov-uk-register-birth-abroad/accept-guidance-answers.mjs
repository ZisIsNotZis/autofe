// Business-task acceptance for gov-uk/register-birth-abroad, judged independently of the page it judges.
//
//   node benchmarks/cases/gov-uk-register-birth-abroad/accept-guidance-answers.mjs
//   node ... --page <prototype.html>   # judge another built page through the same reading
//   node ... --red-arm-qualifier       # re-bake a still-legal page whose processing time lost
//                                      # "at least", then judge THAT page (must exit 1)
//   node ... --red-arm-owner           # re-bake a still-legal page where the return-postage sentence
//                                      # was moved under another guidance group (must exit 1)
//
// Declared intent (declared-tasks.json), verbatim:
//   decide-optional-uk-registration: the optionality clause, the birth-date condition and the
//     "you can still apply for a UK passport" sentence must be readable in ONE statement, under the
//     heading the frozen source gives them, in both reader policies.
//   budget-fees-and-processing-time: every money figure with its qualifier (per certificate /
//     between X and Y) and the processing time with its lower bound and its transport clause must be
//     readable exactly once, each under the guidance group the frozen source puts it in.
//
// Every expectation is derived from the frozen capture (dom-1440.html) by guidance-expectations.mjs
// and nothing else. This file imports neither semantic/core.mjs, semantic/projection.mjs nor
// build-model.mjs, and it never reads model.json to decide an answer. buildReaderDocument is
// imported only by the red arms, to build the page being judged.
//
// Exit 0 = both declared tasks hold, under both reader policies. Exit 1 = they do not (problems name
// the phrase and the group). Exit 2 = the two policies disagree with each other, which this entry
// reports rather than decides. See accept-guidance-answers.criteria.md.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createArtifactHost} from '../../../semantic/artifact-host.mjs';
import {launchBrowser} from '../../../semantic/test-browser.mjs';
import {guidanceExpectations, judgeDeclaredTasks, squash} from './guidance-expectations.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const PAGE = path.join(directory, 'prototype.html');
const ARG_PAGE = process.argv.includes('--page') ? process.argv[process.argv.indexOf('--page') + 1] : null;
const RED_ARM = ['owner', 'qualifier', 'split'].map(name => '--red-arm-' + name).find((flag, index) => process.argv.includes(flag))?.replace('--red-arm-', '') ?? null;

// The frozen source and the declared face. Derivation and ownership judgement live in
// guidance-expectations.mjs, which the case gate uses too, so the gate and this entry cannot hold two
// readings of one source.
const expectations = await guidanceExpectations(directory);

// The tested page. Red arms re-bake it from the case model, keeping the model legal, so a failure
// below is a wrong answer rather than a broken page.
let page = ARG_PAGE ? await fs.readFile(path.resolve(ARG_PAGE)) : await fs.readFile(PAGE);
if (RED_ARM) {
  const {buildReaderDocument} = await import('../../../semantic/build-reader.mjs');
  const model = JSON.parse(await fs.readFile(path.join(directory, 'model.json'), 'utf8'));
  const statementOf = phrase => model.statements.find(s => squash(s.text).includes(squash(phrase)));
  if (RED_ARM === 'qualifier') {
    const target = statementOf(expectations.phrases.find(p => p.kind === 'duration-bound').phrase);
    if (!target) throw new Error('red arm: no statement carries the processing-time bound');
    target.text = target.text.replace(/\bat least (\d[\d,]*\s+(?:working\s+)?days?)/i, '$1');
    if (squash(target.text).includes('at least')) throw new Error('red arm: the qualifier was not removed');
  } else if (RED_ARM === 'split') {
    // Third arm: the task-1 defect shape. All three deciding clauses stay on the page and keep their
    // wording -- nothing is lost, the source is still quoted verbatim -- but the passport sentence is
    // moved out of the optionality statement into another one. A reader deciding whether the step is
    // optional now has to join two places, which is exactly what the declaration forbids.
    const passport = expectations.anchors.find(anchor => /^You can still apply/i.test(anchor));
    const source = statementOf(passport);
    const destination = model.statements.find(s => s.id !== source?.id && /working day/i.test(s.text));
    if (!source || !destination) throw new Error('red arm: cannot split the deciding sentences');
    const sentences = source.text.split(/(?<=\.)\s+/).filter(Boolean);
    const moving = sentences.find(sentence => squash(sentence).includes(squash(passport)));
    if (!moving) throw new Error('red arm: the passport sentence is not separable');
    source.text = sentences.filter(sentence => sentence !== moving).join(' ');
    destination.text = destination.text + ' ' + moving;
  } else {
    const rangePhrase = squash(expectations.phrases.find(p => p.kind === 'money-range').phrase);
    const source = statementOf(rangePhrase);
    const destination = model.statements.find(s => s.id !== source?.id && /working day/i.test(s.text));
    if (!source || !destination) throw new Error('red arm: cannot move the return-postage sentence');
    const sentences = source.text.split(/(?<=\.)\s+/).filter(Boolean);
    const moving = sentences.find(sentence => squash(sentence).includes(rangePhrase));
    if (!moving) throw new Error('red arm: the return-postage sentence is not separable');
    source.text = sentences.filter(sentence => sentence !== moving).join(' ');
    destination.text = destination.text + ' ' + moving;
  }
  page = Buffer.from(buildReaderDocument(model, {policy: 'reading', appearance: {scheme: 'light'}}), 'utf8');
}

const POLICIES = ['reading', 'analytical'];
let browser, host, temporary;
const readings = {};
let failure = null;
try {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'autofe-govuk-answers-'));
  await fs.writeFile(path.join(temporary, 'lab.html'), page);
  await fs.writeFile(path.join(temporary, 'manifest.json'), JSON.stringify({files: {'lab.html': hash(page)}}));
  host = await createArtifactHost({bundleRoot: temporary});
  browser = await launchBrowser();
  const {send, evaluate, wait} = browser;
  await send('Page.navigate', {url: host.origin});
  await wait('Boolean(globalThis.autoFEReader)', {timeout: 30000});
  // Read what the page SHOWS: each rendered statement with the heading above it. The reading is the
  // same one a reader does with their eyes; nothing here asks the page's own plan or model.
  const readStatements = () => evaluate('[...document.querySelectorAll("[data-story-statement]")].map(e=>({id:e.dataset.storyStatement,label:e.closest("article").querySelector("[data-story-label]")?.textContent?.trim()??null,text:e.textContent}))');
  // Both policies are the reader's own control; the same question must get the same answer in both.
  for (const policy of POLICIES) {
    await browser.fill('#reader-policy', policy);
    readings[policy] = {statements: await readStatements(), verified: await evaluate('autoFEReader.verify().ok')};
  }
} catch (error) {
  failure = String(error?.message ?? error).split('\n')[0].slice(0, 240);
} finally {
  try {
    await browser?.close();
    await host?.close();
    if (temporary) await fs.rm(temporary, {recursive: true, force: true, maxRetries: 3, retryDelay: 200});
  } catch (error) { console.error('cleanup: ' + error.message); process.exitCode = 1; }
}

const judged = Object.fromEntries(POLICIES.map(policy => [policy, readings[policy] ? judgeDeclaredTasks(expectations, readings[policy]) : {tasks: {}, reasons: ['no reading was taken']}]));
const statuses = Object.fromEntries(POLICIES.map(policy => [policy, Object.fromEntries(Object.entries(judged[policy].tasks).map(([id, task]) => [id, task.ok ? 'passed' : 'failed']))]));
const problems = [];
if (failure) problems.push('the page could not be read at all: ' + failure);
for (const policy of POLICIES) {
  problems.push(...judged[policy].reasons.map(reason => policy + ': ' + reason));
  for (const [id, task] of Object.entries(judged[policy].tasks)) problems.push(...task.reasons.map(reason => policy + '/' + id + ': ' + reason));
}
const disagree = JSON.stringify(statuses.reading) !== JSON.stringify(statuses.analytical);
const verdictOk = problems.length === 0;
// A policy disagreement is reported, not decided: neither answer is adopted as the verdict.
const exitCode = disagree ? 2 : verdictOk ? 0 : 1;
console.log(JSON.stringify({
  ok: verdictOk,
  mode: RED_ARM === 'owner' ? 'red-arm (return-postage sentence moved under another guidance group)' : RED_ARM === 'qualifier' ? 'red-arm (processing time lost its lower bound)' : RED_ARM === 'split' ? 'red-arm (passport sentence taken out of the optionality statement)' : 'delivered page',
  page: ARG_PAGE ? path.basename(ARG_PAGE) : path.basename(PAGE),
  source: {file: path.relative(directory, expectations.captureFile), bytes: expectations.captureBytes, sha256: expectations.captureSHA256.slice(0, 16), groups: expectations.groups.map(group => group.heading)},
  tasks: Object.keys(judged.reading.tasks),
  statusByPolicy: statuses,
  decide: judged.reading.tasks['decide-optional-uk-registration']?.evidence ?? null,
  budget: judged.reading.tasks['budget-fees-and-processing-time']?.evidence ?? null,
  problems,
}, null, 1));
if (exitCode) process.exitCode = exitCode;
