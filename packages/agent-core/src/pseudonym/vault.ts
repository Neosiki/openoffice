/**
 * In-memory local pseudonym vault for AI privacy protection.
 *
 * Maps detected PII values consistently to short placeholder tags (`{{성명1}}`,
 * `{{주민번호1|1980년대·남}}`, `{{전화번호1}}`) before text is sent to a model, and
 * restores real values locally (with Korean postposition agreement) before writing back
 * to a document. Unknown pseudonym tags during restoration fail closed to prevent
 * hallucinated tags from leaking into saved documents.
 */

import { detectKoreanPii, type PiiKind, type PrivacyLevel } from './detectors-ko'
import { adjustFollowingParticle } from './korean-particles'

const KIND_PREFIX: Record<PiiKind, string> = {
  rrn: '주민번호',
  phone: '전화번호',
  email: '이메일',
  card: '카드번호',
  account: '계좌번호',
  bizno: '사업자번호',
  name: '성명',
  address: '주소',
  other_id: '식별번호',
  custom: '보호항목',
}

export interface VaultEntry {
  /** canonical tag without braces, e.g. "성명1" or "주민번호1|1980년대·남" */
  tag: string
  /** full marker shown to the model, e.g. "{{성명1}}" */
  marker: string
  kind: PiiKind
  /** original value; kept strictly in local memory */
  value: string
  hint?: string
}

/** Public metadata safe to render in the UI without exposing real values. */
export interface VaultSummaryItem {
  marker: string
  kind: PiiKind
  hint?: string
}

const PSEUDONYM_MARKER_RE =
  /\{\{((?:주민번호|전화번호|이메일|카드번호|계좌번호|사업자번호|성명|주소|식별번호|보호항목)\d+(?:\|[^{}]+)?)\}\}/g

/** One key for one person's number, however it is written: `+82 10-…` and `010…` are the same. */
export function canonicalKey(kind: PiiKind, value: string): string {
  if (kind === 'phone') {
    return `phone:${value.replace(/[^0-9]/g, '').replace(/^(?:00)?820?(?=[1-7])/, '0')}`
  }
  const v =
    kind === 'rrn' || kind === 'card' || kind === 'bizno' || kind === 'account'
      ? value.replace(/[^0-9]/g, '')
      : value.trim()
  return `${kind}:${v}`
}

export class UnknownPseudonymTagError extends Error {
  readonly tags: readonly string[]
  constructor(tags: readonly string[]) {
    super(`Unknown pseudonym tag(s): ${tags.join(', ')}`)
    this.name = 'UnknownPseudonymTagError'
    this.tags = tags
  }
}

export class PseudonymVault {
  private level: PrivacyLevel
  private readonly customTerms = new Set<string>()
  private readonly byKey = new Map<string, VaultEntry>()
  /** other spellings of a value in `byKey`, by kind and exact text */
  private readonly bySpelling = new Map<string, VaultEntry>()
  private readonly byMarker = new Map<string, VaultEntry>()
  private readonly byBaseId = new Map<string, VaultEntry>()
  private readonly counters = new Map<PiiKind, number>()

  constructor(level: PrivacyLevel = 'standard') {
    this.level = level
  }

  getLevel(): PrivacyLevel {
    return this.level
  }

  setLevel(level: PrivacyLevel): void {
    this.level = level
  }

  addCustomTerm(term: string): void {
    const clean = term.trim()
    if (clean.length >= 2) this.customTerms.add(clean)
  }

  clear(): void {
    this.byKey.clear()
    this.bySpelling.clear()
    this.byMarker.clear()
    this.byBaseId.clear()
    this.counters.clear()
  }

  size(): number {
    return this.byKey.size
  }

  /** Safe list of active pseudonym markers (never contains real values). */
  listMarkers(): VaultSummaryItem[] {
    return [...this.byKey.values()].map((e) => ({
      marker: e.marker,
      kind: e.kind,
      ...(e.hint ? { hint: e.hint } : {}),
    }))
  }

  /** Look up an entry by full marker (`{{성명1}}`) or base id (`성명1`). */
  resolve(tagOrMarker: string): VaultEntry | undefined {
    const trimmed = tagOrMarker.trim()
    const direct = this.byMarker.get(trimmed)
    if (direct) return direct
    const inner =
      trimmed.startsWith('{{') && trimmed.endsWith('}}') ? trimmed.slice(2, -2) : trimmed
    const base = inner.split('|')[0] ?? ''
    return this.byBaseId.get(base)
  }

