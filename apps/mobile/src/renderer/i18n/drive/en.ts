import type { zh } from './zh'

export const en = {
  driveTitle: 'Google Drive',
  drivePick: 'Choose from Google Drive',
  driveSearch: 'Search the files you chose',
  driveEmpty: 'No files yet. Press “Choose from Google Drive” to pick some.',
  driveNoMatches: 'No matching files.',
  driveLoadMore: 'Show more',
  driveGoogle: 'Google format',
  driveReadOnly: 'View only',
  driveUnsupported: 'This app can’t open this kind of file.',
  driveErrNotConnected: 'Google Drive is disconnected. Connect again in Settings.',
  driveErrNotFound: 'The file was not found. It was deleted, or this account can’t see it.',
  driveErrForbidden: 'This account may not download this file.',
  driveErrTooLarge: 'The file is too large to open.',
  driveErrRateLimit: 'Google is holding back requests for a moment. Try again shortly.',
  driveErrNetwork: 'Google Drive could not be reached. Check your internet connection.',
  driveFailDenied: 'The connection was not made because Google did not allow it.',
  driveFailScope:
    'The connection was not made because Drive access was not ticked. Connect again and tick the Drive item.',
  driveFailTraining: 'First tick the item about model training above.',
  driveConnect: 'Connect Google Drive',
  driveDisconnect: 'Disconnect',
  driveExpired:
    'Google ended the connection: access was removed or the sign-in expired. Connect again.',
  driveAiAccess: 'Let the AI find and read files in Drive',
  driveTrainingTitle: 'Before using Drive files with AI',
  driveTrainingAck: 'Model training is off in the AI accounts I use with Drive files',
  driveAskChanged: '“{name}” was changed in Google Drive after you opened it.',
  driveAskReadOnly: 'You can’t edit “{name}” in Google Drive.',
  driveAskGone: '“{name}” is no longer in Google Drive, or this account can’t see it.',
  driveOverwrite: 'Overwrite it in Drive',
  driveCopy: 'Save a copy to Drive',
  driveCopySuffix: 'copy',
  driveSavedOffice:
    '“{name}” is a Google document, so it was left as it is. Your changes were saved to Google Drive as “{copyName}”.',
  driveSavedCopy: 'Your changes were saved to Google Drive as “{copyName}”.',
  driveFreeAi:
    'Drive files are not given to a free AI connection, which may train on them. Choose another AI first',
  driveSolarFree:
    'While the data-use consent for Solar Free is on, Google Drive files are not sent to it. Turn the consent off in Settings → AI, or choose another AI',
  driveOffHint: 'Connect to open and save the files you choose',
  driveNote:
    'Only the files you chose in Google’s window are shown here. Saving puts them back in Drive.',
  driveSaveOffice: 'saves as an Office file',
  driveWaiting: 'waiting to upload',
  driveKeptHere: 'saved only on this device',
  driveAdded: 'Files added to the list: {count}',
  driveErrDisk: 'The file could not be saved on this device.',
  driveNoPlay: 'This device has no Google Play services, so it cannot connect.',
  driveDesc:
    'Open and edit the files you choose in Drive; saving puts them back in Drive. The app can see only the files you choose.',
  driveTrainingBody:
    'Google does not allow Drive files to go to an AI that trains its models on them. With a personal ChatGPT plan, turn training off under Settings → Data controls → “Improve the model for everyone”. AI used with an API key does not train by default. Free AI is never given Drive files.',
  driveAiAccessDesc:
    'It reads only the files you chose here, and what it reads goes to the AI you use. It cannot change or delete them.',
  driveConnection: 'Connection',
  driveDisconnectNote:
    'This disconnects only this device; other devices stay connected. To remove the app’s access altogether, delete it under third-party connections in your Google Account.',
  driveCopies: 'Copies on this device',
  driveCopiesHint: 'Documents not uploaded yet are kept',
  driveClear: 'Clear',
  driveChangedTitle: 'The file in Drive has changed',
  driveAskDetail: 'Your changes are saved on this device. What should happen in Drive?',
  driveKeep: 'Keep on this device only',
  driveUploadFailed:
    '“{name}” could not be uploaded to Google Drive. Your changes are saved on this device, and the app will try again.',
  driveHelp1:
    'Go to Settings → Google Drive and press [Connect Google Drive]. You confirm the item about AI training first.',
  driveHelp2:
    'In the Folders tab, open Google Drive and press [Choose from Google Drive]: Google’s window opens. The app sees only the files you choose there, and a chosen file stays in the list for next time.',
  driveHelp3:
    'Saving also changes the file in Drive. Without internet, the save stays on this device and the app uploads it later. If the file in Drive changed after you opened it, the app asks before overwriting it.',
  driveHelp4:
    'Google Docs, Sheets and Slides files open as Office files. Saving leaves the original as it is and makes a new Office file in Drive.',
} satisfies Record<keyof typeof zh, string>
