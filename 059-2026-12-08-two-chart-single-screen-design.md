# 二维教学 · 单屏双图与放大层 — 设计规格（2026-12-08）

> 目标：把二维教学从「长页 + 图右侧控制台」改为**单屏双图**：左数据 / 右参数各占 50%、等高；
> 读数集中到图下；图表默认缩略显示，双击 /「⤢ 放大」进入只保留大图与播放控制的放大层；
> 进阶卡改为控制条按钮打开的模态层；页脚删除（公式与快捷键说明进设置层）。
> 硬约束：无构建、无第三方依赖、classic script（`file://` 双击可开）、离线可用；
> **三维视图与设置玻璃层的视觉 / 行为不变**。
> 本文件是布局、交互与验收契约：§2 是 DOM，§3 是布局，§4 是行为与无障碍，§5 是验收，§6 是实现提示。
>
> 文件所有权：`index.html`、`src/styles.css`、`src/app.js` → UI agent；
> `tests/smoke.mjs`、`tests/static.test.mjs`（新增断言）→ 测试 agent；
> `README.md`、本文件、`src/ui/settingsContent.js`（只给 `how-this-lab` 追加 points）→ 文档 agent。
> 其余文件不改。
>
> **实现状态（2026-12-08 落地后补充）**：本文是设计前的契约草案。最终实现已完成并通过
> `tests/smoke.mjs` 105/105；实现与本文的差异见文末 §7，**以 §7 与当前代码为准**。

---

## 1. 目标与已锁定决策

### 1.1 目标

1. **单屏**：`body.view-2d` 在 ≥1024×768 时顶栏、五步、双图、读数带、控制条一屏放下，页面无纵向 / 横向滚动。
2. **双图 1:1**：`#chart-stage` 两列等宽、等高；数据空间在左、参数空间在右。
3. **缩略图**：两图默认按卡片可用空间绘制（不是另做一张缩略图）；缩略图里仍可拖动直线 / 当前点。
4. **放大层**：双击图表任意位置或点卡片右上角「⤢ 放大」进入；只保留大图 + 播放 / 单步 / 重置 + 关闭 + 一行 `k,b,J`；
   数据空间放大层额外带 `L(k)` 截面。Esc / ✕ 关闭；打开 / 关闭**不重置**主实验。
5. **读数集中**：12 项读数统一到两图下方的 `#readouts.readouts-main`；放大层只用一行 `k,b,J` 摘要，不复制整条读数带。
6. **进阶模态**：进阶卡不再在页面里默认占位，改由控制条「进阶：有坑的曲面」按钮打开模态层。
7. **页脚删除**：源页面不再有页脚；公式与快捷键说明在设置层（以及控制条底部的一行 `p.toolbar-hint`）。
8. **回归**：三维粒子实验、设置玻璃层、数值口径与五步预设全部不变。

### 1.2 已锁定决策（实现时不得改）

| 项 | 决策 | 说明 |
|---|---|---|
| 单屏基线 | ≥1024×768 单屏无滚动 | `<960px` 宽或 `<640px` 高允许纵向滚动并上下堆叠；高度 640–767 的宽屏允许滚动但不堆叠 |
| 双图比例 | 1:1、等高 | `grid-template-columns: minmax(0,1fr) minmax(0,1fr)`；两张卡 `align-items: stretch` |
| 缩略图 | 就是正常图表，只是小 | 不新增缩略图 canvas / 不截图；拖拽、键盘微调照常 |
| 放大入口 | 双击图表或 `#zoom-data` / `#zoom-param` | 双击目标限定 `.chart-wrap`（图表区），不是整个卡片头 |
| 放大层内容 | 大图 + 播放/单步/重置 + 关闭 + 一行 `k,b,J` | 隐藏卡片头、图例、徽章、步进说明；不留页面其它内容 |
| `L(k)` 截面 | 只在数据空间放大层 | 缩略图不显示，参数放大层也没有 |
| 放大实现 | **复用同一块 canvas，不复制** | 卡片加 `.is-zoomed` 后 `position: fixed` 铺到全屏；隐藏另一张卡 |
| 打开 / 关闭 | 不重置、不暂停播放 | 不调用 `applyStep / resetRun / loadDataset / pausePlayback / setHistoryToCurrent` |
| 读数 | 12 项在图下；放大层一行 `k,b,J` | 所有读数都在 `updateReadouts()` 里同步写，禁止另起定时器 |
| 页脚 | 删除 | 删 `#teaching-footer`、`#param-last-step` 及其引用；公式 / 快捷键在设置层 |
| 进阶卡 | 模态层 | 由 `#open-nc` 打开；`#nc-toggle` / Esc / 点遮罩关闭；状态和数值逻辑不变 |
| 三维 / 设置 | 不动视觉与行为 | 只保证不受二维单屏的 `height` / `overflow` 规则影响 |
| 状态类 | `body.view-2d` / `.view-3d` / `.zoom-open` / `.nc-open` | 由 `selectView()` / `openZoom()` / `closeZoom()` / `setNCOpen()` 分别维护；`settings-open` 仍归设置层 |

---

## 2. 现状与新 DOM 契约

### 2.1 现状（重构前，需要清理）

- 旧二维布局是 `.workspace` 两列：图表在左、`#controls` 控制台在右；读数带在页尾，页面整体可滚动。
- 旧页脚 `#teaching-footer` 含公式与快捷键；旧读数 `#param-last-step` 显示「第 N 次迭代 · J 前 → 后」。
- `src/app.js` 目前仍引用 `$('teaching-footer')` 与 `$('param-last-step')`；两者在 `index.html` 已删除，
  会取到 `null` 并在 `updateReadouts()` 内抛错。**必须一并删除这两处引用**（换成 `#readout-dj` / `#readout-dj-note`）。
- `src/styles.css` 仍保留 `.workspace`、`.footer`、旧 `.readouts` 列定义（7+1 列）与 `#data-canvas { aspect-ratio }`；
  这些规则需要替换或删除，但 `.particle-view` 与 `.settings-*` 的样式不许动。
