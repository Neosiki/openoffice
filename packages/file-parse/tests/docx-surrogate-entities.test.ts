import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { docxToText } from '../src/docx'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

async function docx(body: string): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file(
    '_rels/.rels',
    `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="/word/document.xml"/></Relationships>`,
  )
  zip.file(
    'word/document.xml',
    `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
  )
  zip.file('word/styles.xml', `<w:styles ${W}></w:styles>`)
  return zip.generateAsync({ type: 'uint8array' })
}

describe('docxToText surrogate character references', () => {
  it('skips lone surrogate references instead of emitting unpaired UTF-16 units', async () => {
    const text = await docxToText(
      await docx('<w:p><w:r><w:t>a&#xD800;b&#55296;c&#xDFFF;d</w:t></w:r></w:p>'),
    )
    expect(text).toContain('abcd')
    expect(
      [...text].some((character) => {
        const code = character.charCodeAt(0)
        return code >= 0xd800 && code <= 0xdfff
      }),
    ).toBe(false)
  })

  it('still decodes a paired supplementary character', async () => {
    const text = await docxToText(await docx('<w:p><w:r><w:t>&#x1F600;</w:t></w:r></w:p>'))
    expect(text).toContain('😀')
  })
})
