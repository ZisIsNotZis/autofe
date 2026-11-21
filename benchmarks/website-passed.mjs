// #1206/#1218: the one place the website verdict is computed. No case may hard-code the answer.
//
// The judged face is a case's own declared task list (a file in the case directory, not a constant
// here). A declared task is passed only if the case supplies evidence for it; a task that was not
// run is `unverified` and is never silently dropped from the denominator.
//
// Rule (chosen upstream): websitePassed = all declared tasks passed AND unverified == 0.
// A ratio was rejected because a ratio lets the denominator be gamed.
//
// #1218: the evaluator used to TRUST THE SHAPE OF ITS INPUT. Three holes were reproduced:
//   B1  A `Map` results object was read with `Object.keys`, which returns [] for a Map, so an
//       undeclared FAILING task vanished and the verdict went true. The same content as a plain
//       object was correctly refused -- the two forms diverged on type, not on evidence.
//   B2  `{status:'passed'}` with no evidence was accepted as passed.
//   B3  Two declared tasks sharing one id were counted as two passes off a single piece of evidence,
//       silently shrinking the denominator.
// All three are closed below by normalising the entry shape once and refusing duplicates loudly.

export const TASK_STATUSES = ['passed', 'failed', 'unverified'];

/**
 * Normalise the results argument to ONE accepted shape: a plain object of id -> result.
 * A Map is converted (that loses nothing). Anything else is refused outright -- there is no second
 * code path that could disagree with this one.
 * @returns {Record<string, any>}
 */
function normaliseResults(results) {
  if (results === null || results === undefined) return {};
  if (results instanceof Map) {
    const out = {};
    for (const [key, value] of results.entries()) {
      if (typeof key !== 'string') throw new TypeError('results keys must be strings, got ' + typeof key);
      out[key] = value;
    }
    return out;
  }
  const proto = Object.getPrototypeOf(results);
  if (proto !== Object.prototype && proto !== null) {
    throw new TypeError('results must be a plain object or a Map, got ' + (results.constructor?.name ?? typeof results));
  }
  return results;
}

/**
 * Evidence must be checkable: a non-empty object, or a non-empty array. `null`, `undefined`, `{}`,
 * `[]` and primitives are not evidence -- a claim of "passed" without them is just an assertion.
 */
function hasCheckableEvidence(evidence) {
  if (evidence === null || evidence === undefined) return false;
  if (Array.isArray(evidence)) return evidence.length > 0;
  if (typeof evidence === 'object') return Object.keys(evidence).length > 0;
  return false;
}

/**
 * @param {{id:string,purpose:string,expects:string}[]} declared  the case's declared task face
 * @param {Map<string,{status:string,evidence?:any}>|Record<string,{status:string,evidence?:any}>} results
 * @returns {{websitePassed:boolean, rows:object[], counts:object, reason:string}}
 */
export function evaluateWebsitePassed(declared, results) {
  if (!Array.isArray(declared) || declared.length === 0) {
    // An empty face cannot pass: otherwise "declare nothing" would be the cheapest way to a green.
    return {websitePassed: false, rows: [], counts: {total: 0, passed: 0, failed: 0, unverified: 0}, reason: 'no declared tasks, so there is nothing that could be verified'};
  }
  // Duplicate ids are refused loudly. Silently de-duplicating would turn "two tasks" into "one task
  // plus one piece of evidence", quietly shrinking the denominator.
  const ids = declared.map(task => task?.id);
  const duplicates = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (duplicates.length) throw new Error('duplicate declared task id(s): ' + duplicates.join(', ') + ' -- the declared face must name each task exactly once');
  for (const id of ids) if (typeof id !== 'string' || !id) throw new TypeError('declared task ids must be non-empty strings');

  const normalised = normaliseResults(results);
  const seen = new Set();
  const rows = declared.map(task => {
    const raw = normalised[task.id];
    seen.add(task.id);
    let status = TASK_STATUSES.includes(raw?.status) ? raw.status : 'unverified';
    // A "passed" claim without checkable evidence is not a pass: it is an unverified task, because
    // nothing in the input can support it. (It is not "failed" either -- nothing was refuted.)
    if (status === 'passed' && !hasCheckableEvidence(raw?.evidence)) status = 'unverified';
    return {id: task.id, purpose: task.purpose ?? null, status, evidence: raw?.evidence ?? null, ...(status === 'unverified' && raw?.status === 'passed' ? {downgradedFrom: 'passed', why: 'no checkable evidence supplied'} : {})};
  });
  // A result for a task that was never declared is itself a defect: the run and the declared face
  // disagree. This is what a Map used to smuggle past the old check.
  const undeclared = Object.keys(normalised).filter(id => !seen.has(id));
  const counts = {
    total: rows.length,
    passed: rows.filter(r => r.status === 'passed').length,
    failed: rows.filter(r => r.status === 'failed').length,
    unverified: rows.filter(r => r.status === 'unverified').length,
  };
  const reasons = [];
  if (counts.failed) reasons.push(counts.failed + ' declared task(s) failed');
  if (counts.unverified) reasons.push(counts.unverified + ' declared task(s) were not verified');
  if (undeclared.length) reasons.push('results reported for undeclared task(s): ' + undeclared.join(', '));
  const websitePassed = counts.failed === 0 && counts.unverified === 0 && undeclared.length === 0 && counts.passed === counts.total;
  return {websitePassed, rows, counts, reason: websitePassed ? 'every declared task passed and none was left unverified' : reasons.join('; ')};
}
