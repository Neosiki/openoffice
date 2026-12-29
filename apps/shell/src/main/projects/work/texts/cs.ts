import type { WorkTexts } from './en'

export const cs: WorkTexts = {
  note: {
    started: 'Dokumenty, které se začaly psát: {count}',
    made: 'Vytvořeno: {name}',
    madeAsHwpx: 'Vytvořeno: {name}. Jako .hwp to nešlo, proto je to soubor .hwpx.',
    asking: 'Otázky k dokumentu „{name}“: {count}',
    stopped: 'Zastavené dokumenty: {count}',
    allMade: 'Všechny nové dokumenty jsou hotové: {count}',
    answerFailed: 'Závěrečnou odpověď se nepodařilo napsat.',
  },
  shell: {
    closingMessage: 'AI ještě píše dokumenty.',
    closingDetail:
      'Zbývající dokumenty: {count}. Když teď aplikaci zavřete, zastaví se. Pokračovat v nich můžete po dalším otevření aplikace.',
    stopAndClose: 'Zastavit a zavřít',
    keepWriting: 'Psát dál',
    notifyAsking: 'K dokumentu „{name}“ jsou otázky.',
    notifyStopped: 'Zastaveno: {names}',
    notifyFinished: 'Všechny nové dokumenty jsou hotové: {names}',
    moreNames: '{names} a další ({count})',
  },
}
