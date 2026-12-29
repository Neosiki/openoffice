import type { en } from './en'

export const fr = {
  title: 'Endroits à harmoniser',
  titleCount: 'Endroits à harmoniser : {count}',
  lead: 'Le contenu commun a changé, et ces endroits ont encore l’ancien. Chaque document garde sa façon d’écrire.',
  reading: 'Recherche des endroits à harmoniser…',

  short: 'Comment abréger désormais, à la place de « {short} » ?',
  shortSave: 'Valider',

  tickDocument: 'Tous les endroits sûrs dans {name}',
  places: '{count, plural, one {# endroit} other {# endroits}}',
  picked: '{picked} sur {count, plural, one {# endroit} other {# endroits}}',
  openNote:
    'Ce document est ouvert. L’harmoniser efface son historique d’annulation et ce que vous étiez en train d’écrire dans le panneau IA.',
  openNoteNoAi: 'Ce document est ouvert. L’harmoniser efface son historique d’annulation.',
  tracked:
    'Le suivi des modifications est activé dans ce document, ou il y reste des modifications suivies. Ce que l’application change n’est pas suivi : rien n’est donc coché tant que vous ne le cochez pas.',
  becomes: 'devient',
  keep: 'Laisser tel quel',
  released: 'Décoché, car impossible à modifier en même temps que l’endroit choisi.',

  near: 'Texte ressemblant',
  nearLead:
    'C’est peut-être un ancien contenu, mais écrit d’une façon que l’application ne connaît pas. Elle n’y touche pas.',
  nearMore: 'et {count, plural, one {# autre endroit} other {# autres endroits}}',
  manual: 'À modifier vous-même',
  kept: '{count, plural, one {# endroit laissé tel quel} other {# endroits laissés tels quels}}',
  keptAgain: 'Afficher à nouveau',
  unread: 'Documents impossibles à lire',
  references:
    '{count, plural, one {# document de référence contient} other {# documents de référence contiennent}} aussi l’ancien contenu (non modifié).',

  local: 'Recherche et modification se font sur ce PC. L’utilisation de l’IA n’est pas entamée.',
  localNoAi: 'Recherche et modification se font sur ce PC.',
  willKeep:
    '{count, plural, one {# endroit sûr que vous avez décoché restera tel quel et ne sera plus compté} other {# endroits sûrs que vous avez décochés resteront tels quels et ne seront plus comptés}} comme ancien contenu.',
  later: 'Plus tard',
  align: 'Harmoniser {count, plural, one {# endroit} other {# endroits}}',
  aligning: 'Harmonisation…',

  busy: 'Une autre harmonisation est encore en cours. Réessayez dans un instant.',
  stale:
    'Le contenu commun a changé entre-temps : les endroits ont été recherchés à nouveau. Vérifiez-les, puis appuyez de nouveau sur le bouton.',
  broken: 'Un problème est survenu pendant l’harmonisation. Voici ce qui reste maintenant.',

  done: 'Harmonisés : {done}',
  doneSome: 'Harmonisés : {done}, non harmonisés : {failed}',
  changed: '{count, plural, one {# endroit harmonisé} other {# endroits harmonisés}}',
  notAligned: 'Non harmonisé',
  changedSince: 'Le document a changé entre-temps : ses endroits ont été recherchés à nouveau.',
  stuck:
    'Le fichier est harmonisé, mais l’onglet ouvert affiche encore l’ancien texte. Fermez-le et rouvrez-le.',
  left: 'Encore ancien : {list}.',
  leftAt: '{where} ({count, plural, one {# endroit} other {# endroits}})',
  leftMore: '{count, plural, one {# autre endroit} other {# autres endroits}}',

  lookingAgain: 'Recherche de ce qui reste…',
  lookFailed: 'Impossible de rechercher ce qui reste.',
  closing:
    '{places, plural, one {# endroit harmonisé} other {# endroits harmonisés}} dans {documents, plural, one {# document que vous créez} other {# documents que vous créez}}.',
  noneLeft: 'Il ne reste aucun ancien contenu écrit d’une façon que l’application connaît.',
  noneLeftHere:
    'Dans ce document, il ne reste aucun ancien contenu écrit d’une façon que l’application connaît.',
  noneLeftOf:
    '{names} : il ne reste aucun ancien contenu écrit d’une façon que l’application connaît.',
  notLooked:
    'Les formules comptées comme « il y a deux semaines » et le texte des images ne sont pas recherchés.',
  remaining: 'Ce qui reste : {list}.',
  remainingOld: '{count, plural, one {# ancien contenu} other {# anciens contenus}}',
  remainingCheck: '{count, plural, one {# endroit} other {# endroits}} à trancher',
  remainingNear: '{count, plural, one {# texte ressemblant} other {# textes ressemblants}}',
  remainingManual: '{count, plural, one {# endroit} other {# endroits}} à modifier vous-même',
  remainingKept:
    '{count, plural, one {# endroit laissé tel quel} other {# endroits laissés tels quels}}',
  remainingUnread:
    '{count, plural, one {# document impossible à lire} other {# documents impossibles à lire}}',

  slideNumber: 'Diapositive {number}',
  whereIn: '{place}, {area}',
  areaBody: 'Corps du texte',
  areaTable: 'Tableau',
  areaHeader: 'En-tête',
  areaFooter: 'Pied de page',
  areaFootnote: 'Note de bas de page',
  areaEndnote: 'Note de fin',
  areaTextbox: 'Zone de texte',
  areaComment: 'Commentaire',
  areaSlide: 'Diapositive',
  areaNotes: 'Notes',
  areaMaster: 'Masque des diapositives',
  areaChart: 'Graphique',
  areaCell: 'Cellule',
  areaSheetHeader: 'En-tête ou pied de page',
  areaSheetName: 'Nom de la feuille',
  areaFormula: 'Formule',
  areaField: 'Champ',
  areaTopic: 'Sujet',
  areaTopicNote: 'Note du sujet',
  areaCode: 'Code',
  areaFileName: 'Nom du fichier',
  areaOther: 'Ailleurs',

  whyOtherYearWord:
    'Des mots comme « l’an dernier » le précèdent : il s’agit peut-être d’une autre année.',
  whyOtherYearNearby: 'Une autre année figure dans le même paragraphe.',
  whyTwoDigitYear: 'L’année n’a que deux chiffres : ce n’est peut-être pas une date.',
  whyNoWeekday: 'Aucun jour de la semaine à côté : ce n’est peut-être pas une date.',
  whyWrongWeekday: 'Le jour de la semaine écrit à côté n’est pas celui de cette date.',
  whyUnknownWeekday:
    'Le jour de la semaine écrit à côté ne peut pas être réécrit. Vérifiez-le vous-même.',
  whyDayMonthOrder: 'On ne sait pas quel nombre est le jour et lequel est le mois.',
  whyNoMeridiem: 'On ne sait pas s’il s’agit du matin ou de l’après-midi.',
  whyRange: 'C’est un côté d’une plage, qui pourrait ne plus être cohérente.',
  whyBareNumber: 'C’est un nombre sans monnaie : ce n’est peut-être pas un montant.',
  whyInexact: 'Le nouveau montant ne tombe pas juste dans cette unité.',
  whyPartOfWord: 'C’est peut-être une partie d’un autre mot.',
  whyNoShort: 'La nouvelle valeur n’a pas de forme abrégée : le texte complet est mis ici.',
  whySameAsOther: 'C’est identique à la valeur actuelle de : {names}.',
  whyTwoItems:
    'Ceci le modifie en tant que « {name} ». La même ancienne valeur servait pour « {names} » : vous ne pouvez en choisir qu’un.',
  whyRepeatedColumn:
    'La même date se répète dans cette colonne, comme dans un registre ou un planning.',
  whyNumberCell: 'D’autres cellules utilisent peut-être ce nombre dans leurs calculs.',
  whyKeptBefore: 'Vous avez déjà laissé cet endroit tel quel.',

  manualFormula: 'Fait partie d’une formule.',
  manualSheetName: 'C’est le nom d’une feuille.',
  manualAutoDate: 'C’est une date que le programme insère lui-même.',
  manualField: 'Fait partie d’un champ.',
  manualChartData: 'Vient des données d’un graphique.',
  manualCode: 'Se trouve dans du code ou dans une partie de la page qui ne s’affiche pas.',
  manualEncoding: 'Le fichier n’est pas enregistré en UTF-8.',
  manualFormat: 'L’application ne modifie pas les fichiers de ce format.',
  manualFileName: 'Se trouve dans le nom du fichier.',
} satisfies Record<keyof typeof en, string>
