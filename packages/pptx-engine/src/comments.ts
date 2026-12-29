/**
 * Slide comments (classic comments part) read/write — archive surgery.
 *
 * Structure: ppt/commentAuthors.xml (author table, referenced by
 * presentation.xml.rels) + one ppt/comments/commentN.xml per slide (referenced by
 * slide rels). A comment is uniquely identified by (authorId, idx). All changes
 * land in archive.entries: savePptx persists automatically, and the main process's
 * snapshot-style undo covers them automatically.
 */
import type { OpenedPptx } from './index'
import { resolveTarget, type PackageArchive } from './zip'
import { escapeXmlAttr, escapeXmlText, hasContentTypeOverride } from './xml-utils'
import { retargetRelationshipTarget } from './chart-insert'
import { appendRelationship, unescapeXml } from './notes'
import { removeRelationshipAndCollectOwnedTarget } from './resource-cleanup'
import {
  addMissingModernComments,
  addModernComment,
  adoptModernAuthors,
  AUTHORS_PATH as MODERN_AUTHORS_PATH,
  deleteModernComment,
  hasModernComments,
  MODERN,
  MODERN_COMMENTS_CT,
  MODERN_COMMENTS_REL,
  modernCommentsXml,
  readModernComments,
  resolveModernComment,
} from './modern-comments'

const XMLDECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main'

const REL_BASE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const COMMENTS_REL = `${REL_BASE}/comments`
const AUTHORS_REL = `${REL_BASE}/commentAuthors`

const COMMENTS_CT = 'application/vnd.openxmlformats-officedocument.presentationml.comments+xml'
const AUTHORS_CT = 'application/vnd.openxmlformats-officedocument.presentationml.commentAuthors+xml'

const AUTHORS_PATH = 'ppt/commentAuthors.xml'

export interface SlideComment {
  authorId: number
  author: string
  initials: string
  /** ISO timestamp; one of the older kind that does not say where it was written has no time zone */
  dt: string
  idx: number
  text: string
  /** The comment this one answers */
  parent?: { authorId: number; idx: number }
  /** Threaded (modern-comments.ts): it can be resolved */
  modern?: boolean
  resolved?: boolean
  /** its text in pieces, where some of it is withheld from the model (redaction-xml.ts) */
  pieces?: Array<{ text: string; redact?: string }>
  /** cNvPr id of the object it is about */
  shapeId?: string
}

/**
 * What PowerPoint adds to a comment of this kind: how far its time, which is that of the place it
 * was written at, is from UTC, and the comment it answers. It opens no file that says only the latter.
 */
const threadingXml = (now: Date, parent: SlideComment['parent']): string =>
  '<p:extLst><p:ext uri="{C676402C-5697-4E1C-873F-D02D1690AC5C}">' +
  '<p15:threadingInfo xmlns:p15="http://schemas.microsoft.com/office/powerpoint/2012/main"' +
  ` timeZoneBias="${now.getTimezoneOffset()}">` +
  (parent ? `<p15:parentCm authorId="${parent.authorId}" idx="${parent.idx}"/>` : '') +
  '</p15:threadingInfo></p:ext></p:extLst>'

/** The time on the clock here, as such a comment has it */
const localTime = (now: Date): string =>
  new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().replace('Z', '')

function timeOf(dt: string, inner: string): string {
  const bias = /<p15:threadingInfo\b[^>]*\stimeZoneBias="(-?\d+)"/.exec(inner)?.[1]
  if (bias === undefined || /(?:Z|[+-]\d\d:\d\d)$/.test(dt)) return dt
  const at = Date.parse(`${dt}Z`)
  return Number.isNaN(at) ? dt : new Date(at + Number(bias) * 60_000).toISOString()
}

function setEntry(archive: PackageArchive, path: string, xml: string): void {
  archive.entries.set(path, Buffer.from(xml, 'utf8'))
}

function addContentTypeOverride(
  archive: PackageArchive,
  partPath: string,
  contentType: string,
): void {
  const ctPath = '[Content_Types].xml'
  const ct = archive.readText(ctPath)
  if (!ct || hasContentTypeOverride(ct, partPath)) return
  setEntry(
    archive,
    ctPath,
    ct.replace(
      '</Types>',
      `<Override PartName="/${partPath}" ContentType="${contentType}"/></Types>`,
    ),
  )
}

