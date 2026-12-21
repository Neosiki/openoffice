# scan-engine

## 맡은 범위

모바일(Android·iOS)과 PC(향후 WASM 연동)가 함께 쓰는 기기 안 문서 스캔 처리 엔진(순수 Rust)이다. 파일 시스템이나 네트워크에 닿지 않고 메모리 바이트(`&[u8]`)와 직렬화 가능한 설정값만으로 동작한다.

1단계에서 제공하는 기능:

- JPEG·PNG 읽기, EXIF 방향 반영, JPEG 쓰기(`codec.rs`)
- 네 점 원근 바로잡기와 ±45° 미세 회전, 90° 회전(`geometry.rs`, `bitmap.rs`)
- 보기 모양 4종(`original`, `clear`, `gray`, `bw`)(`looks.rs`)
- 화질별 크기 줄이기·JPEG 압축(`original`: 줄이지 않음, `balanced`: 긴 변 2400·JPEG 85, `compact`: 긴 변 1600·JPEG 75, 작은 그림은 키우지 않음)과 축소판 생성
- 고전 영상처리 기반 문서 모서리 찾기(네 점과 신뢰값, 모델 없음)(`detect.rs`)
- 원본 해시 + 원본 설정 + 쪽 설정에서 정규화한 SHA-256 열쇠 만들기(`key.rs`)

2단계(책 스캔)용 설정 필드(`kind = book`, `layout = spread`, `split`, `finger`, `part = left | right`)는 1단계에서도 받아 직렬화·열쇠 계산에 반영한다. 다만 실제 책 펴기·두 쪽 나누기·손가락 지우기는 2단계 작업에서 구현하며, 1단계에서는 "문서·한 쪽·전체"로 처리하고 판정값에 거짓 실패 표시(`dewarpFailed`, `splitFailed`, `fingerOverText`)를 남기지 않는다.

## 공개 형태

- 설정 구조체(JSON 직렬화, `formatVersion = 1` 포함):
  - `SourceSettings`: `formatVersion`, `kind`(`document`|`book`), `layout`(`single`|`spread`), `split`(정규화 `[0, 1]` 선 `topX`/`bottomX`, 선택), `finger`(bool), `order`(`left-first`|`right-first`)
  - `PageSettings`: `formatVersion`, `part`(`whole`|`left`|`right`), `quad`(EXIF 바로 세운 원본 기준 정규화 `[0.0, 1.0]` 시계 방향 네 점 `topLeft`, `topRight`, `bottomRight`, `bottomLeft`, 선택), `fineRotation`(도, ±45), `rotation90`(`0`|`90`|`180`|`270`), `look`(`original`|`clear`|`gray`|`bw`)
  - `Quality`: `original` | `balanced` | `compact`
- 공개 함수:
  - `render(source_bytes, source, page, quality) -> Result<RenderOutput, ScanError>`: 모든 설정이 처음 값이고 `Quality::Original`이면 헤더만 검사한 뒤 원본 바이트를 그대로 돌려준다(`diagnostics.passthrough == true`).
  - `thumbnail(source_bytes, source, page, max_long_side) -> Result<RenderOutput, ScanError>`: 축소판 JPEG를 만든다(작은 그림은 키우지 않음).
  - `detect_document(image_bytes) -> Result<DocumentDetection, ScanError>`: 문서 테두리 네 점(`quad`), 신뢰값(`confidence`, `0.0..=1.0`), 찾음 여부(`found`)를 돌려준다. 못 찾으면 전체 영역(`Quad::full_frame()`, `found = false`, `confidence = 0.0`).
  - `cache_key(source_sha256, source, page) -> String`: OCR 결과 보관용 정규화 SHA-256 64자리 소문자 16진 열쇠.
  - `render_cache_key(source_sha256, source, page, quality) -> String`: 화질별 처리 결과 캐시용 열쇠.

## 결정성 규칙 (기기·대상 간 바이트 일치)

같은 원본 바이트와 같은 설정값이면 x86_64, Android·iOS ARM64, `wasm32-unknown-unknown`에서 같은 출력 바이트가 나오도록 아래 경로를 강제한다.

