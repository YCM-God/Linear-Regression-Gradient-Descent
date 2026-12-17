/**
 * 浏览器冒烟测试（headless Edge + CDP，无需第三方依赖）。
 *
 * 用法：
 *   node tests/smoke.mjs            # 跑全部检查，截图写到 tests/artifacts/
 *   node tests/smoke.mjs --keep     # 保留临时浏览器 profile，便于排查
 *
 * 检查项：
 * 1) 初始 step-1 读数：k=0.000、b=0.000、J=9.981、迭代 0、已暂停；J 与 MSE 不混用（MSE=2J）；
 * 2) 点某一步 → 自动套用该步 dataset / alpha / k0 / b0（step-2=noisy/0.10，step-5=clean/0.23，其余 clean/0.10）；
 * 3) 四档 α 场景按钮：太小 200 步不收敛、刚好收敛、太大震荡回升、过大发散并弹 toast；
 * 4) 进阶卡：由 #open-nc 打开模态层，背景 inert，两个初值分别停在深谷 −1.484 与浅谷 1.332；
 * 5) 单屏布局：1280×800 / 1440×900 / 1920×1080 / 1024×768 无滚动，两图 1:1 等高，
 *    读数带 12 项在图下，控制条在底部；900 / 640 宽按例外堆叠、允许纵向滚动但不横向溢出；
 * 6) 放大层：按钮或双击进入，数据层含 L(k)、参数层无；打开/关闭不重置，播放中继续，
 *    背景 inert、dialog 语义、焦点归还；拖拽后紧接双击不误触发；
 * 7) 三维视图、设置层、离线加载与控制台无 error 回归；截图落到 tests/artifacts/。
 *
 * 退出码：0 = 全部通过；1 = 有失败项（失败项会打印并写入 artifacts/smoke-result.json）。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = path.join(ROOT, 'tests', 'artifacts');
const PAGE_URL = `file:///${path.join(ROOT, 'index.html').replace(/\\/g, '/')}`;
const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
];
const PORT = Number(process.env.LG_SMOKE_PORT || 9412);
const KEEP = process.argv.includes('--keep');

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail: detail === undefined ? '' : detail });
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${name}${detail ? ` — ${detail}` : ''}`);
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function near(actual, expected, tol) {
  return Number.isFinite(actual) && Math.abs(actual - expected) <= tol;
}

class Client {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.handlers = new Map();
    ws.onmessage = (ev) => this.#onMessage(ev);
  }

  #onMessage(ev) {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
      const pending = this.pending.get(msg.id);
      if (!pending) return;
      this.pending.delete(msg.id);
      if (msg.error) pending.reject(new Error(`CDP ${msg.method || ''}: ${JSON.stringify(msg.error)}`));
      else pending.resolve(msg.result);
      return;
    }
    const handlers = this.handlers.get(msg.method);
    if (handlers) for (const fn of handlers) fn(msg.params);
  }

  send(method, params = {}) {
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event).add(fn);
  }

  waitFor(event, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.handlers.get(event).delete(handler);
        reject(new Error(`等待 ${event} 超时（${timeoutMs}ms）`));
      }, timeoutMs);
      const handler = (params) => {
        clearTimeout(timer);
        this.handlers.get(event).delete(handler);
        resolve(params);
      };
      this.on(event, handler);
    });
  }
}

function findBrowser() {
  const found = EDGE_CANDIDATES.find((p) => fs.existsSync(p));
  if (!found) throw new Error('未找到 Edge/Chrome 可执行文件，无法做浏览器冒烟');
  return found;
}

async function connect() {
  const browser = findBrowser();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-smoke-'));
  const child = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--window-size=1280,900',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    PAGE_URL,
  ], { stdio: 'ignore' });

  let target = null;
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      target = list.find((t) => t.type === 'page' && t.url.startsWith('file://'));
      if (target) break;
    } catch { /* 浏览器还没起来 */ }
    await sleep(250);
  }
  if (!target) throw new Error('浏览器调试端口未就绪或未找到页面 target');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('WebSocket 连接失败'));
  });
  return { browser, child, profile, ws, client: new Client(ws) };
}

