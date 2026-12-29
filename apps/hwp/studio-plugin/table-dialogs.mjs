/**
 * The dialogs of the table commands, with the fields, the first values and the access letters of
 * Hancom Hangul 2024 (looked at through its own automation, 2026-12-25; the pictures here are the
 * app's own): 표 만들기, 셀 나누기, 줄/칸 추가하기, 줄/칸 지우기, 표 뒤집기 and 셀 붙이기, and the two big
 * ones in files of their own. What they do is table-commands.mjs.
 */
import { formDialog, svg, toMm, toUnits } from './dialog-form.mjs'
import { MOST_LINES } from './table-commands.mjs'
import { PLAIN_ROW_HEIGHT } from './table-create.mjs'
import { openLookDialog } from './table-look-dialog.mjs'
import { openPropsDialog } from './table-props-dialog.mjs'

const CANCEL = { ko: '취소', en: 'Cancel' }

/** The choices of 셀 붙이기 that make rows or columns. */
const PASTE_SIDES = ['up', 'down', 'left', 'right']

/** The most rows and columns of a new table; the engine takes no more columns. */
const MOST_CELLS = 256

/** Small pictures of a 3×3 table, drawn in the text colour with the part that matters filled. */
const picture = (...parts) =>
  svg('svg', { viewBox: '0 0 20 20', width: 20, height: 20, 'aria-hidden': 'true' }, ...parts)
