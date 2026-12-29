import type { zh } from './zh'

export const tr = {
  driveTitle: 'Google Drive',
  drivePick: 'Google Drive’dan seç',
  driveSearch: 'Drive’da ara',
  driveEmpty: 'Dosya yok.',
  driveNoMatches: 'Eşleşen dosya yok.',
  driveLoadMore: 'Daha fazla göster',
  driveGoogle: 'Google biçimi',
  driveReadOnly: 'Yalnızca görüntüleme',
  driveUnsupported: 'Bu uygulama bu tür dosyayı açamıyor.',
  driveErrNotConnected: 'Google Drive bağlantısı kesildi. Ayarlar’dan yeniden bağlanın.',
  driveErrNotFound: 'Dosya bulunamadı. Silinmiş olabilir veya bu hesap onu göremiyor.',
  driveErrForbidden: 'Bu hesap bu dosyayı indiremiyor olabilir.',
  driveErrTooLarge: 'Dosya açılamayacak kadar büyük.',
  driveErrRateLimit: 'Google istekleri bir süre bekletiyor. Kısa süre sonra yeniden deneyin.',
  driveErrNetwork: 'Google Drive’a ulaşılamadı. İnternet bağlantınızı denetleyin.',
  driveFailDenied: 'Google izin vermediği için bağlantı kurulmadı.',
  driveFailScope:
    'Drive erişimi işaretlenmediği için bağlantı kurulmadı. Yeniden bağlanın ve Drive öğesini işaretleyin.',
  driveFailTraining: 'Önce yukarıdaki model eğitimiyle ilgili öğeyi işaretleyin.',
  driveConnect: 'Google Drive’a bağlan',
  driveDisconnect: 'Bağlantıyı kes',
  driveExpired:
    'Google bağlantıyı sona erdirdi: erişim kaldırıldı veya oturumun süresi doldu. Yeniden bağlanın.',
  driveAiAccess: 'AI’ın Drive’daki dosyaları bulup okumasına izin ver',
  driveTrainingTitle: 'Drive dosyalarını AI ile kullanmadan önce',
  driveTrainingAck: 'Drive dosyalarıyla kullandığım AI hesaplarında model eğitimi kapalı',
  driveAskChanged: '“{name}” siz açtıktan sonra Google Drive üzerinde değiştirildi.',
  driveAskReadOnly: '“{name}” dosyasını Google Drive üzerinde düzenleyemezsiniz.',
  driveAskGone: '“{name}” artık Google Drive üzerinde değil veya bu hesap onu göremiyor.',
  driveOverwrite: 'Drive üzerindekinin üzerine yaz',
  driveCopy: "Drive'a kopya kaydet",
  driveCopySuffix: 'kopya',
  driveSavedOffice:
    '“{name}” bir Google belgesi olduğu için olduğu gibi bırakıldı. Değişiklikleriniz aynı klasöre “{copyName}” olarak kaydedildi.',
  driveSavedCopy: 'Değişiklikleriniz Google Drive üzerine “{copyName}” olarak kaydedildi.',
  driveFreeAi:
    'Drive dosyaları, onlarla eğitim yapabilecek ücretsiz bir AI bağlantısına verilmez. Önce başka bir AI seçin',
  driveSolarFree:
    'Solar Free için veri kullanım onayı açıkken Google Drive dosyaları ona gönderilmez. Onayı Ayarlar → AI bölümünden kapatın veya başka bir yapay zekâ seçin',
  driveOffHint: 'Seçtiğiniz dosyaları açıp kaydetmek için bağlanın',
  driveNote:
    'Burada yalnızca Google penceresinde seçtiğiniz dosyalar görünür. Kaydettiğinizde Drive’a geri yüklenir.',
  driveSaveOffice: 'Office dosyası olarak kaydedilir',
  driveWaiting: 'yüklenmeyi bekliyor',
  driveKeptHere: 'yalnızca bu cihazda kayıtlı',
  driveAdded: 'Listeye eklenen dosya: {count}',
  driveErrDisk: 'Dosya bu cihaza kaydedilemedi.',
  driveNoPlay: 'Bu cihazda Google Play hizmetleri olmadığı için bağlanılamıyor.',
  driveDesc:
    'Drive’da seçtiğiniz dosyaları açıp düzenleyin; kaydettiğinizde Drive’a geri yüklenir. Uygulama yalnızca seçtiğiniz dosyaları görür.',
  driveTrainingBody:
    'Google, Drive dosyalarının onları model eğitiminde kullanan bir yapay zekâya gönderilmesine izin vermez. Kişisel ChatGPT planında eğitimi Ayarlar → Veri denetimleri → “Modeli herkes için geliştir” bölümünden kapatın. API anahtarıyla kullanılan yapay zekâ varsayılan olarak eğitim yapmaz. Ücretsiz yapay zekâya Drive dosyası gönderilmez.',
  driveAiAccessDesc:
    'Yalnızca burada seçtiğiniz dosyaları okur; okudukları kullandığınız yapay zekâya gider. Dosyaları değiştiremez veya silemez.',
  driveConnection: 'Bağlantı',
  driveDisconnectNote:
    'Yalnızca bu cihazın bağlantısı kesilir; diğer cihazlar bağlı kalır. Uygulamanın erişimini tümüyle kaldırmak için Google Hesabınızdaki üçüncü taraf bağlantılarından silin.',
  driveCopies: 'Bu cihazdaki kopyalar',
  driveCopiesHint: 'Henüz yüklenmeyen belgeler silinmez',
  driveClear: 'Temizle',
  driveChangedTitle: 'Drive’daki dosya değişti',
  driveAskDetail: 'Değişiklikleriniz bu cihazda kayıtlı. Drive’da ne yapılsın?',
  driveKeep: 'Yalnızca bu cihazda tut',
  driveUploadFailed:
    '“{name}” Google Drive’a yüklenemedi. Değişiklikleriniz bu cihazda kayıtlı ve uygulama yeniden deneyecek.',
  driveHelp1:
    'Ayarlar → Google Drive bölümünde [Google Drive’a bağlan] düğmesine basın. Önce yapay zekâ eğitimiyle ilgili maddeyi onaylayın.',
  driveHelp2:
    'Klasörler sekmesinde Google Drive satırını açıp [Google Drive’dan seç] düğmesine basınca Google penceresi açılır. Uygulama yalnızca orada seçtiğiniz dosyaları görür; seçilen dosyalar sonraki sefer için listede kalır.',
  driveHelp3:
    'Kaydettiğinizde Drive’daki dosya da değişir. İnternet yoksa kayıt bu cihazda kalır, uygulama sonra yükler. Açtıktan sonra Drive’daki dosya değiştiyse uygulama üzerine yazmadan önce sorar.',
  driveHelp4:
    'Google Dokümanlar, E-Tablolar ve Slaytlar dosyaları Office dosyası olarak açılır. Kaydettiğinizde özgün dosya olduğu gibi kalır ve Drive’da yeni bir Office dosyası oluşturulur.',
} satisfies Record<keyof typeof zh, string>
