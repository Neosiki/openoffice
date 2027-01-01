export const en = {
  toEdit: '{count, plural, one {# document} other {# documents}} to change',
  toEditLead:
    'A copy from before is kept. Afterwards you can check each document and take the changes back.',
  noneToEdit: 'No document is left to change.',
  copiedFrom:
    'A changed copy of {name}. Its formatting, tables and pictures stay as they are there.',
  copyLead:
    'The document that is copied stays as it is. Where nothing new is known for an old passage, the AI asks instead of leaving it in.',
  way: 'How it is made',
  wayCopy: 'Change a copy',
  wayNew: 'Write anew',
  cannot: '{count, plural, one {# document} other {# documents}} not changed',
  cannotLead: 'Once you have put that right in a document, ask for it again.',
  cannotCopy: "It can't be copied. {why}",
  moveUp: 'Move to the documents you make',
  notMoved: "Couldn't move the document. Try again.",
  planChanged:
    "Nothing was started: something in this plan can't be changed any more. See why below, then start again.",
  planEmpty: 'There is a plan with nothing in it that can be started.',
  askAlways: 'Before documents you have are changed, the plan is always shown.',
  orderEdit: 'Order of changing',
  orderBoth: 'Order of writing and changing',
  turnHint: 'Finishes one document, then goes on to the next.',
  oneAtATime: 'This connection works on one document at a time.',

  runsTurn: 'They are changed one after another.',
  runsTogether: 'They are changed at the same time.',
  runsOne: 'One is being changed.',
  runsTurnBoth: 'They are written and changed one after another.',
  runsTogetherBoth: 'They are written and changed at the same time.',
  held: '{count, plural, one {# is} other {# are}} waiting.',
  doneStay: 'The documents already done are kept.',

  editing: 'AI is changing it',
  stepThinking: 'Getting ready',
  stepWriting: 'Changing the document',
  stepBuilding: 'Putting the changes into the document',
  stopPerson: 'Stopped while it was being changed',
  stopClosed: 'The app closed while it was being changed',
  stopNoDocument: 'The AI ended without changing the document',

  startUnsaved: 'It has changes that are not saved. Starts when you save it',
  startHeld: 'Word or another program has it open. Starts when it is closed there',
  startDetached: 'It is open in a window of its own. Starts when you close that window',
  startAiBusy: 'An AI is answering in its tab. Starts when that is done',
  startRecovery: 'There is content to recover. Starts when you open it and decide',
  startSameDocument: 'Starts when other work on this document is done',
  putUnsaved: 'The changes are ready. They go in when you save the document',
  putHeld: 'The changes are ready. They go in when Word or another program closes the document',
  putDetached: 'The changes are ready. They go in when you close the window it is open in',
  putAiBusy: 'The changes are ready. They go in when the AI in its tab is done answering',
  putRecovery:
    'The changes are ready. They go in when you open the document and decide about the content to recover',
  putSameDocument: 'The changes are ready. They go in when other work on this document is done',

  nothingToChange: 'Nothing had to be changed',
  leftAsYours:
    '{count, plural, one {# place you edited yourself was} other {# places you edited yourself were}} left as you wrote it',
  leftPlaces: '{count, plural, one {# place} other {# places}} not put in',
  madeCopied: 'Made from a copy of {name}',

  referenceLead: 'Aligning never changes them. AI does only after you start it in a plan.',
  sourceChanged: '{name} has changed since',
  sourcesChanged: '{count, plural, one {# source has} other {# sources have}} changed since',
  keepAsIs: 'Leave as it is',
  reflect: 'Bring up to date',

  byAi: 'Changed by AI: {summary}',
  revertNote: 'Only this document goes back to how it was. The others stay as they are.',
  added: 'added:',
  removed: 'removed:',
  emptyRow: 'Added an empty row',
  left: 'Not put in',
  leftOf: 'Not put in: {summary}',
  leftTitle: 'Not put into {name}: {count}',
  leftNow: 'Now:',
  leftWanted: 'Written by AI:',
  leftRemove: 'The AI wanted to delete this text.',
  take: 'Use what AI wrote',
  takeRemove: 'Delete this text',
  copy: 'Copy text',
  copied: 'The text is copied.',
  notCopied: "Couldn't copy the text.",
  leftNote:
    'You edited and saved these yourself in the meantime, so they stay as you wrote them. “Done checking” clears this list too.',
  leftByHand: 'Where the app finds no place for a text, copy it and put it in yourself.',
  taken: 'The text of the AI is in the document now.',
  takenRemove: 'The text was deleted.',
  notTaken: "Couldn't change it.",
  readsAnew:
    'The text there has changed in the meantime, so nothing was put in. The list shows how it reads now.',
  nothingToTake: 'There is nothing to put in there any more.',

  lineStarted:
    '{count, plural, one {Started changing # document.} other {Started changing # documents.}}',
  lineStartedBoth:
    '{count, plural, one {Started work on # document.} other {Started work on # documents.}}',
  lineAll: '{count, plural, one {The document is changed.} other {All # documents are changed.}}',
  lineAllBoth: '{count, plural, one {The document is done.} other {All # documents are done.}}',
  lineChanged: 'Changed {count, plural, one {# place} other {# places}} in {name}.',
  lineLeft:
    'In {name}, {count, plural, one {# place you edited yourself was} other {# places you edited yourself were}} left as you wrote it.',
  lineLeftToo:
    '{count, plural, one {# place you edited yourself was} other {# places you edited yourself were}} left as you wrote it.',
  lineNothing: 'Nothing in {name} had to be changed.',
  lineUnsaved: '{name} has changes that are not saved. The AI waits until you save it.',
  lineHeld: 'Another program has {name} open. The AI waits until it is closed there.',
  lineDetached: '{name} is open in a window of its own. The AI waits until you close that window.',
  lineAiBusy: 'An AI is answering in the tab of {name}. This work waits until that is done.',
  lineRecovery:
    'There is content to recover in {name}. Open it and decide about that, and the AI goes on.',
  lineSameDocument: '{name} waits until other work on the same document is done.',

  tabChanging:
    'AI is changing this document. You can keep writing. If something is not saved, the changes go in after you save.',
  tabReady: 'The changes of the AI are ready. They go in when you save.',
  tabChanged:
    'AI changed {count, plural, one {# place} other {# places}} and opened the document again. The undo history is gone, but you can take the changes back here.',
  tabNoneChanged:
    'AI left {count, plural, one {# place} other {# places}} as you wrote it yourself, and changed nothing else.',
  tabCheck: 'View changed places',
  tabCheckLeft: 'View these places',
  tabLine: 'A document AI is changing',
}
