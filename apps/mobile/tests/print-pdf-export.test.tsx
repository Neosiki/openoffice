import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { EditorShell } from '../src/renderer/shell/EditorShell'
import {
  bundledFaceSpecs,
  loadFace,
  type LoadedFace,
} from '../src/renderer/editors/sheets/pdf/fonts'
import {
  assembleImagesToPdf,
  expandSharedSvgImages,
  facesForSvg,
  injectSvgFonts,
  koreanSerifNames,
  markdownToPrintHtml,
  renderHtmlToPdfBytes,
  stripMarkdownRedactionMarkup,
} from '../src/renderer/editors/shared/pdfExport'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<{ root: ReturnType<typeof createRoot>; container: HTMLElement }> = []

afterEach(() => {
  while (roots.length > 0) {
    const entry = roots.pop()
    if (!entry) continue
    act(() => {
      entry.root.unmount()
    })
    entry.container.remove()
  }
})

function mountShell(props: {
  docFormat?: 'hwp' | 'pdf' | 'epub' | 'md' | 'xlsx'
  onPrint?: () => void
  onExportPdf?: () => void
  printScope?: 'document' | 'chapter' | 'sheet'
}) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <BackStackProvider>
          <EditorShell
            docTitle="sample.hwp"
            docFormat={props.docFormat ?? 'hwp'}
            saveState="saved"
            mode="view"
            canEdit={true}
            aiEnabled={false}
            quickActions={[]}
            aiPanelContent={null}
            onBack={() => {}}
            onEnterEdit={() => {}}
            onDone={() => {}}
            onExitEdit={() => {}}
            onSave={() => {}}
            onShare={() => {}}
            onPrint={props.onPrint}
            onExportPdf={props.onExportPdf}
            printScope={props.printScope}
            onFitToWidth={() => {}}
            onOpenBackups={() => {}}
          >
            <div>doc</div>
          </EditorShell>
        </BackStackProvider>
      </MobileLocaleProvider>,
    )
  })
  return { container, root }
}

function openMore(container: HTMLElement) {
  const btn = container.querySelector<HTMLButtonElement>('[data-testid="editor-more-btn"]')
  expect(btn).toBeTruthy()
  act(() => {
    btn?.click()
  })
}

// Valid 1x1 PNG bytes.
const TINY_PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

const REPO = resolve(__dirname, '../../..')
const FONT_FILES: Record<string, string> = {
  calibri: 'packages/ui/src/fonts/Carlito-Regular.ttf',
  'calibri-bold': 'packages/ui/src/fonts/Carlito-Bold.ttf',
  arial: 'apps/docs/src/renderer/fonts/LiberationSans-Regular.ttf',
  'arial-bold': 'apps/docs/src/renderer/fonts/LiberationSans-Bold.ttf',
  korean: 'apps/mobile/src/renderer/assets/fonts/GenOfficeSansKR-Regular-subset.woff2',
  courier: 'apps/docs/src/renderer/fonts/LiberationMono-Regular.ttf',
  'courier-bold': 'apps/docs/src/renderer/fonts/LiberationMono-Bold.ttf',
}

function bundledFaces(): LoadedFace[] {
  return bundledFaceSpecs({
    calibri: 'calibri.ttf',
    calibriBold: 'calibri-bold.ttf',
    arial: 'arial.ttf',
    arialBold: 'arial-bold.ttf',
    korean: 'korean.woff2',
    courier: 'courier.ttf',
    courierBold: 'courier-bold.ttf',
  }).map((spec) =>
    loadFace(spec, new Uint8Array(readFileSync(resolve(REPO, FONT_FILES[spec.id] as string)))),
  )
}

/** The drawing operators of a PDF's first page. */
async function firstPageOperators(bytes: Uint8Array): Promise<string> {
  const pdf = await PDFDocument.load(bytes)
  const contents = pdf.getPage(0).node.Contents()
  const streams = contents instanceof PDFArray ? contents.asArray() : [contents]
  return streams
    .map((entry) => pdf.context.lookup(entry as never))
    .map((stream) =>
      new TextDecoder('latin1').decode(decodePDFRawStream(stream as PDFRawStream).decode()),
    )
    .join('\n')
}

// Font lists as the Hangul engine writes them, shortened. The gothic one ends with a serif name.
const SERIF_LIST =
  "'휴먼명조','Haansoft Batang','Batang','바탕','Noto Serif KR','HCR Batang','함초롬바탕',serif"
