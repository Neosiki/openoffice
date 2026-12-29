import type { zh } from './zh'

export const fr = {
  scanPaperLabel: 'Format de papier',
  scanPaperImageSize: 'Taille de l’image',
  scanQualityLabel: 'Qualité',
  scanQualityOriginal: 'Originale',
  scanQualityBalanced: 'Équilibrée',
  scanQualityCompact: 'Réduite',
  scanRecentNamesLabel: 'Noms récents',
  scanCopyAllText: 'Copier tout le texte',
  scanCopiedTextToast: 'Texte de toutes les pages copié.',
  scanAskAi: 'Demander à l’IA',
  scanDeleteAfterExportConfirm: 'Exportation terminée. Supprimer ce lot ?',
  scanDeleteAfterExportDelete: 'Supprimer',
  scanDeleteAfterExportKeep: 'Conserver',
  scanErrStorageFull: 'Espace de stockage insuffisant. Votre lot reste enregistré.',
  scanErrCopyFailed: 'Impossible de copier le texte.',
  scanMakeFile: 'Créer le fichier',
  scanSizeAbout: 'Environ {size}',
  scanResultKeep: 'Pas encore enregistré. Enregistrez ou partagez le fichier pour le conserver.',
  scanOcrModelLoading:
    'Téléchargement du modèle de reconnaissance de texte. Restez en ligne et réessayez dans un instant.',
} as const satisfies Record<keyof typeof zh, string>
