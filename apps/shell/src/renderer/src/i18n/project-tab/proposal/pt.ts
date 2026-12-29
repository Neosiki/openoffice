import type { en } from './en'

export const pt = {
  title: 'Alterar o conteúdo comum',
  lead: 'Só muda o que estiver marcado. Seus documentos ficam como estão até você uniformizá-los.',
  isNew: 'Novo:',
  becomes: 'passa a ser',
  from: 'A IA leu em {file}',
  changedSince: 'O valor atual mudou depois desta proposta.',
  goneSince: 'Isto foi removido do conteúdo comum depois da proposta. Seria adicionado de novo.',
  apply: 'Alterar e ver lugares a uniformizar',
  add: 'Adicionar ao conteúdo comum',
  dismiss: 'Dispensar',

  applied: 'Aplicado',
  dismissed: 'Dispensado',
  leftOut: 'Não incluído',
  tickedOnly: 'Só o que estava marcado foi aplicado.',
  unknown: 'Esta proposta só pode ser vista no PC em que foi feita.',
} satisfies Record<keyof typeof en, string>
