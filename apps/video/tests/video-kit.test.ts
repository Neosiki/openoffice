// The editing kit's intake (vendor/video-kit/bundle.mjs): the pin, what is
// left out, the shown name and the stand-ins. No network.
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  isShipped,
  loadConfig,
  packageFiles,
  standIn,
  verifyIntegrity,
  withPageChanges,
  withProductName,
  // @ts-expect-error plain JavaScript of the build, without types
} from '../../../vendor/video-kit/bundle.mjs'
// @ts-expect-error plain JavaScript of the host, without types
import { knowOwnEdits } from '../host/editor-page.mjs'

/** one entry of a tar, as npm writes them */
function entry(name: string, text: string, type = '0'): Buffer {
  const header = Buffer.alloc(512)
  header.write(name, 0)
  header.write(text.length.toString(8).padStart(11, '0'), 124)
  header.write(type, 156)
  const body = Buffer.alloc(Math.ceil(text.length / 512) * 512)
  body.write(text)
  return Buffer.concat([header, body])
}
const pack = (...entries: Buffer[]) => gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]))
const files = (archive: Buffer) =>
  [...packageFiles(archive)].map((f: { path: string; bytes: Buffer }) => [
    f.path,
    f.bytes.toString(),
  ])

describe('the pinned package', () => {
  it('is refused when its bytes are not the pinned ones', () => {
    const bytes = Buffer.from('release')
    const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`
    expect(() => verifyIntegrity(bytes, integrity, 'kit')).not.toThrow()
    expect(() => verifyIntegrity(Buffer.from('other'), integrity, 'kit')).toThrow(/not the pinned/)
  })

  it('gives its files without the folder npm puts them in', () => {
    const long = `package/${'deep/'.repeat(30)}a.js`
    const record = ` path=${long}\n`
    const pax = `${record.length + 3}${record}`
    expect(
      files(pack(entry('package/a.js', 'one'), entry('x', pax, 'x'), entry('cut', 'two'))),
    ).toEqual([
      ['a.js', 'one'],
      [long.slice('package/'.length), 'two'],
    ])
  })

  it('is refused when an entry leaves its folder or is a link', () => {
    expect(() => files(pack(entry('package/../../a.js', 'x')))).toThrow(/unsafe path/)
    expect(() => files(pack(entry('package/a.js', '', '2')))).toThrow(/no file/)
  })
})

describe('what is shipped', () => {
  const config = loadConfig()
  it('keeps the editor, its server and the files of its default title', () => {
    for (const path of [
      'studio/server/server.mjs',
      'studio/ui/dist/index.html',
      'plugins/film/server/exports.mjs',
      'plugins/film/src/any.js',
      'library/index.json',
      'library/text/text/files/text.html',
      'LICENSE',
    ]) {
      expect(isShipped(path, config), path).toBe(true)
    }
  })

  it('leaves out other services, models and sample media', () => {
    for (const path of [
      'plugins/vimeo/plugin.json',
      'models/vision/models.json',
      'library/pairs/a.mp3',
      'plugins/cut/skills/cut/SKILL.md',
      'bin/openfilm.mjs',
    ]) {
      expect(isShipped(path, config), path).toBe(false)
    }
  })
})

describe('the shown name', () => {
  it('changes in texts, not in identifiers or keys', () => {
    expect(withProductName('title:"Sign in to OpenFilm"', 'Ours')).toBe('title:"Sign in to Ours"')
    const code = 'window.OpenFilm.run(), byOpenFilm:1, OpenFilmError, {OpenFilm: 1}, OpenFilm("x")'
    expect(withProductName(code, 'Ours')).toBe(code)
  })
})

describe('the stand-ins', () => {
  it('load by name, as the kit imports them, and refuse only when used', async () => {
    const url = `data:text/javascript,${encodeURIComponent(standIn('playwright-core'))}`
    const { chromium } = (await import(/* @vite-ignore */ url)) as {
      chromium: { launch(): Promise<unknown>; executablePath(): string }
    }
    expect(chromium.executablePath()).toBe('')
    await expect(chromium.launch()).rejects.toThrow('playwright-core is not part of this app')
  })
})

describe("the app's own saves", () => {
  const page = () => {
    const heard: ((event: { source: unknown; data: unknown }) => void)[] = []
    const win = {
      parent: {},
      addEventListener: (_type: string, handler: (typeof heard)[number]) => heard.push(handler),
    } as { parent: object; ieumOwnEdit?: (film: unknown) => boolean }
    knowOwnEdits(win, 2)
    const tell = (edit: unknown, source: unknown = win.parent) =>
      heard.forEach((handler) => handler({ source, data: { ieumVideoEdit: edit } }))
    return { own: (film: unknown) => win.ieumOwnEdit!(film), tell }
  }
  const film = (at: number) => ({ tracks: [{ clips: [{ id: 'a', at }] }] })

  it('are known while one is made and by the film it left', () => {
    const { own, tell } = page()
    expect(own(film(1))).toBe(false)
    tell({ begun: true })
    expect(own(film(1))).toBe(true)
    tell({ film: JSON.stringify(film(1)) })
    expect(own(film(1))).toBe(true)
    expect(own(film(2))).toBe(false)
  })

  it('end with an edit that failed, and are told by the app alone', () => {
    const { own, tell } = page()
    tell({ begun: true })
    tell({ film: undefined })
    expect(own(film(1))).toBe(false)
    tell({ begun: true }, {})
    expect(own(film(1))).toBe(false)
  })

  it('are left out of what the page takes for edits undone by others', () => {
    // the rule as the kit's built page has it: `seen` is the film compared with next time
    const rule =
      'const took=(d,h)=>{if(now=d,h==="server"){const O=Q9(Ce.current,d,0);said.push(O);Ce.current=d}}'
    const run = (own: boolean) =>
      new Function(
        'window',
        `let now;const said=[],Ce={current:"old"},Q9=(a,b)=>a+">"+b;${withPageChanges(rule)};took("new","server");return [said,Ce.current,now]`,
      )({ ieumOwnEdit: () => own })
    expect(run(false)).toEqual([['old>new'], 'new', 'new'])
    expect(run(true)).toEqual([[], 'new', 'new'])
    expect(withPageChanges('if(h==="server"){go()}')).toBe('if(h==="server"){go()}')
  })
})

describe('what the page cannot do here', () => {
  it('is not where the captions panel starts, nor among its tabs', () => {
    const made = new Map<string, number>()
    const maker =
      'const [a,o]=f.useState("speech"),i=[{id:"speech",label:r("plugin.cut.assetDrawer.captionsFromSpeech")},{id:"file"},{id:"hand"}]'
    expect(withPageChanges(maker, made)).toBe(
      'const [a,o]=f.useState("hand"),i=[{id:"file"},{id:"hand"}]',
    )
    expect([...made.values()]).toEqual([1])
  })

  it('leaves the recorder of the tab of voices, under its own name', () => {
    expect(withPageChanges('Qc=t=>mn.group[t]??(t==="text"?ua:t==="captions"?"speech":"")')).toBe(
      'Qc=t=>mn.group[t]??(t==="voice"?"record":t==="text"?ua:t==="captions"?"speech":"")',
    )
    expect(withPageChanges('r?.title??r.id:n(`assetDrawer.cat_${a}`)}')).toBe(
      'r?.title??r.id:n(a==="voice"?"assetDrawer.voiceRecord":`assetDrawer.cat_${a}`)}',
    )
  })
})
