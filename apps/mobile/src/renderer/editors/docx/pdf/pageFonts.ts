/**
 * The fonts a page uses that are not the device's own, as style rules with the
 * font files in them: an SVG drawn as a picture sees no font of the app.
 */
import type { DocxParsed } from '../contract'

interface Face {
  readonly family: string
  /** The rule, once its file is read. */
  rule(): Promise<string>
}

const quoted = (family: string) => `"${family.replace(/["\\]/g, '')}"`
const plain = (family: string) => family.trim().replace(/^["']|["']$/g, '')

export class PageFonts {
  private readonly rules = new Map<Face, Promise<string>>()
  private readonly faces: readonly Face[]

  constructor(embedded: DocxParsed['embeddedFonts']) {
    this.faces = [...appFaces(), ...documentFaces(embedded)]
  }

  /** The rules of the faces among `families` (lower case) that are in use. */
  async cssFor(families: ReadonlySet<string>): Promise<string> {
    const wanted = this.faces.filter((face) => families.has(face.family.toLowerCase()))
    const rules = await Promise.all(
      wanted.map((face) => {
        let rule = this.rules.get(face)
        if (!rule) {
          rule = face.rule().catch((reason: unknown) => {
            console.warn('font left out of the page picture', face.family, reason)
            return ''
          })
          this.rules.set(face, rule)
        }
        return rule
      }),
    )
    return rules.join('\n')
  }
}

function appFaces(): Face[] {
  const loaded = new Set(
    [...document.fonts]
      .filter((face) => face.status === 'loaded')
      .map((face) => plain(face.family).toLowerCase()),
  )
  const faces: Face[] = []
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue
      const family = plain(rule.style.getPropertyValue('font-family'))
      const file = /url\((["']?)(.*?)\1\)/.exec(rule.style.getPropertyValue('src'))?.[2]
      if (!file || !loaded.has(family.toLowerCase())) continue
      const address = new URL(file, sheet.href ?? document.baseURI).href
      const said = ['font-weight', 'font-style', 'unicode-range']
        .map((name) => [name, rule.style.getPropertyValue(name)] as const)
        .filter(([, value]) => value !== '')
        .map(([name, value]) => `${name}:${value};`)
        .join('')
      faces.push({
        family,
        rule: async () => {
          const bytes = new Uint8Array(await (await fetch(address)).arrayBuffer())
          return faceRule(family, bytes, said)
        },
      })
    }
  }
  return faces
}

function documentFaces(embedded: DocxParsed['embeddedFonts']): Face[] {
  return (embedded ?? []).map((font) => ({
    family: font.family,
    rule: () =>
      faceRule(
        font.family,
        new Uint8Array(font.data),
        `font-weight:${font.bold ? 700 : 400};font-style:${font.italic ? 'italic' : 'normal'};`,
      ),
  }))
}

async function faceRule(family: string, bytes: Uint8Array, said: string): Promise<string> {
  const address = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read a font'))
    reader.readAsDataURL(new Blob([bytes as BlobPart], { type: 'font/woff2' }))
  })
  return `@font-face{font-family:${quoted(family)};src:url(${address});${said}}`
}
