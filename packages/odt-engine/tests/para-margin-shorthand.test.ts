/**
 * ODF paragraph properties may set fo:margin as a shorthand for all four
 * sides. Conversion must honour that the same way a per-side attribute is.
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { odtToDocx } from '../src/index'
import { paraFormatFromOdf } from '../src/text/props'
import { buildOdt } from './helpers/build-odt'

describe('paragraph fo:margin shorthand', () => {
  it('maps fo:margin onto indent and spacing', () => {
    expect(paraFormatFromOdf({ 'fo:margin': '1.000cm' }, null, 0)).toEqual({
      indentLeft: 567,
      indentRight: 567,
      spaceBefore: 567,
      spaceAfter: 567,
    })
  })

  it('lets a per-side margin override the shorthand', () => {
    expect(
      paraFormatFromOdf({ 'fo:margin': '1.000cm', 'fo:margin-left': '2.000cm' }, null, 0),
    ).toMatchObject({
      indentLeft: 1134,
      indentRight: 567,
    })
  })

  it('writes the shorthand indent into the bridge docx style', async () => {
    const { docxBytes } = await odtToDocx(
      await buildOdt({
        extraCommonStyles:
          '<style:style style:name="Boxed" style:family="paragraph" style:parent-style-name="바탕글">' +
          '<style:paragraph-properties fo:margin="1.000cm"/>' +
          '</style:style>',
        body: '<text:p text:style-name="Boxed">Hello</text:p>',
      }),
    )
    const zip = await JSZip.loadAsync(docxBytes)
    const styles = await zip.file('word/styles.xml')!.async('string')
    const boxed = /w:styleId="Boxed"[\s\S]*?<\/w:style>/.exec(styles)?.[0] ?? ''
    expect(boxed).toContain('w:left="567"')
    expect(boxed).toContain('w:right="567"')
    expect(boxed).toContain('w:before="567"')
    expect(boxed).toContain('w:after="567"')
  })
})