/** Author table: id → {name, initials}. */
function parseAuthors(xml: string | null): Map<number, { name: string; initials: string }> {
  const map = new Map<number, { name: string; initials: string }>()
  if (!xml) return map
  for (const m of xml.matchAll(/<p:cmAuthor\b([^>]*)\/>/g)) {
    const attrs = m[1]!
    const id = Number(/\bid="(\d+)"/.exec(attrs)?.[1] ?? -1)
    if (id < 0) continue
    map.set(id, {
      name: unescapeXml(/\bname="([^"]*)"/.exec(attrs)?.[1] ?? ''),
      initials: unescapeXml(/\binitials="([^"]*)"/.exec(attrs)?.[1] ?? ''),
    })
  }
  return map
}

/** Relationship and path of a slide's comments part (null when absent). */
function commentsRelationshipForSlide(
  archive: PackageArchive,
  slidePath: string,
): { id: string; path: string } | null {
  for (const rel of archive.readRels(slidePath).values()) {
    if (rel.type === COMMENTS_REL) {
      return { id: rel.id, path: resolveTarget(slidePath, rel.target) }
    }
  }
  return null
}

/** Path of a slide's comments part (null if the slide has no comments). */
function commentsPathForSlide(archive: PackageArchive, slidePath: string): string | null {
  return commentsRelationshipForSlide(archive, slidePath)?.path ?? null
}

/** Read all comments on a slide (in order of appearance). */
export function getSlideComments(archive: PackageArchive, slidePath: string): SlideComment[] {
  const modern = readModernComments(archive, slidePath)
  const partPath = commentsPathForSlide(archive, slidePath)
  if (!partPath) return modern
  const xml = archive.readText(partPath)
  if (!xml) return modern
  const authors = parseAuthors(archive.readText(AUTHORS_PATH))
  const out: SlideComment[] = []
  for (const m of xml.matchAll(/<p:cm\b([^>]*)>([\s\S]*?)<\/p:cm>/g)) {
    const attrs = m[1]!
    const authorId = Number(/\bauthorId="(\d+)"/.exec(attrs)?.[1] ?? 0)
    const a = authors.get(authorId)
    const parent = /<p15:parentCm\b[^>]*>/.exec(m[2]!)?.[0]
    out.push({
      authorId,
      author: a?.name ?? 'Unknown author',
      initials: a?.initials ?? '',
      dt: timeOf(/\bdt="([^"]*)"/.exec(attrs)?.[1] ?? '', m[2]!),
      idx: Number(/\bidx="(\d+)"/.exec(attrs)?.[1] ?? 0),
      text: unescapeXml(/<p:text>([\s\S]*?)<\/p:text>/.exec(m[2]!)?.[1] ?? ''),
      ...(parent
        ? {
            parent: {
              authorId: Number(/\bauthorId="(\d+)"/.exec(parent)?.[1] ?? 0),
              idx: Number(/\bidx="(\d+)"/.exec(parent)?.[1] ?? 0),
            },
          }
        : {}),
    })
  }
  return [...out, ...modern]
}

/**
 * Ensure the author exists and return {authorId, nextIdx} (bumping lastIdx).
 * Creates the author table / content type / presentation rel if missing.
 */
function ensureAuthor(
  archive: PackageArchive,
  name: string,
  initials: string,
): { authorId: number; nextIdx: number } {
  let xml = archive.readText(AUTHORS_PATH)
  if (!xml) {
    xml = XMLDECL + `<p:cmAuthorLst xmlns:p="${NS_P}"></p:cmAuthorLst>`
    addContentTypeOverride(archive, AUTHORS_PATH, AUTHORS_CT)
    appendRelationship(archive, 'ppt/presentation.xml', AUTHORS_REL, 'commentAuthors.xml')
  }
  // Existing author with the same name: reuse its id, lastIdx + 1
  for (const m of xml.matchAll(/<p:cmAuthor\b([^>]*)\/>/g)) {
    const attrs = m[1]!
    if (unescapeXml(/\bname="([^"]*)"/.exec(attrs)?.[1] ?? '') !== name) continue
    const authorId = Number(/\bid="(\d+)"/.exec(attrs)?.[1] ?? 0)
    const lastIdx = Number(/\blastIdx="(\d+)"/.exec(attrs)?.[1] ?? 0)
    const nextIdx = lastIdx + 1
    const bumped = m[0].includes('lastIdx="')
      ? m[0].replace(/\blastIdx="\d+"/, `lastIdx="${nextIdx}"`)
      : m[0].replace('/>', () => ` lastIdx="${nextIdx}"/>`)
    setEntry(
      archive,
      AUTHORS_PATH,
      xml.replace(m[0], () => bumped),
    )
    return { authorId, nextIdx }
  }
  // New author
  let maxId = -1
  for (const m of xml.matchAll(/<p:cmAuthor\b[^>]*\bid="(\d+)"/g))
    maxId = Math.max(maxId, Number(m[1]))
  const authorId = maxId + 1
  const tag =
    `<p:cmAuthor id="${authorId}" name="${escapeXmlAttr(name)}"` +
    ` initials="${escapeXmlAttr(initials)}" lastIdx="1" clrIdx="${authorId}"/>`
  setEntry(
    archive,
    AUTHORS_PATH,
    xml.replace('</p:cmAuthorLst>', () => `${tag}</p:cmAuthorLst>`),
  )
  return { authorId, nextIdx: 1 }
}

