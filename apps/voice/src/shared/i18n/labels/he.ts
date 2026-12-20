import type { zh } from './zh'

export const he = {
  speaker: 'דובר {n}',
  minutes: '{minutes} דק׳',
  seconds: '{seconds} שנ׳',
  items: 'סימונים ותזכורות',
  mark: 'סימון',
  missing: 'חסרות {length}',
  missingWhy: 'חסרות {length} ({why})',
  append: 'הוקלט אחר כך',
  pause: 'מושהה',
  call: 'שיחה',
  microphone: 'אין מיקרופון',
  sleep: 'המחשב במצב שינה',
  recorder: 'שגיאת הקלטה',
  system: 'המערכת',
  memo: 'תזכורת',
} satisfies Record<keyof typeof zh, string>
