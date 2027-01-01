# NAS en WebDAV-servers

Koppel een NAS of een server met WebDAV, zoals Nextcloud, om de documenten in GenOffice te openen. Als u opslaat, gaat het document terug naar de server.

## Koppelen

1. Zet WebDAV aan op de server en zoek het adres op.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: installeer het pakket **WebDAV Server** op de NAS en gebruik `https://nas.example.com:5006/documents`
2. Open **Instellingen ▸ Integraties** en klik onder WebDAV op **Server toevoegen**.
3. Voer het adres, uw gebruikersnaam en wachtwoord in en klik op **Verbinden**.

Gebruikt uw account verificatie in twee stappen, maak dan op de server een app-wachtwoord en voer dat in.

## Als het certificaat niet wordt vertrouwd

Veel NAS-apparaten maken hun eigen certificaat. GenOffice stopt dan voordat het uw wachtwoord verzendt en toont de vingerafdruk van het certificaat. Vergelijk die met de vingerafdruk op het scherm van uw NAS en klik alleen op **Dit certificaat vertrouwen en verbinden** als ze gelijk zijn. Alleen dat certificaat wordt dan vertrouwd, en alleen voor die server. Verandert het later, dan stopt GenOffice en vraagt het opnieuw.

## Openen en opslaan

- Klik op **WebDAV** in de zijbalk van het startscherm, ga naar de map en kies een bestand.
- Sla op zoals gewoonlijk. Even later wordt het bestand naar de server geüpload.
- Heeft iemand het bestand op de server gewijzigd nadat u het opende, dan kiest u of u het overschrijft, er een kopie naast opslaat of de wijziging alleen op deze pc houdt.
- Mislukt een upload, dan blijven uw wijzigingen op deze pc en probeert GenOffice het opnieuw, ook bij de volgende start van de app.

## Goed om te weten

- Een `http://`-adres verzendt het wachtwoord en de bestanden leesbaar. Gebruik het alleen op een netwerk dat u vertrouwt.
- De AI kan niet door de server bladeren. Die ziet alleen documenten die u opent of bijvoegt.
- FTP- en SMB-adressen kunt u niet invoeren. Een map die in uw systeem als netwerkschijf is gekoppeld, opent als elke andere map.
- De mobiele app heeft deze functie nog niet.

Klik in **Instellingen ▸ Integraties** op **Server verwijderen** om te ontkoppelen. De bestanden op de server worden niet verwijderd.
