# pptx-engine

## 맡은 범위

pptx 한 파일의 모델과 저장을 맡는다. `openPptx`는 zip 전체를 메모리에 올리고, `openPptxFile`(`package-file.ts`)은 큰 덱의 그림·영상·글꼴을 파일에 둔 채 XML만 읽는다. 어느 쪽이든 레이아웃·마스터·테마의 상속을 풀어 슬라이드마다 요소 트리를 만든다. 요소에는 원본 XML 조각(`ByteAnchor`)이 붙어 있고, 편집 함수가 모델과 변경 표시를 바꾸면 `savePptx`/`savePptxToFile`이 바뀐 요소만 다시 써서 zip을 묶는다. 슬라이드 추가·복제·덱 간 병합, 표·차트·그림·미디어 삽입, 애니메이션, 노트와 메모, 구역, 마스터 편집, 내장 글꼴 풀기, 쓰이지 않게 된 자원 정리, 빈 덱 템플릿이 여기 있다.

## 맡지 않는 것 (경계)

- 화면에 그리기 위한 계산(EMU→px, 텍스트 줄바꿈, 차트 도형)은 `packages/pptx-render`다. 엔진은 좌표를 EMU 그대로 둔다.
- op 이름, 인자 검증, 원자적 적용과 되돌리기, 모델에 보여 줄 op 문서로 이루어진 편집 계약은 `packages/pptx-ops`다. 엔진 함수는 저수준 변경자다. 대부분 실패를 `false`나 `null`로 알리고 사용자에게 보일 오류 문구를 만들지 않는다.
- Konva 캔버스, 선택과 끌기, 실행 취소 기록, IPC, AI 도구는 `apps/slides`다.
- 스펙에서 새 덱을 만드는 일은 `packages/pipelines`가 엔진 함수를 불러서 한다.
- 압축 폭탄 판정의 구현은 `packages/zip-gate`다.

## 항상 지켜야 하는 것

