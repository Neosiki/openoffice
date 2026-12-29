/**
 * Form dialogs on the studio's own dialog shell (title, body, button row), with the parts Hancom
 * Hangul's table dialogs are made of and the keys that go with them:
 *
 * - Alt and a letter goes to the field that shows it, "줄 개수(R)". Where the letter cannot be
 *   text (on a box, a button, a choice, in a number) it does so alone, as in Windows dialogs;
 * - Enter confirms from any field, Escape closes, Tab stays inside the dialog;
 * - Ctrl+Tab and Ctrl+Page Up/Down turn the tabs;
 * - the first field has the focus and its value is selected, so that a number can be typed at once;
 * - the arrows in a number go to the next whole one.
 *
 * The look is the shared skin's (dialog-theme.mjs): the parts use the studio's `.dialog-*` classes,
 * and what is new here takes its colours from the same tokens. The studio's class is handed in, as
 * everywhere in this plugin; nothing is imported from it.
 */

const STYLE_ID = 'ieum-dialog-form'

const UNITS_PER_MM = 7200 / 25.4
/** A length of the engine (HWPUNIT) as a field in millimetres shows it; null where there is none. */
export const toMm = (units) => (Number.isFinite(units) ? units / UNITS_PER_MM : null)
/** Hangul cuts the fraction off: 0.50 mm is 141 of its units, 10 mm are 2834. */
export const toUnits = (mm) => Math.floor(mm * UNITS_PER_MM + 1e-6)

const el = (tag, className, ...children) => {
  const node = globalThis.document.createElement(tag)
  if (className) node.className = className
  node.append(...children.filter((child) => child !== null && child !== undefined))
  return node
}

/** The letter or digit of a key by where it sits: a Korean input method hides what it types. */
export function accessLetter(event) {
  const code = String(event?.code ?? '')
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^(Digit|Numpad)\d$/.test(code)) return code.slice(-1)
  return null
}

const TEXT_INPUTS = new Set(['text', 'number', 'search', 'email', 'url', 'tel', 'password'])

/** Whether this letter or digit, typed on the element, belongs to it. A number takes digits. */
export function takesLetter(target, letter) {
  const tag = target?.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return true
  if (tag !== 'INPUT' || !TEXT_INPUTS.has(target.type)) return false
  return target.type !== 'number' || /\d/.test(letter)
}

const onMac = () => /Mac/i.test(globalThis.navigator?.platform ?? '')

/** Whether an element can be seen: not on a tab that is closed. */
const shown = (node) =>
  node.checkVisibility?.({ visibilityProperty: true }) ?? node.getClientRects().length > 0

/** A label with its access letter, "줄 개수(R)", the letter underlined. */
function labelWithKey(text, letter) {
  if (!letter) return [text]
  return [text, el('span', 'ieum-access-key', '(', el('u', '', letter), ')')]
}

/** The dialogs that are open, the one opened last at the end. */
const opened = []

/** The open form dialog the keys belong to, or null when another dialog lies over it. */
function dialogOnTop() {
  const last = opened.at(-1)
  return last?.isTopmostDialog?.() ? last : null
}

/**
 * Keys on a list, before the studio's dialog sees them. An open one keeps them all: Enter there
 * takes the line, and the dialog would press its button. On a closed one Enter confirms, which the
 * studio leaves to the list.
 */
const keysOfList = (event) => {
  const tag = event.target?.tagName
  if (tag === 'OPTION') event.stopPropagation()
  const onTop = tag === 'SELECT' && event.key === 'Enter' && dialogOnTop()
  if (!onTop) return
  event.preventDefault()
  event.stopPropagation()
  onTop.dialog.querySelector('.dialog-btn-primary')?.click()
}

/** Whether a dialog of the editor is open; then no key may act on the document behind it. */
export const dialogOpen = (doc = globalThis.document) =>
  doc?.querySelector?.('.modal-overlay') != null

/**
 * A key the app's main process took before the page could see it (the file keys Alt+N·O·S·V·P, and
 * Ctrl+Tab) and hands back while a dialog is open. True when it is dealt with.
 */
