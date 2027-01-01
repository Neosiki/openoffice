/**
 * What main itself says about the work. `note`: the app's lines of a chat for an older app, which
 * cannot word them itself. `shell`: the question before closing and system notifications.
 */
export const en = {
  note: {
    started: 'Started writing documents: {count}',
    made: 'Made {name}',
    madeAsHwpx: 'Made {name}. It could not be made as .hwp, so it is .hwpx.',
    asking: 'Questions about {name}: {count}',
    stopped: 'Documents that were stopped: {count}',
    stoppedCannot: 'Stopped, because they cannot be changed as they are now: {count}',
    allMade: 'All new documents are made: {count}',
    startedChanging: 'Started changing documents: {count}',
    changed: 'Places changed in {name}: {count}',
    leftAsWritten: 'Places in {name} that you had edited, left as you wrote them: {count}',
    nothingToChange: 'Nothing in {name} had to be changed.',
    allChanged: 'All documents are changed: {count}',
    allDone: 'All documents are done: {count}',
    waitsUnsaved: '{name} has changes that are not saved. The AI waits until you save them.',
    waitsHeld: 'Another program has {name} open. The AI waits until it is closed.',
    waitsDetached:
      '{name} is open in a window of its own. The AI waits until that window is closed.',
    waitsAiBusy: 'An AI is answering in the tab of {name}. This work waits until it has finished.',
    waitsRecovery:
      'There is content to recover in {name}. Open the document and decide about it, and the AI goes on.',
    waitsSameDocument: '{name} waits until other work on the same document is finished.',
    answerFailed: 'The closing answer could not be written.',
    reflectOne: 'Bring in what changed in {name}',
    reflectMany: 'Bring in what changed in the files it was written from: {count}',
  },
  shell: {
    closingMessage: 'Some documents are not finished yet.',
    closingDetail:
      'Documents left: {count}. If you close now, they stop, and you can go on with them the next time you open the app.',
    stopAndClose: 'Stop and close',
    keepWriting: 'Keep working',
    notifyAsking: 'There are questions about {name}.',
    notifyStopped: 'Stopped: {names}',
    notifyFinished: 'All new documents are made: {names}',
    notifyDone: 'All documents are done: {names}',
    moreNames: '{names} and {count} more',
  },
}

/** Every language has the same keys */
export interface WorkTexts {
  note: Record<keyof typeof en.note, string>
  shell: Record<keyof typeof en.shell, string>
}
