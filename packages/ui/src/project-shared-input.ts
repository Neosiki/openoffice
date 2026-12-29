import {
  SHARED_LIMITS,
  type ProposedShared,
  type SharedKind,
} from '@genoffice/project-store/bundle-api'

/** Values of the shared content as a model gives them: the input two project tools have in common */

const SHARED_KINDS = ['date', 'time', 'amount', 'text'] satisfies SharedKind[]

/** A list of values, without a description of its own */
export const SHARED_VALUES_SCHEMA = {
  type: 'array',
  minItems: 1,
  maxItems: SHARED_LIMITS.proposed,
  items: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        description:
          'the name of the item as the shared content has it, or a short name for a new one',
      },
      id: {
        type: 'string',
        description: 'the id of the item, only if you were given one',
      },
      kind: { type: 'string', enum: SHARED_KINDS },
      value: {
        type: 'string',
        description:
          'the new value: a date with its year (2027-03-21), a time (13:30), a whole ' +
          'amount (1180000) or one line of text',
      },
      currency: { type: 'string', description: 'amounts: ISO 4217 code, e.g. KRW' },
      short: {
        type: 'string',
        description: 'texts: the short form the documents use for it, if there is one',
      },
      from: { type: 'string', description: 'the file you read the new value in, if any' },
    },
    required: ['name', 'kind', 'value'],
  },
}

/** One value of the tool's input as main takes it; main says what is wrong with it */
export function proposedShared(change: unknown): ProposedShared {
  if (!change || typeof change !== 'object') return change as ProposedShared
  const given = change as Record<string, unknown>
  const item: Record<string, unknown> = {
    raw: typeof given.value === 'number' ? String(given.value) : given.value,
  }
  for (const key of ['id', 'name', 'kind', 'currency', 'short', 'from']) {
    const value = given[key]
    // models fill in what they have nothing for with an empty text
    if (typeof value === 'string' ? value.trim() : value !== undefined) item[key] = value
  }
  return item as unknown as ProposedShared
}
