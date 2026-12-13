/**
 * 数值正确性测试（node --test）。
 *
 * 覆盖 t5 契约：
 * 1) 解析梯度 vs 中心差分（随机 5 组，相对误差 < 1e-4）；
 * 2) α 足够小时 loss 单调不增；
 * 3) α 过大时发散检测触发；
 * 4) datasets 同 seed 逐点复现；
 * 5) 与正规方程闭式解对比（n=50 干净数据，迭代 2000 步后 k、b 误差 < 1e-2）。
 *
 * 另加：J 与 MSE 的口径（J = 1/(2n)Σe²，MSE = 2J）以及 step() 与 run() 的一致性。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { predict } from '../src/lib/model.js';
import {
  loss,
  mse,
  residuals,
  sumSquaredError,
} from '../src/lib/loss.js';
import { gradient, run, runDetailed, step } from '../src/lib/gd.js';
import { generateDataset, mulberry32 } from '../src/lib/datasets.js';

/** 用 mulberry32 造一组确定性「随机」散点（不是干净直线，梯度不为 0）。 */
function makePoints(seed, n = 25) {
  const rand = mulberry32(seed);
  const points = [];
  for (let i = 0; i < n; i += 1) {
    const x = -5 + 10 * rand();
    const y = 2 * x - 1 + (rand() - 0.5) * 4;
    points.push({ x, y });
  }
  return points;
}

/** 中心差分近似 ∂J/∂k、∂J/∂b。 */
function centralDifference(k, b, points, h = 1e-5) {
  return {
    dk: (loss(k + h, b, points) - loss(k - h, b, points)) / (2 * h),
    db: (loss(k, b + h, points) - loss(k, b - h, points)) / (2 * h),
  };
}

test('解析梯度 vs 中心差分：5 组随机数据，相对误差 < 1e-4', () => {
  const seeds = [11, 22, 33, 44, 55];
  const rand = mulberry32(20240603);

  seeds.forEach((seed) => {
    const points = makePoints(seed);
    const k = -1 + 3 * rand();
    const b = -2 + 4 * rand();
    const g = gradient(k, b, points);
    const num = centralDifference(k, b, points);
    const relK = Math.abs(g.dk - num.dk) / Math.max(1, Math.abs(g.dk));
    const relB = Math.abs(g.db - num.db) / Math.max(1, Math.abs(g.db));
    assert.ok(relK < 1e-4, `seed ${seed}: ∂J/∂k 相对误差 ${relK} 应 < 1e-4`);
    assert.ok(relB < 1e-4, `seed ${seed}: ∂J/∂b 相对误差 ${relB} 应 < 1e-4`);
  });
});

test('梯度符号约定：∂J/∂k = −(1/n)Σr_i·x_i（residuals 是 y−ŷ，梯度用 ŷ−y）', () => {
  const points = makePoints(7);
  const k = 0.7;
  const b = -0.4;
  const g = gradient(k, b, points);
  const r = residuals(k, b, points);
  const n = points.length;
  let dk = 0;
  let db = 0;
  for (let i = 0; i < n; i += 1) {
    dk -= (r[i] * points[i].x) / n;
    db -= r[i] / n;
  }
  assert.ok(Math.abs(g.dk - dk) < 1e-12, `dk: ${g.dk} vs ${dk}`);
  assert.ok(Math.abs(g.db - db) < 1e-12, `db: ${g.db} vs ${db}`);
  // 预测值与残差互为反号：y − ŷ = −(ŷ − y)
  assert.ok(Math.abs(predict(k, b, points[0].x) + r[0] - points[0].y) < 1e-12);
});

test('α 足够小时 loss 单调不增（clean 40 点，α=0.002，200 步）', () => {
  const points = generateDataset('clean').points;
  const history = run(points, { alpha: 0.002, steps: 200 });
  assert.equal(history.length, 201, '应跑满 200 步（首条为初始状态）');
  for (let i = 1; i < history.length; i += 1) {
    assert.ok(
      history[i].loss <= history[i - 1].loss + 1e-12,
      `第 ${i} 步 loss 回升：${history[i - 1].loss} → ${history[i].loss}`,
    );
  }
  assert.ok(history[history.length - 1].loss < history[0].loss, '200 步后损失应下降');
});

