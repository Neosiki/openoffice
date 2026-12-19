/**
 * The video editing kit the video editor runs on: download, verify, trim.
 *
 * The repository pins the kit in kit.json (release, URL, the npm integrity
 * hash, what is kept). Nothing of the kit is checked in but its license: the
 * release's package is downloaded once into vendor/video-kit/.cache
 * (gitignored), verified, and unpacked from there.
 *
 * Two things differ from the release. The kit's name in the texts of its
 * built page becomes this product's, because the name and mark are the
 * maker's (its license, MIT, covers the code; the license and notices ship as
 * they are). And the packages it would draw or think with (a browser of its
 * own, two model runtimes) are stand-ins that say they are not there: the app
 * draws in its own windows.
 *
 * Output: apps/video/out/kit/ (KIT_OUT), a node_modules folder, so the kit
 * finds itself and the stand-ins by name.
 */
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { globToRegExp, isSafeEntryName } from '../drawio/bundle.mjs'

export const VENDOR_DIR = dirname(fileURLToPath(import.meta.url))
const ROOT = join(VENDOR_DIR, '..', '..')
const CACHE_DIR = join(VENDOR_DIR, '.cache')
export const KIT_OUT = join(ROOT, 'apps', 'video', 'out', 'kit')

export const loadConfig = () => JSON.parse(readFileSync(join(VENDOR_DIR, 'kit.json'), 'utf8'))

/** This product's name, from the one place that defines it. */
export function productName() {
  const source = readFileSync(join(ROOT, 'packages', 'i18n', 'src', 'product.ts'), 'utf8')
  const name = /export const PRODUCT_NAME\s*(?::[^=]+)?=\s*'([^']+)'/.exec(source)?.[1]
  if (!name) throw new Error('PRODUCT_NAME was not found in packages/i18n/src/product.ts')
  return name
}

/** throws unless the bytes hash to the npm integrity value (`sha512-<base64>`) */
export function verifyIntegrity(bytes, integrity, label) {
  const [algorithm, expected] = integrity.split(/-(.*)/s)
  const actual = createHash(algorithm).update(bytes).digest('base64')
  if (actual !== expected) {
    throw new Error(
      `${label}: not the pinned release (vendor/video-kit/kit.json)\n  expected ${expected}\n  actual   ${actual}`,
    )
  }
}

/** The files of an npm package (a gzipped tar), by their path inside `package/`. */
export function* packageFiles(archive) {
  const tar = gunzipSync(archive)
  let longName = null
  for (let at = 0; at + 512 <= tar.length;) {
    const header = tar.subarray(at, at + 512)
    if (header[0] === 0) break
    const text = (from, length) =>
      header.toString('utf8', from, from + length).replace(/\0.*$/s, '')
    const size = parseInt(text(124, 12).trim() || '0', 8)
    const type = text(156, 1)
    const bytes = tar.subarray(at + 512, at + 512 + size)
    at += 512 + Math.ceil(size / 512) * 512
    if (type === 'x') {
      longName = /\d+ path=([^\n]*)\n/.exec(bytes.toString('utf8'))?.[1] ?? null
      continue
    }
    if (type === 'g') continue
    const prefix = text(345, 155)
    const name = longName ?? (prefix ? `${prefix}/${text(0, 100)}` : text(0, 100))
    longName = null
    if (type !== '0' && type !== '') {
      if (type === '5') continue
      throw new Error(`the package holds an entry that is no file: ${name}`)
    }
    const path = name.replace(/^[^/]+\//, '')
    if (!isSafeEntryName(path)) throw new Error(`unsafe path in the package: ${name}`)
    yield { path, bytes }
  }
}

/** Whether a file of the release is part of the bundle. */
export function isShipped(path, config) {
  const matches = (patterns) => patterns.some((p) => globToRegExp(p).test(path))
  const plugin = /^plugins\/([^/]+)\//.exec(path)?.[1]
  if (plugin !== undefined && !config.plugins.includes(plugin)) return false
  return matches(config.keep) || !matches(config.remove)
}

/** The kit's name in a text a person reads, not in an identifier or a key of the code. */
const SHOWN_NAME = /(?<![\w$.])OpenFilm(?![\w$]|\s*[:=(])/g
export const withProductName = (text, name) => text.replace(SHOWN_NAME, name)

/** A stand-in module: the kit imports `chromium` by name as it starts, and launches it only to draw. */
export const standIn = (name) => `// Stands in for ${name}, which this app does not carry.
const missing = () => Promise.reject(new Error('${name} is not part of this app'))
export const chromium = { launch: missing, executablePath: () => '' }
export default { chromium }
`

async function ensurePackage(config, { fetchImpl = globalThis.fetch, log = console.log } = {}) {
  const dest = join(CACHE_DIR, `${config.name}-${config.version}.tgz`)
  if (existsSync(dest)) {
    const bytes = readFileSync(dest)
    verifyIntegrity(bytes, config.integrity, `cached ${dest} (delete it to download it again)`)
    return bytes
  }
  log(`video kit ${config.version}: downloading ${config.url}`)
  const res = await fetchImpl(config.url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`download failed: ${config.url}: HTTP ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  verifyIntegrity(bytes, config.integrity, `downloaded ${config.url}`)
  mkdirSync(CACHE_DIR, { recursive: true })
  writeFileSync(`${dest}.part`, bytes)
  renameSync(`${dest}.part`, dest)
  return bytes
}

/** Writes the bundle to `outDir` unless it is already the one this config makes. */
export async function prepareKit({ outDir = KIT_OUT, log = console.log } = {}) {
  const config = loadConfig()
  const name = productName()
  // the bundle depends on the pin, the product's name and this file
  const stamp = createHash('sha256')
    .update(JSON.stringify(config))
    .update(name)
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .digest('hex')
  const stampFile = join(outDir, '.stamp')
  if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === stamp) return { fresh: false }

  const archive = await ensurePackage(config, { log })
  if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true })
  const modules = join(outDir, 'node_modules')
  let files = 0
  let size = 0
  for (const { path, bytes } of packageFiles(archive)) {
    if (!isShipped(path, config)) continue
    const shown = /^studio\/ui\/dist\/.*\.(js|html)$|^plugins\/[^/]+\/i18n\//.test(path)
    const out = shown ? Buffer.from(withProductName(bytes.toString('utf8'), name)) : bytes
    const file = join(modules, config.name, ...path.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, out)
    files++
    size += out.length
  }
  for (const stub of config.stubs) {
    const dir = join(modules, ...stub.split('/'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: stub, version: '0.0.0', type: 'module', main: 'index.js' }),
    )
    writeFileSync(join(dir, 'index.js'), standIn(stub))
  }
  if (!readdirSync(modules).includes(config.name)) throw new Error('the package was empty')
  writeFileSync(stampFile, stamp)
  log(`video kit ${config.version}: ${files} files, ${Math.round(size / 1e6)} MB`)
  return { fresh: true, files, size }
}
