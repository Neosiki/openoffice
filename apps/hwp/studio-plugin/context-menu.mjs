/**
 * The rows of the editor's right-click menu, with submenus, and the keys of an open one. The
 * studio's ContextMenu places it, closes it and shows it; its own rows know no submenu and no key but
 * Escape, so a letter typed at an open menu went into the document behind it.
 *
 * An item is { type: 'separator' }, { type: 'command', commandId, params?, label?, shortcut? } or
 * { type: 'menu', label, items }. A menu opens when it is pointed at, clicked or entered by a key.
 */

const el = (tag, className, ...children) => {
  const node = globalThis.document.createElement(tag)
  if (className) node.className = className
  node.append(...children)
  return node
}

const ROWS = ':scope > .md-item, :scope > .md-sub'
const isOff = (row) => row.classList.contains('disabled')

/**
 * Fills `menu` with the items. `host` is the studio's side of it: its command registry and
 * dispatcher, how it prints a shortcut, and `close`.
 */
export function fillContextMenu(menu, items, host) {
  installStyle()
  menu.setAttribute('role', 'menu')
  for (const item of items) {
    const row = rowOf(item, host)
    if (row) menu.append(row)
  }
  // the pointer takes over from the keys
  menu.addEventListener('mouseover', (event) => {
    const row = event.target.closest?.('.md-item, .md-sub')
    if (row && !row.classList.contains('ieum-at')) leaveKeys(menu)
  })
}

function rowOf(item, host) {
  if (item.type === 'separator') return el('div', 'md-sep')
  if (item.type === 'menu') return submenuOf(item, host)
  const { registry, dispatcher, printShortcut, close } = host
  const { commandId, params, label } = item
  const command = registry.get(commandId)
  if (!command) return null
  const row = el('div', 'md-item', label ?? command.label)
  row.dataset.cmd = commandId
  row.setAttribute('role', 'menuitem')
  if (!dispatcher.isEnabled(commandId)) switchOff(row)
  const shortcut = item.shortcut ?? command.shortcutLabel
  if (shortcut) {
    row.append(el('span', 'md-shortcut', printShortcut(shortcut)))
    // a key without Ctrl or Alt starts its item from the open menu, as it does in a cell block
    if (/^[A-Z]$/.test(shortcut)) row.dataset.letter = shortcut
  }
  row.addEventListener('click', (event) => {
    event.stopPropagation()
    if (isOff(row)) return
    // closed first: what the command opens may take the keys
    close()
    dispatcher.dispatch(commandId, params)
  })
  return row
}

function submenuOf({ label, items }, host) {
  const panel = el('div', 'md-sub-panel')
  panel.setAttribute('role', 'menu')
  const rows = items.map((item) => rowOf(item, host)).filter(Boolean)
  if (rows.length === 0) return null
  panel.append(...rows)
  const row = el('div', 'md-sub', el('span', 'md-label', label), el('span', 'md-arrow', '▶'), panel)
  row.setAttribute('role', 'menuitem')
  row.setAttribute('aria-haspopup', 'menu')
  if (rows.every((own) => isOff(own) || own.className === 'md-sep')) switchOff(row)
  row.addEventListener('mouseenter', () => !isOff(row) && placePanel(panel))
  row.addEventListener('click', (event) => {
    event.stopPropagation()
    if (!isOff(row)) openPanel(row)
  })
  return row
}

const switchOff = (row) => {
  row.classList.add('disabled')
  row.setAttribute('aria-disabled', 'true')
}

/** Keeps a submenu inside the window: on the other side of its row, or further up. */
function placePanel(panel) {
  panel.classList.remove('ieum-left')
  panel.style.top = ''
  const { innerWidth, innerHeight } = globalThis
  if (panel.getBoundingClientRect().right > innerWidth) panel.classList.add('ieum-left')
  const below = panel.getBoundingClientRect().bottom - innerHeight
  if (below > 0) panel.style.top = `${-below - 8}px`
}

const panelOf = (row) => row?.querySelector(':scope > .md-sub-panel')

function openPanel(row) {
  row.classList.add('ieum-open')
  row.setAttribute('aria-expanded', 'true')
  placePanel(panelOf(row))
}

const closePanel = (row) => {
  row.classList.remove('ieum-open')
  row.removeAttribute('aria-expanded')
  goTo(panelOf(row), null)
}

function leaveKeys(menu) {
  for (const row of menu.querySelectorAll('.ieum-at')) row.classList.remove('ieum-at')
  for (const row of menu.querySelectorAll('.ieum-open')) closePanel(row)
}

/** The menu the keys are in: the innermost one opened by them. */
const activeList = (menu) => panelOf([...menu.querySelectorAll('.ieum-open')].pop()) ?? menu

function goTo(list, row) {
  for (const other of list.querySelectorAll('.ieum-at')) other.classList.remove('ieum-at')
  if (!row) return
  row.classList.add('ieum-at')
  row.scrollIntoView?.({ block: 'nearest' })
}

/**
 * A key while the menu is open: arrows, Home and End move, Right and Left go into a submenu and
 * out, Enter and the letter an item shows start it. True when the menu took the key; it takes all
 * but Escape, which closes it, so nothing is typed into the document.
 */
export function contextMenuKey(menu, event) {
  const list = activeList(menu)
  const within = list !== menu
  if (event.key === 'Escape' && !within) return false
  event.preventDefault()
  event.stopPropagation()
  if (event.ctrlKey || event.altKey || event.metaKey) return true
  const rows = [...list.querySelectorAll(ROWS)].filter((row) => !isOff(row))
  const at = rows.findIndex((row) => row.classList.contains('ieum-at'))
  const enter = (row) => {
    if (!panelOf(row)) return row?.click()
    openPanel(row)
    goTo(panelOf(row), panelOf(row).querySelector('.md-item:not(.disabled)'))
    return undefined
  }
  const step = (way) => goTo(list, rows[(at + way + rows.length) % rows.length])
  const keys = {
    ArrowDown: () => step(1),
    ArrowUp: () => step(at === -1 ? 0 : -1),
    Home: () => goTo(list, rows[0]),
    End: () => goTo(list, rows[rows.length - 1]),
    ArrowRight: () => panelOf(rows[at]) && enter(rows[at]),
    ArrowLeft: () => within && closePanel(list.parentElement),
    Escape: () => closePanel(list.parentElement),
    Enter: () => enter(rows[at]),
    ' ': () => enter(rows[at]),
  }
  if (rows.length > 0 && keys[event.key]) {
    keys[event.key]()
    return true
  }
  const letter = /^Key([A-Z])$/.exec(event.code ?? '')?.[1]
  if (letter && !event.shiftKey) {
    // the open menu's own items first, then those of its submenus
    const hits = [...menu.querySelectorAll(`.md-item[data-letter="${letter}"]:not(.disabled)`)]
    ;(hits.find((row) => row.parentElement === list) ?? hits[0])?.click()
  }
  return true
}

const STYLE_ID = 'ieum-context-menu'

export const CONTEXT_MENU_CSS = `
.context-menu .md-item, .context-menu .md-sub { padding-left: 16px; }
.context-menu { max-height: calc(100vh - 8px); }
.context-menu .ieum-at { background: var(--ui-selected); color: var(--color-primary-dark); }
.context-menu .md-sub.ieum-open > .md-sub-panel { display: block; }
.context-menu .md-sub-panel.ieum-left { left: auto; right: 100%; }
`

function installStyle(doc = globalThis.document) {
  if (doc.getElementById(STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = STYLE_ID
  style.textContent = CONTEXT_MENU_CSS
  doc.head.append(style)
}
