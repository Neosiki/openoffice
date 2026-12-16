import { describe, expect, it, vi } from 'vitest'
import type { AgentMessage, ToolExecution } from '@genoffice/agent-core'
import type { InfographicRequest, InfographicRow } from '@genoffice/pipelines/infographics'
import { buildParseMap, type ParseMap } from '../src/renderer/document/parse-map'
import { compileOps, type HtmlOp } from '../src/renderer/document/ops'
import { applyPatches } from '../src/renderer/document/patch'
import { buildProjection } from '../src/renderer/ai/redact'
import { createHtmlSkillCore, type HtmlDocAccess } from '../src/renderer/ai/tools'
import { infographicMarker, INFOGRAPHIC_MARKER_ATTR } from '../src/renderer/ai/infographic-guide'
import {
  briefDiagramCount,
  conversationInfographicSources,
  countMarkerAttributes,
  documentSourceText,
  findInfographicMarkers,
  pageBodyFont,
  pageLang,
} from '../src/renderer/ai/infographic-markers'
import { infographicPhrases } from '../src/renderer/ai/infographics'
import { runHtmlStaticQualityAudit } from '../src/renderer/ai/html-qc'
import type { PageWriteResult } from '../src/renderer/ai/page-writer'

// ── fixtures ────────────────────────────────────────────────────────────────

const USER = 'Sales in 2022 were 120 units and sales in 2023 were 150 units.'
const SEARCH_OUTPUT = [
  '1. Release guide',
  '   https://example.org/release',
  '   First Plan the scope, then Build the feature, then Test it before shipping.',
  '2. Unrelated page',
  '   https://example.org/other',
  '   Nothing to see here.',
].join('\n')

function row(fields: Partial<InfographicRow>): InfographicRow {
  return { label: '', text: '', value: null, unit: '', period: '', evidence: '', ...fields }
}

const SALES: InfographicRequest = {
  kind: 'bar',
  title: 'Sales by year',
  sample: false,
  rows: [
    row({ label: '2022', value: 120, unit: 'units', evidence: 'Sales in 2022 were 120 units' }),
    row({ label: '2023', value: 150, unit: 'units', evidence: 'sales in 2023 were 150 units' }),
  ],
}
const STEPS: InfographicRequest = {
  kind: 'steps',
  title: 'Release steps',
  sample: false,
  rows: [
    row({ label: 'Plan', text: 'the scope', evidence: 'Plan the scope' }),
    row({ label: 'Build', text: 'the feature', evidence: 'Build the feature' }),
    row({ label: 'Test', text: 'before shipping', evidence: 'Test it before shipping' }),
  ],
}
const WRONG_VALUE: InfographicRequest = {
  ...SALES,
  rows: [SALES.rows[0]!, { ...SALES.rows[1]!, value: 175 }],
}
const SAMPLE: InfographicRequest = {
  kind: 'bar',
  title: 'Example sales',
  sample: true,
  rows: [
    row({ label: 'North', value: 10, unit: 'units' }),
    row({ label: 'South', value: 20, unit: 'units' }),
  ],
}
const TOO_LONG: InfographicRequest = {
  ...SAMPLE,
  rows: [
    row({ label: 'word '.repeat(38).trim(), value: 1, unit: 'u' }),
    row({ label: 'Short', value: 2, unit: 'u' }),
  ],
}

const marker = (request: InfographicRequest) => infographicMarker(request)

const DOC = `<!doctype html>
<html lang="en">
<head><title>Report</title>
<style>:root { --brief-font-body: Georgia, serif; }</style>
</head>
<body>
<h1>Quarterly</h1>
<template id="keep"><p>kept as is</p></template>
<svg viewBox="0 0 10 10" class="logo"><circle cx="5" cy="5" r="4"/></svg>
<p>Closing note.</p>
</body>
</html>`

const MESSAGES: AgentMessage[] = [
  { role: 'user', text: `${USER}\n\n## Document\noutline …` },
  {
    role: 'assistant',
    text: 'I think sales in 2024 were 999 units.',
    toolCalls: [{ id: 's1', name: 'web_search', input: { query: 'release steps' } }],
  },
  { role: 'tool', results: [{ id: 's1', name: 'web_search', output: SEARCH_OUTPUT }] },
]

