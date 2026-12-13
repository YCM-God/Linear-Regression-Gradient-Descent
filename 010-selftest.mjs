/**
 * 数值内核自检脚本（不依赖任何测试框架）。
 *
 * 运行：node src/lib/selftest.mjs
 * 失败时抛 AssertionError 并以非 0 退出；全部通过时打印每项 [ok] 与总数。
 */

import assert from 'node:assert/strict';

import { predict, predictAll } from './model.js';
import {
  residuals,
  mse,
  mae,
  sumSquaredError,
  loss,
  lossSurface,
  lossSlice,
} from './loss.js';
import { gradient, step, run, runDetailed } from './gd.js';
import {
  DEFAULT_SEED,
  DATASET_IDS,
  DATASET_SPECS,
  mulberry32,
  generateDataset,
  generateAllDatasets,
} from './datasets.js';

let passed = 0;

/**
 * 执行一项检查并计数。
 *
 * @param {string} name 检查名称。
 * @param {() => void} fn 断言函数。
 * @returns {void}
 */
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`[ok] ${name}`);
  } catch (error) {
    console.error(`[fail] ${name}`);
    throw error;
  }
}

/**
 * 相对误差，分母加下限避免 0/0。
 *
 * @param {number} actual 解析值。
 * @param {number} expected 数值近似值。
 * @returns {number} 相对误差。
 */
function relativeError(actual, expected) {
  return Math.abs(actual - expected) / Math.max(1e-9, Math.abs(actual), Math.abs(expected));
}

/**
 * 判断数值是否已经保留到 4 位小数。
 *
 * @param {number} value 坐标值。
 * @returns {boolean} 是否为 1e-4 的整数倍。
 */
function isFourDecimals(value) {
  return Math.abs(value * 1e4 - Math.round(value * 1e4)) < 1e-6;
}

check('model：predict / predictAll 与手算一致', () => {
  assert.equal(predict(2, 3, 4), 11);
  const points = [
    { x: 0, y: 1 },
    { x: 1, y: 2 },
  ];
  assert.deepEqual(predictAll(2, 3, points), [3, 5]);
});

check('loss：残差、SSE、MSE、MAE、J 的定义一致', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ];
  assert.deepEqual(residuals(0, 1, points), [-1, -1]);
  assert.equal(sumSquaredError(0, 1, points), 2);
  assert.equal(mse(0, 1, points), 1);
  assert.equal(mae(0, 1, points), 1);
  assert.equal(loss(0, 1, points), 0.5);
});

check('gd：解析梯度与两点手算一致', () => {
  const points = [
    { x: 1, y: 2 },
    { x: 2, y: 4 },
  ];
  assert.deepEqual(gradient(0, 0, points), { dk: -5, db: -3 });
});

check('gd：step 支持 grad / dk,db / points 三种 state', () => {
  assert.deepEqual(step({ k: 0, b: 0, grad: { dk: -2, db: -2 } }, 0.1), { k: 0.2, b: 0.2 });
  assert.deepEqual(step({ k: 0, b: 0, dk: -2, db: -2 }, 0.1), { k: 0.2, b: 0.2 });
  assert.deepEqual(step({ k: 0, b: 0, points: [{ x: 1, y: 2 }] }, 0.1), { k: 0.2, b: 0.2 });
});

check('gd：解析梯度 vs 中心差分（5 组随机数据，相对误差 < 1e-4）', () => {
  const rand = mulberry32(1234567);
  const h = 1e-5;
  for (let trial = 0; trial < 5; trial += 1) {
    const n = 6 + Math.floor(rand() * 10);
    const points = new Array(n);
    for (let i = 0; i < n; i += 1) {
      points[i] = { x: (rand() - 0.5) * 10, y: (rand() - 0.5) * 10 };
    }
    const k = (rand() - 0.5) * 4;
    const b = (rand() - 0.5) * 4;
    const analytic = gradient(k, b, points);
    const dkNumerical = (loss(k + h, b, points) - loss(k - h, b, points)) / (2 * h);
    const dbNumerical = (loss(k, b + h, points) - loss(k, b - h, points)) / (2 * h);
    assert.ok(
      relativeError(analytic.dk, dkNumerical) < 1e-4,
      `第 ${trial + 1} 组 dk 相对误差 ${relativeError(analytic.dk, dkNumerical)}`,
    );
    assert.ok(
      relativeError(analytic.db, dbNumerical) < 1e-4,
      `第 ${trial + 1} 组 db 相对误差 ${relativeError(analytic.db, dbNumerical)}`,
    );
  }
});

