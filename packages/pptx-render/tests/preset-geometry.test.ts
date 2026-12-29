import { describe, it, expect } from 'vitest'
import { connectorPoints, isConnectorPreset } from '../src/preset-geometry'

describe('connectorPoints', () => {
  it('straight connector runs corner to corner; flip mirrors direction', () => {
    expect(connectorPoints('straightConnector1', 100, 50, false, false)).toEqual([0, 0, 100, 50])
    expect(connectorPoints('line', 100, 50, true, false)).toEqual([100, 0, 0, 50])
    expect(connectorPoints('line', 100, 50, false, true)).toEqual([0, 50, 100, 0])
  })

  it('bentConnector3 has two elbows at adj1 fraction of width', () => {
    const pts = connectorPoints('bentConnector3', 200, 100, false, false, { adj1: 25000 })
    expect(pts).toEqual([0, 0, 50, 0, 50, 100, 200, 100])
  })

  it('bentConnector2 has one elbow', () => {
    expect(connectorPoints('bentConnector2', 200, 100, false, false)).toEqual([
      0, 0, 200, 0, 200, 100,
    ])
  })

  it('isConnectorPreset recognizes connector presets only', () => {
    for (const p of ['line', 'straightConnector1', 'bentConnector3', 'curvedConnector4']) {
      expect(isConnectorPreset(p)).toBe(true)
    }
    for (const p of ['rect', 'ellipse', 'triangle', undefined]) {
      expect(isConnectorPreset(p)).toBe(false)
    }
  })
})
