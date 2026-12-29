/**
 * 표/셀 속성: where the table stands and how it breaks over pages, its margins and caption, and the
 * chosen cells' size, margins and the rest. The tabs, the fields, their letters and what each
 * writes are Hancom Hangul 2024's (looked at from outside, 2026-12-26); the look is the editor's.
 * Opened from a cell or a block it has the cell tab too. Hangul shows the table's border and fill
 * only when the table is selected; here they are always there, as a table that is filled itself
 * could not be cleared from its cells, and nothing said why (decision 0086).
 *
 * Only what was changed is written. The studio's dialog wrote back every field as it showed it, in
 * tenths of a millimetre, so opening it and pressing 설정 moved margins and offsets a little; and
 * the table's own border went into every cell, where Hangul gives it to the table alone.
 *
 * Hangul's fields the editor's engine cannot store are left out rather than shown dead: 크기 고정,
 * 본문 위치, 번호 종류, 개체 보호하기, the caption's two boxes and 자동으로 나뉜 표의 경계선.
 */
import { svg, toMm, toUnits } from './dialog-form.mjs'
import { edgePicker, fillFields, lineFields } from './table-look-fields.mjs'

const el = (tag, className, ...children) => {
  const node = globalThis.document.createElement(tag)
  if (className) node.className = className
  node.append(...children)
  return node
}

const drawing = (size, ...parts) =>
  svg(
    'svg',
    { viewBox: `0 0 ${size} ${size}`, width: size, height: size, 'aria-hidden': 'true' },
    ...parts,
  )