- `tests/smoke.mjs` 仍断言「二维演示按钮位于图右侧」「进阶卡片展开 / 收起」等旧结构，需要按 §5.3 改写。

`index.html` 的新骨架已经落地，实现以它为准；本节把它固定成契约，避免后续再改 id / class。

### 2.2 新 DOM（`index.html` 已存在）

```html
<body class="view-2d">
  <div class="app">
    <header class="topbar">…</header>
    <main id="main">
      <div id="teaching-view" class="teaching-view">
        <section class="steps card">…五步…</section>
        <div id="zoom-backdrop" class="modal-backdrop" hidden></div>
        <section id="chart-stage" class="chart-stage">
          <section id="data-panel" class="chart-card card" data-zoom="data">
            … .card-head.zoom-hide（含 #zoom-data）…
            <div class="chart-wrap"><div class="canvas-box"><canvas id="data-canvas"></canvas></div></div>
            … legend.zoom-hide …
            <section id="slice-panel" class="slice zoom-only">… #slice-canvas …</section>
            <button id="zoom-data-close" class="zoom-close zoom-only">✕</button>
            <div class="zoom-bar zoom-only">
              #zoom-data-play / #zoom-data-step / #zoom-data-reset / #zoom-data-readout
            </div>
          </section>
          <section id="param-panel" class="chart-card card" data-zoom="param">…同上，无 slice…</section>
        </section>
        <section id="readouts" class="readouts readouts-main">…12 项…</section>
        <section id="controls" class="controls card"><div class="toolbar">…</div></section>
      </div>
      <div id="nc-backdrop" class="modal-backdrop" hidden></div>
      <section id="nc-panel" class="nc nc-modal" data-state="collapsed" hidden
               role="dialog" aria-modal="true" aria-labelledby="nc-title">…</section>
      <section id="particle-view" class="particle-view" hidden>…</section>
    </main>
  </div>
  <div id="settings-view" hidden>…设置层，不动…</div>
</body>
```

关键契约：

| 选择器 / 属性 | 角色 | 要求 |
|---|---|---|
| `body.view-2d` / `.view-3d` | 视图状态 | 初始 `view-2d`；切三维时改成 `view-3d`；由 `app.js` 的 `selectView()` 维护 |
| `body.zoom-open` / `.nc-open` | 模态状态 | 放大层 / 进阶模态打开时加；关闭时移除；`body.settings-open` 仍由设置层管理 |
| `#teaching-view` | 二维根 | `hidden` 时表示三维；里面依次是 steps / chart-stage / readouts / controls |
| `#chart-stage` | 双图网格 | 两列 1fr 1fr；`min-height: 0`；两卡等高；`aria-label="二维演示"` |
| `.chart-card.card` | 图卡 | `#data-panel[data-zoom="data"]`、`#param-panel[data-zoom="param"]`；`data-highlight` 沿用；放大态加 `.is-zoomed`，同一时刻只有一张 |
| `.card-head.zoom-hide` | 卡头 / 放大按钮 | 缩略图显示；放大层隐藏；`#zoom-data` / `#zoom-param` 带 `aria-haspopup="dialog"` |
| `.chart-wrap` | 双击目标 | 放大层打开时 `flex: 1; min-height: 0`；双击 / 双 tap 只绑在这里 |
| `.canvas-box` + `#data-canvas` / `#param-canvas` | 画布 | CSS 不设固定宽高；`layoutCanvases()` 按 `.canvas-box` 可用空间算 contain 并写内联 px，`canvas.js#fit` 再按 CSS 尺寸 × dpr 设 backing store；`tabindex="0"`、`role="img"`、`aria-describedby` 保留 |
| `.legend.zoom-hide` | 图例 | 缩略图显示；放大层隐藏 |
| `#slice-panel.slice.zoom-only` | `L(k)` 截面 | `.zoom-only` 默认 `display:none`；只在数据放大层显示 |
| `#zoom-*-close` `.zoom-close.zoom-only` | 关闭按钮 | 放大层显示；初始焦点；点击关闭 |
| `.zoom-bar.zoom-only` | 放大层控制条 | `#zoom-*-play/step/reset` 与主控制条共用处理函数；`#zoom-*-readout` 一行 `k,b,J` |
| `#zoom-backdrop` | 放大遮罩 | 打开时 `hidden=false`；点击可关闭（与 Esc / ✕ 等价）；z 序低于卡片 |
| `#readouts.readouts-main` | 读数带 | 恰好 12 个 `.readout`；`aria-live="off"`；两图下方 |
| `#controls .toolbar` | 控制条 | 页面底部；含播放/单步/重置、数据集、α、4 档场景、速度、开关、`#open-nc`、`#open-particles` |
| `#nc-backdrop` + `#nc-panel.nc-modal` | 进阶模态 | `#open-nc` 打开；`#nc-toggle` 关闭；`role="dialog" aria-modal="true"`；`data-state` / `#nc-body[hidden]` 沿用 |
| `#readout-dj` / `#readout-dj-note` | 本步 `ΔJ` | 替代旧 `#param-last-step`，见 §2.3 |
| `#live-region` | 播报 | 放大 / 关闭、进阶模态开关通过它播报 |

删除项（不得再出现）：`#teaching-footer`、`#param-last-step`、旧 `.footer` 布局。
`#settings-view` 的 DOM、`src/ui/settings.js`、`src/ui/settingsContent.js` 的结构（除 §2.4 的 points 追加）不改。

### 2.3 读数与文案迁移

`#param-last-step` 删除后，`updateReadouts()` 改为写：

| 元素 | iter = 0 | iter > 0 |
|---|---|---|
| `#readout-dj` | `—` | 上一步的 `ΔJ = J_after − J_before`，用 `F.fmtSigned(…, 4)`；负值表示下降 |
| `#readout-dj-note` | `尚未迭代` | `第 N 步 · 下降` / `第 N 步 · 回升` / `第 N 步 · 持平`（`PV.lossDirection`） |
| `#readout-dj.dataset.direction` | `idle` | `down` / `up` / `flat`（给测试与样式用） |

