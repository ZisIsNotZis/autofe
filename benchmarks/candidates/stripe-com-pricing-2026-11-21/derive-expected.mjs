// Expected answer for the frozen stripe candidate, re-derived from the frozen source DOM by
// structure only. This file contains NO product name, NO fee figure and NO record id of its own:
// every row it returns is read out of source/dom-1440.html.
//
// The rule being judged, stated so it can fail: FOR EACH ROW, the set of figures the reader can see
// on that row must EQUAL the set of figures in the deepest frozen-source block that owns the row's
// own label and pricing. Equal in both directions:
//   - a figure on the row that the source does not state there -> red (an invented clause);
//   - a figure the source states there that the row lost      -> red (a dropped clause).
// The existing case gate compares one direction only (record -> source, by ownership), which is why
// "a source cap deleted from the record" stayed green there. That gap is recorded in
// docs/current-state.md; this candidate is the observation that closes it, and nothing else changes.
//
// Figures are compared as (unit, value) signatures, not as text: rewording, reordering, splitting a
// clause or swapping two figures that carry different units stays free, because none of that changes
// what the reader is told the number means.

// A deliberately small, structure-only HTML tree. Same shape as benchmarks/source_dom.py: no browser
// visibility oracle, no CSS, no layout. Enough to find "the block that owns this label".
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0'};
const decode = s => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return ENTITIES[e.toLowerCase()] ?? all;
});

