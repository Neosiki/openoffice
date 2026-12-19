/**
 * Reads and changes a project's film for the app: the files around the pure
 * work in `film-ops.mjs`. One change is one step that can be taken back while
 * nothing else has changed the film since.
 */
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { applyFilmOps, filmTable } from './film-ops.mjs'

const CAPTIONS = 'captions.vtt'
/** how many steps can be taken back */
const KEPT_STEPS = 100
/** the most media files a read lists */
const MEDIA_MAX = 200

/**
 * The clip or caption line behind a block of the editor's timeline. A clip's
 * block ends in `#<track>.<place>`, both counted from 0 as the film's file has
 * them; a caption line's in `#<the line's id>`.
 */
export function shownClip({ value, cues }, block) {
  const [, track, place] = /#(\d+)\.(\d+)$/.exec(block) ?? []
  if (track !== undefined) return value.tracks[track]?.clips[place]?.id ?? null
  const line = /\.vtt#(.+)$/.exec(block)?.[1]
  return (line !== undefined && cues?.find((cue) => cue.id === line)?.label) || null
}

/** the kit's planner of transitions and filters (vendor/video-kit); without it an AI only has the other ops */
const EDIT_MODEL = '../../edit-model.mjs'
/** the kit's files for ordinary video color, by the names a project keeps them under */
const STANDARD_COLORS = ['in-rec709.ctf', 'out-rec709.ctf']

