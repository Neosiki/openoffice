export const en = {
  title: 'Handing over work',

  lineStarted:
    '{count, plural, one {Started writing # document.} other {Started writing # documents.}}',
  lineMade: 'Made {name}.',
  lineMadeAsHwpx: 'Made {name}. It could not be made as .hwp, so it is an .hwpx file.',
  lineAsking:
    '{count, plural, one {There is # question} other {There are # questions}} about {name}.',
  lineStopped: '{count, plural, one {# document was} other {# documents were}} stopped.',
  lineStoppedWhy:
    '{count, plural, one {# document was} other {# documents were}} stopped. Why: {why}.',
  lineAllMade:
    '{count, plural, one {The new document is made.} other {All # new documents are made.}}',
  lineAnswerFailed: "The closing answer couldn't be written.",
  lineGone: "Can't find {name}. It may have been deleted, renamed or moved.",

  ruleTitle: 'Add this to the instructions?',
  ruleAddress: 'It holds an internet address. Check that you asked for it.',
  ruleTake: 'Add',
  ruleDismiss: "Don't add",
  ruleTaken: 'Added',
  ruleDismissed: 'Not added',

  ownTalkAi: 'This project is set to use {name} for the conversation.',
  ownWriteAi: 'This project is set to use {name} for writing documents.',

  draftOffer: 'Draft with AI',
  draftOfferLead:
    'This project has no instructions yet. AI can draft them from the documents you have.',
  draftTitle: 'Draft the instructions',
  draftLead:
    'The AI reads the beginning of the documents you pick and suggests sentences on how you work in this project. You choose afterwards what goes in.',
  draftPicked: '{count} of at most {most} picked',
  draftMake: 'Make a draft',
  draftAbout: 'What kind of work is this project?',
  draftAboutLead:
    'There is no document the AI can read. Describe the work and it starts from that.',
  draftAboutHint: 'Such as: a workshop every spring, with a notice and a report',
  draftRunning:
    '{count, plural, one {Reading # document} other {Reading # documents}} and looking for sentences…',
  draftRunningAbout: 'Writing sentences from what you described…',
  draftGoesOn: 'It goes on when you leave this screen.',
  draftUnread: "The picked documents couldn't be read",
  draftFilesGone: "The picked documents can't be read right now. Pick others.",
  draftNoTools: "The chosen AI model can't make a draft. Pick another AI in Settings.",
  draftOtherFiles: 'Pick other documents',
  rulesTitle: 'Sentences for the instructions',
  rulesLead:
    '{count, plural, one {Found in # document.} other {Found in # documents.}} Pick what goes in and change it where needed.',
  rulesLeadAbout: 'Written from what you described. Pick what goes in and change it where needed.',
  rulesNone: 'Found no sentence that would do as an instruction.',
  ruleFromMore: '{names} and {count} more',
  ruleLeftOut: 'Not picked because it holds an internet address',
  ruleHolds: 'Holds an internet address',
  ruleField: 'Sentence',
  ruleInvalid: 'Write one sentence of at most {most} characters.',
  ruleOpen: 'You are changing a sentence. Finish or cancel that first.',
  rulesFoot: 'You can change them any time under Instructions in Settings.',
  rulesAdd: '{count, plural, one {Add # sentence} other {Add # sentences}}',
  rulesAdded:
    '{count, plural, one {# sentence was} other {# sentences were}} added to the instructions.',

  whenWriting: 'When writing documents',
  ask: 'Show the plan before the start',
  askHint: 'Shows how the work was split and waits for [Start].',
  cap: 'Documents at the same time',
  capHint: 'Automatic goes by the free memory of the PC.',
  capAuto: 'Automatic',
  capUpTo: 'Up to {count}',
  awake: 'Keep the PC awake while writing',
  awakeHint: 'The screen may still turn off.',
  notify: 'Notify when done or when there is a question',
  notifyHint: 'Only while GenOffice is not in front.',
  settingFailed: "Couldn't save the change. It is as it was before.",

  ais: 'AI to use',
  talkAi: 'Conversation',
  talkAiHint: 'Splits the work and answers.',
  talkAiApp: 'The AI chosen in Settings',
  writeAi: 'Writing documents',
  writeAiHint: 'Writes the documents you hand over.',
  writeAiSame: 'Same as the conversation',
  aiCannotWrite: "{name} · can't make documents",
  writeAiNoTools: "This model can't make documents. Pick another AI.",
  aiUnusable:
    "This AI can't be used right now. Connect it or pick another one. It is never replaced by itself.",
  bothCompanies: 'What is in the documents goes to both companies: {names}.',
  alwaysAsks: 'With {name}, the plan is always shown and one document is written at a time.',
}