- 변경 표시가 없는 요소는 `anchor.originalXml`을 그대로 내보낸다. 변경된 슬라이드도 `bodyPrefix` + 요소들(요소 사이의 `gapAfter` 포함) + `bodySuffix`를 이어 붙일 뿐이다. 슬라이드 XML을 파싱했다가 다시 직렬화하지 않는다.
- 변경 없이 저장하면 모든 파트의 내용이 원본과 바이트 동일해야 한다. 예외는 `[Content_Types].xml`의 잘못된 항목(없는 부품, 겹친 확장자) 정리 하나다(아래 "원본과 다른 점"). zip 자체는 매번 새로 묶으므로(XML과 rels는 DEFLATE 6단계, 나머지는 무압축 저장, 파일에 남아 있던 부품은 압축된 그대로) 파일 전체가 아니라 파트 단위로 비교한다.
- 변경은 종류별 표시로 알린다: `dirty`(텍스트), `dirtyTransform`, `dirtyFill`, `dirtyStroke`, `dirtySrcRect`, `dirtyPPr`, 그리고 슬라이드의 `structureDirty`. 모델 필드만 바꾸고 표시를 세우지 않으면 저장에 반영되지 않는다. 반대로 표시가 선 요소에는 저장할 때 `a16:creationId`가 새겨지므로, 바뀌지 않은 요소에 표시를 세우지 않는다.
- `archive.entries`의 버퍼는 제자리에서 고치지 않고 통째로 갈아 끼운다. 되돌리기 스냅샷이 이 맵을 얕게 복사한다.
- **부품 전부를 도는 코드는 바이트를 읽지 않는다(`parts.ts`, 결정 0282).** `archive.entries`는 `PartMap`이다. `get`·`readBytes`와 보통의 반복(`for … of entries`, `values()`)은 부품의 바이트를 읽는다. 큰 덱에서는 그것이 수 GB다. 스냅샷, 복사, 비교, 정리, 저장은 `part()`·`parts()`·`unread()`로 부품을 그대로 받고, 같은지는 `sameParts`로, 무엇인지는 `partHead`로 본다. 부품을 복사해 들고 다니는 자료(클립보드, 병합 원본)도 바이트가 아니라 `Part`를 담는다. 시험: `packages/pptx-ops/tests/parts-not-read.test.ts`.
- 저장할 때 슬라이드 파트 이름을 바꾸지 않는다. 슬라이드 영속 id(`s_<n>`)가 파트 경로에서 나온다.
- `mc:AlternateContent`에 걸린 요소는 모델을 만든 가지에 패치한다. 위치·채움·선·자르기 패치는 같은 태그의 형제 가지에도 똑같이 적용하고, 텍스트 패치는 형제 가지에 적용하지 않는다. Choice 쪽 본문이 수식 같은 다른 어휘일 수 있다.
- "모델에 숨김" 표시는 실제 글자를 지우지 않는다. 표시는 런의 `a:rPr`(그림은 `nvPr`) 안 `a:extLst` 확장으로 저장하고, 파싱할 때 모델로 읽어 저장할 때 다시 쓴다. 제자리 패치에서는 원래 `a:rPr`가 없던 런에도 같은 확장을 넣는다. 시험 `tests/redaction-roundtrip.test.ts`에서 재열기와 다른 파일로 읽기를 함께 확인한다.
- 문서 안에 남는 식별자는 바꾸지 않는다: 가리기 확장의 `uri`(`REDACT_EXT_URI`), 가리기 기능의 이름공간 주소(`REDACT_NS`, `@genoffice/agent-core/redact-range`에서 가져온다), 이 앱이 만든 차트를 알아보는 `descr="aislides-chart"`(대체 텍스트가 있는 차트는 `accessibility.ts`의 `APP_CHART_URI` 확장), 3D 모델 참조 표지 `aislides-3d:`.
- 열 때 거부하는 한도는 파트 10,000개, 파트당 512 MiB, 합계 1.5 GiB(`PPTX_ZIP_LIMITS`)다. 파트를 실제로 풀어 보는 검사가 JSZip 로드보다 먼저다. `openPptxFile`은 크기 한도를 메모리에 올리는 것에만 건다. 파일에 두는 부품은 읽는 순간 선언한 크기와 견주고, 크기가 다르거나 512 MiB를 넘으면 거절한다.
- 예산을 넘는 입력은 버리지 않고 원본 바이트를 지닌 `passthrough`로 남긴다: 그룹 중첩 64단계, 한 슬라이드의 도형 10,000개. 그 밖의 상한은 차트 점 1,048,576개·계열 256개, chartEx 점 10,000개, 글자 크기 1pt 이상 4000pt 이하, 표 삽입 75×75다. 슬라이드 id는 256 이상 2147483647 이하에서만 낸다.
- 관계 대상은 `resolveTarget`으로만 푼다. 스킴이 붙은 대상과 디코딩할 수 없는 대상은 빈 경로가 된다.
- 자원 정리는 관계를 따라간다. 도형 하나가 그림을 안 쓰게 됐다고 파트를 지우지 않는다. 복제된 슬라이드가 같은 대상을 가리킬 수 있다. 먼저 쓰이지 않는 관계만 끊고, 그 결과 아무 데서도 닿지 않는 파트만 지운다.
- 기본 진입점은 Node 전용이다(`node:crypto`, `Buffer`). 렌더러가 가져가는 것은 `package.json`의 `exports`에 적힌 하위 경로(`./custgeom`, `./table-grid`, `./identity`, `./anim-presets`, `./transition-kinds`, `./chart-subkind` 등)뿐이다. 이 파일들과 그 import 사슬에 Node 의존을 들이면 브라우저 빌드가 깨진다. 모바일은 기본 진입점을 묶으므로 `node:fs`를 쓰는 `./package-file`과 `./zip-file`을 `src/index.ts`에서 가져오지 않는다. 하위 경로를 더하면 이 패키지를 소스로 묶는 설정(`apps/slides`의 `electron.vite.config.ts`·`vitest.config.ts`·`tsconfig.json`, `packages/pptx-ops`·`pptx-render`·`pipelines`의 `vitest.config.ts`)에도 별칭을 더한다.
- `@genoffice/agent-core`에서는 `redact-range` 하위 경로만 import한다. 그 패키지의 기본 진입점은 Electron에 닿는다.
- `src/vendor/`는 가져온 원본과 바이트가 같아야 한다.
- 엔진 동작은 원본(GenOffice)의 수정이 병합될 때만 바뀐다. 파일 이동, 재포맷, 이름 변경을 하지 않는다. 예외는 아래 "원본과 다른 점"에 적은 것뿐이고, 더할 때는 사람이 정한다.

## 이 모듈의 방식