const path = (d, more = {}) =>
  svg('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.25, ...more })
const box = (x, y, width, height) =>
  svg('rect', { x, y, width, height, fill: 'currentColor', 'fill-opacity': 0.28 })

const ICONS = {
  above: () =>
    picture(box(3, 3, 14, 4), path('M3 10h14v7H3zM10 10v7M3 13.5h14'), path('M3 3h14v4H3z')),
  below: () =>
    picture(box(3, 13, 14, 4), path('M3 3h14v7H3zM10 3v7M3 6.5h14'), path('M3 13h14v4H3z')),
  left: () =>
    picture(box(3, 3, 4, 14), path('M10 3h7v14h-7zM10 10h7M13.5 3v14'), path('M3 3h4v14H3z')),
  right: () =>
    picture(box(13, 3, 4, 14), path('M3 3h7v14H3zM3 10h7M6.5 3v14'), path('M13 3h4v14h-4z')),
  row: () => picture(box(3, 8, 14, 4), path('M3 3h14v14H3zM3 8h14M3 12h14')),
  col: () => picture(box(8, 3, 4, 14), path('M3 3h14v14H3zM8 3v14M12 3v14')),
}

/** A corner of a table and where it lands over the dashed line, or the way it is turned. */
const mirror = (axis, from, to) =>
  picture(
    path(axis, { 'stroke-dasharray': '2 2', 'stroke-opacity': 0.7 }),
    path(from, { fill: 'currentColor', 'fill-opacity': 0.28 }),
    path(to),
  )
const turn = (...parts) => picture(...parts.map((d) => path(d, { 'stroke-width': 1.5 })))

/** The ways of 표 뒤집기 (table-flip.mjs FLIPS): three mirrors, then three turns. */
const FLIP_WAYS = [
  {
    value: 'rows',
    key: '1',
    ko: '줄 기준 뒤집기',
    en: 'Mirror rows',
    icon: () => mirror('M2 10h16', 'M4 8V2.5L16 8z', 'M4 12v5.5L16 12z'),
  },
  {
    value: 'cols',
    key: '2',
    ko: '칸 기준 뒤집기',
    en: 'Mirror columns',
    icon: () => mirror('M10 2v16', 'M8 4H2.5L8 16z', 'M12 4h5.5L12 16z'),
  },
  {
    value: 'both',
    key: '3',
    ko: '줄/칸 뒤집기',
    en: 'Swap rows and columns',
    icon: () => mirror('M3 3l14 14', 'M3 7v10h10z', 'M7 3h10v10z'),
  },
  {
    value: 'left',
    key: '4',
    ko: '반시계 방향 90도',
    en: '90° counterclockwise',
    icon: () => turn('M5 7.5a6.5 6.5 0 1 1-1.2 5', 'M4.5 3v5h5'),
  },
  {
    value: 'half',
    key: '5',
    ko: '180도',
    en: '180°',
    icon: () =>
      turn(
        'M3.8 9a6.5 6.5 0 0 1 11.6-3',
        'M16 2.5V6.5h-4',
        'M16.2 11a6.5 6.5 0 0 1-11.6 3',
        'M4 17.5V13.5h4',
      ),
  },
  {
    value: 'right',
    key: '6',
    ko: '시계 방향 90도',
    en: '90° clockwise',
    icon: () => turn('M15 7.5a6.5 6.5 0 1 0 1.2 5', 'M15.5 3v5h-5'),
  },
]

/**
 * `host` hands over the studio's dialog class and its grid of squares (TableCreateDialog) once they
 * are known, the language and the commands (createTableCommands).
 */
export function createTableDialogs(host) {
  const say = (ko, en) => (host.korean() ? ko : en)

  function open(spec) {
    const ModalDialog = host.modalDialog()
    if (!ModalDialog) return null
    const FormDialog = formDialog(ModalDialog)
    const dialog = new FormDialog({ cancel: say(CANCEL.ko, CANCEL.en), say, ...spec })
    dialog.show()
    return dialog
  }

  /** What 표 만들기 was left at the last time, which it opens with. */
  const last = {
    rows: 4,
    cols: 5,
    fit: 'column',
    width: null,
    tall: 'auto',
    height: null,
    inline: false,
  }

  /**
   * 표 만들기: how many rows and columns, as wide as the column, as the paragraph or as typed, the
   * whole table's height, and whether it is treated as a character. The number beside each choice
   * shows what it comes to. The editor puts a table into a cell as a character by itself.
   */
  function createTable(services) {
    const room = host.commands.roomForTable(services)
    if (!room) return false
    // a width typed for a wider place is not brought along
    const fits = last.fit !== 'own' || last.width <= room.column
    let rows, cols, fit, width, tall, height, inline
    const settle = () => {
      width.enable(fit.value === 'own')
      if (fit.value !== 'own') width.value = toMm(room[fit.value])
      height.enable(tall.value === 'own')
      if (tall.value !== 'own') height.value = toMm((rows.value ?? 1) * PLAIN_ROW_HEIGHT)
    }
    const count = (form, ko, en, key, value) => {
      const field = form.number({
        value,
        min: 1,
        max: MOST_CELLS,
        key,
        width: 72,
        onChange: settle,
      })
      return [field, form.row(form.label(say(ko, en), key, field), field.node)]
    }
    const size = (form, { ko, en, key, choices, value, own }) => {
      const mm = say('밀리미터', 'millimetres')
      const kind = form.select(choices, { value, key, onChange: settle, width: 112 })
      const field = form.number({
        value: toMm(own.units),
        min: 1,
        digits: 1,
        unit: 'mm',
        key: own.key,
        name: `${say(ko, en)} (${mm})`,
        width: 72,
      })
      const nodes = [
        form.label(say(ko, en), key, kind),
        kind.node,
        form.label('', own.key, field),
        field.node,
      ]
      return [kind, field, nodes]
    }
    open({
      title: say('표 만들기', 'Create Table'),
      width: 380,
      confirm: { text: say('만들기', 'Create'), key: 'D' },
      build(form, body) {
        let rowsRow, colsRow, widths, heights
        ;[rows, rowsRow] = count(form, '줄 개수', 'Rows', 'R', last.rows)
        ;[cols, colsRow] = count(form, '칸 개수', 'Columns', 'C', last.cols)
        ;[fit, width, widths] = size(form, {
          ko: '너비',
          en: 'Width',
          key: 'W',
          choices: [
            ['column', say('단에 맞춤', 'Fit column')],
            ['paragraph', say('문단에 맞춤', 'Fit paragraph')],
            ['own', say('임의 값', 'Custom')],
          ],
          value: fits ? last.fit : 'column',
          own: { key: 'I', units: last.width ?? room.column },
        })
        ;[tall, height, heights] = size(form, {
          ko: '높이',
          en: 'Height',
          key: 'H',
          choices: [
            ['auto', say('자동', 'Automatic')],
            ['own', say('임의 값', 'Custom')],
          ],
          value: last.tall,
          own: { key: 'E', units: last.height ?? last.rows * PLAIN_ROW_HEIGHT },
        })
        inline = form.check(say('글자처럼 취급', 'Treat as character'), {
          key: 'T',
          checked: room.inCell || last.inline,
        })
        form.first(rows.input)
        settle()
        const sizes = form.row(...widths, ...heights)
        sizes.className = 'ieum-sizes'
        body.append(
          form.section(say('줄/칸', 'Rows and columns'), rowsRow, colsRow),
          form.section(say('크기 지정', 'Size'), sizes),
          form.section(say('기타', 'Other'), form.row(inline.node)),
        )
      },
      apply() {
        const chosen = {
          rows: rows.value ?? 1,
          cols: cols.value ?? 1,
          fit: fit.value,
          width: fit.value === 'own' ? toUnits(width.value ?? toMm(room.column)) : room[fit.value],
          tall: tall.value,
          height: tall.value === 'own' && height.value !== null ? toUnits(height.value) : null,
          inline: inline.value === true,
        }
        Object.assign(last, chosen, room.inCell && { inline: last.inline })
        return host.commands.createTable(services, {
          rows: chosen.rows,
          cols: chosen.cols,
          treatAsChar: chosen.inline,
          width: chosen.width,
          height: chosen.height,
          fitsParagraph: chosen.fit === 'paragraph',
        })
      },
    })
    return true
  }

  /**
   * The grid of squares under the toolbar's 표 button, to point at a table of so many rows and
   * columns; its last line opens 표 만들기. The grid is the studio's.
   */
  function tableGrid(services, anchor) {
    const TableGrid = host.tableGrid()
    if (!TableGrid) return createTable(services)
    const room = host.commands.roomForTable(services)
    if (!room) return false
    const grid = new TableGrid()
    grid.onApply = (rows, cols) =>
      host.commands.createTable(services, {
        rows,
        cols,
        width: room.column,
        treatAsChar: room.inCell,
      })
    grid.showInputDialog = () => createTable(services)
    grid.show(anchor)
    return true
  }

  /**
   * 셀 나누기: into rows, columns or both. One of the two stays on, as in Hangul: taking the last
   * off puts the other on. The number has the focus.
   */
  function splitCells(services) {
    const chosen = host.commands.splitTargets(services)
    if (!chosen) return false
    let rows, cols, equal, merge
    const split = (form, body) => {
      const settle = (changed, other) => {
        if (!changed.on.value && !other.on.value) other.on.value = true
        for (const { on, count } of [rows, cols]) count.enable(on.value)
        equal.enable(rows.on.value)
      }
      const line = (ko, en, key, on) => ({
        on: form.check(say(ko, en), {
          key,
          checked: on,
          onChange: () => settle(key === 'R' ? rows : cols, key === 'R' ? cols : rows),
        }),
        count: form.number({ value: 2, min: 2, max: MOST_LINES, name: say(ko, en), width: 72 }),
      })
      rows = line('줄 개수', 'Rows', 'R', true)
      cols = line('칸 개수', 'Columns', 'C', false)
      equal = form.check(say('줄 높이를 같게 나누기', 'Split into rows of equal height'), {
        key: 'H',
      })
      merge = form.check(say('셀을 합친 후 나누기', 'Merge the cells before splitting'), {
        key: 'M',
      })
      merge.enable(chosen.mergeable)
      settle(rows, cols)
      form.first(rows.count.input)
      body.append(
        form.section(
          say('줄/칸 나누기', 'Split into'),
          ...[rows, cols].map(({ on, count }) => {
            const row = form.row(on.node, count.node)
            row.classList.add('ieum-split-line')
            return row
          }),
        ),
        form.section(say('선택 사항', 'Options'), form.row(equal.node), form.row(merge.node)),
      )
    }
    open({
      title: say('셀 나누기', 'Split Cells'),
      width: 320,
      confirm: { text: say('나누기', 'Split'), key: 'D' },
      build: split,
      apply: () =>
        host.commands.splitSelected(services, {
          rows: rows.on.value ? (rows.count.value ?? 2) : 1,
          cols: cols.on.value ? (cols.count.value ?? 2) : 1,
          equalHeight: rows.on.value && equal.value === true,
          mergeFirst: merge.value === true,
        }),
    })
    return true
  }

  /** 줄/칸 추가하기: which side of the cell, around it, and how many. */
  function insertLines(services) {
    if (!host.commands.tableAt(services)) return false
    const sides = [
      { value: 'above', key: 'T', text: say('위쪽에 줄', 'Rows above') },
      { value: 'left', key: 'L', text: say('왼쪽에 칸', 'Columns left') },
      { value: 'right', key: 'R', text: say('오른쪽에 칸', 'Columns right') },
      { value: 'below', key: 'B', text: say('아래쪽에 줄', 'Rows below') },
    ]
    let side, count
    open({
      title: say('줄/칸 추가하기', 'Insert Rows/Columns'),
      width: 320,
      confirm: { text: say('추가', 'Add'), key: 'D' },
      build(form, body) {
        side = form.choice(
          sides.map((one) => ({ ...one, icon: ICONS[one.value]() })),
          {
            value: 'left',
            captions: true,
            name: say('추가할 자리', 'Where'),
            className: 'ieum-sides',
          },
        )
        const text = say('줄/칸 수', 'How many')
        count = form.number({ value: 1, min: 1, max: MOST_LINES, key: 'C', width: 72 })
        form.first(count.input)
        const many = form.row(form.label(text, 'C', count), count.node)
        many.classList.add('ieum-below-choice')
        body.append(form.section(say('추가할 자리', 'Where'), side.node, many))
      },
      apply() {
        const before = side.value === 'above' || side.value === 'left'
        const axis = side.value === 'above' || side.value === 'below' ? 'row' : 'col'
        return host.commands.insertLines(services, axis, before, count.value ?? 1)
      },
    })
    return true
  }

  /** 줄/칸 지우기: the rows or the columns of the cell or the block. */
  function deleteLines(services) {
    if (!host.commands.tableAt(services)) return false
    let which
    open({
      title: say('줄/칸 지우기', 'Delete Rows/Columns'),
      width: 300,
      confirm: { text: say('지우기', 'Delete'), key: 'D' },
      build(form, body) {
        which = form.choice(
          [
            { value: 'row', key: 'R', text: say('줄', 'Rows'), icon: ICONS.row() },
            { value: 'col', key: 'C', text: say('칸', 'Columns'), icon: ICONS.col() },
          ],
          { value: 'col', captions: true, name: say('지울 것', 'What to delete') },
        )
        form.first(which.input)
        body.append(form.section(say('지울 것', 'What to delete'), which.node))
      },
      apply: () => host.commands.deleteLines(services, which.value),
    })
    return true
  }

  /**
   * The question before the contents of whole rows (`axis` 'row') or columns are deleted or cut:
   * `keep` empties the cells, `remove` takes the rows or the columns out of the table. Hangul asks
   * the same, with keeping them as the answer of Enter.
   */
  function clearLines(axis, keep, remove) {
    const rows = axis === 'row'
    open({
      title: rows
        ? say('줄 전체 지우기', 'Delete Whole Rows')
        : say('칸 전체 지우기', 'Delete Whole Columns'),
      width: 380,
      confirm: { text: say('내용만 지우기', 'Contents only'), key: 'Y' },
      buttons: [
        {
          text: rows ? say('줄도 지우기', 'Rows too') : say('칸도 지우기', 'Columns too'),
          key: 'N',
          at: 'main',
          run() {
            remove()
            return true
          },
        },
      ],
      build(form, body) {
        const text = globalThis.document.createElement('p')
        text.className = 'ieum-question'
        text.textContent = rows
          ? say(
              '줄 전체를 골랐습니다. 내용만 지우고 줄은 남겨 둘까요?',
              'Whole rows are chosen. Delete only what is in them and keep the rows?',
            )
          : say(
              '칸 전체를 골랐습니다. 내용만 지우고 칸은 남겨 둘까요?',
              'Whole columns are chosen. Delete only what is in them and keep the columns?',
            )
        body.append(text)
      },
      apply() {
        keep()
        return true
      },
    })
    return true
  }

  /** 표 뒤집기: one of the six ways, and whether the margins turn with it. */
  function flipTable(services) {
    if (!host.commands.flipTarget(services)) return false
    let way, margins
    open({
      title: say('표 뒤집기', 'Flip Table'),
      width: 420,
      confirm: { text: say('뒤집기', 'Flip'), key: 'D' },
      build(form, body) {
        way = form.choice(
          FLIP_WAYS.map(({ value, key, ko, en, icon }) => ({
            value,
            key,
            text: say(ko, en),
            icon: icon(),
          })),
          { value: 'rows', captions: true, name: say('뒤집는 방법', 'How to flip') },
        )
        margins = form.check(say('여백 뒤집기', 'Turn the margins too'), { key: 'R' })
        form.first(way.input)
        const three = (from) => {
          const row = form.row(...way.parts.slice(from, from + 3).map(({ part }) => part))
          row.className = 'ieum-tall ieum-three'
          return row
        }
        body.append(
          form.section(say('대칭', 'Mirror'), three(0)),
          form.section(say('회전', 'Turn'), three(3)),
          form.section(say('선택 사항', 'Options'), form.row(margins.node)),
        )
      },
      apply: () =>
        host.commands.flipSelected(services, way.value, { margins: margins.value === true }),
    })
    return true
  }

  /**
   * 셀 붙이기: where copied cells go. `sides` are the ones they can go in at; `content` is whether they
   * have a look to leave out (내용만 덮어쓰기), which cells copied elsewhere have not. `paste` gets the
   * choice. A double click on one takes it at once.
   */
  function pasteCells({ sides, content, paste }) {
    let mode
    const choices = [
      { value: 'up', key: 'T', text: say('위쪽에 끼워 넣기', 'Insert above') },
      { value: 'down', key: 'B', text: say('아래쪽에 끼워 넣기', 'Insert below') },
      { value: 'left', key: 'L', text: say('왼쪽에 끼워 넣기', 'Insert to the left') },
      { value: 'right', key: 'R', text: say('오른쪽에 끼워 넣기', 'Insert to the right') },
      { value: 'overwrite', key: 'O', text: say('덮어쓰기', 'Overwrite') },
      ...(content
        ? [
            {
              value: 'content',
              key: 'C',
              text: say('내용만 덮어쓰기', 'Overwrite the contents only'),
            },
          ]
        : []),
      {
        value: 'nested',
        key: 'N',
        text: say('셀 안에 표로 넣기', 'Insert as a table in the cell'),
      },
    ]
    open({
      title: say('셀 붙이기', 'Paste Cells'),
      width: 360,
      confirm: { text: say('붙이기', 'Paste'), key: 'D' },
      build(form, body) {
        mode = form.choice(choices, { value: 'overwrite', plain: true })
        const isSide = ({ option }) => PASTE_SIDES.includes(option.value)
        for (const one of mode.parts) {
          one.input.disabled = isSide(one) && !sides.includes(one.option.value)
          one.part.addEventListener('dblclick', () => {
            if (!one.input.disabled) form.dialog.querySelector('.dialog-btn-primary')?.click()
          })
        }
        form.first(mode.input)
        const rowOf = (className, choices) => {
          const row = form.row(...choices.map(({ part }) => part))
          row.className = className
          return row
        }
        body.append(
          form.section(say('끼워 넣기', 'Insert'), rowOf('ieum-pairs', mode.parts.filter(isSide))),
          form.section(
            say('칸에 넣기', 'Into the cells'),
            rowOf(
              'ieum-stack',
              mode.parts.filter((one) => !isSide(one)),
            ),
          ),
        )
      },
      apply() {
        paste(mode.value)
        return true
      },
    })
    return true
  }

  const parts = { open, say, commands: host.commands }

  /** 표/셀 속성, on a `tab` of it or where it was left. */
  const props = (services, options) => openPropsDialog(parts, services, options)

  /** 셀 테두리/배경, for each cell or for the block as `one`, on a `tab` of it. */
  const cellLook = (services, options) => openLookDialog(parts, services, options)

  return {
    createTable,
    tableGrid,
    splitCells,
    insertLines,
    deleteLines,
    clearLines,
    pasteCells,
    flipTable,
    cellLook,
    props,
  }
}
