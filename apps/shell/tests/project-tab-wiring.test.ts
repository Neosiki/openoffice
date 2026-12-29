import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PROJECT_BUNDLE_BRIDGE_KEY } from '@genoffice/project-store/bundle-api'

/**
 * What the shell's entry points do for a project's tab. They only load under a
 * running Electron, so the connections are read out of the source, the way
 * split-wiring.test.ts does; the parts they connect have tests of their own.
 */

const read = (...parts: string[]) => readFileSync(join(__dirname, '..', ...parts), 'utf8')
const main = read('src', 'main', 'index.ts')

/** the body of one `ipcMain.handle('<channel>'` registration */
function handlerOf(channel: string): string {
  const start = main.indexOf(`ipcMain.handle('${channel}'`)
  if (start < 0) throw new Error(`no handler for ${channel}`)
  return main.slice(start, main.indexOf('\n  })', start))
}

describe('main', () => {
  it('knows the window of a project’s tab by its project', () => {
    const body = main.slice(main.indexOf('function projectWindowOf('))
    expect(body.slice(0, body.indexOf('\n}'))).toContain(
      "{ kind: 'project', projectId: tab.projectId }",
    )
  })

  it('lets it open a reading scope for its own project only', () => {
    expect(handlerOf('kb:open-scope')).toContain(
      'namesOtherProject(projectWindowOf(event.sender.id), projectId)',
    )
  })

  it('shows it the preview, and starts the create window, for its own files only', () => {
    const at = main.indexOf('function isFileOfProjectTab(')
    const body = main.slice(at, main.indexOf('\n}', at))
    expect(body).toContain("win?.kind === 'project'")
    expect(body).toContain('isInProjectFolder(')
    expect(main).toContain('mayPreview: isFileOfProjectTab,')
    expect(main).toContain('mayOpenFrom: isFileOfProjectTab,')
  })

  it('opens it for whatever used to open the project screen at home', () => {
    expect(main).toContain('openProjectTab: (projectId) => projectWorkspace.openPage(projectId),')
  })

  it('serves its page from the shell’s own renderer', () => {
    expect(main).toMatch(/\n {4}project: join\(__dirname, '\.\.\/renderer'\),/)
  })

  it('names the tab in 22 languages until the project’s name is read', () => {
    const names = [...main.matchAll(/\n {4}tabProject: '([^']+)',/g)].map((match) => match[1])
    expect(names).toHaveLength(22)
    expect(main).toContain("tm('tabProject')")
  })
})

describe('the bundle bridge', () => {
  const EXPOSED = 'exposeInMainWorld(PROJECT_BUNDLE_BRIDGE_KEY, projectBundleBridge(ipcRenderer))'

  it('is in the shell’s preload', () => {
    expect(PROJECT_BUNDLE_BRIDGE_KEY).toBe('projectBundleApi')
    const preload = read('src', 'preload', 'index.ts')
    expect(preload).toContain(EXPOSED)
    // the package's root needs Electron's main process and ends a preload at once
    expect(preload).toContain("from '@genoffice/electron-utils/project-bundle-bridge'")
  })

  it('is in no editor’s', () => {
    for (const app of [
      'docs',
      'sheets',
      'slides',
      'pdf',
      'markdown',
      'html',
      'mindmap',
      'hwp',
      'epub',
      'diagram',
      'whiteboard',
      'image',
      'voice',
    ]) {
      expect(read('..', app, 'src', 'preload', 'index.ts'), app).not.toMatch(
        /project-bundle|projectBundle/,
      )
    }
  })
})

describe('the shell’s preload', () => {
  it('tells an open tab of a switched language, of AI panel settings and of its pane’s role', () => {
    const preload = read('src', 'preload', 'index.ts')
    for (const channel of ['app:language-changed', 'app:ai-panel-prefs-changed']) {
      expect(main).toContain(`wc.send('${channel}'`)
      expect(preload).toContain(`ipcRenderer.on('${channel}'`)
    }
    expect(preload).toContain(
      'exposeInMainWorld(SPLIT_PANE_BRIDGE_KEY, splitPaneBridge(ipcRenderer))',
    )
  })
})

describe('the lines above documents', () => {
  it('hear of tabs, windows and layouts, and have a key of their own', () => {
    // the tabs of the window; the windows of their own and a shell window that closed
    expect(main.match(/projectBundles\.tabsChanged\(\)/g)).toHaveLength(2)
    expect(main).toContain('manager.setLinesListener(() => projectBundles.saveNotices.send())')
    expect(main).toContain('projectBundles.saveNotices.takesKey(contents.id, input)')
  })

  it('are in the shell’s page and its preload', () => {
    expect(read('src', 'renderer', 'src', 'AppFrame.tsx')).toContain('<SaveNoticeLines />')
    expect(read('src', 'preload', 'index.ts')).toContain(
      'exposeInMainWorld(SAVE_NOTICE_BRIDGE_KEY, saveNoticeApi)',
    )
    // home's first chunk goes without the strings of the project's tab
    const light = read('src', 'renderer', 'src', 'project', 'SaveNotice.tsx')
    expect(light).not.toMatch(/^import .*(?:i18n|SaveNoticeBar)/m)
  })
})

describe('the shell renderer', () => {
  it('loads the project screen only for ?mode=project, apart from home’s first chunk', () => {
    const entry = read('src', 'renderer', 'src', 'main.tsx')
    expect(entry).toContain("mode === 'project'")
    expect(entry).toMatch(/React\.lazy\(\(\) =>\s*import\('\.\/project\/ProjectApp'\)/)
    expect(entry).not.toMatch(/^import .*project\/ProjectApp/m)
  })
})
