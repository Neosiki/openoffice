import type { zh } from './zh'

export const nl = {
  pdfMarksTitle: 'Inhoud en bladwijzers',
  pdfMarksPages: 'Pagina’s',
  pdfMarksContents: 'Inhoud',
  pdfMarksBookmarks: 'Bladwijzers',
  pdfMarksToggle: 'Bladwijzer op deze pagina',
  pdfMarksAdd: 'Bladwijzer hier toevoegen',
  pdfMarksNone: 'Nog geen bladwijzers',
  pdfMarksReading: 'Bladwijzers lezen…',
  pdfMarksReadFailed: 'De bladwijzers van dit bestand konden niet worden gelezen',
  pdfMarksName: 'Naam',
  pdfMarksMore: 'Meer voor {title}',
  pdfMarksEdit: 'Inhoud bewerken',
  pdfMarksAddHere: 'Deze pagina aan de inhoud toevoegen',
  pdfMarksPointHere: 'Naar deze pagina laten verwijzen',
  pdfMarksDeeper: 'Eén niveau inspringen',
  pdfMarksHigher: 'Eén niveau uitspringen',
  pdfMarksInsertBelow: 'Hieronder invoegen',
  pdfMarksMove: '{title} verplaatsen',
  pdfMarksFixed:
    'Deze inhoud kan niet worden bewerkt: sommige items openen een webadres of voeren een andere actie uit',
} as const satisfies Record<keyof typeof zh, string>
