/**
 * Decks that PowerPoint and our layout are compared on.
 *
 * They are written from text instead of being stored as files, so every case can be read in a
 * review. PowerPoint's answers live in `expected.json`; `fingerprint` ties each answer to the
 * exact XML it was measured on, so changing a case without measuring it again fails the test.
 *
 * Only fonts that ship with the app are used (FONT_FILES): the result is the same on every PC and
 * in CI. To measure again see `tools/slides-parity/README.md`.
 */
import { createHash } from 'node:crypto'
import JSZip from 'jszip'

export interface ParityRun {
  t: string
  lang?: string
  alt?: string
  b?: boolean
  sz?: number
  latin?: string
  ea?: string
  /** Extra <a:rPr> attributes, written as is */
  attrs?: string
}

export interface ParityPara {
  runs: ParityRun[]
  /** <a:pPr> attributes / children, written as is */
  ppr?: string
  inner?: string
}

export interface ParityBox {
  name: string
  w: number
  h?: number
  geom?: string
  /** <a:gd> children of avLst */
  adj?: Record<string, number>
  /** <a:bodyPr> attributes / children, written as is */
  body?: string
  fit?: string
  /** <a:lstStyle> children, written as is */
  list?: string
  paras: ParityPara[]
  /** <p:ph .../> attributes: the box is a placeholder, and takes its place from the layout unless
   *  it has an xfrm */
  ph?: string
  /** <a:xfrm> attributes, written as is */
  xfrm?: string
  /** Ask PowerPoint for the place of every letter as well */
  letters?: true
}

export interface ParityTable {
  name: string
  cols: number[]
  rows: number[]
  /** Cell text, row by row */
  cells: ParityPara[][][]
}

export interface ParitySlide {
  /** 1 = no placeholders; 2..8 = body placeholder variants (see LAYOUTS) */
  layout?: number
  boxes?: ParityBox[]
  tables?: ParityTable[]
}

export interface ParityDeck {
  id: string
  slides: ParitySlide[]
}

const EMU = 12700
const emu = (pt: number): number => Math.round(pt * EMU)
const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const SANS = 'Pretendard'
const MONO = 'IBM Plex Mono'
/** TrueType faces: one with vertical metrics, and one without that asks for its typographic extent */
const DODUM = 'Gowun Dodum'
const ROUND = 'Do Hyeon'
/** A TrueType face with a space of its own between Hangul syllables */
const SERIF = 'Noto Serif KR'
/** Marks a Korean PowerPoint writes on Korean text */
const KO = { lang: 'ko-KR', alt: 'en-US' }

// ── XML writers ────────────────────────────────────────────────────

function runXml(r: ParityRun): string {
  if (r.t === '\n') return `<a:br><a:rPr${r.lang ? ` lang="${r.lang}"` : ''}/></a:br>`
  const attrs = [
    r.lang ? ` lang="${r.lang}"` : '',
    r.alt ? ` altLang="${r.alt}"` : '',
    r.sz ? ` sz="${Math.round(r.sz * 100)}"` : '',
    r.b ? ' b="1"' : '',
    r.attrs ? ` ${r.attrs}` : '',
  ].join('')
  const fonts =
    (r.latin ? `<a:latin typeface="${r.latin}"/>` : '') + (r.ea ? `<a:ea typeface="${r.ea}"/>` : '')
  return `<a:r><a:rPr${attrs}>${fonts}</a:rPr><a:t>${esc(r.t)}</a:t></a:r>`
}

function parasXml(paras: ParityPara[]): string {
  return paras
    .map((p) => {
      const ppr =
        p.ppr || p.inner ? `<a:pPr${p.ppr ? ` ${p.ppr}` : ''}>${p.inner ?? ''}</a:pPr>` : ''
      return `<a:p>${ppr}${p.runs.map(runXml).join('')}</a:p>`
    })
    .join('')
}

function boxXml(b: ParityBox, id: number, x: number, y: number): string {
  const av = Object.entries(b.adj ?? {})
    .map(([k, v]) => `<a:gd name="${k}" fmla="val ${v}"/>`)
    .join('')
  const place =
    b.ph && b.xfrm === undefined
      ? '<p:spPr/>'
      : `<p:spPr><a:xfrm${b.xfrm ? ` ${b.xfrm}` : ''}><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(b.w)}" cy="${emu(b.h ?? 60)}"/></a:xfrm>` +
        `<a:prstGeom prst="${b.geom ?? 'rect'}"><a:avLst>${av}</a:avLst></a:prstGeom></p:spPr>`
  const nv = b.ph
    ? `<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${b.ph}/></p:nvPr>`
    : `<p:cNvSpPr${b.geom ? '' : ' txBox="1"'}/><p:nvPr/>`
  const bodyPr =
    b.body || b.fit
      ? `<a:bodyPr${b.body ? ` ${b.body}` : ''}>${b.fit ?? ''}</a:bodyPr>`
      : '<a:bodyPr/>'
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(b.name)}"/>${nv}</p:nvSpPr>${place}` +
    `<p:txBody>${bodyPr}${b.list ? `<a:lstStyle>${b.list}</a:lstStyle>` : '<a:lstStyle/>'}` +
    `${parasXml(b.paras)}</p:txBody></p:sp>`
  )
}

function tableXml(t: ParityTable, id: number, x: number, y: number): string {
  const w = t.cols.reduce((a, c) => a + c, 0)
  const h = t.rows.reduce((a, c) => a + c, 0)
  const grid = t.cols.map((c) => `<a:gridCol w="${emu(c)}"/>`).join('')
  const rows = t.rows
    .map(
      (rh, r) =>
        `<a:tr h="${emu(rh)}">` +
        t.cells[r]!.map(
          (c) =>
            `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${parasXml(c)}</a:txBody><a:tcPr/></a:tc>`,
        ).join('') +
        '</a:tr>',
    )
    .join('')
  return (
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${esc(t.name)}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></p:xfrm>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/>` +
    `<a:tblGrid>${grid}</a:tblGrid>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
  )
}

const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const TREE_HEAD =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const bodyPh = (name: string, bodyPr: string, place = true): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="2" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>` +
  (place
    ? `<p:spPr><a:xfrm><a:off x="${emu(60)}" y="${emu(60)}"/><a:ext cx="${emu(420)}" cy="${emu(200)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>`
    : '<p:spPr/>') +
  `<p:txBody>${bodyPr}<a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Body</a:t></a:r></a:p></p:txBody></p:sp>`

/** Layouts: 1 has no body; 2 leaves the fit to the master (shrink); 3 shrinks itself; 4 never
 *  shrinks; 5 has a ratio stored; 6 to 8 state columns, a direction and no wrapping */