/** in-memory stand-in for the App: same compile → apply → version bookkeeping as tests/tools.test.ts */
function fakeAccess(initial: string, extra: Partial<HtmlDocAccess> = {}) {
  let text = initial
  let version = 1
  let lastManual = 0
  let map: ParseMap | null = null
  const writes: string[] = []
  const getMap = () => {
    if (!map || map.version !== version) map = buildParseMap(text, version, map)
    return map
  }
  const access: HtmlDocAccess = {
    getText: () => text,
    getVersion: () => version,
    getMap,
    getLastManualVersion: () => lastManual,
    getFilePath: () => '/tmp/page.html',
    getSelectedSid: () => null,
    applyOps: (ops: HtmlOp[]) => {
      const compiled = compileOps(text, getMap(), ops)
      if (compiled.errors.length) return { ok: false, errors: compiled.errors }
      text = applyPatches(text, compiled.patches)
      writes.push(text)
      version++
      return { ok: true, ranges: compiled.patches.map((p) => [p.from, p.from + p.text.length]) }
    },
    replaceAll: (html) => {
      text = html
      writes.push(text)
      version++
    },
    getInfographicSources: () => conversationInfographicSources([USER], MESSAGES, 'en'),
    ...extra,
  }
  return {
    access,
    writes,
    userTypes(next: string) {
      text = next
      version++
      lastManual = version
    },
    restore(snapshot: string) {
      text = snapshot
      version++
    },
    get text() {
      return text
    },
  }
}

const call = (name: string, input: Record<string, unknown>) => ({ id: 'c1', name, input })
const sidOf = (access: HtmlDocAccess, tag: string, nth = 0) =>
  access.getMap().elements.filter((e) => e.tag === tag)[nth]!.sid

function expectNoLeak(text: string) {
  expect(text).not.toContain(INFOGRAPHIC_MARKER_ATTR)
}

/** a page as the writers return it: the doc's head, a body with the given markup */
const page = (body: string) =>
  `<!doctype html>\n<html lang="en">\n<head><title>New</title><style>:root{--brief-font-body:Georgia}</style></head>\n<body>\n<h1>New page</h1>\n${body}\n</body>\n</html>`

// ── pure parts ──────────────────────────────────────────────────────────────

