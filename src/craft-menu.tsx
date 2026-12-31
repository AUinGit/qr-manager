// craft-menu.tsx — 全画面右上の3点リーダーから開くCraft連携設定。
// Craft連携は作成（ランダム発行の登録済み除外）と読取（読み込み・
// 書き込み）の両方で使うため、入口を全画面に置く。設定の正本は
// reader.jsが結線した素の要素（template.htmlの非表示の結線先）と
// localStorage qr-manager-craft-v1 で、ここはその橋渡しだけを行う。
// 二重管理にはならない。部品は公式Liquid Glass（改変なし）。
import { useEffect, useRef, useState } from 'react'

import { GlassMenu, GlassMenuContent, GlassMenuTrigger } from './components/liquid-glass/glass-menu'
import {
  GlassButtonGroup as OfficialGlassButtonGroup,
  GlassButtonGroupItem as OfficialGlassButtonGroupItem,
} from './components/liquid-glass/glass-button-group'



// 設定の中身は公式Menuの使い方通り素の行にする。メニューのガラスの
// 中に別のガラス（入力欄・ボタン）を入れると、開閉のぼかし・拡大に
// canvasが追従せず要素が重なって見えた。面色はパネルと同じ
// var(--surface) にそろえる。
const PLAIN_FIELD =
  'h-10 w-full min-w-0 rounded-full border border-black/10 bg-[var(--surface)] px-4 text-sm text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus-visible:ring-2 focus-visible:ring-[#ffd60a] dark:border-white/10'
const PLAIN_BTN =
  'inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-black/10 bg-[var(--surface)] px-4 text-sm font-semibold whitespace-nowrap text-[var(--text)] outline-none focus-visible:ring-2 focus-visible:ring-[#ffd60a] dark:border-white/10 max-sm:px-3 max-sm:text-[13px]'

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
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <input className={PLAIN_FIELD}
        placeholder={placeholder}
        type={type}
        value={value}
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
    </label>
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
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">対象ドキュメント</span>
      <select className={PLAIN_FIELD} value={state.value}
        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
          const v = e.target.value
          const el = $('craft-doc-select') as HTMLSelectElement | null
          if (!el) return
          el.value = v === AUTO_VALUE ? '' : v
          el.dispatchEvent(new Event('change', { bubbles: true }))
          setState(read())
        }}>
        {state.options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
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
    // 動きは公式の tempo="quick" で抑えめにする（開き約250ms・閉じ
    // 約200msで収まる。形・膨らみ自体は公式のまま）。
    <GlassMenu open={open} onOpenChange={setOpen} tempo="quick">
      <OfficialGlassButtonGroup material="tinted" size="md" tempo="quick"
        className="craft-menu-btn bg-[#fbf6ea] text-neutral-900 dark:bg-[#3d2f1d] dark:text-white"
        aria-label="Craft連携設定">
        <GlassMenuTrigger asChild>
          <OfficialGlassButtonGroupItem className="px-0 text-lg leading-none"
            aria-label="Craft連携設定" title="Craft連携設定">
            …
          </OfficialGlassButtonGroupItem>
        </GlassMenuTrigger>
      </OfficialGlassButtonGroup>
      <GlassMenuContent align="end" sideOffset={8}
        className="w-[min(26rem,calc(100vw-2rem))]">
        <div className="flex min-w-0 flex-col gap-2.5 p-3.5"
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
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={PLAIN_BTN} onClick={() => click('craft-test')}>
              接続確認
            </button>
            <button type="button" className={PLAIN_BTN} onClick={() => click('craft-load')}>
              Craftから読み込む
            </button>
            <button type="button"
              className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-black/10 bg-[#ffd60a] px-4 text-sm font-bold whitespace-nowrap text-[#1a1400] outline-none focus-visible:ring-2 focus-visible:ring-[#ffd60a] max-sm:px-3 max-sm:text-[13px]"
              onClick={() => click('craft-save')}>
              Craftへ書き込む
            </button>
          </div>
          <CraftStatus />
          <button type="button" className={`${PLAIN_BTN} w-full`} onClick={() => setOpen(false)}>
            閉じる
          </button>
        </div>
      </GlassMenuContent>
    </GlassMenu>
  )
}
