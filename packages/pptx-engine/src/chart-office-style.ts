/**
 * What PowerPoint gives a chart it inserts (style 201 and its kin, read from the files its own
 * Insert > Chart writes): grey hairlines for the gridlines and the axes, no tick marks where it
 * has none, grey 12 pt text and a larger title. Without it a chart falls back to the look of
 * PowerPoint 2003: black gridlines and ticks all along the axes.
 */

const grey = (mod: number, off: number) =>
  `<a:schemeClr val="tx1"><a:lumMod val="${mod}000"/><a:lumOff val="${off}000"/></a:schemeClr>`
const hairline = (mod: number, off: number) =>
  `<a:ln w="9525" cap="flat" cmpd="sng" algn="ctr"><a:solidFill>${grey(mod, off)}</a:solidFill><a:round/></a:ln>`
const NO_LINE = '<a:ln><a:noFill/></a:ln>'
const EMPTY_BOX = `<c:spPr><a:noFill/>${NO_LINE}<a:effectLst/></c:spPr>`

/** Hundredths of a point */
const TITLE_SIZE = 1862
const LABEL_SIZE = 1197

export interface OfficeStyleChoice {
  /** The text: #RRGGBB in place of the grey, and its size */
  color?: string
  sizePt?: number
  /** Tick marks on the category axis; left out, as PowerPoint has them for the kind */
  catTicks?: boolean
}

const runProps = (size: number, text: OfficeStyleChoice, extra = '') => {
  const fill = text.color
    ? `<a:srgbClr val="${text.color.replace('#', '').slice(0, 6).toUpperCase()}"/>`
    : grey(65, 35)
  return (
    `<a:defRPr sz="${text.sizePt ? Math.round(text.sizePt * 100) : size}" b="0" i="0" u="none" strike="noStrike" kern="1200"${extra} baseline="0">` +
    `<a:solidFill>${fill}</a:solidFill>` +
    '<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr>'
  )
}
const labelText = (rot: string, text: OfficeStyleChoice) =>
  `<c:txPr><a:bodyPr rot="${rot}" spcFirstLastPara="1" vertOverflow="ellipsis" vert="horz" wrap="square" anchor="ctr" anchorCtr="1"/>` +
  `<a:lstStyle/><a:p><a:pPr>${runProps(LABEL_SIZE, text)}</a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`

/** Whether a chart part has this look, PowerPoint's own included, for a rebuild to give it again */
export const hasOfficeStyle = (xml: string): boolean =>
  // a pie without a title and a legend has no text to know it by, but its frame
  xml.includes('spcFirstLastPara="1" vertOverflow="ellipsis"') ||
  xml.includes(`</c:chart>${EMPTY_BOX}`)

type AxisLook = { line: 'none' | 15 | 25; ticks: 'none' | 'out' }

/** How PowerPoint draws the axes of a new chart, by the element its plot is written as */
function axisLook(plot: string, axis: 'cat' | 'val' | 'ser'): AxisLook {
  if (plot === 'scatterChart' || plot === 'bubbleChart') return { line: 25, ticks: 'none' }
  if (axis === 'val' || plot === 'bar3DChart') return { line: 'none', ticks: 'none' }
  const out = /^(?:area|line3D|stock|surface)/.test(plot)
  return { line: 15, ticks: out ? 'out' : 'none' }
}

