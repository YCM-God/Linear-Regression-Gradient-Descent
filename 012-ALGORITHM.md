# 线性回归 + 梯度下降：算法规格与数值内核

> 对应视频：B 站《不至于吧，梯度下降简单得有点离谱了啊！》（BV19f421Q7CL）。
> 本文档描述 `src/lib/` 的实现契约；数值实现与本文档不一致时，以 `src/lib/selftest.mjs` 和代码为准，并应同时修正本文档。
> 本文档只描述数学与数值接口，不包含任何 DOM / Canvas 逻辑。

## 1. 文件与职责

| 文件 | 职责 |
| --- | --- |
| `src/lib/model.js` | 线性模型 `ŷ = k·x + b` 的单点/批量预测 |
| `src/lib/loss.js` | 残差、SSE、MSE、MAE、目标函数 `J`、损失网格与一维截面 |
| `src/lib/gd.js` | 解析梯度、单步更新、带发散/收敛检测的完整运行 |
| `src/lib/datasets.js` | `mulberry32` 种子随机数、四个预设数据集的确定性生成 |
| `src/lib/selftest.mjs` | 不依赖测试框架的 `assert` 自检 |
| `src/lib/package.json` | 仅声明 `"type": "module"`，让 Node 把 `.js` 当 ESM 解析；浏览器忽略它 |

`src/lib/` 内没有任何 DOM、Canvas、`window`、`document` 或第三方依赖；浏览器和 Node 都可以直接 `import`。

## 2. 符号表

| 符号 | 含义 | 本实现中的名称 |
| --- | --- | --- |
| `n` | 样本数 | `points.length` |
| `x_i, y_i` | 第 i 个样本的自变量、真实值 | `point.x`, `point.y` |
| `k` | 斜率（权重） | `k` |
| `b` | 截距（偏置） | `b` |
| `ŷ_i` | 预测值 `k·x_i + b` | `predict(k, b, x_i)` |
| `r_i` | 残差 `y_i − ŷ_i` | `residuals()` 的返回值 |
| `e_i` | 求导用的误差 `ŷ_i − y_i = −r_i` | `gradient()` 内部 |
| `α` | 学习率（步长系数） | `alpha` |
| `J(k, b)` | 梯度下降的目标函数 | `loss(k, b, points)` |
| `∇J` | 梯度 `(∂J/∂k, ∂J/∂b)` | `gradient()` → `{dk, db}` |

> 残差和求导误差只差一个负号。`residuals()` 按视频习惯返回 `y − ŷ`；`gradient()` 内部用 `e = ŷ − y`，因为平方后两者等价，而求导时用 `e` 写起来更直接。

## 3. 模型

一元线性回归假设

\[
\hat y_i = k x_i + b .
\]

代码：

```js
predict(k, b, x)        // → k*x + b
predictAll(k, b, points) // → number[]，与 points 等长同序
```

视频 0:00–3:30 从散点讲到「直线有无数条，选哪条」，模型本身只有 `k、b` 两个自由度。

## 4. 损失函数：从残差到 J

### 4.1 残差

每个点的偏差用残差表示：

\[
r_i = y_i - \hat y_i = y_i - (k x_i + b).
\]

代码 `residuals(k, b, points)` 返回 `r_i` 数组；正数表示真实值高于预测值。

### 4.2 为什么平方

直接把残差相加会正负抵消，所以要先消除符号。视频 3:30–6:00 逐个列出候选：

| 候选 | 代码 | 用途 |
| --- | --- | --- |
| `Σ(y−ŷ)²` | `sumSquaredError()` | 残差平方和 SSE，不随样本数归一 |
| `(1/2)·Σ(y−ŷ)²` | — | 求导时与平方项的 2 抵消 |
| `(1/n)·Σ(y−ŷ)²` | `mse()` | 均方误差 MSE，消除样本数影响 |
| `(1/n)·Σ abs(y−ŷ)` | `mae()` | 平均绝对误差 MAE，抗离群点但不平滑 |
| `1/(2n)·Σ(y−ŷ)²` | `loss()` | 本实现的优化目标 `J` |

