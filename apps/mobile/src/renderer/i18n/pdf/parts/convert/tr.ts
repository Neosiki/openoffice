import type { zh } from './zh'

export const tr = {
  pdfConvertMenu: 'Word, Excel veya resme dönüştür',
  pdfConvertTitle: 'Başka biçime dönüştür',
  pdfConvertFormat: 'Biçim',
  pdfConvertWord: 'Word',
  pdfConvertExcel: 'Excel',
  pdfConvertPicture: 'Resim',
  pdfConvertText: 'Metin',
  pdfConvertPages: 'Sayfalar',
  pdfConvertAllPages: 'Tümü',
  pdfConvertThisPage: 'Bu sayfa',
  pdfConvertSomePages: 'Seç',
  pdfConvertNote:
    'Dönüştürme bu cihazda yapılır, hiçbir yere gönderilmez. Özgün dosya değişmez, yeni bir dosya oluşturulur. Karmaşık sayfalar farklı görünebilir.',
  pdfConvertMarks:
    'El yazısı, vurgular, metin kutuları, eklenen resimler ve benzerleri metin olarak aktarılan sayfalarda yer almaz. Bunları korumak için resme dönüştürün.',
  pdfConvertTape: 'Bantla kapatılan metin yeni dosyada okunabilir.',
  pdfConvertMemos: 'Notların içeriği yeni dosyada yer almaz.',
  pdfConvertMakeWord: 'Word dosyası oluştur',
  pdfConvertMakeExcel: 'Excel dosyası oluştur',
  pdfConvertMakePicture: 'Resim dosyası oluştur',
  pdfConvertMakeText: 'Metin dosyası oluştur',
  pdfConvertNoText: 'Bu sayfalar metin içermeyen taramalar. Önce metni tanıtın, sonra dönüştürün.',
  pdfConvertDenied: 'Bu belge içeriğinin kopyalanmasına izin vermiyor, bu yüzden dönüştürülemez.',
  pdfConvertAsPictures: 'Metni aktarılamadığı için resim olarak eklenen sayfalar: {pages}',
  pdfConvertLeftOut: 'Dönüştürülemeyen sayfalar: {pages}',
  pdfConvertNoPassword: 'Yeni dosyanın parolası yok.',
} as const satisfies Record<keyof typeof zh, string>
