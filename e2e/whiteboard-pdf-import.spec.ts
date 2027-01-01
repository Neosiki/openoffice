import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { PDFDocument, PDFName, PDFString, rgb } from 'pdf-lib'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'

/** A red page, and a page of Korean in a font the file only names, as many documents have it */
async function pdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc
    .addPage([300, 200])
    .drawRectangle({ x: 0, y: 0, width: 300, height: 200, color: rgb(1, 0, 0) })

  const page = doc.addPage([300, 200])
  const name = 'HYSMyeongJo-Medium'
  const { context } = doc
  const font = context.obj({
    Type: 'Font',
    Subtype: 'Type0',
    BaseFont: name,
    Encoding: 'KSCms-UHC-H',
    DescendantFonts: [
      context.register(
        context.obj({
          Type: 'Font',
          Subtype: 'CIDFontType0',
          BaseFont: name,
          CIDSystemInfo: {
            Registry: PDFString.of('Adobe'),
            Ordering: PDFString.of('Korea1'),
            Supplement: 1,
          },
          DW: 1000,
          FontDescriptor: context.register(
            context.obj({
              Type: 'FontDescriptor',
              FontName: name,
              Flags: 6,
              FontBBox: [0, -148, 1001, 880],
              ItalicAngle: 0,
              Ascent: 880,
              Descent: -148,
              CapHeight: 880,
              StemV: 93,
            }),
          ),
        }),
      ),
    ],
  })
  page.node.setFontDictionary(PDFName.of('F1'), context.register(font))
  // the two syllables of "Hangul" in the KS X 1001 code
  const text = context.flateStream('BT /F1 90 Tf 40 60 Td <C7D1B1DB> Tj ET')
  page.node.set(PDFName.of('Contents'), context.register(text))
  return doc.save()
}

test('whiteboard: the pages of a PDF become pages of the board', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-wb-pdf-'))
  const file = join(dir, 'two.pdf')
  await writeFile(file, await pdf())
  const launched = await launchShell({ onboardingSeen: true, videoDir: 'whiteboard-pdf-import' })
  try {
    await launched.page.locator('.quick-card', { hasText: /^Whiteboard/ }).click()
    const board = await waitForPageWithUrl(launched.app, '://whiteboard/')
    await expect(board.locator('.wb-stage-svg')).toHaveCount(1, { timeout: 30_000 })
    await launched.app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths: [path],
      })) as typeof dialog.showOpenDialog
    }, file)

    await board.locator('.wb-rail-pdf-btn').click()
    // more than one page: the range is asked first
    await board
      .getByRole('dialog')
      .getByRole('button', { name: /^(?:Import|불러오기)/ })
      .click()
    await expect(board.getByText('two (1)')).toBeVisible()
    await expect(board.getByText('two (2)')).toBeVisible()
    // each page was drawn, not left blank
    const dark = async (title: string) => {
      await board.locator('.wb-rail-item', { hasText: title }).locator('.wb-page-tab').click()
      return board.locator('.wb-stage-svg image').evaluate(async (el) => {
        const img = new Image()
        img.src = el.getAttribute('href')!
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(img, 0, 0)
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
        let count = 0
        // green is off in the red of the first page and in the black of the text
        for (let i = 1; i < data.length; i += 4) if (data[i]! < 128) count++
        return count / (data.length / 4)
      })
    }
    expect(await dark('two (1)')).toBe(1)
    expect(await dark('two (2)')).toBeGreaterThan(0.02)
  } finally {
    await closeAndSaveVideo(launched, 'whiteboard-pdf-import')
  }
})
