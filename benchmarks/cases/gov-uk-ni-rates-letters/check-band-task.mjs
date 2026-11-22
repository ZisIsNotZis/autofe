// #1773: the page-side half of the "which band does my weekly figure fall in" judgement.
//
// The independent reading lives in accept-weekly-band.mjs: it re-derives every band from the frozen
// DOM and drives the page through its own control. This module is what the case's own gate runs, so
// the gate cannot stay green if that question stops being answerable on the delivered page.
//
// Expectations are derived from the source oracle by the SAME rule in both tables. My first version
// hand-picked letter lists instead, and it was wrong twice over: it forgot that the EMPLOYER table
// also has a band ending at £967 (so £967 legitimately answers 32 cells, not 16), and it treated
// "0% for C/K/S" as an N/A defect without checking which table the row came from -- the employer
// table really does state 0% for K and S. Both are the "same word, different table" mistake.
import assert from 'node:assert/strict';

const money = s => Number(String(s).replace(/[£,\s]/g, ''));
const span = heading => {
  const two = heading.match(/^£([\d,.]+) to £([\d,.]+)/), over = heading.match(/^Over £([\d,.]+)/);
  if (two) return {from: money(two[1]), to: money(two[2])};
  if (over) return {above: money(over[1])};
  throw Error('unparsed band heading: ' + heading);
};
const holds = (band, figure) =>
  'above' in band ? figure > band.above : figure >= band.from && figure <= band.to;

// Every cell the source places at this figure, across both tables, named by payer as well as letter.
export function expectedCells(oracle, figure) {
  const tables = [
    {payer: '雇员', table: oracle.employeeRates, label: '雇员'},
    {payer: '雇主', table: oracle.employerRates, label: '雇主'},
  ];
  const cells = [];
  for (const {payer, table} of tables) {
    table.thresholds.forEach((threshold, index) => {
      if (!holds(span(threshold.weekly), figure)) return;
      for (const row of table.rows) {
        cells.push({payer, letter: row.letter, heading: threshold.label, rate: row.values[index]});
      }
    });
  }
  return cells;
}

export async function checkBandTask({browser, oracle}) {
  const evaluate = browser.evaluate;
  const read = () => evaluate(`(()=>{const rows=[...document.querySelectorAll('[data-record]')];
    return {query:autoFEReader.plan.query,verify:autoFEReader.verify().ok,
      cells:rows.map(row=>({payer:(row.querySelector('[data-property="payer"]')??{textContent:''}).textContent.trim(),
        letter:(row.querySelector('[data-property="letter"]')??{textContent:''}).textContent.trim(),
        heading:(row.querySelector('[data-property="bandLabel"]')??{textContent:''}).textContent.trim(),
        rate:(row.querySelector('[data-property="rate"]')??{textContent:''}).textContent.trim(),
        bandShown:(row.querySelector('[data-property="band"]')??{textContent:''}).textContent.trim()}))}})()`);
  const ask = async figure => {
    await browser.click('[data-reader-task=which-band-applies]');
    await browser.fill('[name=reader-query-field]', 'band');
    await browser.fill('[name=reader-query-operator]', 'contains');
    await browser.fill('[name=reader-query-value]', String(figure));
    return read();
  };
  // The figures worth asking about are named by the source's own words: the shared boundary the two
  // tables state differently, one penny above it, a figure only the employer table reaches, and the
  // inclusive upper end of the employee's first band.
  const boundary = money(oracle.employeeRates.thresholds[1].weekly.match(/to £([\d,.]+)/)[1]);
  const firstUpper = money(oracle.employeeRates.thresholds[0].weekly.match(/to £([\d,.]+)/)[1]);
  const questions = {
    boundary: await ask(boundary),
    justOver: await ask(boundary + 0.01),
    employerOnly: await ask(100),
    firstBandUpper: await ask(firstUpper),
  };

  const agree = (observed, figure) => {
    const want = expectedCells(oracle, figure), got = observed.cells;
    const key = c => `${c.payer}/${c.letter}/${c.heading}/${c.rate}`;
    const missing = want.filter(w => !got.some(g => key(g) === key(w)));
    const surplus = got.filter(g => !want.some(w => key(w) === key(g)));
    return {agree: missing.length === 0 && surplus.length === 0, cells: got.length, expected: want.length,
      missing: missing.slice(0, 4).map(key), surplus: surplus.slice(0, 4).map(key)};
  };
  const checks = {
    // £967 is the inclusive upper end of BOTH tables' second band; the "Over £967" band excludes it.
    boundaryMatchesTheSource: agree(questions.boundary, boundary),
    justOverReachesTheExclusiveBand: agree(questions.justOver, boundary + 0.01),
    // £100 is inside the employer's first band and below every employee band: one table, not two.
    employerOnlyFigureAnswered: agree(questions.employerOnly, 100),
    firstBandUpperEndIsInsideItsBand: agree(questions.firstBandUpper, firstUpper),
    // The wording rule itself: no cell shown under an "Over" heading may also claim its own figure.
    exclusivityIsVisible: questions.boundary.cells.every(c => !/^Over /.test(c.heading)),
    thePageAgreesWithItself: Object.values(questions).every(q => q.verify),
  };
  const failed = Object.entries(checks).filter(([name, value]) => !(value === true || value?.agree)).map(([name]) => name);
  return {
    status: failed.length ? 'failed' : 'passed',
    evidence: {
      figuresAsked: {boundary, justOver: boundary + 0.01, employerOnly: 100, firstBandUpper: firstUpper},
      ...checks, failures: failed,
      headingsAtBoundary: [...new Set(questions.boundary.cells.map(c => `${c.payer} ${c.heading}`))],
      bandsShownAtBoundary: [...new Set(questions.boundary.cells.map(c => `${c.payer} ${c.bandShown}`))],
    },
  };
}
