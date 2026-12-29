/** The choices for pictures of pages, the same as the PC's (packages/pdf-ops, apps/shell pdf-to-images.ts) */

/** dots per inch */
export const PICTURE_DPIS = [150, 200, 300] as const
export const DEFAULT_PICTURE_DPI = 200

/** JPEG quality, 1 to 100, of the three the PC offers */
export const JPG_QUALITY = { high: 90, medium: 80, small: 65 } as const
