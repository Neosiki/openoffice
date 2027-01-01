import type { AiPanelPrefs } from '@genoffice/ui'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { driveAiBridge } from '@genoffice/electron-utils/drive-ai-bridge'
import { mcpToolsBridge } from '@genoffice/electron-utils/mcp-tools-bridge'
import { outboundBridge } from '@genoffice/electron-utils/outbound-bridge'
import { ACP_TOOL_BRIDGE_KEY } from '@genoffice/electron-utils/acp-tool-channels'
import { acpToolBridge } from '@genoffice/electron-utils/acp-tool-bridge'
import { userSkillsBridge } from '@genoffice/electron-utils/user-skills-bridge'
import {
  PROJECT_FOLDER_BRIDGE_KEY,
  projectFolderBridge,
} from '@genoffice/electron-utils/project-folder-bridge'
import { USER_SKILLS_BRIDGE_KEY } from '@genoffice/electron-utils/user-skills-channels'
import { docAttachBridge } from '@genoffice/electron-utils/doc-attach-bridge'
import { DOC_ATTACH_BRIDGE_KEY } from '@genoffice/electron-utils/doc-attach-channels'
import { connectorAttachBridge } from '@genoffice/electron-utils/connector-attach-bridge'
import { CONNECTOR_ATTACH_BRIDGE_KEY } from '@genoffice/electron-utils/connector-attach-channels'
import { splitPaneBridge } from '@genoffice/electron-utils/split-pane-bridge'
import { createPrintLayoutBridge } from '@genoffice/electron-utils/print-layout-bridge'
import { APP_CHOICE_BRIDGE_KEY, appChoiceBridge } from '@genoffice/electron-utils/app-choice-bridge'
import { DICTATION_BRIDGE_KEY, dictationBridge } from '@genoffice/electron-utils/dictation-bridge'
import { FREE_SOLAR_BRIDGE_KEY, freeSolarBridge } from '@genoffice/electron-utils/free-solar-bridge'
import { VERSION_TIMELINE_BRIDGE_KEY } from '@genoffice/electron-utils/version-timeline-channels'
import { versionTimelineBridge } from '@genoffice/electron-utils/version-timeline-bridge'
import { generateEditorBridge } from '@genoffice/electron-utils/generate-editor-bridge'
import type { IpcRendererEvent } from 'electron'
import type { ProjectApi } from '@genoffice/project-store'
import { installDropOpenBridge } from '@genoffice/electron-utils/drop-open'
import type { TemplateSelectionInput } from '../shared/template-selection'
import type {
  DeckChange,
  AddChartOp,
  AddElementOp,
  EquationRef,
  InsertEquationOp,
  InsertObjectOp,
  AiRunFailure,
  ApplyEditScriptOp,
  ApplyTxnOp,
  AddImageBytesOp,
  AddInkOp,
  ActionFileLabels,
  AddInkToSlidesOp,
  SetActionsOp,
  DeckShowSetup,
  ReplaceInkOp,
  StoredCustomShow,
  AddMediaBytesOp,
  ReplacePictureBytesOp,
  AddSmartArtOp,
  ApplyThemeOp,
  NativeClipboardOp,
  ReplaceFontOp,
  AddBlankSlideOp,
  AddSlideOp,
  PasteSlideOp,
  RepasteSlideOp,
  CopySlidesOp,
  DeleteSlidesOp,
  DuplicateSlidesOp,
  MoveSlidesOp,
  SetSlidesHiddenOp,
  AddSlideWithLayoutOp,
  AddTableOp,
  HeaderFooterOp,
  SetLinkOp,
  AiSettings,
  CopyElementsOp,
  PasteContentOp,
  PasteElementsOp,
  DuplicateElementsOp,
  EditTableCellOp,
  EditChartOp,
  CompressPicturesOp,
  EditPictureSrcRectOp,
  EditPictureSrcRectsOp,
  FormatPictureOp,
  PictureTargetRef,
  EditPictureOpacityOp,
  GroupElementsOp,
  UngroupElementOp,
  BatchEditTransformOp,
  SetTableRowHeightOp,
  SetTableCellAnchorOp,
  TableStructureIpcOp,
  ReorderElementOp,
  SetAdvanceTimesOp,
  SetAnimationsOp,
  SetSlideHiddenOp,
  SetTransitionOp,
  SaveRecordingOp,
  SetMediaPlaybackOp,
  SetTransitionOptionsOp,
  VideoFileWrite,
  SetTransitionSoundOp,
  SectionInfo,
  AddSectionOp,
  RenameSectionOp,
  RemoveSectionOp,
  RemoveSectionSlidesOp,
  MoveSectionOp,
  MoveSlideOp,
  AiStreamChunk,
  AiStreamRequest,
  AudienceNavAction,
  ShowInkEvent,
  ShowSyncState,
  DeleteElementOp,
  DeleteElementsOp,
  DesktopFilesApi,
  EditBackgroundOp,
  EditFillOp,
  EditFillImageOp,
  EditStrokeOp,
  FlipElementOp,
  EditTextOp,
  EditTransformOp,
  EditTransformMultiOp,
  EditConnectorEndpointsOp,
  SetShapeGeometryOp,
  SetElementFontOp,
  SetTextLanguageOp,
  SetElementParagraphFormatOp,
  FindReplaceOp,
  SetSlideLayoutOp,
  SetSlideSizeOp,
  MasterEditTextOp,
  MasterEditTransformOp,
  MasterEditFillOp,
  MasterEditStrokeOp,
  MasterDeleteElementOp,
  MasterNudgeOp,
  MasterSetPlaceholderOp,
  MasterViewKind,
  HandoutSetup,
  PageHeaderFooter,
  ViewGuide,
  MasterInsertObjectOp,
  ExportImagesOp,
  SavePictureOp,
  ExportPdfOp,
  PrintSlidesOp,
  MenuCommand,
  OpenResult,
  SlidesApi,
  AutoSaveDefault,
  UiTheme,
  SetAltTextOp,
  SetEffectsOp,
  SetTextEffectsOp,
  SetViewSettingsOp,
} from '../shared/ipc'
import { SUBSCRIPTION_IPC_CHANNELS } from '@genoffice/ai-provider/browser'
import {
  SUBSCRIPTION_USAGE_CHANNEL,
  subscriptionLaunchResultOf,
  subscriptionStatusMapOf,
  type SubscriptionApi,
} from '../shared/subscription-api'

