import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compare, findJumps } from '../scripts/voice-test-sound.mjs'

const PLUGIN = join(__dirname, '../src-tauri/plugins/tauri-plugin-ieum-mobile')
const ANDROID = join(PLUGIN, 'android')
const read = (...path: string[]) => readFileSync(join(...path), 'utf8')

describe('the Android voice recorder in the project', () => {
  it('asks for the microphone only in builds with voice notes', () => {
    expect(read(ANDROID, 'src/main/AndroidManifest.xml')).not.toMatch(/RECORD_AUDIO|voice/i)
    const gradle = read(ANDROID, 'build.gradle.kts')
    expect(gradle).toContain('getByName("debug").manifest.srcFile("src/voice/AndroidManifest.xml")')
    expect(gradle).toMatch(
      /if \(voiceReleased\) \{\s*getByName\("release"\)\.manifest\.srcFile\("src\/voice\/AndroidManifest\.xml"\)/,
    )
    expect(gradle.match(/src\/voice/g)).toHaveLength(2)
    expect(JSON.parse(read(__dirname, '../voice-release.json'))).toEqual({
      released: expect.any(Boolean),
    })
  })

  it('records in a process of its own that outlives the app being swiped away', () => {
    const manifest = read(ANDROID, 'src/voice/AndroidManifest.xml')
    expect(manifest).toContain('android:process=":recorder"')
    expect(manifest).toContain('android:foregroundServiceType="microphone"')
    expect(manifest).toContain('android:stopWithTask="false"')
    expect(manifest).toContain('android:exported="false"')
    // Without this Google Play hides the app from devices that have no microphone.
    expect(manifest).toMatch(/android\.hardware\.microphone"\s+android:required="false"/)
  })

  it('puts a test sound in the microphone’s place in debug builds only', () => {
    const at = 'java/com/ieumoffice/mobile/plugin/voice/TestSound.kt'
    expect(read(ANDROID, 'src/release', at)).not.toMatch(/File\(|test-sound/)
    expect(read(ANDROID, 'src/debug', at)).toContain('voice/test-sound')
  })

  it('has every text in every language that has a file', () => {
    const names = (xml: string) =>
      [...xml.matchAll(/<string name="(\w+)">([^<]+)</g)].map((m) => [
        m[1],
        (m[2].match(/%\d\$s/g) ?? []).join(),
      ])
    const res = join(ANDROID, 'src/main/res')
    const english = names(read(res, 'values/ieum_voice.xml'))
    expect(english.length).toBeGreaterThan(30)
    for (const dir of readdirSync(res).filter((d) => d.startsWith('values-'))) {
      expect(names(read(res, dir, 'ieum_voice.xml')), dir).toEqual(english)
    }
  })

  it('names the native functions as Kotlin calls them', () => {
    const kotlin = read(ANDROID, 'src/main/java/com/ieumoffice/mobile/plugin/voice/RecorderCore.kt')
    const rust = read(PLUGIN, 'voice/src/android.rs')
    const called = [...kotlin.matchAll(/external fun (\w+)/g)].map((m) => m[1]).sort()
    const there = [
      ...rust.matchAll(/fn Java_com_ieumoffice_mobile_plugin_voice_RecorderCore_(\w+)/g),
    ]
    expect(there.map((m) => m[1]).sort()).toEqual(called)
  })
})

describe('the ruler for missing sound', () => {
  /** The tone of TestSound.kt, captured from `ms` on. */
  const tone = (ms: number, lengthMs: number) =>
    Int16Array.from({ length: lengthMs * 16 }, (_, i) => {
      const t = (ms / 1000 + i / 16_000) % 10
      return Math.sin(2 * Math.PI * (400 * t + 80 * t * t)) * 12_000
    })
  const join16 = (...parts: Int16Array[]) => Int16Array.from(parts.flatMap((p) => [...p]))

  it('finds nothing in a whole recording', () => {
    expect(findJumps(tone(3_456, 14_000))).toEqual([])
  })

  it('finds a hole of 40 ms and tells it from a gap that is written down', () => {
    const sound = join16(tone(1_000, 4_000), tone(5_040, 4_000), tone(12_240, 3_000))
    const jumps = findJumps(sound)
    expect(jumps.map((j) => j.missingMs)).toEqual([40, 3_200])
    const { gaps, unexplained } = compare(
      { gaps: [{ atMs: 8_000, lengthMs: 3_200, reason: 'call' }] },
      jumps,
    )
    expect(gaps[0].foundMs).toBe(3_200)
    expect(unexplained.map((j) => j.missingMs)).toEqual([40])
  })
})
