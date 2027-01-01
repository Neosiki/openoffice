// The weights a font picker offers under a family. The names have to be the ones Office
// lists a weight by: checked against Word 16's own list of the fonts of a PC (2026-12-31).
import { describe, expect, it } from 'vitest'

import { weightFaces, weightsOf, type WeightFace } from '../src/face-weights'
import { resolveFamilyInfo } from '../src/family-info'

type Names = Record<number, string>

function nameTable(names: Names, platform = 3): Buffer {
  const records = Object.entries(names)
  const strings = records.map(([, text]) =>
    platform === 3 ? Buffer.from(text, 'utf16le').swap16() : Buffer.from(text, 'latin1'),
  )
  const header = Buffer.alloc(6 + 12 * records.length)
  header.writeUInt16BE(records.length, 2)
  header.writeUInt16BE(header.length, 4)
  let off = 0
  records.forEach(([id], i) => {
    const at = 6 + 12 * i
    header.writeUInt16BE(platform, at)
    header.writeUInt16BE(platform === 3 ? 1 : 0, at + 2)
    header.writeUInt16BE(platform === 3 ? 0x0409 : 0, at + 4)
    header.writeUInt16BE(Number(id), at + 6)
    header.writeUInt16BE(strings[i]!.length, at + 8)
    header.writeUInt16BE(off, at + 10)
    off += strings[i]!.length
  })
  return Buffer.concat([header, ...strings])
}

function os2(weight: number): Buffer {
  const buf = Buffer.alloc(86)
  buf.writeUInt16BE(weight, 4)
  return buf
}

function fvar(tags: string[], instances: Array<{ nameId: number; at: number[] }>): Buffer {
  const size = 4 + 4 * tags.length
  const buf = Buffer.alloc(16 + 20 * tags.length + size * instances.length)
  buf.writeUInt16BE(16, 4)
  buf.writeUInt16BE(tags.length, 8)
  buf.writeUInt16BE(20, 10)
  buf.writeUInt16BE(instances.length, 12)
  buf.writeUInt16BE(size, 14)
  tags.forEach((tag, i) => buf.write(tag, 16 + 20 * i, 'latin1'))
  instances.forEach(({ nameId, at }, i) => {
    const from = 16 + 20 * tags.length + size * i
    buf.writeUInt16BE(nameId, from)
    at.forEach((v, n) => buf.writeInt32BE(Math.round(v * 65536), from + 4 + 4 * n))
  })
  return buf
}

/** a file of a family whose weights are files of their own */
const file = (names: Names, weight: number) => weightFaces(nameTable(names), os2(weight), null)
const shown = (family: string, faces: WeightFace[], others: string[] = []) =>
  weightsOf(
    family,
    faces,
    new Set([family, ...others].map((n) => n.toLowerCase().replace(/ /g, ''))),
  )

const NOTO = [
  ...file({ 1: 'Noto Sans SC', 2: 'Regular', 4: 'Noto Sans SC', 6: 'NotoSansSC-Regular' }, 400),
  ...file({ 1: 'Noto Sans SC', 2: 'Bold', 4: 'Noto Sans SC Bold', 6: 'NotoSansSC-Bold' }, 700),
  ...file(
    {
      1: 'Noto Sans SC Black',
      2: 'Regular',
      4: 'Noto Sans SC Black',
      6: 'NotoSansSC-Black',
      16: 'Noto Sans SC',
      17: 'Black',
    },
    900,
  ),
  ...file(
    {
      1: 'Noto Sans SC Light',
      2: 'Regular',
      4: 'Noto Sans SC Light',
      6: 'NotoSansSC-Light',
      16: 'Noto Sans SC',
      17: 'Light',
    },
    300,
  ),
]

describe('the weights of a family with a file for each', () => {
  it('are listed light to heavy by the names Office knows, bold left to its button', () => {
    expect(shown('Noto Sans SC', NOTO)).toEqual([
      {
        name: 'Noto Sans SC Light',
        label: 'Light',
        weight: 300,
        local: ['Noto Sans SC Light', 'NotoSansSC-Light'],
      },
      {
        name: 'Noto Sans SC',
        label: 'Regular',
        weight: 400,
        local: ['Noto Sans SC', 'NotoSansSC-Regular'],
      },
      {
        name: 'Noto Sans SC Black',
        label: 'Black',
        weight: 900,
        local: ['Noto Sans SC Black', 'NotoSansSC-Black'],
      },
    ])
  })

  it('leave italics out and need more than one', () => {
    const faces = [
      ...file({ 1: 'Lone', 2: 'Regular' }, 400),
      ...file({ 1: 'Lone', 2: 'Bold' }, 700),
      ...file({ 1: 'Lone Light', 2: 'Italic', 16: 'Lone', 17: 'Light Italic' }, 300),
    ]
    expect(shown('Lone', faces)).toEqual([])
  })

  it('are found where the system made the family by dropping the style words', () => {
    // every file says 400, so the names give the order
    const faces = ['Bold', 'Light', 'Medium'].flatMap((w) =>
      file({ 1: `KoPubDotum ${w}`, 2: 'Regular' }, 400),
    )
    expect(shown('KoPubDotum', faces).map((w) => [w.label, w.weight])).toEqual([
      ['Light', 300],
      ['Medium', 500],
      ['Bold', 700],
    ])
  })

  it('stay with a family the system lists by itself', () => {
    const faces = [
      ...file({ 1: 'Arial', 2: 'Regular' }, 400),
      ...file({ 1: 'Arial Black', 2: 'Regular' }, 900),
      ...file({ 1: 'Arial Narrow', 2: 'Regular' }, 400),
    ]
    expect(shown('Arial', faces, ['Arial Black']).map((w) => w.name)).toEqual([
      'Arial',
      'Arial Narrow',
    ])
  })

  it('are named in full where the file puts the weight in its subfamily, as on a Mac', () => {
    const mac = (sub: string, weight: number) =>
      weightFaces(
        nameTable({ 1: 'Helvetica Neue', 2: sub, 4: `Helvetica Neue ${sub}` }, 1),
        os2(weight),
        null,
      )
    const faces = [...mac('Regular', 400), ...mac('Bold', 700), ...mac('Light', 300)]
    expect(shown('Helvetica Neue', faces).map((w) => w.name)).toEqual([
      'Helvetica Neue Light',
      'Helvetica Neue',
    ])
  })
})

