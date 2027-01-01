import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { htmlTablesToXlsxBuffer } from '../src/gateway/html-import'

describe('sheet names of an HTML workbook', () => {
  it('are unique whatever their case, as Excel needs them', async () => {
    const buffer = await htmlTablesToXlsxBuffer([
      { name: 'Sales', rows: [['a']], merges: [] },
      { name: 'sales', rows: [['b']], merges: [] },
      { name: 'SALES (2)', rows: [['c']], merges: [] },
    ])
    const zip = await JSZip.loadAsync(buffer)
    const xml = await zip.file('xl/workbook.xml')!.async('text')
    const names = [...xml.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]!)
    expect(names[0]).toBe('Sales')
    expect(names[1]).toBe('sales (2)')
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(3)
  })
})
