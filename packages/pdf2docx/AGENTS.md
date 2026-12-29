# pdf2docx

## 맡은 범위

PDF를 편집 가능한 문서로 되살린다. PDFium으로 글자·이미지·벡터 경로를 뽑고(`src/extract`), 좌표만으로 줄·문단·단·표·목록·반복 머리글을 추론해 IR을 만들고(`src/analyze`), 형식별로 다시 조립한다: docx(`src/rebuild`), pptx(`src/rebuild-pptx`), xlsx(`src/rebuild-xlsx`). 스캔 페이지를 위한 OCR 정책(`src/ocr.ts`)과 OS OCR 보조 프로그램의 소스(`ocr-helper/`)도 여기 있다. 셸 메인 프로세스의 로컬 변환, PDF 앱, 명령줄 도구가 쓴다.

## 맡지 않는 것 (경계)

- PDF 보기, 주석, 텍스트 편집은 `apps/pdf`다.
- PDFium wasm을 읽고 초기화하는 일은 호출자가 한다(`init({ wasmBinary })` 뒤 `_PDFiumExt_Init()`). 초기화된 모듈을 `ConvertOptions.pdfium`으로 넘겨받는다.
- OOXML 직렬화 규칙은 `packages/docx-engine`과 `packages/pptx-engine`이 갖는다. 이 패키지는 그 공개 API에 블록을 넘길 뿐이다. xlsx만 예외로 `rebuild-xlsx/workbook.ts`가 새 통합 문서를 직접 쓰고 `packages/xlsx-gateway`를 쓰지 않는다.
- 문자 인식 엔진 자체는 OS의 것이다. 이 패키지는 인식 결과를 받아들일지 정하는 정책과, OS 엔진을 부르는 보조 프로그램만 가진다.
- 첨부 파일의 평문 추출은 `packages/file-parse`다. AI 모델은 부르지 않는다. 분석은 전부 기하 규칙이다.

## 항상 지켜야 하는 것

- 망가진 텍스트보다 충실한 이미지가 낫다. 페이지 신뢰도가 0.5(`PAGE_CONFIDENCE_MIN`) 미만이거나, 텍스트 인코딩을 믿을 수 없거나, 그려진 내용 대부분을 IR이 잃은 페이지는 전체 페이지 이미지로 내보내고 `pageResults`에 `degraded`와 사유를 남긴다. 파일에 없는 쪽은 그릴 것도 없으므로 `lost`로 적고 뺀다. 깨진 글자나 빈 페이지를 조용히 내보내지 않는다.
- OCR은 덧붙이는 경로다. 쓸 만한 텍스트 레이어가 있는 페이지는 들어가지 않는다. 엔진 실패, 글자 8자 미만, 평균 신뢰도 0.55 미만, 종이 색 비율 0.45 미만 등 어느 관문에서든 걸리면 전체 페이지 이미지로 돌아간다.
- `OcrEngine`은 동기 함수여야 한다. 파이프라인이 동기 PDFium 문서 범위 안에서 돈다. 보조 프로그램은 `spawnSync`로 부르고 제한은 30초, 출력 64 MiB다.
- `src/index.ts`에서 `ocr-vision.ts`를 내보내지 않는다. `node:child_process`를 끌어오기 때문이고, Node에서 도는 호출자가 직접 import해 `ConvertOptions.ocr`로 넘긴다.
- OCR 보조 프로그램은 `windowsHide: true`로 띄운다. `win-ocr.exe`는 콘솔 프로그램이라, 콘솔이 없는 앱에서 숨기지 않고 띄우면 쪽마다 콘솔 창이 열렸다 닫힌다(의견 시트 250행). 원본에는 없는 옵션이므로 원본을 받아올 때 지키고, 시험 `tests/ocr-vision-spawn.test.ts`가 본다. 변환 결과에는 닿지 않는다.
- `ocr-vision.ts`는 도우미 출력 해석(`parseHelperOcrOutput`)과 한도 상수(`HELPER_MAX_BUFFER`, `HELPER_TIMEOUT_MS`)를 함께 내보낸다. `apps/pdf`의 비동기 OCR 실행기가 규약을 중복 구현하지 않고 재사용하기 위한 것이며, 동기 `OcrEngine`의 동작은 그대로다.
- 형제 패키지는 패키지 이름이 아니라 상대 경로(`../../../docx-engine/src/index` 등)로 import한다. `node_modules`가 다른 체크아웃으로 이어진 작업 트리에서는 패키지 이름이 엉뚱한 사본을 실행한다. 이 import를 패키지 이름으로 "정리"하지 않는다.
- Electron을 import하지 않는다.
- PDF를 열지 못하면(암호 등) `PdfLoadError`를 코드와 함께 던진다. 조용히 빈 결과를 돌려주지 않는다.
- 엔진 동작은 원본(GenOffice)의 수정을 받아올 때 바뀐다. 예외는 사람이 정해 아래 "원본과 다른 점"에 적은 수정뿐이다(결정 0058, 0278). 새 규칙은 새 파일에 두고 있던 파일에는 부르는 줄만 더한다. IR에 더하는 필드는 선택이다. 파일 이동, 재포맷, 이름 변경을 하지 않는다.

