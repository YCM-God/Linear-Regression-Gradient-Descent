# 测试与验收报告：线性回归 · 梯度下降实验台

- 报告版本：2026-12-02（t5 首次验收）
- 被测对象：`index.html`、`src/app.js`、`src/ui/`、`src/styles.css`（依赖 `src/lib/`、`data/presets.json`、`content/`）
- 测试负责人：qa（t5）
- 结论：**可交付**。自动化断言 99 项全部通过（33 个 `node --test` 用例 + 16 项内核自测 + 44 项浏览器冒烟 + 6 张截图检查），**无阻塞问题**；有 3 条次要问题/流程建议，不影响本次交付。

---

## 1. 结论摘要

| 套件 | 命令 | 用例数 | 通过 | 失败 | 结论 |
| --- | --- | --- | --- | --- | --- |
| Node 单元/集成测试 | `node --test` | 33 | 33 | 0 | 通过 |
| 数值内核自测（t1 自带） | `node src/lib/selftest.mjs` | 16 | 16 | 0 | 通过 |
| 浏览器冒烟（headless Edge + CDP） | `node tests/smoke.mjs` | 44 | 44 | 0 | 通过 |
| 截图非空白检查（Pillow） | `python tests/check-screenshots.py` | 6 | 6 | 0 | 通过 |

- 阻塞问题：**0**
- 次要问题：3 条（见 §12：步骤 HUD 不标记自定义状态、缺 220ms 逐帧补间、kernel.js 双源维护无生成脚本）
- 覆盖的 t5 契约：数值正确性 5 项、场景回归 4 档 α、双源一致性（captain 追加）、页面主路径/离线（captain 追加）、步骤套用矩阵（captain 追加）、浏览器冒烟、5 步教学 + 进阶卡手动清单。

---

## 2. 测试环境

| 项 | 值 |
| --- | --- |
| 操作系统 | Windows（中文，NT 10） |
| Node.js | v24.21.0（`C:\Users\ASUS\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`，**未加入 PATH**） |
| 浏览器 | Microsoft Edge 158.0.4370.45（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`） |
| Python（仅截图检查） | 环境自带，含 Pillow；`C:\Users\ASUS\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe` |
| 项目目录 | `C:\Users\ASUS\Documents\deepseek-harness\default-workspace\linreg-gd-lab` |
| 依赖 | 无 npm 依赖、无构建步骤；页面以 `file://` 直接打开 |

浏览器冒烟方法：**headless Edge + Chrome DevTools Protocol**（Node 22+ 内置 `fetch`/`WebSocket`，无 puppeteer）。脚本真实加载 `file://.../index.html`，用 CDP 派发真实 DOM 点击与键盘事件，读取 DOM 文本与画布像素，`Page.captureScreenshot` 截图；不是静态解析 HTML。静态解析另由 `tests/static.test.mjs` 覆盖。

---

## 3. 测试资产（本任务新增，仅写 `tests/` 与本文档）

| 文件 | 作用 |
| --- | --- |
| `tests/numerics.test.mjs` | 解析梯度 vs 中心差分、α 小单调、α 大发散、同 seed 复现、正规方程对比、J/MSE 口径、`step()` 与 `run()` 一致性 |
| `tests/scenarios.test.mjs` | 读 `data/presets.json`，跑四档 α 场景与五步教学预设 |
| `tests/nonconvex.test.mjs` | `src/ui/nonconvex.js` 的 `runLocal`：深谷 −1.484 / 浅谷 1.332、f 值一深一浅、1.36 不是驻点 |
| `tests/parity.test.mjs` | **双源一致性**：`src/lib/*` 与 `src/ui/kernel.js` 的文本层 + 数值层严格比对 |
| `tests/static.test.mjs` | HTML id/文案/脚本顺序/离线依赖、`presets.js` 与 `presets.json` 一致、J/MSE 不混用 |
| `tests/smoke.mjs` | headless Edge 冒烟（44 项），生成 `tests/artifacts/smoke-result.json` 与 6 张截图 |
| `tests/check-screenshots.py` | 用 Pillow 检查截图非空白（尺寸、唯一颜色数、非背景占比） |
| `tests/_helpers.mjs` | 共用：读文件、在 vm 里加载浏览器经典脚本、跨 realm JSON 归一化 |
| `tests/artifacts/` | 冒烟结果 JSON + 6 张截图（证据，可复跑重建） |

