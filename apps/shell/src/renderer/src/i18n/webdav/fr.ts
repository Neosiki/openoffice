import type { zh } from './zh'

export const fr = {
  webdavNav: 'WebDAV',
  webdavDesc:
    'Connectez un serveur WebDAV (Nextcloud, NAS Synology…) pour ouvrir ses fichiers ici. Enregistrer renvoie les modifications au serveur.',
  webdavNoServers: 'Aucun serveur connecté pour le moment.',
  webdavAdd: 'Ajouter un serveur',
  webdavFieldName: 'Nom',
  webdavFieldUrl: 'Adresse du serveur',
  webdavFieldUser: "Nom d'utilisateur",
  webdavFieldPassword: "Mot de passe ou mot de passe d'application",
  webdavUserHint: "Laissez le nom d'utilisateur vide si le serveur n'exige pas de connexion.",
  webdavInsecureWarn:
    'Connexion HTTP non chiffrée. Le mot de passe et les fichiers circulent en clair sur le réseau.',
  webdavInsecureConfirm: 'Je comprends le risque et je veux utiliser HTTP',
  webdavSave: 'Connecter',
  webdavCancel: 'Annuler',
  webdavChecking: 'Vérification de la connexion…',
  webdavRemove: 'Supprimer le serveur',
  webdavRemoveConfirm:
    'Supprimer la connexion à ce serveur de ce PC ? Les fichiers du serveur ne sont pas supprimés.',
  webdavRemoveYes: 'Supprimer',
  webdavRemoveKept:
    '{count} copie(s) de fichier restent sur ce PC (modifications non envoyées ou fichiers encore ouverts), dans : {folder}. Elles ne seront plus jamais envoyées.',
  webdavNeedPassword:
    "Ce PC n'a pas pu conserver le mot de passe chiffré. Saisissez-le de nouveau.",
  webdavPasswordRefused: 'Le serveur a refusé le mot de passe enregistré. Saisissez le nouveau.',
  webdavNotPersisted:
    "Ce PC ne peut pas conserver le mot de passe chiffré : vous le saisirez de nouveau après la fermeture de l'application.",
  webdavPrivacy:
    "Le mot de passe reste sur ce PC, chiffré par le système. Les fichiers ne circulent qu'entre ce PC et le serveur saisi, quand vous les ouvrez ou les enregistrez.",
  webdavEmptyTitle: 'Aucun serveur WebDAV connecté',
  webdavEmptyBody:
    'Ajoutez un serveur dans Paramètres → Intégrations, puis parcourez et ouvrez ses fichiers ici.',
  webdavOpenSettings: 'Ouvrir les paramètres',
  webdavRoot: 'Racine',
  webdavFolderEmpty: 'Ce dossier est vide.',
  webdavLoading: 'Chargement…',
  webdavRefresh: 'Actualiser',
  webdavUnsupported: "L'application ne peut pas ouvrir ce format",
  webdavOpening: 'Ouverture…',
  webdavServer: 'Serveur',
  webdavErrUrl:
    "Adresse invalide. Saisissez l'adresse complète commençant par https:// ou http://.",
  webdavErrInsecure: 'Cochez la confirmation avant d’utiliser une connexion HTTP non chiffrée.',
  webdavErrAuth:
    "Le serveur a refusé la connexion. Vérifiez le nom d'utilisateur et le mot de passe (beaucoup de services exigent un mot de passe d'application).",
  webdavErrNotFound: "Ce dossier ou ce fichier n'est pas sur le serveur.",
  webdavErrForbidden: "Ce compte n'est pas autorisé à faire cela.",
  webdavErrNetwork: "Impossible de joindre le serveur. Vérifiez l'adresse et votre réseau.",
  webdavErrCertificate:
    'Ce PC ne fait pas confiance au certificat du serveur et ne s’est pas connecté. Si votre NAS a signé lui-même son certificat, utilisez un certificat reconnu ou enregistrez-le sur ce PC.',
  webdavCertTitle:
    'Ce PC ne fait pas confiance au certificat de ce serveur et ne s’est pas encore connecté.',
  webdavCertNormal: 'C’est courant pour un NAS qui a signé lui-même son certificat.',
  webdavCertBody:
    'Comparez l’empreinte ci-dessous avec celle affichée par votre NAS et ne faites confiance que si elles sont identiques. Votre mot de passe n’a pas été envoyé.',
  webdavCertFingerprint: 'Empreinte (SHA-256)',
  webdavCertIssuer: 'Émis par',
  webdavCertExpires: 'Expire le',
  webdavCertTrust: 'Faire confiance et se connecter',
  webdavCertChanged:
    'Le certificat du serveur n’est pas celui que vous aviez approuvé. Si vous ne l’avez pas changé, quelqu’un intercepte peut-être la connexion : ne l’approuvez pas.',
  webdavCertTrusted: 'Connexion avec le certificat que vous avez vérifié.',
  webdavErrCertificateOpen:
    'Ce PC ne fait pas confiance au certificat du serveur et ne s’est pas connecté. Vérifiez le certificat dans Paramètres → Intégrations.',
  webdavErrLimit: "Vous pouvez connecter jusqu'à 10 serveurs.",
  webdavErrTooLarge: 'Le fichier est trop volumineux pour être ouvert.',
  webdavErrRateLimit: 'Le serveur demande de réessayer plus tard.',
  webdavErrLocked: "Quelqu'un d'autre a verrouillé le fichier.",
  webdavErrDisk: "Le fichier n'a pas pu être enregistré sur ce PC.",
} satisfies Record<keyof typeof zh, string>
