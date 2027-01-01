import { expect, it } from 'vitest'
import { handleApplyFormula, type DataToolsContext } from '../src/renderer/data-tools-actions'
function apply(formula: string) {
  const writes: string[] = []
  const sheet = { getRange: () => ({ setValue: ({ f }: { f: string }) => writes.push(f) }) }
  const workbook = {
    getActiveSheet: () => sheet,
    getActiveRange: () => ({ getRow: () => 0, getColumn: () => 0 }),
  }
  const ctx = {
    univerRef: { current: { univerAPI: { getActiveWorkbook: () => workbook } } },
    setMessage: () => {},
  } as unknown as DataToolsContext
  const error = handleApplyFormula(ctx, formula)
  return { error, writes }
}
it.each(['=A1)+(B1', '=SUM(A1))+(B2'])(
  'rejects premature closing parentheses in %s before writing',
  (formula) => {
    const { error, writes } = apply(formula)
    expect(writes).toEqual([])
    expect(error).not.toBeNull()
  },
)
it.each(['=SUM(Sales[Cost (USD])', `=SUM('Jan"('!A1)&")"`])(
  'allows literal parentheses in %s',
  (formula) => {
    expect(apply(formula)).toEqual({ error: null, writes: [formula] })
  },
)
