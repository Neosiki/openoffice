# pptx-render

## 맡은 범위

`pptx-engine`의 슬라이드 모델을 "그릴 준비가 끝난 데이터"(RenderTree)로 바꾼다. EMU→px 좌표와 뷰포트, 채움·선·효과 해석, 글꼴 메트릭 추상화, 텍스트 줄바꿈·줄 간격·자동 맞춤·세로 정렬, 표와 차트의 그리기 원시 요소, 프리셋 도형 경로, 3D 장면이 여기 있다. 진입점은 `buildRenderSlide(slide, size, options)`다. Slides 앱의 Konva 어댑터와 `packages/pipelines`의 레이아웃 점검, 명령줄 도구가 쓴다. 하위 경로 `./preset-geometry`는 `packages/ui`와 Docs가, `./auto-num`은 Sheets가 따로 가져다 쓴다.

## 맡지 않는 것 (경계)

- 실제로 그리지 않는다. Konva 어댑터, 캔버스, 선택 틀·안내선·핸들 같은 편집 표시는 `apps/slides`다. 이 패키지는 DOM, 캔버스, Konva를 import하지 않는다.
- pptx를 읽거나 쓰지 않는다. 상속 풀기와 저장은 `packages/pptx-engine`이다. 렌더 결과를 모델에 되쓰지도 않는다. 슬라이드 번호 필드처럼 표시값만 다른 경우에는 모델의 사본을 만들어 쓴다.
- 편집 연산은 `packages/pptx-ops`다.
- 글꼴 파일을 찾거나 읽지 않는다. 정확한 메트릭이 필요하면 호출자가 opentype.js 글꼴과 같은 모양의 객체(앱은 `apps/slides/src/main/face-reader.ts`)를 넣은 `FontMetricsProvider`를 주입한다. 그림 바이트도 `media`(mediaRef → data URL)로 주입받는다.

## 항상 지켜야 하는 것

- 같은 입력과 같은 메트릭이면 어느 환경에서나 같은 RenderTree가 나와야 한다. 브라우저의 `measureText`에 기대지 않는다. Node 테스트에서 줄바꿈과 좌표를 고정할 수 있는 이유가 이것이다.
- 기하 값은 전부 px이고, 뷰포트 배율과 중첩 그룹의 오프셋·배율이 이미 반영된 절대 좌표다. 정렬(문단 정렬, 세로 맞춤)도 글리프 좌표에 구워 넣는다. 그리는 쪽이 다시 계산할 것을 남기지 않는다.
- 렌더 트리의 색은 문서 데이터다. UI 테마 값을 참조하지 않고, 밝은 테마와 어두운 테마에서 같은 결과를 낸다.
- `pptx-engine`의 기본 진입점에서는 타입만 import한다. 실행 코드가 필요하면 하위 경로(`/table-grid`, `/identity`, `/background-promote`, `/chart-subkind`)로 가져온다. 이 패키지는 렌더러 번들에 들어가고, 엔진 기본 진입점은 `node:crypto` 같은 Node 전용 import를 끌고 온다.
- 같은 이유로 엔진의 상수를 가져오지 않고 복사해 둔 값이 있다. `DEFAULT_INSETS_EMU`는 엔진의 `DEFAULT_BODY_INSETS`와 같아야 하고 테스트가 이를 확인한다. 한쪽만 바꾸지 않는다.
- 비정상 입력이 `NaN`으로 번지지 않게 한다. 좌표 변환 함수는 유한수가 아닌 입력에 0을 돌려주고, `makeViewport`는 크기가 0 이하이거나 유한수가 아니면 기본 슬라이드 크기(9144000×6858000 EMU)로, 목표 폭이 비정상이면 배율 1로 떨어진다.
- 프로세스 수명 동안 남는 캐시에는 상한을 둔다. 이미지 DPI 캐시와 이미지 종횡비 캐시는 각각 256건이고, 넘치면 가장 오래된 항목부터 버린다. 키로 data URL 전체를 쥐고 있지 않는다(길이와 앞부분 해시만 쓴다).
- "모델에 숨김" 표시는 글자를 바꾸지 않고 글리프 런과 그림 노드에 표시로만 실어 보낸다.
- Electron을 import하지 않는다.

## 이 모듈의 방식

