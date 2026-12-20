# vendor/speech-kit — 영상의 말을 받아 적는 프로그램

영상 편집기(`apps/video`)의 자동 자막이 쓴다. PC 안에서만 돌고, 소리를 밖으로 보내지 않는다. 이 폴더에는 프로그램 코드를 두지 않는다. 판과 해시만 둔다(결정 0250).

| 파일          | 내용                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------- |
| `kit.json`    | 공통 패키지, 운영체제별 패키지, 주소, npm 무결성 해시(SHA-512), 뺄 목록(`remove`)              |
| `prepare.mjs` | 빌드 단계. 빌드하는 PC의 운영체제 것만 `apps/video/out/speech/node_modules/`에 놓는다(약 15MB) |
| `.cache/`     | 내려받은 묶음. git에 넣지 않는다                                                               |

- 프로그램은 transcribe.cpp(npm `transcribe-cpp`, MIT)이고, 그것이 쓰는 `koffi`(MIT)가 함께 든다.
- `npm run build -w @genoffice/video`가 부른다. 같은 설정으로 만든 결과가 있으면 아무것도 하지 않는다. 해시가 다르거나 프로그램이 떠지지 않으면 빌드가 실패한다.
- `kit.json`에 없는 운영체제에서는 아무것도 놓지 않는다. 그러면 편집기에 말소리 자막이 나오지 않는다.

## 빼는 것

- 그래픽 칩으로 계산하는 부분(`ggml-vulkan`)을 뺀다. 43MB인데, 내장 그래픽에서 CPU와 걸린 시간이 거의 같았다(6분을 19초와 22초).
- `koffi`의 `src/`는 실행할 때 읽으므로 빼지 않는다.

## 모델

모델은 여기에 없다. 사용자가 자막을 처음 만들 때 물어보고 한 번 받는다(386MB). 파일, 주소, 해시는 `apps/video/src/main/speech-model.ts`에 있다. Cohere Transcribe 2 Nano(Apache-2.0)를 이 프로그램이 읽는 꼴로 바꿔 올린 것이고, 올린 사람이 파일을 바꿔도 같은 것을 받도록 커밋과 해시를 함께 고정한다.

## 알아 둘 것

- Windows에서는 Visual C++ 재배포 패키지 14.40 이상이 있어야 한다. 그보다 낮으면 프로그램이 오류 없이 꺼진다. 설치본에 실을 때 함께 챙긴다.
- 받아 적는 일은 따로 띄운 프로세스(`apps/video/host/speech-run.mjs`)에서 한다. 여기서 죽어도 편집기는 그대로다.

## 판 올리기

1. `kit.json`의 판, 주소, 해시를 함께 바꾼다. 해시는 `npm view <이름>@<판> dist.integrity`로 본다. 운영체제별 패키지의 판은 `transcribe-cpp`와 같아야 한다.
2. `node vendor/speech-kit/prepare.mjs` 뒤에 `npm test -w @genoffice/video`.
3. 앱에서 한국어 영상의 자막을 만들어 시각과 글이 맞는지 본다.
