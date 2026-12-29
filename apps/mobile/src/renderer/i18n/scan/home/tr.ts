import type { zh } from './zh'

export const tr = {
  scanHomeActionDocument: 'Belge',
  scanHomeActionBook: 'Kitap',
  scanHomeActionPhotos: 'Fotoğraflardan içe aktar',
  scanHomeDraftsHeading: 'Devam eden taramalar',
  scanHomeDraftPages: '{n} sayfa',
  scanHomeDraftExported: 'Dışa aktarıldı',
  scanHomeDraftMenu: '{name} menüsü',
  scanHomeDraftDelete: 'Sil',
  scanHomeDraftDeleteConfirm: '"{name}" kalıcı olarak silinsin mi? Bu işlem geri alınamaz.',
  scanHomeDraftDeletedToast: 'Tarama paketi silindi.',
  scanHomeMlKitDeclinedHint:
    'Google tarayıcı bildirimi reddedildi: Belge fotoğraf içe aktarır ve metin tanıma kapalıdır.',
  scanStorageTitle: 'Devam eden taramalar',
  scanStorageSummary: '{count} paket · {size}',
  scanStorageDeleteAll: 'Tümünü sil',
  scanStorageDeleteAllAria: 'Devam eden tüm taramaları sil',
  scanStorageDeleteAllTitle: 'Devam eden tüm taramalar silinsin mi?',
  scanStorageDeleteAllBody:
    'Kayıtlı {count} tarama paketini ({size}) kalıcı olarak siler. Bu işlem geri alınamaz.',
  scanShortcutDisabledToast: 'Belge taramayı kullanmak için Ayarlar’da PDF araçlarını açın.',
  scanHomeDraftDeleteBusy: 'Açık olan veya çekim yapılan tarama grubu silinemez.',
  scanStorageDeleteAllPartial: '{size} boşaltıldı. Kullanımdaki {remaining} tarama grubu korundu.',
  scanStorageDeleteAllBusy: 'Şu anda kullanımda olan {remaining} tarama grubu silinemez.',
  scanHomeNewHeading: 'Yeni tarama',
  scanHomeActionDocumentDesc: 'Kâğıt sayfaları tek tek çekin',
  scanHomeActionBookDesc: 'Açık iki sayfayı ayırır ve kıvrımı düzeltir',
  scanHomeActionPhotosDesc: 'Fotoğraf arşivinizden birkaç resim seçin',
  scanHomeKeepHint:
    'Taranan sayfalar bu cihazda demet olarak kalır; kapatıp sonra devam edebilirsiniz.',
  scanHomeDraftPageOne: '1 sayfa',
  scanRecovered: 'Tarama sırasında uygulama kapandı. “{name}” içinde saklanan sayfa: {n}.',
  scanRecoveredInsert:
    'Uygulama, sayfalar PDF’ye eklenmeden kapandı. “{name}” içinde saklanan sayfa: {n}.',
  scanRecoveredUnread: 'Okunamayan sayfa: {n}.',
} as const satisfies Record<keyof typeof zh, string>
