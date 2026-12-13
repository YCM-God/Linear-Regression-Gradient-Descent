/**
 * 生成单文件版：把 index.html 引用的样式表与全部经典脚本内联进一个 HTML。
 *
 * 用法（在项目根目录）：
 *   node tools/build-standalone.mjs
 *
 * 产物：linreg-gd-lab-standalone.html
 * 说明：源文件（index.html / src/）仍是唯一事实来源；改完源文件后重新生成即可。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'linreg-gd-lab-standalone.html');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

let html = read('index.html');
const cssFiles = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
const jsFiles = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);

if (!cssFiles.length || !jsFiles.length) {
  throw new Error('未找到可内联的 CSS 或脚本，请检查 index.html 的引用格式');
}

for (const rel of cssFiles) {
  const css = read(rel);
  if (/<\/style/i.test(css)) throw new Error(`${rel} 含有 </style，无法安全内联`);
  html = html.replace(
    `<link rel="stylesheet" href="${rel}">`,
    `<style data-source="${rel}">\n${css}\n</style>`,
  );
}

for (const rel of jsFiles) {
  const code = read(rel);
  if (/<\/script/i.test(code)) throw new Error(`${rel} 含有 </script，无法安全内联`);
  html = html.replace(
    `<script src="${rel}"></script>`,
    `<script data-source="${rel}">\n${code}\n</script>`,
  );
}

const leftover = html.match(/<(?:script|link)[^>]+(?:src|href)="(?:src\/|src\\)/g);
if (leftover) throw new Error(`仍有未内联的本地引用：${leftover.join(', ')}`);

html = html.replace(
  '</head>',
  '<!-- 单文件版：由 tools/build-standalone.mjs 从 index.html + src/ 内联生成；修改请改源文件后重新生成。 -->\n</head>',
);

fs.writeFileSync(OUT, html);
const size = fs.statSync(OUT).size;
console.log(
  `已生成 ${path.relative(ROOT, OUT)}（${(size / 1024).toFixed(1)} KB，` +
  `CSS ${cssFiles.length} 个，脚本 ${jsFiles.length} 个）`,
);
