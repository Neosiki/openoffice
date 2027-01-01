import { useRef, useState, type KeyboardEvent, type ReactElement } from 'react'
import { FileBadge } from '../Home'
import { useProjectTabText } from '../i18n/project-tab'
import { useI18n } from '../locale'
import { folderOf } from './document-path'
import { editedText } from './DocumentRowContent'

interface PickedFile {
  path: string
  name: string
  ext: string
  editedAt: string
}

export interface PickListProps {
  label: string
  files: readonly PickedFile[]
  ticked: ReadonlySet<string>
  onTick: (path: string) => void
  /** no more than these can be ticked */
  isFull?: boolean
}

/** Files of the project with a tick each: one stop of the Tab key, and the arrows go through it */
export function PickList(props: PickListProps): ReactElement {
  const { label, files, ticked, onTick, isFull = false } = props
  const tx = useProjectTabText('documents')
  const { lang } = useI18n()
  const list = useRef<HTMLUListElement>(null)
  const [focused, setFocused] = useState(0)
  const last = files.length - 1
  const current = Math.min(focused, last)

  const listKeys = (event: KeyboardEvent): void => {
    const steps: Record<string, number> = {
      ArrowDown: Math.min(current + 1, last),
      ArrowUp: Math.max(current - 1, 0),
      Home: 0,
      End: last,
    }
    const next = steps[event.key]
    if (next === undefined) return
    event.preventDefault()
    list.current?.querySelectorAll<HTMLElement>('input')[next]?.focus()
  }

  return (
    <div className="project-frame">
      <ul ref={list} className="project-rows" aria-label={label} onKeyDown={listKeys}>
        {files.map((file, index) => {
          const isTicked = ticked.has(file.path)
          const isOut = isFull && !isTicked
          return (
            <li key={file.path}>
              <label className={`project-pick${isOut ? ' is-out' : ''}`} title={file.path}>
                <input
                  type="checkbox"
                  checked={isTicked}
                  // not `disabled`, which would take it out of the arrows' way
                  aria-disabled={isOut || undefined}
                  tabIndex={index === current ? 0 : -1}
                  onFocus={() => setFocused(index)}
                  onChange={() => {
                    if (!isOut) onTick(file.path)
                  }}
                />
                <span className="project-row-icon">
                  <FileBadge ext={file.ext} size={28} />
                </span>
                <span className="project-row-name">
                  <span>{file.name}</span>
                  {folderOf(file.path) && (
                    <span className="project-faint"> {folderOf(file.path)}</span>
                  )}
                </span>
                <span className="project-row-state">{editedText(tx, file, lang)}</span>
              </label>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
