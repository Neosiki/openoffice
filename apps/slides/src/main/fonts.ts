/**
 * System font metrics (main process) — read real font files (face-reader.ts) and inject them
 * into pptx-render's OpentypeMetrics, replacing heuristic estimation for accurate line
 * wrapping/centering.
 *
 * Strategy (pragmatic):
 *   - At startup only scan directories to build a "normalized filename -> path" index
 *     (no font parsing; ~ms cost);
 *   - Lazily read and cache the matching file only when requested by (family, bold, italic), and
 *     of it no more than the tables that are needed: Korean fonts have 10MB and more;
 *   - In .ttc collection fonts (nearly all CJK fonts: macOS Hiragino, Windows Yu Gothic, etc.)
 *     pick a face by requested family from the name table;
 *   - Filename miss -> the families the installed font files declare (name table; a variable
 *     font's named instances too, e.g. Times New Roman -> times.ttf, Sitka Banner ->
 *     SitkaVF.ttf) -> aliases/style-less variants -> substitute by script
 *     (ja/ko/traditional-zh/serif/mono) with fonts guaranteed on this platform -> if all
 *     miss, return undefined (callers use heuristic metrics).
 */
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { eotToSfnt, partBytes, type EmbeddedFontFace, type Part } from '@genoffice/pptx-engine'
import { weightFaces, type WeightFace } from '@genoffice/font-metrics'
import { TEMPLATE_FONTS } from '@genoffice/ui/template-fonts'
import {
  OpentypeMetrics,
  HeuristicMetrics,
  faceExtent,
  verticalReader,
  boldStep,
  thickensPlain,
  hangulSpace,
  sfntTables,
  boldWidth,
  isWideChar,
  standInFaces,
  panoseSans,
  type BoldStep,
  type FontMetricsProvider,
  type GlyphOutline,
  type TextOutline,
  type OpentypeFontLike,
  type RunStyle,
} from '@genoffice/pptx-render'
import { classifyCjkScript, classifyCjkScriptByNameScript } from '../shared/cjk-script'
import { readFace, readTables, type Face } from './face-reader'
import { outlineReader, type OutlineReader } from './glyph-outlines'
import { scanFontDirs, type ScanTask } from './font-scan'
import { familyBeforeStyle, windowsNamesake, WINDOWS_FACES } from './windows-faces'
import {
  initShapedMetrics,
  shapedMeasure,
  shapedFamily,
  complexScriptOf,
  type ShapedPrefFace,
  gtMeasure,
  gtVersion,
} from './shaped-metrics'
import carlitoRegular from '@genoffice/ui/fonts/Carlito-Regular.ttf?asset'
import carlitoBold from '@genoffice/ui/fonts/Carlito-Bold.ttf?asset'
import carlitoItalic from '@genoffice/ui/fonts/Carlito-Italic.ttf?asset'
import carlitoBoldItalic from '@genoffice/ui/fonts/Carlito-BoldItalic.ttf?asset'

/** Fonts shipped with the app (metric substitutes for fonts most decks assume, e.g. Calibri→Carlito). */
const BUNDLED_FONTS: Record<string, string> = {
  'Carlito-Regular': carlitoRegular,
  'Carlito-Bold': carlitoBold,
  'Carlito-Italic': carlitoItalic,
  'Carlito-BoldItalic': carlitoBoldItalic,
}

const BUNDLED_PATHS = new Set(Object.values(BUNDLED_FONTS))

/**
 * User font store (downloaded catalog fonts + fonts installed via the in-app entry).
 * Injected by slides-main at startup (fonts.ts stays free of electron imports); invisible
 * to Chromium, so faces resolved from here get the same private FontFace treatment as
 * Office DFonts.
 */
let userFontDir: string | null = null
export function setUserFontDir(dir: string): void {
  userFontDir = dir
}
export function getUserFontDir(): string | null {
  return userFontDir
}

/**
 * The design templates' shared font set (@genoffice/ui/template-fonts): a second read-only
 * source beside the user store, never written to and invisible to Chromium the same way.
 * Indexed by the family list rather than file names: Space Grotesk ships a Bold file only,
 * and Playfair Display one variable file.
 * slides-main injects a resolver because the folder's location needs Electron's app facts.
 */
let templateFontDir: (() => string) | null = null
export function setTemplateFontDir(dir: (() => string) | null): void {
  templateFontDir = dir
}
export function getTemplateFontDir(): string | null {
  try {
    return templateFontDir?.() ?? null
  } catch {
    return null
  }
}

/** A template face's wght range as a CSS font-weight descriptor (variable files only). */
function templateWeightRange(path: string): { weight: string } | undefined {
  const dir = getTemplateFontDir()
  if (!dir || dirname(path) !== dir) return undefined
  const file = basename(path)
  for (const fam of TEMPLATE_FONTS) {
    const range = fam.faces.find((f) => f.file === file)?.variableWeight
    if (range) return { weight: `${range.min} ${range.max}` }
  }
  return undefined
}

/**
 * Document-embedded fonts (<p:embeddedFontLst> fntdata).
 * PowerPoint renders missing families with the embedded faces, so they slot into resolution
 * between an exact system hit and the alias/substitute chain. A face is unpacked when a layout
 * gets there, which one of an installed family never does, and stays on disk by the hash of its
 * part for the next time; the dir is private (Chromium can't see it), so drawing goes through
 * the same private FontFace channel as Office DFonts.
 *
 * They belong to the deck: two decks may each carry a subset of the same family, with the
 * letters each of them uses.
 */
const EMBEDDED_FONT_DIR = join(tmpdir(), 'genoffice-embedded-fonts')

interface PrivateFace {
  family: string
  bold: boolean
  italic: boolean
  path: string
  offset: number
  strikes?: true
  axis?: WeightOnAxis
}

/** Where a weight of a variable font ("Noto Sans KR DemiLight") stands on the font's axes */
interface WeightOnAxis {
  weight: number
  /** width in percent, when it is not the normal one */
  stretch?: number
}

/** The faces one deck brought along. */
export interface DeckFonts {
  /** norm(typeface) -> styleKey ('<bold><italic>') -> path of the font file, null where the part
   *  has none in it */
  readonly files: ReadonlyMap<string, ReadonlyMap<string, () => string | null>>
  /** id -> the ones its layouts have used so far */
  readonly used: Map<string, PrivateFace>
}

/** The faces a deck embeds, to be unpacked as they are asked for. */
export function deckFontsFrom(faces: EmbeddedFontFace[]): DeckFonts {
  const files = new Map<string, Map<string, () => string | null>>()
  for (const { typeface, style, part } of faces) {
    const key = norm(typeface)
    if (!key) continue
    const styleKey =
      (style === 'bold' || style === 'boldItalic' ? '1' : '0') +
      (style === 'italic' || style === 'boldItalic' ? '1' : '0')
    const perStyle = files.get(key) ?? new Map<string, () => string | null>()
    if (perStyle.has(styleKey)) continue
    let path: string | null | undefined
    files.set(
      key,
      perStyle.set(styleKey, () => (path === undefined ? (path = unpackedFont(part)) : path)),
    )
  }
  return { files, used: new Map() }
}

/** To be counted up when eotToSfnt makes another file of the same part */
const UNPACKING = '1'

/** The font file of an embedded part, from an earlier time if there is one. */
function unpackedFont(part: Part): string | null {
  let bytes: Uint8Array
  try {
    bytes = partBytes(part)
  } catch {
    // The file of the deck cannot be read just now; the slides are drawn without the font
    return null
  }
  const hash = createHash('sha256').update(UNPACKING).update(bytes).digest('hex').slice(0, 32)
  const path = join(EMBEDDED_FONT_DIR, `${hash}.ttf`)
  if (existsSync(path)) return path
  const sfnt = eotToSfnt(bytes)
  if (!sfnt) return null
  try {
    mkdirSync(EMBEDDED_FONT_DIR, { recursive: true })
    // Under its name it is taken for whole
    const draft = `${path}.${process.pid}`
    writeFileSync(draft, sfnt)
    renameSync(draft, path)
    return path
  } catch {
    // Another window may have been faster
    return existsSync(path) ? path : null
  }
}

function fontDirs(): string[] {
  switch (process.platform) {
    case 'darwin':
      return [
        '/System/Library/Fonts',
        '/System/Library/Fonts/Supplemental',
        '/Library/Fonts',
        join(homedir(), 'Library/Fonts'),
      ]
    case 'win32':
      return ['C:\\Windows\\Fonts', join(homedir(), 'AppData/Local/Microsoft/Windows/Fonts')]
    default:
      return [
        '/usr/share/fonts',
        '/usr/local/share/fonts',
        // fontconfig's per-user XDG dir: where desktop "install for this user" lands. Skipping
        // it makes those families invisible to metrics while Chromium (fontconfig) still draws
        // them, so a run following Latin text starts too early and CJK glyphs overlap.
        join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'fonts'),
        join(homedir(), '.fonts'),
      ]
  }
}

/**
 * Office-private font dirs. PowerPoint for Mac bundles the Windows core fonts (real
 * Calibri/YaHei/Verdana…) inside the app; PowerPoint renders with them, so metrics must
 * too or every substituted family drifts from the reference. Chromium cannot resolve
 * these by name — faces resolved from here are marked private and their bytes are served
 * to the renderer for FontFace registration (same file measures and draws).
 */
function officeFontDirs(): string[] {
  if (process.platform !== 'darwin') return []
  return ['Microsoft PowerPoint', 'Microsoft Word', 'Microsoft Excel'].map((app) =>
    join('/Applications', `${app}.app`, 'Contents/Resources/DFonts'),
  )
}

const APPLE_ASSETS_V2 = '/System/Library/AssetsV2'
const APPLE_FONT_SUBSETS =
  '/System/Library/PrivateFrameworks/FontServices.framework/Versions/A/Resources/Fonts/Subsets'

/**
 * Font asset catalogs under AssetsV2 (downloaded and OS-preinstalled), newest catalog
 * version first. The version suffix moves with macOS releases (macOS 26 downloads into
 * com_apple_MobileAsset_Font8 and leaves Font7 empty), so a hardcoded catalog silently
 * drops every downloadable face back to its stub subset.
 */
export function appleFontAssetRoots(assetsV2: string = APPLE_ASSETS_V2): string[] {
  const roots: Array<{ path: string; ver: number }> = []
  for (const base of [assetsV2, join(assetsV2, 'PreinstalledAssetsV2/InstallWithOs')]) {
    try {
      for (const d of readdirSync(base)) {
        const m = /^com_apple_MobileAsset_Font(\d+)$/.exec(d)
        if (m) roots.push({ path: join(base, d), ver: Number(m[1]) })
      }
    } catch {
      /* base absent */
    }
  }
  // Newer catalogs first; at equal version the user-downloaded root beats the preinstalled one
  return roots.sort((a, b) => b.ver - a.ver).map((r) => r.path)
}

/**
 * macOS on-demand font assets (CoreText downloadable fonts, e.g. NanumGothic): PowerPoint
 * renders with them but Chromium cannot resolve them by name — same private treatment as
 * Office DFonts. Materialized full downloads (AssetsV2) take precedence over the built-in
 * stub subsets: a stub carries only the glyphs that spell its own name (NanumGothic's maps
 * ~45 code points), so text measured against it falls to heuristic widths and draws in
 * fallback fonts. Both are read-only system paths and simply absent on other platforms.
 */
function appleFontAssetDirs(): string[] {
  if (process.platform !== 'darwin') return []
  const dirs: string[] = []
  for (const root of appleFontAssetRoots()) {
    try {
      for (const d of readdirSync(root)) dirs.push(join(root, d, 'AssetData'))
    } catch {
      /* asset root unreadable */
    }
  }
  dirs.push(APPLE_FONT_SUBSETS)
  return dirs
}

/** Office cloud-font store: <base>/<cache-id>/CloudFonts/<Family Name>/<numeric-id>.ttf — indexed by directory name. */
function cloudFontBase(): string | undefined {
  switch (process.platform) {
    case 'darwin':
      return join(homedir(), 'Library/Group Containers/UBF8T346G9.Office/FontCache')
    case 'win32':
      return join(homedir(), 'AppData/Local/Microsoft/FontCache')
    default:
      return undefined
  }
}

/** Directory scan budget; the FontCache readdir has stalled for minutes on some Macs */
const SCAN_DEADLINE_MS = 3000

