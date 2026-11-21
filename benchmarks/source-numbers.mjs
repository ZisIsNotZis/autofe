// Source-number ownership check (independent check; does not decide `ok` or `websitePassed`).
//
// What it judges: every money / rate / duration figure a record shows to a reader must exist,
// with the SAME value and the SAME currency, in the deepest frozen-source block that owns that
// record's own wording. It is a numeric signature comparison, not a text substring comparison:
// rewording, reordering and clause splitting are invisible to it, which is exactly the failure
// mode of the `includes(sourceTerms)` assertions it replaces.
//
// Currency is part of the signature. `US$5.00` and `\u20ac5` are different facts, so a pure value
// comparison would let a currency swap through. When a figure states its currency we use it; when
// it does not, we inherit the document's own declared currency (model property `unit`, or the
// frozen source's majority currency symbol). Inheritance is an explicit decision, recorded in
// .scratch/1119/CRITERIA.md D3:补齐源文别处已声明的单位不算改动, but a stated currency is binding.

export const ID = 'source-numbers-owned-by-record';

// Symbol / code table. `\u00a5` and `\u00a5`(full width) are ambiguous (JPY vs CNY), so an explicit
// declared unit wins; otherwise the symbol stays ambiguous and is compared leniently.
const CURRENCY = new Map([
  ['US$', 'USD'], ['USD', 'USD'], ['$', 'USD'],
  ['\u20ac', 'EUR'], ['EUR', 'EUR'],
  ['\u00a3', 'GBP'], ['GBP', 'GBP'],
  ['\u00a5', 'CNY'], ['\uffe5', 'CNY'], ['CNY', 'CNY'], ['RMB', 'CNY'], ['\u5143', 'CNY'],
  ['\u7f8e\u5143', 'USD'], ['\u82f1\u955c', 'GBP'], ['\u6b27\u5143', 'EUR'],
]);
const AMBIGUOUS_YEN = new Set(['\u00a5', '\uffe5', '\u5143']);
const DAY = new Map([['days', 'day'], ['day', 'day'], ['working day', 'day'], ['working days', 'day'], ['\u5de5\u4f5c\u65e5', 'day'], ['\u5929', 'day']]);
const HOUR = new Map([['hours', 'hour'], ['hour', 'hour'], ['\u5c0f\u65f6', 'hour']]);

// Counts and hardware figures are excluded on purpose: they drift under legitimate rewording and
// were never the failure mode this check exists for. See the report's coverage section.
export const JUDGED = new Set(['money', '%', 'day']);

// Direction words (#1163). A fee can be bounded from above (`cap`) or from below (`minimum`); the
// two say different things about the same number, and a cap silently turned into a floor makes the
// reader plan for a charge that is the opposite of the one the source states. These are closed
// lists on purpose: the role of a number must come from a word that is *about* that number, not
// from anywhere in the document. Longer forms come first so `最多` is not read as `最`.
const DIRECTION_CAP = ['封顶金额', '封顶', '上限', '最多', '至多', '最高', 'capped at', 'cap of', 'maximum', 'max', 'up to', 'no more than', 'at most', 'cap'];
const DIRECTION_FLOOR = ['最低费用', '最低收费', '最低', '至少', '不少于', '起步', '起售价', '起', 'no less than', 'at least', 'minimum', 'min', 'starting at', 'starting from', 'from'];

/**
 * Role of each figure inside one text: 'cap', 'minimum', or null when no direction word is near it.
 * A role is only assigned from a direction word within `window` characters of the number itself, on
 * either side, and the nearest such word wins. This is what keeps the rule from turning into a
 * keyword blacklist over the whole page: `最低` in one sentence cannot condemn a figure in another.
 * @returns {{value:number, unit:string, role:string|null, word:string|null, distance:number|null}[]}
 */
