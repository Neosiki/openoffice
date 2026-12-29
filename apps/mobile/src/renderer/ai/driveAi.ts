/**
 * The picked Google Drive files for the AI sheet (decisions 0033, 0085): PC's
 * `drive_search` and `drive_read` over the phone's own reader. Reading only.
 *
 * - Google forbids handing Drive data to a service that trains on it: a free
 *   connection gets neither the tools' answers nor a document from Drive
 *   (`driveRefusal`, `driveDocumentRefusal`).
 * - Once a file was read, the tools that carry text off the phone are off for
 *   the rest of the conversation. A run makes a new loop here, and a kept
 *   conversation holds no tool results, so the conversation itself remembers
 *   (`DriveConversation`), not the loop's messages as on the PC.
 */
import {
  createDriveSkill,
  guardDriveContent,
  type AgentSkill,
  type DriveCallResult,
  type DriveReadPage,
  type DriveSearchHit,
} from '@genoffice/agent-core'
import {
  FREE_PARTNER_ID,
  freePartnerDataAllowed,
  freePartnerDataConsentInForce,
  isOpenRouterFreeModel,
} from '@genoffice/ai-provider/browser'
import {
  isDriveDocument,
  readDriveForAi,
  readDriveState,
  searchDriveForAi,
  takeDrivePdf,
  type DriveEntry,
} from '@genoffice/mobile-bridge/drive'
import type { MobileAiSettingsSnapshot, MobileClient } from '@genoffice/mobile-bridge/transport'
import { storedFreeSolarConsent } from './freeSolar'
import type { MobileCurrentModel } from './modelChoice'

/** PC's DRIVE_READ_CHUNK_CHARS */
const PAGE_CHARS = 24_000
const TEXTS_KEPT = 4
const TEXT_LIFE_MS = 10 * 60 * 1000

const REFUSALS = {
  'drive-free-ai':
    'Drive files are not given to the AI in use: it is a free connection that may use what it receives to train models. Tell the person to choose another AI to work with Drive files.',
  'drive-solar-free':
    'Drive files are not given to the AI in use: it is Solar Free with the data-use consent on, so what it receives may be kept to train models. Tell the person to turn that consent off in Settings → AI, or choose another AI, to work with Drive files.',
} as const

export type DriveRefusal = keyof typeof REFUSALS

/** Why this AI gets no Drive data, or null. The same rule as PC's drive-consent.ts. */
export function driveRefusal(
  current: MobileCurrentModel | null,
  settings: MobileAiSettingsSnapshot,
): DriveRefusal | null {
  if (!current) return null
  if (current.provider === FREE_PARTNER_ID) {
    const consent = freePartnerDataConsentInForce(
      storedFreeSolarConsent(settings.freePartnerDataConsent),
    )
    return freePartnerDataAllowed(consent) ? 'drive-solar-free' : null
  }
  // a Gemini key does not say whether it is free
  if (current.provider === 'gemini') return 'drive-free-ai'
  const free =
    settings.configuredProviders.openrouter?.freeOnly === true ||
    isOpenRouterFreeModel(current.model)
  return current.provider === 'openrouter' && free ? 'drive-free-ai' : null
}

/**
 * Why the open document may not go to this AI, or null. A build without Drive
 * has no document from it. Otherwise, when it cannot be told where the document
 * is from, an AI that trains does not get it.
 */
export async function driveDocumentRefusal(
  client: MobileClient,
  sessionId: string,
  current: MobileCurrentModel | null,
  settings: MobileAiSettingsSnapshot,
): Promise<DriveRefusal | null> {
  const refusal = driveRefusal(current, settings)
  if (!refusal) return null
  const fromDrive = async () =>
    (await readDriveState(client)) !== null && (await isDriveDocument(client, sessionId)) !== false
  return (await fromDrive().catch(() => true)) ? refusal : null
}

/** The same for a picture made from the open document, which goes to a provider of its own */
export async function drivePictureRefusal(
  client: MobileClient,
  sessionId: string,
  picture: MobileCurrentModel,
  settings: MobileAiSettingsSnapshot,
): Promise<string | null> {
  const refusal = await driveDocumentRefusal(client, sessionId, picture, settings)
  return refusal && REFUSALS[refusal]
}

