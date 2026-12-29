import { describe, expect, it } from 'vitest'
import type { StoredSharedItem } from '@genoffice/project-store/bundle-api'
import {
  PREVIEWS_REMEMBERED,
  PreviewStore,
  type PreviewInput,
} from '../src/main/projects/bundle/preview'
import type { DocumentLook, LookNear, LookPlace } from '../src/main/projects/bundle/types'
import { DATE, HALL } from './bundle-align-world'

/** What the person is shown before anything is written */

const place = (over: Partial<LookPlace> = {}): LookPlace => ({
  sharedId: 'date',
  held: '2027-03-13',
  current: false,
  where: { area: 'body' },
  before: 'On ',
  was: '3/13',
  after: '',
  now: '3/21',
  tier: 'sure',
  kept: false,
  text: '0123456789abcdef',
  edit: { text: { unitId: 'u1', start: 3, end: 7, text: '3/21' } },
  ...over,
})
const at = (unitId: string, start: number, end: number) => ({
  edit: { text: { unitId, start, end, text: 'x' } },
})
const look = (places: LookPlace[], over: Partial<DocumentLook> = {}): DocumentLook => ({
  version: { mtimeMs: 1, size: 1 },
  hash: 'h',
  tracked: false,
  hides: false,
  places,
  near: [],
  ...over,
})
const source = (relPath: string, found: DocumentLook | null, over = {}) => ({
  document: { relPath, path: `/p/${relPath}`, ext: 'txt' },
  look: found,
  open: false,
  ...over,
})
const input = (over: Partial<PreviewInput>): PreviewInput => ({
  sources: [],
  shared: [DATE, HALL],
  references: 0,
  ...over,
})
function store() {
  let n = 0
  return new PreviewStore(() => `p${++n}`)
}

