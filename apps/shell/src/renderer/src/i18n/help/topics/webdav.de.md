# NAS und WebDAV-Server

Verbinden Sie ein NAS oder einen WebDAV-Server wie Nextcloud, um dessen Dokumente in GenOffice zu öffnen. Beim Speichern geht das Dokument zurück auf den Server.

## Verbinden

1. Schalten Sie WebDAV auf dem Server ein und notieren Sie die Adresse.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: Installieren Sie das Paket **WebDAV Server** auf dem NAS und verwenden Sie `https://nas.example.com:5006/documents`
2. Öffnen Sie **Einstellungen ▸ Integrationen** und klicken Sie unter WebDAV auf **Server hinzufügen**.
3. Geben Sie Adresse, Benutzernamen und Passwort ein und klicken Sie auf **Verbinden**.

Wenn Ihr Konto die Zwei-Faktor-Anmeldung nutzt, erstellen Sie auf dem Server ein App-Passwort und geben Sie dieses ein.

## Wenn dem Zertifikat nicht vertraut wird

Viele NAS stellen ihr Zertifikat selbst aus. GenOffice hält dann an, bevor es Ihr Passwort sendet, und zeigt den Fingerabdruck des Zertifikats. Vergleichen Sie ihn mit dem auf der Oberfläche Ihres NAS und klicken Sie nur bei Übereinstimmung auf **Zertifikat vertrauen und verbinden**. Vertraut wird dann nur diesem Zertifikat und nur für diesen Server. Ändert es sich später, hält GenOffice an und fragt erneut.

## Öffnen und speichern

- Klicken Sie in der Seitenleiste der Startseite auf **WebDAV**, öffnen Sie den Ordner und wählen Sie eine Datei.
- Speichern Sie wie gewohnt. Kurz darauf wird die Datei auf den Server hochgeladen.
- Hat jemand die Datei nach dem Öffnen auf dem Server geändert, werden Sie gefragt, ob Sie sie überschreiben, daneben eine Kopie speichern oder die Änderung nur auf diesem PC behalten möchten.
- Schlägt ein Upload fehl, bleiben Ihre Änderungen auf diesem PC und GenOffice versucht es erneut, auch beim nächsten Start der App.

## Gut zu wissen

- Eine `http://`-Adresse sendet Passwort und Dateien lesbar. Verwenden Sie sie nur in einem vertrauenswürdigen Netzwerk.
- Die KI kann den Server nicht durchsuchen. Sie sieht nur Dokumente, die Sie öffnen oder anhängen.
- FTP- und SMB-Adressen lassen sich nicht eingeben. Ein im System als Netzlaufwerk verbundener Ordner öffnet sich wie jeder andere.
- Die mobile App hat diese Funktion noch nicht.

Zum Trennen klicken Sie in **Einstellungen ▸ Integrationen** auf **Server entfernen**. Die Dateien auf dem Server werden nicht gelöscht.
