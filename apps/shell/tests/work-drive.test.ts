/** Content of Google Drive files: which chats, documents and runs hold it, and who may not get it */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setAiRunGuard } from '@genoffice/electron-utils/ai-run-guard'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDriveRunGuard } from '../src/main/drive/drive-consent'
import { atomicWriteFile } from '../src/main/atomic-write'
import { DriveMarks } from '../src/main/projects/work/drive-marks'
import { settingsFor, TAB, WorkApp, writes } from './helpers/work-app'

let app: WorkApp
/** Gemini keeps what it gets to train on it */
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
  app = await WorkApp.open({ 'old.md': 'what was', 'copy.md': 'from Drive' })
  guard()
})
afterEach(async () => {
  setAiRunGuard('drive', null)
  await app.end()
})
const isOver = () => app.documents().every(({ state }) => ['done', 'stopped'].includes(state.kind))
const reads = (path: string) => {
  app.model = (turn) =>
    turn.name && !turn.results ? turn.call('project_read', { path }) : later(turn)
  const later: typeof app.model = (turn) =>
    turn.results?.[0]?.startsWith(path)
      ? turn.call('write_document', { content: 'x', more: false })
      : writes(turn)
}

describe('work without Drive content', () => {
  it('goes to a free connection, one document at a time', async () => {
    app.settings = settingsFor('gemini')
    let most = 0
    app.model = async (turn) => {
      most = Math.max(most, app.active)
      await new Promise((resolve) => setTimeout(resolve, 15))
      writes(turn)
    }
    await app.request(['A', 'B', 'C'])
    expect(await app.plan()).toMatchObject({ oneAtATime: true, alwaysAsks: false })
    await app.startPlan('together')
    await app.until(() => app.happened('finished').length === 1)
    expect(most).toBe(1)
  })
})

describe('work from a chat that holds Drive content', () => {
  it('is not sent to a free connection, now or when it goes on; to another one it is', async () => {
    app.driveWindows.add(TAB)
    app.settings = settingsFor('gemini')
    await app.request(['A'])
    await app.until(isOver)
    expect(app.standing()).toEqual({ 'A.md': 'stopped: drive' })
    expect(app.turns).toEqual([])

    // the window and the app were closed: the record says it still
    app.driveWindows.clear()
    await app.work.close()
    await app.launch()
    guard()
    expect(await app.work.service.resume(app.id)).toEqual({ status: 'ok' })
    await app.until(isOver)
    expect(app.standing()).toEqual({ 'A.md': 'stopped: drive' })
    expect(app.turns).toEqual([])

    app.settings = settingsFor('anthropic')
    await app.work.service.resume(app.id)
    await app.until(() => app.standing()['A.md'] === 'done')
  })

  it('marks what comes of it: the document, its chat, and the windows that show them', async () => {
    app.driveWindows.add(TAB)
    await app.request(['A'], { answer: 'sum it up' })
    await app.until(() => app.turns.some(({ name }) => name === null))
    await app.untilNotes(2)
    app.driveWindows.clear()

    const path = join(app.root, 'A.md')
    expect(app.work.isFromDrive(path)).toBe(true)
    expect(app.work.isFromDrive(join(app.root, 'old.md'))).toBe(false)
    const taskChat = await app.chats.chatForDocument(app.id, path)
    for (const [window, chatId] of [app.chatId, taskChat!].entries()) {
      app.work.chatShown(10 + window, { projectId: app.id, chatId })
    }
    expect([...app.driveWindows]).toEqual([10, 11])

    // after a restart, and under another name
    await app.launch()
    app.rename('A.md', 'B.md')
    await app.work.moved(path, join(app.root, 'B.md'))
    expect(app.work.isFromDrive(join(app.root, 'B.md'))).toBe(true)
    expect(app.work.isFromDrive(path)).toBe(false)
    app.driveWindows.clear()
    app.work.chatShown(12, { projectId: app.id, chatId: app.chatId })
    expect(app.driveWindows.has(12)).toBe(true)
  })

  it('is told from the chat alone when another window goes on with it', async () => {
    app.driveWindows.add(TAB)
    await app.say()
    await app.work.chatWritten(TAB, { projectId: app.id, chatId: app.chatId })
    app.driveWindows.clear()
    app.settings = settingsFor('gemini')
    await app.request(['A'])
    await app.until(isOver)
    expect(app.standing()).toEqual({ 'A.md': 'stopped: drive' })
  })
})

describe('a chat whose mark cannot be written', () => {
  it('keeps its messages, and goes to no free connection as long as the app runs', async () => {
    let isFull = true
    await app.work.close()
    await app.launch({
      writeFile: async (path, data) => {
        if (isFull && path.endsWith('project-drive-marks.json')) throw new Error('disk full')
        return atomicWriteFile(path, data)
      },
    })
    guard()
    app.driveWindows.add(TAB)
    await app.say()
    const ref = { projectId: app.id, chatId: app.chatId }
    // what the window's message waits for before it is saved
    await app.work.chatWritten(TAB, ref)
    app.driveWindows.clear()
    app.settings = settingsFor('gemini')
    await app.request(['A'])
    await app.until(isOver)
    expect(app.standing()).toEqual({ 'A.md': 'stopped: drive' })
    expect(app.turns).toEqual([])

    isFull = false
    app.driveWindows.add(TAB)
    await app.work.chatWritten(TAB, ref)
    app.driveWindows.clear()
    await app.launch()
    app.work.chatShown(12, ref)
    expect(app.driveWindows.has(12)).toBe(true)
  })
})

