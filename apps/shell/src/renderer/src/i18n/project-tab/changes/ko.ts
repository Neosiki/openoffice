import type { en } from './en'

export const ko = {
  title: '{name}에서 고친 곳',
  titleCount: '{name}에서 고친 곳 {count}',
  lead: '고치기 전 사본이 있어 문서를 닫았다 열어도 되돌릴 수 있습니다. [확인함]을 누르면 사본을 지우고, 누르지 않아도 30일이 지나면 지웁니다.',
  reading: '고친 곳을 읽는 중…',
  none: '확인할 고친 곳이 없습니다.',
  changedTo: '다음으로 바뀜:',

  revertNote: '되돌려도 공통 내용의 값은 그대로입니다.',
  openNote: '열려 있는 문서입니다. 다시 열리면서 실행 취소 기록과 AI 창에 적던 글이 사라집니다.',
  openNoteNoAi: '열려 있는 문서입니다. 다시 열리면서 실행 취소 기록이 사라집니다.',
  revert: '되돌리기',
  ask: '그 뒤에 고친 내용도 사라집니다.',
  askNo: '그만두기',
  reverted: '고치기 전으로 되돌렸습니다.',
  revertedAt: '{when}에 되돌렸습니다.',
  undo: '되돌리기 취소',
  undone: '되돌리기를 취소했습니다.',
  stuck: '파일은 바꿨지만 열린 탭에는 옛 글이 보입니다. 문서를 닫았다가 다시 열어 주세요.',

  gone: '파일을 찾을 수 없습니다. 이름이 바뀌었을 수 있습니다. 마지막으로 고치기 전의 사본은 꺼낼 수 있습니다.',
  exportCopy: '다른 이름으로 꺼내기',
  exportFailed: '그 자리에 저장하지 못했습니다. 열려 있지 않은 다른 이름을 골라 주세요.',

  notReverted: '되돌리지 못했습니다.',
  notUndone: '되돌리기를 취소하지 못했습니다.',
  whyPassword: '암호를 건 문서라 되돌릴 수 없습니다.',
  whyNoCopy: '사본을 읽거나 만들 수 없습니다.',
  whyChangedSince: '그 사이 문서가 저장되었습니다. 확인하고 다시 해 주세요.',
  nothing: '이제 되돌릴 것이 없습니다.',

  confirm: '확인함',
} satisfies Record<keyof typeof en, string>