export function dialogTakesKey(name) {
  const dialog = dialogOnTop()
  const letter = /^alt-([a-z])$/.exec(name)?.[1]
  if (letter) {
    dialog?.pressAccess(letter.toUpperCase())
    // whatever the dialog makes of it, a file is not saved or closed behind it
    return true
  }
  if (name === 'ctrl-tab' || name === 'ctrl-shift-tab') {
    return dialog?.turnTab(name === 'ctrl-tab' ? 1 : -1) ?? false
  }
  return false
}

const classes = new WeakMap()

/** The form dialog class on the studio's ModalDialog. */
export function formDialog(ModalDialog) {
  let made = classes.get(ModalDialog)
  if (!made) {
    made = defineFormDialog(ModalDialog)
    classes.set(ModalDialog, made)
  }
  return made
}

function defineFormDialog(ModalDialog) {
  return class FormDialog extends ModalDialog {
    /**
     * `build(form, body)` fills the body with the parts below. `apply(form)` runs on the main
     * button and keeps the dialog open when it returns false. `buttons` are more of them, each
     * { text, key, at, run(form) }, which leave the dialog open unless `run` returns true: `at` is
     * 'start' (the other side of the row), 'main' (beside the main one) or nothing, after Cancel.
     * `say(ko, en)` picks the language.
     */
    constructor({ title, width, say, confirm, cancel, build, apply, buttons = [] }) {
      super(title, width)
      this.say = say
      this.form = { confirm, cancel, build, apply, buttons }
      this.accessKeys = []
      this.tabList = []
      this.firstField = null
    }

    createBody() {
      const body = el('div', 'ieum-form')
      this.form.build(this, body)
      return body
    }

    show() {
      installStyle()
      super.show()
      this.dialog.classList.add('ieum-form-dialog')
      this.dialog.setAttribute('role', 'dialog')
      this.dialog.setAttribute('aria-modal', 'true')
      const title = this.dialog.querySelector('.dialog-title')
      if (title) this.dialog.setAttribute('aria-label', title.firstChild?.textContent ?? '')
      const footer = this.dialog.querySelector('.dialog-footer')
      const [main, cancel] = footer?.querySelectorAll('.dialog-btn') ?? []
      const { confirm } = this.form
      if (main) {
        main.replaceChildren(...labelWithKey(confirm.text, confirm.key))
        this.access(confirm.key, main, () => main.click())
      }
      if (cancel) cancel.textContent = this.form.cancel
      for (const { text, key, at, run } of this.form.buttons) {
        const button = el('button', 'dialog-btn', ...labelWithKey(text, key))
        button.type = 'button'
        if (at === 'start') button.classList.add('ieum-footer-start')
        button.addEventListener('click', () => {
          if (run(this) === true) this.hide()
        })
        footer?.insertBefore(button, { start: footer.firstChild, main: cancel }[at] ?? null)
        this.access(key, button, () => button.click())
      }
      opened.push(this)
      globalThis.window?.addEventListener('keydown', keysOfList, true)
      this.focusOn(this.firstField ?? main)
    }

    hide() {
      const at = opened.indexOf(this)
      if (at >= 0) opened.splice(at, 1)
      if (opened.length === 0) globalThis.window?.removeEventListener('keydown', keysOfList, true)
      super.hide()
    }

    onConfirm() {
      return this.form.apply(this) !== false
    }

    /** Enter confirms from every field; only a text of several lines keeps it. */
    shouldConfirmOnEnter(target) {
      return target?.tagName !== 'TEXTAREA'
    }

    focusOn(node) {
      node?.focus?.()
      if (node?.tagName === 'INPUT' && TEXT_INPUTS.has(node.type)) node.select()
    }

    /** `letter` goes to `node`, and does `act` there (by default the focus moves to it). */
    access(letter, node, act = () => this.focusOn(node)) {
      if (letter) this.accessKeys.push({ letter: letter.toUpperCase(), node, act })
    }

    /** What the letter's field does; false when no field that shows has it. */
    pressAccess(letter) {
      const hit = this.accessKeys.find(
        ({ letter: own, node }) =>
          own === letter && !node.disabled && shown(node.labels?.[0] ?? node),
      )
      hit?.act()
      return hit !== undefined
    }

    onDialogKey(event) {
      if (event.ctrlKey || event.metaKey) {
        const step = { PageDown: 1, PageUp: -1 }[event.key]
        return step !== undefined && this.turnTab(step)
      }
      const letter = accessLetter(event)
      if (!letter) return false
      // Option with a letter types a character on a Mac
      if ((!event.altKey || onMac()) && takesLetter(event.target, letter)) return false
      return this.pressAccess(letter)
    }

    /** Tab goes round inside the dialog; a set of choices is one stop. */
    onTabKey(event) {
      if (event.ctrlKey) return this.turnTab(event.shiftKey ? -1 : 1)
      const stops = [
        ...this.dialog.querySelectorAll('button, input, select, textarea, [tabindex="0"]'),
      ].filter((node) => {
        if (node.disabled || node.tabIndex < 0 || node.parentElement?.tagName === 'SELECT')
          return false
        if (!shown(node.labels?.[0] ?? node)) return false
        if (node.type !== 'radio' || node.checked) return true
        const set = [...this.dialog.querySelectorAll('input[type="radio"]')].filter(
          (other) => other.name === node.name && !other.disabled,
        )
        return !set.some((other) => other.checked) && set[0] === node
      })
      if (stops.length === 0) return false
      const at = stops.indexOf(event.target)
      const step = event.shiftKey ? -1 : 1
      const from = at === -1 ? (step === 1 ? -1 : 0) : at
      this.focusOn(stops[(from + step + stops.length) % stops.length])
      return true
    }

    // ── the parts ──────────────────────────────────────────────────────────────

    /** The first field: it has the focus when the dialog opens. */
    first(node) {
      this.firstField ??= node
      return node
    }

    section(title, ...children) {
      return el('div', 'dialog-section', el('div', 'dialog-section-title', title), ...children)
    }

    row(...children) {
      return el('div', 'dialog-row', ...children)
    }

    /**
     * A number with its unit. An empty field says that the cells differ, and stays out of what is
     * applied until something is typed: `value` is null then. The arrows go to the next whole
     * number, 1.80 to 2.00 to 3.00, as Hangul's do; that is what a step of 1 does by itself.
     */
    number({ value, min = 0, max = Infinity, digits = 0, unit = '', key, name, width, onChange }) {
      const input = el('input', 'dialog-input')
      input.type = 'number'
      input.step = '1'
      input.min = String(min)
      if (Number.isFinite(max)) input.max = String(max)
      if (name) input.setAttribute('aria-label', name)
      if (width) input.style.width = `${width}px`
      const print = (number) => number.toFixed(digits)
      const read = () => {
        const typed = Number.parseFloat(input.value)
        return Number.isFinite(typed) ? Math.min(max, Math.max(min, typed)) : null
      }
      const write = (number) => {
        input.value = number === null || number === undefined ? '' : print(number)
      }
      const move = (way) => {
        if (way > 0) input.stepUp()
        else input.stepDown()
        write(read())
        onChange?.(read())
      }
      input.addEventListener('input', () => onChange?.(read()))
      input.addEventListener('change', () => write(read()))
      write(value)
      this.access(key, input)
      const field = {
        input,
        node: el('span', 'ieum-field', input, unit ? el('span', 'dialog-unit', unit) : null),
        move,
        get value() {
          return read()
        },
        set value(number) {
          write(number)
        },
        enable(on) {
          input.disabled = !on
        },
      }
      return field
    }

    /** Text in front of a field. A click on it goes to the field, as the letter does. */
    label(text, key, control) {
      const label = el('label', 'dialog-label', ...labelWithKey(text, key))
      const target = control?.input ?? control
      if (target) {
        target.id ||= `ieum-field-${(fieldNumber += 1)}`
        label.htmlFor = target.id
      }
      return label
    }

    /** A box to tick. `checked` null shows that the cells differ. */
    check(text, { key, checked = false, onChange } = {}) {
      const input = el('input')
      input.type = 'checkbox'
      input.checked = checked === true
      input.indeterminate = checked === null
      const node = el('label', 'dialog-checkbox', input, el('span', '', ...labelWithKey(text, key)))
      input.addEventListener('change', () => onChange?.(input.checked))
      this.access(key, input, () => {
        input.focus()
        input.click()
      })
      return choiceField(input, node)
    }

    /**
     * One of several, as named buttons: [{ value, text, key, icon }]. `icon` is an SVG element;
     * with `captions` the text stands beside it, otherwise it is what the button says when pointed
     * at. `plain` ones are radio buttons with their text; `parts` has each to place on its own.
     */
    choice(options, { value, onChange, captions = false, plain, name, className = '' } = {}) {
      const group = `ieum-choice-${(fieldNumber += 1)}`
      const node = el('span', `ieum-choice ${className}`.trim())
      node.setAttribute('role', 'radiogroup')
      if (name) node.setAttribute('aria-label', name)
      const parts = options.map((option) => {
        const input = el('input')
        input.type = 'radio'
        input.name = group
        input.value = String(option.value)
        input.checked = option.value === value
        const part = plain
          ? el(
              'label',
              'dialog-checkbox',
              input,
              el('span', '', ...labelWithKey(option.text, option.key)),
            )
          : toggle(input, option, captions)
        input.addEventListener('change', () => {
          if (input.checked) onChange?.(option.value)
        })
        this.access(option.key, input, () => {
          input.focus()
          input.click()
        })
        node.append(part)
        return { input, option, part }
      })
      return {
        node,
        parts,
        get value() {
          return parts.find(({ input }) => input.checked)?.option.value ?? null
        },
        set value(next) {
          for (const { input, option } of parts) input.checked = option.value === next
        },
        enable(on) {
          for (const { input } of parts) input.disabled = !on
        },
        get input() {
          return (parts.find(({ input }) => input.checked) ?? parts[0]).input
        },
      }
    }

    /** A button that does something at once, with a picture before its text. */
    command(text, key, icon, run) {
      const button = el(
        'button',
        'ieum-command',
        icon,
        el('span', 'ieum-toggle-text', ...labelWithKey(text, key)),
      )
      button.type = 'button'
      button.addEventListener('click', run)
      this.access(key, button, () => {
        button.focus()
        button.click()
      })
      return button
    }

    /** A button that stays down: { text, key, icon }. */
    press({ text, key, icon, onChange }, { captions = false, className = '' } = {}) {
      const input = el('input')
      input.type = 'checkbox'
      const node = toggle(input, { text, key, icon }, captions)
      if (className) node.classList.add(...className.split(' '))
      input.addEventListener('change', () => onChange?.(input.checked))
      this.access(key, input, () => {
        input.focus()
        input.click()
      })
      return choiceField(input, node)
    }

    /** One of a list: [value, text, icon?]. `value` null shows that the cells differ. */
    select(options, { value, key, name, onChange, width } = {}) {
      const input = el('select', 'dialog-select')
      if (name) input.setAttribute('aria-label', name)
      if (width) input.style.width = `${width}px`
      if (options.some(([, , icon]) => icon)) {
        input.classList.add('ieum-sample-select')
        // the chosen line shows its picture in the closed field too
        input.append(el('button', '', el('selectedcontent')))
      }
      const none = el('option')
      none.value = ''
      none.hidden = true
      input.append(none)
      for (const [own, text, icon] of options) {
        const option = el('option', '', icon ?? null, el('span', '', text))
        option.value = String(own)
        input.append(option)
      }
      const write = (next) => {
        input.value = next === null || next === undefined ? '' : String(next)
      }
      write(value)
      const read = () => {
        const hit = options.find(([own]) => String(own) === input.value)
        return hit ? hit[0] : null
      }
      input.addEventListener('change', () => onChange?.(read()))
      this.access(key, input)
      return {
        input,
        node: input,
        get value() {
          return read()
        },
        set value(next) {
          write(next)
        },
        enable(on) {
          input.disabled = !on
        },
      }
    }

    /** A colour. `value` null shows that the cells differ, and is not applied until one is picked. */
    color({ value, key, name, onChange } = {}) {
      const input = el('input', 'ieum-color')
      input.type = 'color'
      if (name) input.setAttribute('aria-label', name)
      let known = false
      const write = (next) => {
        known = typeof next === 'string'
        if (known) input.value = next
        input.classList.toggle('ieum-mixed', !known)
      }
      write(value)
      const pick = () => {
        write(input.value)
        onChange?.(input.value)
      }
      input.addEventListener('input', pick)
      input.addEventListener('change', pick)
      this.access(key, input)
      return {
        input,
        node: input,
        get value() {
          return known ? input.value : null
        },
        set value(next) {
          write(next)
        },
        enable(on) {
          input.disabled = !on
        },
      }
    }

    text({ value = '', key, name, onChange } = {}) {
      const input = el('input', 'dialog-text-input')
      input.type = 'text'
      input.value = value
      if (name) input.setAttribute('aria-label', name)
      input.addEventListener('input', () => onChange?.(input.value))
      this.access(key, input)
      return { input, node: input, enable: (on) => (input.disabled = !on) }
    }

    /** 모두: two buttons that move several numbers at once, each to its own next whole one. */
    together(text, key, fields) {
      const buttons = [1, -1].map((way) => {
        const button = el('button', 'ieum-step', stepIcon(way))
        button.type = 'button'
        button.setAttribute('aria-label', `${text} ${way > 0 ? '+' : '−'}`)
        button.addEventListener('click', () => {
          for (const field of fields) field.move(way)
        })
        return button
      })
      const node = el(
        'span',
        'ieum-together',
        el('span', 'dialog-label', ...labelWithKey(text, key)),
        el('span', 'ieum-steps', ...buttons),
      )
      node.addEventListener('keydown', (event) => {
        const way = { ArrowUp: 1, ArrowDown: -1 }[event.key]
        if (!way) return
        event.preventDefault()
        for (const field of fields) field.move(way)
      })
      this.access(key, buttons[0])
      return {
        node,
        enable(on) {
          for (const button of buttons) button.disabled = !on
        },
      }
    }

    /**
     * Tabs over the whole body: [{ id, text, build(panel) }]. Each panel has its own letters.
     * `onOpen` is told which one is open, the first time too.
     */
    tabs(body, tabs, open = 0, onOpen = undefined) {
      const bar = el('div', 'dialog-tabs')
      bar.setAttribute('role', 'tablist')
      const panels = el('div', 'ieum-panels')
      this.tabList = tabs.map(({ id, text, build }, i) => {
        const button = el('button', 'dialog-tab', text)
        button.type = 'button'
        button.dataset.tab = id
        button.setAttribute('role', 'tab')
        button.addEventListener('click', () => this.openTab(i))
        const panel = el('div', 'ieum-panel')
        panel.dataset.tab = id
        panel.setAttribute('role', 'tabpanel')
        build(panel)
        bar.append(button)
        panels.append(panel)
        return { id, button, panel }
      })
      body.classList.add('ieum-form-tabs')
      body.append(bar, panels)
      this.onOpenTab = onOpen
      this.openTab(open)
    }

    openTab(index) {
      this.tabList.forEach(({ button, panel }, i) => {
        const on = i === index
        button.classList.toggle('active', on)
        button.setAttribute('aria-selected', String(on))
        button.tabIndex = on ? 0 : -1
        panel.classList.toggle('active', on)
      })
      this.tabIndex = index
      this.onOpenTab?.(this.tabList[index].id)
    }

    /** The next or the previous tab, round; false without tabs. */
    turnTab(step) {
      const count = this.tabList.length
      if (count < 2) return false
      this.openTab((this.tabIndex + step + count) % count)
      this.tabList[this.tabIndex].button.focus()
      return true
    }
  }
}

