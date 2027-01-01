import type { en } from './en'

export const tr = {
  tabMark: 'Bakmanız gereken bir şey var',

  homeAsking: '{count} soru',
  homeStopped: '{count} belge durdu',
  homeMade: '{count} yeni belge',
  homeWriting: '{count} belge üzerinde çalışılıyor',
} satisfies Record<keyof typeof en, string>
