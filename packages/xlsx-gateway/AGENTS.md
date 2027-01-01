# xlsx-gateway

## 맡은 범위

xlsx 파일에 대한 쓰기 관문과 통합 문서 도메인 로직을 맡는다.

- `src/gateway/`: 편집 내용을 zip 항목 단위의 변경 계획(`MutationPlan`)으로 바꾸는 OOXML 패치. 셀 값과 수식, 행·열 삽입·삭제와 그에 따른 참조 이동, 시트 추가·삭제·이름 변경, 스타일, 조건부 서식, 유효성 검사, 표, 피벗, 차트·도형·그림, 메모, 하이퍼링크, 보호, 페이지 설정, CSV 가져오기, HTML 표 가져오기.
- `src/domain/`: AI와 명령줄 도구가 쓰는 통합 문서 명령 언어(`workbook-dsl`)와 그 실행 모델, 피벗 계산, 차트 추천, 수식 참조 이동.
- `src/shared/`: 렌더러와 함께 쓰는 편집 스키마(zod)와 격자 한계.

Sheets 앱(메인과 렌더러)과 명령줄 도구(`packages/cli`)가 쓴다.

## 맡지 않는 것 (경계)

- 통합 문서를 읽어 격자에 올리는 일과 큰 파일의 zip 재조립은 Rust 사이드카(`apps/sheets/native/xlsx-engine`)가 한다. 이 패키지는 사이드카를 띄우지 않고 `ArchiveClient` 인터페이스로만 만난다. 테스트는 그 자리에 대역을 끼운다.
- 격자 UI, 수식 계산 엔진(Univer), IPC, 저장 시점 결정은 `apps/sheets`다. 이 패키지는 Univer와 Electron을 import하지 않는다.
- AI 도구 정의와 모델 호출은 `apps/sheets`와 `packages/agent-core`다. 여기 있는 것은 명령 스키마와 그 실행 규칙까지다.
- 첨부용 평문 추출은 `packages/file-parse`다. PDF에서 새 통합 문서를 만드는 일은 `packages/pdf2docx`가 이 패키지 없이 직접 한다.
- 압축 폭탄 판정의 구현은 `packages/zip-gate`다.

## 항상 지켜야 하는 것

