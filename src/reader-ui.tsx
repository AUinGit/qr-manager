// reader-ui.tsx — 読取画面の見た目層（app-ui.tsxが3画面分をまとめて描く）。
// 部品は公式Liquid Glass UI（src/components/liquid-glass/、改変なし）をそのまま使い、
// カスタマイズはpropsとclassNameのみ。機能ロジックは既存assets/reader.jsが持ち、
// ここは素の要素（reader.jsが結線済み）への橋渡しと、動的に描かれる一覧の
// ボタン・入力欄のガラス化だけを行う。公式部品がない要素（カメラ映像、
// ドロップ枠、凡例、バッジ、一覧カードの面）は素のCSSのまま。
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { Field, FieldLabel } from '@ui-sdk/react/field'

import { GlassButton } from './components/liquid-glass/glass-button'
import { GlassCard } from './components/liquid-glass/glass-card'
import { GlassInput } from './components/liquid-glass/glass-input'
import { Checkbox } from './components/liquid-glass/controls/Checkbox'

const AMBER = '#f5b301'
// 項目の縁を細くする指定。hybridは縁の光が強いので、ライトではfrostedにし、
// ダークでは縁の線が出ないhybridのままにする（frostedはダークで線が出る）。
// 質感をそろえるため明暗ともhybrid（公式既定）。ライトだけfrostedにすると
// 軌道・入力欄が平面っぽくなり、tintedのアンバーだけ立体感が浮いた。
const itemSurface = (_dark: boolean) => 'hybrid' as const
const HEADER_OPTICS = { mirror: 0, dark: { borderAlpha: 0.06, outlineAlpha: 0.03 } }
const THIN_OPTICS = {
  rim: 0.65, rimWidth: 0.6, bevel: 0.7,
  borderAlpha: 0, outlineAlpha: 0.04, outlineWidth: 0.5,
  inner: 0.2, reflection: 0.2, caustic: 0.2,
  // 縁が周囲を映すための絵の撮影を止める（部品ごとにページを歩く）
  mirror: 0,
  dark: { borderAlpha: 0.06, outlineAlpha: 0.03 },
}

const $ = (id: string) => document.getElementById(id) as HTMLElement | null
const click = (id: string) => ($(id) as HTMLButtonElement | null)?.click()

// 明暗は全体で1つのリスナーを共有する（部品ごとに付けない）
const darkMq = matchMedia('(prefers-color-scheme: dark)')
const darkListeners = new Set<() => void>()
darkMq.addEventListener('change', () => darkListeners.forEach((fn) => fn()))
function useDark(): boolean {
  const [dark, setDark] = useState(darkMq.matches)
  useEffect(() => {
    const on = () => setDark(darkMq.matches)
    darkListeners.add(on)
    on()
    return () => { darkListeners.delete(on) }
  }, [])
  return dark
}

/** 素の要素の文字を追う（カメラボタンの起動／停止など）。 */
function useText(id: string): string {
  const [text, setText] = useState(() => $(id)?.textContent ?? '')
  useEffect(() => {
    const el = $(id)
    if (!el) return
    const mo = new MutationObserver(() => setText(el.textContent ?? ''))
    mo.observe(el, { childList: true, characterData: true, subtree: true })
    return () => mo.disconnect()
  }, [id])
  return text
}

function Portal({ id, children }: { id: string; children: React.ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => { setHost($(id)) }, [id])
  return host ? createPortal(children, host) : null
}

