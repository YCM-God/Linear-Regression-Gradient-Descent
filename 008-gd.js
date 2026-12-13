/**
 * 一元线性回归的梯度下降内核。
 *
 * 目标函数：J(k, b) = (1 / (2n)) · Σ (k·x_i + b − y_i)²
 * 解析梯度：∂J/∂k = (1/n) · Σ e_i·x_i，∂J/∂b = (1/n) · Σ e_i，
 * 其中 e_i = k·x_i + b − y_i = ŷ_i − y_i（与残差 r_i = y_i − ŷ_i 反号）。
 *
 * 本文件是纯数值内核：无 DOM / Canvas / 第三方依赖。
 */

import { loss } from './loss.js';

/**
 * 默认梯度下降参数（针对 `datasets.js` 中 x ∈ [-5, 5] 的预设数据）。
 *
 * @type {{k0: number, b0: number, alpha: number, steps: number, lossThreshold: number, gradTolerance: number}}
 */
export const DEFAULT_GD_OPTIONS = Object.freeze({
  k0: 0,
  b0: 0,
  alpha: 0.1,
  steps: 300,
  lossThreshold: 1e12,
  gradTolerance: 1e-8,
});

/**
 * 计算损失 J 在 (k, b) 处的解析梯度。
 *
 * @param {number} k 当前斜率。
 * @param {number} b 当前截距。
 * @param {Array<{x: number, y: number}>} points 样本数组。
 * @returns {{dk: number, db: number}} 梯度向量；空数据集返回 `{dk: 0, db: 0}`。
 */
export function gradient(k, b, points) {
  const n = points.length;
  if (n === 0) return { dk: 0, db: 0 };

  let dk = 0;
  let db = 0;
  for (let i = 0; i < n; i += 1) {
    const p = points[i];
    const e = k * p.x + b - p.y;
    dk += e * p.x;
    db += e;
  }
  return { dk: dk / n, db: db / n };
}

/**
 * 沿负梯度方向走一步：k' = k − α·dk，b' = b − α·db。
 *
 * `state` 可以是以下任一形态（便于 UI 复用已有的状态对象）：
 * - `{k, b, grad: {dk, db}}`（`run` 的 history 条目就是这种）；
 * - `{k, b, dk, db}`；
 * - `{k, b, points}`（函数内部再算一次梯度）。
 *
 * @param {{k: number, b: number, grad?: {dk: number, db: number}, dk?: number, db?: number, points?: Array<{x: number, y: number}>}} state 当前状态。
 * @param {number} alpha 学习率，需为有限非负数。
 * @returns {{k: number, b: number}} 更新后的参数（不修改传入对象）。
 * @throws {TypeError | RangeError} state 结构非法或 alpha 非法时抛出。
 */
export function step(state, alpha) {
  if (!state || typeof state !== 'object') {
    throw new TypeError('state 必须是对象');
  }
  if (!Number.isFinite(alpha) || alpha < 0) {
    throw new RangeError('alpha 必须是有限非负数');
  }

  let dk;
  let db;
  if (state.grad && typeof state.grad.dk === 'number' && typeof state.grad.db === 'number') {
    ({ dk, db } = state.grad);
  } else if (typeof state.dk === 'number' && typeof state.db === 'number') {
    dk = state.dk;
    db = state.db;
  } else if (Array.isArray(state.points)) {
    const g = gradient(state.k, state.b, state.points);
    dk = g.dk;
    db = g.db;
  } else {
    throw new TypeError('state 需要 grad:{dk, db}、dk/db，或 points 以计算梯度');
  }

  return {
    k: state.k - alpha * dk,
    b: state.b - alpha * db,
  };
}

/**
 * 计算梯度向量的欧氏长度，用于收敛判断。
 *
 * @param {{dk: number, db: number}} grad 梯度。
 * @returns {number} ||∇J||₂。
 */
function gradientNorm(grad) {
  return Math.hypot(grad.dk, grad.db);
}

/**
 * 判断损失是否发散，并返回可读原因。
 *
 * @param {number} value 当前损失。
 * @param {number} threshold 发散阈值。
 * @returns {'non-finite-loss' | 'loss-threshold' | null} 发散原因；未发散返回 null。
 */
function divergenceReason(value, threshold) {
  if (!Number.isFinite(value)) return 'non-finite-loss';
  if (value > threshold) return 'loss-threshold';
  return null;
}

