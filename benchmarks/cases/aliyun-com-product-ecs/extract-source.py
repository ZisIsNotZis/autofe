"""Extract the ECS offer cards and public handoffs from the frozen desktop DOM."""
import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.parse import urljoin

ROOT = Path(__file__).resolve().parent
BENCHMARK = ROOT.parent.parent
sys.path.insert(0, str(BENCHMARK))
from source_dom import Tree

definition = json.loads((ROOT / 'case.json').read_text(encoding='utf-8'))
reference = Path(definition['source']['capture'])
capture = json.loads((BENCHMARK / reference).read_text(encoding='utf-8'))
page = next(v['document'] for v in capture['views'] if v['width'] == 1440)
raw = (BENCHMARK / reference.parent / page['artifact']).read_bytes()
assert hashlib.sha256(raw).hexdigest() == page['sha256']
tree = Tree()
tree.feed(raw.decode('utf-8'))

cards = []
for heading in tree.root.descendants('h4'):
    panel = heading.parent.parent.parent
    if not str(panel.attrs.get('class', '')).endswith('_goodsCardItem'):
        continue
    values = [p.attrs['title'] for p in panel.descendants('p') if p.attrs.get('title')]
    assert len(values) == 3
    spec, term, quantity = values
    sizes = re.fullmatch(r'(\d+)核(\d+)G', spec)
    assert sizes
    actions = [b.text() for b in panel.descendants('button')]
    addresses = [a.attrs['href'] for a in panel.descendants('a') if a.attrs.get('href')]
    assert actions == ['立即购买'] and not addresses
    cards.append({'id': re.match(r'[a-z0-9]+', heading.text())[0],
                  'label': heading.text(), 'spec': spec, 'term': term, 'quantity': int(quantity),
                  'cores': int(sizes[1]), 'memory': int(sizes[2]),
                  'purchaseLabel': actions[0], 'purchaseTarget': None})
assert [c['id'] for c in cards] == ['e', 'u2a', 'c9i', 'g9i', 'c9a', 'c9ae']

hrefs = {}
for link in tree.root.descendants('a'):
    label = link.text()
    if label in {'选型与定价', '入门与试用', '免费试用'} and link.attrs.get('href'):
        hrefs.setdefault(label, urljoin(capture['content']['url'], link.attrs['href']))
assert len(hrefs) == 3

headlines = ('高稳定性', '极致性能', '安全可靠', '高性价比')
benefits = {}
for heading in tree.root.descendants('h3'):
    if heading.text() in headlines and heading.text() not in benefits:
        full = heading.parent.text()
        benefits[heading.text()] = full.removeprefix(heading.text()).strip()
assert set(benefits) == set(headlines) and all(benefits.values())

report = {'sourceDocumentSHA256': page['sha256'], 'url': capture['content']['url'],
          'title': '云服务器 ECS', 'cards': cards, 'handoffs': hrefs, 'benefits': benefits,
          'scope': definition['source']['scope']}
(ROOT / 'source-oracle.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'cards': len(cards), 'handoffs': len(hrefs), 'benefits': len(benefits)}, ensure_ascii=False))
