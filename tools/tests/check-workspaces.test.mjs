import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const checker = fileURLToPath(new URL('../check-workspaces.mjs', import.meta.url))

test('checks each workspace script and each guide independently', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'check-workspaces-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const write = (path, text) => writeFileSync(join(cwd, path), text)
  const run = () => spawnSync(process.execPath, [checker], { cwd, encoding: 'utf8' })
  const scripts = { test: 'npm run test -w a', typecheck: 'npm run typecheck -w b' }
  const manifest = () =>
    write('package.json', JSON.stringify({ workspaces: ['packages/*'], scripts }))
  for (const [name, task] of [
    ['a', 'test'],
    ['b', 'typecheck'],
  ]) {
    mkdirSync(join(cwd, 'packages', name), { recursive: true })
    write(`packages/${name}/package.json`, JSON.stringify({ name, scripts: { [task]: 'run' } }))
  }
  write('packages/a/AGENTS.md', '')
  const guide = '├── packages/\r\n│   └── a/AGENTS.md\r\n'
  write('AGENTS.md', guide)
  write('CLAUDE.md', guide)
  manifest()
  const valid = run()
  assert.equal(valid.status, 0, valid.stderr)

  scripts.test += ' && npm run test -w a'
  scripts.typecheck = 'npm run typecheck -w removed'
  manifest()
  write('CLAUDE.md', guide.replace('packages/', 'apps/'))
  const invalid = run()
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /test: duplicate a/)
  assert.match(invalid.stderr, /typecheck: missing b/)
  assert.match(invalid.stderr, /unknown workspace or missing script: removed/)
  assert.match(invalid.stderr, /CLAUDE.md: missing packages[/\\]a[/\\]AGENTS.md/)
})
