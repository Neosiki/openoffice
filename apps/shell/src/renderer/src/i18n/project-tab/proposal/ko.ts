import type { en } from './en'

export const ko = {
  title: '공통 내용 바꾸기',
  lead: '고른 것만 바뀝니다. 문서는 맞출 곳에서 맞추기를 눌러야 바뀝니다.',
  isNew: '새로 더함:',
  becomes: '다음으로 바꿈:',
  from: 'AI가 본 곳: {file}',
  changedSince: '제안이 나온 뒤에 지금 값이 바뀌었습니다.',
  goneSince: '제안이 나온 뒤에 공통 내용에서 빠졌습니다. 고르면 새로 더합니다.',
  apply: '바꾸고 맞출 곳 보기',
  add: '공통 내용에 더하기',
  dismiss: '그만두기',

  applied: '반영함',
  dismissed: '그만둠',
  leftOut: '뺌',
  tickedOnly: '고른 것만 공통 내용에 넣었습니다.',
  unknown: '이 제안은 만든 PC에서만 볼 수 있습니다.',
} satisfies Record<keyof typeof en, string>
