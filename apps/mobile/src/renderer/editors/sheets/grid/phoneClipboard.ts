/**
 * The phone's clipboard behind Univer's.
 *
 * Android's web view offers `navigator.clipboard` and refuses every read of it. Univer asks only
 * whether it is offered and lets the refusal through, so a paste ended without a word. The app may
 * read the clipboard, as text: where the page may not, the text comes from there, and when it is
 * what was last copied here the HTML of that copy goes with it, which leads Univer to the cells
 * themselves (formulas, formats, the lines of a cut).
 */
import { Injector } from '@univerjs/core'
import {
  BrowserClipboardService,
  HTML_CLIPBOARD_MIME_TYPE,
  IClipboardInterfaceService,
  PLAIN_TEXT_CLIPBOARD_MIME_TYPE,
} from '@univerjs/ui'
import { ISheetClipboardService } from '@univerjs/sheets-ui'

export interface PhoneClipboardOptions {
  /** The text on the phone's clipboard, read by the app. */
  readonly readText: () => Promise<string>
  /** The cells of a copied text: tabs between columns, a cell with line breaks in quotes. */
  readonly rowsOf: (text: string) => readonly (readonly string[])[]
  /** A paste was asked for and there is nothing to paste. */
  readonly onNothing: () => void
}

/** The last copy, also of a document closed since: its cells are gone then, its HTML is not. */
let lastCopy: { readonly text: string; readonly html: string } | null = null

/** Line ends are written differently on the way through the system. */
const plain = (text: string) => text.replace(/\r\n?/g, '\n').trimEnd()

const escaped = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')

/** Univer puts a text into one cell, whatever is in it; a table it reads cell by cell. */
function tableHtml(rows: readonly (readonly string[])[]): string {
  const cells = (row: readonly string[]) => row.map((cell) => `<td>${escaped(cell)}</td>`).join('')
  return `<table><tbody>${rows.map((row) => `<tr>${cells(row)}</tr>`).join('')}</tbody></table>`
}

function clipboardItem(text: string, html: string): ClipboardItem {
  const contents: Record<string, string> = { [PLAIN_TEXT_CLIPBOARD_MIME_TYPE]: text }
  if (html) contents[HTML_CLIPBOARD_MIME_TYPE] = html
  return {
    types: Object.keys(contents),
    presentationStyle: 'unspecified',
    getType: async (type: string) => new Blob([contents[type] ?? ''], { type }),
  }
}

/** The clipboard Univer is made with (`override`): it keeps the methods of its own from the start. */
export function phoneClipboard({ readText, rowsOf, onNothing }: PhoneClipboardOptions) {
  const make = (injector: Injector): IClipboardInterfaceService => {
    const page = injector.createInstance(BrowserClipboardService)
    return {
      get supportClipboard() {
        return page.supportClipboard
      },
      writeText: (text) => page.writeText(text),
      readText: () => page.readText(),
      write(text, html, customData) {
        lastCopy = { text, html }
        return page.write(text, html, customData)
      },
      async read() {
        try {
          const items = await page.read()
          if (items.length > 0) return items
        } catch {
          // The page may not read it.
        }
        const text = await readText().catch(() => '')
        if (text !== '') {
          if (lastCopy && plain(lastCopy.text) === plain(text)) {
            return [clipboardItem(text, lastCopy.html)]
          }
          return [clipboardItem(text, /[\t\n]/.test(plain(text)) ? tableHtml(rowsOf(text)) : '')]
        }
        // Univer goes on to the cells last copied here, if there are any.
        if (!injector.get(ISheetClipboardService).copyContentCache().getLastCopyId()) onNothing()
        return []
      },
    }
  }
  return [IClipboardInterfaceService, { useFactory: make, deps: [Injector] }] as const
}
