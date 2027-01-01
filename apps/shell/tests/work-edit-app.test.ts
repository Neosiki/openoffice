/** Documents changed and copied by the whole work of a project, from the message to the file */
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setAiRunGuard } from '@genoffice/electron-utils/ai-run-guard'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { xlsxSidecarPath } from '../../../packages/cli/src/resources'
import { createDriveRunGuard } from '../src/main/drive/drive-consent'
import { sheetCommand } from '../src/main/projects/work/writers/sheet-command'
import { changed, held } from './helpers/bundle-sheet-command'
import { settingsFor, WorkApp, writes, type Turn } from './helpers/work-app'
import { commandDeps, realCommand } from './work-command-double'

const PLAN = '# Plan\n\nLunch is a box.\n\nWe meet at Town Hall.\n'
const CHANGED = PLAN.replace('We meet at Town Hall.', 'changed')

let app: WorkApp
const guard = () => {
  const { check } = createDriveRunGuard({
    documentOf: () => null,
    isDrivePath: (path) => app.driveCopies.has(path) || app.work.isFromDrive(path),
    refusal: () => 'no Drive files for this one',
    taskHoldsDrive: (taskId) => app.work.taskHoldsDrive(taskId),
  })
  setAiRunGuard('drive', check)
}
beforeEach(async () => {
  app = await WorkApp.open({
    ...{ 'sub/plan.md': PLAN, 'old.md': '2026\n', 'budget.md': 'Lunch: 100\n\nBus: 50\n' },
    ...{ 'other.md': PLAN, 'third.md': PLAN },
  })
  app.hasRealDocuments = true
  guard()
  app.model = changes
})
afterEach(async () => {
  setAiRunGuard('drive', null)
  await app.end()
})

/** Changes the last line of a document that is there; a new one is written */
function changes(turn: Turn): void {
  const { request, results, call } = turn
  if (!request.tools?.some(({ name }) => name === 'change_document')) return writes(turn)
  const last = results?.[0]
  if (last === undefined) call('read_document', {})
  else if (last.includes('(Lines ')) {
    const at = Number([...last.matchAll(/^(\d+)\| /gm)].at(-1)![1])
    call('change_document', { changes: [{ at, text: 'changed' }], done: true })
  } else turn.say('changed it')
}
/** The same after it read a file of the project */
const reading =
  (path: string) =>
  (turn: Turn): void => {
    const isRead = turn.request.messages.some(
      (message) =>
        message.role === 'tool' && message.results.some(({ output }) => output.startsWith(path)),
    )
    if (!isRead && !turn.results) return turn.call('project_read', { path })
    if (turn.results?.[0]?.startsWith(path)) {
      const isEdit = turn.request.tools?.some(({ name }) => name === 'change_document')
      return isEdit
        ? turn.call('read_document', {})
        : turn.call('write_document', { content: 'x', more: false })
    }
    changes(turn)
  }
const edit = (path = 'sub/plan.md') => ({ how: 'edit', path, summary: 'a buffet', format: '' })
const copy = { how: 'copy', path: 'old.md', name: '2027', format: '' }
const isOver = () => app.documents().every(({ state }) => ['done', 'stopped'].includes(state.kind))
const at = (path: string) => join(app.root, ...path.split('/'))
const entry = (path: string) => app.bundle().documents.find((one) => one.path === path)
const kept = () => {
  const dir = join(app.userData, 'project-work', app.id)
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.base')) : []
}
/** Every document of the project gets its text again as its tab reads it */
const look = () => app.snapshot()
const stale = () => app.work.service.open(app.id)?.stale