平方相对绝对值的优势（视频与弹幕都提到）：处处可导、连续、是凸函数，数学上好处理；同时会放大较大误差，让「拟合得差」在损失上更明显。代价是离群点影响更大，这也是 `outliers` 预设想展示的现象。

### 4.3 目标函数

本实现取

\[
J(k,b) = \frac{1}{2n}\sum_{i=1}^{n}\bigl(k x_i + b - y_i\bigr)^2
       = \frac{1}{2n}\sum_{i=1}^{n} e_i^2 .
\]

三个常数的取舍：

- `1/n`：取平均，损失不随样本数膨胀；MSE 也是同样的归一化。
- `1/2`：求导时 `d(e²)/de = 2e`，与 `1/2` 抵消，梯度式最干净。
- 用 `e = ŷ − y` 而不是 `r = y − ŷ`：平方后完全一样，但梯度里少一个负号。

关系：

\[
J = \frac{\mathrm{SSE}}{2n} = \frac{\mathrm{MSE}}{2}.
\]

**接入注意**：UI 读「损失」时用 `loss()`（即 `J`）；读「MSE」时用 `mse()`。梯度和 `J` 配套，不要拿 `mse()` 的数值去解释 `gradient()` 的系数。

## 5. 偏导数推导

对

\[
J(k,b)=\frac{1}{2n}\sum_{i=1}^{n}(k x_i+b-y_i)^2
\]

分别求偏导。令 `e_i = k x_i + b − y_i`。

### 5.1 对 k

\[
\frac{\partial J}{\partial k}
= \frac{1}{2n}\sum_i 2e_i \cdot \frac{\partial e_i}{\partial k}
= \frac{1}{n}\sum_i e_i x_i .
\]

### 5.2 对 b

\[
\frac{\partial J}{\partial b}
= \frac{1}{2n}\sum_i 2e_i \cdot \frac{\partial e_i}{\partial b}
= \frac{1}{n}\sum_i e_i .
\]

### 5.3 梯度与代码

\[
\nabla J(k,b)=\left(\frac{1}{n}\sum_i e_i x_i,\ \frac{1}{n}\sum_i e_i\right).
\]

`gradient(k, b, points)` 返回 `{dk, db}`，系数就是 `1/n`，**不是** `2/n`。空数据集返回 `{dk: 0, db: 0}`。

矩阵形式（`X` 为 `n×2`，第一列 `x`、第二列 1；`θ=(k,b)ᵀ`）：

\[
\nabla J=\frac{1}{n}X^\top(X\theta-y),\qquad
H=\frac{1}{n}X^\top X=\frac{1}{n}
\begin{bmatrix}\sum x_i^2 & \sum x_i\\ \sum x_i & n\end{bmatrix}.
\]

`H` 是 Hessian，半正定；只要样本的 `x` 不全相同，`H` 就正定，`J` 是严格凸的碗状二次函数。

## 6. 梯度下降更新式

视频 8:50 的更新式：

\[
k \leftarrow k-\alpha\frac{\partial J}{\partial k},\qquad
b \leftarrow b-\alpha\frac{\partial J}{\partial b}.
\]

代入第 5 节：

\[
k_{t+1}=k_t-\frac{\alpha}{n}\sum_i e_i x_i,\qquad
b_{t+1}=b_t-\frac{\alpha}{n}\sum_i e_i .
\]

代码对应：

```js
gradient(k, b, points) // → {dk, db}
step(state, alpha)      // → {k: k - alpha*dk, b: b - alpha*db}
run(points, opts)       // → history 数组
runDetailed(points, opts) // → {history, diverged, converged, reason, steps, final}
```

`step()` 接受三种 `state` 形态：`{k, b, grad: {dk, db}}`、`{k, b, dk, db}`、`{k, b, points}`。`run()` 的 history 条目就是第一种，可以直接回放。

### 6.1 history 条目

`run()` 返回数组，首条为初始状态 `step: 0`，之后每条对应一次迭代：

```js
{
  step,        // 0, 1, 2, ...
  k, b,        // 该步的参数
  loss,        // J(k, b)
  grad: { dk, db },
  diverged,    // 该步是否已发散
  converged    // 该步是否满足收敛条件
}
```

