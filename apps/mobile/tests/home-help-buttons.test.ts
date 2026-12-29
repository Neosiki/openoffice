// The help says which buttons to press: a name in [brackets] is what some button of the app is
// called, in every screen language. The words of a button and the help change in different files.
import { describe, expect, it, vi } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { DRIVE_ARTICLE, HELP_ARTICLES } from '../src/renderer/home/help/articles'
import { MOBILE_DICTS } from '../src/renderer/i18n'

/** Drawn on their buttons, and no words */
const SIGNS = ['⋯', '+']

describe('buttons named in the help', () => {
  it.each([...LANGS])('are called so on the screen (%s)', (lang) => {
    const words = MOBILE_DICTS[lang]
    const named = [...HELP_ARTICLES, DRIVE_ARTICLE]
      .flatMap(({ bodyKeys }) => bodyKeys)
      .flatMap((key) => [...words[key].matchAll(/\[([^\]]+)\]/g)].map(([, name]) => name!))
    const onScreen = new Set<string>(
      Object.entries(words)
        .filter(([key]) => !/^(homeHelp|voiceHelp|driveHelp)/.test(key))
        .map(([, text]) => text),
    )
    expect(named.length).toBeGreaterThan(50)
    expect(named.filter((name) => !SIGNS.includes(name) && !onScreen.has(name))).toEqual([])
  })
})

it('says nothing of recording in a build without voice notes', async () => {
  const keysWith = async (hasVoiceNotes: boolean) => {
    vi.resetModules()
    vi.doMock('../src/renderer/editors/voice/released', () => ({ hasVoiceNotes }))
    const { HELP_ARTICLES } = await import('../src/renderer/home/help/articles')
    return HELP_ARTICLES.flatMap(({ bodyKeys }) => bodyKeys)
  }
  const said = await keysWith(false)
  const { pdfRecordTool, pdfRecordListen } = MOBILE_DICTS.en
  const named = (key: (typeof said)[number]) =>
    [pdfRecordTool, pdfRecordListen].some((name) => MOBILE_DICTS.en[key].includes(`[${name}]`))
  expect(said.filter(named)).toEqual([])
  expect((await keysWith(true)).filter(named)).toHaveLength(2)
})
