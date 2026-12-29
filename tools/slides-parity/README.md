# 슬라이드와 PowerPoint 견주기

슬라이드의 글 배치가 PowerPoint와 같은지 재는 도구다. 시험은 `packages/pptx-render/tests/ppt-parity.test.ts`이고 CI에서도 돈다. PowerPoint는 **정답을 다시 잴 때만** 필요하다.

| 파일(`packages/pptx-render/tests/ppt-parity/`) | 내용                                                                                     |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `decks.ts`                                     | 견본 덱. 코드로 만들고, 글꼴은 앱에 든 것만 쓴다                                         |
| `expected.json`                                | PowerPoint가 나눈 줄과 줄마다의 자리(pt). 덱의 지문이 함께 적혀 있다                     |
| `known-gaps.json`                              | 아직 PowerPoint와 다른 글상자. **줄어들기만 한다.** 새로 틀려도, 맞게 되어도 시험이 실패 |
| `compare.ts`                                   | 우리 배치를 구해 정답과 맞댄다                                                           |

## 배치를 고친 뒤

```bash
npx vitest run tests/ppt-parity.test.ts                       # packages/pptx-render에서. 무엇이 달라졌는지 본다
UPDATE_PPT_PARITY=1 npx vitest run tests/ppt-parity.test.ts   # 좋아졌을 때만 목록을 다시 쓴다
```

목록에 새 상자가 들어가면(나빠지면) 까닭을 PR에 적는다.

## 견본을 고친 뒤(Windows, PowerPoint, Python `pywin32`)

견본의 XML이 바뀌면 지문이 달라져 시험이 실패한다. 그때 정답을 다시 잰다(1분 안팎).

```bash
npx tsx tools/slides-parity/write-decks.mts <임시 폴더>
python tools/slides-parity/measure_powerpoint.py <임시 폴더>
```

- PowerPoint에 열린 문서가 있으면 멈춘다. 끝나면 창 위치를 되돌린다.
- PC에 없는 글꼴은 그 Windows 세션에만 잠깐 올렸다가 내린다. 설치하지 않는다.
- 견본 이름이 Windows의 최근 파일 목록에 남는다.

## 열기·저장 시간과 메모리

```bash
npm run build -w @genoffice/slides && npm run build -w @genoffice/shell
node tools/slides-parity/perf.mjs <덱.pptx> [...]
```

덱의 사본을 화면 밖 앱에서 열고 저장한다. PC마다 값이 다르니 CI에서는 돌리지 않고, 고치기 전과 후를 같은 PC에서 견준다.