async function main() {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const session = await connect();
  const { client, ws, child, profile } = session;

  const errors = [];
  const requests = [];
  const failedRequests = [];

  client.on('Runtime.exceptionThrown', (p) => {
    const text = `未捕获异常：${p.exceptionDetails?.text} ${p.exceptionDetails?.exception?.description || ''}`.trim();
    errors.push(text);
    console.error('[页面异常]', text);
  });
  client.on('Runtime.consoleAPICalled', (p) => {
    if (p.type !== 'error') return;
    const text = `console.error：${p.args.map((a) => a.value ?? a.description).join(' ')}`;
    errors.push(text);
    console.error('[控制台错误]', text);
  });
  client.on('Log.entryAdded', (p) => {
    if (p.entry?.level === 'error') errors.push(`日志错误：${p.entry.text} ${p.entry.url || ''}`.trim());
  });
  client.on('Network.requestWillBeSent', (p) => requests.push(p.request.url));
  client.on('Network.loadingFailed', (p) => failedRequests.push(`${p.errorText} ${p.type}`));

  await client.send('Runtime.enable');
  await client.send('Network.enable');
  await client.send('Page.enable');
  await client.send('Log.enable');

  const loaded = client.waitFor('Page.loadEventFired', 20000);
  await client.send('Page.reload', { ignoreCache: true });
  await loaded;
  await sleep(1500);

  async function evaluate(expression) {
    const res = await client.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`页面执行异常：${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result.value;
  }

  async function screenshot(name) {
    const shot = await client.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    const file = path.join(ARTIFACTS, name);
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    return { file, bytes: fs.statSync(file).size };
  }

  /* ---------------- 1. 初始状态 ---------------- */
  const initial = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const t = (id) => q(id).textContent.trim();
    return {
      ready: document.readyState,
      hasKernel: !!window.LG_KERNEL,
      hasPresets: !!window.LG_PRESETS,
      hasNonconvex: !!window.LG_NONCONVEX,
      k: t('readout-k'), b: t('readout-b'), J: t('readout-loss'), iter: t('readout-iter'),
      sse: t('legend-sse'), mse: t('legend-mse'),
      alpha: t('alpha-value'), dataset: q('dataset-select').value,
      activeStep: q('step-rail').querySelector('.step-chip.is-active')?.dataset.step,
      stepTag: t('step-tag'), pill: t('status-pill'),
      dataDim: t('data-dim'),
      stepCount: q('step-rail').querySelectorAll('.step-chip').length,
      dataCanvas: [q('data-canvas').width, q('data-canvas').height],
      title: document.title,
    };
  })()`);
  check('页面加载完成且三个内核对象就绪', initial.ready === 'complete' && initial.hasKernel && initial.hasPresets && initial.hasNonconvex, JSON.stringify({ ready: initial.ready, kernel: initial.hasKernel, presets: initial.hasPresets, nonconvex: initial.hasNonconvex }));
  check('初始 step-1：k=0.000、b=0.000、J=9.981、迭代 0', initial.k === '0.000' && initial.b === '0.000' && initial.J === '9.981' && initial.iter === '0', JSON.stringify({ k: initial.k, b: initial.b, J: initial.J, iter: initial.iter }));
  check('初始 step-1 高亮数据空间且状态「已暂停」', initial.activeStep === 'step-1' && initial.stepTag.includes('第 1 步') && initial.pill.includes('已暂停'), JSON.stringify({ step: initial.activeStep, tag: initial.stepTag, pill: initial.pill }));
  const jNum = Number(initial.J);
  const mseNum = Number(initial.mse);
  check('J 与 MSE 没有混用：MSE ≈ 2J（9.981 vs 19.96），Σe²=798.5', near(mseNum, 2 * jNum, 0.02) && near(Number(initial.sse), 798.5, 0.2), JSON.stringify({ J: initial.J, MSE: initial.mse, SSE: initial.sse }));
  check('初始数据集 clean、α=0.1000、五步按钮齐全', initial.dataset === 'clean' && initial.alpha === '0.1000' && initial.stepCount === 5, JSON.stringify({ dataset: initial.dataset, alpha: initial.alpha, steps: initial.stepCount }));
  await screenshot('smoke-initial-1280.png');

  const viewState = () => evaluate(`(() => ({
    image: document.getElementById('param-canvas').toDataURL(),
    step: document.getElementById('readout-iter').textContent,
    loss: document.getElementById('readout-loss').textContent
  }))()`);
  const readParams = () => evaluate(`({
    k: document.getElementById('readout-k').textContent,
    b: document.getElementById('readout-b').textContent
  })`);
  const paramPoint = await evaluate(`(async () => {
    const canvas = document.getElementById('param-canvas');
    canvas.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rect = canvas.getBoundingClientRect();
    const view = window.LG_PRESETS.datasets.find((d) => d.id === document.getElementById('dataset-select').value).view;
    const pv = window.LGUI.paramView;
    const p = pv.mapPoint(view, 0, 0);
    return { x: rect.left + (p.x / pv.W) * rect.width, y: rect.top + (p.y / pv.H) * rect.height };
  })()`);
  const beforeDrag = await readParams();
  const dragTarget = { x: paramPoint.x + 60, y: paramPoint.y - 40 };
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...paramPoint, button: 'left', buttons: 1, clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...dragTarget, buttons: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...dragTarget, button: 'left', clickCount: 1 });
  await sleep(150);
  const afterDrag = await readParams();
  check('参数图可拖动当前点换起点', afterDrag.k !== beforeDrag.k && afterDrag.b !== beforeDrag.b,
    JSON.stringify({ beforeDrag, afterDrag }));
  await evaluate(`document.getElementById('btn-reset').click()`);
  await sleep(150);
  const restored = await viewState();
  const resetParams = await readParams();
  check('重置回到起点 (0,0) 且迭代为 0',
    restored.step === '0' && resetParams.k === '0.000' && resetParams.b === '0.000',
    JSON.stringify({ step: restored.step, ...resetParams }));

  const djRead = () => evaluate(`(() => ({
    dj: document.getElementById('readout-dj').textContent.trim(),
    note: document.getElementById('readout-dj-note').textContent.trim(),
    iter: document.getElementById('readout-iter').textContent.trim(),
  }))()`);
  await evaluate(`document.getElementById('btn-step').click()`);
  const first = await djRead();
  await sleep(750);
  const firstSettled = await viewState();
  const trailVisible = await evaluate(`(() => {
    const canvas = document.getElementById('param-canvas');
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === 94 && pixels[i + 1] === 234 && pixels[i + 2] === 212 && pixels[i + 3] === 255) return true;
    }
    return false;
  })()`);
  check('单步动画结束后保留高亮轨迹和实际落点', firstSettled.step === '1' && trailVisible && firstSettled.image !== restored.image);
  await screenshot('smoke-single-step.png');
  await evaluate(`document.getElementById('btn-step').click()`);
  const second = await djRead();
  await evaluate(`document.getElementById('btn-reset').click()`);
  const resetDj = await djRead();
  check('单步后「本步 ΔJ」显示负值并标注下降，重置清空',
    Number(first.dj) < 0 && first.note === '下降' &&
    Number(second.dj) < 0 && second.note === '下降' &&
    resetDj.dj === '—' && resetDj.note === '尚未迭代',
    JSON.stringify({ first, second, resetDj }));

  /**
   * 读数可复算：拿页面显示的 (k, b) 与当前数据集，用页面里的 kernel 重算
   * J / MSE / SSE / 梯度，和 DOM 上的文本比对（防止读数与公式脱节）。
   */
  async function readoutConsistency(label) {
    const r = await evaluate(`(() => {
      const q = (id) => document.getElementById(id);
      const t = (id) => q(id).textContent.trim();
      const k = parseFloat(t('readout-k'));
      const b = parseFloat(t('readout-b'));
      const pts = window.LG_KERNEL.generateDataset(q('dataset-select').value).points;
      const J = window.LG_KERNEL.loss(k, b, pts);
      const g = window.LG_KERNEL.gradient(k, b, pts);
      return {
        k, b, J, dk: g.dk, db: g.db, n: pts.length,
        shownJ: t('readout-loss'), shownSse: t('legend-sse'), shownMse: t('legend-mse'),
        shownDk: t('readout-dk'), shownDb: t('readout-db'),
        shownStep: t('grad-step'), alpha: parseFloat(t('alpha-value')),
      };
    })()`);
    const rel = (shown, exact) => Math.abs(shown - exact) / Math.max(1, Math.abs(exact));
    const pair = r.shownStep.match(/\(([-+0-9.e]+),\s*([-+0-9.e]+)\)/);
    const stepK = pair ? Number(pair[1]) : NaN;
    const stepB = pair ? Number(pair[2]) : NaN;
    const scale = (v) => Math.max(5e-3, Math.abs(v) * 1e-2);
    check(`读数可复算（${label}）：J = 1/(2n)Σe²、MSE = 2J、SSE = 2nJ、梯度与 −α∇J`,
      rel(Number(r.shownJ), r.J) < 5e-3 &&
      rel(Number(r.shownMse), 2 * r.J) < 5e-3 &&
      rel(Number(r.shownSse), 2 * r.n * r.J) < 5e-3 &&
      Math.abs(Number(r.shownDk) - r.dk) <= scale(r.dk) &&
      Math.abs(Number(r.shownDb) - r.db) <= scale(r.db) &&
      Math.abs(stepK - (-r.alpha * r.dk)) <= scale(r.alpha * r.dk) &&
      Math.abs(stepB - (-r.alpha * r.db)) <= scale(r.alpha * r.db),
      JSON.stringify(r));
    return r;
  }
  await readoutConsistency('初始 k=b=0');

  /* ---------------- 2. 点步骤 → 自动套用预设 ---------------- */
  const stepMatrix = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const t = (id) => q(id).textContent.trim();
    const out = {};
    for (const id of ['step-1', 'step-2', 'step-3', 'step-4', 'step-5']) {
      q('step-rail').querySelector('[data-step="' + id + '"]').click();
      out[id] = {
        dataset: q('dataset-select').value,
        alpha: t('alpha-value'),
        k: t('readout-k'),
        b: t('readout-b'),
        iter: t('readout-iter'),
        stepTag: t('step-tag'),
        dim: t('data-dim'),
        dataHighlight: q('data-panel').dataset.highlight,
        paramHighlight: q('param-panel').dataset.highlight,
      };
    }
    return out;
  })()`);

  const stepExpect = {
    'step-1': { dataset: 'clean', alpha: '0.1000' },
    'step-2': { dataset: 'noisy', alpha: '0.1000' },
    'step-3': { dataset: 'clean', alpha: '0.1000' },
    'step-4': { dataset: 'clean', alpha: '0.1000' },
    'step-5': { dataset: 'clean', alpha: '0.2300' },
  };
  for (const [id, exp] of Object.entries(stepExpect)) {
    const got = stepMatrix[id];
    check(`点 ${id} 自动套用 dataset=${exp.dataset}、α=${exp.alpha}、起点 k0=b0=0`,
      got.dataset === exp.dataset && got.alpha === exp.alpha && got.k === '0.000' && got.b === '0.000',
      JSON.stringify(got));
  }
  check('step-2 数据卡显示「带噪声」', stepMatrix['step-2'].dim.includes('带噪声'), stepMatrix['step-2'].dim);
  check('step-1/2 高亮数据空间，step-3/4/5 高亮参数空间',
    stepMatrix['step-1'].dataHighlight === 'true' && stepMatrix['step-2'].dataHighlight === 'true' &&
    stepMatrix['step-3'].paramHighlight === 'true' && stepMatrix['step-4'].paramHighlight === 'true' &&
    stepMatrix['step-5'].paramHighlight === 'true',
    JSON.stringify(Object.fromEntries(Object.entries(stepMatrix).map(([k, v]) => [k, [v.dataHighlight, v.paramHighlight]]))));

  // step-4 是 play 模式：应自动开始下降
  await evaluate(`document.getElementById('step-rail').querySelector('[data-step="step-4"]').click()`);
  await sleep(1400);
  const playing = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    return { iter: q('readout-iter').textContent.trim(), pill: q('status-pill').textContent.trim(), k: q('readout-k').textContent.trim() };
  })()`);
  check('step-4 自动播放（1.4s 后迭代 > 0 且状态「下降中」）', Number(playing.iter) > 0 && playing.pill.includes('下降中'), JSON.stringify(playing));
  await screenshot('smoke-step4-1280.png');
  // 暂停，避免干扰后续断言
  await evaluate(`(() => { const q = (id) => document.getElementById(id); if (q('status-pill').textContent.includes('下降中')) q('btn-play').click(); return q('status-pill').textContent.trim(); })()`);
  await readoutConsistency('step-4 播放 8 步后');

  /* ---------------- 2b. 键盘快捷键 ---------------- */
  async function pressKey(key, code, vk) {
    await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await sleep(250);
  }
  const readHud = () => evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const t = (id) => q(id).textContent.trim();
    return {
      dataset: q('dataset-select').value, alpha: t('alpha-value'), stepTag: t('step-tag'),
      pill: t('status-pill'), iter: t('readout-iter'), k: t('readout-k'), b: t('readout-b'),
      residual: q('toggle-residual').checked, trail: q('toggle-trail').checked,
      activeStep: q('step-rail').querySelector('.step-chip.is-active')?.dataset.step,
    };
  })()`);

  await evaluate(`(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); return true; })()`);
  await pressKey('5', 'Digit5', 53);
  const key5 = await readHud();
  check('键盘 5 → 切到 step-5 并套用 clean/0.23', key5.activeStep === 'step-5' && key5.dataset === 'clean' && key5.alpha === '0.2300', JSON.stringify(key5));
  await sleep(600);
  await pressKey(' ', 'Space', 32);
  const keySpace = await readHud();
  check('键盘空格 → 暂停（step-5 自动播放后）', keySpace.pill.includes('已暂停'), JSON.stringify({ pill: keySpace.pill, iter: keySpace.iter }));

  await pressKey('1', 'Digit1', 49);
  const key1 = await readHud();
  check('键盘 1 → 回到 step-1（clean/0.10，k=b=0）', key1.activeStep === 'step-1' && key1.dataset === 'clean' && key1.alpha === '0.1000' && key1.k === '0.000' && key1.b === '0.000', JSON.stringify(key1));

  await pressKey('e', 'KeyE', 69);
  const keyE = await readHud();
  check('键盘 E → 关闭残差平方块', keyE.residual === false, JSON.stringify({ residual: keyE.residual }));
  await pressKey('e', 'KeyE', 69);
  await pressKey('t', 'KeyT', 84);
  const keyT = await readHud();
  check('键盘 T → 关闭下降轨迹', keyT.trail === false, JSON.stringify({ trail: keyT.trail }));
  await pressKey('t', 'KeyT', 84);

  await pressKey(' ', 'Space', 32);
  await sleep(400);
  const keyPlay = await readHud();
  check('键盘空格 → 开始下降', keyPlay.pill.includes('下降中') || Number(keyPlay.iter) > 0, JSON.stringify({ pill: keyPlay.pill, iter: keyPlay.iter }));
  await pressKey(' ', 'Space', 32);
  await pressKey('r', 'KeyR', 82);
  const keyR = await readHud();
  check('键盘 R → 重置到起点（迭代 0、k=b=0）', keyR.iter === '0' && keyR.k === '0.000' && keyR.b === '0.000', JSON.stringify(keyR));
  await pressKey('1', 'Digit1', 49);

  /* ---------------- 3. 四档 α 场景 ---------------- */
  const scenarios = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const t = (id) => q(id).textContent.trim();
    const out = {};
    if (t('status-pill').includes('下降中')) q('btn-play').click();
    for (const id of ['tiny', 'good', 'oscillate', 'explode']) {
      if (t('status-pill').includes('下降中')) q('btn-play').click();
      q('alpha-preset-' + id).click();   // 立即重跑，内部会 play()
      q('btn-play').click();             // 暂停，改用手动单步确定性推进
      const stepBtn = q('btn-step');
      for (let i = 0; i < 260 && !stepBtn.disabled; i += 1) stepBtn.click();
      out[id] = {
        alpha: t('alpha-value'),
        iter: t('readout-iter'),
        k: t('readout-k'),
        b: t('readout-b'),
        J: t('readout-loss'),
        pill: t('status-pill'),
        hint: t('status-hint'),
        toastVisible: q('toast').classList.contains('is-visible'),
        toast: t('toast'),
      };
    }
    return out;
  })()`);

  const tiny = scenarios.tiny;
  const good = scenarios.good;
  const osc = scenarios.oscillate;
  const exp = scenarios.explode;

  check('α=0.002「太小」：200 步未收敛，J≈0.0645（远大于「刚好」）',
    tiny.alpha === '0.002000' && tiny.iter === '200' && tiny.pill.includes('已暂停') &&
    Number(tiny.J) > 0.05 && Number(tiny.J) < 0.08 && near(Number(tiny.k), 1.456, 0.01),
    JSON.stringify(tiny));
  check('α=0.10「刚好」：第 169 步收敛，J≈4.25e-10',
    good.alpha === '0.1000' && good.iter === '169' && good.pill.includes('已收敛') && Number(good.J) < 1e-8,
    JSON.stringify(good));
  check('α=0.23「太大」：200 步震荡，loss 回升到数千但未发散',
    osc.alpha === '0.2300' && osc.iter === '200' && !osc.pill.includes('已发散') &&
    Number(osc.J) > 1000 && Number(osc.k) < -10,
    JSON.stringify(osc));
  check('α=0.30「过大」：几十步内发散，状态「已发散」且 toast 提示',
    exp.alpha === '0.3000' && Number(exp.iter) <= 30 && exp.pill.includes('已发散') &&
    exp.toastVisible && exp.toast.includes('已发散'),
    JSON.stringify(exp));

  // 收尾：重置 + 回到 step-1
  await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    q('btn-reset').click();
    q('step-rail').querySelector('[data-step="step-1"]').click();
    if (q('status-pill').textContent.includes('下降中')) q('btn-play').click();
    return q('status-pill').textContent.trim();
  })()`);

  /* ---------------- 4. 进阶模态层 ---------------- */
  const nc = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const t = (id) => q(id).textContent.trim();
    q('open-nc').click();
    const out = {
      opened: {
        expanded: q('nc-toggle').getAttribute('aria-expanded'),
        panelHidden: q('nc-panel').hidden,
        bodyHidden: q('nc-body').hidden,
        backdropHidden: q('nc-backdrop').hidden,
        panelState: q('nc-panel').dataset.state,
        bodyClass: document.body.classList.contains('nc-open'),
        bgInert: document.querySelector('.topbar').inert === true &&
          q('teaching-view').inert === true,
      },
    };
    for (const [startId, key] of [['nc-start-left', 'left'], ['nc-start-right', 'right']]) {
      q(startId).click();
      let clicks = 0;
      for (let i = 0; i < 120; i += 1) {
        if (t('nc-status').includes('最优')) break;
        if (q('nc-step').disabled) break;
        q('nc-step').click();
        clicks += 1;
      }
      out[key] = {
        clicks,
        x: t('nc-x'), fx: t('nc-fx'), dfx: t('nc-dfx'),
        steps: t('nc-steps'), status: t('nc-status'), summary: t('nc-summary'),
      };
    }
    return out;
  })()`);

  check('进阶卡由按钮打开（模态可见、遮罩显示、背景 inert、aria-expanded=true）',
    nc.opened.expanded === 'true' && nc.opened.panelHidden === false && nc.opened.bodyHidden === false &&
    nc.opened.backdropHidden === false && nc.opened.panelState === 'expanded' && nc.opened.bodyClass === true &&
    nc.opened.bgInert === true,
    JSON.stringify(nc.opened));
  check('从 −2 出发停在深谷 x=−1.484，状态「全局最优」',
    nc.left.status.includes('全局最优') && nc.left.x === '-1.484' && near(Number(nc.left.fx), -1.435, 0.002) &&
    nc.left.summary.includes('深谷'),
    JSON.stringify(nc.left));
  check('从 0.4 出发停在浅谷 x=1.332，状态「局部最优」',
    nc.right.status.includes('局部最优') && nc.right.x === '1.332' && near(Number(nc.right.fx), -0.588, 0.002) &&
    nc.right.summary.includes('浅谷'),
    JSON.stringify(nc.right));
  check('两个谷底 f 值不同（深 −1.435 vs 浅 −0.588，差 > 0.5）',
    Math.abs(Number(nc.left.fx) - Number(nc.right.fx)) > 0.5,
    JSON.stringify({ deep: nc.left.fx, shallow: nc.right.fx }));

  await screenshot('smoke-nc-1280.png');

  const ncCollapsed = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    q('nc-toggle').click();
    return {
      expanded: q('nc-toggle').getAttribute('aria-expanded'),
      panelHidden: q('nc-panel').hidden,
      bodyHidden: q('nc-body').hidden,
      backdropHidden: q('nc-backdrop').hidden,
      state: q('nc-panel').dataset.state,
      bodyClass: document.body.classList.contains('nc-open'),
      bgInert: document.querySelector('.topbar').inert === true,
    };
  })()`);
  check('进阶模态可关闭（面板/遮罩隐藏，背景与 body 解锁）',
    ncCollapsed.expanded === 'false' && ncCollapsed.panelHidden === true && ncCollapsed.bodyHidden === true &&
    ncCollapsed.backdropHidden === true && ncCollapsed.state === 'collapsed' &&
    ncCollapsed.bodyClass === false && ncCollapsed.bgInert === false,
    JSON.stringify(ncCollapsed));

  /* ---------------- 4b. 复核「第 5 步 + 带噪声 + α=0.30」截图疑点 ---------------- */
  await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const t = (id) => q(id).textContent.trim();
    q('step-rail').querySelector('[data-step="step-5"]').click();
    if (t('status-pill').includes('下降中')) q('btn-play').click();
    q('alpha-preset-explode').click();            // α=0.30（内部会 play）
    if (t('status-pill').includes('下降中')) q('btn-play').click();
    const sel = q('dataset-select');
    sel.value = 'noisy';                          // 手动换数据集
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(700);
  const suspicious = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const t = (id) => q(id).textContent.trim();
    return {
      step: q('step-rail').querySelector('.step-chip.is-active')?.dataset.step,
      dataset: q('dataset-select').value,
      alpha: t('alpha-value'),
      dataDim: t('data-dim'),
      stepTag: t('step-tag'),
    };
  })()`);
  check('疑点复现：先点 step-5、再点 α=0.30、再手动换带噪声 → 出现「第 5 步 + noisy + 0.30」（说明截图是手动改的，不是切步骤丢预设）',
    suspicious.step === 'step-5' && suspicious.dataset === 'noisy' && suspicious.alpha === '0.3000',
    JSON.stringify(suspicious));

  const restoredStep5 = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const t = (id) => q(id).textContent.trim();
    q('step-rail').querySelector('[data-step="step-5"]').click();
    return { dataset: q('dataset-select').value, alpha: t('alpha-value'), step: q('step-rail').querySelector('.step-chip.is-active')?.dataset.step };
  })()`);
  check('再点一次 step-5 → 立刻还原 clean / 0.23（切步骤确实会套用预设）',
    restoredStep5.dataset === 'clean' && restoredStep5.alpha === '0.2300' && restoredStep5.step === 'step-5',
    JSON.stringify(restoredStep5));

  // 收尾：回到 step-1 并暂停，给布局截图一个稳定状态
  await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const t = (id) => q(id).textContent.trim();
    if (t('status-pill').includes('下降中')) q('btn-play').click();
    q('step-rail').querySelector('[data-step="step-1"]').click();
    if (t('status-pill').includes('下降中')) q('btn-play').click();
    return true;
  })()`);
  await sleep(250);

  /* ---------------- 5. 单屏布局：双图 / 读数带 / 控制条 ---------------- */
  async function setViewport(width, height, dpr = 1) {
    await client.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: dpr, mobile: false,
    });
    await sleep(500);
  }

  const VIEWPORTS = [
    { width: 1280, height: 800, single: true },
    { width: 1440, height: 900, single: true },
    { width: 1920, height: 1080, single: true },
    { width: 1024, height: 768, single: true },
    { width: 900, height: 900, single: false },
    { width: 640, height: 900, single: false },
  ];
  const layout = {};
  for (const vp of VIEWPORTS) {
    await setViewport(vp.width, vp.height);
    layout[vp.width] = await evaluate(`(() => {
      const q = (id) => document.getElementById(id);
      const rect = (id) => {
        const r = q(id).getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      };
      const c = q('data-canvas');
      const p = q('param-canvas');
      return {
        innerW: window.innerWidth,
        innerH: window.innerHeight,
        scrollW: document.documentElement.scrollWidth,
        scrollH: document.documentElement.scrollHeight,
        data: rect('data-panel'),
        param: rect('param-panel'),
        readouts: rect('readouts'),
        controls: rect('controls'),
        cellCount: document.querySelectorAll('#readouts .readout').length,
        cellTexts: [...document.querySelectorAll('#readouts .readout')].map((el) => el.textContent.trim()),
        dataCanvas: { cssW: c.clientWidth, cssH: c.clientHeight, w: c.width, h: c.height },
        paramCanvas: { cssW: p.clientWidth, cssH: p.clientHeight, w: p.width, h: p.height },
        sliceVisible: q('slice-panel').getClientRects().length > 0,
      };
    })()`);
    const L = layout[vp.width];
    await screenshot(`smoke-layout-${vp.width}.png`);
    check(`${vp.width}px 无横向滚动（scrollWidth ≤ innerWidth）`,
      L.scrollW - L.innerW <= 1,
      JSON.stringify({ innerW: L.innerW, scrollW: L.scrollW }));
    if (vp.single) {
      check(`${vp.width}×${vp.height} 单屏不滚动（二维）`, L.scrollH <= L.innerH + 1,
        JSON.stringify({ innerH: L.innerH, scrollH: L.scrollH }));
      check(`${vp.width}×${vp.height} 双图 1:1 并排、顶对齐、等高`,
        Math.abs(L.data.width - L.param.width) <= 2 &&
        Math.abs(L.data.top - L.param.top) <= 2 &&
        Math.abs(L.data.height - L.param.height) <= 2 &&
        L.data.right <= L.param.left + 1,
        JSON.stringify({ data: [L.data.width, L.data.height, L.data.top], param: [L.param.width, L.param.height, L.param.top] }));
      check(`${vp.width}×${vp.height} 读数带在双图下方、控制条在读数带下方`,
        L.readouts.top >= Math.max(L.data.bottom, L.param.bottom) - 1 &&
        L.controls.top >= L.readouts.bottom - 1,
        JSON.stringify({ readoutsTop: L.readouts.top, chartsBottom: Math.max(L.data.bottom, L.param.bottom), controlsTop: L.controls.top }));
      check(`${vp.width}×${vp.height} 读数带 12 项齐全且可见`,
        L.cellCount === 12 && L.cellTexts.every((t) => t.length > 0) && L.readouts.height > 40,
        JSON.stringify({ count: L.cellCount, height: L.readouts.height }));
      check(`${vp.width}×${vp.height} 双图画布按逻辑比例 contain、无拉伸`,
        Math.abs(L.dataCanvas.cssW / L.dataCanvas.cssH - 680 / 380) < 0.03 &&
        Math.abs(L.paramCanvas.cssW / L.paramCanvas.cssH - 560 / 470) < 0.03 &&
        L.dataCanvas.cssW >= 300 && L.paramCanvas.cssW >= 250,
        JSON.stringify({ data: [L.dataCanvas.cssW, L.dataCanvas.cssH], param: [L.paramCanvas.cssW, L.paramCanvas.cssH] }));
      check(`${vp.width}×${vp.height} 缩略图不显示 L(k) 截面`,
        L.sliceVisible === false, JSON.stringify({ sliceVisible: L.sliceVisible }));
    } else {
      check(`${vp.width}px 窄屏例外：允许纵向滚动但不横向溢出`,
        L.scrollW - L.innerW <= 1, JSON.stringify({ scrollW: L.scrollW, innerW: L.innerW }));
    }
  }

  check('1280×800 双图卡内画布高度 ≥ 300px',
    layout[1280].dataCanvas.cssH >= 300 && layout[1280].paramCanvas.cssH >= 300,
    JSON.stringify({ data: layout[1280].dataCanvas.cssH, param: layout[1280].paramCanvas.cssH }));

  // 高 DPI：deviceScaleFactor=2 时 backing store 应为 CSS 尺寸 ×2
  await setViewport(1280, 800, 2);
  const hidpi = await evaluate(`(() => {
    const c = document.getElementById('data-canvas');
    return { backing: [c.width, c.height], css: [c.clientWidth, c.clientHeight], dpr: window.devicePixelRatio };
  })()`);
  check('dpr=2 时画布 backing store = CSS 尺寸 ×2',
    hidpi.dpr === 2 && Math.abs(hidpi.backing[0] - hidpi.css[0] * 2) <= 2 && Math.abs(hidpi.backing[1] - hidpi.css[1] * 2) <= 2,
    JSON.stringify(hidpi));

  /* ---------------- 5b. 双击 / 放大演示层 ---------------- */
  await setViewport(1280, 800);
  await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    q('step-rail').querySelector('[data-step="step-1"]').click();
    if (q('status-pill').textContent.includes('下降中')) q('btn-play').click();
    return true;
  })()`);
  await sleep(300);

  const readCore = () => evaluate(`(() => ({
    k: document.getElementById('readout-k').textContent.trim(),
    b: document.getElementById('readout-b').textContent.trim(),
    alpha: document.getElementById('alpha-value').textContent.trim(),
    iter: document.getElementById('readout-iter').textContent.trim(),
    dataset: document.getElementById('dataset-select').value,
  }))()`);

  const beforeZoom = await readCore();
  await evaluate(`document.getElementById('zoom-data').click()`);
  await sleep(450);
  const zoomOpen = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const card = q('data-panel');
    const param = q('param-panel');
    const slice = q('slice-panel');
    const bar = card.querySelector('.zoom-bar');
    const canvases = [...card.querySelectorAll('canvas')].filter((c) => c.getClientRects().length > 0);
    const c = q('data-canvas');
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let nonBg = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] !== px[0] || px[i + 1] !== px[1] || px[i + 2] !== px[2] || px[i + 3] !== px[3]) nonBg += 1;
    }
    const sc = q('slice-canvas');
    const sp = sc.getContext('2d').getImageData(0, 0, sc.width, sc.height).data;
    let sliceNonBg = 0;
    for (let i = 0; i < sp.length; i += 4) {
      if (sp[i] !== sp[0] || sp[i + 1] !== sp[1] || sp[i + 2] !== sp[2] || sp[i + 3] !== sp[3]) sliceNonBg += 1;
    }
    return {
      zoomed: card.classList.contains('is-zoomed'),
      paramZoomed: param.classList.contains('is-zoomed'),
      backdropShown: q('zoom-backdrop').hidden === false,
      bodyClass: document.body.classList.contains('zoom-open'),
      barVisible: getComputedStyle(bar).display !== 'none',
      headVisible: getComputedStyle(card.querySelector('.card-head')).display !== 'none',
      legendVisible: getComputedStyle(q('data-legend')).display !== 'none',
      sliceVisible: getComputedStyle(slice).display !== 'none' && slice.getClientRects().length > 0,
      visibleCanvases: canvases.length,
      mainNonBgRatio: nonBg / (px.length / 4),
      sliceNonBgRatio: sliceNonBg / (sp.length / 4),
      readout: q('zoom-data-readout').textContent.trim(),
      role: card.getAttribute('role'),
      ariaModal: card.getAttribute('aria-modal'),
      focused: document.activeElement && document.activeElement.id,
      inert: ['.topbar', '.steps', '#readouts', '#controls'].map((sel) => {
        const el = document.querySelector(sel);
        return !!(el && el.inert);
      }),
      cardRect: [Math.round(card.getBoundingClientRect().width), Math.round(card.getBoundingClientRect().height)],
      windowRect: [innerWidth, innerHeight],
    };
  })()`);
  check('放大按钮 → 数据空间放大层：卡片全屏、遮罩显示、dialog 语义、背景 inert',
    zoomOpen.zoomed === true && zoomOpen.paramZoomed === false && zoomOpen.backdropShown === true &&
    zoomOpen.bodyClass === true && zoomOpen.focused === 'zoom-data-close' &&
    zoomOpen.role === 'dialog' && zoomOpen.ariaModal === 'true' &&
    zoomOpen.inert.every(Boolean) &&
    Math.abs(zoomOpen.cardRect[0] - zoomOpen.windowRect[0]) < 80,
    JSON.stringify({ zoomed: zoomOpen.zoomed, focused: zoomOpen.focused, inert: zoomOpen.inert, card: zoomOpen.cardRect }));
  check('放大层只保留大图 / L(k) 截面 / 播放条 / 关闭（标题与图例隐藏）',
    zoomOpen.barVisible === true && zoomOpen.headVisible === false && zoomOpen.legendVisible === false &&
    zoomOpen.sliceVisible === true && zoomOpen.visibleCanvases === 2 &&
    zoomOpen.readout.includes('k=') && zoomOpen.readout.includes('J='),
    JSON.stringify({ bar: zoomOpen.barVisible, head: zoomOpen.headVisible, legend: zoomOpen.legendVisible, slice: zoomOpen.sliceVisible, canvases: zoomOpen.visibleCanvases }));
  check('放大层主图与 L(k) 截面都完成绘制（非空白）',
    zoomOpen.mainNonBgRatio > 0.01 && zoomOpen.sliceNonBgRatio > 0.01,
    JSON.stringify({ main: zoomOpen.mainNonBgRatio, slice: zoomOpen.sliceNonBgRatio }));
  const afterOpen = await readCore();
  check('打开放大层不重置 (k, b, α, 数据集, 迭代)',
    JSON.stringify(afterOpen) === JSON.stringify(beforeZoom), JSON.stringify({ beforeZoom, afterOpen }));
  await screenshot('smoke-zoom-data-1280.png');

  // 放大层内的演示按钮生效，且底层读数带同步
  await evaluate(`document.getElementById('zoom-data-step').click()`);
  await sleep(350);
  const zoomStep = await evaluate(`(() => ({
    iter: document.getElementById('readout-iter').textContent.trim(),
    dj: document.getElementById('readout-dj').textContent.trim(),
    zoomReadout: document.getElementById('zoom-data-readout').textContent.trim(),
    k: document.getElementById('readout-k').textContent.trim(),
    zoomed: document.getElementById('data-panel').classList.contains('is-zoomed'),
  }))()`);
  check('放大层「单步」按钮生效，读数带与放大层数值同步',
    zoomStep.iter === '1' && zoomStep.dj !== '—' && zoomStep.zoomReadout.includes('k=' + zoomStep.k) && zoomStep.zoomed,
    JSON.stringify(zoomStep));

  await evaluate(`document.getElementById('zoom-data-close').click()`);
  await sleep(350);
  const zoomClosed = await evaluate(`(() => ({
    zoomed: document.getElementById('data-panel').classList.contains('is-zoomed'),
    backdropHidden: document.getElementById('zoom-backdrop').hidden,
    bodyClass: document.body.classList.contains('zoom-open'),
    sliceVisible: document.getElementById('slice-panel').getClientRects().length > 0,
    focused: document.activeElement && document.activeElement.id,
    scrollH: document.documentElement.scrollHeight,
    innerH: innerHeight,
  }))()`);
  check('关闭放大层：恢复单屏布局、解除遮罩与 inert、焦点归还',
    zoomClosed.zoomed === false && zoomClosed.backdropHidden === true && zoomClosed.bodyClass === false &&
    zoomClosed.sliceVisible === false && zoomClosed.focused === 'zoom-data' &&
    zoomClosed.scrollH <= zoomClosed.innerH + 1,
    JSON.stringify(zoomClosed));
  const afterClose = await readCore();
  check('关闭放大层不重置状态（迭代保留）',
    afterClose.iter === zoomStep.iter && afterClose.k === zoomStep.k,
    JSON.stringify({ zoomStep, afterClose }));

  // 双击参数图 → 只打开参数放大层（单画布、无 L(k)）
  await evaluate(`document.activeElement && document.activeElement.blur()`);
  const dblPoint = await evaluate(`(() => {
    const r = document.getElementById('param-canvas').getBoundingClientRect();
    return { x: r.left + r.width * 0.14, y: r.top + r.height * 0.16 };
  })()`);
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...dblPoint, button: 'left', buttons: 1, clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...dblPoint, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...dblPoint, button: 'left', buttons: 1, clickCount: 2 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...dblPoint, button: 'left', clickCount: 2 });
  await sleep(450);
  const dblZoom = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const card = q('param-panel');
    const canvases = [...card.querySelectorAll('canvas')].filter((c) => c.getClientRects().length > 0);
    return {
      paramZoomed: card.classList.contains('is-zoomed'),
      dataZoomed: q('data-panel').classList.contains('is-zoomed'),
      visibleCanvases: canvases.length,
      sliceVisible: q('slice-panel').getClientRects().length > 0,
      barVisible: getComputedStyle(card.querySelector('.zoom-bar')).display !== 'none',
    };
  })()`);
  check('双击参数图只打开参数放大层（单画布、无 L(k)、有播放条）',
    dblZoom.paramZoomed === true && dblZoom.dataZoomed === false &&
    dblZoom.visibleCanvases === 1 && dblZoom.sliceVisible === false && dblZoom.barVisible === true,
    JSON.stringify(dblZoom));
  await pressKey('Escape', 'Escape', 27);
  const escClosed = await evaluate(`(() => ({
    zoomed: document.getElementById('param-panel').classList.contains('is-zoomed'),
    focused: document.activeElement && document.activeElement.id,
    bodyClass: document.body.classList.contains('zoom-open'),
  }))()`);
  check('Esc 关闭放大层并归还焦点', escClosed.zoomed === false && escClosed.bodyClass === false &&
    (escClosed.focused === 'zoom-param' || escClosed.focused === 'param-canvas'), JSON.stringify(escClosed));

  // 播放中打开放大层：不中断、不重置；关闭后继续
  await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    q('step-rail').querySelector('[data-step="step-4"]').click();
    return true;
  })()`);
  await sleep(800);
  const playA = await evaluate(`document.getElementById('readout-iter').textContent.trim()`);
  await evaluate(`document.getElementById('zoom-param').click()`);
  await sleep(1000);
  const playB = await evaluate(`(() => ({
    iter: document.getElementById('readout-iter').textContent.trim(),
    pill: document.getElementById('status-pill').textContent.trim(),
    zoomed: document.getElementById('param-panel').classList.contains('is-zoomed'),
  }))()`);
  check('播放中打开放大层：不暂停、不重置，迭代继续',
    Number(playB.iter) > Number(playA) && playB.zoomed === true,
    JSON.stringify({ playA, playB }));
  await evaluate(`document.getElementById('zoom-param-close').click()`);
  await sleep(300);
  const playC = await evaluate(`(() => ({
    iter: document.getElementById('readout-iter').textContent.trim(),
    pill: document.getElementById('status-pill').textContent.trim(),
  }))()`);
  check('关闭放大层后仍保持同一轮迭代（未重置）',
    Number(playC.iter) >= Number(playB.iter), JSON.stringify({ playB, playC }));
  await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    if (q('status-pill').textContent.includes('下降中')) q('btn-play').click();
    return true;
  })()`);

  // 拖拽不误触发放大：拖动参数图当前点后立刻双击，应被抑制
  await evaluate(`document.getElementById('step-rail').querySelector('[data-step="step-1"]').click()`);
  await sleep(300);
  const dragPoint = await evaluate(`(async () => {
    const canvas = document.getElementById('param-canvas');
    canvas.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rect = canvas.getBoundingClientRect();
    const view = window.LG_PRESETS.datasets.find((d) => d.id === document.getElementById('dataset-select').value).view;
    const pv = window.LGUI.paramView;
    const p = pv.mapPoint(view, 0, 0);
    return { x: rect.left + (p.x / pv.W) * rect.width, y: rect.top + (p.y / pv.H) * rect.height };
  })()`);
  const dragEnd = { x: dragPoint.x + 70, y: dragPoint.y - 55 };
  const dragBefore = await readCore();
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...dragPoint, button: 'left', buttons: 1, clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...dragEnd, buttons: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...dragEnd, button: 'left', clickCount: 1 });
  await sleep(80);
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...dragEnd, button: 'left', buttons: 1, clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...dragEnd, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...dragEnd, button: 'left', buttons: 1, clickCount: 2 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...dragEnd, button: 'left', clickCount: 2 });
  await sleep(350);
  const dragGuard = await evaluate(`(() => ({
    zoomed: document.querySelector('.chart-card.is-zoomed') !== null,
    bodyClass: document.body.classList.contains('zoom-open'),
    k: document.getElementById('readout-k').textContent.trim(),
  }))()`);
  check('缩略图拖拽仍可用，拖后紧接双击不会误触发放大',
    dragGuard.zoomed === false && dragGuard.bodyClass === false && dragGuard.k !== dragBefore.k,
    JSON.stringify({ dragBefore, dragGuard }));

  /* ---------------- 6. 主页面内的三维粒子视图 ---------------- */
  await client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const layout2D = await evaluate(`(() => {
    const q = (id) => document.getElementById(id);
    const data = q('data-panel').getBoundingClientRect();
    const param = q('param-panel').getBoundingClientRect();
    const readouts = q('readouts').getBoundingClientRect();
    const controls = q('controls').getBoundingClientRect();
    return {
      sideBySide: Math.abs(data.top - param.top) <= 2 && Math.abs(data.width - param.width) <= 2 &&
        data.right <= param.left + 1,
      below: readouts.top >= Math.max(data.bottom, param.bottom) - 1 && controls.top >= readouts.bottom - 1,
    };
  })()`);
  check('二维：两图并排、读数带与控制条位于其下', layout2D.sideBySide && layout2D.below, JSON.stringify(layout2D));
  const switched = await evaluate(`(() => {
    const button = document.getElementById('show-particles');
    if (!button) return false;
    const url = location.href;
    button.click();
    const graph = document.getElementById('particle-canvas').getBoundingClientRect();
    const panel = document.getElementById('particle-controls').getBoundingClientRect();
    return url === location.href && !document.getElementById('particle-view').hidden &&
      document.getElementById('teaching-view').hidden && panel.left >= graph.right - 1 && panel.top < graph.bottom;
  })()`);
  check('主页面内切换三维视图，三维控件位于图右侧', switched);
  if (switched) {
  const particleState = () => evaluate(`(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rows = [...document.querySelectorAll('#particle-readouts .particle-cell')];
    return {
      round: document.getElementById('round').textContent,
      multi: document.getElementById('mode-multi').getAttribute('aria-pressed'),
      dataset: document.getElementById('particle-dataset').value,
      eta: Number(document.getElementById('rate-value').textContent),
      speeds: rows.map((row) => Number(row.dataset.speed)),
      lights: rows.map((row) => Number(row.dataset.light)),
      statuses: rows.map((row) => row.dataset.status),
      ks: rows.map((row) => Number(row.dataset.k)),
      bs: rows.map((row) => Number(row.dataset.b)),
      image: document.getElementById('particle-canvas').toDataURL(),
    };
  })()`);
  const particlePalette = () => evaluate(`(() => {
    const canvas = document.getElementById('particle-canvas');
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let white = 0;
    let yellow = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      if (r > 110 && Math.abs(r - g) < 20 && Math.abs(g - b) < 20) white += 1;
      if (r > 190 && g > 150 && b < 120 && r - b > 90) yellow += 1;
    }
    return { white, yellow };
  })()`);
  const clickParticle = (id) => evaluate(`document.getElementById('${id}').click()`);
  const setParticleEta = (value) => evaluate(`document.querySelector('[data-alpha="${value}"]').click()`);
  const resetAndStep = async (steps) => {
    await clickParticle('particle-reset');
    for (let i = 0; i < steps; i += 1) await clickParticle('particle-step');
    await sleep(650);
    return particleState();
  };

  const p_singleStart = await particleState();
  check('独立页默认单粒子、从 (0,0) 出发、尚未迭代',
    p_singleStart.multi === 'false' && p_singleStart.speeds.length === 1 && p_singleStart.round === '迭代 0' &&
    p_singleStart.speeds[0] === 0 && p_singleStart.ks[0] === 0 && p_singleStart.bs[0] === 0);
  const p_singlePalette = await particlePalette();
  check('网格为白色、粒子为黄色', p_singlePalette.white > 800 && p_singlePalette.yellow > 20, JSON.stringify(p_singlePalette));
  const meshBox = await evaluate(`(() => {
    const canvas = document.getElementById('particle-canvas');
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const box = { minX: canvas.width, maxX: -1, minY: canvas.height, maxY: -1, w: canvas.width, h: canvas.height };
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < canvas.width; x += 1) {
        const i = (y * canvas.width + x) * 4;
        if (d[i] > 110 && Math.abs(d[i] - d[i + 1]) < 20 && Math.abs(d[i + 1] - d[i + 2]) < 20) {
          box.minX = Math.min(box.minX, x); box.maxX = Math.max(box.maxX, x);
          box.minY = Math.min(box.minY, y); box.maxY = Math.max(box.maxY, y);
        }
      }
    }
    return box;
  })()`);
  const meshAspect = (meshBox.maxX - meshBox.minX) / (meshBox.maxY - meshBox.minY);
  check('网格呈扁圆形且完整落在画布内',
    meshAspect >= 1.3 && meshBox.minX > 4 && meshBox.minY > 4 && meshBox.maxX < meshBox.w - 4 && meshBox.maxY < meshBox.h - 4,
    JSON.stringify({ aspect: Number(meshAspect.toFixed(2)), ...meshBox }));
  await screenshot('particles-single.png');

  await clickParticle('mode-multi');
  const p_multiStart = await particleState();
  check('多粒子模式有 120 颗粒子', p_multiStart.multi === 'true' && p_multiStart.speeds.length === 120);
  await clickParticle('particle-step');
  await sleep(700);
  const p_multiStep = await particleState();
  const fasterIsBrighter = p_multiStep.speeds.every((s, i) => p_multiStep.speeds.every((t, j) =>
    s > t || p_multiStep.lights[i] <= p_multiStep.lights[j]));
  const lightSpread = Math.max(...p_multiStep.lights) - Math.min(...p_multiStep.lights);
  check('120 颗粒子同步走一步：步长各不相同，越快越亮',
    p_multiStep.round === '迭代 1' && new Set(p_multiStep.speeds).size >= 110 && fasterIsBrighter && lightSpread > 0.4,
    JSON.stringify({ round: p_multiStep.round, distinct: new Set(p_multiStep.speeds).size, lightSpread }));
  const p_baseline = await particleState();

  const particleOrigin = await evaluate(`(async () => {
    const canvas = document.getElementById('particle-canvas');
    canvas.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  const particleTarget = { x: particleOrigin.x + 74, y: particleOrigin.y - 34 };
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...particleOrigin, button: 'left', buttons: 1, clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...particleTarget, buttons: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...particleTarget, button: 'left', clickCount: 1 });
  const p_orbited = await particleState();
  const camRotated = await evaluate(`window.LGUI.particleView.camera()`);
  await clickParticle('view-reset');
  await sleep(200);
  const camAfterReset = await evaluate(`window.LGUI.particleView.camera()`);
  const p_resetParticleView = await particleState();
  await clickParticle('view-reset');
  await sleep(200);
  const p_secondReset = await particleState();
  const camBefore = camAfterReset;
  await screenshot('particles-multi.png');
  check('三维视图可鼠标旋转与复位，视角不影响迭代',
    p_orbited.image !== p_baseline.image && camRotated.yaw !== camBefore.yaw && camRotated.pitch !== camBefore.pitch &&
    JSON.stringify(camAfterReset) === JSON.stringify(camBefore) && p_secondReset.image === p_resetParticleView.image &&
    p_orbited.round === p_baseline.round,
    JSON.stringify({ changed: p_orbited.image !== p_baseline.image, stableReset: p_secondReset.image === p_resetParticleView.image,
      round: [p_orbited.round, p_baseline.round], origin: particleOrigin, camRotated, camAfterReset }));

  const axisPixels = await evaluate(`(() => {
    const canvas = document.getElementById('particle-canvas');
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const targets = { k: [0x83, 0xB9, 0xF8], b: [0x71, 0xCE, 0xBA], J: [0xC8, 0xAA, 0xF9] };
    const counts = { k: 0, b: 0, J: 0 };
    for (let i = 0; i < d.length; i += 4) {
      for (const name of Object.keys(targets)) {
        const t = targets[name];
        if (Math.abs(d[i] - t[0]) <= 6 && Math.abs(d[i + 1] - t[1]) <= 6 && Math.abs(d[i + 2] - t[2]) <= 6) counts[name] += 1;
      }
    }
    return counts;
  })()`);
  check('三维空间坐标系画出 k / b / J 三条轴', axisPixels.k > 12 && axisPixels.b > 12 && axisPixels.J > 12, JSON.stringify(axisPixels));

  const frameStats = await evaluate(`new Promise((resolve) => {
    const stamps = [];
    function sample(now) {
      stamps.push(now);
      if (stamps.length < 90) { requestAnimationFrame(sample); return; }
      const deltas = stamps.slice(1).map((t, i) => t - stamps[i]);
      resolve({ average: deltas.reduce((a, b) => a + b, 0) / deltas.length, worst: Math.max(...deltas) });
    }
    requestAnimationFrame(sample);
    const speed = document.getElementById('particle-speed');
    speed.value = '20';
    speed.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('particle-play').click();
  })`);
  await clickParticle('particle-play');
  await evaluate(`(() => {
    const speed = document.getElementById('particle-speed');
    speed.value = '6';
    speed.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  check('120 颗粒子连续播放时帧间隔稳定', frameStats.average < 45 && frameStats.worst < 120,
    JSON.stringify({ averageMs: Number(frameStats.average.toFixed(1)), worstMs: Number(frameStats.worst.toFixed(1)) }));

  await setParticleEta(0.002);
  const p_tiny = await resetAndStep(1);
  check('η=0.002：步长很小、亮度很暗',
    p_tiny.eta === 0.002 && Math.max(...p_tiny.speeds) < 0.05 && Math.max(...p_tiny.lights) < 0.4,
    JSON.stringify({ speeds: p_tiny.speeds, lights: p_tiny.lights }));
  await setParticleEta(0.23);
  const p_large = await resetAndStep(3);
  check('η=0.23：陡方向的粒子来回震荡，缓方向的粒子仍在下降',
    p_large.eta === 0.23 && p_large.statuses.includes('oscillating') && p_large.statuses.includes('descending'),
    JSON.stringify(p_large.statuses));
  await setParticleEta(0.3);
  const p_huge = await resetAndStep(6);
  const divergedCount = p_huge.statuses.filter((status) => status === 'diverged').length;
  check('η=0.30：陡方向的粒子发散并冻结', p_huge.eta === 0.3 && divergedCount >= 60,
    JSON.stringify({ diverged: divergedCount, total: p_huge.statuses.length }));
  await setParticleEta(0.1);
  const p_good = await resetAndStep(1);
  check('η=0.10：全部粒子下降', p_good.statuses.every((status) => status === 'descending'), JSON.stringify(p_good.statuses));

  await evaluate(`(() => {
    const select = document.getElementById('particle-dataset');
    select.value = 'noisy';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const p_noisy = await particleState();
  check('换数据集后重建曲面并回到第 0 次迭代',
    p_noisy.dataset === 'noisy' && p_noisy.round === '迭代 0' && p_noisy.image !== p_multiStep.image,
    JSON.stringify({ dataset: p_noisy.dataset, round: p_noisy.round }));

  await clickParticle('mode-single');
  const p_beforePlace = await particleState();
  const placeOrigin = await evaluate(`(() => {
    const rect = document.getElementById('particle-canvas').getBoundingClientRect();
    return { x: rect.left + rect.width * 0.42, y: rect.top + rect.height * 0.52 };
  })()`);
  const placeTarget = { x: placeOrigin.x + 40, y: placeOrigin.y - 26 };
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...placeOrigin, button: 'left', buttons: 1, clickCount: 1, modifiers: 8 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...placeTarget, buttons: 1, modifiers: 8 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...placeTarget, button: 'left', clickCount: 1, modifiers: 8 });
  const p_placed = await particleState();
  check('单粒子可 Shift + 拖动换起点',
    p_placed.multi === 'false' && p_placed.round === '迭代 0' &&
    (p_placed.ks[0] !== p_beforePlace.ks[0] || p_placed.bs[0] !== p_beforePlace.bs[0]),
    JSON.stringify({ before: [p_beforePlace.ks[0], p_beforePlace.bs[0]], after: [p_placed.ks[0], p_placed.bs[0]] }));

  await client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 850, deviceScaleFactor: 1, mobile: false });
  const mobileParticlePage = await evaluate(`document.documentElement.scrollWidth <= innerWidth`);
  check('390px 粒子页无横向滚动', mobileParticlePage);
  await client.send('Emulation.clearDeviceMetricsOverride');
  const back = await evaluate(`(() => {
    const lesson = document.getElementById('teaching-view');
    const particle = document.getElementById('particle-view');
    document.getElementById('show-teaching').click();
    return !lesson.hidden && particle.hidden && document.getElementById('readout-iter').textContent === '0';
  })()`);
  check('可切回二维教学，保留二维实验进度', back);
  }

  /* ---------------- 6.5 主页面白天 / 黑夜主题 ---------------- */
  await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate(`(() => {
    document.getElementById('show-teaching').click();
    const first = document.querySelector('#step-rail [data-step="step-1"]');
    if (first) first.click();
  })()`);
  await sleep(550);

  const readPageTheme = () => evaluate(`(() => {
    const root = document.documentElement;
    const cs = getComputedStyle(root);
    const bodyCS = getComputedStyle(document.body);
    const countCanvas = (id) => {
      const canvas = document.getElementById(id);
      const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let dark = 0;
      let light = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        if (r < 32 && g < 38 && b < 48) dark += 1;
        if (r > 232 && g > 236 && b > 240) light += 1;
      }
      return { dark, light, w: canvas.width, h: canvas.height };
    };
    const text = document.getElementById('step-text');
    const tc = getComputedStyle(text);
    const tag = document.getElementById('step-tag');
    const gc = getComputedStyle(tag);
    const banner = document.getElementById('step-copy');
    const bi = getComputedStyle(banner);
    return {
      theme: root.getAttribute('data-page-theme'),
      stored: localStorage.getItem('lg.pageTheme.v1'),
      api: window.LGUI && window.LGUI.pageTheme ? window.LGUI.pageTheme.getTheme() : null,
      apiFns: !!(window.LGUI && window.LGUI.pageTheme && typeof window.LGUI.pageTheme.setTheme === 'function' && typeof window.LGUI.pageTheme.normalizeTheme === 'function'),
      pressed: [...document.querySelectorAll('.theme-option')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.id),
      bgVar: cs.getPropertyValue('--bg-0').trim(),
      textVar: cs.getPropertyValue('--text-1').trim(),
      bodyBg: bodyCS.backgroundColor,
      cardBg: getComputedStyle(document.getElementById('data-panel')).backgroundImage,
      data: countCanvas('data-canvas'),
      param: countCanvas('param-canvas'),
      demo: {
        color: tc.color, weight: tc.fontWeight, size: tc.fontSize, lineHeight: tc.lineHeight,
        whiteSpace: tc.whiteSpace, overflow: tc.overflow, text: text.textContent.trim(),
        rectH: Math.round(text.getBoundingClientRect().height), clientH: text.clientHeight, scrollH: text.scrollHeight,
      },
      tag: { color: gc.color, bg: gc.backgroundColor, border: gc.borderColor },
      banner: { bg: bi.backgroundImage, borderLeft: bi.borderLeftColor, borderTop: bi.borderTopColor, shadow: bi.boxShadow },
    };
  })()`);

  const nightTheme = await readPageTheme();
  await screenshot('theme-night-1440.png');
  check('主页面默认黑夜：主题 API 就绪、选中「黑夜」、双画布为深色底',
    nightTheme.theme === 'night' && nightTheme.api === 'night' && nightTheme.apiFns && nightTheme.stored === null &&
    nightTheme.pressed.join(',') === 'theme-night' && nightTheme.bgVar === '#0A0F16' && nightTheme.textVar === '#E8EEF5' &&
    nightTheme.data.dark > 20000 && nightTheme.param.dark > 10000,
    JSON.stringify({ theme: nightTheme.theme, api: nightTheme.api, pressed: nightTheme.pressed, bgVar: nightTheme.bgVar, textVar: nightTheme.textVar, data: nightTheme.data, param: nightTheme.param }));
  check('黑夜演示文字：高亮正文 13px / 500、实心琥珀标签、可换行完整显示、暖色强调带',
    nightTheme.demo.color === 'rgb(232, 238, 245)' && nightTheme.demo.weight === '500' && nightTheme.demo.size === '13px' &&
    nightTheme.demo.whiteSpace === 'normal' && nightTheme.demo.overflow !== 'hidden' &&
    nightTheme.demo.scrollH <= nightTheme.demo.clientH + 1 && nightTheme.demo.rectH >= 19 &&
    nightTheme.demo.text.endsWith('数越小，线越贴合。') &&
    nightTheme.tag.bg === 'rgb(255, 183, 77)' && nightTheme.tag.color === 'rgb(22, 18, 10)' &&
    nightTheme.banner.borderLeft === 'rgb(255, 183, 77)' && nightTheme.banner.bg.includes('linear-gradient'),
    JSON.stringify({ demo: nightTheme.demo, tag: nightTheme.tag, banner: nightTheme.banner }));

  await evaluate(`document.getElementById('theme-day').click()`);
  await sleep(650);
  const dayTheme = await readPageTheme();
  await screenshot('theme-day-1440.png');
  check('切换白天：全页浅色 token / 卡片 / 双画布换色，选中「白天」并记忆',
    dayTheme.theme === 'day' && dayTheme.api === 'day' && dayTheme.stored === 'day' &&
    dayTheme.pressed.join(',') === 'theme-day' && dayTheme.bgVar === '#EEF3F8' && dayTheme.textVar === '#0F172A' &&
    dayTheme.bodyBg === 'rgb(238, 243, 248)' && dayTheme.cardBg.includes('rgba(255, 255, 255') &&
    dayTheme.data.light > 20000 && dayTheme.param.light > 10000,
    JSON.stringify({ theme: dayTheme.theme, api: dayTheme.api, stored: dayTheme.stored, pressed: dayTheme.pressed, bgVar: dayTheme.bgVar, textVar: dayTheme.textVar, bodyBg: dayTheme.bodyBg, cardBg: dayTheme.cardBg.slice(0, 110), data: dayTheme.data, param: dayTheme.param }));
  check('白天演示文字：同样高对比深色正文 + 深琥珀标签，强调带保持且完整显示',
    dayTheme.demo.color === 'rgb(15, 23, 42)' && dayTheme.demo.weight === '500' && dayTheme.demo.size === '13px' &&
    dayTheme.demo.whiteSpace === 'normal' && dayTheme.demo.overflow !== 'hidden' &&
    dayTheme.demo.scrollH <= dayTheme.demo.clientH + 1 && dayTheme.demo.rectH >= nightTheme.demo.rectH &&
    dayTheme.tag.bg === 'rgb(180, 83, 9)' && dayTheme.tag.color === 'rgb(255, 248, 237)' &&
    dayTheme.banner.borderLeft === 'rgb(217, 119, 6)' && dayTheme.banner.bg.includes('linear-gradient'),
    JSON.stringify({ demo: dayTheme.demo, tag: dayTheme.tag, banner: dayTheme.banner }));

  /* 白天下的进阶模态、放大层、三维视图也必须一起换色。 */
  await evaluate(`document.getElementById('open-nc').click()`);
  await sleep(550);
  const dayAdvanced = await evaluate(`(() => {
    const panel = document.getElementById('nc-panel');
    const cs = getComputedStyle(panel);
    const canvas = document.getElementById('nc-canvas');
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let light = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 232 && d[i + 1] > 236 && d[i + 2] > 240) light += 1;
    return { open: !panel.hidden, light, bg: cs.backgroundImage, color: cs.color };
  })()`);
  await screenshot('theme-day-advanced-1440.png');
  check('白天「有坑的曲面」：弹层与画布均为浅色，保留紫色语义强调',
    dayAdvanced.open && dayAdvanced.light > 5000 && dayAdvanced.bg.includes('rgba(250, 248, 255') && dayAdvanced.color === 'rgb(15, 23, 42)',
    JSON.stringify(dayAdvanced));
  await evaluate(`document.getElementById('nc-toggle').click()`);
  await sleep(350);

  await evaluate(`document.getElementById('zoom-data').click()`);
  await sleep(550);
  const dayZoom = await evaluate(`(() => {
    const panel = document.getElementById('data-panel');
    const cs = getComputedStyle(panel);
    const countLight = (id) => {
      const canvas = document.getElementById(id);
      const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let light = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 232 && d[i + 1] > 236 && d[i + 2] > 240) light += 1;
      return light;
    };
    return { zoomed: panel.classList.contains('is-zoomed'), dataLight: countLight('data-canvas'), sliceLight: countLight('slice-canvas'), bg: cs.backgroundImage };
  })()`);
  await screenshot('theme-day-zoom-1440.png');
  check('白天放大演示层：数据图、L(k) 截面与放大卡片全部为浅色',
    dayZoom.zoomed && dayZoom.dataLight > 20000 && dayZoom.sliceLight > 10000 && dayZoom.bg.includes('rgb(255, 255, 255)'),
    JSON.stringify(dayZoom));
  await evaluate(`document.getElementById('zoom-data-close').click()`);
  await sleep(350);

  const readParticleTheme = () => evaluate(`(() => {
    const canvas = document.getElementById('particle-canvas');
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let ink = 0, amber = 0, white = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 24) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      if (r > 110 && Math.abs(r - g) < 20 && Math.abs(g - b) < 20) white += 1;
      if (r > 120 && g > 50 && b < 120 && r - g > 20 && g - b > 15) amber += 1;
      if (r < 155 && g < 170 && b < 195 && Math.abs(r - g) < 45) ink += 1;
    }
    return {
      theme: document.documentElement.getAttribute('data-page-theme'),
      stageBg: getComputedStyle(document.querySelector('.particle-view .stage')).backgroundColor,
      controlsBg: getComputedStyle(document.getElementById('particle-controls')).backgroundImage,
      aria: canvas.getAttribute('aria-label'), ink, amber, white,
      round: document.getElementById('round').textContent,
    };
  })()`);
  await evaluate(`document.getElementById('show-particles').click()`);
  await sleep(750);
  const partDay = await readParticleTheme();
  await screenshot('theme-day-particles-1440.png');
  check('白天三维粒子实验：浅色观察舱 + 深灰蓝网格 + 琥珀粒子，画布色板已切换',
    partDay.theme === 'day' && partDay.stageBg === 'rgb(248, 250, 252)' && partDay.ink > 800 && partDay.amber > 20 && partDay.white < partDay.ink &&
    partDay.aria.includes('深灰蓝') && partDay.aria.includes('琥珀色'),
    JSON.stringify(partDay));

  await evaluate(`document.getElementById('theme-night').click()`);
  await sleep(700);
  const partNight = await readParticleTheme();
  check('三维视图内切回黑夜：立即重绘为白色网格 + 黄色粒子，不切视图、不重置迭代',
    partNight.theme === 'night' && partNight.stageBg === 'rgb(16, 22, 32)' && partNight.white > 800 && partNight.amber > 20 &&
    partNight.aria.includes('白色') && partNight.round === partDay.round,
    JSON.stringify(partNight));
  await evaluate(`document.getElementById('theme-day').click()`);
  await sleep(700);
  const partDayAgain = await readParticleTheme();
  check('三维视图内再次切到白天：网格缓存失效并重绘，日夜双向切换稳定',
    partDayAgain.theme === 'day' && partDayAgain.stageBg === 'rgb(248, 250, 252)' && partDayAgain.ink > 800 && partDayAgain.amber > 20 &&
    partDayAgain.round === partDay.round,
    JSON.stringify(partDayAgain));

  await evaluate(`document.getElementById('show-teaching').click()`);
  await sleep(450);
  let themeLoaded = client.waitFor('Page.loadEventFired', 20000);
  await client.send('Page.reload', { ignoreCache: true });
  await themeLoaded;
  await sleep(1000);
  const restoredDay = await readPageTheme();
  await screenshot('theme-day-restored-1440.png');
  check('刷新后直接恢复白天模式并记住选择，双画布仍为浅色且无黑夜闪烁残留',
    restoredDay.theme === 'day' && restoredDay.stored === 'day' && restoredDay.api === 'day' &&
    restoredDay.pressed.join(',') === 'theme-day' && restoredDay.bgVar === '#EEF3F8' &&
    restoredDay.data.light > 20000 && restoredDay.param.light > 10000,
    JSON.stringify({ theme: restoredDay.theme, stored: restoredDay.stored, pressed: restoredDay.pressed, data: restoredDay.data, param: restoredDay.param }));
  check('恢复白天后演示文字仍保持突出样式',
    restoredDay.demo.color === 'rgb(15, 23, 42)' && restoredDay.demo.weight === '500' &&
    restoredDay.tag.bg === 'rgb(180, 83, 9)' && restoredDay.demo.scrollH <= restoredDay.demo.clientH + 1,
    JSON.stringify({ demo: restoredDay.demo, tag: restoredDay.tag }));

  /* 设置层是独立的深色玻璃面板：白天背景下仍保留自己的玻璃配色与浅色文字。 */
  await evaluate(`document.getElementById('open-settings').click()`);
  await sleep(350);
  const dayGlass = await evaluate(`(() => {
    const view = document.getElementById('settings-view');
    const shell = document.getElementById('settings-shell');
    const scs = getComputedStyle(shell);
    const lede = document.getElementById('settings-desc');
    return {
      page: document.documentElement.getAttribute('data-page-theme'),
      open: !view.hidden,
      textVar: getComputedStyle(view).getPropertyValue('--text-1').trim(),
      ledeColor: getComputedStyle(lede).color,
      shellBg: scs.backgroundColor,
      blur: scs.backdropFilter || scs.webkitBackdropFilter || '',
      glassTheme: view.getAttribute('data-glass-theme') || 'abyss',
      glassName: document.getElementById('glass-theme-name').textContent.trim(),
    };
  })()`);
  await screenshot('theme-day-settings-1440.png');
  check('白天打开设置：主页面仍为白天，深色玻璃面板独立保留自己的配色与浅色正文',
    dayGlass.page === 'day' && dayGlass.open && dayGlass.textVar === '#E8EEF5' &&
    dayGlass.ledeColor === 'rgb(169, 183, 198)' && dayGlass.shellBg.startsWith('rgba(12, 18, 26,') &&
    dayGlass.blur.includes('blur(') && dayGlass.glassName === '深海蓝',
    JSON.stringify(dayGlass));
  await evaluate(`document.getElementById('glass-theme-amber').click()`);
  await sleep(350);
  const independent = await evaluate(`(() => ({
    page: document.documentElement.getAttribute('data-page-theme'),
    pageStored: localStorage.getItem('lg.pageTheme.v1'),
    glass: document.getElementById('settings-view').getAttribute('data-glass-theme'),
    glassStored: localStorage.getItem('lg.glassTheme.v1'),
  }))()`);
  await screenshot('theme-day-settings-amber-1440.png');
  check('主页面主题与玻璃配色互不覆盖：白天切玻璃为琥珀金，主页面仍保持白天',
    independent.page === 'day' && independent.pageStored === 'day' && independent.glass === 'amber' && independent.glassStored === 'amber',
    JSON.stringify(independent));
  await evaluate(`document.getElementById('close-settings').click()`);
  await sleep(350);

  /* 存储被篡改 / 清理不彻底：安全回退默认黑夜。 */
  await evaluate(`localStorage.setItem('lg.pageTheme.v1', 'neon-unknown')`);
  themeLoaded = client.waitFor('Page.loadEventFired', 20000);
  await client.send('Page.reload', { ignoreCache: true });
  await themeLoaded;
  await sleep(950);
  const fallbackTheme = await readPageTheme();
  check('非法主题记忆安全回退黑夜，不抛错、不影响 API',
    fallbackTheme.theme === 'night' && fallbackTheme.api === 'night' && fallbackTheme.pressed.join(',') === 'theme-night' &&
    fallbackTheme.data.dark > 20000,
    JSON.stringify({ theme: fallbackTheme.theme, api: fallbackTheme.api, pressed: fallbackTheme.pressed, dataDark: fallbackTheme.data.dark }));

  /* 390px 白天：完整换色、不横向溢出，突出文案可换行阅读。 */
  await evaluate(`document.getElementById('theme-day').click()`);
  await sleep(450);
  await client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(550);
  const mobileDay = await evaluate(`(() => {
    const text = document.getElementById('step-text');
    const tc = getComputedStyle(text);
    const rect = text.getBoundingClientRect();
    const banner = document.getElementById('step-copy').getBoundingClientRect();
    return {
      theme: document.documentElement.getAttribute('data-page-theme'),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      textColor: tc.color, weight: tc.fontWeight, size: tc.fontSize, whiteSpace: tc.whiteSpace,
      textH: Math.round(rect.height), bannerLeft: Math.round(banner.left), bannerRight: Math.round(banner.right), viewport: innerWidth,
      clipped: text.scrollHeight > text.clientHeight + 1 || text.scrollWidth > text.clientWidth + 1,
      fullText: text.textContent.trim().endsWith('数越小，线越贴合。'),
    };
  })()`);
  const mobileShot = await client.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(ARTIFACTS, 'theme-day-mobile-390.png'), Buffer.from(mobileShot.data, 'base64'));
  check('390px 白天模式：无横向溢出，高亮演示文字自动多行完整可读',
    mobileDay.theme === 'day' && mobileDay.overflowX <= 1 && mobileDay.textColor === 'rgb(15, 23, 42)' &&
    mobileDay.weight === '500' && mobileDay.size === '13px' && mobileDay.whiteSpace === 'normal' && mobileDay.textH >= 60 &&
    !mobileDay.clipped && mobileDay.fullText && mobileDay.bannerLeft >= 0 && mobileDay.bannerRight <= mobileDay.viewport + 1,
    JSON.stringify(mobileDay));
  await client.send('Emulation.clearDeviceMetricsOverride');

  /* ---------------- 7. 离线 / 控制台 ---------------- */
  const remote = requests.filter((u) => !u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('blob:'));
  check('离线可开：所有请求都是本地 file://（除视频链接无外部依赖）', remote.length === 0, JSON.stringify({ total: requests.length, remote }));
  check('无资源加载失败', failedRequests.length === 0, JSON.stringify(failedRequests));
  check('控制台无 error / 无未捕获异常', errors.length === 0, JSON.stringify(errors.slice(0, 5)));
  check('本地请求数 ≥ 11（html + css + 10 个脚本）', requests.length >= 11, String(requests.length));

  /* ---------------- 汇总 ---------------- */
  const failed = checks.filter((c) => !c.ok);
  const summary = {
    generatedAt: new Date().toISOString(),
    page: PAGE_URL,
    browser: session.browser,
    total: checks.length,
    passed: checks.length - failed.length,
    failed: failed.length,
    checks,
    requests,
    errors,
  };
  fs.writeFileSync(path.join(ARTIFACTS, 'smoke-result.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');

  console.log(`\n冒烟结果：${summary.passed}/${summary.total} 通过，失败 ${summary.failed}。`);
  if (failed.length) {
    for (const f of failed) console.log(` - FAIL: ${f.name} ${f.detail}`);
  }
  console.log(`证据：tests/artifacts/smoke-result.json + 截图`);

  ws.close();
  child.kill();
  await sleep(800);
  if (!KEEP) {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* 浏览器尚未完全退出，忽略 */ }
  }
  process.exitCode = failed.length === 0 ? 0 : 1;
}

main().catch((err) => {
  console.error(`冒烟失败：${err.stack || err.message}`);
  process.exitCode = 1;
});
