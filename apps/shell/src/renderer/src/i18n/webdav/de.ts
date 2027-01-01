import type { zh } from './zh'

export const de = {
  webdavNav: 'WebDAV',
  webdavDesc:
    'Verbinden Sie einen WebDAV-Server (z. B. Nextcloud oder Synology NAS), um dessen Dateien hier zu öffnen. Beim Speichern gehen die Änderungen zurück an den Server.',
  webdavNoServers: 'Noch keine Server verbunden.',
  webdavAdd: 'Server hinzufügen',
  webdavFieldName: 'Name',
  webdavFieldUrl: 'Serveradresse',
  webdavFieldUser: 'Benutzername',
  webdavFieldPassword: 'Passwort oder App-Passwort',
  webdavUserHint: 'Lassen Sie den Benutzernamen leer, wenn der Server keine Anmeldung verlangt.',
  webdavInsecureWarn:
    'Dies ist eine unverschlüsselte HTTP-Verbindung. Passwort und Dateien laufen lesbar durch das Netz.',
  webdavInsecureConfirm: 'Ich kenne das Risiko und möchte HTTP verwenden',
  webdavSave: 'Verbinden',
  webdavCancel: 'Abbrechen',
  webdavChecking: 'Verbindung wird geprüft …',
  webdavRemove: 'Server entfernen',
  webdavRemoveConfirm:
    'Die Verbindung zu diesem Server von diesem PC entfernen? Die Dateien auf dem Server werden nicht gelöscht.',
  webdavRemoveYes: 'Entfernen',
  webdavRemoveKept:
    '{count} Dateikopien bleiben auf diesem PC (noch nicht hochgeladene Änderungen oder noch geöffnet), in: {folder}. Sie werden nie wieder irgendwohin gesendet.',
  webdavNeedPassword:
    'Dieser PC konnte das Passwort nicht verschlüsselt speichern. Bitte erneut eingeben.',
  webdavPasswordRefused:
    'Der Server hat das gespeicherte Passwort abgelehnt. Geben Sie das neue ein.',
  webdavNotPersisted:
    'Dieser PC kann das Passwort nicht verschlüsselt speichern. Nach dem Schließen der App geben Sie es erneut ein.',
  webdavPrivacy:
    'Das Passwort bleibt auf diesem PC, vom System verschlüsselt. Dateien gehen nur beim Öffnen oder Speichern zwischen diesem PC und dem eingegebenen Server hin und her.',
  webdavEmptyTitle: 'Kein WebDAV-Server verbunden',
  webdavEmptyBody:
    'Fügen Sie unter Einstellungen → Integrationen einen Server hinzu und durchsuchen und öffnen Sie dann hier seine Dateien.',
  webdavOpenSettings: 'Einstellungen öffnen',
  webdavRoot: 'Stammordner',
  webdavFolderEmpty: 'Dieser Ordner ist leer.',
  webdavLoading: 'Wird geladen …',
  webdavRefresh: 'Aktualisieren',
  webdavUnsupported: 'Die App kann dieses Format nicht öffnen',
  webdavOpening: 'Wird geöffnet …',
  webdavServer: 'Server',
  webdavErrUrl:
    'Diese Adresse ist ungültig. Geben Sie die vollständige Adresse mit https:// oder http:// am Anfang ein.',
  webdavErrInsecure:
    'Setzen Sie das Bestätigungshäkchen, bevor Sie eine unverschlüsselte HTTP-Verbindung nutzen.',
  webdavErrAuth:
    'Der Server hat die Anmeldung abgelehnt. Prüfen Sie Benutzernamen und Passwort (viele Dienste verlangen ein App-Passwort).',
  webdavErrNotFound: 'Dieser Ordner oder diese Datei ist nicht auf dem Server.',
  webdavErrForbidden: 'Dieses Konto darf das nicht tun.',
  webdavErrNetwork: 'Der Server ist nicht erreichbar. Prüfen Sie Adresse und Netzwerk.',
  webdavErrCertificate:
    'Dieser PC vertraut dem Zertifikat des Servers nicht und hat keine Verbindung hergestellt. Wenn Ihr NAS sein Zertifikat selbst ausgestellt hat, verwenden Sie ein vertrauenswürdiges oder registrieren Sie es auf diesem PC.',
  webdavCertTitle:
    'Dieser PC vertraut dem Zertifikat dieses Servers nicht und hat sich noch nicht verbunden.',
  webdavCertNormal: 'Das ist bei einem NAS üblich, das sein Zertifikat selbst ausgestellt hat.',
  webdavCertBody:
    'Vergleichen Sie den Fingerabdruck unten mit dem auf der Oberfläche Ihres NAS und vertrauen Sie ihm nur, wenn beide übereinstimmen. Ihr Passwort wurde nicht gesendet.',
  webdavCertFingerprint: 'Fingerabdruck (SHA-256)',
  webdavCertIssuer: 'Ausgestellt von',
  webdavCertExpires: 'Gültig bis',
  webdavCertTrust: 'Zertifikat vertrauen und verbinden',
  webdavCertChanged:
    'Das Zertifikat des Servers ist nicht das, dem Sie zuvor vertraut haben. Wenn Sie es nicht geändert haben, fängt möglicherweise jemand die Verbindung ab: Vertrauen Sie ihm nicht.',
  webdavCertTrusted: 'Verbindung mit dem von Ihnen geprüften Zertifikat.',
  webdavErrCertificateOpen:
    'Dieser PC vertraut dem Zertifikat des Servers nicht und hat sich nicht verbunden. Prüfen Sie das Zertifikat unter Einstellungen → Integrationen.',
  webdavErrLimit: 'Sie können bis zu 10 Server verbinden.',
  webdavErrTooLarge: 'Die Datei ist zu groß zum Öffnen.',
  webdavErrRateLimit: 'Der Server bittet, es später erneut zu versuchen.',
  webdavErrLocked: 'Jemand anderes hat die Datei gesperrt.',
  webdavErrDisk: 'Die Datei konnte nicht auf diesem PC gespeichert werden.',
} satisfies Record<keyof typeof zh, string>
