/**
 * Every command of the ribbon, by the tab it is on, the button that opens its menu and the text on it.
 * The search of the ribbon looks in here, and then presses the real button: there is nothing to keep in
 * step but the names, and e2e/slides-command-search.spec.ts finds each of them in the running app.
 */
import { SHAPE_GALLERY_GROUPS, documentPasswordText } from '@genoffice/ui'
import type { Lang } from '@genoffice/i18n'
import type { ContextTab } from './components/context-tabs'
import { CHART_CATEGORIES } from './insert-presets'
import type { StringKey } from './i18n/locale'
import { TRANSITION_LABEL } from './transition-options'

export type MainTab =
  | 'file'
  | 'home'
  | 'insert'
  | 'draw'
  | 'design'
  | 'transitions'
  | 'animations'
  | 'slideShow'
  | 'review'
  | 'view'
export type RibbonTab = MainTab | ContextTab

export const TAB_LABEL: Record<RibbonTab, StringKey> = {
  file: 'ribbonTabFile',
  home: 'ribbonTabHome',
  insert: 'ribbonTabInsert',
  draw: 'ribbonTabDraw',
  design: 'ribbonTabDesign',
  transitions: 'ribbonTabTransitions',
  animations: 'ribbonTabAnimations',
  slideShow: 'ribbonTabSlideShow',
  review: 'ribbonTabReview',
  view: 'ribbonTabView',
  tableDesign: 'ribbonTabTableDesign',
  tableLayout: 'ribbonTabTableLayout',
  playback: 'ribbonTabPlayback',
  chartDesign: 'ribbonTabChartDesign',
  pictureFormat: 'ribbonTabPictureFormat',
  smartArtDesign: 'ribbonTabSmartArtDesign',
  shapeFormat: 'ribbonTabShapeFormat',
  model3dFormat: 'ribbonTabModel3d',
}

/** A text of the app, or one that is not among its own */
export type Name = StringKey | ((lang: Lang) => string)
export interface Command {
  /** stays the same from one version to the next: the ones used last are remembered by it */
  id: string
  tab: RibbonTab
  /** the buttons that open the menus it is in, outermost first */
  menus: Name[]
  name: Name
  /** What the button says when that changes with what is selected; one of these */
  says?: StringKey[]
  /** Only while the AI is on */
  ai?: true
}

