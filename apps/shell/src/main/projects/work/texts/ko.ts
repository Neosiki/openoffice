import type { WorkTexts } from './en'

export const ko: WorkTexts = {
  note: {
    started: '문서 {count}개를 쓰기 시작했습니다.',
    made: '{name} 문서를 만들었습니다.',
    madeAsHwpx: '{name} 문서를 만들었습니다. .hwp로는 만들 수 없어 .hwpx로 만들었습니다.',
    asking: '{name}에 물어볼 것이 {count}개 있습니다.',
    stopped: '문서 {count}개를 멈췄습니다.',
    allMade: '새 문서 {count}개를 모두 만들었습니다.',
    answerFailed: '마무리 답을 쓰지 못했습니다.',
  },
  shell: {
    closingMessage: '문서를 아직 쓰고 있습니다.',
    closingDetail:
      '문서 {count}개가 남았습니다. 지금 닫으면 멈추고, 다음에 열 때 이어서 할 수 있습니다.',
    stopAndClose: '멈추고 닫기',
    keepWriting: '계속 쓰기',
    notifyAsking: '{name}에 물어볼 것이 있습니다.',
    notifyStopped: '멈춘 문서: {names}',
    notifyFinished: '새 문서를 모두 만들었습니다: {names}',
    moreNames: '{names} 외 {count}개',
  },
}
