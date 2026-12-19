import type { zh } from './zh'

export const pl = {
  appName: 'Wideo',
  untitled: 'Nowe wideo',
  loading: 'Otwieranie edytora wideo…',
  failEditor: 'Nie udało się uruchomić edytora wideo.',
  btnRetry: 'Spróbuj ponownie',
  menuOpenProject: 'Otwórz projekt wideo…',
  menuExport: 'Eksportuj do MP4…',
  exportFailed: 'Eksport nie powiódł się: {error}',
  exporting: 'Eksportowanie… {percent}%',
  exportDone: 'Zapisano jako {name}.',
  exportShow: 'Pokaż w folderze',
  btnCancel: 'Anuluj',
  btnClose: 'Zamknij',
} satisfies Record<keyof typeof zh, string>