> `node --test` 只收集 `*.test.mjs`；`smoke.mjs`、`_helpers.mjs`、`check-screenshots.py` 不会被 `node --test` 误当作用例。

---

## 4. 命令 / 期望 / 实际 / 结论

| 命令（在项目根目录执行） | 期望 | 实际 | 结论 |
| --- | --- | --- | --- |
| `node --test` | 33 个用例全过，exit 0 | `tests 33 / pass 33 / fail 0`，约 0.13s，exit 0 | 通过 |
| `node --test tests/numerics.test.mjs` | 8 个用例全过 | `tests 8 / pass 8 / fail 0` | 通过 |
| `node --test tests/scenarios.test.mjs` | 6 个用例全过 | `tests 6 / pass 6 / fail 0` | 通过 |
| `node --test tests/nonconvex.test.mjs` | 5 个用例全过 | `tests 5 / pass 5 / fail 0` | 通过 |
| `node --test tests/parity.test.mjs` | 6 个用例全过（不一致即阻塞） | `tests 6 / pass 6 / fail 0`，文本与数值均逐字/严格相等 | 通过 |
| `node --test tests/static.test.mjs` | 8 个用例全过 | `tests 8 / pass 8 / fail 0` | 通过 |
| `node src/lib/selftest.mjs` | 16 项内核自测全过 | `selftest 通过：16 项`，exit 0 | 通过 |
| `node tests/smoke.mjs` | 44 项冒烟全过，生成截图与 JSON | `冒烟结果：44/44 通过，失败 0。`，exit 0；`requests` 12 条全部 `file://`，`errors` 为空 | 通过 |
| `python tests/check-screenshots.py` | 6 张截图均非空白 | `截图检查：6/6 通过`（唯一颜色 1.9 万–2.2 万，非背景占比 99.9%–100%） | 通过 |

复跑用的完整命令（Windows PowerShell，Node 未在 PATH 时）：

```powershell
$node = 'C:\Users\ASUS\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
$py   = 'C:\Users\ASUS\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe'
Set-Location C:\Users\ASUS\Documents\deepseek-harness\default-workspace\linreg-gd-lab

& $node --test                    # 期望 exit 0，33 pass
& $node src/lib/selftest.mjs      # 期望 exit 0，16 项
& $node tests/smoke.mjs           # 期望 exit 0，44/44；重建 tests/artifacts
& $py   tests/check-screenshots.py  # 期望 exit 0，6/6
```

`smoke.mjs` 需要：Edge/Chrome 存在于脚本内置候选路径（或改 `EDGE_CANDIDATES`）、Node ≥ 22（内置 `WebSocket`）、端口 9412 空闲（可用 `LG_SMOKE_PORT` 覆盖）。浏览器不可用时 `node --test` 仍可全绿，只是少了冒烟证据。

---

## 5. 数值正确性明细（`tests/numerics.test.mjs`）

| 检查 | 期望 | 实际 | 结论 |
| --- | --- | --- | --- |
| 解析梯度 vs 中心差分（5 组随机数据，h=1e-5） | 相对误差 < 1e-4 | ∂J/∂k 最大相对误差 1.24e-11；∂J/∂b 9.36e-11 | 通过 |
| 梯度符号约定 | ∂J/∂k = −(1/n)Σr·x（`residuals`=y−ŷ，`gradient` 用 ŷ−y） | 与手算逐项差 < 1e-12 | 通过 |
| α 足够小（clean，α=0.002，200 步） | loss 单调不增 | 200 步无任何回升（容差 1e-12） | 通过 |
| α 过大（clean，α=0.30） | 触发发散检测并停止 | 第 26 步 `diverged=true`、`reason='loss-threshold'`、J≈1.006e12 | 通过 |
| 同 seed 复现 | `generateDataset` 逐点相同；不同 seed 不同 | `deepEqual` 通过；seed 7 数据不同；`mulberry32` 序列一致 | 通过 |
| 与正规方程闭式解对比（n=50 clean，2000 步） | \|Δk\|、\|Δb\| < 1e-2 | 正规方程 k=1.500000541168、b=0.500022；GD 第 169 步收敛，Δk=0，Δb=9.25e-9 | 通过 |
| J 与 MSE 口径 | J=SSE/(2n)，MSE=SSE/n，MSE=2J | 4 组 (k,b) 全部满足，空数据集返回 0 不产生 NaN | 通过 |
| `step()` 与 `run()` 一致 | 首步等于 `run` 第 1 条 | 差 < 1e-15 | 通过 |

