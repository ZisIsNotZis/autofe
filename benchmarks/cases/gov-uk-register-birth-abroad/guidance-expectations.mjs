// Source-side expectations AND the phrase-ownership judgement for gov-uk/register-birth-abroad,
// derived from the frozen capture only.
//
// This module is NOT the tested implementation: it reads no model, imports no engine file and
// renders nothing. Both the case gate (check-prototype.mjs) and the independent entry
// (accept-guidance-answers.mjs) derive their expectations and judge the same reading here, so the
// two cannot hold two readings of one frozen source -- the failure mode where a gate and the entry
// that is supposed to check it quietly disagree about what the source says. Each still writes its
// own verdict and reports its own exit code.
// renders nothing. Both the case gate (check-prototype.mjs) and the independent entry
// (accept-guidance-answers.mjs) derive their expectations here, so the two cannot hold two different
// readings of the same frozen source -- the failure mode where a gate and the entry that is supposed
// to check it quietly disagree about what the source says. Each of them still writes its own verdict.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const squash = s => s.replace(/\s+/g, ' ').trim();
export const fold = s => squash(s).toLowerCase().replace(/\s+([.,;:!?)\]])(?=\s|$)/g, '$1');
const decodeHtml = s => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

const textLines = html => decodeHtml(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<\/(p|li|h[1-6]|div|tr)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '))
  .split('\n').map(line => line.replace(/\s+/g, ' ').replace(/\s+([.,;:!?)\]])(?=\s|$)/g, '$1').trim()).filter(Boolean);

// The optionality clause is written in the source as a colon list without terminal full stops, so a
// sentence-bounded pattern swallows the whole list and becomes an anchor no page could carry.
const OPTIONALITY = /You do not need to do this/;
const DATE_CONDITION = /on or after \d{1,2} [A-Z][a-z]+ \d{4}/;
const PASSPORT = /You can still apply for a UK passport even if you do not register the birth in the UK\./;

// Priority order matters: a range is one figure, not two, and "per certificate" is part of the
// figure's identity, not context that may be dropped.
const PHRASE_RULES = [
  {kind: 'money-range', pattern: /between\s+£\s?\d[\d,]*\s+and\s+£\s?\d[\d,]*/g},
  {kind: 'money-per-unit', pattern: /£\s?\d[\d,]*\s+per\s+[a-z]+/g},
  {kind: 'money', pattern: /£\s?\d[\d,]*/g},
  {kind: 'duration-bound', pattern: /at\s+least\s+\d[\d,]*\s+(?:working\s+)?days?/g},
  {kind: 'transport', pattern: /plus\s+courier\s+or\s+postage\s+time/g},
];

export async function guidanceExpectations(directory) {
  const captureFile = path.resolve(directory, '../../captures/gov-uk-register-birth-abroad/browser-2026-11-13T08-15-08-367Z/dom-1440.html');
  const bytes = await fs.readFile(captureFile);
  const html = bytes.toString('utf8');
  const bodyStart = html.indexOf('<div data-module="govspeak"');
  const sidebarMark = html.indexOf('gem-c-contextual-sidebar', bodyStart);
  if (bodyStart < 0 || sidebarMark < 0) throw new Error('the frozen capture no longer exposes the official guidance body');
  const govspeak = html.slice(bodyStart, html.lastIndexOf('<', sidebarMark));
  const headings = [...govspeak.matchAll(/<h([23])\b[^>]*>([\s\S]*?)<\/h\1>/gi)]
    .map(match => ({start: match.index, end: match.index + match[0].length, text: textLines(match[2]).join(' ')})).filter(heading => heading.text);
  const groups = [];
  const introHtml = govspeak.slice(0, headings.length ? headings[0].start : govspeak.length);
  if (textLines(introHtml).length) groups.push({heading: null, lines: textLines(introHtml)});
  headings.forEach((heading, index) => {
    const end = index + 1 < headings.length ? headings[index + 1].start : govspeak.length;
    const lines = textLines(govspeak.slice(heading.end, end));
    if (lines.length) groups.push({heading: heading.text, lines});
  });
  if (!groups.length) throw new Error('the frozen capture carries no guidance text, so the declaration cannot be judged');
  for (const group of groups) group.text = group.lines.join(' ');

  const optionalGroup = groups.find(group => OPTIONALITY.test(group.text));
  if (!optionalGroup) throw new Error('the frozen source no longer states that UK registration is optional, so declared task 1 has no source fact to judge');
  const anchors = [OPTIONALITY, DATE_CONDITION, PASSPORT].map(pattern => {
    const found = optionalGroup.text.match(pattern);
    if (!found) throw new Error(`the frozen source no longer states ${pattern} in the group that makes registration optional, so declared task 1 cannot be judged`);
    return found[0];
  });
  if (new Set(anchors.map(fold)).size !== anchors.length) throw new Error('the three anchors for declared task 1 collapsed to fewer distinct sentences');

  const phrases = [];
  for (const group of groups) {
    const consumed = [];
    const isConsumed = (start, end) => consumed.some(([s, e]) => start < e && end > s);
    for (const rule of PHRASE_RULES) for (const match of group.text.matchAll(rule.pattern)) {
      const start = match.index, end = start + match[0].length;
      if (isConsumed(start, end)) continue;
      consumed.push([start, end]);
      phrases.push({kind: rule.kind, phrase: squash(match[0]), group: group.heading});
    }
  }
  if (!phrases.length) throw new Error('the frozen source states no fee or processing time, so declared task 2 has no source fact to judge');
  if (!phrases.some(p => p.kind === 'duration-bound') || !phrases.some(p => p.kind === 'transport')) throw new Error('the frozen source no longer states the processing time with its lower bound and its transport clause');
  return {captureFile, captureBytes: bytes.length, captureSHA256: (await import('node:crypto')).createHash('sha256').update(bytes).digest('hex'), groups, anchors, optionalGroup: optionalGroup.heading, phrases};
}

