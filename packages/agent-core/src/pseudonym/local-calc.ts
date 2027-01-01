/**
 * Local privacy-preserving evaluator for pseudonymized fields.
 *
 * Lets the AI answer factual checks ("is the applicant at least 19 years old?",
 * "are the applicant and account holder the same person?", "how many phone numbers exist?")
 * strictly on this PC without ever sending the underlying PII to the model.
 */

import type { PiiKind } from './detectors-ko'
import { canonicalKey, type PseudonymVault } from './vault'

export type LocalCalcQuery =
  | { op: 'age'; tag: string; asOf?: string }
  | { op: 'sex'; tag: string }
  | { op: 'same'; tagA: string; tagB: string }
  | { op: 'count'; kind?: PiiKind }

export type LocalCalcResult =
  { ok: true; value: number | string | boolean } | { ok: false; error: string }

function parseRrnBirth(
  value: string,
): { year: number; month: number; day: number; sex: 'M' | 'F' } | null {
  const d = value.replace(/[^0-9]/g, '')
  if (d.length !== 13) return null
  const yy = Number(d.slice(0, 2))
  const month = Number(d.slice(2, 4))
  const day = Number(d.slice(4, 6))
  const g = Number(d[6])
  if (g < 1 || g > 8) return null
  const century = g === 1 || g === 2 || g === 5 || g === 6 ? 1900 : 2000
  return { year: century + yy, month, day, sex: g % 2 === 1 ? 'M' : 'F' }
}

/**
 * The calendar day a question is about: today on this PC, or the day `asOf` names.
 * Only a bare ISO date is read as UTC by `Date`; everything else is local time.
 */
function dayOf(asOf: string | undefined): { year: number; month: number; day: number } | null {
  const iso = /^\s*(\d{4})-(\d{2})-(\d{2})\s*$/.exec(asOf ?? '')
  const date = iso
    ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    : asOf
      ? new Date(asOf)
      : new Date()
  if (Number.isNaN(date.getTime())) return null
  // 2026-13-01 is no date, and `new Date` with numbers would go on into the next year
  if (iso && date.getMonth() !== Number(iso[2]) - 1) return null
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() }
}

export function evaluatePrivateField(
  vault: PseudonymVault,
  query: LocalCalcQuery,
): LocalCalcResult {
  switch (query.op) {
    case 'age': {
      const entry = vault.resolve(query.tag)
      if (!entry || entry.kind !== 'rrn') {
        return { ok: false, error: 'tag does not refer to a known resident registration number' }
      }
      const birth = parseRrnBirth(entry.value)
      if (!birth) return { ok: false, error: 'could not parse birth date from value' }
      const ref = dayOf(query.asOf)
      if (!ref) {
        return { ok: false, error: 'asOf must be a valid ISO date (YYYY-MM-DD)' }
      }
      let age = ref.year - birth.year
      const mDiff = ref.month - birth.month
      if (mDiff < 0 || (mDiff === 0 && ref.day < birth.day)) age -= 1
      return { ok: true, value: age }
    }
    case 'sex': {
      const entry = vault.resolve(query.tag)
      if (!entry || entry.kind !== 'rrn') {
        return { ok: false, error: 'tag does not refer to a known resident registration number' }
      }
      const birth = parseRrnBirth(entry.value)
      if (!birth) return { ok: false, error: 'could not parse sex from value' }
      return { ok: true, value: birth.sex === 'M' ? '남' : '여' }
    }
    case 'same': {
      const a = vault.resolve(query.tagA)
      const b = vault.resolve(query.tagB)
      if (!a || !b) return { ok: false, error: 'one or both tags are unknown' }
      return {
        ok: true,
        value:
          a.value.trim() === b.value.trim() ||
          (a.kind === b.kind && canonicalKey(a.kind, a.value) === canonicalKey(b.kind, b.value)),
      }
    }
    case 'count': {
      const items = vault.listMarkers()
      const filtered = query.kind ? items.filter((i) => i.kind === query.kind) : items
      return { ok: true, value: filtered.length }
    }
  }
}
