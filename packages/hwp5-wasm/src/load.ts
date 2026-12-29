import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { initHwp5WasmSync, isHwp5WasmReady, trackedChangesOf } from './index'

/** The one part of it used here: a package without the DOM's types can take this file in. */
declare const WebAssembly: { validate(bytes: Uint8Array): boolean }

let customWasmPathResolver: (() => string) | null = null
let loadedWasmPath: string | null = null
let failedWasmPath: string | null = null

/** Registers an optional path resolver (e.g. for standalone CLI without process.resourcesPath). */
export function setHwp5WasmPathResolver(resolver: (() => string) | null): void {
  customWasmPathResolver = resolver
  failedWasmPath = null
}

/** Resets cached WASM path/failure state between tests. */
export function resetHwp5WasmForTests(): void {
  customWasmPathResolver = null
  loadedWasmPath = null
  failedWasmPath = null
}

function isWasmDisabledByEnv(): boolean {
  const flag = process.env.GENOFFICE_HWP5_WASM?.trim().toLowerCase()
  return flag === '0' || flag === 'off'
}

function resolveHwp5WasmPath(): string | null {
  const envPath = process.env.GENOFFICE_HWP5_WASM_PATH?.trim()
  if (envPath) return envPath

  if (customWasmPathResolver) {
    try {
      const resolved = customWasmPathResolver()
      return resolved || null
    } catch {
      return null
    }
  }

  const resourcesPath = (process as { resourcesPath?: string }).resourcesPath
  if (resourcesPath) {
    const packaged = join(resourcesPath, 'wasm', 'hwp5_bg.wasm')
    if (existsSync(packaged)) return packaged
  }

  try {
    return createRequire(import.meta.url).resolve('@genoffice/hwp5-wasm/pkg/hwp5_wasm_bg.wasm')
  } catch {
    return null
  }
}

/**
 * Ensures the HWP 5 WASM module is loaded and ready.
 * Returns false ONLY when WASM is disabled via GENOFFICE_HWP5_WASM=0|off or on an
 * infrastructure failure (missing binary, read error, or invalid/uncompilable WASM).
 */
export function ensureHwp5Wasm(): boolean {
  if (isWasmDisabledByEnv()) return false
  const targetPath = resolveHwp5WasmPath()
  if (!targetPath) return false
  if (loadedWasmPath === targetPath && isHwp5WasmReady()) return true
  if (failedWasmPath === targetPath) return false

  try {
    const bytes = readFileSync(targetPath)
    if (isHwp5WasmReady()) {
      // wasm-bindgen's initSync is a no-op once initialized; validate any new path explicitly.
      if (!WebAssembly.validate(bytes)) {
        failedWasmPath = targetPath
        return false
      }
    } else {
      initHwp5WasmSync(bytes)
    }
    loadedWasmPath = targetPath
    failedWasmPath = null
    return true
  } catch {
    failedWasmPath = targetPath
    return false
  }
}

/**
 * A Hangul file for a reader: without the text that was deleted while changes were
 * tracked. The file itself when there is none, or when it cannot be told apart.
 */
export function hangulFileAsItReads(bytes: Uint8Array): Uint8Array {
  if (!ensureHwp5Wasm()) return bytes
  try {
    const changes = trackedChangesOf(bytes)
    return (changes.tracked && changes.now) || bytes
  } catch {
    return bytes
  }
}
