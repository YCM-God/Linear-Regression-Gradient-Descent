/**
 * 设置与原理 · 玻璃层（classic script，无构建、file:// 可用）。
 *
 * 约束：
 * - 加载时不访问 DOM：测试会在只有 window/console 的 vm 里直接加载本文件；
 * - 正文一律 createElement + textContent，不拼接 HTML 字符串；
 * - 所有 DOM 操作都先判空，元素缺失时安全 no-op；
 * - 内容数据来自 window.LG_SETTINGS_CONTENT（由 settingsContent.js 提供）。
 *
 * 能力：
 * - 清晰度 0–100 → --glass-blur / --glass-tint / --glass-saturate / --glass-scrim / --glass-scrim-band；
 * - 五套玻璃配色 → --glass-surface-rgb / --glass-scrim-rgb / --glass-accent* / --glass-glow-*-rgb；
 * - 玻璃外观调节区可收放：默认折叠为摘要条，展开后调清晰度 / 配色，把空间让给原理介绍；
 * - 三节内容渲染：公式上下标、关键词着色、SVG 示意图、「去看 →」定位按钮；
 * - 目录滚动联动（scroll-spy）、面板内快捷键（Esc / 1 2 3 / [ ]）；
 * - 打开 / 关闭、焦点陷阱、背景 inert、读屏播报、localStorage 记忆。
 */
