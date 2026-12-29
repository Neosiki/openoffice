/**
 * Comments pane (right side) — current page's comment list + create/delete,
 * plus a read-only all-pages view. The source of truth lives in the main
 * process (the pptx comments part); this only displays and sends back intents.
 * The lists are owned by App (refreshed after page switch/add/delete), keeping
 * the ribbon badge in sync.
 */
import React, { useEffect, useRef, useState } from 'react'
import { memoReplyText } from '@genoffice/ui'
import type { PaneComment } from '../../shared/ipc'
import { groupSlideCommentThreads, parseSlideCommentReply } from '../ai/comment-reply-tool'
import { groupCommentsBySlide, type CommentsMode, type CommentSlideGroup } from '../comments-view'
import { useI18n } from '../i18n/locale'
import { IconComment, IconSidebarCollapse } from './icons'

interface Props {
  slideIndex: number
  comments: PaneComment[]
  /** Every page's comments in deck order (empty pages included; hidden slides too) */
  allComments: PaneComment[][]
  mode: CommentsMode
  onModeChange: (mode: CommentsMode) => void
  /** Focus the input when it changes (the "new comment" entry increments it per click) */
  focusNonce?: number
  onAdd: (text: string, parent?: PaneComment) => void
  onDelete: (c: PaneComment) => void
  onResolve: (c: PaneComment, resolved: boolean) => void
  /** Selects the object a comment is about */
  onShowTarget: (sourceId: string) => void
  /** Jump to a page from the all-pages list (the caller returns to page mode) */
  onGoToSlide: (slideIndex: number) => void
  onCollapse: () => void
}

const keyOf = (c: PaneComment): string => `${c.authorId}-${c.idx}`
/** An older reply without the marker it starts with */
const bodyOf = (c: PaneComment): string => parseSlideCommentReply(c.text)?.body || c.text

