# NAS dan server WebDAV

Hubungkan NAS atau server yang mendukung WebDAV, seperti Nextcloud, untuk membuka dokumennya di GenOffice. Saat Anda menyimpan, dokumen kembali ke server.

## Menghubungkan

1. Aktifkan WebDAV di server dan cari alamatnya.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: pasang paket **WebDAV Server** di NAS, lalu gunakan `https://nas.example.com:5006/documents`
2. Buka **Pengaturan ▸ Integrasi** dan tekan **Tambah server** di bagian WebDAV.
3. Masukkan alamat, nama pengguna, dan kata sandi, lalu tekan **Hubungkan**.

Jika akun Anda memakai verifikasi dua langkah, buat kata sandi aplikasi di server dan masukkan kata sandi itu.

## Saat sertifikat tidak dipercaya

Banyak NAS membuat sertifikatnya sendiri. GenOffice akan berhenti sebelum mengirim kata sandi Anda dan menampilkan sidik jari sertifikat. Bandingkan dengan yang ada di layar NAS Anda dan tekan **Percayai sertifikat ini dan sambungkan** hanya jika sama. Setelah itu hanya sertifikat tersebut yang dipercaya, khusus untuk server itu. Jika berubah nanti, GenOffice berhenti dan bertanya lagi.

## Membuka dan menyimpan

- Tekan **WebDAV** di bilah sisi beranda, masuk ke folder, lalu pilih file.
- Simpan seperti biasa. Sesaat kemudian file diunggah ke server.
- Jika seseorang mengubah file di server setelah Anda membukanya, Anda ditanya apakah akan menimpanya, menyimpan salinan di sebelahnya, atau menyimpan perubahan hanya di PC ini.
- Jika unggahan gagal, perubahan tetap ada di PC ini dan GenOffice mencoba lagi, termasuk saat aplikasi dibuka berikutnya.

## Yang perlu diketahui

- Alamat `http://` mengirim kata sandi dan file dalam bentuk yang dapat dibaca. Gunakan hanya di jaringan yang Anda percayai.
- AI tidak dapat menjelajahi server. AI hanya melihat dokumen yang Anda buka atau lampirkan.
- Alamat FTP dan SMB tidak dapat dimasukkan. Folder yang dihubungkan sebagai drive jaringan di sistem terbuka seperti folder lain.
- Aplikasi seluler belum memiliki fitur ini.

Untuk memutuskan, tekan **Hapus server** di **Pengaturan ▸ Integrasi**. File di server tidak dihapus.