- 층은 `coords` → `fill` → `metrics` → `text-layout` → `build-slide` 순이다. 충실도 검증을 RenderTree에 묶어 두려는 설계이고, 그리는 어댑터는 얇게 둔다.
- 메트릭 구현은 둘이다. `OpentypeMetrics`는 실제 글꼴로 정확히 재고, `HeuristicMetrics`는 글꼴 파일 없이 글자 종류별 비율로 추정한다. 메트릭을 주지 않으면 추정이 쓰이므로 그때의 넘침 수치는 근사값이다.
- `displayFamily`는 측정에 쓴 글꼴 이름을 그리는 쪽에 알려 준다. 없는 글꼴을 대체했을 때 그리는 쪽이 브라우저 기본 대체 글꼴로 그리면, 구워 둔 x 좌표와 실제 폭이 어긋나 글자가 겹치거나 벌어진다.
- 없는 글꼴을 바꿔 그리는 법은 PowerPoint 판마다 다르다. Mac용은 바꾼 글에 커닝을 하지 않고, 이름이 굵으면("Futura Black") 굵게 그린다. Windows용은 커닝을 하고 이름의 굵기를 보지 않는다(`replacesLikeWindows`). 치수가 호환되는 별칭 글꼴은 바꾼 것으로 치지 않는다.
- 측정과 줄바꿈의 최소 단위는 코드 포인트가 아니라 자소 묶음이다. 코드 포인트로 쪼개면 결합 문자가 줄 머리로 밀리고 이모지 연속열의 폭이 여러 글자 폭으로 재진다.
- 그룹 안에서 90°/270° 돌아간 자식은, 그룹의 가로·세로 배율이 다르면 너비가 세로 배율을, 높이가 가로 배율을 따른다. PowerPoint가 회전된 겉 상자를 기준으로 늘리기 때문이다.
- 표는 PowerPoint처럼 `a:gridCol`의 폭을 기준으로 삼고 프레임의 `cx`가 낡았으면 무시한다. 행 높이는 최소값이라 줄바꿈된 글자가 더 필요로 하면 늘어난다.
- 표의 선은 `TableRenderNode.lines`에 그릴 차례대로 있고, 칸의 `borders`는 있는지 없는지를 보는 데만 쓴다(`table-lines.ts`, 결정 0285). 열을 글에 맞추는 폭은 `fittedColumnWidth`가 잰다. 가장 긴 줄, 칸의 좌우 여백, 1mm를 더한 값이고 PowerPoint에서 쟀다.
- 무늬의 점(`pattern-fills.ts`)과 셀 입체의 결(`cell-bevel.ts`)은 PowerPoint의 그림에서 읽은 표다(결정 0306). 눈으로 맞춰 고치지 않는다. 무늬는 쪽에 붙으므로 `pinPatterns`가 채움마다 쪽까지 가는 변환을 적는다. 채움을 지닌 노드를 새로 만들면 `pattern-anchor.ts`에도 더한다.
- 글자 그라데이션의 상자는 줄이다. 글머리와 다른 색 글자까지 그 줄의 처음부터 끝까지이고, 높이는 줄 간격과 상관없이 가장 큰 글자의 1.2배다(`spanLine`, PowerPoint에서 쟀다). 세로쓰기에서는 글과 함께 돈다.
- 효과가 글자의 모양에 달린 글은 `text-art.ts`가 도형 노드(`RenderTextLayout.art`)로 만든다(결정 0308). 글자의 윤곽은 메트릭의 `textOutline`이 준다. 없으면 만들지 않고 그리는 쪽이 글로 그린다. 휘는 규칙은 PowerPoint에서 잰 것이고 `tests/ppt-warps.json`의 점이 지킨다. 반사와 기울인 그림자의 기준은 상자가 아니라 `base`(줄 상자와 바닥글선)다.
- `passthrough` 요소는 미리보기가 있으면 그것으로(SmartArt는 도형 묶음, OLE는 그림), 없으면 종류를 적은 자리표시 칩(`placeholder-chip`)으로 내보낸다.
- 마스터·레이아웃에서 온 노드는 `decoration`으로 표시한다. 읽기 전용이고 선택·끌기·붙임 대상이 아니다.
- 이미지 해상도 태그(PNG pHYs, JPEG 밀도)를 읽는 이유는 PowerPoint가 타일 채움의 한 칸 크기를 이 값으로 정하기 때문이다. 태그가 없으면 144dpi로 본다.
- `bidi-js`에는 타입이 없다. 이 패키지의 소스를 직접 컴파일해 쓰는 소비자(`packages/ui`, Docs 렌더러)는 각자 선언 파일을 둔다.

## PowerPoint와 맞추는 글 배치

글을 놓는 규칙은 **Windows용 PowerPoint(Microsoft 365, 16.0)에서 잰 것**이다(결정 0277). 무엇을 얼마나 쟀고 규칙이 무엇인지는 파일마다 머리말에 있다. 어림으로 고치지 말고 다시 재서 머리말과 시험을 함께 고친다.