/** 素の入力欄へ写すガラス入力欄。値は素の欄が正本。 */
function MirrorInput({ id, label, placeholder, list, inputMode, maxLength, type }: {
  id: string; label?: string; placeholder?: string; list?: string
  inputMode?: 'numeric' | 'text' | 'search'; maxLength?: number; type?: string
}) {
  const dark = useDark()
  const [value, setValue] = useState(() => ($(id) as HTMLInputElement | null)?.value ?? '')
  const focused = useRef(false)
  // reader.js側で値が変わったら写す（手入力の確定で空になる等）。
  // ポーリングはせず、素の欄のinputイベントで受ける（reader.jsは
  // プログラムで空にするときもinputを流す）。
  useEffect(() => {
    const el = $(id) as HTMLInputElement | null
    if (!el) return
    const onInput = () => {
      // カメラ読み取り中は描画を凍結する（reader.jsのcamera-scanning）
      if (document.body.classList.contains('camera-scanning')) return
      if (!focused.current) setValue((prev) => (prev === el.value ? prev : el.value))
    }
    el.addEventListener('input', onInput)
    return () => el.removeEventListener('input', onInput)
  }, [id])
  const input = (
    <GlassInput surface={itemSurface(dark)} optics={THIN_OPTICS}
      size="md"
      className="w-full"
      placeholder={placeholder}
      list={list}
      inputMode={inputMode}
      maxLength={maxLength}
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
  )
  return label ? (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      {input}
    </Field>
  ) : input
}

function MirrorCheckbox({ id, label, dark }: { id: string; label: string; dark: boolean }) {
  const [checked, setChecked] = useState(() => ($(id) as HTMLInputElement | null)?.checked ?? false)
  useEffect(() => {
    const el = $(id) as HTMLInputElement | null
    if (!el) return
    const onChange = () => {
      if (document.body.classList.contains('camera-scanning')) return
      setChecked((prev) => (prev === el.checked ? prev : el.checked))
    }
    el.addEventListener('change', onChange)
    return () => el.removeEventListener('change', onChange)
  }, [id])
  return (
    <Checkbox
      size="md" theme={dark ? 'dark' : 'light'} color={AMBER}
      label={label}
      checked={checked}
      onChange={(next: boolean) => {
        setChecked(next)
        const el = $(id) as HTMLInputElement | null
        if (el) {
          el.checked = next
          el.dispatchEvent(new Event('change', { bubbles: true }))
        }
      }}
    />
  )
}

function Header() {
  const dark = useDark()
  return (
    <>
      <GlassCard surface="hybrid" optics={HEADER_OPTICS} className="border-transparent! dark:border-white/5! flex items-center gap-3 rounded-full! px-5 py-2 max-sm:gap-2 max-sm:px-3.5">
        <span className="text-[17px] font-bold tracking-wide whitespace-nowrap">QR読取</span>
        <span className="text-xs opacity-60 whitespace-nowrap max-sm:hidden">プリントの所在と期限の管理</span>
      </GlassCard>
      <span className="flex-1" />
      <GlassButton surface={itemSurface(dark)} asChild size="md" className="max-sm:px-3.5">
        <a href="index.html" className="font-semibold whitespace-nowrap">← 選択へ戻る</a>
      </GlassButton>
    </>
  )
}

function ScanActions() {
  const dark = useDark()
  const label = useText('toggle-camera')
  return (
    <div className="flex flex-wrap gap-2.5">
      {/* ラベル切り替え（起動⇄停止）で作り直す。使い回すと、停止後に
          tintedガラスの色取得が戻らずアクセントカラーが消えることがある。
          背景色はインラインでも指定し、色取得の対象を確実にする。 */}
      <GlassButton surface={itemSurface(dark)}
        key={label || 'カメラを起動'}
        size="lg" material="tinted" className="camera-stop-btn min-w-0 flex-1 bg-[#f5b301]/85 font-bold text-[#1a1400] shadow-none!"
        style={{ backgroundColor: AMBER }}
        onClick={() => click('toggle-camera')}
      >
        {label || 'カメラを起動'}
      </GlassButton>
      <GlassButton surface={itemSurface(dark)} size="lg" className="min-w-0 flex-1" onClick={() => click('pick-images')}>
        画像から読み取る
      </GlassButton>
    </div>
  )
}

