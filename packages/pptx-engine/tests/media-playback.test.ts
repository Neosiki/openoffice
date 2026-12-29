import { describe, expect, it } from 'vitest'
import {
  addMedia,
  addElement,
  createBlankPptx,
  elementSpid,
  getMediaPlayback,
  getMediaStart,
  getSlideAnimations,
  openPptx,
  savePptx,
  setMediaPlayback,
  setMediaStart,
  setSlideAnimations,
  type OpenedPptx,
  type PictureElement,
} from '../src/index'

const RECT = { x: 0, y: 0, cx: 1000000, cy: 1000000 }
const at = (deck: OpenedPptx, id?: string): PictureElement =>
  deck.deck.slides[0]!.elements.find((e) =>
    id ? e.id === id : e.type === 'picture' && e.media,
  ) as PictureElement

async function deckWith(kind: 'video' | 'audio') {
  const deck = await openPptx(await createBlankPptx())
  const added = addMedia(deck, 0, {
    kind,
    bytes: new Uint8Array([1, 2, 3]),
    ext: kind === 'video' ? 'mp4' : 'mp3',
    offset: RECT,
  })!
  const el = at(deck, added.elementId)
  return { deck, slide: deck.deck.slides[0]!, el, spid: elementSpid(el)! }
}
const reopen = async (deck: OpenedPptx) => {
  const again = await openPptx(await savePptx(deck))
  const el = at(again)
  return { deck: again, slide: again.deck.slides[0]!, el, spid: elementSpid(el)! }
}
const node = (body: string): string =>
  /<p:(video|audio)\b[^>]*>[\s\S]*?<\/p:\1>/.exec(body)?.[0] ?? ''

describe('media playback options', () => {
  it('writes what PowerPoint writes for each option, and reads it back', async () => {
    const { deck, slide, el } = await deckWith('video')
    const asked = {
      volume: 0.25,
      muted: true,
      loop: true,
      rewind: true,
      hideWhenStopped: true,
      fullScreen: true,
      trimStartMs: 300,
      trimEndMs: 700,
      fadeInMs: 250,
      fadeOutMs: 400,
    }
    expect(setMediaPlayback(deck, slide, el, asked)).toBe(true)
    expect(node(slide.bodySuffix)).toMatch(/^<p:video fullScrn="1">/)
    const media = /<p:cMediaNode[^>]*>/.exec(node(slide.bodySuffix))![0]
    for (const attr of ['vol="25000"', 'mute="1"', 'showWhenStopped="0"'])
      expect(media).toContain(attr)
    expect(/<p:cTn[^>]*>/.exec(node(slide.bodySuffix))![0]).toMatch(
      /repeatCount="indefinite".*fill="remove"|fill="remove".*repeatCount="indefinite"/,
    )
    expect(el.anchor.originalXml).toContain(
      '<p14:trim st="300" end="700"/><p14:fade in="250" out="400"/></p14:media>',
    )
    const back = await reopen(deck)
    expect(getMediaPlayback(back.slide, back.spid)).toEqual({ ...asked, slides: 1 })
  })

  it('leaves half volume and the other defaults out of the file', async () => {
    const { deck, slide, el, spid } = await deckWith('video')
    setMediaPlayback(deck, slide, el, { volume: 0.5, loop: true, trimStartMs: 100 })
    setMediaPlayback(deck, slide, el, { loop: false, trimStartMs: 0 })
    expect(node(slide.bodySuffix)).toContain('<p:cMediaNode>')
    expect(node(slide.bodySuffix)).not.toContain('repeatCount')
    expect(el.anchor.originalXml).toMatch(/<p14:media [^>]*r:embed="rId\d+"\/>/)
    expect(getMediaPlayback(slide, spid)).toMatchObject({ volume: 0.5, loop: false })
  })

  it('changes nothing in the file for what it already says', async () => {
    const { deck, slide, el } = await deckWith('audio')
    const body = slide.bodySuffix
    expect(setMediaPlayback(deck, slide, el, { volume: 0.8, loop: false })).toBe(false)
    expect(slide.bodySuffix).toBe(body)
  })

  it('keeps bookmarks when the trim goes, and one media node per object', async () => {
    const { deck, slide, el, spid } = await deckWith('video')
    el.anchor.originalXml = el.anchor.originalXml.replace(
      /(<p14:media [^>]*?)\/>/,
      '$1><p14:trim st="5"/><p14:bmkLst><p14:bmk name="a" time="6"/></p14:bmkLst></p14:media>',
    )
    setMediaPlayback(deck, slide, el, { trimStartMs: 0, fullScreen: true })
    expect(el.anchor.originalXml).toContain('"><p14:bmkLst>')
    setMediaStart(slide, el, 'auto')
    expect(slide.bodySuffix.match(/<p:video\b/g)).toHaveLength(1)
    expect(getMediaPlayback(slide, spid).fullScreen).toBe(true)
  })

  it('finds the file of a trimmed video, whose older link PowerPoint leaves at "NULL"', async () => {
    const { deck, slide, el } = await deckWith('video')
    setMediaPlayback(deck, slide, el, { trimStartMs: 500 })
    const rels = 'ppt/slides/_rels/slide1.xml.rels'
    const xml = deck.archive.readText(rels)!
    const older = /<Relationship [^>]*relationships\/video"[^>]*>/
    expect(xml).toMatch(older)
    deck.archive.entries.set(
      rels,
      Buffer.from(
        xml.replace(older, (rel) =>
          rel.replace(/Target="[^"]*"/, 'Target="NULL" TargetMode="External"'),
        ),
      ),
    )
    const back = await reopen(deck)
    expect(back.el.media).toEqual({ kind: 'video', target: el.media!.target })
  })

  it('gives a picture with only the 2007 link the element a trim is kept in', async () => {
    const { deck, slide, el } = await deckWith('video')
    el.anchor.originalXml = el.anchor.originalXml.replace(/<p:extLst>.*?<\/p:extLst>/s, '')
    setMediaPlayback(deck, slide, el, { trimEndMs: 900 })
    const back = await reopen(deck)
    expect(getMediaPlayback(back.slide, back.spid).trimEndMs).toBe(900)
    expect(back.el.media?.target).toMatch(/^ppt\/media\/media\d+\.mp4$/)
  })
})

