/**
 * Save requests whose output bytes are pinned by tests/save-baseline.test.ts
 * (spec S13 "byte-identical baseline"): every case uses only the request
 * fields that existed before the ink/freetext/margin contract, so later work on
 * the save path must keep producing exactly these bytes.
 *
 * Sources are built with pdf-lib alone (never through the save path), under the
 * fixed clock the test installs, so a change in the save code cannot change the
 * input it is measured on. Nothing here reads OS fonts: text that needs a system
 * face is covered by the mobile parity baseline, which runs on bundled fonts.
 */
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
  type PDFContext,
} from 'pdf-lib'
import type { SavePdfRequest } from '../../src/shared/ipc'

/** 1x1 red pixel PNG (same as tests/save-pdf.test.ts) */
export const TINY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

export interface BaselineCase {
  name: string
  source: Uint8Array
  request: SavePdfRequest
}

const request = (over: Partial<SavePdfRequest> = {}): SavePdfRequest => ({
  path: '/tmp/baseline.pdf',
  markups: [],
  drawings: [],
  formValues: [],
  stamps: [],
  ...over,
})

async function plainPdf(sizes: [number, number][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const size of sizes) doc.addPage(size)
  return doc.save({ useObjectStreams: false })
}

async function formPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([300, 400])
  const form = doc.getForm()
  form.createTextField('user.name').addToPage(page, { x: 20, y: 340, width: 200, height: 20 })
  form.createCheckBox('user.agree').addToPage(page, { x: 20, y: 300, width: 16, height: 16 })
  const radio = form.createRadioGroup('user.color')
  radio.addOptionToPage('red', page, { x: 20, y: 260, width: 16, height: 16 })
  radio.addOptionToPage('blue', page, { x: 50, y: 260, width: 16, height: 16 })
  const country = form.createDropdown('user.country')
  country.addOptions(['CN', 'US'])
  country.addToPage(page, { x: 20, y: 220, width: 100, height: 20 })
  const twice = form.createTextField('twice')
  twice.addToPage(page, { x: 10, y: 100, width: 50, height: 20 })
  twice.addToPage(page, { x: 100, y: 100, width: 50, height: 20 })
  return doc.save({ useObjectStreams: false })
}

/** pdf.js widget ids ("<objNum>R") of a field's widgets in `bytes` */
async function widgetIds(bytes: Uint8Array, field: string): Promise<string[]> {
  const doc = await PDFDocument.load(bytes)
  return doc
    .getForm()
    .getField(field)
    .acroField.getWidgets()
    .map((w) => `${doc.context.getObjectRef(w.dict)!.objectNumber}R`)
}

const HL_QUADS = [100, 716, 200, 716, 100, 698, 200, 698]
export const NOTE_RECT: [number, number, number, number] = [100, 642, 120, 660]

function annot(context: PDFContext, page: PDFRef, entries: Record<string, unknown>): PDFDict {
  const dict = context.obj({ Type: 'Annot', F: 4, P: page, ...entries } as never) as PDFDict
  return dict
}

/**
 * One page carrying annotations another app left: a highlight, a Text comment,
 * a Polygon, an Ink with two paths and a Square. Object numbers are returned so
 * deletes and replies can address them.
 */
