/**
 * What keeps scanned pages and the app itself when Android stops the app or the WebView's
 * renderer. The rules run on the device only, so this pins how the pieces are joined; the
 * Rust side has its own tests (`commands/scan/received.rs`, `web_content.rs`).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const TAURI = resolve(__dirname, '../src-tauri')
const KT = resolve(
  TAURI,
  'plugins/tauri-plugin-ieum-mobile/android/src/main/java/com/ieumoffice/mobile/plugin',
)
const read = (...path: string[]) => readFileSync(resolve(...path), 'utf8').replace(/\r\n/g, '\n')
const results = read(KT, 'ScannerResults.kt')
const plugin = read(KT, 'IeumScanPlugin.kt')
const runtime = read(KT, 'MlKitScanRuntime.kt')
const restart = read(KT, 'RendererRestart.kt')
const received = read(TAURI, 'src/commands/scan/received.rs')

describe('scanner results after the app was stopped (Android)', () => {
  it('registers one fixed key as soon as the plugin runs, and again for a new activity', () => {
    expect(results).toContain('private const val RESULT_KEY = "ieum_doc_scan"\n')
    expect(results).toMatch(/activityResultRegistry\.register\(\s*RESULT_KEY,/)
    expect(plugin).toMatch(/override fun load[\s\S]*?ScannerResults\.attach\(activity\)/)
    expect(results).toMatch(/onActivityCreated[\s\S]*?register\(created\)/)
    expect(runtime).not.toMatch(/activityResultRegistry|launchCounter/)
  })

  it('writes down where the pages go before the scanner opens', () => {
    const launch = results.slice(results.indexOf('fun launch('), results.indexOf('fun onResult('))
    expect(launch.indexOf('.commit()')).toBeGreaterThan(0)
    expect(launch.indexOf('.commit()')).toBeLessThan(launch.indexOf('open.launch(request)'))
  })

  // When the restart may come is tested for real in RestartGateTest.kt; here only that the
  // scanner tells the gate, first thing when its result arrives and last thing after copying.
  it('tells the restart gate about the copy from the first moment to the last', () => {
    const onResult = results.slice(results.indexOf('fun onResult('), results.indexOf('fun mark('))
    expect(onResult).toMatch(/^fun onResult\([^{]*\{\s*val gate = \S+\s*gate\.savingStarted\(\)/)
    expect(onResult).toMatch(/finally \{\s*gate\.scanSettled\(\)/)
    // every way out before the copy settles it too
    const early = onResult.slice(0, onResult.indexOf('ioExecutor.execute'))
    expect(early.match(/return\n/g)).toHaveLength(early.match(/gate\.scanSettled\(\)/g)!.length)
    expect(results).toMatch(/gate\.scanOpened\(\)\s*try \{\s*open\.launch\(request\)/)
    expect(runtime).toMatch(/onPage\(\)/)
  })

  it('names the marker files as the Rust side does', () => {
    for (const name of ['receiving', 'received']) {
      expect(results).toContain(`_FILE = "${name}"`)
      expect(received).toContain(`_FILE: &str = "${name}"`)
    }
    expect(results).toContain('mark(dir, RECEIVING_FILE, Process.myPid().toString())')
    expect(received).toContain('std::process::id()')
  })

  it('gives a page its name only when it is whole', () => {
    const save = runtime.slice(runtime.indexOf('fun savePages('))
    expect(save.indexOf('copyUriToFile(context, page.imageUri, partial)')).toBeGreaterThan(0)
    expect(save.indexOf('copyUriToFile')).toBeLessThan(save.indexOf('partial.renameTo(destFile)'))
  })

  it('never answers a book camera launch with the result of a stopped process', () => {
    expect(plugin).toContain('"ieum_book_camera_${UUID.randomUUID()}"')
  })
})

describe('a renderer that is gone', () => {
  it('is answered by RendererRestart through the place wry leaves for it', () => {
    // The Tauri CLI runs cargo in apps/mobile: in src-tauri this file would be read by no build.
    const config = read(TAURI, '../.cargo/config.toml')
    expect(read(TAURI, 'build.rs')).toMatch(
      /== Ok\("android"\)[\s\S]*require_renderer_restart\(\);/,
    )
    expect(config).toMatch(/^WRY_RUSTWEBVIEWCLIENT_CLASS_EXTENSION = \{ force = true, value = """/m)
    expect(config).toContain(
      'override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean =',
    )
    expect(config).toContain('com.ieumoffice.mobile.plugin.RendererRestart.onGone(view, detail)')
    expect(restart).toContain('fun onGone(view: WebView, detail: RenderProcessGoneDetail): Boolean')
  })

  it('is logged first, stops after repeats, and leaves the moment to RestartGate', () => {
    const onGone = restart.slice(
      restart.indexOf('fun onGone('),
      restart.indexOf('fun stillRecent('),
    )
    const at = (text: string) => {
      expect(onGone).toContain(text)
      return onGone.indexOf(text)
    }
    expect(at('log(view.context')).toBeLessThan(at('recent.size >= MAX_RESTARTS'))
    expect(at('recent.size >= MAX_RESTARTS')).toBeLessThan(at('gate.request()'))
    expect(restart).toMatch(/onActivityResumed[^}]*gate\.front\(true\)/)
    expect(restart).toMatch(/onActivityPaused[^}]*gate\.front\(false\)/)
    expect(restart).toContain('didCrash()')
    expect(restart).toContain('availMb=')
  })

  it('is loaded again on iOS with the same limit', () => {
    const lib = read(TAURI, 'src/lib.rs')
    expect(lib).toMatch(/cfg\(target_os = "ios"\)\]\s*let builder = web_content::reload_when_term/)
    expect(read(TAURI, 'src/web_content.rs')).toContain('on_web_content_process_terminate')
  })
})