it('takes no bold for the plain face, and no slanted face for a weight', () => {
  const faces = [
    ...file({ 1: 'Futura', 2: 'Medium' }, 500),
    ...file({ 1: 'Futura', 2: 'Bold' }, 700),
    ...file({ 1: 'Futura', 2: 'Inclined' }, 400),
  ]
  expect(shown('Futura', faces).map((w) => w.name)).toEqual(['Futura Medium'])
})

describe('the weights of a variable font', () => {
  const instances = (family: string, tags: string[], list: Array<[string, number[]]>) =>
    weightFaces(
      nameTable({
        1: family,
        2: 'Regular',
        4: family,
        ...Object.fromEntries(list.map(([name], i) => [256 + i, name])),
      }),
      os2(400),
      fvar(
        tags,
        list.map(([, at], i) => ({ nameId: 256 + i, at })),
      ),
    )

  it('are its instances, each with its place on the axes', () => {
    const faces = instances(
      'Noto Sans KR',
      ['wght'],
      [
        ['Regular', [400]],
        ['Thin', [100]],
        ['DemiLight', [350]],
        ['Bold', [700]],
      ],
    )
    expect(shown('Noto Sans KR', faces)).toEqual([
      {
        name: 'Noto Sans KR Thin',
        label: 'Thin',
        weight: 100,
        local: ['Noto Sans KR Thin', 'Noto Sans KR'],
      },
      {
        name: 'Noto Sans KR DemiLight',
        label: 'DemiLight',
        weight: 350,
        local: ['Noto Sans KR DemiLight', 'Noto Sans KR'],
      },
      {
        name: 'Noto Sans KR',
        label: 'Regular',
        weight: 400,
        local: ['Noto Sans KR Regular', 'Noto Sans KR'],
      },
    ])
  })

  it('are named as Office cuts them off, narrow ones last', () => {
    const faces = instances(
      'Bahnschrift',
      ['wght', 'wdth'],
      [
        ['SemiBold SemiCondensed', [600, 87.5]],
        ['Regular', [400, 100]],
        ['Light', [300, 100]],
      ],
    )
    const weights = shown('Bahnschrift', faces)
    expect(weights.map((w) => w.name)).toEqual([
      'Bahnschrift Light',
      'Bahnschrift',
      'Bahnschrift SemiBold SemiConden',
    ])
    expect(weights[2]).toMatchObject({ label: 'SemiBold SemiCondensed', stretch: 87.5 })
  })

  it('belong to the family an instance makes by its size', () => {
    const faces = instances(
      'Sitka',
      ['opsz', 'wght'],
      [
        ['Banner', [27.5, 400]],
        ['Banner Semibold', [27.5, 600]],
        ['Text', [12, 400]],
      ],
    )
    expect(shown('Sitka Banner', faces, ['Sitka Text']).map((w) => w.name)).toEqual([
      'Sitka Banner',
      'Sitka Banner Semibold',
    ])
  })

  it('survive a table cut short', () => {
    const table = fvar(['wght'], [{ nameId: 256, at: [100] }])
    const names = nameTable({ 1: 'Cut', 2: 'Regular' })
    for (const length of [0, 10, 20, table.length - 1])
      expect(weightFaces(names, null, table.subarray(0, length))).toHaveLength(1)
    expect(weightFaces(names.subarray(0, 12), null, null)).toEqual([])
  })
})

it('a weight is for the scripts of its family', () => {
  const info = new Map(
    resolveFamilyInfo(
      ['Noto Sans SC'],
      [{ name: 'Noto Sans SC', hangul: false, ea: true, cs: false }],
      NOTO,
    ),
  )
  expect(info.get('Noto Sans SC')!.weights).toHaveLength(3)
  expect(info.get('Noto Sans SC Light')).toEqual({ hangul: false, ea: true, cs: false })
})
