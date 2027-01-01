# NAS a servery WebDAV

Připojte NAS nebo server s podporou WebDAV, například Nextcloud, a otevírejte jeho dokumenty v GenOffice. Po uložení se dokument vrátí na server.

## Připojení

1. Zapněte na serveru WebDAV a zjistěte jeho adresu.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: nainstalujte na NAS balíček **WebDAV Server** a použijte `https://nas.example.com:5006/documents`
2. Otevřete **Nastavení ▸ Integrace** a v části WebDAV stiskněte **Přidat server**.
3. Zadejte adresu, uživatelské jméno a heslo a stiskněte **Připojit**.

Pokud účet používá dvoufázové ověření, vytvořte na serveru heslo aplikace a zadejte je.

## Když certifikát není důvěryhodný

Mnoho zařízení NAS si certifikát vystavuje samo. GenOffice se pak zastaví před odesláním hesla a zobrazí otisk certifikátu. Porovnejte jej s otiskem na obrazovce NAS a **Důvěřovat certifikátu a připojit** stiskněte, jen když se shodují. Důvěryhodný je pak jen tento certifikát a jen pro tento server. Pokud se později změní, GenOffice se zastaví a zeptá se znovu.

## Otevírání a ukládání

- Na postranním panelu domovské obrazovky stiskněte **WebDAV**, otevřete složku a vyberte soubor.
- Ukládejte jako obvykle. Za chvíli se soubor nahraje na server.
- Pokud někdo soubor na serveru po otevření změnil, zvolíte, zda jej přepsat, uložit vedle kopii, nebo ponechat změnu jen v tomto počítači.
- Když se nahrání nepodaří, změny zůstanou v tomto počítači a GenOffice to zkusí znovu, i při příštím spuštění aplikace.

## Dobré vědět

- Adresa `http://` posílá heslo a soubory v čitelné podobě. Používejte ji jen v síti, které důvěřujete.
- AI nemůže server procházet. Vidí jen dokumenty, které otevřete nebo připojíte.
- Adresy FTP a SMB nelze zadat. Složka připojená v systému jako síťová jednotka se otevírá jako každá jiná.
- Mobilní aplikace tuto funkci zatím nemá.

Chcete-li se odpojit, stiskněte v **Nastavení ▸ Integrace** **Odebrat server**. Soubory na serveru se nesmažou.