| 파일                                     | 규칙                                                                                                                                         |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `metrics.ts`의 `typesetWidth`            | 글자 폭은 글자마다 1/576인치(0.125pt)로 사사오입해 더한다. 커닝은 글꼴의 옛 `kern` 표만 본다                                                 |
| `line-rules.ts`                          | 줄을 끊는 자리, 줄 앞뒤에 못 오는 문장부호, 글자마다 라틴·동아시아 글꼴 가운데 무엇인지(`faceSlot`)                                          |
| `text-layout.ts`의 `LineExtent`          | 줄 높이는 가장 큰 글자의 1.2배, 바닥글선은 글꼴의 Windows 치수를 그 높이에 맞춰 정한 자리                                                    |
| `justify.ts`                             | 양쪽 맞춤에서 남는 자리를 빈칸과 글자 사이에 나누는 법. 문단의 마지막 줄만 펴지 않는다(`<a:br/>` 앞 줄은 편다). 균등 분할은 마지막 줄도 편다 |
| `column-metrics.ts`, `vertical-forms.ts` | 세로쓰기: 가로글을 90도 돌리고 동아시아 글자만 세운다                                                                                        |
| `refit.ts`                               | 글을 고친 뒤의 글자 줄이기 단계와 상자 늘리기                                                                                                |
| `bold-step.ts`                           | 굵은 얼굴이 없는 글꼴을 굵게 할 때, 그리고 아주 가는 CFF 글꼴의 글자 폭                                                                      |
| `stand-in.ts`                            | 글꼴에 없는 글자를 가져오는 글꼴. 런의 다른 글꼴은 보지 않고 글자의 종류가 정한다                                                            |
| `hangul-space.ts`                        | 한국어용 빈칸이 따로 든 글꼴(본고딕·본명조)에서 한글 음절 사이 빈칸의 폭                                                                     |

- **그려진 글자는 파일의 글자와 다를 수 있다.** 줄 끝에서 삼킨 빈칸은 `TextLine.trailingRuns`에, 끊기지 않는 빈칸(NBSP)·대문자 표시·기호 글꼴의 원래 글자는 `GlyphRun.srcText`에 있다. 글을 모델로 돌려보내는 코드(편집창, 대/소문자, 표의 칸 서식)는 `run.text`를 잇지 말고 `source-text.ts`의 `sourcePieces`를 쓴다. 그러지 않으면 고치지 않은 조각까지 바뀐 글로 저장된다.
- 줄바꿈(`<a:br/>`)만 있는 빈 줄은 그 줄바꿈의 크기로, 마지막 줄바꿈 뒤의 빈 줄은 문단 끝 표시의 크기로 높이를 정한다(`tests/soft-break-lines.test.ts`). 글이 있는 줄은 줄바꿈의 크기를 보지 않는다.
- 줄 끝의 빈칸은 줄바꿈이 켜진 상자(`wrap="square"`)에서만 맞춤과 밑줄에서 빠진다. 줄바꿈이 꺼진 상자에서는 글자처럼 자리를 차지한다.
- 브라우저가 그리는 폭이 여기서 정한 폭과 다를 수 있는 런에는 `GlyphRun.setWidthPx`를 싣는다. 그리는 쪽이 글자 사이를 벌려 맞춘다(`apps/slides`의 `letterFit`).
- **일부러 다르게 둔 것이 하나 있다.** PowerPoint는 세로쓰기에서 CFF 글꼴(`.otf`)의 한글을 라틴 글자처럼 눕힌다. 우리는 세워 보인다. 글자가 내려가는 걸음은 같아서 줄 나눔은 달라지지 않는다.

## 기본 도형과 채우기

- **무엇을 어떤 순서와 색으로 채우는지는 `fill.ts`의 `fillLayers`가 정한다(결정 0293).** 길마다 짝수-홀수 규칙으로 채우고 테두리는 마지막이다. 그리는 쪽은 받은 대로 칠한다. 음영의 비율은 PowerPoint의 화소에서 쟀다. 시험: `tests/fill-layers.test.ts`.
- 테두리는 `outlineStroke`를 거친다. 별과 일부 화살표는 이음이 둥글게 적혀 있어도 뾰족하다. `node.stroke`에는 파일의 값을 그대로 둔다. 서식 창과 서식 복사가 그것을 읽는다.
- 슬라이드 노드의 `polygonPoints`는 이제 채우지 않는다. 도형은 모두 길(`pathData`, `fillPathData`, `strokePathData`)로 온다. 그리는 쪽의 `polygonPoints` 갈래는 원본을 받아올 때 부딪치지 않게 남겨 두었다.
- 도형의 모양을 바꾸면 `tests/preset-shapes.test.ts`가 PowerPoint의 넓이와 자리(`ppt-shapes.json`, 178종의 기본값과 조절값 둘)에 맞댄다.

