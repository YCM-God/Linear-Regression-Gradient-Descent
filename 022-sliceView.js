/**
 * L(k) 截面视图（Canvas 2D）：固定当前 b，只看损失随 k 变化的抛物线。
 *
 * 逻辑坐标 680×160，绘图区 x=52..572、y=14..134（docs/DESIGN.md §4.3）。
 * 只随数据集与 b 变化；b 拖动时每帧重算（160 个采样点，开销可忽略）。
 */
var LGUI = window.LGUI || (window.LGUI = {});

window.LGUI.sliceView = (function () {
  'use strict';

  var C = window.LG_CANVAS;
  var K = window.LG_KERNEL;
  var F = window.LG_FORMAT;

  var W = 680;
  var H = 160;
  var PAD = { x0: 52, x1: 572, y0: 14, y1: 134 };
  var PW = PAD.x1 - PAD.x0;
  var PH = PAD.y1 - PAD.y0;

  /** 固定 b 时最优 k：最小化 Σ(kx+b−y)² → k* = Σ(y−b)x / Σx²。 */
  function bestK(points, b) {
    var num = 0;
    var den = 0;
    for (var i = 0; i < points.length; i += 1) {
      var p = points[i];
      num += (p.y - b) * p.x;
      den += p.x * p.x;
    }
    return den === 0 ? 0 : num / den;
  }

  function niceStep(span, target) {
    var raw = span / target;
    var pow = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / pow;
    var mult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
    return mult * pow;
  }

  /**
   * 绘制截面。
   *
   * @param {HTMLCanvasElement} canvas 画布。
   * @param {{dataset: object, view: object, k: number, b: number}} state 状态。
   */
  function draw(canvas, state) {
    var fit = C.fit(canvas, W, H);
    if (!fit.ready) return;
    var ctx = fit.ctx;
    var points = state.dataset.points;
    var view = state.view;
    var P = C.palette();
    var kMin = view.kRange[0];
    var kMax = view.kRange[1];
    var kSpan = kMax - kMin;

    var samples = 160;
    var values = [];
    var losses = [];
    var jMax = 0;
    for (var i = 0; i < samples; i += 1) {
      var k = kMin + (kSpan * i) / (samples - 1);
      var j = K.loss(k, state.b, points);
      values.push(k);
      losses.push(j);
      if (Number.isFinite(j) && j > jMax) jMax = j;
    }
    var yMax = Math.max(1, Math.ceil(Math.max(jMax, K.loss(kMin, state.b, points), K.loss(kMax, state.b, points))));

    function px(kv) { return PAD.x0 + ((kv - kMin) / kSpan) * PW; }
    function py(jv) { return PAD.y1 - (Math.max(0, Math.min(yMax, jv)) / yMax) * PH; }

    ctx.save();
    ctx.fillStyle = P.chartBg;
    C.roundRectPath(ctx, 0, 0, W, H, 10);
    ctx.fill();

    // 网格
    var yStep = niceStep(yMax, 3);
    ctx.strokeStyle = P.grid;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    for (var gy = 0; gy <= yMax + 1e-9; gy += yStep / 2) {
      var yy = Math.round(py(gy)) + 0.5;
      ctx.moveTo(PAD.x0, yy);
      ctx.lineTo(PAD.x1, yy);
    }
    for (var gx = 0; gx <= kMax + 1e-9; gx += 1) {
      var xx = Math.round(px(gx)) + 0.5;
      ctx.moveTo(xx, PAD.y0);
      ctx.lineTo(xx, PAD.y1);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;

    // 轴
    ctx.strokeStyle = P.axis;
    ctx.beginPath();
    ctx.moveTo(PAD.x0 + 0.5, PAD.y0);
    ctx.lineTo(PAD.x0 + 0.5, PAD.y1 + 0.5);
    ctx.lineTo(PAD.x1, PAD.y1 + 0.5);
    ctx.stroke();

    // 面积 + 曲线
    ctx.beginPath();
    ctx.moveTo(px(values[0]), PAD.y1);
    for (var a = 0; a < samples; a += 1) ctx.lineTo(px(values[a]), py(losses[a]));
    ctx.lineTo(px(values[samples - 1]), PAD.y1);
    ctx.closePath();
    ctx.fillStyle = C.hexToRgba(P.loss, 0.10);
    ctx.fill();

    ctx.beginPath();
    for (var bIdx = 0; bIdx < samples; bIdx += 1) {
      if (bIdx === 0) ctx.moveTo(px(values[bIdx]), py(losses[bIdx]));
      else ctx.lineTo(px(values[bIdx]), py(losses[bIdx]));
    }
    ctx.strokeStyle = P.loss;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 当前 k 的竖虚线 + 曲线上的点
    var curX = px(state.k);
    var curJ = K.loss(state.k, state.b, points);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = C.hexToRgba(P.param, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(curX, PAD.y0);
    ctx.lineTo(curX, PAD.y1);
    ctx.stroke();
    ctx.setLineDash([]);

    // 切线（解析斜率 ∂J/∂k）
    var grad = K.gradient(state.k, state.b, points);
    var dk = grad.dk;
    if (Number.isFinite(dk)) {
      var half = 0.12 * kSpan;
      var ka = Math.max(kMin, state.k - half);
      var kb = Math.min(kMax, state.k + half);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = P.tangent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px(ka), py(curJ + dk * (ka - state.k)));
      ctx.lineTo(px(kb), py(curJ + dk * (kb - state.k)));
      ctx.stroke();
      ctx.setLineDash([]);
      C.text(ctx, '切线', px(kb) + 4, py(curJ + dk * (kb - state.k)) + 4, {
        size: 10, color: P.tangent, stroke: 'rgba(' + P.haloRgb + ',.85)', strokeWidth: 3,
      });
    }

    // 谷底 k*
    var kStar = bestK(points, state.b);
    if (kStar >= kMin && kStar <= kMax) {
      var sx = px(kStar);
      var sj = K.loss(kStar, state.b, points);
      var sy = py(sj);
      ctx.beginPath();
      ctx.arc(sx, sy, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = P.optimum;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
      ctx.strokeStyle = P.optimum;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      C.text(ctx, 'k* ' + F.fmtCoord(kStar), sx, Math.min(PAD.y1 + 12, sy + 18), {
        size: 10, mono: true, color: P.optimum, align: 'center', stroke: 'rgba(' + P.haloRgb + ',.85)', strokeWidth: 3,
      });
    }

    // 当前点
    ctx.beginPath();
    ctx.arc(curX, py(curJ), 4, 0, Math.PI * 2);
    ctx.fillStyle = P.param;
    ctx.fill();
    ctx.strokeStyle = P.ring;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 刻度
    ctx.strokeStyle = P.axis;
    ctx.beginPath();
    for (var tk = Math.ceil(kMin); tk <= kMax; tk += 1) {
      var txx = Math.round(px(tk)) + 0.5;
      ctx.moveTo(txx, PAD.y1 + 0.5);
      ctx.lineTo(txx, PAD.y1 + 4.5);
    }
    for (var ty = 0; ty <= yMax + 1e-9; ty += yStep) {
      var tyy = Math.round(py(ty)) + 0.5;
      ctx.moveTo(PAD.x0 - 4.5, tyy);
      ctx.lineTo(PAD.x0 + 0.5, tyy);
    }
    ctx.stroke();

    for (var lk = Math.ceil(kMin); lk <= kMax; lk += 1) {
      C.text(ctx, String(lk), px(lk), PAD.y1 + 14, { size: 11, color: P.text3, align: 'center', mono: true });
    }
    for (var ly = 0; ly <= yMax + 1e-9; ly += yStep) {
      C.text(ctx, String(Math.round(ly * 100) / 100), PAD.x0 - 8, py(ly) + 4, {
        size: 11, color: P.text3, align: 'right', mono: true,
      });
    }
    C.text(ctx, 'k', PAD.x1 + 6, PAD.y1 + 14, { size: 12, color: P.text2 });
    C.text(ctx, 'J', PAD.x0 - 8, PAD.y0 - 4, { size: 12, color: P.text2, align: 'right' });

    ctx.restore();
  }

  return { draw: draw, bestK: bestK, W: W, H: H, PAD: PAD };
})();
