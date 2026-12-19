import type { zh } from './zh'

export const cs = {
  appName: 'Video',
  untitled: 'Nové video',
  loading: 'Otevírá se editor videa…',
  failEditor: 'Editor videa se nepodařilo spustit.',
  btnRetry: 'Zkusit znovu',
  menuOpenProject: 'Otevřít projekt videa…',
  menuExport: 'Exportovat do MP4…',
  exportFailed: 'Export se nezdařil: {error}',
  exporting: 'Exportuje se… {percent} %',
  exportDone: 'Uloženo jako {name}.',
  exportShow: 'Zobrazit ve složce',
  btnCancel: 'Zrušit',
  btnClose: 'Zavřít',
} satisfies Record<keyof typeof zh, string>
