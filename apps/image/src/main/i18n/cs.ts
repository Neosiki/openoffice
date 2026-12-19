import type { zh } from './zh'

export const cs = {
  untitled: 'Obrázek bez názvu',
  dlgSaveTitle: 'Uložit obrázek',
  btnSave: 'Uložit',
  btnDontSave: 'Neukládat',
  btnCancel: 'Zrušit',
  closeUnsavedMsg: 'Chcete uložit změny tohoto obrázku?',
  closeUnsavedDetail: 'Pokud je neuložíte, změny budou ztraceny.',
  flattenMsg: 'Průhledné části zbělají. Uložit jako JPEG?',
  flattenDetail: 'Chcete-li průhlednost zachovat, uložte obrázek jako PNG nebo WebP.',
  failUnreadable: 'Soubor nelze přečíst.',
  failNotPicture: 'Toto není obrázek PNG, JPEG, WebP, GIF ani BMP.',
} satisfies Record<keyof typeof zh, string>
