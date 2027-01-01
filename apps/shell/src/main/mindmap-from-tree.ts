/**
 * The AI mind map card (markdown editor) → a new map tab: the card's tree as
 * the map editor's outline text, which the new tab reads with the engine's
 * reader (`createXmindDocumentFromOutline`) and opens as an unsaved map.
 *
 * The text is written by the engine's own writer, so a label that reads like
 * outline syntax (a `[label]`, a `<link>`, a `(summary)` mark, trailing `#`s)
 * stays a plain title on the way back. Block citations do not travel: a map
 * has no document to point into.
 *
 * No Electron: the shell wires it, the tests run it as is.
 */
import type { MindMapTreeNode } from '@genoffice/agent-core'
import { newXmindId, sheetToOutline, type XmindTopic } from '@genoffice/xmind-engine'

function toTopic(node: MindMapTreeNode): XmindTopic {
  const topic: XmindTopic = { id: newXmindId(), title: node.label }
  if (node.children && node.children.length > 0) {
    topic.children = { attached: node.children.map(toTopic) }
  }
  return topic
}

/** One sheet named after the central topic, the tree as its branches. */
export function mindMapTreeToOutline(tree: MindMapTreeNode): string {
  return sheetToOutline({ title: tree.label, rootTopic: toTopic(tree) })
}
