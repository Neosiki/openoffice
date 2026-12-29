import { existsSync, globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (file) => readFileSync(file, 'utf8')
const root = JSON.parse(read('package.json'))
// Root guides list module paths relative to the apps/ or packages/ heading.
function guidePaths(file) {
  const paths = new Set()
  let group
  for (const line of read(file).split(/\r?\n/)) {
    if (/^[├└]── /.test(line)) group = line.match(/^[├└]── (\S+)\/$/)?.[1]
    const module = line.match(/^│\s+[├└]── (\S+)\/AGENTS\.md(?:\s|$)/)?.[1]
    if (group && module) paths.add(join(group, module))
  }
  return paths
}

const guides = ['AGENTS.md', 'CLAUDE.md'].map((file) => [file, guidePaths(file)])
const expected = { test: new Set(), typecheck: new Set() }
const errors = []

for (const dir of globSync(root.workspaces)) {
  const manifest = join(dir, 'package.json')
  if (!existsSync(manifest)) continue
  const pkg = JSON.parse(read(manifest))
  for (const [task, names] of Object.entries(expected)) {
    if (pkg.scripts?.[task]) names.add(pkg.name)
  }

  if (existsSync(join(dir, 'AGENTS.md'))) {
    for (const [file, paths] of guides) {
      if (!paths.has(dir)) errors.push(`${file}: missing ${dir}/AGENTS.md`)
    }
  }
}

for (const [task, names] of Object.entries(expected)) {
  const seen = new Set()
  for (const command of root.scripts[task].split(' && ')) {
    const prefix = `npm run ${task} -w `
    if (!command.startsWith(prefix)) {
      errors.push(`${task}: unexpected command: ${command}`)
      continue
    }
    const name = command.slice(prefix.length)
    if (seen.has(name)) errors.push(`${task}: duplicate ${name}`)
    if (!names.has(name)) errors.push(`${task}: unknown workspace or missing script: ${name}`)
    seen.add(name)
  }
  for (const name of names) {
    if (!seen.has(name)) errors.push(`${task}: missing ${name}`)
  }
}

if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
}
