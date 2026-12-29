import type { en } from './en'

export const it = {
  title: 'Modifica i contenuti comuni',
  lead: 'Cambia solo ciò che è selezionato. I tuoi documenti restano come sono finché non li uniformi.',
  isNew: 'Nuovo:',
  becomes: 'diventa',
  from: 'Letto dall’IA in {file}',
  changedSince: 'Il valore attuale è cambiato dopo questa proposta.',
  goneSince: 'Dopo la proposta è stato tolto dai contenuti comuni. Verrebbe aggiunto di nuovo.',
  apply: 'Cambia e vedi i punti da uniformare',
  add: 'Aggiungi ai contenuti comuni',
  dismiss: 'Ignora',

  applied: 'Applicato',
  dismissed: 'Ignorato',
  leftOut: 'Non incluso',
  tickedOnly: 'È stato applicato solo ciò che era selezionato.',
  unknown: 'Questa proposta si può vedere solo sul PC in cui è stata fatta.',
} satisfies Record<keyof typeof en, string>
