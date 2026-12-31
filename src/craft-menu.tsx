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
    <p className="m-0 min-h-[1.4em] text-[13px] leading-relaxed opacity-80 [overflow-wrap:anywhere]"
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
      <GlassPopoverTrigger
        className="craft-menu-btn h-10! w-10 px-0! text-lg leading-none"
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
        {/* 操作は行を分け、間隔を16px取る。公式エンジンは近い
            ボタン同士を液体のように溶かし合わせる（COHESION、
            隙間6px未満で始まる）。拡大中は中身が縮んで見かけの
            隙間も縮むため、8px間隔だと拡大の途中でくっついた。
            16pxなら縮んだ状態でも隙間が残る。 */}
        <div className="flex flex-col items-start gap-4">
          <GlassButtonGroup size="md" aria-label="Craft連携の操作">
            <GlassButtonGroupItem onClick={() => click('craft-test')}>
              接続確認
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem onClick={() => click('craft-load')}>
              Craftから読み込む
            </GlassButtonGroupItem>
          </GlassButtonGroup>
          {/* 主ボタンは他の画面と同じ指定。文字色は ! で固定する:
              common.cssの button{color:inherit}（レイヤーなし）が
              Tailwindの文字色（レイヤーあり）に勝ち、ダークの
              ポップオーバー内では白文字になっていた。 */}
          <GlassButton surface="liquid" tint={1} size="md" material="tinted"
            className="bg-[#ffd60a] font-bold text-[#1a1400]! shadow-none!"
            onClick={() => click('craft-save')}>
            Craftへ書き込む
          </GlassButton>
        </div>
        <CraftStatus />
        <GlassPopoverClose className="w-full">閉じる</GlassPopoverClose>
      </GlassPopoverContent>
    </GlassPopover>
  )
}
