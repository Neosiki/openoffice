import type { Lang } from '@genoffice/i18n'
import type { AppendProjectChatArgs, ProjectChatRef, ProjectEditor } from '@genoffice/project-store'
import {
  WORK_NOTE_TOOL,
  type WorkFormat,
  type WorkNote,
  type WorkStop,
} from '@genoffice/project-store/work-api'
import type { ChatSender, ProjectChatStore } from '../chat-store'
import { workNoteText } from './note-text'

/** What the work writes into the project's chats. None of it calls a model */

/**
 * An answer reaches its chat a moment after its run is over (the panel sends both at once). A
 * line that waited for it does not wait longer than this (tunable)
 */
export const ANSWER_LATE_MS = 1_500

export interface ConversationDeps {
  chats: Pick<ProjectChatStore, 'appendIfThere' | 'addTaskChat' | 'isThere' | 'onAppended'>
  /** An AI is answering in a window that shows the chat */
  isAnswering(ref: ProjectChatRef): boolean
  /** The list of a project's chats changed */
  listChanged(ref: ProjectChatRef): void
  language(): Lang
  log(message: string, error?: unknown): void
}

type Message = Pick<AppendProjectChatArgs, 'role' | 'text' | 'tools'>

const EDITOR_OF: Record<WorkFormat, ProjectEditor> = {
  docx: 'docs',
  xlsx: 'sheets',
  pptx: 'slides',
  md: 'markdown',
  hwp: 'hwp',
  hwpx: 'hwp',
}

/** The app itself: no window of its own, so every one that shows the chat hears of it */
const APP: ChatSender = { editor: 'home', docPath: null }

/**
 * What a provider or a program said of its failure may hold anything, such as a path of this
 * PC, and the folder of the project may be on other PCs too
 */
function withoutDetail(stop: WorkStop): WorkStop {
  return stop.why === 'failed' ? { why: 'failed', reason: stop.reason } : stop
}

const keyOf = ({ projectId, chatId }: ProjectChatRef) => `${projectId}/${chatId}`

export class WorkConversation {
  /** Messages that wait until the answer that is being given is in the chat */
  private readonly held = new Map<string, { ref: ProjectChatRef; messages: Message[] }>()
  private readonly stopHearing: () => void
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly deps: ConversationDeps) {
    this.stopHearing = deps.chats.onAppended(({ projectId, chatId, message }, sender) => {
      if (sender !== APP && message.role === 'assistant') void this.release({ projectId, chatId })
    })
  }

  isThere(ref: ProjectChatRef): Promise<boolean> {
    return this.deps.chats.isThere(ref)
  }

  /** A line of the app. A chat the person deleted gets none */
  note(ref: ProjectChatRef, note: WorkNote): Promise<void> {
    return this.add(ref, this.lineOf(note))
  }

  /** The AI's own words, as an ordinary answer */
  answer(ref: ProjectChatRef, text: string): Promise<void> {
    return this.add(ref, { role: 'assistant', text })
  }

  /** A run in some window is over: what waited for its answer waits only a moment longer */
  runEnded(): void {
    if (this.held.size === 0 || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      for (const { ref } of [...this.held.values()]) {
        if (!this.deps.isAnswering(ref)) void this.release(ref)
      }
    }, ANSWER_LATE_MS)
    this.timer.unref?.()
  }

  /** The conversation of a document that is done: what the person asked for, then the AI's words */
  async ofDocument(
    { projectId, note }: { projectId: string; note: WorkNote & { path: string } },
    {
      format,
      docPath,
      asked,
      said,
    }: {
      format: WorkFormat
      docPath: string
      asked: string
      said: string
    },
  ): Promise<ProjectChatRef> {
    const title = note.path.split('/').at(-1) ?? note.path
    // an editor shows no line of the app: without words the message would stand there unanswered
    const report = said || workNoteText(this.deps.language(), note)
    const messages: Message[] = [
      ...(asked ? [{ role: 'user' as const, text: asked }] : []),
      { role: 'assistant', text: report },
    ]
    const sender: ChatSender = { editor: EDITOR_OF[format], docPath }
    const { chatId } = await this.deps.chats.addTaskChat(projectId, title, messages, sender)
    const ref = { projectId, chatId }
    this.deps.listChanged(ref)
    return ref
  }

  close(): void {
    this.stopHearing()
    if (this.timer) clearTimeout(this.timer)
  }

  private lineOf(note: WorkNote): Message {
    const summary = workNoteText(this.deps.language(), note)
    const kept = note.note === 'stopped' ? { ...note, stop: withoutDetail(note.stop) } : note
    return {
      role: 'assistant',
      text: '',
      tools: [{ name: WORK_NOTE_TOOL, summary, output: JSON.stringify(kept) }],
    }
  }

  private async add(ref: ProjectChatRef, message: Message): Promise<void> {
    // work that was asked for in no conversation
    if (!ref.chatId) return
    const key = keyOf(ref)
    const held = this.held.get(key)
    if (held) return void held.messages.push(message)
    if (this.deps.isAnswering(ref)) return void this.held.set(key, { ref, messages: [message] })
    await this.write(ref, message)
  }

  private async release(ref: ProjectChatRef): Promise<void> {
    const held = this.held.get(keyOf(ref))
    if (!held) return
    this.held.delete(keyOf(ref))
    for (const message of held.messages) await this.write(ref, message)
  }

  private async write(ref: ProjectChatRef, message: Message): Promise<void> {
    try {
      await this.deps.chats.appendIfThere({ ...ref, ...message }, APP)
    } catch (error) {
      this.deps.log('[work] a line could not be written into a chat', error)
    }
  }
}
