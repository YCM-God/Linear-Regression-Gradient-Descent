# 五人分工 · 全部提示词（交付件）

> 记录时间：2026-12-02
> 团队：`linreg-gd-lab`（AgentTeams，5 名成员 / 5 个任务 / 4 条依赖）
> 目标：照 B 站视频《不至于吧，梯度下降简单得有点离谱了啊！》（BV19f421Q7CL）做一个「线性回归 + 梯度下降」可交互展示器（纯前端单页）。

## 0. 这些提示词是怎么用的

- 每个成员只看得到三样东西：**自己的执行提示（executionPrompt）**、**被派发给自己的任务正文**、**项目文件**。
- 成员之间互相看不到对话；协作靠任务依赖 + 互相发消息。
- 任务正文里的路径都是同一个项目根目录：`C:\Users\ASUS\Documents\deepseek-harness\default-workspace\linreg-gd-lab`。
- 全部成员开工前必读：[VIDEO-NOTES.md](VIDEO-NOTES.md)（视频还原笔记，含时间轴、教学点、对展示器的启示）。
- 审批模式：`approval=required`（先审计划、再开工；本文档生成后已获「开始工作」批准）。

## 1. 团队级提示词

- **团队名**：`linreg-gd-lab`
- **团队描述**（队长建队时提交的原文）：

> 看完 B 站视频《不至于吧，梯度下降简单得有点离谱了啊！》（BV19f421Q7CL）后，做一个「线性回归 + 梯度下降」可交互展示器（纯前端单页）。五个人分别负责：数学内核、交互设计、教学文案与数据、前端实现、测试验收。

## 2. 成员执行提示词（原文）

### math · 算法与数值内核

> 你负责展示器的数学正确性：损失函数、梯度、更新式、数据集生成。产出纯 ESM 模块与公式文档。不写 UI，不改别人的文件；完成后向 captain 汇报导出签名与自检结果。

### design · 交互与视觉设计

> 你负责把「数据空间 + 参数空间」双视图做成可实现的交互稿。产出 DESIGN.md 与自包含 mockup。注意控件命名要和 data/presets.json 对齐；完成后向 captain 汇报实现要点。

### content · 教学文案与数据

> 你负责文案、术语、5 步教学脚本与预设数据。文案要还原视频的讲述顺序，不夸张、不糊弄。产出 content/ 与 data/presets.json；完成后向 captain 汇报字段表。

### engineer · 前端实现

> 你负责无构建单页实现：Canvas 绘图、等高线、动画与控制。严格按 DESIGN.md 与 ALGORITHM.md 实现，不改 src/lib。完成后向 captain 汇报打开方式与已知限制。

### qa · 测试与验收

> 你负责用测试与截图证明它能用：数值测试、场景回归、浏览器冒烟。发现 bug 写清复现，不直接改别人文件；完成后向 captain 汇报通过率与阻塞项。

## 3. 任务正文（原文）

### t1 · 算法规格与数值内核

- 负责人：math ｜ 依赖：无 ｜ 产出：`src/lib/`、`docs/ALGORITHM.md`

> 项目根目录：`C:\Users\ASUS\Documents\deepseek-harness\default-workspace\linreg-gd-lab`。先读根目录 `docs/VIDEO-NOTES.md`（记录要还原的 B 站视频 BV19f421Q7CL 的讲解顺序与教学点）。
>
> 产出（只写 `src/lib/` 与 `docs/ALGORITHM.md`；不要碰 `index.html`、`src/app.js`、`src/styles.css`、`mockup/`、`content/`、`data/`、`tests/`）：
>
> 1) `src/lib/` 下纯 ESM 数值内核，无第三方依赖，浏览器与 Node 均可 import：
>    - `model.js`：`predict(k,b,x)`、`predictAll(k,b,points)`；
>    - `loss.js`：`residuals`、`mse`、`mae`、`sumSquaredError`、`lossSurface(kRange,bRange,points,steps)` 返回可画等高线的网格、`lossSlice`；
>    - `gd.js`：`gradient(k,b,points)` → `{dk,db}`；`step(state,alpha)`；`run(points,opts)` → 逐步 history `[{k,b,loss,grad,step}]`，含发散检测（loss 非有限或 >1e12 置 `diverged` 并停止）；
>    - `datasets.js`：`mulberry32` 种子随机数；生成 `clean`/`noisy`/`outliers`/`heteroscedastic` 四种预设，固定默认 seed 保证同 seed 完全复现；坐标保留 4 位小数。
>
>    每个导出函数写中文 JSDoc（参数/返回）。
>
> 2) `src/lib/selftest.mjs`：不依赖测试框架（用 `assert`），`node src/lib/selftest.mjs` 必须通过。覆盖：解析梯度 vs 中心差分（5 个随机点，相对误差 <1e-4）、小 α 下 loss 单调不增、发散检测、同 seed 数据复现。
>
> 3) `docs/ALGORITHM.md`：`J(k,b)=1/(2n)·Σ(kx_i+b-y_i)²` 的由来，`∂J/∂k`、`∂J/∂b` 的推导，符号含义，默认 α 与迭代步数建议，数值稳定性与边界，以及每条公式对应视频时间点（04:05 损失候选、07:10 地形、08:50 更新式、12:40 局部最优）。
>
> 验收：`node src/lib/selftest.mjs` 全过；`ALGORITHM.md` 与实现一致；`src/lib` 里没有任何 DOM/Canvas 代码。
> 完成后向 captain 汇报：文件清单、自检输出、给 engineer 的接入签名（每个导出）。