export function parseTree(html) {
  const root = {tag: 'document', attrs: {}, children: [], parent: null};
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!(?:doctype|DOCTYPE)[^>]*>|<\/([a-zA-Z][-\w:]*)\s*>|<([a-zA-Z][-\w:]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let last = 0, m;
  const pushText = text => { if (text) stack[stack.length - 1].children.push(decode(text)); };
  while ((m = re.exec(html))) {
    pushText(html.slice(last, m.index));
    last = re.lastIndex;
    if (m[1]) { // close tag
      const tag = m[1].toLowerCase();
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; }
      continue;
    }
    if (!m[2]) continue; // comment / doctype
    const tag = m[2].toLowerCase(), attrs = {};
    const attrRe = /([^\s=/]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let a;
    while ((a = attrRe.exec(m[3] || ''))) {
      const name = a[1].toLowerCase();
      attrs[name] = decode(a[3] ?? a[4] ?? a[5] ?? '');
    }
    const node = {tag, attrs, children: [], parent: stack[stack.length - 1]};
    stack[stack.length - 1].children.push(node);
    if (!VOID.has(tag) && !m[4]) stack.push(node);
  }
  pushText(html.slice(last));
  return root;
}

export const hasClass = (node, name) => (node.attrs.class ?? '').split(/\s+/).includes(name);
export function* descendants(node) {
  for (const child of node.children) {
    if (typeof child === 'string') continue;
    yield child;
    yield* descendants(child);
  }
}
export const firstWithClass = (node, name) => {
  for (const d of descendants(node)) if (hasClass(d, name)) return d;
  return null;
};
export const firstOfTag = (node, tag) => {
  for (const d of descendants(node)) if (d.tag === tag) return d;
  return null;
};
// Visible text of a node. Mirrors source_dom.Node.text(): scripts, styles and aria-hidden subtrees
// contribute nothing, so a hidden duplicate cannot stand in for a stated fee.
export function textOf(node) {
  if (!node) return '';
  if (node.tag === 'script' || node.tag === 'style' || node.attrs['aria-hidden'] === 'true') return '';
  const parts = [];
  for (const child of node.children) parts.push(typeof child === 'string' ? child : textOf(child));
  // Concatenate then collapse, exactly like benchmarks/source_dom.py: inserting a separator here
  // would re-shape spaces around inline tags and make this extractor disagree with the recorded
  // model's text for reasons that have nothing to do with the figures under test.
  return parts.join('').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------------------------
// Figure signatures. One figure = its value plus the unit the text itself attaches to it
// (currency symbol/code, %, day, hour). A bare number keeps its own identity as `#<value>`: figures
// like `83(b)` or `3DS` are stated facts about the row, so losing one is a loss, not noise. Two
// figures with different units are different facts even at the same value, which is what makes a
// currency swap or a `%`->`US$` swap visible.
const FIGURE = /(US\$|USD|GBP|EUR|CNY|RMB|\$|\u20ac|\u00a3|\u00a5|\uffe5|\u5143|\u7f8e\u5143|\u82f1\u955c|\u6b27\u5143)\s*(-?\d+(?:[.,]\d+)?)\s*(%|\uff05|working\s+days?|days?|hours?|\u5de5\u4f5c\u65e5|\u5929|\u5c0f\u65f6)?|(-?\d+(?:[.,]\d+)?)\s*(%|\uff05|working\s+days?|days?|hours?|\u5de5\u4f5c\u65e5|\u5929|\u5c0f\u65f6)/gi;
export function figureSignatures(text) {
  const s = String(text ?? '').normalize('NFKC');
  const out = new Set();
  const re = new RegExp(FIGURE.source, 'gi');
  let m;
  while ((m = re.exec(s))) {
    if (m[1] !== undefined) {
      const unit = m[1].replace(/\s+/g, '');
      out.add(`${unit}:${String(m[2]).replace(/,/g, '')}${m[3] ? '/' + m[3].replace(/\s+/g, '').toLowerCase() : ''}`);
    } else {
      out.add(`#:${String(m[4]).replace(/,/g, '')}/${m[5].replace(/\s+/g, '').toLowerCase()}`);
    }
  }
  return out;
}

// Every fee row in the frozen source, with the text that owns it. Structure only: a row is a
// `PricingProductFeature`; its owning product is the nearest `data-js-pricing-section` ancestor of
// the card (an id the source itself carries), and its label is the first h1 inside its copy block.
export function sourceRows(html) {
  const tree = parseTree(html);
  const rows = [];
  for (const card of descendants(tree)) {
    if (!hasClass(card, 'PricingProductCard')) continue;
    const header = firstWithClass(card, 'PricingProductCardHeader');
    if (!header) throw Error('a pricing card has no header; the extractor or the file is wrong');
    const titleNode = firstOfTag(header, 'h1');
    if (!titleNode) throw Error('a pricing card header has no title');
    const productTitle = textOf(titleNode);
    let section = card.parent;
    while (section && !('data-js-pricing-section' in section.attrs)) section = section.parent;
    if (!section || !section.attrs.id) throw Error('a pricing card sits outside any source-identified pricing section');
    const productId = section.attrs.id;
    for (const feature of descendants(card)) {
      if (!hasClass(feature, 'PricingProductFeature')) continue;
      const copy = firstWithClass(feature, 'PricingProductFeature__copy');
      const prices = firstWithClass(feature, 'PricingProductFeature__priceContainer');
      const labelNode = copy ? firstOfTag(copy, 'h1') : null;
      if (!copy || !prices || !labelNode) throw Error(`incomplete fee row under ${productId}: the extractor or the file is wrong`);
      const scope = firstWithClass(copy, 'Copy__body');
      let group = feature.parent, context = null;
      while (group && group !== card) {
        if (hasClass(group, 'PricingProductFeatureGroup')) { context = firstWithClass(group, 'PricingProductFeatureGroup__heading'); break; }
        group = group.parent;
      }
      rows.push({
        productId,
        productTitle,
        label: textOf(labelNode),
        scope: textOf(scope),
        price: textOf(prices),
        groupContext: textOf(context),
      });
    }
  }
  if (!rows.length) throw Error('the frozen source DOM yielded no fee rows; the extractor or the file is wrong');
  const keys = rows.map(row => row.productTitle + '\u0000' + row.label);
  const dup = keys.filter((key, i) => keys.indexOf(key) !== i);
  if (dup.length) throw Error('ambiguous row identity in the frozen source, two rows share product+label: ' + [...new Set(dup)].map(k => k.replace('\u0000', ' / ')).join(', '));
  return rows;
}

// The figures the source states for one row. Group context is included because the source shows it
// as part of that row's own pricing block (measured: it adds no figure today, so this is a no-op on
// the current data, kept so a later re-freeze with a figure in a group heading is still judged).
export function expectedFor(row) {
  const text = [row.scope, row.price, row.groupContext].filter(Boolean).join('\n');
  return [...figureSignatures(text)].sort();
}

export const COLUMNS = {
  task: 'find-product-fees',
  productField: 'product',
  recordSelector: '[data-record]',
  productLabel: '[data-property=product] [data-reference-label]',
  pricing: '[data-property=pricing]',
};