describe('infographic markers: finding and material', () => {
  it('finds well-formed markers and decodes the request the way the HTML parser does', () => {
    const text = `<p>a</p>\n${marker(STEPS)}\n<template\n  ${INFOGRAPHIC_MARKER_ATTR} = "${marker(SALES).split('"')[1]}" >  </template >`
    const found = findInfographicMarkers(text)
    expect(found).toHaveLength(2)
    expect(JSON.parse(found[0]!.request)).toEqual(STEPS)
    expect(JSON.parse(found[1]!.request)).toEqual(SALES)
    expect(text.slice(found[0]!.start, found[0]!.end)).toBe(marker(STEPS))
    // single quotes, an extra attribute, or content are not the marker form
    expect(findInfographicMarkers(`<template ${INFOGRAPHIC_MARKER_ATTR}='{}'></template>`)).toEqual(
      [],
    )
    expect(
      findInfographicMarkers(`<template ${INFOGRAPHIC_MARKER_ATTR}="{}" id="x"></template>`),
    ).toEqual([])
    expect(
      findInfographicMarkers(`<template ${INFOGRAPHIC_MARKER_ATTR}="{}">x</template>`),
    ).toEqual([])
    expect(countMarkerAttributes(`<div DATA-IEUM-VIZ="1"></div> ${INFOGRAPHIC_MARKER_ATTR}`)).toBe(
      2,
    )
  })

  it('reads the page language and body font for the figures', () => {
    expect(pageLang(DOC)).toBe('en')
    expect(pageLang('<html><body></body></html>')).toBe('')
    expect(pageLang('<html class="x" lang=ko-KR>')).toBe('ko-KR')
    expect(pageBodyFont(DOC)).toBe('Georgia, serif')
    expect(pageBodyFont('<p></p>')).toBeUndefined()
  })

  it('collects the user, answers and read material, never the model', () => {
    const messages: AgentMessage[] = [
      ...MESSAGES,
      {
        role: 'assistant',
        text: '',
        toolCalls: [
          { id: 'a1', name: 'read_attachment', input: { index: 0 } },
          { id: 'a2', name: 'read_url', input: { url: 'https://example.org/x' } },
          { id: 'a3', name: 'plan_page', input: { mode: 'new' } },
          { id: 'a4', name: 'read_attachment', input: { index: 1 } },
        ],
      },
      {
        role: 'tool',
        results: [
          {
            id: 'a1',
            name: 'read_attachment',
            output:
              'report.pdf — 40 chars total, this slice 0–40 (end)\n\nVisitors in 2024 were 12500 people.',
          },
          {
            id: 'a2',
            name: 'read_url',
            output:
              'City stats — characters 0..30 of 30 (end)\nhttps://example.org/x\n\nPopulation 950 thousand.',
          },
          { id: 'a3', name: 'plan_page', output: 'Brief confirmed. Revenue was 777.' },
          { id: 'a4', name: 'read_attachment', output: 'secret.xlsx: failed', isError: true },
        ],
      },
    ]
    const sources = conversationInfographicSources(['typed text'], messages, 'en')
    expect(sources.map((s) => s.name)).toEqual([
      '',
      'Release guide',
      'Unrelated page',
      'report.pdf',
      'City stats',
    ])
    expect(sources[1]!.text).toContain('Plan the scope')
    expect(sources[3]!.text).toBe('\nVisitors in 2024 were 12500 people.')
    const all = sources.map((s) => s.text).join('\n')
    expect(all).not.toContain('999') // the assistant's words
    expect(all).not.toContain('777') // plan_page's output
    expect(all).not.toContain('failed')
  })

  it('reads the document as text and keeps withheld spans out of it', () => {
    const doc = `<html><body><table><tr><td>North</td><td>40</td></tr></table>
<p data-gx-redact="sales">South 99</p><p>East&nbsp;&amp; West 5</p><script>var x = 77</script></body></html>`
    const text = documentSourceText(buildProjection(doc, buildParseMap(doc, 1)))
    expect(text).toContain('North 40')
    expect(text).toContain('East & West 5')
    expect(text).not.toContain('99')
    expect(text).not.toContain('{{')
    expect(text).not.toContain('77')
  })

  it('counts the diagrams a confirmed brief names', () => {
    expect(
      briefDiagramCount([
        { brief: 'Intro.\nInfographic: bar — sales by year from the user' },
        { brief: 'No diagram here' },
        { brief: 'infographic: steps — release' },
      ]),
    ).toBe(2)
  })
})

// ── apply_ops ───────────────────────────────────────────────────────────────

