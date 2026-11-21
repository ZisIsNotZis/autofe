"""Inspect browser evidence, keeping successful capture distinct from usable content."""
from pathlib import Path
from collections import Counter
import hashlib
import json
import re
import sys
from source_dom import Tree

ROOT = Path(__file__).resolve().parent
index_path = (ROOT/sys.argv[1]).resolve()
assert index_path.is_relative_to(ROOT/'captures')
index = json.loads(index_path.read_text(encoding='utf8'))
inventory_bytes = (ROOT/'inventory.json').read_bytes()
registered = {e['id']:e for e in json.loads(inventory_bytes)['entries']}
entries = []
for item in index['entries']:
    original = registered[item['id']]
    row = {'id':item['id'],'websitePassed':False,'observationStatus':item['status'],
           'registeredIntent':original['intent'],'registeredScenario':original['sourceScenario'],
           'registeredReference':original['artifact']}
    if not item.get('capture'):
        row.update(inspection='no-browser-evidence',error=item.get('error')); entries.append(row); continue
    file = ROOT/item['capture']; raw = file.read_bytes()
    assert hashlib.sha256(raw).hexdigest() == item['sha256']
    capture = json.loads(raw)
    row.update(evidence=item['capture'],sha256=item['sha256'])
    if not capture.get('ok'):
        row.update(inspection='browser-observation-failed',error=capture.get('error'),failurePage=capture.get('failurePage'))
        entries.append(row); continue
    for view in capture['views']:
        for evidence in [view,view['document']]:
            assert hashlib.sha256((file.parent/evidence['artifact']).read_bytes()).hexdigest() == evidence['sha256']
    content = capture['content']; view = next(v for v in capture['views'] if v['width']==1440)
    tree = Tree(); tree.feed((file.parent/view['document']['artifact']).read_text(encoding='utf8'))
    controls = []
    for node in tree.root.descendants():
        if node.tag not in ('input','select','textarea'): continue
        if node.attrs.get('type') == 'hidden': continue
        controls.append({'tag':node.tag,'name':node.attrs.get('name'),'type':node.attrs.get('type'),
                         'label':node.attrs.get('aria-label'),'placeholder':node.attrs.get('placeholder'),
                         'options':[option.text() for option in node.descendants('option')]})
    flags = []
    authentication = any(c['type']=='password' for c in controls)
    if len(content['text']) < 300 and not authentication: flags.append('little-readable-text')
    if re.search(r'隐私错误|证书|Access Denied|Just a moment|Robot Check|验证码|\b404\b|\bnot found\b',content['title'],re.I): flags.append('error-or-challenge-title')
    row.update(inspection='captured-content-needs-investigation' if flags else 'captured-needs-business-audit',flags=flags,
               title=content['title'],url=content['url'],visibleCharacters=len(content['text']),
               headings=[h.get('accessibleText',h['text']) for h in content['headings']],
               links=len(content['links']),media=len(content['media']),controls=controls,authenticationForm=authentication,
               excerpt=content['text'][:900])
    entries.append(row)
report = {'sourceIndex':index_path.relative_to(ROOT).as_posix(),'sourceIndexSHA256':hashlib.sha256(index_path.read_bytes()).hexdigest(),
          'registeredInventorySHA256':hashlib.sha256(inventory_bytes).hexdigest(),
          'interpretationRule':'IDs are identity keys, not content assertions. Compare explicit registered intent and actual source before claiming drift or obsolete behavior.',
          'websitePassed':False,'scope':'Source diagnostics, not business completeness or generated website acceptance.',
          'batchFinished':bool(index.get('finishedAt')),'counts':dict(Counter(e['inspection'] for e in entries)), 'entries':entries}
(ROOT/'browser-source-status.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'observed':len(entries),'batchFinished':report['batchFinished'],'counts':report['counts']}))
