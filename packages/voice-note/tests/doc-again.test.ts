/**
 * "Transcribe again" and what a person does with it: until the new text is in a file, the old one
 * is there to go back to, whatever happens in between. The app is ended after each thing it writes.
 */
import { describe, expect, it, vi } from 'vitest'

import {
  draftOf,
  mergeSpeakers,
  NoteDoc,
  replaceTurnText,
  withRedo,
  type NoteHost,
  type VoiceNote,
} from '../src/index'
import { Computer, forever, PATH, rest, tell } from './computer'
import { piece, start, voices } from './heard-helpers'

// An end for what never comes, not a measure: each of these runs a note many times.
vi.setConfig({ testTimeout: 60_000 })

const said = (note: VoiceNote): string => note.transcript.turns.map(({ text }) => text).join(' ')
const OLD = '하나. 둘.'
const NEW = 'wrong. language.'

/** An app that can be ended: from then on nothing it does reaches the disk. */
class Ended extends Computer {
  /** How many more things it writes. */
  left = Infinity
  written = 0
  override host(): NoteHost {
    const host = super.host()
    const died = () => {
      this.written++
      return this.left-- <= 0
    }
    const ending = <T extends object>(parts: T, names: readonly string[]): T =>
      Object.fromEntries(
        Object.entries(parts).map(([name, part]) => [
          name,
          names.includes(name)
            ? (...args: unknown[]) =>
                died()
                  ? name === 'writeNote'
                    ? undefined
                    : new Promise(() => {})
                  : (part as (...args: unknown[]) => unknown)(...args)
            : part,
        ]),
      ) as T
    return {
      ...host,
      files: ending(host.files, ['write']),
      folders: ending(host.folders, [
        ...['create', 'writeNote', 'addHeard', 'removeHeard', 'adoptRedo', 'writeDraft'],
        ...['removeDraft', 'removeText', 'soundIsSaved'],
      ]),
    }
  }
  /** What is on the disk now, seen by an app that is started anew. */
  async openedAgain(): Promise<NoteDoc> {
    await rest()
    this.left = Infinity
    return this.open()
  }
}

interface Case {
  /** The note has a file with the old text in it. */
  saved: boolean
  /** Another recording was added, and written down as well. */
  added?: boolean
}
const CASES: [string, Case][] = [
  ['without a file', { saved: false }],
  ['with a file', { saved: true }],
  ['with a recording that was added', { saved: false, added: true }],
  ['with a file, and a recording that was added', { saved: true, added: true }],
]
const lengthOf = ({ added }: Case) => (added ? 20_000 : 10_000)
const oldOf = ({ added }: Case) => (added ? `${OLD} ${OLD}` : OLD)
const newOf = ({ added }: Case) => (added ? `${NEW} ${NEW}` : NEW)

const words = (first: string, second: string, whole: number) =>
  Array.from({ length: whole / 10_000 }, (_, i) => i * 10_000)
    .map((at) => `${first}@${at}-${at + 4900} ${second}@${at + 5000}-${at + 9900}`)
    .join(' ')

/** A note that was written down, and then again; the page has all of it and has not said so yet. */
async function heardAgain(of: Case, compares = false) {
  const computer = new Ended()
  if (!compares) computer.cannotCompare = true
  computer.words = (order, told) => {
    const again = order.file === 'redo.json'
    const whole = order.durationMs
    const run = again ? 'again' : `run${order.fromMs}`
    const speaking = voices(words('1', '2', whole))
    const text = again ? words('wrong.', 'language.', whole) : words('하나.', '둘.', whole)
    const from = again ? 0 : order.fromMs
    const inside = text.split(' ').filter((word) => Number(/@(\d+)/.exec(word)![1]) >= from)
    return tell(told, [start(run, from), speaking, piece(from, whole, inside.join(' '))])
  }
  let doc = await computer.open()
  doc.goOn()
  await rest()
  if (of.saved) await doc.save(draftOf(doc.saved), PATH)
  if (of.added) {
    await doc.recordMore((onto) => {
      const createdAt = '2026-12-21T06:00:00.000Z'
      computer.folders.set('more', {
        note: { ...onto, kind: 'append', createdAt, savedPath: null },
      })
      return Promise.resolve('more')
    })
    await doc.reload()
    doc.goOn()
  }
  await rest()
  expect(said(doc.now)).toBe(oldOf(of))
  await doc.close()
  doc = await computer.open()
  doc.goOn()
  await rest()
  await doc.hearAgain('en')
  await vi.waitFor(() => expect(doc.redo?.nextMs).toBe(lengthOf(of)))
  await rest()
  const old = doc.now
  const taken = withRedo(old, doc.redo!)
  expect(said(taken)).toBe(newOf(of))
  return { computer, doc, old, taken }
}
type Page = Awaited<ReturnType<typeof heardAgain>>