describe('a file with Drive content that a run reads', () => {
  it('stops that document only, before its text goes out', async () => {
    app.driveCopies.add(join(app.root, 'copy.md'))
    app.settings = settingsFor('gemini')
    reads('copy.md')
    await app.request(['A', 'B'])
    const { documents } = await app.plan()
    app.model = (turn) =>
      turn.name === 'A.md' && !turn.results
        ? turn.call('project_read', { path: 'copy.md' })
        : writes(turn)
    await app.startPlan()
    await app.until(isOver)
    expect(documents).toHaveLength(2)
    expect(app.standing()).toEqual({ 'A.md': 'stopped: drive', 'B.md': 'done' })
    expect(app.sent()).not.toContain('from Drive')
  })

  it('marks the document that was written from it, and every one written from that', async () => {
    app.driveCopies.add(join(app.root, 'copy.md'))
    reads('copy.md')
    await app.request(['A'])
    await app.until(() => app.standing()['A.md'] === 'done')
    expect(app.work.isFromDrive(join(app.root, 'A.md'))).toBe(true)
    reads('A.md')
    await app.request(['B'])
    await app.until(() => app.standing()['B.md'] === 'done')
    expect(app.work.isFromDrive(join(app.root, 'B.md'))).toBe(true)
  })

  it('marks a window that reads it in the project, too', async () => {
    app.driveCopies.add(join(app.root, 'copy.md'))
    const { scope } = await app.say()
    await app.tools.read(TAB, { scope, relPath: 'old.md' })
    expect(app.driveWindows.has(TAB)).toBe(false)
    await app.tools.read(TAB, { scope, relPath: 'copy.md' })
    expect(app.driveWindows.has(TAB)).toBe(true)
  })

  it('is not given to a run when the record cannot say so', async () => {
    app.driveCopies.add(join(app.root, 'copy.md'))
    reads('copy.md')
    app.model = (turn) => {
      if (!turn.results) turn.call('project_read', { path: 'copy.md' })
      else if (turn.results[0]!.includes('could not be read')) {
        turn.call('write_document', { content: 'without it', more: false })
      } else turn.say('ok')
    }
    const board = (app.work as unknown as { board: { markDrive: unknown } }).board
    board.markDrive = async () => false
    await app.request(['A'])
    await app.until(isOver)
    expect(app.disk('A.md')).toContain('without it')
    expect(app.sent()).not.toContain('from Drive')
  })
})

describe('the closing answer', () => {
  it('holds what its documents hold, and is not written with a free connection then', async () => {
    app.driveCopies.add(join(app.root, 'copy.md'))
    app.model = (turn) => {
      if (turn.name && !turn.results) turn.call('project_read', { path: 'copy.md' })
      else if (turn.results?.[0]?.includes('from Drive')) {
        turn.call('write_document', { content: 'x', more: false })
      } else turn.say('words')
      // from here on the documents' AI counts as one that trains
      if (turn.results?.[0]?.includes('is made'))
        setAiRunGuard('drive', ({ taskId }) =>
          taskId && app.work.taskHoldsDrive(taskId) ? 'no' : null,
        )
    }
    await app.request(['A'], { answer: 'sum it up' })
    await app.untilNotes(3)
    expect((await app.notes()).at(-1)).toEqual({ note: 'answer-failed' })
    expect(app.turns.filter(({ name }) => name === null)).toEqual([])
  })

  it('an unknown task counts as holding Drive content', () => {
    expect(app.work.taskHoldsDrive('nobody')).toBe(true)
  })
})

describe('the marks on disk', () => {
  const marks = (more: Partial<ConstructorParameters<typeof DriveMarks>[0]> = {}) =>
    new DriveMarks({
      path: join(app.userData, 'marks.json'),
      platform: process.platform,
      writeFile: atomicWriteFile,
      log: () => {},
      ...more,
    })
  const chat = { projectId: 'p', chatId: 'c' }

  it('count as holding everything until they are read, and a broken file holds nothing', async () => {
    const one = marks()
    expect(one.hasChat(chat)).toBe(true)
    writeFileSync(join(app.userData, 'marks.json'), '{')
    await one.load()
    expect(one.hasChat(chat)).toBe(false)
  })

  it('that cannot be written hold all the same, and are written with the next one', async () => {
    let isFull = true
    const logged: string[] = []
    const one = marks({
      writeFile: async (...args) => {
        if (isFull) throw new Error('full')
        return atomicWriteFile(...args)
      },
      log: (message) => void logged.push(message),
    })
    await one.load()
    await one.markChat(chat)
    expect(one.hasChat(chat)).toBe(true)
    expect(logged).toHaveLength(1)
    expect(existsSync(join(app.userData, 'marks.json'))).toBe(false)
    isFull = false
    // the same chat again is enough
    await one.markChat(chat)
    const file = JSON.parse(readFileSync(join(app.userData, 'marks.json'), 'utf8'))
    expect(file.chats).toEqual(['p/c'])
  })

  it('made together are all kept', async () => {
    const one = marks()
    await one.load()
    await Promise.all(
      Array.from({ length: 30 }, (_, n) => one.markChat({ ...chat, chatId: `c${n}` })),
    )
    const file = JSON.parse(readFileSync(join(app.userData, 'marks.json'), 'utf8'))
    expect(file.chats).toHaveLength(30)
  })
})
