// Asking a file for its bookmarks and recordings only when it has some, and once.
import { describe, expect, it, vi } from 'vitest'
import {
  holdsText,
  namesOwnKey,
  savedStudyParts,
} from '../src/renderer/editors/pdf/edit/studyParts'

const file = (text: string): Uint8Array => new TextEncoder().encode(text)
const model = (text: string, password: string | null = null) => ({
  originalBytes: file(text),
  encrypted: password !== null,
  password,
})

describe('what a file names', () => {
  it('is found wherever it stands, and only when it is whole', () => {
    expect(holdsText(file('aabaac'), 'aac')).toBe(true)
    expect(holdsText(file('x/Name'), '/Name')).toBe(true)
    expect(holdsText(file('/Nam'), '/Name')).toBe(false)
    expect(holdsText(file(''), 'a')).toBe(false)
  })

  it('is looked for once in each open file', () => {
    const open = model('<< /GenOfficeBookmark true >>')
    const look = vi.spyOn(open.originalBytes, 'indexOf')
    expect(namesOwnKey(open, 'bookmark')).toBe(true)
    const looks = look.mock.calls.length
    expect(namesOwnKey(open, 'bookmark')).toBe(true)
    expect(look.mock.calls.length).toBe(looks)
    expect(namesOwnKey(open, 'recordings')).toBe(false)
    expect(namesOwnKey(model('nothing'), 'bookmark')).toBe(false)
  })

  it('takes a large file without the screen standing still', () => {
    const large = new Uint8Array(40 << 20)
    // Packed data: every byte as often as any other.
    for (let i = 0, r = 1; i < large.length; i++) {
      r = (Math.imul(r, 1_103_515_245) + 12_345) >>> 0
      large[i] = r >>> 16
    }
    const from = performance.now()
    expect(holdsText(large, '/GenOfficeTape')).toBe(false)
    expect(performance.now() - from).toBeLessThan(2_000)
  })
})

describe('reading the parts', () => {
  const parts = { bookmarks: [], recordings: [] }

  it('happens once for all who ask, with the password of the document', async () => {
    const open = model('x', 'pw')
    const readStudyParts = vi.fn(() => Promise.resolve(parts))
    const engine = () => ({ readStudyParts })
    const answers = await Promise.all([
      savedStudyParts(open, engine),
      savedStudyParts(open, engine),
    ])
    expect(answers).toEqual([parts, parts])
    expect(readStudyParts.mock.calls).toEqual([[open.originalBytes, 'pw']])
  })

  it('is tried again after it failed', async () => {
    const open = model('x')
    const readStudyParts = vi.fn(() => Promise.resolve(parts))
    readStudyParts.mockRejectedValueOnce(new Error('stopped'))
    const engine = () => ({ readStudyParts })
    await expect(savedStudyParts(open, engine)).rejects.toThrow('stopped')
    expect(await savedStudyParts(open, engine)).toEqual(parts)
  })
})
