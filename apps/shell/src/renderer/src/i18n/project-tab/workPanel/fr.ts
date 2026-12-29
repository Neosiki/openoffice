import type { en } from './en'

export const fr = {
  title: 'Confier du travail',

  lineStarted:
    '{count, plural, one {La rédaction de # document a commencé.} other {La rédaction de # documents a commencé.}}',
  lineMade: 'Document créé : {name}.',
  lineMadeAsHwpx:
    'Document créé : {name}. Il n’a pas pu être créé en .hwp, c’est donc un fichier .hwpx.',
  lineAsking: '{count, plural, one {# question} other {# questions}} sur {name}.',
  lineStopped: '{count, plural, one {# document arrêté} other {# documents arrêtés}}.',
  lineStoppedWhy:
    '{count, plural, one {# document arrêté} other {# documents arrêtés}}. Raison : {why}.',
  lineAllMade:
    '{count, plural, one {Le nouveau document est créé.} other {Les # nouveaux documents sont créés.}}',
  lineAnswerFailed: 'La réponse finale n’a pas pu être rédigée.',
  lineGone: '{name} est introuvable. Le fichier a peut-être été supprimé, renommé ou déplacé.',

  ruleTitle: 'Ajouter ceci aux consignes ?',
  ruleAddress: 'Le texte contient une adresse Internet. Vérifiez que cela vient bien de vous.',
  ruleTake: 'Ajouter',
  ruleDismiss: 'Ne pas ajouter',
  ruleTaken: 'Ajouté',
  ruleDismissed: 'Non ajouté',

  ownTalkAi: 'Ce projet est réglé pour utiliser {name} dans la conversation.',
  ownWriteAi: 'Ce projet est réglé pour utiliser {name} pour la rédaction des documents.',

  draftOffer: 'Ébaucher avec l’IA',
  draftOfferLead:
    'Ce projet n’a pas encore de consignes. L’IA peut en faire une ébauche à partir de vos documents.',
  draftTitle: 'Ébaucher les consignes',
  draftLead:
    'L’IA lit le début des documents que vous choisissez et propose des phrases sur votre façon de travailler dans ce projet. Vous choisissez ensuite celles à ajouter.',
  draftPicked: 'Choisis : {count} sur {most} au plus',
  draftMake: 'Créer une ébauche',
  draftAbout: 'Quel travail faites-vous dans ce projet ?',
  draftAboutLead:
    'L’IA ne peut lire aucun de vos documents. Décrivez votre travail, et elle partira de là.',
  draftAboutHint: 'Par exemple : un atelier chaque printemps, avec une annonce et un compte rendu',
  draftRunning:
    'Lecture de {count, plural, one {# document} other {# documents}} et recherche de phrases…',
  draftRunningAbout: 'Rédaction de phrases à partir de votre description…',
  draftGoesOn: 'Cela continue même si vous quittez cet écran.',
  draftUnread: 'Impossible de lire les documents choisis',
  draftFilesGone:
    'Les documents choisis ne peuvent pas être lus pour l’instant. Choisissez-en d’autres.',
  draftNoTools:
    'Le modèle d’IA choisi ne peut pas faire d’ébauche. Choisissez une autre IA dans Paramètres.',
  draftOtherFiles: 'Choisir d’autres documents',
  rulesTitle: 'Phrases pour les consignes',
  rulesLead:
    '{count, plural, one {Tirées de # document.} other {Tirées de # documents.}} Choisissez celles à ajouter et corrigez-les si besoin.',
  rulesLeadAbout:
    'Rédigées à partir de votre description. Choisissez celles à ajouter et corrigez-les si besoin.',
  rulesNone: 'Aucune phrase pouvant servir de consigne n’a été trouvée.',
  ruleFromMore: '{names} et {count} de plus',
  ruleLeftOut: 'Non choisie, car elle contient une adresse Internet',
  ruleHolds: 'Contient une adresse Internet',
  ruleField: 'Phrase',
  ruleInvalid: 'Saisissez une seule phrase de {most} caractères au plus.',
  ruleOpen: 'Vous êtes en train de modifier une phrase. Terminez ou annulez d’abord.',
  rulesFoot: 'Vous pouvez les modifier à tout moment dans Paramètres, sous Consignes.',
  rulesAdd: 'Ajouter {count, plural, one {# phrase} other {# phrases}}',
  rulesAdded: '{count, plural, one {# phrase ajoutée} other {# phrases ajoutées}} aux consignes.',

  whenWriting: 'Lors de la rédaction des documents',
  ask: 'Afficher le plan avant de commencer',
  askHint: 'Montre comment le travail est réparti et attend que vous appuyiez sur [Commencer].',
  cap: 'Documents en même temps',
  capHint: 'Automatique dépend de la mémoire libre du PC.',
  capAuto: 'Automatique',
  capUpTo: 'Jusqu’à {count}',
  awake: 'Empêcher la mise en veille du PC pendant la rédaction',
  awakeHint: 'L’écran peut tout de même s’éteindre.',
  notify: 'M’avertir à la fin ou en cas de question',
  notifyHint: 'Seulement quand GenOffice n’est pas au premier plan.',
  settingFailed: 'La modification n’a pas été enregistrée. Le réglage précédent est conservé.',

  ais: 'IA à utiliser',
  talkAi: 'Conversation',
  talkAiHint: 'Répartit le travail et répond.',
  talkAiApp: 'L’IA choisie dans Paramètres',
  writeAi: 'Rédaction des documents',
  writeAiHint: 'Rédige les documents que vous confiez.',
  writeAiSame: 'La même que pour la conversation',
  aiCannotWrite: '{name} · ne peut pas créer de documents',
  writeAiNoTools: 'Ce modèle ne peut pas créer de documents. Choisissez une autre IA.',
  aiUnusable:
    'Cette IA n’est pas utilisable pour l’instant. Connectez-la ou choisissez-en une autre. Elle n’est jamais remplacée d’elle-même.',
  bothCompanies: 'Le contenu des documents est envoyé aux deux sociétés : {names}.',
  alwaysAsks: 'Avec {name}, le plan est toujours affiché et les documents sont rédigés un par un.',
} satisfies Record<keyof typeof en, string>