it('a plan with one of each ends in changes, a copy and a new document', async () => {
  await app.request([edit(), copy, 'New'])
  await app.startPlan()
  await app.until(() => app.happened('finished').length === 1)
  expect(app.standing()).toEqual({ 'plan.md': 'done', '2027.md': 'done', 'New.md': 'done' })
  expect(app.disk('sub/plan.md')).toBe(CHANGED)
  expect(app.disk('old.md')).toBe('2026\n')
  expect(app.disk('2027.md')).toBe('changed\n')
  // what a copy was made from is one of its sources
  expect(entry('2027.md')).toMatchObject({ role: 'made', madeFrom: ['old.md'] })
  expect(entry('sub/plan.md')).toEqual({ path: 'sub/plan.md', role: 'made', by: 'app' })
  expect(app.written).toEqual([at('sub/plan.md'), at('2027.md'), at('New.md')])
  await app.until(() => kept().length === 0)

  await app.untilNotes(5)
  const [, note] = await app.notes()
  expect(note).toMatchObject({ note: 'changed', path: 'sub/plan.md', made: 1, left: 0 })
  expect(await app.service.changes(app.id, 'sub/plan.md')).toMatchObject({
    runs: [{ byAi: { summary: 'a buffet', left: [] } }],
  })
  expect(await app.service.revert(app.id, 'sub/plan.md', false)).toEqual({ status: 'ok' })
  expect(app.disk('sub/plan.md')).toBe(PLAN)
})

describe('three documents of which one is not saved', () => {
  it('are changed as soon as each is free, and the person’s own words stay', async () => {
    app.states.set(at('other.md'), 'dirty')
    await app.request([edit(), edit('other.md'), edit('third.md')])
    await app.startPlan('together')
    await app.until(() => app.happened('made').length === 2)
    expect(app.documents().map(({ state }) => state)).toMatchObject([
      { kind: 'done' },
      { kind: 'waiting', for: { how: 'unsaved', ready: false } },
      { kind: 'done' },
    ])
    expect(app.disk('other.md')).toBe(PLAN)
    app.states.set(at('other.md'), 'clean')
    await app.service.documentSaved(at('other.md'))
    await app.until(() => app.happened('finished').length === 1)
    expect(app.disk('other.md')).toBe(CHANGED)
    expect(app.reopened).toContain(at('other.md'))
    expect((await app.notes()).map(({ note }) => note)).toContain('waits')
  })

  it('go in later when the person begins to write meanwhile, but for what they changed', async () => {
    const own = PLAN.replace('Town Hall', 'the station')
    app.model = async (turn) => {
      // the AI is at it, and the person types
      if (turn.results?.[0]?.includes('(Lines ')) app.states.set(at('sub/plan.md'), 'dirty')
      changes(turn)
    }
    await app.request([edit()])
    await app.startPlan()
    await app.until(() => app.happened('waits').length === 1)
    expect(app.documents()[0]!.state).toEqual({
      ...{ kind: 'waiting', for: { how: 'unsaved', ready: true } },
    })
    writeFileSync(at('sub/plan.md'), own)
    app.states.set(at('sub/plan.md'), 'clean')
    await app.service.documentSaved(at('sub/plan.md'))
    await app.until(isOver)
    expect(app.documents()[0]!.state).toMatchObject({ changed: { made: 0, left: 1 } })
    expect(app.disk('sub/plan.md')).toBe(own)
    const list = await app.service.changes(app.id, 'sub/plan.md')
    const { id, byAi } = list!.runs[0]!
    expect(byAi!.left).toMatchObject([{ now: 'We meet at the station.', wanted: 'changed' }])
    expect(await app.service.takeLeft(app.id, 'sub/plan.md', id, byAi!.left[0]!.id)).toEqual({
      status: 'ok',
    })
    expect(app.disk('sub/plan.md')).toBe(CHANGED)
  })
})

