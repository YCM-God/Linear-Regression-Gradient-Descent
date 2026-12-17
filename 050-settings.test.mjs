/**
 * 设置按钮 · 玻璃层「设置与原理」契约测试（2026-12-08）。
 *
 * 契约：docs/superpowers/specs/2026-12-08-settings-glass-panel.md
 * - §1 DOM（按钮 / 玻璃层 / 脚本顺序）；
 * - §2 settingsContent.js 内容数据；
 * - §3 settings.js 纯函数与无 DOM 安全性；
 * - §4 styles.css 玻璃样式；
 * - §7 测试契约。
 *
 * 注意：本文件在 node 里直接跑（`node --test` 在本沙箱 spawn EPERM）。
 * 其它 agent 尚未交付 settings.js / settingsContent.js 时，相关用例会失败；
 * 这是预期内的「等待并行交付」，不要为了让它们变绿而放宽断言。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { ROOT, read, loadClassic, plain } from './_helpers.mjs';

const HTML = read('index.html');
const CSS = read('src/styles.css');

/** §1 里出现的全部 id（§7.1 要求 index.html 全覆盖）。 */
const SETTINGS_IDS = [
  'open-settings',
  'settings-view',
  'settings-shell',
  'settings-title',
  'settings-eyebrow',
  'settings-desc',
  'close-settings',
  'glass-clarity-label',
  'glass-clarity',
  'glass-clarity-value',
  'glass-clarity-pct',
  'glass-clarity-tier',
  'glass-clarity-reset',
  'glass-preset-frosted',
  'glass-preset-standard',
  'glass-preset-clear',
  'glass-color-label',
  'glass-theme-name',
  'glass-themes',
  'glass-theme-abyss',
  'glass-theme-mint',
  'glass-theme-violet',
  'glass-theme-rose',
  'glass-theme-amber',
  'glass-adjust',
  'glass-adjust-toggle',
  'glass-adjust-panel',
  'glass-adjust-title',
  'glass-adjust-clarity',
  'glass-adjust-theme',
  'glass-adjust-action',
  'settings-nav',
  'settings-content',
];

/** 三节各配一张示意图；kind 决定 settings.js 用哪个 SVG 生成器。 */
const DIAGRAM_KINDS = ['residuals', 'bowl', 'alpha'];

/** §1.3 的脚本顺序（必须精确一致）。 */
const EXPECTED_SCRIPTS = [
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
];

/** 本轮新增的两个 classic 脚本。 */
const NEW_SCRIPTS = ['src/ui/settingsContent.js', 'src/ui/settings.js'];

/** §3.1 的精确映射样例（用 plain() 消掉跨 realm 原型差异）。 */
const CLARITY_VARS = {
  0: { clarity: 0, blur: 24, tint: 0.9, saturate: 1.15 },
  64: { clarity: 64, blur: 8.6, tint: 0.721, saturate: 1.37 },
  100: { clarity: 100, blur: 0, tint: 0.62, saturate: 1.5 },
};

/** 玻璃配色：每套只换玻璃色调与强调色，不改变清晰度映射和可读性底衬。 */
const GLASS_THEMES = {
  abyss: {
    label: '深海蓝', surfaceRgb: '12, 18, 26', scrimRgb: '9, 14, 20', sheenRgb: '120, 145, 175',
    accent: '#4DD0E1', accentBright: '#67E8F9', accentRgb: '77, 208, 225', accentBrightRgb: '103, 232, 249',
    glowA: '77, 208, 225', glowB: '167, 139, 250',
  },
  mint: {
    label: '薄荷绿', surfaceRgb: '9, 25, 23', scrimRgb: '5, 17, 16', sheenRgb: '110, 175, 165',
    accent: '#5EEAD4', accentBright: '#99F6E4', accentRgb: '94, 234, 212', accentBrightRgb: '153, 246, 228',
    glowA: '52, 211, 153', glowB: '45, 212, 191',
  },
  violet: {
    label: '暮光紫', surfaceRgb: '20, 14, 34', scrimRgb: '13, 9, 25', sheenRgb: '155, 135, 205',
    accent: '#C4B5FD', accentBright: '#DDD6FE', accentRgb: '196, 181, 253', accentBrightRgb: '221, 214, 254',
    glowA: '167, 139, 250', glowB: '232, 121, 249',
  },
  rose: {
    label: '玫瑰粉', surfaceRgb: '30, 15, 24', scrimRgb: '21, 10, 17', sheenRgb: '190, 135, 155',
    accent: '#FDA4AF', accentBright: '#FECDD3', accentRgb: '253, 164, 175', accentBrightRgb: '254, 205, 211',
    glowA: '251, 113, 133', glowB: '255, 146, 110',
  },
  amber: {
    label: '琥珀金', surfaceRgb: '27, 20, 11', scrimRgb: '18, 13, 7', sheenRgb: '190, 155, 100',
    accent: '#FCD34D', accentBright: '#FEF08A', accentRgb: '252, 211, 77', accentBrightRgb: '254, 240, 138',
    glowA: '251, 191, 36', glowB: '249, 115, 22',
  },
};

