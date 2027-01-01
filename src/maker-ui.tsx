// maker-ui.tsx — 作成画面の見た目層（app-ui.tsxが3画面分をまとめて描く）。
// 部品は公式Liquid Glass UI（src/components/liquid-glass/、改変なし）をそのまま使い、
// カスタマイズはpropsとclassNameのみ。機能ロジックは既存assets/maker.jsが持ち、
// ここは非表示の素の要素（maker.jsが結線済み）への橋渡しだけを行う。
import { memo, useEffect, useRef, useState } from 'react'
import { Field, FieldLabel } from '@ui-sdk/react/field'

import { GlassAccordion, GlassAccordionContent, GlassAccordionItem, GlassAccordionTrigger } from './components/liquid-glass/glass-accordion'
// ボタンは影を弱めた組み立て（公式GlassLayer＋optics）を使う。
import { SoftGlassButton as GlassButton, SoftGlassButtonGroup as GlassButtonGroup, SoftGlassButtonGroupItem as GlassButtonGroupItem, SoftGlassButtonGroupText as GlassButtonGroupText } from './soft-glass-button'
import { GlassCard } from './components/liquid-glass/glass-card'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle, GlassDialogTrigger } from './components/liquid-glass/glass-dialog'
import { GlassInput } from './components/liquid-glass/glass-input'
import { GlassSelect } from './components/liquid-glass/glass-select'
import { GlassTabs } from './components/liquid-glass/glass-tabs'
import { RangeSlider } from './components/liquid-glass/controls/RangeSlider'
import { Switch } from './components/liquid-glass/controls/Switch'
import { CraftMenuButton } from './craft-menu'

const AMBER = '#ffd60a'
// ボタンはliquid＋白（ダークでは黒）の被覆を濃くする。hybridの面は
// 背後の暖色を彩度1.2倍で拾い、黄ばんで濁って見えた。被覆0.8で
// 背景の色の広がりは縁に残しつつ、面は澄んだ白寄りにする。
const BUTTON_TINT = 1
// tintedガラスはtintが自色の被覆率。0.8だと背後の暖色が2割混ざり
// 茶色く濁るため、主ボタンは被覆1でアクセント色そのものにする。
const PRIMARY_TINT = 1
// 質感をそろえるため明暗ともhybrid（公式既定）。ライトだけfrostedにすると
// 軌道・入力欄が平面っぽくなり、tintedのアンバーだけ立体感が浮いた。
const itemSurface = (_dark: boolean) => 'hybrid' as const
const HEADER_OPTICS = { mirror: 0, shadow: 0, dark: { tintColor: '#3d2f1d', tint: 1, borderAlpha: 0.06, outlineAlpha: 0.03 } }
const IMPORT_OPTIONS = [{ value: 'append', label: '追加' }, { value: 'replace', label: '置き換え' }]
const EC_OPTIONS = ['L', 'M', 'Q', 'H'].map((v) => ({ value: v, label: v }))
const LEFT_DEFAULT = ['input', 'import', 'random']
const RIGHT_DEFAULT = ['qr', 'order']
const THIN_OPTICS = {
  rim: 0.65, rimWidth: 0.6, bevel: 0.7,
  borderAlpha: 0, outlineAlpha: 0.04, outlineWidth: 0.5,
  inner: 0.2, reflection: 0.2, caustic: 0.2,
  // 縁が周囲を映すための絵の撮影を止める（部品ごとにページを歩く）
  mirror: 0,
  // カード／アコーディオンのガラス自体は影なし（公式既定も0）。
  shadow: 0,
  dark: { tintColor: '#3d2f1d', tint: 1, borderAlpha: 0.06, outlineAlpha: 0.03 },
}
// 入力欄の公式既定の影は強い（shadow 1.74、softness 4.17、offset 1.82）。
// 濁りになるため大きく弱める。
const INPUT_OPTICS = { ...THIN_OPTICS, shadow: 0.05, shadowSoftness: 0.4, shadowOffset: 0.25 }

const $ = (id: string) => document.getElementById(id) as HTMLElement | null
const click = (id: string) => ($(id) as HTMLButtonElement | null)?.click()
// 公式部品がない素の要素（ドロップ枠・貼り付け欄・色欄・発行結果）は、
// 非表示置き場から移すのではなく、ここでその場に描く。移動方式では
// 再読み込み時に他のボタンを押すまで出てこないことが実機で起きた。
// maker.js側は委譲と出現時の初期化で結線する。
const fire = (el: HTMLElement, type: string) =>
  el.dispatchEvent(new Event(type, { bubbles: true }))