// The subscription channels are registered once per process (see main/ai-ipc.ts).
// Until that handler exists an invoke rejects; the renderer reads that as
// "still checking" (see renderer/ai/subscription.ts).
const subscriptionApi: SubscriptionApi = {
  async statuses() {
    return subscriptionStatusMapOf(await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.statuses))
  },
  async recheck(providers) {
    return subscriptionStatusMapOf(
      await ipcRenderer.invoke(
        SUBSCRIPTION_IPC_CHANNELS.recheck,
        providers ? { providers } : undefined,
      ),
    )
  },
  async login(provider, mode) {
    return subscriptionLaunchResultOf(
      await ipcRenderer.invoke(
        SUBSCRIPTION_IPC_CHANNELS.login,
        mode ? { provider, mode } : { provider },
      ),
    )
  },
  async install(provider) {
    return subscriptionLaunchResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.install, { provider }),
    )
  },
  async update(provider) {
    return subscriptionLaunchResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.update, { provider }),
    )
  },
  async cancelLogin(provider) {
    return subscriptionLaunchResultOf(
      await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.cancelLogin, { provider }),
    )
  },
  async setMeteredAccepted(provider, accepted) {
    const result: unknown = await ipcRenderer.invoke(SUBSCRIPTION_IPC_CHANNELS.metered, {
      provider,
      accepted,
    })
    const raw = (result ?? {}) as { ok?: unknown; statuses?: unknown }
    return { ok: raw.ok === true, statuses: subscriptionStatusMapOf(raw.statuses) }
  },
  onChanged(handler) {
    const listener = (_event: IpcRendererEvent, statuses: unknown) =>
      handler(subscriptionStatusMapOf(statuses))
    ipcRenderer.on(SUBSCRIPTION_IPC_CHANNELS.changed, listener)
    return () => ipcRenderer.removeListener(SUBSCRIPTION_IPC_CHANNELS.changed, listener)
  },
  onUsage(handler) {
    const listener = (_event: unknown, usage: unknown) => handler(Array.isArray(usage) ? usage : [])
    ipcRenderer.on(SUBSCRIPTION_USAGE_CHANNEL, listener)
    return () => ipcRenderer.removeListener(SUBSCRIPTION_USAGE_CHANNEL, listener)
  },
}

