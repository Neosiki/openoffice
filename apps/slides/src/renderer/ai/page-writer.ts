/**
 * One page of generate_deck or regenerate_slide: the page writer's model
 * call and the page build, with one repair round that feeds the exact
 * reason of a refusal back to the model. Infographic elements are taken out
 * of the spec, checked and laid out before the page is built (they are
 * inserted after it lands); a refusal of them is that repair round's
 * reason. A page whose second answer is refused for its infographics comes
 * back marked `infographicFailure`, which the deck loop does not retry.
 */
import {
  detachInfographics,
  type DetachedInfographic,
  type PreparedInfographic,
} from './infographic-writes'

export interface PageWriterResult {
  ok: boolean
  marker?: string
  error?: string
  imageFailures?: string[]
  stopKind?: string
  /** the page's infographics, ready to insert once it has landed */
  infographics?: PreparedInfographic[]
  /** the last answer was refused for its infographics: do not ask again */
  infographicFailure?: true
}

export interface PageWriterDeps {
  /** the page request; the repair round appends the refusal to it */
  userMsg: string
  callModel(msg: string): Promise<{ ok: boolean; text?: string; error?: string; stopKind?: string }>
  build(
    specJson: string,
  ): Promise<
    { ok: boolean; marker?: string; error?: string; imageFailures?: string[] } | null | undefined
  >
  /** checks and lays out the page's infographics; absent: infographics are off */
  prepare?(
    items: DetachedInfographic[],
    spec: unknown,
  ): Promise<{ ok: true; items: PreparedInfographic[] } | { ok: false; reason: string }>
  signal?: AbortSignal
  emptyOutput: string
  unknownError: string
}

/** Up to two model answers for one page; see the file comment. */
export async function writeSlidePage(deps: PageWriterDeps): Promise<PageWriterResult> {
  let lastErr = ''
  let infographicFailure = false
  for (let attempt = 0; attempt < 2; attempt++) {
    if (deps.signal?.aborted) break
    const msg =
      attempt === 0
        ? deps.userMsg
        : `${deps.userMsg}\n\nYour previous output was rejected: ${lastErr}. Output the corrected JSON object only.`
    const r = await deps.callModel(msg)
    infographicFailure = false
    if (!r.ok || !r.text) {
      lastErr = r.error ?? deps.emptyOutput
      if (r.stopKind) return { ok: false, error: lastErr, stopKind: r.stopKind }
      continue
    }
    let specJson = r.text
    let infographics: PreparedInfographic[] = []
    if (deps.prepare) {
      const detached = detachInfographics(r.text)
      if (!detached.ok) {
        lastErr = detached.error
        infographicFailure = true
        continue
      }
      specJson = detached.specJson
      if (detached.items.length > 0) {
        const prepared = await deps.prepare(detached.items, detached.spec)
        if (!prepared.ok) {
          lastErr = prepared.reason
          infographicFailure = true
          continue
        }
        infographics = prepared.items
      }
    }
    try {
      const res = await deps.build(specJson)
      if (res?.ok && res.marker)
        return { ...res, ...(infographics.length > 0 ? { infographics } : {}) }
      lastErr = res?.error ?? deps.unknownError
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e)
    }
  }
  return {
    ok: false,
    error: lastErr || deps.unknownError,
    ...(infographicFailure ? { infographicFailure: true as const } : {}),
  }
}
