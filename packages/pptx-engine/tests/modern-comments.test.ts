/**
 * Threaded comments, as PowerPoint for Windows writes them (measured): `made` is a part it wrote.
 */
import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  addSlideComment,
  copySlide,
  createBlankPptx,
  deleteSlideComment,
  duplicateSlide,
  getSlideComments,
  openPptx,
  pasteSlide,
  resolveSlideComment,
  savePptx,
  type OpenedPptx,
} from '../src/index'
import { syncRedactExt } from '../src/redaction-xml'

const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main"'
const body = (...lines: string[]) =>
  `<p188:txBody><a:bodyPr/><a:lstStyle/>${lines
    .map((l) => `<a:p><a:r><a:rPr lang="ko-KR" altLang="en-US"/><a:t>${l}</a:t></a:r></a:p>`)
    .join('')}</p188:txBody>`
const KIM = '{22F08481-1EEE-3E1C-AA12-3E30DFE0943F}'
const ROOT = '{708D8DA1-EE95-4DC4-9B96-24960F490BE5}'
const reaction =
  '<p188:extLst><p:ext xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" uri="{57CB4572-C831-44C2-8A1C-0ADB6CCDFE69}"/></p188:extLst>'
const made =
  `<p188:cmLst ${NS}><p188:cm id="${ROOT}" authorId="${KIM}" created="2026-12-28T13:23:14.209">` +
  '<ac:deMkLst xmlns:ac="http://schemas.microsoft.com/office/drawing/2013/main/command"><pc:docMk xmlns:pc="http://schemas.microsoft.com/office/powerpoint/2013/main/command"/><pc:sldMk xmlns:pc="http://schemas.microsoft.com/office/powerpoint/2013/main/command" cId="0" sldId="256"/><ac:spMk id="7" creationId="{00000000-0000-0000-0000-000000000000}"/></ac:deMkLst>' +
  '<p188:pos x="127000" y="127000"/><p188:replyLst>' +
  `<p188:reply id="{EC190A77-1CF4-48B4-81ED-9ABB639EBE62}" authorId="${KIM}" created="2026-12-28T13:23:14.237">${body('답글')}</p188:reply>` +
  `</p188:replyLst>${body('첫 메모', '둘째 줄 &amp; 끝')}${reaction}</p188:cm></p188:cmLst>`

async function deck(): Promise<OpenedPptx> {
  const opened = await openPptx(await createBlankPptx())
  const { archive } = opened
  const set = (path: string, xml: string) => archive.entries.set(path, Buffer.from(xml, 'utf8'))
  const add = (path: string, end: string, xml: string) =>
    set(
      path,
      archive.readText(path)!.replace(end, () => xml + end),
    )
  const slide = opened.deck.slides[0]!.path
  set('ppt/comments/modernComment_100_0.xml', made)
  set(
    'ppt/authors.xml',
    `<p188:authorLst ${NS}><p188:author id="${KIM}" name="Kim" initials="K" userId="S::kim" providerId="AD"/></p188:authorLst>`,
  )
  const rel = 'http://schemas.microsoft.com/office/2018/10/relationships'
  add(
    slide.replace('slides/', 'slides/_rels/') + '.rels',
    '</Relationships>',
    `<Relationship Id="rId91" Type="${rel}/comments" Target="../comments/modernComment_100_0.xml"/>`,
  )
  add(
    'ppt/_rels/presentation.xml.rels',
    '</Relationships>',
    `<Relationship Id="rId92" Type="${rel}/authors" Target="authors.xml"/>`,
  )
  add(
    '[Content_Types].xml',
    '</Types>',
    '<Override PartName="/ppt/comments/modernComment_100_0.xml" ContentType="application/vnd.ms-powerpoint.comments+xml"/><Override PartName="/ppt/authors.xml" ContentType="application/vnd.ms-powerpoint.authors+xml"/>',
  )
  return opened
}
const list = (opened: OpenedPptx, i = 0) =>
  getSlideComments(opened.archive, opened.deck.slides[i]!.path)
