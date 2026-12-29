import type { en } from './en'

export const it = {
  settings: 'Impostazioni',
  back: 'Torna ai documenti',
  readFailed: 'Impossibile leggere questo progetto.',
  tryAgain: 'Riprova',
  newer:
    'I contenuti comuni sono stati scritti da una versione più recente di GenOffice. Qui puoi vederli. Per modificarli, aggiorna l’app.',
  unwritable:
    'Impossibile scrivere in questa cartella: i contenuti comuni e gli elenchi dei documenti non si possono modificare.',
  failedMissing: 'Operazione non riuscita: l’elemento non c’è più.',
  failedUnwritable: 'Non salvato: impossibile scrivere in questa cartella.',
  failedNewer:
    'Non salvato: i contenuti comuni sono stati scritti da una versione più recente di GenOffice.',
  failedFull: 'Non c’è posto per altri contenuti comuni. Togli prima qualcosa.',
  failed: 'Non ha funzionato. Riprova.',
} satisfies Record<keyof typeof en, string>
