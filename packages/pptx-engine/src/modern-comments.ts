/**
 * The threaded comments PowerPoint writes since 2021: ppt/authors.xml and one
 * ppt/comments/modernComment_*.xml per slide, in which a comment holds its replies.
 * Everything in a comment that is not read here (what it is anchored to, reactions,
 * tasks) stays as it was: a change only touches its own bytes.
 *
 * Its ids are GUIDs. The rest of the app names a comment by (authorId, idx), so these have
 * `MODERN` for the author and the first 32 bits of the GUID for the index, which stay the
 * same whatever is added or deleted around them.
 */
import { randomUUID } from 'node:crypto'
import type { SlideComment } from './comments'
import type { OpenedPptx } from './index'
import { addContentTypeOverride, appendRelationship } from './notes'
import { redactLabelIn } from './redaction-xml'
import { removeRelationshipAndCollectOwnedTarget } from './resource-cleanup'
import { textLangAttrs } from './text-lang'
import { escapeXmlAttr, escapeXmlText, unescapeXml } from './xml-utils'
import { resolveTarget, type PackageArchive } from './zip'

/** The author id of every comment of this kind */
export const MODERN = -1

const XMLDECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main"'
const REL = 'http://schemas.microsoft.com/office/2018/10/relationships'
export const MODERN_COMMENTS_REL = `${REL}/comments`
export const MODERN_COMMENTS_CT = 'application/vnd.ms-powerpoint.comments+xml'
const AUTHORS_CT = 'application/vnd.ms-powerpoint.authors+xml'
export const AUTHORS_PATH = 'ppt/authors.xml'

const guid = (): string => `{${randomUUID().toUpperCase()}}`
const attr = (tag: string, name: string): string =>
  unescapeXml(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? '')
const idxOf = (id: string): number => parseInt(id.replace(/[{}-]/g, '').slice(0, 8), 16) || 0

function partOf(archive: PackageArchive, slidePath: string): { id: string; path: string } | null {
  for (const rel of archive.readRels(slidePath).values())
    if (rel.type === MODERN_COMMENTS_REL)
      return { id: rel.id, path: resolveTarget(slidePath, rel.target) }
  return null
}

/** Whether the deck keeps its comments this way: PowerPoint writes new ones as the deck has them */
export const hasModernComments = (archive: PackageArchive): boolean =>
  archive.entries.has(AUTHORS_PATH)

interface Span {
  start: number
  end: number
  xml: string
}
const CM = /<p188:cm\b[^>]*>[\s\S]*?<\/p188:cm>/g
const REPLY = /<p188:reply\b[^>]*>[\s\S]*?<\/p188:reply>/g
const REPLIES = /<p188:replyLst\b[^>]*?(?:\/>|>[\s\S]*?<\/p188:replyLst>)/

const spans = (xml: string, re: RegExp): Span[] =>
  [...xml.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length, xml: m[0] }))
const openTag = (xml: string): string => /^<[^>]*>/.exec(xml)?.[0] ?? ''

/** The text of a comment without that of its replies, its paragraphs as lines, in pieces by mark */
function piecesOf(xml: string): Array<{ text: string; redact?: string }> {
  const body = /<p188:txBody\b[^>]*>([\s\S]*?)<\/p188:txBody>/.exec(xml.replace(REPLIES, ''))?.[1]
  return [...(body ?? '').matchAll(/<a:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/a:p>)/g)].flatMap((p, i) => [
    ...(i ? [{ text: '\n' }] : []),
    // a run, a field or a break: what a run is marked with stands before its text
    ...[...(p[1] ?? '').matchAll(/([\s\S]*?)(?:<a:t\b[^>]*>([\s\S]*?)<\/a:t>|<a:br\b)/g)].map(
      ([, before, text]) => {
        const redact = text === undefined ? undefined : redactLabelIn(before!)
        return {
          text: text === undefined ? '\n' : unescapeXml(text),
          ...(redact ? { redact } : {}),
        }
      },
    ),
  ])
}

/** The cNvPr id of the object a comment is anchored to */
const anchorOf = (xml: string): string | undefined =>
  /<ac:(?:sp|pic|graphicFrame|grpSp|cxnSp)Mk\b[^>]*?\sid="(\d+)"/.exec(
    xml.replace(REPLIES, ''),
  )?.[1]

