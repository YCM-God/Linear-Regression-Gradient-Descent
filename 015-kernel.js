/**
 * 浏览器经典脚本版数值内核 —— 由 src/lib/{model,loss,gd,datasets}.js 机械转写。
 *
 * 为什么存在这份文件：ES Module（<script type="module">）在 file:// 下会被浏览器的
 * CORS 策略拒绝加载，本项目要求「双击 index.html 即可运行」，因此把 src/lib 的
 * 纯数值代码原样搬成语义等价的经典脚本（仅去掉 import 行与顶层 export 前缀，
 * 包一层 IIFE 后挂到 window.LG_KERNEL）。函数体、注释、常量逐字未改。
 *
 * 同源约束：改动 src/lib/*.js 后必须按同样规则重新生成本文件；
 * 复核脚本会对比两边「去掉 import/export 后的源码」是否逐字相同。
 */
var LG_KERNEL = (function () {
  'use strict';

  // ===== src/lib/model.js =====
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
function predict(k, b, x) {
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
function predictAll(k, b, points) {
  const out = new Array(points.length);
  for (let i = 0; i < points.length; i += 1) {
    out[i] = k * points[i].x + b;
  }
  return out;
}

  // ===== src/lib/loss.js =====
/**
 * 损失函数与参数空间网格。
 *
 * 约定：
 * - 残差 r_i = y_i − ŷ_i = y_i − (k·x_i + b)，符号是「真实值减预测值」。
 * - 平方损失用 J(k, b) = (1 / (2n)) · Σ r_i² 作为优化目标；
 *   J 与残差平方和 SSE 只差常数倍，梯度下降用 J 时求导系数最干净。
 * - 本文件是纯数值内核：无 DOM / Canvas / 第三方依赖。
 */


/**
 * 计算每个样本的残差 r_i = y_i − (k·x_i + b)。
 *
 * @param {number} k 斜率。
 * @param {number} b 截距。
 * @param {Array<{x: number, y: number}>} points 样本数组。
 * @returns {number[]} 与 `points` 等长、同序的残差数组；正数表示真实值高于预测值。
 */
function residuals(k, b, points) {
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
function sumSquaredError(k, b, points) {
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
function mse(k, b, points) {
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
function mae(k, b, points) {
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
function loss(k, b, points) {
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
function lossSurface(kRange, bRange, points, steps = 60) {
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
function lossSlice(points, options = {}) {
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

  // ===== src/lib/gd.js =====
/**
 * 一元线性回归的梯度下降内核。
 *
 * 目标函数：J(k, b) = (1 / (2n)) · Σ (k·x_i + b − y_i)²
 * 解析梯度：∂J/∂k = (1/n) · Σ e_i·x_i，∂J/∂b = (1/n) · Σ e_i，
 * 其中 e_i = k·x_i + b − y_i = ŷ_i − y_i（与残差 r_i = y_i − ŷ_i 反号）。
 *
 * 本文件是纯数值内核：无 DOM / Canvas / 第三方依赖。
 */


/**
 * 默认梯度下降参数（针对 `datasets.js` 中 x ∈ [-5, 5] 的预设数据）。
 *
 * @type {{k0: number, b0: number, alpha: number, steps: number, lossThreshold: number, gradTolerance: number}}
 */
const DEFAULT_GD_OPTIONS = Object.freeze({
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
function gradient(k, b, points) {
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
function step(state, alpha) {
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
function runDetailed(points, opts = {}) {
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
function run(points, opts = {}) {
  return runDetailed(points, opts).history;
}

  // ===== src/lib/datasets.js =====
/**
 * 预设数据集生成器。
 *
 * 全部数据都由「种子 → mulberry32 伪随机数 → Box-Muller 正态噪声」确定性生成：
 * 同一个预设 + 同一个 seed（以及同样的 n / gen 参数）一定得到逐点相同的数据，
 * 不使用 Math.random、Date.now 等不可复现来源。
 *
 * 坐标统一保留 4 位小数（四舍五入到 1e-4）。
 *
 * 本文件是纯数值内核：无 DOM / Canvas / 第三方依赖。
 */

/** 默认随机种子（取自视频发布日期 2024-06-03）。 */
const DEFAULT_SEED = 20240603;

/** 默认样本点数。 */
const DEFAULT_N = 40;

/** 四个预设的稳定 id（顺序即 UI 中的推荐顺序）。 */
const DATASET_IDS = Object.freeze(['clean', 'noisy', 'outliers', 'heteroscedastic']);

/**
 * 预设元数据：`id/name/desc/seed/n/gen/view`。
 *
 * `gen` 是可直接传给 `generateDataset` 的生成参数；`view` 是给坐标轴/参数平面用的
 * 建议显示范围（已留出边距）。`data/presets.json` 应与此字段同名、同值，避免漂移。
 *
 * @type {Array<{
 *   id: string,
 *   name: string,
 *   desc: string,
 *   seed: number,
 *   n: number,
 *   gen: {k: number, b: number, xRange: [number, number], noise: number, outliers: number, hetero: number},
 *   view: {xRange: [number, number], yRange: [number, number], kRange: [number, number], bRange: [number, number]}
 * }>}
 */
const DATASET_SPECS = [
  {
    id: 'clean',
    name: '干净线性',
    desc: '40 个点落在 y = 1.5x + 0.5 上（坐标四舍五入到 4 位小数，J 最小值约 1e-10），用来先看清模型本身。',
    seed: DEFAULT_SEED,
    n: DEFAULT_N,
    gen: { k: 1.5, b: 0.5, xRange: [-5, 5], noise: 0, outliers: 0, hetero: 0 },
    view: {
      xRange: [-5.5, 5.5],
      yRange: [-8, 9],
      kRange: [0, 3],
      bRange: [-2, 3],
    },
  },
  {
    id: 'noisy',
    name: '带噪声',
    desc: '在真实直线周围加入 σ = 1.2 的正态噪声；最优直线不再精确等于真实参数。',
    seed: DEFAULT_SEED,
    n: DEFAULT_N,
    gen: { k: 1.5, b: 0.5, xRange: [-5, 5], noise: 1.2, outliers: 0, hetero: 0 },
    view: {
      xRange: [-5.5, 5.5],
      yRange: [-12, 13],
      kRange: [0, 3],
      bRange: [-3, 3],
    },
  },
  {
    id: 'outliers',
    name: '含离群点',
    desc: '在 σ = 0.8 的噪声上加入 4 个大幅离群点，观察平方损失如何被它们拉偏。',
    seed: DEFAULT_SEED,
    n: DEFAULT_N,
    gen: { k: 1.5, b: 0.5, xRange: [-5, 5], noise: 0.8, outliers: 4, hetero: 0 },
    view: {
      xRange: [-5.5, 5.5],
      yRange: [-16, 18],
      kRange: [0, 3],
      bRange: [-4, 4],
    },
  },
  {
    id: 'heteroscedastic',
    name: '异方差',
    desc: '噪声随 x 增大而增大（σ 从 0.25 增至 1.85）：左端紧、右端散。',
    seed: DEFAULT_SEED,
    n: DEFAULT_N,
    gen: { k: 1.5, b: 0.5, xRange: [-5, 5], noise: 0.25, outliers: 0, hetero: 1.6 },
    view: {
      xRange: [-5.5, 5.5],
      yRange: [-12, 14],
      kRange: [0, 3],
      bRange: [-3, 3],
    },
  },
];

/**
 * mulberry32 种子伪随机数生成器。
 *
 * 特点：实现短、速度快、同 seed 完全可复现，足够教学演示使用（非密码学安全）。
 *
 * @param {number} seed 32 位整数种子；内部按 `>>> 0` 转成无符号整数。
 * @returns {() => number} 每次调用返回 [0, 1) 之间的伪随机数。
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 标准正态随机数（Box-Muller 变换），由传入的 [0,1) 随机源驱动。
 *
 * @param {() => number} rand 返回 [0, 1) 的随机源（如 `mulberry32(seed)`）。
 * @returns {number} 标准正态样本。
 */
function gaussian(rand) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * 四舍五入到 4 位小数，并消除 -0。
 *
 * @param {number} value 原始数值。
 * @returns {number} 保留 4 位小数的数值。
 */
function round4(value) {
  const rounded = Math.round((value + Number.EPSILON) * 1e4) / 1e4;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * 校验有限数。
 *
 * @param {number} value 待校验值。
 * @param {string} name 字段名。
 * @returns {number} 原值。
 * @throws {TypeError} 非有限数时抛出。
 */
function assertFinite(value, name) {
  if (!Number.isFinite(value)) {
    throw new TypeError(`${name} 必须是有限数`);
  }
  return value;
}

/**
 * 校验非负有限数。
 *
 * @param {number} value 待校验值。
 * @param {string} name 字段名。
 * @returns {number} 原值。
 * @throws {TypeError | RangeError} 非有限数或负数时抛出。
 */
function assertNonNegative(value, name) {
  assertFinite(value, name);
  if (value < 0) throw new RangeError(`${name} 不能为负`);
  return value;
}

/**
 * 按预设 id 生成数据集。
 *
 * `options` 可覆盖预设里的任意生成参数：
 * `seed`、`n`、`k`、`b`、`xRange`、`noise`、`outliers`、`hetero`；
 * 也可以传 `options.gen` 对象统一覆盖生成参数（顶层同名字段优先级更高）。
 *
 * 生成规则：
 * - x 在 `xRange` 上等距取 n 个点（含两端），保留 4 位小数；
 * - 噪声 σ(x) = noise + hetero · (x − xmin) / (xmax − xmin)，`hetero` 表示右端额外噪声；
 * - `outliers` 是最多 4 个离群点的个数，偏移依次为 +7.5、−6、+9、−7，
 *   加在均匀分布的固定位置上；
 * - y = k·x + b + 噪声 + 离群偏移，最后四舍五入到 4 位小数。
 *
 * @param {'clean' | 'noisy' | 'outliers' | 'heteroscedastic'} [id='clean'] 预设 id。
 * @param {{
 *   seed?: number,
 *   n?: number,
 *   k?: number,
 *   b?: number,
 *   xRange?: [number, number],
 *   noise?: number,
 *   outliers?: number,
 *   hetero?: number,
 *   gen?: {k?: number, b?: number, xRange?: [number, number], noise?: number, outliers?: number, hetero?: number},
 *   view?: object
 * }} [options] 覆盖项。
 * @returns {{
 *   id: string,
 *   name: string,
 *   desc: string,
 *   seed: number,
 *   n: number,
 *   gen: {k: number, b: number, xRange: [number, number], noise: number, outliers: number, hetero: number},
 *   view: {xRange: [number, number], yRange: [number, number], kRange: [number, number], bRange: [number, number]},
 *   points: Array<{x: number, y: number}>
 * }} 数据集；`points` 为逐点可复现的 `{x, y}` 数组。
 * @throws {RangeError | TypeError} id 未知或生成参数非法时抛出。
 */
function generateDataset(id = 'clean', options = {}) {
  const spec = DATASET_SPECS.find((item) => item.id === id);
  if (!spec) {
    throw new RangeError(`未知数据集 id: ${id}；可选 ${DATASET_IDS.join(' / ')}`);
  }

  const gen = { ...spec.gen, ...(options.gen ?? {}) };
  for (const key of ['k', 'b', 'xRange', 'noise', 'outliers', 'hetero']) {
    if (options[key] !== undefined) gen[key] = options[key];
  }

  const seed = options.seed ?? spec.seed;
  const n = options.n ?? spec.n;
  if (!Number.isInteger(seed)) throw new TypeError('seed 必须是整数');
  if (!Number.isInteger(n) || n < 2) throw new RangeError('n 必须是 >= 2 的整数');

  assertFinite(gen.k, 'k');
  assertFinite(gen.b, 'b');
  if (!Array.isArray(gen.xRange) || gen.xRange.length !== 2) {
    throw new TypeError('xRange 必须是 [min, max] 数组');
  }
  const [xMin, xMax] = gen.xRange;
  assertFinite(xMin, 'xRange[0]');
  assertFinite(xMax, 'xRange[1]');
  if (!(xMax > xMin)) throw new RangeError('xRange 必须满足 max > min');
  assertNonNegative(gen.noise, 'noise');
  assertNonNegative(gen.hetero, 'hetero');
  if (!Number.isInteger(gen.outliers) || gen.outliers < 0) {
    throw new RangeError('outliers 必须是 >= 0 的整数');
  }

  const rand = mulberry32(seed);
  const span = xMax - xMin;
  const outlierOffsets = [7.5, -6, 9, -7];
  const outlierCount = Math.min(gen.outliers, outlierOffsets.length, n);
  const outlierMap = new Map();
  for (let j = 0; j < outlierCount; j += 1) {
    const index = Math.round(((j + 1) / (outlierCount + 1)) * (n - 1));
    outlierMap.set(index, outlierOffsets[j]);
  }

  const points = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const x = round4(xMin + (span * i) / (n - 1));
    const t = span === 0 ? 0 : (x - xMin) / span;
    const sigma = gen.noise + gen.hetero * t;
    const noise = sigma > 0 ? gaussian(rand) * sigma : 0;
    const outlier = outlierMap.get(i) ?? 0;
    const y = round4(gen.k * x + gen.b + noise + outlier);
    points[i] = { x, y };
  }

  return {
    id: spec.id,
    name: spec.name,
    desc: spec.desc,
    seed,
    n,
    gen: { ...gen, xRange: [xMin, xMax] },
    view: {
      ...spec.view,
      ...(options.view ?? {}),
      xRange: [...(options.view?.xRange ?? spec.view.xRange)],
      yRange: [...(options.view?.yRange ?? spec.view.yRange)],
      kRange: [...(options.view?.kRange ?? spec.view.kRange)],
      bRange: [...(options.view?.bRange ?? spec.view.bRange)],
    },
    points,
  };
}

/**
 * 生成全部四个预设数据集。
 *
 * @param {{
 *   seed?: number,
 *   n?: number,
 *   k?: number,
 *   b?: number,
 *   xRange?: [number, number],
 *   noise?: number,
 *   outliers?: number,
 *   hetero?: number,
 *   gen?: {k?: number, b?: number, xRange?: [number, number], noise?: number, outliers?: number, hetero?: number},
 *   view?: object
 * }} [options] 对四个预设统一生效的覆盖项（如统一换 seed）。
 * @returns {Record<'clean' | 'noisy' | 'outliers' | 'heteroscedastic', ReturnType<typeof generateDataset>>} 以 id 为键的数据集对象。
 * @throws {RangeError | TypeError} 参数非法时抛出。
 */
function generateAllDatasets(options = {}) {
  const out = {};
  for (const id of DATASET_IDS) {
    out[id] = generateDataset(id, options);
  }
  return out;
}

  return {
    predict,
    predictAll,
    residuals,
    sumSquaredError,
    mse,
    mae,
    loss,
    lossSurface,
    lossSlice,
    gradient,
    step,
    run,
    runDetailed,
    DEFAULT_GD_OPTIONS,
    mulberry32,
    generateDataset,
    generateAllDatasets,
    DATASET_IDS,
    DATASET_SPECS,
    DEFAULT_SEED,
    DEFAULT_N,
  };
})();
