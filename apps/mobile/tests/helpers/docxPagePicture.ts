/** Word files with pictures that lie behind the text, measured from the corner of the paper. */
import { buildDocx } from '../../../../packages/docx-engine/tests/helpers/build-docx'
import { tinyPng } from '../../../../packages/pdf2docx/tests/helpers/fixtures'

const NS =
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const EMU = 9525
/** A4 at 96 dots per inch */
export const PAPER = { width: 794, height: 1123 }

export const words = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
export const NEW_PAGE = '<w:p><w:pPr><w:pageBreakBefore/></w:pPr></w:p>'

/** `share` of the paper wide and high; `beside`: words in the same paragraph */
export const picture = (share = 1, beside = '') =>
  `<w:p><w:r><w:drawing ${NS}><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" ` +
  'relativeHeight="1" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1">' +
  '<wp:simplePos x="0" y="0"/>' +
  '<wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
  '<wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
  `<wp:extent cx="${Math.round(PAPER.width * share) * EMU}" cy="${Math.round(PAPER.height * share) * EMU}"/>` +
  '<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="9" name="Page"/>' +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
  '<pic:nvPicPr><pic:cNvPr id="9" name="Page"/><pic:cNvPicPr/></pic:nvPicPr>' +
  '<pic:blipFill><a:blip r:embed="rId90"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
  `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(PAPER.width * share) * EMU}" cy="${Math.round(PAPER.height * share) * EMU}"/></a:xfrm>` +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>' +
  `</wp:anchor></w:drawing></w:r>${beside ? `<w:r><w:t>${beside}</w:t></w:r>` : ''}</w:p>`

const margins = (top: number, left: number) =>
  `<w:pgSz w:w="11910" w:h="16845"/><w:pgMar w:top="${top}" w:right="1200" w:bottom="900" w:left="${left}" w:header="300" w:footer="300" w:gutter="0"/>`
/** A section with margins of its own ends here (twentieths of a point). */
export const sectionEnd = (top: number, left: number) =>
  `<w:p><w:pPr><w:sectPr>${margins(top, left)}</w:sectPr></w:pPr></w:p>`

export const pictureDocx = (...body: string[]): Promise<Uint8Array> =>
  buildDocx({
    bodyXml: body.join(''),
    sectPrXml: `<w:sectPr>${margins(1500, 1800)}</w:sectPr>`,
    extraRels:
      '<Relationship Id="rId90" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/page.png"/>',
    binaryParts: [
      {
        path: 'word/media/page.png',
        base64: Buffer.from(tinyPng()).toString('base64'),
        extension: 'png',
        contentType: 'image/png',
      },
    ],
  })
