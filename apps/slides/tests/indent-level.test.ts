import { describe, expect, it } from 'vitest'
import { shiftIndentLevel, tabTypesCharacter } from '../src/renderer/indent-level'

function editor(): { root: HTMLElement; paras: HTMLElement[] } {
  const root = document.createElement('div')
  root.innerHTML = '<div>one</div><div>two</div><div>three</div>'
  document.body.appendChild(root)
  return { root, paras: Array.from(root.querySelectorAll('div')) }
}

function rangeOver(from: Node, to: Node): Range {
  const r = document.createRange()
  r.setStart(from.firstChild!, 1)
  r.setEnd(to.firstChild!, 1)
  return r
}

describe('Tab / Shift+Tab list level in the text edit', () => {
  it('Tab demotes the caret paragraph only', () => {
    const { root, paras } = editor()
    shiftIndentLevel(root, rangeOver(paras[1]!, paras[1]!), 1)
    expect(paras.map((p) => p.dataset.level)).toEqual([undefined, '1', undefined])
    // half an inch, at the scale the slide is shown
    expect(paras[1]!.style.marginLeft).toBe('48px')
  })

  it('Tab demotes every paragraph the selection touches', () => {
    const { root, paras } = editor()
    shiftIndentLevel(root, rangeOver(paras[0]!, paras[1]!), 1)
    expect(paras.map((p) => p.dataset.level)).toEqual(['1', '1', undefined])
  })

  it('a selection that ends at the start of the next paragraph leaves that paragraph alone', () => {
    const { root, paras } = editor()
    for (const end of [paras[1]!, paras[1]!.firstChild!]) {
      const r = document.createRange()
      r.setStart(paras[0]!.firstChild!, 0)
      r.setEnd(end, 0)
      shiftIndentLevel(root, r, 1)
    }
    expect(paras.map((p) => p.dataset.level)).toEqual(['2', undefined, undefined])
  })

  it('a selection that runs into an empty last paragraph changes it too', () => {
    const root = document.createElement('div')
    root.innerHTML = '<div>one</div><div><br></div>'
    document.body.appendChild(root)
    const paras = Array.from(root.querySelectorAll('div'))
    const r = document.createRange()
    r.setStart(paras[0]!.firstChild!, 0)
    r.setEnd(paras[1]!, 0)
    shiftIndentLevel(root, r, 1)
    expect(paras.map((p) => p.dataset.level)).toEqual(['1', '1'])
  })

  it('Shift+Tab promotes and stops at the top level; Tab stops at level 8', () => {
    const { root, paras } = editor()
    const r = rangeOver(paras[0]!, paras[0]!)
    shiftIndentLevel(root, r, 1)
    shiftIndentLevel(root, r, -1)
    shiftIndentLevel(root, r, -1)
    expect(paras[0]!.dataset.level).toBeUndefined()
    expect(paras[0]!.style.marginLeft).toBe('')
    for (let i = 0; i < 12; i++) shiftIndentLevel(root, r, 1)
    expect(paras[0]!.dataset.level).toBe('8')
  })
})

describe('the margin of a moved paragraph', () => {
  it('goes half an inch from where it stands, at the scale of the editor', () => {
    const { root, paras } = editor()
    root.dataset.scale = '2'
    paras[0]!.style.marginLeft = '60px'
    const r = rangeOver(paras[0]!, paras[0]!)
    shiftIndentLevel(root, r, 1)
    expect(paras[0]!.style.marginLeft).toBe('156px')
    shiftIndentLevel(root, r, -1)
    expect(paras[0]!.style.marginLeft).toBe('60px')
  })
})

// What PowerPoint for Windows does, measured with the key itself
describe('Tab types a tab, or moves the level', () => {
  const caret = (node: Node, offset: number): Range => {
    const r = document.createRange()
    r.setStart(node, offset)
    r.collapse(true)
    return r
  }
  const at = (blk: HTMLElement, offset: number) => caret(blk.firstChild!, offset)

  it('types a tab inside a paragraph, a list item too', () => {
    const { root, paras } = editor()
    paras[2]!.dataset.hadBullet = 'char'
    expect(tabTypesCharacter(root, at(paras[1]!, 2))).toBe(true)
    expect(tabTypesCharacter(root, at(paras[2]!, 5))).toBe(true)
  })

  it('types a tab at the start of a paragraph without a bullet, whatever its level', () => {
    const { root, paras } = editor()
    expect(tabTypesCharacter(root, at(paras[0]!, 0))).toBe(true)
    expect(tabTypesCharacter(root, caret(paras[0]!, 0))).toBe(true)
    paras[1]!.dataset.level = '1'
    expect(tabTypesCharacter(root, at(paras[1]!, 0))).toBe(true)
    // its bullet was taken off
    paras[2]!.dataset.hadBullet = 'char'
    paras[2]!.dataset.bullet = 'none'
    expect(tabTypesCharacter(root, at(paras[2]!, 0))).toBe(true)
  })

  it('types a tab in a box just opened, where the caret stands after the paragraph', () => {
    const { root, paras } = editor()
    const opened = document.createRange()
    opened.setStart(root, 1)
    expect(tabTypesCharacter(root, opened)).toBe(true)
    paras[0]!.replaceChildren(document.createElement('br'))
    expect(tabTypesCharacter(root, opened)).toBe(true)
    paras[0]!.dataset.listed = '1'
    expect(tabTypesCharacter(root, opened)).toBe(false)
  })

  it('moves the level at the start of a list item, one still blank too', () => {
    const { root, paras } = editor()
    paras[0]!.dataset.hadBullet = 'char'
    paras[1]!.dataset.bullet = 'number'
    paras[2]!.dataset.listed = '1'
    for (const p of paras) expect(tabTypesCharacter(root, at(p, 0))).toBe(false)
  })

  it('moves the level of a selection', () => {
    const { root, paras } = editor()
    expect(tabTypesCharacter(root, rangeOver(paras[0]!, paras[1]!))).toBe(false)
    expect(tabTypesCharacter(root, null)).toBe(false)
  })
})
