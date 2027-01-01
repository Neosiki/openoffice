/**
 * The weights of a family a font picker offers. Word, Excel and PowerPoint have no weight
 * setting beside bold: each further weight is a font of its own there (`Noto Sans SC Light`),
 * and that name is what a file holds. It is nameID 1 of the weight's file, or, for a variable
 * font, the family followed by the name of the instance.
 */
import { norm } from './sfnt'

export interface FontWeight {
  /** what a document names it by */
  name: string
  /** the name beside its family: `Light` */
  label: string
  /** OpenType weight, 1 to 1000 */
  weight: number
  /** width in percent, when it is not the normal one */
  stretch?: number
  /** the names the page finds the font file by (CSS `local()`) */
  local: string[]
}

/** One upright face with the spellings of the families it belongs to */
export interface WeightFace extends FontWeight {
  families: string[]
  /** the bold of a plain face of the same name, reached with the bold button */
  bold: boolean
}

/** What GDI, and with it Office, keeps of the name of a variable font's instance */
const OFFICE_NAME_CHARS = 31

const WEIGHT_WORD =
  '(?:(?:extra|ultra|semi|demi)[\\s-]?)?(?:thin|hairline|light|regular|normal|book|roman|medium|bold|heavy|black)|demi'
const WIDTH_WORD =
  '(?:(?:extra|ultra|semi|ext)[\\s-]?)?(?:condensed|cond|compressed|narrow|expanded|extended|wide)'
const STYLE_WORDS = new RegExp(`(?<![^\\s-])(?:${WEIGHT_WORD}|${WIDTH_WORD})(?![^\\s-])`, 'gi')
const SUFFIX = new RegExp(`^(?:[\\s-]*(?:${WEIGHT_WORD}|${WIDTH_WORD}|\\d))+$`, 'i')
const PLAIN = /^(?:regular|normal|book|roman|plain|)$/i
const SLANTED = /italic|oblique|inclined|slanted/i
/** A subfamily (nameID 2) that is the bold of its family; Apple's fonts put further weights there */
const BOLD = /^(?:demi[\s-]?)?bold(?: roman)?$/i
/** What the style words weigh, for the fonts that call every one of their files 400 */
const WEIGHTS: ReadonlyArray<readonly [RegExp, number]> = [
  [/thin|hairline/i, 100],
  [/(?:extra|ultra)[\s-]?light/i, 200],
  [/(?:semi|demi)[\s-]?light/i, 350],
  [/light/i, 300],
  [/medium/i, 500],
  [/(?:semi|demi)[\s-]?bold|demi/i, 600],
  [/(?:extra|ultra)[\s-]?bold/i, 800],
  [/bold/i, 700],
  [/heavy|black/i, 900],
]

/** Name-table strings by nameID: the English one, else the first; `spellings` has every family name. */
export function readNames(buf: Buffer): { of: Map<number, string>; spellings: string[] } {
  const of = new Map<number, string>()
  const rank = new Map<number, number>()
  const spellings: string[] = []
  if (buf.length < 6) return { of, spellings }
  const count = buf.readUInt16BE(2)
  const strings = buf.readUInt16BE(4)
  for (let i = 0; i < count; i++) {
    const at = 6 + 12 * i
    if (at + 12 > buf.length) break
    const platform = buf.readUInt16BE(at)
    const lang = buf.readUInt16BE(at + 4)
    const id = buf.readUInt16BE(at + 6)
    const len = buf.readUInt16BE(at + 8)
    const off = strings + buf.readUInt16BE(at + 10)
    if (len === 0 || off + len > buf.length) continue
    let text: string
    if (platform === 0 || platform === 3) {
      if (len % 2 !== 0) continue
      text = Buffer.from(buf.subarray(off, off + len))
        .swap16()
        .toString('utf16le')
    } else if (platform === 1 && buf.readUInt16BE(at + 2) === 0) {
      text = buf.toString('latin1', off, off + len)
    } else continue
    const english = platform === 3 ? lang === 0x0409 : lang === 0
    const score = (english ? 2 : 0) + (platform === 3 ? 1 : 0)
    if (score > (rank.get(id) ?? -1)) {
      rank.set(id, score)
      of.set(id, text)
    }
    if ((id === 1 || id === 16) && !spellings.includes(text)) spellings.push(text)
  }
  return { of, spellings }
}

interface Instance {
  nameId: number
  axes: Map<string, number>
}

/** The named instances of a variable font and where each stands on its axes */
export function readInstances(fvar: Buffer): Instance[] {
  if (fvar.length < 16) return []
  const axesAt = fvar.readUInt16BE(4)
  const axisCount = fvar.readUInt16BE(8)
  const axisSize = fvar.readUInt16BE(10)
  const count = fvar.readUInt16BE(12)
  const size = fvar.readUInt16BE(14)
  const from = axesAt + axisCount * axisSize
  if (axisCount === 0 || axisCount > 64 || axisSize < 20 || count > 256) return []
  if (size < 4 + 4 * axisCount || from + count * size > fvar.length) return []
  const tags = Array.from({ length: axisCount }, (_, i) =>
    fvar.toString('latin1', axesAt + i * axisSize, axesAt + i * axisSize + 4),
  )
  return Array.from({ length: count }, (_, i) => {
    const at = from + i * size
    return {
      nameId: fvar.readUInt16BE(at),
      axes: new Map(tags.map((tag, n) => [tag, fvar.readInt32BE(at + 4 + 4 * n) / 65536])),
    }
  })
}

