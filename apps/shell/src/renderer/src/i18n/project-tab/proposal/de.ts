import type { en } from './en'

export const de = {
  title: 'Gemeinsame Inhalte ändern',
  lead: 'Nur Ausgewähltes wird geändert. Ihre Dokumente bleiben, wie sie sind, bis Sie sie angleichen.',
  isNew: 'Neu:',
  becomes: 'wird zu',
  from: 'Von der KI gelesen in {file}',
  changedSince: 'Der jetzige Wert hat sich seit diesem Vorschlag geändert.',
  goneSince:
    'Seit dem Vorschlag wurde dies aus den gemeinsamen Inhalten entfernt. Es würde neu hinzugefügt.',
  apply: 'Ändern und Stellen zum Angleichen anzeigen',
  add: 'Zu den gemeinsamen Inhalten hinzufügen',
  dismiss: 'Verwerfen',

  applied: 'Übernommen',
  dismissed: 'Verworfen',
  leftOut: 'Ausgelassen',
  tickedOnly: 'Nur Ausgewähltes wurde übernommen.',
  unknown: 'Dieser Vorschlag ist nur auf dem PC zu sehen, auf dem er gemacht wurde.',
} satisfies Record<keyof typeof en, string>
