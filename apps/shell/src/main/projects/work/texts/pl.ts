import type { WorkTexts } from './en'

export const pl: WorkTexts = {
  note: {
    started: 'Rozpoczęto pisanie dokumentów: {count}',
    made: 'Utworzono {name}',
    madeAsHwpx: 'Utworzono {name}. Nie dało się zapisać go jako .hwp, więc jest to plik .hwpx.',
    asking: 'Pytania do dokumentu „{name}”: {count}',
    stopped: 'Zatrzymane dokumenty: {count}',
    allMade: 'Wszystkie nowe dokumenty są gotowe: {count}',
    answerFailed: 'Nie udało się napisać odpowiedzi końcowej.',
  },
  shell: {
    closingMessage: 'AI nadal pisze dokumenty.',
    closingDetail:
      'Pozostałe dokumenty: {count}. Jeśli zamkniesz teraz, praca nad nimi się zatrzyma. Możesz ją wznowić po następnym otwarciu aplikacji.',
    stopAndClose: 'Zatrzymaj i zamknij',
    keepWriting: 'Pisz dalej',
    notifyAsking: 'Są pytania do dokumentu „{name}”.',
    notifyStopped: 'Zatrzymano: {names}',
    notifyFinished: 'Wszystkie nowe dokumenty są gotowe: {names}',
    moreNames: '{names} i jeszcze {count}',
  },
}