## 선과 화살촉

- **선이 끝나는 자리와 화살촉은 `line-ends.ts`의 `drawLine`이 정한다(결정 0291).** 도형 노드의 `drawnLine`에 그릴 길과 촉의 길이 함께 있다. 그리는 쪽(화면, SVG)은 받은 대로 그리고 크기를 다시 계산하지 않는다. 숫자는 PowerPoint가 저장한 PDF의 꼭짓점이다.
- 화살촉은 열린 길(`a:path`)에만 단다. 닫힌 조각이 하나라도 든 길에는 달지 않는다. 열린 길이 여럿이면 시작 촉은 첫 길에, 끝 촉은 마지막 길에 단다(`drawLines`). 열린 길이 하나라도 있으면 고를 수 있다(`looseEnds`).
- 점선 간격은 `fill.ts`의 `DASHES`에 있다. 선 끝이 둥글거나 네모면 그은 자리를 굵기만큼 줄이고 빈 자리를 늘린다.
- 굽은 연결선은 규격의 도형 정의대로 그린다(`connectorPath`). 조절값을 제한하지 않는다.
- 시험: `tests/line-ends.test.ts`(기대값은 PowerPoint의 꼭짓점이다), `tests/dash-presets.test.ts`, `tests/connector-geometry.test.ts`.

## 원본과 다른 점

2026-12-25에 원본 `61b91fd`와 맞췄다(결정 0274). 남은 차이는 아래다.

- **위 "PowerPoint와 맞추는 글 배치"의 규칙은 모두 우리 것이다.** 원본은 Mac용 PowerPoint에서 잰 규칙을 쓰고, 한글 덱에서 줄이 다르게 나뉜다. 원본을 받아올 때 `tests/ppt-parity.test.ts`와 `tests/line-breaks.test.ts`가 통과해야 한다.
- **2014 차트 확장은 고치기 전까지 파일에 든 그림으로 그린다.** `build-slide.ts`의 `savedChartNode`가 그림을 `bgFill`로 넣고 나머지 그리기 요소를 비운다. 틀의 가로세로 비가 그림과 2% 넘게 다르면 직접 그린다. 시험: `tests/chartex-saved-picture.test.ts`.
- **JPEG 크기는 `image-dpi.ts`의 `jpegSize` 하나로 읽는다.** 원본의 `imageAspect`는 표식 앞의 채움 바이트(`0xFF`)를 건너뛰지 않는다.
- **PowerPoint와 견주는 시험**(`tests/ppt-parity.test.ts`)과 견본·정답은 우리 것이다.

## 테스트

- `npm run test -w @genoffice/pptx-render`, 또는 패키지 폴더에서 `npx vitest run`. 이 패키지에는 픽스처 폴더가 없다. 일부 테스트가 `packages/pptx-engine/tests/fixtures/`의 pptx를 엔진으로 열어 쓰고, 나머지는 슬라이드 모델 객체를 직접 만든다. 글꼴 파일을 읽는 테스트(`ppt-parity`, `typeset-width`, `vertical-text`, `hangul-space`)는 앱에 든 글꼴만 쓴다. 나머지는 정확한 메트릭 경로를 가짜 글꼴 객체로 검증한다.
- vitest 별칭이 `pptx-engine`과 그 하위 경로를 소스로 묶는다. 문자열 별칭은 접두 치환이라 하위 경로를 패키지 이름보다 먼저 적어야 한다. 엔진의 새 하위 경로를 쓰면 별칭도 추가한다.
- **PowerPoint와 견주는 시험**(`tests/ppt-parity.test.ts`)은 견본 글상자 1,006개의 줄 나눔과 자리(일부는 글자마다의 자리)를 PowerPoint가 준 정답과 맞댄다. 아직 다른 상자는 `tests/ppt-parity/known-gaps.json`에 적고 이 목록은 줄어들기만 한다. 지금은 비어 있다. 글 배치를 바꾸면 이 시험부터 돌리고, 좋아졌으면 `UPDATE_PPT_PARITY=1`로 목록을 다시 쓴다. 정답을 다시 재는 법은 `tools/slides-parity/README.md`에 있다.
- 레이아웃 규칙을 바꾸면 좌표·줄 수·넘침 수치를 숫자로 단언하는 사례를 넣고, 방어 코드를 바꾸면 비정상 입력이 유한한 결과로 끝나는지를 넣는다.
- Windows에서 원본 코드 그대로도 실패하는 테스트는 없다.
