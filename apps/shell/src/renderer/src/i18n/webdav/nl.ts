import type { zh } from './zh'

export const nl = {
  webdavNav: 'WebDAV',
  webdavDesc:
    'Koppel een WebDAV-server (zoals Nextcloud of een Synology NAS) om de bestanden hier te openen. Bij opslaan gaan de wijzigingen terug naar de server.',
  webdavNoServers: 'Nog geen servers gekoppeld.',
  webdavAdd: 'Server toevoegen',
  webdavFieldName: 'Naam',
  webdavFieldUrl: 'Serveradres',
  webdavFieldUser: 'Gebruikersnaam',
  webdavFieldPassword: 'Wachtwoord of app-wachtwoord',
  webdavUserHint: 'Laat de gebruikersnaam leeg als de server geen aanmelding vraagt.',
  webdavInsecureWarn:
    'Dit is een onversleutelde HTTP-verbinding. Het wachtwoord en de bestanden gaan leesbaar over het netwerk.',
  webdavInsecureConfirm: 'Ik begrijp het risico en wil HTTP gebruiken',
  webdavSave: 'Verbinden',
  webdavCancel: 'Annuleren',
  webdavChecking: 'Verbinding controleren…',
  webdavRemove: 'Server verwijderen',
  webdavRemoveConfirm:
    'De koppeling met deze server van deze pc verwijderen? De bestanden op de server worden niet verwijderd.',
  webdavRemoveYes: 'Verwijderen',
  webdavRemoveKept:
    '{count} bestandskopieën blijven op deze pc (wijzigingen die nog niet zijn geüpload, of nog geopend) in: {folder}. Ze worden nergens meer naartoe gestuurd.',
  webdavNeedPassword: 'Deze pc kon het wachtwoord niet versleuteld bewaren. Voer het opnieuw in.',
  webdavPasswordRefused: 'De server weigerde het bewaarde wachtwoord. Voer het nieuwe in.',
  webdavNotPersisted:
    'Deze pc kan het wachtwoord niet versleuteld bewaren, dus u voert het opnieuw in nadat de app is gesloten.',
  webdavPrivacy:
    'Het wachtwoord blijft op deze pc, versleuteld door het systeem. Bestanden gaan alleen tussen deze pc en de opgegeven server wanneer u ze opent of opslaat.',
  webdavEmptyTitle: 'Geen WebDAV-server gekoppeld',
  webdavEmptyBody:
    'Voeg een server toe via Instellingen → Integraties en blader en open de bestanden daarna hier.',
  webdavOpenSettings: 'Instellingen openen',
  webdavRoot: 'Hoofdmap',
  webdavFolderEmpty: 'Deze map is leeg.',
  webdavLoading: 'Laden…',
  webdavRefresh: 'Vernieuwen',
  webdavUnsupported: 'De app kan dit formaat niet openen',
  webdavOpening: 'Openen…',
  webdavServer: 'Server',
  webdavErrUrl:
    'Dit adres is ongeldig. Voer het volledige adres in dat begint met https:// of http://.',
  webdavErrInsecure:
    'Vink de bevestiging aan voordat u een onversleutelde HTTP-verbinding gebruikt.',
  webdavErrAuth:
    'De server weigerde de aanmelding. Controleer de gebruikersnaam en het wachtwoord (veel diensten vragen een app-wachtwoord).',
  webdavErrNotFound: 'Die map of dat bestand staat niet op de server.',
  webdavErrForbidden: 'Dit account mag dat niet doen.',
  webdavErrNetwork: 'De server is niet bereikbaar. Controleer het adres en uw netwerk.',
  webdavErrCertificate:
    'Deze pc vertrouwt het certificaat van de server niet en heeft geen verbinding gemaakt. Als uw NAS het certificaat zelf heeft gemaakt, gebruik dan een vertrouwd certificaat of registreer het op deze pc.',
  webdavCertTitle:
    'Deze pc vertrouwt het certificaat van deze server niet en heeft nog geen verbinding gemaakt.',
  webdavCertNormal: 'Dat is normaal bij een NAS die zijn eigen certificaat heeft gemaakt.',
  webdavCertBody:
    'Vergelijk de vingerafdruk hieronder met die op het scherm van uw NAS en vertrouw hem alleen als ze gelijk zijn. Uw wachtwoord is niet verzonden.',
  webdavCertFingerprint: 'Vingerafdruk (SHA-256)',
  webdavCertIssuer: 'Uitgegeven door',
  webdavCertExpires: 'Verloopt op',
  webdavCertTrust: 'Dit certificaat vertrouwen en verbinden',
  webdavCertChanged:
    'Het certificaat van de server is niet het certificaat dat u eerder vertrouwde. Als u het niet hebt gewijzigd, onderschept iemand mogelijk de verbinding: vertrouw het niet.',
  webdavCertTrusted: 'Verbindt met het certificaat dat u hebt gecontroleerd.',
  webdavErrCertificateOpen:
    'Deze pc vertrouwt het certificaat van de server niet en heeft geen verbinding gemaakt. Controleer het certificaat via Instellingen → Integraties.',
  webdavErrLimit: 'U kunt maximaal 10 servers koppelen.',
  webdavErrTooLarge: 'Het bestand is te groot om te openen.',
  webdavErrRateLimit: 'De server vraagt het later opnieuw te proberen.',
  webdavErrLocked: 'Iemand anders heeft het bestand vergrendeld.',
  webdavErrDisk: 'Het bestand kon niet op deze pc worden opgeslagen.',
} satisfies Record<keyof typeof zh, string>