- 계획에 없는 항목은 바이트가 바뀌면 안 된다. 저장 뒤에 `assertOnlyTouchedEntriesChanged`(메모리 경로)나 `assertManifestPreserved`(사이드카 경로)가 항목별 해시·CRC를 전후로 비교하고, 뜻하지 않은 수정·삭제·생성이 하나라도 있으면 저장을 중단한다. 새 패치 단계는 고친 항목을 `touchedEntries`에, 만든 항목을 `addedEntries`에, 지운 항목을 `removedEntries`에 빠짐없이 올린다.
- 패치는 XML 문자열에 대한 좁은 치환이다. 파트를 파싱해 통째로 다시 쓰지 않는다. 손대지 않은 셀과 행의 바이트가 남아야 한다.
- 이해하지 못하는 구조 위에서는 추측해서 쓰지 않고 거부한다. x14 확장 조건부 서식, 새 피벗과 시트 관리 변경의 동시 저장이 그런 경우다. 반쯤 맞는 파일을 쓰느니 저장을 실패시킨다. x14 확장 유효성 검사는 읽고 쓴다(`gateway/xlsx-dv.ts`). 다른 시트를 가리키는 수식이 든 규칙만 x14 묶음에 쓰고, 나머지는 예전 구역에 그대로 둔다.
- 오류 문구는 계약의 일부다. Sheets 렌더러가 부분 문자열로 찾아 번역한다(`apps/sheets/src/renderer/save-actions.ts`의 `SAVE_ERROR_PATTERNS`). 문구를 다듬으면 그 표와 함께 고친다. 표에 없는 문구는 영어 그대로 사용자에게 보인다.
- 열 때의 한도는 docx·pptx보다 좁다. 항목 10,000개, 파트당 256 MiB, 합계 256 MiB(`XLSX_ZIP_LIMITS`)다. `loadSafeZip`은 파트를 실제로 풀어 보는 검사 → CRC32 검증을 켠 로드 → 항목 이름 정규화 순으로 돈다. 루트를 벗어나는 `..`과 NUL이 든 이름은 거부하고, 역슬래시·맨 앞 `/`·빈 마디는 접는다.
- 사이드카 경로에서 한 항목을 메모리에 올려 고칠 수 있는 크기는 500 MiB(`MAX_PATCH_ENTRY_BYTES`)다. 더 큰 항목은 보존은 되지만 고칠 수 없다. V8의 문자열 최대 길이보다 일부러 작게 잡은 값이다.
- 셀 주소는 격자 범위(1,048,576행 × 16,384열) 안이어야 한다. 범위를 넘는 주소는 쓰기에 성공한 것처럼 보이고 다시 열면 값이 없다. 주소 문자열로 정규식을 만들기 전에 `isGridCellAddress`로 거른다.
- 같은 폴더의 임시 파일에 쓰고 rename으로 바꿔치기한다. rename이 EPERM/EACCES/EBUSY로 계속 실패하거나 EEXIST로 거절되면 기존 파일을 백업하고 열린 파일에 직접 쓴다. 쓰기 도중 실패하면 같은 방식으로 복원하고, 복원도 실패하면 남은 백업 위치를 알린다. fsync가 거부되는 것은 저장 실패로 치지 않는다.
- 저장 전에 원본이 그사이 바뀌지 않았는지 확인한다. `mutateXlsxFile`은 파일 전체의 SHA-256, `applyPlanToXlsx`는 셀마다의 이전 값, 사이드카 경로는 계획 전후의 매니페스트를 본다.
- 엔진 동작은 원본(GenOffice)의 수정이 병합될 때만 바뀐다. 예외는 사람이 정해 아래 "원본과 다른 점"에 적은 수정뿐이다. 파일 이동, 재포맷, 이름 변경을 하지 않는다.

## 이 모듈의 방식

