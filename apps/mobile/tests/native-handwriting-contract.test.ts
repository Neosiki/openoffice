import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { HANDWRITING_EVENT, handwritingBridge } from '@genoffice/mobile-bridge/handwriting'

// The four sides are compiled apart from each other: the page, Rust, Kotlin, Swift.
const TAURI = join(__dirname, '../src-tauri')
const PLUGIN = join(TAURI, 'plugins/tauri-plugin-ieum-mobile')
const KOTLIN = join(PLUGIN, 'android/src/main/java/com/ieumoffice/mobile/plugin')
const read = (...path: string[]) => readFileSync(join(...path), 'utf8')

const rust = read(PLUGIN, 'src/handwriting.rs')
const kotlin = read(KOTLIN, 'IeumHandwritingPlugin.kt')
const runtime = read(KOTLIN, 'MlKitInkRuntime.kt')
const swift = read(PLUGIN, 'ios/Sources/IeumHandwritingPlugin.swift')
const manifest = read(PLUGIN, 'android/src/main/AndroidManifest.xml')

const all = (text: string, found: RegExp) => [
  ...new Set([...text.matchAll(found)].map((match) => match[1])),
]

describe('handwriting, from the page to the phone', () => {
  it('calls commands that the app has', async () => {
    const asked: string[] = []
    const invoke = async (command: string) => {
      asked.push(command)
      return { engine: null, ready: [], downloading: [], candidates: [] }
    }
    const bridge = handwritingBridge({ transport: { invoke } } as unknown as MobileClient)
    await bridge.state()
    await bridge.download('ko')
    await bridge.remove('ko')
    await bridge.recognize({ tag: 'ko', strokes: [{ x: [1], y: [1] }] })
    expect(asked).toHaveLength(4)
    const app = read(TAURI, 'src/lib.rs')
    for (const command of asked) expect(app).toContain(`commands::handwriting::${command},`)
    expect(app).toContain('.plugin(tauri_plugin_ieum_mobile::init_handwriting())')
  })

  it('has the plugin and its commands on both phones', () => {
    expect(rust).toContain('"IeumHandwritingPlugin"')
    expect(kotlin).toMatch(/@TauriPlugin\s+class IeumHandwritingPlugin\(/)
    expect(rust).toContain('ios_plugin_binding!(init_plugin_ieum_handwriting)')
    expect(swift).toContain('@_cdecl("init_plugin_ieum_handwriting")')
    const called = all(rust, /self\.call\("(\w+)"/g)
    expect(called.sort()).toEqual(['download', 'recognize', 'remove', 'state'])
    for (const command of called) {
      expect(kotlin).toMatch(new RegExp(`@Command\\s+fun ${command}\\(invoke: Invoke\\)`))
      expect(swift).toContain(`@objc public func ${command}(_ invoke: Invoke)`)
    }
  })

  it('tells the page with the event that it listens for', () => {
    expect(kotlin).toContain(`new CustomEvent('${HANDWRITING_EVENT}')`)
  })

  it('refuses with reasons that the page knows', async () => {
    const codes = [...rust.matchAll(/\("([A-Z_]+)", Self::(\w+)\)/g)]
    const known = codes.map(([, code]) => code)
    for (const side of [kotlin, swift]) {
      const used = all(side, /"([A-Z_]+): /g)
      expect(used).toContain('NOT_AVAILABLE')
      expect(used.filter((code) => !known.includes(code) && code !== 'FAILED')).toEqual([])
    }
    for (const [, , name] of codes) {
      const word = name.replace(/(?!^)([A-Z])/g, '-$1').toLowerCase()
      const invoke = () => Promise.reject(word)
      const bridge = handwritingBridge({ transport: { invoke } } as unknown as MobileClient)
      await expect(bridge.remove('ko')).rejects.toMatchObject({ word })
    }
  })
})

describe('ML Kit starts only when a person asks for it', () => {
  it('is kept out of the plugin itself', () => {
    expect(kotlin).not.toMatch(/import (?:com\.google\.mlkit|androidx\.work)/)
    expect(runtime).toContain('MlKit.initialize(app)')
  })

  it('is not needed to answer what is on the phone', () => {
    const state = kotlin.match(/fun state\(invoke: Invoke\) \{[\s\S]*?\n {4}\}/)![0]
    expect(state).not.toContain('runtime')
    expect(kotlin).toContain('private val runtime by lazy {')
  })

  it('does not bring WorkManager along into every start of the app', () => {
    expect(manifest).toMatch(
      /<meta-data\s+android:name="androidx\.work\.WorkManagerInitializer"\s+android:value="androidx\.startup"\s+tools:node="remove" \/>/,
    )
    expect(manifest).toMatch(
      /android:name="android\.permission\.RECEIVE_BOOT_COMPLETED"\s+tools:node="remove"/,
    )
    // It has to run before ML Kit asks for it.
    const starts = runtime.match(/WorkManager\.initialize\(|MlKit\.initialize\(|getInstance\(\)/g)
    expect(starts).toEqual(['WorkManager.initialize(', 'MlKit.initialize(', 'getInstance()'])
    // Only a download that waits for the charger would leave work behind.
    expect(runtime).not.toContain('requireCharging')
  })
})

it('keeps the constructor that Room calls by reflection in release builds', () => {
  expect(read(PLUGIN, 'android/consumer-rules.pro')).toMatch(
    /-keep class \* extends androidx\.room\.RoomDatabase \{\s*<init>\(\);\s*\}/,
  )
})
