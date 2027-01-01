import { afterEach, describe, expect, it, vi } from 'vitest'
import { imageSearch } from '../src/index'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
  delete process.env.SERPER_API_KEY
})

function mockFetch(handler: (url: string) => { ok: boolean; json?: unknown; text?: string }) {
  globalThis.fetch = vi.fn(async (url: unknown) => {
    const r = handler(String(url))
    return {
      ok: r.ok,
      status: r.ok ? 200 : 500,
      headers: new Map(),
      json: async () => r.json,
      text: async () => r.text ?? '',
    }
  }) as unknown as typeof fetch
}

describe('imageSearch usable size before max', () => {
  it('keeps scanning past tiny Serper hits so a later usable image still fills max', async () => {
    mockFetch((url) => {
      expect(url).toBe('https://google.serper.dev/images')
      return {
        ok: true,
        json: {
          images: [
            {
              title: 'tiny-1',
              imageUrl: 'https://cdn.example.com/1.jpg',
              link: 'https://example.com',
              imageWidth: 32,
              imageHeight: 32,
            },
            {
              title: 'tiny-2',
              imageUrl: 'https://cdn.example.com/2.jpg',
              link: 'https://example.com',
              imageWidth: 48,
              imageHeight: 48,
            },
            {
              title: 'tiny-3',
              imageUrl: 'https://cdn.example.com/3.jpg',
              link: 'https://example.com',
              imageWidth: 64,
              imageHeight: 64,
            },
            {
              title: 'big',
              imageUrl: 'https://cdn.example.com/big.jpg',
              link: 'https://example.com',
              imageWidth: 800,
              imageHeight: 600,
            },
          ],
        },
      }
    })
    const r = await imageSearch('cats', 3, { prefer: 'serper', serperKey: 'k' })
    expect(r.method).toBe('serper')
    expect(r.images.map((i) => i.title)).toEqual(['big'])
  })
})