/** Normalize: NFKC (full-width MS -> MS), lowercase, strip spaces/hyphens/underscores. */
function norm(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-_]/g, '')
}

// Japanese fonts: Windows families/filenames and macOS Hiragino serve as each other's fallback
const YU_GOTHIC = ['YuGothM', 'YuGothB', 'YuGothR', 'YuGothic']
const YU_MINCHO = ['YuMin', 'YuMinDB', 'YuMincho']
const MEIRYO = ['Meiryo']
const MS_GOTHIC = ['MSGothic']
const MS_MINCHO = ['MSMincho']
// Base name first: combined with style suffixes (bold -> w6 / regular -> w3) to pick the file
// by weight; the full name with W3 is the fallback (index key = normalized filename)
const HIRAGINO_SANS = ['ヒラギノ角ゴシック', 'ヒラギノ角ゴシック W3']
const HIRAGINO_MINCHO = ['ヒラギノ明朝 ProN']

/** Whether names no family has are taken as PowerPoint for Windows takes them (windows-faces.ts). */
const WINDOWS = process.platform === 'win32'

/** Where that has its own idea of what a name stands for, there is no other name to it. */
const unlessWindows = (...names: string[]): string[] => (WINDOWS ? [] : names)

/** Common font-name aliases (localized name <-> English family <-> actual filename); keys match via norm. */
const ALIASES: Record<string, string[]> = {
  宋体: ['SimSun', 'Songti'],
  黑体: ['SimHei', 'Heiti SC'],
  微软雅黑: ['Microsoft YaHei', 'MSYH'],
  // the English name has no file of its own here; msyh.ttc is indexed as MSYH (probe: Latin
  // text in "Microsoft YaHei" fell to Calibri, 15% narrower than PowerPoint)
  'microsoft yahei': ['MSYH', '微软雅黑'],
  楷体: ['KaiTi', 'Kaiti SC'],
  仿宋: ['FangSong', 'STFangsong'],
  helvetica: ['Arial'],
  'helvetica neue': unlessWindows('Arial'),
  'arial rounded mt bold': ['Arial Rounded Bold'],
  calibri: ['Carlito', 'Arial'],
  'calibri light': ['Carlito', 'Arial'],
  // PowerPoint for Mac substitutes the Windows-only Lucida Sans family with Lucida Grande
  'lucida sans unicode': ['Lucida Grande', 'Arial'],
  'lucida sans': ['Lucida Grande', 'Arial'],
  // —— Japanese ——
  'yu gothic': [...YU_GOTHIC, ...HIRAGINO_SANS],
  // Yu Gothic UI faces live inside YuGothM/YuGothB.ttc (like Meiryo UI in meiryo.ttc);
  // the origKey bonus in rankFaces picks them out of the alias target's collection
  'yu gothic ui': [...YU_GOTHIC, ...HIRAGINO_SANS],
  游ゴシック: [...YU_GOTHIC, ...HIRAGINO_SANS],
  游ゴシック体: [...YU_GOTHIC, ...HIRAGINO_SANS],
  'yu mincho': [...YU_MINCHO, ...HIRAGINO_MINCHO],
  游明朝: [...YU_MINCHO, ...HIRAGINO_MINCHO],
  meiryo: [...MEIRYO, ...HIRAGINO_SANS],
  メイリオ: [...MEIRYO, ...HIRAGINO_SANS],
  // Meiryo UI is a face inside meiryo.ttc/meiryob.ttc (narrower kana than Meiryo); the
  // origKey bonus in rankFaces picks the UI face out of the alias target's collection
  'meiryo ui': [...MEIRYO, ...HIRAGINO_SANS],
  'ms gothic': [...MS_GOTHIC, ...HIRAGINO_SANS],
  'ms pgothic': [...MS_GOTHIC, ...HIRAGINO_SANS],
  'ms ui gothic': [...MS_GOTHIC, ...HIRAGINO_SANS],
  'ms ゴシック': [...MS_GOTHIC, ...HIRAGINO_SANS],
  'ms pゴシック': [...MS_GOTHIC, ...HIRAGINO_SANS],
  'ms mincho': [...MS_MINCHO, ...HIRAGINO_MINCHO],
  'ms pmincho': [...MS_MINCHO, ...HIRAGINO_MINCHO],
  'ms 明朝': [...MS_MINCHO, ...HIRAGINO_MINCHO],
  'ms p明朝': [...MS_MINCHO, ...HIRAGINO_MINCHO],
  'hiragino sans': HIRAGINO_SANS,
  'hiragino kaku gothic pron': HIRAGINO_SANS,
  'hiragino kaku gothic pro': HIRAGINO_SANS,
  ヒラギノ角ゴシック: HIRAGINO_SANS,
  'hiragino mincho pron': HIRAGINO_MINCHO,
  'hiragino mincho pro': HIRAGINO_MINCHO,
  ヒラギノ明朝: HIRAGINO_MINCHO,
  // —— Korean ——
  'malgun gothic': ['Malgun', 'MalgunBD'],
  '맑은 고딕': ['Malgun Gothic', 'Malgun'],
  바탕: ['Batang'],
  바탕체: ['Batang'],
  batangche: ['Batang'],
  gungsuh: ['Batang'],
  궁서: ['Batang'],
  굴림: ['Gulim'],
  gulimche: ['Gulim'],
  dotum: ['Gulim'],
  돋움: ['Gulim'],
  // Hangul-localized Nanum names (Google-Slides exports carry both spellings in one deck;
  // the alias keeps them on the same downloadable NanumGothic asset instead of a substitute)
  나눔고딕: ['NanumGothic'],
  나눔바른고딕: ['NanumBarunGothic', ...unlessWindows('NanumGothic')],
  나눔명조: ['NanumMyeongjo'],
  나눔스퀘어: ['NanumSquare', ...unlessWindows('NanumGothic')],
  // —— Traditional Chinese ——
  'microsoft jhenghei': ['MSJH'],
  微軟正黑體: ['Microsoft JhengHei', 'MSJH'],
  pmingliu: ['MingLiU'],
  新細明體: ['PMingLiU', 'MingLiU'],
  細明體: ['MingLiU'],
  'dfkai-sb': ['KaiU', 'BiauKai'],
  標楷體: ['DFKai-SB', 'KaiU', 'BiauKai'],
  'pingfang tc': ['PingFang'],
  'pingfang sc': ['PingFang'],
  'heiti tc': ['STHeiti Light', 'STHeiti Medium'],
  'heiti sc': ['STHeiti Light', 'STHeiti Medium'],
  'songti tc': ['Songti'],
  'songti sc': ['Songti'],
  宋體: ['Songti', 'PMingLiU', 'MingLiU'],
}
const ALIAS_MAP = new Map(Object.entries(ALIASES).map(([k, v]) => [norm(k), v]))
const aliasesOf = (family: string): string[] => ALIAS_MAP.get(norm(family)) ?? []

/**
 * Substitution for missing fonts (aligned with PowerPoint's font substitution): first classify
 * script by family name (ja/ko/traditional-zh) and substitute a same-script font guaranteed on
 * this platform; non-CJK substitutes by serif/mono/sans class. The key point is that the
 * substitution result is used for both measuring and drawing (displayFamily is passed through
 * to the renderer), so both sides always use the same font file — otherwise the width gap
 * between "heuristic estimate + browser-chosen fallback drawing" pushes later runs onto
 * earlier text.
 */
const SERIF_RE =
  /serif|roman|garamond|georgia|playfair|didot|bodoni|baskerville|caslon|palatino|antiqua|minion|lora|merriweather|crimson|spectral|charter|literata|song|songti|宋|mincho|明朝|ming|batang|바탕|myeongjo|명조|gungsuh|궁서|細明|標楷|儷宋/i
const MONO_RE = /mono|courier|consolas|menlo|monaco|code|typewriter/i
/** Bullet glyphs Arial (WGL4) covers: • ■ □ ▪ ▫ ▲ ► ▼ ◄ ◊ ○ ● ◘ ◙ */
const SYMBOL_BULLET_GLYPH_RE = /^[•■□▪▫▲►▼◄◊○●◘◙]+$/

// PowerPoint for Mac substitutes EVERY unresolvable family with Calibri regardless of its
// apparent class — probe decks with fake serif ("Qqzgaramond") / mono ("Zxqvwt Mono Courier")
// names all export as Calibri (pdffonts on problem/weight-suffix-probe*.pptx). The class
// chains stay as fallbacks for machines without Office fonts or bundled Carlito.
const SUBSTITUTES: Record<'serif' | 'sans' | 'mono', string[]> = {
  serif: ['Calibri', 'Georgia', 'Times New Roman'],
  sans: ['Calibri', 'Arial', 'Verdana'],
  mono: ['Calibri', 'Courier New'],
}

function classifyFamily(family: string): 'serif' | 'sans' | 'mono' {
  if (MONO_RE.test(family)) return 'mono'
  if (SERIF_RE.test(family)) return 'serif'
  return 'sans'
}

/**
 * Trailing weight token of a "Family Weight" sub-family request ("Apercu Light",
 * "페이퍼로지 4 Regular", "Montserrat SemiBold"). PowerPoint resolves these through the base
 * family's faces when the full name has no file of its own (probe: "Avenir Light" renders
 * as the real Avenir-Light face). bold/italic stay out — those arrive as rPr flags.
 */
const WEIGHT_SUFFIX_RE =
  /\s+(?:\d+\s+)?(?:(?:ultra|extra|semi|demi)[- ]?(?:light|bold)|thin|hairline|extralight|ultralight|light|semilight|book|roman|regular|normal|medium|semibold|demibold|extrabold|ultrabold|black|heavy)$/i

function baseFamilyOf(family: string): string | undefined {
  const m = WEIGHT_SUFFIX_RE.exec(family.trim())
  const base = m ? family.trim().slice(0, m.index).trim() : ''
  return base || undefined
}

/** OS/2 usWeightClass the request's trailing weight token asks for (400 = regular). */
const WEIGHT_TARGETS: Array<[RegExp, number]> = [
  [/thin|hairline/i, 100],
  [/(?:ultra|extra)[- ]?light/i, 200],
  [/semi[- ]?light/i, 350],
  [/light/i, 300],
  [/book|roman|regular|normal/i, 400],
  [/medium/i, 500],
  [/(?:semi|demi)[- ]?bold/i, 600],
  [/(?:ultra|extra)[- ]?bold/i, 800],
  [/black|heavy/i, 900],
]
function weightTargetOf(family: string): number | undefined {
  const m = WEIGHT_SUFFIX_RE.exec(family.trim())
  if (!m) return undefined
  const suffix = family.trim().slice(m.index)
  for (const [re, w] of WEIGHT_TARGETS) if (re.test(suffix)) return w
  return undefined
}
/** A plain trailing " Bold" — kept out of WEIGHT_SUFFIX_RE (see the FontFace path's use). */
const BOLD_NAME_RE = /\S\s+bold\s*$/i

/** The weight and slant a face itself carries (OS/2 usWeightClass ≥ 600, post italicAngle). */
function faceStyleOf({ tables }: Face): { bold: boolean; italic: boolean } {
  return {
    bold: (tables.os2?.usWeightClass ?? 0) >= 600,
    italic: Math.abs(tables.post?.italicAngle ?? 0) > 0.01,
  }
}

