import type { zh } from './zh'

export const ko = {
  recording: '녹음 중',
  paused: '녹음 멈춤',
  showRecording: '녹음 화면으로 가기',
  unsavedTitle: '저장하지 않은 녹음',
  recordedOn: '{when} 녹음',
  addedTo: '{name}에 이어서 녹음',
  unread: '읽지 못한 소리 있음',
  checking: '확인하는 중',
  open: '열기',
  delete: '지우기',
  openOne: '{name} 열기',
  deleteOne: '{name} 지우기',
  models: '받아쓰기 모델',
  modelsDesc:
    '녹음을 글로 옮기는 모델이 이 PC에서 {size}를 씁니다. 지우면 다음에 글로 옮길 때 다시 받습니다.',
  modelsDelete: '모델 지우기',
  modelsConfirm:
    '받아쓰기 모델을 지울까요? 글로 옮기는 중이면 멈춥니다. 녹음과 글은 그대로 둡니다.',
  modelsFailed: '모델을 지우지 못했습니다.',
} satisfies Record<keyof typeof zh, string>
