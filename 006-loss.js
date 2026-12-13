/**
 * 损失函数与参数空间网格。
 *
 * 约定：
 * - 残差 r_i = y_i − ŷ_i = y_i − (k·x_i + b)，符号是「真实值减预测值」。
 * - 平方损失用 J(k, b) = (1 / (2n)) · Σ r_i² 作为优化目标；
 *   J 与残差平方和 SSE 只差常数倍，梯度下降用 J 时求导系数最干净。
 * - 本文件是纯数值内核：无 DOM / Canvas / 第三方依赖。
 */

import { predict } from './model.js';

/**
 * 计算每个样本的残差 r_i = y_i − (k·x_i + b)。
 *
 * @param {number} k 斜率。
 * @param {number} b 截距。
 * @param {Array<{x: number, y: number}>} points 样本数组。
 * @returns {number[]} 与 `points` 等长、同序的残差数组；正数表示真实值高于预测值。
 */
export function residuals(k, b, points) {
  const out = new Array(points.length);
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    out[i] = p.y - predict(k, b, p.x);
  }
  return out;
}

/**
 * 残差平方和 SSE = Σ (y_i − ŷ_i)²。
 *
 * @param {number} k 斜率。
 * @param {number} b 截距。
 * @param {Array<{x: number, y: number}>} points 样本数组。
 * @returns {number} 残差平方和；空数据集返回 0。
 */
export function sumSquaredError(k, b, points) {
  let sse = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    const e = k * p.x + b - p.y;
    sse += e * e;
  }
  return sse;
}

/**
 * 均方误差 MSE = (1/n) · Σ (y_i − ŷ_i)²。
 *
 * 注意：MSE 是「平均平方误差」，不是优化目标 J；J = MSE / 2。
 * 因此 `gd.gradient()` 返回的是 J 的梯度，若直接对 MSE 做中心差分，得到的值会是它的 2 倍。
 *
 * @param {number} k 斜率。
 * @param {number} b 截距。
 * @param {Array<{x: number, y: number}>} points 样本数组。
 * @returns {number} 均方误差；空数据集返回 0（便于 UI 空态，不产生 NaN）。
 */
export function mse(k, b, points) {
  const n = points.length;
  return n === 0 ? 0 : sumSquaredError(k, b, points) / n;
}

/**
 * 平均绝对误差 MAE = (1/n) · Σ |y_i − ŷ_i|。
 *
 * @param {number} k 斜率。
 * @param {number} b 截距。
 * @param {Array<{x: number, y: number}>} points 样本数组。
 * @returns {number} 平均绝对误差；空数据集返回 0。
 */
export function mae(k, b, points) {
  const n = points.length;
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const p = points[i];
    sum += Math.abs(k * p.x + b - p.y);
  }
  return sum / n;
}

/**
 * 梯度下降的目标函数 J(k, b) = (1 / (2n)) · Σ (k·x_i + b − y_i)²。
 *
 * 与 SSE 的关系：J = SSE / (2n)；与 MSE 的关系：J = MSE / 2。
 * 乘 1/2 是为了让 ∂J/∂k、∂J/∂b 中的平方项系数 2 被抵消。
 *
 * @param {number} k 斜率。
 * @param {number} b 截距。
 * @param {Array<{x: number, y: number}>} points 样本数组。
 * @returns {number} 损失值 J；空数据集返回 0。
 */
export function loss(k, b, points) {
  const n = points.length;
  return n === 0 ? 0 : sumSquaredError(k, b, points) / (2 * n);
}

/**
 * 把区间规范化为 [min, max]。
 *
 * 同时接受数组 `[min, max]` 与对象 `{min, max}`，方便 UI 直接传滑块边界。
 *
 * @param {[number, number] | {min: number, max: number}} range 参数区间。
 * @param {string} name 出错时用于提示的字段名。
 * @returns {[number, number]} 规范化后的闭区间。
 * @throws {RangeError} 区间缺失、非有限或 max <= min 时抛出。
 */
