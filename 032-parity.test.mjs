/**
 * 双源一致性（captain 追加的独立复核，t5）。
 *
 * 背景：file:// 下浏览器拒绝加载 ES Module，engineer 把
 * src/lib/{model,loss,gd,datasets}.js 机械转写成经典脚本 src/ui/kernel.js
 * （只去掉 import 行与顶层 export 前缀）。本文件做两层检查：
 *
 * 1) 文本层：4 个 lib 文件去掉 import/export 后，与 kernel.js 对应片段逐行逐字一致
 *    （按非空行序列做连续子序列比对）；
 * 2) 数值层：同一组数据与参数，src/lib 与 src/ui/kernel 的 loss / gradient / run /
 *    lossSurface / lossSlice / step / generateDataset 结果完全相等（严格相等）。
 *
 * 不一致 = 阻塞问题，必须写进 docs/TEST-REPORT.md（不要改 src/ui）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { predict, predictAll } from '../src/lib/model.js';
import { loss, mse, mae, residuals, sumSquaredError, lossSurface, lossSlice } from '../src/lib/loss.js';
import { gradient, step, run, runDetailed, DEFAULT_GD_OPTIONS } from '../src/lib/gd.js';
import {
  mulberry32,
  generateDataset,
  generateAllDatasets,
  DATASET_IDS,
  DATASET_SPECS,
  DEFAULT_SEED,
  DEFAULT_N,
} from '../src/lib/datasets.js';

import { read, loadClassic, plain } from './_helpers.mjs';

const LIB_FILES = ['src/lib/model.js', 'src/lib/loss.js', 'src/lib/gd.js', 'src/lib/datasets.js'];
const KERNEL = loadClassic('src/ui/kernel.js', 'LG_KERNEL');

/** 去掉 import 行与顶层 export 前缀，得到「可与 kernel.js 比对」的行序列。 */
function normalizedLines(source) {
  return source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !/^\s*import\b/.test(line))
    .map((line) => line.replace(/^export\s+/, '').trim())
    .filter((line) => line.length > 0);
}

