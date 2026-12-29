import type { DragEvent } from 'react'
import type { DocumentRole } from '@genoffice/project-store/bundle-api'

export interface DraggedDocument {
  path: string
  role: DocumentRole
}

export interface SectionDrop {
  /** a row of the other list is over the page and may be dropped on this section */
  waiting: boolean
  handlers: {
    onDragOver: (event: DragEvent) => void
    onDrop: (event: DragEvent) => void
  }
}

/** Takes rows of the other list: dropped here, a document gets this section's role */
export function sectionDrop(
  role: DocumentRole,
  dragged: DraggedDocument | null,
  setRole: ((path: string, role: DocumentRole) => void) | undefined,
): SectionDrop {
  const waiting = !!setRole && dragged !== null && dragged.role !== role
  return {
    waiting,
    handlers: {
      onDragOver: (event) => {
        if (!waiting) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      },
      onDrop: (event) => {
        if (!waiting) return
        event.preventDefault()
        setRole?.(dragged.path, role)
      },
    },
  }
}
