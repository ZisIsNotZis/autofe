"""Extract the visible guide sections and their destinations from the frozen Stripe payments DOM."""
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
base = capture['content']['url']
page = next(v['document'] for v in capture['views'] if v['width'] == 1440)
raw = (BENCHMARK / reference.parent / page['artifact']).read_bytes()
assert hashlib.sha256(raw).hexdigest() == page['sha256']
tree = Tree()
tree.feed(raw.decode('utf-8'))

articles = list(tree.root.descendants('article'))
assert len(articles) == 1
block = [c for c in articles[0].children if hasattr(c, 'tag')][2]
children = [c for c in block.children if hasattr(c, 'tag')]

def by_class(node, name):
    return [c for c in node.children if hasattr(c, 'tag') and name in str(c.attrs.get('class', '')).split()]

headings = [c for c in children if c.tag == 'h2']
assert [h.text() for h in headings] == ['支付选项', '支付方式', '支付之外', '平台和市场', '更多指南']
assert [h.attrs.get('id') for h in headings] == ['payment-options', 'add-payment-methods', 'beyond-payments', 'platforms-marketplaces', 'more-guides']

# 标签组只展开一个面板，另外四个面板不在冻结 DOM 里。
tabs = children[2]
assert 'TabGroup' in str(tabs.attrs.get('class', '')).split()
buttons = list(tabs.descendants('button'))
assert [b.text() for b in buttons] == ['最热门', '在线', '线下', '订阅', '开账单']
assert [b.attrs.get('aria-selected') for b in buttons] == ['true', 'false', 'false', 'false', 'false']
showing = [s for s in tabs.descendants('span') if 'Page--is-showing' in str(s.attrs.get('class', '')).split()]
assert len(showing) == 1
assert len(list(showing[0].descendants('a'))) == 2
assert [len(list(t.descendants('a'))) for t in tabs.descendants('div')
        if 'ContentTab' in str(t.attrs.get('class', '')).split()] == [0, 0, 0, 0, 0]

def cards(container):
    out = []
    for link in container.descendants('a'):
        title = link.attrs.get('title')
        if title is None:
            continue
        body = next((s for s in link.descendants('span')
                     if 'Card-body' in str(s.attrs.get('class', '')).split()), None)
        badge = next((d for d in link.descendants('div')
                      if 'Card-badge' in str(d.attrs.get('class', '')).split()), None)
        assert body is not None, title
        out.append({'label': title, 'description': body.text(),
                    'codeFree': bool(badge and badge.text() == '无需代码'),
                    'href': urljoin(base, link.attrs['href'])})
    return out

sections = []
for index in (4, 6, 8):
    group = children[index]
    assert 'CardGroup' in str(group.attrs.get('class', '')).split()
    heading = children[index - 1]
    assert heading.tag == 'h2' and heading.attrs.get('id')
    claims = cards(group)
    assert claims, index
    label = heading.text()
    sections.append({'id': heading.attrs['id'], 'label': label, 'cards': claims,
                     'section': label, 'path': label})

more = children[10]
assert 'PaymentsMoreGuides' in str(more.attrs.get('class', '')).split()
more_groups = []
for category in more.descendants('div'):
    if 'PaymentsMoreGuides-category' not in str(category.attrs.get('class', '')).split():
        continue
    tagged = [c for c in category.children if hasattr(c, 'tag')][:2]
    title, listing = tagged[0], tagged[1]
    assert title.tag == 'span' and listing.tag == 'ul'
    more_label = title.text()
    more_groups.append({'id': 'more-guides-%d' % (len(more_groups) + 1), 'label': more_label,
                        'section': '更多指南', 'parent': '更多指南',
                        'path': '更多指南 / ' + more_label, 'cards': [
        {'label': a.text(), 'description': None, 'codeFree': False,
         'href': urljoin(base, a.attrs['href'])}
        for a in listing.descendants('a')]})
assert [g['label'] for g in more_groups] == ['支付界面', '管理支付', '支付方式', 'API 基础知识', '开始开发']
assert [len(g['cards']) for g in more_groups] == [4, 3, 4, 4, 4]

