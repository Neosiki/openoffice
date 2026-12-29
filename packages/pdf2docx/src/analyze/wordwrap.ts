/**
 * Korean words across the end of a line.
 *
 * Many Korean documents break a line after any syllable, also within a word (Hangul's default, and
 * a browser's); others only between words. A PDF does not say which: the space of a word that ends
 * with its line is not in the file. Taken for a space, the breaks of the first kind cut every other
 * word in two.
 *
 * So each break gets a score from the syllables beside it, from the rest of the page (is the pair,
 * or the word, found elsewhere?) and from the length of the parts. The page as a whole then tells
 * which kind it is: a page that breaks between words has next to no break that looks like the
 * middle of one. Only on the other kind do words go on (`Line.continuesWord`). A page is judged by
 * its own text alone, so the same page reads the same whatever pages are converted with it.
 *
 * The weights are a logistic regression over line ends whose spaces are known: Hangul documents
 * beside the PDFs printed from them, and the same texts set to other measures. On documents that
 * were not in it 9 of 10 line ends come out right, where a space each time is right for half.
 * Syllables too rare in those documents have what counts of other Korean prose say of them.
 */
import type { IrPage, Line, TextBlock } from '../ir'

/** Above 0: the word goes on. Below: it ends with the line. */
type Weights = readonly (readonly [number, string])[]

/** The last syllable of the line */
const LAST: Weights = [
  [5, '범직'],
  [4.5, '거루예접'],
  [4, '밀송완응절평혀현'],
  [3.5, '공달되미버변복순토특판확'],
  [3, '노누득렴류마발방분불선울즘징참촉추충키풍'],
  [2.5, '같개금까꾸났넘넣놓다단디따렸많묻박받보붙빠슬았엇었연옮요유으임있잡졌착찾페펴폴품허험효'],
  [2, '것겠국김남능대들력매머메베빙사석소습승식쓰업존증천측타테파피함했혹활'],
  [1.5, '감건경교규됩략레렵므배병부술안않애였육정져조족책척최취카킨킬하학핵'],
  [
    1,
    '각검결권기델돌동랍려뢰르말맞목무문반본북블새세숫심악앞언없외워웨작좌주즈진채처친코턴폐포표프플필협훼',
  ],
  [
    0.5,
    '갑강걸계곤관광구군글긴끝납내녀높니답당독람럭리린립모못물밍백비상생섭센수시신아약얻역열염올용우운원위융읽입자재적전제종준줄지집차청체치택터통패합항행호화획훈흥',
  ],
  [-0.5, '가간길나넷담도둘락러링맷면명번서설션속스실엔여이일창출침켜클탁티폼해형'],
  [-1, '격고근난년령몇민성양익점질찌츠층칭'],
  [-1.5, '과램런련록망법산숙오온율잘쟁쪽축크'],
  [-2, '견께너던든딩때떤래량로별손써얼에월초태퍼한황회'],
  [-2.5, '갈게닌두론료른며바볼영와음의저커큰편'],
  [-3, '더등럼률막압중칙향히힌'],
  [-3.5, '는된액'],
  [-4, '데될만색알즉첫후'],
  [-4.5, '그및은투할'],
  [-5, '를'],
  [-5.5, '또야을'],
]

/** The first syllable of the next line */
const FIRST: Weights = [
  [7, '록'],
  [6, '으'],
  [5.5, '를'],
  [5, '게'],
  [4.5, '데됨러써와은'],
  [4, '견려면베에웨익증'],
  [3.5, '까램브야었였율쪽탐'],
  [3, '겠널림며므식을졌째층템행혁황'],
  [2.5, '뀌녀는니달던럼렸령례료쇄습취키터할했험'],
  [2, '가갑과될락랑랜략력루리립링벌살오용움입젠져족즈총칙카코태트패획'],
  [1.5, '간격급다래련롯률르망무물미받병비뿐서술았애의이저토하한훈'],
  [1, '관괄금나되된득들라람로론백센션스쓰앙요원일지직집컨켜킬티표함해향화회'],
  [
    0.5,
    '감계광교권기께난납너능단델도드든란량류른름린목반범변분상석성송실심악억업여열외운울음인장적절척체촉출충치칭털학합형히',
  ],
  [
    -0.5,
    '같것고곤공국날네눈만먼모문번보사생선설세섹속승시쓴안액어워유읽임쟁접존주착추측클퍼포풍피홀활',
  ],
  [
    -1,
    '각값경곳근길내대독돌디매머몇밖방배복부삼쉽신아연염올옵위작조중즉진찍참처철축칸타택통특페편평폭현호혼홈후',
  ],
  [-1.5, '강개거건결노더두뒷마민산손솔쌨앞약전제좋질청침컴콘탄탈필항협홍효'],
  [-2, '갈걸구귀깊꼭남넣둔등따많말바발불붙뷰블새셋수응줄차초큰투판폐폴프플확환'],
  [-2.5, '그글끝넘닫레맞맡밀볼빠알앱없영옮잘찾첫최탭'],
  [-3, '김못밝예허'],
  [-3.5, '막순압있종창채첨커'],
  [-4, '검높놓뒤메횟'],
  [-4.5, '때않파'],
  [-5, '논'],
  [-5.5, '또탁'],
  [-7.5, '및'],
]