export function createFilmEditor({ fromKit, kitFile }) {
  let kit
  const load = () =>
    (kit ??= Promise.all([
      fromKit('plugins/film/lib/film-core.mjs'),
      fromKit('plugins/film/lib/host.mjs'),
      fromKit('src/webvtt.mjs'),
      existsSync(kitFile(EDIT_MODEL)) ? fromKit(EDIT_MODEL) : undefined,
    ]).then(([core, host, vtt, plan]) => ({
      ...core,
      mediaFacts: host.mediaFacts,
      ...vtt,
      plan,
      standardColors: Object.fromEntries(
        STANDARD_COLORS.map((name) => [
          `looks/${name}`,
          readFileSync(kitFile(`src/color/transforms/${name}`), 'utf8'),
        ]),
      ),
    })))
  const steps = new Map()

  async function mediaOf(k, root, value) {
    const names = new Set(value.tracks.flatMap((t) => t.clips.map((c) => c.src)))
    const listed = await readdir(join(root, 'assets'), { recursive: true }).catch(() => [])
    for (const name of listed) {
      if (names.size >= MEDIA_MAX) break
      const file = `assets/${name.replaceAll('\\', '/')}`
      if (!file.includes('/.') && k.clipKind(file)) names.add(file)
    }
    const files = new Map()
    await Promise.all(
      [...names].map(async (src) => {
        const kind = k.clipKind(src)
        const path = join(root, decodeURI(src.split('#')[0]))
        const facts = kind === 'page' || !existsSync(path) ? null : await k.mediaFacts(path)
        files.set(src, { kind, ...(facts ?? {}) })
      }),
    )
    return new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)))
  }

  /** the film with its caption lines and media, ready to be read or changed */
  async function open(root) {
    const k = await load()
    const film = await k.readProjectFilm(root)
    if (!film.value && film.text.trim()) throw new Error('the video file cannot be read')
    const value = structuredClone(film.value ?? k.EMPTY_FILM)
    const src = value.tracks.find((t) => t.captions)?.captions.src ?? null
    const captionText = src
      ? await readFile(join(root, decodeURI(src)), 'utf8').catch(() => '')
      : null
    const vtt = k.readVtt(captionText ?? 'WEBVTT\n')
    const cues = vtt.cues.map((cue, i) => ({
      ...cue,
      text: k.cuePlain(cue.text),
      raw: cue.text,
      label: `c${i + 1}`,
    }))
    const { fps } = await k.readProjectSettings(root)
    return {
      k,
      before: { film: film.value, captionText },
      src,
      vtt,
      state: {
        value,
        cues: src ? cues : null,
        media: await mediaOf(k, root, value),
        fps: fps > 0 ? fps : 30,
        readText: (path) => {
          const file = join(root, path)
          return existsSync(file) ? readFileSync(file, 'utf8') : null
        },
      },
    }
  }

  async function read({ path, name, seen }) {
    const { k, state } = await open(path)
    // the editor's clock reads hours, minutes, seconds and frames
    const [h, m, s, f] = (seen?.clock ?? []).map(Number)
    const playhead =
      f === undefined ? null : h * 3600 + m * 60 + s + Math.round((f / state.fps) * 100) / 100
    const clips = (seen?.clips ?? []).map((block) => shownClip(state, block)).filter(Boolean)
    return { text: filmTable(state, k, { name, seen: seen && { clips, playhead } }) }
  }

  async function apply({ path, ops }) {
    const { k, before, src, vtt, state } = await open(path)
    const plain = new Map((state.cues ?? []).map((c) => [c.label, c.text]))
    const done = applyFilmOps(state, ops, k)
    if (!done.ok) return { ok: false, results: done.results }
    let captionFile = src
    let captionText = before.captionText
    if (done.cuesChanged) {
      if (!src) {
        captionFile = existsSync(join(path, CAPTIONS))
          ? `captions-${randomUUID().slice(0, 8)}.vtt`
          : CAPTIONS
        k.applyOps(state.value, [
          { op: 'captions', at: 0, captions: { src: captionFile, kind: 'captions' } },
        ])
      }
      // a line whose words are as they were keeps its marks (word times, styles)
      const cues = state.cues.map(({ label, raw, ...cue }) => ({
        ...cue,
        text: raw !== undefined && plain.get(label) === cue.text ? raw : k.cueEscape(cue.text),
      }))
      captionText = k.writeVtt({ ...vtt, cues })
    }
    // what the film is about to name is there before it does; what is there already is the person's
    for (const [name, text] of done.files) {
      const file = join(path, name)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, text, { flag: 'wx' }).catch((error) => {
        if (error.code !== 'EEXIST') throw error
      })
    }
    const filmChanged = JSON.stringify(before.film) !== JSON.stringify(state.value)
    const writeCaptions = () => writeFile(join(path, decodeURI(captionFile)), captionText)
    // a new caption file is there before the film names it
    if (done.cuesChanged) await writeCaptions()
    if (filmChanged) {
      await k
        .changeProjectFilm(path, (_value, current) => {
          if (JSON.stringify(current.value) !== JSON.stringify(before.film)) {
            throw new Error('the person changed the video at the same time; read it again')
          }
          const { doc, problems } = k.readFilm(state.value)
          if (!doc) throw new Error(problems.join('\n'))
          return { value: state.value }
        })
        .catch(async (error) => {
          if (done.cuesChanged && src)
            await writeFile(join(path, decodeURI(src)), before.captionText)
          else if (done.cuesChanged) await rm(join(path, captionFile), { force: true })
          throw error
        })
    }
    const after = { film: (await k.readProjectFilm(path)).value, captionText }
    const token = randomUUID()
    steps.set(token, { path, before, after, captionFile })
    if (steps.size > KEPT_STEPS) steps.delete(steps.keys().next().value)
    return {
      ok: true,
      results: done.results,
      changed: filmChanged || done.cuesChanged,
      token,
      film: JSON.stringify(after.film),
    }
  }

  /** Takes a step back; false when the film is not as that step left it. */
  async function undo({ token }) {
    const step = steps.get(token)
    if (!step) return { undone: false }
    const k = await load()
    const { path, before, after, captionFile } = step
    const file = captionFile && join(path, decodeURI(captionFile))
    const now = file ? await readFile(file, 'utf8').catch(() => null) : null
    const same = (await k.readProjectFilm(path)).value
    if (now !== after.captionText || JSON.stringify(same) !== JSON.stringify(after.film))
      return { undone: false }
    if (JSON.stringify(before.film) !== JSON.stringify(after.film)) {
      await k.changeProjectFilm(
        path,
        // a film without keyframes says so, or the writer keeps the ones it finds
        () => ({ value: { keyframes: {}, ...structuredClone(before.film ?? k.EMPTY_FILM) } }),
        { undo: true },
      )
    }
    if (file && before.captionText !== null) await writeFile(file, before.captionText)
    steps.delete(token)
    return { undone: true, film: JSON.stringify((await k.readProjectFilm(path)).value) }
  }

  return { read, apply, undo }
}
