# 教学文案与数据说明 · NOTES.md

> 任务：t3（content）。对应视频 BV19f421Q7CL《不至于吧，梯度下降简单得有点离谱了啊！》（有趣的理工男，13:58）。
> 口径来源：`docs/VIDEO-NOTES.md`（视频无官方字幕，靠抽帧 + 板书 + 弹幕/置顶评论还原，时间点允许 ±10 秒误差）。
> 本文件记录：交付清单、`presets.json` 字段表、文案与视频时间点/来源的对应、字数自检、α 标定与实测、风险项。

## 0. 交付清单

| 文件 | 内容 |
|---|---|
| `content/COPY.md` | 标题/副标题、5 步讲解、术语表、控件提示、状态提示、手算示例、数据集与 α 场景说明 |
| `data/presets.json` | 4 个数据集预设、4 个 α 场景、5 步教学脚本（字段见第 1 节） |
| `content/NOTES.md` | 本文件：来源标注、字段约定、标定记录 |

## 1. `data/presets.json` 字段表

### 顶层

| 字段 | 类型 | 说明 |
|---|---|---|
| `schemaVersion` | number | 当前为 `1`；字段增删时递增。 |
| `title` / `h1` / `subtitle` | string | 页面标题（浏览器标签）、主标题、副标题；与 `COPY.md` 第 1 节同文。 |
| `loss` | object | 损失与梯度口径：`convention`（J 公式）、`mse`、`gradient.dk/db`、`update.k/b`、`signNote`（符号约定）、`divergenceThreshold`（`1e12`）。 |
| `datasets[]` | array | 4 个数据集预设，见下表。 |
| `alphaScenarios[]` | array | 4 个学习率场景，见下表。 |
| `steps[]` | array | 5 步教学脚本，见下表。 |

### `datasets[]`（与 `src/lib/datasets.js` 的 `DATASET_SPECS` 同名字段）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | `"clean" \| "noisy" \| "outliers" \| "heteroscedastic"` | 与 `DATASET_IDS`、`generateDataset(id)` 一致。 |
| `name` / `desc` | string | UI 显示名与一句教学说明（见 `COPY.md` 第 7 节）。 |
| `seed` | number | 固定 `20240603`，同 seed 可复现。 |
| `n` | number | 点数 `40`。 |
| `gen` | object | 生成参数 `{k,b,xRange,noise,outliers,hetero}`；x 为 `[-5,5]` 含两端的等距网格。 |
| `view` | object | 展示范围 `{xRange,yRange,kRange,bRange}`。 |

> `points` 不进 JSON：由 `generateDataset(id, {...gen, seed, n}).points` 现场生成，避免与 `src/lib` 漂移。数据坐标形态为 `[{x, y}, ...]`，保留 4 位小数。

### `alphaScenarios[]`

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | `"tiny" \| "good" \| "oscillate" \| "explode"` | 与 design 约定的枚举一致。 |
| `name` / `desc` | string | 按钮名与说明。 |
| `alpha` | number | 学习率，见第 5 节实测。 |
| `k0` / `b0` | number | 初始参数，四档统一 `0 / 0`，方便横向比较。 |
| `dataset` | string | 固定 `"clean"`，保证场景可复现。 |
| `maxSteps` | number | 建议上限 `200`（比 `gd.DEFAULT_GD_OPTIONS.steps = 300` 短，便于四档对比；good 在第 169 步收敛，200 内够用）。 |
| `expect` | `"slow" \| "converge" \| "oscillate" \| "diverge"` | 给测试/UI 的预期标签。 |

