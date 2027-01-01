import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cancelUpdateRestart,
  requestUpdateRestart,
  updateRestartRequested,
} from '../src/main/update-restart'
import {
  installWorkClosing,
  mayCloseDespiteWork,
  workClosingCalledOff,
  workHoldsQuit,
  workNeedsAnswer,
  workSystemIsEnding,
  workWindowClosed,
  workWindowsAway,
} from '../src/main/projects/work/ask-before-closing'
import { pause } from './work-world'

/** The question before closing, on its own; with the real close guards: the tests of those */

class FakeWindow {
  state: 'shown' | 'hidden' | 'minimized' | 'gone' = 'shown'
  isDestroyed = () => this.state === 'gone'
  isVisible = () => this.state === 'shown'
  isMinimized = () => this.state === 'minimized'
  isFocused = () => true
}

const STOP = 0
const KEEP = 1

let windows: FakeWindow[]
let left: number
let answer: number
const ask = vi.fn(async (_parent: unknown, _options: unknown) => answer)
const stopForClosing = vi.fn(async () => void (left = 0))
const quit = vi.fn()
const quitIsOff = vi.fn()
const reveal = vi.fn()

const mayClose = (window: FakeWindow) => mayCloseDespiteWork(window as never)
const close = (window: FakeWindow) => {
  window.state = 'gone'
  workWindowClosed()
}

beforeEach(() => {
  vi.clearAllMocks()
  cancelUpdateRestart()
  windows = [new FakeWindow()]
  left = 3
  answer = STOP
  installWorkClosing({
    ...{ stopForClosing, quit, quitIsOff, reveal, ask },
    remaining: () => left,
    windows: () => [null, ...windows] as never,
    lang: () => 'ko',
  })
})

describe('the last window', () => {
  it('asks how to go on, with going on as the answer of Enter and Esc', async () => {
    answer = KEEP
    expect(await mayClose(windows[0]!)).toBe(false)
    expect(ask).toHaveBeenCalledWith(windows[0], {
      type: 'question',
      message: '맡긴 문서가 아직 끝나지 않았습니다.',
      detail: '문서 3개가 남았습니다. 지금 닫으면 멈추고, 다음에 열 때 이어서 할 수 있습니다.',
      buttons: ['멈추고 닫기', '계속하기'],
      defaultId: KEEP,
      cancelId: KEEP,
      noLink: true,
    })
    expect(stopForClosing).not.toHaveBeenCalled()
  })

  it('asks once for one closing, and stops the work only when it is gone', async () => {
    expect(await mayClose(windows[0]!)).toBe(true)
    expect(await mayClose(windows[0]!)).toBe(true)
    expect(ask).toHaveBeenCalledTimes(1)
    expect(stopForClosing).not.toHaveBeenCalled()
    close(windows[0]!)
    expect(stopForClosing).toHaveBeenCalledTimes(1)
  })

  it('asks again after a closing that was called off', async () => {
    await mayClose(windows[0]!)
    workClosingCalledOff()
    expect(stopForClosing).not.toHaveBeenCalled()
    expect(workNeedsAnswer(windows[0] as never)).toBe(true)
    await mayClose(windows[0]!)
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('is not one that leaves another behind, unless that one cannot be seen', async () => {
    const other = new FakeWindow()
    windows.push(other)
    expect(await mayClose(windows[0]!)).toBe(true)
    other.state = 'minimized'
    expect(await mayClose(windows[0]!)).toBe(true)
    expect(ask).not.toHaveBeenCalled()
    other.state = 'hidden'
    await mayClose(windows[0]!)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('goes without a question when nothing is written or waits, and still ends what is open', async () => {
    left = 0
    expect(await mayClose(windows[0]!)).toBe(true)
    close(windows[0]!)
    expect(ask).not.toHaveBeenCalled()
    // a question that waits for its answer holds a program
    expect(stopForClosing).toHaveBeenCalledTimes(1)
  })

  it('stops the work it was told to when a recording hides it instead', async () => {
    workWindowsAway()
    expect(stopForClosing).not.toHaveBeenCalled()
    await mayClose(windows[0]!)
    workWindowsAway()
    expect(stopForClosing).toHaveBeenCalledTimes(1)
  })
})

describe('ending the app', () => {
  it('is held for one question and goes on through every window without another', async () => {
    windows.push(new FakeWindow())
    expect(workHoldsQuit()).toBe(true)
    expect(workHoldsQuit()).toBe(true)
    expect(quit).not.toHaveBeenCalled()
    await pause()
    expect(quit).toHaveBeenCalledTimes(1)
    expect(workHoldsQuit()).toBe(false)
    for (const window of windows) expect(await mayClose(window)).toBe(true)
    expect(ask).toHaveBeenCalledTimes(1)

    close(windows[0]!)
    expect(stopForClosing).not.toHaveBeenCalled()
    close(windows[1]!)
    expect(stopForClosing).toHaveBeenCalledTimes(1)
  })

  it('leaves nothing ending when the writing goes on, the restart into an update neither', async () => {
    answer = KEEP
    requestUpdateRestart()
    expect(workHoldsQuit()).toBe(true)
    await pause()
    expect(quit).not.toHaveBeenCalled()
    expect(quitIsOff).toHaveBeenCalled()
    expect(updateRestartRequested()).toBe(false)
    expect(reveal).not.toHaveBeenCalled()
    expect(workHoldsQuit()).toBe(true)
  })

  it('still restarts into the update after [Stop and close]', async () => {
    requestUpdateRestart()
    workHoldsQuit()
    await pause()
    expect(quit).toHaveBeenCalledTimes(1)
    expect(updateRestartRequested()).toBe(true)
  })

  it('asks without a window too, and shows one when the writing goes on', async () => {
    windows = []
    answer = KEEP
    expect(workHoldsQuit()).toBe(true)
    await pause()
    expect(ask).toHaveBeenCalledWith(undefined, expect.anything())
    expect(reveal).toHaveBeenCalledTimes(1)
  })

  it('goes on when the question cannot be asked: nothing is stopped unasked', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    ask.mockRejectedValueOnce(new Error('no display'))
    expect(workHoldsQuit()).toBe(true)
    await pause()
    expect(quit).not.toHaveBeenCalled()
    expect(workHoldsQuit()).toBe(true)
    await pause()
    error.mockRestore()
  })

  it('does not ask again for a file that is still being written after the last window', async () => {
    let written = () => {}
    stopForClosing.mockImplementationOnce(() => {
      left = 1
      return new Promise((resolve) => {
        written = () => resolve(void (left = 0))
      })
    })
    await mayClose(windows[0]!)
    close(windows[0]!)
    expect(workHoldsQuit()).toBe(false)
    written()
    await pause()
    left = 2
    expect(workHoldsQuit()).toBe(true)
  })

  it('asks nothing when the computer shuts down', () => {
    workSystemIsEnding()
    expect(workHoldsQuit()).toBe(false)
    expect(workNeedsAnswer(windows[0] as never)).toBe(false)
  })
})
