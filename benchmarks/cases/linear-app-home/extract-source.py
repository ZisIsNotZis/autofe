"""Read the frozen DOM independently of the new business model."""
import sys
from pathlib import Path
import hashlib
import json
import re
from datetime import datetime
from urllib.parse import urljoin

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
sections = []
for section in tree.root.descendants('section'):
    heading = next(section.descendants('h2'), None)
    if heading:
        features = [re.sub(r'\s*\+\s*$', '', button.text()) for button in section.descendants('button') if button.text().endswith('+')]
        sections.append({'heading': heading.text(), 'text': section.text(), 'features': features, 'links': [{'text': a.text(), 'href': a.attrs.get('href')} for a in section.descendants('a') if a.attrs.get('href')]})
footer = next(tree.root.descendants('footer'), None)
groups = []
if footer:
    for heading in footer.descendants('h3'):
        group = heading.parent
        groups.append({'label': heading.text(), 'links': [{'label': a.text(), 'href': a.attrs.get('href')} for a in group.descendants('a') if a.attrs.get('href')]})
releases, quotes = {}, {}
for anchor in tree.root.descendants('a'):
    href = anchor.attrs.get('href', '')
    spans = [n.text() for n in anchor.descendants('span') if n.text()]
    if href.startswith('/changelog/20'):
        assert len(spans) == 3, 'Inspect changed release markup before adapting'
        title, summary, date_text = spans
        releases[href] = {'title': title, 'summary': summary, 'date': datetime.strptime(date_text, '%b %d, %Y').date().isoformat(), 'url': urljoin(capture['content']['url'], href)}
    if href.startswith('/customers/'):
        # Testimonials ship in two carriers: desktop cards quote with <p>, the mobile
        # carousel replays them with <blockquote>. Collect both and merge by author so a
        # carousel repeat never counts as a second, independent testimonial.
        paragraphs = [n.text() for n in anchor.descendants('p') if n.text()]
        blockquotes = [n.text() for n in anchor.descendants('blockquote') if n.text()]
        assert len(paragraphs) + len(blockquotes) == 1, 'Inspect changed testimonial markup'
        assert len(spans) == 2, 'Inspect changed testimonial markup'
        quote_text = (paragraphs or blockquotes)[0]
        author, affiliation = spans
        carrier = 'p' if paragraphs else 'blockquote'
        record = quotes.get(author)
        if record is None:
            quotes[author] = {'quote': quote_text, 'author': author, 'affiliation': affiliation, 'url': urljoin(capture['content']['url'], href), 'carriers': [carrier]}
        else:
            assert record['quote'] == quote_text, 'Same author with two different quotes; inspect'
            assert record['url'] == urljoin(capture['content']['url'], href), 'Same author on two destinations; inspect'
            if carrier not in record['carriers']:
                record['carriers'].append(carrier)
            # Prefer the affiliation that keeps the role ("Head of Engineering, Ramp") over a bare company.
            if len(affiliation) > len(record['affiliation']):
                record['affiliation'] = affiliation

def _cls(node):
    return (node.attrs.get('class') or '').split()

# Product principles ship in two carriers. The desktop benefit block announces itself with a
# "Fig 0.x" caption; the mobile carousel replays the same headline/text without it. Merge by
# headline so a carousel repeat never counts as a second principle.
principles, by_headline = [], {}
def _record(fig, headline, text, carrier):
    existing = by_headline.get(headline)
    if existing is None:
        record = {'fig': fig, 'headline': headline, 'text': text, 'carriers': [carrier]}
        by_headline[headline] = record
        principles.append(record)
    else:
        assert existing['text'] == text, 'Same principle headline with two texts; inspect'
        if existing['fig'] is None:
            existing['fig'] = fig
        if carrier not in existing['carriers']:
            existing['carriers'].append(carrier)
for node in tree.root.descendants('div'):
    classes = _cls(node)
    if 'GJ9TEa_benefit' in classes:
        caption = next((s.text() for s in node.descendants('span') if re.fullmatch(r'Fig 0\.\d+', s.text() or '')), None)
        headline = next((s.text() for s in node.descendants('span') if 'gPncVY' in _cls(s) and s.text()), None)
        body = next((p.text() for p in node.descendants('p') if 'kFzTUE' in _cls(p) and p.text()), None)
        assert caption and headline and body, 'Inspect changed benefit markup'
        _record(caption, headline, body, 'desktop-benefit')
    if 'GJ9TEa_carouselCard' in classes:
        headline = next((s.text() for s in node.descendants('span') if 'gPncVY' in _cls(s) and s.text()), None)
        body = next((p.text() for p in node.descendants('p') if p.text()), None)
        assert headline and body, 'Inspect changed carousel markup'
        _record(None, headline, body, 'mobile-carousel')
assert len(principles) == 3, 'Expected 3 product principles, got %d' % len(principles)
assert all('desktop-benefit' in p['carriers'] and 'mobile-carousel' in p['carriers'] for p in principles), 'A principle is missing one carrier'

# Prefooter branding: an audience-gated call to action, not a generic action.
branding = None
for section in tree.root.descendants('section'):
    if 'homepageprefooter' in (section.attrs.get('class') or '').lower():
        headline = next((h.text() for h in section.descendants('h2') if h.text()), None)
        links = [{'label': a.text(), 'href': a.attrs.get('href'),
                  'hideWhen': a.attrs.get('data-hide'), 'showWhen': a.attrs.get('data-show')}
                 for a in section.descendants('a') if a.attrs.get('href')]
        assert headline, 'Inspect changed prefooter markup'
        branding = {'headline': headline, 'links': links}
assert branding is not None, 'Prefooter branding section not found'

report = {'sourceDocumentSHA256': document['sha256'], 'scope': 'Source DOM group ownership. Does not judge the new model or its layout.', 'sections': sections, 'resourceGroups': groups, 'releaseRecords': list(releases.values()), 'customerQuotes': list(quotes.values()), 'productPrinciples': principles, 'branding': branding}
(ROOT / 'source-oracle.json').write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'ok': True, 'sections': len(sections), 'resourceGroups': len(groups), 'releases': len(releases), 'quotes': len(quotes), 'principles': len(principles), 'brandingLinks': len(branding['links'])}))