async function annotatedPdf(): Promise<{
  bytes: Uint8Array
  highlight: number
  note: number
  polygon: number
}> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  const ctx = doc.context
  const refs: PDFRef[] = []
  const add = (dict: PDFDict): PDFRef => {
    const ref = ctx.register(dict)
    refs.push(ref)
    return ref
  }
  const highlight = add(
    annot(ctx, page.ref, {
      Subtype: 'Highlight',
      Rect: [100, 698, 200, 716],
      QuadPoints: HL_QUADS,
      C: [1, 0.87, 0.35],
    }),
  )
  const noteDict = annot(ctx, page.ref, { Subtype: 'Text', Rect: [...NOTE_RECT], Name: 'Comment' })
  noteDict.set(PDFName.of('Contents'), PDFHexString.fromText('Original comment'))
  noteDict.set(PDFName.of('T'), PDFHexString.fromText('Other App'))
  noteDict.set(PDFName.of('CreationDate'), PDFString.of("D:20260810120000+08'00'"))
  const note = add(noteDict)
  const polygon = add(
    annot(ctx, page.ref, {
      Subtype: 'Polygon',
      Rect: [300, 300, 400, 400],
      Vertices: [300, 300, 400, 300, 350, 400],
      C: [0, 0, 1],
    }),
  )
  add(
    annot(ctx, page.ref, {
      Subtype: 'Ink',
      Rect: [48, 48, 152, 132],
      InkList: [
        [50, 50, 100, 80, 150, 60],
        [60, 120, 140, 130],
      ],
      C: [0.2, 0.2, 0.2],
      BS: { W: 2 },
    }),
  )
  add(annot(ctx, page.ref, { Subtype: 'Square', Rect: [400, 600, 500, 700], C: [1, 0, 0] }))
  page.node.set(PDFName.of('Annots'), ctx.obj(refs))
  return {
    bytes: await doc.save({ useObjectStreams: false }),
    highlight: highlight.objectNumber,
    note: note.objectNumber,
    polygon: polygon.objectNumber,
  }
}

