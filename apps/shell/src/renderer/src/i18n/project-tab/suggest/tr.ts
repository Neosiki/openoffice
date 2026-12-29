import type { en } from './en'

export const tr = {
  title: 'Belgelerde yinelenen değerler',
  titleCount: 'Belgelerde yinelenen değerler: {count}',
  lead: 'Bunları ortak içeriğe ekleyin. Birini değiştirdiğinizde uygulama güncellenecek yerleri bulur. Bu bilgisayarda bulundular.',
  reading: 'Belgeler inceleniyor…',
  none: 'Birkaç belgede yinelenen başka değer yok.',
  take: '“{name}” öğesini ekle',
  name: '{value} için ad',
  used: '{documents} belge, {places} yer',
  link: '{file} içindeki “{label}” ile aynı. Bağlarsanız o hücre değişince uygulama haber verir.',
  dismiss: 'Bir daha gösterme',
  dismissed: '“{name}” bir daha gösterilmeyecek.',
  more: '{count} tane daha göster',
  textHint: 'Yer adı gibi metinleri kendiniz ekleyebilirsiniz.',
  cancel: 'İptal',
  add: '{count} değer ekle',
} satisfies Record<keyof typeof en, string>
