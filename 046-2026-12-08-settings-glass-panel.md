# 设置按钮 · 玻璃层「设置与原理」— 实现契约（2026-12-08）

> 目标：顶栏新增「设置」按钮；点开进入一个新界面（全屏玻璃层），玻璃清晰度可调；
> 界面内含（a）线性回归与梯度下降的原理解释，（b）本演示器在哪些方面运用了这些原理。
> 硬约束：无构建、无第三方依赖、classic script（`file://` 双击可开）、离线可用。
> 本文件是实现与验收的唯一契约；三路并行 agent 都按本文件写代码，**不要修改本文件**。

---

## 0. 范围

**做：**

- 顶栏 `#open-settings` 设置按钮（齿轮 + 文案「设置」）。
- 全屏玻璃层 `#settings-view`：`role="dialog"`，玻璃质感参考 DeepSeek 对话界面（深色、窄内容列、大圆角、柔和分层、低对比边框）。
- 玻璃清晰度滑杆 `#glass-clarity`（0–100）+ 三个预设 `#glass-preset-frosted/standard/clear`，实时改变玻璃层的 `backdrop-filter` 模糊与底色透明度，并记住选择。
- 内容由 `src/ui/settingsContent.js` 提供数据，`src/ui/settings.js` 渲染：三节
  `#settings-sec-linear-regression`、`#settings-sec-gradient-descent`、`#settings-sec-how-this-lab`。
- 键盘/焦点/读屏可用；Esc 关闭；点遮罩关闭；打开时暂停主演示、锁滚动、背景 `inert`。
- `index.html#settings` 直接打开该层（用于截图与分享定位）。

**不做：** 主题切换、浅色主题、账号/云同步、Markdown 解析器、第三方动画库、外部字体/图片。

**文件所有权（并行 agent 不要越界）：**

| 文件 | 归属 | 动作 |
|---|---|---|
| `index.html` | UI agent | 改：按钮 / 覆盖层骨架 / `<script>` 顺序 |
| `src/styles.css` | UI agent | 追加玻璃层样式（不要重排既有规则） |
| `src/ui/settings.js` | UI agent | 新建 |
| `src/app.js` | UI agent | 仅两处小改（见 §6） |
| `src/ui/settingsContent.js` | 内容 agent | 新建 |
| `tests/settings.test.mjs` | 测试 agent | 新建 |
| `tests/static.test.mjs` | 测试 agent | 改：`REQUIRED_IDS` + 脚本顺序断言 |
| 其他文件 | — | 不改（README/docs 由队长收尾） |

---

## 1. DOM 契约（`index.html`）

### 1.1 顶栏按钮

放在 `.meta` 内、`#topbar-status` 之后（最后一项）：

```html
<button id="open-settings" class="settings-trigger" type="button"
        aria-haspopup="dialog" aria-controls="settings-view" aria-expanded="false"
        title="设置与原理">
  <span class="settings-trigger-icon" aria-hidden="true">⚙</span>
  <span>设置</span>
</button>
```

### 1.2 玻璃层（放在 `.app` 闭合之后、`#live-region` 之前）