export async function buildBaselineCases(): Promise<BaselineCase[]> {
  const one = await plainPdf([[612, 792]])
  const three = await plainPdf([
    [100, 100],
    [200, 200],
    [300, 300],
  ])
  const two = await plainPdf([
    [300, 300],
    [300, 300],
  ])
  const form = await formPdf()
  const annotated = await annotatedPdf()
  const twiceIds = await widgetIds(form, 'twice')
  const [nameId] = await widgetIds(form, 'user.name')
  const [agreeId] = await widgetIds(form, 'user.agree')

  return [
    { name: 'empty request', source: one, request: request() },
    {
      name: 'rotation deltas',
      source: three,
      request: request({
        rotations: [
          { pageIndex: 0, delta: 90 },
          { pageIndex: 2, delta: 270 },
        ],
      }),
    },
    {
      name: 'markups of every type with a subject',
      source: one,
      request: request({
        markups: [
          {
            pageIndex: 0,
            type: 'highlight',
            color: [1, 0.87, 0.35],
            quads: [[10, 100, 60, 100, 10, 88, 60, 88]],
            subject: 'Key idea',
          },
          {
            pageIndex: 0,
            type: 'underline',
            color: [0.17, 0.4, 1],
            quads: [[10, 80, 60, 80, 10, 68, 60, 68]],
          },
          {
            pageIndex: 0,
            type: 'strikeout',
            color: [1, 0, 0],
            quads: [[10, 60, 60, 60, 10, 48, 60, 48]],
          },
          {
            pageIndex: 0,
            type: 'squiggly',
            color: [0, 0.6, 0],
            quads: [[10, 40, 60, 40, 10, 28, 60, 28]],
          },
        ],
      }),
    },
    {
      name: 'every drawing kind',
      source: one,
      request: request({
        annotationAuthor: 'Baseline Author',
        drawings: [
          { kind: 'note', pageIndex: 0, color: [1, 0, 0], at: [50, 700], contents: 'hello note' },
          {
            kind: 'ink',
            pageIndex: 0,
            color: [0, 0, 1],
            width: 2,
            paths: [
              [10, 10, 20, 20, 30, 15],
              [40, 40, 45, 48, 52, 41, 60, 44],
            ],
          },
          { kind: 'ink', pageIndex: 0, color: [0, 0, 0], width: 3, paths: [[70, 70, 71, 71]] },
          { kind: 'rect', pageIndex: 0, color: [0, 1, 0], width: 1, rect: [40, 40, 90, 80] },
          { kind: 'ellipse', pageIndex: 0, color: [1, 0, 1], width: 1.5, rect: [100, 40, 180, 90] },
          {
            kind: 'line',
            pageIndex: 0,
            color: [0, 0, 0],
            width: 1,
            from: [10, 300],
            to: [200, 320],
          },
          {
            kind: 'arrow',
            pageIndex: 0,
            color: [0, 0, 0],
            width: 2,
            from: [100, 100],
            to: [200, 150],
          },
          {
            kind: 'polygon',
            pageIndex: 0,
            color: [0.2, 0.4, 0.6],
            width: 1,
            vertices: [
              [300, 300],
              [400, 300],
              [350, 380],
            ],
          },
          { kind: 'caret', pageIndex: 0, color: [0, 0, 1], point: [220, 500] },
          {
            kind: 'measure',
            pageIndex: 0,
            color: [1, 0, 0],
            width: 1,
            from: [50, 600],
            to: [250, 600],
            label: '2.35 m',
          },
        ],
      }),
    },
    {
      name: 'notes with author, time and a local reply',
      source: one,
      request: request({
        drawings: [
          {
            kind: 'note',
            pageIndex: 0,
            color: [1, 0.9, 0.3],
            at: [120, 700],
            contents: 'root',
            author: 'Kim',
            createdMs: Date.UTC(2025, 5, 6, 7, 8, 9),
            localId: 'n1',
          },
          {
            kind: 'note',
            pageIndex: 0,
            color: [1, 0.9, 0.3],
            at: [120, 700],
            contents: 'reply',
            replyToLocalId: 'n1',
          },
        ],
      }),
    },
    {
      name: 'signature drawings tied to form fields',
      source: one,
      request: request({
        drawings: [
          {
            kind: 'image',
            pageIndex: 0,
            image: TINY_PNG,
            rect: [100, 500, 300, 600],
            formFieldName: 'signature.image',
          },
          {
            kind: 'ink',
            pageIndex: 0,
            color: [0, 0, 0],
            width: 2,
            paths: [[10, 10, 20, 20]],
            formFieldName: 'signature.ink',
          },
        ],
      }),
    },
    {
      name: 'image drawing on a rotated page',
      source: one,
      request: request({
        rotations: [{ pageIndex: 0, delta: 90 }],
        drawings: [{ kind: 'image', pageIndex: 0, image: TINY_PNG, rect: [100, 500, 300, 600] }],
      }),
    },
    {
      name: 'png stamps',
      source: one,
      request: request({
        stamps: [{ pageIndex: 0, image: TINY_PNG, rect: [0, 0, 612, 792], opacity: 0.2 }],
      }),
    },
    {
      name: 'metadata',
      source: one,
      request: request({ metadata: { title: 'My Title', author: 'Me', keywords: 'a, b；c，d' } }),
    },
    {
      name: 'delete and reorder pages',
      source: three,
      request: request({ deletedPages: [1], pageOrder: [2, 0] }),
    },
    {
      name: 'form values',
      source: form,
      request: request({
        formValues: [
          { name: 'user.name', kind: 'text', value: 'Alice' },
          { name: 'user.agree', kind: 'checkbox', checked: true },
          { name: 'user.color', kind: 'radio', value: 'blue' },
          { name: 'user.country', kind: 'choice', value: 'CN' },
        ],
      }),
    },
    {
      name: 'blank pages with order, deletion and a field on them',
      source: two,
      request: request({
        blankPages: [
          { pageIndex: 2, width: 400, height: 200 },
          { pageIndex: 3, width: 100, height: 100 },
        ],
        pageOrder: [2, 0, 1, 3],
        deletedPages: [3],
        formFields: [{ name: 'on_blank', kind: 'text', pageIndex: 2, rect: [10, 10, 110, 30] }],
      }),
    },
    {
      name: 'authored form fields',
      source: one,
      request: request({
        formFields: [
          {
            name: 'full_name',
            kind: 'text',
            pageIndex: 0,
            rect: [20, 200, 220, 222],
            required: true,
            maxLen: 40,
            value: 'Bob',
          },
          {
            name: 'agree',
            kind: 'checkbox',
            pageIndex: 0,
            rect: [20, 150, 36, 166],
            checked: true,
          },
          { name: 'sig', kind: 'signature', pageIndex: 0, rect: [20, 50, 170, 90], required: true },
          {
            name: 'pick',
            kind: 'radio',
            pageIndex: 0,
            rect: [250, 150, 266, 166],
            exportValue: 'yes',
            checked: true,
          },
          {
            name: 'city',
            kind: 'choice',
            pageIndex: 0,
            rect: [250, 200, 350, 220],
            options: ['Seoul', 'Busan'],
            value: 'Busan',
          },
          {
            name: 'when',
            kind: 'text',
            pageIndex: 0,
            rect: [250, 250, 350, 270],
            dateFormat: 'yyyy-mm-dd',
          },
        ],
      }),
    },
    {
      name: 'widget edits',
      source: form,
      request: request({
        formWidgetEdits: [
          { widgetId: nameId!, fieldName: 'user.name', rect: [20, 350, 220, 374], required: true },
          { widgetId: agreeId!, fieldName: 'user.agree', remove: true },
          { widgetId: twiceIds[0]!, fieldName: 'twice', remove: true },
        ],
      }),
    },
    {
      name: 'outline replacement',
      source: three,
      request: request({
        outline: [
          { title: 'One', pageIndex: 0 },
          {
            title: 'Two',
            pageIndex: 1,
            top: 150,
            children: [{ title: 'Two point one', pageIndex: 2 }],
          },
        ],
      }),
    },
    {
      name: 'links',
      source: three,
      request: request({
        drawings: [
          { kind: 'link', pageIndex: 0, rect: [10, 10, 60, 30], url: 'https://example.com/a' },
          { kind: 'link', pageIndex: 1, rect: [10, 10, 60, 30], destPage: 3 },
        ],
      }),
    },
    {
      name: 'delete saved annotations',
      source: annotated.bytes,
      request: request({
        annotDeletes: [
          {
            pageIndex: 0,
            objNum: annotated.highlight,
            subtype: 'highlight',
            rect: [100, 698, 200, 716],
            quadPoints: HL_QUADS,
          },
          {
            pageIndex: 0,
            objNum: annotated.polygon,
            subtype: 'polygon',
            rect: [300, 300, 400, 400],
          },
        ],
      }),
    },
    {
      name: 'delete a saved note',
      source: annotated.bytes,
      request: request({
        annotDeletes: [
          {
            pageIndex: 0,
            objNum: annotated.note,
            subtype: 'note',
            rect: NOTE_RECT,
            contents: 'Original comment',
          },
        ],
      }),
    },
    {
      name: 'edit a saved note and reply to it',
      source: annotated.bytes,
      request: request({
        drawings: [
          {
            kind: 'note',
            pageIndex: 0,
            color: [1, 0.78, 0.13],
            at: [200, 500],
            contents: 'a reply',
            replyToSaved: {
              objNum: annotated.note,
              rect: NOTE_RECT,
              contents: 'Original comment',
            },
          },
        ],
        noteEdits: [
          {
            pageIndex: 0,
            objNum: annotated.note,
            rect: NOTE_RECT,
            oldContents: 'Original comment',
            contents: 'Edited comment',
          },
        ],
      }),
    },
    {
      name: 'edits addressing missing pages',
      source: one,
      request: request({
        markups: [
          { pageIndex: 9, type: 'highlight', color: [1, 1, 0], quads: [[0, 1, 1, 1, 0, 0, 1, 0]] },
        ],
        drawings: [{ kind: 'note', pageIndex: 9, color: [1, 0, 0], at: [0, 0], contents: 'x' }],
      }),
    },
    {
      name: 'static form fill records',
      source: three,
      request: request({
        staticFormFills: [
          { id: 'f1', kind: 'check', pageIndex: 0, rect: [10, 10, 20, 20] },
          { id: 'f2', kind: 'cross', pageIndex: 2, rect: [30, 30, 40, 40] },
        ],
        deletedPages: [1],
      }),
    },
  ]
}
