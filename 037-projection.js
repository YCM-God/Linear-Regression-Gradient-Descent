/**
 * 3D 投影（纯数学，不碰 DOM）：把参数空间的 (k, b, J) 投到参数视图的逻辑坐标里。
 *
 * 世界坐标：k → x（右），b → y（往屏幕里），J → z（向上，归一化后乘 hScale）。
 * 相机：绕竖直轴 yaw、俯角 pitch；先旋转、再俯视压扁、最后做弱透视。
 * 逻辑画布与视图无关，由调用方给出 cx/cy/scale。
 *
 * 这个文件同时被浏览器（window.LG_PROJECTION）和 Node 测试（module.exports）加载，
 * 所以不能有 DOM 依赖，也必须是经典脚本（file:// 下不许 type=module）。
 */
var LG_PROJECTION = (function () {
  'use strict';

  var DEFAULTS = {
    yaw: 0.62,
    pitch: 1.0,
    scale: 128,
    persp: 0.1,
    hScale: 0.78,
    cx: 280,
    cy: 265,
  };

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  /** 默认相机（把 logcial 画布 560×470 的可用区大致铺满）。 */
  function makeCamera(opts) {
    var o = opts || {};
    return {
      yaw: o.yaw !== undefined ? o.yaw : DEFAULTS.yaw,
      pitch: clamp(o.pitch !== undefined ? o.pitch : DEFAULTS.pitch, 0.18, 1.2),
      scale: o.scale !== undefined ? o.scale : DEFAULTS.scale,
      persp: o.persp !== undefined ? o.persp : DEFAULTS.persp,
      hScale: o.hScale !== undefined ? o.hScale : DEFAULTS.hScale,
      cx: o.cx !== undefined ? o.cx : DEFAULTS.cx,
      cy: o.cy !== undefined ? o.cy : DEFAULTS.cy,
    };
  }

  function resetCamera(cam) {
    cam.yaw = DEFAULTS.yaw;
    cam.pitch = DEFAULTS.pitch;
    return cam;
  }

  function rotateToPlane(cam, view, k, b) {
    var kSpan = view.kRange[1] - view.kRange[0];
    var bSpan = view.bRange[1] - view.bRange[0];
    var nk = ((k - view.kRange[0]) / (kSpan || 1)) * 2 - 1;
    var nb = ((b - view.bRange[0]) / (bSpan || 1)) * 2 - 1;
    var cyaw = Math.cos(cam.yaw);
    var syaw = Math.sin(cam.yaw);
    return {
      X: nk * cyaw - nb * syaw,
      Y: nk * syaw + nb * cyaw,
      nk: nk,
      nb: nb,
    };
  }

  /**
   * 投影一个三维点。
   *
   * @param {object} cam 相机（makeCamera 的产物）。
   * @param {{kRange:number[], bRange:number[]}} view 参数视图范围。
   * @param {number[]} zRange [Jmin, Jmax]。
   * @param {number} k 斜率。
   * @param {number} b 截距。
   * @param {number} z 损失 J。
   * @returns {{x:number, y:number, depth:number, scale:number}} 逻辑坐标；depth 越大越远。
   */
  function project(cam, view, zRange, k, b, z) {
    var p = rotateToPlane(cam, view, k, b);
    var t = (z - zRange[0]) / ((zRange[1] - zRange[0]) || 1e-12);
    t = clamp(t, 0, 1);
    var h = t * cam.hScale;
    var cp = Math.cos(cam.pitch);
    var sp = Math.sin(cam.pitch);
    var hy = h * cp + p.Y * sp;
    var depth = p.Y * cp - h * sp;
    var s = cam.scale / (1 + depth * cam.persp);
    return {
      x: cam.cx + p.X * s,
      y: cam.cy - hy * s,
      depth: depth,
      scale: s,
    };
  }

  /**
   * 反投影：屏幕点 + 高度 → (k, b)。
   *
   * 高度 z 会影响透视缩放，所以先固定 z 迭代求缩放，再反旋转。
   * 用于「拖动当前点」——指针在曲面附近移动时按当前 J 的高度解析。
   *
   * @param {object} cam 相机。
   * @param {{kRange:number[], bRange:number[]}} view 参数视图范围。
   * @param {number[]} zRange [Jmin, Jmax]。
   * @param {number} x 逻辑坐标 x。
   * @param {number} y 逻辑坐标 y。
   * @param {number} z 该点对应的损失（用作高度）。
   * @returns {{k:number, b:number}}
   */
  function unproject(cam, view, zRange, x, y, z) {
    var t = (z - zRange[0]) / ((zRange[1] - zRange[0]) || 1e-12);
    t = clamp(t, 0, 1);
    var h = t * cam.hScale;
    var cp = Math.cos(cam.pitch);
    var sp = Math.sin(cam.pitch);
    if (sp < 1e-6) sp = 1e-6;
    // 解析解：s = scale/(1 + persp·(q·A/s − h/sp))，其中 A = cy − y、q = cp/sp
    var A = cam.cy - y;
    var q = cp / sp;
    var s = (cam.scale - cam.persp * q * A) / (1 - (cam.persp * h) / sp);
    if (!isFinite(s) || Math.abs(s) < 1e-9) s = cam.scale;
    var X = (x - cam.cx) / s;
    var Y = (A / s - h * cp) / sp;
    var cyaw = Math.cos(cam.yaw);
    var syaw = Math.sin(cam.yaw);
    var nk = X * cyaw + Y * syaw;
    var nb = -X * syaw + Y * cyaw;
    return {
      k: view.kRange[0] + ((nk + 1) / 2) * (view.kRange[1] - view.kRange[0]),
      b: view.bRange[0] + ((nb + 1) / 2) * (view.bRange[1] - view.bRange[0]),
    };
  }

  var api = {
    DEFAULTS: DEFAULTS,
    makeCamera: makeCamera,
    resetCamera: resetCamera,
    project: project,
    unproject: unproject,
  };

  if (typeof window !== 'undefined') window.LG_PROJECTION = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})();
