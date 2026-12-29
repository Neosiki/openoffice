import { describe, expect, it } from 'vitest'
import { OPENABLE_EXTENSIONS, openPlan } from '@genoffice/google-drive'
import { appForPath } from '../src/main/app-routing'
import { entryType } from '../src/main/drive/drive-ai'

/** What an editor opens whatever is turned on in Settings; double extensions aside. */
const ROUTED = [
  ...['docx', 'odt', 'xlsx', 'xlsm', 'xls', 'csv', 'tsv', 'ods', 'pptx', 'pdf', 'md', 'markdown'],
  ...['txt', 'json', 'html', 'htm', 'xmind', 'mm', 'twd', 'hwp', 'hwpx', 'epub'],
  ...['drawio', 'dio', 'vsdx', 'whiteboard', 'excalidraw'],
]

describe('files the app opens from Google Drive', () => {
  it('are the ones an editor opens', () => {
    expect([...OPENABLE_EXTENSIONS].sort()).toEqual(ROUTED.map((ext) => `.${ext}`).sort())
    for (const ext of ROUTED) expect(appForPath(`a.${ext}`), ext).toBeDefined()
  })

  it('open by download and have a type of their own', () => {
    for (const ext of ROUTED) {
      const file = { name: `Plan.${ext.toUpperCase()}`, mimeType: 'application/octet-stream' }
      expect(openPlan(file), ext).toEqual({ kind: 'download', extension: `.${ext}` })
      expect(entryType(file), ext).not.toBe('other')
    }
  })
})
