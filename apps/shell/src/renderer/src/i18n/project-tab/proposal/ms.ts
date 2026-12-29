import type { en } from './en'

export const ms = {
  title: 'Tukar kandungan bersama',
  lead: 'Hanya yang ditandakan akan berubah. Dokumen kekal seperti sekarang sehingga anda menyelaraskannya.',
  isNew: 'Baharu:',
  becomes: 'menjadi',
  from: 'Dibaca AI dalam {file}',
  changedSince: 'Nilai semasa berubah selepas cadangan ini dibuat.',
  goneSince:
    'Item ini dibuang daripada kandungan bersama selepas dicadangkan. Ia akan ditambah semula.',
  apply: 'Tukar dan lihat tempat yang perlu diselaraskan',
  add: 'Tambah ke kandungan bersama',
  dismiss: 'Abaikan',

  applied: 'Diguna pakai',
  dismissed: 'Diabaikan',
  leftOut: 'Tidak disertakan',
  tickedOnly: 'Hanya yang ditandakan diguna pakai.',
  unknown: 'Cadangan ini hanya boleh dilihat pada PC tempat ia dibuat.',
} satisfies Record<keyof typeof en, string>
