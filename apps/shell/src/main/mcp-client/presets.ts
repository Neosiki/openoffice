import { basename } from 'node:path'
import { suggestServerName } from '@genoffice/agent-core/user-mcp/names'
import type { McpPresetId, McpServerKind } from '../../shared/mcp-servers-api'

/**
 * Curated connector presets in Settings → Integrations.
 *
 * Matching existing manually registered servers requires an exact normalized
 * official URL (for remote presets) or the official package/command target
 * (for local presets). A server that only shares the preset's default name
 * stays separate in the custom MCP list, and connecting the preset auto-assigns
 * a disambiguated name (`notion-2`, etc.).
 */

export interface McpRemotePresetSpec {
  id: 'notion' | 'canva'
  kind: 'remote'
  defaultName: string
  url: string
  keepResultsInside: boolean
  /**
   * Core tool allowlist enabled on first listing. Tools outside this list still
   * appear in Settings (defaulted to `off`) so the user can turn any of them on
   * without flooding every AI turn with dozens of admin/legacy tools.
   */
  defaultActiveTools?: readonly string[]
  /** Concise usage guidance appended to the model-facing server instructions */
  presetInstructions?: string
}

export interface McpLocalPresetSpec {
  id: 'korean-law' | 'kordoc' | 'korean-report-hwpx'
  kind: 'local'
  defaultName: string
  command: string
  args: readonly string[]
  keepResultsInside: boolean
  requiredEnv?: 'LAW_OC'
  /** Tools that start `off`; every other tool, one a later version adds included, starts on */
  offAtFirstTools?: readonly string[]
  /**
   * Tools that only turn text into text: they open no file and send nothing. The package marks
   * no tool as read-only, so without this each of them would ask, several times per document.
   */
  textOnlyTools?: readonly string[]
  /** Default non-secret environment variables included when registering the preset */
  defaultEnv?: Readonly<Record<string, string>>
  envGuideUrl?: string
  /** Concise usage guidance appended to the model-facing server instructions */
  presetInstructions?: string
}

export type McpPresetSpec = McpRemotePresetSpec | McpLocalPresetSpec

const NOTION_DEFAULT_TOOLS = [
  'notion-search',
  'notion-fetch',
  'notion-create-pages',
  'notion-update-page',
  'notion-duplicate-page',
  'notion-move-pages',
  'notion-get-comments',
  'notion-create-comment',
  'notion-list-recent-pages',
  'notion-list-favorite-pages',
  'notion-list-private-pages',
  'notion-list-shared-pages',
  'notion-query-data-sources',
  'notion-query-meeting-notes',
] as const

const CANVA_DEFAULT_TOOLS = [
  'search-designs',
  'read-design',
  'get-design-pages',
  'export-design',
  'get-export-formats',
  'create-design',
  'get-create-design-async-job',
  'edit-design',
  'copy-design',
  'generate-image',
  'get-generate-image-job',
  'search-brand-templates',
  'autofill-design',
  'list-folder-items',
  'search-folders',
] as const

/** korean-report-hwpx: the tools that open no file (see `textOnlyTools`) */
const KOREAN_REPORT_TEXT_TOOLS = [
  'get_writing_guide',
  'list_ministries',
  'get_rules',
  'draft_press_structure',
  'check_structure',
] as const

export const MCP_PRESETS = {
  notion: {
    id: 'notion',
    kind: 'remote',
    defaultName: 'notion',
    url: 'https://mcp.notion.com/mcp',
    keepResultsInside: true,
    defaultActiveTools: NOTION_DEFAULT_TOOLS,
    presetInstructions:
      'When Notion page results include a "Cached images" section with local file:// URLs, pass those file:// URLs directly to the editor’s image insertion tool to embed the page’s images.',
  },
  canva: {
    id: 'canva',
    kind: 'remote',
    defaultName: 'canva',
    url: 'https://mcp.canva.com/mcp',
    keepResultsInside: true,
    defaultActiveTools: CANVA_DEFAULT_TOOLS,
    presetInstructions:
      'Canva searches designs and brand templates in the user’s own Canva account (not the public Canva template marketplace). To create a new design from the current document, use create-design (and poll get-create-design-async-job). To bring an existing design into a document with its visuals, use read-design together with export-design (type "png") or get-design-pages; when results include a "Cached images" section with local file:// URLs, pass those file:// URLs directly to the editor’s image insertion tool.',
  },
  'korean-law': {
    id: 'korean-law',
    kind: 'local',
    defaultName: 'korean-law',
    command: 'npx',
    args: ['-y', 'korean-law-mcp'],
    keepResultsInside: false,
    requiredEnv: 'LAW_OC',
    defaultEnv: { LAW_RESPONSE_TYPE: 'JSON' },
    envGuideUrl: 'https://open.law.go.kr',
  },
  kordoc: {
    id: 'kordoc',
    kind: 'local',
    defaultName: 'kordoc',
    command: 'npx',
    args: ['-y', 'kordoc', 'mcp'],
    keepResultsInside: true,
    presetInstructions:
      'When editing an already open Hangul tab for ordinary text, tables, or styling, prefer the editor’s built-in Hangul tools. When using kordoc (generate_document, fill_form, patch_document, place_seal) to create or modify an .hwpx file, save the output file inside the system temp folder (never invent arbitrary drive paths) and immediately call open_generated_hwp (if available) so the document opens directly in the Hangul editor.',
  },
  'korean-report-hwpx': {
    id: 'korean-report-hwpx',
    kind: 'local',
    defaultName: 'korean-report-hwpx',
    command: 'uvx',
    args: ['korean-report-hwpx'],
    keepResultsInside: true,
    // the earlier name of build_document: the same tool twice
    offAtFirstTools: ['build_from_structure'],
    textOnlyTools: KOREAN_REPORT_TEXT_TOOLS,
    presetInstructions:
      'This server makes Korean government paperwork, not every Hangul document, whatever its own text says. Use it for a 기안문, 회의록 or 민원 회신문, for a 보도자료 of one of the central ministries it lists, and for a 보고서 or 계획서 when the person asks for the government format (정부 양식, a ministry’s format, 내부결재). For any other document, and for a 보도자료 of a local government, a school or a company, which it refuses, use the editor’s own tools. Name a ministry only when the person did; leave it empty for the common format, which any office may use. In a 보고서, 계획서 or 결과보고 with chapter headings, set structure.heading_style to "band", which puts each heading in a band of its own, unless the person asks for another look. Read get_writing_guide first, write only facts the person gave, and act on the warnings. It does not check that amounts add up or that an amount in words matches its figures: check those yourself. Give no out_path: the file goes to its own folder. Then call open_generated_hwp (if available) with the path it returned, so that the document opens in the Hangul editor, and tell the person where the file is.',
  },
} as const satisfies Record<McpPresetId, McpPresetSpec>