- 迭代数仍是 `state.history.length - 1`；`k`、`b`、`J`、`MSE`、`Σe²`、梯度、下一步 `Δ(k,b)`、`α`、状态 pill 都留在读数带。
- 放大层一行摘要格式固定为 `k=0.000 · b=0.000 · J=9.981`（`F.fmtCoord` / `F.fmtLoss`），每次 `updateReadouts()` 同步；
  不在 rAF 里额外更新 DOM 文本。
- 控制条底部保留 `p.toolbar-hint`（已有公式与快捷键一行）；设置层底部与 `how-this-lab` points 继续提供公式口径。
  **不要**在页面里恢复页脚。

### 2.4 `settingsContent.js` 的内容变更

- 三节结构、id 顺序、已有文案、`paragraphs`、`formulas` 全部不变。
- 仅给 `how-this-lab.points` 末尾追加 2 条：`快捷键与放大`、`公式口径`（见任务要求的字符串）。
  旧 settings 规格写的「points 0–10 条」上限按本轮需求放宽为 0–12；`settings.js` 只遍历数组，不需要改渲染代码。

---

## 3. 布局与高度预算

### 3.1 单屏骨架

只对 `body.view-2d` 且视口 ≥1024×768 生效；三维视图不要套这套 `height` / `overflow`。

```css
@media (min-width: 1024px) and (min-height: 768px) {
  html, body { height: 100%; }
  body.view-2d { overflow: hidden; }
  .app {
    height: 100dvh;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 20px 14px;
  }
  .topbar { flex: 0 0 auto; }
  #main { flex: 1 1 auto; min-height: 0; display: flex; }
  #teaching-view:not([hidden]) {
    flex: 1 1 auto;
    min-height: 0;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto auto;
    gap: 10px;
  }
  #chart-stage {
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 12px;
    align-items: stretch;
  }
  #readouts, #controls { flex: 0 0 auto; }
}
```

- `#teaching-view` 自己的 `.steps` 是 grid 第一行；`#chart-stage` 拿 `1fr`；`#readouts`、`#controls` 各占内容高度。
- 所有参与收缩的容器都要有 `min-height: 0`（`.chart-card`、`.chart-wrap`、`.canvas-box`），否则 canvas 会把页面撑高。
- 不要在单屏模式下给 `#data-canvas` / `#param-canvas` 写固定 `aspect-ratio` 或 `min-height`（旧规则会撑高页面）。

### 3.2 高度预算（1024×768 下限，验收以 §5.2 实测滚动为准）

| 行 | 预算 | 说明 |
|---|---|---|
| 页面上下内边距 | 24–32 | `.app` 的 padding |
| `.topbar` | 60–80 | 标题 20–24px；meta 行保持单行（必要时收紧间距） |
| `.steps` | 100–124 | 五步 rail 44px + 讲解 2 行 |
| `#chart-stage` | 剩余，**硬下限 200** | `1fr`；单屏的最低可用图表区 |
| `#readouts` | 76–108 | ≥1024px 单行 12 项（grid 15 列，`|∇J|` / `下一步 Δ` / 状态 各 span 2）；≤959px 6 列两行 |
| `#controls` | 100–132 | `.toolbar` 可单行或两行 + `p.toolbar-hint` 一行 |
| 行间距 | 4×10 = 40 | `gap` |

固定项合计控制在 ≤520px（含 padding），768 高下 `#chart-stage` 仍有 ≈250px；实现若压不到，优先收紧
`.steps` 讲解（`line-clamp: 2`）与控制条（次要控件换行），不要把 `#chart-stage` 压到 200px 以下。

### 3.3 图表卡片内部

- 卡片：`display: flex; flex-direction: column; min-height: 0; overflow: hidden`。
- `.card-head` 约 36–44px；`.chart-wrap` `flex: 1 1 auto; min-height: 0; padding: 0`；`.canvas-box` `height: 100%`。
- 图例约 22–28px；`#slice-panel` 在缩略图与参数放大层为 `display: none`。
- canvas 的 CSS 尺寸由容器决定；backing store 由 `canvas.js` 按 `getBoundingClientRect() × min(dpr,3)` 设置，
  视图自己在逻辑坐标里做 contain / 留白，不要用 JS 去改 canvas 的 CSS 宽高。
- `#readouts` 替换旧 7+1 列：实际实现 ≥960px 用 `grid-template-columns: repeat(15, minmax(0,1fr))`
  单行放下 12 项（3 个宽格 `grid-column: span 2`）；≤959px 改为 `repeat(6, …)` 两行；≤699px 3 列。

### 3.4 放大层

- 遮罩 `#zoom-backdrop`：`position: fixed; inset: 0; z-index: 55;` 半透明深色 + 轻模糊，`hidden` 时不可见；
  点击遮罩关闭放大层。
- `.chart-card.is-zoomed`：`position: fixed; inset: clamp(8px, 2vw, 24px); z-index: 70;`
  `display: flex; flex-direction: column; min-height: 0;` 保留卡片圆角 / 描边 / 投影；
  另一张卡不被隐藏，而是被遮罩盖住并设 `inert`。
- `.is-zoomed .zoom-hide { display: none !important; }`；`.zoom-only` 默认 `display: none`，
  放大时按元素恢复：`#slice-panel` 用 `display: block`，`.zoom-close` / `.zoom-bar` 用 `grid` / `flex`。
- 放大层内部从上到下：`chart-wrap`（`flex: 1`）→（数据层）`#slice-panel` 固定高 150px 画布 → `.zoom-bar`。
- `.zoom-close` 绝对定位在右上角 38×38；`.zoom-bar` 内播放 / 单步 / 重置左对齐，`#zoom-*-readout` 靠右、等宽字体 12px、单行。
- z 序（实际实现）：`#zoom-backdrop` 55 < `.is-zoomed` 70；`#nc-backdrop` 65 < `#nc-panel` 70；
  `body.zoom-open` 时 `#toast` 提到 80；`#settings-view` 为 60，但 JS 在设置层打开时先关放大层 / 进阶模态，
  不允许两层叠在一起。
