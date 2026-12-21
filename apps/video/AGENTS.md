# apps/video (`@genoffice/video`)

영상 편집기다. 배포 전 시험 중이다(결정 0247). 컷, 자막, 효과가 든 영상을 고쳐 MP4로 내보낸다. **편집 도구와 FFmpeg는 설치본에 넣지 않고, 사람이 설정에서 추가한다**(결정 0254). 설치본에서는 `release.json`의 `released`가 `true`가 되기 전까지 추가하는 줄도 보이지 않고, 잇는 코드만 껍데기 앱 번들에 꺼진 채로 든다. 시험 방법과 배포 조건은 `docs/plans/video-editor.md` 4절.

## 맡은 범위

편집 화면과 프로젝트 형식은 공개된 편집 도구(MIT)의 것이다. 도구는 저장소에 싣지 않고 빌드할 때 받아 `out/kit/`에 놓는다(`vendor/video-kit/README.md`). 여기에는 잇는 코드만 있다.

- `host/`: 유틸리티 프로세스에서 도는 평범한 JavaScript. 도구를 실행 중에 불러오므로 묶지 않는다.
  - `studio-host.mjs`: 도구의 로컬 서버를 127.0.0.1의 빈 포트에 띄우고 앱의 요청에 답한다.
  - `guard.cjs`: 바깥 연결과 정해 두지 않은 프로그램을 막는다. 하위 Node 프로세스에도 `NODE_OPTIONS`로 실린다.
  - `editor-page.mjs`: 도구의 화면에 앱의 언어와 밝기를 넣고, 도구 제작사의 메뉴와 단추, 내용이 없는 자료 탭, 눌러도 실패하는 것(`NOT_WORKING`: 얼굴 보정, 커버, 브라우저로 그리는 내보내기)을 숨긴다. 내보내기 단추는 앱의 내보내기를 부른다. AI가 저장한 영상을 화면이 알아보게 한다(`knowOwnEdits`).
  - `film-ops.mjs`(순수), `film-edit.mjs`(파일): AI가 부르는 편집 명령과 되돌리기.
  - `library.mjs`: 이음오피스의 전환과 필터 목록. 빌드가 도구의 자료실에 합치고, AI 명령과 지침도 이 목록을 쓴다. 바꾸면 `tools/video-library-pictures.cjs`로 그림을 다시 그린다.
  - `sound-library.mjs`: 앱의 효과음과 음악을 도구의 자료실에 보인다. 빌드가 도구의 `studio/server/library.mjs`에 넣은 두 고리가 실행 중에 `globalThis.ieumSounds`(`index`, `locate`)를 묻는다. 무엇이 있는지는 앱에서 읽으므로 효과음 하나를 바꿔도 묶음을 다시 내지 않는다. 폴더 밖으로 나가는 자리(`..`, 절대 경로, 밖을 가리키는 링크)는 없는 것으로 답한다.
  - `background-color.mjs`: 한 색 배경의 색을 영상 한 장면의 가장자리에서 읽는다. 사람이 켤 때와 AI의 `remove_color`가 함께 쓴다.
  - `own-words.mjs`: 도구의 화면 글 대신 보일 우리 글.
  - `titles.mjs`: 제목의 꾸밈, 움직임, 글꼴 목록. `film-titles.mjs`: AI의 제목 명령(`add_title`, `edit_title`). 사람이 꾸밈을 눌러 넣은 것과 같은 클립을 만든다.
  - `film-looks.mjs`: AI의 전환·필터 명령. 계산은 도구의 코드(`out/kit/edit-model.mjs`)가 한다.
  - `speech.mjs`: 도구의 "이 PC의 서비스" 자리에 앱의 받아쓰기를 넣고(`hearWith`), AI의 자막 만들기를 처리한다. `speech-run.mjs`: 실제로 받아 적는 프로세스. 소리를 조용한 곳에서 90초 안쪽으로 나눠 듣는다.
  - `fast-export.mjs`, `frame-check.mjs`: 내보내기. 컷과 자막, 제목만 있는 구간은 FFmpeg가 파일에서 바로 읽고, 효과가 있는 구간은 숨은 창이 그린다. `title-overlays.mjs`: 제목을 영상에서 떼어 내 투명한 그림으로 얹는다. 가만히 있는 동안은 한 장, 움직이는 동안만 프레임마다 한 장이다.
- `sounds/`: 효과음 목록(`sounds.json`), 효과음 파일과 파형 그림, 음악의 파형 그림. 앱과 함께 실리고(설치본은 `modules/video/sounds`, `IEUM_VIDEO_SOUNDS`) 묶음에는 들지 않는다. 음악 파일은 처음 쓸 때 받아 `<userData>/video/sounds/`(`IEUM_VIDEO_MUSIC`)에 둔다. 묶음 폴더(`video/addon/`) 밖이라 묶음을 새로 받아도 남는다.
- `src/main/`: 탭, 전용 세션, 서버와 주고받기, 숨은 창(`film-page.ts`), 주소 규칙(`video-guard.ts`), 설정에서 추가한 묶음(`addon.ts`: 받기·확인·풀기·지우기), 서버를 끝낼 때(`linger.ts`), 받아쓰기(`speech.ts`: 묻기·받기·멈추기·지우기, `speech-model.ts`: 모델 파일). 껍데기 앱의 메인 번들에 함께 묶인다.
- `src/renderer/`: 편집 화면 틀(iframe), 공용 AI 창, 내보내기 상태 줄, 받아쓰기 질문과 진행(`SpeechStatus.tsx`).

