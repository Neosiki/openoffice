// One thing sounds at a time in the PDF editor: listening to a recording, reading aloud, or the
// microphone. Whoever begins takes the turn, and the one before is closed.

let holder: { readonly stop: () => void } | null = null

/** Ends whatever sounds now. */
export function endSoundTurn(): void {
  const { stop } = holder ?? {}
  holder = null
  stop?.()
}

/** `stop` is called when something else begins. Returns the call that gives the turn back. */
export function takeSoundTurn(stop: () => void): () => void {
  endSoundTurn()
  const own = { stop }
  holder = own
  return () => {
    if (holder === own) holder = null
  }
}