(function () {
  'use strict';

  window.LGUI = window.LGUI || {};

  var STORAGE_KEY = 'lg.glassClarity.v1';
  var THEME_STORAGE_KEY = 'lg.glassTheme.v1';
  var DEFAULT_CLARITY = 64;
  var DEFAULT_THEME = 'abyss';
  var MAX_CLARITY = 100;
  var CLOSE_MS = 120;
  var POINT_MS = 1200;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  /** 关键词着色：与页面语义色一致（青=数据、琥珀=参数、紫=损失）。 */
  var KEYWORDS = [
    { term: '数据空间', cls: 'settings-kw settings-kw-data' },
    { term: '参数空间', cls: 'settings-kw settings-kw-param' },
    { term: '残差平方块', cls: 'settings-kw settings-kw-data' },
    { term: '残差', cls: 'settings-kw settings-kw-data' },
    { term: '梯度下降', cls: 'settings-kw settings-kw-param' },
    { term: '梯度', cls: 'settings-kw settings-kw-param' },
    { term: '学习率', cls: 'settings-kw settings-kw-loss' },
    { term: '损失', cls: 'settings-kw settings-kw-loss' },
    { term: '等高线', cls: 'settings-kw settings-kw-loss' },
  ];
  var KEYWORD_RE = null;

  /**
   * 玻璃配色：只改变玻璃的底色、光晕和交互强调色；
   * 模糊、透光、细噪点、高光描边这套玻璃语言保持不变。
   * 每套配色的底色与底衬都保持足够深，确保最亮背景上正文仍然可读。
   */
  var THEMES = [
    {
      id: 'abyss', label: '深海蓝', hint: '青蓝 × 紫罗兰',
      surfaceRgb: '12, 18, 26', scrimRgb: '9, 14, 20', sheenRgb: '120, 145, 175',
      accent: '#4DD0E1', accentBright: '#67E8F9', accentRgb: '77, 208, 225', accentBrightRgb: '103, 232, 249',
      glowA: '77, 208, 225', glowB: '167, 139, 250'
    },
    {
      id: 'mint', label: '薄荷绿', hint: '薄荷 × 翡翠',
      surfaceRgb: '9, 25, 23', scrimRgb: '5, 17, 16', sheenRgb: '110, 175, 165',
      accent: '#5EEAD4', accentBright: '#99F6E4', accentRgb: '94, 234, 212', accentBrightRgb: '153, 246, 228',
      glowA: '52, 211, 153', glowB: '45, 212, 191'
    },
    {
      id: 'violet', label: '暮光紫', hint: '紫罗兰 × 洋红',
      surfaceRgb: '20, 14, 34', scrimRgb: '13, 9, 25', sheenRgb: '155, 135, 205',
      accent: '#C4B5FD', accentBright: '#DDD6FE', accentRgb: '196, 181, 253', accentBrightRgb: '221, 214, 254',
      glowA: '167, 139, 250', glowB: '232, 121, 249'
    },
    {
      id: 'rose', label: '玫瑰粉', hint: '玫瑰 × 蜜桃',
      surfaceRgb: '30, 15, 24', scrimRgb: '21, 10, 17', sheenRgb: '190, 135, 155',
      accent: '#FDA4AF', accentBright: '#FECDD3', accentRgb: '253, 164, 175', accentBrightRgb: '254, 205, 211',
      glowA: '251, 113, 133', glowB: '255, 146, 110'
    },
    {
      id: 'amber', label: '琥珀金', hint: '琥珀 × 暖橙',
      surfaceRgb: '27, 20, 11', scrimRgb: '18, 13, 7', sheenRgb: '190, 155, 100',
      accent: '#FCD34D', accentBright: '#FEF08A', accentRgb: '252, 211, 77', accentBrightRgb: '254, 240, 138',
      glowA: '251, 191, 36', glowB: '249, 115, 22'
    }
  ];

  /** 公式里的 Unicode 上下标 → 真上下标元素。 */
  var SUB_CHARS = { 'ᵢ': 'i', 'ⱼ': 'j', 'ₜ': 't', '₁': '1', '₂': '2', '₃': '3', '₌': '=', 'ₙ': 'n' };
  var SUP_CHARS = { '²': '2', '³': '3', '⁴': '4', 'ⁿ': 'n', 'ᵀ': 'T' };

  /* 运行期状态（不读取 DOM） */
  var isOpenFlag = false;
  var clarity = DEFAULT_CLARITY;
  var theme = DEFAULT_THEME;
  var glassAdjustOpen = false;
  var lastFocused = null;
  var keyBound = false;
  var chromeBound = false;
  var closeTimer = 0;
  var pointTimer = 0;
  var pointEl = null;
  var spyRaf = 0;
  var spyBound = false;
  var activeIndex = -1;
  var navEntries = [];
  var sectionEls = [];

  /* ------------------------------------------------------------------ *
   * 小工具：DOM 访问全部延迟到函数体内
   * ------------------------------------------------------------------ */

  function doc() {
    return typeof document === 'undefined' ? null : document;
  }

  function $(id) {
    var d = doc();
    if (!d || typeof d.getElementById !== 'function') return null;
    return d.getElementById(id);
  }

  function all(selector) {
    var d = doc();
    if (!d || typeof d.querySelectorAll !== 'function') return [];
    return Array.prototype.slice.call(d.querySelectorAll(selector));
  }

  function setText(id, text) {
    var node = $(id);
    if (node) node.textContent = String(text);
  }

  function make(tag, className) {
    var d = doc();
    if (!d || typeof d.createElement !== 'function') return null;
    var node = d.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function appendText(parent, tag, className, text) {
    var node = make(tag, className);
    if (!node) return null;
    node.textContent = text == null ? '' : String(text);
    parent.appendChild(node);
    return node;
  }

  function prefersReduced() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (err) {
      return false;
    }
  }

  function tierLabel(c) {
    if (c < 34) return '磨砂玻璃';
    if (c < 75) return '标准玻璃';
    return '通透玻璃';
  }

  function tierShort(c) {
    if (c < 34) return '磨砂';
    if (c < 75) return '标准';
    return '通透';
  }

  function stop(ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  }

  /* ------------------------------------------------------------------ *
   * 纯函数：清晰度 → CSS 变量（测试直接调用）
   * ------------------------------------------------------------------ */

  function roundTo(value, digits) {
    var factor = Math.pow(10, digits);
    return Math.round(value * factor) / factor;
  }

  function normalizeClarity(value) {
    var n;
    if (typeof value === 'number') {
      n = value;
    } else if (typeof value === 'string' && value.trim() !== '') {
      n = Number(value);
    } else {
      n = DEFAULT_CLARITY;
    }
    if (!Number.isFinite(n)) n = DEFAULT_CLARITY;
    n = Math.min(MAX_CLARITY, Math.max(0, n));
    return Math.round(n);
  }

  /**
   * @param {number|string} value 0–100 的清晰度；非法/越界会被夹取。
   * @returns {{clarity:number, blur:number, tint:number, saturate:number}}
   */
  function clarityToVars(value) {
    var n = normalizeClarity(value);
    return {
      clarity: n,
      blur: roundTo((MAX_CLARITY - n) / MAX_CLARITY * 24, 1),
      tint: roundTo(0.90 - 0.28 * n / MAX_CLARITY, 3),
      saturate: roundTo(1.15 + 0.35 * n / MAX_CLARITY, 2)
    };
  }

  /**
   * 文字区域的深色底衬：越通透，底衬越实，保证说明文字在亮背景上仍然可读。
   * @returns {{clarity:number, scrim:number, band:number}}
   */
  function scrimFor(value) {
    var n = normalizeClarity(value);
    return {
      clarity: n,
      scrim: roundTo(0.46 + 0.24 * n / MAX_CLARITY, 3),
      band: roundTo(0.30 + 0.44 * n / MAX_CLARITY, 3)
    };
  }

  /**
   * 纯函数：文案 / 存储里的值 → 已注册的配色 id；未知值回退到默认配色。
   * @param {*} value
   * @returns {string}
   */
  function normalizeTheme(value) {
    if (typeof value === 'string') {
      var id = value.trim().toLowerCase();
      for (var i = 0; i < THEMES.length; i += 1) {
        if (THEMES[i].id === id) return id;
      }
    }
    return DEFAULT_THEME;
  }

  /**
   * 纯函数：配色 → 写入 #settings-view 的 CSS 变量（测试直接调用）。
   * @param {*} value 配色 id；未知值回退到默认配色。
   * @returns {{theme:string,label:string,surfaceRgb:string,scrimRgb:string,sheenRgb:string,accent:string,accentBright:string,accentRgb:string,accentBrightRgb:string,glowA:string,glowB:string}}
   */
  function themeToVars(value) {
    var id = normalizeTheme(value);
    var picked = THEMES[0];
    for (var i = 0; i < THEMES.length; i += 1) {
      if (THEMES[i].id === id) { picked = THEMES[i]; break; }
    }
    return {
      theme: picked.id,
      label: picked.label,
      surfaceRgb: picked.surfaceRgb,
      scrimRgb: picked.scrimRgb,
      sheenRgb: picked.sheenRgb,
      accent: picked.accent,
      accentBright: picked.accentBright,
      accentRgb: picked.accentRgb,
      accentBrightRgb: picked.accentBrightRgb,
      glowA: picked.glowA,
      glowB: picked.glowB
    };
  }

  /* ------------------------------------------------------------------ *
   * 持久化（读写都不允许抛错）
   * ------------------------------------------------------------------ */

  function readStoredClarity() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return null;
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null || raw === '') return null;
      var n = Number(raw);
      if (!Number.isFinite(n)) return null;
      return n;
    } catch (err) {
      return null;
    }
  }

  function writeStoredClarity(value) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return;
      localStorage.setItem(STORAGE_KEY, String(value));
    } catch (err) {
      /* 隐私模式 / 配额不足：忽略，不打断交互 */
    }
  }

  function readStoredTheme() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return null;
      var raw = localStorage.getItem(THEME_STORAGE_KEY);
      if (typeof raw !== 'string') return null;
      var id = raw.trim().toLowerCase();
      for (var i = 0; i < THEMES.length; i += 1) {
        if (THEMES[i].id === id) return id;
      }
      return null;
    } catch (err) {
      return null;
    }
  }

  function writeStoredTheme(value) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return;
      localStorage.setItem(THEME_STORAGE_KEY, String(value));
    } catch (err) {
      /* 隐私模式 / 配额不足：忽略，不打断交互 */
    }
  }

  /* ------------------------------------------------------------------ *
   * 清晰度应用
   * ------------------------------------------------------------------ */

  function applyToDom(vars) {
    var view = $('settings-view');
    var scrim = scrimFor(vars.clarity);
    if (view && view.style && typeof view.style.setProperty === 'function') {
      view.style.setProperty('--glass-blur', vars.blur + 'px');
      view.style.setProperty('--glass-tint', String(vars.tint));
      view.style.setProperty('--glass-saturate', String(vars.saturate));
      view.style.setProperty('--glass-scrim', String(scrim.scrim));
      view.style.setProperty('--glass-scrim-band', String(scrim.band));
      view.setAttribute('data-clarity', String(vars.clarity));
    }

    var slider = $('glass-clarity');
    if (slider) {
      slider.value = String(vars.clarity);
      slider.setAttribute('aria-valuetext', vars.clarity + '%，' + tierLabel(vars.clarity));
    }

    var pct = $('glass-clarity-pct');
    var tier = $('glass-clarity-tier');
    var output = $('glass-clarity-value');
    if (pct) pct.textContent = vars.clarity + '%';
    if (tier) tier.textContent = tierShort(vars.clarity);
    if (!pct && output) output.textContent = vars.clarity + '% · ' + tierShort(vars.clarity);

    var presets = all('.settings-preset');
    for (var i = 0; i < presets.length; i += 1) {
      var preset = presets[i];
      var on = Number(preset.getAttribute('data-clarity')) === vars.clarity;
      preset.classList.toggle('is-on', on);
      preset.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    var reset = $('glass-clarity-reset');
    if (reset) reset.disabled = vars.clarity === DEFAULT_CLARITY;
    setText('glass-adjust-clarity', '清晰度 ' + vars.clarity + '% · ' + tierLabel(vars.clarity));
  }

  function setClarity(value, opts) {
    var options = opts || {};
    var vars = clarityToVars(value == null ? DEFAULT_CLARITY : value);
    clarity = vars.clarity;
    applyToDom(vars);
    if (options.persist !== false) writeStoredClarity(clarity);
    return clarity;
  }

  function getClarity() {
    return clarity;
  }

  /* ------------------------------------------------------------------ *
   * 配色应用
   * ------------------------------------------------------------------ */

  function applyThemeToDom(vars) {
    var view = $('settings-view');
    if (view && view.style && typeof view.style.setProperty === 'function') {
      view.style.setProperty('--glass-surface-rgb', vars.surfaceRgb);
      view.style.setProperty('--glass-scrim-rgb', vars.scrimRgb);
      view.style.setProperty('--glass-sheen-rgb', vars.sheenRgb);
      view.style.setProperty('--glass-accent', vars.accent);
      view.style.setProperty('--glass-accent-bright', vars.accentBright);
      view.style.setProperty('--glass-accent-rgb', vars.accentRgb);
      view.style.setProperty('--glass-accent-bright-rgb', vars.accentBrightRgb);
      view.style.setProperty('--glass-glow-a-rgb', vars.glowA);
      view.style.setProperty('--glass-glow-b-rgb', vars.glowB);
      view.setAttribute('data-glass-theme', vars.theme);
    }

    var buttons = all('.settings-theme');
    for (var i = 0; i < buttons.length; i += 1) {
      var button = buttons[i];
      var on = button.getAttribute('data-glass-theme') === vars.theme;
      if (button.classList) button.classList.toggle('is-on', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    setText('glass-theme-name', vars.label);
    setText('glass-adjust-theme', '配色 ' + vars.label);
  }

  function setTheme(value, opts) {
    var options = opts || {};
    var vars = themeToVars(value);
    theme = vars.theme;
    applyThemeToDom(vars);
    if (options.persist !== false) writeStoredTheme(theme);
    return theme;
  }

  function getTheme() {
    return theme;
  }

  /* ------------------------------------------------------------------ *
   * 玻璃外观调节区：可收放（默认收起，打开设置或重新打开时复位）
   * ------------------------------------------------------------------ */

  function applyGlassAdjustState() {
    var panel = $('glass-adjust-panel');
    var button = $('glass-adjust-toggle');
    var section = $('glass-adjust');
    if (panel) panel.hidden = !glassAdjustOpen;
    if (button) button.setAttribute('aria-expanded', glassAdjustOpen ? 'true' : 'false');
    if (section && section.classList) section.classList.toggle('is-open', glassAdjustOpen);
    setText('glass-adjust-action', glassAdjustOpen ? '收起调节' : '展开调节');
  }

  function setGlassAdjustOpen(open) {
    glassAdjustOpen = !!open;
    applyGlassAdjustState();
    return glassAdjustOpen;
  }

  function toggleGlassAdjust() {
    return setGlassAdjustOpen(!glassAdjustOpen);
  }

  function isGlassAdjustOpen() {
    return glassAdjustOpen;
  }

  function setDragging(on) {
    var view = $('settings-view');
    if (view && view.classList) view.classList.toggle('is-dragging', !!on);
  }

  /* ------------------------------------------------------------------ *
   * 播报 / 与主应用通信
   * ------------------------------------------------------------------ */

  function announce(text) {
    var el = $('live-region');
    if (!el) return;
    el.textContent = '';
    if (typeof window.setTimeout === 'function') {
      window.setTimeout(function () { el.textContent = text; }, 30);
    } else {
      el.textContent = text;
    }
  }

  function emitModalChange(open) {
    var d = doc();
    if (!d || typeof d.dispatchEvent !== 'function') return;
    var Ctor = typeof window.CustomEvent === 'function' ? window.CustomEvent : null;
    if (!Ctor) return;
    try {
      d.dispatchEvent(new Ctor('lg:modal-change', { detail: { open: open } }));
    } catch (err) {
      /* 不支持 CustomEvent 的环境：静默降级 */
    }
  }

  /* ------------------------------------------------------------------ *
   * 焦点陷阱 / 键盘
   * ------------------------------------------------------------------ */

  function isVisible(el) {
    if (!el) return false;
    if (typeof el.getClientRects === 'function' && el.getClientRects().length > 0) return true;
    return el.offsetParent !== null;
  }

  function focusables() {
    var shell = $('settings-shell');
    if (!shell || typeof shell.querySelectorAll !== 'function') return [];
    var nodes = shell.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), ' +
      'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    var list = [];
    for (var i = 0; i < nodes.length; i += 1) {
      if (isVisible(nodes[i])) list.push(nodes[i]);
    }
    return list;
  }

  function ensureKeyListener() {
    var d = doc();
    if (!d || keyBound || typeof d.addEventListener !== 'function') return;
    keyBound = true;
    d.addEventListener('keydown', onKeyDown, false);
  }

  function trapTab(ev) {
    var list = focusables();
    if (!list.length) {
      ev.preventDefault();
      return;
    }
    var d = doc();
    var active = d ? d.activeElement : null;
    var first = list[0];
    var last = list[list.length - 1];
    var inside = list.indexOf(active) >= 0;

    if (ev.shiftKey) {
      if (!inside || active === first) {
        ev.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      ev.preventDefault();
      first.focus();
    }
  }

  function onKeyDown(ev) {
    if (!isOpenFlag || !ev) return;

    if (ev.key === 'Escape') {
      ev.preventDefault();
      stop(ev);
      close();
      return;
    }

    if (ev.key === 'Tab') {
      trapTab(ev);
      return;
    }

    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

    if (ev.key === '1' || ev.key === '2' || ev.key === '3') {
      var idx = Number(ev.key) - 1;
      if (idx < navEntries.length) {
        ev.preventDefault();
        stop(ev);
        jumpToIndex(idx);
      }
      return;
    }

    if (ev.key === '[' || ev.key === ']') {
      ev.preventDefault();
      stop(ev);
      setClarity(clarity + (ev.key === ']' ? 5 : -5));
      announce('玻璃清晰度 ' + clarity + '%');
    }
  }

  /* ------------------------------------------------------------------ *
   * 打开 / 关闭
   * ------------------------------------------------------------------ */

  function open() {
    var d = doc();
    if (!d) return false;
    var view = $('settings-view');
    if (!view) return false;
    if (isOpenFlag) return true;

    if (closeTimer) {
      window.clearTimeout(closeTimer);
      closeTimer = 0;
    }
    if (view.classList) view.classList.remove('is-closing');

    lastFocused = d.activeElement || null;
    ensureKeyListener();

    view.hidden = false;
    isOpenFlag = true;
    // 每次打开设置都先收起调节区：摘要条让位给下面的原理介绍，需要时再展开。
    setGlassAdjustOpen(false);

    var trigger = $('open-settings');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');

    var app = typeof d.querySelector === 'function' ? d.querySelector('.app') : null;
    if (app && typeof app.setAttribute === 'function') app.setAttribute('inert', '');
    if (d.body && d.body.classList) d.body.classList.add('settings-open');

    // 初始焦点放在对话框容器上：Tab 从关闭按钮开始，且不会一打开就出现焦点环
    var shell = $('settings-shell');
    var closeBtn = $('close-settings');
    if (shell && typeof shell.focus === 'function') shell.focus();
    else if (closeBtn && typeof closeBtn.focus === 'function') closeBtn.focus();

    emitModalChange(true);
    announce('已打开「设置与原理」');
    updateSpy();
    return true;
  }

  /**
   * @param {{instant?:boolean}} [opts] instant=true 时跳过 120ms 淡出（「去看」定位用）。
   */
  function close(opts) {
    var d = doc();
    if (!d) return false;
    var view = $('settings-view');
    if (!view) return false;

    var options = opts || {};
    var wasOpen = isOpenFlag;
    if (closeTimer) {
      window.clearTimeout(closeTimer);
      closeTimer = 0;
    }
    isOpenFlag = false;

    var trigger = $('open-settings');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');

    var app = typeof d.querySelector === 'function' ? d.querySelector('.app') : null;
    if (app && typeof app.removeAttribute === 'function') app.removeAttribute('inert');
    if (d.body && d.body.classList) d.body.classList.remove('settings-open');
    if (view.classList) view.classList.remove('is-dragging');

    var target = lastFocused;
    lastFocused = null;
    var meaningful = target && target !== d.body && target !== d.documentElement;
    if (meaningful && typeof target.focus === 'function' &&
        typeof d.contains === 'function' && d.contains(target)) {
      target.focus();
    } else if (trigger && typeof trigger.focus === 'function') {
      trigger.focus();
    }

    if (wasOpen) {
      emitModalChange(false);
      announce('已关闭「设置与原理」');
    }

    var instant = options.instant || !wasOpen || prefersReduced() ||
      typeof window.setTimeout !== 'function';
    if (instant) {
      view.hidden = true;
      if (view.classList) view.classList.remove('is-closing');
    } else {
      if (view.classList) view.classList.add('is-closing');
      closeTimer = window.setTimeout(function () {
        closeTimer = 0;
        if (isOpenFlag) return; // 关闭动画期间又被重新打开
        view.hidden = true;
        if (view.classList) view.classList.remove('is-closing');
      }, CLOSE_MS);
    }
    return wasOpen;
  }

  function isOpen() {
    return isOpenFlag === true;
  }

  /* ------------------------------------------------------------------ *
   * 目录 / 滚动联动
   * ------------------------------------------------------------------ */

  function setActiveJump(active) {
    var buttons = all('.settings-jump');
    for (var i = 0; i < buttons.length; i += 1) {
      var on = buttons[i] === active;
      buttons[i].classList.toggle('is-on', on);
      if (on) buttons[i].setAttribute('aria-current', 'true');
      else buttons[i].removeAttribute('aria-current');
    }
    activeIndex = -1;
    for (var j = 0; j < navEntries.length; j += 1) {
      if (navEntries[j].button === active) activeIndex = j;
    }
  }

  function setActiveIndex(idx) {
    if (idx === activeIndex || !navEntries[idx]) return;
    setActiveJump(navEntries[idx].button);
  }

  function jumpTo(button, sectionId) {
    var target = $('settings-sec-' + sectionId);
    if (target && typeof target.scrollIntoView === 'function') {
      try {
        target.scrollIntoView({ block: 'start', behavior: prefersReduced() ? 'auto' : 'smooth' });
      } catch (err) {
        target.scrollIntoView();
      }
    }
    setActiveJump(button);
  }

  function jumpToIndex(idx) {
    if (navEntries[idx]) jumpTo(navEntries[idx].button, navEntries[idx].id);
  }

  /** 当前可见章节 = 顶边越过「滚动区 30% 高度线」的最后一节；滚到底时取最后一节。 */
  function updateSpy() {
    var d = doc();
    if (!d || !sectionEls.length || typeof d.querySelector !== 'function') return;
    var body = d.querySelector('.settings-body');
    if (!body || typeof body.getBoundingClientRect !== 'function') return;
    var line = body.getBoundingClientRect().top + body.clientHeight * 0.3;
    var idx = 0;
    for (var i = 0; i < sectionEls.length; i += 1) {
      if (sectionEls[i].getBoundingClientRect().top <= line) idx = i;
    }
    if (body.scrollTop + body.clientHeight >= body.scrollHeight - 2) idx = sectionEls.length - 1;
    setActiveIndex(idx);
  }

  function onSpyScroll() {
    if (spyRaf || typeof window.requestAnimationFrame !== 'function') return;
    spyRaf = window.requestAnimationFrame(function () {
      spyRaf = 0;
      if (isOpenFlag) updateSpy();
    });
  }

  function bindSpy() {
    var d = doc();
    if (!d || spyBound || typeof d.querySelector !== 'function') return;
    var body = d.querySelector('.settings-body');
    if (!body || typeof body.addEventListener !== 'function') return;
    spyBound = true;
    body.addEventListener('scroll', onSpyScroll, { passive: true });
  }

  /* ------------------------------------------------------------------ *
   * 「去看 →」：关掉设置层，定位到页面上的对应元素
   * ------------------------------------------------------------------ */

  function clickId(id) {
    var el = $(id);
    if (el && typeof el.click === 'function') {
      el.click();
      return true;
    }
    return false;
  }

  function resolveTarget(selector) {
    var d = doc();
    if (!d) return null;
    var el = null;
    if (typeof d.querySelector === 'function') {
      try { el = d.querySelector(selector); } catch (err) { el = null; }
    }
    if (!el && /^[A-Za-z][\w-]*$/.test(selector)) el = $(selector);
    return el;
  }

  function afterFrames(n, fn) {
    if (typeof window.requestAnimationFrame !== 'function') {
      fn();
      return;
    }
    window.requestAnimationFrame(function () {
      if (n > 1) afterFrames(n - 1, fn);
      else fn();
    });
  }

  function focusPointed(el) {
    if (typeof el.focus !== 'function') return;
    var natural = el.tabIndex >= 0 || /^(BUTTON|INPUT|SELECT|TEXTAREA|A)$/.test(el.tagName);
    if (!natural && !el.hasAttribute('tabindex')) {
      // 平时不可聚焦的元素：临时给 tabindex="-1"，失焦后移除
      el.setAttribute('tabindex', '-1');
      el.addEventListener('blur', function onBlur() {
        el.removeAttribute('tabindex');
        el.removeEventListener('blur', onBlur);
      });
    }
    try { el.focus({ preventScroll: true }); } catch (err) { el.focus(); }
  }

  function pointAt(target, label, mayFocus) {
    var el = typeof target.point === 'string' ? resolveTarget(target.point) : null;
    if (!el) return;

    if (typeof el.scrollIntoView === 'function') {
      try {
        el.scrollIntoView({ block: 'center', behavior: prefersReduced() ? 'auto' : 'smooth' });
      } catch (err) {
        try { el.scrollIntoView(); } catch (err2) { /* 忽略 */ }
      }
    }

    if (pointEl && pointEl.classList) pointEl.classList.remove('is-pointed');
    if (pointTimer) window.clearTimeout(pointTimer);
    if (el.classList) el.classList.add('is-pointed');
    pointEl = el;
    pointTimer = window.setTimeout(function () {
      pointTimer = 0;
      if (el.classList) el.classList.remove('is-pointed');
      if (pointEl === el) pointEl = null;
    }, POINT_MS);

    announce('已定位到：' + (label || el.id || '对应功能'));
    if (mayFocus) focusPointed(el);
  }

  /**
   * @param {{view?:'2d'|'3d', click?:string|string[], point:string}} target
   * @param {string} label 读屏播报用的功能名
   */
  function goTo(target, label) {
    var d = doc();
    if (!d || !target || typeof target.point !== 'string') return false;

    close({ instant: true });

    var want3d = target.view === '3d';
    var is3d = !!(d.body && d.body.classList && d.body.classList.contains('view-3d'));
    if (want3d !== is3d) clickId(want3d ? 'show-particles' : 'show-teaching');

    var clicks = Array.isArray(target.click) ? target.click : (target.click ? [target.click] : []);
    for (var i = 0; i < clicks.length; i += 1) clickId(clicks[i]);

    var mayFocus = clicks.length === 0; // 打开了别的模态（放大层 / 进阶卡）时不抢焦点
    var settle = clicks.length ? 80 : 0;
    afterFrames(2, function () {
      if (settle) window.setTimeout(function () { pointAt(target, label, mayFocus); }, settle);
      else pointAt(target, label, mayFocus);
    });
    return true;
  }

  /* ------------------------------------------------------------------ *
   * 渲染：关键词着色 / 公式上下标 / SVG 示意图（createElement only）
   * ------------------------------------------------------------------ */

  function keywordRegex() {
    if (KEYWORD_RE) return KEYWORD_RE;
    var terms = KEYWORDS.map(function (k) { return k.term; })
      .sort(function (a, b) { return b.length - a.length; });
    KEYWORD_RE = new RegExp('(' + terms.join('|') + ')', 'g');
    return KEYWORD_RE;
  }

  function appendColorized(parent, text) {
    var d = doc();
    if (!d || typeof d.createTextNode !== 'function') {
      parent.textContent = text;
      return;
    }
    var classes = {};
    KEYWORDS.forEach(function (k) { classes[k.term] = k.cls; });
    var parts = String(text).split(keywordRegex());
    for (var i = 0; i < parts.length; i += 1) {
      var part = parts[i];
      if (!part) continue;
      if (classes[part]) {
        var span = make('span', classes[part]);
        if (span) {
          span.textContent = part;
          parent.appendChild(span);
          continue;
        }
      }
      parent.appendChild(d.createTextNode(part));
    }
  }

  function appendRich(parent, tag, className, text) {
    var node = make(tag, className);
    if (!node) return null;
    appendColorized(node, text == null ? '' : String(text));
    parent.appendChild(node);
    return node;
  }

  /** Σ 的上下限用 data-up / data-low 交给 CSS 伪元素画，textContent 保持原始公式。 */
  function appendFormula(parent, expr) {
    var d = doc();
    var text = String(expr);
    var buf = '';
    function flush() {
      if (!buf) return;
      if (d && typeof d.createTextNode === 'function') parent.appendChild(d.createTextNode(buf));
      else parent.textContent += buf;
      buf = '';
    }
    for (var i = 0; i < text.length; i += 1) {
      var ch = text.charAt(i);
      if (ch === 'Σ') {
        flush();
        var sum = make('span', 'settings-sum');
        if (sum) {
          sum.setAttribute('data-up', 'n');
          sum.setAttribute('data-low', 'i=1');
          sum.textContent = 'Σ';
          parent.appendChild(sum);
        }
        continue;
      }
      if (SUB_CHARS[ch]) {
        flush();
        var sub = make('sub');
        if (sub) {
          sub.textContent = SUB_CHARS[ch];
          parent.appendChild(sub);
        }
        continue;
      }
      if (SUP_CHARS[ch]) {
        flush();
        var sup = make('sup');
        if (sup) {
          sup.textContent = SUP_CHARS[ch];
          parent.appendChild(sup);
        }
        continue;
      }
      buf += ch;
    }
    flush();
  }

  function spokenFormula(expr) {
    return String(expr)
      .replace(/Σ/g, ' Σ(i 从 1 到 n) ')
      .replace(/ᵢ/g, 'i')
      .replace(/²/g, ' 的平方');
  }

  /* ---- SVG 小工具 ---- */

  function svg(name, attrs, text) {
    var d = doc();
    if (!d || typeof d.createElementNS !== 'function') return null;
    var el = d.createElementNS(SVG_NS, name);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) el.setAttribute(k, String(attrs[k]));
      }
    }
    if (text != null) el.textContent = String(text);
    return el;
  }

  function add(parent, child) {
    if (parent && child) parent.appendChild(child);
    return child;
  }

  function svgRoot() {
    return svg('svg', {
      viewBox: '0 0 440 150',
      preserveAspectRatio: 'xMidYMid meet',
      focusable: 'false',
    });
  }

  function label(x, y, str, anchor) {
    return svg('text', { x: x, y: y, 'text-anchor': anchor || 'start', 'class': 'sd-label' }, str);
  }

  function arrowHead(x, y, ux, uy, cls) {
    var bx = x - ux * 8;
    var by = y - uy * 8;
    var px = -uy * 3.6;
    var py = ux * 3.6;
    var pts = [
      x.toFixed(1) + ',' + y.toFixed(1),
      (bx + px).toFixed(1) + ',' + (by + py).toFixed(1),
      (bx - px).toFixed(1) + ',' + (by - py).toFixed(1),
    ].join(' ');
    return svg('polygon', { points: pts, 'class': cls });
  }

  /** 第 1 节：散点 + 拟合直线 + 残差竖线 + 平方块。 */
  function diagramResiduals() {
    var s = svgRoot();
    if (!s) return null;
    var x0 = 34, y0 = 100, x1 = 430, y1 = 34;
    var fit = function (x) { return y0 + (y1 - y0) * (x - x0) / (x1 - x0); };

    add(s, svg('line', { x1: 34, y1: 124, x2: 430, y2: 124, 'class': 'sd-axis' }));
    add(s, svg('line', { x1: 34, y1: 12, x2: 34, y2: 124, 'class': 'sd-axis' }));
    add(s, svg('line', { x1: x0, y1: y0, x2: x1, y2: y1, 'class': 'sd-fit' }));

    var xs = [70, 118, 166, 214, 262, 310, 358, 406];
    var res = [18, -11, 10, -19, 21, -8, 13, -15]; // 屏幕像素；正 = 真实值在直线上方
    for (var i = 0; i < xs.length; i += 1) {
      var x = xs[i];
      var yf = fit(x);
      var yt = yf - res[i];
      add(s, svg('line', { x1: x, y1: yf.toFixed(1), x2: x, y2: yt.toFixed(1), 'class': 'sd-resid' }));
      if (i === 0 || i === 3 || i === 4) {
        var side = Math.abs(res[i]);
        add(s, svg('rect', {
          x: (x - side / 2).toFixed(1),
          y: (res[i] > 0 ? yt : yf).toFixed(1),
          width: side,
          height: side,
          'class': 'sd-sq',
        }));
      }
      add(s, svg('circle', { cx: x, cy: yt.toFixed(1), r: 3, 'class': 'sd-point' }));
    }
    add(s, label(428, 22, 'ŷ = kx + b', 'end'));
    add(s, label(80, 58, 'e = y − ŷ', 'start'));
    return s;
  }

  /** 第 2 节：等高线 + 当前点 + ∇J / −α∇J 两个箭头 + 最低点。 */
  function diagramBowl() {
    var s = svgRoot();
    if (!s) return null;
    var cx = 236, cy = 76;
    var radii = [170, 136, 102, 68, 34];
    for (var i = 0; i < radii.length; i += 1) {
      add(s, svg('ellipse', {
        cx: cx, cy: cy, rx: radii[i], ry: (radii[i] * 0.40).toFixed(1),
        'class': 'sd-contour',
        opacity: (0.28 + i * 0.155).toFixed(2),
      }));
    }
    add(s, svg('circle', { cx: cx, cy: cy, r: 4, 'class': 'sd-opt' }));

    var px = 96, py = 46;
    var vx = px - cx, vy = py - cy;
    var len = Math.sqrt(vx * vx + vy * vy);
    var ux = vx / len, uy = vy / len; // 指向碗外（上坡）

    add(s, svg('polyline', { points: '58,62 74,55 96,46', 'class': 'sd-trail' }));
    add(s, svg('line', { x1: px, y1: py, x2: (px + ux * 50).toFixed(1), y2: (py + uy * 50).toFixed(1), 'class': 'sd-grad' }));
    add(s, arrowHead(px + ux * 56, py + uy * 56, ux, uy, 'sd-head-grad'));
    add(s, svg('line', { x1: px, y1: py, x2: (px - ux * 30).toFixed(1), y2: (py - uy * 30).toFixed(1), 'class': 'sd-step' }));
    add(s, arrowHead(px - ux * 36, py - uy * 36, -ux, -uy, 'sd-head-step'));
    add(s, svg('circle', { cx: px, cy: py, r: 5, 'class': 'sd-cur' }));

    add(s, label(38, 24, '∇J', 'start'));
    add(s, label(124, 72, '−α∇J', 'start'));
    add(s, label(cx, 54, '最低点', 'middle'));
    return s;
  }

  /** 第 3 节：k 随步数变化的三条曲线（λ ≈ 8.76，k* = 1.5）。 */
  function diagramAlpha() {
    var s = svgRoot();
    if (!s) return null;
    var xOf = function (t) { return 40 + t / 60 * 384; };
    var yOf = function (k) { return 124 - (k + 2.5) / 6.5 * 112; };
    var K_OPT = 1.5;
    var LAMBDA = 8.76;

    add(s, svg('line', { x1: 40, y1: 124, x2: 430, y2: 124, 'class': 'sd-axis' }));
    add(s, svg('line', { x1: 40, y1: 10, x2: 40, y2: 124, 'class': 'sd-axis' }));
    add(s, svg('line', { x1: 40, y1: yOf(K_OPT).toFixed(1), x2: 430, y2: yOf(K_OPT).toFixed(1), 'class': 'sd-dash' }));
    add(s, label(428, 47, '最优 k* = 1.5', 'end'));
    add(s, label(30, 20, 'k', 'end'));
    add(s, label(40, 140, '0', 'middle'));
    add(s, label(424, 140, '60 步', 'middle'));

    var cases = [
      { alpha: 0.002, cls: 'sd-alpha-tiny' },
      { alpha: 0.1, cls: 'sd-alpha-good' },
      { alpha: 0.23, cls: 'sd-alpha-big' },
    ];
    cases.forEach(function (c) {
      var r = 1 - LAMBDA * c.alpha;
      var pts = [];
      for (var t = 0; t <= 60; t += 1) {
        var k = K_OPT * (1 - Math.pow(r, t));
        if (k < -2.5 || k > 4) break; // 飞出坐标范围就停笔
        pts.push(xOf(t).toFixed(1) + ',' + yOf(k).toFixed(1));
      }
      if (pts.length > 1) add(s, svg('polyline', { points: pts.join(' '), 'class': c.cls }));
    });
    return s;
  }

  function renderFigure(diagram) {
    if (!diagram || typeof diagram !== 'object') return null;
    var fig = make('figure', 'settings-figure');
    if (!fig) return null;
    var d = doc();

    if (Array.isArray(diagram.legend) && diagram.legend.length && d) {
      var legend = make('div', 'settings-figure-legend');
      diagram.legend.forEach(function (item) {
        if (!item || !legend) return;
        var row = make('span');
        var swatch = make('i', item.cls);
        if (swatch) {
          swatch.setAttribute('aria-hidden', 'true');
          row.appendChild(swatch);
        }
        row.appendChild(d.createTextNode(String(item.text || '')));
        legend.appendChild(row);
      });
      if (legend) fig.appendChild(legend);
    }

    var s = null;
    if (diagram.kind === 'residuals') s = diagramResiduals();
    else if (diagram.kind === 'bowl') s = diagramBowl();
    else if (diagram.kind === 'alpha') s = diagramAlpha();
    if (!s) return null;
    if (diagram.alt) {
      s.setAttribute('role', 'img');
      s.setAttribute('aria-label', String(diagram.alt));
    }
    fig.appendChild(s);
    if (diagram.caption) appendText(fig, 'figcaption', null, diagram.caption);
    return fig;
  }

  function renderSection(section, index) {
    if (!section || typeof section !== 'object') return null;

    var article = make('article', 'settings-section');
    if (!article) return null;
    if (section.id) article.id = 'settings-sec-' + section.id;

    var head = make('header', 'settings-sec-head');
    var indexSpan = make('span', 'settings-sec-index');
    var titleNode = make('h3', 'settings-sec-title');
    if (!head || !indexSpan || !titleNode) return null;
    indexSpan.textContent = section.index != null ? String(section.index) : ('0' + (index + 1));
    titleNode.textContent = section.title != null ? String(section.title) : '';
    head.appendChild(indexSpan);
    head.appendChild(titleNode);
    article.appendChild(head);

    if (section.summary) appendRich(article, 'p', 'settings-summary', section.summary);

    if (section.diagram) {
      var figure = renderFigure(section.diagram);
      if (figure) article.appendChild(figure);
    }

    var paragraphs = Array.isArray(section.paragraphs) ? section.paragraphs : [];
    for (var i = 0; i < paragraphs.length; i += 1) {
      if (paragraphs[i] == null) continue;
      appendRich(article, 'p', 'settings-para', paragraphs[i]);
    }

    var formulas = Array.isArray(section.formulas) ? section.formulas : [];
    if (formulas.length) {
      var formulaBox = make('div', 'settings-formulas');
      for (var f = 0; f < formulas.length; f += 1) {
        var formula = formulas[f];
        if (!formula || typeof formula !== 'object') continue;
        var fig = make('figure', 'settings-formula');
        var expr = make('code', 'settings-formula-expr');
        if (!fig || !expr) continue;
        appendFormula(expr, formula.expr == null ? '' : formula.expr);
        expr.setAttribute('role', 'math');
        expr.setAttribute('aria-label', spokenFormula(formula.expr == null ? '' : formula.expr));
        fig.appendChild(expr);
        if (formula.note != null) {
          var note = make('figcaption', 'settings-formula-note');
          note.textContent = String(formula.note);
          fig.appendChild(note);
        }
        formulaBox.appendChild(fig);
      }
      if (formulaBox) article.appendChild(formulaBox);
    }

    var points = Array.isArray(section.points) ? section.points : [];
    if (points.length) {
      var list = make('ul', 'settings-points');
      for (var p = 0; p < points.length; p += 1) {
        var point = points[p];
        if (!point || typeof point !== 'object') continue;
        var item = make('li', 'settings-point');
        if (!item) continue;
        if (point.label != null) {
          var labelNode = make('strong', 'settings-point-label');
          if (labelNode) {
            labelNode.textContent = String(point.label);
            item.appendChild(labelNode);
          }
        }
        if (point.text != null) appendRich(item, 'span', 'settings-point-text', point.text);
        if (point.target && typeof point.target === 'object') {
          var go = make('button', 'settings-point-go');
          if (go) {
            go.type = 'button';
            go.textContent = '去看 →';
            go.setAttribute('aria-label', '去看：' + (point.label != null ? String(point.label) : '对应功能'));
            go.addEventListener('click', (function (target, name) {
              return function () { goTo(target, name); };
            })(point.target, point.label != null ? String(point.label) : ''));
            item.appendChild(go);
          }
        }
        list.appendChild(item);
      }
      if (list) article.appendChild(list);
    }

    return article;
  }

  function renderNav(sections) {
    var d = doc();
    var nav = $('settings-nav');
    if (!d || !nav || typeof d.createTextNode !== 'function') return;
    nav.textContent = '';
    navEntries = [];

    for (var i = 0; i < sections.length; i += 1) {
      var section = sections[i];
      if (!section || typeof section !== 'object' || !section.id) continue;
      var button = make('button', 'settings-jump');
      if (!button) continue;
      button.type = 'button';
      button.setAttribute('data-target', 'settings-sec-' + section.id);

      var indexSpan = make('span');
      if (indexSpan) {
        indexSpan.textContent = section.index != null ? String(section.index) : ('0' + (i + 1));
        button.appendChild(indexSpan);
      }
      var text = section.shortTitle != null ? section.shortTitle : section.title;
      button.appendChild(d.createTextNode(text == null ? '' : String(text)));
      button.addEventListener('click', (function (btn, id) {
        return function () { jumpTo(btn, id); };
      })(button, section.id));

      nav.appendChild(button);
      navEntries.push({ button: button, id: section.id });
    }
  }

  function renderContent() {
    var body = $('settings-content');
    if (!body) return;

    var nav = $('settings-nav');
    if (nav) nav.textContent = '';
    body.textContent = '';
    navEntries = [];
    sectionEls = [];
    activeIndex = -1;

    var content = window.LG_SETTINGS_CONTENT;
    if (!content || typeof content !== 'object') {
      appendText(body, 'p', 'settings-empty', '内容载入失败');
      return;
    }

    if (content.eyebrow) setText('settings-eyebrow', content.eyebrow);
    if (content.title) setText('settings-title', content.title);
    if (content.lede) setText('settings-desc', content.lede);

    var sections = Array.isArray(content.sections) ? content.sections : [];
    renderNav(sections);

    for (var i = 0; i < sections.length; i += 1) {
      var article = renderSection(sections[i], i);
      if (article) {
        body.appendChild(article);
        sectionEls.push(article);
      }
    }
    if (navEntries.length) setActiveIndex(0);
  }

  /* ------------------------------------------------------------------ *
   * 细噪点：运行时用 canvas 生成后写成 CSS 变量（不引入任何外部资源）
   * ------------------------------------------------------------------ */

  function applyGrain() {
    var d = doc();
    var view = $('settings-view');
    if (!d || !view || typeof d.createElement !== 'function' || !view.style) return;
    try {
      var size = 96;
      var canvas = d.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      var ctx = canvas.getContext && canvas.getContext('2d');
      if (!ctx || typeof ctx.createImageData !== 'function' || typeof canvas.toDataURL !== 'function') return;
      var img = ctx.createImageData(size, size);
      var seed = 20240603; // 与数据集同 seed：每次生成同一张噪点
      for (var i = 0; i < size * size; i += 1) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        var v = seed >>> 24;
        img.data[i * 4] = v;
        img.data[i * 4 + 1] = v;
        img.data[i * 4 + 2] = v;
        img.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      view.style.setProperty('--glass-grain', 'url("' + canvas.toDataURL('image/png') + '")');
    } catch (err) {
      /* 不支持 canvas / toDataURL：不要噪点，玻璃照常工作 */
    }
  }

  /* ------------------------------------------------------------------ *
   * 初始化
   * ------------------------------------------------------------------ */

  function bindChrome() {
    var d = doc();
    if (!d || typeof d.addEventListener !== 'function') return;

    var trigger = $('open-settings');
    if (trigger) {
      trigger.addEventListener('click', function () {
        if (isOpenFlag) close();
        else open();
      });
    }

    var closeBtn = $('close-settings');
    if (closeBtn) closeBtn.addEventListener('click', function () { close(); });

    var closers = all('[data-settings-close]');
    for (var c = 0; c < closers.length; c += 1) {
      (function (node) {
        node.addEventListener('click', function (ev) {
          if (ev.target === node) close();
        });
      })(closers[c]);
    }

    var adjustToggle = $('glass-adjust-toggle');
    if (adjustToggle) {
      adjustToggle.addEventListener('click', function () {
        var open = toggleGlassAdjust();
        announce(open ? '已展开玻璃外观调节' : '已收起玻璃外观调节，返回设置与原理');
      });
    }

    var slider = $('glass-clarity');
    if (slider) {
      slider.addEventListener('input', function (ev) {
        var next = ev && ev.target ? ev.target.value : slider.value;
        setClarity(next);
      });
      // 拖动期间禁用模糊过渡，避免粘滞；松手后恢复
      slider.addEventListener('pointerdown', function () { setDragging(true); });
      ['pointerup', 'pointercancel', 'change', 'blur'].forEach(function (type) {
        slider.addEventListener(type, function () { setDragging(false); });
      });
    }

    var presets = all('.settings-preset');
    for (var p = 0; p < presets.length; p += 1) {
      (function (button) {
        button.addEventListener('click', function () {
          setClarity(button.getAttribute('data-clarity'));
        });
      })(presets[p]);
    }

    var reset = $('glass-clarity-reset');
    if (reset) {
      reset.addEventListener('click', function () {
        setClarity(DEFAULT_CLARITY);
        announce('玻璃清晰度已恢复默认 ' + DEFAULT_CLARITY + '%');
      });
    }

    var themeButtons = all('.settings-theme');
    for (var t = 0; t < themeButtons.length; t += 1) {
      (function (button) {
        button.addEventListener('click', function () {
          var next = setTheme(button.getAttribute('data-glass-theme'));
          announce('玻璃配色已切换为「' + themeToVars(next).label + '」');
        });
      })(themeButtons[t]);
    }

    if (typeof window.addEventListener === 'function') {
      window.addEventListener('hashchange', function () {
        if (typeof location !== 'undefined' && location.hash === '#settings') open();
      });
    }
  }

  function init() {
    var d = doc();
    if (!d) return;

    if (!chromeBound) {
      bindChrome();
      chromeBound = true;
    }
    ensureKeyListener();

    var stored = readStoredClarity();
    setClarity(stored == null ? DEFAULT_CLARITY : stored, { persist: false });
    var storedTheme = readStoredTheme();
    setTheme(storedTheme == null ? DEFAULT_THEME : storedTheme, { persist: false });
    renderContent();
    bindSpy();
    applyGrain();
    setGlassAdjustOpen(false);

    if (typeof location !== 'undefined' && location.hash === '#settings') {
      // 让 app.js 先完成绑定（它会监听 lg:modal-change 以暂停播放）
      if (typeof window.setTimeout === 'function') {
        window.setTimeout(function () { open(); }, 0);
      } else {
        open();
      }
    }
  }

  function whenReady(fn) {
    if (typeof document === 'undefined') return;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn);
    } else {
      fn();
    }
  }

  /* 对外 API */
  var api = {
    DEFAULT_CLARITY: DEFAULT_CLARITY,
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_THEME: DEFAULT_THEME,
    THEME_STORAGE_KEY: THEME_STORAGE_KEY,
    THEMES: THEMES,
    clarityToVars: clarityToVars,
    scrimFor: scrimFor,
    normalizeTheme: normalizeTheme,
    themeToVars: themeToVars,
    open: open,
    close: close,
    isOpen: isOpen,
    getClarity: getClarity,
    setClarity: setClarity,
    getTheme: getTheme,
    setTheme: setTheme,
    isGlassAdjustOpen: isGlassAdjustOpen,
    setGlassAdjustOpen: setGlassAdjustOpen,
    toggleGlassAdjust: toggleGlassAdjust
  };

  window.LGUI.settings = api;

  whenReady(init);
})();
