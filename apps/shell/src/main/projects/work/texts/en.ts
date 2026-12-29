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
    allMade: 'All new documents are made: {count}',
    answerFailed: 'The closing answer could not be written.',
  },
  shell: {
    closingMessage: 'The AI is still writing documents.',
    closingDetail:
      'Documents left: {count}. If you close now, they stop, and you can go on with them the next time you open the app.',
    stopAndClose: 'Stop and close',
    keepWriting: 'Keep writing',
    notifyAsking: 'There are questions about {name}.',
    notifyStopped: 'Stopped: {names}',
    notifyFinished: 'All new documents are made: {names}',
    moreNames: '{names} and {count} more',
  },
}

/** Every language has the same keys */
export interface WorkTexts {
  note: Record<keyof typeof en.note, string>
  shell: Record<keyof typeof en.shell, string>
}
