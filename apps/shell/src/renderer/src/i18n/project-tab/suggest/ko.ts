import type { en } from './en'

export const ko = {
  title: '여러 문서에 되풀이되는 값',
  titleCount: '여러 문서에 되풀이되는 값 {count}개',
  lead: '공통 내용에 넣어 두면, 하나를 바꿀 때 문서마다 맞출 곳을 찾아 줍니다. 이 PC 안에서 찾았습니다.',
  reading: '문서를 살펴보는 중…',
  none: '여러 문서에 되풀이되는 값이 더 없습니다.',
  take: '{name} 넣기',
  name: '{value}의 이름',
  used: '문서 {documents}개, {places}곳',
  link: '{file}의 {label} 칸과 같습니다. 이어 두면 그 칸이 바뀔 때 알려 줍니다.',
  dismiss: '다시 보지 않기',
  dismissed: '{name} 값은 다시 보이지 않습니다.',
  more: '더 보기 {count}',
  textHint: '장소처럼 글로 된 내용은 직접 더할 수 있습니다.',
  cancel: '취소',
  add: '{count}개 넣기',
} satisfies Record<keyof typeof en, string>
