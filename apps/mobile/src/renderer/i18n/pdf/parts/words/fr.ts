import type { zh } from './zh'

export const fr = {
  pdfWordsTurn: 'Convertir en texte',
  pdfWordsToText: 'En texte',
  pdfWordsCorrect: 'Vous pouvez corriger ici les lettres erronées.',
  pdfWordsNothing: 'L’écriture n’a pas pu être lue. Vous pouvez saisir le texte.',
  pdfWordsBox: 'Convertir en zone de texte',
  pdfWordsCopy: 'Copier seulement le texte',
  pdfWordsCopied: 'Texte copié',
  pdfWordsCopyFailed: 'Le texte n’a pas pu être copié',
  pdfWordsReading: 'Lecture de l’écriture manuscrite',
  pdfWordsReadFailed: 'L’écriture manuscrite n’a pas pu être lue. Réessayez.',
  pdfWordsTitle: 'Reconnaissance de l’écriture',
  pdfWordsAbout:
    'Pour convertir l’écriture manuscrite en texte ou la rechercher, il faut télécharger une fois les données de reconnaissance (environ 20 Mo). Ensuite, tout fonctionne sans internet.',
  pdfWordsStays:
    'Ce que vous écrivez est lu uniquement sur cet appareil et n’est pas envoyé ailleurs.',
  pdfWordsMlKit:
    'Sur Android, Google ML Kit envoie à Google des données d’utilisation comme les informations sur l’appareil, la version de l’application et les codes d’erreur.',
  pdfWordsWifi: 'Télécharger uniquement en Wi‑Fi',
  pdfWordsGet: 'Télécharger',
  pdfWordsGetting: 'Téléchargement des données de reconnaissance',
  pdfWordsGettingOn: 'Le téléchargement continue si vous fermez cette fenêtre.',
  pdfWordsReady: 'Les données de reconnaissance de l’écriture sont téléchargées',
  pdfWordsOffline: 'Pas de connexion internet. Connectez-vous, puis relancez le téléchargement.',
  pdfWordsNoWifi:
    'Pas de Wi‑Fi. Connectez-vous au Wi‑Fi ou désactivez l’option ci-dessus, puis relancez le téléchargement.',
  pdfWordsNoSpace:
    'Espace de stockage insuffisant. Libérez de la place, puis relancez le téléchargement.',
  pdfWordsNotHere: 'Cet appareil ne peut pas lire l’écriture manuscrite.',
  pdfWordsFailed:
    'Les données de reconnaissance n’ont pas pu être téléchargées. Réessayez dans un instant.',
  pdfWordsFind: 'Rechercher aussi dans l’écriture',
  pdfWordsFindClose: 'Ne plus proposer la recherche dans l’écriture',
  pdfWordsHit: 'Écriture',
} as const satisfies Record<keyof typeof zh, string>