- **JPEG 해독**: `zune-jpeg`를 `DecoderOptions::default().set_use_unsafe(false)`로 호출해 AVX2·NEON 경로를 끄고, 모든 아키텍처가 동일한 순수 Rust 스칼라 정수 IDCT와 색 변환을 탄다.
- **JPEG 부호화**: `image` 크레이트 내장 순수 Rust 고정소수 DCT(`i32`)와 고정 허프만 표(`JpegEncoder`)를 사용한다.
- **기하 변환**: 호모그래피 3×3 행렬은 표준 IEEE-754 사칙연산(`+ - * /`, FMA 미사용)으로 푼 뒤 `Q28` 정수(`i128`)로 양자화하고, 픽셀 루프와 이중선형 보간(`Q8`)은 100% 정수 연산으로 수행한다. 미세 회전의 `sin`/`cos`은 플랫폼 `libm`을 부르지 않고 `[-45°, +45°]` 범위에서 오차 `< 1e-16`인 7항 테일러 다항식으로 계산해 `Q24` 정수로 양자화한다.
- **보기 모양·크기 줄이기·모서리 찾기**: Rec.601 회색 변환(`19595 R + 38470 G + 7471 B`), 조명 추정·나누기·대비 곡선, 적분 영상 기반 Sauvola 이진화, 면적 상자 축소, 형태학 닫힘·Sobel·Otsu·Canny·볼록 껍질·사각형 단순화가 모두 정수 연산(`u32`/`u64`/`i64`/`i128`)으로만 동작한다.
- **열쇠 정규화**: 부동소수 좌표는 `1e-6` 정수, 회전각은 `1e-3`도 정수로 양자화하고 `-0.0`을 `0`으로 맞춘다.

위 구조 때문에 wasm32 실행기가 없는 환경에서도 x86_64와 wasm32가 동일한 정수 연산 경로를 실행함이 정적으로 보장된다.

## 맡지 않는 것 (경계)

- 파일 시스템 입출력, 묶음 저장소 관리, OCR 호출, UI 렌더링, 네트워크 호출은 맡지 않는다.
- PC PDF 압축(`packages/pdf-ops`의 compress)은 건드리지 않는다.
- 1단계에서는 `pkg/`(wasm-bindgen 묶음)와 JS 빌드 스크립트를 만들지 않고 `wasm32-unknown-unknown` 빌드 가능성만 유지한다.

## 알고리즘 출처

- 적응형 이진화(`Look::Bw`): J. Sauvola & M. Pietikainen, "Adaptive document image binarization", _Pattern Recognition_ 33(2), 2000 (64비트 적분 영상 기반 정수 구현).
- 전역 문턱값(문서 영역 후보 추출): N. Otsu, "A Threshold Selection Method from Gray-Level Histograms", _IEEE Trans. Systems, Man, and Cybernetics_ 9(1), 1979.
- 볼록 껍질 및 사각형 단순화: A. M. Andrew monotone chain (1979) + 최소 삼각형 면적 꼭짓점 제거(Visvalingam-Whyatt, 1993).
- 회색 휘도 계수: ITU-R BT.601 (`0.299 R + 0.587 G + 0.114 B`의 16비트 고정소수 근사).
- 의존 크레이트 라이선스는 `deny.toml` 허용 목록(MIT·Apache-2.0·BSD·Zlib 계열)을 지킨다.

## 시험

- 단위·통합 시험: `cargo test --manifest-path packages/scan-engine/Cargo.toml`
- wasm32 빌드 검사: `cargo check --manifest-path packages/scan-engine/Cargo.toml --target wasm32-unknown-unknown`
- 정적 검사: `cargo clippy --manifest-path packages/scan-engine/Cargo.toml --all-targets -- -D warnings`
- 라이선스 검사: `cargo deny check licenses --manifest-path packages/scan-engine/Cargo.toml`
- 시험 그림은 시험 코드가 합성해서 만든다. 실제 사진이나 책 이미지는 저장소에 넣지 않는다.