// PowerPoint substitutes a missing font by the run's declared language/charset, not by
// classifying the font name (see TextRun.fontScriptHint): prod_079's JP-named font with
// charset=134 renders with Microsoft YaHei; prod_043's altLang="ko-KR" runs get Malgun.
function substitutesFor(
  family: string,
  substScript?: 'ja' | 'ko' | 'sc' | 'tc',
  latinOnly?: boolean,
): string[] {
  if (WINDOWS) {
    // The language of East Asian text comes along as a character set. Without either its script
    // has to be told from the name, for the letters: what the Latin face lacks another one has
    const set = substScript ?? (latinOnly ? undefined : classifyCjkScript(family))
    return set ? WINDOWS_FACES[set] : SUBSTITUTES.sans
  }
  // Latin-only text takes a CJK substitute only when the requested family declares it — a
  // CJK-lettered name (or the run's @charset, arriving as substScript) — not off romanized
  // keywords: PowerPoint sets prod_026's "ISO 45001" in missing NanumSquareExtraBold in
  // Calibri, but prod_064's digits in missing 함초롬돋움 in Malgun
  const script =
    substScript ?? (latinOnly ? classifyCjkScriptByNameScript(family) : classifyCjkScript(family))
  if (!script) return SUBSTITUTES[classifyFamily(family)]
  const serif = SERIF_RE.test(family)
  const mac = process.platform === 'darwin'
  switch (script) {
    case 'sc':
      // Office-bundled YaHei first (msyh.ttc in DFonts) to mirror PPT's pick
      return serif
        ? mac
          ? ['Songti SC', 'SimSun']
          : ['SimSun']
        : mac
          ? ['Microsoft YaHei', 'PingFang SC', 'Heiti SC']
          : ['Microsoft YaHei', 'DengXian', 'SimSun']
    case 'ja':
      return serif
        ? mac
          ? ['Hiragino Mincho ProN']
          : ['Yu Mincho', 'MS Mincho']
        : mac
          ? // PowerPoint for Mac substitutes missing JP faces with Yu Gothic (probe: BIZ UDPGothic /
            // Noto Sans KR / NanumSquare JP lines land on Yu Gothic widths; Hiragino ran 9% wide)
            ['Yu Gothic', 'Hiragino Sans']
          : ['Yu Gothic', 'Meiryo', 'MS Gothic']
    case 'ko':
      // mac chains start with the Office-bundled faces to mirror the renderer's KO_SANS/
      // KO_SERIF draw chains — measuring Apple SD Gothic Neo while drawing the private
      // Malgun FontFace swallowed word spaces on unknown KR vendor fonts
      return serif
        ? mac
          ? ['Batang', 'AppleMyungjo', 'Apple SD Gothic Neo']
          : ['Batang', 'Malgun Gothic']
        : mac
          ? ['Malgun Gothic', 'Apple SD Gothic Neo', 'AppleGothic']
          : ['Malgun Gothic', 'Gulim']
    case 'tc':
      return serif
        ? mac
          ? ['Songti TC']
          : ['PMingLiU', 'Microsoft JhengHei']
        : mac
          ? ['PingFang TC', 'Heiti TC', 'Songti TC']
          : ['Microsoft JhengHei']
  }
}

/** Metadata for one face in a ttc/ttf (name table), used to pick a face by requested family/style. */
interface FaceInfo {
  /** Position of the offset table within the file (0 for non-ttc) */
  offset: number
  /** Family name for drawing: prefer the ASCII English name (resolvable by CSS by name) */
  display: string
  /** Normalized set of family names (name 1/16, including localized names) */
  famKeys: string[]
  /** Those of name 1: the families Windows programs list, of up to four styles each */
  winKeys: string[]
  /** What Windows calls the face itself ("Arial Bold"), in lower case; nothing for one with CFF
   *  outlines, which goes by its PostScript name there */
  fullNames: string[]
  /** Family + subfamily concatenation (normalized), used for style picks like bold/W6 */
  styleText: string
  /** OS/2 usWeightClass (name-independent weight evidence for ranking) */
  weight?: number
  /** The file has pictures of the letters for small sizes (STRIKE_TABLES) */
  strikes?: true
}

function readNameStrings(buf: Buffer): {
  families: string[]
  winFamilies: string[]
  subfamilies: string[]
  fullNames: string[]
} {
  const families: string[] = []
  const winFamilies: string[] = []
  const subfamilies: string[] = []
  const fullNames: string[] = []
  const count = buf.readUInt16BE(2)
  const strBase = buf.readUInt16BE(4)
  for (let i = 0; i < count; i++) {
    const r = 6 + 12 * i
    const platform = buf.readUInt16BE(r)
    const encoding = buf.readUInt16BE(r + 2)
    const nameId = buf.readUInt16BE(r + 6)
    if (![1, 2, 4, 16, 17].includes(nameId)) continue
    const len = buf.readUInt16BE(r + 8)
    const off = strBase + buf.readUInt16BE(r + 10)
    if (off + len > buf.length) continue
    let s: string
    if (platform === 0 || platform === 3) {
      s = Buffer.from(buf.subarray(off, off + len))
        .swap16()
        .toString('utf16le')
    } else if (platform === 1 && encoding === 0) {
      s = buf.toString('latin1', off, off + len)
    } else {
      continue // Mac-platform non-Roman encodings (legacy Korean/Chinese codepages) cannot be decoded; skip
    }
    if (!s) continue
    if (nameId === 4) {
      fullNames.push(s.toLowerCase())
      continue
    }
    const list = nameId === 1 || nameId === 16 ? families : subfamilies
    if (!list.includes(s)) list.push(s)
    if (nameId === 1) winFamilies.push(s)
  }
  return { families, winFamilies, subfamilies, fullNames }
}

/** The faces of a font file, from their table directories, names and weights alone. */
function readFaceDir(path: string): FaceInfo[] {
  const fd = openSync(path, 'r')
  try {
    return fontFaceOffsets(fd).map((offset) => faceInfo(fd, offset))
  } finally {
    closeSync(fd)
  }
}

function faceInfo(fd: number, offset: number): FaceInfo {
  let names: ReturnType<typeof readNameStrings> = {
    families: [],
    winFamilies: [],
    subfamilies: [],
    fullNames: [],
  }
  let weight: number | undefined
  let strikes = false
  let cff = false
  try {
    const numTables = readAt(fd, offset + 4, 2)!.readUInt16BE(0)
    const dir = readAt(fd, offset + 12, 16 * numTables)!
    for (let e = 0; e < dir.length; e += 16) {
      const tag = dir.toString('latin1', e, e + 4)
      const at = dir.readUInt32BE(e + 8)
      if (tag === 'name') names = readNameStrings(readAt(fd, at, dir.readUInt32BE(e + 12))!)
      else if (tag === 'EBLC') strikes = true
      else if (tag === 'CFF ' || tag === 'CFF2') cff = true
      else if (tag === 'OS/2') {
        // usWeightClass: name records can be missing/undecodable (cloud numeric files),
        // so face ranking needs the weight straight from the table
        const w = readAt(fd, at + 4, 2)!.readUInt16BE(0)
        if (w >= 1 && w <= 1000) weight = w
      }
    }
  } catch {
    /* Even if the name table is unreadable, the face itself may be read */
  }
  const { families, winFamilies, subfamilies, fullNames } = names
  const ascii = families.find((f) => /^[\x20-\x7e]+$/.test(f))
  return {
    offset,
    display: ascii ?? families[0] ?? '',
    famKeys: families.map(norm),
    winKeys: winFamilies.map(norm),
    fullNames: cff ? [] : fullNames,
    styleText: norm([...families, ...subfamilies].join(' ')),
    ...(weight != null ? { weight } : {}),
    ...(strikes ? { strikes } : {}),
  }
}

// ── Family-name index over installed files ─────────────────────────────
// A family resolves by its file name first (trebuc.ttf -> Trebuchet MS), which is why the
// registry keeps a normalized-filename index. Many installed families have no such file
// name, though — Times New Roman ships as times.ttf, Comic Sans MS as comic.ttf, and the
// OS enumerates a face's family with trailing style/width words dropped (the name table's
// "A2Z 1 Thin"/"Paperlogy 4 Regular" is listed as "A2Z 1"/"Paperlogy 4", "Barlow Condensed"
// as "Barlow"). Treated as missing, those fonts would fall to the substitute chain and the
// canvas would draw Calibri for a font the PC has. The index below keys every installed
// face by the family spellings its own name table declares (both as written and in the OS
// form), so the file-name miss can still find the real file.

/** One bounded read of an open font file; null on a short read. */
function readAt(fd: number, pos: number, len: number): Buffer | null {
  const buf = Buffer.alloc(len)
  return readSync(fd, buf, 0, len, pos) === len ? buf : null
}

/** Face offset-table positions in an open font file ([0] for plain sfnt, <=64 faces for .ttc). */
function fontFaceOffsets(fd: number): number[] {
  const head = readAt(fd, 0, 4)
  if (!head || head.readUInt32BE(0) !== 0x74746366 /* 'ttcf' */) return [0]
  const count = readAt(fd, 8, 4)?.readUInt32BE(0) ?? 0
  if (count <= 0 || count > 64) return []
  const dir = readAt(fd, 12, 4 * count)
  if (!dir) return []
  return Array.from({ length: count }, (_, i) => dir.readUInt32BE(4 * i))
}

/** Every decodable name-table record, keyed by name ID (Windows/Unicode and Mac Roman only). */
function readNameIds(buf: Buffer): Map<number, string[]> {
  const out = new Map<number, string[]>()
  if (buf.length < 6) return out
  const count = buf.readUInt16BE(2)
  const strBase = buf.readUInt16BE(4)
  for (let i = 0; i < count; i++) {
    const r = 6 + 12 * i
    if (r + 12 > buf.length) break
    const platform = buf.readUInt16BE(r)
    const encoding = buf.readUInt16BE(r + 2)
    const nameId = buf.readUInt16BE(r + 6)
    const len = buf.readUInt16BE(r + 8)
    const off = strBase + buf.readUInt16BE(r + 10)
    if (off + len > buf.length) continue
    let s: string
    if (platform === 0 || platform === 3) {
      s = Buffer.from(buf.subarray(off, off + len))
        .swap16()
        .toString('utf16le')
    } else if (platform === 1 && encoding === 0) {
      s = buf.toString('latin1', off, off + len)
    } else {
      continue // Mac-platform non-Roman encodings cannot be decoded; skip
    }
    if (!s) continue
    const list = out.get(nameId)
    if (!list) out.set(nameId, [s])
    else if (!list.includes(s)) list.push(s)
  }
  return out
}

/**
 * Named-instance subfamily names declared by an fvar table (a variable font's optical-size
 * or weight instances: "Banner", "Regular Display", …), resolved through the name table.
 * Exported for tests.
 */
export function fvarInstanceNames(
  fvar: Buffer,
  nameOf: (id: number) => string | undefined,
): string[] {
  if (fvar.length < 16) return []
  const axesArrayOffset = fvar.readUInt16BE(4)
  const axisCount = fvar.readUInt16BE(8)
  const axisSize = fvar.readUInt16BE(10)
  const instanceCount = fvar.readUInt16BE(12)
  const instanceSize = fvar.readUInt16BE(14)
  if (
    axisCount === 0 ||
    axisCount > 64 ||
    axisSize < 20 ||
    instanceCount === 0 ||
    instanceCount > 256 ||
    instanceSize < 4 + 4 * axisCount ||
    axesArrayOffset + axisCount * axisSize + instanceCount * instanceSize > fvar.length
  )
    return []
  const out: string[] = []
  const base = axesArrayOffset + axisCount * axisSize
  for (let i = 0; i < instanceCount; i++) {
    const name = nameOf(fvar.readUInt16BE(base + i * instanceSize))
    if (name && !out.includes(name)) out.push(name)
  }
  return out
}

/** Family/subfamily spellings and fvar named instances of one face, via bounded reads of the
 *  table directory, name table and fvar table only: CJK collections run 100MB+. */
function readFaceFamilyNames(
  fd: number,
  offset: number,
): {
  families: string[]
  winFamilies: string[]
  subfamilies: string[]
  typographic: string[]
  instances: string[]
  weights: WeightFace[]
} | null {
  const head = readAt(fd, offset, 12)
  if (!head) return null
  const numTables = head.readUInt16BE(4)
  if (numTables === 0 || numTables > 64) return null
  const dir = readAt(fd, offset + 12, 16 * numTables)
  if (!dir) return null
  let nameTable: Buffer | null = null
  let fvar: Buffer | null = null
  for (let t = 0; t < numTables; t++) {
    const tag = dir.toString('latin1', 16 * t, 16 * t + 4)
    const len = dir.readUInt32BE(16 * t + 12)
    if (tag === 'name' && len >= 6 && len <= 1 << 20) {
      nameTable = readAt(fd, dir.readUInt32BE(16 * t + 8), len)
    } else if (tag === 'fvar' && len >= 16 && len <= 1 << 16) {
      fvar = readAt(fd, dir.readUInt32BE(16 * t + 8), len)
    }
  }
  if (!nameTable) return null
  const ids = readNameIds(nameTable)
  const families = [...(ids.get(1) ?? []), ...(ids.get(16) ?? [])]
  if (!families.length) return null
  return {
    families,
    winFamilies: ids.get(1) ?? [],
    subfamilies: [...(ids.get(2) ?? []), ...(ids.get(17) ?? [])],
    typographic: ids.get(16) ?? [],
    instances: fvar ? fvarInstanceNames(fvar, (id) => ids.get(id)?.[0]) : [],
    weights: fvar ? weightFaces(nameTable, null, fvar) : [],
  }
}

