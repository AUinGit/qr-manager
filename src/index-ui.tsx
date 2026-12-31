// index-ui.tsx — 選択画面の見た目層（app-ui.tsxが3画面分をまとめて描く）。
// 部品は公式Liquid Glass UI（src/components/liquid-glass/、改変なし）をそのまま使い、
// カスタマイズはpropsとclassNameのみ。
import { memo, useEffect, useState } from 'react'

import { GlassCard } from './components/liquid-glass/glass-card'
import { CraftMenuButton } from './craft-menu'

// 質感をそろえるため明暗ともhybrid（公式既定）。ライトだけfrostedにすると
// 軌道・入力欄が平面っぽくなり、tintedのアンバーだけ立体感が浮いた。
const itemSurface = (_dark: boolean) => 'hybrid' as const
const THIN_OPTICS = {
  rim: 0.65, rimWidth: 0.6, bevel: 0.7,
  borderAlpha: 0, outlineAlpha: 0.04, outlineWidth: 0.5,
  inner: 0.2, reflection: 0.2, caustic: 0.2,
  // 縁が周囲を映すための絵の撮影を止める（部品ごとにページを歩く）
  mirror: 0,
  shadow: 0,
  dark: { tintColor: '#3d2f1d', tint: 1, borderAlpha: 0.06, outlineAlpha: 0.03 },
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
    <GlassCard surface={itemSurface(dark)} optics={THIN_OPTICS} className="soft-card min-w-0 border-transparent! dark:border-white/5! rounded-[18px]! p-0!">
      <a href={href} className="flex flex-col gap-2 px-6 py-7">
        <span aria-hidden="true" className="text-[30px] leading-none">{icon}</span>
        <span className="text-lg font-bold">{name}</span>
        <span className="text-[13px] leading-relaxed opacity-60">{desc}</span>
      </a>
    </GlassCard>
  )
})

export function IndexApp() {
  const dark = useDark()
  return (
    <>
      <main className="center-wrap">
        {/* ヘッダー行の背景は単色の帯にせず、上は背景単色で
            下へ行くほど透明になるグラデーション（common.cssの
            header-scrim）。作成・読取のヘッダーと同じ扱い。 */}
        <div className="header-scrim sticky top-0 z-40 -mb-4 flex w-full max-w-[560px] justify-end py-3">
          <CraftMenuButton />
        </div>
        <GlassCard surface={itemSurface(dark)} optics={THIN_OPTICS} className="soft-card border-transparent! dark:border-white/5! rounded-full! px-7 py-2.5">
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

