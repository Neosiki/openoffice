// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { syncPrivateFonts } from '../src/renderer/doc-fonts'

// The canvas draws with FontFaces registered under family names, one set for the whole page.
// Decks carry their own subsets of the same families, so the page has to hold those of the
// deck it shows and no others.

interface Listed {
  id: string
  family: string
  bold: boolean
  italic: boolean
  src: string
  installed?: true
  strikes?: true
}

const listed = (family: string, src: string): Listed => ({
  id: `${family}|00`,
  family,
  bold: false,
  italic: false,
  src,
})

class FakeFace {
  /** What the bytes say they are: see `faceData` */
  readonly from: string
  constructor(
    readonly family: string,
    data: ArrayBuffer,
  ) {
    this.from = new TextDecoder().decode(data)
  }
  load(): Promise<this> {
    return this.from.startsWith('broken')
      ? Promise.reject(new Error('OTS parsing error'))
      : Promise.resolve(this)
  }
}

let faces: FakeFace[]
let main: Listed[]
let rejected: string[][]
/** Bytes of a face name the file they came from */
let faceData: (id: string) => Promise<ArrayBuffer | null>

const drawn = () => faces.map((f) => `${f.family}=${f.from}`).sort()

beforeEach(() => {
  faces = []
  main = []
  rejected = []
  faceData = async (id) =>
    new TextEncoder().encode(main.find((f) => f.id === id)!.src).buffer as ArrayBuffer
  vi.stubGlobal('FontFace', FakeFace)
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: {
      add: (f: FakeFace) => faces.push(f),
      delete: (f: FakeFace) => {
        const at = faces.indexOf(f)
        if (at >= 0) faces.splice(at, 1)
        return at >= 0
      },
      dispatchEvent: () => true,
    },
  })
  ;(window as { slidesApi?: unknown }).slidesApi = {
    privateFontFaces: async () => main,
    privateFontData: (id: string) => faceData(id),
    privateFontRejected: async (srcs: string[]) => {
      rejected.push(srcs)
    },
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete (window as { slidesApi?: unknown }).slidesApi
  delete window.__genofficePrivateFaces
  delete window.__genofficeDocFontsSynced
})

describe('syncPrivateFonts', () => {
  it('takes down the fonts of the deck shown before', async () => {
    main = [listed('Shared', 'first deck'), listed('Only First', 'first deck')]
    await syncPrivateFonts()
    expect(drawn()).toEqual(['Only First=first deck', 'Shared=first deck'])

    // The next deck in the same tab carries its own cut of one of them
    main = [listed('Shared', 'second deck')]
    await syncPrivateFonts()
    expect(drawn()).toEqual(['Shared=second deck'])
    expect(rejected).toEqual([])
  })

  it('reports a font the page cannot load and does not leave it behind', async () => {
    main = [listed('Whole', 'fine'), listed('Cut', 'broken')]
    await syncPrivateFonts()
    expect(drawn()).toEqual(['Whole=fine'])
    expect(rejected).toEqual([['broken']])

    // Main lists it no more, and nothing is asked again
    main = [listed('Whole', 'fine')]
    await syncPrivateFonts()
    expect(drawn()).toEqual(['Whole=fine'])
    expect(rejected).toHaveLength(1)
  })

  it('drops a font that finishes loading after the deck was replaced', async () => {
    main = [listed('Slow', 'first deck')]
    let deliver!: (data: ArrayBuffer) => void
    faceData = () => new Promise((resolve) => (deliver = resolve))
    const first = syncPrivateFonts()
    await vi.waitFor(() => expect(deliver).toBeDefined())

    main = []
    await syncPrivateFonts()
    deliver(new TextEncoder().encode('first deck').buffer as ArrayBuffer)
    await first
    expect(drawn()).toEqual([])
  })

  it('takes the file of an installed font the page cannot draw by its name', async () => {
    // Widths of the probe by the first font of the stack the page finds, per pixel of size
    const pixels = (px: number) => (px <= 24 ? Math.round(7 * px) / px + 0.3 : 7)
    const known: Record<string, (px: number) => number> = {
      monospace: () => 6,
      serif: () => 5,
      "'Found'": () => 7,
      "'Strikes'": pixels,
      // It has them as well, but the page passes them over
      "'Passed Over'": () => 7,
    }
    const context = {
      font: '',
      measureText() {
        const [, size, stack] = /^([\d.]+)px (.+)$/.exec(this.font)!
        const px = Number(size)
        const first = stack!.split(', ').find((f) => known[f]) ?? 'monospace'
        return { width: known[first]!(px) * px }
      },
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
    const installed = (family: string, src: string, strikes?: true): Listed => ({
      ...listed(family, src),
      installed: true,
      ...(strikes ? { strikes } : {}),
    })
    main = [
      installed('Found', 'found.ttf'),
      installed('Lost', 'lost.ttf'),
      installed('Strikes', 'strikes.ttc', true),
      installed('Passed Over', 'passed.ttf', true),
      installed('Lost Too', 'broken'),
      listed('Private', 'cloud'),
    ]
    await syncPrivateFonts()
    expect(drawn()).toEqual(['Lost=lost.ttf', 'Private=cloud', 'Strikes=strikes.ttc'])
    // One the page cannot load keeps being drawn by its name: the layout does not give it up
    expect(rejected).toEqual([])
    vi.restoreAllMocks()
  })
})
