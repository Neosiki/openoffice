import type { zh } from './zh'

export const ko = {
  appName: '영상',
  untitled: '새 영상',
  loading: '영상 편집기를 여는 중…',
  failEditor: '영상 편집기를 시작하지 못했습니다.',
  btnRetry: '다시 시도',
  menuOpenProject: '영상 프로젝트 열기…',
  menuExport: 'MP4로 내보내기…',
  exportFailed: '내보내지 못했습니다: {error}',
  exporting: '내보내는 중… {percent}%',
  exportDone: '{name}(으)로 저장했습니다.',
  exportShow: '폴더에서 보기',
  btnCancel: '취소',
  btnClose: '닫기',
} satisfies Record<keyof typeof zh, string>