export function directedFigures(text, declaredUnit = '', {window = 12} = {}) {
  const s = String(text ?? '').normalize('NFKC');
  const declared = unitOf(declaredUnit, '');
  // One identification, one offset. `figures()` alone does not expose positions, and a SECOND scan
  // for offsets desynchronises the moment the two scans disagree about what counts as a figure:
  // inserting `24 小时` shifted every later span by one, so the cap word was measured against the
  // wrong number and the row read clean. Positions here are the ones this loop actually consumed.
  const spans = [];
  const re = /(US\$|USD|GBP|EUR|CNY|RMB|\$|\u20ac|\u00a3|\u00a5|\uffe5|\u5143|\u7f8e\u5143|\u82f1\u955c|\u6b27\u5143)?\s*(-?\d+(?:[.,]\d+)?)\s*(%|\uff05|working days?|days?|hours?|\u5de5\u4f5c\u65e5|\u5929|\u5c0f\u65f6)?/gi;
  const nums = [];
  let m;
  while ((m = re.exec(s))) {
    const value = Number(String(m[2]).replace(/,/g, ''));
    if (!Number.isFinite(value)) continue;
    let unit = unitOf(m[1] || '', declared) || unitOf(m[3] || '', declared);
    if (!unit) unit = declared;
    if (!unit) continue;
    if (!JUDGED.has(unit.split(':')[0])) continue;
    nums.push({value, unit});
    spans.push({start: m.index, end: m.index + m[0].length});
  }
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    const f = nums[i], span = spans[i];
    let best = {role: null, word: null, distance: null};
    const look = (table, role) => {
      for (const word of table) {
        const lower = s.toLowerCase();
        const needle = word.toLowerCase();
        let idx = lower.indexOf(needle);
        while (idx >= 0) {
          const before = Math.max(0, span.start - (idx + needle.length));
          const after = Math.max(0, idx - span.end);
          const adjacentBefore = idx + needle.length <= span.start;
          const adjacentAfter = idx >= span.end;
          const distance = adjacentBefore ? before : adjacentAfter ? after : null;
          // A word may not act on a figure across another figure: in `0.8% … capped at US$5.00`
          // the cap belongs to the amount, not to the percentage. Without this, `capped` sat
          // eight characters past `0.8%` and silently became the rate's role as well.
          const blocked = spans.some((o, j) => j !== i && o.start >= Math.min(span.end, idx) && o.end <= Math.max(span.start, idx + needle.length));
          if (distance !== null && !blocked && distance <= window && (best.distance === null || distance < best.distance)) best = {role, word, distance};
          idx = lower.indexOf(needle, idx + 1);
        }
      }
    };
    look(DIRECTION_CAP, 'cap');
    look(DIRECTION_FLOOR, 'minimum');
    out.push({value: f.value, unit: f.unit, role: best.role, word: best.word, distance: best.distance});
  }
  return out;
}

/**
 * Compare direction roles for figures the record and its owning source scope both state.
 * A differing role on the same figure is a conflict. A record that states no direction at all for
 * a source figure that does is *not* reported as a conflict: that is a lost qualifier, a different
 * kind of loss, and it is returned separately so nothing here over-claims.
 * @returns {{conflicts:object[], undirected:object[]}}
 */
export function directionConflicts(recordText, sourceText, declaredUnit = '') {
  const want = directedFigures(recordText, declaredUnit);
  const have = directedFigures(sourceText, declaredUnit);
  const conflicts = [], undirected = [];
  for (const w of want) {
    const match = have.find(h => h.value === w.value && h.unit === w.unit && h.role);
    if (!match) continue;
    if (!w.role) { undirected.push({figure: w.unit + ':' + w.value, sourceRole: match.role, sourceWord: match.word, why: 'record-states-no-direction'}); continue; }
    if (w.role !== match.role) conflicts.push({figure: w.unit + ':' + w.value, recordRole: w.role, recordWord: w.word, sourceRole: match.role, sourceWord: match.word});
  }
  return {conflicts, undirected};
}

function unitOf(token, declaredUnit) {
  const raw = String(token ?? '').trim();
  if (!raw) return '';
  const declared = String(declaredUnit ?? '').trim();
  const lower = raw.toLowerCase();
  if (raw === '%' || raw === '\uff05') return '%';
  if (DAY.has(lower)) return 'day';
  if (HOUR.has(lower)) return 'hour';
  const declaredCode = CURRENCY.get(declared) || (CURRENCY.get(declared.toUpperCase()) ?? '');
  if (AMBIGUOUS_YEN.has(raw)) return 'money:' + (declaredCode === 'JPY' ? 'JPY' : 'CNY');
  const code = CURRENCY.get(raw) ?? CURRENCY.get(raw.toUpperCase());
  if (code) return 'money:' + code;
  return lower;
}

/**
 * Parse the judged figures out of one text with an optional declared unit (schema `unit`).
 * @returns {{value:number, unit:string, currency:string|null}[]}
 */
