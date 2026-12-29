import type { en } from './en'

/** "을(를)" and the like become the one that fits what stands before (`SaveNoticeBar.tsx`) */
export const ko = {
  changed: '{name}을(를) {value}(으)로 바꿨습니다.',
  changedMore: '{name}을(를) {value}(으)로 바꿨습니다(외 {count}개).',
  left: '{project}의 다른 문서 {documents}개에 옛 내용이 {places}곳 남아 있습니다.',
  linkDiffers: '{file}의 {label}과(와) 다릅니다.',
  linkDiffersFile: '{file}과(와) 다릅니다.',
  align: '맞출 곳 보기',
  keep: '이 문서만 다르게',
  openFile: '{file} 열기',
  close: '닫기',
  line: '문서에서 바뀐 공통 내용',
  reach: '{key}을(를) 누르면 이 알림으로 갑니다.',
} satisfies Record<keyof typeof en, string>