/** An empty list of comments for a slide that has none */
function newCommentsPart(archive: PackageArchive, slidePath: string): string {
  let maxNum = 0
  for (const path of archive.entries.keys()) {
    const m = /^ppt\/comments\/comment(\d+)\.xml$/.exec(path)
    if (m) maxNum = Math.max(maxNum, Number(m[1]))
  }
  const partPath = `ppt/comments/comment${maxNum + 1}.xml`
  setEntry(archive, partPath, XMLDECL + `<p:cmLst xmlns:p="${NS_P}"></p:cmLst>`)
  addContentTypeOverride(archive, partPath, COMMENTS_CT)
  appendRelationship(archive, slidePath, COMMENTS_REL, `../${partPath.slice(4)}`)
  return partPath
}

/**
 * Add a comment, or with `parent` an answer to one; returns the new comment (with assigned
 * authorId/idx). It is written the way the deck has its comments.
 */
export function addSlideComment(
  opened: OpenedPptx,
  slideIndex: number,
  opts: { author: string; initials?: string; text: string; parent?: SlideComment['parent'] },
): SlideComment | null {
  const slide = opened.deck.slides[slideIndex]
  if (!slide) return null
  const { archive } = opened
  const initials =
    opts.initials ??
    opts.author
      .split(/\s+/)
      .map((w) => w[0] ?? '')
      .join('')
      .toUpperCase() ??
    ''
  if (opts.parent ? opts.parent.authorId === MODERN : hasModernComments(archive))
    return addModernComment(opened, slide.path, {
      author: opts.author,
      initials,
      text: opts.text,
      ...(opts.parent ? { parentIdx: opts.parent.idx } : {}),
    })
  // an answer to an answer is one more in the same thread
  const answered =
    opts.parent &&
    getSlideComments(archive, slide.path).find(
      (c) => c.authorId === opts.parent!.authorId && c.idx === opts.parent!.idx,
    )
  if (opts.parent && !answered) return null
  const parent = answered && (answered.parent ?? { authorId: answered.authorId, idx: answered.idx })
  const { authorId, nextIdx } = ensureAuthor(archive, opts.author, initials)

  const partPath = commentsPathForSlide(archive, slide.path) ?? newCommentsPart(archive, slide.path)
  const xml = archive.readText(partPath)
  if (!xml) return null

  const now = new Date()
  const dt = localTime(now)
  // Positions staggered along the top-left diagonal so comment badges don't overlap
  const count = [...xml.matchAll(/<p:cm\b/g)].length
  const pos = 10 + (count % 8) * 6
  const cm =
    `<p:cm authorId="${authorId}" dt="${dt}" idx="${nextIdx}">` +
    `<p:pos x="${pos}" y="${pos}"/>` +
    `<p:text>${escapeXmlText(opts.text)}</p:text>` +
    threadingXml(now, parent) +
    '</p:cm>'
  setEntry(
    archive,
    partPath,
    xml.replace('</p:cmLst>', () => `${cm}</p:cmLst>`),
  )

  return {
    authorId,
    author: opts.author,
    initials,
    dt,
    idx: nextIdx,
    text: opts.text,
    ...(parent ? { parent } : {}),
  }
}