  /** Register a value (or reuse existing mapping) and return its marker. */
  register(kind: PiiKind, value: string, hint?: string): VaultEntry {
    const key = canonicalKey(kind, value)
    const existing = this.byKey.get(key)
    if (existing) return existing

    const seq = (this.counters.get(kind) ?? 0) + 1
    this.counters.set(kind, seq)
    const baseId = `${KIND_PREFIX[kind]}${seq}`
    const tag = hint ? `${baseId}|${hint}` : baseId
    const marker = `{{${tag}}}`
    const entry: VaultEntry = { tag, marker, kind, value, ...(hint ? { hint } : {}) }
    this.byKey.set(key, entry)
    this.byMarker.set(marker, entry)
    this.byBaseId.set(baseId, entry)
    return entry
  }

  /**
   * The marker that restores `value` exactly as it is written here. A number first seen as
   * `010-1234-5678` keeps `{{전화번호1}}`; the same one as `010 1234 5678` gets
   * `{{전화번호1|표기2}}`, or an edit would rewrite it, and a search for it would find nothing.
   */
  private registerSpelling(kind: PiiKind, value: string, hint?: string): VaultEntry {
    const first = this.register(kind, value, hint)
    if (first.value === value || first.value.trim() === value.trim()) return first
    const known = this.bySpelling.get(`${kind}:${value}`)
    if (known) return known
    let nth = 2
    while (this.byMarker.has(`{{${first.tag}|표기${nth}}}`)) nth++
    const tag = `${first.tag}|표기${nth}`
    const entry: VaultEntry = { ...first, tag, marker: `{{${tag}}}`, value }
    this.bySpelling.set(`${kind}:${value}`, entry)
    this.byMarker.set(entry.marker, entry)
    return entry
  }

  /**
   * Mask PII in `text` before sending to a model.
   * Also replaces any already-known values even when they reappear without a label.
   */
  maskText(text: string): string {
    if (!text) return text

    // Pass 1: detect new PII spans
    const spans = detectKoreanPii(text, {
      level: this.level,
      customTerms: [...this.customTerms],
    })
    let out = ''
    let cursor = 0
    for (const span of spans) {
      out += text.slice(cursor, span.start)
      const entry = this.registerSpelling(span.kind, span.value, span.hint)
      out += entry.marker
      cursor = span.end
    }
    out += text.slice(cursor)

    // Pass 2: mask re-occurrences of already-known values (longest first) outside existing markers
    if (this.byKey.size > 0) {
      const known = [...this.byKey.values(), ...this.bySpelling.values()].sort(
        (a, b) => b.value.length - a.value.length,
      )
      for (const entry of known) {
        if (entry.value.length < 2) continue
        if (!out.includes(entry.value)) continue
        // Split around markers so we never corrupt inside `{{...}}`
        const parts = out.split(/(\{\{[^{}]+\}\})/g)
        for (let i = 0; i < parts.length; i += 2) {
          const seg = parts[i]
          if (seg && seg.includes(entry.value)) {
            parts[i] = seg.split(entry.value).join(entry.marker)
          }
        }
        out = parts.join('')
      }
    }

    return out
  }

  /**
   * Restore real values from pseudonym markers before writing to the document.
   * Throws `UnknownPseudonymTagError` (fail-closed) if any pseudonym-shaped marker is unknown.
   */
  unmaskText(text: string, options: { adjustParticles?: boolean } = {}): string {
    if (!text || !text.includes('{{')) return text
    const adjust = options.adjustParticles !== false

    const matches = [...text.matchAll(PSEUDONYM_MARKER_RE)]
    if (matches.length === 0) return text

    const unknown: string[] = []
    for (const m of matches) {
      if (!this.resolve(m[0])) unknown.push(m[0])
    }
    if (unknown.length > 0) {
      throw new UnknownPseudonymTagError([...new Set(unknown)])
    }

    let result = ''
    let cursor = 0
    for (const m of matches) {
      const start = m.index ?? 0
      const end = start + m[0].length
      const entry = this.resolve(m[0])!
      result += text.slice(cursor, start)
      result += entry.value

      // Adjust Korean particle right after the marker when requested
      if (adjust) {
        const tail = text.slice(end)
        const adjusted = adjustFollowingParticle(entry.value, tail)
        if (adjusted !== tail) {
          // only the head changed; what both end with is text still to be read
          let same = 0
          while (same < tail.length && adjusted.at(-1 - same) === tail.at(-1 - same)) same++
          result += adjusted.slice(0, adjusted.length - same)
          cursor = end + tail.length - same
          continue
        }
      }
      cursor = end
    }
    result += text.slice(cursor)
    return result
  }

  /** Check whether text still contains any active pseudonym marker. */
  hasMarkers(text: string): boolean {
    PSEUDONYM_MARKER_RE.lastIndex = 0
    return PSEUDONYM_MARKER_RE.test(text)
  }
}