/** What a page does as soon as it has all of a redo. Whatever the person does next comes after it. */
const taking = (doc: NoteDoc): void =>
  void doc.keepDraft(draftOf(withRedo(doc.now, doc.redo!)), true)

const GIVEN_UP: [string, (page: Page) => Promise<unknown>][] = [
  ['undone at once', ({ doc }) => (taking(doc), doc.dropDraft())],
  ['not saved, at once', ({ doc }) => (taking(doc), doc.close())],
  [
    'undone later',
    async ({ doc, taken }) => {
      await doc.keepDraft(draftOf(taken), true)
      doc.goOn()
      await doc.dropDraft()
    },
  ],
  [
    'not saved, later',
    async ({ doc, taken }) => {
      await doc.keepDraft(draftOf(taken), true)
      await doc.close()
    },
  ],
  [
    'undone to a text with corrections, which is not saved',
    async ({ doc, old, taken }) => {
      await doc.keepDraft(draftOf(taken), true)
      const id = old.transcript.turns[0]!.id
      await doc.keepDraft(draftOf(replaceTurnText(old, id, '하나!')), true)
      expect(said(doc.now)).toContain('하나!')
      await doc.close()
    },
  ],
]

describe.each(CASES)('a text heard again, of a note %s', (_, of) => {
  it.each(GIVEN_UP)('is gone for good when it is %s', async (_how, giveUp) => {
    const page = await heardAgain(of)
    await giveUp(page)
    await rest()
    if (page.computer.folders.size > 0) await page.doc.close()
    const next = await page.computer.openedAgain()
    expect([said(next.now), next.edited, next.redo]).toEqual([oldOf(of), null, null])
  })

  // With an added recording the same is done, only in another folder: the last ones tell enough.
  const dying = of.added ? GIVEN_UP.slice(-2) : GIVEN_UP
  it.each(dying)('leaves the old one wherever the app dies: %s', async (_how, giveUp) => {
    for (let after = 0, died = true; died; after++) {
      const page = await heardAgain(of)
      const { computer } = page
      computer.left = after
      const work = giveUp(page).then(() => (died = false))
      await Promise.race([work, rest()])
      await rest()
      const next = await computer.openedAgain()
      expect([after, said(next.saved)]).toEqual([after, oldOf(of)])
      expect([oldOf(of), newOf(of)]).toContain(said(next.now).replace('하나!', '하나.'))
      // Asked whether to bring it back, the person says no.
      if (next.edited) await next.dropDraft()
      // Nobody has said anything about one that was not even kept.
      if (next.redo) {
        next.goOn()
        taking(next)
      }
      await next.close()
      const last = await computer.openedAgain()
      expect([said(last.now), last.edited, last.redo]).toEqual([oldOf(of), null, null])
      expect(after).toBeLessThan(40)
    }
  })

  it('is the note’s text once it is saved, and never without a text before', async () => {
    for (let after = 0, died = true; died; after++) {
      const { computer, doc, taken } = await heardAgain(of)
      await doc.keepDraft(draftOf(taken), true)
      computer.left = after
      const work = doc.save(draftOf(taken), PATH, true).then(() => (died = false))
      await Promise.race([work, rest()])
      await rest()
      const next = await computer.openedAgain()
      // Whichever is asked for, the file or what lies beside it, nothing else comes out.
      expect(said(next.now)).toBe(newOf(of))
      expect([oldOf(of), newOf(of)]).toContain(said(next.saved))
      expect(next.redo).toBeNull()
      if (!died) expect([said(next.saved), next.edited]).toEqual([newOf(of), null])
      expect(after).toBeLessThan(40)
    }
  })

  it('leaves the old one to be saved after an undo', async () => {
    const { computer, doc, old, taken } = await heardAgain(of)
    await doc.keepDraft(draftOf(taken), true)
    await doc.save(draftOf(old), PATH, true)
    await doc.close()
    expect(said(await computer.inFile())).toBe(oldOf(of))
    const next = await computer.openedAgain()
    expect([said(next.now), next.edited, next.redo]).toEqual([oldOf(of), null, null])
    expect(computer.folders.size).toBe(0)
  })

  it('comes back with the changes after a crash, and is not taken twice', async () => {
    const { computer, doc, taken } = await heardAgain(of)
    const corrected = replaceTurnText(taken, taken.transcript.turns[0]!.id, 'right.')
    await doc.keepDraft(draftOf(corrected), true)
    await doc.close({ keepDrafts: true })
    const next = await computer.openedAgain()
    expect(said(next.now)).toBe(newOf(of).replace('wrong.', 'right.'))
    expect(next.redo).toBeNull()
    expect(next.heardNow?.run).toBe('again')
    await next.save(draftOf(next.now), PATH)
    await next.close()
    expect(said(await computer.inFile())).toBe(newOf(of).replace('wrong.', 'right.'))
    expect(computer.folders.size).toBe(0)
  })
})

