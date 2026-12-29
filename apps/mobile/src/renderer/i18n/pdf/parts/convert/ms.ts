import type { zh } from './zh'

export const ms = {
  pdfConvertMenu: 'Tukar kepada Word, Excel atau gambar',
  pdfConvertTitle: 'Tukar kepada format lain',
  pdfConvertFormat: 'Format',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Gambar',
  pdfConvertText: 'Teks',
  pdfConvertPages: 'Halaman',
  pdfConvertAllPages: 'Semua',
  pdfConvertThisPage: 'Halaman ini',
  pdfConvertSomePages: 'Pilih',
  pdfConvertNote:
    'Ditukar pada peranti ini dan tidak dihantar ke mana-mana. Fail asal kekal dan fail baharu dibuat. Halaman yang rumit mungkin kelihatan berbeza.',
  pdfConvertMarks:
    'Tulisan tangan, sorotan, kotak teks, gambar yang ditambah dan seumpamanya tidak disertakan pada halaman yang dipindahkan sebagai teks. Untuk mengekalkannya, tukar kepada gambar.',
  pdfConvertTape: 'Teks yang ditutup dengan pita boleh dibaca dalam fail baharu.',
  pdfConvertMemos: 'Kandungan memo tidak disertakan dalam fail baharu.',
  pdfConvertMakeWord: 'Cipta fail Word',
  pdfConvertMakeExcel: 'Cipta fail Excel',
  pdfConvertMakePicture: 'Cipta fail gambar',
  pdfConvertMakeText: 'Cipta fail teks',
  pdfConvertNoText:
    'Halaman ini ialah imbasan tanpa teks. Kenal pasti teks dahulu, kemudian tukar.',
  pdfConvertDenied:
    'Dokumen ini tidak membenarkan kandungannya disalin, jadi ia tidak boleh ditukar.',
  pdfConvertAsPictures:
    'Halaman yang dimasukkan sebagai gambar kerana teksnya tidak dapat dipindahkan: {pages}',
  pdfConvertLeftOut: 'Halaman yang tidak dapat ditukar: {pages}',
  pdfConvertNoPassword: 'Fail baharu tidak mempunyai kata laluan.',
} as const satisfies Record<keyof typeof zh, string>
