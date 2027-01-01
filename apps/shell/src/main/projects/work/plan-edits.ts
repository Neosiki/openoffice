import type { CannotChange } from '@genoffice/project-store/work-api'
import type { StoredCannot, StoredPlan } from './records'

/** Changes of a plan that the person makes or a second look at its documents. null: nothing changes */

/** A document that was to be copied is written anew from the same one instead, or copied after all */
export function withWay(plan: StoredPlan, id: string, how: 'new' | 'copy'): StoredPlan | null {
  const document = plan.documents.find((one) => one.id === id)
  if (document?.base === undefined || document.how === 'edit' || document.how === how) return null
  const { base } = document
  const others = document.from.filter((path) => path !== base)
  const next = { ...document, how, from: how === 'new' ? [base, ...others] : others }
  return { ...plan, documents: plan.documents.map((one) => (one.id === id ? next : one)) }
}

/** These documents of the plan cannot be changed or copied any more */
export function withCannot(
  plan: StoredPlan,
  found: ReadonlyMap<string, CannotChange>,
): StoredPlan | null {
  const out = plan.documents.flatMap((document): StoredCannot[] => {
    const { id, how, base } = document
    const why = found.get(id)
    const isFromBase = base !== undefined && (how === 'edit' || how === 'copy')
    return why && isFromBase ? [{ id, path: base, how, why, document }] : []
  })
  if (out.length === 0) return null
  const ids = new Set(out.map(({ id }) => id))
  return {
    ...plan,
    documents: plan.documents.filter(({ id }) => !ids.has(id)),
    cannot: [...(plan.cannot ?? []), ...out],
  }
}

/** One that could not be changed was looked at again: without `why` it goes up into the plan */
export function lookedAtAgain(
  plan: StoredPlan,
  id: string,
  why: CannotChange | null,
): StoredPlan | null {
  const entry = plan.cannot?.find((one) => one.id === id)
  if (!entry) return null
  if (why || !entry.document) {
    const now = { ...entry, why: why ?? entry.why }
    return { ...plan, cannot: plan.cannot!.map((one) => (one.id === id ? now : one)) }
  }
  return {
    ...plan,
    documents: [...plan.documents, entry.document],
    cannot: plan.cannot!.filter((one) => one.id !== id),
  }
}