describe('Start', () => {
  const commands = (body: string): string[] =>
    [...body.matchAll(/<p:cmd\b[^>]*\bcmd="([^"]*)"/g)].map((m) => m[1]!)

  it.each([
    ['video', 'whenClicked', ['togglePause']],
    ['video', 'click', ['playFrom(0.0)', 'togglePause']],
    ['video', 'auto', ['playFrom(0.0)', 'togglePause']],
    ['audio', 'whenClicked', ['playFrom(0.0)']],
    ['audio', 'click', ['playFrom(0.0)']],
    ['audio', 'auto', ['playFrom(0.0)']],
  ] as const)('%s, %s', async (kind, start, expected) => {
    const { deck, slide, el, spid } = await deckWith(kind)
    // from any other start, the same file comes out
    setMediaStart(slide, el, start === 'auto' ? 'click' : 'auto')
    setMediaStart(slide, el, start)
    expect(commands(slide.bodySuffix)).toEqual(expected)
    expect(slide.bodySuffix.includes('interactiveSeq')).toBe(
      kind === 'video' || start === 'whenClicked',
    )
    expect(getMediaStart(slide, spid)).toBe(start)
    const back = await reopen(deck)
    expect(getMediaStart(back.slide, back.spid)).toBe(start)
  })

  it('stays where it is among the other effects, and names the length of the media', async () => {
    const { slide, el, spid } = await deckWith('video')
    const box = addElement(slide, { kind: 'rect', offset: RECT })!
    const other = elementSpid(box)!
    const fade = { effect: 'fade', trigger: 'onClick', durationMs: 500, delayMs: 0 } as const
    setMediaStart(slide, el, 'click', 3000)
    expect(slide.bodySuffix).toMatch(/cmd="playFrom\(0\.0\)"><p:cBhvr><p:cTn id="\d+" dur="3000"/)
    setSlideAnimations(slide, [...getSlideAnimations(slide), { spid: other, ...fade }])
    setMediaStart(slide, el, 'auto')
    expect(slide.bodySuffix).toMatch(/cmd="playFrom\(0\.0\)"><p:cBhvr><p:cTn id="\d+" dur="3000"/)
    const list = getSlideAnimations(slide)
    expect(list.map((a) => [a.spid, a.trigger])).toEqual([
      [spid, 'afterPrev'],
      [other, 'onClick'],
    ])
  })

  it('has nothing wait for a sound that goes on past its slide, as PowerPoint writes it', async () => {
    const { deck, slide, el } = await deckWith('audio')
    setMediaPlayback(deck, slide, el, { slides: 999 })
    setMediaStart(slide, el, 'auto', 3000)
    expect(slide.bodySuffix).toMatch(/cmd="playFrom\(0\.0\)"><p:cBhvr><p:cTn id="\d+" dur="1"/)
  })
})