const GOTHIC_LIST =
  "'함초롬돋움','Malgun Gothic','맑은 고딕','HCR Dotum','HCR Batang','함초롬바탕',sans-serif"
const svgText = (...lists: string[]) =>
  `<svg>${lists.map((list) => `<text font-family="${list.replaceAll("'", '&apos;')}">가</text>`).join('')}</svg>`

describe('mobile unified print and PDF export', () => {
  it('renders Print and Export as PDF in the More sheet and invokes handlers', () => {
    const onPrint = vi.fn()
    const onExportPdf = vi.fn()
    const { container } = mountShell({ docFormat: 'hwp', onPrint, onExportPdf })

    openMore(container)
    const exportPdfBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="editor-export-pdf-btn"]',
    )
    const printBtn = container.querySelector<HTMLButtonElement>('[data-testid="editor-print-btn"]')
    expect(exportPdfBtn?.textContent).toContain('PDF로 내보내기')
    expect(printBtn?.textContent).toContain('인쇄')

    act(() => {
      exportPdfBtn?.click()
    })
    expect(onExportPdf).toHaveBeenCalledTimes(1)

    openMore(container)
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="editor-print-btn"]')?.click()
    })
    expect(onPrint).toHaveBeenCalledTimes(1)
  })

  it('uses chapter-scoped labels for EPUB and hides Export as PDF for PDF documents', () => {
    const epub = mountShell({
      docFormat: 'epub',
      onPrint: () => {},
      onExportPdf: () => {},
      printScope: 'chapter',
    })
    openMore(epub.container)
    expect(epub.container.querySelector('[data-testid="editor-print-btn"]')?.textContent).toContain(
      '현재 장 인쇄',
    )
    expect(
      epub.container.querySelector('[data-testid="editor-export-pdf-btn"]')?.textContent,
    ).toContain('현재 장 PDF로 내보내기')

    act(() => {
      epub.root.render(
        <MobileLocaleProvider lang="ko">
          <BackStackProvider>
            <EditorShell
              docTitle="sample.pdf"
              docFormat="pdf"
              saveState="saved"
              mode="view"
              canEdit={true}
              aiEnabled={false}
              quickActions={[]}
              aiPanelContent={null}
              onBack={() => {}}
              onEnterEdit={() => {}}
              onDone={() => {}}
              onExitEdit={() => {}}
              onSave={() => {}}
              onShare={() => {}}
              onPrint={() => {}}
              onExportPdf={undefined}
              onFitToWidth={() => {}}
              onOpenBackups={() => {}}
            >
              <div>doc</div>
            </EditorShell>
          </BackStackProvider>
        </MobileLocaleProvider>,
      )
    })
    expect(epub.container.querySelector('[data-testid="editor-print-btn"]')).toBeTruthy()
    expect(epub.container.querySelector('[data-testid="editor-export-pdf-btn"]')).toBeNull()
  })

  it('uses sheet-scoped labels for spreadsheets', () => {
    const sheet = mountShell({
      docFormat: 'xlsx',
      onPrint: () => {},
      onExportPdf: () => {},
      printScope: 'sheet',
    })
    openMore(sheet.container)
    expect(
      sheet.container.querySelector('[data-testid="editor-print-btn"]')?.textContent,
    ).toContain('현재 시트 인쇄')
    expect(
      sheet.container.querySelector('[data-testid="editor-export-pdf-btn"]')?.textContent,
    ).toContain('현재 시트 PDF로 내보내기')
  })

  it('renders inline formatting and mixed Latin/Hangul code blocks with zero missing glyphs', async () => {
    const faces = bundledFaces()
    const md = [
      '# 회의록 Summary',
      '',
      'Start **굵은 글씨** and `code 안녕` end.',
      '',
      '```ts',
      'const greeting = "안녕하세요"',
      '```',
    ].join('\n')
    const html = markdownToPrintHtml(md, 'notes.md')
    const result = await renderHtmlToPdfBytes(html, { title: 'notes.md', faces })
    expect(result.missingGlyphs).toBe(0)
    expect(result.pageCount).toBe(1)
    expect(new TextDecoder().decode(result.bytes.subarray(0, 5))).toBe('%PDF-')
    const parsed = await PDFDocument.load(result.bytes)
    expect(parsed.getPageCount()).toBe(1)
  })

  it('thickens bold text in the Korean face, which has no bold, and only that', async () => {
    const operators = async (md: string) => {
      const { bytes } = await renderHtmlToPdfBytes(markdownToPrintHtml(md), {
        faces: bundledFaces(),
      })
      return firstPageOperators(bytes)
    }
    expect(await operators('보통 글자만 있는 줄')).not.toMatch(/\bTr\b/)
    // Liberation Mono brings a bold of its own.
    expect(await operators('**`code`**')).not.toMatch(/\bTr\b/)

    const mixed = await operators('앞 **굵은 글씨** 뒤')
    // Filled and outlined, by a thirtieth of the size, and back to plain after the bold words.
    const bold =
      /q\n0\.08 0\.08 0\.08 RG\n([\d.]+) w\n2 Tr\nq\nBT\n[^]*?\/\S+ ([\d.]+) Tf\n[^]*?ET\nQ\nQ/g
    const found = [...mixed.matchAll(bold)]
    expect(found).toHaveLength(1)
    expect(Number(found[0]![1])).toBeCloseTo(Number(found[0]![2]) / 30)
    expect(mixed.match(/\bTj\b/g)).toHaveLength(3)
    expect(await operators('# 제목')).toMatch(/\b2 Tr\b/)
  })

  it('gives the serif text of a Hangul page the serif face, and gothic text the gothic one', async () => {
    const faces = bundledFaces()
    const serif = { ...faces[0]!, spec: { ...faces[0]!.spec, id: 'korean-serif' } }
    const loadSerif = vi.fn(async () => serif)
    const named = async (svg: string) =>
      Object.fromEntries(
        (await facesForSvg(svg, faces, loadSerif)).map(({ spec }) => [spec.id, spec.families]),
      )

    const gothicOnly = await named(svgText(GOTHIC_LIST))
    expect(Object.keys(gothicOnly)).toEqual(['korean'])
    expect(loadSerif).not.toHaveBeenCalled()
    // Two rules for one name: the page would get whichever comes last.
    expect(gothicOnly.korean).not.toContain('batang')
    expect(gothicOnly.korean).toContain('malgun gothic')

    expect(await named(svgText(SERIF_LIST))).toEqual({ 'korean-serif': ['batang'] })
    const both = await named(svgText(SERIF_LIST, GOTHIC_LIST))
    expect(Object.keys(both)).toEqual(['korean', 'korean-serif'])
  })

  it('names the serif face once for each font list that asks for it', () => {
    const gothic = ['malgun gothic']
    expect(koreanSerifNames(svgText('나눔명조', '함초롬바탕, serif'), gothic)).toEqual([
      '나눔명조',
      '함초롬바탕',
    ])
    expect(koreanSerifNames('<text style="font-family: Batang; x: 1">가</text>', gothic)).toEqual([
      'batang',
    ])
    expect(koreanSerifNames(svgText('Arial, sans-serif'), gothic)).toEqual([])
  })

  it('strips AI redaction span markup from Markdown print HTML while keeping original text', () => {
    const md =
      '# Meeting\nContact <span class="redact-span" data-redaction="" data-label="phone">010-1234-5678</span> today.'
    expect(stripMarkdownRedactionMarkup(md)).toBe('# Meeting\nContact 010-1234-5678 today.')
    const html = markdownToPrintHtml(md, 'notes.md')
    expect(html).toContain('010-1234-5678')
    expect(html).not.toContain('redact-span')
    expect(html).not.toContain('data-redaction')
    expect(html).toContain('<h1>Meeting</h1>')
  })

  it('expands shared HWP SVG image refs and injects inline font CSS', () => {
    const svg = '<svg width="100" height="100"><image href="ieum-image:0"/></svg>'
    const expanded = expandSharedSvgImages(svg, ['data:image/png;base64,AAAA'])
    expect(expanded).toContain('href="data:image/png;base64,AAAA"')
    const withFonts = injectSvgFonts(expanded, '@font-face{font-family:"Test";}')
    expect(withFonts).toContain('<defs><style type="text/css"><![CDATA[@font-face')
  })

  it('assembles raster page images into a valid multi-page PDF', async () => {
    const pdfBytes = await assembleImagesToPdf([
      { bytes: TINY_PNG, mime: 'image/png', widthPt: 595, heightPt: 842 },
      { bytes: TINY_PNG, mime: 'image/png', widthPt: 792, heightPt: 446 },
    ])
    expect(new TextDecoder().decode(pdfBytes.subarray(0, 5))).toBe('%PDF-')
    const parsed = await PDFDocument.load(pdfBytes)
    expect(parsed.getPageCount()).toBe(2)
    expect(Math.round(parsed.getPage(1).getWidth())).toBe(792)
  })
})