/** dt (ISO) → local short time; returned as-is on parse failure. */
function fmtDt(dt: string, locale: string): string {
  const d = new Date(dt)
  if (Number.isNaN(d.getTime())) return dt
  return d.toLocaleString(locale, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function CommentsPane({
  slideIndex,
  comments,
  allComments,
  mode,
  onModeChange,
  focusNonce,
  onAdd,
  onDelete,
  onResolve,
  onShowTarget,
  onGoToSlide,
  onCollapse,
}: Props) {
  const { lang, t, dateLocale } = useI18n()
  const [draft, setDraft] = useState('')
  const [replyingTo, setReplyingTo] = useState<string | null>(null)
  const [replyDraft, setReplyDraft] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const allMode = mode === 'all'
  const groups: CommentSlideGroup[] = allMode ? groupCommentsBySlide(allComments) : []
  const pageThreads = allMode ? [] : groupSlideCommentThreads(comments)

  useEffect(() => {
    if (focusNonce) inputRef.current?.focus()
  }, [focusNonce])

  const submit = () => {
    const text = draft.trim()
    if (!text) return
    onAdd(text)
    setDraft('')
  }

  const renderCard = (c: PaneComment, page: number, readOnly: boolean) => (
    <div
      key={`${page}-${keyOf(c)}`}
      className={`comment-card${readOnly ? ' comment-card-link' : ''}${
        c.resolved ? ' is-resolved' : ''
      }`}
      role={readOnly ? 'button' : undefined}
      tabIndex={readOnly ? 0 : undefined}
      onClick={readOnly ? () => onGoToSlide(page) : undefined}
      onKeyDown={
        readOnly
          ? (e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              onGoToSlide(page)
            }
          : undefined
      }
    >
      <div className="comment-head">
        <span className="comment-avatar">{(c.initials || c.author).slice(0, 2)}</span>
        <span className="comment-meta">
          <span className="comment-author">{c.author}</span>
          {c.dt && <span className="comment-time">{fmtDt(c.dt, dateLocale)}</span>}
        </span>
        {c.resolved && <span className="comment-state">{t('paneCommentsResolved')}</span>}
        {!readOnly && (
          <button
            className="comment-del"
            data-tip={t('paneCommentsDelete')}
            aria-label={t('paneCommentsDelete')}
            onClick={() => onDelete(c)}
          >
            ✕
          </button>
        )}
      </div>
      {!readOnly && c.sourceId ? (
        <button
          type="button"
          className="comment-text comment-target"
          onClick={() => onShowTarget(c.sourceId!)}
        >
          {c.text}
        </button>
      ) : (
        <div className="comment-text">{bodyOf(c)}</div>
      )}
    </div>
  )

  return (
    <aside className="comments-pane">
      <div className="ai-panel-header">
        <span className="ai-panel-title">{t('paneCommentsTitle', { n: slideIndex + 1 })}</span>
        <div className="ai-panel-header-actions">
          <button
            className="ai-header-btn"
            onClick={onCollapse}
            data-tip={t('paneCommentsCollapse')}
            aria-label={t('paneCommentsCollapse')}
          >
            <IconSidebarCollapse size={15} />
          </button>
        </div>
      </div>

      <div className="comments-scope" role="group">
        <button
          className={`comments-scope-btn${allMode ? '' : ' active'}`}
          aria-pressed={!allMode}
          onClick={() => onModeChange('page')}
        >
          {t('paneCommentsScopePage')}
        </button>
        <button
          className={`comments-scope-btn${allMode ? ' active' : ''}`}
          aria-pressed={allMode}
          onClick={() => onModeChange('all')}
        >
          {t('paneCommentsScopeAll')}
        </button>
      </div>

      {allMode ? (
        <div className="comments-list comments-all-list">
          {groups.length === 0 && (
            <div className="comments-empty">
              <IconComment size={22} />
              <p>{t('paneCommentsAllEmpty')}</p>
              <p className="comments-empty-sub">{t('paneCommentsAllEmptySub')}</p>
            </div>
          )}
          {groups.map((group) => (
            <section key={group.slideIndex} className="comment-group">
              <button className="comment-group-head" onClick={() => onGoToSlide(group.slideIndex)}>
                <span className="comment-group-title">
                  {t('paneCommentsPageHeading', { n: group.slideIndex + 1 })}
                </span>
                <span className="comment-group-count">
                  {t('paneCommentsPageCount', { n: group.comments.length })}
                </span>
              </button>
              {group.comments.map((c) => renderCard(c, group.slideIndex, true))}
            </section>
          ))}
        </div>
      ) : (
        <>
          <div className="comments-list">
            {comments.length === 0 && (
              <div className="comments-empty">
                <IconComment size={22} />
                <p>{t('paneCommentsEmpty')}</p>
                <p className="comments-empty-sub">{t('paneCommentsEmptySub')}</p>
              </div>
            )}
            {pageThreads.map((thread) => (
              <div key={`${slideIndex}-${keyOf(thread.root)}`} className="comment-thread">
                {renderCard(thread.root, slideIndex, false)}
                {thread.replies.length > 0 && (
                  <div className="comment-replies">
                    {thread.replies.map((r) => (
                      <div
                        key={`${slideIndex}-${keyOf(r.comment)}`}
                        className="comment-card comment-reply-card"
                      >
                        <div className="comment-head">
                          <span className="comment-avatar">
                            {(r.comment.initials || r.comment.author).slice(0, 2)}
                          </span>
                          <span className="comment-meta">
                            <span className="comment-author">{r.comment.author}</span>
                            {r.comment.dt && (
                              <span className="comment-time">
                                {fmtDt(r.comment.dt, dateLocale)}
                              </span>
                            )}
                          </span>
                          <button
                            className="comment-del"
                            data-tip={t('paneCommentsDelete')}
                            aria-label={t('paneCommentsDelete')}
                            onClick={() => onDelete(r.comment)}
                          >
                            ✕
                          </button>
                        </div>
                        <div className="comment-text">{r.body}</div>
                      </div>
                    ))}
                  </div>
                )}
                {replyingTo === keyOf(thread.root) ? (
                  <div className="comment-reply-form">
                    <textarea
                      className="comment-reply-input"
                      rows={2}
                      value={replyDraft}
                      placeholder={memoReplyText(lang, 'replyPlaceholder')}
                      onChange={(e) => setReplyDraft(e.target.value)}
                    />
                    <div className="comment-reply-actions">
                      <button
                        type="button"
                        className="comment-reply-btn"
                        onClick={() => {
                          setReplyingTo(null)
                          setReplyDraft('')
                        }}
                      >
                        {memoReplyText(lang, 'cancelReply')}
                      </button>
                      <button
                        type="button"
                        className="comment-reply-btn primary"
                        disabled={!replyDraft.trim()}
                        onClick={() => {
                          const text = replyDraft.trim()
                          if (!text) return
                          onAdd(text, thread.root)
                          setReplyingTo(null)
                          setReplyDraft('')
                        }}
                      >
                        {memoReplyText(lang, 'sendReply')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="comment-thread-actions">
                    <button
                      type="button"
                      className="comment-reply-trigger"
                      onClick={() => {
                        setReplyingTo(keyOf(thread.root))
                        setReplyDraft('')
                      }}
                    >
                      {memoReplyText(lang, 'reply')}
                    </button>
                    {thread.root.modern && (
                      <button
                        type="button"
                        className="comment-reply-trigger"
                        onClick={() => onResolve(thread.root, !thread.root.resolved)}
                      >
                        {thread.root.resolved ? t('paneCommentsReopen') : t('paneCommentsResolve')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="comment-new">
            <textarea
              ref={inputRef}
              rows={3}
              value={draft}
              placeholder={t('paneCommentsPlaceholder')}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault()
                  submit()
                }
              }}
            />
            <button className="btn-primary" disabled={!draft.trim()} onClick={submit}>
              {t('paneCommentsPost')}
            </button>
          </div>
        </>
      )}
    </aside>
  )
}
