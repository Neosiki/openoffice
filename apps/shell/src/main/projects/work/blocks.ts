/** Blocks of a prompt that hold text the person did not write to the AI: names, files, an earlier draft */

/** Text inside a block cannot close it or open another one */
export function fenced(tag: string, text: string): string {
  return `<${tag}>\n${text.replace(/<(\/?)((?:work|project)-[a-z]+)/gi, '‹$1$2')}\n</${tag}>`
}

export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()
