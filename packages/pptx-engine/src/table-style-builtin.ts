/**
 * PowerPoint's own table styles, as it writes them into ppt/tableStyles.xml once a table has one.
 * A deck names a style by its id only; the text of the definition is PowerPoint's to know. These
 * are what PowerPoint for Windows wrote for all 74 of its gallery: eleven families, each with the
 * text colour or an accent of the theme in it, from which the 74 come out letter for letter.
 */

export type TableStyleFamily =
  | 'themed1'
  | 'themed2'
  | 'light1'
  | 'light2'
  | 'light3'
  | 'medium1'
  | 'medium2'
  | 'medium3'
  | 'medium4'
  | 'dark1'
  | 'dark2'

/** A theme colour, with what is done to it: `lt1`, `@ tint 20000`. `@` is the colour of the style. */
type Ink = string
/** `none`; width and colour, `12700 lt1`, with `dbl` behind it for a double line; or the theme's nth line, `#1 @` */
type Rule = string

interface Part {
  bold?: true
  text?: Ink
  /** What the font reference says about black, or `bare` for nothing */
  font?: 'name' | 'bare'
  left?: Rule
  right?: Rule
  top?: Rule
  bottom?: Rule
  insideH?: Rule
  insideV?: Rule
  fill?: Ink | 'none'
  /** A fill of the theme instead */
  fillRef?: [number, Ink]
}

const PARTS = [
  'wholeTbl',
  'band1H',
  'band2H',
  'band1V',
  'band2V',
  'lastCol',
  'firstCol',
  'lastRow',
  'seCell',
  'swCell',
  'firstRow',
  'neCell',
  'nwCell',
] as const

type Definition = Partial<Record<(typeof PARTS)[number], Part>> & {
  /** The theme's fill and effect under the whole table */
  back?: { fill: number; effect: number }
}

const frame = (rule: Rule) => ({ left: rule, right: rule, top: rule, bottom: rule })
const inside = (rule: Rule) => ({ insideH: rule, insideV: rule })
const bold = { bold: true } as const
const columns = { lastCol: bold, firstCol: bold }