迭代会在以下任一情况停止：

- `loss` 非有限（NaN/±Infinity）或 `> 1e12`：该条 `diverged = true`，`runDetailed().reason` 为 `'non-finite-loss'` 或 `'loss-threshold'`；
- 梯度范数 `≤ gradTolerance`（默认 `1e-8`）：该条 `converged = true`；
- 达到 `steps`（默认 300）。

`run()` 只返回 history；需要整体状态用 `runDetailed()`，或读 history 最后一条的 `diverged`/`converged`。

## 7. 参数空间地形

视频 7:10 把每个候选 `(k,b)` 看成平面上的一点，把 `J(k,b)` 看成高度：

- `J` 是 `(k,b)` 的二次函数，等高线是同心椭圆，曲面是一个开口向上的碗；
- 固定 `b` 得到关于 `k` 的抛物线，固定 `k` 得到关于 `b` 的抛物线；
- 「找最好的直线」等价于「在碗底找最低点」。

代码：

```js
lossSurface(kRange, bRange, points, steps)
// → { ks, bs, values, kRange, bRange, resolution, min, max }

lossSlice(points, { axis, fixed, from, to, steps })
// → { axis, fixed, from, to, values, losses, min, maxLoss }
```

**网格索引约定**：`values[bIndex][kIndex] = J(ks[kIndex], bs[bIndex])`，行对应 `b`，列对应 `k`。`steps` 是每个方向的采样点数（含两端），默认 60；可传 `{k: 80, b: 60}` 分别指定。`min` / `max` 是网格上的极值点 `{k, b, value}`。

对于默认干净数据、`kRange=[0,3]`、`bRange=[-2,3]`、61×61 网格，格点上的最小值为 `k=1.5, b=0.5, J≈6.25e-10`（不是严格 0，原因见第 9 节坐标取整）。

### 7.1 局部最优（视频 12:40）

视频后半段故意构造了一个带「小坑」的非凸函数，说明梯度下降可能停在局部最低点、偏导为 0 就不再前进；UP 置顶评论也澄清：**线性回归 + 平方损失是凸的，本身没有局部最优**，那一段是为其它非凸场景铺垫。

本实现的结论：

- 只要 `x` 不全相同，`H` 正定，`J` 严格凸，唯一的驻点就是全局最小值；
- 若所有 `x` 相同（或 `n=1`），`H` 奇异，存在无穷多组等价解（整条直线在同一个 x 上重合），这不是「局部最优」，而是不可辨识；预设数据都避开了这种情况；
- 学习率 `α` 影响收敛速度与稳定性，**不保证**帮你逃出局部最优；对凸问题它也没有「逃出」的需要。

## 8. 学习率与迭代步数建议

默认数据 `x ∈ [-5, 5]`、`n=40`、`k=1.5`、`b=0.5`。此时

\[
H \approx \begin{bmatrix}8.76 & 0\\ 0 & 1\end{bmatrix},
\quad \lambda_{\max}\approx 8.76,\quad \lambda_{\min}\approx 1 .
\]

二次损失的梯度下降稳定条件：

\[
0<\alpha<\frac{2}{\lambda_{\max}}\approx 0.228.
\]

推荐：

| 场景 | α | 初值 | 实测表现（clean，`gradTolerance=1e-8`） |
| --- | --- | --- | --- |
| 太小 | `0.002` | `k0=0, b0=0` | 300 步后 `b≈0.23` 仍未收敛；只跑 200 步时 `b≈0.32`，一眼能看出「还在半路」 |
| 刚好 | `0.10` | `k0=0, b0=0` | 第 169 步梯度范数降到 `1e-8`，`k→1.5, b→0.50002`，`J≈4.25e-10` |
| 稳定区内的震荡 | `0.20` | `k0=0, b0=0` | 参数路径来回跳（k 方向特征因子约 `-0.75`），但 loss 仍单调下降，约 80 步收敛 |
| 略超稳定上限 | `0.23` | `k0=0, b0=0` | `αλmax≈2.015>2`，k 方向每步过冲并放大；200 步内 loss 从约 `9.98` 一路回升到 `≈3.74e3`，但还没到 `1e12`，属于「震荡且缓慢发散」 |
| 过大（发散） | `0.30` | `k0=0, b0=0` | 约 26 步 `loss>1e12`，`diverged=true` |