/** The chart space with that look; `text` is what the caller chose for the text itself. */
export function withOfficeStyle(xml: string, text: OfficeStyleChoice = {}): string {
  const plot = /<c:(\w+Chart)>/.exec(xml)?.[1] ?? ''
  // columns and lines stand between the ticks, whatever shares the plot with them
  const edgeToEdge =
    /^(?:area|scatter|bubble|surface)/.test(plot) && !/<c:(?:bar|line)Chart>/.test(xml)
  const styled = xml
    .replace(
      /<c:majorGridlines\/>/g,
      `<c:majorGridlines><c:spPr>${hairline(15, 85)}<a:effectLst/></c:spPr></c:majorGridlines>`,
    )
    .replace(
      /<c:minorGridlines\/>/g,
      `<c:minorGridlines><c:spPr>${hairline(5, 95)}<a:effectLst/></c:spPr></c:minorGridlines>`,
    )
    .replace(
      /<c:(cat|val|ser)Ax>(.*?)<c:crossAx /gs,
      (_all, axis: 'cat' | 'val' | 'ser', body: string) => {
        const look = axisLook(plot, axis)
        // what was asked for of this axis stands
        const asked = /<c:majorTickMark val="(\w+)"\/>/.exec(body)?.[1]
        const ticks = asked ?? (axis === 'cat' && text.catTicks === false ? 'none' : look.ticks)
        const hidden = /<c:spPr><a:ln><a:noFill\/><\/a:ln><\/c:spPr>$/.test(body)
        const line = hidden || look.line === 'none' ? NO_LINE : hairline(look.line, 100 - look.line)
        const own = body
          .replace(/<c:majorTickMark val="\w+"\/>/, '')
          .replace(/<c:spPr><a:ln><a:noFill\/><\/a:ln><\/c:spPr>$/, '')
        return (
          `<c:${axis}Ax>${own}<c:majorTickMark val="${ticks}"/><c:minorTickMark val="none"/>` +
          `<c:tickLblPos val="nextTo"/><c:spPr><a:noFill/>${line}<a:effectLst/></c:spPr>` +
          `${labelText('-60000000', text)}<c:crossAx `
        )
      },
    )
    // a value axis says how it meets the categories: an area runs from edge to edge
    .replace(/<c:valAx>(.*?)<\/c:valAx>/gs, (all, body: string) =>
      body.includes('<c:crossBetween ')
        ? all
        : `<c:valAx>${body}${body.includes('<c:crosses ') ? '' : '<c:crosses val="autoZero"/>'}` +
          `<c:crossBetween val="${edgeToEdge ? 'midCat' : 'between'}"/></c:valAx>`,
    )
    .replace(
      /(<c:legend><c:legendPos val="\w+"\/><c:overlay val="0"\/>)(<\/c:legend>)/,
      (_all, head: string, tail: string) => head + EMPTY_BOX + labelText('0', text) + tail,
    )
    // an axis title is a label's size, the chart's own larger
    .replace(/<c:title>(.*?)<\/c:title>/gs, (_all, body: string, at: number) => {
      const own = at < xml.indexOf('<c:autoTitleDeleted ')
      const size = own ? TITLE_SIZE : LABEL_SIZE + 133
      const props = runProps(
        size,
        own ? { ...text, sizePt: undefined } : text,
        own ? ' spc="0"' : '',
      )
      return `<c:title>${body
        .replace(/<a:pPr>.*?<\/a:pPr>/s, '')
        .replace(/<a:p>/, `<a:p><a:pPr>${props}</a:pPr>`)}</c:title>`
    })
    // PowerPoint 2003 rounds the frame of a chart that does not say
    .replace(/(<c:chartSpace[^>]*>)(<c:chart>)/, '$1<c:roundedCorners val="0"/>$2')
    .replace('</c:chart>', `</c:chart>${EMPTY_BOX}`)
  // slices are set apart by a line of the background
  if (!/^(?:pie|doughnut)/.test(plot)) return styled
  const width = plot === 'pie3DChart' ? 25400 : 19050
  const edge =
    `<a:ln w="${width}"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:ln><a:effectLst/>` +
    (plot === 'pie3DChart'
      ? `<a:sp3d contourW="${width}"><a:contourClr><a:schemeClr val="lt1"/></a:contourClr></a:sp3d>`
      : '')
  return styled
    .replace(/(<c:dPt>(?:(?!<\/c:dPt>).)*?<\/a:solidFill>)(<\/c:spPr>)/gs, `$1${edge}$2`)
    .replace(
      /(<c:ser><c:idx val="\d+"\/><c:order val="\d+"\/>(?:<c:tx>(?:(?!<\/c:tx>).)*<\/c:tx>)?)(<c:spPr>(?:(?!<\/c:spPr>).)*<\/c:spPr>)?/gs,
      (_all, head: string, spPr?: string) =>
        head + (spPr ? spPr.replace('</c:spPr>', `${edge}</c:spPr>`) : `<c:spPr>${edge}</c:spPr>`),
    )
}
