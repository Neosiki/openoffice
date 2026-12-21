# 모바일 PDF 필기 도구

## 누가 그리나

저장된 주석은 손대기 전까지 PDF.js가 쪽 그림에 함께 그린다. 지우기·다시 쓰기·제자리 옮기기가 걸린 주석은 그 주석 하나만 쪽 그림에서 빼고, 바뀐 모양은 편집 층이 그린다. 저장한 뒤에는 다시 연 파일을 PDF.js가 그대로 그린다.

**고른 방식: PDF.js 주석 저장소의 `noView`.** pdfjs-dist 6.2.108 소스로 확인했다.

- 워커는 쪽의 주석을 그릴지 `Annotation.mustBeViewed(annotationStorage)`로 정한다. 저장소에 그 주석 id(`"123R"`)의 값이 `{ noView: true }`이면 그 주석만 그리지 않는다.
- 저장소는 `AnnotationMode.ENABLE_STORAGE`로 그릴 때만 워커에 간다. 그래서 숨길 주석이 있는 쪽만 이 모드로 그린다. 숨길 것이 없는 쪽은 지금과 같은 모드로 그린다.
- `ENABLE_STORAGE`에는 양식 표시가 없다. 호출한 쪽이 `ENABLE_FORMS`(PC, 모바일 양식 기능)를 원하면, 그 모드에서 HTML 양식 층에 맡겨지는 칸(서명 칸이 아니고, HTML 없이 그리는 칸도 자기 캔버스를 쓰는 칸도 아닌 것)도 같은 방식으로 숨긴다. 체크 상자·라디오 단추는 `ENABLE_FORMS`에서 두 모양을 함께 그리지만, 숨길 주석이 있는 쪽에서는 지금 상태의 모양 하나만 그린다.
- 저장소는 문서 하나가 함께 쓴다. 그래서 값은 그리기를 시작하는 순간에만 넣고 바로 뺀다(`withHiddenAnnots`). PDF.js는 `render()`·`getOperatorList()`를 부르는 그 자리에서 저장소를 복사해 간다. 앱의 다른 코드는 이 저장소를 쓰지 않는다.
- 확인: `apps/pdf/tests/hidden-annots.test.ts`가 렌더 연산 목록에서 숨긴 주석의 `beginAnnotation`이 빠지는 것, `ENABLE_FORMS`의 양식 칸 규칙이 그대로인 것, 실제 캔버스에 숨긴 획이 칠해지지 않는 것을 본다.

대안(쪽을 주석 없이 그리고 손대지 않은 주석을 따로 겹쳐 그리기)은 쓰지 않았다.

**코드 자리.**

- 숨길 목록: `apps/pdf/src/renderer/hidden-annots.ts`의 `hiddenAnnotIdsByPage(snapshot)`. 편집 상태의 지우기 전부(글자 표시·메모·저장된 그리기, 다시 쓰기는 열쇠 달린 지우기)와 제자리 옮기기에서 쪽마다 PDF.js id 목록을 만든다.
- 그리기: 모바일 `view/PdfPageCanvas.tsx`와 PC `PdfPage.tsx`가 `hiddenAnnotIds`를 받는다. 모바일은 `usePdfEditChrome`이 목록을 만들어 보기 화면에 넘긴다. 그래서 지울 예정인 저장된 글자 표시가 점선 테두리로 남던 문제(결정 0229 findings)도 함께 없어졌다. PC는 받는 자리만 있고, 지금은 지우기 미리보기(PDFium 그림)가 숨김을 맡는다.
- 저장된 주석 읽기: `apps/pdf/src/main/read-editable-annots.ts`(`readEditableAnnots`), 모양은 `apps/pdf/src/shared/saved-annots.ts`. PC는 `pdf:saved-annots` 채널, 모바일은 엔진 워커의 `readSavedAnnots` 연산으로 부른다.
