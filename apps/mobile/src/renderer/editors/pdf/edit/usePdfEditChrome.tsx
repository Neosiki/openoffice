// The edit frame on top of the PDF viewer (spec 3.3, design system 5.6): the edit
// bar [Pen][Highlighter][Text box][Sign] (the shell adds the round [AI] at its right
// end only when AI is on), undo/redo in the app bar, the frame's More-sheet entries,
// the Save As sheet, and the seven feature slots joined in.
import { iconPx } from '../../../ds'
import './pdfEdit.css'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { IconProps } from '../../../components/icons/svgIcon'
import type { MobileStringKey } from '../../../i18n/strings'
import type { EditorQuickActionItem } from '../../../shell/EditorShell'
import { pdfPageGeom, type PdfWorkspaceChrome, type PdfWorkspaceContext } from '../view'
import type { PdfSelectionOptions } from '../view/PdfTextSelection'
import { hiddenAnnotIdsByPage } from '../../../../../../pdf/src/renderer/hidden-annots'
import type { PdfEditSession } from './editSession'
import {
  PDF_FEATURE_ORDER,
  PDF_FEATURES,
  usePdfFeatureChromes,
  type PdfFeatureSet,
} from './features'
import {
  IconPdfHighlighter,
  IconPdfLink,
  IconPdfPages,
  IconPdfPen,
  IconPdfRedact,
  IconPdfSign,
  IconPdfTextBox,
} from './icons'
import { PdfSaveAsSheet } from './PdfSaveAsSheet'
import { PdfSignedSaveSheet } from './PdfSignedSaveSheet'
import {
  PDF_MORE_FEATURES,
  PDF_TOOL_FEATURES,
  type PdfAnnotationChoice,
  type PdfFeatureContext,
  type PdfFeatureId,
  type PdfMoreFeatureId,
  type PdfSignedWriteChoice,
  type PdfToolId,
} from './types'

interface FrameEntry {
  readonly label: MobileStringKey
  readonly Icon: (props: IconProps) => ReactNode
}

/** The bar, in order (design system 5.6: these four and [AI] only). */
const TOOLS: readonly PdfToolId[] = ['pen', 'highlighter', 'textbox', 'sign']

const TOOL_ENTRIES: Readonly<Record<PdfToolId, FrameEntry>> = {
  pen: { label: 'pdfEditPen', Icon: IconPdfPen },
  highlighter: { label: 'pdfEditHighlighter', Icon: IconPdfHighlighter },
  textbox: { label: 'pdfEditTextBox', Icon: IconPdfTextBox },
  sign: { label: 'pdfEditSign', Icon: IconPdfSign },
}

const MORE_ENTRIES: Readonly<Record<PdfMoreFeatureId, FrameEntry>> = {
  pages: { label: 'pdfEditPages', Icon: IconPdfPages },
  link: { label: 'pdfEditLink', Icon: IconPdfLink },
  redact: { label: 'pdfRedactTitle', Icon: IconPdfRedact },
}

type ChoiceResolver = (choice: PdfAnnotationChoice | null) => void
type SignedWriteResolver = (choice: PdfSignedWriteChoice | null) => void

/**
 * The `useExtension` hook of the viewer Workspace (view/startPdfDocument.tsx) for one
 * edit session. Same function for every document model of that session.
 */