function assertFileExists(rel) {
  assert.ok(
    fs.existsSync(path.join(ROOT, rel)),
    `缺少文件：${rel}（等待对应 agent 交付；测试不应为此放宽）`,
  );
}

/** 取含有指定 id 的第一个开标签（跨行属性也能匹配）。 */
function tagById(html, id) {
  const tags = html.match(/<[a-zA-Z][^>]*>/g) || [];
  return tags.find((tag) => new RegExp(`(?:^|\\s)id="${id}"`).test(tag)) || null;
}

/** 取某个按钮从 <button> 到 </button> 的完整片段（验证其内部预览珠与文字）。 */
function buttonById(html, id) {
  const at = html.indexOf(`id="${id}"`);
  if (at < 0) return '';
  const start = html.lastIndexOf('<button', at);
  const end = html.indexOf('</button>', at);
  return start >= 0 && end > at ? html.slice(start, end + 9) : '';
}

/** 取开标签上某个属性的值，没有则 null。 */
function attr(tag, name) {
  const m = tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`));
  return m ? m[1] : null;
}

/** 布尔属性（如 hidden）是否存在。 */
function hasBooleanAttr(tag, name) {
  return new RegExp(`(?:^|\\s)${name}(?=[\\s>])`).test(tag);
}

/** 只有文件存在才加载内容脚本，否则以断言失败收场（而不是 ENOENT 崩溃）。 */
function loadContent() {
  assertFileExists('src/ui/settingsContent.js');
  let content;
  assert.doesNotThrow(() => {
    content = loadClassic('src/ui/settingsContent.js', 'LG_SETTINGS_CONTENT');
  }, 'settingsContent.js 应能在无 DOM 的 vm 里加载');
  assert.ok(content && typeof content === 'object', 'window.LG_SETTINGS_CONTENT 未挂载');
  return content;
}

/** 只有文件存在才加载 UI 脚本，并取回 window.LGUI.settings。 */
function loadSettingsApi() {
  assertFileExists('src/ui/settings.js');
  let LGUI;
  assert.doesNotThrow(() => {
    LGUI = loadClassic('src/ui/settings.js', 'LGUI');
  }, 'settings.js 应能在无 DOM 的 vm 里加载并挂载 window.LGUI');
  assert.ok(LGUI && typeof LGUI === 'object', 'window.LGUI 未挂载');
  assert.ok(LGUI.settings && typeof LGUI.settings === 'object', 'window.LGUI.settings 未挂载');
  return LGUI.settings;
}

/** 递归收集一个内容节点里的所有字符串（用于整体文案断言）。 */
function collectText(node) {
  const parts = [];
  const walk = (value) => {
    if (typeof value === 'string') {
      parts.push(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (value && typeof value === 'object') {
      Object.values(value).forEach(walk);
    }
  };
  walk(node);
  return parts.join('\n');
}

test('index.html：设置相关 id 齐全（§7.1）', () => {
  const missing = SETTINGS_IDS.filter((id) => tagById(HTML, id) === null);
  assert.deepEqual(missing, [], `缺少设置相关 id：${missing.join(', ')}`);
});

test('index.html：设置按钮 / 玻璃层 ARIA 与滑杆属性正确（§1）', () => {
  const trigger = tagById(HTML, 'open-settings');
  assert.ok(trigger, '缺少 #open-settings 按钮');
  assert.equal(attr(trigger, 'aria-haspopup'), 'dialog', '#open-settings aria-haspopup 应为 dialog');
  assert.equal(attr(trigger, 'aria-controls'), 'settings-view', '#open-settings aria-controls 应为 settings-view');
  assert.equal(attr(trigger, 'aria-expanded'), 'false', '#open-settings aria-expanded 应为 false');

  const view = tagById(HTML, 'settings-view');
  assert.ok(view, '缺少 #settings-view 覆盖层');
  assert.equal(hasBooleanAttr(view, 'hidden'), true, '#settings-view 默认应带 hidden');

  const shell = tagById(HTML, 'settings-shell');
  assert.ok(shell, '缺少 #settings-shell 玻璃表面');
  assert.equal(attr(shell, 'role'), 'dialog', '#settings-shell role 应为 dialog');
  assert.equal(attr(shell, 'aria-modal'), 'true', '#settings-shell aria-modal 应为 true');
  assert.equal(attr(shell, 'aria-labelledby'), 'settings-title', '#settings-shell aria-labelledby 应为 settings-title');

  const slider = tagById(HTML, 'glass-clarity');
  assert.ok(slider, '缺少 #glass-clarity 滑杆');
  assert.equal(attr(slider, 'min'), '0', '#glass-clarity min 应为 0');
  assert.equal(attr(slider, 'max'), '100', '#glass-clarity max 应为 100');
  assert.equal(attr(slider, 'step'), '1', '#glass-clarity step 应为 1');
  assert.equal(attr(slider, 'value'), '64', '#glass-clarity value 应为 64');

  // 玻璃配色：五个可切换的预设按钮，默认选中深海蓝。
  const themeIds = Object.keys(GLASS_THEMES);
  for (const id of themeIds) {
    const button = tagById(HTML, 'glass-theme-' + id);
    const block = buttonById(HTML, 'glass-theme-' + id);
    assert.ok(button, `缺少玻璃配色按钮 #glass-theme-${id}`);
    assert.equal(attr(button, 'data-glass-theme'), id, `#glass-theme-${id} 的 data-glass-theme 应为 ${id}`);
    assert.equal(attr(button, 'aria-pressed'), id === 'abyss' ? 'true' : 'false', `#glass-theme-${id} 初始 aria-pressed`);
    assert.ok(block.includes('settings-theme-swatch'), `#glass-theme-${id} 缺少玻璃色预览珠`);
    assert.ok(block.includes(GLASS_THEMES[id].label), `#glass-theme-${id} 缺少中文名称`);
  }
  const themeGroup = tagById(HTML, 'glass-themes');
  assert.equal(attr(themeGroup, 'role'), 'group', '#glass-themes 应为按钮组');
  assert.equal(attr(themeGroup, 'aria-labelledby'), 'glass-color-label', '#glass-themes 应关联配色标题');
  assert.equal((HTML.match(/class="settings-theme[ "]/g) || []).length, 5, '应有且仅有 5 个玻璃配色按钮');

  // 玻璃外观调节区：默认是一个折叠的 disclosure 按钮，清晰度与配色控件在可收放面板内。
  const adjust = tagById(HTML, 'glass-adjust');
  const toggle = tagById(HTML, 'glass-adjust-toggle');
  const panel = tagById(HTML, 'glass-adjust-panel');
  assert.ok(adjust && toggle && panel, '缺少玻璃外观可收放结构');
  assert.equal(attr(adjust, 'aria-labelledby'), 'glass-adjust-title');
  assert.equal(attr(toggle, 'aria-expanded'), 'false', '调节区默认应收起');
  assert.equal(attr(toggle, 'aria-controls'), 'glass-adjust-panel', '展开按钮应关联调节面板');
  assert.equal(hasBooleanAttr(panel, 'hidden'), true, '调节面板初始应有 hidden');
  const action = tagById(HTML, 'glass-adjust-action');
  assert.equal(attr(tagById(HTML, 'glass-adjust-clarity'), 'id'), 'glass-adjust-clarity');
  assert.equal(attr(tagById(HTML, 'glass-adjust-theme'), 'id'), 'glass-adjust-theme');
  assert.ok(action && HTML.includes('展开调节'), '折叠态应显示「展开调节」提示');
  assert.match(HTML.match(/<div id="glass-adjust-panel"[\s\S]*?<\/section>/)[0], /id="glass-clarity"[\s\S]*id="glass-themes"/, '清晰度与配色控件都应位于可收放面板内');
});

