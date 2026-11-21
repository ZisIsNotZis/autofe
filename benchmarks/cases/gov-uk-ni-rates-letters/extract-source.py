"""Extract the frozen GOV.UK National Insurance contribution-rate page from its DOM only.

Scope: the employee and employer rate tables with their three weekly/monthly thresholds, the
worked example, the Class 1A/1B paragraphs, and the category-letter explanations that exist in
this page's structured data (FAQPage) but not in its visible body.
"""
from pathlib import Path
from urllib.parse import urljoin
import hashlib
import json
import re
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


def clean(text):
    return ' '.join(text.replace('\xa0', ' ').split())


def is_hidden(node):
    return isinstance(node, Node) and node.attrs.get('aria-hidden') == 'true'


def classes(node):
    return node.attrs.get('class', '').split() if isinstance(node, Node) else []


def links_in(node):
    out = []
    for a in node.descendants('a'):
        text = clean(a.text())
        href = a.attrs.get('href')
        if href and text:
            entry = {'label': text, 'target': urljoin(base, href)}
            if entry not in out:
                out.append(entry)
    return out


def table_rows(table):
    """Rows keep the row header and its three value cells; the threshold labels stay verbatim."""
    head = next(table.descendants('thead'))
    header_row = next(n for n in head.children if isinstance(n, Node) and n.tag == 'tr')
    headers = [clean(th.text()) for th in header_row.children
               if isinstance(th, Node) and th.tag == 'th']
    body = next(table.descendants('tbody'))
    rows = []
    for tr in [n for n in body.children if isinstance(n, Node) and n.tag == 'tr']:
        label = [n for n in tr.children if isinstance(n, Node) and n.tag == 'th']
        cells = [n for n in tr.children if isinstance(n, Node) and n.tag == 'td']
        assert len(label) == 1 and len(cells) == 3, tr.text()
        rows.append({'letter': clean(label[0].text()),
                     'values': [clean(td.text()) for td in cells]})
    return headers, rows


def threshold(label):
    """'£129 to £242 (£559 to £1,048 a month)' -> the weekly and monthly spans it states."""
    match = re.match(r'^(.*?)\s*\((.*?)\s*a month\)$', label)
    if match:
        return {'label': label, 'weekly': match.group(1).strip(), 'monthly': match.group(2).strip()}
    return {'label': label, 'weekly': label, 'monthly': None}


# 1. The two contribution-rate tables; the page has no aria-label on either.
tables = list(main.descendants('table'))
assert len(tables) == 2, len(tables)
employee_headers, employee_rows = table_rows(tables[0])
employer_headers, employer_rows = table_rows(tables[1])
assert employee_headers[0] == 'Category letter' == employer_headers[0]
assert employee_headers[1].startswith('£129 to £242')
assert employer_headers[1].startswith('£96 to £481')
assert len(employee_rows) == 16 == len(employer_rows)
assert [r['letter'] for r in employee_rows] == [r['letter'] for r in employer_rows]
letters = [r['letter'] for r in employee_rows]
assert letters == ['A', 'B', 'C', 'D', 'E', 'F', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'S', 'V', 'Z']


# 2. Tax year statements above each table, verbatim.
def paragraph_after(node):
    for sibling in node.parent.children[node.parent.children.index(node) + 1:]:
        if isinstance(sibling, Node) and sibling.tag == 'p':
            return clean(sibling.text())
    return None

heading = {n.attrs['id']: n for n in main.descendants() if isinstance(n, Node) and n.attrs.get('id')}
employee_intro = paragraph_after(heading['employee-national-insurance-rates'])
employer_intro = paragraph_after(heading['employer-national-insurance-rates'])
TAX_YEAR = 'from 6 April 2026 to 5 April 2027'
assert TAX_YEAR in employee_intro and TAX_YEAR in employer_intro
assert 'deduct from employees' in employee_intro
assert 'employers pay towards employees' in employer_intro

notes = [n for n in main.descendants('div') if n.attrs.get('role') == 'note']
assert len(notes) == 2, [n.text() for n in notes]
past_rates = next(n for n in notes if 'past employee National Insurance rates' in n.text())
calculators = next(n for n in notes if 'calculators and tables' in n.text())


