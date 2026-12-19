import type { zh } from './zh'

export const tr = {
  untitled: 'Adsız Görüntü',
  dlgSaveTitle: 'Görüntüyü Kaydet',
  btnSave: 'Kaydet',
  btnDontSave: 'Kaydetme',
  btnCancel: 'İptal',
  closeUnsavedMsg: 'Bu görüntüdeki değişiklikler kaydedilsin mi?',
  closeUnsavedDetail: 'Kaydetmezseniz değişiklikleriniz kaybolur.',
  flattenMsg: 'Saydam bölümler beyaz olacak. JPEG olarak kaydedilsin mi?',
  flattenDetail: 'Saydamlığı korumak için PNG veya WebP olarak kaydedin.',
  failUnreadable: 'Dosya okunamıyor.',
  failNotPicture: 'Bu bir PNG, JPEG, WebP, GIF veya BMP görüntüsü değil.',
} satisfies Record<keyof typeof zh, string>
