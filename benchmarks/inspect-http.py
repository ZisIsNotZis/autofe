"""Inspect raw HTTP availability without pretending to execute source JavaScript."""
from html.parser import HTMLParser
from pathlib import Path
from collections import Counter
import argparse
import hashlib
import json

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('index', help='Exact index path relative to benchmarks')
args = parser.parse_args()
index_path = (ROOT / args.index).resolve()
if not index_path.is_relative_to(ROOT / 'captures' / 'http'):
    raise ValueError('Expected a captured HTTP index')
index = json.loads(index_path.read_text(encoding='utf8'))

class Inspect(HTMLParser):
    skip = {'script', 'style', 'svg', 'noscript', 'template'}
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.hidden = []
        self.title = []
        self.headings = []
        self.current = None
        self.in_title = False
        self.visible = []
        self.counts = Counter()
    def handle_starttag(self, tag, attrs):
        if tag in self.skip: self.hidden.append(tag)
        if self.hidden: return
        self.counts[tag] += 1
        if tag == 'title': self.in_title = True
        if tag in ('h1','h2','h3'): self.current = {'level':tag, 'parts':[]}
    def handle_endtag(self, tag):
        if self.hidden:
            if tag == self.hidden[-1]: self.hidden.pop()
            return
        if tag == 'title': self.in_title = False
        if self.current and tag == self.current['level']:
            self.headings.append({'level':tag, 'text':' '.join(' '.join(self.current['parts']).split())})
            self.current = None
    def handle_data(self, text):
        if self.hidden: return
        if self.in_title: self.title.append(text)
        else: self.visible.append(text)
        if self.current: self.current['parts'].append(text)

rows = []
for entry in index['entries']:
    report_file = ROOT / entry['evidence']
    evidence = json.loads(report_file.read_text(encoding='utf8'))
    row = dict(entry)
    if 'artifact' in evidence:
        body = (report_file.parent / evidence['artifact']).read_bytes()
        if hashlib.sha256(body).hexdigest() != evidence['sha256']:
            raise ValueError('Changed source bytes: '+entry['id'])
        page = Inspect(); page.feed(body.decode('utf8', errors='replace'))
        text = ' '.join(' '.join(page.visible).split())
        row.update(title=' '.join(page.title).strip(), headings=page.headings,
                   rawVisibleCharacters=len(text), rawCounts={tag:page.counts[tag] for tag in ('a','button','form','img','video','table')})
        row['inspection'] = 'sparse-http-needs-browser' if len(text) < 500 else 'http-content-needs-browser-and-ownership-audit'
        if any(word in row['title'].lower() for word in ('captcha','access denied','just a moment','security verification')):
            row['inspection'] = 'possible-challenge-needs-browser'
    else:
        row['inspection'] = 'transport-needs-alternative-source-path'
    rows.append(row)
result = {'sourceIndex':args.index, 'websitePassed':False,
          'scope':'Raw HTML inspection only. Counts are diagnostic, not completeness or experience scores.',
          'counts':dict(Counter(r['inspection'] for r in rows)), 'entries':rows}
destination = ROOT / 'http-source-status.json'
destination.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'ok':True, 'count':len(rows), 'counts':result['counts'], 'websitePassed':False}))