function ManualRow() {
  const dark = useDark()
  return (
    <div className="flex items-center gap-2.5">
      <div className="min-w-0 flex-1">
        <MirrorInput id="manual-id" placeholder="IDを手入力（英数字）" />
      </div>
      <GlassButton surface={itemSurface(dark)}
        size="md"
        onClick={() => ($('manual-form') as HTMLFormElement | null)?.requestSubmit()}
      >
        追加
      </GlassButton>
    </div>
  )
}

/** 一覧（動的描画）のボタン・入力欄をガラス部品に置き換える。
    素の要素は隠して残し、クリックと値はそちらへ流す。 */
function enhanceDynamic(root: HTMLElement, dark: boolean): () => void {
  const roots = new Map<HTMLElement, Root>()
  const cleanups = new Map<HTMLElement, () => void>()
  // 画面に近づいたものだけガラス化する。一覧が50件あるとボタンだけで
  // 100個近くあり、停止時の一覧反映で一斉に生成するとガラスエンジンが
  // 詰まって他のガラスまで空になる。画面外は素の要素のまま残し、
  // 近づいたら見える前に置き換える。
  const pending = new Set<HTMLElement>()
  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const el = entry.target as HTMLElement
          io?.unobserve(el)
          pending.delete(el)
          if (el.isConnected) enhanceOne(el)
        }
      }, { rootMargin: '240px 0px' })
    : null
  const queue = (el: HTMLElement) => {
    if (!io) { enhanceOne(el); return }
    if (pending.has(el)) return
    pending.add(el)
    io.observe(el)
  }
  const enhanceOne = (el: HTMLElement) => {
    if (el.dataset.glassDone) return
    if (el instanceof HTMLButtonElement) {
      const btn = el
      btn.dataset.glassDone = '1'
      const host = document.createElement('span')
      host.className = 'glass-host-inline'
      btn.after(host)
      btn.style.display = 'none'
      const r = createRoot(host)
      roots.set(host, r)
      // 項目は差分更新で残り続け、ラベルだけが変わることがある
      // （編集⇄編集を閉じる、登録する→編集など）。同じReactルートへ
      // 描き直してガラス部品自体は使い続ける。作り直すと効果が
      // 解除されて再度かかる見え方になる。
      const renderBtn = () => {
        const primary = btn.classList.contains('primary')
        const danger = btn.classList.contains('danger')
        r.render(
          <GlassButton surface={itemSurface(dark)}
            size="sm"
            material={primary ? 'tinted' : 'clear'}
            className={
              primary ? 'bg-[#f5b301]/85 font-bold text-[#1a1400] shadow-none!'
              : danger ? 'text-[#c0392b] dark:text-[#ff7a6b]'
              : ''
            }
            onClick={() => btn.click()}
          >
            {btn.textContent ?? ''}
          </GlassButton>,
        )
      }
      renderBtn()
      const labelMo = new MutationObserver(renderBtn)
      labelMo.observe(btn, {
        childList: true, characterData: true, subtree: true,
        attributes: true, attributeFilter: ['class'],
      })
      cleanups.set(host, () => labelMo.disconnect())
    } else if (el instanceof HTMLInputElement) {
      const input = el
      input.dataset.glassDone = '1'
      const host = document.createElement('span')
      host.className = 'glass-host-block'
      input.after(host)
      input.style.display = 'none'
      const r = createRoot(host)
      roots.set(host, r)
      r.render(<DynamicInput input={input} />)
    }
  }
  // 増えた分だけ処理する。以前は変化のたびに一覧全体を走査し直して
  // いたため、ガラス化で置き場所を挿すたびに全件走査が連鎖していた。
  const CANDIDATE = 'button.btn:not([data-glass-done]), input.field:not([data-glass-done])'
  const frozenQueue: HTMLElement[] = []
  const collect = (node: Node) => {
    if (!(node instanceof HTMLElement)) return
    // 自分で挿したガラスの置き場所は対象外
    if (node.closest('.glass-host-inline, .glass-host-block')) return
    if (node.matches(CANDIDATE)) queue(node)
    node.querySelectorAll<HTMLElement>(CANDIDATE).forEach(queue)
  }
  const processAdded = (nodes: NodeList) => {
    // カメラ読み取り中はガラス置換も止める（停止後にまとめて処理）
    if (document.body.classList.contains('camera-scanning')) {
      nodes.forEach((node) => { if (node instanceof HTMLElement) frozenQueue.push(node) })
      return
    }
    nodes.forEach(collect)
  }
  const cleanupRemoved = (nodes: NodeList) => {
    nodes.forEach((node) => {
      if (!(node instanceof HTMLElement)) return
      const hosts: HTMLElement[] = []
      if (node.classList.contains('glass-host-inline') ||
          node.classList.contains('glass-host-block')) hosts.push(node)
      node.querySelectorAll<HTMLElement>('.glass-host-inline, .glass-host-block')
        .forEach((host) => hosts.push(host))
      hosts.forEach((host) => {
        // 並び替えで移動しただけの項目は、通知が届く時点では
        // 既に文書へ戻っている。その場合はガラスを解除しない。
        if (host.isConnected) return
        const cleanup = cleanups.get(host)
        if (cleanup) { cleanup(); cleanups.delete(host) }
        const r = roots.get(host)
        if (r) { r.unmount(); roots.delete(host) }
      })
      const dropPending = (el: HTMLElement) => {
        if (el.isConnected) return
        if (pending.delete(el)) io?.unobserve(el)
      }
      if (node.matches('button.btn, input.field')) dropPending(node)
      node.querySelectorAll<HTMLElement>('button.btn, input.field').forEach(dropPending)
    })
  }
  root.querySelectorAll<HTMLElement>(CANDIDATE).forEach(queue)
  const mo = new MutationObserver((records) => {
    for (const record of records) {
      processAdded(record.addedNodes)
      cleanupRemoved(record.removedNodes)
    }
  })
  mo.observe(root, { childList: true, subtree: true })
  // 凍結中にたまった分は、凍結が解けたら処理する
  const bodyMo = new MutationObserver(() => {
    if (document.body.classList.contains('camera-scanning')) return
    if (!frozenQueue.length) return
    const queued = frozenQueue.splice(0)
    queued.forEach((node) => { if (node.isConnected) collect(node) })
  })
  bodyMo.observe(document.body, { attributes: true, attributeFilter: ['class'] })
  return () => {
    mo.disconnect()
    bodyMo.disconnect()
    io?.disconnect()
    pending.clear()
    frozenQueue.length = 0
    cleanups.forEach((fn) => fn())
    cleanups.clear()
    roots.forEach((r) => r.unmount())
    roots.clear()
  }
}