export function readModernComments(archive: PackageArchive, slidePath: string): SlideComment[] {
  const part = partOf(archive, slidePath)
  const xml = part && archive.readText(part.path)
  if (!xml) return []
  const authors = new Map(
    [...(archive.readText(AUTHORS_PATH) ?? '').matchAll(/<p188:author\b[^>]*>/g)].map(([tag]) => [
      attr(tag, 'id').toUpperCase(),
      { name: attr(tag, 'name'), initials: attr(tag, 'initials') },
    ]),
  )
  const read = (own: string): SlideComment => {
    const tag = openTag(own)
    const author = authors.get(attr(tag, 'authorId').toUpperCase())
    const created = attr(tag, 'created')
    const status = attr(tag, 'status')
    const pieces = piecesOf(own)
    return {
      authorId: MODERN,
      author: author?.name || 'Unknown author',
      initials: author?.initials ?? '',
      // it is in UTC and does not say so
      dt: created && !/(?:Z|[+-]\d\d:\d\d)$/.test(created) ? `${created}Z` : created,
      idx: idxOf(attr(tag, 'id')),
      text: pieces.map((p) => p.text).join(''),
      ...(pieces.some((p) => p.redact) ? { pieces } : {}),
      ...(status === 'resolved' || status === 'closed' ? { resolved: true } : {}),
    }
  }
  return spans(xml, CM).flatMap((cm) => {
    const root = read(cm.xml)
    const shapeId = anchorOf(cm.xml)
    const replies = spans(REPLIES.exec(cm.xml)?.[0] ?? '', REPLY)
    return [
      { ...root, modern: true, ...(shapeId ? { shapeId } : {}) },
      ...replies.map((reply) => ({
        ...read(reply.xml),
        modern: true,
        parent: { authorId: MODERN, idx: root.idx },
      })),
    ]
  })
}

function authorList(archive: PackageArchive): string {
  const xml = archive.readText(AUTHORS_PATH)
  if (xml) return xml
  addContentTypeOverride(archive, AUTHORS_PATH, AUTHORS_CT)
  appendRelationship(archive, 'ppt/presentation.xml', `${REL}/authors`, 'authors.xml')
  return `${XMLDECL}<p188:authorLst ${NS}></p188:authorLst>`
}

/** An empty list may be one tag */
const withAuthor = (xml: string, tag: string): string =>
  xml.includes('</p188:authorLst>')
    ? xml.replace('</p188:authorLst>', () => `${tag}</p188:authorLst>`)
    : xml.replace(
        /<p188:authorLst\b([^>]*)\/>/,
        (_all, attrs: string) => `<p188:authorLst${attrs}>${tag}</p188:authorLst>`,
      )

/** The author of that name among those without an account, added when there is none */
function authorId(archive: PackageArchive, name: string, initials: string): string {
  const xml = authorList(archive)
  for (const [tag] of xml.matchAll(/<p188:author\b[^>]*>/g))
    if (attr(tag, 'name') === name && attr(tag, 'providerId') === 'None') return attr(tag, 'id')
  const id = guid()
  const tag =
    `<p188:author id="${id}" name="${escapeXmlAttr(name)}" initials="${escapeXmlAttr(initials)}"` +
    ` userId="${escapeXmlAttr(name)}" providerId="None"/>`
  archive.entries.set(AUTHORS_PATH, Buffer.from(withAuthor(xml, tag), 'utf8'))
  return id
}

/** Adds the authors of a slide that came from another deck, by the ids its comments name. */
export function adoptModernAuthors(
  archive: PackageArchive,
  slidePath: string,
  authors: string,
): void {
  const part = partOf(archive, slidePath)
  const used = part && archive.readText(part.path)
  if (!used) return
  let xml = authorList(archive)
  for (const [tag] of authors.matchAll(/<p188:author\b[^>]*\/>/g))
    if (used.includes(attr(tag, 'id')) && !xml.includes(attr(tag, 'id'))) xml = withAuthor(xml, tag)
  archive.entries.set(AUTHORS_PATH, Buffer.from(xml, 'utf8'))
}

const bodyXml = (text: string): string =>
  '<p188:txBody><a:bodyPr/><a:lstStyle/>' +
  text
    .split(/\r\n?|\n/)
    .map((line) =>
      line
        ? `<a:p><a:r><a:rPr${textLangAttrs(line)}/><a:t>${escapeXmlText(line)}</a:t></a:r></a:p>`
        : '<a:p/>',
    )
    .join('') +
  '</p188:txBody>'

