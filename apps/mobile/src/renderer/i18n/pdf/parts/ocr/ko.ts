import type { zh } from './zh'

export const ko = {
  pdfOcrOffer: '스캔한 쪽이 있어요',
  pdfOcrStart: '글자 인식',
  pdfOcrPreparing: '글자를 인식할 쪽을 찾는 중…',
  pdfOcrReading: '글자를 읽는 중… ({page}/{total}쪽)',
  pdfOcrStop: '멈추기',
  pdfOcrStopped: '{total}쪽 가운데 {done}쪽을 읽고 멈췄어요',
  pdfOcrResume: '이어서 읽기',
  pdfOcrRetry: '다시 시도',
  pdfOcrProtected:
    '암호가 걸린 문서에서는 스캔한 쪽의 글자를 인식하지 않아요. PDF 도구의 ‘{tool}’로 암호를 푼 사본에서는 할 수 있어요.',
  pdfOcrClose: '알림 닫기',
  pdfOcrMenu: '스캔한 쪽 글자 인식',
  pdfOcrDone: '글자를 모두 읽었어요. 이제 찾고 복사할 수 있어요.',
  pdfOcrDoneFailed: '글자를 읽었지만 읽지 못한 쪽이 있어요: {pages}',
  pdfOcrNoText: '스캔한 쪽에서 글자를 찾지 못했어요.',
  pdfOcrAllText: '글자를 새로 인식할 쪽이 없어요.',
  pdfOcrNotSaved: '문서는 저장했지만, 인식한 글자는 파일에 넣지 못했어요.',
  pdfOcrGettingModel: '처음 한 번만 받는 글자 인식 모델을 준비하고 있어요…',
} as const satisfies Record<keyof typeof zh, string>
