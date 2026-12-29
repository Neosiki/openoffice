/**
 * Language tags on text this app writes. PowerPoint keeps a Hangul word whole only in text
 * tagged Korean, so what is written here must say so, and what a file left untagged must stay
 * as the file has it.
 */
import { describe, expect, it } from 'vitest'
import {
  addElement,
  applyHeaderFooter,
  createBlankPptx,
  deckTextLang,
  openPptx,
  replaceAllInDeck,
  savePptx,
  setSlideNotes,
  textLangAttrs,
  textLangTags,
  withTextLang,
  type OpenedPptx,
  type Paragraph,
  type TextElement,
} from '../src/index'

const box = { x: 914400, y: 914400, cx: 3000000, cy: 900000 }
const add = (opened: OpenedPptx, paragraphs: Paragraph[], deckLang?: string): TextElement =>
  addElement(opened.deck.slides[0]!, {
    kind: 'textbox',
    offset: box,
    paragraphs,
    ...(deckLang ? { deckLang } : {}),
  })
const runTags = (xml: string): string[] =>
  [...xml.matchAll(/<a:rPr\b([^>]*?)\/?>/g)].map((m) =>
    [...m[1]!.matchAll(/\b(lang|altLang)="([^"]*)"/g)].map((a) => `${a[1]}=${a[2]}`).join(' '),
  )

describe('tags for written text', () => {
  it('follow the script of the text', () => {
    expect(textLangTags('학습 목표')).toEqual({ lang: 'ko-KR', altLang: 'en-US' })
    expect(textLangTags('2024년 AI 교육')).toEqual({ lang: 'ko-KR', altLang: 'en-US' })
    expect(textLangTags('まとめ')).toEqual({ lang: 'ja-JP', altLang: 'en-US' })
  })

  it('take the language around them when the characters do not say', () => {
    expect(textLangTags('Artificial Intelligence', 'ko-KR')).toEqual({
      lang: 'en-US',
      altLang: 'ko-KR',
    })
    expect(textLangTags('2024', 'ko-KR')).toEqual({ lang: 'ko-KR', altLang: 'en-US' })
    expect(textLangTags('漢字', 'ja-JP')).toEqual({ lang: 'ja-JP', altLang: 'en-US' })
    for (const context of [undefined, 'en-US', 'fr-FR'])
      expect(textLangTags('Artificial Intelligence', context)).toBeUndefined()
  })

  it('replace the ones in an attribute string only for text that names its language', () => {
    expect(withTextLang(' lang="en-US" altLang="zh-CN" b="1"', '절차')).toBe(
      ' lang="ko-KR" altLang="en-US" b="1"',
    )
    expect(withTextLang(' lang="ko-KR" b="1"', 'Step')).toBe(' lang="ko-KR" b="1"')
    expect(withTextLang(' lang="en-US" altLang="ko-KR"', '절차')).toBe(
      ' lang="en-US" altLang="ko-KR"',
    )
    expect(textLangAttrs('Step')).toBe('')
  })
})

describe('new elements', () => {
  it('are tagged run by run, a Korean paragraph answering for its Latin runs', async () => {
    const opened = await openPptx(await createBlankPptx())
    const el = add(opened, [
      { runs: [{ text: 'AI', bold: true }, { text: ' 활용 수업' }] },
      { runs: [{ text: 'Overview' }] },
    ])
    expect(runTags(el.anchor.originalXml)).toEqual([
      'lang=en-US altLang=ko-KR',
      'lang=ko-KR altLang=en-US',
      '',
    ])
    expect(el.text!.paragraphs[0]!.runs.map((r) => r.eaLang)).toEqual(['ko', 'ko'])
    expect(el.text!.paragraphs[1]!.runs[0]!.eaLang).toBeUndefined()

    const back = (await openPptx(await savePptx(opened))).deck.slides[0]!.elements[0]!
    expect((back as TextElement).text!.paragraphs[0]!.runs.map((r) => [r.lang, r.eaLang])).toEqual([
      ['en-US', 'ko'],
      ['ko-KR', 'ko'],
    ])
  })

  it('take the language of a deck made in Korean for text of no script of its own', async () => {
    const opened = await openPptx(await createBlankPptx({ lang: 'ko-KR' }))
    expect(deckTextLang(opened)).toBe('ko-KR')
    const el = add(opened, [{ runs: [{ text: 'Overview' }] }], deckTextLang(opened))
    expect(runTags(el.anchor.originalXml)).toEqual(['lang=en-US altLang=ko-KR'])
    expect(deckTextLang(await openPptx(await createBlankPptx()))).toBeUndefined()
  })

  it('leave the caller’s paragraphs and a language it states alone', async () => {
    const opened = await openPptx(await createBlankPptx())
    const paragraphs: Paragraph[] = [{ runs: [{ text: '요약', lang: 'en-US' }, { text: '정리' }] }]
    const el = add(opened, paragraphs)
    expect(runTags(el.anchor.originalXml)).toEqual(['lang=en-US', 'lang=ko-KR altLang=en-US'])
    expect(paragraphs[0]!.runs[1]!.lang).toBeUndefined()
  })

  it('tag a footer, and leave the slide number field as it is', async () => {
    const opened = await openPptx(await createBlankPptx())
    applyHeaderFooter(opened, { footer: '1학년 국어', slideNum: true })
    const xml = opened.deck.slides[0]!.elements.map((e) => e.anchor.originalXml)
    expect(runTags(xml[0]!)).toEqual(['lang=ko-KR altLang=en-US'])
    expect(runTags(xml[1]!)).toEqual([''])
  })

  it('tag notes by what each line says', async () => {
    const opened = await openPptx(await createBlankPptx())
    setSlideNotes(opened, 0, '인사말\nWelcome')
    const path = [...opened.archive.entries.keys()].find((p) => /notesSlide\d+\.xml$/.test(p))!
    const body = opened.archive.readText(path)!
    expect(body).toContain('<a:rPr lang="ko-KR" altLang="en-US"/><a:t>인사말</a:t>')
    expect(body).toContain('<a:rPr/><a:t>Welcome</a:t>')
  })
})

describe('find and replace', () => {
  it('retags a run whose script changed and leaves the others as the file has them', async () => {
    const opened = await openPptx(await createBlankPptx())
    const el = add(opened, [
      { runs: [{ text: 'Agenda', lang: 'en-US' }] },
      { runs: [{ text: '차례 안내', lang: 'en-US' }] },
    ])
    expect(replaceAllInDeck(opened.deck, 'Agenda', '차례').count).toBe(1)
    expect(replaceAllInDeck(opened.deck, '안내', '소개').count).toBe(1)
    const runs = el.text!.paragraphs.map((p) => p.runs[0]!)
    expect(runs.map((r) => [r.text, r.lang, r.altLang])).toEqual([
      ['차례', 'ko-KR', 'en-US'],
      ['차례 소개', 'en-US', undefined],
    ])
    const saved = await openPptx(await savePptx(opened))
    expect(runTags(saved.deck.slides[0]!.elements[0]!.anchor.originalXml)).toEqual([
      'lang=ko-KR altLang=en-US',
      'lang=en-US',
    ])
  })
})
