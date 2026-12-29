/** The faces a run names, one for each kind of script, in CT_TextCharacterProperties order. */
export const FONT_SLOT_TAGS = { latinFont: 'a:latin', eaFont: 'a:ea', csFont: 'a:cs' } as const
export type FontSlot = keyof typeof FONT_SLOT_TAGS
export const FONT_SLOTS = Object.keys(FONT_SLOT_TAGS) as FontSlot[]
