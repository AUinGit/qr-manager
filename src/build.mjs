// build.mjs — 3画面を1つの文書へ組み立て、見た目層をバンドルする。
// 実行: bun run build（または node src/build.mjs）
//
// 内容は分けて書く: 選択・作成・読取の内容は src/screens/ の
// 別ファイルにあり、ここで src/template.html へ組み込んで
// index.html／maker.html／reader.html を生成する。生成された
// 3ファイルは中身が同じ1文書で、開いたURLの画面から始まる。
// indexで押すと、その内容が同じ文書の中でその場に表示される。
// 切り替えで文書もガラスも読み込み直されない。
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

// キャッシュ対策の版。資産を変えたらここを上げる
// （reader.js内のjsQR読み込みクエリも合わせる）。
const VERSION = '20261231aa'

const template = readFileSync('src/template.html', 'utf8')
const screens = {
  INDEX: readFileSync('src/screens/index.html', 'utf8').trim(),
  MAKER: readFileSync('src/screens/maker.html', 'utf8').trim(),
  READER: readFileSync('src/screens/reader.html', 'utf8').trim(),
}
const pages = [
  ['index.html', 'index', 'QR管理'],
  ['maker.html', 'maker', 'QRラベル作成 — QR管理'],
  ['reader.html', 'reader', 'QR読取 — QR管理'],
]
for (const [file, initial, title] of pages) {
  const html = template
    .replaceAll('{{V}}', VERSION)
    .replaceAll('{{TITLE}}', title)
    .replaceAll('{{INITIAL}}', initial)
    .replaceAll('{{INDEX}}', screens.INDEX)
    .replaceAll('{{MAKER}}', screens.MAKER)
    .replaceAll('{{READER}}', screens.READER)
  writeFileSync(file, html)
}

// 見た目層は3画面分を1バンドルに。Reactと公式Liquid Glass
// エンジンは1回だけ読み込まれる（画面ごとの重複がない）。
await build({
  entryPoints: ['src/app-ui.tsx'],
  bundle: true,
  minify: true,
  format: 'iife',
  jsx: 'automatic',
  target: ['es2022'],
  outfile: 'assets/app-ui.js',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
})

execFileSync('node_modules/.bin/tailwindcss', [
  '-i', 'src/glass.css',
  '-o', 'assets/glass.css',
  '--minify',
], { stdio: 'inherit' })

console.log('done: index.html, maker.html, reader.html, assets/app-ui.js, assets/glass.css')
