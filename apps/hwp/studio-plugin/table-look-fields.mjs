/**
 * The parts of a dialog that choose lines, fills and diagonals: 셀 테두리/배경 (table-look-dialog.mjs)
 * and the border and background tabs of 표/셀 속성 (table-props-dialog.mjs) are made of them. Each
 * says what was chosen, and only that; what the cells do not share is shown empty (table-look.mjs).
 */
import { svg } from './dialog-form.mjs'
import {
  EDGES,
  HATCHES,
  INNER,
  LINE_TYPES,
  LINE_WIDTHS,
  OUTER,
  changedLine,
  diagonalProps,
  fillProps,
} from './table-look.mjs'

const PX_PER_MM = 96 / 25.4
const el = (tag, className, ...children) => {
  const node = globalThis.document.createElement(tag)
  if (className) node.className = className
  node.append(...children)
  return node
}

/** Dashes of the kinds of lines, in units of the drawing. */
const DASHES = {
  2: '5 3',
  3: '1.5 2',
  4: '7 2.5 1.5 2.5',
  5: '7 2 1.5 2 1.5 2',
  6: '11 4',
  7: '0.1 3',
}
/** Lines made of several: [offset, width] in parts of the whole width. */
const PARTS = {
  8: [
    [-0.36, 0.28],
    [0.36, 0.28],
  ],
  9: [
    [-0.4, 0.2],
    [0.2, 0.6],
  ],
  10: [
    [-0.2, 0.6],
    [0.4, 0.2],
  ],
  11: [
    [-0.42, 0.16],
    [0, 0.4],
    [0.42, 0.16],
  ],
}

/** A line of its kind, width and colour between two points of a drawing; nothing for no line. */
export function strokes(line, x1, y1, x2, y2) {
  if (!line?.type) return []
  const width = Math.max(0.8, (LINE_WIDTHS[line.width] ?? 0.1) * PX_PER_MM)
  const base = { stroke: line.color ?? 'currentColor', fill: 'none' }
  const parts = PARTS[line.type]
  if (!parts) {
    return [
      svg('line', {
        ...base,
        x1,
        y1,
        x2,
        y2,
        'stroke-width': width,
        ...(DASHES[line.type] && { 'stroke-dasharray': DASHES[line.type] }),
        ...(line.type === 7 && { 'stroke-linecap': 'round' }),
      }),
    ]
  }
  // two or three lines need room between them to be told apart
  const whole = Math.max(3, width)
  const length = Math.hypot(x2 - x1, y2 - y1) || 1
  const [nx, ny] = [(y1 - y2) / length, (x2 - x1) / length]
  return parts.map(([offset, part]) =>
    svg('line', {
      ...base,
      x1: x1 + nx * offset * whole,
      y1: y1 + ny * offset * whole,
      x2: x2 + nx * offset * whole,
      y2: y2 + ny * offset * whole,
      'stroke-width': Math.max(0.6, part * whole),
    }),
  )
}

const sample = (line, width = 64) =>
  svg(
    'svg',
    { viewBox: `0 0 ${width} 16`, width, height: 16, 'aria-hidden': 'true' },
    ...strokes({ color: 'currentColor', ...line }, 2, 8, width - 2, 8),
  )

/**
 * 종류, 굵기, 색. `value` is what the lines share (null where they differ). `choice` is what was
 * chosen here, null where nothing was; `onChange` is told each time.
 */
export function lineFields(form, { value, onChange, letters = ['Y', 'T', 'C'] }) {
  const { say } = form
  const choice = { type: null, width: null, color: null }
  const chosen = (name) => (next) => {
    choice[name] = next
    onChange?.(choice)
  }
  const type = form.select(
    LINE_TYPES.map(([own, ko, en]) => [own, say(ko, en), sample({ type: own, width: 4 })]),
    { value: value.type, key: letters[0], onChange: chosen('type'), width: 172 },
  )
  const width = form.select(
    LINE_WIDTHS.map((mm, i) => [
      i,
      `${mm.toFixed(mm < 1 && (mm * 10) % 1 ? 2 : 1)} mm`,
      sample({ type: 1, width: i }),
    ]),
    { value: value.width, key: letters[1], onChange: chosen('width'), width: 172 },
  )
  const color = form.color({ value: value.color, key: letters[2], onChange: chosen('color') })
  const node = el(
    'div',
    'ieum-line-fields',
    form.row(form.label(say('종류', 'Type'), letters[0], type), type.node),
    form.row(form.label(say('굵기', 'Width'), letters[1], width), width.node),
    form.row(form.label(say('색', 'Color'), letters[2], color), color.node),
  )
  return {
    node,
    choice,
    show(next) {
      Object.assign(choice, { type: null, width: null, color: null })
      type.value = next.type
      width.value = next.width
      color.value = next.color
    },
    enable(on) {
      for (const field of [type, width, color]) field.enable(on)
    },
  }
}