describe.skipIf(!xlsxSidecarPath())('a real workbook, with the real command', () => {
  it('gets a new row that its sum takes in, and a formula that is worked out', async () => {
    const budget = new Uint8Array(
      readFileSync(join(import.meta.dirname, 'fixtures', 'budget.xlsx')),
    )
    app.runSheet = sheetCommand(commandDeps(realCommand()).deps)
    app.write('budget.xlsx', budget)
    const sheet = '예산'
    const changes = [
      { sheet, rowsAfter: 5, count: 1, cells: [{ A: '떡', B: 2500, C: 120, D: '=B{row}*C{row}' }] },
      { sheet, cell: 'H9', value: '=C3+1' },
    ]
    app.model = (turn) => {
      if (!turn.results) return turn.call('read_document', {})
      if (!turn.results[0]!.includes('(Sheets: ')) return turn.say('다 고쳤습니다.')
      return turn.call('change_document', { changes, done: true })
    }
    await app.request([edit('budget.xlsx')])
    await app.startPlan()
    await app.until(isOver, 60_000)
    const after = held(new Uint8Array(readFileSync(at('budget.xlsx'))))[sheet]!
    expect(app.documents()[0]!.state).toMatchObject({ kind: 'done', changed: { left: 0 } })
    expect(held(budget)[sheet]).toMatchObject({ A6: '합계', D6: '=SUM(D2:D5) → 1620000' })
    expect(after).toMatchObject({
      ...{ A6: '떡', D6: '=B6*C6 → 300000' },
      ...{ A7: '합계', D7: '=SUM(D2:D6) → 1920000' },
      // it was asked for in row 9, above which the new row came in
      H10: '=C3+1 → 121',
    })
  }, 120_000)

  it('gets formulas and values; a cell the person wrote waits for a press', async () => {
    const budget = readFileSync(join(import.meta.dirname, 'fixtures', 'budget.xlsx'))
    app.runSheet = sheetCommand(commandDeps(realCommand()).deps)
    app.write('budget.xlsx', budget)
    const sheet = '예산'
    const [before] = [held(new Uint8Array(budget))[sheet]!]
    const changes = [
      { sheet, cell: 'C3', value: 7 },
      { sheet, cell: 'C4', value: 9 },
      { sheet, cell: 'H9', value: '=C3+1' },
    ]
    let isTyped = false
    app.model = (turn) => {
      if (!turn.results) return turn.call('read_document', {})
      if (!turn.results[0]!.includes('(Sheets: ')) return turn.say('다 고쳤습니다.')
      // the person saves another number meanwhile
      if (!isTyped) app.write('budget.xlsx', typed)
      isTyped = true
      return turn.call('change_document', { changes, done: true })
    }
    const own = await changed(new Uint8Array(budget), [{ sheet, cell: 'C4', value: 5 }], {
      command: { run: app.runSheet },
    })
    const typed = own.after
    await app.request([edit('budget.xlsx')])
    await app.startPlan()
    await app.until(isOver, 60_000)
    expect(app.documents()[0]!.state).toMatchObject({ changed: { made: 2, left: 1 } })
    const cells = () => held(new Uint8Array(readFileSync(at('budget.xlsx'))))[sheet]!
    expect(before.C4).not.toBe('5')
    expect(cells()).toMatchObject({ C3: '7', C4: '5', H9: '=C3+1 → 8' })
    const [run] = (await app.service.changes(app.id, 'budget.xlsx'))!.runs
    const left = run!.byAi!.left[0]!
    expect(await app.service.takeLeft(app.id, 'budget.xlsx', run!.id, left.id)).toEqual({
      status: 'ok',
    })
    expect(cells()).toMatchObject({ C3: '7', C4: '9', H9: '=C3+1 → 8' })
  }, 120_000)
})