```html
<div id="settings-view" class="settings-view" hidden>
  <div class="settings-backdrop" data-settings-close aria-hidden="true"></div>
  <section id="settings-shell" class="settings-shell" role="dialog" aria-modal="true"
           aria-labelledby="settings-title" aria-describedby="settings-desc" tabindex="-1">
    <header class="settings-head">
      <div class="settings-head-text">
        <p class="settings-eyebrow" id="settings-eyebrow">Settings · Principles</p>
        <h2 id="settings-title">设置与原理</h2>
        <p id="settings-desc" class="settings-lede">调整玻璃清晰度，并读一读这个实验台背后的线性回归与梯度下降。</p>
      </div>
      <button id="close-settings" class="settings-close" type="button" aria-label="关闭设置">
        <span aria-hidden="true">✕</span>
      </button>
    </header>

    <section class="settings-glass-control" aria-labelledby="glass-clarity-label">
      <div class="settings-control-head">
        <label id="glass-clarity-label" class="settings-control-label" for="glass-clarity">玻璃清晰度</label>
        <output id="glass-clarity-value" class="settings-control-value" for="glass-clarity">64%</output>
      </div>
      <input id="glass-clarity" type="range" min="0" max="100" step="1" value="64"
             aria-valuetext="64%，标准玻璃">
      <div class="settings-presets" role="group" aria-label="清晰度预设">
        <button type="button" class="settings-preset" id="glass-preset-frosted" data-clarity="18" aria-pressed="false">磨砂</button>
        <button type="button" class="settings-preset" id="glass-preset-standard" data-clarity="64" aria-pressed="true">标准</button>
        <button type="button" class="settings-preset" id="glass-preset-clear" data-clarity="100" aria-pressed="false">通透</button>
      </div>
      <p class="settings-note">往左更磨砂：背景更模糊、底色更实；往右更通透：能看见背后的演示。内容区始终保有可读底衬。</p>
    </section>

    <div class="settings-body">
      <nav id="settings-nav" class="settings-nav" aria-label="内容目录"></nav>
      <div id="settings-content" class="settings-content"></div>
    </div>

    <footer class="settings-foot">
      <span>公式口径：J(k,b) = 1/(2n)·Σe²，MSE = 2J；更新式 k ← k − α·∂J/∂k，b ← b − α·∂J/∂b。</span>
    </footer>
  </section>
</div>
```

要点：`#settings-view[hidden]` 默认隐藏；`#settings-shell` 是玻璃表面，清晰度变量加在 `#settings-view` 上；
`#settings-nav` / `#settings-content` 由 JS 填充；`#glass-clarity-value` 文本形如 `64%`。

### 1.3 脚本顺序（测试会按这个数组精确断言）

在 `particlePage.js` 之后、`app.js` 之前插入两个经典脚本：

```html
<script src="src/ui/settingsContent.js"></script>
<script src="src/ui/settings.js"></script>
<script src="src/app.js"></script>
```

静态测试的期望数组变为：

```js
['src/ui/kernel.js','src/ui/presets.js','src/ui/format.js','src/ui/canvas.js',
 'src/ui/nonconvex.js','src/ui/dataView.js','src/ui/paramView.js','src/ui/sliceView.js',
 'src/ui/nonconvexView.js','src/ui/projection.js','src/ui/particleModel.js',
 'src/ui/particlePage.js','src/ui/settingsContent.js','src/ui/settings.js','src/app.js']
```

---

## 2. 内容数据契约（`src/ui/settingsContent.js`）

classic script，IIFE，挂载 `window.LG_SETTINGS_CONTENT`；不碰 DOM、不 `fetch`、无外部 URL。

```js
window.LG_SETTINGS_CONTENT = {
  eyebrow: 'Settings · Principles',     // 顶部小字
  title: '设置与原理',                   // h2
  lede: '……',                           // 一段导语（≤90 字）
  footer: '……',                         // 底部一句话（≤60 字）
  sections: [
    {
      id: 'linear-regression',          // DOM id 固定为 settings-sec-linear-regression
      index: '01',
      title: '线性回归：用一条直线解释数据',
      shortTitle: '线性回归',            // 目录按钮文案（≤6 字）
      summary: '一句话总结（≤60 字）',
      paragraphs: ['……', '……'],         // 1–3 段，每段 60–160 字
      formulas: [                       // 0–4 条
        { expr: 'ŷ = kx + b', note: '模型：每个 x 对应一个预测值。' }
      ],
      points: [                         // 0–10 条；label ≤8 字
        { label: '残差', text: 'e = y − ŷ，正负号表示偏高还是偏低。' }
      ]
    }
    // gradient-descent, how-this-lab 同构
  ]
};
```

固定三节，`id` 依次必须是：

1. `linear-regression` — 线性回归原理（模型、残差、平方损失、为什么平方、凸性/解析解）。
2. `gradient-descent` — 梯度下降原理（地形、梯度方向、更新式、学习率、收敛、与正规方程的关系）。
3. `how-this-lab` — **本演示器在哪些方面运用这些原理**，必须覆盖：
   数据空间的残差平方块；`L(k)` 截面抛物线；参数空间等高线与梯度箭头（橙=∇J 上坡，绿=−α∇J 一步）；
   下降轨迹与迭代读数；四档 α 场景（0.002 太慢 / 0.10 刚好 / 0.23 震荡 / 0.30 发散）；
   五步教学递进；进阶非凸卡（深谷 −1.484、浅谷 1.332，局部≠全局）；
   三维粒子实验（多起点、每步 −η∇J、亮度=步长）；可拖动的直线/起点（手动探索损失地形）。