export function createPdfEditExtension(
  session: PdfEditSession,
  features: PdfFeatureSet = PDF_FEATURES,
): (ctx: PdfWorkspaceContext) => PdfWorkspaceChrome {
  return function usePdfEditExtension(ctx: PdfWorkspaceContext): PdfWorkspaceChrome {
    const { model, mode, canEdit, lang, t, viewer } = ctx
    const edits = useSyncExternalStore(session.store.subscribe, session.store.getSnapshot)
    const editing = mode === 'edit' && canEdit
    const [activeTool, setActiveTool] = useState<PdfToolId | null>(null)
    useEffect(() => {
      if (!editing) setActiveTool(null)
    }, [editing])
    // a reloaded document (after a save) starts with the tools off; the Workspace stays
    // mounted through the reload, so this is the hook's own reset
    const [toolModel, setToolModel] = useState(model)
    if (toolModel !== model) {
      setToolModel(model)
      setActiveTool(null)
    }

    // Save As asks here while the Workspace is mounted
    const [askOpen, setAskOpen] = useState(false)
    const resolverRef = useRef<ChoiceResolver | null>(null)
    const answer = useCallback((choice: PdfAnnotationChoice | null) => {
      const resolve = resolverRef.current
      resolverRef.current = null
      setAskOpen(false)
      resolve?.(choice)
    }, [])
    useEffect(() => {
      session.setAnnotationPrompt(
        () =>
          new Promise<PdfAnnotationChoice | null>((resolve) => {
            resolverRef.current?.(null)
            resolverRef.current = resolve
            setAskOpen(true)
          }),
      )
      return () => {
        session.setAnnotationPrompt(null)
        resolverRef.current?.(null)
        resolverRef.current = null
      }
    }, [])

    // writing over a certificate-signed file asks here while the Workspace is mounted
    const [signedAsk, setSignedAsk] = useState<{ open: boolean; canCopy: boolean }>({
      open: false,
      canCopy: true,
    })
    const signedResolverRef = useRef<SignedWriteResolver | null>(null)
    const answerSigned = useCallback((choice: PdfSignedWriteChoice | null) => {
      const resolve = signedResolverRef.current
      signedResolverRef.current = null
      setSignedAsk((prev) => ({ ...prev, open: false }))
      resolve?.(choice)
    }, [])
    useEffect(() => {
      session.setSignedWritePrompt(
        ({ canCopy }) =>
          new Promise<PdfSignedWriteChoice | null>((resolve) => {
            signedResolverRef.current?.(null)
            signedResolverRef.current = resolve
            setSignedAsk({ open: true, canCopy })
          }),
      )
      return () => {
        session.setSignedWritePrompt(null)
        signedResolverRef.current?.(null)
        signedResolverRef.current = null
      }
    }, [])

    const pageGeom = useCallback(
      (pageIndex: number) => pdfPageGeom(model, pageIndex, edits.rotations.get(pageIndex) ?? 0),
      [model, edits.rotations],
    )
    const contextFor = (feature: PdfFeatureId): PdfFeatureContext => ({
      feature,
      model,
      mode,
      canEdit,
      editing,
      lang,
      t,
      viewer,
      edits,
      activeTool,
      toolActive: activeTool !== null && PDF_TOOL_FEATURES[activeTool] === feature,
      setActiveTool,
      enterEdit: ctx.enterEdit,
      pageGeom,
      services: session.services,
    })
    const chromes = usePdfFeatureChromes(features, contextFor)

    const quickActions: EditorQuickActionItem[] = editing
      ? [
          ...TOOLS.map((tool): EditorQuickActionItem => {
            const { label, Icon } = TOOL_ENTRIES[tool]
            const on = activeTool === tool
            return {
              id: `pdfTool-${tool}`,
              label: t(label),
              icon: <Icon size={iconPx('m')} />,
              // icon and short name together (spec 3.1)
              showLabel: true,
              pressed: on,
              testId: `pdf-tool-${tool}`,
              onPress: () => {
                setActiveTool(on ? null : tool)
                chromes[PDF_TOOL_FEATURES[tool]].onToolPress?.(!on)
              },
            }
          }),
          { id: 'undo', label: t('undo'), onPress: () => void session.store.undo() },
          { id: 'redo', label: t('redo'), onPress: () => void session.store.redo() },
        ]
      : []

    const moreItems: EditorQuickActionItem[] = [
      ...(canEdit
        ? PDF_MORE_FEATURES.filter(
            (id) => editing || (id === 'pages' && model.pages.length > 0),
          ).map((id): EditorQuickActionItem => {
            const { label, Icon } = MORE_ENTRIES[id]
            return {
              id: `pdfEdit-${id}`,
              label: t(label),
              icon: <Icon size={iconPx('m')} />,
              onPress: () => {
                if (id === 'pages' && session.hasPendingRedactions()) {
                  session.services.showToast({
                    message: t('pdfRedactStructureBlocked'),
                    tone: 'error',
                  })
                  return
                }
                chromes[id].onMorePress?.()
              },
            }
          })
        : []),
      ...PDF_FEATURE_ORDER.flatMap((id) => chromes[id].moreItems ?? []),
    ]

    const overlayIds = PDF_FEATURE_ORDER.filter((id) => chromes[id].renderPageOverlay)
    const annotationMode = PDF_FEATURE_ORDER.map((id) => chromes[id].annotationMode).find(
      (value) => value !== undefined,
    )
    const rotationDeltas = useMemo(
      () => (edits.rotations.size > 0 ? edits.rotations : undefined),
      [edits.rotations],
    )
    // saved annotations a pending delete, rewrite or move holds leave the page bitmaps
    // (spec S12 "who draws"); the edit layers draw what replaces them
    const hiddenAnnotIds = useMemo(() => {
      const byPage = hiddenAnnotIdsByPage({
        annotDeletes: edits.annotDeletes,
        annotMoves: edits.annotMoves,
      })
      return byPage.size > 0 ? byPage : undefined
    }, [edits.annotDeletes, edits.annotMoves])

    const hideDefaultEditToolbar = PDF_FEATURE_ORDER.some(
      (id) => chromes[id].hideDefaultEditToolbar,
    )
    const replacingFeature = PDF_FEATURE_ORDER.find((id) => chromes[id].replaceTextSelectionActions)
    const onNoTextAtHold = PDF_FEATURE_ORDER.map((id) => chromes[id].onNoTextAtHold).find(
      (fn) => fn !== undefined,
    )
    // the long-press menu (spec 3.4): a feature replacing it gets the old flat menu; else
    // editing shows one line with the rest behind [More], viewing an editable document
    // offers the actions that switch to edit, and a locked document only copies
    const selectionMenu = ((): Pick<PdfSelectionOptions, 'actions' | 'moreActions'> => {
      if (editing) {
        if (replacingFeature) {
          return { actions: chromes[replacingFeature].textSelectionActions ?? [] }
        }
        const all = PDF_FEATURE_ORDER.flatMap((id) => chromes[id].textSelectionActions ?? [])
        return {
          actions: all.filter((action) => !action.more),
          moreActions: all.filter((action) => action.more),
        }
      }
      if (!canEdit) return {}
      const viewActions = PDF_FEATURE_ORDER.flatMap(
        (id) => chromes[id].viewTextSelectionActions ?? [],
      )
      return viewActions.length > 0 ? { actions: viewActions, moreActions: [] } : {}
    })()

    return {
      quickActions,
      showDefaultEditToolbar: hideDefaultEditToolbar ? false : undefined,
      moreItems,
      stageExtras: (
        <>
          {PDF_FEATURE_ORDER.map((id) =>
            chromes[id].stageExtras ? (
              <Fragment key={id}>{chromes[id].stageExtras}</Fragment>
            ) : null,
          )}
          <PdfSaveAsSheet
            open={askOpen}
            t={t}
            onChoose={(choice) => answer(choice)}
            onCancel={() => answer(null)}
          />
          <PdfSignedSaveSheet
            open={signedAsk.open}
            canCopy={signedAsk.canCopy}
            t={t}
            onChoose={(choice) => answerSigned(choice)}
            onCancel={() => answerSigned(null)}
          />
        </>
      ),
      renderPageOverlay:
        overlayIds.length > 0
          ? (page) => (
              <>
                {overlayIds.map((id) => (
                  <Fragment key={id}>{chromes[id].renderPageOverlay!(page)}</Fragment>
                ))}
              </>
            )
          : undefined,
      rotationDeltas,
      annotationMode,
      hiddenAnnotIds,
      hideFastScrollbar: editing && (activeTool !== null || hideDefaultEditToolbar),
      textSelection: {
        modeKey: `${mode}:${activeTool ?? ''}:${hideDefaultEditToolbar ? 'custom' : ''}:${replacingFeature ?? ''}`,
        enabled:
          activeTool !== 'pen' &&
          activeTool !== 'sign' &&
          !PDF_FEATURE_ORDER.some((id) => chromes[id].blocksTextSelection),
        ...selectionMenu,
        onNoTextAtHold,
      },
    }
  }
}