/** The last two syllables of a word that has more */
const LAST_TWO: Weights = [
  [6, '자격 프로'],
  [5, '특별'],
  [4, '구성 로그 사이 유지 자로 자치 조치 처리'],
  [3, '결재 금의 능력 데이 수도 의사 이용 임용 전자 조에 페이 한국'],
  [
    2,
    '고려 교장 나타 문제 보호 사의 사회 설계 시설 시행 시험 영에 운영 이해 임대 주민 지방 행정 확인 활용',
  ],
  [
    -2,
    '거나 고시 공간 과정 국어 규칙 다른 등록 등의 리트 목적 발생 서도 수정 시간 실제 안전 에서 외의 위한 위해 음에 이는 이상 인가 일반 있어 전략 절차 정성 제출 조용 템의 통해 평가 하고 항목 회적',
  ],
  [
    -3,
    '가장 같이 검토 공동 관이 규정 근거 금액 기능 기준 는지 능한 단체 따라 로운 모든 물의 므로 사업 이라 이어 입주 적용 적인 추가 추진 하게',
  ],
  [-4, '검사 기업 기타 들이 라고 로서 보다 사람 세대 있게 제공 특정 표시'],
  [-6, '다고 의무'],
]

/** The first two */
const FIRST_TWO: Weights = [
  [6, '부터'],
  [5, '수가 적합'],
  [4, '것을 구역 되도 등록 방지 서의 없이 이므 일시 정이'],
  [
    3,
    '개인 거나 도록 되었 부분 서는 시스 시에 어야 이나 자는 적으 적인 정에 지는 하게 하고 하기 해야 혁신',
  ],
  [
    2,
    '같은 규칙 급여 까지 다고 되어 들을 들이 문서 받은 발전 보기 불가 사회 서류 설정 시기 시설 심사 에서 원회 위원 이다 임용 자를 정된 정부 제품 조성 조회 증명 처리 출력 하는 하다',
  ],
  [
    -2,
    '같다 개정 결과 공공 공동 과학 교육 구성 국가 근로 기본 납부 단계 되지 만들 모두 모든 반영 방안 범위 변경 별도 부과 분석 분야 사실 사이 서식 설계 설립 설명 설치 시작 아닌 어려 외부 운영 위한 위해 유형 의무 이루 자동 저장 전체 제공 제출 주요 지속 직접 추가 포함 표준 한계 행정 현재 확대 확보',
  ],
  [
    -3,
    '가능 것으 공모 규정 기반 기안 기준 내에 다음 마련 명시 발생 방수 서명 서비 선정 없는 연구 의해 이하 일반 임대 적용 정을 지원 초기 표시 표현 했다 회의 효과',
  ],
  [-4, '가지 다른 다양 된다 사유 시행 연결 연계 이상 이용 정책 지정 치하 함께 형태'],
  [-5, '관련 데이 비용 의견 호의'],
]

const tableOf = (rows: Weights, separator: string): ReadonlyMap<string, number> =>
  new Map(
    rows.flatMap(([weight, parts]) => parts.split(separator).map((s) => [s, weight] as const)),
  )
const ONE_BEFORE = tableOf(LAST, '')
const ONE_AFTER = tableOf(FIRST, '')
const TWO_BEFORE = tableOf(LAST_TWO, ' ')
const TWO_AFTER = tableOf(FIRST_TWO, ' ')
/** By the syllables of the word before the break and after it: 1, 2, … 6 and more */
const LENGTH_BEFORE = [2.2, 0.2, -0.8, -0.6, -1.2, -0.5]
const LENGTH_AFTER = [2.4, 0.2, -0.5, -0.9, -1.1, -1]

