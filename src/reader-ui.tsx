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

// ボタンは影を弱めた組み立て（公式GlassLayer＋optics）を使う。
import { SoftGlassButton as GlassButton } from './soft-glass-button'
import { GlassCard } from './components/liquid-glass/glass-card'
import { GlassInput } from './components/liquid-glass/glass-input'
import { Checkbox } from './components/liquid-glass/controls/Checkbox'

const AMBER = '#ffd60a'
// ボタンはliquid＋白（ダークでは黒）の被覆を濃くする。hybridの面は
// 背後の暖色を彩度1.2倍で拾い、黄ばんで濁って見えた。被覆0.8で
// 背景の色の広がりは縁に残しつつ、面は澄んだ白寄りにする。
const BUTTON_TINT = 0.8
// tintedガラスはtintが自色の被覆率。0.8だと背後の暖色が2割混ざり
// 茶色く濁るため、主ボタンは被覆1でアクセント色そのものにする。
const PRIMARY_TINT = 1
// 項目の縁を細くする指定。hybridは縁の光が強いので、ライトではfrostedにし、
// ダークでは縁の線が出ないhybridのままにする（frostedはダークで線が出る）。
// 質感をそろえるため明暗ともhybrid（公式既定）。ライトだけfrostedにすると
// 軌道・入力欄が平面っぽくなり、tintedのアンバーだけ立体感が浮いた。
const itemSurface = (_dark: boolean) => 'hybrid' as const
const HEADER_OPTICS = { mirror: 0, shadow: 0, dark: { borderAlpha: 0.06, outlineAlpha: 0.03 } }
const THIN_OPTICS = {
  rim: 0.65, rimWidth: 0.6, bevel: 0.7,
  borderAlpha: 0, outlineAlpha: 0.04, outlineWidth: 0.5,
  inner: 0.2, reflection: 0.2, caustic: 0.2,
  // 縁が周囲を映すための絵の撮影を止める（部品ごとにページを歩く）
  mirror: 0,
  shadow: 0,
  dark: { borderAlpha: 0.06, outlineAlpha: 0.03 },
}
// 入力欄の公式既定の影は強い（shadow 1.74、softness 4.17、offset 1.82）。
const INPUT_OPTICS = { ...THIN_OPTICS, shadow: 0.05, shadowSoftness: 0.4, shadowOffset: 0.25 }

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
    <GlassInput surface={itemSurface(dark)} optics={INPUT_OPTICS}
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
      <GlassCard surface="hybrid" optics={HEADER_OPTICS} className="soft-card border-transparent! dark:border-white/5! flex items-center gap-3 rounded-full! px-5 py-2 max-sm:gap-2 max-sm:px-3.5">
        <span className="text-[17px] font-bold tracking-wide whitespace-nowrap">QR読取</span>
        <span className="text-xs opacity-60 whitespace-nowrap max-sm:hidden">プリントの所在と期限の管理</span>
      </GlassCard>
      <span className="flex-1" />
      <GlassButton surface="liquid" tint={BUTTON_TINT} asChild size="md" className="max-sm:px-3.5">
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
      <GlassButton surface="liquid" tint={PRIMARY_TINT}
        key={label || 'カメラを起動'}
        size="lg" material="tinted" className="camera-stop-btn min-w-0 flex-1 bg-[#ffd60a] font-bold text-[#1a1400] shadow-none!"
        style={{ backgroundColor: AMBER }}
        onClick={() => click('toggle-camera')}
      >
        {label || 'カメラを起動'}
      </GlassButton>
      <GlassButton surface="liquid" tint={BUTTON_TINT} size="lg" className="min-w-0 flex-1" onClick={() => click('pick-images')}>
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
      <GlassButton surface="liquid" tint={BUTTON_TINT}
        size="md"
        onClick={() => ($('manual-form') as HTMLFormElement | null)?.requestSubmit()}
      >
        追加
      </GlassButton>
    </div>
  )
}

/** 一覧（動的描画）のボタン・入力欄をガラス部品に置き換える。
    素の要素は隠して残し、クリックと値はそちらへ流す。
    素の要素は、ガラス部品が実際に描かれてから隠す。先に隠すと、
    ガラス側が描かれなかった・外された場合にボタン自体が見えなく
    なってしまう（更新・リセット時に下の項目のボタンが消えた）。
    ガラスが空になったら素の要素を戻して再度ガラス化する。 */
