/**
 * Build step of the video editor: puts the program that hears speech at
 * apps/video/out/speech/node_modules/, for the platform the build runs on.
 *
 * It is transcribe.cpp (MIT) with its Node binding, from npm, pinned in
 * kit.json by release and integrity hash, and the binding's own dependency.
 * The part that computes on a graphics card is left out: it is three quarters
 * of the size and no faster on the chips ordinary computers have. The model is
 * not here: the app fetches it when the person first asks for captions
 * (apps/video/src/main/speech-model.ts).
 *
 * A platform kit.json does not name gets nothing, and the editor has no
 * captions from speech there. Any failure exits non-zero.
 *
 *   node vendor/speech-kit/prepare.mjs
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { globToRegExp } from '../drawio/bundle.mjs'
import { ensurePackage, packageFiles } from '../video-kit/bundle.mjs'

const DIR = dirname(fileURLToPath(import.meta.url))
const OUT = join(DIR, '..', '..', 'apps', 'video', 'out', 'speech')

async function prepare() {
  const config = JSON.parse(readFileSync(join(DIR, 'kit.json'), 'utf8'))
  const platform = `${process.platform}-${process.arch}`
  const own = config.platforms[platform]
  if (!own) return console.log(`speech kit: none for ${platform}`)
  const stamp = createHash('sha256')
    .update(platform)
    .update(JSON.stringify(config))
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .digest('hex')
  const stampFile = join(OUT, '.stamp')
  if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === stamp) return

  const left = config.remove.map(globToRegExp)
  const packages = [...config.common, ...own]
  const archives = await Promise.all(
    packages.map((one) => ensurePackage(one, { cacheDir: join(DIR, '.cache') })),
  )
  rmSync(OUT, { recursive: true, force: true })
  let size = 0
  for (const [i, { name }] of packages.entries()) {
    for (const { path, bytes } of packageFiles(archives[i])) {
      if (left.some((pattern) => pattern.test(path))) continue
      const file = join(OUT, 'node_modules', ...name.split('/'), ...path.split('/'))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, bytes)
      size += bytes.length
    }
  }
  // what was left out was not needed: the engine loads
  const engine = join(OUT, 'node_modules', 'transcribe-cpp', 'dist', 'index.js')
  const { getAvailableBackends } = await import(pathToFileURL(engine).href)
  if (!getAvailableBackends().some(({ kind }) => kind === 'cpu')) {
    throw new Error('the engine does not run on this computer')
  }
  writeFileSync(stampFile, stamp)
  console.log(`speech kit: ${Math.round(size / 1e6)} MB for ${platform}`)
}

try {
  await prepare()
} catch (err) {
  console.error(`speech kit: ${err.message}`)
  process.exit(1)
}
