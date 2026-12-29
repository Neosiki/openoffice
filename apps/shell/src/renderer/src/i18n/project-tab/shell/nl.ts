import type { en } from './en'

export const nl = {
  settings: 'Instellingen',
  back: 'Terug naar de documenten',
  readFailed: 'Dit project kon niet worden gelezen.',
  tryAgain: 'Opnieuw proberen',
  newer:
    'De gemeenschappelijke inhoud is geschreven door een nieuwere versie van GenOffice. Je kunt die hier bekijken. Werk de app bij om iets te wijzigen.',
  unwritable:
    'Er kan niet in deze map worden geschreven, dus de gemeenschappelijke inhoud en de documentlijsten kunnen niet worden gewijzigd.',
  failedMissing: 'Dat lukte niet: het is er niet meer.',
  failedUnwritable: 'Niet opgeslagen: er kan niet in deze map worden geschreven.',
  failedNewer:
    'Niet opgeslagen: de gemeenschappelijke inhoud is geschreven door een nieuwere versie van GenOffice.',
  failedFull: 'Er is geen plaats voor meer gemeenschappelijke inhoud. Haal eerst iets weg.',
  failed: 'Dat lukte niet. Probeer het opnieuw.',
} satisfies Record<keyof typeof en, string>
