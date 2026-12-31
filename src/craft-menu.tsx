// craft-menu.tsx — 全画面右上の3点リーダーから開くCraft連携設定。
// Craft連携は作成（ランダム発行の登録済み除外）と読取（読み込み・
// 書き込み）の両方で使うため、入口を全画面に置く。設定の正本は
// reader.jsが結線した素の要素（template.htmlの非表示の結線先）と
// localStorage qr-manager-craft-v1 で、ここはその橋渡しだけを行う。
// 二重管理にはならない。部品は公式Liquid Glass（改変なし）。
import { useEffect, useRef, useState } from 'react'
import { Field, FieldLabel } from '@ui-sdk/react/field'

// ボタンは影を弱めた組み立て（公式GlassLayer＋optics）を使う。
import {
  SoftGlassButton as GlassButton,
  SoftGlassButtonGroup as GlassButtonGroup,
  SoftGlassButtonGroupItem as GlassButtonGroupItem,
  SoftGlassButtonGroupSeparator as GlassButtonGroupSeparator,
} from './soft-glass-button'
import { GlassMenu, GlassMenuContent, GlassMenuTrigger } from './components/liquid-glass/glass-menu'
import {
  GlassButtonGroup as OfficialGlassButtonGroup,
  GlassButtonGroupItem as OfficialGlassButtonGroupItem,
} from './components/liquid-glass/glass-button-group'
import { GlassInput } from './components/liquid-glass/glass-input'
import { GlassSelect } from './components/liquid-glass/glass-select'

const BUTTON_TINT = 0.8
const PRIMARY_TINT = 1
const THIN_OPTICS = {
  rim: 0.65, rimWidth: 0.6, bevel: 0.7,
  borderAlpha: 0, outlineAlpha: 0.04, outlineWidth: 0.5,
  inner: 0.2, reflection: 0.2, caustic: 0.2,
  mirror: 0,
  shadow: 0,
  dark: { tintColor: '#463723', tint: 0.85, borderAlpha: 0.06, outlineAlpha: 0.03 },
}
const INPUT_OPTICS = { ...THIN_OPTICS, shadow: 0.05, shadowSoftness: 0.4, shadowOffset: 0.25 }

const $ = (id: string) => document.getElementById(id) as HTMLElement | null
const click = (id: string) => ($(id) as HTMLButtonElement | null)?.click()

/** 素の入力欄へ写すガラス入力欄。値は素の欄が正本で、開くたび
    最新値を読む（ダイアログの中身は開くときに描かれる）。 */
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
      <GlassInput surface="hybrid" optics={INPUT_OPTICS}
        size="md"
        className="w-full"
        placeholder={placeholder}
        type={type}
        value={value}
        clearable={false}
        onFocus={() => { focused.current = true }}
        onBlur={() => { focused.current = false }}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          setValue(e.target.value)
          const el = $(id) as HTMLInputElement | null
          if (el) {
            el.value = e.target.value
            el.dispatchEvent(new Event('input', { bubbles: true }))
          }
        }}
      />
    </Field>
  )
}

const AUTO_VALUE = '__auto__'

/** 対象ドキュメント選択。選択肢と値は素のselectが正本で、
    接続確認で選択肢が増えたら写し直す。 */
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
    <GlassSelect surface="hybrid"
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
    // ポップアップ／ダイアログではなく、公式Button Groupの3点リーダー
    // ボタン自体が広がって設定になる形（GlassMenu＋asChild）。
    // グループを暖色のtintedにすると、広がった面もその色を引き継ぐ
    // （公式の data-glass-fill）。ダークで灰色の面にならない。
    <GlassMenu open={open} onOpenChange={setOpen}>
      <OfficialGlassButtonGroup material="tinted" size="md"
        className="craft-menu-btn bg-[#fbf6ea] text-neutral-900 dark:bg-[#463723] dark:text-white"
        aria-label="Craft連携設定">
        <GlassMenuTrigger asChild>
          <OfficialGlassButtonGroupItem className="w-10 px-0! text-lg leading-none"
            aria-label="Craft連携設定" title="Craft連携設定">
            …
          </OfficialGlassButtonGroupItem>
        </GlassMenuTrigger>
      </OfficialGlassButtonGroup>
      <GlassMenuContent align="end" sideOffset={8}
        className="w-[min(28rem,calc(100vw-2rem))]! overflow-hidden! p-5!">
        <div className="flex min-w-0 flex-col gap-2.5 overflow-hidden"
          onKeyDown={(e) => {
            // 入力欄の中のキー操作をメニューのタイプアヘッド等に奪わせない
            if (e.key !== 'Escape' && (e.target as HTMLElement).closest('input, textarea')) e.stopPropagation()
          }}>
          <h2 className="m-0 text-[17px] leading-[22px] font-semibold">Craft連携設定</h2>
          <p className="m-0 text-[14px] leading-5 opacity-70">
            API URLとAPIキーはこの端末のブラウザ内にだけ保存されます。読み込み・書き込みと、ランダム発行の登録済み除外に使います。
          </p>
          <MirrorInput id="craft-api-url" label="API URL"
            placeholder="https://connect.craft.do/links/…/api/v1" type="url" />
          <MirrorInput id="craft-api-key" label="APIキー"
            placeholder="APIキー" type="password" />
          <DocSelect />
          {/* 操作は公式Button Groupの形。接続確認と読み込みは
              1つのガラスの体に区切り線でまとめ、書き込み（主ボタン）は
              別に立てる。スマホ幅では折り返し、文字ははみ出さない。 */}
          <div className="flex flex-wrap items-center gap-2.5">
            <GlassButtonGroup surface="liquid" tint={BUTTON_TINT} size="md"
              aria-label="Craft連携の操作">
              <GlassButtonGroupItem className="max-sm:px-2.5 max-sm:text-[13px]"
                onClick={() => click('craft-test')}>
                接続確認
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem className="max-sm:px-2.5 max-sm:text-[13px]"
                onClick={() => click('craft-load')}>
                Craftから読み込む
              </GlassButtonGroupItem>
            </GlassButtonGroup>
            <GlassButton surface="liquid" tint={PRIMARY_TINT}
              size="md" material="tinted"
              className="bg-[#ffd60a] font-bold text-[#1a1400] shadow-none! max-sm:px-3 max-sm:text-[13px]"
              onClick={() => click('craft-save')}>
              Craftへ書き込む
            </GlassButton>
          </div>
          <CraftStatus />
          <GlassButton surface="liquid" tint={BUTTON_TINT} size="md"
            className="w-full" onClick={() => setOpen(false)}>
            閉じる
          </GlassButton>
        </div>
      </GlassMenuContent>
    </GlassMenu>
  )
}