/** The numbers PowerPoint names a slide by in what a comment is anchored to */
function slideMark(opened: OpenedPptx, slidePath: string): { sldId: number; cId: number } {
  const { archive } = opened
  let rId = ''
  for (const rel of archive.readRels('ppt/presentation.xml').values())
    if (resolveTarget('ppt/presentation.xml', rel.target) === slidePath) rId = rel.id
  const entry = [...(archive.readText('ppt/presentation.xml') ?? '').matchAll(/<p:sldId\b[^>]*>/g)]
    .map(([tag]) => tag)
    .find((tag) => rId && attr(tag, 'r:id') === rId)
  const creation = /<p14:creationId\b[^>]*\sval="(\d+)"/.exec(archive.readText(slidePath) ?? '')
  return { sldId: Number(entry && attr(entry, 'id')) || 256, cId: Number(creation?.[1] ?? 0) }
}

const hex = (n: number): string => n.toString(16).toUpperCase()

export interface NewModernComment {
  author: string
  initials: string
  text: string
  /** the comment, or a reply of the comment, this one answers */
  parentIdx?: number
}

/** Null when the comment it answers is not there. */
export function addModernComment(
  opened: OpenedPptx,
  slidePath: string,
  { author, initials, text, parentIdx }: NewModernComment,
): SlideComment | null {
  const { archive } = opened
  let part = partOf(archive, slidePath)
  const xml = part ? (archive.readText(part.path) ?? '') : ''
  const thread =
    parentIdx === undefined
      ? undefined
      : spans(xml, CM).find((cm) => hasId(cm.xml, parentIdx, /<p188:(?:cm|reply)\b[^>]*>/g))
  if (parentIdx !== undefined && !thread) return null

  const id = guid()
  const created = new Date().toISOString().replace('Z', '')
  const own = `id="${id}" authorId="${authorId(archive, author, initials)}" created="${created}"`
  const made: SlideComment = {
    authorId: MODERN,
    author,
    initials,
    dt: `${created}Z`,
    idx: idxOf(id),
    text,
    modern: true,
    ...(thread
      ? { parent: { authorId: MODERN, idx: idxOf(attr(openTag(thread.xml), 'id')) } }
      : {}),
  }
  if (part && thread) {
    const reply = `<p188:reply ${own}>${bodyXml(text)}</p188:reply>`
    write(archive, part.path, xml, thread, withReply(thread.xml, reply))
    return made
  }

  const { sldId, cId } = slideMark(opened, slidePath)
  const count = spans(xml, CM).length
  const pos = 127000 + (count % 8) * 76200
  const cm =
    `<p188:cm ${own}>` +
    '<pc:sldMkLst xmlns:pc="http://schemas.microsoft.com/office/powerpoint/2013/main/command">' +
    `<pc:docMk/><pc:sldMk cId="${cId}" sldId="${sldId}"/></pc:sldMkLst>` +
    `<p188:pos x="${pos}" y="${pos}"/>${bodyXml(text)}</p188:cm>`
  if (!part) {
    addCommentsPart(
      archive,
      slidePath,
      `${XMLDECL}<p188:cmLst ${NS}>${cm}</p188:cmLst>`,
      sldId,
      cId,
    )
    part = partOf(archive, slidePath)
    return part ? made : null
  }
  archive.entries.set(part.path, Buffer.from(withComment(xml, cm), 'utf8'))
  return made
}

/** The comments of a slide as its file has them; null when it has none */
export const modernCommentsXml = (archive: PackageArchive, slidePath: string): string | null => {
  const part = partOf(archive, slidePath)
  return part && archive.readText(part.path)
}

/**
 * Adds the comments, and the replies, of the same slide in another deck that are not here. `ids`
 * has the objects they are about by their numbers there. The authors are adopted apart from this.
 */