describe('a text heard again that no page has told of', () => {
  it.each<[string, (page: Page, changed: VoiceNote) => Promise<unknown>]>([
    [
      'another change is undone',
      async ({ doc }, changed) => {
        await doc.keepDraft(draftOf(changed), false)
        await doc.dropDraft()
        await doc.close()
      },
    ],
    [
      'another change is undone at once',
      async ({ doc }) => {
        doc.dirty = true
        await doc.dropDraft()
        await doc.close()
      },
    ],
    [
      'another change is not saved',
      async ({ doc }) => {
        doc.dirty = true
        await doc.close()
      },
    ],
    [
      'the note is saved without it',
      async ({ doc, old }) => {
        await doc.save(draftOf(old), PATH)
        doc.dirty = false
        await doc.close()
      },
    ],
  ])('is still there when %s', async (_, happens) => {
    const page = await heardAgain({ saved: true })
    const id = page.old.transcript.turns[0]!.id
    await happens(page, replaceTurnText(page.old, id, '하나!'))
    const next = await page.computer.openedAgain()
    expect([said(next.now), next.edited]).toEqual([OLD, null])
    expect(said(withRedo(next.now, next.redo!))).toBe(NEW)
  })

  it('is none when nobody says a word, as before', async () => {
    const computer = new Computer()
    computer.words = (order, told) =>
      tell(told, [start(order.file), voices(''), piece(0, 10_000, '')])
    const doc = await computer.open()
    doc.goOn()
    await rest()
    await doc.save(draftOf(doc.saved), PATH)
    await doc.hearAgain('en')
    await vi.waitFor(() => expect(computer.orders).toHaveLength(2))
    await rest()
    expect(doc.redo).toBeNull()
    await doc.close()
    expect(computer.folders.size).toBe(0)
  })
})

describe('a recording that is added after a text was heard again', () => {
  const withMore = async () => {
    const page = await heardAgain({ saved: false })
    const { computer, doc, taken } = page
    await doc.keepDraft(draftOf(taken), true)
    await doc.recordMore((onto) => {
      const createdAt = '2026-12-21T06:00:00.000Z'
      computer.folders.set('more', {
        note: { ...onto, kind: 'append', createdAt, savedPath: null },
      })
      return Promise.resolve('more')
    })
    await doc.reload()
    return page
  }

  it('keeps the text the person saw, and saves it with the recording', async () => {
    const { computer, doc } = await withMore()
    expect(said(doc.now)).toBe(NEW)
    doc.goOn()
    await rest()
    expect(said(doc.now)).toBe(`${NEW} ${OLD}`)
    await doc.save(draftOf(doc.now), PATH)
    expect(said(await computer.inFile())).toBe(`${NEW} ${OLD}`)
  })

  it('goes back to the old one with [Don’t save], also once the recording is discarded', async () => {
    const { computer, doc } = await withMore()
    await doc.close()
    const next = await computer.openedAgain()
    expect([said(next.now), next.redo]).toEqual([OLD, null])
    await computer.host().folders.removeText('more')
    const last = await computer.openedAgain()
    expect([said(last.now), last.edited, last.redo]).toEqual([OLD, null, null])
  })

  it('is discarded alone', async () => {
    const { computer, doc } = await withMore()
    const host = computer.host()
    const discard = (name: string) => Promise.resolve(void computer.folders.delete(name))
    const again = await new NoteDoc({ ...host, folders: { ...host.folders, discard } }).load({
      session: 'first',
    })
    await doc.close({ keepDrafts: true })
    await again.discardRecording('more')
    expect([said(again.now), said(again.saved), again.redo]).toEqual([NEW, OLD, null])
    again.dirty = true
    await again.close()
    const last = await computer.openedAgain()
    expect([said(last.now), last.edited, last.redo]).toEqual([OLD, null, null])
  })
})

