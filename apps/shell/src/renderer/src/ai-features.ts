import { aiVisible, useAppChoice, type AppChoiceSource } from '@genoffice/ui'

/**
 * Whether the shell shows its AI parts (editor choice spec 8.1): on home the
 * ask panel, the entry into the agent window, the first-connection notice, the
 * connection state on the settings entry and the AI reordering of search
 * results; in a project's tab the panel, the chats and the memory tidy-up. Read from the
 * shell preload's `window.aiOfficeEditorChoice`; a window without it shows
 * everything, as before the setting existed.
 */

/** the bridge the shell preload exposes; one object for the window's life */
function editorChoiceSource(): AppChoiceSource | undefined {
  return (window as { aiOfficeEditorChoice?: AppChoiceSource }).aiOfficeEditorChoice
}

/** AI features are on, kept current */
export function useAiFeaturesOn(): boolean {
  return aiVisible(useAppChoice(editorChoiceSource()))
}

export interface FirstConnectionNoticeInput {
  aiOn: boolean
  /** a subscription can be used and the notice was not acknowledged yet */
  noticeDue: boolean
  settingsVisited: boolean
  askMode: boolean
}

/**
 * Home shows the first-connection notice where a connection is made or first
 * used from it: in Settings or on the ask panel. Never while AI is off.
 */
export function firstConnectionNoticeShown(input: FirstConnectionNoticeInput): boolean {
  if (!input.aiOn || !input.noticeDue) return false
  return input.settingsVisited || input.askMode
}

/** the section of a project's settings that holds its AI chats */
export const PROJECT_CHATS_TAB = 'chats'

/** Sections about the AI: there is nothing in them while it is off */
const AI_TABS: ReadonlySet<string> = new Set([PROJECT_CHATS_TAB, 'work'])

/** The sections as shown: none about the AI while it is off */
export function projectTabsShown<T extends string>(tabs: readonly T[], aiOn: boolean): T[] {
  return aiOn ? [...tabs] : tabs.filter((tab) => !AI_TABS.has(tab))
}

/** The section shown for the one asked: the first one for one about the AI while it is off */
export function projectTabShown<T extends string>(tab: T, tabs: readonly T[], aiOn: boolean): T {
  const shown = projectTabsShown(tabs, aiOn)
  return shown.includes(tab) ? tab : (shown[0] ?? tab)
}
