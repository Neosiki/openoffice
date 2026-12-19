/// <reference types="vite/client" />

import type { SplitPaneBridge } from '@genoffice/ui'
import type { ImageApi } from '../shared/ipc'

declare global {
  interface Window {
    imageApi: ImageApi
    aiOfficeSplit?: SplitPaneBridge
  }
}
