// 浏览器可用性：单点判定「几何类门禁能不能真跑」。
//
// 几何/运行时门禁需要两件东西：playwright-core（驱动）与一个 Chromium 家族浏览器二进制。
// 本 checkout 上两件都可能没有（这不是配置错误，是这台机器的事实）。缺件时这些门禁必须
// **显式 SKIP 并点名缺什么**：既不算通过，也不算失败，更不许静默跳过 ——
// 否则读日志的人分不清「没测」和「测了没过」。
//
// 退出码约定：0 = 通过，1 = 失败，3 = SKIP（缺件未运行）。pipeline 把 3 归入 skipped，
// 不计入失败，但一定打印出来。
import fs from 'node:fs';
import path from 'node:path';

export const SKIP_EXIT_CODE = 3;

function exists(p) {
  try { return Boolean(p) && fs.existsSync(p); } catch { return false; }
}

// ms-playwright 目录下的 headless shell 版本号随安装而变，因此按形状找，不钉版本号。
function findHeadlessShell(root) {
  if (!exists(root)) return null;
  let versions = [];
  try { versions = fs.readdirSync(root).filter((n) => n.startsWith('chromium')); } catch { return null; }
  for (const v of versions) {
    for (const layout of ['chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-win/chrome.exe']) {
      const candidate = path.join(root, v, layout);
      if (exists(candidate)) return candidate;
    }
  }
  return null;
}

export function playwrightCandidates(cwd = process.cwd()) {
  const out = [
    process.env.AUTOFE_PLAYWRIGHT_CORE,
    '/home/z/.local/share/fnm/node-versions/v24.18.1/installation/lib/node_modules/@playwright/mcp/node_modules/playwright-core',
    path.join(cwd, 'node_modules/playwright-core'),
    path.join(cwd, 'node_modules/@playwright/mcp/node_modules/playwright-core'),
    process.env.APPDATA && path.join(process.env.APPDATA, 'npm/node_modules/playwright-core'),
    process.env.APPDATA && path.join(process.env.APPDATA, 'npm/node_modules/@playwright/mcp/node_modules/playwright-core'),
    process.env.HOME && path.join(process.env.HOME, '.local/share/fnm/node-versions/v24.18.1/installation/lib/node_modules/@playwright/mcp/node_modules/playwright-core'),
  ];
  return [...new Set(out.filter(Boolean))];
}

export function chromiumCandidates(cwd = process.cwd()) {
  const out = [
    process.env.AUTOFE_CHROME_PATH,
    (process.env.HOME || '') + '/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell',
    (process.env.HOME || '') + '/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',
    process.env.LOCALAPPDATA && findHeadlessShell(path.join(process.env.LOCALAPPDATA, 'ms-playwright')),
    process.env.HOME && findHeadlessShell(path.join(process.env.HOME, '.cache/ms-playwright')),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ];
  return [...new Set(out.filter(Boolean))];
}

// ok 只在「驱动 + 浏览器」都在时为真；缺一件都算缺件。
// 返回的 missing 是给人看的一句话，直接进 SKIP 行。
export function browserAvailability({cwd = process.cwd()} = {}) {
  const pwCandidates = playwrightCandidates(cwd);
  const chromeCandidates = chromiumCandidates(cwd);
  const playwright = pwCandidates.find((p) => exists(path.join(p, 'package.json'))) || null;
  const chrome = chromeCandidates.find((p) => exists(p)) || null;
  const envNote = [
    process.env.AUTOFE_PLAYWRIGHT_CORE ? 'AUTOFE_PLAYWRIGHT_CORE=' + process.env.AUTOFE_PLAYWRIGHT_CORE : 'AUTOFE_PLAYWRIGHT_CORE 未设',
    process.env.AUTOFE_CHROME_PATH ? 'AUTOFE_CHROME_PATH=' + process.env.AUTOFE_CHROME_PATH : 'AUTOFE_CHROME_PATH 未设',
  ].join('，');
  const missing = [];
  if (!playwright) missing.push('playwright-core');
  if (!chrome) missing.push('浏览器二进制');
  return {
    ok: Boolean(playwright && chrome),
    playwright,
    chrome,
    missing,
    searched: {playwright: pwCandidates, chrome: chromeCandidates},
    reason: missing.length
      ? `本机缺 ${missing.join(' 与 ')}（${envNote}）`
      : `playwright-core=${playwright}；浏览器=${chrome}`,
  };
}

// 一行 SKIP，形状固定，便于 grep 与人工扫读。
export function skipLine(gate, availability = browserAvailability()) {
  return `SKIP: ${gate} 未运行 —— ${availability.reason}；这不是 pass`;
}

// 缺料：一道几何门禁除了浏览器，还要有「料」——m1/curated 里的策展模型与它的渲染页。
// 本 checkout 的 m1/curated 只有极少数模型（其余被 sparse-checkout 排除），于是这类门禁
// 会在读模型时 ENOENT 抛红。红色表示「跑了没过」，但事实是「没料，没跑」——两者必须在
// 日志里分得开，所以缺料也是 SKIP，并点名缺多少个、怎么补。
export function materialAvailability({cwd = process.cwd()} = {}) {
  let expected = [];
  try {
    const scale = JSON.parse(fs.readFileSync(path.join(cwd, 'm1/eval/m3-scale.json'), 'utf8'));
    expected = scale.filter((x) => x.tier === 'exemplar').map((x) => x.k);
  } catch { /* 没有登记表时下面会报 lack of scale */ }
  const missingModels = expected.filter((k) => !exists(path.join(cwd, 'm1/curated', k + '.json')));
  const missingRenders = expected.filter((k) => !exists(path.join(cwd, 'm1/curated/renders', k.replaceAll('/', '-') + '.html')));
  return {
    expected: expected.length,
    missingModels,
    missingRenders,
    ok: expected.length > 0 && missingModels.length === 0 && missingRenders.length === 0,
    reason: expected.length === 0
      ? 'm1/eval/m3-scale.json 里没有 exemplar 登记（无法得知该有哪些页）'
      : `m1/curated 缺 ${missingModels.length}/${expected.length} 个策展模型、缺 ${missingRenders.length}/${expected.length} 个渲染页（本机被 sparse-checkout 排除；补齐方式：git sparse-checkout add m1/curated 并重跑 node m1/eval/pipeline.mjs）`,
  };
}

export function materialSkipLine(gate, material = materialAvailability()) {
  return `SKIP: ${gate} 未运行 —— ${material.reason}；这不是 pass`;
}

// 门禁脚本的统一入口：缺件 → 打印 SKIP 行并以 3 退出（不判绿、不判红）。
// 返回 true 表示缺件、调用方应立即停止。
export function skipIfNoBrowser(gate, availability = browserAvailability()) {
  if (availability.ok) return false;
  console.log(skipLine(gate, availability));
  process.exitCode = SKIP_EXIT_CODE;
  return true;
}