const smartArt = () => 'SmartArt'
type Row = Name | [menu: Name, ...names: Name[]]
/** A name alone is a button of the tab; in a list the first one opens the menu the others are in */
const ROWS: Record<RibbonTab, Row[]> = {
  file: [
    'ribbonFileOpen',
    'ribbonFileSave',
    'ribbonFileSaveAs',
    'ribbonFileExportPdf',
    'ribbonFileExportVideo',
    'ribbonFilePrint',
    'ribbonFileExportImages',
    'ribbonFileExportImagesJpg',
  ],
  home: [
    'aiOpenAssistant',
    'aiBeautifyBtn',
    'aiFactCheckBtn',
    'aiImageBtn',
    'ribbonPaste',
    ['ribbonPaste', 'ribbonPasteSpecial'],
    'ribbonCutTip',
    'ribbonCopyTip',
    'ribbonBrushTipDefault',
    'ribbonNewSlide',
    'ribbonLayout',
    ['ribbonLayout', 'ribbonResetLayout'],
    'ribbonAddSection',
    'ribbonFontSizeTip',
    'ribbonGrowFont',
    'ribbonShrinkFont',
    'ribbonChangeCase',
    'ribbonClearFormatting',
    'ribbonBold',
    'ribbonItalic',
    'ribbonUnderline',
    'ribbonStrikethrough',
    'ribbonSuperscript',
    'ribbonSubscript',
    'ribbonFontColor',
    'ribbonTextHighlight',
    'ribbonCharSpacing',
    'ribbonTdFontTitle',
    'ribbonBullets',
    'ribbonNumbering',
    'ribbonIndentDec',
    'ribbonIndentInc',
    'ribbonLineSpacing',
    'ribbonTextDirection',
    'ribbonAlignLeft',
    'ribbonAlignCenter',
    'ribbonAlignRight',
    'ribbonAlignJustify',
    'ribbonTdAlignDist',
    'ribbonTdColumns',
    'ribbonAlignText',
    'ribbonConvertToSmartArt',
    'ribbonTdParagraphTitle',
    'ribbonFormatPane',
    'ribbonSelectionPane',
    'ribbonAlignMenu',
    [
      'ribbonAlignMenu',
      'ribbonAlignLeft',
      'ribbonAlignCenterH',
      'ribbonAlignRight',
      'ribbonAlignTop',
      'ribbonAlignMiddle',
      'ribbonAlignBottom',
      'ribbonDistributeH',
      'ribbonDistributeV',
      'ribbonSameWidth',
      'ribbonSameHeight',
      'ribbonSameSize',
      'ribbonFlipH',
      'ribbonFlipV',
    ],
    ['ribbonFindReplace', 'ribbonFindReplace', 'ribbonReplaceFontTitle'],
  ],
  insert: [
    'ribbonGroupTable',
    ['ribbonGroupTable', 'ribbonTableInsertDialog', 'ribbonTableDraw'],
    'ribbonPicture',
    'ribbonScreenshot',
    'ribbonIcons',
    'ribbon3dModel',
    'ribbonShapes',
    [
      'ribbonShapes',
      ...SHAPE_GALLERY_GROUPS.flatMap((g) => g.shapes.map((s) => s.labelKey as StringKey)),
    ],
    smartArt,
    'ribbonChart',
    [
      'ribbonChart',
      ...CHART_CATEGORIES.flatMap((c) =>
        c.groups.flatMap((g) => g.kinds.map(([, label]) => label)),
      ),
    ],
    'ribbonLink',
    'ribbonAction',
    ['ribbonZoomJump', 'ribbonZoomSummary', 'ribbonZoomSection', 'ribbonZoomSlide'],
    'ribbonComment',
    'ribbonTextBox',
    'ribbonWordArt',
    'ribbonHeaderFooter',
    'ribbonDateTime',
    'ribbonSlideNumber',
    'ribbonEquation',
    'ribbonSymbol',
    'ribbonVideo',
    ['ribbonAudio', 'ribbonAudioFromFile', 'ribbonRecordAudio'],
    'ribbonScreenRec',
  ],
  draw: [
    'ribbonGroupSelect',
    'ribbonEraser',
    [
      'ribbonEraser',
      'ribbonEraserStroke',
      'ribbonEraserSmall',
      'ribbonEraserMedium',
      'ribbonEraserSegment',
    ],
    'ribbonLassoSelect',
    'ribbonPenTip',
    'ribbonHighlighterTip',
    'ribbonEraseAll',
  ],
  design: [
    'ribbonThemeColorsSection',
    ['ribbonThemeColorsSection', 'ribbonTcCustomize'],
    'ribbonFormatBackground',
    'ribbonSlideSize',
    [
      'ribbonSlideSize',
      'ribbonSlideSize169',
      'ribbonSlideSize43',
      'ribbonSlideSizeA4',
      'ribbonSlideSizeA3',
      'ribbonSlideSizeLandscape',
      'ribbonSlideSizePortrait',
      'ribbonSlideSizeCustom',
    ],
  ],
  transitions: [
    'ribbonPreview',
    ['ribbonTransMore', ...Object.values(TRANSITION_LABEL)],
    'ribbonEffectOptions',
    'ribbonOnMouseClick',
    'ribbonApplyToAll',
  ],
  animations: [
    'ribbonPreview',
    'ribbonAnimMore',
    'ribbonEffectOptions',
    'ribbonAddAnimation',
    'ribbonAnimPane',
    'ribbonAnimTrigger',
    'ribbonAnimPainter',
    'ribbonAnimMoveEarlier',
    'ribbonAnimMoveLater',
  ],
  slideShow: [
    'ribbonFromBeginning',
    'ribbonFromCurrent',
    'ribbonPresenterView',
    'ribbonCustomShow',
    'ribbonSetUpShow',
    'ribbonHideSlide',
    'ribbonRehearse',
    [
      'ribbonRecord',
      'ribbonRecordFromBeginning',
      'ribbonRecordFromCurrent',
      'ribbonClearNarrationCurrent',
      'ribbonClearNarrationAll',
    ],
    'ribbonPlayNarration',
    'ribbonUseTimings',
    'ribbonMediaControls',
  ],
  review: [
    (lang) => documentPasswordText(lang).title,
    'appLangTitle',
    'appAcTabAutoCorrect',
    'ribbonSpellCheck',
    'ribbonTranslate',
    'paneA11yPane',
    'ribbonNewComment',
    'ribbonCommentsPane',
    'paneCmpPane',
  ],
  view: [
    'ribbonViewNormal',
    'ribbonViewOutline',
    'ribbonViewSorter',
    'ribbonViewNotesPage',
    'ribbonViewReading',
    'ribbonViewMaster',
    'ribbonViewHandoutMaster',
    'ribbonViewNotesMaster',
    'ribbonRuler',
    'ribbonGridlines',
    'ribbonGuides',
    'ribbonNotes',
    'ribbonThumbnailPane',
    'appCtxGridOptions',
    'appCtxZoomDlg',
    'ribbonZoomIn',
    'ribbonZoomOut',
    'ribbonFitWindow',
  ],
  shapeFormat: [
    'ribbonChangeShape',
    'ribbonMergeShapes',
    [
      'ribbonMergeShapes',
      'ribbonMergeUnion',
      'ribbonMergeCombine',
      'ribbonMergeFragment',
      'ribbonMergeIntersect',
      'ribbonMergeSubtract',
    ],
    'ribbonGroupShapeStyle',
    'paneFormatFill',
    'paneFormatOutline',
    'ribbonShapeEffects',
    'ribbonTextFill',
    'ribbonTextOutline',
    ['ribbonTextEffects', 'ribbonFxTransform'],
  ],
  tableDesign: [
    'ribbonHeaderRow',
    'ribbonTotalRow',
    'ribbonBandedRows',
    'ribbonFirstColumn',
    'ribbonLastColumn',
    'ribbonBandedColumns',
    'ribbonTableRtl',
    'ribbonTsMore',
    ['ribbonTsMore', 'ribbonTsClear'],
    'ribbonGroupShading',
    'ribbonShadingPattern',
    'ribbonGroupBorders',
    [
      'ribbonGroupBorders',
      'ribbonBorderNone',
      'ribbonBorderAll',
      'ribbonBorderOutside',
      'ribbonBorderInside',
      'ribbonBorderTop',
      'ribbonBorderBottom',
      'ribbonBorderLeft',
      'ribbonBorderRight',
      'ribbonBorderInsideH',
      'ribbonBorderInsideV',
      'ribbonBorderDiagDown',
      'ribbonBorderDiagUp',
    ],
    'ribbonBorderColorTip',
    'ribbonTableDraw',
    'ribbonEraser',
    'ribbonTdEffects',
    ['ribbonTdEffects', 'ribbonCellBevel', 'paneEffShadow', 'paneEffReflection'],
  ],
  tableLayout: [
    ['ribbonTblSelect', 'ribbonTblSelectTable', 'ribbonTblSelectColumn', 'ribbonTblSelectRow'],
    'ribbonTblViewGridlines',
    ['appCtxDelete', 'ribbonTblDeleteCols', 'ribbonTblDeleteRows', 'ribbonTblDeleteTable'],
    'appCtxInsertRowAbove',
    'appCtxInsertRowBelow',
    'appCtxInsertColLeft',
    'appCtxInsertColRight',
    'ribbonTblMergeCells',
    'ribbonTblSplitCells',
    'ribbonTblRowHeight',
    'ribbonTblColWidth',
    'ribbonTblDistributeRows',
    'ribbonTblDistributeCols',
    'ribbonAlignTop',
    'ribbonAlignMiddle',
    'ribbonAlignBottom',
    'ribbonTextDirection',
    'ribbonCellMargins',
    ['ribbonCellMargins', 'ribbonCustomMargins'],
  ],
  pictureFormat: [
    'ribbonRemoveBg',
    'ribbonPicCorrections',
    'ribbonPicColor',
    'ribbonPicArtistic',
    'ribbonTransparency',
    ['ribbonPicQuality', 'ribbonPicCompressMenu'],
    ['ribbonReplacePicture', 'ribbonPicChangeFile', 'ribbonPicChangeClipboard'],
    ['ribbonPicReset', 'ribbonPicReset', 'ribbonPicResetSize'],
    'ribbonQuickStyles',
    'ribbonPicBorder',
    'ribbonPicEffects',
    'ribbonPicAltText',
    'ribbonRotateRight',
    'ribbonRotateLeft',
    'ribbonFlipH',
    'ribbonFlipV',
    'ribbonCrop',
    ['ribbonCrop', 'ribbonCropAuto', 'ribbonCropToShape', 'ribbonCropAspect'],
  ],
  playback: ['ribbonPbTrimVideo', 'ribbonPbTrimAudio', 'ribbonPbVolume', 'ribbonPbAcross'],
  chartDesign: [
    'ribbonAddChartElement',
    'ribbonQuickLayout',
    'ribbonChangeColors',
    'ribbonSwitchRowCol',
    'ribbonEditData',
    'ribbonChangeChartType',
  ],
  smartArtDesign: [
    'ribbonSmartArtAddShape',
    'ribbonSmartArtAddBullet',
    'ribbonSmartArtTextPane',
    'ribbonSmartArtRightToLeft',
    'ribbonSmartArtMoveBefore',
    'ribbonSmartArtMoveAfter',
    'ribbonSmartArtBranchLayout',
    'ribbonSmartArtChangeLayout',
    'ribbonChangeColors',
    'ribbonSmartArtQuickStyles',
    'ribbonSmartArtResetGraphic',
    'ribbonSmartArtConvert',
  ],
  model3dFormat: [
    'ribbonModel3dReset',
    'ribbonModel3dResetSize',
    'ribbonModel3dViews',
    'ribbonModel3dPanZoom',
  ],
}

