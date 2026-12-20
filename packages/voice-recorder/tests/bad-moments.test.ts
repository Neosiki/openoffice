import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findRecording, startRecording, type Recording } from '../src'
import { readReach } from '../src/line'
import {
  clearRooms,
  finish,
  isRunning,
  killTree,
  RawLine,
  Room,
  room,
  until,
  wait,
} from './room/room'

// Things that end at the worst possible moment.

const recordings: Recording[] = []
const follow = (recording: Recording): { recording: Recording; events: string[] } => {
  recordings.push(recording)
  const events: string[] = []
  for (const what of ['interrupted', 'resumed', 'lost', 'finished'] as const) {
    recording.on(what, () => events.push(what))
  }
  return { recording, events }
}

/** In the surroundings of one room: the recorders that are started play its sound. */
const enter = (options?: ConstructorParameters<typeof Room>[0]): Room => {
  const place = room(options)
  process.env.IEUM_VOICE_TEST_INPUT = place.env.IEUM_VOICE_TEST_INPUT
  return place
}
const start = async (place: Room): Promise<ReturnType<typeof follow>> =>
  follow(await startRecording(place.host, { session: place.session, microphone: 'test-1' }))

afterEach(async () => {
  for (const recording of recordings.splice(0)) recording.detach()
  delete process.env.IEUM_VOICE_TEST_INPUT
  await clearRooms()
})

describe('what a dead recorder leaves behind', () => {
  it('does not take down the app that looks for a recording', async () => {
    const place = enter()
    const { recording } = await start(place)
    recording.detach()
    const pid = await place.recorderPid()
    process.kill(pid, 'SIGKILL')
    await until('its end', () => !isRunning(pid))
    expect(await readReach(place.home)).not.toBeNull()
    // An error nobody listens to fails this run, as it ended the app.
    expect(await findRecording(place.host)).toBeNull()
    // The same with a number that belongs to another program by now.
    const reach = JSON.parse(readFileSync(join(place.home, 'recorder.json'), 'utf8'))
    writeFileSync(join(place.home, 'recorder.json'), JSON.stringify({ ...reach, pid: process.pid }))
    expect(await findRecording(place.host)).toBeNull()
    await wait(200)
  }, 30_000)
})

describe('what the person asked for last', () => {
  /** Asks, and kills the recorder before it can do it or say so. */
  const cutShort = async (place: Room, ask: () => Promise<void>): Promise<void> => {
    const pid = await place.recorderPid()
    const asked = ask()
    process.kill(pid, 'SIGKILL')
    await asked
  }

  it('ends a recording whose recorder dies meanwhile, and records nothing more', async () => {
    const place = enter()
    const { recording, events } = await start(place)
    await wait(1_500)
    const asked = Date.now() - place.origin
    await cutShort(place, () => recording.finish())
    await until('the end', () => recording.ended)
    expect(events).toEqual(['finished'])
    expect(place.sessionJson()).toMatchObject({ state: 'finished', finishReason: 'person' })
    const [only, ...more] = place.stretches()
    expect(more).toEqual([])
    expect(only!.playedMs + only!.lengthMs).toBeLessThan(asked + 100)
    await until('the last process', () => place.processes().length === 0)
  }, 30_000)

  it('leaves it paused', async () => {
    const place = enter()
    const { recording, events } = await start(place)
    for (let i = 0; i < 4; i++) {
      await wait(600)
      await cutShort(place, () => recording.pause())
      await until('the next recorder', () => events.at(-1) === 'resumed')
      await wait(300)
      expect(recording.status.state).toBe('paused')
      const { durationMs } = recording.status
      await wait(300)
      expect(recording.status.durationMs).toBe(durationMs)
      await recording.resume()
      await until('sound', () => recording.status.durationMs > durationMs)
      events.length = 0
    }
    await finish(place, await place.recorderPid())
  }, 40_000)

  it('cuts off what was to be discarded', async () => {
    const place = enter({ speed: 30 })
    const { recording } = await start(place)
    const rig = await RawLine.attached(place)
    await rig.status((s) => s.durationMs > 10_000)
    // Away for eleven minutes: that takes a question, and an answer.
    rig.change('unplug', { microphone: 'test-1' })
    rig.change('unplug', { microphone: 'test-2' })
    await rig.next('no-microphone')
    await wait(21_500)
    rig.change('plug', { microphone: 'test-1' })
    const { notice } = await rig.next('ask-after-break')
    await rig.status((s) => s.durationMs > notice.confirmFromMs + 10_000)
    // Long enough for the question to be on disk.
    await until('it', () => place.sessionJson().confirmFromMs === notice.confirmFromMs)
    await cutShort(place, () => recording.discardAndFinish(notice.confirmFromMs))
    await until('the end', () => recording.ended)
    expect(place.sessionJson()).toMatchObject({
      state: 'finished',
      durationMs: notice.confirmFromMs,
    })
    expect(place.sessionJson().cutAtSample).toBeUndefined()
  }, 40_000)
})

