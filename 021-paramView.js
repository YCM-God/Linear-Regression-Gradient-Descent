/**
 * 参数空间视图（Canvas 2D）：损失等高线 + 当前点 + 下降轨迹 + 梯度/一步箭头 + 最低点。
 *
 * 逻辑坐标固定 560×470，绘图区 x=60..540、y=16..430（docs/DESIGN.md §4.2）。
 *
 * 性能约定：81×81 的损失网格、12 条等值线与分层着色图只在数据集切换时算一次
 * （buildSurface 缓存），播放/拖动时只做 drawImage + 矢量图元。
 *
 * 与 app.js 的契约：buildSurface(dataset)、draw(canvas, state, now)、
 * hitPoint(canvas, state, x, y)、toParam(canvas, view, x, y)、mapPoint(view, k, b)、
 * lossDirection(before, after)、isStepAnimating(state, now)、optimum(points)。
 */
var LGUI = window.LGUI || (window.LGUI = {});

window.LGUI.paramView = (function () {
  'use strict';

  var C = window.LG_CANVAS;
  var K = window.LG_KERNEL;
  var F = window.LG_FORMAT;

  var W = 560;
  var H = 470;
  var PAD = { x0: 60, x1: 540, y0: 16, y1: 430 };
  var PW = PAD.x1 - PAD.x0;
  var PH = PAD.y1 - PAD.y0;
  var STEP_ANIMATION_MS = 650;

  /** 等值线色带（低 → 高，12 带）与填充透明度，见 DESIGN §8.1。 */
  var COLORS = [
    '#FEF3C7', '#FDE68A', '#FCD34D', '#FBBF24', '#FB923C', '#F97316',
    '#F43F5E', '#E11D48', '#D946EF', '#A855F7', '#818CF8', '#6366F1',
  ];
  /** 白天的等值线同色系加深，避免浅色画布上「越靠里越淡」。 */
  var COLORS_DAY = [
    '#B45309', '#C2410C', '#EA580C', '#F97316', '#FB7185', '#F43F5E',
    '#E11D48', '#DB2777', '#C026D3', '#9333EA', '#7C3AED', '#4F46E5',
  ];
  var ALPHAS = [0.16, 0.155, 0.15, 0.145, 0.14, 0.135, 0.13, 0.125, 0.12, 0.115, 0.11, 0.105];
  var QUANTILES = [0.02, 0.03, 0.05, 0.08, 0.12, 0.17, 0.24, 0.32, 0.42, 0.54, 0.68, 0.82];

  var cache = {
    key: null,
    grid: null,
    levels: null,
    image: null,
    paths: null,
    kStar: 0,
    bStar: 0,
    labels: [],
  };

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  /** 闭式最优解（最小二乘正规方程），只用于画「最低点」标记。 */
  function optimum(points) {
    var n = points.length;
    var sx = 0;
    var sy = 0;
    var sxx = 0;
    var sxy = 0;
    for (var i = 0; i < n; i += 1) {
      var p = points[i];
      sx += p.x;
      sy += p.y;
      sxx += p.x * p.x;
      sxy += p.x * p.y;
    }
    var denom = n * sxx - sx * sx;
    if (Math.abs(denom) < 1e-12) return { k: 0, b: sy / Math.max(n, 1) };
    var k = (n * sxy - sx * sy) / denom;
    return { k: k, b: (sy - k * sx) / n };
  }

  function lossAt(k, b, points) {
    return K.loss(k, b, points);
  }

  /** 参数坐标 → 逻辑坐标。 */
  function mapPoint(view, k, b) {
    var kSpan = view.kRange[1] - view.kRange[0];
    var bSpan = view.bRange[1] - view.bRange[0];
    return {
      x: PAD.x0 + ((k - view.kRange[0]) / kSpan) * PW,
      y: PAD.y1 - ((b - view.bRange[0]) / bSpan) * PH,
    };
  }

  /** 指针 → (k, b)。 */
  function toParam(canvas, view, clientX, clientY) {
    var p = C.toLogical(canvas, { clientX: clientX, clientY: clientY }, W, H);
    return {
      k: view.kRange[0] + ((p.x - PAD.x0) / PW) * (view.kRange[1] - view.kRange[0]),
      b: view.bRange[0] + ((PAD.y1 - p.y) / PH) * (view.bRange[1] - view.bRange[0]),
    };
  }

  /** 距当前点是否在 16 逻辑像素内。 */
  function hitPoint(canvas, state, clientX, clientY) {
    var p = C.toLogical(canvas, { clientX: clientX, clientY: clientY }, W, H);
    var s = mapPoint(state.view, state.k, state.b);
    return Math.hypot(p.x - s.x, p.y - s.y) <= 16;
  }

  /**
   * 计算并缓存某数据集的分层着色图与等值线。
   *
   * @param {{id: string, points: Array<{x:number,y:number}>, view: object}} dataset 数据集。
   */
  function buildSurface(dataset) {
    var palette = C.palette();
    var colors = palette.theme === 'day' ? COLORS_DAY : COLORS;
    var key = dataset.id + '|' + dataset.points.length + '|' + dataset.seed + '|' + palette.theme;
    if (cache.key === key) return cache;

    var grid = K.lossSurface(dataset.view.kRange, dataset.view.bRange, dataset.points, 81);
    var flat = [];
    for (var bi = 0; bi < grid.values.length; bi += 1) {
      for (var ki = 0; ki < grid.values[bi].length; ki += 1) {
        flat.push(grid.values[bi][ki]);
      }
    }
    flat.sort(function (a, b) { return a - b; });
    var n = flat.length;
    var min = flat[0];
    var max = flat[n - 1];
    var levels = [];
    for (var qi = 0; qi < QUANTILES.length; qi += 1) {
      var idx = Math.min(n - 1, Math.max(0, Math.round(QUANTILES[qi] * (n - 1))));
      levels.push(flat[idx]);
    }
    // 去重 + 补足 12 条
    var uniq = [];
    for (var li = 0; li < levels.length; li += 1) {
      if (uniq.length === 0 || levels[li] > uniq[uniq.length - 1] * (1 + 1e-9) + 1e-15) {
        uniq.push(levels[li]);
      }
    }
    if (uniq.length < 12) {
      var span = Math.max(max - min, 1e-12);
      uniq = [];
      for (var fi = 1; fi <= 12; fi += 1) {
        uniq.push(min + span * (fi / 13));
      }
    }
    levels = uniq.slice(0, 12);

    var opt = optimum(dataset.points);
    var contours = buildContours(grid, levels);

    cache = {
      key: key,
      grid: grid,
      levels: levels,
      colors: colors,
      image: renderBands(grid, levels, colors, palette.theme),
      paths: contours.paths,
      kStar: opt.k,
      bStar: opt.b,
      labels: contours.labels,
    };
    return cache;
  }

  /**
   * 逐像素分层着色（每像素只算一次，结果缓存为一张离屏图）。
   * 等效于「自大到小依次填 J ≤ level 的凸区域」的 Canvas 叠色结果。
   */
  function renderBands(grid, levels, colors, theme) {
    var w = PW;
    var h = PH;
    var off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    var octx = off.getContext('2d');
    var imageData = octx.createImageData(w, h);
    var data = imageData.data;

    var ks = grid.ks;
    var bs = grid.bs;
    var values = grid.values;
    var nK = ks.length;
    var nB = bs.length;
    var kMin = ks[0];
    var kMax = ks[nK - 1];
    var bMin = bs[0];
    var bMax = bs[nB - 1];
    var fk = (nK - 1) / (kMax - kMin);
    var fb = (nB - 1) / (bMax - bMin);
    var rgb = colors.map(function (hex) { return C.hexToRgba(hex, 1).match(/[\d.]+/g).map(Number); });
    var isDay = theme === 'day';

    for (var py = 0; py < h; py += 1) {
      var bVal = bMax - ((py + 0.5) / h) * (bMax - bMin);
      var fbv = (bVal - bMin) * fb;
      var bi0 = Math.max(0, Math.min(nB - 2, Math.floor(fbv)));
      var tb = Math.max(0, Math.min(1, fbv - bi0));
      var row0 = values[bi0];
      var row1 = values[bi0 + 1];
      for (var px = 0; px < w; px += 1) {
        var kVal = kMin + ((px + 0.5) / w) * (kMax - kMin);
        var fkv = (kVal - kMin) * fk;
        var ki0 = Math.max(0, Math.min(nK - 2, Math.floor(fkv)));
        var tk = Math.max(0, Math.min(1, fkv - ki0));
        var v0 = row0[ki0] + (row0[ki0 + 1] - row0[ki0]) * tk;
        var v1 = row1[ki0] + (row1[ki0 + 1] - row1[ki0]) * tk;
        var v = v0 + (v1 - v0) * tb;

        var r = isDay ? 248 : 14;
        var g = isDay ? 250 : 21;
        var bl = isDay ? 252 : 32;
        for (var li = 11; li >= 0; li -= 1) {
          if (v <= levels[li]) {
            var c = rgb[li];
            var a = isDay ? Math.min(0.42, ALPHAS[li] * 1.65) : ALPHAS[li];
            r += (c[0] - r) * a;
            g += (c[1] - g) * a;
            bl += (c[2] - bl) * a;
          }
        }
        var o = (py * w + px) * 4;
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = bl;
        data[o + 3] = 255;
      }
    }
    octx.putImageData(imageData, 0, 0);
    return off;
  }

  /**
   * Marching squares：为 12 条等值线各生成一条 Path2D（每数据集只算一次），
   * 同时记录第 4、8 条线的最上点，供贴「J=…」标签。
   */
  function buildContours(grid, levels) {
    var ks = grid.ks;
    var bs = grid.bs;
    var values = grid.values;
    var k0 = ks[0];
    var k1 = ks[ks.length - 1];
    var b0 = bs[0];
    var b1 = bs[bs.length - 1];
    var paths = [];
    var labels = [];
    var targets = { 3: true, 7: true };

    for (var li = 0; li < levels.length; li += 1) {
      var level = levels[li];
      var path = new Path2D();
      var best = null;
      for (var bi = 0; bi < bs.length - 1; bi += 1) {
        for (var ki = 0; ki < ks.length - 1; ki += 1) {
          var v00 = values[bi][ki];
          var v10 = values[bi][ki + 1];
          var v11 = values[bi + 1][ki + 1];
          var v01 = values[bi + 1][ki];
          var pts = [];
          addCrossing(pts, v00, v10, ks[ki], bs[bi], ks[ki + 1], bs[bi], level, k0, k1, b0, b1);
          addCrossing(pts, v10, v11, ks[ki + 1], bs[bi], ks[ki + 1], bs[bi + 1], level, k0, k1, b0, b1);
          addCrossing(pts, v11, v01, ks[ki + 1], bs[bi + 1], ks[ki], bs[bi + 1], level, k0, k1, b0, b1);
          addCrossing(pts, v01, v00, ks[ki], bs[bi + 1], ks[ki], bs[bi], level, k0, k1, b0, b1);
          if (pts.length === 2) {
            path.moveTo(pts[0].x, pts[0].y);
            path.lineTo(pts[1].x, pts[1].y);
          } else if (pts.length === 4) {
            path.moveTo(pts[0].x, pts[0].y);
            path.lineTo(pts[1].x, pts[1].y);
            path.moveTo(pts[2].x, pts[2].y);
            path.lineTo(pts[3].x, pts[3].y);
          }
          if (targets[li]) {
            for (var pi = 0; pi < pts.length; pi += 1) {
              if (!best || pts[pi].y < best.y) best = pts[pi];
            }
          }
        }
      }
      paths.push(path);
      if (targets[li] && best) {
        labels.push({
          level: level,
          x: Math.max(PAD.x0 + 24, Math.min(PAD.x1 - 24, best.x)),
          y: Math.max(PAD.y0 + 12, best.y - 4),
        });
      }
    }
    return { paths: paths, labels: labels };
  }

  /** 在格子边上求 level 交点，转成逻辑坐标后塞进 pts。 */
  function addCrossing(pts, v1, v2, k1, b1, k2, b2, level, kMin, kMax, bMin, bMax) {
    var inside1 = v1 <= level;
    var inside2 = v2 <= level;
    if (inside1 === inside2) return;
    var t = (level - v1) / (v2 - v1);
    if (!Number.isFinite(t)) return;
    var k = k1 + (k2 - k1) * t;
    var b = b1 + (b2 - b1) * t;
    pts.push({
      x: PAD.x0 + ((k - kMin) / (kMax - kMin)) * PW,
      y: PAD.y1 - ((b - bMin) / (bMax - bMin)) * PH,
    });
  }

  /** 坐标轴与刻度。 */
  function drawAxes(ctx, view, palette) {
    ctx.save();
    ctx.strokeStyle = palette.axis;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD.x0 + 0.5, PAD.y0);
    ctx.lineTo(PAD.x0 + 0.5, PAD.y1 + 0.5);
    ctx.lineTo(PAD.x1, PAD.y1 + 0.5);
    ctx.stroke();

    var kSpan = view.kRange[1] - view.kRange[0];
    var bSpan = view.bRange[1] - view.bRange[0];
    var kStep = kSpan > 6 ? 1 : 0.5;
    var bStep = bSpan > 10 ? 2 : 1;

    ctx.beginPath();
    for (var k = Math.ceil(view.kRange[0] / kStep) * kStep; k <= view.kRange[1] + 1e-9; k += kStep) {
      var x = mapPoint(view, k, view.bRange[0]).x;
      ctx.moveTo(x, PAD.y1 + 0.5);
      ctx.lineTo(x, PAD.y1 + 4.5);
      C.text(ctx, k.toFixed(1), x, PAD.y1 + 15, { size: 11, color: palette.text3, align: 'center', mono: true });
    }
    for (var b = Math.ceil(view.bRange[0] / bStep) * bStep; b <= view.bRange[1] + 1e-9; b += bStep) {
      var y = mapPoint(view, view.kRange[0], b).y;
      ctx.moveTo(PAD.x0 - 4.5, y);
      ctx.lineTo(PAD.x0 + 0.5, y);
      C.text(ctx, b.toFixed(1), PAD.x0 - 8, y + 4, { size: 11, color: palette.text3, align: 'right', mono: true });
    }
    ctx.stroke();
    C.text(ctx, 'k', PAD.x1 + 8, PAD.y1 + 15, { size: 12, color: palette.text2 });
    C.text(ctx, 'b', PAD.x0 - 8, PAD.y0 - 5, { size: 12, color: palette.text2, align: 'right' });
    ctx.restore();
  }

  /** 画当前点：白心 + 琥珀环（+ 播放中的呼吸环）。 */
  function drawCurrentPoint(ctx, x, y, playing, now, palette) {
    if (playing) {
      var t = (now % 1600) / 1600;
      ctx.beginPath();
      ctx.arc(x, y, 9 + t * 6, 0, Math.PI * 2);
      ctx.strokeStyle = C.hexToRgba(palette.param, 0.45 * (1 - t));
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    var glow = ctx.createRadialGradient(x, y, 0, x, y, 12);
    glow.addColorStop(0, C.hexToRgba(palette.param, 0.22));
    glow.addColorStop(1, C.hexToRgba(palette.param, 0));
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fillStyle = glow;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fillStyle = palette.strong;
    ctx.fill();
    ctx.strokeStyle = palette.param;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  /** 箭头：先画深色描边，再画彩色，避免压在等高线上看不清。 */
  function strokeArrow(ctx, p0, p1, color, halo) {
    var under = 'rgba(' + halo + ',.85)';
    ctx.strokeStyle = under;
    ctx.fillStyle = under;
    ctx.lineWidth = 5;
    C.arrow(ctx, p0.x, p0.y, p1.x, p1.y, 10, 8);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.5;
    C.arrow(ctx, p0.x, p0.y, p1.x, p1.y, 9, 6);
  }

  /** 屏幕长度不足 min 时沿同方向延长，保证箭头可读。 */
  function stretch(p0, p1, min) {
    var dx = p1.x - p0.x;
    var dy = p1.y - p0.y;
    var len = Math.hypot(dx, dy);
    if (len < 1e-6) return p1;
    if (len >= min) return p1;
    var s = min / len;
    return { x: p0.x + dx * s, y: p0.y + dy * s };
  }

  function lossDirection(before, after) {
    if (!Number.isFinite(before) || !Number.isFinite(after)) return 'overflow';
    return after < before ? 'down' : after > before ? 'up' : 'flat';
  }

  function isStepAnimating(state, now) {
    return state.manualStepEntry && !state.reducedMotion &&
      state.manualStepEntry === state.history[state.history.length - 1] &&
      now - state.manualStepTime < STEP_ANIMATION_MS;
  }

  /**
   * 高亮最近这一步：空心圈是上一步，实心点是当前落点，颜色表示损失下降 / 回升。
   * 动画期间再画一个沿这段移动的小点。
   */
  function drawLastStep(ctx, state, previous, current, now, palette) {
    var direction = lossDirection(previous.loss, current.loss);
    var color = direction === 'down' ? palette.down : direction === 'up' ? palette.warn : palette.neutral;
    var start = mapPoint(state.view, previous.k, previous.b);
    var end = mapPoint(state.view, current.k, current.b);
    var dx = end.x - start.x;
    var dy = end.y - start.y;
    var length = Math.hypot(dx, dy);

    if (length > 1e-6) {
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.lineWidth = 8;
      ctx.strokeStyle = palette.ringSoft;
      ctx.stroke();
      ctx.lineWidth = 4;
      ctx.strokeStyle = color;
      ctx.stroke();

      var ux = dx / length;
      var uy = dy / length;
      var tip = { x: start.x + dx * 0.65, y: start.y + dy * 0.65 };
      strokeArrow(ctx, { x: tip.x - ux * 11, y: tip.y - uy * 11 }, tip, color, palette.haloRgb);
    }

    var ring = length < 16 ? 11 : 6;
    ctx.beginPath();
    ctx.arc(start.x, start.y, ring, 0, Math.PI * 2);
    ctx.strokeStyle = palette.ringSoft;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    C.text(ctx, '上一步', start.x - 13, start.y - 12, {
      size: 12, color: color, align: 'right', stroke: palette.ringSoft,
    });

    if (isStepAnimating(state, now)) {
      var t = clamp((now - state.manualStepTime) / STEP_ANIMATION_MS, 0, 1);
      ctx.beginPath();
      ctx.arc(start.x + dx * t, start.y + dy * t, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = palette.ringSoft;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  /**
   * 绘制参数空间。
   *
   * @param {HTMLCanvasElement} canvas 画布。
   * @param {object} state 主状态（含 dataset / view / k / b / alpha / history / status / toggles）。
   * @param {number} now performance.now()，用于呼吸环与单步动画。
   */
  function draw(canvas, state, now) {
    var fit = C.fit(canvas, W, H);
    if (!fit.ready) return;
    if (!cache.grid) return;
    var ctx = fit.ctx;
    var view = state.view;
    var surf = buildSurface(state.dataset);
    var P = C.palette();

    ctx.save();
    ctx.fillStyle = P.chartBg;
    C.roundRectPath(ctx, 0, 0, W, H, 10);
    ctx.fill();
    ctx.restore();

    if (!surf.image) return;
    ctx.drawImage(surf.image, PAD.x0, PAD.y0, PW, PH);
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD.x0, PAD.y0, PW, PH);
    ctx.clip();

    for (var pi = 0; pi < surf.paths.length; pi += 1) {
      ctx.strokeStyle = C.hexToRgba(surf.colors[pi % surf.colors.length], P.theme === 'day' ? 0.72 : 0.55);
      ctx.lineWidth = 1;
      ctx.stroke(surf.paths[pi]);
    }

    // 等值线标签（第 4、8 条）
    for (var i = 0; i < surf.labels.length; i += 1) {
      var lab = surf.labels[i];
      C.text(ctx, 'J=' + F.fmtLoss(lab.level), lab.x, lab.y, {
        size: 9, mono: true, color: P.contourLabel, align: 'center',
        stroke: 'rgba(' + P.haloRgb + ',.8)', strokeWidth: 3,
      });
    }

    // 最低点
    var opt = mapPoint(view, surf.kStar, surf.bStar);
    ctx.beginPath();
    ctx.arc(opt.x, opt.y, 5, 0, Math.PI * 2);
    ctx.strokeStyle = P.optimum;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(opt.x - 8, opt.y);
    ctx.lineTo(opt.x + 8, opt.y);
    ctx.moveTo(opt.x, opt.y - 8);
    ctx.lineTo(opt.x, opt.y + 8);
    ctx.stroke();
    ctx.setLineDash([]);
    C.text(ctx, '最低点 (' + F.fmtCoord(surf.kStar) + ', ' + F.fmtCoord(surf.bStar) + ')', opt.x, opt.y - 16, {
      size: 11, mono: true, color: P.optimum, align: 'center', stroke: 'rgba(' + P.haloRgb + ',.85)', strokeWidth: 3,
    });

    // 轨迹
    var hist = state.history || [];
    if (state.toggles && state.toggles.trail && hist.length > 1) {
      var startIdx = Math.max(0, hist.length - 401);
      var segs = hist.length - 1 - startIdx;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (var s = 0; s < segs; s += 1) {
        var p1 = mapPoint(view, hist[startIdx + s].k, hist[startIdx + s].b);
        var p2 = mapPoint(view, hist[startIdx + s + 1].k, hist[startIdx + s + 1].b);
        var alpha = segs <= 1 ? 0.95 : 0.25 + 0.7 * (s / (segs - 1));
        ctx.strokeStyle = C.hexToRgba(P.trail, alpha);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
    }

    // 起点（当前点就是起点时不必重复标注）
    if (hist.length > 0) {
      var atStart = Math.abs(hist[0].k - state.k) < 1e-9 && Math.abs(hist[0].b - state.b) < 1e-9;
      var st = mapPoint(view, hist[0].k, hist[0].b);
      ctx.beginPath();
      ctx.arc(st.x, st.y, 4, 0, Math.PI * 2);
      ctx.strokeStyle = P.trail;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (!atStart) {
        C.text(ctx, '起点 (' + F.fmtCoord(hist[0].k) + ', ' + F.fmtCoord(hist[0].b) + ')', st.x + 8, st.y + 14, {
          size: 10, mono: true, color: P.text3, stroke: 'rgba(' + P.haloRgb + ',.85)', strokeWidth: 3,
        });
      }
    }

    // 当前点与箭头
    var cur = mapPoint(view, state.k, state.b);
    var g = K.gradient(state.k, state.b, state.dataset.points);
    var gnorm = Math.hypot(g.dk, g.db);

    if (hist.length > 1) {
      drawLastStep(ctx, state, hist[hist.length - 2], hist[hist.length - 1], now, P);
    } else if (gnorm >= 1e-6) {
      var kSpan = view.kRange[1] - view.kRange[0];
      var bSpan = view.bRange[1] - view.bRange[0];
      var sx = PW / kSpan;
      var sy = PH / bSpan;
      var gx = g.dk * sx;
      var gy = -g.db * sy;
      var gl = Math.hypot(gx, gy) || 1;
      var target = Math.max(18, Math.min(120, gl));
      var ux = gx / gl;
      var uy = gy / gl;
      var pUp = { x: cur.x + ux * target, y: cur.y + uy * target };

      // 梯度（上坡）
      strokeArrow(ctx, cur, pUp, P.grad, P.haloRgb);
      C.text(ctx, '∇J 上坡', cur.x + ux * target * 0.55, cur.y + uy * target * 0.55 - 10, {
        size: 11, color: P.grad, align: 'center', stroke: 'rgba(' + P.haloRgb + ',.85)', strokeWidth: 3,
      });

      // 一步（负梯度，按真实比例）
      var pStep = stretch(cur, { x: cur.x - state.alpha * g.dk * sx, y: cur.y + state.alpha * g.db * sy }, 26);
      strokeArrow(ctx, cur, pStep, P.stepArrow, P.haloRgb);
      C.text(ctx, '−α∇J', pStep.x + (pStep.x >= cur.x ? 8 : -8), pStep.y + (pStep.y >= cur.y ? 14 : -8), {
        size: 11, color: P.stepArrow, align: pStep.x >= cur.x ? 'left' : 'right',
        stroke: 'rgba(' + P.haloRgb + ',.85)', strokeWidth: 3,
      });
    } else {
      C.text(ctx, '梯度 ≈ 0', cur.x + 12, cur.y - 10, {
        size: 11, color: P.optimum, stroke: 'rgba(' + P.haloRgb + ',.85)', strokeWidth: 3,
      });
    }

    drawCurrentPoint(ctx, cur.x, cur.y, state.status === 'playing' && !state.reducedMotion, now, P);
    if (hist.length > 1) {
      C.text(ctx, '当前落点', cur.x + 13, cur.y - 12, { size: 12, color: P.strong, stroke: P.ringSoft });
    }

    // 超出视野提示
    if (state.k < view.kRange[0] || state.k > view.kRange[1] || state.b < view.bRange[0] || state.b > view.bRange[1]) {
      C.text(ctx, '当前点超出视野', PAD.x1 - 8, PAD.y0 + 14, {
        size: 11, color: P.warn, align: 'right', stroke: 'rgba(' + P.haloRgb + ',.9)', strokeWidth: 3,
      });
    }
    ctx.restore();

    drawAxes(ctx, view, P);
  }

  return {
    draw: draw,
    buildSurface: buildSurface,
    toParam: toParam,
    hitPoint: hitPoint,
    mapPoint: mapPoint,
    optimum: optimum,
    lossDirection: lossDirection,
    isStepAnimating: isStepAnimating,
    W: W,
    H: H,
    PAD: PAD,
  };
})();
