/**
 * How large a slide is seen: under 1 in thumbnails, small previews and a canvas zoomed out. Only
 * what has to be made smaller by itself asks for it (the dots of a pattern fill, patternSheet).
 */
import React, { createContext, use, type ComponentProps } from 'react'
import { Layer } from 'react-konva'

const ShownScale = createContext(1)

/** The scale, for what goes by it: nothing else is drawn anew when it changes. */
export const useShownScale = (wanted: boolean): number => (wanted ? use(ShownScale) : 1)

/**
 * The canvas is made smaller as a picture when it is zoomed out. In steps, so that a slide is
 * not drawn again for every percent; at 1 dot to a pixel of the screen nothing has to be done.
 */
export const zoomedScale = (zoom: number): number =>
  Math.min(1, Math.ceil(zoom * (window.devicePixelRatio || 1) * 10) / 10)

/** A layer whose content is seen at `shown` of its size */
export function ShownLayer({ shown, ...layer }: { shown: number } & ComponentProps<typeof Layer>) {
  return (
    <ShownScale.Provider value={shown}>
      <Layer {...layer} />
    </ShownScale.Provider>
  )
}

/** The layer of a stage that shows a slide smaller or larger than it is */
export function SlideLayer({ scale, children }: { scale: number; children: React.ReactNode }) {
  return (
    <ShownLayer shown={scale} scaleX={scale} scaleY={scale} listening={false}>
      {children}
    </ShownLayer>
  )
}