const api: SlidesApi = {
  getLanguage: () => ipcRenderer.invoke('app:get-language'),
  fontFamilyInfo: (families) => ipcRenderer.invoke('app:font-family-info', families),
  onLanguageChanged: (handler) => {
    const listener = (
      _event: IpcRendererEvent,
      lang: 'zh' | 'en' | 'ja' | 'ko' | 'fr' | 'de' | 'es' | 'th' | 'id' | 'ru' | 'ar',
    ) => handler(lang)
    ipcRenderer.on('app:language-changed', listener)
    return () => ipcRenderer.removeListener('app:language-changed', listener)
  },
  getTheme: () => ipcRenderer.invoke('app:get-theme'),
  onThemeChanged: (handler) => {
    const listener = (_event: IpcRendererEvent, theme: UiTheme) => handler(theme)
    ipcRenderer.on('app:theme-changed', listener)
    return () => ipcRenderer.removeListener('app:theme-changed', listener)
  },
  getAutoSaveDefault: () => ipcRenderer.invoke('app:get-auto-save-default'),
  onAutoSaveDefaultChanged: (handler) => {
    const listener = (_event: IpcRendererEvent, value: AutoSaveDefault) => handler(value)
    ipcRenderer.on('app:auto-save-default-changed', listener)
    return () => ipcRenderer.removeListener('app:auto-save-default-changed', listener)
  },
  getAiPanelPrefs: () => ipcRenderer.invoke('app:get-ai-panel-prefs'),
  setAiPanelPrefs: (patch) => ipcRenderer.invoke('app:set-ai-panel-prefs', patch),
  onAiPanelPrefsChanged: (handler) => {
    const listener = (_event: IpcRendererEvent, prefs: AiPanelPrefs) => handler(prefs)
    ipcRenderer.on('app:ai-panel-prefs-changed', listener)
    return () => ipcRenderer.removeListener('app:ai-panel-prefs-changed', listener)
  },
  onChromePressed: (handler) => {
    const listener = () => handler()
    ipcRenderer.on('app:chrome-pressed', listener)
    return () => ipcRenderer.removeListener('app:chrome-pressed', listener)
  },
  setShowFullScreen: (on) => ipcRenderer.invoke('slides:show-fullscreen', on),
  privateFontFaces: () => ipcRenderer.invoke('slides:private-font-faces'),
  privateFontData: (id) => ipcRenderer.invoke('slides:private-font-data', id),
  privateFontRejected: (srcs) => ipcRenderer.invoke('slides:private-font-rejected', srcs),
  fontInstallLocal: () => ipcRenderer.invoke('slides:font-install-local'),
  openTemplateFontsFolder: () => ipcRenderer.invoke('slides:open-template-fonts-folder'),
  renderTemplateCover: (id, lang) => ipcRenderer.invoke('slides:template-cover-render', id, lang),
  renderTemplatePreview: (id, lang, role) =>
    ipcRenderer.invoke('slides:template-preview-render', id, lang, role),
  onFontsChanged: (handler) => {
    const listener = () => handler()
    ipcRenderer.on('slides:fonts-changed', listener)
    return () => ipcRenderer.removeListener('slides:fonts-changed', listener)
  },
  openPptx: (fitWidthPx) => ipcRenderer.invoke('slides:open', fitWidthPx),
  openPptxPath: (path, fitWidthPx) => ipcRenderer.invoke('slides:open-path', path, fitWidthPx),
  consumePendingOpen: (fitWidthPx) => ipcRenderer.invoke('slides:consume-pending-open', fitWidthPx),
  consumeHeadlessExport: () => ipcRenderer.invoke('slides:consume-headless-export'),
  headlessExportDone: (result: { ok: boolean; error?: string }) =>
    ipcRenderer.send('slides:headless-export-done', result),
  newBlank: (fitWidthPx, size, grid) =>
    ipcRenderer.invoke('slides:new-blank', fitWidthPx, size, grid),
  landGeneratedPages: (
    pageMarkers: string[],
    fitWidthPx: number,
    mode?: 'replace' | 'append' | 'replace_at' | 'insert_at',
    atIndex?: number,
    deckName?: string,
  ) =>
    ipcRenderer.invoke(
      'slides:land-generated-pages',
      pageMarkers,
      fitWidthPx,
      mode,
      atIndex,
      deckName,
    ),
  localGeneratePage: (op: { specJson: string; defaultFonts?: { title: string; body: string } }) =>
    ipcRenderer.invoke('slides:local-page-generate', op),
  editText: (op: EditTextOp) => ipcRenderer.invoke('slides:edit-text', op),
  setElementFont: (op: SetElementFontOp) => ipcRenderer.invoke('slides:set-element-font', op),
  setTextLanguage: (op: SetTextLanguageOp) => ipcRenderer.invoke('slides:set-text-language', op),
  setElementParagraphFormat: (op: SetElementParagraphFormatOp) =>
    ipcRenderer.invoke('slides:set-element-paragraph-format', op),
  findReplace: (op: FindReplaceOp) => ipcRenderer.invoke('slides:find-replace', op),
  setSlideLayout: (op: SetSlideLayoutOp) => ipcRenderer.invoke('slides:set-slide-layout', op),
  setSlideSize: (op: SetSlideSizeOp) => ipcRenderer.invoke('slides:set-slide-size', op),
  getSlideSize: () => ipcRenderer.invoke('slides:get-slide-size'),
  editTransform: (op: EditTransformOp) => ipcRenderer.invoke('slides:edit-transform', op),
  cancelTransformPreview: (op: { slideIndex: number }) =>
    ipcRenderer.invoke('slides:cancel-transform-preview', op),
  editTransformMulti: (op: EditTransformMultiOp) =>
    ipcRenderer.invoke('slides:edit-transform-multi', op),
  editConnectorEndpoints: (op: EditConnectorEndpointsOp) =>
    ipcRenderer.invoke('slides:edit-connector-endpoints', op),
  editPictureSrcRect: (op: EditPictureSrcRectOp) =>
    ipcRenderer.invoke('slides:edit-picture-src-rect', op),
  editPictureSrcRects: (op: EditPictureSrcRectsOp) =>
    ipcRenderer.invoke('slides:edit-picture-src-rects', op),
  formatPicture: (op: FormatPictureOp) => ipcRenderer.invoke('slides:format-picture', op),
  pictureEffectSource: (op: PictureTargetRef) =>
    ipcRenderer.invoke('slides:picture-effect-source', op),
  compressPictures: (op: CompressPicturesOp) => ipcRenderer.invoke('slides:compress-pictures', op),
  getAltText: (op) => ipcRenderer.invoke('slides:get-alt-text', op),
  setAltText: (op: SetAltTextOp) => ipcRenderer.invoke('slides:set-alt-text', op),
  getViewSettings: () => ipcRenderer.invoke('slides:get-view-settings'),
  setViewSettings: (op: SetViewSettingsOp) => ipcRenderer.invoke('slides:set-view-settings', op),
  inheritedGuides: (slideIndex: number) =>
    ipcRenderer.invoke('slides:inherited-guides', slideIndex),
  getThemeColors: () => ipcRenderer.invoke('slides:get-theme-colors'),
  getThemePalette: (slideIndex) => ipcRenderer.invoke('slides:get-theme-palette', slideIndex),
  setThemeColors: (op) => ipcRenderer.invoke('slides:set-theme-colors', op),
  editPictureOpacity: (op: EditPictureOpacityOp) =>
    ipcRenderer.invoke('slides:edit-picture-opacity', op),
  editImageFill: (op: EditFillImageOp) => ipcRenderer.invoke('slides:edit-image-fill', op),
  changeShape: (op: { slideIndex: number; sourceId: string; prst: string; groupId?: string }) =>
    ipcRenderer.invoke('slides:change-shape', op),
  setShapeAdjust: (op: {
    slideIndex: number
    sourceId: string
    adjust: Record<string, number>
    warp?: string
    groupId?: string
    preview?: boolean
  }) => ipcRenderer.invoke('slides:set-shape-adjust', op),
  setShapeGeometry: (op: SetShapeGeometryOp) => ipcRenderer.invoke('slides:set-shape-geometry', op),
  setTextAnchor: (op: {
    slideIndex: number
    sourceId: string
    anchor: 'top' | 'middle' | 'bottom'
  }) => ipcRenderer.invoke('slides:set-text-anchor', op),
  setTextBodyProps: (op: Parameters<SlidesApi['setTextBodyProps']>[0]) =>
    ipcRenderer.invoke('slides:set-text-body-props', op),
  clipboardContents: () => ipcRenderer.invoke('slides:clipboard-contents'),
  setEffects: (op: SetEffectsOp) => ipcRenderer.invoke('slides:set-effects', op),
  setTextEffects: (op: SetTextEffectsOp) => ipcRenderer.invoke('slides:set-text-effects', op),
  clipboardExternal: (only?: 'image' | 'text' | 'html') =>
    ipcRenderer.invoke('slides:clipboard-external', only),
  pasteContent: (op: PasteContentOp) => ipcRenderer.invoke('slides:paste-content', op),
  groupElements: (op: GroupElementsOp) => ipcRenderer.invoke('slides:group-elements', op),
  ungroupElement: (op: UngroupElementOp) => ipcRenderer.invoke('slides:ungroup-element', op),
  batchEditTransform: (op: BatchEditTransformOp) =>
    ipcRenderer.invoke('slides:batch-edit-transform', op),
  getRenderSlides: () => ipcRenderer.invoke('slides:get-render-slides'),
  addElement: (op: AddElementOp) => ipcRenderer.invoke('slides:add-element', op),
  insertObject: (op: InsertObjectOp) => ipcRenderer.invoke('slides:insert-object', op),
  newObjectLook: (slideIndex: number | null, kind: string) =>
    ipcRenderer.invoke('slides:new-object-look', slideIndex, kind),
  setObjectDefault: (slideIndex: number, sourceId: string) =>
    ipcRenderer.invoke('slides:set-object-default', slideIndex, sourceId),
  insertEquation: (op: InsertEquationOp) => ipcRenderer.invoke('slides:insert-equation', op),
  equationLatex: (at: EquationRef) => ipcRenderer.invoke('slides:equation-latex', at),
  deleteElement: (op: DeleteElementOp) => ipcRenderer.invoke('slides:delete-element', op),
  deleteElements: (op: DeleteElementsOp) => ipcRenderer.invoke('slides:delete-elements', op),
  addSlide: (op: AddSlideOp) => ipcRenderer.invoke('slides:add-slide', op),
  addBlankSlide: (op: AddBlankSlideOp) => ipcRenderer.invoke('slides:add-blank-slide', op),
  addSlideWithLayout: (op: AddSlideWithLayoutOp) =>
    ipcRenderer.invoke('slides:add-slide-with-layout', op),
  getLayouts: () => ipcRenderer.invoke('slides:get-layouts'),
  masterEnter: (fitWidthPx: number, view?: MasterViewKind) =>
    ipcRenderer.invoke('slides:master-enter', fitWidthPx, view),
  masterStep: (by: -1 | 1) => ipcRenderer.invoke('slides:master-step', by),
  masterNudge: (op: MasterNudgeOp) => ipcRenderer.invoke('slides:master-nudge', op),
  masterSetPlaceholder: (op: MasterSetPlaceholderOp) =>
    ipcRenderer.invoke('slides:master-set-placeholder', op),
  masterSetOrientation: (orientation: HandoutSetup['orientation']) =>
    ipcRenderer.invoke('slides:master-set-orientation', orientation),
  handoutSetup: () => ipcRenderer.invoke('slides:handout-setup'),
  masterGuides: () => ipcRenderer.invoke('slides:master-guides'),
  masterSetGuides: (guides: ViewGuide[]) => ipcRenderer.invoke('slides:master-set-guides', guides),
  notesPages: (slideIndexes: number[]) => ipcRenderer.invoke('slides:notes-pages', slideIndexes),
  handoutPages: (count: number) => ipcRenderer.invoke('slides:handout-pages', count),
  getPageHeaderFooter: () => ipcRenderer.invoke('slides:get-page-header-footer'),
  applyPageHeaderFooter: (settings: PageHeaderFooter) =>
    ipcRenderer.invoke('slides:apply-page-header-footer', settings),
  masterOpen: (partPath: string) => ipcRenderer.invoke('slides:master-open', partPath),
  masterClose: () => ipcRenderer.invoke('slides:master-close'),
  masterEditText: (op: MasterEditTextOp) => ipcRenderer.invoke('slides:master-edit-text', op),
  masterEditTransform: (op: MasterEditTransformOp) =>
    ipcRenderer.invoke('slides:master-edit-transform', op),
  masterEditFill: (op: MasterEditFillOp) => ipcRenderer.invoke('slides:master-edit-fill', op),
  masterEditStroke: (op: MasterEditStrokeOp) => ipcRenderer.invoke('slides:master-edit-stroke', op),
  masterDeleteElement: (op: MasterDeleteElementOp) =>
    ipcRenderer.invoke('slides:master-delete-element', op),
  masterInsertObject: (op: MasterInsertObjectOp) =>
    ipcRenderer.invoke('slides:master-insert-object', op),
  editFill: (op: EditFillOp) => ipcRenderer.invoke('slides:edit-fill', op),
  editStroke: (op: EditStrokeOp) => ipcRenderer.invoke('slides:edit-stroke', op),
  flipElements: (op: FlipElementOp) => ipcRenderer.invoke('slides:flip-elements', op),
  editBackground: (op: EditBackgroundOp) => ipcRenderer.invoke('slides:edit-background', op),
  pickPictureFile: () => ipcRenderer.invoke('slides:pick-picture-file'),
  insertImage: (slideIndex: number, fitWidthPx: number) =>
    ipcRenderer.invoke('slides:insert-image', slideIndex, fitWidthPx),
  copySlides: (op: CopySlidesOp) => ipcRenderer.invoke('slides:copy-slides', op),
  pasteSlide: (op: PasteSlideOp) => ipcRenderer.invoke('slides:paste-slide', op),
  repasteSlide: (op: RepasteSlideOp) => ipcRenderer.invoke('slides:repaste-slide', op),
  hasSlideClipboard: () => ipcRenderer.invoke('slides:has-slide-clipboard'),
  clipboardProbe: () => ipcRenderer.invoke('slides:clipboard-probe'),
  deleteSlide: (slideIndex: number) => ipcRenderer.invoke('slides:delete-slide', slideIndex),
  deleteSlides: (op: DeleteSlidesOp) => ipcRenderer.invoke('slides:delete-slides', op),
  duplicateSlides: (op: DuplicateSlidesOp) => ipcRenderer.invoke('slides:duplicate-slides', op),
  reorderElement: (op: ReorderElementOp) => ipcRenderer.invoke('slides:reorder-element', op),
  listObjects: (slideIndex) => ipcRenderer.invoke('slides:list-objects', slideIndex),
  setObjectsHidden: (op) => ipcRenderer.invoke('slides:set-objects-hidden', op),
  setObjectsLocked: (op) => ipcRenderer.invoke('slides:set-objects-locked', op),
  moveObject: (op) => ipcRenderer.invoke('slides:move-object', op),
  editGroupMember: (op) => ipcRenderer.invoke('slides:edit-group-member', op),
  setElementName: (op: { slideIndex: number; sourceId: string; name: string }) =>
    ipcRenderer.invoke('slides:set-element-name', op),
  editTableCell: (op: EditTableCellOp) => ipcRenderer.invoke('slides:edit-table-cell', op),
  tableStructure: (op: TableStructureIpcOp) => ipcRenderer.invoke('slides:table-structure', op),
  editTable: (op: Parameters<SlidesApi['editTable']>[0]) =>
    ipcRenderer.invoke('slides:edit-table', op),
  drawTable: (op: Parameters<SlidesApi['drawTable']>[0]) =>
    ipcRenderer.invoke('slides:draw-table', op),
  fitTableColumn: (op: Parameters<SlidesApi['fitTableColumn']>[0]) =>
    ipcRenderer.invoke('slides:fit-table-column', op),
  tableStyleSamples: (op: Parameters<SlidesApi['tableStyleSamples']>[0]) =>
    ipcRenderer.invoke('slides:table-style-samples', op),
  setTableRowHeight: (op: SetTableRowHeightOp) =>
    ipcRenderer.invoke('slides:set-table-row-height', op),
  setTableCellVert: (op: Parameters<SlidesApi['setTableCellVert']>[0]) =>
    ipcRenderer.invoke('slides:set-table-cell-vert', op),
  setTableCellAnchor: (op: SetTableCellAnchorOp) =>
    ipcRenderer.invoke('slides:set-table-cell-anchor', op),
  editChart: (op: EditChartOp) => ipcRenderer.invoke('slides:edit-chart', op),
  getChartColorSchemes: () => ipcRenderer.invoke('slides:chart-color-schemes'),
  getChartData: (slideIndex: number, sourceId: string, groupId?: string) =>
    ipcRenderer.invoke('slides:get-chart-data', slideIndex, sourceId, groupId),
  copyElements: (op: CopyElementsOp) => ipcRenderer.invoke('slides:copy-elements', op),
  copyElementsImage: (clipboardToken: string, pngBase64: string) =>
    ipcRenderer.invoke('slides:copy-elements-image', clipboardToken, pngBase64),
  pasteElements: (op: PasteElementsOp) => ipcRenderer.invoke('slides:paste-elements', op),
  duplicateElements: (op: DuplicateElementsOp) =>
    ipcRenderer.invoke('slides:duplicate-elements', op),
  addTable: (op: AddTableOp) => ipcRenderer.invoke('slides:add-table', op),
  addInk: (op: AddInkOp) => ipcRenderer.invoke('slides:add-ink', op),
  addChart: (op: AddChartOp) => ipcRenderer.invoke('slides:add-chart', op),
  addSmartArt: (op: AddSmartArtOp) => ipcRenderer.invoke('slides:add-smartart', op),
  convertToSmartArt: (op) => ipcRenderer.invoke('slides:convert-to-smartart', op),
  smartArtEdit: (op) => ipcRenderer.invoke('slides:smartart-edit', op),
  addImageBytes: (op: AddImageBytesOp) => ipcRenderer.invoke('slides:add-image-bytes', op),
  replacePictureBytes: (op: ReplacePictureBytesOp) =>
    ipcRenderer.invoke('slides:replace-picture-bytes', op),
  insertMedia: (slideIndex: number, kind: 'video' | 'audio', fitWidthPx: number) =>
    ipcRenderer.invoke('slides:insert-media', slideIndex, kind, fitWidthPx),
  addMediaBytes: (op: AddMediaBytesOp) => ipcRenderer.invoke('slides:add-media-bytes', op),
  getMediaData: (slideIndex: number, sourceId: string) =>
    ipcRenderer.invoke('slides:media-data', slideIndex, sourceId),
  getMediaPlayback: (slideIndex: number, sourceId: string) =>
    ipcRenderer.invoke('slides:get-media-playback', slideIndex, sourceId),
  setMediaPlayback: (op: SetMediaPlaybackOp) => ipcRenderer.invoke('slides:set-media-playback', op),
  saveMedia: (slideIndex: number, sourceId: string) =>
    ipcRenderer.invoke('slides:save-media', slideIndex, sourceId),
  pickModel3d: () => ipcRenderer.invoke('slides:pick-model3d'),
  addModel3d: (op) => ipcRenderer.invoke('slides:add-model3d', op),
  getModel3dData: (slideIndex: number, sourceId: string) =>
    ipcRenderer.invoke('slides:model3d-data', slideIndex, sourceId),
  getModel3dState: (slideIndex: number, sourceId: string) =>
    ipcRenderer.invoke('slides:model3d-state', slideIndex, sourceId),
  setModel3dView: (op) => ipcRenderer.invoke('slides:set-model3d-view', op),
  screenSources: () => ipcRenderer.invoke('slides:screen-sources'),
  captureScreenSource: (op) => ipcRenderer.invoke('slides:capture-screen-source', op),
  setLink: (op: SetLinkOp) => ipcRenderer.invoke('slides:set-link', op),
  getLink: (slideIndex: number, sourceId: string) =>
    ipcRenderer.invoke('slides:get-link', slideIndex, sourceId),
  getSlideLinks: (slideIndex: number) => ipcRenderer.invoke('slides:get-slide-links', slideIndex),
  getRunLinks: (slideIndex: number) => ipcRenderer.invoke('slides:get-run-links', slideIndex),
  applyHeaderFooter: (op: HeaderFooterOp) => ipcRenderer.invoke('slides:apply-header-footer', op),
  getHeaderFooter: (slideIndex: number) =>
    ipcRenderer.invoke('slides:get-header-footer', slideIndex),
  applyTheme: (op: ApplyThemeOp) => ipcRenderer.invoke('slides:apply-theme', op),
  listReplaceableFonts: () => ipcRenderer.invoke('slides:list-replaceable-fonts'),
  replaceFont: (op: ReplaceFontOp) => ipcRenderer.invoke('slides:replace-font', op),
  setTransition: (op: SetTransitionOp) => ipcRenderer.invoke('slides:set-transition', op),
  getTransitionInfo: (slideIndex: number) =>
    ipcRenderer.invoke('slides:get-transition-info', slideIndex),
  setTransitionOptions: (op: SetTransitionOptionsOp) =>
    ipcRenderer.invoke('slides:set-transition-options', op),
  setTransitionSound: (op: SetTransitionSoundOp) =>
    ipcRenderer.invoke('slides:set-transition-sound', op),
  pickSoundFile: (title: string) => ipcRenderer.invoke('slides:pick-sound-file', title),
  applyTransitionToAll: (slideIndex: number) =>
    ipcRenderer.invoke('slides:apply-transition-to-all', slideIndex),
  getShowTimings: () => ipcRenderer.invoke('slides:get-show-timings'),
  videoFileOpen: (defaultName: string) => ipcRenderer.invoke('slides:video-file-open', defaultName),
  videoFileWrite: (op: VideoFileWrite) => ipcRenderer.invoke('slides:video-file-write', op),
  videoFileClose: (id: number, keep: boolean) =>
    ipcRenderer.invoke('slides:video-file-close', id, keep),
  saveRecording: (op: SaveRecordingOp) => ipcRenderer.invoke('slides:save-recording', op),
  clearNarration: (slideIndexes: number[]) =>
    ipcRenderer.invoke('slides:clear-narration', slideIndexes),
  microphoneAccess: () => ipcRenderer.invoke('slides:microphone-access'),
  microphoneDone: () => ipcRenderer.send('slides:microphone-done'),
  getShowSetup: () => ipcRenderer.invoke('slides:get-show-setup'),
  setShowSetup: (setup: DeckShowSetup) => ipcRenderer.invoke('slides:set-show-setup', setup),
  getCustomShows: () => ipcRenderer.invoke('slides:get-custom-shows'),
  getActions: (slideIndex: number, sourceId: string, groupId?: string) =>
    ipcRenderer.invoke('slides:get-actions', slideIndex, sourceId, groupId),
  setActions: (op: SetActionsOp) => ipcRenderer.invoke('slides:set-actions', op),
  getSlideActions: (slideIndex: number) =>
    ipcRenderer.invoke('slides:get-slide-actions', slideIndex),
  getActionSoundUrl: (slideIndex: number, rId: string) =>
    ipcRenderer.invoke('slides:get-action-sound-url', slideIndex, rId),
  pickActionFile: (kind: 'file' | 'presentation', labels: { title: string; filter: string }) =>
    ipcRenderer.invoke('slides:pick-action-file', kind, labels),
  openActionFile: (target: string, labels: ActionFileLabels) =>
    ipcRenderer.invoke('slides:open-action-file', target, labels),
  setCustomShows: (shows: StoredCustomShow[]) =>
    ipcRenderer.invoke('slides:set-custom-shows', shows),
  addInkToSlides: (op: AddInkToSlidesOp) => ipcRenderer.invoke('slides:add-ink-to-slides', op),
  replaceInk: (op: ReplaceInkOp) => ipcRenderer.invoke('slides:replace-ink', op),
  getTransitionSoundUrl: (slideIndex: number) =>
    ipcRenderer.invoke('slides:get-transition-sound-url', slideIndex),
  getEffectSoundUrl: (slideIndex: number, rId: string) =>
    ipcRenderer.invoke('slides:get-effect-sound-url', slideIndex, rId),
  setAdvanceTimes: (op: SetAdvanceTimesOp) => ipcRenderer.invoke('slides:set-advance-times', op),
  getAnimations: (slideIndex: number) => ipcRenderer.invoke('slides:get-animations', slideIndex),
  previewAnimations: (op: SetAnimationsOp) => ipcRenderer.invoke('slides:preview-animations', op),
  getShapeKeys: (slideIndex: number) => ipcRenderer.invoke('slides:get-shape-keys', slideIndex),
  setAnimations: (op: SetAnimationsOp) => ipcRenderer.invoke('slides:set-animations', op),
  setSlideHidden: (op: SetSlideHiddenOp) => ipcRenderer.invoke('slides:set-hidden', op),
  setSlidesHidden: (op: SetSlidesHiddenOp) => ipcRenderer.invoke('slides:set-slides-hidden', op),
  getSections: () => ipcRenderer.invoke('slides:get-sections'),
  setSections: (sections: SectionInfo[]) => ipcRenderer.invoke('slides:set-sections', sections),
  addSection: (op: AddSectionOp) => ipcRenderer.invoke('slides:add-section', op),
  renameSection: (op: RenameSectionOp) => ipcRenderer.invoke('slides:rename-section', op),
  removeSection: (op: RemoveSectionOp) => ipcRenderer.invoke('slides:remove-section', op),
  removeSectionSlides: (op: RemoveSectionSlidesOp) =>
    ipcRenderer.invoke('slides:remove-section-slides', op),
  moveSection: (op: MoveSectionOp) => ipcRenderer.invoke('slides:move-section', op),
  moveSlide: (op: MoveSlideOp) => ipcRenderer.invoke('slides:move-slide', op),
  moveSlides: (op: MoveSlidesOp) => ipcRenderer.invoke('slides:move-slides', op),
  getNotes: (slideIndex: number) => ipcRenderer.invoke('slides:get-notes', slideIndex),
  setNotes: (op) => ipcRenderer.invoke('slides:set-notes', op),
  getComments: (slideIndex: number) => ipcRenderer.invoke('slides:get-comments', slideIndex),
  getAllComments: () => ipcRenderer.invoke('slides:get-all-comments'),
  addComment: (op) => ipcRenderer.invoke('slides:add-comment', op),
  deleteComment: (op) => ipcRenderer.invoke('slides:delete-comment', op),
  resolveComment: (op) => ipcRenderer.invoke('slides:resolve-comment', op),
  accessibilityFacts: () => ipcRenderer.invoke('slides:accessibility-facts'),
  comparePick: () => ipcRenderer.invoke('slides:compare-pick'),
  compareBytes: (bytes, name) => ipcRenderer.invoke('slides:compare-bytes', bytes, name),
  compareRead: () => ipcRenderer.invoke('slides:compare-read'),
  compareSlide: (index) => ipcRenderer.invoke('slides:compare-slide', index),
  compareTake: (op) => ipcRenderer.invoke('slides:compare-take', op),
  compareEnd: () => ipcRenderer.invoke('slides:compare-end'),
  addTitle: (op) => ipcRenderer.invoke('slides:add-title', op),
  nativeClipboard: (op: NativeClipboardOp) => ipcRenderer.invoke('slides:native-clipboard', op),
  beginHistoryBatch: () => ipcRenderer.invoke('slides:history-batch-begin'),
  endHistoryBatch: () => ipcRenderer.invoke('slides:history-batch-end'),
  applyEditScript: (op: ApplyEditScriptOp) => ipcRenderer.invoke('slides:apply-edit-script', op),
  applyTxn: (op: ApplyTxnOp) => ipcRenderer.invoke('slides:apply-txn', op),
  aiSnapshotRestore: (id: number) => ipcRenderer.invoke('slides:ai-snapshot-restore', id),
  aiSnapshotAlive: (ids: number[]) => ipcRenderer.invoke('slides:ai-snapshot-alive', ids),
  undo: () => ipcRenderer.invoke('slides:undo'),
  redo: () => ipcRenderer.invoke('slides:redo'),
  noteView: (view: Parameters<SlidesApi['noteView']>[0]) =>
    ipcRenderer.send('slides:note-view', view),
  historyView: () => ipcRenderer.invoke('slides:history-view'),
  pickExportDir: () => ipcRenderer.invoke('slides:pick-export-dir'),
  exportImages: (op: ExportImagesOp) => ipcRenderer.invoke('slides:export-images', op),
  pickExportPdfPath: (defaultName: string) =>
    ipcRenderer.invoke('slides:pick-export-pdf-path', defaultName),
  savePicture: (op: SavePictureOp) => ipcRenderer.invoke('slides:save-picture', op),
  exportPdf: (op: ExportPdfOp) => ipcRenderer.invoke('slides:export-pdf', op),
  printSlides: (op: PrintSlidesOp) => ipcRenderer.invoke('slides:print', op),
  printLayout: createPrintLayoutBridge<PrintSlidesOp>(ipcRenderer, 'slides'),
  save: (auto?: boolean) => ipcRenderer.invoke('slides:save', auto === true),
  saveAs: (defaultName: string) => ipcRenderer.invoke('slides:save-as', defaultName),
  saveIntoProject: () => ipcRenderer.invoke('slides:save-into-project'),
  onCloseSaveRequest: (handler: () => void) => {
    const listener = () => handler()
    ipcRenderer.on('slides:close-save-request', listener)
    return () => ipcRenderer.removeListener('slides:close-save-request', listener)
  },
  onHistoryChanged: (handler: (state: { canUndo: boolean; canRedo: boolean }) => void) => {
    const listener = (_e: IpcRendererEvent, state: { canUndo: boolean; canRedo: boolean }) =>
      handler(state)
    ipcRenderer.on('slides:history-changed', listener)
    return () => ipcRenderer.removeListener('slides:history-changed', listener)
  },
  onDeckChanged: (handler: (state: DeckChange) => void) => {
    const listener = (_e: IpcRendererEvent, state: DeckChange) => handler(state)
    ipcRenderer.on('slides:deck-changed', listener)
    return () => ipcRenderer.removeListener('slides:deck-changed', listener)
  },
  reportCloseSaveResult: (ok: boolean) => ipcRenderer.send('slides:close-save-result', ok === true),
  setAutoSavePref: (on: boolean) => ipcRenderer.send('slides:autosave-pref', on === true),
  isDirty: (contentOnly?: boolean) => ipcRenderer.invoke('slides:is-dirty', contentOnly === true),
  passwordStatus: () => ipcRenderer.invoke('slides:password-status'),
  requestPassword: (value: string | null) => ipcRenderer.invoke('slides:request-password', value),
  getRecentFiles: () => ipcRenderer.invoke('slides:recent'),
  onMenuCommand: (handler: (command: MenuCommand) => void) => {
    const listener = (_e: IpcRendererEvent, cmd: MenuCommand) => handler(cmd)
    ipcRenderer.on('slides:menu', listener)
    return () => ipcRenderer.removeListener('slides:menu', listener)
  },
  onOpened: (handler: (result: OpenResult) => void) => {
    const listener = (_e: IpcRendererEvent, result: OpenResult) => handler(result)
    ipcRenderer.on('slides:opened', listener)
    return () => ipcRenderer.removeListener('slides:opened', listener)
  },
  onRenamed: (handler: (newPath: string) => void) => {
    const listener = (_e: IpcRendererEvent, newPath: string) => handler(newPath)
    ipcRenderer.on('slides:renamed', listener)
    return () => ipcRenderer.removeListener('slides:renamed', listener)
  },
  getAiSettings: () => ipcRenderer.invoke('ai:get-settings'),
  setAiSettings: (settings: AiSettings) => ipcRenderer.invoke('ai:set-settings', settings),
  onAiSettingsChanged: (handler: () => void) => {
    const listener = () => handler()
    ipcRenderer.on('ai:settings-changed', listener)
    return () => ipcRenderer.removeListener('ai:settings-changed', listener)
  },
  openAiModelSettings: () => ipcRenderer.invoke('ai:open-model-settings'),
  aiStream: (request: AiStreamRequest) => ipcRenderer.invoke('ai:stream', request),
  aiStreamCancel: (requestId: string) => ipcRenderer.invoke('ai:stream-cancel', requestId),
  aiSubscription: subscriptionApi,
  aiToolCapabilities: () => ipcRenderer.invoke('slides:ai-tool-capabilities'),
  aiLogRunFailure: (entry: AiRunFailure) => ipcRenderer.invoke('ai:log-run-failure', entry),
  webSearch: (query: string, maxResults?: number, callId?: string) =>
    callId !== undefined
      ? ipcRenderer.invoke('ai:web-search', query, maxResults, callId)
      : ipcRenderer.invoke('ai:web-search', query, maxResults),
  readUrl: (url: string, offset?: number, callId?: string) =>
    callId !== undefined
      ? ipcRenderer.invoke('ai:read-url', url, offset, callId)
      : ipcRenderer.invoke('ai:read-url', url, offset),
  cancelToolCall: (callId: string) => ipcRenderer.invoke('ai:tool-cancel', callId),
  imageSearch: (query: string, maxResults?: number) =>
    ipcRenderer.invoke('ai:image-search', query, maxResults),
  insertImageUrl: (op: {
    slideIndex: number
    url?: string
    /** raw base64 of a user attachment (attachment:// reference) — no network fetch */
    base64?: string
    ext?: string
    xPx: number
    yPx: number
    wPx: number
    hPx: number
    fitWidthPx: number
  }) => ipcRenderer.invoke('ai:insert-image-url', op),
  replacePictureUrl: (op: {
    slideIndex: number
    sourceId: string
    url?: string
    /** raw base64 of a user attachment (attachment:// reference) — no network fetch */
    base64?: string
    ext?: string
    keepSrcRect?: boolean
  }) => ipcRenderer.invoke('ai:replace-picture-url', op),
  generateImage: (op: {
    prompt: string
    model?: string
    referenceImageUrls?: string[]
    aspectRatio?: string
    imageSize?: string
    transparentBackground?: boolean
  }) => ipcRenderer.invoke('ai:generate-image', op),
  analyzeMedia: (op: { mediaUrls: string[]; requirements: string }) =>
    ipcRenderer.invoke('ai:analyze-media', op),
  onAiStream: (handler: (chunk: AiStreamChunk) => void) => {
    const listener = (_e: IpcRendererEvent, chunk: AiStreamChunk) => handler(chunk)
    ipcRenderer.on('ai:stream-chunk', listener)
    return () => ipcRenderer.removeListener('ai:stream-chunk', listener)
  },
  saveStyleSidecar: (data: { topic: string; styleSkill: string; createdAt: string }) =>
    ipcRenderer.invoke('ai:save-sidecar', data),
  saveStyleTemplate: (
    name: string,
    data: { topic: string; styleSkill: string; createdAt: string; layout?: unknown },
  ) => ipcRenderer.invoke('ai:save-style-template', name, data),
  listStyleTemplates: () => ipcRenderer.invoke('ai:list-style-templates'),
  loadStyleTemplate: (name: string) => ipcRenderer.invoke('ai:load-style-template', name),
  getTemplateSelection: () => ipcRenderer.invoke('slides:ai-template-selection-get'),
  getAiDefaultFonts: (lang: string) => ipcRenderer.invoke('slides:ai-default-fonts', lang),
  openFontSettings: () => ipcRenderer.invoke('slides:open-font-settings'),
  setTemplateSelection: (selection: TemplateSelectionInput | null) =>
    ipcRenderer.invoke('slides:ai-template-selection-set', selection),
  presenterStart: () => ipcRenderer.invoke('slides:presenter-start'),
  presenterSync: (state: ShowSyncState) => ipcRenderer.send('slides:presenter-sync', state),
  presenterInk: (ev: ShowInkEvent) => ipcRenderer.send('slides:presenter-ink', ev),
  presenterSwap: () => ipcRenderer.invoke('slides:presenter-swap'),
  presenterEnd: () => ipcRenderer.invoke('slides:presenter-end'),
  audienceReady: () => ipcRenderer.invoke('slides:audience-ready'),
  audienceNav: (action: AudienceNavAction) => ipcRenderer.send('slides:audience-nav', action),
  onShowSync: (handler: (state: ShowSyncState) => void) => {
    const listener = (_e: IpcRendererEvent, state: ShowSyncState) => handler(state)
    ipcRenderer.on('slides:show-sync', listener)
    return () => ipcRenderer.removeListener('slides:show-sync', listener)
  },
  onShowInk: (handler: (ev: ShowInkEvent) => void) => {
    const listener = (_e: IpcRendererEvent, ev: ShowInkEvent) => handler(ev)
    ipcRenderer.on('slides:show-ink', listener)
    return () => ipcRenderer.removeListener('slides:show-ink', listener)
  },
  onAudienceNav: (handler: (action: AudienceNavAction) => void) => {
    const listener = (_e: IpcRendererEvent, action: AudienceNavAction) => handler(action)
    ipcRenderer.on('slides:audience-nav', listener)
    return () => ipcRenderer.removeListener('slides:audience-nav', listener)
  },
  onPresenterAudienceChanged: (handler: (hasAudience: boolean) => void) => {
    const listener = (_e: IpcRendererEvent, hasAudience: boolean) => handler(hasAudience)
    ipcRenderer.on('slides:presenter-audience-changed', listener)
    return () => ipcRenderer.removeListener('slides:presenter-audience-changed', listener)
  },
  // ── Generate hand-off (spec 8.5): take the request left for this tab; report a run that started with it ──
  takeGenerateHandoff: () => ipcRenderer.invoke('slides:handoff-take'),
  reportGenerateRunStarted: (attachedPaths: string[]) =>
    ipcRenderer.invoke('slides:handoff-run-started', attachedPaths),
  // the open deck as edited, for a skill's template (spec 5.6)
  templateBytes: (most) => ipcRenderer.invoke('slides:template-bytes', most),
  restoreTimelineBytes: (bytes: Uint8Array) =>
    ipcRenderer.invoke('slides:timeline-restore-bytes', bytes),
}