## 지킬 것

- 묶음은 `release.json`에 적힌 크기와 SHA-256이 맞을 때만 푼다. 다 푼 폴더에만 `.ready`가 있고, 없으면 없는 것으로 친다. 사람이 누르지 않았는데 받지 않는다.
- 묶음은 편집 도구(`out/kit`)와 FFmpeg다. `host/`, `src/`는 앱에 실린다. `vendor/video-kit`, `apps/video/library`, `host/library.mjs`·`titles.mjs`·`film-looks.mjs`처럼 `out/kit`을 바꾸는 것을 고치면 배포 뒤에는 새 묶음을 내야 하고, 추가한 사람이 다시 받아야 한다. 효과음과 음악을 자료실에 보이는 고리(`CHANGES`의 "the app's sounds" 두 곳)도 도구를 바꾸므로, 이미 추가한 사람에게는 다음 묶음과 함께 간다. 그 전의 묶음에서는 효과음·음악 탭이 비어 있다. 소리 자체(`sounds/`)는 앱에 실리므로 바꿔도 새 묶음이 필요 없다.
- 서버는 마지막 탭이 닫히고 20초 뒤, 남은 일(내보내기 등)이 없을 때 스스로 끝난다. 새 일을 `ask` 밖에서 시키면 일하는 중에 끝날 수 있다.
- 마이크는 편집 화면의 녹음에만 준다(`isAllowedVideoPermission`). 녹음은 프로젝트의 `assets/`에만 남고 밖으로 나가지 않는다. 카메라와 화면 녹화, 영상 안에 든 웹 페이지의 요청은 거절한다.
- 말소리는 PC 안에서만 받아 적는다(결정 0250). 소리도 받아 적은 글도 바깥 받아쓰기 서비스로 보내지 않는다. 밖으로 나가는 것은 모델을 한 번 받는 요청뿐이고, 사용자가 [받기]를 누른 뒤에만 간다. AI는 `caption_speech` 도구로 같은 일을 시키고, 같은 질문이 뜬다.
- 말소리로 만든 자막은 손대지 않은 동안 컷을 따라 다시 만들어진다. AI의 편집도 자막 줄을 직접 옮기지 않고 같은 일을 시킨 뒤에(`syncSpeechCaptions`) 그 결과까지 한 단계로 기억한다. 따로 옮기면 잘린 말이 자막에 남고, 되돌리기도 막힌다.
- 영상의 시각은 1000분의 1초로 저장된다. 편집 명령의 계산도 그 단위로 한다(`tidy`). 더 잘게 계산하면 자른 자리에 0.001초짜리 조각이 남는다.
- AI에게 영상의 장면과 소리를 보내지 않는다. 클립 표, 자막 글, 소재 파일 이름만 간다. 이것을 바꾸면 `PRIVACY.md`와 첫 연결 안내도 바꿔야 한다.
- 편집 명령 한 묶음은 전부 되거나 하나도 되지 않는다. 사람이 그 사이에 고쳤으면 쓰지 않는다.
- FFmpeg로 바로 읽은 프레임은 화면이 그린 프레임과 견줘서 같을 때만 쓴다(`frame-check.mjs`). 기준값을 풀기 전에 한 프레임 늦음, 색조 5%, 2픽셀 밀림이 여전히 걸리는지 본다.
- 필터가 걸린 소재는 화면을 열기 전에 필터를 입힌 사본을 먼저 만든다(`filteredFootage`). 화면이 먼저 열리면 그리는 도중에 사본으로 바뀌면서 전환 모양이 사라진다.
- FFmpeg의 영상 → RGB 빠른 변환은 폭이 16의 배수가 아니면(1080 세로 영상) 오른쪽 몇 픽셀을 검게 남긴다. RGB로 바꿀 때는 `accurate_rnd+full_chroma_int`를 쓴다.

## 실행과 시험

```
npm run build -w @genoffice/video && npm run build -w @genoffice/shell
node tools/video-trial.mjs <폴더>          # 설치된 앱과 따로 된 설정·프로젝트로 띄운다(--build면 먼저 다시 빌드)
IEUM_VIDEO=1 npx electron apps/shell      # 직접 띄울 때. IEUM_VIDEO_KIT(다른 도구 폴더), IEUM_VIDEO_LIBRARY,
                                          # IEUM_VIDEO_FFMPEG, IEUM_VIDEO_TRACE=1은 선택
npm test -w @genoffice/video
node vendor/video-kit/pack.mjs            # 추가할 묶음을 만든다. 개발 실행의 설정에 [추가]가 생긴다(--quick은 빠르게)
```

시험 창을 화면 밖에 두면 Windows가 가려진 창으로 보아 편집 화면이 멈춘다. `--disable-features=CalculateNativeWinOcclusion`을 준다.