---

## 6. 场景回归明细（`tests/scenarios.test.mjs`）

预设（`data/presets.json`）：全部从 (k₀,b₀)=(0,0) 出发、`maxSteps=200`、基于 `clean` 数据。

| 场景 | α | 期望 | 实际（lib 复算） | 结论 |
| --- | --- | --- | --- | --- |
| 太小 `tiny` | 0.002 | 200 步不收敛，明显慢于「刚好」 | 200 步，`converged=false`，k=1.456276、b=0.164981、J=0.0644997；200 步内未进入 J<1e-3 | 通过 |
| 刚好 `good` | 0.10 | 200 步内收敛 | 第 169 步收敛，J=4.246e-10，k=1.4999997、b=0.500020 | 通过 |
| 太大 `oscillate` | 0.23 | loss 每步回升但不发散 | 200 步，200/200 步 loss 回升，J=3740.774、k=−27.7231；未发散 | 通过 |
| 过大 `explode` | 0.30 | 触发 `diverged` | 第 26 步发散，J=1.00596e12，`reason='loss-threshold'` | 通过 |

五步教学预设（`presets.steps`）逐条核对：

| 步骤 | dataset | α | mode | highlight | k₀,b₀ | 附加断言 |
| --- | --- | --- | --- | --- | --- | --- |
| step-1 残差 | clean | 0.10 | drag | data | 0,0 | 正文 ≥ 40 字 |
| step-2 为什么平方 | noisy | 0.10 | drag | data | 0,0 | 正文 ≥ 40 字 |
| step-3 损失地形 | clean | 0.10 | pause | params | 0,0 | 300 步内不发散 |
| step-4 梯度与一步下降 | clean | 0.10 | play | params | 0,0 | 300 步内收敛 |
| step-5 学习率与局部最优 | clean | **0.23** | play | params | 0,0 | 200 步未收敛、未发散，loss 回升 |

---

## 7. 双源一致性（captain 追加复核 1）

背景：`file://` 下浏览器拒绝加载 ES Module，engineer 把 `src/lib/{model,loss,gd,datasets}.js` 机械转写成经典脚本 `src/ui/kernel.js`（只去掉 import 行与顶层 `export` 前缀）。`tests/parity.test.mjs` 两层验证：

### 7.1 文本层

| 文件 | 去 import/export 后的非空行数 | 在 `kernel.js`（951 行 / 890 非空行）中是否逐行连续出现 | 结论 |
| --- | --- | --- | --- |
| `src/lib/model.js` | 32 | 是，连续子序列匹配 | 一致 |
| `src/lib/loss.js` | 304 | 是 | 一致 |
| `src/lib/gd.js` | 226 | 是 | 一致 |
| `src/lib/datasets.js` | 287 | 是 | 一致 |

另外断言 `kernel.js` 自身不含 `import`/`export`（经典脚本，可在 `file://` 下加载）。

### 7.2 数值层（同一组数据/参数，lib vs kernel）

| 对象 | 比较方式 | 结果 |
| --- | --- | --- |
| `predict` / `predictAll` / `residuals` | 逐项严格相等 | 一致 |
| `loss` / `mse` / `mae` / `sumSquaredError`（4 组 (k,b)） | `===` | 一致 |
| `gradient`（4 组 (k,b)） | `dk`/`db` `===` | 一致 |
| `step`（grad / dk,db / points 三种 state） | 结构严格相等 | 一致 |
| `run`（α=0.10，40 步） | history 数组每一条严格相等 | 一致 |
| `runDetailed`（α=0.30，发散路径） | 完整结果严格相等 | 一致 |
| `lossSurface`（17×13 网格） | `ks`/`bs`/`values`/`min`/`max` 严格相等 | 一致 |
| `lossSlice`（33 点） | `values`/`losses`/`min` 严格相等 | 一致 |
| `generateDataset` / `generateAllDatasets`（含 seed/n 覆盖） | 逐点严格相等 | 一致 |
| `mulberry32`（20 个样本） | 逐个 `===` | 一致 |
| 常量 `DEFAULT_GD_OPTIONS` / `DATASET_SPECS` / `DATASET_IDS` / `DEFAULT_SEED` / `DEFAULT_N` | 结构严格相等 | 一致 |
| 导出面 | 21 个 UI 需要的符号全部存在 | 齐全 |

