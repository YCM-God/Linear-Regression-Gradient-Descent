/**
 * 粒子场模型的测试：椭圆网格、种子、单步、亮度、状态。
 * 损失与梯度用真实的 src/ui/kernel.js（与 src/lib 同源），不是替身函数。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassic } from './_helpers.mjs';

const M = loadClassic('src/ui/particleModel.js', 'GD_PARTICLES');
const K = loadClassic('src/ui/kernel.js', 'LG_KERNEL');
const P = loadClassic('src/ui/presets.js', 'LG_PRESETS');

function optimum(points) {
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
  const k = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  return { k, b: (sy - k * sx) / n };
}

function fieldFor(id) {
  const ds = K.generateDataset(id);
  const opt = optimum(ds.points);
  return M.createField({
    loss: (k, b) => K.loss(k, b, ds.points),
    gradient: (k, b) => K.gradient(k, b, ds.points),
    center: opt,
    delta: K.loss(0, 0, ds.points) - K.loss(opt.k, opt.b, ds.points),
  });
}

const IDS = P.datasets.map((d) => d.id);

test('网格：格子边长等于长径的 1/75，相邻网线间距等于格子，全部落在椭圆内', () => {
  for (const id of IDS) {
    const field = fieldFor(id);
    assert.ok(Math.abs(field.cell - field.diameter / 75) < 1e-12, `${id} 格子边长不对`);
    assert.equal(field.view.kRange[1] - field.view.kRange[0], field.view.bRange[1] - field.view.bRange[0],
      `${id} 两个方向必须用同一比例显示`);
    assert.ok(field.diameter > 0 && field.lines.length >= 100, `${id} 网线数量不足`);

    for (const axis of ['k', 'b']) {
      const offsets = field.lines.filter((line) => line.axis === axis).map((line) => line.points[0][axis]);
      assert.ok(offsets.length >= 20, `${id} ${axis} 方向网线太少`);
      for (let i = 1; i < offsets.length; i += 1) {
        assert.ok(Math.abs(offsets[i] - offsets[i - 1] - field.cell) < 1e-12, `${id} ${axis} 方向间距不是格子边长`);
      }
    }
    for (const line of field.lines) {
      assert.ok(line.points.length >= 2);
      for (const point of line.points) {
        assert.ok(field.inside(point.k, point.b), `${id} 网线点跑到椭圆外`);
        assert.equal(point.loss, field.loss(point.k, point.b));
      }
    }
  }
});

test('碗沿水平：椭圆上每一点损失相同，且过默认起点 (0,0)', () => {
  for (const id of IDS) {
    const field = fieldFor(id);
    const losses = field.rim.map((point) => point.loss);
    const spread = Math.max(...losses) - Math.min(...losses);
    assert.ok(spread < 1e-6 * field.delta, `${id} 碗沿高度不一致：${spread}`);
    assert.ok(field.inside(0, 0), `${id} 默认起点不在椭圆内`);
    assert.ok(Math.abs(field.radius(0, 0) - 1) < 1e-6, `${id} 默认起点不在碗沿上`);
  }
});

test('种子：120 颗按向日葵排布铺满碗内，由近到远、互不相同', () => {
  const field = fieldFor('clean');
  const seeds = field.seeds(120);
  assert.equal(seeds.length, 120);
  const keys = new Set(seeds.map((s) => `${s.k.toFixed(6)},${s.b.toFixed(6)}`));
  assert.equal(keys.size, 120);
  const radii = seeds.map((seed) => field.radius(seed.k, seed.b));
  for (const seed of seeds) assert.ok(field.inside(seed.k, seed.b));
  assert.ok(Math.min(...radii) < 0.1 && Math.max(...radii) > 0.9, `应从碗底附近铺到碗沿：${Math.min(...radii)}–${Math.max(...radii)}`);
  // 面积均匀：半径平方的均值约等于最大半径平方的一半。
  const meanSquare = radii.reduce((sum, r) => sum + r * r, 0) / radii.length;
  assert.ok(Math.abs(meanSquare - (0.94 * 0.94) / 2) < 0.01, `分布不均匀：${meanSquare}`);
});

test('亮度：与步长成正比、到满格封顶，静止时最暗但仍可见', () => {
  const field = fieldFor('clean');
  assert.equal(field.brightness(0), 0.26);
  let previous = field.brightness(0);
  for (const speed of [0.001, 0.01, 0.05, 0.1, 0.3, 1]) {
    const light = field.brightness(speed);
    assert.ok(light > previous, `步长 ${speed} 的亮度没有增加`);
    assert.ok(light <= 1);
    previous = light;
  }
  assert.equal(field.brightness(field.speedCap), 1);
  assert.equal(field.brightness(field.speedCap * 5), 1);
  assert.ok(Math.abs(field.brightness(field.speedCap / 2) - 0.63) < 1e-12);
});

test('同一学习率、同样远近时，k 方向比 b 方向走得快、也更亮', () => {
  const field = fieldFor('clean');
  const fast = field.step(field.createParticle(field.pointAt(0, 0.9), 1), 0.1);
  const slow = field.step(field.createParticle(field.pointAt(Math.PI / 2, 0.9), 2), 0.1);
  assert.ok(fast.speed > 2 * slow.speed, `速度差不够：${fast.speed} vs ${slow.speed}`);
  assert.ok(fast.light > slow.light);
  assert.equal(fast.status, 'descending');
  assert.equal(slow.status, 'descending');
});

test('四档学习率：太小龟速、刚好收敛、太大震荡、过大发散并保留完整轨迹', () => {
  const field = fieldFor('clean');
  const run = (eta, limit) => {
    let particle = field.createParticle({ k: 0, b: 0 }, 1);
    const seen = [];
    for (let i = 0; i < limit; i += 1) {
      particle = field.step(particle, eta);
      seen.push(particle.status);
    }
    return { particle, seen };
  };

  const tiny = run(0.002, 400);
  assert.equal(tiny.particle.status, 'descending');
  assert.ok(tiny.particle.speed < 0.01, `太小：400 步后步长 ${tiny.particle.speed}`);

  const good = run(0.1, 200);
  assert.equal(good.particle.status, 'converged');

  const large = run(0.23, 40);
  assert.ok(large.seen.includes('oscillating'), '太大：没有出现震荡');

  const huge = run(0.3, 6);
  assert.equal(huge.particle.status, 'diverged');
  assert.equal(huge.particle.trail.length, huge.particle.steps + 1, '发散后轨迹被截断');
  assert.deepEqual({ k: huge.particle.trail[0].k, b: huge.particle.trail[0].b }, { k: 0, b: 0 });
  assert.equal(field.step(huge.particle, 0.3), huge.particle, '发散粒子应冻结');
});

test('step 不修改传入的粒子；place 把粒子放回椭圆内并清空轨迹', () => {
  const field = fieldFor('clean');
  const start = field.createParticle({ k: 0, b: 0 }, 1);
  const snapshot = JSON.parse(JSON.stringify(start));
  const moved = field.step(start, 0.1);
  assert.deepEqual(JSON.parse(JSON.stringify(start)), snapshot);
  assert.notEqual(moved, start);

  const placed = field.place(moved, 99, 99);
  assert.ok(field.inside(placed.k, placed.b));
  assert.ok(field.radius(placed.k, placed.b) <= 0.98 + 1e-9);
  assert.equal(placed.status, 'idle');
  assert.equal(placed.trail.length, 1);
  assert.equal(placed.speed, 0);
});