/** Where each edge lies in a square of 2×2 cells, from (a, a) to (b, b) with the middle at m. */
const PLACES = {
  left: (a, b) => [a, a, a, b],
  right: (a, b) => [b, a, b, b],
  top: (a, b) => [a, a, b, a],
  bottom: (a, b) => [a, b, b, b],
  down: (a, b, m) => [m, a, m, b],
  across: (a, b, m) => [a, m, b, m],
}
const pathOf = ([x1, y1, x2, y2]) => `M${x1} ${y1}L${x2} ${y2}`

/** The picture on an edge's button: the square in thin dots and the edge itself. */
const edgeIcon = (edges, inner) =>
  svg(
    'svg',
    { viewBox: '0 0 20 20', width: 20, height: 20, 'aria-hidden': 'true' },
    svg('path', {
      d: [...OUTER, ...(inner ? INNER : [])]
        .map((edge) => pathOf(PLACES[edge](3.5, 16.5, 10)))
        .join(''),
      fill: 'none',
      stroke: 'currentColor',
      'stroke-opacity': 0.45,
      'stroke-width': 1,
      'stroke-dasharray': '1.5 1.5',
    }),
    svg('path', {
      d: edges.map((edge) => pathOf(PLACES[edge](3.5, 16.5, 10))).join(''),
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
    }),
  )

const BUTTONS = {
  left: ['왼쪽 테두리', 'Left border', 'L'],
  down: ['안쪽 세로 테두리', 'Inner vertical borders', 'V'],
  right: ['오른쪽 테두리', 'Right border', 'R'],
  top: ['위쪽 테두리', 'Top border', 'O'],
  across: ['안쪽 가로 테두리', 'Inner horizontal borders', 'H'],
  bottom: ['아래쪽 테두리', 'Bottom border', 'B'],
}
const GROUPS = [
  { edges: EDGES, ko: '모두', en: 'All', key: 'A', inner: true },
  { edges: OUTER, ko: '바깥쪽', en: 'Outside', key: 'U' },
  { edges: INNER, ko: '안쪽', en: 'Inside', key: 'N', inner: true },
]

/**
 * The edges of a block round a picture of it. A button that is down puts the chosen line on its
 * edge, and lets go of it when pressed again. With `instant` on (선 모양 바로 적용) a line chosen
 * later goes onto the edges that are down at once; without it they keep what they took.
 *
 * `inner` has the inner edges and the three group buttons; without it one button takes all four.
 */