/** needle 是否为 haystack 的连续子序列；返回起始下标或 -1。 */
function contiguousIndex(haystack, needle) {
  if (needle.length === 0) return 0;
  outer: for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

test('文本层：4 个 lib 文件去 import/export 后逐行出现在 kernel.js 中', () => {
  const kernelLines = normalizedLines(read('src/ui/kernel.js'));
  assert.ok(kernelLines.length > 300, `kernel.js 行数异常：${kernelLines.length}`);

  for (const rel of LIB_FILES) {
    const libLines = normalizedLines(read(rel));
    assert.ok(libLines.length > 10, `${rel} 行数异常`);
    const at = contiguousIndex(kernelLines, libLines);
    if (at < 0) {
      // 给出最有用的定位信息：从哪一行开始对不上
      let matched = 0;
      let start = -1;
      for (let i = 0; i < kernelLines.length && start < 0; i += 1) {
        if (kernelLines[i] === libLines[0]) start = i;
      }
      if (start >= 0) {
        while (matched < libLines.length && kernelLines[start + matched] === libLines[matched]) {
          matched += 1;
        }
      }
      assert.fail(
        `${rel} 在 kernel.js 中找不到逐字一致的连续片段；` +
        `首个匹配行=${start}，连续一致 ${matched}/${libLines.length} 行，` +
        `首个差异：lib「${libLines[matched]}」 vs kernel「${kernelLines[start + matched]}」`,
      );
    }
    assert.ok(at >= 0, `${rel} 应在 kernel.js 中逐字出现`);
  }

  // kernel.js 必须是经典脚本（无 import/export），否则 file:// 下加载不了
  const kernelRaw = read('src/ui/kernel.js');
  assert.equal(/^\s*(import|export)\s/m.test(kernelRaw), false, 'kernel.js 不应含 import/export');
});

test('数值层：kernel 与 lib 的 loss / mse / gradient 严格相等', () => {
  const points = generateDataset('noisy').points;
  assert.equal(typeof KERNEL.loss, 'function');
  for (const [k, b] of [[0, 0], [1.5, 0.5], [-2.3, 3.1], [0.123456, -4.2]]) {
    assert.equal(KERNEL.predict(k, b, points[7].x), predict(k, b, points[7].x));
    assert.deepEqual(plain(KERNEL.predictAll(k, b, points)), plain(predictAll(k, b, points)));
    assert.equal(KERNEL.loss(k, b, points), loss(k, b, points));
    assert.equal(KERNEL.mse(k, b, points), mse(k, b, points));
    assert.equal(KERNEL.mae(k, b, points), mae(k, b, points));
    assert.equal(KERNEL.sumSquaredError(k, b, points), sumSquaredError(k, b, points));
    assert.deepEqual(plain(KERNEL.residuals(k, b, points)), plain(residuals(k, b, points)));
    const gK = KERNEL.gradient(k, b, points);
    const gL = gradient(k, b, points);
    assert.equal(gK.dk, gL.dk, `∂J/∂k 在 (${k}, ${b}) 不一致`);
    assert.equal(gK.db, gL.db, `∂J/∂b 在 (${k}, ${b}) 不一致`);
  }
});

test('数值层：kernel 与 lib 的 step / run / runDetailed 严格相等', () => {
  const points = generateDataset('clean').points;
  const g = gradient(0.4, -0.2, points);
  assert.deepEqual(
    plain(KERNEL.step({ k: 0.4, b: -0.2, grad: g }, 0.1)),
    plain(step({ k: 0.4, b: -0.2, grad: g }, 0.1)),
  );

  const runLib = run(points, { alpha: 0.1, steps: 40 });
  const runKernel = KERNEL.run(points, { alpha: 0.1, steps: 40 });
  assert.equal(runKernel.length, runLib.length);
  assert.deepEqual(plain(runKernel), plain(runLib));

  const detailLib = runDetailed(points, { alpha: 0.3, steps: 200, k0: 0.2, b0: -0.4 });
  const detailKernel = KERNEL.runDetailed(points, { alpha: 0.3, steps: 200, k0: 0.2, b0: -0.4 });
  assert.deepEqual(plain(detailKernel), plain(detailLib));
  assert.equal(detailKernel.diverged, true);
});

test('数值层：kernel 与 lib 的 lossSurface / lossSlice 严格相等', () => {
  const points = generateDataset('heteroscedastic').points;
  const gridLib = lossSurface([-1, 3], [-2, 4], points, { k: 17, b: 13 });
  const gridKernel = KERNEL.lossSurface([-1, 3], [-2, 4], points, { k: 17, b: 13 });
  assert.deepEqual(plain(gridKernel.ks), plain(gridLib.ks));
  assert.deepEqual(plain(gridKernel.bs), plain(gridLib.bs));
  assert.deepEqual(plain(gridKernel.values), plain(gridLib.values));
  assert.deepEqual(plain(gridKernel.min), plain(gridLib.min));
  assert.deepEqual(plain(gridKernel.max), plain(gridLib.max));

  const sliceLib = lossSlice(points, { axis: 'k', fixed: 0.7, from: -2, to: 4, steps: 33 });
  const sliceKernel = KERNEL.lossSlice(points, { axis: 'k', fixed: 0.7, from: -2, to: 4, steps: 33 });
  assert.deepEqual(plain(sliceKernel.values), plain(sliceLib.values));
  assert.deepEqual(plain(sliceKernel.losses), plain(sliceLib.losses));
  assert.deepEqual(plain(sliceKernel.min), plain(sliceLib.min));
});

test('数值层：kernel 与 lib 的 generateDataset / 常量 严格相等', () => {
  assert.equal(KERNEL.DEFAULT_SEED, DEFAULT_SEED);
  assert.equal(KERNEL.DEFAULT_N, DEFAULT_N);
  assert.deepEqual(plain(KERNEL.DATASET_IDS), plain(DATASET_IDS));
  assert.deepEqual(plain(KERNEL.DATASET_SPECS), plain(DATASET_SPECS));
  assert.deepEqual(plain(KERNEL.DEFAULT_GD_OPTIONS), plain(DEFAULT_GD_OPTIONS));

  for (const id of DATASET_IDS) {
    assert.deepEqual(plain(KERNEL.generateDataset(id)), plain(generateDataset(id)), `${id} 数据不一致`);
  }
  assert.deepEqual(
    plain(KERNEL.generateDataset('noisy', { seed: 7, n: 25, noise: 0.4 })),
    plain(generateDataset('noisy', { seed: 7, n: 25, noise: 0.4 })),
  );
  assert.deepEqual(plain(KERNEL.generateAllDatasets()), plain(generateAllDatasets()));

  const seqLib = [];
  const seqKernel = [];
  const r1 = mulberry32(20240603);
  const r2 = KERNEL.mulberry32(20240603);
  for (let i = 0; i < 20; i += 1) {
    seqLib.push(r1());
    seqKernel.push(r2());
  }
  assert.deepEqual(plain(seqKernel), plain(seqLib));
});

test('kernel 导出面覆盖 UI 需要的全部符号', () => {
  const required = [
    'predict', 'predictAll',
    'residuals', 'sumSquaredError', 'mse', 'mae', 'loss', 'lossSurface', 'lossSlice',
    'gradient', 'step', 'run', 'runDetailed', 'DEFAULT_GD_OPTIONS',
    'mulberry32', 'generateDataset', 'generateAllDatasets',
    'DATASET_IDS', 'DATASET_SPECS', 'DEFAULT_SEED', 'DEFAULT_N',
  ];
  const missing = required.filter((name) => !(name in KERNEL));
  assert.deepEqual(missing, [], `kernel 缺少导出：${missing.join(', ')}`);
});