export function figures(text, declaredUnit = '', {keepUnitless = false} = {}) {
  const s = String(text ?? '').normalize('NFKC');
  const declared = unitOf(declaredUnit, '');
  const out = [];
  const re = /(US\$|USD|GBP|EUR|CNY|RMB|\$|\u20ac|\u00a3|\u00a5|\uffe5|\u5143|\u7f8e\u5143|\u82f1\u955c|\u6b27\u5143)?\s*(-?\d+(?:[.,]\d+)?)\s*(%|\uff05|working days?|days?|hours?|\u5de5\u4f5c\u65e5|\u5929|\u5c0f\u65f6)?/gi;
  let m;
  while ((m = re.exec(s))) {
    const value = Number(String(m[2]).replace(/,/g, ''));
    if (!Number.isFinite(value)) continue;
    let unit = unitOf(m[1] || '', declared) || unitOf(m[3] || '', declared);
    // A bare number keeps the schema's declared unit; otherwise it stays unitless. Unitless
    // figures are kept only for the source side, so a source that never declares a currency can
    // be recognised as "this source cannot settle the currency" instead of silently matching
    // nothing and turning a legitimate record red.
    if (!unit) unit = declared;
    if (!unit) {
      if (!keepUnitless) continue;
      out.push({value, unit: 'unitless', currency: null});
      continue;
    }
    const currency = unit.startsWith('money:') ? unit.slice(6) : null;
    out.push({value, unit, currency});
  }
  return out.filter(f => f.unit === 'unitless' ? keepUnitless : JUDGED.has(f.unit.split(':')[0]));
}

// Currency inherited from the document when a figure states none. Explicit symbols win; a model
// property whose declared unit is a currency code is the next best declaration.
export function documentCurrency(texts, declaredUnits) {
  const tally = new Map();
  const note = code => tally.set(code, (tally.get(code) ?? 0) + 1);
  for (const text of texts) for (const f of figures(text, '', {keepUnitless: true})) if (f.currency) note(f.currency);
  for (const unit of declaredUnits) {
    const u = String(unit ?? '');
    const code = u.startsWith('money:') ? u.slice(6) : CURRENCY.get(u) ?? CURRENCY.get(u.toUpperCase());
    if (code) note(code);
  }
  let best = null;
  for (const [code, n] of tally) if (!best || n > best.n) best = {code, n};
  return best ? best.code : null;
}

// Every object (at any depth) is one block: the concatenation of all strings below it.
export function blocks(node, out = [], depth = 0) {
  if (Array.isArray(node)) { for (const n of node) blocks(n, out, depth); return out; }
  if (!node || typeof node !== 'object') return out;
  const strs = [];
  const walk = v => {
    if (typeof v === 'string') strs.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k]);
  };
  for (const k of Object.keys(node)) walk(node[k]);
  const text = strs.join('\n');
  if (text.length >= 20) out.push({text, depth, size: text.length});
  for (const k of Object.keys(node)) blocks(node[k], out, depth + 1);
  return out;
}

// Anchors: the record's own label plus the prose heads of its values. Figures are not anchors.
function anchorsOf(record) {
  const set = new Set();
  const label = String(record.label ?? '').replace(/\s+/g, ' ').trim();
  if (label.length >= 4) set.add(label);
  for (const v of Object.values(record.props ?? {})) {
    const head = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (head.length >= 10 && /[^\d\s]/.test(head)) set.add(head);
  }
  return [...set];
}

const squeeze = s => String(s).replace(/\s+/g, '');
const sameFigure = (a, b) => a.value === b.value && a.unit === b.unit;

// Deepest block owning at least half the record's anchors; among those, prefer one that also holds
// one of the record's own figures, so a fragment repeating only the label cannot stand in for the
// scope where the money actually lives.
function scopeFor(record, blockList, want) {
  const anchors = anchorsOf(record);
  if (!anchors.length) return {ok: false, why: 'no-textual-anchor'};
  const need = Math.max(1, Math.ceil(anchors.length / 2));
  let best = null;
  for (const tier of [1, 0]) {
    for (const b of blockList) {
      const flat = squeeze(b.text);
      let hit = 0;
      for (const a of anchors) if (flat.includes(squeeze(a))) hit++;
      if (hit < need) continue;
      if (tier === 1 && !figures(b.text, '').some(h => want.some(w => sameFigure(h, w)))) continue;
      const rank = [hit, -b.size];
      if (!best) { best = {b, rank}; continue; }
      let better = false;
      for (let i = 0; i < rank.length; i++) if (rank[i] !== best.rank[i]) { better = rank[i] > best.rank[i]; break; }
      if (better) best = {b, rank};
    }
    if (best) break;
  }
  if (!best) return {ok: false, why: 'no-source-block-holds-the-anchor'};
  return {ok: true, block: best.b.text};
}

/**
 * @param records [{id, label, props:{field:text}, units:{field:declaredUnit}}]
 * @param oracle  the case's frozen source-oracle.json
 * @param opts    {declaredUnits: string[]} extra currency declarations from the model schema
 */
