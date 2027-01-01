/** Starts the process that hears with Node alone, as the app does with Electron. */
import { fork } from 'node:child_process'
import type { Message } from '../src/messages'
import type { HostProcess } from '../src/process'

export function nodeHost(script: string): HostProcess {
  const child = fork(script, { stdio: 'ignore', serialization: 'advanced' })
  return {
    pid: () => child.pid,
    onSpawn: (handler) => void child.on('spawn', handler),
    // A process can be gone before its end is told. Electron drops such a message; Node throws
    // unless somebody takes the error.
    send: (message) => void child.send(message, () => {}),
    onMessage: (handler) => void child.on('message', (message) => handler(message as Message)),
    onExit: (handler) => void child.on('exit', handler),
    kill: () => void child.kill('SIGKILL'),
  }
}