let fieldNumber = 0

const choiceField = (input, node) => ({
  input,
  node,
  get value() {
    return input.indeterminate ? null : input.checked
  },
  set value(on) {
    input.checked = on === true
    input.indeterminate = on === null
  },
  enable(on) {
    input.disabled = !on
  },
})

/** A box or a choice drawn as a button with a picture. */
function toggle(input, { text, key, icon }, captions) {
  input.setAttribute('aria-label', text)
  const node = el('label', 'ieum-toggle', input)
  if (icon) node.append(icon)
  if (captions || !icon) node.append(el('span', 'ieum-toggle-text', ...labelWithKey(text, key)))
  else node.title = key ? `${text}(${key})` : text
  return node
}

const SVG = 'http://www.w3.org/2000/svg'

/** An SVG element: tag, attributes, children. */
export function svg(tag, attributes = {}, ...children) {
  const node = globalThis.document.createElementNS(SVG, tag)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value))
  node.append(...children)
  return node
}

const stepIcon = (way) =>
  svg(
    'svg',
    { viewBox: '0 0 10 6', width: 10, height: 6, 'aria-hidden': 'true' },
    svg('path', {
      d: way > 0 ? 'M1 5l4-4 4 4' : 'M1 1l4 4 4-4',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.5,
    }),
  )