- 의미 파싱(fast-xml-parser)과 바이트 위치 잡기(`scanSlide`)가 따로 돌고, 최상위 도형 순서로 일대일 대응한다. `spTree` 머리의 `nvGrpSpPr`/`grpSpPr`는 도형이 아니라 `bodyPrefix`에 들어간다.
- `passthrough`는 모델이 다루지 않는 요소다. 표시용 미리보기만 싣고 원본 바이트로 저장한다.
- **고친 글은 온 자리의 바이트에서 다시 쓴다(`text-source.ts`).** 편집하기 전에 `traceElementText`(표의 칸은 `traceTableCellText`)가 문단과 런마다 원본 XML의 자리를 적어 두고, 저장할 때 거기서 시작한다. 손대지 않은 문단은 바이트 그대로 나가고, 바뀐 런은 원래 `a:rPr`에서 바뀐 속성만 고친다. 그래서 모델이 싣지 않는 글자 효과, 색 변형, 확장이 남는다. 출처가 없는 글만 모델에서 만든다. **글을 바꾸는 길을 새로 내면 먼저 이 함수를 부른다.** 부르지 않으면 런 수가 달라졌을 때 `rebuildTxBody`가 상자 전체를 모델에서 새로 만들고, 모델에 없는 것은 사라진다. 런에 새 속성을 더할 때 파싱·모델·생성 세 곳을 함께 고치는 것은 그대로다.
- **런이 그려지는 글꼴은 읽을 때 정한다.** 런 하나는 라틴 글꼴과 동아시아 글꼴을 따로 가리키고, 무엇이 `fontFamily`이고 무엇이 `latinFamily`·`eaFamily`·`symFamily`인지는 글자의 종류가 정한다. 라틴 글에 한글을 넣으면 런이 다른 글꼴로 옮겨 간다. `run-faces.ts`의 `settleRunFaces`가 저장될 모양을 다시 읽어 그 글꼴을 고른다. 저장하고 다시 열었을 때와 화면이 같아야 하기 때문이다.
- **글꼴 칸은 셋이고 따로 쓴다(`font-slots.ts`, 결정 0284).** `ElementFontPatch`의 `latinFontFamily`·`eaFontFamily`·`csFontFamily`가 한 칸씩 고치고, `fontFamily`는 세 칸을 모두 고친다. 손대지 않은 칸은 바이트 그대로다.
- **새로 넣은 글은 물려받는 값을 바로 안다(`run-faces.ts`, 결정 0284).** 새 글상자의 런은 색·크기·굵기를 적지 않는데, 모델이 그것을 모르면 화면은 검정으로 그리고 첫 편집이 검정을 파일에 박는다. 새 글을 넣는 op는 `retypedText`를 불러 저장될 모양을 다시 읽게 한다.
- **줄바꿈(`<a:br/>`)은 서식을 지닌 런이다.** 읽을 때 `a:rPr`를 싣고, 글 전체에 크기나 색을 주면 줄바꿈에도 쓴다(`patchBreak`). 문단 끝 표시의 크기는 `Paragraph.endMark`에 있다.
- **테마 글꼴은 언어가 먼저 고른다(`resolveFontRef`).** 글의 언어(`altLang`이 `lang`보다 먼저, 둘은 따로 물려받는다)에 맞는 `<a:font script="Hang">` 같은 항목이 있으면 `<a:ea>`보다 앞선다. 글꼴이 어디에도 없으면 칸마다 테마의 본문 글꼴이다.
- 디스크에 쓰는 저장은 `savePptxToFile` → `moveToSaved` → 파일 바꿔 놓기 → `commitSaved` 순서다. `savePptx`는 결과 전체를 한 버퍼에 만들기 때문에 큰 덱에서 메모리 할당 실패로 죽는다. `moveToSaved`는 다 쓴 임시 파일에서 부품을 읽게 하고, 덮어쓸 파일을 놓는다. Windows는 열려 있는 파일의 자리에 다른 파일을 놓지 못한다(EPERM). 저장이 성공한 뒤에만 `commitSaved`를 불러 변경 표시를 비운다. 저장 도중에 들어온 편집은 스냅샷과 달라서 표시가 남고 다음 저장에 실린다.
- 큰 덱의 파일은 덱을 닫을 때 `closeFilesOf`로 닫는다. 다른 덱이나 클립보드가 아직 쓰는 부품을 `kept`로 넘긴다. 빼먹으면 그 부품을 더 읽지 못한다.
- `StoredPart`를 읽는 길은 둘이다. 화면이 기다리는 큰 읽기는 `loadPart`·`partPieces`로 다른 스레드에서 하고, 편집 함수 안의 작은 읽기만 `partBytes`로 바로 한다. 클라우드에만 있는 파일이면 바로 읽기는 내려받는 동안 앱을 멈춘다.
- `listEmbeddedFonts`는 내장 글꼴을 풀지 않고 부품만 돌려준다. 푸는 일(`eotToSfnt`)은 쓰는 쪽이 필요할 때 한다. 큰 한글 글꼴은 하나에 1초가 걸린다. 압축 묶음이 16MB를 넘는 글꼴은 PowerPoint도 읽지 못하므로 거절한다(`vendor/mtx/README.md`).
- 저장할 때마다 `stripStaleEmbeddedFonts`가 돈다. 내장 글꼴 서브셋은 늘릴 수 없어서, 편집으로 서브셋에 없는 글자가 들어간 face는 떼어 낸다. 그대로 두면 서브셋을 엄격히 따르는 뷰어에서 글자가 보이지 않는다. 다만 라틴 전용 글꼴(`sfntServesEastAsian`이 거짓)은 동아시아 글자를 넣어도 떼지 않는다. 그 글자는 어차피 다른 글꼴이 그린다. 손대지 않은 덱은 영향이 없다.
- 요소 영속 id는 요소 자신의 `p:cNvPr` 안에서만 찾는다. `a16:creationId`가 있으면 `e_<GUID 앞 8자>`, 없으면 `e_<cNvPr id>`다. 그룹 조각에는 자식의 바이트가 들어 있어서 범위를 좁히지 않으면 그룹이 자식의 GUID를 물려받는다. GUID를 새긴 뒤에도 예전 `e_<cNvPr id>` 형태는 별칭으로 계속 통한다.
- **3D 모델의 회전 순서, 틀, 화각은 PowerPoint에서 잰 규칙이다(`model3d-view.ts`, 결정 0309).** 원본의 순서(XYZ)로 되돌리지 않는다. 틀의 크기를 바꾸는 곳은 `am3d:objViewport`도 같은 비율로 바꿔야 한다(`syncModel3dFrame`, `setModel3dView`). 규칙은 다시 재서 `ppt-model3d.json`과 함께 고친다.
- **워드아트 변형의 곡선은 규격의 정의에서 읽는다(`text-warps.ts`, `text-warp.ts`, 결정 0308).** 도형의 정의와 같은 꼴이고 표는 손으로 고치지 않는다. 곡선에 글을 맞추는 일은 `packages/pptx-render`가 한다.
- **무늬로 채우는 편집은 `pattern-fill.ts`의 `patternFillXml`을 거친다(결정 0306).** 지금 파일에 있는 `a:pattFill`에서 고르지 않은 색의 노드를 그대로 가져오므로, 무늬만 바꿀 때 테마 연결이 남는다. 표의 효과는 `a:tblPr`의 목록이고, 비어 있어도 표 스타일의 효과를 끈다.
- 레이아웃 관계를 잃은 손상된 슬라이드는 열기를 거부하지 않고 첫 마스터의 레이아웃으로 그린다. 가운데 제목 자리표시자가 있으면 제목 레이아웃, 아니면 첫 레이아웃이다.
- 어두운 마스터는 색 이름을 바꿔 매핑한다(`clrMap`). 색을 풀기 전에 매핑부터 세운다.
- **색 조절은 파일에 적힌 차례대로 한다(`applyColorMods`, 결정 0285).** `tint` 다음의 `satMod`와 그 반대는 다른 색이다. 채도는 100%를 넘겨도 자르지 않고, 단계마다 RGB만 자른다. PowerPoint가 그린 색 360개가 `color-mods-powerpoint.test.ts`에 있다. 조절을 손으로 만들어 넘길 때도 차례를 지킨다.
- **표의 선은 칸이 아니라 표에 있다(`table-lines.ts`, 결정 0285).** 두 칸이 맞닿은 변에는 선이 하나이고, 위 칸의 아래 선과 왼쪽 칸의 오른쪽 선이 이긴다. `TableElement.lines`가 그 결과다. 테두리를 쓸 때는 맞닿은 두 칸에 모두 적는다(`table-borders.ts`). 한쪽에만 적으면 PowerPoint에서 다른 선이 보인다.
- **기본 표 스타일의 정의는 `table-style-builtin.ts`가 PowerPoint의 글자 그대로 만든다.** 파일에 스타일을 새로 쓰면 `ensureBuiltinTableStyle`로 정의도 `ppt/tableStyles.xml`에 넣는다.
- **수식이 든 표는 파일에 두 벌 있다(`mc:AlternateContent`).** 표의 XML을 고치는 함수는 `editedTableXml`을 지나야 한 벌만 고치고 다른 벌을 맞춘다. 정규식을 전체에 돌리면 행을 두 배로 센다.
- 표와 차트의 틀에 적힌 각도는 읽지 않는다(`uprightFrame`). PowerPoint가 돌려 그리지 않는다. 손대지 않은 파일에는 그대로 남는다.