export function addMissingModernComments(
  opened: OpenedPptx,
  slidePath: string,
  theirs: string,
  ids: ReadonlyMap<string, string>,
): void {
  const { archive } = opened
  const { sldId, cId } = slideMark(opened, slidePath)
  const here = theirs
    .replace(/<pc:sldMk\b[^>]*\/>/g, `<pc:sldMk cId="${cId}" sldId="${sldId}"/>`)
    .replace(
      /(<ac:(?:sp|pic|graphicFrame|grpSp|cxnSp)Mk\b[^>]*?\sid=")(\d+)"/g,
      (all, head: string, id: string) => (ids.has(id) ? `${head}${ids.get(id)}"` : all),
    )
  const part = partOf(archive, slidePath)
  if (!part) return addCommentsPart(archive, slidePath, here, sldId, cId)
  let xml = archive.readText(part.path) ?? ''
  for (const { xml: cm } of spans(here, CM)) {
    const id = attr(openTag(cm), 'id')
    const own = spans(xml, CM).find((c) => attr(openTag(c.xml), 'id') === id)
    if (!own) {
      xml = withComment(xml, cm)
      continue
    }
    let thread = own.xml
    for (const { xml: reply } of spans(cm, REPLY))
      if (!thread.includes(`id="${attr(openTag(reply), 'id')}"`)) thread = withReply(thread, reply)
    xml = xml.slice(0, own.start) + thread + xml.slice(own.end)
  }
  archive.entries.set(part.path, Buffer.from(xml, 'utf8'))
}

const withComment = (xml: string, cm: string): string =>
  xml.includes('</p188:cmLst>')
    ? xml.replace(/<\/p188:cmLst>(?![\s\S]*<\/p188:cmLst>)/, () => `${cm}</p188:cmLst>`)
    : xml.replace(
        /<p188:cmLst\b([^>]*)\/>/,
        (_all, attrs: string) => `<p188:cmLst${attrs}>${cm}</p188:cmLst>`,
      )

function addCommentsPart(
  archive: PackageArchive,
  slidePath: string,
  xml: string,
  sldId: number,
  cId: number,
): void {
  let path = `ppt/comments/modernComment_${hex(sldId)}_${hex(cId)}.xml`
  for (let n = 1; archive.entries.has(path); n++)
    path = `ppt/comments/modernComment_${hex(sldId)}_${hex(cId)}_${n}.xml`
  archive.entries.set(path, Buffer.from(xml, 'utf8'))
  addContentTypeOverride(archive, path, MODERN_COMMENTS_CT)
  appendRelationship(archive, slidePath, MODERN_COMMENTS_REL, `../${path.slice(4)}`)
}

const hasId = (xml: string, idx: number, tags: RegExp): boolean =>
  [...xml.matchAll(tags)].some(([tag]) => idxOf(attr(tag, 'id')) === idx)

/** The replies stand before the text of the comment */
function withReply(cm: string, reply: string): string {
  if (cm.includes('</p188:replyLst>')) {
    const at = cm.lastIndexOf('</p188:replyLst>')
    return cm.slice(0, at) + reply + cm.slice(at)
  }
  const empty = /<p188:replyLst\b[^>]*\/>/.exec(cm)
  const list = `<p188:replyLst>${reply}</p188:replyLst>`
  if (empty) return cm.replace(empty[0], () => list)
  const at = cm.search(/<p188:txBody\b/)
  return at < 0 ? cm : cm.slice(0, at) + list + cm.slice(at)
}

function write(archive: PackageArchive, path: string, xml: string, at: Span, own: string): void {
  archive.entries.set(path, Buffer.from(xml.slice(0, at.start) + own + xml.slice(at.end), 'utf8'))
}

/** Deletes a comment with its replies, or one reply. */
export function deleteModernComment(
  archive: PackageArchive,
  slidePath: string,
  idx: number,
): boolean {
  const part = partOf(archive, slidePath)
  const xml = part && archive.readText(part.path)
  if (!part || !xml) return false
  for (const cm of spans(xml, CM)) {
    if (idxOf(attr(openTag(cm.xml), 'id')) === idx) {
      write(archive, part.path, xml, cm, '')
      if (!/<p188:cm\b/.test(archive.readText(part.path) ?? ''))
        removeRelationshipAndCollectOwnedTarget(archive, slidePath, part.id)
      return true
    }
    const reply = spans(cm.xml, REPLY).find((r) => idxOf(attr(openTag(r.xml), 'id')) === idx)
    if (!reply) continue
    const rest = cm.xml.slice(0, reply.start) + cm.xml.slice(reply.end)
    // a list has at least one in it
    write(
      archive,
      part.path,
      xml,
      cm,
      rest.replace(/<p188:replyLst\b[^>]*>\s*<\/p188:replyLst>/, ''),
    )
    return true
  }
  return false
}

/** Marks a comment as resolved, or opens it again. */
export function resolveModernComment(
  archive: PackageArchive,
  slidePath: string,
  idx: number,
  resolved: boolean,
): boolean {
  const part = partOf(archive, slidePath)
  const xml = part && archive.readText(part.path)
  if (!part || !xml) return false
  const cm = spans(xml, CM).find((c) => idxOf(attr(openTag(c.xml), 'id')) === idx)
  if (!cm) return false
  const tag = openTag(cm.xml)
  const bare = tag.replace(/\sstatus="[^"]*"/, '')
  const next = resolved ? bare.replace(/>$/, ' status="resolved">') : bare
  write(archive, part.path, xml, cm, next + cm.xml.slice(tag.length))
  return true
}
