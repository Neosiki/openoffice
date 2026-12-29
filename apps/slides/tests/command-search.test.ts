// The search of the ribbon: what answers to what is typed, and how its button is found and pressed.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { COMMANDS, TAB_LABEL, type Command, type RibbonTab } from '../src/renderer/command-catalog'
import {
  nameIn,
  pressCommand,
  recentCommands,
  rememberCommand,
  searchCommands,
  shortName,
} from '../src/renderer/command-search'
import { strings } from '../src/renderer/i18n/strings'

const MAIN: RibbonTab[] = ['file', 'home', 'insert', 'draw', 'design', 'view']
const find = (typed: string, lang: 'ko' | 'en' = 'ko') =>
  searchCommands(
    COMMANDS,
    typed,
    lang,
    (c) => TAB_LABEL[c.tab],
    (c) => MAIN.includes(c.tab),
  )
const command = (id: string) => COMMANDS.find((c) => c.id === id)!

afterEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
})

describe('what answers', () => {
  it('finds a name without its spaces, and the exact one first', () => {
    expect(find('표그리기')[0]).toMatchObject({ name: '표 그리기' })
    expect(find('눈금선')[0]!.name).toBe('눈금선')
    expect(find('굵')[0]!.name).toBe('굵게')
  })

  it('finds it by its English name too, and by the words of where it is', () => {
    expect(find('eraser').map((f) => f.command.id)).toContain('draw/ribbonEraser')
    expect(find('slide size portrait', 'en')[0]!.command.id).toBe(
      'design/ribbonSlideSize/ribbonSlideSizePortrait',
    )
  })

  it('has what can be used before what needs something selected', () => {
    const ids = find('eraser', 'en').map((f) => f.command.id)
    expect(ids.indexOf('draw/ribbonEraser')).toBeLessThan(ids.indexOf('tableDesign/ribbonEraser'))
  })

  it('says nothing to nothing', () => {
    expect(find('  ')).toEqual([])
    expect(find('…')).toEqual([])
    expect(find('zzzz')).toEqual([])
  })

  it('has every command once, with a name in every language', () => {
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length)
    const langs = Object.keys(strings) as Array<keyof typeof strings>
    expect(langs).toHaveLength(22)
    for (const lang of langs)
      for (const c of COMMANDS)
        expect(shortName(lang, c.name).trim(), `${lang} ${c.id}`).not.toBe('')
  })

  it('has the name of a button, not the whole of its tip', () => {
    expect(shortName('en', 'ribbonCutTip')).toBe('Cut')
    expect(shortName('ko', 'ribbonSlideSize169')).toContain('16:9')
  })
})

describe('pressing it', () => {
  const heard: string[] = []
  function button(text: string, on: HTMLElement, tag = text): HTMLButtonElement {
    const el = document.createElement('button')
    el.innerHTML = `<span>${text}</span>`
    for (const type of ['mousedown', 'click'])
      el.addEventListener(type, () => heard.push(`${tag} ${type}`))
    on.append(el)
    return el
  }
  const body = () => {
    heard.length = 0
    const el = document.createElement('div')
    el.scrollIntoView = vi.fn()
    document.body.append(el)
    return el
  }
  const press = (id: string, root: HTMLElement) => pressCommand(command(id), () => root, 'en')

  it('presses the button as the mouse does', async () => {
    const root = body()
    button(nameIn('en', 'ribbonGrowFont'), root)
    expect(await press('home/ribbonGrowFont', root)).toBe('done')
    expect(heard).toEqual(['Increase Font Size mousedown', 'Increase Font Size click'])
  })

  it('opens the menu first, and picks in that one', async () => {
    const root = body()
    const wrap = document.createElement('div')
    wrap.className = 'rb-drop-wrap'
    root.append(wrap)
    button('Paste', wrap, 'menu').addEventListener('click', () => {
      const drop = document.createElement('div')
      drop.className = 'rb-drop'
      wrap.append(drop)
      button('Paste Special…', drop, 'item')
    })
    expect(await press('home/ribbonPaste/ribbonPasteSpecial', root)).toBe('done')
    expect(heard.at(-1)).toBe('item click')
  })

  it('unfolds the groups of a narrow window until it is there', async () => {
    const root = body()
    const fold = (name: string, inside: string) => {
      const el = button(name, root, name)
      el.setAttribute('data-rb-fold', '')
      let panel: HTMLElement | null = null
      el.addEventListener('click', () => {
        panel?.remove()
        if (panel) return void (panel = null)
        panel = document.createElement('div')
        root.append(panel)
        button(inside, panel, inside)
      })
    }
    // a folded group is not a command, though it can have the name of one
    fold('Bold', 'Italic')
    fold('Font', 'Bold')
    expect(await press('home/ribbonBold', root)).toBe('done')
    // the first group is opened and closed again, and then the button pressed
    expect(heard.filter((h) => h.endsWith(' click'))).toEqual([
      'Bold click',
      'Bold click',
      'Font click',
      'Bold click',
    ])
    expect(root.textContent).not.toContain('Italic')
  })

  it('points out a button that does nothing now, and tells what is not there', async () => {
    const root = body()
    const off = button('Bold', root)
    off.scrollIntoView = vi.fn()
    off.disabled = true
    expect(await press('home/ribbonBold', root)).toBe('off')
    expect(off.classList.contains('rb-found')).toBe(true)
    expect(heard).toEqual([])
    expect(await press('home/ribbonItalic', root)).toBe('missing')
  })
})

describe('the ones used last', () => {
  it('has the last one first, each once, and forgets what is not a command any more', () => {
    const ids = COMMANDS.slice(0, 8).map((c: Command) => c.id)
    for (const id of ids) rememberCommand(id, COMMANDS)
    rememberCommand(ids[5]!, COMMANDS)
    expect(recentCommands(COMMANDS).map((c) => c.id)).toEqual([
      ids[5],
      ids[7],
      ids[6],
      ids[4],
      ids[3],
      ids[2],
    ])
    expect(recentCommands(COMMANDS.slice(0, 4))).toHaveLength(2)
    localStorage.setItem('ai-slides-recent-commands', '{broken')
    expect(recentCommands(COMMANDS)).toEqual([])
  })
})
