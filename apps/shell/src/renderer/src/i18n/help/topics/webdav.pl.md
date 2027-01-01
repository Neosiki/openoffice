# NAS i serwery WebDAV

Połącz NAS lub serwer obsługujący WebDAV, na przykład Nextcloud, aby otwierać jego dokumenty w GenOffice. Po zapisaniu dokument wraca na serwer.

## Łączenie

1. Włącz WebDAV na serwerze i sprawdź jego adres.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: zainstaluj na NAS pakiet **WebDAV Server**, a następnie użyj `https://nas.example.com:5006/documents`
2. Otwórz **Ustawienia ▸ Integracje** i naciśnij **Dodaj serwer** w sekcji WebDAV.
3. Wpisz adres, nazwę użytkownika i hasło, a potem naciśnij **Połącz**.

Jeśli konto używa weryfikacji dwuetapowej, utwórz na serwerze hasło aplikacji i wpisz je.

## Gdy certyfikat nie jest zaufany

Wiele urządzeń NAS samo wystawia certyfikat. GenOffice zatrzymuje się wtedy przed wysłaniem hasła i pokazuje odcisk certyfikatu. Porównaj go z tym na ekranie NAS i naciśnij **Zaufaj certyfikatowi i połącz** tylko wtedy, gdy są takie same. Od tej chwili zaufany jest tylko ten certyfikat i tylko dla tego serwera. Jeśli później się zmieni, GenOffice zatrzyma się i zapyta ponownie.

## Otwieranie i zapisywanie

- Naciśnij **WebDAV** na pasku bocznym strony głównej, wejdź do folderu i wybierz plik.
- Zapisuj jak zwykle. Po chwili plik zostanie przesłany na serwer.
- Jeśli ktoś zmienił plik na serwerze po jego otwarciu, wybierzesz, czy go zastąpić, zapisać obok kopię, czy zachować zmiany tylko na tym komputerze.
- Jeśli przesyłanie się nie powiedzie, zmiany pozostają na tym komputerze, a GenOffice próbuje ponownie, także przy następnym uruchomieniu aplikacji.

## Warto wiedzieć

- Adres `http://` przesyła hasło i pliki w czytelnej postaci. Używaj go tylko w sieci, której ufasz.
- AI nie może przeglądać serwera. Widzi tylko dokumenty, które otworzysz lub załączysz.
- Nie można wpisać adresów FTP ani SMB. Folder podłączony w systemie jako dysk sieciowy otwiera się jak każdy inny.
- Aplikacja mobilna nie ma jeszcze tej funkcji.

Aby się rozłączyć, naciśnij **Usuń serwer** w **Ustawienia ▸ Integracje**. Pliki na serwerze nie są usuwane.
