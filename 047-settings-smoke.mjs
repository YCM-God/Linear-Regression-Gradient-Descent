/**
 * 设置玻璃层 · 浏览器验收（headless Edge + CDP，无第三方依赖）。
 *
 * 用法：
 *   node tests/settings-smoke.mjs
 *   # 也可以用环境变量验收单文件版：
 *   $env:LG_PAGE_URL="file:///.../linreg-gd-lab-standalone.html"
 *   $env:LG_ARTIFACT_PREFIX="standalone-"
 *   node tests/settings-smoke.mjs
 *
 * 检查：
 * 1) 初始隐藏；点 #open-settings 打开，焦点在关闭按钮，背景 .app inert，body.settings-open，aria-expanded=true；
 * 2) 玻璃清晰度：0 / 64 / 100 三档写出的 CSS 变量与预设同步，输出文本同步；
 * 3) 预设按钮、刷新后 localStorage 记忆；
 * 3c) 五套玻璃配色：切换底衬 / 光晕 / 强调色，保留背景模糊与噪点，刷新后仍记住；
 * 4) 打开时主演示暂停；Esc 关闭并把焦点还给触发按钮；点遮罩也能关；
 * 5) 三节内容 / 目录 / 公式 / 条目齐全；#settings 哈希可直接打开；
 * 6) 1280 与 390 宽度无横向滚动，截图落 tests/artifacts/；
 * 7) 无 console error、无未捕获异常、无外部网络请求。
 *
 * 退出码：0 = 全部通过；1 = 有失败项。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'tests', 'artifacts');
const PAGE_URL = process.env.LG_PAGE_URL ||
  `file:///${path.join(ROOT, 'index.html').replace(/\\/g, '/')}`;
const PREFIX = process.env.LG_ARTIFACT_PREFIX || 'settings-';
const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
];
const PORT = Number(process.env.LG_SETTINGS_PORT || 9413);

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail: detail === undefined ? '' : detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ` — ${detail}` : ''}`);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Client {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.handlers = new Map();
    ws.onmessage = (ev) => this.#onMessage(ev);
  }

  #onMessage(ev) {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
      const pending = this.pending.get(msg.id);
      if (!pending) return;
      this.pending.delete(msg.id);
      if (msg.error) pending.reject(new Error(`CDP ${msg.method || ''}: ${JSON.stringify(msg.error)}`));
      else pending.resolve(msg.result);
      return;
    }
    const handlers = this.handlers.get(msg.method);
    if (handlers) for (const fn of handlers) fn(msg.params);
  }

  send(method, params = {}) {
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event).add(fn);
  }

  waitFor(event, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.handlers.get(event).delete(handler);
        reject(new Error(`等待 ${event} 超时（${timeoutMs}ms）`));
      }, timeoutMs);
      const handler = (params) => {
        clearTimeout(timer);
        this.handlers.get(event).delete(handler);
        resolve(params);
      };
      this.on(event, handler);
    });
  }
}

function findBrowser() {
  const found = EDGE_CANDIDATES.find((p) => fs.existsSync(p));
  if (!found) throw new Error('未找到 Edge/Chrome 可执行文件');
  return found;
}

async function connect(url) {
  const browser = findBrowser();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-settings-'));
  const child = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--window-size=1280,900',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    url,
  ], { stdio: 'ignore' });

  let target = null;
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      target = list.find((t) => t.type === 'page' && t.url.startsWith('file://'));
      if (target) break;
    } catch { /* 浏览器还没起来 */ }
    await sleep(250);
  }
  if (!target) throw new Error('浏览器调试端口未就绪');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('WebSocket 连接失败'));
  });
  return { browser, child, profile, ws, client: new Client(ws) };
}

