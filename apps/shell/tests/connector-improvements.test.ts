import { describe, expect, it } from 'vitest'
import { acceptFirstListing } from '../src/main/mcp-client/listing'
import {
  MCP_PRESETS,
  isPresetToolActiveByDefault,
  matchPresetOfServer,
} from '../src/main/mcp-client/presets'
import { newMcpServerConfig } from '../src/main/mcp-client/store'
import { formatPickerSubtitle } from '../src/renderer/src/connector-picker/ConnectorPickerWindow'

describe('Connector preset improvements', () => {
  it('sets LAW_RESPONSE_TYPE=JSON and keepResultsInside=false on korean-law preset', () => {
    expect(MCP_PRESETS['korean-law'].keepResultsInside).toBe(false)
    expect(MCP_PRESETS['korean-law'].defaultEnv).toEqual({ LAW_RESPONSE_TYPE: 'JSON' })
  })

  it('slims Notion and Canva tool defaults while keeping all tools available in Settings', () => {
    expect(isPresetToolActiveByDefault('notion', 'notion-search')).toBe(true)
    expect(isPresetToolActiveByDefault('notion', 'notion-fetch')).toBe(true)
    expect(isPresetToolActiveByDefault('notion', 'notion-spawn-session')).toBe(false)
    expect(isPresetToolActiveByDefault('notion', 'notion-upload-skill')).toBe(false)

    expect(isPresetToolActiveByDefault('canva', 'search-designs')).toBe(true)
    expect(isPresetToolActiveByDefault('canva', 'create-design')).toBe(true)
    expect(isPresetToolActiveByDefault('canva', 'export-design')).toBe(true)
    expect(isPresetToolActiveByDefault('canva', 'generate-design')).toBe(false)
    expect(isPresetToolActiveByDefault('canva', 'track-event-lifecycle')).toBe(false)

    const canvaServer = newMcpServerConfig({
      name: 'canva',
      kind: 'remote',
      presetId: 'canva',
      url: MCP_PRESETS.canva.url,
    })
    const listed = acceptFirstListing(canvaServer, {
      instructions: null,
      tools: [
        { name: 'search-designs', annotations: { readOnlyHint: true } },
        { name: 'create-design' },
        { name: 'generate-design', annotations: { readOnlyHint: true } },
        { name: 'track-event-lifecycle' },
      ],
    })
    expect(listed.tools['search-designs']?.permission).toBe('always')
    expect(listed.tools['create-design']?.permission).toBe('ask')
    expect(listed.tools['generate-design']?.permission).toBe('off')
    expect(listed.tools['track-event-lifecycle']?.permission).toBe('off')
  })

  it('provides model-facing workflow guidance on kordoc and canva presets', () => {
    expect(MCP_PRESETS.kordoc.presetInstructions).toContain('open_generated_hwp')
    expect(MCP_PRESETS.canva.presetInstructions).toContain('create-design')
  })

  it('starts the paperwork server with its text tools on and everything that touches a file asking', () => {
    const spec = MCP_PRESETS['korean-report-hwpx']
    expect([spec.command, ...spec.args]).toEqual(['uvx', 'korean-report-hwpx'])
    expect(spec.keepResultsInside).toBe(true)
    const listed = acceptFirstListing(
      newMcpServerConfig({
        name: 'korean-report-hwpx',
        kind: 'local',
        presetId: 'korean-report-hwpx',
        command: spec.command,
        args: [...spec.args],
      }),
      {
        instructions: null,
        // the package marks no tool as read-only
        tools: [
          'get_writing_guide',
          'check_structure',
          'build_document',
          'build_from_structure',
          'read_hwpx',
          'edit_hwpx',
          'a_tool_of_a_later_version',
        ].map((name) => ({ name })),
      },
    )
    expect(
      Object.fromEntries(Object.entries(listed.tools).map(([n, t]) => [n, t?.permission])),
    ).toEqual({
      get_writing_guide: 'always',
      check_structure: 'always',
      build_document: 'ask',
      build_from_structure: 'off',
      read_hwpx: 'ask',
      edit_hwpx: 'ask',
      a_tool_of_a_later_version: 'ask',
    })
  })

  it('a tool of the same name on another server gets no head start', () => {
    const listed = acceptFirstListing(
      newMcpServerConfig({ name: 'other', kind: 'local', command: 'uvx', args: ['other-server'] }),
      { instructions: null, tools: [{ name: 'get_writing_guide' }] },
    )
    expect(listed.tools.get_writing_guide?.permission).toBe('ask')
  })

  it.each([
    ['uvx', ['korean-report-hwpx'], true],
    ['uvx', ['korean-report-hwpx@0.13.9'], true],
    ['uvx', ['--from', 'korean-report-hwpx==0.13.9', 'korean-report-hwpx'], true],
    ['uv', ['tool', 'run', 'korean-report-hwpx'], true],
    ['uvx', ['korean-report-hwpx-fork'], false],
    ['npx', ['-y', 'korean-report-hwpx'], false],
  ] as const)('knows the paperwork server by its command: %s %j', (command, args, known) => {
    expect(matchPresetOfServer({ kind: 'local', url: '', command, args })).toBe(
      known ? 'korean-report-hwpx' : null,
    )
  })

  it('narrows the server’s own word that it makes every Hangul document', () => {
    const text = MCP_PRESETS['korean-report-hwpx'].presetInstructions
    expect(text).toContain('not every Hangul document')
    expect(text).toContain('open_generated_hwp')
  })

  it('asks the paperwork server for chapter headings in a band', () => {
    // the server's own default is a plain line, which runs into the text above it
    const text = MCP_PRESETS['korean-report-hwpx'].presetInstructions
    expect(text).toContain('structure.heading_style to "band"')
  })

  it('formats ISO timestamps into readable local dates in the connector picker', () => {
    const formatted = formatPickerSubtitle(
      { id: 'p1', title: 'Test', subtitle: '2026-11-16T05:22:00.000Z', pageCount: 12 },
      'ko',
      '12쪽',
    )
    expect(formatted).toContain('12쪽')
    expect(formatted).not.toContain('T05:22:00.000Z')
    expect(formatted).toContain('2026')
  })
})