const part = (opened: OpenedPptx) =>
  opened.archive.readText('ppt/comments/modernComment_100_0.xml')!

describe('threaded comments', () => {
  it('reads a comment, its replies, and the object it is about', async () => {
    const [root, reply] = list(await deck())
    expect(root).toMatchObject({
      author: 'Kim',
      initials: 'K',
      dt: '2026-12-28T13:23:14.209Z',
      text: '첫 메모\n둘째 줄 & 끝',
      modern: true,
      shapeId: '7',
    })
    expect(reply).toMatchObject({
      text: '답글',
      parent: { authorId: root!.authorId, idx: root!.idx },
    })
    expect(reply!.idx).not.toBe(root!.idx)
  })

  it('tells apart what is withheld from the model', async () => {
    const opened = await deck()
    const path = 'ppt/comments/modernComment_100_0.xml'
    const marked = syncRedactExt('<a:rPr lang="ko-KR" altLang="en-US"/>', 'a:rPr', '이름 "1"')
    opened.archive.entries.set(
      path,
      Buffer.from(
        made.replace(
          '<a:r><a:rPr lang="ko-KR" altLang="en-US"/><a:t>답글',
          () => `<a:r><a:t>담당 </a:t></a:r><a:r>${marked}<a:t>홍길동</a:t></a:r><a:r><a:t> 님`,
        ),
        'utf8',
      ),
    )
    const [root, reply] = list(opened)
    expect(root!.pieces).toBeUndefined()
    expect(reply).toMatchObject({
      text: '담당 홍길동 님',
      pieces: [{ text: '담당 ' }, { text: '홍길동', redact: '이름 "1"' }, { text: ' 님' }],
    })
  })

  it('answers one in its thread, and touches nothing else of it', async () => {
    const opened = await deck()
    const [root, reply] = list(opened)
    // an answer to an answer stands in the same thread
    const answer = addSlideComment(opened, 0, { author: 'Lee', text: '고침 <1>', parent: reply! })
    expect(answer!.parent).toEqual({ authorId: root!.authorId, idx: root!.idx })
    const saved = await openPptx(await savePptx(opened))
    expect(list(saved).map((c) => c.text)).toEqual(['첫 메모\n둘째 줄 & 끝', '답글', '고침 <1>'])
    expect(list(saved)[2]).toMatchObject({ author: 'Lee', parent: { idx: root!.idx } })
    expect(
      part(saved).replace(
        /<p188:reply id="[^"]*"(?:(?!<p188:reply ).)*?고침.*?<\/p188:reply>/s,
        '',
      ),
    ).toBe(made)
  })

  it('adds a comment of the same kind on every slide of the deck', async () => {
    const opened = await deck()
    addSlideComment(opened, 0, { author: 'Lee', text: '둘째' })
    addSlideComment(opened, 0, { author: 'Lee', text: '셋째\n두 줄' })
    const saved = await openPptx(await savePptx(opened))
    expect(
      list(saved)
        .filter((c) => !c.parent)
        .map((c) => [c.author, c.text]),
    ).toEqual([
      ['Kim', '첫 메모\n둘째 줄 & 끝'],
      ['Lee', '둘째'],
      ['Lee', '셋째\n두 줄'],
    ])
    // one author for both
    expect(saved.archive.readText('ppt/authors.xml')!.match(/name="Lee"/g)).toHaveLength(1)
    expect(saved.archive.entries.has('ppt/commentAuthors.xml')).toBe(false)
    if (process.env.COMMENTS_OUT) writeFileSync(process.env.COMMENTS_OUT, await savePptx(opened))
  })

  it('resolves a comment and opens it again', async () => {
    const opened = await deck()
    const [root] = list(opened)
    expect(resolveSlideComment(opened, 0, root!, true)).toBe(true)
    expect(list(opened)[0]).toMatchObject({ resolved: true })
    expect(part(opened)).toContain(`created="2026-12-28T13:23:14.209" status="resolved">`)
    expect(resolveSlideComment(opened, 0, root!, false)).toBe(true)
    expect(part(opened)).toBe(made)
  })

  it('deletes a reply alone, and a comment with its replies and its part', async () => {
    const opened = await deck()
    const [root, reply] = list(opened)
    expect(deleteSlideComment(opened, 0, reply!)).toBe(true)
    expect(list(opened).map((c) => c.idx)).toEqual([root!.idx])
    expect(part(opened)).not.toContain('replyLst')
    expect(part(opened)).toContain(reaction)
    expect(deleteSlideComment(opened, 0, root!)).toBe(true)
    expect(list(opened)).toEqual([])
    expect(opened.archive.entries.has('ppt/comments/modernComment_100_0.xml')).toBe(false)
  })
})

