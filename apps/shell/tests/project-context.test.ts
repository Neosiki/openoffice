import { describe, expect, it } from 'vitest'
import { assembleTrustedContext } from '../src/main/projects/context'
import { hashText } from '../src/main/projects/folder-files'

/** What one request carries for a trusted project (spec 5.4, 5.10) */

const on = { memoryEnabled: true, readAgentsFiles: true }
const off = { memoryEnabled: true, readAgentsFiles: false }
const texts = (
  over: Partial<Record<'instructions' | 'memory' | 'agents' | 'claude' | 'bundle', string>>,
) => ({
  instructions: over.instructions ?? null,
  memory: over.memory ?? null,
  agents: over.agents ?? null,
  claude: over.claude ?? null,
  bundle: over.bundle ?? null,
})
/** a `bundle.json` with one shared date */
const bundle = (value: string) =>
  JSON.stringify({ shared: [{ id: 'a', name: 'Date', kind: 'date', value, was: [] }] })

describe('assembleTrustedContext', () => {
  it('names each instructions source on its own line, in a fixed order', () => {
    const result = assembleTrustedContext(
      texts({ instructions: 'mine', claude: 'claude', agents: 'agents' }),
      { decision: 'use', hashes: {} },
      on,
    )
    expect(result.instructions).toEqual({
      text: '[.ieumoffice/instructions.md]\nmine\n\n[AGENTS.md]\nagents\n\n[CLAUDE.md]\nclaude',
      sources: ['instructions', 'agents', 'claude'],
    })
  })

  it('leaves out sources cut away entirely by the limit', () => {
    const result = assembleTrustedContext(
      texts({ instructions: 'x'.repeat(50), agents: 'agents' }),
      { decision: 'use', hashes: {} },
      on,
      40,
    )
    expect(result.instructions?.text.length).toBe(40)
    expect(result.instructions?.sources).toEqual(['instructions'])
    expect(result.notices).toContainEqual({ kind: 'instructions-truncated', chars: 100, limit: 40 })
  })

  it('never cuts memory; a long one gets a notice', () => {
    const memory = `<!-- h -->\n${'- fact\n'.repeat(20)}`
    const result = assembleTrustedContext(
      texts({ memory }),
      { decision: 'use', hashes: { memory: hashText(memory) } },
      on,
      100,
      50,
    )
    expect(result.memory).toEqual({ text: memory, chars: memory.length })
    expect(result.notices).toEqual([{ kind: 'memory-long', chars: memory.length, limit: 50 }])
  })

  it('treats a header-only memory as empty', () => {
    const result = assembleTrustedContext(
      texts({ memory: '<!-- h -->\n\n' }),
      { decision: 'use', hashes: {} },
      on,
    )
    expect(result.memory).toBeNull()
    expect(result.notices).toEqual([])
  })

  it('does not watch or send root agent files while they are switched off', () => {
    const result = assembleTrustedContext(
      texts({ agents: 'new agents' }),
      { decision: 'use', hashes: {} },
      off,
    )
    expect(result.instructions).toBeNull()
    expect(result.notices).toEqual([])
    expect(result.hashUpdates).toEqual({})
  })

  it('tells a change of the shared content like one of the memory, whatever the switches', () => {
    const old = bundle('2027-03-13')
    const now = bundle('2027-03-21')
    for (const switches of [on, off]) {
      const changed = assembleTrustedContext(
        texts({ bundle: now }),
        { decision: 'use', hashes: { bundle: hashText(old) } },
        switches,
      )
      expect(changed.notices).toEqual([{ kind: 'shared-changed' }])
      expect(changed.hashUpdates).toEqual({ bundle: hashText(now) })
      expect(changed.hasShared).toBe(true)
      const known = assembleTrustedContext(
        texts({ bundle: now }),
        { decision: 'use', hashes: { bundle: hashText(now) } },
        switches,
      )
      expect(known).toMatchObject({ notices: [], hashUpdates: {}, hasShared: true })
    }
  })

  it('says nothing of a bundle.json without shared content the app can use', () => {
    for (const text of ['{}', '{broken', '{"shared":[{"id":"a","kind":"duration"}]}']) {
      const result = assembleTrustedContext(
        texts({ bundle: text }),
        { decision: 'use', hashes: {} },
        on,
      )
      expect(result, text).toMatchObject({ notices: [], hasShared: false })
      expect(result.hashUpdates, text).toEqual({ bundle: hashText(text) })
    }
    expect(assembleTrustedContext(texts({}), { decision: 'use', hashes: {} }, on).hasShared).toBe(
      false,
    )
  })

  it('drops the hash of a file that is gone, without a notice', () => {
    const result = assembleTrustedContext(
      texts({}),
      { decision: 'use', hashes: { instructions: hashText('old') } },
      on,
    )
    expect(result.hashUpdates).toEqual({ instructions: null })
    expect(result.notices).toEqual([])
  })
})
