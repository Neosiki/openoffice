import { useEffect, useState } from 'react'
import type { ShapeRenderNode } from '@genoffice/pptx-render'

/**
 * How the shape or line picked to be drawn will look on that slide (null: on the master or layout
 * being edited); null until it is known, and with nothing picked.
 */
export function useNewObjectLook(
  kind: string | null,
  slideIndex: number | null,
): ShapeRenderNode | null {
  const [look, setLook] = useState<ShapeRenderNode | null>(null)
  useEffect(() => {
    if (!kind || kind === 'textbox') return
    let picked = true
    void window.slidesApi.newObjectLook(slideIndex, kind).then((node) => {
      if (picked) setLook(node)
    })
    return () => {
      picked = false
      setLook(null)
    }
  }, [kind, slideIndex])
  return look
}