/**
 * 运行梯度下降并返回完整结果对象（history + 元信息）。
 *
 * `history[0]` 是初始状态（step = 0），之后每步一条，字段为
 * `{step, k, b, loss, grad: {dk, db}, diverged, converged}`。
 * 当 loss 非有限或超过 `lossThreshold`（默认 1e12）时，该条 `diverged = true` 并立即停止；
 * 当梯度范数 <= `gradTolerance`（默认 1e-8）时，该条 `converged = true` 并停止。
 *
 * @param {Array<{x: number, y: number}>} points 样本数组。
 * @param {{
 *   k0?: number,
 *   b0?: number,
 *   alpha?: number,
 *   steps?: number,
 *   maxSteps?: number,
 *   lossThreshold?: number,
 *   maxLoss?: number,
 *   gradTolerance?: number
 * }} [opts] 选项：
 *   - `k0`/`b0` 初始参数，默认 0；
 *   - `alpha` 学习率，默认 0.1；
 *   - `steps`（别名 `maxSteps`）最大迭代步数，默认 300；
 *   - `lossThreshold`（别名 `maxLoss`）发散阈值，默认 1e12；
 *   - `gradTolerance` 收敛阈值，默认 1e-8。
 * @returns {{
 *   history: Array<{step: number, k: number, b: number, loss: number, grad: {dk: number, db: number}, diverged: boolean, converged: boolean}>,
 *   diverged: boolean,
 *   converged: boolean,
 *   reason: 'non-finite-loss' | 'loss-threshold' | null,
 *   steps: number,
 *   final: {step: number, k: number, b: number, loss: number, grad: {dk: number, db: number}, diverged: boolean, converged: boolean}
 * }} 结果；`steps` 为实际执行的迭代步数（history.length − 1）。
 * @throws {TypeError | RangeError} points/opts 非法时抛出。
 */
export function runDetailed(points, opts = {}) {
  if (!Array.isArray(points)) {
    throw new TypeError('points 必须是 [{x, y}, ...] 数组');
  }
  const k0 = opts.k0 ?? DEFAULT_GD_OPTIONS.k0;
  const b0 = opts.b0 ?? DEFAULT_GD_OPTIONS.b0;
  const alpha = opts.alpha ?? DEFAULT_GD_OPTIONS.alpha;
  const maxSteps = opts.steps ?? opts.maxSteps ?? DEFAULT_GD_OPTIONS.steps;
  const lossThreshold = opts.lossThreshold ?? opts.maxLoss ?? DEFAULT_GD_OPTIONS.lossThreshold;
  const gradTolerance = opts.gradTolerance ?? DEFAULT_GD_OPTIONS.gradTolerance;

  if (!Number.isFinite(alpha) || alpha < 0) {
    throw new RangeError('alpha 必须是有限非负数');
  }
  if (!Number.isInteger(maxSteps) || maxSteps < 0) {
    throw new RangeError('steps 必须是 >= 0 的整数');
  }
  if (!Number.isFinite(lossThreshold) || lossThreshold <= 0) {
    throw new RangeError('lossThreshold 必须是有限正数');
  }
  if (!Number.isFinite(gradTolerance) || gradTolerance < 0) {
    throw new RangeError('gradTolerance 必须是有限非负数');
  }

  const history = [];
  let k = k0;
  let b = b0;
  let g = gradient(k, b, points);
  let currentLoss = loss(k, b, points);
  let reason = divergenceReason(currentLoss, lossThreshold);
  let diverged = reason !== null;
  let converged = !diverged && gradientNorm(g) <= gradTolerance;

  history.push({
    step: 0,
    k,
    b,
    loss: currentLoss,
    grad: g,
    diverged,
    converged,
  });

  while (!diverged && !converged && history.length - 1 < maxSteps) {
    k = k - alpha * g.dk;
    b = b - alpha * g.db;
    currentLoss = loss(k, b, points);
    g = gradient(k, b, points);

    reason = divergenceReason(currentLoss, lossThreshold);
    diverged = reason !== null;
    converged = !diverged && gradientNorm(g) <= gradTolerance;

    history.push({
      step: history.length,
      k,
      b,
      loss: currentLoss,
      grad: g,
      diverged,
      converged,
    });
  }

  return {
    history,
    diverged,
    converged,
    reason,
    steps: history.length - 1,
    final: history[history.length - 1],
  };
}

/**
 * 运行梯度下降，只返回逐步 history 数组。
 *
 * 这是给动画/轨迹绘制最常用的入口；需要 `diverged`/`converged`/`reason` 等元信息时用
 * `runDetailed`，或读 history 最后一条的同名字段。
 *
 * @param {Array<{x: number, y: number}>} points 样本数组。
 * @param {{
 *   k0?: number,
 *   b0?: number,
 *   alpha?: number,
 *   steps?: number,
 *   maxSteps?: number,
 *   lossThreshold?: number,
 *   maxLoss?: number,
 *   gradTolerance?: number
 * }} [opts] 与 `runDetailed` 相同。
 * @returns {Array<{step: number, k: number, b: number, loss: number, grad: {dk: number, db: number}, diverged: boolean, converged: boolean}>} 逐步历史，首条为初始状态。
 * @throws {TypeError | RangeError} 参数非法时抛出。
 */
export function run(points, opts = {}) {
  return runDetailed(points, opts).history;
}
