// Regression for axis-selftest's corpus prerequisites. Isolated CPU-only sandboxes:
// never rename, modify, or populate the real curated corpus to manufacture a pass.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const engine = path.join(here, '..');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'autofe-axis-corpus-'));
const m1 = path.join(sandbox, 'm1');
const evalDir = path.join(m1, 'eval');
fs.mkdirSync(evalDir, { recursive: true });
let checks = 0;
try {
  // Root engine files only, no recursive corpus copy or downloads.
  for (const entry of fs.readdirSync(engine, { withFileTypes: true })) {
    if (entry.isFile() && /\.(mjs|json)$/.test(entry.name)) {
      fs.copyFileSync(path.join(engine, entry.name), path.join(m1, entry.name));
    }
  }
  for (const name of ['axis-selftest.mjs', 'metrics.mjs']) {
    fs.copyFileSync(path.join(here, name), path.join(evalDir, name));
  }
  const scaleFile = path.join(evalDir, 'm3-scale.json');
  const setScale = (value) => fs.writeFileSync(scaleFile, JSON.stringify(value));
  const run = (label, expectedStatus, expectedMessage) => {
    const result = spawnSync(process.execPath, [path.join(evalDir, 'axis-selftest.mjs')], {
      cwd: sandbox, encoding: 'utf8', timeout: 30_000,
    });
    assert.ifError(result.error);
    const output = result.stdout + result.stderr;
    assert.equal(result.status, expectedStatus, `${label}: ${output}`);
    assert.match(output, expectedMessage, `${label}: ${output}`);
    if (expectedStatus !== 0) {
      assert.doesNotMatch(output, /轴一致性自测.*全部通过/, `${label}: misleading success summary`);
    }
    checks++;
    console.log(`ok ${label}: exit ${result.status}`);
  };

  run('missing manifest is not a pass', 1, /FAIL axis corpus prerequisite: cannot read m3-scale\.json/);
  fs.writeFileSync(scaleFile, '{');
  run('malformed manifest is not a pass', 1, /FAIL axis corpus prerequisite: cannot read/);
  setScale({});
  run('non-array manifest is not a pass', 1, /must contain an array/);
  setScale([{ k: 'ignored/page', tier: 'draft' }]);
  run('zero exemplars is not a pass', 1, /no exemplar models declared; corpus coverage is zero/);
  setScale([{ k: 'fixture/present', tier: 'exemplar' }, { k: 'fixture/missing', tier: 'exemplar' }]);
  run('entire corpus missing is not a pass', 1, /2\/2 declared exemplar models missing or empty/);
  const fixtureDir = path.join(m1, 'curated', 'fixture');
  fs.mkdirSync(fixtureDir, { recursive: true });
  const model = { _intent: 'regression', _title: { text: 'Regression corpus presence' } };
  fs.writeFileSync(path.join(fixtureDir, 'present.json'), JSON.stringify(model));
  run('partial corpus is not a pass', 1, /1\/2 declared exemplar models missing or empty: fixture\/missing/);
  fs.writeFileSync(path.join(fixtureDir, 'missing.json'), '');
  run('empty model file is not a pass', 1, /1\/2 declared exemplar models missing or empty/);
  fs.writeFileSync(path.join(fixtureDir, 'missing.json'), JSON.stringify(model));
  run('complete synthetic corpus preserves full test execution', 0, /轴一致性自测\(三目标\): 全部通过 \(147 条断言\)/);
  console.log(`Axis corpus prerequisite regression: ${checks}/${checks} passed (synthetic sandbox only)`);
} finally {
  fs.rmSync(sandbox, { recursive: true, force: true });
}