contextBridge.exposeInMainWorld('slidesApi', api)
// Google Drive for this editor's AI: search and read only (decision 0033)
contextBridge.exposeInMainWorld('aiOfficeDriveAi', driveAiBridge())
contextBridge.exposeInMainWorld('aiOfficeOutbound', outboundBridge())
contextBridge.exposeInMainWorld(ACP_TOOL_BRIDGE_KEY, acpToolBridge())
// the person's MCP servers for this editor's AI: list and call approved tools (the shell checks each)
contextBridge.exposeInMainWorld('aiOfficeMcpTools', mcpToolsBridge())
// the person's skills: the AI panel's `/` list and skill reads, skill cards (shell main checks each)
contextBridge.exposeInMainWorld(USER_SKILLS_BRIDGE_KEY, userSkillsBridge())
// The shell's document picker, for this editor's AI attach button
contextBridge.exposeInMainWorld(DOC_ATTACH_BRIDGE_KEY, docAttachBridge())
contextBridge.exposeInMainWorld(CONNECTOR_ATTACH_BRIDGE_KEY, connectorAttachBridge())

// Chat attachment bridge: method names/signatures match the window.desktop attachment subset in docs, so the renderer's files-skill is copied over wholesale
const filesApi: DesktopFilesApi = {
  pickAttachments: () => ipcRenderer.invoke('slides:files-pick'),
  addAttachmentPaths: (paths: string[]) => ipcRenderer.invoke('slides:files-add', paths),
  addPastedImage: (data: ArrayBuffer, ext: string) =>
    ipcRenderer.invoke('slides:files-add-pasted-image', data, ext),
  readAttachment: (path: string, offset: number, maxChars: number) =>
    ipcRenderer.invoke('slides:files-read', path, offset, maxChars),
  readAttachmentImage: (path: string) => ipcRenderer.invoke('slides:files-read-image', path),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
}