function DynamicInput({ input }: { input: HTMLInputElement }) {
  const dark = useDark()
  const [value, setValue] = useState(input.value)
  const focused = useRef(false)
  // 項目が差分更新で残ったまま値だけ変わることがある（一括変更など）。
  // 素の欄の値を同じガラス入力欄へ写し、部品は作り直さない。
  useEffect(() => {
    const onInput = () => {
      if (!focused.current) {
        setValue((prev) => (prev === input.value ? prev : input.value))
      }
    }
    input.addEventListener('input', onInput)
    return () => input.removeEventListener('input', onInput)
  }, [input])
  return (
    <GlassInput surface={itemSurface(dark)} optics={THIN_OPTICS}
      size="md"
      className="w-full"
      placeholder={input.placeholder || undefined}
      list={input.getAttribute('list') ?? undefined}
      inputMode={(input.getAttribute('inputmode') as 'numeric' | null) ?? undefined}
      maxLength={input.maxLength > 0 ? input.maxLength : undefined}
      value={value}
      clearable={false}
      onFocus={() => { focused.current = true }}
      onBlur={() => {
        focused.current = false
        setValue((prev) => (prev === input.value ? prev : input.value))
      }}
      onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
        setValue(e.target.value)
        input.value = e.target.value
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }}
    />
  )
}

