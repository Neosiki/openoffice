import { describe, expect, it } from 'vitest'
import {
  PROJECT_BUNDLE_CHANNELS,
  PROJECT_BUNDLE_EVENTS,
  PROJECT_BUNDLE_HOME_METHODS,
} from '../src/bundle-api.js'
import { PROJECT_FOLDER_CHANNELS } from '../src/index.js'

describe('channel names of a project’s linked documents', () => {
  it('are unique, prefixed, and none of the project folder’s', () => {
    const all = [...Object.values(PROJECT_BUNDLE_CHANNELS), ...Object.values(PROJECT_BUNDLE_EVENTS)]
    expect(new Set(all).size).toBe(all.length)
    const folder: readonly string[] = Object.values(PROJECT_FOLDER_CHANNELS)
    for (const name of all) {
      expect(name.startsWith('projectBundle:')).toBe(true)
      expect(folder).not.toContain(name)
    }
  })

  it('open nothing that writes to home', () => {
    expect(PROJECT_BUNDLE_HOME_METHODS).toEqual(['lastCounts', 'openWorkspace'])
  })
})