数值口径必须与项目一致：`J = 1/(2n)·Σe²`、`MSE = 2J`、收敛判据 `‖∇J‖ ≤ 1e-8`、
非凸函数 `f(x)=x⁴/4 − x² + 0.3x`、`β = 0.1`。中文文案，术语与 `content/COPY.md`、`docs/ALGORITHM.md` 一致，
不要出现「准确率」「模型训练」等与线性回归无关的泛化说法。

---

## 3. 行为契约（`src/ui/settings.js`）

classic script，IIFE。加载时**不要求 DOM 存在**（测试会在 vm 里只给 `window` 加载它）：

```js
window.LGUI = window.LGUI || {};
window.LGUI.settings = api;   // 必须挂到 window.LGUI
```

### 3.1 纯函数（测试直接调用）

```js
clarityToVars(c)
// 非有限数 → 按 64；夹到 [0,100]；返回：
// { clarity: 整数, blur: px(1 位小数), tint: 0–1(3 位小数), saturate: (2 位小数) }
// blur     = round1((100 - c) / 100 * 24)       // 0 → 24，100 → 0
// tint     = round3(0.90 - 0.28 * c / 100)      // 0 → 0.9，100 → 0.62
// saturate = round2(1.15 + 0.35 * c / 100)      // 0 → 1.15，100 → 1.5
// 断言样例：clarityToVars(0)   → {clarity:0,  blur:24,   tint:0.9,   saturate:1.15}
//           clarityToVars(64)  → {clarity:64, blur:8.6, tint:0.721, saturate:1.37}
//           clarityToVars(100) → {clarity:100,blur:0,    tint:0.62,  saturate:1.5}
//           clarityToVars(-5)  → clarity 0；clarityToVars(999) → clarity 100；clarityToVars('x') → clarity 64
```

`api` 至少包含：`DEFAULT_CLARITY`（64）、`clarityToVars`、`open()`、`close()`、`isOpen()`、
`getClarity()`、`setClarity(c, opts)`。没有 DOM 时 `open/close/isOpen` 不抛错（返回 false / no-op）。

### 3.2 打开 / 关闭

- 触发：`#open-settings` 点击；`location.hash === '#settings'` 时初始化后自动打开。
- 打开：移除 `hidden` → `aria-expanded="true"` → 记录 `document.activeElement` →
  `.app` 设 `inert` → `body` 加 `settings-open` → 焦点移到 `#close-settings` →
  `document.dispatchEvent(new CustomEvent('lg:modal-change', { detail: { open: true } }))`
  → 向 `#live-region` 写入「已打开「设置与原理」」。
- 关闭：隐藏 → `aria-expanded="false"` → 移除 `inert`/`settings-open` → 焦点还给触发元素 →
  派发 `lg:modal-change` `{open:false}` → 播报「已关闭「设置与原理」」。
- 关闭途径：`#close-settings`、点 `[data-settings-close]`、`Esc`、以及再次点顶栏按钮（切换）。
- 打开时页面滚动锁：`body.settings-open { overflow: hidden; }`。
- 焦点陷阱：`Tab`/`Shift+Tab` 只在 `#settings-shell` 内可见可聚焦元素间循环。
- 若 `#settings-view` 不存在：所有函数安全 no-op。

### 3.3 清晰度

- `setClarity(c)`：夹值、更新 `#glass-clarity` 的 value 与 `aria-valuetext`（`${c}%，${档位}`，
  档位：`<34` 磨砂玻璃 / `<75` 标准玻璃 / 其余 通透玻璃）、`#glass-clarity-value` 文本 `${c}%`、
  同步三个预设的 `aria-pressed` / `.is-on`（与 18/64/100 完全相等才算选中）。
- 在 `#settings-view` 上设置：`--glass-blur: <blur>px`、`--glass-tint: <tint>`、
  `--glass-saturate: <saturate>`、`data-clarity="<c>"`。