`data/presets.json` 的 `alphaScenarios` 为缩短动画用 `maxSteps=200`：`good` 的 169 步仍在 200 内；`oscillate` 取 `0.23`，正是为了满足「损失不降反升」的演示断言。若 UI 想演示「震荡但最终还能收敛」，用 `0.20`；两者不要混为一谈。

以上步数是在默认 `seed=20240603` 的 clean 数据上、`gradTolerance=1e-8` 时实测；换成 noisy/outliers/heteroscedastic 会差几步，但量级一致。`gradTolerance` 若改成更严格的 `1e-10`，`α=0.1` 的收敛步数会从 169 增加到约 212。

默认值（`DEFAULT_GD_OPTIONS`）：`k0=0`、`b0=0`、`alpha=0.1`、`steps=300`、`lossThreshold=1e12`、`gradTolerance=1e-8`。如果 UI 使用对数 α 滑块，建议把 0.002 / 0.1 / 0.2 / 0.23 / 0.3 作为可复现的刻度。

### 8.1 手算示例（默认 clean 数据）

默认 clean 数据的统计量（坐标保留 4 位小数后）：

\[
\sum x_i \approx 6.2\times10^{-15}\approx 0,\quad
\sum x_i^2 \approx 350.4275,\quad
\sum y_i \approx 20.0008,\quad
\sum x_i y_i \approx 525.6412 .
\]

从 `k=0, b=0` 出发：

\[
\frac{\partial J}{\partial k}=-\frac{525.6412}{40}\approx -13.1410,\qquad
\frac{\partial J}{\partial b}=-\frac{20.0008}{40}\approx -0.5000 .
\]

取 `α=0.1` 走一步：

\[
k_1 = 0 - 0.1\times(-13.1410)=1.3141,\qquad
b_1 = 0 - 0.1\times(-0.5000)=0.0500 .
\]

下一步开始，`k` 会因越过最优点而回调，`b` 则继续缓慢上升；这对应参数平面上先水平冲向谷底、再沿长轴慢慢下滑的轨迹。

## 9. 数值稳定性与边界

1. **坐标取整**：`datasets.js` 把每个 `x、y` 四舍五入到 4 位小数。clean 数据因此不会严格落在理想直线上，最大偏差约 `5e-5`，`J` 的最小值约 `6.25e-10`（UI 显示到 4 位小数时为 `0.0000`）。这是有意的可复现性取舍，不是实现误差。
2. **同 seed 复现**：所有噪声来自 `mulberry32(seed)` + Box-Muller，不使用 `Math.random`、时间或环境相关量；同一预设、同一 `seed/n/gen` 一定逐点相同。clean 没有噪声，seed 不影响它的点（但仍可用 seed 参数统一调用）。
3. **空数据集**：`residuals()` 返回 `[]`，`SSE/MSE/MAE/J` 返回 `0`，`gradient()` 返回 `{0,0}`，`runDetailed()` 立即 `converged=true`。这是为了 UI 空态不出现 `NaN`，不表示「空数据有数学意义」。
4. **退化数据**：`n=1` 或所有 `x` 相同，正规方程不可辨识，梯度下降会沿一条平坦方向漂移；预设数据 `n=40`，不会触发。若未来允许用户自定义点，UI 应提示或禁用。
5. **发散判定**：`loss` 非有限（`NaN/±Infinity`）或 `> lossThreshold`（默认 `1e12`）即置 `diverged=true` 并停止。阈值是展示器尺度下的经验值，不是数学定理；若数据量级很大，可通过 `lossThreshold` 覆盖，但不要静默截断。
6. **非有限传播**：内核不做隐式裁剪。若 `α` 过大导致 `k/b` 溢出，下一轮 `loss` 变成 `Infinity/NaN`，会被发散检测捕获；`step()` 会拒绝负 `α`，`run()` 拒绝负 `α` 和非整数步数。
7. **`α=0`**：参数不动，梯度不变，不会误判收敛；通常会在 `steps` 用完后返回未收敛的 history。
8. **损失尺度**：`J` 是平均后的半平方误差，数值通常较小；画等高线时用 `lossSurface` 的 `min/max` 做归一化，或对 `values` 取对数/分层，不要假设 `J∈[0,1]`。
9. **性能**：`lossSurface(..., 60)` 对 40 个点约 14.4 万次乘加，只在数据集/范围变化时算一次；拖动直线时只调用 `predict`/`residuals`。若把 `steps` 提到 200×200，计算量是 16 倍，应在 UI 初始化和 resize 之外缓存。
10. **ESM 兼容**：`src/lib/package.json` 的 `"type": "module"` 解决 Node 把 `.js` 当 CommonJS 的问题；浏览器 `<script type="module">` 不看该文件。不要删除它，否则 `node src/lib/selftest.mjs` 会因 `export` 语法报错。

