import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Lang } from '@genoffice/i18n'
import type { DictationBridge, DictationFailure, DictationState } from './bridge'
import { loudness, openMicrophone, type Microphone } from './microphone'

/** So many bars of sound are shown, a tenth of a second each. */
export const BARS = 40
/** Nobody has spoken for so long: the microphone is not left open behind their back. */
const SILENT_MS = 60_000
const LANGUAGE_KEY = 'ieum.dictation.language'

export type DictationPhase = 'off' | 'starting' | 'listening' | 'ending'

export interface DictationWords {
  /** what stands before the words in the box, and behind them */
  before: string
  after: string
  settled: string
  loose: string
}

/** What the line above the box asks or tells. */
export type DictationNotice =
  | { kind: 'model' }
  | { kind: 'getting'; done: number }
  | { kind: 'ready' }
  | { kind: 'language' }
  | { kind: 'failed'; reason: DictationFailure }

export interface Dictation {
  phase: DictationPhase
  words: DictationWords
  levels: readonly number[]
  seconds: number
  notice: DictationNotice | null
  missingBytes: number
  /** what can be spoken, and what the person speaks, as codes */
  languages: readonly string[]
  language: string
  setLanguage(code: string): void
  askLanguage(): void
  dismiss(): void
  start(): void
  /** hears the last words, then puts everything into the box */
  finish(): void
  /** puts in what is seen now, at once: the person begins to type */
  settle(): void
  /** leaves the box as it was */
  drop(): void
  getModel(): void
  cancelModel(): void
}

/** The code of the language of the app. */
const ownLanguage = (lang: Lang) => (lang === 'zh-TW' ? 'zh-Hant' : lang.split('-')[0]!)

function storedLanguage(): string | null {
  try {
    return localStorage.getItem(LANGUAGE_KEY)
  } catch {
    return null
  }
}

/** Two texts one behind the other, with a space where words would touch. */
export function joinWords(first: string, second: string): string {
  if (first === '' || second === '') return first + second
  const touches = /[\p{L}\p{N}.,!?;:)\]"'’”]$/u.test(first) && /^[\p{L}\p{N}([“‘]/u.test(second)
  const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}。、！？]$/u
  const isUnspaced =
    unspaced.test(first) && /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(second)
  return first + (touches && !isUnspaced ? ' ' : '') + second
}

const NOTHING: DictationWords = { before: '', after: '', settled: '', loose: '' }

/**
 * Dictation for one input box. The box keeps its text while somebody speaks;
 * the words are shown over it, and go into it as one step to undo when the
 * person ends it. It never sends anything.
 *
 * Null where there is no dictation: no shell, no engine, or not offered yet.
 */