describe('the rest of a redo', () => {
  it('is turned down also when the disk did not take the draft that told of it', async () => {
    const { computer, doc, taken } = await heardAgain({ saved: true })
    const { folders } = doc['host']
    vi.spyOn(folders, 'writeDraft').mockRejectedValue(new Error('no space'))
    await expect(doc.keepDraft(draftOf(taken), true)).rejects.toThrow('no space')
    await doc.close()
    const next = await computer.openedAgain()
    expect([said(next.now), next.edited, next.redo]).toEqual([OLD, null, null])
  })

  it('asks who is one person when the old text is in no file only after the save', async () => {
    const { computer, doc, taken } = await heardAgain({ saved: false }, true)
    const before = computer.compared
    await doc.keepDraft(draftOf(taken), true)
    await rest()
    expect(computer.compared).toBe(before)
    computer.compare = (told) => tell(told, [{ kind: 'alike', groups: [[1, 2]] }])
    await doc.save(draftOf(taken), PATH, true)
    // As the app does once it is saved.
    doc.dirty = false
    await rest()
    expect(computer.compared).toBe(before + 1)
    expect((await computer.inFile()).transcript.alikeRuns).toContain('again')
  })

  it.each<[string, (page: Page) => Promise<unknown>]>([
    ['undone', ({ doc }) => doc.dropDraft()],
    ['undone, and that was saved', ({ doc, old }) => doc.save(draftOf(old), PATH)],
  ])('asks who is one person when it was %s, and redone', async (_, undo) => {
    const page = await heardAgain({ saved: true }, true)
    const { computer, doc, taken } = page
    // The person is faster than the engine.
    computer.compare = forever
    await doc.keepDraft(draftOf(taken), true)
    await rest()
    expect(computer.comparing).toBe(1)
    await undo(page)
    await rest()
    expect([said(doc.now), computer.comparing, computer.folders.size]).toEqual([OLD, 0, 0])

    computer.compare = (told) => tell(told, [{ kind: 'alike', groups: [[1, 2]] }])
    await doc.keepDraft(draftOf(taken), false)
    await rest()
    expect(doc.now.transcript.alikeRuns).toContain('again')
    // Asked once, whatever else is changed.
    const before = computer.compared
    await doc.keepDraft(draftOf(doc.now), false)
    await rest()
    expect(computer.compared).toBe(before)
    await doc.save(draftOf(doc.now), PATH)
    doc.dirty = false
    await doc.close()
    expect([said(await computer.inFile()), computer.folders.size]).toEqual([NEW, 0])
  })

  it('goes back to a text that was stopped halfway, which can be gone on with', async () => {
    const computer = new Computer()
    computer.cannotCompare = true
    computer.words = (order, told) =>
      order.file === 'redo.json'
        ? tell(told, [
            start('again'),
            voices('1@0-10000'),
            piece(0, 10_000, 'wrong.@0-4900 language.@5000-9900'),
          ])
        : order.known === 'nothing'
          ? tell(told, [start('run'), voices('1@0-10000'), piece(0, 5000, '하나.@0-4900')]).then(
              () => new Promise((done) => told.signal.addEventListener('abort', () => done())),
            )
          : tell(told, [piece(5000, 10_000, '둘.@5000-9900')])
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(said(doc.saved)).toBe('하나.'))
    await doc.stopHearing()
    await doc.hearAgain('en')
    await vi.waitFor(() => expect(doc.redo?.nextMs).toBe(10_000))
    await doc.keepDraft(draftOf(withRedo(doc.now, doc.redo!)), true)
    await doc.dropDraft()
    expect(doc.hearing.state).toEqual({ kind: 'stopped' })
    expect(said(doc.now)).toBe('하나.')
    await doc.goOnHearing()
    await vi.waitFor(() => expect(said(doc.now)).toBe(OLD))
  })

  it('does not take the text of the first for that of a second one that was undone', async () => {
    const { computer, doc, old, taken } = await heardAgain({ saved: false })
    await doc.keepDraft(draftOf(taken), true)
    computer.words = (_order, told) =>
      tell(told, [start('third'), voices('1@0-10000'), piece(0, 10_000, '셋째.@0-9900')])
    await doc.hearAgain('ja')
    await vi.waitFor(() => expect(doc.redo?.nextMs).toBe(10_000))
    await doc.keepDraft(draftOf(withRedo(taken, doc.redo!)), true)
    // Back to the text of the first, with something else changed in it.
    await doc.keepDraft(draftOf(mergeSpeakers(taken, 'again-s2', 'again-s1')), true)
    await doc.close({ keepDrafts: true })
    const next = await computer.openedAgain()
    expect([said(next.now), next.redo]).toEqual([NEW, null])
    expect(said(next.saved)).toBe(said(old))
  })
})