/** `accented`: the style has an accent of the theme in it, not the text colour */
function definition(family: TableStyleFamily, accented: boolean): Definition {
  const tx = accented ? '@' : 'tx1'
  const banded = (fill: Ink) => ({ band1H: { fill }, band1V: { fill } })
  switch (family) {
    case 'themed1': {
      if (!accented)
        return { wholeTbl: { text: 'tx1', ...frame('none'), ...inside('none'), fill: 'none' } }
      const edge = '#1 @'
      return {
        back: { fill: 2, effect: 1 },
        wholeTbl: { text: 'dk1', ...frame(edge), ...inside(edge), fill: 'none' },
        band1H: { fill: '@ alpha 40000' },
        band2H: {},
        band1V: { top: edge, bottom: edge, fill: '@ alpha 40000' },
        band2V: {},
        lastCol: { ...bold, ...frame(edge), left: '#2 @', insideH: edge, insideV: 'none' },
        firstCol: { ...bold, ...frame(edge), right: '#2 @', insideH: edge, insideV: 'none' },
        lastRow: {
          ...bold,
          ...frame(edge),
          top: '#2 @',
          bottom: '#2 @',
          ...inside('none'),
          fill: 'none',
        },
        firstRow: {
          ...bold,
          text: 'lt1',
          ...frame(edge),
          bottom: '#2 lt1',
          ...inside('none'),
          fill: '@',
        },
      }
    }
    case 'themed2':
      if (!accented)
        return {
          wholeTbl: {
            text: 'tx1',
            ...frame('12700 tx1'),
            ...inside('12700 tx1'),
            fill: 'none',
          },
        }
      return {
        back: { fill: 3, effect: 3 },
        wholeTbl: { text: 'lt1', ...frame('#1 @ tint 50000'), ...inside('none'), fill: 'none' },
        ...banded('lt1 alpha 20000'),
        lastCol: { ...bold, left: '#2 lt1' },
        firstCol: { ...bold, right: '#2 lt1' },
        lastRow: { ...bold, top: '#2 lt1', fill: 'none' },
        seCell: { left: 'none', top: 'none' },
        swCell: { right: 'none', top: 'none' },
        firstRow: { ...bold, bottom: '#3 lt1', fill: 'none' },
        neCell: { bottom: 'none' },
      }
    case 'light1':
      return {
        wholeTbl: {
          text: 'tx1',
          ...frame('none'),
          top: `12700 ${tx}`,
          bottom: `12700 ${tx}`,
          ...inside('none'),
          fill: 'none',
        },
        ...banded(`${tx} alpha 20000`),
        band2H: {},
        ...columns,
        lastRow: { ...bold, top: `12700 ${tx}`, fill: 'none' },
        firstRow: { ...bold, bottom: `12700 ${tx}`, fill: 'none' },
      }
    case 'light2': {
      const edge = `#1 ${tx}`
      return {
        wholeTbl: { text: 'tx1', ...frame(edge), ...inside('none'), fill: 'none' },
        band1H: { top: edge, bottom: edge },
        band1V: { left: edge, right: edge },
        band2V: { left: edge, right: edge },
        ...columns,
        lastRow: { ...bold, top: `50800 ${tx} dbl` },
        firstRow: { ...bold, text: 'bg1', fillRef: [1, tx] },
      }
    }
    case 'light3':
      return {
        wholeTbl: {
          text: 'tx1',
          ...frame(`12700 ${tx}`),
          ...inside(`12700 ${tx}`),
          fill: 'none',
        },
        ...banded(`${tx} alpha 20000`),
        ...columns,
        lastRow: { ...bold, top: `50800 ${tx} dbl`, fill: 'none' },
        firstRow: { ...bold, bottom: `25400 ${tx}`, fill: 'none' },
      }
  }
  const dk = accented ? '@' : 'dk1'
  switch (family) {
    case 'medium1':
      return {
        wholeTbl: {
          text: 'dk1',
          ...frame(`12700 ${dk}`),
          insideH: `12700 ${dk}`,
          insideV: 'none',
          fill: 'lt1',
        },
        ...banded(`${dk} tint 20000`),
        ...columns,
        lastRow: { ...bold, top: `50800 ${dk} dbl`, fill: 'lt1' },
        firstRow: { ...bold, text: 'lt1', fill: dk },
      }
    case 'medium2': {
      const head = { ...bold, text: 'lt1', font: 'name', fill: dk } as const
      return {
        wholeTbl: {
          text: 'dk1',
          font: 'name',
          ...frame('12700 lt1'),
          ...inside('12700 lt1'),
          fill: `${dk} tint 20000`,
        },
        ...banded(`${dk} tint 40000`),
        band2H: {},
        band2V: {},
        lastCol: head,
        firstCol: head,
        lastRow: { ...head, top: '38100 lt1' },
        firstRow: { ...head, bottom: '38100 lt1' },
      }
    }
    case 'medium3': {
      const head = { ...bold, text: 'lt1', fill: dk } as const
      const corner = { ...bold, text: 'dk1' } as const
      return {
        wholeTbl: {
          text: 'dk1',
          ...(accented ? {} : { font: 'bare' as const }),
          ...frame('none'),
          top: '25400 dk1',
          bottom: '25400 dk1',
          ...inside('none'),
          fill: 'lt1',
        },
        ...banded('dk1 tint 20000'),
        lastCol: head,
        firstCol: head,
        lastRow: { ...bold, top: '50800 dk1 dbl', fill: 'lt1' },
        seCell: corner,
        swCell: corner,
        firstRow: { ...head, bottom: '25400 dk1' },
      }
    }
    case 'medium4':
      return {
        wholeTbl: {
          text: 'dk1',
          ...frame(`12700 ${dk}`),
          ...inside(`12700 ${dk}`),
          fill: `${dk} tint 20000`,
        },
        ...banded(`${dk} tint 40000`),
        ...columns,
        lastRow: { ...bold, top: `25400 ${dk}`, fill: `${dk} tint 20000` },
        firstRow: { ...bold, fill: `${dk} tint 20000` },
      }
    case 'dark1': {
      const [body, band, side, foot] = accented
        ? ['@', '@ shade 60000', '@ shade 60000', '@ shade 40000']
        : ['dk1 tint 20000', 'dk1 tint 40000', 'dk1 tint 60000', 'dk1 tint 60000']
      return {
        wholeTbl: { text: 'lt1', ...frame('none'), ...inside('none'), fill: body },
        ...banded(band!),
        lastCol: { ...bold, left: '25400 lt1', fill: side },
        firstCol: { ...bold, right: '25400 lt1', fill: side },
        lastRow: { ...bold, top: '25400 lt1', fill: foot },
        seCell: { left: 'none' },
        swCell: { right: 'none' },
        firstRow: { ...bold, bottom: '25400 lt1', fill: 'dk1' },
        neCell: { left: 'none' },
        nwCell: { right: 'none' },
      }
    }
    case 'dark2':
      return {
        wholeTbl: {
          text: 'dk1',
          ...frame('none'),
          ...inside('none'),
          fill: `${dk} tint 20000`,
        },
        ...banded(`${dk} tint 40000`),
        ...columns,
        lastRow: { ...bold, top: '50800 dk1 dbl', fill: `${dk} tint 20000` },
        // the heading has the accent after the one of the style
        firstRow: { ...bold, text: 'lt1', fill: accented ? '@+' : 'dk1' },
      }
  }
}