结论：**双源当前 100% 一致，无阻塞**。维护风险见 §12-P3。

---

## 8. 浏览器冒烟明细（44 项，`tests/smoke.mjs`）

### 8.1 初始状态与 J/MSE

| 检查 | 期望 | 实际 | 结论 |
| --- | --- | --- | --- |
| 页面加载、三个内核对象 | complete；`LG_KERNEL`/`LG_PRESETS`/`LG_NONCONVEX` 就绪 | 全部 true | 通过 |
| 初始 step-1 读数 | k=0.000、b=0.000、J=9.981、迭代 0 | 完全一致 | 通过 |
| 初始状态 | 高亮数据空间、状态「已暂停」、clean、α=0.1000、5 个步骤按钮 | 完全一致 | 通过 |
| **J 与 MSE 不混用** | MSE=2J | 页面 J=9.981、MSE=19.96、Σe²=798.5；lib 复算 J=9.980780194、MSE=19.961560388、SSE=798.4624 | 通过 |

### 8.2 读数可复算（页面显示值 vs 公式重算）

拿页面显示的 (k,b) 与当前数据集，用页面里的 kernel 重算 J/SSE/MSE/梯度/下一步 Δ，与 DOM 文本比对：

| 时点 | 实际 | 结论 |
| --- | --- | --- |
| 初始 (0,0) | J=9.981、MSE=19.96、SSE=798.5、∂J/∂k=−13.141、∂J/∂b=−0.500、Δ=(+1.314,+0.050) | 通过 |
| step-4 播放 8 步后 | k=1.500、b=0.306、J=0.01876、MSE=0.03753、SSE=1.501、∂J/∂b=−0.194、Δ=(+0.000,+0.019) | 通过 |

### 8.3 点步骤 → 自动套用预设（captain 追加复核 3）

| 步骤 | dataset | α | k₀ | b₀ | 高亮 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| step-1 | clean | 0.1000 | 0.000 | 0.000 | 数据空间 | 通过 |
| step-2 | **noisy**（数据卡显示「带噪声」） | 0.1000 | 0.000 | 0.000 | 数据空间 | 通过 |
| step-3 | clean | 0.1000 | 0.000 | 0.000 | 参数空间 | 通过 |
| step-4 | clean | 0.1000 | 0.000 | 0.000 | 参数空间 | 通过 |
| step-5 | clean | **0.2300** | 0.000 | 0.000 | 参数空间 | 通过 |

补充：step-4 点击后 1.4s 自动播放到第 8 步（`iter=8`、`pill=下降中`），符合设计。

### 8.4 四档 α 场景（页面按钮真实点击 + 单步推进到终止）

| 场景 | 期望 | 页面实际 | 结论 |
| --- | --- | --- | --- |
| 太小 0.002 | 200 步未收敛，J≈0.0645 | α=0.002000、iter=200、J=0.06450、k=1.456、b=0.165、「已暂停」+「已到本次上限」提示 | 通过 |
| 刚好 0.10 | 第 169 步收敛 | α=0.1000、iter=169、J=4.25e-10、「✓ 已收敛」 | 通过 |
| 太大 0.23 | 200 步震荡、未发散 | α=0.2300、iter=200、J=3741、k=−27.723、「已暂停」+上限提示 | 通过 |
| 过大 0.30 | 几十步内发散 + toast | α=0.3000、iter=26、J=1.006e+12、「! 已发散」、toast 文案含「已发散」 | 通过 |

### 8.5 进阶卡片

| 检查 | 期望 | 实际 | 结论 |
| --- | --- | --- | --- |
| 展开 | `aria-expanded=true`、`nc-body` 可见、panel=expanded | 一致 | 通过 |
| 从 −2 出发 | 深谷 −1.484、状态「全局最优」 | x=−1.484、f=−1.435、15 步、`dfx=−9.19e-5`、摘要「停在深谷 x=-1.484」 | 通过 |
| 从 0.4 出发 | 浅谷 1.332、状态「局部最优」 | x=1.332、f=−0.588、34 步、`dfx=−9.54e-5`、摘要「停在浅谷 x=1.332」 | 通过 |
| 两谷 f 值不同 | 差 > 0.5 | −1.435 vs −0.588，差 0.847 | 通过 |
| 收起 | `aria-expanded=false`、`nc-body` hidden | 一致 | 通过 |

