// The Store package cannot run build/installer.nsh, so its manifest lists the
// extensions the installer offers in Explorer's "Open with". These checks keep
// the two lists equal: an extension added to the installer must be added to
// the manifest too, or the Store version silently loses it (the Store
// version of 0.14.3 offered none).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const manifest = read('../apps/shell/build/msstore/AppxManifest.xml')
const nsis = read('../apps/shell/build/installer.nsh')

const PICTURES = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'])

function manifestExtensions() {
  const xml = manifest.replace(/<!--[\s\S]*?-->/g, '')
  return [...xml.matchAll(/<uap:FileType>\.([a-z0-9]+)<\/uap:FileType>/g)].map((m) => m[1])
}

function installerExtensions() {
  const lines = nsis.split(/\r?\n/).filter((line) => !/^\s*;/.test(line))
  const picturesReleased = lines.some((line) =>
    /^\s*!define\s+GENOFFICE_IMAGE_RELEASED\b/.test(line),
  )
  const found = new Set()
  for (const line of lines) {
    // the extensions "Default apps" lists, which the installer also offers
    const capability = /\\FileAssociations" "\.([a-z0-9]+)"/.exec(line)
    if (capability) found.add(capability[1])
    // the Open-with-only ProgIds (.ods, .odt, .hwp, .xmind, pictures, ...)
    const openWith = /Software\\Classes\\\.([a-z0-9]+)\\OpenWithProgids/.exec(line)
    if (openWith && /^\s*WriteReg/.test(line)) found.add(openWith[1])
  }
  if (!picturesReleased) for (const ext of PICTURES) found.delete(ext)
  return found
}

test('the Store manifest offers the extensions the installer offers', () => {
  const store = manifestExtensions()
  const installer = installerExtensions()
  assert.ok(installer.size >= 20, `read only ${installer.size} installer extensions`)
  assert.deepEqual([...new Set(store)].sort(), [...installer].sort())
})

test('each extension is declared once and each association has a valid name', () => {
  const store = manifestExtensions()
  assert.equal(new Set(store).size, store.length)
  const names = [...manifest.matchAll(/<uap:FileTypeAssociation Name="([^"]+)"/g)].map((m) => m[1])
  assert.ok(names.length > 0)
  assert.equal(new Set(names).size, names.length)
  for (const name of names) assert.match(name, /^[a-z0-9][a-z0-9-]{0,99}$/)
})

test('the associations belong to the app the package starts', () => {
  const app = /<Application Id="IeumOffice"[\s\S]*?<\/Application>/.exec(manifest)
  assert.ok(app, 'Application element missing')
  assert.match(app[0], /<Extensions>[\s\S]*windows\.fileTypeAssociation[\s\S]*<\/Extensions>/)
})