async function main() {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const session = await connect(PAGE_URL);
  const { client, child, profile } = session;

  const errors = [];
  const requests = [];
  client.on('Runtime.exceptionThrown', (p) => {
    errors.push(`未捕获异常：${p.exceptionDetails?.text} ${p.exceptionDetails?.exception?.description || ''}`.trim());
  });
  client.on('Runtime.consoleAPICalled', (p) => {
    if (p.type !== 'error') return;
    errors.push(`console.error：${p.args.map((a) => a.value ?? a.description).join(' ')}`);
  });
  client.on('Log.entryAdded', (p) => {
    if (p.entry?.level === 'error') errors.push(`日志错误：${p.entry.text} ${p.entry.url || ''}`.trim());
  });
  client.on('Network.requestWillBeSent', (p) => requests.push(p.request.url));

  await client.send('Runtime.enable');
  await client.send('Network.enable');
  await client.send('Page.enable');
  await client.send('Log.enable');

  const loaded = client.waitFor('Page.loadEventFired', 20000);
  await client.send('Page.reload', { ignoreCache: true });
  await loaded;
  await sleep(1200);

  async function evaluate(expression) {
    const res = await client.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`页面执行异常：${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result.value;
  }

  async function screenshot(name) {
    const shot = await client.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const file = path.join(ARTIFACTS, PREFIX + name);
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    return file;
  }

  await client.send('Page.navigate', { url: PAGE_URL });
  await sleep(1200);

  /* 0. 初始态 */
  const initial = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    return {
      viewHidden: q('settings-view').hidden,
      expanded: q('open-settings').getAttribute('aria-expanded'),
      hasApi: !!(window.LGUI && window.LGUI.settings),
      sections: q('settings-content').querySelectorAll('.settings-section').length,
      title: q('settings-title').textContent.trim(),
      clarity: q('glass-clarity').value,
    };
  })()`);
  check('设置层初始隐藏', initial.viewHidden === true && initial.expanded === 'false');
  check('settings API 已挂载', initial.hasApi === true);
  check('三节内容已渲染', initial.sections === 3, `sections=${initial.sections}`);
  await screenshot('trigger-1280.png');

  /* 1. 播放中打开 → 主演示暂停 */
  await evaluate(`document.getElementById('btn-play').click()`);
  await sleep(250);
  const opened = await evaluate(`(() => {
    document.getElementById('open-settings').click();
    const q = (id) => document.getElementById(id);
    const app = document.querySelector('.app');
    return {
      hidden: q('settings-view').hidden,
      expanded: q('open-settings').getAttribute('aria-expanded'),
      focus: document.activeElement && document.activeElement.id,
      inert: app.inert === true && app.hasAttribute('inert'),
      bodyLocked: document.body.classList.contains('settings-open'),
      overflow: getComputedStyle(document.body).overflow,
      playPressed: q('btn-play').getAttribute('aria-pressed'),
      pill: q('status-pill').textContent.trim(),
      role: q('settings-shell').getAttribute('role'),
      modal: q('settings-shell').getAttribute('aria-modal'),
      points: q('settings-content').querySelectorAll('.settings-point-label').length,
      formulas: q('settings-content').querySelectorAll('.settings-formula').length,
      navButtons: q('settings-nav').querySelectorAll('button').length,
      figures: q('settings-content').querySelectorAll('.settings-figure svg[role="img"]').length,
      sums: q('settings-content').querySelectorAll('.settings-sum').length,
      subsups: q('settings-content').querySelectorAll('.settings-formula-expr sub, .settings-formula-expr sup').length,
      keywords: q('settings-content').querySelectorAll('.settings-kw').length,
      goButtons: q('settings-content').querySelectorAll('.settings-point-go').length,
      labPoints: q('settings-sec-how-this-lab').querySelectorAll('.settings-point-label').length,
      swatches: document.querySelectorAll('.settings-preset-swatch').length,
      themeButtons: document.querySelectorAll('.settings-theme').length,
      themeSwatches: document.querySelectorAll('.settings-theme-swatch').length,
      endLabels: [...document.querySelectorAll('.settings-end')].map((el) => el.textContent.trim()).join('/'),
      ticks: document.querySelectorAll('.settings-ticks span').length,
      footer: q('settings-shell').querySelector('.settings-foot').textContent.replace(/\\s+/g, ' ').trim(),
      grain: getComputedStyle(q('settings-view')).getPropertyValue('--glass-grain').trim().slice(0, 22),
      adjustExpanded: q('glass-adjust-toggle').getAttribute('aria-expanded'),
      adjustPanelHidden: q('glass-adjust-panel').hidden,
      adjustOpenClass: q('glass-adjust').classList.contains('is-open'),
      adjustAction: q('glass-adjust-action').textContent.trim(),
      adjustSummary: q('glass-adjust-clarity').textContent.trim(),
      adjustThemeSummary: q('glass-adjust-theme').textContent.trim(),
      adjustToggleTitle: q('glass-adjust-title').textContent.trim(),
      adjustToggleHeight: Math.round(q('glass-adjust-toggle').getBoundingClientRect().height),
      bodyHeight: Math.round(document.querySelector('.settings-body').getBoundingClientRect().height),
      firstSectionVisible: (() => {
        const br = document.querySelector('.settings-body').getBoundingClientRect();
        const sr = q('settings-sec-linear-regression').getBoundingClientRect();
        return Math.round(Math.max(0, Math.min(br.bottom, sr.bottom) - Math.max(br.top, sr.top)));
      })(),
    };
  })()`);
  await sleep(200);
  const liveText = await evaluate(`document.getElementById('live-region').textContent.trim()`);
  check('点设置按钮打开', opened.hidden === false && opened.expanded === 'true');
  check('打开时焦点在对话框容器（不显示焦点环）', opened.focus === 'settings-shell', `focus=${opened.focus}`);
  check('打开时背景 inert + 锁滚动', opened.inert === true && opened.bodyLocked === true);
  check('打开时主演示暂停', opened.playPressed === 'false', `pill=${opened.pill}`);
  check('对话框语义正确', opened.role === 'dialog' && opened.modal === 'true');
  check('内容条目/公式/目录已渲染',
    opened.points >= 12 && opened.formulas >= 4 && opened.navButtons === 3,
    `points=${opened.points} formulas=${opened.formulas} nav=${opened.navButtons}`);
  check('三节各有一张 SVG 示意图', opened.figures === 3, `figures=${opened.figures}`);
  check('公式排版：Σ 上下限 + 真上下标', opened.sums >= 4 && opened.subsups >= 4,
    `sums=${opened.sums} sub/sup=${opened.subsups}`);
  check('关键词着色已生效', opened.keywords >= 20, `keywords=${opened.keywords}`);
  check('第三节每条都有「去看」按钮', opened.goButtons === 12 && opened.goButtons === opened.labPoints,
    `go=${opened.goButtons} labPoints=${opened.labPoints}`);
  check('清晰度控件细节：两端标识 / 刻度 / 预设色块',
    opened.endLabels === '磨砂/通透' && opened.ticks === 3 && opened.swatches === 3,
    `${opened.endLabels} ticks=${opened.ticks} swatches=${opened.swatches}`);
  check('玻璃配色控件：5 套配色按钮与 5 颗玻璃色预览珠',
    opened.themeButtons === 5 && opened.themeSwatches === 5,
    `buttons=${opened.themeButtons} swatches=${opened.themeSwatches}`);
  check('底栏是快捷键提示', /Esc/.test(opened.footer) && /跳到对应章节/.test(opened.footer) && /调清晰度/.test(opened.footer),
    opened.footer);
  check('细噪点已生成（data URL）', opened.grain.startsWith('url("data:image/png'), opened.grain);
  check('打开时读屏播报', /设置/.test(liveText), liveText);
  check('玻璃调节区默认收起：摘要条显示当前清晰度与配色，两个调节控件初始不可见',
    opened.adjustExpanded === 'false' && opened.adjustPanelHidden === true && opened.adjustOpenClass === false &&
    opened.adjustAction === '展开调节' && opened.adjustToggleTitle === '玻璃外观' &&
    opened.adjustSummary === '清晰度 64% · 标准玻璃' && opened.adjustThemeSummary === '配色 深海蓝' &&
    opened.adjustToggleHeight >= 44 && opened.adjustToggleHeight <= 72,
    JSON.stringify({ expanded: opened.adjustExpanded, hidden: opened.adjustPanelHidden, action: opened.adjustAction, summary: opened.adjustSummary, theme: opened.adjustThemeSummary, toggleH: opened.adjustToggleHeight }));
  check('默认收起让出空间：介绍区高度充足，第一节讲解在可视区内露出主体',
    opened.bodyHeight >= 440 && opened.firstSectionVisible >= 400,
    JSON.stringify({ bodyHeight: opened.bodyHeight, firstSectionVisible: opened.firstSectionVisible }));

  await screenshot('open-1280.png');

  /* 1b. 点摘要条展开：清晰度 / 配色可见，可再次收起 */
  const expanded = await evaluate(`(() => {
    const toggle = document.getElementById('glass-adjust-toggle');
    toggle.focus();
    toggle.click();
    const q = (id) => document.getElementById(id);
    const body = document.querySelector('.settings-body');
    const panel = q('glass-adjust-panel');
    return {
      expanded: toggle.getAttribute('aria-expanded'),
      panelHidden: panel.hidden,
      openClass: q('glass-adjust').classList.contains('is-open'),
      action: q('glass-adjust-action').textContent.trim(),
      panelHeight: Math.round(panel.getBoundingClientRect().height),
      bodyHeight: Math.round(body.getBoundingClientRect().height),
      sliderVisible: q('glass-clarity').getClientRects().length > 0,
      themesVisible: q('glass-themes').getClientRects().length > 0,
      focusKept: document.activeElement && document.activeElement.id,
      summaryStillValid: q('glass-adjust-clarity').textContent.trim() === '清晰度 64% · 标准玻璃' && q('glass-adjust-theme').textContent.trim() === '配色 深海蓝',
    };
  })()`);
  await sleep(240);
  const expandedLive = await evaluate(`document.getElementById('live-region').textContent.trim()`);
  check('点摘要条展开：aria-expanded=true、面板可见、清晰度与配色两组控件都可操作',
    expanded.expanded === 'true' && expanded.panelHidden === false && expanded.openClass === true &&
    expanded.action === '收起调节' && expanded.panelHeight >= 180 && expanded.sliderVisible && expanded.themesVisible &&
    expanded.focusKept === 'glass-adjust-toggle' && expanded.summaryStillValid,
    JSON.stringify(expanded));
  check('展开调节时介绍区让位（正文区变矮），读屏播报展开状态',
    expanded.bodyHeight < opened.bodyHeight - 80 && /已展开玻璃外观调节/.test(expandedLive),
    JSON.stringify({ collapsedBody: opened.bodyHeight, expandedBody: expanded.bodyHeight, live: expandedLive }));
  // 清除测试里手动 focus() 留下的键盘焦点环，让截图只展示真实鼠标点按后的视觉。
  await evaluate(`document.getElementById('glass-adjust-toggle').blur()`);
  await sleep(80);
  await screenshot('expanded-1280.png');

  /* 2. 清晰度映射 + 预设 */
  async function setClarity(value) {
    return evaluate(`(() => {
      const input = document.getElementById('glass-clarity');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, '${value}');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const view = document.getElementById('settings-view');
      const cs = getComputedStyle(view);
      return {
        value: input.value,
        output: document.getElementById('glass-clarity-pct').textContent.trim(),
        tier: document.getElementById('glass-clarity-tier').textContent.trim(),
        valuetext: input.getAttribute('aria-valuetext'),
        blur: cs.getPropertyValue('--glass-blur').trim(),
        tint: cs.getPropertyValue('--glass-tint').trim(),
        sat: cs.getPropertyValue('--glass-saturate').trim(),
        scrim: cs.getPropertyValue('--glass-scrim').trim(),
        band: cs.getPropertyValue('--glass-scrim-band').trim(),
        dataset: view.dataset.clarity,
        pressed: [...document.querySelectorAll('.settings-preset')].map((b) => b.id + ':' + b.getAttribute('aria-pressed')),
      };
    })()`);
  }

  const frosted = await setClarity(0);
  check('清晰度 0：blur=24px / tint=0.9 / sat=1.15',
    frosted.value === '0' && frosted.blur === '24px' && frosted.tint === '0.9' && frosted.sat === '1.15',
    JSON.stringify(frosted));
  check('清晰度 0：输出同步、无预设被误选中',
    frosted.output === '0%' && frosted.tier === '磨砂' && frosted.pressed.every((p) => p.endsWith(':false')),
    frosted.output + ' ' + frosted.tier + ' / ' + frosted.pressed.join(','));

  const clear = await setClarity(100);
  check('清晰度 100：blur=0px / tint=0.62 / sat=1.5',
    clear.value === '100' && clear.blur === '0px' && clear.tint === '0.62' && clear.sat === '1.5',
    JSON.stringify(clear));
  check('清晰度 100：仅「通透」高亮',
    clear.output === '100%' && clear.tier === '通透' &&
    clear.pressed.join(',') === 'glass-preset-frosted:false,glass-preset-standard:false,glass-preset-clear:true',
    clear.output + ' ' + clear.tier + ' / ' + clear.pressed.join(','));
  check('通透档底衬加深：scrim=0.7 / band=0.74',
    clear.scrim === '0.7' && clear.band === '0.74' && frosted.scrim === '0.46' && frosted.band === '0.3',
    `100: ${clear.scrim}/${clear.band} · 0: ${frosted.scrim}/${frosted.band}`);
  await sleep(250);
  await screenshot('clear-1280.png');

  const preset = await evaluate(`(() => {
    document.getElementById('glass-preset-frosted').click();
    const input = document.getElementById('glass-clarity');
    return {
      value: input.value,
      blur: getComputedStyle(document.getElementById('settings-view')).getPropertyValue('--glass-blur').trim(),
      pressed: document.getElementById('glass-preset-frosted').getAttribute('aria-pressed'),
    };
  })()`);
  check('点「磨砂」预设 → 18% 且变量更新',
    preset.value === '18' && preset.blur !== '0px' && preset.pressed === 'true', JSON.stringify(preset));

  /* 3a. 玻璃配色：换色时玻璃仍保留模糊 / 通透 / 噪点；五套配色逐一验证 */
  const expectedThemes = {
    abyss: { label: '深海蓝', surface: '12, 18, 26', scrim: '9, 14, 20', accent: '#4DD0E1', bright: '#67E8F9', glowA: '77, 208, 225', glowB: '167, 139, 250' },
    mint: { label: '薄荷绿', surface: '9, 25, 23', scrim: '5, 17, 16', accent: '#5EEAD4', bright: '#99F6E4', glowA: '52, 211, 153', glowB: '45, 212, 191' },
    violet: { label: '暮光紫', surface: '20, 14, 34', scrim: '13, 9, 25', accent: '#C4B5FD', bright: '#DDD6FE', glowA: '167, 139, 250', glowB: '232, 121, 249' },
    rose: { label: '玫瑰粉', surface: '30, 15, 24', scrim: '21, 10, 17', accent: '#FDA4AF', bright: '#FECDD3', glowA: '251, 113, 133', glowB: '255, 146, 110' },
    amber: { label: '琥珀金', surface: '27, 20, 11', scrim: '18, 13, 7', accent: '#FCD34D', bright: '#FEF08A', glowA: '251, 191, 36', glowB: '249, 115, 22' },
  };
  const readThemeState = () => evaluate(`(() => {
    const view = document.getElementById('settings-view');
    const cs = getComputedStyle(view);
    const shell = getComputedStyle(document.getElementById('settings-shell'));
    return {
      theme: view.getAttribute('data-glass-theme'),
      surface: cs.getPropertyValue('--glass-surface-rgb').trim(),
      scrim: cs.getPropertyValue('--glass-scrim-rgb').trim(),
      accent: cs.getPropertyValue('--glass-accent').trim(),
      bright: cs.getPropertyValue('--glass-accent-bright').trim(),
      glowA: cs.getPropertyValue('--glass-glow-a-rgb').trim(),
      glowB: cs.getPropertyValue('--glass-glow-b-rgb').trim(),
      name: document.getElementById('glass-theme-name').textContent.trim(),
      pressed: [...document.querySelectorAll('.settings-theme')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.id),
      stored: localStorage.getItem('lg.glassTheme.v1'),
      shellBg: shell.backgroundColor,
      blur: shell.backdropFilter || shell.webkitBackdropFilter || '',
      grain: cs.getPropertyValue('--glass-grain').trim().slice(0, 26),
    };
  })()`);
  await evaluate(`window.LGUI.settings.setClarity(64)`);
  await sleep(300);
  const defaultGlass = await readThemeState();
  check('玻璃配色默认「深海蓝」：旧观感与可读底衬保持默认',
    defaultGlass.theme === 'abyss' && defaultGlass.name === '深海蓝' && defaultGlass.surface === expectedThemes.abyss.surface &&
    defaultGlass.pressed.join(',') === 'glass-theme-abyss' && defaultGlass.stored === null,
    JSON.stringify(defaultGlass));
  check('默认玻璃开启真实背景模糊并带运行时噪点',
    /blur\(8\.6px\)/.test(defaultGlass.blur) && /saturate\(1\.37\)/.test(defaultGlass.blur) && defaultGlass.grain.startsWith('url("data:image/png'),
    `blur=${defaultGlass.blur} grain=${defaultGlass.grain}`);

  for (const [id, expected] of Object.entries(expectedThemes)) {
    const click = await evaluate(`(() => {
      const btn = document.getElementById('glass-theme-${id}');
      btn.click();
      return { id: btn.id };
    })()`);
    await sleep(320);
    const state = await readThemeState();
    await sleep(60);
    const live = await evaluate(`document.getElementById('live-region').textContent.trim()`);
    const ok = click.id === `glass-theme-${id}` && state.theme === id && state.name === expected.label &&
      state.surface === expected.surface && state.scrim === expected.scrim && state.accent === expected.accent &&
      state.bright === expected.bright && state.glowA === expected.glowA && state.glowB === expected.glowB &&
      state.pressed.join(',') === `glass-theme-${id}` && state.stored === id && state.shellBg.startsWith(`rgba(${expected.surface},`) &&
      state.blur === defaultGlass.blur && /blur\(8\.6px\)/.test(state.blur) && state.grain === defaultGlass.grain &&
      live.includes(expected.label);
    check(`玻璃配色「${expected.label}」：底衬 / 光晕 / 强调色生效，模糊与噪点保持，读屏播报同步`, ok,
      JSON.stringify({ ...state, live, expected }));
    await screenshot(`theme-${id}-1280.png`);
    await sleep(240);
  }

  // 选一个非默认色、恢复 18% 清晰度，供下一步验证两个偏好互不覆盖、都能跨刷新保留。
  await evaluate(`(() => {
    document.getElementById('glass-theme-rose').click();
    window.LGUI.settings.setClarity(18);
  })()`);
  await sleep(260);

  const collapsedAgain = await evaluate(`(() => {
    const toggle = document.getElementById('glass-adjust-toggle');
    toggle.click();
    const q = (id) => document.getElementById(id);
    return {
      expanded: toggle.getAttribute('aria-expanded'),
      panelHidden: q('glass-adjust-panel').hidden,
      openClass: q('glass-adjust').classList.contains('is-open'),
      action: q('glass-adjust-action').textContent.trim(),
      summary: q('glass-adjust-clarity').textContent.trim(),
      themeSummary: q('glass-adjust-theme').textContent.trim(),
      bodyHeight: Math.round(document.querySelector('.settings-body').getBoundingClientRect().height),
      themeKept: q('settings-view').getAttribute('data-glass-theme'),
    };
  })()`);
  await sleep(180);
  const collapsedLive = await evaluate(`document.getElementById('live-region').textContent.trim()`);
  check('调完再点摘要条收起：立即还回正文空间，摘要实时显示 18% 磨砂玻璃与玫瑰粉',
    collapsedAgain.expanded === 'false' && collapsedAgain.panelHidden === true && collapsedAgain.openClass === false &&
    collapsedAgain.action === '展开调节' && collapsedAgain.summary === '清晰度 18% · 磨砂玻璃' &&
    collapsedAgain.themeSummary === '配色 玫瑰粉' && collapsedAgain.themeKept === 'rose' &&
    Math.abs(collapsedAgain.bodyHeight - opened.bodyHeight) <= 10 && /已收起玻璃外观调节/.test(collapsedLive),
    JSON.stringify({ ...collapsedAgain, live: collapsedLive }));
  await screenshot('collapsed-after-adjust-1280.png');

  /* 3. 刷新后记住清晰度与配色 */
  const reloaded = client.waitFor('Page.loadEventFired', 20000);
  await client.send('Page.reload', { ignoreCache: true });
  await reloaded;
  await sleep(1000);
  const persisted = await evaluate(`(() => ({
    value: document.getElementById('glass-clarity').value,
    hidden: document.getElementById('settings-view').hidden,
    blur: getComputedStyle(document.getElementById('settings-view')).getPropertyValue('--glass-blur').trim(),
    theme: document.getElementById('settings-view').getAttribute('data-glass-theme'),
    name: document.getElementById('glass-theme-name').textContent.trim(),
    accent: getComputedStyle(document.getElementById('settings-view')).getPropertyValue('--glass-accent-bright').trim(),
    storedTheme: localStorage.getItem('lg.glassTheme.v1'),
    pressed: [...document.querySelectorAll('.settings-theme')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.id),
    adjustExpanded: document.getElementById('glass-adjust-toggle').getAttribute('aria-expanded'),
    adjustPanelHidden: document.getElementById('glass-adjust-panel').hidden,
    adjustSummary: document.getElementById('glass-adjust-clarity').textContent.trim(),
    adjustThemeSummary: document.getElementById('glass-adjust-theme').textContent.trim(),
  }))()`);
  check('刷新后同时记住清晰度 18% 与玻璃配色「玫瑰粉」',
    persisted.value === '18' && persisted.blur !== '0px' && persisted.theme === 'rose' && persisted.name === '玫瑰粉' &&
    persisted.accent === expectedThemes.rose.bright && persisted.storedTheme === 'rose' && persisted.pressed.join(',') === 'glass-theme-rose' &&
    persisted.adjustSummary === '清晰度 18% · 磨砂玻璃' && persisted.adjustThemeSummary === '配色 玫瑰粉',
    JSON.stringify(persisted));

  /* 3b. 「恢复默认」 */
  const reset = await evaluate(`(() => {
    window.LGUI.settings.setClarity(30);
    const btn = document.getElementById('glass-clarity-reset');
    const enabled = !btn.disabled;
    btn.click();
    return {
      enabled,
      value: document.getElementById('glass-clarity').value,
      disabledAfter: btn.disabled,
      tier: document.getElementById('glass-clarity-tier').textContent.trim(),
      themeKept: document.getElementById('settings-view').getAttribute('data-glass-theme'),
      summary: document.getElementById('glass-adjust-clarity').textContent.trim(),
      themeSummary: document.getElementById('glass-adjust-theme').textContent.trim(),
      collapsedAfter: document.getElementById('glass-adjust-toggle').getAttribute('aria-expanded') === 'false' && document.getElementById('glass-adjust-panel').hidden,
    };
  })()`);
  check('刷新后调节区复位为收起；清晰度「恢复默认」回到 64% 并同步摘要，不误改玻璃配色',
    persisted.adjustExpanded === 'false' && persisted.adjustPanelHidden === true &&
    reset.enabled && reset.value === '64' && reset.disabledAfter && reset.tier === '标准' && reset.themeKept === 'rose' &&
    reset.summary === '清晰度 64% · 标准玻璃' && reset.themeSummary === '配色 玫瑰粉' && reset.collapsedAfter,
    JSON.stringify({ persistedExpand: persisted.adjustExpanded, persistedPanelHidden: persisted.adjustPanelHidden, ...reset }));

  /* 4. Esc 关闭（120ms 淡出），焦点归还 */
  await evaluate(`document.getElementById('open-settings').click()`);
  await sleep(250);
  const closing = await evaluate(`(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const view = document.getElementById('settings-view');
    return { closing: view.classList.contains('is-closing'), hidden: view.hidden };
  })()`);
  await sleep(300);
  const afterEsc = await evaluate(`(() => {
    const view = document.getElementById('settings-view');
    const app = document.querySelector('.app');
    return {
      hidden: view.hidden,
      closing: view.classList.contains('is-closing'),
      expanded: document.getElementById('open-settings').getAttribute('aria-expanded'),
      focus: document.activeElement && document.activeElement.id,
      inert: app.hasAttribute('inert'),
      locked: document.body.classList.contains('settings-open'),
    };
  })()`);
  check('Esc 关闭：先淡出再隐藏，并还原焦点/背景',
    closing.closing === true && closing.hidden === false &&
    afterEsc.hidden === true && afterEsc.closing === false && afterEsc.expanded === 'false' &&
    afterEsc.focus === 'open-settings' && afterEsc.inert === false && afterEsc.locked === false,
    JSON.stringify({ closing, afterEsc }));

  /* 5. 点遮罩关闭 */
  await evaluate(`document.getElementById('open-settings').click()`);
  await sleep(200);
  await evaluate(`document.querySelector('[data-settings-close]').click()`);
  await sleep(300);
  const afterBackdrop = await evaluate(`document.getElementById('settings-view').hidden`);
  check('点遮罩关闭', afterBackdrop === true);

  async function waitFor(expression, timeoutMs = 3000) {
    for (let i = 0; i < Math.ceil(timeoutMs / 100); i += 1) {
      if (await evaluate(expression)) return true;
      await sleep(100);
    }
    return false;
  }

  /** 章节对齐到滚动区顶部时的 scrollTop（不随当前滚动位置变化）。 */
  const sectionScrollTarget = (id) => evaluate(`(() => {
    const b = document.querySelector('.settings-body');
    const s = document.getElementById('${id}');
    return Math.round(s.getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop);
  })()`);
  const waitScrollTo = (target) =>
    waitFor(`Math.abs(document.querySelector('.settings-body').scrollTop - ${target}) <= 2`, 5000);

  /* 6. 目录跳转（平滑滚动，等滚到第三节顶部） */
  const jumped = await evaluate(`(() => {
    document.getElementById('open-settings').click();
    const body = document.querySelector('.settings-body');
    const before = body.scrollTop;
    document.querySelectorAll('#settings-nav button')[2].click();
    return { before };
  })()`);
  await waitScrollTo(await sectionScrollTarget('settings-sec-how-this-lab'));
  await waitFor(`document.querySelectorAll('#settings-nav button')[2].getAttribute('aria-current') === 'true'`);
  const scrollAfter = await evaluate(`(() => ({
    top: document.querySelector('.settings-body').scrollTop,
    current: [...document.querySelectorAll('#settings-nav button')].map((b) => b.getAttribute('aria-current') || '-'),
  }))()`);
  check('目录跳转到第三节',
    scrollAfter.top > jumped.before && scrollAfter.current.join(',') === '-,-,true',
    `scrollTop=${Math.round(scrollAfter.top)} current=${scrollAfter.current.join(',')}`);
  await sleep(250);
  await screenshot('section3-1280.png');

  /* 6b. 目录随滚动联动 */
  await evaluate(`document.querySelector('.settings-body').scrollTop = 0`);
  await waitFor(`document.querySelectorAll('#settings-nav button')[0].getAttribute('aria-current') === 'true'`);
  const spyTop = await evaluate(`[...document.querySelectorAll('#settings-nav button')].map((b) => b.getAttribute('aria-current') || '-')`);
  check('滚回顶部后目录回到第一节', spyTop.join(',') === 'true,-,-', spyTop.join(','));

  /* 6c. 面板内快捷键：2 跳章节、] / [ 调清晰度 */
  const beforeKeys = await evaluate(`Number(document.getElementById('glass-clarity').value)`);
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }))`);
  // 平滑滚动时长随距离与机器负载变化：等滚到第二节顶部再读目录
  await waitScrollTo(await sectionScrollTarget('settings-sec-gradient-descent'));
  await waitFor(`document.querySelectorAll('#settings-nav button')[1].getAttribute('aria-current') === 'true'`);
  const keyTwo = await evaluate(`(() => ({
    nav: [...document.querySelectorAll('#settings-nav button')].map((b) => b.getAttribute('aria-current') || '-').join(','),
    top: Math.round(document.querySelector('.settings-body').scrollTop),
  }))()`);
  const afterBracket = await evaluate(`(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ']', bubbles: true }));
    const up = Number(document.getElementById('glass-clarity').value);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
    return { up, back: Number(document.getElementById('glass-clarity').value) };
  })()`);
  check('面板内快捷键：2 跳到第二节、] 加 5、[ 减 5',
    keyTwo.nav === '-,true,-' && afterBracket.up === beforeKeys + 5 && afterBracket.back === beforeKeys,
    `nav=${keyTwo.nav} top=${keyTwo.top} ${beforeKeys}→${afterBracket.up}→${afterBracket.back}`);
  await sleep(250);
  await screenshot('section2-1280.png');
  await evaluate(`document.querySelector('.settings-body').scrollTop += 430`);
  await sleep(300);
  await screenshot('formulas-1280.png');

  /* 7. 390 宽移动端 */
  await evaluate(`(() => {
    window.LGUI.settings.setClarity(64);
    const body = document.querySelector('.settings-body');
    body.scrollTop = 0;
    body.scrollLeft = 0;
  })()`);
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await sleep(500);
  const mobile = await evaluate(`(() => {
    const doc = document.documentElement;
    const shell = document.getElementById('settings-shell').getBoundingClientRect();
    const body = document.querySelector('.settings-body');
    const content = document.getElementById('settings-content');
    const section = content.querySelector('.settings-section');
    const rect = (el) => { const r = el.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; };
    return {
      overflowX: doc.scrollWidth - doc.clientWidth,
      shellWidth: Math.round(shell.width),
      viewport: doc.clientWidth,
      shellRight: Math.round(shell.right),
      visible: !document.getElementById('settings-view').hidden,
      bodyScroll: body.scrollLeft,
      bodyOverflow: body.scrollWidth - body.clientWidth,
      contentOverflow: content.scrollWidth - content.clientWidth,
      bodyRect: rect(body),
      contentRect: rect(content),
      sectionRect: rect(section),
    };
  })()`);
  check('390 宽：无横向滚动、玻璃层在视口内',
    mobile.visible && mobile.overflowX <= 1 && mobile.shellWidth <= mobile.viewport &&
    mobile.shellRight <= mobile.viewport + 1, JSON.stringify(mobile));
  check('390 宽：内容不横向溢出',
    mobile.bodyOverflow <= 1 && mobile.contentOverflow <= 1 && mobile.bodyScroll <= 1 &&
    mobile.sectionRect.r <= mobile.bodyRect.r + 1,
    JSON.stringify({ bodyOverflow: mobile.bodyOverflow, contentOverflow: mobile.contentOverflow, bodyScroll: mobile.bodyScroll, section: mobile.sectionRect, body: mobile.bodyRect }));
  await screenshot('open-390.png');

  /* 7a. 390 宽：摘要条不挤爆顶栏或正文；展开后所有控件仍不横向溢出。 */
  const mobileCollapsed = await evaluate(`(() => {
    const toggle = document.getElementById('glass-adjust-toggle');
    const tr = toggle.getBoundingClientRect();
    const copy = toggle.querySelector('.settings-glass-toggle-copy').getBoundingClientRect();
    const action = toggle.querySelector('.settings-glass-toggle-action').getBoundingClientRect();
    return {
      expanded: toggle.getAttribute('aria-expanded'), panelHidden: document.getElementById('glass-adjust-panel').hidden,
      toggleLeft: Math.round(tr.left), toggleRight: Math.round(tr.right), copyWidth: Math.round(copy.width), actionWidth: Math.round(action.width),
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      summary: document.getElementById('glass-adjust-clarity').textContent.trim(),
      themeSummary: document.getElementById('glass-adjust-theme').textContent.trim(),
      title: document.getElementById('glass-adjust-title').textContent.trim(),
    };
  })()`);
  check('390 宽收起态：摘要条在视口内、不横向溢出，清晰度与配色仍可辨认',
    mobileCollapsed.expanded === 'false' && mobileCollapsed.panelHidden === true &&
    mobileCollapsed.toggleLeft >= 0 && mobileCollapsed.toggleRight <= 374 && mobileCollapsed.copyWidth >= 140 &&
    mobileCollapsed.actionWidth >= 50 && mobileCollapsed.docOverflow <= 1 &&
    mobileCollapsed.summary === '清晰度 64% · 标准玻璃' && mobileCollapsed.themeSummary === '配色 玫瑰粉' && mobileCollapsed.title === '玻璃外观',
    JSON.stringify(mobileCollapsed));

  await evaluate(`document.getElementById('glass-adjust-toggle').click()`);
  await sleep(320);
  const mobileExpanded = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const shell = q('settings-shell').getBoundingClientRect();
    const panel = q('glass-adjust-panel');
    const pr = panel.getBoundingClientRect();
    const themes = q('glass-themes');
    const tr = themes.getBoundingClientRect();
    const body = document.querySelector('.settings-body').getBoundingClientRect();
    return {
      expanded: q('glass-adjust-toggle').getAttribute('aria-expanded'), panelHidden: panel.hidden,
      action: q('glass-adjust-action').textContent.trim(),
      panelWidth: Math.round(pr.width), panelRight: Math.round(pr.right), shellRight: Math.round(shell.right),
      panelOverflow: panel.scrollWidth - panel.clientWidth, themesOverflow: themes.scrollWidth - themes.clientWidth,
      themesLeft: Math.round(tr.left), themesRight: Math.round(tr.right), panelLeft: Math.round(pr.left),
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      panelHeight: Math.round(pr.height), bodyHeight: Math.round(body.height),
      sliderWidth: Math.round(q('glass-clarity').getBoundingClientRect().width),
      themeCount: themes.querySelectorAll('.settings-theme').length,
    };
  })()`);
  await screenshot('expanded-390.png');
  check('390 宽展开态：清晰度滑杆与 5 套配色全部在面板内，无横向溢出，正文区仍可用',
    mobileExpanded.expanded === 'true' && mobileExpanded.panelHidden === false && mobileExpanded.action === '收起调节' &&
    mobileExpanded.panelRight <= mobileExpanded.shellRight + 1 && mobileExpanded.panelOverflow <= 1 && mobileExpanded.themesOverflow <= 1 &&
    mobileExpanded.docOverflow <= 1 && mobileExpanded.themesLeft >= mobileExpanded.panelLeft - 1 && mobileExpanded.themesRight <= mobileExpanded.panelRight + 1 &&
    mobileExpanded.panelHeight >= 240 && mobileExpanded.bodyHeight >= 80 && mobileExpanded.sliderWidth >= 150 && mobileExpanded.themeCount === 5,
    JSON.stringify(mobileExpanded));
  await evaluate(`document.getElementById('glass-adjust-toggle').click()`);
  await sleep(260);
  const mobileClosedAgain = await evaluate(`(() => ({
    expanded: document.getElementById('glass-adjust-toggle').getAttribute('aria-expanded'),
    panelHidden: document.getElementById('glass-adjust-panel').hidden,
    bodyHeight: Math.round(document.querySelector('.settings-body').getBoundingClientRect().height),
  }))()`);
  check('390 宽再次收起：面板隐藏、介绍区高度恢复',
    mobileClosedAgain.expanded === 'false' && mobileClosedAgain.panelHidden === true && mobileClosedAgain.bodyHeight > mobileExpanded.bodyHeight + 120,
    JSON.stringify({ before: mobileExpanded.bodyHeight, after: mobileClosedAgain }));
  await client.send('Emulation.clearDeviceMetricsOverride');

  /* 7b. 900 宽：正文列保留可读行宽 */
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 900, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await sleep(400);
  const tablet = await evaluate(`(() => {
    const content = document.getElementById('settings-content');
    const section = content.querySelector('.settings-section');
    const para = section.querySelector('.settings-para');
    const cs = getComputedStyle(content);
    const range = document.createRange();
    range.selectNodeContents(para);
    const lineCount = Math.round(range.getBoundingClientRect().height / parseFloat(getComputedStyle(para).lineHeight));
    return { maxWidth: cs.maxWidth, width: Math.round(content.getBoundingClientRect().width), lineCount };
  })()`);
  check('900 宽：正文列限宽 720px（行宽可读）',
    tablet.maxWidth === '720px' && tablet.width <= 721 && tablet.lineCount >= 2, JSON.stringify(tablet));
  await client.send('Emulation.clearDeviceMetricsOverride');

  /* 8. #settings 哈希直接打开 */
  await client.send('Page.navigate', { url: PAGE_URL + '#settings' });
  await sleep(1400);
  const hashed = await evaluate(`(() => ({
    hidden: document.getElementById('settings-view').hidden,
    expanded: document.getElementById('open-settings').getAttribute('aria-expanded'),
    adjustExpanded: document.getElementById('glass-adjust-toggle').getAttribute('aria-expanded'),
    adjustPanelHidden: document.getElementById('glass-adjust-panel').hidden,
  }))()`);
  check('#settings 直接打开，调节区同样默认收起',
    hashed.hidden === false && hashed.expanded === 'true' && hashed.adjustExpanded === 'false' && hashed.adjustPanelHidden === true,
    JSON.stringify(hashed));

  /* 10. 「去看 →」：关掉设置层并定位到页面元素 */
  const goState = () => evaluate(`(() => ({
    hidden: document.getElementById('settings-view').hidden,
    view3d: document.body.classList.contains('view-3d'),
    zoomed: document.getElementById('data-panel').classList.contains('is-zoomed'),
    ncOpen: !document.getElementById('nc-panel').hidden,
    pointed: [...document.querySelectorAll('.is-pointed')].map((el) => el.id),
    live: document.getElementById('live-region').textContent.trim(),
  }))()`);
  const clickGo = (name) => evaluate(`(() => {
    const btn = [...document.querySelectorAll('.settings-point-go')]
      .find((b) => (b.getAttribute('aria-label') || '').includes(${JSON.stringify(name)}));
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  const reopen = async () => {
    await evaluate(`document.getElementById('open-settings').click()`);
    await sleep(300);
  };
  /** 等指定元素被定位高亮，且读屏播报已写入（避免读到上一步残留的高亮）。 */
  const waitPointed = async (id) => {
    await waitFor(`document.getElementById('${id}').classList.contains('is-pointed')`);
    await waitFor(`/定位/.test(document.getElementById('live-region').textContent)`);
  };

  await clickGo('残差平方块');
  await waitPointed('data-panel');
  const goData = await goState();
  check('「去看」残差平方块：关闭设置层并高亮数据空间',
    goData.hidden === true && goData.view3d === false && goData.pointed.join(',') === 'data-panel' &&
    /定位/.test(goData.live), JSON.stringify(goData));
  await sleep(1500);
  const faded = await evaluate(`document.querySelectorAll('.is-pointed').length`);
  check('定位高亮约 1.2s 后自动消失', faded === 0, `is-pointed=${faded}`);

  await reopen();
  await clickGo('L(k) 截面');
  await waitPointed('slice-panel');
  const goSlice = await goState();
  check('「去看」L(k) 截面：进入数据空间放大层并高亮截面',
    goSlice.hidden === true && goSlice.zoomed === true && goSlice.pointed.join(',') === 'slice-panel',
    JSON.stringify(goSlice));
  await evaluate(`document.getElementById('zoom-data-close').click()`);
  await sleep(300);

  await reopen();
  await clickGo('三维粒子');
  await waitPointed('particle-canvas');
  const go3d = await goState();
  check('「去看」三维粒子：切到三维视图并高亮粒子画布',
    go3d.hidden === true && go3d.view3d === true && go3d.pointed.join(',') === 'particle-canvas',
    JSON.stringify(go3d));
  await evaluate(`document.getElementById('show-teaching').click()`);
  await sleep(300);

  await reopen();
  await clickGo('非凸卡片');
  await waitPointed('nc-panel');
  const goNc = await goState();
  check('「去看」非凸卡片：打开进阶模态并高亮',
    goNc.hidden === true && goNc.ncOpen === true && goNc.pointed.join(',') === 'nc-panel',
    JSON.stringify(goNc));
  await evaluate(`document.getElementById('nc-toggle').click()`);
  await sleep(300);

  /* 9. 外部请求 / 控制台错误 */
  const external = requests.filter((u) => !u.startsWith('file://') && !u.startsWith('data:') &&
    !u.startsWith('blob:') && !u.startsWith('devtools:'));
  check('无外部网络请求', external.length === 0, external.slice(0, 4).join(', '));
  check('无控制台错误 / 未捕获异常', errors.length === 0, errors.slice(0, 3).join(' | '));

  /* 收尾 */
  const failed = checks.filter((c) => !c.ok).length;
  fs.writeFileSync(path.join(ARTIFACTS, PREFIX + 'smoke-result.json'),
    JSON.stringify({ ok: failed === 0, checks }, null, 2));
  console.log(`\n${failed === 0 ? '全部通过' : `${failed} 项失败`}（共 ${checks.length} 项）`);
  console.log(`截图：${path.join(ARTIFACTS, PREFIX + 'open-1280.png')}`);
  console.log(`      ${path.join(ARTIFACTS, PREFIX + 'clear-1280.png')}`);
  console.log(`      ${path.join(ARTIFACTS, PREFIX + 'open-390.png')}`);

  session.ws.close();
  child.kill();
  await sleep(300);
  if (!process.argv.includes('--keep')) {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
