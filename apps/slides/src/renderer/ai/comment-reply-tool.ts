/**
 * The threads of review comments. A reply names the comment it answers as PowerPoint has it do
 * (`parent`); versions up to 0.14.4 wrote a plain comment with a leading marker,
 * `↳ [#{parentIdx} · {parentAuthor}] `, which is still read as a reply.
 */
import type { AddCommentOp, PaneComment, SlideComment } from '../../shared/ipc'
import type { AgentToolDef, ToolExecution } from '@genoffice/agent-core'
import { placeholderSource } from './redact'

const REPLY_MARKER_RE = /^↳\s*\[#(\d+)(?:\s*·\s*([^\]]+))?\]\s*/

export interface ParsedSlideCommentReply {
  parentIdx: number
  parentAuthor?: string
  body: string
}

export interface SlideCommentThread {
  root: PaneComment
  replies: Array<{ comment: PaneComment; body: string; parentAuthor?: string }>
}

export function parseSlideCommentReply(text: string): ParsedSlideCommentReply | null {
  const match = REPLY_MARKER_RE.exec(text)
  if (!match) return null
  const parentIdx = Number(match[1])
  if (!Number.isInteger(parentIdx) || parentIdx < 0) return null
  const parentAuthor = match[2]?.trim() || undefined
  const body = text.slice(match[0].length).trim()
  return {
    parentIdx,
    ...(parentAuthor ? { parentAuthor } : {}),
    body,
  }
}

/** What of a comment may go to the model: a withheld piece goes as its label, as on the slide */
export const commentForModel = (comment: SlideComment): string =>
  comment.pieces?.map((p) => (p.redact ? placeholderSource(p.redact) : p.text)).join('') ??
  comment.text

/** What a comment answers, if it does */
export const isReply = (comment: SlideComment): boolean =>
  !!comment.parent || !!parseSlideCommentReply(comment.text)

export function groupSlideCommentThreads(comments: readonly PaneComment[]): SlideCommentThread[] {
  const roots: SlideCommentThread[] = []
  const byId = new Map<string, SlideCommentThread>()
  const byIdx = new Map<number, SlideCommentThread>()
  const start = (comment: PaneComment) => {
    const thread: SlideCommentThread = { root: comment, replies: [] }
    roots.push(thread)
    byId.set(`${comment.authorId}:${comment.idx}`, thread)
    byIdx.set(comment.idx, thread)
  }
  for (const comment of comments) if (!isReply(comment)) start(comment)
  for (const comment of comments) {
    if (!isReply(comment)) continue
    const { parent } = comment
    // the marker names the comment by its number alone
    const parsed = parent ? null : parseSlideCommentReply(comment.text)
    const thread = parent
      ? byId.get(`${parent.authorId}:${parent.idx}`)
      : byIdx.get(parsed!.parentIdx)
    if (thread)
      thread.replies.push({
        comment,
        body: parsed?.body || comment.text,
        ...(parsed?.parentAuthor ? { parentAuthor: parsed.parentAuthor } : {}),
      })
    else start(comment)
  }
  return roots
}

export const REPLY_COMMENT_TOOL: AgentToolDef = {
  name: 'reply_comment',
  description:
    'Add a PowerPoint-compatible reply under an existing slide comment without deleting or modifying the original comment.',
  inputSchema: {
    type: 'object',
    properties: {
      slide: { type: 'number', description: '1-based slide number' },
      commentIdx: { type: 'number', description: 'Original comment idx to reply to' },
      text: { type: 'string', description: 'Concise reply summarizing the applied change' },
    },
    required: ['slide', 'commentIdx', 'text'],
  },
}

export interface ReplyCommentDeps {
  getSlideComments(slideIndex: number): Promise<SlideComment[]> | SlideComment[]
  addComment(op: AddCommentOp): Promise<unknown>
}

export async function executeReplyCommentTool(
  args: Record<string, unknown>,
  deps: ReplyCommentDeps,
): Promise<ToolExecution> {
  const slideNum = Number(args.slide)
  const commentIdx = Number(args.commentIdx)
  const text = typeof args.text === 'string' ? args.text.trim() : ''

  if (!Number.isInteger(slideNum) || slideNum < 1) {
    return {
      output: JSON.stringify({ ok: false, error: 'slide must be a 1-based integer' }),
      isError: true,
      summary: 'reply_comment: invalid slide',
    }
  }
  if (!Number.isInteger(commentIdx) || commentIdx < 0) {
    return {
      output: JSON.stringify({ ok: false, error: 'commentIdx must be a non-negative integer' }),
      isError: true,
      summary: 'reply_comment: invalid commentIdx',
    }
  }
  if (!text) {
    return {
      output: JSON.stringify({ ok: false, error: 'text must be non-empty' }),
      isError: true,
      summary: 'reply_comment: empty reply text',
    }
  }

  const slideIndex = slideNum - 1
  const comments = await deps.getSlideComments(slideIndex)
  const parent = comments.find((c) => c.idx === commentIdx)
  if (!parent) {
    return {
      output: JSON.stringify({
        ok: false,
        error: `Comment #${commentIdx} not found on slide ${slideNum}`,
      }),
      isError: true,
      summary: `reply_comment: comment #${commentIdx} not found`,
    }
  }

  await deps.addComment({
    slideIndex,
    text,
    parent: { authorId: parent.authorId, idx: parent.idx },
  })

  return {
    output: JSON.stringify({ ok: true, slide: slideNum, parentIdx: parent.idx }),
    mutated: true,
    summary: `Replied to comment #${parent.idx} on slide ${slideNum}`,
  }
}