check('gd：小 α 下 loss 单调不增', () => {
  const data = generateDataset('noisy', { seed: 7 });
  const result = runDetailed(data.points, { alpha: 0.002, steps: 300 });
  assert.equal(result.diverged, false);
  for (let i = 1; i < result.history.length; i += 1) {
    assert.ok(
      result.history[i].loss <= result.history[i - 1].loss + 1e-12,
      `第 ${i} 步 loss 回升：${result.history[i - 1].loss} -> ${result.history[i].loss}`,
    );
  }
});

check('gd：发散检测在 loss 超过 1e12 时触发并停止', () => {
  const data = generateDataset('clean');
  const result = runDetailed(data.points, { alpha: 0.3, steps: 500 });
  assert.equal(result.diverged, true);
  assert.equal(result.final.diverged, true);
  assert.ok(
    result.final.loss > 1e12 || !Number.isFinite(result.final.loss),
    `发散时 loss 为 ${result.final.loss}`,
  );
  assert.ok(result.history.length <= 501);
  assert.ok(['loss-threshold', 'non-finite-loss'].includes(result.reason));
});

check('gd：α = 0.1 时干净数据收敛到 (1.5, 0.5)', () => {
  const data = generateDataset('clean');
  const result = runDetailed(data.points, { alpha: 0.1, steps: 400 });
  assert.equal(result.converged, true);
  assert.ok(Math.abs(result.final.k - 1.5) < 1e-4, `k = ${result.final.k}`);
  assert.ok(Math.abs(result.final.b - 0.5) < 1e-4, `b = ${result.final.b}`);
  assert.ok(result.final.loss < 1e-8, `loss = ${result.final.loss}`);
});

check('gd：run 返回 history 数组且字段齐全', () => {
  const data = generateDataset('clean');
  const history = run(data.points, { alpha: 0.1, steps: 5 });
  assert.ok(Array.isArray(history));
  assert.equal(history.length, 6);
  assert.equal(history[0].step, 0);
  for (const entry of history) {
    assert.equal(typeof entry.step, 'number');
    assert.equal(typeof entry.k, 'number');
    assert.equal(typeof entry.b, 'number');
    assert.equal(typeof entry.loss, 'number');
    assert.equal(typeof entry.grad.dk, 'number');
    assert.equal(typeof entry.grad.db, 'number');
    assert.equal(typeof entry.diverged, 'boolean');
    assert.equal(typeof entry.converged, 'boolean');
  }
});

check('datasets：同 seed 逐点复现，坐标保留 4 位小数', () => {
  for (const id of DATASET_IDS) {
    const a = generateDataset(id, { seed: 42 });
    const b = generateDataset(id, { seed: 42 });
    assert.deepEqual(a.points, b.points);
    assert.equal(a.points.length, 40);
    for (const point of a.points) {
      assert.ok(isFourDecimals(point.x), `x=${point.x} 不是 4 位小数`);
      assert.ok(isFourDecimals(point.y), `y=${point.y} 不是 4 位小数`);
    }
  }
  for (const id of ['noisy', 'outliers', 'heteroscedastic']) {
    assert.notDeepEqual(
      generateDataset(id, { seed: 42 }).points,
      generateDataset(id, { seed: 43 }).points,
      `${id} 在不同 seed 下应不同`,
    );
  }
});

check('datasets：四个预设的元数据完整且与默认 seed 对齐', () => {
  assert.deepEqual(DATASET_IDS, ['clean', 'noisy', 'outliers', 'heteroscedastic']);
  assert.equal(DATASET_SPECS.length, 4);
  assert.equal(DEFAULT_SEED, 20240603);
  for (const spec of DATASET_SPECS) {
    assert.equal(spec.seed, DEFAULT_SEED);
    assert.ok(spec.gen && spec.view);
    assert.ok(spec.view.xRange[1] > spec.view.xRange[0]);
  }
  const all = generateAllDatasets({ seed: 99 });
  for (const id of DATASET_IDS) {
    assert.equal(all[id].id, id);
    assert.equal(all[id].seed, 99);
  }
});

