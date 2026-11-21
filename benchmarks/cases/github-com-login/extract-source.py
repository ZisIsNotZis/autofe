"""Extract the sign-in fields and public handoffs from the frozen desktop DOM."""
import hashlib
import json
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

labels = {label.attrs['for']: label.text() for label in tree.root.descendants('label')
          if label.attrs.get('for')}

fields = []
for control in tree.root.descendants('input'):
    name = control.attrs.get('name')
    if name not in {'login', 'password'}:
        continue
    identifier = control.attrs.get('id')
    assert identifier in labels, name + ' 缺少指向它的标签'
    required = 'required' in control.attrs
    assert required, name + ' 在冻结页面里不是必填'
    fields.append({'id': name + '-field', 'controlId': identifier, 'label': labels[identifier],
                   'controlName': name, 'inputType': control.attrs['type'], 'required': required})
assert [f['id'] for f in fields] == ['login-field', 'password-field'], fields

submits = [c for c in tree.root.descendants('input') if c.attrs.get('type') == 'submit']
assert len(submits) == 1
submit = {'controlName': submits[0].attrs['name'], 'label': submits[0].attrs['value']}
assert submit == {'controlName': 'commit', 'label': 'Sign in'}, submit

form = next(f for f in tree.root.descendants('form') if f.attrs.get('action') == '/session')
form_action = form.attrs['action']
hidden = [c.attrs['name'] for c in form.descendants('input') if c.attrs.get('type') == 'hidden']
assert 'authenticity_token' in hidden

wanted = ['Forgot password?', 'Create an account', 'Terms', 'Privacy', 'Docs', 'Contact GitHub Support']
handoffs = {}
for link in tree.root.descendants('a'):
    label = link.text()
    if label in wanted and link.attrs.get('href'):
        handoffs.setdefault(label, urljoin(capture['content']['url'], link.attrs['href']))
assert list(handoffs) == wanted, list(handoffs)
assert all(target.startswith('https://') for target in handoffs.values()), handoffs

# 闪光提示只存在于模板里；当前页面没有可见的错误态。
alerts = [node for node in tree.root.descendants('div') if node.attrs.get('role') == 'alert']
assert alerts, '冻结页面缺少模板内的提示节点'
for alert in alerts:
    assert 'js-flash-alert' in alert.attrs.get('class', '')
    ancestor = alert.parent
    while ancestor is not None and ancestor.tag != 'template':
        ancestor = ancestor.parent
    assert ancestor is not None, '提示节点必须是模板内容，而不是当前可见态'
error_state = None

passkey_button = next(b for b in tree.root.descendants('button') if b.text() == 'Sign in with a passkey')
subtle = passkey_button.parent
while subtle is not None and subtle.tag != 'webauthn-subtle':
    subtle = subtle.parent
assert subtle is not None and 'hidden' in subtle.attrs, '通行密钥入口不是隐藏态'
passkey = {'label': passkey_button.text(), 'hidden': True}

report = {'sourceDocumentSHA256': page['sha256'], 'url': capture['content']['url'],
          'title': 'Sign in to GitHub', 'fields': fields, 'submit': submit,
          'formAction': form_action, 'errorState': error_state, 'passkey': passkey,
          'handoffs': handoffs, 'scope': definition['source']['scope']}
(ROOT / 'source-oracle.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'fields': len(fields), 'handoffs': len(handoffs), 'errorState': error_state,
                  'passkey': passkey['label']}, ensure_ascii=False))
