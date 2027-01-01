# NAS ve WebDAV sunucuları

WebDAV destekleyen bir NAS’ı veya Nextcloud gibi bir sunucuyu bağlayarak belgelerini GenOffice’te açın. Kaydettiğinizde belge sunucuya geri gider.

## Bağlanma

1. Sunucuda WebDAV’ı açın ve adresini bulun.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: NAS’a **WebDAV Server** paketini yükleyin, ardından şunu kullanın: `https://nas.example.com:5006/documents`
2. **Ayarlar ▸ Entegrasyonlar** bölümünü açın ve WebDAV altında **Sunucu ekle** düğmesine basın.
3. Adresi, kullanıcı adınızı ve parolanızı girip **Bağlan** düğmesine basın.

Hesabınız iki adımlı doğrulama kullanıyorsa sunucuda bir uygulama parolası oluşturup onu girin.

## Sertifikaya güvenilmediğinde

Birçok NAS sertifikasını kendisi imzalar. GenOffice bu durumda parolanızı göndermeden durur ve sertifikanın parmak izini gösterir. Bunu NAS ekranındakiyle karşılaştırın ve yalnızca aynıysa **Bu sertifikaya güven ve bağlan** düğmesine basın. Bundan sonra yalnızca o sertifikaya, yalnızca o sunucu için güvenilir. Daha sonra değişirse GenOffice durur ve yeniden sorar.

## Açma ve kaydetme

- Giriş ekranının kenar çubuğunda **WebDAV** düğmesine basın, klasöre girin ve bir dosya seçin.
- Her zamanki gibi kaydedin. Kısa süre sonra dosya sunucuya yüklenir.
- Siz açtıktan sonra biri dosyayı sunucuda değiştirdiyse üzerine yazmak, yanına kopya kaydetmek veya değişikliği yalnızca bu bilgisayarda tutmak isteyip istemediğiniz sorulur.
- Yükleme başarısız olursa değişiklikleriniz bu bilgisayarda kalır ve GenOffice, uygulamanın bir sonraki açılışı dahil yeniden dener.

## Bilinmesi gerekenler

- `http://` adresi parolayı ve dosyaları okunabilir biçimde gönderir. Yalnızca güvendiğiniz bir ağda kullanın.
- Yapay zekâ sunucuda gezinemez. Yalnızca açtığınız veya eklediğiniz belgeleri görür.
- FTP ve SMB adresleri girilemez. Sisteminizde ağ sürücüsü olarak bağlanan bir klasör diğer klasörler gibi açılır.
- Mobil uygulamada bu özellik henüz yok.

Bağlantıyı kesmek için **Ayarlar ▸ Entegrasyonlar** bölümünde **Sunucuyu kaldır** düğmesine basın. Sunucudaki dosyalar silinmez.
