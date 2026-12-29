/**
 * 셀 테두리/배경: the lines, the fill and the diagonals of the chosen cells, each on their own or as
 * if they were one cell. The fields, their letters and what each does to the cells are Hancom
 * Hangul 2024's (table-look.mjs tells the rules); the look is the editor's own.
 */
import { diagonalFields, edgePicker, fillFields, lineFields } from './table-look-fields.mjs'
import { openPropsDialog } from './table-props-dialog.mjs'

/**
 * Opens the dialog. `one` draws over the block as one cell (하나의 셀처럼 적용), `tab` is the tab it
 * opens on: 'border', 'background' or 'diagonal'. False when no cell is chosen.
 *
 * `host` has the dialogs' `open`, the commands and `say`.
 */
export function openLookDialog(host, services, { one = false, tab = 'border' } = {}) {
  const { commands, say } = host
  let every = false
  const read = () => commands.lookOf(services, { every, one })
  const first = read()
  if (!first) return false
  let line, edges, fill, diagonal, instant

  const show = (options) => {
    const look = read()
    if (!look) return
    if (!options?.keep) line.show(look.line)
    edges.show(look.lines, options)
    fill.show(look.fill)
    diagonal.show(look.diagonal)
  }
  const apply = () => {
    const change = { lines: edges.lines, props: { ...fill.props, ...diagonal.props } }
    return commands.changeLook(services, change, { every, one })
  }

  const borderTab = (form) => (panel) => {
    instant = form.check(say('선 모양 바로 적용', 'Apply the line at once'), {
      key: 'I',
      checked: true,
      onChange: () => edges.lineChosen(),
    })
    line = lineFields(form, { value: first.line, onChange: () => edges.lineChosen() })
    edges = edgePicker(form, {
      lines: first.lines,
      choice: line.choice,
      instant: () => instant.value,
      inner: !one,
    })
    const side = globalThis.document.createElement('div')
    side.className = 'ieum-stack'
    side.append(line.node, form.row(instant.node))
    const two = globalThis.document.createElement('div')
    two.className = 'ieum-two'
    two.append(side, edges.node)
    panel.append(form.section(say('테두리', 'Borders'), two))
  }
  const fillTab = (form) => (panel) => {
    fill = fillFields(form, first.fill)
    panel.append(form.section(say('채우기', 'Fill'), fill.node))
  }
  const diagonalTab = (form) => (panel) => {
    diagonal = diagonalFields(form, first.diagonal, { center: !one })
    panel.append(form.section(say('대각선', 'Diagonals'), diagonal.node))
  }

  const tabs = ['border', 'background', 'diagonal']
  host.open({
    title: say('셀 테두리/배경', 'Cell Borders/Shading'),
    width: 540,
    confirm: { text: say('설정', 'OK'), key: 'D' },
    buttons: [
      {
        text: say('표 테두리/배경...', 'Table Borders/Shading...'),
        key: 'P',
        at: 'start',
        run(form) {
          const now = form.tabList[form.tabIndex].id
          const tab = now === 'background' ? now : 'border'
          openPropsDialog(host, services, { tab, whole: true })
        },
      },
      {
        text: say('적용', 'Apply'),
        key: '9',
        at: 'end',
        run() {
          // the edges stay down, so that another line can be tried on them
          if (apply()) show({ keep: true })
        },
      },
    ],
    build(form, body) {
      form.tabs(
        body,
        [
          { id: tabs[0], text: say('테두리', 'Borders'), build: borderTab(form) },
          { id: tabs[1], text: say('배경', 'Shading'), build: fillTab(form) },
          { id: tabs[2], text: say('대각선', 'Diagonals'), build: diagonalTab(form) },
        ],
        Math.max(0, tabs.indexOf(tab)),
      )
      if (one) return
      const scope = form.choice(
        [
          { value: false, key: 'S', text: say('선택된 셀', 'Selected cells') },
          { value: true, key: 'E', text: say('모든 셀', 'Every cell') },
        ],
        {
          value: false,
          plain: true,
          name: say('적용 범위', 'Apply to'),
          onChange(next) {
            every = next
            show()
          },
        },
      )
      // Hangul's letters for these on the background tab, where S and E are a picture's
      scope.parts.forEach(({ input }, i) => form.access('56'[i], input, () => input.click()))
      const row = form.row(form.label(say('적용 범위', 'Apply to')), scope.node)
      row.classList.add('ieum-scope')
      body.append(row)
    },
    apply,
  })
  return true
}
