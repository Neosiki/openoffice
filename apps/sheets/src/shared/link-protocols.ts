/** The addresses a click in a cell may hand to the system: the browser and the mail program. */
export const OPENABLE_LINK_PROTOCOLS: readonly string[] = ['http:', 'https:', 'mailto:']

/** False for places in the workbook, files and everything else the main process refuses. */
export function isOpenableLink(target: string | null | undefined): boolean {
  const protocol = /^[a-z][a-z0-9+.-]*:/i.exec(target?.trim() ?? '')?.[0]
  return protocol !== undefined && OPENABLE_LINK_PROTOCOLS.includes(protocol.toLowerCase())
}
