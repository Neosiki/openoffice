import type { en } from './en'

export const id = {
  title: 'Obrolan proyek',
  open: 'Buka obrolan proyek',
  collapse: 'Lipat obrolan proyek',
  folderGone:
    'Folder proyek tidak ditemukan, jadi tidak ada yang dikirim. Jika Anda memindahkannya, pilih lokasi barunya di Pengaturan.',
} satisfies Record<keyof typeof en, string>
