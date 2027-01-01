import { parseDocx } from '@genoffice/docx-engine'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { odtToDocx } from '../src/index'
import { lengthToTwips } from '../src/text'
import { buildOdt } from './helpers/build-odt'

describe('ODF unitless zero lengths', () => {
  it('reads a unitless 0 as 0 twips and still rejects a unitless non-zero', () => {
    expect(lengthToTwips('0')).toBe(0)
    expect(lengthToTwips('0.0')).toBe(0)
    expect(lengthToTwips('-0')).toBe(0)
    expect(lengthToTwips('0cm')).toBe(0)
    expect(lengthToTwips('2')).toBeUndefined()
    expect(lengthToTwips('1.5')).toBeUndefined()
  })

  it('lets a child style override an inherited indent with fo:margin-left="0"', async () => {
    const odt = await buildOdt({
      extraCommonStyles:
        '<style:style style:name="Parent" style:family="paragraph">' +
        '<style:paragraph-properties fo:margin-left="2cm"/>' +
        '</style:style>' +
        '<style:style style:name="Child" style:family="paragraph" style:parent-style-name="Parent">' +
        '<style:paragraph-properties fo:margin-left="0"/>' +
        '</style:style>',
      body: '<text:p text:style-name="Child">zero</text:p>',
    })
    const { docxBytes } = await odtToDocx(odt)
    const zip = await JSZip.loadAsync(docxBytes)
    const styles = await zip.file('word/styles.xml')!.async('string')
    const child = /w:styleId="Child"[\s\S]*?<\/w:style>/.exec(styles)?.[0] ?? ''
    expect(child).toContain('<w:ind w:left="0"/>')
    const parsed = await parseDocx(docxBytes)
    const block = parsed.blocks.find((b) => !b.hidden)
    expect(block?.runs?.[0]?.text).toBe('zero')
  })
})
