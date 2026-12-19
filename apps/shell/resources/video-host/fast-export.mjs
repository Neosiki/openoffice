/**
 * Export of a film that is only cuts and captions: ffmpeg reads the footage
 * from its files and encodes it once, with no browser drawing frames.
 *
 * What the film is, and whether a frame read straight is the frame the editor
 * shows, is told by the film's own page. That page is opened in a hidden
 * window of the app (`askShell('page')`), not in a separate browser: it says
 * where its clips are, draws two frames of each file to compare, and draws
 * the captions alone as pictures with alpha.
 *
 * A film with anything else in it (effects, pages, moving captions, fades) is
 * refused with `needs-full-render`; nothing is written then.
 */
/* global document -- the functions given to evaluate() run in the film's page */
import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { frameDistance, isSameFrame } from './frame-check.mjs'

const FILM = 'film.html'
/** bits for each pixel of each frame, what the kit gives a chip's encoder */
const BITS_PER_PIXEL = 0.165
/** 8-bit 4:2:0 as every player takes it, its colors said to be BT.709 */
const PIXELS =
  'format=yuv420p,setsar=1,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709'

/** a block this near is the same picture shown the same way; another tone curve is 8 and more apart */
const PLAIN_BLOCK = 4

/** Runs at most `limit` pieces of work at a time. */
function atMost(limit) {
  let running = 0
  const queue = []
  const next = () => {
    running--
    queue.shift()?.()
  }
  return async (work) => {
    if (running >= limit) await new Promise((go) => queue.push(go))
    running++
    try {
      return await work()
    } finally {
      next()
    }
  }
}

