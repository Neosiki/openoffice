import type { en } from './en'

export const id = {
  tabMark: 'Ada yang perlu dilihat',

  homeAsking: '{count} pertanyaan',
  homeStopped: '{count} terhenti',
  homeMade: '{count} dokumen baru',
  homeWriting: '{count} sedang ditulis',
} satisfies Record<keyof typeof en, string>