const TAIL = new RegExp(`^(.+?)(?:[\\s-]+(?:${WEIGHT_WORD}|${WIDTH_WORD}))+$`, 'i')

/** The family a weight's name starts with (`Noto Sans KR DemiLight`), or null for a name without one */
export const familyOfWeight = (name: string): string | null => TAIL.exec(name.trim())?.[1] ?? null

const words = (s: string) => s.replace(/\s+/g, ' ').trim()
const styleOf = (name: string, family: string) => name.slice(family.length).replace(/^[\s-]+/, '')

/** The upright faces one face of a font file stands for: itself, or the instances it declares. */
export function weightFaces(name: Buffer, os2: Buffer | null, fvar: Buffer | null): WeightFace[] {
  const { of, spellings } = readNames(name)
  const family = of.get(16) ?? of.get(1)
  if (!family) return []
  const full = of.get(4)
  const ps = of.get(6)
  const files = [full, ps].filter((n): n is string => !!n)

  const instances = fvar ? readInstances(fvar) : []
  if (instances.length > 0) {
    const italicFile = SLANTED.test(`${of.get(2) ?? ''} ${of.get(17) ?? ''}`)
    if (italicFile) return []
    return instances.flatMap(({ nameId, axes }) => {
      const own = words(of.get(nameId) ?? '')
      if (!own || SLANTED.test(own) || axes.get('ital') || axes.get('slnt')) return []
      const kept = (own.match(STYLE_WORDS) ?? []).filter((w) => !PLAIN.test(w))
      // the bold of another instance, reached with the bold button
      if (kept.some((w) => /^bold$/i.test(w))) return []
      const style = kept.join(' ')
      // an instance that is no weight (`Banner Semibold`) belongs to a family of its own
      const group = words(`${family} ${own.replace(STYLE_WORDS, ' ')}`)
      const stretch = axes.get('wdth')
      return {
        name: words(`${group} ${style}`).slice(0, OFFICE_NAME_CHARS).trim(),
        label: style || 'Regular',
        weight: Math.round(axes.get('wght') ?? 400),
        ...(stretch !== undefined && stretch !== 100 ? { stretch } : {}),
        // Windows puts the size of an instance before its weight, whatever the file says
        local: [...new Set([words(`${family} ${own}`), words(`${group} ${style}`), ...files])],
        families: group === family ? spellings : [group],
        bold: false,
      }
    })
  }

  const linked = of.get(2) ?? ''
  if (SLANTED.test(linked) || SLANTED.test(of.get(17) ?? '')) return []
  const legacy = of.get(1) ?? family
  const bold = BOLD.test(linked)
  const known = bold || PLAIN.test(linked) || norm(legacy).endsWith(norm(linked))
  const office = known ? legacy : words(`${legacy} ${linked}`)
  const label =
    (known ? of.get(17) : linked) ||
    (office.startsWith(family) ? styleOf(office, family) : office) ||
    'Regular'
  return [
    {
      name: office,
      label,
      weight: (os2 && os2.length >= 6 && os2.readUInt16BE(4)) || 400,
      local: files,
      families: spellings,
      bold,
    },
  ]
}

/**
 * The weights of an enumerated family, the plain width first and light to heavy; empty when there
 * is none to pick beside the family itself. The system groups faces by dropping the style words of their names, so a face belongs to a
 * family it names or to one its own name starts with. A weight the system lists as a family of its
 * own stays there.
 */
export function weightsOf(
  family: string,
  faces: readonly WeightFace[],
  enumerated: ReadonlySet<string>,
): FontWeight[] {
  const key = norm(family)
  const lower = family.toLowerCase()
  const byName = new Map<string, WeightFace>()
  for (const face of faces) {
    const named = face.families.some((f) => norm(f) === key)
    if (
      !named &&
      !(face.name.toLowerCase().startsWith(lower) && SUFFIX.test(face.name.slice(family.length)))
    )
      continue
    const own = norm(face.name)
    if (own !== key && enumerated.has(own)) continue
    if (face.families.some((f) => f.length > family.length && enumerated.has(norm(f)))) continue
    const known = byName.get(own)
    if (!known || (known.bold && !face.bold)) byName.set(own, face)
  }
  const plain = byName.get(key)
  // a family whose own name is only that of its bold (Futura on a Mac) has no weight by that name
  if (plain?.bold) byName.delete(key)
  if (byName.size < (plain?.bold ? 1 : 2)) return []
  return [...byName.values()]
    .map(({ families, bold: _bold, ...face }) => {
      const label = families.some((f) => norm(f) === key)
        ? face.label
        : styleOf(face.name, family) || 'Regular'
      const said = WEIGHTS.find(([word]) => word.test(label))?.[1]
      return { ...face, label, weight: face.weight === 400 ? (said ?? 400) : face.weight }
    })
    .sort(
      (a, b) =>
        Math.abs((a.stretch ?? 100) - 100) - Math.abs((b.stretch ?? 100) - 100) ||
        a.weight - b.weight ||
        a.name.localeCompare(b.name),
    )
}
