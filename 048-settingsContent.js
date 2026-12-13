/**
 * 「设置与原理」内容数据（浏览器经典脚本版）。
 *
 * 数据结构见 docs/superpowers/specs/2026-12-08-settings-glass-panel.md §2：
 * { eyebrow, title, lede, footer, sections[3] }，三节 id 依次为
 * linear-regression / gradient-descent / how-this-lab。
 *
 * 口径与 content/COPY.md、docs/ALGORITHM.md、README.md §4 保持一致：
 * J = 1/(2n)·Σe²，MSE = 2J，收敛判据 ‖∇J‖ ≤ 1e-8。
 * 本文件只提供纯数据，不碰 DOM、不发请求、无外部资源。
 */
var LG_SETTINGS_CONTENT = (function () {
  'use strict';

  return {
    eyebrow: 'Settings · Principles',
    title: '设置与原理',
    lede: '这里的每一张图、每一个读数都能对回一条公式：从残差到损失，再从梯度走一步。',
    footer: '口径：J = 1/(2n)·Σe²，MSE = 2J；更新时沿负梯度走一步。',

    sections: [
      {
        id: 'linear-regression',
        index: '01',
        title: '线性回归：用一条直线解释数据',
        shortTitle: '线性回归',
        summary: '一组 (k, b) 决定一条直线，平方损失 J 衡量它离数据有多远。',
        diagram: {
          kind: 'residuals',
          alt: '示意图：一条拟合直线穿过散点，每个点到直线的竖线是残差，残差上的方块面积等于残差的平方。',
          caption: '残差 e = y − ŷ：竖线是每个点的偏差，方块面积是 e²。',
        },
        paragraphs: [
          '一元线性回归假设 ŷ = kx + b：k 是斜率，x 每增加 1，预测值就增加 k；b 是截距，即 x = 0 时的预测值。给定一组 (k, b) 就确定一条直线，每个样本的残差是真实值减预测值，e = y − ŷ。残差为正说明这条线预测偏低，为负说明预测偏高；残差有正有负，不能直接相加。',
          '残差正负会互相抵消，所以先平方再求和。平方还能放大较大的偏差，让离群点的影响更明显；平方函数光滑、处处可导，求最小值时好处理。本演示器取 J = 1/(2n)·Σe²：除以 n 是按样本数取平均，除以 2 是为了在求导时与平方项的系数 2 抵消。MSE = 2J，两者只差一个系数。',
          '对 (k, b) 来说，J 是一个开口向上的二次函数，形状像碗：只要样本的 x 不全相同，它就严格凸，只有一个最低点，不存在局部最优。也正因为凸，存在闭式解，即正规方程，可以直接解出最优参数；本演示器重点演示迭代过程，让你亲眼看梯度下降怎样一步步走近同一个谷底。'
        ],
        formulas: [
          { expr: 'ŷ = kx + b', note: '模型：一组 (k, b) 确定一条直线。' },
          { expr: 'e = y − ŷ', note: '残差：正数表示预测偏低，负数表示偏高。' },
          { expr: 'J = 1/(2n)·Σe²', note: '平方损失：平均后的半平方误差。' }
        ],
        points: [
          { label: '残差', text: 'e = y − ŷ；正负号表示直线预测偏低还是偏高。' },
          { label: '平方', text: '消除正负抵消，放大较大偏差，也便于求导。' },
          { label: 'MSE', text: 'MSE = 2J，是平均平方误差，读数区与 J 分开显示。' },
          { label: '凸性', text: '只有唯一的全局最低点，因此存在闭式的正规方程解。' }
        ]
      },
      {
        id: 'gradient-descent',
        index: '02',
        title: '梯度下降：沿着最陡的下坡走',
        shortTitle: '梯度下降',
        summary: '把 J 看成 (k, b) 平面上的地形，沿负梯度一步步走向谷底。',
        diagram: {
          kind: 'bowl',
          alt: '示意图：参数平面上的一圈圈等高线，当前点处橙色箭头指向上坡，绿色箭头指向下坡，中心是最低点。',
          caption: '橙色 ∇J 指向最陡上坡，绿色 −α∇J 是这一步实际走的方向。',
        },
        paragraphs: [
          '换一个视角：把每一组 (k, b) 看成参数平面上的一个点，把损失 J(k, b) 看成该点的高度，就得到一张开口向上的碗状地形。等高线是一圈套一圈的同心椭圆，越靠里损失越小；碗底对应使损失最小的那条直线。于是「找最好的直线」变成了「在山谷里找最低点」。固定 b 只看 k，截面是一条抛物线。',
          '站在碗上任意一点，∂J/∂k 和 ∂J/∂b 分别告诉你沿 k、b 方向哪边是上坡、坡度有多陡。把它们拼成梯度 ∇J，它指向损失上升最快的方向；想下山就取反方向，于是有 k ← k − α·∂J/∂k、b ← b − α·∂J/∂b。离谷底远时梯度大、步子大；靠近谷底梯度趋近 0，步子自动变小。',
          'α 是每步乘在梯度前的步长系数。α 太小，每步只挪一点点，收敛很慢；α 太大，可能一步跨过谷底，参数来回震荡；再大就会让损失越迭代越大，直到发散。本演示器用 ‖∇J‖ ≤ 1e-8 判断收敛。与正规方程的一次性求解相比，梯度下降是迭代逼近；对本页这个凸损失，它同样会走向唯一的谷底。'
        ],
        formulas: [
          { expr: '∇J = (∂J/∂k, ∂J/∂b)', note: '梯度：指向损失上升最快的方向。' },
          { expr: '∂J/∂k = 1/n·Σeᵢxᵢ，∂J/∂b = 1/n·Σeᵢ', note: '其中 eᵢ = ŷᵢ − yᵢ，与残差 e 差一个负号。' },
          { expr: 'k ← k − α·∂J/∂k，b ← b − α·∂J/∂b', note: '沿负梯度走一步，α 决定步子大小。' }
        ],
        points: [
          { label: '地形', text: 'J(k, b) 是碗状曲面，等高线越靠里损失越小。' },
          { label: '梯度', text: '∇J 指向最陡上坡；下降时走 −α∇J，与箭头方向相反。' },
          { label: '学习率', text: 'α 太小收敛慢；太大震荡，甚至发散。' },
          { label: '收敛', text: '梯度范数 ‖∇J‖ ≤ 1e-8 时停止；凸损失只有一个谷底。' }
        ]
      },
      {
        id: 'how-this-lab',
        index: '03',
        title: '本演示器如何运用这些原理',
        shortTitle: '本演示器',
        summary: '从数据空间的残差到参数空间的梯度，每个功能都能对回一条公式。',
        diagram: {
          kind: 'alpha',
          alt: '示意图：斜率 k 随迭代步数变化的三条曲线，分别对应学习率 0.002、0.10 和 0.23，虚线是最优斜率。',
          caption: '同一组数据只改 α：太小走得慢，刚好很快贴上谷底，太大会来回跨过谷底并越晃越大。',
          legend: [
            { cls: 'settings-legend-tiny', text: 'α = 0.002 太小' },
            { cls: 'settings-legend-good', text: 'α = 0.10 刚好' },
            { cls: 'settings-legend-big', text: 'α = 0.23 太大' },
          ],
        },
        paragraphs: [
          '打开这一层，你其实正站在这些公式前面：数据空间用残差与平方块摊开损失的定义，参数空间用等高线与箭头摊开梯度与更新；两边的读数不是装饰，而是同一个 J(k, b) 的不同侧面。下面逐条说明每个功能对应哪条原理，读的时候可以回到页面上对照。',
          '需要强调：本演示器的主实验是线性回归，损失是凸的，只有一个谷底，所以梯度下降不会卡在局部最优；非凸卡是刻意加入的对照，用来说明「梯度为 0 不等于全局最低」。可拖动的直线与起点让你绕过迭代，手动探索同一张损失地形，直观感受参数怎样影响损失。'
        ],
        formulas: [
          { expr: 'J(k, b) = 1/(2n)·Σe²', note: '读数区的 J、截面高度与等高线都用它。' },
          { expr: 'k ← k − α·∂J/∂k，b ← b − α·∂J/∂b', note: '绿色箭头与粒子每一步都按它更新。' }
        ],
        points: [
          { label: '残差平方块', text: '每个点的误差画成方块，面积 = e²；所有方块之和就是 Σe²，对回 J 的分子。', target: { point: 'data-panel' } },
          { label: 'L(k) 截面', text: '固定当前 b 只看 k，曲线是抛物线；当前点切线的斜率就是 ∂J/∂k。', target: { click: ['zoom-data'], point: 'slice-panel' } },
          { label: '等高线', text: '参数平面上 J 相同的点连成椭圆，越靠里损失越小，中心就是最低点。', target: { point: 'param-panel' } },
          { label: '两个箭头', text: '橙色 ∇J 上坡箭头与绿色 −α∇J 一步箭头，方向正好相反。', target: { point: 'param-panel' } },
          { label: '下降轨迹', text: '每步的 (k, b) 连成轨迹，迭代读数同步累加，能直接数出走了几步。', target: { point: 'param-panel' } },
          { label: '四档 α', text: '四档共用同一组干净数据，只改步长：0.002 太慢、0.10 刚好、0.23 震荡、0.30 发散。', target: { point: '.tool-presets' } },
          { label: '五步教学', text: '残差、为什么平方、地形、一步更新、学习率，五步依次补上一个概念。', target: { point: 'step-rail' } },
          { label: '非凸卡片', text: 'f(x) = x⁴/4 − x² + 0.3x，β = 0.1；深谷 x ≈ −1.484、浅谷 x ≈ 1.332，局部最优不等于全局最优。', target: { click: ['open-nc'], point: 'nc-panel' } },
          { label: '三维粒子', text: '多个起点同时出发，每步走 −η∇J，亮度对应该步的步长，能看出各起点的快慢。', target: { view: '3d', point: 'particle-canvas' } },
          { label: '拖动探索', text: '拖动直线改 k 与 b，或拖动参数点换起点，手动把损失地形走一遍。', target: { point: 'data-canvas' } },
          { label: '快捷键与放大', text: '空格播放 / 暂停，S 单步，R 重置，1–5 切步，E / T 开关；双击图表或点「⤢ 放大」进入放大层，Esc 或 ✕ 退出。', target: { point: 'zoom-data' } },
          { label: '公式口径', text: 'J(k,b) = 1/(2n)·Σe²，MSE = 1/n·Σe² = 2J；两者只差系数 2，读数区始终分开显示。', target: { point: 'readouts' } }
        ]
      }
    ]
  };
})();

if (typeof window !== 'undefined') {
  window.LG_SETTINGS_CONTENT = LG_SETTINGS_CONTENT;
}