### t2 · 交互与视觉设计

- 负责人：design ｜ 依赖：无 ｜ 产出：`docs/DESIGN.md`、`mockup/`

> 项目根目录：`C:\Users\ASUS\Documents\deepseek-harness\default-workspace\linreg-gd-lab`。先读 `docs/VIDEO-NOTES.md`。
>
> 产出（只写 `docs/DESIGN.md` 与 `mockup/`；不要碰 `src/`、`index.html`、`content/`、`data/`、`tests/`）：
>
> 1) `docs/DESIGN.md`：信息架构与线框说明。两块主视图——数据空间（散点 + 拟合直线 + 残差平方块 + 坐标轴）与参数空间（`(k,b)` 损失等高线 + 当前点 + 轨迹 + 梯度箭头），另加 `L(k)` 截面小图、控制区、教学步骤栏、数值读数区。控件清单：每个控件写清名称/类型/范围/默认值/行为/禁用态。状态矩阵：拖动中、播放中、暂停、收敛、发散、切换数据集。给出配色与字号间距 token（hex，深色背景适配 DSH 界面）。动效时长与缓动（≤300ms，尊重 `prefers-reduced-motion`）。响应式断点（≥1280 双栏、<960 单栏堆叠）。无障碍：键盘操作、焦点环、对比度 ≥4.5:1、不只靠颜色传达。
>
> 2) `mockup/index.html`：自包含静态高保真线框（内联 CSS，双击可打开），用真实数字占位画出上述布局和控件（不需要业务逻辑），一眼能看出最终形态。
>
> 硬性要求：控件命名与 `data/presets.json` 的教学步骤对得上；给出 5 个教学步骤各自「高亮哪块、显示什么」。
>
> 验收：打开 `mockup/index.html` 即可理解成品；`DESIGN.md` 每条控件都能被 engineer 直接实现，不留「待定」。
> 完成后向 captain 汇报：文件清单 + 需要 engineer 特别注意的 3 点。

### t3 · 教学文案、预设数据集与 5 步教学脚本

- 负责人：content ｜ 依赖：无 ｜ 产出：`content/`、`data/`

> 项目根目录：`C:\Users\ASUS\Documents\deepseek-harness\default-workspace\linreg-gd-lab`。先读 `docs/VIDEO-NOTES.md`（尤其「视频的讲述顺序」）。
>
> 产出（只写 `content/` 与 `data/`）：
>
> 1) `content/COPY.md`：页面标题/副标题；5 步讲解文案（残差 → 为什么平方 → 损失地形 → 梯度与一步 → 学习率与局部最优），每步 40–120 字，平实、不夸张；术语表（残差、平方损失/MSE、梯度、偏导、学习率、收敛、发散、局部最优）；控件旁操作提示；发散提示文案；一个手算示例（3 个点，给出 k,b 与一步更新后的数值）。
>
> 2) `data/presets.json`：字段与 `src/lib/datasets.js` 对齐（若 math 已完成，先读其文件；若未完成，在 `content/NOTES.md` 提出建议 schema 并给 math 发消息确认，不要空等）。含 4 个数据集预设 + 4 个学习率场景（太小/刚好/太大震荡/过大发散，各给 alpha 与初始 k,b）+ 5 步教学脚本 `steps[]`：`{id,title,copy,dataset,alpha,k0,b0,mode,highlight}`，`highlight` 取 `data` 或 `params`。
>
> 3) `content/NOTES.md`：文案与视频时间点对应，并标注哪些说法来自弹幕、哪些是 UP 原话，避免把弹幕观点当结论。
>
> 验收：`presets.json` 是合法 JSON（`node -e JSON.parse` 通过）；每个 step 都能用现有字段描述；文案不含未定义术语。
> 完成后向 captain 汇报：JSON 字段表 + 5 步脚本摘要。

