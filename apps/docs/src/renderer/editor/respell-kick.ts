import type { EditorView } from '@tiptap/pm/view'
import { getActiveSubEditor, setActiveSubEditor } from './active-editor'

export interface RespellKickOptions {
  /** has the main process type one trusted space (docs:respell-kick) */
  send: () => Promise<void>
  /** the document's scroll container, pinned for the round trip */
  scroller?: HTMLElement | null
  log?: (line: string) => void
}

interface Internals {
  domObserver: DomObserver
  docView: { markDirty(from: number, to: number): void }
}

interface DomObserver {
  stop(): void
  start(): void
  flush(): void
  connectSelection(): void
  setCurSelection(): void
}

const noop = () => {}

/** Put `before` back into a text node by touching only what differs: a whole
 *  `data` reassignment would wipe the spell markers of the node's other words. */
function restoreText(node: CharacterData, before: string): void {
  const now = node.data
  let start = 0
  while (start < now.length && start < before.length && now[start] === before[start]) start++
  let end = 0
  const room = Math.min(now.length, before.length) - start
  while (end < room && now[now.length - 1 - end] === before[before.length - 1 - end]) end++
  if (now === before) return
  node.replaceData(start, now.length - start - end, before.slice(start, before.length - end))
}

/** Watches one native edit of `root` and can take exactly that edit back. */
function recordEdit(root: Node) {
  let edits: MutationRecord[] = []
  // Any listener that runs before ours (React's are on the root) gets the records
  // delivered here, and takeRecords() then finds none
  const watcher = new MutationObserver((records) => void edits.push(...records))
  let texts: Array<{ node: CharacterData; before: string; after: string }> = []
  return {
    begin: () =>
      watcher.observe(root, {
        childList: true,
        characterData: true,
        characterDataOldValue: true,
        subtree: true,
      }),
    end() {
      edits.push(...watcher.takeRecords())
      watcher.disconnect()
      const first = new Map<CharacterData, string>()
      for (const { type, target, oldValue } of edits) {
        const node = target as CharacterData
        if (type === 'characterData' && !first.has(node)) first.set(node, oldValue ?? '')
      }
      texts = [...first].map(([node, before]) => ({ node, before, after: node.data }))
    },
    /** false: nothing was recorded, or a text has changed since */
    undo(): boolean {
      let whole = edits.length > 0
      for (const { type, target, addedNodes, removedNodes, nextSibling } of edits.reverse()) {
        if (type !== 'childList') continue
        for (const node of addedNodes) if (node.parentNode === target) target.removeChild(node)
        const next = nextSibling?.parentNode === target ? nextSibling : null
        for (const node of removedNodes) if (!node.isConnected) target.insertBefore(node, next)
      }
      for (const { node, before, after } of texts) {
        if (node.data === after) restoreText(node, before)
        else if (node.data !== before) whole = false
      }
      edits = []
      texts = []
      return whole
    },
  }
}

/**
 * Types one trusted space at the caret and takes it out again, so Blink spells
 * the existing text anew. ProseMirror never sees it: its DOM observer stays off
 * while the space is in the DOM. Whatever the user or a transaction does
 * meanwhile goes first — the space is taken out before it takes effect.
 * Resolves to false when that cut the kick short, so the caller can try again.
 */