export function check(records, oracle, opts = {}) {
  const blockList = blocks(oracle);
  const docCurrency = documentCurrency([JSON.stringify(oracle)], opts.declaredUnits ?? []);
  const resolve = f => (f.currency || f.unit !== 'money' ? f : {...f, unit: docCurrency ? 'money:' + docCurrency : 'money', currency: docCurrency});
  const violations = [], skipped = [], undecided = [];
  let judged = 0;
  // A currency the source itself never settles cannot be checked. Say so instead of guessing:
  // reporting "violation" here would turn a legitimate record red, and reporting "green" would
  // claim a check that did not happen.
  const sourceHasCurrency = figures(JSON.stringify(oracle), '', {keepUnitless: true}).some(f => f.currency);
  for (const record of records) {
    const fields = Object.entries(record.props ?? {});
    const units = record.units ?? {};
    const want = fields.flatMap(([field, v]) => figures(v, units[field])).map(resolve);
    if (!want.length) continue; // nothing comparable: this rule stays silent
    const scope = scopeFor(record, blockList, want.filter(f => JUDGED.has(f.unit.split(':')[0])));
    if (!scope.ok) { skipped.push({id: record.id, why: scope.why}); continue; }
    const have = figures(scope.block, '').map(resolve);
    const bad = [];
    for (const [field, value] of fields) {
      for (const n of figures(value, units[field]).map(resolve)) {
        if (have.some(h => sameFigure(h, n))) continue;
        const valuePresent = figures(scope.block, '', {keepUnitless: true}).some(h => h.value === n.value);
        if (n.unit.startsWith('money:') && !sourceHasCurrency && valuePresent) {
          // The figure is there but the source states no currency anywhere: this is the boundary,
          // not a lie. Recorded as undecidable so no case is judged on a currency it never declared.
          undecided.push({id: record.id, field, figure: n.unit + ':' + n.value, why: 'source-states-no-currency'});
          continue;
        }
        bad.push({kind: 'not-in-source', field, figure: n.unit + ':' + n.value, text: String(value).slice(0, 160)});
      }
    }
    if (bad.length) violations.push({id: record.id, label: record.label ?? null, figures: bad});
    else if (!undecided.some(u => u.id === record.id)) judged++;
  }
  return {ok: violations.length === 0, judged, skipped: skipped.length, skipReasons: skipped, violations, undecided, sourceHasCurrency, documentCurrency: docCurrency};
}

/**
 * Per-field figure-set equality, BOTH directions, with direction qualifiers inside the signature.
 *
 * `check()` above asks one question per record: is every figure the record shows present in the
 * source scope? That is containment, so a clause the record LOST is invisible to it (measured:
 * dropping the upper bound of `£6 to £42`, or deleting `at least`, both stayed green). This asks
 * the equality question instead, per field: the figures the record states for a field must be
 * exactly the figures the source states for that field, no more and no less.
 *
 * Signature is (unit, value, role). Role comes from `directedFigures`, so `at least 5 days` and
 * `5 days` are different facts. Order, wording, clause splitting and a rewritten currency symbol
 * remain free: none of them changes what the reader is told the number means.
 *
 * An empty expected set is NOT compared. A field the source states no figures for carries no
 * obligation, and treating it as `must be empty` would turn this into a rule about prose.
 * @returns {{ok:boolean, compared:number, unequal:object[]}}
 */
export function fieldSetEquality(fields, declaredUnit = '') {
  const sigOf = (text, unit) => new Set(directedFigures(text, unit).map(f => f.unit + ':' + f.value + (f.role ? '[' + f.role + ']' : '')));
  const unequal = [];
  let compared = 0;
  for (const {field, record, source, unit} of fields) {
    const want = sigOf(source, unit ?? declaredUnit);
    if (!want.size) continue;
    compared++;
    const have = sigOf(record, unit ?? declaredUnit);
    const missing = [...want].filter(s => !have.has(s));
    const extra = [...have].filter(s => !want.has(s));
    if (missing.length || extra.length) unequal.push({field, missing, extra});
  }
  return {ok: unequal.length === 0, compared, unequal};
}

/** Figure set of one source text, for the gate's per-record ownership assertions. */
export function figuresOf(text, declaredUnit = '', docCurrency = null) {
  return figures(text, declaredUnit).map(f => (f.currency || f.unit !== 'money' ? f : {...f, unit: docCurrency ? 'money:' + docCurrency : 'money', currency: docCurrency}));
}
