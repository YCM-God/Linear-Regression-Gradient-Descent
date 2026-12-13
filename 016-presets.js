/**
 * 预设数据集 / α 场景 / 五步教学脚本（浏览器经典脚本版）。
 *
 * 与 data/presets.json 同源：本文件由该 JSON 逐字段转出（仅去掉 JSON 的纯数据包装），
 * 数值与文案不在这里二次加工。改 presets.json 后需同步重新生成本文件。
 * 之所以不用 fetch：本项目要求 file:// 双击即可运行，fetch 本地 JSON 会被 CORS 拒绝。
 */
var LG_PRESETS = (function () {
  'use strict';
  var presets = {
    "schemaVersion": 1,
    "source": "linreg-gd-lab / content (t3)",
    "title": "线性回归 · 梯度下降实验台",
    "h1": "一条直线，怎么找到最好的那一条",
    "subtitle": "从残差到梯度，亲手把 (k, b) 一步步挪到谷底。",
    "loss": {
      "convention": "J(k,b) = 1/(2n) · Σ (k·x_i + b − y_i)^2",
      "mse": "MSE = 1/n · Σ (k·x_i + b − y_i)^2",
      "gradient": {
        "dk": "∂J/∂k = 1/n · Σ (k·x_i + b − y_i) · x_i",
        "db": "∂J/∂b = 1/n · Σ (k·x_i + b − y_i)"
      },
      "update": {
        "k": "k ← k − α · ∂J/∂k",
        "b": "b ← b − α · ∂J/∂b"
      },
      "signNote": "src/lib/loss.js 的 residuals 返回 e = y − ŷ；gd.js 内部用 e = ŷ − y = k·x + b − y 算梯度（dk = 1/n · Σ(ŷ − y)·x），两者数值等价、符号相反。COPY.md 按视频写 y − ŷ，并在梯度式里保留负号。",
      "divergenceThreshold": 1000000000000
    },
    "datasets": [
      {
        "id": "clean",
        "name": "干净线性",
        "desc": "40 个点落在 y = 1.5x + 0.5 上（坐标四舍五入到 4 位小数，J 最小值约 1e-10），用来先看清模型本身。",
        "seed": 20240603,
        "n": 40,
        "gen": {
          "k": 1.5,
          "b": 0.5,
          "xRange": [
            -5,
            5
          ],
          "noise": 0,
          "outliers": 0,
          "hetero": 0
        },
        "view": {
          "xRange": [
            -5.5,
            5.5
          ],
          "yRange": [
            -8,
            9
          ],
          "kRange": [
            0,
            3
          ],
          "bRange": [
            -2,
            3
          ]
        }
      },
      {
        "id": "noisy",
        "name": "带噪声",
        "desc": "在真实直线周围加入 σ = 1.2 的正态噪声；最优直线不再精确等于真实参数。",
        "seed": 20240603,
        "n": 40,
        "gen": {
          "k": 1.5,
          "b": 0.5,
          "xRange": [
            -5,
            5
          ],
          "noise": 1.2,
          "outliers": 0,
          "hetero": 0
        },
        "view": {
          "xRange": [
            -5.5,
            5.5
          ],
          "yRange": [
            -12,
            13
          ],
          "kRange": [
            0,
            3
          ],
          "bRange": [
            -3,
            3
          ]
        }
      },
      {
        "id": "outliers",
        "name": "含离群点",
        "desc": "在 σ = 0.8 的噪声上加入 4 个大幅离群点，观察平方损失如何被它们拉偏。",
        "seed": 20240603,
        "n": 40,
        "gen": {
          "k": 1.5,
          "b": 0.5,
          "xRange": [
            -5,
            5
          ],
          "noise": 0.8,
          "outliers": 4,
          "hetero": 0
        },
        "view": {
          "xRange": [
            -5.5,
            5.5
          ],
          "yRange": [
            -16,
            18
          ],
          "kRange": [
            0,
            3
          ],
          "bRange": [
            -4,
            4
          ]
        }
      },
      {
        "id": "heteroscedastic",
        "name": "异方差",
        "desc": "噪声随 x 增大而增大（σ 从 0.25 增至 1.85）：左端紧、右端散。",
        "seed": 20240603,
        "n": 40,
        "gen": {
          "k": 1.5,
          "b": 0.5,
          "xRange": [
            -5,
            5
          ],
          "noise": 0.25,
          "outliers": 0,
          "hetero": 1.6
        },
        "view": {
          "xRange": [
            -5.5,
            5.5
          ],
          "yRange": [
            -12,
            14
          ],
          "kRange": [
            0,
            3
          ],
          "bRange": [
            -3,
            3
          ]
        }
      }
    ],
    "alphaScenarios": [
      {
        "id": "tiny",
        "name": "太小",
        "alpha": 0.002,
        "k0": 0,
        "b0": 0,
        "dataset": "clean",
        "maxSteps": 200,
        "expect": "slow",
        "desc": "每步只挪一点点，同样跑 200 步，离谷底仍比「刚好」远得多。"
      },
      {
        "id": "good",
        "name": "刚好",
        "alpha": 0.1,
        "k0": 0,
        "b0": 0,
        "dataset": "clean",
        "maxSteps": 200,
        "expect": "converge",
        "desc": "步子合适，损失稳定下降，默认 200 步内触发收敛判据（实测第 169 步）。"
      },
      {
        "id": "oscillate",
        "name": "太大（震荡）",
        "alpha": 0.23,
        "k0": 0,
        "b0": 0,
        "dataset": "clean",
        "maxSteps": 200,
        "expect": "oscillate",
        "desc": "每步跨过谷底，参数来回跳，损失每步回升；200 步内未触发发散，继续迭代会越走越远。"
      },
      {
        "id": "explode",
        "name": "过大（发散）",
        "alpha": 0.3,
        "k0": 0,
        "b0": 0,
        "dataset": "clean",
        "maxSteps": 200,
        "expect": "diverge",
        "desc": "每步越跨越大，几十步内损失超过 1e12，触发发散检测。"
      }
    ],
    "steps": [
      {
        "id": "step-1",
        "title": "残差：一条线差在哪",
        "copy": "先不急着找最好的线。随便给一组 (k, b)，每个点的残差就是真实值减预测值：e = y − ŷ。残差有大小也有正负。把它们平方后相加，就得到一个数，表示这条线有多差；数越小，线越贴合。",
        "dataset": "clean",
        "alpha": 0.1,
        "k0": 0,
        "b0": 0,
        "mode": "drag",
        "highlight": "data"
      },
      {
        "id": "step-2",
        "title": "为什么平方",
        "copy": "残差有正有负，直接相加会互相抵消，所以先平方再求和。平方还有个好处：函数光滑、处处可导，求最小值时好处理，也能把较大的偏差放大。实际常用平均平方误差 MSE，除以点数 n 是为了不受样本多少影响；分母的 2 只是为了让求导更简洁。",
        "dataset": "noisy",
        "alpha": 0.1,
        "k0": 0,
        "b0": 0,
        "mode": "drag",
        "highlight": "data"
      },
      {
        "id": "step-3",
        "title": "把损失画成地形",
        "copy": "换个视角：把每一组 (k, b) 当成平面上一个点，把损失 J(k, b) 当成这点的高度，就得到一张碗状曲面，碗底对应最好的直线。固定 b 只看 k，截面是一条抛物线。于是找最好的线，变成在山谷里找最低点。",
        "dataset": "clean",
        "alpha": 0.1,
        "k0": 0,
        "b0": 0,
        "mode": "pause",
        "highlight": "params"
      },
      {
        "id": "step-4",
        "title": "梯度与一步下降",
        "copy": "站在碗上任意一点，偏导数 ∂J/∂k 和 ∂J/∂b 分别告诉你，沿 k 或 b 方向哪边是上坡、坡有多陡。把它们拼成梯度，方向指向最陡的上坡。往下走就取负梯度：k ← k − α·∂J/∂k，b ← b − α·∂J/∂b。离谷底远时步子大，近了自动变小。",
        "dataset": "clean",
        "alpha": 0.1,
        "k0": 0,
        "b0": 0,
        "mode": "play",
        "highlight": "params"
      },
      {
        "id": "step-5",
        "title": "学习率与局部最优",
        "copy": "α 是每步的步长系数。太小走得很慢；太大可能一步跨过谷底、来回震荡，甚至越走越远。线性回归的平方损失是凸的，只有一个最低点，不会卡在局部最优；换成有坑的曲面才可能停在局部最优，那时初值和 α 都会影响结果。",
        "dataset": "clean",
        "alpha": 0.23,
        "k0": 0,
        "b0": 0,
        "mode": "play",
        "highlight": "params"
      }
    ]
  };
  return presets;
})();

if (typeof window !== 'undefined') {
  window.LG_PRESETS = LG_PRESETS;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = LG_PRESETS;
}