function normalizeRange(range, name) {
  let min;
  let max;
  if (Array.isArray(range)) {
    [min, max] = range;
  } else if (range && typeof range === 'object') {
    min = range.min;
    max = range.max;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || !(max > min)) {
    throw new RangeError(`${name} 必须是 [min, max] 或 {min, max}，且 max > min`);
  }
  return [min, max];
}

/**
 * 把网格分辨率规范化为两个方向各自的采样点数。
 *
 * @param {number | {k?: number, b?: number}} [steps=60] 数字表示两个方向相同；对象可分别指定 k/b。
 * @returns {{k: number, b: number}} 每个方向的采样点数（含端点）。
 * @throws {RangeError} 采样点数不是 >= 2 的整数时抛出。
 */
function normalizeSteps(steps) {
  const fallback = 60;
  let kSteps;
  let bSteps;
  if (steps === undefined) {
    kSteps = fallback;
    bSteps = fallback;
  } else if (typeof steps === 'number') {
    kSteps = steps;
    bSteps = steps;
  } else {
    kSteps = steps.k ?? fallback;
    bSteps = steps.b ?? fallback;
  }
  if (!Number.isInteger(kSteps) || kSteps < 2 || !Number.isInteger(bSteps) || bSteps < 2) {
    throw new RangeError('steps 必须是 >= 2 的整数，或 {k, b} 形式的整数');
  }
  return { k: kSteps, b: bSteps };
}

/**
 * 在闭区间 [min, max] 上等距取 count 个点（含两端）。
 *
 * @param {number} min 起点。
 * @param {number} max 终点。
 * @param {number} count 点数，>= 2。
 * @returns {number[]} 等距采样序列。
 */
function linspace(min, max, count) {
  const out = new Array(count);
  const span = max - min;
  for (let i = 0; i < count; i += 1) {
    out[i] = min + (span * i) / (count - 1);
  }
  return out;
}

/**
 * 在 (k, b) 平面预计算损失网格，供 Canvas 画等高线 / 分层着色。
 *
 * 返回的 `values` 是二维数组，索引约定为 **`values[bIndex][kIndex]`**：
 * 行对应 b，列对应 k。`ks`、`bs` 分别是两个方向的采样坐标。
 *
 * @param {[number, number] | {min: number, max: number}} kRange 斜率范围。
 * @param {[number, number] | {min: number, max: number}} bRange 截距范围。
 * @param {Array<{x: number, y: number}>} points 样本数组。
 * @param {number | {k?: number, b?: number}} [steps=60] 每个方向的采样点数（含端点）；数字表示 k、b 相同。
 * @returns {{
 *   ks: number[],
 *   bs: number[],
 *   values: number[][],
 *   kRange: [number, number],
 *   bRange: [number, number],
 *   resolution: {k: number, b: number},
 *   min: {k: number, b: number, value: number},
 *   max: {k: number, b: number, value: number}
 * }} 网格；`values[bi][ki] = loss(ks[ki], bs[bi], points)`，min/max 为网格上的极值点。
 * @throws {RangeError | TypeError} 区间、步数或 points 非法时抛出。
 */