describe('an app that is gone in the middle', () => {
  /** Nothing after `isThere` happens any more; then the app starts again and the person goes on */
  const crashAt = async (isThere: () => boolean) => {
    await app.request([edit()])
    await app.startPlan()
    await app.until(isThere)
    await app.launch()
    app.hasRealDocuments = true
    expect(app.standing()).toEqual({ 'plan.md': 'stopped: app-closed' })
  }
  const goOn = async () => {
    const before = app.turns.length
    expect(await app.work.service.resume(app.id)).toEqual({ status: 'ok' })
    await app.until(() => app.standing()['plan.md'] === 'done')
    expect(app.disk('sub/plan.md')).toBe(CHANGED)
    await app.until(() => kept().length === 0)
    return app.turns.length - before
  }
  const never = () => new Promise<never>(() => {})

  it('before the changes are made begins anew with the document of now', async () => {
    app.model = (turn) => turn.hang()
    await crashAt(() => app.turns.length === 1)
    expect(kept()).toHaveLength(1)
    app.model = changes
    writeFileSync(at('sub/plan.md'), `New first line.\n\n${PLAN}`)
    await app.work.service.resume(app.id)
    await app.until(() => app.standing()['plan.md'] === 'done')
    expect(app.disk('sub/plan.md')).toBe(`New first line.\n\n${CHANGED}`)
  })

  it('with changes gathered goes on from the document they belong to', async () => {
    app.model = (turn) => {
      if (turn.results?.[0]?.startsWith('Kept')) return turn.hang()
      if (!turn.results?.[0]?.includes('(Lines ')) return changes(turn)
      return turn.call('change_document', { changes: [{ at: 1, text: '# The plan' }] })
    }
    const isHanging = () => app.turns.length === 3 && app.active === 1
    await crashAt(isHanging)
    // the lines of the document have other numbers by now
    writeFileSync(at('sub/plan.md'), `New first line.\n\n${PLAN}`)
    app.model = changes
    await app.work.service.resume(app.id)
    await app.until(() => app.standing()['plan.md'] === 'done')
    expect(app.disk('sub/plan.md')).toBe(
      `New first line.\n\n${CHANGED.replace('# Plan', '# The plan')}`,
    )
  })

  it('with changes gathered shows no model what the person hid since', async () => {
    app.model = (turn) => {
      if (turn.results?.[0]?.startsWith('Kept')) return turn.hang()
      if (!turn.results?.[0]?.includes('(Lines ')) return changes(turn)
      return turn.call('change_document', { changes: [{ at: 1, text: '# The plan' }] })
    }
    await crashAt(() => app.turns.length === 3 && app.active === 1)
    const mark = '<span class="redact-span" data-redaction="" data-label="Place">Town Hall</span>'
    writeFileSync(at('sub/plan.md'), PLAN.replace('Town Hall', mark))
    app.model = changes
    await app.work.service.resume(app.id)
    await app.until(() => app.standing()['plan.md'] === 'stopped: cannot')
    expect(app.turns).toHaveLength(3)
  })

  it('before the changes are in puts them in without a model', async () => {
    let isAsked = false
    // the next start has a service of its own
    app.service.revisions.land = () => ((isAsked = true), never())
    await crashAt(() => isAsked)
    expect(await goOn()).toBe(0)
  })

  it('after they are in, and before anybody noted it, does not put them in twice', async () => {
    let isIn = false
    const { land } = app.service.revisions
    app.service.revisions.land = async (ask) => {
      await land(ask)
      isIn = true
      return never()
    }
    await crashAt(() => isIn)
    expect(app.disk('sub/plan.md')).toBe(CHANGED)
    expect(await goOn()).toBe(0)
    expect((await app.service.changes(app.id, 'sub/plan.md'))!.runs).toHaveLength(1)
    expect(entry('sub/plan.md')).toMatchObject({ role: 'made' })
  })

  it('leaves no copy of a document whose work was taken off meanwhile', async () => {
    app.model = (turn) => turn.hang()
    await crashAt(() => app.turns.length === 1)
    writeFileSync(join(app.userData, 'project-work', app.id, 'gone.base'), 'x')
    await app.launch()
    await app.until(() => kept().length === 1 && !kept().includes('gone.base'))
    await app.work.service.remove(app.id)
    // [Undo] may bring it back
    expect(kept()).toHaveLength(1)
    app.work.left(app.id)
    await app.until(() => kept().length === 0)
  })
})

describe('a document nobody had decided about', () => {
  const never = (turn: Turn) => turn.hang()
  it('is one the person makes from the start on, and undecided again when they take it off', async () => {
    app.model = never
    await app.request([edit()])
    expect(existsSync(app.bundlePath())).toBe(false)
    await app.startPlan()
    expect(entry('sub/plan.md')).toMatchObject({ role: 'made' })
    await app.until(() => app.turns.length === 1)
    await app.work.service.stop(app.id)
    await app.work.service.remove(app.id)
    expect(entry('sub/plan.md')).toBe(undefined)
    await app.work.service.undoRemove(app.id)
    expect(entry('sub/plan.md')).toMatchObject({ role: 'made' })
  })

  it('stays theirs while other work on it is left, and what they decided stays in any case', async () => {
    app.model = never
    await app.request([edit()])
    await app.startPlan()
    await app.request([edit()])
    await app.startPlan()
    await app.until(() => app.turns.length === 1)
    await app.work.service.stop(app.id)
    const [first, second] = app.documents()
    await app.work.service.remove(app.id, first!.id)
    expect(entry('sub/plan.md')).toMatchObject({ role: 'made' })
    await app.work.service.remove(app.id, second!.id)
    expect(entry('sub/plan.md')).toBe(undefined)

    await app.make('other.md')
    await app.request([edit('other.md')])
    await app.startPlan()
    await app.work.service.stop(app.id)
    await app.work.service.remove(app.id)
    expect(entry('other.md')).toMatchObject({ role: 'made', by: 'person' })
  })
})

