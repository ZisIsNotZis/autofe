"""Preserve source-owned offers and fee clauses before choosing their business model."""
from pathlib import Path
from urllib.parse import urljoin
import hashlib
import json
import sys

ROOT = Path(__file__).resolve().parent
BENCHMARK = ROOT.parent.parent
sys.path.insert(0, str(BENCHMARK))
from source_dom import Tree

case = json.loads((ROOT / 'case.json').read_text(encoding='utf8'))
capture = json.loads((BENCHMARK / case['source']['capture']).read_text(encoding='utf8'))
document = next(v['document'] for v in capture['views'] if v['width'] == 1440)
raw = (BENCHMARK / Path(case['source']['capture']).parent / document['artifact']).read_bytes()
assert hashlib.sha256(raw).hexdigest() == document['sha256']
tree = Tree(); tree.feed(raw.decode('utf8'))
has_class = lambda n, name: name in n.attrs.get('class', '').split()
find = lambda n, name: next((e for e in n.descendants() if has_class(e, name)), None)
links = lambda n: [{'label':a.text(), 'target':urljoin(capture['content']['url'], a.attrs['href']), 'kind':'continuation' if has_class(a, 'CtaButton') else 'reference'} for a in n.descendants('a') if a.attrs.get('href')]
offers = []
for node in tree.root.descendants('section'):
    if has_class(node, 'HeroCard'):
        title = next(node.descendants('h1'))
        copy = find(node, 'HeroCard__copy')
        actions = links(node)
        assert len(actions) == 1
        copy_text = copy.text()
        assert copy_text.startswith(title.text()+' ') and copy_text.endswith(' '+actions[0]['label'])
        description = copy_text[len(title.text())+1:-len(actions[0]['label'])-1]
        rate = next(node.descendants('h2'), None)
        basis = next(node.descendants('p'), None)
        offers.append({'label':title.text(), 'sourceText':node.text(), 'copy':copy_text,
                       'description':description, 'rate':rate.text() if rate else None,
                       'basis':basis.text() if basis else None,
                       'terms':[li.text() for li in node.descendants('li')], 'links':actions})
assert len(offers) == 2, 'Inspect changed offer ownership before adapting'
products = []
for card in tree.root.descendants():
    if not has_class(card, 'PricingProductCard'): continue
    header = find(card, 'PricingProductCardHeader')
    assert header is not None
    title = next(header.descendants('h1'))
    features = []
    for feature in card.descendants():
        if not has_class(feature, 'PricingProductFeature'): continue
        copy, prices = find(feature, 'PricingProductFeature__copy'), find(feature, 'PricingProductFeature__priceContainer')
        assert copy is not None and prices is not None
        group = feature.parent
        while group is not card and not has_class(group, 'PricingProductFeatureGroup'): group = group.parent
        context = find(group, 'PricingProductFeatureGroup__heading') if group is not card else None
        rows = []
        for price in prices.descendants():
            if has_class(price, 'PricingGridPrice'):
                amount = find(price, 'PricingGridPrice__amount')
                assert amount is not None
                label = find(price, 'PricingGridPrice__label')
                extras = []
                for subprice in price.descendants():
                    if has_class(subprice, 'PricingGridSubprice'):
                        extra_amount = find(subprice, 'Price')
                        condition = next(subprice.descendants('p'), None)
                        assert extra_amount is not None
                        condition_text = condition.text() if condition else subprice.text().replace(extra_amount.text(), '', 1).strip()
                        extras.append({'amount':extra_amount.text(), 'condition':condition_text})
                rows.append({'amount':amount.text(), 'basis':label.text() if label else None,
                             'additionalCharges':extras, 'sourceText':price.text()})
        features.append({'label':next(copy.descendants('h1')).text(), 'description':copy.text(),
                         'priceText':prices.text(), 'groupContext':context.text() if context else None,
                         'prices':rows, 'links':links(feature)})
    section = card.parent
    while section is not None and 'data-js-pricing-section' not in section.attrs: section = section.parent
    assert section is not None and section.attrs.get('id'), 'A product needs its actual source identity'
    copy = find(header, 'PricingProductCardHeader__copy')
    body = find(copy, 'Copy__body')
    assert body is not None
    products.append({'id':section.attrs['id'], 'label':title.text(), 'description':body.text(), 'sourceText':header.text(), 'features':features, 'links':links(header)})
assert len({p['id'] for p in products}) == len(products)
report = {'sourceDocumentSHA256':document['sha256'], 'url':capture['content']['url'],
          'documentLanguage':next(tree.root.descendants('html')).attrs.get('lang'),
          'scope':'Source DOM ownership, including potentially collapsed content. Not a visibility, business completeness or experience verdict.',
          'offers':offers, 'products':products}
(ROOT / 'source-oracle.json').write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'ok':True, 'offers':len(offers), 'products':len(products), 'featureGroups':sum(len(p['features']) for p in products), 'websitePassed':False}))