/** The skin's token, or the studio's own colour while its old skin is on (the skin is off then). */
const token = (name, studio) => `var(--ieum-dialog-${name}, var(${studio}))`
const INK = token('ink', '--color-text')
const MUTED = token('ink-muted', '--color-text-muted')
const DISABLED = token('ink-disabled', '--color-text-muted')
const FIELD = token('field-surface', '--color-surface')
const FIELD_LINE = token('field-line', '--color-border')
const SOFT_LINE = token('line-soft', '--ui-border-light')
const SUNKEN = token('surface-sunken', '--color-surface')
const ACCENT = token('accent', '--color-primary')
const ACCENT_STRONG = token('accent-strong', '--color-primary')
const ACCENT_SOFT = token('accent-soft', '--color-accent-bg')
const ACCENT_LINE = token('accent-line', '--color-primary')
const FOCUS = token('focus', '--color-primary')
const ROUND = 'var(--ieum-dialog-radius-control, 2px)'

export const DIALOG_FORM_CSS = `
.ieum-form-dialog .dialog-footer { display: flex; justify-content: flex-end; gap: 8px; }
.ieum-form-dialog .ieum-footer-start { margin-right: auto; }
.ieum-form-dialog .dialog-btn { flex: none; white-space: nowrap; }
.ieum-access-key { color: ${MUTED}; }
.dialog-btn-primary .ieum-access-key { color: inherit; opacity: 0.85; }
.ieum-field { display: inline-flex; align-items: center; gap: 4px; }
.ieum-form .dialog-row { display: flex; align-items: center; }
.ieum-form .dialog-label { white-space: nowrap; }
.ieum-form .dialog-checkbox { display: inline-flex; align-items: center; }
.ieum-form .dialog-checkbox:has(input:disabled) { color: ${DISABLED}; cursor: default; }
.ieum-form .dialog-checkbox:has(input:disabled) .ieum-access-key { color: inherit; }
.ieum-form .dialog-label:has(+ * :disabled), .ieum-form .dialog-label:has(+ :disabled) { color: ${DISABLED}; }

.ieum-choice { display: inline-flex; flex-wrap: wrap; gap: 6px; }
.ieum-choice:has(> .dialog-checkbox) { gap: 6px 16px; }
.ieum-toggle, .ieum-command {
  position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-width: 32px; height: 32px; padding: 0 5px; box-sizing: border-box;
  border: 1px solid ${FIELD_LINE}; border-radius: ${ROUND};
  background: ${FIELD}; color: ${INK}; font-size: 12px; cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}
.ieum-toggle > input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: inherit; }
.ieum-toggle > svg, .ieum-command > svg { flex: 0 0 auto; pointer-events: none; }
.ieum-toggle-text { white-space: nowrap; }
.ieum-toggle:hover, .ieum-command:hover { border-color: ${ACCENT_LINE}; background: ${ACCENT_SOFT}; }
.ieum-toggle:has(:checked) { border-color: ${ACCENT}; background: ${ACCENT_SOFT}; color: ${ACCENT_STRONG}; }
.ieum-toggle:has(:focus-visible), .ieum-command:focus-visible { outline: 2px solid ${FOCUS}; outline-offset: 1px; }
.ieum-toggle:has(:disabled), .ieum-command:disabled { border-color: ${SOFT_LINE}; background: ${SUNKEN}; color: ${DISABLED}; cursor: not-allowed; }
.ieum-toggle:has(:disabled) .ieum-access-key, .ieum-command:disabled .ieum-access-key { color: inherit; }

.ieum-sides { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ieum-sides > :first-child, .ieum-sides > :last-child { grid-column: 1 / -1; justify-self: center; min-width: 50%; }
.ieum-below-choice { margin-top: 12px; }
.ieum-split-line .dialog-checkbox { min-width: 96px; }

.ieum-together { display: inline-flex; align-items: center; gap: 6px; }
.ieum-steps { display: inline-grid; }
.ieum-step {
  display: grid; place-items: center; width: 24px; height: 14px; padding: 0;
  border: 1px solid ${FIELD_LINE}; background: ${FIELD}; color: ${MUTED}; cursor: pointer;
}
.ieum-step:first-child { border-radius: ${ROUND} ${ROUND} 0 0; }
.ieum-step:last-child { margin-top: -1px; border-radius: 0 0 ${ROUND} ${ROUND}; }
.ieum-step:hover { background: ${ACCENT_SOFT}; color: ${INK}; }
.ieum-step:focus-visible { outline: 2px solid ${FOCUS}; outline-offset: 1px; z-index: 1; }
.ieum-step:disabled { background: ${SUNKEN}; color: ${DISABLED}; cursor: not-allowed; }

.ieum-color { width: 44px; height: 26px; padding: 2px; border: 1px solid ${FIELD_LINE}; border-radius: ${ROUND}; background: ${FIELD}; cursor: pointer; }
.ieum-color:focus-visible { outline: 2px solid ${FOCUS}; outline-offset: 1px; }
.ieum-color.ieum-mixed::-webkit-color-swatch { background: repeating-linear-gradient(-45deg, ${FIELD_LINE} 0 1px, ${FIELD} 1px 5px) !important; }
.ieum-color:disabled { opacity: 0.45; cursor: not-allowed; }

.dialog-wrap .dialog-body.ieum-form-tabs { display: flex; flex-direction: column; overflow: hidden; }
.ieum-panels { display: grid; flex: 1 1 auto; min-height: 0; overflow: auto; }
.ieum-panel { grid-area: 1 / 1; visibility: hidden; }
.ieum-panel.active { visibility: visible; }

.ieum-sample-select, .ieum-sample-select::picker(select) { appearance: base-select; }
.ieum-sample-select { display: inline-flex; align-items: center; justify-content: space-between; box-sizing: border-box; }
.ieum-sample-select > button { all: unset; flex: 1; min-width: 0; }
.ieum-sample-select selectedcontent, .ieum-sample-select option { display: flex; align-items: center; gap: 8px; white-space: nowrap; }
.ieum-sample-select::picker(select) {
  max-height: 60vh; padding: 4px; border: 1px solid ${FIELD_LINE}; border-radius: ${ROUND};
  background: ${FIELD}; color: ${INK}; box-shadow: var(--shadow-dropdown);
}
.ieum-sample-select option { min-height: 24px; padding: 0 8px; border-radius: ${ROUND}; font-size: 12px; }
.ieum-sample-select option[hidden] { display: none; }
.ieum-sample-select option:hover, .ieum-sample-select option:focus-visible { background: ${ACCENT_SOFT}; outline: none; }
.ieum-sample-select option:checked { color: ${ACCENT_STRONG}; }
.ieum-sample-select option::checkmark { display: none; }
.ieum-sample-select::picker-icon { content: ''; width: 0; height: 0; border: 4px solid transparent; border-top-color: currentColor; border-bottom: 0; }

.ieum-paper { fill: var(--doc-paper, #ffffff); }
.ieum-paper-edge { stroke: ${SOFT_LINE}; }
.ieum-guide { fill: none; stroke: ${SOFT_LINE}; stroke-dasharray: 2 2; }
.ieum-edge-hit { fill: none; stroke: transparent; stroke-width: 12; cursor: pointer; }
.ieum-edge-hit:hover { stroke: color-mix(in srgb, ${ACCENT} 18%, transparent); }
.ieum-edges-picture { display: block; width: 100%; height: auto; }
.ieum-swatch { display: block; max-width: 100%; border: 1px solid ${SOFT_LINE}; box-sizing: border-box; }
.ieum-stack { display: grid; gap: 10px; align-content: start; }
.ieum-pairs { display: grid; grid-template-columns: auto auto; gap: 10px 24px; justify-content: start; }
.ieum-two { display: grid; grid-template-columns: minmax(0, 1fr) 220px; gap: 20px; align-items: start; }
.ieum-line-fields .dialog-label, .ieum-fill .dialog-label { min-width: 56px; }
.ieum-under { display: grid; margin: 2px 0 0 20px; }
.ieum-under:not(:last-child) { margin-bottom: 10px; }
.ieum-fill { display: grid; grid-template-columns: minmax(0, 1fr) 160px; gap: 20px; align-items: start; }
.ieum-fill-fields { display: grid; gap: 8px; justify-items: start; }
.ieum-question { margin: 0; padding: 4px 0; color: ${INK}; font-size: 13px; line-height: 1.6; }
.ieum-note { margin: 0; color: ${MUTED}; font-size: 11px; line-height: 1.5; }
.ieum-diagonal { display: grid; gap: 4px; }
.ieum-edges { display: grid; gap: 6px; grid-template-columns: 32px 1fr 32px 32px; grid-template-rows: 32px 32px 1fr 32px; align-items: center; justify-items: center; }
.ieum-edges > .ieum-edges-picture { grid-area: 2 / 1 / 5 / 4; }
.ieum-edge-left { grid-area: 1 / 1; }
.ieum-edge-down { grid-area: 1 / 2; }
.ieum-edge-right { grid-area: 1 / 3; }
.ieum-edge-top { grid-area: 2 / 4; }
.ieum-edge-across { grid-area: 3 / 4; }
.ieum-edge-bottom { grid-area: 4 / 4; }
.ieum-edge-groups { grid-area: 5 / 1 / 6 / 5; justify-self: stretch; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 6px; }
.ieum-edge-groups > * { flex-direction: column; gap: 2px; height: 46px; font-size: 11px; }
.ieum-edges:not(.ieum-edges-inner) .ieum-edge-groups { justify-self: center; min-width: 96px; }
.ieum-scope { margin-top: 12px; }
.ieum-value { font-size: 12px; }
.ieum-value + .ieum-value { margin-left: 16px; }
.ieum-titled { display: grid; gap: 4px; justify-items: start; margin-bottom: 8px; }
.ieum-titled > .dialog-label, .ieum-diagonal > .dialog-label { text-align: left; }
.ieum-tall .ieum-toggle { flex-direction: column; gap: 4px; height: 58px; min-width: 104px; }
.ieum-three { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.ieum-three .ieum-toggle { min-width: 0; padding: 0 2px; font-size: 11px; }
.ieum-three .ieum-toggle-text { white-space: normal; text-align: center; line-height: 1.25; }
.ieum-under .ieum-toggle { height: 36px; }
.ieum-nine { display: grid; grid-template-columns: repeat(3, 40px); gap: 6px; }
.ieum-nine .ieum-toggle { height: 40px; }
.ieum-caption { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 24px; align-items: start; }
.ieum-caption .dialog-label { min-width: 88px; }
.ieum-margins-all { display: flex; align-items: center; gap: 24px; }
.ieum-margins, .ieum-pair { display: grid; grid-template-columns: auto auto auto auto; gap: 8px 10px; align-items: center; justify-content: start; }
.ieum-sizes { display: grid; grid-template-columns: repeat(4, auto); gap: 8px; align-items: center; justify-content: start; }
.ieum-sizes .dialog-label { min-width: 0; }
.ieum-halves { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 24px; align-items: start; }
.ieum-halves .ieum-stack { gap: 8px; justify-items: start; }

@media (max-width: 560px) { .ieum-two, .ieum-fill { grid-template-columns: minmax(0, 1fr); } }
@media (prefers-reduced-motion: reduce) { .ieum-toggle, .ieum-command { transition: none; } }
`

function installStyle(doc = globalThis.document) {
  if (doc.getElementById(STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = STYLE_ID
  style.textContent = DIALOG_FORM_CSS
  doc.head.append(style)
}