## 10. 预设数据集规格

四个预设都在 `DATASET_SPECS` 中，字段为 `{id, name, desc, seed, n, gen, view}`。`gen` 是生成参数，`view` 是建议显示范围；`data/presets.json` 应保持同名字段、同值，points 不重复存，现场用 `generateDataset()` 生成。

| id | 名称 | `gen` | 说明 |
| --- | --- | --- | --- |
| `clean` | 干净线性 | `k=1.5, b=0.5, xRange=[-5,5], noise=0, outliers=0, hetero=0` | 40 点落在直线上；J 最小值约 `6e-10` |
| `noisy` | 带噪声 | `noise=1.2` | 正态噪声 σ=1.2；最优解偏离真实参数 |
| `outliers` | 含离群点 | `noise=0.8, outliers=4` | 4 个偏移 +7.5/−6/+9/−7 的离群点 |
| `heteroscedastic` | 异方差 | `noise=0.25, hetero=1.6` | σ(x)=0.25+1.6·(x+5)/10，右端更散 |

所有预设默认 `seed=20240603`、`n=40`、`xRange=[-5,5]`。`generateDataset(id, options)` 可覆盖 `seed/n/k/b/xRange/noise/outliers/hetero`，也接受 `options.gen` 对象；返回值包含 `points: [{x, y}, ...]`（4 位小数）和原样元数据。

默认 seed 下收敛点的参考值（`α=0.1`，`gradTolerance=1e-8`）：

| id | 收敛 `k` | 收敛 `b` | 最终 `J` |
| --- | --- | --- | --- |
| `clean` | 1.500000 | 0.500020 | `4.25e-10` |
| `noisy` | 1.500086 | 0.667102 | `0.8480` |
| `outliers` | 1.416459 | 0.698900 | `3.443` |
| `heteroscedastic` | 1.497831 | 0.646307 | `0.6733` |

## 11. 视频时间点与公式对应

| 时间点 | 视频内容 | 本实现 / 文档 |
| --- | --- | --- |
| 03:30–06:00 | 残差；候选损失 `Σr²`、`1/2Σr²`、`1/nΣr²`、`1/nΣ abs(r)` | `residuals`、`sumSquaredError`、`mse`、`mae`、`loss`（第 4 节） |
| 04:05 | 列出损失候选、取平均消除样本数影响、取 1/2 抵消求导系数 | `J = SSE/(2n)` 的定义与三个常数取舍（4.3 节） |
| 07:10 | 把损失画成 `(k,b)` 平面上的碗状地形，固定一个参数得到抛物线截面 | `lossSurface`、`lossSlice`、Hessian（第 7 节） |
| 08:50 | 负梯度更新式 `k←k−α∂J/∂k`、`b←b−α∂J/∂b` | `gradient`、`step`、`run`（第 5–6 节） |
| 10:00–11:30 | 学习率太小/太大/震荡/发散 | 第 8 节四档 α 实测（含 presets 的 200 步上限） |
| 12:40 | 非凸函数的小坑与局部最优；UP 澄清线性回归是凸的 | 7.1 节：线性回归+平方损失无局部最优；视频那段是延伸 |
| 13:30–14:00 | 梯度下降的通用性与「直接解方程」的对比 | 第 7.1 节：凸问题有闭式解，梯度下降胜在可扩展 |

