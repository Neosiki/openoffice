/**
 * MS-PPT BulletSize: a negative value is an absolute point size, not a
 * percentage. The writer must emit a:buSzPts for those bullets.
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { convertPptToPptx } from '../src/index'
import { buildPptContainer, buildPptStreams, type SlideSpec } from './synthetic-ppt'

const pptBytesOf = (streams: { document: Uint8Array; currentUser: Uint8Array }): Uint8Array =>
  buildPptContainer(streams.document, streams.currentUser)

async function slideXmlOf(bytes: Uint8Array): Promise<string> {
  const out = await convertPptToPptx(bytes)
  const zip = await JSZip.loadAsync(out.bytes)
  return zip.file('ppt/slides/slide1.xml')!.async('string')
}

const styled = (style: NonNullable<SlideSpec['textSequences'][number]['style']>): SlideSpec[] => [
  { textSequences: [{ kind: 4, text: 'Bullet', anchor: [0, 0, 1000, 1000], style }] },
]

describe('bullet size', () => {
  it('writes a percentage bullet size as a:buSzPct', async () => {
    const xml = await slideXmlOf(
      pptBytesOf(buildPptStreams(styled({ bullet: true, bulletSize: 100 }))),
    )
    expect(xml).toContain('<a:buSzPct val="100000"/>')
    expect(xml).not.toContain('<a:buSzPts')
  })

  it('writes a negative BulletSize as an absolute a:buSzPts', async () => {
    const xml = await slideXmlOf(
      pptBytesOf(buildPptStreams(styled({ bullet: true, bulletSize: -18 }))),
    )
    expect(xml).toContain('<a:buSzPts val="1800"/>')
    expect(xml).not.toContain('<a:buSzPct')
  })
})
