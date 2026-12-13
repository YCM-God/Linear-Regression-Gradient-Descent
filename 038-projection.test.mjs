/**
 * 3D 投影的几何测试：正投影/反投影互逆、高度方向、相机钳制、透视远近。
 *
 * 注意：src/ui/projection.js 是经典脚本（file:// 下不能 type=module），
 * 这里用 vm 把它当浏览器脚本跑起来，再取 module.exports —— 测的是真实文件，
 * 不是复制品。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const code = fs.readFileSync(path.join(ROOT, 'src/ui/projection.js'), 'utf8');

function loadProjection() {
  const sandbox = { window: {}, module: { exports: {} }, console };
  vm.runInNewContext(code, sandbox, { filename: 'src/ui/projection.js' });
  // 浏览器路径与 Node 路径都应拿到同一份 API
  assert.equal(typeof sandbox.window.LG_PROJECTION.project, 'function');
  return sandbox.module.exports;
}

const P = loadProjection();

const VIEW = { kRange: [0, 3], bRange: [-2, 3] };
const Z = [0, 13];

test('project / unproject 互逆：多相机 × 多参数 × 多高度', () => {
  let worst = 0;
  for (const yaw of [-0.4, 0.62, 1.2]) {
    for (const pitch of [0.3, 0.55, 1.0]) {
      const cam = P.makeCamera({ yaw, pitch });
      for (const k of [0, 0.7, 1.5, 2.4, 3]) {
        for (const b of [-2, -0.5, 0.5, 1.9, 3]) {
          for (const z of [0, 3, 13]) {
            const p = P.project(cam, VIEW, Z, k, b, z);
            const q = P.unproject(cam, VIEW, Z, p.x, p.y, z);
            worst = Math.max(worst, Math.abs(q.k - k), Math.abs(q.b - b));
          }
        }
      }
    }
  }
  assert.ok(worst < 1e-9, `互逆误差过大：${worst}`);
});

test('高度方向：J 越大，屏幕 y 越小（越往上）', () => {
  const cam = P.makeCamera();
  for (const [k, b] of [[0, 0], [1.5, 0.5], [2.4, 2]]) {
    const low = P.project(cam, VIEW, Z, k, b, 0);
    const mid = P.project(cam, VIEW, Z, k, b, 6);
    const high = P.project(cam, VIEW, Z, k, b, 13);
    assert.ok(low.y > mid.y && mid.y > high.y, `${k},${b} 的高度方向不对`);
  }
});

test('透视：远处的点缩放更小', () => {
  const cam = P.makeCamera();
  const near = P.project(cam, VIEW, Z, 3, -2, 0);
  const far = P.project(cam, VIEW, Z, 3, 3, 0);
  assert.ok(far.depth > near.depth, '远处的 depth 应更大');
  assert.ok(far.scale < near.scale, '远处应被透视缩小');
});

test('相机钳制：俯角限制在 0.18–1.2 弧度', () => {
  assert.equal(P.makeCamera({ pitch: 5 }).pitch, 1.2);
  assert.equal(P.makeCamera({ pitch: -5 }).pitch, 0.18);
  assert.equal(P.makeCamera({ pitch: 0.55 }).pitch, 0.55);
});

test('复位：resetCamera 回到默认视角', () => {
  const cam = P.makeCamera({ yaw: 2.1, pitch: 1.0 });
  P.resetCamera(cam);
  assert.equal(cam.yaw, P.DEFAULTS.yaw);
  assert.equal(cam.pitch, P.DEFAULTS.pitch);
});