- 不加长动画；如加 ≤160ms 的透明 / 位移过渡，必须在过渡结束后再 `scheduleDraw()`（或用 `ResizeObserver`，
  避免画布按旧尺寸绘制）。`prefers-reduced-motion` 下由全局规则压到 1ms。

### 3.5 响应式与滚动

| 条件（二维） | 行为 |
|---|---|
| `min-width: 1024px` 且 `min-height: 768px` | 单屏；`body.view-2d { overflow: hidden }`；两列 1:1 |
| 其它 2D 视口 | `body.view-2d { overflow-x: hidden; overflow-y: auto }`；`.app` 高度自适应；仍两列（除非命中下行） |
| `max-width: 959px` **或** `max-height: 639px` | `#chart-stage` 单列：数据卡在上、参数卡在下；`#readouts` `repeat(auto-fit, minmax(120px, 1fr))`；`.toolbar` 换行 |
| `max-width: 639px` | 沿用既有小屏规则：读数 2 列、卡片头 / 控制条 padding 收窄；放大层近全屏，`.zoom-bar` 可换行 |
| `body.view-3d` | **不**套 `100dvh` / `overflow: hidden`；三维视图保持既有整页滚动与右侧控制台 |
| `#settings-view` | 独立 fixed 层，完全不受本文布局影响 |

- 1024×700（高度在 640–767）这类宽屏：允许纵向滚动，但两图仍左右并排（不堆叠）。
- 960–1023px 宽：按「其它 2D 视口」处理（两列、可滚动），不强制堆叠。

### 3.6 三维与设置不受影响

- `.particle-view` / `#particle-controls` / `.demo-layout` 的视觉与行为不动；`src/particles.css` 不改。
- 读数带在 `#teaching-view` 内，切三维时随 `hidden` 一起隐藏；三维页没有放大按钮。
- 设置层打开时仍暂停主演示、`.app` 设 `inert`、锁滚动；这些规则不要被新的 `body.zoom-open` / `.nc-open` 覆盖。
- 不加任何 `.zoom-*` 到三维视图。

---

## 4. 交互与无障碍

### 4.1 状态模型

```js
state.view = '2d' | '3d';           // body.view-2d / body.view-3d
state.zoom = null | 'data' | 'param'; // body.zoom-open + 对应卡片 .is-zoomed
nc.open = boolean;                  // body.nc-open
// settingsOpen 仍由 LGUI.settings.isOpen() 判断，不新增第二份
```

- **最终实现没有 `syncChrome()` 封装**：`selectView()`、`openZoom()` / `closeZoom()`、`setNCOpen()`
  各自维护 body 类、卡片 `.is-zoomed`、backdrop `hidden`、`aria-expanded` 与 inert 集合；状态仍只有一份。
- 初始化时调用一次；所有打开 / 关闭 / 切视图路径都只改状态再调用 `syncChrome()`，不要在每个 handler 里
  重复 `classList.add` / `remove`。
- 切到三维前若 `state.zoom` 非空，先 `closeZoom()`；三维中不允许打开放大层或进阶模态（按钮不可见）。

### 4.2 缩略图（默认态）

- 两图始终是同一对 canvas 元素；拖拽 / 键盘微调逻辑不变（`DV.*` / `PV.*` 的命中换算都基于
  `getBoundingClientRect()`，缩略图尺寸变小后自动正确）。
- 缩略图内 `#zoom-data` / `#zoom-param` 可见；`#slice-panel`、`.zoom-close`、`.zoom-bar` 隐藏。
- 缩略图拖拽**不得**触发放大（见 §4.4 的抑制窗）。

### 4.3 放大层打开 / 关闭

> 以下伪代码是设计初稿。**最终实现**没有 `syncChrome()`，`openZoom` 也不取消拖动（拖拽后的双击由
> 400ms 抑制窗忽略）；打开 / 关闭后都在 `requestAnimationFrame` 里调用 `layoutCanvases()` 与 `scheduleDraw()`。

```js
function openZoom(kind) {
  if (zoom.open || nc.open) return;           // 与进阶模态互斥
  var card = $(kind + '-panel');
  zoom.lastFocused = document.activeElement;  // 关闭时优先还给卡片内元素，否则还触发按钮
  zoom.open = true; zoom.kind = kind;
  setZoomInert(kind);                         // .topbar / .steps / #readouts / #controls / 另一张卡
  card.classList.add('is-zoomed');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', kind === 'data' ? '数据空间放大演示' : '参数空间放大演示');
  $('zoom-backdrop').hidden = false;
  document.body.classList.add('zoom-open');
  $('zoom-' + kind).setAttribute('aria-expanded', 'true');
  requestAnimationFrame(function () {
    layoutCanvases(); scheduleDraw(); zoomCloseFor(kind).focus();
  });
  announce(kind === 'data' ? '已放大数据空间图' : '已放大参数空间图');
}

function closeZoom() {
  if (!zoom.open) return;
  var kind = zoom.kind, card = $(kind + '-panel'), last = zoom.lastFocused;
  card.classList.remove('is-zoomed');
  card.removeAttribute('role'); card.removeAttribute('aria-modal'); card.removeAttribute('aria-label');
  $('zoom-backdrop').hidden = true;
  document.body.classList.remove('zoom-open');
  $('zoom-' + kind).setAttribute('aria-expanded', 'false');
  clearZoomInert();
  zoom.open = false; zoom.kind = null; zoom.lastFocused = null;
  if (last && card.contains(last)) last.focus(); else $('zoom-' + kind).focus();
  layoutCanvases(); scheduleDraw();
  announce('已退出放大演示');
}
```

- **不重置**：`openZoom / closeZoom` 里不许出现 `applyStep`、`resetRun`、`loadDataset`、`pausePlayback`、
  `setHistoryToCurrent`、`setAlpha`。播放中打开放大层，迭代继续。