### 8.6 键盘、布局、画布、离线、控制台

| 检查 | 期望 | 实际 | 结论 |
| --- | --- | --- | --- |
| 键盘 `5` / `1` | 切步骤并套用预设 | step-5 clean/0.23；step-1 clean/0.10、k=b=0 | 通过 |
| 键盘空格 | 播放/暂停 | 播放后 `下降中`；再按暂停 | 通过 |
| 键盘 `E` / `T` | 关/开残差块、轨迹 | 复选框状态同步变化 | 通过 |
| 键盘 `R` | 重置到起点 | 迭代 0、k=b=0 | 通过 |
| 1280 / 900 / 640 宽 | 无横向滚动 | `scrollWidth == innerWidth`（1280/900/640，溢出 0） | 通过 |
| 画布非空白 | 三块画布都有内容 | 1280：data 712×398（1699 色）、param 432×363（5461 色）、slice 686×161（1165 色）；900/640 同样有内容 | 通过 |
| dpr=2 | backing store = CSS×2 | backing 1424×796，CSS 712×398 | 通过 |
| 离线可开 | 除视频链接无外部请求 | 12 条请求全部 `file://`（html + css + 10 脚本），0 条远程，0 条加载失败 | 通过 |
| 控制台 | 无 error / 无未捕获异常 | `errors=[]` | 通过 |

---

## 9. 5 个教学步骤手动验收清单

> 手动复核建议在真实浏览器（双击 `index.html`）按顺序点一遍；下表「自动化」列给出已有机器证据，人工只需确认观感/文案。

| # | 操作 | 期望看到什么 | 自动化证据 | 人工 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 1 | 打开页面（默认 step-1） | 数据视图高亮；直线 k=b=0 穿过；每个点有残差竖线与平方块；读数 k=0.000、b=0.000、J=9.981、迭代 0、「已暂停」；Σe²=798.5、MSE=19.96 | smoke 8.1/8.2；static 初始兜底 | ☐ | 通过 |
| 2 | 点「2 为什么平方」 | 数据集变「带噪声」、α=0.1000、起点回到 0；正文解释平方/平均/分母 2；高亮仍在数据空间 | smoke 8.3；scenarios 五步预设 | ☐ | 通过 |
| 3 | 点「3 把损失画成地形」 | 数据集回到 clean；高亮切到参数空间；可见等高线与碗底「最低点 (1.500, 0.500)」；固定 b 的 L(k) 截面为抛物线 | smoke 8.3 + 画布像素；static | ☐ | 通过 |
| 4 | 点「4 梯度与一步下降」 | 自动播放；参数点沿负梯度往谷底走、轨迹线出现；橙箭头 ∇J 与绿箭头 −α∇J 反向；读数逐步更新；跑若干步后 k≈1.5、b≈0.5、J 很小 | smoke 8.3（iter=8、k=1.500）+ 8.2 复算 | ☐ | 通过 |
| 5 | 点「5 学习率与局部最优」，再点「太大·震荡 0.23」 | 步骤套用 clean/0.23；播放后参数来回跳、loss 回升；状态不会显示已收敛；toast 不出现（未发散） | smoke 8.3/8.4；scenarios step-5 | ☐ | 通过 |
| 6 | 手动把 α 拖到 0.30（或点「过大·发散」） | 几十步内弹出「已发散…把 α 调小」toast，状态「! 已发散」，迭代停在 26 左右 | smoke 8.4 | ☐ | 通过 |
| 7 | 点「重置」或按 `R` | 回到本步起点 (0,0)，迭代 0，状态「已暂停」 | smoke 8.6 | ☐ | 通过 |

---

## 10. 进阶卡片手动验收清单