# 3. The single worked example; it is an illustration, not a general calculator.
example = next(n for n in main.descendants('div') if 'example' in classes(n))
example_paragraphs = [clean(p.text()) for p in example.descendants('p')]
example_items = [clean(li.text()) for li in example.descendants('li')]
assert example_paragraphs[0].startswith('If you’re in category A and you earn £1,000 in a week')
assert len(example_items) == 3
assert example_paragraphs[-1].endswith('will be £58.66 for the week.'), example_paragraphs[-1]
assert '£58' in example_items[1] and '£0.66' in example_items[2]
assert example_items[0] == 'nothing on the first £242'


# 4. Class 1A and 1B live outside the weekly bands.
class_section = heading['class-1a-and-class-1b-rates']
class_paragraphs = []
for sibling in class_section.parent.children[class_section.parent.children.index(class_section) + 1:]:
    if isinstance(sibling, Node) and sibling.tag == 'p':
        class_paragraphs.append(clean(sibling.text()))
assert len(class_paragraphs) == 2
assert 'expenses and benefits is 15%' in class_paragraphs[0]
assert 'redundancy payments' in class_paragraphs[1]


# 5. Category-letter meanings: only in this page's FAQPage structured data.
def script_json(node):
    if node.tag != 'script' or node.attrs.get('type') != 'application/ld+json':
        return None
    body = ''.join(c for c in node.children if isinstance(c, str))
    try:
        return json.loads(body)
    except json.JSONDecodeError:
        return None

faq = [data for data in (script_json(n) for n in tree.root.descendants('script'))
       if data and data.get('@type') == 'FAQPage']
assert len(faq) == 1
question = next(q for q in faq[0]['mainEntity'] if q['name'] == 'Category letters')
assert question['url'].endswith('/category-letters')
answer = Tree()
answer.feed('<div>' + question['acceptedAnswer']['text'] + '</div>')
answer_root = next(answer.root.descendants('div'))

answer_tables = list(answer_root.descendants('table'))
assert len(answer_tables) == 3
zone_names = ['general', 'freeport', 'investment-zone']
groups = {}
for name, table in zip(zone_names, answer_tables):
    entries = []
    body = next(table.descendants('tbody'))
    for tr in [n for n in body.children if isinstance(n, Node) and n.tag == 'tr']:
        label = [n for n in tr.children if isinstance(n, Node) and n.tag == 'th']
        cells = [n for n in tr.children if isinstance(n, Node) and n.tag == 'td']
        assert len(label) == 1 and len(cells) == 1
        entries.append({'letter': clean(label[0].text()), 'group': clean(cells[0].text()),
                        'links': links_in(cells[0])})
    groups[name] = entries
assert [len(groups[n]) for n in zone_names] == [8, 4, 4]
assert [e['letter'] for e in groups['general']] == ['A', 'B', 'C', 'H', 'J', 'M', 'V', 'Z']
assert [e['letter'] for e in groups['freeport']] == ['F', 'I', 'L', 'S']
assert [e['letter'] for e in groups['investment-zone']] == ['N', 'E', 'D', 'K']
assert sum(len(g) for g in groups.values()) == 16
assert all(e['letter'] in letters for g in groups.values() for e in g)

answer_paragraphs = {n.attrs['id']: n for n in answer_root.descendants()
                     if isinstance(n, Node) and n.attrs.get('id')}
def paragraphs_after(node):
    children = node.parent.children
    out = []
    for sibling in children[children.index(node) + 1:]:
        if not isinstance(sibling, Node):
            continue
        if sibling.tag in ('h2', 'h3'):
            break
        if sibling.tag == 'p':
            out.append(clean(sibling.text()))
    return out