const AI_ONLY = new Set<Name>([
  'aiOpenAssistant',
  'aiBeautifyBtn',
  'aiFactCheckBtn',
  'aiImageBtn',
  'ribbonSpellCheck',
  'ribbonTranslate',
])
const SAYS: Partial<Record<StringKey, StringKey[]>> = {
  ribbonBrushTipDefault: [
    'ribbonBrushTipDefault',
    'ribbonBrushTipNoSelection',
    'ribbonBrushTipHasFormat',
    'ribbonBrushTipOnce',
    'ribbonBrushTipContinuous',
  ],
}
const idOf = (name: Name) => (typeof name === 'string' ? name : name('en'))

export const COMMANDS: readonly Command[] = (Object.keys(ROWS) as RibbonTab[]).flatMap((tab) => {
  const seen = new Set<string>()
  return ROWS[tab].flatMap((row) => {
    const [menus, names] = Array.isArray(row) ? [[row[0]], row.slice(1)] : [[], [row]]
    return names.flatMap((name): Command[] => {
      const id = [tab, ...menus, name].map((n) => idOf(n as Name)).join('/')
      // a chart or a shape can be in its gallery twice
      if (seen.has(id)) return []
      seen.add(id)
      const says = typeof name === 'string' ? SAYS[name] : undefined
      return [
        {
          id,
          tab,
          menus,
          name,
          ...(says ? { says } : {}),
          ...(AI_ONLY.has(name) ? { ai: true } : {}),
        },
      ]
    })
  })
})
