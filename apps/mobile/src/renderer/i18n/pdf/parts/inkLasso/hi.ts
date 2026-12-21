import type { zh } from './zh'

export const hi = {
  pdfInkLassoHint: 'चुनने के लिए पेन से घेरा बनाएँ',
  pdfInkLassoMenu: 'चुनी गई लिखावट',
  pdfInkLassoFrame: 'चयन, खिसकाने के लिए खींचें',
  pdfInkLassoResize: 'आकार बदलें',
  pdfInkLassoRotate: 'घुमाएँ',
  pdfInkLassoCopy: 'कॉपी करें',
  pdfInkLassoCut: 'काटें',
  pdfInkLassoPaste: 'चिपकाएँ',
  pdfInkLassoDelete: 'हटाएँ',
  pdfInkLassoCopied: 'कॉपी हो गया',
  pdfInkLassoHasReplies: 'जवाब वाली लिखावट को केवल खिसकाया या पूरा हटाया जा सकता है',
} as const satisfies Record<keyof typeof zh, string>
