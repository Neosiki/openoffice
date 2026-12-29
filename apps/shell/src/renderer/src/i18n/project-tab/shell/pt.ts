import type { en } from './en'

export const pt = {
  settings: 'Configurações',
  back: 'Voltar aos documentos',
  readFailed: 'Não foi possível ler este projeto.',
  tryAgain: 'Tentar de novo',
  newer:
    'O conteúdo comum foi gravado por uma versão mais recente do GenOffice. Aqui você pode vê-lo. Para alterá-lo, atualize o aplicativo.',
  unwritable:
    'Não é possível gravar nesta pasta, então o conteúdo comum e as listas de documentos não podem ser alterados.',
  failedMissing: 'Não foi possível: esse item não existe mais.',
  failedUnwritable: 'Não foi salvo: não é possível gravar nesta pasta.',
  failedNewer:
    'Não foi salvo: o conteúdo comum foi gravado por uma versão mais recente do GenOffice.',
  failedFull: 'Não cabe mais conteúdo comum. Remova algo primeiro.',
  failed: 'Não deu certo. Tente de novo.',
} satisfies Record<keyof typeof en, string>
