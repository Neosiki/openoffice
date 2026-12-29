/** Every slides tool that can overwrite or rebuild content asks the redaction guard first. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseSlide, setRedactExt } from '@genoffice/pptx-engine'
import { buildRenderSlide, type RenderSlide } from '@genoffice/pptx-render'
import { createSlidesSkill, type DeckAccess } from '../src/renderer/ai/slides-skill'

const LABEL = 'client phone'
const RPR = '<a:rPr lang="en-US"/>'

const sp = (id: number, y: number, rPr: string, text: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="s${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
  `<p:spPr><a:xfrm><a:off x="100000" y="${y}"/><a:ext cx="3000000" cy="900000"/></a:xfrm>` +
  '<a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>' +
  `<a:p><a:r>${rPr}<a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`

const picSpPr =
  '<p:spPr><a:xfrm><a:off x="4000000" y="100000"/><a:ext cx="2000000" cy="1500000"/></a:xfrm>' +
  '<a:prstGeom prst="rect"/></p:spPr>'
const pic = (id: number, spPr: string) =>
  `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="p${id}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>` +
  `<p:blipFill><a:blip r:embed="rId2"/><a:stretch/></p:blipFill>${spPr}</p:pic>`

const page = (body: string): RenderSlide =>
  buildRenderSlide(
    parseSlide({
      path: 'ppt/slides/slide1.xml',
      slideXml:
        '<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree>' +
        `<p:nvGrpSpPr/><p:grpSpPr/>${body}</p:spTree></p:cSld></p:sld>`,
      ctx: {},
    }),
    { cx: 9144000, cy: 6858000 },
    { fitWidthPx: 1280 },
  )

const slides = [
  page(
    sp(2, 100000, setRedactExt(RPR, LABEL), '13800138000') +
      sp(3, 2000000, RPR, 'open') +
      pic(4, setRedactExt(picSpPr, 'company logo')),
  ),
]
const [hidden, open, logo] = slides[0].nodes.map((n) => n.durableId!)

const api = { applyTxn: vi.fn(), applyEditScript: vi.fn(), replacePictureUrl: vi.fn() }
const regenerateSlide = vi.fn()
const landGeneratedPages = vi.fn()
const generatePageLocal = vi.fn()

const skill = () =>
  createSlidesSkill({
    getSlides: () => slides,
    getCurrent: () => 0,
    getSelectedIds: () => [],
    applySlide: () => {},
    applyDeck: () => {},
    fitWidthPx: 1280,
    regenerateSlide,
    landGeneratedPages,
    generatePageLocal,
  } as unknown as DeckAccess)
const run = (name: string, input: Record<string, unknown>) =>
  skill().executeTool({ id: 't', name, input } as never)

beforeEach(() => {
  vi.clearAllMocks()
  ;(globalThis as { window?: unknown }).window = { slidesApi: api }
  api.applyTxn.mockResolvedValue({ applied: false, failures: [] })
  api.applyEditScript.mockResolvedValue({ slide: slides[0] })
})

describe('a tool that would lose withheld content', () => {
  it('apply_ops stops before anything is sent', async () => {
    const r = await run('apply_ops', {
      ops: [
        { op: 'setFill', target: { slide: 0, el: open }, fill: '#FF0000' },
        {
          op: 'setText',
          target: { slide: 0, el: hidden },
          paragraphs: [{ runs: [{ text: 'x' }] }],
        },
      ],
    })
    expect(r.output).toContain('ops[1] setText')
    expect(r.output).toContain(LABEL)
    expect(api.applyTxn).not.toHaveBeenCalled()
  })

  it('execute_slide_script stops a setText but not a move', async () => {
    const r = await run('execute_slide_script', {
      slideIndex: 0,
      code: `moveBy('${hidden}', 10, 0); setText('${hidden}', 'x')`,
    })
    expect(r.output).toContain(LABEL)
    expect(api.applyEditScript).not.toHaveBeenCalled()
    await run('execute_slide_script', {
      slideIndex: 0,
      code: `moveBy('${hidden}', 10, 0); setText('${open}', 'x')`,
    })
    expect(api.applyEditScript).toHaveBeenCalledOnce()
  })

  it('replace_image leaves a withheld picture alone', async () => {
    const r = await run('replace_image', {
      slideIndex: 0,
      sourceId: logo,
      url: 'https://example.com/a.png',
    })
    expect(r.output).toContain('company logo')
    expect(api.replacePictureUrl).not.toHaveBeenCalled()
  })

  it('regenerate_slide and a replacing generate_deck do not rebuild the page', async () => {
    const one = await run('regenerate_slide', { slideIndex: 0, brief: 'Make it better' })
    expect(one.output).toContain(LABEL)
    const all = await run('generate_deck', { topic: 'x', pages: [{ title: 'a', brief: 'b' }] })
    expect(all.output).toContain(LABEL)
    expect(generatePageLocal).not.toHaveBeenCalled()
    expect(regenerateSlide).not.toHaveBeenCalled()
    expect(landGeneratedPages).not.toHaveBeenCalled()
  })
})
