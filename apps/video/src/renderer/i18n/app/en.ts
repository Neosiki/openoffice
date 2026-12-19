import type { zh } from './zh'

export const en = {
  appName: 'Video',
  untitled: 'New Video',
  loading: 'Opening the video editor…',
  failEditor: 'The video editor could not start.',
  btnRetry: 'Try again',
  menuOpenProject: 'Open Video Project…',
  menuExport: 'Export to MP4…',
  exportFailed: 'Export failed: {error}',
  exporting: 'Exporting… {percent}%',
  exportDone: 'Saved as {name}.',
  exportShow: 'Show in folder',
  btnCancel: 'Cancel',
  btnClose: 'Close',
} satisfies Record<keyof typeof zh, string>
