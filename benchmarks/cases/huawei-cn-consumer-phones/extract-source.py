"""Source-owned catalog and comparison facts; no frontend layout directives."""
from pathlib import Path
from urllib.parse import urljoin, urlsplit
import hashlib
import json
import re
import sys

ROOT = Path(__file__).resolve().parent
BENCHMARK = ROOT.parent.parent
sys.path.insert(0, str(BENCHMARK))
from source_dom import Tree, Node

definition = json.loads((ROOT/'case.json').read_text(encoding='utf8'))
capture = json.loads((BENCHMARK/definition['source']['capture']).read_text(encoding='utf8'))
document = next(v['document'] for v in capture['views'] if v['width'] == 1440)
raw = (BENCHMARK/Path(definition['source']['capture']).parent/document['artifact']).read_bytes()
assert hashlib.sha256(raw).hexdigest() == document['sha256']
tree = Tree(); tree.feed(raw.decode('utf8'))
def has(node, token): return token in node.attrs.get('class','').split()
def find(node, token): return next(n for n in node.descendants() if has(n,token))
def text(node): return re.sub('[\u2060\u200b\ufeff]', '', node.text())
def identity(target):
    value = urlsplit(target).path.rstrip('/').split('/')[-1]
    assert re.fullmatch('[a-zA-Z0-9-]+',value)
    return value
def product(node):
    title = find(node,'product-title')
    target = urljoin(capture['content']['url'],title.attrs['href'])
    prices = [n for n in node.descendants() if has(n,'price-origin') or has(n,'compare-price-origin')]
    assert len(prices) <= 1
    quotation = text(prices[0]) if prices else None
    if quotation:
        match = re.fullmatch(r'￥([\d,]+) 起',quotation)
        assert match, quotation
        price = int(match[1].replace(',',''))
    else: price = None
    links = [{'label':text(n),'target':urljoin(capture['content']['url'],n.attrs['href']),
              'publishedBuyPath':n.attrs.get('data-ecbuylink')}
             for n in node.descendants('a') if n.text() and has(n,'v5-btn')]
    image = next(node.descendants('img'))
    return {'id':identity(target),'name':text(title),'target':target,'price':price,'quotation':quotation,
            'image':urljoin(capture['content']['url'],image.attrs.get('data-src') or image.attrs['src']),
            'links':links}

catalog = []
for group in [n for n in tree.root.descendants() if has(n,'group-container')]:
    lists = [n for n in group.descendants() if has(n,'product-list')]
    if not lists: continue
    assert len(lists) == 1
    headings = [n for n in group.children if isinstance(n,Node) and not has(n,'group-content')]
    assert headings
    series = text(headings[0])
    cards = [n for n in lists[0].descendants() if has(n,'product-wrap')]
    for card in cards: catalog.append({**product(card),'series':series})
assert len(catalog) == 54 and len({p['id'] for p in catalog}) == 54

comparisons = []
for card in [n for n in tree.root.descendants() if has(n,'card-item-top')]:
    item = product(card)
    assert any(p['id']==item['id'] for p in catalog)
    bottom = find(card.parent,'card-item-bottom')
    specs = {}
    for row in [n for n in bottom.children if isinstance(n,Node)]:
        if not text(row): continue
        icon = next(row.descendants('img')).attrs['alt']
        assert icon not in specs
        specs[icon] = text(row)
    assert 'batterytopIcon' in specs and 'poweradaptertopIcon' in specs
    battery = re.fullmatch(r'(\d+) mAh（典型值）',specs['batterytopIcon'])
    assert battery
    charging = specs['poweradaptertopIcon']
    wired = re.search(r'(\d+) W 华为有线超级快充',charging)
    wireless = re.search(r'(\d+) W 华为无线超级快充',charging)
    assert wired and '最大支持' in charging
    item.update(specifications=specs,batteryTypicalMAh=int(battery[1]),wiredMaxW=int(wired[1]),
                wirelessMaxW=int(wireless[1]) if wireless else None)
    comparisons.append(item)
assert len(comparisons) == 5

source_text = capture['content']['text']
start = source_text.index('*各机型产品功能')
end = source_text.index('主页 手机',start)
qualifications = [line.strip() for line in source_text[start:end].splitlines() if line.strip()]
assert any('价格仅供参考' in line for line in qualifications)
report = {'sourceDocumentSHA256':document['sha256'],'url':capture['content']['url'],
          'catalog':catalog,'comparisons':comparisons,'qualifications':qualifications,
          'scope':'DOM ownership and visible source text are distinct evidence; scripted purchase targets are not inferred from labels.'}
(ROOT/'source-oracle.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
(ROOT/'asset-requests.json').write_text(json.dumps([{'id':p['id'],'label':p['name'],'url':p['image'],
    'referer':capture['content']['url'],'sourceDocumentSHA256':document['sha256']} for p in catalog],ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'ok':True,'catalog':len(catalog),'comparisons':len(comparisons)}))
