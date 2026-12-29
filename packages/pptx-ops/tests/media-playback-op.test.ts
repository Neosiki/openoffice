import { describe, expect, it } from 'vitest'
import {
  createBlankPptx,
  elementSpid,
  getMediaPlayback,
  getMediaStart,
  openPptx,
} from '@genoffice/pptx-engine'
import { runTxn } from '../src/ops'

const OFFSET = { x: 0, y: 0, cx: 1000000, cy: 1000000 }

async function withMedia(kind: 'video' | 'audio') {
  const opened = await openPptx(await createBlankPptx())
  const r = runTxn(opened, {
    ops: [
      {
        op: 'addMedia',
        target: { slide: 0 },
        kind,
        ext: kind === 'video' ? 'mp4' : 'mp3',
        bytes: new Uint8Array([1, 2, 3]),
        offset: OFFSET,
      },
    ],
  })
  const el = r.records![0]!.created![0]!
  const slide = opened.deck.slides[0]!
  const spid = elementSpid(slide.elements.find((e) => e.id === el)!)!
  const run = (fields: Record<string, unknown>) =>
    runTxn(opened, { ops: [{ op: 'setMediaPlayback', target: { slide: 0, el }, ...fields }] })
  return { opened, slide, spid, run }
}

describe('setMediaPlayback', () => {
  it('new media wait for a click on themselves, as PowerPoint writes them', async () => {
    const { slide, spid } = await withMedia('video')
    expect(getMediaStart(slide, spid)).toBe('whenClicked')
    expect(slide.bodySuffix).toContain('cmd="togglePause"')
    expect(slide.bodySuffix).toContain('<p:video>')
  })

  it('makes a sound the music of the whole deck', async () => {
    const { slide, spid, run } = await withMedia('audio')
    expect(run({ start: 'auto', loop: true, hideWhenStopped: true, slides: 999 }).applied).toBe(
      true,
    )
    expect(getMediaStart(slide, spid)).toBe('auto')
    expect(getMediaPlayback(slide, spid)).toMatchObject({
      loop: true,
      hideWhenStopped: true,
      slides: 999,
      volume: 0.8,
    })
  })

  it.each([
    [{ volume: 2 }, 'volume'],
    [{ start: 'later' }, 'start'],
    [{ trimStartMs: -1 }, 'trimStartMs'],
    [{ slides: 0 }, 'slides'],
    [{ loop: 'yes' }, 'loop'],
    [{ fullScreen: true }, 'fullScreen'],
    [{}, 'at least one'],
  ])('refuses %j', async (fields, says) => {
    const { run, slide } = await withMedia('audio')
    const body = slide.bodySuffix
    const r = run(fields)
    expect(r.applied).toBe(false)
    expect(JSON.stringify(r)).toContain(says)
    expect(slide.bodySuffix).toBe(body)
  })
})
