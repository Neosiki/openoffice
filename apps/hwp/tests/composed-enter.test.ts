/**
 * Enter pressed while a Hangul syllable is still composing. Chrome sends the key twice, once inside
 * the composition (keyCode 229) and once after compositionend, and the second one breaks the
 * paragraph (w3c/uievents#202). The studio counts it as a repeat of the first and drops it, so a
 * sentence without a full stop took two Enters.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import {
  IOS_INPUT_MODULE,
  STUDIO_PATCHES,
  applyPatch,
  patchTargets,
} from '../scripts/rhwp-patches.mjs'
import * as iosInput from '../studio-plugin/ios-input.mjs'

const core = join(__dirname, '../../../vendor/rhwp-core')
const { rhwp } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'))
const src = join(__dirname, '../node_modules/.cache/rhwp-studio', rhwp.tag, 'rhwp-studio/src')

type Key = { key: string; code: string; keyCode: number }
interface Guard {
  queue(input: object): void
  consume(input: object): boolean
}

/** A studio module as the build makes it; imports the path under test never calls are empty. */
function load(name: string, imports: Record<string, unknown> = {}) {
  const file = join(src, `${name}.ts`)
  let source = readFileSync(file, 'utf8')
  for (const patch of STUDIO_PATCHES) {
    if (patchTargets(patch, file)) source = applyPatch(patch, source)
  }
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  })
  const exports: Record<string, unknown> = {}
  runInNewContext(js.outputText, { exports, require: (id: string) => imports[id] ?? {}, navigator })
  return exports
}

/** Ends a composition with `key`, then hands over the same press as the browser sends it again. */
function endCompositionWith(key: Key) {
  const text = load('engine/input-handler-text', { [IOS_INPUT_MODULE]: iosInput })
  const { ImeNavigationGuard } = load('engine/ime-navigation-guard') as {
    ImeNavigationGuard: new () => Guard
  }
  const guard = new ImeNavigationGuard()
  const held = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }
  // what the studio's keydown keeps of a key pressed inside a composition
  const pending = { key: 'Process', code: key.code, ...held }
  guard.queue(pending)
  const studio = {
    _pendingNavAfterIME: pending,
    _imeNavigationGuard: guard,
    textarea: { value: '\uD55C' },
    caret: { hideComposition() {} },
    updateCaret() {},
    resetRawTextMutationEffects() {},
    flushDeferredPaginationIfNeeded: vi.fn(),
    // the studio's own keydown answers a replayed arrow
    onKeyDown: vi.fn((e: { preventDefault(): void }) => e.preventDefault()),
  }
  ;(text.onCompositionEnd as (this: unknown, e: unknown) => void).call(studio, { data: '\uD55C' })
  return { studio, dropped: guard.consume({ ...key, ...held, isComposing: false }) }
}

describe.skipIf(!existsSync(src))('a key that ends a Hangul composition in the HWP editor', () => {
  it('leaves Enter to the keydown the browser sends next', () => {
    const { studio, dropped } = endCompositionWith({ key: 'Enter', code: 'Enter', keyCode: 13 })
    expect(dropped).toBe(false)
    // the composition itself breaks nothing: an input method may keep the key for its candidates
    expect(studio.onKeyDown).not.toHaveBeenCalled()
    expect(studio.flushDeferredPaginationIfNeeded).toHaveBeenCalledTimes(1)
  })

  it('still moves the caret once for one arrow press', () => {
    const { studio, dropped } = endCompositionWith({
      key: 'ArrowLeft',
      code: 'ArrowLeft',
      keyCode: 37,
    })
    expect(studio.onKeyDown).toHaveBeenCalledTimes(1)
    expect(dropped).toBe(true)
  })
})
