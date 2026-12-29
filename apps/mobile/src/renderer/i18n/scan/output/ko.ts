import type { zh } from './zh'

export const ko = {
  scanPaperLabel: '용지 크기',
  scanPaperImageSize: '쪽 크기 그대로',
  scanQualityLabel: '화질',
  scanQualityOriginal: '원래 화질',
  scanQualityBalanced: '보통',
  scanQualityCompact: '작게',
  scanRecentNamesLabel: '최근 이름',
  scanCopyAllText: '글자 모두 복사',
  scanCopiedTextToast: '모든 쪽의 글자를 복사했습니다.',
  scanAskAi: 'AI에게 묻기',
  scanDeleteAfterExportConfirm: '내보내기가 끝났습니다. 이 묶음을 지울까요?',
  scanDeleteAfterExportDelete: '지우기',
  scanDeleteAfterExportKeep: '남기기',
  scanErrStorageFull: '저장 공간이 부족합니다. 묶음은 그대로 남아 있습니다.',
  scanErrCopyFailed: '글자를 복사하지 못했습니다.',
  scanMakeFile: '파일 만들기',
  scanSizeAbout: '약 {size}',
  scanResultKeep: '아직 저장하지 않았어요. 저장하거나 공유하면 파일로 남아요.',
  scanOcrModelLoading:
    '글자 인식 모델을 내려받고 있어요. 인터넷에 연결된 채로 잠시 뒤에 다시 시도해 주세요.',
} as const satisfies Record<keyof typeof zh, string>
