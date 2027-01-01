import type { WorkTexts } from './en'

export const cs: WorkTexts = {
  note: {
    started: 'Dokumenty, které se začaly psát: {count}',
    made: 'Vytvořeno: {name}',
    madeAsHwpx: 'Vytvořeno: {name}. Jako .hwp to nešlo, proto je to soubor .hwpx.',
    asking: 'Otázky k dokumentu „{name}“: {count}',
    stopped: 'Zastavené dokumenty: {count}',
    stoppedCannot: 'Zastavené dokumenty, které v současném stavu nelze upravit: {count}',
    allMade: 'Všechny nové dokumenty jsou hotové: {count}',
    startedChanging: 'Dokumenty, které se začaly upravovat: {count}',
    changed: 'Změněná místa v dokumentu „{name}“: {count}',
    leftAsWritten:
      'Místa v dokumentu „{name}“, která jste upravili sami a která zůstala beze změny: {count}',
    nothingToChange: 'V dokumentu „{name}“ nebylo co měnit.',
    allChanged: 'Všechny dokumenty jsou upravené: {count}',
    allDone: 'Všechny dokumenty jsou hotové: {count}',
    waitsUnsaved: 'V dokumentu „{name}“ jsou neuložené změny. AI čeká, až je uložíte.',
    waitsHeld: 'Dokument „{name}“ má otevřený jiný program. AI čeká, až se zavře.',
    waitsDetached:
      'Dokument „{name}“ je otevřený v samostatném okně. AI čeká, až se toto okno zavře.',
    waitsAiBusy: 'Na kartě dokumentu „{name}“ právě odpovídá AI. Tato práce čeká, až skončí.',
    waitsRecovery:
      'V dokumentu „{name}“ je obsah k obnovení. Otevřete ho a rozhodněte, co s ním, a AI bude pokračovat.',
    waitsSameDocument: 'Dokument „{name}“ čeká, až skončí jiná práce na stejném dokumentu.',
    answerFailed: 'Závěrečnou odpověď se nepodařilo napsat.',
    reflectOne: 'Promítnout změny ze souboru {name}',
    reflectMany: 'Promítnout změny ze zdrojových souborů: {count}',
  },
  shell: {
    closingMessage: 'Některé dokumenty ještě nejsou hotové.',
    closingDetail:
      'Zbývající dokumenty: {count}. Když teď aplikaci zavřete, zastaví se. Pokračovat v nich můžete po dalším otevření aplikace.',
    stopAndClose: 'Zastavit a zavřít',
    keepWriting: 'Pokračovat v práci',
    notifyAsking: 'K dokumentu „{name}“ jsou otázky.',
    notifyStopped: 'Zastaveno: {names}',
    notifyFinished: 'Všechny nové dokumenty jsou hotové: {names}',
    notifyDone: 'Všechny dokumenty jsou hotové: {names}',
    moreNames: '{names} a další ({count})',
  },
}