type Snap = {
  count: string; save: string; page: string; selection: string; cellLabel: string
  prevDis: boolean; nextDis: boolean; undoDis: boolean; redoDis: boolean
  size: number; sizeText: string; ec: string; importMode: string
  comma: boolean; numbers: boolean; frames: boolean
  version: string; versionOpts: { value: string; label: string }[]
  direction: string; directionOpts: { value: string; label: string }[]
  warn: string; cellValue: string; seqCleared: boolean; entries: number
}

// 選択肢は初期化時に決まって変わらないため、一度だけ読む
const optsCache = new Map<string, { value: string; label: string }[]>()
function opts(id: string) {
  let cached = optsCache.get(id)
  if (!cached) {
    const el = $(id) as HTMLSelectElement | null
    cached = el ? Array.from(el.options).map((o) => ({ value: o.value, label: o.textContent ?? o.value })) : []
    if (cached.length) optsCache.set(id, cached)
  }
  return cached
}
function activeValue(id: string) {
  return document.querySelector(`#${id} button.active`)?.getAttribute('data-value') ?? ''
}
function checked(id: string) {
  return $(id)?.getAttribute('aria-checked') === 'true'
}
function takeSnap(): Snap {
  const count = $('count-label')?.textContent ?? ''
  return {
    count,
    save: $('save-state')?.textContent ?? '',
    page: $('page-label')?.textContent ?? '',
    selection: $('selection-label')?.textContent ?? '',
    cellLabel: $('cell-label')?.textContent ?? '',
    prevDis: ($('prev-page') as HTMLButtonElement | null)?.disabled ?? true,
    nextDis: ($('next-page') as HTMLButtonElement | null)?.disabled ?? true,
    undoDis: ($('undo-btn') as HTMLButtonElement | null)?.disabled ?? true,
    redoDis: ($('redo-btn') as HTMLButtonElement | null)?.disabled ?? true,
    size: parseFloat(($('size-slider') as HTMLInputElement | null)?.value ?? '0.8'),
    sizeText: $('size-value')?.textContent ?? '',
    ec: activeValue('ec-segmented'),
    importMode: activeValue('import-mode'),
    comma: checked('comma-switch'),
    numbers: checked('numbers-switch'),
    frames: checked('frames-switch'),
    version: ($('version-select') as HTMLSelectElement | null)?.value ?? '0',
    versionOpts: opts('version-select'),
    direction: ($('direction-select') as HTMLSelectElement | null)?.value ?? '0',
    directionOpts: opts('direction-select'),
    warn: ($('overflow-warn') as HTMLElement | null)?.hidden ? '' : ($('overflow-warn')?.textContent ?? ''),
    cellValue: ($('cell-input') as HTMLInputElement | null)?.value ?? '',
    seqCleared: (($('seq-input') as HTMLInputElement | null)?.value ?? '') === '',
    entries: parseInt(count, 10) || 0,
  }
}

function sameSnap(a: Snap, b: Snap): boolean {
  return a.count === b.count && a.save === b.save && a.page === b.page &&
    a.selection === b.selection && a.cellLabel === b.cellLabel &&
    a.prevDis === b.prevDis && a.nextDis === b.nextDis &&
    a.undoDis === b.undoDis && a.redoDis === b.redoDis &&
    a.size === b.size && a.sizeText === b.sizeText && a.ec === b.ec &&
    a.importMode === b.importMode && a.comma === b.comma &&
    a.numbers === b.numbers && a.frames === b.frames &&
    a.version === b.version && a.direction === b.direction &&
    a.warn === b.warn && a.cellValue === b.cellValue &&
    a.seqCleared === b.seqCleared && a.entries === b.entries
}

/** 素の要素の変化をイベントで受けて写す（ポーリングはしない）。
    変化は1フレームに1回へまとめ、値が同じなら再描画しない。 */