test('index.html：设置 DOM 位置符合 §1（按钮在 topbar-status 后、覆盖层在 live-region 前）', () => {
  const topbar = HTML.indexOf('id="topbar-status"');
  const trigger = HTML.indexOf('id="open-settings"');
  assert.ok(topbar >= 0, '缺少 #topbar-status');
  assert.ok(trigger > topbar, '#open-settings 应位于 #topbar-status 之后');

  const view = HTML.indexOf('id="settings-view"');
  const live = HTML.indexOf('id="live-region"');
  assert.ok(view >= 0 && live >= 0, '缺少 #settings-view 或 #live-region');
  assert.ok(view < live, '#settings-view 应位于 #live-region 之前');
});

test('index.html：脚本顺序与 §1.3 完全一致，且全部为本地经典脚本', () => {
  const srcs = [...HTML.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs, EXPECTED_SCRIPTS, '脚本顺序必须与 §1.3 完全一致');

  for (const rel of srcs) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `脚本不存在：${rel}`);
  }
  assert.equal(/<script[^>]*type="module"/.test(HTML), false, 'file:// 下不能用 type="module"');
  assert.equal(/<script[^>]*\b(defer|async)\b/.test(HTML), false, '脚本顺序敏感，不应 defer/async');
});

test('新脚本：无顶层 import/export、无 fetch/XHR、无外部 URL（§2）', () => {
  for (const rel of NEW_SCRIPTS) {
    assertFileExists(rel);
    const body = read(rel);
    assert.equal(/^\s*(import|export)\s/m.test(body), false, `${rel} 不应含顶层 import/export`);
    assert.equal(/\bfetch\s*\(/.test(body), false, `${rel} 不应使用 fetch`);
    assert.equal(/XMLHttpRequest/.test(body), false, `${rel} 不应使用 XHR`);
    // SVG 命名空间是标识符而不是网络依赖（settings.js 用 createElementNS 画示意图）
    const urls = (body.match(/https?:\/\/[^\s"'<>)]+/g) || [])
      .filter((url) => url !== 'http://www.w3.org/2000/svg');
    assert.deepEqual(urls, [], `${rel} 不应含外部 URL（SVG 命名空间标识符除外）`);
  }
});

test('settingsContent.js：固定三节、id 顺序与内容结构（§2）', () => {
  const content = loadContent();

  for (const key of ['eyebrow', 'title', 'lede', 'footer']) {
    assert.equal(typeof content[key], 'string', `content.${key} 应为字符串`);
    assert.ok(content[key].length > 0, `content.${key} 不应为空`);
  }

  assert.ok(Array.isArray(content.sections), 'content.sections 应为数组');
  assert.equal(content.sections.length, 3, 'content.sections 应恰好 3 节');
  assert.deepEqual(
    Array.from(content.sections, (section) => section.id),
    ['linear-regression', 'gradient-descent', 'how-this-lab'],
    '三节 id 顺序必须是 linear-regression / gradient-descent / how-this-lab',
  );

  for (const section of content.sections) {
    assert.ok(Array.isArray(section.paragraphs), `section ${section.id}.paragraphs 应为数组`);
    assert.ok(section.paragraphs.length >= 1, `section ${section.id} 至少要有 1 段 paragraphs`);
    for (const key of ['title', 'summary', 'shortTitle']) {
      assert.equal(typeof section[key], 'string', `section ${section.id}.${key} 应为字符串`);
      assert.ok(section[key].length > 0, `section ${section.id}.${key} 不应为空`);
    }
    // 每节一张示意图：kind 必须是 settings.js 认识的三种之一
    assert.ok(section.diagram && typeof section.diagram === 'object', `section ${section.id} 应有 diagram`);
    assert.ok(DIAGRAM_KINDS.includes(section.diagram.kind),
      `section ${section.id}.diagram.kind 应为 ${DIAGRAM_KINDS.join(' / ')} 之一，实际 ${section.diagram.kind}`);
    for (const key of ['alt', 'caption']) {
      assert.equal(typeof section.diagram[key], 'string', `section ${section.id}.diagram.${key} 应为字符串`);
      assert.ok(section.diagram[key].length > 0, `section ${section.id}.diagram.${key} 不应为空`);
    }
    for (const [i, formula] of (section.formulas || []).entries()) {
      assert.ok(formula && typeof formula === 'object', `section ${section.id}.formulas[${i}] 应为对象`);
      assert.equal(typeof formula.expr, 'string', `section ${section.id}.formulas[${i}].expr 应为字符串`);
      assert.ok(formula.expr.length > 0, `section ${section.id}.formulas[${i}].expr 不应为空`);
      assert.equal(typeof formula.note, 'string', `section ${section.id}.formulas[${i}].note 应为字符串`);
      assert.ok(formula.note.length > 0, `section ${section.id}.formulas[${i}].note 不应为空`);
    }
    for (const [i, point] of (section.points || []).entries()) {
      assert.equal(typeof point.label, 'string', `section ${section.id}.points[${i}].label 应为字符串`);
      assert.ok(point.label.length > 0, `section ${section.id}.points[${i}].label 不应为空`);
      assert.equal(typeof point.text, 'string', `section ${section.id}.points[${i}].text 应为字符串`);
      assert.ok(point.text.length > 0, `section ${section.id}.points[${i}].text 不应为空`);
    }
  }
});

test('settingsContent.js：数学口径 J、1/(2n)、∂J/∂k、∂J/∂b、−α、MSE = 2J、‖∇J‖（§2）', () => {
  const text = collectText(loadContent());

  assert.ok(text.includes('J'), '整体文案应出现 J');
  assert.match(text, /1\s*\/\s*\(\s*2\s*n\s*\)/, '整体文案应出现 1/(2n)');
  assert.match(text, /∂\s*J\s*\/\s*∂\s*k/, '整体文案应出现 ∂J/∂k');
  assert.match(text, /∂\s*J\s*\/\s*∂\s*b/, '整体文案应出现 ∂J/∂b');
  assert.ok(/[−–—-]\s*α/.test(text), '整体文案应出现 −α（允许 U+2212 / 连字符等变体）');
  assert.match(text, /MSE\s*=\s*2\s*J/, '整体文案应出现 MSE = 2J');
  assert.ok(/[‖|]{1,2}\s*∇\s*J\s*[‖|]{1,2}/.test(text), '整体文案应出现 ‖∇J‖（或 ||∇J|| 变体）');
});

test('settingsContent.js：how-this-lab 至少 8 条并覆盖本演示器八项原理（§2）', () => {
  const content = loadContent();
  const section = content.sections.find((item) => item.id === 'how-this-lab');
  assert.ok(section, '缺少 how-this-lab 节');
  assert.ok(Array.isArray(section.points), 'how-this-lab.points 应为数组');
  assert.ok(section.points.length >= 8, `how-this-lab.points 至少 8 条，实际 ${section.points.length}`);

  const text = collectText(section);
  const covers = (label, alternatives) => {
    assert.ok(
      alternatives.some((needle) => text.includes(needle)),
      `how-this-lab 未覆盖「${label}」，需包含其一：${alternatives.join(' / ')}`,
    );
  };

  covers('数据空间的残差平方块', ['残差平方', '残差的平方', '平方块', '误差平方']);
  covers('L(k) 截面抛物线', ['L(k)', 'L（k）', '截面', '切片']);
  covers('参数空间等高线与梯度箭头', ['等高线', '等值线', '等高']);
  covers('下降轨迹与迭代读数', ['轨迹', '下降路径', '迭代路径', '路径']);
  covers('局部最优（局部≠全局）', ['局部最优', '局部极小', '局部最小', '局部≠全局', '局部不等于全局']);
  covers('三维粒子实验', ['三维粒子', '三维', '3D', '粒子']);
  covers('可拖动的直线 / 起点', ['拖动', '拖拽', '手动拖', '拖']);

  const alphaScenarios = [
    { label: 'α=0.002 太慢', values: ['0.002'], behaviors: ['太慢', '缓慢', '太小', '慢'] },
    { label: 'α=0.10 刚好', values: ['0.10', '0.1'], behaviors: ['刚好', '合适', '正好', '适中'] },
    { label: 'α=0.23 震荡', values: ['0.23'], behaviors: ['震荡', '振荡', '来回', '摆动'] },
    { label: 'α=0.30 发散', values: ['0.30', '0.3'], behaviors: ['发散', '爆炸', '越来越远', '爆'] },
  ];
  for (const scenario of alphaScenarios) {
    assert.ok(
      scenario.values.some((value) => text.includes(value)),
      `how-this-lab 未覆盖 ${scenario.label} 的数值（需其一：${scenario.values.join(' / ')}）`,
    );
    assert.ok(
      scenario.behaviors.some((word) => text.includes(word)),
      `how-this-lab 未覆盖 ${scenario.label} 的行为描述（需其一：${scenario.behaviors.join(' / ')}）`,
    );
  }
});

test('settings.js：DEFAULT_CLARITY 与 clarityToVars 精确映射（§3.1）', () => {
  const api = loadSettingsApi();

  for (const name of ['clarityToVars', 'open', 'close', 'isOpen', 'getClarity', 'setClarity']) {
    assert.equal(typeof api[name], 'function', `api.${name} 应为函数`);
  }
  assert.equal(api.DEFAULT_CLARITY, 64, 'DEFAULT_CLARITY 应为 64');

  assert.deepEqual(plain(api.clarityToVars(0)), CLARITY_VARS[0], 'clarityToVars(0) 不符合 §3.1');
  assert.deepEqual(plain(api.clarityToVars(64)), CLARITY_VARS[64], 'clarityToVars(64) 不符合 §3.1');
  assert.deepEqual(plain(api.clarityToVars(100)), CLARITY_VARS[100], 'clarityToVars(100) 不符合 §3.1');

  assert.deepEqual(plain(api.clarityToVars(-5)), CLARITY_VARS[0], '越界 -5 应夹到 clarity 0 的映射');
  assert.deepEqual(plain(api.clarityToVars(999)), CLARITY_VARS[100], '越界 999 应夹到 clarity 100 的映射');

  for (const bad of ['x', NaN, Infinity, -Infinity, undefined]) {
    assert.deepEqual(
      plain(api.clarityToVars(bad)),
      CLARITY_VARS[64],
      `非有限数 ${String(bad)} 应按 64 的映射处理`,
    );
  }
});

test('settings.js：无 DOM 时 open/close/isOpen 不抛错（§3.1）', () => {
  const api = loadSettingsApi();

  assert.doesNotThrow(() => api.open(), '无 DOM 时 open() 不应抛错');
  assert.doesNotThrow(() => api.close(), '无 DOM 时 close() 不应抛错');
  assert.doesNotThrow(() => api.isOpen(), '无 DOM 时 isOpen() 不应抛错');
  assert.equal(api.isOpen(), false, '无 DOM 时 isOpen() 应返回 false');
});

test('settings.js：五套玻璃配色 → CSS 变量映射，非法值回退默认', () => {
  const api = loadSettingsApi();
  assert.equal(api.DEFAULT_THEME, 'abyss', 'DEFAULT_THEME 应为 abyss');
  assert.equal(api.THEME_STORAGE_KEY, 'lg.glassTheme.v1', '配色使用独立存储键，不破坏旧清晰度记忆');
  assert.deepEqual(plain(api.THEMES).map((item) => item.id), Object.keys(GLASS_THEMES), '配色顺序 / id 不符');
  assert.equal(typeof api.normalizeTheme, 'function');
  assert.equal(typeof api.themeToVars, 'function');

  for (const [id, expected] of Object.entries(GLASS_THEMES)) {
    assert.equal(api.normalizeTheme(id), id, `normalizeTheme(${id})`);
    assert.equal(api.normalizeTheme(`  ${id.toUpperCase()}  `), id, `normalizeTheme 应兼容首尾空格与大小写：${id}`);
    assert.deepEqual(plain(api.themeToVars(id)), { theme: id, ...expected }, `themeToVars(${id})`);
  }
  for (const bad of ['', 'neon', 'abyss;--x:y', null, undefined, 42, {}, []]) {
    assert.equal(api.normalizeTheme(bad), 'abyss', `非法配色 ${String(bad)} 应回退默认`);
    assert.deepEqual(plain(api.themeToVars(bad)), { theme: 'abyss', ...GLASS_THEMES.abyss }, `themeToVars 非法值 ${String(bad)}`);
  }
});

test('settings.js：无 DOM 时可读取 / 切换配色，且不抛错', () => {
  const api = loadSettingsApi();
  assert.equal(typeof api.getTheme, 'function');
  assert.equal(typeof api.setTheme, 'function');
  assert.equal(api.getTheme(), 'abyss', '初始应为默认配色');
  assert.equal(api.setTheme('mint'), 'mint');
  assert.equal(api.getTheme(), 'mint');
  assert.equal(api.setTheme('not-a-theme'), 'abyss', 'setTheme 非法值应回到默认');
  assert.doesNotThrow(() => api.setTheme('rose', { persist: false }));
});

test('settings.js：玻璃调节区默认收起，API 可展开 / 收起 / 切换（无 DOM 安全）', () => {
  const api = loadSettingsApi();
  for (const name of ['isGlassAdjustOpen', 'setGlassAdjustOpen', 'toggleGlassAdjust']) {
    assert.equal(typeof api[name], 'function', `api.${name} 应为函数`);
  }
  assert.equal(api.isGlassAdjustOpen(), false, '初始应为收起');
  assert.equal(api.setGlassAdjustOpen(true), true);
  assert.equal(api.isGlassAdjustOpen(), true);
  assert.equal(api.toggleGlassAdjust(), false, 'toggle 应收起');
  assert.equal(api.toggleGlassAdjust(), true, 'toggle 应展开');
  assert.equal(api.setGlassAdjustOpen(false), false);
  assert.equal(api.isGlassAdjustOpen(), false);
});

test('settingsContent.js：how-this-lab 每条都有可定位的 target（「去看 →」）', () => {
  const content = loadContent();
  const section = content.sections.find((item) => item.id === 'how-this-lab');
  assert.ok(section, '缺少 how-this-lab 节');

  for (const [i, point] of section.points.entries()) {
    const target = point.target;
    assert.ok(target && typeof target === 'object', `points[${i}]（${point.label}）应有 target 对象`);
    assert.equal(typeof target.point, 'string', `points[${i}].target.point 应为字符串`);
    assert.ok(target.point.length > 0, `points[${i}].target.point 不应为空`);
    if (target.view !== undefined) {
      assert.ok(['2d', '3d'].includes(target.view), `points[${i}].target.view 应为 2d / 3d`);
    }
    if (target.click !== undefined) {
      const clicks = Array.isArray(target.click) ? target.click : [target.click];
      assert.ok(clicks.length > 0 && clicks.every((id) => typeof id === 'string' && id.length > 0),
        `points[${i}].target.click 应为元素 id 或 id 数组`);
    }
  }

  // 映射到页面上的真实元素：这些 id / 选择器必须能在 index.html 里找到
  const ids = new Set([...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const classes = new Set([...HTML.matchAll(/\sclass="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)));
  for (const point of section.points) {
    const sel = point.target.point;
    if (sel.startsWith('.')) {
      assert.ok(classes.has(sel.slice(1)), `index.html 缺少 class ${sel}（${point.label}）`);
    } else {
      assert.ok(ids.has(sel), `index.html 缺少 id ${sel}（${point.label}）`);
    }
    const clicks = Array.isArray(point.target.click) ? point.target.click : (point.target.click ? [point.target.click] : []);
    for (const id of clicks) assert.ok(ids.has(id), `index.html 缺少 id ${id}（${point.label}）`);
  }
});

test('settings.js：scrimFor 给出随清晰度加深的底衬（越通透底衬越实）', () => {
  const api = loadSettingsApi();
  assert.equal(typeof api.scrimFor, 'function', 'api.scrimFor 应为函数');

  assert.deepEqual(plain(api.scrimFor(0)), { clarity: 0, scrim: 0.46, band: 0.3 }, 'scrimFor(0)');
  assert.deepEqual(plain(api.scrimFor(64)), { clarity: 64, scrim: 0.614, band: 0.582 }, 'scrimFor(64)');
  assert.deepEqual(plain(api.scrimFor(100)), { clarity: 100, scrim: 0.7, band: 0.74 }, 'scrimFor(100)');
  assert.deepEqual(plain(api.scrimFor(-5)), plain(api.scrimFor(0)), '越界应夹到 0');
  assert.deepEqual(plain(api.scrimFor(999)), plain(api.scrimFor(100)), '越界应夹到 100');
  assert.deepEqual(plain(api.scrimFor('x')), plain(api.scrimFor(64)), '非法值应按 64');
});

test('通透档对比度：面板底衬压在最亮背景上，正文仍 ≥ 4.5:1', () => {
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = (rgb) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  const over = (fg, a, bg) => fg.map((c, i) => a * c + (1 - a) * bg[i]);
  const contrast = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  const TEXT = { text2: hex('#A9B7C6'), data: hex('#4DD0E1'), param: hex('#FFB74D'), loss: hex('#A78BFA') };
  const SHELL = hex('#0C121A');
  const SCRIM = hex('#090E14');
  const TINT = 0.62; // 清晰度 100 时的 --glass-tint
  const BAND = 0.74; // 头部 / 底栏 / 目录
  const CARD = 0.7; // 章节卡 / 清晰度条

  // 页面里最亮的几种背景：琥珀按钮、等高线色带最亮端、纯白
  for (const bg of ['#FFB74D', '#FEF3C7', '#FFFFFF']) {
    const behind = over(SHELL, TINT, hex(bg));
    const band = over(SCRIM, BAND, behind);
    const card = over(SCRIM, CARD, behind);
    assert.ok(contrast(TEXT.text2, band) >= 4.5, `头部/底栏文字压在 ${bg} 上对比度不足`);
    assert.ok(contrast(TEXT.text2, card) >= 4.5, `正文压在 ${bg} 上对比度不足`);
    assert.ok(contrast(TEXT.data, card) >= 4.5, `数据色关键词压在 ${bg} 上对比度不足`);
    assert.ok(contrast(TEXT.param, card) >= 4.5, `参数色关键词压在 ${bg} 上对比度不足`);
    assert.ok(contrast(TEXT.loss, card) >= 4.5, `损失色关键词压在 ${bg} 上对比度不足`);
  }
});

test('五套玻璃配色在 100% 通透档：正文与主题强调文字对比度仍 ≥ 4.5:1', () => {
  const api = loadSettingsApi();
  const rgb = (csv) => csv.split(',').map((n) => Number(n.trim()));
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const over = (fg, a, bg) => fg.map((c, i) => a * c + (1 - a) * bg[i]);
  const contrast = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  const TEXT = hex('#A9B7C6');
  const TINT = 0.62; // 清晰度 100 时的 --glass-tint（由 clarityToVars(100) 给出）
  const BAND = 0.74;
  const CARD = 0.70;

  for (const id of Object.keys(GLASS_THEMES)) {
    const vars = api.themeToVars(id);
    assert.equal(api.clarityToVars(100).tint, TINT, '换配色不应改变清晰度映射');
    const shell = rgb(vars.surfaceRgb);
    const scrim = rgb(vars.scrimRgb);
    const accentBright = hex(vars.accentBright);
    for (const bg of ['#FFB74D', '#FEF3C7', '#FFFFFF']) {
      const behind = over(shell, TINT, hex(bg));
      const band = over(scrim, BAND, behind);
      const card = over(scrim, CARD, behind);
      assert.ok(contrast(TEXT, band) >= 4.5, `${id} 头部/底栏正文压在 ${bg} 上对比度不足`);
      assert.ok(contrast(TEXT, card) >= 4.5, `${id} 正文压在 ${bg} 上对比度不足`);
      assert.ok(contrast(accentBright, card) >= 4.5, `${id} 主题强调文字压在 ${bg} 上对比度不足`);
      assert.ok(contrast(accentBright, band) >= 4.5, `${id} 主题高亮压在最亮底衬上对比度不足`);
    }
  }
});

test('src/styles.css：玻璃层关键样式齐全（§4）', () => {
  assert.match(CSS, /\.settings-view\b/, 'styles.css 缺少 .settings-view');
  assert.match(CSS, /\.settings-shell\b/, 'styles.css 缺少 .settings-shell');
  assert.match(CSS, /backdrop-filter\s*:/, 'styles.css 缺少 backdrop-filter');
  assert.match(CSS, /var\(\s*--glass-blur/, 'styles.css 缺少 var(--glass-blur …)');
  assert.match(CSS, /body\.settings-open\b/, 'styles.css 缺少 body.settings-open');
  assert.match(
    CSS,
    /body\.settings-open[^{}]*\{[^{}]*overflow\s*:\s*hidden/,
    'body.settings-open 应设置 overflow: hidden',
  );
  assert.match(CSS, /var\(\s*--glass-scrim\b/, 'styles.css 缺少 var(--glass-scrim …)');
  assert.match(CSS, /var\(\s*--glass-scrim-band/, 'styles.css 缺少 var(--glass-scrim-band …)');
  assert.match(CSS, /\.settings-view\.is-closing\b/, 'styles.css 缺少关闭淡出 .settings-view.is-closing');
  assert.match(CSS, /\.settings-point-go\b/, 'styles.css 缺少「去看」按钮 .settings-point-go');
  assert.match(CSS, /\.is-pointed\b/, 'styles.css 缺少定位高亮 .is-pointed');
  assert.match(CSS, /\.settings-sum\b/, 'styles.css 缺少 Σ 上下限 .settings-sum');
  assert.match(CSS, /\.settings-figure\b/, 'styles.css 缺少示意图 .settings-figure');
  assert.match(CSS, /\.settings-kw-data\b/, 'styles.css 缺少关键词着色 .settings-kw-data');
  assert.match(CSS, /--glass-surface-rgb\s*:/, 'styles.css 缺少主题化的玻璃底色变量');
  assert.match(CSS, /--glass-scrim-rgb\s*:/, 'styles.css 缺少主题化的可读底衬变量');
  assert.match(CSS, /\.settings-theme\b/, 'styles.css 缺少玻璃配色按钮');
  assert.match(CSS, /\.settings-theme-swatch\b/, 'styles.css 缺少玻璃色预览珠');
  assert.match(CSS, /\.settings-theme\[aria-pressed="true"\]/, 'styles.css 缺少配色选中态');
  assert.match(CSS, /rgba\(var\(--glass-surface-rgb\), var\(--glass-tint/, '玻璃表面应由配色变量驱动并保留透明度');
  assert.match(CSS, /backdrop-filter\s*:\s*blur\(var\(--glass-blur/, '换色后仍应使用背景模糊');
  assert.match(CSS, /\.settings-glass-toggle\s*\{/, '缺少可收放摘要按钮 .settings-glass-toggle');
  assert.match(CSS, /\.settings-glass-toggle:focus-visible\s*\{/, '缺失摘要按钮的键盘焦点样式');
  assert.match(CSS, /\.settings-glass-panel\s*\{/, '缺少可收放面板 .settings-glass-panel');
  assert.match(CSS, /\.settings-glass-control\.is-open\s+\.settings-glass-toggle-chevron\s*\{[^}]*rotate\(180deg\)/s, '展开时箭头应旋转');
  assert.match(CSS, /\.settings-glass-toggle-summary\b/, '收起时应保留清晰度 / 配色摘要');
});
