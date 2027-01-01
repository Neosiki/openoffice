import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const here = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  // Pin resolution to this repo's workspace sources (matches tsconfig paths)
  resolve: {
    alias: {
      // Subpath before the bare name: string aliases are prefix replacements
      '@genoffice/pptx-engine/table-grid': resolve(
        here,
        '../../packages/pptx-engine/src/table-grid.ts',
      ),
      '@genoffice/pptx-engine/identity': resolve(
        here,
        '../../packages/pptx-engine/src/identity.ts',
      ),
      '@genoffice/pptx-engine/named-action': resolve(
        here,
        '../../packages/pptx-engine/src/named-action.ts',
      ),
      '@genoffice/pptx-engine/background-promote': resolve(
        here,
        '../../packages/pptx-engine/src/background-promote.ts',
      ),
      '@genoffice/pptx-engine/custgeom': resolve(
        here,
        '../../packages/pptx-engine/src/custgeom.ts',
      ),
      '@genoffice/pptx-engine/model3d': resolve(here, '../../packages/pptx-engine/src/model3d.ts'),
      '@genoffice/pptx-engine/chart-workbook': resolve(
        here,
        '../../packages/pptx-engine/src/chart-workbook.ts',
      ),
      '@genoffice/pptx-engine/transition-kinds': resolve(
        here,
        '../../packages/pptx-engine/src/transition-kinds.ts',
      ),
      '@genoffice/pptx-engine/chart-subkind': resolve(
        here,
        '../../packages/pptx-engine/src/chart-subkind.ts',
      ),
      '@genoffice/pptx-engine/preset-shape': resolve(
        here,
        '../../packages/pptx-engine/src/preset-shape.ts',
      ),
      '@genoffice/pptx-engine/text-warp': resolve(
        here,
        '../../packages/pptx-engine/src/text-warp.ts',
      ),
      '@genoffice/pptx-engine/glb-bounds': resolve(
        here,
        '../../packages/pptx-engine/src/glb-bounds.ts',
      ),
      '@genoffice/pptx-engine/model3d-view': resolve(
        here,
        '../../packages/pptx-engine/src/model3d-view.ts',
      ),
      '@genoffice/pptx-engine/anim-presets': resolve(
        here,
        '../../packages/pptx-engine/src/anim-presets.ts',
      ),
      '@genoffice/pptx-engine/pattern-presets': resolve(
        here,
        '../../packages/pptx-engine/src/pattern-presets.ts',
      ),
      '@genoffice/pptx-engine/anim-behaviors': resolve(
        here,
        '../../packages/pptx-engine/src/anim-behaviors.ts',
      ),
      '@genoffice/pptx-engine/chart-part': resolve(
        here,
        '../../packages/pptx-engine/src/chart-part.ts',
      ),
      '@genoffice/pptx-engine/chartex-build': resolve(
        here,
        '../../packages/pptx-engine/src/chartex-build.ts',
      ),
      '@genoffice/pptx-engine/package-file': resolve(
        here,
        '../../packages/pptx-engine/src/package-file.ts',
      ),
      '@genoffice/pptx-engine': resolve(here, '../../packages/pptx-engine/src/index.ts'),
      '@genoffice/pptx-ops/op-docs': resolve(here, '../../packages/pptx-ops/src/op-docs.ts'),
      '@genoffice/pptx-ops/font-size': resolve(here, '../../packages/pptx-ops/src/font-size.ts'),
      '@genoffice/pptx-ops': resolve(here, '../../packages/pptx-ops/src/index.ts'),
      '@genoffice/pptx-render/preset-geometry': resolve(
        here,
        '../../packages/pptx-render/src/preset-geometry.ts',
      ),
      '@genoffice/pptx-render': resolve(here, '../../packages/pptx-render/src/index.ts'),
      '@genoffice/pipelines/slides/layout-audit': resolve(
        here,
        '../../packages/pipelines/src/slides/layout-audit.ts',
      ),
      '@genoffice/pipelines/slides/templates': resolve(
        here,
        '../../packages/pipelines/src/slides/templates/index.ts',
      ),
      '@genoffice/pipelines/slides/writer-prompt': resolve(
        here,
        '../../packages/pipelines/src/slides/writer-prompt.ts',
      ),
      '@genoffice/pipelines/slides': resolve(here, '../../packages/pipelines/src/slides/index.ts'),
      '@genoffice/pipelines/infographics': resolve(
        here,
        '../../packages/pipelines/src/infographics/index.ts',
      ),
      '@genoffice/docx-engine/metafile': resolve(
        here,
        '../../packages/docx-engine/src/metafile.ts',
      ),
    },
  },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    testTimeout: 20000,
  },
})