- 预设按钮点击 → `setClarity(button.dataset.clarity)`；滑杆 `input` 事件同理。
- 持久化：`localStorage['lg.glassClarity.v1']`（try/catch，读写都不允许抛错）；初始化时读取，
  非法值回落 64。

### 3.4 渲染

- 读取 `window.LG_SETTINGS_CONTENT`；若缺失，在 `#settings-content` 写一句「内容载入失败」并不抛错。
- 用 `textContent` / `createElement` 渲染，**禁止 innerHTML 拼内容**。
- 头部：`#settings-eyebrow`、`#settings-title`、`#settings-desc` 用 content 的 `eyebrow/title/lede`（存在时覆盖）。
- 目录 `#settings-nav`：每个 section 一个
  `<button type="button" class="settings-jump" data-target="settings-sec-<id>"><span>0N</span>短标题</button>`；
  点击 `scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })`，并给被点按钮
  `aria-current="true"` / `.is-on`（其余清除）。
- 内容：每个 section 渲染
  `<article class="settings-section" id="settings-sec-<id>">`，内部依次：
  `header.settings-sec-head`（`span.settings-sec-index` + `h3.settings-sec-title`）、
  `p.settings-summary`、若干 `p.settings-para`、
  `div.settings-formulas > figure.settings-formula`（`code.settings-formula-expr` + `figcaption.settings-formula-note`）、
  `ul.settings-points > li`（`strong.settings-point-label` + `span.settings-point-text`）。
  空数组不渲染对应容器。
- 内容滚动容器是 `.settings-body`（`overflow-y:auto`）；目录在宽屏内粘性定位。不要锁 `#settings-shell` 滚动。

---

## 4. 视觉契约（`src/styles.css` 追加）

设计语言沿用项目 token（`:root` 既有变量），**不要新增外部资源**。整体气质参考 DeepSeek 对话界面：
深色、窄内容列、大圆角、柔和玻璃、低对比 1px 边框、克制强调色；避免霓虹和大面积渐变。

必须满足：

- `#settings-view`：`position: fixed; inset: 0; z-index: 60; display: grid; place-items: center;`
  `padding: clamp(12px, 3vw, 32px);` 隐藏时 `display: none !important`（配合 `[hidden]` 已有全局规则）。
- `.settings-backdrop`：铺满、深色半透明遮罩（≈ `rgba(4, 8, 13, .62)`），可加极轻径向青色/琥珀光晕。
- `.settings-shell`：玻璃表面
  `background: linear-gradient(155deg, rgba(120,145,175,.14), rgba(120,145,175,0) 40%), rgba(12,18,26, var(--glass-tint, .72));`
  `backdrop-filter: blur(var(--glass-blur, 8.6px)) saturate(var(--glass-saturate, 1.37));`（同时写 `-webkit-`）
  `border: 1px solid rgba(255,255,255,.10); border-radius: 26px;`
  `box-shadow: 0 40px 120px -40px rgba(0,0,0,.9), inset 0 1px 0 rgba(255,255,255,.12);`
  `width: min(1020px, 100%); max-height: min(88vh, 900px); display:flex; flex-direction:column; overflow:hidden;`
- 顶栏 `.settings-head`：`padding: 22px 26px 16px;` 标题 22–24px/600；`settings-lede` 13px `var(--text-2)`；
  `#close-settings` 36×36 圆角 10、右上角，hover 有底色，`:focus-visible` 用全局焦点环。
- 清晰度条 `.settings-glass-control`：`margin: 0 26px; padding: 14px 16px;`
  `border-radius: 16px; border: 1px solid rgba(255,255,255,.08); background: rgba(255,255,255,.045);`
  `#glass-clarity` 用 6px 轨 + 16px 圆形滑块（强调色用 `var(--data)` 青色，不用琥珀）；
  预设按钮 `.settings-preset` 为小胶囊，选中 `.is-on` 青色描边 + 10% 填充。
- `.settings-body`：`display: grid; grid-template-columns: 176px minmax(0, 1fr); gap: 24px;`
  `overflow-y: auto; padding: 18px 26px 8px; min-height: 0;`（flex 子项要能收缩）。
- `.settings-nav`：`position: sticky; top: 0; align-self: start; display:flex; flex-direction:column; gap:4px;`
  按钮左对齐、12px，选中态青色左边条/描边。窄屏改为横向滚动胶囊。
