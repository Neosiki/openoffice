import { describe, expect, it } from 'vitest'
import { createQuickSwitcherController } from '../src/main/quick-switcher-window'

const mac = (name: string) => name.normalize('NFD')

describe('Korean file names from a Mac in the quick switcher', () => {
  it('are found by what is typed', async () => {
    const controller = createQuickSwitcherController({
      isAiVisible: () => false,
      isEditorEnabled: () => true,
      getLang: () => 'ko',
      listOpenTabs: () => [
        {
          id: 't1',
          title: mac('주간 보고서.docx'),
          path: mac('/d/주간 보고서.docx'),
          editorKind: 'docs',
          activate: () => {},
        },
      ],
      listRecentFiles: () => [
        { path: mac('/d/월간 보고서.hwpx'), title: mac('월간 보고서.hwpx'), editorKind: 'hwp' },
        { path: '/d/회의록.md', title: '회의록.md', editorKind: 'markdown' },
      ],
      listProjectFiles: async () => [],
      openFile: () => {},
      listCommands: () => [],
    })
    const { items } = await controller.query('보고서')
    expect(items.map((item) => item.title.normalize('NFC'))).toEqual([
      '주간 보고서.docx',
      '월간 보고서.hwpx',
    ])
  })
})
