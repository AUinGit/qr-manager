// app-ui.tsx — 3画面（選択・作成・読取）の見た目層を1つの文書で描く。
// 以前は画面ごとに別バンドル＋iframe保持だったが、切り替えのたびに
// 文書とガラスが読み込み直され、素の平面表示まで出ていた。
// Reactと公式Liquid Glassエンジンを1回だけ読み込み、3画面分を
// 最初に全部描いて保持する。切り替えは表示の切り替えだけになる。
// 部品は公式Liquid Glass UI（src/components/liquid-glass/、改変なし）。
import { createRoot } from 'react-dom/client'

import { GlassStyles } from './components/liquid-glass/glass-layer'
import { IndexApp } from './index-ui'
import { MakerApp } from './maker-ui'
import { ReaderApp } from './reader-ui'

const rootEl = document.getElementById('app-ui-root')
if (rootEl) {
  createRoot(rootEl).render(
    <>
      <GlassStyles />
      <IndexApp />
      <MakerApp />
      <ReaderApp />
    </>,
  )
  waitGlassReady()
}

/** 最初の画面のガラスが描かれるまで、素の平面表示を見せない。
    起動中はapp.cssが全画面を隠し（背景だけ）、ここで描画完了を
    見てから表示する。WebGL2が無い環境では公式のCSS表示が正本
    なので待たずに表示する。描画が終わらなくても上限で表示する。 */
function waitGlassReady() {
  const view = document.documentElement.dataset.screen || 'index'
  const screen = document.getElementById('screen-' + view)
  const done = () => {
    const router = (window as unknown as {
      QRRouter?: { ready: () => void }
    }).QRRouter
    if (router) router.ready()
    else document.documentElement.classList.remove('app-booting')
  }
  if (!screen || !window.WebGL2RenderingContext) {
    requestAnimationFrame(done)
    return
  }
  const start = performance.now()
  let frames = 0
  const check = () => {
    frames++
    const hosts = screen.querySelectorAll('[data-glass-host]')
    let ready = 0
    hosts.forEach((h) => { if (h.hasAttribute('data-glass-ready')) ready++ })
    // 画面内のガラスの大半が描かれたら表示する。残りは表示直後に
    // 描かれる（素の平面表示はガラス化済みの面の下に隠れている）。
    if (frames >= 2 && hosts.length > 0 && ready >= hosts.length * 0.8) {
      done()
      return
    }
    if (performance.now() - start > 1500) {
      done()
      return
    }
    requestAnimationFrame(check)
  }
  requestAnimationFrame(check)
}