- 打开 / 关闭都要 `scheduleDraw()`；canvas 尺寸变化由已有 `ResizeObserver` 再补一次重绘。
- 背景 `inert`：`.topbar`、`#teaching-view > .steps`、`#readouts`、`#controls`、另一张 `.chart-card`；
  被放大的卡片是 `inert` 的祖先内元素，不能整棵禁用；`#zoom-backdrop` 只负责视觉遮罩。
- 滚动锁：`body.zoom-open { overflow: hidden; }`（与 `settings-open` 一样是类驱动）。
- 关闭路径：`#zoom-*-close`、`Esc`、点 `#zoom-backdrop` 遮罩。双击不会关闭放大层。
- 焦点归还：优先还给打开前在卡片内的元素（canvas / 放大按钮），否则还给对应 `#zoom-data` / `#zoom-param`。
- 放大层元素契约：
  - 数据层可见：大图、`#slice-panel`、`.zoom-bar`（播放 / 单步 / 重置 / 一行 `k,b,J`）、`#zoom-data-close`。
  - 参数层可见：大图、`.zoom-bar`、`#zoom-param-close`；**没有** `L(k)`。
  - 均隐藏：卡头、`#zoom-*` 放大按钮、图例、步骤 / 读数带 / 控制条；`#data-desc` / `#param-desc`
    仍保留在 DOM（sr-only，不占视觉空间，可被画布的 `aria-describedby` 引用）。
- 放大层控制：`#zoom-data-play` / `#zoom-param-play` 调 `togglePlay()`；`step` 调 `manualStep()`；`reset` 调 `resetRun()`；
  `syncControls()`（或新增的 `syncZoomControls()`）在每次 `updateReadouts()` 末尾同步：
  `▶ 播放` / `⏸ 暂停`、`aria-pressed`、`disabled`。不要复制一套播放逻辑。
- 一行摘要：`updateReadouts()` 末尾同时写 `#zoom-data-readout` 与 `#zoom-param-readout`：
  `'k=' + F.fmtCoord(k) + ' · b=' + F.fmtCoord(b) + ' · J=' + F.fmtLoss(loss)`；两个都写，隐藏侧无副作用。
- `L(k)` 截面：数据放大层显示时 `sliceView.draw` 会按新尺寸重画；缩略图里 `#slice-panel` 为 `display:none`，
  `getBoundingClientRect()` 为 0，现有绘制函数会安全跳过。

### 4.4 双击 / 双 tap 判定

- **最终实现**用原生 `dblclick`（绑定在两张 canvas 上）作为鼠标入口：pointerdown→up 位移 >6px 视为拖拽，
  拖拽结束 400ms 内忽略 `dblclick`；另提供 `#zoom-*` 按钮、canvas 聚焦时 Enter、全局 `F`。
  未实现「双 tap 计数」；触屏用按钮进入。下面 §4.4 的 tap 常量表是设计初稿，实际以实现为准。

| 常数 | 值 | 含义 |
|---|---|---|
| `TAP_MOVE_PX` | 6 | 一次点击的位移阈值（CSS px）；超过即视为拖动 |
| `TAP_MAX_MS` | 400 | 按下到抬起的上限；超过视为长按，不计数 |
| `DOUBLE_TAP_MS` | 350 | 两次 tap 的最大间隔（落在 300–400ms 区间） |
| `SUPPRESS_MS` | 350 | 拖动结束 / 打开放大层后的双击抑制窗 |

实现步骤：

1. 在 `#chart-stage` 上用 pointerdown / pointermove / pointerup 统一记录：`x, y, t, card`（`closest('.chart-card')`）。
2. pointerup 时若位移 ≤6px 且按下-抬起 ≤400ms，记为一次 tap；否则视为拖动，并置
   `suppressUntil = now + 350`。
3. 同一张卡（`data-zoom` 相同）的第二次 tap 距第一次 ≤350ms 且两次坐标差 ≤6px → `openZoom(kind)`，并清空 tap 记录。
4. `now < suppressUntil` 时忽略所有 tap / dblclick；放大层打开后的 350ms 同样在抑制窗内，避免第二次点击立刻重开。
5. tap 起点若落在 `button, a, input, select, textarea` 或 `.zoom-bar` 内，不计入双击（按钮有自己的 click）。
6. 可选：额外监听 `dblclick` 作为鼠标兼容兜底，但必须走同一 `openZoom` 且 `openZoom` 对已打开状态幂等；
   **测试与文档都以双 tap / CDP 双击为准**。
7. 图表区加 `user-select: none`，避免双击选中文本。

### 4.5 Esc 优先级

`document` 上保持单一 keydown 处理（当前 `onGlobalKey`），顺序固定：

1. 设置层已打开 → 直接 `return`（设置层自己的 Esc 处理负责关闭）。
2. 三维视图（`#teaching-view.hidden`）→ `return`。
3. 拖动中 → `cancelDrag()`（回到按下前的 `(k,b)`）。
4. 放大层打开 → `closeZoom()`，`preventDefault()`，结束。
5. 进阶模态打开 → `setNCOpen(false)`，`preventDefault()`，结束。
6. 其它按键按现有逻辑（空格 / S / R / 1–5 / [ / ] / E / T）。

### 4.6 进阶模态层

- 入口：`#open-nc`（控制条）。面板 `#nc-panel` 初始 `hidden`；`#nc-backdrop` 初始 `hidden`。
- 打开：`#nc-panel.hidden = false`、`#nc-backdrop.hidden = false`、`body.nc-open`、`#open-nc` 的
  `aria-expanded="true"`、`#nc-toggle` 文案「关闭」/`aria-expanded="true"`、`#nc-body.hidden = false`、
  `#nc-panel.dataset.state = 'expanded'`；`.topbar` 与 `#teaching-view` 设 `inert`；焦点移到 `#nc-toggle`；
  暂停主演示与非凸演示；首次打开按原逻辑初始化（`nc.started`）。