### `steps[]`

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | `"step-1" … "step-5"` | 与 design 约定一致。 |
| `title` | string | 步骤栏标题。 |
| `copy` | string | 正文，与 `COPY.md` 第 2 节逐字相同，40–120 字（见第 4 节）。 |
| `dataset` | dataset id | 该步套用的数据集：1 clean、2 noisy、3 clean、4 clean、5 clean。 |
| `alpha` | number | 该步套用的学习率：前四步 `0.12`，第 5 步 `0.23`。 |
| `k0` / `b0` | number | 该步初始点，统一 `0 / 0`（从山腰出发）。 |
| `mode` | `"drag" \| "play" \| "pause"` | 进入该步后的操作态：1/2 可拖动、3 暂停观察、4/5 自动播放。 |
| `highlight` | `"data" \| "params"` | 高亮区域：1/2 数据空间，3/4/5 参数空间。 |

> 第 5 步的 α 取「太大（震荡）」档（0.23），让「来回跨过谷底、损失不降反升」肉眼可见；局部最优那层意思靠文案说明（线性回归本身是凸的）。

## 2. 文案 ↔ 视频时间点对照

来源标记：**[UP]** = 视频里的黑板板书与讲解（`VIDEO-NOTES.md` 还原）；**[弹幕]** = 观众弹幕/热评；**[置顶]** = UP 置顶评论；**[本团队]** = 为展示器补充、非视频原话。

| 页面文案 | 视频时间 | 来源 | 说明 |
|---|---|---|---|
| 标题 / 副标题 | — | [本团队] | 不照搬视频的弹幕式标题，改成中性的教学标题。 |
| 第 1 步 · 残差 | 0:00–4:05 | [UP] | 温度→销量、面积→价格散点；先画弯曲的过拟合线再画直线 `y = kx + b`；「直线有无数条，选哪条」；残差 `y − ŷ`。 |
| 第 2 步 · 为什么平方 | 4:05–6:00 | [UP] + [弹幕] | 板书逐个列出 `Σ(y−ŷ)²`、`1/2·Σ`、`1/10·Σ`、`1/n·Σ = MSE`、`MAE`；「平方可导、连续、好处理」是 UP 的理由；「放大差异」UP 与弹幕都提到。 |
| 第 3 步 · 损失地形 | 6:00–7:30 | [UP] | 把 `(k,b)` 当平面点、损失当高度，得到碗状曲面；固定一个参数得到抛物线截面；找线 = 找谷底。 |
| 第 4 步 · 梯度与一步 | 7:30–10:30 | [UP] | 偏导 `∂L/∂k`、`∂L/∂b` 表示上坡方向与陡度；梯度指向最陡上坡；取负梯度更新；导数大→步子大、接近谷底自动减速。 |
| 第 5 步 · 学习率 | 10:00–11:30 | [UP] | α 太小走太慢、太大跨过谷底震荡甚至发散。10:00–10:30 与第 4 步时间段有重叠，按内容归入 α 更顺。 |
| 第 5 步 · 局部最优 | 11:30–13:30 | [UP] + [置顶] | UP 用带「小坑」的函数演示停在局部最低点、梯度为 0；**置顶评论澄清：线性回归 + 平方损失是凸的，本身没有局部最优**，那段是为后续非凸问题铺垫。页面把澄清写成正文，不制造「线性回归会卡局部最优」的误解。 |
| （未写入正文）牛顿迭代 / 直接解方程 | 13:30–14:00 | [弹幕] | 观众补充的联想与替代解法，不是视频主线，不写成结论。 |

## 3. 哪些说法来自弹幕、哪些不是

- **写成页面结论的**：UP 板书与讲解（残差、平方候选、1/2 与 1/n 的用途、碗状地形、偏导与梯度、负梯度更新、α 太小/太大、局部最优例子）+ UP 置顶评论的凸性澄清。
- **只在注脚/不采用**：
  - 「学习率是防止你停在局部最优」——弹幕说法。**未采用**：α 主要影响收敛速度与稳定性；线性回归的平方损失是凸的，不存在需要「逃出」的局部最优。
  - 「导数值 ≈ 步长」——弹幕的简化总结。页面按 UP 的表述写：导数大 → 步子大，接近谷底自动变小，不把它说成恒等式。
  - 「像牛顿迭代」「直接解方程求零点也行」——弹幕补充，未写入主文案，避免把观众联想当成课程内容。
  - 「为什么平方：放大差异」——UP 与弹幕都提到，写成「也能把较大的偏差放大」，不作为唯一理由。
