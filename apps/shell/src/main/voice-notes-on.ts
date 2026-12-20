/**
 * Whether this run offers voice notes. Development runs have them; an installed
 * app does not until `apps/voice/release.json` says that they are released. The
 * packaging config reads the same switch, so nothing of them ships before.
 *
 * Pure, like image-editor-on.ts: `index.ts` sets the answer once at startup,
 * before any list that depends on it is built. Unset (tests), they are on.
 */
let on = true

export function setVoiceNotesOn(value: boolean): void {
  on = value
}

export function voiceNotesOn(): boolean {
  return on
}

export const isVoiceNote = (path: string): boolean => /\.voicenote$/i.test(path)
