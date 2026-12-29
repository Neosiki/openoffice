/**
 * Google Drive on the phone (Rust `src/drive`). The WebView gets names, ids and
 * states: the sign-in, the tokens and the files' bytes stay on the native side.
 * A Drive document opens and saves as an ordinary session.
 */
import {
  invokeMobileCommand,
  isMobileCommandError,
  type MobileClient,
  type MobileDocFormat,
  type MobileDocSession,
  type MobileUnlisten,
} from '../transport'

type DriveClient = Pick<MobileClient, 'transport'>

/** Something about Drive changed: read the state and the notices again. It carries nothing. */
export const MOBILE_DRIVE_EVENT = 'mobile:drive-changed'

/** changed: Drive has other contents than this copy was made from; gone: the file is not there */
export type DriveQuestionKind = 'changed' | 'read-only' | 'gone'

/** A save that waits for the person's word before it goes to Drive. */
export interface DriveQuestion {
  readonly id: number
  readonly kind: DriveQuestionKind
  readonly name: string
}

/** keep: this phone only, for good; later: asked again after the next save */
export type DriveAnswer = 'overwrite' | 'copy' | 'keep' | 'later'

/** The answers a question takes, the safest first. Only a changed file can be overwritten. */
export function driveAnswersOf(kind: DriveQuestionKind): readonly DriveAnswer[] {
  return kind === 'changed' ? ['copy', 'overwrite', 'keep'] : ['copy', 'keep']
}

export interface DriveState {
  readonly connected: boolean
  /** Google ended the connection */
  readonly expired: boolean
  readonly name: string
  readonly email: string
  /** the AI accounts used with Drive files do not train on them (decision 0085) */
  readonly trainingAck: boolean
  /** the AI may search and read the picked files */
  readonly aiAccess: boolean
  /** documents with a save that Drive has not got */
  readonly waiting: number
  readonly copiesBytes: number
  readonly questions: readonly DriveQuestion[]
}

export interface DriveEntry {
  readonly id: string
  readonly name: string
  /** null: the phone cannot open it */
  readonly format: MobileDocFormat | null
  /** Google's own document: opens as an Office copy and saves to a new Office file */
  readonly google: boolean
  /** ISO time */
  readonly modifiedAt: string
  readonly sizeBytes?: number
  readonly canEdit: boolean
  /** holds a save that is not in Drive yet */
  readonly waiting: boolean
  /** its changes stay on this phone */
  readonly keptHere: boolean
}

export interface DriveList {
  readonly files: readonly DriveEntry[]
  readonly nextPage?: string
}

export type DriveNotice =
  | { readonly kind: 'saved-office-copy'; readonly name: string; readonly copyName: string }
  | { readonly kind: 'saved-copy'; readonly name: string; readonly copyName: string }
  | { readonly kind: 'upload-failed'; readonly name: string }

/** Why something with Drive did not work: the end of a `mobile.drive.<why>` message key. */
export type DriveFailure =
  | 'unavailable'
  | 'training'
  | 'cancelled'
  | 'denied'
  | 'scope'
  | 'noPlayServices'
  | 'notConnected'
  | 'notFound'
  | 'forbidden'
  | 'tooLarge'
  | 'rateLimit'
  | 'network'
  | 'disk'
  | 'unsupported'

const FAILURE_KEY = /^mobile\.drive\.([A-Za-z]+)$/

/** null when the error is not one of Drive's */
export function driveFailureOf(err: unknown): DriveFailure | null {
  if (!isMobileCommandError(err)) return null
  return (FAILURE_KEY.exec(err.messageKey)?.[1] as DriveFailure | undefined) ?? null
}

const call = <T>(client: DriveClient, command: string, args?: Record<string, unknown>) =>
  invokeMobileCommand<T>(client.transport, `mobile_drive_${command}`, args)

/** null: this build has no Drive, and no screen speaks of it. */
export const readDriveState = (client: DriveClient): Promise<DriveState | null> =>
  call<DriveState | null>(client, 'state')

export const setDriveTrainingAck = (client: DriveClient, on: boolean): Promise<DriveState> =>
  call(client, 'set_training_ack', { on })

export const setDriveAiAccess = (client: DriveClient, on: boolean): Promise<DriveState> =>
  call(client, 'set_ai_access', { on })

/** Google's consent, on Google's own screen. Ends when the person has answered. */
export const connectDrive = (client: DriveClient): Promise<DriveState> => call(client, 'connect')

/** Forgets the connection on this phone; Google's grant to the app stays (other devices use it). */
export const disconnectDrive = (client: DriveClient): Promise<DriveState> =>
  call(client, 'disconnect')

/** Google's file picker. Answers with the ids of the chosen files. */
export const pickDriveFiles = (client: DriveClient): Promise<readonly string[]> =>
  call(client, 'pick')

/** The files the app may open, the last viewed first; with `text`, a search among them. */
export const listDriveFiles = (
  client: DriveClient,
  options: { readonly text?: string; readonly page?: string } = {},
): Promise<DriveList> => call(client, 'list', { text: options.text, page: options.page })

export const openDriveFile = (client: DriveClient, id: string): Promise<MobileDocSession> =>
  call(client, 'open', { id })

/** The app came to the front: what waits is sent again. */
export const wakeDrive = (client: DriveClient): Promise<void> => call(client, 'wake')

/** What happened since the last call, each once. */
export const takeDriveNotices = (client: DriveClient): Promise<readonly DriveNotice[]> =>
  call(client, 'take_notices')

/** `copySuffix`: the word a copy's name ends in, in the app's language */
export const answerDriveQuestion = (
  client: DriveClient,
  id: number,
  choice: DriveAnswer,
  copySuffix: string,
): Promise<DriveState> => call(client, 'answer', { id, choice, copySuffix })

/** Removes the copies that Drive has as well, except the open document's. */
export const clearDriveCopies = (
  client: DriveClient,
  openSessionId?: string,
): Promise<DriveState> => call(client, 'clear_copies', { openSessionId })

export const isDriveDocument = (client: DriveClient, sessionId: string): Promise<boolean> =>
  call(client, 'is_document', { sessionId })

/** The AI's calls answer with a reason the model can read. */
export interface DriveAiRefusal {
  readonly error: string
}

/** A file's text, or the PDF to read it from (`takeDrivePdf`). */
export interface DriveAiText {
  readonly name: string
  /** the same for as long as the file has not changed */
  readonly version: string
  readonly text?: string
  readonly pdf?: string
}

export const searchDriveForAi = (
  client: DriveClient,
  text: string,
  limit: number,
): Promise<readonly DriveEntry[] | DriveAiRefusal> => call(client, 'ai_search', { text, limit })

export const readDriveForAi = (
  client: DriveClient,
  id: string,
): Promise<DriveAiText | DriveAiRefusal> => call(client, 'ai_read', { id })

export const takeDrivePdf = (client: DriveClient, token: string): Promise<ArrayBuffer> =>
  call(client, 'ai_pdf', { token })

export const listenDrive = (client: DriveClient, changed: () => void): Promise<MobileUnlisten> =>
  client.transport.listen(MOBILE_DRIVE_EVENT, changed)
