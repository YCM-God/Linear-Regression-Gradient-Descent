/**
 * 进阶演示：一维非凸函数 f(x) = x⁴/4 − x² + 0.3x 的纯数值部分。
 *
 * 这个函数有两个「谷」：
 * - 深谷（全局最优）x* ≈ −1.483968，f ≈ −1.434966；
 * - 浅谷（局部最优）x* ≈  1.332221，f ≈ −0.587483。
 * 梯度下降从不同初值出发会停在不同谷底，用来演示「梯度为 0 不一定全局最优」。
 *
 * 设计约定（docs/DESIGN.md §4.7）：β = 0.1，|f′(x)| < 1e-4 判收敛，最多 200 步。
 * 本文件不碰 DOM / Canvas，只导出纯函数；浏览器里以经典脚本加载，
 * Node 里可 require 或 import（CJS 具名导出）用于测试。
 */
var LG_NONCONVEX = (function () {
  'use strict';

  /** 默认学习率 β（与主实验的 α 相互独立）。 */
  var DEFAULT_BETA = 0.1;
  /** 收敛判据：|f′(x)| < 1e-4。 */
  var GRAD_TOLERANCE = 1e-4;
  /** 步数上限。 */
  var MAX_STEPS = 200;

  /**
   * f(x) = x⁴/4 − x² + 0.3x。
   * @param {number} x 自变量。
   * @returns {number} 函数值。
   */
  function f(x) {
    return (x * x * x * x) / 4 - x * x + 0.3 * x;
  }

  /**
   * f′(x) = x³ − 2x + 0.3。
   * @param {number} x 自变量。
   * @returns {number} 导数值。
   */
  function df(x) {
    return x * x * x - 2 * x + 0.3;
  }

  /**
   * 从 x0 出发做梯度下降：x ← x − β·f′(x)。
   *
   * 返回完整轨迹，首条为初始点。`converged` 表示是否因 |f′(x)| < 1e-4 提前停止；
   * `kind` 为 'global'（停在深谷，x < 0）或 'local'（停在浅谷，x > 0），未收敛时为 null。
   *
   * @param {number} [x0=0.4] 初始值。
   * @param {number} [alpha=0.1] 学习率 β。
   * @param {number} [steps=200] 步数上限。
   * @returns {{
   *   x0: number,
   *   alpha: number,
   *   maxSteps: number,
   *   history: Array<{step: number, x: number, fx: number, dfx: number}>,
   *   steps: number,
   *   converged: boolean,
   *   kind: ('global' | 'local' | null),
   *   final: {step: number, x: number, fx: number, dfx: number}
   * }} 轨迹与元信息。
   * @throws {RangeError} 参数非法时抛出。
   */
  function runLocal(x0, alpha, steps) {
    var start = x0 === undefined ? 0.4 : x0;
    var beta = alpha === undefined ? DEFAULT_BETA : alpha;
    var maxSteps = steps === undefined ? MAX_STEPS : steps;
    if (!Number.isFinite(start)) throw new RangeError('x0 必须是有限数');
    if (!Number.isFinite(beta) || beta < 0) throw new RangeError('alpha 必须是有限非负数');
    if (!Number.isInteger(maxSteps) || maxSteps < 0) throw new RangeError('steps 必须是 >= 0 的整数');

    var history = [];
    var x = start;
    var g = df(x);
    var converged = Math.abs(g) < GRAD_TOLERANCE;
    history.push({ step: 0, x: x, fx: f(x), dfx: g });

    while (!converged && history.length - 1 < maxSteps) {
      x = x - beta * g;
      g = df(x);
      converged = Math.abs(g) < GRAD_TOLERANCE;
      history.push({ step: history.length, x: x, fx: f(x), dfx: g });
    }

    var final = history[history.length - 1];
    var kind = converged ? (final.x < 0 ? 'global' : 'local') : null;

    return {
      x0: start,
      alpha: beta,
      maxSteps: maxSteps,
      history: history,
      trajectory: history,
      steps: history.length - 1,
      converged: converged,
      kind: kind,
      final: final,
      x: final.x,
      fx: final.fx,
      dfx: final.dfx,
    };
  }

  return {
    f: f,
    df: df,
    runLocal: runLocal,
    DEFAULT_BETA: DEFAULT_BETA,
    GRAD_TOLERANCE: GRAD_TOLERANCE,
    MAX_STEPS: MAX_STEPS,
    deepValley: { x: -1.483968, fx: f(-1.483968) },
    shallowValley: { x: 1.332221, fx: f(1.332221) },
  };
})();

if (typeof window !== 'undefined') {
  window.LG_NONCONVEX = LG_NONCONVEX;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = LG_NONCONVEX;
  module.exports.f = LG_NONCONVEX.f;
  module.exports.df = LG_NONCONVEX.df;
  module.exports.runLocal = LG_NONCONVEX.runLocal;
  module.exports.DEFAULT_BETA = LG_NONCONVEX.DEFAULT_BETA;
  module.exports.GRAD_TOLERANCE = LG_NONCONVEX.GRAD_TOLERANCE;
  module.exports.MAX_STEPS = LG_NONCONVEX.MAX_STEPS;
}
