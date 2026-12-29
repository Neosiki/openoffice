import type { PlannedDocument } from '@genoffice/project-store/work-api'

/** When a document of the plan is written, as far as the plan alone can tell */
export type PlannedStart =
  | { how: 'now' }
  /** other work of the project goes first */
  | { how: 'behind' }
  | { how: 'nth'; place: number }
  /** names of the documents it needs */
  | { how: 'after'; names: string[] }

export interface StartOptions {
  oneByOne: boolean
  /** documents of earlier work are still to be written */
  behind: boolean
}

/** One after another it is the order of the plan, except that a needed document goes first */
function inTurn(documents: readonly PlannedDocument[]): PlannedDocument[] {
  const left = [...documents]
  const done: PlannedDocument[] = []
  while (left.length > 0) {
    const isLeft = (id: string): boolean => left.some((each) => each.id === id)
    // main refuses a circle; should one come after all, its first document ends it
    const next = Math.max(
      left.findIndex(({ after }) => !after.some(isLeft)),
      0,
    )
    done.push(...left.splice(next, 1))
  }
  return done
}

/** By the id of the document. Changes with what the person picks and takes off */
export function plannedStarts(
  documents: readonly PlannedDocument[],
  { oneByOne, behind }: StartOptions,
): Map<string, PlannedStart> {
  if (oneByOne) {
    return new Map(
      inTurn(documents).map(({ id }, index) => [
        id,
        index > 0 ? { how: 'nth', place: index + 1 } : { how: behind ? 'behind' : 'now' },
      ]),
    )
  }
  return new Map(
    documents.map(({ id, after }) => {
      const names = documents.filter((each) => after.includes(each.id)).map(({ name }) => name)
      return [id, names.length > 0 ? { how: 'after', names } : { how: 'now' }]
    }),
  )
}