/** A style/weight/width word on its own, as the OS's family model treats it. */
const STYLE_WORD_SOURCE =
  '(?:(?:extra|ultra|semi|demi)[\\s-]?)?(?:thin|hairline|light|regular|normal|book|roman|medium|bold|heavy|black|italic|oblique|condensed|extended|narrow|expanded|compressed|wide)'
/** Same words inside a larger string, for osFamilyKeys' removal walk. */
const STYLE_TOKEN = new RegExp(STYLE_WORD_SOURCE, 'gi')
const STYLE_WORD = new RegExp(`^${STYLE_WORD_SOURCE}$`, 'i')

/** Normalized keys a declared family spelling answers to: as written, then with the style
 *  words the OS drops removed (one or several, each removal's result included). */
function osFamilyKeys(family: string): string[] {
  const keys = new Set<string>()
  const add = (name: string) => {
    const key = norm(name)
    if (key) keys.add(key)
  }
  add(family)
  const strip = (name: string, depth: number): void => {
    if (depth >= 3) return
    for (const m of name.matchAll(STYLE_TOKEN)) {
      const start = m.index
      const end = start + m[0].length
      const before = name.slice(0, start)
      const after = name.slice(end)
      // Whole words only: a style word inside a longer word never counts
      if (!(before === '' || /[\s-]$/.test(before)) || !(after === '' || /^[\s-]/.test(after)))
        continue
      const next = (before + after).trim()
      if (!next) continue
      const key = norm(next)
      if (keys.has(key)) continue
      add(next)
      strip(next, depth + 1)
    }
  }
  strip(family, 0)
  return [...keys]
}

/**
 * Normalized keys for one of a variable font's named instances: the OS lists an instance as
 * its own family, named "<typographic family> <instance name minus its style words>"
 * ("Sitka" + "Banner Semibold" → "Sitka Banner", "Segoe UI Variable" + "Regular Display" →
 * "Segoe UI Variable Display"). Exported for tests.
 */
export function instanceFamilyKeys(family: string, instance: string): string[] {
  const kept = instance
    .split(/[\s-]+/)
    .filter((word) => word && !STYLE_WORD.test(word))
    .join(' ')
  if (!kept) return []
  return osFamilyKeys(`${family.trim()} ${kept}`)
}

/**
 * The family the drawing side should use for a hit. When the face's own family is the
 * requested family plus style words the OS drops, the requested spelling wins: Chromium
 * resolves what the OS enumerates ("Rage"), not the face's inner spelling ("Rage Italic",
 * which CSS cannot resolve, so the canvas would fall to the next stack entry while the
 * metrics used the face). Alias hits keep the face's own family (Calibri → Carlito is
 * served as a FontFace under "Carlito"). Exported for tests.
 */
export function displayFamilyFor(requested: string, faceFamily: string): string {
  if (!faceFamily) return requested
  if (norm(faceFamily) === norm(requested)) return faceFamily
  return osFamilyKeys(faceFamily).includes(norm(requested)) ? requested : faceFamily
}
/** Pictures of the letters for small sizes. The page would set text by their whole pixels. */
const STRIKE_TABLES: ReadonlySet<string> = new Set(['EBDT', 'EBLC', 'EBSC'])

/** Extract a single face from a ttc into a standalone sfnt (rewrite the table directory, copy table data by original offset).
 *  With `drop` the tables it names are left out, and empty ones: Chromium turns a font down for those. */
function extractFace(buf: Buffer, offset: number, drop?: ReadonlySet<string>): ArrayBuffer {
  const isTtc = buf.toString('ascii', 0, 4) === 'ttcf'
  if (!isTtc && !drop) {
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
  }
  const faceOff = isTtc ? offset : 0
  const numTables = buf.readUInt16BE(faceOff + 4)
  const entries: Array<{ dirPos: number; tOff: number; tLen: number; newOff: number }> = []
  for (let t = 0; t < numTables; t++) {
    const e = faceOff + 12 + 16 * t
    if (drop && (drop.has(buf.toString('ascii', e, e + 4)) || !buf.readUInt32BE(e + 12))) continue
    entries.push({
      dirPos: e,
      tOff: buf.readUInt32BE(e + 8),
      tLen: buf.readUInt32BE(e + 12),
      newOff: 0,
    })
  }
  if (!isTtc && entries.length === numTables) return extractFace(buf, offset)
  let total = 12 + 16 * entries.length
  for (const e of entries) {
    e.newOff = total
    total += (e.tLen + 3) & ~3
  }
  const out = Buffer.alloc(total)
  buf.copy(out, 0, faceOff, faceOff + 4)
  out.writeUInt16BE(entries.length, 4)
  const pow = 2 ** Math.floor(Math.log2(entries.length || 1))
  out.writeUInt16BE(pow * 16, 6)
  out.writeUInt16BE(Math.log2(pow), 8)
  out.writeUInt16BE(entries.length * 16 - pow * 16, 10)
  for (let t = 0; t < entries.length; t++) {
    const e = entries[t]!
    buf.copy(out, 12 + 16 * t, e.dirPos, e.dirPos + 8)
    out.writeUInt32BE(e.newOff, 12 + 16 * t + 8)
    out.writeUInt32BE(e.tLen, 12 + 16 * t + 12)
    buf.copy(out, e.newOff, e.tOff, e.tOff + e.tLen)
  }
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer
}

/** The bytes Chromium turns a font down for though it draws as well without them, put right. */
function withoutFaults(sfnt: ArrayBuffer): ArrayBuffer {
  try {
    const dv = new DataView(sfnt)
    const at = sfntTables(dv, 0)
    const [cff, cmap, maxp, kern] = ['CFF ', 'cmap', 'maxp', 'kern'].map((tag) => at.get(tag))
    if (cff !== undefined) nameInAscii(dv, cff)
    if (cmap !== undefined && maxp !== undefined) tidyCmap(dv, cmap, dv.getUint16(maxp + 4))
    if (kern !== undefined) fitKern(dv, kern)
  } catch {
    /* a table that ends early: the page will say so */
  }
  return sfnt
}

/**
 * The kerning pairs may not say they are longer than they are. The fonts of an education office that
 * many Korean schools use (강원교육모두 OTF…) say 65512 bytes for 6638.
 */
function fitKern(dv: DataView, kern: number): void {
  if (dv.getUint16(kern) !== 0 || dv.getUint16(kern + 2) !== 1) return
  const pairs = kern + 4
  const length = 14 + 6 * dv.getUint16(pairs + 6)
  const isFormat0 = dv.getUint8(pairs + 4) === 0
  if (isFormat0 && dv.getUint16(pairs + 2) > length) dv.setUint16(pairs + 2, length)
}

/** The name inside CFF outlines may only have ASCII letters, and none of a few signs. Those of many
 *  Korean fonts have others. Nothing draws by that name. */
function nameInAscii(dv: DataView, cff: number): void {
  // The Name INDEX comes right after the header: count, offset size, offsets, names
  const index = cff + dv.getUint8(cff + 2)
  const count = dv.getUint16(index)
  const size = dv.getUint8(index + 2)
  const offset = (n: number): number => {
    let v = 0
    for (let k = 0; k < size; k++) v = v * 256 + dv.getUint8(index + 3 + n * size + k)
    return v
  }
  const names = index + 2 + size * (count + 1)
  for (let at = names + offset(0); at < names + offset(count); at++) {
    const c = dv.getUint8(at)
    if (c < 33 || c > 126 || '[](){}<>/%'.includes(String.fromCharCode(c))) dv.setUint8(at, 0x2d)
  }
}

/**
 * A character map has to be without a language, and may not name a glyph the font does not have.
 * Hanyang's fonts (HY헤드라인M, HY견고딕…) and New Gulim end theirs with glyph 65535; some of the
 * fonts of Office have a language.
 */
function tidyCmap(dv: DataView, cmap: number, glyphs: number): void {
  for (let i = 0; i < dv.getUint16(cmap + 2); i++) {
    const map = cmap + dv.getUint32(cmap + 4 + 8 * i + 4)
    const format = dv.getUint16(map)
    if (format >= 8) {
      if (format !== 14) dv.setUint32(map + 8, 0)
      continue
    }
    dv.setUint16(map + 4, 0)
    if (format !== 4) continue
    const end = map + dv.getUint16(map + 2)
    const segments = dv.getUint16(map + 6)
    const [ends, starts, deltas, offsets] = [
      14,
      16 + segments,
      16 + 2 * segments,
      16 + 3 * segments,
    ]
    for (let k = 0; k < segments; k += 2) {
      const first = dv.getUint16(map + starts + k)
      const last = dv.getUint16(map + ends + k)
      const delta = dv.getUint16(map + deltas + k)
      const list = map + offsets + k + dv.getUint16(map + offsets + k)
      if (list === map + offsets + k) {
        if (first === last && ((first + delta) & 0xffff) >= glyphs)
          dv.setUint16(map + deltas + k, -first & 0xffff)
        continue
      }
      for (let code = first; code <= last; code++) {
        const entry = list + 2 * (code - first)
        if (entry + 2 > end) break
        const glyph = dv.getUint16(entry)
        if (glyph && ((glyph + delta) & 0xffff) >= glyphs) dv.setUint16(entry, 0)
      }
    }
  }
}

function rankFaces(
  faces: FaceInfo[],
  wantKey: string,
  style: RunStyle,
  origKey?: string,
  /** Weight named in the REQUEST ("Montserrat SemiBold" → 600, word-boundary parsed by the
   *  caller — the bold flag stays false on such runs); absent = the rPr bold flag decides. */
  requestWeight?: number,
): FaceInfo[] {
  const reqTarget = requestWeight ?? (style.bold ? 700 : 400)
  const styleKeys =
    style.bold && style.italic
      ? ['bolditalic']
      : style.bold
        ? ['bold', 'w6']
        : style.italic
          ? ['italic', 'oblique']
          : ['regular', 'w3', 'medium']
  // Style keywords the request did NOT ask for: without a penalty, "Bold Italic" matches the
  // 'bold' substring and ties with the true Bold face, and cloud dirs (numeric filenames) can
  // sort the italic file first — a bold request then lands on Bold Italic.
  const avoidKeys = [
    ...(style.italic ? [] : ['italic', 'oblique']),
    // 'semibold'/'extrabold' contain 'bold': a heavy weight-suffix request must not
    // penalize exactly the faces it asks for
    ...(style.bold || reqTarget >= 500 ? [] : ['bold']),
  ]
  // origKey: an alias candidate may open a ttc that also carries the exact requested face
  // (request "Meiryo UI" -> alias "Meiryo" -> meiryo.ttc, which has both) — exact match wins.
  // Sub-family faces (Poppins Light) still match exactly through their typographic family
  // (name 16 = "Poppins"), so a famKey extending origKey costs a point and the plain face wins.
  const score = (f: FaceInfo) =>
    (f.display.startsWith('.') ? -4 : 0) +
    (origKey && f.famKeys.some((k) => k === origKey) ? 4 : 0) -
    (origKey && f.famKeys.some((k) => k !== origKey && k.startsWith(origKey)) ? 1 : 0) +
    // Weight-stripped base-family lookups (wantKey "avenir" for request "Avenir Light"):
    // the sub-family face announces the full name in family+subfamily, the plain face doesn't
    (origKey && origKey !== wantKey && f.styleText.includes(origKey) ? 3 : 0) +
    (f.famKeys.some((k) => k === wantKey || k.startsWith(wantKey)) ? 2 : 0) +
    (styleKeys.some((s) => f.styleText.includes(s)) ? 1 : 0) +
    // Regular requests: an exact 'regular'/'book' face outranks 'medium'/'w3' fallbacks
    // (cloud dirs carry every weight; a tie otherwise picks whichever file sorts first)
    (reqTarget === 400 && styleKeys[0] === 'regular' && /regular|book/.test(f.styleText) ? 1 : 0) -
    (avoidKeys.some((s) => f.styleText.includes(s)) ? 2 : 0) -
    // OS/2 weight distance as a sub-integer tiebreak: numeric cloud filenames often
    // carry no readable name records, and a flat score then picks whichever file the
    // directory scan returned first (a SemiBold drew as "Montserrat" Regular)
    (f.weight != null ? Math.abs(f.weight - reqTarget) / 1000 : 0.05)
  return [...faces].sort((a, b) => score(b) - score(a))
}

