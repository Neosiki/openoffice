import type { en } from './en'

export const ko = {
  settings: '설정',
  back: '문서 목록으로',
  readFailed: '프로젝트를 읽지 못했습니다.',
  tryAgain: '다시 시도',
  newer:
    '더 새로운 버전의 GenOffice에서 쓴 공통 내용입니다. 여기서는 볼 수만 있습니다. 고치려면 앱을 업데이트해 주세요.',
  unwritable: '이 폴더에 쓸 수 없어 공통 내용과 문서 목록을 바꿀 수 없습니다.',
  failedMissing: '하지 못했습니다. 이미 없어진 항목입니다.',
  failedUnwritable: '이 폴더에 쓸 수 없어 저장하지 못했습니다.',
  failedNewer: '더 새로운 버전의 GenOffice에서 쓴 공통 내용이라 저장하지 못했습니다.',
  failedFull: '공통 내용을 더 넣을 자리가 없습니다. 쓰지 않는 것을 먼저 빼 주세요.',
  failed: '하지 못했습니다. 다시 시도해 주세요.',
} satisfies Record<keyof typeof en, string>
