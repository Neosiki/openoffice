/**
 * Mobile stand-in for `node:zlib`. The PPTX engine deflates only when it inserts generated
 * pictures, and inflates only to name a bubble chart's size columns for the chart data window;
 * the read-only mobile viewer does neither.
 */
import { notAvailable } from './notAvailable'

export function deflateSync(_data: Uint8Array): never {
  throw notAvailable('zlib.deflateSync')
}

export function inflateRawSync(_data: Uint8Array, _options?: { maxOutputLength?: number }): never {
  throw notAvailable('zlib.inflateRawSync')
}