- 계획과 조립이 나뉘어 있다. `planCellEditsToXlsx(EntrySource, …)`는 항목을 어떻게 읽는지 모르는 채로 `MutationPlan`을 만든다. 조립은 둘 중 하나다. `assembleWithJsZip`은 메모리에서 모든 항목을 다시 압축하므로 전체 크기 한도에 묶인다. `saveWorkbookViaSidecar`는 고친 항목만 임시 파일로 넘기고 나머지는 사이드카가 압축된 바이트 그대로 복사한다. 큰 파일은 이 경로로 간다.
- 계획 단계들은 `PackageEditor`를 통해 읽는다. 원본 위에 대기 중인 수정을 덧씌운 뷰라서 뒤 단계가 앞 단계의 결과를 본다. 원본 `EntrySource`를 직접 읽으면 앞선 수정을 잃는다.
- 사이드카 원본에서 500 MiB를 넘는 항목은 읽을 수 없다. 그런 항목을 고쳐야 하는 단계는 `canPatch`로 먼저 묻고, 건너뛰어도 되는지는 `containsText`로 참조 여부를 확인한 뒤 정한다. 참조가 있으면 실패시킨다.
- 일부 생성기는 spreadsheetml 이름공간에 접두사를 붙인다(`<x:workbook>`). 접두사 없는 요소 패턴이 먹도록 읽을 때 `normalizeOoxmlPartPrefix`로 벗긴다. 계획이 다시 쓰는 파트만 파일에 닿으므로 손대지 않은 항목은 원래 바이트다.
- Excel 2007 이후에 생긴 함수는 파일 안에서 `_xlfn.`(일부 동적 배열 함수는 `_xlfn._xlws.`) 표지를 달고 저장된다. 사이드카가 읽을 때 떼어 내므로, 수식을 시트 XML로 쓸 때 다시 붙인다. 빠지면 Excel이 `#NAME?`로 고친다.
- 행·열을 밀 때는 같은 묶음 안에서 그 시트에 걸린 도형 앵커, 표 범위, VML 앵커, 차트 참조, 다른 시트의 수식, 정의된 이름도 함께 민다.
- CSV 가져오기는 값만 옮긴다. 숫자처럼 보이는 칸만 숫자가 되고 앞자리 0은 살며, 수식처럼 보이는 글자는 수식이 아니라 글자로 남는다. 예외는 `="0123"`처럼 따옴표 글 하나뿐인 칸이다: 시스템이 앞자리 0과 긴 번호를 지키려고 쓰는 꼴이라 Excel은 열 때 계산해 그 글을 보여 주므로, 계산 없이 그 글(글자 칸)로 옮긴다(`quotedTextFormula`, CSV와 HTML 표 가져오기 모두). Excel은 CSV를 시스템의 옛 문자셋으로 쓰므로, UTF-8로 읽히지 않으면 후보 문자셋(gb18030, shift_jis, big5, euc-kr, windows-1252)을 점수로 고른다.
- HTML 표 가져오기(`gateway/html-import.ts`)도 값만 옮긴다. 웹 시스템이 `.xls` 이름으로 내려 주는 HTML 표를 사이드카 앞에서 읽으며, `colspan`·`rowspan`은 병합으로, `<br>`은 줄바꿈으로 남기고 `<x:Name>`이 있으면 시트 이름으로 쓴다. 스크립트·스타일은 읽지 않고, 숫자로 확정되는 칸만 숫자가 된다. 파일 내용을 보고 HTML인지 판단하는 일과 읽기 크기 한도는 `apps/sheets`의 `legacy-import.ts`가 맡는다.
- 진입점 묶음 파일이 없다. `exports`가 `./*`를 `./src/*.ts`로 풀어서 `@genoffice/xlsx-gateway/gateway/xlsx-gateway`처럼 파일 경로로 import한다. 렌더러가 `domain/`·`shared/`와 `gateway/`의 일부 파일을 골라 가져가므로, `node:*` import는 지금처럼 `gateway/xlsx-gateway.ts`와 `gateway/xlsx-package-io.ts`에만 둔다.
- 이 패키지만 문서 주석을 `///`로 쓰고, 저장소 공통 설정을 상속하지 않는 자체 `tsconfig.json`(`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)을 쓴다. 주변 방식을 따른다.
- 명령 언어의 범위 연산은 2,000칸(`MAX_EXPANDED_CELL_OPS`)까지만 셀 단위로 펼치고, 그보다 크면 범위 연산 그대로 넘긴다. 범위 연산의 상한은 200,000칸이고, 넓은 편집을 한 번에 쓰는 쪽은 `expandToPrimitiveOps`에 제 상한을 넘긴다(시트 편집기, 결정 0290).

## 원본과 다른 점

원본의 개선을 받아온 뒤 아래 시험이 모두 통과해야 한다. 충돌을 풀 때 이 동작이 사라지지 않게 한다. 원본이 같은 수정을 받아들였으면 그 항목을 지운다.

- **셀 사선 테두리 쓰기(2026-12-10 저장소 주인 허락).** 저장 스키마가 `borderDiagonalDown`·`borderDiagonalUp`을 받고, `buildBorder`가 `<border diagonalDown="1"|diagonalUp="1">`과 공용 `<diagonal>`을 `left, right, top, bottom, diagonal, vertical, horizontal` 순서로 쓴다. 두 방향은 선 하나를 함께 쓰고, 한 방향만 지우면 다른 방향과 선 서식은 남는다. 사선을 건드리지 않은 셀은 원래 `borderId` 그대로다. `shared/edit-schemas.ts`, `gateway/xlsx-styles.ts`. 시험 `tests/style-diagonal-border.test.ts`, `apps/sheets/tests/xlsx-borders.test.ts`.
- **rename 실패 때 기존 저장 대상 보존(결정 0205).** `promoteFileAtomically`가 기존 대상에 쓰거나 복구할 때 권한 변경과 파일 삭제 없이 열린 파일에 직접 쓴다. 시험 `apps/sheets/tests/promote-file-atomically.test.ts`.

- **`<dimension>`과 `<sheetPr>`의 순서(2026-12-31 저장소 주인 허락, #594).** 0.14.1까지는 `<dimension>`이 없는 시트의 칸을 고치면 `<dimension>`을 `<sheetPr>` 앞에 새로 넣었다. 규격은 반대 순서이고, Excel은 그런 시트가 하나만 있어도 파일 전체를 열지 않는다. 새로 넣는 자리는 0.14.2에서 고쳤고, 여기서는 이미 그렇게 저장된 파일을 되살린다(`repairDimensionOrder`). 이번에 쓰는 시트에서 순서가 틀린 것이 나오면 바로잡고, 그때만 파일의 다른 시트도 읽어 틀린 것을 함께 고친다. 늘 모두 읽으면 큰 파일의 저장이 몇 초씩 길어진다. 그래서 멀쩡한 시트만 고친 저장은 다른 시트의 틀린 순서를 남긴다. 순서가 맞는 시트의 바이트는 그대로다. 원본은 2026-12-26 판에서 새로 넣는 자리만 고쳤다. `gateway/xlsx-gateway.ts`. 시험 `tests/dimension-order-repair.test.ts`.
- **`styles.xml`의 호환 블록(결정 0112).** 한셀은 서식 항목을 `mc:AlternateContent`로 감싸고 `xmlns:hs`를 `mc:Choice`에만 둔다. 구역의 직계 자식(일반 항목이나 블록 하나)을 한 칸으로 세고, 블록은 바이트 그대로 다시 쓴다. 번호를 읽을 때와 새 서식의 바탕을 찾을 때만 Fallback(없으면 첫 Choice)으로 푼다. 엔진의 `mc_children`과 같은 규칙이다. 구역 시작 태그는 `count`만 고친다. 읽기 전용 `xlsx-style-read.ts`와 `dateStyleIndexes`도 같은 칸 규칙을 쓴다. `gateway/xlsx-style-entries.ts`, `gateway/xlsx-styles.ts`. 시험 `tests/style-alternate-content.test.ts`, `apps/sheets/tests/xlsx-hancom-styles-reopen.test.ts`.
- **구조 변경을 묶어 쓰기(결정 0133).** `applyStructuralOps`는 연달아 오는 행 속성 기록(높이·숨기기·윤곽), 병합 넣기, 병합 풀기를 각각 한 번에 쓴다(`applyRowAttributeRun`, `applyMergeRun`). 기록마다 시트 전체를 다시 쓰면 수천 개에서 수십 초 걸린다. 결과 바이트는 하나씩 쓸 때와 같고, 파일의 행 번호가 오름차순이 아니거나 넣을 병합이 기존 병합·서로와 겹치거나 한 칸짜리면(`mergesCollide`) 하나씩 쓴다. 병합 하나의 규칙은 원본과 같다(#3192: 겹치는 병합을 지우고 넣고, 한 칸짜리는 쓰지 않고, 병합 풀기는 닿는 병합을 모두 지운다). 원본이 `applyRowAttributeOp`를 고치면 그 수정을 `patchRowAttributes`·`rowOpSetsSomething`·`newRowAttributes`로 옮긴다. `gateway/xlsx-structure.ts`. 시험 `tests/structural-op-runs.test.ts`.
- **범위로 걸린 하이퍼링크 고치기(2026-12-28 저장소 주인 허락).** 원본의 `applyHyperlinkEdits`는 `ref`가 고친 칸과 똑같은 요소만 찾는다. 그래서 `ref="A4:C4"`인 링크는 지워도 파일에 남고, 바꾸면 옛 링크 위에 새 링크가 겹쳤다. 여기서는 먼저 고친 칸을 범위에서 빼고 남은 칸을 사각형으로 나눠 다시 쓴다(`excludeFromRangedLinks`). 첫 조각은 원래 요소의 속성을 그대로 갖고, 나머지 조각은 관계(`r:id`)를 따로 받고 `xr:uid`를 뺀다. 고친 칸이 닿지 않는 링크는 바이트가 그대로다. `gateway/xlsx-hyperlinks.ts`. 시험 `apps/sheets/tests/xlsx-hyperlinks.test.ts`의 "a link whose ref is a range".
- **시트 이름이 붙은 참조(2026-12-28 저장소 주인 허락).** 저장 결과가 원본과 달라진다. 둘 다 Excel 16이 같은 조작 뒤에 저장한 파일과 같다. 시험 `tests/external-workbook-refs.test.ts`.
  - 다른 통합 문서의 번호 `[1]`을 시트 이름표의 일부로 읽는다(`FORMULA_REFERENCE_PATTERN`과 `domain/formula-shift.ts`의 식 셋). 원본은 `[1]Data!A5`를 자기 시트 `Data`의 칸으로 보아 줄·열을 넣고 지울 때 밀고, 시트 이름을 바꿀 때 `[1]새이름!A5`로 고쳤다. 채우기와 공유 수식에서는 원본처럼 함께 움직인다. 앞의 `]`를 막는 식으로 바꾸면 그것이 깨진다.
  - 정렬한 행의 수식에서는 시트 이름이 없는 참조만 옮긴다(`sortedFormulaRefs`). `=Rates!B5`는 자기 시트의 이름이 붙은 것까지 그대로 행과 함께 간다. 화면의 정렬(`apps/sheets`의 `sort-formula-refs.ts`, `formula-runs.ts`의 `reorder`)도 같은 함수를 쓴다.
- **큰 시트를 고치고 쓰기(결정 0290).** 고친 칸이 같으면 저장되는 바이트는 전과 같다.
  - 칸을 쓸 때 시트 XML을 칸마다 정규식으로 다시 훑지 않고 앞에서부터 한 번만 지나간다(`xlsx-rows.ts`, `transformWorksheetCells`). 주소가 다 적힌 시트는 `inferWorksheetAddresses`가 그대로 돌려준다.
  - 범위 편집 셋이 새로 있다. `rangeStyles`(범위에 서식, `xlsx-range-styles.ts`), 채우기의 `values`(칸마다 다른 값)와 `formula`(첫 칸의 수식을 채움), 구조 변경 `reorder-rows`(정렬, `xlsx-reorder.ts`). 정렬은 한 칸의 하이퍼링크만 그 칸과 함께 옮기고, 범위로 걸린 링크는 제자리에 둔다(화면의 `wide-edits.ts`도 같다). 다시 계산한 결과는 열 단위로도 받는다(`formulaValues`의 `columns`). 한 칸 편집은 범위 편집 위에 적용한다.
  - 차트의 값이 10만 개(`CHART_COPY_MAX_VALUES`)를 넘으면 값의 사본 없이 참조만 쓴다. `c:strCache`·`c:numCache`는 규격에서 선택이고, 여는 프로그램이 칸을 읽는다. 계열은 255개, 길이는 시트 끝까지다(Excel의 한도). 새 막대 차트는 막대가 48개를 넘으면 값을 적지 않는다. 0 아래로 내려가는 값의 축은 Excel처럼 양 끝을 잡는다.
  - 피벗의 원본과 행 항목은 시트 길이까지 받는다(원본은 1만 행). CSV는 조각으로 읽으며 옮긴다(`csv-stream.ts`). `short-date.ts`는 Windows가 정한 짧은 날짜 꼴을 알아듣는다.
  - 열 전체 서식(`wholeColumns`)이 있는 저장에서 새로 생기는 칸은 그 열의 서식을 갖는다. 파일에서 서식이 없는 칸은 열의 서식을 보이지 않기 때문이다. 이 범위가 없는 저장은 전과 같다.
  - 지운 열을 읽는 수식이 있어도, 그 칸을 이번 저장이 다른 내용으로 쓰면 저장한다(`withoutReplacedFormulas`). 수식을 값으로 바꾼 뒤 원래 열을 지우면 저장이 거절됐다. 거절될 때만 다시 해 보므로 전에 되던 저장은 그대로다.
  - 시험: `tests/whole-column-new-cells.test.ts`, `tests/structural-replaced-formulas.test.ts`, `tests/range-styles.test.ts`, `tests/bulk-fills.test.ts`, `tests/reorder-rows.test.ts`, `tests/csv-stream.test.ts`, `tests/chart-visual-negative-axis.test.ts`, `apps/sheets/tests/chart-long.test.ts`·`save-request-large-edits.test.ts`.
- **번호로 적힌 글자(2026-12-29 저장소 주인 허락).** openpyxl 같은 프로그램은 한글을 `&#50696;`처럼 번호로 적는다. 원본은 구조 변경, 정의된 이름, 인쇄 제목, 피벗, 표, 보호, 시트 복제에서 이름 붙은 표기(`&amp;` 등)만 풀어서, 줄이나 열을 넣고 지우면 수식의 시트 이름과 따옴표 속 글, 조건부 서식, 유효성 검사가 `&amp;#50696;`으로 깨졌다. 여기서는 모두 `xlsx-escapes.ts`의 `decodeXmlText` 하나로 푼다. 글자로 적힌 파일의 결과는 전과 같다. 새로 쓸 때도 이 함수를 쓰고 푸는 함수를 따로 만들지 않는다. 시험 `tests/numbered-letters.test.ts`, `e2e/sheets-numbered-letters.spec.ts`.
- **차트의 범위(2026-12-29 저장소 주인 허락).** 줄이나 열을 넣고 지울 때 차트가 읽는 범위를 접두사와 상관없이 함께 옮긴다(`shiftChartReferences`). 원본은 `<c:f>`만 찾아서, 접두사 없이 적는 openpyxl의 차트는 옆 칸의 값을 그렸다. 시트 이름을 바꾸는 `renameSheetReferencesInChart`와 같은 식이다. 시험 `tests/chart-refs-any-prefix.test.ts`.
- **Excel 365 수식 표지 왕복.** `gateway/future-functions.ts`가 최신 Excel 365 함수(`ISO.CEILING`, `REGEXTEST`, `REGEXEXTRACT`, `REGEXREPLACE`, `GROUPBY`, `PIVOTBY`, `PERCENTOF`, `TRIMRANGE`)와 `LET`/`LAMBDA` 매개변수의 `_xlpm.` 표지를 저장 시 복원한다. 시험 `tests/formula-shift.test.ts`.

