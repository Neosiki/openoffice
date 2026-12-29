/**
 * Right-click menu of the slide show window, in PowerPoint's item order. Pure so the disabled
 * states can be unit-tested without mounting the show.
 */
import type { CtxItem } from './components/ContextMenu'
import type { TFunc } from './i18n/locale'
import { SHOW_PEN_COLORS } from './show-ink'
import type { ShowPointer, ShowScreen } from './show-keys'

export interface ShowMenuState {
  /** Current play-order position + total length */
  pos: number
  count: number
  /** Whether the "end of show" screen is up */
  ended: boolean
  /** Whether the show still has an in-page animation step on the current slide */
  pending: boolean
  /** Whether one has been played that a step back would undo */
  stepped: boolean
  hasLastViewed: boolean
  screen: ShowScreen
  customShows: ReadonlyArray<{ id: string; name: string }>
  pointer: ShowPointer
  /** ink on the slide on screen */
  hasInk: boolean
  /** the ink is out of sight (Ctrl+M) */
  inkOff: boolean
  /** #rrggbb of the drawing tool in hand, the pen's while neither is */
  inkColor: string
  /** the slide moves on by itself, and whether that is held */
  moves: boolean
  paused: boolean
  /** a show in the app window has no tools to draw with */
  windowed: boolean
}

export interface ShowMenuActions {
  next: () => void
  prev: () => void
  lastViewed: () => void
  seeAll: () => void
  setScreen: (screen: Exclude<ShowScreen, 'none'>) => void
  playShow: (id: string) => void
  setPointer: (pointer: ShowPointer) => void
  setInkColor: (color: string) => void
  eraseInk: () => void
  toggleInk: () => void
  togglePause: () => void
  /** absent in a show that cannot hand over */
  usePresenterView?: () => void
  end: () => void
}

export function buildShowMenu(
  t: TFunc,
  s: ShowMenuState,
  a: ShowMenuActions,
): Array<CtxItem | null> {
  const pointer = (label: string, p: ShowPointer, hint?: string): CtxItem => ({
    label,
    ...(hint ? { hint } : {}),
    checked: s.pointer === p,
    // the tool in hand picked again is put down
    onClick: () => a.setPointer(s.pointer === p && p !== 'visible' && p !== 'hidden' ? 'arrow' : p),
  })
  return [
    {
      label: t('paneShowMenuNext'),
      disabled: s.ended || (s.pos >= s.count - 1 && !s.pending),
      onClick: a.next,
    },
    {
      label: t('paneShowMenuPrev'),
      disabled: !s.ended && s.pos <= 0 && !s.stepped,
      onClick: a.prev,
    },
    { label: t('paneShowMenuLastViewed'), disabled: !s.hasLastViewed, onClick: a.lastViewed },
    { label: t('paneShowMenuSeeAll'), hint: 'G', onClick: a.seeAll },
    null,
    {
      label: t('paneShowMenuCustomShow'),
      disabled: s.customShows.length === 0,
      sub: s.customShows.map((show) => ({
        label: show.name,
        onClick: () => a.playShow(show.id),
      })),
    },
    ...(a.usePresenterView
      ? [{ label: t('ribbonPresenterView'), onClick: a.usePresenterView }]
      : []),
    null,
    {
      label: t('paneShowMenuScreen'),
      sub: [
        {
          label: t('paneShowMenuBlack'),
          hint: 'B',
          checked: s.screen === 'black',
          onClick: () => a.setScreen('black'),
        },
        {
          label: t('paneShowMenuWhite'),
          hint: 'W',
          checked: s.screen === 'white',
          onClick: () => a.setScreen('white'),
        },
        ...(s.windowed
          ? []
          : [
              null,
              {
                label: t('ribbonHideInk'),
                hint: 'Ctrl+M',
                checked: s.inkOff,
                onClick: a.toggleInk,
              },
            ]),
      ],
    },
    ...(s.windowed
      ? []
      : [
          {
            label: t('paneShowMenuPointer'),
            sub: [
              pointer(t('paneShowMenuPointerLaser'), 'laser', 'Ctrl+L'),
              pointer(t('paneShowMenuPointerPen'), 'pen', 'Ctrl+P'),
              pointer(t('paneShowMenuPointerHighlighter'), 'highlighter', 'Ctrl+I'),
              null,
              {
                ...pointer(t('paneShowMenuPointerEraser'), 'eraser', 'Ctrl+E'),
                disabled: !s.hasInk && s.pointer !== 'eraser',
              },
              {
                label: t('panePresenterEraseInk'),
                hint: 'E',
                disabled: !s.hasInk,
                onClick: a.eraseInk,
              },
              null,
              {
                label: t('paneShowMenuPenColor'),
                swatches: SHOW_PEN_COLORS.map((c) => c.color),
                swatch: s.inkColor.toLowerCase(),
                onSwatch: a.setInkColor,
              },
              null,
              pointer(t('paneShowArrowAuto'), 'arrow', 'Ctrl+A'),
              pointer(t('paneShowArrowVisible'), 'visible'),
              pointer(t('paneShowArrowHidden'), 'hidden', 'Ctrl+H'),
            ],
          },
        ]),
    null,
    ...(s.moves
      ? [
          {
            label: t(s.paused ? 'paneShowRecordResume' : 'paneShowRecordPause'),
            hint: 'S',
            onClick: a.togglePause,
          },
        ]
      : []),
    { label: t('paneShowMenuEnd'), onClick: a.end },
  ]
}
