/**
 * 场景回归测试：直接读 data/presets.json，用 src/lib 跑四档 α 场景与五步教学脚本。
 *
 * 断言：
 * - 「太小」收敛慢于「刚好」；
 * - 「太大」出现 loss 回升（震荡）但不发散；
 * - 「过大」触发 diverged；
 * - 四档都从 (0,0) 出发、上限 200 步（与 UI 场景按钮一致）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { generateDataset } from '../src/lib/datasets.js';
import { run, runDetailed } from '../src/lib/gd.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const presets = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'presets.json'), 'utf8'));

function scenarioById(id) {
  const sc = presets.alphaScenarios.find((item) => item.id === id);
  assert.ok(sc, `presets.alphaScenarios 缺少 ${id}`);
  return sc;
}

function runScenario(sc) {
  const dataset = generateDataset(sc.dataset);
  return {
    dataset,
    result: runDetailed(dataset.points, {
      k0: sc.k0,
      b0: sc.b0,
      alpha: sc.alpha,
      steps: sc.maxSteps,
    }),
  };
}

test('presets.json：四档 α 场景结构完整', () => {
  assert.equal(presets.alphaScenarios.length, 4);
  for (const sc of presets.alphaScenarios) {
    for (const key of ['id', 'name', 'alpha', 'k0', 'b0', 'dataset', 'maxSteps', 'expect']) {
      assert.ok(key in sc, `场景 ${sc.id} 缺字段 ${key}`);
    }
    assert.equal(sc.dataset, 'clean', `场景 ${sc.id} 应基于 clean 数据`);
    assert.equal(sc.k0, 0);
    assert.equal(sc.b0, 0);
    assert.equal(sc.maxSteps, 200);
  }
  const byId = Object.fromEntries(presets.alphaScenarios.map((sc) => [sc.id, sc]));
  assert.equal(byId.tiny.alpha, 0.002);
  assert.equal(byId.good.alpha, 0.1);
  assert.equal(byId.oscillate.alpha, 0.23);
  assert.equal(byId.explode.alpha, 0.3);
});

test('「太小」α=0.002：200 步不收敛，明显慢于「刚好」', () => {
  const sc = scenarioById('tiny');
  const { result } = runScenario(sc);
  const final = result.final;
  assert.equal(result.converged, false, 'tiny 不应在 200 步内收敛');
  assert.equal(result.diverged, false);
  assert.equal(result.steps, 200, '应跑满 maxSteps=200');
  // 200 步后仍停在离谷底明显远的地方（J≈0.0645）
  assert.ok(final.loss > 1e-2, `tiny 末态 J 应仍较大，实际 ${final.loss}`);
  assert.ok(Math.abs(final.k - 1.5) > 1e-2 || Math.abs(final.b - 0.5) > 1e-2);

  const good = runScenario(scenarioById('good')).result;
  assert.ok(good.converged, 'good 应收敛');
  assert.ok(
    final.loss > good.final.loss * 1e6,
    `tiny 末态 J(${final.loss}) 应远大于 good(${good.final.loss})`,
  );
  // 「收敛慢」的等价刻画：tiny 到达 J<1e-3 所需步数不存在/远多于 good
  const firstBelow = (hist, thr) => hist.findIndex((e) => e.loss < thr);
  const tinyAt = firstBelow(result.history, 1e-3);
  const goodAt = firstBelow(good.history, 1e-3);
  assert.equal(tinyAt, -1, 'tiny 200 步内进不了 J<1e-3');
  assert.ok(goodAt > 0, 'good 应进入 J<1e-3');
});

test('「刚好」α=0.10：200 步内收敛（实测第 169 步，J≈4.25e-10）', () => {
  const sc = scenarioById('good');
  const { result } = runScenario(sc);
  assert.equal(result.converged, true);
  assert.equal(result.diverged, false);
  assert.ok(result.steps <= 200);
  assert.ok(result.steps >= 100 && result.steps <= 200, `收敛步数 ${result.steps} 应在合理区间`);
  assert.ok(result.final.loss < 1e-8, `收敛时 J 应接近 0，实际 ${result.final.loss}`);
  assert.ok(Math.abs(result.final.k - 1.5) < 1e-3);
  assert.ok(Math.abs(result.final.b - 0.5) < 1e-3);
});

test('「太大」α=0.23：loss 每步回升（震荡）但 200 步内不发散', () => {
  const sc = scenarioById('oscillate');
  const { result } = runScenario(sc);
  assert.equal(result.diverged, false, 'oscillate 不应发散');
  assert.equal(result.converged, false);
  assert.equal(result.steps, 200);

  const hist = result.history;
  assert.ok(hist.length === 201);
  let rises = 0;
  for (let i = 1; i < hist.length; i += 1) {
    assert.ok(Number.isFinite(hist[i].loss), `第 ${i} 步 loss 非有限`);
    if (hist[i].loss > hist[i - 1].loss) rises += 1;
  }
  assert.ok(rises >= 0.9 * 200, `应绝大多数步 loss 回升，实际 ${rises}/200`);
  assert.ok(hist[hist.length - 1].loss > hist[0].loss * 10, '末态损失应远大于初始');
  assert.ok(hist[hist.length - 1].loss < 1e12, '但仍低于发散阈值');
});

test('「过大」α=0.30：触发 diverged，几十步内停止', () => {
  const sc = scenarioById('explode');
  const { result } = runScenario(sc);
  assert.equal(result.diverged, true);
  assert.equal(result.converged, false);
  assert.equal(result.reason, 'loss-threshold');
  assert.ok(result.steps <= 40, `应几十步内发散，实际 ${result.steps}`);
  assert.ok(result.final.loss > 1e12);
});

test('五步教学脚本：字段完整、可套用，step-4 能收敛、step-5 会震荡', () => {
  assert.equal(presets.steps.length, 5);
  const expected = {
    'step-1': { dataset: 'clean', alpha: 0.1, mode: 'drag', highlight: 'data' },
    'step-2': { dataset: 'noisy', alpha: 0.1, mode: 'drag', highlight: 'data' },
    'step-3': { dataset: 'clean', alpha: 0.1, mode: 'pause', highlight: 'params' },
    'step-4': { dataset: 'clean', alpha: 0.1, mode: 'play', highlight: 'params' },
    'step-5': { dataset: 'clean', alpha: 0.23, mode: 'play', highlight: 'params' },
  };
  for (const step of presets.steps) {
    const exp = expected[step.id];
    assert.ok(exp, `未知步骤 ${step.id}`);
    assert.equal(step.dataset, exp.dataset, `${step.id} dataset`);
    assert.equal(step.alpha, exp.alpha, `${step.id} alpha`);
    assert.equal(step.mode, exp.mode, `${step.id} mode`);
    assert.equal(step.highlight, exp.highlight, `${step.id} highlight`);
    assert.equal(step.k0, 0);
    assert.equal(step.b0, 0);
    assert.ok(step.copy.length >= 40, `${step.id} 正文过短（${step.copy.length}）`);

    // 每一步的数据集/参数都能真正跑起来（drag/pause 步骤只看初值）
    const dataset = generateDataset(step.dataset);
    const res = runDetailed(dataset.points, {
      k0: step.k0,
      b0: step.b0,
      alpha: step.alpha,
      steps: 300,
    });
    assert.equal(res.diverged, false, `${step.id} 在 300 步内不应发散`);
  }

  const ds = generateDataset('clean');
  const step4 = runDetailed(ds.points, { alpha: 0.1, steps: 300 });
  assert.equal(step4.converged, true, 'step-4（α=0.10）应收敛');

  const step5 = runDetailed(ds.points, { alpha: 0.23, steps: 200 });
  assert.equal(step5.converged, false);
  assert.equal(step5.diverged, false);
  const hist = run(ds.points, { alpha: 0.23, steps: 200 });
  assert.ok(hist[hist.length - 1].loss > hist[0].loss, 'step-5 末态损失应高于初始（震荡放大）');
});