const LAYOUTS = [
  '',
  bodyPh('Body', '<a:bodyPr/>'),
  bodyPh('Body', '<a:bodyPr><a:normAutofit/></a:bodyPr>'),
  bodyPh('Body', '<a:bodyPr><a:noAutofit/></a:bodyPr>'),
  bodyPh('Body', '<a:bodyPr><a:normAutofit fontScale="70000" lnSpcReduction="20000"/></a:bodyPr>'),
  bodyPh('Body', '<a:bodyPr numCol="2" spcCol="180000"/>'),
  bodyPh('Body', '<a:bodyPr vert="eaVert"/>'),
  bodyPh('Body', '<a:bodyPr wrap="none"/>'),
]

function levels(size: number): string {
  return [1, 2, 3, 4, 5, 6, 7, 8, 9]
    .map(
      (n) =>
        `<a:lvl${n}pPr marL="0" indent="0" algn="l" latinLnBrk="${n === 1 ? 1 : 0}"><a:defRPr sz="${size * 100}">` +
        `<a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${n}pPr>`,
    )
    .join('')
}

function masterXml(): string {
  const ids = LAYOUTS.map(
    (_, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="rId${i + 1}"/>`,
  ).join('')
  return (
    `${HEAD}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
    `<p:spTree>${TREE_HEAD}${bodyPh('Master Body', '<a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720"><a:normAutofit/></a:bodyPr>')}</p:spTree></p:cSld>` +
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
    `<p:sldLayoutIdLst>${ids}</p:sldLayoutIdLst>` +
    `<p:txStyles><p:titleStyle>${levels(32).split('<a:lvl2pPr')[0]}</p:titleStyle><p:bodyStyle>${levels(20)}</p:bodyStyle><p:otherStyle>${levels(18)}</p:otherStyle></p:txStyles></p:sldMaster>`
  )
}

const layoutXml = (sp: string): string =>
  `${HEAD}<p:sldLayout ${NS} preserve="1"><p:cSld name="${sp ? 'Body' : 'Blank'}"><p:spTree>${TREE_HEAD}${sp}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`

function themeXml(): string {
  const clr = (n: string, v: string): string => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`
  const font = `<a:latin typeface="${SANS}"/><a:ea typeface="${SANS}"/><a:cs typeface=""/>`
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  const line = `<a:ln w="9525">${fill}</a:ln>`
  const effect = '<a:effectStyle><a:effectLst/></a:effectStyle>'
  return (
    `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Parity"><a:themeElements><a:clrScheme name="Parity">` +
    clr('dk1', '000000') +
    clr('lt1', 'FFFFFF') +
    clr('dk2', '1F2937') +
    clr('lt2', 'E5E7EB') +
    clr('accent1', '4338CA') +
    clr('accent2', '0F766E') +
    clr('accent3', 'B45309') +
    clr('accent4', 'BE185D') +
    clr('accent5', '1D4ED8') +
    clr('accent6', '15803D') +
    clr('hlink', '2563EB') +
    clr('folHlink', '7C3AED') +
    `</a:clrScheme><a:fontScheme name="Parity"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="Parity"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst>` +
    `<a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
  )
}

function slideXml(s: ParitySlide): string {
  let id = 2
  const COLS = 6
  const boxes = (s.boxes ?? []).map((b, i) =>
    boxXml(b, id++, 10 + (i % COLS) * 160, 10 + Math.floor(i / COLS) * 70),
  )
  const tables = (s.tables ?? []).map((t, i) => tableXml(t, id++, 20 + i * 320, 20))
  return (
    `${HEAD}<p:sld ${NS}><p:cSld><p:spTree>${TREE_HEAD}${boxes.join('')}${tables.join('')}</p:spTree></p:cSld>` +
    '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'
  )
}

const rels = (list: Array<[string, string]>): string =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  list
    .map(
      ([type, target], i) =>
        `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`,
    )
    .join('') +
  '</Relationships>'

/** Every part of the deck, in a fixed order. */
function parts(deck: ParityDeck): Array<[string, string]> {
  const n = deck.slides.length
  const type = (part: string, t: string): string =>
    `<Override PartName="/ppt/${part}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`
  const out: Array<[string, string]> = [
    [
      '[Content_Types].xml',
      `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        type('presentation.xml', 'presentationml.presentation.main') +
        type('slideMasters/slideMaster1.xml', 'presentationml.slideMaster') +
        type('theme/theme1.xml', 'theme') +
        LAYOUTS.map((_, i) =>
          type(`slideLayouts/slideLayout${i + 1}.xml`, 'presentationml.slideLayout'),
        ).join('') +
        deck.slides
          .map((_, i) => type(`slides/slide${i + 1}.xml`, 'presentationml.slide'))
          .join('') +
        '</Types>',
    ],
    ['_rels/.rels', rels([['officeDocument', 'ppt/presentation.xml']])],
    [
      'ppt/presentation.xml',
      `${HEAD}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId${n + 1}"/></p:sldMasterIdLst>` +
        `<p:sldIdLst>${deck.slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldIdLst>` +
        `<p:sldSz cx="${emu(960)}" cy="${emu(540)}"/><p:notesSz cx="6858000" cy="9144000"/>` +
        `<p:defaultTextStyle>${levels(18)}</p:defaultTextStyle></p:presentation>`,
    ],
    [
      'ppt/_rels/presentation.xml.rels',
      rels([
        ...deck.slides.map((_, i): [string, string] => ['slide', `slides/slide${i + 1}.xml`]),
        ['slideMaster', 'slideMasters/slideMaster1.xml'],
        ['theme', 'theme/theme1.xml'],
      ]),
    ],
    ['ppt/theme/theme1.xml', themeXml()],
    ['ppt/slideMasters/slideMaster1.xml', masterXml()],
    [
      'ppt/slideMasters/_rels/slideMaster1.xml.rels',
      rels([
        ...LAYOUTS.map((_, i): [string, string] => [
          'slideLayout',
          `../slideLayouts/slideLayout${i + 1}.xml`,
        ]),
        ['theme', '../theme/theme1.xml'],
      ]),
    ],
  ]
  LAYOUTS.forEach((sp, i) => {
    out.push([`ppt/slideLayouts/slideLayout${i + 1}.xml`, layoutXml(sp)])
    out.push([
      `ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`,
      rels([['slideMaster', '../slideMasters/slideMaster1.xml']]),
    ])
  })
  deck.slides.forEach((s, i) => {
    out.push([`ppt/slides/slide${i + 1}.xml`, slideXml(s)])
    out.push([
      `ppt/slides/_rels/slide${i + 1}.xml.rels`,
      rels([['slideLayout', `../slideLayouts/slideLayout${s.layout ?? 1}.xml`]]),
    ])
  })
  return out
}

export function fingerprint(deck: ParityDeck): string {
  const h = createHash('sha256')
  for (const [name, xml] of parts(deck)) h.update(`${name}\n${xml}\n`)
  return h.digest('hex').slice(0, 16)
}

export async function buildDeck(deck: ParityDeck): Promise<Uint8Array> {
  const zip = new JSZip()
  const date = new Date(Date.UTC(2026, 0, 1))
  for (const [name, xml] of parts(deck)) zip.file(name, xml, { date })
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

// ── Cases ──────────────────────────────────────────────────────────

/** The same text in boxes of several widths: where it breaks shows the rule. */
const sweep = (
  name: string,
  widths: number[],
  make: (w: number) => Omit<ParityBox, 'name' | 'w'>,
): ParityBox[] => widths.map((w) => ({ name: `${name} | ${w}`, w, ...make(w) }))
const range = (from: number, to: number, step: number): number[] =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step)
const one = (...runs: ParityRun[]): ParityPara[] => [{ runs }]
const FLUSH = 'wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"'

const SENTENCE = '학습자가 스스로 질문을 만들고 서로의 생각을 나누며 깊이 있는 이해로 나아간다'

const languageMarks: ParityDeck = {
  id: 'language-marks',
  slides: (
    [
      ['none', {}, ''],
      ['ko', { lang: 'ko-KR' }, ''],
      ['ko+en', KO, ''],
      ['en+ko', { lang: 'en-US', alt: 'ko-KR' }, ''],
      ['en', { lang: 'en-US' }, ''],
      ['ja', { lang: 'ja-JP' }, ''],
      ['ko, word break off', KO, 'latinLnBrk="0"'],
      ['ko, word break on', KO, 'latinLnBrk="1"'],
      ['en, word break off', { lang: 'en-US' }, 'latinLnBrk="0"'],
      ['none, word break off', {}, 'latinLnBrk="0"'],
    ] as Array<[string, Partial<ParityRun>, string]>
  ).map(([name, mark, ppr]) => ({
    boxes: sweep(name, [130, 170, 210, 250, 290, 350], () => ({
      body: FLUSH,
      paras: [{ ppr, runs: [{ t: SENTENCE, sz: 16, ...mark }] }],
    })),
  })),
}

const runBoundaries: ParityDeck = {
  id: 'run-boundaries',
  slides: (
    [
      ['bold word + particle', ['교과 성취기준을 새로 ', '*적용', '되며 두 가지 방식을 비교한다']],
      ['plain split word', ['교과 성취기준을 새로 ', '적용', '되며 두 가지 방식을 비교한다']],
      ['number + unit', ['우리 학교는 지난 ', '@2024', '년부터 이 사업을 시작했다']],
      [
        'english word split',
        ['We use ', '*Power', 'Point and other tools for the lesson every week'],
      ],
      ['bold inside a sentence', ['수업의 ', '*핵심 질문', '은 학생의 삶과 이어질 때 힘이 생긴다']],
      [
        'closing mark after bold',
        ['이 활동은 ', '*탐구', '(探究)이며 ', '*협력', '이다. 함께 묻고 답한다'],
      ],
    ] as Array<[string, string[]]>
  ).map(([name, texts]) => ({
    boxes: sweep(name, range(90, 300, 18), () => ({
      body: FLUSH,
      paras: [
        {
          ppr: 'latinLnBrk="0"',
          runs: texts.map((t) => {
            const mark =
              t[0] === '*' ? { b: true } : t[0] === '@' ? { lang: 'en-US', alt: 'ko-KR' } : {}
            return { t: t.replace(/^[*@]/, ''), sz: 14, ...KO, ...mark }
          }),
        },
      ],
    })),
  })),
}

const ENGLISH: Array<[string, string]> = [
  ['plain', 'The quick brown fox jumps over the lazy dog near the river bank'],
  ['hyphens', 'A state-of-the-art, problem-based learning unit for well-being and self-study'],
  [
    'slashes and address',
    'See https://example.org/materials/unit-3/index.html and/or the class page',
  ],
  ['dashes', 'Plan the week – then the day—and leave room 10–12 for questions...really'],
  ['numbers', 'Sales rose 12.5% to $1,234,567.89 (up from 2,048) on 2026-12-25 at 09:30'],
]

const englishWords: ParityDeck = {
  id: 'english-words',
  slides: [
    ...ENGLISH.map(([name, t]) => ({
      boxes: sweep(name, range(80, 260, 15), () => ({
        body: FLUSH,
        paras: [{ ppr: 'latinLnBrk="0"', runs: [{ t, sz: 14, lang: 'en-US' }] }],
      })),
    })),
    // The Korean PowerPoint default lets a line end inside a word (latinLnBrk="1")
    ...(
      [
        ['en', { lang: 'en-US' }],
        ['en+ko', { lang: 'en-US', alt: 'ko-KR' }],
        ['ko+en', KO],
        ['none', {}],
      ] as Array<[string, Partial<ParityRun>]>
    ).map(([mark, attrs]) => ({
      boxes: ENGLISH.slice(0, 3).flatMap(([name, t]) =>
        sweep(`${name}, breaks allowed, ${mark}`, range(90, 240, 30), () => ({
          body: FLUSH,
          paras: [{ ppr: 'latinLnBrk="1"', runs: [{ t, sz: 14, ...attrs }] }],
        })),
      ),
    })),
  ],
}

const MARKS: Array<[string, string]> = [
  ['space', ' '],
  ['comma', ','],
  ['period', '.'],
  ['paren', '('],
  ['middle dot', '·'],
  ['ellipsis', '…'],
  ['hyphen', '-'],
  ['tilde', '~'],
  ['slash', '/'],
  ['colon', ':'],
  ['percent', '%'],
  ['single quote', '‘'],
  ['double quote', '”'],
  ['arrow', '→'],
  ['digit', '7'],
  ['letter', 'a'],
]

const punctuationFonts: ParityDeck = {
  id: 'punctuation-fonts',
  slides: [
    ...(
      [
        ['mono + sans', MONO, SANS],
        ['sans + sans', SANS, SANS],
      ] as Array<[string, string, string]>
    ).map(([name, latin, ea]) => ({
      boxes: MARKS.map(([m, ch]) => ({
        name: `${name} | ${m}`,
        w: 400,
        body: 'wrap="none" lIns="0" tIns="0" rIns="0" bIns="0"',
        paras: one({ t: Array.from({ length: 9 }, () => '가').join(ch), sz: 24, latin, ea, ...KO }),
      })),
    })),
    {
      boxes: sweep('mono + sans sentence', range(150, 420, 18), () => ({
        body: FLUSH,
        paras: one({
          t: '읽기, 쓰기, 말하기(발표)를 한 단원 안에서 잇는다. 평가는 과정 중심·수행 중심으로 한다.',
          sz: 14,
          latin: MONO,
          ea: SANS,
          ...KO,
        }),
      })),
    },
  ],
}

const lineEndMarks: ParityDeck = {
  id: 'line-end-marks',
  slides: (
    [
      ['period', [{ t: '함께 읽고 묻는다. 다시 쓰고 나눈다. 그리고 돌아본다.' }]],
      ['comma', [{ t: '준비물은 공책, 색연필, 가위, 풀, 자, 그리고 스티커이다' }]],
      ['paren', [{ t: '활동(모둠) 뒤에 발표(개인)를 하고 정리(전체)한다' }]],
      ['quote', [{ t: '아이가 “왜요?” 하고 물으면 “같이 볼까?” 하고 답한다' }]],
      [
        'mark in the next run',
        [
          { t: '이번 주 주제는 ' },
          { t: '함께 읽기', b: true },
          { t: ', 다음 주는 ' },
          { t: '함께 쓰기', b: true },
          { t: '. 그다음은 쉰다' },
        ],
      ],
    ] as Array<[string, ParityRun[]]>
  ).map(([name, runs]) => ({
    boxes: sweep(name, range(92, 164, 3), () => ({
      body: FLUSH,
      paras: [{ ppr: 'latinLnBrk="0"', runs: runs.map((r) => ({ sz: 14, ...KO, ...r })) }],
    })),
  })),
}

const SHAPES: Array<[string, Record<string, number>?]> = [
  ['rect'],
  ['roundRect'],
  ['roundRect', { adj: 50000 }],
  ['roundRect', { adj: 5000 }],
  ['ellipse'],
  ['triangle'],
  ['rtTriangle'],
  ['diamond'],
  ['parallelogram'],
  ['trapezoid'],
  ['pentagon'],
  ['hexagon'],
  ['octagon'],
  ['plus'],
  ['star5'],
  ['star8'],
  ['rightArrow'],
  ['leftArrow'],
  ['upArrow'],
  ['leftRightArrow'],
  ['homePlate'],
  ['chevron'],
  ['wedgeRectCallout'],
  ['wedgeRoundRectCallout'],
  ['wedgeEllipseCallout'],
  ['cloudCallout'],
  ['round1Rect'],
  ['round2SameRect'],
  ['round2SameRect', { adj1: 50000, adj2: 0 }],
  ['round2DiagRect'],
  ['snip1Rect'],
  ['snip2SameRect'],
  ['plaque'],
  ['can'],
  ['cube'],
  ['bevel'],
  ['foldedCorner'],
  ['frame'],
  ['flowChartProcess'],
  ['flowChartDecision'],
  ['flowChartTerminator'],
  ['flowChartInputOutput'],
  ['flowChartDocument'],
  ['flowChartPredefinedProcess'],
  ['ribbon2'],
  ['heart'],
  ['cloud'],
  ['donut'],
]

const shapeTextArea: ParityDeck = {
  id: 'shape-text-area',
  slides: [150, 236].map((w) => ({
    boxes: SHAPES.map(([geom, adj]) => ({
      name: `${geom}${adj ? ` ${JSON.stringify(adj).replace(/["{}]/g, '')}` : ''} | ${w}`,
      w,
      h: w === 150 ? 90 : 120,
      geom,
      adj,
      body: 'wrap="square" anchor="ctr"',
      paras: [
        {
          ppr: 'algn="ctr" latinLnBrk="0"',
          runs: [{ t: '모둠이 고른 책을 돌아가며 소리 내어 읽는다', sz: 13, ...KO }],
        },
      ],
    })),
  })),
}

const LONG = [
  '수업의 처음에 오늘 다룰 질문을 함께 읽고 저마다 떠오르는 생각을 적는다',
  '모둠에서 서로의 생각을 견주고 비슷한 것끼리 묶어 이름을 붙인다',
  '다른 모둠의 이름표를 둘러보며 궁금한 점을 붙임쪽지에 남긴다',
  '처음 질문으로 돌아가 달라진 생각과 그 까닭을 한 문단으로 쓴다',
]
const body = (lines: string[], sz?: number): ParityPara[] =>
  lines.map((t) => ({ ppr: 'latinLnBrk="0"', runs: [{ t, ...(sz ? { sz } : {}), ...KO }] }))

const inheritedShrink: ParityDeck = {
  id: 'inherited-shrink',
  slides: [2, 3, 4].flatMap((layout) =>
    [3, 5, 7].map((n) => ({
      layout,
      boxes: [
        {
          name: `layout ${layout} | ${n} paragraphs`,
          w: 420,
          h: 200,
          ph: 'type="body" idx="1"',
          paras: body(Array.from({ length: n }, (_, i) => LONG[i % LONG.length]!)),
        },
      ],
    })),
  ),
}

const inheritedBody: ParityDeck = {
  id: 'inherited-body',
  slides: (
    [
      [5, 'stored scale'],
      [6, 'columns'],
      [7, 'upright columns'],
      [8, 'no wrap'],
    ] as Array<[number, string]>
  ).flatMap(([layout, name]) =>
    [
      [name, undefined],
      // what the shape says itself comes first
      [`${name}, overruled`, 'wrap="square" numCol="1" vert="horz"'],
    ].map(([n, own]) => ({
      layout,
      boxes: [
        {
          name: n!,
          w: 420,
          h: 200,
          ph: 'type="body" idx="1"',
          ...(own ? { body: own, fit: '<a:normAutofit/>' } : {}),
          paras: body(LONG.slice(0, 2)),
        },
      ],
    })),
  ),
}

const storedShrink: ParityDeck = {
  id: 'stored-shrink',
  slides: [
    {
      boxes: (
        [
          ['no stored scale', '<a:normAutofit/>'],
          ['92.5%', '<a:normAutofit fontScale="92500"/>'],
          ['85% -10%', '<a:normAutofit fontScale="85000" lnSpcReduction="10000"/>'],
          ['62.5% -20%', '<a:normAutofit fontScale="62500" lnSpcReduction="20000"/>'],
          ['off', '<a:noAutofit/>'],
          ['grow', '<a:spAutoFit/>'],
        ] as Array<[string, string]>
      ).flatMap(([name, fit]) =>
        // 150pt holds the text at 100%, 90pt does not
        [150, 90].map((h) => ({
          name: `${name} | ${h}pt high`,
          w: 300,
          h,
          body: 'wrap="square"',
          fit,
          paras: body(LONG.slice(0, 3), 18),
        })),
      ),
    },
  ],
}

/** What a stored ratio does to the spacing of lines and paragraphs */
const shrunkSpacing: ParityDeck = {
  id: 'shrunk-spacing',
  slides: (
    [
      ['100% -10%', '<a:normAutofit lnSpcReduction="10000"/>'],
      ['85% -20%', '<a:normAutofit fontScale="85000" lnSpcReduction="20000"/>'],
      ['55% -20%', '<a:normAutofit fontScale="55000" lnSpcReduction="20000"/>'],
    ] as Array<[string, string]>
  ).map(([ratio, fit]) => ({
    boxes: (
      [
        ['lines 150%', '<a:lnSpc><a:spcPct val="150000"/></a:lnSpc>'],
        ['lines 90%', '<a:lnSpc><a:spcPct val="90000"/></a:lnSpc>'],
        ['lines 26pt', '<a:lnSpc><a:spcPts val="2600"/></a:lnSpc>'],
        ['before 50%', '<a:spcBef><a:spcPct val="50000"/></a:spcBef>'],
        ['before 10pt', '<a:spcBef><a:spcPts val="1000"/></a:spcBef>'],
        ['after 10pt', '<a:spcAft><a:spcPts val="1000"/></a:spcAft>'],
        [
          'lines 120%, before 50%',
          '<a:lnSpc><a:spcPct val="120000"/></a:lnSpc><a:spcBef><a:spcPct val="50000"/></a:spcBef>',
        ],
      ] as Array<[string, string]>
    ).map(([name, inner]) => ({
      name: `${ratio} | ${name}`,
      w: 300,
      h: 150,
      body: 'wrap="square"',
      fit,
      paras: body(LONG.slice(0, 3), 18).map((p) => ({ ...p, inner })),
    })),
  })),
}

const bullet = (
  inner: string,
  ppr = 'marL="228600" indent="-228600" latinLnBrk="0"',
): Pick<ParityPara, 'ppr' | 'inner'> => ({ ppr, inner })

const bulletsAndIndents: ParityDeck = {
  id: 'bullets-and-indents',
  slides: [
    {
      boxes: (
        [
          ['dot', bullet(`<a:buFont typeface="${SANS}"/><a:buChar char="•"/>`)],
          ['square', bullet(`<a:buFont typeface="${SANS}"/><a:buChar char="■"/>`)],
          ['no hanging', bullet('<a:buChar char="-"/>', 'marL="0" indent="0" latinLnBrk="0"')],
          ['number', bullet('<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>')],
          [
            'number in parens',
            bullet('<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicParenBoth"/>'),
          ],
          ['first line indent', bullet('<a:buNone/>', 'marL="0" indent="254000" latinLnBrk="0"')],
          ['left margin', bullet('<a:buNone/>', 'marL="457200" indent="0" latinLnBrk="0"')],
          [
            'narrow hanging',
            bullet('<a:buChar char="▶"/>', 'marL="114300" indent="-114300" latinLnBrk="0"'),
          ],
          ['right aligned', bullet('<a:buNone/>', 'algn="r" latinLnBrk="0"')],
          ['centered', bullet('<a:buNone/>', 'algn="ctr" latinLnBrk="0"')],
          ['justified', bullet('<a:buNone/>', 'algn="just" latinLnBrk="0"')],
          ['distributed', bullet('<a:buNone/>', 'algn="dist" latinLnBrk="0"')],
        ] as Array<[string, Pick<ParityPara, 'ppr' | 'inner'>]>
      ).flatMap(([name, p]) =>
        sweep(name, [180, 240], () => ({
          body: 'wrap="square"',
          h: 120,
          paras: LONG.slice(0, 2).map((t) => ({ ...p, runs: [{ t, sz: 13, ...KO }] })),
        })),
      ),
    },
    {
      boxes: (
        [
          ['default tabs', ''],
          ['own tab', '<a:tabLst><a:tab pos="1143000" algn="l"/></a:tabLst>'],
          ['right tab', '<a:tabLst><a:tab pos="1905000" algn="r"/></a:tabLst>'],
        ] as Array<[string, string]>
      ).map(([name, tabs]) => ({
        name,
        w: 260,
        body: 'wrap="square"',
        paras: ['이름\t하람\t3학년', '좋아하는 것\t책\t그림'].map((t) => ({
          ppr: 'latinLnBrk="0"',
          inner: tabs,
          runs: [{ t, sz: 14, ...KO }],
        })),
      })),
    },
  ],
}

const lineSpacing: ParityDeck = {
  id: 'line-spacing',
  slides: [
    {
      boxes: (
        [
          ['100%', '<a:lnSpc><a:spcPct val="100000"/></a:lnSpc>'],
          ['150%', '<a:lnSpc><a:spcPct val="150000"/></a:lnSpc>'],
          ['90%', '<a:lnSpc><a:spcPct val="90000"/></a:lnSpc>'],
          ['exactly 30pt', '<a:lnSpc><a:spcPts val="3000"/></a:lnSpc>'],
          ['before 12pt', '<a:spcBef><a:spcPts val="1200"/></a:spcBef>'],
          ['after 50%', '<a:spcAft><a:spcPct val="50000"/></a:spcAft>'],
          [
            '120% before 6pt after 6pt',
            '<a:lnSpc><a:spcPct val="120000"/></a:lnSpc><a:spcBef><a:spcPts val="600"/></a:spcBef><a:spcAft><a:spcPts val="600"/></a:spcAft>',
          ],
          ['none', ''],
        ] as Array<[string, string]>
      ).map(([name, inner]) => ({
        name,
        w: 260,
        h: 200,
        body: 'wrap="square"',
        paras: LONG.slice(0, 2).map((t) => ({
          ppr: 'latinLnBrk="0"',
          inner,
          runs: [{ t, sz: 16, ...KO }],
        })),
      })),
    },
    {
      boxes: [
        {
          name: 'mixed sizes in a line',
          w: 260,
          h: 200,
          body: 'wrap="square"',
          paras: [
            {
              ppr: 'latinLnBrk="0"',
              runs: [
                { t: '작은 글 ', sz: 12, ...KO },
                { t: '큰 글', sz: 28, ...KO },
                { t: ' 다시 작은 글이 이어져서 다음 줄로 넘어간다', sz: 12, ...KO },
              ],
            },
            { ppr: 'latinLnBrk="0"', runs: [{ t: '둘째 문단', sz: 12, ...KO }] },
          ],
        },
        {
          name: 'soft break and empty line',
          w: 260,
          h: 200,
          body: 'wrap="square"',
          paras: [
            {
              runs: [
                { t: '첫 줄', sz: 16, ...KO },
                { t: '\n', lang: 'ko-KR' },
                { t: '둘째 줄', sz: 16, ...KO },
              ],
            },
            { runs: [] },
            { runs: [{ t: '빈 문단 뒤', sz: 16, ...KO }] },
          ],
        },
        ...(['t', 'ctr', 'b'] as const).map((anchor) => ({
          name: `anchor ${anchor}`,
          w: 260,
          h: 120,
          body: `wrap="square" anchor="${anchor}"`,
          paras: body(LONG.slice(0, 1), 16),
        })),
      ],
    },
  ],
}

const cell = (t: string, sz = 13): ParityPara[] => [
  { ppr: 'latinLnBrk="0"', runs: [{ t, sz, ...KO }] },
]
const tables: ParityDeck = {
  id: 'tables',
  slides: [
    {
      tables: [
        {
          name: 'growing rows',
          cols: [70, 130, 100],
          rows: [24, 24, 24],
          cells: [
            [cell('차시'), cell('활동'), cell('준비물')],
            [
              cell('1'),
              cell('모둠이 고른 책을 돌아가며 소리 내어 읽고 궁금한 낱말에 표시한다'),
              cell('책, 연필'),
            ],
            [cell('2'), cell('표시한 낱말의 뜻을 짐작해 적는다'), cell('붙임쪽지, 색연필, 풀')],
          ],
        },
        {
          name: 'tall rows',
          cols: [120, 160],
          rows: [60, 40],
          cells: [
            [cell('넉넉한 줄', 18), cell('높이가 남는 줄은 그대로 둔다', 14)],
            [cell('둘째', 18), cell('글이 많아 줄이 늘어나야 하는 칸의 내용', 20)],
          ],
        },
      ],
    },
  ],
}

const characterFormat: ParityDeck = {
  id: 'character-format',
  slides: (
    [
      ['tight', 'spc="-50"'],
      ['loose', 'spc="150"'],
      ['superscript', 'baseline="30000"'],
      ['subscript', 'baseline="-25000"'],
      ['all caps', 'cap="all"'],
      ['kerning on', 'kern="1200"'],
      ['kerning off', 'kern="0"'],
    ] as Array<[string, string]>
  ).map(([name, attrs]) => ({
    boxes: [
      ...sweep(`${name}, korean`, range(120, 270, 30), () => ({
        body: FLUSH,
        paras: [
          {
            ppr: 'latinLnBrk="0"',
            runs: [{ t: '생각을 나누며 깊이 있는 이해로 나아간다', sz: 16, attrs, ...KO }],
          },
        ],
      })),
      ...sweep(`${name}, english`, range(120, 270, 30), () => ({
        body: FLUSH,
        paras: [
          {
            ppr: 'latinLnBrk="0"',
            runs: [{ t: 'Taking a Wide View of AVATAR To-do lists', sz: 16, lang: 'en-US', attrs }],
          },
        ],
      })),
    ],
  })),
}

const mixedText: ParityDeck = {
  id: 'mixed-text',
  slides: (
    [
      [
        'english terms',
        'PBL(Problem Based Learning) 수업은 2026학년도 1학기부터 AI 도구와 함께 운영한다',
      ],
      [
        'codes and units',
        '성취기준 [10공국1-03-01]의 이수 단위는 4학점, 주당 50분×4회(총 68시간)이다',
      ],
      [
        'quotes and stops',
        '“왜 그럴까?”라는 물음에서 시작해… 스스로 답을 찾는다! 그리고, 다시 묻는다.',
      ],
      ['list in a line', '①읽기 ②쓰기 ③말하기·듣기 ④문법 ⑤문학 ⑥매체를 고루 다룬다'],
    ] as Array<[string, string]>
  ).map(([name, t]) => ({
    boxes: [
      ...sweep(name, range(110, 320, 21), () => ({
        body: FLUSH,
        paras: [{ ppr: 'latinLnBrk="0"', runs: [{ t, sz: 14, ...KO }] }],
      })),
      ...sweep(`${name}, two fonts`, range(110, 320, 42), () => ({
        body: FLUSH,
        paras: [{ ppr: 'latinLnBrk="0"', runs: [{ t, sz: 14, latin: MONO, ea: SANS, ...KO }] }],
      })),
    ],
  })),
}

const columnsAndVertical: ParityDeck = {
  id: 'columns-and-vertical',
  slides: [
    {
      boxes: [
        ...(['2', '3'] as const).map((n) => ({
          name: `${n} columns`,
          w: 420,
          h: 110,
          body: `wrap="square" numCol="${n}" spcCol="180000"`,
          paras: body(LONG, 13),
        })),
        ...(['vert', 'vert270', 'eaVert'] as const).map((v) => ({
          name: `text direction ${v}`,
          w: 120,
          h: 200,
          body: `wrap="square" vert="${v}"`,
          paras: body(LONG.slice(0, 1), 14),
        })),
        {
          name: 'no wrap',
          w: 100,
          body: 'wrap="none"',
          paras: body(LONG.slice(0, 1), 14),
        },
        {
          name: 'wide insets',
          w: 260,
          h: 120,
          body: 'wrap="square" lIns="360000" tIns="180000" rIns="360000" bIns="0"',
          paras: body(LONG.slice(0, 1), 14),
        },
      ],
    },
  ],
}

/** How the room left on a justified line is shared out between spaces and letters */
const justifiedLetters: ParityDeck = {
  id: 'justified-letters',
  slides: (['just', 'justLow', 'dist'] as const).map((algn) => ({
    boxes: (
      [
        ['korean', one({ t: LONG[1]!, sz: 16, ...KO })],
        [
          'english',
          one({ t: 'Extraordinarily complicated questions of the day', sz: 16, lang: 'en-US' }),
        ],
        [
          'english, korean tag',
          one({ t: 'Taking a wide view of the whole question', sz: 16, ...KO }),
        ],
        ['korean, english tag', one({ t: LONG[1]!, sz: 16, lang: 'en-US', alt: 'ko-KR' })],
        [
          'english, then korean',
          one({ t: 'Taking a view ', sz: 16, lang: 'en-US' }, { t: LONG[1]!, sz: 16, ...KO }),
        ],
        [
          'two sizes',
          one({ t: '모둠에서 서로의 ', sz: 24, ...KO }, { t: LONG[2]!, sz: 12, ...KO }),
        ],
        ['after a tab', one({ t: '모둠\t서로의 생각을 견주고 비슷한 것끼리', sz: 16, ...KO })],
        [
          'before breaks',
          one(
            ...['모둠 이야기', 'Taking a view', 'view'].flatMap((t) => [
              { t, sz: 16, ...(/[a-z]/.test(t) ? { lang: 'en-US' } : KO) },
              { t: '\n', lang: 'ko-KR' },
            ]),
            { t: '나눈다', sz: 16, ...KO },
          ),
        ],
      ] as Array<[string, ParityPara[]]>
    ).flatMap(([name, paras]) =>
      sweep(`${algn}, ${name}`, [170, 205, 240], () => ({
        body: FLUSH,
        letters: true as const,
        paras: paras.map((p) => ({ ...p, ppr: `algn="${algn}" latinLnBrk="0"` })),
      })),
    ),
  })),
}

/**
 * How far down its column every letter of vertical text starts. Pretendard is no use here:
 * PowerPoint for Windows lays East Asian letters with CFF outlines down.
 */
const verticalLetters: ParityDeck = {
  id: 'vertical-letters',
  slides: [DODUM, ROUND].map((face) => ({
    boxes: (
      [
        ['plain', LONG[1]!],
        ['bullet', LONG[1]!, 'marL="342900" indent="-342900"', '<a:buChar char="•"/>'],
        [
          'number',
          LONG[1]!,
          'marL="457200" indent="-457200"',
          '<a:buAutoNum type="arabicPeriod"/>',
        ],
        ['first line in', LONG[1]!, 'marL="342900" indent="171450"'],
        ['margins', LONG[1]!, 'marL="342900" marR="342900"'],
        ['centered', LONG[1]!, 'algn="ctr"'],
        ['right', LONG[1]!, 'algn="r"'],
        ['justified', LONG[1]!, 'algn="just"'],
        ['distributed', LONG[1]!, 'algn="dist"'],
        ['at 150%', LONG[1]!, '', '<a:lnSpc><a:spcPct val="150000"/></a:lnSpc>'],
        ['tabs', '가\t나\t다'],
        ['long word', '모둠에서서로의생각을견주고비슷한것끼리묶어이름을붙인다'],
        ['brackets', face === DODUM ? '「가」（나）〈다〉、라。마：바～' : '（나）（다） 마～바'],
        ['signs', '①가 ②나 ■다 →라 ×사'],
        ['quotes', '“왜 그럴까?” ‘가’'],
        ['words between', '2026년 (한)글 PowerPoint와 b!'],
        ['stacked', '모둠에서 서로의 생각을 견주고', '', '', 'wordArtVert'],
        ['turned whole', LONG[1]!, '', '', 'vert'],
      ] as Array<[string, string, string?, string?, string?]>
    ).map(([name, t, ppr, inner, vert]) => ({
      name: `${face}, ${name}`,
      w: 240,
      h: 200,
      body: `${FLUSH} vert="${vert ?? 'eaVert'}"`,
      letters: true as const,
      paras: [
        {
          ppr: `${ppr ? `${ppr} ` : ''}latinLnBrk="0"`,
          ...(inner ? { inner } : {}),
          runs: [{ t, sz: 16, latin: face, ea: face, ...KO }],
        },
      ],
    })),
  })),
}

/** Which stop a tab goes to, what stands at it, and which line it is on when its word wraps */
const tabStops: ParityDeck = {
  id: 'tab-stops',
  slides: [
    {
      boxes: (
        [
          ['left', 300, '100 l', '가나\t다라 마바'],
          ['right', 300, '150 r', '가나\t다라 마바'],
          ['center', 300, '150 ctr', '가나\t다라 마바'],
          ['decimal', 300, '150 dec', '가나\t1,123.45원'],
          ['decimal without a point', 300, '150 dec', '가나\t123원'],
          ['decimal without a number', 300, '150 dec', '가나\t다라 마바'],
          ['right, no room', 300, '100 r', '가나다라\t마바사아자차카'],
          ['right, past the box', 200, '250 r', '가나\t다라'],
          ['two right', 300, '120 r 240 r', '가\t나다\t라마바'],
          ['right, then the grid', 300, '100 r', '가\t나다\t라마바'],
          ['right, wraps', 200, '190 r', '가나\t다라 마바 사아 자차 카타 파하'],
          ['left, wraps', 200, '100 l', '가나\t다라 마바 사아 자차 카타 파하'],
          ['left, word too long', 150, '100 l', '가나\t다라마바사'],
          ['grid, word too long', 150, '', '가나 다라 마바\t사아자차'],
          ['tabs only', 300, '50 l 100 l', '\t\t가나'],
          ['stop behind', 300, '20 l 100 l', '가나다\t라'],
          ['hanging', 300, '', '가\t나다라\t마', 'marL="381000" indent="-381000"'],
          ['hanging, right', 300, '250 r', '가\t나다라\t3', 'marL="381000" indent="-381000"'],
          ['centered line', 300, '100 l', '가나\t다라', 'algn="ctr"'],
          ['own grid', 300, '', '가\t나\t다', 'defTabSz="381000"'],
        ] as Array<[string, number, string, string, string?]>
      ).map(([name, w, stops, t, ppr]) => ({
        name,
        w,
        body: FLUSH,
        letters: true as const,
        paras: [
          {
            ppr: `${ppr ? `${ppr} ` : ''}latinLnBrk="0"`,
            inner: stops
              ? `<a:tabLst>${stops.replace(/(\d+) (\w+) ?/g, (_, pt, algn) => `<a:tab pos="${emu(Number(pt))}" algn="${algn}"/>`)}</a:tabLst>`
              : '',
            runs: [{ t, sz: 16, ...KO }],
          },
        ],
      })),
    },
  ],
}

/** Which font a bullet is drawn with: without an indent the text starts where the bullet ends */
const bulletFonts: ParityDeck = {
  id: 'bullet-fonts',
  slides: (
    [
      ['no font', ''],
      ['sans', `<a:buFont typeface="${SANS}"/>`],
      ['mono', `<a:buFont typeface="${MONO}"/>`],
    ] as Array<[string, string]>
  ).map(([font, buFont]) => ({
    boxes: (['한글', 'Latin'] as const).flatMap((t) =>
      // the monospaced font has none of the last four: what stands in is up to the PC
      ['•', '-', '–', '·', '1.', ...(font === 'mono' ? [] : ['■', '●', '○', '▶'])].map(
        (bullet) => ({
          name: `${font} | ${bullet} ${t}`,
          w: 150,
          body: FLUSH,
          letters: true as const,
          paras: [
            {
              ppr: 'marL="0" indent="0" latinLnBrk="0"',
              inner:
                buFont +
                (bullet === '1.'
                  ? '<a:buAutoNum type="arabicPeriod"/>'
                  : `<a:buChar char="${bullet}"/>`),
              runs: [{ t, sz: 24, latin: MONO, ea: SANS, ...KO }],
            },
          ],
        }),
      ),
    ),
  })),
}

/** Letters that are not as wide as the font says: bold made of a face that has none, and the space
 *  some faces have between Hangul syllables; and text held off the right side by its list style */
const ownWidths: ParityDeck = {
  id: 'own-widths',
  slides: [
    {
      boxes: [DODUM, ROUND].flatMap((face) =>
        sweep(`bold ${face}`, range(130, 290, 32), () => ({
          body: FLUSH,
          letters: true as const,
          paras: [
            {
              ppr: 'latinLnBrk="0"',
              runs: [
                {
                  t: '깊이 있는 이해 (AVATAR) 2026',
                  sz: 20,
                  b: true,
                  latin: face,
                  ea: face,
                  ...KO,
                },
              ],
            },
          ],
        })),
      ),
    },
    {
      boxes: [
        ...sweep('spaces between Hangul', range(130, 290, 32), () => ({
          body: FLUSH,
          letters: true as const,
          paras: [
            {
              ppr: 'latinLnBrk="0"',
              runs: [
                {
                  t: '생각을 나누며, 깊이 있는 이해로 AI 2026 가  나',
                  sz: 18,
                  latin: SERIF,
                  ea: SERIF,
                  ...KO,
                },
              ],
            },
          ],
        })),
        ...(
          [
            ['one format', {}],
            ['underlined', { attrs: 'u="sng"' }],
            ['another size', { sz: 20 }],
            ['another face for Latin', { latin: MONO }],
          ] as Array<[string, Partial<ParityRun>]>
        ).map(([name, over]) => {
          const run = { sz: 18, latin: SERIF, ea: SERIF, ...KO }
          return {
            name: `spaces between runs, ${name}`,
            w: 300,
            body: FLUSH,
            letters: true as const,
            paras: [
              {
                ppr: 'latinLnBrk="0"',
                runs: [
                  { ...run, t: '생각을 ' },
                  { ...run, ...over, t: '나누며 깊이' },
                  { ...run, t: ' 있는' },
                ],
              },
            ],
          }
        }),
      ],
    },
    {
      boxes: (['ctr', 'r'] as const).flatMap((algn) =>
        (['none', 'square'] as const).map((wrap) => ({
          name: `spaces at the end, ${algn}, wrap ${wrap}`,
          w: 240,
          body: `wrap="${wrap}" lIns="0" tIns="0" rIns="0" bIns="0"`,
          letters: true as const,
          paras: [{ ppr: `algn="${algn}"`, runs: [{ t: '깊이 있는 이해      ', sz: 18, ...KO }] }],
        })),
      ),
    },
    {
      boxes: sweep('right indent of the list style', range(150, 300, 30), () => ({
        body: FLUSH,
        list: '<a:lvl1pPr marL="127000" marR="381000"/>',
        paras: [{ ppr: 'latinLnBrk="0"', runs: [{ t: SENTENCE, sz: 14, ...KO }] }],
      })),
    },
  ],
}

const refitText = (sz: number, inner?: string, lines = LONG): ParityPara[] =>
  body(lines, sz).map((p) => ({ ...p, ...(inner ? { inner } : {}) }))
const BLANK: ParityPara = { runs: [] }
const SHRINK: Array<[string, Omit<ParityBox, 'name' | 'w' | 'h'>]> = [
  ['18pt', { paras: refitText(18) }],
  ['24, 18, 14 and 12pt', { paras: LONG.flatMap((t, i) => body([t], [24, 18, 14, 12][i])) }],
  [
    'lines 150%, before 6pt',
    {
      paras: refitText(
        18,
        '<a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:spcBef><a:spcPts val="600"/></a:spcBef>',
      ),
    },
  ],
  [
    'lines 26pt, before 50%',
    {
      paras: refitText(
        18,
        '<a:lnSpc><a:spcPts val="2600"/></a:lnSpc><a:spcBef><a:spcPct val="50000"/></a:spcBef>',
      ),
    },
  ],
  ['lines 90%', { paras: refitText(16, '<a:lnSpc><a:spcPct val="90000"/></a:lnSpc>') }],
  ['10.5pt', { paras: refitText(10.5, undefined, [...LONG, ...LONG]) }],
  [
    'blank lines at the end',
    { paras: [...refitText(18, undefined, LONG.slice(0, 2)), BLANK, BLANK] },
  ],
  ['blank line at the start', { paras: [BLANK, ...refitText(18, undefined, LONG.slice(0, 2))] }],
  // a ratio is not kept: text grows back when there is room
  [
    'stored ratio',
    { paras: refitText(14), fit: '<a:normAutofit fontScale="40000" lnSpcReduction="20000"/>' },
  ],
  ['title', { paras: refitText(24, undefined, LONG.slice(0, 2)), ph: 'type="title"', xfrm: '' }],
  ['subtitle', { paras: refitText(20), ph: 'type="subTitle" idx="7"', xfrm: '' }],
  ['vert', { paras: refitText(14), body: 'wrap="square" vert="vert"' }],
  ['roundRect', { paras: refitText(14), geom: 'roundRect' }],
  ['ellipse', { paras: refitText(14, undefined, LONG.slice(0, 2)), geom: 'ellipse' }],
]
const GROW: Array<[string, Omit<ParityBox, 'name'>]> = [
  ...(['t', 'ctr', 'b'] as const).flatMap((anchor) =>
    ['', 'rot="1800000"', 'rot="5400000"', 'flipV="1"'].map(
      (xfrm): [string, Omit<ParityBox, 'name'>] => [
        `anchor ${anchor}${xfrm ? `, ${xfrm.replace(/"/g, '')}` : ''}`,
        { w: 200, h: 60, xfrm, body: `wrap="square" anchor="${anchor}"`, paras: refitText(16) },
      ],
    ),
  ),
  ...(['l', 'ctr', 'r', 'just'] as const).map((algn): [string, Omit<ParityBox, 'name'>] => [
    `no wrap, ${algn}`,
    {
      w: 200,
      h: 60,
      body: 'wrap="none"',
      paras: LONG.slice(0, 2).map((t) => ({
        ppr: `algn="${algn}" latinLnBrk="0"`,
        runs: [{ t, sz: 16, ...KO }],
      })),
    },
  ]),
  ...(['vert', 'vert270'] as const).flatMap((vert) =>
    (['t', 'ctr', 'b'] as const).map((anchor): [string, Omit<ParityBox, 'name'>] => [
      `${vert}, anchor ${anchor}`,
      {
        w: 60,
        h: 200,
        body: `wrap="square" vert="${vert}" anchor="${anchor}"`,
        paras: refitText(16),
      },
    ]),
  ),
  [
    'lines 150%',
    { w: 200, h: 60, paras: refitText(16, '<a:lnSpc><a:spcPct val="150000"/></a:lnSpc>') },
  ],
  [
    'columns',
    { w: 300, h: 60, body: 'wrap="square" numCol="2" spcCol="180000"', paras: refitText(14) },
  ],
  ['blank lines at the end', { w: 200, h: 60, paras: [...refitText(16), BLANK] }],
  ['taller than its text', { w: 300, h: 300, paras: refitText(16) }],
]

/** Boxes PowerPoint fits anew when they are edited; it is measured with an edit that changes nothing. */
export const REFITS: ParityDeck = {
  id: 'refits',
  slides: [
    ...SHRINK.flatMap(([name, box]) =>
      range(40, 200, 20).map((h) => ({
        boxes: [
          {
            fit: '<a:normAutofit/>',
            ...box,
            name: `shrink | ${name} | ${h}`,
            ...(name === 'vert' ? { w: h, h: 300 } : { w: 300, h }),
          },
        ],
      })),
    ),
    ...GROW.map(([name, box]) => ({
      boxes: [{ ...box, name: `grow | ${name}`, fit: '<a:spAutoFit/>' }],
    })),
  ],
}

export const DECKS: ParityDeck[] = [
  languageMarks,
  runBoundaries,
  englishWords,
  punctuationFonts,
  lineEndMarks,
  shapeTextArea,
  inheritedShrink,
  inheritedBody,
  storedShrink,
  shrunkSpacing,
  bulletsAndIndents,
  bulletFonts,
  tabStops,
  justifiedLetters,
  lineSpacing,
  tables,
  characterFormat,
  mixedText,
  columnsAndVertical,
  verticalLetters,
  ownWidths,
]

/** Font files each family resolves to (repo-relative); all ship with the app. */
export const FONT_FILES: Record<string, { regular: string; bold: string }> = {
  [SANS]: {
    regular: 'packages/ui/template-fonts/Pretendard-Regular.otf',
    bold: 'packages/ui/template-fonts/Pretendard-Bold.otf',
  },
  [MONO]: {
    regular: 'packages/ui/template-fonts/IBMPlexMono-Regular.ttf',
    bold: 'packages/ui/template-fonts/IBMPlexMono-Bold.ttf',
  },
  [DODUM]: {
    regular: 'packages/ui/template-fonts/GowunDodum-Regular.ttf',
    bold: 'packages/ui/template-fonts/GowunDodum-Regular.ttf',
  },
  [ROUND]: {
    regular: 'packages/ui/template-fonts/DoHyeon-Regular.ttf',
    bold: 'packages/ui/template-fonts/DoHyeon-Regular.ttf',
  },
  [SERIF]: {
    regular: 'packages/ui/template-fonts/NotoSerifKR-Regular.otf',
    bold: 'packages/ui/template-fonts/NotoSerifKR-Bold.otf',
  },
}
