/** Word, PowerPoint and Excel files made in memory: the parts given, and the package around them */
import { packZip, type PackedEntry } from './bundle-files'

const OFFICE = 'application/vnd.openxmlformats-officedocument'
const MICROSOFT = 'application/vnd.ms-office'

const CONTENT_TYPES: readonly [RegExp, string][] = [
  [/^word\/document\.xml$/, `${OFFICE}.wordprocessingml.document.main+xml`],
  [/^word\/glossary\/document\.xml$/, `${OFFICE}.wordprocessingml.document.glossary+xml`],
  [/^word\/(header|footer)\d*\.xml$/, `${OFFICE}.wordprocessingml.$1+xml`],
  [
    /^word\/(footnotes|endnotes|comments|settings|styles)\.xml$/,
    `${OFFICE}.wordprocessingml.$1+xml`,
  ],
  [/^ppt\/presentation\.xml$/, `${OFFICE}.presentationml.presentation.main+xml`],
  [
    /^ppt\/(slide|slideLayout|slideMaster|notesSlide|notesMaster|handoutMaster)s\/\w+\.xml$/,
    `${OFFICE}.presentationml.$1+xml`,
  ],
  [/^ppt\/comments\/comment\d+\.xml$/, `${OFFICE}.presentationml.comments+xml`],
  [/^ppt\/comments\/modern\w+\.xml$/, 'application/vnd.ms-powerpoint.comments+xml'],
  [/^xl\/workbook\.xml$/, `${OFFICE}.spreadsheetml.sheet.main+xml`],
  [/^xl\/worksheets\/\w+\.xml$/, `${OFFICE}.spreadsheetml.worksheet+xml`],
  [/^xl\/chartsheets\/\w+\.xml$/, `${OFFICE}.spreadsheetml.chartsheet+xml`],
  [/^xl\/(sharedStrings|styles|calcChain)\.xml$/, `${OFFICE}.spreadsheetml.$1+xml`],
  [/^xl\/comments\d*\.xml$/, `${OFFICE}.spreadsheetml.comments+xml`],
  [/^xl\/threadedComments\/\w+\.xml$/, 'application/vnd.ms-excel.threadedcomments+xml'],
  [/^xl\/tables\/\w+\.xml$/, `${OFFICE}.spreadsheetml.table+xml`],
  [/^\w+\/charts\/chart\d+\.xml$/, `${OFFICE}.drawingml.chart+xml`],
  [/^\w+\/charts\/chartEx\d+\.xml$/, `${MICROSOFT}.chartex+xml`],
  [/^\w+\/diagrams\/data\d+\.xml$/, `${OFFICE}.drawingml.diagramData+xml`],
  [/^\w+\/diagrams\/drawing\d+\.xml$/, `${MICROSOFT}.drawingml.diagramDrawing+xml`],
  [/^xl\/drawings\/drawing\d+\.xml$/, `${OFFICE}.drawing+xml`],
  [/^\w+\/drawings\/shapes\d+\.xml$/, `${OFFICE}.drawingml.chartshapes+xml`],
]

const RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
export const relationType = (type: string) => `${RELATIONS}/${type}`

/** a relation: id, the last word of its type, target; a target with `:` lies outside the file */
export type Rel = [id: string, type: string, target: string]

export function relsPart(rels: readonly Rel[]): string {
  const items = rels.map(([id, type, target]) => {
    const outside = /^[a-z]+:/i.test(target) ? ' TargetMode="External"' : ''
    return `<Relationship Id="${id}" Type="${relationType(type)}" Target="${target}"${outside}/>`
  })
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join('')}</Relationships>`
}

/** An office file of these parts, in this order; `rels` by the part that owns them */
export function officeFile(
  parts: Readonly<Record<string, string>>,
  rels: Readonly<Record<string, readonly Rel[]>> = {},
  more: readonly PackedEntry[] = [],
): Uint8Array {
  const names = Object.keys(parts)
  const overrides = names.flatMap((name) => {
    const found = CONTENT_TYPES.find(([pattern]) => pattern.test(name))
    if (!found) return []
    return [`<Override PartName="/${name}" ContentType="${name.replace(found[0], found[1])}"/>`]
  })
  const main = names.find((name) =>
    /^(word\/document|ppt\/presentation|xl\/workbook)\.xml$/.test(name),
  )!
  const entries: PackedEntry[] = [
    {
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${overrides.join('')}</Types>`,
    },
    { name: '_rels/.rels', data: relsPart([['rId1', 'officeDocument', main]]) },
    ...names.map((name) => ({ name, data: parts[name]! })),
    ...Object.entries(rels).map(([part, own]) => ({
      name: part.replace(/([^/]+)$/, '_rels/$1.rels'),
      data: relsPart(own),
    })),
    {
      name: 'media/picture.png',
      data: Uint8Array.from({ length: 400 }, (_, n) => (n * 31) % 256),
      streamed: true,
    },
    ...more,
  ]
  return packZip(entries)
}

