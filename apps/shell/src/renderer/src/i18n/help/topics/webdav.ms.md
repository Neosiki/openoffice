# NAS dan pelayan WebDAV

Sambungkan NAS atau pelayan yang menyokong WebDAV, seperti Nextcloud, untuk membuka dokumennya dalam GenOffice. Apabila anda menyimpan, dokumen kembali ke pelayan.

## Menyambung

1. Hidupkan WebDAV pada pelayan dan cari alamatnya.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: pasang pakej **WebDAV Server** pada NAS, kemudian gunakan `https://nas.example.com:5006/documents`
2. Buka **Tetapan ▸ Integrasi** dan tekan **Tambah pelayan** di bawah WebDAV.
3. Masukkan alamat, nama pengguna dan kata laluan, kemudian tekan **Sambung**.

Jika akaun anda menggunakan pengesahan dua langkah, cipta kata laluan aplikasi pada pelayan dan masukkannya.

## Apabila sijil tidak dipercayai

Banyak NAS menandatangani sijilnya sendiri. GenOffice akan berhenti sebelum menghantar kata laluan anda dan memaparkan cap jari sijil itu. Bandingkan dengan yang ada pada skrin NAS anda dan tekan **Percayai sijil ini dan sambung** hanya jika sama. Selepas itu hanya sijil tersebut dipercayai, untuk pelayan itu sahaja. Jika ia berubah kemudian, GenOffice berhenti dan bertanya semula.

## Membuka dan menyimpan

- Tekan **WebDAV** pada bar sisi laman utama, masuk ke folder dan pilih fail.
- Simpan seperti biasa. Sebentar kemudian fail dimuat naik ke pelayan.
- Jika seseorang mengubah fail pada pelayan selepas anda membukanya, anda ditanya sama ada mahu menulis gantinya, menyimpan salinan di sebelahnya atau mengekalkan perubahan pada PC ini sahaja.
- Jika muat naik gagal, perubahan anda kekal pada PC ini dan GenOffice mencuba lagi, termasuk kali berikutnya aplikasi dibuka.

## Perkara yang perlu diketahui

- Alamat `http://` menghantar kata laluan dan fail dalam bentuk yang boleh dibaca. Gunakannya hanya pada rangkaian yang anda percayai.
- AI tidak dapat melayari pelayan. AI hanya melihat dokumen yang anda buka atau lampirkan.
- Alamat FTP dan SMB tidak boleh dimasukkan. Folder yang disambungkan sebagai pemacu rangkaian dalam sistem dibuka seperti folder lain.
- Aplikasi mudah alih belum mempunyai ciri ini.

Untuk memutuskan sambungan, tekan **Buang pelayan** dalam **Tetapan ▸ Integrasi**. Fail pada pelayan tidak dipadamkan.
