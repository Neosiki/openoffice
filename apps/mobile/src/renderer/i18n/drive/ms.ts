import type { zh } from './zh'

export const ms = {
  driveTitle: 'Google Drive',
  drivePick: 'Pilih daripada Google Drive',
  driveSearch: 'Cari dalam fail yang anda pilih',
  driveEmpty: 'Belum ada fail. Klik “Pilih daripada Google Drive” untuk memilih fail.',
  driveNoMatches: 'Tiada fail yang sepadan.',
  driveLoadMore: 'Tunjukkan lagi',
  driveGoogle: 'Format Google',
  driveReadOnly: 'Lihat sahaja',
  driveUnsupported: 'Aplikasi ini tidak dapat membuka jenis fail ini.',
  driveErrNotConnected: 'Google Drive telah diputuskan. Sambung semula dalam Tetapan.',
  driveErrNotFound: 'Fail tidak ditemui. Ia telah dipadam, atau akaun ini tidak dapat melihatnya.',
  driveErrForbidden: 'Akaun ini tidak dibenarkan memuat turun fail ini.',
  driveErrTooLarge: 'Fail terlalu besar untuk dibuka.',
  driveErrRateLimit: 'Google menahan permintaan seketika. Cuba lagi sebentar nanti.',
  driveErrNetwork: 'Google Drive tidak dapat dihubungi. Semak sambungan internet anda.',
  driveFailDenied: 'Sambungan gagal kerana Google tidak membenarkannya.',
  driveFailScope:
    'Sambungan gagal kerana akses Drive tidak ditanda. Sambung semula dan tandakan item Drive.',
  driveFailTraining: 'Tandakan dahulu item tentang latihan model di atas.',
  driveConnect: 'Sambungkan Google Drive',
  driveDisconnect: 'Putuskan sambungan',
  driveExpired:
    'Google menamatkan sambungan: akses ditarik balik atau log masuk tamat tempoh. Sambung semula.',
  driveAiAccess: 'Benarkan AI mencari dan membaca fail dalam Drive',
  driveTrainingTitle: 'Sebelum menggunakan fail Drive dengan AI',
  driveTrainingAck:
    'Latihan model telah dimatikan dalam akaun AI yang saya gunakan dengan fail Drive',
  driveAskChanged: '“{name}” telah diubah dalam Google Drive selepas anda membukanya.',
  driveAskReadOnly: 'Anda tidak boleh mengedit “{name}” dalam Google Drive.',
  driveAskGone: '“{name}” tiada lagi dalam Google Drive, atau akaun ini tidak dapat melihatnya.',
  driveOverwrite: 'Tulis ganti dalam Drive',
  driveCopy: 'Simpan salinan ke Drive',
  driveCopySuffix: 'salinan',
  driveSavedOffice:
    '“{name}” ialah dokumen Google, jadi ia dibiarkan seperti asal. Perubahan anda disimpan ke Google Drive sebagai “{copyName}”.',
  driveSavedCopy: 'Perubahan anda disimpan ke Google Drive sebagai “{copyName}”.',
  driveFreeAi:
    'Fail Drive tidak diberikan kepada sambungan AI percuma, yang mungkin menggunakannya untuk latihan. Pilih AI lain dahulu',
  driveSolarFree:
    'Selagi persetujuan penggunaan data Solar Free dihidupkan, fail Google Drive tidak dihantar kepadanya. Matikan persetujuan dalam Tetapan → AI, atau pilih AI lain',
  driveOffHint: 'Sambung untuk membuka dan menyimpan fail yang anda pilih',
  driveNote:
    'Hanya fail yang anda pilih dalam tetingkap Google dipaparkan di sini. Apabila disimpan, fail kembali ke Drive.',
  driveSaveOffice: 'disimpan sebagai fail Office',
  driveWaiting: 'menunggu dimuat naik',
  driveKeptHere: 'disimpan pada peranti ini sahaja',
  driveAdded: 'Fail yang ditambah ke senarai: {count}',
  driveErrDisk: 'Fail tidak dapat disimpan pada peranti ini.',
  driveNoPlay: 'Peranti ini tiada perkhidmatan Google Play, jadi tidak dapat disambungkan.',
  driveDesc:
    'Buka dan edit fail yang anda pilih dalam Drive; apabila disimpan, fail kembali ke Drive. Aplikasi hanya dapat melihat fail yang anda pilih.',
  driveTrainingBody:
    'Google tidak membenarkan fail Drive dihantar kepada AI yang menggunakannya untuk melatih model. Bagi pelan ChatGPT peribadi, matikan latihan di Tetapan → Kawalan data → “Perbaik model untuk semua orang”. AI yang digunakan dengan kunci API tidak melatih model secara lalai. Fail Drive tidak pernah dihantar kepada AI percuma.',
  driveAiAccessDesc:
    'AI hanya membaca fail yang anda pilih di sini, dan kandungannya dihantar kepada AI yang anda gunakan. AI tidak boleh mengubah atau memadamnya.',
  driveConnection: 'Sambungan',
  driveDisconnectNote:
    'Hanya peranti ini diputuskan; peranti lain kekal bersambung. Untuk membatalkan semua akses aplikasi, padamkannya dalam sambungan pihak ketiga di Akaun Google anda.',
  driveCopies: 'Salinan pada peranti ini',
  driveCopiesHint: 'Dokumen yang belum dimuat naik akan dikekalkan',
  driveClear: 'Kosongkan',
  driveChangedTitle: 'Fail dalam Drive telah berubah',
  driveAskDetail: 'Perubahan anda disimpan pada peranti ini. Apa yang perlu dilakukan dalam Drive?',
  driveKeep: 'Simpan pada peranti ini sahaja',
  driveUploadFailed:
    '“{name}” tidak dapat dimuat naik ke Google Drive. Perubahan anda disimpan pada peranti ini dan aplikasi akan mencuba lagi.',
  driveHelp1:
    'Pergi ke Tetapan → Google Drive dan tekan [Sambungkan Google Drive]. Sahkan dahulu perkara tentang latihan AI.',
  driveHelp2:
    'Dalam tab folder, buka Google Drive dan tekan [Pilih daripada Google Drive]: tetingkap Google terbuka. Aplikasi hanya melihat fail yang anda pilih di situ, dan fail itu kekal dalam senarai untuk kali seterusnya.',
  driveHelp3:
    'Apabila disimpan, fail dalam Drive turut berubah. Tanpa internet, simpanan kekal pada peranti ini dan aplikasi memuat naiknya kemudian. Jika fail dalam Drive berubah selepas dibuka, aplikasi bertanya sebelum menulis gantinya.',
  driveHelp4:
    'Fail Google Docs, Sheets dan Slides dibuka sebagai fail Office. Apabila disimpan, fail asal kekal dan fail Office baharu dibuat dalam Drive.',
} satisfies Record<keyof typeof zh, string>
