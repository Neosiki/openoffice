/**
 * What another deck has differently, at the side of the slide: the same slide as it is there, what
 * is not the same on it, and the slides that changed. Nothing changes until it is taken over.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type {
  AspectChange,
  ChangeWhat,
  DeckComparison,
  ObjectChange,
  SlideAspect,
  SlideComparison,
} from '@genoffice/pptx-engine'
import type { SlidePick } from '@genoffice/pptx-ops'
import type { RenderSlide } from '@genoffice/pptx-render'
import { compareWords } from '../compare-words'
import { useI18n, type StringKey } from '../i18n/locale'
import { SlideThumb } from '../SlideThumb'
import { isChanged } from '../use-compare'
import { IconSidebarCollapse } from './icons'

const WHAT: Record<Exclude<ChangeWhat, 'smartart'>, StringKey> = {
  moved: 'panePosSection',
  resized: 'paneSizeSection',
  turned: 'paneSizeRotation',
  shape: 'paneSelKindShape',
  fill: 'paneFormatFill',
  line: 'paneFormatOutline',
  effects: 'paneSubEffects',
  style: 'paneFormatTitle',
  words: 'ribbonShapeGroupText',
  wordsLook: 'ribbonGroupFont',
  image: 'paneSelKindPicture',
  crop: 'ribbonCrop',
  imageLook: 'paneFormatTitle',
  alt: 'ribbonPicAltText',
  link: 'ribbonLink',
  settings: 'paneCmpSettings',
  cells: 'ribbonShapeGroupText',
  grid: 'paneCmpGrid',
  tableLook: 'paneFormatTitle',
  chart: 'paneSelKindChart',
  members: 'paneSelKindGroup',
  other: 'paneCmpSettings',
}

const ASPECT: Record<SlideAspect, StringKey> = {
  layout: 'ribbonLayout',
  background: 'ribbonGroupBackground',
  order: 'paneCmpStack',
  transition: 'ribbonTabTransitions',
  animation: 'ribbonTabAnimations',
  hidden: 'appCtxHideSlide',
  notes: 'panePresenterNotes',
  comments: 'ribbonGroupComments',
}

/** Width of the picture: the pane without its padding, a scroll bar and the frame */
const PICTURE_PX = 250

interface Props {
  name: string
  /** null while the two are compared for the first time */
  found: DeckComparison | null
  /** The slide in view, by its place in the list; -1 when it is in neither */
  at: number
  theirs: RenderSlide | null
  images: Map<string, HTMLImageElement>
  onShow: (at: number) => void
  onSelect: (sourceId: string) => void
  onTake: (wanted: SlidePick[]) => void
  onTakeAll: () => void
  onOther: () => void
  onClose: () => void
}

const countOf = (s: SlideComparison): number =>
  s.objects.length + s.aspects.length + (s.moved ? 1 : 0)

