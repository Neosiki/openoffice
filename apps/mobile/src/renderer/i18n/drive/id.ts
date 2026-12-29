import type { zh } from './zh'

export const id = {
  driveTitle: 'Google Drive',
  drivePick: 'Pilih dari Google Drive',
  driveSearch: 'Cari di file yang Anda pilih',
  driveEmpty: 'Belum ada file. Klik “Pilih dari Google Drive” untuk memilih file.',
  driveNoMatches: 'Tidak ada file yang cocok.',
  driveLoadMore: 'Tampilkan lebih banyak',
  driveGoogle: 'Format Google',
  driveReadOnly: 'Hanya lihat',
  driveUnsupported: 'Aplikasi ini tidak dapat membuka jenis file ini.',
  driveErrNotConnected: 'Google Drive terputus. Hubungkan lagi di Pengaturan.',
  driveErrNotFound:
    'File tidak ditemukan. File telah dihapus, atau akun ini tidak dapat melihatnya.',
  driveErrForbidden: 'Akun ini tidak diizinkan mengunduh file ini.',
  driveErrTooLarge: 'File terlalu besar untuk dibuka.',
  driveErrRateLimit: 'Google sedang menahan permintaan sebentar. Coba lagi sesaat lagi.',
  driveErrNetwork: 'Google Drive tidak dapat dihubungi. Periksa koneksi internet Anda.',
  driveFailDenied: 'Koneksi gagal karena Google tidak mengizinkannya.',
  driveFailScope:
    'Koneksi gagal karena akses Drive tidak dicentang. Hubungkan lagi dan centang item Drive.',
  driveFailTraining: 'Centang dulu item tentang pelatihan model di atas.',
  driveConnect: 'Hubungkan Google Drive',
  driveDisconnect: 'Putuskan',
  driveExpired: 'Google mengakhiri koneksi: akses dicabut atau login kedaluwarsa. Hubungkan lagi.',
  driveAiAccess: 'Izinkan AI mencari dan membaca file di Drive',
  driveTrainingTitle: 'Sebelum memakai file Drive dengan AI',
  driveTrainingAck: 'Pelatihan model sudah dimatikan di akun AI yang saya pakai dengan file Drive',
  driveAskChanged: '“{name}” diubah di Google Drive setelah Anda membukanya.',
  driveAskReadOnly: 'Anda tidak dapat mengedit “{name}” di Google Drive.',
  driveAskGone: '“{name}” sudah tidak ada di Google Drive, atau akun ini tidak dapat melihatnya.',
  driveOverwrite: 'Timpa di Drive',
  driveCopy: 'Simpan salinan ke Drive',
  driveCopySuffix: 'salinan',
  driveSavedOffice:
    '“{name}” adalah dokumen Google, jadi dibiarkan apa adanya. Perubahan Anda disimpan ke Google Drive sebagai “{copyName}”.',
  driveSavedCopy: 'Perubahan Anda disimpan ke Google Drive sebagai “{copyName}”.',
  driveFreeAi:
    'File Drive tidak diberikan ke koneksi AI gratis, yang dapat memakainya untuk pelatihan. Pilih AI lain dulu',
  driveSolarFree:
    'Selama persetujuan penggunaan data Solar Free menyala, file Google Drive tidak dikirim ke Solar Free. Matikan persetujuan di Pengaturan → AI, atau pilih AI lain',
  driveOffHint: 'Hubungkan untuk membuka dan menyimpan file yang Anda pilih',
  driveNote:
    'Hanya file yang Anda pilih di jendela Google yang tampil di sini. Saat disimpan, file kembali ke Drive.',
  driveSaveOffice: 'disimpan sebagai file Office',
  driveWaiting: 'menunggu diunggah',
  driveKeptHere: 'hanya disimpan di perangkat ini',
  driveAdded: 'File yang ditambahkan ke daftar: {count}',
  driveErrDisk: 'File tidak dapat disimpan di perangkat ini.',
  driveNoPlay: 'Perangkat ini tidak memiliki layanan Google Play sehingga tidak dapat terhubung.',
  driveDesc:
    'Buka dan edit file yang Anda pilih di Drive; saat disimpan, file kembali ke Drive. Aplikasi hanya dapat melihat file yang Anda pilih.',
  driveTrainingBody:
    'Google tidak mengizinkan file Drive dikirim ke AI yang memakainya untuk melatih model. Pada paket ChatGPT pribadi, matikan pelatihan di Pengaturan → Kontrol data → “Tingkatkan model untuk semua orang”. AI yang dipakai dengan kunci API secara default tidak melatih model. File Drive tidak pernah dikirim ke AI gratis.',
  driveAiAccessDesc:
    'AI hanya membaca file yang Anda pilih di sini, dan isinya dikirim ke AI yang Anda pakai. AI tidak dapat mengubah atau menghapusnya.',
  driveConnection: 'Koneksi',
  driveDisconnectNote:
    'Hanya perangkat ini yang diputus; perangkat lain tetap terhubung. Untuk mencabut seluruh akses aplikasi, hapus aplikasi di koneksi pihak ketiga pada Akun Google Anda.',
  driveCopies: 'Salinan di perangkat ini',
  driveCopiesHint: 'Dokumen yang belum diunggah tetap disimpan',
  driveClear: 'Kosongkan',
  driveChangedTitle: 'File di Drive telah berubah',
  driveAskDetail: 'Perubahan Anda tersimpan di perangkat ini. Apa yang dilakukan di Drive?',
  driveKeep: 'Simpan di perangkat ini saja',
  driveUploadFailed:
    '“{name}” tidak dapat diunggah ke Google Drive. Perubahan Anda tersimpan di perangkat ini dan aplikasi akan mencoba lagi.',
  driveHelp1:
    'Buka Pengaturan → Google Drive lalu ketuk [Hubungkan Google Drive]. Konfirmasikan dulu butir tentang pelatihan AI.',
  driveHelp2:
    'Di tab folder, buka Google Drive lalu ketuk [Pilih dari Google Drive]: jendela Google terbuka. Aplikasi hanya melihat file yang Anda pilih di sana, dan file itu tetap ada di daftar untuk lain kali.',
  driveHelp3:
    'Saat disimpan, file di Drive juga berubah. Tanpa internet, simpanan tetap di perangkat ini dan aplikasi mengunggahnya nanti. Jika file di Drive berubah setelah dibuka, aplikasi bertanya sebelum menimpanya.',
  driveHelp4:
    'File Google Dokumen, Spreadsheet, dan Slide terbuka sebagai file Office. Saat disimpan, aslinya tetap dan file Office baru dibuat di Drive.',
} satisfies Record<keyof typeof zh, string>
