/**
 * 一元线性回归模型：ŷ = k·x + b。
 *
 * 本文件属于纯数值内核：不访问 DOM、不依赖 Canvas、不引用任何第三方库，
 * 浏览器与 Node 都可以直接 `import`。
 */

/**
 * 预测单个样本的 y 值：ŷ = k·x + b。
 *
 * @param {number} k 斜率（权重）。
 * @param {number} b 截距（偏置）。
 * @param {number} x 自变量。
 * @returns {number} 预测值 ŷ；若输入含非有限数，则按 IEEE 754 传播为 NaN/Infinity。
 */
export function predict(k, b, x) {
  return k * x + b;
}

/**
 * 对一组样本批量预测：返回每个点的 ŷ = k·x + b。
 *
 * @param {number} k 斜率（权重）。
 * @param {number} b 截距（偏置）。
 * @param {Array<{x: number, y: number}>} points 样本数组；只读取其中的 `x`。
 * @returns {number[]} 与 `points` 等长、同序的预测值数组。
 */
export function predictAll(k, b, points) {
  const out = new Array(points.length);
  for (let i = 0; i < points.length; i += 1) {
    out[i] = k * points[i].x + b;
  }
  return out;
}
