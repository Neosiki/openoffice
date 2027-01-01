/** How much of the computer hearing may take. */
import { availableParallelism, freemem, totalmem } from 'node:os'

const GB = 1024 ** 3
/** More of them made it no faster (8 cores, 2026-12-25). */
const MOST_THREADS = 8
/** While a recording runs, and for dictation, whose short sounds more of them hardly made faster. */
const FEW_THREADS = 4
/** What a computer must have, and have to spare, for whoever listens beside a recording (300 MB). */
const ROOMY_TOTAL = 7 * GB
const ROOMY_FREE = 2 * GB

export interface Computer {
  /** what runs at the same time: twice the cores on most PCs */
  parallel: number
  totalBytes: number
  freeBytes: number
  platform: NodeJS.Platform
}

const thisComputer = (): Computer => ({
  parallel: availableParallelism(),
  totalBytes: totalmem(),
  freeBytes: freemem(),
  platform: process.platform,
})

export const threadsFor = (few: boolean, { parallel } = thisComputer()): number =>
  Math.min(few ? FEW_THREADS : MOST_THREADS, Math.max(1, Math.floor(parallel / 2)))

/** Whether nobody would notice that something more is heard while a recording or a note is worked on. */
export function canHearBeside(computer: Computer = thisComputer()): boolean {
  const { parallel, totalBytes, freeBytes, platform } = computer
  // A Mac counts what it could give back at once as taken.
  const hasRoom = totalBytes >= ROOMY_TOTAL && (platform === 'darwin' || freeBytes >= ROOMY_FREE)
  return parallel >= 2 * FEW_THREADS && hasRoom
}
