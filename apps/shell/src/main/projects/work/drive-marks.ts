import { readFile } from 'node:fs/promises'
import type { ProjectChatRef } from '@genoffice/project-store'
import type { atomicWriteFile } from '../../atomic-write'
import { canonicalPath, comparablePath, relativeInside } from '../paths'

/**
 * Which chats of projects and which documents the app wrote hold content of Google Drive files
 * (decision 0085). They outlive the window that read it and the app, so they are kept on this
 * PC. As long as nobody can say what is in the file, everything counts as marked. A mark that
 * could not be written holds as long as the app runs, and the next one writes it as well: what
 * the person said must not be lost for it.
 */

const VERSION = 1
/** Another program may hold the file for a moment when the app starts (tunable) */
const LOAD_TRIES = 5
const LOAD_AGAIN_MS = 400

export interface DriveMarksDeps {
  /** In the app's data folder */
  path: string
  platform: NodeJS.Platform
  writeFile: typeof atomicWriteFile
  log(message: string, error?: unknown): void
}

const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((each) => typeof each === 'string') : []

const chatKey = ({ projectId, chatId }: ProjectChatRef) => `${projectId}/${chatId}`

export class DriveMarks {
  private readonly chats = new Set<string>()
  /** Canonical paths by their comparable form */
  private readonly documents = new Map<string, string>()
  private isLoaded = false
  /** The last write failed: the file lacks marks */
  private isBehind = false
  private writing: Promise<void> = Promise.resolve()

  constructor(private readonly deps: DriveMarksDeps) {}

  async load(): Promise<void> {
    for (let tries = 1; !(await this.read()) && tries < LOAD_TRIES; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, LOAD_AGAIN_MS))
    }
  }

  /** false when there is a file that cannot be read now */
  private async read(): Promise<boolean> {
    if (this.isLoaded) return true
    let raw: unknown = null
    try {
      raw = JSON.parse(await readFile(this.deps.path, 'utf8'))
    } catch (error) {
      const isGone = (error as NodeJS.ErrnoException).code === 'ENOENT'
      if (!isGone) this.deps.log('[work] the Drive marks could not be read', error)
      if (!isGone && !(error instanceof SyntaxError)) return false
    }
    const marks = raw as { chats?: unknown; documents?: unknown } | null
    for (const key of texts(marks?.chats)) this.chats.add(key)
    for (const path of texts(marks?.documents)) this.documents.set(this.keyOf(path), path)
    this.isLoaded = true
    return true
  }

  hasChat(ref: ProjectChatRef): boolean {
    return !this.isLoaded || this.chats.has(chatKey(ref))
  }

  hasDocument(path: string): boolean {
    if (!this.isLoaded) return true
    return this.documents.size > 0 && this.documents.has(this.keyOf(canonicalPath(path)))
  }

  /** Holds at once; resolves when it is on disk, or could not be written */
  async markChat(ref: ProjectChatRef): Promise<void> {
    if (this.isLoaded && !this.isBehind && this.chats.has(chatKey(ref))) return this.writing
    this.chats.add(chatKey(ref))
    await this.write()
  }

  async markDocument(path: string): Promise<void> {
    const real = canonicalPath(path)
    if (this.isLoaded && !this.isBehind && this.documents.has(this.keyOf(real))) {
      return this.writing
    }
    this.documents.set(this.keyOf(real), real)
    await this.write()
  }

  /** A document or a folder has another path */
  async moved(oldPath: string, newPath: string): Promise<void> {
    const { platform } = this.deps
    const [from, to] = [canonicalPath(oldPath), canonicalPath(newPath)]
    let isHit = false
    for (const [key, path] of [...this.documents]) {
      const below = key === this.keyOf(from) ? '' : relativeInside(from, path, platform)
      if (below === null) continue
      isHit = true
      const now = below ? `${to}/${below}` : to
      this.documents.delete(key)
      this.documents.set(this.keyOf(canonicalPath(now)), canonicalPath(now))
    }
    if (isHit) await this.write()
  }

  private keyOf(path: string): string {
    return comparablePath(path, this.deps.platform)
  }

  private write(): Promise<void> {
    this.writing = this.writing.then(async () => {
      try {
        // the marks in the file must not be lost for the ones made before it could be read
        if (!(await this.read())) throw new Error('the Drive marks cannot be read')
        const marks = { chats: [...this.chats], documents: [...this.documents.values()] }
        const text = JSON.stringify({ version: VERSION, ...marks })
        await this.deps.writeFile(this.deps.path, Buffer.from(text, 'utf8'))
        this.isBehind = false
      } catch (error) {
        this.isBehind = true
        this.deps.log('[work] the Drive marks could not be written', error)
      }
    })
    return this.writing
  }
}