export function lossSurface(kRange, bRange, points, steps = 60) {
  if (!Array.isArray(points)) {
    throw new TypeError('points 必须是 [{x, y}, ...] 数组');
  }
  const [kMin, kMax] = normalizeRange(kRange, 'kRange');
  const [bMin, bMax] = normalizeRange(bRange, 'bRange');
  const { k: kCount, b: bCount } = normalizeSteps(steps);

  const ks = linspace(kMin, kMax, kCount);
  const bs = linspace(bMin, bMax, bCount);
  const values = new Array(bCount);

  let minK = ks[0];
  let minB = bs[0];
  let minValue = Infinity;
  let maxK = ks[0];
  let maxB = bs[0];
  let maxValue = -Infinity;

  for (let bi = 0; bi < bCount; bi += 1) {
    const row = new Array(kCount);
    for (let ki = 0; ki < kCount; ki += 1) {
      const value = loss(ks[ki], bs[bi], points);
      row[ki] = value;
      if (value < minValue) {
        minValue = value;
        minK = ks[ki];
        minB = bs[bi];
      }
      if (value > maxValue) {
        maxValue = value;
        maxK = ks[ki];
        maxB = bs[bi];
      }
    }
    values[bi] = row;
  }

  return {
    ks,
    bs,
    values,
    kRange: [kMin, kMax],
    bRange: [bMin, bMax],
    resolution: { k: kCount, b: bCount },
    min: { k: minK, b: minB, value: minValue },
    max: { k: maxK, b: maxB, value: maxValue },
  };
}

/**
 * 计算一维损失截面，供「固定一个参数、只看另一个参数」的小图使用。
 *
 * 例如 `axis = 'k'` 时固定 b = `fixed`，扫描 k ∈ [from, to]，得到 L(k)；
 * `axis = 'b'` 时固定 k = `fixed`，扫描 b，得到 L(b)。
 *
 * @param {Array<{x: number, y: number}>} points 样本数组。
 * @param {{
 *   axis?: 'k' | 'b',
 *   fixed?: number,
 *   from?: number,
 *   to?: number,
 *   steps?: number
 * }} [options] 截面选项：
 *   - `axis`：扫描哪个参数，默认 `'k'`；
 *   - `fixed`：另一个参数固定值，默认 0；
 *   - `from`/`to`：扫描区间；k 轴默认 [-2, 4]，b 轴默认 [-3, 5]；
 *   - `steps`：采样点数（含端点），默认 81，需为 >= 2 的整数。
 * @returns {{
 *   axis: 'k' | 'b',
 *   fixed: number,
 *   from: number,
 *   to: number,
 *   values: number[],
 *   losses: number[],
 *   min: {value: number, loss: number},
 *   maxLoss: number
 * }} 截面数据；`losses[i] = loss(参数值, fixed, points)`（axis 为 k 时）。
 * @throws {TypeError | RangeError} points、axis、区间或步数非法时抛出。
 */
export function lossSlice(points, options = {}) {
  if (!Array.isArray(points)) {
    throw new TypeError('points 必须是 [{x, y}, ...] 数组');
  }
  const axis = options.axis ?? 'k';
  if (axis !== 'k' && axis !== 'b') {
    throw new RangeError("axis 只能是 'k' 或 'b'");
  }
  const fixed = options.fixed ?? 0;
  if (!Number.isFinite(fixed)) {
    throw new RangeError('fixed 必须是有限数');
  }
  const defaultFrom = axis === 'k' ? -2 : -3;
  const defaultTo = axis === 'k' ? 4 : 5;
  const from = options.from ?? defaultFrom;
  const to = options.to ?? defaultTo;
  if (!Number.isFinite(from) || !Number.isFinite(to) || !(to > from)) {
    throw new RangeError('from/to 必须是有限数，且 to > from');
  }
  const steps = options.steps ?? 81;
  if (!Number.isInteger(steps) || steps < 2) {
    throw new RangeError('steps 必须是 >= 2 的整数');
  }

  const values = linspace(from, to, steps);
  const losses = new Array(steps);
  let minValue = values[0];
  let minLoss = Infinity;
  let maxLoss = -Infinity;

  for (let i = 0; i < steps; i += 1) {
    const value = values[i];
    const l = axis === 'k' ? loss(value, fixed, points) : loss(fixed, value, points);
    losses[i] = l;
    if (l < minLoss) {
      minLoss = l;
      minValue = value;
    }
    if (l > maxLoss) {
      maxLoss = l;
    }
  }

  return {
    axis,
    fixed,
    from,
    to,
    values,
    losses,
    min: { value: minValue, loss: minLoss },
    maxLoss,
  };
}