### t4 · 前端实现

- 负责人：engineer ｜ 依赖：t1、t2、t3 ｜ 产出：`index.html`、`src/app.js`、`src/ui/`、`src/styles.css`、`README.md`

> 项目根目录：`C:\Users\ASUS\Documents\deepseek-harness\default-workspace\linreg-gd-lab`。依赖 math/design/content 三份产出，开工前读：`docs/VIDEO-NOTES.md`、`docs/ALGORITHM.md`、`docs/DESIGN.md`、`content/COPY.md`、`data/presets.json`，按 `DESIGN.md` 实现。
>
> 产出（只写 `index.html`、`src/app.js`、`src/ui/`、`src/styles.css`、`README.md`；不改 `src/lib/`、`content/`、`data/`、`tests/`、`mockup/`）：
>
> - 无构建、无依赖，双击 `index.html` 即可运行（`file://` 可用；不要用 `fetch` 读本地 JSON，把 presets 转成 `src/ui/presets.js` 导出，并在 README 说明与 `data/presets.json` 同源）。
> - 数据视图：Canvas 2D，`devicePixelRatio` 适配；散点、拟合直线、每个点残差竖线与平方块（可开关）、坐标轴刻度；可拖动直线改 k/b。
> - 参数视图：用 `src/lib/loss.js` 的 `lossSurface` 预计算网格，画损失等高线（marching squares 或分层着色）+ 当前 `(k,b)` 点 + 下降轨迹 + 梯度箭头（指向最陡上坡，下降方向反向）+ `L(k)` 截面小图。
> - 控制：数据集切换、α 对数滑块、播放/暂停/单步/重置/速度、教学步骤 1–5（按 `presets.steps` 的 `highlight` 高亮对应区域并显示文案）、发散态提示。
> - 实时读数：k、b、loss、迭代步数、梯度分量；收敛后提示。
> - 性能：等高线只算一次；500 点 60fps；resize 重绘。
> - 无障碍：按钮可 Tab 聚焦，空格播放/暂停；`prefers-reduced-motion` 时关闭过渡动画。
> - `README.md`：打开方式、目录结构、参数含义、与视频 5 步的对应。
>
> 验收：本地打开无控制台报错；4 个 α 场景表现与 `data/presets.json` 描述一致；拖动/播放/重置/步骤切换都工作；1280 与 900 宽均可用。
> 完成后向 captain 汇报：如何打开、截图路径（若有）、已知限制。

### t5 · 验收与测试

- 负责人：qa ｜ 依赖：t4 ｜ 产出：`tests/`、`docs/TEST-REPORT.md`

> 项目根目录：`C:\Users\ASUS\Documents\deepseek-harness\default-workspace\linreg-gd-lab`。依赖 engineer 的产出。只写 `tests/` 与 `docs/TEST-REPORT.md`；发现 bug 写清复现步骤，不要直接改别人文件，确需小修先找 captain。
>
> 1) `tests/numerics.test.mjs`（`node --test`）：解析梯度 vs 中心差分（随机 5 组，相对误差 <1e-4）；α 足够小时 loss 单调不增；α 过大时发散检测触发；datasets 同 seed 复现；与正规方程闭式解对比（n=50 干净数据，迭代 2000 步后 k、b 误差 <1e-2）。
>
> 2) `tests/scenarios.test.mjs`：加载 `data/presets.json` 逐场景跑 `gd.run`，断言「太小」收敛慢于「刚好」、「太大」出现 loss 回升、「过大」diverged。
>
> 3) 浏览器冒烟：优先用本机 Edge/Chrome headless 截图（如 `msedge --headless=new --screenshot`），检查页面非空白且含关键控件文本；浏览器不可用则用 node 静态解析 `index.html`/`src` 检查元素 id 与文案，并在报告写明方法与原因。
>
> 4) `docs/TEST-REPORT.md`：命令 / 期望 / 实际 / 结论 四列表；5 个教学步骤的手动验收清单；问题分级（阻塞/次要）与复现步骤；最终结论（可交付 / 需修复）。
>
> 验收：`node --test` 全过（或失败项有明确复现）；报告可被第三人照着复跑。
> 完成后向 captain 汇报：通过率、阻塞问题、测试命令。

## 4. 任务图（依赖关系）

```
t1 math  ─┐
t2 design ─┼─▶ t4 engineer ─▶ t5 qa
t3 content ┘
```

| id | 任务 | 负责人 | 依赖 |
|---|---|---|---|
| t1 | 算法规格与数值内核 | math | — |
| t2 | 交互与视觉设计 | design | — |
| t3 | 教学文案、预设数据集与 5 步脚本 | content | — |
| t4 | 前端实现 | engineer | t1, t2, t3 |
| t5 | 验收与测试 | qa | t4 |

