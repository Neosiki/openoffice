import type { en } from './en'

export const tr = {
  title: 'Ortak içeriği değiştir',
  lead: 'Yalnızca işaretli olanlar değişir. Belgeleriniz siz güncelleyene kadar olduğu gibi kalır.',
  isNew: 'Yeni:',
  becomes: 'yeni hâli',
  from: 'AI’ın okuduğu yer: {file}',
  changedSince: 'Bu öneriden sonra şimdiki değer değişti.',
  goneSince: 'Bu öneriden sonra ortak içerikten kaldırıldı. Yeniden eklenir.',
  apply: 'Değiştir ve güncellenecek yerleri görüntüle',
  add: 'Ortak içeriğe ekle',
  dismiss: 'Yoksay',

  applied: 'Uygulandı',
  dismissed: 'Yoksayıldı',
  leftOut: 'Alınmadı',
  tickedOnly: 'Yalnızca işaretli olanlar uygulandı.',
  unknown: 'Bu öneri yalnızca yapıldığı bilgisayarda görülebilir.',
} satisfies Record<keyof typeof en, string>
