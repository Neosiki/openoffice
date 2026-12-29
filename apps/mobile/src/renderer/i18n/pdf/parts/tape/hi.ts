import type { zh } from './zh'

export const hi = {
  pdfTapeTool: 'टेप',
  pdfTapeHint: 'पाठ पर खींचें, वह ढक जाएगा',
  pdfTapeShowAll: 'सब दिखाएँ',
  pdfTapeCoverAll: 'फिर से ढकें',
  pdfTapeRemoveAll: 'सब हटाएँ',
  pdfTapeRemoved: 'हटाए गए टेप: {n}',
  pdfTapeStrip: 'टेप {n}',
  pdfTapeCount: 'टेप: {n}',
} as const satisfies Record<keyof typeof zh, string>
