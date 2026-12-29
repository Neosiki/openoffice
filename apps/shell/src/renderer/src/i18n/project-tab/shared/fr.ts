import type { en } from './en'

export const fr = {
  title: 'Contenu commun',
  lead: 'Ce que plusieurs documents ont en commun. Modifiez-le ici, et l’application trouve les endroits à harmoniser.',
  pickTwo:
    'Choisissez au moins deux documents à garder cohérents : un contenu commun, comme une date ou un lieu, pourra être harmonisé partout en une fois.',
  pickDocuments: 'Choisir les documents',
  suggestions:
    '{count, plural, one {# valeur répétée} other {# valeurs répétées}} dans plusieurs documents.',
  showSuggestions: 'Voir',
  add: 'Ajouter un contenu commun',

  written:
    '{documents, plural, one {# document} other {# documents}}, {places, plural, one {# endroit} other {# endroits}}',
  writtenAria: 'Montrer où figure « {name} » : {written}',
  notWritten: 'Dans aucun document',
  counting: 'Comptage…',
  old: '{count, plural, one {# ancien contenu} other {# anciens contenus}}',
  showOld: 'Voir les endroits à harmoniser',
  check: '{count, plural, one {# à vérifier} other {# à vérifier}}',
  shortForm: 'En abrégé : {short}',
  edit: 'Modifier',

  nowhere:
    'Aucun document ne contient encore cette valeur. Qu’est-ce qui y est écrit pour l’instant ?',
  nowhereAria: 'Ce que disent les documents pour l’instant : {name}',
  setWas: 'Rechercher',
  stillNowhere: 'Cette valeur ne figure pas non plus dans les documents.',
  heldBack:
    'Non envoyé à l’IA : la valeur figure dans un document qui a des parties masquées ({document}).',
  notSent: 'Non envoyé à l’IA.',
  sameAs: 'Un élément a déjà la même valeur ({names}).',

  linkOk: 'Vient de « {label} » dans {file}',
  linkChanged: 'Maintenant {to} dans {file}',
  linkDiffers: 'Différent de « {label} » dans {file}',
  linkLost: 'La cellule liée est introuvable dans {file}.',
  linkEmpty: 'La cellule liée dans {file} est vide.',
  linkNotANumber:
    'Le contenu de la cellule liée dans {file} ne peut pas être lu comme cette valeur.',
  linkMissing: '{file} est introuvable.',
  acceptLinked: 'Modifier',
  unlink: 'Supprimer le lien',

  kind: 'Type',
  kindDate: 'Date',
  kindTime: 'Heure',
  kindAmount: 'Montant',
  kindText: 'Texte',
  name: 'Nom',
  value: 'Valeur',
  currency: 'Monnaie',
  short: 'Forme abrégée',
  shortHint: 'Facultatif. Le nom court employé dans les documents.',
  sendToAi: 'Joindre aux demandes faites à l’IA',
  save: 'Modifier',
  saveNew: 'Ajouter',
  cancel: 'Annuler',
  remove: 'Retirer de la liste',
  removeAsk: 'Retirer cet élément de la liste ? Les documents restent tels quels.',
  removeYes: 'Retirer',
  removeNo: 'Garder',

  invalidDate: 'Choisissez une date.',
  invalidTime: 'Choisissez une heure.',
  invalidAmount: 'Saisissez un nombre entier supérieur à 0, par exemple 1,250,000.',
  invalidText: 'Saisissez une seule ligne de 200 caractères au plus.',
  invalidName: 'Saisissez un nom de 40 caractères au plus, sur une ligne.',
  invalidShort: 'Saisissez une forme abrégée de 2 à 60 caractères.',
  invalidCurrency: 'Choisissez une monnaie.',
} satisfies Record<keyof typeof en, string>
