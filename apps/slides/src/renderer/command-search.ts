/** Finding a command of the ribbon by what it is called, and pressing its button for whoever asked. */
import type { Lang } from '@genoffice/i18n'
import type { Command, Name } from './command-catalog'
import { tIn, type StringKey } from './i18n/locale'

export const nameIn = (lang: Lang, name: Name): string =>
  typeof name === 'string' ? tIn(lang, name) : name(lang)

/** A tip says more than the name of its button: "Cut (Ctrl+X)", "Pen: draw on the slide" */
export function shortName(lang: Lang, name: Name): string {
  const text = nameIn(lang, name)
  return typeof name === 'string' && /Tip(?:Default)?$/.test(name)
    ? text.split(/\s*[(（:：]/)[0]!
    : text
}

const plain = (text: string) => text.normalize('NFKC').toLowerCase()
/** Without what is not typed: spaces and signs */
const tight = (text: string) => plain(text).replace(/[^\p{L}\p{M}\p{N}%+]+/gu, '')

/** How well a text answers to what was typed, 0 the best; null when it does not */
function match(text: string, typed: string): number | null {
  const all = tight(text)
  if (all === typed) return 0
  if (all.startsWith(typed)) return 1
  if (
    plain(text)
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .some((word) => word.startsWith(typed))
  )
    return 2
  return all.includes(typed) ? 3 : null
}

export interface Found {
  command: Command
  name: string
  /** the tab and the menus it is in */
  path: string
}

export function describe(command: Command, lang: Lang, tabName: (c: Command) => string): Found {
  const menus = command.menus.map((menu) => shortName(lang, menu).replace(/…$/, ''))
  return {
    command,
    name: shortName(lang, command.name),
    path: [tabName(command), ...menus].join(' › '),
  }
}

/**
 * The commands that answer to `typed`, the best first: by name in the language of the app or in
 * English, or when every word is somewhere in the name and where it is found.
 */
export function searchCommands(
  commands: readonly Command[],
  typed: string,
  lang: Lang,
  tabKey: (c: Command) => StringKey,
  usable: (c: Command) => boolean,
): Found[] {
  const query = tight(typed)
  if (!query) return []
  const words = plain(typed).split(/\s+/).map(tight).filter(Boolean)
  const hits: Array<{ found: Found; rank: number }> = []
  for (const command of commands) {
    const found = describe(command, lang, (c) => tIn(lang, tabKey(c)))
    const english = describe(command, 'en', (c) => tIn('en', tabKey(c)))
    const own = match(found.name, query)
    const other = match(english.name, query)
    const everywhere = tight([found.path, found.name, english.path, english.name].join(' '))
    const rank =
      own ?? (other !== null ? other + 4 : words.every((w) => everywhere.includes(w)) ? 8 : null)
    if (rank !== null) hits.push({ found, rank: rank + (usable(command) ? 0 : 0.5) })
  }
  return hits
    .sort((a, b) => a.rank - b.rank || a.found.name.length - b.found.name.length)
    .map(({ found }) => found)
}

// ── Pressing it ─────────────────────────────────────────────────────────
const said = (text: string | null | undefined) =>
  (text ?? '').replace(/\s+/g, ' ').trim().replace(/…$/, '')

/** The control in `root` that has one of these names, on it or in its tip */
export function findControl(root: ParentNode, names: readonly string[]): HTMLElement | null {
  const wanted = new Set(names.map(said))
  const has = (text: string | null | undefined) => wanted.has(said(text))
  const all = [...root.querySelectorAll<HTMLElement>('button:not([data-rb-fold]), input')]
  return (
    all.find(
      (el) =>
        has(el.textContent) || [...el.querySelectorAll('span')].some((s) => has(s.textContent)),
    ) ??
    all.find((el) => has(el.getAttribute('aria-label')) || has(el.getAttribute('data-tip'))) ??
    null
  )
}

/** As the mouse does it: some tools act when the button goes down, so that the text keeps its caret */
function press(el: HTMLElement): void {
  const event = (type: string) =>
    new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, detail: 1 })
  if (el instanceof HTMLInputElement) return el.focus()
  el.dispatchEvent(event('mousedown'))
  el.dispatchEvent(event('mouseup'))
  el.dispatchEvent(event('click'))
}
const settled = () => new Promise<void>((done) => setTimeout(done, 30))
const isOff = (el: HTMLElement) =>
  (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true'

/** Shows where a button is that does nothing now */
function pointOut(el: HTMLElement): void {
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  el.classList.add('rb-found')
  window.setTimeout(() => el.classList.remove('rb-found'), 1600)
}

/**
 * Presses the button of a command: its tab is up already. `missing` is a command that is not there for
 * what is selected, or a name in the catalog that no button has.
 */
export async function pressCommand(
  command: Command,
  root: () => HTMLElement | null,
  lang: Lang,
): Promise<'done' | 'off' | 'missing'> {
  await settled()
  const body = root()
  if (!body) return 'missing'
  const names = (name: Name) =>
    name === command.name && command.says
      ? command.says.map((key) => tIn(lang, key))
      : [nameIn(lang, name)]
  const [menu] = command.menus
  const first = names(menu ?? command.name)
  let at = findControl(body, first)
  let direct = !menu
  if (!at)
    // the groups that are folded on a narrow window: a folded gallery is open with its group
    for (const fold of body.querySelectorAll<HTMLElement>('[data-rb-fold]')) {
      press(fold)
      await settled()
      at = findControl(body, first)
      if (!at && menu) {
        at = findControl(body, names(command.name))
        direct = !!at
      }
      if (at) break
      press(fold)
      await settled()
    }
  if (!at) return 'missing'
  if (isOff(at)) {
    pointOut(at)
    return 'off'
  }
  if (direct) {
    press(at)
    return 'done'
  }
  const wrap = at.closest('.rb-drop-wrap') ?? body
  press(at.querySelector<HTMLElement>('.rb-caret-hit') ?? at)
  await settled()
  const drop = wrap.querySelector('.rb-drop, .rb-color-pop')
  const item = drop && findControl(drop, names(command.name))
  if (!item) return 'missing'
  if (isOff(item)) {
    pointOut(item)
    return 'off'
  }
  press(item)
  return 'done'
}

// ── The ones used last ──────────────────────────────────────────────────
const RECENT_KEY = 'ai-slides-recent-commands'
const RECENT_MOST = 6

export function recentCommands(commands: readonly Command[]): Command[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    if (!Array.isArray(ids)) return []
    return ids.flatMap((id) => commands.find((c) => c.id === id) ?? [])
  } catch {
    return []
  }
}
export function rememberCommand(id: string, commands: readonly Command[]): void {
  const ids = [
    id,
    ...recentCommands(commands)
      .map((c) => c.id)
      .filter((other) => other !== id),
  ]
  localStorage.setItem(RECENT_KEY, JSON.stringify(ids.slice(0, RECENT_MOST)))
}
