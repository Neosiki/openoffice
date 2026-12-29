import type { zh } from './zh'

export const fr = {
  driveTitle: 'Google Drive',
  drivePick: 'Choisir dans Google Drive',
  driveSearch: 'Rechercher dans les fichiers choisis',
  driveEmpty:
    'Aucun fichier pour l’instant. Cliquez sur « Choisir dans Google Drive » pour en sélectionner.',
  driveNoMatches: 'Aucun fichier correspondant.',
  driveLoadMore: 'Afficher plus',
  driveGoogle: 'Format Google',
  driveReadOnly: 'Lecture seule',
  driveUnsupported: 'Cette application ne peut pas ouvrir ce type de fichier.',
  driveErrNotConnected: 'Google Drive est déconnecté. Reconnectez-le dans les paramètres.',
  driveErrNotFound: 'Fichier introuvable. Il a été supprimé, ou ce compte ne peut pas le voir.',
  driveErrForbidden: 'Ce compte n’est pas autorisé à télécharger ce fichier.',
  driveErrTooLarge: 'Le fichier est trop volumineux pour être ouvert.',
  driveErrRateLimit: 'Google limite les requêtes pour un moment. Réessayez bientôt.',
  driveErrNetwork: 'Impossible de joindre Google Drive. Vérifiez votre connexion Internet.',
  driveFailDenied: 'La connexion n’a pas abouti car Google ne l’a pas autorisée.',
  driveFailScope:
    'La connexion n’a pas abouti car l’accès à Drive n’était pas coché. Reconnectez-vous et cochez l’élément Drive.',
  driveFailTraining: 'Cochez d’abord l’élément sur l’entraînement des modèles ci-dessus.',
  driveConnect: 'Connecter Google Drive',
  driveDisconnect: 'Déconnecter',
  driveExpired:
    'Google a mis fin à la connexion : l’accès a été retiré ou la connexion a expiré. Connectez-vous à nouveau.',
  driveAiAccess: 'Laisser l’IA trouver et lire des fichiers dans Drive',
  driveTrainingTitle: 'Avant d’utiliser des fichiers Drive avec l’IA',
  driveTrainingAck:
    'L’entraînement des modèles est désactivé dans les comptes d’IA que j’utilise avec des fichiers Drive',
  driveAskChanged: '« {name} » a été modifié dans Google Drive après son ouverture.',
  driveAskReadOnly: 'Vous ne pouvez pas modifier « {name} » dans Google Drive.',
  driveAskGone: "« {name} » n'est plus dans Google Drive, ou ce compte ne peut pas le voir.",
  driveOverwrite: 'Le remplacer dans Drive',
  driveCopy: 'Enregistrer une copie dans Drive',
  driveCopySuffix: 'copie',
  driveSavedOffice:
    '« {name} » est un document Google, il a donc été laissé tel quel. Vos modifications ont été enregistrées dans Google Drive sous « {copyName} ».',
  driveSavedCopy: 'Vos modifications ont été enregistrées dans Google Drive sous « {copyName} ».',
  driveFreeAi:
    'Les fichiers Drive ne sont pas transmis à une connexion d’IA gratuite, qui peut s’en servir pour l’entraînement. Choisissez d’abord une autre IA',
  driveSolarFree:
    'Tant que le consentement à l’utilisation des données de Solar Free est activé, les fichiers Google Drive ne lui sont pas envoyés. Désactivez ce consentement dans Paramètres → IA, ou choisissez une autre IA',
  driveOffHint: 'Connectez-le pour ouvrir et enregistrer les fichiers choisis',
  driveNote:
    'Seuls les fichiers choisis dans la fenêtre de Google apparaissent ici. L’enregistrement les remet dans Drive.',
  driveSaveOffice: 'enregistré en fichier Office',
  driveWaiting: 'en attente d’envoi',
  driveKeptHere: 'enregistré seulement sur cet appareil',
  driveAdded: 'Fichiers ajoutés à la liste : {count}',
  driveErrDisk: 'Impossible d’enregistrer le fichier sur cet appareil.',
  driveNoPlay: 'Cet appareil n’a pas les services Google Play : connexion impossible.',
  driveDesc:
    'Ouvrez et modifiez les fichiers choisis dans Drive ; l’enregistrement les remet dans Drive. L’application ne voit que les fichiers que vous choisissez.',
  driveTrainingBody:
    'Google n’autorise pas l’envoi de fichiers Drive à une IA qui s’en sert pour entraîner ses modèles. Avec une offre ChatGPT personnelle, désactivez l’entraînement dans Paramètres → Gestion des données → « Améliorer le modèle pour tous ». Une IA utilisée avec une clé API ne s’entraîne pas par défaut. Les IA gratuites ne reçoivent jamais de fichiers Drive.',
  driveAiAccessDesc:
    'Elle ne lit que les fichiers choisis ici, et ce qu’elle lit est envoyé à l’IA que vous utilisez. Elle ne peut ni les modifier ni les supprimer.',
  driveConnection: 'Connexion',
  driveDisconnectNote:
    'Seul cet appareil est déconnecté ; les autres restent connectés. Pour retirer tout accès à l’application, supprimez-la dans les connexions tierces de votre compte Google.',
  driveCopies: 'Copies sur cet appareil',
  driveCopiesHint: 'Les documents pas encore envoyés sont conservés',
  driveClear: 'Vider',
  driveChangedTitle: 'Le fichier dans Drive a changé',
  driveAskDetail: 'Vos modifications sont enregistrées sur cet appareil. Que faire dans Drive ?',
  driveKeep: 'Garder seulement sur cet appareil',
  driveUploadFailed:
    'Impossible d’envoyer « {name} » vers Google Drive. Vos modifications sont enregistrées sur cet appareil et l’application réessaiera.',
  driveHelp1:
    'Ouvrez Paramètres → Google Drive et appuyez sur [Connecter Google Drive]. Confirmez d’abord le point sur l’entraînement de l’IA.',
  driveHelp2:
    'Dans l’onglet des dossiers, ouvrez Google Drive et appuyez sur [Choisir dans Google Drive] : la fenêtre de Google s’ouvre. L’application ne voit que les fichiers choisis là, et ils restent ensuite dans la liste.',
  driveHelp3:
    'L’enregistrement modifie aussi le fichier dans Drive. Sans internet, il reste sur cet appareil et l’application l’envoie plus tard. Si le fichier a changé dans Drive depuis son ouverture, l’application demande avant de l’écraser.',
  driveHelp4:
    'Les fichiers Google Docs, Sheets et Slides s’ouvrent comme fichiers Office. L’enregistrement laisse l’original intact et crée un nouveau fichier Office dans Drive.',
} satisfies Record<keyof typeof zh, string>