- `.settings-content`：`max-width: 760px; margin: 0 auto;` 段落 14px/1.75 `var(--text-2)`，
  小标题 17–18px/600 `var(--text-1)`；章节卡片 `.settings-section`：
  `background: rgba(9, 14, 20, .46); border: 1px solid rgba(255,255,255,.05); border-radius: 18px;`
  `padding: 22px 24px; margin-bottom: 16px;` 保证通透档也有可读底衬。
- 公式块 `.settings-formula`：`border-radius: 12px; border: 1px solid rgba(77,208,225,.20);`
  `background: rgba(77,208,225,.055);` 表达式用 mono 14px `var(--data-bright)`；note 12px `var(--text-3)`。
- 条目 `.settings-points`：去掉默认列表样式；`li` 左侧 3px 青/琥珀竖条或小方点；
  label 用 `var(--text-1)` 600，正文 `var(--text-2)` 13px/1.65。
- `.settings-foot`：`padding: 10px 26px 14px; border-top: 1px solid rgba(255,255,255,.06);`
  `font-size: 10px; color: var(--text-3);` 单行省略/可换行。
- 响应式：`@media (max-width: 900px)` → shell 近全屏（`max-height: calc(100dvh - 24px)`，圆角 20），
  `.settings-body` 单列、nav 横向滚动、content 不再居中留白；`@media (max-width: 640px)` →
  头部/控制条/内容 padding 收窄（20/16/16），标题 20px，清晰度条 margin 0 16px。
- `body.settings-open { overflow: hidden; }`。
- 打开动画：`#settings-view:not([hidden]) .settings-shell { animation: settings-in .18s cubic-bezier(.2,0,0,1) both; }`
  `@keyframes settings-in { from { opacity: 0; transform: translateY(8px) scale(.985); } to { opacity:1; transform:none; } }`；
  `prefers-reduced-motion` 已由全局规则压到 1ms，不用另写。
- 对比度：正文 ≥4.5:1；`--text-3` 只用于说明。不要用纯红/纯绿单独表意。
- 顶栏 `.settings-trigger`：26px 高胶囊，与 `.badge` 同族；图标 `⚙` 12px，
  hover 边框提亮，`aria-expanded="true"` 时可用青色描边。`@media (pointer: coarse)` 下 44px 最小点击区。

---

## 5. 无障碍

- 对话框：`role="dialog" aria-modal="true" aria-labelledby="settings-title" aria-describedby="settings-desc"`。
- 打开时背景 `.app` 加 `inert`；关闭移除。焦点初始在 `#close-settings`，关闭后还给触发按钮。
- `Tab` 焦点陷阱（最多 1 个循环监听，不要重复绑定）。
- `Esc` 关闭且 `preventDefault()`。
- 滑杆有可见 label、`aria-valuetext`；预设 `aria-pressed`；目录按钮 `aria-current`。
- 打开/关闭通过 `#live-region` 播报（`textContent`，不要用 `aria-live` 包裹整个对话框）。
- 所有正文中文，无图标单独表意。

---

## 6. 与主应用的两处集成（`src/app.js`，UI agent）

1. `onGlobalKey(ev)` 函数体第一行加：

```js
if (window.LGUI && window.LGUI.settings && window.LGUI.settings.isOpen()) return;
```

（放在 `if ($('teaching-view').hidden) return;` **之前**，这样三维视图里也生效。）

2. `bindControls()` 末尾加：

```js
document.addEventListener('lg:modal-change', function (ev) {
  if (ev.detail && ev.detail.open) pausePlayback();
});
```

除此以外不要改 `app.js`。

---

## 7. 测试契约（测试 agent）

新建 `tests/settings.test.mjs`，用 `node:test` + `node:assert/strict`，复用 `tests/_helpers.mjs` 的
`ROOT/read/loadClassic`。至少覆盖：

1. `index.html` 含 §1 全部 id，`#open-settings` 有 `aria-haspopup="dialog"` / `aria-controls="settings-view"` /
   `aria-expanded="false"`；`#settings-view` 有 `hidden`；`#settings-shell` 有 `role="dialog"` / `aria-modal="true"` /
   `aria-labelledby="settings-title"`；滑杆 `min=0 max=100 step=1 value=64`。
