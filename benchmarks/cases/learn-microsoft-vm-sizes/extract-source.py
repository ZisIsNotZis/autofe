"""Extract the frozen VM sizes overview page independently of the curated reference model.

Scope: the three-step Type/Series/Size table, the name-structure breakdown tabs with
their footnotes, and the seven per-type family tables.
"""
from pathlib import Path
from urllib.parse import urljoin
import hashlib
import json
import sys

ROOT = Path(__file__).resolve().parent
BENCHMARK = ROOT.parent.parent
sys.path.insert(0, str(BENCHMARK))
from source_dom import Tree, Node

definition = json.loads((ROOT / 'case.json').read_text(encoding='utf8'))
capture = json.loads((BENCHMARK / definition['source']['capture']).read_text(encoding='utf8'))
document = next(v['document'] for v in capture['views'] if v['width'] == 1440)
raw = (BENCHMARK / Path(definition['source']['capture']).parent / document['artifact']).read_bytes()
assert hashlib.sha256(raw).hexdigest() == document['sha256']
tree = Tree()
tree.feed(raw.decode('utf8'))
main = next(tree.root.descendants('main'))
base = capture['content']['url']

def classes(node):
    return node.attrs.get('class', '').split() if isinstance(node, Node) else []

def segments(node):
    """Split a cell on <br>; each segment keeps the link target it sits inside."""
    out, current = [], []
    def flush(href):
        text = ' '.join(''.join(current).split())
        current.clear()
        if text:
            out.append({'label': text, 'target': href})
    def walk(n, href):
        if isinstance(n, str):
            current.append(n)
            return
        if n.tag == 'br':
            flush(href)
            return
        if is_hidden(n):
            return
        anchor = urljoin(base, n.attrs['href']) if n.tag == 'a' and n.attrs.get('href') else href
        for child in n.children:
            walk(child, anchor)
        if n.tag == 'a':
            flush(anchor)
    for child in node.children:
        walk(child, None)
    flush(None)
    return out

def is_hidden(node):
    return isinstance(node, Node) and node.attrs.get('aria-hidden') == 'true'

tables = {n.attrs['aria-label']: n for n in main.descendants('table') if n.attrs.get('aria-label', '').startswith('Table ')}
by_id = {n.attrs['id']: n for n in main.descendants() if n.attrs.get('id')}

def rows(table):
    body = next(table.descendants('tbody'))
    out = []
    for tr in [n for n in body.children if isinstance(n, Node) and n.tag == 'tr']:
        cells = [n for n in tr.children if isinstance(n, Node) and n.tag == 'td']
        if len(cells) == 3:
            out.append(cells)
    return out

# 1. Type / Series / Size three-step table.
step_table = next(n for n in main.descendants('table')
                  if n.attrs.get('aria-label') == 'VM size and series naming')
steps = [{'step': cells[0].text(), 'description': cells[1].text(), 'links': segments(cells[2])}
         for cells in rows(step_table)]
assert [s['step'] for s in steps] == ['Type', 'Series', 'Size']
assert len(steps[0]['links']) == 6 and steps[0]['links'][0]['label'] == 'General purpose'

# 2. Name structure breakdown tabs: prose, numbered footnotes, and the shared note.
def footnote_paragraph(node):
    """A paragraph that interleaves <sup>N</sup> markers with explanatory text."""
    footnotes, marker, buffer = [], None, []
    def flush():
        text = ' '.join(''.join(buffer).split())
        buffer.clear()
        if marker is not None and text:
            footnotes.append({'marker': marker, 'text': text})
    def walk(n):
        nonlocal marker
        if isinstance(n, str):
            buffer.append(n)
            return
        if n.tag == 'sup':
            flush()
            marker = n.text()
            return
        if n.tag == 'br':
            flush()
            return
        if is_hidden(n):
            return
        for child in n.children:
            walk(child)
    walk(node)
    flush()
    return footnotes

