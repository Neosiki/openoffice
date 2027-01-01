# NAS e server WebDAV

Collega un NAS o un server compatibile con WebDAV, come Nextcloud, per aprire i suoi documenti in GenOffice. Quando salvi, il documento torna sul server.

## Collegare

1. Attiva WebDAV sul server e trova il suo indirizzo.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: installa il pacchetto **WebDAV Server** sul NAS, poi usa `https://nas.example.com:5006/documents`
2. Apri **Impostazioni ▸ Integrazioni** e premi **Aggiungi un server** sotto WebDAV.
3. Inserisci indirizzo, nome utente e password, poi premi **Collega**.

Se il tuo account usa la verifica in due passaggi, crea sul server una password per le app e inserisci quella.

## Quando il certificato non è attendibile

Molti NAS firmano da sé il proprio certificato. In questo caso GenOffice si ferma prima di inviare la password e mostra l’impronta del certificato. Confrontala con quella mostrata dal NAS e premi **Considera attendibile e connetti** solo se coincidono. Da quel momento è attendibile solo quel certificato e solo per quel server. Se in seguito cambia, GenOffice si ferma e chiede di nuovo.

## Aprire e salvare

- Premi **WebDAV** nella barra laterale della schermata iniziale, entra nella cartella e scegli un file.
- Salva come al solito. Poco dopo il file viene caricato sul server.
- Se qualcuno ha modificato il file sul server dopo che lo hai aperto, scegli se sovrascriverlo, salvare una copia accanto o tenere la modifica solo su questo PC.
- Se un caricamento non riesce, le modifiche restano su questo PC e GenOffice riprova, anche al prossimo avvio dell’app.

## Da sapere

- Un indirizzo `http://` invia password e file in forma leggibile. Usalo solo su una rete di cui ti fidi.
- L’IA non può esplorare il server. Vede solo i documenti che apri o alleghi.
- Non si possono inserire indirizzi FTP e SMB. Una cartella collegata nel sistema come unità di rete si apre come qualsiasi altra.
- L’app per dispositivi mobili non ha ancora questa funzione.

Per scollegare, premi **Rimuovi server** in **Impostazioni ▸ Integrazioni**. I file sul server non vengono eliminati.
