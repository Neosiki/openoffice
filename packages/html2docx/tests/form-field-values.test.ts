import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { generateDocx } from '../src/generate'

async function documentXml(field: Record<string, unknown>): Promise<string> {
  const docx = await generateDocx([{ type: 'formfield', mode: 'line', ...field }] as never, {})
  const zip = await JSZip.loadAsync(docx as Uint8Array)
  return zip.file('word/document.xml')!.async('string')
}

const content = (xml: string) => /<w:sdtContent>([\s\S]*?)<\/w:sdtContent>/.exec(xml)?.[1] ?? ''
const texts = (xml: string) =>
  [...content(xml).matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1])

describe('the value shown in an exported form field', () => {
  it('keeps the lines of a textarea', async () => {
    const xml = await documentXml({
      controlType: 'multiline',
      value: 'First line\nSecond\r\n\nLast',
    })
    expect(texts(xml).filter(Boolean)).toEqual(['First line', 'Second', 'Last'])
    expect(content(xml).match(/<w:br\/>/g)).toHaveLength(3)
  })

  it('shows the label of the chosen option, not its value', async () => {
    const xml = await documentXml({
      controlType: 'dropdown',
      value: 'kr',
      options: [
        { value: 'us', label: 'United States', selected: false },
        { value: 'kr', label: 'Korea', selected: true },
      ],
    })
    expect(texts(xml)).toEqual(['Korea'])
    expect(xml).toMatch(/w:displayText="Korea"[^>]*w:value="kr"/)
  })
})
