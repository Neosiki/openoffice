import type { en } from './en'

export const nl = {
  title: 'Gewijzigde plekken in {name}',
  titleCount: 'Gewijzigde plekken in {name}: {count}',
  lead: 'De app heeft een kopie bewaard van vóór elke wijziging, zodat je ook na het sluiten van het document terug kunt. ‘Klaar met controleren’ verwijdert de kopieën. Na 30 dagen worden ze sowieso verwijderd.',
  reading: 'Gewijzigde plekken lezen…',
  none: 'Er zijn geen gewijzigde plekken om te controleren.',
  changedTo: 'gewijzigd in',

  revertNote: 'De gemeenschappelijke inhoud houdt zijn waarde.',
  openNote:
    'Dit document is geopend. Het wordt opnieuw geopend. Daarbij verdwijnen de geschiedenis voor ongedaan maken en wat je in het AI-paneel aan het typen was.',
  openNoteNoAi:
    'Dit document is geopend. Het wordt opnieuw geopend. Daarbij verdwijnt de geschiedenis voor ongedaan maken.',
  revert: 'Terugdraaien',
  ask: 'Wat daarna is bewerkt, gaat ook verloren.',
  askNo: 'Annuleren',
  reverted: 'Het document is weer zoals vóór de wijziging.',
  revertedAt: 'Teruggedraaid: {when}.',
  undo: 'Terugdraaien ongedaan maken',
  undone: 'De wijzigingen staan weer in het document.',
  stuck:
    'Het bestand is gewijzigd, maar het geopende tabblad toont nog de oude tekst. Sluit het en open het opnieuw.',

  gone: 'Het bestand is niet gevonden. Misschien heeft het een andere naam gekregen. Je kunt de kopie van vóór de laatste wijziging opslaan.',
  exportCopy: 'Kopie opslaan als…',
  exportFailed:
    'Daar kon het niet worden opgeslagen. Kies een andere naam, en geen bestand dat geopend is.',

  notReverted: 'Terugdraaien lukte niet.',
  notUndone: 'Opnieuw gelijktrekken lukte niet.',
  whyPassword: 'Het document heeft een wachtwoord, dus het kan niet worden teruggedraaid.',
  whyNoCopy: 'De kopie kon niet worden gelezen of gemaakt.',
  whyChangedSince: 'Het document is intussen opgeslagen. Bekijk het en probeer het opnieuw.',
  nothing: 'Er is niets meer om terug te draaien.',

  confirm: 'Klaar met controleren',
} satisfies Record<keyof typeof en, string>