function useSnap(): Snap {
  const [snap, setSnap] = useState<Snap>(takeSnap)
  const snapRef = useRef(snap)
  useEffect(() => {
    let raf = 0
    const flush = () => {
      raf = 0
      const next = takeSnap()
      if (!sameSnap(snapRef.current, next)) {
        snapRef.current = next
        setSnap(next)
      }
    }
    const schedule = () => {
      // 他の画面を表示している間は描画しない（戻ったときに取り直す）
      if (document.documentElement.dataset.screen !== 'maker') return
      if (!raf) raf = requestAnimationFrame(flush)
    }
    const onScreen = (e: Event) => {
      const d = (e as CustomEvent).detail
      if (d && d.view === 'maker' && d.visible) schedule()
    }
    document.addEventListener('qr-screen-visibility', onScreen)
    const mo = new MutationObserver(schedule)
    // 文字が変わる表示
    for (const id of ['count-label', 'save-state', 'page-label',
      'selection-label', 'cell-label', 'size-value', 'overflow-warn']) {
      const el = $(id)
      if (el) mo.observe(el, { childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] })
    }
    // 無効状態・選択状態・スイッチ状態
    for (const id of ['prev-page', 'next-page', 'undo-btn', 'redo-btn']) {
      const el = $(id)
      if (el) mo.observe(el, { attributes: true, attributeFilter: ['disabled'] })
    }
    for (const id of ['ec-segmented', 'import-mode']) {
      const el = $(id)
      if (el) mo.observe(el, { attributes: true, attributeFilter: ['class'], subtree: true })
    }
    for (const id of ['comma-switch', 'numbers-switch', 'frames-switch']) {
      const el = $(id)
      if (el) mo.observe(el, { attributes: true, attributeFilter: ['aria-checked'] })
    }
    // 値がプロパティで変わる入力（スライダー・セレクト・結線用入力欄）
    document.addEventListener('input', schedule, true)
    document.addEventListener('change', schedule, true)
    const onVisible = () => { if (!document.hidden && raf) { cancelAnimationFrame(raf); flush() } }
    document.addEventListener('visibilitychange', onVisible)
    schedule()
    return () => {
      mo.disconnect()
      document.removeEventListener('input', schedule, true)
      document.removeEventListener('change', schedule, true)
      document.removeEventListener('visibilitychange', onVisible)
      document.removeEventListener('qr-screen-visibility', onScreen)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])
  return snap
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

/** 非表示の素の入力欄へ値を写してイベントを流す。 */
function mirror(id: string, value: string, type = 'input') {
  const el = $(id) as HTMLInputElement | null
  if (!el) return
  el.value = value
  fire(el, type)
}

function Section({ value, title, children }: { value: string; title: string; children: React.ReactNode }) {
  return (
    <GlassAccordionItem value={value}>
      <GlassAccordionTrigger className="h-10! max-sm:h-11! px-4! py-0! items-center! text-sm! font-bold! no-underline! hover:no-underline!">
        {title}
      </GlassAccordionTrigger>
      <GlassAccordionContent className="px-4! pb-4! text-sm! leading-normal! text-current!">
        <div className="flex flex-col gap-3">{children}</div>
      </GlassAccordionContent>
    </GlassAccordionItem>
  )
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-[13px] font-medium opacity-60">{children}</div>
}

// 区画ごとにメモ化する。選択移動では入力区画だけ、大きさ変更では
// QR設定区画だけが描き直され、他のガラス部品は触らない。
const InputSection = memo(function InputSection({ cellLabel, cellValue, selection, seqCleared, dark }: {
  cellLabel: string; cellValue: string; selection: string; seqCleared: boolean; dark: boolean
}) {
  const [seq, setSeq] = useState('')
  const [cell, setCell] = useState('')
  const cellFocus = useRef(false)
  const seqWrap = useRef<HTMLDivElement | null>(null)
  const cellWrap = useRef<HTMLDivElement | null>(null)
  const seqInputEl = () => seqWrap.current?.querySelector('input')
  const cellInputEl = () => cellWrap.current?.querySelector('input')

  // 選択が変わったらマス編集欄へ写す（編集中は触らない）
  useEffect(() => {
    if (!cellFocus.current) setCell(cellValue)
  }, [cellValue, selection])
  // 追加後にmaker.jsが空にしたらこちらも空にする
  useEffect(() => { if (seqCleared && document.activeElement !== seqInputEl()) setSeq('') }, [seqCleared])

  const addSeq = () => {
    mirror('seq-input', seq)
    click('seq-add')
    setSeq('')
    seqInputEl()?.focus()
  }
  const commitCell = () => {
    const hidden = $('cell-input') as HTMLInputElement | null
    if (!hidden) return
    hidden.value = cell
    hidden.dataset.dirty = '1'
    fire(hidden, 'blur')
  }

  return (
      <Section value="input" title="入力">
        <div className="flex items-center gap-2">
          <div ref={seqWrap} className="min-w-0 flex-1">
          <GlassInput surface={itemSurface(dark)} optics={INPUT_OPTICS}
            size="md"
            className="w-full"
            placeholder="左上から順に追加（Enterで確定）"
            value={seq}
            clearable={false}
            onValueChange={(next: string) => {
              setSeq(next)
              mirror('seq-input', next)
            }}
            onKeyDown={(e: React.KeyboardEvent) => {
              if (e.key === 'Enter') addSeq()
              if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z') && seq) e.stopPropagation()
            }}
          />
          </div>
          <GlassButton surface="liquid" tint={PRIMARY_TINT} size="md" material="tinted" className="bg-[#ffd60a] text-[#1a1400] shadow-none!" onClick={addSeq}>
            追加
          </GlassButton>
        </div>
        <Field>
          <FieldLabel>{cellLabel || '選択中のマス'}</FieldLabel>
          <div ref={cellWrap}>
          <GlassInput surface={itemSurface(dark)} optics={INPUT_OPTICS}
            size="md"
            className="w-full"
            placeholder="シートのマスを選んで編集"
            value={cell}
            clearable={false}
            onFocus={() => { cellFocus.current = true }}
            onValueChange={(next: string) => {
              setCell(next)
              const el = cellInputEl()
              if (el) el.dataset.dirty = '1'
              const hidden = $('cell-input') as HTMLInputElement | null
              if (hidden) { hidden.value = next; hidden.dataset.dirty = '1' }
            }}
            onKeyDown={(e: React.KeyboardEvent) => {
              if (e.key === 'Enter') { commitCell(); cellInputEl()?.blur() }
              if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z') && cell) e.stopPropagation()
            }}
            onBlur={() => { cellFocus.current = false; commitCell() }}
          />
          </div>
        </Field>
      </Section>
  )
})

const ImportSection = memo(function ImportSection({ importMode, comma, dark }: {
  importMode: string; comma: boolean; dark: boolean
}) {
  const theme = dark ? 'dark' : 'light'
  return (
      <Section value="import" title="インポート">
        <div className="drop-zone" id="maker-drop-zone" role="button" tabIndex={0}>
          CSV／テキストファイルをクリックして選択、またはドロップ
        </div>
        <textarea className="field" id="paste-area"
          placeholder="ここに貼り付けても取り込めます（1行に1件）" />
        <div className="flex flex-wrap items-center gap-2">
          <GlassTabs surface={itemSurface(dark)}
            aria-label="取り込み方"
            size="md"
            className="min-w-0 flex-1 basis-40 [&>button]:flex-1"
            highlightClassName="bg-[#ffd60a] text-[#1a1400]"
            value={importMode || 'append'}
            onValueChange={(v: string) => {
              document.querySelector<HTMLButtonElement>(`#import-mode button[data-value="${v}"]`)?.click()
            }}
            options={IMPORT_OPTIONS}
          />
          <GlassButton surface="liquid" tint={BUTTON_TINT} size="md" className="border-transparent! shadow-none! max-sm:min-h-10 max-sm:flex-1" onClick={() => click('paste-import')}>貼り付けを取り込む</GlassButton>
        </div>
        <Switch
          size="md" theme={theme} color={AMBER} labelSide="left"
          label="カンマも区切りにする"
          checked={comma}
          onChange={(next) => { if (next !== comma) click('comma-switch') }}
        />
        <p className="note">改行がある場合は改行を優先し、カンマは文字列の一部として扱います。</p>
      </Section>
  )
})

const RandomSection = memo(function RandomSection({ dark }: { dark: boolean }) {
  const [count, setCount] = useState('70')
  return (
      <Section value="random" title="ランダムID発行">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <GlassInput surface={itemSurface(dark)} optics={INPUT_OPTICS}
              size="md"
              className="w-full"
              type="number"
              inputMode="numeric"
              min={1}
              max={10000}
              step={1}
              aria-label="発行する個数"
              placeholder="個数"
              value={count}
              clearable={false}
              onValueChange={(next: string) => {
                setCount(next)
                mirror('random-count', next)
              }}
              onKeyDown={(e: React.KeyboardEvent) => {
                if (e.key === 'Enter') click('random-issue')
              }}
            />
          </div>
          <GlassButton surface="liquid" tint={PRIMARY_TINT} size="md" material="tinted" className="bg-[#ffd60a] text-[#1a1400] shadow-none! max-sm:min-h-10" onClick={() => click('random-issue')}>
            ランダム発行
          </GlassButton>
        </div>
        <div id="random-output-wrap">
          <p className="note" id="random-status">Craftの登録済みIDを除外して、4桁のランダムIDを発行します。発行済みの記録は残らないため、発行したらすぐに登録してください。</p>
          <textarea className="field" id="random-output" readOnly
            placeholder="発行したIDがカンマ区切りでここに出ます" />
        </div>
        <div className="flex flex-wrap gap-2">
          <GlassButton surface="liquid" tint={BUTTON_TINT} size="md" className="border-transparent! shadow-none! max-sm:min-h-10 max-sm:flex-1" onClick={() => click('random-copy')}>CSVをコピー</GlassButton>
          <GlassButton surface="liquid" tint={BUTTON_TINT} size="md" className="border-transparent! shadow-none! max-sm:min-h-10 max-sm:flex-1" onClick={() => click('random-download')}>CSVをダウンロード</GlassButton>
        </div>
        <p className="note">IDは4桁・0-9a-zA-Z。シートへの入り方はインポートの「追加／置き換え」に従います。</p>
      </Section>
  )
})

const QrSection = memo(function QrSection({ size, sizeText, ec, version, versionOpts, warn, dark }: {
  size: number; sizeText: string; ec: string; version: string
  versionOpts: { value: string; label: string }[]; warn: string; dark: boolean
}) {
  const theme = dark ? 'dark' : 'light'
  return (
      <Section value="qr" title="QRコードの設定">
        {/* 静止時は公式の白いピル（restFrost=1が既定）で色で塗り、
            押下・スライド中は公式仕様どおり透明なレンズになる。
            持ち手色を指定するpropsはなく、白固定。重ね塗りはしない。 */}
        <RangeSlider rimIntensity={0.6} restFrost={1}
          size="lg" theme={theme} color={AMBER} lensScale={0.65}
          label={`大きさ ${sizeText}`} showValue={false}
          min={0.1} max={1} step={0.01} value={size}
          onChange={(v: number) => mirror('size-slider', String(v))}
        />
        <div className="flex flex-col gap-1.5">
          <Label>誤り訂正レベル</Label>
          <GlassTabs surface={itemSurface(dark)}
            aria-label="誤り訂正レベル"
            size="md"
            className="w-full [&>button]:flex-1"
            highlightClassName="bg-[#ffd60a] text-[#1a1400]"
            value={ec || 'L'}
            onValueChange={(v: string) => {
              document.querySelector<HTMLButtonElement>(`#ec-segmented button[data-value="${v}"]`)?.click()
            }}
            options={EC_OPTIONS}
          />
          <p className="note">誤り訂正OFFはQRコードの仕様上できません。Lが最小です。</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <GlassSelect surface={itemSurface(dark)}
            label="シンボルサイズ（型番）"
            className="w-full"
            value={version}
            options={versionOpts}
            onValueChange={(v: string | null) => { if (v !== null) mirror('version-select', v, 'change') }}
          />
        </div>
        {warn && <p className="warn">{warn}</p>}
        <div id="color-fields">
          <div>
            <label>前景色</label>
            <div className="row">
              <input type="color" id="fg-color" defaultValue="#000000" />
              <input className="field hex-field grow" id="fg-hex" maxLength={7} autoComplete="off" />
            </div>
          </div>
          <div>
            <label>背景色</label>
            <div className="row">
              <input type="color" id="bg-color" defaultValue="#ffffff" />
              <input className="field hex-field grow" id="bg-hex" maxLength={7} autoComplete="off" />
            </div>
          </div>
        </div>
      </Section>
  )
})

const OrderSection = memo(function OrderSection({ direction, directionOpts, numbers, frames, entries, dark }: {
  direction: string; directionOpts: { value: string; label: string }[]
  numbers: boolean; frames: boolean; entries: number; dark: boolean
}) {
  const theme = dark ? 'dark' : 'light'
  return (
      <Section value="order" title="順序と表示">
        <div className="flex flex-col gap-1.5">
          <GlassSelect surface={itemSurface(dark)}
            label="埋める向き"
            className="w-full"
            value={direction}
            options={directionOpts}
            onValueChange={(v: string | null) => { if (v !== null) mirror('direction-select', v, 'change') }}
          />
        </div>
        <Switch
          size="md" theme={theme} color={AMBER} labelSide="left"
          label="プレビューに番号"
          checked={numbers}
          onChange={(next) => { if (next !== numbers) click('numbers-switch') }}
        />
        <Switch
          size="md" theme={theme} color={AMBER} labelSide="left"
          label="書き出しにラベル枠"
          checked={frames}
          onChange={(next) => { if (next !== frames) click('frames-switch') }}
        />
        <p className="note">矢印キーで選択を移動（長押しで連続移動）、Deleteで削除。取り消しは⌘Z／Ctrl+Z。</p>
        <GlassDialog alert>
          <GlassDialogTrigger size="md" className="self-start text-[#c0392b] dark:text-[#ff7a6b]" disabled={entries === 0}>
            すべて消去
          </GlassDialogTrigger>
          <GlassDialogContent optics={THIN_OPTICS}>
            <GlassDialogTitle>すべて消去しますか</GlassDialogTitle>
            <GlassDialogDescription>
              入力した文字列をすべて消去します。取り消し（⌘Z／Ctrl+Z）で戻せます。
            </GlassDialogDescription>
            <GlassDialogFooter>
              <GlassDialogClose>キャンセル</GlassDialogClose>
              <GlassDialogClose variant="destructive"
                onClick={() => click('clear-confirm')}>
                消去する
              </GlassDialogClose>
            </GlassDialogFooter>
          </GlassDialogContent>
        </GlassDialog>
      </Section>
  )
})

function Sidebar({ snap, dark }: { snap: Snap; dark: boolean }) {
  return (
    <>
      <div className="sidebar-col">
        <GlassAccordion variant="tiles" multiple bounce={false} optics={THIN_OPTICS} defaultValue={LEFT_DEFAULT} keepMounted>
          <InputSection cellLabel={snap.cellLabel} cellValue={snap.cellValue}
            selection={snap.selection} seqCleared={snap.seqCleared} dark={dark} />
          <ImportSection importMode={snap.importMode} comma={snap.comma} dark={dark} />
          <RandomSection dark={dark} />
        </GlassAccordion>
      </div>
      <div className="sidebar-col">
        <GlassAccordion variant="tiles" multiple bounce={false} optics={THIN_OPTICS} defaultValue={RIGHT_DEFAULT} keepMounted>
          <QrSection size={snap.size} sizeText={snap.sizeText} ec={snap.ec}
            version={snap.version} versionOpts={snap.versionOpts} warn={snap.warn} dark={dark} />
          <OrderSection direction={snap.direction} directionOpts={snap.directionOpts}
            numbers={snap.numbers} frames={snap.frames} entries={snap.entries} dark={dark} />
        </GlassAccordion>
      </div>
    </>
  )
}

const Header = memo(function Header({ count, save }: { count: string; save: string }) {
  return (
    <>
      <GlassCard surface="hybrid" optics={HEADER_OPTICS} className="border-transparent! dark:border-white/5! soft-card header-card flex items-center gap-3 rounded-full! px-5 py-2 max-sm:gap-0 max-sm:px-3.5">
        <span className="min-w-0 truncate text-[17px] font-bold tracking-wide whitespace-nowrap max-sm:text-[15px]">QRラベル作成</span>
        <span className="header-subtitle text-xs opacity-60 whitespace-nowrap max-sm:hidden">エーワン31555・20×20mm・70面</span>
      </GlassCard>
      <span className="flex-1" />
      <GlassCard surface="hybrid" optics={HEADER_OPTICS} className="border-transparent! dark:border-white/5! soft-card header-card flex items-center gap-3 rounded-full! px-5 py-2 text-[13px] max-sm:gap-0 max-sm:px-3">
        <span className="min-w-0 truncate tabular-nums opacity-70 whitespace-nowrap">{count}</span>
        <span className="header-save text-xs opacity-60 whitespace-nowrap max-sm:hidden">{save}</span>
      </GlassCard>
      <GlassCard surface="hybrid" optics={HEADER_OPTICS} className="border-transparent! dark:border-white/5! soft-card header-card flex items-center rounded-full! px-5 py-2 text-[13px] max-sm:px-3">
        <a className="min-w-0 truncate font-semibold whitespace-nowrap opacity-70 hover:opacity-100" href="index.html">← 選択へ戻る</a>
      </GlassCard>
      <CraftMenuButton />
    </>
  )
})

const BottomBar = memo(function BottomBar({ page, selection, prevDis, nextDis, undoDis, redoDis, dark }: {
  page: string; selection: string; prevDis: boolean; nextDis: boolean
  undoDis: boolean; redoDis: boolean; dark: boolean
}) {
  // スペース版と同じく、項目・グループごとに別体のガラスに分ける
  return (
    <div className="bottom-bar-wrap flex max-w-full flex-col items-center gap-1.5">
      <div className="bottom-groups flex max-w-full flex-wrap items-center justify-center gap-2 max-sm:gap-1.5" role="group" aria-label="ページと書き出し">
        <GlassButtonGroup surface="liquid" tint={BUTTON_TINT} size="md" material="clear" className="max-sm:p-0!" aria-label="ページ">
          <GlassButtonGroupItem aria-label="前のページ" disabled={prevDis} onClick={() => click('prev-page')}>←</GlassButtonGroupItem>
          <GlassButtonGroupText className="min-w-[64px] justify-center tabular-nums">{page}</GlassButtonGroupText>
          <GlassButtonGroupItem aria-label="次のページ" disabled={nextDis} onClick={() => click('next-page')}>→</GlassButtonGroupItem>
        </GlassButtonGroup>
        <GlassButtonGroup surface="liquid" tint={BUTTON_TINT} size="md" material="clear" className="max-sm:p-0!" aria-label="編集">
          <GlassButtonGroupItem disabled={undoDis} onClick={() => click('undo-btn')}>取り消し</GlassButtonGroupItem>
          <GlassButtonGroupItem disabled={redoDis} onClick={() => click('redo-btn')}>やり直し</GlassButtonGroupItem>
          <GlassButtonGroupItem className="text-[#c0392b] dark:text-[#ff7a6b]" onClick={() => click('delete-btn')}>削除</GlassButtonGroupItem>
        </GlassButtonGroup>
        <GlassButtonGroup surface="liquid" tint={BUTTON_TINT} size="md" material="clear" className="max-sm:p-0!" aria-label="書き出し">
          <GlassButtonGroupItem onClick={() => click('export-pdf')}>PDF</GlassButtonGroupItem>
          <GlassButtonGroupItem onClick={() => click('export-png')}>PNG</GlassButtonGroupItem>
          <GlassButtonGroupItem onClick={() => click('export-jpeg')}>JPEG</GlassButtonGroupItem>
        </GlassButtonGroup>
        <GlassButtonGroup surface="liquid" tint={PRIMARY_TINT} size="md" material="tinted" className="bg-[#ffd60a] text-[#1a1400] shadow-none! max-sm:p-0!" aria-label="プリント">
          <GlassButtonGroupItem className="font-bold" onClick={() => click('print-btn')}>プリント</GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>
      <div className="selection-label">{selection}</div>
    </div>
  )
})

export function MakerApp() {
  const snap = useSnap()
  const dark = useDark()
  return (
    <>
      <Portal id="header-root"><Header count={snap.count} save={snap.save} /></Portal>
      <Portal id="sidebar-root"><Sidebar snap={snap} dark={dark} /></Portal>
      <Portal id="bottom-root">
        <BottomBar page={snap.page} selection={snap.selection}
          prevDis={snap.prevDis} nextDis={snap.nextDis}
          undoDis={snap.undoDis} redoDis={snap.redoDis} dark={dark} />
      </Portal>
    </>
  )
}

// maker.html側の置き場所へReactの描画を流し込む簡易ポータル
import { createPortal } from 'react-dom'
function Portal({ id, children }: { id: string; children: React.ReactNode }) {
  // 置き場所は文書内に最初からあるため、初回描画から流し込む。
  // effect待ちにすると中身の出現が1描画遅れ、素の要素の移動も
  // 次の再描画まで起きなくなる。
  const [host] = useState<HTMLElement | null>(() => $(id))
  return host ? createPortal(children, host) : null
}

