/**
 * 静态一致性检查（不需要浏览器）：
 * - index.html 的关键元素 id / 文案齐全，脚本全部本地且为经典脚本；
 * - 除视频链接外没有外部网络依赖（离线可开）；
 * - src/ui/presets.js 与 data/presets.json 完全一致，presets.json 与 src/lib/datasets.js 完全一致；
 * - 页面文案里的 J / MSE 口径一致（J=1/(2n)Σe²，MSE=2J），不混用。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { DATASET_SPECS, generateDataset } from '../src/lib/datasets.js';
import { loss, mse } from '../src/lib/loss.js';
import { ROOT, read, loadClassic, plain } from './_helpers.mjs';

const HTML = read('index.html');
const CSS = read('src/styles.css');
const presetsJson = JSON.parse(read('data/presets.json'));
const presetsJs = loadClassic('src/ui/presets.js', 'LG_PRESETS');

const REQUIRED_IDS = [
  // 布局 / 教学
  'page-h1', 'page-subtitle', 'step-rail', 'step-copy', 'step-tag', 'step-text',
  'data-panel', 'param-panel', 'nc-panel', 'nc-body', 'controls', 'readouts', 'chart-stage',
  // 放大演示层
  'zoom-data', 'zoom-param', 'zoom-data-close', 'zoom-param-close',
  'zoom-data-play', 'zoom-data-step', 'zoom-data-reset', 'zoom-param-play', 'zoom-param-step', 'zoom-param-reset',
  'zoom-data-readout', 'zoom-param-readout', 'zoom-backdrop', 'nc-backdrop',
  // 画布
  'data-canvas', 'param-canvas', 'slice-canvas', 'nc-canvas',
  // 读数
  'readout-k', 'readout-b', 'readout-loss', 'readout-loss-sub', 'readout-iter',
  'readout-dk', 'readout-db', 'readout-alpha', 'readout-dj', 'readout-dj-note',
  'status-pill', 'status-hint', 'topbar-status', 'legend-sse', 'legend-mse', 'data-dim', 'param-dim',
  // 控制台
  'dataset-select', 'alpha-slider', 'alpha-value', 'speed-range', 'speed-value',
  'alpha-preset-tiny', 'alpha-preset-good', 'alpha-preset-oscillate', 'alpha-preset-explode',
  'btn-play', 'btn-step', 'btn-reset', 'toggle-residual', 'toggle-trail', 'open-nc',
  // 梯度读数 / 截面
  'grad-vector', 'grad-norm', 'grad-step', 'slice-meta', 'slice-slope',
  // 进阶卡
  'nc-toggle', 'nc-start-left', 'nc-start-right', 'nc-play', 'nc-step', 'nc-reset',
  'nc-status', 'nc-x', 'nc-fx', 'nc-dfx', 'nc-steps', 'nc-summary',
  // 无障碍
  'live-region', 'toast',
  // 视图切换 / 三维视图
  'teaching-view', 'particle-view', 'show-teaching', 'show-particles', 'open-particles',
  'page-theme-switch', 'theme-day', 'theme-night',
  'particle-canvas', 'particle-controls', 'particle-dataset', 'particle-rate', 'particle-speed',
  'rate-value', 'particle-speed-value', 'particle-play', 'particle-step', 'particle-reset',
  'mode-single', 'mode-multi', 'view-reset', 'round', 'particle-summary', 'particle-readouts',
  'particle-detail',
  // 设置 / 玻璃层
  'open-settings', 'settings-view', 'settings-shell', 'close-settings',
  'glass-clarity', 'glass-clarity-value', 'glass-clarity-pct', 'glass-clarity-tier',
  'glass-clarity-reset',
  'glass-preset-frosted', 'glass-preset-standard', 'glass-preset-clear',
  'glass-color-label', 'glass-theme-name', 'glass-themes',
  'glass-theme-abyss', 'glass-theme-mint', 'glass-theme-violet', 'glass-theme-rose', 'glass-theme-amber',
  'glass-adjust', 'glass-adjust-toggle', 'glass-adjust-panel', 'glass-adjust-title',
  'glass-adjust-clarity', 'glass-adjust-theme', 'glass-adjust-action',
  'settings-nav', 'settings-content', 'settings-title', 'settings-desc',
];

test('index.html：关键元素 id 齐全', () => {
  const ids = new Set([...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const missing = REQUIRED_IDS.filter((id) => !ids.has(id));
  assert.deepEqual(missing, [], `缺少 id：${missing.join(', ')}`);
  // id 不重复（重复会让 getElementById 只取第一个，绑定错位）
  const all = [...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const dup = all.filter((id, i) => all.indexOf(id) !== i);
  assert.deepEqual(dup, [], `重复 id：${dup.join(', ')}`);
});

test('index.html：五步按钮 / 四个数据集 / 四档 α 场景齐全', () => {
  for (let i = 1; i <= 5; i += 1) {
    assert.match(HTML, new RegExp(`data-step="step-${i}"`), `缺少 step-${i} 按钮`);
  }
  const datasetSelect = HTML.match(/<select id="dataset-select"[\s\S]*?<\/select>/)[0];
  const options = [...datasetSelect.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(options.sort(), ['clean', 'heteroscedastic', 'noisy', 'outliers']);

  for (const id of ['tiny', 'good', 'oscillate', 'explode']) {
    assert.ok(HTML.includes(`id="alpha-preset-${id}"`), `缺少 α 场景按钮 ${id}`);
  }
  // α 数值与 presets.json 一致（文案 0.002 / 0.10 / 0.23 / 0.30）
  const alphas = presetsJson.alphaScenarios.map((s) => s.alpha);
  assert.deepEqual(alphas, [0.002, 0.1, 0.23, 0.3]);
  assert.match(HTML, /0\.002/);
  assert.match(HTML, /0\.23/);
  assert.match(HTML, /0\.30/);
});

test('index.html：脚本全部本地、按序、经典脚本（file:// 可加载）', () => {
  const srcs = [...HTML.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs, [
    'src/ui/kernel.js',
    'src/ui/presets.js',
    'src/ui/format.js',
    'src/ui/canvas.js',
    'src/ui/nonconvex.js',
    'src/ui/dataView.js',
    'src/ui/paramView.js',
    'src/ui/sliceView.js',
    'src/ui/nonconvexView.js',
    'src/ui/projection.js',
    'src/ui/particleModel.js',
    'src/ui/particlePage.js',
    'src/ui/settingsContent.js',
    'src/ui/settings.js',
    'src/app.js',
  ]);
  for (const rel of srcs) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `脚本不存在：${rel}`);
  }
  assert.equal(/<script[^>]*type="module"/.test(HTML), false, 'file:// 下不能用 type="module"');
  assert.equal(/<script[^>]*\b(defer|async)\b/.test(HTML), false, '脚本顺序敏感，不应 defer/async');
  // 经典脚本里不能出现顶层 import/export
  for (const rel of [...srcs, 'src/app.js']) {
    const body = read(rel);
    assert.equal(/^\s*(import|export)\s/m.test(body), false, `${rel} 不应含顶层 import/export`);
  }
});

test('离线可开：除 B 站视频链接外没有外部网络依赖', () => {
  const external = [];
  for (const rel of ['index.html', 'src/styles.css', ...listJs()]) {
    const body = read(rel);
    for (const m of body.matchAll(/https?:\/\/[^\s"'<>)]+/g)) {
      external.push({ rel, url: m[0] });
    }
  }
  // SVG 命名空间是标识符而不是网络依赖（settings.js 用 createElementNS 画示意图）
  const offenders = external.filter(({ url }) =>
    !url.startsWith('https://www.bilibili.com/video/') && url !== 'http://www.w3.org/2000/svg');
  assert.deepEqual(offenders, [], `不应有外部依赖：${JSON.stringify(offenders)}`);

  // 不允许 fetch / XHR / 动态 import / @import / url(http...) / CDN 引用
  for (const rel of ['index.html', 'src/styles.css', ...listJs()]) {
    const body = read(rel);
    assert.equal(/\bfetch\s*\(/.test(body), false, `${rel} 不应使用 fetch`);
    assert.equal(/XMLHttpRequest/.test(body), false, `${rel} 不应使用 XHR`);
    assert.equal(/import\s*\(/.test(body), false, `${rel} 不应使用动态 import`);
    assert.equal(/@import/.test(body), false, `${rel} 不应使用 @import`);
    assert.equal(/url\(\s*['"]?https?:/i.test(body), false, `${rel} 不应外链资源`);
    assert.equal(/fonts\.googleapis|cdn\.jsdelivr|unpkg\.com/.test(body), false, `${rel} 不应引用 CDN`);
  }
  // 本地引用必须都存在
  for (const m of HTML.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const ref = m[1];
    if (/^(https?:|#|mailto:)/.test(ref)) continue;
    assert.ok(fs.existsSync(path.join(ROOT, ref)), `本地资源不存在：${ref}`);
  }
});

test('presets.js 与 data/presets.json 完全一致（含五步脚本）', () => {
  assert.deepEqual(plain(JSON.parse(JSON.stringify(presetsJs))), presetsJson);
  assert.equal(presetsJs.steps.length, 5);

  const expected = {
    'step-1': ['clean', 0.1, 'drag', 'data'],
    'step-2': ['noisy', 0.1, 'drag', 'data'],
    'step-3': ['clean', 0.1, 'pause', 'params'],
    'step-4': ['clean', 0.1, 'play', 'params'],
    'step-5': ['clean', 0.23, 'play', 'params'],
  };
  for (const step of presetsJson.steps) {
    assert.deepEqual(
      [step.dataset, step.alpha, step.mode, step.highlight],
      expected[step.id],
      `${step.id} 预设被改动`,
    );
    assert.equal(step.k0, 0);
    assert.equal(step.b0, 0);
  }
});

test('presets.json 的四个数据集与 src/lib/datasets.js 的 DATASET_SPECS 逐字一致', () => {
  assert.deepEqual(presetsJson.datasets, plain(DATASET_SPECS));
});

test('J / MSE 口径一致：页面与 presets 都写 J=1/(2n)Σe²、MSE=2J', () => {
  assert.match(HTML, /J\s*=\s*1\/\(2n\)/);
  assert.match(HTML, /MSE\s*=\s*1\/n/);
  assert.match(HTML, /2J/);
  assert.match(HTML, /MSE = 1\/n·Σe² = 2J/);
  assert.match(HTML, /J\(k,b\) = 1\/\(2n\)·Σe²/);

  assert.match(presetsJson.loss.convention, /1\/\(2n\)/);
  assert.match(presetsJson.loss.mse, /1\/n/);
  assert.match(presetsJson.loss.signNote, /residuals/);

  // 数值层面：MSE = 2J（同一组数据与参数）
  const points = [{ x: -1, y: 0 }, { x: 0, y: 2 }, { x: 2, y: 3 }];
  for (const [k, b] of [[0, 0], [1.5, 0.5], [-0.3, 2.2]]) {
    assert.ok(Math.abs(mse(k, b, points) - 2 * loss(k, b, points)) < 1e-12);
  }
});

test('页面初始渲染值与 static HTML 兜底一致：k=0、b=0、J=9.981、MSE=19.96', () => {
  assert.match(HTML, /id="readout-k">0\.000</);
  assert.match(HTML, /id="readout-b">0\.000</);
  assert.match(HTML, /id="readout-loss">9\.981</);
  assert.match(HTML, /id="readout-iter">0</);
  assert.match(HTML, /id="alpha-value"[^>]*>0\.1000</);

  // 用 lib 复算 static 兜底数字（不依赖浏览器）：clean 数据在 (0,0) 处 J=9.981、MSE=19.96
  const points = generateDataset('clean').points;
  const j = loss(0, 0, points);
  const m = mse(0, 0, points);
  assert.ok(Math.abs(j - 9.981) < 5e-4, `J(0,0)=${j} 应能显示为 9.981`);
  assert.ok(Math.abs(m - 19.96) < 5e-3, `MSE(0,0)=${m} 应能显示为 19.96`);
  assert.ok(Math.abs(m - 2 * j) < 1e-12);
});

test('主页面白天 / 黑夜主题：首帧恢复、切换按钮、日间色板与突出演示文字样式齐全', () => {
  assert.match(HTML, /<html lang="zh-CN" data-page-theme="night">/, '首帧默认应为黑夜，避免无脚本时闪白');
  assert.match(HTML, /<meta name="color-scheme" content="dark light">/);
  assert.match(HTML, /lg\.pageTheme\.v1/, '首帧脚本应从 localStorage 恢复主页面主题');
  assert.match(HTML, /id="theme-day"[^>]*data-page-theme="day"[^>]*aria-pressed="false"/);
  assert.match(HTML, /id="theme-night"[^>]*data-page-theme="night"[^>]*aria-pressed="true"/);
  const group = HTML.match(/<div id="page-theme-switch"[^>]*>/);
  assert.ok(group && /role="group"/.test(group[0]) && /aria-label="主页面主题"/.test(group[0]), '主题切换应有可访问的分组名称');

  // 日间 token：深色文字下沉、语义色加深以适配浅底；画布与三维色板同步换用日间变量。
  for (const decl of [
    '--bg-0: #EEF3F8', '--bg-1: #FFFFFF', '--bg-chart: #F8FAFC', '--text-1: #0F172A',
    '--text-2: #334155', '--text-3: #526174', '--data: #0E7490', '--param: #9A4A06',
    '--loss: #6D28D9', '--ok: #047857', '--warn: #92400E', '--danger: #B91C1C',
    '--chart-grid: #DCE6EF', '--p-mesh-rgb: 51, 65, 85', '--p-axis-k: #1D4ED8',
  ]) {
    assert.ok(CSS.includes(decl), `白天色板缺少 ${decl}`);
  }
  assert.match(CSS, /html\[data-page-theme="day"\]\s*\{[^}]*color-scheme:\s*light/s);
  assert.match(CSS, /\.theme-switch\s*\{/);
  assert.match(CSS, /\.theme-option\[aria-pressed="true"\]\s*\{/);
  assert.match(CSS, /html\[data-page-theme="day"\]\s+\.theme-switch\s*\{/);
  assert.match(CSS, /html\[data-page-theme="day"\]\s+\.card\s*\{/);
  assert.match(CSS, /html\[data-page-theme="day"\]\s+\.chart-card\.is-zoomed\s*\{/);
  assert.match(CSS, /html\[data-page-theme="day"\]\s+#nc-panel\.nc-modal\s*\{/);
  // 设置玻璃层不随主页面变白：在自己的命名空间内固定深色文字与语义色。
  assert.match(CSS, /\.settings-view\s*\{[^}]*--text-1:\s*#E8EEF5[^}]*--param:\s*#FFB74D[^}]*--loss:\s*#A78BFA/s);
  // 演示文字：两套主题共用更大的高对比正文、实心强调标签与整条暖色底。
  assert.match(CSS, /\.step-copy\s*\{[^}]*border-left:\s*3px solid var\(--param\)[^}]*background:\s*linear-gradient/s);
  assert.match(CSS, /\.step-copy p\s*\{[^}]*font-size:\s*13px[^}]*font-weight:\s*500[^}]*color:\s*var\(--text-1\)[^}]*white-space:\s*normal/s);
  assert.match(CSS, /\.step-tag\s*\{[^}]*font-weight:\s*600[^}]*color:\s*#16120A[^}]*background:\s*var\(--param\)/s);
  assert.match(CSS, /html\[data-page-theme="day"\]\s+\.step-tag\s*\{[^}]*color:\s*#FFF8ED[^}]*background:\s*#B45309/s);
  assert.match(read('src/particles.css'), /html\[data-page-theme="day"\]\s+\.particle-view\s+\.stage\s*\{[^}]*background:\s*#F8FAFC/s);
  for (const rel of ['src/app.js', 'src/ui/canvas.js', 'src/ui/dataView.js', 'src/ui/paramView.js', 'src/ui/sliceView.js', 'src/ui/nonconvexView.js', 'src/ui/particlePage.js']) {
    assert.match(read(rel), /--p-|--chart-|palette\(|data-page-theme|PAGE_THEME_KEY|COLORS_DAY/, `${rel} 应接入主题化画布色板`);
  }
});

test('主页面两套主题：演示正文 / 标签 / 日间语义色对比度达标', () => {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const contrast = (a, b) => {
    const [hi, lo] = [lum(rgb(a)), lum(rgb(b))].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const blend = (fg, alpha, bg) => {
    const f = rgb(fg);
    const b = rgb(bg);
    return '#' + f.map((c, i) => Math.round(alpha * c + (1 - alpha) * b[i]).toString(16).padStart(2, '0')).join('');
  };

  // 演示正文：黑夜是亮字压暖调深底，白天是深字压暖调浅底；目标按 WCAG AAA ≥ 7:1。
  const nightBanner = blend('#FFB74D', 0.14, '#141C28');
  const dayBanner = blend('#F59E0B', 0.19, '#FFFFFF');
  assert.ok(contrast('#E8EEF5', nightBanner) >= 7, `黑夜演示正文对比度不足：${contrast('#E8EEF5', nightBanner).toFixed(2)}`);
  assert.ok(contrast('#0F172A', dayBanner) >= 7, `白天演示正文对比度不足：${contrast('#0F172A', dayBanner).toFixed(2)}`);
  // 实心步骤标签：两套主题均按普通文字 ≥ 4.5:1。
  assert.ok(contrast('#16120A', '#FFB74D') >= 4.5, '黑夜步骤标签对比度不足');
  assert.ok(contrast('#FFF8ED', '#B45309') >= 4.5, '白天步骤标签对比度不足');
  // 日间语义色压在白色卡片 / 页面浅底上时仍需可读。
  for (const [name, color] of [['data', '#0E7490'], ['param', '#9A4A06'], ['loss', '#6D28D9'], ['ok', '#047857'], ['warn', '#92400E'], ['danger', '#B91C1C']]) {
    assert.ok(contrast(color, '#FFFFFF') >= 4.5, `日间 --${name} 在白底上对比度不足`);
    assert.ok(contrast(color, '#EEF3F8') >= 4.5, `日间 --${name} 在页面底色上对比度不足`);
  }
});

function listJs() {
  const dir = path.join(ROOT, 'src');
  const out = ['src/app.js'];
  for (const sub of ['ui']) {
    for (const f of fs.readdirSync(path.join(dir, sub))) {
      if (f.endsWith('.js')) out.push(`src/${sub}/${f}`);
    }
  }
  return out;
}