export function edgePicker(form, { lines, choice, instant, inner = true, allKey = 'U' }) {
  const { say } = form
  let shown = lines
  const pressed = new Map()
  const picture = svg('svg', { viewBox: '0 0 160 130', class: 'ieum-edges-picture' })
  const buttons = new Map()
  const draw = () => {
    const at = {
      left: [10, 10, 10, 120],
      right: [150, 10, 150, 120],
      top: [10, 10, 150, 10],
      bottom: [10, 120, 150, 120],
      down: [80, 10, 80, 120],
      across: [10, 65, 150, 65],
    }
    const parts = [svg('rect', { x: 10, y: 10, width: 140, height: 110, class: 'ieum-paper' })]
    for (const edge of inner ? EDGES : OUTER) {
      const now = pressed.has(edge) ? changedLine(shown[edge], pressed.get(edge)) : shown[edge]
      const guide = svg('path', { d: pathOf(at[edge]), class: 'ieum-guide' })
      parts.push(guide, ...strokes(now, ...at[edge]))
      if (!(edge in shown)) continue
      // the line itself can be pressed too
      const hit = svg('path', { d: pathOf(at[edge]), class: 'ieum-edge-hit' })
      hit.addEventListener('click', () => buttons.get(edge).input.click())
      parts.push(hit)
    }
    picture.replaceChildren(...parts)
  }
  const press = (edge, on) => {
    if (on) pressed.set(edge, { ...choice })
    else pressed.delete(edge)
    buttons.get(edge).input.checked = on
  }
  for (const [edge, [ko, en, key]] of Object.entries(BUTTONS)) {
    if (!inner && INNER.includes(edge)) continue
    const button = form.press(
      {
        text: say(ko, en),
        key,
        icon: edgeIcon([edge], inner),
        onChange(on) {
          press(edge, on)
          draw()
        },
      },
      { className: `ieum-edge ieum-edge-${edge}` },
    )
    buttons.set(edge, button)
  }
  const together = (edges) => {
    const own = edges.filter((edge) => edge in shown)
    const on = !own.every((edge) => pressed.has(edge))
    for (const edge of own) press(edge, on)
    draw()
  }
  const groups = (inner ? GROUPS : [{ edges: OUTER, ko: '모두', en: 'All', key: allKey }]).map(
    ({ edges, ko, en, key, inner: cross }) => {
      const button = form.command(say(ko, en), key, edgeIcon(edges, cross ?? false), () =>
        together(edges),
      )
      return { edges, button }
    },
  )
  const enable = () => {
    for (const [edge, button] of buttons) button.enable(edge in shown)
    for (const { edges, button } of groups) {
      button.disabled = !(inner && edges !== OUTER ? INNER.some((edge) => edge in shown) : true)
    }
  }
  enable()
  draw()
  const node = el('div', `ieum-edges${inner ? ' ieum-edges-inner' : ''}`, picture)
  for (const button of buttons.values()) node.append(button.node)
  node.append(el('div', 'ieum-edge-groups', ...groups.map(({ button }) => button)))
  return {
    node,
    /** What to write: the choice of each edge that is down. */
    get lines() {
      return Object.fromEntries(pressed)
    },
    lineChosen() {
      if (!instant()) return
      for (const edge of pressed.keys()) pressed.set(edge, { ...choice })
      draw()
    },
    /** Other cells (모든 셀), or the same after they were written. */
    show(next, { keep = false } = {}) {
      shown = next
      if (!keep) for (const edge of [...pressed.keys()]) press(edge, false)
      enable()
      draw()
    },
  }
}

/** The hatch of a fill as lines over a swatch. */
function hatchLines(hatch, color, width, height, gap = 6) {
  const d = []
  const across = (y) => `M0 ${y}H${width}`
  const down = (x) => `M${x} 0V${height}`
  if (hatch === 0 || hatch === 4) for (let y = gap / 2; y < height; y += gap) d.push(across(y))
  if (hatch === 1 || hatch === 4) for (let x = gap / 2; x < width; x += gap) d.push(down(x))
  for (let x = -height; x < width; x += gap) {
    if (hatch === 2 || hatch === 5) d.push(`M${x} 0L${x + height} ${height}`)
    if (hatch === 3 || hatch === 5) d.push(`M${x} ${height}L${x + height} 0`)
  }
  return svg('path', { d: d.join(''), fill: 'none', stroke: color, 'stroke-width': 1 })
}

const swatch = ({ face, hatch, hatchColor }, width, height) =>
  svg(
    'svg',
    {
      viewBox: `0 0 ${width} ${height}`,
      width,
      height,
      class: 'ieum-swatch',
      'aria-hidden': 'true',
    },
    svg('rect', { width, height, class: 'ieum-paper' }),
    ...(face ? [svg('rect', { width, height, fill: face })] : []),
    ...(hatch >= 0 && hatch !== null
      ? [hatchLines(hatch, hatchColor ?? '#000000', width, height)]
      : []),
  )