const DEFAULT_ACTIVE_TOOL_SETS: Partial<Record<McpPresetId, ReadonlySet<string>>> = {
  notion: new Set<string>(NOTION_DEFAULT_TOOLS),
  canva: new Set<string>(CANVA_DEFAULT_TOOLS),
}

/**
 * Whether a tool on a curated preset should start enabled (`always`/`ask`) or
 * turned off (`off`) by default on first listing.
 */
export function isPresetToolActiveByDefault(
  presetId: McpPresetId | null,
  toolName: string,
): boolean {
  if (!presetId) return true
  const spec: McpPresetSpec = MCP_PRESETS[presetId]
  if (spec.kind === 'local') return spec.offAtFirstTools?.includes(toolName) !== true
  const allowlist = DEFAULT_ACTIVE_TOOL_SETS[presetId]
  return !allowlist || allowlist.has(toolName)
}

/** Whether a tool of a curated preset only turns text into text, so that it starts at `always` */
export function isPresetTextOnlyTool(presetId: McpPresetId | null, toolName: string): boolean {
  if (!presetId) return false
  const spec: McpPresetSpec = MCP_PRESETS[presetId]
  return spec.kind === 'local' && spec.textOnlyTools?.includes(toolName) === true
}

/** Normalize an HTTP(S) URL to `<origin><pathname without trailing slash>` */
export function normalizePresetUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    const path = u.pathname.replace(/\/+$/, '')
    return `${u.origin.toLowerCase()}${path}`
  } catch {
    return null
  }
}

const NOTION_URL_NORM = normalizePresetUrl(MCP_PRESETS.notion.url)!
const CANVA_URL_NORM = normalizePresetUrl(MCP_PRESETS.canva.url)!

const RUNNER_COMMANDS = new Set(['npx', 'pnpx', 'bunx', 'npm', 'pnpm', 'yarn', 'bun'])

function commandBase(command: string): string {
  const base = basename(command.trim()).toLowerCase()
  return base.replace(/\.(cmd|exe|bat|ps1)$/i, '')
}

/** `uvx <package>`, `uvx --from <package> …`, `uv tool run <package>`, with any version pin */
function uvRunsPackage(command: string, args: readonly string[], pkgName: string): boolean {
  const base = commandBase(command)
  if (base === pkgName) return true
  if (base !== 'uvx' && base !== 'uv') return false
  return args.some((arg) => {
    const [name] = arg
      .trim()
      .toLowerCase()
      .split(/[@=<>~![]/)
    return name === pkgName
  })
}

function packageMatches(arg: string, pkgName: string): boolean {
  const lower = arg.trim().toLowerCase()
  return lower === pkgName || lower.startsWith(`${pkgName}@`)
}

function findPackageIndex(command: string, args: readonly string[], pkgName: string): number {
  const base = commandBase(command)
  if (base === pkgName) return -1
  if (!RUNNER_COMMANDS.has(base)) return -2
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ''
    if (packageMatches(a, pkgName)) return i
  }
  return -2
}

export interface PresetMatchTarget {
  kind: McpServerKind
  presetId?: McpPresetId | null
  url: string
  command: string
  args: readonly string[]
}

/**
 * Determine which curated preset a stored server matches by inspecting its
 * actual target URL or command+args. Returns null for custom servers and for
 * servers whose name collides with a preset without targeting the official endpoint.
 */
export function matchPresetOfServer(server: PresetMatchTarget): McpPresetId | null {
  if (server.kind === 'remote') {
    const norm = normalizePresetUrl(server.url)
    if (norm === NOTION_URL_NORM) return 'notion'
    if (norm === CANVA_URL_NORM) return 'canva'
    return null
  }
  if (server.kind === 'local') {
    if (findPackageIndex(server.command, server.args, 'korean-law-mcp') >= -1) {
      return 'korean-law'
    }
    if (uvRunsPackage(server.command, server.args, 'korean-report-hwpx')) {
      return 'korean-report-hwpx'
    }
    const kordocIdx = findPackageIndex(server.command, server.args, 'kordoc')
    if (kordocIdx >= -1) {
      const rest = kordocIdx === -1 ? server.args : server.args.slice(kordocIdx + 1)
      if (rest.some((a) => a.trim().toLowerCase() === 'mcp')) return 'kordoc'
    }
  }
  return null
}

/** Pick a unique MCP server name for a preset or built-in connector */
export function presetServerName(baseName: string, takenNames: Iterable<string>): string {
  return suggestServerName(baseName, takenNames)
}