- 关闭：反向操作；`body.nc-open` 移除；焦点还给 `#open-nc`；非凸状态保留（下次打开继续）。
- 关闭路径：`#nc-toggle`、Esc、点 `#nc-backdrop`。移除旧的「点整行 `.nc-head` 展开/收起」逻辑。
- 背景 `inert` 后，`#nc-panel` 是 `#teaching-view` 的兄弟，仍可交互；`#readouts` / `#controls` 在 `#teaching-view` 内一并禁用。
- 视觉：复用既有 `.nc-*` 样式；面板 `position: fixed`、居中、`max-width: min(960px, calc(100vw - 32px))`、
  `max-height: min(86vh, 760px)`、内部 `.nc-body` 可滚动；`≥900px` 时图 + 侧栏两列，窄屏单列。
- 面板 `role="dialog" aria-modal="true"`、`aria-labelledby="nc-title"` 保持；`#nc-backdrop` 的 z 序与遮罩风格
  与放大层一致（46 / 47），但不要复用 `#zoom-backdrop`。

### 4.7 页脚删除

- `index.html` 不再有 `#teaching-footer` / `.footer`；`src/app.js` 删除 `$('teaching-footer').hidden = show3D`。
- `#param-last-step` 删除，读数改 `#readout-dj` / `#readout-dj-note`（§2.3）。
- 公式 / 快捷键的落点：控制条底部 `p.toolbar-hint`（已有一行）+ 设置层底部 + `how-this-lab` 新增 points。
- 删除 `src/styles.css` 里 `.footer` / `.footer .fine` / `.keys` 的规则（`kbd` 若无其它使用者可一并删；
  若保留不影响验收，但不能恢复页脚布局）。

### 4.8 无障碍清单

- 放大时：给被放大的卡片加 `role="dialog" aria-modal="true"` 与 `aria-label`（「数据空间放大」/「参数空间放大」），
  关闭时恢复原属性；背景 `inert`；`body.zoom-open` 锁滚动；焦点移到关闭按钮，关闭后归还。
- 进阶模态：`role="dialog" aria-modal="true"`、背景 `inert`、焦点移入并归还、`body.nc-open` 锁滚动。
- 放大层 / 进阶模态的打开与关闭用 `#live-region` 播报一次；读数更新仍 `aria-live="off"`，避免每帧噪音。
- 关闭按钮 36×36；`pointer: coarse` 下放大层按钮最小 44px 高；所有控件保持 `:focus-visible` 焦点环。
- `Esc` 处理必须 `preventDefault()`，避免浏览器退出全屏 / 历史操作。
- `prefers-reduced-motion` 不依赖缩放动画；无动画也不会失去功能。

---

## 5. 可测验收标准

### 5.1 静态 / Node（不需要浏览器）

- `node tests/settings.test.mjs`、`node tests/static.test.mjs` 全绿（本仓库沙箱里直接执行文件，不用 `node --test` 多文件）。
- `tests/static.test.mjs` 的 `REQUIRED_IDS` 追加：
  `chart-stage, zoom-backdrop, zoom-data, zoom-param, zoom-data-close, zoom-data-play, zoom-data-step,
  zoom-data-reset, zoom-data-readout, zoom-param-close, zoom-param-play, zoom-param-step, zoom-param-reset,
  zoom-param-readout, readout-dj, readout-dj-note, nc-backdrop`；
  并断言 `#teaching-footer`、`#param-last-step` 不再存在、`src/app.js` 不再引用这两个 id。
- 断言 `#readouts` 内 `.readout` 恰好 12 个；`#zoom-data`、`#zoom-param` 有 `aria-haspopup="dialog"`；
  `#nc-panel` 有 `role="dialog"`、`aria-modal="true"`、`hidden`；`body` 初始 `class` 含 `view-2d`。
- `settingsContent.js`：三节 id 顺序不变；`how-this-lab.points` 由 10 条增至 12 条，新增两条的 `label` 为
  `快捷键与放大`、`公式口径`；文本覆盖空格 / S / R / 1–5 / E / T / 双击 / Esc 与
  `J(k,b) = 1/(2n)·Σe²`、`MSE = 1/n·Σe² = 2J`；已有 10 条文案与 `formulas` 字符串不变。
- 脚本顺序数组（15 个）不变；无新脚本、无外部依赖。

### 5.2 浏览器冒烟（`tests/smoke.mjs`）

**实际结果（2026-12-08）：105/105 通过**。下表是设计用例，实现后的冒烟把 1280/1440/1920/1024
四档单屏、900/640 例外、dpr=2、放大层 dialog/inert、进阶模态、三维回归等都纳入检查
（部分设计项合并，故表内条数少于实际检查数）。

统一用 `Emulation.setDeviceMetricsOverride` 改视口；每次改完等 ≥2 个 rAF / 120ms 再量。滚动判定用
`document.documentElement.scrollHeight <= innerHeight + 1` 与 `scrollWidth <= innerWidth + 1`。

