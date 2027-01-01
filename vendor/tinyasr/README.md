# vendor/tinyasr — 말을 글로 옮기는 엔진

[dkaraush/tinyasr](https://github.com/dkaraush/tinyasr)의 소스를 고치지 않고 옮긴 것이다(Apache-2.0, 커밋 `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`, 2026-12-29). `packages/voice-recorder/native/tool`의 `hear` 명령이 쓴다(결정 0315).

- 저장소 전체는 모델 때문에 1.3GB라 소스만 옮겼다. crates.io의 0.1.0은 라이선스가 GPL이던 때의 판이라 쓰지 않는다.
- 뺀 것: C 인터페이스(`ffi.rs`)와 표준 라이브러리 없는 환경용 조각(`no_std_runtime.rs`). `Cargo.toml`은 새로 썼다. `src/`의 나머지는 원본과 바이트까지 같다. **`src/`를 고치지 않는다.** 결함은 원본에 알리고 판을 올린다.
- `models/silero_vad.onnx.gz`는 원본 저장소에 든 Silero VAD(MIT)다. 말소리를 찾는 데 쓰고 프로그램 안에 함께 묶인다.
- 언어마다 다른 받아쓰기 모델은 여기에 없다. 처음 쓸 때 물어보고 받는다. 주소와 해시는 `packages/speech/src/models.ts`에 있다.

## 판 올리기

1. 원본의 `src/`를 그대로 옮기고 위의 두 파일을 뺀다. 커밋을 이 글에 적는다. 라이선스가 그대로 Apache-2.0인지 본다.
2. 모델 형식이 바뀌었으면 `packages/speech/src/models.ts`의 주소, 크기, 해시를 함께 바꾼다.
3. `npm run native:test -w @genoffice/voice-recorder`, `npm test -w @genoffice/speech`, `packages/speech/scripts/check-models.ts`.