describe('apply_ops with infographic markers', () => {
  it('turns markers into figures in one atomic edit, keeping the rest of the page byte for byte', async () => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const applyOps = vi.spyOn(doc.access, 'applyOps')
    const h1 = sidOf(doc.access, 'h1')
    const p = sidOf(doc.access, 'p', 1)
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          { op: 'insert_html', sid: h1, position: 'after', html: `\n${marker(SALES)}` },
          { op: 'insert_html', sid: p, position: 'before', html: `${marker(STEPS)}\n` },
        ],
      }),
    )
    expect(r.isError).toBeFalsy()
    expect(r.mutated).toBe(true)
    expect(applyOps).toHaveBeenCalledTimes(1)
    expectNoLeak(doc.text)
    const host = document.createElement('div')
    host.innerHTML = doc.text
    const figures = host.querySelectorAll('figure')
    expect(figures).toHaveLength(2)
    // the user's message has no name: no source line; the search result is named by its title
    expect(figures[0]!.textContent).not.toContain('Release guide')
    expect(figures[1]!.textContent).toContain('Release guide')
    // what was there stays exactly as it was
    expect(doc.text).toContain('<template id="keep"><p>kept as is</p></template>')
    expect(doc.text).toContain(
      '<svg viewBox="0 0 10 10" class="logo"><circle cx="5" cy="5" r="4"/></svg>',
    )
    const withoutFigures = doc.text.replace(/<figure[\s\S]*?<\/figure>/g, '')
    expect(withoutFigures).toBe(
      DOC.replace('</h1>\n', '</h1>\n\n').replace('</svg>\n', '</svg>\n\n'),
    )
  })

  it('leaves an ordinary batch alone and answers synchronously', () => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const r = core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'set_text', sid: sidOf(doc.access, 'h1'), text: 'Yearly' }],
      }),
    ) as ToolExecution
    expect(r).not.toBeInstanceOf(Promise)
    expect(r.isError).toBeFalsy()
    expect(doc.text).toBe(DOC.replace('Quarterly', 'Yearly'))
  })

  it.each([
    ['single-quoted', `<template ${INFOGRAPHIC_MARKER_ATTR}='{"kind":"bar"}'></template>`],
    ['with content', `<template ${INFOGRAPHIC_MARKER_ATTR}="{}">x</template>`],
    ['inside a comment', `<!-- ${marker(STEPS)} -->`],
    ['cut off', marker(STEPS).slice(0, 60)],
  ])('refuses a %s marker and changes nothing', async (_name, html) => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'insert_html', sid: sidOf(doc.access, 'h1'), position: 'after', html }],
      }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toMatch(/^0 of 1 ops applied — A diagram marker is not in the required form/)
    expect(doc.text).toBe(DOC)
    expect(doc.writes).toEqual([])
  })

  it('refuses a marker typed into a text or attribute field', async () => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'set_text', sid: sidOf(doc.access, 'h1'), text: marker(STEPS) }],
      }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain('not in the required form')
    expect(doc.text).toBe(DOC)
  })

  it('refuses the whole batch when one of several markers fails the check', async () => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'h1'),
            position: 'after',
            html: marker(STEPS),
          },
          { op: 'set_text', sid: sidOf(doc.access, 'p', 1), text: 'New closing.' },
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'p', 1),
            position: 'after',
            html: marker(WRONG_VALUE),
          },
        ],
      }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain('0 of 3 ops applied')
    expect(r.output).toContain('Diagram 2 of 2')
    expect(r.output).toContain('175')
    expect(r.output).toContain('ask_questions')
    expect(r.output).not.toContain('Diagram 1 of 2')
    expect(doc.text).toBe(DOC)
  })

  it('asks for a split instead of writing a diagram that does not fit, without asking about example data', async () => {
    const confirm = vi.fn(async () => true)
    const doc = fakeAccess(DOC, { confirmSampleInfographics: confirm })
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'h1'),
            position: 'after',
            html: marker(TOO_LONG),
          },
        ],
      }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toMatch(/split/i)
    expect(r.output).toContain('Nothing was written.')
    expect(confirm).not.toHaveBeenCalled()
    expect(doc.text).toBe(DOC)
  })

  it('writes example data only after the person agrees, and says so in the figure', async () => {
    const declined = fakeAccess(DOC, { confirmSampleInfographics: async () => false })
    let core = createHtmlSkillCore(declined.access)
    core.buildContext()
    const ops = (access: HtmlDocAccess) => ({
      ops: [
        { op: 'insert_html', sid: sidOf(access, 'h1'), position: 'after', html: marker(SAMPLE) },
      ],
    })
    const no = await core.executeTool(call('apply_ops', ops(declined.access)))
    expect(no.isError).toBe(true)
    expect(no.output).toContain('declined diagrams with made-up example figures')
    expect(declined.text).toBe(DOC)

    // no way to ask (no card) is a refusal, never a silent yes
    const unasked = fakeAccess(DOC, { confirmSampleInfographics: undefined })
    core = createHtmlSkillCore(unasked.access)
    core.buildContext()
    expect((await core.executeTool(call('apply_ops', ops(unasked.access)))).isError).toBe(true)
    expect(unasked.text).toBe(DOC)

    const confirm = vi.fn(async () => true)
    const allowed = fakeAccess(DOC, { confirmSampleInfographics: confirm })
    core = createHtmlSkillCore(allowed.access)
    core.buildContext()
    const yes = await core.executeTool(call('apply_ops', ops(allowed.access)))
    expect(yes.isError).toBeFalsy()
    expect(confirm).toHaveBeenCalledWith(1)
    expectNoLeak(allowed.text)
    expect(allowed.text).toContain(infographicPhrases('en').sample)
  })

  it('does not write when the person stops the run while the example question is open', async () => {
    const controller = new AbortController()
    const doc = fakeAccess(DOC, {
      // Stop closes the card as "no" and aborts the run
      confirmSampleInfographics: async () => {
        controller.abort()
        return false
      },
    })
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'h1'),
            position: 'after',
            html: marker(SAMPLE),
          },
        ],
      }),
      controller.signal,
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain('Stopped by the user')
    expect(doc.text).toBe(DOC)
  })

  it('does not write over an edit the user made before or during the write', async () => {
    const before = fakeAccess(DOC)
    let core = createHtmlSkillCore(before.access)
    core.buildContext()
    before.userTypes(DOC.replace('Closing', 'Final'))
    const html = marker(STEPS)
    const r1 = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'insert_html', sid: sidOf(before.access, 'h1'), position: 'after', html }],
      }),
    )
    expect(r1.isError).toBe(true)
    expect(r1.output).toContain('The document changed')
    expect(before.text).toBe(DOC.replace('Closing', 'Final'))

    const during: ReturnType<typeof fakeAccess> = fakeAccess(DOC, {
      confirmSampleInfographics: async () => {
        during.userTypes(DOC.replace('Closing', 'Final'))
        return true
      },
    })
    core = createHtmlSkillCore(during.access)
    core.buildContext()
    const r2 = await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(during.access, 'h1'),
            position: 'after',
            html: marker(SAMPLE),
          },
        ],
      }),
    )
    expect(r2.isError).toBe(true)
    expect(r2.output).toContain('The document changed')
    expect(during.text).toBe(DOC.replace('Closing', 'Final'))
  })

  it('draws a table of the document but never a withheld value, and keeps the withheld mark', async () => {
    const page = `<!doctype html>
<html lang="en"><head><title>T</title></head><body>
<table><tr><td>North</td><td>40</td></tr><tr><td>South</td><td>60</td></tr></table>
<p data-gx-redact="sales">West 90</p>
</body></html>`
    const table: InfographicRequest = {
      kind: 'bar',
      title: 'Regions',
      sample: false,
      rows: [
        row({ label: 'North', value: 40, evidence: 'North 40' }),
        row({ label: 'South', value: 60, evidence: 'South 60' }),
      ],
    }
    const hidden: InfographicRequest = {
      ...table,
      rows: [...table.rows, row({ label: 'West', value: 90, evidence: 'West 90' })],
    }
    const doc = fakeAccess(page, { getInfographicSources: () => [] })
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const at = () => sidOf(doc.access, 'table')

    const refused = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'insert_html', sid: at(), position: 'after', html: marker(hidden) }],
      }),
    )
    expect(refused.isError).toBe(true)
    expect(refused.output).toContain('not found in any material')
    expect(doc.text).toBe(page)

    const ok = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'insert_html', sid: at(), position: 'after', html: marker(table) }],
      }),
    )
    expect(ok.isError).toBeFalsy()
    expectNoLeak(doc.text)
    expect(doc.text).toContain('<p data-gx-redact="sales">West 90</p>')
    expect(doc.text).toContain('<figure')
    expect(doc.text).not.toMatch(/Source|출처/)
  })

  it('after reopening, changes one diagram with replace_element and the change undoes as one step', async () => {
    const first = fakeAccess(DOC)
    let core = createHtmlSkillCore(first.access)
    core.buildContext()
    await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(first.access, 'h1'),
            position: 'after',
            html: `\n${marker(SALES)}`,
          },
          {
            op: 'insert_html',
            sid: sidOf(first.access, 'p', 1),
            position: 'before',
            html: `${marker(STEPS)}\n`,
          },
        ],
      }),
    )
    const saved = first.text
    expect(saved.match(/<figure/g)).toHaveLength(2)

    // reopened: plain HTML in a new document access and a new conversation
    const reopened = fakeAccess(saved)
    core = createHtmlSkillCore(reopened.access)
    core.buildContext()
    const figures = reopened.access.getMap().elements.filter((e) => e.tag === 'figure')
    const [firstFigure, secondFigure] = figures.map((e) => saved.slice(e.range[0], e.range[1]))
    const shorter: InfographicRequest = {
      ...STEPS,
      rows: STEPS.rows.slice(0, 2),
      title: 'Release steps, short',
    }
    const snapshot = reopened.text
    const r = await core.executeTool(
      call('apply_ops', {
        ops: [{ op: 'replace_element', sid: figures[1]!.sid, html: marker(shorter) }],
      }),
    )
    expect(r.isError).toBeFalsy()
    expect(reopened.writes).toHaveLength(1)
    expectNoLeak(reopened.text)
    expect(reopened.text).toContain(firstFigure!)
    expect(reopened.text).not.toContain(secondFigure!)
    expect(reopened.text).toContain('Release steps, short')
    // the app's undo restores the run's snapshot: one step back to the saved page
    reopened.restore(snapshot)
    expect(reopened.text).toBe(saved)
  })

  it('keeps a figure out of the static quality findings about hardcoded colors', async () => {
    const doc = fakeAccess(DOC)
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    await core.executeTool(
      call('apply_ops', {
        ops: [
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'h1'),
            position: 'after',
            html: marker(SALES),
          },
          {
            op: 'insert_html',
            sid: sidOf(doc.access, 'p', 1),
            position: 'before',
            html: marker(STEPS),
          },
        ],
      }),
    )
    expect(doc.text.match(/<figure/g)).toHaveLength(2)
    const codes = runHtmlStaticQualityAudit(doc.text, { userPrompt: USER }).findings.map(
      (f) => f.code,
    )
    expect(codes).toEqual([])
  })
})

