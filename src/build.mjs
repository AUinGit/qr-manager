// build.mjs — 各ページの見た目層（React＋公式Liquid Glass）をassets/へバンドルする。
// 実行: bun run build（または node src/build.mjs）
import { execFileSync } from 'node:child_process'
import { build } from 'esbuild'

for (const name of ['maker-ui', 'reader-ui', 'index-ui']) {
  await build({
    entryPoints: [`src/${name}.tsx`],
    bundle: true,
    minify: true,
    format: 'iife',
    jsx: 'automatic',
    target: ['es2022'],
    outfile: `assets/${name}.js`,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'info',
  })
}

execFileSync('node_modules/.bin/tailwindcss', [
  '-i', 'src/glass.css',
  '-o', 'assets/glass.css',
  '--minify',
], { stdio: 'inherit' })

console.log('done: assets/maker-ui.js, assets/reader-ui.js, assets/index-ui.js, assets/glass.css')
