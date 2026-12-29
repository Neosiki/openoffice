import type { en } from './en'

export const tr = {
  changed: '“{name}” değerini değiştirdiniz: {value}.',
  changedMore: '“{name}” değerini değiştirdiniz: {value}. {count} değer daha değişti.',
  left: '“{project}” içindeki diğer {documents} belgede hâlâ eski içerik var ({places} yer).',
  linkDiffers: '{file} içindeki “{label}” ile aynı değil.',
  linkDiffersFile: '{file} içindekiyle aynı değil.',
  align: 'Güncellenecek yerleri görüntüle',
  keep: 'Yalnızca bu belgede',
  openFile: '{file} dosyasını aç',
  close: 'Kapat',
  line: 'Bu belgede değişen ortak içerik',
  reach: 'Bu iletiye gitmek için {key} tuşlarına basın.',
} satisfies Record<keyof typeof en, string>
