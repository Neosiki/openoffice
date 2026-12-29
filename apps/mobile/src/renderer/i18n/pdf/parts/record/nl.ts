import type { zh } from './zh'

export const nl = {
  pdfRecordTool: 'Opnemen',
  pdfRecordHint: 'Wat je schrijft bewaart zijn tijdstip',
  pdfRecordPause: 'Pauzeren',
  pdfRecordFinish: 'Beëindigen',
  pdfRecordBusy: 'Er wordt een spraaknotitie opgenomen. Beëindig die opname eerst.',
  pdfRecordAdded: 'De opname staat in het document · {time}, {size}',
  pdfRecordFailed:
    'De opname kon niet in het document worden gezet. Ze staat onder ‘Niet-opgeslagen opnamen’ op het startscherm.',
  pdfRecordListen: 'Opname beluisteren',
  pdfRecordList: 'Opnamen',
  pdfRecordMore: 'Meer voor {name}',
  pdfRecordDeleted: 'De opname is verwijderd. Na het opslaan is het geluid ook uit het bestand.',
} as const satisfies Record<keyof typeof zh, string>
