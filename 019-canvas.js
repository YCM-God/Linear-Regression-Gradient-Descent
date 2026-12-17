/**
 * Canvas 通用工具：高分屏适配、坐标换算、圆角矩形、箭头。
 *
 * 所有视图都按「逻辑坐标」绘制（如数据图 680×380），由 fit() 把逻辑坐标
 * 映射到 CSS 像素 × devicePixelRatio 的 backing store，因此窗口缩放只改变
 * CSS 尺寸，布局与字号在逻辑坐标里保持稳定。
 */
var LG_CANVAS = (function () {
  'use strict';

  /**
   * 夜间是默认画布色板；白天只切换 CSS 变量，不改变任何数值或几何。
   * 缓存的键是 data-page-theme，切换主题后下一次绘制自动换新色板。
   */
  var paletteCache = { key: null, values: null };

  function palette() {
    var root = typeof document !== 'undefined' ? document.documentElement : null;
    var key = root && root.getAttribute && root.getAttribute('data-page-theme') === 'day' ? 'day' : 'night';
    if (paletteCache.key === key && paletteCache.values) return paletteCache.values;
    var cs = null;
    try {
      if (root && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        cs = window.getComputedStyle(root);
      }
    } catch (err) { cs = null; }
    function read(name, fallback) {
      if (!cs) return fallback;
      var value = cs.getPropertyValue(name);
      return value && value.trim() ? value.trim() : fallback;
    }
    var values = {
      theme: key,
      chartBg: read('--bg-chart', '#0E1520'),
      grid: read('--chart-grid', '#1B2633'),
      axis: read('--chart-axis', '#2C3A49'),
      text1: read('--text-1', '#E8EEF5'),
      text2: read('--text-2', '#A9B7C6'),
      text3: read('--text-3', '#8B99A9'),
      data: read('--data', '#4DD0E1'),
      dataBright: read('--data-bright', '#67E8F9'),
      dataMid: read('--chart-data-mid', '#2DD4BF'),
      param: read('--param', '#FFB74D'),
      loss: read('--loss', '#A78BFA'),
      warn: read('--warn', '#FBBF24'),
      down: read('--chart-down', '#5EEAD4'),
      danger: read('--danger', '#F87171'),
      grad: read('--grad', '#F97316'),
      stepArrow: read('--step-arrow', '#34D399'),
      trail: read('--trail', '#38BDF8'),
      optimum: read('--optimum', '#22D3A6'),
      haloRgb: read('--chart-halo-rgb', '10,15,22'),
      ring: read('--chart-ring', '#0A0F16'),
      ringSoft: read('--chart-ring-soft', '#0A1019'),
      tangent: read('--chart-tangent', '#FB923C'),
      contourLabel: read('--chart-contour-label', '#C7D2FE'),
      neutral: read('--chart-neutral', '#CBD5E1'),
      strong: read('--chart-strong', '#FFFFFF'),
      particleGrid: read('--p-mesh-grid', '#2A3B52'),
      particleMeshRgb: read('--p-mesh-rgb', '255,255,255'),
      axisK: read('--p-axis-k', '#83B9F8'),
      axisB: read('--p-axis-b', '#71CEBA'),
      axisJ: read('--p-axis-j', '#C8AAF9'),
      stageBg: read('--p-stage-bg', '#101620'),
      particleTrailRgb: read('--p-trail-rgb', '255,214,84'),
      particleHotRgb: read('--p-hot-rgb', '255,226,110'),
      particleHot: read('--p-hot', '#ffe27a'),
      particleGlowRgb: read('--p-glow-rgb', '255,214,54'),
      particleRing: read('--p-ring', '#17120a'),
    };
    paletteCache = { key: key, values: values };
    return values;
  }

  /**
   * 准备画布：按 CSS 尺寸 × dpr 设置 backing store，并把变换设成「逻辑坐标 → 设备像素」。
   *
   * @param {HTMLCanvasElement} canvas 画布。
   * @param {number} logicalW 逻辑宽。
   * @param {number} logicalH 逻辑高。
   * @returns {{ctx: CanvasRenderingContext2D, cssW: number, cssH: number, dpr: number, ready: boolean}}
   *   就绪标志；画布不可见（宽高为 0）时 ready=false，调用方应直接返回。
   */
  function fit(canvas, logicalW, logicalH) {
    var rect = canvas.getBoundingClientRect();
    var cssW = rect.width || canvas.clientWidth || 0;
    var cssH = rect.height || canvas.clientHeight || 0;
    if (cssW < 4 || cssH < 4) return { ctx: null, cssW: 0, cssH: 0, dpr: 1, ready: false };

    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    var bw = Math.round(cssW * dpr);
    var bh = Math.round(cssH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(bw / logicalW, 0, 0, bh / logicalH, 0, 0);
    ctx.clearRect(0, 0, logicalW, logicalH);
    return { ctx: ctx, cssW: cssW, cssH: cssH, dpr: dpr, ready: true };
  }

  /**
   * 把指针事件换算成逻辑坐标。
   *
   * @param {HTMLCanvasElement} canvas 画布。
   * @param {PointerEvent|MouseEvent} ev 指针事件。
   * @param {number} logicalW 逻辑宽。
   * @param {number} logicalH 逻辑高。
   * @returns {{x: number, y: number}} 逻辑坐标（可能落在画布外）。
   */
  function toLogical(canvas, ev, logicalW, logicalH) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / (rect.width || 1)) * logicalW,
      y: ((ev.clientY - rect.top) / (rect.height || 1)) * logicalH,
    };
  }

  /** 圆角矩形路径（不填充）。 */
  function roundRectPath(ctx, x, y, w, h, r) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.arcTo(x + w, y, x + w, y + radius, radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
    ctx.lineTo(x + radius, y + h);
    ctx.arcTo(x, y + h, x, y + h - radius, radius);
    ctx.lineTo(x, y + radius);
    ctx.arcTo(x, y, x + radius, y, radius);
    ctx.closePath();
  }

  /** 实心箭头：从 (x1,y1) 到 (x2,y2)，head 为箭头长，headW 为半宽。 */
  function arrow(ctx, x1, y1, x2, y2, head, headW) {
    var ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(ang - Math.PI / 6), y2 - head * Math.sin(ang - Math.PI / 6));
    ctx.lineTo(x2 - head * Math.cos(ang + Math.PI / 6), y2 - head * Math.sin(ang + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  }

  /** #RRGGBB → rgba(r,g,b,a)。 */
  function hexToRgba(hex, alpha) {
    var h = hex.replace('#', '');
    var r = parseInt(h.slice(0, 2), 16);
    var g = parseInt(h.slice(2, 4), 16);
    var b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  /** 在 (x, y) 画文本；halign 对应 ctx.textAlign。 */
  function text(ctx, str, x, y, opts) {
    var o = opts || {};
    ctx.save();
    var family = o.mono
      ? "'JetBrains Mono','Cascadia Code',Consolas,'Liberation Mono',monospace"
      : "'Inter','Segoe UI','PingFang SC','Microsoft YaHei',system-ui,sans-serif";
    ctx.font = (o.weight ? o.weight + ' ' : '') + (o.size || 11) + 'px ' + family;
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = o.baseline || 'alphabetic';
    if (o.stroke) {
      ctx.lineWidth = o.strokeWidth || 3;
      ctx.strokeStyle = o.stroke;
      ctx.strokeText(str, x, y);
    }
    ctx.fillStyle = o.color || palette().text3;
    ctx.fillText(str, x, y);
    ctx.restore();
  }

  return {
    fit: fit,
    toLogical: toLogical,
    roundRectPath: roundRectPath,
    arrow: arrow,
    hexToRgba: hexToRgba,
    text: text,
    palette: palette,
  };
})();

if (typeof window !== 'undefined') {
  window.LG_CANVAS = LG_CANVAS;
}