| # | 操作 | 期望 | 自动化证据 | 人工 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 1 | 点「展开 ▾」（或点标题行） | 卡片展开，`aria-expanded=true`；显示 f(x) 波形、深谷/浅谷标注、读数 | smoke 8.5 | ☐ | 通过 |
| 2 | 选「从 −2 出发」→ 点「▶ 播放」或 ⏭ | 点滚向左侧深谷，15 步左右停在 x≈−1.484，状态「全局最优」，摘要「停在深谷 x=-1.484」 | smoke 8.5；nonconvex 测试 | ☐ | 通过 |
| 3 | 选「从 0.4 出发」→ 播放 | 停在右侧浅谷 x≈1.332，状态「局部最优」，摘要「停在浅谷 x=1.332」 | smoke 8.5；nonconvex 测试 | ☐ | 通过 |
| 4 | 对比两谷 f(x) | 深谷 f≈−1.435，浅谷 f≈−0.588，明确一深一浅（差 0.847） | smoke 8.5；nonconvex 测试 | ☐ | 通过 |
| 5 | 点「收起 ▴」 | 卡片收起，`aria-expanded=false`，`nc-body` hidden | smoke 8.5 | ☐ | 通过 |

> 注意：浅谷期望是 **1.332**，不要用 1.36（f′(1.36)=0.0955 ≠ 0，不是驻点；测试里专门断言了这点）。

---

## 11. 关于 engineer `final-int.png` 的疑点核实（captain 追加复核 3）

**结论：截图状态是「手动改过 α / 数据集」造成的，不是「切步骤没还原预设」。**

证据与复现（`tests/smoke.mjs` 中「疑点复现」两项检查）：

1. 打开页面 → 点「5 学习率与局部最优」：页面立刻变为 **clean / α=0.2300 / 起点 (0,0)**（8.3 表，已逐条断言）。
2. 再点 α 场景「过大·发散 0.30」：α 变 0.30，数据集被重置为 clean（`applyScenario` 规定 `dataset=sc.dataset='clean'`）。
3. 再手动把「数据集」下拉切到「带噪声」：**此时才出现「第 5 步 + 带噪声 + α=0.30」**，与 engineer 截图一致；页面实测 `step=step-5, dataset=noisy, α=0.3000, 步骤文案仍是第 5 步`。
4. 此时再点一次「5」：立刻还原为 **clean / 0.2300**。

因此：切步骤一定套用预设（step-2→noisy/0.10，step-5→clean/0.23，step-1/3/4→clean/0.10，k₀=b₀=0 全部通过）；截图差异来自手动改 α 与数据集。**不计为阻塞**；相关 UX 小问题见 §12-P1。

---

## 12. 问题清单

### 阻塞（0 条）

无。

### 次要（3 条）

#### P1（次要，UX/一致性）步骤 HUD 不标记「自定义」状态

- 现象：手动改 α（滑杆/α 场景按钮）或数据集后，步骤条仍高亮原步骤、`#step-tag`/正文仍是该步文案；页面会同时出现「第 5 步」+ α=0.30 + 带噪声这类组合，容易被误读为「切步骤没还原预设」。
- 复现：打开 `index.html` → 点 step-5 → 点「过大·发散 0.30」→ 数据集下拉选「带噪声」→ 观察步骤条与正文（见 §11）。
- 期望：手动覆盖参数后，HUD 提示「自定义（已偏离第 5 步预设）」，或取消步骤高亮；至少让截图不会产生歧义。
- 实际：仍显示第 5 步（但数值确实已按手动输入生效，功能本身正确）。
- 证据：`tests/artifacts/smoke-result.json` 中「疑点复现…」「再点一次 step-5…」两项。
- 建议：如 captain/design 认可，可在 `applyScenario` / `changeDataset` / 滑杆 input 时给 `#step-tag` 加「自定义」后缀（不代改 `src/`）。
- 影响：不阻塞交付；仅影响讲解/截图可读性。

#### P2（次要，设计偏差）未实现 DESIGN §9 的 220ms 逐帧补间

- 现象：参数点/直线在每步之间是跳变，不是 220ms 平滑补间；`prefers-reduced-motion: reduce` 下语义上满足（t4 已说明）。
- 复现：点 step-4 播放，观察参数点逐步跳动。
- 期望（DESIGN）：≤300ms 的逐帧补间。
- 实际：逐步跳变，数值与轨迹正确。
- 影响：观感差异，不阻塞；t4 已在 README「已知限制」声明。
- 建议：作为后续增强，或由 design 确认接受当前实现。

#### P3（次要，流程风险）`src/ui/kernel.js` 是复制品，没有生成/校验脚本