- **本团队补充**：四组数据集（尤其「异方差」不在视频里）、控件操作提示、状态提示、手算示例、术语表的补充词条。手算示例的 3 个点是独立小数据，不是页面数据集。

## 4. 字数自检（5 步正文）

统计方式：去掉空白字符后的字符数。命令（Node 路径为本机 DSH 运行时）：

```powershell
node -e "const s=[...]; for (const t of s) console.log(t.replace(/\s/g,'').length)"
```

| 步骤 | 字数 | 要求 |
|---|---|---|
| 第 1 步 | 87 | 40–120 ✅ |
| 第 2 步 | 110 | 40–120 ✅ |
| 第 3 步 | 95 | 40–120 ✅ |
| 第 4 步 | 113 | 40–120 ✅ |
| 第 5 步 | 100 | 40–120 ✅ |

`data/presets.json` 的 `steps[].copy` 与 `COPY.md` 第 2 节逐字一致；改文案时两处同改。

## 5. 数据集与 α 标定（已用 `src/lib` 实测）

数据几何：`x` 为 `[-5, 5]` 上含两端的 40 点等距网格，`E[x] ≈ 0`、`E[x²] = 350.4274/40 = 8.7607`，Hessian ≈ `diag(8.7607, 1)`，`λmax = 8.7607`，稳定上限 `α < 2/λmax ≈ 0.2283`。

实测环境：`src/lib/gd.js`、`loss.js`（2026-12-02，`gd.run(clean, {k0:0, b0:0, alpha, steps:200})`）：

| 场景 | α | 实际步数 | 结果 | 数值 |
|---|---|---|---|---|
| tiny 太小 | 0.002 | 200 | 未收敛 | 终值 `J ≈ 0.0645`，`k ≈ 1.4563`、`b ≈ 0.1650`，仍离谷底明显 |
| good 刚好 | 0.10 | 169 | `converged = true` | 终值 `J ≈ 4.25e-10`（数据保留 4 位小数造成的数值地板），在默认 200 步内停住 |
| oscillate 太大 | 0.23 | 200 | 未收敛、未发散 | `J` 从 9.98 一路升到 `≈ 3740.8`，200/200 步都在回升；`k` 在谷底两侧来回跳 |
| explode 过大 | 0.30 | 26 | `diverged = true`（loss > 1e12） | 第 26 步 `J ≈ 1.006e12` |

标定备注：

1. **good 保持 math 建议的 0.10**。用 `datasets.js` 实际生成的 clean 数据跑，第 169 步即满足 `gradTolerance = 1e-8` 并置 `converged`（math 已把默认值从 1e-10 调到 1e-8；若用 1e-10，约需 212 步）。场景上限取 200 步仍够用；UI 若用 `DEFAULT_GD_OPTIONS.alpha = 0.1` 作为默认值，与「刚好」档一致。
2. **oscillate：0.20 → 0.23**。math 建议 0.20，但 0.20 < `2/λmax ≈ 0.2283`，损失单调下降（实测仅因浮点出现 1 次可以忽略的极小回升），无法满足 t5「太大出现 loss 回升」的场景断言。0.23 略高于稳定上限（`αλmax ≈ 2.015`），损失每步约涨 3%，200 步内仍不触发发散（终值约 3740），正好落在「震荡但没立刻炸」的区间；再大（0.30）就是发散档。

手算示例独立于上述数据，用 3 个点 `(1,2)`、`(2,3)`、`(3,5)`、`α = 0.1`，经 `loss/gradient/step` 实测：

- `J(0,0) = 38/6 ≈ 6.3333`
- 梯度 `dk = −23/3 ≈ −7.6667`、`db = −10/3 ≈ −3.3333`
- 一步后 `k = 23/30 ≈ 0.7667`、`b = 1/3 ≈ 0.3333`，`J ≈ 1.2826`
- 最优解参考 `k = 1.5`、`b = 0.3333`，`J = 1/36 ≈ 0.0278`