/** A duplicated slide has the comments of the first, as in PowerPoint, in a part of its own. */
export function cloneSlideComments(archive: PackageArchive, slidePath: string): void {
  for (const rel of archive.readRels(slidePath).values()) {
    if (rel.type !== COMMENTS_REL && rel.type !== MODERN_COMMENTS_REL) continue
    const source = resolveTarget(slidePath, rel.target)
    const part = archive.entries.part(source)
    if (!part) continue
    const [, stem, number] = /^(.*?)(\d*)\.xml$/.exec(source) ?? []
    if (stem === undefined) continue
    const modern = rel.type === MODERN_COMMENTS_REL
    let n = modern ? 1 : Number(number) + 1
    const nth = () => (modern ? `${stem}${number}_${n}.xml` : `${stem}${n}.xml`)
    while (archive.entries.has(nth())) n++
    archive.entries.set(nth(), part)
    addContentTypeOverride(archive, nth(), modern ? MODERN_COMMENTS_CT : COMMENTS_CT)
    retargetRelationshipTarget(archive, slidePath, rel.id, nth())
  }
}

/** The author lists of a deck, for a slide of it that goes to another with its comments */
export interface CommentAuthors {
  readonly classic?: string
  readonly modern?: string
}

export function commentAuthorsOf(
  archive: PackageArchive,
  slidePath: string,
): CommentAuthors | undefined {
  const types = new Set([...archive.readRels(slidePath).values()].map((rel) => rel.type))
  const classic = types.has(COMMENTS_REL) && archive.readText(AUTHORS_PATH)
  const modern = types.has(MODERN_COMMENTS_REL) && archive.readText(MODERN_AUTHORS_PATH)
  if (!classic && !modern) return undefined
  return { ...(classic ? { classic } : {}), ...(modern ? { modern } : {}) }
}