## 이 모듈의 방식

- `extractIrDocument`(`pipeline.ts`)가 세 출력 형식의 공통 줄기다. 추출 → 반복되는 머리글·바닥글 가려내기 → 페이지 분석 → 신뢰도에 따른 강등. 형식마다 정책이 갈리는 곳은 옵션으로 연다. `cellData`(xlsx)는 글자가 남아 있으면 레이아웃 사유의 강등을 건너뛰고, `absoluteLayout`(pptx)은 블록 겹침 같은 흐름 전용 신호로 신뢰도를 깎지 않는다. `wordMarks`(docx)는 그린 글머리표와 첨자를 찾는다. `convertPdfToDocx`만 켜고, 문서 나무(`packages/pdf-structure`)에서는 켜지 않는다. 문단이 나뉘면 저장된 번역을 찾지 못한다.
- docx 조립은 빈 문서를 만들어 파싱한 뒤 블록을 저장 함수에 넘기는 방식이다(`buildBlankDocx` → `parseDocx` → `saveDocx`). 단위는 docx-engine 관례를 따른다. 길이는 twip, 글자 크기는 반포인트, 이미지 표시 크기는 CSS px다.
- 결과가 PC에 설치된 글꼴에 따라 달라진다. 조립 단계가 `packages/font-metrics`로 출력 글꼴의 실제 폭을 재어 넘치는 줄의 자간과 글자 크기를 조이고(`rebuild/fit.ts`), 설치되지 않은 패밀리를 치수가 맞는 설치 글꼴로 바꾼다(`rebuild/fontmap.ts`). 같은 PDF라도 글꼴 구성이 다른 PC에서는 출력이 다를 수 있다.
- 줄 맞춤은 조이기만 한다. 음수 자간은 0.05em까지, 글자 크기는 0.5pt씩 최대 3번, 6pt와 원래 크기의 85% 밑으로는 내리지 않는다. 설치되지 않은 글꼴에 대응표가 없으면 건드리지 않는다. 틀린 "호환" 글꼴이 렌더러의 자체 대체보다 나쁘다.
- 그림 손실 감시가 따로 있다. 글자 수준 검사는 다 통과했는데 표지나 인포그래픽처럼 벡터 그림이 대부분인 페이지가 있다. 원본에 칠해진 면적이 페이지의 0.3 이상인데 IR이 그중 0.35 미만만 그리면 그 페이지는 이미지로 내보낸다.
- 한 경로에 점이 10만 개 넘게 올 수 있다. 좌표 배열을 `Math.min(...points)`처럼 펼치지 않는다. 엔진의 인자 수 한도를 넘어 던진다.
- `ocr-helper/`는 TypeScript 빌드 밖이다. `win-ocr.cs`는 `build-win.mjs`가 Windows에 기본으로 있는 .NET Framework 컴파일러로 `win-ocr.exe`로 만들고, Windows Kits 메타데이터가 있어야 한다. 설치본을 만들 때 `apps/shell/electron-builder.cjs`가 이 빌드를 부른다. macOS용과 규약이 같다. PNG를 stdin으로 받고 JSON 줄을 stdout으로 낸다.

## 원본과 다른 점 (결정 0058, 0278)

원본의 개선을 받아온 뒤 아래 시험이 모두 통과해야 한다. 충돌을 풀 때 이 동작이 사라지지 않게 한다.

