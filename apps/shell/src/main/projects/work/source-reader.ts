import { stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { extractText } from '../../file-index/extract'
import { EXTRACT_VERSION, type FileIndexStore } from '../../file-index/store'
import { readKnowledgeFileText } from '../../knowledge-base'
import { isSameVersion } from '../bundle/document-file'
import type { SourceReader } from './sources'

/** The text of files as runs read it and as the search index has it: both come from one parser */

/** The index keeps the words of a page without its tags, a run reads the page */
const IS_PAGE = /^\.html?$/i

export interface SourceReaderDeps {
  /** null while it cannot be had */
  index(): Pick<FileIndexStore, 'textAsOf'> | null
  refresh(): void
}

export function createSourceReader({ index, refresh }: SourceReaderDeps): SourceReader {
  const versionAt = async (path: string) => {
    const { mtimeMs, size } = await stat(path)
    return { mtimeMs, size }
  }
  const indexed: SourceReader['indexed'] = (path, { mtimeMs, size }) =>
    index()?.textAsOf(path, mtimeMs, size) ?? null
  const parsed = async (path: string): Promise<string | null> => {
    if (!IS_PAGE.test(extname(path))) return readKnowledgeFileText(path)
    const page = await extractText(path)
    return page.kind === 'text' ? page.text : null
  }
  return {
    extractor: EXTRACT_VERSION,
    indexed,
    refresh,
    async textOf(path) {
      try {
        const version = await versionAt(path)
        const text = indexed(path, version) ?? (await parsed(path))
        const isOne = text !== null && isSameVersion(version, await versionAt(path))
        return isOne ? { text, version } : null
      } catch {
        return null
      }
    },
  }
}
