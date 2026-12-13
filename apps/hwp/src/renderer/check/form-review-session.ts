import type { AgentToolCall } from '@genoffice/agent-core'
import type {
  AgentFormReview,
  AgentFormReviewBaseline,
  AgentFormReviewIdentity,
  AgentFormReviewOptions,
} from '../../../studio-plugin/agent-plugin.mjs'
import type { AgentBridge } from '../ai/agent-bridge'

type Port = Pick<
  AgentBridge,
  | 'formReviewIdentity'
  | 'formReviewBaseline'
  | 'reviewForm'
  | 'readText'
  | 'foreignChanges'
  | 'documentDigest'
>
interface Snapshot {
  review: AgentFormReview | null
  running: boolean
}
interface Round {
  documentId: string
  roundId: string
  baseline: AgentFormReviewBaseline | null
  interrupted: boolean
  mixedEdits: boolean
}

const role =
  /(?:성명|이름|소속|신청인|신청자|담당자|작성자|대표자|제출자|보호자|연락처|전화번호|생년월일|주소|일시|날짜|기간|장소|기관명|부서|직위|금액|사유|필수|예시)[\s:：/()（）*]*$/u
const marker = /[○◯〇]{2,}|□{2,}|\bOOO+\b|\bYYYY\b|\(\s*예시[^)]*\)|홍길동/gu
const hasValue = (s: string) => /[\p{L}\p{N}]/u.test(s.replace(marker, '').replace(role, ''))
const blankMark = /^\s*[○◯〇□]\s*$/u

/** A replacement can span the label as well as the value. Only the changed
 * portion can supply a value. A preserved placeholder next to a typo cannot. */
function answered(before: string, after: string, previous: string) {
  if (before === after) return false
  let start = 0
  while (start < before.length && before[start] === after[start]) start++
  let a = before.length,
    b = after.length
  while (a > start && b > start && before[a - 1] === after[b - 1]) {
    a--
    b--
  }
  const put = after.slice(start, b)
  if (!hasValue(put)) return false
  if (blankMark.test(before)) return true
  if (!before.trim()) return role.test(previous.trim())
  if (role.test(before) && /[:：\s]$/u.test(before) && after.startsWith(before.trimEnd()))
    return true
  for (const hit of before.matchAll(marker)) {
    if (hit.index >= a || hit.index + hit[0].length <= start) continue
    if (hit[0] === '홍길동' && !role.test(before.slice(0, hit.index))) continue
    if (!put.includes(hit[0])) return true
  }
  return false
}

function filledBody(call: AgentToolCall, before: string, after: string) {
  const old = before.split(/\r?\n/)
  const next = after.split(/\r?\n/)
  if (call.name === 'insert_paragraphs' && next.length !== old.length) return false
  const find = call.input.find
  return old.some((line, i) => {
    if (typeof find === 'string' && !line.includes(find)) return false
    return answered(line, next[i] ?? '', old[i - 1] ?? '')
  })
}
function formTool(call: AgentToolCall) {
  if (call.name === 'check_boxes') return true
  if (call.name === 'fill_field')
    return typeof call.input.value === 'string' && !!call.input.value.trim()
  if (call.name === 'fill_cells' && Array.isArray(call.input.cells))
    return call.input.cells.some((cell) => typeof cell?.text === 'string' && cell.text.trim())
  return false
}

const bodyTools = new Set(['replace_text', 'replace_all', 'replace_selection', 'insert_paragraphs'])
async function optional<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return (await read()) ?? null
  } catch {
    return null
  }
}

let serial = 0
function token() {
  return String(++serial)
}

function empty(
  identity: AgentFormReviewIdentity,
  options: AgentFormReviewOptions,
  state: AgentFormReview['state'],
): AgentFormReview {
  return {
    documentId: identity.documentId,
    revision: identity.revision,
    scanId: options.scanId,
    source: options.source,
    interrupted: options.interrupted === true,
    mixedEdits: options.mixedEdits === true,
    roundId: options.roundId,
    state,
    comparison: 'none',
    pages: { before: null, after: null },
    issues: [],
    changes: [],
    coverage: [],
  }
}

export type FormReviewSession = ReturnType<typeof createFormReviewSession>
export type FormReviewRun = ReturnType<FormReviewSession['beginRun']>

/** Keep the live review with its tab. No text or answers are published to the
 * assistant's reply or to its persisted conversation. */