- **돌아간 글자 묶음.** 바른 쪽에서 3자 이상 이어진 돌아간 글자(여백의 arXiv 도장 등)는 본문 글자 흐름에서 빠져, 그 방향으로 읽은 문단 하나로 쪽 끝에 붙는다. 괘선 표 안의 돌아간 머리글과 2자 이하 조각은 그대로다. `analyze/turned.ts`, `analyze/index.ts`. 시험 `tests/turned.test.ts`.
- **줄 끝 하이픈 표시.** PDFium은 줄 끝 하이픈을 제어 문자 0x02(IsHyphen)로 준다. 추출 단계의 제어 문자 필터와 깨진 글자 비율이 이 글자를 빼지 않는다(`extract/index.ts`). 대문자 앞의 하이픈("non-|English")은 원래 하이픈으로 되돌린다(`analyze/lines.ts`). 하이픈으로 끝난 줄은 문단이나 표지 없는 목록 항목의 끝이 아니다(`analyze/blocks.ts`). 시험 `tests/hyphen-marker.test.ts`.
- **조판기가 짧게 끝낸 줄.** 표지 없는 목록 판정(P8 C)은 다음 단어보다 3em 넘게 남은 줄 하나, 또는 경계의 1/3 이상에서 되풀이되는 작은 차이가 있어야 목록으로 본다. 짧은 줄 규칙은 같은 굵기의 라틴 소문자로 시작하는 다음 줄을 같은 문단으로 읽는다(남은 자리가 결정적이면 끝). `analyze/blocks.ts`. 시험 `tests/blocks.test.ts`의 "keeps ragged-right prose whole…", "still splits a list whose entries miss by a little…", "short-line paragraph ends".
- **쪽의 단 틈을 가로지르는 나란한 표.** 산문 줄이 가로지르지 않는 x 틈을 단 틈으로 보고, 그 틈을 가로지르되 행 대부분이 한쪽에만 내용이 있는 테두리 없는 표는 틈 양쪽에서 따로 다시 찾는다. 전체 폭 표는 그대로다. `analyze/stream.ts`의 `splitSideBySide`. 시험 `tests/stream.test.ts`의 "side-by-side tables across a page gutter".
- **JPEG 마커 앞 채움 바이트.** JPEG 머리를 읽을 때 마커 앞에 오는 0xFF 채움 바이트(ITU T.81 B.1.1.2)와 단독 마커(SOI, RSTn, TEM)를 건너뛴다. 채움 바이트가 있다고 성분 수를 0으로 읽어 원본 JPEG를 다시 인코딩하지 않는다. `extract/index.ts`의 `jpegSofComponents`. 시험 `tests/jpeg-sniff.test.ts`, `tests/alpha.test.ts`의 "0xFF fill bytes…".
- **줄 끝에서 끊긴 한국어 낱말.** 글자 사이 아무 데서나 줄을 바꾸는 쪽(한컴 문서 대부분)을 낱말 사이에서만 바꾸는 쪽과 가려, 앞의 쪽에서만 끊긴 낱말을 빈칸 없이 잇는다. 쪽마다 그 쪽의 글만 보고 판정해 `Line.continuesWord`와 `IrPage.cutsWords`에 적고, 줄을 잇는 곳은 그 필드만 본다. 항목 번호("나." "라)")로 시작하는 줄은 앞 낱말에 잇지 않는다. 쪽이 아닌 글 목록(인식한 글 등)은 `wordsGoOn`으로 묻는다. 음절의 무게를 만든 방법은 결정 0278에 있다. `analyze/wordwrap.ts`, 부르는 줄은 `pipeline.ts`·`rebuild/index.ts`·`rebuild-pptx/text.ts`. 시험 `tests/wordwrap.test.ts`.
- **그림으로 그린 글머리표.** 브라우저가 인쇄한 PDF처럼 글머리 점을 도형으로 그린 목록은 글머리표 목록(깊이 0~2)이 된다. `wordMarks`가 켜진 때만이다. 색과 크기가 같은 짝이 없는 점, 빈 네모(체크 상자), 점선, 기호만 있는 줄은 목록이 아니다. 다만 바로 위나 아래의 항목과 자리·크기·모양이 같으면 색이 달라도 항목이다(상태를 색으로 적은 목록). 빈 네모와 섞인 찬 네모는 점검표라 목록이 아니다. 점 바로 밑에서 시작하는 줄은 번호가 없고 앞줄이 찬 줄일 때만 그 항목에 잇는다. 그러지 않으면 문제지의 다음 문항, 소제목, 목록 뒤의 문단이 마지막 항목에 붙는다. `analyze/bullets.ts`, 부르는 줄은 `analyze/index.ts`, 이미 항목인 문단을 건너뛰는 것은 `analyze/lists.ts`. 시험 `tests/bullets.test.ts`.
- **위 첨자와 아래 첨자.** 바로 옆 글자보다 작고 발이 줄에서 벗어난 글자(각주 번호, m², H₂O)는 `Span.vertAlign`이 되어 워드에 `w:vertAlign`으로 적힌다. 크기는 옆 글자의 크기로 적고, 줄 맞춤은 그 3분의 2로 잰다. 분수, 루비, 큰 첫 글자, 가운데로 맞춘 작은 글, 진짜 각주가 된 번호는 첨자가 아니다. 분수는 가로줄 건너편에 글이 있을 때다. 없으면 링크의 밑줄로 본다(위키백과의 `[1]`). 역시 `wordMarks`가 켜진 때만이다. `analyze/raised.ts`, `analyze/spans.ts`, `rebuild/index.ts`, `rebuild/fit.ts`. 시험 `tests/raised.test.ts`, `tests/fit.test.ts`의 "measures a script at the size Word draws it…".
- **숫자와 영어가 섞인 아랍어·히브리어 줄.** 숫자나 영어 낱말에서 왼쪽으로 뛰는 자리마다 갈라지던 줄을 다시 잇는다. 읽는 방향은 쪽에서 한 번 정해 글자에 적는다(`markReadingSides`, `PdfChar.readsRtl`). 맨 왼쪽 글자가 아랍어·히브리어가 아닌 줄은 거기서 시작하는지("Q1: …") 거기서 끝나는지("… Windows") 모양으로는 알 수 없으므로 자리로 가른다. 왼쪽 끝을 함께 쓰는 줄이 많으면 왼쪽부터, 오른쪽 끝을 함께 쓰는 줄이 많으면 오른쪽부터 읽고, 같으면 쪽에서 많은 글자를 따른다. 표 칸이나 문단만 보고 다시 정하지 않는다. 그 안에는 견줄 줄이 없다. 왼쪽부터 읽는 줄은 원본의 코드로 간다. 문단의 방향은 줄을 읽은 쪽(`Line.readsRtl`)을 따른다. 영어 낱말 오른쪽의 숫자는 사이의 부호가 무엇이든 그 낱말의 것이다("file_01", "Smith, 2019"). 부호가 낱말에서 떨어져 숫자에 붙었을 때("Smith ,2019")와 짧은 단위("GB 25")만 숫자가 먼저다. PDFium이 영어 뒤의 괄호만 좌우를 바꾸지 않는 것도 되돌린다. `analyze/rtlBase.ts`, 부르는 줄은 `index.ts`·`lines.ts`·`chars.ts`·`rtl.ts`. 시험 `tests/rtl-base.test.ts`.
- **선 조각 묶기.** 가까운 상자 묶기(`vector.ts`의 그림 자리 찾기, `table.ts`의 `groupStrokes`)가 모든 짝을 견주지 않고 `analyze/cluster.ts`의 나무로 닿는 것만 찾는다. 결과는 모든 짝을 견준 것과 차례까지 같다. 시험 `tests/cluster.test.ts`.
- **파일에 없는 쪽.** 쪽 목록에는 있는데 쪽 객체가 없으면 그 쪽만 빼고 끝까지 바꾼다. `PageResult.status`는 `lost`, 까닭은 `page-missing`이다. `irPages`에는 빈 자리(`IrPage.lost`)를 남겨 뒤쪽 번호가 밀리지 않게 하고, 워드와 PPT를 조립하기 직전에 `withoutLostPages`로 뺀다. 엑셀은 그 쪽의 시트에 안내 줄을 넣는다. 넘어가는 오류는 "쪽을 열 수 없음"(`PageOpenError`) 하나이고, 모든 쪽을 잃었으면 `PdfLoadError('corrupt')`다. 워드의 바닥글은 잃은 쪽을 뺀 번호(`numbersWithoutLost`)가 원본에 적힌 번호와 맞을 때만 `PAGE` 필드가 된다(`analyze/furniture.ts`). 고른 쪽만 담은 사본을 넘기는 호출자는 빈 쪽으로 채운 자리를 `ConvertOptions.lostPages`로 알린다. `extract/lost-page.ts`, 부르는 줄은 `extract/index.ts`·`pipeline.ts`·`index.ts`·`rebuild-pptx/index.ts`·`rebuild-xlsx/rebuild.ts`. 시험 `tests/lost-page.test.ts`.
- **180도 뒤집힌 쪽(엑셀).** `cellData`에서 글자의 90% 이상이 180도이고 글자가 줄 아래로 매달린 쪽은 돌려 읽는다. 행렬이 뒤집힌 글꼴의 거짓 각도는 글자가 줄 위에 서 있으므로 전처럼 각도만 지운다. PDFium이 끼운 빈칸을 남길지는 잉크가 아니라 글자의 자리(`looseBox`)로 잰다. 잉크로 재면 `1` 옆에 빈칸이 끼어 "1,250"이 글이 된다. `extract/upside-down.ts`, 부르는 줄은 `extract/index.ts`. 시험 `tests/upside-down.test.ts`.
- **세로쓰기 쪽.** 바로 선 한중일 글자가 위에서 아래로 이어지는 쪽은 `vertical-text`로 낮춘다. 워드와 PPT는 쪽 그림, 엑셀은 안내 줄이다. 이어진 한중일 글자 짝이 20개 이상이고, 바로 아래로 이어지는 짝이 쪽의 보이는 글자 전체(숫자와 영어까지)의 60%를 넘어야 한다. 분모를 한중일 글자로 좁히지 않는다. 세로 이름표가 있는 숫자 표가 통째로 그림이 된다. `extract/written-down.ts`, 부르는 줄은 `extract/index.ts`. 시험 `tests/written-down.test.ts`.