export function ComparePane(props: Props) {
  const { t } = useI18n()
  const { name, found, at, theirs, images, onShow, onTake } = props
  const slides = found?.slides ?? []
  const changed = slides.flatMap((s, i) => (isChanged(s) ? [i] : []))
  const now = slides[at]
  const [over, setOver] = useState<string | null>(null)
  const step = (by: -1 | 1): number | undefined =>
    by < 0 ? [...changed].reverse().find((i) => i < at) : changed.find((i) => i > at)
  const place = changed.indexOf(at)

  const stepButton = (by: -1 | 1) => {
    const label = t(by < 0 ? 'paneCmpPrev' : 'paneCmpNext')
    return (
      <button
        aria-label={label}
        data-tip={label}
        disabled={step(by) === undefined}
        onClick={() => onShow(step(by)!)}
      >
        {by < 0 ? '‹' : '›'}
      </button>
    )
  }

  return (
    <aside className="comments-pane compare-pane" aria-label={t('paneCmpPane')}>
      <div className="ai-panel-header">
        <span className="ai-panel-title">{t('paneCmpPane')}</span>
        <div className="ai-panel-header-actions">
          <button
            className="ai-header-btn"
            onClick={props.onClose}
            data-tip={t('paneCmpEnd')}
            aria-label={t('paneCmpEnd')}
          >
            <IconSidebarCollapse size={15} />
          </button>
        </div>
      </div>
      <div className="compare-file">
        <span className="compare-file-name" title={name}>
          {t('paneCmpFile', { name })}
        </span>
        <button className="compare-link" onClick={props.onOther}>
          {t('paneCmpOther')}
        </button>
      </div>
      <div className="comments-list compare-list" key={at}>
        {found?.size && <p className="a11y-note">{t('paneCmpSize')}</p>}
        {found?.design && <p className="a11y-note">{t('paneCmpDesign')}</p>}
        {found && !changed.length && (
          <div className="comments-empty">
            <p>{t('paneCmpNone')}</p>
          </div>
        )}
        {changed.length > 0 && (
          <>
            <div className="compare-steps a11y-where">
              <span className="a11y-place">
                {now?.mine === undefined
                  ? t('paneCmpOnlyTheirs')
                  : t('paneCommentsPageHeading', { n: now.mine + 1 })}
              </span>
              <span className="a11y-steps">
                {stepButton(-1)}
                {place >= 0 ? `${place + 1}/${changed.length}` : `–/${changed.length}`}
                {stepButton(1)}
              </span>
            </div>
            {theirs && now?.other !== undefined && (
              <figure className="compare-theirs">
                <div className="compare-picture">
                  <SlideThumb slide={theirs} images={images} width={PICTURE_PX} />
                  {now.objects.map((o) => {
                    const box = theirs.nodes.find((n) => n.sourceId === o.otherId)?.box
                    if (!box) return null
                    const part = (px: number, of: number) => `${(px / of) * 100}%`
                    return (
                      <span
                        key={o.other}
                        className={`compare-mark${over === keyOf(o) ? ' active' : ''}`}
                        style={{
                          left: part(box.x, theirs.widthPx),
                          top: part(box.y, theirs.heightPx),
                          width: part(box.w, theirs.widthPx),
                          height: part(box.h, theirs.heightPx),
                          rotate: `${box.rotationDeg}deg`,
                        }}
                      />
                    )
                  })}
                </div>
                <figcaption>{t('paneCmpTheirs', { n: now.other + 1 })}</figcaption>
              </figure>
            )}
            {now && <SlideChanges {...props} slide={now} onOver={setOver} />}
          </>
        )}
      </div>
      {changed.length > 0 && (
        <section className="compare-deck">
          <h3 className="compare-heading">{t('paneCmpChanged')}</h3>
          <ul className="compare-slides">
            {changed.map((i) => (
              <SlideRow key={i} slide={slides[i]!} active={i === at} onShow={() => onShow(i)} />
            ))}
          </ul>
        </section>
      )}
      {changed.length > 0 && (
        <div className="compare-foot">
          <button
            className="selection-pane-btn"
            disabled={!now || !isChanged(now)}
            onClick={() => onTake([{ at }])}
          >
            {t('paneCmpTakeSlide')}
          </button>
          <button className="selection-pane-btn" onClick={props.onTakeAll}>
            {t('paneCmpTakeAll')}
          </button>
        </div>
      )}
    </aside>
  )
}

const keyOf = (o: ObjectChange): string => `${o.mine ?? ''}/${o.other ?? ''}`

function SlideRow({
  slide,
  active,
  onShow,
}: {
  slide: SlideComparison
  active: boolean
  onShow: () => void
}) {
  const { t } = useI18n()
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (active) row.current?.scrollIntoView?.({ block: 'nearest' })
  }, [active])
  const says =
    slide.mine === undefined
      ? t('paneCmpTheirs', { n: slide.other! + 1 })
      : slide.other === undefined
        ? t('paneCmpOnlyMine')
        : ''
  return (
    <li ref={row}>
      <button className={active ? 'active' : ''} aria-pressed={active} onClick={onShow}>
        <span className="a11y-rule-name">
          {slide.mine !== undefined && (
            <span>{t('paneCommentsPageHeading', { n: slide.mine + 1 })}</span>
          )}
          {says && <span className="compare-says">{says}</span>}
        </span>
        {!says && <span className="a11y-count">{countOf(slide)}</span>}
      </button>
    </li>
  )
}

