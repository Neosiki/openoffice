/**
 * What INDEX, OFFSET, XLOOKUP and the like find in a table is a cell of the
 * table's sheet.
 *
 * They answer with a reference made from the one they were given. A reference
 * to a table knows its sheet by its id and has no name for it, and Univer looks
 * the sheet of every answer up again by that name: with none it forgot the
 * sheet, and `=INDEX(Table1[Price],2)` read the cell of the sheet the formula
 * is on, which made it 0 on any other sheet.
 */
import { BaseReferenceObject } from '@univerjs/engine-formula'

let installed = false

export function installFoundReferenceSheet(): void {
  if (installed) return
  installed = true
  const { setForcedSheetId } = BaseReferenceObject.prototype
  BaseReferenceObject.prototype.setForcedSheetId = function (sheetNameMap) {
    if (this.getForcedSheetId() && !this.getForcedSheetName()) return
    setForcedSheetId.call(this, sheetNameMap)
  }
}