## 테스트

- `npm run test -w @genoffice/pdf2docx`, 또는 패키지 폴더에서 `npx vitest run`. 타임아웃은 20초다. PDFium wasm은 `tests/helpers/wasm.ts`가 `node_modules`에서 읽어 초기화한다.
- 입력 PDF는 저장소에 없고 `tests/helpers/fixtures.ts`가 그때그때 만든다. `tests/golden/`에는 아직 견본이 없고 안내문만 있다. `npm run fixtures`는 필요 없다.
- 한중일 문자와 오른쪽에서 왼쪽으로 쓰는 문자의 통합 테스트는 `fixtures.ts`에 적힌 글꼴 파일이 있을 때만 돈다. Windows에서 찾는 경로는 `C:\Windows\Fonts\arialuni.ttf` 하나다. 이 파일이 없는 PC에서는 그 묶음이 건너뛰어지므로, 해당 스크립트의 분석을 바꿨다면 통과 표시만으로 검증됐다고 보지 않는다. 숫자와 영어가 섞인 아랍어·히브리어 줄은 `tests/rtl-base.test.ts`가 `arial.ttf`(Mac의 Arial, Linux의 DejaVu Sans)로도 본다.
- 테스트가 쓰는 `pdf-lib`는 이 패키지의 `package.json`에 없고 `apps/pdf`의 의존성으로 설치된 것을 쓴다.
- 손으로 만든 글자(`tests/helpers/chars.ts`)로 하는 시험은 추출 단계를 거치지 않는다. 추출 단계의 필터에 걸리는 동작(PDFium의 하이픈 표시 등)은 `pdf-lib`로 만든 PDF에서 시작하는 시험으로 지킨다. 줄 끝이 "글자-" 다음 줄이 글자로 시작하면 합성 PDF에서도 PDFium이 하이픈 표시를 준다.
- 분석 규칙을 바꾸면 그 규칙만 겨냥한 합성 페이지 사례와, 인접 규칙이 그대로인지 보는 사례를 함께 넣는다. 강등 기준을 바꾸면 강등되는 쪽과 유지되는 쪽을 둘 다 넣는다.
- `ocr-helper/smoke-win.mjs`는 vitest 밖의 별도 점검이다. 보조 프로그램을 빌드하고 견본 PNG로 규약을 확인한다.
- Windows에서 원본 코드 그대로도 실패하는 테스트는 없다.
