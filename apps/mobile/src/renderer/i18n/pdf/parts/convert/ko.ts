import type { zh } from './zh'

export const ko = {
  pdfConvertMenu: '워드·엑셀·그림으로 바꾸기',
  pdfConvertTitle: '다른 형식으로 바꾸기',
  pdfConvertFormat: '형식',
  pdfConvertWord: '워드',
  pdfConvertExcel: '엑셀',
  pdfConvertPicture: '그림',
  pdfConvertText: '글',
  pdfConvertPages: '쪽',
  pdfConvertAllPages: '모두',
  pdfConvertThisPage: '지금 쪽',
  pdfConvertSomePages: '고르기',
  pdfConvertNote:
    '이 기기에서 바꾸고 밖으로 보내지 않습니다. 원본은 그대로 두고 새 파일을 만듭니다. 복잡한 쪽은 모양이 달라질 수 있습니다.',
  pdfConvertMarks:
    '필기, 형광펜, 글상자, 넣은 사진 등은 글로 옮기는 쪽에 들어가지 않습니다. 함께 담으려면 그림으로 바꾸세요.',
  pdfConvertTape: '테이프로 가린 글은 만든 파일에 그대로 보입니다.',
  pdfConvertMemos: '메모의 내용은 만든 파일에 들어가지 않습니다.',
  pdfConvertMakeWord: '워드 파일 만들기',
  pdfConvertMakeExcel: '엑셀 파일 만들기',
  pdfConvertMakePicture: '그림 파일 만들기',
  pdfConvertMakeText: '글 파일 만들기',
  pdfConvertNoText: '스캔한 쪽이라 글자가 없습니다. 먼저 글자를 인식하면 바꿀 수 있습니다.',
  pdfConvertDenied: '이 문서는 내용을 복사할 수 없게 설정되어 있어 다른 형식으로 바꿀 수 없습니다.',
  pdfConvertAsPictures: '글로 옮기지 못한 쪽은 그림으로 넣었습니다: {pages}쪽',
  pdfConvertLeftOut: '옮기지 못한 쪽이 있습니다: {pages}쪽',
  pdfConvertNoPassword: '만든 파일에는 암호가 걸려 있지 않습니다.',
} as const satisfies Record<keyof typeof zh, string>