## 원본과 다른 점

2026-12-25에 원본 `61b91fd`(2026-12-24 스냅숏)와 맞췄다(결정 0274). 그때까지의 우리 수정 가운데 원본이 같은 일을 하게 된 것은 원본 것으로 바꿨고, 남은 것이 아래다. 원본을 받아올 때 아래 시험이 통과하는지 본다. 충돌이 나면 이 동작을 남긴다.

- **큰 덱은 그림과 영상을 파일에 둔 채 열고 저장한다(`parts.ts`, `zip-file.ts`, `package-file.ts`, 결정 0282).** 원본은 전부 메모리에 올린다. zip64 읽기와 쓰기, 부품을 뺀 복구 사본도 여기 있다. 시험: `tests/package-file.test.ts`, `tests/package-file-drive.test.ts`, `tests/zip-file.test.ts`.
- **칸마다 제 모양을 가진 표(`addTableGrid`, `NewTableCellSpec.lines`, 결정 0302).** 다른 프로그램에서 붙인 표에 쓴다. 칸의 네 변을 저마다 적고 표 스타일을 넣지 않는다. 연산은 `addTable`의 `cells`다. 시험: `packages/pptx-ops/tests/add-table-cells.test.ts`.
- **새 형식 메모와 접근성(`modern-comments.ts`, `accessibility.ts`, 결정 0303).** 답글이 든 메모(`ppt/authors.xml`, `modernComment_*.xml`)를 읽고 쓴다. `comments.ts`가 두 형식을 함께 다룬다. 옛 형식의 답글은 `p15:threadingInfo`에 `timeZoneBias`가 있어야 한다. 없으면 PowerPoint가 파일을 열지 못한다. 장을 복제하거나 다른 덱에 붙일 때 메모와 쓴 사람이 따라간다. 장식 표시, 숨긴 제목, 대체 텍스트가 있는 우리 차트의 표시(`a:ext`)도 여기 있다. 시험: `tests/modern-comments.test.ts`, `packages/pptx-ops/tests/accessibility-ops.test.ts`.
- **두 덱 비교(`deck-compare.ts`, `deck-take.ts`, `compare-xml.ts`, 결정 0305).** 찾는 쪽은 아무것도 고치지 않고, 가져오는 쪽은 `collectSlideTake`로 읽어 `applySlideTake`로 쓴다. 가져온 뒤 다시 견주면 다른 점이 없어야 한다(`packages/pptx-ops/tests/compare-decks.test.ts`). 뜻이 같은 표기를 더 찾으면 `compare-xml.ts`의 표에 적는다. 다른 덱의 XML 조각을 옮길 때는 `clipboardItemFor`와 `landSlidePieces`를 쓴다.
- **표에 줄 긋기와 지우기(`table-draw.ts`, 결정 0304).** 규칙은 PowerPoint에서 잰 것이고 `tests/table-draw.test.ts`가 지킨다. 격자를 자르고 다시 나누는 일은 셀 분할과 함께 `table-split.ts`의 `openTableGrid`가 한다.
- **쓰는 글에 언어 표시(`text-lang.ts`, 결정 0274).** PowerPoint는 글자가 아니라 런의 `lang`/`altLang`으로 줄을 나눈다. 그래서 이 앱이 새로 쓰는 글(새 도형·표, 편집, 찾아 바꾸기, 바닥글, 노트, 스마트아트)에는 PowerPoint에서 입력했을 때와 같은 표시를 넣는다. 한글이 있으면 `ko-KR`/`en-US`, 가나가 있으면 `ja-JP`/`en-US`, 로마자와 한자만 있으면 그 문단이나 덱의 언어(`deckTextLang`, `presentation.xml`의 `defPPr`)를 따른다. **파일에서 읽은 글에는 넣지 않는다.** 언어 표시가 없는 옛 덱의 한글이 글자 단위로 끊기는 것은 PowerPoint와 같은 결과다. 필드(날짜·쪽 번호)는 언어가 표시 형식까지 정하므로 건드리지 않는다. `createBlankPptx({ lang })`은 새 덱의 언어를 적는다. 시험: `tests/text-lang.test.ts`.
- **고친 글의 출처 추적, 글꼴 고르기, 라틴 전용 내장 글꼴 지키기(결정 0277).** 위 "이 모듈의 방식"에 적은 것이 우리 것이다. 원본은 런 수가 달라지면 상자를 새로 쓴다. 시험: `tests/default-text-faces.test.ts`, `tests/embedded-fonts.test.ts`, `packages/pptx-ops/tests/settext-keeps-source.test.ts`·`typed-faces.test.ts`.
- **기본 도형은 규격(ECMA-376)의 정의로 그린다(`preset-shapes.ts`, `preset-shape.ts`, 결정 0293).** 윤곽과 음영, 글 영역, 연결점, 조절점이 한 표에서 나온다. 도형마다 코드를 짜지 않는다. 표는 규격의 `presetShapeDefinitions.xml`을 옮긴 것이고 손으로 고치지 않는다. `custgeom.ts`의 해석기가 자유형과 함께 읽는다. 시험: `tests/preset-shape.test.ts`, `tests/text-rect.test.ts`, `tests/connection-sites.test.ts`, PowerPoint와 견주는 `packages/pptx-render/tests/preset-shapes.test.ts`.
- **새 도형·선·글상자의 모양은 덱의 테마에서 온다(`object-defaults.ts`, 결정 0289).** `a:objectDefaults`의 `spDef`·`lnDef`·`txDef`를 쓰고, 없으면 PowerPoint의 값을 쓴다. 넣은 XML을 `readElements`로 다시 읽어 모델을 만들므로 테마의 색과 선이 저장하고 다시 연 것과 같다. 시험: `tests/object-defaults.test.ts`(기대값은 PowerPoint가 저장한 것이다).
- **`a:ln`에 적히지 않은 것은 도형 스타일(`lnRef`)의 선에서 하나씩 가져온다(`parseStroke`, 결정 0289).** 굵기, 색, 점선, 겹선, 끝, 화살촉이 저마다 따로다. 스타일도 없으면 0.75pt다. 원본은 1pt로 읽고, 색이 없으면 적힌 굵기까지 버린다. 시험: `tests/line-style-parts.test.ts`.
- **선을 고칠 때는 `setElementStroke`에 고른 것만 넘긴다(결정 0291).** 빠진 항목은 그대로 둔다는 뜻이고, `a:ln`의 다른 자식은 바이트까지 남는다. 지금 값을 읽어 한 벌로 넘기지 않는다. 그러면 테마 색이 고정되고 화살촉이 사라진다. 고친 뒤 모델은 저장될 XML을 다시 읽어 맞춘다. 연결선의 그림자와 네온도 도형처럼 읽는다. 시험: `packages/pptx-ops/tests/set-stroke.test.ts`, `tests/connector-effects.test.ts`.
- **본문 자리표시자의 글자 줄이기·단·글 방향·줄바꿈 여부를 배치와 마스터에서 물려받는다.** 오른쪽 여백(`marR`)도 왼쪽처럼 물려받는다. 시험: `tests/placeholder-text-flow.test.ts`, `tests/default-text-style.test.ts`.
- **돌리거나 뒤집은 그룹을 풀어도 구성원이 제자리에 있다(`ungroupElement`).** 90도 단위가 아닌 각도와 배율이 걸린 그룹까지 PowerPoint와 같다.
- **글꼴 칸 나누기, 새 글의 물려받기, 줄바꿈의 서식(결정 0284).** 위 "이 모듈의 방식"에 적은 것이 우리 것이다. 원본은 글꼴 하나를 모든 칸에 쓰고 줄바꿈의 서식을 버린다. `createBlankPptx({ lang })`도 PowerPoint처럼 기본 글 모양을 적는다(변환이 쓰는 `lang` 없는 호출은 그대로다). 시험: `tests/run-format-fidelity.test.ts`, `packages/pptx-ops/tests/new-text-inherits.test.ts`·`soft-breaks.test.ts`.
- **균등 분할(`algn="dist"`)과 한글 입력 체계의 세 설정(`eaLnBrk`·`latinLnBrk`·`hangingPunct`)을 읽고 쓴다(결정 0284).**
- **전환은 Windows용 PowerPoint가 쓰는 꼴로 쓴다(`transition-kinds.ts`, `transitionXml`, 결정 0279).** `p14`의 전환·넘기기·갤러리·관람차·컨베이어는 `dir`를 빼면 PowerPoint가 파일을 열지 못하므로 늘 적는다(`EXPLICIT`). 길이가 느림·보통·빠름과 같으면 속도 이름만, 아니면 `p14:dur`를 함께 적는다. 효과 옵션마다 기본 길이가 다르다(`transitionDefaultMs`). 시험: `tests/transition-windows-forms.test.ts`(PowerPoint가 쓴 145가지).
- **애니메이션도 Windows용 PowerPoint가 쓰는 꼴로 쓴다(`animation.ts`, 결정 0279).** `p:bldLst`는 재생 순서가 아니라 개체가 겹친 순서(`inStack`), 같은 개체 안에서는 `grpId` 순서다. 글자 사이에 간격이 없는 효과에는 `p:iterate`를 쓰지 않는다. 원본은 Mac용 PowerPoint의 꼴이라 둘 다 다르다. 받아올 때 되돌아가지 않았는지 본다. 시험: `tests/animation-build-background.test.ts`, `tests/animation-effect-options.test.ts`.
- **그림 보정은 `a:lum`만 읽고 쓴다.** 원본은 blip의 `imgProps` 확장에 든 밝기·대비를 읽어 그림에 건다. 그런데 그 확장이 있는 그림은 이미 보정된 채 저장돼 있고, PowerPoint는 열 때 그 값을 쓰지 않는다(값을 바꿔 넣어도 그림이 같다). 원본대로 하면 보정이 두 번 걸려 사진이 어두워진다. 시험: `tests/picture-format.test.ts`.
- **새 차트의 모양(회색 눈금선, 축, 글자)은 `chart-office-style.ts`가 작성기의 결과에 입힌다(결정 0299).** `officeStyle`이 있는 차트만이다. 고칠 때는 `hasOfficeStyle`로 앞 파일을 보고 이어 간다. 작성기(`buildChartSpaceXml`)의 갈래에 색이나 눈금을 직접 적지 않는다.
- **2014 차트 확장(히스토그램·폭포·상자 수염·깔때기 등)은 파일에 든 PowerPoint의 그림을 함께 든다.** `ChartElement.savedPicture`가 `mc:Fallback`의 그림이고, `pptx-render`가 고치지 않은 차트를 이 그림으로 그린다. 구간·제목 낱말·레이블이 파일에 없어서 직접 그리면 PowerPoint와 달라진다. 차트를 고치거나 테마를 바꾸면 `dropSavedChartPictures`가 그림을 뺀다. 시험: `packages/pptx-render/tests/chartex-saved-picture.test.ts`.
- **발표자 노트에서 손대지 않은 문단은 바이트 그대로 둔다.** `notes.ts`의 `patchNotesTxBody`가 문단을 맞대어 바뀐 문단만 고치고, 그 문단도 런의 서식을 이어받는다. 수식이 든 노트는 원본의 `getSlideNotesEquations`·`rewrittenAroundMath`를 쓴다.
- **글을 바꿔도 서식이 남는다.** `a:rPr`가 없던 런에 "모델에 숨김" 표시를 넣는 길, 그라데이션 글의 채움, CRLF·CR 줄바꿈이 여기 든다(`generate.ts`).
- **강조 색(결정 0094).** `TextRun.highlightEdited`가 선 런만 `patchRunProps`가 `<a:highlight>`(채움·효과 뒤, 글꼴 앞)를 쓰거나 지운다. `ElementFontPatch.highlight`는 `null`이면 지운다. 문자 간격은 원본 방식(`spc="0"`이 표준)을 쓴다. 시험: `tests/run-highlight-spacing-visibility.test.ts`.
- **`buSzPct` `%` 표기와 빈 `<p:ph/>`·`<a:buAutoNum/>` 파싱.** `parse.ts`·`placeholder.ts`가 `<a:buSzPct val="100%"/>`를 `percentPoints()`로 읽어 0.1% 축소를 막고, `fast-xml-parser`가 `""`로 파싱하는 속성 없는 `<p:ph/>`·`<a:buAutoNum/>`을 `!== undefined`로 판정한다. 시험: `tests/bullet-percent-and-empty-ph.test.ts`.
- **비어 있는 자기 placeholder는 형제 스타일을 빌리지 않는다.** `findStyleInMap`은 상속받는 placeholder(같은 idx)가 그 층에 있으면 lstStyle이 없어도 형제(같은 type의 다른 idx)로 넘어가지 않고 다음 층(마스터)으로 간다. 아무것도 정하지 않은 placeholder는 `entries`에 없으므로 `parsePlaceholderMap`이 `present`에 모든 placeholder를 따로 적는다. Keynote가 내보낸 pptx(본문 idx 1은 비어 있고 idx 21 소제목이 buNone)에서 글머리표가 사라지던 문제. 시험: `tests/placeholder-unstyled-own-entry.test.ts`.
- **연결선의 끝은 도형이 그려지는 자리에 놓는다.** 연결선 따라가기 자체는 원본의 `connector-follow.ts`다. 우리 수정은 `drawnPoint`·`memberFrame`으로, 배율이 걸린 그룹 안쪽 도형의 자리를 렌더러와 같은 규칙으로 셈한다. 배율 규칙은 `pptx-render`의 `buildGroup`·`placeTransform`과 같아야 한다. `chExt`가 0이거나 없으면 그룹 자신의 `ext`로 대신하고(배율이 걸린 그룹 안에서는 바깥 배율이 된다), 음수면 1:1이다. 90도 단위가 아닌 각도는 렌더러와 같은 근사다. 같은 `cNvPr` id가 겹치면 최상위 요소가 이긴다. 시험: `tests/connector-follow-group.test.ts`.
- **그룹 안쪽 도형의 위치·뒤집기를 XML에 쓸 수 없으면 실패로 알린다.** `editGroupChildTransform`·`flipGroupChild`는 고칠 xfrm 자리가 없으면(`p:xfrm` 없는 `graphicFrame`, 자기 xfrm이 없는 중첩 그룹 등) `false`를 돌려주고 모델·그룹 XML·`structureDirty`를 그대로 둔다. 전에는 모델만 바뀐 채 `true`였다. 이미 같은 값이라 XML이 그대로인 것은 성공이다. 시험: 같은 파일.
- **확장자 등록은 대소문자를 가리지 않는다.** `[Content_Types].xml`의 `Default`에 `JPG`와 `jpg`가 함께 있으면 PowerPoint가 파일을 열지 못한다. 그림과 영상을 넣을 때 `hasDefaultFor`가 대소문자 없이 견주고, 이미 겹친 덱은 저장할 때 `dropRepeatedDefaults`가 하나만 남긴다. 시험: `tests/repeated-extension.test.ts`.
- **차트를 고칠 때 스스로 적은 글자색과 데이터 표시 형식을 지킨다(결정 0242).** `NewChartOptions.dataLabelFormat`(64자 이하, `General` 아님)은 데이터 표시만의 `c:numFmt`이고, 없으면 `numberFormat`을 따른다. 다시 만들 때(`editChartElement`)는 `c:chartSpace`의 `c:txPr`에 RGB로 적힌 글자색(`textColor`)과 데이터 표시가 스스로 적은 형식을 지킨다. 테마 색과 옛 `c:style` 41~48의 흰 글자는 고정 색으로 바꾸지 않으려고 넘기지 않는다. 슬라이드 AI의 인포그래픽 차트가 `textSizePt` 14, 덱 글자색, `#,##0`을 쓴다. 시험: `tests/chart-text-size.test.ts`, `tests/chart-text-color-format.test.ts`.
- **차트의 빈 칸은 고친 뒤에도 빈 칸이다(저장소 주인 결정, 2026-12-31).** 원본은 `chartDataRows`가 빈 값을 0으로 읽어, 모양만 바꿔도 파일과 내장 통합 문서에 0이 적힌다. 여기서는 `getChartElementData`와 `editChartElement`의 `series.values`에서 `null`이 빈 칸이고, 분산형의 빈 X는 빈 글이다. 0으로 채우지 않는다. 빈 칸을 어떻게 그릴지(`c:dispBlanksAs`)도 파일에 있던 대로 둔다(`blanksAs`, 없었으면 적지 않음). 시험: `tests/chart-empty-cells.test.ts`.

