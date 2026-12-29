import type { zh } from './zh'

export const tr = {
  pdfWordsTurn: 'Metne dönüştür',
  pdfWordsToText: 'Metne',
  pdfWordsCorrect: 'Yanlış harfleri burada düzeltebilirsiniz.',
  pdfWordsNothing: 'Yazı okunamadı. Metni kendiniz yazabilirsiniz.',
  pdfWordsBox: 'Metin kutusuna dönüştür',
  pdfWordsCopy: 'Yalnızca metni kopyala',
  pdfWordsCopied: 'Metin kopyalandı',
  pdfWordsCopyFailed: 'Metin kopyalanamadı',
  pdfWordsReading: 'El yazısı okunuyor',
  pdfWordsReadFailed: 'El yazısı okunamadı. Yeniden deneyin.',
  pdfWordsTitle: 'El yazısı tanıma',
  pdfWordsAbout:
    'El yazısını metne dönüştürmek veya aramak için tanıma verilerinin (yaklaşık 20 MB) bir kez indirilmesi gerekir. Sonrasında internet olmadan çalışır.',
  pdfWordsStays: 'Yazdıklarınız yalnızca bu cihazda okunur ve dışarı gönderilmez.',
  pdfWordsMlKit:
    'Android’de Google ML Kit; cihaz bilgisi, uygulama sürümü ve hata kodları gibi kullanım ölçümlerini Google’a gönderir.',
  pdfWordsWifi: 'Yalnızca Wi‑Fi ile indir',
  pdfWordsGet: 'İndir',
  pdfWordsGetting: 'Tanıma verileri indiriliyor',
  pdfWordsGettingOn: 'Bunu kapatsanız da indirme sürer.',
  pdfWordsReady: 'El yazısı tanıma verileri indirildi',
  pdfWordsOffline: 'İnternet bağlantısı yok. Bağlanıp yeniden indirin.',
  pdfWordsNoWifi: 'Wi‑Fi yok. Wi‑Fi’ye bağlanın veya yukarıdaki anahtarı kapatıp yeniden indirin.',
  pdfWordsNoSpace: 'Depolama alanı yetersiz. Yer açıp yeniden indirin.',
  pdfWordsNotHere: 'Bu cihaz el yazısını okuyamıyor.',
  pdfWordsFailed: 'Tanıma verileri indirilemedi. Biraz sonra yeniden deneyin.',
  pdfWordsFind: 'El yazısında da ara',
  pdfWordsFindClose: 'El yazısında aramayı önerme',
  pdfWordsHit: 'El yazısı',
} as const satisfies Record<keyof typeof zh, string>
