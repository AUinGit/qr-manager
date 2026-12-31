// maker-ui.tsx — maker.html の見た目層。
// 部品は公式Liquid Glass UI（src/components/liquid-glass/、改変なし）をそのまま使い、
// カスタマイズはpropsとclassNameのみ。機能ロジックは既存assets/maker.jsが持ち、
// ここは非表示の素の要素（maker.jsが結線済み）への橋渡しだけを行う。
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Field, FieldLabel } from '@ui-sdk/react/field'

import { GlassAccordion, GlassAccordionContent, GlassAccordionItem, GlassAccordionTrigger } from './components/liquid-glass/glass-accordion'
import { GlassButton } from './components/liquid-glass/glass-button'
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupText } from './components/liquid-glass/glass-button-group'
import { GlassCard } from './components/liquid-glass/glass-card'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle, GlassDialogTrigger } from './components/liquid-glass/glass-dialog'
import { GlassInput } from './components/liquid-glass/glass-input'
import { GlassSelect } from './components/liquid-glass/glass-select'
import { GlassStyles } from './components/liquid-glass/glass-layer'
import { GlassTabs } from './components/liquid-glass/glass-tabs'
import { RangeSlider } from './components/liquid-glass/controls/RangeSlider'
import { Switch } from './components/liquid-glass/controls/Switch'

const AMBER = '#f5b301'
// 質感をそろえるため明暗ともhybrid（公式既定）。ライトだけfrostedにすると
// 軌道・入力欄が平面っぽくなり、tintedのアンバーだけ立体感が浮いた。
const itemSurface = (_dark: boolean) => 'hybrid' as const
const THIN_OPTICS = {
  rim: 0.65, rimWidth: 0.6, bevel: 0.7,
  borderAlpha: 0, outlineAlpha: 0.04, outlineWidth: 0.5,
  inner: 0.2, reflection: 0.2, caustic: 0.2,
  dark: { borderAlpha: 0.06, outlineAlpha: 0.03 },
}

const $ = (id: string) => document.getElementById(id) as HTMLElement | null
const click = (id: string) => ($(id) as HTMLButtonElement | null)?.click()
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

