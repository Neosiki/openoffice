// @vitest-environment jsdom
/**
 * The personal information masking card and its review screen.
 *
 * The brief for this screen is spec R10: the page-picture rectangle becomes a
 * PDF rectangle under every turn, the table never shows an original value until
 * the person asks for that one row, the three pick-all buttons change exactly
 * the rows they name, only files with a kept row are run, and nothing on this
 * path reaches `api.run` (the tool has its own `piiRun`).
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  PdfToolsWindow,
  piiReasonText,
  piiRectToPage,
} from '../src/renderer/src/pdf-tools/PdfToolsWindow'
import { pdfToolsText } from '../src/renderer/src/i18n/strings-pdf-tools'
import type {
  PdfPiiRunFileOutcome,
  PdfPiiState,
  PdfToolsWindowApi,
} from '../src/shared/pdf-tools-api'

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeAll(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(async () => {
  if (root) await act(async () => root?.unmount())
  container?.remove()
  root = null
  container = null
  vi.restoreAllMocks()
})

const t = (key: Parameters<typeof pdfToolsText>[1], params?: Record<string, string | number>) =>
  pdfToolsText('en', key, params)

/** Two files; `c1` and `c4` are the same value in different files, `c2` needs a look. */
function sampleState(): PdfPiiState {
  return {
    sessionId: 's1',
    settings: { kinds: [], strict: false, names: [], classNo: false },
    files: [
      {
        fileId: 'f1',
        inputId: 'in-1',
        name: 'Class.pdf',
        pageCount: 3,
        status: 'found',
        noTextPages: [2],
        candidates: [
          {
            id: 'c1',
            fileId: 'f1',
            kind: 'rrn',
            page: 1,
            shown: '900101-1******',
            context: '',
            weak: false,
            occurrences: 2,
            group: 'g1',
            picked: true,
          },
          {
            id: 'c2',
            fileId: 'f1',
            kind: 'name',
            page: 2,
            shown: '김○○',
            context: '',
            weak: true,
            occurrences: 1,
            group: 'g2',
            picked: true,
          },
          {
            id: 'c3',
            fileId: 'f1',
            kind: 'phone',
            page: 3,
            shown: '010-****-1234',
            context: '',
            weak: false,
            occurrences: 1,
            group: 'g3',
            picked: false,
          },
        ],
      },
      {
        fileId: 'f2',
        inputId: 'in-2',
        name: 'Class2.pdf',
        pageCount: 2,
        status: 'found',
        noTextPages: [],
        candidates: [
          {
            id: 'c4',
            fileId: 'f2',
            kind: 'rrn',
            page: 1,
            shown: '900101-1******',
            context: '',
            weak: false,
            occurrences: 1,
            group: 'g1',
            picked: true,
          },
        ],
      },
    ],
  }
}

function makeMockApi(over: Partial<PdfToolsWindowApi> = {}): PdfToolsWindowApi {
  const base = {
    getInit: vi.fn().mockResolvedValue({ lang: 'en', theme: 'light' }),
    onThemeChanged: vi.fn().mockReturnValue(() => {}),
    pickInputs: vi.fn().mockResolvedValue({
      inputs: [{ id: 'in-1', kind: 'pdf', name: 'Class.pdf', pages: 3, size: 120_000 }],
      rejected: [],
    }),
    dropInputs: vi.fn().mockResolvedValue({ inputs: [], rejected: [] }),
    releaseInputs: vi.fn().mockResolvedValue(undefined),
    unlockInput: vi.fn().mockResolvedValue({ ok: true, pages: 3 }),
    promoteResult: vi.fn().mockResolvedValue({ ok: false, error: 'failed' }),
    promoteInput: vi.fn().mockResolvedValue({ ok: false, error: 'failed' }),
    auditSpace: vi.fn().mockResolvedValue({ ok: false, error: 'failed' }),
    ocrAvailable: vi.fn().mockResolvedValue({ available: false, platform: 'test' }),
    renderThumbs: vi.fn().mockResolvedValue({ ok: false, error: 'failed' }),
    cancelThumbs: vi.fn().mockResolvedValue(undefined),
    onMixStatus: vi.fn().mockReturnValue(() => {}),
    confirmSavePartial: vi.fn().mockResolvedValue({ ok: false, error: 'failed' }),
    openInEditorWithInput: vi.fn().mockResolvedValue(undefined),
    run: vi.fn().mockResolvedValue({ ok: true, outputs: [] }),
    openResult: vi.fn().mockResolvedValue(undefined),
    revealResult: vi.fn().mockResolvedValue(undefined),
    openInEditor: vi.fn().mockResolvedValue(undefined),
    openSplitInEditor: vi.fn().mockResolvedValue(undefined),
    readBookmarks: vi.fn().mockResolvedValue({ ok: true, bookmarks: [] }),
    findBlankPages: vi.fn().mockResolvedValue({ ok: true, pageCount: 0, candidates: [] }),
    piiFind: vi.fn().mockResolvedValue({ ok: true, state: sampleState() }),
    piiReveal: vi.fn().mockImplementation((ids: string[]) =>
      Promise.resolve({
        ok: true,
        values: ids.map((id) => ({ id, value: id === 'c1' ? '900101-1234567' : id })),
      }),
    ),
    piiAddRegion: vi.fn().mockResolvedValue({ ok: false, error: 'not-found' }),
    piiRun: vi.fn().mockResolvedValue({ ok: true, files: [] }),
    piiUnmask: vi.fn().mockResolvedValue({ ok: true, text: '', unknown: 0 }),
    piiSaveMapping: vi.fn().mockResolvedValue({ ok: true }),
    cancelFind: vi.fn().mockResolvedValue(undefined),
    cancelRun: vi.fn().mockResolvedValue(undefined),
    onProgress: vi.fn().mockReturnValue(() => {}),
    takeStart: vi.fn().mockResolvedValue(null),
    onStartReady: vi.fn().mockReturnValue(() => {}),
    close: vi.fn().mockResolvedValue(undefined),
    ...over,
  }
  return base as unknown as PdfToolsWindowApi
}