/** The comments of a slide pasted from another deck keep their authors: that deck's list is not here. */
export function adoptCommentAuthors(
  archive: PackageArchive,
  slidePath: string,
  authors: CommentAuthors | undefined,
): void {
  if (authors?.modern) adoptModernAuthors(archive, slidePath, authors.modern)
  const path = commentsPathForSlide(archive, slidePath)
  const xml = path && archive.readText(path)
  if (!authors?.classic || !xml || authors.classic === archive.readText(AUTHORS_PATH)) return
  const from = parseAuthors(authors.classic)
  const ids = new Map<string, number>()
  const next = xml.replace(
    /(<(?:p:cm|p15:parentCm)\b[^>]*?\sauthorId=")(\d+)"/g,
    (_all, head: string, id: string) => {
      let to = ids.get(id)
      if (to === undefined) {
        const author = from.get(Number(id)) ?? { name: 'Unknown author', initials: '' }
        to = ensureAuthor(archive, author.name, author.initials).authorId
        ids.set(id, to)
      }
      return `${head}${to}"`
    },
  )
  setEntry(archive, path, next)
}

/** What a comment is told by in two decks: its own number, or who wrote what when */
const commentKey = (c: SlideComment): string =>
  c.modern ? `${c.idx}` : [c.author, c.dt.slice(0, 19), c.text.replace(/\r\n?/g, '\n')].join('\n')

/** The comments of the other deck that this one does not have */
export function missingComments(
  mine: readonly SlideComment[],
  other: readonly SlideComment[],
): SlideComment[] {
  const have = new Set(mine.map(commentKey))
  return other.filter((c) => !have.has(commentKey(c)))
}

/** The comments of a slide with their authors, for the same slide in another deck */
export interface CommentPiece {
  classic?: string
  modern?: string
  authors?: CommentAuthors
}

export function commentPieceOf(archive: PackageArchive, slidePath: string): CommentPiece {
  const path = commentsPathForSlide(archive, slidePath)
  const classic = path && archive.readText(path)
  const modern = modernCommentsXml(archive, slidePath)
  const authors = commentAuthorsOf(archive, slidePath)
  return {
    ...(classic ? { classic } : {}),
    ...(modern ? { modern } : {}),
    ...(authors ? { authors } : {}),
  }
}

/** Adds those of another deck that are not here; `ids` as in addMissingModernComments. */
export function addMissingComments(
  opened: OpenedPptx,
  slidePath: string,
  { classic, modern, authors }: CommentPiece,
  ids: ReadonlyMap<string, string>,
): void {
  const { archive } = opened
  if (modern) {
    addMissingModernComments(opened, slidePath, modern, ids)
    if (authors?.modern) adoptModernAuthors(archive, slidePath, authors.modern)
  }
  if (!classic) return
  const have = new Set(getSlideComments(archive, slidePath).map(commentKey))
  const from = parseAuthors(authors?.classic ?? null)
  const numbers = new Map<string, { authorId: number; idx: number }>()
  let added = ''
  for (const [cm, tag] of classic.matchAll(/(<p:cm\b[^>]*>)[\s\S]*?<\/p:cm>/g)) {
    const attr = (name: string): string => new RegExp(`\\s${name}="([^"]*)"`).exec(tag!)?.[1] ?? ''
    const author = from.get(Number(attr('authorId'))) ?? { name: 'Unknown author', initials: '' }
    const own: SlideComment = {
      authorId: 0,
      author: author.name,
      initials: author.initials,
      dt: timeOf(attr('dt'), cm),
      idx: 0,
      text: unescapeXml(/<p:text>([\s\S]*?)<\/p:text>/.exec(cm)?.[1] ?? ''),
    }
    if (have.has(commentKey(own))) continue
    const { authorId, nextIdx } = ensureAuthor(archive, author.name, author.initials)
    numbers.set(`${attr('authorId')}/${attr('idx')}`, { authorId, idx: nextIdx })
    const at = (all: string, a: string, i: string): string => {
      const to = numbers.get(`${a}/${i}`)
      return to
        ? all.replace(`"${a}"`, `"${to.authorId}"`).replace(`idx="${i}"`, `idx="${to.idx}"`)
        : all
    }
    added += cm
      .replace(
        tag!,
        tag!
          .replace(/\sauthorId="\d+"/, ` authorId="${authorId}"`)
          .replace(/\sidx="\d+"/, ` idx="${nextIdx}"`),
      )
      .replace(/<p15:parentCm\b[^>]*\sauthorId="(\d+)"[^>]*\sidx="(\d+)"[^>]*>/g, at)
  }
  if (!added) return
  let path = commentsPathForSlide(archive, slidePath)
  if (!path) path = newCommentsPart(archive, slidePath)
  const xml = archive.readText(path) ?? ''
  setEntry(
    archive,
    path,
    xml.replace('</p:cmLst>', () => `${added}</p:cmLst>`),
  )
}

/** Takes the comments off a slide that was made from another; the first keeps the part. */
export function dropSlideComments(archive: PackageArchive, slidePath: string): void {
  for (const rel of [...archive.readRels(slidePath).values()])
    if (rel.type === COMMENTS_REL || rel.type === MODERN_COMMENTS_REL)
      removeRelationshipAndCollectOwnedTarget(archive, slidePath, rel.id)
}

/** Delete a comment (by authorId + idx). */
export function deleteSlideComment(
  opened: OpenedPptx,
  slideIndex: number,
  ref: { authorId: number; idx: number },
): boolean {
  const slide = opened.deck.slides[slideIndex]
  if (!slide) return false
  const { archive } = opened
  if (ref.authorId === MODERN) return deleteModernComment(archive, slide.path, ref.idx)
  const relationship = commentsRelationshipForSlide(archive, slide.path)
  if (!relationship) return false
  const partPath = relationship.path
  const xml = archive.readText(partPath)
  if (!xml) return false
  // the answers of a comment go with it
  const named = (tag: string | undefined) =>
    !!tag &&
    Number(/\bauthorId="(\d+)"/.exec(tag)?.[1] ?? -1) === ref.authorId &&
    Number(/\bidx="(\d+)"/.exec(tag)?.[1] ?? -1) === ref.idx
  const next = xml.replace(/<p:cm\b[^>]*>[\s\S]*?<\/p:cm>/g, (cm) =>
    named(/^<[^>]*>/.exec(cm)?.[0]) || named(/<p15:parentCm\b[^>]*>/.exec(cm)?.[0]) ? '' : cm,
  )
  if (next === xml) return false
  setEntry(archive, partPath, next)
  if (!/<p:cm\b/.test(next)) {
    removeRelationshipAndCollectOwnedTarget(archive, slide.path, relationship.id)
  }
  return true
}

/** Marks a threaded comment as resolved, or opens it again; the older kind has no such mark. */
export function resolveSlideComment(
  opened: OpenedPptx,
  slideIndex: number,
  ref: { authorId: number; idx: number },
  resolved: boolean,
): boolean {
  const slide = opened.deck.slides[slideIndex]
  if (!slide || ref.authorId !== MODERN) return false
  return resolveModernComment(opened.archive, slide.path, ref.idx, resolved)
}