describe('a document that holds Drive content', () => {
  it.each([
    ['edit', edit(), 'sub/plan.md', 'plan.md'],
    ['copy', copy, 'old.md', '2027.md'],
    // it is told of the file before it reads it
    ['source', { ...edit(), from: ['budget.md'] }, 'budget.md', 'plan.md'],
  ])('is not given to a free connection (%s)', async (_how, asked, path, name) => {
    app.driveCopies.add(at(path))
    app.settings = settingsFor('gemini')
    await app.request([asked])
    if (app.work.service.open(app.id)?.plan) await app.startPlan()
    await app.until(isOver)
    expect(app.standing()).toEqual({ [name]: 'stopped: drive' })
    expect(app.turns).toEqual([])

    // to another one it is, and what comes of it is marked
    app.settings = settingsFor('anthropic')
    await app.work.service.resume(app.id)
    await app.until(() => app.standing()[name] === 'done')
    expect(app.work.isFromDrive(at(name === '2027.md' ? name : 'sub/plan.md'))).toBe(true)
  })

  it('is marked before the document gets any of it', async () => {
    app.driveCopies.add(at('budget.md'))
    let wasMarked: boolean | null = null
    app.beforeReplace = (path) => {
      if (path === at('sub/plan.md')) wasMarked = app.work.isFromDrive(path)
    }
    app.model = reading('budget.md')
    await app.request([edit()])
    await app.startPlan()
    await app.until(isOver)
    expect(wasMarked).toBe(true)
  })
})

it('a document that went while it waited stops alone', async () => {
  await app.request([edit(), 'New'])
  rmSync(at('sub/plan.md'))
  // the plan says so first; the rest starts with the next press
  expect(await app.startPlan()).toEqual({ status: 'changed' })
  await app.startPlan()
  await app.until(isOver)
  expect(app.standing()).toEqual({ 'New.md': 'done' })
})

it('a document that began to track changes meanwhile stops, and goes on once it does not', async () => {
  await app.request([edit()])
  const { mayChange } = app.service.revisions
  let asks = 0
  // the start still finds it fit
  app.service.revisions.mayChange = async (...about) =>
    ++asks === 2 ? 'tracked' : mayChange(...about)
  await app.startPlan()
  await app.until(isOver)
  expect(app.standing()).toEqual({ 'plan.md': 'stopped: cannot' })
  expect(app.turns).toEqual([])
  await app.work.service.resume(app.id)
  await app.until(() => app.standing()['plan.md'] === 'done')
  expect(app.disk('sub/plan.md')).toBe(CHANGED)
})