function ink(value: Ink, accent: string): string {
  const [name, change, amount] = value.split(' ')
  const next = () => `accent${Number(accent.slice('accent'.length)) + 1}`
  const val = name === '@' ? accent : name === '@+' ? next() : name
  return change
    ? `<a:schemeClr val="${val}"><a:${change} val="${amount}"/></a:schemeClr>`
    : `<a:schemeClr val="${val}"/>`
}

const solid = (value: Ink, accent: string) => `<a:solidFill>${ink(value, accent)}</a:solidFill>`

function rule(value: Rule, accent: string): string {
  if (value === 'none') return '<a:ln><a:noFill/></a:ln>'
  const [size, ...rest] = value.split(' ')
  if (size!.startsWith('#'))
    return `<a:lnRef idx="${size!.slice(1)}">${ink(rest.join(' '), accent)}</a:lnRef>`
  const double = rest[rest.length - 1] === 'dbl'
  const colour = double ? rest.slice(0, -1) : rest
  return `<a:ln w="${size}" cmpd="${double ? 'dbl' : 'sng'}">${solid(colour.join(' '), accent)}</a:ln>`
}

const BLACK = { rgb: '<a:scrgbClr r="0" g="0" b="0"/>', name: '<a:prstClr val="black"/>' }

function partXml(tag: string, part: Part, accent: string): string {
  const { text } = part
  const font =
    part.font === 'bare'
      ? '<a:fontRef idx="minor"/>'
      : `<a:fontRef idx="minor">${BLACK[part.font ?? 'rgb']}</a:fontRef>`
  const words =
    part.bold || text
      ? `<a:tcTxStyle${part.bold ? ' b="on"' : ''}${text ? `>${font}${ink(text, accent)}</a:tcTxStyle>` : '/>'}`
      : ''
  const lines = (['left', 'right', 'top', 'bottom', 'insideH', 'insideV'] as const)
    .map((side) => (part[side] ? `<a:${side}>${rule(part[side], accent)}</a:${side}>` : ''))
    .join('')
  const fill = part.fillRef
    ? `<a:fillRef idx="${part.fillRef[0]}">${ink(part.fillRef[1], accent)}</a:fillRef>`
    : part.fill === 'none'
      ? '<a:fill><a:noFill/></a:fill>'
      : part.fill
        ? `<a:fill>${solid(part.fill, accent)}</a:fill>`
        : ''
  const borders = lines ? `<a:tcBdr>${lines}</a:tcBdr>` : '<a:tcBdr/>'
  return `<a:${tag}>${words}<a:tcStyle>${borders}${fill}</a:tcStyle></a:${tag}>`
}

/** The definition of a style of PowerPoint's gallery, as `<a:tblStyle>`. */
export function builtinTableStyleXml(
  id: string,
  name: string,
  family: TableStyleFamily,
  accent: string | undefined,
): string {
  const def = definition(family, accent !== undefined)
  const own = accent ?? ''
  const ref = (kind: string, idx: number) => `<a:${kind} idx="${idx}">${ink('@', own)}</a:${kind}>`
  const back = def.back
    ? `<a:tblBg>${ref('fillRef', def.back.fill)}${ref('effectRef', def.back.effect)}</a:tblBg>`
    : ''
  const parts = PARTS.map((tag) => (def[tag] ? partXml(tag, def[tag], own) : '')).join('')
  return `<a:tblStyle styleId="${id}" styleName="${name}">${back}${parts}</a:tblStyle>`
}
