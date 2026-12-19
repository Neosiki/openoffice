# apps/image (`@genoffice/image`)

이미지 뷰어와 편집기다. PNG·JPEG·WebP·GIF·BMP를 열고 PNG·JPEG·WebP로 저장한다. 픽셀 계산은 모두 `packages/image-engine`(Rust WebAssembly)이 한다. 계획과 남은 일은 `docs/plans/image-editor.md`, 결정은 0245에 있다.

## 맡은 범위

- 메인 프로세스(`src/main/image-main.ts`): 보기 만들기, 열기 전 검사(`imageOpenRefusal`), 파일 읽기와 원자적 쓰기, 같은 폴더의 앞뒤 이미지, 닫기 확인, 복구 사본. 픽셀을 풀지 않는다.
- 화면(`src/renderer/`)
  - `engine/`: 워커(`worker.ts`), 요청을 순서대로 주고받는 창구(`client.ts`), 열린 이미지의 상태(`image-document.ts`).
  - `draw/`: 글자·화살표·사각형(`annotation.ts`), 자르기 틀(`crop.ts`), 확대와 이동(`viewport.ts`), 캔버스에 그리기(`paint.ts`). 화면 부품 없이 시험할 수 있는 순수 코드다.
  - `use-notes.ts`: 손에 든 글자·도형을 레이어로 만들기까지.
  - `components/`, `App.tsx`: 리본, 옆 창, 무대, 저장 창.
- 문구: 화면은 `src/renderer/i18n/app/`, 대화 상자는 `src/main/i18n/`. 각 22개 언어.

탭·메뉴·홈 목록·파일 연결은 `apps/shell`이 맡는다.

## 항상 지켜야 하는 것

- **엔진은 워커에서만 부른다.** 큰 사진은 호출 하나가 몇 초 걸린다.
- **바뀐 것이 없는 저장은 파일을 쓰지 않는다.** 움직이는 이미지, GIF, BMP는 원래 파일에 덮어쓰지 않고 새 파일로 저장한다.
- **메인 프로세스는 저장할 바이트가 고른 형식인지 다시 본다**(`sniffFormat`).
- 슬라이더를 움직이는 동안은 `ImageDocument.tryOut`으로 줄인 미리보기만 보인다. 처리 중에는 가장 마지막 값만 기억한다. 적용하지 않고 다른 도구로 넘어가거나 저장하면 보이던 대로 적용한다. Esc나 실행 취소는 버린다.
- 글자·화살표·사각형은 하나가 레이어 하나이고, 다시 고칠 값은 레이어의 `meta`에 있다. 크기 바꾸기·회전·뒤집기를 하면 엔진이 `meta`를 지우므로 더는 고칠 수 없다(되돌리면 다시 고칠 수 있다).
- 자동 저장은 두지 않는다. JPEG는 저장할 때마다 화질이 떨어지고, 원래 사진은 사용자가 저장을 누를 때만 바뀌어야 한다.
- 이미지에 들어가는 색(글자·도형 색표)은 앱 테마를 따르지 않는다.
- `shared/formats.ts`의 확장자 목록을 바꾸면 셸의 `IMAGE_RE`, `LAUNCHABLE_EXTS`, 열기 창 목록, `installer.nsh`도 맞춘다.

## 시험

- `npm run test -w @genoffice/image`, `npm run typecheck -w @genoffice/image`, `npm run build -w @genoffice/image`
- 앱에서: `E2E_NO_VIDEO=1 npx playwright test --config e2e/playwright.config.ts "image-editor\.spec"`. 먼저 이 앱과 셸을 빌드한다. 확장자까지 적는다. 작업 폴더 이름이 `image-editor`면 앞부분만으로는 모든 시험이 걸린다.