/** 색 채우기 없음, or a colour with a hatch. `props` is what to write, {} when nothing was chosen. */
export function fillFields(form, value) {
  const { say } = form
  let touched = false
  let own = value
  const kind = form.choice(
    [
      { value: 'none', key: 'V', text: say('색 채우기 없음', 'No fill') },
      { value: 'solid', key: 'O', text: say('색', 'Color') },
    ],
    { value: value.kind, plain: true, onChange: () => changed() },
  )
  const [none, solid] = kind.parts.map(({ part }) => part)
  const face = form.color({ value: value.face, key: 'C', onChange: () => pick() })
  const hatchColor = form.color({ value: value.hatchColor, key: 'K', onChange: () => pick() })
  const hatch = form.select(
    HATCHES.map(([own, ko, en]) => [
      own,
      say(ko, en),
      swatch({ hatch: own, hatchColor: 'currentColor' }, 32, 16),
    ]),
    { value: value.hatch ?? -1, key: 'L', onChange: () => pick(), width: 172 },
  )
  const preview = el('div', 'ieum-fill-preview')
  const note = el('p', 'ieum-note')
  const current = () => ({
    kind: kind.value,
    face: face.value,
    hatch: hatch.value,
    hatchColor: hatchColor.value,
  })
  const draw = () => {
    const now = current()
    preview.replaceChildren(swatch(now.kind === 'solid' ? now : {}, 160, 72))
    note.textContent =
      now.kind !== null
        ? ''
        : own.kind === 'gradient' || own.kind === 'image'
          ? say(
              own.kind === 'gradient'
                ? '그러데이션 배경이 있습니다. 위에서 고르면 바뀝니다.'
                : '그림 배경이 있습니다. 위에서 고르면 바뀝니다.',
              own.kind === 'gradient'
                ? 'The fill is a gradient. Choosing above replaces it.'
                : 'The fill is a picture. Choosing above replaces it.',
            )
          : say(
              '칸마다 배경이 다릅니다. 고르지 않으면 그대로 둡니다.',
              'The cells differ. They stay as they are unless you choose.',
            )
    note.hidden = note.textContent === ''
  }
  const changed = () => {
    touched = true
    draw()
  }
  /** A colour or a hatch picked means a coloured fill. */
  const pick = () => {
    kind.value = 'solid'
    changed()
  }
  const node = el(
    'div',
    'ieum-fill',
    el(
      'div',
      'ieum-fill-fields',
      none,
      solid,
      el(
        'div',
        'ieum-under',
        form.row(form.label(say('면 색', 'Face'), 'C', face), face.node),
        form.row(form.label(say('무늬 색', 'Hatch color'), 'K', hatchColor), hatchColor.node),
        form.row(form.label(say('무늬 모양', 'Hatch'), 'L', hatch), hatch.node),
      ),
      note,
    ),
    preview,
  )
  draw()
  return {
    node,
    get props() {
      return (touched && fillProps(current())) || {}
    },
    show(next) {
      own = next
      touched = false
      kind.value = next.kind
      face.value = next.face
      hatchColor.value = next.hatchColor
      hatch.value = next.hatch ?? -1
      draw()
    },
  }
}

/** The diagonals the engine writes: three bits, and where each draws from its corner. */
const SHAPES = [
  { value: 0b010, ko: '대각선', en: 'Diagonal', to: [[1, 1]] },
  { value: 0b011, ko: '옆 변 가운데로', en: 'To the middle of the side', to: [[1, 0.5]] },
  {
    value: 0b110,
    ko: '아래(위) 변 가운데로',
    en: 'To the middle of the bottom (top)',
    to: [[0.5, 1]],
  },
  {
    value: 0b111,
    ko: '세 갈래',
    en: 'Three lines',
    to: [
      [1, 1],
      [1, 0.5],
      [0.5, 1],
    ],
  },
]
const CENTERS = [
  {
    value: 'VERTICAL',
    key: 'O',
    ko: '가로 중심선',
    en: 'Horizontal center line',
    ends: [[0, 0.5, 1, 0.5]],
  },
  {
    value: 'HORIZONTAL',
    key: 'R',
    ko: '세로 중심선',
    en: 'Vertical center line',
    ends: [[0.5, 0, 0.5, 1]],
  },
  {
    value: 'CROSS',
    key: 'Q',
    ko: '가로와 세로 중심선',
    en: 'Both center lines',
    ends: [
      [0, 0.5, 1, 0.5],
      [0.5, 0, 0.5, 1],
    ],
  },
]
/** The lines of the diagonals in a unit square; \ starts at the top left, / at the top right. */
const diagonalEnds = (way, bits) =>
  (SHAPES.find((shape) => shape.value === bits)?.to ?? []).map(([x, y]) =>
    way === 'falling' ? [0, 0, x, y] : [1, 0, 1 - x, y],
  )
const place = ([x1, y1, x2, y2], x, y, width, height) => [
  x + x1 * width,
  y + y1 * height,
  x + x2 * width,
  y + y2 * height,
]

