import { afterEach, describe, expect, it } from 'vitest'
import { aiRunRefusal, aiRunRefusedBy, checkedToolResult, setAiRunGuard } from '../src/ai-run-guard'

afterEach(() => {
  setAiRunGuard('drive', null)
  setAiRunGuard('ai-off', null)
})

describe('aiRunRefusal', () => {
  it('lets every run go while no check is set', () => {
    expect(aiRunRefusal({ senderId: 1, provider: 'gemini', model: '' })).toBeNull()
  })

  it('answers with the check the shell set', () => {
    setAiRunGuard('drive', ({ senderId, provider }) =>
      senderId === 7 && provider === 'gemini' ? 'no' : null,
    )
    expect(aiRunRefusal({ senderId: 7, provider: 'gemini', model: '' })).toBe('no')
    expect(aiRunRefusal({ senderId: 8, provider: 'gemini', model: '' })).toBeNull()
    expect(aiRunRefusal({ taskId: '7', provider: 'gemini', model: '' })).toBeNull()
  })

  it('keeps two named checks side by side; the first refusal wins', () => {
    let aiOff = false
    setAiRunGuard('ai-off', () => (aiOff ? 'off' : null))
    setAiRunGuard('drive', ({ provider }) => (provider === 'gemini' ? 'drive' : null))
    expect(aiRunRefusal({ senderId: 1, provider: 'gemini', model: '' })).toBe('drive')
    expect(aiRunRefusal({ senderId: 1, provider: 'claude-code', model: '' })).toBeNull()
    aiOff = true
    expect(aiRunRefusal({ senderId: 1, provider: 'gemini', model: '' })).toBe('off')
    expect(aiRunRefusal({ senderId: 1, provider: 'claude-code', model: '' })).toBe('off')
  })

  it('names the check that refuses', () => {
    setAiRunGuard('ai-off', () => null)
    setAiRunGuard('drive', () => 'no')
    const task = { taskId: 't', provider: 'gemini', model: '' }
    expect(aiRunRefusedBy(task)).toEqual({ by: 'drive', text: 'no' })
    setAiRunGuard('drive', null)
    expect(aiRunRefusedBy(task)).toBeNull()
  })

  it('clears one check without dropping the other', () => {
    setAiRunGuard('ai-off', () => 'off')
    setAiRunGuard('drive', () => 'drive')
    setAiRunGuard('ai-off', null)
    expect(aiRunRefusal({ senderId: 1, provider: 'gemini', model: '' })).toBe('drive')
    setAiRunGuard('drive', null)
    expect(aiRunRefusal({ senderId: 1, provider: 'gemini', model: '' })).toBeNull()
  })

  it('replaces a check set again under the same name', () => {
    setAiRunGuard('drive', () => 'first')
    setAiRunGuard('drive', () => 'second')
    expect(aiRunRefusal({ senderId: 1, provider: 'gemini', model: '' })).toBe('second')
  })
})

describe('checkedToolResult', () => {
  const run = { senderId: 1, provider: 'copilot', model: '' }
  const result = { id: 'c', name: 'read_attachment', output: 'text of a Drive file' }

  it('hands a result over while the run may go on', () => {
    expect(checkedToolResult(run, result)).toBe(result)
  })

  it('gives the refusal instead of the text once a check refuses the run', () => {
    setAiRunGuard('drive', ({ provider }) => (provider === 'copilot' ? 'not given' : null))
    expect(checkedToolResult(run, result)).toEqual({
      id: 'c',
      name: 'read_attachment',
      output: 'not given',
      isError: true,
    })
    expect(checkedToolResult({ ...run, provider: 'claude-code' }, result)).toBe(result)
  })
})
