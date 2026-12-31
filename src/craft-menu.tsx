// craft-menu.tsx — 全画面右上の3点リーダーから開くCraft連携設定。
// Craft連携は作成（ランダム発行の登録済み除外）と読取（読み込み・
// 書き込み）の両方で使うため、入口を全画面に置く。設定の正本は
// reader.jsが結線した素の要素（template.htmlの非表示の結線先）と
// localStorage qr-manager-craft-v1 で、ここはその橋渡しだけを行う。
// 二重管理にはならない。
//
// 形は公式ドキュメント通りの組み合わせにする。短いフォームは
// Menu（項目リスト用）ではなくPopover用で、ボタン自体が広がって
// 面になる。中身も全て公式部品（GlassInput／GlassSelect／
// GlassButtonGroup／GlassButton／GlassPopoverClose）を使う。
// 公式部品は改変なし、カスタマイズはpropsとclassNameのみ。
import { useEffect, useRef, useState } from 'react'
import { Field, FieldLabel } from '@ui-sdk/react/field'

import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverDescription,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from './components/liquid-glass/glass-popover'
import { GlassInput } from './components/liquid-glass/glass-input'
import { GlassSelect } from './components/liquid-glass/glass-select'
import { GlassButton } from './components/liquid-glass/glass-button'
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from './components/liquid-glass/glass-button-group'

const $ = (id: string) => document.getElementById(id) as HTMLElement | null
const click = (id: string) => ($(id) as HTMLButtonElement | null)?.click()

// 他画面（maker／reader）の入力欄と同じ面色・質感。指定しないと
// 公式既定のclear面になり、白い設定面の上では灰色に見えた。
// ダークの面色はパネルと同じ #3d2f1d（被覆1）で統一する。
const INPUT_OPTICS = {
  rim: 0.65, rimWidth: 0.6, bevel: 0.7,
  borderAlpha: 0, outlineAlpha: 0.04, outlineWidth: 0.5,
  inner: 0.2, reflection: 0.2, caustic: 0.2,
  mirror: 0,
  shadow: 0.05, shadowSoftness: 0.4, shadowOffset: 0.25,
  dark: { tintColor: '#3d2f1d', tint: 1, borderAlpha: 0.06, outlineAlpha: 0.03 },
}

/** 素の入力欄へ写す公式GlassInput。値は素の欄が正本で、開くたび
    最新値を読む。制御は公式の value＋onValueChange で受ける。
    onChangeだけだと値の確定が再描画後になり、⌘V等の変更操作が
    1回目に戻されて2回必要になることがあった。 */
function MirrorInput({ id, label, placeholder, type }: {
  id: string; label: string; placeholder?: string; type?: string
}) {
  const [value, setValue] = useState(() => ($(id) as HTMLInputElement | null)?.value ?? '')
  const focused = useRef(false)
  useEffect(() => {
    const el = $(id) as HTMLInputElement | null
    if (!el) return
    const onInput = () => {
      if (!focused.current) setValue((prev) => (prev === el.value ? prev : el.value))
    }
    el.addEventListener('input', onInput)
    return () => el.removeEventListener('input', onInput)
  }, [id])
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <GlassInput
        surface="hybrid" optics={INPUT_OPTICS}
        size="md"
        className="w-full"
        placeholder={placeholder}
        type={type}
        value={value}
        clearable={false}
        onFocus={() => { focused.current = true }}
        onBlur={() => { focused.current = false }}
        onValueChange={(next: string) => {
          setValue(next)
          const el = $(id) as HTMLInputElement | null
          if (el) {
            el.value = next
            el.dispatchEvent(new Event('input', { bubbles: true }))
          }
        }}
      />
    </Field>
  )
}

const AUTO_VALUE = '__auto__'

/** 対象ドキュメント選択。公式GlassSelectをそのまま使う。
    選択肢と値は素のselectが正本で、接続確認で選択肢が増えたら写し直す。 */