/**
 * A family is what the font files call one in name 1, as PowerPoint for Windows has it: its bold is
 * made of the regular where only the typographic family (name 16) has a bold, which is a family of
 * its own then ("나눔스퀘어 Bold"). PowerPoint for Mac goes by the typographic one.
 */
const WIN_FAMILIES = process.platform !== 'darwin'

/** A face of a font file, and the family it is drawn by. */
interface FaceHit {
  font: Face
  family: string
  path: string
  offset: number
  axis?: WeightOnAxis
}

class FontRegistry {
  /** Normalized file basename (no extension) -> absolute path */
  private index = new Map<string, string>()
  /** Normalized cloud family dir name -> font file paths (numeric filenames, one per style) */
  private cloud = new Map<string, string[]>()
  /** Normalized template family (and Office family of a face outside regular/bold) -> font file paths */
  private templates = new Map<string, string[]>()
  /** Dir prefixes invisible to Chromium (Office DFonts / cloud-font roots) */
  private privateDirs: string[] = []
  /** Path -> face directory */
  private faceDirs = new Map<string, FaceInfo[]>()
  /** `path#offset` -> the face as read (null = it cannot be) */
  private parsed = new Map<string, Face | null>()
  /** Face -> how its letters step when it has to be made bold */
  private boldSteps = new WeakMap<Face, { step: BoldStep; plain: boolean }>()
  private hangulSpaces = new WeakMap<Face, number>()
  /** Face -> reader of its vertical metrics */
  private vertical = new WeakMap<Face, NonNullable<OpentypeFontLike['vertical']>>()
  /** Face -> reader of its outlines */
  private outlines = new WeakMap<Face, OutlineReader>()
  /** Flat scanned font files, in scan order (family-name index source) */
  private scannedPaths: string[] = []
  /** Normalized family spelling of name 1 (the family Windows lists) -> font file paths */
  private familyWinPaths = new Map<string, string[]>()
  /** Normalized family spelling (as declared) -> font file paths */
  private familyExactPaths = new Map<string, string[]>()
  /** Normalized OS-style spelling (declared name minus dropped style words) -> font file paths */
  private familyOsPaths = new Map<string, string[]>()
  /** Normalized name of a variable font's weight -> its file and place on the axes */
  private variableWeights = new Map<string, WeightOnAxis & { path: string; offset: number }>()
  private familyPathsBuilt = false

  private indexed = false

  private addFlatDir(dir: string, files: string[]): void {
    for (const name of files) {
      const m = /^(.+)\.(ttf|otf|ttc|otc)$/i.exec(name)
      if (!m) continue
      const path = join(dir, name)
      this.scannedPaths.push(path)
      // Strip the variable-font axis suffix: NotoSansSC[wght].ttf -> notosanssc
      const key = norm(m[1]!.replace(/\[[^\]]*\]$/, ''))
      if (!this.index.has(key)) this.index.set(key, path)
    }
  }

  /**
   * Files whose own name-table families answer `family`: the declared spelling first, then
   * the OS's style-word-stripped spelling (osFamilyKeys) and the fvar named-instance
   * spellings (instanceFamilyKeys). Built once, on the first family the file-name index
   * cannot answer; the scan reads name-table and fvar tables only, with bounded reads.
   */
  private filesForFamily(family: string): readonly string[] {
    if (!this.familyPathsBuilt) {
      this.familyPathsBuilt = true
      const add = (map: Map<string, string[]>, key: string, path: string) => {
        const list = map.get(key)
        if (list) {
          if (!list.includes(path)) list.push(path)
        } else map.set(key, [path])
      }
      for (const path of this.scannedPaths) {
        let fd: number
        try {
          fd = openSync(path, 'r')
        } catch {
          continue
        }
        try {
          for (const offset of fontFaceOffsets(fd)) {
            let names: {
              families: string[]
              winFamilies: string[]
              subfamilies: string[]
              typographic: string[]
              instances: string[]
              weights: WeightFace[]
            } | null = null
            try {
              names = readFaceFamilyNames(fd, offset)
            } catch {
              names = null
            }
            if (!names) continue
            for (const spelling of names.winFamilies) add(this.familyWinPaths, norm(spelling), path)
            for (const spelling of names.families) {
              const exactKey = norm(spelling)
              if (exactKey) add(this.familyExactPaths, exactKey, path)
              for (const key of osFamilyKeys(spelling)) {
                if (key !== exactKey) add(this.familyOsPaths, key, path)
              }
            }
            for (const { name, weight, stretch } of names.weights) {
              const key = norm(name)
              if (!this.variableWeights.has(key))
                this.variableWeights.set(key, {
                  path,
                  offset,
                  weight,
                  ...(stretch === undefined ? {} : { stretch }),
                })
            }
            // A variable font's named instances are listed by the OS as their own families
            // ("Sitka Banner", "Segoe UI Variable Display"), named after the typographic
            // family plus the instance's non-style words.
            const bases = names.typographic.length ? names.typographic : names.families
            for (const instance of names.instances) {
              for (const base of bases) {
                for (const key of instanceFamilyKeys(base, instance)) {
                  add(this.familyOsPaths, key, path)
                }
              }
            }
          }
        } catch {
          /* unreadable or malformed file: skip */
        } finally {
          closeSync(fd)
        }
      }
    }
    const key = norm(family)
    return (
      (WIN_FAMILIES && this.familyWinPaths.get(key)) ||
      this.familyExactPaths.get(key) ||
      this.familyOsPaths.get(key) ||
      []
    )
  }

  /** The file of a name that is a weight of a variable font, which no name table has. */
  private variableWeight(name: string): FaceHit | undefined {
    this.filesForFamily(name)
    const found = this.variableWeights.get(norm(name))
    const font = found && this.parseFace(found.path, found.offset)
    if (!font) return undefined
    const { path, offset, ...axis } = found
    return { font, family: name.trim(), path, offset, axis }
  }

  private buildIndex(): void {
    if (this.indexed) return
    this.indexed = true
    for (const [name, path] of Object.entries(BUNDLED_FONTS)) {
      this.index.set(norm(name), path)
    }
    // System dirs first so same-named Office copies (arial.ttf…) resolve non-private
    const flat = fontDirs()
    if (userFontDir) {
      this.privateDirs.push(userFontDir)
      flat.push(userFontDir)
    }
    for (const dir of officeFontDirs()) {
      this.privateDirs.push(dir)
      flat.push(dir)
    }
    // Template fonts: listed, not scanned — the files are known by name
    const templateDir = getTemplateFontDir()
    if (templateDir) {
      this.privateDirs.push(templateDir)
      for (const fam of TEMPLATE_FONTS) {
        this.templates.set(
          norm(fam.family),
          fam.faces.map((f) => join(templateDir, f.file)),
        )
      }
    }
    // One prefix each covers every scanned asset dir for the isPrivate check
    this.privateDirs.push(`${APPLE_ASSETS_V2}/`, APPLE_FONT_SUBSETS, EMBEDDED_FONT_DIR)
    flat.push(...appleFontAssetDirs())
    const tasks: ScanTask[] = flat.map((dir) => ({ kind: 'flat', dir }))
    const cloudBase = cloudFontBase()
    if (cloudBase) tasks.push({ kind: 'cloud', base: cloudBase, sub: 'CloudFonts' })
    const results = scanFontDirs(tasks, SCAN_DEADLINE_MS)
    tasks.forEach((task, i) => {
      const r = results[i]
      if (!r) return
      if (task.kind === 'flat' && r.kind === 'flat') {
        this.addFlatDir(task.dir, r.files)
        return
      }
      if (r.kind !== 'cloud') return
      for (const { root, families } of r.roots) {
        this.privateDirs.push(root)
        for (const [fam, paths] of families) {
          const key = norm(fam)
          this.cloud.set(key, [...(this.cloud.get(key) ?? []), ...paths])
        }
      }
    })
  }

  isPrivate(path: string): boolean {
    return this.privateDirs.some((d) => path.startsWith(d))
  }

  private facesOf(path: string): FaceInfo[] {
    const cached = this.faceDirs.get(path)
    if (cached) return cached
    let faces: FaceInfo[]
    try {
      faces = readFaceDir(path)
    } catch {
      faces = []
    }
    this.faceDirs.set(path, faces)
    return faces
  }

  /** Whether a file has a face of the family (normalized) as Windows lists it. */
  private answersTo(path: string, family: string): boolean {
    return this.facesOf(path).some((f) => f.winKeys.includes(family))
  }

  /** Whether a face carries pictures of its letters for small sizes. */
  hasStrikes(path: string, offset: number): boolean {
    return this.facesOf(path).some((f) => f.offset === offset && f.strikes)
  }

  parseFace(path: string, offset: number): Face | null {
    const key = `${path}#${offset}`
    const cached = this.parsed.get(key)
    if (cached !== undefined) return cached
    let font: Face | null
    try {
      font = readFace(path, offset)
      const file = readTables(path, offset, ['OS/2', 'head', 'hhea', 'hmtx', 'GSUB'])
      const step = boldStep(file)
      if (step) this.boldSteps.set(font, { step, plain: thickensPlain(file) })
      const space = hangulSpace(file, 0, font)
      if (space !== undefined) this.hangulSpaces.set(font, space)
    } catch {
      font = null
    }
    this.parsed.set(key, font)
    return font
  }

  /** How the letters of a parsed face step in bold text, and a thin one's in plain text; undefined
   *  for a face that needs no thickening, or has a weight axis to be bold by. */
  boldStepOf(font: Face, bold: boolean): BoldStep | undefined {
    const made = isVariableFont(font) ? undefined : this.boldSteps.get(font)
    return made && (bold || made.plain) ? made.step : undefined
  }

  /** The space a parsed face has for Korean text (font units). */
  hangulSpaceOf(font: Face): number | undefined {
    return this.hangulSpaces.get(font)
  }

  /** Upright-letter metrics of a parsed face; its file is read again once vertical text asks. */
  verticalOf(face: FaceHit): NonNullable<OpentypeFontLike['vertical']> {
    return (char) => {
      let read = this.vertical.get(face.font)
      if (!read) {
        try {
          read = verticalReader(extractFace(readFileSync(face.path), face.offset), face.font)
        } catch {
          read = () => null
        }
        this.vertical.set(face.font, read)
      }
      return read(char)
    }
  }

  /** The outline of a character in a parsed face; null for one it does not have. */
  outlineOf(face: FaceHit, char: string): GlyphOutline | null {
    let read = this.outlines.get(face.font)
    try {
      if (!read) this.outlines.set(face.font, (read = outlineReader(face.path, face.offset)))
      return read(char)
    } catch {
      this.outlines.set(face.font, () => null)
      return null
    }
  }

  private loadBest(
    path: string,
    wantKey: string,
    style: RunStyle,
    origKey?: string,
    requestWeight?: number,
  ): FaceHit | undefined {
    for (const face of rankFaces(this.facesOf(path), wantKey, style, origKey, requestWeight)) {
      if (rejectedFaces.has(faceToken(path, face.offset))) continue
      const font = this.parseFace(path, face.offset)
      if (font) return { font, family: face.display, path, offset: face.offset }
    }
    return undefined
  }

  /** Cloud families spread styles across numeric-named files: rank all faces of all files together. */
  private loadBestCloud(
    paths: string[],
    wantKey: string,
    style: RunStyle,
    origKey?: string,
    requestWeight?: number,
  ): FaceHit | undefined {
    const all = paths.flatMap((p) => this.facesOf(p).map((face) => ({ path: p, face })))
    const ranked = rankFaces(
      all.map((x) => x.face),
      wantKey,
      style,
      origKey,
      requestWeight,
    )
    for (const face of ranked) {
      const path = all.find((x) => x.face === face)!.path
      if (rejectedFaces.has(faceToken(path, face.offset))) continue
      const font = this.parseFace(path, face.offset)
      if (font) return { font, family: face.display, path, offset: face.offset }
    }
    return undefined
  }

  /** Document-embedded face for the requested family: exact style, degrade to regular, else
   *  whatever style is embedded (PowerPoint draws a bold-only embed for plain runs too). */
  private tryEmbedded(
    origKey: string,
    style: RunStyle,
    deck: DeckFonts | undefined,
  ): FaceHit | undefined {
    const perStyle = deck?.files.get(origKey)
    if (!perStyle) return undefined
    const want = `${style.bold ? 1 : 0}${style.italic ? 1 : 0}`
    for (const k of [...new Set([want, `${want[0]}0`, `0${want[1]}`, '00', ...perStyle.keys()])]) {
      const path = perStyle.get(k)?.()
      if (!path) continue
      const hit = this.loadBest(path, origKey, style, origKey, weightTargetOf(style.fontFamily))
      // Subset faces may strip name records: fall back to the declared typeface for CSS
      if (hit) return { ...hit, family: hit.family || style.fontFamily }
    }
    return undefined
  }

  /** The face PowerPoint for Windows takes for a name no family has (windows-faces.ts). */
  private windowsFace(
    style: RunStyle,
    tryFamily: (family: string) => ReturnType<FontRegistry['loadBest']>,
  ): ReturnType<FontRegistry['resolve']> {
    const family = familyBeforeStyle(style.fontFamily)
    if (family) {
      const plain = tryFamily(family)
      const fullName = style.fontFamily.trim().toLowerCase()
      for (const path of plain ? this.filesForFamily(family) : [])
        for (const face of this.facesOf(path)) {
          const font = face.fullNames.includes(fullName) && this.parseFace(path, face.offset)
          if (font)
            return { font, family: face.display, path, offset: face.offset, byFullName: true }
        }
      if (plain) return plain
    }
    const namesake = windowsNamesake(style.fontFamily, style.substScript)
    const hit = namesake && tryFamily(namesake.family)
    return hit && (namesake.same ? hit : { ...hit, substituted: true, namesake: true })
  }

  /**
   * Find a font by family + bold/italic; candidates in order: requested family -> aliases ->
   * script substitution (each with its own aliases). At the file level, try style variants then
   * fall back to regular; within a ttc, pick a face by the name table. Returns the matched font
   * and its "drawing family name" (the face's English family, guaranteed CSS-resolvable).
   */
  resolve(
    style: RunStyle,
    deck?: DeckFonts,
  ):
    | (FaceHit & {
        /** True when the hit came from same-script/class substitution — the requested
         *  family (and its aliases) is missing. Alias hits (Calibri→Carlito) are NOT
         *  substitutions: PowerPoint has those fonts and kerns them. */
        substituted?: boolean
        /** The request is the full name of this face ("Arial Bold") */
        byFullName?: true
        /** The substitute is the font of Windows the name stands for (windowsNamesake) */
        namesake?: true
      })
    | undefined {
    this.buildIndex()
    const candidates: string[] = []
    const seen = new Set<string>()
    const push = (f: string) => {
      const k = norm(f)
      if (k && !seen.has(k)) {
        seen.add(k)
        candidates.push(f)
      }
    }
    push(style.fontFamily)
    for (const a of aliasesOf(style.fontFamily)) push(a)
    // Candidates after this index are same-script/class substitutes, not the requested
    // family — the sub-family cloud fallback below must run before them
    const substituteStart = candidates.length
    for (const s of substitutesFor(style.fontFamily, style.substScript, style.latinOnly)) {
      push(s)
      for (const a of aliasesOf(s)) push(a)
    }
    // wN: Japanese fonts split files by weight (Hiragino Kaku Gothic W0..W9), and Chromium
    // matches faces by CSS weight (bold=700 -> W7, normal=400 -> W4) — metrics must pick the
    // same-weight file, or the "measure W3, draw W7" width gap makes later runs overlap text
    // (measured ~15% off on Salesforce)
    const suffixes =
      style.bold && style.italic
        ? ['bolditalic', 'bi', 'bold italic', 'w7', 'w6', 'bold', 'bd', 'b']
        : style.bold
          ? ['bold', 'bd', 'b', 'w7', 'w6']
          : style.italic
            ? ['italic', 'it', 'i', 'oblique']
            : ['', 'regular', 'w4', 'w3']
    const origKey = norm(style.fontFamily)
    // Word-boundary parse on the ORIGINAL name: a family merely ending in a weight
    // syllable ("Highlight") must not count as a sub-family request
    const reqWeight = weightTargetOf(style.fontFamily)
    // A weight baked into the requested name (Hiragino Kaku Gothic ProN W3, Hiragino Sans W7) names an
    // exact face — it beats the bold-flag-derived file suffix (which would try W4 first and
    // measure/draw a different weight than PowerPoint)
    const wReq = /w([0-9])$/.exec(origKey)?.[1]
    if (wReq) suffixes.unshift(`w${wReq}`)
    // strict: only a face whose own weight/slant matches the request. The alias pass first
    // looks for a real bold/italic face across every alias (Yu Gothic UI Bold lives in
    // YuGothB.ttc, not in the first alias YuGothM.ttc) before any alias may degrade to regular.
    const faceMatches = (font: Face): boolean => {
      const own = faceStyleOf(font)
      return own.bold === style.bold && own.italic === style.italic
    }
    const tryFamily = (family: string, strict = false) => {
      const base = norm(family)
      // Try style-variant files first, then fall back to regular (approximate widths still far better than heuristics)
      for (const suf of [...suffixes, '', 'regular']) {
        const path = this.index.get(base + norm(suf))
        if (!path) continue
        // Named like the family, but of another one: NanumSquareB.ttf is "NanumSquare Bold", and
        // Pretendard-Bold.otf no family "Pretendard Bold"
        if (
          WIN_FAMILIES &&
          !this.answersTo(path, base) &&
          ((WINDOWS && base === origKey) || this.filesForFamily(base).length)
        )
          break
        const hit = this.loadBest(path, base, style, origKey, reqWeight)
        if (hit && (!strict || faceMatches(hit.font)))
          return { ...hit, family: displayFamilyFor(family, hit.family) }
      }
      if (strict) return undefined
      const cloudPaths = this.cloud.get(base)
      if (cloudPaths) {
        const hit = this.loadBestCloud(cloudPaths, base, style, origKey, reqWeight)
        if (hit) return { ...hit, family: hit.family || family }
      }
      // The app's template fonts: after any installed or Office copy of the same family
      const templatePaths = this.templates.get(base)
      if (templatePaths) {
        const hit = this.loadBestCloud(templatePaths, base, style, origKey, reqWeight)
        if (hit) return { ...hit, family: hit.family || family }
      }
      // Installed fonts whose file name spells something else entirely (Times New Roman →
      // times.ttf, A2Z 1 → 에이투지체-1Thin.otf): the families the font files' own name tables
      // declare — as written and in the OS's style-word-stripped form (osFamilyKeys). The
      // requested spelling is kept as the drawing family: it is the name the OS enumerates
      // (CSS resolves it) and the one the model holds. A face whose own weight/slant matches
      // the request wins across the family's files (comic.ttf vs comicbd.ttf); without one, the
      // first loadable face stands in for synthesized bold/italic. Bold italic text of a family
      // that has a bold face and no italic one is that bold face, made to lean (PowerPoint).
      const familyPaths = this.filesForFamily(base)
      if (familyPaths.length) {
        let fallback: FaceHit | undefined
        const boldAs = (hit: FaceHit) => faceStyleOf(hit.font).bold === style.bold
        for (const path of familyPaths) {
          const hit = this.loadBest(path, base, style, origKey, reqWeight)
          if (!hit) continue
          if (faceMatches(hit.font)) return { ...hit, family }
          if (!fallback || (style.italic && !boldAs(fallback) && boldAs(hit))) fallback = hit
        }
        if (fallback) return { ...fallback, family }
      }
      return undefined
    }
    const exact = tryFamily(candidates[0]!) ?? this.variableWeight(style.fontFamily)
    if (exact) return exact
    // Document-embedded face: beats aliases and substitutes (PowerPoint uses the embedded
    // font whenever the family is not installed), loses only to a real system hit above
    const embedded = this.tryEmbedded(origKey, style, deck)
    if (embedded) return embedded
    // A sub-family request lives inside the base family's cloud dir (Poppins Light ->
    // CloudFonts/Poppins). Requires a face whose family name matches the request exactly, so a
    // shorter dir can never hijack a different family (Noto Sans JP must not bind to Latin-only
    // Noto Sans).
    const inCloudFamily = () => {
      let bestKey = ''
      for (const k of this.cloud.keys()) {
        if (origKey.startsWith(k) && k.length > bestKey.length) bestKey = k
      }
      const paths = bestKey ? this.cloud.get(bestKey)! : []
      if (!paths.some((p) => this.facesOf(p).some((f) => f.famKeys.includes(origKey)))) return
      const hit = this.loadBestCloud(paths, origKey, style, origKey, reqWeight)
      return hit && { ...hit, family: hit.family || style.fontFamily }
    }
    if (WINDOWS) {
      const named = inCloudFamily() ?? this.windowsFace(style, tryFamily)
      if (named) return named
    }
    for (const strict of style.bold || style.italic ? [true, false] : [false])
      for (const family of candidates.slice(1, substituteStart)) {
        const hit = tryFamily(family, strict)
        if (hit) return hit
      }
    // Before falling to substitutes
    const inCloud = inCloudFamily()
    if (inCloud) return inCloud
    // "Family Weight" sub-family with no file/cloud hit of its own: fall back to the base
    // family's faces (probe: PowerPoint renders "Avenir Light" with the real Avenir-Light
    // face). rankFaces' origKey bonuses pick the sub-family face out of the collection.
    const stripped = WINDOWS ? undefined : baseFamilyOf(style.fontFamily)
    if (stripped) {
      for (const family of [stripped, ...aliasesOf(stripped)]) {
        const hit = tryFamily(family)
        if (hit) return hit
      }
    }
    for (const family of candidates.slice(substituteStart)) {
      const hit = tryFamily(family)
      if (hit) return { ...hit, substituted: true }
    }
    return undefined
  }
}

