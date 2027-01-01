import type { en } from './en'

export const ms = {
  tabMark: 'Ada sesuatu untuk dilihat',

  homeAsking: '{count} soalan',
  homeStopped: '{count} terhenti',
  homeMade: '{count} dokumen baharu',
  homeWriting: '{count} sedang dikerjakan',
} satisfies Record<keyof typeof en, string>