2. 脚本顺序数组与 §1.3 完全一致；新脚本文件存在、无顶层 import/export、无 `fetch(` / 外部 URL。
3. `settingsContent.js`：`loadClassic(..., 'LG_SETTINGS_CONTENT')` 成功；`sections` 长度 3，id 依次为
   `linear-regression` / `gradient-descent` / `how-this-lab`；每节 `paragraphs.length >= 1`；
   全局文本包含 `J`、`1/(2n)`、`∂J/∂k`、`∂J/∂b`、`−α`、`MSE = 2J`、`‖∇J‖`（或等价写法）；
   `how-this-lab` 的 points 至少 8 条，且文本覆盖：残差平方块、截面、等高线、轨迹、α 场景、局部最优、
   三维粒子、拖动（允许近义表述，用宽松 `includes` 组合断言）。
4. `settings.js`：`loadClassic(..., 'LGUI').settings` 存在；`clarityToVars` 对 0/64/100/越界/非法值
   返回 §3.1 的精确对象（`assert.deepEqual`；注意跨 realm 用 `plain`）；`DEFAULT_CLARITY === 64`；
   无 DOM 时 `open()/close()/isOpen()` 不抛错。
5. `styles.css`：包含 `.settings-view`、`.settings-shell`、`backdrop-filter`、`var(--glass-blur`、
   `body.settings-open`、`body.settings-open { overflow: hidden`（允许空白差异的宽松正则）。
6. 修改 `tests/static.test.mjs`：`REQUIRED_IDS` 追加
   `open-settings, settings-view, settings-shell, close-settings, glass-clarity, glass-clarity-value,
    glass-preset-frosted, glass-preset-standard, glass-preset-clear, settings-nav, settings-content, settings-title, settings-desc`；
   脚本顺序断言改为 §1.3 的数组。

测试要独立可跑；**不要**因为其它 agent 还没写完就降低断言。运行方式：

```powershell
$node = 'C:\Users\ASUS\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
& $node tests/settings.test.mjs
& $node tests/static.test.mjs
```

（`node --test <多个文件>` 在本沙箱会 `spawn EPERM`，必须直接执行测试文件。）

---

## 8. 验收清单

- [ ] 打开 `index.html`，点「设置」：玻璃层出现，背景被压暗且可透见；Esc / 关闭按钮 / 点遮罩都能关。
- [ ] 拖动「玻璃清晰度」：磨砂 ↔ 通透 实时变化，数值与预设同步；刷新后保持。
- [ ] 三节内容完整可读，第三节能逐条对应到页面上的功能。
- [ ] 窄屏 390px：无横向滚动，玻璃层近似全屏，内容可滚动。
- [ ] 打开时主演示暂停；关闭后原快捷键/播放正常。
- [ ] `node tests/settings.test.mjs`、`node tests/static.test.mjs` 全绿；既有 `node tests/*.test.mjs` 不回归。
- [ ] 无控制台报错；无外部网络请求。

---

## 9. 修订 v2（2026-12-09）：界面优化

用户从评审清单里选了 1 / 3 / 4 / 5 / 6 / 7 / 8（未选 2「移动端紧凑清晰度条 + 目录吸顶」）。
本节是对上文契约的增量修订，与上文冲突处以本节为准。

### 9.1 DOM（`index.html`）

- `#glass-clarity-value` 内拆成 `#glass-clarity-pct`（如 `64%`）与 `#glass-clarity-tier`（`磨砂` / `标准` / `通透`）。
- 滑杆包在 `.settings-slider-row` 里：左 `.settings-end`「磨砂」、右 `.settings-end`「通透」，
  `.settings-slider-wrap` 内含 `.settings-ticks`（25 / 50 / 75 三条刻度）。
- 三个预设按钮内各加 `.settings-preset-swatch`（迷你玻璃色块）。
- 预设行末尾加 `#glass-clarity-reset`「恢复默认」，默认档（64）时 `disabled`。
- 底栏 `.settings-foot` 改为快捷键提示：`Esc 关闭`、`1 2 3 跳到对应章节`、`[ ] 调清晰度`。

### 9.2 内容数据（`settingsContent.js`）

