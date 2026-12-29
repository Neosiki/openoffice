import type { en } from './en'

export const cs = {
  settings: 'Nastavení',
  back: 'Zpět k dokumentům',
  readFailed: 'Tento projekt se nepodařilo přečíst.',
  tryAgain: 'Zkusit znovu',
  newer:
    'Společný obsah zapsala novější verze GenOffice. Tady si ho můžete jen prohlédnout. Chcete-li ho změnit, aktualizujte aplikaci.',
  unwritable:
    'Do této složky nelze zapisovat, proto nelze měnit společný obsah ani seznamy dokumentů.',
  failedMissing: 'Nepodařilo se: tato položka už neexistuje.',
  failedUnwritable: 'Neuloženo: do této složky nelze zapisovat.',
  failedNewer: 'Neuloženo: společný obsah zapsala novější verze GenOffice.',
  failedFull: 'Na další společný obsah už není místo. Nejdřív něco odeberte.',
  failed: 'Nepodařilo se. Zkuste to znovu.',
} satisfies Record<keyof typeof en, string>
