import type { zh } from './zh'

export const ko = {
  pdfWordsTurn: '글자로 바꾸기',
  pdfWordsToText: '글자로',
  pdfWordsCorrect: '틀린 글자는 여기서 고칠 수 있습니다.',
  pdfWordsNothing: '글자를 읽지 못했습니다. 직접 적을 수 있습니다.',
  pdfWordsBox: '글상자로 바꾸기',
  pdfWordsCopy: '글만 복사',
  pdfWordsCopied: '글을 복사했습니다',
  pdfWordsCopyFailed: '글을 복사하지 못했습니다',
  pdfWordsReading: '손글씨를 읽는 중',
  pdfWordsReadFailed: '손글씨를 읽지 못했습니다. 다시 시도하세요.',
  pdfWordsTitle: '손글씨 인식',
  pdfWordsAbout:
    '손글씨를 글자로 바꾸거나 찾으려면 인식 자료(약 20MB)를 한 번 받아야 합니다. 받은 뒤에는 인터넷 없이 됩니다.',
  pdfWordsStays: '쓴 글씨는 이 기기 안에서만 읽고 밖으로 보내지 않습니다.',
  pdfWordsMlKit:
    'Android에서는 Google ML Kit가 기기 정보, 앱 버전, 오류 코드 같은 사용 지표를 Google로 보냅니다.',
  pdfWordsWifi: 'Wi‑Fi에서만 받기',
  pdfWordsGet: '받기',
  pdfWordsGetting: '인식 자료를 받는 중',
  pdfWordsGettingOn: '이 창을 닫아도 계속 받습니다.',
  pdfWordsReady: '손글씨 인식 자료를 받았습니다',
  pdfWordsOffline: '인터넷에 연결되어 있지 않습니다. 연결한 뒤 다시 받으세요.',
  pdfWordsNoWifi:
    'Wi‑Fi에 연결되어 있지 않습니다. Wi‑Fi에 연결하거나 위의 스위치를 끄고 다시 받으세요.',
  pdfWordsNoSpace: '저장 공간이 모자랍니다. 자리를 비운 뒤 다시 받으세요.',
  pdfWordsNotHere: '이 기기에서는 손글씨를 읽을 수 없습니다.',
  pdfWordsFailed: '인식 자료를 받지 못했습니다. 잠시 뒤 다시 받으세요.',
  pdfWordsFind: '손글씨도 찾기',
  pdfWordsFindClose: '손글씨 찾기 권하지 않기',
  pdfWordsHit: '손글씨',
} as const satisfies Record<keyof typeof zh, string>