| # | 用例 | 操作 / 视口 | 断言 |
|---|---|---|---|
| 1 | 单屏无滚动 | 1280×800、1440×900、1920×1080 | 上述两个滚动判定通过；`#controls` 的 `bottom ≤ innerHeight`；`#chart-stage`、`#readouts` 都可见 |
| 2 | 两图 1:1 等高 | 同 #1 | 两卡 `width` 差 ≤1px、`height` 差 ≤1px、`top` 差 ≤1px；两张 canvas 均非空白（沿用像素统计） |
| 3 | 读数 12 项 | 1280×800 | `#readouts .readout` 数量 = 12；初始 `k=0.000`、`b=0.000`、`J=9.981`、`iter=0`、MSE=19.96；单步后 `#readout-iter` 为 1、`#readout-dj` 非空且 `data-direction` 为 `down` |
| 4 | 双击数据图放大 | 1280×800，在数据 canvas 中心做两次 pointerdown/up（间隔 <300ms） | `body.zoom-open`；`#data-panel.is-zoomed`；`#zoom-backdrop` 可见；卡头 / 图例不可见；`#slice-panel` 可见；`#zoom-data-readout` 形如 `k=… · b=… · J=…`；焦点在 `#zoom-data-close` |
| 5 | 放大不重置 | 打开前记录 k、b、J、iter、step | 打开后与关闭后数值不变；`Esc` 关闭后 `body.zoom-open` 移除、焦点回到 `#data-canvas` 或 `#zoom-data` |
| 6 | 播放中打开 | 空格播放 → 双击放大 → 等 600ms | `iter` 继续增大（不暂停、不重置）；关闭后主控制条状态一致 |
| 7 | 参数放大 | 点 `#zoom-param`（或双击参数图） | `#param-panel.is-zoomed`；`#slice-panel` 不可见；`#zoom-param-readout` 有 `k,b,J`；`#zoom-param-close` 点击关闭、焦点回到 `#zoom-param` |
| 8 | 拖拽不误触 | 缩略图数据图拖动直线（位移 >30px） | `k`/`b` 改变、`body.zoom-open` 不存在；紧接着 <350ms 双击**不**打开；等 450ms 后双击能打开 |
| 9 | 窄屏 / 矮屏 | 959×900、1280×600 | `#chart-stage` 单列，参数卡在数据卡下方（`top` 更大）；无横向滚动；允许纵向滚动 |
| 10 | 宽屏矮屏不堆叠 | 1024×700 | 两列仍并排（`top` 接近）；允许纵向滚动；无横向滚动 |
| 11 | 小屏 | 640×800 | 单列、无横向滚动；`#readouts` 为 2 列；放大层能打开且 `.zoom-bar` 可换行 |
| 12 | 进阶模态 | 1280×800，点 `#open-nc` | 面板 / 遮罩可见、`body.nc-open`、`role="dialog"`、主演示暂停；深谷 −1.484 / 浅谷 1.332 数值检查仍通过；`Esc` 关闭、焦点回 `#open-nc`；再次打开后点遮罩关闭 |
| 13 | 三维回归 | 1280×800，点 `#show-particles` | `body.view-3d`、`#teaching-view[hidden]`、`#particle-view` 可见；三维控制台仍在图右侧；无放大按钮；切回二维后 k/b/iter 保留、单屏布局恢复 |
| 14 | 设置回归 | 1280×800，点 `#open-settings` → Esc | 玻璃层打开 / 关闭、`.app` 的 `inert` 恢复、无 console error；设置层打开时二维不滚动 |
| 15 | 离线 / 控制台 | 全流程 | 除 B 站链接外无外部请求、无资源加载失败、无 console error / 未捕获异常 |
| 16 | dpr=2 | 1280×800、deviceScaleFactor=2 | 两张 canvas 的 backing store = CSS 尺寸 ×2；放大后再关闭仍正确（无拉伸 / 模糊） |

### 5.3 需要改写的既有检查（`tests/smoke.mjs`）

- 删除 / 替换「二维演示按钮位于图右侧」（旧布局断言）：改为 #2 的两图 1:1 与 #4/#7 的放大断言。
- 进阶卡片旧检查（点 `#nc-toggle` 展开 / 收起、`#nc-panel.dataset.state` 切换）改为 #12 的模态打开 / 关闭；
  深谷 / 浅谷、步数、f 值的数值断言保留。
- 旧三档宽度（1280 / 900 / 640）的横向滚动检查保留；900 现在 <960 会堆叠，640 会单列；补充纵向滚动语义。
- 键盘检查（空格 / S / R / 1–5 / [ ] / E / T）、α 四档、拖动、dpr=2、离线与控制台检查保留；
  新增 Esc 优先级：#4 放大中按 Esc 只关放大，#12 进阶模态中按 Esc 只关模态。
- 截图更新：`tests/artifacts/smoke-layout-1024x768.png`、`zoom-data-1280.png`、`zoom-param-1280.png`、
  `nc-modal-1280.png`；旧 `smoke-layout-900/640` 保留但预期改为堆叠。

---

## 6. 实现提示

1. **先改布局，再绑交互**：先把 `src/styles.css` 的单屏骨架、读数 12 格、卡片 `min-height: 0` 与
   `#chart-stage` 两列做出来，用浏览器量 `scrollHeight`；再动 `app.js` 的状态机。否则容易在错误的
   初始尺寸上调双击 / 焦点逻辑。
2. **先清死引用**：`app.js` 的 `$('teaching-footer')` 与 `#param-last-step` 必须先删 / 替换，否则页面
   在 `updateReadouts()` 第一帧就抛 `TypeError`，后面所有测试都会「看起来是布局问题」。
3. **canvas 尺寸由 JS 计算 contain**：`layoutCanvases()` 读 `.canvas-box` 可用宽高，按 680×380 /
   560×470 / 680×160 的逻辑比例求 scale，把结果写成 canvas 的内联 `width/height`（px）；
   `canvas.js#fit` 再按 CSS 尺寸 × min(dpr,3) 设置 backing store。窗口 resize、切回二维、打开/关闭
   放大层时都要重排。CSS 不要再给这三张 canvas 设 `aspect-ratio` / `min-height`（会撑破单屏预算）。
   注意：设计初稿写的「canvas 由 CSS 定尺寸、不要 JS 设宽高」已被实际实现取代。
4. **放大不复制 canvas**：同一张卡加 `.is-zoomed` 后用 `position: fixed` 铺满；另一张卡 `display: none`；
   不要 `cloneNode`、不要 `drawImage` 到第二块画布。打开 / 关闭后调用 `scheduleDraw()`，让 `draw()` 按新
   `getBoundingClientRect()` 重绘即可。
5. **读数只写一处**：`updateReadouts()` 里统一写 12 项 + 两个 zoom 摘要 + `readout-dj`；`updateAll()` 已经
   在所有状态变更与播放帧里被调用，不要新增 `setInterval` 或以 rAF 直接改文本。
6. **播放 / 单步 / 重置复用**：`#zoom-*-play/step/reset` 直接绑 `togglePlay / manualStep / resetRun`，
   `syncControls()` 末尾同步放大层按钮的文案与 `aria-pressed`；避免出现两套 `state.status`。
