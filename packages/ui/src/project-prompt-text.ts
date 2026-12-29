import type { ProjectFileEntry } from '@genoffice/project-store'

/** How the sections about a project write names, dates and texts that are not the app's own */

/** Text inside a fenced block cannot close the fence or open a new one */
export function fenced(text: string): string {
  return text.replace(/<(\/?)(project-[a-z]+)/gi, '‹$1$2')
}

export function localDate(ms: number): string {
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function sizeText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function fileLine(file: ProjectFileEntry, withSize = false): string {
  const parts = [file.relPath, file.ext || '-']
  if (withSize) parts.push(sizeText(file.sizeBytes))
  parts.push(localDate(file.mtimeMs))
  if (file.cloudOnly) parts.push('not on this PC')
  return `- ${parts.join(' | ')}`
}
