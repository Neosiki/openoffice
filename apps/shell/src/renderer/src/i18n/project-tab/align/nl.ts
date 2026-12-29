import type { en } from './en'

export const nl = {
  title: 'Plekken om gelijk te trekken',
  titleCount: 'Plekken om gelijk te trekken: {count}',
  lead: 'De gemeenschappelijke inhoud is gewijzigd en op deze plekken staat nog de oude. Elk document houdt zijn eigen schrijfwijze.',
  reading: 'Plekken om gelijk te trekken zoeken…',

  short: 'Hoe moet het voortaan kort heten, in plaats van ‘{short}’?',
  shortSave: 'Gebruiken',

  tickDocument: 'Alle zekere plekken in {name}',
  places: '{count, plural, one {# plek} other {# plekken}}',
  picked: '{picked} van {count, plural, one {# plek} other {# plekken}}',
  openNote:
    'Dit document is geopend. Bij het gelijktrekken verdwijnen de geschiedenis voor ongedaan maken en wat je in het AI-paneel aan het typen was.',
  openNoteNoAi:
    'Dit document is geopend. Bij het gelijktrekken verdwijnt de geschiedenis voor ongedaan maken.',
  tracked:
    'In dit document worden wijzigingen bijgehouden, of er staan nog bijgehouden wijzigingen in. Wat de app wijzigt, wordt niet bijgehouden. Daarom is er niets aangevinkt tot jij dat doet.',
  becomes: 'wordt',
  keep: 'Zo laten',
  released: 'Uitgevinkt, omdat het niet samen met de gekozen plek kan worden gewijzigd.',

  near: 'Vergelijkbare tekst',
  nearLead:
    'Dit kan oude inhoud zijn, maar niet geschreven op een manier die de app kent. De app laat het staan.',
  nearMore: 'en nog {count, plural, one {# plek} other {# plekken}}',
  manual: 'Zelf te wijzigen',
  kept: '{count, plural, one {# plek} other {# plekken}} zo gelaten',
  keptAgain: 'Weer tonen',
  unread: 'Documenten die niet gelezen konden worden',
  references:
    'Ook {count, plural, one {# referentiedocument heeft} other {# referentiedocumenten hebben}} oude inhoud (niet gewijzigd).',

  local: 'Zoeken en wijzigen gebeurt op deze pc. Het kost geen AI-gebruik.',
  localNoAi: 'Zoeken en wijzigen gebeurt op deze pc.',
  willKeep:
    '{count, plural, one {De # zekere plek die je hebt uitgevinkt, blijft zoals die is en telt} other {De # zekere plekken die je hebt uitgevinkt, blijven zoals ze zijn en tellen}} niet meer als oud.',
  later: 'Later',
  align: '{count, plural, one {# plek} other {# plekken}} gelijktrekken',
  aligning: 'Gelijktrekken…',

  busy: 'Er wordt nog iets anders gelijkgetrokken. Probeer het zo meteen opnieuw.',
  stale:
    'De gemeenschappelijke inhoud is intussen gewijzigd, dus de plekken zijn opnieuw gezocht. Controleer ze en druk nog eens op de knop.',
  broken: 'Er ging iets mis bij het gelijktrekken. Hieronder staat wat er nu nog over is.',

  done: 'Gelijkgetrokken: {done}',
  doneSome: 'Gelijkgetrokken: {done}, niet gelijkgetrokken: {failed}',
  changed: '{count, plural, one {# plek} other {# plekken}} gelijkgetrokken',
  notAligned: 'Niet gelijkgetrokken',
  changedSince: 'Het document is intussen gewijzigd, dus de plekken zijn opnieuw gezocht.',
  stuck:
    'Het bestand is gelijkgetrokken, maar het geopende tabblad toont nog de oude tekst. Sluit het en open het opnieuw.',
  left: 'Nog oud: {list}.',
  leftAt: '{where} ({count, plural, one {# plek} other {# plekken}})',
  leftMore: 'nog {count, plural, one {# plek} other {# plekken}}',

  lookingAgain: 'Zoeken wat er nog over is…',
  lookFailed: 'Er kon niet worden gezocht wat er nog over is.',
  closing:
    '{places, plural, one {# plek} other {# plekken}} gelijkgetrokken in {documents, plural, one {# document dat je maakt} other {# documenten die je maakt}}.',
  noneLeft: 'Er is geen oude inhoud meer in de schrijfwijzen die de app kent.',
  noneLeftHere: 'In dit document is geen oude inhoud meer in de schrijfwijzen die de app kent.',
  noneLeftOf: '{names}: er is geen oude inhoud meer in de schrijfwijzen die de app kent.',
  notLooked:
    'Naar getelde aanduidingen zoals ‘twee weken geleden’ en tekst in afbeeldingen wordt niet gezocht.',
  remaining: 'Wat er nog over is: {list}.',
  remainingOld: '{count, plural, one {# oude plek} other {# oude plekken}}',
  remainingCheck: '{count, plural, one {# plek} other {# plekken}} om over te beslissen',
  remainingNear: '{count, plural, one {# vergelijkbare tekst} other {# vergelijkbare teksten}}',
  remainingManual: '{count, plural, one {# plek} other {# plekken}} zelf te wijzigen',
  remainingKept: '{count, plural, one {# plek} other {# plekken}} zo gelaten',
  remainingUnread: '{count, plural, one {# onleesbaar document} other {# onleesbare documenten}}',

  slideNumber: 'Dia {number}',
  whereIn: '{place}, {area}',
  areaBody: 'Hoofdtekst',
  areaTable: 'Tabel',
  areaHeader: 'Koptekst',
  areaFooter: 'Voettekst',
  areaFootnote: 'Voetnoot',
  areaEndnote: 'Eindnoot',
  areaTextbox: 'Tekstvak',
  areaComment: 'Opmerking',
  areaSlide: 'Dia',
  areaNotes: 'Notities',
  areaMaster: 'Diamodel',
  areaChart: 'Grafiek',
  areaCell: 'Cel',
  areaSheetHeader: 'Kop- of voettekst',
  areaSheetName: 'Bladnaam',
  areaFormula: 'Formule',
  areaField: 'Veld',
  areaTopic: 'Onderwerp',
  areaTopicNote: 'Notitie bij onderwerp',
  areaCode: 'Code',
  areaFileName: 'Bestandsnaam',
  areaOther: 'Andere plek',

  whyOtherYearWord: 'Er staan woorden als ‘vorig jaar’ voor, dus het kan over een ander jaar gaan.',
  whyOtherYearNearby: 'In dezelfde alinea staat een ander jaar.',
  whyTwoDigitYear: 'Het jaar heeft maar twee cijfers, dus misschien is het geen datum.',
  whyNoWeekday: 'Er staat geen dag van de week bij, dus misschien is het geen datum.',
  whyWrongWeekday: 'De dag van de week die erbij staat, hoort niet bij die datum.',
  whyUnknownWeekday:
    'De dag van de week die erbij staat, kan niet worden herschreven. Controleer die zelf.',
  whyDayMonthOrder: 'Het is niet duidelijk welk getal de dag is en welk de maand.',
  whyNoMeridiem: 'Het is niet duidelijk of het ’s ochtends of ’s middags is.',
  whyRange: 'Het is één kant van een periode of bereik dat daarna misschien niet meer klopt.',
  whyBareNumber: 'Het is een getal zonder valuta, dus misschien is het geen bedrag.',
  whyInexact: 'Het nieuwe bedrag komt in deze eenheid niet mooi uit.',
  whyPartOfWord: 'Het kan een deel van een ander woord zijn.',
  whyNoShort: 'De nieuwe waarde heeft geen korte vorm, dus hier komt de volledige tekst.',
  whySameAsOther: 'Dit is ook de huidige waarde van: {names}.',
  whyTwoItems:
    'Hier wordt het gewijzigd als ‘{name}’. Dezelfde oude waarde gold voor ‘{names}’, dus je kunt er maar één kiezen.',
  whyRepeatedColumn: 'Dezelfde datum staat in deze hele kolom, zoals in een kasboek of rooster.',
  whyNumberCell: 'Andere cellen rekenen misschien met dit getal.',
  whyKeptBefore: 'Je hebt deze plek eerder zo gelaten.',

  manualFormula: 'Het is deel van een formule.',
  manualSheetName: 'Het is de naam van een blad.',
  manualAutoDate: 'Het is een datum die het programma zelf invult.',
  manualField: 'Het is deel van een veld.',
  manualChartData: 'Het komt uit de gegevens van een grafiek.',
  manualCode: 'Het staat in code, of in een deel van de pagina dat niet wordt getoond.',
  manualEncoding: 'Het bestand is niet opgeslagen als UTF-8.',
  manualFormat: 'De app wijzigt geen bestanden in deze indeling.',
  manualFileName: 'Het staat in de bestandsnaam.',
} satisfies Record<keyof typeof en, string>
