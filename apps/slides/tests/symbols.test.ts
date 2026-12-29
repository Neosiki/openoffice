import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it } from 'vitest'
import { SymbolDialog } from '../src/renderer/components/SymbolDialog'
import { getRecentSymbols, pushRecentSymbol, symbolSubsets } from '../src/renderer/symbols'

describe('Symbol dialog data', () => {
  beforeEach(() => localStorage.clear())

  it('offers each character of a subset once, and none that draws nothing', () => {
    for (const lang of ['ko', 'en'])
      for (const { chars } of symbolSubsets(lang)) {
        expect(new Set(chars).size).toBe(chars.length)
        expect(chars.length).toBeGreaterThan(10)
        for (const nothing of ['\u00ad', '\u03a2']) expect(chars).not.toContain(nothing)
      }
  })

  it('opens on the symbols the language uses most', () => {
    expect(symbolSubsets('ko')[0]!.chars).toEqual(expect.arrayContaining(['\u203b', '\u300c']))
    expect(symbolSubsets('en')[0]!.chars).toEqual(expect.arrayContaining(['\u00a9', '\u20ac']))
    expect(symbolSubsets('en')[0]!.chars).not.toContain('\u203b')
  })

  it('keeps the symbols used most recently first, each once, sixteen at most', () => {
    expect(getRecentSymbols()).toEqual([])
    pushRecentSymbol('a')
    pushRecentSymbol('b')
    expect(pushRecentSymbol('a')).toEqual(['a', 'b'])
    for (let i = 0; i < 20; i++) pushRecentSymbol(String.fromCodePoint(0x2190 + i))
    const recent = getRecentSymbols()
    expect(recent).toHaveLength(16)
    expect(recent[0]).toBe(String.fromCodePoint(0x2190 + 19))
    expect(recent).not.toContain('a')
  })

  it('reads a damaged store as empty', () => {
    localStorage.setItem('slides:recent-symbols', '{oops')
    expect(getRecentSymbols()).toEqual([])
    localStorage.setItem('slides:recent-symbols', JSON.stringify(['x', 7, '', 'x']))
    expect(getRecentSymbols()).toEqual(['x'])
  })
})

describe('Insert > Symbol', () => {
  it('has the keys again once a symbol went into the text', () => {
    const [text, holder] = [document.createElement('input'), document.createElement('div')]
    document.body.append(text, holder)
    const root = createRoot(holder)
    const typed: string[] = []
    const onInsert = (symbol: string) => {
      typed.push(symbol)
      text.focus()
    }
    act(() => root.render(createElement(SymbolDialog, { onInsert, onClose: () => {} })))
    const insert = document.querySelector<HTMLButtonElement>('.modal .primary')!
    insert.focus()
    act(() => insert.click())
    expect(typed).toHaveLength(1)
    expect(document.activeElement).toBe(insert)
    act(() => root.unmount())
    text.remove()
    holder.remove()
  })
})