export const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: RELATIONS,
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  c: 'http://schemas.openxmlformats.org/drawingml/2006/chart',
  cx: 'http://schemas.microsoft.com/office/drawing/2014/chartex',
  c15: 'http://schemas.microsoft.com/office/drawing/2012/chart',
  m: 'http://schemas.openxmlformats.org/officeDocument/2006/math',
  v: 'urn:schemas-microsoft-com:vml',
  mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
  wps: 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
  w15: 'http://schemas.microsoft.com/office/word/2012/wordml',
  dgm: 'http://schemas.openxmlformats.org/drawingml/2006/diagram',
  dsp: 'http://schemas.microsoft.com/office/drawing/2008/diagram',
  xdr: 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing',
  cdr: 'http://schemas.openxmlformats.org/drawingml/2006/chartDrawing',
  p188: 'http://schemas.microsoft.com/office/powerpoint/2018/8/main',
}
type Prefix = keyof typeof NS
export const xmlns = (...prefixes: Prefix[]) =>
  prefixes.map((prefix) => ` xmlns:${prefix}="${NS[prefix]}"`).join('')

/** a Word run, with bold when asked for */
export const run = (text: string, look = '') =>
  `<w:r>${look ? `<w:rPr><w:${look}/></w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`
export const para = (...inside: string[]) => `<w:p>${inside.join('')}</w:p>`
export const textPara = (text: string) => para(run(text))

/** a story part of Word: `document` with a body, `hdr`, `footnotes` and so on */
export function wordPart(root: string, inside: string): string {
  const body = root === 'document' ? `<w:body>${inside}<w:sectPr/></w:body>` : inside
  return `${XML}<w:${root}${xmlns('w', 'r', 'a', 'm', 'v', 'mc', 'wps', 'w15')} mc:Ignorable="w15">${body}</w:${root}>`
}

/** a drawing paragraph of runs */
export const drawn = (...texts: string[]) =>
  `<a:p>${texts.map((text) => `<a:r><a:rPr lang="ko-KR"/><a:t>${text}</a:t></a:r>`).join('')}</a:p>`

/** a diagram's outline and the shapes drawn from it; `drawingId` is the relation of the second */
export const diagramData = (drawingId: string, ...texts: string[]) =>
  `${XML}<dgm:dataModel${xmlns('dgm', 'a')}><dgm:ptLst>${texts
    .map(
      (text, n) =>
        `<dgm:pt modelId="${n}"><dgm:t><a:bodyPr/><a:lstStyle/>${drawn(text)}</dgm:t></dgm:pt>`,
    )
    .join(
      '',
    )}</dgm:ptLst><dgm:extLst><a:ext uri="urn:x"><dsp:dataModelExt${xmlns('dsp')} relId="${drawingId}"/></a:ext></dgm:extLst></dgm:dataModel>`
export const diagramDrawing = (...texts: string[]) =>
  `${XML}<dsp:drawing${xmlns('dsp', 'a')}><dsp:spTree>${texts
    .map((text) => `<dsp:sp><dsp:txBody><a:bodyPr/>${drawn(text)}</dsp:txBody></dsp:sp>`)
    .join('')}</dsp:spTree></dsp:drawing>`

/** a bar chart with a typed title, one series name, headings and numbers from cells */
export function chartPart(options: {
  title: string[]
  name: [formula: string, text: string]
  headings: [formula: string, ...texts: string[]]
  numbers: [formula: string, format: string, ...values: string[]]
}): string {
  const points = (values: string[]) =>
    `<c:ptCount val="${values.length}"/>${values
      .map((value, n) => `<c:pt idx="${n}"><c:v>${value}</c:v></c:pt>`)
      .join('')}`
  const { title, name, headings, numbers } = options
  return `${XML}<c:chartSpace${xmlns('c', 'a', 'r')}><c:date1904 val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/>${drawn(...title)}</c:rich></c:tx><c:overlay val="0"/></c:title><c:plotArea><c:barChart><c:ser><c:idx val="0"/><c:tx><c:strRef><c:f>${name[0]}</c:f><c:strCache>${points([name[1]])}</c:strCache></c:strRef></c:tx><c:cat><c:strRef><c:f>${headings[0]}</c:f><c:strCache>${points(headings.slice(1))}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>${numbers[0]}</c:f><c:numCache><c:formatCode>${numbers[1]}</c:formatCode>${points(numbers.slice(2))}</c:numCache></c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`
}