- 现象：`kernel.js` 由 4 个 lib 文件机械转写；本次 `tests/parity.test.mjs` 文本层 + 数值层均 100% 一致，但若日后只改 `src/lib` 而忘记同步 `kernel.js`，页面会静默使用旧算法。
- 复现：改 `src/lib/loss.js` 里任一系数后直接刷新页面 → 页面数值不变（kernel 未同步）；`node --test tests/parity.test.mjs` 会立刻报错。
- 期望：同步动作有脚本或 CI 门禁。
- 实际：靠人工纪律；已有 parity 测试可当门禁。
- 建议：新增 `scripts/sync-kernel.mjs` 生成脚本，或把 `tests/parity.test.mjs` 纳入提交前检查。
- 影响：维护风险，不阻塞本次交付。

### 观察项（不计问题）

- 640px 下步骤条按设计变为**内部横向滚动**（5×132px，scroll-snap）：第 5 步需在步骤条内横滑或按键盘 `5`；页面本身无横向滚动（已断言）。若希望 640px 也一屏放下 5 步，可改为两行网格（design 决定）。

---

## 13. 未覆盖 / 限制

| 项 | 说明 |
| --- | --- |
| 浏览器范围 | 仅 headless Edge（Chromium 158）；Firefox / Safari 未测（`file://` 经典脚本方案无兼容性 API 依赖，风险低） |
| 真实手势 | 拖动直线/参数点/滑杆用程序化点击与键盘验证；真实指针拖拽的像素级手感未自动化（t4 已手测） |
| 触屏设备 | 仅模拟宽度 640，未在真实手机/平板上跑 |
| 减少动效 | `prefers-reduced-motion: reduce` 未在本次 headless 中复测（CSS 有规则，t4 自述通过）；列为下次回归项 |
| 长时间运行 | 未测 5000 步硬上限、连续播放数分钟的稳定性 |
| 视频/文案准确性 | 视频时间戳对应、COPY/NOTES 的表述属 t1/t3 范围，本报告只验证数值与可用性 |
| 无障碍全量审计 | 仅验证 `aria-expanded`/`aria-live`/键盘主路径，未做屏幕阅读器实测 |

---

## 14. 复跑指南（第三人可直接照做）

1. 进入项目根目录：
   `C:\Users\ASUS\Documents\deepseek-harness\default-workspace\linreg-gd-lab`
2. 若 `node` 不在 PATH，用 §4 的 `$node` 绝对路径；执行 `& $node --test`，应看到 `tests 33 / pass 33 / fail 0`、exit 0。
3. 执行 `& $node src/lib/selftest.mjs`，应看到 `selftest 通过：16 项`。
4. 确认 Edge 在 `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`（或改 `tests/smoke.mjs` 顶部 `EDGE_CANDIDATES`），执行 `& $node tests/smoke.mjs`：
   - 期望 `冒烟结果：44/44 通过，失败 0。`、exit 0；
   - 自动重建 `tests/artifacts/smoke-result.json` 与 6 张 PNG；
   - 失败时会打印 `- FAIL: …`，并在 JSON 的 `checks` 中定位。
5. 执行 `& $py tests/check-screenshots.py`，期望 `截图检查：6/6 通过`。
6. 手动：双击 `index.html`，按 §9/§10 清单过一遍（或直接看 `tests/artifacts/smoke-*.png`）。

证据文件：

- `tests/artifacts/smoke-result.json`：44 项检查明细、12 条请求、0 错误
- `tests/artifacts/smoke-initial-1280.png`：初始 step-1（k=b=0、J=9.981、MSE=19.96）
- `tests/artifacts/smoke-step4-1280.png`：step-4 自动播放中
- `tests/artifacts/smoke-nc-1280.png`：进阶卡展开、停在浅谷 x=1.332
- `tests/artifacts/smoke-layout-1280.png` / `-900.png` / `-640.png`：三种宽度布局

---

## 15. 最终结论

**可交付。**

- 数值内核、四档 α 场景、五步预设、非凸演示均与规格一致；`src/lib` 与 `src/ui/kernel.js` 文本/数值双源 100% 一致。
- 页面 `file://` 双击可用：初始读数正确、J 与 MSE 未混用（MSE=2J）、读数可由公式复算、断网可开、控制台无报错。
- 5 步教学与进阶卡片的交互均已机器验证（点击、键盘、展开/收起、两个初值停点），并给出可照做的人工清单。
- 无阻塞问题；3 条次要项（步骤 HUD 自定义标记、220ms 补间、kernel 双源生成脚本）建议在后续迭代处理，不影响本次验收。
