# voice

## 맡은 범위

녹음 노트(`.voicenote`)의 PC 편집기다. 지금은 뒷단이 있고 화면은 비어 있다.

- `src/main/voice-main.ts`: 탭, IPC, 껍데기 앱이 부르는 함수. Electron을 아는 얇은 층이다.
- `src/main/recording-desk.ts`: 앱 전체에 하나인 녹음. 시작, 앱이 새로 떴을 때 다시 붙기, 마치기, 표시와 메모.
- 열린 노트 하나를 맡는 규칙(`NoteDoc`, 맞추기, 옮기기의 쉼과 이어 하기, 저장하지 않은 녹음)은 휴대폰과 함께 쓰는 `packages/voice-note/src/doc`에 있다. `src/main/on-disk.ts`가 이 PC의 작업 폴더·노트 파일·소리 도구·엔진을 그 인터페이스에 맞추고, `note-doc.ts`와 `unsaved.ts`는 그것을 끼운 얇은 층이다. 규칙을 보는 시험은 이 모듈에 있다.
- `src/main/work-folders.ts`: 작업 폴더의 앱 쪽 파일. 파일 이름과 `note.json`의 꼴은 맨 위 설명이 기준이다.
- `src/main/note-file.ts`(읽기, 바꿔치기, 되읽어 맞대기), `sound-server.ts`(화면에 소리를 범위로), `questions.ts`, `notices.ts`, `recording-tray.ts`, `voice-session.ts`.
- `src/shared/ipc.ts`: 화면과의 약속. 화면이 무엇을 언제 불러야 하는지 여기 적혀 있다.

## 맡지 않는 것 (경계)

- 마이크와 소리 쓰기는 `packages/voice-recorder`, 글로 옮기기는 `packages/speech`, 노트의 꼴과 고치기는 `packages/voice-note`가 한다.
- 탭 줄, 창, Windows의 시계 옆 아이콘, 업데이트는 껍데기 앱의 것이다. `setVoiceShell`로 부르는 자리를 받고, `requestVoiceWindowClose`·`holdUpdateForRecording`·`recordingTrayEntry`를 내준다. 닫기가 취소되면 껍데기 앱이 `voiceCloseCancelled`를 부른다.
- AAC 소리 파일은 아직 글로 옮기지 못한다. `soundForEngine`이 들어갈 자리다.

## 항상 지켜야 하는 것

