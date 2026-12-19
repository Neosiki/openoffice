import type { zh } from './zh'

export const hi = {
  appName: 'वीडियो',
  untitled: 'नया वीडियो',
  loading: 'वीडियो एडिटर खुल रहा है…',
  failEditor: 'वीडियो एडिटर शुरू नहीं हो सका।',
  btnRetry: 'फिर कोशिश करें',
  menuOpenProject: 'वीडियो प्रोजेक्ट खोलें…',
  menuExport: 'MP4 में निर्यात करें…',
  exportFailed: 'निर्यात नहीं हो सका: {error}',
  exporting: 'निर्यात हो रहा है… {percent}%',
  exportDone: '{name} के रूप में सहेजा गया।',
  exportShow: 'फ़ोल्डर में दिखाएँ',
  btnCancel: 'रद्द करें',
  btnClose: 'बंद करें',
} satisfies Record<keyof typeof zh, string>
