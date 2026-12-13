/**
 * 进阶非凸演示（src/ui/nonconvex.js）的数值断言。
 *
 * f(x) = x⁴/4 − x² + 0.3x，β = 0.1，|f′(x)| < 1e-4 判收敛，上限 200 步。
 * - runLocal(-2)   应停在深谷（全局最优）x ≈ −1.483968；
 * - runLocal(0.4)  应停在浅谷（局部最优）x ≈  1.332221；
 * - 两者 f 值不同（一深一浅），证明「梯度为 0 ≠ 全局最优」；
 * - 1.36 不是驻点，不能拿来当浅谷期望值。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runLocal, f, df, DEFAULT_BETA, GRAD_TOLERANCE, MAX_STEPS } from '../src/ui/nonconvex.js';

const DEEP = -1.483968;
const SHALLOW = 1.332221;
const TOL = 0.01;

test('runLocal(-2) 收敛到深谷 −1.483968 ± 0.01，判为 global', () => {
  const res = runLocal(-2);
  assert.equal(res.converged, true, '应从 −2 收敛');
  assert.equal(res.kind, 'global');
  assert.ok(Math.abs(res.final.x - DEEP) < TOL, `x=${res.final.x} 应接近 ${DEEP}`);
  assert.ok(res.final.x < 0);
  assert.ok(Math.abs(res.final.dfx) < 1e-3, `终态导数 ${res.final.dfx} 应接近 0`);
  assert.ok(res.steps > 0 && res.steps <= MAX_STEPS);
  // 轨迹每一步都应下降
  for (let i = 1; i < res.history.length; i += 1) {
    assert.ok(res.history[i].fx <= res.history[i - 1].fx + 1e-12, `第 ${i} 步 f 回升`);
  }
});

test('runLocal(0.4) 收敛到浅谷 1.332221 ± 0.01，判为 local', () => {
  const res = runLocal(0.4);
  assert.equal(res.converged, true, '应从 0.4 收敛');
  assert.equal(res.kind, 'local');
  assert.ok(Math.abs(res.final.x - SHALLOW) < TOL, `x=${res.final.x} 应接近 ${SHALLOW}`);
  assert.ok(res.final.x > 0);
  assert.ok(Math.abs(res.final.dfx) < 1e-3, `终态导数 ${res.final.dfx} 应接近 0`);
  assert.ok(res.steps > 0 && res.steps <= MAX_STEPS);
});

test('两个谷底 f 值不同：深谷明显低于浅谷（全局 vs 局部）', () => {
  const deep = runLocal(-2).final;
  const shallow = runLocal(0.4).final;
  assert.ok(deep.fx < -1.4, `深谷 f=${deep.fx} 应约 −1.435`);
  assert.ok(shallow.fx > -0.7 && shallow.fx < 0, `浅谷 f=${shallow.fx} 应约 −0.587`);
  assert.ok(deep.fx < shallow.fx - 0.5, '深谷 f 应显著低于浅谷');
  // 同一函数、同一 β，唯一区别是初值
  assert.equal(DEFAULT_BETA, 0.1);
  assert.equal(GRAD_TOLERANCE, 1e-4);
  assert.equal(MAX_STEPS, 200);
});

test('1.36 不是驻点：|f′(1.36)| 明显大于收敛阈值', () => {
  assert.ok(Math.abs(df(1.36)) > 1e-2, `f′(1.36)=${df(1.36)} 不应被当成 0`);
  const res = runLocal(1.36);
  assert.ok(Math.abs(res.final.x - 1.36) > 1e-2, '从 1.36 出发不会停在 1.36');
  assert.ok(Math.abs(res.final.x - SHALLOW) < TOL, '而是滚到浅谷 1.332');
});

test('两个初值走的是不同路径、不同终点（不是同一结果）', () => {
  const a = runLocal(-2);
  const b = runLocal(0.4);
  assert.notEqual(a.final.x, b.final.x);
  assert.notEqual(a.steps, b.steps);
  // f 的解析式与导函数一致（f′ 用中心差分复核）
  for (const x of [-2, -1.483968, 0.4, 1.332221, 2.5]) {
    const h = 1e-6;
    const num = (f(x + h) - f(x - h)) / (2 * h);
    assert.ok(Math.abs(num - df(x)) < 1e-6, `f′(${x}) 中心差分 ${num} vs 解析 ${df(x)}`);
  }
});