- **소리를 지우는 코드는 `work-folders.ts`에만 있다.** 길은 정해진 것뿐이다: 사람이 고른 버리기와 지우기(`discard`), 저장이 확인된 뒤(`soundIsSaved`), [소리 지우고 글만 남기기](`soundIsRemoved`). 시험이 다른 파일의 지우기를 막는다.
- **설치본이 아니면 앱은 녹음기를 스스로 찾지 않는다**(`packages/voice-recorder`의 `findRecorderProgram`). 저장소의 `target/release`에 있는 것은 실제 마이크를 연다. 개발 실행과 시험은 환경변수 `IEUM_VOICE_RECORDER`에 녹음기의 전체 경로를 적고, 적지 않으면 녹음은 'no-recorder'로 실패한다. 설치본은 이 변수를 보지 않고 `resources/native`의 것만 쓴다. 시험에서는 소리 파일만 듣는 시험용 녹음기(`target/debug`)만 적고 `IEUM_VOICE_TEST_INPUT`을 함께 준다.
- 저장이 확인됐다는 것은 새 파일을 다시 열어 소리를 바이트로 맞대어 본 것이다(`holdsSound`). 그 전에는 작업 폴더를 건드리지 않는다.
- 저장하지 않은 녹음을 나이로 지우지 않는다. 다른 편집기의 복구본 저장소(30일)에 넣지 않는다.
- 엔진이 들은 글은 묻지 않고 남기고, 사람이 고친 것은 사람이 저장할 때만 파일에 간다. 고친 것이 있는 동안, 그리고 더한 녹음이 저장되기 전에는 앱이 스스로 노트 파일에 쓰지 않는다.
- 다른 곳에서 바뀐 노트 파일을 덮어쓰지 않는다. 크기나 시각이 다르면 안의 내용을 맞대어 본 뒤에 판단하고, 바꿔치기 직전에 한 번 더 본다(`expected`). 저장하지 않은 고침(`draft.json`)은 고치기 시작한 때의 파일 내용(`madeOn`)을 함께 적어, 그사이 바뀐 파일 위에 되살리면 충돌로 다룬다.
- 소리가 든 파일 위에는 바로 쓰지 않는다. 한 번에 바꿔치기할 수 없는 곳이면 `not-replaced`로 멈추고 다른 자리를 묻는다.
- 노트 하나는 앱에서 한 탭에만 열린다. 여닫기와 지우기는 노트마다 `inTurn`으로 줄을 세우고(파일과 녹음 이름이 열쇠다), 열기 전과 뒤에 다른 탭을 본다. 줄을 앱에 하나로 두지 않는다. 답하지 않는 드라이브의 파일 하나가 모든 노트를 막는다. 녹음이 더해지는 중인 노트를 열면 그 녹음 화면이 나온다.
- 노트를 맞추는 일(`build`)은 끝까지 된 뒤에 한 번에 바꾼다(`become`). 도중에 실패하면 열린 노트는 그대로다.
- 저장하지 않은 고침은 가장 새 녹음의 폴더에 노트 전체로 들어 있다. 그 녹음을 지우거나, 노트가 그 녹음을 받을 수 없거나, 녹음을 읽을 수 없으면 앞부분을 노트로 돌려보낸 다음에 한다(`doc/kept-changes.ts`). 돌려보낼 수 없으면 지우기 전에 사람에게 말한다. 녹음에만 속하는 고침은 `own`으로 표시하고 시각을 그 녹음 처음부터 센다.
- 새 파일이 제자리에 놓이고 소리를 확인한 뒤의 정리 실패는 저장 실패가 아니다. 다음에 열 때 `isInFile`이 정리한다.
- 길이를 재지 못한 소리가 있는 노트에는 앱이 스스로 쓰지 않는다.
- 앱이 노트 파일에 쓰면 그 노트에 더해지는 중인 녹음의 `base`도 함께 고친다(`pointAdded`).
- 답하지 않는 녹음기를 찾는 동안(`searching`)에는 어느 폴더가 녹음 중인지 모른다. 그동안 끝나지 않은 폴더는 길이가 `null`이고 지울 수 없다.
- 녹음이 시작되는 폴더와 녹음 중인 폴더는 `isLive`다. `recover`를 부르면 녹음이 끝난 것으로 적히므로 먼저 본다.
- `NoteDoc`의 일은 `turn` 안에서 하나씩 한다. 엔진의 조각을 받는 `take`만 예외다. 저장이 엔진을 기다리기 때문에 `take`가 차례를 기다리면 서로 멈춘다.
- 탭의 세션은 마이크·카메라와 바깥 주소를 모두 거절한다.
- 소리, 글, 사람의 파일 경로를 로그와 오류에 넣지 않는다. 화면에 가는 오류는 `namingNoFile`을 거친다.

## 이 모듈의 방식

- 작업 폴더의 시각(`session.json`, `notes.json`)은 그 폴더의 소리 처음부터 센다. 노트 시각으로 바꾸는 곳은 `doc/compose.ts`뿐이다.
- 이어 녹음의 `base.sessionId`는 늘 맨 처음 폴더를 가리킨다. 이어 녹음 위에 또 이어도 같다.
- 사용자 프로토콜의 206은 물어본 끝까지 준다. 줄이면 Chromium이 파일이 거기서 끝난 것으로 안다.
- 소리 주소는 저장해도 바뀌지 않는다. 조각을 줄 때마다 지금 자리를 다시 묻는다.
- 문구는 한국어와 영어만 있고 나머지 언어는 영어로 나온다.

## 테스트

`npm run test -w @genoffice/voice && npm run typecheck -w @genoffice/voice`

`tests/real-recorder.test.ts`는 실제 녹음기를 띄워 앱을 죽였다 살린다. `IEUM_VOICE_RECORDER`에 `packages/voice-recorder`의 시험이 만든 `target/debug`의 녹음기를 적어야 돌고, 적지 않으면 건너뛴다. 소리 파일을 듣는 시험용이 아니면 띄우지 않고 실패한다.
