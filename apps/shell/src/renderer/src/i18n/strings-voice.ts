import type { Lang } from '@genoffice/i18n'

/**
 * What the shell says about recordings. Korean and English while voice notes are
 * on trial; the other languages read English until they are released.
 */
const ko = {
  recording: '녹음 중',
  paused: '녹음 멈춤',
  showRecording: '녹음 화면으로 가기',
  unsavedTitle: '저장하지 않은 녹음',
  recordedOn: '{when} 녹음',
  addedTo: '{name}에 이어서 녹음',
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
}

const en: typeof ko = {
  recording: 'Recording',
  paused: 'Paused',
  showRecording: 'Go to the recording',
  unsavedTitle: 'Unsaved recordings',
  recordedOn: 'Recorded {when}',
  addedTo: 'Recorded onto {name}',
  checking: 'Checking',
  open: 'Open',
  delete: 'Delete',
  openOne: 'Open {name}',
  deleteOne: 'Delete {name}',
  models: 'Transcription models',
  modelsDesc:
    'The models that turn recordings into text use {size} on this computer. When deleted, they are downloaded again the next time they are needed.',
  modelsDelete: 'Delete the models',
  modelsConfirm:
    'Delete the transcription models? A transcription that is running stops. Recordings and text stay.',
  modelsFailed: 'The models could not be deleted.',
}

export type VoiceStringKey = keyof typeof ko

export function voiceText(
  lang: Lang,
  key: VoiceStringKey,
  params: Record<string, string> = {},
): string {
  const text = (lang === 'ko' ? ko : en)[key]
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => params[name] ?? whole)
}
