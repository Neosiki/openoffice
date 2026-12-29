// Google Drive's state for every screen (decision 0288): read once for the app's client and again
// whenever the native side says that something changed.
import { useEffect, useSyncExternalStore } from 'react'
import {
  driveFailureOf,
  listenDrive,
  readDriveState,
  type DriveFailure,
  type DriveState,
} from '@genoffice/mobile-bridge/drive'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import type { MobileStringKey } from '../../i18n'

let source: MobileClient | null = null
let state: DriveState | null = null
/** Counts the changes the native side told of: the list and the notices follow it. */
let changes = 0
/** A later answer wins over an earlier read. */
let turn = 0
const listeners = new Set<() => void>()

const tell = () => {
  for (const listener of [...listeners]) listener()
}

const isState = (value: unknown): value is DriveState =>
  typeof value === 'object' && value !== null && 'connected' in value && 'questions' in value

/** Takes the state a Drive command answered with. */
export function setDriveState(next: DriveState): void {
  if (!isState(next)) return
  turn += 1
  state = next
  tell()
}

export async function refreshDrive(client: MobileClient): Promise<void> {
  const mine = ++turn
  const next = await readDriveState(client).catch(() => state)
  if (mine !== turn || source !== client) return
  state = isState(next) ? next : null
  tell()
}

function attach(client: MobileClient): void {
  if (source === client) return
  source = client
  state = null
  // the app has one client for as long as it runs, so this is never taken back
  const changed = () => {
    if (source !== client) return
    changes += 1
    tell()
    void refreshDrive(client)
  }
  void Promise.resolve()
    .then(() => listenDrive(client, changed))
    .catch(() => {})
  void refreshDrive(client)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** null until it was read, and in a build without Drive: nothing about Drive shows then. */
export function useDriveState(client: MobileClient | null): DriveState | null {
  const now = useSyncExternalStore(subscribe, () => state)
  useEffect(() => {
    if (client) attach(client)
  }, [client])
  return client ? now : null
}

export const useDriveChanges = (): number => useSyncExternalStore(subscribe, () => changes)

/** The files can be listed, opened and saved now. */
export const driveUsable = (drive: DriveState): boolean => drive.connected && drive.trainingAck

const FAILURES: Readonly<Record<Exclude<DriveFailure, 'cancelled'>, MobileStringKey>> = {
  unavailable: 'driveErrNotConnected',
  training: 'driveFailTraining',
  denied: 'driveFailDenied',
  scope: 'driveFailScope',
  noPlayServices: 'driveNoPlay',
  notConnected: 'driveErrNotConnected',
  notFound: 'driveErrNotFound',
  forbidden: 'driveErrForbidden',
  tooLarge: 'driveErrTooLarge',
  rateLimit: 'driveErrRateLimit',
  network: 'driveErrNetwork',
  disk: 'driveErrDisk',
  unsupported: 'driveUnsupported',
}

/** What to say about a failed Drive step; null when the person closed Google's screen. */
export function driveErrorKey(err: unknown): MobileStringKey | null {
  const why = driveFailureOf(err)
  if (why === 'cancelled') return null
  return (why && FAILURES[why]) ?? 'homeActFailed'
}

export function resetDriveForTest(): void {
  source = null
  state = null
  changes = 0
  turn += 1
}
