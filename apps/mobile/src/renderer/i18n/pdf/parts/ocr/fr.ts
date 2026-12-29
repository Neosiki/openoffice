import type { zh } from './zh'

export const fr = {
  pdfOcrOffer: 'Certaines pages sont numérisées',
  pdfOcrStart: 'Reconnaître le texte',
  pdfOcrPreparing: 'Recherche des pages à lire…',
  pdfOcrReading: 'Lecture du texte… (page {page} sur {total})',
  pdfOcrStop: 'Arrêter',
  pdfOcrStopped: 'Arrêté après {done} pages lues sur {total}',
  pdfOcrResume: 'Continuer',
  pdfOcrRetry: 'Réessayer',
  pdfOcrProtected:
    'Le texte des pages numérisées n’est pas reconnu dans un document protégé par mot de passe. Cela fonctionne dans une copie déverrouillée avec « {tool} » des outils PDF.',
  pdfOcrClose: 'Fermer l’avis',
  pdfOcrMenu: 'Reconnaître le texte des pages numérisées',
  pdfOcrDone: 'Tout le texte a été lu. Vous pouvez maintenant le rechercher et le copier.',
  pdfOcrDoneFailed: 'Le texte a été lu, mais certaines pages n’ont pas pu l’être : {pages}',
  pdfOcrNoText: 'Aucun texte trouvé sur les pages numérisées.',
  pdfOcrAllText: 'Il n’y a plus de page à reconnaître.',
  pdfOcrNotSaved:
    'Le document est enregistré, mais le texte reconnu n’a pas pu être ajouté au fichier.',
  pdfOcrGettingModel: 'Préparation du modèle de reconnaissance de texte (une seule fois)…',
} as const satisfies Record<keyof typeof zh, string>
