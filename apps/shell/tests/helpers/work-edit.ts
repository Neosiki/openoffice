/** Runs that change a document that exists, over real small files and a scripted model */
import type { WorkFormat } from '@genoffice/project-store/work-api'
import type { Change } from '../../src/main/projects/bundle/revise/types'
import { readDocument } from '../../src/main/projects/bundle/files'
import { revise } from '../../src/main/projects/bundle/revise/revise'
import type { RunnerDeps } from '../../src/main/projects/work/runner'
import type { DocumentJob, RunOutcome, RunReport } from '../../src/main/projects/work/types'
import { drawn, officeFile, XML, xmlns } from './bundle-office'
import { call, fakeReport, jobOf, runnerOf, scripted, textOf, type Step } from './work-fakes'

export const read = (input: Record<string, unknown> = {}): Step => call('read_document', input)
export const change = (changes: unknown, more: Record<string, unknown> = {}): Step =>
  call('change_document', { changes, ...more })
export const finish = (...changes: unknown[]): Step => change(changes, { done: true })

export const editJob = (format: WorkFormat, extra: Partial<DocumentJob> = {}): DocumentJob =>
  jobOf({
    how: 'edit',
    base: `sub/plan.${format}`,
    name: `plan.${format}`,
    format,
    summary: '점심을 뷔페로 바꿈',
    what: 'Lunch is a buffet now.',
    said: '점심을 뷔페로 바꿨어',
    from: [],
    values: [],
    ...extra,
  })

export interface EditRun {
  outcome: RunOutcome
  model: ReturnType<typeof scripted>
  drafts: { changes: Change[] }[]
  steps: string[]
  reads: string[]
  /** The document as it would read with the changes that were kept last */
  lines(): Promise<string[]>
}

export const linesIn = (ext: string, bytes: Uint8Array): string[] => {
  if (ext === 'md') return textOf(bytes).split('\n').filter(Boolean)
  const text = readDocument(ext, bytes)
  if ('refused' in text) throw new Error(text.refused)
  return text.units.map((unit) => unit.text)
}

export async function runEdit(
  base: Uint8Array | null,
  steps: Step[],
  {
    job = editJob('docx'),
    report: extra,
    ...deps
  }: Partial<RunnerDeps> & {
    job?: DocumentJob
    report?: Partial<RunReport>
    files?: Record<string, string>
  } = {},
): Promise<EditRun> {
  const model = scripted(steps)
  const { report, drafts, steps: told, reads } = fakeReport(extra)
  const { run } = runnerOf(model, { baseOf: async () => base ?? { cannot: 'gone' }, ...deps })
  const outcome = await run(job, report, new AbortController().signal)
  const { format } = job
  return {
    ...{ outcome, model, reads, steps: told },
    drafts: drafts as EditRun['drafts'],
    async lines() {
      if (outcome.kind === 'made') return linesIn(format, outcome.file.bytes)
      const { changes } = (drafts.at(-1) ?? { changes: [] }) as { changes: Change[] }
      const revised = await revise({ ext: format, base: base!, now: base!, changes })
      if (revised.status === 'nothing') return linesIn(format, base!)
      if (revised.status !== 'ok') throw new Error(JSON.stringify(revised))
      return linesIn(format, revised.after)
    },
  }
}

export const mdFile = (...lines: string[]): Uint8Array =>
  new TextEncoder().encode(`${lines.join('\n')}\n`)

/** A presentation of slides with one box of paragraphs on each */
export function deck(...slides: string[][]): Uint8Array {
  const slide = (lines: string[]) =>
    `${XML}<p:sld${xmlns('p', 'a')}><p:cSld><p:spTree><p:sp><p:txBody>${lines.map((line) => drawn(line)).join('')}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
  const ids = slides.map((_lines, n) => `<p:sldId id="${256 + n}" r:id="r${n}"/>`)
  return officeFile(
    {
      'ppt/presentation.xml': `${XML}<p:presentation${xmlns('p', 'r')}><p:sldIdLst>${ids.join('')}</p:sldIdLst></p:presentation>`,
      ...Object.fromEntries(
        slides.map((lines, n) => [`ppt/slides/slide${n + 1}.xml`, slide(lines)]),
      ),
    },
    {
      'ppt/presentation.xml': slides.map((_lines, n) => [
        `r${n}`,
        'slide',
        `slides/slide${n + 1}.xml`,
      ]),
    },
  )
}
