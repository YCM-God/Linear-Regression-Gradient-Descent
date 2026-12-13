/**
 * 粒子场模型（纯函数，不碰 DOM）。
 *
 * 把「损失曲面」限制在一只碗里：椭圆取过默认起点 (0,0) 的那条等高线，
 * 所以碗沿是水平的；网格是按 (k, b) 真实尺度铺的正方形格子，边长 = 长径 / 75。
 * 粒子每轮走 Δθ = −η∇J，亮度由这一步走了多远决定，所有粒子共用同一把标尺。
 *
 * 浏览器里挂在 window.GD_PARTICLES，Node 测试里用 module.exports 取同一份代码。
 */
var GD_PARTICLES = (function () {
  'use strict';

  var CELL_RATIO = 1 / 75;
  // 起点按向日葵排布铺满碗内：离碗底远的粒子起步快、亮，近的起步慢、暗。
  var SEED_RADIUS = 0.94;
  var GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
  var PLACE_RADIUS = 0.98;
  var ESCAPE_RADIUS = 2.2;
  var CONVERGED_GRADIENT = 1e-8;
  var MIN_LIGHT = 0.26;
  var REFERENCE_ETA = 0.1;
  var TRAIL_LIMIT = 60;

  /**
   * @param {{loss: function(number, number): number,
   *          gradient: function(number, number): {dk: number, db: number},
   *          center: {k: number, b: number}, delta: number}} spec
   *   loss / gradient：真实损失与梯度；center：最低点；delta：碗沿比碗底高多少。
   */
  function createField(spec) {
    var loss = spec.loss;
    var gradient = spec.gradient;
    var center = { k: spec.center.k, b: spec.center.b };
    var delta = spec.delta;
    if (!(delta > 0)) throw new RangeError('delta 必须为正数');

    // 二次型的二阶导是常数，用梯度差分取一次即可。
    var curvatureK = (gradient(center.k + 1, center.b).dk - gradient(center.k - 1, center.b).dk) / 2;
    var curvatureB = (gradient(center.k, center.b + 1).db - gradient(center.k, center.b - 1).db) / 2;
    var radiusK = Math.sqrt(2 * delta / curvatureK);
    var radiusB = Math.sqrt(2 * delta / curvatureB);
    var extent = Math.max(radiusK, radiusB);
    var diameter = 2 * extent;
    var cell = diameter * CELL_RATIO;

    function point(k, b) {
      return { k: k, b: b, loss: loss(k, b) };
    }

    function radius(k, b) {
      return Math.hypot((k - center.k) / radiusK, (b - center.b) / radiusB);
    }

    function inside(k, b) {
      return radius(k, b) <= 1 + 1e-9;
    }

    function rimPoint(theta, scale) {
      return point(center.k + radiusK * scale * Math.cos(theta), center.b + radiusB * scale * Math.sin(theta));
    }

    var rim = [];
    for (var i = 0; i < 240; i += 1) rim.push(rimPoint((i * Math.PI) / 120, 1));

    var lines = [];
    [['k', radiusK, radiusB], ['b', radiusB, radiusK]].forEach(function (entry) {
      var axis = entry[0];
      var stepRadius = entry[1];
      var chordRadius = entry[2];
      var count = Math.floor(stepRadius / cell);
      for (var n = -count; n <= count; n += 1) {
        var offset = n * cell;
        var half = chordRadius * Math.sqrt(Math.max(0, 1 - (offset / stepRadius) ** 2));
        if (half < cell / 4) continue;
        var steps = Math.max(2, Math.ceil((2 * half) / (cell / 2)));
        var points = [];
        for (var s = 0; s <= steps; s += 1) {
          var along = -half + (2 * half * s) / steps;
          points.push(axis === 'k' ? point(center.k + offset, center.b + along) : point(center.k + along, center.b + offset));
        }
        lines.push({ axis: axis, points: points });
      }
    });

    var rimGradient = rim.reduce(function (max, p) {
      var g = gradient(p.k, p.b);
      return Math.max(max, Math.hypot(g.dk, g.db));
    }, 0);
    // 亮度标尺：碗沿最快粒子在 η = 0.10 时的步长记为满格，所有粒子共用。
    var speedCap = REFERENCE_ETA * rimGradient;

    /** 步长 → 亮度。与步长成正比，到满格封顶；静止时最暗但仍看得见。 */
    function brightness(speed) {
      return MIN_LIGHT + (1 - MIN_LIGHT) * Math.min(1, Math.max(0, speed) / speedCap);
    }

    function createParticle(at, id) {
      var p = point(at.k, at.b);
      return {
        id: id, k: p.k, b: p.b, loss: p.loss, speed: 0, light: brightness(0), status: 'idle',
        dx: 0, dy: 0, trail: [p], steps: 0,
      };
    }

    /** 走一步；不修改传入的粒子。发散后冻结并保留完整轨迹。 */
    function step(particle, eta) {
      if (particle.status === 'converged' || particle.status === 'diverged') return particle;
      var g = gradient(particle.k, particle.b);
      var k = particle.k - eta * g.dk;
      var b = particle.b - eta * g.db;
      var dx = k - particle.k;
      var dy = b - particle.b;
      var speed = Math.hypot(dx, dy);
      var next = point(k, b);
      var status;
      if (!Number.isFinite(next.loss) || !Number.isFinite(speed) || radius(k, b) > ESCAPE_RADIUS) {
        status = 'diverged';
      } else if (Math.hypot(g.dk, g.db) <= CONVERGED_GRADIENT) {
        status = 'converged';
      } else if (particle.dx * dx + particle.dy * dy < 0) {
        status = 'oscillating';
      } else {
        status = 'descending';
      }
      var trail = particle.trail.concat([next]);
      if (status !== 'diverged' && trail.length > TRAIL_LIMIT) trail.shift();
      return {
        id: particle.id, k: k, b: b, loss: next.loss, speed: speed, light: brightness(speed), status: status,
        dx: dx, dy: dy, trail: trail, steps: particle.steps + 1,
      };
    }

    /** 把粒子放回椭圆内（超出时沿半径收回），并清空轨迹。 */
    function place(particle, k, b) {
      var r = radius(k, b);
      if (r > PLACE_RADIUS) {
        k = center.k + ((k - center.k) * PLACE_RADIUS) / r;
        b = center.b + ((b - center.b) * PLACE_RADIUS) / r;
      }
      return createParticle({ k: k, b: b }, particle.id);
    }

    function seeds(count) {
      var out = [];
      for (var n = 0; n < count; n += 1) {
        out.push(rimPoint(n * GOLDEN_ANGLE, SEED_RADIUS * Math.sqrt((n + 0.5) / count)));
      }
      return out;
    }

    return {
      CELL_RATIO: CELL_RATIO,
      diameter: diameter,
      cell: cell,
      speedCap: speedCap,
      center: center,
      radii: { k: radiusK, b: radiusB },
      delta: delta,
      // 投影用同一个跨度，k 与 b 才会按同一比例显示：扁椭圆保持真实长短轴，格子保持正方形。
      view: { kRange: [center.k - extent, center.k + extent], bRange: [center.b - extent, center.b + extent] },
      zRange: [loss(center.k, center.b), loss(center.k, center.b) + delta],
      rim: rim,
      lines: lines,
      loss: loss,
      gradient: gradient,
      radius: radius,
      inside: inside,
      seeds: seeds,
      pointAt: rimPoint,
      brightness: brightness,
      createParticle: createParticle,
      step: step,
      place: place,
    };
  }

  var api = { CELL_RATIO: CELL_RATIO, createField: createField };
  if (typeof window !== 'undefined') window.GD_PARTICLES = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})();