export async function runRespellKick(
  view: EditorView,
  { send, scroller, log = noop }: RespellKickOptions,
): Promise<boolean> {
  const dom = view.dom
  const internals = view as unknown as Internals
  const observer = internals.domObserver
  log('kick start')
  const sub = getActiveSubEditor()
  const prev = document.activeElement as HTMLElement | null
  // the caret can sit pages away from the viewport (last edit position);
  // focusing and typing there scrolls it into view and the toggle
  // "jumps to another page". Pin the scroller for the whole round trip: the
  // reset runs inside the scroll event, before paint, so no jump ever shows.
  const pinTop = scroller?.scrollTop ?? 0
  const pinLeft = scroller?.scrollLeft ?? 0
  let pinned = true
  const pinScroll = () => {
    if (!scroller || !pinned) return
    if (scroller.scrollTop !== pinTop) scroller.scrollTop = pinTop
    if (scroller.scrollLeft !== pinLeft) scroller.scrollLeft = pinLeft
  }
  const unpin = () => {
    pinned = false
  }
  scroller?.addEventListener('scroll', pinScroll, true)
  scroller?.addEventListener('wheel', unpin, { capture: true, passive: true })

  observer.flush() // edits made so far are read before the observer goes off
  view.focus() // puts the DOM caret where the state says it is
  const sel = window.getSelection()
  // typing over a range would replace it — kick from a caret instead; the
  // real selection comes back from PM state after
  if (sel && !sel.isCollapsed) sel.collapseToEnd()
  // ProseMirror puts its selection back 20ms after a focus unless it knows this
  // caret: a later space would replace the selected word
  observer.setCurSelection()

  const edit = recordEdit(dom)
  const startedAt = performance.now()
  let sentBy = Infinity
  let held = true
  let cut = false
  let kickDown = false
  let sawKick = false
  let landed = false
  let signalCut = noop
  const whenCut = new Promise<void>((r) => (signalCut = r))

  // Off for good until release(): ProseMirror itself turns the observer back on
  // after a click, a focus change or an update, and would read the space as typed
  observer.stop()
  const hold = { stop: noop, start: noop, flush: noop, connectSelection: noop }
  Object.assign(observer, hold)
  const updateState = view.updateState
  view.updateState = function (state) {
    const same = state.doc === view.state.doc && state.selection.eq(view.state.selection)
    if (same) return updateState.call(view, state)
    release()
    updateState.call(view, state)
    interrupt()
  }

  /** the space goes, the observer and the keys come back */
  const release = () => {
    if (!held) return
    held = false
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('keypress', onKey, true)
    for (const type of INTERRUPTS) document.removeEventListener(type, onUser, true)
    dom.removeEventListener('input', onInput, true)
    for (const name of Object.keys(hold)) delete (observer as Partial<DomObserver>)[name as 'stop']
    delete (view as Partial<EditorView>).updateState
    if (!landed) edit.end()
    const undone = edit.undo()
    if (!view.isDestroyed) {
      // Not sure the space is gone: draw what differs anew from the document. That may
      // cost squiggles, but what stays on screen would be typed in by the next key
      if (sawKick && !undone) {
        internals.docView.markDirty(0, view.state.doc.content.size)
        view.updateState(view.state)
      }
      observer.start()
    }
    if (!sawKick) swallowLateKick()
  }

  /** the selection and the keyboard go back where they were; not when the focus has moved on */
  const resync = () => {
    if (dom.isConnected && !view.isDestroyed && document.activeElement === dom) {
      view.focus() // resync the DOM selection from PM state
      // ribbon toggle during textbox editing: keep the routing and hand the
      // keyboard back where it was — typing must not replace the box
      if (sub) {
        setActiveSubEditor(sub)
        if (prev === sub.view.dom)
          sub.view.focus() // its caret too, before the next key
        else if (prev && prev !== dom) prev.focus({ preventScroll: true })
      }
      // unpin after the focus resync so its selection scroll is caught too
      pinScroll()
    }
    scroller?.removeEventListener('scroll', pinScroll, true)
    scroller?.removeEventListener('wheel', unpin, true)
  }

  const interrupt = () => {
    if (cut) return
    cut = true
    release()
    resync()
    signalCut()
  }

  const onKey = (e: KeyboardEvent) => {
    // the kick is one space: its keydown, then the keypress that types it.
    // PM's keymap and the other key handlers must not see them
    const ours = e.key === ' ' && e.timeStamp >= startedAt - 1
    if (ours && e.type === 'keydown' && !kickDown) {
      kickDown = true
      return e.stopPropagation()
    }
    if (ours && e.type === 'keypress' && kickDown && !sawKick) {
      sawKick = true
      edit.begin()
      return e.stopPropagation()
    }
    interrupt()
    // the key was aimed at the main editor; with the focus back in the textbox
    // its keymap gets a copy, and the browser types the rest there by itself
    if (!sub || e.target !== dom || document.activeElement === dom) return
    e.stopImmediatePropagation()
    const copy = new KeyboardEvent(e.type, {
      ...{ key: e.key, code: e.code, keyCode: e.keyCode, repeat: e.repeat },
      ...{ ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey },
      ...{ bubbles: true, cancelable: true },
    })
    if (document.activeElement?.dispatchEvent(copy) === false) e.preventDefault()
  }
  const onInput = () => {
    if (!sawKick || landed) return
    landed = true
    edit.end()
    // the caret moved with the space: ProseMirror's 20ms timer must know this one too,
    // or it selects the word again and Blink drops the check it has pending
    observer.setCurSelection()
  }
  const onUser = (e: Event) => {
    if (e.type === 'beforeinput' && sawKick && !landed) return // the kick's own
    interrupt()
  }

  /** a kick still on its way must not type into whatever has the keyboard by
   *  then; the time it was sent tells it from the user's own space */
  const swallowLateKick = () => {
    let eaten = kickDown
    const guard = (e: KeyboardEvent) => {
      const down = e.type === 'keydown'
      if (down && eaten) {
        document.removeEventListener('keydown', guard, true)
        document.removeEventListener('keypress', guard, true)
        return
      }
      if (e.key !== ' ' || e.timeStamp < startedAt - 1 || e.timeStamp > sentBy) return
      if (down) eaten = true
      if (!eaten) return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    document.addEventListener('keydown', guard, true)
    document.addEventListener('keypress', guard, true)
  }

  const INTERRUPTS = ['pointerdown', 'compositionstart', 'beforeinput', 'focusout']
  document.addEventListener('keydown', onKey, true)
  document.addEventListener('keypress', onKey, true)
  for (const type of INTERRUPTS) document.addEventListener(type, onUser, true)
  dom.addEventListener('input', onInput, true)

  const pause = (ms: number) => Promise.race([whenCut, new Promise((r) => setTimeout(r, ms))])
  try {
    const sent = send().catch(noop)
    void sent.then(() => (sentBy = performance.now()))
    await Promise.race([whenCut, sent])
    // the IPC can resolve before the input pipeline delivers the keystroke —
    // wait for it (or give up quietly: a kick that never landed left nothing
    // to take out)
    const deadline = Date.now() + 800
    while (held && !sawKick && Date.now() < deadline) await pause(30)
    // Blink respells from an idle task and drops the answer if the text
    // changed meanwhile: take the space out behind the task and the checker's reply
    if (held && sawKick) {
      const idle = new Promise<void>((r) => {
        if (typeof requestIdleCallback === 'function')
          requestIdleCallback(() => r(), { timeout: 400 })
        else setTimeout(r, 250)
      })
      await Promise.race([whenCut, idle])
      if (held) await pause(/win/i.test(navigator.platform) ? 900 : 150)
    }
  } finally {
    // a throw anywhere above must not leave the DOM observer stopped or the key
    // listeners in place: either outlives the toggle and reads as "spellcheck
    // died for good, even new typing"
    release()
    if (!cut) resync()
    log(`kick done landed=${sawKick} cut=${cut}`)
  }
  return !cut
}
