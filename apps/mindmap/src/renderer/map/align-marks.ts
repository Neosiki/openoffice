import type { ViewTopic } from '@genoffice/xmind-engine'
import { locateAlignMarks, type AlignMark } from '@genoffice/project-store/align-marks'
import type { DocumentSession } from '../document/session'

/**
 * The topics with a place an alignment changed (`useAlignMarks` of @genoffice/ui) in their
 * title, a label or their note, by the key of their sheet. They get the mark of the topics
 * an AI run changed (`ai-marks.ts`). Titles of summaries and boundaries carry none.
 */
export function alignedTopics(
  session: DocumentSession,
  marks: readonly AlignMark[],
): Map<string, string[]> {
  const topics = new Map<string, string[]>()
  if (marks.length === 0) return topics
  const texts: string[] = []
  const owners: { sheet: string; topic: string }[] = []
  for (const { key } of session.tabs()) {
    const read = (topic: ViewTopic): void => {
      for (const text of [topic.title, ...topic.labels, topic.note ?? '']) {
        texts.push(text)
        owners.push({ sheet: key, topic: topic.id })
      }
      topic.children.forEach(read)
    }
    read(session.view(key).root)
  }
  for (const { index } of locateAlignMarks(texts, marks)) {
    const { sheet, topic } = owners[index]!
    const own = topics.get(sheet)
    if (own) own.push(topic)
    else topics.set(sheet, [topic])
  }
  return topics
}