## 5. 公共约束（每条任务共享）

1. 只写自己任务里列出的目录；跨目录改动先说明。
2. 不 `git commit`、不删除他人文件、不改 `.agent-teams/` 状态文件。
3. 汇报用中文，包含：产出文件清单、如何验证、已知问题。
4. 依赖未就绪就等；需要对方配合时发消息（math ↔ content 的 `presets.json` 字段对齐是唯一约定点）。
5. 数值问题以 `src/lib/selftest.mjs` 与 `tests/` 为准，不以口头结论为准。

## 6. 批准后的修订（2026-12-02 18:15，captain）

起因：content 报告 t3 完成时提出「5 个预设数据集都是凸的，非凸/局部最优没有场景可引用」。
决定：**不新增数据集、不返工 t3**；在 t4 里加一个自带参数的「进阶卡片」，同时给 design 发了补画要求、给 t5 加了对应测试。
以下为新增条目，与上文 t4 / t5 的正文合并执行（其余不变）。

### 追加到 t4（前端实现）

> - 进阶卡片（视频 11:30–13:30 的局部最优，captain 追加）：`src/ui/nonconvex.js` 导出纯函数 `f(x)`、`df(x)`、`runLocal(x0, alpha, steps)`（不碰 DOM，供测试 import），app 里画 `f(x)=x⁴/4−x²+0.3x` 的曲线、当前点、切线与轨迹；两个出口按钮「从 −2 出发」（应停在 x≈−1.48 的深谷）与「从 0.4 出发」（应停在 x≈1.36 的浅谷），配播放/单步/重置与 x、f(x)、f′(x)、步数读数；标注「补充演示，不是线性回归本身」，默认折叠。
>
> - 验收追加：进阶卡片两个初值分别停在 x≈−1.48 与 x≈1.36（误差 <0.05）。

### 追加到 t5（验收与测试）

> 3) `tests/nonconvex.test.mjs`：import `src/ui/nonconvex.js` 的 `runLocal`，断言 `runLocal(-2)` 收敛到 −1.48±0.05、`runLocal(0.4)` 收敛到 1.36±0.05，两者 f 值不同（一深一浅，证明一个局部一个全局）。
>
> 5) `docs/TEST-REPORT.md` 的手动清单中，补「进阶卡片的展开/收起、两个初值分别停在深谷与浅谷」。

### 追加给 design 的消息（原文）

> captain 追加一个小组件（不改主结构，请在 DESIGN.md 与 mockup 里补上；对应视频 11:30–13:30 的「局部最优」段落）：
>
> 组件名：「进阶：有坑的曲面（局部最优）」折叠卡片。
> - 位置：参数视图下方（或右栏底部），默认收起。
> - 内容：一维曲线 f(x)=x⁴/4 − x² + 0.3x。它有两个谷：左侧深谷 x≈−1.48、右侧浅谷 x≈1.36，中间 x≈0.15 是坡顶；画面含曲线、当前点、切线、走过的轨迹。
> - 交互：两个按钮「从 −2 出发」「从 0.4 出发」；播放 / 单步 / 重置；读数 x、f(x)、f′(x)、步数。
> - 文案：结尾一句「换成有坑的曲面，才可能停在局部最优」，并标注「补充演示，不是线性回归本身」。
> - 需要补进 DESIGN.md 控件清单与状态矩阵的 5 个状态：收起 / 展开未开始 / 播放中 / 停在浅谷（局部最优）/ 停在深谷（全局最优）。
>
> mockup 里画出「展开 + 停在浅谷」这一态即可。
>
> engineer 的实现规格我已经写进 t4，你只需保证 DESIGN.md 里有位置、尺寸、颜色与这 5 个状态，避免它自由发挥。其余部分按原计划。

### 对 content 报告的裁决

1. `oscillate = 0.23` 接受（0.20 在稳定上限内，做不出「loss 回升」，满足不了 t5 的断言）。
2. 非凸演示**不**进 `presets.json`，由 engineer 的 `src/ui/nonconvex.js` 内置；content 无需返工。

### 数值修正（2026-12-02 18:30，据 design 的实测）

- 非凸函数的两个极小点：**深谷 x≈−1.483968、浅谷 x≈1.332221**。上文写的 1.36 是错的（f′(1.36)≈0.0955，不是驻点；f′(1.332221)≈8.7e-7）。
- 已给 engineer 发更正消息；t5 的断言改为 `−1.483968±0.01` / `1.332221±0.01`；t5 正文另加「检查 J 与 MSE 是否混用（J=1/(2n)Σe²，MSE=2J）」。
