import { ICommandService } from '@univerjs/core'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('takes a formula that reads another sheet along with its row in a sort', async () => {
  vi.stubGlobal('Path2D', class {})
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => setTimeout(callback, 0))
  vi.stubGlobal('cancelIdleCallback', clearTimeout)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  // Let Univer reach its rendered stage in jsdom, which has no canvas renderer.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return new Proxy(
      {
        canvas: this,
        measureText: () => ({
          width: 10,
          actualBoundingBoxAscent: 8,
          actualBoundingBoxDescent: 2,
          fontBoundingBoxAscent: 8,
          fontBoundingBoxDescent: 2,
        }),
        getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      },
      { get: (target, key) => Reflect.get(target, key) ?? (() => undefined) },
    ) as unknown as CanvasRenderingContext2D
  })
  const { createMobileUniver } =
    await import('../src/renderer/editors/sheets/grid/createMobileUniver')
  const { installExcelCompat } = await import('../src/renderer/editors/sheets/grid/excelCompat')
  const container = document.body.appendChild(document.createElement('div'))
  const runtime = createMobileUniver({ container, darkMode: false })
  try {
    const workbook = runtime.univerAPI.createWorkbook({})
    const dispose = installExcelCompat(runtime, { current: null })
    const sheet = workbook.getActiveSheet()
    const commands = runtime.univer.__getInjector().get(ICommandService)
    sheet.getRange('A1:A3').setValues([[1], [2], [3]])
    ;['=Rates!B1+A1', '=Rates!B2+A2', '=Rates!B3+A3'].forEach((f, row) =>
      sheet.getRange(row, 1).setValue({ f }),
    )
    await commands.executeCommand('sheet.command.reorder-range', {
      unitId: workbook.getId(),
      subUnitId: sheet.getSheetId(),
      range: { startRow: 0, endRow: 2, startColumn: 0, endColumn: 1 },
      order: { 0: 2, 1: 1, 2: 0 },
    })
    expect(sheet.getRange('A1:A3').getValues()).toEqual([[3], [2], [1]])
    expect([0, 1, 2].map((row) => sheet.getRange(row, 1).getFormula())).toEqual([
      ...['=Rates!B3+A1', '=Rates!B2+A2', '=Rates!B1+A3'],
    ])
    dispose()
  } finally {
    runtime.univer.dispose()
    container.remove()
  }
}, 120_000)
