import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const PLUGIN_ANDROID_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src-tauri',
  'plugins',
  'tauri-plugin-ieum-mobile',
  'android',
  'src',
  'main',
)

const MANIFEST = readFileSync(resolve(PLUGIN_ANDROID_ROOT, 'AndroidManifest.xml'), 'utf8')
const PLUGIN_KT = readFileSync(
  resolve(PLUGIN_ANDROID_ROOT, 'java/com/ieumoffice/mobile/plugin/IeumScanPlugin.kt'),
  'utf8',
)
const RUNTIME_KT = readFileSync(
  resolve(PLUGIN_ANDROID_ROOT, 'java/com/ieumoffice/mobile/plugin/MlKitScanRuntime.kt'),
  'utf8',
)

const RETURN_KT = readFileSync(
  resolve(PLUGIN_ANDROID_ROOT, 'java/com/ieumoffice/mobile/plugin/ScannerReturn.kt'),
  'utf8',
).replaceAll('\r\n', '\n')
const RESULTS_KT = readFileSync(
  resolve(PLUGIN_ANDROID_ROOT, 'java/com/ieumoffice/mobile/plugin/ScannerResults.kt'),
  'utf8',
)

describe('Android ML Kit lazy initialization guard', () => {
  it('removes MlKitInitProvider from the plugin manifest with matching authorities', () => {
    expect(MANIFEST).toContain('xmlns:tools="http://schemas.android.com/tools"')
    expect(MANIFEST).toContain('android:name="com.google.mlkit.common.internal.MlKitInitProvider"')
    expect(MANIFEST).toContain('android:authorities="${applicationId}.mlkitinitprovider"')
    expect(MANIFEST).toContain('tools:node="remove"')
  })

  it('keeps IeumScanPlugin free of ML Kit and datatransport imports', () => {
    expect(PLUGIN_KT).not.toContain('com.google.mlkit')
    expect(PLUGIN_KT).not.toContain('com.google.android.datatransport')
  })

  it('initializes ML Kit lazily inside MlKitScanRuntime before scanner and OCR calls', () => {
    expect(RUNTIME_KT).toContain('import com.google.mlkit.common.MlKit')
    expect(RUNTIME_KT).toContain('@Volatile')
    expect(RUNTIME_KT).toContain('MlKit.initialize(context.applicationContext)')
    expect(RUNTIME_KT).toContain('catch (err: IllegalStateException)')
    expect(RUNTIME_KT).toContain('ensureMlKitInitialized(activity.applicationContext)')
    expect(RUNTIME_KT).toContain('ensureMlKitInitialized(context.applicationContext)')
  })
  it('starts ML Kit nowhere else than for a scan, text recognition or a returning scanner', () => {
    const callers = [...RUNTIME_KT.matchAll(/ensureMlKitInitialized\(/g)]
    // the function itself, the scanner launch, text recognition, the returning scanner
    expect(callers).toHaveLength(4)
    const ready = [
      ...`${PLUGIN_KT}${RESULTS_KT}${RETURN_KT}`.matchAll(
        /::readyForScannerActivity|\.readyForScannerActivity\(/g,
      ),
    ]
    expect(ready).toHaveLength(2)
  })
})

describe('Android process that starts with the scanner activity', () => {
  it('readies ML Kit right before that one activity is made', () => {
    expect(MANIFEST).toContain(
      'android:appComponentFactory="com.ieumoffice.mobile.plugin.ScanComponentFactory"',
    )
    expect(MANIFEST).toContain('tools:replace="android:appComponentFactory"')
    expect(RETURN_KT).toContain('class ScanComponentFactory : AppComponentFactory()')
    expect(RETURN_KT).toContain(
      'if (ScannerReturn.needsMlKit(className)) app?.let(MlKitScanRuntime::readyForScannerActivity)\n' +
        '        return super.instantiateActivityCompat(cl, className, intent)',
    )
  })

  it('on Android 8 looks for an open scan before the first activity', () => {
    expect(MANIFEST).toContain('android:name="com.ieumoffice.mobile.plugin.ScannerReturnProvider"')
    expect(RETURN_KT).toContain('sdk < Build.VERSION_CODES.P && scanOpen()')
    expect(RETURN_KT).toContain('{ ScannerResults.isOpen(app) }')
  })

  it('forgets a scan that was closed together with the app', () => {
    expect(RESULTS_KT).toContain('if (resumed.javaClass == mainActivity) forgetAbandoned(resumed)')
    expect(RESULTS_KT).toContain('if (waiting == null && isOpen(context))')
  })
})
