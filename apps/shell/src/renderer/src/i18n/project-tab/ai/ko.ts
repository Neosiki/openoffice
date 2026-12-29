import type { en } from './en'

export const ko = {
  title: '프로젝트 대화',
  open: '프로젝트 대화 펴기',
  collapse: '프로젝트 대화 접기',
  folderGone:
    '프로젝트 폴더를 찾을 수 없어 보내지 않았습니다. 폴더를 옮겼다면 설정에서 새 위치를 골라 주세요.',
} satisfies Record<keyof typeof en, string>
