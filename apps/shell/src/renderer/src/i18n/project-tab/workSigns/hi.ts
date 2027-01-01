import type { en } from './en'

export const hi = {
  tabMark: 'यहाँ कुछ देखने लायक है',

  homeAsking: '{count} सवाल',
  homeStopped: 'रुके हुए: {count}',
  homeMade: '{count, plural, one {# नया दस्तावेज़} other {# नए दस्तावेज़}}',
  homeWriting: 'काम जारी: {count}',
} satisfies Record<keyof typeof en, string>