/** A face as the metrics take it: its advances added up, with the kerning of a shaper if asked. */
function measured(face: Face): OpentypeFontLike {
  // A symbol font (Wingdings) has the signs of its letters at U+F000 and up; text in it is typed
  // and saved with the letters
  const symbols = face.charToGlyphIndex('A') === 0 && face.charToGlyphIndex('\uf041') !== 0
  const mapped = (ch: string): string =>
    symbols && ch < '\u0100' ? String.fromCharCode(0xf000 | ch.charCodeAt(0)) : ch
  return {
    unitsPerEm: face.unitsPerEm,
    ascender: face.ascender,
    descender: face.descender,
    charToGlyphIndex: (ch) => face.charToGlyphIndex(mapped(ch)),
    kernValue: face.kernValue,
    getAdvanceWidth(text, fontSize, options) {
      let units = 0
      let prev: ReturnType<Face['charToGlyph']> | undefined
      for (const ch of text) {
        const glyph = face.charToGlyph(mapped(ch))
        units += glyph.advanceWidth
        if (prev && options?.kerning !== false) units += face.getKerningValue(prev, glyph)
        prev = glyph
      }
      return (units / face.unitsPerEm) * fontSize
    },
  }
}

const weightAxisOf = (face: Face) => face.tables.fvar?.axes.find((a) => a.tag === 'wght')

/** Whether the face is a variable font with a weight axis (fvar). */
const isVariableFont = (face: Face): boolean => !!weightAxisOf(face)

/**
 * A variable font as the metrics take it, at the requested weight; undefined where the weight it
 * has by itself is the one, or its advances do not change (no HVAR).
 *
 * Background: Google Fonts variable fonts (e.g. NotoSansJP[wght].ttf) may default to
 * Thin (wght=100); Chromium actually renders at 400/700, where digits/Latin can be ~16% wider,
 * causing mixed-script run overlap (e.g. a CJK unit suffix after "3,173" pressed onto the
 * digits). For fonts with a wght axis, apply HVAR deltas per glyph and recompute advances at
 * bold?700:400 (no kern; negligible for CJK/digit scenarios).
 */
function atWeight(face: Face, bold: boolean, at?: WeightOnAxis): OpentypeFontLike | undefined {
  const axis = weightAxisOf(face)
  if (!axis || !face.variation) return undefined
  const { getTransform } = face.variation
  // a weight picked by name stays where it is, and the page makes its bold out of it
  const target = Math.min(Math.max(at?.weight ?? (bold ? 700 : 400), axis.minValue), axis.maxValue)
  if (target === axis.defaultValue && at?.stretch === undefined) return undefined
  const coords = { wght: target, ...(at?.stretch === undefined ? {} : { wdth: at.stretch }) }
  /** glyph index -> advance (font units, already instantiated) */
  const advances = new Map<number, number>()
  return {
    unitsPerEm: face.unitsPerEm,
    ascender: face.ascender,
    descender: face.descender,
    charToGlyphIndex: face.charToGlyphIndex,
    kernValue: face.kernValue,
    getAdvanceWidth(text, fontSize) {
      let units = 0
      for (const ch of text) {
        const glyph = face.charToGlyph(ch)
        let advance = advances.get(glyph.index)
        if (advance === undefined)
          advances.set(glyph.index, (advance = getTransform(glyph, coords).advanceWidth))
        units += advance
      }
      return (units / face.unitsPerEm) * fontSize
    },
  }
}