breakdown = {}
for panel_id in ('tabpanel_1_breakdownseries', 'tabpanel_1_breakdownsize'):
    panel = by_id[panel_id]
    entry = {'paragraphs': [], 'footnotes': [], 'note': None, 'links': []}
    for child in panel.children:
        if not isinstance(child, Node) or is_hidden(child):
            continue
        if child.tag == 'p':
            found = footnote_paragraph(child)
            if found:
                entry['footnotes'].extend(found)
            else:
                text = child.text()
                if text:
                    entry['paragraphs'].append(text)
        elif 'alert' in classes(child):
            entry['note'] = child.text()
    for a in panel.descendants('a'):
        if a.attrs.get('href') and a.text():
            link = {'label': a.text(), 'target': urljoin(base, a.attrs['href'])}
            if link not in entry['links']:
                entry['links'].append(link)
    breakdown[panel_id] = entry

assert len(breakdown['tabpanel_1_breakdownseries']['paragraphs']) == 1
assert len(breakdown['tabpanel_1_breakdownseries']['footnotes']) == 5
assert len(breakdown['tabpanel_1_breakdownsize']['footnotes']) == 6
assert breakdown['tabpanel_1_breakdownseries']['note'] == breakdown['tabpanel_1_breakdownsize']['note']
assert breakdown['tabpanel_1_breakdownsize']['note'].startswith('Note Not all sizes will have subfamilies')
assert all(e['links'] for e in breakdown.values())

# 3. Per-type family tables.
TYPE_IDS = ['general-purpose', 'compute-optimized', 'memory-optimized', 'storage-optimized',
            'gpu-accelerated', 'fpga-accelerated', 'high-performance-compute']
types = []
for index, type_id in enumerate(TYPE_IDS):
    heading = by_id[type_id]
    wrapper = heading.parent
    container = wrapper.parent
    siblings = [n for n in container.children if isinstance(n, Node)]
    intro = []
    for node in siblings[siblings.index(wrapper) + 1:]:
        if 'heading-wrapper' in classes(node) or node.tag in ('h2', 'h3'):
            break
        if 'tabGroup' in classes(node):
            break
        if node.tag == 'p' and node.text() and not node.text().startswith('List of'):
            intro.append(node.text())
    families = []
    for cells in rows(tables['Table %d' % (index + 2)]):
        family = segments(cells[0])
        families.append({
            'label': family[0]['label'] if family else cells[0].text(),
            'target': family[0]['target'] if family else None,
            'workloads': [item['label'] for item in segments(cells[1])],
            'series': [{'label': item['label'], 'target': item['target'],
                        'retiring': 'end-of-life-sizes-list' in (item['target'] or '')}
                       for item in segments(cells[2])],
        })
    types.append({'id': type_id, 'heading': heading.text(), 'intro': intro, 'families': families})

assert len(types) == 7
assert [t['id'] for t in types] == TYPE_IDS
assert types[0]['heading'] == 'General purpose'
assert all(t['intro'] for t in types)
import collections
print(json.dumps({'family_counts': {t['id']: len(t['families']) for t in types},
                  'series_total': sum(len(f['series']) for t in types for f in t['families'])}))
assert [len(t['families']) for t in types] == [4, 2, 5, 1, 4, 1, 3]
assert all(f['target'] for t in types for f in t['families'] if f['label'] != 'Other families')
assert sum(1 for t in types for f in t['families'] if f['target'] is None) == 1
assert any(s['retiring'] for t in types for f in t['families'] for s in f['series'])
series_total = sum(len(f['series']) for t in types for f in t['families'])
assert series_total == 100, series_total

report = {
    'sourceDocumentSHA256': document['sha256'],
    'url': capture['content']['url'],
    'title': next(main.descendants('h1')).text(),
    'steps': steps,
    'breakdown': breakdown,
    'types': types,
    'scope': 'Frozen 2026-11-13 snapshot of the overview page: the Type/Series/Size step table, '
             'the name-structure breakdown tabs, and the seven per-type family tables. '
             'Region availability, CLI sample output and portal flows are not the sizing task.',
}
(ROOT / 'source-oracle.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps({'ok': True, 'steps': len(steps), 'types': len(types),
                  'families': sum(len(t['families']) for t in types), 'series': series_total}))