describe('a source that changes', () => {
  const makeFrom = async (name: string, path = 'budget.md') => {
    app.model = reading(path)
    await app.request([{ name }])
    if (app.work.service.open(app.id)?.plan) await app.startPlan()
    await app.until(() => app.disk(`${name}.md`) !== null && isOver())
    app.model = changes
  }

  it('is told with the document, and settled by [Keep as is]', async () => {
    await makeFrom('Talk')
    await look()
    expect(stale()).toBe(undefined)
    app.write('budget.md', 'Lunch: 300\n\nBus: 50\n')
    await look()
    await app.until(stale)
    expect(stale()).toEqual([{ path: 'Talk.md', sources: ['budget.md'] }])
    expect(await app.work.service.keepAsIs(app.id, 'Talk.md')).toEqual({ status: 'ok' })
    expect(stale()).toBe(undefined)
    await look()
    await app.launch()
    app.hasRealDocuments = true
    await look()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(stale()).toBe(undefined)
    // from here on it is told again
    app.write('budget.md', 'Lunch: 400\n\nBus: 50\n')
    await look()
    await app.until(stale)
  })

  it('is reflected by a plan of one document, whose run knows the difference', async () => {
    await makeFrom('Talk')
    const turns = app.turns.length
    app.write('budget.md', 'Lunch: 300\n\nBus: 50\n')
    await look()
    await app.until(stale)
    expect(await app.work.service.reflect(app.id, 'Talk.md')).toEqual({ status: 'ok' })
    expect(app.turns).toHaveLength(turns)
    const plan = await app.plan()
    expect(plan.documents).toMatchObject([
      {
        ...{ how: 'edit', base: 'Talk.md', from: ['budget.md'] },
        summary: 'budget.md에서 바뀐 내용을 반영',
      },
    ])
    await app.startPlan()
    await app.until(() => app.disk('Talk.md') === 'changed\n')
    await app.until(isOver)
    const { system } = app.turns[turns]!.request
    expect(system).toContain('- Lunch: 100\n+ Lunch: 300')
    expect(system).not.toContain('Bus: 50')
    await look()
    expect(stale()).toBe(undefined)
    expect(entry('Talk.md')).toMatchObject({ madeFrom: ['budget.md'] })
    expect(await app.work.service.reflect(app.id, 'Talk.md')).toEqual({ status: 'gone' })
    // the document has one row, whatever was done to it
    expect(app.documents()).toHaveLength(1)
  })

  it('that hides something since is told without the lines that went', async () => {
    await makeFrom('Talk')
    const turns = app.turns.length
    app.write('budget.md', 'Lunch: {{amount}}\n\nBus: 50\n')
    await look()
    await app.until(stale)
    await app.work.service.reflect(app.id, 'Talk.md')
    await app.startPlan()
    await app.until(() => app.turns.length > turns)
    const { system } = app.turns[turns]!.request
    expect(system).toContain('+ Lunch: {{amount}}')
    expect(system).not.toContain('Lunch: 100')
  })

  it('and is hidden between the plan and the start does not get to the model', async () => {
    await makeFrom('Talk')
    const turns = app.turns.length
    app.write('budget.md', 'Lunch: 300\n\nBus: 50\n')
    await look()
    await app.until(stale)
    await app.work.service.reflect(app.id, 'Talk.md')
    await app.guide.addIgnore(app.id, 'budget.md')
    await app.startPlan()
    await app.until(() => app.turns.length > turns)
    expect(app.turns[turns]!.request.system).not.toContain('Lunch: 300')
    // and nobody is told of it either
    await look()
    expect(stale()).toBe(undefined)
  })

  it('held Drive content when it was read: so does what is told of it', async () => {
    app.driveCopies.add(at('budget.md'))
    await makeFrom('Talk')
    const turns = app.turns.length
    // another file took its place, which is none of Drive’s
    app.driveCopies.clear()
    app.write('budget.md', 'Lunch: 300\n\nBus: 50\n')
    await look()
    await app.until(stale)
    rmSync(join(app.userData, 'project-drive-marks.json'))
    await app.launch()
    app.hasRealDocuments = true
    guard()
    await look()
    await app.until(stale)
    app.settings = settingsFor('gemini')
    await app.work.service.reflect(app.id, 'Talk.md')
    await app.startPlan()
    await app.until(isOver)
    expect(app.standing()).toEqual({ 'Talk.md': 'stopped: drive' })
    expect(app.turns).toHaveLength(turns)
  })

  it('by an alignment is none, unless it had changed before', async () => {
    app.write('budget.md', 'We meet on 2027-03-13.\n\nLunch: 100\n')
    await app.service.saveShared(app.id, { kind: 'date', name: 'Day', raw: '2027-03-13' })
    await app.make('budget.md')
    await makeFrom('Talk')
    const [day] = (await app.snapshot()).shared
    const alignTo = async (raw: string) => {
      const saved = { id: day!.id, kind: 'date' as const, name: 'Day', raw }
      await app.service.saveShared(app.id, saved)
      expect(await app.align()).toMatchObject({ status: 'ok' })
    }
    await alignTo('2027-03-20')
    expect(app.disk('budget.md')).toContain('2027-03-20')
    await look()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(stale()).toBe(undefined)
    // taking it back is none either
    await app.service.revert(app.id, 'budget.md', false)
    await look()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(app.disk('budget.md')).toContain('2027-03-13')
    expect(stale()).toBe(undefined)

    app.write('budget.md', 'We meet on 2027-03-13.\n\nLunch: 300\n')
    await look()
    await app.until(stale)
    await alignTo('2027-04-01')
    await look()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(stale()).toEqual([{ path: 'Talk.md', sources: ['budget.md'] }])
  })

  it('is told once the index has read it, and never opened for it', async () => {
    await makeFrom('Talk')
    app.unindexed.add(at('budget.md'))
    app.write('budget.md', 'Lunch: 300\n\nBus: 50\n')
    await look()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(stale()).toBe(undefined)
    app.unindexed.clear()
    await app.until(stale)
  })

  it('and its document follow a rename; a reference document is not watched any more', async () => {
    await makeFrom('Talk')
    app.rename('budget.md', 'money.md')
    await app.work.moved(at('budget.md'), at('money.md'))
    app.rename('Talk.md', 'sub/Speech.md')
    await app.service.moved(at('Talk.md'), at('sub/Speech.md'))
    await app.work.moved(at('Talk.md'), at('sub/Speech.md'))
    app.write('money.md', 'Lunch: 300\n\nBus: 50\n')
    await look()
    await app.until(stale)
    expect(stale()).toEqual([{ path: 'sub/Speech.md', sources: ['money.md'] }])
    await app.service.setRoles(app.id, [{ path: 'sub/Speech.md', role: 'reference' }])
    await look()
    await look()
    await app.until(() => !stale())
    await app.until(() => !existsSync(join(app.userData, 'project-work', app.id, 'sources')))
  })

  it('is not told of what a copy was made from, but of what it took from elsewhere', async () => {
    app.model = reading('budget.md')
    await app.request([copy])
    await app.until(() => app.disk('2027.md') !== null && isOver())
    app.write('old.md', 'something else\n')
    await look()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(stale()).toBe(undefined)
    app.write('budget.md', 'Lunch: 300\n')
    await look()
    await app.until(stale)
    expect(stale()).toEqual([{ path: '2027.md', sources: ['budget.md'] }])
  })

  it('of another project says nothing here, and goes with its project', async () => {
    await makeFrom('Talk')
    expect(app.work.service.open('nobody')).toBe(null)
    expect(await app.work.service.keepAsIs('nobody', 'Talk.md')).toEqual({ status: 'missing' })
    expect(await app.work.service.reflect('nobody', 'Talk.md')).toEqual({ status: 'missing' })
    await app.work.removed(app.id)
    expect(existsSync(join(app.userData, 'project-work', app.id))).toBe(false)
  })
})