const path = (d, more = {}) =>
  svg('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.25, ...more })
const block = (x, y, width, height, opacity = 0.35) =>
  svg('rect', { x, y, width, height, fill: 'currentColor', 'fill-opacity': opacity })

/** Lines of text with the table among, between, over or under them. */
const WRAPS = [
  {
    value: 'Square',
    key: 'R',
    ko: '어울림',
    en: 'Square',
    icon: () =>
      drawing(
        24,
        path('M3 5h18M3 19h18M3 9h4M17 9h4M3 12h4M17 12h4M3 15.5h4M17 15.5h4'),
        block(8.5, 8, 7, 9),
      ),
  },
  {
    value: 'TopAndBottom',
    key: 'F',
    ko: '자리 차지',
    en: 'Top and bottom',
    icon: () => drawing(24, path('M3 3.5h18M3 20.5h18'), block(6, 7, 12, 10)),
  },
  {
    value: 'InFrontOfText',
    key: 'O',
    ko: '글 앞으로',
    en: 'In front of text',
    icon: () =>
      drawing(24, path('M3 5h18M3 9h18M3 12h18M3 15.5h18M3 19h18'), block(7, 7, 10, 10, 1)),
  },
  {
    value: 'BehindText',
    key: 'T',
    ko: '글 뒤로',
    en: 'Behind text',
    icon: () =>
      drawing(24, block(7, 7, 10, 10, 0.3), path('M3 5h18M3 9h18M3 12h18M3 15.5h18M3 19h18')),
  },
]

/** The table at the end of one page and the start of the next. */
const BREAKS = [
  {
    value: 2,
    key: 'V',
    ko: '나눔',
    en: 'Split',
    icon: () =>
      drawing(
        28,
        path('M1 12h26M1 16h26', { 'stroke-opacity': 0.45, 'stroke-dasharray': '2 2' }),
        block(6, 3, 16, 9, 0.18),
        block(6, 16, 16, 8, 0.18),
        path('M6 12V3h16v9M6 7h16M14 3v9M6 16v8h16v-8M6 20h16M14 16v8'),
      ),
  },
  {
    value: 1,
    key: 'C',
    ko: '셀 단위로 나눔',
    en: 'Split between rows',
    icon: () =>
      drawing(
        28,
        path('M1 12h26M1 16h26', { 'stroke-opacity': 0.45, 'stroke-dasharray': '2 2' }),
        block(6, 2, 16, 8, 0.18),
        block(6, 18, 16, 8, 0.18),
        path('M6 2h16v8H6zM6 6h16M14 2v8M6 18h16v8H6zM6 22h16M14 18v8'),
      ),
  },
  {
    value: 0,
    key: 'N',
    ko: '나누지 않음',
    en: 'Keep whole',
    icon: () =>
      drawing(
        28,
        path('M1 8h26M1 11h26', { 'stroke-opacity': 0.45, 'stroke-dasharray': '2 2' }),
        block(6, 13, 16, 12, 0.18),
        path('M6 13h16v12H6zM6 17h16M6 21h16M14 13v12'),
      ),
  },
]

const CAPTIONS = [
  ['1', 0, 0, '왼쪽 위', 'Left, top'],
  ['U', 2, 0, '위', 'Above'],
  ['4', 1, 0, '오른쪽 위', 'Right, top'],
  ['2', 0, 1, '왼쪽 가운데', 'Left, middle'],
  ['C', -1, 0, '캡션 없음', 'No caption'],
  ['5', 1, 1, '오른쪽 가운데', 'Right, middle'],
  ['3', 0, 2, '왼쪽 아래', 'Left, bottom'],
  ['M', 3, 0, '아래', 'Below'],
  ['6', 1, 2, '오른쪽 아래', 'Right, bottom'],
]
/** The table as a grid and the caption as a bar on its side; without one the grid alone. */
function captionIcon(side, place) {
  const grid = (x, y, w, h) =>
    path(`M${x} ${y}h${w}v${h}h${-w}zM${x} ${y + h / 2}h${w}M${x + w / 2} ${y}v${h}`)
  if (side === 2) return drawing(24, block(4, 3, 16, 3, 1), grid(4, 9, 16, 11))
  if (side === 3) return drawing(24, grid(4, 4, 16, 11), block(4, 18, 16, 3, 1))
  if (side === -1) return drawing(24, grid(4, 6, 16, 12))
  const y = [6, 10.5, 15][place]
  return side === 0
    ? drawing(24, block(2, y, 5, 3, 1), grid(9, 6, 13, 12))
    : drawing(24, grid(2, 6, 13, 12), block(17, y, 5, 3, 1))
}

const alignIcon = (y) =>
  drawing(
    20,
    path('M3.5 2.5h13v15h-13z', { 'stroke-opacity': 0.55 }),
    path(`M6 ${y}h8M6 ${y + 3}h8`, { 'stroke-width': 1.75 }),
  )
/** 가 above a letter that lies on its side or stands. */
const verticalIcon = (standing) => {
  const text = (x, y, content, more = {}) =>
    svg(
      'text',
      { x, y, 'text-anchor': 'middle', fill: 'currentColor', 'font-size': 10, ...more },
      content,
    )
  return drawing(
    24,
    text(12, 10.5, '가'),
    text(12, 20.5, 'A', standing ? {} : { transform: 'rotate(90 12 17)' }),
  )
}

const lastTab = { cell: 'basic', table: 'basic' }

/**
 * Opens the dialog for the caret's cell, the block, or the selected table; on `tab` when given,
 * otherwise where it was left. False when there is no table there.
 *
 * `host` has the dialogs' `open`, the commands and `say`.
 */
export function openPropsDialog(host, services, { tab } = {}) {
  const { commands, say } = host
  const now = commands.propsOf(services)
  if (!now) return false
  const { table, cell } = now
  const kind = now.whole ? 'table' : 'cell'
  /** The fields that write a property as it is, and how: [target, key, field, convert]. */
  const bound = []
  const bind = (target, key, field, convert = (value) => value) => {
    const start = field.value
    bound.push({ target, key, field, convert, start })
    return field
  }
  const later = []
  /** Whether the table is, or is to be, treated as a character; the tabs ask as it is changed. */
  let inLine = table.treatAsChar === true
  const onInLine = []

  const mm = (form, units, options) =>
    form.number({ value: toMm(units), digits: 2, unit: 'mm', width: 72, ...options })

  /** Four margins with 모두: 왼쪽, 위쪽 / 오른쪽, 아래쪽 as in Hangul. */
  const margins = (form, target, names, values, max = 100) => {
    const one = (side, ko, en, key) => {
      const field = mm(form, values[side], { key, max, name: say(ko, en) })
      if (target) bind(target, names[side], field, toUnits)
      return [form.label(say(ko, en), key, field), field.node, field]
    }
    const left = one('left', '왼쪽', 'Left', 'L')
    const top = one('top', '위쪽', 'Top', 'T')
    const right = one('right', '오른쪽', 'Right', 'R')
    const bottom = one('bottom', '아래쪽', 'Bottom', 'B')
    const fields = { left: left[2], top: top[2], right: right[2], bottom: bottom[2] }
    const all = form.together(say('모두', 'All'), 'A', Object.values(fields))
    const grid = el(
      'div',
      'ieum-margins',
      ...[left, top, right, bottom].flatMap((part) => part.slice(0, 2)),
    )
    return {
      node: el('div', 'ieum-margins-all', grid, all.node),
      fields,
      enable(on) {
        for (const field of Object.values(fields)) field.enable(on)
        all.enable(on)
      },
    }
  }

  // ── 기본 ──────────────────────────────────────────────────────────────────────
  const basicTab = (form) => (panel) => {
    const size = (ko, en, units) =>
      el(
        'span',
        'ieum-value',
        el('span', 'dialog-label', say(ko, en)),
        ` ${toMm(units ?? 0).toFixed(2)} mm`,
      )
    panel.append(
      form.section(
        say('크기', 'Size'),
        form.row(
          size('너비', 'Width', table.tableWidth),
          size('높이', 'Height', table.tableHeight),
        ),
      ),
    )
    const asChar = bind(
      'table',
      'treatAsChar',
      form.check(say('글자처럼 취급', 'Treat as a character'), {
        key: 'C',
        checked: inLine,
        onChange(on) {
          inLine = on
          for (const change of onInLine) change()
        },
      }),
    )
    const wrap = bind(
      'table',
      'textWrap',
      form.choice(
        WRAPS.map(({ value, key, ko, en, icon }) => ({
          value,
          key,
          text: say(ko, en),
          icon: icon(),
        })),
        { value: table.textWrap, name: say('본문과의 배치', 'Text wrapping') },
      ),
    )
    const along = (axis, letters, bases, aligns) => {
      const [relKey, alignKey, offsetKey] = letters
      const names = {
        rel: `${axis}RelTo`,
        align: `${axis}Align`,
        offset: `${axis}Offset`,
      }
      const offset = mm(form, table[names.offset], {
        key: offsetKey,
        min: -1000,
        max: 1000,
        name: say('거리', 'Distance'),
      })
      const rel = form.select(
        bases.map(([value, ko, en]) => [value, say(ko, en)]),
        {
          value: table[names.rel],
          key: relKey,
          name: say('기준', 'Relative to'),
          width: say(76, 96),
          onChange(next) {
            // the table stays where it is seen, as in Hangul: the distance is counted anew
            const there = commands.distanceFrom(services, axis, next)
            if (there !== null) offset.value = toMm(there)
            enable()
          },
        },
      )
      const align = form.select(
        aligns.map(([value, ko, en]) => [value, say(ko, en)]),
        { value: table[names.align], key: alignKey, name: say('맞춤', 'Alignment'), width: 76 },
      )
      bind('table', names.rel, rel)
      bind('table', names.align, align)
      bind('table', names.offset, offset, toUnits)
      const title = axis === 'horz' ? say('가로', 'Horizontal') : say('세로', 'Vertical')
      return {
        rel,
        node: form.row(
          form.label(title, relKey, rel),
          rel.node,
          el('span', 'dialog-unit', say('의', '·')),
          align.node,
          el('span', 'dialog-unit', say('기준', '')),
          offset.node,
        ),
        enable(on) {
          for (const field of [rel, align, offset]) field.enable(on)
        },
      }
    }
    const horizontal = along(
      'horz',
      ['I', 'M', 'Q'],
      [
        ['Paper', '종이', 'Paper'],
        ['Page', '쪽', 'Page'],
        ['Column', '단', 'Column'],
        ['Para', '문단', 'Paragraph'],
      ],
      [
        ['Left', '왼쪽', 'Left'],
        ['Center', '가운데', 'Center'],
        ['Right', '오른쪽', 'Right'],
        ['Inside', '안쪽', 'Inside'],
        ['Outside', '바깥쪽', 'Outside'],
      ],
    )
    const vertical = along(
      'vert',
      ['V', 'Z', '1'],
      [
        ['Paper', '종이', 'Paper'],
        ['Page', '쪽', 'Page'],
        ['Para', '문단', 'Paragraph'],
      ],
      [
        ['Top', '위', 'Top'],
        ['Center', '가운데', 'Center'],
        ['Bottom', '아래', 'Bottom'],
        ['Inside', '안쪽', 'Inside'],
        ['Outside', '바깥쪽', 'Outside'],
      ],
    )
    const box = (key, letter, ko, en) =>
      bind(
        'table',
        key,
        form.check(say(ko, en), {
          key: letter,
          checked: table[key] === true,
          onChange: () => enable(),
        }),
      )
    const within = box('restrictInPage', 'B', '쪽 영역 안으로 제한', 'Keep inside the page area')
    const overlap = box('allowOverlap', 'L', '서로 겹침 허용', 'Allow overlap')
    const together = box(
      'keepWithAnchor',
      'A',
      '개체와 조판 부호를 항상 같은 쪽에 놓기',
      'Keep on the same page as its anchor',
    )
    function enable() {
      const free = !inLine
      wrap.enable(free)
      horizontal.enable(free)
      vertical.enable(free)
      // only a table placed from its paragraph can be held in the page area, and overlap there
      const held = free && vertical.rel.value === 'Para'
      within.enable(held)
      overlap.enable(held && within.value === true)
      together.enable(free)
    }
    panel.append(
      form.section(
        say('위치', 'Position'),
        form.row(asChar.node),
        el(
          'div',
          'ieum-titled',
          el('span', 'dialog-label', say('본문과의 배치', 'Text wrapping')),
          wrap.node,
        ),
        horizontal.node,
        vertical.node,
        form.row(within.node),
        form.row(overlap.node),
        form.row(together.node),
      ),
    )
    onInLine.push(enable)
    enable()
  }

  // ── 여백/캡션 ──────────────────────────────────────────────────────────────────
  const marginTab = (form) => (panel) => {
    const outer = margins(
      form,
      'table',
      { left: 'outerLeft', top: 'outerTop', right: 'outerRight', bottom: 'outerBottom' },
      {
        left: table.outerLeft,
        top: table.outerTop,
        right: table.outerRight,
        bottom: table.outerBottom,
      },
    )
    const placeOf = (side, at) => `${side}/${side === 0 || side === 1 ? at : 0}`
    const start = table.hasCaption
      ? placeOf(table.captionDirection ?? 3, table.captionVertAlign ?? 0)
      : placeOf(-1, 0)
    const place = form.choice(
      CAPTIONS.map(([key, side, at, ko, en]) => ({
        value: placeOf(side, at),
        key,
        text: say(ko, en),
        icon: captionIcon(side, at),
      })),
      {
        value: start,
        name: say('캡션 자리', 'Caption place'),
        className: 'ieum-nine',
        onChange: () => enable(),
      },
    )
    // a new caption starts with Hangul's lengths, 30 and 3 mm
    const { captionWidth = 8504, captionSpacing = 850 } = table.hasCaption ? table : {}
    const width = mm(form, captionWidth, { key: 'S', min: 1, max: 500 })
    const gap = mm(form, captionSpacing, { key: 'G', max: 100 })
    const was = { width: width.value, gap: gap.value }
    function enable() {
      const side = Number(place.value.split('/')[0])
      // above and below, the caption is as wide as the table
      width.enable(side === 0 || side === 1)
      gap.enable(side !== -1)
    }
    later.push((props) => {
      const [side, at] = place.value.split('/').map(Number)
      if (side === -1) {
        if (table.hasCaption) props.table.hasCaption = false
        return
      }
      const made = !table.hasCaption
      if (made) props.table.hasCaption = true
      if (made || place.value !== start) {
        Object.assign(props.table, { captionDirection: side, captionVertAlign: at })
      }
      const typed = (field, shown) => field.value !== null && field.value !== shown
      if (typed(width, was.width)) props.table.captionWidth = toUnits(width.value)
      else if (made) props.table.captionWidth = captionWidth
      if (typed(gap, was.gap)) props.table.captionSpacing = toUnits(gap.value)
      else if (made) props.table.captionSpacing = captionSpacing
    })
    panel.append(
      form.section(say('바깥 여백', 'Outer margins'), outer.node),
      form.section(
        say('캡션', 'Caption'),
        el(
          'div',
          'ieum-caption',
          place.node,
          el(
            'div',
            'ieum-stack',
            form.row(form.label(say('크기', 'Width'), 'S', width), width.node),
            form.row(form.label(say('개체와의 간격', 'Gap to the table'), 'G', gap), gap.node),
          ),
        ),
      ),
    )
    enable()
  }

  // ── 테두리, 배경 (the table's own) ──────────────────────────────────────────────
  const borderTab = (form) => (panel) => {
    const look = now.look
    const spaced = form.check(say('셀 간격', 'Cell spacing'), {
      key: 'G',
      checked: table.cellSpacing > 0,
      onChange: () => enable(),
    })
    const spacing = mm(form, table.cellSpacing, {
      key: 'S',
      max: 100,
      name: say('셀 간격', 'Cell spacing'),
    })
    const line = lineFields(form, { value: look.line, onChange: () => edges.lineChosen() })
    const instant = form.check(say('선 모양 바로 적용', 'Apply the line at once'), {
      key: 'I',
      checked: true,
      onChange: () => edges.lineChosen(),
    })
    const edges = edgePicker(form, {
      lines: look.lines,
      choice: line.choice,
      instant: () => instant.value,
      inner: false,
      allKey: 'A',
    })
    const was = spacing.value
    const enable = () => spacing.enable(spaced.value === true)
    later.push((props) => {
      const next = spaced.value ? (spacing.value ?? was) : 0
      if (next !== (table.cellSpacing > 0 ? was : 0)) props.table.cellSpacing = toUnits(next)
      props.lines = edges.lines
    })
    panel.append(
      form.section(
        say('테두리', 'Borders'),
        el(
          'div',
          'ieum-two',
          el(
            'div',
            'ieum-stack',
            form.row(spaced.node, spacing.node),
            line.node,
            form.row(instant.node),
          ),
          edges.node,
        ),
        el(
          'p',
          'ieum-note',
          say(
            '표 테두리는 셀 간격이 있어야 보입니다.',
            'The table’s own border shows only with cell spacing.',
          ),
        ),
      ),
    )
    enable()
  }
  const fillTab = (form) => (panel) => {
    const fill = fillFields(form, now.look.fill)
    later.push((props) => {
      props.fill = fill.props
    })
    panel.append(form.section(say('채우기', 'Fill'), fill.node))
  }

  // ── 표 ────────────────────────────────────────────────────────────────────────
  const tableTab = (form) => (panel) => {
    const cut = bind(
      'table',
      'pageBreak',
      form.choice(
        BREAKS.map(({ value, key, ko, en, icon }) => ({
          value,
          key,
          text: say(ko, en),
          icon: icon(),
        })),
        {
          value: table.pageBreak ?? 0,
          captions: true,
          name: say('쪽 경계에서', 'At the end of a page'),
          className: 'ieum-tall',
          onChange: () => enable(),
        },
      ),
    )
    const repeat = bind(
      'table',
      'repeatHeader',
      form.check(say('제목 줄 자동 반복', 'Repeat the title rows'), {
        key: 'E',
        checked: table.repeatHeader === true,
      }),
    )
    const note = el(
      'p',
      'ieum-note',
      say(
        '글자처럼 취급하는 표는 쪽을 넘어 나뉘지 않습니다.',
        'A table treated as a character does not break over pages.',
      ),
    )
    function enable() {
      cut.enable(!inLine)
      repeat.enable(!inLine && cut.value !== 0)
      note.hidden = !inLine
    }
    const inner = margins(
      form,
      'table',
      { left: 'paddingLeft', top: 'paddingTop', right: 'paddingRight', bottom: 'paddingBottom' },
      {
        left: table.paddingLeft,
        top: table.paddingTop,
        right: table.paddingRight,
        bottom: table.paddingBottom,
      },
    )
    panel.append(
      form.section(
        say('여러 쪽 지원', 'Over several pages'),
        el(
          'div',
          'ieum-titled',
          el('span', 'dialog-label', say('쪽 경계에서', 'At the end of a page')),
          cut.node,
        ),
        form.row(repeat.node),
        note,
      ),
      form.section(say('모든 셀의 안 여백', 'Inner margins of every cell'), inner.node),
    )
    onInLine.push(enable)
    enable()
  }

  // ── 셀 ────────────────────────────────────────────────────────────────────────
  const cellTab = (form) => (panel) => {
    const sized = form.check(say('셀 크기 적용', 'Set the cell size'), {
      key: 'C',
      onChange: () => enable(),
    })
    const width = mm(form, cell.width, { key: 'W', min: 1, max: 1000 })
    const height = mm(form, cell.height, { key: 'H', min: 1, max: 1000 })
    const own = form.check(say('안 여백 지정', 'Own inner margins'), {
      key: 'M',
      checked: cell.applyInnerMargin,
      onChange: () => enable(),
    })
    const inner = margins(form, null, null, {
      left: cell.paddingLeft,
      top: cell.paddingTop,
      right: cell.paddingRight,
      bottom: cell.paddingBottom,
    })
    const was = {
      width: width.value,
      height: height.value,
      own: own.value,
      ...Object.fromEntries(
        Object.entries(inner.fields).map(([side, field]) => [side, field.value]),
      ),
    }
    const flag = (key, letter, ko, en, more = {}) =>
      bind('cell', key, form.check(say(ko, en), { key: letter, checked: cell[key], ...more }))
    const oneLine = flag('oneLine', 'S', '한 줄로 입력', 'Keep on one line')
    const protect = flag('cellProtect', 'P', '셀 보호', 'Protect the cell')
    const title = flag('isHeader', 'G', '제목 셀', 'Title cell')
    if (!now.mayBeTitle && now.cell.isHeader === false) {
      title.enable(false)
      title.node.title = say(
        '제목 셀은 표의 첫 줄부터 골라야 지정할 수 있습니다.',
        'To make title cells, choose cells from the table’s first row on.',
      )
    }
    const standing = cell.textDirection === null ? null : cell.textDirection !== 0
    const vertical = form.check(say('세로쓰기', 'Vertical text'), {
      key: 'E',
      checked: standing,
      onChange: () => enable(),
    })
    const letters = form.choice(
      [
        {
          value: 1,
          key: 'O',
          text: say('영문 눕힘', 'Latin on its side'),
          icon: verticalIcon(false),
        },
        { value: 2, key: 'U', text: say('영문 세움', 'Latin upright'), icon: verticalIcon(true) },
      ],
      {
        value: cell.textDirection === 2 ? 2 : 1,
        captions: true,
        name: say('영문 방향', 'Latin letters'),
      },
    )
    const align = bind(
      'cell',
      'verticalAlign',
      form.choice(
        [
          { value: 0, key: '1', text: say('위', 'Top'), icon: alignIcon(5) },
          { value: 1, key: '2', text: say('가운데', 'Middle'), icon: alignIcon(8.5) },
          { value: 2, key: '3', text: say('아래', 'Bottom'), icon: alignIcon(12) },
        ],
        { value: cell.verticalAlign, name: say('세로 정렬', 'Vertical alignment') },
      ),
    )
    const name = form.text({ value: cell.fieldName ?? '', key: 'N' })
    if (cell.fieldName === null) name.input.placeholder = say('칸마다 다름', 'The cells differ')
    const inForm = flag(
      'editableInForm',
      'F',
      '양식 모드에서 편집 가능',
      'Can be edited in form mode',
    )
    function enable() {
      width.enable(sized.value === true)
      height.enable(sized.value === true)
      inner.enable(own.value === true)
      letters.enable(vertical.value === true)
    }
    later.push((props) => {
      if (sized.value) {
        if (width.value !== null && width.value !== was.width)
          props.cell.width = toUnits(width.value)
        if (height.value !== null && height.value !== was.height)
          props.cell.height = toUnits(height.value)
      }
      if (own.value !== was.own) props.cell.applyInnerMargin = own.value
      if (own.value) {
        const KEYS = {
          left: 'paddingLeft',
          top: 'paddingTop',
          right: 'paddingRight',
          bottom: 'paddingBottom',
        }
        for (const [side, field] of Object.entries(inner.fields)) {
          // turned on, the cells take the margins that are shown
          if (field.value !== null && (own.value !== was.own || field.value !== was[side])) {
            props.cell[KEYS[side]] = toUnits(field.value)
          }
        }
      }
      const direction = vertical.value === null ? null : vertical.value ? letters.value : 0
      if (direction !== null && direction !== cell.textDirection)
        props.cell.textDirection = direction
      if (name.input.value !== (cell.fieldName ?? '')) props.cell.fieldName = name.input.value
      // the engine's name for 한 줄로 입력
      if ('oneLine' in props.cell) {
        props.cell.lineWrap = props.cell.oneLine ? 1 : 0
        delete props.cell.oneLine
      }
    })
    panel.append(
      form.section(
        say('크기와 안 여백', 'Size and inner margins'),
        form.row(sized.node),
        el(
          'div',
          'ieum-under ieum-pair',
          form.label(say('너비', 'Width'), 'W', width),
          width.node,
          form.label(say('높이', 'Height'), 'H', height),
          height.node,
        ),
        form.row(own.node),
        el('div', 'ieum-under', inner.node),
      ),
      form.section(
        say('속성', 'Properties'),
        el(
          'div',
          'ieum-halves',
          el(
            'div',
            'ieum-stack',
            oneLine.node,
            protect.node,
            title.node,
            vertical.node,
            el('div', 'ieum-under', letters.node),
          ),
          el(
            'div',
            'ieum-titled',
            el('span', 'dialog-label', say('세로 정렬', 'Vertical alignment')),
            align.node,
          ),
        ),
      ),
      form.section(
        say('필드', 'Field'),
        form.row(form.label(say('필드 이름', 'Field name'), 'N', name), name.node),
        form.row(inForm.node),
      ),
    )
    enable()
  }

  const TABS = {
    basic: [say('기본', 'General'), basicTab],
    margin: [say('여백/캡션', 'Margins/Caption'), marginTab],
    border: [say('테두리', 'Borders'), borderTab],
    background: [say('배경', 'Shading'), fillTab],
    table: [say('표', 'Table'), tableTab],
    cell: [say('셀', 'Cell'), cellTab],
  }
  const ids = ['basic', 'margin', 'border', 'background', 'table', ...(now.whole ? [] : ['cell'])]
  host.open({
    title: say('표/셀 속성', 'Table/Cell Properties'),
    width: 560,
    confirm: { text: say('설정', 'OK'), key: 'D' },
    build(form, body) {
      form.tabs(
        body,
        ids.map((id) => ({ id, text: TABS[id][0], build: TABS[id][1](form) })),
        Math.max(0, ids.indexOf(tab ?? lastTab[kind])),
        (id) => {
          lastTab[kind] = id
        },
      )
    },
    apply() {
      const props = { table: {}, cell: {}, lines: {}, fill: {} }
      for (const { target, key, field, convert, start } of bound) {
        if (field.value !== null && field.value !== start) props[target][key] = convert(field.value)
      }
      for (const add of later) add(props)
      return commands.changeProps(services, props)
    },
  })
  return true
}