## 테스트

- `npm run test -w @genoffice/xlsx-gateway`, 또는 패키지 폴더에서 `npx vitest run`. 타임아웃은 20초다. 테스트는 통합 문서를 코드로 만들어 쓰고, 사이드카 바이너리나 Rust 빌드가 필요 없다. `npm run fixtures`도 필요 없다.
- 저장 경로를 건드리면 왕복으로 증명한다. 아무것도 바꾸지 않은 저장에서 손대지 않은 항목이 바이트 동일한지(`tests/csv-roundtrip.test.ts`에 그 형태가 있다), 편집한 저장에서 신고한 항목만 달라지는지를 본다.
- HTML 표 가져오기는 `tests/html-import.test.ts`가 값·병합·줄바꿈·숫자·시트 이름·charset을 덮는다. 여러 시트를 쓰는 최소 통합 문서(`xlsxBufferFromSheets`)를 고치면 CSV 가져오기 시험도 함께 본다.
- 패치 정규식을 바꾸면 생성기마다 다른 표기를 사례로 넣는다. 자기 닫힘 `<c/>`·`<row/>`, 속성 순서가 다른 요소, 접두사가 붙은 이름공간이 실제로 문제를 일으켰던 것들이다.
- 사이드카를 실제로 거치는 검증은 `apps/sheets`의 테스트 몫이다.
- Windows에서 원본 코드 그대로도 실패하는 테스트는 없다.
