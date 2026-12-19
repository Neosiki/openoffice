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
  speechAskTitle: 'Make captions from speech?',
  speechAsk:
    'A speech model ({size} MB) has to be downloaded once. The sound is worked on only on this computer and is never sent anywhere.',
  speechGet: 'Download',
  speechGetting: 'Downloading the speech model… {percent}%',
  speechHearing: 'Writing down what is said… {percent}%',
  speechNoModel: 'The speech model has to be downloaded to make captions from speech.',
  speechGetFailed:
    'The speech model could not be downloaded. Check the internet connection and try again.',
  speechFailed: 'The speech could not be written down. Try again.',
  speechStopped: 'Stopped writing down the speech.',
} satisfies Record<keyof typeof zh, string>
