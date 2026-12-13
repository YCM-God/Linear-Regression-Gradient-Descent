/**
 * 主演示器三维粒子视图的渲染与控件。
 *
 * 数值全部来自 particleModel.js（纯函数）与 kernel.js（与 src/lib 同源）；
 * 这里只负责画布、动画与交互，不做任何数值判断。
 */
(function () {
  'use strict';

  var K = window.LG_KERNEL;
  var PROJ = window.LG_PROJECTION;
  var M = window.GD_PARTICLES;

  var ALPHA_MIN = 0.0005;
  var ALPHA_MAX = 0.5;
  var SLIDER_MAX = 1000;
  var MULTI_COUNT = 120;
  var VIEW = { yaw: 1.12, pitch: 0.76, hScale: 0.44, persp: 0.12 };
  var MOVE_MS = 520;
  var STATUS_TEXT = { idle: '待命', descending: '下降', oscillating: '震荡', converged: '已收敛', diverged: '发散' };

  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  var canvas = $('particle-canvas');
  var ctx = canvas.getContext('2d');
  var mesh = document.createElement('canvas');
  var meshCtx = mesh.getContext('2d');
  var camera = PROJ.makeCamera(VIEW);
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  var field = null;
  var particles = [];
  var cells = [];
  var mode = 'single';
  var datasetId = 'clean';
  var eta = 0.1;
  var speed = 6;
  var iteration = 0;
  var playing = false;
  var transition = null;
  var timer = 0;
  var drag = null;
  var width = 0;
  var height = 0;
  var ratio = 1;
  var meshDirty = true;
  var frameId = 0;
  var visible = false;
  var scene = $('particle-view');

  function optimum(points) {
    var n = points.length;
    var sx = 0;
    var sy = 0;
    var sxx = 0;
    var sxy = 0;
    for (var i = 0; i < n; i += 1) {
      sx += points[i].x;
      sy += points[i].y;
      sxx += points[i].x * points[i].x;
      sxy += points[i].x * points[i].y;
    }
    var k = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    return { k: k, b: (sy - k * sx) / n };
  }

  /** 用当前数据集的真实损失建场：碗沿是过默认起点 (0,0) 的等高线。 */
  function buildField(id) {
    var ds = K.generateDataset(id);
    var center = optimum(ds.points);
    var bottom = K.loss(center.k, center.b, ds.points);
    field = M.createField({
      loss: function (k, b) { return K.loss(k, b, ds.points); },
      gradient: function (k, b) { return K.gradient(k, b, ds.points); },
      center: center,
      delta: K.loss(0, 0, ds.points) - bottom,
    });
    meshDirty = true;
  }

  function seedParticles() {
    var starts = mode === 'multi' ? field.seeds(MULTI_COUNT) : [{ k: 0, b: 0 }];
    particles = starts.map(function (start, i) { return field.createParticle(start, i + 1); });
    iteration = 0;
    transition = null;
  }

  function project(k, b, loss) {
    return PROJ.project(camera, field.view, field.zRange, k, b, loss);
  }

  /** 三个参照面与曲面共用同一组 (k, b, J) 坐标和相机。 */
  function drawSpace() {
    var k = field.view.kRange;
    var b = field.view.bRange;
    var z = field.zRange;
    var center = field.center;
    var backK = project(k[0], center.b, z[0]).depth > project(k[1], center.b, z[0]).depth ? k[0] : k[1];
    var backB = project(center.k, b[0], z[0]).depth > project(center.k, b[1], z[0]).depth ? b[0] : b[1];

    function segment(a, end) {
      var from = project(a[0], a[1], a[2]);
      var to = project(end[0], end[1], end[2]);
      meshCtx.moveTo(from.x, from.y);
      meshCtx.lineTo(to.x, to.y);
    }

    meshCtx.beginPath();
    for (var i = 0; i <= 8; i += 1) {
      var ki = k[0] + (k[1] - k[0]) * i / 8;
      var bi = b[0] + (b[1] - b[0]) * i / 8;
      segment([ki, b[0], z[0]], [ki, b[1], z[0]]);
      segment([k[0], bi, z[0]], [k[1], bi, z[0]]);
      segment([ki, backB, z[0]], [ki, backB, z[1]]);
      segment([backK, bi, z[0]], [backK, bi, z[1]]);
    }
    for (var level = 1; level <= 4; level += 1) {
      var heightAt = z[0] + (z[1] - z[0]) * level / 4;
      segment([k[0], backB, heightAt], [k[1], backB, heightAt]);
      segment([backK, b[0], heightAt], [backK, b[1], heightAt]);
    }
    meshCtx.lineWidth = 0.9;
    meshCtx.strokeStyle = '#2A3B52';
    meshCtx.stroke();

    var origin = project(k[0], b[0], z[0]);
    var axes = [
      { point: project(k[1], b[0], z[0]), name: 'k', color: '#83B9F8' },
      { point: project(k[0], b[1], z[0]), name: 'b', color: '#71CEBA' },
      { point: project(k[0], b[0], z[1]), name: 'J', color: '#C8AAF9' },
    ];
    axes.forEach(function (axis) {
      var end = axis.point;
      meshCtx.strokeStyle = axis.color;
      meshCtx.fillStyle = axis.color;
      meshCtx.lineWidth = 1.8;
      if (Math.hypot(end.x - origin.x, end.y - origin.y) > 4) {
        window.LG_CANVAS.arrow(meshCtx, origin.x, origin.y, end.x, end.y, 9, 6);
      }
      window.LG_CANVAS.text(meshCtx, axis.name, clamp(end.x + 8, 10, width - 13), clamp(end.y - 8, 14, height - 8), {
        size: 14, weight: '700', color: axis.color, stroke: '#101620',
      });
    });
  }

  function fitSpace() {
    camera.cx = 0;
    camera.cy = 0;
    camera.scale = 1;
    var vertices = [];
    field.view.kRange.forEach(function (k) {
      field.view.bRange.forEach(function (b) {
        field.zRange.forEach(function (z) { vertices.push(project(k, b, z)); });
      });
    });
    var xs = vertices.map(function (p) { return p.x; });
    var ys = vertices.map(function (p) { return p.y; });
    var minX = Math.min.apply(null, xs);
    var maxX = Math.max.apply(null, xs);
    var minY = Math.min.apply(null, ys);
    var maxY = Math.max.apply(null, ys);
    camera.scale = Math.min((width - 48) / (maxX - minX), (height - 48) / (maxY - minY));
    camera.cx = (width - (minX + maxX) * camera.scale) / 2;
    camera.cy = (height - (minY + maxY) * camera.scale) / 2;
  }

  function drawMesh() {
    meshCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
    meshCtx.clearRect(0, 0, width, height);
    fitSpace();
    drawSpace();
    meshCtx.lineJoin = 'round';
    meshCtx.lineWidth = 0.8;

    var near = Infinity;
    var far = -Infinity;
    field.rim.forEach(function (p) {
      var s = project(p.k, p.b, p.loss);
      near = Math.min(near, s.depth);
      far = Math.max(far, s.depth);
    });
    var span = Math.max(1e-9, far - near);

    field.lines.forEach(function (line) {
      var sum = 0;
      meshCtx.beginPath();
      line.points.forEach(function (p, i) {
        var s = project(p.k, p.b, p.loss);
        sum += s.depth;
        if (i === 0) meshCtx.moveTo(s.x, s.y);
        else meshCtx.lineTo(s.x, s.y);
      });
      // 远处的网线略暗，碗的纵深才读得出来。
      var depth = (sum / line.points.length - near) / span;
      meshCtx.strokeStyle = 'rgba(255,255,255,' + (0.8 - 0.36 * depth).toFixed(3) + ')';
      meshCtx.stroke();
    });

    meshCtx.beginPath();
    field.rim.forEach(function (p, i) {
      var s = project(p.k, p.b, p.loss);
      if (i === 0) meshCtx.moveTo(s.x, s.y);
      else meshCtx.lineTo(s.x, s.y);
    });
    meshCtx.closePath();
    meshCtx.lineWidth = 1.4;
    meshCtx.strokeStyle = 'rgba(255,255,255,.95)';
    meshCtx.stroke();
    meshDirty = false;
  }

  function drawTrail(item) {
    var p = item.p;
    if (p.trail.length < 2) return;
    var multi = mode === 'multi';
    var points = p.trail.slice(0, -1).concat([{ k: item.k, b: item.b, loss: item.loss }]);
    ctx.beginPath();
    points.forEach(function (q, i) {
      var s = project(q.k, q.b, q.loss);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = multi ? 1 : 1.3;
    ctx.strokeStyle = multi ? 'rgba(255,214,84,.3)' : 'rgba(255,214,84,.5)';
    ctx.stroke();
    ctx.setLineDash([]);

    // 这一步：高亮线从上一个位置连到当前位置；单粒子时再标出空心圈。
    var previous = p.trail[p.trail.length - 2];
    var from = project(previous.k, previous.b, previous.loss);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(item.screen.x, item.screen.y);
    ctx.lineWidth = multi ? 1.4 : 2.2;
    ctx.strokeStyle = 'rgba(255,226,110,' + ((multi ? 0.22 : 0.35) + (multi ? 0.45 : 0.6) * p.light).toFixed(3) + ')';
    ctx.stroke();
    if (!multi) {
      ctx.beginPath();
      ctx.arc(from.x, from.y, 4, 0, 2 * Math.PI);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#ffe27a';
      ctx.stroke();
    }
  }

  function drawDot(item, now) {
    var p = item.p;
    var s = item.screen;
    var single = mode === 'single';
    var radius = single ? 6.5 : 3.2;
    var flicker = p.status === 'oscillating' && (playing || transition) && !reducedMotion.matches
      ? 0.55 + 0.45 * Math.sin(now / 55)
      : 1;
    var halo = radius + (single ? 6 : 3) + (single ? 16 : 9) * p.light;
    var glow = ctx.createRadialGradient(s.x, s.y, radius / 2, s.x, s.y, halo);
    glow.addColorStop(0, 'rgba(255,214,54,' + ((single ? 0.62 : 0.5) * p.light * flicker).toFixed(3) + ')');
    glow.addColorStop(1, 'rgba(255,214,54,0)');
    ctx.beginPath();
    ctx.arc(s.x, s.y, halo, 0, 2 * Math.PI);
    ctx.fillStyle = glow;
    ctx.fill();

    ctx.globalAlpha = flicker;
    ctx.beginPath();
    ctx.arc(s.x, s.y, radius, 0, 2 * Math.PI);
    ctx.fillStyle = 'hsl(48, 96%, ' + (30 + 48 * p.light) + '%)';
    ctx.strokeStyle = '#17120a';
    ctx.lineWidth = single ? 1.5 : 1;
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function moveDuration() {
    return Math.min(MOVE_MS, 800 / speed);
  }

  function draw(now) {
    frameId = 0;
    if (meshDirty) drawMesh();
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(mesh, 0, 0, width, height);

    var t = transition ? clamp((now - transition.start) / moveDuration(), 0, 1) : 1;
    var items = particles.map(function (p, i) {
      var from = transition ? transition.previous[i] : p;
      var k = from.k + (p.k - from.k) * t;
      var b = from.b + (p.b - from.b) * t;
      var loss = field.loss(k, b);
      return { p: p, k: k, b: b, loss: loss, screen: project(k, b, loss) };
    });
    items.sort(function (a, b) { return b.screen.depth - a.screen.depth; });
    items.forEach(drawTrail);
    items.forEach(function (item) { drawDot(item, now); });

    var flickering = playing && !reducedMotion.matches && particles.some(function (p) { return p.status === 'oscillating'; });
    if ((transition && t < 1) || flickering) requestDraw();
    else transition = null;
  }

  function requestDraw() {
    if (visible && !frameId) frameId = requestAnimationFrame(draw);
  }

  function fmt(value) {
    if (value === 0) return '0';
    return value < 0.001 ? value.toExponential(2) : value.toFixed(3);
  }

  function buildCells() {
    var host = $('particle-readouts');
    host.dataset.mode = mode;
    cells = particles.map(function (p) {
      var cell = document.createElement('span');
      cell.className = 'particle-cell';
      cell.dataset.id = String(p.id);
      return cell;
    });
    host.replaceChildren.apply(host, cells);
  }

  /** 每格一颗粒子：格子越亮，这一步走得越远。只更新变化的属性，不重建 DOM。 */
  function updateReadouts() {
    $('round').textContent = '迭代 ' + iteration;
    if (cells.length !== particles.length) buildCells();
    var fastest = 0;
    var slowest = Infinity;
    var total = 0;
    var converged = 0;
    var diverged = 0;
    particles.forEach(function (p, i) {
      var cell = cells[i];
      cell.dataset.speed = String(p.speed);
      cell.dataset.light = String(p.light);
      cell.dataset.status = p.status;
      cell.dataset.loss = String(p.loss);
      cell.dataset.k = p.k.toFixed(3);
      cell.dataset.b = p.b.toFixed(3);
      cell.style.setProperty('--light', p.light.toFixed(3));
      fastest = Math.max(fastest, p.speed);
      slowest = Math.min(slowest, p.speed);
      total += p.speed;
      if (p.status === 'converged') converged += 1;
      if (p.status === 'diverged') diverged += 1;
    });
    $('particle-summary').textContent = particles.length + ' 颗 · 最快步长 ' + fmt(fastest) +
      ' · 最慢 ' + fmt(slowest === Infinity ? 0 : slowest) + ' · 平均 ' + fmt(total / particles.length) +
      ' · 已收敛 ' + converged + ' · 发散 ' + diverged;
  }

  function advance() {
    var before = particles.slice();
    var moved = false;
    particles = particles.map(function (p) {
      var next = field.step(p, eta);
      if (next !== p) moved = true;
      return next;
    });
    if (!moved) return false;
    iteration += 1;
    transition = reducedMotion.matches ? null : { start: performance.now(), previous: before };
    updateReadouts();
    requestDraw();
    return true;
  }

  function stop() {
    playing = false;
    window.clearTimeout(timer);
    $('particle-play').textContent = '播放';
    $('particle-step').disabled = false;
  }

  function tick() {
    if (!advance()) {
      stop();
      return;
    }
    if (playing) timer = window.setTimeout(tick, 1000 / speed);
  }

  function togglePlay() {
    if (playing) {
      stop();
      return;
    }
    playing = true;
    $('particle-play').textContent = '暂停';
    $('particle-step').disabled = true;
    tick();
  }

  function resetParticles() {
    stop();
    seedParticles();
    updateReadouts();
    requestDraw();
  }

  function setMode(next) {
    if (next === mode) return;
    mode = next;
    $('mode-single').setAttribute('aria-pressed', String(mode === 'single'));
    $('mode-multi').setAttribute('aria-pressed', String(mode === 'multi'));
    resetParticles();
  }

  function setEta(value) {
    eta = value;
    $('particle-rate').value = String(Math.round(SLIDER_MAX * Math.log(value / ALPHA_MIN) / Math.log(ALPHA_MAX / ALPHA_MIN)));
    $('rate-value').textContent = value < 0.01 ? value.toFixed(4) : value.toFixed(3);
    scene.querySelectorAll('[data-alpha]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(Math.abs(Number(button.dataset.alpha) - value) < 1e-9));
    });
  }

  function adjustView(yaw, pitch) {
    camera.yaw = (camera.yaw + yaw) % (2 * Math.PI);
    camera.pitch = clamp(camera.pitch + pitch, 0.18, Math.PI / 2);
    meshDirty = true;
    requestDraw();
  }

  function resetView() {
    camera.yaw = VIEW.yaw;
    camera.pitch = VIEW.pitch;
    meshDirty = true;
    requestDraw();
  }

  /** 把指针位置换算成曲面参数：高度未知，先用粒子当前损失迭代几次。 */
  function placeAt(event) {
    var rect = canvas.getBoundingClientRect();
    var x = ((event.clientX - rect.left) / (rect.width || 1)) * width;
    var y = ((event.clientY - rect.top) / (rect.height || 1)) * height;
    var particle = particles[0];
    var heightGuess = particle.loss;
    var k = particle.k;
    var b = particle.b;
    for (var i = 0; i < 4; i += 1) {
      var hit = PROJ.unproject(camera, field.view, field.zRange, x, y, heightGuess);
      k = hit.k;
      b = hit.b;
      heightGuess = field.loss(k, b);
    }
    particles = [field.place(particle, k, b)];
    iteration = 0;
    transition = null;
    stop();
    updateReadouts();
    requestDraw();
  }

  function resize() {
    if (!visible) return;
    var rect = canvas.getBoundingClientRect();
    if (rect.width <= 48 || rect.height <= 48) return;
    width = rect.width;
    height = rect.height;
    ratio = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = mesh.width = Math.max(1, Math.round(width * ratio));
    canvas.height = mesh.height = Math.max(1, Math.round(height * ratio));
    meshDirty = true;
    requestDraw();
  }

  canvas.addEventListener('pointerdown', function (event) {
    if (event.button !== 0 || drag) return;
    if (event.shiftKey && mode === 'single') {
      drag = { id: event.pointerId, kind: 'place' };
      placeAt(event);
    } else {
      drag = { id: event.pointerId, kind: 'orbit', x: event.clientX, y: event.clientY };
    }
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('is-dragging');
  });

  canvas.addEventListener('pointermove', function (event) {
    if (!drag || event.pointerId !== drag.id) return;
    if (drag.kind === 'place') {
      placeAt(event);
      return;
    }
    adjustView((event.clientX - drag.x) * 0.011, (drag.y - event.clientY) * 0.009);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });

  function endDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    drag = null;
    canvas.classList.remove('is-dragging');
  }
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (name) {
    canvas.addEventListener(name, endDrag);
  });

  canvas.addEventListener('dblclick', resetView);
  canvas.addEventListener('keydown', function (event) {
    var turns = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.09], ArrowDown: [0, -0.09] };
    var move = turns[event.key];
    if (!move) return;
    event.preventDefault();
    adjustView(move[0], move[1]);
  });

  $('particle-readouts').addEventListener('mouseover', function (event) {
    var cell = event.target.closest('.particle-cell');
    if (!cell) return;
    $('particle-detail').textContent = '粒子 ' + cell.dataset.id + ' · 步长 ' + fmt(Number(cell.dataset.speed)) +
      ' · 损失 ' + fmt(Number(cell.dataset.loss)) + ' · 亮度 ' + Math.round(Number(cell.dataset.light) * 100) + '%' +
      ' · ' + STATUS_TEXT[cell.dataset.status];
  });

  $('mode-single').addEventListener('click', function () { setMode('single'); });
  $('mode-multi').addEventListener('click', function () { setMode('multi'); });
  $('particle-play').addEventListener('click', togglePlay);
  $('particle-step').addEventListener('click', function () { if (!playing) advance(); });
  $('particle-reset').addEventListener('click', resetParticles);
  $('view-reset').addEventListener('click', resetView);
  $('particle-dataset').addEventListener('change', function (event) {
    datasetId = event.target.value;
    buildField(datasetId);
    resetParticles();
  });
  $('particle-rate').addEventListener('input', function (event) {
    setEta(ALPHA_MIN * Math.pow(ALPHA_MAX / ALPHA_MIN, Number(event.target.value) / SLIDER_MAX));
  });
  $('particle-speed').addEventListener('input', function (event) {
    speed = Number(event.target.value);
    $('particle-speed-value').textContent = String(speed);
  });
  scene.querySelectorAll('[data-alpha]').forEach(function (button) {
    button.addEventListener('click', function () { setEta(Number(button.dataset.alpha)); });
  });

  document.addEventListener('keydown', function (event) {
    if (!visible || event.defaultPrevented) return;
    var tag = event.target && event.target.tagName;
    if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === ' ') {
      event.preventDefault();
      togglePlay();
    } else if (event.key === 's' || event.key === 'S') {
      event.preventDefault();
      if (!playing) advance();
    } else if (event.key === 'r' || event.key === 'R') {
      event.preventDefault();
      resetParticles();
    }
  });

  buildField(datasetId);
  seedParticles();
  setEta(eta);
  updateReadouts();
  function setVisible(value) {
    if (value === visible) return;
    visible = value;
    if (visible) {
      resize();
    } else {
      stop();
      transition = null;
      if (frameId) cancelAnimationFrame(frameId);
      frameId = 0;
      if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
      drag = null;
      canvas.classList.remove('is-dragging');
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && visible) stop();
  });
  new ResizeObserver(resize).observe(canvas);
  window.LGUI.particleView = {
    setVisible: setVisible,
    camera: function () {
      return { yaw: camera.yaw, pitch: camera.pitch, cx: camera.cx, cy: camera.cy, scale: camera.scale };
    },
  };
})();
