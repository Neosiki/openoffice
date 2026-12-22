// Tells a press of one finger from one of several. The page layers of [Text box] each see only
// the fingers that land on them, so when one of two fingers lifts it looks like a tap: a
// two-finger undo would also open a box, or confirm the open one. The document sees them all.
export interface PressGuard {
  /** Whether the press now ending (or still down) had more than one finger or pen. */
  several(): boolean
  detach(): void
}

export function attachPressGuard(target: Document): PressGuard {
  const down = new Map<number, string>()
  let several = false
  const onDown = (e: Event) => {
    const { pointerId, pointerType, isPrimary } = e as PointerEvent
    // a primary pointer is the first of its kind: one still listed lost its release
    if (isPrimary) for (const [id, type] of [...down]) if (type === pointerType) down.delete(id)
    if (down.size === 0) several = false
    down.set(pointerId, pointerType)
    if (down.size > 1) several = true
  }
  // `several` outlives the last release: the layers ask about it when that release reaches them
  const onEnd = (e: Event) => void down.delete((e as PointerEvent).pointerId)
  const listen = { capture: true, passive: true } as const
  target.addEventListener('pointerdown', onDown, listen)
  target.addEventListener('pointerup', onEnd, listen)
  target.addEventListener('pointercancel', onEnd, listen)
  return {
    several: () => several,
    detach() {
      target.removeEventListener('pointerdown', onDown, listen)
      target.removeEventListener('pointerup', onEnd, listen)
      target.removeEventListener('pointercancel', onEnd, listen)
    },
  }
}
