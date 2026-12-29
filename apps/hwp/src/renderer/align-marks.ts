import { locateAlignMarks, type AlignMark } from '@genoffice/project-store/align-marks'
import type { AgentMarkedText, AgentParagraphText } from '../../studio-plugin/agent-plugin.mjs'

/** The plugin's two calls for it, answered at once or later */
export interface AlignMarksPort {
  paragraphTexts(): AgentParagraphText[] | Promise<AgentParagraphText[]>
  markTexts(places: AgentMarkedText[]): unknown
}

/** The engine counts characters, and a string holds some of them as two units */
const characters = (text: string): number => [...text].length

/**
 * Marks the places an alignment changed (`useAlignMarks` of @genoffice/ui) on the pages of
 * the editor behind `port`, each call instead of the one before it. The texts are looked
 * through here: the plugin is part of the studio's build and imports nothing of the app's.
 */
export function alignMarksOn(port: AlignMarksPort): (marks: readonly AlignMark[]) => Promise<void> {
  let latest = 0
  return async (marks) => {
    const mine = ++latest
    const paragraphs = marks.length > 0 ? await port.paragraphTexts() : []
    if (mine !== latest) return
    const places = locateAlignMarks(
      paragraphs.map(({ text }) => text),
      marks,
    ).map(({ index, start, end }) => {
      const { text, ...at } = paragraphs[index]!
      return {
        ...at,
        offset: characters(text.slice(0, start)),
        length: characters(text.slice(start, end)),
        paragraph: text,
      }
    })
    await port.markTexts(places)
  }
}
