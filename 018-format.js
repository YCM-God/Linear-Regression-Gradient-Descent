/**
 * 数字格式化（UI 专用，纯函数）。
 *
 * 口径见 docs/DESIGN.md §11.2：
 * - fmtCoord：坐标/参数，3 位小数；
 * - fmtLoss：4 位有效数字，小于 1e-4 用科学计数；
 * - fmtAlpha：4 位有效数字；
 * - NaN / Infinity 一律显示「—」，不把 NaN 漏到界面上。
 */
var LG_FORMAT = (function () {
  'use strict';

  var DASH = '—';

  /** 是否可作为数字显示。 */
  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }

  /** 坐标 / 参数：3 位小数。 */
  function fmtCoord(v) {
    return isNum(v) ? v.toFixed(3) : DASH;
  }

  /** 损失：4 位有效数字；绝对值 < 1e-4 时用科学计数（如 4.25e-10）。 */
  function fmtLoss(v) {
    if (!isNum(v)) return DASH;
    if (v === 0) return '0.000';
    if (Math.abs(v) < 1e-4) return v.toExponential(2);
    return v.toPrecision(4);
  }

  /** 学习率：4 位有效数字（0.1000 / 0.002000 / 0.2300）。 */
  function fmtAlpha(v) {
    return isNum(v) ? v.toPrecision(4) : DASH;
  }

  /** 梯度分量：正常 3 位小数；极小值用科学计数，避免显示成 0.000。 */
  function fmtGrad(v) {
    if (!isNum(v)) return DASH;
    if (v !== 0 && Math.abs(v) < 1e-3) return v.toExponential(2);
    return v.toFixed(3);
  }

  /** 带符号的短数，用于「Δ = (…, …)」。 */
  function fmtSigned(v, digits) {
    if (!isNum(v)) return DASH;
    var fixed = v.toFixed(digits === undefined ? 3 : digits);
    return v > 0 ? '+' + fixed : fixed;
  }

  /** 整数（迭代步数）。 */
  function fmtInt(v) {
    return isNum(v) ? String(Math.round(v)) : DASH;
  }

  return {
    DASH: DASH,
    isNum: isNum,
    fmtCoord: fmtCoord,
    fmtLoss: fmtLoss,
    fmtAlpha: fmtAlpha,
    fmtGrad: fmtGrad,
    fmtSigned: fmtSigned,
    fmtInt: fmtInt,
  };
})();

if (typeof window !== 'undefined') {
  window.LG_FORMAT = LG_FORMAT;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = LG_FORMAT;
}