describe('the places that are shown', () => {
  it('are the old ones that are neither kept nor manual, with ids of their own', () => {
    const preview = store().make(
      'spring',
      input({
        sources: [
          source(
            'sub/a.txt',
            look([
              place(),
              place({ current: true, now: '', edit: undefined }),
              place({ kept: true }),
              place({ manual: 'formula', edit: undefined, where: { area: 'formula' } }),
              place({ tier: 'check', reason: 'no-weekday', ...at('u2', 0, 4) }),
            ]),
            { open: true },
          ),
        ],
        references: 3,
      }),
    )
    expect(preview).toMatchObject({ status: 'ok', references: 3, unread: [], askShort: [] })
    const [document] = preview.documents
    expect(document).toMatchObject({ path: 'sub/a.txt', name: 'a.txt', open: true, kept: 1 })
    expect(document!.places.map(({ tier, reason }) => [tier, reason])).toEqual([
      ['sure', undefined],
      ['check', 'no-weekday'],
    ])
    expect(new Set(document!.places.map(({ id }) => id)).size).toBe(2)
    expect(document!.places[0]).not.toHaveProperty('edit')
    expect(document!.manual).toEqual([
      {
        sharedId: 'date',
        where: { area: 'formula' },
        before: 'On ',
        was: '3/13',
        after: '',
        why: 'formula',
      },
    ])
  })

  it('leave out a document with nothing to say, and name one that could not be read', () => {
    const preview = store().make(
      'spring',
      input({
        sources: [
          source('current.txt', look([place({ current: true, now: '', edit: undefined })])),
          source('locked.docx', null, { refused: 'password' }),
          source('typing.txt', look([place()]), { refused: 'unsaved' }),
          source('left.txt', look([place({ kept: true })])),
        ],
      }),
    )
    expect(preview.unread).toEqual([{ path: 'locked.docx', why: 'password' }])
    expect(preview.documents.map(({ path, refused }) => [path, refused])).toEqual([
      ['typing.txt', 'unsaved'],
      ['left.txt', undefined],
    ])
  })

  it('name each other where only one of them can be ticked', () => {
    const preview = store().make(
      'spring',
      input({
        sources: [
          source(
            'a.txt',
            look([
              place({ tier: 'check', reason: 'two-items', others: ['end'], ...at('u1', 3, 7) }),
              place({
                sharedId: 'hall',
                tier: 'check',
                reason: 'two-items',
                ...at('u1', 3, 7),
              }),
              place({ ...at('u1', 7, 9) }),
              place({ ...at('u1', 8, 12) }),
              place({ ...at('u2', 3, 7) }),
            ]),
          ),
        ],
      }),
    )
    const places = preview.documents[0]!.places
    const ids = places.map(({ id }) => id)
    expect(places.map(({ rivals }) => rivals)).toEqual([
      [ids[1]],
      [ids[0]],
      [ids[3]],
      [ids[2]],
      undefined,
    ])
  })

  it('let the date and the time of one cell be ticked together, but not two dates', () => {
    const typed = (sharedId: string, edit: object) =>
      place({ sharedId, edit: { typed: { unitId: 'c', ...edit } } })
    const preview = store().make(
      'spring',
      input({
        sources: [
          source(
            'a.xlsx',
            look([
              typed('date', { date: '2027-03-21' }),
              typed('hall', { time: '13:30' }),
              typed('end', { date: '2027-03-22' }),
            ]),
          ),
        ],
      }),
    )
    const [date, time, end] = preview.documents[0]!.places
    expect(date!.rivals).toEqual([end!.id])
    expect(time!.rivals).toBeUndefined()
  })

  it('ask for a short form once, when an old one has none to become', () => {
    const hall: StoredSharedItem = {
      ...HALL,
      was: [{ value: 'Old Mill' }, { value: 'Town Hall, second floor', short: 'Town Hall' }],
    }
    const short = place({
      sharedId: 'hall',
      held: 'Town Hall, second floor',
      tier: 'check',
      reason: 'no-short',
    })
    const sources = [source('a.txt', look([short, { ...short, ...at('u9', 0, 1) }]))]
    const shown = store().make('spring', input({ sources, shared: [DATE, hall] }))
    expect(shown.askShort).toEqual([{ sharedId: 'hall', short: 'Town Hall' }])
    const answered = { ...hall, short: 'Center' }
    expect(store().make('spring', input({ sources, shared: [answered] })).askShort).toEqual([])
  })

  it('show five near misses of a document and count the rest', () => {
    const near = (sharedId: string, text: string): LookNear => ({
      sharedId,
      where: { area: 'body' },
      before: '',
      text,
      after: '',
    })
    const misses = Array.from({ length: 7 }, (_, i) => near('date', `miss ${i}`))
    const sources = [source('a.txt', look([], { near: [near('hall', 'other'), ...misses] }))]
    const all = store().make('spring', input({ sources })).documents[0]!
    expect(all.near.shown.map(({ text }) => text)).toEqual([
      'other',
      'miss 0',
      'miss 1',
      'miss 2',
      'miss 3',
    ])
    expect(all.near.more).toBe(3)
  })
})

describe('narrowing', () => {
  it('to some items shows theirs only, also a place that stands for two', () => {
    const sources = [
      source(
        'a.txt',
        look([
          place(),
          place({ sharedId: 'hall', ...at('u2', 0, 4) }),
          place({ others: ['hall'], ...at('u3', 0, 4) }),
          place({ kept: true }),
          place({ manual: 'code', edit: undefined }),
        ]),
      ),
    ]
    const only = store().make('spring', input({ sources, only: ['hall'] })).documents[0]!
    expect(only.places.map(({ sharedId }) => sharedId)).toEqual(['hall', 'date'])
    expect(only).toMatchObject({ kept: 0, manual: [] })
  })
})

describe('remembering', () => {
  it('keeps the last few of a project and answers no other project', () => {
    const previews = store()
    const made = Array.from(
      { length: PREVIEWS_REMEMBERED + 1 },
      () =>
        previews.make('spring', input({ sources: [source('a.txt', look([place()]))] })).previewId,
    )
    previews.make('autumn', input({}))
    expect(previews.get('spring', made[0]!)).toBeNull()
    expect(previews.get('spring', made[1]!)).not.toBeNull()
    expect(previews.get('autumn', made[1]!)).toBeNull()
    expect(previews.get('spring', 'no such')).toBeNull()
  })

  it('ends with the project’s tab', () => {
    const previews = store()
    const [spring, autumn] = [
      previews.make('spring', input({})).previewId,
      previews.make('autumn', input({})).previewId,
    ]
    previews.forget('spring')
    expect(previews.get('spring', spring)).toBeNull()
    expect(previews.get('autumn', autumn)).not.toBeNull()
  })
})