export function createFormReviewSession(bridge: Port) {
  const subscribers = new Set<() => void>()
  let snapshot: Snapshot = { review: null, running: false }
  let round: Round | null = null
  let scanSeq = 0
  let liveRun: string | null = null
  const identity = () => optional(() => bridge.formReviewIdentity())
  const foreign = () => optional(() => bridge.foreignChanges())
  function publish(review: AgentFormReview | null) {
    snapshot = { review, running: liveRun !== null }
    for (const listener of subscribers) listener()
  }
  function reset() {
    scanSeq++
    liveRun = null
    round = null
    publish(null)
  }
  function invalidate() {
    scanSeq++
    const current = snapshot.review
    if (current && current.state !== 'stale') publish(empty(current, current, 'stale'))
  }
  async function checkRevision() {
    const current = snapshot.review
    if (!current) return
    const now = await identity()
    if (current !== snapshot.review) return
    if (now && current.documentId !== now.documentId) reset()
    else if (!now || current.revision !== now.revision) invalidate()
  }
  async function scan(source: AgentFormReviewOptions['source'] = 'manual') {
    if (liveRun) return
    const seq = ++scanSeq
    const scanId = token()
    const initial = await identity()
    if (seq !== scanSeq) return
    if (initial && round && initial.documentId !== round.documentId) {
      round = null
      if (source !== 'manual') {
        publish(null)
        return
      }
    }
    const options: AgentFormReviewOptions = {
      scanId,
      source,
      roundId: round?.roundId ?? null,
      baseline: round?.baseline ?? null,
      mixedEdits: round?.mixedEdits ?? false,
      interrupted: round?.interrupted ?? false,
    }
    if (!initial) {
      publish(
        empty(
          snapshot.review ?? { documentId: round?.documentId ?? token(), revision: 0 },
          options,
          'failed',
        ),
      )
      return
    }
    publish(empty(initial, options, 'checking'))
    const review = await optional(() => bridge.reviewForm(options))
    if (seq !== scanSeq) return
    const now = await identity()
    if (seq !== scanSeq) return
    if (now && now.documentId !== initial.documentId) {
      reset()
      return
    }
    if (!now || now.revision !== initial.revision) {
      publish(empty(initial, options, 'stale'))
    } else if (!review) {
      publish(empty(initial, options, 'failed'))
    } else if (
      review.scanId !== scanId ||
      review.roundId !== options.roundId ||
      review.documentId !== initial.documentId ||
      review.revision !== initial.revision
    ) {
      publish(empty(initial, options, 'stale'))
    } else {
      publish(review)
    }
  }

  function beginRun() {
    const id = token()
    liveRun = id
    publish(snapshot.review)
    const original = identity()
    const beforeForeign = foreign()
    let baseline: Promise<AgentFormReviewBaseline | null> | undefined
    let changed = false
    let digestStart: string | null | undefined
    let digestEnd: string | null = null
    const pending = new Set<Promise<void>>()
    let finishing: Promise<void> | undefined

    function beginEdit(call: AgentToolCall) {
      if (liveRun !== id || finishing) return null
      let complete!: () => void
      const done = new Promise<void>((resolve) => {
        complete = resolve
      })
      pending.add(done)
      baseline ??= optional(() => bridge.formReviewBaseline())
      // This read lives only for this call. The display summary may omit the
      // marker or stop before the affected occurrence of a replace-all.
      const before = !changed && bodyTools.has(call.name) ? optional(() => bridge.readText()) : null
      return {
        baseline,
        before,
        async mutated(from: string | null, to: string | null) {
          if (liveRun !== id) return
          invalidate()
          if (digestStart === undefined) digestStart = from
          digestEnd = to
          if (changed) return
          if (formTool(call)) {
            changed = true
            return
          }
          if (!before) return
          const old = await before
          if (old === null) return
          const after = await optional(() => bridge.readText())
          if (after !== null && filledBody(call, old, after)) changed = true
        },
        close() {
          pending.delete(done)
          // A refused edit might leave a question open while the user types.
          // Only the first committed change pins the comparison.
          if (digestStart === undefined && pending.size === 0) baseline = undefined
          complete()
        },
      }
    }

    async function end(interrupted: boolean) {
      await Promise.all(pending)
      if (liveRun !== id) return
      const start = await original
      const initial = await baseline
      baseline = undefined
      const from = start ?? initial
      const finalDigest =
        changed && interrupted && digestStart != null
          ? await optional(() => bridge.documentDigest())
          : digestEnd
      const first = await beforeForeign
      const last = changed ? await foreign() : null
      const now = await identity()
      if (liveRun !== id) return
      liveRun = null
      if (from && now && from.documentId !== now.documentId) {
        reset()
        return
      }
      if (now && snapshot.review && snapshot.review.documentId !== now.documentId) reset()
      else publish(snapshot.review)
      if (!changed || (digestStart != null && digestStart === finalDigest)) return
      round = {
        roundId: id,
        documentId: now?.documentId ?? from?.documentId ?? token(),
        baseline: initial && (!now || initial.documentId === now.documentId) ? initial : null,
        interrupted,
        mixedEdits: first !== null && last !== null && first !== last,
      }
      await scan('auto')
    }
    return {
      id,
      beginEdit,
      finish(interrupted = false) {
        return (finishing ??= end(interrupted))
      },
    }
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      subscribers.add(listener)
      return () => {
        subscribers.delete(listener)
      }
    },
    reset,
    invalidate,
    checkRevision,
    scan,
    beginRun,
  }
}
