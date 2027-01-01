import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import { normalizePath } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

// what pdf.js reads beside its code, as the PDF editor ships it (`src/renderer/export/pdf-import.ts`)
const pdfjsRoot = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
// the plugin's globs take POSIX separators only
const pdfjsData = ['cmaps', 'standard_fonts', 'wasm'].map((sub) => ({
  src: normalizePath(join(pdfjsRoot, sub)),
  dest: 'pdfjs',
}))

const bundled = [
  '@genoffice/i18n',
  '@genoffice/electron-utils',
  '@genoffice/whiteboard-engine',
  '@genoffice/print-layout',
  '@genoffice/file-parse',
  '@genoffice/ai-provider',
  '@genoffice/ai-search',
  '@genoffice/agent-core',
  '@genoffice/project-store',
  '@genoffice/ui',
]

export default defineConfig({
  // workspace packages ship as TS source and must be bundled
  main: {
    plugins: [externalizeDepsPlugin({ exclude: bundled })],
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: bundled })],
  },
  renderer: {
    plugins: [react(), viteStaticCopy({ targets: pdfjsData })],
    server: {
      port: Number(process.env.WHITEBOARD_DEV_PORT) || 5183,
      strictPort: Boolean(process.env.WHITEBOARD_DEV_PORT),
    },
  },
})