const HANGUL = /[\uac00-\ud7a3]/
const PAIR = /(?=([\uac00-\ud7a3])( ?)([\uac00-\ud7a3]))/g
const WORDS = /[\uac00-\ud7a3]+/g

/** The numbers of entries: "가." or "가)", then 나, 다 … */
const NUMBERS = '가나다라마바사아자차카타파하'
const NUMBER = new RegExp(`^([${NUMBERS}])([.)])`)
const NUMBERS_IN = new RegExp(`(?:^|\\s)([${NUMBERS}])([.)])`, 'g')
/**
 * What stands before the last syllable of a sentence that looks like such a number: "하였|다.",
 * "하지 마|라.", "살펴보|자.", "무엇인|가.", "하|나."
 */
const SENTENCE_ENDS: Readonly<Record<string, RegExp>> = {
  다: /[니한된는같이하되크르준진긴킨린른난낸든운본둔친인]$/,
  라: /[마하이니으더]$/,
  자: /[하보]$/,
  가: /[는은인던]$/,
  나: /[하있없으]$/,
}
/** the past tense, and 있다 */
const endsInDoubleS = (text: string): boolean =>
  (text.charCodeAt(text.length - 1) - 0xac00) % 28 === 20

/** The line ends within brackets, which the letter after it closes: "(한정한|다)" */
function isInBrackets(line: string): boolean {
  let open = 0
  for (const ch of line) {
    if (ch === '(') open++
    else if (ch === ')' && open > 0) open--
  }
  return open > 0
}

/** What the lines of a page say of pairs of syllables, of words and of the numbers of entries */
class PageWords {
  private readonly joined = new Map<string, number>()
  private readonly apart = new Map<string, number>()
  private readonly whole = new Set<string>()
  private readonly begun = new Set<string>()
  private readonly numbers = new Set<string>()

  constructor(lines: Iterable<string>) {
    for (const line of lines) {
      for (const [, number, mark] of line.matchAll(NUMBERS_IN)) this.numbers.add(number! + mark!)
      for (const [, a, space, b] of line.matchAll(PAIR)) {
        const seen = space ? this.apart : this.joined
        seen.set(a! + b!, (seen.get(a! + b!) ?? 0) + 1)
      }
      // the first and the last of a line may be parts of words themselves
      for (const part of line.split(/\s+/).slice(1, -1)) {
        for (const [word] of part.matchAll(WORDS)) {
          this.whole.add(word)
          for (let n = 2; n <= word.length; n++) this.begun.add(word.slice(0, n))
        }
      }
    }
  }

  /**
   * Whether the next line begins with the number of an entry, which goes on from nothing. The page
   * then has the number before it or after it; without a page (`isAlone`) the letter will do.
   */
  isEntry(before: string, after: string, isAlone = false): boolean {
    const [, number, mark] = NUMBER.exec(after) ?? []
    if (!number) return false
    if (mark === ')' && isInBrackets(before)) return false
    if (SENTENCE_ENDS[number]?.test(before)) return false
    if (number === '다' && endsInDoubleS(before)) return false
    if (isAlone) return true
    const at = NUMBERS.indexOf(number)
    const has = (i: number) => this.numbers.has(`${NUMBERS[i]}${mark}`)
    // many a sentence ends in "다." at the beginning of a line
    const isNumber = (i: number) => has(i) && (NUMBERS[i] !== '다' || has(i - 1) || has(i + 1))
    return isNumber(at - 1) || isNumber(at + 1)
  }

  /** The odds (as a logarithm) that a word goes on over this break; both sides are Hangul. */
  score(before: string, after: string): number {
    const head = /[\uac00-\ud7a3]+$/.exec(before)![0]
    const tail = /^[\uac00-\ud7a3]+/.exec(after)![0]
    const [last, first] = [head.at(-1)!, tail[0]!]
    const pair = last + first
    let score =
      -0.8 +
      (ONE_BEFORE.get(last) ?? 0) +
      (ONE_AFTER.get(first) ?? 0) +
      LENGTH_BEFORE[Math.min(head.length, 6) - 1]! +
      LENGTH_AFTER[Math.min(tail.length, 6) - 1]! -
      1.5 * Math.log(((this.apart.get(pair) ?? 0) + 0.3) / ((this.joined.get(pair) ?? 0) + 0.3))
    if (head.length > 1) score += TWO_BEFORE.get(head.slice(-2)) ?? 0
    if (tail.length > 1) score += TWO_AFTER.get(tail.slice(0, 2)) ?? 0
    if (this.whole.has(head)) score -= 0.7
    if (this.whole.has(tail)) score -= 1.4
    if (this.begun.has(head.slice(-3) + first) || this.begun.has(head + first)) score += 2.1
    // "3개월|동안": a counter ends with its number
    if (/[0-9A-Za-z)]/.test(before.at(-head.length - 1) ?? '')) score -= 2.4
    return score
  }
}