const diagonalIcon = (ends) =>
  svg(
    'svg',
    { viewBox: '0 0 20 20', width: 20, height: 20, 'aria-hidden': 'true' },
    svg('rect', {
      x: 3.5,
      y: 3.5,
      width: 13,
      height: 13,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-opacity': 0.45,
      'stroke-dasharray': '1.5 1.5',
    }),
    svg('path', {
      d: ends.map((one) => pathOf(place(one, 3.5, 3.5, 13, 13))).join(''),
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.75,
    }),
  )

/**
 * The diagonals \ and / and the centre lines, with their line. A centre line and the diagonals
 * leave each other out. `center` false leaves the centre lines away (a zone has none).
 */
export function diagonalFields(form, value, { center = true } = {}) {
  const { say } = form
  const touched = new Set()
  const start = (way) => value[way]
  const line = lineFields(form, {
    value: value.line,
    onChange() {
      touched.add('line')
      draw()
    },
  })
  const one = (way, letters, none, name) =>
    form.choice(
      [
        { value: 0, key: none, text: say('없음', 'None'), icon: diagonalIcon([]) },
        ...SHAPES.map((shape, i) => ({
          value: shape.value,
          key: letters[i],
          text: say(shape.ko, shape.en),
          icon: diagonalIcon(diagonalEnds(way, shape.value)),
        })),
      ],
      {
        value: start(way),
        name,
        onChange(next) {
          touched.add(way)
          if (next && middle) {
            middle.value = 'NONE'
            touched.add('center')
          }
          draw()
        },
      },
    )
  const falling = one('falling', '1234', 'G', say('＼ 대각선', 'Falling diagonal'))
  const rising = one('rising', 'ABHI', 'F', say('／ 대각선', 'Rising diagonal'))
  const middle = center
    ? form.choice(
        [
          { value: 'NONE', key: 'N', text: say('없음', 'None'), icon: diagonalIcon([]) },
          ...CENTERS.map(({ value: own, key, ko, en, ends }) => ({
            value: own,
            key,
            text: say(ko, en),
            icon: diagonalIcon(ends),
          })),
        ],
        {
          value: value.center,
          name: say('중심선', 'Center lines'),
          onChange(next) {
            touched.add('center')
            if (next !== 'NONE') {
              falling.value = 0
              rising.value = 0
              touched.add('falling').add('rising')
            }
            draw()
          },
        },
      )
    : null
  const preview = svg('svg', { viewBox: '0 0 160 130', class: 'ieum-edges-picture' })
  let base = value.line
  function draw() {
    const now = changedLine({ type: 1, width: 0, color: '#000000', ...drop(base) }, line.choice)
    const ends = [
      ...diagonalEnds('falling', falling.value),
      ...diagonalEnds('rising', rising.value),
      ...(CENTERS.find((one) => one.value === middle?.value)?.ends ?? []),
    ]
    preview.replaceChildren(
      svg('rect', { x: 10, y: 10, width: 140, height: 110, class: 'ieum-paper ieum-paper-edge' }),
      ...ends.flatMap((one) => strokes(now, ...place(one, 10, 10, 140, 110))),
    )
  }
  draw()
  const group = (title, control) =>
    el('div', 'ieum-diagonal', el('span', 'dialog-label', title), control.node)
  const node = el(
    'div',
    'ieum-two',
    el(
      'div',
      'ieum-stack',
      line.node,
      group(say('＼ 대각선', 'Falling diagonal'), falling),
      group(say('／ 대각선', 'Rising diagonal'), rising),
      ...(middle ? [group(say('＋ 중심선', 'Center lines'), middle)] : []),
    ),
    preview,
  )
  return {
    node,
    get props() {
      if (touched.size === 0) return {}
      const drawn = falling.value || rising.value || (middle && middle.value !== 'NONE')
      // a diagonal drawn where there was none needs a line of its own
      const own = drawn ? { ...drop(base), ...drop(line.choice) } : drop(line.choice)
      return diagonalProps({
        falling: touched.has('falling') ? falling.value : null,
        rising: touched.has('rising') ? rising.value : null,
        center: touched.has('center') ? middle.value : null,
        line: own,
      })
    },
    show(next) {
      touched.clear()
      base = next.line
      line.show(next.line)
      falling.value = next.falling
      rising.value = next.rising
      if (middle) middle.value = next.center
      draw()
    },
  }
}

/** Without what is null: that is not known, or not chosen. */
const drop = (values) =>
  Object.fromEntries(Object.entries(values).filter(([, one]) => one !== null && one !== undefined))
