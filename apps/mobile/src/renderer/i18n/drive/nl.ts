import type { zh } from './zh'

export const nl = {
  driveTitle: 'Google Drive',
  drivePick: 'Kiezen uit Google Drive',
  driveSearch: 'Zoeken in gekozen bestanden',
  driveEmpty: 'Nog geen bestanden. Klik op “Kiezen uit Google Drive” om er een paar te kiezen.',
  driveNoMatches: 'Geen overeenkomende bestanden.',
  driveLoadMore: 'Meer tonen',
  driveGoogle: 'Google-indeling',
  driveReadOnly: 'Alleen bekijken',
  driveUnsupported: 'Deze app kan dit soort bestand niet openen.',
  driveErrNotConnected: 'Google Drive is ontkoppeld. Koppel het opnieuw in Instellingen.',
  driveErrNotFound: 'Bestand niet gevonden. Het is verwijderd, of dit account kan het niet zien.',
  driveErrForbidden: 'Dit account mag dit bestand niet downloaden.',
  driveErrTooLarge: 'Het bestand is te groot om te openen.',
  driveErrRateLimit: 'Google houdt verzoeken even tegen. Probeer het zo opnieuw.',
  driveErrNetwork: 'Google Drive is niet bereikbaar. Controleer je internetverbinding.',
  driveFailDenied: 'Koppelen is mislukt omdat Google het niet toestond.',
  driveFailScope:
    'Koppelen is mislukt omdat toegang tot Drive niet was aangevinkt. Koppel opnieuw en vink het Drive-item aan.',
  driveFailTraining: 'Vink eerst hierboven het item over modeltraining aan.',
  driveConnect: 'Google Drive koppelen',
  driveDisconnect: 'Ontkoppelen',
  driveExpired:
    'Google heeft de koppeling beëindigd: de toegang is ingetrokken of de aanmelding is verlopen. Koppel opnieuw.',
  driveAiAccess: 'De AI bestanden in Drive laten zoeken en lezen',
  driveTrainingTitle: 'Voordat je Drive-bestanden met AI gebruikt',
  driveTrainingAck: 'Modeltraining staat uit in de AI-accounts die ik met Drive-bestanden gebruik',
  driveAskChanged: '“{name}” is in Google Drive gewijzigd nadat je het opende.',
  driveAskReadOnly: 'Je mag “{name}” in Google Drive niet bewerken.',
  driveAskGone: '“{name}” staat niet meer in Google Drive, of dit account kan het niet zien.',
  driveOverwrite: 'In Drive overschrijven',
  driveCopy: 'Kopie in Drive opslaan',
  driveCopySuffix: 'kopie',
  driveSavedOffice:
    '“{name}” is een Google-document en is daarom ongewijzigd gelaten. Je wijzigingen zijn in Google Drive opgeslagen als “{copyName}”.',
  driveSavedCopy: 'Je wijzigingen zijn in Google Drive opgeslagen als “{copyName}”.',
  driveFreeAi:
    'Drive-bestanden gaan niet naar een gratis AI-verbinding, die erop kan trainen. Kies eerst een andere AI',
  driveSolarFree:
    'Zolang de toestemming voor gegevensgebruik van Solar Free aanstaat, worden Google Drive-bestanden er niet naartoe gestuurd. Zet de toestemming uit in Instellingen → AI, of kies een andere AI',
  driveOffHint: 'Maak verbinding om gekozen bestanden te openen en op te slaan',
  driveNote:
    'Hier staan alleen de bestanden die je in het venster van Google hebt gekozen. Bij het opslaan gaan ze terug naar Drive.',
  driveSaveOffice: 'wordt als Office-bestand opgeslagen',
  driveWaiting: 'wacht op uploaden',
  driveKeptHere: 'alleen op dit apparaat opgeslagen',
  driveAdded: 'Aan de lijst toegevoegde bestanden: {count}',
  driveErrDisk: 'Het bestand kon niet op dit apparaat worden opgeslagen.',
  driveNoPlay: 'Dit apparaat heeft geen Google Play-services en kan daarom geen verbinding maken.',
  driveDesc:
    'Open en bewerk de bestanden die je in Drive kiest; bij het opslaan gaan ze terug naar Drive. De app ziet alleen de bestanden die je kiest.',
  driveTrainingBody:
    'Google staat niet toe dat Drive-bestanden naar een AI gaan die er zijn modellen mee traint. Zet training bij een persoonlijk ChatGPT-abonnement uit onder Instellingen → Gegevensbeheer → ‘Het model voor iedereen verbeteren’. AI met een API-sleutel traint standaard niet. Gratis AI krijgt nooit Drive-bestanden.',
  driveAiAccessDesc:
    'De AI leest alleen de bestanden die je hier hebt gekozen; wat ze leest gaat naar de AI die je gebruikt. Wijzigen of verwijderen kan niet.',
  driveConnection: 'Verbinding',
  driveDisconnectNote:
    'Alleen dit apparaat wordt losgekoppeld; andere apparaten blijven verbonden. Wil je de toegang van de app helemaal intrekken, verwijder haar dan bij de verbindingen van derden in je Google-account.',
  driveCopies: 'Kopieën op dit apparaat',
  driveCopiesHint: 'Documenten die nog niet zijn geüpload, blijven bewaard',
  driveClear: 'Wissen',
  driveChangedTitle: 'Het bestand in Drive is gewijzigd',
  driveAskDetail: 'Je wijzigingen zijn op dit apparaat opgeslagen. Wat moet er in Drive gebeuren?',
  driveKeep: 'Alleen op dit apparaat bewaren',
  driveUploadFailed:
    '‘{name}’ kon niet naar Google Drive worden geüpload. Je wijzigingen zijn op dit apparaat opgeslagen en de app probeert het opnieuw.',
  driveHelp1:
    'Ga naar Instellingen → Google Drive en tik op [Google Drive koppelen]. Bevestig eerst het punt over AI-training.',
  driveHelp2:
    'Open op het tabblad met mappen Google Drive en tik op [Kiezen uit Google Drive]: het venster van Google gaat open. De app ziet alleen de bestanden die je daar kiest, en die blijven daarna in de lijst.',
  driveHelp3:
    'Bij het opslaan verandert ook het bestand in Drive. Zonder internet blijft het op dit apparaat staan en uploadt de app het later. Is het bestand in Drive na het openen gewijzigd, dan vraagt de app het voordat ze overschrijft.',
  driveHelp4:
    'Bestanden van Google Documenten, Spreadsheets en Presentaties openen als Office-bestand. Bij het opslaan blijft het origineel zoals het is en komt er een nieuw Office-bestand in Drive.',
} satisfies Record<keyof typeof zh, string>
