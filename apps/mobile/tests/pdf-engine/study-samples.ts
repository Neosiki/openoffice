/**
 * Parity cases of the study tools (docs/plans/mobile-pdf-study.md): tape, pictures, the brush and
 * the dashed pen, recordings, bookmarks and the papers of note pages. Not in the recorded baseline
 * for the same reason as the ink tools' cases (samples.ts).
 */
import { readEditableAnnots } from '../../../pdf/src/main/read-editable-annots'
import { pdfBytesWithEditsOf } from '../../../pdf/src/main/save-pdf'
import type { NotePaper, SavePdfRequest } from '../../../pdf/src/shared/ipc'
import type { ParityCase } from './cases'

const STUDY_FILE = 'study.pdf'
const SKIPS_NOTHING = { skippedTextEdits: [], skippedTextInserts: [], skippedImageEdits: [] }

export const STUDY_CASES: readonly string[] = [
  'study tools: everything new on a plain document',
  'study tools: note papers',
  'study tools: saved marks changed',
  'study tools: a copy without annotations',
  'study tools: a flattened copy',
  'has edits: picture moves only',
  'has edits: bookmarks only',
  'has edits: recordings only',
  'has edits: nothing in the new parts',
]

export const STUDY_VALUES: Readonly<Record<string, unknown>> = {
  'study tools: everything new on a plain document': SKIPS_NOTHING,
  'study tools: note papers': SKIPS_NOTHING,
  'study tools: saved marks changed': {
    ...SKIPS_NOTHING,
    skippedPictureMoves: [{ moveIndex: 1, pageIndex: 1, objNum: 9_999, reason: 'not-found' }],
  },
  'has edits: picture moves only': true,
  'has edits: bookmarks only': true,
  'has edits: recordings only': true,
  'has edits: nothing in the new parts': false,
}

const sound = (length: number): Uint8Array =>
  Uint8Array.from({ length }, (_, i) => (i * 37 + (i >> 8)) & 255)

export async function buildStudySamples(
  base: Uint8Array,
  png: string,
  request: (over?: Partial<SavePdfRequest>) => SavePdfRequest,
): Promise<{ files: Record<string, Uint8Array>; cases: ParityCase[] }> {
  const everything = request({
    annotationAuthor: 'Student',
    drawings: [
      { kind: 'tape', pageIndex: 0, color: [1, 0.85, 0.3], rect: [45, 690, 200, 720] },
      {
        kind: 'picture',
        pageIndex: 1,
        box: [100, 300, 260, 420],
        angle: 30,
        image: png,
        format: 'png',
      },
      {
        kind: 'ink',
        tool: 'brush',
        pageIndex: 2,
        color: [0, 0, 0],
        width: 4,
        paths: [[100, 100, 110, 120, 130, 125]],
        widths: [[2, 4.5, 0.5]],
        outlines: [[99, 99, 111, 123, 130, 125, 129, 123, 113, 117, 101, 101]],
        recording: 'rec-1',
        times: [1_200],
      },
      {
        kind: 'ink',
        tool: 'dashed',
        pageIndex: 2,
        color: [0.1, 0.2, 0.9],
        width: 1.5,
        paths: [
          [200, 200, 250, 260],
          [260, 200, 300, 240],
        ],
        recording: 'rec-1',
        times: [2_500, 4_000],
      },
    ],
    recordings: {
      add: [
        {
          id: 'rec-1',
          name: '1교시 수업',
          createdMs: Date.UTC(2026, 8, 1, 0, 30),
          durationMs: 61_000,
          fileName: '1교시 수업.opus',
          mime: 'audio/ogg',
          bytes: sound(5_000),
        },
      ],
    },
    bookmarks: {
      add: [
        { title: '2단원 시작', pageIndex: 1, top: 700 },
        { title: '끝', pageIndex: 2 },
      ],
    },
  })
  const study = await pdfBytesWithEditsOf(base, everything)
  const pages = await readEditableAnnots(study, [0, 1])
  const tape = pages[0]!.annots.find((a) => a.type === 'square')!
  const picture = pages[1]!.pictures![0]!
  const place = { box: [120, 280, 320, 430] as [number, number, number, number], angle: -45 }

  const papers: NotePaper[] = ['dots', 'cornell', 'staff', 'checklist', 'week', 'lined']
  const cases: ParityCase[] = [
    { name: STUDY_CASES[0]!, kind: 'save', source: 'base.pdf', request: everything },
    {
      name: STUDY_CASES[1]!,
      kind: 'save',
      source: 'base.pdf',
      request: request({
        blankPages: papers.map((paper, i) => ({
          pageIndex: 3 + i,
          width: 595,
          height: 842,
          paper,
          ...(i % 2 === 0 ? {} : { paperStyle: { spacing: 'narrow' as const } }),
          ...(i < 4 ? {} : { paperStyle: { spacing: 'wide' as const, tone: 'cream' as const } }),
        })),
      }),
    },
    {
      name: STUDY_CASES[2]!,
      kind: 'save',
      source: STUDY_FILE,
      request: request({
        annotDeletes: [
          {
            pageIndex: 0,
            objNum: tape.objNum,
            subtype: 'square',
            rect: tape.rect,
            replaceKey: 'k1',
          },
        ],
        pictureMoves: [
          { pageIndex: 1, objNum: picture.objNum, rect: picture.rect, ...place },
          { pageIndex: 1, objNum: 9_999, rect: picture.rect, ...place },
        ],
        drawings: [
          {
            kind: 'tape',
            pageIndex: 0,
            color: [0.4, 0.8, 0.6],
            rect: tape.rect,
            replaces: 'k1',
          },
        ],
        bookmarks: {
          rename: [{ index: 0, title: '2단원 시작', to: '2단원' }],
          remove: [{ index: 1, title: '끝' }],
          add: [{ title: '다시 볼 곳', pageIndex: 0, top: 500 }],
        },
        recordings: {
          rename: [{ id: 'rec-1', name: '첫 시간' }],
          add: [
            {
              id: 'rec-2',
              name: '2교시',
              createdMs: Date.UTC(2026, 8, 1, 1, 30),
              durationMs: 1_000,
              fileName: '1교시 수업.opus',
              mime: 'audio/ogg',
              bytes: sound(300),
            },
          ],
        },
      }),
    },
    {
      name: STUDY_CASES[3]!,
      kind: 'save',
      source: STUDY_FILE,
      request: request({ annotations: 'strip' }),
    },
    {
      name: STUDY_CASES[4]!,
      kind: 'save',
      source: STUDY_FILE,
      request: request({ annotations: 'flatten' }),
    },
    {
      name: STUDY_CASES[5]!,
      kind: 'hasEdits',
      request: request({
        pictureMoves: [{ pageIndex: 1, objNum: 5, rect: [0, 0, 1, 1], ...place }],
      }),
    },
    {
      name: STUDY_CASES[6]!,
      kind: 'hasEdits',
      request: request({ bookmarks: { add: [{ title: 'a', pageIndex: 0 }] } }),
    },
    {
      name: STUDY_CASES[7]!,
      kind: 'hasEdits',
      request: request({ recordings: { remove: ['rec-1'] } }),
    },
    {
      name: STUDY_CASES[8]!,
      kind: 'hasEdits',
      request: request({ bookmarks: { add: [] }, recordings: {}, pictureMoves: [] }),
    },
  ]
  return { files: { [STUDY_FILE]: study }, cases }
}