function SlideChanges({
  slide,
  at,
  onTake,
  onSelect,
  onOver,
}: Pick<Props, 'at' | 'onTake' | 'onSelect'> & {
  slide: SlideComparison
  onOver: (key: string | null) => void
}) {
  const { t } = useI18n()
  const take = (label: string, run: () => void, what: string) => (
    <button className="compare-take" aria-label={`${what}: ${label}`} onClick={run}>
      {label}
    </button>
  )
  if (slide.mine === undefined || slide.other === undefined) {
    const mine = slide.other === undefined
    const says = mine ? t('paneCmpOnlyMine') : t('paneCmpTheirs', { n: slide.other! + 1 })
    return (
      <div className="compare-change">
        <div className="compare-line">
          <span className="a11y-rule-name">{says}</span>
          {take(t(mine ? 'appCtxDelete' : 'paneCmpTake'), () => onTake([{ at }]), says)}
        </div>
      </div>
    )
  }
  if (!isChanged(slide)) return <p className="a11y-note">{t('paneCmpSame')}</p>
  const pick = (picks: SlidePick['picks']) => onTake([{ at, picks }])
  return (
    <>
      {slide.objects.map((o) => {
        const { mine, other } = o
        const place = {
          ...(mine === undefined ? {} : { mine }),
          ...(other === undefined ? {} : { other }),
        }
        const label = o.name || t('paneSelKindShape')
        const single = o.kind !== 'changed' || o.whole || o.parts.length === 1
        const what = (parts: ObjectChange['parts']) =>
          [
            ...new Set(
              parts.flatMap((p) => p.what.map((w) => (w === 'smartart' ? 'SmartArt' : t(WHAT[w])))),
            ),
          ].join(', ')
        return (
          <div
            key={keyOf(o)}
            className="compare-change"
            onMouseEnter={() => onOver(keyOf(o))}
            onMouseLeave={() => onOver(null)}
          >
            <div className="compare-line">
              {o.sourceId ? (
                <button className="a11y-place" onClick={() => onSelect(o.sourceId!)}>
                  {label}
                </button>
              ) : (
                <span className="a11y-place">{label}</span>
              )}
              {single &&
                take(
                  t(o.kind === 'removed' ? 'appCtxDelete' : 'paneCmpTake'),
                  () => pick({ objects: [place] }),
                  label,
                )}
            </div>
            {single ? (
              <p className="compare-what">
                {o.kind === 'added'
                  ? t('paneCmpOnlyTheirs')
                  : o.kind === 'removed'
                    ? t('paneCmpOnlyMine')
                    : what(o.parts)}
              </p>
            ) : (
              o.parts.map((p) => (
                <div key={p.part} className="compare-line compare-part">
                  <span className="compare-what">{what([p])}</span>
                  {take(
                    t('paneCmpTake'),
                    () => pick({ objects: [{ ...place, parts: [p.part] }] }),
                    `${label}, ${what([p])}`,
                  )}
                </div>
              ))
            )}
            {o.words && <Words {...o.words} />}
            {o.cells?.slice(0, CELLS).map((c) => (
              <div key={`${c.row}/${c.col}`}>
                <p className="compare-what">{t('paneCmpCell', { r: c.row + 1, c: c.col + 1 })}</p>
                <Words mine={c.mine} other={c.other} />
              </div>
            ))}
            {(o.cells?.length ?? 0) > CELLS && (
              <p className="compare-what">{`+${o.cells!.length - CELLS}`}</p>
            )}
          </div>
        )
      })}
      {slide.aspects.map((a) => (
        <div key={a.aspect} className="compare-change">
          <div className="compare-line">
            <span className="a11y-rule-name">{t(ASPECT[a.aspect])}</span>
            {!a.missing &&
              take(t('paneCmpTake'), () => pick({ aspects: [a.aspect] }), t(ASPECT[a.aspect]))}
          </div>
          {aspectSays(a, t('paneCmpNoLayout'))}
        </div>
      ))}
      {slide.moved && (
        <div className="compare-change">
          <div className="compare-line">
            <span className="a11y-rule-name">{t('paneCmpMoved')}</span>
            {take(
              t('paneCmpMove'),
              () => onTake([{ at, picks: {}, move: true }]),
              t('paneCmpMoved'),
            )}
          </div>
        </div>
      )}
    </>
  )
}

/** Cells of a table that are listed one by one */
const CELLS = 8

function aspectSays(a: AspectChange, noLayout: string): ReactNode {
  if (a.aspect === 'notes') return <Words mine={a.mine ?? ''} other={a.other ?? ''} />
  if (a.aspect === 'layout')
    return (
      <>
        <Words mine={a.mine ?? ''} other={a.other ?? ''} whole />
        {a.missing && <p className="compare-what">{noLayout}</p>}
      </>
    )
  return a.comments?.map((c) => (
    <p key={`${c.authorId}/${c.idx}`} className="compare-words">
      <b>{c.author}</b> {c.text}
    </p>
  ))
}

function Words({ mine, other, whole }: { mine: string; other: string; whole?: boolean }) {
  const pieces = whole
    ? [
        { in: 'mine' as const, text: mine },
        { in: 'other' as const, text: ` ${other}` },
      ]
    : compareWords(mine, other)
  return (
    <p className="compare-words">
      {pieces.map((p, i) =>
        p.in === 'both' ? (
          <span key={i}>{shortened(p.text, i === 0, i === pieces.length - 1)}</span>
        ) : p.in === 'mine' ? (
          <del key={i}>{p.text}</del>
        ) : (
          <ins key={i}>{p.text}</ins>
        ),
      )}
    </p>
  )
}

/** Of a long text that is the same, only what is next to a change */
const NEAR = 40
function shortened(text: string, first: boolean, last: boolean): string {
  if (text.length <= NEAR * 2) return text
  const [head, tail] = [first ? '' : text.slice(0, NEAR), last ? '' : text.slice(-NEAR)]
  return `${head} … ${tail}`
}
