import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  VOICE_PIECE_BYTES,
  type RecorderRequest,
  type RecorderStatus,
  type VoiceFolder,
} from '@genoffice/mobile-bridge/voice'
import {
  isLater,
  listenFrom,
  nextStrokeMs,
  pageWritten,
} from '../src/renderer/editors/pdf/features/recording/inkTimes'
import { oneSound } from '../src/renderer/editors/pdf/features/recording/oneSound'
import {
  PdfRecorder,
  RecorderBusy,
  type EndedRecording,
} from '../src/renderer/editors/pdf/features/recording/pdfRecorder'
import { RecordingClock } from '../src/renderer/editors/pdf/features/recording/recordingClock'
import { takeSound } from '../src/renderer/editors/pdf/features/recording/takeSound'
import type { DeskView, RecorderEnd } from '../src/renderer/editors/voice/host/recorder'

// ---- files as the recorder writes them (packages/voice-recorder/native/core/src/ogg.rs) ----------

const PRE_SKIP = 312
const FRAME = 960
const PER_PAGE = 25

/** The checksum of an Ogg page, a bit at a time: another way than the code under test goes. */
function crc(bytes: Uint8Array): number {
  let r = 0
  for (const byte of bytes) {
    r ^= byte << 24
    for (let i = 0; i < 8; i++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1
  }
  return r >>> 0
}

function page(
  serial: number,
  sequence: number,
  granule: number,
  flags: number,
  packets: Uint8Array[],
): Uint8Array {
  const table = packets.flatMap((p) => [
    ...Array<number>(Math.floor(p.length / 255)).fill(255),
    p.length % 255,
  ])
  const head = new Uint8Array(27)
  head.set(new TextEncoder().encode('OggS'))
  const view = new DataView(head.buffer)
  view.setUint8(5, flags)
  view.setBigUint64(6, BigInt(granule), true)
  view.setUint32(14, serial, true)
  view.setUint32(18, sequence, true)
  view.setUint8(26, table.length)
  const whole = Uint8Array.from([...head, ...table, ...packets.flatMap((p) => [...p])])
  new DataView(whole.buffer).setUint32(22, crc(whole), true)
  return whole
}

const together = (parts: readonly Uint8Array[]): Uint8Array =>
  Uint8Array.from(parts.flatMap((p) => [...p]))

/** 20 ms of one channel: the first byte says so, the others stand for the sound. */
const packet = (mark: number, size = 60): Uint8Array =>
  Uint8Array.from({ length: size }, (_, i) => (i === 0 ? 0x48 : (mark * 7 + i) & 0xff))

interface Made {
  pages: Uint8Array[]
  packets: Uint8Array[]
}

/** `samples` of sound; without `finished` the file ends as a crash leaves it. */
function recorded(serial: number, samples: number, finished = true, size = 60): Made {
  const count = Math.ceil((samples + (finished ? PRE_SKIP : 0)) / FRAME)
  const packets = Array.from({ length: count }, (_, i) => packet(serial * 1000 + i, size))
  const head = Uint8Array.from([
    ...new TextEncoder().encode('OpusHead'),
    ...[1, 1, PRE_SKIP & 0xff, PRE_SKIP >> 8, 0x80, 0xbb, 0, 0, 0, 0, 0],
  ])
  const tags = Uint8Array.from([
    ...new TextEncoder().encode('OpusTags'),
    1,
    0,
    0,
    0,
    0x78,
    0,
    0,
    0,
    0,
  ])
  const pages = [page(serial, 0, 0, 2, [head]), page(serial, 1, 0, 0, [tags])]
  for (let at = 0; at < count; at += PER_PAGE) {
    const some = packets.slice(at, at + PER_PAGE)
    const last = finished && at + PER_PAGE >= count
    const granule = last ? samples + PRE_SKIP : (at + some.length) * FRAME
    pages.push(page(serial, pages.length, granule, last ? 4 : 0, some))
  }
  return { pages, packets }
}

interface Read {
  flags: number
  granule: number
  serial: number
  sequence: number
  packets: Uint8Array[]
}

/** Every page of a file, which has nothing else in it and no page that is damaged. */
function read(file: Uint8Array): Read[] {
  const out: Read[] = []
  for (let at = 0; at < file.length;) {
    const view = new DataView(file.buffer, file.byteOffset + at)
    expect(new TextDecoder().decode(file.subarray(at, at + 4))).toBe('OggS')
    const table = file.subarray(at + 27, at + 27 + view.getUint8(26))
    let from = at + 27 + table.length
    const packets: Uint8Array[] = []
    let size = 0
    for (const n of table) {
      size += n
      if (n === 255) continue
      packets.push(file.slice(from, from + size))
      from += size
      size = 0
    }
    const whole = file.slice(at, from)
    new DataView(whole.buffer).setUint32(22, 0, true)
    expect(view.getUint32(22, true)).toBe(crc(whole))
    out.push({
      flags: view.getUint8(5),
      granule: Number(view.getBigUint64(6, true)),
      serial: view.getUint32(14, true),
      sequence: view.getUint32(18, true),
      packets,
    })
    at = from
  }
  return out
}

/** What holds for every file a player takes. */
function isOneStream(pages: readonly Read[]): void {
  expect(pages.map(({ sequence }) => sequence)).toEqual(pages.map((_, i) => i))
  expect(new Set(pages.map(({ serial }) => serial)).size).toBe(1)
  expect(pages.map(({ flags }) => flags)).toEqual(
    pages.map((_, i) => (i === 0 ? 2 : i === pages.length - 1 ? 4 : 0)),
  )
  let end = 0
  for (const [i, { granule, packets }] of pages.entries()) {
    if (i < 2) continue
    end += packets.length * FRAME
    // Only the last page may say less than it holds.
    if (i < pages.length - 1) expect(granule).toBe(end)
    else expect(end - granule).toBeLessThan(FRAME)
  }
}

describe('one sound out of the files of the recorder', () => {
  it('leaves a recording of one file as it is', () => {
    const file = together(recorded(1, 48_000 * 3 + 100).pages)
    const one = oneSound([file])
    expect(Buffer.from(one.bytes).equals(Buffer.from(file))).toBe(true)
    expect(one.durationMs).toBe(3_002)
  })

  it('writes several files one after the other, with every packet', () => {
    const [a, b, c] = [recorded(1, 48_000 * 2 + 5), recorded(2, 48_000), recorded(3, 30_000)]
    const one = oneSound([a, b, c].map(({ pages }) => together(pages)))
    const pages = read(one.bytes)
    isOneStream(pages)
    expect(pages.slice(2).flatMap(({ packets }) => packets)).toEqual(
      [a, b, c].flatMap(({ packets }) => packets),
    )
    // 2000.1 + 1000 + 625 ms, and at most 27 ms for each join
    expect(one.durationMs).toBeGreaterThanOrEqual(3_625)
    expect(one.durationMs).toBeLessThanOrEqual(3_625 + 2 * 27)
  })

  it('takes a file that a crash cut off within a page, and ends what follows it', () => {
    const a = together(recorded(1, 48_000 * 2, false).pages)
    const b = recorded(2, 48_000, false)
    const one = oneSound([a.subarray(0, a.length - 100), together(b.pages)])
    const pages = read(one.bytes)
    isOneStream(pages)
    // Four pages of half a second, of which the last is lost, and two more.
    expect(pages.length).toBe(2 + 3 + 2)
    expect(one.durationMs).toBe(Math.round((5 * 24_000 - PRE_SKIP) / 48))
  })

  it('passes a damaged page by, and keeps the time of what comes after it', () => {
    const { pages } = recorded(1, 48_000 * 2)
    pages[3] = pages[3]!.map((byte, i) => (i === 200 ? byte ^ 1 : byte))
    const got = read(oneSound([together(pages)]).bytes)
    expect(got.length).toBe(pages.length - 1)
    expect(got.map(({ sequence }) => sequence)).toEqual(got.map((_, i) => i))
    expect(got[2]!.granule).toBe(24_000)
    expect(got[3]!.granule).toBe(24_000 * 3)
  })

  it('reads packets of 255 bytes and more', () => {
    const [a, b] = [recorded(1, 9_600, true, 255), recorded(2, 9_600, true, 700)]
    const one = oneSound([together(a.pages), together(b.pages)])
    const got = read(one.bytes)
    isOneStream(got)
    expect(got.slice(2).flatMap(({ packets }) => packets)).toEqual([...a.packets, ...b.packets])
  })

  it('counts past the 32 bits of a day', () => {
    const { pages } = recorded(1, 48_000)
    const late = 48_000 * 3600 * 30
    const file = [pages[0]!, pages[1]!, page(1, 2, late, 0, [packet(1)])]
    const one = oneSound([together(file), together(pages)])
    expect(read(one.bytes).map(({ granule }) => granule)).toEqual([
      0,
      0,
      late,
      late + 24_000,
      late + 48_000,
      late + 48_000 + PRE_SKIP,
    ])
    expect(one.durationMs).toBe(30 * 3_600_000 + 1_000)
  })

  it('refuses what the recorder did not write', () => {
    expect(() => oneSound([])).toThrow('no sound')
    expect(() => oneSound([new TextEncoder().encode('OggS is a word here')])).toThrow('no sound')
    const spread = page(1, 0, 0, 2, [packet(1)])
    spread[5] = 1
    new DataView(spread.buffer).setUint32(22, 0, true)
    new DataView(spread.buffer).setUint32(22, crc(spread), true)
    expect(() => oneSound([spread])).toThrow('not a file of the recorder')
  })

  it('knows the pages of a file another program wrote', () => {
    const fixtures = join(__dirname, '../../../packages/voice-recorder/native/core/tests/fixtures')
    const file = new Uint8Array(readFileSync(join(fixtures, 'other.opus')))
    const one = oneSound([file])
    expect(one.bytes.length).toBe(file.length)
    expect(one.durationMs).toBeGreaterThan(1_000)
  })
})

describe('taking the sound out of the work folder', () => {
  const folder = (sounds: VoiceFolder['sounds']): VoiceFolder => ({
    name: 'abc',
    createdMs: 0,
    note: null,
    soundBytes: 1,
    sounds,
    finishedMs: 1,
  })
  const bridgeWith = (files: Record<string, Uint8Array>) => {
    const asked: string[] = []
    return {
      asked,
      folders: () =>
        Promise.resolve([
          folder(Object.entries(files).map(([file, { length: size }]) => ({ file, size }))),
        ]),
      bytes: (path: string, at: number, length: number) => {
        asked.push(`${path} ${at}+${length}`)
        const file = files[path.replace('voice/sessions/abc/', '')]!
        return Promise.resolve(file.slice(at, at + length))
      },
    }
  }

  it('puts the files in the order they were recorded in', async () => {
    const [a, b] = [recorded(1, 48_000), recorded(2, 24_000)]
    const bridge = bridgeWith({
      'audio/0002.opus': together(b.pages),
      'audio/0001.opus': together(a.pages),
      'audio/0001.damaged': Uint8Array.of(1, 2, 3),
    })
    const one = await takeSound(bridge, 'abc')
    expect(
      read(one!.bytes)
        .slice(2)
        .flatMap((p) => p.packets),
    ).toEqual([...a.packets, ...b.packets])
    expect(bridge.asked.map((a) => a.split(' ')[0])).toEqual([
      'voice/sessions/abc/audio/0001.opus',
      'voice/sessions/abc/audio/0002.opus',
    ])
  })

  it('asks for a long file in pieces', async () => {
    // Pages of random size, so that a piece ends within one.
    const { pages, packets } = recorded(1, 48_000 * 60, true, 610)
    const file = together(pages)
    expect(file.length).toBeGreaterThan(VOICE_PIECE_BYTES)
    const bridge = bridgeWith({ 'audio/0001.opus': file })
    const one = await takeSound(bridge, 'abc')
    expect(bridge.asked.length).toBe(2)
    expect(one!.durationMs).toBe(60_000)
    expect(Buffer.from(one!.bytes).equals(Buffer.from(file))).toBe(true)
    expect(packets.length).toBeGreaterThan(3_000)
  })

  it('says when there is no sound', async () => {
    expect(await takeSound(bridgeWith({}), 'abc')).toBeNull()
    expect(await takeSound(bridgeWith({}), 'other')).toBeNull()
    const empty = together(recorded(1, 0).pages.slice(0, 2))
    expect(await takeSound(bridgeWith({ 'audio/0001.opus': empty }), 'abc')).toBeNull()
  })
})

describe('the time of the recording', () => {
  it('goes on between two answers, and takes the one that was the least late', () => {
    const clock = new RecordingClock()
    expect(clock.read(1_000)).toBeNull()
    // It began at 1 000. These are 180, 40 and 260 ms late.
    clock.tell(20, true, 1_200)
    clock.tell(360, true, 1_400)
    clock.tell(340, true, 1_600)
    expect(clock.read(1_600)).toBeGreaterThan(550)
    expect(clock.read(1_600)).toBeLessThanOrEqual(560)
    expect(clock.read(2_000)! - clock.read(1_600)!).toBeLessThanOrEqual(400)
  })

  it('stands still in a pause, and never goes back', () => {
    const clock = new RecordingClock()
    clock.tell(5_000, true, 10_000)
    expect(clock.read(10_300)).toBe(5_300)
    // It was a little ahead of what was recorded in the end.
    clock.tell(5_250, false, 10_400)
    expect(clock.read(12_000)).toBeNull()
    clock.tell(5_250, true, 60_000)
    expect(clock.read(60_010)).toBe(5_300)
    expect(clock.read(60_100)).toBe(5_350)
  })

  it('follows a recorder whose clock is slower than that of the device', () => {
    const clock = new RecordingClock()
    let worst = 0
    // Ten hours, with a clock that loses 0.3 s an hour and answers that are up to 200 ms late.
    for (let now = 0; now < 36_000_000; now += 200) {
      const real = now * (1 - 0.3 / 3_600)
      const late = (now / 200) % 7 === 0 ? 10 : 200
      clock.tell(Math.max(0, real - late), true, now)
      worst = Math.max(worst, Math.abs(clock.read(now)! - real))
    }
    expect(worst).toBeLessThan(210)
  })
})

describe('ink while its recording is listened to', () => {
  const ink = [
    { pageIndex: 0, recorded: { id: 'r', ms: 1_000 } },
    { pageIndex: 0, recorded: { id: 'r', ms: 5_000 } },
    { pageIndex: 2, recorded: { id: 'r', ms: 9_000 } },
    { pageIndex: 1, recorded: { id: 'other', ms: 200 } },
    { pageIndex: 1 },
  ]

  it('is faint until its time comes, and only in its own recording', () => {
    expect(ink.map((i) => isLater(i, 'r', 5_000))).toEqual([false, false, true, false, false])
    expect(ink.map((i) => isLater(i, 'other', 0))).toEqual([false, false, false, true, false])
  })

  it('tells when the next stroke comes', () => {
    expect(nextStrokeMs(ink, 'r', 0)).toBe(1_000)
    expect(nextStrokeMs(ink, 'r', 1_000)).toBe(5_000)
    expect(nextStrokeMs(ink, 'r', 9_000)).toBeNull()
  })

  it('is listened to from a little before it was written', () => {
    expect(listenFrom(ink[1]!)).toEqual({ id: 'r', ms: 3_000 })
    expect(listenFrom(ink[0]!)).toEqual({ id: 'r', ms: 0 })
    expect(listenFrom(ink[4]!)).toBeNull()
  })

  it('says which page was written on', () => {
    expect([0, 1_000, 8_999, 9_000].map((ms) => pageWritten(ink, 'r', ms))).toEqual([null, 0, 0, 2])
  })
})

describe('recording into a document', () => {
  /** The recorder of the voice notes, as far as it is used here. */
  function setUp() {
    let now = 1_000
    const status = (state: RecorderStatus['state'], durationMs: number): RecorderStatus => ({
      state,
      durationMs,
      saving: false,
      level: 0,
      noSound: false,
      microphone: null,
      openGap: null,
      confirmFromMs: null,
      notices: [],
    })
    const listeners = new Set<() => void>()
    const endings = new Set<(session: string, why: RecorderEnd | null) => void>()
    const watch = vi.fn(() => () => void watching.pop())
    const watching: number[] = []
    const files: Record<string, Uint8Array> = {}
    const desk = {
      view: { known: true, recorder: null, live: null } as DeskView,
      look: () => Promise.resolve(),
      begin: vi.fn(() => {
        desk.view = {
          ...desk.view,
          live: { session: 'abc', status: null, appendFromMs: 0, items: [] },
        }
        return Promise.resolve('abc')
      }),
      send: vi.fn((_: RecorderRequest) => Promise.resolve()),
      subscribe: (hear: () => void) => {
        listeners.add(hear)
        return () => listeners.delete(hear)
      },
      onEnded: (hear: (session: string, why: RecorderEnd | null) => void) => {
        endings.add(hear)
        return () => endings.delete(hear)
      },
      watch: () => {
        watching.push(1)
        return watch()
      },
    }
    const discard = vi.fn((_: string) => Promise.resolve())
    const folders = {
      list: () =>
        Promise.resolve([
          {
            name: 'abc',
            createdMs: 0,
            note: null,
            soundBytes: 1,
            sounds: Object.entries(files).map(([file, { length: size }]) => ({ file, size })),
            finishedMs: 1,
          },
        ]),
    }
    const ends: EndedRecording[] = []
    const bridge = {
      folders: folders.list,
      bytes: (path: string, at: number, length: number) =>
        Promise.resolve(files[path.replace('voice/sessions/abc/', '')]!.slice(at, at + length)),
    }
    const voice = {
      desk,
      folders: { discard },
      bridge,
      newRecording: (language: string) => ({ kind: 'recording', language }),
    }
    const recorder = new PdfRecorder(
      voice as unknown as ConstructorParameters<typeof PdfRecorder>[0],
      (end) => ends.push(end),
      () => '3/4 물리: 관성',
      () => now,
    )
    return {
      recorder,
      desk,
      discard,
      ends,
      files,
      watching,
      listening: () => listeners.size + endings.size,
      at: (ms: number) => void (now = ms),
      says: (state: RecorderStatus['state'], durationMs: number) => {
        desk.view = {
          ...desk.view,
          live: { ...desk.view.live!, status: status(state, durationMs) },
        }
        for (const hear of [...listeners]) hear()
      },
      stops: async (session = 'abc', why: RecorderEnd | null = null) => {
        desk.view = { ...desk.view, live: null }
        for (const hear of [...endings]) hear(session, why)
        await vi.waitFor(() => expect(recorder.view.state).toBe('off'))
      },
    }
  }

  it('tells the time of a stroke while it records, and not in a pause', async () => {
    const { recorder, says, at, watching } = setUp()
    expect(recorder.stamp()).toBeNull()
    await recorder.begin()
    expect(recorder.view).toEqual({ state: 'starting' })
    expect(watching).toHaveLength(1)
    expect(recorder.stamp()).toBeNull()
    says('recording', 200)
    at(1_300)
    expect(recorder.stamp()).toEqual({ id: 'abc', ms: 500 })
    says('paused', 480)
    expect(recorder.view).toEqual({ state: 'paused', id: 'abc', durationMs: 480 })
    expect(recorder.stamp()).toBeNull()
    says('waiting-microphone', 480)
    expect(recorder.view.state).toBe('held')
  })

  it('puts the sound into the document when it ends, and keeps its copy until that is saved', async () => {
    const { recorder, says, stops, ends, files, discard, desk, watching } = setUp()
    await recorder.begin()
    says('recording', 200)
    await recorder.send({ type: 'finish' })
    expect(desk.send).toHaveBeenCalledWith({ type: 'finish' })
    files['audio/0001.opus'] = together(recorded(1, 48_000).pages)
    await stops()
    expect(ends).toHaveLength(1)
    expect(ends[0]).toMatchObject({
      failed: false,
      why: null,
      recording: {
        id: 'abc',
        name: '3/4 물리: 관성',
        fileName: '3-4 물리- 관성.opus',
        mime: 'audio/ogg',
        durationMs: 1_000,
      },
    })
    expect(watching).toHaveLength(0)
    expect(recorder.stamp()).toBeNull()
    expect(discard).not.toHaveBeenCalled()
    await recorder.saved(['other'])
    expect(discard).not.toHaveBeenCalled()
    await recorder.saved(['other', 'abc'])
    await recorder.saved(['abc'])
    expect(discard.mock.calls).toEqual([['abc']])
  })

  it('lets go of what was recorded when the document is closed without it', async () => {
    const { recorder, says, stops, files, discard, listening } = setUp()
    await recorder.begin()
    says('recording', 200)
    files['audio/0001.opus'] = together(recorded(1, 48_000).pages)
    await stops()
    await recorder.close()
    expect(discard.mock.calls).toEqual([['abc']])
    expect(listening()).toBe(0)
  })

  it('leaves the sound to the voice notes when it cannot be read', async () => {
    const { recorder, says, stops, ends, files, discard } = setUp()
    await recorder.begin()
    says('recording', 200)
    files['audio/0001.opus'] = new Uint8Array(500)
    const why: RecorderEnd = { type: 'finished', reason: 'disk', complete: false }
    await stops('abc', why)
    expect(ends).toEqual([{ recording: null, failed: true, why }])
    await recorder.close()
    expect(discard).not.toHaveBeenCalled()
  })

  it('keeps nothing of a recording without sound', async () => {
    const { recorder, says, stops, ends, discard } = setUp()
    await recorder.begin()
    says('recording', 0)
    await stops()
    expect(ends).toEqual([{ recording: null, failed: false, why: null }])
    expect(discard.mock.calls).toEqual([['abc']])
  })

  it('does not take over the recording of a voice note', async () => {
    const { recorder, desk, stops, ends } = setUp()
    desk.view = {
      ...desk.view,
      live: { session: 'note', status: null, appendFromMs: 0, items: [] },
    }
    await expect(recorder.begin()).rejects.toBeInstanceOf(RecorderBusy)
    expect(desk.begin).not.toHaveBeenCalled()
    expect(recorder.view).toEqual({ state: 'off' })
    await stops('note')
    expect(ends).toEqual([])
  })

  it('is off again when the recorder refuses, and can be asked anew', async () => {
    const { recorder, desk } = setUp()
    desk.begin.mockRejectedValueOnce(new Error('denied'))
    await expect(recorder.begin()).rejects.toThrow('denied')
    expect(recorder.view).toEqual({ state: 'off' })
    await recorder.begin()
    expect(recorder.view).toEqual({ state: 'starting' })
  })
})