check('datasets：clean 的真实参数与离群点/异方差的基本性质', () => {
  const clean = generateDataset('clean');
  for (const point of clean.points) {
    // 坐标保留 4 位小数，因此与理想直线的偏差不超过 0.5e-4（斜率 1.5 时再乘 1.5）。
    assert.ok(Math.abs(point.y - (1.5 * point.x + 0.5)) < 1e-4);
  }
  const outliers = generateDataset('outliers');
  const noisy = generateDataset('noisy');
  assert.equal(outliers.points.length, noisy.points.length);
  assert.notDeepEqual(outliers.points, noisy.points);
  const hetero = generateDataset('heteroscedastic');
  const leftSpread = hetero.points
    .slice(0, 10)
    .reduce((sum, point) => sum + Math.abs(point.y - (1.5 * point.x + 0.5)), 0);
  const rightSpread = hetero.points
    .slice(-10)
    .reduce((sum, point) => sum + Math.abs(point.y - (1.5 * point.x + 0.5)), 0);
  assert.ok(rightSpread > leftSpread, `右端总偏差 ${rightSpread} 应大于左端 ${leftSpread}`);
});

check('lossSurface：网格维度、索引顺序与单元格取值一致', () => {
  const clean = generateDataset('clean');
  const surface = lossSurface([0, 3], [-2, 3], clean.points, { k: 61, b: 61 });
  assert.equal(surface.ks.length, 61);
  assert.equal(surface.bs.length, 61);
  assert.equal(surface.values.length, 61);
  assert.equal(surface.values[0].length, 61);
  assert.equal(surface.values[0][0], loss(surface.ks[0], surface.bs[0], clean.points));
  assert.equal(surface.values[30][30], loss(surface.ks[30], surface.bs[30], clean.points));
  assert.equal(surface.values[59][12], loss(surface.ks[12], surface.bs[59], clean.points));
  assert.ok(Math.abs(surface.min.k - 1.5) <= 0.051);
  assert.ok(Math.abs(surface.min.b - 0.5) <= 0.084);
  assert.ok(surface.min.value < surface.max.value);
});

check('lossSlice：k/b 两个方向的截面与 loss 一致', () => {
  const clean = generateDataset('clean');
  const sliceK = lossSlice(clean.points, { axis: 'k', fixed: 0.5, from: 0, to: 3, steps: 31 });
  assert.equal(sliceK.values.length, 31);
  assert.equal(sliceK.losses[0], loss(sliceK.values[0], 0.5, clean.points));
  assert.ok(Math.abs(sliceK.min.value - 1.5) < 1e-9);
  const sliceB = lossSlice(clean.points, { axis: 'b', fixed: 1.5, from: -2, to: 3, steps: 51 });
  assert.equal(sliceB.losses[0], loss(1.5, sliceB.values[0], clean.points));
  assert.ok(Math.abs(sliceB.min.value - 0.5) < 1e-9);
});

check('边界：空数据集不产生 NaN，且立即视为收敛', () => {
  assert.deepEqual(residuals(1, 2, []), []);
  assert.equal(sumSquaredError(1, 2, []), 0);
  assert.equal(mse(1, 2, []), 0);
  assert.equal(mae(1, 2, []), 0);
  assert.equal(loss(1, 2, []), 0);
  assert.deepEqual(gradient(1, 2, []), { dk: 0, db: 0 });
  const result = runDetailed([], { steps: 10 });
  assert.equal(result.history.length, 1);
  assert.equal(result.converged, true);
  assert.equal(result.diverged, false);
});

check('边界：step 拒绝负 α，lossSurface 拒绝非法区间', () => {
  assert.throws(() => step({ k: 0, b: 0, grad: { dk: 1, db: 1 } }, -0.1), RangeError);
  assert.throws(() => lossSurface([1, 1], [0, 1], []), RangeError);
  assert.throws(() => lossSurface([0, 1], [0, 1], [], 1), RangeError);
});

console.log(`\nselftest 通过：${passed} 项`);
