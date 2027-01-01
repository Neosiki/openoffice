// `ArrayBuffer.prototype.transferToFixedLength`, for web views that lack it (Chromium before
// 114, Safari before 17.4). PDF.js calls it in its worker to hand each font over to the page,
// and its legacy build does not bring it along. Without it a page of text comes out empty and
// nothing says so: PDF.js logs the error and carries on with the rest of the page.

type Transfer = (this: ArrayBuffer, newLength?: number) => ArrayBuffer

/** Adds the method to `prototype` unless it is there already. */
export function fillTransferToFixedLength(prototype: object = ArrayBuffer.prototype): void {
  if ('transferToFixedLength' in prototype) return
  const transferToFixedLength: Transfer = function (newLength) {
    const length = newLength === undefined ? this.byteLength : Math.trunc(Number(newLength)) || 0
    if (length < 0) throw new RangeError('Invalid array buffer length')
    const moved = detach(this)
    if (moved.byteLength === length) return moved
    const sized = new ArrayBuffer(length)
    new Uint8Array(sized).set(new Uint8Array(moved, 0, Math.min(length, moved.byteLength)))
    return sized
  }
  Object.defineProperty(prototype, 'transferToFixedLength', {
    configurable: true,
    writable: true,
    value: transferToFixedLength,
  })
}

/** The bytes of `buffer` in a buffer of their own, `buffer` left empty as the method does. */
function detach(buffer: ArrayBuffer): ArrayBuffer {
  // structuredClone came with Chromium 98 and Safari 15.4; before it the bytes are copied.
  if (typeof structuredClone !== 'function') return buffer.slice(0)
  return structuredClone(buffer, { transfer: [buffer] })
}
