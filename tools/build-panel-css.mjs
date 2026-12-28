#!/usr/bin/env node
/**
 * 由 src/content/ui/panel.css 生成 src/content/ui/panel-css.js：
 * 面板现在挂在 Shadow DOM 里，样式需要以字符串形式注入 shadow root，
 * 不能再依赖 manifest 的 document 级 css 注入。
 * 用法：node tools/build-panel-css.mjs  |  node tools/build-panel-css.mjs --check
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src/content/ui/panel.css');
const OUT = path.join(ROOT, 'src/content/ui/panel-css.js');
const CHECK = process.argv.includes('--check');

const css = fs.readFileSync(SRC, 'utf8').replace(/\r\n/g, '\n').trim() + '\n';
const expected =
  '/* 本文件由 tools/build-panel-css.mjs 从 panel.css 生成，请勿手改；改完 panel.css 后运行 npm run css */\n' +
  '(() => {\n' +
  '  const CXP = (window.CXP = window.CXP || {});\n' +
  '  CXP.PANEL_CSS = ' + JSON.stringify(css) + ';\n' +
  '})();\n';

if (CHECK) {
  if (!fs.existsSync(OUT)) {
    console.error('✗ 缺少 src/content/ui/panel-css.js，请运行 node tools/build-panel-css.mjs');
    process.exit(1);
  }
  const cur = fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n');
  if (cur !== expected) {
    console.error('✗ panel-css.js 与 panel.css 不一致，请运行 node tools/build-panel-css.mjs');
    process.exit(1);
  }
  console.log('✓ panel-css.js 与 panel.css 同步 (' + (Buffer.byteLength(expected, 'utf8') / 1024).toFixed(1) + ' KB)');
  process.exit(0);
}

fs.writeFileSync(OUT, expected, 'utf8');
console.log('built: src/content/ui/panel-css.js (' + (Buffer.byteLength(expected, 'utf8') / 1024).toFixed(1) + ' KB)');
