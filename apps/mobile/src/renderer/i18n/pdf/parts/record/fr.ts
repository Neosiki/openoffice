import type { zh } from './zh'

export const fr = {
  pdfRecordTool: 'Enregistrer le son',
  pdfRecordHint: 'Ce que vous écrivez garde son heure',
  pdfRecordPause: 'Pause',
  pdfRecordFinish: 'Terminer',
  pdfRecordBusy: 'Une note vocale est en cours d’enregistrement. Terminez-la d’abord.',
  pdfRecordAdded: 'L’enregistrement est dans le document · {time}, {size}',
  pdfRecordFailed:
    'L’enregistrement n’a pas pu être ajouté au document. Il se trouve dans « Enregistrements non sauvegardés » sur l’accueil.',
  pdfRecordListen: 'Écouter l’enregistrement',
  pdfRecordList: 'Enregistrements',
  pdfRecordMore: 'Autres actions pour {name}',
  pdfRecordDeleted:
    'Enregistrement supprimé. Une fois le document enregistré, le son disparaît aussi du fichier.',
} as const satisfies Record<keyof typeof zh, string>
