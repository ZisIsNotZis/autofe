"""Extract learning content and image ownership from the frozen public article."""
from pathlib import Path
from urllib.parse import urljoin
import hashlib
import json
import sys
import re

ROOT = Path(__file__).resolve().parent
BENCHMARK = ROOT.parent.parent
sys.path.insert(0, str(BENCHMARK))
from source_dom import Node, Tree

case = json.loads((ROOT / 'case.json').read_text(encoding='utf8'))
capture = json.loads((BENCHMARK / case['source']['capture']).read_text(encoding='utf8'))
document = next(v['document'] for v in capture['views'] if v['width'] == 1440)
raw = (BENCHMARK / Path(case['source']['capture']).parent / document['artifact']).read_bytes()
assert hashlib.sha256(raw).hexdigest() == document['sha256']
tree = Tree(); tree.feed(raw.decode('utf8'))
article = next(tree.root.descendants('article'))
headings = list(article.descendants('h2'))
assert len(headings) == 2 and headings[0].parent is headings[1].parent
body = headings[0].parent
blocks = [n for n in body.children if isinstance(n, Node)]
sections, intro = [], []
for index, block in enumerate(blocks):
    if block.tag == 'h2': sections.append({'heading':block.text(), 'paragraphs':[], 'images':[]})
    images = ([block] if block.tag == 'img' else []) + list(block.descendants('img'))
    for image in images:
        url = image.attrs.get('src', '')
        if '/article/' not in url: continue
        assert sections, 'A method image needs its source method'
        caption = next((n.text() for n in blocks[index+1:] if n.text()), '')
        assert caption
        sections[-1]['images'].append({'url':urljoin(capture['content']['url'],url), 'caption':caption, 'blockIndex':index})
    if block.text():
        (sections[-1]['paragraphs'] if sections else intro).append(block.text())
assert [len(s['images']) for s in sections] == [2,2]
assert all('语法' in s['images'][0]['caption'] and ('效果' in s['images'][1]['caption'] or '显示指定' in s['images'][1]['caption']) for s in sections)
author = next(a for a in article.descendants('a') if '/u/' in a.attrs.get('href','') and a.text())
date = re.search(r'(\d{4})年(\d{2})月(\d{2})日', capture['content']['text'])
assert date
report = {'sourceDocumentSHA256':document['sha256'], 'title':next(article.descendants('h1')).text(),
          'author':{'name':author.text(), 'url':urljoin(capture['content']['url'],author.attrs['href'])},
          'publishedDate':'-'.join(date.groups()), 'intro':intro, 'methods':sections,
          'links':[{'label':a.text(), 'target':urljoin(capture['content']['url'],a.attrs['href'])} for a in body.descendants('a') if a.attrs.get('href')],
          'scope':'Frozen source content and ownership; no claim that an image has been visually inspected or that a tool was installed.'}
(ROOT / 'source-oracle.json').write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'ok':True, 'methods':len(sections), 'images':sum(len(s['images']) for s in sections), 'publishedDate':report['publishedDate']}))
