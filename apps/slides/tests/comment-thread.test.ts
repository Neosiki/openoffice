import { describe, expect, it, vi } from 'vitest'
import type { SlideComment } from '../src/shared/ipc'
import { placeholderSource } from '../src/renderer/ai/redact'
import {
  executeReplyCommentTool,
  groupSlideCommentThreads,
  parseSlideCommentReply,
} from '../src/renderer/ai/comment-reply-tool'
import {
  formatSlidesMemoDelegation,
  slidesCommentsToReviewMemos,
} from '../src/renderer/ai/memo-attach'

const ROOT: SlideComment = {
  idx: 1,
  author: 'Kim',
  authorId: 1,
  initials: 'K',
  dt: '2026-04-10T09:00:00Z',
  text: 'Please tighten the Q2 headline.',
}

describe('Slides PowerPoint-compatible comment threads', () => {
  it('groups replies under what they answer, by author and number', () => {
    const other: SlideComment = { ...ROOT, authorId: 2, author: 'Lee', text: 'Other' }
    const reply = (idx: number, authorId: number): SlideComment => ({
      ...ROOT,
      idx,
      authorId: 3,
      text: `to ${authorId}`,
      parent: { authorId, idx: 1 },
    })
    const threads = groupSlideCommentThreads([ROOT, reply(2, 2), other, reply(3, 1)])
    expect(threads.map((t) => [t.root.author, t.replies.map((r) => r.body)])).toEqual([
      ['Kim', ['to 1']],
      ['Lee', ['to 2']],
    ])
  })

  it('still reads the replies older versions wrote as text', () => {
    const text = '↳ [#1 · Kim] Tightened the headline to one line.'
    expect(parseSlideCommentReply(text)).toEqual({
      parentIdx: 1,
      parentAuthor: 'Kim',
      body: 'Tightened the headline to one line.',
    })
    const threads = groupSlideCommentThreads([ROOT, { ...ROOT, idx: 2, author: 'AI', text }])
    expect(threads).toHaveLength(1)
    expect(threads[0]!.replies[0]!.body).toBe('Tightened the headline to one line.')
  })

  it('answers a comment in its thread, with nothing added to the words', async () => {
    const addComment = vi.fn().mockResolvedValue(undefined)
    const res = await executeReplyCommentTool(
      { slide: 1, commentIdx: 1, text: 'Updated Q2 metric.' },
      { getSlideComments: () => [ROOT], addComment },
    )
    expect(res.isError).toBeFalsy()
    expect(res.mutated).toBe(true)
    expect(addComment).toHaveBeenCalledExactlyOnceWith({
      slideIndex: 0,
      text: 'Updated Q2 metric.',
      parent: { authorId: 1, idx: 1 },
    })
  })

  it('gives the model the label of what is withheld, never the words', () => {
    const comment: SlideComment = {
      ...ROOT,
      text: 'Ask Hong about it',
      pieces: [{ text: 'Ask ' }, { text: 'Hong', redact: 'name' }, { text: ' about it' }],
    }
    const memos = slidesCommentsToReviewMemos([[comment]])
    const sent = memos[0]!.excerpt + formatSlidesMemoDelegation(memos, [[comment]])
    expect(sent).not.toContain('Hong')
    expect(sent).toContain(placeholderSource('name'))
  })

  it('lists only root review comments for batch AI attachment', () => {
    const reply: SlideComment = { ...ROOT, idx: 2, parent: { authorId: 1, idx: 1 }, text: 'Done' }
    const done: SlideComment = { ...ROOT, idx: 3, resolved: true }
    const memos = slidesCommentsToReviewMemos([[ROOT, reply, done]])
    expect(memos).toHaveLength(1)
    const prompt = formatSlidesMemoDelegation(memos, [[ROOT, reply]])
    expect(prompt).toContain('<attached-review-memos editor="slides">')
    expect(prompt).toContain('reply_comment')
  })
})