// ── whole pages ─────────────────────────────────────────────────────────────

describe('write_page with infographic markers', () => {
  const writes = (doc: ReturnType<typeof fakeAccess>) => createHtmlSkillCore(doc.access)
  const modelWrites = { modelWritesPage: () => true }

  it('lands the page with figures in one replace', async () => {
    const doc = fakeAccess('', modelWrites)
    const core = writes(doc)
    core.buildContext()
    const r = await core.executeTool(
      call('write_page', { html: page(`${marker(SALES)}\n${marker(STEPS)}`) }),
    )
    expect(r.isError).toBeFalsy()
    expect(r.output).toContain('2 diagram(s) drawn')
    expect(doc.writes).toHaveLength(1)
    expectNoLeak(doc.text)
    expect(doc.text.match(/<figure/g)).toHaveLength(2)
    expect(doc.text.startsWith('<!doctype html>\n<html lang="en">')).toBe(true)
  })

  it.each([
    [
      'a malformed marker',
      `<template ${INFOGRAPHIC_MARKER_ATTR}='{}'></template>`,
      'not in the required form',
    ],
    ['a value the material does not state', marker(WRONG_VALUE), 'Diagram 2 of 2'],
    ['a diagram that does not fit', marker(TOO_LONG), 'split'],
  ])('refuses %s and leaves the document as it was', async (_name, body, message) => {
    const doc = fakeAccess(DOC, modelWrites)
    const core = writes(doc)
    core.buildContext()
    const r = await core.executeTool(
      call('write_page', { html: page(`${marker(STEPS)}\n${body}`) }),
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain(message)
    expect(r.output).toContain('The document is unchanged. Fix it and call write_page again')
    expect(doc.writes).toEqual([])
    expect(doc.text).toBe(DOC)
  })

  it('refuses a page the stop reached while the example question was open', async () => {
    const controller = new AbortController()
    const doc = fakeAccess('', {
      ...modelWrites,
      confirmSampleInfographics: async () => {
        controller.abort()
        return false
      },
    })
    const core = writes(doc)
    core.buildContext()
    const r = await core.executeTool(
      call('write_page', { html: page(marker(SAMPLE)) }),
      controller.signal,
    )
    expect(r.isError).toBe(true)
    expect(r.output).toContain('Stopped by the user')
    expect(doc.writes).toEqual([])
  })

  it('writes an ordinary page as before', async () => {
    const doc = fakeAccess('', modelWrites)
    const core = writes(doc)
    core.buildContext()
    const html = page('<p>Plain text.</p>')
    const r = await core.executeTool(call('write_page', { html }))
    expect(r.isError).toBeFalsy()
    expect(doc.text).toBe(html)
  })

  it('needs every diagram the confirmed brief named', async () => {
    const brief = {
      core_hook: 'Sales grew',
      style: { tone: 'calm' },
      sections: [{ title: 'Sales', brief: 'Infographic: bar — sales by year from the user' }],
    }
    const doc = fakeAccess('', {
      ...modelWrites,
      confirmBrief: async (b) => ({ kind: 'confirmed', brief: b }),
    })
    const core = writes(doc)
    core.buildContext()
    const planned = await core.executeTool(call('plan_page', { mode: 'new', brief }))
    expect(planned.isError).toBeFalsy()
    expect(planned.output).toContain('quote diagram evidence word for word')
    const missing = await core.executeTool(call('write_page', { html: page('<p>No chart.</p>') }))
    expect(missing.isError).toBe(true)
    expect(missing.output).toContain('names 1 diagram(s), but the page holds 0')
    expect(doc.writes).toEqual([])
    const ok = await core.executeTool(call('write_page', { html: page(marker(SALES)) }))
    expect(ok.isError).toBeFalsy()
    expectNoLeak(doc.text)
  })
})

describe('the page writer (plan_page, write_document) with infographic markers', () => {
  const writer =
    (html: string | null): HtmlDocAccess['writePage'] =>
    async (): Promise<PageWriteResult> =>
      html === null ? { ok: false, error: 'stopped' } : { ok: true, html }

  it('write_document lands the written page with its figures', async () => {
    const doc = fakeAccess('', { writePage: writer(page(marker(SALES))) })
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const r = await core.executeTool(call('write_document', { plan: 'A sales memo with a chart' }))
    expect(r.isError).toBeFalsy()
    expect(doc.writes).toHaveLength(1)
    expectNoLeak(doc.text)
    expect(doc.text).toContain('<figure')
  })

  it('write_document refuses a page whose diagram fails, and leaves the document as it was', async () => {
    const doc = fakeAccess(DOC, { writePage: writer(page(marker(WRONG_VALUE))) })
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const r = await core.executeTool(call('write_document', { plan: 'A sales memo with a chart' }))
    expect(r.isError).toBe(true)
    expect(r.output).toContain('call write_document again')
    expect(doc.writes).toEqual([])
    expect(doc.text).toBe(DOC)
  })

  it('a stopped writer writes nothing', async () => {
    const doc = fakeAccess(DOC, { writePage: writer(null) })
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const r = await core.executeTool(call('write_document', { plan: 'memo' }))
    expect(r.isError).toBe(true)
    expect(doc.writes).toEqual([])
  })

  it('a confirmed brief that names a diagram refuses a page without it; with it the page lands', async () => {
    const raw = {
      core_hook: 'Sales grew',
      style: { tone: 'calm' },
      sections: [
        { title: 'Sales', brief: 'Infographic: bar — sales by year from the user' },
        { title: 'Release', brief: 'Infographic: steps — from the release guide' },
      ],
    }
    let html = page(marker(SALES))
    const doc = fakeAccess('', {
      planBrief: async () => ({ ok: true, raw }),
      confirmBrief: async (b) => ({ kind: 'confirmed', brief: b }),
      writePage: async () => ({ ok: true, html }),
    })
    const core = createHtmlSkillCore(doc.access)
    core.buildContext()
    const missing = await core.executeTool(call('plan_page', { mode: 'new' }))
    expect(missing.isError).toBe(true)
    expect(missing.output).toContain('names 2 diagram(s), but the page holds 1')
    expect(missing.output).toContain('call plan_page with mode "new"')
    expect(doc.writes).toEqual([])

    html = page(`${marker(SALES)}\n${marker(STEPS)}`)
    const landed = await core.executeTool(call('plan_page', { mode: 'new' }))
    expect(landed.isError).toBeFalsy()
    expectNoLeak(doc.text)
    expect(doc.text.match(/<figure/g)).toHaveLength(2)
  })
})
