// soft-glass-button.tsx — 影を弱めたボタン／ボタングループ。
//
// 公式のGlassButton／GlassButtonGroupにはoptics（影の調整）のpropsが
// なく、影は固定（強さ0.12、静止時0.066）で、面の下側の内側の陰影と
// 合わさって濁って見えた。そのため公式部品そのものは改変せず、
// 公式のGlassLayer（影・陰影をopticsで調整できる部品）とGlassSwap、
// UI SDKのButton／Toolbarを同じ形で組み、opticsだけ弱める。
// 膨らみ（swell）と引っ張り（pull）はGlassLayerの既定のまま。
import { Button } from '@ui-sdk/react/button'
import { Toolbar, ToolbarButton } from '@ui-sdk/react/toolbar'
import {
  Children,
  cloneElement,
  createContext,
  useContext,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react'

import { GlassLayer, GlassSwap, type GlassMaterial, type GlassOptics } from './components/liquid-glass/glass-layer'
import type { GlassSurface } from './components/liquid-glass/glass-surface'

// 影と内側の陰影を弱める。既定は shadow 1（静止時の強さ0.066）、
// shadowSoftness 1（20.4）、shadowOffset 1（11）、inner/caustic/reflection 1、
// light 1。ここでは影の強さを約1/5、広がりとずれを半分以下にし、
// 面の下側が暗く濁る内側の陰影と暖色の集光も弱める。立体感と
// 押下時の膨らみは残る。
const SOFT_OPTICS: GlassOptics = {
  // 隣の要素へ落ちる影が重なって面を暗くするため、ほぼ消える水準まで下げる。
  shadow: 0.03,
  shadowSoftness: 0.3,
  shadowOffset: 0.2,
  inner: 0.15,
  caustic: 0.15,
  reflection: 0.25,
  light: 1,
}

// 主ボタン（tinted）は面色そのものがアクセント色だが、ガラスの
// 上部反射（reflection）が面全体を約8%暗くし、内側の陰影と合わせて
// Tabs選択の同じ黄色より暗い金色に見えていた（実機計測で面色の
// 約0.87倍）。主ボタンだけ反射と内側の陰影をさらに弱め、光を
// 既定へ戻して、面色がほぼそのまま出るようにする。影は弱めた
// まま（lightを上げると影はさらに弱まる）。膨らみは既定のまま。
const PRIMARY_OPTICS: GlassOptics = {
  ...SOFT_OPTICS,
  shadow: 0.02,
  inner: 0.05,
  caustic: 0.05,
  reflection: 0,
  light: 1,
}

const opticsFor = (material: GlassMaterial) => (material === 'tinted' ? PRIMARY_OPTICS : SOFT_OPTICS)

type Size = 'sm' | 'md' | 'lg'
const sizes: Record<Size, string> = {
  sm: 'h-8 gap-1.5 px-4 text-[13px] [&_svg]:size-3.5',
  md: 'h-10 gap-2 px-5 text-sm [&_svg]:size-4',
  lg: 'h-12 gap-2 px-6 text-[15px] [&_svg]:size-[18px]',
}
// ガラスが描かれる前（WebGL2なしでは常時）の見た目。影は付けない。
// 面色はパネル・入力欄と同じ暖色系に統一する。公式エンジンは
// --glass-tint を面の色として読むため、ダークで既定の黒い面に
// ならず、茶色いパネルと色が合う（ライトは面色 #fbf6ea、
// ダークは面色より一段明るい暖色 #3d2f1d）。
const fallback: Record<GlassMaterial, string> = {
  clear:
    'border border-black/10 bg-[#fbf6ea]/70 text-neutral-900 backdrop-blur-md [--glass-tint:#fbf6ea] dark:border-white/10 dark:bg-[#3d2f1d]/85 dark:text-white dark:[--glass-tint:#3d2f1d] data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900',
  tinted: '',
}

export type SoftGlassButtonProps = {
  children?: ReactNode
  material?: GlassMaterial
  surface?: GlassSurface
  size?: Size
  tint?: number
  asChild?: boolean
  className?: string
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className'>

export function SoftGlassButton({
  children,
  material = 'clear',
  surface,
  size = 'md',
  tint,
  asChild = false,
  className = '',
  type = 'button',
  ...rest
}: SoftGlassButtonProps) {
  const own = asChild ? `${(Children.only(children) as ReactElement<{ className?: string }>).props.className ?? ''} ${className}` : className
  const corners = /(^|\s)!?rounded-/.test(own) ? '' : 'rounded-full'
  const classes = `inline-flex shrink-0 cursor-pointer items-center justify-center ${corners} font-semibold whitespace-nowrap select-none outline-none focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:opacity-40 [&_svg]:shrink-0 ${sizes[size]} ${fallback[material]}`
  const content = (label: ReactNode) => (
    <>
      <GlassLayer material={material} surface={surface} tint={tint} optics={opticsFor(material)} />
      <GlassSwap>{label}</GlassSwap>
    </>
  )
  if (asChild) {
    const child = Children.only(children) as ReactElement<{ className?: string; children?: ReactNode }>
    return cloneElement(
      child,
      { ...rest, 'data-glass-host': '', className: `${classes} ${child.props.className ?? ''} ${className}` } as Record<string, unknown>,
      content(child.props.children),
    )
  }
  return (
    <Button data-glass-host="" type={type} className={`${classes} ${className}`} {...rest}>
      {content(children)}
    </Button>
  )
}

const GroupContext = createContext<{ size: Size }>({ size: 'md' })
const bodies: Record<Size, string> = { sm: 'p-0.5', md: 'p-1', lg: 'p-1' }
const items: Record<Size, string> = {
  sm: 'h-7 min-w-7 gap-1.5 px-3 text-[13px] [&_svg]:size-3.5',
  md: 'h-8 min-w-8 gap-2 px-3.5 text-sm [&_svg]:size-4',
  lg: 'h-10 min-w-10 gap-2 px-4.5 text-[15px] [&_svg]:size-[18px]',
}

export type SoftGlassButtonGroupProps = {
  children?: ReactNode
  size?: Size
  material?: GlassMaterial
  surface?: GlassSurface
  tint?: number
  className?: string
} & Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'className'>

export function SoftGlassButtonGroup({
  children,
  size = 'md',
  material = 'clear',
  surface,
  tint,
  className = '',
  ...rest
}: SoftGlassButtonGroupProps) {
  const corners = /(^|\s)!?rounded-/.test(className) ? '' : 'rounded-full'
  return (
    <Toolbar
      data-glass-host=""
      className={`inline-flex shrink-0 items-center ${corners} ${bodies[size]} font-semibold whitespace-nowrap select-none ${fallback[material]} ${className}`}
      {...rest}
    >
      <GlassLayer material={material} surface={surface} tint={tint} optics={opticsFor(material)} />
      <GroupContext.Provider value={{ size }}>{children}</GroupContext.Provider>
    </Toolbar>
  )
}

export type SoftGlassButtonGroupItemProps = {
  children?: ReactNode
  className?: string
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className'>

export function SoftGlassButtonGroupItem({ children, className = '', type = 'button', ...rest }: SoftGlassButtonGroupItemProps) {
  const { size } = useContext(GroupContext)
  const classes = `inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full ${items[size]} outline-none focus-visible:ring-2 focus-visible:ring-[#3291FF] disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40 [&_svg]:shrink-0`
  return (
    <ToolbarButton type={type} className={`${classes} ${className}`} {...rest}>
      <GlassSwap>{children}</GlassSwap>
    </ToolbarButton>
  )
}

// 公式GlassButtonGroupSeparatorと同じ細い区切り線（項目の高さの半分）。
export function SoftGlassButtonGroupSeparator({ className = '' }: { className?: string }) {
  const { size } = useContext(GroupContext)
  const heights: Record<Size, string> = { sm: 'h-3.5', md: 'h-4', lg: 'h-5' }
  return (
    <span
      role="separator"
      aria-hidden
      className={`mx-0.5 w-px shrink-0 self-center bg-current/15 ${heights[size]} ${className}`}
    />
  )
}

export function SoftGlassButtonGroupText({
  children,
  className = '',
  ...rest
}: { children?: ReactNode; className?: string } & Omit<HTMLAttributes<HTMLSpanElement>, 'children' | 'className'>) {
  const { size } = useContext(GroupContext)
  return (
    <span className={`inline-flex shrink-0 items-center justify-center ${items[size]} ${className}`} {...rest}>
      <GlassSwap>{children}</GlassSwap>
    </span>
  )
}