## 12. 导出签名（给 engineer）

```js
// model.js
predict(k, b, x) -> number
predictAll(k, b, points) -> number[]

// loss.js
residuals(k, b, points) -> number[]            // r_i = y_i - (k*x_i + b)
sumSquaredError(k, b, points) -> number        // SSE
mse(k, b, points) -> number                    // SSE / n
mae(k, b, points) -> number                    // Σ|r| / n
loss(k, b, points) -> number                   // J = SSE / (2n)
lossSurface(kRange, bRange, points, steps=60)
  -> { ks, bs, values, kRange, bRange, resolution, min, max }
lossSlice(points, { axis='k', fixed=0, from, to, steps=81 })
  -> { axis, fixed, from, to, values, losses, min, maxLoss }

// gd.js
DEFAULT_GD_OPTIONS -> { k0, b0, alpha, steps, lossThreshold, gradTolerance }
gradient(k, b, points) -> { dk, db }
step(state, alpha) -> { k, b }
run(points, opts) -> history[]
runDetailed(points, opts) -> { history, diverged, converged, reason, steps, final }

// datasets.js
DEFAULT_SEED -> 20240603
DEFAULT_N -> 40
DATASET_IDS -> ['clean', 'noisy', 'outliers', 'heteroscedastic']
DATASET_SPECS -> [{ id, name, desc, seed, n, gen, view }, ...]
mulberry32(seed) -> () => number
generateDataset(id='clean', options={}) -> { id, name, desc, seed, n, gen, view, points }
generateAllDatasets(options={}) -> { clean, noisy, outliers, heteroscedastic }
```

`points` 统一为 `[{x: number, y: number}, ...]`；`kRange`/`bRange` 可传 `[min, max]` 或 `{min, max}`；`lossSurface` 的 `steps` 可传数字或 `{k, b}`。

## 13. 自检

```bash
node src/lib/selftest.mjs
```

当前输出：16 项全部 `[ok]`，最后一行：

```text
selftest 通过：16 项
```

覆盖内容：

1. `predict` / `predictAll` 手算；
2. 残差、SSE、MSE、MAE、J 的定义关系；
3. 两点数据的解析梯度手算；
4. `step` 三种 state 形态；
5. 5 组随机数据上解析梯度 vs 中心差分，相对误差 `<1e-4`；
6. 小 α 下 loss 单调不增；
7. `α=0.3` 时发散检测触发并停止；
8. `α=0.1` 时干净数据收敛到 `(1.5, 0.5)`；
9. history 字段与首条 `step=0`；
10. 同 seed 逐点复现、坐标 4 位小数；
11. 四个预设的元数据与 seed 对齐；
12. clean 的真实参数、outliers/heteroscedastic 的基本性质；
13. `lossSurface` 的维度、索引顺序、单元格取值；
14. `lossSlice` 的 k/b 两个方向；
15. 空数据集不产生 NaN 且立即收敛；
16. `step` 拒绝负 α、`lossSurface` 拒绝非法区间。

## 14. 接入示例

```js
import { generateDataset } from './lib/datasets.js';
import { loss, lossSurface, lossSlice, mse } from './lib/loss.js';
import { runDetailed } from './lib/gd.js';

const data = generateDataset('noisy', { seed: 20240603 });
const surface = lossSurface(data.view.kRange, data.view.bRange, data.points, 80);
const sliceK = lossSlice(data.points, {
  axis: 'k',
  fixed: 0.5,
  from: data.view.kRange[0],
  to: data.view.kRange[1],
  steps: 120,
});
const result = runDetailed(data.points, { k0: 0, b0: 0, alpha: 0.1, steps: 300 });

console.log(surface.values[0][0], surface.min, sliceK.min);
console.log(result.converged, result.diverged, result.final, mse(1.5, 0.5, data.points), loss(1.5, 0.5, data.points));
```

UI 需要「播放/单步」时直接遍历 `result.history`；需要「手动拖点」时只调用 `predict`/`residuals`，不要每帧重算 `lossSurface`。