async function mountTools(api: PdfToolsWindowApi) {
  ;(window as unknown as { aiOfficePdfTools: PdfToolsWindowApi }).aiOfficePdfTools = api
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(createElement(PdfToolsWindow, { lang: 'en' }))
  })
  return container
}

async function click(el: Element | null) {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}

async function typeText(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const buttonWith = (el: Element, text: string) =>
  [...el.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent?.trim() === text,
  ) ?? null

const rowWith = (el: Element, text: string) =>
  [...el.querySelectorAll('tbody tr')].find((tr) => tr.textContent?.includes(text)) ?? null

const rowBox = (tr: Element | null) => tr?.querySelector<HTMLInputElement>('input[type="checkbox"]')

const rowChecked = (el: Element, text: string) => rowBox(rowWith(el, text))?.checked

const fileRow = (el: Element, name: string) =>
  [...el.querySelectorAll('.pt-pii-file-row')].find(
    (row) => row.querySelector('.pt-pii-file-name')?.textContent?.trim() === name,
  ) ?? null

const outputBoxes = (el: Element) => [
  ...el.querySelectorAll<HTMLInputElement>('.pt-pii-run input[type="checkbox"]'),
]

async function openPii(el: Element) {
  const card = [...el.querySelectorAll<HTMLButtonElement>('.pt-card')].find((button) =>
    button.textContent?.includes('Redact personal information'),
  )
  await click(card ?? null)
  return el
}

async function find(el: Element) {
  await click(buttonWith(el, 'Find'))
}

describe('piiRectToPage', () => {
  const page = { widthPt: 200, heightPt: 400 }
  const rect = { left: 0.1, top: 0.2, right: 0.3, bottom: 0.5 }

  it('maps a turned page picture to unrotated PDF points for all four turns', () => {
    // rotation 0: the picture is the page (x from the left, y from the bottom)
    expect(piiRectToPage({ ...page, rotation: 0 }, rect)).toEqual({
      x0: 20,
      y0: 200,
      x1: 60,
      y1: 320,
    })
    // rotation 90: the picture's left edge is the page's bottom edge
    expect(piiRectToPage({ ...page, rotation: 90 }, rect)).toEqual({
      x0: 80,
      y0: 20,
      x1: 200,
      y1: 60,
    })
    // rotation 180: the picture's top-left corner is the page's bottom-right
    expect(piiRectToPage({ ...page, rotation: 180 }, rect)).toEqual({
      x0: 140,
      y0: 80,
      x1: 180,
      y1: 200,
    })
    // rotation 270: the picture's left edge is the page's top edge
    expect(piiRectToPage({ ...page, rotation: 270 }, rect)).toEqual({
      x0: 200,
      y0: 140,
      x1: 320,
      y1: 180,
    })
  })

  it('agrees with corner-by-corner mapping, so a mirrored branch would show', () => {
    const corners = (turn: number, u: number, d: number): [number, number] => {
      const vx = u * page.widthPt
      const vy = (1 - d) * page.heightPt
      if (turn === 90) return [page.heightPt - vy, vx]
      if (turn === 180) return [page.widthPt - vx, page.heightPt - vy]
      if (turn === 270) return [vy, page.widthPt - vx]
      return [vx, vy]
    }
    for (const turn of [0, 90, 180, 270]) {
      const points = [corners(turn, rect.left, rect.top), corners(turn, rect.right, rect.bottom)]
      const xs = points.map(([x]) => x)
      const ys = points.map(([, y]) => y)
      expect(piiRectToPage({ ...page, rotation: turn }, rect)).toEqual({
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
      })
    }
  })

  it('normalises a drag that went backwards and keeps the rectangle on the page', () => {
    expect(
      piiRectToPage({ ...page, rotation: 0 }, { left: 0.3, top: 0.5, right: 0.1, bottom: 0.2 }),
    ).toEqual({ x0: 20, y0: 200, x1: 60, y1: 320 })

    expect(
      piiRectToPage({ ...page, rotation: 0 }, { left: -0.2, top: -0.5, right: 1.2, bottom: 1.5 }),
    ).toEqual({ x0: 0, y0: 0, x1: 200, y1: 400 })
  })
})

describe('the personal information card', () => {
  it('is one more card in the size and security group and opens its find settings', async () => {
    const el = await mountTools(makeMockApi())
    const security = [...el.querySelectorAll('section.pt-section')].find((section) =>
      section.querySelector('.pt-label')?.textContent?.includes('Size and security'),
    )
    expect(security?.textContent).toContain('Redact personal information')
    expect(security?.textContent).toContain('no AI and no network')

    await openPii(el)
    expect(el.querySelector('.pt-tool-title')?.textContent).toBe('Redact personal information')
    expect(el.textContent).toContain('What to find')
    expect(el.textContent).toContain('Resident registration number (RRN)')
    expect(el.textContent).toContain('Names to redact')
    expect(el.textContent).toContain('Only text that matches exactly is found')
    // the shared picker and the shared run button are not this screen's
    expect(el.textContent).not.toContain('Choose PDF')
    expect(buttonWith(el, 'Save as new file')).toBeNull()
  })

  it('finds, shows masked values only, and asks for one row when the person clicks', async () => {
    const api = makeMockApi()
    const el = await mountTools(api)
    await openPii(el)
    await find(el)

    expect(api.piiFind).toHaveBeenCalledWith({
      inputIds: ['in-1'],
      kinds: ['rrn', 'phone', 'email', 'card', 'account', 'bizno', 'name', 'address', 'other_id'],
      strict: false,
      names: [],
      classNo: false,
      startOver: true,
    })

    expect(el.textContent).toContain('900101-1******')
    expect(el.textContent).toContain('김○○')
    expect(el.textContent).toContain('Needs a check')
    expect(el.textContent).toContain('Page 3 is only a picture')
    expect(api.piiReveal).not.toHaveBeenCalled()

    const row = rowWith(el, '900101-1******')
    await click(buttonWith(row!, 'Show value'))
    expect(api.piiReveal).toHaveBeenCalledWith(['c1'])
    expect(rowWith(el, '900101-1234567')).not.toBeNull()

    // a second find runs on the open session rather than starting over
    await find(el)
    const second = (api.piiFind as ReturnType<typeof vi.fn>).mock.calls[1]?.[0] as Record<
      string,
      unknown
    >
    expect(second).not.toHaveProperty('startOver')
  })

  it('picks one value in every file, one file only, and every file behind a confirmation', async () => {
    const el = await mountTools(makeMockApi())
    await openPii(el)
    await find(el)

    // the search leaves every candidate ticked
    expect(rowChecked(el, '900101-1******')).toBe(true)
    expect(rowChecked(el, '김○○')).toBe(true)

    // "all of this value": c1 and c4 share a group, so both lose the tick
    await click(buttonWith(rowWith(el, '900101-1******')!, 'All of this value'))
    expect(rowChecked(el, '900101-1******')).toBe(false)
    expect(rowChecked(el, '김○○')).toBe(true)
    await click(fileRow(el, 'Class2.pdf'))
    expect(rowChecked(el, '900101-1******')).toBe(false)

    // tick that one row back; "this file only" on Class.pdf must not touch it
    await click(rowBox(rowWith(el, '900101-1******')))
    expect(rowChecked(el, '900101-1******')).toBe(true)
    await click(fileRow(el, 'Class.pdf'))
    await click(buttonWith(el, 'Untick all in this file'))
    expect(rowChecked(el, '김○○')).toBe(false)
    await click(fileRow(el, 'Class2.pdf'))
    expect(rowChecked(el, '900101-1******')).toBe(true)

    // "every file" asks first, and a refusal leaves every tick as it was
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    await click(buttonWith(el, 'Tick all in every file'))
    expect(rowChecked(el, '900101-1******')).toBe(true)
    await click(fileRow(el, 'Class.pdf'))
    expect(rowChecked(el, '김○○')).toBe(false)

    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await click(buttonWith(el, 'Tick all in every file'))
    expect(rowChecked(el, '김○○')).toBe(true)
  })

  it('runs only the files with a kept row and shows the per-file result', async () => {
    const files: PdfPiiRunFileOutcome[] = [
      {
        inputId: 'in-2',
        fileId: 'f2',
        name: 'Class2.pdf',
        status: 'ok',
        outputs: [{ id: 'out-1', name: 'Class2-지움.pdf', size: 1000 }],
        counts: { redacted: 3, residual: 0, info: 2, outlines: 3, attachments: 0 },
      },
    ]
    const api = makeMockApi({ piiRun: vi.fn().mockResolvedValue({ ok: true, files }) })
    const el = await mountTools(api)
    await openPii(el)
    await find(el)

    const makeFiles = () =>
      [...el.querySelectorAll<HTMLButtonElement>('button.pt-btn-primary')].find(
        (button) => button.textContent?.trim() === 'Create files',
      ) ?? null

    // every row unticked: nothing can be made
    await click(buttonWith(el, 'Untick all in every file'))
    expect(makeFiles()?.disabled).toBe(true)

    // both outputs unticked also disables it
    await click(fileRow(el, 'Class.pdf'))
    await click(buttonWith(el, 'Tick all in this file'))
    await click(outputBoxes(el)[0]!)
    await click(outputBoxes(el)[1]!)
    expect(makeFiles()?.disabled).toBe(true)
    await click(outputBoxes(el)[0]!)
    await click(outputBoxes(el)[1]!)

    // keep only Class2's row, so Class.pdf is left out of the run
    await click(buttonWith(el, 'Untick all in this file'))
    await click(fileRow(el, 'Class2.pdf'))
    await click(buttonWith(el, 'Tick all in this file'))
    await click(makeFiles())

    expect(api.piiRun).toHaveBeenCalledWith({
      inputIds: ['in-2'],
      picked: ['c4'],
      outputs: { pdf: true, text: true },
    })
    expect(api.run).not.toHaveBeenCalled()
    expect(el.textContent).toContain('Class2.pdf: 3 places removed')
    expect(el.textContent).toContain(
      'Also removed text left in document information (2), bookmarks (3) and attachments (0)',
    )
  })

  it('turns pseudonyms back with the mapping and counts the markers it did not know', async () => {
    const api = makeMockApi({
      piiUnmask: vi
        .fn()
        .mockResolvedValue({ ok: true, text: '이름: 홍길동 / {{모름1}}', unknown: 2 }),
    })
    const el = await mountTools(api)
    await openPii(el)
    await find(el)
    await click(buttonWith(el, 'Untick all in this file'))
    await click(
      [...el.querySelectorAll<HTMLButtonElement>('button.pt-btn-primary')].find(
        (button) => button.textContent?.trim() === 'Create files',
      )!,
    )

    const textarea = el.querySelector<HTMLTextAreaElement>('.pt-pii-unmask textarea')
    await typeText(textarea!, '이름: {{성명1}} / {{모름1}}')
    await click(el.querySelector('.pt-pii-unmask button.pt-btn'))
    expect(api.piiUnmask).toHaveBeenCalledWith('이름: {{성명1}} / {{모름1}}')
    expect(el.querySelector('.pt-pii-unmask-out')?.textContent).toContain('홍길동')
    expect(el.textContent).toContain('2 markers were not in the mapping')
  })
})

describe('piiReasonText', () => {
  const base = { inputId: 'in-1', fileId: 'f1', name: 'Class.pdf' } as const
  const line = (outcome: PdfPiiRunFileOutcome) => piiReasonText(t, outcome)

  it('says a different thing for each refusal and names the region cap', () => {
    const lines = [
      line({ ...base, status: 'failed', reason: 'form' }),
      line({ ...base, status: 'failed', reason: 'encrypted' }),
      line({ ...base, status: 'failed', reason: 'moved' }),
      line({ ...base, status: 'failed', reason: 'region-cap', done: 0, total: 520 }),
      line({ ...base, status: 'failed', reason: 'blocked', page: 4, values: ['김○○'] }),
      line({ ...base, status: 'failed', reason: 'residual' }),
      line({ ...base, status: 'failed', reason: 'missing' }),
      line({ ...base, status: 'failed', reason: 'failed' }),
    ]
    expect(new Set(lines).size).toBeGreaterThanOrEqual(7)
    for (const text of lines) expect(text.trim()).not.toBe('')
    expect(lines[3]).toContain('520')
    expect(lines[3]).toContain('500')
  })
})