it('forgets what was read for a document that is taken off, not for one that can come back', async () => {
  const texts = () => {
    const dir = join(app.userData, 'project-work', app.id, 'sources')
    return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.gz')) : []
  }
  app.model = async (turn) => {
    if (!turn.results) return turn.call('project_read', { path: 'budget.md' })
    await turn.hang()
  }
  await app.request([edit()])
  await app.startPlan()
  await app.until(() => app.turns.length === 2)
  await app.work.service.stop(app.id)
  await app.until(() => app.active === 0)
  expect(texts()).toHaveLength(1)
  // [Give up] can be undone until the person leaves
  await app.work.service.remove(app.id)
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(texts()).toHaveLength(1)
  await app.work.service.undoRemove(app.id)
  const [{ id }] = app.documents() as [{ id: string }]
  await app.work.service.remove(app.id, id)
  await app.until(() => texts().length === 0)
})

describe('a document that gets another name while its changes go in', () => {
  const move = () => renameSync(at('sub/plan.md'), at('sub/new.md'))
  const tell = async () => {
    await app.service.moved(at('sub/plan.md'), at('sub/new.md'))
    await app.work.moved(at('sub/plan.md'), at('sub/new.md'))
  }
  const begin = async () => {
    await app.request([edit()])
    await app.startPlan()
    await app.until(isOver)
  }

  it.each([
    ['before', 0],
    // the app tells of it after the file has moved
    ['a moment after', 300],
  ])('is found under the new one, which the work hears %s it is missed', async (_when, ms) => {
    const { revisions } = app.service
    const { land } = revisions
    const asked: string[] = []
    revisions.land = async (ask) => {
      if (asked.push(ask.path) > 1) return land(ask)
      move()
      if (ms === 0) await tell()
      else setTimeout(() => void tell(), ms)
      return land(ask)
    }
    await begin()
    expect(asked).toEqual(['sub/plan.md', 'sub/new.md'])
    expect(app.documents()[0]!.state).toMatchObject({ kind: 'done', path: 'sub/new.md' })
    expect(app.disk('sub/new.md')).toBe(CHANGED)
    expect(app.disk('sub/plan.md')).toBeNull()
  })

  it('is told under the new one when it gets that right after the write', async () => {
    const { revisions } = app.service
    const { land } = revisions
    revisions.land = async (ask) => {
      const done = await land(ask)
      move()
      await tell()
      return done
    }
    await begin()
    expect(app.documents()[0]!.state).toMatchObject({ kind: 'done', path: 'sub/new.md' })
  })

  it('stops the work when it is only gone', async () => {
    const { revisions } = app.service
    const { land } = revisions
    revisions.land = async (ask) => {
      rmSync(at('sub/plan.md'), { force: true })
      return land(ask)
    }
    await begin()
    expect(app.standing()).toEqual({ 'plan.md': 'stopped: gone' })
  })
})

