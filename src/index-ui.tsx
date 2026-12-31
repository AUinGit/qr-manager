// index-ui.tsx — index.html（作成／読取の選択）の見た目層。
// 部品は公式Liquid Glass UI（src/components/liquid-glass/、改変なし）をそのまま使い、
// カスタマイズはpropsとclassNameのみ。
import { memo, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { GlassCard } from './components/liquid-glass/glass-card'
import { GlassStyles } from './components/liquid-glass/glass-layer'

// 質感をそろえるため明暗ともhybrid（公式既定）。ライトだけfrostedにすると
// 軌道・入力欄が平面っぽくなり、tintedのアンバーだけ立体感が浮いた。
const itemSurface = (_dark: boolean) => 'hybrid' as const
const THIN_OPTICS = {
  rim: 0.65, rimWidth: 0.6, bevel: 0.7,
  borderAlpha: 0, outlineAlpha: 0.04, outlineWidth: 0.5,
  inner: 0.2, reflection: 0.2, caustic: 0.2,
  // 縁が周囲を映すための絵の撮影を止める（部品ごとにページを歩く）
  mirror: 0,
  dark: { borderAlpha: 0.06, outlineAlpha: 0.03 },
}
function useDark(): boolean {
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = () => setDark(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return dark
}

const Choice = memo(function Choice({ href, icon, name, desc, dark }: {
  href: string; icon: string; name: string; desc: string; dark: boolean
}) {
  return (
    <GlassCard surface={itemSurface(dark)} optics={THIN_OPTICS} className="border-transparent! dark:border-white/5! rounded-[18px]! p-0!">
      <a href={href} className="flex flex-col gap-2 px-6 py-7">
        <span aria-hidden="true" className="text-[30px] leading-none">{icon}</span>
        <span className="text-lg font-bold">{name}</span>
        <span className="text-[13px] leading-relaxed opacity-60">{desc}</span>
      </a>
    </GlassCard>
  )
})

function App() {
  const dark = useDark()
  return (
    <>
      <GlassStyles />
      <main className="center-wrap">
        <GlassCard surface={itemSurface(dark)} optics={THIN_OPTICS} className="border-transparent! dark:border-white/5! rounded-full! px-7 py-2.5">
          <h1 className="m-0 text-[28px] tracking-wide">QR管理</h1>
        </GlassCard>
        <p className="lead">学習プリント用QRコードシールの作成と読み取り</p>
        <nav className="choice-grid">
          <Choice
            href="maker.html" icon="▦" name="作成" dark={dark}
            desc="エーワン31555（20×20mm・70面）の配置でQRコードラベルを作り、PDF・PNG・JPEG書き出しとプリントができます。"
          />
          <Choice
            href="reader.html" icon="◎" name="読取" dark={dark}
            desc="カメラや画像からQRコードを読み取り、プリントの所在・期限・名称を管理します。"
          />
        </nav>
      </main>
    </>
  )
}

const rootEl = document.getElementById('index-ui-root')
if (rootEl && !document.documentElement.classList.contains('shell-mode')) {
  createRoot(rootEl).render(<App />)
  const plain = document.getElementById('index-plain')
  if (plain) plain.style.display = 'none'
}
