/**
 * 进阶卡片画布：f(x) = x⁴/4 − x² + 0.3x 的曲线、谷底、当前点、切线与轨迹。
 *
 * 逻辑坐标 760×200，绘图区 x=56..744、y=18..182（docs/DESIGN.md §4.7）。
 */
var LGUI = window.LGUI || (window.LGUI = {});

window.LGUI.nonconvexView = (function () {
  'use strict';

  var C = window.LG_CANVAS;
  var NC = window.LG_NONCONVEX;
  var F = window.LG_FORMAT;

  var W = 760;
  var H = 200;
  var PAD = { x0: 56, x1: 744, y0: 18, y1: 182 };
  var PW = PAD.x1 - PAD.x0;
  var PH = PAD.y1 - PAD.y0;
  var X_MIN = -2.2;
  var X_MAX = 2.4;
  var Y_MIN = -2.0;
  var Y_MAX = 4.0;

  function px(x) { return PAD.x0 + ((x - X_MIN) / (X_MAX - X_MIN)) * PW; }
  function py(y) { return PAD.y1 - ((y - Y_MIN) / (Y_MAX - Y_MIN)) * PH; }

  function draw(canvas, state) {
    var fit = C.fit(canvas, W, H);
    if (!fit.ready) return;
    var ctx = fit.ctx;
    var P = C.palette();

    ctx.save();
    ctx.fillStyle = P.chartBg;
    C.roundRectPath(ctx, 0, 0, W, H, 10);
    ctx.fill();

    // 网格
    ctx.strokeStyle = P.grid;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var gx = -2; gx <= 2; gx += 1) {
      var gxx = Math.round(px(gx)) + 0.5;
      ctx.moveTo(gxx, PAD.y0);
      ctx.lineTo(gxx, PAD.y1);
    }
    for (var gy = -1; gy <= 3; gy += 1) {
      var gyy = Math.round(py(gy)) + 0.5;
      ctx.moveTo(PAD.x0, gyy);
      ctx.lineTo(PAD.x1, gyy);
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

    // 曲线 + 面积
    var samples = 240;
    var xs = [];
    var ys = [];
    for (var i = 0; i < samples; i += 1) {
      var x = X_MIN + ((X_MAX - X_MIN) * i) / (samples - 1);
      xs.push(x);
      ys.push(NC.f(x));
    }
    ctx.beginPath();
    ctx.moveTo(px(xs[0]), py(ys[0]));
    for (var a = 1; a < samples; a += 1) ctx.lineTo(px(xs[a]), py(ys[a]));
    ctx.strokeStyle = P.loss;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.lineTo(px(xs[samples - 1]), py(Y_MIN));
    ctx.lineTo(px(xs[0]), py(Y_MIN));
    ctx.closePath();
    ctx.fillStyle = C.hexToRgba(P.loss, 0.08);
    ctx.fill();

    // 两个谷 + 坡顶
    var deep = NC.deepValley;
    var shallow = NC.shallowValley;
    drawValley(ctx, deep.x, deep.fx, '深谷 · 全局最优', P.optimum, state.kind === 'global', 16, P);
    drawValley(ctx, shallow.x, shallow.fx, '浅谷 · 局部最优', P.warn, state.kind === 'local', -22, P);

    var peakX = 0.1517;
    ctx.beginPath();
    ctx.arc(px(peakX), py(NC.f(peakX)), 3, 0, Math.PI * 2);
    ctx.fillStyle = P.text3;
    ctx.fill();
    C.text(ctx, '坡顶', px(peakX), py(NC.f(peakX)) - 8, {
      size: 10, color: P.text3, align: 'center', stroke: 'rgba(' + P.haloRgb + ',.85)', strokeWidth: 3,
    });

    // 轨迹：每个驻点的 x 画点，相邻点之间沿曲线描一段
    var hist = state.history || [];
    if (hist.length > 1) {
      for (var s = 0; s < hist.length - 1; s += 1) {
        var x1 = hist[s].x;
        var x2 = hist[s + 1].x;
        var alpha = 0.15 + 0.75 * (s / Math.max(1, hist.length - 2));
        ctx.strokeStyle = C.hexToRgba(P.trail, 0.35);
        ctx.lineWidth = 1;
        ctx.beginPath();
        var steps = 10;
        for (var t = 0; t <= steps; t += 1) {
          var xx = x1 + ((x2 - x1) * t) / steps;
          var yy = NC.f(xx);
          if (t === 0) ctx.moveTo(px(xx), py(yy));
          else ctx.lineTo(px(xx), py(yy));
        }
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(px(x2), py(NC.f(x2)), 2, 0, Math.PI * 2);
        ctx.fillStyle = C.hexToRgba(P.trail, alpha);
        ctx.fill();
      }
    }

    // 当前点 + 切线
    var cx = px(state.x);
    var cy = py(NC.f(state.x));
    var slope = NC.df(state.x);
    var sx = PW / (X_MAX - X_MIN);
    var sy = PH / (Y_MAX - Y_MIN);
    var dx = 34;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = P.tangent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - dx, cy + slope * (dx / sx) * sy);
    ctx.lineTo(cx + dx, cy - slope * (dx / sx) * sy);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = P.strong;
    ctx.fill();
    ctx.strokeStyle = P.param;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 刻度
    ctx.strokeStyle = P.axis;
    ctx.beginPath();
    for (var tx = -2; tx <= 2; tx += 1) {
      var txx = Math.round(px(tx)) + 0.5;
      ctx.moveTo(txx, PAD.y1 + 0.5);
      ctx.lineTo(txx, PAD.y1 + 4.5);
    }
    for (var ty = -1; ty <= 3; ty += 1) {
      var tyy = Math.round(py(ty)) + 0.5;
      ctx.moveTo(PAD.x0 - 4.5, tyy);
      ctx.lineTo(PAD.x0 + 0.5, tyy);
    }
    ctx.stroke();

    for (var lx = -2; lx <= 2; lx += 1) {
      C.text(ctx, String(lx), px(lx), PAD.y1 + 14, { size: 11, color: P.text3, align: 'center', mono: true });
    }
    for (var ly = -1; ly <= 3; ly += 1) {
      C.text(ctx, String(ly), PAD.x0 - 8, py(ly) + 4, { size: 11, color: P.text3, align: 'right', mono: true });
    }
    C.text(ctx, 'x', PAD.x1 + 6, PAD.y1 + 14, { size: 12, color: P.text2 });
    C.text(ctx, 'f(x)', PAD.x0 - 8, PAD.y0 - 4, { size: 12, color: P.text2, align: 'right' });

    // 当前读数气泡
    C.text(ctx, 'x=' + F.fmtCoord(state.x), Math.min(PAD.x1 - 8, cx + 10), Math.max(PAD.y0 + 12, cy - 12), {
      size: 10, mono: true, color: P.param, stroke: 'rgba(' + P.haloRgb + ',.9)', strokeWidth: 3,
    });

    ctx.restore();
  }

  /** 画一个谷底：空心环 + 标签；命中（当前所在谷）时加实心点并提亮标签。 */
  function drawValley(ctx, x, fx, label, color, active, dy, palette) {
    var sx = px(x);
    var sy = py(fx);
    ctx.beginPath();
    ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = active ? 2 : 1.5;
    ctx.stroke();
    if (active) {
      ctx.beginPath();
      ctx.arc(sx, sy, 2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    C.text(ctx, label, sx, sy + dy, {
      size: 10, color: color, align: 'center',
      stroke: 'rgba(' + palette.haloRgb + ',.85)', strokeWidth: 3,
      weight: active ? 600 : 400,
    });
  }

  return { draw: draw, W: W, H: H, PAD: PAD, px: px, py: py };
})();
