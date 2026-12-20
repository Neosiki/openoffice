# voice-recorder

## 맡은 범위

녹음 노트의 소리를 맡는다. 소리를 디스크에 쓰는 일과 다시 푸는 일이 모두 여기 있다.

- `native/core`: Rust 라이브러리 `ieum-voice-core`. PC 녹음기, Android 서비스(JNI), iPhone(C)이 함께 쓴다.
  - `recorder`: 소리 조각을 받아 작업 폴더에 쓴다. `machine`: 끊김·잠듦·답에 무엇을 할지 정하는 순수한 상태 기계.
  - `session`: `session.json`의 형식(파일 맨 위 설명이 기준)과 꺼진 뒤의 복구. `opus_file`, `ogg`: 쓰기, 재기, 찾아가기, 자르기.
  - `formats`, `mp3`, `convert`, `range`: 연 소리 파일을 풀고, 16kHz와 Opus로 바꾸고, 시각 범위를 꺼낸다.
- `native/tool`: 앱이 부르는 명령줄 프로그램 `ieum-voice-tool`. 명령과 끝 코드는 `native/tool/src/main.rs` 맨 위에 있다.
- `native/recorder`, `src`: PC 녹음기 프로그램과 그것을 띄우고 다시 붙는 TypeScript.

## 맡지 않는 것 (경계)

- AAC는 풀지 않는다. 허용 라이선스의 부품이 없다. 시스템(PC는 Chromium)이 풀어서 `convert --pcm`의 표준 입력으로 준다.
- core는 스레드를 만들지 않고 시계를 읽지 않는다. 시각은 부르는 쪽이 `Now`로 넣고, 디스크 확정(`SyncJob`)도 부르는 쪽이 돌린다.
- 작업 폴더에서 쓰는 것은 `audio/NNNN.opus`와 `session.json`뿐이다. `note.json` 같은 나머지는 앱의 것이다.

## 항상 지켜야 하는 것

- **소리를 잃게 하지 않는다.** 소리를 지우는 길은 사람이 고른 `DiscardAndFinish` 하나다. 그 답은 묻고 있는 질문의 `confirmFromMs`와 같을 때만 듣는다.
- 쪽은 0.5초마다, 디스크 확정은 4초마다다. 프로그램이 꺼지면 1초, 전원이 나가면 5초라는 한도가 여기서 나온다.
- 디스크가 받지 않는 소리는 메모리에 두고 다시 쓴다. 버리지 않는다.
- 노트 시각은 표본 수로 센다. 밀리초는 적을 때만 만들고, 조각의 시작은 늘 앞 조각들의 합에서 계산한다. 조각 길이를 따로 반올림해 더하지 않는다.
- `Now.boot_ms`는 잠든 동안에도 가는 시계여야 한다. 벽시계로 잠듦을 재지 않는다. 사람이 시계를 바꾸면 녹음이 멈춘다.
- 소리 조각에는 **마지막 표본이 들어온 시각**을 붙이고, 사건과 `poll`보다 먼저 넘긴다. `poll`이 10초 동안 없으면 잠든 것으로 본다.
- `session.json`보다 소리 파일이 기준이다. 복구는 길이를 파일에서 다시 잰다. 녹음기가 쓰고 있는 폴더에 `recover`를 부르지 않는다.
- 밖에서 온 파일은 도구에서 푼다. 부품이 패닉하거나 메모리를 끝없이 잡아도 도구만 끝난다. 휴대폰처럼 앱 안에서 풀면 부르는 쪽이 패닉을 막아야 한다.
- 오류 줄과 로그에 파일 경로를 넣지 않는다.

## 이 모듈의 방식

- libopus는 CMake로 빌드한다. `scripts/build-native.mjs`가 Visual Studio Build Tools 안의 CMake와 Ninja를 찾는다. `cargo`를 직접 부를 때는 둘을 PATH에 넣고 `--config native/.cargo/config.toml`을 준다.
- 배포할 프로그램은 꼭 이 스크립트로 만든다. libopus가 자기 소스 경로를 프로그램에 남기므로 C 쪽 경로도 지워야 한다. 앞서 스크립트 없이 만든 `target/release`가 있으면 `cargo clean --release -p opusic-sys`부터 한다.
- Opus 라이브러리는 `codec.rs`만 안다.
- `native/core/tests/fixtures`의 작은 소리는 모두 수식으로 만든 같은 3초다. 만든 방법은 `tests/formats.rs`에 있다. 받은 음성을 넣지 않는다.

## 테스트

`npm run test -w @genoffice/voice-recorder && npm run typecheck -w @genoffice/voice-recorder`

세 시간 시험이 들어 있어 2~3분 걸린다. 라이선스: `cd native && cargo deny check licenses`.
