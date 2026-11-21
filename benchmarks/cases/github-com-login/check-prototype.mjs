import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkReaderCase} from '../../reader-case-check.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const oracle = JSON.parse(await fs.readFile(path.join(directory, 'source-oracle.json'), 'utf8'));
const normalize = value => value.replace(/\s+/g, ' ').trim();
const sortedRows = records => records.map(record => JSON.stringify(record)).sort();
const domFile = path.join(directory, '../../captures/github-com-login/browser-2026-11-13T08-05-03-834Z/dom-1440.html');

await checkReaderCase({
  directory,
  script: import.meta.url,
  scenes: [
    {id:'required-credentials', task:'compare-signin-fields', preview:true, query:{required:true}},
    {id:'password-input', task:'compare-signin-fields', preview:true, query:{input:'password'}},
    {id:'continues', task:'continue-signin', preview:true},
  ],
  async inspect({browser, model, check}) {
    const run = (operation, payload = null) =>
      browser.evaluate('(' + operation.toString() + ')(' + JSON.stringify(payload) + ')');
    const verify = () => browser.evaluate('autoFEReader.verify().ok');
    const selectTask = id => browser.click('[data-reader-task="' + id + '"]');
    const clear = () => browser.click('[data-reader-clear-query]');
    const clearQuery = () => browser.evaluate('(()=>{const button=document.querySelector("[data-reader-clear-query]");if(button&&!button.disabled)button.click();})()');
    const filter = async (field, value) => {
      await browser.fill('[name=reader-query-field]', field);
      await browser.fill('[name=reader-query-value]', value);
    };
    const rows = () => run(() => [...document.querySelectorAll('main [data-record]')].map(node => ({
      id: node.dataset.record,
      values: Object.fromEntries([...node.querySelectorAll('[data-property]')]
        .map(field => [field.dataset.property, field.textContent.trim()])),
      actions: [...node.querySelectorAll('[data-handoff] a')].map(link => link.getAttribute('href')),
    })));
    const idsOf = records => records.map(record => record.id).sort();
    const byId = records => Object.fromEntries(records.map(record => [record.id, record]));
    const byLabel = values => values.map(value => String(value)).sort();
    const setVisibleField = async (id, field, value) => run(({id, field, value}) => {
      const node = document.querySelector('[data-record="' + id + '"] [data-property="' + field + '"]');
      const previous = node.textContent;
      node.textContent = value;
      return previous;
    }, {id, field, value});

    assert.equal(model.sources[0].sha256, oracle.sourceDocumentSHA256);

    // 两个字段的真实用途、控件名和输入类型都与冻结来源一致，并都是必填。
    await selectTask('compare-signin-fields');
    const all = await rows();
    assert.equal(all.length, oracle.fields.length);
    assert.deepEqual(sortedRows(all.map(({values, actions}) => [
      values.task, values.controlName, values.input, values.required, actions,
    ])), sortedRows(oracle.fields.map(field => [
      field.label, field.controlName, field.inputType, field.required ? '是' : '否', [],
    ])));
    assert.deepEqual(idsOf(all), ['login-field', 'password-field']);
    assert.deepEqual(byLabel(all.map(row => row.values.input)), ['password', 'text']);
    for(const row of all) assert.equal(row.values.required, '是', row.id + ' 应必填');
    check('both required credential fields keep their own control names and input types');

    // 必填筛选不能把两个字段合成一个。
    await filter('required', 'true');
    assert.equal(await verify(), true);
    assert.deepEqual(idsOf(await rows()), ['login-field', 'password-field']);
    check('filtering by the boolean required flag keeps both distinct fields');

    // 改错必填标志的反例。
    await clear();
    const oldRequired = await setVisibleField('password-field', 'required', '否');
    assert.equal(oldRequired.trim(), '是');
    assert.equal(await verify(), false);
    await setVisibleField('password-field', 'required', oldRequired);
    assert.equal(await verify(), true);
    check('a field cannot be relabelled as optional without failing verification');

    // 输入类型只能选中密码字段，并拒绝把密码字段改成文本字段。
    await filter('input', 'password');
    assert.equal(await verify(), true);
    const passwordOnly = await rows();
    assert.deepEqual(idsOf(passwordOnly), ['password-field']);
    assert.equal(byId(passwordOnly)['password-field'].values.controlName, 'password');
    const oldInput = await setVisibleField('password-field', 'input', 'text');
    assert.equal(oldInput.trim(), 'password');
    assert.equal(await verify(), false);
    await setVisibleField('password-field', 'input', oldInput);
    assert.equal(await verify(), true);
    check('the password field cannot be relabelled as the text field with the same required flag');

    // 六个官方入口来自原页，挂在语句而非字段记录上。
    await selectTask('continue-signin');
    await clearQuery();
    const handoffs = await run(() => [...document.querySelectorAll('main [data-handoff]')].map(node => ({
      id: node.dataset.handoff,
      target: node.querySelector('[data-handoff-purpose]')?.getAttribute('href'),
      label: node.querySelector('[data-handoff-label]')?.textContent.trim(),
      inRecord: node.closest('[data-record]') !== null,
    })));
    assert.equal(handoffs.length, Object.keys(oracle.handoffs).length);
    const expectedHandoffs = sortedRows(Object.entries(oracle.handoffs));
    const sourcePairs = entries => sortedRows(entries.map(({label, target}) => [label, target]));
    assert.deepEqual(sourcePairs(handoffs), expectedHandoffs);
    const swapped = handoffs.map(item => ({...item}));
    [swapped[0].target, swapped[1].target] = [swapped[1].target, swapped[0].target];
    assert.notDeepEqual(sourcePairs(swapped), expectedHandoffs, 'A swap of two valid targets is incorrect');
    for(const item of handoffs) {
      assert.equal(item.inRecord, false, item.id + ' 不该挂在字段记录上');
      assert.ok(item.target.startsWith('https://'), item.id + ' 应指向 https 目标');
    }
    assert.deepEqual(byLabel(handoffs.map(item => item.target)), byLabel(model.actions.map(action => action.target)));
    check('six observed handoffs point at the original destinations and stay on the statement, not on the fields');

    // 冻结页面自身确实带有这些字段、表单动作与两个未展开的状态。
    const dom = await fs.readFile(domFile, 'utf8');
    const flat = normalize(dom);
    for(const fragment of ['name="login"', 'name="password"', 'action="/session"', 'name="commit"',
      'js-flash-template', 'Uh oh!', 'Sign in with a passkey', 'New to GitHub?'])
      assert.ok(flat.includes(fragment), '冻结页面缺少 ' + fragment);
    for(const field of oracle.fields) assert.ok(flat.includes(normalize(field.label)), '冻结页面缺少字段标签 ' + field.label);
    for(const label of Object.keys(oracle.handoffs)) assert.ok(flat.includes(label), '冻结页面缺少入口名称 ' + label);
    assert.equal(oracle.formAction, '/session');
    assert.equal(oracle.errorState, null);
    // 通行密钥入口的隐藏态必须由冻结 DOM 自身判定，而不是拿 oracle 字段和常量比对。
    const hiddenEntrance = html => {
      const tag = (html.match(/<webauthn-subtle\b[^>]*>/i) ?? [])[0];
      return tag ? /\shidden(?=\s|=|>)/i.test(tag) : false;
    };
    const passkeyContainer = dom.search(/<webauthn-subtle\b/i), passkeyButtonAt = dom.indexOf(oracle.passkey.label);
    assert.ok(passkeyContainer >= 0, '冻结页面缺少 webauthn-subtle 容器');
    assert.ok(passkeyButtonAt > passkeyContainer, '通行密钥按钮不在它的隐藏容器里');
    assert.equal(hiddenEntrance(dom), true, '冻结页面没有把通行密钥入口标为隐藏态');
    assert.equal(oracle.passkey.hidden, hiddenEntrance(dom), 'oracle 的隐藏态与冻结 DOM 不一致');
    // 反例：只抹掉 hidden 属性，同一判定必须变红，其余 DOM 断言不受影响。
    assert.equal(hiddenEntrance(dom.replace(/(<webauthn-subtle\b[^>]*?)\shidden("[^"]*"|'[^']*'|[^\s>]*)/i, '$1')), false);
    // 渲染产物也不能把它做成可用动作：没有指向通行密钥的 handoff，语句本身仍在。
    assert.ok(await browser.evaluate('Boolean(document.querySelector(\'[data-story-statement="passkey-passage"]\'))'), '页面必须保留通行密钥的隐藏态说明');
    assert.equal(await browser.evaluate('[...document.querySelectorAll("[data-handoff] a")].filter(a=>/passkey/i.test(a.getAttribute("href")+" "+a.textContent)).length'), 0, '不能把隐藏态入口渲染成可操作动作');
    check('the frozen source marks the passkey entrance hidden, the oracle agrees with the frozen DOM, and dropping that attribute fails the same test');
    check('the frozen source page itself carries both fields, the form action and the two unproven passages');

    await selectTask('compare-signin-fields');
    await clearQuery();
    assert.equal(await verify(), true);
  },
});