## 테스트

- `npm run test -w @genoffice/pptx-engine`, 또는 패키지 폴더에서 `npx vitest run`. 픽스처는 `tests/fixtures/`의 pptx 두 개(라이선스 고지 동봉)와, 테스트가 그때그때 `pptxgenjs`와 `createBlankPptx`로 만드는 덱이다. `npm run fixtures`는 필요 없다.
- OOXML 스키마 검사 테스트는 `xmllint`가 PATH에 있을 때만 돈다. 없고 `CI` 환경 변수도 없으면 경고를 찍고 건너뛴다. 건너뛴 채 통과한 결과는 스키마 적합성을 보증하지 않으므로, 생성하는 XML을 바꿨다면 CI 결과까지 확인한다.
- `corpus-edit-fuzz.test.ts`는 `CORPUS_DIRS`를 줄 때만 돌고, 단언 없이 `FUZZ_OUT`에 보고서를 쓴다.
- 열기·저장 경로를 바꾸면 "변경 없음 → 파트 바이트 동일"과 "한 요소 편집 → 나머지 바이트 그대로"를 테스트로 증명한다. 새 변경자는 자식 요소가 스키마 순서에 맞는 자리에 들어가는지도 본다.
- Windows에서 원본 코드 그대로도 실패하는 테스트는 없다.