describe('comments of the older kind', () => {
  it('answer each other the way PowerPoint has them do', async () => {
    const opened = await openPptx(await createBlankPptx())
    const root = addSlideComment(opened, 0, { author: 'Old', text: '옛 메모' })!
    const reply = addSlideComment(opened, 0, { author: 'Kim', text: '답', parent: root })!
    addSlideComment(opened, 0, { author: 'Old', text: '답의 답', parent: reply })
    const saved = await openPptx(await savePptx(opened))
    const of = { authorId: root.authorId, idx: root.idx }
    expect(list(saved).map((c) => [c.text, c.parent])).toEqual([
      ['옛 메모', undefined],
      ['답', of],
      ['답의 답', of],
    ])
    expect(resolveSlideComment(saved, 0, root, true)).toBe(false)
    if (process.env.COMMENTS_OLD_OUT)
      writeFileSync(process.env.COMMENTS_OLD_OUT, await savePptx(opened))
    expect(deleteSlideComment(saved, 0, root)).toBe(true)
    expect(list(saved)).toEqual([])
  })
})

describe('the comments of a slide that is copied', () => {
  it('go with a duplicate, which has them for itself', async () => {
    const opened = await deck()
    duplicateSlide(opened, 0)
    expect(list(opened, 1)).toEqual(list(opened))
    deleteSlideComment(opened, 1, list(opened, 1)[0]!)
    expect(list(opened, 1)).toEqual([])
    expect(list(opened)).toHaveLength(2)

    const old = await openPptx(await createBlankPptx())
    addSlideComment(old, 0, { author: 'Old', text: '옛 메모' })
    duplicateSlide(old, 0)
    addSlideComment(old, 1, { author: 'Old', text: '둘째 장만' })
    const saved = await openPptx(await savePptx(old))
    expect([list(saved).length, list(saved, 1).length]).toEqual([1, 2])
  })

  it('do not go with a page that is to be filled anew', async () => {
    const opened = await deck()
    duplicateSlide(opened, 0, { clearText: true })
    expect([list(opened).length, list(opened, 1).length]).toEqual([2, 0])
  })

  it('keep their authors in another deck', async () => {
    const to = await openPptx(await createBlankPptx())
    addSlideComment(to, 0, { author: 'Here', text: '여기 것' })
    pasteSlide(to, 0, copySlide(await deck(), 0)!)
    const old = await openPptx(await createBlankPptx())
    const root = addSlideComment(old, 0, { author: 'Old', text: '옛 메모' })!
    addSlideComment(old, 0, { author: 'Kim', text: '답', parent: root })
    pasteSlide(to, 1, copySlide(old, 0)!)
    const saved = await openPptx(await savePptx(to))
    const names = (i: number) => list(saved, i).map((c) => [c.author, c.text.split('\n')[0]])
    expect(names(0)).toEqual([['Here', '여기 것']])
    expect(names(1)).toEqual([
      ['Kim', '첫 메모'],
      ['Kim', '답글'],
    ])
    expect(names(2)).toEqual([
      ['Old', '옛 메모'],
      ['Kim', '답'],
    ])
    const [first, answer] = list(saved, 2)
    expect(answer!.parent).toEqual({ authorId: first!.authorId, idx: first!.idx })
    if (process.env.COMMENTS_PASTED_OUT)
      writeFileSync(process.env.COMMENTS_PASTED_OUT, await savePptx(to))
  })
})
