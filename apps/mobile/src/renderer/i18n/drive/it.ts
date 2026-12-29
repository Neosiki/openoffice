import type { zh } from './zh'

export const it = {
  driveTitle: 'Google Drive',
  drivePick: 'Scegli da Google Drive',
  driveSearch: 'Cerca nei file scelti',
  driveEmpty: 'Ancora nessun file. Fai clic su “Scegli da Google Drive” per sceglierne qualcuno.',
  driveNoMatches: 'Nessun file corrispondente.',
  driveLoadMore: 'Mostra altro',
  driveGoogle: 'Formato Google',
  driveReadOnly: 'Sola lettura',
  driveUnsupported: 'Questa app non può aprire questo tipo di file.',
  driveErrNotConnected: 'Google Drive è scollegato. Collegalo di nuovo nelle Impostazioni.',
  driveErrNotFound: 'File non trovato. È stato eliminato, oppure questo account non può vederlo.',
  driveErrForbidden: 'Questo account non può scaricare questo file.',
  driveErrTooLarge: 'Il file è troppo grande per essere aperto.',
  driveErrRateLimit: 'Google sta trattenendo le richieste per un momento. Riprova tra poco.',
  driveErrNetwork: 'Impossibile raggiungere Google Drive. Controlla la connessione a internet.',
  driveFailDenied: 'Il collegamento non è riuscito perché Google non lo ha consentito.',
  driveFailScope:
    'Il collegamento non è riuscito perché l’accesso a Drive non era selezionato. Collegati di nuovo e seleziona la voce Drive.',
  driveFailTraining: 'Prima seleziona la voce sull’addestramento dei modelli qui sopra.',
  driveConnect: 'Collega Google Drive',
  driveDisconnect: 'Scollega',
  driveExpired:
    'Google ha chiuso il collegamento: l’accesso è stato revocato o è scaduto. Collegati di nuovo.',
  driveAiAccess: 'Consenti all’IA di trovare e leggere i file in Drive',
  driveTrainingTitle: 'Prima di usare i file di Drive con l’IA',
  driveTrainingAck:
    'L’addestramento dei modelli è disattivato negli account IA che uso con i file di Drive',
  driveAskChanged: '“{name}” è stato modificato in Google Drive dopo che lo hai aperto.',
  driveAskReadOnly: 'Non puoi modificare “{name}” in Google Drive.',
  driveAskGone: '“{name}” non è più in Google Drive, oppure questo account non può vederlo.',
  driveOverwrite: 'Sovrascrivi in Drive',
  driveCopy: 'Salva una copia in Drive',
  driveCopySuffix: 'copia',
  driveSavedOffice:
    '“{name}” è un documento Google, quindi è stato lasciato com’era. Le modifiche sono state salvate in Google Drive come “{copyName}”.',
  driveSavedCopy: 'Le modifiche sono state salvate in Google Drive come “{copyName}”.',
  driveFreeAi:
    'I file di Drive non vengono dati a una connessione IA gratuita, che può usarli per l’addestramento. Scegli prima un’altra IA',
  driveSolarFree:
    'Finché il consenso all’uso dei dati di Solar Free è attivo, i file di Google Drive non gli vengono inviati. Disattiva il consenso in Impostazioni → IA, oppure scegli un’altra IA',
  driveOffHint: 'Collegalo per aprire e salvare i file che scegli',
  driveNote:
    'Qui compaiono solo i file scelti nella finestra di Google. Salvando, tornano in Drive.',
  driveSaveOffice: 'si salva come file di Office',
  driveWaiting: 'in attesa di caricamento',
  driveKeptHere: 'salvato solo su questo dispositivo',
  driveAdded: 'File aggiunti all’elenco: {count}',
  driveErrDisk: 'Impossibile salvare il file su questo dispositivo.',
  driveNoPlay:
    'Su questo dispositivo mancano i Google Play Services, quindi non è possibile collegarsi.',
  driveDesc:
    'Apri e modifica i file che scegli in Drive; salvando, tornano in Drive. L’app vede solo i file che scegli.',
  driveTrainingBody:
    'Google non consente di inviare file di Drive a un’IA che li usa per addestrare i propri modelli. Con un piano personale di ChatGPT, disattiva l’addestramento in Impostazioni → Controlli dei dati → “Migliora il modello per tutti”. L’IA usata con una chiave API non si addestra per impostazione predefinita. L’IA gratuita non riceve mai file di Drive.',
  driveAiAccessDesc:
    'Legge solo i file scelti qui, e ciò che legge va all’IA che usi. Non può modificarli né eliminarli.',
  driveConnection: 'Collegamento',
  driveDisconnectNote:
    'Scollega solo questo dispositivo; gli altri restano collegati. Per revocare del tutto l’accesso dell’app, eliminala dalle connessioni di terze parti del tuo Account Google.',
  driveCopies: 'Copie su questo dispositivo',
  driveCopiesHint: 'I documenti non ancora caricati restano',
  driveClear: 'Svuota',
  driveChangedTitle: 'Il file in Drive è cambiato',
  driveAskDetail: 'Le modifiche sono salvate su questo dispositivo. Cosa fare in Drive?',
  driveKeep: 'Tieni solo su questo dispositivo',
  driveUploadFailed:
    'Impossibile caricare “{name}” su Google Drive. Le modifiche sono salvate su questo dispositivo e l’app riproverà.',
  driveHelp1:
    'Vai in Impostazioni → Google Drive e tocca [Collega Google Drive]. Prima conferma la voce sull’addestramento dell’IA.',
  driveHelp2:
    'Nella scheda delle cartelle apri Google Drive e tocca [Scegli da Google Drive]: si apre la finestra di Google. L’app vede solo i file scelti lì, che poi restano nell’elenco.',
  driveHelp3:
    'Salvando cambia anche il file in Drive. Senza internet resta salvato su questo dispositivo e l’app lo carica più tardi. Se il file in Drive è cambiato dopo l’apertura, l’app chiede prima di sovrascriverlo.',
  driveHelp4:
    'I file di Documenti, Fogli e Presentazioni Google si aprono come file di Office. Salvando, l’originale resta com’è e in Drive viene creato un nuovo file di Office.',
} satisfies Record<keyof typeof zh, string>