describe('a recorder nobody is waiting for', () => {
  const launch = (place: Room, app: number): number | null =>
    spawnSync(
      place.host.program,
      ['record', '--home', place.home, '--session', place.session, '--app', String(app)],
      { env: place.env },
    ).status

  it('does not open the microphone, and goes', async () => {
    const place = enter()
    expect(launch(place, process.pid)).toBe(0)
    const pid = await place.recorderPid()
    await wait(1_500)
    expect(isRunning(pid)).toBe(true)
    expect(existsSync(join(place.home, 'sessions', place.session, 'audio'))).toBe(false)
    // The tests have shortened its patience.
    await until('its end', () => !isRunning(pid), 10_000)
    expect(existsSync(join(place.home, 'sessions', place.session))).toBe(false)
    expect(await readReach(place.home)).toBeNull()
  }, 30_000)

  it('goes with the app that started it and never came', async () => {
    const place = enter({ relaunch: [process.execPath, '-e', '0'] })
    const gone = spawnSync(process.execPath, ['-e', '0'])
    expect(launch(place, gone.pid)).toBe(0)
    const pid = await readReach(place.home)
    if (pid) await until('its end', () => !isRunning(pid.pid), 2_500)
    expect(place.processes()).toEqual([])
  }, 30_000)
})

describe('two who follow the same recording', () => {
  it('both come back when the recorder dies', async () => {
    const place = enter()
    const first = await start(place)
    const second = follow((await findRecording(place.host))!)
    for (let i = 0; i < 2; i++) {
      await wait(800)
      process.kill(await place.recorderPid(), 'SIGKILL')
      for (const { events } of [first, second]) {
        await until('both', () => events.at(-1) === 'resumed')
        expect(events.splice(0)).toEqual(['interrupted', 'resumed'])
      }
    }
    expect(place.processes()).toHaveLength(1)
    await finish(place, await place.recorderPid())
    for (const { events } of [first, second]) {
      await until('both', () => events.length > 0)
      expect(events).toEqual(['finished'])
    }
  }, 40_000)
})

describe('an app that leaves', () => {
  it('while a recorder is being started again does not come back', async () => {
    for (const after of [0, 120]) {
      const mark = `back-${after}.txt`
      const place: Room = enter()
      const note = `require('fs').writeFileSync(${JSON.stringify(join(place.home, mark))}, '')`
      place.host.relaunch = [process.execPath, '-e', note]
      const app = place.startApp(after)
      await place.heard('started')
      process.kill(await place.recorderPid(), 'SIGKILL')
      await until('the end of the app', () => app.exitCode !== null)
      await wait(3_000)
      expect(existsSync(join(place.home, mark))).toBe(false)
      const left = await findRecording(place.host)
      if (left) {
        follow(left)
        await finish(place, await place.recorderPid())
      }
    }
  }, 40_000)
})

describe('a recorder', () => {
  it('loses nothing while starting the app takes long', async () => {
    // Longer than the ring holds.
    const place = enter({ slowStartMs: 12_000 })
    const app = place.startApp()
    await place.heard('started')
    const pid = await place.recorderPid()
    await wait(300)
    killTree(app.pid!)
    const killed = performance.now()
    // Nobody looks in meanwhile: whoever attaches is an app, and then it is there.
    await until('the app', () => place.news().find((n) => n.what === 'attached-again'), 25_000)
    expect(performance.now() - killed).toBeGreaterThan(12_000)
    await finish(place, pid)
    expect(place.sessionJson().gaps).toEqual([])
    expect(place.stretches()).toHaveLength(1)
  }, 60_000)

  it('does not let strangers who say nothing keep the app out', async () => {
    const place = enter()
    const { recording } = await start(place)
    const { channel } = (await readReach(place.home))!
    let closed = 0
    const strangers = Array.from({ length: 31 }, () => {
      const socket = createConnection(channel)
      socket.on('error', () => {})
      return socket.on('close', () => closed++)
    })
    await until('the end of their patience', () => closed === 31, 9_000)
    strangers.forEach((s) => s.destroy())
    const other = (await findRecording(place.host))!
    expect(other.status.state).toBe('recording')
    other.detach()
    expect(recording.status.state).toBe('recording')
    await finish(place, await place.recorderPid())
  }, 30_000)

  it('can be started right after another has finished', async () => {
    const place = enter()
    const { recording } = await start(place)
    // One that reads nothing holds up the old one's goodbye.
    const deaf = createConnection((await readReach(place.home))!.channel)
    deaf.on('error', () => {})
    deaf.write(`${JSON.stringify({ type: 'attach', session: place.session })}\n`)
    deaf.pause()
    await wait(1_000)
    const finished = new Promise((r) => recording.once('finished', r))
    await recording.finish()
    await finished
    const next = await startRecording(place.host, { session: 'the-next', microphone: null })
    follow(next)
    deaf.destroy()
    const pid = await place.recorderPid()
    // But a recording that runs is said to run at once.
    const t = Date.now()
    const third = startRecording(place.host, { session: 'a-third', microphone: null })
    await expect(third).rejects.toMatchObject({ code: 'busy' })
    expect(Date.now() - t).toBeLessThan(2_000)
    await next.finish()
    await until('its end', () => !isRunning(pid))
  }, 30_000)

  it('says whether the computer is kept awake', async () => {
    const place = enter()
    const { recording } = await start(place)
    const keeps = (awake: boolean) => () => recording.status.power.awake === awake
    if (process.platform === 'win32') await until('that', keeps(true))
    else expect(recording.status.power.awake).toEqual(expect.any(Boolean))
    await recording.pause()
    await until('rest', keeps(false))
    await finish(place, await place.recorderPid())
  }, 30_000)
})