7. **body 类只由 `syncChrome()` 写**：包括 `view-2d` / `view-3d`（初始 `view-2d` 已在 HTML）、
   `zoom-open`、`nc-open`；设置层继续用 `settings-open`。切三维前先关放大层 / 进阶模态。
8. **双击**：按 §4.4 做 pointer 级 tap 计数；先别用原生 `dblclick` 作为唯一入口（命中直线时
   `pointerdown.preventDefault()` 会吞兼容事件）。tap 只从 `.chart-wrap` 起算，按钮 / 输入控件排除。
9. **进阶模态**：保留 `nc` 的数值状态与 `#nc-*` 内部逻辑；只改开 / 关、焦点、`inert`、`body.nc-open`、
   `#nc-panel.hidden` 与遮罩。移除旧的 `.nc-head` 整行点击展开。
10. **删旧样式**：清理 `.workspace`、`.footer`、`.controls` 在旧工作台里的侧栏定位、旧 `.readouts`
    7+1 列；保留 `.particle-view` / `.settings-*` / `.nc-*` 的既有视觉规则。`#param-canvas` 的
    `aria-label` 现在仍写「参数空间三维曲面」，顺手改成「参数空间：损失等高线与下降轨迹」（纯文案修正）。
11. **测试**：只由测试 agent 改 `tests/`；实现者不为了让测试变绿而放宽断言。单屏 / 放大 / 模态的新断言
    以 §5 为准；旧数值断言（J、MSE、α 四档、两谷底）保持原值。
12. **单文件版**：`index.html`、`src/styles.css`、`src/app.js` 改完后运行
    `node tools/build-standalone.mjs` 重新生成 `linreg-gd-lab-standalone.html`（该文件是生成物，不手改）；
    本轮不跑浏览器冒烟，单文件版的浏览器验证由 lead 统一执行。
13. **不要动的文件**：`src/lib/*`、`src/ui/kernel.js`、`src/ui/presets.js`、`data/presets.json`、`content/*`、
    `src/ui/particles.css`、`src/ui/settings.js`、`settingsContent.js` 的三节结构与已有文案。

---

## 附：完成定义（DoD）

- [x] 1280×800 / 1440×900 / 1920×1080：二维单屏无滚动，两图等宽等高，12 项读数与底部控制条可见。
- [x] 双击数据 / 参数图与「⤢ 放大」都能进入对应放大层；数据层含 `L(k)`，参数层没有。
- [x] 放大层只有大图、播放 / 单步 / 重置、关闭、一行 `k,b,J`；Esc / ✕ 关闭，焦点归还。
- [x] 打开 / 关闭放大层不重置 `k,b,J`、迭代与轨迹；播放中打开继续迭代。
- [x] 缩略图拖动正常，拖完不会被误判为双击。
- [x] 进阶卡由按钮打开模态层，Esc / 关闭 / 遮罩可退出，数值行为与原来一致。
- [x] 页脚与 `#param-last-step` 已删除，公式 / 快捷键在设置层与控制条提示里可查。
- [x] <960px 宽或 <640px 高：允许纵向滚动、双图上下堆叠、无横向滚动；三维视图仍可滚动。
- [x] 三维视图与设置玻璃层的视觉 / 行为无回归；无 console error、无外部请求。
- [x] `tests/settings.test.mjs`、`tests/static.test.mjs` 全绿；`tests/smoke.mjs` 已按 §5.3 更新。

---

## 7. 实现落地与差异（2026-12-08）

最终实现文件：`index.html`（骨架）、`src/styles.css`（单屏 / 放大 / 模态样式）、
`src/app.js`（`layoutCanvases`、zoom 状态、12 项读数、进阶模态）、
`tests/smoke.mjs`（105 项）、`tests/static.test.mjs`（REQUIRED_IDS 扩充）、
`src/ui/settingsContent.js`（`how-this-lab` +2 points）、`README.md`、本文件。

| 主题 | 设计初稿 | 实际落地 |
|---|---|---|
| canvas 尺寸 | CSS 定尺寸，不建议 JS 改宽高 | JS 按 `.canvas-box` 算 contain，写内联 px；CSS 只负责容器 |
| 状态同步 | 单一 `syncChrome()` | `selectView` / `openZoom` / `closeZoom` / `setNCOpen` 各自维护 |
| 双击入口 | pointer 级双 tap 计数 + 抑制窗 | 原生 `dblclick`（canvas 上）+ 6px / 400ms 拖拽抑制；另有按钮、canvas Enter、全局 F |
| 遮罩 | 只做视觉，不承担关闭 | 点击遮罩关闭放大层 |
| z 序 | 44 / 45 / 46 / 47 / 55 / 60 | `#zoom-backdrop` 55 < 卡 70；`#nc-backdrop` 65 < 模态 70；toast 80；settings 60 |
| 1024 读数 | 6×2 两行 | 单行 15 列（`|∇J|` / 下一步 Δ / 状态 span 2） |
| 960–1023 宽 | 两列可滚动 | 仍走单屏（宽度 >959 且高度 >639 时），未专门压测 |
| 放大层焦点归还 | canvas / 触发按钮二选一 | 优先卡片内最后焦点，否则触发按钮 |
| 双 tap | 设计有，最终未实现 | 触屏通过「⤢ 放大」按钮进入 |

验证（2026-12-08，Edge headless + Node）：

- `tests/smoke.mjs`：**105/105** 通过；截图 `tests/artifacts/smoke-layout-1280.png`（1280×800）、
  `smoke-layout-1024.png`、`smoke-layout-900/640.png`、`smoke-zoom-data-1280.png`。
- `tests/settings-smoke.mjs`：**24/24**（`index.html` 与重新生成的单文件版各跑一次）。
- `node tests/*.test.mjs`：全部通过（static 8、settings 11、numerics 8、scenarios 6、parity 6、
  projection 5、particle-model 7、nonconvex 5）。
- `python tests/check-screenshots.py`：**9/9**。
- `node tools/build-standalone.mjs`：生成 `linreg-gd-lab-standalone.html`（296081 B，约 289 KB；
  内联 CSS 2 个、经典脚本 15 个）。