function DocSelect() {
  const read = () => {
    const el = $('craft-doc-select') as HTMLSelectElement | null
    return {
      value: el?.value ? el.value : AUTO_VALUE,
      options: el
        ? Array.from(el.options).map((o) => ({
            value: o.value ? o.value : AUTO_VALUE,
            label: o.textContent ?? o.value,
          }))
        : [{ value: AUTO_VALUE, label: '自動（qr-manager データ）' }],
    }
  }
  const [state, setState] = useState(read)
  useEffect(() => {
    const el = $('craft-doc-select') as HTMLSelectElement | null
    if (!el) return
    const refresh = () => setState(read())
    refresh()
    const mo = new MutationObserver(refresh)
    mo.observe(el, { childList: true, subtree: true })
    el.addEventListener('change', refresh)
    return () => { mo.disconnect(); el.removeEventListener('change', refresh) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <GlassSelect
      surface="hybrid"
      label="対象ドキュメント"
      className="w-full"
      value={state.value}
      options={state.options}
      onValueChange={(v: string | null) => {
        if (v === null) return
        const el = $('craft-doc-select') as HTMLSelectElement | null
        if (!el) return
        el.value = v === AUTO_VALUE ? '' : v
        el.dispatchEvent(new Event('change', { bubbles: true }))
        setState(read())
      }}
    />
  )
}

/** 状態表示は素の要素の文字を写す。 */
function CraftStatus() {
  const [text, setText] = useState(() => $('craft-status')?.textContent ?? '')
  useEffect(() => {
    const el = $('craft-status')
    if (!el) return
    const mo = new MutationObserver(() => setText(el.textContent ?? ''))
    mo.observe(el, { childList: true, characterData: true, subtree: true })
    setText(el.textContent ?? '')
    return () => mo.disconnect()
  }, [])
  return (
    <p className="m-0 min-h-[2.8em] text-[13px] leading-relaxed opacity-80 [overflow-wrap:anywhere]"
      role="status" aria-live="polite">
      {text}
    </p>
  )
}

export function CraftMenuButton() {
  const [open, setOpen] = useState(false)
  return (
    // 短いフォームは公式Popover。3点リーダーのボタン自体が
    // 広がって設定の面になり、外側タップや「閉じる」で戻る。
    <GlassPopover open={open} onOpenChange={setOpen}>
      {/* data-glass-fill: トリガーの面色を広がった面が引き継ぐ公式の
          仕組み（tintedなButton Groupが使うもの）。これがないと
          ダークの面は公式既定の灰色（PANEL_DARK #333）になり、
          周りの暖色いパネルと合わなかった。面色はパネルと同じ
          ライト #fbf6ea／ダーク #3d2f1d にする。
          背景色には ! が要る: 公式トリガーの既定 bg-white/60・
          dark:bg-white/10 は生成CSSでこちらの bg-[#fbf6ea]・
          dark:bg-[#3d2f1d] より後ろにあり、同じ強さでは既定が
          勝って面が白くなっていた（実測: 生成CSSの出現順）。 */}
      <GlassPopoverTrigger
        data-glass-fill=""
        className="craft-menu-btn h-10! w-10 border-transparent! bg-[#fbf6ea]! px-0! text-lg leading-none dark:bg-[#3d2f1d]!"
        aria-label="Craft連携設定" title="Craft連携設定">
        …
      </GlassPopoverTrigger>
      <GlassPopoverContent over="edge" side="bottom" align="end"
        className="w-[min(26rem,calc(100vw-2rem))]">
        <GlassPopoverTitle>Craft連携設定</GlassPopoverTitle>
        <GlassPopoverDescription>
          API URLとAPIキーはこの端末のブラウザ内にだけ保存されます。読み込み・書き込みと、ランダム発行の登録済み除外に使います。
        </GlassPopoverDescription>
        <MirrorInput id="craft-api-url" label="API URL"
          placeholder="https://connect.craft.do/links/…/api/v1" type="url" />
        <MirrorInput id="craft-api-key" label="APIキー"
          placeholder="APIキー" type="password" />
        <DocSelect />
        {/* 操作グループと書き込みボタンの間には状態表示を挟む。
            公式エンジンは近いボタン同士を液体のように溶かし合わせる
            （COHESION）。溶け合いは画面上の隙間が soft 未満で始まり、
            soft = min(max(1.2 × 高さ40px × 縮小率, 2), 6)px。
            拡大中は中身が縮小率 ky で縮むため画面上の隙間も
            レイアウト上の隙間 × ky になる。ky ≧ 0.125 では soft = 6
            なのでレイアウト上の隙間が 6 / ky（最大48px）以上、
            ky < 0.125 では soft = 48ky なので隙間48px以上で
            溶け合わない。16px間隔では ky < 0.375 の間くっついた。
            状態表示（最低2行36.4px）と前後の余白12pxずつで
            隙間は60.4px以上になり、見える縮小率ではくっつかない。 */}
        {/* tintedで面色そのものをパネルと同じ暖色にする。既定の
            clear面だと設定面の色を拾って灰色寄りになった。
            背景色の ! は公式既定 bg-white/60・dark:bg-white/10 に
            生成CSSの順序で負けないため。 */}
        <GlassButtonGroup size="md" material="tinted" aria-label="Craft連携の操作"
          className="self-start border-transparent! bg-[#fbf6ea]! text-neutral-900 shadow-none! dark:bg-[#3d2f1d]! dark:text-white">
          <GlassButtonGroupItem onClick={() => click('craft-test')}>
            接続確認
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem onClick={() => click('craft-load')}>
            Craftから読み込む
          </GlassButtonGroupItem>
        </GlassButtonGroup>
        <CraftStatus />
        {/* 主ボタンは他の画面と同じ指定で横幅いっぱい。文字色は ! で
            固定する: common.cssの button{color:inherit}（レイヤーなし）
            がTailwindの文字色（レイヤーあり）に勝ち、ダークの
            ポップオーバー内では白文字になっていた。 */}
        <GlassButton surface="liquid" tint={1} size="md" material="tinted"
          className="w-full bg-[#ffd60a] font-bold text-[#1a1400]! shadow-none!"
          onClick={() => click('craft-save')}>
          Craftへ書き込む
        </GlassButton>
        <GlassPopoverClose className="w-full bg-[#fbf6ea]! text-neutral-900 dark:bg-[#3d2f1d]! dark:text-white">閉じる</GlassPopoverClose>
      </GlassPopoverContent>
    </GlassPopover>
  )
}