function opts(id: string) {
  const el = $(id) as HTMLSelectElement | null
  return el ? Array.from(el.options).map((o) => ({ value: o.value, label: o.textContent ?? o.value })) : []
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

function useSnap(): Snap {
  const [snap, setSnap] = useState<Snap>(takeSnap)
  const last = useRef('')
  useEffect(() => {
    const tick = () => {
      const next = takeSnap()
      const key = JSON.stringify(next)
      if (key !== last.current) { last.current = key; setSnap(next) }
    }
    tick()
    const timer = setInterval(tick, 120)
    return () => clearInterval(timer)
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

function Sidebar({ snap, dark }: { snap: Snap; dark: boolean }) {
  const theme = dark ? 'dark' : 'light'
  const [seq, setSeq] = useState('')
  const [cell, setCell] = useState('')
  const [sliderPressed, setSliderPressed] = useState(false)
  const cellFocus = useRef(false)
  const seqWrap = useRef<HTMLDivElement | null>(null)
  const cellWrap = useRef<HTMLDivElement | null>(null)
  const seqInputEl = () => seqWrap.current?.querySelector('input')
  const cellInputEl = () => cellWrap.current?.querySelector('input')

  // 選択が変わったらマス編集欄へ写す（編集中は触らない）
  useEffect(() => {
    if (!cellFocus.current) setCell(snap.cellValue)
  }, [snap.cellValue, snap.selection])
  // 追加後にmaker.jsが空にしたらこちらも空にする
  useEffect(() => { if (snap.seqCleared && document.activeElement !== seqInputEl()) setSeq('') }, [snap.seqCleared])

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

  const left = (
    <GlassAccordion variant="tiles" multiple bounce={false} optics={THIN_OPTICS} defaultValue={['input', 'import']}>
      <Section value="input" title="入力">
        <div className="flex items-center gap-2">
          <div ref={seqWrap} className="min-w-0 flex-1">
          <GlassInput surface={itemSurface(dark)} optics={THIN_OPTICS}
            size="md"
            className="w-full"
            placeholder="左上から順に追加（Enterで確定）"
            value={seq}
            clearable={false}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setSeq(e.target.value)
              mirror('seq-input', e.target.value)
            }}
            onKeyDown={(e: React.KeyboardEvent) => {
              if (e.key === 'Enter') addSeq()
              if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z') && seq) e.stopPropagation()
            }}
          />
          </div>
          <GlassButton surface={itemSurface(dark)} size="md" material="tinted" className="bg-[#f5b301]/85 text-[#1a1400] shadow-none!" onClick={addSeq}>
            追加
          </GlassButton>
        </div>
        <Field>
          <FieldLabel>{snap.cellLabel || '選択中のマス'}</FieldLabel>
          <div ref={cellWrap}>
          <GlassInput surface={itemSurface(dark)} optics={THIN_OPTICS}
            size="md"
            className="w-full"
            placeholder="シートのマスを選んで編集"
            value={cell}
            clearable={false}
            onFocus={() => { cellFocus.current = true }}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setCell(e.target.value)
              ;(e.target as HTMLInputElement).dataset.dirty = '1'
              const hidden = $('cell-input') as HTMLInputElement | null
              if (hidden) { hidden.value = e.target.value; hidden.dataset.dirty = '1' }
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

      <Section value="import" title="インポート">
        <div id="drop-zone-slot" />
        <div id="paste-slot" />
        <div className="flex flex-wrap items-center gap-2">
          <GlassTabs surface={itemSurface(dark)}
            aria-label="取り込み方"
            size="md"
            className="min-w-0 flex-1 basis-40 [&>button]:flex-1"
            highlightClassName="bg-[#f5b301] text-[#1a1400] dark:bg-neutral-600 dark:text-white"
            value={snap.importMode || 'append'}
            onValueChange={(v: string) => {
              document.querySelector<HTMLButtonElement>(`#import-mode button[data-value="${v}"]`)?.click()
            }}
            options={[{ value: 'append', label: '追加' }, { value: 'replace', label: '置き換え' }]}
          />
          <GlassButton surface={itemSurface(dark)} size="md" className="border-transparent! shadow-none! max-sm:min-h-10 max-sm:flex-1" onClick={() => click('paste-import')}>貼り付けを取り込む</GlassButton>
        </div>
        <Switch
          size="md" theme={theme} color={AMBER} labelSide="left"
          label="カンマも区切りにする"
          checked={snap.comma}
          onChange={() => click('comma-switch')}
        />
        <p className="note">改行がある場合は改行を優先し、カンマは文字列の一部として扱います。</p>
      </Section>
    </GlassAccordion>
  )

  const right = (
    <GlassAccordion variant="tiles" multiple bounce={false} optics={THIN_OPTICS} defaultValue={['qr', 'order']}>
      <Section value="qr" title="QRコードの設定">
        <div className="relative"
          onPointerDown={() => setSliderPressed(true)}
          onPointerUp={() => setSliderPressed(false)}
          onPointerCancel={() => setSliderPressed(false)}
        >
          <RangeSlider rimIntensity={0.6} restFrost={0}
            size="lg" theme={theme} color={AMBER} lensScale={0.65}
            label={`大きさ ${snap.sizeText}`} showValue={false}
            min={0.1} max={1} step={0.01} value={snap.size}
            onChange={(v: number) => mirror('size-slider', String(v))}
          />
          {/* 静止時の持ち手は色で塗る。公式部品の持ち手色は白固定で色指定の
              propsがないため、同じ寸法・位置に色付きピルを重ね、押下時は
              レンズの膨らみに合わせて拡大する。ライトは濃い琥珀茶（砂色背景と
              アンバー／灰色トラックのどちらに対しても輪郭が出る）、ダークは
              アンバー（暗い背景と灰色トラックに対して出る）。 */}
          <span aria-hidden="true" className="pointer-events-none absolute z-10 rounded-full"
            style={{
              width: 74, height: 38, bottom: 4,
              left: `clamp(37px, ${((snap.size - 0.1) / 0.9) * 100}%, calc(100% - 37px))`,
              transform: `translateX(-50%) scale(${sliderPressed ? 1.18 : 1}, ${sliderPressed ? 1.15 : 1})`,
              transition: 'transform 180ms cubic-bezier(0.34, 1.4, 0.64, 1)',
              background: dark
                ? 'linear-gradient(180deg, #ffc61a, #f5b301)'
                : 'linear-gradient(180deg, #a06a00, #8a5a00)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.35), 0 2px 6px rgba(60,40,0,0.35)',
            }}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>誤り訂正レベル</Label>
          <GlassTabs surface={itemSurface(dark)}
            aria-label="誤り訂正レベル"
            size="md"
            className="w-full [&>button]:flex-1"
            highlightClassName="bg-[#f5b301] text-[#1a1400] dark:bg-neutral-600 dark:text-white"
            value={snap.ec || 'L'}
            onValueChange={(v: string) => {
              document.querySelector<HTMLButtonElement>(`#ec-segmented button[data-value="${v}"]`)?.click()
            }}
            options={['L', 'M', 'Q', 'H'].map((v) => ({ value: v, label: v }))}
          />
          <p className="note">誤り訂正OFFはQRコードの仕様上できません。Lが最小です。</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <GlassSelect surface={itemSurface(dark)}
            label="シンボルサイズ（型番）"
            className="w-full"
            value={snap.version}
            options={snap.versionOpts}
            onValueChange={(v: string | null) => { if (v !== null) mirror('version-select', v, 'change') }}
          />
        </div>
        {snap.warn && <p className="warn">{snap.warn}</p>}
        <div id="color-slot" />
      </Section>

      <Section value="order" title="順序と表示">
        <div className="flex flex-col gap-1.5">
          <GlassSelect surface={itemSurface(dark)}
            label="埋める向き"
            className="w-full"
            value={snap.direction}
            options={snap.directionOpts}
            onValueChange={(v: string | null) => { if (v !== null) mirror('direction-select', v, 'change') }}
          />
        </div>
        <Switch
          size="md" theme={theme} color={AMBER} labelSide="left"
          label="プレビューに番号"
          checked={snap.numbers}
          onChange={() => click('numbers-switch')}
        />
        <Switch
          size="md" theme={theme} color={AMBER} labelSide="left"
          label="書き出しにラベル枠"
          checked={snap.frames}
          onChange={() => click('frames-switch')}
        />
        <p className="note">矢印キーで選択を移動（長押しで連続移動）、Deleteで削除。取り消しは⌘Z／Ctrl+Z。</p>
        <GlassDialog alert>
          <GlassDialogTrigger size="md" className="self-start text-[#c0392b] dark:text-[#ff7a6b]" disabled={snap.entries === 0}>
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
    </GlassAccordion>
  )

  return (
    <>
      <div className="sidebar-col">{left}</div>
      <div className="sidebar-col">{right}</div>
    </>
  )
}

function Header({ snap, dark }: { snap: Snap; dark: boolean }) {
  return (
    <>
      <GlassCard surface="hybrid" optics={{ dark: { borderAlpha: 0.06, outlineAlpha: 0.03 } }} className="border-transparent! dark:border-white/5! header-card flex items-center gap-3 rounded-full! px-5 py-2 max-sm:gap-0 max-sm:px-3.5">
        <span className="text-[17px] font-bold tracking-wide whitespace-nowrap max-sm:text-[15px]">QRラベル作成</span>
        <span className="header-subtitle text-xs opacity-60 whitespace-nowrap max-sm:hidden">エーワン31555・20×20mm・70面</span>
      </GlassCard>
      <span className="flex-1" />
      <GlassCard surface="hybrid" optics={{ dark: { borderAlpha: 0.06, outlineAlpha: 0.03 } }} className="border-transparent! dark:border-white/5! header-card flex items-center gap-3 rounded-full! px-5 py-2 text-[13px] max-sm:gap-0 max-sm:px-3">
        <span className="tabular-nums opacity-70 whitespace-nowrap">{snap.count}</span>
        <span className="header-save text-xs opacity-60 whitespace-nowrap max-sm:hidden">{snap.save}</span>
      </GlassCard>
      <GlassCard surface="hybrid" optics={{ dark: { borderAlpha: 0.06, outlineAlpha: 0.03 } }} className="border-transparent! dark:border-white/5! header-card flex items-center rounded-full! px-5 py-2 text-[13px] max-sm:px-3">
        <a className="font-semibold whitespace-nowrap opacity-70 hover:opacity-100" href="index.html">← 選択へ戻る</a>
      </GlassCard>
    </>
  )
}

function BottomBar({ snap, dark }: { snap: Snap; dark: boolean }) {
  // スペース版と同じく、項目・グループごとに別体のガラスに分ける
  return (
    <div className="bottom-bar-wrap flex max-w-full flex-col items-center gap-1.5">
      <div className="bottom-groups flex max-w-full flex-wrap items-center justify-center gap-2 max-sm:gap-1.5" role="group" aria-label="ページと書き出し">
        <GlassButtonGroup surface={itemSurface(dark)} size="md" material="clear" className="max-sm:p-0!" aria-label="ページ">
          <GlassButtonGroupItem aria-label="前のページ" disabled={snap.prevDis} onClick={() => click('prev-page')}>←</GlassButtonGroupItem>
          <GlassButtonGroupText className="min-w-[64px] justify-center tabular-nums">{snap.page}</GlassButtonGroupText>
          <GlassButtonGroupItem aria-label="次のページ" disabled={snap.nextDis} onClick={() => click('next-page')}>→</GlassButtonGroupItem>
        </GlassButtonGroup>
        <GlassButtonGroup surface={itemSurface(dark)} size="md" material="clear" className="max-sm:p-0!" aria-label="編集">
          <GlassButtonGroupItem disabled={snap.undoDis} onClick={() => click('undo-btn')}>取り消し</GlassButtonGroupItem>
          <GlassButtonGroupItem disabled={snap.redoDis} onClick={() => click('redo-btn')}>やり直し</GlassButtonGroupItem>
          <GlassButtonGroupItem className="text-[#c0392b] dark:text-[#ff7a6b]" onClick={() => click('delete-btn')}>削除</GlassButtonGroupItem>
        </GlassButtonGroup>
        <GlassButtonGroup surface={itemSurface(dark)} size="md" material="clear" className="max-sm:p-0!" aria-label="書き出し">
          <GlassButtonGroupItem onClick={() => click('export-pdf')}>PDF</GlassButtonGroupItem>
          <GlassButtonGroupItem onClick={() => click('export-png')}>PNG</GlassButtonGroupItem>
          <GlassButtonGroupItem onClick={() => click('export-jpeg')}>JPEG</GlassButtonGroupItem>
        </GlassButtonGroup>
        <GlassButtonGroup surface={itemSurface(dark)} size="md" material="tinted" className="bg-[#f5b301]/85 text-[#1a1400] shadow-none! max-sm:p-0!" aria-label="プリント">
          <GlassButtonGroupItem className="font-bold" onClick={() => click('print-btn')}>プリント</GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>
      <div className="selection-label">{snap.selection}</div>
    </div>
  )
}

function App() {
  const snap = useSnap()
  const dark = useDark()
  // 素のドロップ枠・貼り付け欄・色欄は公式部品がないため、素の要素をそのまま差し込む
  useEffect(() => {
    const move = (id: string, slotId: string) => {
      const el = $(id); const slot = $(slotId)
      if (el && slot && el.parentElement !== slot) slot.appendChild(el)
    }
    move('drop-zone', 'drop-zone-slot')
    move('paste-area', 'paste-slot')
    move('color-fields', 'color-slot')
  })
  return (
    <>
      <GlassStyles />
      <Portal id="header-root"><Header snap={snap} dark={dark} /></Portal>
      <Portal id="sidebar-root"><Sidebar snap={snap} dark={dark} /></Portal>
      <Portal id="bottom-root"><BottomBar snap={snap} dark={dark} /></Portal>
    </>
  )
}

// maker.html側の置き場所へReactの描画を流し込む簡易ポータル
import { createPortal } from 'react-dom'
function Portal({ id, children }: { id: string; children: React.ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => { setHost($(id)) }, [id])
  return host ? createPortal(children, host) : null
}

const rootEl = $('maker-ui-root')
if (rootEl) createRoot(rootEl).render(<App />)