- 每节新增 `diagram: { kind, alt, caption, legend? }`，`kind ∈ residuals | bowl | alpha`。
- `how-this-lab` 的每条 point 新增 `target: { point, click?, view? }`：
  `point` 为目标元素 id 或选择器；`click` 为先要点开的元素 id（放大层 / 进阶卡）；
  `view: '3d'` 表示先切到三维视图。渲染时在条目末尾显示「去看 →」。

### 9.3 行为（`settings.js`）

- 新增纯函数 `scrimFor(c) → { clarity, scrim, band }`：
  `scrim = round3(0.46 + 0.24·c/100)`（0 → .46，64 → .614，100 → .70），
  `band = round3(0.30 + 0.44·c/100)`（0 → .30，64 → .582，100 → .74），
  写入 `--glass-scrim`（章节卡 / 清晰度条）与 `--glass-scrim-band`（头部 / 底栏 / 目录）。
- 打开时初始焦点放在 `#settings-shell`（`tabindex="-1"`），不再放在关闭按钮；`Tab` 仍从关闭按钮开始。
- 关闭默认 120ms 淡出（`.settings-view.is-closing`），`close({ instant: true })` 立即隐藏；reduced-motion 直接隐藏。
- 拖动滑杆期间 `#settings-view.is-dragging` 禁用过渡；预设 / 恢复默认 / 快捷键走 180ms 过渡。
- 目录滚动联动：当前章节 = 顶边越过「滚动区 30% 高度线」的最后一节，滚到底取最后一节。
- 面板内快捷键：`1` / `2` / `3` 跳章节，`[` / `]` 清晰度 ±5。
- 「去看」：关闭设置层 → 按 `view` 切视图 → 依次 `click` → 滚动到 `point`、加 `is-pointed`（1.2s）并播报；
  没有打开其它模态时把焦点移到目标（不可聚焦元素临时 `tabindex="-1"`，失焦移除）。
- 公式渲染：Unicode 上下标转 `<sub>` / `<sup>`，`Σ` 包成 `.settings-sum[data-up="n"][data-low="i=1"]`
  （上下限由 CSS 伪元素绘制，`textContent` 保持原式），`code` 带 `role="math"` 与朗读用 `aria-label`。
- 关键词着色：数据 / 残差 → 青，参数 / 梯度 → 琥珀，损失 / 学习率 / 等高线 → 紫（`.settings-kw-*`）。
- 示意图：`createElementNS` 生成内联 SVG（`role="img"` + `aria-label`），高度 ≤ 160px。
- 细噪点：canvas 生成后写入 `--glass-grain`（`data:image/png`，不引用外部资源）。

### 9.4 样式（`styles.css`）

- 面板新增顶部内高光、外发光、四角漏光（`::before`）与噪点（`::after`），二者 `z-index: -1`、`pointer-events: none`。
- 头部 / 底栏 / 目录 / 清晰度条 / 章节卡改用 `rgba(9,14,20,var(--glass-scrim…))` 深色底衬；
  压在玻璃上的小字用 `var(--text-2)` 并加 `text-shadow: 0 1px 2px rgba(0,0,0,.55)`。
- ≤900px 时 `.settings-content` 仍限宽 `720px` 居中（平板保持可读行宽）。
- 新增 `.settings-point-go`、`.is-pointed`（1.2s 描边脉冲，reduced-motion 静态）、`.settings-sum`、
  `.settings-figure`、`.settings-kw-*`、`.settings-figure-legend`。

### 9.5 测试

- `tests/settings.test.mjs`：新增 id、diagram / target 结构、`scrimFor` 精确值、
  通透档对比度解析验证（底衬压在 `#FFB74D` / `#FEF3C7` / `#FFFFFF` 上 ≥ 4.5:1）、新增 CSS 选择器。
- 离线检查允许出现 SVG 命名空间标识符 `http://www.w3.org/2000/svg`（`createElementNS` 需要，不是网络依赖）。
- `tests/settings-smoke.mjs`：41 项，覆盖焦点、淡出、恢复默认、滚动联动、快捷键、900px 行宽、
  四种「去看」定位（数据空间 / 放大层截面 / 三维粒子 / 进阶卡）及 1.2s 后高亮消失。