test('α 过大时发散检测触发（clean 40 点，α=0.30）', () => {
  const points = generateDataset('clean').points;
  const res = runDetailed(points, { alpha: 0.3, steps: 500 });
  assert.equal(res.diverged, true, 'α=0.30 应判为发散');
  assert.equal(res.converged, false);
  assert.equal(res.reason, 'loss-threshold');
  assert.ok(res.steps > 0 && res.steps < 100, `应在 100 步内停止，实际 ${res.steps}`);
  assert.ok(res.final.loss > 1e12, `终止 loss 应 > 1e12，实际 ${res.final.loss}`);
  assert.ok(!Number.isFinite(res.final.loss) || res.final.loss > 1e12);
  // 发散发生的那一步之后就应停止，history 没有更多条目
  const last = res.history[res.history.length - 1];
  assert.equal(last.diverged, true);
  assert.equal(res.history.length, res.steps + 1);
  // 非发散分支：α=0.10 同样步数不会触发发散
  assert.equal(runDetailed(points, { alpha: 0.1, steps: 500 }).diverged, false);
});

test('datasets：同 seed 逐点复现，不同 seed 不同', () => {
  const a = generateDataset('clean');
  const b = generateDataset('clean');
  assert.deepEqual(a, b, '同预设同 seed 应逐点相同');

  const c = generateDataset('noisy');
  const d = generateDataset('noisy');
  assert.deepEqual(c, d, 'noisy 同 seed 应逐点相同');

  const e = generateDataset('noisy', { seed: 7 });
  assert.notDeepEqual(c.points, e.points, '换 seed 后数据应变化');

  const seq1 = Array.from({ length: 5 }, (() => {
    const r = mulberry32(42);
    return () => r();
  })());
  const seq2 = Array.from({ length: 5 }, (() => {
    const r = mulberry32(42);
    return () => r();
  })());
  assert.deepEqual(seq1, seq2, 'mulberry32 同 seed 序列应相同');
});

test('与正规方程闭式解对比：n=50 clean，2000 步后 |Δk|、|Δb| < 1e-2', () => {
  const dataset = generateDataset('clean', { n: 50 });
  const points = dataset.points;
  const n = points.length;

  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
    sxx += p.x * p.x;
    sxy += p.x * p.y;
  }
  const kOls = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  const bOls = (sy - kOls * sx) / n;

  const res = runDetailed(points, { alpha: 0.1, steps: 2000 });
  assert.equal(res.diverged, false);
  assert.ok(Math.abs(res.final.k - kOls) < 1e-2, `k: ${res.final.k} vs 正规方程 ${kOls}`);
  assert.ok(Math.abs(res.final.b - bOls) < 1e-2, `b: ${res.final.b} vs 正规方程 ${bOls}`);
  // 干净数据的最优解也接近真实参数 (1.5, 0.5)
  assert.ok(Math.abs(res.final.k - 1.5) < 1e-2);
  assert.ok(Math.abs(res.final.b - 0.5) < 1e-2);
  // 梯度范数应足够小
  assert.ok(Math.hypot(res.final.grad.dk, res.final.grad.db) < 1e-2);
});

test('J 与 MSE 口径：J = SSE/(2n)，MSE = SSE/n，MSE = 2J（不得混用）', () => {
  const points = generateDataset('noisy').points;
  const n = points.length;
  const cases = [
    [0, 0],
    [1.5, 0.5],
    [-0.7, 1.3],
    [2.9, -2.2],
  ];
  for (const [k, b] of cases) {
    const sse = sumSquaredError(k, b, points);
    const j = loss(k, b, points);
    const m = mse(k, b, points);
    assert.ok(Math.abs(j - sse / (2 * n)) < 1e-12, 'J 应为 SSE/(2n)');
    assert.ok(Math.abs(m - sse / n) < 1e-12, 'MSE 应为 SSE/n');
    assert.ok(Math.abs(m / 2 - j) < 1e-12, 'MSE 应为 2J');
    assert.ok(m > j, 'MSE 与 J 不是同一个数');
  }
  // 空数据集不产生 NaN
  assert.equal(loss(1, 2, []), 0);
  assert.equal(mse(1, 2, []), 0);
});

test('step() 与 run() 同步：首步等于 run 的第 1 条', () => {
  const points = generateDataset('clean').points;
  const alpha = 0.1;
  const history = run(points, { k0: 0, b0: 0, alpha, steps: 1 });
  const g = gradient(0, 0, points);
  const next = step({ k: 0, b: 0, grad: g }, alpha);
  assert.ok(Math.abs(next.k - history[1].k) < 1e-15);
  assert.ok(Math.abs(next.b - history[1].b) < 1e-15);
});