/** An Office-private face the renderer must register as a FontFace (Chromium can't see the file). */
export interface PrivateFontFaceInfo {
  id: string
  family: string
  bold: boolean
  italic: boolean
  /** CSS font-weight descriptor overriding the bold flag's 700/400 (a variable face's range) */
  weight?: string
  /** CSS font-stretch descriptor, for a narrow or wide weight of a variable font */
  stretch?: string
  /** Which file face the id serves now: an id keeps its name when the family moves to another
   *  file (deck subset -> installed full font), and the renderer must swap its FontFace then */
  src: string
  /** Installed on this PC: the page draws it by its name, and takes the file only where that
   *  does not do (doc-fonts.ts) */
  installed?: true
  /** It carries pictures of its letters for small sizes */
  strikes?: true
}

/** Short opaque name of one face of one file (ground-truth widths and FontFaces follow it). */
export function faceToken(path: string, offset: number): string {
  return createHash('sha1').update(`${path}#${offset}`).digest('hex').slice(0, 16)
}

/** id -> file location of private faces referenced by layouts so far (grows as decks open). */
const privateFaces = new Map<string, PrivateFace>()

/** id -> installed faces referenced by layouts so far */
const installedFaces = new Map<string, PrivateFace>()

/** faceToken of private faces Chromium would not take */
const rejectedFaces = new Set<string>()

/** The faces a deck is drawn with: the private ones of this PC and the deck's own, which its page
 *  has to register, and the installed ones, which it may have to. */
export function listPrivateFontFaces(deck?: DeckFonts): PrivateFontFaceInfo[] {
  const own = new Map([...privateFaces, ...(deck?.used ?? [])])
  return [...new Map([...installedFaces, ...own])].map(([id, f]) => ({
    id,
    family: f.family,
    bold: f.bold,
    italic: f.italic,
    ...templateWeightRange(f.path),
    // without it the page draws a variable font at its plain weight
    ...(f.axis ? { weight: String(f.axis.weight) } : {}),
    ...(f.axis?.stretch === undefined ? {} : { stretch: `${f.axis.stretch}%` }),
    src: faceToken(f.path, f.offset),
    ...(own.has(id) ? {} : { installed: true as const }),
    ...(f.strikes ? { strikes: true as const } : {}),
  }))
}

/** Extracted single-face sfnt bytes for a private face (ttc split out; FontFace can't take ttc). */
export function getPrivateFontData(id: string, deck?: DeckFonts): ArrayBuffer | null {
  const f = deck?.used.get(id) ?? privateFaces.get(id) ?? installedFaces.get(id)
  if (!f) return null
  try {
    return withoutFaults(extractFace(readFileSync(f.path), f.offset, STRIKE_TABLES))
  } catch {
    return null
  }
}

/**
 * The page could not load these faces (Chromium's sanitizer turns down some that can be
 * read). Text measured with them would be drawn in another font, letters on top of each other:
 * they no longer take part. True when a layout has to be made again for it.
 */
export function rejectPrivateFaces(srcs: string[], deck?: DeckFonts): boolean {
  let changed = false
  for (const faces of [privateFaces, ...(deck ? [deck.used] : [])])
    for (const [id, f] of faces) {
      const token = faceToken(f.path, f.offset)
      if (!srcs.includes(token)) continue
      rejectedFaces.add(token)
      faces.delete(id)
      changed = true
    }
  return changed
}

/** Process-wide registry; reset after the user font store changes so new files get indexed. */
let sharedRegistry: FontRegistry | null = null
function getRegistry(): FontRegistry {
  return (sharedRegistry ??= new FontRegistry())
}
export function resetFontRegistry(): void {
  sharedRegistry = null
}

/** True when the family resolves without same-script/class substitution (alias hits count as available). */
export function familyAvailable(family: string): boolean {
  const hit = getRegistry().resolve({
    fontFamily: family,
    fontSizePx: 100,
    bold: false,
    italic: false,
  })
  return !!hit && !hit.substituted
}

/** Family names (name 1/16) declared by a local font file; [] when unreadable. */
export function fontFileFamilies(path: string): string[] {
  try {
    const faces = readFaceDir(path)
    return [...new Set(faces.map((f) => f.display).filter(Boolean))]
  } catch {
    return []
  }
}

/** A digit in a box: a picture, though every face has the digit */
const KEYCAP_RE = /\u20e3/
/** Emoji of several characters (families, flags, skin tones, digits in a box) */
const EMOJI_JOINED_RE =
  /\p{Extended_Pictographic}.*(?:\u200d|[\u{1f3fb}-\u{1f3ff}])|[\u{1f1e6}-\u{1f1ff}]{2}|\u20e3/u

/** What a style resolved to: the face it is measured with, and how the page draws it. */
interface FaceEntry {
  font: OpentypeFontLike
  family: string
  substituted?: boolean
  namesake?: boolean
  /** Measure via renderer ground truth: private faces (FontFace registration may land on a
   *  sibling style file) and variable fonts (instancing drift) */
  gtruth?: boolean
  /** faceToken of path/offset: ground-truth widths belong to this face only */
  face?: string
  variable?: boolean
  /** A sans serif by its PANOSE */
  sans?: boolean
  path: string
  offset: number
}

/** Faces with the mathematical alphabets and operators, most like Office's first. */
const MATH_FAMILIES = [
  'Cambria Math',
  'STIX Two Math',
  'Latin Modern Math',
  'Noto Sans Math',
  'DejaVu Math TeX Gyre',
  'STIXGeneral',
  'DejaVu Serif',
  'DejaVu Sans',
  'Arial Unicode MS',
]

/** For the East Asian words people type inside an equation. */
const CJK_FAMILIES = [
  'Malgun Gothic',
  'Microsoft YaHei',
  'PingFang SC',
  'Hiragino Sans',
  'Yu Gothic',
  'Noto Sans CJK SC',
  'Arial Unicode MS',
]