export function ReaderApp() {
  const dark = useDark()
  useEffect(() => {
    document.body.classList.add('glass-on')
    // パネル（section）を公式GlassCardの中へ移す。中の結線はそのまま生きる。
    // ただし一覧を含むパネルは包まない。一覧が増えるとパネル全体が
    // 数千px級のガラスcanvasになり、共有シートがGPUの上限を超えて
    // 他のガラス（ボタン・入力欄）まで空になってしまうため。
    // 一覧パネルは通常の面（reader.cssの.panel）のままにし、
    // 中のボタン・入力欄だけガラスにする。
    document.querySelectorAll<HTMLElement>('.reader-main > section.panel').forEach((section) => {
      if (section.dataset.glassWrapped) return
      if (section.querySelector('#temp-list, #all-list')) return
      section.dataset.glassWrapped = '1'
      const host = document.createElement('div')
      host.className = 'glass-panel-host'
      section.before(host)
      const r = createRoot(host)
      r.render(
        <GlassCard surface="hybrid" optics={HEADER_OPTICS} className="border-transparent! dark:border-white/5! rounded-[18px]! p-0!">
          <div ref={(el) => { if (el && section.parentElement !== el) el.appendChild(section) }} />
        </GlassCard>,
      )
    })
    const cleanups: (() => void)[] = []
    for (const id of ['temp-list', 'all-list']) {
      const el = $(id)
      if (el) cleanups.push(enhanceDynamic(el, dark))
    }
    return () => cleanups.forEach((fn) => fn())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <>
      <Portal id="reader-header-root"><Header /></Portal>
      <Portal id="scan-actions-root"><ScanActions /></Portal>
      <Portal id="manual-root"><ManualRow /></Portal>
      <Portal id="reset-root">
        <GlassButton surface={itemSurface(dark)} size="sm" className="text-[#c0392b] dark:text-[#ff7a6b]" onClick={() => click('reset-temp')}>
          リセット
        </GlassButton>
      </Portal>
      <Portal id="bulk-location-root"><MirrorInput id="bulk-location" label="所在" placeholder="例：家・机" list="location-list" /></Portal>
      <Portal id="bulk-deadline-root"><MirrorInput id="bulk-deadline" label="期限（yyyymmdd）" placeholder="例：20260115" inputMode="numeric" maxLength={8} /></Portal>
      <Portal id="bulk-name-root"><MirrorInput id="bulk-name" label="名称" placeholder="教材名" /></Portal>
      <Portal id="bulk-subject-root"><MirrorInput id="bulk-subject" label="教科" placeholder="例：数学" list="subject-list" /></Portal>
      <Portal id="bulk-note-root"><MirrorInput id="bulk-note" label="注釈" placeholder="自由なメモ" /></Portal>
      <Portal id="bulk-checks-root">
        <div className="flex flex-col gap-2">
          <MirrorCheckbox id="bulk-clear-deadline" label="期限を消す（全件）" dark={dark} />
          <MirrorCheckbox id="bulk-reset-after" label="適用後に一時リストを空にする" dark={dark} />
        </div>
      </Portal>
      <Portal id="bulk-submit-root">
        <GlassButton surface={itemSurface(dark)}
          size="lg" material="tinted" className="w-full bg-[#f5b301]/85 font-bold text-[#1a1400] shadow-none!"
          onClick={() => ($('bulk-form') as HTMLFormElement | null)?.requestSubmit()}
        >
          一時リストの全件に適用
        </GlassButton>
      </Portal>
      <Portal id="search-root">
        <MirrorInput id="search" placeholder="名称・ID・所在・教科で検索" type="search" />
      </Portal>
      <Portal id="data-actions-root">
        <div className="flex flex-wrap gap-2.5">
          <GlassButton surface={itemSurface(dark)} size="md" className="min-w-0 flex-1" onClick={() => click('export-json')}>JSONに書き出す</GlassButton>
          <GlassButton surface={itemSurface(dark)} size="md" className="min-w-0 flex-1" onClick={() => click('pick-json')}>JSONを読み込む</GlassButton>
        </div>
      </Portal>
    </>
  )
}