export function useDictation({
  bridge,
  lang,
  value,
  onChange,
  textareaRef,
}: {
  bridge: DictationBridge | undefined
  lang: Lang
  value: string
  onChange: (next: string) => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
}): Dictation | null {
  const [state, setState] = useState<DictationState | null>(null)
  const [phase, setPhase] = useState<DictationPhase>('off')
  const [words, setWords] = useState(NOTHING)
  const [levels, setLevels] = useState<readonly number[]>([])
  const [seconds, setSeconds] = useState(0)
  const [notice, setNotice] = useState<DictationNotice | null>(null)
  const [chosen, setChosen] = useState(storedLanguage)

  const live = useRef({ value, onChange })
  live.current = { value, onChange }
  /** The dictation that goes on. What comes of an earlier one is not listened to. */
  const run = useRef<{
    microphone: Microphone | null
    said: string
    seen: DictationWords
    from: number
    to: number
    text: string
  } | null>(null)

  const languages = state?.languages ?? []
  // An earlier version could be told to find out the language itself ('auto').
  const language = chosen !== null && languages.includes(chosen) ? chosen : ownLanguage(lang)

  const look = useCallback(async () => {
    const now = (await bridge?.state(language).catch(() => null)) ?? null
    setState(now)
    return now
  }, [bridge, language])
  useEffect(() => void look(), [look])

  /** Puts words into the box where the cursor was, so that one undo takes them out again. */
  const insert = useCallback(
    (one: NonNullable<typeof run.current>, spoken: string) => {
      if (spoken === '') return
      const { value: now, onChange: change } = live.current
      // Somebody else changed the box meanwhile: then the words go to its end.
      const [from, to] = now === one.text ? [one.from, one.to] : [now.length, now.length]
      const tail = now.slice(to)
      const all = joinWords(joinWords(now.slice(0, from), spoken).slice(from), tail)
      const text = all.slice(0, all.length - tail.length)
      const box = textareaRef.current
      if (box && box.isConnected && box.value === now) {
        box.focus()
        box.setSelectionRange(from, to)
        if (document.execCommand?.('insertText', false, text)) return
      }
      change(now.slice(0, from) + text + tail)
    },
    [textareaRef],
  )

  /** Whatever ends it, the microphone is closed and the box is the person's again. */
  const end = useCallback(
    (spoken: string) => {
      const one = run.current
      if (!one) return
      run.current = null
      one.microphone?.close()
      setPhase('off')
      setWords(NOTHING)
      setLevels([])
      insert(one, spoken)
    },
    [insert],
  )

  const drop = useCallback(() => {
    if (!run.current) return
    bridge?.drop()
    end('')
  }, [bridge, end])

  const settle = useCallback(() => {
    const one = run.current
    if (!one) return
    bridge?.drop()
    end(joinWords(one.said, one.seen.settled + one.seen.loose))
  }, [bridge, end])

  const finish = useCallback(() => {
    const one = run.current
    if (!one) return
    // nothing can have been said before the microphone was open
    if (!one.microphone) return drop()
    one.microphone.close()
    setPhase('ending')
    bridge?.finish()
  }, [bridge, drop])

  const start = useCallback(async () => {
    if (!bridge || run.current) return
    setNotice(null)
    const now = await look()
    if (!now?.available || run.current) return
    if (!now.languages.includes(language)) return setNotice({ kind: 'language' })
    if (now.missingBytes > 0) return setNotice({ kind: 'model' })

    const box = textareaRef.current
    const { value: text } = live.current
    const from = box?.selectionStart ?? text.length
    const to = box?.selectionEnd ?? text.length
    const place = { before: text.slice(0, from), after: text.slice(to) }
    const one = { microphone: null as Microphone | null, said: '', seen: NOTHING, from, to, text }
    run.current = one
    let heardAt = performance.now()
    const show = (settled: string, loose: string) => {
      one.seen = { ...place, settled, loose }
      // with the spaces they get in the text, also where nothing is settled yet
      const sure = joinWords(place.before, joinWords(one.said, settled))
      const all = joinWords(place.before, joinWords(one.said, settled + loose))
      setWords({
        ...place,
        settled: sure.slice(place.before.length),
        loose: all.slice(sure.length),
      })
    }
    show('', '')
    setPhase('starting')
    setLevels([])
    setSeconds(0)
    box?.focus()

    const fail = (reason: DictationFailure) => {
      if (run.current !== one) return
      const spoken = joinWords(one.said, one.seen.settled + one.seen.loose)
      end(spoken)
      setNotice(reason === 'no-model' ? { kind: 'model' } : { kind: 'failed', reason })
      if (reason === 'no-model') void look()
    }
    const result = await bridge.start(language, (event) => {
      if (run.current !== one) return
      if (event.kind === 'ended') {
        if (event.reason) return fail(event.reason)
        return end(joinWords(one.said, one.seen.settled + one.seen.loose))
      }
      heardAt = performance.now()
      if (event.kind === 'said') {
        one.said = joinWords(one.said, event.text)
        show('', '')
      } else show(event.settled, event.loose)
    })
    if (run.current !== one) {
      // given up while the system was asked
      if (result.ok) bridge.drop()
      return
    }
    if (!result.ok) return result.reason === 'canceled' ? drop() : fail(result.reason)

    let parts = 0
    try {
      const microphone = await openMicrophone(
        (samples) => {
          if (run.current !== one || one.microphone === null) return
          bridge.sound(samples)
          // only now is somebody who speaks heard
          if (parts++ === 0) setPhase((now) => (now === 'starting' ? 'listening' : now))
          setLevels((before) => [...before.slice(1 - BARS), loudness(samples)])
          if (parts % 10 === 0) setSeconds(parts / 10)
          if (performance.now() - heardAt > SILENT_MS) finish()
        },
        () => {
          if (run.current === one) finish()
        },
      )
      if (run.current !== one) return microphone.close()
      one.microphone = microphone
      heardAt = performance.now()
    } catch {
      bridge.drop()
      fail('denied')
    }
  }, [bridge, drop, end, finish, language, look, textareaRef])

  // Out of sight the microphone is not open.
  useEffect(() => {
    if (phase === 'off') return
    const hidden = () => {
      if (document.visibilityState === 'hidden') finish()
    }
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [phase, finish])
  // The panel is closed: what was said is kept in its text.
  const atEnd = useRef(settle)
  useLayoutEffect(() => {
    atEnd.current = settle
  })
  useEffect(() => () => atEnd.current(), [])

  if (!bridge || !state?.available) return null
  return {
    phase,
    words,
    levels,
    seconds,
    notice,
    missingBytes: state.missingBytes,
    languages,
    language,
    setLanguage: (code) => {
      setChosen(code)
      setNotice(null)
      try {
        localStorage.setItem(LANGUAGE_KEY, code)
      } catch {
        // it holds until the page is closed
      }
    },
    askLanguage: () => setNotice({ kind: 'language' }),
    dismiss: () => setNotice(null),
    start: () => void start(),
    finish,
    settle,
    drop,
    getModel: () => {
      setNotice({ kind: 'getting', done: 0 })
      void bridge
        .getModel(language, (done) =>
          setNotice((now) => (now?.kind === 'getting' ? { ...now, done } : now)),
        )
        .then(async (result) => {
          await look()
          if (result.ok) setNotice({ kind: 'ready' })
          else if (result.reason === 'canceled') setNotice(null)
          else setNotice({ kind: 'failed', reason: result.reason })
        })
    },
    cancelModel: () => bridge.cancelModel(),
  }
}