/** Create a metrics provider injected with system fonts (falls back to heuristics per run when no font is found). */
export function createSystemFontMetrics(deck?: DeckFonts): FontMetricsProvider {
  initShapedMetrics()
  const registry = getRegistry()
  const outlines = new Map<string, GlyphOutline | null>()
  const textOutlines = new Map<string, TextOutline | null>()
  const cache = new Map<string, FaceEntry | undefined>()
  /** The same by the style itself: the words of a run share one */
  const known = new WeakMap<RunStyle, { entry: FaceEntry | undefined }>()
  const resolveEntry = (style: RunStyle): FaceEntry | undefined => {
    let found = known.get(style)
    if (!found) known.set(style, (found = { entry: findEntry(style) }))
    return found.entry
  }
  const findEntry = (style: RunStyle): FaceEntry | undefined => {
    const key = `${style.fontFamily}|${style.bold ? 1 : 0}${style.italic ? 1 : 0}|${style.substScript ?? ''}|${style.latinOnly ? 'L' : ''}`
    if (cache.has(key)) return cache.get(key)
    const raw = registry.resolve(style, deck)
    const serve = (id: string, face: PrivateFace) =>
      (deck && face.path.startsWith(EMBEDDED_FONT_DIR) ? deck.used : privateFaces).set(id, face)
    let entry: FaceEntry | undefined
    // Weight-in-name requests (Hiragino Kaku Gothic ProN W3) resolve to a specific face of a system
    // collection, but CSS matches that family by weight only (normal → W4) — register the
    // exact face under a synthetic "<family> W<n>" name so drawing uses the measured face.
    const wReq = /w([0-9])$/.exec(norm(style.fontFamily))?.[1]
    if (raw && !registry.isPrivate(raw.path) && wReq) {
      if (!norm(raw.family).endsWith(`w${wReq}`)) raw.family = `${raw.family} W${wReq}`
      serve(`${raw.family}|${style.bold ? 1 : 0}${style.italic ? 1 : 0}`, {
        family: raw.family,
        bold: style.bold,
        italic: style.italic,
        path: raw.path,
        offset: raw.offset,
      })
    }
    // "Family Weight" requests resolved from a system file (Avenir Light, Helvetica Neue
    // Light): the picked sub-family face often reports the plain family name (name 1
    // "Helvetica Neue" + subfamily "Light"), which CSS resolves to the Regular face —
    // measuring Light while drawing Regular swallows word spaces. Serve the exact face as
    // a FontFace under the requested name, same as the wN weight-in-name path above.
    // Only when the face's OS/2 weight matches the request: a base family without such a
    // face (Georgia Light → georgia.ttf Regular) keeps its own name instead of lying.
    // "Family Bold" counts here although weightTargetOf leaves bold to the rPr flag: Windows
    // lists a Bold file under its own GDI family ("나눔스퀘어 Bold"), which decks carry as
    // the typeface, and Chromium's weight-suffix lookup skips " bold" (it strips light,
    // medium, extrabold…) — the canvas drew Malgun Gothic over Bold-face positions.
    const weightTarget = wReq
      ? undefined
      : (weightTargetOf(style.fontFamily) ??
        (BOLD_NAME_RE.test(style.fontFamily) ? 700 : undefined))
    if (raw && !raw.axis && !raw.substituted && (weightTarget != null || raw.byFullName)) {
      const os2W = raw.font.tables.os2?.usWeightClass
      // Renaming a plain-named face needs weight evidence; a face already carrying the
      // requested name registers unconditionally. Book/Roman requests (target 400) accept
      // an exact-400 face (harmless when it IS the Regular face, and it keeps a distinct
      // Book face measure/draw-consistent); other targets must land on a non-Regular face
      // near the request, so Georgia Light never registers georgia.ttf's Regular.
      // The rename applies to private hits too: a "Montserrat SemiBold" request landing on
      // the cloud SemiBold face (numeric filename, stripped name records) must not key the
      // registration as bare "Montserrat|00" — that overwrites the sibling Regular family
      // and every plain run then draws SemiBold, swallowing word spaces.
      const isRequestedName = norm(raw.family) === norm(style.fontFamily)
      const weightMatch =
        raw.byFullName ||
        (os2W !== undefined &&
          weightTarget != null &&
          (weightTarget === 400
            ? os2W === 400
            : os2W !== 400 && Math.abs(os2W - weightTarget) <= 100))
      if (!isRequestedName && weightMatch) raw.family = style.fontFamily.trim()
      if (!registry.isPrivate(raw.path) && (isRequestedName || weightMatch)) {
        // Declare what the face carries, not what the run asks: Chromium draws a FontFace
        // declared italic over upright data upright (and bold over a Light face unbolded),
        // where PowerPoint slants/emboldens — an italic "나눔스퀘어 Bold" run lost its slant.
        // Declared by the face's own style, Chromium synthesizes the rest.
        const face = faceStyleOf(raw.font)
        const bold = style.bold && face.bold
        const italic = style.italic && face.italic
        serve(`${raw.family}|${bold ? 1 : 0}${italic ? 1 : 0}`, {
          family: raw.family,
          bold,
          italic,
          path: raw.path,
          offset: raw.offset,
        })
      }
    }
    if (raw) {
      const { axis } = raw
      // The page has the faces that come with the app from its own style sheet
      const put = registry.isPrivate(raw.path)
        ? serve
        : (id: string, face: PrivateFace) => {
            if (BUNDLED_PATHS.has(face.path)) return
            const strikes = registry.hasStrikes(face.path, face.offset)
            installedFaces.set(id, strikes ? { ...face, strikes } : face)
          }
      // Register under the requested style only when this style resolved to its own face —
      // when bold/italic fell back to the same file+face as regular, skip it so Chromium
      // keeps synthesizing bold/italic from the regular face (matching PowerPoint).
      // Weight-in-name families ('Arimo Bold' + b=1) resolve both probes to the same real
      // Bold face; keying it '|00' would collide with the sibling regular family ('Arimo')
      // and draw regular glyphs — when the face's own style matches the request, keep the
      // requested key so bold/regular faces of one display family coexist.
      const own = faceStyleOf(raw.font)
      const faceMatchesRequest = own.bold === style.bold && own.italic === style.italic
      const base =
        !faceMatchesRequest && (style.bold || style.italic)
          ? registry.resolve({ ...style, bold: false, italic: false }, deck)
          : undefined
      if (!base || base.path !== raw.path || base.offset !== raw.offset) {
        // a bold face that is to lean is declared upright: Chromium slants no other
        const italic = style.italic && !(style.bold && own.bold && !own.italic)
        put(`${raw.family}|${style.bold ? 1 : 0}${italic ? 1 : 0}`, {
          family: raw.family,
          bold: style.bold,
          italic,
          path: raw.path,
          offset: raw.offset,
          ...(axis ? { axis } : {}),
        })
      } else {
        // Same file+face as regular: register the regular face (even if no regular run
        // exists in the deck) so Chromium has a real face to synthesize bold/italic from.
        // Keyed by the family this run draws with: a weight-named request renamed above
        // ("X Bold") must not register under the face's own name ("X"), which leaves the
        // run without a face and hands the sibling Regular's slot to the Bold face.
        put(`${raw.family}|00`, {
          family: raw.family,
          bold: false,
          italic: false,
          path: raw.path,
          offset: raw.offset,
          ...(axis ? { axis } : {}),
        })
      }
    }
    if (raw) {
      let font = atWeight(raw.font, style.bold, raw.axis) ?? measured(raw.font)
      const extent = faceExtent(raw.font)
      const step = registry.boldStepOf(raw.font, style.bold)
      const space = registry.hangulSpaceOf(raw.font)
      font = {
        ...font,
        ...(extent ? { extent } : {}),
        ...(step ? { boldStep: step } : {}),
        ...(space !== undefined ? { hangulSpace: space } : {}),
        outlinesFormat: raw.font.outlinesFormat,
        vertical: registry.verticalOf(raw),
      }
      // hhea lineGap (external leading): single spacing includes it (CoreText semantics)
      const { lineGap } = raw.font.tables.hhea
      if (lineGap > 0) font = { ...font, lineGap }
      // Bundled Carlito ships Linux-style hhea metrics (1.0 em) while PowerPoint spaces
      // Calibri by the OS/2 win metrics (1.22 em) — take line metrics from OS/2 win so
      // substituted decks keep PowerPoint's line pitch.
      if (raw.family.toLowerCase().startsWith('carlito')) {
        const { os2 } = raw.font.tables
        if (os2?.usWinAscent) {
          // Win metrics span the full 1.22em pitch (== hhea asc+desc+gap for Carlito):
          // the external leading is already inside them, adding it again double-counts
          font = {
            ...font,
            ascender: os2.usWinAscent,
            descender: -Math.abs(os2.usWinDescent),
            lineGap: 0,
          }
        }
        // It stands in for Calibri, whose `kern` table PowerPoint reads; its own pairs are
        // the same ones, kept in GPOS
        const face = raw.font
        font = {
          ...font,
          kernValue: (left, right) =>
            face.getKerningValue(face.charToGlyph(left), face.charToGlyph(right)),
        }
      }
      entry = {
        font,
        family: raw.family,
        ...(registry.isPrivate(raw.path) || isVariableFont(raw.font)
          ? { gtruth: true, face: faceToken(raw.path, raw.offset) }
          : {}),
        ...(isVariableFont(raw.font) ? { variable: true } : {}),
        ...(panoseSans(raw.font.tables.os2?.panose) ? { sans: true } : {}),
        path: raw.path,
        offset: raw.offset,
        ...(raw.substituted ? { substituted: true } : {}),
        ...(raw.namesake ? { namesake: true } : {}),
      }
    }
    cache.set(key, entry)
    return entry
  }
  const inner = new OpentypeMetrics((style) => resolveEntry(style)?.font, new HeuristicMetrics())
  // The style the widths of a character are asked for in: that of the font that stands in for it
  const glyphStyle = (style: RunStyle): RunStyle => {
    if (!style.standIn) return style
    const next = { ...style, fontFamily: style.standIn }
    delete next.standIn
    delete next.substScript
    delete next.latinOnly
    return next
  }
  // Glyphs the resolved face lacks fall to PowerPoint's script default when the run's language
  // names that script — Malgun Gothic for ko-KR Hangul, Yu Gothic for ja-JP kana (probe: Hangul
  // in Meiryo/Yu Gothic/Calibri ko-KR lines measured 9% narrow on the OS default). Runs without
  // the language tag keep the OS fallback, which is what PowerPoint does too (prod_049 en-US).
  const scriptFallbackFor = (
    text: string,
    e: { font: OpentypeFontLike } | undefined,
    style: RunStyle,
  ): string | undefined => {
    const lacks = (probe: string) => !e || e.font.charToGlyphIndex?.(probe) === 0
    if (style.substScript === 'ko' && /[가-힣]/.test(text) && lacks('가')) return 'Malgun Gothic'
    if (style.substScript === 'ja' && /[぀-ヿ]/.test(text) && lacks('あ')) return 'Yu Gothic'
    // Geometric bullets the face lacks draw in Arial, PowerPoint's linked symbol font (its ● is
    // 0.43em whatever the run font; Chromium's per-glyph fallback on macOS lands on a CJK face
    // with a 0.75em circle, which buSzPts then scales up — seen in an Open Sans deck)
    if (SYMBOL_BULLET_GLYPH_RE.test(text) && lacks(text[0]!)) {
      const arial = resolveEntry({ ...style, fontFamily: 'Arial' })
      if (arial && !arial.substituted && arial.font.charToGlyphIndex?.(text[0]!)) return 'Arial'
    }
    return undefined
  }
  const withFallback = (style: RunStyle, family: string): RunStyle => {
    const next = { ...style, fontFamily: family }
    delete next.substScript
    return next
  }
  // Complex-script runs whose REQUESTED family resolved to a real (non-substituted)
  // face shape and draw with that face — decks ship real Arabic fonts via Office
  // CloudFonts/DFonts/embeds, and forcing the generic script substitute (Geeza Pro)
  // makes every run ~20% wider than PowerPoint (prod_016). Substituted resolutions
  // keep the script default so measuring and drawing stay on one font.
  const prefFaceFor = (style: RunStyle, text: string): ShapedPrefFace | undefined => {
    if (!complexScriptOf(text)) return undefined
    const e = resolveEntry(style)
    if (!e || e.substituted) return undefined
    const { family, path, offset } = e
    return {
      family,
      bytes: () => {
        try {
          return extractFace(readFileSync(path), offset)
        } catch {
          return null
        }
      },
    }
  }
  const provider: FontMetricsProvider = {
    metrics: (style) => inner.metrics(style),
    kernPair: (left, right, style) => {
      const own = glyphStyle(style)
      const e = WINDOWS && !style.standIn ? resolveEntry(style) : undefined
      if (!e?.substituted || e.namesake) return inner.kernPair(left, right, own)
      // A missing font is Calibri with the letters of another where the character set asks for
      // them (probe: "AV" set in Malgun Gothic came 43 thousandths closer, as in Calibri)
      const calibri = { ...own, fontFamily: 'Calibri' }
      delete calibri.substScript
      return inner.kernPair(left, right, calibri)
    },
    hangulSpace: (style) => inner.hangulSpace(glyphStyle(style)),
    glyphOutline: (char, style) => {
      const key = `${char}|${style.fontFamily}|${style.bold ? 1 : 0}`
      let hit = outlines.get(key)
      if (hit === undefined) {
        const upright = { ...style, italic: false }
        // The named face first, then math faces, then whatever stands in for a missing one
        const more = isWideChar(char.codePointAt(0) ?? 0) ? CJK_FAMILIES : MATH_FAMILIES
        const tried = [style.fontFamily, ...more].flatMap(
          (fontFamily) => registry.resolve({ ...upright, fontFamily }, deck) ?? [],
        )
        const faces = [
          ...tried.filter((f) => !f.substituted),
          ...tried.filter((f) => f.substituted),
        ]
        hit = null
        for (const face of faces) if ((hit = registry.outlineOf(face, char))) break
        outlines.set(key, hit)
      }
      return hit
    },
    textOutline: (char, style) => {
      const key = `${char}|${style.fontFamily}|${style.standIn ?? ''}|${style.bold ? 1 : 0}${style.italic ? 1 : 0}`
      let hit = textOutlines.get(key)
      if (hit === undefined) {
        const own = glyphStyle(style)
        const script = isWideChar(char.codePointAt(0) ?? 0) ? CJK_FAMILIES : MATH_FAMILIES
        hit = null
        for (const fontFamily of [own.fontFamily, style.fontFamily, ...script]) {
          const wanted = { ...own, fontFamily }
          const e = resolveEntry(wanted)
          const face = e && registry.parseFace(e.path, e.offset)
          const outline = face && registry.outlineOf({ ...e, font: face }, char)
          if (!outline) continue
          const has = faceStyleOf(face)
          hit = {
            ...outline,
            ...(style.italic && !has.italic ? { slant: true as const } : {}),
            ...(registry.boldStepOf(face, style.bold) || (style.bold && isVariableFont(face))
              ? { thicken: true as const }
              : {}),
          }
          break
        }
        textOutlines.set(key, hit)
      }
      return hit
    },
    replacesLikeWindows: WIN_FAMILIES,
    covers: (char, style) => inner.covers(char, glyphStyle(style)),
    standIn: (char, style) => {
      const e = resolveEntry(style)
      if (!e?.font.charToGlyphIndex) return undefined
      if (e.font.charToGlyphIndex(char) !== 0 && !KEYCAP_RE.test(char)) return undefined
      for (const standIn of standInFaces(char, !!e.sans)) {
        const own = resolveEntry(glyphStyle({ ...style, standIn }))
        if (own && !own.substituted && own.font.charToGlyphIndex?.(char)) return own.family
      }
      return undefined
    },
    thickens: (style) => inner.thickens(glyphStyle(style)),
    upright: (char, style) => {
      style = glyphStyle(style)
      const fb = scriptFallbackFor(char, resolveEntry(style), style)
      return inner.upright(char, fb ? withFallback(style, fb) : style)
    },
    widthsVersion: gtVersion,
    // Complex scripts (ligatures/contextual forms) prefer HarfBuzz shaped metrics — the
    // per-glyph accumulation measures isolated forms, drifting from actual drawing; falls back
    // to the original path when not ready or no font
    measure: (text, style) => {
      style = glyphStyle(style)
      const shaped = shapedMeasure(
        text,
        style.fontSizePx,
        style.bold,
        style.italic,
        prefFaceFor(style, text),
      )
      if (shaped != null) return shaped
      // Private faces (cloud/DFonts/embeds: FontFace registration can land on a sibling
      // style file of the same family) and variable fonts (instancing drift): the
      // file's advances run a few percent off Chromium's rendering, visually swallowing word
      // spaces — take the renderer's measureText as ground truth (cached, refined in batch)
      const e = resolveEntry(style)
      const fb = scriptFallbackFor(text, e, style)
      if (fb) return provider.measure(text, withFallback(style, fb))
      // A space has nothing to draw, so it is as wide as the file says and PowerPoint sets it;
      // the page gives the one of Noto Sans CJK KR its Korean form (0.28em for 0.225em)
      const blank = !text.trim() && !e?.variable
      // Characters that make up one picture: what the emoji font joins them into, the page knows
      const joined = !!e && EMOJI_JOINED_RE.test(text)
      if ((e?.gtruth && !blank) || joined) {
        // A face that has to be made bold: the letters as they are, and PowerPoint's step
        const bold = style.bold && !e.font.boldStep
        const gt = gtMeasure(text, e.family, style.fontSizePx, bold, style.italic, e.face)
        if (gt != null) return boldWidth(gt, text, style, e.font)
        if (joined) return inner.measure([...text][0]!, style)
      }
      return inner.measure(text, style)
    },
    // Substituted fonts return the substitute family; the renderer draws with it (same font file for measuring/drawing)
    displayFamily: (style, text) => {
      const fb = text != null ? scriptFallbackFor(text, resolveEntry(style), style) : undefined
      if (fb) return resolveEntry(withFallback(style, fb))?.family ?? fb
      return (
        (text != null
          ? shapedFamily(text, prefFaceFor(style, text), style.bold, style.italic)
          : null) ??
        resolveEntry(style)?.family ??
        style.fontFamily
      )
    },
    substituted: (style) => resolveEntry(style)?.substituted === true,
  }
  return provider
}