contextBridge.exposeInMainWorld('desktop', filesApi)

const projectApi: ProjectApi = {
  resolveChat: (args) => ipcRenderer.invoke('project:resolveChat', args),
  appendChat: (args) => ipcRenderer.invoke('project:appendChat', args),
  loadChat: (args) => ipcRenderer.invoke('project:loadChat', args),
  rebindChat: (args) => ipcRenderer.invoke('project:rebindChat', args),
}
contextBridge.exposeInMainWorld('projectApi', projectApi)
// project folders (decision 0088): main identifies this window, the bridge forwards ids only
contextBridge.exposeInMainWorld(PROJECT_FOLDER_BRIDGE_KEY, projectFolderBridge(ipcRenderer))

// The shell's split panes: which pane this view is, and focus requests for it
contextBridge.exposeInMainWorld('aiOfficeSplit', splitPaneBridge(ipcRenderer))
// Settings' AI switch: the screen only reads it and hears changes (hides its AI parts)
const appChoice = appChoiceBridge()
// Solar Free: where it stands and the person's own Upstage key, for the model chip and the AI pane
contextBridge.exposeInMainWorld(FREE_SOLAR_BRIDGE_KEY, freeSolarBridge())
contextBridge.exposeInMainWorld(DICTATION_BRIDGE_KEY, dictationBridge())
contextBridge.exposeInMainWorld(APP_CHOICE_BRIDGE_KEY, {
  get: appChoice.get,
  onChange: appChoice.onChange,
})
contextBridge.exposeInMainWorld(VERSION_TIMELINE_BRIDGE_KEY, versionTimelineBridge())
contextBridge.exposeInMainWorld('aiOfficeGenerateEditor', generateEditorBridge())

// open documents dragged from the OS onto this tab as a new shell tab
installDropOpenBridge()
