import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

describe('merge fields of several words', () => {
  it('fills them, and reports the ones without a value', async () => {
    const dir = tempDir()
    const md = join(dir, 'template.md')
    writeFileSync(md, '# 견적서\n\n{{고객 이름}} 님\n\n담당 {{ 담당자 연락처 }}\n')
    const template = join(dir, 'template.docx')
    expect((await run(['create', '--type', 'docx', '--from', md, '--out', template])).code).toBe(0)
    const data = join(dir, 'data.json')
    writeFileSync(data, JSON.stringify({ '고객 이름': '김가람' }))
    const out = join(dir, 'out.docx')
    const res = await run(['merge', template, '--data', data, '--out', out])
    const zip = await JSZip.loadAsync(readFileSync(out))
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toContain('김가람')
    expect(xml).not.toContain('{{고객 이름}}')
    expect(JSON.stringify(res)).toContain('담당자 연락처')
  })
})