// Does `phrase` appear exactly once, in the statement whose heading is the one the frozen source
// gives it? A phrase that appears twice was copied into another guidance context; a phrase under a
// different heading was moved. Neither is "readable in its own place".
export function judgePhrase(statements, {phrase, group}) {
  const reasons = [];
  const hits = statements.filter(statement => fold(statement.text).includes(fold(phrase)));
  const occurrences = statements.reduce((total, statement) => total + fold(statement.text).split(fold(phrase)).length - 1, 0);
  if (occurrences === 0) reasons.push(`"${phrase}" is not readable anywhere on the page`);
  if (occurrences > 1) reasons.push(`"${phrase}" is rendered ${occurrences} times, so its qualifier or figure was copied into another guidance context`);
  const owner = hits[0];
  if (owner && group !== null && fold(owner.label ?? '') !== fold(group)) reasons.push(`"${phrase}" sits under "${owner.label}", but the frozen source states it under "${group}"`);
  return {ok: reasons.length === 0, owner: owner?.id ?? null, ownerLabel: owner?.label ?? null, sourceGroup: group, occurrences, reasons};
}

// The whole declared face, judged from a reading of the page: `statements` is what a reader sees
// (id, heading label, text) and `verified` is the page's own integrity result. The two declared tasks
// are the two halves of case.json's goal; both must hold.
export function judgeDeclaredTasks(expectations, {statements, verified}) {
  const reasons = [];
  if (!verified) reasons.push('the page itself does not verify, so its answers cannot be read as intact');
  // Task 1: one statement, under the source's own heading, carrying all three deciding clauses.
  const carriers = statements.filter(statement => expectations.anchors.every(anchor => fold(statement.text).includes(fold(anchor))));
  const task1Reasons = [];
  if (carriers.length !== 1) task1Reasons.push(`the optionality clause, date condition and passport sentence must be readable in exactly one statement; ${carriers.length} statement(s) carry all three`);
  const optionalGroup = expectations.optionalGroup;
  if (carriers.length === 1 && optionalGroup !== null && fold(carriers[0].label ?? '') !== fold(optionalGroup)) task1Reasons.push(`the deciding sentences are readable under "${carriers[0].label}", but the frozen source states them under "${optionalGroup}"`);
  const perAnchor = expectations.anchors.map(anchor => ({anchor, owners: [...new Set(statements.filter(statement => fold(statement.text).includes(fold(anchor))).map(statement => statement.id))]}));
  // Name where each deciding clause actually went whenever the three are not together, so a reader of
  // the failure knows which sentence to put back and where -- not only that the count was wrong.
  const holders = id => id ? `${id} ("${statements.find(statement => statement.id === id)?.label ?? 'no heading'}")` : 'nowhere';
  if (carriers.length !== 1) for (const part of perAnchor) task1Reasons.push(`"${part.anchor}" is readable under ${part.owners.length ? part.owners.map(holders).join(', ') : 'no statement at all'}`);
  else for (const part of perAnchor) if (part.owners.length !== 1 || part.owners[0] !== carriers[0].id) task1Reasons.push(`"${part.anchor}" is not under the statement that carries the other deciding sentences (found under ${part.owners.map(holders).join(', ') || 'nowhere'})`);
  // Task 2: each figure with its own qualifier, exactly once, under the group the source gives it.
  const perPhrase = expectations.phrases.map(entry => ({...entry, ...judgePhrase(statements, entry)}));
  const task2Reasons = perPhrase.flatMap(entry => entry.reasons);
  return {
    reasons,
    tasks: {
      'decide-optional-uk-registration': {ok: task1Reasons.length === 0, evidence: {anchors: expectations.anchors, sourceGroup: optionalGroup, carriers: carriers.map(statement => statement.id), perAnchor}, reasons: task1Reasons},
      'budget-fees-and-processing-time': {ok: task2Reasons.length === 0, evidence: {phrases: perPhrase.map(({phrase, kind, owner, ownerLabel, sourceGroup, occurrences}) => ({phrase, kind, owner, ownerLabel, sourceGroup, occurrences}))}, reasons: task2Reasons},
    },
  };
}
