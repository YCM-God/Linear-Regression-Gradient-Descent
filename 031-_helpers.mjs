/**
 * 测试共用工具（不是测试文件，node --test 不会执行它）。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

/** 项目根目录（linreg-gd-lab/）。 */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 读项目内文本文件（UTF-8）。 */
export function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/**
 * 在独立 vm 上下文里执行浏览器经典脚本，取回它挂到 window/全局上的对象。
 *
 * 注意：跨 realm 的对象原型不同，`assert.deepStrictEqual` 会因此失败；
 * 需要比较结构时请先过 `plain()`。
 */
export function loadClassic(rel, globalName) {
  const src = read(rel);
  const ctx = vm.createContext({ window: {}, console });
  vm.runInContext(src, ctx, { filename: rel });
  const value = ctx[globalName] ?? (ctx.window && ctx.window[globalName]);
  if (!value) throw new Error(`${rel} 没有导出 ${globalName}`);
  return value;
}

/** 跨 realm 比较用：转成本 realm 的纯 JSON 结构（数值均为有限数时才用）。 */
export function plain(value) {
  return JSON.parse(JSON.stringify(value));
}
