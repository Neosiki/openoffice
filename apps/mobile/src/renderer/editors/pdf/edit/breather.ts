/** What a stretch of work may take before the screen has its turn. */
const STRETCH_MS = 8

export type Breathe = () => Promise<void> | void

/** Gives the screen its turn when it is due. A timer would wait 4 ms each time. */
export function breather(): { readonly breathe: Breathe; readonly done: () => void } {
  const { port1, port2 } = new MessageChannel()
  let since = performance.now()
  let turn: Promise<void> | null = null
  let begin = () => {}
  port1.onmessage = () => {
    since = performance.now()
    turn = null
    begin()
  }
  return {
    breathe() {
      if (turn || performance.now() - since < STRETCH_MS) return turn ?? undefined
      turn = new Promise((resolve) => (begin = resolve))
      port2.postMessage(null)
      return turn
    },
    done: () => port1.close(),
  }
}
