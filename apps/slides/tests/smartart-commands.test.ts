// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionCtx } from '../src/renderer/action-context'
import { ungroupSelected } from '../src/renderer/arrange-actions'
import { handleGlobalKeydown } from '../src/renderer/keyboard-actions'
import { runSmartArtCommand, type SmartArtCommand } from '../src/renderer/smartart-commands'
import { onFill } from '../src/renderer/style-actions'

vi.mock('../src/renderer/clipboard-actions', () => ({ deleteSelected: vi.fn() }))
vi.mock('../src/renderer/slide-actions', () => ({}))
vi.mock('../src/renderer/show-actions', () => ({}))
vi.mock('../src/renderer/file-actions', () => ({ flushActiveEdit: vi.fn(async () => {}) }))

const said = { items: [{ text: 'One' }, { text: 'Two' }], nodes: [], ids: [] }
const smartArtEdit = vi.fn(async () => null)
const convertToSmartArt = vi.fn(async () => ({ slide: {}, sourceId: 'g' }))
const editFill = vi.fn(async () => null)

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(window, { slidesApi: { smartArtEdit, convertToSmartArt, editFill } })
})

/** The app with a diagram selected, an item of it picked */
function on(smartArt: object, path: number[] | null = null, over: object = {}): ActionCtx {
  const node = { type: 'group', sourceId: 'g', children: [], smartArt: { ...said, ...smartArt } }
  return {
    current: 1,
    slide: { nodes: [node] },
    selectedIds: ['g'],
    selectedNode: node,
    findNodeCtx: () => ({ node }),
    groupIdOf: () => undefined,
    smartArtPick: path && { sourceId: 'g', path },
    inkTool: 'select',
    smartArtPaneOpen: false,
    setSmartArtPick: vi.fn(),
    setSmartArtPaneOpen: vi.fn(),
    openSmartArtText: vi.fn(),
    editingActiveRef: { current: false },
    ...over,
  } as unknown as ActionCtx
}
const run = (id: SmartArtCommand, ctx: ActionCtx, payload?: string) =>
  runSmartArtCommand(() => ctx, id, payload)
/** The edits sent once those on their way have arrived */
const sent = async () => {
  await new Promise((r) => setTimeout(r))
  return smartArtEdit.mock.calls.map((call) => (call as unknown as [{ edit: object }])[0].edit)
}

