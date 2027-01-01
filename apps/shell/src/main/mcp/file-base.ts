/** sanitize a title into a file base name (mirrors docs' sanitizeAiDocFileBase) */
export function sanitizeFileBase(title: string): string {
  const cleaned = String(title ?? '')
    // eslint-disable-next-line no-control-regex -- control characters are rejected on purpose
    .replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_')
    .trim()
    .slice(0, 80)
    // not half of a character the cut went through, which no file name can hold
    .replace(/[\ud800-\udbff]$/, '')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .trim()
  // Windows reserves these device names whatever follows the dot: CON.docx cannot be made
  if (
    /^(?:CON|PRN|AUX|NUL|(?:COM|LPT)[1-9\u00b9\u00b2\u00b3])$/i.test(
      cleaned.split('.')[0]!.trimEnd(),
    )
  )
    return `_${cleaned}`
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'Untitled'
}
