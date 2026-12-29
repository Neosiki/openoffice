import { describe, expect, it } from 'vitest'
import type { ProjectContextBundle } from '@genoffice/project-store'
import { createProjectRun, panelProjectSkill } from '../src/project-skill'
import { contextBundle, fakeProjectBridge } from './project-fake-bridge'

/**
 * What the AI panels of the editors tell a model about the project, to the letter. The file
 * was written before the project's own tab got a shorter list and more tools: neither may
 * reach an editor. A change of it is a change of nine editors.
 */

const modified = new Date(2026, 9, 28, 12).getTime()

const CONTEXTS: Record<string, ProjectContextBundle> = {
  'everything a project can bring': contextBundle({
    files: [
      { relPath: 'plan.docx', ext: 'docx', sizeBytes: 9, mtimeMs: modified, cloudOnly: false },
      { relPath: 'old/list.hwpx', ext: 'hwpx', sizeBytes: 9, mtimeMs: modified, cloudOnly: true },
      { relPath: 'README', ext: '', sizeBytes: 9, mtimeMs: modified, cloudOnly: false },
    ],
    filesOmitted: 42,
    shared: {
      items: [
        { name: 'Date', kind: 'date', text: '21 March 2027' },
        { name: 'Place', kind: 'text', text: 'Civic Center, 3F', short: 'Center' },
      ],
      withheld: false,
    },
  }),
  'nothing but its name': contextBundle({
    instructions: null,
    memory: null,
    files: [],
    canRemember: false,
    shared: { items: [], withheld: true },
  }),
  'used without its instructions': contextBundle({ trust: 'without', files: [] }),
}

async function asSent(context: ProjectContextBundle): Promise<string> {
  const run = createProjectRun({
    bridge: fakeProjectBridge({ context }).bridge,
    projectId: () => 'p1',
  })!
  const [skill] = panelProjectSkill({ run, lang: () => 'en' })
  await run.prepare()
  return `${skill!.systemPrompt}\n\n${JSON.stringify(skill!.tools, null, 1)}`
}

describe('the project in the prompt of an editor', () => {
  it('is word for word what it was', async () => {
    const all: string[] = []
    for (const [name, context] of Object.entries(CONTEXTS)) {
      all.push(`======== ${name} ========\n${await asSent(context)}\n`)
    }
    await expect(all.join('\n')).toMatchFileSnapshot('./fixtures/project-prompt-editors.txt')
  })
})
