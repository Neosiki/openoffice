/**
 * The editing page as the app shows it: the kit's own page with the app's
 * language and theme, and without what belongs to the kit's maker (its name
 * and mark, its desktop app, its community, its account and updates).
 *
 * The kit is not changed: a small folder of ours holds the changed page, and a
 * link to the kit's built files.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

/** The kit's languages by the app's; any other app language reads English. */
const LANGUAGES = { ko: 'ko', en: 'en', ja: 'ja', es: 'es', zh: 'zh-CN', 'zh-TW': 'zh-CN' }

/** Parts of the kit's page the app does not show: its menu and mark, its desktop app, the other workbench. */
const HIDDEN = [
  '[data-titlebar] button[aria-label*="OpenFilm"]',
  '[data-desktop-offer]',
  '[data-work-mode]',
]

/** The kit's Export button: the app exports in its place (`App.tsx` hears the message). */
const EXPORT_BUTTON = '[data-titlebar] button[aria-haspopup="dialog"]:has(svg.lucide-upload)'

const escaped = (value) => JSON.stringify(String(value)).replaceAll('<', '\\u003c')

/** Runs in the page before anything else does. */
const beforeStart = ({ language, theme }) => `<script>
try {
  localStorage.setItem('openfilm.language', ${escaped(LANGUAGES[language] ?? 'en')})
  localStorage.setItem('openfilm.theme', ${escaped(theme)})
} catch {}
addEventListener('click', (event) => {
  if (window === parent || !event.target.closest?.(${escaped(EXPORT_BUTTON)})) return
  event.preventDefault()
  event.stopImmediatePropagation()
  parent.postMessage('ieum-video-export', '*')
}, true)
</script>
<style>${HIDDEN.join(',')} { display: none !important; }</style>`

/** Makes the page's folder and returns it. Call again with another look: the next opening has it. */
export function editorPage({ kit, home, look }) {
  const dist = join(kit, 'studio', 'ui', 'dist')
  const dir = join(home, 'editor')
  mkdirSync(dir, { recursive: true })
  const assets = join(dir, 'assets')
  const target = join(dist, 'assets')
  // a link left by another kit folder is made again; only ever a link is taken away here
  const linked = lstatSync(assets, { throwIfNoEntry: false })?.isSymbolicLink()
  if (linked && (!existsSync(assets) || realpathSync(assets) !== realpathSync(target))) {
    unlinkSync(assets)
  }
  if (!existsSync(assets)) symlinkSync(target, assets, 'junction')
  const page = readFileSync(join(dist, 'index.html'), 'utf8')
    .replace(/<title>[^<]*<\/title>/, '<title></title>')
    .replace(/<link rel="icon"[^>]*>/, '')
    .replace(/<head>/, `<head>\n<meta charset="utf-8">\n${beforeStart(look)}`)
  writeFileSync(join(dir, 'index.html'), page)
  return dir
}
