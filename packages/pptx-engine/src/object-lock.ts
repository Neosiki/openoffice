/**
 * PowerPoint's Lock: the DrawingML lock attributes on an object's own
 * `a:spLocks` / `a:picLocks` / `a:grpSpLocks` / `a:graphicFrameLocks` /
 * `a:cxnSpLocks`. An object counts as locked when it may not be moved.
 */

interface LockKind {
  /** the non-visual drawing properties element that hosts the locks */
  host: string
  locks: string
  /** what Lock switches on, in schema order */
  attrs: readonly string[]
}

const SHAPE_ATTRS = [
  'noGrp',
  'noRot',
  'noMove',
  'noResize',
  'noEditPoints',
  'noAdjustHandles',
  'noChangeArrowheads',
  'noChangeShapeType',
]

const KINDS: readonly LockKind[] = [
  { host: 'p:cNvSpPr', locks: 'a:spLocks', attrs: SHAPE_ATTRS },
  { host: 'p:cNvPicPr', locks: 'a:picLocks', attrs: [...SHAPE_ATTRS, 'noCrop'] },
  { host: 'p:cNvCxnSpPr', locks: 'a:cxnSpLocks', attrs: SHAPE_ATTRS },
  {
    host: 'p:cNvGrpSpPr',
    locks: 'a:grpSpLocks',
    attrs: ['noGrp', 'noUngrp', 'noRot', 'noMove', 'noResize'],
  },
  {
    host: 'p:cNvGraphicFramePr',
    locks: 'a:graphicFrameLocks',
    attrs: ['noGrp', 'noDrilldown', 'noMove', 'noResize'],
  },
]

const HOST_OPEN = /<(p:cNv(?:Sp|Pic|CxnSp|GrpSp|GraphicFrame)Pr)\b([^>]*?)(\/?)>/

function ownHost(xml: string): { kind: LockKind; match: RegExpExecArray } | null {
  const match = HOST_OPEN.exec(xml)
  const kind = match && KINDS.find((k) => k.host === match[1])
  return match && kind ? { kind, match } : null
}

function ownLocksTag(xml: string): string | null {
  const own = ownHost(xml)
  if (!own || own.match[3] === '/') return null
  const after = xml.slice(own.match.index + own.match[0].length)
  const tag = new RegExp(`^\\s*<${own.kind.locks}\\b[^>]*?\\/?>`).exec(after)
  return tag ? tag[0] : null
}

const on = (tag: string, name: string): boolean => new RegExp(`\\s${name}="(?:1|true)"`).test(tag)

/** Whether the object this XML starts with is locked. */
export function isLockedXml(xml: string | undefined): boolean {
  const tag = xml ? ownLocksTag(xml) : null
  return !!tag && on(tag, 'noMove')
}

/**
 * The object's XML locked or unlocked. Unlocking leaves what the object needs
 * unlocked too: a placeholder or a graphic frame stays out of groups, a picture
 * keeps its aspect ratio.
 */
export function patchLockXml(xml: string, locked: boolean): string {
  const own = ownHost(xml)
  if (!own) return xml
  const { kind, match } = own
  const keepNoGrp =
    kind.locks === 'a:graphicFrameLocks' ||
    /<p:ph\b/.test(xml.slice(0, xml.indexOf('</p:nvPr>') + 1 || 400))
  const apply = (tag: string): string => {
    let out = tag
    for (const name of kind.attrs) {
      if (!locked && name === 'noGrp' && keepNoGrp) continue
      out = out.replace(new RegExp(`\\s${name}="[^"]*"`), '')
      if (locked) out = out.replace(/\s*(\/?)>$/, ` ${name}="1"$1>`)
    }
    return out
  }
  const start = match.index
  const hostEnd = start + match[0].length
  if (match[3] === '/') {
    if (!locked) return xml
    const locks = apply(`<${kind.locks}/>`)
    return `${xml.slice(0, start)}<${kind.host}${match[2]}>${locks}</${kind.host}>${xml.slice(hostEnd)}`
  }
  const existing = ownLocksTag(xml)
  if (!existing) {
    return locked ? xml.slice(0, hostEnd) + apply(`<${kind.locks}/>`) + xml.slice(hostEnd) : xml
  }
  const at = xml.indexOf(existing, hostEnd)
  const next = apply(existing)
  // an empty lock list says nothing: drop it rather than leave a bare element behind
  const bare = !locked && next.replace(/\s+/g, '') === `<${kind.locks}/>`
  return (
    xml.slice(0, at) +
    (bare ? existing.replace(/<[\s\S]*$/, '') : next) +
    xml.slice(at + existing.length)
  )
}

/** Whether the object this XML starts with keeps its proportions (Size > Lock aspect ratio). */
export function isAspectLockedXml(xml: string | undefined): boolean {
  const tag = xml ? ownLocksTag(xml) : null
  return !!tag && on(tag, 'noChangeAspect')
}

/** Lock aspect ratio switched on or off: `noChangeAspect` on the object's own lock list. */
export function patchAspectLockXml(xml: string, locked: boolean): string {
  const own = ownHost(xml)
  if (!own) return xml
  const { kind, match } = own
  const start = match.index
  const hostEnd = start + match[0].length
  const fresh = `<${kind.locks} noChangeAspect="1"/>`
  if (match[3] === '/') {
    if (!locked) return xml
    return `${xml.slice(0, start)}<${kind.host}${match[2]}>${fresh}</${kind.host}>${xml.slice(hostEnd)}`
  }
  const existing = ownLocksTag(xml)
  if (!existing) return locked ? xml.slice(0, hostEnd) + fresh + xml.slice(hostEnd) : xml
  const at = xml.indexOf(existing, hostEnd)
  let next = existing.replace(/\snoChangeAspect="[^"]*"/, '')
  if (locked) next = withAspect(next)
  const bare = !locked && next.replace(/\s+/g, '') === `<${kind.locks}/>`
  return (
    xml.slice(0, at) +
    (bare ? existing.replace(/<[\s\S]*$/, '') : next) +
    xml.slice(at + existing.length)
  )
}

// where PowerPoint writes it: after noGrp / noSelect / noRot, before the rest
function withAspect(tag: string): string {
  const before = [...tag.matchAll(/\s(?:noGrp|noUngrp|noDrilldown|noSelect|noRot)="[^"]*"/g)].pop()
  const at = before ? before.index + before[0].length : tag.search(/[\s/>]/)
  return `${tag.slice(0, at)} noChangeAspect="1"${tag.slice(at)}`
}

const OBJECT_OPEN = /<p:(?:sp|pic|cxnSp|graphicFrame|grpSp)(?:\s[^>]*)?>/g

/**
 * The object locked or unlocked with all that is in it: PowerPoint locks the members of a group with
 * the group, and frees them with it. The picture an embedded object is shown by is none of its own.
 */
export function patchLockTreeXml(xml: string, locked: boolean): string {
  const ole = [...xml.matchAll(/<p:oleObj\b[\s\S]*?<\/p:oleObj>/g)].map(
    (m) => [m.index, m.index + m[0].length] as const,
  )
  const starts = [...xml.matchAll(OBJECT_OPEN)]
    .map((m) => m.index)
    .filter((at) => !ole.some(([from, to]) => at > from && at < to))
  if (!starts.length) return patchLockXml(xml, locked)
  // from the last one back, so that what was found stays where it is
  return starts.reduceRight(
    (out, at) => out.slice(0, at) + patchLockXml(out.slice(at), locked),
    xml,
  )
}