x_paragraph = paragraphs_after(answer_paragraphs['category-letter-x'])
assert len(x_paragraph) == 1
assert x_paragraph[0].startswith('Employers use category letter X')
assert 'X' not in letters
mariners = paragraphs_after(answer_paragraphs['mariners-and-deep-sea-fishermen'])
assert len(mariners) == 1 and 'deep sea fishermen' in mariners[0]
note_paragraphs = [clean(n.text()) for n in answer_root.descendants('div') if n.attrs.get('role') == 'note']
assert any('Most employees have category letter A' in p for p in note_paragraphs)
zone_intros = {}
for key, node_id in (('freeport', 'category-letters-for-eligible-employees-who-work-in-a-special-tax-site-within-a-freeport'),
                     ('investment-zone', 'category-letters-for-eligible-employees-who-work-in-a-special-tax-site-within-an-investment-zone')):
    node = answer_paragraphs[node_id]
    zone_intros[key] = paragraphs_after(node)
assert 'should have a different category letter' in zone_intros['freeport'][0]
assert 'Investment Zone' in zone_intros['investment-zone'][0]


# 6. Navigational handoffs the page actually offers.
pagination = next(n for n in main.descendants('nav') if n.attrs.get('aria-label') == 'Pagination')
next_link = links_in(pagination)[0]
assert next_link['label'].replace(' ', '').startswith('Next:'), next_link
assert 'Category letters' in next_link['label'], next_link
assert next_link['target'].endswith('/national-insurance-rates-letters/category-letters')
print_links = [l for l in links_in(main) if l['target'].endswith('national-insurance-rates-letters/print')]
assert len(print_links) == 1
hmrc_years = links_in(main)
hmrc_years = [l for l in hmrc_years if '/guidance/rates-and-thresholds-for-employers-' in l['target']]
assert [l['label'] for l in hmrc_years[:4]] == ['2025 to 2026', '2024 to 2025', '2023 to 2024', '2022 to 2023']

report = {
    'sourceDocumentSHA256': document['sha256'],
    'url': capture['content']['url'],
    'title': capture['content']['title'],
    'taxYear': {'from': '6 April 2026', 'to': '5 April 2027', 'statement': TAX_YEAR},
    'employeeRates': {
        'heading': clean(heading['employee-national-insurance-rates'].text()),
        'intro': employee_intro,
        'thresholds': [threshold(h) for h in employee_headers[1:]],
        'rows': employee_rows,
        'note': clean(past_rates.text()),
        'links': links_in(past_rates),
    },
    'employerRates': {
        'heading': clean(heading['employer-national-insurance-rates'].text()),
        'intro': employer_intro,
        'thresholds': [threshold(h) for h in employer_headers[1:]],
        'rows': employer_rows,
        'note': clean(calculators.text()),
        'links': links_in(calculators),
        'hmrcYears': hmrc_years[:4],
    },
    'example': {'category': 'A', 'weeklyEarnings': '£1,000', 'paragraphs': example_paragraphs,
                'items': example_items, 'total': '£58.66'},
    'class1aAnd1b': {'heading': clean(class_section.text()), 'paragraphs': class_paragraphs,
                     'links': links_in(class_section.parent),
                     'rate': '15%'},
    'categoryLetters': {
        'provenance': 'structured-data',
        'question': question['name'],
        'questionUrl': question['url'],
        'note': next(p for p in note_paragraphs if 'Most employees' in p),
        'groups': groups,
        'zoneIntros': zone_intros,
        'x': {'letter': 'X', 'text': x_paragraph[0]},
        'mariners': {'text': mariners[0], 'links': links_in(answer_paragraphs['mariners-and-deep-sea-fishermen'].parent)},
        'links': links_in(answer_root),
    },
    'handoffs': {'next': next_link, 'print': print_links[0],
                 'guideContents': [l for l in links_in(main) if l['target'].endswith('/national-insurance-rates-letters/print')]},
    'scope': 'Frozen 2026-11-13 snapshot of the contribution-rates page: the employee and employer '
             'tables, their thresholds and tax year, the single worked example, Class 1A/1B, and the '
             'category-letter explanations that this page carries only in FAQPage structured data. '
             'No real payroll calculation was run and no form was submitted.',
}
(ROOT / 'source-oracle.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps({'ok': True, 'employeeRows': len(employee_rows), 'employerRows': len(employer_rows),
                  'thresholds': len(report['employeeRates']['thresholds']),
                  'categoryLetters': sum(len(g) for g in groups.values()),
                  'exampleTotal': report['example']['total']}))
