/**
 * 数据空间视图（Canvas 2D）：散点 + 拟合直线 + 残差竖线/平方块 + 坐标轴。
 *
 * 逻辑坐标固定 680×380，绘图区 x=54..642、y=18..344（docs/DESIGN.md §4.1）。
 * 视图只读状态，不改状态；拖动命中判定也在这里（返回 'line' | 'handle' | null）。
 */
var LGUI = window.LGUI || (window.LGUI = {});

window.LGUI.dataView = (function () {
  'use strict';

  var C = window.LG_CANVAS;
  var W = 680;
  var H = 380;
  var PAD = { x0: 54, x1: 642, y0: 18, y1: 344 };

  /** 由数据集视窗构造数据坐标 ↔ 逻辑坐标的映射。 */
  function makeMap(view) {
    var x0 = view.xRange[0];
    var x1 = view.xRange[1];
    var y0 = view.yRange[0];
    var y1 = view.yRange[1];
    var sx = (PAD.x1 - PAD.x0) / (x1 - x0);
    var sy = (PAD.y1 - PAD.y0) / (y1 - y0);
    return {
      sx: sx,
      sy: sy,
      px: function (x) { return PAD.x0 + (x - x0) * sx; },
      py: function (y) { return PAD.y1 - (y - y0) * sy; },
    };
  }

  /** 手柄位置（改 k）的横坐标：视窗最大 x 的 78%。 */
  function handleX(view) {
    return view.xRange[1] * 0.78;
  }

  /** 点到线段的距离（逻辑坐标）。 */
  function distToSegment(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    var t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    var cx = x1 + t * dx;
    var cy = y1 + t * dy;
    return Math.hypot(px - cx, py - cy);
  }

  /**
   * 拖动命中判定。
   *
   * @returns {'handle' | 'line' | null} 命中类型：手柄（改 k）/ 直线（改 b）。
   */
  function hitTest(canvas, view, k, b, clientX, clientY) {
    var p = C.toLogical(canvas, { clientX: clientX, clientY: clientY }, W, H);
    var map = makeMap(view);
    var hx = handleX(view);
    var hy = k * hx + b;
    if (Math.hypot(p.x - map.px(hx), p.y - map.py(hy)) <= 16) return 'handle';

    var xa = view.xRange[0];
    var xb = view.xRange[1];
    var d = distToSegment(
      p.x, p.y,
      map.px(xa), map.py(k * xa + b),
      map.px(xb), map.py(k * xb + b)
    );
    return d <= 12 ? 'line' : null;
  }

  /** 指针逻辑坐标 → 数据坐标。 */
  function toData(canvas, view, clientX, clientY) {
    var p = C.toLogical(canvas, { clientX: clientX, clientY: clientY }, W, H);
    var x0 = view.xRange[0];
    var x1 = view.xRange[1];
    var y0 = view.yRange[0];
    var y1 = view.yRange[1];
    return {
      x: x0 + ((p.x - PAD.x0) / (PAD.x1 - PAD.x0)) * (x1 - x0),
      y: y0 + ((PAD.y1 - p.y) / (PAD.y1 - PAD.y0)) * (y1 - y0),
    };
  }

  function niceStep(span, target) {
    var raw = span / target;
    var pow = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / pow;
    var mult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
    return mult * pow;
  }

  /** 生成刻度值（含端点附近的整齐值）。 */
  function ticks(min, max, step) {
    var out = [];
    var first = Math.ceil(min / step) * step;
    for (var v = first; v <= max + 1e-9; v += step) {
      out.push(Math.abs(v) < 1e-9 ? 0 : v);
    }
    return out;
  }

  /** 画背景、网格、坐标轴与刻度文字。 */
  function drawFrame(ctx, view, map, palette) {
    ctx.save();
    ctx.fillStyle = palette.chartBg;
    C.roundRectPath(ctx, 0, 0, W, H, 10);
    ctx.fill();

    ctx.save();
    C.roundRectPath(ctx, PAD.x0, PAD.y0, PAD.x1 - PAD.x0, PAD.y1 - PAD.y0, 4);
    ctx.clip();

    var xStep = niceStep(view.xRange[1] - view.xRange[0], 6);
    var yStep = niceStep(view.yRange[1] - view.yRange[0], 6);
    ctx.strokeStyle = palette.grid;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1;
    ctx.beginPath();
    var xs = ticks(view.xRange[0], view.xRange[1], xStep);
    for (var i = 0; i < xs.length; i += 1) {
      var sx = Math.round(map.px(xs[i])) + 0.5;
      ctx.moveTo(sx, PAD.y0);
      ctx.lineTo(sx, PAD.y1);
    }
    var ys = ticks(view.yRange[0], view.yRange[1], yStep);
    for (var j = 0; j < ys.length; j += 1) {
      var sy = Math.round(map.py(ys[j])) + 0.5;
      ctx.moveTo(PAD.x0, sy);
      ctx.lineTo(PAD.x1, sy);
    }
    ctx.stroke();
    ctx.restore();

    // 轴与刻度
    ctx.strokeStyle = palette.axis;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(PAD.x0 + 0.5, PAD.y0);
    ctx.lineTo(PAD.x0 + 0.5, PAD.y1 + 0.5);
    ctx.lineTo(PAD.x1, PAD.y1 + 0.5);
    ctx.stroke();

    ctx.beginPath();
    var tx = ticks(view.xRange[0], view.xRange[1], xStep);
    for (var a = 0; a < tx.length; a += 1) {
      var lx = Math.round(map.px(tx[a])) + 0.5;
      ctx.moveTo(lx, PAD.y1 + 0.5);
      ctx.lineTo(lx, PAD.y1 + 4.5);
    }
    var ty = ticks(view.yRange[0], view.yRange[1], yStep);
    for (var bIdx = 0; bIdx < ty.length; bIdx += 1) {
      var ly = Math.round(map.py(ty[bIdx])) + 0.5;
      ctx.moveTo(PAD.x0 - 4.5, ly);
      ctx.lineTo(PAD.x0 + 0.5, ly);
    }
    ctx.stroke();

    for (var c = 0; c < tx.length; c += 1) {
      C.text(ctx, String(Math.round(tx[c] * 1000) / 1000), map.px(tx[c]), PAD.y1 + 14, {
        size: 11, color: palette.text3, align: 'center', mono: true,
      });
    }
    for (var d = 0; d < ty.length; d += 1) {
      C.text(ctx, String(Math.round(ty[d] * 1000) / 1000), PAD.x0 - 8, map.py(ty[d]) + 4, {
        size: 11, color: palette.text3, align: 'right', mono: true,
      });
    }

    C.text(ctx, 'x', PAD.x1 + 2, PAD.y1 + 14, { size: 12, color: palette.text2 });
    C.text(ctx, 'y', PAD.x0 - 8, PAD.y0 - 6, { size: 12, color: palette.text2, align: 'right' });
    ctx.restore();
  }

  /**
   * 绘制数据空间。
   *
   * @param {HTMLCanvasElement} canvas 画布。
   * @param {{points: Array<{x:number,y:number}>, view: object, k: number, b: number, toggles: object}} state 状态。
   */
  function draw(canvas, state) {
    var fit = C.fit(canvas, W, H);
    if (!fit.ready) return;
    var ctx = fit.ctx;
    var points = state.points || [];
    var view = state.view;
    var map = makeMap(view);
    var P = C.palette();

    drawFrame(ctx, view, map, P);

    if (!points.length) {
      C.text(ctx, '正在载入数据…', W / 2, H / 2, { size: 13, color: P.text3, align: 'center' });
      return;
    }

    var k = state.k;
    var b = state.b;

    ctx.save();
    C.roundRectPath(ctx, PAD.x0, PAD.y0, PAD.x1 - PAD.x0, PAD.y1 - PAD.y0, 4);
    ctx.clip();

    // 残差平方块（面积 = e²，x/y 比例不同时仍是同比例面积）
    if (state.toggles && state.toggles.residual) {
      ctx.beginPath();
      for (var i = 0; i < points.length; i += 1) {
        var p = points[i];
        var yhat = k * p.x + b;
        var e = p.y - yhat;
        if (!Number.isFinite(e) || Math.abs(e) < 1e-9) continue;
        var left = map.px(p.x);
        var right = map.px(p.x + Math.abs(e));
        var top = map.py(Math.max(yhat, p.y));
        var bottom = map.py(Math.min(yhat, p.y));
        ctx.rect(left, top, right - left, bottom - top);
      }
      ctx.fillStyle = C.hexToRgba(P.data, 0.09);
      ctx.fill();
      ctx.strokeStyle = C.hexToRgba(P.data, 0.40);
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 残差竖线（常显）
    ctx.strokeStyle = C.hexToRgba(P.dataBright, 0.55);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var j = 0; j < points.length; j += 1) {
      var pt = points[j];
      var yh = k * pt.x + b;
      ctx.moveTo(map.px(pt.x), map.py(yh));
      ctx.lineTo(map.px(pt.x), map.py(pt.y));
    }
    ctx.stroke();

    // 拟合直线（向两端各延伸 8px，靠裁剪收边）
    var xa = view.xRange[0];
    var xb = view.xRange[1];
    ctx.strokeStyle = P.data;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(map.px(xa) - 8, map.py(k * xa + b) + 8 * (map.sy / map.sx) * k);
    ctx.lineTo(map.px(xb) + 8, map.py(k * xb + b) - 8 * (map.sy / map.sx) * k);
    ctx.stroke();

    // 数据点
    for (var m = 0; m < points.length; m += 1) {
      var q = points[m];
      var qy = k * q.x + b;
      ctx.beginPath();
      ctx.arc(map.px(q.x), map.py(qy), 2, 0, Math.PI * 2);
      ctx.fillStyle = P.dataMid;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(map.px(q.x), map.py(q.y), 4.5, 0, Math.PI * 2);
      ctx.fillStyle = P.dataBright;
      ctx.fill();
      ctx.strokeStyle = P.ring;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 拖拽手柄（改 k）
    var hx = handleX(view);
    var hy = k * hx + b;
    ctx.beginPath();
    ctx.arc(map.px(hx), map.py(hy), 7, 0, Math.PI * 2);
    ctx.fillStyle = P.ring;
    ctx.fill();
    ctx.strokeStyle = P.param;
    ctx.lineWidth = 2;
    ctx.stroke();
    C.text(ctx, '改 k', map.px(hx) + 11, map.py(hy) - 9, { size: 11, color: P.param });

    ctx.restore();

    // 直线标签（右下角，带深色描边防压点）
    var sign = b >= 0 ? '+' : '−';
    var label = 'y = ' + k.toFixed(3) + 'x ' + sign + ' ' + Math.abs(b).toFixed(3);
    C.text(ctx, label, 636, 332, {
      size: 11, mono: true, color: P.data, align: 'end', stroke: 'rgba(' + P.haloRgb + ',.85)', strokeWidth: 3,
    });
  }

  return {
    draw: draw,
    hitTest: hitTest,
    toData: toData,
    handleX: handleX,
    W: W,
    H: H,
    PAD: PAD,
  };
})();
