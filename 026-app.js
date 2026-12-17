/**
 * 装配层：状态机、控件绑定、播放循环与 rAF 重绘。
 *
 * 设计约束（docs/DESIGN.md）：
 * - 双视图共享同一份 {k, b, history}；任何控件只改这份状态，下一帧统一重绘；
 * - 数值全部来自 src/ui/kernel.js（与 src/lib 逐行同源）；
 * - 收敛/发散直接采用 runDetailed 的 converged / diverged 标记；
 * - 拖动即暂停并清空轨迹；步骤 1/2 强制残差块，3/4/5 强制轨迹。
 */
(function () {
  'use strict';

  var K = window.LG_KERNEL;
  var P = window.LG_PRESETS;
  var F = window.LG_FORMAT;
  var DV = window.LGUI.dataView;
  var PV = window.LGUI.paramView;
  var SV = window.LGUI.sliceView;
  var NV = window.LGUI.nonconvexView;
  var NC = window.LG_NONCONVEX;

  var HARD_LIMIT = 5000;
  var PAGE_THEME_KEY = 'lg.pageTheme.v1';
  var PAGE_THEMES = ['day', 'night'];
  var pageTheme = 'night';

  /** 三张主画布的逻辑尺寸；layoutCanvases() 按容器做 contain 缩放。 */
  var CANVAS_SIZES = [
    { id: 'data-canvas', w: 680, h: 380 },
    { id: 'param-canvas', w: 560, h: 470 },
    { id: 'slice-canvas', w: 680, h: 160 },
  ];

  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  var state = {
    datasetId: 'clean',
    dataset: null,
    points: [],
    view: null,
    stepId: 'step-1',
    mode: 'drag',
    highlight: 'data',
    alpha: 0.1,
    k: 0,
    b: 0,
    k0: 0,
    b0: 0,
    initialLoss: 0,
    history: [],
    status: 'paused',
    toggles: { residual: true, trail: true },
    speed: 6,
    stopAt: null,
    reducedMotion: false,
  };

  var plan = null;
  var drag = null;
  var dirty = true;
  var lastFrame = 0;
  var playAcc = 0;
  var ncAcc = 0;
  var loadingTimer = 0;
  var hintTimer = 0;
  var toastTimer = 0;
  var announceStep = -1;
  var reducedMotion = false;
  var playToken = 0;

  var nc = {
    open: false,
    started: false,
    x0: 0.4,
    x: 0.4,
    history: [],
    status: 'idle',
    kind: null,
    plan: null,
    idx: 0,
    steps: 0,
  };

  /**
   * 放大演示层：不复制 canvas、不重建视图，只给原卡片加 .is-zoomed 并用 CSS 放大。
   * kind 为 'data' | 'param'；lastFocused 用于关闭后归还焦点。
   */
  var zoom = {
    open: false,
    kind: null,
    lastFocused: null,
  };
  var zoomInerted = [];
  var zoomTrapBound = false;

  /** 双击 / 拖拽冲突判定：每张画布独立记录按下位置与最近一次拖拽时间。 */
  var canvasTap = {
    data: { down: false, dragged: false, startX: 0, startY: 0, suppressUntil: 0 },
    param: { down: false, dragged: false, startX: 0, startY: 0, suppressUntil: 0 },
  };

  /* ------------------------------------------------------------------ *
   * 小工具
   * ------------------------------------------------------------------ */

  function lossNow() {
    return K.loss(state.k, state.b, state.dataset.points);
  }

  function gradNow() {
    return K.gradient(state.k, state.b, state.dataset.points);
  }

  function currentEntry(step) {
    var g = gradNow();
    return {
      step: step || 0,
      k: state.k,
      b: state.b,
      loss: lossNow(),
      grad: g,
      diverged: false,
      converged: false,
    };
  }

  /** 把 history 重置成「只有当前点」；keepInitial 控制是否保留本轮初始损失。 */
  function setHistoryToCurrent(keepInitial) {
    state.history = [currentEntry(0)];
    if (!keepInitial) state.initialLoss = state.history[0].loss;
    plan = null;
  }

  function announce(text) {
    var el = $('live-region');
    if (!el) return;
    el.textContent = '';
    window.setTimeout(function () { el.textContent = text; }, 30);
  }

  /* ------------------------------------------------------------------ *
   * 主页面主题：白天 / 黑夜（只换配色与画布色板，不改任何数值与状态）
   * ------------------------------------------------------------------ */

  function normalizePageTheme(value) {
    return value === 'day' ? 'day' : 'night';
  }

  function readStoredPageTheme() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return null;
      var raw = localStorage.getItem(PAGE_THEME_KEY);
      return raw === 'day' || raw === 'night' ? raw : null;
    } catch (err) {
      return null;
    }
  }

  function writeStoredPageTheme(value) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return;
      localStorage.setItem(PAGE_THEME_KEY, String(value));
    } catch (err) {
      /* 隐私模式 / 配额不足：主题照常切换，只是不记忆 */
    }
  }

  function syncPageThemeButtons() {
    var buttons = document.querySelectorAll('.theme-option');
    for (var i = 0; i < buttons.length; i += 1) {
      var on = buttons[i].getAttribute('data-page-theme') === pageTheme;
      buttons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      if (buttons[i].classList) buttons[i].classList.toggle('is-on', on);
    }
  }

  /**
   * @param {'day'|'night'|string} value 主题名；未知值回退到夜间。
   * @param {{persist?:boolean, announce?:boolean}} [opts]
   */
  function setPageTheme(value, opts) {
    var options = opts || {};
    pageTheme = normalizePageTheme(value);
    document.documentElement.setAttribute('data-page-theme', pageTheme);
    syncPageThemeButtons();
    if (options.persist !== false) writeStoredPageTheme(pageTheme);
    dirty = true;
    var particles = window.LGUI && window.LGUI.particleView;
    if (particles && typeof particles.refreshTheme === 'function') particles.refreshTheme();
    if (options.announce !== false) announce('主页面已切换到「' + (pageTheme === 'day' ? '白天模式' : '黑夜模式') + '」');
    return pageTheme;
  }

  function getPageTheme() {
    return pageTheme;
  }

  function bindPageTheme() {
    var buttons = document.querySelectorAll('.theme-option');
    for (var i = 0; i < buttons.length; i += 1) {
      (function (button) {
        button.addEventListener('click', function () {
          setPageTheme(button.getAttribute('data-page-theme'));
        });
      })(buttons[i]);
    }
  }

  function showToast(text) {
    var el = $('toast');
    el.textContent = text;
    el.classList.add('is-visible');
    // 按 DESIGN §6.1：发散提示持续到用户下一次操作（重置 / 换数据集 / 切步骤）再收起
  }

  function hideToast() {
    var el = $('toast');
    el.classList.remove('is-visible');
    window.clearTimeout(toastTimer);
  }

  function showStatusHint(text, ms) {
    var el = $('status-hint');
    el.textContent = text;
    el.hidden = false;
    window.clearTimeout(hintTimer);
    if (ms) hintTimer = window.setTimeout(hideStatusHint, ms);
  }

  function hideStatusHint() {
    var el = $('status-hint');
    el.hidden = true;
    el.textContent = '';
    window.clearTimeout(hintTimer);
  }

  function pillFor(status) {
    switch (status) {
      case 'playing': return { cls: 'playing', text: '下降中' };
      case 'dragging': return { cls: 'dragging', text: '✥ 拖动中' };
      case 'converged': return { cls: 'converged', text: '✓ 已收敛' };
      case 'diverged': return { cls: 'diverged', text: '! 已发散' };
      case 'loading': return { cls: 'loading', text: '↻ 载入中' };
      default: return { cls: 'paused', text: '⏸ 已暂停' };
    }
  }

  function applyPill(el, status) {
    var info = pillFor(status);
    el.className = 'pill ' + info.cls;
    var txt = el.querySelector('.pill-text');
    if (txt) txt.textContent = info.text;
  }

  /* ------------------------------------------------------------------ *
   * 数据集 / 步骤
   * ------------------------------------------------------------------ */

  function loadDataset(id) {
    var ds = K.generateDataset(id);
    state.datasetId = id;
    state.dataset = ds;
    state.points = ds.points;
    state.view = ds.view;
    PV.buildSurface(ds);
  }

  function stepIndex(stepId) {
    for (var i = 0; i < P.steps.length; i += 1) {
      if (P.steps[i].id === stepId) return i;
    }
    return 0;
  }

  function stepById(stepId) {
    return P.steps[stepIndex(stepId)];
  }

  function buildStepRail() {
    var rail = $('step-rail');
    rail.innerHTML = '';
    P.steps.forEach(function (step, i) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'step-chip';
      btn.dataset.step = step.id;
      btn.setAttribute('aria-current', 'false');
      var num = document.createElement('span');
      num.className = 'step-num';
      num.textContent = String(i + 1);
      var name = document.createElement('span');
      name.className = 'step-name';
      name.textContent = step.title;
      var badge = document.createElement('span');
      badge.className = 'step-badge';
      badge.textContent = '本步';
      btn.appendChild(num);
      btn.appendChild(name);
      btn.appendChild(badge);
      btn.addEventListener('click', function () { applyStep(step.id); });
      btn.addEventListener('keydown', onStepChipKeydown);
      rail.appendChild(btn);
    });
    syncRail();
  }

  function syncRail() {
    var current = stepIndex(state.stepId);
    var chips = $('step-rail').querySelectorAll('.step-chip');
    for (var i = 0; i < chips.length; i += 1) {
      var chip = chips[i];
      var isActive = i === current;
      chip.classList.toggle('is-active', isActive);
      chip.classList.toggle('is-done', i < current);
      chip.setAttribute('aria-current', isActive ? 'step' : 'false');
      chip.tabIndex = isActive ? 0 : -1;
    }
  }

  function onStepChipKeydown(ev) {
    var keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (keys.indexOf(ev.key) < 0) return;
    ev.preventDefault();
    var idx = stepIndex(state.stepId);
    if (ev.key === 'ArrowLeft') idx = (idx + P.steps.length - 1) % P.steps.length;
    else if (ev.key === 'ArrowRight') idx = (idx + 1) % P.steps.length;
    else if (ev.key === 'Home') idx = 0;
    else idx = P.steps.length - 1;
    var next = P.steps[idx];
    applyStep(next.id);
    var chip = $('step-rail').querySelector('[data-step="' + next.id + '"]');
    if (chip) chip.focus();
  }

  function updateStepCopy(step) {
    var idx = stepIndex(step.id) + 1;
    $('step-tag').textContent = '第 ' + idx + ' 步 · 高亮 ' + (step.highlight === 'data' ? '数据空间' : '参数空间');
    var wrap = $('step-copy');
    wrap.classList.add('is-switching');
    window.setTimeout(function () {
      $('step-text').textContent = step.copy;
      wrap.classList.remove('is-switching');
    }, reducedMotion ? 0 : 80);
  }

  function applyHighlight() {
    $('data-panel').dataset.highlight = state.highlight === 'data' ? 'true' : 'false';
    $('param-panel').dataset.highlight = state.highlight === 'params' ? 'true' : 'false';
  }

  /**
   * 套用某一步：暂停 → 设 dataset / α / 起点 / mode / highlight → 重置轨迹 → 按 mode 播放。
   */
  function applyStep(stepId, opts) {
    var options = opts || {};
    var step = stepById(stepId);
    if (!step) return;

    pausePlayback();
    hideToast();
    hideStatusHint();
    playToken += 1;

    state.stepId = step.id;
    state.mode = step.mode;
    state.highlight = step.highlight;
    state.alpha = step.alpha;
    state.k0 = step.k0;
    state.b0 = step.b0;
    state.stopAt = null;

    if (state.datasetId !== step.dataset) loadDataset(step.dataset);
    $('dataset-select').value = state.datasetId;

    state.k = step.k0;
    state.b = step.b0;
    setHistoryToCurrent(false);
    state.status = 'paused';

    // 步骤 1/2 强制残差块；3/4/5 强制轨迹（不反向关闭另一个开关）
    if (step.highlight === 'data') state.toggles.residual = true;
    else state.toggles.trail = true;

    syncToggleInputs();
    syncAlphaInputs();
    syncRail();
    applyHighlight();
    updateStepCopy(step);
    updateAll();

    announce('第 ' + (stepIndex(step.id) + 1) + ' 步：' + step.title + '，高亮 ' +
      (step.highlight === 'data' ? '数据空间' : '参数空间'));

    if (step.mode === 'play' && !options.noAutoplay && !options.initial) {
      var token = playToken;
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () {
          if (token === playToken && state.status === 'paused') play();
        });
      });
    }
  }

  /* ------------------------------------------------------------------ *
   * 播放 / 单步 / 重置
   * ------------------------------------------------------------------ */

  function invalidatePlan() {
    plan = null;
  }

  function limitValue() {
    return state.stopAt == null ? HARD_LIMIT : Math.min(HARD_LIMIT, state.stopAt);
  }

  function atLimit() {
    return state.history.length - 1 >= limitValue();
  }

  function reachedLimit() {
    pausePlayback();
    state.status = 'paused';
    var limit = limitValue();
    showStatusHint('已到本次上限（' + limit + ' 步）仍未收敛，可以继续播放或调大 α。');
    announce('已到本次上限 ' + limit + ' 步，仍未收敛');
    updateAll();
  }

  function markConverged() {
    state.status = 'converged';
    pausePlayback();
    state.history[state.history.length - 1].converged = true;
    showStatusHint('已收敛：梯度接近 0，损失几乎不再下降。');
    announce('已收敛：梯度接近 0，损失几乎不再下降');
    updateAll();
  }

  function markDiverged() {
    state.status = 'diverged';
    pausePlayback();
    hideStatusHint();
    showToast('已发散：损失变成 NaN 或超过 1e12，迭代已停止。把 α 调小，再点「重置」。');
    announce('已发散：损失超过阈值，迭代已停止');
    updateAll();
  }

  /**
   * 走一步：用 runDetailed 预生成从当前点出发的完整路径，再逐条消费，
   * 保证 converged / diverged 的判定与 src/lib 完全一致。
   *
   * @returns {boolean} 是否真的走了一步。
   */
  function stepOnce() {
    if (state.status === 'converged' || state.status === 'diverged' || state.status === 'loading') return false;
    if (atLimit()) {
      reachedLimit();
      return false;
    }

    if (!plan) {
      var res = K.runDetailed(state.dataset.points, {
        k0: state.k,
        b0: state.b,
        alpha: state.alpha,
        steps: HARD_LIMIT,
      });
      plan = { res: res, idx: 0, alpha: state.alpha, datasetId: state.datasetId };
      if (res.history[0].converged || res.history[0].diverged) {
        if (res.history[0].diverged) markDiverged();
        else markConverged();
        return false;
      }
    }

    if (plan.alpha !== state.alpha || plan.datasetId !== state.datasetId) {
      invalidatePlan();
      return stepOnce();
    }

    if (plan.idx >= plan.res.history.length - 1) {
      reachedLimit();
      return false;
    }

    plan.idx += 1;
    var entry = plan.res.history[plan.idx];
    state.k = entry.k;
    state.b = entry.b;
    state.history.push(entry);

    if (entry.diverged) {
      markDiverged();
      return true;
    }
    if (entry.converged) {
      markConverged();
      return true;
    }

    // 震荡提示：连续 3 步损失回升
    var h = state.history;
    if (h.length >= 4) {
      var l1 = h[h.length - 1].loss;
      var l2 = h[h.length - 2].loss;
      var l3 = h[h.length - 3].loss;
      var l4 = h[h.length - 4].loss;
      if (Number.isFinite(l1) && Number.isFinite(l2) && Number.isFinite(l3) && Number.isFinite(l4) &&
          l1 > l2 && l2 > l3 && l3 > l4) {
        showStatusHint('损失回升，α 可能太大', 6000);
      }
    }

    if (state.history.length - 1 - (announceStep < 0 ? 0 : announceStep) >= 6 || announceStep < 0) {
      announceStep = state.history.length - 1;
      announce('第 ' + announceStep + ' 步：k=' + F.fmtCoord(state.k) + '，b=' + F.fmtCoord(state.b) +
        '，J=' + F.fmtLoss(entry.loss));
    }

    updateAll();
    return true;
  }

  function play() {
    if (state.status === 'playing' || state.status === 'loading') return;
    if (state.status === 'converged' || state.status === 'diverged') return;
    if (atLimit()) state.stopAt = null; // 继续播放：解除场景上限
    hideStatusHint();
    invalidatePlan();
    playAcc = 0;
    announceStep = -1;
    state.status = 'playing';
    updateAll();
    announce('开始下降');
  }

  function pausePlayback() {
    if (state.status === 'playing') {
      state.status = 'paused';
      updateAll();
    }
  }

  function togglePlay() {
    if (state.status === 'playing') pausePlayback();
    else play();
  }

  function manualStep() {
    if (state.status === 'playing' || state.status === 'dragging' || state.status === 'loading') return;
    if (state.status === 'converged' || state.status === 'diverged') return;
    pausePlayback();
    // 单步前把状态切到暂停，走完一步后仍保持暂停
    state.status = 'paused';
    if (stepOnce()) {
      state.manualStepEntry = state.history[state.history.length - 1];
      state.manualStepTime = window.performance.now();
    }
    updateAll();
  }

  function resetRun() {
    pausePlayback();
    hideToast();
    hideStatusHint();
    state.k = state.k0;
    state.b = state.b0;
    state.stopAt = null;
    invalidatePlan();
    setHistoryToCurrent(false);
    state.status = 'paused';
    announceStep = -1;
    updateAll();
    announce('已重置到起点 (' + F.fmtCoord(state.k0) + ', ' + F.fmtCoord(state.b0) + ')');
  }

  /* ------------------------------------------------------------------ *
   * 控件
   * ------------------------------------------------------------------ */

  function alphaFromSlider(v) {
    return 0.0005 * Math.pow(1000, v / 1000);
  }

  function sliderFromAlpha(a) {
    var t = Math.round(1000 * Math.log(a / 0.0005) / Math.log(1000));
    return clamp(t, 0, 1000);
  }

  function setAlpha(a, opts) {
    var options = opts || {};
    state.alpha = a;
    // 已收敛时改 α 等价于「重新开始」：退出收敛态，回到已暂停（DESIGN §6.4）
    if (state.status === 'converged') {
      state.status = 'paused';
      hideStatusHint();
    }
    invalidatePlan();
    syncAlphaInputs();
    if (!options.skipReadout) updateReadouts();
    scheduleDraw();
  }

  function syncAlphaInputs() {
    $('alpha-slider').value = String(sliderFromAlpha(state.alpha));
    $('alpha-value').textContent = F.fmtAlpha(state.alpha);
    $('alpha-slider').setAttribute('aria-valuetext', F.fmtAlpha(state.alpha));
    $('readout-alpha').textContent = F.fmtAlpha(state.alpha);
    syncScenarioChips();
  }

  function syncScenarioChips() {
    P.alphaScenarios.forEach(function (sc) {
      var btn = $('alpha-preset-' + sc.id);
      if (!btn) return;
      var on = Math.abs(state.alpha - sc.alpha) < 1e-9;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function syncToggleInputs() {
    $('toggle-residual').checked = state.toggles.residual;
    $('toggle-trail').checked = state.toggles.trail;
  }

  function syncSpeedInput() {
    $('speed-range').value = String(state.speed);
    $('speed-value').textContent = state.speed + ' 步/秒';
    $('speed-range').setAttribute('aria-valuetext', state.speed + ' 步/秒');
  }

  function syncControls() {
    var st = state.status;
    var busy = st === 'dragging' || st === 'loading';
    var dead = st === 'converged' || st === 'diverged';

    var playText = st === 'playing' ? '⏸ 暂停' :
      (st === 'converged' ? '✓ 已收敛' : st === 'diverged' ? '! 已发散' : '▶ 播放');
    var playDisabled = busy || dead;
    var playPressed = st === 'playing' ? 'true' : 'false';

    // 主控制条与两个放大层的播放按钮保持完全一致（含文案 / disabled / aria-pressed）。
    ['btn-play', 'zoom-data-play', 'zoom-param-play'].forEach(function (id) {
      var playBtn = $(id);
      if (!playBtn) return;
      playBtn.disabled = playDisabled;
      playBtn.textContent = playText;
      playBtn.setAttribute('aria-pressed', playPressed);
    });

    var stepDisabled = busy || st === 'playing' || dead;
    ['btn-step', 'zoom-data-step', 'zoom-param-step'].forEach(function (id) {
      var stepBtn = $(id);
      if (stepBtn) stepBtn.disabled = stepDisabled;
    });

    var resetDisabled = busy;
    ['btn-reset', 'zoom-data-reset', 'zoom-param-reset'].forEach(function (id) {
      var resetBtn = $(id);
      if (resetBtn) resetBtn.disabled = resetDisabled;
    });

    $('dataset-select').disabled = busy;
    $('alpha-slider').disabled = st === 'dragging';

    P.alphaScenarios.forEach(function (sc) {
      var btn = $('alpha-preset-' + sc.id);
      if (btn) btn.disabled = busy;
    });

    var chips = $('step-rail').querySelectorAll('.step-chip');
    for (var i = 0; i < chips.length; i += 1) chips[i].disabled = st === 'dragging';

    $('data-canvas').style.cursor = dead ? 'not-allowed' : 'grab';
  }

  function updateReadouts() {
    var points = state.dataset.points;
    var loss = lossNow();
    var g = gradNow();
    var iter = Math.max(0, state.history.length - 1);
    var norm = Math.hypot(g.dk, g.db);

    // 本步 ΔJ（读数带第 10 项）：方向口径与参数空间的上一步高亮一致。
    var djEl = $('readout-dj');
    var djNote = $('readout-dj-note');
    if (iter > 0) {
      var before = state.history[iter - 1].loss;
      var after = state.history[iter].loss;
      var trend = PV.lossDirection(before, after);
      var delta = after - before;
      djEl.textContent = F.fmtSigned(delta, 4);
      djEl.dataset.direction = trend;
      djNote.textContent = trend === 'down' ? '下降' :
        trend === 'up' ? '回升' :
        trend === 'flat' ? '持平' : '损失超出数值范围';
    } else {
      djEl.textContent = F.DASH;
      djEl.dataset.direction = 'idle';
      djNote.textContent = '尚未迭代';
    }

    $('readout-k').textContent = F.fmtCoord(state.k);
    $('readout-b').textContent = F.fmtCoord(state.b);
    $('readout-loss').textContent = F.fmtLoss(loss);
    $('readout-loss-sub').textContent = '初始 ' + F.fmtLoss(state.initialLoss);
    $('readout-iter').textContent = String(iter);
    $('readout-dk').textContent = F.fmtGrad(g.dk);
    $('readout-db').textContent = F.fmtGrad(g.db);

    $('legend-sse').textContent = F.fmtLoss(K.sumSquaredError(state.k, state.b, points));
    $('legend-mse').textContent = F.fmtLoss(K.mse(state.k, state.b, points));

    $('slice-meta').textContent = '固定 b = ' + F.fmtCoord(state.b) + ' · 只看 k';
    $('slice-slope').textContent = '斜率 ∂J/∂k = ' + F.fmtSigned(g.dk, 3);

    $('grad-vector').textContent = '(' + F.fmtGrad(g.dk) + ', ' + F.fmtGrad(g.db) + ')';
    $('grad-norm').textContent = F.fmtLoss(norm);
    $('grad-step').textContent = '(' + F.fmtSigned(-state.alpha * g.dk, 3) + ', ' + F.fmtSigned(-state.alpha * g.db, 3) + ')';

    $('data-dim').textContent = 'n=' + points.length + ' · ' + state.dataset.name;
    $('param-dim').textContent = 'k ∈ [' + state.view.kRange[0] + ', ' + state.view.kRange[1] +
      '] · b ∈ [' + state.view.bRange[0] + ', ' + state.view.bRange[1] + ']';
    $('data-mode-badge').textContent = state.toggles.residual ? '残差平方块 · 开' : '残差平方块 · 关';
    $('param-mode-badge').textContent = state.toggles.trail ? '轨迹 · 开' : '轨迹 · 关';

    applyPill($('status-pill'), state.status);
    applyPill($('topbar-status'), state.status);

    $('data-canvas').setAttribute('aria-label', '数据空间：' + points.length + ' 个点，当前直线 k=' +
      F.fmtCoord(state.k) + '，b=' + F.fmtCoord(state.b) + '，J=' + F.fmtLoss(loss));
    $('param-canvas').setAttribute('aria-label', '参数空间三维曲面：当前点 (' + F.fmtCoord(state.k) + ', ' +
      F.fmtCoord(state.b) + ')，损失 ' + F.fmtLoss(loss) + '，轨迹 ' + iter + ' 步');

    // 放大层读数：两图共用一行 k / b / J，只显示当前状态的数值快照。
    var zoomReadout = 'k=' + F.fmtCoord(state.k) + ' · b=' + F.fmtCoord(state.b) + ' · J=' + F.fmtLoss(loss);
    var dataZoomReadout = $('zoom-data-readout');
    if (dataZoomReadout) dataZoomReadout.textContent = zoomReadout;
    var paramZoomReadout = $('zoom-param-readout');
    if (paramZoomReadout) paramZoomReadout.textContent = zoomReadout;

    syncControls();
  }

  function updateAll() {
    updateReadouts();
    scheduleDraw();
  }

  /* ------------------------------------------------------------------ *
   * 数据集 / α 场景交互
   * ------------------------------------------------------------------ */

  function changeDataset(id) {
    if (id === state.datasetId) return;
    pausePlayback();
    hideToast();
    hideStatusHint();
    state.status = 'loading';
    $('data-panel').classList.add('is-loading');
    $('param-panel').classList.add('is-loading');
    updateAll();

    window.clearTimeout(loadingTimer);
    loadingTimer = window.setTimeout(function () {
      loadDataset(id);
      state.k = state.k0;
      state.b = state.b0;
      invalidatePlan();
      setHistoryToCurrent(false);
      state.status = 'paused';
      $('data-panel').classList.remove('is-loading');
      $('param-panel').classList.remove('is-loading');
      updateAll();
      announce('已切换到数据集：' + state.dataset.name);
    }, reducedMotion ? 0 : 280);
  }

  function applyScenario(id) {
    var sc = null;
    for (var i = 0; i < P.alphaScenarios.length; i += 1) {
      if (P.alphaScenarios[i].id === id) sc = P.alphaScenarios[i];
    }
    if (!sc) return;

    pausePlayback();
    hideToast();
    hideStatusHint();
    state.k0 = sc.k0;
    state.b0 = sc.b0;
    state.k = sc.k0;
    state.b = sc.b0;
    state.alpha = sc.alpha;
    state.stopAt = sc.maxSteps;

    if (state.datasetId !== sc.dataset) {
      loadDataset(sc.dataset);
      $('dataset-select').value = state.datasetId;
    }

    invalidatePlan();
    setHistoryToCurrent(false);
    syncAlphaInputs();
    state.status = 'paused';
    updateAll();
    announce('α 场景：' + sc.name + '，α = ' + F.fmtAlpha(sc.alpha));
    play();
  }

  /* ------------------------------------------------------------------ *
   * 绘制
   * ------------------------------------------------------------------ */

  /**
   * 让画布在最近的 .canvas-box 里做 contain 缩放：
   * scale = min(boxW / logicalW, boxH / logicalH)，只改内联 CSS 尺寸，
   * backing store 仍由 LG_CANVAS.fit 按 CSS 像素 × dpr 处理，逻辑坐标不变。
   * 容器太小 / 隐藏时跳过；尺寸没变化不重复写，避免 ResizeObserver 抖动。
   */
  function layoutOneCanvas(canvasId, logicalW, logicalH) {
    var canvas = $(canvasId);
    if (!canvas || typeof canvas.closest !== 'function') return;
    var box = canvas.closest('.canvas-box');
    if (!box) return;
    if (box.getClientRects().length === 0) return; // 容器隐藏
    var boxW = box.clientWidth;
    var boxH = box.clientHeight;
    if (boxW < 4 || boxH < 4) return;

    var scale = Math.min(boxW / logicalW, boxH / logicalH);
    var width = Math.round(logicalW * scale);
    var height = Math.round(logicalH * scale);
    if (width < 4 || height < 4) return;

    var nextW = width + 'px';
    var nextH = height + 'px';
    if (canvas.style.width === nextW && canvas.style.height === nextH) return;
    canvas.style.width = nextW;
    canvas.style.height = nextH;
  }

  function layoutCanvases() {
    for (var i = 0; i < CANVAS_SIZES.length; i += 1) {
      layoutOneCanvas(CANVAS_SIZES[i].id, CANVAS_SIZES[i].w, CANVAS_SIZES[i].h);
    }
  }

  function scheduleDraw() {
    dirty = true;
  }

  function draw() {
    // 放大时只画当前层需要的画布：数据层画数据 + L(k) 截面，参数层只画参数图。
    var drawData = !zoom.open || zoom.kind === 'data';
    var drawParam = !zoom.open || zoom.kind === 'param';
    var drawSlice = !zoom.open || zoom.kind === 'data';

    if (drawData) {
      DV.draw($('data-canvas'), {
        points: state.points,
        view: state.view,
        k: state.k,
        b: state.b,
        toggles: state.toggles,
      });
    }
    if (drawParam) PV.draw($('param-canvas'), state, window.performance.now());
    if (drawSlice) SV.draw($('slice-canvas'), state);
    if (nc.open) NV.draw($('nc-canvas'), nc);
  }

  /* ------------------------------------------------------------------ *
   * 指针 / 键盘（主实验）
   * ------------------------------------------------------------------ */

  function beginDrag(kind, ev) {
    drag = {
      kind: kind,
      startK: state.k,
      startB: state.b,
      startData: DV.toData($('data-canvas'), state.view, ev.clientX, ev.clientY),
    };
    pausePlayback();
    state.status = 'dragging';
    setHistoryToCurrent(true);
    hideToast();
    updateAll();
  }

  function onDataPointerDown(ev) {
    if (state.status === 'diverged' || state.status === 'loading') return;
    var canvas = $('data-canvas');
    var hit = DV.hitTest(canvas, state.view, state.k, state.b, ev.clientX, ev.clientY);
    if (!hit) return;
    ev.preventDefault();
    canvas.setPointerCapture(ev.pointerId);
    beginDrag(hit === 'handle' || ev.shiftKey ? 'k' : 'b', ev);
  }

  function onDataPointerMove(ev) {
    var canvas = $('data-canvas');
    if (!drag) {
      if (state.status === 'diverged' || state.status === 'loading') return;
      var hover = DV.hitTest(canvas, state.view, state.k, state.b, ev.clientX, ev.clientY);
      canvas.style.cursor = hover ? 'grab' : 'default';
      return;
    }
    var d = DV.toData(canvas, state.view, ev.clientX, ev.clientY);
    if (drag.kind === 'k') {
      var hx = DV.handleX(state.view);
      state.k = clamp((d.y - state.b) / hx, state.view.kRange[0], state.view.kRange[1]);
    } else {
      state.b = clamp(drag.startB + (d.y - drag.startData.y), state.view.bRange[0], state.view.bRange[1]);
    }
    setHistoryToCurrent(true);
    updateAll();
  }

  function endDrag() {
    if (!drag) return;
    drag = null;
    state.status = 'paused';
    updateAll();
    announce('拖动结束：k=' + F.fmtCoord(state.k) + '，b=' + F.fmtCoord(state.b) +
      '，J=' + F.fmtLoss(lossNow()));
  }

  function cancelDrag() {
    if (!drag) return;
    state.k = drag.startK;
    state.b = drag.startB;
    drag = null;
    state.status = 'paused';
    setHistoryToCurrent(true);
    updateAll();
  }

  function onDataPointerUp(ev) {
    var canvas = $('data-canvas');
    if (canvas.hasPointerCapture && canvas.hasPointerCapture(ev.pointerId)) {
      canvas.releasePointerCapture(ev.pointerId);
    }
    endDrag();
  }

  function onDataKey(ev) {
    if (state.status === 'diverged' || state.status === 'loading') return;
    var k = state.k;
    var b = state.b;
    var stepK = ev.shiftKey ? 0.1 : 0.01;
    var stepB = ev.shiftKey ? 1 : 0.1;
    if (ev.key === 'ArrowLeft') k -= stepK;
    else if (ev.key === 'ArrowRight') k += stepK;
    else if (ev.key === 'ArrowUp') b += stepB;
    else if (ev.key === 'ArrowDown') b -= stepB;
    else return;
    ev.preventDefault();
    pausePlayback();
    state.k = clamp(k, state.view.kRange[0], state.view.kRange[1]);
    state.b = clamp(b, state.view.bRange[0], state.view.bRange[1]);
    state.status = 'paused';
    setHistoryToCurrent(true);
    updateAll();
  }

  function onParamPointerDown(ev) {
    if (state.status === 'diverged' || state.status === 'loading') return;
    if (ev.button !== 0 || !PV.hitPoint(ev.currentTarget, state, ev.clientX, ev.clientY)) return;
    ev.preventDefault();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    drag = { kind: 'point', startK: state.k, startB: state.b };
    pausePlayback();
    state.status = 'dragging';
    setHistoryToCurrent(true);
    hideToast();
    updateAll();
  }

  function onParamPointerMove(ev) {
    var canvas = $('param-canvas');
    if (!drag) {
      if (state.status === 'diverged' || state.status === 'loading') return;
      canvas.style.cursor = PV.hitPoint(canvas, state, ev.clientX, ev.clientY) ? 'grab' : 'default';
      return;
    }
    if (drag.kind !== 'point') return;
    var p = PV.toParam(canvas, state.view, ev.clientX, ev.clientY);
    state.k = clamp(p.k, state.view.kRange[0], state.view.kRange[1]);
    state.b = clamp(p.b, state.view.bRange[0], state.view.bRange[1]);
    setHistoryToCurrent(true);
    updateAll();
  }

  function onParamPointerUp(ev) {
    if (!drag || drag.kind !== 'point') return;
    var canvas = $('param-canvas');
    if (canvas.hasPointerCapture && canvas.hasPointerCapture(ev.pointerId)) {
      canvas.releasePointerCapture(ev.pointerId);
    }
    endDrag();
  }

  function onParamKey(ev) {
    if (state.status === 'diverged' || state.status === 'loading') return;
    var k = state.k;
    var b = state.b;
    var stepK = ev.shiftKey ? 0.5 : 0.05;
    var stepB = ev.shiftKey ? 1 : 0.1;
    if (ev.key === 'ArrowLeft') k -= stepK;
    else if (ev.key === 'ArrowRight') k += stepK;
    else if (ev.key === 'ArrowUp') b += stepB;
    else if (ev.key === 'ArrowDown') b -= stepB;
    else return;
    ev.preventDefault();
    pausePlayback();
    state.k = clamp(k, state.view.kRange[0], state.view.kRange[1]);
    state.b = clamp(b, state.view.bRange[0], state.view.bRange[1]);
    state.status = 'paused';
    setHistoryToCurrent(true);
    updateAll();
  }

  /* ------------------------------------------------------------------ *
   * 放大演示层（数据空间 / 参数空间）
   * ------------------------------------------------------------------ */

  function zoomCardFor(kind) {
    return kind === 'data' ? $('data-panel') : kind === 'param' ? $('param-panel') : null;
  }

  function zoomTriggerFor(kind) {
    return kind === 'data' ? $('zoom-data') : kind === 'param' ? $('zoom-param') : null;
  }

  function zoomCloseFor(kind) {
    return kind === 'data' ? $('zoom-data-close') : kind === 'param' ? $('zoom-param-close') : null;
  }

  function isNodeVisible(node) {
    if (!node) return false;
    if (typeof node.getClientRects === 'function' && node.getClientRects().length > 0) return true;
    return node.offsetParent !== null;
  }

  function canFocus(node) {
    return !!node && typeof node.focus === 'function' && node !== document.body &&
      node !== document.documentElement && document.contains(node) && isNodeVisible(node);
  }

  /**
   * 放大时把背景整体设为 inert；记录原本就 inert 的节点，关闭时按原样恢复。
   * #open-particles 所在的工具条在 #controls 内，已被覆盖。
   */
  function setZoomInert(kind) {
    zoomInerted = [];
    var nodes = [
      document.querySelector('.topbar'),
      document.querySelector('.steps'),
      $('readouts'),
      $('controls'),
      kind === 'data' ? $('param-panel') : $('data-panel'),
    ];
    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      if (!node) continue;
      var wasInert = node.hasAttribute('inert');
      if (!wasInert) node.setAttribute('inert', '');
      zoomInerted.push({ node: node, wasInert: wasInert });
    }
  }

  function clearZoomInert() {
    for (var i = 0; i < zoomInerted.length; i += 1) {
      var item = zoomInerted[i];
      if (!item.wasInert) item.node.removeAttribute('inert');
    }
    zoomInerted = [];
  }

  /** 放大卡片内可 Tab 到的元素：画布 + 未禁用按钮（关闭、播放、单步、重置）。 */
  function zoomFocusables() {
    var card = zoomCardFor(zoom.kind);
    if (!card || typeof card.querySelectorAll !== 'function') return [];
    var nodes = card.querySelectorAll(
      'button:not([disabled]), canvas, [tabindex]:not([tabindex="-1"])'
    );
    var list = [];
    for (var i = 0; i < nodes.length; i += 1) {
      if (isNodeVisible(nodes[i])) list.push(nodes[i]);
    }
    return list;
  }

  function onZoomTrapKeydown(ev) {
    if (!zoom.open || ev.key !== 'Tab') return;
    var list = zoomFocusables();
    if (!list.length) {
      ev.preventDefault();
      return;
    }
    var active = document.activeElement;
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

  function openZoom(kind) {
    if (zoom.open || nc.open || (kind !== 'data' && kind !== 'param')) return;
    var card = zoomCardFor(kind);
    if (!card) return;
    var trigger = zoomTriggerFor(kind);
    var active = document.activeElement;
    zoom.lastFocused = active && active !== document.body && active !== document.documentElement
      ? active : null;
    zoom.open = true;
    zoom.kind = kind;

    setZoomInert(kind);
    card.classList.add('is-zoomed');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', kind === 'data' ? '数据空间放大演示' : '参数空间放大演示');
    var backdrop = $('zoom-backdrop');
    if (backdrop) backdrop.hidden = false;
    document.body.classList.add('zoom-open');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');

    if (!zoomTrapBound) {
      document.addEventListener('keydown', onZoomTrapKeydown);
      zoomTrapBound = true;
    }

    announce(kind === 'data' ? '已放大数据空间图' : '已放大参数空间图');

    // 等 CSS 的 is-zoomed 布局生效后再量画布容器；否则会沿用放大前的尺寸。
    window.requestAnimationFrame(function () {
      if (!zoom.open) return;
      layoutCanvases();
      scheduleDraw();
      var closeBtn = zoomCloseFor(kind);
      if (closeBtn) closeBtn.focus();
    });
  }

  function closeZoom() {
    if (!zoom.open) return;
    var kind = zoom.kind;
    var card = zoomCardFor(kind);
    var trigger = zoomTriggerFor(kind);
    var lastFocused = zoom.lastFocused;

    if (card) {
      card.classList.remove('is-zoomed');
      card.removeAttribute('role');
      card.removeAttribute('aria-modal');
      card.removeAttribute('aria-label');
    }
    var backdrop = $('zoom-backdrop');
    if (backdrop) backdrop.hidden = true;
    document.body.classList.remove('zoom-open');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (zoomTrapBound) {
      document.removeEventListener('keydown', onZoomTrapKeydown);
      zoomTrapBound = false;
    }
    clearZoomInert();

    zoom.open = false;
    zoom.kind = null;
    zoom.lastFocused = null;

    if (canFocus(lastFocused) && card && card.contains(lastFocused)) lastFocused.focus();
    else if (trigger) trigger.focus();

    layoutCanvases();
    scheduleDraw();
    announce('已退出放大演示');
  }

  /* --- 双击 / 拖拽冲突：位移 > 6px 视为拖拽，其后 400ms 内的 dblclick 忽略 --- */

  function onCanvasTapDown(kind, ev) {
    var tap = canvasTap[kind];
    tap.down = true;
    tap.dragged = false;
    tap.startX = ev.clientX;
    tap.startY = ev.clientY;
  }

  function onCanvasTapMove(kind, ev) {
    var tap = canvasTap[kind];
    if (!tap.down || tap.dragged) return;
    if (Math.hypot(ev.clientX - tap.startX, ev.clientY - tap.startY) > 6) tap.dragged = true;
  }

  function onCanvasTapUp(kind) {
    var tap = canvasTap[kind];
    if (!tap.down) return;
    tap.down = false;
    if (tap.dragged) tap.suppressUntil = window.performance.now() + 400;
  }

  function onCanvasDoubleClick(kind) {
    var tap = canvasTap[kind];
    if (window.performance.now() < tap.suppressUntil) return;
    openZoom(kind);
  }

  function bindCanvasZoom(canvasId, kind) {
    var canvas = $(canvasId);
    if (!canvas) return;
    canvas.addEventListener('pointerdown', function (ev) { onCanvasTapDown(kind, ev); });
    canvas.addEventListener('pointermove', function (ev) { onCanvasTapMove(kind, ev); });
    canvas.addEventListener('pointerup', function () { onCanvasTapUp(kind); });
    canvas.addEventListener('pointercancel', function () { onCanvasTapUp(kind); });
    canvas.addEventListener('dblclick', function () { onCanvasDoubleClick(kind); });
    // canvas 聚焦时 Enter 打开对应放大层（方向键仍走 onDataKey / onParamKey）。
    canvas.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      openZoom(kind);
    });
  }

  /* ------------------------------------------------------------------ *
   * 进阶卡片
   * ------------------------------------------------------------------ */

  function ncReset() {
    nc.x = nc.x0;
    nc.history = [{ step: 0, x: nc.x0, fx: NC.f(nc.x0), dfx: NC.df(nc.x0) }];
    nc.plan = null;
    nc.idx = 0;
    nc.steps = 0;
    nc.kind = null;
    nc.status = 'idle';
    ncAcc = 0;
    updateNC();
  }

  function ncEnsurePlan() {
    if (!nc.plan) {
      nc.plan = NC.runLocal(nc.x0, NC.DEFAULT_BETA, NC.MAX_STEPS);
      if (nc.plan.history[0].converged) {
        nc.kind = nc.plan.kind;
        nc.status = nc.plan.kind;
      }
    }
    return nc.plan;
  }

  function ncFinish(kind, status) {
    nc.kind = kind;
    nc.status = status;
    ncPlayStop();
    updateNC();
    var text = status === 'global' ? '全局最优' : status === 'local' ? '局部最优' : '达到上限';
    announce('非凸演示：' + text + '，x = ' + F.fmtCoord(nc.x));
  }

  function ncPlayStop() {
    if (nc.status === 'playing') nc.status = 'paused';
  }

  function ncStepOnce() {
    if (nc.status === 'local' || nc.status === 'global' || nc.status === 'limit') return false;
    var p = ncEnsurePlan();
    if (nc.idx >= p.history.length - 1) {
      nc.status = p.converged ? p.kind : 'limit';
      nc.kind = p.converged ? p.kind : null;
      ncPlayStop();
      updateNC();
      return false;
    }
    nc.idx += 1;
    var entry = p.history[nc.idx];
    nc.x = entry.x;
    nc.steps = entry.step;
    nc.history.push(entry);
    if (p.converged && nc.idx === p.history.length - 1) {
      ncFinish(p.kind, p.kind);
      return true;
    }
    if (!p.converged && nc.idx === p.history.length - 1) {
      ncFinish(null, 'limit');
      return true;
    }
    updateNC();
    return true;
  }

  function ncPlayToggle() {
    if (nc.status === 'local' || nc.status === 'global' || nc.status === 'limit') return;
    if (nc.status === 'playing') {
      nc.status = 'paused';
    } else {
      if (!nc.open) setNCOpen(true);
      ncEnsurePlan();
      if (nc.status === 'local' || nc.status === 'global') { updateNC(); return; }
      nc.status = 'playing';
      ncAcc = 0;
    }
    updateNC();
  }

  function ncSetStart(x0) {
    nc.x0 = x0;
    nc.started = true;
    nc.status = 'idle';
    ncReset();
    syncNCStarts();
    announce('非凸演示：从 ' + x0 + ' 出发');
  }

  function syncNCStarts() {
    $('nc-start-left').classList.toggle('is-on', nc.x0 === -2);
    $('nc-start-left').setAttribute('aria-pressed', nc.x0 === -2 ? 'true' : 'false');
    $('nc-start-right').classList.toggle('is-on', nc.x0 === 0.4);
    $('nc-start-right').setAttribute('aria-pressed', nc.x0 === 0.4 ? 'true' : 'false');
  }

  var NC_PILL = {
    idle: { cls: 'paused', text: '未开始' },
    paused: { cls: 'paused', text: '⏸ 已暂停' },
    playing: { cls: 'playing', text: '下降中' },
    local: { cls: 'converged', text: '局部最优' },
    global: { cls: 'converged', text: '全局最优' },
    limit: { cls: 'dragging', text: '达到上限' },
  };

  function updateNC() {
    var info = NC_PILL[nc.status] || NC_PILL.idle;
    var pill = $('nc-status');
    pill.className = 'pill ' + info.cls;
    var txt = pill.querySelector('.pill-text');
    if (txt) txt.textContent = info.text;

    $('nc-x').textContent = F.fmtCoord(nc.x);
    $('nc-fx').textContent = F.fmtCoord(NC.f(nc.x));
    $('nc-dfx').textContent = F.fmtGrad(NC.df(nc.x));
    $('nc-steps').textContent = String(nc.steps);

    $('nc-play').disabled = nc.status === 'local' || nc.status === 'global' || nc.status === 'limit';
    $('nc-play').textContent = nc.status === 'playing' ? '⏸ 暂停' : '▶ 播放';
    $('nc-play').setAttribute('aria-pressed', nc.status === 'playing' ? 'true' : 'false');
    $('nc-step').disabled = nc.status === 'playing' || nc.status === 'local' ||
      nc.status === 'global' || nc.status === 'limit';
    $('nc-summary').textContent = ncSummaryText();
    syncNCStarts();
    scheduleDraw();
  }

  function ncSummaryText() {
    if (nc.status === 'local') return '停在浅谷 x=' + F.fmtCoord(nc.x);
    if (nc.status === 'global') return '停在深谷 x=' + F.fmtCoord(nc.x);
    if (nc.status === 'limit') return '达到 200 步上限';
    if (nc.status === 'playing') return '下降中 x=' + F.fmtCoord(nc.x);
    if (nc.status === 'paused') return '已暂停 x=' + F.fmtCoord(nc.x);
    if (!nc.started) return '点「进阶」打开';
    return '未开始 · 起点 ' + (nc.x0 === -2 ? '−2' : '0.4');
  }

  /** 进阶模态打开时让背景 inert（设置层用 .app inert；这里不能包住模态自身）。 */
  var ncInerted = [];

  function setNCInert(on) {
    if (on) {
      ncInerted = [];
      [document.querySelector('.topbar'), $('teaching-view')].forEach(function (node) {
        if (!node) return;
        var wasInert = node.hasAttribute('inert');
        if (!wasInert) node.setAttribute('inert', '');
        ncInerted.push({ node: node, wasInert: wasInert });
      });
      return;
    }
    for (var i = 0; i < ncInerted.length; i += 1) {
      var item = ncInerted[i];
      if (!item.wasInert) item.node.removeAttribute('inert');
    }
    ncInerted = [];
  }

  /** 进阶卡改为模态层：backdrop + hidden + body 锁滚动 + 焦点进入/归还。 */
  function setNCOpen(open) {
    if (open && zoom.open) closeZoom();
    nc.open = open;
    var panel = $('nc-panel');
    var backdrop = $('nc-backdrop');
    panel.hidden = !open;
    panel.dataset.state = open ? 'expanded' : 'collapsed';
    if (backdrop) backdrop.hidden = !open;
    $('nc-body').hidden = !open;
    $('nc-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
    $('nc-toggle').textContent = '关闭';
    document.body.classList.toggle('nc-open', open);
    setNCInert(open);

    if (open) {
      // 与设置层一致：打开模态时先停止主播放，避免背景在遮罩下继续跑。
      pausePlayback();
      if (!nc.started) {
        nc.started = true;
        nc.x0 = 0.4;
        ncReset();
      } else {
        if (nc.status === 'playing') nc.status = 'paused';
        updateNC();
      }
      announce('已打开进阶卡片：有坑的曲面');
      window.requestAnimationFrame(function () {
        if (!nc.open) return;
        updateNC();
        var toggle = $('nc-toggle');
        if (toggle) toggle.focus();
      });
    } else {
      if (nc.status === 'playing') nc.status = 'paused';
      updateNC();
      if (!zoom.open) {
        var trigger = $('open-nc');
        if (trigger) trigger.focus();
      }
      announce('已关闭进阶卡片');
    }    scheduleDraw();
  }

  /* ------------------------------------------------------------------ *
   * 绑定
   * ------------------------------------------------------------------ */

  function bindControls() {
    $('dataset-select').addEventListener('change', function (ev) {
      changeDataset(ev.target.value);
    });

    $('alpha-slider').addEventListener('input', function (ev) {
      setAlpha(alphaFromSlider(Number(ev.target.value)));
    });

    P.alphaScenarios.forEach(function (sc) {
      var btn = $('alpha-preset-' + sc.id);
      if (btn) btn.addEventListener('click', function () { applyScenario(sc.id); });
    });

    $('btn-play').addEventListener('click', togglePlay);
    $('btn-step').addEventListener('click', manualStep);
    $('btn-reset').addEventListener('click', resetRun);

    $('speed-range').addEventListener('input', function (ev) {
      state.speed = clamp(Number(ev.target.value), 1, 20);
      syncSpeedInput();
    });

    $('toggle-residual').addEventListener('change', function (ev) {
      state.toggles.residual = ev.target.checked;
      updateAll();
    });

    $('toggle-trail').addEventListener('change', function (ev) {
      state.toggles.trail = ev.target.checked;
      updateAll();
    });

    var dataCanvas = $('data-canvas');
    dataCanvas.addEventListener('pointerdown', onDataPointerDown);
    dataCanvas.addEventListener('pointermove', onDataPointerMove);
    dataCanvas.addEventListener('pointerup', onDataPointerUp);
    dataCanvas.addEventListener('pointercancel', onDataPointerUp);
    dataCanvas.addEventListener('keydown', onDataKey);

    var paramCanvas = $('param-canvas');
    paramCanvas.addEventListener('pointerdown', onParamPointerDown);
    paramCanvas.addEventListener('pointermove', onParamPointerMove);
    paramCanvas.addEventListener('pointerup', onParamPointerUp);
    paramCanvas.addEventListener('pointercancel', onParamPointerUp);
    paramCanvas.addEventListener('keydown', onParamKey);

    // 放大入口：卡片按钮 / 画布双击 / 画布聚焦时 Enter（见 bindCanvasZoom）。
    bindCanvasZoom('data-canvas', 'data');
    bindCanvasZoom('param-canvas', 'param');
    ['data', 'param'].forEach(function (kind) {
      var trigger = $('zoom-' + kind);
      if (trigger) trigger.addEventListener('click', function () { openZoom(kind); });
      var closeBtn = $('zoom-' + kind + '-close');
      if (closeBtn) closeBtn.addEventListener('click', closeZoom);
      var playBtn = $('zoom-' + kind + '-play');
      if (playBtn) playBtn.addEventListener('click', togglePlay);
      var stepBtn = $('zoom-' + kind + '-step');
      if (stepBtn) stepBtn.addEventListener('click', manualStep);
      var resetBtn = $('zoom-' + kind + '-reset');
      if (resetBtn) resetBtn.addEventListener('click', resetRun);
    });
    var zoomBackdrop = $('zoom-backdrop');
    if (zoomBackdrop) zoomBackdrop.addEventListener('click', closeZoom);

    // 进阶卡：模态层，只能通过关闭按钮 / 遮罩 / Esc 退出。
    $('nc-toggle').addEventListener('click', function () { setNCOpen(false); });
    var openNc = $('open-nc');
    if (openNc) openNc.addEventListener('click', function () { setNCOpen(true); });
    var ncBackdrop = $('nc-backdrop');
    if (ncBackdrop) ncBackdrop.addEventListener('click', function () { setNCOpen(false); });
    $('nc-start-left').addEventListener('click', function () { ncSetStart(-2); });
    $('nc-start-right').addEventListener('click', function () { ncSetStart(0.4); });
    $('nc-reset').addEventListener('click', function () { ncReset(); announce('非凸演示：已重置'); });
    $('nc-step').addEventListener('click', function () { if (nc.open) { ncStepOnce(); updateNC(); } });
    $('nc-play').addEventListener('click', ncPlayToggle);

    document.addEventListener('keydown', onGlobalKey);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        pausePlayback();
        if (nc.status === 'playing') {
          nc.status = 'paused';
          updateNC();
        }
      }
    });

    window.addEventListener('resize', debounce(function () {
      layoutCanvases();
      scheduleDraw();
    }, 80));

    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function () { scheduleDraw(); });
      ['data-canvas', 'param-canvas', 'slice-canvas', 'nc-canvas'].forEach(function (id) {
        ro.observe($(id));
      });
    }

    // 设置层是覆盖整个 .app 的模态：打开时先退出放大层，避免 inert 冲突。
    document.addEventListener('lg:modal-change', function (ev) {
      if (!ev.detail || !ev.detail.open) return;
      if (zoom.open) closeZoom();
      pausePlayback();
    });
  }

  function debounce(fn, ms) {
    var timer = 0;
    return function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(fn, ms);
    };
  }

  function isField(el) {
    if (!el) return false;
    var tag = el.tagName;
    return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || el.isContentEditable;
  }

  function bindViews() {
    var lesson = $('teaching-view');
    var scene = $('particle-view');
    var showLesson = $('show-teaching');
    var showScene = $('show-particles');
    var particleView = window.LGUI.particleView;

    function selectView(show3D) {
      if (show3D) {
        if (zoom.open) closeZoom();
        if (nc.open) setNCOpen(false);
        pausePlayback();
        if (nc.status === 'playing') {
          nc.status = 'paused';
          updateNC();
        }
        if (drag) cancelDrag();
      }
      lesson.hidden = show3D;
      scene.hidden = !show3D;
      $('topbar-status').hidden = show3D;
      document.body.classList.toggle('view-3d', show3D);
      document.body.classList.toggle('view-2d', !show3D);
      showLesson.setAttribute('aria-pressed', String(!show3D));
      showScene.setAttribute('aria-pressed', String(show3D));
      showLesson.classList.toggle('is-on', !show3D);
      showScene.classList.toggle('is-on', show3D);
      particleView.setVisible(show3D);
      if (!show3D) {
        // 回二维：等布局恢复后再按新容器尺寸 contain 画布。
        window.requestAnimationFrame(function () {
          layoutCanvases();
          scheduleDraw();
        });
      }
    }

    showLesson.addEventListener('click', function () { selectView(false); });
    showScene.addEventListener('click', function () { selectView(true); });
    $('open-particles').addEventListener('click', function () {
      selectView(true);
      showScene.focus();
    });
    if (location.hash === '#particles') selectView(true);
  }

  function onGlobalKey(ev) {
    if (window.LGUI && window.LGUI.settings && window.LGUI.settings.isOpen()) return;
    if ($('teaching-view').hidden) return;
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (isField(ev.target)) return;
    var key = ev.key;

    if (key === ' ' || key === 'Spacebar') {
      var tag = ev.target && ev.target.tagName;
      if (tag === 'BUTTON' || tag === 'A') return; // 交给原生按钮激活
      ev.preventDefault();
      togglePlay();
      return;
    }
    if (key === 's' || key === 'S') { ev.preventDefault(); manualStep(); return; }
    if (key === 'r' || key === 'R') { ev.preventDefault(); resetRun(); return; }
    // 全局 f：打开数据空间放大层（没有该按钮时保持无操作）。
    if (key === 'f' || key === 'F') {
      if ($('zoom-data')) {
        ev.preventDefault();
        openZoom('data');
      }
      return;
    }
    if (key === 'e' || key === 'E') {
      ev.preventDefault();
      $('toggle-residual').checked = !state.toggles.residual;
      state.toggles.residual = !state.toggles.residual;
      updateAll();
      return;
    }
    if (key === 't' || key === 'T') {
      ev.preventDefault();
      $('toggle-trail').checked = !state.toggles.trail;
      state.toggles.trail = !state.toggles.trail;
      updateAll();
      return;
    }
    if (key === '[' || key === ']') {
      ev.preventDefault();
      var next = key === '[' ? state.alpha / 1.5 : state.alpha * 1.5;
      setAlpha(clamp(next, 0.0005, 0.5));
      announce('学习率 α = ' + F.fmtAlpha(state.alpha));
      return;
    }
    if (key >= '1' && key <= '5') {
      ev.preventDefault();
      var step = P.steps[Number(key) - 1];
      if (step) applyStep(step.id);
      return;
    }
    if (key === 'Escape') {
      // 优先级：先取消拖动，再退出放大层，最后关闭进阶模态。
      if (drag) {
        ev.preventDefault();
        cancelDrag();
      } else if (zoom.open) {
        ev.preventDefault();
        closeZoom();
      } else if (nc.open) {
        ev.preventDefault();
        setNCOpen(false);
      }
      return;
    }
  }

  /* ------------------------------------------------------------------ *
   * 主循环
   * ------------------------------------------------------------------ */

  function frame(now) {
    var dt = lastFrame ? Math.min(now - lastFrame, 250) : 0;
    lastFrame = now;

    if (state.status === 'playing') {
      var interval = 1000 / state.speed;
      playAcc += dt;
      var guard = 0;
      while (playAcc >= interval && state.status === 'playing' && guard < 8) {
        playAcc -= interval;
        stepOnce();
        guard += 1;
      }
      dirty = true; // 呼吸环需要连续重绘
    }

    if (nc.status === 'playing' && nc.open) {
      var ncInterval = 1000 / 6;
      ncAcc += dt;
      var guard2 = 0;
      while (ncAcc >= ncInterval && nc.status === 'playing' && guard2 < 6) {
        ncAcc -= ncInterval;
        ncStepOnce();
        guard2 += 1;
      }
      dirty = true;
    }

    var stepAnimating = PV.isStepAnimating(state, now);
    if (dirty || stepAnimating) {
      // 动画最后一帧之后，再清掉移动标记并保留实际落点。
      dirty = stepAnimating;
      draw();
    }
    window.requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------ *
   * 初始化
   * ------------------------------------------------------------------ */

  function init() {
    reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    state.reducedMotion = reducedMotion;
    document.title = P.title;
    document.body.classList.add('view-2d');
    $('page-h1').textContent = P.h1;
    $('page-subtitle').textContent = P.subtitle;

    var storedTheme = readStoredPageTheme();
    setPageTheme(storedTheme == null ? 'night' : storedTheme, { persist: false, announce: false });
    bindPageTheme();

    buildStepRail();
    loadDataset('clean');
    applyStep('step-1', { initial: true, noAutoplay: true });
    // 首帧前按单屏布局的容器尺寸做 contain，避免画布先按旧比例出现再跳。
    layoutCanvases();
    scheduleDraw();

    syncSpeedInput();
    syncToggleInputs();
    syncAlphaInputs();
    ncReset();
    updateNC();

    bindControls();
    bindViews();
    window.requestAnimationFrame(frame);
  }

  /* 供测试 / 其它界面读取或切换主页面主题。 */
  window.LGUI.pageTheme = {
    STORAGE_KEY: PAGE_THEME_KEY,
    THEMES: PAGE_THEMES.slice(),
    getTheme: getPageTheme,
    setTheme: setPageTheme,
    normalizeTheme: normalizePageTheme
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
