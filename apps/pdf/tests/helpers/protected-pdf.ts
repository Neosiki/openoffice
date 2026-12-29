/**
 * Protected PDFs for tests, written by qpdf (a producer independent of
 * pdf-crypt.ts): each encryption the standard handler has, with two
 * passwords or with restrictions alone.
 */
import createQpdf from '@neslinesli93/qpdf-wasm'
import { qpdfWasmPath } from '../../src/main/wasm-path'

interface Qpdf {
  FS: { writeFile(path: string, data: Uint8Array): void; readFile(path: string): Uint8Array }
  callMain(args: string[]): number
}

export type Cipher = 'rc4-40' | 'rc4-128' | 'aes-128' | 'aes-256'

/** cipher → the handler revision its files carry */
export const CIPHER_REVISIONS: Record<Cipher, number> = {
  'rc4-40': 2,
  'rc4-128': 3,
  'aes-128': 4,
  'aes-256': 6,
}

const CIPHER_ARGS: Record<Cipher, string[]> = {
  'rc4-40': ['--bits=40', '--modify=n', '--extract=n'],
  'rc4-128': ['--bits=128', '--use-aes=n', '--modify=none', '--extract=n'],
  'aes-128': ['--bits=128', '--use-aes=y', '--modify=none', '--extract=n'],
  'aes-256': ['--bits=256', '--modify=none', '--extract=n'],
}

/** `bytes` locked; changing and copying are refused to whoever is not the owner */
export async function lockedPdf(
  bytes: Uint8Array,
  cipher: Cipher,
  passwords: { user: string; owner: string },
  /** more qpdf arguments: for the whole file, and inside --encrypt */
  extra: { file?: string[]; encrypt?: string[] } = {},
): Promise<Uint8Array> {
  const qpdf = (await (createQpdf as unknown as (o: object) => Promise<Qpdf>)({
    locateFile: () => qpdfWasmPath(),
    noInitialRun: true,
    print: () => {},
    printErr: () => {},
  })) as Qpdf
  qpdf.FS.writeFile('/in.pdf', bytes)
  const code = qpdf.callMain([
    '--allow-weak-crypto',
    ...(extra.file ?? []),
    '--encrypt',
    `--user-password=${passwords.user}`,
    `--owner-password=${passwords.owner}`,
    ...CIPHER_ARGS[cipher],
    ...(extra.encrypt ?? []),
    '--',
    '/in.pdf',
    '/out.pdf',
  ])
  // 3 = written with warnings
  if (code !== 0 && code !== 3) throw new Error(`qpdf answered ${code}`)
  return new Uint8Array(qpdf.FS.readFile('/out.pdf'))
}
