// 把样子页打成一个能直接打开的网页文件：node scripts/daily_reading/build_preview.mjs <依赖目录 node_modules> <输出.html>
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const nm = path.resolve(process.argv[2] || path.join(here, '../../frontend/node_modules'));
const out = path.resolve(process.argv[3] || 'preview.html');
const { build } = await import(createRequire(path.join(nm, 'x.js')).resolve('vite'));
const res = await build({
  configFile: false, logLevel: 'warn', root: here, define: { 'process.env.NODE_ENV': '"production"' },
  resolve: { alias: ['react-dom/client', 'react/jsx-runtime', 'react-dom', 'react'].map((n) => ({ find: new RegExp(`^${n}$`), replacement: createRequire(path.join(nm, 'x.js')).resolve(n) })) },
  build: { write: false, lib: { entry: path.join(here, 'preview.tsx'), formats: ['iife'], name: 'P', cssFileName: 'p' } },
});
const files = (Array.isArray(res) ? res : [res]).flatMap((x) => x.output);
const js = files.find((f) => f.type === 'chunk').code.replaceAll('</script', '<\\/script');
const css = files.filter((f) => f.fileName.endsWith('.css')).map((f) => f.source).join('\n');
fs.writeFileSync(out, `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>每日一篇（样子）</title><style>body{margin:0;background:#eef3f7;font-family:-apple-system,"PingFang SC",sans-serif}${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`);
console.log('已生成', out, Math.round(fs.statSync(out).size / 1024) + ' KB');