/** A line shorter than this says nothing of its page: the label of a narrow cell. */
const MIN_LINE = 4
/** The most that one break speaks for a page that breaks anywhere, and against it. */
const FOR_MOST = 3
const AGAINST_MOST = -0.7
/** From here on a page breaks anywhere. One clear case is enough where nothing speaks against it. */
const ANYWHERE = 2

/**
 * How much more often a break with this score comes up on a page that breaks anywhere, where every
 * other one is in a word, than on one that breaks between words: a logarithm.
 */
const evidence = (score: number): number =>
  Math.min(FOR_MOST, Math.max(AGAINST_MOST, Math.log((1 + Math.exp(score)) / 2)))

export interface LineBreak {
  /** The line that ends, and the one after it */
  readonly before: string
  readonly after: string
}

/**
 * For each of a page's line breaks whether a word goes on over it. `lines`: all lines of the page.
 * For text that never was an `IrPage` (recognized on a phone); pages go through `markCutWords`.
 */
export function wordsGoOn(lines: readonly string[], breaks: readonly LineBreak[]): boolean[] {
  const inHangul = breaks.map(
    ({ before, after }) => HANGUL.test(before.at(-1) ?? '') && HANGUL.test(after[0] ?? ''),
  )
  if (!inHangul.includes(true)) return inHangul
  const words = new PageWords(lines)
  const within = breaks.map(({ before, after }, i) => inHangul[i]! && !words.isEntry(before, after))
  const scores = breaks.map(({ before, after }, i) =>
    within[i] ? words.score(before, after) : -Infinity,
  )
  const sum = scores.reduce(
    (n, score, i) =>
      within[i] && breaks[i]!.before.trim().length >= MIN_LINE ? n + evidence(score) : n,
    0,
  )
  return scores.map((score) => sum > ANYWHERE && score > 0)
}

const textOf = (line: Line): string =>
  line.spans.map((span) => (span.invisible ? '' : span.text)).join('')

/** The texts beside a break that may lie within a word, or null */
function sidesOf(before: Line, after: Line): readonly [string, string] | null {
  // the number of a footnote ends the word it stands after
  if (before.endsWithHyphen || before.spans.at(-1)?.noteRef !== undefined) return null
  const [a, b] = [textOf(before), textOf(after).trimStart()]
  return HANGUL.test(a.at(-1) ?? '') && HANGUL.test(b[0] ?? '') ? [a, b] : null
}

function* textBlocksOf(page: IrPage): Generator<TextBlock> {
  for (const block of page.blocks) {
    if (block.kind === 'text') yield block
    else if (block.kind === 'table') {
      for (const row of block.rows) for (const cell of row) yield* cell.blocks
    }
  }
  for (const note of page.footnotes ?? []) yield* note.blocks
}

/** Marks the lines of a page that begin within a word. */
export function markCutWords(page: IrPage): void {
  const lines: string[] = []
  const breaks: (LineBreak & { next: Line })[] = []
  for (const block of textBlocksOf(page)) {
    block.lines.forEach((line, i) => {
      lines.push(textOf(line))
      const sides = i > 0 && !line.hardBreakBefore && sidesOf(block.lines[i - 1]!, line)
      if (sides) breaks.push({ before: sides[0], after: sides[1], next: line })
    })
  }
  const goesOn = wordsGoOn(lines, breaks)
  if (!goesOn.includes(true)) return
  page.cutsWords = true
  breaks.forEach(({ next }, i) => {
    if (goesOn[i]) next.continuesWord = true
  })
}

const NO_PAGE = new PageWords([])

/** Whether a word goes on from the last line of `page` to the first of the next. */
export function wordGoesOn(page: IrPage, last: Line, first: Line): boolean {
  if (!page.cutsWords) return false
  const sides = sidesOf(last, first)
  return sides !== null && !NO_PAGE.isEntry(...sides, true) && NO_PAGE.score(...sides) > 0
}
