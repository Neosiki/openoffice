import type { en } from './en'

export const ko = {
  title: '설정',
  general: '일반',
  folder: '폴더',
  switches: 'AI가 읽고 적는 것',
  gone: '이 프로젝트는 이제 목록에 없습니다. 홈의 프로젝트에서 폴더를 다시 추가할 수 있습니다.',
  list: '프로젝트 목록',

  homeOld: '옛 내용 {count}',
  homeToConfirm: '확인할 문서 {count}',
} satisfies Record<keyof typeof en, string>