const TYPES: Readonly<Record<string, string>> = {
  docx: 'document',
  hwp: 'hwp',
  hwpx: 'hwp',
  xlsx: 'spreadsheet',
  xlsm: 'spreadsheet',
  xls: 'spreadsheet',
  csv: 'spreadsheet',
  pptx: 'presentation',
  pdf: 'pdf',
  md: 'markdown',
  txt: 'markdown',
  html: 'html',
  epub: 'epub',
  xmind: 'mindmap',
}

const hitOf = (entry: DriveEntry): DriveSearchHit => ({
  id: entry.id,
  name: entry.name,
  type: (entry.format && TYPES[entry.format]) || 'other',
  modified: entry.modifiedAt,
})

async function pdfText(bytes: ArrayBuffer): Promise<string> {
  const { getDocument } = await import('../editors/pdf/view/pdfjs')
  const task = getDocument({ data: new Uint8Array(bytes) })
  try {
    const pdf = await task.promise
    const pages: string[] = []
    for (let at = 1; at <= pdf.numPages; at++) {
      const page = await pdf.getPage(at)
      const { items } = await page.getTextContent()
      const text = items
        .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
        .join('')
      if (text.trim()) pages.push(`[page ${at}]\n${text.trim()}`)
      page.cleanup()
    }
    return pages.join('\n\n')
  } finally {
    void task.destroy()
  }
}

const NO_ANSWER = { ok: false, error: 'Google Drive did not answer.' } as const

/** One conversation's Drive: its tools, and whether it holds something read from Drive. */
export interface DriveConversation {
  /** Reads whether the AI may use Drive now; before each run. */
  prepare(refusal: DriveRefusal | null): Promise<void>
  /** The Drive tools; without tools while the AI may not use Drive. */
  readonly skill: AgentSkill
  /** Turns off what would carry text off the phone once Drive content was read. */
  guard(skill: AgentSkill): AgentSkill
  holdsDrive(): boolean
  /** A conversation read back from the device that held Drive content. */
  markHeld(): void
}

export function createDriveConversation(
  client: MobileClient,
  readPdf: (bytes: ArrayBuffer) => Promise<string> = pdfText,
): DriveConversation {
  let on = false
  let refused: DriveRefusal | null = null
  let held = false
  const texts = new Map<string, { name: string; text: string; at: number }>()

  const textOf = async (id: string): Promise<{ name: string; text: string } | string> => {
    const kept = texts.get(id)
    if (kept && Date.now() - kept.at < TEXT_LIFE_MS) return kept
    const answer = await readDriveForAi(client, id)
    if ('error' in answer) return answer.error
    const text =
      answer.pdf === undefined
        ? (answer.text ?? '')
        : await takeDrivePdf(client, answer.pdf)
            .then(readPdf)
            .catch(() => null)
    if (text === null) return 'The Drive file could not be read as text.'
    if (!text.trim()) return 'The Drive file holds no text (it may be a scan or pictures only).'
    texts.delete(id)
    texts.set(id, { name: answer.name, text, at: Date.now() })
    if (texts.size > TEXTS_KEPT) texts.delete(texts.keys().next().value!)
    return { name: answer.name, text }
  }

  const drive = createDriveSkill({
    enabled: () => on,
    search: async (query, limit): Promise<DriveCallResult<{ hits: DriveSearchHit[] }>> => {
      if (refused) return { ok: false, error: REFUSALS[refused] }
      const answer = await searchDriveForAi(client, query, limit).catch(() => null)
      if (!answer) return NO_ANSWER
      return 'error' in answer
        ? { ok: false, error: answer.error }
        : { ok: true, hits: answer.map(hitOf) }
    },
    read: async (id, offset): Promise<DriveCallResult<{ page: DriveReadPage }>> => {
      if (refused) return { ok: false, error: REFUSALS[refused] }
      const got = await textOf(id).catch(() => null)
      if (got === null) return NO_ANSWER
      if (typeof got === 'string') return { ok: false, error: got }
      held = true
      const start = Math.floor(offset)
      return {
        ok: true,
        page: {
          name: got.name,
          text: got.text.slice(start, start + PAGE_CHARS),
          totalChars: got.text.length,
          offset: start,
        },
      }
    },
    messages: () => [],
  })

  return {
    async prepare(refusal) {
      refused = refusal
      const state = await readDriveState(client).catch(() => null)
      on = state?.connected === true && state.trainingAck && state.aiAccess
    },
    skill: drive,
    guard: (skill) =>
      guardDriveContent(skill, {
        ...drive,
        get driveContentSeen() {
          return held
        },
      }),
    holdsDrive: () => held,
    markHeld: () => {
      held = true
    },
  }
}