export function createFastExporter({ fromKit, askShell, trace = () => {} }) {
  let kit
  const comparing = atMost(3)
  const load = () =>
    (kit ??= Promise.all([
      fromKit('plugins/film/lib/direct.mjs'),
      fromKit('plugins/film/lib/host.mjs'),
      fromKit('plugins/film/lib/shared.mjs'),
      fromKit('plugins/film/lib/rate.mjs'),
      fromKit('plugins/film/server/project-settings.mjs'),
      fromKit('src/encoders.mjs'),
      fromKit('src/media-tools.mjs'),
    ]).then(([direct, host, shared, rate, settings, encoders, media]) => ({
      ...direct,
      serve: host.serve,
      filmSound: shared.filmSound,
      exactRate: rate.exactRate,
      readProjectSettings: settings.readProjectSettings,
      ...encoders,
      mix: media.mix,
      ffmpeg: media.ffmpeg,
    })))

  /** The film's page in the hidden window, with the few calls the kit makes of a browser page. */
  async function openPage(url) {
    const page = await askShell('page.open', { url })
    const call = async (op, args) => {
      trace(`${op} ${op === 'page.evaluate' ? args.code.slice(0, 60).replace(/\s+/g, ' ') : ''}`)
      return askShell(op, { page: page.id, ...args })
    }
    const evaluate = (fn, arg) =>
      call('page.evaluate', {
        code: `(${typeof fn === 'function' ? fn.toString() : `() => (${fn})`})(${JSON.stringify(arg) ?? 'undefined'})`,
      })
    const inner = {
      evaluate,
      addStyleTag: async ({ content }) => {
        const id = `ieum-${randomUUID()}`
        await evaluate(
          ([name, css]) => {
            const style = document.createElement('style')
            style.id = name
            style.textContent = css
            document.head.append(style)
          },
          [id, content],
        )
        return { evaluate: () => evaluate((name) => document.getElementById(name)?.remove(), id) }
      },
    }
    return {
      meta: page.meta,
      page: inner,
      seek: (t) => call('page.seek', { t }),
      capture: async () => Buffer.from(await call('page.capture', {}), 'base64'),
      transparent: () => call('page.transparent', {}),
      close: () => call('page.close', {}),
    }
  }

  /** the encoder for a size and rate; trying the graphics chip takes seconds, so it is told once */
  const encoders = new Map()
  const encoderFor = (k, size, fps) => {
    const key = `${size.w}x${size.h}@${fps}`
    if (!encoders.has(key)) {
      const told = findEncoder(k, size, fps)
      told.catch(() => encoders.delete(key))
      encoders.set(key, told)
    }
    return encoders.get(key)
  }
  async function findEncoder(k, size, fps) {
    const have = await k.encoders()
    const encoder = await k.hardwareEncoder('h264', have, process.platform, size)
    const bits = Math.min(120e6, Math.max(2e6, size.w * size.h * fps * BITS_PER_PIXEL))
    const tags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
    if (encoder) {
      const quality = (await k.holdsQuality(encoder, size)) ? 'high' : undefined
      const format = k.chipDelivery(encoder, bits, { gop: fps * 2, quality }, tags)
      return { encoder, video: format.video }
    }
    return {
      encoder: 'libx264',
      video: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', ...tags],
    }
  }

  /** The way of showing a file's tones in which every one of `frames` is the page's, or null. */
  async function toneOf(k, clip, frames, layers, rate) {
    const how = { size: layers.stage, rate, ground: layers.ground }
    let tones = k.tonesFor(clip.footage)
    for (const { frame, plan, drawn } of frames) {
      const same = []
      for (const tone of tones) {
        const segments = plan.segments.map((s) => ({ ...s, tone }))
        const graph = k.straightGraph({ ...plan, segments }, how)
        const far = await comparing(() => frameDistance(graph, drawn, layers.stage))
        trace(`frame ${frame} ${tone} ${JSON.stringify(far)}`)
        if (isSameFrame(far)) same.push({ tone, mean: far.mean })
        // the likeliest way comes first and is plainly the one: the others are not looked at
        if (far?.block <= PLAIN_BLOCK && same.length) break
      }
      tones = same.sort((a, b) => a.mean - b.mean).map((s) => s.tone)
    }
    return frames.length ? (tones[0] ?? null) : null
  }

  /**
   * Draws two frames of each file by the page and reads them straight. A file
   * whose frames differ in every way a screen may show its tones loses its
   * footage, and the film is then not exported this way.
   */
  async function checkFootage(k, film, layers, rate, duration) {
    const bare = { ...layers, captions: { tracks: [], still: true } }
    const hidden = await film.page.addStyleTag({
      content: '[data-film-captions] { visibility: hidden !important; }',
    })
    const files = Map.groupBy(
      layers.layers.filter((l) => l.footage),
      (l) => `${l.file}\n${l.fit}`,
    )
    // the page draws one frame at a time; the comparing is ffmpeg's and goes on beside it
    const checks = []
    for (const clips of files.values()) {
      const frames = []
      for (const share of [0.25, 0.75]) {
        const frame = Math.round((clips[0].at + (clips[0].end - clips[0].at) * share) * rate.fps)
        const plan = k.straightPlan(bare, frame, frame + 1, rate.fps, duration)
        if (plan?.files[0] !== clips[0].file) continue
        await film.seek(Math.min(frame / rate.fps, duration - 1e-4))
        frames.push({ frame, plan, drawn: await film.capture() })
      }
      checks.push(toneOf(k, clips[0], frames, layers, rate).then((tone) => ({ clips, tone })))
    }
    for (const { clips, tone } of await Promise.all(checks)) {
      for (const clip of clips) {
        if (tone) clip.footage.tone = tone
        else clip.footage = null
      }
    }
    await hidden.evaluate()
  }

  async function run({ path, out, onProgress }) {
    const started = Date.now()
    const steps = {}
    let last = started
    const step = (name) => {
      steps[name] = Date.now() - last
      trace(`${name} done`)
      last = Date.now()
    }
    trace('start')
    const k = await load()
    trace('kit loaded')
    const work = join(dirname(out), `.ieum-video-${randomUUID()}`)
    const site = await k.serve(path)
    let film
    try {
      film = await openPage(`${site.url}/${FILM}`)
      step('open')
      const { duration, width, height } = film.meta
      if (!(duration > 0)) throw Object.assign(new Error('the film is empty'), { code: 'empty' })
      const rate = k.exactRate(readFps(await k.readProjectSettings(path)))
      const frames = Math.max(1, Math.round(duration * rate.fps))
      const size = { w: width, h: height }
      const chosen = encoderFor(k, size, rate.fps)
      chosen.catch(() => {})
      const layers = await k.layersOf(film, path, FILM)
      if (layers) await checkFootage(k, film, layers, rate, duration)
      const plan = layers && k.straightPlan(layers, 0, frames, rate.fps, duration)
      if (!plan) {
        throw Object.assign(new Error('the film needs the full renderer'), {
          code: 'needs-full-render',
        })
      }
      step('check')

      await mkdir(work, { recursive: true })
      const pictures = new Map()
      if (plan.overlays.length) {
        await k.captionsAlone(film)
        await film.transparent()
        for (const [i, over] of plan.overlays.entries()) {
          await film.seek(over.at / rate.fps)
          const file = join(work, `caption-${i}.png`)
          await writeFile(file, await film.capture())
          pictures.set(over.key, file)
        }
      }
      step('captions')

      const { encoder, video } = await chosen
      step('encoder')
      const picture = join(work, 'picture.mp4')
      const sound = join(work, 'sound.m4a')
      const clips = await k.filmSound({ film, root: path, entry: FILM }, 0)
      const length = frames / rate.fps
      await Promise.all([
        k.straight(plan, picture, {
          size,
          rate,
          ground: layers.ground,
          format: { video, pix: PIXELS },
          pictures,
          onFrames: (n) => onProgress(Math.min(0.98, n / frames)),
        }),
        clips.length
          ? k.mix(clips, length, sound, ['-c:a', 'aac', '-b:a', '192k'], { limit: true })
          : null,
      ])
      step('encode')
      const whole = join(work, 'film.mp4')
      await k.ffmpeg([
        ...['-i', picture, ...(clips.length ? ['-i', sound] : [])],
        ...['-c', 'copy', '-movflags', '+faststart', whole],
      ]).done
      await rename(whole, out)
      step('join')
      onProgress(1)
      return { out, frames, encoder, captions: pictures.size, ms: Date.now() - started, steps }
    } finally {
      await film?.close().catch(() => {})
      await site.close()
      await rm(work, { recursive: true, force: true })
    }
  }
  return { run }
}

const readFps = (settings) => (settings?.fps > 0 ? settings.fps : 30)