function enhanceDynamic(root: HTMLElement, dark: boolean): () => void {
  type Enhanced = {
    plain: HTMLElement
    root: Root
    shown: boolean
    timer: number
    cleanups: (() => void)[]
  }
  const enhanced = new Map<HTMLElement, Enhanced>()
  const failures = new WeakMap<HTMLElement, number>()
  // 画面に近づいたものだけガラス化する。一覧が50件あるとボタンだけで
  // 100個近くあり、停止時の一覧反映で一斉に生成するとガラスエンジンが
  // 詰まって他のガラスまで空になる。画面外は素の要素のまま残し、
  // 近づいたら見える前に置き換える。
  const pending = new Set<HTMLElement>()
  const restorePlain = (plain: HTMLElement) => {
    plain.style.display = ''
    delete plain.dataset.glassDone
  }
  const repairHost = (host: HTMLElement) => {
    const entry = enhanced.get(host)
    if (!entry) return
    enhanced.delete(host)
    clearTimeout(entry.timer)
    entry.cleanups.forEach((fn) => fn())
    try { entry.root.unmount() } catch { /* 既に外れている */ }
    host.remove()
    // 項目自体が消えた場合は素の要素も文書にないので戻さない。
    // 置き場所だけが外れた・空になった場合は素の要素を戻し、
    // 再度ガラス化を試みる。繰り返し失敗するものは素のまま残す
    // （見えないボタンより素のボタンがよい）。
    if (!entry.plain.isConnected) return
    restorePlain(entry.plain)
    const count = (failures.get(entry.plain) ?? 0) + 1
    failures.set(entry.plain, count)
    if (count <= 3) queue(entry.plain)
  }
  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const el = entry.target as HTMLElement
          io?.unobserve(el)
          pending.delete(el)
          // 1件の失敗で同じ通知の残りを落とさない
          try { if (el.isConnected) enhanceOne(el) } catch { /* 素のまま */ }
        }
      }, { rootMargin: '240px 0px' })
    : null
  const queue = (el: HTMLElement) => {
    if (el.dataset.glassDone) return
    if ((failures.get(el) ?? 0) > 3) return
    if (!io) { enhanceOne(el); return }
    if (pending.has(el)) return
    pending.add(el)
    io.observe(el)
    sweep()
  }
  const enhanceOne = (el: HTMLElement) => {
    if (el.dataset.glassDone) return
    const isButton = el instanceof HTMLButtonElement
    if (!isButton && !(el instanceof HTMLInputElement)) return
    el.dataset.glassDone = '1'
    const host = document.createElement('span')
    host.className = isButton ? 'glass-host-inline' : 'glass-host-block'
    // ガラスが描かれるまでは置き場所を隠し、素の要素を見せ続ける。
    // 描かれた時点で入れ替えるので、どちらか一方は必ず見える。
    host.style.display = 'none'
    el.after(host)
    let entry: Enhanced
    try {
      const r = createRoot(host)
      entry = {
        plain: el,
        root: r,
        shown: false,
        timer: 0,
        cleanups: [],
      }
      enhanced.set(host, entry)
      const show = () => {
        if (entry.shown || !host.firstElementChild) return
        entry.shown = true
        clearTimeout(entry.timer)
        host.style.display = ''
        el.style.display = 'none'
      }
      const hostMo = new MutationObserver(show)
      hostMo.observe(host, { childList: true })
      entry.cleanups.push(() => hostMo.disconnect())
      // 一定時間描かれなければ素の要素を戻して再度試みる
      entry.timer = window.setTimeout(() => {
        if (!entry.shown) repairHost(host)
      }, 2000)
      if (isButton) {
        const btn = el as HTMLButtonElement
        // 項目は差分更新で残り続け、ラベルだけが変わることがある
        // （編集⇄編集を閉じる、登録する→編集など）。同じReactルートへ
        // 描き直してガラス部品自体は使い続ける。作り直すと効果が
        // 解除されて再度かかる見え方になる。
        const renderBtn = () => {
          const primary = btn.classList.contains('primary')
          const danger = btn.classList.contains('danger')
          r.render(
            <GlassButton surface="liquid" tint={primary ? PRIMARY_TINT : BUTTON_TINT}
              size="sm"
              material={primary ? 'tinted' : 'clear'}
              className={
                primary ? 'bg-[#ffd60a] font-bold text-[#1a1400] shadow-none!'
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
        entry.cleanups.push(() => labelMo.disconnect())
      } else {
        r.render(<DynamicInput input={el as HTMLInputElement} />)
      }
      requestAnimationFrame(show)
    } catch {
      enhanced.delete(host)
      host.remove()
      restorePlain(el)
      failures.set(el, (failures.get(el) ?? 0) + 1)
    }
  }
  // IntersectionObserverの通知が起動中・画面切り替え・スクロール復元で
  // 落ちても、近づいた項目が素のまま取り残されないよう、スクロール等の
  // たびに未処理分と壊れた分だけを見直す（全件走査はしない）。
  let sweepRaf = 0
  const sweepNow = () => {
    if (document.body.classList.contains('camera-scanning')) return
    for (const [host, entry] of [...enhanced]) {
      if (!entry.plain.isConnected) continue
      if (!host.isConnected || (entry.shown && !host.firstElementChild)) {
        repairHost(host)
      }
    }
    const screen = root.closest('.screen') as HTMLElement | null
    if (screen?.hidden) return
    for (const el of [...pending]) {
      if (!el.isConnected) {
        pending.delete(el)
        io?.unobserve(el)
        continue
      }
      const rect = el.getBoundingClientRect()
      if (rect.height > 0 &&
          rect.top < window.innerHeight + 240 && rect.bottom > -240) {
        pending.delete(el)
        io?.unobserve(el)
        try { enhanceOne(el) } catch { /* 素のまま */ }
      }
    }
  }
  const sweep = () => {
    if (sweepRaf) return
    sweepRaf = requestAnimationFrame(() => {
      sweepRaf = 0
      sweepNow()
    })
  }
  const onVisibility = () => sweep()
  addEventListener('scroll', sweep, { passive: true, capture: true })
  addEventListener('resize', sweep)
  document.addEventListener('qr-screen-visibility', onVisibility)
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
        repairHost(host)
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
  sweep()
  const mo = new MutationObserver((records) => {
    for (const record of records) {
      processAdded(record.addedNodes)
      cleanupRemoved(record.removedNodes)
      // 置き場所の中身だけが外れて空になった場合は素の要素を戻す
      const target = record.target instanceof HTMLElement ? record.target : null
      const host = target?.closest<HTMLElement>('.glass-host-inline, .glass-host-block')
      if (host && enhanced.has(host)) {
        const entry = enhanced.get(host)
        if (entry?.shown && !host.firstElementChild && entry.plain.isConnected) {
          repairHost(host)
        }
      }
    }
  })
  mo.observe(root, { childList: true, subtree: true })
  // 凍結中にたまった分は、凍結が解けたら処理する
  const bodyMo = new MutationObserver(() => {
    if (document.body.classList.contains('camera-scanning')) return
    if (frozenQueue.length) {
      const queued = frozenQueue.splice(0)
      queued.forEach((node) => { if (node.isConnected) collect(node) })
    }
    sweep()
  })
  bodyMo.observe(document.body, { attributes: true, attributeFilter: ['class'] })
  return () => {
    mo.disconnect()
    bodyMo.disconnect()
    io?.disconnect()
    removeEventListener('scroll', sweep, { capture: true })
    removeEventListener('resize', sweep)
    document.removeEventListener('qr-screen-visibility', onVisibility)
    if (sweepRaf) cancelAnimationFrame(sweepRaf)
    pending.clear()
    frozenQueue.length = 0
    // 外すときは素の要素を必ず戻す。戻さないと、再度付けたときに
    // ガラス化済み扱いのままボタンが見えなくなる。
    for (const [host, entry] of [...enhanced]) {
      clearTimeout(entry.timer)
      entry.cleanups.forEach((fn) => fn())
      try { entry.root.unmount() } catch { /* 既に外れている */ }
      host.remove()
      if (entry.plain.isConnected) restorePlain(entry.plain)
    }
    enhanced.clear()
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
    <GlassInput surface={itemSurface(dark)} optics={INPUT_OPTICS}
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
        <GlassCard surface="hybrid" optics={HEADER_OPTICS} className="soft-card border-transparent! dark:border-white/5! rounded-[18px]! p-0!">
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
        <GlassButton surface="liquid" tint={BUTTON_TINT} size="sm" className="text-[#c0392b] dark:text-[#ff7a6b]" onClick={() => click('reset-temp')}>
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
        <GlassButton surface="liquid" tint={PRIMARY_TINT}
          size="lg" material="tinted" className="w-full bg-[#ffd60a] font-bold text-[#1a1400] shadow-none!"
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
          <GlassButton surface="liquid" tint={BUTTON_TINT} size="md" className="min-w-0 flex-1" onClick={() => click('export-json')}>JSONに書き出す</GlassButton>
          <GlassButton surface="liquid" tint={BUTTON_TINT} size="md" className="min-w-0 flex-1" onClick={() => click('pick-json')}>JSONを読み込む</GlassButton>
        </div>
      </Portal>
      <Portal id="craft-url-root">
        <MirrorInput id="craft-api-url" label="API URL" placeholder="https://connect.craft.do/links/…/api/v1" type="url" />
      </Portal>
      <Portal id="craft-key-root">
        <MirrorInput id="craft-api-key" label="APIキー" placeholder="APIキー" type="password" />
      </Portal>
      <Portal id="craft-actions-root">
        <div className="flex flex-wrap gap-2.5">
          {/* スマホ幅では3つ並ぶと文字がはみ出すため、文字が収まる
              幅（9rem）を下限にして折り返す。余白と文字も少し詰める。 */}
          <GlassButton surface="liquid" tint={BUTTON_TINT} size="md" className="min-w-0 flex-[1_1_9rem] max-sm:px-3 max-sm:text-[13px]" onClick={() => click('craft-test')}>接続確認</GlassButton>
          <GlassButton surface="liquid" tint={BUTTON_TINT} size="md" className="min-w-0 flex-[1_1_9rem] max-sm:px-3 max-sm:text-[13px]" onClick={() => click('craft-load')}>Craftから読み込む</GlassButton>
          <GlassButton surface="liquid" tint={PRIMARY_TINT}
            size="md" material="tinted" className="min-w-0 flex-[1_1_9rem] bg-[#ffd60a] font-bold text-[#1a1400] shadow-none! max-sm:px-3 max-sm:text-[13px]"
            onClick={() => click('craft-save')}
          >
            Craftへ書き込む
          </GlassButton>
        </div>
      </Portal>
    </>
  )
}