describe('the commands of SmartArt Design', () => {
  it('send the edit they are for, on the item picked', async () => {
    const picked = on({ layout: 'basicProcess' }, [1])
    run('smartart-add-shape', picked, 'before')
    run('smartart-move-before', picked)
    run('smartart-right-to-left', picked)
    run('smartart-colors', picked, 'accent2')
    run('smartart-style', picked, 'intense')
    run('smartart-reset', picked)
    run('smartart-convert', picked, 'text')
    expect(await sent()).toEqual([
      { kind: 'node', action: 'addBefore', node: [1] },
      { kind: 'node', action: 'moveBefore', node: [1] },
      { kind: 'direction', rtl: true },
      { kind: 'colors', colors: 'accent2' },
      { kind: 'style', style: 'intense' },
      { kind: 'reset' },
      { kind: 'convert', to: 'text' },
    ])
  })

  it('send nothing for what the diagram already has, or for a name nothing goes by', async () => {
    const ctx = on({ layout: 'basicProcess', colors: 'colorful', style: 'intense' })
    run('smartart-colors', ctx, 'colorful')
    run('smartart-colors', ctx, 'plaid')
    run('smartart-style', ctx, 'intense')
    run('smartart-layout', ctx, 'process')
    run('smartart-layout', ctx, 'spiral')
    run('smartart-convert', ctx, 'pdf')
    expect(await sent()).toEqual([])
  })

  it('leave a diagram this app cannot lay out as it is, but for its text, its side and Convert', async () => {
    const foreign = on({ layout: '', textOnly: true }, [0])
    run('smartart-layout', foreign, 'list')
    run('smartart-colors', foreign, 'accent2')
    run('smartart-style', foreign, 'intense')
    run('smartart-reset', foreign)
    run('smartart-add-shape', foreign)
    expect(await sent()).toEqual([])
    run('smartart-convert', foreign, 'shapes')
    expect(await sent()).toEqual([{ kind: 'convert', to: 'shapes' }])
  })

  it('Layout is for a box picked in an Organization Chart', async () => {
    run('smartart-branch', on({ layout: 'organizationChart' }), 'both')
    run('smartart-branch', on({ layout: 'basicProcess' }, [0]), 'both')
    run('smartart-branch', on({ layout: 'organizationChart' }, [0]), 'sideways')
    expect(await sent()).toEqual([])
    run('smartart-branch', on({ layout: 'organizationChart' }, [0]), 'both')
    expect(await sent()).toEqual([{ kind: 'branch', node: [0], branch: 'both' }])
  })

  it('Recolor Pictures needs a picture in the diagram, and turns the option over', async () => {
    const slot = (filled: boolean) => ({ path: [0], x: 0, y: 0, w: 9, h: 9, filled })
    const pictures = { layout: 'verticalPictureAccentList' }
    run('smartart-recolor-pictures', on({ ...pictures, slots: [slot(false)] }))
    expect(await sent()).toEqual([])
    run('smartart-recolor-pictures', on({ ...pictures, slots: [slot(true)] }))
    run('smartart-recolor-pictures', on({ ...pictures, recolor: true }))
    expect(await sent()).toEqual([
      { kind: 'recolorPictures', on: true },
      { kind: 'recolorPictures', on: false },
    ])
  })

  it('Text Pane opens on the diagram and closes again', () => {
    const shut = on({ layout: 'basicProcess' })
    run('smartart-text-pane', shut)
    expect(shut.openSmartArtText).toHaveBeenCalledWith('g')
    const open = on({ layout: 'basicProcess' }, null, { smartArtPaneOpen: true })
    run('smartart-text-pane', open)
    expect(open.setSmartArtPaneOpen).toHaveBeenCalledWith(false)
  })

  it('Convert to SmartArt takes the one text shape selected', async () => {
    const node = { type: 'text', sourceId: 'a', text: { lines: [{ runs: [{ text: 'One' }] }] } }
    const ctx = on({}, null, {
      selectedIds: ['a'],
      findNodeCtx: () => ({ node }),
      setEditing: vi.fn(),
      applySlide: vi.fn(),
      setSelectedIds: vi.fn(),
      setStatus: vi.fn(),
      openContextTab: vi.fn(),
    })
    run('convert-to-smartart', ctx, 'spiral')
    run('convert-to-smartart', ctx, 'list')
    await vi.waitFor(() => expect(ctx.setSelectedIds).toHaveBeenCalledWith(['g']))
    expect(convertToSmartArt.mock.calls).toEqual([
      [{ slideIndex: 1, sourceId: 'a', layout: 'list' }],
    ])
  })
})

describe('a diagram among the other commands', () => {
  it('a fill is for the item picked, or for them all', async () => {
    await onFill(on({ layout: 'basicProcess' }, [1]), 'g', '#112233')
    await onFill(on({ layout: 'basicProcess' }), 'g', '#112233')
    expect(editFill.mock.calls).toEqual([
      [{ slideIndex: 1, sourceId: 'g', fill: '#112233', smartArtNode: [1] }],
      [{ slideIndex: 1, sourceId: 'g', fill: '#112233' }],
    ])
  })

  it('Ungroup turns it into the shapes it is drawn with', async () => {
    await ungroupSelected(on({ layout: 'basicProcess' }))
    expect(await sent()).toEqual([{ kind: 'convert', to: 'shapes' }])
  })

  it('Delete takes the item picked, Enter edits it, and Esc steps out of it before the diagram', async () => {
    const press = (ctx: ActionCtx, key: string) =>
      handleGlobalKeydown(ctx, new KeyboardEvent('keydown', { key, cancelable: true }), 'Win32')
    const picked = on({ layout: 'basicProcess' }, [1], { setSelectedIds: vi.fn() })
    press(picked, 'Delete')
    expect(await sent()).toEqual([{ kind: 'node', action: 'delete', node: [1] }])
    press(picked, 'Enter')
    expect(picked.openSmartArtText).toHaveBeenLastCalledWith('g', [1])
    press(picked, 'Escape')
    expect(picked.setSmartArtPick).toHaveBeenCalledWith(null)
    expect(picked.setSelectedIds).not.toHaveBeenCalled()
  })
})
