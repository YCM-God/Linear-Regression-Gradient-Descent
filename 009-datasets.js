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
export const DEFAULT_SEED = 20240603;

/** 默认样本点数。 */
export const DEFAULT_N = 40;

/** 四个预设的稳定 id（顺序即 UI 中的推荐顺序）。 */
export const DATASET_IDS = Object.freeze(['clean', 'noisy', 'outliers', 'heteroscedastic']);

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
export const DATASET_SPECS = [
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
export function mulberry32(seed) {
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
export function generateDataset(id = 'clean', options = {}) {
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
export function generateAllDatasets(options = {}) {
  const out = {};
  for (const id of DATASET_IDS) {
    out[id] = generateDataset(id, options);
  }
  return out;
}