describe('the line above an open document', () => {
  const lines = () => app.work.notices.notices().map(({ tabId, notice }) => [tabId, notice.ai])
  it('says that an AI changes it, then what it changed, until the person answers', async () => {
    app.tabs = [
      { tabId: 't', path: at('sub/plan.md') },
      { tabId: 'u', path: at('other.md') },
    ]
    app.states.set(at('sub/plan.md'), 'clean')
    app.model = (turn) => turn.hang()
    await app.request([edit()])
    await app.startPlan()
    await app.until(() => app.turns.length === 1)
    expect(lines()).toEqual([['t', 'changing']])
    const [{ notice }] = app.work.notices.notices() as [{ notice: { number: number } }]
    expect(await app.work.notices.answer(notice.number, 'check')).toBe(false)
    expect(await app.work.notices.answer(notice.number, 'stop')).toBe(true)
    expect(app.standing()).toEqual({ 'plan.md': 'stopped: person' })
    expect(lines()).toEqual([])

    app.model = changes
    await app.work.service.resume(app.id)
    await app.until(() => lines()[0]?.[1] === 'changed')
    const [{ notice: done }] = app.work.notices.notices() as [{ notice: { number: number } }]
    expect(done).toMatchObject({ made: 1, kept: 0 })
    expect(done.number).not.toBe(notice.number)
    expect(await app.work.notices.answer(done.number, 'check')).toBe(true)
    expect(app.shownChanges).toEqual(['sub/plan.md'])
    expect(lines()).toEqual([])
  })

  it('says when a tab could not open the changed document again', async () => {
    app.tabs = [{ tabId: 't', path: at('sub/plan.md') }]
    app.states.set(at('sub/plan.md'), 'clean')
    app.stuck.add(at('sub/plan.md'))
    await app.request([edit()])
    await app.startPlan()
    await app.until(() => app.happened('made').length === 1)
    expect(app.disk('sub/plan.md')).toBe(CHANGED)
    const [line] = app.work.notices.notices()
    expect(line!.notice).toMatchObject({ ai: 'changed', made: 1, reopen: 'stuck' })
    // it says nothing of the document, so nothing of it stays
    expect(app.documents()[0]!.state).not.toHaveProperty('reopen')
  })

  it('asks for saving only while that is what the changes wait for', async () => {
    app.tabs = [{ tabId: 't', path: at('sub/plan.md') }]
    app.states.set(at('sub/plan.md'), 'clean')
    app.model = async (turn) => {
      if (turn.results?.[0]?.includes('(Lines ')) app.states.set(at('sub/plan.md'), 'dirty')
      changes(turn)
    }
    await app.request([edit()])
    await app.startPlan()
    await app.until(() => lines()[0]?.[1] === 'ready')
    app.states.set(at('sub/plan.md'), 'detached')
    app.work.documentFreed()
    await app.until(() => lines()[0]?.[1] === 'changing')
    app.states.set(at('sub/plan.md'), 'clean')
    app.work.documentFreed()
    await app.until(() => lines()[0]?.[1] === 'changed')
  })
})