panel_label = headings[0].text()
panel = {'id': 'payment-options', 'label': panel_label, 'cards': cards(tabs),
         'section': panel_label, 'path': panel_label}
assert len(panel['cards']) == 2
groups = [panel, *sections, *more_groups]
assert sum(len(g['cards']) for g in groups) == 29

# 路径 slug 不足以当 id（payments/payment-methods/... 会串成整条），改用显式路径表。
IDENTITIES = [
    ('/checkout/quickstart', 'checkout-quickstart'),
    ('/billing/quickstart', 'billing-quickstart'),
    ('/payments/payment-methods/overview', 'payment-methods-overview'),
    ('/payments/payment-methods/dynamic-payment-methods', 'dynamic-payment-methods'),
    ('/payments/link', 'link'),
    ('/atlas', 'atlas'),
    ('/financial-connections', 'financial-connections'),
    ('/connect/saas', 'connect-saas'),
    ('/connect/marketplace', 'connect-marketplace'),
    ('/global-payouts', 'global-payouts'),
    ('/payment-links', 'payment-links'),
    ('/payments/checkout', 'payments-checkout'),
    ('/payments/elements', 'payments-elements'),
    ('/payments/mobile', 'payments-mobile'),
    ('/payments/more-payment-scenarios', 'custom-flow'),
    ('/disputes', 'disputes'),
    ('/payments/3d-secure', 'three-d-secure'),
    ('/payments/cards', 'cards'),
    ('/payments/bank-debits', 'bank-debits'),
    ('/payments/bank-redirects', 'bank-redirects'),
    ('/payments/wallets', 'wallets'),
    ('/payments-api/tour', 'api-tour'),
    ('/payments/payment-intents', 'payment-intents'),
    ('/payments/setup-intents', 'setup-intents'),
    ('/payments/payment-methods', 'payment-methods'),
    ('/get-started/development-environment', 'development-environment'),
    ('/get-started/api-request', 'api-request'),
    ('/get-started/test-developer-integration', 'build-and-test'),
    ('/agents', 'build-with-ai'),
]
assert len({i for _, i in IDENTITIES}) == 29

def identity(href):
    path = href.split('://', 1)[1].split('/', 1)[1].rstrip('/')
    hits = [name for path_suffix, name in IDENTITIES if path == path_suffix.lstrip('/')]
    assert len(hits) == 1, (href, hits)
    return hits[0]

guides = []
for group in groups:
    for card in group['cards']:
        slug = identity(card['href'])
        assert slug not in {g['id'] for g in guides}, slug
        guides.append({'id': slug, 'label': card['label'], 'group': group['label'],
                       'description': card['description'], 'href': card['href'],
                       'codeFree': card['codeFree']})
assert len(guides) == 29
assert {g['id'] for g in guides} == {i for _, i in IDENTITIES}, 'unused identity'
code_free = sorted(g['id'] for g in guides if g['codeFree'])
assert code_free == ['dynamic-payment-methods', 'global-payouts']
assert len({g['href'] for g in guides}) == 29
for guide in guides:
    if guide['id'] == 'payment-links':
        assert guide['href'].endswith('/payment-links') and guide['group'] == '支付界面'
for guide in guides:
    if guide['id'] in ('dynamic-payment-methods', 'global-payouts'):
        assert guide['href'].endswith('/' + guide['id'])
report = {'sourceDocumentSHA256': page['sha256'], 'url': base, 'title': '付款 | Stripe 文档',
          'sourceTitle': capture['content']['title'],
          'groups': [{'id': g['id'], 'label': g['label'],
                      **{k: g[k] for k in ('section', 'parent', 'path') if k in g},
                      'guides': [{'label': c['label'], 'href': c['href']} for c in g['cards']]}
                     for g in groups],
          'guides': guides, 'codeFreeCount': len(code_free),
          'hiddenTabs': [b.text() for b in buttons[1:]],
          'scope': definition['source']['scope']}
(ROOT / 'source-oracle.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'guides': len(guides), 'groups': len(groups), 'codeFree': code_free,
                  'groupSizes': [len(g['cards']) for g in groups]}, ensure_ascii=False))
