// A clip whose file name has a `%` (as speech hearing already allows) must still
// be readable: decodeURI throws URIError on a raw `%` that is not an escape.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript of the host, without types
import { createFilmEditor } from '../host/film-edit.mjs'

const FILM = {
  tracks: [{ clips: [{ id: 'take', src: 'assets/50%.mp4', time: [0, 2] }] }],
}

describe('reading a film whose media name has a percent sign', () => {
  let root = ''

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    root = ''
  })

  it('opens the project instead of throwing URIError', async () => {
    root = await mkdtemp(join(tmpdir(), 'film-edit-src-'))
    await mkdir(join(root, 'assets'))
    await writeFile(join(root, 'assets', '50%.mp4'), '')
    const color = join(root, 'look.ctf')
    await writeFile(color, '')

    const modules: Record<string, object> = {
      'plugins/film/lib/film-core.mjs': {
        readProjectFilm: async () => ({ value: structuredClone(FILM), text: 'film' }),
        readProjectSettings: async () => ({ fps: 30 }),
        clipKind: (src: string) => (src.endsWith('.mp4') ? 'video' : null),
        EMPTY_FILM: { tracks: [] },
      },
      'plugins/film/lib/host.mjs': {
        mediaFacts: async () => ({ duration: 2, w: 1280, h: 720, audio: true }),
      },
      'src/webvtt.mjs': { readVtt: () => ({ cues: [] }) },
      'plugins/film/lib/captions.mjs': {
        madeOfSpeech: () => false,
        untouchedSpeech: () => false,
      },
      'plugins/film/server/caption-tracks.mjs': { syncSpeechCaptions: async () => {} },
      'studio/server/saved.mjs': { takeSaved: async () => null },
    }

    const editor = createFilmEditor({
      fromKit: async (name: string) => modules[name] ?? {},
      kitFile: (rel: string) => (rel.endsWith('.ctf') ? color : join(root, rel)),
    })

    const table = await editor.read({ path: root, name: 'sale' })
    expect(table.text).toContain('assets/50%.mp4')
  })
})