符号约定：`src/lib/loss.js` 的 `residuals` 返回 `y − ŷ`（与视频一致），`src/lib/gd.js` 内部用 `e = ŷ − y` 算梯度，所以 `∂J/∂k = −(1/n)Σ(y−ŷ)x` 与实现的 `dk = (1/n)Σ(ŷ−y)x` 数值相同、符号相反。`COPY.md` 按视频写 `e = y − ŷ` 并保留负号，`presets.json` 的 `loss.signNote` 已注明，engineer 显示残差时以 `loss.residuals` 为准即可。

## 6. 与 `src/lib/datasets.js` 的对齐（math 已确认，2026-12-02）

- 导出：`DEFAULT_SEED = 20240603`、`DATASET_IDS = ['clean','noisy','outliers','heteroscedastic']`、`DATASET_SPECS`、`mulberry32(seed)`、`generateDataset(id, options)`、`generateAllDatasets(options)`。
- `DATASET_SPECS` 的字段与本 JSON 的 `datasets[]` 同名：`id/name/desc/seed/n/gen/view`；不设 `kind`（`id` 即类型）。本 JSON 的 `datasets[]` 是**从 `DATASET_SPECS` 逐字复制**的（名称、描述、seed、n、gen、view 全部一致），math 再改规格时需重新同步。
- `generateDataset` 返回 `points: [{x, y}, ...]`，坐标保留 4 位小数；`options` 可覆盖 `seed/n/k/b/xRange/noise/outliers/hetero`，也接受 `options.gen` 合并。
- 生成参数（math 最终版）：四组统一 `k=1.5`、`b=0.5`、`xRange=[-5,5]`、`seed=20240603`、`n=40`；noisy `noise=1.2`；outliers `noise=0.8, outliers=4`（偏移 +7.5/−6/+9/−7）；heteroscedastic `noise=0.25, hetero=1.6`。
- view（与 `DATASET_SPECS` 一致）：clean `y[-8,9]`、noisy `y[-12,13]`、outliers `y[-16,18]`、heteroscedastic `y[-12,14]`；四组 `x[-5.5,5.5]`、`k[0,3]`，`b` 依次 `[-2,3]`、`[-3,3]`、`[-4,4]`、`[-3,3]`。
- 生成器内部：`mulberry32` + Box-Muller 正态噪声；`x` 为等距网格、无 jitter。JSON 不存 `points`，由 `generateDataset` 现场生成，保证同源。

## 7. 风险与待确认

- **非凸演示**：`VIDEO-NOTES.md` 提到可选的「非凸损失面 / 放到坑里」模式，design 的 mockup 可能保留；但 `presets.json` 的 4 个数据集都是凸的，5 步脚本也没有非凸数据集可引用。若 engineer 实现该模式，需要单独的场景参数（例如 `dataset: "nonconvex"` + 坑的位置），不在本任务范围内，建议 captain 决定是否加。
- **异方差方向已确认**：`generateDataset` 的 σ(x) = noise + hetero·(x − xmin)/(xmax − xmin)，即 x 越大噪声越大（左端 σ=0.25、右端 σ=1.85）。`COPY.md` 与 `presets.json` 已按这个方向写。
- **α 标定依赖数据几何**：若 `datasets.js` 之后改动 `xRange` 或 `n`，第 5 节的四档数值需要重跑（尤其是 0.23 与 0.2283 的边界）。
- **数据集名称/desc 的同源**：`presets.json` 的 `datasets[]` 逐字复制自 `DATASET_SPECS`；若 math 之后修改描述或 view，`presets.json` 会与 `datasets.js` 漂移，需要重跑同步（本次生成脚本从 `DATASET_SPECS` 直接读取）。engineer 显示数据集信息时以 `datasets.js` 为准即可，`presets.json` 只作离线复制。
